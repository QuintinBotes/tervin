//! What an agent's file edit reaches, asked of Proofmesh while the approval is on screen (#342).
//!
//! **Information, not policy.** The arbiter keeps an [`Edit`] beside the request it raised and
//! never looks at it again; [`of`] is called by the window, after the request is already there
//! to be answered. Nothing on the way to a decision reads what comes back.
//!
//! **It is Proofmesh's word about a commit**, not Tervin's about the file being edited. A Thread
//! usually runs in a worktree, which Proofmesh does not know: the question is about the
//! repository Tervin recorded cutting the worktree from, and the file's lines are Proofmesh's
//! only where the agent's copy hashes to the bytes Proofmesh says it read.

use std::collections::BTreeMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Map, Value};
use tokio::time::{timeout_at, Instant};

use crate::macos::notify::program::clean_to;
use crate::proofmesh::{Answer, Proofmesh, Unanswered};

/// How long all the questions about one edit may take together. The oldest Claude Code Tervin
/// runs waits five seconds for an answer, and what arrives after the person has gone is nothing.
pub const WITHIN: Duration = Duration::from_secs(4);

/// How far from the edit Proofmesh looks. Three is the issue's: past it nearly everything in a
/// project is reached by nearly everything.
const DEPTH: u64 = 3;

/// The rows drawn behind the disclosure. A screenful; the counts above them are whole.
const SHOWN: usize = 20;

/// Proofmesh's own sentences about what it could not see. It sends three or four.
const LIMITATIONS: usize = 8;

/// The longest string drawn: a path or a limitation, which run to a hundred or two.
const LONGEST: usize = 300;

/// The longest name in the sentence itself, which has two lines.
const NAME: usize = 40;

/// What Proofmesh calls a test that runs the code, beside the ones that only import or name it.
const RUNS: [&str; 4] = ["call", "transitive_call", "dispatch", "coverage"];

/// The most lines asked about one by one, and the most lines of one replacement compared. Proofmesh's
/// own ceiling for one question; a change wider than that is asked about as the whole file.
const LINES: usize = 100;

/// The most of a file read to find the lines in it. A source file past a megabyte is generated.
const MOST_FILE: u64 = 1024 * 1024;

/// The most replaced text kept for one edit. Longer is asked about as the whole file.
const MOST_TEXT: usize = 64 * 1024;

/// A file an agent asked to change, as its tool call said it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Edit {
    file: PathBuf,
    /// Each piece of text taken out, with what goes in its place and whether every place it is
    /// found is replaced. Empty where the call did not say, which is a question about the whole
    /// file.
    replaced: Vec<(String, String, bool)>,
}

/// The longest file name or directory kept for an edit. A longer one is no file on this Mac.
const MOST_PATH: usize = 4096;

impl Edit {
    /// The edit a tool call asks for, or `None` where it is not one.
    ///
    /// Claude Code's four editing tools, ACP's three kinds that change a file, the write an ACP
    /// agent asks Tervin to make, and Muse's file access. A shell command that edits a file is
    /// none of these, and is not read here.
    pub fn of(tool: &str, input: &Value, cwd: &str) -> Option<Self> {
        let edits = match tool {
            "Write" | "Edit" | "MultiEdit" | "NotebookEdit" => true,
            "edit" | "delete" | "move" | "fs/write_text_file" => true,
            "fileAccess" => input["access"] != "read",
            _ => false,
        };
        fn text<'a>(of: &'a Value, keys: &[&str]) -> Option<&'a str> {
            keys.iter().find_map(|k| of[*k].as_str())
        }
        // The file Rules rated: Muse's subject is its `path`, and a call that names its file
        // twice over names it once or is not read.
        let file = match tool {
            "fileAccess" => input["path"].as_str(),
            _ => {
                let mut named = ["file_path", "notebook_path", "path", "abs_path"]
                    .iter()
                    .filter_map(|k| input[*k].as_str());
                let first = named.next();
                first.filter(|first| named.all(|other| other == *first))
            }
        }
        .filter(|f| edits && !f.is_empty() && f.len() <= MOST_PATH && cwd.len() <= MOST_PATH)?;
        // Only the tools whose replacement fields are what they do, each in its own shape: a
        // write carrying such fields beside its content is a write of the whole file.
        let pieces = match tool {
            "MultiEdit" => input["edits"].as_array().map(Vec::as_slice),
            "Edit" | "edit" => Some(std::slice::from_ref(input)),
            _ => None,
        };
        // Measured before anything is copied: an ACP frame can carry 32 MiB.
        let replaced: Option<Vec<_>> = pieces.and_then(|all| {
            all.iter()
                .take(LINES + 1)
                .map(|one| {
                    Some((
                        text(one, &["old_string", "oldText"]).filter(|t| !t.is_empty())?,
                        text(one, &["new_string", "newText"])?,
                        one["replace_all"] == true,
                    ))
                })
                .collect()
        });
        let weight = |all: &Vec<(&str, &str, bool)>| {
            all.iter().map(|(a, b, _)| a.len() + b.len()).sum::<usize>()
        };
        let replaced = replaced
            .filter(|all| all.len() <= LINES && pieces.map_or(0, <[Value]>::len) == all.len())
            .filter(|all| weight(all) <= MOST_TEXT)
            .map(|all| {
                all.iter()
                    .map(|(a, b, every)| (a.to_string(), b.to_string(), *every))
                    .collect()
            })
            .unwrap_or_default();
        Some(Self {
            file: Path::new(cwd).join(file),
            replaced,
        })
    }

    /// The lines of `text` this changes, counted from 1, or `None` where they cannot be told:
    /// the call named no text, or this is not the file it was written against.
    ///
    /// `true` is a line something is put in after. Its neighbour is asked about too, because
    /// only lines in one function on both sides say the new ones are in it.
    fn lines_in(&self, text: &str) -> Option<BTreeMap<usize, bool>> {
        let mut lines = BTreeMap::new();
        for (old, new, every) in &self.replaced {
            // One replacement of text that is in two places is in one of them, and which is the
            // agent's to know.
            if !every && text.matches(old.as_str()).nth(1).is_some() {
                return None;
            }
            let (was, is): (Vec<_>, Vec<_>) = (old.lines().collect(), new.lines().collect());
            if was.len() > LINES || is.len() > LINES {
                return None;
            }
            let changes = changed(&was, &is);
            let (mut line, mut last, mut found) = (1, 0, false);
            for (at, _) in text.match_indices(old.as_str()) {
                found = true;
                line += text[last..at].matches('\n').count();
                last = at;
                for &(index, put_in) in &changes {
                    if put_in {
                        lines.insert((line + index).checked_sub(1).filter(|l| *l > 0)?, true);
                    }
                    lines.entry(line + index).or_insert(false);
                }
                if lines.len() > LINES {
                    return None;
                }
            }
            if !found {
                return None;
            }
        }
        (!lines.is_empty()).then_some(lines)
    }
}

/// Where `is` differs from `was`, by line of `was`: `(i, false)` for a line taken out or
/// changed, and `(i, true)` for lines put in just above line `i` where nothing was taken out.
///
/// By the longest run the two have in common, so lines a call quotes to say where it is, and
/// whole functions between two it changes, are not counted as changed.
fn changed(was: &[&str], is: &[&str]) -> Vec<(usize, bool)> {
    let (n, m) = (was.len(), is.len());
    let mut kept = vec![vec![0usize; m + 1]; n + 1];
    for i in (0..n).rev() {
        for j in (0..m).rev() {
            kept[i][j] = match was[i] == is[j] {
                true => kept[i + 1][j + 1] + 1,
                false => kept[i + 1][j].max(kept[i][j + 1]),
            };
        }
    }
    let (mut i, mut j, mut out, mut put_in) = (0, 0, Vec::new(), false);
    while i < n || j < m {
        if i < n && j < m && was[i] == is[j] {
            if std::mem::take(&mut put_in) {
                out.push((i, true));
            }
            (i, j) = (i + 1, j + 1);
        } else if j < m && (i == n || kept[i][j + 1] >= kept[i + 1][j]) {
            // Beside a line taken out it is that line's replacement.
            put_in |= i == 0 || out.last() != Some(&(i - 1, false));
            j += 1;
        } else {
            out.push((i, false));
            put_in = false;
            i += 1;
        }
    }
    if put_in {
        out.push((n, true));
    }
    out
}

/// What the approval says an edit reaches.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Impact {
    /// Nothing to draw: not an edit, no Proofmesh, or a project it was never given.
    Nothing,
    /// Proofmesh knows the project and there is no answer. `why` is a whole sentence.
    Unanswered { why: String },
    /// Every string in it is Proofmesh's, cleaned and cut short, and none is Tervin's word.
    Reach(Reach),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Reach {
    /// The commit Proofmesh read.
    pub commit: String,
    pub difference: Difference,
    /// The functions and types the edit is inside; empty is the whole of `file`.
    pub subjects: Vec<String>,
    /// The file, from the top of the project.
    pub file: String,
    pub dependents: Found,
    pub tests: Found,
    pub limitations: Vec<String>,
}

/// What Tervin saw of the agent's own copy of the file, beside what Proofmesh read.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Difference {
    /// Its bytes are the ones Proofmesh read. Only this one file was compared, so it is not that
    /// there is no difference.
    NoneSeen,
    /// Its bytes are not the ones Proofmesh read.
    OtherFile,
    /// It could not be told: the agent's copy could not be read, or Proofmesh did not say what
    /// it read.
    NotCompared,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Found {
    pub total: u64,
    /// Proofmesh stopped before it had looked everywhere [`DEPTH`] reaches.
    pub at_least: bool,
    /// Proofmesh counted some of them from a name or a convention, not a resolved call.
    pub inferred: bool,
    pub shown: Vec<Place>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Place {
    pub name: String,
    pub path: String,
    pub line: Option<u64>,
    pub inferred: bool,
}

/// What `edit` reaches, as Proofmesh has it, waiting at most `within`.
pub async fn of(proofmesh: &Proofmesh, edit: Arc<Edit>, place: Where, within: Duration) -> Impact {
    let deadline = Instant::now() + within;
    let reached = timeout_at(deadline, reach(proofmesh, edit, place, deadline))
        .await
        .unwrap_or(Err(Unanswered::TimedOut));
    match reached {
        Ok(Some(reach)) => Impact::Reach(reach),
        Ok(None) | Err(Unanswered::NotFound(_) | Unanswered::NotRegistered) => Impact::Nothing,
        Err(why) => Impact::Unanswered {
            why: why.to_string(),
        },
    }
}

async fn reach(
    proofmesh: &Proofmesh,
    edit: Arc<Edit>,
    place: Where,
    deadline: Instant,
) -> Result<Option<Reach>, Unanswered> {
    let turn = advisory_turn().await?;
    let read = tokio::task::spawn_blocking(move || {
        let _turn = turn;
        let at = Checkout::of(&edit.file, &place)?;
        let text = text_of(&at.root.join(&at.file), &at.root);
        let hash = text.as_deref().map(crate::handoff_snapshots::sha256_hex);
        let lines = text.as_deref().and_then(|text| edit.lines_in(text));
        Some((at, hash, lines, text))
    });
    let read = read
        .await
        .map_err(|_| failed("the project could not be read"))?;
    let Some((at, hash, lines, text)) = read else {
        return Ok(None);
    };
    let ask = |tool: &'static str, snapshot: Option<&str>, mut arguments: Value| {
        // Every question after the first is about the snapshot that one was answered from.
        if let Some(snapshot) = snapshot {
            arguments["snapshot_id"] = snapshot.into();
        }
        let arguments: Map<_, _> = arguments.as_object().cloned().unwrap_or_default();
        proofmesh.ask(
            &at.project,
            tool,
            arguments,
            deadline.saturating_duration_since(Instant::now()),
        )
    };

    // The file as Proofmesh has it, for the snapshot, and to hear that it does not have it.
    let module = ask("get_symbol", None, json!({ "path": at.file })).await?;
    let snapshot = module.envelope["snapshot"]["id"]
        .as_str()
        .ok_or_else(unreadable)?;
    // Whole, because a short one can name a branch.
    let commit = module
        .commit
        .clone()
        .filter(|c| c.len() == 40 || c.len() == 64)
        .ok_or_else(|| failed("it did not say which commit it read"))?;
    let same = |answer: &Answer| match answer.envelope["snapshot"]["id"] == snapshot {
        true => Ok(()),
        false => Err(unreadable()),
    };

    // A commit says nothing of what was in a file that had changes on top, so the bytes it read
    // are held against the agent's.
    let evidence = module.envelope["data"]["symbol"]["evidence_id"].as_str();
    let difference = match (&hash, evidence) {
        (Some(hash), Some(evidence)) => {
            let read = ask(
                "read_evidence",
                Some(snapshot),
                json!({ "evidence_ids": [evidence] }),
            )
            .await?;
            same(&read)?;
            match read.envelope["data"]["evidence"][0]["object_hash"].as_str() {
                Some(theirs) if theirs == hash => Difference::NoneSeen,
                Some(_) => Difference::OtherFile,
                None => Difference::NotCompared,
            }
        }
        _ => Difference::NotCompared,
    };

    let mut inside = Vec::new();
    if let (Difference::NoneSeen, Some(lines)) = (difference, &lines) {
        let of = |line| format!("{}:{line}", at.file);
        let asked = json!({ "locations": lines.keys().map(of).collect::<Vec<_>>() });
        let found = ask("get_symbols_at", Some(snapshot), asked).await?;
        same(&found)?;
        let text = text.as_deref().unwrap_or_default();
        inside = symbols(&found, &at.file, lines, text).unwrap_or_default();
    }
    let (ids, subjects): (Vec<_>, Vec<_>) = inside.into_iter().unzip();
    let of = if ids.is_empty() {
        json!({ "paths": [at.file] })
    } else {
        json!({ "subject_ids": ids })
    };
    let about = |limits: Value| {
        let mut arguments = of.clone();
        arguments["limits"] = limits;
        arguments
    };
    let impact = ask(
        "analyze_impact",
        Some(snapshot),
        about(json!({ "max_depth": DEPTH })),
    )
    .await?;
    let tests = ask("find_tests", Some(snapshot), about(json!({}))).await?;
    same(&impact)?;
    same(&tests)?;
    let mut limitations = Vec::new();
    for said in [&impact, &tests]
        .into_iter()
        .filter_map(|a| a.envelope["limitations"].as_array())
        .flatten()
        .filter_map(Value::as_str)
        .map(|said| clean_to(said, LONGEST))
    {
        if limitations.len() < LIMITATIONS && !limitations.contains(&said) {
            limitations.push(said);
        }
    }
    Ok(Some(Reach {
        commit,
        difference,
        subjects,
        file: clean_to(&at.file, LONGEST),
        dependents: found(&impact, "dependents", "dependents", "max_depth")?,
        // The ones that run it. A test that only imports it is in the other count.
        tests: found(&tests, "tests", "executing", "")?,
        limitations,
    }))
}

/// The id and name of every function and type `lines` are inside, or `None` where that cannot
/// be told for each of them, a line outside every one included.
fn symbols(
    answer: &Answer,
    file: &str,
    lines: &BTreeMap<usize, bool>,
    text: &str,
) -> Option<Vec<(String, String)>> {
    let rows = answer.envelope["data"]["results"].as_array()?;
    let mut inside: Vec<(String, String)> = Vec::new();
    // What the line above is in, where something is put in between it and the next.
    let mut both: Option<&str> = None;
    for (row, (line, after)) in rows.iter().zip(lines) {
        let symbol = &row["symbol"];
        let (id, name) = (symbol["id"].as_str()?, symbol["name"].as_str()?);
        let (start, end) = (symbol["start_line"].as_u64()?, symbol["end_line"].as_u64()?);
        // Proofmesh names the narrowest declaration of a line, and a line can hold the end of
        // one and the start of the next: only a line strictly inside it is its own, or its
        // first line where nothing closes before its name.
        let line = *line as u64;
        let opened = || {
            let at = text
                .lines()
                .nth(usize::try_from(line).ok()?.checked_sub(1)?)?;
            let before = &at[..at.find(name)?];
            (!before.contains(['}', ')', ']'])).then_some(())
        };
        let own = start < line && line < end || line == start && start < end && opened().is_some();
        let elsewhere = both.is_some_and(|above| above != id);
        if symbol["kind"] == "module" || symbol["path"] != file || !own || elsewhere {
            return None;
        }
        both = after.then_some(id);
        if !inside.iter().any(|(known, _)| known == id) {
            inside.push((id.to_string(), clean_to(name, NAME)));
        }
    }
    (rows.len() == lines.len()).then_some(inside)
}

/// The rows an answer holds under `key`, and its total called `count`. `whole` is the one reason
/// for stopping that is not stopping short.
fn found(answer: &Answer, key: &str, count: &str, whole: &str) -> Result<Found, Unanswered> {
    let data = &answer.envelope["data"];
    let total = data["totals"][count].as_u64().ok_or_else(unreadable)?;
    let rows = data[key].as_array().ok_or_else(unreadable)?;
    let stopped = &data["stopped_by"];
    let inferred = |row: &Value| row["basis"] == "inferred";
    Ok(Found {
        total,
        at_least: !stopped.is_null() && stopped != whole
            || answer.envelope["completion"]["timed_out"] == true,
        // Of tests, only the ones that run it are counted, so only theirs is asked.
        inferred: match key {
            "tests" => rows
                .iter()
                .filter(|row| RUNS.iter().any(|runs| row["evidence"] == *runs))
                .any(inferred),
            _ => data["totals"]["by_basis"]["inferred"]
                .as_u64()
                .map_or_else(|| rows.iter().any(inferred), |n| n > 0),
        },
        shown: rows
            .iter()
            .filter(|row| key != "tests" || RUNS.iter().any(|runs| row["evidence"] == *runs))
            .take(SHOWN)
            .filter_map(|row| {
                Some(Place {
                    name: clean_to(row["name"].as_str()?, LONGEST),
                    path: clean_to(row["path"].as_str()?, LONGEST),
                    line: row["line"].as_u64(),
                    inferred: inferred(row),
                })
            })
            .collect(),
    })
}

/// Where an open file is, from the descriptor and not from the name it was opened by.
#[cfg(target_os = "macos")]
fn opened_at(file: &std::fs::File) -> Option<PathBuf> {
    use std::os::unix::ffi::OsStrExt;
    use std::os::unix::io::AsRawFd;
    let mut buf = vec![0u8; libc::PATH_MAX as usize];
    // SAFETY: F_GETPATH writes at most PATH_MAX bytes, NUL-terminated, into `buf`.
    let got = unsafe { libc::fcntl(file.as_raw_fd(), libc::F_GETPATH, buf.as_mut_ptr()) };
    let end = buf.iter().position(|b| *b == 0)?;
    (got != -1).then(|| PathBuf::from(std::ffi::OsStr::from_bytes(&buf[..end])))
}

#[cfg(all(unix, not(target_os = "macos")))]
fn opened_at(file: &std::fs::File) -> Option<PathBuf> {
    use std::os::unix::io::AsRawFd;
    std::fs::read_link(format!("/proc/self/fd/{}", file.as_raw_fd())).ok()
}

#[cfg(not(unix))]
fn opened_at(_: &std::fs::File) -> Option<PathBuf> {
    None
}

/// How many reads for the window may be under way at once, so a disk or a `git` that stalls
/// keeps a few of the blocking threads Allow and Deny are answered from, and never all of them.
/// One waiting for a turn holds no thread, and its caller's deadline still runs.
static ADVISORY: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(4);

/// A turn at [`ADVISORY`], to be held until the read it is given to ends.
pub(crate) async fn advisory_turn() -> Result<tokio::sync::SemaphorePermit<'static>, Unanswered> {
    ADVISORY
        .acquire()
        .await
        .map_err(|_| failed("the project could not be read"))
}

fn unreadable() -> Unanswered {
    failed("its answer could not be read")
}

fn failed(why: &str) -> Unanswered {
    Unanswered::Failed(why.into())
}

/// Where a Thread works, as Tervin recorded it: the directory a call came with is the agent's
/// word, and so is everything in the checkout itself.
#[derive(Debug, Clone)]
pub struct Where {
    /// The worktree Tervin gave the Thread, or the checkout it shares.
    pub root: PathBuf,
    /// The repository that worktree was cut from, or the same checkout.
    pub repo: PathBuf,
}

impl Where {
    /// For a Thread that edits the directory it was started in: the checkout around it, which
    /// is what Proofmesh registers.
    pub fn shared(dir: &Path) -> Option<Self> {
        let dir = dir.canonicalize().ok()?;
        let top = dir.ancestors().find(|d| d.join(".git").exists())?;
        Some(Self {
            root: top.into(),
            repo: top.into(),
        })
    }
}

/// Where an edit lands: the checkout the agent works in, and the project Proofmesh knows it as.
#[derive(Debug, Clone)]
struct Checkout {
    /// The top of the agent's own checkout, a worktree as often as not.
    root: PathBuf,
    /// The checkout it was cut from, or the same one.
    project: PathBuf,
    /// The file, from the top of either.
    file: String,
}

impl Checkout {
    /// `None` for a file outside the checkout the Thread runs in: the agent chose the path, and
    /// another project is not what the person is being asked about.
    fn of(file: &Path, place: &Where) -> Option<Self> {
        // Where Tervin recorded it, and not wherever a link put there since now points.
        let root = place
            .root
            .canonicalize()
            .ok()
            .filter(|r| *r == place.root)?;
        // The directory and not the file, which may not be there yet.
        let dir = file.parent()?.canonicalize().ok()?;
        let file = dir.join(file.file_name()?);
        let file = file.strip_prefix(&root).ok()?.to_str()?.to_string();
        // Proofmesh reads a backslash as a slash, which is another file here.
        (!file.contains('\\')).then_some(Self {
            root,
            project: place.repo.canonicalize().ok()?,
            file,
        })
    }
}

/// A file's text, where it is a file inside `root` as it was opened and no longer than
/// [`MOST_FILE`]. Nothing here waits for a writer that never comes.
fn text_of(path: &Path, root: &Path) -> Option<String> {
    let mut options = std::fs::OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let file = options.open(path).ok()?;
    file.metadata().ok().filter(std::fs::Metadata::is_file)?;
    // A directory above it can be swapped for a link between the check and the open.
    opened_at(&file)?.starts_with(root).then_some(())?;
    let mut text = String::new();
    let read = file.take(MOST_FILE + 1).read_to_string(&mut text).ok()?;
    (read as u64 <= MOST_FILE).then_some(text)
}

#[cfg(test)]
#[cfg(unix)]
pub(crate) mod tests {
    use super::*;
    use crate::handoff_snapshots::sha256_hex;
    use crate::proofmesh::tests::Scripted;

    /// Long enough for every script in one answer on a loaded machine.
    const PLENTY: Duration = Duration::from_secs(60);

    const BEFORE: &str = "use std::fs;\n\nfn parse() {\n    one();\n}\n\nfn other() {\n}\n";

    const COMMIT: &str = "0123456789abcdef0123456789abcdef01234567";

    /// A Proofmesh that read `read` and says `parse` is at every line it is asked about, with
    /// `dependents` and `tests` as the data of the two questions about it.
    pub(crate) fn answering(read: &str, dependents: &Value, tests: &Value) -> String {
        let module = json!({ "symbol": { "id": "sym_m", "kind": "module", "name": "lib.rs",
            "path": "src/lib.rs", "evidence_id": "ev_m" } });
        let evidence = json!({ "evidence": [{ "id": "ev_m", "object_hash": sha256_hex(read) }] });
        let parse = json!({ "results": [{ "symbol": { "id": "sym_p", "kind": "function",
            "name": "parse", "path": "src/lib.rs", "start_line": 3, "end_line": 5 } }] });
        let said = |data: &Value| {
            json!({
                "snapshot": { "repository_id": "repo_a", "commit": COMMIT, "id": "snap_1" },
                "freshness": { "status": "as_of_snapshot" },
                "data": data,
                "limitations": ["Not a safety proof."],
                "completion": { "timed_out": false },
            })
            .to_string()
            .replace('\'', "")
        };
        // `get_symbols_at` first, as `get_symbol` is the start of its name.
        format!(
            r#"case "$line" in
  *get_symbols_at*) said='{}' ;;
  *get_symbol*) said='{}' ;;
  *read_evidence*) said='{}' ;;
  *analyze_impact*) said='{}' ;;
  *find_tests*) said='{}' ;;
esac
printf '{{"jsonrpc":"2.0","id":%s,"result":{{"structuredContent":%s}}}}\n' "$id" "$said""#,
            said(&parse),
            said(&module),
            said(&evidence),
            said(dependents),
            said(tests),
        )
    }

    pub(crate) fn two_callers_and_a_test() -> (Value, Value) {
        (
            json!({
                "totals": { "dependents": 2, "by_basis": { "observed": 2, "inferred": 0 } },
                "stopped_by": "max_depth",
                "dependents": [
                    { "name": "run", "path": "src/main.rs", "line": 4, "basis": "observed" },
                    { "name": "start", "path": "src/main.rs", "line": 9, "basis": "observed" },
                ],
            }),
            json!({
                "totals": { "tests": 2, "executing": 1 },
                "stopped_by": null,
                "tests": [
                    { "name": "imports_it", "path": "tests/other.rs", "line": 1,
                      "evidence": "import_only" },
                    { "name": "it_parses", "path": "tests/parse.rs", "line": 1, "evidence": "call",
                      "basis": "inferred" },
                ],
            }),
        )
    }

    /// A registered project, and a worktree of it as a Thread is given, its file as Proofmesh
    /// read it.
    fn project() -> (Scripted, tempfile::TempDir) {
        let proofmesh = Scripted::answering("");
        let worktree = tempfile::tempdir().unwrap();
        std::fs::create_dir(worktree.path().join("src")).unwrap();
        std::fs::write(worktree.path().join("src/lib.rs"), BEFORE).unwrap();
        let (dependents, tests) = two_callers_and_a_test();
        proofmesh.write("answer", &answering(BEFORE, &dependents, &tests));
        (proofmesh, worktree)
    }

    fn edit(worktree: &Path) -> Edit {
        let input = json!({
            "file_path": worktree.join("src/lib.rs"),
            "old_string": "fn parse() {\n    one();\n",
            "new_string": "fn parse() {\n    two();\n",
        });
        // The directory the agent names is its own word, and is not where Tervin looks.
        Edit::of("Edit", &input, "/").expect("an edit")
    }

    /// What a Thread in `worktree` is told its `edit` reaches.
    async fn asked_of(proofmesh: &Scripted, worktree: &Path, edit: Edit) -> Impact {
        let place = Where {
            root: worktree.canonicalize().unwrap(),
            repo: proofmesh.project.path().into(),
        };
        of(&proofmesh.client, Arc::new(edit), place, PLENTY).await
    }

    /// What the questions carried, oldest first.
    fn asked(proofmesh: &Scripted) -> Vec<(String, Value)> {
        proofmesh
            .left("received")
            .lines()
            .filter_map(|line| serde_json::from_str::<Value>(line).ok())
            .filter(|message| message["method"] == "tools/call")
            .map(|m| {
                let name = m["params"]["name"].as_str().unwrap().to_string();
                (name, m["params"]["arguments"].clone())
            })
            .collect()
    }

    fn reached(impact: Impact) -> Reach {
        match impact {
            Impact::Reach(reach) => reach,
            other => panic!("no reach: {other:?}"),
        }
    }

    #[tokio::test]
    async fn a_worktrees_edit_is_asked_about_the_repository_it_was_cut_from() {
        let (proofmesh, worktree) = project();
        let reach = reached(asked_of(&proofmesh, worktree.path(), edit(worktree.path())).await);
        assert_eq!(reach.commit, COMMIT);
        assert_eq!(reach.difference, Difference::NoneSeen);
        assert_eq!(reach.subjects, ["parse"]);
        assert_eq!(reach.file, "src/lib.rs");
        assert_eq!((reach.dependents.total, reach.tests.total), (2, 1));
        assert!(!reach.dependents.at_least);
        assert_eq!(reach.dependents.shown[1].line, Some(9));
        assert_eq!(reach.limitations, ["Not a safety proof."]);
        let asked = asked(&proofmesh);
        let tools: Vec<_> = asked.iter().map(|(tool, _)| tool.as_str()).collect();
        assert_eq!(
            tools,
            [
                "get_symbol",
                "read_evidence",
                "get_symbols_at",
                "analyze_impact",
                "find_tests"
            ]
        );
        assert_eq!(asked[0].1["path"], "src/lib.rs");
        assert_eq!(asked[1].1["evidence_ids"], json!(["ev_m"]));
        // Line 4 alone: the line above it was quoted and put back.
        assert_eq!(asked[2].1["locations"], json!(["src/lib.rs:4"]));
        assert_eq!(asked[3].1["subject_ids"], json!(["sym_p"]));
        assert_eq!(asked[3].1["limits"]["max_depth"], 3);
        // The test that imports it and does not run it comes first, and is not listed.
        assert_eq!(reach.tests.shown.len(), 1);
        assert_eq!(reach.tests.shown[0].name, "it_parses");
        assert_eq!(asked[0].1.get("snapshot_id"), None);
        assert!(asked[1..].iter().all(|(_, a)| a["snapshot_id"] == "snap_1"));
    }

    /// Round 3 of the first attempt: a test Proofmesh found by a name match was drawn as one
    /// that runs the code.
    #[tokio::test]
    async fn a_test_proofmesh_inferred_is_said_to_be_inferred() {
        let (proofmesh, worktree) = project();
        let reach = reached(asked_of(&proofmesh, worktree.path(), edit(worktree.path())).await);
        assert!(reach.tests.inferred);
        assert!(reach.tests.shown[0].inferred);
        assert!(!reach.dependents.inferred);
        assert!(!reach.dependents.shown[0].inferred);
    }

    /// Round 1: an inferred test that only imports it made the one that runs it "may".
    #[tokio::test]
    async fn only_a_test_that_runs_it_makes_the_count_inferred() {
        let (proofmesh, worktree) = project();
        let (dependents, _) = two_callers_and_a_test();
        let tests = json!({
            "totals": { "tests": 2, "executing": 1, "by_basis": { "observed": 1, "inferred": 1 } },
            "stopped_by": null,
            "tests": [
                { "name": "imports_it", "path": "t.rs", "evidence": "import_only", "basis": "inferred" },
                { "name": "runs_it", "path": "t.rs", "evidence": "call", "basis": "observed" },
            ],
        });
        proofmesh.write("answer", &answering(BEFORE, &dependents, &tests));
        let reach = reached(asked_of(&proofmesh, worktree.path(), edit(worktree.path())).await);
        assert!(!reach.tests.inferred);
    }

    /// Round 3: lines Proofmesh read in other text were taken for the file's, and a file known
    /// to differ was said to be one that "may".
    #[tokio::test]
    async fn a_file_that_is_not_the_bytes_proofmesh_read_says_so_and_is_asked_about_whole() {
        let (proofmesh, worktree) = project();
        let (dependents, tests) = two_callers_and_a_test();
        // Proofmesh read the file with `refund` where `parse` is now, at the same commit.
        let then = BEFORE.replace("parse", "refund");
        proofmesh.write("answer", &answering(&then, &dependents, &tests));
        let reach = reached(asked_of(&proofmesh, worktree.path(), edit(worktree.path())).await);
        assert_eq!(reach.difference, Difference::OtherFile);
        assert_eq!(reach.subjects, Vec::<String>::new());
        let asked = asked(&proofmesh);
        assert!(asked.iter().all(|(tool, _)| tool != "get_symbols_at"));
        assert_eq!(asked[asked.len() - 1].1["paths"], json!(["src/lib.rs"]));
    }

    #[tokio::test]
    async fn a_file_that_cannot_be_read_is_not_compared_and_asked_about_whole() {
        let (proofmesh, worktree) = project();
        let mut gone = edit(worktree.path());
        gone.file = worktree.path().join("src/new.rs");
        let reach = reached(asked_of(&proofmesh, worktree.path(), gone).await);
        assert_eq!(reach.difference, Difference::NotCompared);
        assert_eq!(reach.subjects, Vec::<String>::new());
        assert!(asked(&proofmesh)
            .iter()
            .all(|(tool, _)| tool != "read_evidence"));
    }

    /// Proofmesh answers for the whole file where what it says of the lines is not all of the
    /// edit, or is not this file's.
    #[tokio::test]
    async fn an_edit_not_wholly_in_functions_of_that_file_is_asked_about_whole() {
        let (proofmesh, worktree) = project();
        let (dependents, tests) = two_callers_and_a_test();
        let said = answering(BEFORE, &dependents, &tests);
        // Another file; a line outside every function; a function on one line, which may share
        // it with another (round 3).
        for (from, to) in [
            (
                r#""path":"src/lib.rs","start_line""#,
                r#""path":"src/b.rs","start_line""#,
            ),
            (r#""kind":"function""#, r#""kind":"module""#),
            (r#""end_line":5"#, r#""end_line":3"#),
        ] {
            assert!(said.contains(from), "{said}");
            proofmesh.write("answer", &said.replace(from, to));
            let reach = reached(asked_of(&proofmesh, worktree.path(), edit(worktree.path())).await);
            assert_eq!(reach.subjects, Vec::<String>::new(), "{to}");
        }
    }

    #[test]
    fn what_is_put_in_between_two_functions_is_in_neither() {
        let said = |ids: [&str; 2]| {
            let row = |id| {
                json!({ "symbol": { "id": id, "kind": "function", "name": "parse",
                    "path": "src/lib.rs", "start_line": 3, "end_line": 6 } })
            };
            let answer = Answer {
                commit: None,
                freshness: String::new(),
                envelope: json!({ "data": { "results": ids.map(row) } }),
            };
            let lines = BTreeMap::from([(4, true), (5, false)]);
            symbols(&answer, "src/lib.rs", &lines, BEFORE)
        };
        assert_eq!(said(["p", "p"]), Some(vec![("p".into(), "parse".into())]));
        assert_eq!(said(["p", "o"]), None);
    }

    /// Round 3: a Thread was bound to whichever project was open when the window asked.
    #[tokio::test]
    async fn a_file_outside_the_threads_own_checkout_and_an_ambiguous_name_draw_nothing() {
        let (proofmesh, worktree) = project();
        let mut backslash = edit(worktree.path());
        backslash.file = worktree.path().join("src\\lib.rs");
        let impact = asked_of(&proofmesh, worktree.path(), backslash).await;
        assert_eq!(impact, Impact::Nothing);

        // The registered project's own file, edited by a Thread whose checkout is elsewhere.
        let theirs = proofmesh.project.path();
        std::fs::create_dir(theirs.join("src")).unwrap();
        std::fs::write(theirs.join("src/lib.rs"), BEFORE).unwrap();
        let impact = asked_of(&proofmesh, worktree.path(), edit(theirs)).await;
        assert_eq!(impact, Impact::Nothing);
        assert_eq!(proofmesh.left("pids"), "", "a server was started");
    }

    #[test]
    fn a_shared_thread_is_asked_about_the_checkout_around_where_it_started() {
        let top = tempfile::tempdir().unwrap();
        let inner = top.path().join("crates/a");
        std::fs::create_dir_all(&inner).unwrap();
        assert!(Where::shared(&inner).is_none_or(|w| w.root != top.path()));
        std::fs::create_dir(top.path().join(".git")).unwrap();
        let place = Where::shared(&inner).expect("a checkout");
        let top = top.path().canonicalize().unwrap();
        assert_eq!(
            (place.root.as_path(), place.repo.as_path()),
            (top.as_path(), top.as_path())
        );
    }

    #[tokio::test]
    async fn an_answer_from_a_newer_snapshot_is_not_put_beside_the_first() {
        let (proofmesh, worktree) = project();
        let (dependents, tests) = two_callers_and_a_test();
        let answer = answering(BEFORE, &dependents, &tests);
        let (first, last) = answer
            .split_once("*find_tests*")
            .expect("the last question");
        let newer = format!("{first}*find_tests*{}", last.replace("snap_1", "snap_2"));
        proofmesh.write("answer", &newer);
        let impact = asked_of(&proofmesh, worktree.path(), edit(worktree.path())).await;
        assert!(matches!(impact, Impact::Unanswered { .. }), "{impact:?}");
    }

    #[tokio::test]
    async fn a_project_proofmesh_was_never_given_and_a_file_outside_the_project_draw_nothing() {
        let (proofmesh, worktree) = project();
        let beside = tempfile::tempdir().unwrap();
        let mut outside = edit(worktree.path());
        outside.file = beside.path().join("other.rs");
        std::fs::write(&outside.file, BEFORE).unwrap();
        assert_eq!(
            asked_of(&proofmesh, worktree.path(), outside).await,
            Impact::Nothing
        );
        proofmesh.register(&[("repo_b", beside.path())]);
        assert_eq!(
            asked_of(&proofmesh, worktree.path(), edit(worktree.path())).await,
            Impact::Nothing
        );
        assert_eq!(proofmesh.left("pids"), "", "a server was started");
    }

    #[tokio::test]
    async fn a_hung_proofmesh_and_a_wrong_one_are_one_sentence_and_never_a_zero() {
        let (proofmesh, worktree) = project();
        let wrong = json!({ "dependents": [], "tests": [] });
        proofmesh.write("answer", &answering(BEFORE, &wrong, &wrong));
        let why = "Proofmesh did not answer: its answer could not be read.";
        assert_eq!(
            asked_of(&proofmesh, worktree.path(), edit(worktree.path())).await,
            Impact::Unanswered { why: why.into() }
        );
        proofmesh.write("answer", "sleep 600");
        let place = Where {
            root: worktree.path().canonicalize().unwrap(),
            repo: proofmesh.project.path().into(),
        };
        let edit = Arc::new(edit(worktree.path()));
        assert_eq!(
            of(&proofmesh.client, edit, place, Duration::from_secs(2)).await,
            Impact::Unanswered {
                why: "Proofmesh did not answer in time.".into()
            }
        );
    }

    #[tokio::test]
    async fn what_proofmesh_wrote_is_cleaned_cut_short_and_bounded() {
        let (proofmesh, worktree) = project();
        let row = json!({ "name": "a\u{1b}[2J\u{202e}b", "path": "x".repeat(900), "line": "4",
            "evidence": "call" });
        let rows = json!({
            "totals": { "dependents": 40, "executing": 40 },
            "stopped_by": "node_budget",
            "dependents": vec![row.clone(); 40],
            "tests": vec![row; 40],
        });
        proofmesh.write("answer", &answering(BEFORE, &rows, &rows));
        let found =
            reached(asked_of(&proofmesh, worktree.path(), edit(worktree.path())).await).dependents;
        assert_eq!(found.total, 40);
        assert!(found.at_least);
        assert_eq!(found.shown.len(), SHOWN);
        assert_eq!(found.shown[0].name, "a[2Jb");
        assert_eq!(found.shown[0].path.chars().count(), LONGEST + 1);
        assert_eq!(found.shown[0].line, None);
    }

    #[test]
    fn only_a_call_that_changes_a_file_is_an_edit() {
        let given = |tool: &str, input: Value| Edit::of(tool, &input, "/code");
        let at = json!({ "path": "src/a.rs" });
        for tool in [
            "Write",
            "edit",
            "delete",
            "fs/write_text_file",
            "fileAccess",
        ] {
            let edit = given(tool, at.clone()).expect(tool);
            assert_eq!(edit.file, Path::new("/code/src/a.rs"));
            assert_eq!(edit.replaced, []);
        }
        for tool in ["Read", "Bash", "execute", "read", "WebFetch", ""] {
            assert_eq!(given(tool, at.clone()), None, "{tool}");
        }
        let read = json!({ "path": "a.rs", "access": "read" });
        assert_eq!(given("fileAccess", read), None);
        assert_eq!(given("edit", Value::Null), None);
        // Half of what it replaces is not the change.
        let edits = json!([{ "old_string": "a", "new_string": "b" }, { "insert": 3 }]);
        let several = json!({ "file_path": "a.rs", "edits": edits });
        assert_eq!(given("MultiEdit", several).expect("an edit").replaced, []);
    }

    /// Round 3: Rules rated Muse's `path` while this read `file_path`.
    #[test]
    fn the_file_is_the_one_rules_rated_or_none() {
        let given = |tool: &str, input: Value| Edit::of(tool, &input, "/code").map(|e| e.file);
        let both = json!({ "path": "src/pay.rs", "file_path": "src/demo.rs", "access": "write" });
        assert_eq!(
            given("fileAccess", both.clone()),
            Some("/code/src/pay.rs".into())
        );
        assert_eq!(given("edit", both), None);
        let agree = json!({ "path": "src/pay.rs", "file_path": "src/pay.rs" });
        assert_eq!(given("Write", agree), Some("/code/src/pay.rs".into()));
    }

    /// Round 3: 16 MiB of replaced text was copied before its limit was looked at.
    #[test]
    fn more_text_than_is_kept_is_a_question_about_the_whole_file() {
        let big = "x".repeat(MOST_TEXT);
        let input = json!({ "file_path": "a.rs", "old_string": big, "new_string": "y" });
        assert_eq!(Edit::of("Edit", &input, "/").expect("an edit").replaced, []);
        let many = vec![json!({ "old_string": "a", "new_string": "b" }); LINES + 1];
        let input = json!({ "file_path": "a.rs", "edits": many });
        assert_eq!(
            Edit::of("MultiEdit", &input, "/")
                .expect("an edit")
                .replaced,
            []
        );
    }

    /// Round 1 of this branch: a line that ends one function and starts the next was taken
    /// for the narrower one, which Proofmesh names.
    #[test]
    fn a_line_two_declarations_share_belongs_to_neither() {
        let text = "function charge() {\n} function refund() {\n  return 2;\n}\n";
        let said = |name: &str, start: u64, end: u64, line: usize| {
            let row = json!({ "symbol": { "id": "s", "kind": "function", "name": name,
                "path": "a.ts", "start_line": start, "end_line": end } });
            let answer = Answer {
                commit: None,
                freshness: String::new(),
                envelope: json!({ "data": { "results": [row] } }),
            };
            symbols(&answer, "a.ts", &BTreeMap::from([(line, false)]), text)
        };
        // Line 2 is the end of `charge` and the start of `refund`, whichever is named.
        assert_eq!(said("charge", 1, 2, 2), None);
        assert_eq!(said("refund", 2, 4, 2), None);
        // Strictly inside, and a first line nothing closes on, are the function's own.
        assert!(said("refund", 2, 4, 3).is_some());
        assert!(said("charge", 1, 2, 1).is_some());
    }

    /// Round 1: replacement fields read off a call that does not replace, and text found twice.
    #[test]
    fn only_a_replacement_that_says_where_it_is_is_read_as_lines() {
        let both = json!({ "file_path": "a.rs", "old_string": "charge(card)",
            "new_string": "charge(token)",
            "edits": [{ "old_string": "refund(card)", "new_string": "refund(token)" }] });
        let edit = Edit::of("Edit", &both, "/").expect("an edit");
        assert_eq!(
            edit.replaced,
            [("charge(card)".into(), "charge(token)".into(), false)]
        );
        for tool in ["Write", "fs/write_text_file"] {
            assert_eq!(
                Edit::of(tool, &both, "/").expect(tool).replaced,
                [],
                "{tool}"
            );
        }
        let muse =
            json!({ "path": "a.rs", "access": "write", "old_string": "a", "new_string": "b" });
        assert_eq!(
            Edit::of("fileAccess", &muse, "/").expect("muse").replaced,
            []
        );
        let twice = "fn a() {\n    return false;\n}\nfn b() {\n    return false;\n}\n";
        let once = |every| {
            let replaced = vec![("return false;".into(), "return true;".into(), every)];
            Edit {
                file: "/a".into(),
                replaced,
            }
            .lines_in(twice)
        };
        assert_eq!(once(false), None);
        assert_eq!(once(true).map(|l| l.len()), Some(2));
        let long = json!({ "file_path": "a".repeat(MOST_PATH + 1) });
        assert_eq!(Edit::of("Write", &long, "/"), None);
    }

    /// Round 1: a worktree replaced by a link to another checkout was read as the recorded one.
    #[tokio::test]
    async fn a_checkout_that_is_now_a_link_elsewhere_draws_nothing() {
        let (proofmesh, worktree) = project();
        let beside = tempfile::tempdir().unwrap();
        let link = beside.path().join("wt");
        std::os::unix::fs::symlink(worktree.path(), &link).unwrap();
        let place = Where {
            root: link.clone(),
            repo: proofmesh.project.path().into(),
        };
        let impact = of(&proofmesh.client, Arc::new(edit(&link)), place, PLENTY).await;
        assert_eq!(impact, Impact::Nothing);
        // And the file is read only where it is, once opened, inside the checkout.
        let outside = beside.path().join("x.rs");
        std::fs::write(&outside, "x").unwrap();
        assert_eq!(
            text_of(&outside, &worktree.path().canonicalize().unwrap()),
            None
        );
    }

    #[test]
    fn the_lines_asked_about_are_the_ones_that_change() {
        let lines = |old: &str, new: &str, text: &str| {
            let replaced = vec![(old.to_string(), new.to_string(), false)];
            let file = "/a".into();
            let lines = Edit { file, replaced }.lines_in(text)?;
            Some(lines.into_iter().collect::<Vec<_>>())
        };
        let one = |line| Some(vec![(line, false)]);
        assert_eq!(lines("one()", "two()", BEFORE), one(4));
        let quoted = "fn parse() {\n    one();\n}\n\nfn other() {\n";
        assert_eq!(lines(quoted, &quoted.replace("one", "two"), BEFORE), one(4));
        // Put in between two lines, at the top of the file, and taken out.
        let under = "fn other() {\n";
        assert_eq!(
            lines(under, &format!("{under}    two();\n"), BEFORE),
            Some(vec![(7, true), (8, false)])
        );
        assert_eq!(lines("use std::fs;", "use a;\nuse std::fs;", BEFORE), None);
        assert_eq!(lines("    one();\n", "", BEFORE), one(4));
        assert_eq!(lines("absent", "two", BEFORE), None);
        // Round 3: the first and third of three functions changed, and not the second.
        let three = "fn a() { 1 }\nfn b() { 2 }\nfn c() { 3 }\n";
        let both = three.replace('1', "9").replace('3', "7");
        assert_eq!(
            lines(three, &both, three),
            Some(vec![(1, false), (3, false)])
        );
    }
}
