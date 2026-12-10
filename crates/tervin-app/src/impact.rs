//! What an agent's file edit reaches, asked of Proofmesh while the approval is on screen (#342).
//!
//! **Information, not policy.** The arbiter keeps an [`Edit`] beside the request it raised and
//! never looks at it again; [`of`] is called by the window, after the request is already there
//! to be answered. Nothing on the way to a decision reads what comes back.
//!
//! **It is Proofmesh's word about a commit**, not Tervin's about the file being edited. A Thread
//! usually runs in a worktree, which Proofmesh does not know: the question is about the main
//! checkout the worktree was cut from, so the answer carries the commit it was read at and
//! whether the agent's copy is something else.

use std::collections::BTreeMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use git_service::GitService;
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

/// The longest an index is taken to run. Proofmesh says when a snapshot was published and not
/// when it read each file, so a file written this shortly before may be another one.
const INDEXING: Duration = Duration::from_secs(10 * 60);

/// What Proofmesh calls a test that runs the code, beside the ones that only import or name it.
const RUNS: [&str; 4] = ["call", "transitive_call", "dispatch", "coverage"];

/// The most lines asked about one by one, and the most replacements looked for. Proofmesh's own
/// ceiling for one question; a change wider than that is asked about as the whole file.
const LINES: usize = 100;

/// The most of a file read to find the lines in it. A source file past a megabyte is generated.
const MOST_FILE: u64 = 1024 * 1024;

/// The most replaced text kept for one edit. Longer is asked about as the whole file.
const MOST_TEXT: usize = 64 * 1024;

/// A file an agent asked to change, as its tool call said it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Edit {
    file: PathBuf,
    /// Each piece of text taken out, with what goes in its place. Empty where the call did not
    /// say, which is a question about the whole file.
    replaced: Vec<(String, String)>,
}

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
        let text = |of: &Value, keys: &[&str]| {
            keys.iter()
                .find_map(|k| of[*k].as_str())
                .map(str::to_string)
        };
        let file = text(input, &["file_path", "notebook_path", "path", "abs_path"])
            .filter(|f| edits && !f.is_empty())?;
        let several = input["edits"].as_array().map(Vec::as_slice);
        let replaced: Vec<_> = several
            .unwrap_or_else(|| std::slice::from_ref(input))
            .iter()
            .map_while(|one| {
                Some((
                    text(one, &["old_string", "oldText"]).filter(|t| !t.is_empty())?,
                    text(one, &["new_string", "newText"])?,
                ))
            })
            .collect();
        let weight: usize = replaced.iter().map(|(a, b)| a.len() + b.len()).sum();
        let whole = weight > MOST_TEXT
            || replaced.len() > LINES
            || several.is_some_and(|all| all.len() != replaced.len());
        Some(Self {
            file: Path::new(cwd).join(file),
            replaced: if whole { Vec::new() } else { replaced },
        })
    }

    /// The lines of `text` this changes, counted from 1, or `None` where they cannot be told:
    /// the call named no text, or this is not the file it was written against.
    ///
    /// `true` is a line something is put in after. Its neighbour is asked about too, because
    /// only lines in one function on both sides say the new ones are in it.
    fn lines_in(&self, text: &str) -> Option<BTreeMap<usize, bool>> {
        let mut lines = BTreeMap::new();
        for (old, new) in &self.replaced {
            let (was, is): (Vec<_>, Vec<_>) = (old.lines().collect(), new.lines().collect());
            // What a call quotes to say where it is comes back unchanged, and can run into the
            // function above or below.
            let same = |(a, b): &(&&str, &&str)| a == b;
            let above = was.iter().zip(&is).take_while(same).count();
            let left = was.len().min(is.len()) - above;
            let below = was.iter().rev().zip(is.iter().rev()).take(left);
            let below = below.take_while(same).count();
            let (mut line, mut last, mut found) = (1, 0, false);
            for (at, _) in text.match_indices(old.as_str()) {
                found = true;
                line += text[last..at].matches('\n').count();
                last = at;
                let (from, to) = (line + above, line + was.len() - below);
                for changed in (from..to).take(LINES + 1) {
                    lines.entry(changed).or_insert(false);
                }
                if from >= to {
                    lines.insert(from.checked_sub(1).filter(|above| *above > 0)?, true);
                    lines.entry(from).or_insert(false);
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

/// What Tervin saw of the agent's own copy, beside what Proofmesh read.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Difference {
    /// This file is the one Proofmesh read and the commit is the agent's. Only this one file
    /// was compared, so it is not that there is no difference.
    NoneSeen,
    /// The same file, in a copy that is at another commit.
    OtherCommit,
    /// The file itself is not the one Proofmesh read.
    OtherFile,
    /// It could not be told: the main checkout's file has been written since Proofmesh read it,
    /// or one of the two could not be read.
    NotCompared,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Found {
    pub total: u64,
    /// Proofmesh stopped before it had looked everywhere [`DEPTH`] reaches.
    pub at_least: bool,
    pub shown: Vec<Place>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Place {
    pub name: String,
    pub path: String,
    pub line: Option<u64>,
}

/// What `edit` reaches, as Proofmesh has it, waiting at most `within`.
pub async fn of(proofmesh: &Proofmesh, edit: Edit, place: Where, within: Duration) -> Impact {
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
    edit: Edit,
    place: Where,
    deadline: Instant,
) -> Result<Option<Reach>, Unanswered> {
    let placed = {
        let file = edit.file.clone();
        off_thread(move || Checkout::of(&file, &place)).await?
    };
    let Some(at) = placed else {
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
    let locations = |lines: &mut dyn Iterator<Item = usize>| {
        let of = |line| format!("{}:{line}", at.file);
        json!({ "locations": lines.map(of).collect::<Vec<_>>() })
    };

    // Line 1, for the snapshot, and to hear that Proofmesh does not have the file.
    let known = ask("get_symbols_at", None, locations(&mut [1].into_iter())).await?;
    let first = &known.envelope["data"]["results"][0];
    if first["symbol"]["path"] != at.file && first["reason"] != "no_symbol" {
        let why = first["error"]["message"].as_str().ok_or_else(unreadable)?;
        return Err(Unanswered::Refused(clean_to(why, LONGEST)));
    }
    let snapshot = known.envelope["snapshot"]["id"]
        .as_str()
        .ok_or_else(unreadable)?;
    // Whole, because a short one can name a branch.
    let commit = known
        .commit
        .clone()
        .filter(|c| c.len() == 40 || c.len() == 64)
        .ok_or_else(|| Unanswered::Failed("it did not say which commit it read".into()))?;
    let same = |answer: &Answer| match answer.envelope["snapshot"]["id"] == snapshot {
        true => Ok(()),
        false => Err(unreadable()),
    };

    let published = known.envelope["snapshot"]["published_at"].as_str();
    let published = published
        .and_then(|when| chrono::DateTime::parse_from_rfc3339(when).ok())
        .map(SystemTime::from);
    let (difference, changed) = {
        let (at, commit) = (at.clone(), commit.clone());
        off_thread(move || {
            let (difference, text) = at.compared(&commit, published);
            let lines = text.and_then(|text| Some((edit.lines_in(&text)?, text)));
            (difference, lines)
        })
        .await?
    };
    let mut inside = Vec::new();
    if let Some((lines, text)) = &changed {
        let asked = locations(&mut lines.keys().copied());
        let found = ask("get_symbols_at", Some(snapshot), asked).await?;
        same(&found)?;
        inside = symbols(&found, &at.file, text, lines).unwrap_or_default();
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
    text: &str,
    lines: &BTreeMap<usize, bool>,
) -> Option<Vec<(String, String)>> {
    let rows = answer.envelope["data"]["results"].as_array()?;
    let mut inside: Vec<(String, String)> = Vec::new();
    // What the line above is in, where something is put in between it and the next.
    let mut both: Option<&str> = None;
    for (row, (line, after)) in rows.iter().zip(lines) {
        let symbol = &row["symbol"];
        let (id, name) = (symbol["id"].as_str()?, symbol["name"].as_str()?);
        let start = usize::try_from(symbol["start_line"].as_u64()?).ok()?;
        // A second reason to believe the lines are the ones Proofmesh read.
        let named = text
            .lines()
            .take(*line)
            .skip(start.checked_sub(1)?)
            .any(|l| l.contains(name));
        let elsewhere = both.is_some_and(|above| above != id);
        if symbol["kind"] == "module" || symbol["path"] != file || !named || elsewhere {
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
    Ok(Found {
        total,
        at_least: !stopped.is_null() && stopped != whole
            || answer.envelope["completion"]["timed_out"] == true,
        shown: rows
            .iter()
            .filter(|row| key != "tests" || RUNS.iter().any(|runs| row["evidence"] == *runs))
            .take(SHOWN)
            .filter_map(|row| {
                Some(Place {
                    name: clean_to(row["name"].as_str()?, LONGEST),
                    path: clean_to(row["path"].as_str()?, LONGEST),
                    line: row["line"].as_u64(),
                })
            })
            .collect(),
    })
}

fn unreadable() -> Unanswered {
    Unanswered::Failed("its answer could not be read".into())
}

/// How many questions may be reading the disk at once. A `git` that never returns keeps the
/// thread it is on, and the ones Allow and Deny are answered from are the same ones.
static READING: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(4);

async fn off_thread<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, Unanswered> {
    let unread = || Unanswered::Failed("the project could not be read".into());
    let turn = READING.acquire().await.map_err(|_| unread())?;
    tokio::task::spawn_blocking(move || {
        let done = work();
        drop(turn);
        done
    })
    .await
    .map_err(|_| unread())
}

/// Where a Thread works, as Tervin recorded it: the directory a call came with is the agent's
/// word, and so is everything in the checkout itself.
#[derive(Debug, Clone)]
pub struct Where {
    /// The worktree Tervin gave the Thread, or the project that is open.
    pub root: PathBuf,
    /// The repository that worktree was cut from, or the same project.
    pub repo: PathBuf,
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
    /// `None` for a file outside the checkout the Thread runs in, or a checkout that is no longer
    /// one of the project's. The agent chose the path and can write the checkout's `.git`, and
    /// another project is not what the person is being asked about.
    fn of(file: &Path, place: &Where) -> Option<Self> {
        let top = |dir: &Path| GitService.repo_root(dir)?.canonicalize().ok();
        let root = top(&place.root)?;
        // The directory and not the file, which may not be there yet.
        let dir = file.parent()?.canonicalize().ok()?;
        let file = dir.join(file.file_name()?);
        let file = file.strip_prefix(&root).ok()?.to_str()?.to_string();
        let project = GitService.main_checkout(&root)?;
        let recorded = GitService.main_checkout(&top(&place.repo)?)?;
        // Proofmesh reads a backslash as a slash, which is another file here.
        (project == recorded && !file.contains('\\')).then_some(Self {
            root,
            project,
            file,
        })
    }

    /// How this checkout differs from what Proofmesh read, and the file's text where the file
    /// does not.
    ///
    /// Proofmesh says which commit it read and not whether the checkout had changes on top, so
    /// the commit does not say what was in the file. What does is the main checkout's copy, if
    /// nothing has written it since: Proofmesh read that, and the agent's can be held against it.
    fn compared(
        &self,
        commit: &str,
        published: Option<SystemTime>,
    ) -> (Difference, Option<String>) {
        let ours = text_of(&self.root.join(&self.file));
        let theirs = text_of(&self.project.join(&self.file))
            .filter(|(_, written)| published.is_some_and(|at| *written + INDEXING < at));
        let (Some((ours, _)), Some((theirs, _))) = (ours, theirs) else {
            return (Difference::NotCompared, None);
        };
        if ours != theirs {
            return (Difference::OtherFile, None);
        }
        let difference = match GitService.resolve_commit(&self.root, "HEAD") {
            Ok(head) if head == commit => Difference::NoneSeen,
            Ok(_) => Difference::OtherCommit,
            Err(_) => Difference::NotCompared,
        };
        (difference, Some(ours))
    }
}

/// A file's text and when it was last written, where it is a file and no longer than
/// [`MOST_FILE`]. Nothing here waits for a writer that never comes.
fn text_of(path: &Path) -> Option<(String, SystemTime)> {
    let mut options = std::fs::OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let file = options.open(path).ok()?;
    let about = file.metadata().ok().filter(std::fs::Metadata::is_file)?;
    let mut text = String::new();
    let read = file.take(MOST_FILE + 1).read_to_string(&mut text).ok()?;
    // Not the time of writing, which a copy or an unpacked archive sets to what it likes.
    #[cfg(unix)]
    let written = {
        use std::os::unix::fs::MetadataExt;
        let seconds = u64::try_from(about.ctime()).ok()?;
        SystemTime::UNIX_EPOCH + Duration::from_secs(seconds + 1)
    };
    #[cfg(not(unix))]
    let written = about.modified().ok()?;
    (read as u64 <= MOST_FILE).then_some((text, written))
}

#[cfg(test)]
#[cfg(unix)]
pub(crate) mod tests {
    use super::*;
    use crate::proofmesh::tests::Scripted;

    /// Long enough for every script and git in one answer on a loaded machine.
    const PLENTY: Duration = Duration::from_secs(60);

    const BEFORE: &str = "use std::fs;\n\nfn parse() {\n    one();\n}\n\nfn other() {\n}\n";

    fn git(dir: &Path, args: &[&str]) -> String {
        let output = std::process::Command::new("git")
            .arg("-C")
            .arg(dir)
            .args(["-c", "user.name=T", "-c", "user.email=t@example.com"])
            .args(args)
            // A throwaway repository, read without this machine's own git settings.
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .output()
            .expect("git");
        assert!(output.status.success(), "{args:?}: {output:?}");
        String::from_utf8(output.stdout).unwrap().trim().to_string()
    }

    /// A Proofmesh that says `parse` is at every line but the first, with `dependents` and
    /// `tests` as the data of the two questions about it.
    pub(crate) fn answering(commit: &str, dependents: &Value, tests: &Value) -> String {
        let at_top =
            json!({ "id": "sym_m", "kind": "module", "name": "lib.rs", "path": "src/lib.rs" });
        let parse = json!({ "id": "sym_p", "kind": "function", "name": "parse",
            "path": "src/lib.rs", "start_line": 3 });
        let at = |symbol| json!({ "results": [{ "symbol": symbol }] });
        let said = |data: &Value| {
            json!({
                "snapshot": { "repository_id": "repo_a", "commit": commit, "id": "snap_1",
                    "published_at": "2999-01-01T00:00:00Z" },
                "freshness": { "status": "as_of_snapshot" },
                "data": data,
                "limitations": ["Not a safety proof."],
                "completion": { "timed_out": false },
            })
            .to_string()
            .replace('\'', "")
        };
        format!(
            r#"case "$line" in
  *lib.rs:1\"*) said='{}' ;;
  *get_symbols_at*) said='{}' ;;
  *analyze_impact*) said='{}' ;;
  *find_tests*) said='{}' ;;
esac
printf '{{"jsonrpc":"2.0","id":%s,"result":{{"structuredContent":%s}}}}\n' "$id" "$said""#,
            said(&at(at_top)),
            said(&at(parse)),
            said(dependents),
            said(tests),
        )
    }

    fn two_callers_and_a_test() -> (Value, Value) {
        (
            json!({
                "totals": { "dependents": 2 },
                "stopped_by": "max_depth",
                "dependents": [
                    { "name": "run", "path": "src/main.rs", "line": 4 },
                    { "name": "start", "path": "src/main.rs", "line": 9 },
                ],
            }),
            json!({
                "totals": { "tests": 2, "executing": 1 },
                "stopped_by": null,
                "tests": [
                    { "name": "imports_it", "path": "tests/other.rs", "line": 1,
                      "evidence": "import_only" },
                    { "name": "it_parses", "path": "tests/parse.rs", "line": 1, "evidence": "call" },
                ],
            }),
        )
    }

    /// A registered project with one commit, and a worktree of it, as a Thread is given.
    fn project() -> (Scripted, tempfile::TempDir, PathBuf, String) {
        let proofmesh = Scripted::answering("");
        let root = proofmesh.project.path();
        git(root, &["init", "-q"]);
        std::fs::create_dir(root.join("src")).unwrap();
        std::fs::write(root.join("src/lib.rs"), BEFORE).unwrap();
        git(root, &["add", "."]);
        git(root, &["commit", "-qm", "one"]);
        let commit = git(root, &["rev-parse", "HEAD"]);
        let beside = tempfile::tempdir().unwrap();
        let worktree = beside.path().join("worktree");
        git(root, &["worktree", "add", "-q", worktree.to_str().unwrap()]);
        let (dependents, tests) = two_callers_and_a_test();
        proofmesh.write("answer", &answering(&commit, &dependents, &tests));
        (proofmesh, beside, worktree, commit)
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
    async fn asked_of(
        proofmesh: &Scripted,
        worktree: &Path,
        edit: Edit,
        within: Duration,
    ) -> Impact {
        let place = Where {
            root: worktree.into(),
            repo: proofmesh.project.path().into(),
        };
        of(&proofmesh.client, edit, place, within).await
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
    async fn a_worktrees_edit_is_asked_about_its_main_checkout_and_answered_with_the_commit() {
        let (proofmesh, _beside, worktree, commit) = project();
        let reach = reached(asked_of(&proofmesh, &worktree, edit(&worktree), PLENTY).await);
        assert_eq!(reach.commit, commit);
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
                "get_symbols_at",
                "get_symbols_at",
                "analyze_impact",
                "find_tests"
            ]
        );
        // Line 4 alone: the line above it was quoted and put back.
        assert_eq!(asked[1].1["locations"], json!(["src/lib.rs:4"]));
        assert_eq!(asked[2].1["subject_ids"], json!(["sym_p"]));
        assert_eq!(asked[2].1["limits"]["max_depth"], 3);
        // The test that imports it and does not run it comes first, and is not listed.
        assert_eq!(reach.tests.shown.len(), 1);
        assert_eq!(reach.tests.shown[0].name, "it_parses");
        assert_eq!(asked[0].1.get("snapshot_id"), None);
        assert!(asked[1..].iter().all(|(_, a)| a["snapshot_id"] == "snap_1"));
    }

    #[tokio::test]
    async fn a_copy_that_is_not_the_snapshots_says_so_and_a_changed_file_is_asked_about_whole() {
        let (proofmesh, _beside, worktree, _) = project();
        std::fs::write(worktree.join("other.rs"), "").unwrap();
        git(&worktree, &["add", "."]);
        git(&worktree, &["commit", "-qm", "two"]);
        let moved = reached(asked_of(&proofmesh, &worktree, edit(&worktree), PLENTY).await);
        assert_eq!(moved.difference, Difference::OtherCommit);
        assert_eq!(moved.subjects, ["parse"]);

        std::fs::write(worktree.join("src/lib.rs"), format!("// one\n{BEFORE}")).unwrap();
        let changed = reached(asked_of(&proofmesh, &worktree, edit(&worktree), PLENTY).await);
        assert_eq!(changed.difference, Difference::OtherFile);
        assert_eq!(changed.subjects, Vec::<String>::new());
        let asked = asked(&proofmesh);
        assert_eq!(asked[asked.len() - 1].1["paths"], json!(["src/lib.rs"]));
    }

    #[tokio::test]
    async fn lines_are_proofmeshs_only_where_its_copy_has_not_been_written_since() {
        let (proofmesh, _beside, worktree, commit) = project();
        let (dependents, tests) = two_callers_and_a_test();
        let before = answering(&commit, &dependents, &tests).replace("2999-", "1999-");
        proofmesh.write("answer", &before);
        let reach = reached(asked_of(&proofmesh, &worktree, edit(&worktree), PLENTY).await);
        assert_eq!(reach.difference, Difference::NotCompared);
        assert_eq!(reach.subjects, Vec::<String>::new());
    }

    /// Proofmesh answers for the whole file where what it says of the lines is not all of the
    /// edit, or is not this file's.
    #[tokio::test]
    async fn an_edit_not_wholly_in_functions_of_that_name_in_that_file_is_asked_about_whole() {
        let (proofmesh, _beside, worktree, commit) = project();
        let (dependents, tests) = two_callers_and_a_test();
        let said = answering(&commit, &dependents, &tests);
        // A name the file does not have there; another file; a line outside every function.
        for (from, to) in [
            (r#""name":"parse""#, r#""name":"refund""#),
            (
                r#""path":"src/lib.rs","start_line""#,
                r#""path":"src/b.rs","start_line""#,
            ),
            (r#""kind":"function""#, r#""kind":"module""#),
        ] {
            assert!(said.contains(from), "{said}");
            proofmesh.write("answer", &said.replace(from, to));
            let reach = reached(asked_of(&proofmesh, &worktree, edit(&worktree), PLENTY).await);
            assert_eq!(reach.subjects, Vec::<String>::new(), "{to}");
        }
    }

    #[test]
    fn what_is_put_in_between_two_functions_is_in_neither() {
        let said = |ids: [&str; 2]| {
            let row = |id| {
                json!({ "symbol": { "id": id, "kind": "function", "name": "parse",
                    "path": "src/lib.rs", "start_line": 3 } })
            };
            let answer = Answer {
                commit: None,
                freshness: String::new(),
                envelope: json!({ "data": { "results": ids.map(row) } }),
            };
            let lines = BTreeMap::from([(4, true), (5, false)]);
            symbols(&answer, "src/lib.rs", BEFORE, &lines)
        };
        assert_eq!(said(["p", "p"]), Some(vec![("p".into(), "parse".into())]));
        assert_eq!(said(["p", "o"]), None);
    }

    /// The agent can write its worktree's `.git`, and what Proofmesh knows of another project is
    /// not its to have drawn.
    #[tokio::test]
    async fn a_worktree_pointed_at_another_repository_and_an_ambiguous_name_draw_nothing() {
        let (proofmesh, _beside, worktree, _) = project();
        let mut backslash = edit(&worktree);
        backslash.file = worktree.join("src\\lib.rs");
        let impact = asked_of(&proofmesh, &worktree, backslash, PLENTY).await;
        assert_eq!(impact, Impact::Nothing);

        let (other, _theirs, theirs, _) = project();
        proofmesh.register(&[("repo_a", &other.project.path().canonicalize().unwrap())]);
        std::fs::copy(theirs.join(".git"), worktree.join(".git")).unwrap();
        assert_eq!(GitService.main_checkout(&worktree), None);
        let impact = asked_of(&proofmesh, &worktree, edit(&worktree), PLENTY).await;
        assert_eq!(impact, Impact::Nothing);
        // And where that repository has it, it is still not the one Tervin cut it from.
        let place = Where {
            root: theirs.clone(),
            repo: worktree,
        };
        let impact = of(&proofmesh.client, edit(&theirs), place, PLENTY).await;
        assert_eq!(impact, Impact::Nothing);
        assert_eq!(proofmesh.left("pids"), "", "a server was started");
    }

    #[tokio::test]
    async fn an_answer_from_a_newer_snapshot_is_not_put_beside_the_first() {
        let (proofmesh, _beside, worktree, commit) = project();
        let (dependents, tests) = two_callers_and_a_test();
        let answer = answering(&commit, &dependents, &tests);
        let (first, last) = answer.split_once("find_tests").expect("the last question");
        let newer = format!("{first}find_tests{}", last.replace("snap_1", "snap_2"));
        proofmesh.write("answer", &newer);
        let impact = asked_of(&proofmesh, &worktree, edit(&worktree), PLENTY).await;
        assert!(matches!(impact, Impact::Unanswered { .. }), "{impact:?}");
    }

    #[tokio::test]
    async fn a_project_proofmesh_was_never_given_and_a_file_outside_the_project_draw_nothing() {
        let (proofmesh, beside, worktree, _) = project();
        let mut outside = edit(&worktree);
        outside.file = beside.path().join("other.rs");
        std::fs::write(&outside.file, BEFORE).unwrap();
        assert_eq!(
            asked_of(&proofmesh, &worktree, outside, PLENTY).await,
            Impact::Nothing
        );
        proofmesh.register(&[("repo_b", beside.path())]);
        assert_eq!(
            asked_of(&proofmesh, &worktree, edit(&worktree), PLENTY).await,
            Impact::Nothing
        );
        assert_eq!(proofmesh.left("pids"), "", "a server was started");
    }

    #[tokio::test]
    async fn a_hung_proofmesh_and_a_wrong_one_are_one_sentence_and_never_a_zero() {
        let (proofmesh, _beside, worktree, commit) = project();
        let wrong = json!({ "dependents": [], "tests": [] });
        proofmesh.write("answer", &answering(&commit, &wrong, &wrong));
        let why = "Proofmesh did not answer: its answer could not be read.";
        assert_eq!(
            asked_of(&proofmesh, &worktree, edit(&worktree), PLENTY).await,
            Impact::Unanswered { why: why.into() }
        );
        proofmesh.write("answer", "sleep 600");
        assert_eq!(
            asked_of(
                &proofmesh,
                &worktree,
                edit(&worktree),
                Duration::from_secs(2)
            )
            .await,
            Impact::Unanswered {
                why: "Proofmesh did not answer in time.".into()
            }
        );
    }

    #[tokio::test]
    async fn what_proofmesh_wrote_is_cleaned_cut_short_and_bounded() {
        let (proofmesh, _beside, worktree, commit) = project();
        let row = json!({ "name": "a\u{1b}[2J\u{202e}b", "path": "x".repeat(900), "line": "4",
            "evidence": "call" });
        let rows = json!({
            "totals": { "dependents": 40, "executing": 40 },
            "stopped_by": "node_budget",
            "dependents": vec![row.clone(); 40],
            "tests": vec![row; 40],
        });
        proofmesh.write("answer", &answering(&commit, &rows, &rows));
        let found =
            reached(asked_of(&proofmesh, &worktree, edit(&worktree), PLENTY).await).dependents;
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

    #[test]
    fn the_lines_asked_about_are_the_ones_that_change() {
        let lines = |old: &str, new: &str| {
            let replaced = vec![(old.to_string(), new.to_string())];
            let file = "/a".into();
            let lines = Edit { file, replaced }.lines_in(BEFORE)?;
            Some(lines.into_iter().collect::<Vec<_>>())
        };
        let one = |line| Some(vec![(line, false)]);
        assert_eq!(lines("one()", "two()"), one(4));
        let quoted = "fn parse() {\n    one();\n}\n\nfn other() {\n";
        assert_eq!(lines(quoted, &quoted.replace("one", "two")), one(4));
        // Put in between two lines, at the top of the file, and taken out.
        let under = "fn other() {\n";
        assert_eq!(
            lines(under, &format!("{under}    two();\n")),
            Some(vec![(7, true), (8, false)])
        );
        assert_eq!(lines("use std::fs;", "use a;\nuse std::fs;"), None);
        assert_eq!(lines("    one();\n", ""), one(4));
        assert_eq!(lines("absent", "two"), None);
    }
}
