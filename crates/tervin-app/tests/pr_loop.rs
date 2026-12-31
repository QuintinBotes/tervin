//! A Task's pull request through `gh` (spec 043 US3), against a recording stand-in.
//!
//! The stand-in is a shell script found by absolute path, in a temporary directory, that
//! writes down every argument, its standard input and its environment and replays an answer.
//! **No test here runs the real `gh`** but the last, which is skipped unless it is named an empty
//! repository, so what the others hold is what Tervin asks and what it does with an answer of that
//! shape, not what GitHub answers.

#[path = "support/shown.rs"]
mod shown;
use shown::shown;

use std::collections::HashMap;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};

use block_engine::run::{Actor, Gate, Outcome};
use parking_lot::RwLock;
use tervin_app::commands::CommandError;
use tervin_app::pull_request::branch::{BranchDraft, BranchPullView};
use tervin_app::pull_request::{CreateDraft, Gh, Merge, MergeShown, PullRequestView, PullRequests};
use tervin_app::work::{self, TaskDraft, VerdictHost};
use tervin_core::binaries::Located;
use tervin_core::{ThreadId, Verdict};
use tervin_work::{PullRequestState, Task, TaskStatus};

#[path = "support/other_tervin.rs"]
mod other_tervin;
use other_tervin::OtherTervin;

const REPO: &str = "owner/repo";
const BRANCH: &str = "task/change";
const THREADS: &str = r#"{"data":{"repository":{"pullRequest":{"isMergeQueueEnabled":false,"reviewThreads":{"totalCount":101,"nodes":[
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
            git(&root, &["update-ref", "refs/remotes/origin/main", "main"]);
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
                 printf '%s\\n' \"$0\" \"prompts=$GH_PROMPT_DISABLED\" \"terminal=$GIT_TERMINAL_PROMPT\" \"repo=$GH_REPO\" \"token=$GH_TOKEN$GITHUB_TOKEN\" \"in=$PWD\" > \"$d/calls/$n.env\"\n\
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
            publish_guard: Arc::new(|| None),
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
            orbit: self.dir.path().join("orbit"),
        }
    }

    async fn status(&self) -> PullRequestView {
        work::read_pull_request(&self.requests(), self.host(), &self.task.id)
            .await
            .unwrap()
    }

    async fn verdict(&self, verdict: Verdict, head: Option<&str>) -> Result<Task, CommandError> {
        let note = (verdict != Verdict::Approve).then_some("why");
        let drawn = shown(&self.host(), &self.task.id);
        let drawn = drawn.as_ref();
        work::give_verdict_on(self.host(), &self.task.id, None, verdict, note, head, drawn).await
    }

    async fn merge(&self) -> Result<tervin_app::pull_request::Merged, CommandError> {
        self.merge_shown(self.shown()).await
    }

    fn shown(&self) -> MergeShown {
        MergeShown {
            repo: REPO.into(),
            number: 7,
            head: self.head.clone(),
            base: "main".into(),
            orbit_override: None,
        }
    }

    async fn merge_shown(
        &self,
        shown: MergeShown,
    ) -> Result<tervin_app::pull_request::Merged, CommandError> {
        work::merge_pull_request(&self.requests(), self.host(), &self.task.id, &shown).await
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
        branch: BRANCH.into(),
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
async fn opening_a_pull_request_runs_one_gh_command_holding_the_draft_it_was_given() {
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

    let made = f
        .requests()
        .create(&f.task.id, &draft(), &f.serial)
        .await
        .unwrap();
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
async fn a_body_publish_guard_refuses_is_never_sent_and_a_clean_one_is() {
    let Some(f) = Fixture::new() else { return };
    // Refuses where what it was handed on standard input holds the body's own words.
    let script = f.dir.path().join("guard");
    std::fs::write(
        &script,
        r#"grep -q 'What it is for' && printf '%s\n' '{"hookSpecificOutput":{"permissionDecision":"deny","permissionDecisionReason":"stand-in found a term"}}'; exit 0"#,
    )
    .unwrap();
    let mut requests = f.requests();
    requests.publish_guard = Arc::new(move || {
        Some(tervin_app::publish_guard::Guard {
            node: "/bin/sh".into(),
            script: script.clone(),
            env: Vec::new(),
        })
    });
    let shown = draft();
    assert!(shown.body.contains("What it is for"));
    let refused = requests
        .create(&f.task.id, &shown, &f.serial)
        .await
        .unwrap_err();
    assert!(refused.message.contains("stand-in found a term"));
    assert!(f.ran(["pr", "create"]).is_empty() && f.asked.lock().unwrap().is_empty());

    let clean = CreateDraft {
        body: "Nothing private".into(),
        ..shown
    };
    requests
        .create(&f.task.id, &clean, &f.serial)
        .await
        .unwrap();
    assert_eq!(f.ran(["pr", "create"]).len(), 1);
}

#[tokio::test]
async fn the_recording_gh_sees_no_argument_and_no_stdin_the_draft_did_not_hold() {
    let Some(f) = Fixture::new() else { return };
    f.requests()
        .create(&f.task.id, &draft(), &f.serial)
        .await
        .unwrap();
    let calls = f.ran(["pr", "create"]);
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
    // What a shell that started Tervin may hold, which is not the person's own sign-in.
    std::env::set_var("GH_TOKEN", "from-the-shell");
    std::env::set_var("GITHUB_TOKEN", "from-the-shell");
    let Some(f) = Fixture::new() else { return };
    f.open();
    f.status().await;
    let calls = f.calls();
    assert_eq!(calls.len(), 3);
    for call in calls {
        let program = f.dir.path().join("gh").display().to_string();
        assert_eq!(
            call.env.lines().collect::<Vec<_>>(),
            [
                program.as_str(),
                "prompts=1",
                "terminal=0",
                "repo=",
                "token=",
                "in=/"
            ]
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
    let list = &f.ran(["pr", "list"])[0].args;
    assert!(
        list.windows(2).any(|w| w == ["--limit", "1000"]),
        "gh stops at 30 unless told, past which an open one is missed"
    );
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
    for other in [
        MergeShown {
            number: 8,
            ..f.shown()
        },
        MergeShown {
            head: "c".repeat(40),
            ..f.shown()
        },
        MergeShown {
            base: "release".into(),
            ..f.shown()
        },
        MergeShown {
            repo: "owner/fork".into(),
            ..f.shown()
        },
    ] {
        f.merge_shown(other.clone())
            .await
            .expect_err(&format!("not what was shown: {other:?}"));
    }
    f.answer("pr-list", &f.listed("OPEN", &"d".repeat(40)));
    f.merge().await.expect_err("GitHub has moved on");
    f.open();
    f.verdict(Verdict::SendBack, None).await.unwrap();
    f.merge().await.expect_err("sent back since");
    for status in [TaskStatus::InProgress, TaskStatus::InReview] {
        work::move_task(
            &f.board,
            f.root().to_str().unwrap(),
            &f.task.id,
            status,
            None,
        )
        .unwrap();
    }
    f.merge()
        .await
        .expect_err("back in Review at the same commit, with the older Approve");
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
async fn a_base_with_a_merge_queue_has_no_merge_because_it_could_merge_a_later_commit() {
    let Some(f) = Fixture::new() else { return };
    f.open();
    f.status().await;
    f.verdict(Verdict::Approve, Some(&f.head)).await.unwrap();
    f.answer(
        "api-graphql",
        &THREADS.replace(
            r#""isMergeQueueEnabled":false"#,
            r#""isMergeQueueEnabled":true"#,
        ),
    );
    assert!(refusal(&f.status().await).contains("merge queue"));
    f.merge().await.expect_err("a queue");
    f.refuse("api-graphql", 1, "error connecting to api.github.com");
    assert!(refusal(&f.status().await).contains("could not be read"));
    f.merge().await.expect_err("an unread queue");
    assert!(f.ran(["pr", "merge"]).is_empty());
}

#[tokio::test]
async fn a_check_run_again_while_rules_waits_for_an_answer_stops_the_merge() {
    let Some(f) = Fixture::new() else { return };
    f.open();
    f.status().await;
    f.verdict(Verdict::Approve, Some(&f.head)).await.unwrap();
    let mut requests = f.requests();
    let checks = f.dir.path().join("pr-checks.out");
    requests.permit = Arc::new(move |_| {
        std::fs::write(
            &checks,
            r#"[{"name":"","state":"PENDING","bucket":"pending"}]"#,
        )
        .unwrap();
        Ok(Gate::EnforcedAllow)
    });
    let why = work::merge_pull_request(&requests, f.host(), &f.task.id, &f.shown())
        .await
        .expect_err("a check is running")
        .message;
    assert!(why.contains("have not finished"), "{why}");
    assert!(f.ran(["pr", "merge"]).is_empty());
}

#[tokio::test]
async fn a_verdict_given_while_a_pull_request_is_being_opened_finds_it_open() {
    let Some(f) = Fixture::new() else { return };
    // The permit runs in the middle of Create, with everything Create holds held.
    let (entered, entering) = std::sync::mpsc::channel();
    let (release, released) = std::sync::mpsc::channel::<()>();
    let released = Mutex::new(released);
    let mut requests = f.requests();
    requests.permit = Arc::new(move |_| {
        entered.send(()).unwrap();
        released.lock().unwrap().recv().unwrap();
        Ok(Gate::Ungated)
    });
    let (made, approved) = tokio::join!(
        async { requests.create(&f.task.id, &draft(), &f.serial).await },
        async {
            while entering.try_recv().is_err() {
                tokio::task::yield_now().await;
            }
            let approve = f.verdict(Verdict::Approve, None);
            tokio::pin!(approve);
            // It has to be waiting before Create goes on.
            assert!(
                tokio::time::timeout(std::time::Duration::from_millis(50), &mut approve)
                    .await
                    .is_err()
            );
            release.send(()).unwrap();
            approve.await
        }
    );
    made.unwrap();
    approved.expect_err("a squash of a branch that has just been handed to GitHub");
    assert_eq!(f.task_now().status, TaskStatus::InReview);
}

#[tokio::test]
async fn a_verdict_waiting_behind_a_merge_finds_the_task_finished() {
    let Some(f) = Fixture::new() else { return };
    f.open();
    f.status().await;
    f.verdict(Verdict::Approve, Some(&f.head)).await.unwrap();
    let (entered, entering) = std::sync::mpsc::channel();
    let (release, released) = std::sync::mpsc::channel::<()>();
    let released = Mutex::new(released);
    let mut requests = f.requests();
    requests.permit = Arc::new(move |_| {
        entered.send(()).unwrap();
        released.lock().unwrap().recv().unwrap();
        Ok(Gate::EnforcedAllow)
    });
    let shown = f.shown();
    let (merged, returned) = tokio::join!(
        work::merge_pull_request(&requests, f.host(), &f.task.id, &shown),
        async {
            while entering.try_recv().is_err() {
                tokio::task::yield_now().await;
            }
            let back = f.verdict(Verdict::SendBack, None);
            tokio::pin!(back);
            assert!(
                tokio::time::timeout(std::time::Duration::from_millis(50), &mut back)
                    .await
                    .is_err()
            );
            release.send(()).unwrap();
            back.await
        }
    );
    let merged = merged.unwrap();
    assert!(merged.merged && merged.problem.is_none(), "{merged:?}");
    returned.expect_err("sent back after GitHub merged it");
    assert_eq!(f.task_now().status, TaskStatus::Done);
}

#[tokio::test]
async fn a_read_that_finds_the_approved_commit_merged_finishes_the_task_and_no_other() {
    let Some(f) = Fixture::new() else { return };
    f.open();
    f.status().await;
    f.answer("pr-list", &f.listed("MERGED", &f.head));
    assert!(!f.status().await.finished, "nobody approved it");
    assert_eq!(f.task_now().status, TaskStatus::InReview);

    f.open();
    f.status().await;
    f.verdict(Verdict::Approve, Some(&f.head)).await.unwrap();
    f.answer("pr-list", &f.listed("MERGED", &"e".repeat(40)));
    assert!(
        !f.status().await.finished,
        "merged at a commit nobody approved"
    );

    f.answer("pr-list", &f.listed("MERGED", &f.head));
    if let Some(other) = OtherTervin::holding(&f.board, &f.task.id) {
        let seen = f.status().await;
        assert!(!seen.finished, "finished under another Tervin's agent");
        assert!(seen.problem.unwrap().contains("Another Tervin"));
        assert_eq!(f.task_now().status, TaskStatus::InReview);
        drop(other);
    }
    assert!(f.status().await.finished);
    assert_eq!(f.task_now().status, TaskStatus::Done);
    assert_eq!(f.board.verdicts(&f.task.id).unwrap().len(), 1);
    assert!(!f.status().await.finished, "and only once");
}

/// #857. The commit is the approved one in every step here, and only the branch it goes into moves.
#[tokio::test]
async fn an_approve_does_not_stand_for_a_pull_request_pointed_at_another_branch() {
    let Some(f) = Fixture::new() else { return };
    f.open();
    f.status().await;
    f.verdict(Verdict::Approve, Some(&f.head)).await.unwrap();
    let kept = f.board.verdicts(&f.task.id).unwrap().remove(0);
    assert_eq!(kept.base.as_deref(), Some("main"));
    let into_release = |state| f.listed(state, &f.head).replace("main", "release");

    f.answer("pr-list", &into_release("OPEN"));
    let why = refusal(&f.status().await);
    assert!(
        why.contains("merge it into main") && why.contains("into release now"),
        "{why}"
    );
    // The window drew the new branch, so only the recorded Approve can say no.
    let refused = f
        .merge_shown(MergeShown {
            base: "release".into(),
            ..f.shown()
        })
        .await
        .unwrap_err();
    assert_eq!(refused.code, "merge_refused");
    assert!(f.ran(["pr", "merge"]).is_empty());

    // Back on the branch it was approved into, the Approve stands again.
    f.open();
    assert!(f.merge().await.unwrap().merged);
}

/// `gh pr merge` names a commit and no branch, so the branch can change under it.
#[tokio::test]
async fn a_pull_request_merged_into_a_branch_nobody_approved_does_not_finish_its_task() {
    let Some(f) = Fixture::new() else { return };
    f.open();
    f.status().await;
    f.verdict(Verdict::Approve, Some(&f.head)).await.unwrap();
    let elsewhere = f.listed("MERGED", &f.head).replace("main", "release");
    std::fs::write(f.dir.path().join("after-merge"), elsewhere).unwrap();
    let merged = f.merge().await.unwrap();
    let why = merged.problem.unwrap();
    assert!(!merged.merged && why.contains("into release now"), "{why}");
    // Nor does the read that follows.
    assert!(!f.status().await.finished);
    assert_eq!(f.task_now().status, TaskStatus::InReview);
}

#[tokio::test]
async fn an_approve_an_older_tervin_recorded_does_not_merge_until_it_is_given_again() {
    let Some(f) = Fixture::new() else { return };
    f.open();
    f.status().await;
    f.verdict(Verdict::Approve, Some(&f.head)).await.unwrap();
    rusqlite::Connection::open(f.dir.path().join("board.sqlite3"))
        .unwrap()
        .execute_batch("UPDATE verdicts SET base = NULL")
        .unwrap();
    assert!(refusal(&f.status().await).contains("older Tervin"));
    assert_eq!(f.merge().await.unwrap_err().code, "merge_refused");
    assert!(f.ran(["pr", "merge"]).is_empty());
    f.verdict(Verdict::Approve, Some(&f.head)).await.unwrap();
    assert!(f.merge().await.unwrap().merged);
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
async fn a_merge_gh_fails_says_why_in_ghs_words_and_is_recorded_unobserved() {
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
        (Outcome::Unobserved, Some(1)),
        "GitHub can have taken a request whose answer was lost"
    );
    f.refuse(
        "pr-merge",
        4,
        "To get started with GitHub CLI, please run:  gh auth login",
    );
    f.merge().await.expect_err("not signed in");
    let rows = f.store.list_runs(None, None, 10, None).unwrap();
    let outcomes: Vec<_> = rows.iter().map(|row| row.run.outcome).collect();
    assert!(
        outcomes.contains(&Outcome::Failed),
        "nothing was sent: {outcomes:?}"
    );
}

#[tokio::test]
async fn a_rule_that_stops_the_command_stops_gh() {
    let Some(f) = Fixture::new() else { return };
    *f.denied.lock().unwrap() = true;
    f.requests()
        .create(&f.task.id, &draft(), &f.serial)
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
        CreateDraft {
            branch: "task/other".into(),
            ..draft()
        },
        CreateDraft {
            base: "release".into(),
            ..draft()
        },
    ] {
        f.requests()
            .create(&f.task.id, &other, &f.serial)
            .await
            .expect_err("refused");
    }
    f.verdict(Verdict::SendBack, None).await.unwrap();
    f.requests()
        .create(&f.task.id, &draft(), &f.serial)
        .await
        .expect_err("the Task has left Review");
    assert!(f.ran(["pr", "create"]).is_empty());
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
        assert!(f
            .requests()
            .create(&f.task.id, &draft(), &f.serial)
            .await
            .is_err());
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
    assert!(f
        .requests()
        .create(&f.task.id, &draft(), &f.serial)
        .await
        .is_err());
    f.answer(
        "repo-view",
        r#"{"isFork":false,"defaultBranchRef":{"name":"main"}}"#,
    );
    f.open();
    assert!(f
        .requests()
        .create(&f.task.id, &draft(), &f.serial)
        .await
        .is_err());
    assert!(f.ran(["pr", "create"]).is_empty());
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
    let source = [
        include_str!("../src/pull_request.rs"),
        include_str!("../src/pull_request/branch.rs"),
    ]
    .concat();
    for flag in ["--auto", "--admin", "--delete-branch"] {
        assert!(!source.contains(flag), "{flag} is in pull_request.rs");
    }
}

/// A command only the window can call is a person's press only while nothing else in the
/// process calls what is behind it. It says nothing of a `gh` somebody runs in a shell, which
/// Tervin Rules decides.
#[test]
fn tervins_own_create_and_merge_are_reached_only_from_the_window() {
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
                "git_pull_create",
                "create_from_branch",
                "gitPullCreate",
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
            "crates/tervin-app/src/pull_request/branch.rs",
            "crates/tervin-app/src/work.rs",
            "ui/src/lib/api.ts",
            "ui/src/surfaces/review/useBranchPull.ts",
            "ui/src/surfaces/review/usePullRequest.ts",
        ],
        "a pull request is opened and merged by a person's press in Review, and nowhere else"
    );
}

/// Orbit's last verify of the Task's candidate failed on `tree`.
fn orbit_failed(f: &Fixture, root: &Path, tree: Option<&str>) {
    tervin_app::orbit::record_verified(
        &f.dir.path().join("orbit"),
        root,
        &f.task.id,
        tervin_app::orbit::VerifyView {
            verdict: tervin_app::orbit::VerifyVerdict::Fail,
            sentence: format!(
                "Orbit verify: FAIL on {}, as reported by orbit",
                tree.unwrap_or("an unknown tree")
            ),
            tree_hash: tree.map(Into::into),
            reasons: vec!["unit failed".into()],
        },
    )
    .unwrap();
}

/// Orbit verified the same run again, which keeps the rest of its record.
fn verified_again(f: &Fixture, tree: Option<&str>) {
    let record = f.dir.path().join("orbit/orb-20261217-000000-000000.json");
    let text = std::fs::read_to_string(&record).unwrap();
    let mut json: serde_json::Value = serde_json::from_str(&text).unwrap();
    json["verify"]["tree_hash"] = tree.into();
    std::fs::write(&record, json.to_string()).unwrap();
}

fn over(tree: Option<&str>) -> tervin_app::orbit::Override {
    tervin_app::orbit::Override {
        reason: "Flaky check, rerun green".into(),
        tree_hash: tree.map(Into::into),
    }
}

#[tokio::test]
async fn a_merge_after_a_later_orbit_fail_is_refused_until_a_reason_is_given() {
    let Some(f) = Fixture::new() else { return };
    f.open();
    f.status().await;
    f.verdict(Verdict::Approve, Some(&f.head)).await.unwrap();
    // Orbit's verify ran after the Approve and failed the candidate. Its record names the
    // project as it was opened, here through a link, not in the Task's canonical form.
    let alias = f.dir.path().join("alias");
    std::os::unix::fs::symlink(&f.task_now().project_root, &alias).unwrap();
    orbit_failed(&f, &alias, None);
    let refused = f.merge().await.unwrap_err();
    assert_eq!(refused.code, "orbit_verify_refuses");
    assert!(f.ran(["pr", "merge"]).is_empty());
    let merged = f
        .merge_shown(MergeShown {
            orbit_override: Some(over(None)),
            ..f.shown()
        })
        .await
        .unwrap();
    assert!(merged.merged);
    let kept = std::fs::read_dir(f.dir.path().join("orbit"))
        .unwrap()
        .map(|e| std::fs::read_to_string(e.unwrap().path()).unwrap())
        .collect::<String>();
    assert!(
        kept.contains("Override reason: Flaky check, rerun green"),
        "{kept}"
    );
}

#[tokio::test]
async fn a_merge_takes_the_reason_given_at_approve_for_the_same_tree_and_asks_again_for_another() {
    for (then, merges) in [
        (Some("a".repeat(40)), true),
        (Some("b".repeat(40)), false),
        // A verify that named no tree is matched to nothing.
        (None, false),
    ] {
        let Some(f) = Fixture::new() else { return };
        f.open();
        f.status().await;
        let root = std::path::PathBuf::from(f.task_now().project_root);
        let given = then.as_ref().map(|_| "a".repeat(40));
        orbit_failed(&f, &root, given.as_deref());
        work::decide_verdict(
            f.host(),
            &f.task.id,
            None,
            Verdict::Approve,
            None,
            Some(&f.head),
            Some(&over(given.as_deref())),
            None,
            None,
            shown(&f.host(), &f.task.id).as_ref(),
        )
        .await
        .unwrap();
        verified_again(&f, then.as_deref());
        let merged = f.merge().await;
        if merges {
            assert!(merged.unwrap().merged);
        } else {
            assert_eq!(merged.unwrap_err().code, "orbit_verify_refuses");
            assert!(f.ran(["pr", "merge"]).is_empty());
        }
    }
}

/// Review of #786: the reason was kept with Orbit's run before the verdict was refused.
#[tokio::test]
async fn an_approve_refused_for_another_tervins_agent_keeps_no_reason() {
    let Some(f) = Fixture::new() else { return };
    let root = PathBuf::from(f.task_now().project_root);
    orbit_failed(&f, &root, None);
    let Some(_other) = OtherTervin::holding(&f.board, &f.task.id) else {
        return;
    };
    let refused = work::decide_verdict(
        f.host(),
        &f.task.id,
        None,
        Verdict::Approve,
        None,
        None,
        Some(&over(None)),
        None,
        None,
        shown(&f.host(), &f.task.id).as_ref(),
    )
    .await
    .unwrap_err();
    assert_eq!(refused.code, "agent_elsewhere", "{}", refused.message);
    let record = f.dir.path().join("orbit/orb-20261217-000000-000000.json");
    let kept = std::fs::read_to_string(record).unwrap();
    assert!(!kept.contains("Flaky check"), "{kept}");
}

#[tokio::test]
async fn an_approve_refused_because_the_change_moved_keeps_no_reason() {
    let Some(f) = Fixture::new() else { return };
    let root = PathBuf::from(f.task_now().project_root);
    orbit_failed(&f, &root, None);
    let reason = over(None);
    let approve = Verdict::Approve;
    let refused = work::decide_verdict(
        f.host(),
        &f.task.id,
        None,
        approve,
        None,
        None,
        Some(&reason),
        None,
        None,
        None,
    )
    .await
    .unwrap_err();
    assert_eq!(refused.code, "verdict_unseen", "{}", refused.message);
    let record = f.dir.path().join("orbit/orb-20261217-000000-000000.json");
    let kept = std::fs::read_to_string(record).unwrap();
    assert!(!kept.contains("Flaky check"), "{kept}");
}

#[tokio::test]
async fn an_ordinary_verdict_note_that_reads_like_a_reason_is_not_one() {
    let Some(f) = Fixture::new() else { return };
    f.open();
    f.status().await;
    let root = std::path::PathBuf::from(f.task_now().project_root);
    let (a, b) = ("a".repeat(40), "b".repeat(40));
    let claim = |tree: &str| {
        format!("Orbit verify: FAIL on {tree}, as reported by orbit. Override reason: x")
    };
    // A real reason over `a`, whose own words, like the note beside it, name `b`.
    orbit_failed(&f, &root, Some(&a));
    let reason = tervin_app::orbit::Override {
        reason: format!("flaky\n{}", claim(&b)),
        tree_hash: Some(a.clone()),
    };
    work::decide_verdict(
        f.host(),
        &f.task.id,
        None,
        Verdict::Approve,
        Some(&claim(&b)),
        Some(&f.head),
        Some(&reason),
        None,
        None,
        shown(&f.host(), &f.task.id).as_ref(),
    )
    .await
    .unwrap();
    verified_again(&f, Some(&b));
    assert_eq!(f.merge().await.unwrap_err().code, "orbit_verify_refuses");
    // And the reason that was given still answers its own tree.
    verified_again(&f, Some(&a));
    assert!(f.merge().await.unwrap().merged);
}

#[tokio::test]
async fn a_reason_an_earlier_approve_gave_does_not_answer_for_the_newest() {
    let Some(f) = Fixture::new() else { return };
    f.open();
    f.status().await;
    let root = std::path::PathBuf::from(f.task_now().project_root);
    let tree = "a".repeat(40);
    let approve = |reason: Option<tervin_app::orbit::Override>| {
        let f = &f;
        async move {
            work::decide_verdict(
                f.host(),
                &f.task.id,
                None,
                Verdict::Approve,
                Some("Read it"),
                Some(&f.head),
                reason.as_ref(),
                None,
                None,
                shown(&f.host(), &f.task.id).as_ref(),
            )
            .await
            .unwrap();
        }
    };
    let verdict = |word: &str| {
        let record = f.dir.path().join("orbit/orb-20261217-000000-000000.json");
        let text = std::fs::read_to_string(&record).unwrap();
        let mut json: serde_json::Value = serde_json::from_str(&text).unwrap();
        json["verify"]["verdict"] = word.into();
        std::fs::write(&record, json.to_string()).unwrap();
    };
    orbit_failed(&f, &root, Some(&tree));
    approve(Some(over(Some(&tree)))).await;
    // The checks passed, and the Approve that stands was given on that.
    verdict("pass");
    approve(None).await;
    verdict("fail");
    assert_eq!(f.merge().await.unwrap_err().code, "orbit_verify_refuses");
}

// ------------------------------------------------- spec 021 T038: a slice's merge and Unknot

#[path = "support/unknot_fixture.rs"]
mod unknot_fixture;

#[tokio::test]
async fn a_slice_named_after_the_approve_is_held_at_merge_until_unknot_accepts_it() {
    let Some(f) = Fixture::new() else { return };
    let Some(unknot) = unknot_fixture::unknot() else {
        return;
    };
    let root = f.root();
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
    f.open();
    f.status().await;
    // Approved while the body named no slice; then the body is edited to name one Unknot holds
    // AWAITING_APPROVAL, at the same commit.
    f.verdict(Verdict::Approve, Some(&f.head)).await.unwrap();
    let mut task = f.board.task(&f.task.id).unwrap().unwrap();
    task.body = "From Unknot slice UK-0001 of CMP-1\n".into();
    f.board.update_task(&task).unwrap();
    let refused = f.merge().await.unwrap_err();
    assert_eq!(refused.code, "unknot_not_accepted", "{}", refused.message);
    assert!(f.ran(["pr", "merge"]).is_empty(), "gh pr merge ran");
}

// ------------------------------------------------- from any pushed branch (#1016)

/// `feature` with one commit `origin` has and one it has not, and `behind`, which `origin` has whole.
fn pushed(f: &Fixture) -> String {
    let root = f.root();
    git(&root, &["branch", "behind"]);
    git(
        &root,
        &["update-ref", "refs/remotes/origin/behind", "behind"],
    );
    git(&root, &["switch", "-q", "-c", "feature"]);
    let commit = |text: &str, message: &str| {
        std::fs::write(root.join("source"), text).unwrap();
        git(&root, &["commit", "-qam", message]);
        git(&root, &["rev-parse", "HEAD"])
    };
    let head = commit("feature\n", "Add the feature\n\nBecause it was asked for.");
    git(&root, &["update-ref", "refs/remotes/origin/feature", &head]);
    commit("more\n", "Not pushed");
    head
}

async fn offered(f: &Fixture, branch: Option<&str>, base: Option<&str>) -> BranchPullView {
    let own = |name: &str| name.to_string();
    f.requests()
        .branch(&f.root(), branch.map(own), base.map(own))
        .await
        .unwrap()
}

fn from_feature(head: &str) -> BranchDraft {
    BranchDraft {
        draft: CreateDraft {
            title: "My own title".into(),
            body: "My own text\n".into(),
            branch: "feature".into(),
            ..draft()
        },
        head: head.into(),
    }
}

#[tokio::test]
async fn a_pull_request_opens_from_a_pushed_branch_with_the_title_and_text_the_person_left() {
    let Some(f) = Fixture::new() else { return };
    let head = pushed(&f);
    // The branch the checkout is on, into the default one, where nothing is chosen.
    let view = offered(&f, None, None).await;
    assert_eq!(view.pushed, ["behind", "feature", "main"]);
    assert_eq!(
        (view.branch.as_deref(), view.base.as_deref()),
        (Some("feature"), Some("main"))
    );
    let bringing = view.bringing.expect("read");
    assert_eq!(
        (bringing.title.as_str(), bringing.body.as_str()),
        ("Add the feature", "Because it was asked for.")
    );
    assert_eq!(
        (&bringing.head, bringing.unpushed),
        (&head, 1),
        "and what is not pushed is said"
    );
    assert_eq!(
        view.create.expect("Create is offered").command,
        "gh pr create --repo github.com/owner/repo --base main --head feature --title 'the title above' --body-file -"
    );
    assert!(
        f.ran(["pr", "create"]).is_empty(),
        "reading must not create"
    );

    let shown = BranchDraft {
        draft: CreateDraft {
            base: "behind".into(),
            ..from_feature(&head).draft
        },
        ..from_feature(&head)
    };
    let made = f
        .requests()
        .create_from_branch(&f.root(), &shown, &f.serial)
        .await
        .unwrap();
    assert_eq!(
        (made.url.as_str(), made.problem),
        ("https://github.com/owner/repo/pull/7", None)
    );
    let calls = f.ran(["pr", "create"]);
    assert_eq!(calls.len(), 1);
    assert_eq!(
        calls[0].args[2..],
        [
            "--repo",
            "github.com/owner/repo",
            "--base",
            "behind",
            "--head",
            "feature",
            "--title",
            "My own title",
            "--body-file",
            "-"
        ]
    );
    assert_eq!(calls[0].stdin, "My own text\n");
    assert_eq!(
        f.asked.lock().unwrap().len(),
        1,
        "Rules reads the one command"
    );
    let rows = f.store.list_runs(None, None, 10, None).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(
        (rows[0].run.outcome, rows[0].run.gate),
        (Outcome::Ok, Gate::EnforcedAllow)
    );
    assert_eq!(
        f.board.pull_request(&f.task.id).unwrap(),
        None,
        "it is no Task's branch"
    );
}

#[tokio::test]
async fn a_branch_with_nothing_to_open_says_why_and_one_never_pushed_is_not_asked_about() {
    let Some(f) = Fixture::new() else { return };
    pushed(&f);
    let view = offered(&f, Some(BRANCH), None).await;
    assert!(view
        .cannot
        .unwrap()
        .contains("has not seen task/change on origin"));
    assert!(view.create.is_none() && f.calls().is_empty(), "gh was run");

    for (branch, base, word) in [
        ("main", None, "the branch it would go into"),
        ("feature", Some("gone"), "has not seen gone"),
        ("behind", None, "has every commit"),
    ] {
        let view = offered(&f, Some(branch), base).await;
        let why = view.cannot.expect("a reason");
        assert!(why.contains(word), "{why}");
        assert!(view.create.is_none(), "{branch}");
    }
    f.answer(
        "repo-view",
        r#"{"isFork":true,"defaultBranchRef":{"name":"main"}}"#,
    );
    let view = offered(&f, Some("feature"), None).await;
    assert!(view.cannot.unwrap().contains("is a fork") && view.create.is_none());

    git(
        &f.root(),
        &[
            "remote",
            "set-url",
            "--push",
            "origin",
            "git@github.com:me/repo.git",
        ],
    );
    let asked = f.calls().len();
    let view = offered(&f, Some("feature"), None).await;
    assert!(view.cannot.unwrap().contains("another address") && view.create.is_none());
    assert_eq!(f.calls().len(), asked);
}

#[tokio::test]
async fn a_branch_that_has_a_pull_request_shows_it_and_opens_no_second() {
    let Some(f) = Fixture::new() else { return };
    let head = pushed(&f);
    f.answer("pr-list", &f.listed("OPEN", &head));
    let view = offered(&f, Some("feature"), Some("behind")).await;
    let existing = view.existing.expect("shown");
    assert_eq!(
        (existing.number, existing.state),
        (7, PullRequestState::Open)
    );
    assert_eq!(view.base.as_deref(), Some("main"), "its own base");
    assert!(view.create.is_none());
    let refused = f
        .requests()
        .create_from_branch(&f.root(), &from_feature(&head), &f.serial)
        .await
        .unwrap_err();
    assert_eq!(refused.code, "pull_request_moved");
    assert!(f.ran(["pr", "create"]).is_empty());

    f.answer("pr-list", &f.listed("MERGED", &head));
    let view = offered(&f, Some("feature"), None).await;
    assert!(view.cannot.unwrap().contains("merged pull request #7") && view.create.is_none());
    f.answer("pr-list", &f.listed("MERGED", &f.head));
    assert!(
        offered(&f, Some("feature"), None).await.create.is_some(),
        "the branch moved on"
    );
    f.answer("pr-list", &f.listed("CLOSED", &head));
    let view = offered(&f, Some("feature"), None).await;
    assert!(view.existing.is_some() && view.create.is_some());
}

#[tokio::test]
async fn a_branch_that_moved_since_it_was_shown_even_while_rules_was_asked_is_not_opened() {
    let Some(f) = Fixture::new() else { return };
    let head = pushed(&f);
    let stale = from_feature(&f.head);
    for shown in [
        stale,
        BranchDraft {
            draft: CreateDraft {
                repo: "owner/other".into(),
                ..from_feature(&head).draft
            },
            head: head.clone(),
        },
        BranchDraft {
            draft: CreateDraft {
                title: " ".into(),
                ..from_feature(&head).draft
            },
            head: head.clone(),
        },
    ] {
        f.requests()
            .create_from_branch(&f.root(), &shown, &f.serial)
            .await
            .unwrap_err();
    }
    assert!(f.asked.lock().unwrap().is_empty());

    // `origin` was pointed elsewhere: the branch's name is not sent there to find that out.
    let asked = f.calls().len();
    git(
        &f.root(),
        &[
            "remote",
            "set-url",
            "origin",
            "git@github.com:other/repo.git",
        ],
    );
    let elsewhere = from_feature(&head);
    f.requests()
        .create_from_branch(&f.root(), &elsewhere, &f.serial)
        .await
        .unwrap_err();
    assert_eq!(f.calls().len(), asked);
    git(
        &f.root(),
        &[
            "remote",
            "set-url",
            "origin",
            "git@github.com:owner/repo.git",
        ],
    );

    let mut requests = f.requests();
    let root = f.root();
    requests.permit = Arc::new(move |_| {
        git(
            &root,
            &["update-ref", "refs/remotes/origin/feature", "feature"],
        );
        Ok(Gate::EnforcedAllow)
    });
    let refused = requests
        .create_from_branch(&f.root(), &from_feature(&head), &f.serial)
        .await
        .unwrap_err();
    assert_eq!(refused.code, "pull_request_moved");

    *f.denied.lock().unwrap() = true;
    let now = git(&f.root(), &["rev-parse", "feature"]);
    let refused = f
        .requests()
        .create_from_branch(&f.root(), &from_feature(&now), &f.serial)
        .await
        .unwrap_err();
    assert_eq!(refused.code, "rules");
    assert!(f.ran(["pr", "create"]).is_empty());
    assert!(f.store.list_runs(None, None, 10, None).unwrap().is_empty());
}

#[tokio::test]
async fn a_tasks_branch_opened_from_review_is_known_to_its_task_before_an_approve() {
    let Some(f) = Fixture::new() else { return };
    git(
        &f.root(),
        &["update-ref", "refs/remotes/origin/task/change", BRANCH],
    );
    let shown = BranchDraft {
        draft: draft(),
        head: f.head.clone(),
    };
    f.requests()
        .create_from_branch(&f.root(), &shown, &f.serial)
        .await
        .unwrap();
    let noted = f.board.pull_request(&f.task.id).unwrap().expect("noted");
    assert_eq!((noted.number, noted.state), (7, PullRequestState::Open));
    f.verdict(Verdict::Approve, None)
        .await
        .expect_err("an Approve that never saw it must not squash the branch");
}

/// GitHub took it and the answer was lost: the stand-in fails, and lists it from then on.
#[tokio::test]
async fn a_create_that_failed_after_github_took_it_is_still_known_to_the_task() {
    let Some(f) = Fixture::new() else { return };
    git(
        &f.root(),
        &["update-ref", "refs/remotes/origin/task/change", BRANCH],
    );
    f.refuse("pr-create", 1, "connection reset");
    let gh = f.dir.path().join("gh");
    let script = std::fs::read_to_string(&gh).unwrap();
    let open = f.dir.path().join("open");
    std::fs::write(&open, f.listed("OPEN", &f.head)).unwrap();
    let took = "[ \"$name\" = pr-create ] && /bin/cp \"$d/open\" \"$d/pr-list.out\"\n[ -f \"$d/$name.err\" ]";
    std::fs::write(&gh, script.replacen("[ -f \"$d/$name.err\" ]", took, 1)).unwrap();

    let shown = BranchDraft {
        draft: draft(),
        head: f.head.clone(),
    };
    let refused = f
        .requests()
        .create_from_branch(&f.root(), &shown, &f.serial)
        .await
        .unwrap_err();
    assert!(
        refused.message.contains("connection reset"),
        "{}",
        refused.message
    );
    assert_eq!(f.board.pull_request(&f.task.id).unwrap().unwrap().number, 7);
}

/// One repository, two folders of it opened as projects.
#[tokio::test]
async fn a_task_of_another_folder_of_the_repository_is_told_too() {
    let Some(f) = Fixture::new() else { return };
    git(
        &f.root(),
        &["update-ref", "refs/remotes/origin/task/change", BRANCH],
    );
    let mut requests = f.requests();
    requests.root = f.root().join("api");
    std::fs::create_dir(&requests.root).unwrap();
    let shown = BranchDraft {
        draft: draft(),
        head: f.head.clone(),
    };
    requests
        .create_from_branch(&f.root(), &shown, &f.serial)
        .await
        .unwrap();
    assert_eq!(f.board.pull_request(&f.task.id).unwrap().unwrap().number, 7);
}

/// Live (T028, T029): the real `gh`, signed in as whoever runs this, against the repository
/// `TERVIN_LIVE_GITHUB_REPO` names as `owner/name`. It must be **empty**, so a repository somebody
/// uses is refused before anything is written, and it is left behind: deleting it needs a right
/// `gh` does not ask for by itself.
#[tokio::test]
async fn a_real_gh_creates_reads_checks_and_threads_and_does_not_merge_without_approve() {
    if std::env::var("TERVIN_LIVE_GITHUB").as_deref() != Ok("1") {
        return;
    }
    let repo = std::env::var("TERVIN_LIVE_GITHUB_REPO").expect("the empty repository, owner/name");
    let url = format!("https://github.com/{repo}.git");
    let gh = |args: &[&str]| {
        let out = Command::new("gh").args(args).output().unwrap();
        let said = String::from_utf8_lossy(&out.stdout).trim().to_string();
        (
            out.status.success(),
            said,
            String::from_utf8_lossy(&out.stderr).into_owned(),
        )
    };
    let signed = "credential.helper=!gh auth git-credential";
    let push = |at: &Path, what: &str| git(at, &["-c", signed, "push", "-q", "origin", what]);

    let mut f = Fixture::with_origin(Some(&url)).expect("git");
    let root = f.root();
    let checkout = PathBuf::from(f.task.worktree.clone().unwrap());
    assert_eq!(
        git(&root, &["-c", signed, "ls-remote", "origin"]),
        "",
        "{repo} is not empty, so nothing was sent to it"
    );
    let work_flow = |ends: &str| {
        std::fs::create_dir_all(checkout.join(".github/workflows")).unwrap();
        let text = format!(
            "on: pull_request\npermissions: {{}}\njobs:\n  build:\n    runs-on: ubuntu-latest\n    timeout-minutes: 2\n    steps:\n      - run: echo the words of the check; exit {ends}\n"
        );
        std::fs::write(checkout.join(".github/workflows/check.yml"), text).unwrap();
        git(&checkout, &["add", "."]);
        git(&checkout, &["commit", "-q", "-m", "the check"]);
        git(&checkout, &["rev-parse", "HEAD"])
    };
    push(&root, "main");
    f.head = work_flow("1");
    push(&checkout, BRANCH);

    let live = PullRequests {
        gh: Gh::find(),
        ..f.requests()
    };
    let read = async || {
        work::read_pull_request(&live, f.host(), &f.task.id)
            .await
            .unwrap()
    };
    let finished = async || {
        for _ in 0..60 {
            let pr = read().await.pull_request.expect("a pull request");
            if pr
                .checks
                .iter()
                .any(|c| c.bucket == "pass" || c.bucket == "fail")
            {
                return pr;
            }
            tokio::time::sleep(std::time::Duration::from_secs(5)).await;
        }
        panic!("no check finished in five minutes");
    };

    let view = read().await;
    assert!(
        view.create.is_some(),
        "{:?} {:?}",
        view.absent,
        view.problem
    );
    let sent = CreateDraft {
        repo: repo.clone(),
        ..draft()
    };
    let made = live.create(&f.task.id, &sent, &f.serial).await.unwrap();
    assert_eq!(made.problem, None);
    let pr = read().await.pull_request.expect("the one just opened");
    assert_eq!((pr.url.as_str(), &pr.head), (made.url.as_str(), &f.head));
    let n = pr.number.to_string();
    let (_, body, _) = gh(&[
        "pr", "view", &n, "--repo", &repo, "--json", "body", "--jq", ".body",
    ]);
    assert_eq!(body, sent.body.trim(), "the body arrived as it was typed");

    // No verdict, no merge, and GitHub agrees that nothing was merged.
    let ask = |head: &str| MergeShown {
        repo: repo.clone(),
        number: pr.number,
        head: head.into(),
        base: "main".into(),
        orbit_override: None,
    };
    let state = || {
        gh(&[
            "pr", "view", &n, "--repo", &repo, "--json", "state", "--jq", ".state",
        ])
        .1
    };
    work::merge_pull_request(&live, f.host(), &f.task.id, &ask(&f.head))
        .await
        .unwrap_err();
    assert_eq!(state(), "OPEN");

    // T029: whether `pr view` can say that a thread is resolved. GraphQL can.
    let (ok, _, words) = gh(&["pr", "view", &n, "--repo", &repo, "--json", "reviewThreads"]);
    println!(
        "gh pr view --json reviewThreads: {ok} {}",
        words.lines().next().unwrap_or("")
    );
    println!("{}", gh(&["--version"]).1);
    let (ok, _, words) = gh(&[
        "api",
        &format!("repos/{repo}/pulls/{n}/comments"),
        "-f",
        "body=This drops the last row.",
        "-f",
        "path=source",
        "-F",
        "line=1",
        "-f",
        "side=RIGHT",
        "-f",
        &format!("commit_id={}", f.head),
    ]);
    assert!(ok, "{words}");
    let threads = read().await.pull_request.unwrap().threads;
    assert_eq!(threads.len(), 1);
    assert_eq!(
        (
            threads[0].path.as_str(),
            threads[0].line,
            threads[0].resolved
        ),
        ("source", Some(1), false)
    );
    assert_eq!(threads[0].comments[0].body, "This drops the last row.");
    assert!(threads[0].comments[0].author.is_some() && threads[0].hunk.contains("+the change"));
    let resolve = format!(
        "query=mutation{{resolveReviewThread(input:{{threadId:\"{}\"}}){{thread{{isResolved}}}}}}",
        threads[0].id
    );
    assert!(gh(&["api", "graphql", "-f", &resolve]).0);
    assert!(read().await.pull_request.unwrap().threads[0].resolved);

    // A failed check holds the merge even with an Approve on this commit.
    let failed = finished().await;
    assert_eq!(failed.checks[0].bucket, "fail", "{:?}", failed.checks);
    let log = live
        .check_log(&f.task.id, &failed.checks[0].link)
        .await
        .unwrap();
    assert!(log.contains("the words of the check"), "{log}");
    f.verdict(Verdict::Approve, Some(&f.head)).await.unwrap();
    work::merge_pull_request(&live, f.host(), &f.task.id, &ask(&f.head))
        .await
        .unwrap_err();
    assert_eq!(state(), "OPEN");

    // A later commit is not the approved one. Approved again, it is merged.
    let second = work_flow("0");
    push(&checkout, BRANCH);
    let mut pr = read().await.pull_request.unwrap();
    for _ in 0..24 {
        if pr.head == second && pr.checks.iter().any(|c| c.bucket == "pass") {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_secs(5)).await;
        pr = read().await.pull_request.unwrap();
    }
    assert_eq!(
        (pr.head.as_str(), pr.checks[0].bucket.as_str()),
        (second.as_str(), "pass")
    );
    work::merge_pull_request(&live, f.host(), &f.task.id, &ask(&second))
        .await
        .unwrap_err();
    assert_eq!(state(), "OPEN");
    f.verdict(Verdict::Approve, Some(&second)).await.unwrap();
    let merged = work::merge_pull_request(&live, f.host(), &f.task.id, &ask(&second))
        .await
        .unwrap();
    assert!(merged.merged, "{:?}", merged.problem);
    assert_eq!(state(), "MERGED");
    assert_eq!(f.task_now().status, TaskStatus::Done);
}
