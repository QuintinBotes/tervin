//! The Block join (spec 026 US3), on a real board and a real Block store, and the Ponytail check
//! up to registration, which needs a window: a stand-in `claude` over real pipes, started by the
//! code a Thread is started with. No real Claude has answered a check.

mod throwaway_home;

use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::time::Duration;

use block_engine::{Block, BlockStatus, Store};
use tervin_app::host_plugins::{
    Host, HostAnswer, HostPluginRow, HostPlugins, HostReport, PluginCell,
};
use tervin_app::lane_findings::{check_ended, join_blocks, ponytail_on_claude, start_check};
use tervin_app::reviewers::KeepOn;
use tervin_app::state::AppState;
use tervin_app::work::{create_task, TaskDraft};
use tervin_core::{PaneId, SessionId, TaskId};
use tervin_work::findings::{ReviewFinding, Side};
use tervin_work::{FindingState, KeptFinding, Store as Board};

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

/// Records its argv and what it was sent, then answers with `answer.txt`.
const CLAUDE: &str = r#"#!/usr/bin/python3
import json, os, sys
here = os.path.dirname(os.path.abspath(__file__))
def send(obj):
    print(json.dumps(obj), flush=True)
for line in sys.stdin:
    msg = json.loads(line)
    if msg.get("type") == "control_request":
        send({"type": "control_response", "response": {
            "subtype": "success", "request_id": msg["request_id"], "response": {}}})
    elif msg.get("type") == "user":
        with open(os.path.join(here, "seen.json"), "w") as out:
            json.dump({"argv": sys.argv[1:], "cwd": os.getcwd(), "message": msg}, out)
        send({"type": "result", "subtype": "success", "is_error": False,
              "result": open(os.path.join(here, "answer.txt")).read(), "session_id": "s1", "num_turns": 1})
"#;

const DIFF: &str = "diff --git a/src/a.rs b/src/a.rs\n--- a/src/a.rs\n+++ b/src/a.rs\n@@ -1 +1 @@\n-let a = 1;\n+let a = 2;\n";

#[tokio::test]
async fn a_lane_thread_is_read_only_and_its_last_message_is_read_into_the_one_shape() {
    if !Path::new("/usr/bin/python3").is_file() {
        return;
    }
    let home = throwaway_home::ThrowawayHome::new();
    // The one test of this binary that reads it.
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
    let state = AppState::new().unwrap();
    let project = tervin_app::work::project_key(&state.project_root());
    let draft = TaskDraft {
        spec_id: None,
        title: "Cache".into(),
        body: String::new(),
        role_id: None,
        execution_mode: None,
        isolation: None,
    };
    let task = create_task(&state.work, &project, &draft).unwrap().task.id;
    let tree = at.join("tree");
    std::fs::create_dir_all(&tree).unwrap();
    let tree = tree.display().to_string();
    let on = |task: &TaskId| KeepOn {
        task_id: task.clone(),
        diff_mark: "1.2".into(),
    };

    // A checkout the Task does not hold starts nothing.
    let refused = start_check(&state, "claude", tree.clone(), DIFF.into(), on(&task)).await;
    assert_eq!(refused.err().unwrap().code, "check_moved");
    assert!(!at.join("seen.json").exists());
    state
        .work
        .set_task_checkout(&task, "task/a", &tree, tervin_core::now())
        .unwrap();

    let finding = r#"{"schema":"tervin.findings/v1","findings":[{"path":"src/a.rs","line":1,"text":"Two where one was meant.","failing_case":"cargo test one"}]}"#;
    for (answer, kept, says) in [
        (
            format!("```json\n{finding}\n```"),
            1,
            "1 finding, a candidate",
        ),
        (r#"{"findings":[]}"#.to_string(), 1, "no finding"),
        (
            "It looks fine to me.".to_string(),
            1,
            "not the findings shape",
        ),
    ] {
        std::fs::write(at.join("answer.txt"), &answer).unwrap();
        let (_, mut started) = tokio::time::timeout(
            Duration::from_secs(30),
            start_check(&state, "claude", tree.clone(), DIFF.into(), on(&task)),
        )
        .await
        .expect("the launch timed out")
        .expect("the launch failed");
        let ended = loop {
            let event =
                tokio::time::timeout(Duration::from_secs(30), started.launched.events.recv())
                    .await
                    .expect("the check never ended")
                    .expect("the stream closed before the check ended");
            if let Some(ended) = check_ended(&state.work, &started.thread_id, &event.payload) {
                break ended;
            }
        };
        assert!(ended.said.contains(says), "{}", ended.said);
        assert_eq!(ended.worktree, tree);
        assert_eq!(ended.text.is_some(), says.starts_with("not"), "{ended:?}");
        started.launched.session.shutdown_and_wait().await.unwrap();

        let seen: serde_json::Value =
            serde_json::from_slice(&std::fs::read(at.join("seen.json")).unwrap()).unwrap();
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
        assert_eq!(seen["cwd"], tree);
        let sent = seen["message"].to_string();
        assert!(
            sent.contains("/ponytail:ponytail-review") && sent.contains("+let a = 2;"),
            "{sent}"
        );

        let found = state.work.findings(&task).unwrap();
        assert_eq!(found.len(), kept);
        assert_eq!(found[0].state, FindingState::Candidate);
        assert_eq!(found[0].reviewer, "ponytail");
        assert_eq!(found[0].diff_mark, "1.2");
        assert!(found[0].patch.as_deref().unwrap().contains("+let a = 2;"));
    }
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
                    install_path: None,
                }],
            })
            .into_iter()
            .collect(),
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
