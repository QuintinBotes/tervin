//! A Thread's checkpoints (spec 017): one is taken of its worktree before each prompt reaches
//! its agent, and after each command that finishes there, so the person can put the files back
//! as they were before any turn or after any command.
//!
//! The store is `<data_dir>/checkpoints/<thread>.git`, outside every project, and leaves
//! with the worktree: [`crate::work::remove_thread_worktree`] calls [`forget`] once git has
//! removed the checkout, and a kept checkout keeps its checkpoints. What a checkpoint holds
//! and what a restore may write are `git_service::checkpoint`'s.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, LazyLock};

use block_engine::{Block, BlockFilter, Store, TestSummary};
use git_service::{GitService, STORE_BYTES};
use parking_lot::Mutex;
use serde::Serialize;
use tauri::Emitter as _;
use tervin_core::{ThreadId, Timestamp};
use tokio::sync::{Mutex as Gate, OwnedMutexGuard};

use crate::commands::Result;
use crate::state::{AppState, ThreadWorktree};

/// How many Review lists, newest first. Four pages of commands, so the prompts among them are
/// still there after a long turn.
pub const LISTED: usize = 200;

/// How many of a Thread's commands History lists with their checkpoints: a page of Runs.
const COMMANDS: usize = 50;

/// How many Blocks are read at a time while looking for those.
const PAGE: usize = 200;

/// Where `thread`'s checkpoints are kept under `root`, or none for an id that could leave it.
pub fn store_in(root: &Path, thread: &str) -> Option<PathBuf> {
    let plain = !thread.is_empty()
        && thread
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    (plain && root.is_absolute()).then(|| root.join("checkpoints").join(format!("{thread}.git")))
}

pub fn store(thread: &str) -> Option<PathBuf> {
    store_in(&tervin_core::paths::data_dir(), thread)
}

/// One per Thread, held from a prompt's checkpoint until the prompt is with the agent, and
/// by a restore from its check that no agent is running until its last write: a restore
/// never starts between a checkpoint and the turn it was taken for.
pub fn held(thread: &str) -> Arc<Gate<()>> {
    static HELD: LazyLock<Mutex<HashMap<String, Arc<Gate<()>>>>> = LazyLock::new(Default::default);
    HELD.lock().entry(thread.to_string()).or_default().clone()
}

/// The Threads whose worktree Tervin removed. That, and never a directory that is not there just
/// now (one moved, or on a disk that is away), is what deletes a store or stops one being made.
static RETIRED: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(Default::default);

/// `take`, unless `thread`'s worktree was removed. One removed while it ran has its store
/// deleted again, because `take` may have made it after the removal's own [`forget`].
fn unless_retired<T>(root: &Path, thread: &str, take: impl FnOnce() -> T) -> Option<T> {
    let retired = || RETIRED.lock().contains(thread);
    if retired() {
        return None;
    }
    let taken = take();
    if retired() {
        forget(root, thread);
        return None;
    }
    Some(taken)
}

/// How many restores began or ended writing, in any Thread.
static RESTORES: AtomicU64 = AtomicU64::new(0);

/// Each Thread's newest of them.
static RESTORED: LazyLock<Mutex<HashMap<String, u64>>> = LazyLock::new(Default::default);

/// Read where a command's end is heard, and kept with it: a restore counted after this one wrote
/// over the files that command left.
pub fn restores() -> u64 {
    RESTORES.load(Ordering::SeqCst)
}

/// Count a restore in `thread`'s worktree, under its gate, before its first write and after its last.
pub fn restoring(thread: &str) {
    let mut all = RESTORED.lock();
    let now = RESTORES.fetch_add(1, Ordering::SeqCst) + 1;
    all.insert(thread.to_string(), now);
}

/// The worktree's files as they are, before `prompt` goes to the agent working in it. A
/// refusal comes back as the sentence the person reads beside the prompt, which still goes:
/// a checkpoint that could not be taken is not a reason to keep the person's words back.
pub fn before_prompt(
    git: &GitService,
    root: &Path,
    worktree: &Path,
    thread: &str,
    prompt: &str,
) -> Option<String> {
    let label = first_line(prompt);
    let taken = match store_in(root, thread) {
        None => Err(format!("{thread} cannot name a checkpoint store.")),
        Some(store) => unless_retired(root, thread, || {
            git.checkpoint(&store, worktree, &format!("Before {label}"), STORE_BYTES)
                .map_err(|e| e.to_string())
        })
        .unwrap_or_else(|| Err("its copy of the repo was removed.".into())),
    };
    taken
        .err()
        .map(|e| format!("No checkpoint was taken before this prompt: {e}"))
}

/// The first line of a prompt or a command, quoted and cut to what a list row holds.
fn first_line(text: &str) -> String {
    let line = text.lines().map(str::trim).find(|l| !l.is_empty());
    let line = line.unwrap_or("");
    let short: String = line.chars().take(80).collect();
    let cut = if short.len() < line.len() { "…" } else { "" };
    format!("“{short}{cut}”")
}

/// A checkpoint not taken before a prompt that was sent from somewhere with no answer to carry
/// the sentence (a Task's launch, a handoff, a Send back note): said in every window instead.
pub fn refused(sentence: &str) {
    tracing::warn!("{sentence}");
    if let Some(app) = crate::work::ORBIT_APP.get() {
        let _ = app.emit("checkpoint://refused", sentence);
    }
}

/// What `block://checkpoint` carries: the checkpoint one command has, or why it has none.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Announced {
    pub block_id: String,
    pub command: String,
    /// The Thread whose worktree it is.
    pub thread_id: String,
    /// The Thread that ran the command, or none for the person's own.
    pub ran_by: Option<String>,
    /// The worktree, as Review names it.
    pub root: String,
    pub sha: Option<String>,
    pub refusal: Option<String>,
}

/// A command waiting for its checkpoint.
struct Waiting {
    block_id: String,
    command: String,
    ran_by: Option<String>,
    /// [`restores`] when it finished.
    finished: u64,
}

/// Commands that finished in each Thread's worktree and have no checkpoint yet.
static WAITING: LazyLock<Mutex<HashMap<String, Vec<Waiting>>>> = LazyLock::new(Default::default);

/// The Thread whose worktree holds `cwd`, links resolved on both sides.
fn copy_holding(
    copies: impl IntoIterator<Item = (ThreadId, ThreadWorktree)>,
    cwd: &Path,
) -> Option<(ThreadId, ThreadWorktree)> {
    let cwd = cwd.canonicalize().ok()?;
    copies.into_iter().find(|(_, copy)| {
        copy.path
            .canonicalize()
            .is_ok_and(|root| cwd.starts_with(root))
    })
}

/// Take a checkpoint of the worktree `block` finished in, if it is one Tervin cut for a Thread,
/// and announce it. `finished` is [`restores`] as the command ended. Returns once that is queued:
/// nothing waits for it.
pub fn after_block(
    state: &Arc<AppState>,
    app: &impl crate::window::Tells,
    block: &Block,
    finished: u64,
) {
    // A command on another machine has a directory there, whatever its path reads like here.
    if block.host != "local" {
        return;
    }
    let copies = state.worktrees.read().clone();
    if copies.is_empty() {
        return;
    }
    let Some((thread, copy)) = copy_holding(copies, Path::new(&block.cwd)) else {
        return;
    };
    let waiting = Waiting {
        block_id: block.id.to_string(),
        command: block.command.clone(),
        ran_by: block.thread_id.as_ref().map(ToString::to_string),
        finished,
    };
    {
        let mut all = WAITING.lock();
        let queue = all.entry(thread.to_string()).or_default();
        queue.push(waiting);
        // Someone is already waiting for the gate, and takes this one along.
        if queue.len() > 1 {
            return;
        }
    }
    let (git, app) = (state.git.clone(), app.clone());
    std::thread::spawn(move || {
        let root = tervin_core::paths::data_dir();
        let said = take_waiting(&git, &root, &copy.path, thread.as_str());
        // Under the lock `forget` announces under, so no chip is drawn after its store is gone.
        let retired = RETIRED.lock();
        if !retired.contains(thread.as_str()) {
            for said in said {
                app.tell("block://checkpoint", said);
            }
        }
    });
}

/// One checkpoint for every command of `thread`'s waiting once its gate is free. One that ended
/// before a restore wrote gets none and is told so: the files are no longer the ones it left.
fn take_waiting(git: &GitService, root: &Path, worktree: &Path, thread: &str) -> Vec<Announced> {
    let gate = held(thread);
    let _held = gate.blocking_lock();
    let waiting = drain(thread);
    let restored = RESTORED.lock().get(thread).copied().unwrap_or(0);
    let standing: Vec<&Waiting> = waiting.iter().filter(|w| w.finished >= restored).collect();
    let taken = match (standing.last(), store_in(root, thread)) {
        (None, _) => Ok(None),
        (_, None) => Err(format!("{thread} cannot name a checkpoint store.")),
        (Some(last), Some(store)) => {
            let ids: Vec<String> = standing.iter().map(|w| w.block_id.clone()).collect();
            let label = first_line(&last.command);
            let taken = unless_retired(root, thread, || {
                git.checkpoint_after(&store, worktree, &label, &ids, STORE_BYTES)
            });
            // Its Thread ended and the checkout went with it, checkpoints and all.
            let Some(taken) = taken else {
                return Vec::new();
            };
            taken
                .map(|taken| taken.first().map(|t| t.sha.clone()))
                .map_err(|e| e.to_string())
        }
    };
    if let Err(e) = &taken {
        tracing::warn!("no checkpoint was taken after a command of {thread}: {e}");
    }
    let refused = |why: &str| Some(format!("No checkpoint was taken after this command: {why}"));
    waiting
        .into_iter()
        .map(|w| {
            let (sha, refusal) = if w.finished < restored {
                (
                    None,
                    refused("the files here were put back to a checkpoint first."),
                )
            } else {
                match &taken {
                    Ok(sha) => (sha.clone(), None),
                    Err(e) => (None, refused(e)),
                }
            };
            Announced {
                block_id: w.block_id,
                command: w.command,
                thread_id: thread.to_string(),
                ran_by: w.ran_by,
                root: worktree.display().to_string(),
                sha,
                refusal,
            }
        })
        .collect()
}

fn drain(thread: &str) -> Vec<Waiting> {
    WAITING.lock().remove(thread).unwrap_or_default()
}

/// One command of a Thread and the checkpoint taken after it.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CheckpointRow {
    pub block_id: String,
    pub command: String,
    pub started_at: Timestamp,
    pub duration_ms: Option<u64>,
    pub tests: Option<TestSummary>,
    pub sha: String,
    /// The files were exactly the checked-out commit's.
    pub clean: bool,
    /// No file changed since the checkpoint before.
    pub unchanged: bool,
    /// Otherwise what did, in git's words, where git can say.
    pub changed: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ThreadCheckpoints {
    /// The Thread's worktree while Tervin holds it, which is where Review can restore one.
    pub root: Option<String>,
    /// Oldest first, of the newest [`COMMANDS`] the Thread ran that have one.
    pub rows: Vec<CheckpointRow>,
}

/// The checkpoints taken after `thread`'s own commands.
pub fn of_thread(
    git: &GitService,
    blocks: &Store,
    data: &Path,
    thread: &ThreadId,
    root: Option<String>,
) -> Result<ThreadCheckpoints> {
    let mut rows = Vec::new();
    if let Some(store) = store_in(data, thread.as_str()) {
        let mut taken: HashMap<String, _> = git
            .block_checkpoints(&store)?
            .into_iter()
            .map(|c| (c.block_id.clone(), c))
            .collect();
        if !taken.is_empty() {
            let mut ran = Vec::new();
            // A page at a time: a Thread's newest commands may be ones with no checkpoint.
            for page in 0.. {
                let blocks = blocks.query_blocks(&BlockFilter {
                    thread_id: Some(thread.clone()),
                    limit: PAGE,
                    offset: page * PAGE,
                    ..Default::default()
                })?;
                let last = blocks.len() < PAGE;
                ran.extend(
                    blocks
                        .into_iter()
                        .filter_map(|b| Some((taken.remove(b.id.as_str())?, b))),
                );
                if last || ran.len() >= COMMANDS || taken.is_empty() {
                    break;
                }
            }
            ran.truncate(COMMANDS);
            let shas: Vec<&str> = ran.iter().map(|(c, _)| c.sha.as_str()).collect();
            let changes = git.checkpoint_changes(&store, &shas)?;
            rows.extend(ran.into_iter().rev().map(|(c, block)| {
                CheckpointRow {
                    block_id: c.block_id,
                    command: block.command,
                    started_at: block.started_at,
                    duration_ms: block.duration_ms,
                    tests: block.tests,
                    changed: (!c.unchanged)
                        .then(|| changes.get(&c.sha).cloned())
                        .flatten(),
                    sha: c.sha,
                    clean: c.clean,
                    unchanged: c.unchanged,
                }
            }));
        }
    }
    Ok(ThreadCheckpoints { root, rows })
}

/// [`before_prompt`] under Tervin's data directory, off the async runtime, with the Thread's
/// gate taken first. Keep the guard until the prompt has been handed to the agent.
pub async fn before_prompt_in_data(
    git: GitService,
    worktree: Option<PathBuf>,
    thread: String,
    prompt: String,
) -> (OwnedMutexGuard<()>, Option<String>) {
    let gate = held(&thread).lock_owned().await;
    let Some(worktree) = worktree else {
        return (gate, None);
    };
    let root = tervin_core::paths::data_dir();
    let said = tokio::task::spawn_blocking(move || {
        before_prompt(&git, &root, &worktree, &thread, &prompt)
    })
    .await
    .unwrap_or_else(|e| Some(format!("No checkpoint was taken before this prompt: {e}")));
    (gate, said)
}

/// Delete `thread`'s checkpoints, once its worktree is gone, and tell every window, so no card
/// goes on naming one. Only for a worktree Tervin removed: this is every copy of what it held.
pub fn forget(root: &Path, thread: &str) {
    let mut retired = RETIRED.lock();
    retired.insert(thread.to_string());
    let Some(store) = store_in(root, thread) else {
        return;
    };
    // `remove_dir_all` removes a link as itself; the directory above it is checked by hand.
    if store
        .parent()
        .and_then(|p| std::fs::symlink_metadata(p).ok())
        .is_some_and(|m| m.is_dir())
    {
        match std::fs::remove_dir_all(&store) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
                tracing::warn!("checkpoints of {thread} were kept: {e}");
            }
            _ => {
                if let Some(app) = crate::work::ORBIT_APP.get() {
                    let _ = app.emit("checkpoint://forgotten", thread);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    fn repo() -> Option<tempfile::TempDir> {
        let dir = tempfile::tempdir().ok()?;
        let git = |args: &[&str]| {
            Command::new("git")
                .current_dir(dir.path())
                .env("GIT_CONFIG_GLOBAL", "/dev/null")
                .env("GIT_CONFIG_SYSTEM", "/dev/null")
                .args(args)
                .output()
                .is_ok_and(|o| o.status.success())
        };
        std::fs::write(dir.path().join("a.txt"), "base\n").ok()?;
        (git(&["init", "-q"]) && git(&["add", "."])).then_some(dir)
    }

    #[test]
    fn a_prompt_leaves_a_checkpoint_named_by_its_first_line_and_forget_takes_only_that_threads() {
        let Some(tree) = repo() else { return };
        let data = tempfile::tempdir().unwrap();
        let git = GitService::new();
        let prompt = format!("\n  Fix the parser {}\nand the rest", "x".repeat(100));

        assert_eq!(
            before_prompt(&git, data.path(), tree.path(), "thr_1", &prompt),
            None
        );
        assert_eq!(
            before_prompt(&git, data.path(), tree.path(), "thr_2", "other"),
            None
        );
        let one = store_in(data.path(), "thr_1").unwrap();
        let listed = git.checkpoints(&one, LISTED).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(
            listed[0].label,
            format!("Before “Fix the parser {}…”", "x".repeat(65))
        );

        forget(data.path(), "thr_1");
        assert!(!one.exists());
        assert!(store_in(data.path(), "thr_2").unwrap().exists());
    }

    #[test]
    fn a_checkpoint_that_cannot_be_taken_is_a_sentence_and_no_store_leaves_its_root() {
        let Some(tree) = repo() else { return };
        let data = tempfile::tempdir().unwrap();
        let git = GitService::new();
        let not_a_repo = tempfile::tempdir().unwrap();

        let said = before_prompt(&git, data.path(), not_a_repo.path(), "thr_1", "go").unwrap();
        assert!(
            said.starts_with("No checkpoint was taken before this prompt: "),
            "{said}"
        );
        assert!(before_prompt(&git, data.path(), tree.path(), "../x", "go").is_some());
        assert_eq!(store_in(Path::new("relative"), "thr_1"), None);
    }

    fn wait_for(thread: &str, blocks: &[(&str, &str)]) {
        WAITING.lock().insert(
            thread.to_string(),
            blocks
                .iter()
                .map(|(id, command)| Waiting {
                    block_id: id.to_string(),
                    command: command.to_string(),
                    ran_by: None,
                    finished: restores(),
                })
                .collect(),
        );
    }

    #[test]
    fn commands_that_finish_together_share_a_checkpoint_and_one_a_restore_wrote_over_is_told_so() {
        let Some(tree) = repo() else { return };
        let data = tempfile::tempdir().unwrap();
        let git = GitService::new();
        // Ids of this test's own: what is waiting is the process's.
        wait_for(
            "thr_wait",
            &[("blk_1", "make a"), ("blk_2", "make b\n&& x")],
        );

        let said = take_waiting(&git, data.path(), tree.path(), "thr_wait");

        let store = store_in(data.path(), "thr_wait").unwrap();
        let listed = git.checkpoints(&store, LISTED).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].label, "After “make b”");
        let named: Vec<_> = said
            .iter()
            .map(|s| (s.block_id.as_str(), s.sha.as_deref(), s.refusal.as_deref()))
            .collect();
        let sha = Some(listed[0].sha.as_str());
        assert_eq!(named, [("blk_1", sha, None), ("blk_2", sha, None)]);

        // Ended before a restore wrote, whenever it was queued: not given the restored files.
        wait_for("thr_wait", &[("blk_3", "make c")]);
        restoring("thr_wait");
        std::fs::write(tree.path().join("a.txt"), "restored over\n").unwrap();
        let said = take_waiting(&git, data.path(), tree.path(), "thr_wait").remove(0);
        assert_eq!(said.sha, None);
        let why = said.refusal.unwrap();
        assert!(why.contains("put back to a checkpoint first"), "{why}");
        assert_eq!(git.checkpoints(&store, LISTED).unwrap().len(), 1);
        // One that ended after it, or beside a restore in another copy, has its own.
        wait_for("thr_wait", &[("blk_4", "make d")]);
        restoring("thr_elsewhere");
        let said = take_waiting(&git, data.path(), tree.path(), "thr_wait").remove(0);
        assert!(said.sha.is_some(), "{said:?}");
    }

    #[test]
    fn only_a_removal_deletes_a_store_and_nothing_makes_it_again() {
        let Some(tree) = repo() else { return };
        let data = tempfile::tempdir().unwrap();
        let git = GitService::new();
        before_prompt(&git, data.path(), tree.path(), "thr_away", "go");
        let store = store_in(data.path(), "thr_away").unwrap();
        // Moved by the person, or on a disk that is away.
        let moved = tree.path().join("moved");
        wait_for("thr_away", &[("blk_1", "ls")]);
        let said = take_waiting(&git, data.path(), &moved, "thr_away").remove(0);
        assert!(said.refusal.is_some());
        assert_eq!(git.checkpoints(&store, LISTED).unwrap().len(), 1);

        forget(data.path(), "thr_away");
        wait_for("thr_away", &[("blk_2", "ls")]);
        assert_eq!(take_waiting(&git, data.path(), tree.path(), "thr_away"), []);
        let said = before_prompt(&git, data.path(), tree.path(), "thr_away", "go").unwrap();
        assert!(said.contains("was removed"), "{said}");
        assert!(!store.exists());
        // Removed while one is being taken.
        let raced = store_in(data.path(), "thr_raced").unwrap();
        let taken = unless_retired(data.path(), "thr_raced", || {
            forget(data.path(), "thr_raced");
            git.checkpoint(&raced, tree.path(), "x", STORE_BYTES)
        });
        assert!(taken.is_none() && !raced.exists());
    }

    #[test]
    fn a_command_with_no_checkpoint_says_why_and_leaves_no_store() {
        let data = tempfile::tempdir().unwrap();
        let git = GitService::new();
        let not_a_repo = tempfile::tempdir().unwrap();
        wait_for("thr_none", &[("blk_1", "ls")]);
        let said = take_waiting(&git, data.path(), not_a_repo.path(), "thr_none").remove(0);
        assert_eq!(said.sha, None);
        let why = said.refusal.unwrap();
        assert!(
            why.starts_with("No checkpoint was taken after this command: "),
            "{why}"
        );
        assert!(!store_in(data.path(), "thr_none").unwrap().exists());
    }

    #[test]
    fn a_directory_is_in_a_copy_only_where_it_really_is() {
        let outside = tempfile::tempdir().unwrap();
        let copy = tempfile::tempdir().unwrap();
        let root = copy.path().canonicalize().unwrap();
        std::fs::create_dir(root.join("src")).unwrap();
        std::os::unix::fs::symlink(outside.path(), root.join("away")).unwrap();
        let copies = || {
            [(
                ThreadId::from_external("thr_1"),
                ThreadWorktree {
                    path: root.clone(),
                    cwd: root.clone(),
                    repo: root.clone(),
                    branch: "b".into(),
                },
            )]
        };
        assert!(copy_holding(copies(), &root.join("src")).is_some());
        assert!(copy_holding(copies(), &root.join("away")).is_none());
        assert!(copy_holding(copies(), &root.join("src/../..")).is_none());
        assert!(copy_holding(copies(), outside.path()).is_none());
    }

    #[test]
    fn a_threads_list_joins_its_commands_to_their_checkpoints_oldest_first() {
        let Some(tree) = repo() else { return };
        let data = tempfile::tempdir().unwrap();
        let git = GitService::new();
        let blocks = Store::open_in_memory().unwrap();
        let thread = ThreadId::from_external("thr_list");
        let ran = |command: &str, thread: &ThreadId| {
            let mut block = Block::new(
                tervin_core::PaneId::from_external("thread:thr_list".to_string()),
                tervin_core::SessionId::new(),
                command.to_string(),
                tree.path().display().to_string(),
                "local".to_string(),
            );
            block.thread_id = Some(thread.clone());
            block.ended_at = Some(tervin_core::now());
            blocks.upsert_block(&block).unwrap();
            block.id.to_string()
        };
        let take = |id: &str, command: &str| {
            wait_for("thr_list", &[(id, command)]);
            take_waiting(&git, data.path(), tree.path(), "thr_list")
                .remove(0)
                .sha
                .unwrap()
        };
        before_prompt(&git, data.path(), tree.path(), "thr_list", "go");
        let one = ran("ls", &thread);
        let first = take(&one, "ls");
        std::thread::sleep(std::time::Duration::from_millis(5));
        let two = ran("make", &thread);
        std::fs::write(tree.path().join("a.txt"), "made\n").unwrap();
        let second = take(&two, "make");
        // In the same copy, and not this Thread's; and one with no checkpoint.
        let other = ran("echo", &ThreadId::from_external("thr_other"));
        take(&other, "echo");
        // More of those than a page, all newer.
        for _ in 0..=PAGE {
            ran("never", &thread);
        }

        let list = of_thread(&git, &blocks, data.path(), &thread, None).unwrap();

        let rows: Vec<_> = list
            .rows
            .iter()
            .map(|r| (r.command.as_str(), r.sha.as_str(), r.unchanged))
            .collect();
        assert_eq!(
            rows,
            [
                ("ls", first.as_str(), true),
                ("make", second.as_str(), false)
            ]
        );
        assert_eq!(list.rows[0].changed, None);
        assert_eq!(
            list.rows[1].changed.as_deref(),
            Some("1 file changed, 1 insertion(+), 1 deletion(-)")
        );
        let none = ThreadId::from_external("thr_nothing");
        let list = of_thread(&git, &blocks, data.path(), &none, Some("/wt".into())).unwrap();
        assert_eq!((list.root.as_deref(), list.rows.len()), (Some("/wt"), 0));
    }
}
