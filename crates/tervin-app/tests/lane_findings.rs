//! The Block join (spec 026 US3), on a real board and a real Block store, and the Ponytail check
//! up to registration, which needs a window: a stand-in `claude` over real pipes, started by the
//! code a Thread is started with. No real Claude has answered a check.

mod throwaway_home;

use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use agent_runtime::runtime::LaunchedSession;
use block_engine::{Block, BlockStatus, Store};
use tervin_app::commands::{execution_identity, CommandError, ResolvedLaunch, StartedThread};
use tervin_app::host_plugins::{
    Host, HostAnswer, HostPluginRow, HostPlugins, HostReport, PluginCell,
};
use tervin_app::lane_findings::{
    check_ended, check_unanswered, join_blocks, named, ponytail_on_claude, start_check, CheckEnded,
};
use tervin_app::reviewers::{read_reviewers, KeepOn, ToolReviewer};
use tervin_app::state::{AppState, ThreadRuntime};
use tervin_app::work::{create_task, give_verdict, move_task, project_key, TaskDraft, VerdictHost};
use tervin_core::{PaneId, SessionId, TaskId, Verdict};
use tervin_work::findings::{ReviewFinding, Side};
use tervin_work::{FindingState, KeptFinding, Store as Board, TaskStatus};

struct Fixture {
    _dir: tempfile::TempDir,
    tree: PathBuf,
    board: Board,
    blocks: Store,
    task: TaskId,
}

fn fixture() -> Fixture {
    let dir = tempfile::tempdir().unwrap();
    let tree = dir.path().canonicalize().unwrap().join("tree");
    std::fs::create_dir_all(tree.join("crates")).unwrap();
    let board = Board::open(&dir.path().join("board.sqlite3")).unwrap();
    let draft = TaskDraft {
        spec_id: None,
        title: "Cache".into(),
        body: String::new(),
        role_id: None,
        execution_mode: None,
        isolation: None,
    };
    let task = create_task(&board, "/p", &draft).unwrap().task.id;
    Fixture {
        _dir: dir,
        tree,
        board,
        blocks: Store::open_in_memory().unwrap(),
        task,
    }
}

impl Fixture {
    fn keep(&self, id: &str, reviewer: &str, failing_case: &str) {
        self.board
            .save_findings(&[KeptFinding {
                id: id.into(),
                task_id: self.task.clone(),
                run_id: "run-1".into(),
                reviewer: reviewer.into(),
                head: None,
                finding: ReviewFinding {
                    id: None,
                    path: "src/a.rs".into(),
                    line: 1,
                    end_line: None,
                    side: Side::New,
                    severity: None,
                    text: "Off by one.".into(),
                    failing_case: Some(failing_case.into()),
                    evidence: None,
                    cut: Vec::new(),
                },
                patch: None,
                diff_mark: String::new(),
                not_drawn: 0,
                state: FindingState::Candidate,
                judged_by: None,
                judged_at: None,
                created_at: tervin_core::now(),
            }])
            .unwrap();
    }

    fn ran(&self, command: &str, cwd: &Path, exit: Option<i32>) -> Block {
        let mut block = Block::new(
            PaneId::new(),
            SessionId::new(),
            command,
            cwd.display().to_string(),
            "localhost",
        );
        block.exit_code = exit;
        block.status = BlockStatus::from_exit_code(exit);
        self.blocks.upsert_block(&block).unwrap();
        block
    }

    /// The findings after a join, and as the board then holds them.
    fn joined(&self) -> Vec<KeptFinding> {
        let mut findings = self.board.findings(&self.task).unwrap();
        join_blocks(&self.board, &self.blocks, &self.tree, &mut findings).unwrap();
        assert_eq!(findings, self.board.findings(&self.task).unwrap());
        findings
    }
}

#[test]
fn a_block_with_the_failing_case_and_a_non_zero_exit_verifies_the_finding_and_exit_zero_does_not() {
    let f = fixture();
    let case = "cargo test -p a empty_list";
    f.ran(case, &f.tree, Some(101));
    f.keep("fnd_a", "ponytail", case);
    f.keep("fnd_b", "ponytail", "cargo test -p b");
    let candidate = |why: &str| {
        for kept in f.joined() {
            assert_eq!(kept.state, FindingState::Candidate, "{why}");
            assert_eq!(kept.judged_by, None, "{why}");
        }
    };
    candidate("it ran before the review");
    f.ran(case, &f.tree, Some(0));
    candidate("it passed");
    f.ran(case, &f.tree, None);
    candidate("no exit was reported");
    f.ran(case, &f.tree, Some(130));
    candidate("somebody stopped it");
    f.ran(&format!("{case} --quiet"), &f.tree, Some(1));
    candidate("another command failed");
    f.ran(case, f.tree.parent().unwrap(), Some(1));
    candidate("it failed in another checkout");
    let mut far = Block::new(
        PaneId::new(),
        SessionId::new(),
        case,
        f.tree.display().to_string(),
        "ssh build",
    );
    far.exit_code = Some(1);
    far.status = BlockStatus::Failed;
    f.blocks.upsert_block(&far).unwrap();
    candidate("only a shell on another machine said so");

    let block = f.ran(case, &f.tree.join("crates"), Some(101));
    let found = f.joined();
    assert_eq!(found[0].state, FindingState::Verified);
    assert_eq!(
        found[0].judged_by.as_deref(),
        Some(format!("block {}, exit 101", block.id).as_str())
    );
    assert!(found[0].judged_at.is_some());
    assert_eq!(
        found[1].state,
        FindingState::Candidate,
        "its own case never ran"
    );
    // A later failure does not rewrite which Block it was.
    f.ran(case, &f.tree, Some(1));
    assert_eq!(f.joined(), found);
}

#[test]
fn a_prose_failing_case_is_never_matched_to_a_block() {
    let f = fixture();
    let prose = "an empty list returns 1";
    f.keep("fnd_a", "ponytail", prose);
    f.keep("fnd_b", "stack-partner:codex", "false");
    f.keep("fnd_c", "ponytail", "false\ntrue");
    // Pasted at a prompt, prose is a command the shell could not find or could not run.
    f.ran(prose, &f.tree, Some(127));
    f.ran(prose, &f.tree, Some(126));
    f.ran("false", &f.tree, Some(1));
    f.ran("false\ntrue", &f.tree, Some(1));
    for kept in f.joined() {
        assert_eq!(kept.state, FindingState::Candidate, "{}", kept.id);
    }
}

/// Records its argv and what it was sent, then answers with `answer.txt`, or never without one.
const CLAUDE: &str = r#"#!/usr/bin/python3
import json, os, sys
here = os.path.dirname(os.path.abspath(__file__))
def send(obj):
    print(json.dumps(obj), flush=True)
def opened():
    # What Claude Code's own SessionStart hook would say, straight to Tervin's socket.
    import socket
    if "--settings" not in sys.argv: return
    hooks = json.load(open(sys.argv[sys.argv.index("--settings") + 1]))["hooks"]
    with socket.socket(socket.AF_UNIX) as tervin:
        tervin.connect(hooks["SessionStart"][0]["hooks"][0]["args"][1])
        tervin.sendall(b'{"hook_event_name": "SessionStart"}\n')
        tervin.recv(4096)
opened()
for line in sys.stdin:
    msg = json.loads(line)
    if msg.get("type") == "control_request":
        send({"type": "control_response", "response": {
            "subtype": "success", "request_id": msg["request_id"], "response": {}}})
    elif msg.get("type") == "user":
        with open(os.path.join(here, "seen.json"), "w") as out:
            json.dump({"argv": sys.argv[1:], "cwd": os.getcwd(), "message": msg}, out)
        answer = os.path.join(here, "answer.txt")
        calls = os.path.join(here, "calls.json")
        if os.path.exists(calls):
            name, failed = json.load(open(calls))
            send({"type": "assistant", "message": {"content": [
                {"type": "tool_use", "id": "t1", "name": name, "input": {}}]}})
            send({"type": "user", "message": {"content": [
                {"type": "tool_result", "tool_use_id": "t1", "is_error": failed, "content": "x"}]}})
        if os.path.exists(answer):
            send({"type": "result", "subtype": "success", "is_error": False,
                  "result": open(answer).read(), "session_id": "s1", "num_turns": 1})
"#;

const DIFF: &str = "diff --git a/src/a.rs b/src/a.rs\n--- a/src/a.rs\n+++ b/src/a.rs\n@@ -1 +1 @@\n-let a = 1;\n+let a = 2;\n";
const FINDING: &str = r#"{"schema":"tervin.findings/v1","findings":[{"path":"src/a.rs","line":1,"text":"Two where one was meant.","failing_case":"cargo test one"}]}"#;

/// `AppState::new` reads `HOME`, one value per process: tests take turns.
static HOME: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

fn git(dir: &Path, args: &[&str]) {
    let out = std::process::Command::new("git")
        .args([
            "-c",
            "user.name=t",
            "-c",
            "user.email=t@t",
            "-c",
            "commit.gpgsign=false",
        ])
        .args(args)
        .current_dir(dir)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
}

/// A Task in Review holding a real worktree, and a profile whose `claude` is the stand-in.
struct Lane {
    _turn: tokio::sync::MutexGuard<'static, ()>,
    _home: throwaway_home::ThrowawayHome,
    at: PathBuf,
    state: Arc<AppState>,
    task: TaskId,
    tree: String,
    identity: String,
}

impl Lane {
    async fn new() -> Option<Self> {
        if !Path::new("/usr/bin/python3").is_file() {
            return None;
        }
        let turn = HOME.lock().await;
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        let at = home.path().canonicalize().unwrap();
        let claude = at.join("claude");
        std::fs::write(&claude, CLAUDE).unwrap();
        std::fs::set_permissions(&claude, std::fs::Permissions::from_mode(0o755)).unwrap();
        let config = tervin_core::paths::config_dir();
        std::fs::create_dir_all(&config).unwrap();
        std::fs::write(
            config.join("agents.toml"),
            format!(
                "[[profile]]\nid = \"claude\"\nname = \"Claude\"\nruntime_id = \"claude-code\"\nbinary = \"{}\"\n",
                claude.display()
            ),
        )
        .unwrap();
        let project = at.join("project");
        std::fs::create_dir_all(&project).unwrap();
        git(&project, &["init", "-q", "-b", "main"]);
        git(&project, &["commit", "-q", "--allow-empty", "-m", "first"]);
        git(
            &project,
            &["worktree", "add", "-q", "-b", "task/a", "../tree"],
        );
        let state = AppState::new().unwrap();
        *state.project_root.lock() = project.clone();
        let project = project_key(&project);
        let draft = TaskDraft {
            spec_id: None,
            title: "Cache".into(),
            body: String::new(),
            role_id: None,
            execution_mode: None,
            isolation: None,
        };
        let task = create_task(&state.work, &project, &draft).unwrap().task.id;
        let tree = at.join("tree").display().to_string();
        let identity = execution_identity(&state.profile(Some("claude")).unwrap());
        for to in [TaskStatus::InProgress, TaskStatus::InReview] {
            move_task(&state.work, &project, &task, to, None).unwrap();
        }
        Some(Self {
            _turn: turn,
            _home: home,
            at,
            state,
            task,
            tree,
            identity,
        })
    }

    fn holds_the_tree(&self) {
        self.state
            .work
            .set_task_checkout(&self.task, "task/a", &self.tree, tervin_core::now())
            .unwrap();
    }

    async fn start(&self) -> Result<(ResolvedLaunch, StartedThread), CommandError> {
        self.start_as(&self.identity).await
    }

    async fn start_as(
        &self,
        identity: &str,
    ) -> Result<(ResolvedLaunch, StartedThread), CommandError> {
        self.start_by(identity, None).await
    }

    async fn start_by(
        &self,
        identity: &str,
        by: Option<ToolReviewer>,
    ) -> Result<(ResolvedLaunch, StartedThread), CommandError> {
        let on = KeepOn {
            task_id: self.task.clone(),
            diff_mark: "1.2".into(),
        };
        tokio::time::timeout(
            Duration::from_secs(30),
            start_check(
                &self.state,
                "claude",
                identity,
                self.tree.clone(),
                DIFF.into(),
                on,
                by,
            ),
        )
        .await
        .expect("the launch timed out")
    }

    /// What the window is told, read off the check's own events as the pump reads them.
    async fn ended(&self, started: &mut StartedThread) -> CheckEnded {
        loop {
            let event =
                tokio::time::timeout(Duration::from_secs(30), started.launched.events.recv())
                    .await
                    .expect("the check never ended")
                    .expect("the stream closed before the check ended");
            if let Some(ended) = check_ended(&self.state.work, &started.thread_id, &event.payload) {
                return ended;
            }
        }
    }
}

fn code<T>(refused: Result<T, CommandError>) -> String {
    refused.err().expect("it was not refused").code
}

#[tokio::test]
async fn a_lane_thread_is_read_only_and_its_last_message_is_read_into_the_one_shape() {
    let Some(lane) = Lane::new().await else {
        return;
    };
    lane.holds_the_tree();
    let many = |n: usize| {
        let one = serde_json::json!({"path": "src/a.rs", "line": 1, "text": "x"});
        serde_json::json!({ "findings": vec![one; n] }).to_string()
    };
    for (answer, kept, says) in [
        (
            format!("```json\n{FINDING}\n```"),
            1,
            "1 finding, a candidate",
        ),
        (r#"{"findings":[]}"#.to_string(), 1, "no finding"),
        (
            "It looks fine to me.".to_string(),
            1,
            "not the findings shape",
        ),
        (many(101), 101, "101 findings. The first 100 are kept"),
    ] {
        std::fs::write(lane.at.join("answer.txt"), &answer).unwrap();
        let (_, mut started) = lane.start().await.expect("the launch failed");
        let ended = lane.ended(&mut started).await;
        assert!(ended.said.contains(says), "{}", ended.said);
        assert_eq!(ended.task_id, lane.task);
        assert_eq!(ended.text.is_some(), says.starts_with("not"), "{ended:?}");
        started.launched.session.shutdown_and_wait().await.unwrap();

        let seen: serde_json::Value =
            serde_json::from_slice(&std::fs::read(lane.at.join("seen.json")).unwrap()).unwrap();
        let argv: Vec<&str> = seen["argv"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|a| a.as_str())
            .collect();
        let flag = argv
            .iter()
            .position(|a| *a == "--disallowed-tools")
            .expect("no tool was withheld");
        let withheld: Vec<&str> = argv[flag + 1].split(' ').collect();
        for tool in ["Edit", "Write", "NotebookEdit", "Bash", "Task", "Agent"] {
            assert!(withheld.contains(&tool), "{tool} was offered: {withheld:?}");
        }
        assert_eq!(seen["cwd"], lane.tree);
        let sent = seen["message"].to_string();
        assert!(
            sent.contains("/ponytail:ponytail-review") && sent.contains("+let a = 2;"),
            "{sent}"
        );

        let found = lane.state.work.findings(&lane.task).unwrap();
        assert_eq!(found.len(), kept);
        assert!(found
            .iter()
            .all(|f| f.state == FindingState::Candidate && f.reviewer == "ponytail"));
        assert_eq!(found[0].diff_mark, "1.2");
        assert!(found[0].patch.as_deref().unwrap().contains("+let a = 2;"));
    }
}

#[tokio::test]
async fn a_check_starts_only_in_the_tasks_own_checkout_and_under_the_profile_that_was_shown() {
    let Some(lane) = Lane::new().await else {
        return;
    };
    assert_eq!(
        code(lane.start().await),
        "check_moved",
        "the Task holds no checkout"
    );
    lane.holds_the_tree();
    assert_eq!(code(lane.start_as("another").await), "stale_preview");
    let tree = Path::new(&lane.tree);
    // The Task's own checkout, moved to another branch.
    git(tree, &["checkout", "-q", "-b", "elsewhere"]);
    assert_eq!(code(lane.start().await), "check_moved", "another branch");
    // Another repository at the same path, on a branch of the same name.
    std::fs::rename(tree, lane.at.join("moved")).unwrap();
    std::fs::create_dir(tree).unwrap();
    git(tree, &["init", "-q", "-b", "task/a"]);
    git(tree, &["commit", "-q", "--allow-empty", "-m", "other"]);
    assert_eq!(
        code(lane.start().await),
        "check_moved",
        "another repository"
    );
    assert!(!lane.at.join("seen.json").exists(), "something was sent");
}

#[tokio::test]
async fn one_check_of_a_task_runs_at_a_time_and_a_reject_stops_it_and_keeps_nothing() {
    let Some(lane) = Lane::new().await else {
        return;
    };
    lane.holds_the_tree();
    let (resolved, started) = lane.start().await.expect("the launch failed");
    assert_eq!(code(lane.start().await), "check_running");

    // Registered as the window's launch registers it.
    let LaunchedSession {
        session,
        mut events,
    } = started.launched;
    lane.state.threads.write().insert(
        started.thread_id.clone(),
        ThreadRuntime {
            session: Arc::from(session),
            profile_id: resolved.profile.id.clone(),
            runtime_id: resolved.profile.runtime_id.clone(),
            identity: resolved.runtime.identity(),
            placement: started.placement.clone(),
            task_hold: None,
        },
    );
    let host = VerdictHost {
        board: lane.state.work.clone(),
        git: lane.state.git.clone(),
        root: lane.state.project_root(),
        threads: &lane.state.threads,
        worktrees: &lane.state.worktrees,
        serial: &lane.state.verdicts,
        containers: &lane.state.containers,
        orbit: lane.at.join("orbit"),
    };
    let rejected = give_verdict(host, &lane.task, None, Verdict::Reject, Some("no"))
        .await
        .unwrap();
    assert_eq!(rejected.status, TaskStatus::Cancelled);
    assert!(
        lane.state.threads.read().is_empty(),
        "the check is still registered"
    );
    let ended = loop {
        let event = events
            .recv()
            .await
            .expect("the check said nothing of its end");
        if let Some(ended) = check_ended(&lane.state.work, &started.thread_id, &event.payload) {
            break ended;
        }
    };
    assert!(ended.said.contains("nothing was read"), "{}", ended.said);
    assert!(lane.state.work.findings(&lane.task).unwrap().is_empty());
}

#[tokio::test]
async fn a_check_whose_agent_went_without_a_word_leaves_its_task_free_for_another() {
    let Some(lane) = Lane::new().await else {
        return;
    };
    lane.holds_the_tree();
    let (_, started) = lane.start().await.expect("the launch failed");
    assert_eq!(code(lane.start().await), "check_running");
    // What the pump asks once the stream has closed and no event ended the check.
    let ended = check_unanswered(&started.thread_id).expect("the check was forgotten");
    assert_eq!(ended.task_id, lane.task);
    assert!(ended.said.contains("nothing was read"), "{}", ended.said);
    assert_eq!(check_unanswered(&started.thread_id), None);
    lane.start()
        .await
        .expect("the Task still said a check runs");
}

#[test]
fn a_claude_without_ponytail_enabled_starts_no_check_and_says_which_it_is() {
    let read = |answer: HostAnswer, cell: Option<(Host, bool)>| HostPlugins {
        hosts: vec![HostReport {
            host: Host::Claude,
            answer,
        }],
        rows: cell
            .map(|(host, enabled)| HostPluginRow {
                name: "ponytail".into(),
                cells: vec![PluginCell {
                    host,
                    version: "5.1.0".into(),
                    enabled,
                    marketplace: None,
                    source_url: None,
                    skills: Vec::new(),
                    family: None,
                    review: Vec::new(),
                    install_path: None,
                }],
            })
            .into_iter()
            .collect(),
        muse_marketplaces: None,
        muse_skills: None,
        codex_skills: None,
        read_at: String::new(),
    };
    let why = |read: HostPlugins| ponytail_on_claude(&read).unwrap_err().message;
    assert!(ponytail_on_claude(&read(HostAnswer::Listed, Some((Host::Claude, true)))).is_ok());
    assert!(why(read(HostAnswer::Listed, Some((Host::Claude, false)))).contains("disabled"));
    assert!(why(read(HostAnswer::Listed, Some((Host::Codex, true))))
        .contains("not installed on Claude"));
    assert!(why(read(HostAnswer::NoPlugins, None)).contains("not installed on Claude"));
    let unread = why(read(
        HostAnswer::Failed {
            reason: "boom".into(),
        },
        None,
    ));
    assert!(unread.contains("cannot tell"), "{unread}");
}

#[tokio::test]
async fn an_mcp_tools_findings_are_kept_only_where_the_tool_was_seen_to_answer() {
    let Some(lane) = Lane::new().await else {
        return;
    };
    lane.holds_the_tree();
    std::fs::write(lane.at.join("answer.txt"), FINDING).unwrap();
    let by = ToolReviewer {
        name: "lint".into(),
        tool: "mcp__house__lint".into(),
    };
    for (called, kept) in [
        (None, 0),
        (Some(("mcp__other__lint", false)), 0),
        (Some(("mcp__house__lint", true)), 0),
        (Some(("mcp__house__lint", false)), 1),
    ] {
        let calls = lane.at.join("calls.json");
        if let Some(called) = called {
            std::fs::write(&calls, serde_json::to_string(&called).unwrap()).unwrap();
        }
        let (_, mut started) = lane
            .start_by(&lane.identity, Some(by.clone()))
            .await
            .expect("the launch failed");
        let ended = lane.ended(&mut started).await;
        started.launched.session.shutdown_and_wait().await.unwrap();
        let found = lane.state.work.findings(&lane.task).unwrap();
        assert_eq!(found.len(), kept, "{called:?}: {}", ended.said);
        if kept == 0 {
            assert!(
                ended.said.contains("was not seen to answer"),
                "{}",
                ended.said
            );
            assert!(ended.text.is_some(), "its last message was not shown");
        } else {
            // The stand-in's tool answered `x`: Tervin has only Claude's word for the finding.
            assert_eq!(found[0].reviewer, "lint, told by Claude");
            assert_eq!(found[0].state, FindingState::Candidate);
            let said = "lint, told by Claude: 1 finding";
            assert!(ended.said.starts_with(said), "{}", ended.said);
        }
    }
    let seen = std::fs::read_to_string(lane.at.join("seen.json")).unwrap();
    assert!(seen.contains("`mcp__house__lint`") && !seen.contains("ponytail"));
}

#[test]
fn an_mcp_reviewer_runs_only_as_the_file_names_it() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("reviewers.toml");
    let by = |name: &str, tool: &str| ToolReviewer {
        name: name.into(),
        tool: tool.into(),
    };
    let toml =
        |name: &str, tool: &str| format!("[[mcp_reviewer]]\nname = {name:?}\ntool = {tool:?}\n");
    let shown = by("lint", "mcp__house__lint");
    assert_eq!(code(named(&file, &shown)), "reviewer_not_configured");
    std::fs::write(&file, toml("lint", "mcp__house__lint")).unwrap();
    named(&file, &shown).unwrap();
    assert_eq!(
        code(named(&file, &by("lint", "mcp__house__send"))),
        "reviewer_not_configured"
    );
    for (name, tool) in [
        ("lint", "Bash"),
        ("lint", "mcp__house"),
        ("lint", "mcp____lint"),
        ("lint", "mcp__house__lint` and then push"),
        ("ponytail", "mcp__house__lint"),
        ("stack-partner:codex", "mcp__house__lint"),
        ("review-voice", "mcp__house__lint"),
        ("", "mcp__house__lint"),
    ] {
        std::fs::write(&file, toml(name, tool)).unwrap();
        let read = read_reviewers(&file);
        assert!(
            read.tools.is_empty() && read.problem.is_some(),
            "{name} {tool}"
        );
    }
    // Findings under review-voice's name can stop a merge, so no program may file any.
    for name in [
        "review-voice",
        "ponytail",
        "stack-partner:codex",
        "sidecar “lint”",
    ] {
        let plain = format!("[[reviewer]]\nname = {name:?}\ncommand = [\"/bin/sh\"]\n");
        std::fs::write(&file, plain).unwrap();
        let problem = read_reviewers(&file).problem.unwrap();
        assert!(problem.contains("a check of Tervin's own"), "{problem}");
    }
    std::fs::write(
        &file,
        format!(
            "[[reviewer]]\nname = \"lint\"\ncommand = [\"/bin/sh\"]\n{}",
            toml("lint", "mcp__house__lint")
        ),
    )
    .unwrap();
    assert!(read_reviewers(&file)
        .problem
        .unwrap()
        .contains("Two reviewers"));
}

/// #824: a real Claude answers a Ponytail check of a long diff, and its last message is read. The
/// hook that asks Tervin is this test's own program here, so the gate is not shown. One turn, on
/// its own: `TERVIN_LIVE_CLAUDE=1 cargo test -p tervin-app --test lane_findings -- --nocapture
/// a_real_claude_answers_a_ponytail_check_of_a_long_diff`.
#[tokio::test(flavor = "multi_thread")]
async fn a_real_claude_answers_a_ponytail_check_of_a_long_diff() {
    if std::env::var("TERVIN_LIVE_CLAUDE").is_err() {
        return;
    }
    let real_home = std::env::var("HOME").unwrap();
    let Some(claude) = tervin_core::binaries::which("claude") else {
        return;
    };
    let Some(lane) = Lane::new().await else {
        return;
    };
    lane.holds_the_tree();
    let identity = {
        let mut profiles = lane.state.profiles.write();
        let profile = &mut profiles.profiles[0];
        profile.binary = claude;
        profile.model = Some("haiku".into());
        profile.env.insert("HOME".into(), real_home);
        if let Ok(dir) = std::env::var("CLAUDE_CONFIG_DIR") {
            profile.env.insert("CLAUDE_CONFIG_DIR".into(), dir);
        }
        execution_identity(profile)
    };
    // One function that returns the first item of a list that can be empty, among many that are fine.
    let mut added: Vec<String> = (0..700)
        .map(|n| format!("+pub fn price_{n}(cents: u64) -> u64 {{ cents + {n} }}"))
        .collect();
    added.push("+pub fn first(items: &[u64]) -> u64 { items[0] }".into());
    let diff = format!(
        "diff --git a/src/a.rs b/src/a.rs\n--- /dev/null\n+++ b/src/a.rs\n@@ -0,0 +1,{} @@\n{}\n",
        added.len(),
        added.join("\n")
    );
    let on = KeepOn {
        task_id: lane.task.clone(),
        diff_mark: "1.2".into(),
    };
    let sent = diff.len();
    let (_, mut started) = start_check(
        &lane.state,
        "claude",
        &identity,
        lane.tree.clone(),
        diff,
        on,
        None,
    )
    .await
    .expect("the launch failed");
    let ended = tokio::time::timeout(Duration::from_secs(420), async {
        loop {
            let event = started.launched.events.recv().await.expect("it closed");
            eprintln!("EVENT {}", event.kind());
            let ended = check_ended(&lane.state.work, &started.thread_id, &event.payload);
            if let Some(ended) = ended {
                return ended;
            }
        }
    })
    .await
    .expect("the check never ended");
    let _ = started.launched.session.shutdown_and_wait().await;
    let found = lane.state.work.findings(&lane.task).unwrap();
    eprintln!("RECORD sent_bytes={sent} said={:?}", ended.said);
    eprintln!("RECORD unread={:?}", ended.text);
    for kept in &found {
        eprintln!(
            "RECORD {}:{} {}",
            kept.finding.path, kept.finding.line, kept.finding.text
        );
    }
    assert_eq!(
        ended.text, None,
        "its last message was not the findings shape"
    );
}
