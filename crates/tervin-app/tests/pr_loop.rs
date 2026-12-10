//! A Task's pull request through `gh` (spec 043 US3), against a recording stand-in.
//!
//! The stand-in is a shell script found by absolute path, in a temporary directory, that
//! writes down every argument, its standard input and its environment and replays an answer.
//! **No test here runs the real `gh`**, so what these hold is what Tervin asks and what it
//! does with an answer of that shape, not what GitHub answers.

use std::collections::HashMap;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};

use block_engine::run::{Actor, Gate, Outcome};
use parking_lot::RwLock;
use tervin_app::commands::CommandError;
use tervin_app::pull_request::{CreateDraft, Gh, Merge, PullRequestView, PullRequests};
use tervin_app::work::{self, TaskDraft, VerdictHost};
use tervin_core::binaries::Located;
use tervin_core::{ThreadId, Verdict};
use tervin_work::{PullRequestState, Task, TaskStatus};

const REPO: &str = "owner/repo";
const BRANCH: &str = "task/change";
const THREADS: &str = r#"{"data":{"repository":{"pullRequest":{"reviewThreads":{"totalCount":101,"nodes":[
  {"id":"T1","isResolved":false,"isOutdated":false,"path":"src/a.rs","line":12,"originalLine":12,
   "comments":{"totalCount":1,"nodes":[{"author":{"login":"alice"},"body":"This drops the last row.","url":"https://github.com/owner/repo/pull/7#r1","diffHunk":"@@ -1 +1 @@\n-a\n+b"}]}},
  {"id":"T2","isResolved":true,"isOutdated":true,"path":"src/b.rs","line":null,"originalLine":4,
   "comments":{"totalCount":3,"nodes":[{"author":null,"body":"Done","url":"","diffHunk":""}]}}]}}}}}"#;

fn git(root: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .current_dir(root)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_SYSTEM", "/dev/null")
        .args(args)
        .output()
        .unwrap();
    assert!(out.status.success(), "git {args:?}: {out:?}");
    String::from_utf8(out.stdout).unwrap().trim().into()
}

struct Fixture {
    dir: tempfile::TempDir,
    board: Arc<tervin_work::Store>,
    store: Arc<block_engine::Store>,
    git: git_service::GitService,
    threads: RwLock<HashMap<ThreadId, tervin_app::state::ThreadRuntime>>,
    worktrees: RwLock<HashMap<ThreadId, tervin_app::state::ThreadWorktree>>,
    serial: tokio::sync::Mutex<()>,
    containers: tervin_app::containers::Reaper,
    /// Every command put to Rules, and what Rules answers.
    asked: Arc<Mutex<Vec<String>>>,
    denied: Arc<Mutex<bool>>,
    task: Task,
    head: String,
}

/// One run of the stand-in.
struct Call {
    args: Vec<String>,
    stdin: String,
    env: String,
}

impl Fixture {
    fn new() -> Option<Self> {
        Self::with_origin(Some("git@github.com:owner/repo.git"))
    }

    fn with_origin(origin: Option<&str>) -> Option<Self> {
        if !git_service::GitService::new().is_available() {
            return None;
        }
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("project");
        std::fs::create_dir(&root).unwrap();
        git(&root, &["init", "-q", "-b", "main"]);
        git(&root, &["config", "user.name", "Fixture"]);
        git(&root, &["config", "user.email", "fixture@localhost"]);
        git(&root, &["config", "commit.gpgsign", "false"]);
        std::fs::write(root.join("source"), "base\n").unwrap();
        git(&root, &["add", "source"]);
        git(&root, &["commit", "-q", "-m", "base"]);
        if let Some(origin) = origin {
            git(&root, &["remote", "add", "origin", origin]);
        }
        let board = Arc::new(tervin_work::Store::open(&dir.path().join("board.sqlite3")).unwrap());
        let key = root.canonicalize().unwrap().display().to_string();
        let mut task = work::create_task(
            &board,
            &key,
            &TaskDraft {
                spec_id: None,
                title: "Open the change".into(),
                body: "What it is for".into(),
                role_id: None,
                execution_mode: None,
                isolation: None,
            },
        )
        .unwrap()
        .task;
        let path = dir.path().join("checkout");
        let git_service = git_service::GitService::new();
        git_service
            .add_worktree_from(&root, &path, BRANCH, "HEAD")
            .unwrap();
        std::fs::write(path.join("source"), "the change\n").unwrap();
        git(&path, &["add", "source"]);
        git(&path, &["commit", "-q", "-m", "the change"]);
        let head = git(&path, &["rev-parse", "HEAD"]);
        task.branch = Some(BRANCH.into());
        task.worktree = Some(path.canonicalize().unwrap().display().to_string());
        board.update_task(&task).unwrap();
        for status in [TaskStatus::InProgress, TaskStatus::InReview] {
            task = work::move_task(&board, &key, &task.id, status, None)
                .unwrap()
                .task;
        }
        let here = dir.path().display();
        std::fs::create_dir(dir.path().join("calls")).unwrap();
        std::fs::write(
            dir.path().join("gh"),
            format!(
                "#!/bin/sh\n\
                 d='{here}'\n\
                 name=\"$1-$2\"\n\
                 n=0; until /bin/mkdir \"$d/calls/$n\" 2>/dev/null; do n=$((n+1)); done\n\
                 printf '%s\\n' \"$@\" > \"$d/calls/$n.args\"\n\
                 /bin/cat > \"$d/calls/$n.stdin\"\n\
                 printf '%s\\n' \"$0\" \"prompts=$GH_PROMPT_DISABLED\" \"terminal=$GIT_TERMINAL_PROMPT\" \"repo=$GH_REPO\" \"in=$PWD\" > \"$d/calls/$n.env\"\n\
                 [ -f \"$d/$name.err\" ] && /bin/cat \"$d/$name.err\" >&2\n\
                 [ -f \"$d/$name.out\" ] && /bin/cat \"$d/$name.out\"\n\
                 [ \"$name\" = pr-merge ] && [ -f \"$d/after-merge\" ] && /bin/cp \"$d/after-merge\" \"$d/pr-list.out\"\n\
                 [ -f \"$d/$name.code\" ] && exit \"$(/bin/cat \"$d/$name.code\")\"\n\
                 exit 0\n"
            ),
        )
        .unwrap();
        std::fs::set_permissions(
            dir.path().join("gh"),
            std::fs::Permissions::from_mode(0o755),
        )
        .unwrap();
        let containers = tervin_app::containers::Reaper::new(
            dir.path().join("records"),
            board.clone(),
            git_service.clone(),
        );
        let f = Self {
            dir,
            board,
            store: Arc::new(block_engine::Store::open_in_memory().unwrap()),
            git: git_service,
            threads: RwLock::new(HashMap::new()),
            worktrees: RwLock::new(HashMap::new()),
            serial: tokio::sync::Mutex::new(()),
            containers,
            asked: Arc::default(),
            denied: Arc::default(),
            task,
            head,
        };
        f.answer("pr-list", "[]");
        f.answer(
            "repo-view",
            r#"{"isFork":false,"defaultBranchRef":{"name":"main"}}"#,
        );
        f.answer("pr-checks", r#"[{"name":"build","workflow":"CI","state":"SUCCESS","bucket":"pass","link":"https://github.com/owner/repo/actions/runs/1/job/2","startedAt":"2026-12-10T09:00:00Z","completedAt":"2026-12-10T09:01:00Z"}]"#);
        f.answer("api-graphql", THREADS);
        f.answer("pr-create", "https://github.com/owner/repo/pull/7\n");
        f.answer("pr-merge", "");
        std::fs::write(
            f.dir.path().join("after-merge"),
            f.listed("MERGED", &f.head),
        )
        .unwrap();
        Some(f)
    }

    fn answer(&self, command: &str, out: &str) {
        std::fs::write(self.dir.path().join(format!("{command}.out")), out).unwrap();
    }

    fn refuse(&self, command: &str, code: i32, words: &str) {
        std::fs::write(self.dir.path().join(format!("{command}.err")), words).unwrap();
        std::fs::write(
            self.dir.path().join(format!("{command}.code")),
            code.to_string(),
        )
        .unwrap();
        let _ = std::fs::remove_file(self.dir.path().join(format!("{command}.out")));
    }

    fn listed(&self, state: &str, head: &str) -> String {
        format!(
            r#"[{{"number":7,"url":"https://github.com/owner/repo/pull/7","title":"Open the change","state":"{state}","isDraft":false,"headRefOid":"{head}","baseRefName":"main","isCrossRepository":false}}]"#
        )
    }

    fn open(&self) {
        self.answer("pr-list", &self.listed("OPEN", &self.head));
    }

    fn root(&self) -> PathBuf {
        self.dir.path().join("project").canonicalize().unwrap()
    }

    fn requests(&self) -> PullRequests {
        let (asked, denied) = (self.asked.clone(), self.denied.clone());
        PullRequests {
            gh: Gh::of(&Located::OnPath(self.dir.path().join("gh"))),
            board: self.board.clone(),
            store: self.store.clone(),
            git: self.git.clone(),
            root: self.root(),
            permit: Arc::new(move |command| {
                asked.lock().unwrap().push(command.to_string());
                if *denied.lock().unwrap() {
                    return Err(CommandError {
                        code: "rules".into(),
                        message: "Tervin Rules stopped it: a rule".into(),
                    });
                }
                Ok(Gate::EnforcedAllow)
            }),
        }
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
        }
    }

    async fn status(&self) -> PullRequestView {
        self.requests().status(&self.task.id).await.unwrap()
    }

    async fn verdict(&self, verdict: Verdict, head: Option<&str>) -> Result<Task, CommandError> {
        let note = (verdict != Verdict::Approve).then_some("why");
        work::give_verdict_on(self.host(), &self.task.id, None, verdict, note, head).await
    }

    async fn merge(&self) -> Result<tervin_app::pull_request::Merged, CommandError> {
        work::merge_pull_request(&self.requests(), self.host(), &self.task.id, 7, &self.head).await
    }

    fn calls(&self) -> Vec<Call> {
        let dir = self.dir.path().join("calls");
        let read = |n: usize, what: &str| std::fs::read_to_string(dir.join(format!("{n}.{what}")));
        (0..)
            .map_while(|n| {
                Some(Call {
                    args: read(n, "args").ok()?.lines().map(str::to_owned).collect(),
                    stdin: read(n, "stdin").ok()?,
                    env: read(n, "env").ok()?,
                })
            })
            .collect()
    }

    fn ran(&self, command: [&str; 2]) -> Vec<Call> {
        self.calls()
            .into_iter()
            .filter(|call| call.args[..2] == command)
            .collect()
    }

    fn task_now(&self) -> Task {
        self.board.task(&self.task.id).unwrap().unwrap()
    }
}

fn draft() -> CreateDraft {
    CreateDraft {
        title: "Open the change".into(),
        body: "What it is for\n\n$(touch /tmp/no) `and` \"quotes\"\n".into(),
        repo: REPO.into(),
        base: "main".into(),
    }
}

fn refusal(view: &PullRequestView) -> String {
    match &view.pull_request.as_ref().expect("a pull request").merge {
        Merge::Absent { reason } => reason.clone(),
        Merge::Offered { command } => panic!("Merge was offered: {command}"),
    }
}

#[tokio::test]
async fn opening_a_pull_request_runs_one_gh_command_the_sheet_showed_in_full() {
    let Some(f) = Fixture::new() else { return };
    let view = f.status().await;
    let offer = view.create.expect("Create is offered");
    assert_eq!(
        offer.command,
        "gh pr create --repo github.com/owner/repo --base main --head task/change --title 'the title above' --body-file -"
    );
    assert!(
        f.ran(["pr", "create"]).is_empty(),
        "reading must not create"
    );

    let made = f.requests().create(&f.task.id, &draft()).await.unwrap();
    assert_eq!(made.url, "https://github.com/owner/repo/pull/7");
    assert_eq!(made.problem, None);
    assert_eq!(f.ran(["pr", "create"]).len(), 1);
    assert_eq!(
        *f.asked.lock().unwrap(),
        ["gh pr create --repo github.com/owner/repo --base main --head task/change --title 'Open the change' --body-file -"]
    );
    let noted = f.board.pull_request(&f.task.id).unwrap().expect("noted");
    assert_eq!((noted.number, noted.state), (7, PullRequestState::Open));

    let rows = f.store.list_runs(None, None, 10, None).unwrap();
    assert_eq!(rows.len(), 1, "one row for one write, and none for reads");
    let run = &rows[0].run;
    assert_eq!((run.outcome, run.gate), (Outcome::Ok, Gate::EnforcedAllow));
    assert!(matches!(run.actor, Actor::Human));
    assert!(run.intent.contains("github.com/owner/repo"));
    assert!(!run.intent.contains("What it is for"));
    assert_eq!(
        run.task_id, None,
        "a Task's newest Run is what the next draft's trace is composed from"
    );
}

#[tokio::test]
async fn the_recording_gh_sees_no_argument_and_no_stdin_the_sheet_did_not_show() {
    let Some(f) = Fixture::new() else { return };
    f.requests().create(&f.task.id, &draft()).await.unwrap();
    let calls = f.calls();
    assert_eq!(calls.len(), 1);
    assert_eq!(
        calls[0].args,
        [
            "pr",
            "create",
            "--repo",
            "github.com/owner/repo",
            "--base",
            "main",
            "--head",
            BRANCH,
            "--title",
            "Open the change",
            "--body-file",
            "-"
        ]
    );
    assert_eq!(calls[0].stdin, draft().body);
}

#[tokio::test]
async fn gh_is_spawned_by_absolute_path_with_prompts_disabled() {
    let Some(f) = Fixture::new() else { return };
    f.open();
    f.status().await;
    let calls = f.calls();
    assert_eq!(calls.len(), 3);
    for call in calls {
        let program = f.dir.path().join("gh").display().to_string();
        assert_eq!(
            call.env.lines().collect::<Vec<_>>(),
            [program.as_str(), "prompts=1", "terminal=0", "repo=", "in=/"]
        );
    }
    let why = Gh::of(&Located::OnPath("gh".into())).expect_err("a relative gh");
    assert!(!why.is_empty());
}

#[tokio::test]
async fn a_failed_check_is_drawn_failed_with_ghs_own_words_and_its_link() {
    let Some(f) = Fixture::new() else { return };
    f.open();
    f.answer("pr-checks", r#"[{"name":"unit","workflow":"CI","state":"TIMED_OUT","bucket":"fail","link":"https://github.com/owner/repo/actions/runs/11/job/22","startedAt":"2026-12-10T09:00:00Z","completedAt":"0001-01-01T00:00:00Z"}]"#);
    std::fs::write(f.dir.path().join("pr-checks.code"), "1").unwrap();
    f.answer("run-view", "\u{1b}[31merror\u{1b}[0m: it broke\n");
    let view = f.status().await;
    let pr = view.pull_request.as_ref().unwrap();
    assert_eq!(
        pr.checks_problem, None,
        "a failing check exits 1 and is an answer"
    );
    let check = &pr.checks[0];
    assert_eq!(
        (check.state.as_str(), check.bucket.as_str()),
        ("TIMED_OUT", "fail")
    );
    assert_eq!(check.completed_at, None, "Go's zero time is no time");
    assert!(refusal(&view).len() > 1);

    let log = f
        .requests()
        .check_log(&f.task.id, &check.link)
        .await
        .unwrap();
    assert_eq!(log, "[31merror[0m: it broke");
    assert_eq!(
        f.ran(["run", "view"])[0].args,
        [
            "run",
            "view",
            "--repo",
            "github.com/owner/repo",
            "--job",
            "22",
            "--log-failed"
        ]
    );
    for elsewhere in [
        "https://github.com/other/repo/actions/runs/11/job/22",
        "https://ci.example.com/22",
        "https://github.com/owner/repo/actions/runs/11/job/--repo",
        "",
    ] {
        assert!(
            f.requests().check_log(&f.task.id, elsewhere).await.is_err(),
            "{elsewhere}"
        );
    }
    assert_eq!(f.ran(["run", "view"]).len(), 1);
}

#[tokio::test]
async fn a_long_log_keeps_its_end_in_whole_lines() {
    let Some(f) = Fixture::new() else { return };
    let long: String = (0..4000).map(|n| format!("línea {n}\n")).collect();
    f.answer("run-view", &long);
    let log = f
        .requests()
        .check_log(
            &f.task.id,
            "https://github.com/Owner/Repo/actions/runs/1/job/2?pr=7",
        )
        .await
        .unwrap();
    assert!(log.ends_with("línea 3999") && log.starts_with("línea "));
    assert!(log.len() <= 16 * 1024);
}

#[tokio::test]
async fn an_unresolved_review_thread_is_listed_with_its_author_as_github_reports_them() {
    let Some(f) = Fixture::new() else { return };
    f.open();
    let pr = f.status().await.pull_request.unwrap();
    assert_eq!(pr.threads_problem, None);
    assert_eq!(pr.threads_unread, 99);
    let (one, two) = (&pr.threads[0], &pr.threads[1]);
    assert_eq!(
        (one.path.as_str(), one.line, one.resolved),
        ("src/a.rs", Some(12), false)
    );
    assert_eq!(one.comments[0].author.as_deref(), Some("alice"));
    assert_eq!(one.hunk, "@@ -1 +1 @@\n-a\n+b");
    assert_eq!(
        (two.line, two.resolved, two.outdated),
        (Some(4), true, true)
    );
    assert_eq!(
        (two.comments[0].author.as_deref(), two.comments_unread),
        (None, 2)
    );
}

#[tokio::test]
async fn merge_is_absent_without_an_approve_verdict_on_the_current_head() {
    let Some(f) = Fixture::new() else { return };
    f.open();
    assert!(refusal(&f.status().await).contains("is not an Approve"));

    f.verdict(Verdict::Approve, Some(&f.head)).await.unwrap();
    match f.status().await.pull_request.unwrap().merge {
        Merge::Offered { command } => assert_eq!(
            command,
            format!(
                "gh pr merge 7 --repo github.com/owner/repo --squash --match-head-commit {}",
                f.head
            )
        ),
        Merge::Absent { reason } => panic!("{reason}"),
    }

    let later = "b".repeat(40);
    f.answer("pr-list", &f.listed("OPEN", &later));
    let why = refusal(&f.status().await);
    assert!(
        why.contains(&f.head[..8]) && why.contains("bbbbbbbb"),
        "{why}"
    );
}

#[tokio::test]
async fn merge_is_absent_while_a_check_is_failing_unfinished_unknown_or_unread() {
    let Some(f) = Fixture::new() else { return };
    f.open();
    f.status().await;
    f.verdict(Verdict::Approve, Some(&f.head)).await.unwrap();
    for (bucket, offered) in [
        ("pass", true),
        ("skipping", true),
        ("pending", false),
        ("fail", false),
        ("cancel", false),
        ("a word from a later gh", false),
    ] {
        f.answer(
            "pr-checks",
            &format!(r#"[{{"name":"unit","state":"X","bucket":"{bucket}"}}]"#),
        );
        let pr = f.status().await.pull_request.unwrap();
        assert_eq!(
            matches!(pr.merge, Merge::Offered { .. }),
            offered,
            "{bucket}"
        );
    }
    f.refuse("pr-checks", 1, "something else went wrong");
    assert!(refusal(&f.status().await).contains("something else went wrong"));
    f.refuse(
        "pr-checks",
        1,
        "no checks reported on the 'task/change' branch",
    );
    let pr = f.status().await.pull_request.unwrap();
    assert!(matches!(pr.merge, Merge::Offered { .. }));
}

#[tokio::test]
async fn no_sequence_of_commands_without_approve_on_the_current_head_reaches_gh_pr_merge() {
    let Some(f) = Fixture::new() else { return };
    f.open();
    f.merge()
        .await
        .expect_err("nothing read and nothing approved");
    f.status().await;
    f.merge().await.expect_err("read, not approved");
    f.verdict(Verdict::Approve, None)
        .await
        .expect_err("an Approve that names no commit");
    f.verdict(Verdict::Approve, Some(&"c".repeat(40)))
        .await
        .expect_err("an Approve of another commit");
    f.merge().await.expect_err("only refused approvals");

    f.verdict(Verdict::Approve, Some(&f.head)).await.unwrap();
    work::merge_pull_request(&f.requests(), f.host(), &f.task.id, 8, &f.head)
        .await
        .expect_err("another pull request");
    work::merge_pull_request(&f.requests(), f.host(), &f.task.id, 7, &"c".repeat(40))
        .await
        .expect_err("another commit");
    f.answer("pr-list", &f.listed("OPEN", &"d".repeat(40)));
    f.merge().await.expect_err("GitHub has moved on");
    f.open();
    f.verdict(Verdict::SendBack, None).await.unwrap();
    f.merge().await.expect_err("sent back since");
    assert!(f.ran(["pr", "merge"]).is_empty());
    assert!(f.asked.lock().unwrap().is_empty());
}

#[tokio::test]
async fn merging_runs_one_command_finishes_the_task_and_keeps_the_checkout() {
    let Some(f) = Fixture::new() else { return };
    f.open();
    f.status().await;
    f.verdict(Verdict::Approve, Some(&f.head)).await.unwrap();
    assert_eq!(f.task_now().status, TaskStatus::InReview);
    let merged = f.merge().await.unwrap();
    assert!(merged.merged);
    assert_eq!(merged.problem, None);
    let ran = f.ran(["pr", "merge"]);
    assert_eq!(ran.len(), 1);
    assert_eq!(
        ran[0].args,
        [
            "pr",
            "merge",
            "7",
            "--repo",
            "github.com/owner/repo",
            "--squash",
            "--match-head-commit",
            &f.head
        ]
    );
    assert_eq!(f.task_now().status, TaskStatus::Done);
    assert_eq!(f.board.verdicts(&f.task.id).unwrap().len(), 1);
    assert!(Path::new(f.task.worktree.as_ref().unwrap()).exists());
    assert_eq!(f.git.resolve_commit(&f.root(), BRANCH).unwrap(), f.head);
    assert_eq!(
        std::fs::read_to_string(f.root().join("source")).unwrap(),
        "base\n",
        "GitHub merged it; nothing is merged here"
    );
    assert_eq!(f.store.list_runs(None, None, 10, None).unwrap().len(), 1);
}

#[tokio::test]
async fn a_merge_github_queued_leaves_the_task_in_review() {
    let Some(f) = Fixture::new() else { return };
    f.open();
    f.status().await;
    f.verdict(Verdict::Approve, Some(&f.head)).await.unwrap();
    std::fs::remove_file(f.dir.path().join("after-merge")).unwrap();
    let merged = f.merge().await.unwrap();
    assert!(!merged.merged);
    assert_eq!(f.task_now().status, TaskStatus::InReview);
}

#[tokio::test]
async fn a_merge_github_refuses_says_why_in_ghs_words_and_is_recorded_failed() {
    let Some(f) = Fixture::new() else { return };
    f.open();
    f.status().await;
    f.verdict(Verdict::Approve, Some(&f.head)).await.unwrap();
    std::fs::remove_file(f.dir.path().join("after-merge")).unwrap();
    f.refuse(
        "pr-merge",
        1,
        "Head branch was modified. Review and try the merge again.",
    );
    let why = f.merge().await.expect_err("refused").message;
    assert!(why.contains("Head branch was modified"), "{why}");
    assert_eq!(f.task_now().status, TaskStatus::InReview);
    let rows = f.store.list_runs(None, None, 10, None).unwrap();
    assert_eq!(
        (rows[0].run.outcome, rows[0].run.exit_code),
        (Outcome::Failed, Some(1))
    );
}

#[tokio::test]
async fn a_rule_that_stops_the_command_stops_gh() {
    let Some(f) = Fixture::new() else { return };
    *f.denied.lock().unwrap() = true;
    f.requests()
        .create(&f.task.id, &draft())
        .await
        .expect_err("stopped");
    f.open();
    f.status().await;
    f.verdict(Verdict::Approve, Some(&f.head)).await.unwrap();
    f.merge().await.expect_err("stopped");
    assert_eq!(f.asked.lock().unwrap().len(), 2);
    assert!(f.ran(["pr", "create"]).is_empty() && f.ran(["pr", "merge"]).is_empty());
    assert!(f.store.list_runs(None, None, 10, None).unwrap().is_empty());
}

#[tokio::test]
async fn a_pull_request_that_is_not_the_one_shown_is_not_opened() {
    let Some(f) = Fixture::new() else { return };
    for other in [
        CreateDraft {
            repo: "owner/other".into(),
            ..draft()
        },
        CreateDraft {
            title: " ".into(),
            ..draft()
        },
        CreateDraft {
            title: "two\nlines".into(),
            ..draft()
        },
    ] {
        f.requests()
            .create(&f.task.id, &other)
            .await
            .expect_err("refused");
    }
    f.verdict(Verdict::SendBack, None).await.unwrap();
    f.requests()
        .create(&f.task.id, &draft())
        .await
        .expect_err("the Task has left Review");
    assert!(f.calls().is_empty());
}

#[tokio::test]
async fn a_gh_that_is_not_signed_in_says_so_and_sends_nothing() {
    let Some(f) = Fixture::new() else { return };
    f.refuse(
        "pr-list",
        4,
        "To get started with GitHub CLI, please run:  gh auth login",
    );
    let view = f.status().await;
    let problem = view.problem.expect("a problem");
    assert!(problem.contains("not signed in") && problem.contains("To get started"));
    assert!(view.create.is_none() && view.pull_request.is_none());
    assert_eq!(f.calls().len(), 1, "and asks nothing further");
}

#[tokio::test]
async fn a_read_that_fails_keeps_what_the_board_last_knew() {
    let Some(f) = Fixture::new() else { return };
    f.open();
    f.status().await;
    f.refuse("pr-list", 1, "error connecting to api.github.com");
    let view = f.status().await;
    assert!(view.problem.is_some());
    assert_eq!(view.recorded.unwrap().state, PullRequestState::Open);
    f.verdict(Verdict::Approve, None)
        .await
        .expect_err("an unreadable GitHub must not turn an open pull request into a squash");
}

#[test]
fn a_missing_gh_is_not_installed_only_when_the_login_shell_answered() {
    let absent = Gh::of(&Located::NotInstalled).unwrap_err();
    assert!(absent.contains("not installed"), "{absent}");
    let unknown = Gh::of(&Located::Unproven {
        reason: "it timed out".into(),
    })
    .unwrap_err();
    assert!(!unknown.contains("is not installed"), "{unknown}");
}

#[tokio::test]
async fn a_fork_or_a_repository_with_no_origin_has_no_create_and_says_why() {
    for (origin, word) in [
        (None, "origin"),
        (Some("/srv/repo.git"), "not on github.com"),
        (
            Some("https://gitlab.com/owner/repo.git"),
            "not on github.com",
        ),
        (
            Some("https://github.com/owner/re po"),
            "not name a repository",
        ),
        (Some("https://github.com/-R/repo"), "not name a repository"),
    ] {
        let Some(f) = Fixture::with_origin(origin) else {
            return;
        };
        let view = f.status().await;
        let absent = view.absent.expect("a reason");
        assert!(absent.contains(word), "{absent}");
        assert!(view.create.is_none());
        assert!(f.requests().create(&f.task.id, &draft()).await.is_err());
        assert!(f.calls().is_empty(), "gh was run for {origin:?}");
    }
    let Some(f) = Fixture::new() else { return };
    f.answer(
        "repo-view",
        r#"{"isFork":true,"defaultBranchRef":{"name":"main"}}"#,
    );
    let view = f.status().await;
    assert!(view.absent.expect("a reason").contains("is a fork"));
    assert!(view.create.is_none());
}

#[tokio::test]
async fn a_pull_request_from_somebody_elses_fork_is_not_this_tasks() {
    let Some(f) = Fixture::new() else { return };
    f.answer(
        "pr-list",
        &f.listed("OPEN", &f.head).replace(
            r#""isCrossRepository":false"#,
            r#""isCrossRepository":true"#,
        ),
    );
    let view = f.status().await;
    assert!(view.pull_request.is_none() && view.recorded.is_none());
}

#[tokio::test]
async fn a_merged_pull_request_whose_branch_moved_on_offers_another() {
    let Some(f) = Fixture::new() else { return };
    f.answer("pr-list", &f.listed("MERGED", &f.head));
    assert!(f.status().await.create.is_none());
    f.answer("pr-list", &f.listed("MERGED", &"e".repeat(40)));
    assert!(f.status().await.create.is_some());
}

#[test]
fn gh_pr_merge_auto_is_never_run() {
    let source = include_str!("../src/pull_request.rs");
    for flag in ["--auto", "--admin", "--delete-branch"] {
        assert!(!source.contains(flag), "{flag} is in pull_request.rs");
    }
}

/// A command only the window can call is a person's press only while nothing else in the
/// process calls what is behind it.
#[test]
fn nothing_but_the_window_can_reach_gh() {
    fn files(dir: &Path, found: &mut Vec<PathBuf>) {
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                if path.file_name().is_none_or(|n| n != "node_modules") {
                    files(&path, found);
                }
            } else if path
                .extension()
                .is_some_and(|e| e == "rs" || e == "ts" || e == "tsx")
            {
                found.push(path);
            }
        }
    }
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(Path::parent)
        .unwrap();
    let mut sources = Vec::new();
    for entry in std::fs::read_dir(root.join("crates")).unwrap() {
        let src = entry.unwrap().path().join("src");
        if src.is_dir() {
            files(&src, &mut sources);
        }
    }
    files(&root.join("ui/src"), &mut sources);
    let mut reaching: Vec<String> = sources
        .iter()
        .filter(|path| !path.to_string_lossy().contains(".test."))
        .filter(|path| {
            let text = std::fs::read_to_string(path).unwrap_or_default();
            [
                "pr_create",
                "pr_merge",
                "merge_pull_request",
                "PullRequests",
                "prCreate",
                "prMerge",
            ]
            .iter()
            .any(|word| text.contains(word))
        })
        .map(|path| path.strip_prefix(root).unwrap().display().to_string())
        .collect();
    reaching.sort();
    assert_eq!(
        reaching,
        [
            "crates/tervin-app/src/lib.rs",
            "crates/tervin-app/src/pull_request.rs",
            "crates/tervin-app/src/work.rs",
            "ui/src/lib/api.ts",
            "ui/src/surfaces/review/usePullRequest.ts",
        ],
        "a pull request is opened and merged by a person's press in Review, and nowhere else"
    );
}
