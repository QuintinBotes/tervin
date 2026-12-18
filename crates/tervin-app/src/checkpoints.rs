//! A Thread's checkpoints (spec 017): one is taken of its worktree before each prompt reaches
//! its agent, so the person can put the files back as they were before any turn.
//!
//! The store is `<data_dir>/checkpoints/<thread>.git`, outside every project, and leaves
//! with the worktree: [`crate::work::remove_thread_worktree`] calls [`forget`] once git has
//! removed the checkout, and a kept checkout keeps its checkpoints. What a checkpoint holds
//! and what a restore may write are `git_service::checkpoint`'s.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock};

use git_service::GitService;
use parking_lot::Mutex;
use tokio::sync::{Mutex as Gate, OwnedMutexGuard};

/// How many a list shows, newest first.
pub const LISTED: usize = 50;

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
    let line = prompt.lines().find(|l| !l.trim().is_empty()).unwrap_or("");
    let mut label: String = line.trim().chars().take(80).collect();
    if label.len() < line.trim().len() {
        label.push('…');
    }
    let taken = match store_in(root, thread) {
        None => Err(format!("{thread} cannot name a checkpoint store.")),
        Some(store) => git
            .checkpoint(&store, worktree, &format!("Before “{label}”"))
            .map_err(|e| e.to_string()),
    };
    taken
        .err()
        .map(|e| format!("No checkpoint was taken before this prompt: {e}"))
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

/// Delete `thread`'s checkpoints, once its worktree is gone.
pub fn forget(root: &Path, thread: &str) {
    let Some(store) = store_in(root, thread) else {
        return;
    };
    // `remove_dir_all` removes a link as itself; the directory above it is checked by hand.
    if store
        .parent()
        .and_then(|p| std::fs::symlink_metadata(p).ok())
        .is_some_and(|m| m.is_dir())
    {
        if let Err(e) = std::fs::remove_dir_all(&store) {
            if e.kind() != std::io::ErrorKind::NotFound {
                tracing::warn!("checkpoints of {thread} were kept: {e}");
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
}
