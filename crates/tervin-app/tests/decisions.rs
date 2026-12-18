//! Spec 032: a person's answer to a question is one row of the decision record.
//!
//! Real files in a real temporary Git repository and a real SQLite board, driven through the
//! extracted command bodies, for the reason `spec_files_and_review_state.rs` gives.

use std::path::{Path, PathBuf};
use std::process::Command;
use tervin_app::work::{self, QuestionAnswer};
use tervin_work::{DecisionSource, MoveActor, SpecId, SpecStatus, Store as Board, TaskStatus};

struct Fixture {
    dir: tempfile::TempDir,
    board: Board,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("a temporary directory");
        std::fs::create_dir_all(dir.path().join(".tervin/specs")).expect("the specs directory");
        let board = Board::open(&dir.path().join(".board.sqlite3")).expect("a board");
        let f = Self { dir, board };
        f.git(&["init", "-q", "-b", "main"]);
        f
    }

    fn root(&self) -> &Path {
        self.dir.path()
    }

    fn key(&self) -> String {
        std::fs::canonicalize(self.root())
            .expect("the root")
            .display()
            .to_string()
    }

    fn git(&self, args: &[&str]) -> String {
        let out = Command::new("git")
            .current_dir(self.root())
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_SYSTEM", "/dev/null")
            .args([
                "-c",
                "user.name=Fixture",
                "-c",
                "user.email=fixture@localhost",
            ])
            .args(args)
            .output()
            .expect("git");
        assert!(out.status.success(), "git {args:?}");
        String::from_utf8(out.stdout).expect("utf-8")
    }

    fn write(&self, slug: &str, body: &str) -> PathBuf {
        let path = self.root().join(".tervin/specs").join(format!("{slug}.md"));
        std::fs::write(&path, body).expect("the spec file");
        path
    }

    /// The Spec, listed once so the board holds its row, committed so `git status` is clean.
    fn spec(&self, slug: &str, body: &str) -> (SpecId, PathBuf) {
        let path = self.write(slug, body);
        let id = work::list_specs(&self.board, self.root()).expect("a listing")[0]
            .id
            .clone();
        self.git(&["add", "-A", ".tervin"]);
        self.git(&["commit", "-q", "-m", "spec"]);
        (id, path)
    }

    fn answer(
        &self,
        detail: &work::SpecDetail,
        index: usize,
        answer: &str,
    ) -> Result<work::QuestionResolved, tervin_app::commands::CommandError> {
        work::resolve_question(
            &self.board,
            self.root(),
            &QuestionAnswer {
                source: DecisionSource::TervinSpec,
                question_ref: detail.questions[index].id.clone(),
                shown_sha256: detail.summary.hash.clone().expect("a digest"),
                chosen_option: None,
                answer: answer.to_string(),
            },
        )
    }
}

const TWO: &str = "---\ntitle: Glow chrome\nrepos:\n  - tervin\n---\n\n## Requirements\n\n\
    The chrome glows.\n\n## Acceptance criteria\n\n- [ ] It glows\n\n## Open questions\n\n\
    - Which colour?\n- How bright?\n";

#[test]
fn one_resolve_writes_one_decision_and_leaves_the_spec_file_byte_identical() {
    let f = Fixture::new();
    let (id, path) = f.spec("glow-chrome", TWO);
    let task = work::create_task(
        &f.board,
        &f.key(),
        &work::TaskDraft {
            spec_id: Some(id.to_string()),
            title: "Make it glow".into(),
            body: String::new(),
            role_id: None,
            execution_mode: None,
            isolation: None,
        },
    )
    .expect("a Task under the Spec");
    assert_eq!(task.open_questions, 2);
    assert_eq!(task.spec_slug.as_deref(), Some("glow-chrome"));
    let before = std::fs::read(&path).expect("the bytes");
    let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    assert_eq!(detail.summary.open_questions, 2);

    let resolved = f.answer(&detail, 0, "  Amber  ").expect("answered");
    assert_eq!(resolved.decision.answer, "Amber");
    let spec = resolved.spec.expect("read again");
    assert_eq!(spec.summary.open_questions, 1);
    assert_eq!(spec.summary.status, SpecStatus::Clarifying);
    assert_eq!(spec.questions[0].resolution.as_deref(), Some("Amber"));
    assert!(spec.questions[0].decision.is_some());

    let rows = f.board.decisions_for_spec(&id).expect("read");
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].source, DecisionSource::TervinSpec);
    assert_eq!(rows[0].actor, MoveActor::Person);
    assert_eq!(rows[0].actor.name(), "");
    assert_eq!(rows[0].question, "Which colour?");
    assert_eq!(
        rows[0].question_sha256,
        block_engine::run::spec_hash("Which colour?")
    );

    assert_eq!(std::fs::read(&path).expect("the bytes"), before);
    assert_eq!(f.git(&["status", "--porcelain", "--", ".tervin"]), "");
    let cards = work::list_tasks(&f.board, &f.key(), &work::TaskQuery::default()).expect("cards");
    assert_eq!(cards[0].open_questions, 1);
}

#[test]
fn the_three_open_counts_are_one_number() {
    let f = Fixture::new();
    let (id, _) = f.spec("glow-chrome", TWO);
    work::create_task(
        &f.board,
        &f.key(),
        &work::TaskDraft {
            spec_id: Some(id.to_string()),
            title: "Make it glow".into(),
            body: String::new(),
            role_id: None,
            execution_mode: None,
            isolation: None,
        },
    )
    .expect("a Task");
    let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    f.answer(&detail, 1, "Very").expect("answered");

    let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    let blocking = detail
        .findings
        .iter()
        .filter(|finding| finding.blocks_approval && finding.kind == "question")
        .count();
    let card =
        &work::list_tasks(&f.board, &f.key(), &work::TaskQuery::default()).expect("cards")[0];
    assert_eq!(detail.summary.open_questions, 1);
    assert_eq!(card.open_questions, 1);
    assert_eq!(blocking, 1);
}

#[test]
fn an_answer_to_a_file_that_changed_after_it_was_shown_writes_nothing() {
    let f = Fixture::new();
    let (id, _) = f.spec("glow-chrome", TWO);
    let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    f.write("glow-chrome", &TWO.replace("Which colour?", "Which hue?"));
    let refused = f.answer(&detail, 0, "Amber").expect_err("changed since");
    assert_eq!(refused.code, "spec_changed");
    assert!(f.board.decisions_for_spec(&id).expect("read").is_empty());
}

#[test]
fn a_blank_answer_writes_no_decision() {
    let f = Fixture::new();
    let (id, _) = f.spec("glow-chrome", TWO);
    let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    let refused = f.answer(&detail, 0, "   ").expect_err("blank");
    assert_eq!(refused.code, "empty_resolution");
    assert_eq!(
        refused.message,
        "A resolution cannot be blank. Leave the question open rather than answering it with \
         nothing."
    );
    assert!(f.board.decisions_for_spec(&id).expect("read").is_empty());
}

#[test]
fn a_decided_question_refuses_a_second_answer_and_keeps_the_approval() {
    let f = Fixture::new();
    let (id, _) = f.spec("glow-chrome", TWO);
    let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    f.answer(&detail, 0, "Amber").expect("answered");
    let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    f.answer(&detail, 1, "Very").expect("answered");
    let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    let approved = work::approve_spec(
        &f.board,
        f.root(),
        &id,
        detail.summary.hash.clone().expect("a digest"),
    )
    .expect("an answer");
    assert!(approved.approved, "{:?}", approved.refused_because);

    let refused = f.answer(&detail, 0, "Green").expect_err("decided");
    assert_eq!(refused.code, "already_decided");
    assert!(
        refused.message.starts_with("Decided at "),
        "{}",
        refused.message
    );
    assert!(
        refused
            .message
            .ends_with("To change it, write the question again in the spec in different words."),
        "{}",
        refused.message
    );
    assert_eq!(f.board.decisions_for_spec(&id).expect("read").len(), 2);
    assert_eq!(
        f.board.spec(&id).expect("read").expect("kept").status,
        SpecStatus::Approved
    );
}

#[test]
fn a_question_written_twice_cannot_be_answered_here() {
    // The owner's #250: a question's text is its identity, so two of one text are reworded
    // first, never one of them guessed at.
    let f = Fixture::new();
    let (id, _) = f.spec("glow-chrome", &TWO.replace("How bright?", "Which colour?"));
    let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    let refused = f.answer(&detail, 0, "Amber").expect_err("ambiguous");
    assert_eq!(refused.code, "question_ambiguous");
    assert!(f.board.decisions_for_spec(&id).expect("read").is_empty());
}

#[test]
fn a_question_from_another_project_is_refused_and_records_nothing() {
    let f = Fixture::new();
    let other = Fixture::new();
    let (id, _) = other.spec("glow-chrome", TWO);
    let detail = work::read_spec(&other.board, other.root(), &id).expect("the detail");
    // The other project's question, asked of this project's root on the shared board.
    let refused = work::resolve_question(
        &other.board,
        f.root(),
        &QuestionAnswer {
            source: DecisionSource::TervinSpec,
            question_ref: detail.questions[0].id.clone(),
            shown_sha256: detail.summary.hash.clone().expect("a digest"),
            chosen_option: None,
            answer: "Amber".into(),
        },
    )
    .expect_err("another project's");
    assert_eq!(refused.code, "no_such_spec");
    assert!(other
        .board
        .decisions_for_spec(&id)
        .expect("read")
        .is_empty());
}

#[test]
fn a_card_under_a_spec_with_nothing_open_counts_none() {
    let f = Fixture::new();
    let (id, _) = f.spec(
        "quiet",
        &TWO.replace("- Which colour?\n- How bright?\n", ""),
    );
    let card = work::create_task(
        &f.board,
        &f.key(),
        &work::TaskDraft {
            spec_id: Some(id.to_string()),
            title: "Quiet".into(),
            body: String::new(),
            role_id: None,
            execution_mode: None,
            isolation: None,
        },
    )
    .expect("a Task");
    assert_eq!(card.open_questions, 0);
    assert_eq!(card.task.status, TaskStatus::Backlog);
}
