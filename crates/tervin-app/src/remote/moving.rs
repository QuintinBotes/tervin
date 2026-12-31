//! An agent that moves from this Mac to a host, with its conversation and its uncommitted work
//! (spec 063, #1035).
//!
//! **It never runs in two places and is never lost.** It is stopped here, and seen gone, before
//! anything is sent. Until the last step nothing on the host can start it, so whatever fails is
//! taken back and the agent can carry on here. The last step is decided by one `mkdir` on the host:
//! a name exists once, so either the start made it or a later question did, and a question that made
//! it is an answer that no start can come after.
//!
//! What is written down is one file a Thread, as `holds.rs` keeps one: readable by its owner alone,
//! with paths and ids and no text. A record that cannot be read refuses, for the Thread its file is
//! named after. Every way to start, resume, fork, prune or remove asks [`refusal`] or [`holding`]
//! through `holds.rs`.

use std::collections::BTreeMap;

use session_manager::tmux_control::host_argv;
use terminal_core::process::ChildProcess;
use tervin_core::thread::{LaunchRecord, Thread};
use tervin_core::work::Holder;
use tervin_core::TaskId;
use tervin_work::status::TaskStatus;

use self::pack::{pack, Row, Source, Talk, TalkShown, Work};
use super::shell::{quoted, unreached, way};
use super::*;
use crate::state::AppState;

pub mod pack;

/// The newest branches and tags a host is asked for. Past this a clone's old ones only make the
/// bundle larger than it had to be.
const REFS_ASKED: usize = 2000;

/// How long what an agent started may take to end after it. An MCP server closes with its pipe.
const ENDS_WITH_IT: Duration = Duration::from_secs(5);

/// Room for the pack, for what it is unpacked to, and for that again in the worktree.
const ROOM: u64 = 3;

// ------------------------------------------------------------------ the record

/// Where a move stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum At {
    /// The agent is being stopped, packed and sent. Nothing there can start it yet.
    Leaving,
    /// The host may have been sent what starts it, and has not said that it did or did not.
    Starting,
    /// The host said that it started.
    Moved,
    /// Nothing was moved, and [`Record::processes`] of the agent that was stopped may still run.
    /// They are what a second move has to see gone, which has no session left to find them by.
    Ending,
}

/// One move, as its file holds it.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Record {
    pub at: At,
    /// The Thread here, and Claude Code's own id for its conversation.
    pub thread: ThreadId,
    pub conversation: String,
    pub worktree: PathBuf,
    pub branch: Option<String>,
    pub task: TaskId,
    /// The Thread and the branch its run on the host has.
    pub there: ThreadId,
    pub branch_there: String,
    pub run: RemoteRun,
    /// The folder on the host that is Tervin's alone, and the one the conversation goes in.
    pub folder: String,
    pub talk: String,
    pub head: String,
    /// Whether anything was sent, so there is something to delete there.
    pub sent: bool,
    pub counts: Counts,
    /// The agent, first, and what it started, until all of it was seen gone.
    #[serde(default)]
    pub processes: Vec<ChildProcess>,
    /// How it was started there, without its message, so that it is resumed as the same one.
    #[serde(default)]
    pub start: Vec<String>,
}

/// What an audit row may say of a move: numbers, and no name of a file.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Counts {
    pub commits: u64,
    pub changed: usize,
    pub new: usize,
    pub removed: usize,
    pub bytes: u64,
    pub conversation_bytes: u64,
}

fn dir() -> PathBuf {
    tervin_core::paths::data_dir().join("moves")
}

fn path(thread: &ThreadId) -> PathBuf {
    dir().join(format!("{}.json", thread.as_str()))
}

/// Where the work of `thread` is packed. Nothing in it outlives the sending.
fn packs(thread: &ThreadId) -> PathBuf {
    dir().join(format!("{}.d", thread.as_str()))
}

fn read(thread: &ThreadId) -> std::result::Result<Option<Record>, String> {
    let text = match std::fs::read(path(thread)) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.to_string()),
    };
    let record: Record = serde_json::from_slice(&text).map_err(|e| e.to_string())?;
    match &record.thread == thread {
        true => Ok(Some(record)),
        false => Err("it names another Thread".into()),
    }
}

/// A record, or why its file cannot be read.
type Readable = std::result::Result<Record, String>;

/// Every record, by the Thread its file is named after, or why that one cannot be read. `Err` where
/// the folder cannot be, which nothing may take for none.
fn records() -> std::result::Result<Vec<(ThreadId, Readable)>, String> {
    let unlisted = |e: std::io::Error| format!("the agents that moved could not be listed: {e}");
    let listed = match std::fs::read_dir(dir()) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        listed => listed.map_err(unlisted)?,
    };
    let mut found = Vec::new();
    for entry in listed {
        let at = entry.map_err(unlisted)?.path();
        let named = at.file_stem().and_then(|name| name.to_str());
        let Some(name) = named.filter(|_| at.extension().is_some_and(|e| e == "json")) else {
            continue;
        };
        let thread = ThreadId::from_external(name);
        if let Some(record) = read(&thread).transpose() {
            found.push((thread, record));
        }
    }
    Ok(found)
}

impl Record {
    fn write(&self) -> Result<()> {
        let failed = |e: &dyn std::fmt::Display| {
            CommandError::new(
                "move_record",
                format!("That this agent moves could not be written down: {e}."),
            )
        };
        tervin_core::paths::create_private_dir(&dir()).map_err(|e| failed(&e))?;
        let text = serde_json::to_vec(self).map_err(|e| failed(&e))?;
        tervin_core::paths::write_private(&path(&self.thread), text).map_err(|e| failed(&e))
    }

    fn remove(&self) -> std::io::Result<()> {
        // A pack first, so none is left with no record beside it.
        match std::fs::remove_dir_all(packs(&self.thread)) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e),
            _ => {}
        }
        std::fs::remove_file(path(&self.thread))
    }

    fn home(&self) -> Holder {
        Holder {
            thread: self.thread.clone(),
            branch: self.branch.clone(),
            worktree: Some(self.worktree.display().to_string()),
        }
    }

    /// The mark in its folder there that says this move made it, and nobody else.
    fn mark(&self) -> String {
        format!("by-{}", self.there.as_str())
    }

    /// Why nothing here may touch or start the agent, so `what`, where that is so.
    fn refuses(&self, what: &str) -> Option<String> {
        let runs = |one: &&ChildProcess| crate::language_server::still_there(one);
        match self.at {
            At::Ending => self.processes.first().filter(runs).map(|one| {
                format!(
                    "This agent was stopped and its process {} still runs, so {what}. End that first.",
                    one.pid
                )
            }),
            _ => Some(self.said(what)),
        }
    }

    /// Something it or its agent started that still runs here.
    fn survivor(&self) -> Option<&ChildProcess> {
        let mut processes = self.processes.iter();
        processes.find(|one| crate::language_server::still_there(one))
    }

    fn said(&self, what: &str) -> String {
        let alias = &self.run.alias;
        match self.at {
            At::Leaving | At::Ending => format!("This agent is being moved to {alias}, so {what}."),
            At::Starting => format!(
                "Not known whether this agent started on {alias}, so {what}. Press Reconnect on \
                 its Task to ask {alias}."
            ),
            At::Moved => {
                format!("This agent moved to {alias} and is marked Moved here, so {what}.")
            }
        }
    }
}

fn unreadable(why: &str, what: &str) -> String {
    format!(
        "Tervin has a record that this agent was moved to another machine and cannot read it \
         ({why}), so {what}. It may be running there."
    )
}

/// Why a start of `thread`, of the conversation `session`, or in `folder` is refused, where one of
/// them is leaving, may have started elsewhere, or has moved. `ran_as` are the Threads that
/// conversation has had.
pub(crate) fn refusal(
    what: &str,
    thread: Option<&ThreadId>,
    session: Option<&str>,
    ran_as: &[ThreadId],
    folder: Option<&Path>,
) -> Result<()> {
    let refused = |said: String| Err(CommandError::new("agent_moved", said));
    let found = match records() {
        Ok(found) => found,
        Err(why) => return refused(format!("{why}, so {what}.")),
    };
    for (id, record) in found {
        let inside = folder.is_some_and(|folder| match &record {
            // Another agent may work in the copy that stayed.
            Ok(record) if record.at == At::Moved => false,
            Ok(record) => {
                let own = record.worktree.canonicalize();
                folder.starts_with(own.as_ref().unwrap_or(&record.worktree))
            }
            Err(_) => folder.iter().any(|part| part == id.as_str()),
        });
        let same = record
            .as_ref()
            .is_ok_and(|r| session.is_some_and(|s| s.eq_ignore_ascii_case(&r.conversation)));
        if thread == Some(&id) || ran_as.contains(&id) || same || inside {
            let why = match &record {
                Ok(record) => record.refuses(what),
                Err(why) => Some(unreadable(why, what)),
            };
            if let Some(why) = why {
                return refused(why);
            }
        }
    }
    Ok(())
}

/// Refuse a launch in `folder` whose profile's own `args` would go on with a conversation that left:
/// the ids Tervin compares are not told of those.
pub(crate) fn refuse_profile(args: &[String], folder: &Path) -> Result<()> {
    let folder = folder.canonicalize().unwrap_or_else(|_| folder.into());
    let latest = args.iter().any(|arg| arg == "-c" || arg == "--continue");
    let what = "a profile that resumes it is not started";
    let found = records().map_err(|why| CommandError::new("agent_moved", why))?;
    for record in found.into_iter().filter_map(|(_, record)| record.ok()) {
        let id = record.conversation.to_ascii_lowercase();
        let own = record.worktree.canonicalize();
        let inside = folder.starts_with(own.as_ref().unwrap_or(&record.worktree));
        if args
            .iter()
            .any(|arg| arg.to_ascii_lowercase().contains(&id))
            || (latest && inside)
        {
            if let Some(why) = record.refuses(what) {
                return Err(CommandError::new("agent_moved", why));
            }
        }
    }
    Ok(())
}

/// Why the worktree or files of `thread` are not to be touched. The copy that stays is all there is
/// of the agent here if its machine never comes back.
pub(crate) fn holding(thread: &ThreadId, what: &str) -> Option<String> {
    match read(thread) {
        Ok(record) => record.and_then(|record| record.refuses(what)),
        Err(why) => Some(unreadable(&why, what)),
    }
}

/// Refuse to forget `thread`, or any, while its move is not settled: this Mac's history is then
/// half of what would settle it.
pub(crate) fn refuse_forget(thread: Option<&ThreadId>, what: &str) -> Result<()> {
    let refused = |said: String| Err(CommandError::new("agent_moved", said));
    match records() {
        Err(why) => refused(format!("{why}, so {what}.")),
        Ok(found) => {
            for (id, record) in found {
                if thread.is_some_and(|t| t != &id) {
                    continue;
                }
                match record {
                    Ok(record) if record.at == At::Moved => {}
                    Ok(record) => {
                        if let Some(why) = record.refuses(what) {
                            return refused(why);
                        }
                    }
                    Err(why) => return refused(unreadable(&why, what)),
                }
            }
            Ok(())
        }
    }
}

/// The Threads with a record, which a prune keeps the rows of.
pub(crate) fn threads() -> std::result::Result<Vec<ThreadId>, String> {
    Ok(records()?.into_iter().map(|(id, _)| id).collect())
}

/// The first record of `task` that is `so`. A Task whose agents moved one after another has several.
fn of(task: &TaskId, so: impl Fn(&Record) -> bool) -> std::result::Result<Option<Record>, String> {
    let found = records()?.into_iter().filter_map(|(_, record)| record.ok());
    let mut ours = found.filter(|record| &record.task == task && so(record));
    Ok(ours.next())
}

/// The move of `task` nobody heard the end of.
fn open(task: &TaskId) -> std::result::Result<Option<Record>, String> {
    of(task, |record| record.at == At::Starting)
}

/// How the agent of a run that was moved there is started again: where it ran, under what, and in
/// its own conversation. `None` for a run that was launched there.
pub(super) fn again(task: &TaskId, session: &str) -> Option<Vec<String>> {
    let ours = |r: &Record| r.at == At::Moved && r.run.session == session && !r.start.is_empty();
    of(task, ours).ok()?.map(|record| record.start)
}

/// How a Reconnect reaches the run of `task`. One that was moved there was promised a connection
/// that forwards nothing.
pub fn way_back(board: &Board, task: &TaskId) -> Result<Ssh> {
    let run = board.remote_run(task)?;
    Ok(match run.and_then(|run| card(task, &run.session)) {
        Some(_) => shell::ssh(),
        None => Ssh::default(),
    })
}

/// Refuse what would take a Task's card away, or put another run on it, while nobody knows whether
/// its agent started on another machine: the card is where that is settled.
pub(crate) fn refuse_unsettled(task: &TaskId) -> Result<()> {
    let refused = |said: String| Err(CommandError::new("move_unknown", said));
    let found = match records() {
        Ok(found) => found,
        Err(why) => return refused(format!("{why}, so nothing was done.")),
    };
    for (_, record) in found {
        if let Ok(record) = &record {
            if !matches!(record.at, At::Moved | At::Ending) && &record.task == task {
                return refused(record.said("nothing else is done with its Task"));
            }
        }
    }
    Ok(())
}

/// What a card says of a move.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct MovedCard {
    /// Whether it is not known that the agent started there.
    pub unknown: bool,
    pub words: String,
}

/// The card's words for the run `session` of `task`, where a move put it there.
pub(super) fn card(task: &TaskId, session: &str) -> Option<MovedCard> {
    let ours = |r: &Record| matches!(r.at, At::Starting | At::Moved) && r.run.session == session;
    let record = of(task, ours).ok()??;
    let alias = &record.run.alias;
    let unknown = record.at == At::Starting;
    let words = match unknown {
        true => format!(
            "Not known whether it started on {alias}. It may run there. Tervin starts it in neither \
             place until {alias} answers."
        ),
        false => format!(
            "The copy on this Mac is marked Moved and is not started here. It stays at {}.",
            record.worktree.display()
        ),
    };
    Some(MovedCard { unknown, words })
}

/// Take back what a Tervin that died left leaving: nothing there can have started it. One that may
/// have been started there stays as it is. Contacts no host.
pub fn settle_left(board: &Board, store: &block_engine::Store) {
    let found = records().unwrap_or_else(|e| {
        tracing::warn!("{e}");
        Vec::new()
    });
    for record in found.into_iter().filter_map(|(_, record)| record.ok()) {
        if record.at == At::Moved {
            continue;
        }
        // One at work on it holds the Task, here or in another Tervin.
        let Some(_alone) = crate::work::hold_if_free(board, &record.task) else {
            continue;
        };
        // Read again under the hold.
        let Ok(Some(record)) = read(&record.thread) else {
            continue;
        };
        // The board names the run there before the host is sent what starts it.
        // A Task that is gone says nothing, and only the Thread's own row being back is an answer.
        let at_home = board.task(&record.task).and_then(|task| {
            let home = task.is_some_and(|task| task.thread_id.as_ref() == Some(&record.thread));
            Ok(home && board.remote_run(&record.task)?.is_none())
        });
        let gone_there = match at_home {
            Ok(home) => !home,
            Err(e) => {
                tracing::warn!("a move cut short was not settled: {e}");
                continue;
            }
        };
        if record.at == At::Moved || (record.at == At::Starting && gone_there) {
            continue;
        }
        if record.survivor().is_some() {
            let mut record = record;
            record.at = At::Ending;
            if let Err(e) = record.write() {
                tracing::warn!("a move cut short was not written down: {}", e.message);
            }
            continue;
        }
        if record.sent {
            leave(store, &record);
        }
        match record.remove() {
            Ok(()) => audit(store, &record, "cut short, not moved"),
            Err(e) => tracing::warn!("a move cut short was not taken back: {e}"),
        }
    }
}

// ------------------------------------------------------------------ what is left there

/// Owned here: a row says what is deleted on which host.
pub const LEFT_KEY: &str = "remote.move_left:";

/// Remember that `record`'s files may still be on its host.
fn leave(store: &block_engine::Store, record: &Record) {
    let key = format!("{LEFT_KEY}{}", record.run.session);
    let kept = serde_json::to_string(record)
        .map_err(|e| e.to_string())
        .and_then(|raw| store.kv_set(&key, &raw).map_err(|e| e.to_string()));
    if let Err(e) = kept {
        tracing::warn!("what a move left on a host could not be written down: {e}");
    }
}

fn left_on(store: &block_engine::Store, alias: &str) -> Result<Vec<Record>> {
    let mut found = Vec::new();
    for row in store.kv_under(LEFT_KEY)? {
        let (_, raw) = row?;
        match serde_json::from_str::<Record>(&raw) {
            Ok(record) if record.run.alias == alias => found.push(record),
            Ok(_) => {}
            Err(e) => tracing::warn!("what a move left on a host could not be read: {e}"),
        }
    }
    Ok(found)
}

/// Delete on the host what `record` made there and nothing started in. Whether nothing of it is
/// left. `now` is that it was made a moment ago; later, only what is still as it was made goes,
/// because a person may have found it and gone on in it.
fn clear_there(record: &Record, now: bool, ssh: &Ssh) -> bool {
    let cleared = check_host_key(&record.run, ssh)
        .and_then(|()| talk(&record.run.alias, &clearing(record, now), ssh, limit(ssh)));
    matches!(cleared, Ok(said) if matches!(reported(&said.heard), Some("cleared" | "not ours")))
}

/// What a worktree and a conversation there hold, as one digest each: written down once they are
/// whole, and compared before they are deleted.
const STATES: &str = r#"if command -v sha256sum >/dev/null 2>&1; then sum=sha256sum; else sum='shasum -a 256'; fi
tree() { ( cd "$worktree" && { git rev-parse HEAD; git status --porcelain --no-renames --untracked-files=all --ignored; git diff --no-ext-diff --no-textconv --binary HEAD; git ls-files -o -z | xargs -0 $sum; } 2>&1 | $sum ); }
said() { { find "$talk/$id.jsonl" "$talk/$id"; find "$talk/$id.jsonl" "$talk/$id" -type f -exec $sum {} +; } 2>&1 | LC_ALL=C sort | $sum; }
"#;

/// The mark named after the Thread there is made with the folder: without it, the folder is not
/// Tervin's and nothing is touched. `made` and `talked` say the same of the worktree and the
/// conversation. `started` is made here too, so a start that is still on its way finds it taken, and
/// `failed` beside it lets a clearing that was cut short be done again.
fn clearing(record: &Record, now: bool) -> String {
    format!(
        r#"echo
set -u
{{
{names}{STATES}now={now}
[ -e "$folder" ] || {{ echo 'tervin: cleared'; exit 0; }}
[ -e "$folder/$mark" ] || {{ echo 'tervin: not ours'; exit 0; }}
if mkdir "$folder/started" 2>/dev/null; then : > "$folder/failed"; elif [ ! -e "$folder/failed" ]; then echo 'tervin: may run'; exit 0; fi
kept=
same() {{
[ "$now" = true ] && return 0
if [ -f "$folder/$1" ]; then [ "$("$1")" = "$(cat "$folder/$1")" ]; return; fi
[ "$1" = tree ] && ( cd "$worktree" && [ "$(git rev-parse HEAD)" = "$head" ] && [ -z "$(git status --porcelain --untracked-files=all --ignored 2>&1)" ] )
}}
if [ -e "$folder/made" ]; then
if [ -e "$worktree" ] && same tree; then git -C "$repo" worktree remove --force "$worktree" >&2; fi
if [ -e "$worktree" ]; then kept=1
elif [ "$(git -C "$repo" rev-parse -q --verify "refs/heads/$branch")" = "$head" ]; then git -C "$repo" branch -q -D "$branch" >&2 || kept=1
fi
fi
if [ -e "$folder/talked" ]; then
if same said; then rm -rf "$talk/$id.jsonl" "$talk/$id"; rmdir "$talk" 2>/dev/null; fi
if [ -e "$talk/$id.jsonl" ] || [ -e "$talk/$id" ]; then kept=1; fi
fi
if [ -n "$kept" ]; then rm -rf "$folder/pack" "$folder/pack.tar"; echo 'tervin: kept'; exit 0; fi
rm -rf "$folder"
[ -e "$folder" ] || echo 'tervin: cleared'
exit 0
}}
"#,
        names = names(record),
    )
}

/// The words every script about a move starts with.
fn names(record: &Record) -> String {
    let mark = record.mark();
    let pairs = [
        ("mark", &mark),
        ("repo", &record.run.repo),
        ("worktree", &record.run.worktree),
        ("session", &record.run.session),
        ("folder", &record.folder),
        ("branch", &record.branch_there),
        ("head", &record.head),
        ("talk", &record.talk),
        ("id", &record.conversation),
    ];
    pairs
        .iter()
        .map(|(name, value)| format!("{name}={}\n", sh_quote(value)))
        .collect()
}

fn limit(ssh: &Ssh) -> Duration {
    ssh.wait.unwrap_or(HOST_LIMIT)
}

// ------------------------------------------------------------------ the sheet

/// Everything Move will do, shown before it. The window hands it back whole, and [`go`] composes it
/// again and does nothing where the two differ.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sheet {
    pub task_id: TaskId,
    pub alias: String,
    /// The repository there, as its machine names it.
    pub repo: String,
    /// The Thread the run there will have, so that a sheet composed again names the same places.
    pub thread_there: ThreadId,
    /// What `ssh` resolves the alias to, and the fingerprints this Mac holds for it.
    pub resolved: String,
    pub host_keys: Vec<String>,
    pub head: String,
    /// The commits the machine lacks.
    pub commits: u64,
    pub changed: Vec<Row>,
    pub new: Vec<Row>,
    pub removed: Vec<String>,
    pub work_sha256: String,
    pub conversation: TalkShown,
    /// Ignored files, by name: not sent.
    pub ignored: Vec<String>,
    /// What else stays, a sentence each.
    pub stays: Vec<String>,
    /// What was found there, a sentence each.
    pub checks: Vec<String>,
    /// What the agent will miss there, a sentence each.
    pub misses: Vec<String>,
    /// Where it all goes, a sentence each.
    pub crosses: Vec<String>,
    /// The command there, and the message it gives the agent.
    pub command: String,
    pub first_message: String,
    /// Folders of moves that did not finish, which Move deletes first.
    pub left: Vec<String>,
}

/// A sheet, and what is needed to do it.
struct Plan {
    sheet: Sheet,
    record: Record,
    conversation: PathBuf,
    known: Vec<String>,
    /// The command there, a word each, and where and under what it runs.
    words: Vec<String>,
    cwd: String,
    path: String,
    config: String,
    left: Vec<Record>,
    /// The bytes free there.
    room: u64,
}

fn cannot(why: impl std::fmt::Display) -> CommandError {
    CommandError::new("move_refused", why)
}

/// The sheet for moving `task`'s agent to `repo` on `alias`. Reads this machine, and asks that one
/// what it has: it is told the folder and nothing else. Blocking.
pub fn check(state: &AppState, task: &TaskId, alias: &str, repo: &str, ssh: &Ssh) -> Result<Sheet> {
    compose(state, task, alias, repo, ThreadId::new(), ssh).map(|plan| plan.sheet)
}

/// Why the agent of `thread` is not at rest here.
fn resting(state: &AppState, thread: &ThreadId) -> Result<()> {
    let busy = |why: &str| Err(CommandError::new("move_busy", why));
    if state.starting.read().contains_key(thread) {
        return busy("This agent is still starting. Move it once it is at rest.");
    }
    let session = (state.threads.read().get(thread)).map(|runtime| runtime.session.clone());
    let Some(session) = session else {
        return Ok(());
    };
    if session.mid_turn() {
        return busy("This agent is working. Move it once it is at rest.");
    }
    if state.waits_for_person(thread) {
        return busy("This agent waits for your answer. Answer it first.");
    }
    match session.background_tasks() {
        0 => Ok(()),
        n => busy(&format!(
            "This agent has {n} running in the background, which would not come along. Let it \
             finish, or stop it first."
        )),
    }
}

/// The version of the program a resume here would run, found and asked as a launch does it.
pub fn version_here(profile: &agent_runtime::AgentProfile, cwd: &Path) -> Option<String> {
    let env = profile.resolved_env();
    let binary = match profile.binary.trim() {
        "" => "claude",
        binary => binary,
    };
    let mut command = Command::new(binaries::spawn_name_for(binary, &env));
    command.args(&profile.args).arg("--version");
    command.current_dir(cwd).stdin(Stdio::null());
    for (name, value) in env {
        match value.is_empty() {
            true => command.env_remove(name),
            false => command.env(name, value),
        };
    }
    // As long as a host's answer to the same question may take is far too long here.
    let (status, stdout) =
        binaries::run_bounded(&mut command, Duration::from_secs(10), 64 * 1024).ok()?;
    status.success().then_some(())?;
    agent_runtime::claude::version_in(&stdout)
}

fn no_room(alias: &str, bytes: u64) -> CommandError {
    cannot(format!(
        "{alias} has too little room for this: it needs {} MB.",
        bytes * ROOM / 1_000_000 + 1
    ))
}

/// What a host said of itself, by [`asking`]'s words.
struct Found {
    said: BTreeMap<String, String>,
    refs: Vec<String>,
}

impl Found {
    fn get(&self, key: &str) -> &str {
        self.said.get(key).map(String::as_str).unwrap_or_default()
    }
}

/// Reads and changes nothing there. `claude` is looked for in `~/.local/bin` too, as
/// [`super::LOCAL_BIN`] says, and the run is given the `PATH` it was found on.
fn asking(repo: &str) -> String {
    format!(
        "echo\n\
         set -u\n\
         repo={repo}\n\
         missing=\n\
         for b in git tmux tar; do command -v \"$b\" >/dev/null 2>&1 || missing=\"$missing $b\"; done\n\
         command -v claude >/dev/null 2>&1 || PATH=$PATH:$HOME/.local/bin\n\
         command -v claude >/dev/null 2>&1 || missing=\"$missing claude\"\n\
         command -v sha256sum >/dev/null 2>&1 || command -v shasum >/dev/null 2>&1 || missing=\"$missing sha256sum\"\n\
         if [ -n \"$missing\" ]; then echo \"tervin: missing$missing\"; exit 0; fi\n\
         {TMUX_TOO_OLD}\
         if ! cd \"$repo\" 2>/dev/null || [ ! -d .git ] || [ \"$(cd .git && pwd -P)\" != \"$(pwd -P)/.git\" ]; then echo 'tervin: no repository'; exit 0; fi\n\
         say() {{ printf 'tervin-move %s %s\\n' \"$1\" \"$2\"; }}\n\
         say repo \"$(pwd -P)\"\n\
         say home \"$HOME\"\n\
         say config \"${{CLAUDE_CONFIG_DIR-}}\"\n\
         say path \"$PATH\"\n\
         say claude \"$(command -v claude)\"\n\
         say version \"$(claude --version </dev/null 2>/dev/null | head -n 1)\"\n\
         if claude auth status --json </dev/null >/dev/null 2>&1; then say signed yes; fi\n\
         say room \"$(df -Pk . | awk 'NR == 2 {{ print $4 }}')\"\n\
         say ref \"$(git rev-parse -q --verify HEAD)\"\n\
         git for-each-ref --sort=-committerdate --count={REFS_ASKED} --format='tervin-move ref %(objectname)'\n\
         echo 'tervin: checked'\n",
        repo = sh_quote(repo),
    )
}

fn ask(alias: &str, repo: &str, ssh: &Ssh) -> Result<Found> {
    let Said { heard, stderr, .. } = talk(alias, &asking(repo), ssh, limit(ssh))?;
    match reported(&heard) {
        Some("checked") => {}
        Some("no repository") => {
            return Err(cannot(format!(
                "{repo} on {alias} is not the folder of a git repository of its own."
            )))
        }
        Some(line) if line.starts_with("missing") => {
            let names = line.trim_start_matches("missing").trim();
            return Err(cannot(format!(
                "{alias} has no {names} on the PATH a non-interactive ssh command sees there."
            )));
        }
        Some(line) if line.starts_with("old tmux") => return Err(cannot(too_old(alias, line))),
        _ => return Err(unreached(alias, &stderr)),
    }
    let mut found = Found {
        said: BTreeMap::new(),
        refs: Vec::new(),
    };
    for line in heard.lines() {
        let Some((key, value)) = line
            .strip_prefix("tervin-move ")
            .and_then(|rest| rest.split_once(' '))
        else {
            continue;
        };
        match key {
            "ref" => found.refs.push(value.to_string()),
            _ => drop(found.said.insert(key.to_string(), value.to_string())),
        }
    }
    Ok(found)
}

fn compose(
    state: &AppState,
    id: &TaskId,
    alias: &str,
    repo: &str,
    there: ThreadId,
    ssh: &Ssh,
) -> Result<Plan> {
    let board = &state.work;
    let task = board
        .task(id)?
        .ok_or_else(|| CommandError::new("no_such_task", "That Task is no longer on the board."))?;
    // What this machine alone can refuse comes first, before any other is asked.
    let (thread, launch, root) = movable(state, &task)?;
    resting(state, &thread.id)?;
    let runtime_id = &thread.agent.runtime_id;
    let conversation_id = (thread.resume_id.clone())
        .filter(|id| uuid::Uuid::parse_str(id).is_ok())
        .ok_or_else(|| cannot("Claude Code has not said which conversation this is."))?;
    let profile = state.profile(Some(&launch.profile_id)).ok_or_else(|| {
        cannot("The profile this agent ran under is gone, so it could not carry on here either.")
    })?;
    if crate::commands::execution_identity(&profile) != launch.identity {
        return Err(cannot(
            "The profile this agent ran under has changed since, so it could not carry on here if \
             the move failed.",
        ));
    }
    crate::commands::resume_placement(&state.git, &thread, &launch)?;
    let env = profile.resolved_env();
    let env = env
        .iter()
        .map(|(name, value)| (name.as_str(), value.as_str()));
    let conversation = agent_runtime::claude::config_dir_under(env)
        .map(|config| agent_runtime::claude::transcript_of(&config, &conversation_id))
        .transpose()
        .map_err(|e| {
            cannot(format!(
                "Claude Code's conversations could not be read: {e}."
            ))
        })?
        .flatten()
        .ok_or_else(|| cannot("Claude Code has no saved conversation for this agent."))?;
    // Where the rule is known to give another name here, it cannot be trusted for the name there.
    let cwd_here = Path::new(&thread.cwd).canonicalize()?;
    let folder_here = conversation.parent().and_then(Path::file_name);
    let ruled = cwd_here
        .to_str()
        .and_then(agent_runtime::claude::project_folder);
    if ruled.is_some_and(|ruled| folder_here != Some(std::ffi::OsStr::new(&ruled))) {
        return Err(cannot(
            "Claude Code does not keep this conversation where Tervin expects it, so Tervin does \
             not know where to put it on another machine.",
        ));
    }
    let version = version_here(&profile, &cwd_here)
        .ok_or_else(|| cannot("The Claude Code on this Mac did not say its version."))?;
    let work = Work::read(&state.git, &root)?;
    let talk = Talk::read(&conversation)?.shown();
    let words = |effort: Option<&str>| -> Result<Vec<String>> {
        let mut words = vec!["--permission-mode".to_string(), "default".to_string()];
        if let Some(model) = &launch.model {
            words.extend(["--model".to_string(), model.clone()]);
        }
        if let Some(effort) = effort {
            words.extend(effort_words(runtime_id, effort).map_err(cannot)?);
        }
        Ok(words)
    };
    let options = words(launch.effort.as_deref())?;

    let alias = alias.trim();
    host_argv(alias, None, &[]).map_err(|e| CommandError::new("host_refused", e))?;
    let repo = repo.trim().trim_end_matches('/');
    if !repo.starts_with('/') || repo.chars().any(char::is_control) {
        return Err(CommandError::new(
            "host_repo",
            "Give the repository's absolute path on the machine, such as /home/you/project.",
        ));
    }
    let way = way(alias, ssh)?;
    let key = host_key(alias, ssh)?;
    let found = ask(alias, repo, ssh)?;

    let theirs = agent_runtime::claude::version_in(found.get("version").as_bytes());
    if theirs.as_deref() != Some(version.as_str()) {
        return Err(cannot(format!(
            "{alias} has Claude Code {}, and this Mac has {version}. A conversation is only moved \
             to the same version.",
            theirs.as_deref().unwrap_or("of a version it did not say")
        )));
    }
    if found.get("signed") != "yes" {
        return Err(cannot(format!(
            "Claude Code on {alias} did not say that it is signed in. Sign in there first."
        )));
    }
    let bytes = work.bytes() + talk.bytes + talk.beside_bytes;
    pack::within_limit(bytes)?;
    let room = (found.get("room").parse::<u64>().ok()).map(|kilobytes| kilobytes * 1024);
    let room = (room.filter(|room| *room >= bytes * ROOM)).ok_or_else(|| no_room(alias, bytes))?;
    let known = state.git.commits_in_common(&root, &found.refs)?;
    if known.is_empty() {
        return Err(cannot(format!(
            "{repo} on {alias} has no commit in common with this repository."
        )));
    }
    let head = work.carried.head.clone();
    let commits = state.git.commits_beyond(&root, &head, &known)?;

    let repo = found.get("repo").to_string();
    let session = session_name(&task.key, &there);
    let worktree = format!("{repo}/.git/tervin-worktrees/{session}");
    // The same place in the repository as here.
    let sub = cwd_here
        .strip_prefix(root.canonicalize()?)
        .map_err(|_| cannot("This agent does not run in its Task's worktree."))?;
    let cwd = match sub.to_str() {
        Some("") => worktree.clone(),
        Some(sub) => format!("{worktree}/{sub}"),
        None => return Err(cannot("This agent's folder has a name that is not text.")),
    };
    let named = agent_runtime::claude::project_folder(&cwd).ok_or_else(|| {
        cannot(format!(
            "Tervin does not know where Claude Code would keep the conversations of {cwd}. Use a \
             repository with a shorter path of letters, digits and / . _ - only."
        ))
    })?;
    let config = found.get("config").to_string();
    let config_dir = match config.as_str() {
        "" => format!("{}/.claude", found.get("home")),
        config => config.to_string(),
    };
    let claude = found.get("claude").to_string();
    if !config_dir.starts_with('/') || !claude.starts_with('/') {
        return Err(cannot(format!(
            "{alias} did not say where Claude Code and its folder are."
        )));
    }
    let talk_there = format!("{config_dir}/projects/{named}");
    let folder = format!("{repo}/.git/tervin-moves/{session}");
    // They go as words on the host's command line, now or at a later Reconnect or Fetch.
    let on_the_line = [&repo, &worktree, &folder].map(std::ffi::OsStr::new);
    host_argv(alias, None, &on_the_line)
        .map_err(|e| CommandError::new("host_repo", format!("The path on {alias}: {e}")))?;

    let branch = task.branch.clone().or_else(|| thread.git_branch.clone());
    let there_tail = session_tail(&there);
    let branch_there = format!("{}-moved{there_tail}", branch.as_deref().unwrap_or("agent"));
    let first_message = format!(
        "This conversation was moved to another machine. Your folder is now {cwd}. It was {}, and \
         that path is not on this machine. The committed, changed and new files came along. \
         Ignored files and running commands did not. Check the folder, and then wait for my next \
         message.",
        cwd_here.display()
    );
    let mut command = vec![
        claude,
        "--resume".into(),
        format!("{talk_there}/{conversation_id}.jsonl"),
    ];
    command.extend(options);
    command.push(first_message.clone());
    let shown: Vec<String> = command[..command.len() - 1]
        .iter()
        .map(|w| sh_quote(w))
        .collect();

    let left = left_on(&state.store, alias)?;
    let sheet = Sheet {
        task_id: id.clone(),
        alias: alias.to_string(),
        repo: repo.clone(),
        thread_there: there.clone(),
        resolved: way.resolved,
        host_keys: way.host_keys,
        head: head.clone(),
        commits,
        changed: work.rows(&work.carried.changed),
        new: work.rows(&work.carried.new),
        removed: work.carried.removed.clone(),
        work_sha256: work.sha256(),
        ignored: work.carried.ignored.clone(),
        stays: stays(&work),
        checks: vec![
            format!("git, tmux and tar are on {alias}."),
            format!("It has Claude Code {version}, as this Mac has, and it says it is signed in."),
            "It has room for this.".to_string(),
        ],
        misses: misses(&profile, &work),
        crosses: crosses(alias, &worktree, &folder, &talk_there, way.beside),
        command: shown.join(" "),
        first_message,
        left: left.iter().map(|record| record.folder.clone()).collect(),
        conversation: talk.clone(),
    };
    let counts = Counts {
        commits,
        changed: sheet.changed.len(),
        new: sheet.new.len(),
        removed: sheet.removed.len(),
        bytes: work.bytes(),
        conversation_bytes: talk.bytes + talk.beside_bytes,
    };
    let record = Record {
        at: At::Leaving,
        thread: thread.id,
        conversation: conversation_id,
        worktree: root,
        branch,
        task: id.clone(),
        there,
        branch_there,
        run: RemoteRun {
            alias: alias.to_string(),
            repo,
            worktree,
            session,
            host_key_fingerprint: key,
            last_seen_at: None,
        },
        folder,
        talk: talk_there,
        head,
        sent: false,
        counts,
        processes: Vec::new(),
        start: started_as(
            &cwd,
            found.get("path"),
            &config,
            &command[..command.len() - 1],
        ),
    };
    Ok(Plan {
        sheet,
        record,
        conversation,
        known,
        words: command,
        cwd,
        path: found.get("path").to_string(),
        config,
        left,
        room,
    })
}

/// The Thread of `task`, how it was launched and its worktree, where it is one that can move (FR-001).
fn movable(state: &AppState, task: &Task) -> Result<(Thread, LaunchRecord, PathBuf)> {
    let board = &state.work;
    if task.archived_at.is_some() || task.status != TaskStatus::InProgress {
        return Err(cannot(
            "Only the agent of a Task that is In progress is moved.",
        ));
    }
    if let Some(run) = board.remote_run(&task.id)? {
        return Err(cannot(format!("This Task already runs on {}.", run.alias)));
    }
    let (Some(id), Some(root)) = (&task.thread_id, &task.worktree) else {
        return Err(cannot("This Task has no agent with a worktree of its own."));
    };
    refusal("it is not moved again", Some(id), None, &[], None)?;
    if let Some(one) = read(id).ok().flatten().as_ref().and_then(Record::survivor) {
        return Err(cannot(format!(
            "Something this agent started still runs here (process {}). End that first.",
            one.pid
        )));
    }
    if board
        .arena(&task.id)?
        .is_some_and(|arena| arena.closed_at.is_none())
    {
        return Err(cannot("This Task has an open arena. Pick a lane first."));
    }
    crate::work::not_leased(&state.store, board, &task.id)?;
    let thread = state
        .store
        .get_thread(id)?
        .ok_or_else(|| cannot("Tervin has no record of this Task's agent."))?;
    if thread.agent.runtime_id != "claude-code" {
        return Err(cannot(format!(
            "{} is not moved: Claude Code is the only agent whose conversation Tervin knows how to \
             take along.",
            thread.agent.display_name
        )));
    }
    let launch = thread.launch.clone().ok_or_else(|| {
        cannot("Tervin has no record of how this agent was started, so it could not carry on here if the move failed.")
    })?;
    if launch.tier != tervin_core::Isolation::Worktree || launch.repo.is_none() {
        return Err(cannot(
            "Only an agent in a worktree of its own is moved, and not one in a container.",
        ));
    }
    let role = match &task.role_id {
        Some(role) => board.role(&task.project_root, role)?,
        None => None,
    };
    let limited = board
        .token_use(&task.id)?
        .is_some_and(|tokens| tokens.limit.is_some());
    if let Some(why) = unheld(role.as_ref(), limited) {
        return Err(cannot(why));
    }
    Ok((thread, launch, PathBuf::from(root)))
}

fn stays(work: &Work) -> Vec<String> {
    let mut stays = vec![
        "A command that runs, and the agent's memory of it.".to_string(),
        "Claude Code's own copies of earlier versions of files (file-history), so /rewind there \
         brings none back from before the move."
            .to_string(),
    ];
    let hidden = &work.carried.hidden;
    if !hidden.is_empty() {
        stays.push(format!(
            "Any change in these, which git was told not to look at: {}.",
            hidden.join(", ")
        ));
    }
    if work.carried.staged > 0 {
        stays.push(
            "What is staged. The files arrive as they are on disk, and nothing is staged there."
                .to_string(),
        );
    }
    stays
}

fn misses(profile: &agent_runtime::AgentProfile, work: &Work) -> Vec<String> {
    let mut misses = vec![
        "Tervin's rules, and the MCP servers Tervin gives it here.".to_string(),
        "The permissions it had here. It starts there with Claude Code's own questions on, unless \
         that machine's own settings turn them off. Tervin does not read those."
            .to_string(),
    ];
    if !profile.args.is_empty() {
        misses.push(format!(
            "Its profile's arguments: {}.",
            profile.args.join(" ")
        ));
    }
    let names: Vec<&str> = (profile.env.keys().chain(&profile.secrets_from_env))
        .map(String::as_str)
        .collect();
    if !names.is_empty() {
        misses.push(format!("Its profile's variables: {}.", names.join(", ")));
    }
    if work.carried.submodules {
        misses.push("The submodules' files. Fill them in there if it needs them.".to_string());
    }
    misses
}

fn crosses(
    alias: &str,
    worktree: &str,
    folder: &str,
    talk: &str,
    beside: Vec<String>,
) -> Vec<String> {
    let mut crosses = vec![
        format!("The files go to a new worktree on {alias}, {worktree}. Nothing of yours there is changed."),
        format!("The conversation goes to {talk}, where Claude Code there keeps that folder's."),
        format!("On the way it is packed in {folder}, which only your account there can read, and deleted after."),
        "Nothing else is sent, and nothing is pushed. The connection forwards no agent, no X11 and \
         no port."
            .to_string(),
    ];
    crosses.extend(beside);
    crosses
}

// ------------------------------------------------------------------ the move

/// A step, said as it begins.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Step {
    Stopping,
    Packing,
    Sending,
    Checking,
    Starting,
}

/// How a move ended that was not taken back.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Went {
    /// Whether the host said that it started. Where it did not, neither side starts it.
    pub known: bool,
    pub words: String,
}

const CARRY_ON: &str = "Nothing was moved. It is stopped here, and you can carry on here.";

/// Do what `shown` says. An error is a move that did not happen, with the agent able to carry on
/// here. Blocking.
pub fn go(
    state: &Arc<AppState>,
    bridge: &tokio::runtime::Handle,
    shown: &Sheet,
    ssh: &Ssh,
    tell: &dyn Fn(Step),
) -> Result<Went> {
    // The window's word for a new Thread, which becomes a branch and a folder there.
    let fresh = (shown.thread_there.as_str().chars())
        .all(|c| c.is_ascii_alphanumeric() || c == '_')
        && state.store.get_thread(&shown.thread_there)?.is_none();
    if !fresh {
        return Err(cannot("That is not a sheet Tervin made."));
    }
    let there = shown.thread_there.clone();
    let mut plan = compose(state, &shown.task_id, &shown.alias, &shown.repo, there, ssh)?;
    if &plan.sheet != shown {
        return Err(CommandError::new(
            "sheet_changed",
            "Something is no longer what this sheet showed. Nothing was done. Look at it again.",
        ));
    }
    let (store, alias) = (&state.store, shown.alias.as_str());
    // Before anything is done, and a move that could not be written down is not begun.
    store.append_audit(
        Some(&plan.record.thread),
        "user",
        "agent_move",
        "requested",
        None,
        Some("tervin"),
        None,
        None,
        Some(&numbers(&plan.record, "requested")),
    )?;
    let _held = stop_here(state, bridge, &plan.record, tell)
        .inspect_err(|_| audit(store, &plan.record, "not moved"))?;

    match carry(state, &mut plan, ssh, tell) {
        Err(e) => return Err(take_back(state, &plan.record, true, ssh, e)),
        Ok(()) => tell(Step::Starting),
    }
    let started = start(&plan, disconnect(store, alias), ssh);
    let (mut record, known) = match started {
        Ok(()) => (plan.record, true),
        Err(Unsent::Unsure(_)) => (plan.record, false),
        Err(Unsent::Refused(e)) => {
            return Err(match put_back(&state.work, &plan.record) {
                Ok(_) => take_back(state, &plan.record, true, ssh, e),
                // It did not start, and the board still names a run there, which Reconnect settles.
                Err(also) => CommandError::new(&e.code, format!("{} {}", e.message, also.message)),
            });
        }
    };
    let end = if known { "moved" } else { "not known" };
    if known {
        arrived(state, &mut record);
    }
    note(state, &record, known);
    audit(store, &record, end);
    let words = match known {
        true => format!("On {alias}, {NOT_GATED}."),
        false => format!(
            "Not known whether it started on {alias}. It may run there. Tervin starts it in neither \
             place until {alias} answers. Press \
             Reconnect on its Task to ask {alias}."
        ),
    };
    Ok(Went { known, words })
}

/// Write down that the agent leaves, stop it, and see it and what it started gone. On an error the
/// record is taken back.
fn stop_here(
    state: &Arc<AppState>,
    bridge: &tokio::runtime::Handle,
    record: &Record,
    tell: &dyn Fn(Step),
) -> Result<crate::work::TaskHold> {
    // A verdict, a delete and a resume of this Task take this turn too.
    let _ordered = state.verdicts.blocking_lock();
    let thread = &record.thread;
    resting(state, thread)?;
    let session = (state.threads.read().get(thread)).map(|runtime| runtime.session.clone());
    let pid = session.and_then(|session| session.process_id());
    let mut leaving = record.clone();
    if let Some(pid) = pid {
        leaving.processes = terminal_core::process::read(pid).into_iter().collect();
        leaving
            .processes
            .extend(crate::language_server::descendants(pid as i32));
    }
    {
        let _turn = crate::holds::turn()?;
        refusal("it is not moved again", Some(thread), None, &[], None)?;
        // A Stop or a Forget since the sheet was composed took away what it would carry on by.
        let row = state.store.get_thread(thread)?;
        if !row.is_some_and(|row| {
            row.launch.is_some() && row.resume_id.as_deref() == Some(&record.conversation)
        }) {
            return Err(cannot(
                "This agent was stopped or forgotten meanwhile. Nothing was moved.",
            ));
        }
        leaving.write()?;
    }
    tell(Step::Stopping);
    let stopped = (|| {
        state.secret_address.end(thread);
        bridge.block_on(crate::work::stop_before_retirement(
            crate::work::verdict_host(state),
            thread,
        ))?;
        state.rules.clear_task_grants(thread);
        gone(leaving.processes.clone())?;
        // Its own is stopped, so whatever else was started for the Task is another.
        bridge.block_on(crate::work::refuse_beside(state, &record.task, &[]))?;
        let doing = format!("moving this Task's agent to {}", record.run.alias);
        crate::work::hold_task_alone(&state.work, &record.task, &doing)
    })();
    stopped.map_err(|e| {
        let left = match leaving.survivor() {
            None => unwritten(record),
            // Kept, so that a second move still knows what has to be gone.
            Some(_) => {
                leaving.at = At::Ending;
                match leaving.write() {
                    Ok(()) => "Nothing was moved.".into(),
                    Err(e) => format!("Nothing was moved. {}", e.message),
                }
            }
        };
        CommandError::new(&e.code, format!("{} {left}", e.message))
    })
}

/// Take the record of a move away, and what to say of that.
fn unwritten(record: &Record) -> String {
    match record.remove() {
        Ok(()) => "Nothing was moved.".to_string(),
        Err(e) => format!(
            "Nothing was moved, and the record of it could not be removed: {e}. Open Tervin again \
             to carry on here."
        ),
    }
}

/// Wait for what the agent `started` to end with it.
fn gone(mut started: Vec<ChildProcess>) -> Result<()> {
    let deadline = std::time::Instant::now() + ENDS_WITH_IT;
    loop {
        started.retain(crate::language_server::still_there);
        let Some(one) = started.first() else {
            return Ok(());
        };
        if std::time::Instant::now() > deadline {
            return Err(CommandError::new(
                "move_still_running",
                format!(
                    "The agent was stopped, and it or something it started still runs here (process \
                     {}). End that first. Then you can move it, or carry on here.",
                    one.pid
                ),
            ));
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// Pack, send and check there, and then write down that it may start. Nothing in here can start it.
fn carry(state: &AppState, plan: &mut Plan, ssh: &Ssh, tell: &dyn Fn(Step)) -> Result<()> {
    tell(Step::Packing);
    let packed = pack(
        &Source {
            git: &state.git,
            root: &plan.record.worktree,
            conversation: &plan.conversation,
            known: &plan.known,
            work_sha256: &plan.sheet.work_sha256,
            talk: &plan.sheet.conversation,
        },
        &packs(&plan.record.thread),
    )?;
    if plan.room < packed.bytes * ROOM {
        return Err(no_room(&plan.record.run.alias, packed.bytes));
    }
    tell(Step::Sending);
    check_host_key(&plan.record.run, ssh)?;
    for left in &plan.left {
        if clear_there(left, false, ssh) {
            state
                .store
                .kv_delete(&format!("{LEFT_KEY}{}", left.run.session))?;
        }
    }
    plan.record.sent = true;
    plan.record.write()?;
    send(&plan.record, &packed, ssh)?;
    tell(Step::Checking);
    restore(plan, &packed.sha256, ssh)?;
    // Deleted here before it may start there: from then on only an answer settles it.
    drop(packed);
    plan.record.at = At::Starting;
    plan.record.write()?;
    let record = &plan.record;
    let launched = Launched {
        runtime_id: "claude-code".into(),
        cli: "claude".into(),
        alias: record.run.alias.clone(),
        session: record.run.session.clone(),
    };
    remember_launched(&state.store, &record.task, &launched)?;
    state.work.move_to_host(
        &record.task,
        &record.thread,
        &record.there,
        &record.branch_there,
        &record.run,
    )?;
    HEARD.lock().remove(&record.task);
    Ok(())
}

/// Makes the folder `$1` in `$2`, the mark `$3` that it is this move's, and the pack in it, from standard input. No quote, backslash or
/// `!`, which `host_argv` refuses: nothing here splits, because `IFS` is empty.
const SEND: &str = "umask 077; IFS=; set -f; set -C; \
    mkdir -p $2 && mkdir $1 && : > $1/$3 && cat > $1/pack.tar && echo tervin: sent";

fn send(record: &Record, packed: &pack::Packed, ssh: &Ssh) -> Result<()> {
    let alias = &record.run.alias;
    let ssh = Ssh {
        wait: ssh.wait.or(Some(FETCH_LIMIT)),
        ..ssh.clone()
    };
    let above = format!("{}/.git/tervin-moves", record.run.repo);
    let mark = record.mark();
    let words = ["sh", "-c", SEND, "sh", &record.folder, &above, &mark];
    let file = std::fs::File::open(&packed.file)?;
    let answer = ssh.output_from(alias, &words, file.into())?;
    let said = String::from_utf8_lossy(&answer.stderr);
    match reported(&String::from_utf8_lossy(&answer.stdout)) {
        Some("sent") if answer.status.success() => Ok(()),
        _ if answer.status.code() == Some(255) => Err(unreached(alias, &said)),
        _ => Err(CommandError::new(
            "move_not_sent",
            format!("It did not reach {alias} whole: {}.", quoted(&said)),
        )),
    }
}

/// Unpack it there in a worktree of its own and check every file in the place it will be used from.
fn restore(plan: &Plan, sha256: &str, ssh: &Ssh) -> Result<()> {
    let record = &plan.record;
    let alias = &record.run.alias;
    check_host_key(&record.run, ssh)?;
    let script = format!(
        "echo\n\
         set -u\n\
         {{\n\
         {names}\
         want={want}\n\
         cwd={cwd}\n\
         no() {{ echo \"$1\" >&2; echo 'tervin: not whole'; exit 0; }}\n\
         if command -v sha256sum >/dev/null 2>&1; then sum() {{ sha256sum \"$@\"; }}; else sum() {{ shasum -a 256 \"$@\"; }}; fi\n\
         sums() {{ [ ! -s \"$1\" ] || sum -c \"$1\" >/dev/null; }}\n\
         cd \"$folder\" || no 'The folder is gone.'\n\
         [ \"$(sum < pack.tar | cut -c 1-64)\" = \"$want\" ] || no 'What arrived is not what was sent.'\n\
         mkdir pack && tar -xmof pack.tar -C pack || no 'It could not be unpacked.'\n\
         pack=$folder/pack\n\
         for f in work.tar work.sums work.links work.runs work.removed talk.sums; do [ -f \"$pack/$f\" ] || no 'A part of it is missing.'; done\n\
         [ -s \"$pack/talk.sums\" ] || no 'A part of it is missing.'\n\
         if [ -f \"$pack/commits.bundle\" ]; then git -C \"$repo\" bundle unbundle \"$pack/commits.bundle\" >/dev/null || no 'The commits could not be read.'; fi\n\
         [ ! -e \"$worktree\" ] && ! git -C \"$repo\" rev-parse -q --verify \"refs/heads/$branch\" >/dev/null || no 'A worktree or a branch of that name is there.'\n\
         : > made\n\
         git -C \"$repo\" worktree add -q -b \"$branch\" \"$worktree\" \"$head\" >&2 || no 'The worktree could not be made.'\n\
         cd \"$worktree\" || no 'The worktree is not there.'\n\
         while IFS= read -r f; do rm -f -- \"$f\"; rmdir -p -- \"${{f%/*}}\" 2>/dev/null; done < \"$pack/work.removed\"\n\
         tar -xmof \"$pack/work.tar\" || no 'The files could not be unpacked.'\n\
         sums \"$pack/work.sums\" || no 'A file is not what was sent.'\n\
         while IFS= read -r f && IFS= read -r to; do [ -L \"$f\" ] && [ \"$(readlink \"$f\")\" = \"$to\" ] || no 'A link is not what was sent.'; done < \"$pack/work.links\"\n\
         while IFS= read -r f; do [ -x \"$f\" ] || no 'A file that could be run cannot be.'; done < \"$pack/work.runs\"\n\
         while IFS= read -r f; do if [ -L \"$f\" ] || {{ [ -e \"$f\" ] && [ ! -d \"$f\" ]; }}; then no 'A removed file is still there.'; fi; done < \"$pack/work.removed\"\n\
         [ \"$(git rev-parse HEAD)\" = \"$head\" ] || no 'The worktree is at another commit.'\n\
         cd \"$cwd\" && [ \"$(pwd -P)\" = \"$cwd\" ] || no 'The agent would not be in the folder it is told.'\n\
         if [ -e \"$talk/$id.jsonl\" ] || [ -e \"$talk/$id\" ]; then no 'A conversation of that name is there.'; fi\n\
         : > \"$folder/talked\"\n\
         umask 077\n\
         mkdir -p \"$talk\" && cp -R \"$pack/talk/.\" \"$talk/\" && cd \"$talk\" || no 'The conversation could not be put in place.'\n\
         sums \"$pack/talk.sums\" || no 'The conversation is not what was sent.'\n\
         ! tmux has-session -t \"=$session\" 2>/dev/null || no 'A tmux session of that name is there.'\n\
         {STATES}\
         tree > \"$folder/tree\" && said > \"$folder/said\" || no 'What was put there could not be written down.'\n\
         echo 'tervin: whole'\n\
         exit 0\n\
         }}\n",
        names = names(record),
        want = sh_quote(sha256),
        cwd = sh_quote(&plan.cwd),
    );
    let said = talk(alias, &script, ssh, limit(ssh))?;
    match reported(&said.heard) {
        Some("whole") => Ok(()),
        Some("not whole") => Err(CommandError::new(
            "move_not_whole",
            format!(
                "{alias} could not put it in place: {}",
                quoted(&said.stderr)
            ),
        )),
        _ => Err(unreached(alias, &said.stderr)),
    }
}

/// `words` in `cwd`, under what the checked `claude` ran under: tmux gives a pane the environment its
/// server was started in, which can be another.
fn started_as(cwd: &str, path: &str, config: &str, words: &[String]) -> Vec<String> {
    let run = "cd \"$1\" || exit 1; PATH=$2; export PATH; \
               if [ -n \"$3\" ]; then CLAUDE_CONFIG_DIR=$3; export CLAUDE_CONFIG_DIR; \
               else unset CLAUDE_CONFIG_DIR; fi; shift 3; \"$@\"; exit $?";
    let mut argv = ["sh", "-c", run, "sh", cwd, path, config]
        .map(str::to_string)
        .to_vec();
    argv.extend_from_slice(words);
    argv
}

/// The one step that can start it. Only tmux's own word that it has no such session is a start that
/// failed; any other answer is not known. The part after [`READY`] is one command to the host's `sh`, so it
/// is run whole or, where the connection broke inside it, not at all; and it goes on without the
/// connection, so a mark is not left half made.
fn start(plan: &Plan, disconnect: Disconnect, ssh: &Ssh) -> std::result::Result<(), Unsent> {
    let record = &plan.record;
    let alias = &record.run.alias;
    let hooks = match disconnect {
        Disconnect::Pause => pause_hooks(),
        _ => String::new(),
    };
    let argv = started_as(&plan.cwd, &plan.path, &plan.config, &plan.words);
    let argv: Vec<String> = argv.iter().map(|word| tmux_word(word)).collect();
    let script = format!(
        "echo\n\
         set -u\n\
         {names}\
         [ -d \"$folder/pack\" ] || {{ echo 'tervin: gone'; exit 0; }}\n\
         {READY}\
         {{\n\
         trap '' HUP PIPE\n\
         if ! mkdir \"$folder/started\" 2>/dev/null; then echo 'tervin: settled'; exit 0; fi\n\
         if tmux new-session -d -s \"$session\" -c {cwd} {argv} \\; set-option -w -t \"=$session:\" remain-on-exit on{hooks} || tmux has-session -t \"=$session\" 2>/dev/null; then\n\
         : > \"$folder/running\"\n\
         rm -rf \"$folder/pack\" \"$folder/pack.tar\"\n\
         echo 'tervin: launched'\n\
         else\n\
         case \"$(tmux has-session -t \"=$session\" 2>&1)\" in\n\
         *\"can't find session: \"*|*'no server running on '*|*'(No such file or directory)'*) : > \"$folder/failed\"; echo 'tervin: no session';;\n\
         *) echo 'tervin: unsure';;\n\
         esac\n\
         fi\n\
         exit 0\n\
         }}\n",
        names = names(record),
        cwd = tmux_dir(&plan.cwd),
        argv = argv.join(" "),
    );
    check_host_key(&record.run, ssh).map_err(Unsent::Refused)?;
    let said = talk(alias, &script, ssh, limit(ssh)).map_err(Unsent::Refused)?;
    let refused = |why: String| Err(Unsent::Refused(CommandError::new("move_not_started", why)));
    match reported(&said.heard) {
        Some("launched") => Ok(()),
        Some("no session") => refused(format!(
            "tmux on {alias} could not start it: {}.",
            quoted(&said.stderr)
        )),
        Some("gone") => refused(format!("What was sent is no longer on {alias}.")),
        Some("settled") => refused(format!("{alias} had already been asked to give it up.")),
        _ if !said.ready => Err(Unsent::Refused(unreached(alias, &said.stderr))),
        _ => Err(Unsent::Unsure(said.stderr)),
    }
}

/// The host said that it started.
fn arrived(state: &AppState, record: &mut Record) {
    record.at = At::Moved;
    // The record that stays refuses all the same, and the next Reconnect writes this again.
    if let Err(e) = record.write() {
        tracing::warn!(
            "that an agent moved could not be written down: {}",
            e.message
        );
    }
    let run = &record.run.session;
    if let Err(e) = (state.work).set_task_last_seen(&record.task, run, tervin_core::now()) {
        tracing::warn!("when an agent that moved was seen could not be written down: {e}");
    }
}

/// Give the Task back to its Thread here. `false` is that it went on to something else since, and
/// is that one's.
fn put_back(board: &Board, record: &Record) -> Result<bool> {
    HEARD.lock().remove(&record.task);
    board
        .move_back(&record.task, &record.there, &record.home())
        .map_err(|e| {
            CommandError::new(
                "move_board",
                format!("The Task could not be given back to its agent here: {e}. Press Reconnect on it to try again."),
            )
        })
}

/// End a move that started nothing there: `e` with what is so now.
fn take_back(
    state: &AppState,
    record: &Record,
    now: bool,
    ssh: &Ssh,
    e: CommandError,
) -> CommandError {
    let mut said = e.message;
    if record.sent && !clear_there(record, now, ssh) {
        leave(&state.store, record);
        said.push_str(&format!(
            " What was sent may still be on {} in {}. The next move to {} deletes it, where nothing \
             in it was changed since.",
            record.run.alias, record.folder, record.run.alias
        ));
    }
    let end = match record.remove() {
        Ok(()) => CARRY_ON.to_string(),
        Err(_) => unwritten(record),
    };
    audit(&state.store, record, "not moved");
    CommandError::new(&e.code, format!("{said} {end}"))
}

// ------------------------------------------------------------------ a lost answer

/// Ask the host how the move of `task` ended, where that is not known. `Some` is that it did not
/// start there and the agent can carry on here; `None` is that nothing is open. Blocking.
pub fn settle(state: &AppState, task: &TaskId, ssh: &Ssh) -> Result<Option<String>> {
    let unread = |why: String| CommandError::new("agent_moved", why);
    if open(task).map_err(unread)?.is_none() {
        return Ok(None);
    }
    let _held = crate::work::hold_task_alone(&state.work, task, "asking how a move ended")?;
    let Some(mut record) = open(task).map_err(unread)? else {
        return Ok(None);
    };
    check_host_key(&record.run, ssh)?;
    let alias = record.run.alias.clone();
    let script = format!(
        "echo\n\
         set -u\n\
         {{\n\
         {names}\
         if mkdir \"$folder/started\" 2>/dev/null; then : > \"$folder/failed\"; echo 'tervin: not started'\n\
         elif [ -e \"$folder/failed\" ]; then echo 'tervin: not started'\n\
         elif [ -e \"$folder/running\" ] || tmux has-session -t \"=$session\" 2>/dev/null; then echo 'tervin: started'\n\
         else echo 'tervin: not said'; fi\n\
         exit 0\n\
         }}\n",
        names = names(&record),
    );
    let said = talk(&alias, &script, ssh, limit(ssh))?;
    match reported(&said.heard) {
        Some("started") => {
            arrived(state, &mut record);
            audit(&state.store, &record, "moved");
            Ok(None)
        }
        Some("not started") => {
            let mut why = format!("It did not start on {alias}.");
            if !put_back(&state.work, &record)? {
                why.push_str(" Its Task has gone on to something else, and this agent is a Thread of its own now.");
            }
            let why = CommandError::new("move_not_started", why);
            Ok(Some(take_back(state, &record, false, ssh, why).message))
        }
        Some("not said") => Err(CommandError::new(
            "move_unknown",
            format!(
                "{alias} answered, and what is there does not say whether it started: no tmux \
                 session, and no mark that it failed. Look there before you carry on here."
            ),
        )),
        _ => Err(unreached(&alias, &said.stderr)),
    }
}

/// The person carries on here without an answer from the host, told that it may then run twice
/// (FR-004). Contacts nobody. Blocking.
pub fn give_up(state: &AppState, task: &TaskId) -> Result<()> {
    let _held = crate::work::hold_task_alone(&state.work, task, "giving a move up")?;
    let record = open(task)
        .map_err(|why| CommandError::new("agent_moved", why))?
        .ok_or_else(|| cannot("Nothing about this Task's move is open."))?;
    put_back(&state.work, &record)?;
    leave(&state.store, &record);
    record.remove()?;
    audit(&state.store, &record, "given up without an answer");
    Ok(())
}

// ------------------------------------------------------------------ what is written down

fn numbers(record: &Record, end: &str) -> String {
    serde_json::json!({
        "kind": "agent_move", "remote": record.run.alias, "gate": NOT_GATED, "end": end,
        "counts": record.counts,
    })
    .to_string()
}

fn audit(store: &block_engine::Store, record: &Record, end: &str) {
    let written = store.append_audit(
        Some(&record.thread),
        "tervin",
        "agent_move",
        "decided",
        None,
        Some("tervin"),
        None,
        None,
        Some(&numbers(record, end)),
    );
    if let Err(e) = written {
        tracing::warn!("how a move ended could not be written down: {e}");
    }
}

/// One Run in the Ledger for the run there, observed and not gated, as a launch on a host has.
fn note(state: &AppState, record: &Record, known: bool) {
    use block_engine::run::{Actor, Gate, Outcome, Run};
    let now = tervin_core::now();
    let run = Run {
        id: tervin_core::RunId::new(),
        parent_id: None,
        actor: Actor::Human,
        intent: numbers(record, if known { "moved" } else { "not known" }),
        cwd: format!("{}:{}", record.run.alias, record.run.worktree),
        repo_root: None,
        worktree: None,
        branch: Some(record.branch_there.clone()),
        started_at: now,
        ended_at: now,
        exit_code: None,
        outcome: if known {
            Outcome::Ok
        } else {
            Outcome::Unobserved
        },
        gate: Gate::Observed,
        thread_id: Some(record.there.clone()),
        block_id: None,
        cost_json: None,
        task_id: None,
        spec_hash: None,
        role_id: None,
        role_name: None,
    }
    .caused_by(Some(record.task.clone()), None)
    .map_err(|e| e.to_string())
    .and_then(|run| state.store.append_run(&run).map_err(|e| e.to_string()));
    if let Err(e) = run {
        tracing::warn!("the Ledger row of a move could not be written: {e}");
    }
}

// ------------------------------------------------------------------ the commands

type State<'a> = tauri::State<'a, Arc<AppState>>;

/// Ask a machine what it has and show what a move there would do. Sends the folder's path.
#[tauri::command]
pub async fn agent_move_check(
    state: State<'_>,
    task_id: String,
    alias: String,
    repo: String,
) -> Result<Sheet> {
    let state = state.inner().clone();
    let task = TaskId::from_external(task_id);
    crate::commands::blocking(move || {
        here(&state, &task)?;
        check(&state, &task, &alias, &repo, &shell::ssh())
    })
    .await
}

/// Move the agent as `sheet` shows. Each step is said as a `move://step` event.
#[tauri::command]
pub async fn agent_move(state: State<'_>, app: tauri::AppHandle, sheet: Sheet) -> Result<Went> {
    use tauri::Emitter as _;
    let state = state.inner().clone();
    let bridge = tokio::runtime::Handle::current();
    crate::commands::blocking(move || {
        here(&state, &sheet.task_id)?;
        let task = sheet.task_id.clone();
        let tell = move |step: Step| {
            let _ = app.emit(
                "move://step",
                serde_json::json!({ "taskId": task, "step": step }),
            );
        };
        go(&state, &bridge, &sheet, &shell::ssh(), &tell)
    })
    .await
}

/// Carry on here without an answer from the machine (FR-004).
#[tauri::command]
pub async fn agent_move_give_up(state: State<'_>, task_id: String) -> Result<()> {
    let state = state.inner().clone();
    let task = TaskId::from_external(task_id);
    crate::commands::blocking(move || {
        here(&state, &task)?;
        give_up(&state, &task)
    })
    .await
}

/// A Task of the open project's board, as every Task command reads one.
fn here(state: &AppState, task: &TaskId) -> Result<()> {
    let project = crate::work::project_key(&state.project_root());
    crate::work::task_row(&state.work, &project, task).map(drop)
}
