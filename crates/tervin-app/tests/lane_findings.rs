//! The Block join (spec 026 US3), on a real board and a real Block store.

use std::path::{Path, PathBuf};

use block_engine::{Block, BlockStatus, Store};
use tervin_app::lane_findings::join_blocks;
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
