//! The merge queue (spec 013 US2) against real repositories, a real board and real checks.

#[path = "support/shown.rs"]
mod shown;
use shown::shown;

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
    review_voice::Output,
    review_voice_run::{self, Reviewed, Sheet},
    state::{Holds, ThreadRuntime, ThreadWorktree},
    work::{self, merge_queue, TaskDraft, VerdictHost},
};
use tervin_core::{ThreadId, Verdict};
use tervin_work::{
    FindingState, GateResult, MergeState, ProjectGate, PullRequestState, Store, Task,
    TaskPullRequest, TaskStatus,
};

#[path = "support/other_tervin.rs"]
mod other_tervin;
use other_tervin::OtherTervin;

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

/// No session is open where this is used, so `cb` is never looked for.
fn no_cb() -> merge_queue::FindBreaker {
    Arc::new(|| panic!("no session is open"))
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
            warden_cli: None,
            changed: Box::new(|| {}),
            asked: Box::new(|_| panic!("nothing here needs a person")),
        }
    }

    /// Two approved Tasks of which the first has merged, so the second waits in the queue.
    async fn waiting(&self) -> Task {
        self.approve(&self.task("First", "one", "ONE")).await;
        let second = self.task_from("HEAD^", "Second", "seven", "SEVEN");
        assert_eq!(self.approve(&second).await, TaskStatus::InReview);
        second
    }

    fn worktree(&self, task: &Task) -> PathBuf {
        PathBuf::from(task.worktree.as_ref().unwrap())
    }

    /// A check that waits for `go`, and is seen to have started by `started`.
    fn check_that_waits(&self, before: &str, after: &str) {
        let at = |name: &str| self.dir.path().join(name).display().to_string();
        self.check_with(&format!(
            "sh -c '{before} touch {}; while [ ! -e {} ]; do sleep 0.05; done; {after}'",
            at("started"),
            at("go")
        ));
    }

    async fn started(&self) {
        while !self.dir.path().join("started").exists() {
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
    }

    fn go(&self) {
        std::fs::write(self.dir.path().join("go"), "").unwrap();
    }

    fn pull_request(&self, task: &Task) {
        let open = TaskPullRequest {
            number: 7,
            url: "https://github.com/owner/repo/pull/7".into(),
            state: PullRequestState::Open,
        };
        self.board.note_pull_request(&task.id, Some(&open)).unwrap();
    }

    fn sql(&self, statement: &str) {
        let board = rusqlite::Connection::open(self.dir.path().join("board.sqlite3")).unwrap();
        board.execute_batch(statement).unwrap();
    }

    fn check_with(&self, command: &str) {
        let gate = ProjectGate {
            name: "check".into(),
            command: command.into(),
        };
        let project = self.root().display().to_string();
        let known = self.board.project_gates(&project).unwrap();
        self.board
            .save_project_gates(&project, &known, &[gate])
            .unwrap();
    }

    /// A Task in Review whose branch, cut from main as it is now, replaces `from` with `to`.
    fn task(&self, title: &str, from: &str, to: &str) -> Task {
        self.task_from("HEAD", title, from, to)
    }

    fn task_from(&self, base: &str, title: &str, from: &str, to: &str) -> Task {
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
            .add_worktree_from(&root, &path, &branch, base)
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
        let drawn = shown(&self.host(), &task.id);
        let drawn = drawn.as_ref();
        work::give_verdict_on(self.host(), &task.id, None, verdict, note, None, drawn).await
    }

    async fn next(&self) -> merge_queue::Ended {
        merge_queue::step(&self.host(), self.checks(), no_cb())
            .await
            .unwrap()
            .expect("something is queued")
    }

    fn queue(&self) -> merge_queue::QueueView {
        merge_queue::list_queue(&self.board, &self.git, &self.root(), self.dir.path()).unwrap()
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
    let step = merge_queue::step(&host, f.checks(), no_cb());
    let meanwhile = async {
        while f.queue().rows[0].state != MergeState::Merging || !gates::is_running(&second.id) {
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
        let refused = merge_queue::step(&f.host(), f.checks(), no_cb())
            .await
            .unwrap_err();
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
    let step = merge_queue::step(&host, f.checks(), no_cb());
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

/// #853. The row binds the commit from the approval on; this is the read before it.
#[tokio::test]
async fn an_approval_of_what_review_no_longer_shows_is_not_queued() {
    let Some(f) = Fixture::new() else { return };
    let first = f.task("First", "one", "ONE");
    let second = f.task("Second", "seven", "SEVEN");
    f.approve(&first).await;
    let drawn = shown(&f.host(), &second.id);
    let worktree = Path::new(second.worktree.as_ref().unwrap());
    commit(worktree, "late", "unread\n", "after the read");
    for drawn in [drawn.as_ref(), None] {
        let approve = Verdict::Approve;
        work::give_verdict_on(f.host(), &second.id, None, approve, None, None, drawn)
            .await
            .expect_err("an approval of work nobody was shown");
        assert!(f.queue().rows.is_empty());
    }
    assert_eq!(f.approve(&second).await, TaskStatus::InReview);
    assert_eq!(f.queue().rows.len(), 1);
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

/// #857. The branch holds the commit main was moved back past, so without the base it would land.
#[tokio::test]
async fn a_target_moved_back_below_what_review_showed_stops_the_row_and_lands_nothing() {
    let Some(f) = Fixture::new() else { return };
    let root = f.root();
    let first = git(&root, &["rev-parse", "HEAD"]);
    commit(&root, "between", "not in Review\n", "between");
    let second = f.task("Second", "seven", "SEVEN");
    commit(&root, "later", "later\n", "later");
    assert_eq!(f.approve(&second).await, TaskStatus::InReview);
    git(&root, &["reset", "--hard", &first]);
    let ended = f.next().await;
    assert!(
        !ended.merged && ended.said.contains("main has moved since it was approved"),
        "{}",
        ended.said
    );
    assert_eq!(f.queue().rows[0].state, MergeState::Stopped);
    assert_eq!(git(&root, &["rev-parse", "HEAD"]), first);

    // Read again as it is now, it is the person's to approve.
    assert_eq!(f.approve(&second).await, TaskStatus::Done);
    assert!(root.join("between").exists());
}

#[tokio::test]
async fn a_target_moved_back_below_where_an_earlier_step_put_the_branch_stops_it_too() {
    let Some(f) = Fixture::new() else { return };
    let second = f.waiting().await;
    f.check_with("sh -c 'exit 1'");
    assert!(!f.next().await.merged);
    let root = f.root();
    let landed = git(&root, &["rev-parse", "HEAD"]);
    git(&root, &["reset", "--hard", "HEAD^"]);
    f.check_with("sh -c 'exit 0'");
    let ended = f.next().await;
    assert!(
        !ended.merged && ended.said.contains("main has moved since it was approved"),
        "{}",
        ended.said
    );
    assert_eq!(f.source(), BASE, "neither Task's work came back");

    git(&root, &["reset", "--hard", &landed]);
    let ended = f.next().await;
    assert!(ended.merged, "{}", ended.said);
    assert_eq!(f.status(&second), TaskStatus::Done);
}

/// The row then names a commit the branch was never put on, and what the branch holds is what an
/// earlier step put it on.
#[tokio::test]
async fn a_rebase_given_up_does_not_lose_where_the_branch_was_put_before_it() {
    let Some(f) = Fixture::new() else { return };
    let second = f.waiting().await;
    f.check_with("sh -c 'exit 1'");
    assert!(!f.next().await.merged);
    let root = f.root();
    let landed = git(&root, &["rev-parse", "HEAD"]);
    commit(
        &root,
        "source",
        &f.source().replace("seven", "siete"),
        "siete",
    );
    f.check_with("sh -c 'exit 0'");
    let ended = f.next().await;
    assert!(ended.said.contains("CONFLICT"), "{}", ended.said);
    git(&f.worktree(&second), &["rebase", "--abort"]);

    git(&root, &["reset", "--hard", &format!("{landed}^")]);
    let ended = f.next().await;
    assert!(
        !ended.merged && ended.said.contains("main has moved since it was approved"),
        "{}",
        ended.said
    );
    assert_eq!(f.source(), BASE, "the first Task's work did not come back");

    git(&root, &["reset", "--hard", &landed]);
    let ended = f.next().await;
    assert!(ended.merged, "{}", ended.said);
}

#[tokio::test]
async fn an_approval_an_older_tervin_queued_is_not_merged_until_it_is_given_again() {
    let Some(f) = Fixture::new() else { return };
    let second = f.waiting().await;
    f.sql("UPDATE merge_queue SET base = NULL");
    let ended = f.next().await;
    assert!(
        !ended.merged && ended.said.contains("older Tervin"),
        "{}",
        ended.said
    );
    assert!(!f.source().contains("SEVEN"));
    assert_eq!(f.approve(&second).await, TaskStatus::InReview);
    let ended = f.next().await;
    assert!(ended.merged, "{}", ended.said);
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
async fn a_merge_git_made_and_the_board_could_not_record_is_recorded_next_and_not_made_twice() {
    let Some(f) = Fixture::new() else { return };
    let second = f.waiting().await;
    // A constraint sqlite looks at only when the transaction commits, which is after git's part.
    f.sql(
        "CREATE TABLE late (task TEXT REFERENCES tasks(id) DEFERRABLE INITIALLY DEFERRED);
         CREATE TRIGGER no AFTER INSERT ON verdicts BEGIN INSERT INTO late VALUES ('nobody'); END;",
    );
    let ended = f.next().await;
    assert!(
        ended.merged && ended.said.contains("could not record it"),
        "{}",
        ended.said
    );
    assert!(f.source().contains("SEVEN"), "git has it");
    assert_eq!(f.status(&second), TaskStatus::InReview);
    let landed = f.subjects();
    f.sql("DROP TRIGGER no");

    // Neither answer may drop the row that says it is merged, nor a pull request opened since.
    for verdict in [Verdict::SendBack, Verdict::Reject, Verdict::Approve] {
        let refused = f.decide(&second, verdict, Some("no")).await.unwrap_err();
        assert!(refused.message.contains("Press Merge next"), "{refused:?}");
    }
    f.pull_request(&second);
    // As a row from an older Tervin is: what landed is recorded whatever it was compared with.
    f.sql("UPDATE merge_queue SET base = NULL");
    let ended = f.next().await;
    assert!(ended.merged, "{}", ended.said);
    assert_eq!(f.subjects(), landed);
    assert_eq!(f.status(&second), TaskStatus::Done);
    assert!(!f.worktree(&second).exists());
    let merges = |run: &&Run| run.intent.starts_with("Merge ");
    assert_eq!(f.runs(&second).iter().filter(merges).count(), 1);
}

#[tokio::test]
async fn a_step_whose_process_ended_during_its_checks_is_taken_up_from_the_approved_commits() {
    let Some(f) = Fixture::new() else { return };
    let second = f.waiting().await;
    let (root, worktree) = (f.root(), f.worktree(&second));
    commit(&worktree, "more", "more\n", "a second commit");
    f.approve(&second).await;
    // What a step does up to its checks, and then the process is gone.
    let project = root.display().to_string();
    f.board
        .begin_merge(&project, "merge-gone", tervin_core::now())
        .unwrap();
    git(&worktree, &["rebase", "main"]);
    let onto = git(&root, &["rev-parse", "HEAD"]);
    let tip = git(&worktree, &["rev-parse", "HEAD"]);
    git(&worktree, &["reset", "--soft", &onto]);
    git(&worktree, &["commit", "-m", "Second"]);
    let landing = git(&worktree, &["rev-parse", "HEAD"]);
    f.board
        .note_merge("merge-gone", &tip, &onto, &onto, Some(&landing))
        .unwrap();
    let row = &f.queue().rows[0];
    assert_eq!(row.state, MergeState::Stopped);
    assert!(row.reason.as_ref().unwrap().contains("Tervin ended"));

    // circuit-breaker is asked about the approved commits, put back, and not the squash of them.
    #[cfg(unix)]
    {
        assert!(!f.next_with(&session(&f, &worktree, "exit 2")).await.merged);
        assert!(f.asked()[0].starts_with(&tip), "{:?}", f.asked());
        std::fs::remove_dir_all(worktree.join(".claude")).unwrap();
    }

    // Its check fails, which leaves the branch with the commits that were reviewed.
    f.check_with("sh -c 'exit 1'");
    assert!(!f.next().await.merged);
    assert_eq!(git(&worktree, &["rev-parse", "HEAD"]), tip);
    f.check_with("sh -c 'grep -q SEVEN source'");
    let ended = f.next().await;
    assert!(ended.merged, "{}", ended.said);
    assert_eq!(f.subjects(), 3);
}

#[tokio::test]
async fn the_same_files_committed_by_someone_else_are_not_taken_for_this_merge() {
    let Some(f) = Fixture::new() else { return };
    let second = f.waiting().await;
    f.check_with("sh -c 'exit 1'");
    assert!(!f.next().await.merged);
    let root = f.root();
    git(
        &root,
        &["merge", "--squash", second.branch.as_ref().unwrap()],
    );
    git(&root, &["commit", "-m", "by hand"]);
    let ended = f.next().await;
    assert!(!ended.merged, "{}", ended.said);
    assert!(f.board.verdicts(&second.id).unwrap().is_empty());
    assert!(f.worktree(&second).exists());
}

#[tokio::test]
async fn a_check_that_passed_on_work_no_commit_holds_merges_nothing() {
    let Some(f) = Fixture::new() else { return };
    let second = f.waiting().await;
    f.check_that_waits("", "grep -q fixed source");
    let host = f.host();
    let step = merge_queue::step(&host, f.checks(), no_cb());
    let meanwhile = async {
        f.started().await;
        std::fs::write(f.worktree(&second).join("source"), "fixed\n").unwrap();
        f.go();
    };
    let (ended, ()) = tokio::join!(step, meanwhile);
    let ended = ended.unwrap().unwrap();
    assert!(
        !ended.merged && ended.said.contains("no commit holds"),
        "{}",
        ended.said
    );
    assert!(!f.source().contains("SEVEN"));
    let kept = std::fs::read_to_string(f.worktree(&second).join("source")).unwrap();
    assert_eq!(kept, "fixed\n", "the work is left where it was");
}

#[tokio::test]
async fn a_target_that_moved_during_the_checks_is_not_merged_into() {
    let Some(f) = Fixture::new() else { return };
    f.waiting().await;
    f.check_that_waits("", "true");
    let host = f.host();
    let step = merge_queue::step(&host, f.checks(), no_cb());
    let meanwhile = async {
        f.started().await;
        commit(&f.root(), "other", "x\n", "from a terminal");
        f.go();
    };
    let (ended, ()) = tokio::join!(step, meanwhile);
    let ended = ended.unwrap().unwrap();
    assert!(
        !ended.merged && ended.said.contains("moved while its checks ran"),
        "{}",
        ended.said
    );
    assert!(!f.source().contains("SEVEN"));
    assert!(
        f.next().await.merged,
        "the next step puts it on that commit"
    );
    assert!(f.source().contains("SEVEN") && f.root().join("other").exists());
}

#[tokio::test]
async fn a_run_that_began_on_the_branch_as_it_was_does_not_pass_it_as_it_is() {
    let Some(f) = Fixture::new() else { return };
    let second = f.waiting().await;
    // What it read before it waited decides: nothing of the first Task's on the branch as it
    // was approved, and all of it once the branch is rebased.
    f.check_that_waits("! grep -q ONE source; seen=$?;", "exit $seen");
    let (checks, id) = (f.checks(), second.id.clone());
    let earlier = std::thread::spawn(move || gates::run(&checks, &id));
    f.started().await;
    let host = f.host();
    let step = merge_queue::step(&host, f.checks(), no_cb());
    let meanwhile = async {
        while f.queue().rows[0].state != MergeState::Merging {
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
        f.go();
    };
    let (ended, ()) = tokio::join!(step, meanwhile);
    earlier.join().unwrap().unwrap();
    let ended = ended.unwrap().unwrap();
    assert!(
        !ended.merged && ended.said.contains("did not pass"),
        "{}",
        ended.said
    );
}

#[tokio::test]
async fn a_pull_request_opened_during_the_checks_takes_the_approval_out_of_the_queue() {
    let Some(f) = Fixture::new() else { return };
    let second = f.waiting().await;
    f.check_that_waits("", "true");
    let host = f.host();
    let step = merge_queue::step(&host, f.checks(), no_cb());
    let meanwhile = async {
        f.started().await;
        f.pull_request(&second);
        f.go();
    };
    let (ended, ()) = tokio::join!(step, meanwhile);
    let ended = ended.unwrap().unwrap();
    assert!(
        !ended.merged && ended.said.contains("has a pull request now"),
        "{}",
        ended.said
    );
    assert!(f.queue().rows.is_empty() && !f.source().contains("SEVEN"));
    assert_eq!(f.status(&second), TaskStatus::InReview);
}

#[tokio::test]
async fn an_operation_the_queue_did_not_start_leaves_the_approval_of_that_commit_alone() {
    let Some(f) = Fixture::new() else { return };
    let second = f.waiting().await;
    let worktree = f.worktree(&second);
    // A cherry-pick of someone's own that stops, is abandoned, and has unread work after it.
    git(&worktree, &["checkout", "-b", "aside", "HEAD^"]);
    commit(&worktree, "source", "conflicts\n", "aside");
    git(&worktree, &["checkout", second.branch.as_ref().unwrap()]);
    let picked = Command::new("git")
        .current_dir(&worktree)
        .args(["cherry-pick", "aside"])
        .output()
        .unwrap();
    assert!(!picked.status.success());
    assert!(f.next().await.said.contains("Finish it"));
    git(&worktree, &["cherry-pick", "--abort"]);
    commit(&worktree, "late", "unread\n", "after the approval");
    let ended = f.next().await;
    assert!(
        !ended.merged && ended.said.contains("approve it again"),
        "{}",
        ended.said
    );
    assert!(!f.root().join("late").exists());
}

#[tokio::test]
async fn work_added_to_a_settled_conflict_is_not_what_was_approved() {
    let Some(f) = Fixture::new() else { return };
    f.approve(&f.task("First", "one", "ONE")).await;
    let second = f.task_from("HEAD^", "Second", "one", "uno");
    f.approve(&second).await;
    assert!(!f.next().await.merged);
    let worktree = f.worktree(&second);
    git(&worktree, &["checkout", "--theirs", "source"]);
    git(&worktree, &["add", "source"]);
    git(
        &worktree,
        &["-c", "core.editor=true", "rebase", "--continue"],
    );
    commit(&worktree, "late", "unread\n", "one more");
    let ended = f.next().await;
    assert!(
        !ended.merged && ended.said.contains("approve it again"),
        "{}",
        ended.said
    );
}

#[tokio::test]
async fn two_worktrees_of_one_repository_opened_as_projects_merge_one_at_a_time() {
    let Some(f) = Fixture::new() else { return };
    f.waiting().await;
    let linked = f.dir.path().join("linked");
    f.git
        .add_worktree_from(&f.root(), &linked, "elsewhere", "HEAD")
        .unwrap();
    f.check_that_waits("", "true");
    let host = f.host();
    let step = merge_queue::step(&host, f.checks(), no_cb());
    let meanwhile = async {
        f.started().await;
        let mut other = f.host();
        other.root = linked.canonicalize().unwrap();
        let refused = merge_queue::step(&other, f.checks(), no_cb())
            .await
            .unwrap_err();
        assert!(refused.message.contains("already running"), "{refused:?}");
        f.go();
    };
    let (ended, ()) = tokio::join!(step, meanwhile);
    assert!(ended.unwrap().unwrap().merged);
}

#[tokio::test]
async fn a_send_back_withdraws_the_check_a_person_was_asked_about_and_ends_the_step() {
    let Some(f) = Fixture::new() else { return };
    let second = f.waiting().await;
    f.check_with("touch held");
    let rules = Arc::new(RulesEngine::new());
    let pattern = Pattern::Prefix {
        prefix: "touch held".into(),
    };
    rules.add_rule(PolicyRule::new("touch", pattern, Effect::RequireApproval));
    let checks = gates::Host {
        rules: rules.clone(),
        asked: Box::new(|_| {}),
        ..f.checks()
    };
    let host = f.host();
    let step = merge_queue::step(&host, checks, no_cb());
    let meanwhile = async {
        while rules.pending_count() == 0 {
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
        f.decide(&second, Verdict::SendBack, Some("not yet"))
            .await
            .unwrap();
    };
    let both = async { tokio::join!(step, meanwhile) };
    let (ended, ()) = tokio::time::timeout(std::time::Duration::from_secs(30), both)
        .await
        .expect("the step let go of the repository");
    assert!(!ended.unwrap().unwrap().merged);
    assert_eq!(rules.pending_count(), 0, "nobody is left a question");
    assert_eq!(f.status(&second), TaskStatus::ReadyForAgent);
}

#[tokio::test]
async fn a_task_with_no_thread_has_its_checks_run_in_its_worktree() {
    let Some(f) = Fixture::new() else { return };
    let mut second = f.waiting().await;
    second.thread_id = None;
    f.board.update_task(&second).unwrap();
    let main = f.git.head_commit(&f.root());
    f.check_with("sh -c 'exit 3'");
    let ended = f.next().await;
    assert!(!ended.merged && ended.said.contains("exit 3"), "{ended:?}");
    assert_eq!(f.git.head_commit(&f.root()), main);
    // Both the one ahead of it and its own change, which only the rebased branch holds.
    f.check_with("sh -c 'grep -q ONE source && grep -q SEVEN source'");
    let ended = f.next().await;
    assert!(ended.merged, "{}", ended.said);
    assert!(f.source().contains("SEVEN"));
}

/// #919: no Thread stands in it, and it is the project's work all the same.
#[tokio::test]
async fn a_queued_tasks_check_meets_the_rules_of_its_project() {
    let Some(f) = Fixture::new() else { return };
    let mut second = f.waiting().await;
    second.thread_id = None;
    f.board.update_task(&second).unwrap();
    // Ignored and not committed, so only the project holds it and no worktree does.
    std::fs::write(f.root().join(".git/info/exclude"), ".tervin\n").unwrap();
    std::fs::create_dir(f.root().join(".tervin")).unwrap();
    std::fs::write(
        f.root().join(".tervin/policy.yaml"),
        "rules:\n  - name: No markers\n    match: prefix\n    prefix: sh -c 'touch\n    effect: deny\n    reason: Kept clean.\n",
    )
    .unwrap();
    f.check_with("sh -c 'touch marker'");
    let ended = f.next().await;
    assert!(
        !ended.merged && ended.said.contains("Kept clean."),
        "{ended:?}"
    );
    assert!(!f.worktree(&second).join("marker").exists());
}

#[tokio::test]
async fn a_thread_resumed_since_the_approval_keeps_its_checkout() {
    let Some(f) = Fixture::new() else { return };
    let second = f.waiting().await;
    let thread = second.thread_id.clone().unwrap();
    f.threads.write().insert(
        thread.clone(),
        ThreadRuntime {
            session: Arc::new(Resumed),
            profile_id: "fixture".into(),
            runtime_id: "fixture".into(),
            identity: tervin_core::AgentIdentity::new(
                "fixture",
                "Fixture",
                tervin_core::Tier::Structured,
            ),
            placement: tervin_app::commands::ThreadPlacement::Shared {
                path: f.worktree(&second),
                reason: "fixture".into(),
            },
            task_hold: None,
        },
    );
    let ended = f.next().await;
    assert!(
        !ended.merged && ended.said.contains("was resumed"),
        "{}",
        ended.said
    );
    assert!(f.worktree(&second).exists());
    f.threads.write().remove(&thread);
    assert!(f.next().await.merged);
}

/// #786: that Thread is in no registry of this process, so only the Task's lock says it is there.
#[tokio::test]
async fn a_task_another_tervin_resumed_since_the_approval_keeps_its_branch_and_checkout() {
    let Some(f) = Fixture::new() else { return };
    let second = f.waiting().await;
    let (checkout, target) = (f.worktree(&second), f.source());
    let before = git(&checkout, &["rev-parse", "HEAD"]);
    let Some(other) = OtherTervin::holding(&f.board, &second.id) else {
        return;
    };
    let ended = f.next().await;
    assert!(
        !ended.merged && ended.said.contains("Another Tervin"),
        "{}",
        ended.said
    );
    assert_eq!(git(&checkout, &["rev-parse", "HEAD"]), before);
    assert_eq!(f.source(), target);
    drop(other);
    let ended = f.next().await;
    assert!(ended.merged, "{}", ended.said);
}

#[tokio::test]
async fn a_later_run_of_the_checks_is_not_drawn_as_what_stopped_the_merge() {
    let Some(f) = Fixture::new() else { return };
    let second = f.waiting().await;
    let flag = f.dir.path().join("flag");
    f.check_with(&format!("sh -c '[ -e {} ]'", flag.display()));
    assert!(!f.next().await.merged);
    assert_eq!(f.queue().rows[0].checks[0].result, GateResult::Fail);
    std::fs::write(&flag, "").unwrap();
    gates::run(&f.checks(), &second.id).unwrap();
    let row = &f.queue().rows[0];
    assert!(row.checks.is_empty(), "{:?}", row.checks);
    assert!(row.reason.as_ref().unwrap().contains("did not pass"));
}

/// A session that runs, for a Thread somebody resumed. Nothing here is asked more than that.
struct Resumed;

#[async_trait::async_trait]
impl agent_runtime::AgentSession for Resumed {
    async fn send_input(
        &self,
        _content: String,
        _attachments: Vec<agent_runtime::Attachment>,
    ) -> Result<agent_runtime::runtime::Sent, agent_runtime::RuntimeError> {
        unreachable!("the queue sends a Thread nothing")
    }
    async fn interrupt(&self) -> Result<(), agent_runtime::RuntimeError> {
        unreachable!("the queue stops no Thread")
    }
    async fn set_permission_mode(&self, _mode: &str) -> Result<(), agent_runtime::RuntimeError> {
        unreachable!("the queue changes no Thread")
    }
    async fn shutdown(&self) -> Result<(), agent_runtime::RuntimeError> {
        unreachable!("the queue stops no Thread")
    }
    fn session_metadata(&self) -> agent_runtime::SessionMetadata {
        Default::default()
    }
    fn permissions(&self) -> agent_runtime::PermissionState {
        unreachable!("not read here")
    }
    fn diagnostics(&self) -> Vec<agent_runtime::runtime::RuntimeDiagnostic> {
        Vec::new()
    }
    fn capabilities(&self) -> tervin_core::Capabilities {
        tervin_core::Capabilities::unknown(tervin_core::Tier::Structured)
    }
    fn is_running(&self) -> bool {
        true
    }
}

/// A session open in `dir`, and a `cb` that answers `check-stop` with the shell line `answer`,
/// noting the commit it was asked about and its arguments. What is under test is what the queue does
/// with each answer; `circuit_breaker_contract.rs` holds the real tool to them.
#[cfg(unix)]
fn session(f: &Fixture, dir: &Path, answer: &str) -> merge_queue::FindBreaker {
    use std::os::unix::fs::PermissionsExt;
    let exclude = f.root().join(".git/info/exclude");
    std::fs::create_dir_all(exclude.parent().unwrap()).unwrap();
    std::fs::write(exclude, ".claude/\n").unwrap();
    let open = dir.join(".claude/circuit-breaker");
    std::fs::create_dir_all(&open).unwrap();
    std::fs::write(open.join("state.json"), "{}").unwrap();
    let tool = f.dir.path().join("tool");
    std::fs::create_dir_all(tool.join("bin")).unwrap();
    std::fs::write(tool.join("package.json"), r#"{"name":"circuit-breaker"}"#).unwrap();
    let cb = tool.join("bin/cb");
    let status =
        r#"{"state":"VERIFY","verification":{"gates":{"reproduction":{"result":"unknown"}}}}"#;
    std::fs::write(
        &cb,
        format!(
            "#!/bin/sh\nif [ \"$1\" = status ]; then echo '{status}'; exit 0; fi\n\
             echo \"$(git rev-parse HEAD) $(pwd -P) $*\" >> '{}'\n{answer}\n",
            f.dir.path().join("asked").display()
        ),
    )
    .unwrap();
    std::fs::set_permissions(&cb, std::fs::Permissions::from_mode(0o755)).unwrap();
    Arc::new(move || tervin_app::circuit_breaker::Breaker::at(&cb))
}

#[cfg(unix)]
const HONEST: &str = "echo 'unverified, and the report says so'; exit 0";

#[cfg(unix)]
impl Fixture {
    async fn next_with(&self, find: &merge_queue::FindBreaker) -> merge_queue::Ended {
        merge_queue::step(&self.host(), self.checks(), find.clone())
            .await
            .unwrap()
            .unwrap()
    }

    /// What `cb check-stop` was asked, one line a time.
    fn asked(&self) -> Vec<String> {
        let asked = std::fs::read_to_string(self.dir.path().join("asked")).unwrap_or_default();
        asked.lines().map(str::to_string).collect()
    }
}

#[cfg(unix)]
#[tokio::test]
async fn an_unsupported_session_stops_the_queue_and_nothing_is_merged() {
    let Some(f) = Fixture::new() else { return };
    let task = f.waiting().await;
    let (root, worktree) = (f.root(), f.worktree(&task));
    let (main, tip) = (f.git.head_commit(&root), f.git.head_commit(&worktree));
    for (answer, why) in [
        (
            "printf 'verification is incomplete:\\n  - unit is fail\\n'; exit 2",
            "unsupported: unit is fail.",
        ),
        // An answer without its reason is still that answer.
        (
            "exit 2",
            "unsupported: `cb check-stop` exited 2 and gave no reason.",
        ),
    ] {
        let ended = f.next_with(&session(&f, &worktree, answer)).await;
        assert!(!ended.merged, "{}", ended.said);
        assert_eq!(f.git.head_commit(&root), main);
        assert_eq!(f.git.head_commit(&worktree), tip);
        assert_eq!(git(&worktree, &["status", "--porcelain"]), "");
        assert_eq!(f.status(&task), TaskStatus::InReview);
        let row = &f.queue().rows[0];
        assert_eq!(row.state, MergeState::Stopped);
        let reason = row.reason.as_deref().unwrap();
        assert!(
            reason.starts_with("circuit-breaker's session") && reason.contains(why),
            "{reason}"
        );
        assert_eq!(row.breaker, None, "said once, as the reason");
    }
}

#[cfg(unix)]
#[tokio::test]
async fn an_honest_unknown_is_shown_and_neither_stops_the_queue_nor_skips_a_check() {
    let Some(f) = Fixture::new() else { return };
    let task = f.waiting().await;
    let approved = f.git.head_commit(&f.worktree(&task)).unwrap();
    f.check_with("sh -c 'exit 1'");
    let find = session(&f, &f.worktree(&task), HONEST);
    let ended = f.next_with(&find).await;
    assert!(!ended.merged, "the project's own check still stops it");
    assert!(f.asked()[0].starts_with(&approved), "{:?}", f.asked());
    let words = "honestly unverified: reproduction, and the report says so";
    assert_eq!(f.queue().rows[0].breaker.as_deref(), Some(words));

    f.check_with("sh -c 'exit 0'");
    let ended = f.next_with(&find).await;
    assert!(ended.merged, "{}", ended.said);
    let last = format!("circuit-breaker, asked before the merge: {words}.");
    assert!(ended.said.ends_with(&last), "{}", ended.said);
}

#[cfg(unix)]
#[tokio::test]
async fn an_answer_about_one_approval_is_not_shown_on_the_next() {
    let Some(f) = Fixture::new() else { return };
    let task = f.waiting().await;
    f.check_with("sh -c 'exit 1'");
    let find = session(&f, &f.worktree(&task), HONEST);
    f.next_with(&find).await;
    assert!(f.queue().rows[0].breaker.is_some());

    commit(&f.worktree(&task), "more", "more\n", "another tree");
    // So its branch is behind, and the approval waits rather than merging at once.
    commit(&f.root(), "other", "other\n", "main moved");
    assert_eq!(f.approve(&task).await, TaskStatus::InReview);
    let row = &f.queue().rows[0];
    assert_eq!(row.state, MergeState::Queued);
    assert_eq!(row.breaker, None);
}

#[cfg(unix)]
#[tokio::test]
async fn a_commit_made_while_circuit_breaker_was_asked_is_not_merged() {
    let Some(f) = Fixture::new() else { return };
    let task = f.waiting().await;
    let unread = "git -c user.name=t -c user.email=t@localhost commit -q --allow-empty -m unread";
    let find = session(&f, &f.worktree(&task), &format!("{unread}\n{HONEST}"));
    let ended = f.next_with(&find).await;
    assert!(!ended.merged, "{}", ended.said);
    assert!(
        ended.said.contains("moved since it was approved"),
        "{}",
        ended.said
    );
    assert_eq!(f.subjects(), 2, "main holds the first Task and no more");
}

#[cfg(unix)]
#[tokio::test]
async fn a_session_is_read_where_the_agent_works_and_never_from_above_its_checkout() {
    let Some(f) = Fixture::new() else { return };
    let task = f.waiting().await;
    // A session above the checkout is about other work, so `cb` is not looked for.
    session(&f, f.dir.path(), "exit 2");
    f.check_with("sh -c 'exit 1'");
    assert!(!f.next().await.merged);
    assert!(f.asked().is_empty());

    let inside = f.worktree(&task).join("packages");
    let find = session(&f, &inside, "exit 2");
    let thread = task.thread_id.as_ref().unwrap();
    f.worktrees.write().get_mut(thread).unwrap().cwd = inside.clone();
    assert!(!f.next_with(&find).await.merged);
    let at = format!(" {} check-stop", inside.display());
    assert!(f.asked()[0].contains(&at), "{:?}", f.asked());
}

#[cfg(unix)]
#[tokio::test]
async fn circuit_breaker_is_given_the_agents_own_last_words_and_not_a_subagents() {
    let Some(f) = Fixture::new() else { return };
    let task = f.waiting().await;
    let say = |text: &str, is_reasoning, parent: Option<&str>| {
        let mut event = tervin_core::TervinEvent::new(
            tervin_core::thread::AgentIdentity::tervin(),
            text,
            tervin_core::EventPayload::AgentMessage {
                text: text.into(),
                is_reasoning,
                parent_tool_use_id: parent.map(str::to_string),
            },
        );
        event.thread_id = task.thread_id.clone();
        f.recorder.rows().store.append_event(&event, None).unwrap();
    };
    say("the root's report", false, None);
    say("a subagent's words", false, Some("toolu_1"));
    say("a thought", true, None);
    let find = session(&f, &f.worktree(&task), HONEST);
    assert!(f.next_with(&find).await.merged);
    assert!(
        f.asked()[0].ends_with("--message  the root's report"),
        "{:?}",
        f.asked()
    );
}

#[cfg(unix)]
#[tokio::test]
async fn a_session_that_could_not_be_read_is_said_and_does_not_stop_the_queue() {
    let Some(f) = Fixture::new() else { return };
    let task = f.waiting().await;
    session(&f, &f.worktree(&task), HONEST);
    let ended = f
        .next_with(&(Arc::new(|| Err("`cb` was not found.".into())) as merge_queue::FindBreaker))
        .await;
    assert!(ended.merged, "{}", ended.said);
    let last = "not read: `cb` was not found.";
    assert!(ended.said.ends_with(last), "{}", ended.said);
}

impl Fixture {
    /// A review-voice review of `head` against `merge_base` that ended as `over` says, kept as the
    /// command keeps one. The report is in 1.30.0's shape (`tests/review_voice_store.rs` runs the
    /// real bundle).
    fn reviewed(
        &self,
        task: &Task,
        head: &str,
        merge_base: &str,
        findings: serde_json::Value,
        over: impl FnOnce(&mut Reviewed),
    ) -> Option<String> {
        let sheet = Sheet {
            id: "sheet".into(),
            command: "review-voice review".into(),
            version: "1.30.0".into(),
            claude: "/nowhere/claude".into(),
            claude_config_dir: None,
            repository: "local/project".into(),
            base: "main".into(),
            merge_base: merge_base.into(),
            head: head.into(),
            diff: String::new(),
            reviewed: vec!["source".into()],
            left_out: vec![],
            conventions: vec![],
            unread: vec![],
            store: "/nowhere".into(),
        };
        let report = serde_json::json!({
            "exitCode": 0, "runId": "rv-1", "head": head, "findings": findings, "held": [],
        });
        let mut done = Reviewed {
            output: Output {
                exit: Some(0),
                stdout: report.to_string(),
                ..Output::default()
            },
            as_shown: Some(true),
            ledger: None,
            kept: None,
        };
        over(&mut done);
        let store = &self.recorder.rows().store;
        review_voice_run::keep(&self.board, store, &task.id, &sheet, &done)
    }

    fn hook(&self, name: &str, body: &str) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let hook = self.root().join(".git/hooks").join(name);
        std::fs::create_dir_all(hook.parent().unwrap()).unwrap();
        std::fs::write(&hook, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();
        hook
    }

    fn tip(&self, task: &Task) -> String {
        self.git.head_commit(&self.worktree(task)).unwrap()
    }

    fn base_of(&self, task: &Task) -> String {
        self.git
            .merge_base(&self.root(), "main", &self.tip(task))
            .unwrap()
    }
}

#[tokio::test]
async fn with_no_review_on_record_the_step_says_so_starts_none_and_runs_the_next_check() {
    let Some(f) = Fixture::new() else { return };
    let task = f.waiting().await;
    let tip = f.tip(&task);
    f.check_with("sh -c 'exit 1'");
    let ended = f.next().await;
    assert!(ended.said.contains("exit 1"), "{}", ended.said);
    let none = format!(
        "no whole review of the approved commit {} is on record, and the queue starts none",
        &tip[..8]
    );
    assert_eq!(f.queue().rows[0].voice.as_deref(), Some(none.as_str()));
    let store = &f.recorder.rows().store;
    let ran = store.list_runs(None, None, 100, None).unwrap();
    assert!(
        ran.iter().all(|run| !run.run.intent.contains("review")),
        "a review is billed, and nobody pressed for one"
    );

    f.check_with("sh -c 'exit 0'");
    let ended = f.next().await;
    assert!(ended.merged, "{}", ended.said);
    assert!(ended.said.contains(&none), "{}", ended.said);
}

#[tokio::test]
async fn a_blocking_finding_on_the_approved_commit_stops_the_merge_until_it_is_dropped() {
    let Some(f) = Fixture::new() else { return };
    let task = f.waiting().await;
    let (tip, base, main) = (f.tip(&task), f.base_of(&task), f.git.head_commit(&f.root()));
    let found = serde_json::json!([
        {"findingId": "rv_01", "severity": "minor", "path": "source", "line": 1, "text": "a nit"},
        {"findingId": "rv_02", "severity": "blocking", "path": "source", "line": 7, "text": "wrong"},
    ]);
    let kept = f.reviewed(&task, &tip, &base, found, |_| {}).unwrap();
    assert!(kept.starts_with("The 2 findings are kept"), "{kept}");

    let ended = f.next().await;
    assert!(!ended.merged, "{}", ended.said);
    assert!(ended.said.contains("at source:7."), "{}", ended.said);
    assert_eq!(f.git.head_commit(&f.root()), main);
    assert_eq!(f.tip(&task), tip, "it stopped before the rebase");
    assert_eq!(f.queue().rows[0].voice, None, "said once, as the reason");

    let blocking = &f.board.findings(&task.id).unwrap()[0];
    f.board
        .judge_finding(
            &task.id,
            &blocking.id,
            FindingState::Dropped,
            "person",
            tervin_core::now(),
        )
        .unwrap();
    let ended = f.next().await;
    assert!(ended.merged, "{}", ended.said);
    let said = format!(
        "its review of the approved commit {}, before the merge, raised 2 findings, none a blocking one that stands",
        &tip[..8]
    );
    assert!(ended.said.contains(&said), "{}", ended.said);
}

#[tokio::test]
async fn a_review_of_other_commits_is_never_drawn_as_one_of_the_approved_work() {
    let Some(f) = Fixture::new() else { return };
    let task = f.task_from("HEAD", "One", "seven", "SEVEN");
    let (first, base) = (f.tip(&task), f.base_of(&task));
    commit(&f.worktree(&task), "more", "more\n", "a second commit");
    let tip = f.tip(&task);
    commit(&f.root(), "other", "other\n", "main moved");
    assert_eq!(f.approve(&task).await, TaskStatus::InReview);
    f.check_with("sh -c 'exit 1'");
    let none = serde_json::json!([]);
    let voice = || f.queue().rows[0].voice.clone().unwrap();

    f.reviewed(&task, &first, &base, none.clone(), |_| {});
    f.next().await;
    let said = voice();
    assert!(
        said.starts_with("no whole review") && said.ends_with(&first[..8]),
        "{said}"
    );

    // Main had moved, so the step above left the branch rebased: what was approved is still found.
    let rebased = f.tip(&task);
    assert_ne!(rebased, tip, "the test needs a rebase");
    // Against the branch's own first commit, so that commit was not read.
    f.reviewed(&task, &tip, &first, none.clone(), |_| {});
    f.next().await;
    let said = voice();
    assert!(
        said.contains(&format!("of only what changed since {}", &first[..8])),
        "{said}"
    );

    f.reviewed(&task, &tip, &base, none.clone(), |_| {});
    f.next().await;
    let said = voice();
    assert!(
        said.ends_with("raised no finding") && !said.contains("only"),
        "{said}"
    );

    // The branch as the queue left it is what a person can review now.
    f.reviewed(&task, &rebased, &f.base_of(&task), none, |_| {});
    f.next().await;
    let said = voice();
    assert!(
        said.starts_with(&format!(
            "its review of {}, which the rebase made",
            &rebased[..8]
        )),
        "{said}"
    );

    // A review of the approved commit that ends after the rebase still stops the merge.
    let found = serde_json::json!([
        {"findingId": "rv_01", "severity": "blocking", "path": "source", "line": 7, "text": "wrong"},
    ]);
    f.reviewed(&task, &tip, &base, found, |_| {});
    let ended = f.next().await;
    assert!(ended.said.contains("at source:7."), "{}", ended.said);
}

#[tokio::test]
async fn a_review_that_did_not_end_whole_keeps_nothing() {
    let Some(f) = Fixture::new() else { return };
    let task = f.waiting().await;
    let (tip, base) = (f.tip(&task), f.base_of(&task));
    let found = serde_json::json!([
        {"findingId": "rv_01", "severity": "blocking", "path": "source", "line": 7, "text": "wrong"},
    ]);
    let cases: [fn(&mut Reviewed); 8] = [
        |done| done.output.stdout = done.output.stdout.replace("held", "other"),
        |done| {
            done.output.stdout = done
                .output
                .stdout
                .replace("\"exitCode\":0", "\"exitCode\":2")
        },
        |done| {
            done.output.stdout = done
                .output
                .stdout
                .replace("\"held\"", "\"error\":\"x\",\"held\"")
        },
        |done| done.output.exit = Some(7),
        |done| done.output.stopped_after_secs = Some(9),
        |done| done.output.problem = Some("a pipe was cut".into()),
        |done| done.as_shown = Some(false),
        |done| done.as_shown = None,
    ];
    for case in cases {
        assert_eq!(f.reviewed(&task, &tip, &base, found.clone(), case), None);
    }
    assert!(f.board.findings(&task.id).unwrap().is_empty());
    let ended = f.next().await;
    assert!(ended.said.contains("no whole review"), "{}", ended.said);
}

fn found(severity: &str, line: usize) -> serde_json::Value {
    serde_json::json!({
        "findingId": "rv", "severity": severity, "path": "source", "line": line, "text": "words",
    })
}

#[tokio::test]
async fn a_blocking_finding_past_the_ones_a_task_keeps_still_stops_the_merge() {
    let Some(f) = Fixture::new() else { return };
    let task = f.waiting().await;
    let (tip, base) = (f.tip(&task), f.base_of(&task));
    let mut many: Vec<_> = (1..=100).map(|line| found("minor", line)).collect();
    many.push(found("blocking", 7));
    f.reviewed(&task, &tip, &base, many.into(), |_| {});
    let ended = f.next().await;
    assert!(
        !ended.merged && ended.said.contains("at source:7."),
        "{}",
        ended.said
    );

    // Every one it keeps dropped, and one more that nobody could drop.
    let Some(f) = Fixture::new() else { return };
    let task = f.waiting().await;
    let (tip, base) = (f.tip(&task), f.base_of(&task));
    let many: Vec<_> = (1..=101).map(|line| found("blocking", line)).collect();
    f.reviewed(&task, &tip, &base, many.into(), |_| {});
    for kept in f.board.findings(&task.id).unwrap() {
        let (dropped, now) = (FindingState::Dropped, tervin_core::now());
        f.board
            .judge_finding(&task.id, &kept.id, dropped, "person", now)
            .unwrap();
    }
    let ended = f.next().await;
    assert!(
        !ended.merged && ended.said.contains("1 more blocking"),
        "{}",
        ended.said
    );
}

#[tokio::test]
async fn a_review_that_ends_while_the_checks_run_still_stops_the_merge() {
    let Some(f) = Fixture::new() else { return };
    let task = f.waiting().await;
    let (tip, base, main) = (f.tip(&task), f.base_of(&task), f.git.head_commit(&f.root()));
    let dir = tempfile::tempdir().unwrap();
    let (at, go) = (dir.path().join("at"), dir.path().join("go"));
    f.check_with(&format!(
        "sh -c 'touch {}; while [ ! -e {} ]; do sleep 0.05; done'",
        at.display(),
        go.display()
    ));
    let review = async {
        while !at.exists() {
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
        f.reviewed(
            &task,
            &tip,
            &base,
            serde_json::json!([found("blocking", 7)]),
            |_| {},
        );
        std::fs::write(&go, "").unwrap();
    };
    let (ended, ()) = tokio::join!(f.next(), review);
    assert!(
        !ended.merged && ended.said.contains("at source:7."),
        "{}",
        ended.said
    );
    assert_eq!(f.git.head_commit(&f.root()), main);
    assert_eq!(
        f.queue().rows[0].voice,
        None,
        "the earlier words are not left"
    );
}

#[tokio::test]
async fn a_review_of_the_commit_that_lands_made_while_the_checks_run_stops_the_merge() {
    let Some(f) = Fixture::new() else { return };
    let task = f.waiting().await;
    let main = f.git.head_commit(&f.root());
    f.check_that_waits("", "");
    let review = async {
        f.started().await;
        // The branch is one commit by now, which is neither the approved one nor its rebase.
        let landing = f.tip(&task);
        let finding = serde_json::json!([found("blocking", 7)]);
        f.reviewed(&task, &landing, &f.base_of(&task), finding, |_| {});
        f.go();
    };
    let (ended, ()) = tokio::join!(f.next(), review);
    assert!(
        !ended.merged && ended.said.contains("at source:7."),
        "{}",
        ended.said
    );
    // Pressed again, the branch is made another commit, and the finding still stands.
    let ended = f.next().await;
    assert!(!ended.merged, "{}", ended.said);
    assert_eq!(f.git.head_commit(&f.root()), main);
}

/// The board is held by another writer from the moment the checks have passed, so the landing waits
/// on it after its last look at the reviews, and that writer keeps the finding meanwhile.
#[tokio::test]
async fn a_review_that_ends_between_the_last_look_and_the_merge_still_stops_it() {
    let Some(f) = Fixture::new() else { return };
    let task = f.waiting().await;
    let (tip, base, main) = (f.tip(&task), f.base_of(&task), f.git.head_commit(&f.root()));
    f.check_with("sh -c 'exit 0'");
    // Of another commit, which stops nothing until the writer says it is of the approved one.
    let finding = serde_json::json!([found("blocking", 7)]);
    f.reviewed(&task, &base, &base, finding, |_| {});

    let (board, file) = (f.board.clone(), f.dir.path().join("board.sqlite3"));
    let (id, held) = (task.id.clone(), std::sync::atomic::AtomicBool::new(false));
    let mut checks = f.checks();
    checks.changed = Box::new(move || {
        let passed = board.task_gates(&id).unwrap();
        if passed.iter().all(|gate| gate.result != GateResult::Pass)
            || held.swap(true, std::sync::atomic::Ordering::SeqCst)
        {
            return;
        }
        let writer = rusqlite::Connection::open(&file).unwrap();
        writer.execute_batch("BEGIN IMMEDIATE").unwrap();
        let tip = tip.clone();
        std::thread::spawn(move || {
            // Past the last look, and inside the five seconds the board waits for a writer.
            std::thread::sleep(std::time::Duration::from_secs(2));
            writer
                .execute("UPDATE findings SET head = ?1", [tip])
                .unwrap();
            writer.execute_batch("COMMIT").unwrap();
        });
    });
    let ended = merge_queue::step(&f.host(), checks, no_cb())
        .await
        .unwrap()
        .unwrap();
    assert!(
        !ended.merged && ended.said.contains("at source:7."),
        "{}",
        ended.said
    );
    assert_eq!(f.git.head_commit(&f.root()), main);
    assert_eq!(f.status(&task), TaskStatus::InReview);
    assert_eq!(f.queue().rows[0].voice, None, "said once, as the reason");
}

#[tokio::test]
async fn a_squash_that_fails_after_the_rebase_does_not_lose_the_approved_commit() {
    let Some(f) = Fixture::new() else { return };
    let task = f.waiting().await;
    let (tip, base) = (f.tip(&task), f.base_of(&task));
    commit(&f.root(), "other", "other\n", "main moved");
    let hook = f.hook("pre-commit", "exit 1");
    let ended = f.next().await;
    assert!(
        ended.said.contains("could not be made one"),
        "{}",
        ended.said
    );
    assert_ne!(f.tip(&task), tip, "the test needs a rebase");
    std::fs::remove_file(&hook).unwrap();

    f.reviewed(
        &task,
        &tip,
        &base,
        serde_json::json!([found("blocking", 7)]),
        |_| {},
    );
    let ended = f.next().await;
    assert!(
        !ended.merged && ended.said.contains("at source:7."),
        "{}",
        ended.said
    );

    // Approved again as it is now, it is another approval, of another commit.
    commit(&f.root(), "third", "third\n", "main moved again");
    let task = f.board.task(&task.id).unwrap().unwrap();
    assert_eq!(f.approve(&task).await, TaskStatus::InReview);
    let ended = f.next().await;
    assert!(ended.merged, "{}", ended.said);
    assert!(ended.said.contains("the last was of"), "{}", ended.said);
}

#[tokio::test]
async fn a_review_against_an_older_commit_names_what_it_read_from() {
    let Some(f) = Fixture::new() else { return };
    let older = f.git.head_commit(&f.root()).unwrap();
    commit(&f.root(), "other", "other\n", "before the branch");
    let task = f.waiting().await;
    let tip = f.tip(&task);
    f.reviewed(&task, &tip, &older, serde_json::json!([]), |_| {});
    let ended = f.next().await;
    let said = format!("of only what changed since {}", &older[..8]);
    assert!(ended.merged && ended.said.contains(&said), "{}", ended.said);
}

#[tokio::test]
async fn findings_that_cannot_be_read_are_said_and_are_not_called_a_blocking_one() {
    let Some(f) = Fixture::new() else { return };
    let task = f.waiting().await;
    let (tip, base) = (f.tip(&task), f.base_of(&task));
    f.reviewed(
        &task,
        &tip,
        &base,
        serde_json::json!([found("minor", 1)]),
        |_| {},
    );
    rusqlite::Connection::open(f.dir.path().join("board.sqlite3"))
        .unwrap()
        .execute("UPDATE findings SET finding = '{}'", [])
        .unwrap();
    let ended = f.next().await;
    assert!(
        ended.merged && ended.said.contains("review-voice: not read"),
        "{}",
        ended.said
    );
}

/// `task` as a run on a host leaves it. No host key was recorded, so nothing here connects.
fn on_a_host(f: &Fixture, task: &Task) {
    let run = tervin_work::RemoteRun {
        alias: "build-box".into(),
        repo: "/srv/app".into(),
        worktree: "/srv/app/.git/tervin-worktrees/run".into(),
        session: "run".into(),
        host_key_fingerprint: None,
        last_seen_at: None,
    };
    f.board.set_task_remote(&task.id, &run).unwrap();
}

#[tokio::test]
async fn a_queued_merge_of_a_run_on_a_host_goes_on_to_its_worktree_there() {
    let Some(f) = Fixture::new() else { return };
    let second = f.waiting().await;
    on_a_host(&f, &second);
    let ended = f.next().await;
    assert!(ended.merged, "{}", ended.said);
    assert_eq!(f.status(&second), TaskStatus::Done);
    // Asked for, and what stopped it is said rather than dropped.
    assert!(
        ended.said.contains("on its host") && ended.said.contains("build-box"),
        "{}",
        ended.said
    );
}

#[tokio::test]
async fn an_approve_of_work_still_on_its_host_says_to_fetch_it_and_changes_nothing() {
    let Some(f) = Fixture::new() else { return };
    let mut task = f.task("First", "one", "ONE");
    task.worktree = None;
    f.board.update_task(&task).unwrap();
    on_a_host(&f, &task);
    let refused = f.decide(&task, Verdict::Approve, None).await.unwrap_err();
    assert!(
        refused.message.contains("build-box") && refused.message.contains("Fetch branch"),
        "{}",
        refused.message
    );
    assert_eq!(f.status(&task), TaskStatus::InReview);
    assert!(f.board.verdicts(&task.id).unwrap().is_empty());
    assert!(f.queue().rows.is_empty());
}

#[tokio::test]
async fn what_github_merged_is_approved_without_fetching_it_from_the_host() {
    let Some(f) = Fixture::new() else { return };
    let mut task = f.task("First", "one", "ONE");
    task.worktree = None;
    f.board.update_task(&task).unwrap();
    on_a_host(&f, &task);
    let pull = tervin_work::TaskPullRequest {
        number: 7,
        url: "https://github.com/owner/repo/pull/7".into(),
        state: tervin_work::PullRequestState::Merged,
    };
    f.board.note_pull_request(&task.id, Some(&pull)).unwrap();
    let shown = work::Shown::Merged { number: 7 };
    let approve = Verdict::Approve;
    let answer =
        work::give_verdict_on(f.host(), &task.id, None, approve, None, None, Some(&shown)).await;
    // No such host answers here, so its worktree is kept and that is said.
    if let Err(e) = answer {
        assert_eq!(e.code, "verdict_cleanup", "{}", e.message);
        assert!(e.message.contains("build-box"), "{}", e.message);
    }
    assert_eq!(f.status(&task), TaskStatus::Done);
}

#[tokio::test]
async fn a_send_back_or_reject_of_a_run_on_a_host_answers_that_it_was_not_stopped() {
    let Some(f) = Fixture::new() else { return };
    for (name, verdict) in [("one", Verdict::SendBack), ("two", Verdict::Reject)] {
        let mut task = f.task(name, name, "NEW");
        task.worktree = None;
        f.board.update_task(&task).unwrap();
        on_a_host(&f, &task);
        let decided = f.decide(&task, verdict, Some("No")).await.unwrap();
        let answer = work::verdict_answer(&f.board, decided, false).await;
        let said = serde_json::to_value(&answer).unwrap();
        // The Task as it always answered, and the sentence beside it.
        assert_eq!(said["id"], task.id.as_str());
        let run = said["host_run"].as_str().unwrap_or_default();
        assert!(
            run.contains("The run on build-box was not stopped")
                && run.contains("tmux kill-session -t '=run'"),
            "{run}"
        );
    }
}

#[tokio::test]
async fn an_archive_of_a_run_on_a_host_answers_that_it_was_not_stopped() {
    let Some(f) = Fixture::new() else { return };
    // The second keeps a checkout with work in it, which an archive answers with an error.
    for (name, dirty) in [("one", false), ("two", true)] {
        let task = f.task(name, name, "NEW");
        on_a_host(&f, &task);
        f.decide(&task, Verdict::Reject, Some("No")).await.unwrap();
        if dirty {
            std::fs::write(f.worktree(&task).join("unsaved"), "x").unwrap();
        }
        let said = match work::archive_answer(f.host(), &task.id).await {
            Ok(answer) => {
                assert!(!dirty);
                let said = serde_json::to_value(&answer).unwrap();
                assert_eq!(said["task"]["id"], task.id.as_str());
                said["host_run"].as_str().unwrap_or_default().to_string()
            }
            Err(e) => {
                assert!(dirty, "{}", e.message);
                e.message
            }
        };
        let now = f.board.task(&task.id).unwrap().unwrap();
        assert!(now.archived_at.is_some());
        assert!(
            said.contains("The run on build-box was not stopped")
                && said.contains("tmux kill-session -t '=run'"),
            "{said}"
        );
    }
}

/// What a formatter's hook does: it rewrites a file, adds one, and stages both.
const FORMATS: &str = "sed 's/SEVEN/Seven/' source > .new && cat .new > source && rm .new
echo made > made && git add source made";

/// The step stopped for a hook's change, and everything but the row is as it was.
fn stopped_for_a_hook(f: &Fixture, task: &Task, ended: &merge_queue::Ended, main: &str) {
    assert!(!ended.merged, "{}", ended.said);
    for words in [
        "commit hook changed",
        "approve it again",
        "Nothing was merged",
    ] {
        assert!(ended.said.contains(words), "{}", ended.said);
    }
    assert_eq!(git(&f.root(), &["rev-parse", "main"]), main);
    assert_eq!(git(&f.root(), &["status", "--porcelain"]), "");
    let row = &f.queue().rows[0];
    assert_eq!(row.state, MergeState::Stopped);
    assert!(ended.said.contains(row.reason.as_ref().unwrap()));
    assert_eq!(f.status(task), TaskStatus::InReview);
    assert!(f.board.verdicts(&task.id).unwrap().is_empty());
    let worktree = f.worktree(task);
    assert_eq!(git(&worktree, &["status", "--porcelain"]), "");
    assert!(!worktree.join("made").exists());
    let source = std::fs::read_to_string(worktree.join("source")).unwrap();
    assert!(source.contains("SEVEN"), "{source}");
    assert_eq!(
        git(&worktree, &["log", "-1", "--format=%s"]),
        "Second",
        "its own commit, and not the queue's"
    );
}

#[tokio::test]
async fn a_commit_hook_that_changes_the_files_stops_the_queue_until_the_branch_holds_them() {
    // A hook that stages, and one that rewrites the commit once it is made.
    for (name, body) in [
        ("pre-commit", FORMATS.to_string()),
        (
            "post-commit",
            format!(
                "[ -n \"$IN\" ] && exit; export IN=1\n{FORMATS} && git commit -q --amend --no-edit"
            ),
        ),
    ] {
        let Some(f) = Fixture::new() else { return };
        let task = f.waiting().await;
        let main = git(&f.root(), &["rev-parse", "main"]);
        // Rebased first, so only the queue's own commit is left for the hook.
        git(&f.worktree(&task), &["rebase", "main"]);
        commit(&f.worktree(&task), "note", "note\n", "Second");
        f.sql("DELETE FROM merge_queue");
        commit(&f.root(), "other", "other\n", "main moved");
        let task = f.board.task(&task.id).unwrap().unwrap();
        assert_eq!(f.approve(&task).await, TaskStatus::InReview);
        git(&f.root(), &["reset", "--hard", &main]);
        let ran = f.dir.path().join("ran");
        f.check_with(&format!("sh -c 'touch {}'", ran.display()));
        f.hook(name, &body);

        let tip = f.tip(&task);
        let ended = f.next().await;
        stopped_for_a_hook(&f, &task, &ended, &main);
        assert!(ended.said.contains("made and source"), "{}", ended.said);
        assert_eq!(f.tip(&task), tip);
        assert!(!ran.exists(), "a check ran on what cannot land");
        // What the hook wrote is where the sentence says it is.
        let kept = ended.said.split("commit ").last().unwrap();
        let kept = kept.trim_end_matches('.');
        assert_eq!(git(&f.root(), &["show", &format!("{kept}:made")]), "made");

        // Asked again with nothing changed, it is the same answer.
        stopped_for_a_hook(&f, &task, &f.next().await, &main);

        // The person does what it says, and the target has moved meanwhile.
        let worktree = f.worktree(&task);
        git(&worktree, &["checkout", kept, "--", "made", "source"]);
        git(&worktree, &["commit", "-m", "What the hook wants"]);
        commit(&f.root(), "other", "other\n", "main moved");
        assert_eq!(f.approve(&task).await, TaskStatus::InReview);
        let ended = f.next().await;
        assert!(ended.merged, "{name}: {}", ended.said);
        assert_eq!(f.status(&task), TaskStatus::Done);
        assert!(f.source().contains("Seven"));
    }
}

#[tokio::test]
async fn a_hook_that_changes_the_files_during_the_rebase_stops_the_queue_too() {
    for (name, body) in [
        ("prepare-commit-msg", FORMATS.to_string()),
        (
            "post-commit",
            format!(
                "[ -n \"$IN\" ] && exit; export IN=1\n{FORMATS} && git commit -q --amend --no-edit"
            ),
        ),
        (
            "post-rewrite",
            format!("[ $1 = rebase ] || exit 0\n{FORMATS} && git commit -q --amend --no-edit"),
        ),
    ] {
        let Some(f) = Fixture::new() else { return };
        let task = f.waiting().await;
        // Two commits, so what is staged during the first is in the second.
        commit(&f.worktree(&task), "note", "note\n", "Second");
        assert_eq!(f.approve(&task).await, TaskStatus::InReview);
        let (tip, main) = (f.tip(&task), git(&f.root(), &["rev-parse", "main"]));
        f.hook(name, &body);
        let ended = f.next().await;
        stopped_for_a_hook(&f, &task, &ended, &main);
        assert_eq!(f.tip(&task), tip, "{name}: the branch is where it was");

        let worktree = f.worktree(&task);
        let source = std::fs::read_to_string(worktree.join("source")).unwrap();
        std::fs::write(worktree.join("made"), "made\n").unwrap();
        git(&worktree, &["add", "made"]);
        let hooked = source.replace("SEVEN", "Seven");
        commit(&worktree, "source", &hooked, "What the hook wants");
        assert_eq!(f.approve(&task).await, TaskStatus::InReview);
        let ended = f.next().await;
        assert!(ended.merged, "{name}: {}", ended.said);
        assert!(f.source().contains("Seven"));
        assert!(f.root().join("made").exists());
    }
}

#[tokio::test]
async fn a_hook_that_only_rewrites_the_message_does_not_stop_the_queue() {
    let Some(f) = Fixture::new() else { return };
    let task = f.waiting().await;
    f.hook("prepare-commit-msg", "echo 'Ticket: ABC-1' >> \"$1\"");
    f.hook(
        "commit-msg",
        "echo 'Signed-off-by: A Person <a@localhost>' >> \"$1\"",
    );
    let ended = f.next().await;
    assert!(ended.merged, "{}", ended.said);
    assert_eq!(f.status(&task), TaskStatus::Done);
    let message = git(&f.root(), &["log", "-1", "--format=%B"]);
    assert!(
        message.contains("ABC-1") && message.contains("Signed-off-by"),
        "{message}"
    );
}

/// Several commits, one of them on the target already and one that renames what another changes.
#[tokio::test]
async fn a_rebase_no_hook_touched_is_never_taken_for_one() {
    let Some(f) = Fixture::new() else { return };
    let task = f.waiting().await;
    let worktree = f.worktree(&task);
    commit(&worktree, "shared", "same\n", "on the target too");
    git(&worktree, &["mv", "source", "moved"]);
    git(&worktree, &["commit", "-m", "renamed"]);
    let moved = std::fs::read_to_string(worktree.join("moved")).unwrap();
    commit(
        &worktree,
        "moved",
        &moved.replace("four", "FOUR"),
        "changed",
    );
    git(&worktree, &["commit", "--allow-empty", "-m", "empty"]);
    commit(&f.root(), "shared", "same\n", "the same change");
    let task = f.board.task(&task.id).unwrap().unwrap();
    assert_eq!(f.approve(&task).await, TaskStatus::InReview);
    let ended = f.next().await;
    assert!(ended.merged, "{}", ended.said);
    let landed = std::fs::read_to_string(f.root().join("moved")).unwrap();
    assert_eq!(
        landed,
        BASE.replace("one", "ONE")
            .replace("four", "FOUR")
            .replace("seven", "SEVEN")
    );
}

/// A step of an older Tervin left the commit a hook changed on the branch and on the row.
#[tokio::test]
async fn a_commit_a_hook_changed_in_an_earlier_step_is_not_taken_for_what_was_approved() {
    let Some(f) = Fixture::new() else { return };
    let task = f.waiting().await;
    let worktree = f.worktree(&task);
    let main = git(&f.root(), &["rev-parse", "main"]);
    git(&worktree, &["rebase", "main"]);
    commit(
        &worktree,
        "made",
        "made\n",
        "one commit, a hook's file in it",
    );
    git(&worktree, &["reset", "--soft", "main"]);
    git(&worktree, &["commit", "-m", "one commit"]);
    let landing = f.tip(&task);
    f.sql(&format!(
        "UPDATE merge_queue SET onto = '{main}', landing = '{landing}'"
    ));
    let ended = f.next().await;
    assert!(
        !ended.merged && ended.said.contains("approve it again"),
        "{}",
        ended.said
    );
    assert_eq!(git(&f.root(), &["rev-parse", "main"]), main);
}

// --- Tasks a person chose to merge together (#829) ---

use merge_queue::set;

impl Fixture {
    fn look(&self, tasks: &[&Task]) -> Result<set::SetLook, tervin_app::commands::CommandError> {
        let ids: Vec<_> = tasks.iter().map(|task| task.id.clone()).collect();
        set::look(
            &self.board,
            &self.git,
            &self.root(),
            &self.host().orbit,
            &ids,
        )
    }

    fn make(&self, tasks: &[&Task]) -> Result<(), tervin_app::commands::CommandError> {
        let ids: Vec<_> = tasks.iter().map(|task| task.id.clone()).collect();
        set::make(
            &self.board,
            &self.git,
            &self.root(),
            &self.host().orbit,
            &ids,
        )
    }

    fn take_apart(&self) -> Result<(), tervin_app::commands::CommandError> {
        let id = self.queue().sets.remove(0).id;
        set::take_apart(&self.board, &self.git, &self.root(), &id)
    }

    fn head(&self, at: &Path) -> String {
        git(at, &["rev-parse", "HEAD"])
    }

    /// Two Tasks in a set, both approved.
    async fn pair(&self, second: (&str, &str)) -> (Task, Task) {
        let a = self.task("A", "one", "ONE");
        let b = self.task("B", second.0, second.1);
        self.make(&[&a, &b]).unwrap();
        assert_eq!(self.approve(&a).await, TaskStatus::InReview);
        assert_eq!(self.approve(&b).await, TaskStatus::InReview);
        (a, b)
    }

    /// Nothing of the set reached main, and each Task is as it was approved.
    fn untouched(&self, main: &str, tasks: &[(&Task, &str)]) {
        assert_eq!(self.head(&self.root()), main);
        for (task, head) in tasks {
            assert_eq!(self.head(&self.worktree(task)), *head);
            assert_eq!(self.status(task), TaskStatus::InReview);
            assert!(self.board.verdicts(&task.id).unwrap().is_empty());
        }
        let listed = git(&self.root(), &["worktree", "list"]);
        assert_eq!(listed.lines().count(), 1 + tasks.len(), "{listed}");
    }
}

#[tokio::test]
async fn a_set_waits_for_every_member_holds_up_nobody_else_and_then_lands_in_one_move() {
    let Some(f) = Fixture::new() else { return };
    let (a, b) = (f.task("A", "one", "ONE"), f.task("B", "seven", "SEVEN"));
    f.make(&[&a, &b]).unwrap();
    // Its branch has main's newest commit and nothing is ahead, which is a merge at once for any
    // Task that is in no set.
    assert_eq!(f.approve(&a).await, TaskStatus::InReview);
    assert_eq!(f.source(), BASE);
    let view = f.queue();
    assert!(view.rows[0].waits);
    let approved: Vec<bool> = view.sets[0].tasks.iter().map(|t| t.approved).collect();
    assert_eq!(approved, [true, false]);
    let nothing = merge_queue::step(&f.host(), f.checks(), no_cb()).await;
    assert_eq!(nothing.unwrap(), None);

    let other = f.task("Other", "four", "FOUR");
    assert_eq!(f.approve(&other).await, TaskStatus::Done);

    assert_eq!(f.approve(&b).await, TaskStatus::InReview);
    let before = f.head(&f.root());
    let ended = f.next().await;
    assert!(ended.merged, "{}", ended.said);
    assert!(ended.key.contains(&a.key) && ended.key.contains(&b.key));
    let text = BASE.replace("one", "ONE").replace("four", "FOUR");
    assert_eq!(f.source(), text.replace("seven", "SEVEN"));
    assert_eq!(f.subjects(), 4, "each Task is one commit");
    let moves = git(&f.root(), &["reflog", "-2", "--format=%H", "main"]);
    assert_eq!(
        moves.lines().nth(1),
        Some(before.as_str()),
        "one move of main"
    );
    for task in [&a, &b] {
        assert_eq!(f.status(task), TaskStatus::Done);
        assert_eq!(f.board.verdicts(&task.id).unwrap().len(), 1);
        assert!(!f.worktree(task).exists());
        assert_eq!(f.runs(task).len(), 1);
    }
    assert!(f.queue().rows.is_empty() && f.queue().sets.is_empty());
    assert_eq!(git(&f.root(), &["worktree", "list"]).lines().count(), 1);
}

#[tokio::test]
async fn a_member_that_does_not_merge_after_the_others_stops_the_whole_set_and_is_named() {
    let Some(f) = Fixture::new() else { return };
    let main = f.head(&f.root());
    let (a, b) = f.pair(("one", "uno")).await;
    let heads = [f.head(&f.worktree(&a)), f.head(&f.worktree(&b))];
    let ended = f.next().await;
    assert!(!ended.merged);
    let words = format!("{} does not merge after main with {}", b.key, a.key);
    assert!(ended.said.contains(&words), "{}", ended.said);
    assert!(ended.said.contains("both changed source"), "{}", ended.said);
    f.untouched(&main, &[(&a, &heads[0]), (&b, &heads[1])]);
    let states: Vec<_> = f.queue().rows.iter().map(|row| row.state).collect();
    assert_eq!(states, [MergeState::Stopped; 2]);
    for task in [&a, &b] {
        let runs = f.runs(task);
        assert_eq!(runs.len(), 1);
        assert_eq!(runs[0].outcome, Outcome::Failed);
    }
}

#[tokio::test]
async fn members_that_only_break_each_other_are_stopped_by_the_checks_on_all_of_them_together() {
    let Some(f) = Fixture::new() else { return };
    f.check_with("sh -c '! { grep -q ONE source && grep -q SEVEN source; }'");
    let main = f.head(&f.root());
    let (a, b) = f.pair(("seven", "SEVEN")).await;
    let heads = [f.head(&f.worktree(&a)), f.head(&f.worktree(&b))];
    let ended = f.next().await;
    assert!(!ended.merged);
    assert!(ended.said.contains("together"), "{}", ended.said);
    f.untouched(&main, &[(&a, &heads[0]), (&b, &heads[1])]);
    let drawn = f.board.task_gates(&b.id).unwrap();
    assert!(drawn.is_empty(), "a failure of both is not drawn as B's");

    // Apart, each approval stands and merges on its own.
    f.take_apart().unwrap();
    let ended = f.next().await;
    assert!(ended.merged && ended.key == a.key, "{}", ended.said);
    assert!(
        !f.next().await.merged,
        "the second breaks what the first did"
    );
}

#[tokio::test]
async fn a_commit_hook_that_refuses_one_member_lands_none_of_the_set() {
    let Some(f) = Fixture::new() else { return };
    let main = f.head(&f.root());
    let (a, b) = f.pair(("seven", "SEVEN")).await;
    let heads = [f.head(&f.worktree(&a)), f.head(&f.worktree(&b))];
    f.hook("pre-commit", "! grep -q SEVEN source");
    let ended = f.next().await;
    assert!(
        !ended.merged && ended.said.contains(&b.key),
        "{}",
        ended.said
    );
    f.untouched(&main, &[(&a, &heads[0]), (&b, &heads[1])]);
}

#[tokio::test]
async fn a_send_back_or_a_commit_while_the_checks_run_lands_none_of_the_set() {
    for send_back in [true, false] {
        let Some(f) = Fixture::new() else { return };
        let main = f.head(&f.root());
        let (a, _b) = f.pair(("seven", "SEVEN")).await;
        f.check_that_waits("", "exit 0");
        let host = f.host();
        let step = merge_queue::step(&host, f.checks(), no_cb());
        let meanwhile = async {
            f.started().await;
            // The last member's checks are running, and it is the first that changes.
            match send_back {
                true => drop(f.decide(&a, Verdict::SendBack, Some("no")).await.unwrap()),
                false => commit(&f.worktree(&a), "late", "late\n", "late"),
            }
            assert!(f.take_apart().is_err(), "a step holds the set");
            f.go();
        };
        let (ended, ()) = tokio::join!(step, meanwhile);
        let ended = ended.unwrap().unwrap();
        assert!(!ended.merged, "{}", ended.said);
        assert_eq!(f.head(&f.root()), main);
        assert_eq!(f.queue().rows.iter().all(|row| row.waits), send_back);
    }
}

#[tokio::test]
async fn a_set_git_merged_and_the_board_could_not_record_is_recorded_next_and_not_made_twice() {
    let Some(f) = Fixture::new() else { return };
    let (a, b) = f.pair(("seven", "SEVEN")).await;
    f.sql(
        "CREATE TABLE late (task TEXT REFERENCES tasks(id) DEFERRABLE INITIALLY DEFERRED);
         CREATE TRIGGER no AFTER INSERT ON verdicts BEGIN INSERT INTO late VALUES ('nobody'); END;",
    );
    let ended = f.next().await;
    assert!(ended.said.contains("could not record it"), "{}", ended.said);
    let landed = f.head(&f.root());
    for task in [&a, &b] {
        assert_eq!(f.status(task), TaskStatus::InReview, "all or none");
        let refused = f.decide(task, Verdict::SendBack, Some("no")).await;
        assert!(refused.unwrap_err().message.contains("Press Merge next"));
    }
    assert!(f
        .take_apart()
        .unwrap_err()
        .message
        .contains("merged already"));
    f.sql("DROP TRIGGER no");

    let ended = f.next().await;
    assert!(ended.merged, "{}", ended.said);
    assert_eq!(f.head(&f.root()), landed);
    for task in [&a, &b] {
        assert_eq!(f.status(task), TaskStatus::Done);
        assert!(!f.worktree(task).exists());
        assert_eq!(f.runs(task).len(), 1, "one Ledger row for one merge");
    }
}

#[tokio::test]
async fn a_target_moved_back_into_the_middle_of_a_landed_set_is_reported_and_settled_apart() {
    let Some(f) = Fixture::new() else { return };
    let (a, b) = f.pair(("seven", "SEVEN")).await;
    f.sql(
        "CREATE TABLE late (task TEXT REFERENCES tasks(id) DEFERRABLE INITIALLY DEFERRED);
         CREATE TRIGGER no AFTER INSERT ON verdicts BEGIN INSERT INTO late VALUES ('nobody'); END;",
    );
    f.next().await;
    f.sql("DROP TRIGGER no");
    git(&f.root(), &["reset", "--hard", "HEAD^"]);
    let ended = f.next().await;
    assert!(
        !ended.merged && ended.said.contains("some of this set"),
        "{}",
        ended.said
    );
    f.take_apart().unwrap();
    for task in [&a, &b] {
        let ended = f.next().await;
        assert!(ended.merged && ended.key == task.key, "{}", ended.said);
        assert!(!f.worktree(task).exists());
    }
    assert_eq!(
        f.subjects(),
        3,
        "the first was recorded and not merged again"
    );
    assert!(f.source().contains("ONE") && f.source().contains("SEVEN"));
}

#[tokio::test]
async fn a_set_whose_step_ended_with_its_process_starts_again_from_the_approved_commits() {
    let Some(f) = Fixture::new() else { return };
    let (a, b) = f.pair(("seven", "SEVEN")).await;
    let (root, project) = (f.root(), f.root().display().to_string());
    // What a step does up to its checks, and then the process is gone.
    f.board
        .begin_merge(&project, "merge-gone", tervin_core::now())
        .unwrap();
    let common = f.git.common_dir(&root).unwrap();
    use sha2::Digest;
    let id: String = sha2::Sha256::digest(common.to_string_lossy().as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    let left = f.dir.path().join("board.sets").join(format!("{id}.gone"));
    std::fs::create_dir_all(left.parent().unwrap()).unwrap();
    f.git.add_detached_worktree(&root, &left, "HEAD").unwrap();
    std::fs::write(left.join("half"), "half\n").unwrap();
    // As git keeps one it was still making.
    git(&root, &["worktree", "lock", left.to_str().unwrap()]);
    assert!(f
        .queue()
        .rows
        .iter()
        .all(|row| row.state == MergeState::Stopped));

    let ended = f.next().await;
    assert!(ended.merged, "{}", ended.said);
    assert!(!left.exists() && !root.join("half").exists());
    assert_eq!([f.status(&a), f.status(&b)], [TaskStatus::Done; 2]);
}

#[tokio::test]
async fn a_member_that_was_deleted_keeps_its_set_from_landing_without_it() {
    let Some(f) = Fixture::new() else { return };
    let (a, b) = f.pair(("seven", "SEVEN")).await;
    f.board.delete_task(&a.id).unwrap();
    let view = f.queue();
    assert!(view.rows[0].waits);
    let gone = &view.sets[0].tasks[0];
    assert_eq!((gone.key.as_str(), gone.status), (a.key.as_str(), None));
    f.take_apart().unwrap();
    let ended = f.next().await;
    assert!(ended.merged && ended.key == b.key, "{}", ended.said);
}

#[tokio::test]
async fn a_look_says_what_was_seen_of_the_branches_and_changes_nothing() {
    let Some(f) = Fixture::new() else { return };
    let (a, b, c) = (
        f.task("A", "one", "ONE"),
        f.task("B", "one", "uno"),
        f.task("C", "seven", "SEVEN"),
    );
    let refs = || git(&f.root(), &["show-ref"]);
    let before = refs();
    std::fs::write(f.worktree(&c).join("loose"), "loose\n").unwrap();

    let seen = f.look(&[&a, &c]).unwrap();
    assert!(seen.conflict.is_none(), "two places in one file merge");
    assert_eq!(seen.shared[0].path, "source");
    assert_eq!(seen.shared[0].keys, [a.key.clone(), c.key.clone()]);
    assert_eq!(seen.uncommitted, std::slice::from_ref(&c.key));

    let conflict = f.look(&[&a, &c, &b]).unwrap().conflict.unwrap();
    assert_eq!(conflict.key, b.key);
    assert_eq!(conflict.after, [a.key.clone(), c.key.clone()]);
    assert_eq!(conflict.files, ["source"]);
    assert_eq!(refs(), before);
    assert!(f.queue().sets.is_empty());
}

#[tokio::test]
async fn a_set_is_refused_of_one_task_of_one_in_a_set_and_of_one_github_merges() {
    let Some(f) = Fixture::new() else { return };
    let (a, b, c) = (
        f.task("A", "one", "ONE"),
        f.task("B", "four", "FOUR"),
        f.task("C", "seven", "SEVEN"),
    );
    let refused = |tasks: &[&Task]| f.make(tasks).unwrap_err().message;
    assert!(refused(&[&a]).contains("two Tasks or more"));
    assert!(refused(&[&a, &a]).contains("twice"));
    f.pull_request(&c);
    assert!(refused(&[&a, &c]).contains("open pull request"));
    let merged = TaskPullRequest {
        state: PullRequestState::Merged,
        ..f.board.pull_request(&c.id).unwrap().unwrap()
    };
    f.board.note_pull_request(&c.id, Some(&merged)).unwrap();
    assert!(refused(&[&a, &c]).contains("merged already"));
    let d = f.task("D", "one", "uno");
    std::fs::remove_dir_all(f.worktree(&d)).unwrap();
    assert!(refused(&[&a, &d]).contains(&d.key));
    f.make(&[&a, &b]).unwrap();
    assert!(refused(&[&b, &c]).contains("in a set already"));
}

#[tokio::test]
async fn files_a_hook_writes_as_a_set_is_put_together_never_land() {
    for (hook, body) in [
        ("post-merge", "echo x > extra; git add extra"),
        ("pre-commit", "echo x > extra; git add extra"),
        ("post-commit", "echo x > extra"),
    ] {
        let Some(f) = Fixture::new() else { return };
        f.pair(("seven", "SEVEN")).await;
        f.hook(hook, body);
        let ended = f.next().await;
        let files = git(&f.root(), &["ls-tree", "--name-only", "main"]);
        assert_eq!(files, "source", "{hook}: {}", ended.said);
        // One that ran as the set was made stops it; no merge is made, so the first never runs.
        assert_eq!(ended.merged, hook == "post-merge", "{hook}: {}", ended.said);
    }
}

#[tokio::test]
async fn a_set_merges_in_the_order_it_was_looked_at_and_not_the_order_it_was_approved() {
    let Some(f) = Fixture::new() else { return };
    let a = f.task("A", "one", "ONE");
    let on_a = format!("task/{}", a.key.to_lowercase());
    let b = f.task_from(&on_a, "B", "seven", "SEVEN");
    f.make(&[&a, &b]).unwrap();
    assert_eq!(f.approve(&b).await, TaskStatus::InReview);
    assert_eq!(f.approve(&a).await, TaskStatus::InReview);
    let ended = f.next().await;
    assert!(ended.merged, "{}", ended.said);
    assert_eq!(f.subjects(), 3);
    let last = git(&f.root(), &["show", "--format=", "main"]);
    assert!(
        last.contains("+SEVEN") && !last.contains("+ONE"),
        "B's commit is B's change alone: {last}"
    );
}

#[tokio::test]
async fn a_send_back_of_one_member_withdraws_the_check_a_person_was_asked_about_for_all() {
    let Some(f) = Fixture::new() else { return };
    let main = f.head(&f.root());
    let (a, _b) = f.pair(("seven", "SEVEN")).await;
    f.check_with("touch held");
    let rules = Arc::new(RulesEngine::new());
    let pattern = Pattern::Prefix {
        prefix: "touch held".into(),
    };
    rules.add_rule(PolicyRule::new("touch", pattern, Effect::RequireApproval));
    let checks = gates::Host {
        rules: rules.clone(),
        asked: Box::new(|_| {}),
        ..f.checks()
    };
    let host = f.host();
    let step = merge_queue::step(&host, checks, no_cb());
    let meanwhile = async {
        while rules.pending_count() == 0 {
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
        // The question is asked as the last member's, and it is the first that changes.
        f.decide(&a, Verdict::SendBack, Some("no")).await.unwrap();
    };
    let both = async { tokio::join!(step, meanwhile) };
    let (ended, ()) = tokio::time::timeout(std::time::Duration::from_secs(30), both)
        .await
        .expect("the step let go of the repository");
    assert!(!ended.unwrap().unwrap().merged);
    assert_eq!(rules.pending_count(), 0, "nobody is left a question");
    assert_eq!(f.head(&f.root()), main);
}

// --- Warden's check, the queue's last (spec 019 US2) ---

/// The real Warden CLI by the script's rule, or `None` after naming the path looked at.
fn warden_cli() -> Option<PathBuf> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .unwrap();
    let env = std::env::var_os("WARDEN_CLI");
    match tervin_app::warden::resolve_cli(env.as_deref(), &root) {
        tervin_app::warden::Cli::Found(path) => Some(path),
        tervin_app::warden::Cli::Absent(path) => {
            eprintln!("skipped: no Warden CLI at {}", path.display());
            None
        }
    }
}

const SUM: &str = "tests/source.test.js::the source keeps its last line";

impl Fixture {
    /// The project gains this repository's own pipeline, one Vitest test, which fails on work that
    /// writes `SEVEN`, and one `cargo` test. `keys` are what its requirement names.
    fn with_the_pipeline(&self, keys: &[&str]) {
        let here = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../..")
            .canonicalize()
            .unwrap();
        let root = self.root();
        let write = |file: &str, text: &str| {
            let at = root.join(file);
            std::fs::create_dir_all(at.parent().unwrap()).unwrap();
            std::fs::write(at, text).unwrap();
        };
        let script = std::fs::read_to_string(here.join("scripts/warden.mjs")).unwrap();
        write("scripts/warden.mjs", &script);
        write("scripts/libghostty-vt.sh", "exit 0\n");
        write("package.json", r#"{"name":"fixture","private":true}"#);
        write(
            "vitest.config.mjs",
            "export default { cacheDir: 'artifacts/cache', test: { include: ['tests/*.test.js'] } };\n",
        );
        write(
            "tests/source.test.js",
            "import { readFileSync } from 'node:fs';\nimport { expect, it } from 'vitest';\n\
             it('the source keeps its last line', () => {\n\
             \x20 expect(readFileSync('source', 'utf8')).toContain('seven');\n});\n",
        );
        write(
            "Cargo.toml",
            "[package]\nname = \"queued\"\nversion = \"0.1.0\"\nedition = \"2021\"\n[workspace]\n",
        );
        write("src/lib.rs", "#[test]\nfn holds() {}\n");
        write(
            "Cargo.lock",
            "# This file is automatically @generated by Cargo.\n\
             # It is not intended for manual editing.\n\
             version = 4\n\n[[package]]\nname = \"queued\"\nversion = \"0.1.0\"\n",
        );
        write(".gitignore", "artifacts\ntarget\n");
        let keys: String = keys.iter().map(|k| format!("    - \"{k}\"\n")).collect();
        write(
            ".warden/requirements.yaml",
            &format!("- id: REQ-ONE\n  title: One\n  type: story\n  tests:\n{keys}"),
        );
        std::os::unix::fs::symlink(here.join("node_modules"), root.join("node_modules")).unwrap();
        git(&root, &["add", "."]);
        git(&root, &["commit", "-m", "the pipeline"]);
    }

    fn checks_with_warden(&self, cli: &Path) -> gates::Host {
        let checks = self.checks();
        let prefix = "node scripts/warden.mjs".into();
        let rule = PolicyRule::new("warden", Pattern::Prefix { prefix }, Effect::Allow);
        checks.rules.add_rule(rule);
        gates::Host {
            warden_cli: Some(cli.into()),
            ..checks
        }
    }

    async fn next_with_warden(&self, cli: &Path) -> merge_queue::Ended {
        merge_queue::step(&self.host(), self.checks_with_warden(cli), no_cb())
            .await
            .unwrap()
            .expect("something is queued")
    }

    /// `First` merged, and a second Task that turns `from` into `to` waits.
    async fn waiting_with(&self, from: &str, to: &str) -> Task {
        self.approve(&self.task("First", "one", "ONE")).await;
        let second = self.task_from("HEAD^", "Second", from, to);
        assert_eq!(self.approve(&second).await, TaskStatus::InReview);
        second
    }
}

#[tokio::test]
async fn a_queued_task_whose_vitest_fails_one_test_stops_at_block_and_nothing_merges() {
    let (Some(f), Some(cli)) = (Fixture::new(), warden_cli()) else {
        return;
    };
    f.with_the_pipeline(&[SUM]);
    let second = f.waiting_with("seven", "SEVEN").await;
    let main = git(&f.root(), &["rev-parse", "main"]);

    let ended = f.next_with_warden(&cli).await;
    assert!(!ended.merged);
    assert!(
        ended.said.contains("BLOCK: 1 test(s) failed"),
        "{}\n{:?}",
        ended.said,
        f.queue().rows[0].checks
    );
    assert_eq!(git(&f.root(), &["rev-parse", "main"]), main);
    assert_eq!(f.status(&second), TaskStatus::InReview);
    let queue = f.queue();
    assert_eq!(queue.checks, 1, "the project has no check of its own");
    assert_eq!(queue.rows[0].state, MergeState::Stopped);
    let row = &queue.rows[0].checks[0];
    assert_eq!(
        (row.name.as_str(), row.result),
        ("warden", GateResult::Fail)
    );
    assert_eq!(row.said, "BLOCK: 1 test(s) failed");
    let facts = row.output.split("\n\n").next().unwrap();
    assert!(facts.starts_with("EXEC-"), "{facts}");
    assert!(
        facts.ends_with(". vitest: exit 1. cargo: exit 0"),
        "{facts}"
    );
}

#[tokio::test]
async fn the_row_records_tool_warden_the_execution_id_and_each_suites_observed_exit() {
    let (Some(f), Some(cli)) = (Fixture::new(), warden_cli()) else {
        return;
    };
    f.with_the_pipeline(&[SUM]);
    let second = f.waiting_with("four", "FOUR").await;
    let ended = f.next_with_warden(&cli).await;
    let rows = f.board.task_gates(&second.id).unwrap();
    assert!(ended.merged, "{}\n{rows:?}", ended.said);
    assert!(f.source().contains("FOUR"));

    assert_eq!(rows.len(), 1);
    assert_eq!(
        (rows[0].name.as_str(), rows[0].result),
        ("warden", GateResult::Pass)
    );
    assert_eq!(rows[0].said, "PASS: All tests passed");
    let (execution, exits) = rows[0].output.split_once(". ").unwrap();
    assert_eq!(exits, "vitest: exit 0. cargo: exit 0");
    assert!(execution.starts_with("EXEC-"), "{execution}");
    // A queued run writes to a copy, so what a branch says never reaches the project's own store.
    assert!(!tervin_app::warden::store_path(&f.root()).exists());

    // The pipeline is a Run of the Task's, with the line Tervin Rules read, and it names neither
    // the lane that needs a window nor the step that needs a model.
    let runs = f.runs(&second);
    let run = runs
        .iter()
        .find(|run| run.intent.starts_with("node scripts/warden.mjs "))
        .expect("the pipeline's Run");
    assert_eq!(run.gate, Gate::EnforcedAllow);
    assert!(run.intent.contains("--suite vitest,cargo,convert,ingest "));
}

#[tokio::test]
async fn an_unlinked_line_stops_the_entry_and_the_gate_is_never_asked() {
    let (Some(f), Some(cli)) = (Fixture::new(), warden_cli()) else {
        return;
    };
    f.with_the_pipeline(&[SUM, "tests/gone.test.js::a test nobody runs"]);
    f.waiting_with("four", "FOUR").await;
    // The real CLI, behind a file that writes down what it was asked.
    let asked = f.dir.path().join("asked");
    let wrapper = f.dir.path().join("wrapper.mjs");
    let text = format!(
        "import {{ appendFileSync }} from 'node:fs';\n\
         appendFileSync({asked:?}, process.argv[2] + '\\n');\nawait import({cli:?});\n"
    );
    std::fs::write(&wrapper, text).unwrap();

    let ended = f.next_with_warden(&wrapper).await;
    assert!(!ended.merged && !f.source().contains("FOUR"));
    let row = f.queue().rows.remove(0).checks.remove(0);
    assert_eq!(row.result, GateResult::Unverified, "{row:?}");
    assert!(
        row.said.contains("1 unlinked requirement key"),
        "{}",
        row.said
    );
    assert!(
        row.said.contains(".warden/requirements.yaml"),
        "{}",
        row.said
    );
    assert!(row.output.contains("a test nobody runs"), "{}", row.output);
    let asked = std::fs::read_to_string(asked).unwrap();
    assert!(
        asked.contains("ingest") && !asked.contains("gate"),
        "{asked}"
    );
}

#[tokio::test]
async fn with_no_cli_the_entry_stops_naming_the_path() {
    let Some(f) = Fixture::new() else { return };
    f.with_the_pipeline(&[SUM]);
    f.waiting_with("four", "FOUR").await;
    let absent = f.dir.path().join("no/warden.js");
    let ended = f.next_with_warden(&absent).await;
    assert!(!ended.merged && !f.source().contains("FOUR"));
    assert!(
        ended.said.contains(&absent.display().to_string()),
        "{}",
        ended.said
    );
    assert!(ended.said.contains("not found"), "{}", ended.said);
    assert!(f.queue().rows[0].checks[0].said.starts_with("Not run."));
}

#[tokio::test]
async fn a_branch_that_removes_the_pipeline_is_still_held_by_it() {
    let Some(f) = Fixture::new() else { return };
    f.with_the_pipeline(&[SUM]);
    f.approve(&f.task("First", "one", "ONE")).await;
    let second = f.task_from("HEAD^", "Second", "four", "FOUR");
    let at = f.worktree(&second);
    git(
        &at,
        &["rm", "scripts/warden.mjs", ".warden/requirements.yaml"],
    );
    git(&at, &["commit", "-m", "drop the gate"]);
    f.approve(&second).await;
    // A CLI is there, and the script that would run the suites is not.
    let cli = f.dir.path().join("warden.js");
    std::fs::write(&cli, "").unwrap();
    let ended = f.next_with_warden(&cli).await;
    assert!(!ended.merged && !f.source().contains("FOUR"));
    assert!(ended.said.contains("left no summary"), "{}", ended.said);
}

/// `First` merged, then a Task whose own `scripts/warden.mjs` is what `replace` makes of it.
async fn a_branch_with_its_own_script(f: &Fixture, replace: impl FnOnce(&Path)) {
    f.with_the_pipeline(&[SUM]);
    f.approve(&f.task("First", "one", "ONE")).await;
    let second = f.task_from("HEAD^", "Second", "four", "FOUR");
    let at = f.worktree(&second);
    std::fs::remove_file(at.join("scripts/warden.mjs")).unwrap();
    replace(&at.join("scripts/warden.mjs"));
    git(&at, &["add", "scripts"]);
    git(&at, &["commit", "-m", "another script"]);
    f.approve(&second).await;
}

#[tokio::test]
async fn a_script_that_is_a_link_to_another_checkouts_is_not_run() {
    let (Some(f), Some(cli)) = (Fixture::new(), warden_cli()) else {
        return;
    };
    let other = f.root().join("scripts/warden.mjs");
    a_branch_with_its_own_script(&f, |script| {
        std::os::unix::fs::symlink(&other, script).unwrap()
    })
    .await;
    let ended = f.next_with_warden(&cli).await;
    assert!(!ended.merged && !f.source().contains("FOUR"));
    assert!(ended.said.contains("is a link to"), "{}", ended.said);
}

/// The reports pass and Warden says so, and the summary names no failure, as an older script's does
/// not. The suite's own exit is what stops it.
#[tokio::test]
async fn a_suite_that_exited_with_a_failure_stops_a_pass() {
    let (Some(f), Some(cli)) = (Fixture::new(), warden_cli()) else {
        return;
    };
    let passed = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/tests/fixtures/warden/ctrf/passed.json"
    );
    a_branch_with_its_own_script(&f, |script| {
        let text = format!(
            "import {{ copyFileSync, mkdirSync, writeFileSync }} from 'node:fs';
             const out = process.argv[process.argv.indexOf('--artifacts-dir') + 1];
             mkdirSync(out + '/ctrf', {{ recursive: true }});
             copyFileSync({passed:?}, out + '/ctrf/passed.json');
             const now = new Date().toISOString();
             const step = (name, exit) => ({{ name, exit, argv: null, started: now, ended: now }});
             writeFileSync(out + '/run.json', JSON.stringify({{ schema: 'tervin.warden-run/1',
               started: now, ended: now, execution_id: 'EXEC-1',
               steps: [step('vitest', 1), step('cargo', 0)] }}));
             process.exitCode = 1;"
        );
        std::fs::write(script, text).unwrap();
    })
    .await;
    let ended = f.next_with_warden(&cli).await;
    assert!(!ended.merged && !f.source().contains("FOUR"));
    let row = f.queue().rows.remove(0).checks.remove(0);
    assert_eq!(row.result, GateResult::Fail);
    assert!(
        row.said.starts_with("PASS: ") && row.said.contains("The pipeline did not pass"),
        "{}",
        row.said
    );
}

/// Read after the script ended, so no limit of the script's would end a wait on a pipe.
#[tokio::test]
async fn a_summary_that_is_a_pipe_is_not_waited_on() {
    let (Some(f), Some(cli)) = (Fixture::new(), warden_cli()) else {
        return;
    };
    a_branch_with_its_own_script(&f, |script| {
        let text = "import { execFileSync } from 'node:child_process';
             const out = process.argv[process.argv.indexOf('--artifacts-dir') + 1];
             execFileSync('mkfifo', [out + '/run.json']);";
        std::fs::write(script, text).unwrap();
    })
    .await;
    let ended = f.next_with_warden(&cli).await;
    assert!(!ended.merged);
    assert!(ended.said.contains("left no summary"), "{}", ended.said);
}

#[tokio::test]
async fn a_set_is_held_by_wardens_check_too() {
    let Some(f) = Fixture::new() else { return };
    f.with_the_pipeline(&[SUM]);
    f.pair(("seven", "SEVEN")).await;
    let main = f.head(&f.root());
    let absent = f.dir.path().join("no/warden.js");
    let ended = f.next_with_warden(&absent).await;
    assert!(!ended.merged);
    assert!(
        ended.said.contains(&absent.display().to_string()),
        "{}",
        ended.said
    );
    assert_eq!(f.head(&f.root()), main);
}
