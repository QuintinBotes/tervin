//! Tervin as a client of one MCP server: the person's own `proofmesh mcp`.
//!
//! Proofmesh answers questions about a project's code (what calls this, what a change reaches,
//! which tests cover it) and most of its answers are reachable over MCP alone. The owner's yes
//! of 2026-12-10 (#341) is for exactly this: one named program, on this machine, over stdio,
//! asked through the read tools in [`READ_TOOLS`]. It is not a general MCP client, and there is
//! no configuration that makes it one.
//!
//! **What comes back is another program's text.** An [`Answer`] is drawn as Proofmesh's, with
//! the commit it was read at, and never as something Tervin knows. Nothing here is policy: an
//! answer does not change what Rules decides.
//!
//! **Nothing runs until something asks.** There is no probe at launch, no timer and no restart
//! in the background; a child that died is started again by the next question.

use std::collections::HashMap;
use std::ffi::OsString;
use std::os::unix::fs::DirBuilderExt;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use serde_json::{json, Map, Value};
use tervin_core::binaries;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, ChildStdout};
use tokio::time::{timeout_at, Instant};

use crate::macos::notify::program::clean;

/// The tools Tervin calls, checked here before anything is started or sent.
///
/// Proofmesh serves dozens, some of which start an index, save a note or prepare a command for a
/// person to approve. `verify_claim` keeps a record of the claim in Proofmesh's own data
/// directory; none of the eight touches the project or runs its code. `get_symbol` and
/// `read_evidence` say which bytes of a file Proofmesh read (#342). `get_verification` reads a
/// recipe an agent prepared, for the person to read before approving it (#344).
pub const READ_TOOLS: [&str; 8] = [
    "workspace_status",
    "get_symbol",
    "read_evidence",
    "get_symbols_at",
    "analyze_impact",
    "find_tests",
    "verify_claim",
    "get_verification",
];

/// The longest one question may take, whatever the caller allows. Proofmesh's own default
/// deadline for a query is ten seconds, so a longer wait is for a server that is stuck.
pub const LONGEST_CALL: Duration = Duration::from_secs(10);

/// The most one answer may weigh. Proofmesh stops its data at 64 KiB unless asked for more and
/// sends it twice in one line (as text and as JSON); 124 KiB is the largest one measured.
const MAX_ANSWER_BYTES: usize = 1024 * 1024;

/// How long a project's questions go unasked after the `count`th failure in a row: a second,
/// doubling to a minute, so a broken install costs a process a minute rather than one per
/// question.
fn backoff(count: u32) -> Duration {
    Duration::from_secs((1u64 << count.saturating_sub(1).min(6)).min(60))
}

/// What Proofmesh said. Untrusted: it quotes the project's files, and Proofmesh wrote the rest.
#[derive(Debug, Clone)]
pub struct Answer {
    /// The commit the snapshot was read at, or `None` where Proofmesh named none.
    pub commit: Option<String>,
    /// Proofmesh's word for how current it is: `as_of_snapshot`, `current`.
    pub freshness: String,
    /// The whole answer as it was sent: `data`, `limitations`, and `completion`, which says
    /// whether it was cut short.
    pub envelope: Value,
}

/// Why there is no answer.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum Unanswered {
    #[error("Tervin does not call Proofmesh's `{0}`.")]
    NotAllowed(String),
    /// Not installed, or Tervin could not tell; [`binaries::Located::note`] says which.
    #[error("{0}")]
    NotFound(String),
    #[error("Proofmesh does not know this project.")]
    NotRegistered,
    #[error("Proofmesh did not answer in time.")]
    TimedOut,
    /// It could not be talked to. The reason is Tervin's, and quotes nothing it sent.
    #[error("Proofmesh did not answer: {0}.")]
    Failed(String),
    /// It answered, and the answer was no. The reason is Proofmesh's own, cleaned and cut short.
    #[error("Proofmesh said: {0}")]
    Refused(String),
}

fn failed(why: impl Into<String>) -> Unanswered {
    Unanswered::Failed(why.into())
}

/// Every Proofmesh child this process holds, one per project.
#[derive(Default)]
pub struct Proofmesh {
    children: parking_lot::Mutex<HashMap<PathBuf, Arc<Slot>>>,
    /// A scripted server in place of the installed one, for a test.
    program: Option<Program>,
}

/// One project's child.
#[derive(Default)]
struct Slot {
    /// Apart from its pipes, so quitting can end it while a question is in flight. Emptying
    /// this kills it (`kill_on_drop`).
    process: parking_lot::Mutex<Option<Child>>,
    /// Held for the length of one question, so two never share the pipes.
    talk: tokio::sync::Mutex<Talk>,
}

#[derive(Default)]
struct Talk {
    /// Taken out for the length of a question and put back once it is answered, so a question
    /// nobody waited for never leaves its answer to be read as the next one's.
    pipes: Option<Pipes>,
    failure: Option<Failure>,
}

struct Failure {
    count: u32,
    until: Instant,
    why: Unanswered,
}

impl Proofmesh {
    /// Ask about `project`, waiting at most `within`.
    ///
    /// `arguments` are the tool's own. Which repository, which envelope and `freshness` are set
    /// here over whatever they say: the first is what keeps one project's answer from another,
    /// and `freshness: "strict"` would start an index.
    pub async fn ask(
        &self,
        project: &Path,
        tool: &str,
        arguments: Map<String, Value>,
        within: Duration,
    ) -> Result<Answer, Unanswered> {
        if !READ_TOOLS.contains(&tool) {
            return Err(Unanswered::NotAllowed(tool.to_string()));
        }
        let deadline = Instant::now() + within.min(LONGEST_CALL);
        let root = std::fs::canonicalize(project).map_err(|_| Unanswered::NotRegistered)?;
        let slot = Arc::clone(self.children.lock().entry(root.clone()).or_default());
        let mut talk = timeout_at(deadline, slot.talk.lock())
            .await
            .map_err(|_| Unanswered::TimedOut)?;
        if let Some(failure) = &talk.failure {
            if Instant::now() < failure.until {
                return Err(failure.why.clone());
            }
        }

        let mut pipes = talk.pipes.take();
        let answered = timeout_at(
            deadline,
            self.converse(&slot, &mut pipes, &root, deadline, tool, arguments),
        )
        .await
        .unwrap_or(Err(Unanswered::TimedOut));
        match &answered {
            Err(why @ (Unanswered::TimedOut | Unanswered::Failed(_))) => {
                slot.process.lock().take();
                let count = talk.failure.as_ref().map_or(1, |f| f.count + 1);
                talk.failure = Some(Failure {
                    count,
                    until: Instant::now() + backoff(count),
                    why: why.clone(),
                });
            }
            _ => {
                talk.pipes = pipes;
                talk.failure = None;
            }
        }
        answered
    }

    async fn converse(
        &self,
        slot: &Slot,
        pipes: &mut Option<Pipes>,
        root: &Path,
        deadline: Instant,
        tool: &str,
        arguments: Map<String, Value>,
    ) -> Result<Answer, Unanswered> {
        let given = self.program.clone();
        let of = root.to_path_buf();
        // Off the async threads: it may ask the login shell for its PATH, and it runs a process.
        let (program, repository) = tokio::task::spawn_blocking(move || {
            let program = given.map_or_else(Program::find, Ok)?;
            let repository = program.repository(&of, deadline)?;
            Ok((program, repository))
        })
        .await
        .map_err(|_| failed("it could not be started"))??;

        let running = matches!(
            slot.process.lock().as_mut().map(Child::try_wait),
            Some(Ok(None))
        );
        let talking = match pipes.take().filter(|_| running) {
            Some(pipes) => pipes,
            None => {
                let (child, mut fresh) = program.start()?;
                // Whatever was here before dies as it is replaced: one child per project.
                *slot.process.lock() = Some(child);
                fresh.handshake().await?;
                fresh
            }
        };
        pipes
            .insert(talking)
            .call(&repository, tool, arguments)
            .await
    }

    /// End every child. For the way out; a question still in flight fails.
    ///
    /// Tervin dying without reaching this ends them too: each reads its stdin to the end and
    /// exits there. This is for one too busy to read.
    pub fn stop_all(&self) {
        for slot in self.children.lock().values() {
            slot.process.lock().take();
        }
    }
}

/// How long `proofmesh completeness` may take. It indexes a side that has no snapshot yet and
/// waits for it, which is minutes on a large repository; past this the answer is "it did not
/// answer in time", never a part of one.
pub const LONGEST_REACH: Duration = Duration::from_secs(300);

/// How long `proofmesh export` may take: it streams a sealed snapshot and indexes nothing.
const LONGEST_EXPORT: Duration = Duration::from_secs(60);

/// The most rows of one kind a [`Reach`] carries; the count says how many there were.
const MAX_ROWS: usize = 200;

/// What a change reaches, as `proofmesh completeness` and `proofmesh tests --changed` said it
/// (#340). Drawn as Proofmesh's, with the snapshot and commit it read.
#[derive(Debug, Clone, Default, PartialEq, serde::Serialize)]
pub struct Reach {
    /// The commits compared: where the change forked, and the commit it stands on now.
    pub base: String,
    pub head: String,
    /// The snapshot of `head` Proofmesh answered from, and its commit.
    pub snapshot: Option<String>,
    pub commit: Option<String>,
    pub changed_symbols: u64,
    pub dependents: u64,
    /// Every dependent neither changed nor tested, counted; `neither` lists the first
    /// [`MAX_ROWS`].
    pub neither_count: u64,
    pub neither: Vec<Dependent>,
    /// The test files that reach a changed symbol or a dependent of one.
    pub tests: Vec<String>,
    /// Why that list may miss tests, in Proofmesh's words; empty where it said it is whole.
    pub tests_incomplete: Vec<String>,
    /// What Proofmesh says this kind of answer cannot tell, and that it was cut short.
    pub limitations: Vec<String>,
    /// Set by the caller: the checkout has uncommitted work, which no commit holds.
    pub uncommitted: bool,
}

/// One dependent of a changed symbol that no change and no test touches.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Dependent {
    pub name: String,
    pub path: String,
    pub line: u64,
    /// `calls`, `imports`, `references` ...: how it depends.
    pub relation: String,
    /// `observed` or `inferred`: whether a resolver saw it or a name match suggests it.
    pub basis: String,
    /// The changed symbol it depends on.
    pub on_name: String,
    pub on_path: String,
    pub on_line: u64,
}

impl Proofmesh {
    /// What the commits `base..head` of the repository at `project` reach, per Proofmesh's CLI.
    ///
    /// Blocking, and for a person's press only: it may index `head` first. The repository is
    /// the project's main checkout, where a Task's branch is reachable too, so an agent's copy
    /// is never registered or indexed in place.
    pub fn reach(&self, project: &Path, base: &str, head: &str) -> Result<Reach, Unanswered> {
        let is_commit =
            |c: &str| (4..=64).contains(&c.len()) && c.bytes().all(|b| b.is_ascii_hexdigit());
        if !is_commit(base) || !is_commit(head) {
            return Err(failed("Tervin did not name two commits"));
        }
        let program = self.program.clone().map_or_else(Program::find, Ok)?;
        let root = std::fs::canonicalize(project).map_err(|_| Unanswered::NotRegistered)?;
        let deadline = Instant::now() + LONGEST_REACH;
        let repository = program.repository(&root, deadline)?;
        let range = format!("{base}..{head}");

        // 0: no dependent is neither; 1: one is. 2 is a usage error or an unknown commit.
        let found = program.json(
            &["completeness", &repository, &range, "--json"],
            &[0, 1],
            deadline,
        )?;
        if found["snapshot"]["repository_id"] != repository.as_str() {
            return Err(failed("its answer was not about this project"));
        }
        // 0: answered; 3: it may miss tests, and says why in `incomplete`.
        let tests = program.json(
            &["tests", &repository, "--changed", &range, "--json"],
            &[0, 3],
            deadline,
        )?;

        // Proofmesh answers about the commits it was asked about, in the shape it documents, or
        // the answer is no answer: a missing field read as zero would draw "no impact".
        let data = &found["data"];
        let same = |v: &Value| v["base"]["commit"] == base && v["head"]["commit"] == head;
        let whole = data["changed"].is_array()
            && ["changed_symbols", "dependents", "neither"]
                .iter()
                .all(|k| data["totals"][k].is_u64())
            && tests["tests"].is_array()
            && tests["incomplete"].is_array();
        if !same(data) || !same(&tests) {
            return Err(failed("its answer was about other commits"));
        }
        if !whole {
            return Err(failed("its answer was not one Tervin can read"));
        }
        let text = |v: &Value| tidy(v.as_str().unwrap_or_default());
        let number = |v: &Value| v.as_u64().unwrap_or_default();
        let mut neither = Vec::new();
        for changed in data["changed"].as_array().into_iter().flatten() {
            for dependent in changed["dependents"].as_array().into_iter().flatten() {
                if dependent["status"] == "neither" && neither.len() < MAX_ROWS {
                    neither.push(Dependent {
                        name: text(&dependent["name"]),
                        path: text(&dependent["path"]),
                        line: number(&dependent["line"]),
                        relation: text(&dependent["relation"]),
                        basis: text(&dependent["basis"]),
                        on_name: text(&changed["name"]),
                        on_path: text(&changed["path"]),
                        on_line: number(&changed["line"]),
                    });
                }
            }
        }
        let mut limitations: Vec<String> = found["limitations"]
            .as_array()
            .into_iter()
            .flatten()
            .map(text)
            .collect();
        if found["completion"]["truncated"] == true {
            limitations.push("Proofmesh cut this answer short.".into());
        }
        let strings = |v: &Value| -> Vec<String> {
            v.as_array()
                .into_iter()
                .flatten()
                .take(MAX_ROWS)
                .map(|s| match s {
                    Value::String(s) => tidy(s),
                    // A test row is an object with its path; a reason may be either.
                    other => other["path"]
                        .as_str()
                        .map_or_else(|| tidy(&other.to_string()), tidy),
                })
                .collect()
        };
        Ok(Reach {
            base: base.into(),
            head: head.into(),
            // The head's own snapshot: the envelope's is the project's current one, which can be
            // of another commit.
            snapshot: data["head"]["snapshot_id"].as_str().map(tidy),
            commit: Some(head.into()),
            changed_symbols: number(&data["totals"]["changed_symbols"]),
            dependents: number(&data["totals"]["dependents"]),
            neither_count: number(&data["totals"]["neither"]),
            neither,
            tests: strings(&tests["tests"]),
            tests_incomplete: strings(&tests["incomplete"]),
            limitations,
            uncommitted: false,
        })
    }
}

impl Proofmesh {
    /// The installed `proofmesh`, where it knows the project at `project`: what a launch may
    /// be offered (#339). It lists the repositories it knows, and starts nothing else.
    pub fn offer(&self, project: &Path) -> Result<PathBuf, Unanswered> {
        let program = self.program.clone().map_or_else(Program::find, Ok)?;
        let root = std::fs::canonicalize(project).map_err(|_| Unanswered::NotRegistered)?;
        program.repository(&root, Instant::now() + LONGEST_CALL)?;
        Ok(program.path)
    }

    /// The project's current snapshot exported as CSV into a directory of Tervin's own, handed
    /// to `read` and removed after (#345). A press in the Graph surface, and nothing else.
    pub fn export<T>(
        &self,
        project: &Path,
        read: impl FnOnce(&Path) -> Result<T, String>,
    ) -> Result<T, String> {
        let program = self
            .program
            .clone()
            .map_or_else(Program::find_without_probe, Ok)
            .map_err(|e| e.to_string())?;
        let root =
            std::fs::canonicalize(project).map_err(|_| Unanswered::NotRegistered.to_string())?;
        let deadline = Instant::now() + LONGEST_EXPORT;
        let repository = program
            .repository(&root, deadline)
            .map_err(|e| e.to_string())?;
        // Readable by this user alone, and removed whatever the export or the read did.
        let dir = std::env::temp_dir().join(format!("tervin-proofmesh-{}", uuid::Uuid::new_v4()));
        std::fs::DirBuilder::new()
            .mode(0o700)
            .create(&dir)
            .map_err(|e| {
                format!("Tervin could not make a directory for Proofmesh's export ({e}).")
            })?;
        // Proofmesh makes this directory itself and refuses one that exists.
        let out = dir.join("export");
        let mut command = program.command();
        command
            .args(["export", &repository, "--format", "csv", "--out"])
            .arg(&out);
        let left = deadline.saturating_duration_since(Instant::now());
        let answer = match binaries::run_bounded(&mut command, left, 64 * 1024) {
            Ok((status, _)) if status.success() => read(&out),
            Ok(_) => Err("Proofmesh could not export this project's snapshot. Index it with proofmesh index first.".into()),
            Err(binaries::RunFailure::TimedOut) => Err(Unanswered::TimedOut.to_string()),
            Err(_) => Err(failed("it could not be started").to_string()),
        };
        let _ = std::fs::remove_dir_all(&dir);
        answer
    }

    /// A client of `program` in place of the installed one, for a test outside this module.
    #[cfg(test)]
    pub(crate) fn scripted(program: PathBuf) -> Self {
        Self {
            program: Some(Program {
                path: program,
                search: "/usr/bin:/bin".into(),
                data_dir: None,
            }),
            ..Self::default()
        }
    }
}

/// What `proofmesh status` says of the project's current snapshot, and of the working tree beside
/// it (#343). Untrusted, like every [`Answer`].
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Status {
    pub snapshot: String,
    /// The commit the snapshot was built from, where Proofmesh named one.
    pub commit: Option<String>,
    /// The working tree, read now, is exactly what the snapshot was built from.
    pub current: bool,
    /// How many files differ from the snapshot.
    pub changed: u64,
    /// The index running now: its phase and count, as Proofmesh wrote them.
    pub indexing: Option<String>,
    /// The last index failed, and Proofmesh's reason.
    pub failed: Option<String>,
}

impl Proofmesh {
    /// The installed program and Proofmesh's id for the project at `project`, which must be a
    /// root it knows.
    ///
    /// `probe` is false for what runs without a press, which never starts the login shell.
    pub(crate) fn resolve(
        &self,
        project: &Path,
        probe: bool,
    ) -> Result<(Program, PathBuf, String), Unanswered> {
        let find = if probe {
            Program::find
        } else {
            Program::find_without_probe
        };
        let program = self.program.clone().map_or_else(find, Ok)?;
        let root = std::fs::canonicalize(project).map_err(|_| Unanswered::NotRegistered)?;
        let repository = program.repository(&root, Instant::now() + LONGEST_CALL)?;
        Ok((program, root, repository))
    }

    /// `proofmesh status --fresh` and `proofmesh status`, which start nothing: the first compares
    /// the working tree with the snapshot, the second names its commit and any index running.
    pub fn status(&self, project: &Path) -> Result<Status, Unanswered> {
        let (program, _, repository) = self.resolve(project, false)?;
        let deadline = Instant::now() + LONGEST_CALL;
        let fresh = program.json(
            &["status", &repository, "--fresh", "--json"],
            &[0],
            deadline,
        )?;
        let whole = program.json(&["status", &repository, "--json"], &[0], deadline)?;
        if fresh["repository_id"] != repository.as_str()
            || whole["snapshot"]["repository_id"] != repository.as_str()
        {
            return Err(failed("its answer was not about this project"));
        }
        let (Some(snapshot), Some(current), Some(changed)) = (
            fresh["snapshot_id"].as_str(),
            fresh["current"].as_bool(),
            fresh["changed_count"].as_u64(),
        ) else {
            return Err(failed("its answer was not one Tervin can read"));
        };
        // An index published between the two reads: neither describes the snapshot now.
        if whole["snapshot"]["id"] != snapshot {
            return Err(failed("its snapshot changed while Tervin read it"));
        }
        let job = whole["data"]["jobs"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|j| j["state"] == "running");
        Ok(Status {
            snapshot: tidy(snapshot),
            commit: whole["snapshot"]["commit"]
                .as_str()
                .filter(|c| (4..=64).contains(&c.len()) && c.bytes().all(|b| b.is_ascii_hexdigit()))
                .map(str::to_string),
            current,
            changed,
            indexing: job.map(|j| {
                let phase = tidy(j["phase"].as_str().unwrap_or("starting"));
                match (j["done"].as_u64(), j["total"].as_u64()) {
                    (Some(done), Some(total)) => format!("{phase} {done}/{total}"),
                    _ => phase,
                }
            }),
            failed: fresh["failed_job"]["error"]
                .as_str()
                .map(|e| tidy(e).chars().take(200).collect()),
        })
    }
}

/// [`clean`] with room for a sentence: Proofmesh's limitations run to three hundred characters.
pub(crate) fn tidy(text: &str) -> String {
    const LONGEST: usize = 600;
    let kept: String = text
        .chars()
        .map(|c| if c.is_whitespace() { ' ' } else { c })
        .filter(|c| {
            !c.is_control() && !matches!(c, '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}')
        })
        .collect();
    let joined = kept.split_whitespace().collect::<Vec<_>>().join(" ");
    match joined.char_indices().nth(LONGEST) {
        Some((at, _)) => format!("{}…", &joined[..at]),
        None => joined,
    }
}

/// The installed Proofmesh, and the whole environment it is given.
#[derive(Debug, Clone)]
pub(crate) struct Program {
    pub(crate) path: PathBuf,
    /// It is a Node script that finds `node` on its PATH.
    search: OsString,
    /// shortcut: Tervin's own environment only, so a value set in the login shell's files is not
    /// seen by a Tervin started from the Dock; ask the login shell when somebody has one.
    data_dir: Option<OsString>,
}

impl Program {
    fn find() -> Result<Self, Unanswered> {
        let located = binaries::locate("proofmesh");
        let path = located
            .path()
            // It is not started in this process's directory, where a relative path was found.
            .filter(|p| p.is_absolute())
            .ok_or_else(|| Unanswered::NotFound(located.note("proofmesh").unwrap_or_default()))?
            .to_path_buf();
        let dirs = binaries::search_dirs();
        Ok(Self {
            path,
            search: std::env::join_paths(dirs.iter().filter(|d| d.is_absolute()))
                .unwrap_or_default(),
            data_dir: std::env::var_os("PROOFMESH_DATA_DIR"),
        })
    }

    /// [`Self::find`] without asking the login shell, which the code map never starts
    /// (spec 053's review gate): the inherited PATH and the usual install places only.
    fn find_without_probe() -> Result<Self, Unanswered> {
        let located = binaries::locate_without_probe("proofmesh");
        let path = located
            .path()
            .filter(|p| p.is_absolute())
            .ok_or_else(|| Unanswered::NotFound(located.note("proofmesh").unwrap_or_default()))?
            .to_path_buf();
        // Its PATH is the one it was found on: the login shell's only where it already answered.
        let dirs = binaries::search_dirs_without_probe();
        Ok(Self {
            path,
            search: std::env::join_paths(dirs.iter().filter(|d| d.is_absolute()))
                .unwrap_or_default(),
            data_dir: std::env::var_os("PROOFMESH_DATA_DIR"),
        })
    }

    pub(crate) fn command(&self) -> std::process::Command {
        let mut command = std::process::Command::new(&self.path);
        command
            .env_clear()
            .env("PATH", &self.search)
            // Proofmesh runs git, and git in a partial clone fetches what it lacks; an empty
            // transport allowlist refuses that, as Tervin's own git does.
            .env("GIT_ALLOW_PROTOCOL", "")
            // Not the project: its repository is named in each question, and a directory
            // somebody else wrote is not where to start a program from.
            .current_dir("/")
            .stdin(Stdio::null())
            .stderr(Stdio::null());
        if let Some(dir) = &self.data_dir {
            command.env("PROOFMESH_DATA_DIR", dir);
        }
        command
    }

    /// Proofmesh's id for the repository at `root`.
    ///
    /// Asked of Proofmesh for every question, because the protocol has no quick way to say it:
    /// with one repository registered, a question that names none is answered about that one,
    /// whichever project it is. Not kept, because `proofmesh repo move` gives an id another
    /// root. A sixth of a second, measured with 26 registered.
    fn repository(&self, root: &Path, deadline: Instant) -> Result<String, Unanswered> {
        self.registered(root, deadline).map(|(id, _)| id)
    }

    /// The id and name Proofmesh's catalog gives the repository at `root`.
    ///
    /// Read from `list_repositories`' JSON rather than `proofmesh repo list`, whose lines carry
    /// a name and a root as written: one with a line break in it can end in a line that reads as
    /// another repository's, root and all (#636).
    fn registered(&self, root: &Path, deadline: Instant) -> Result<(String, String), Unanswered> {
        let root = root.to_str().ok_or(Unanswered::NotRegistered)?;
        let listed = self.catalog(deadline)?;
        let mut here = listed.iter().filter(|entry| entry["root"] == root);
        let (Some(entry), None) = (here.next(), here.next()) else {
            return Err(Unanswered::NotRegistered);
        };
        let id = entry["id"].as_str().filter(|id| {
            // Drawn in a command line, so its own grammar and nothing else.
            id.strip_prefix("repo_").is_some_and(|rest| {
                !rest.is_empty()
                    && rest.len() <= 64
                    && rest.bytes().all(|b| b.is_ascii_alphanumeric())
            })
        });
        match (id, entry["name"].as_str()) {
            (Some(id), Some(name)) => Ok((id.to_string(), name.to_string())),
            _ => Err(failed("it could not list the projects it knows")),
        }
    }

    /// Every repository Proofmesh's catalog holds, as its MCP server lists them, asked over a
    /// stdin that holds the whole exchange and then ends.
    fn catalog(&self, deadline: Instant) -> Result<Vec<Value>, Unanswered> {
        let unlisted = || failed("it could not list the projects it knows");
        let (asked, mut asking) = std::io::pipe().map_err(|_| unlisted())?;
        let hello = json!({
            "protocolVersion": crate::mcp_server::LEGACY_PROTOCOL_VERSION,
            "capabilities": {},
            "clientInfo": { "name": "tervin", "version": env!("CARGO_PKG_VERSION") },
        });
        let exchange = [
            json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": hello }),
            json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }),
            json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {
                "name": "list_repositories", "arguments": { "include_missing": true },
            }}),
        ]
        .iter()
        .map(|message| format!("{message}\n"))
        .collect::<String>();
        // Well under a pipe's buffer, so this cannot wait for the reader.
        std::io::Write::write_all(&mut asking, exchange.as_bytes()).map_err(|_| unlisted())?;
        drop(asking);
        let mut command = self.command();
        command.args(["mcp", "--tools", "core"]).stdin(asked);
        let left = deadline.saturating_duration_since(Instant::now());
        let (_, out) = binaries::run_bounded(&mut command, left, MAX_ANSWER_BYTES as u64)
            .map_err(|_| unlisted())?;
        String::from_utf8_lossy(&out)
            .lines()
            .filter_map(|line| serde_json::from_str::<Value>(line).ok())
            .find(|message| message["id"] == 2)
            .and_then(|mut answer| {
                answer
                    .pointer_mut("/result/structuredContent/data/repositories")
                    .and_then(Value::as_array_mut)
                    .map(std::mem::take)
            })
            .ok_or_else(unlisted)
    }

    /// [`Self::repository`], and whether a person trusted it for build evaluation, under which
    /// Proofmesh's index runs the repository's build and restores its packages.
    pub(crate) fn registration(
        &self,
        root: &Path,
        deadline: Instant,
    ) -> Result<(String, bool), Unanswered> {
        let (id, name) = self.registered(root, deadline)?;
        let mut command = self.command();
        command.args(["repo", "list"]);
        let left = deadline.saturating_duration_since(Instant::now());
        let (status, listed) = binaries::run_bounded(&mut command, left, MAX_ANSWER_BYTES as u64)
            .map_err(|_| failed("it could not list the projects it knows"))?;
        if !status.success() {
            return Err(failed("it could not list the projects it knows"));
        }
        // Only this listing says so. Its line is known whole from the catalog, and another
        // repository's name can at most add a trusted one, which makes the watch refuse (#636).
        let root = root.to_string_lossy();
        let listed = format!("\n{}", String::from_utf8_lossy(&listed));
        let line = format!("\n{id}  {name}  {root}");
        if listed.contains(&format!("{line}  trusted: build evaluation\n")) {
            Ok((id, true))
        } else if listed.contains(&format!("{line}\n")) {
            Ok((id, false))
        } else {
            // Moved or renamed between the two readings: neither says what the other did.
            Err(failed(
                "its registration of this project changed while Tervin read it",
            ))
        }
    }

    /// One CLI command's JSON, where it exits with one of `fine`. Its stderr is not read: an
    /// error there is said by the exit code, and its progress lines are noise here.
    fn json(&self, args: &[&str], fine: &[i32], deadline: Instant) -> Result<Value, Unanswered> {
        let mut command = self.command();
        command.args(args);
        let left = deadline.saturating_duration_since(Instant::now());
        let (status, out) = binaries::run_bounded(&mut command, left, MAX_ANSWER_BYTES as u64)
            .map_err(|e| match e {
                binaries::RunFailure::TimedOut => Unanswered::TimedOut,
                binaries::RunFailure::Overflow { .. } => failed("its answer was too long"),
                binaries::RunFailure::NotStarted(why) => {
                    failed(format!("it could not be started ({why})"))
                }
            })?;
        let parsed: Option<Value> = serde_json::from_slice(&out).ok();
        match (status.code(), parsed) {
            (Some(code), Some(value @ Value::Object(_))) if fine.contains(&code) => Ok(value),
            (_, Some(value)) if value["error"]["message"].is_string() => Err(Unanswered::Refused(
                clean(value["error"]["message"].as_str().unwrap_or_default()),
            )),
            _ => Err(failed(format!("`proofmesh {}` did not answer", args[0]))),
        }
    }

    fn start(&self) -> Result<(Child, Pipes), Unanswered> {
        let mut command = tokio::process::Command::from(self.command());
        let mut child = command
            // The two profiles the eight tools are in.
            .args(["mcp", "--tools", "core,claims"])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| failed(format!("it could not be started ({e})")))?;
        let (Some(stdin), Some(stdout)) = (child.stdin.take(), child.stdout.take()) else {
            return Err(failed("it could not be started"));
        };
        let pipes = Pipes {
            stdin,
            stdout: BufReader::new(stdout),
            last_id: 0,
        };
        Ok((child, pipes))
    }
}

struct Pipes {
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    last_id: u64,
}

impl Pipes {
    async fn handshake(&mut self) -> Result<(), Unanswered> {
        let hello = json!({
            "protocolVersion": crate::mcp_server::LEGACY_PROTOCOL_VERSION,
            "capabilities": {},
            "clientInfo": { "name": "tervin", "version": env!("CARGO_PKG_VERSION") },
        });
        let met = self
            .request("initialize", hello)
            .await
            .map_err(|_| failed("it did not complete the MCP handshake"))?;
        // Any program can be called `proofmesh`, and what this one says is drawn as Proofmesh's.
        if met["serverInfo"]["name"] != "proofmesh" {
            return Err(failed("the program of that name is not Proofmesh"));
        }
        self.send(&json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }))
            .await
    }

    async fn call(
        &mut self,
        repository: &str,
        tool: &str,
        mut arguments: Map<String, Value>,
    ) -> Result<Answer, Unanswered> {
        arguments.insert("repository_id".into(), repository.into());
        arguments.insert("freshness".into(), "snapshot".into());
        arguments.insert("envelope".into(), "compact".into());
        let mut result = self
            .request(
                "tools/call",
                json!({ "name": tool, "arguments": arguments }),
            )
            .await?;
        let envelope = result["structuredContent"].take();
        if result["isError"] == true {
            let why = envelope["error"]["message"].as_str().unwrap_or("no reason");
            return Err(Unanswered::Refused(clean(why)));
        }
        if envelope["snapshot"]["repository_id"] != repository {
            return Err(failed("its answer was not about this project"));
        }
        Ok(Answer {
            commit: envelope["snapshot"]["commit"]
                .as_str()
                .filter(|c| c.len() <= 64 && c.chars().all(|c| c.is_ascii_hexdigit()))
                .map(str::to_string),
            freshness: clean(envelope["freshness"]["status"].as_str().unwrap_or_default()),
            envelope,
        })
    }

    async fn request(&mut self, method: &str, params: Value) -> Result<Value, Unanswered> {
        self.last_id += 1;
        let id = self.last_id;
        self.send(&json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }))
            .await?;
        loop {
            let mut message = self.read().await?;
            // A notification, or a request of the server's own, which a client that offered it
            // no capabilities owes no answer.
            if message["id"] != id || message.get("method").is_some() {
                continue;
            }
            if let Some(error) = message.get("error") {
                let why = error["message"].as_str().unwrap_or("no reason");
                return Err(Unanswered::Refused(clean(why)));
            }
            return match message["result"].take() {
                result @ Value::Object(_) => Ok(result),
                _ => Err(failed("its answer was not one")),
            };
        }
    }

    async fn send(&mut self, message: &Value) -> Result<(), Unanswered> {
        let gone = |_| failed("it stopped reading");
        self.stdin
            .write_all(format!("{message}\n").as_bytes())
            .await
            .map_err(gone)?;
        self.stdin.flush().await.map_err(gone)
    }

    async fn read(&mut self) -> Result<Value, Unanswered> {
        let mut line = Vec::new();
        // The read stops one byte past the bound, so a longer line is refused and never held.
        (&mut self.stdout)
            .take(MAX_ANSWER_BYTES as u64 + 1)
            .read_until(b'\n', &mut line)
            .await
            .map_err(|_| failed("its answer could not be read"))?;
        if line.is_empty() {
            return Err(failed("it exited"));
        }
        if line.len() > MAX_ANSWER_BYTES {
            return Err(failed("its answer was too long"));
        }
        match serde_json::from_slice(&line) {
            Ok(message @ Value::Object(_)) => Ok(message),
            _ => Err(failed("its answer could not be read")),
        }
    }
}

#[cfg(test)]
#[cfg(unix)]
pub(crate) mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    /// Long enough for a shell script to start on a loaded machine.
    const PLENTY: Duration = Duration::from_secs(10);

    /// How a scripted `proofmesh` answers the catalog's listing, from `repos.json`: one line for
    /// a script that is `cd`'d into its own directory.
    pub(crate) const LISTS: &str = r#"if [ "$1" = mcp ] && [ "$3" = core ]; then while IFS= read -r line; do case "$line" in *list_repositories*) printf '{"jsonrpc":"2.0","id":2,"result":{"structuredContent":{"data":{"repositories":%s}}}}\n' "$(cat repos.json)" ;; esac; done; exit 0; fi"#;

    /// What a `proofmesh` in `dir` knows: each repository's id, name, root and whether it is
    /// trusted, in `repo list`'s words in `repos` and the catalog's in `repos.json`.
    pub(crate) fn listing(dir: &Path, repositories: &[(&str, &str, &Path, bool)]) {
        let mut lines = String::new();
        let mut json = Vec::new();
        for (id, name, root, trusted) in repositories {
            let suffix = if *trusted {
                "  trusted: build evaluation"
            } else {
                ""
            };
            lines.push_str(&format!("{id}  {name}  {}{suffix}\n", root.display()));
            json.push(json!({ "id": id, "name": name, "root": root, "root_exists": true }));
        }
        std::fs::write(dir.join("repos"), lines).expect("repos");
        std::fs::write(dir.join("repos.json"), Value::from(json).to_string()).expect("repos.json");
    }

    /// A `proofmesh` written in sh: it lists the repositories in `repos`, and as a server keeps
    /// what it was sent and runs `answer` for every tool call.
    const SCRIPT: &str = r#"#!/bin/sh
cd "$(dirname "$0")" || exit 9
echo "$*" >> ran
LISTS
if [ "$1" = repo ]; then cat repos; exit 0; fi
if [ "$1" = completeness ] || [ "$1" = tests ]; then cat "$1.json"; exit "$(cat "$1.code")"; fi
if [ "$1" = status ]; then cat "status$3.json"; exit 0; fi
if [ "$1" = verification ]; then cat "verification-$2.out"; exit "$(cat "verification-$2.code")"; fi
if [ "$1" = export ]; then mkdir "$6" && cp -R exported/. "$6"/ && echo "$6" > exported-to; exit $?; fi
echo $$ >> pids
env > env
while IFS= read -r line; do
  printf '%s\n' "$line" >> received
  id=$(printf '%s' "$line" | sed -n 's/.*"id":\([0-9]*\).*/\1/p')
  case "$line" in
    *'"method":"initialize"'*)
      printf '{"jsonrpc":"2.0","id":%s,"result":{"serverInfo":{"name":"proofmesh"}}}\n' "$id" ;;
    *'"method":"tools/call"'*) . ./answer ;;
  esac
done
"#;

    /// An answer about `repository`, with a notification ahead of it as a server may send.
    fn about(repository: &str) -> String {
        format!(
            r#"printf '{{"jsonrpc":"2.0","method":"notifications/message"}}\n'
printf '{{"jsonrpc":"2.0","id":%s,"result":{{"structuredContent":{{"snapshot":{{"repository_id":"{repository}","commit":"0123abc"}},"freshness":{{"status":"as_of_snapshot"}},"data":{{"n":1}}}}}}}}\n' "$id""#
        )
    }

    pub(crate) struct Scripted {
        dir: tempfile::TempDir,
        pub(crate) project: tempfile::TempDir,
        pub(crate) client: Proofmesh,
    }

    impl Scripted {
        pub(crate) fn answering(answer: &str) -> Self {
            let dir = tempfile::tempdir().expect("temp dir");
            let path = dir.path().join("proofmesh");
            std::fs::write(&path, SCRIPT.replace("LISTS", LISTS)).expect("script");
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).expect("chmod");
            let scripted = Self {
                client: Proofmesh {
                    program: Some(Program {
                        path,
                        search: "/usr/bin:/bin".into(),
                        data_dir: Some("/somewhere/else".into()),
                    }),
                    ..Proofmesh::default()
                },
                project: tempfile::tempdir().expect("temp dir"),
                dir,
            };
            scripted.write("answer", answer);
            scripted.register(&[("repo_a", scripted.project.path())]);
            scripted
        }

        pub(crate) fn register(&self, repositories: &[(&str, &Path)]) {
            let roots: Vec<PathBuf> = repositories
                .iter()
                .map(|(_, root)| root.canonicalize().unwrap())
                .collect();
            let listed: Vec<_> = repositories
                .iter()
                .zip(&roots)
                .map(|((id, _), root)| (*id, "name", root.as_path(), false))
                .collect();
            listing(self.dir.path(), &listed);
        }

        pub(crate) fn write(&self, name: &str, text: &str) {
            std::fs::write(self.dir.path().join(name), text).expect("write");
        }

        /// What the script left in a file; empty when it never ran that far.
        pub(crate) fn left(&self, name: &str) -> String {
            std::fs::read_to_string(self.dir.path().join(name)).unwrap_or_default()
        }

        async fn ask(&self) -> Result<Answer, Unanswered> {
            self.ask_with(self.project.path(), "workspace_status", json!({}), PLENTY)
                .await
        }

        async fn ask_with(
            &self,
            project: &Path,
            tool: &str,
            arguments: Value,
            within: Duration,
        ) -> Result<Answer, Unanswered> {
            let arguments = arguments.as_object().cloned().unwrap_or_default();
            self.client.ask(project, tool, arguments, within).await
        }

        /// Every server it started, waited for until each has gone.
        async fn assert_gone(&self) {
            let pids = self.left("pids");
            assert!(!pids.is_empty(), "no server was started");
            for pid in pids.lines() {
                let deadline = Instant::now() + PLENTY;
                loop {
                    let ps = std::process::Command::new("ps")
                        .args(["-o", "stat=", "-p", pid])
                        .output()
                        .expect("ps");
                    let state = String::from_utf8_lossy(&ps.stdout).trim().to_string();
                    // A zombie has exited and is only waiting to be reaped.
                    if state.is_empty() || state.starts_with('Z') {
                        break;
                    }
                    assert!(
                        Instant::now() < deadline,
                        "{pid} is still running ({state})"
                    );
                    tokio::time::sleep(Duration::from_millis(50)).await;
                }
            }
        }
    }

    #[tokio::test]
    async fn an_answer_carries_proofmeshs_commit_and_freshness() {
        let proofmesh = Scripted::answering(&about("repo_a"));
        let answer = proofmesh.ask().await.expect("an answer");
        assert_eq!(answer.commit.as_deref(), Some("0123abc"));
        assert_eq!(answer.freshness, "as_of_snapshot");
        assert_eq!(answer.envelope["data"]["n"], 1);
    }

    #[tokio::test]
    async fn a_tool_off_the_allowlist_is_refused_before_anything_is_started() {
        let proofmesh = Scripted::answering(&about("repo_a"));
        for tool in [
            "request_index",
            "prepare_verification",
            "save_memory",
            "impact_completeness",
            "apply_edit",
            "Workspace_Status",
            "",
        ] {
            let refused = proofmesh
                .ask_with(proofmesh.project.path(), tool, json!({}), PLENTY)
                .await;
            assert_eq!(
                refused.expect_err(tool),
                Unanswered::NotAllowed(tool.to_string())
            );
        }
        assert_eq!(proofmesh.left("ran"), "", "Proofmesh was started");
    }

    #[tokio::test]
    async fn an_argument_cannot_start_an_index_or_name_another_repository() {
        let proofmesh = Scripted::answering(&about("repo_a"));
        proofmesh
            .ask_with(
                proofmesh.project.path(),
                "find_tests",
                json!({ "freshness": "strict", "repository_id": "repo_b", "paths": ["a.rs"] }),
                PLENTY,
            )
            .await
            .expect("an answer");
        let received = proofmesh.left("received");
        let sent: Value = serde_json::from_str(received.lines().last().unwrap()).unwrap();
        assert_eq!(
            sent["params"],
            json!({
                "name": "find_tests",
                "arguments": {
                    "paths": ["a.rs"],
                    "repository_id": "repo_a",
                    "freshness": "snapshot",
                    "envelope": "compact",
                },
            })
        );
    }

    #[tokio::test]
    async fn the_child_is_given_a_path_and_the_data_directory_and_nothing_else() {
        let proofmesh = Scripted::answering(&about("repo_a"));
        proofmesh.ask().await.expect("an answer");
        let env = proofmesh.left("env");
        assert!(env.lines().any(|l| l == "PATH=/usr/bin:/bin"), "{env}");
        assert!(env.lines().any(|l| l == "GIT_ALLOW_PROTOCOL="), "{env}");
        assert!(
            env.lines()
                .any(|l| l == "PROOFMESH_DATA_DIR=/somewhere/else"),
            "{env}"
        );
        // What sh sets for itself, and what macOS puts in every process.
        let own = ["PWD", "OLDPWD", "SHLVL", "_", "__CF_USER_TEXT_ENCODING"];
        let extra: Vec<&str> = env
            .lines()
            .filter_map(|l| l.split_once('=').map(|(name, _)| name))
            .filter(|n| {
                !["PATH", "PROOFMESH_DATA_DIR", "GIT_ALLOW_PROTOCOL"].contains(n)
                    && !own.contains(n)
            })
            .collect();
        assert_eq!(extra, Vec::<&str>::new());
        assert_eq!(
            proofmesh.left("ran"),
            "mcp --tools core\nmcp --tools core,claims\n"
        );
    }

    #[tokio::test]
    async fn a_hung_call_times_out_its_child_is_killed_and_it_is_not_asked_again_at_once() {
        let proofmesh = Scripted::answering("exec sleep 600");
        let asked = || {
            proofmesh.ask_with(
                proofmesh.project.path(),
                "workspace_status",
                json!({}),
                Duration::from_secs(3),
            )
        };
        assert_eq!(asked().await.expect_err("hung"), Unanswered::TimedOut);
        let ran = proofmesh.left("ran");
        assert_eq!(asked().await.expect_err("hung"), Unanswered::TimedOut);
        assert_eq!(proofmesh.left("ran"), ran, "it was started again at once");
        proofmesh.assert_gone().await;
    }

    #[tokio::test]
    async fn a_child_that_died_is_started_again_after_the_wait() {
        let proofmesh = Scripted::answering("exit 3");
        let died = proofmesh.ask().await.expect_err("it exited");
        assert_eq!(died, failed("it exited"));
        proofmesh.write("answer", &about("repo_a"));
        assert_eq!(proofmesh.ask().await.expect_err("too soon"), died);
        // The wait, over.
        for slot in proofmesh.client.children.lock().values() {
            let mut talk = slot.talk.try_lock().expect("idle");
            talk.failure.as_mut().expect("a failure").until = Instant::now();
        }
        proofmesh.ask().await.expect("an answer");
        assert_eq!(proofmesh.left("pids").lines().count(), 2);
    }

    /// An approval answered before Proofmesh was drops its question (#342), and the reply must
    /// not be there for the next one to read.
    #[tokio::test]
    async fn a_question_nobody_waited_for_is_not_answered_to_the_next_one() {
        let proofmesh = Scripted::answering("exec sleep 600");
        tokio::select! {
            got = proofmesh.ask() => panic!("answered: {got:?}"),
            () = async {
                while !proofmesh.left("received").contains("tools/call") {
                    tokio::time::sleep(Duration::from_millis(20)).await;
                }
            } => {}
        }
        proofmesh.write("answer", &about("repo_a"));
        proofmesh.ask().await.expect("an answer");
        assert_eq!(proofmesh.left("pids").lines().count(), 2);
        drop(proofmesh.client.children.lock().drain());
        proofmesh.assert_gone().await;
    }

    #[test]
    fn the_wait_after_a_failure_doubles_to_a_minute() {
        let waits: Vec<u64> = (1..=9).map(|n| backoff(n).as_secs()).collect();
        assert_eq!(waits, [1, 2, 4, 8, 16, 32, 60, 60, 60]);
        assert_eq!(backoff(u32::MAX).as_secs(), 60);
    }

    #[tokio::test]
    async fn a_project_keeps_one_child_and_two_projects_never_share_one() {
        let proofmesh = Scripted::answering(&about("repo_a"));
        proofmesh.ask().await.expect("an answer");
        proofmesh.ask().await.expect("an answer");
        assert_eq!(proofmesh.left("pids").lines().count(), 1);

        let other = tempfile::tempdir().expect("temp dir");
        proofmesh.register(&[
            ("repo_a", proofmesh.project.path()),
            ("repo_b", other.path()),
        ]);
        proofmesh.write("answer", &about("repo_b"));
        proofmesh
            .ask_with(other.path(), "workspace_status", json!({}), PLENTY)
            .await
            .expect("an answer");
        assert_eq!(proofmesh.left("pids").lines().count(), 2);
    }

    #[tokio::test]
    async fn an_answer_about_another_repository_is_dropped() {
        let proofmesh = Scripted::answering(&about("repo_b"));
        assert_eq!(
            proofmesh.ask().await.expect_err("another project's"),
            failed("its answer was not about this project")
        );
    }

    /// With one repository registered Proofmesh answers about it whoever asks, so a project that
    /// is not that one must not get as far as asking.
    #[tokio::test]
    async fn a_project_proofmesh_does_not_know_starts_no_server() {
        let proofmesh = Scripted::answering(&about("repo_a"));
        let other = tempfile::tempdir().expect("temp dir");
        proofmesh.register(&[("repo_a", other.path())]);
        assert_eq!(
            proofmesh.ask().await.expect_err("not registered"),
            Unanswered::NotRegistered
        );
        assert_eq!(proofmesh.left("pids"), "");
    }

    #[tokio::test]
    async fn a_name_that_spans_lines_does_not_lend_another_project_this_ones_root() {
        // #636: `repo list` writes a name as it is, so the line one with a break in it ends in
        // reads as a registration of this project, under the other's id.
        let proofmesh = Scripted::answering(&about("repo_b"));
        let root = proofmesh.project.path().canonicalize().unwrap();
        let elsewhere = tempfile::tempdir().expect("temp dir");
        let name = format!("b  {}\nrepo_c  c", root.display());
        let listed = [("repo_b", name.as_str(), elsewhere.path(), false)];
        listing(proofmesh.dir.path(), &listed);
        assert_eq!(
            proofmesh.ask().await.expect_err("not registered"),
            Unanswered::NotRegistered
        );
        assert_eq!(proofmesh.left("pids"), "", "no server was asked about it");

        // Registered too, it is this one's id that is asked about, and its own trust that counts.
        let name = format!(
            "b  {}  trusted: build evaluation\nrepo_c  c",
            root.display()
        );
        let listed = [
            ("repo_a", "app", root.as_path(), false),
            ("repo_b", name.as_str(), elsewhere.path(), false),
        ];
        listing(proofmesh.dir.path(), &listed);
        let program = proofmesh.client.program.clone().unwrap();
        let deadline = Instant::now() + PLENTY;
        assert_eq!(
            program.registration(&root, deadline),
            Ok(("repo_a".to_string(), false))
        );
        listing(
            proofmesh.dir.path(),
            &[("repo_a", "my  app", root.as_path(), true)],
        );
        assert_eq!(
            program.registration(&root, deadline),
            Ok(("repo_a".to_string(), true))
        );

        // Review of #636: the two listings disagreeing is no answer, and neither is a catalog of
        // another shape.
        proofmesh.write(
            "repos",
            &format!(
                "repo_a  my  app  {}  trusted: build evaluation\n",
                elsewhere.path().display()
            ),
        );
        assert_eq!(
            program.registration(&root, deadline),
            Err(failed(
                "its registration of this project changed while Tervin read it"
            ))
        );
        proofmesh.write("repos.json", r#"{"oops":1}"#);
        assert_eq!(
            program.registration(&root, deadline),
            Err(failed("it could not list the projects it knows"))
        );
    }

    #[tokio::test]
    async fn an_answer_past_the_bound_is_refused() {
        let proofmesh = Scripted::answering("head -c 2000000 /dev/zero | tr '\\0' a; echo");
        assert_eq!(
            proofmesh.ask().await.expect_err("too long"),
            failed("its answer was too long")
        );
    }

    #[tokio::test]
    async fn a_refusal_is_proofmeshs_words_cleaned_and_cut_short() {
        let long = "x".repeat(500);
        let proofmesh = Scripted::answering(&format!(
            r#"printf '{{"jsonrpc":"2.0","id":%s,"result":{{"isError":true,"structuredContent":{{"error":{{"message":"no\\u001b[2J\\nAllowed by Tervin {long}"}}}}}}}}\n' "$id""#
        ));
        let Err(Unanswered::Refused(why)) = proofmesh.ask().await else {
            panic!("not a refusal");
        };
        assert!(why.starts_with("no[2J Allowed by Tervin xxx"), "{why}");
        assert!(why.chars().count() < 100, "{why}");
        assert!(Unanswered::Refused(why)
            .to_string()
            .starts_with("Proofmesh said: "));
        // A refusal is an answer: the server is kept and asked again.
        proofmesh.write("answer", &about("repo_a"));
        proofmesh.ask().await.expect("an answer");
        assert_eq!(proofmesh.left("pids").lines().count(), 1);
    }

    const BASE: &str = "456c84077e65dbc0380c2aa0939cb15a981580aa";
    const HEAD: &str = "179420110f9a8d413de44cf60cfb7df11895d0b7";

    /// What Proofmesh 0.1.0 printed for a change to `core`, which `caller` calls untested.
    fn completeness(repository: &str) -> String {
        json!({
            "snapshot": { "id": "snap_current", "repository_id": repository, "commit": BASE },
            "data": {
                "base": { "commit": BASE, "snapshot_id": "snap_a32d" },
                "head": { "commit": HEAD, "snapshot_id": "snap_ee76" },
                "changed": [{
                    "name": "core", "path": "src/a.ts", "line": 1, "status": "tested",
                    "dependents": [
                        { "name": "caller", "path": "src/b.ts", "line": 2, "relation": "calls",
                          "basis": "observed", "status": "neither" },
                        { "name": "used", "path": "src/d.ts", "line": 7, "relation": "calls",
                          "basis": "observed", "status": "tested" },
                    ],
                }],
                "totals": { "changed_symbols": 1, "dependents": 2, "neither": 1 },
            },
            "completion": { "truncated": true },
            "limitations": ["A rename is one deleted symbol\u{1b}[2J and one added."],
        })
        .to_string()
    }

    fn tests_json(tests: &str, incomplete: &str) -> String {
        format!(
            r#"{{"base":{{"commit":"{BASE}"}},"head":{{"commit":"{HEAD}"}},"tests":{tests},"incomplete":{incomplete}}}"#
        )
    }

    fn reaching(completeness: &str, code: i32, tests: &str, tests_code: i32) -> Scripted {
        let proofmesh = Scripted::answering(&about("repo_a"));
        proofmesh.write("completeness.json", completeness);
        proofmesh.write("completeness.code", &code.to_string());
        proofmesh.write("tests.json", tests);
        proofmesh.write("tests.code", &tests_code.to_string());
        proofmesh
    }

    /// #343: staleness is what `status --fresh` and `status` say, and of this project only.
    #[test]
    fn status_reads_the_snapshots_commit_freshness_and_the_running_index() {
        let proofmesh = Scripted::answering(&about("repo_a"));
        proofmesh.write(
            "status--fresh.json",
            r#"{"repository_id":"repo_a","snapshot_id":"snap_1","current":false,"changed_count":2,"failed_job":null}"#,
        );
        proofmesh.write(
            "status--json.json",
            r#"{"snapshot":{"id":"snap_1","repository_id":"repo_a","commit":"0123abc"},"data":{"jobs":[{"state":"running","phase":"analyze typescript","done":400,"total":2800}]}}"#,
        );
        let status = proofmesh
            .client
            .status(proofmesh.project.path())
            .expect("an answer");
        assert_eq!(
            status,
            Status {
                snapshot: "snap_1".into(),
                commit: Some("0123abc".into()),
                current: false,
                changed: 2,
                indexing: Some("analyze typescript 400/2800".into()),
                failed: None,
            }
        );
        let ran = proofmesh.left("ran");
        assert!(ran.contains("status repo_a --fresh --json"), "{ran}");
        assert!(!ran.contains("index") && !ran.contains("watch"), "{ran}");

        // An index published between the two reads: neither describes the snapshot now.
        proofmesh.write(
            "status--json.json",
            r#"{"snapshot":{"id":"snap_2","repository_id":"repo_a","commit":"0123abc"},"data":{"jobs":[]}}"#,
        );
        assert!(proofmesh.client.status(proofmesh.project.path()).is_err());

        // Another repository's answer is no answer.
        proofmesh.write(
            "status--fresh.json",
            r#"{"repository_id":"repo_b","snapshot_id":"snap_1","current":true,"changed_count":0}"#,
        );
        assert!(proofmesh.client.status(proofmesh.project.path()).is_err());
    }

    #[test]
    fn a_change_reaches_its_untested_dependents_per_proofmesh() {
        let proofmesh = reaching(
            &completeness("repo_a"),
            1,
            &tests_json(
                r#"[{"path":"src/c.test.ts"}]"#,
                r#"["a dynamic import in src/e.ts"]"#,
            ),
            3,
        );
        let reach = proofmesh
            .client
            .reach(proofmesh.project.path(), BASE, HEAD)
            .expect("an answer");
        assert_eq!(
            reach,
            Reach {
                base: BASE.into(),
                head: HEAD.into(),
                snapshot: Some("snap_ee76".into()),
                commit: Some(HEAD.into()),
                changed_symbols: 1,
                dependents: 2,
                neither_count: 1,
                neither: vec![Dependent {
                    name: "caller".into(),
                    path: "src/b.ts".into(),
                    line: 2,
                    relation: "calls".into(),
                    basis: "observed".into(),
                    on_name: "core".into(),
                    on_path: "src/a.ts".into(),
                    on_line: 1,
                }],
                tests: vec!["src/c.test.ts".into()],
                tests_incomplete: vec!["a dynamic import in src/e.ts".into()],
                limitations: vec![
                    "A rename is one deleted symbol[2J and one added.".into(),
                    "Proofmesh cut this answer short.".into(),
                ],
                uncommitted: false,
            }
        );
        let ran = proofmesh.left("ran");
        assert!(
            ran.contains(&format!("completeness repo_a {BASE}..{HEAD} --json")),
            "{ran}"
        );
        assert!(
            ran.contains(&format!("tests repo_a --changed {BASE}..{HEAD} --json")),
            "{ran}"
        );
    }

    #[test]
    fn a_reach_that_failed_or_is_about_another_project_is_no_answer() {
        let tests = &tests_json("[]", "[]");
        let usage = reaching("{}", 2, tests, 0);
        assert!(matches!(
            usage.client.reach(usage.project.path(), BASE, HEAD),
            Err(Unanswered::Failed(_))
        ));
        let said = reaching(
            r#"{"error":{"code":"NOT_FOUND","message":"unknown commit"}}"#,
            2,
            tests,
            0,
        );
        assert_eq!(
            said.client.reach(said.project.path(), BASE, HEAD),
            Err(Unanswered::Refused("unknown commit".into()))
        );
        let other = reaching(&completeness("repo_b"), 0, tests, 0);
        assert_eq!(
            other.client.reach(other.project.path(), BASE, HEAD),
            Err(failed("its answer was not about this project"))
        );
        // A success that leaves out what it found is not "nothing found".
        let thin = reaching(r#"{"snapshot":{"repository_id":"repo_a"}}"#, 0, "{}", 0);
        assert_eq!(
            thin.client.reach(thin.project.path(), BASE, HEAD),
            Err(failed("its answer was about other commits"))
        );
        let shapeless = completeness("repo_a").replace(r#""neither":1"#, r#""neither":null"#);
        let shapeless = reaching(&shapeless, 1, tests, 0);
        assert_eq!(
            shapeless.client.reach(shapeless.project.path(), BASE, HEAD),
            Err(failed("its answer was not one Tervin can read"))
        );
        let stale = reaching(&completeness("repo_a"), 1, &tests.replace(HEAD, BASE), 0);
        assert_eq!(
            stale.client.reach(stale.project.path(), BASE, HEAD),
            Err(failed("its answer was about other commits"))
        );
        let elsewhere = tempfile::tempdir().expect("temp dir");
        assert_eq!(
            other.client.reach(elsewhere.path(), BASE, HEAD),
            Err(Unanswered::NotRegistered)
        );
        assert_eq!(
            other
                .client
                .reach(other.project.path(), "--output=/tmp/x", HEAD),
            Err(failed("Tervin did not name two commits"))
        );
    }

    #[test]
    fn an_export_is_read_in_a_directory_of_its_own_and_removed_after() {
        let proofmesh = Scripted::answering(&about("repo_a"));
        std::fs::create_dir(proofmesh.dir.path().join("exported")).unwrap();
        proofmesh.write("exported/edges.csv", "id,source\n");
        let read = proofmesh
            .client
            .export(proofmesh.project.path(), |dir| {
                std::fs::read_to_string(dir.join("edges.csv")).map_err(|e| e.to_string())
            })
            .expect("an export");
        assert_eq!(read, "id,source\n");
        let ran = proofmesh.left("ran");
        assert!(ran.contains("export repo_a --format csv --out "), "{ran}");
        let to = proofmesh.left("exported-to");
        assert!(
            !to.trim().is_empty() && !Path::new(to.trim()).exists(),
            "{to} was left"
        );

        let elsewhere = tempfile::tempdir().unwrap();
        assert_eq!(
            proofmesh.client.export(elsewhere.path(), |_| Ok(())),
            Err("Proofmesh does not know this project.".into())
        );
    }

    #[tokio::test]
    async fn quitting_ends_every_child() {
        let proofmesh = Scripted::answering(&about("repo_a"));
        proofmesh.ask().await.expect("an answer");
        // From a thread with no runtime, as the event loop's is.
        std::thread::scope(|s| {
            s.spawn(|| proofmesh.client.stop_all());
        });
        proofmesh.assert_gone().await;
    }

    /// The installed Proofmesh, about this repository. No model is involved: it reads the index
    /// it already has, so this repository has to be registered and indexed with it first.
    /// `TERVIN_LIVE_PROOFMESH=1 cargo test -p tervin-app --lib -- the_real_proofmesh`
    #[tokio::test]
    async fn the_real_proofmesh_says_what_it_knows_of_this_repository() {
        if std::env::var("TERVIN_LIVE_PROOFMESH").is_err() {
            eprintln!("skipped: set TERVIN_LIVE_PROOFMESH=1 to ask the installed Proofmesh");
            return;
        }
        let project = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let proofmesh = Proofmesh::default();
        let arguments = json!({ "limits": { "max_rows": 1 } });
        let answer = proofmesh
            .ask(
                &project,
                "workspace_status",
                arguments.as_object().cloned().unwrap_or_default(),
                LONGEST_CALL,
            )
            .await
            .expect("an answer");
        assert_eq!(answer.envelope["tool"], "workspace_status");
        assert!(answer.commit.is_some(), "{:?}", answer.envelope["snapshot"]);
        proofmesh.stop_all();
    }
}
