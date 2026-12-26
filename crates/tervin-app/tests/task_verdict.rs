//! Verdicts against SQLite, real Git worktrees and a real ACP pipe.
#[path = "support/shown.rs"]
mod shown;
use shown::shown;

use agent_runtime::runtime::{AgentRuntime, LaunchConfig};
use parking_lot::RwLock;
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    process::Command,
    sync::Arc,
};
use tervin_app::{
    state::ThreadRuntime,
    work::{self, TaskDraft, VerdictHost},
};
use tervin_core::{ThreadId, Verdict};
use tervin_work::{GateAnswer, Store, Task, TaskStatus};

struct Fixture {
    dir: tempfile::TempDir,
    board: Arc<Store>,
    git: git_service::GitService,
    threads: RwLock<HashMap<ThreadId, ThreadRuntime>>,
    worktrees: RwLock<HashMap<ThreadId, tervin_app::state::ThreadWorktree>>,
    serial: tokio::sync::Mutex<()>,
    containers: tervin_app::containers::Reaper,
}

fn git(root: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .current_dir(root)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_SYSTEM", "/dev/null")
        .args(args)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8(out.stdout).unwrap().trim().into()
}

impl Fixture {
    fn new() -> Option<Self> {
        if !git_service::GitService::new().is_available() {
            return None;
        }
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("project");
        std::fs::create_dir(&root).unwrap();
        git(&root, &["init", "-b", "main"]);
        git(&root, &["config", "user.name", "Fixture"]);
        git(&root, &["config", "user.email", "fixture@localhost"]);
        git(&root, &["config", "commit.gpgsign", "false"]);
        std::fs::write(root.join("source"), "base\n").unwrap();
        git(&root, &["add", "source"]);
        git(&root, &["commit", "-m", "base"]);
        let board = Arc::new(Store::open(&dir.path().join("board.sqlite3")).unwrap());
        let containers = tervin_app::containers::Reaper::new(
            dir.path().join("records"),
            board.clone(),
            git_service::GitService::new(),
        );
        Some(Self {
            board,
            dir,
            git: git_service::GitService::new(),
            threads: RwLock::new(HashMap::new()),
            worktrees: RwLock::new(HashMap::new()),
            serial: tokio::sync::Mutex::new(()),
            containers,
        })
    }
    fn root(&self) -> PathBuf {
        self.dir.path().join("project").canonicalize().unwrap()
    }
    fn host(&self) -> VerdictHost<'_> {
        VerdictHost {
            board: self.board.clone(),
            git: self.git.clone(),
            root: self.root(),
            threads: &self.threads,
            worktrees: &self.worktrees,
            serial: &self.serial,
            containers: &self.containers,
            orbit: self.dir.path().join("orbit"),
        }
    }
    fn task(&self, launched: bool) -> Task {
        self.task_with_body(launched, "not a prompt")
    }
    fn task_with_body(&self, launched: bool, body: &str) -> Task {
        let mut task = work::create_task(
            &self.board,
            self.root().to_str().unwrap(),
            &TaskDraft {
                spec_id: None,
                title: "Review the change".into(),
                body: body.into(),
                role_id: None,
                execution_mode: None,
                isolation: None,
            },
        )
        .unwrap()
        .task;
        if launched {
            // Named by the Thread, as a launch names it.
            let thread = ThreadId::new();
            let path = self.dir.path().join(thread.as_str());
            let branch = format!("task/{}", task.key.to_lowercase());
            self.git
                .add_worktree_from(&self.root(), &path, &branch, "HEAD")
                .unwrap();
            std::fs::write(path.join("source"), "agent change\n").unwrap();
            git(&path, &["add", "source"]);
            git(&path, &["commit", "-m", "agent change"]);
            task.thread_id = Some(thread);
            task.branch = Some(branch);
            task.worktree = Some(path.canonicalize().unwrap().display().to_string());
            self.board.update_task(&task).unwrap();
            self.worktrees.write().insert(
                task.thread_id.clone().unwrap(),
                tervin_app::state::ThreadWorktree {
                    path: PathBuf::from(task.worktree.as_ref().unwrap()),
                    cwd: PathBuf::from(task.worktree.as_ref().unwrap()),
                    repo: self.root(),
                    branch: task.branch.clone().unwrap(),
                },
            );
        }
        work::move_task(
            &self.board,
            self.root().to_str().unwrap(),
            &task.id,
            TaskStatus::InProgress,
            None,
        )
        .unwrap();
        work::move_task(
            &self.board,
            self.root().to_str().unwrap(),
            &task.id,
            TaskStatus::InReview,
            None,
        )
        .unwrap()
        .task
    }
    async fn decide(
        &self,
        task: &Task,
        verdict: Verdict,
        note: Option<&str>,
    ) -> Result<Task, tervin_app::commands::CommandError> {
        let drawn = shown(&self.host(), &task.id);
        let drawn = drawn.as_ref();
        work::give_verdict_on(self.host(), &task.id, None, verdict, note, None, drawn).await
    }
}

#[tokio::test]
async fn send_back_with_a_stored_but_not_live_thread_returns_ready_with_the_note_attached() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    assert!(
        task.thread_id.is_some(),
        "fixture must distinguish a stored id from a live Thread"
    );
    let result = f
        .decide(&task, Verdict::SendBack, Some("Fix the edge case"))
        .await
        .unwrap();
    assert_eq!(result.status, TaskStatus::ReadyForAgent);
    assert!(Path::new(task.worktree.as_ref().unwrap()).exists());
    let records = f.board.verdicts(&task.id).unwrap();
    assert_eq!(records.len(), 1);
    assert_eq!(records[0].note.as_deref(), Some("Fix the edge case"));
    assert_eq!(records[0].actor, tervin_work::MoveActor::Person);
}

#[tokio::test]
async fn a_returned_task_can_be_launched_again_with_its_review_note_in_the_consent_preview() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    f.decide(&task, Verdict::SendBack, Some("Keep the error visible"))
        .await
        .unwrap();
    let preview = preview_for(&f, &task);
    assert!(
        preview.view.launch_unmet.is_none(),
        "returned Task still cannot launch: {:?}",
        preview.view.launch_unmet
    );
    assert!(
        preview.view.prompt.contains("Keep the error visible"),
        "the review note is absent from the next launch prompt"
    );
    assert!(
        !preview.view.prompt.contains("not a prompt"),
        "Task body leaked into the prompt"
    );
    let ledger = block_engine::Store::open_in_memory().unwrap();
    let started = work::attempt_launch(
        &f.board,
        &ledger,
        &f.git,
        &preview,
        &fixture_options(),
        &Default::default(),
        |config| {
            assert!(config
                .prompt
                .as_deref()
                .unwrap()
                .contains("Keep the error visible"));
            Ok(())
        },
    )
    .expect("Ready for agent must launch despite the retained first branch");
    assert_ne!(
        started.task.branch, task.branch,
        "the old branch must remain available"
    );
    assert!(
        Path::new(task.worktree.as_ref().unwrap()).exists(),
        "Send back lost the old worktree"
    );
}

#[tokio::test]
async fn reject_cancels_and_keeps_the_worktree_and_branch() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    let result = f
        .decide(&task, Verdict::Reject, Some("Different direction"))
        .await
        .unwrap();
    assert_eq!(result.status, TaskStatus::Cancelled);
    assert!(
        Path::new(task.worktree.as_ref().unwrap()).exists(),
        "Reject removed the checkout"
    );
    assert!(f
        .git
        .resolve_commit(&f.root(), task.branch.as_ref().unwrap())
        .is_ok());
    assert_eq!(
        f.board.verdicts(&task.id).unwrap()[0].verdict,
        Verdict::Reject
    );
}

#[tokio::test]
async fn stopping_a_rejected_tasks_thread_keeps_its_clean_worktree_until_archive() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    f.decide(&task, Verdict::Reject, Some("Keep for reference"))
        .await
        .unwrap();
    let path = PathBuf::from(task.worktree.as_ref().unwrap());
    let checkout = tervin_app::state::ThreadWorktree {
        path: path.clone(),
        cwd: path.clone(),
        repo: f.root(),
        branch: task.branch.clone().unwrap(),
    };
    let outcome = work::retire_unowned_worktree(&f.board, &f.git, &checkout, None).unwrap();
    assert!(matches!(
        outcome,
        tervin_app::commands::WorktreeOutcome::Kept { .. }
    ));
    assert!(
        path.exists(),
        "Stop Thread removed a rejected Task's checkout before archive"
    );
    work::archive_with_cleanup(f.host(), &task.id)
        .await
        .unwrap();
    assert!(!path.exists(), "archive kept a clean rejected checkout");
    assert!(f
        .board
        .task(&task.id)
        .unwrap()
        .unwrap()
        .archived_at
        .is_some());
    assert!(
        f.git
            .resolve_commit(&f.root(), task.branch.as_ref().unwrap())
            .is_ok(),
        "archive discarded rejected commits"
    );
}

#[tokio::test]
async fn approve_squashes_before_removing_the_worktree_and_its_nonancestor_branch() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    let tip = f
        .git
        .resolve_commit(&f.root(), task.branch.as_ref().unwrap())
        .unwrap();
    // Git itself checks ordering while the squash commit is being made. Final
    // absence alone cannot prove the checkout existed until the merge landed.
    hook(
        &f,
        "pre-commit",
        &format!(
            "test -d '{}' || {{ echo 'checkout removed before squash commit' >&2; exit 1; }}\ngit show-ref --verify 'refs/heads/{}'",
            task.worktree.as_ref().unwrap(),
            task.branch.as_ref().unwrap()
        ),
    );
    let result = f.decide(&task, Verdict::Approve, None).await.unwrap();
    assert_eq!(result.status, TaskStatus::Done);
    assert_eq!(
        std::fs::read_to_string(f.root().join("source")).unwrap(),
        "agent change\n"
    );
    assert_ne!(
        git(&f.root(), &["rev-parse", "HEAD"]),
        tip,
        "must be a squash, not fast-forward"
    );
    assert!(
        !Path::new(task.worktree.as_ref().unwrap()).exists(),
        "approved checkout remains"
    );
    assert!(
        f.git
            .resolve_commit(&f.root(), task.branch.as_ref().unwrap())
            .is_err(),
        "squashed branch remains"
    );
    assert!(
        !f.worktrees
            .read()
            .contains_key(task.thread_id.as_ref().unwrap()),
        "deleted checkout remains in the access registry"
    );
    assert!(
        f.decide(&task, Verdict::Approve, None).await.is_err(),
        "duplicate approval accepted"
    );
    assert_eq!(f.board.verdicts(&task.id).unwrap().len(), 1);
}

/// Record what GitHub would have said about `task`'s branch.
fn github_has(f: &Fixture, task: &Task, state: tervin_work::PullRequestState) {
    let seen = tervin_work::TaskPullRequest {
        number: 7,
        url: "https://github.com/owner/repo/pull/7".into(),
        state,
    };
    f.board.note_pull_request(&task.id, Some(&seen)).unwrap();
}

#[tokio::test]
async fn approving_a_task_with_an_open_pull_request_records_the_head_and_does_not_squash_locally() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    let branch = task.branch.clone().unwrap();
    let tip = f.git.resolve_commit(&f.root(), &branch).unwrap();
    github_has(&f, &task, tervin_work::PullRequestState::Open);
    git(
        &f.root(),
        &["update-ref", "refs/remotes/origin/main", "main"],
    );
    let main = git(&f.root(), &["rev-parse", "HEAD"]);

    let approve = |head: Option<String>| {
        let id = task.id.clone();
        let host = f.host();
        async move {
            let drawn = shown(&host, &id);
            let (head, drawn) = (head.as_deref(), drawn.as_ref());
            work::give_verdict_on(host, &id, None, Verdict::Approve, None, head, drawn).await
        }
    };
    assert!(approve(None).await.is_err(), "no commit was named");
    assert!(
        approve(Some(main.clone())).await.is_err(),
        "not the branch's commit"
    );
    assert!(f.board.verdicts(&task.id).unwrap().is_empty());

    let result = approve(Some(tip.clone())).await.unwrap();
    assert_eq!(result.status, TaskStatus::InReview);
    let records = f.board.verdicts(&task.id).unwrap();
    assert_eq!(records.len(), 1);
    assert_eq!(records[0].verdict, Verdict::Approve);
    assert_eq!(records[0].head.as_deref(), Some(tip.as_str()));
    assert_eq!(git(&f.root(), &["rev-parse", "HEAD"]), main);
    assert_eq!(f.git.resolve_commit(&f.root(), &branch).unwrap(), tip);
    assert!(Path::new(task.worktree.as_ref().unwrap()).exists());
}

#[tokio::test]
async fn approving_a_task_with_no_pull_request_squashes_as_before() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    github_has(&f, &task, tervin_work::PullRequestState::Closed);
    let refused = work::give_verdict_on(
        f.host(),
        &task.id,
        None,
        Verdict::Approve,
        None,
        Some("abc"),
        shown(&f.host(), &task.id).as_ref(),
    )
    .await;
    assert!(
        refused.is_err(),
        "a person who pressed Approve beside an open pull request must not get a squash"
    );
    let result = f.decide(&task, Verdict::Approve, None).await.unwrap();
    assert_eq!(result.status, TaskStatus::Done);
    assert_eq!(
        std::fs::read_to_string(f.root().join("source")).unwrap(),
        "agent change\n"
    );
    assert_eq!(f.board.verdicts(&task.id).unwrap()[0].head, None);
}

#[tokio::test]
async fn approving_a_task_github_already_merged_finishes_it_and_merges_nothing_here() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    github_has(&f, &task, tervin_work::PullRequestState::Merged);
    let result = f.decide(&task, Verdict::Approve, None).await.unwrap();
    assert_eq!(result.status, TaskStatus::Done);
    assert_eq!(
        std::fs::read_to_string(f.root().join("source")).unwrap(),
        "base\n"
    );
    assert!(Path::new(task.worktree.as_ref().unwrap()).exists());
}

#[tokio::test]
async fn blank_notes_are_refused_before_any_decision_or_cleanup() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    for verdict in [Verdict::SendBack, Verdict::Reject] {
        for note in [None, Some(" \n\t")] {
            let error = f.decide(&task, verdict, note).await.unwrap_err();
            assert!(error.message.contains("note"), "{}", error.message);
        }
    }
    assert_eq!(
        f.board.task(&task.id).unwrap().unwrap().status,
        TaskStatus::InReview
    );
    assert!(f.board.verdicts(&task.id).unwrap().is_empty());
    assert!(Path::new(task.worktree.as_ref().unwrap()).exists());
}

#[tokio::test]
async fn an_unlaunched_task_can_receive_each_verdict_without_claiming_a_merge() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let before = git(&f.root(), &["rev-parse", "HEAD"]);
    for (verdict, status) in [
        (Verdict::Approve, TaskStatus::Done),
        (Verdict::SendBack, TaskStatus::ReadyForAgent),
        (Verdict::Reject, TaskStatus::Cancelled),
    ] {
        let task = f.task(false);
        let rows =
            work::list_review_gates(&f.board, &f.git, &f.root(), &Default::default()).unwrap();
        let row = rows.iter().find(|row| row.task.id == task.id).unwrap();
        assert!(!row.thread_live);
        assert!(row.task.worktree.is_none());
        assert_eq!(
            f.decide(&task, verdict, Some("Reviewed"))
                .await
                .unwrap()
                .status,
            status
        );
    }
    assert_eq!(
        git(&f.root(), &["rev-parse", "HEAD"]),
        before,
        "unlaunched approval wrote a commit"
    );
}

#[tokio::test]
async fn dirty_checkout_is_kept_after_a_recorded_merge_and_never_force_removed() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    let sentinel = Path::new(task.worktree.as_ref().unwrap()).join("unfinished");
    std::fs::write(&sentinel, "agent's uncommitted work").unwrap();
    let error = f.decide(&task, Verdict::Approve, None).await.unwrap_err();
    assert!(error.message.contains("merge landed"), "{}", error.message);
    assert_eq!(
        std::fs::read_to_string(sentinel).unwrap(),
        "agent's uncommitted work"
    );
    assert_eq!(
        f.board.task(&task.id).unwrap().unwrap().status,
        TaskStatus::Done
    );
    assert!(f
        .git
        .resolve_commit(&f.root(), task.branch.as_ref().unwrap())
        .is_ok());
    assert_eq!(f.board.verdicts(&task.id).unwrap().len(), 1);
    assert!(
        f.worktrees
            .read()
            .contains_key(task.thread_id.as_ref().unwrap()),
        "kept checkout lost its registry entry"
    );
}

#[tokio::test]
async fn a_dirty_destination_cannot_bundle_unreviewed_staged_work_into_the_squash() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    std::fs::write(f.root().join("unrelated"), "mine").unwrap();
    git(&f.root(), &["add", "unrelated"]);
    let before = git(&f.root(), &["rev-parse", "HEAD"]);
    assert!(f.decide(&task, Verdict::Approve, None).await.is_err());
    assert_eq!(git(&f.root(), &["rev-parse", "HEAD"]), before);
    assert!(f.board.verdicts(&task.id).unwrap().is_empty());
    assert_eq!(
        f.board.task(&task.id).unwrap().unwrap().status,
        TaskStatus::InReview
    );
}

#[tokio::test]
async fn gate_answers_are_project_scoped_and_approved_is_not_approve() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(false);
    let gate = f
        .board
        .open_gates()
        .unwrap()
        .into_iter()
        .find(|g| g.task_id.as_ref() == Some(&task.id))
        .unwrap();
    let error = work::answer_review_gate(f.host(), &gate.id, GateAnswer::Approved, None)
        .await
        .unwrap_err();
    assert!(error.message.contains("Pr"), "{}", error.message);
    let mut other = f.host();
    other.root = f.dir.path().to_path_buf();
    assert!(
        work::answer_review_gate(other, &gate.id, GateAnswer::Reject, Some("no"))
            .await
            .is_err()
    );
    assert!(f.board.gate(&gate.id).unwrap().unwrap().is_open());
}

#[tokio::test]
async fn an_old_gate_answer_cannot_answer_the_next_review_cycle() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(false);
    let gate = f.board.open_gates().unwrap().pop().unwrap();
    work::answer_review_gate(f.host(), &gate.id, GateAnswer::SendBack, Some("revise"))
        .await
        .unwrap();
    work::move_task(
        &f.board,
        f.root().to_str().unwrap(),
        &task.id,
        TaskStatus::InProgress,
        None,
    )
    .unwrap();
    work::move_task(
        &f.board,
        f.root().to_str().unwrap(),
        &task.id,
        TaskStatus::InReview,
        None,
    )
    .unwrap();
    assert!(
        work::answer_review_gate(f.host(), &gate.id, GateAnswer::Reject, Some("stale"))
            .await
            .is_err()
    );
    let next = f.board.open_gates().unwrap();
    assert_eq!(next.len(), 1);
    assert_ne!(next[0].id, gate.id);
}

#[tokio::test]
async fn a_pending_verdict_cannot_be_hidden_by_archiving_its_task() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(false);
    let error = work::archive_with_cleanup(f.host(), &task.id)
        .await
        .unwrap_err();
    assert!(error.message.contains("verdict"), "{}", error.message);
    assert!(f
        .board
        .task(&task.id)
        .unwrap()
        .unwrap()
        .archived_at
        .is_none());
    assert_eq!(f.board.open_gates().unwrap().len(), 1);
}

#[tokio::test]
async fn a_live_thread_receives_only_the_return_note_and_stop_observes_its_exit() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    let Some((_session, received)) = live_agent(&f, &task).await else {
        return;
    };
    let id = task.thread_id.clone().unwrap();
    let result = f
        .decide(&task, Verdict::SendBack, Some("Fix precisely this"))
        .await
        .unwrap();
    assert_eq!(result.status, TaskStatus::InProgress);
    // ACP accepts a prompt before the agent receives its pipe frame. Wait on the
    // agent's evidence, bounded generously for an interpreter on a loaded machine.
    let message = tokio::time::timeout(std::time::Duration::from_secs(10), async {
        loop {
            if let Ok(bytes) = std::fs::read(&received) {
                if let Ok(value) = serde_json::from_slice::<serde_json::Value>(&bytes) {
                    break value;
                }
            }
            tokio::task::yield_now().await;
        }
    })
    .await
    .expect("agent did not receive the note");
    assert_eq!(
        message["prompt"],
        serde_json::json!([{"type":"text","text":"Fix precisely this"}])
    );
    assert_eq!(
        f.board.verdicts(&task.id).unwrap()[0].note.as_deref(),
        Some("Fix precisely this")
    );
    work::stop_before_retirement(f.host(), &id).await.unwrap();
    let pid = message["pid"].as_str().unwrap();
    let remains = Command::new("/bin/kill")
        .args(["-0", pid])
        .output()
        .unwrap()
        .status
        .success();
    if remains {
        let _ = Command::new("/bin/kill").args(["-KILL", pid]).output();
    }
    assert!(!remains, "Stop Thread removed the live registration before its process stopped, so Approve could bypass the termination barrier");
    assert!(!f.threads.read().contains_key(&id));
}

/// A Thread that belongs to no Task lets its checkout go as soon as it is stopped, so its agent
/// must have exited by then, as a Task's must.
#[tokio::test]
async fn stopping_a_thread_with_no_task_waits_for_its_agent_before_its_worktree_goes() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let id = ThreadId::new();
    let path = f.dir.path().join(id.as_str());
    f.git
        .add_worktree_from(&f.root(), &path, "tervin/loose", "HEAD")
        .unwrap();
    let path = path.canonicalize().unwrap();
    let checkout = tervin_app::state::ThreadWorktree {
        path: path.clone(),
        cwd: path.clone(),
        repo: f.root(),
        branch: "tervin/loose".into(),
    };
    f.worktrees.write().insert(id.clone(), checkout.clone());
    // Only names the Thread and where it runs, for the fixture; the board never sees it.
    let mut loose = f.task(false);
    loose.thread_id = Some(id.clone());
    loose.worktree = Some(path.display().to_string());
    let Some((_session, received)) = live_agent(&f, &loose).await else {
        return;
    };
    let pid = wait_file(Path::new(&format!("{}.pid", received.display()))).await;

    work::stop_before_retirement(f.host(), &id).await.unwrap();

    let remains = Command::new("/bin/kill")
        .args(["-0", &pid])
        .output()
        .unwrap()
        .status
        .success();
    if remains {
        let _ = Command::new("/bin/kill").args(["-KILL", &pid]).output();
    }
    assert!(
        !remains,
        "the agent could still write to a worktree about to be removed"
    );
    assert!(!f.threads.read().contains_key(&id));
    let outcome = work::retire_unowned_worktree(&f.board, &f.git, &checkout, Some(&id)).unwrap();
    assert!(
        matches!(
            outcome,
            tervin_app::commands::WorktreeOutcome::Removed { .. }
        ),
        "{outcome:?}"
    );
}

fn hook(f: &Fixture, name: &str, body: &str) {
    use std::os::unix::fs::PermissionsExt;
    let path = f.root().join(".git/hooks").join(name);
    std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
}

#[tokio::test]
async fn a_failed_squash_commit_leaves_the_verdict_unanswered_and_the_checkout_present() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    hook(&f, "pre-commit", "exit 1");
    let before = git(&f.root(), &["rev-parse", "HEAD"]);
    let error = f.decide(&task, Verdict::Approve, None).await.unwrap_err();
    assert!(
        error.message.contains("squash did not complete"),
        "{}",
        error.message
    );
    assert_eq!(git(&f.root(), &["rev-parse", "HEAD"]), before);
    assert!(
        f.board.verdicts(&task.id).unwrap().is_empty(),
        "failed merge recorded an approval"
    );
    assert!(f
        .board
        .open_gates()
        .unwrap()
        .iter()
        .any(|g| g.task_id.as_ref() == Some(&task.id)));
    assert_eq!(
        f.board.task(&task.id).unwrap().unwrap().status,
        TaskStatus::InReview
    );
    assert!(Path::new(task.worktree.as_ref().unwrap()).exists());
}

/// The gap the queue has too (#825), where the commit is made on the target itself.
#[tokio::test]
async fn a_hook_that_changes_the_files_of_an_approval_puts_the_target_back() {
    let writes = "echo hooked > hooked && git add hooked";
    let once = "[ -n \"$IN\" ] && exit; export IN=1";
    let amend = "git commit -q --amend --no-edit";
    // The last two can never pass: each does it again at every commit.
    for (name, body, settles) in [
        ("pre-commit", writes.to_string(), true),
        ("post-merge", writes.to_string(), true),
        ("post-commit", format!("{once}\n{writes} && {amend}"), true),
        // The commit it is in fails, and the hook's own has been made.
        ("pre-commit", format!("{once}\n{writes} && {amend}"), false),
        // Nothing of it is in the last commit, and it would be on the target for good.
        (
            "post-commit",
            format!(
                "{once}\n{writes} && git commit -qm in && git rm -q hooked && git commit -qm out"
            ),
            false,
        ),
    ] {
        let Some(f) = Fixture::new() else {
            return;
        };
        let task = f.task(true);
        let before = git(&f.root(), &["rev-parse", "HEAD"]);
        hook(&f, name, &body);
        let error = f.decide(&task, Verdict::Approve, None).await.unwrap_err();
        for words in [
            "commit hook changed hooked",
            "Nothing was merged",
            "approve it again",
        ] {
            assert!(error.message.contains(words), "{}", error.message);
        }
        for untrue in ["kept for repair", "reconcile"] {
            assert!(!error.message.contains(untrue), "{}", error.message);
        }
        assert_eq!(git(&f.root(), &["rev-parse", "HEAD"]), before);
        assert_eq!(git(&f.root(), &["status", "--porcelain"]), "");
        assert!(f.board.verdicts(&task.id).unwrap().is_empty());

        if !settles {
            continue;
        }
        let worktree = PathBuf::from(task.worktree.as_ref().unwrap());
        std::fs::write(worktree.join("hooked"), "hooked\n").unwrap();
        git(&worktree, &["add", "hooked"]);
        git(&worktree, &["commit", "-m", "What the hook wants"]);
        let done = f.decide(&task, Verdict::Approve, None).await.unwrap();
        assert_eq!(done.status, TaskStatus::Done, "{name}");
        assert!(f.root().join("hooked").exists());
    }
}

#[tokio::test]
async fn a_branch_advanced_during_the_squash_keeps_its_new_tip_and_checkout() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    // A post-commit hook is an external writer under the real merge, not a fake
    // Git result. Pointing the task branch at the new squash changes its identity.
    hook(
        &f,
        "post-commit",
        &format!(
            "git update-ref 'refs/heads/{}' HEAD",
            task.branch.as_ref().unwrap()
        ),
    );
    let error = f.decide(&task, Verdict::Approve, None).await.unwrap_err();
    assert!(
        error.message.contains("advanced after the squash"),
        "{}",
        error.message
    );
    assert_eq!(
        f.board.task(&task.id).unwrap().unwrap().status,
        TaskStatus::Done
    );
    assert!(
        Path::new(task.worktree.as_ref().unwrap()).exists(),
        "a changed branch lost its checkout"
    );
    assert_eq!(
        git(&f.root(), &["rev-parse", task.branch.as_ref().unwrap()]),
        git(&f.root(), &["rev-parse", "HEAD"])
    );
}

async fn live_agent(
    f: &Fixture,
    task: &Task,
) -> Option<(Arc<dyn agent_runtime::runtime::AgentSession>, PathBuf)> {
    let python = fixture_python()?;
    let script = f.dir.path().join("agent.py");
    let received = f.dir.path().join("received.json");
    std::fs::write(
        &script,
        r#"import sys,json,os,time
open(sys.argv[1]+'.pid','w').write(str(os.getpid()))
for line in sys.stdin:
 r=json.loads(line)
 method=r.get('method')
 if method=='initialize': result={'protocolVersion':1,'agentCapabilities':{}}
 elif method=='session/new': result={'sessionId':'fixture'}
 elif method=='session/prompt':
  params=r['params']; params['pid']=str(os.getpid())
  open(sys.argv[1],'w').write(json.dumps(params))
  result={'stopReason':'end_turn'}
 else: result={}
 if 'id' in r: print(json.dumps({'jsonrpc':'2.0','id':r['id'],'result':result}),flush=True)
 if method=='session/prompt' and r['params']['prompt'][0].get('text')=='Close output fixture':
  os.close(sys.stdout.fileno())
  while True: time.sleep(1)
while True: time.sleep(1)
"#,
    )
    .unwrap();
    let runtime = agent_runtime::acp::AcpRuntime::custom(
        "fixture",
        "Fixture",
        python.display().to_string(),
        vec![script.display().to_string(), received.display().to_string()],
    );
    let id = task.thread_id.clone().unwrap();
    let launched = runtime
        .launch(LaunchConfig::new(
            id.clone(),
            task.worktree.clone().unwrap(),
        ))
        .await
        .unwrap();
    let session: Arc<dyn agent_runtime::runtime::AgentSession> = launched.session.into();
    f.threads.write().insert(
        id.clone(),
        ThreadRuntime {
            session: session.clone(),
            profile_id: "fixture".into(),
            runtime_id: "fixture".into(),
            identity: tervin_core::AgentIdentity::new(
                "fixture",
                "Fixture",
                tervin_core::Tier::Structured,
            ),
            placement: tervin_app::commands::ThreadPlacement::Shared {
                path: PathBuf::from(task.worktree.as_ref().unwrap()),
                reason: "fixture".into(),
            },
            task_hold: None,
        },
    );
    Some((session, received))
}

#[tokio::test]
async fn live_approval_and_rejection_wait_for_the_process_before_finishing() {
    for verdict in [Verdict::Approve, Verdict::Reject] {
        let Some(f) = Fixture::new() else {
            return;
        };
        let task = f.task(true);
        let Some((_session, received)) = live_agent(&f, &task).await else {
            return;
        };
        let pid = std::fs::read_to_string(format!("{}.pid", received.display())).unwrap();
        if verdict == Verdict::Approve {
            hook(
                &f,
                "pre-commit",
                &format!("! /bin/kill -0 {pid} 2>/dev/null"),
            );
        }
        let result = f.decide(&task, verdict, Some("Reviewed")).await.unwrap();
        let remains = Command::new("/bin/kill")
            .args(["-0", &pid])
            .output()
            .unwrap()
            .status
            .success();
        if remains {
            let _ = Command::new("/bin/kill").args(["-KILL", &pid]).output();
        }
        assert!(
            !remains,
            "{verdict:?} returned while its agent could still write"
        );
        assert!(!f
            .threads
            .read()
            .contains_key(task.thread_id.as_ref().unwrap()));
        assert_eq!(
            result.status,
            if verdict == Verdict::Approve {
                TaskStatus::Done
            } else {
                TaskStatus::Cancelled
            }
        );
        assert_eq!(
            Path::new(task.worktree.as_ref().unwrap()).exists(),
            verdict == Verdict::Reject
        );
    }
}

#[tokio::test]
async fn a_rejected_partial_launch_keeps_the_checkout_its_thread_still_owns() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(false);
    f.decide(&task, Verdict::SendBack, Some("Launch this attempt"))
        .await
        .unwrap();
    let preview = preview_for(&f, &task);
    let ledger = block_engine::Store::open_in_memory().unwrap();
    // Completion sees the real gate created while the runtime is starting. The
    // started process survives that refusal, and registration still gets its
    // checkout although the Task only carries the earlier Thread claim.
    let attempt = work::attempt_launch(
        &f.board,
        &ledger,
        &f.git,
        &preview,
        &fixture_options(),
        &Default::default(),
        |_| {
            work::move_task(
                &f.board,
                f.root().to_str().unwrap(),
                &task.id,
                TaskStatus::InProgress,
                None,
            )?;
            work::move_task(
                &f.board,
                f.root().to_str().unwrap(),
                &task.id,
                TaskStatus::InReview,
                None,
            )?;
            Ok(())
        },
    )
    .unwrap();
    assert!(attempt.problem.is_some());
    let task = attempt.task;
    let checkout = attempt.worktree;
    assert!(task.worktree.is_none() && task.branch.is_none() && task.thread_id.is_some());
    f.decide(&task, Verdict::Reject, Some("Keep this attempt"))
        .await
        .unwrap();
    let outcome =
        work::retire_unowned_worktree(&f.board, &f.git, &checkout, task.thread_id.as_ref())
            .unwrap();
    assert!(
        matches!(outcome, tervin_app::commands::WorktreeOutcome::Kept { .. }),
        "Stop Thread retired a rejected partial launch before archive: {outcome:?}"
    );
    assert!(checkout.path.exists());
    assert!(f.git.resolve_commit(&f.root(), &checkout.branch).is_ok());
}

/// What the fixture runtime offers, at preview and again at submit.
fn fixture_options() -> agent_runtime::runtime::LaunchOptions {
    agent_runtime::runtime::LaunchOptions {
        observed_termination: tervin_core::CapabilityLevel::Supported,
        models: vec![agent_runtime::runtime::LaunchChoice::new(
            "fixture", "Fixture",
        )],
        ..Default::default()
    }
}

fn preview_for(f: &Fixture, task: &Task) -> work::PreparedLaunch {
    let profile: agent_runtime::profile::AgentProfile = serde_json::from_value(serde_json::json!({
        "id":"fixture", "name":"Fixture", "runtime_id":"fixture", "binary":"/bin/sh", "model":"fixture"
    })).unwrap();
    let options = HashMap::from([("fixture".into(), fixture_options())]);
    work::preview_launch(
        &f.board,
        &f.git,
        &f.root(),
        &f.dir.path().join("trees"),
        &[profile],
        &options,
        &work::LaunchDraft {
            task_id: task.id.to_string(),
            profile_id: Some("fixture".into()),
            ..Default::default()
        },
        &Default::default(),
    )
    .unwrap()
}

#[tokio::test]
async fn a_registered_acp_session_that_ended_returns_ready_and_releases_its_claim() {
    let Some(f) = Fixture::new() else { return };
    let task = f.task(true);
    let Some((session, _)) = live_agent(&f, &task).await else {
        return;
    };
    session.shutdown_and_wait().await.unwrap();
    assert!(!session.is_running());
    assert!(f
        .threads
        .read()
        .contains_key(task.thread_id.as_ref().unwrap()));
    assert!(!work::live_review_threads(&f.threads).contains(task.thread_id.as_ref().unwrap()));
    let result = f
        .decide(&task, Verdict::SendBack, Some("Revise the boundary"))
        .await
        .unwrap();
    assert_eq!(
        result.status,
        TaskStatus::ReadyForAgent,
        "registry membership claimed an ended session was alive"
    );
    assert!(
        result.thread_id.is_none(),
        "ended session kept its launch claim"
    );
    let records = f.board.verdicts(&task.id).unwrap();
    assert_eq!(records.len(), 1);
    assert_eq!(records[0].note.as_deref(), Some("Revise the boundary"));
    assert!(preview_for(&f, &task).view.launch_unmet.is_none());
}

/// The host still drives a real ACP pipe. This wrapper places its real process
/// exit exactly between the host's liveness observation and the adapter's write, or, in the
/// checkout named last, a commit in the time its agent is given to stop.
struct EndDuringDelivery(
    Arc<dyn agent_runtime::runtime::AgentSession>,
    bool,
    Option<PathBuf>,
);

#[async_trait::async_trait]
impl agent_runtime::runtime::AgentSession for EndDuringDelivery {
    async fn send_input(
        &self,
        content: String,
        attachments: Vec<agent_runtime::runtime::Attachment>,
    ) -> agent_runtime::runtime::Result<agent_runtime::runtime::Sent> {
        if self.1 {
            let sent = self.0.send_input(content, attachments).await?;
            self.0.shutdown_and_wait().await?;
            Ok(sent)
        } else {
            self.0.shutdown_and_wait().await?;
            self.0.send_input(content, attachments).await
        }
    }
    async fn interrupt(&self) -> agent_runtime::runtime::Result<()> {
        self.0.interrupt().await
    }
    async fn set_permission_mode(&self, mode: &str) -> agent_runtime::runtime::Result<()> {
        self.0.set_permission_mode(mode).await
    }
    fn session_metadata(&self) -> agent_runtime::runtime::SessionMetadata {
        self.0.session_metadata()
    }
    fn permissions(&self) -> agent_runtime::runtime::PermissionState {
        self.0.permissions()
    }
    fn diagnostics(&self) -> Vec<agent_runtime::runtime::RuntimeDiagnostic> {
        self.0.diagnostics()
    }
    fn capabilities(&self) -> tervin_core::Capabilities {
        self.0.capabilities()
    }
    fn is_running(&self) -> bool {
        self.0.is_running()
    }
    fn accepts_input(&self) -> bool {
        self.0.accepts_input()
    }
    async fn shutdown(&self) -> agent_runtime::runtime::Result<()> {
        self.0.shutdown().await
    }
    async fn shutdown_and_wait(&self) -> agent_runtime::runtime::Result<()> {
        if let Some(checkout) = &self.2 {
            std::fs::write(checkout.join("last"), "written while stopping\n").unwrap();
            git(checkout, &["add", "last"]);
            git(checkout, &["commit", "-m", "while stopping"]);
        }
        self.0.shutdown_and_wait().await
    }
}

async fn assert_ending_during_delivery(after_success: bool) {
    let Some(f) = Fixture::new() else { return };
    let task = f.task(true);
    let Some((session, _)) = live_agent(&f, &task).await else {
        return;
    };
    assert!(session.is_running());
    f.threads
        .write()
        .get_mut(task.thread_id.as_ref().unwrap())
        .unwrap()
        .session = Arc::new(EndDuringDelivery(session, after_success, None));
    let result = f
        .decide(&task, Verdict::SendBack, Some("Retry this exact note"))
        .await;
    let stored = f.board.task(&task.id).unwrap().unwrap();
    assert_eq!(
        stored.status,
        TaskStatus::ReadyForAgent,
        "delivery lost its process but left the Task in progress: {result:?}"
    );
    assert!(
        stored.thread_id.is_none(),
        "failed delivery retained the old launch claim"
    );
    let records = f.board.verdicts(&task.id).unwrap();
    assert_eq!(
        records.len(),
        1,
        "delivery recovery recorded another verdict"
    );
    assert_eq!(records[0].note.as_deref(), Some("Retry this exact note"));
    assert!(preview_for(&f, &task)
        .view
        .prompt
        .contains("Retry this exact note"));
    assert!(Path::new(task.worktree.as_ref().unwrap()).exists());
}

fn lifecycle_runtime(kind: &str, binary: &Path) -> Arc<dyn AgentRuntime> {
    match kind {
        "acp" => Arc::new(agent_runtime::acp::AcpRuntime::custom(
            "acp",
            "ACP",
            binary.display().to_string(),
            vec![],
        )),
        "claude" => Arc::new(agent_runtime::claude::ClaudeCodeRuntime::new()),
        "codex" => Arc::new(agent_runtime::codex::CodexRuntime::new()),
        _ => unreachable!(),
    }
}

fn fixture_python() -> Option<PathBuf> {
    static PYTHON: std::sync::OnceLock<Option<PathBuf>> = std::sync::OnceLock::new();
    PYTHON
        .get_or_init(|| {
            let located = tervin_core::binaries::locate("python3")
                .path()
                .map(Path::to_path_buf)?;
            // A PATH entry may be a pyenv shell shim, which cannot itself serve as a
            // shebang interpreter. Ask that executable which interpreter it selected.
            let output = Command::new(located)
                .args(["-c", "import sys; print(sys.executable)"])
                .output()
                .unwrap();
            assert!(
                output.status.success(),
                "{}",
                String::from_utf8_lossy(&output.stderr)
            );
            Some(PathBuf::from(
                String::from_utf8(output.stdout).unwrap().trim(),
            ))
        })
        .clone()
}

fn lifecycle_program(f: &Fixture, kind: &str) -> Option<(PathBuf, PathBuf)> {
    use std::os::unix::fs::PermissionsExt;
    let python = fixture_python()?;
    let binary = f.dir.path().join("lifecycle-agent");
    let pid = f.dir.path().join("lifecycle.pid");
    let body = match kind {
        "acp" => {
            r#"
for line in sys.stdin:
 r=json.loads(line)
 method=r.get('method')
 if method=='initialize': result={'protocolVersion':1,'agentCapabilities':{}}
 elif method=='session/new': result={'sessionId':'fixture'}
 elif method=='session/prompt': result={'stopReason':'end_turn'}
 else: result={}
 if 'id' in r: print(json.dumps({'jsonrpc':'2.0','id':r['id'],'result':result}),flush=True)
while True: time.sleep(1)
"#
        }
        "claude" => {
            r#"
print(json.dumps({'type':'system','subtype':'init','session_id':'fixture','cwd':os.getcwd(),'tools':[]}),flush=True)
for line in sys.stdin:
 r=json.loads(line)
 if r.get('type')=='control_request': print(json.dumps({'type':'control_response','response':{'subtype':'success','request_id':r['request_id'],'response':{}}}),flush=True)
while True: time.sleep(1)
"#
        }
        "codex" => {
            r#"
print(json.dumps({'type':'thread.started','thread_id':'fixture'}),flush=True)
while True: time.sleep(1)
"#
        }
        _ => unreachable!(),
    };
    std::fs::write(&binary, format!("#!{}\nimport os,sys,json,time\nopen(os.environ['FIXTURE_PID'],'w').write(str(os.getpid()))\n{body}", python.display())).unwrap();
    std::fs::set_permissions(&binary, std::fs::Permissions::from_mode(0o755)).unwrap();
    Some((binary, pid))
}

async fn wait_file(path: &Path) -> String {
    // The real child provides the synchronization evidence; the bound only fails a
    // broken fixture instead of leaving the suite waiting for a file indefinitely.
    tokio::time::timeout(std::time::Duration::from_secs(10), async {
        loop {
            if let Ok(text) = std::fs::read_to_string(path) {
                if !text.is_empty() {
                    break text;
                }
            }
            tokio::task::yield_now().await;
        }
    })
    .await
    .expect("the real child did not publish its evidence")
}

fn assert_admitted_lifecycle(kind: &str) {
    let executor = tokio::runtime::Runtime::new().unwrap();
    for verdict in [None, Some(Verdict::Approve), Some(Verdict::Reject)] {
        let Some(f) = Fixture::new() else { return };
        let Some((binary, pid_path)) = lifecycle_program(&f, kind) else {
            return;
        };
        let runtime = lifecycle_runtime(kind, &binary);
        let task = f.task(false);
        executor
            .block_on(f.decide(&task, Verdict::SendBack, Some("Begin work")))
            .unwrap();
        let profile: agent_runtime::profile::AgentProfile = serde_json::from_value(serde_json::json!({
                "id":"fixture", "name":"Fixture", "runtime_id":runtime.runtime_id(), "binary":binary,
                "model":"fixture-model", "env":{"FIXTURE_PID":pid_path}
            })).unwrap();
        let options = HashMap::from([(runtime.runtime_id().to_string(), runtime.launch_options())]);
        let preview = work::preview_launch(
            &f.board,
            &f.git,
            &f.root(),
            &f.dir.path().join("trees"),
            &[profile],
            &options,
            &work::LaunchDraft {
                task_id: task.id.to_string(),
                profile_id: Some("fixture".into()),
                ..Default::default()
            },
            &Default::default(),
        )
        .unwrap();
        assert!(
            preview.view.launch_unmet.is_none(),
            "{kind} was not admitted: {:?}",
            preview.view.launch_unmet
        );
        let ledger = block_engine::Store::open_in_memory().unwrap();
        let attempt = work::attempt_launch(
            &f.board,
            &ledger,
            &f.git,
            &preview,
            &options[runtime.runtime_id()],
            &Default::default(),
            |config| {
                executor.block_on(runtime.launch(config)).map_err(|e| {
                    tervin_app::commands::CommandError {
                        code: "launch".into(),
                        message: e.to_string(),
                    }
                })
            },
        )
        .unwrap_or_else(|error| panic!("{kind} {verdict:?} launch failed: {error:?}"));
        let mut task = attempt.task;
        let session: Arc<dyn agent_runtime::runtime::AgentSession> =
            attempt.launched.session.into();
        // Retain the event receiver while the adapter runs, as the real host does.
        let _events = attempt.launched.events;
        let id = task.thread_id.clone().unwrap();
        f.threads.write().insert(
            id.clone(),
            ThreadRuntime {
                session,
                profile_id: "fixture".into(),
                runtime_id: runtime.runtime_id().into(),
                identity: tervin_core::AgentIdentity::new(
                    "fixture",
                    "Fixture",
                    tervin_core::Tier::Structured,
                ),
                placement: tervin_app::commands::ThreadPlacement::Shared {
                    path: attempt.worktree.cwd.clone(),
                    reason: "fixture".into(),
                },
                task_hold: None,
            },
        );
        f.worktrees
            .write()
            .insert(id.clone(), attempt.worktree.clone());
        let pid = executor.block_on(wait_file(&pid_path));
        if let Some(verdict) = verdict {
            std::fs::write(
                attempt.worktree.path.join("source"),
                "approved fixture change\n",
            )
            .unwrap();
            git(&attempt.worktree.path, &["add", "source"]);
            git(&attempt.worktree.path, &["commit", "-m", "agent change"]);
            task = work::move_task(
                &f.board,
                f.root().to_str().unwrap(),
                &task.id,
                TaskStatus::InReview,
                None,
            )
            .unwrap()
            .task;
            if verdict == Verdict::Approve {
                hook(
                    &f,
                    "pre-commit",
                    &format!("! /bin/kill -0 {pid} 2>/dev/null"),
                );
            }
            let result = executor
                .block_on(f.decide(&task, verdict, Some("Reviewed fixture")))
                .unwrap();
            assert_eq!(
                result.status,
                if verdict == Verdict::Approve {
                    TaskStatus::Done
                } else {
                    TaskStatus::Cancelled
                }
            );
            assert_eq!(attempt.worktree.path.exists(), verdict == Verdict::Reject);
        } else {
            executor
                .block_on(work::stop_before_retirement(f.host(), &id))
                .unwrap();
        }
        let remains = Command::new("/bin/kill")
            .args(["-0", &pid])
            .output()
            .unwrap()
            .status
            .success();
        if remains {
            let _ = Command::new("/bin/kill").args(["-KILL", &pid]).output();
        }
        assert!(
            !remains,
            "{kind} {verdict:?} returned before its process stopped"
        );
        assert!(!f.threads.read().contains_key(&id));
    }
}

#[test]
fn admitted_acp_launch_stop_approve_and_reject_observe_process_termination() {
    assert_admitted_lifecycle("acp");
}

#[test]
fn admitted_claude_launch_stop_approve_and_reject_observe_process_termination() {
    assert_admitted_lifecycle("claude");
}

#[test]
fn admitted_codex_launch_stop_approve_and_reject_observe_process_termination() {
    assert_admitted_lifecycle("codex");
}

#[tokio::test]
async fn a_resumable_codex_thread_between_turns_receives_the_return_note() {
    use std::os::unix::fs::PermissionsExt;
    let Some(f) = Fixture::new() else { return };
    let Some(python) = fixture_python() else {
        return;
    };
    let binary = f.dir.path().join("codex-turn");
    let received = f.dir.path().join("codex-prompt.json");
    std::fs::write(&binary, format!("#!{}\nimport os,sys,json\nopen(os.environ['FIXTURE_PROMPT'],'w').write(json.dumps(sys.argv))\nprint(json.dumps({{'type':'thread.started','thread_id':'fixture'}}),flush=True)\nprint(json.dumps({{'type':'turn.completed','usage':{{'input_tokens':0,'output_tokens':0}}}}),flush=True)\n", python.display())).unwrap();
    std::fs::set_permissions(&binary, std::fs::Permissions::from_mode(0o755)).unwrap();
    let task = f.task(true);
    let runtime = agent_runtime::codex::CodexRuntime::new();
    let mut config = LaunchConfig::new(
        task.thread_id.clone().unwrap(),
        task.worktree.clone().unwrap(),
    );
    config.binary = Some(binary.display().to_string());
    config.prompt = Some("Initial turn".into());
    config.env = vec![("FIXTURE_PROMPT".into(), received.display().to_string())];
    let launched = runtime.launch(config).await.unwrap();
    let session: Arc<dyn agent_runtime::runtime::AgentSession> = launched.session.into();
    let _events = launched.events;
    tokio::time::timeout(std::time::Duration::from_secs(10), async {
        while session.is_running() || !session.accepts_input() {
            tokio::task::yield_now().await;
        }
    })
    .await
    .unwrap();
    assert!(!session.is_running());
    assert!(session.accepts_input());
    std::fs::remove_file(&received).unwrap();
    f.threads.write().insert(
        task.thread_id.clone().unwrap(),
        ThreadRuntime {
            session: session.clone(),
            profile_id: "fixture".into(),
            runtime_id: "codex".into(),
            identity: tervin_core::AgentIdentity::new(
                "fixture",
                "Fixture",
                tervin_core::Tier::Structured,
            ),
            placement: tervin_app::commands::ThreadPlacement::Shared {
                path: task.worktree.as_ref().unwrap().into(),
                reason: "fixture".into(),
            },
            task_hold: None,
        },
    );
    let result = f
        .decide(
            &task,
            Verdict::SendBack,
            Some("Continue the same conversation"),
        )
        .await
        .unwrap();
    assert_eq!(result.status, TaskStatus::InProgress);
    let args: Vec<String> = serde_json::from_str(&wait_file(&received).await).unwrap();
    assert!(args.iter().any(|arg| arg == "resume"));
    assert!(args
        .iter()
        .any(|arg| arg == "Continue the same conversation"));
    assert!(work::live_review_threads(&f.threads).contains(task.thread_id.as_ref().unwrap()));
    session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn a_disconnected_acp_pipe_is_stopped_before_its_return_releases_the_claim() {
    let Some(f) = Fixture::new() else { return };
    let task = f.task(true);
    let Some((session, received)) = live_agent(&f, &task).await else {
        return;
    };
    session
        .send_input("Close output fixture".into(), vec![])
        .await
        .unwrap();
    tokio::time::timeout(std::time::Duration::from_secs(10), async {
        while session.is_running() {
            tokio::task::yield_now().await;
        }
    })
    .await
    .unwrap();
    let message: serde_json::Value = serde_json::from_str(&wait_file(&received).await).unwrap();
    let pid = message["pid"].as_str().unwrap();
    assert!(
        Command::new("/bin/kill")
            .args(["-0", pid])
            .output()
            .unwrap()
            .status
            .success(),
        "fixture must keep a process alive behind its closed stdout"
    );
    let result = f
        .decide(&task, Verdict::SendBack, Some("Restart with the note"))
        .await
        .unwrap();
    let remains = Command::new("/bin/kill")
        .args(["-0", pid])
        .output()
        .unwrap()
        .status
        .success();
    if remains {
        session.shutdown_and_wait().await.unwrap();
    }
    assert!(
        !remains,
        "Ready for agent released a claim while its disconnected process was still alive"
    );
    assert_eq!(result.status, TaskStatus::ReadyForAgent);
    assert!(result.thread_id.is_none());
    assert!(!f
        .threads
        .read()
        .contains_key(task.thread_id.as_ref().unwrap()));
    assert!(preview_for(&f, &task).view.launch_unmet.is_none());
}

#[tokio::test]
async fn an_acp_session_ending_during_return_delivery_does_not_strand_the_task() {
    assert_ending_during_delivery(false).await;
}

#[tokio::test]
async fn an_acp_session_ending_before_successful_delivery_returns_does_not_strand_the_task() {
    assert_ending_during_delivery(true).await;
}

#[tokio::test]
async fn an_ended_acp_pipe_refuses_delivery_before_returning_success() {
    let Some(f) = Fixture::new() else { return };
    let task = f.task(true);
    let Some((session, _)) = live_agent(&f, &task).await else {
        return;
    };
    session.shutdown_and_wait().await.unwrap();
    assert!(!session.is_running());
    let result = session
        .send_input("The recipient has ended".into(), vec![])
        .await;
    assert!(
        matches!(
            &result,
            Err(agent_runtime::runtime::RuntimeError::Dispatch {
                reached: agent_runtime::runtime::Reached::NotSent,
                cause,
            }) if matches!(**cause, agent_runtime::runtime::RuntimeError::SessionEnded)
        ),
        "ACP reported successful dispatch to a pipe it knows has ended: {result:?}"
    );
}

/// A Block in `thread`'s pane history, with a test summary when one is given.
fn block_with_tests(
    thread: &ThreadId,
    command: &str,
    tests: Option<block_engine::model::TestSummary>,
) -> block_engine::model::Block {
    let mut block = block_engine::model::Block::new(
        tervin_core::PaneId::new(),
        tervin_core::SessionId::new(),
        command,
        "/fixture",
        "local",
    );
    block.thread_id = Some(thread.clone());
    block.parsed.tests = tests;
    block
}

#[test]
fn a_gate_review_carries_the_tests_a_block_of_its_thread_reported() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    let thread = task.thread_id.clone().unwrap();
    let store = block_engine::Store::open_in_memory().unwrap();
    let summary = block_engine::model::TestSummary {
        runner: "cargo".into(),
        passed: 23,
        failed: 1,
        skipped: 0,
    };
    store
        .upsert_block(&block_with_tests(
            &thread,
            "cargo test",
            Some(summary.clone()),
        ))
        .unwrap();
    store
        .upsert_block(&block_with_tests(
            &ThreadId::new(),
            "cargo test --other",
            None,
        ))
        .unwrap();
    let mut rows =
        work::list_review_gates(&f.board, &f.git, &f.root(), &Default::default()).unwrap();
    work::describe_review_gates(
        &mut rows,
        &f.board,
        &store,
        &f.root(),
        &HashMap::new(),
        &HashMap::new(),
    );
    let row = rows.iter().find(|row| row.task.id == task.id).unwrap();
    assert_eq!(row.tests.as_ref(), Some(&summary));
    assert_eq!(row.tests_command.as_deref(), Some("cargo test"));
}

#[test]
fn with_no_test_block_tests_is_null_and_never_zero() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    let thread = task.thread_id.clone().unwrap();
    let store = block_engine::Store::open_in_memory().unwrap();
    store
        .upsert_block(&block_with_tests(&thread, "ls", None))
        .unwrap();
    // Another Thread's test run is not this Task's.
    store
        .upsert_block(&block_with_tests(
            &ThreadId::new(),
            "cargo test",
            Some(block_engine::model::TestSummary {
                runner: "cargo".into(),
                passed: 0,
                failed: 0,
                skipped: 0,
            }),
        ))
        .unwrap();
    let mut rows =
        work::list_review_gates(&f.board, &f.git, &f.root(), &Default::default()).unwrap();
    work::describe_review_gates(
        &mut rows,
        &f.board,
        &store,
        &f.root(),
        &HashMap::new(),
        &HashMap::new(),
    );
    let row = rows.iter().find(|row| row.task.id == task.id).unwrap();
    assert_eq!(row.tests, None);
    assert_eq!(row.tests_command, None);
}

#[test]
fn a_gate_review_names_the_runtime_last_recorded_and_the_current_role() {
    use block_engine::run::{Actor, Gate, Outcome, Run};
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task(true);
    let store = block_engine::Store::open_in_memory().unwrap();
    // A person's own command, seen and not stoppable, is not the agent's.
    let seen = |actor| Run {
        id: tervin_core::RunId::new(),
        parent_id: None,
        actor,
        intent: "launch".into(),
        cwd: "/fixture".into(),
        repo_root: None,
        worktree: None,
        branch: None,
        started_at: tervin_core::now(),
        ended_at: tervin_core::now(),
        exit_code: None,
        outcome: Outcome::Ok,
        gate: Gate::Observed,
        thread_id: None,
        block_id: None,
        cost_json: None,
        task_id: Some(task.id.clone()),
        spec_hash: None,
        role_id: None,
        role_name: None,
    };
    store.append_run(&seen(Actor::Human)).unwrap();
    let mine = store
        .ran_ungateable(&task.id, task.thread_id.as_ref())
        .unwrap();
    assert!(!mine);
    store
        .append_run(&seen(Actor::Agent {
            runtime_id: "codex".into(),
        }))
        .unwrap();
    let names = HashMap::from([("codex".to_string(), "Codex".to_string())]);
    let mut rows =
        work::list_review_gates(&f.board, &f.git, &f.root(), &Default::default()).unwrap();
    work::describe_review_gates(
        &mut rows,
        &f.board,
        &store,
        &f.root(),
        &HashMap::new(),
        &names,
    );
    let row = rows.iter().find(|row| row.task.id == task.id).unwrap();
    assert!(row.gate_observed, "its one Run was seen and not gated");
    assert_eq!(row.runtime_name.as_deref(), Some("Codex"));
    assert_eq!(row.runtime_source, Some(work::RuntimeSource::Run));
    assert_eq!(row.role_name, None, "no Role is held, and none is guessed");

    // A running Thread by the name it was started as, whatever the registry calls its runtime
    // id now (#133).
    let live = HashMap::from([(task.thread_id.clone().unwrap(), "Claude Code".to_string())]);
    let names = HashMap::from([
        ("codex".to_string(), "Codex".to_string()),
        ("claude-code".to_string(), "Replacement".to_string()),
        ("Claude Code".to_string(), "Replacement".to_string()),
    ]);
    work::describe_review_gates(&mut rows, &f.board, &store, &f.root(), &live, &names);
    let row = rows.iter().find(|row| row.task.id == task.id).unwrap();
    assert_eq!(row.runtime_name.as_deref(), Some("Claude Code"));
    assert_eq!(row.runtime_source, Some(work::RuntimeSource::Thread));
}

// ------------------------------------------------- spec 021 T038: a slice Task and Unknot's state

#[path = "support/unknot_fixture.rs"]
mod unknot_fixture;

/// The fixture's project mapped by the real `unknot` with one planned slice, `UK-0001`, which
/// Unknot holds `AWAITING_APPROVAL`; `None` where Unknot does not resolve.
fn planned(f: &Fixture) -> Option<()> {
    let unknot = unknot_fixture::unknot()?;
    let root = f.root();
    // Unknot's directory is the person's to commit or ignore; untracked, it would hold the squash.
    std::fs::write(root.join(".git/info/exclude"), ".unknot/\n").unwrap();
    unknot_fixture::setup(&unknot, &root, &["init"]);
    unknot_fixture::setup(&unknot, &root, &["map"]);
    let scratch = tempfile::tempdir().unwrap();
    let proposal = scratch.path().join("proposal.json");
    std::fs::write(
        &proposal,
        r#"{"slices":[{"kind":"code","objective":"Tidy source","changes":[{"path":"source","operation":"modify","description":"tidy"}],"scope":{"include":["source"]},"budgets":{"max_diff_lines":40}}]}"#,
    )
    .unwrap();
    unknot_fixture::setup(
        &unknot,
        &root,
        &[
            "plan",
            "Tidy the source",
            "--proposal",
            proposal.to_str().unwrap(),
        ],
    );
    Some(())
}

#[tokio::test]
async fn approve_and_merge_on_a_slice_task_is_refused_until_unknot_says_accepted() {
    let Some(f) = Fixture::new() else { return };
    if planned(&f).is_none() {
        return;
    }
    let task = f.task_with_body(true, "From Unknot slice UK-0001 of CMP-1\n");
    let refused = f.decide(&task, Verdict::Approve, None).await.unwrap_err();
    assert_eq!(refused.code, "unknot_not_accepted", "{}", refused.message);
    assert!(refused.message.contains("UK-0001"), "{}", refused.message);
    assert!(
        refused.message.contains("AWAITING_APPROVAL"),
        "{}",
        refused.message
    );
    assert!(
        f.board.verdicts(&task.id).unwrap().is_empty(),
        "a refused Approve was recorded"
    );
    assert_eq!(
        std::fs::read_to_string(f.root().join("source")).unwrap(),
        "base\n"
    );
    // Send back is not an Approve and merge, and is not held.
    let sent = f
        .decide(&task, Verdict::SendBack, Some("again"))
        .await
        .unwrap();
    assert_eq!(sent.status, TaskStatus::ReadyForAgent);
}

#[tokio::test]
async fn an_override_approves_a_slice_task_and_records_the_reason() {
    let Some(f) = Fixture::new() else { return };
    if planned(&f).is_none() {
        return;
    }
    let task = f.task_with_body(true, "From Unknot slice UK-0001 of CMP-1\n");
    let drawn = shown(&f.host(), &task.id);
    let blank = work::decide_verdict(
        f.host(),
        &task.id,
        None,
        Verdict::Approve,
        None,
        None,
        None,
        Some("  "),
        None,
        drawn.as_ref(),
    )
    .await
    .unwrap_err();
    assert_eq!(
        blank.code, "unknot_not_accepted",
        "an empty reason is no reason"
    );
    let done = work::decide_verdict(
        f.host(),
        &task.id,
        None,
        Verdict::Approve,
        None,
        None,
        None,
        Some("the owner signed it off in person"),
        None,
        drawn.as_ref(),
    )
    .await
    .unwrap();
    assert_eq!(done.status, TaskStatus::Done);
    let note = f.board.verdicts(&task.id).unwrap()[0].note.clone().unwrap();
    assert!(note.contains("the owner signed it off in person"), "{note}");
    assert!(
        note.contains("UK-0001") && note.contains("AWAITING_APPROVAL"),
        "{note}"
    );
}

#[tokio::test]
async fn a_gate_answer_carries_the_unknot_override_like_a_task_verdict() {
    let Some(f) = Fixture::new() else { return };
    if planned(&f).is_none() {
        return;
    }
    let task = f.task_with_body(true, "From Unknot slice UK-0001 of CMP-1\n");
    let gate = f
        .board
        .open_gates()
        .unwrap()
        .into_iter()
        .find(|g| g.task_id.as_ref() == Some(&task.id))
        .unwrap();
    let drawn = shown(&f.host(), &task.id);
    let held = work::answer_review_gate_on(
        f.host(),
        &gate.id,
        GateAnswer::Approve,
        None,
        None,
        None,
        drawn.as_ref(),
    )
    .await
    .unwrap_err();
    assert_eq!(held.code, "unknot_not_accepted");
    let done = work::answer_review_gate_on(
        f.host(),
        &gate.id,
        GateAnswer::Approve,
        None,
        None,
        Some("the owner signed it off in person"),
        drawn.as_ref(),
    )
    .await
    .unwrap();
    assert_eq!(done.status, TaskStatus::Done);
    assert!(!f.board.gate(&gate.id).unwrap().unwrap().is_open());
    let note = f.board.verdicts(&task.id).unwrap()[0].note.clone().unwrap();
    assert!(note.contains("the owner signed it off in person"), "{note}");
}

#[tokio::test]
async fn a_task_naming_no_slice_reads_no_unknot_and_approves_as_before() {
    let Some(f) = Fixture::new() else { return };
    // No `.unknot/` here: a Task that is not a slice's never asks Unknot.
    let task = f.task(true);
    let done = f.decide(&task, Verdict::Approve, None).await.unwrap();
    assert_eq!(done.status, TaskStatus::Done);
    assert!(!f.root().join(".unknot").exists());
}

// ------------------------------------------------- #853: an Approve merges what Review showed

/// The refusal of an Approve that says Review showed `drawn`, once nothing was seen to happen.
async fn refused_as(f: &Fixture, task: &Task, drawn: Option<&work::Shown>) -> String {
    let main = git(&f.root(), &["rev-parse", "main"]);
    let refused = work::give_verdict_on(
        f.host(),
        &task.id,
        None,
        Verdict::Approve,
        None,
        None,
        drawn,
    )
    .await
    .expect_err("something was approved that Review did not show");
    assert_eq!(
        git(&f.root(), &["rev-parse", "main"]),
        main,
        "it was merged"
    );
    assert!(f.board.verdicts(&task.id).unwrap().is_empty());
    let now = f.board.task(&task.id).unwrap().unwrap();
    assert_eq!(now.status, TaskStatus::InReview);
    if let Some(path) = &now.worktree {
        assert!(Path::new(path).exists(), "its checkout was removed");
    }
    assert!(refused.message.contains("Refresh Review"), "{refused:?}");
    refused.message
}

#[tokio::test]
async fn an_approve_that_does_not_say_what_was_shown_is_refused_with_and_without_a_checkout() {
    for launched in [true, false] {
        let Some(f) = Fixture::new() else { return };
        let task = f.task(launched);
        let said = refused_as(&f, &task, None).await;
        assert!(said.contains("does not say what Review showed"), "{said}");
    }
    let Some(f) = Fixture::new() else { return };
    let task = f.task(true);
    github_has(&f, &task, tervin_work::PullRequestState::Merged);
    refused_as(&f, &task, None).await;
}

#[tokio::test]
async fn what_moved_after_review_was_read_is_named_and_not_merged() {
    type Move = fn(&Path, &Path);
    let moves: [(&str, Move); 5] = [
        ("branch has moved from", |at, _| {
            std::fs::write(at.join("late"), "never shown\n").unwrap();
            git(at, &["add", "late"]);
            git(at, &["commit", "-m", "after the read"]);
        }),
        ("uncommitted changes", |at, _| {
            std::fs::write(at.join("source"), "edited after the read\n").unwrap();
        }),
        ("uncommitted changes", |at, _| {
            std::fs::write(at.join("untracked"), "drawn").unwrap();
        }),
        ("uncommitted changes", |at, _| {
            std::fs::write(at.join("source"), "staged after the read\n").unwrap();
            git(at, &["add", "source"]);
        }),
        ("from main to other", |_, project| {
            git(project, &["checkout", "-b", "other"]);
        }),
    ];
    for (named, change) in moves {
        let Some(f) = Fixture::new() else { return };
        let task = f.task(true);
        let at = PathBuf::from(task.worktree.as_ref().unwrap());
        let drawn = shown(&f.host(), &task.id);
        change(&at, &f.root());
        let said = refused_as(&f, &task, drawn.as_ref()).await;
        assert!(said.contains(named), "{named}: {said}");
    }
    // The same commit in a checkout the Task no longer has.
    let Some(f) = Fixture::new() else { return };
    let task = f.task(true);
    let mut drawn = shown(&f.host(), &task.id);
    if let Some(work::Shown::Checkout { path, .. }) = &mut drawn {
        path.push_str("-before");
    }
    let said = refused_as(&f, &task, drawn.as_ref()).await;
    assert!(said.contains("another checkout"), "{said}");
}

#[tokio::test]
async fn a_checkout_attached_after_review_showed_none_is_not_merged() {
    let Some(f) = Fixture::new() else { return };
    let mut task = f.task(true);
    let (thread, worktree, branch) = (task.thread_id, task.worktree, task.branch);
    (task.thread_id, task.worktree, task.branch) = (None, None, None);
    f.board.update_task(&task).unwrap();
    let drawn = shown(&f.host(), &task.id);
    assert_eq!(drawn, Some(work::Shown::Nothing));

    (task.thread_id, task.worktree, task.branch) = (thread, worktree, branch);
    f.board.update_task(&task).unwrap();
    let said = refused_as(&f, &task, drawn.as_ref()).await;
    assert!(
        said.contains("a checkout that Review did not show"),
        "{said}"
    );
}

#[tokio::test]
async fn an_approve_pressed_before_github_merged_the_pull_request_is_not_taken_as_one_after_it() {
    let Some(f) = Fixture::new() else { return };
    let task = f.task(true);
    let before = shown(&f.host(), &task.id);
    // Nor is one that says GitHub merged it, while Tervin has not read that it did.
    let merged = work::Shown::Merged { number: 7 };
    refused_as(&f, &task, Some(&merged)).await;
    github_has(&f, &task, tervin_work::PullRequestState::Merged);
    let said = refused_as(&f, &task, before.as_ref()).await;
    assert!(said.contains("#7, which Review did not show"), "{said}");
    let said = refused_as(&f, &task, Some(&work::Shown::Merged { number: 8 })).await;
    assert!(said.contains("showed pull request #8"), "{said}");
    let done = f.decide(&task, Verdict::Approve, None).await.unwrap();
    assert_eq!(done.status, TaskStatus::Done);
}

/// The first check is before the agent is stopped, and an agent can commit until it has been.
#[tokio::test]
async fn a_commit_an_agent_made_while_it_was_being_stopped_is_neither_merged_nor_queued() {
    for behind in [false, true] {
        let Some(f) = Fixture::new() else { return };
        let task = f.task(true);
        if behind {
            // The target gained a commit the branch does not hold, so the approval would queue.
            std::fs::write(f.root().join("theirs"), "theirs\n").unwrap();
            git(&f.root(), &["add", "theirs"]);
            git(&f.root(), &["commit", "-m", "theirs"]);
        }
        let Some((session, _)) = live_agent(&f, &task).await else {
            return;
        };
        let checkout = PathBuf::from(task.worktree.as_ref().unwrap());
        f.threads
            .write()
            .get_mut(task.thread_id.as_ref().unwrap())
            .unwrap()
            .session = Arc::new(EndDuringDelivery(session, false, Some(checkout)));
        let drawn = shown(&f.host(), &task.id);
        let said = refused_as(&f, &task, drawn.as_ref()).await;
        assert!(said.contains("branch has moved from"), "{said}");
        let waiting = f.board.merge_queue(f.root().to_str().unwrap()).unwrap();
        assert!(waiting.is_empty(), "it was queued");
    }
}

/// A repository opened at one of its directories: what is outside it is merged as well.
#[tokio::test]
async fn review_is_given_every_file_a_squash_takes_and_none_of_what_no_commit_holds() {
    let Some(f) = Fixture::new() else { return };
    let task = f.task(true);
    let at = PathBuf::from(task.worktree.as_ref().unwrap());
    std::fs::create_dir(at.join("sub")).unwrap();
    std::fs::write(at.join("sub/second"), "a second commit\n").unwrap();
    git(&at, &["add", "sub"]);
    git(&at, &["commit", "-m", "second"]);
    // The target moves on, and what it gained is not the Task's.
    std::fs::create_dir(f.root().join("sub")).unwrap();
    std::fs::write(f.root().join("sub/theirs"), "theirs\n").unwrap();
    git(&f.root(), &["add", "sub"]);
    git(&f.root(), &["commit", "-m", "theirs"]);
    std::fs::write(at.join("loose"), "no commit holds this\n").unwrap();

    let change = work::read_change(&f.git, &f.root().join("sub"), &task, None).unwrap();
    let paths: Vec<_> = change.files.iter().map(|file| file.path.as_str()).collect();
    assert_eq!(paths, ["source", "sub/second"]);
    let work::Shown::Checkout {
        base, head, into, ..
    } = change.shown
    else {
        panic!("a checkout was not shown as one");
    };
    assert_eq!(head, git(&at, &["rev-parse", "HEAD"]));
    assert_eq!(base, git(&f.root(), &["rev-parse", "main^"]));
    assert_eq!(into.as_deref(), Some("main"));
    // The same range as Review reads it for a lane and for Orbit's candidate.
    let range = git_service::DiffMode::Range {
        base,
        candidate: head,
    };
    let drawn = tervin_app::commands::review_diff(&f.git, &f.root().join("sub"), range, None);
    let drawn: Vec<_> = drawn.unwrap().into_iter().map(|file| file.path).collect();
    assert_eq!(drawn, ["source", "sub/second"]);
}

/// The project is on `develop`, and GitHub would merge what `develop` holds too.
#[tokio::test]
async fn an_open_pull_requests_change_is_drawn_from_the_branch_it_merges_into() {
    let Some(f) = Fixture::new() else { return };
    let root = f.root();
    git(&root, &["checkout", "-b", "develop"]);
    std::fs::write(root.join("unreleased"), "on develop alone\n").unwrap();
    git(&root, &["add", "unreleased"]);
    git(&root, &["commit", "-m", "develop"]);
    let task = f.task(true);
    let paths = |into: Option<&str>| {
        let change = work::read_change(&f.git, &root, &task, into)?;
        let files = change.files.into_iter().map(|file| file.path);
        Ok::<_, tervin_app::commands::CommandError>(files.collect::<Vec<_>>())
    };
    assert_eq!(paths(None).unwrap(), ["source"]);
    let unseen = paths(Some("main")).unwrap_err();
    assert!(unseen.message.contains("git fetch"), "{}", unseen.message);
    git(&root, &["update-ref", "refs/remotes/origin/main", "main"]);
    assert_eq!(paths(Some("main")).unwrap(), ["source", "unreleased"]);
}

/// Review reads the commit as it is stored, and git merges the one that stands in for it.
#[tokio::test]
async fn a_task_whose_commit_is_replaced_by_another_is_not_merged() {
    let Some(f) = Fixture::new() else { return };
    let task = f.task(true);
    let at = PathBuf::from(task.worktree.as_ref().unwrap());
    git(&at, &["checkout", "--detach"]);
    std::fs::write(at.join("source"), "stands in\n").unwrap();
    git(&at, &["commit", "-a", "--amend", "-m", "another"]);
    let other = git(&at, &["rev-parse", "HEAD"]);
    let branch = task.branch.as_deref().unwrap();
    git(&at, &["checkout", branch]);
    git(&at, &["replace", branch, &other]);
    git(&at, &["reset", "--hard"]);
    let drawn = shown(&f.host(), &task.id);
    let approve = Verdict::Approve;
    let refused = work::give_verdict_on(
        f.host(),
        &task.id,
        None,
        approve,
        None,
        None,
        drawn.as_ref(),
    )
    .await
    .unwrap_err();
    assert!(
        refused.message.contains("replaces or grafts"),
        "{}",
        refused.message
    );
    assert_eq!(
        git(&f.root(), &["log", "--format=%s", "main"])
            .lines()
            .count(),
        1
    );
}
