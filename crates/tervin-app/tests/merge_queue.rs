//! The merge queue (spec 013 US2) against real repositories, a real board and real checks.

use block_engine::run::{Actor, Gate, Outcome, Run};
use parking_lot::RwLock;
use rules_engine::{Effect, Pattern, PolicyRule, RulesEngine};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    process::Command,
    sync::Arc,
};
use tervin_app::{
    gates,
    recorder::Recorder,
    state::{Holds, ThreadRuntime, ThreadWorktree},
    work::{self, merge_queue, TaskDraft, VerdictHost},
};
use tervin_core::{ThreadId, Verdict};
use tervin_work::{GateResult, MergeState, ProjectGate, Store, Task, TaskStatus};

struct Fixture {
    dir: tempfile::TempDir,
    board: Arc<Store>,
    git: git_service::GitService,
    recorder: Arc<Recorder>,
    threads: RwLock<HashMap<ThreadId, ThreadRuntime>>,
    worktrees: RwLock<HashMap<ThreadId, ThreadWorktree>>,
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

fn commit(root: &Path, file: &str, text: &str, message: &str) {
    std::fs::write(root.join(file), text).unwrap();
    git(root, &["add", file]);
    git(root, &["commit", "-m", message]);
}

const BASE: &str = "one\ntwo\nthree\nfour\nfive\nsix\nseven\n";

impl Fixture {
    fn new() -> Option<Self> {
        let git_service = git_service::GitService::new();
        if !git_service.is_available() {
            return None;
        }
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("project");
        std::fs::create_dir(&root).unwrap();
        git(&root, &["init", "-b", "main"]);
        git(&root, &["config", "user.name", "Fixture"]);
        git(&root, &["config", "user.email", "fixture@localhost"]);
        git(&root, &["config", "commit.gpgsign", "false"]);
        commit(&root, "source", BASE, "base");
        let board = Arc::new(Store::open(&dir.path().join("board.sqlite3")).unwrap());
        let ledger = Arc::new(block_engine::Store::open_in_memory().unwrap());
        Some(Self {
            containers: tervin_app::containers::Reaper::new(
                dir.path().join("records"),
                board.clone(),
                git_service.clone(),
            ),
            recorder: Arc::new(Recorder::new(ledger).unwrap()),
            board,
            dir,
            git: git_service,
            threads: RwLock::default(),
            worktrees: RwLock::default(),
            serial: tokio::sync::Mutex::new(()),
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

    /// What runs the checks, allowed to run `sh` and nothing else.
    fn checks(&self) -> gates::Host {
        let rules = Arc::new(RulesEngine::new());
        let pattern = Pattern::Prefix {
            prefix: "sh".into(),
        };
        rules.add_rule(PolicyRule::new("sh", pattern, Effect::Allow));
        gates::Host {
            board: self.board.clone(),
            recorder: self.recorder.clone(),
            rules,
            holds: Arc::new(Holds::default()),
            changed: Box::new(|| {}),
            asked: Box::new(|_| panic!("nothing here needs a person")),
        }
    }

    fn check_with(&self, command: &str) {
        let gate = ProjectGate {
            name: "check".into(),
            command: command.into(),
        };
        self.board
            .save_project_gates(self.root().to_str().unwrap(), &[], &[gate])
            .unwrap();
    }

    /// A Task in Review whose branch, cut from main as it is now, replaces `from` with `to`.
    fn task(&self, title: &str, from: &str, to: &str) -> Task {
        let root = self.root();
        let project = root.to_str().unwrap();
        let mut task = work::create_task(
            &self.board,
            project,
            &TaskDraft {
                spec_id: None,
                title: title.into(),
                body: String::new(),
                role_id: None,
                execution_mode: None,
                isolation: None,
            },
        )
        .unwrap()
        .task;
        let thread = ThreadId::new();
        let path = self.dir.path().join(thread.as_str());
        let branch = format!("task/{}", task.key.to_lowercase());
        self.git
            .add_worktree_from(&root, &path, &branch, "HEAD")
            .unwrap();
        let path = path.canonicalize().unwrap();
        let text = std::fs::read_to_string(path.join("source")).unwrap();
        commit(&path, "source", &text.replace(from, to), title);
        task.thread_id = Some(thread.clone());
        task.branch = Some(branch.clone());
        task.worktree = Some(path.display().to_string());
        self.board.update_task(&task).unwrap();
        self.worktrees.write().insert(
            thread,
            ThreadWorktree {
                path: path.clone(),
                cwd: path,
                repo: root.clone(),
                branch,
            },
        );
        let mut moved = task;
        for status in [TaskStatus::InProgress, TaskStatus::InReview] {
            moved = work::move_task(&self.board, project, &moved.id, status, None)
                .unwrap()
                .task;
        }
        moved
    }

    async fn approve(&self, task: &Task) -> TaskStatus {
        self.decide(task, Verdict::Approve, None)
            .await
            .unwrap()
            .status
    }

    async fn decide(
        &self,
        task: &Task,
        verdict: Verdict,
        note: Option<&str>,
    ) -> Result<Task, tervin_app::commands::CommandError> {
        work::give_verdict(self.host(), &task.id, None, verdict, note).await
    }

    async fn next(&self) -> merge_queue::Ended {
        merge_queue::step(&self.host(), self.checks())
            .await
            .unwrap()
            .expect("something is queued")
    }

    fn queue(&self) -> merge_queue::QueueView {
        merge_queue::list_queue(&self.board, &self.git, &self.root()).unwrap()
    }

    fn status(&self, task: &Task) -> TaskStatus {
        self.board.task(&task.id).unwrap().unwrap().status
    }

    fn source(&self) -> String {
        std::fs::read_to_string(self.root().join("source")).unwrap()
    }

    fn subjects(&self) -> usize {
        git(&self.root(), &["log", "--format=%h"]).lines().count()
    }

    fn runs(&self, task: &Task) -> Vec<Run> {
        self.recorder
            .rows()
            .store
            .list_runs(Some(&task.id), None, 100, None)
            .unwrap()
            .into_iter()
            .map(|sealed| sealed.run)
            .collect()
    }
}

#[tokio::test]
async fn with_an_empty_queue_approve_and_merge_squashes_at_once() {
    let Some(f) = Fixture::new() else { return };
    let task = f.task("First", "one", "ONE");
    assert_eq!(f.approve(&task).await, TaskStatus::Done);
    assert!(f.queue().rows.is_empty());
    assert!(f.source().starts_with("ONE\n"));
}

#[tokio::test]
async fn git_log_reads_a_squash_tervin_made_as_tervins() {
    let Some(f) = Fixture::new() else { return };
    f.approve(&f.task("First", "one", "ONE")).await;
    let marker = tervin_app::commands::TERVIN_COMMIT_MARKER;
    let log = f.git.log(&f.root(), 10, Some(marker)).unwrap();
    let external: Vec<bool> = log.iter().map(|commit| commit.external).collect();
    assert_eq!(external, [false, true], "the squash, then the base");
}

#[tokio::test]
async fn the_second_is_rebased_on_the_first_before_its_squash_and_both_changes_are_kept() {
    let Some(f) = Fixture::new() else { return };
    let first = f.task("First", "one", "ONE");
    let second = f.task("Second", "seven", "SEVEN");
    f.approve(&first).await;

    // Its branch was cut before the first landed, so it is queued and nothing is recorded yet.
    assert_eq!(f.approve(&second).await, TaskStatus::InReview);
    assert!(f.board.verdicts(&second.id).unwrap().is_empty());
    assert_eq!(f.queue().rows[0].state, MergeState::Queued);

    let ended = f.next().await;
    assert!(ended.merged, "{}", ended.said);
    assert_eq!(f.status(&second), TaskStatus::Done);
    assert_eq!(f.board.verdicts(&second.id).unwrap().len(), 1);
    assert!(f.queue().rows.is_empty());
    assert_eq!(
        f.source(),
        BASE.replace("one", "ONE").replace("seven", "SEVEN")
    );
    assert_eq!(f.subjects(), 3, "each Task is one commit");
    assert!(!Path::new(second.worktree.as_ref().unwrap()).exists());
}

#[tokio::test]
async fn approvals_behind_a_queued_one_wait_their_turn_and_merge_in_the_order_given() {
    let Some(f) = Fixture::new() else { return };
    let (a, b, c) = (
        f.task("A", "one", "ONE"),
        f.task("B", "four", "FOUR"),
        f.task("C", "seven", "SEVEN"),
    );
    f.approve(&a).await;
    f.approve(&c).await;
    f.approve(&b).await;
    let keys =
        |f: &Fixture| -> Vec<String> { f.queue().rows.into_iter().map(|row| row.key).collect() };
    assert_eq!(keys(&f), [c.key.clone(), b.key.clone()]);
    assert_eq!(f.next().await.key, c.key);
    assert_eq!(keys(&f), std::slice::from_ref(&b.key));
    assert_eq!(f.next().await.key, b.key);
    assert_eq!(f.subjects(), 4);
}

#[tokio::test]
async fn a_second_step_is_refused_while_one_is_merging() {
    let Some(f) = Fixture::new() else { return };
    let first = f.task("First", "one", "ONE");
    let second = f.task("Second", "seven", "SEVEN");
    f.approve(&first).await;
    f.approve(&second).await;
    let marker = f.dir.path().join("go");
    f.check_with(&format!(
        "sh -c 'while [ ! -e {} ]; do sleep 0.05; done'",
        marker.display()
    ));
    let host = f.host();
    let step = merge_queue::step(&host, f.checks());
    let meanwhile = async {
        while f.queue().rows[0].state != MergeState::Merging || !gates::is_running(&second.id) {
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
        let refused = merge_queue::step(&f.host(), f.checks()).await.unwrap_err();
        assert!(refused.message.contains("already running"), "{refused:?}");
        let refused = f.decide(&second, Verdict::Approve, None).await.unwrap_err();
        assert!(refused.message.contains("being merged now"), "{refused:?}");
        std::fs::write(&marker, "").unwrap();
    };
    let (ended, ()) = tokio::join!(step, meanwhile);
    assert!(ended.unwrap().unwrap().merged);
}

#[tokio::test]
async fn a_send_back_given_while_the_checks_run_is_never_merged_over() {
    let Some(f) = Fixture::new() else { return };
    let first = f.task("First", "one", "ONE");
    let second = f.task("Second", "seven", "SEVEN");
    f.approve(&first).await;
    f.approve(&second).await;
    let marker = f.dir.path().join("go");
    f.check_with(&format!(
        "sh -c 'while [ ! -e {} ]; do sleep 0.05; done'",
        marker.display()
    ));
    let host = f.host();
    let step = merge_queue::step(&host, f.checks());
    let meanwhile = async {
        while !gates::is_running(&second.id) {
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
        f.decide(&second, Verdict::SendBack, Some("not yet"))
            .await
            .unwrap();
        std::fs::write(&marker, "").unwrap();
    };
    let (ended, ()) = tokio::join!(step, meanwhile);
    assert!(!ended.unwrap().unwrap().merged);
    assert_eq!(f.status(&second), TaskStatus::ReadyForAgent);
    assert!(!f.source().contains("SEVEN"));
    assert!(f.queue().rows.is_empty());
}

#[tokio::test]
async fn a_conflict_stops_the_row_and_merge_next_goes_on_once_it_is_settled() {
    let Some(f) = Fixture::new() else { return };
    let first = f.task("First", "one", "ONE");
    let second = f.task("Second", "one", "uno");
    f.approve(&first).await;
    f.approve(&second).await;

    let ended = f.next().await;
    assert!(!ended.merged);
    let row = &f.queue().rows[0];
    assert_eq!(row.state, MergeState::Stopped);
    let reason = row.reason.as_ref().unwrap();
    assert!(
        reason.contains("Settle it under Conflicts") && reason.contains("CONFLICT"),
        "{reason}"
    );
    assert_eq!(f.status(&second), TaskStatus::InReview);
    assert!(f.source().starts_with("ONE\n"), "main was not touched");

    // Pressed again too early: it says what is unfinished and leaves it.
    let again = f.next().await;
    assert!(
        !again.merged && again.said.contains("Finish it"),
        "{}",
        again.said
    );

    let worktree = Path::new(second.worktree.as_ref().unwrap());
    std::fs::write(worktree.join("source"), BASE.replace("one", "ONE uno")).unwrap();
    git(worktree, &["add", "source"]);
    git(
        worktree,
        &["-c", "core.editor=true", "rebase", "--continue"],
    );
    let ended = f.next().await;
    assert!(ended.merged, "{}", ended.said);
    assert!(f.source().starts_with("ONE uno\n"));
    assert_eq!(f.status(&second), TaskStatus::Done);
}

#[tokio::test]
async fn a_project_check_that_fails_on_the_rebased_branch_stops_its_merge() {
    let Some(f) = Fixture::new() else { return };
    let first = f.task("First", "one", "ONE");
    let second = f.task("Second", "seven", "SEVEN");
    f.approve(&first).await;
    f.approve(&second).await;
    // Passes on the branch as it was approved, and fails on it with the first one's work.
    f.check_with("sh -c '! grep -q ONE source'");
    let ended = f.next().await;
    assert!(
        !ended.merged && ended.said.contains("\"check\""),
        "{}",
        ended.said
    );
    let queue = f.queue();
    assert_eq!(queue.checks, 1);
    assert_eq!(queue.rows[0].state, MergeState::Stopped);
    assert_eq!(queue.rows[0].checks[0].result, GateResult::Fail);
    assert!(!f.source().contains("SEVEN"));

    // Approve is the person's own answer: first in the queue and up to date, it merges.
    assert_eq!(f.approve(&second).await, TaskStatus::Done);
    assert!(f.source().contains("SEVEN") && f.queue().rows.is_empty());
}

#[tokio::test]
async fn a_branch_that_moved_after_its_approval_is_not_merged() {
    let Some(f) = Fixture::new() else { return };
    let first = f.task("First", "one", "ONE");
    let second = f.task("Second", "seven", "SEVEN");
    f.approve(&first).await;
    f.approve(&second).await;
    let worktree = Path::new(second.worktree.as_ref().unwrap());
    commit(worktree, "late", "unread\n", "after the approval");
    let ended = f.next().await;
    assert!(
        !ended.merged && ended.said.contains("approve it again"),
        "{}",
        ended.said
    );
    assert!(!f.root().join("late").exists());
}

#[tokio::test]
async fn an_approval_into_one_branch_is_not_merged_into_another() {
    let Some(f) = Fixture::new() else { return };
    let first = f.task("First", "one", "ONE");
    let second = f.task("Second", "seven", "SEVEN");
    f.approve(&first).await;
    f.approve(&second).await;
    git(&f.root(), &["checkout", "-b", "elsewhere"]);
    let ended = f.next().await;
    assert!(
        !ended.merged && ended.said.contains("elsewhere"),
        "{}",
        ended.said
    );
    assert!(!f.source().contains("SEVEN"));
}

#[tokio::test]
async fn every_queue_step_is_a_run_with_its_task_and_says_no_rule_gated_it() {
    let Some(f) = Fixture::new() else { return };
    let first = f.task("First", "one", "ONE");
    let second = f.task("Second", "one", "uno");
    f.approve(&first).await;
    f.approve(&second).await;
    f.next().await;
    let runs = f.runs(&second);
    assert_eq!(runs.len(), 1, "{runs:?}");
    assert_eq!(runs[0].outcome, Outcome::Failed);
    let worktree = Path::new(second.worktree.as_ref().unwrap());
    git(worktree, &["checkout", "--theirs", "source"]);
    git(worktree, &["add", "source"]);
    git(
        worktree,
        &["-c", "core.editor=true", "rebase", "--continue"],
    );
    assert!(f.next().await.merged);
    let runs = f.runs(&second);
    assert_eq!(runs.len(), 2, "{runs:?}");
    assert!(runs.iter().any(|run| run.outcome == Outcome::Ok));
    assert!(runs
        .iter()
        .all(|run| matches!(run.actor, Actor::Human) && run.gate == Gate::Ungated));
}

#[tokio::test]
async fn a_squash_that_landed_before_tervin_ended_is_recorded_and_not_made_twice() {
    let Some(f) = Fixture::new() else { return };
    let first = f.task("First", "one", "ONE");
    let second = f.task("Second", "seven", "SEVEN");
    f.approve(&first).await;
    f.approve(&second).await;
    // What a step does up to the board's own commit, and then the process is gone.
    let project = f.root().display().to_string();
    let (root, worktree) = (f.root(), PathBuf::from(second.worktree.as_ref().unwrap()));
    f.board
        .begin_merge(&project, "merge-gone", tervin_core::now())
        .unwrap();
    git(&worktree, &["rebase", "main"]);
    let onto = git(&root, &["rev-parse", "HEAD"]);
    let tip = git(&worktree, &["rev-parse", "HEAD"]);
    f.board.note_merge("merge-gone", &tip, &onto).unwrap();
    git(&root, &["merge", "--squash", &tip]);
    git(&root, &["commit", "-m", "Second"]);
    let landed = f.subjects();

    let row = &f.queue().rows[0];
    assert_eq!(row.state, MergeState::Stopped);
    assert!(row.reason.as_ref().unwrap().contains("Tervin ended"));
    let ended = f.next().await;
    assert!(ended.merged, "{}", ended.said);
    assert_eq!(f.subjects(), landed);
    assert_eq!(f.status(&second), TaskStatus::Done);
}
