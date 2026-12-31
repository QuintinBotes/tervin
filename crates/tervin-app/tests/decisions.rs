//! Spec 032: a person's answer to a question is one row of the decision record.
//!
//! Real files in a real temporary Git repository and a real SQLite board, driven through the
//! extracted command bodies, for the reason `spec_files_and_review_state.rs` gives.

use std::path::{Path, PathBuf};
use std::process::Command;
use tervin_app::speckit;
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
                labels: Vec::new(),
                expected_project: None,
                source: DecisionSource::TervinSpec,
                question_ref: detail.questions[index].id.clone(),
                shown_sha256: detail.summary.hash.clone().expect("a digest"),
                chosen_option: None,
                answer: answer.to_string(),
            },
            &Default::default(),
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
    assert_eq!(resolved.decision.as_ref().unwrap().answer, "Amber");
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

/// What a Spec's Decided section holds: question, answer, Task and whether the file asks it.
fn decided(detail: &work::SpecDetail) -> Vec<(&str, &str, Option<&str>, Option<bool>)> {
    detail
        .decided
        .iter()
        .map(|r| {
            (
                r.question.as_str(),
                r.decision.answer.as_str(),
                r.task_key.as_deref(),
                r.asked,
            )
        })
        .collect()
}

/// An answer Orbit recorded for a run of `task`, as `orbit::decide` keeps one.
fn orbit_answer(f: &Fixture, task: &tervin_core::TaskId) {
    f.board
        .record_decision(&tervin_work::Decision {
            id: tervin_work::mint_id("dec"),
            project_root: f.key(),
            source: DecisionSource::Orbit,
            question_ref: "run-1#q-1".into(),
            question: "Disk or RAM?".into(),
            question_sha256: block_engine::run::spec_hash("Disk or RAM?"),
            chosen_option: Some("B".into()),
            answer: "B".into(),
            spec_id: None,
            task_id: Some(task.clone()),
            unblocks: vec!["AC-2".into()],
            foreign_id: Some("dec-answer-q-1".into()),
            written_to_file_at: None,
            actor: MoveActor::Person,
            created_at: tervin_core::now(),
        })
        .expect("recorded");
}

#[test]
fn a_spec_lists_every_decision_on_record_and_says_when_its_question_was_reworded() {
    let f = Fixture::new();
    let (id, _) = f.spec("glow-chrome", TWO);
    let draft = work::TaskDraft {
        spec_id: Some(id.to_string()),
        title: "Make it glow".into(),
        body: String::new(),
        role_id: None,
        execution_mode: None,
        isolation: None,
    };
    let task = work::create_task(&f.board, &f.key(), &draft)
        .expect("a Task")
        .task;
    let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    assert!(decided(&detail).is_empty());
    f.answer(&detail, 0, "Amber").expect("answered");
    orbit_answer(&f, &task.id);
    f.write("glow-chrome", &TWO.replace("Which colour?", "Which hue?"));

    let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    assert_eq!(
        decided(&detail),
        [
            ("Which colour?", "Amber", None, Some(false)),
            ("Disk or RAM?", "B", Some(task.key.as_str()), None),
        ]
    );
    assert_eq!(
        detail.summary.open_questions, 2,
        "the new words are a new question"
    );

    // Archived, the Task keeps the answer; unreadable, the file has not stopped asking anything.
    f.board
        .archive_task(&task.id, tervin_core::now())
        .expect("archived");
    std::fs::write(f.root().join(".tervin/specs/glow-chrome.md"), [0xff, 0xfe]).unwrap();
    let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    assert!(detail.read_problem.is_some());
    assert_eq!(
        decided(&detail),
        [
            ("Which colour?", "Amber", None, None),
            ("Disk or RAM?", "B", Some(task.key.as_str()), None),
        ]
    );
}

#[test]
fn an_answer_written_into_a_feature_by_hand_stays_decided_when_its_marker_goes() {
    let f = Fixture::new();
    f.feature(SPEC_MD);
    f.settle(&f.read_feature(), 0, "Passkeys")
        .expect("answered");
    let text = std::fs::read_to_string(f.spec_md()).unwrap();
    let marker = "[NEEDS CLARIFICATION: which method?]";
    // Nothing here says Tervin wrote it, since Tervin did not.
    let text = format!(
        "{}\n## Clarifications\n\n- Q: which method? → A: Passkeys\n",
        text.replace(marker, "passkeys")
    );
    std::fs::write(f.spec_md(), text).unwrap();
    let read = f.read_feature();
    assert_eq!(decided(&read).len(), 1);
    assert_eq!(decided(&read)[0].3, Some(false));
}

#[test]
fn a_feature_lists_an_answer_as_decided_only_once_its_file_holds_it() {
    let f = Fixture::new();
    f.feature(SPEC_MD);
    f.settle(&f.read_feature(), 0, "Passkeys")
        .expect("answered");
    let shown = f.read_feature();
    assert!(decided(&shown).is_empty(), "it is open until Save");
    f.save(&shown).expect("saved");
    let read = f.read_feature();
    assert_eq!(decided(&read).len(), 1);
    assert_eq!(decided(&read)[0].1, "Passkeys");
    assert_eq!(decided(&read)[0].3, Some(true));

    // Its marker is settled and taken out of the requirement.
    let text = std::fs::read_to_string(f.spec_md()).unwrap();
    let marker = "[NEEDS CLARIFICATION: which method?]";
    assert!(text.contains(marker));
    std::fs::write(f.spec_md(), text.replace(marker, "passkeys")).unwrap();
    assert_eq!(decided(&f.read_feature())[0].3, Some(false));
    std::fs::write(f.spec_md(), [0xff, 0xfe]).unwrap();
    assert_eq!(decided(&f.read_feature())[0].3, None, "nobody could look");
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
            labels: Vec::new(),
            expected_project: None,
            source: DecisionSource::TervinSpec,
            question_ref: detail.questions[0].id.clone(),
            shown_sha256: detail.summary.hash.clone().expect("a digest"),
            chosen_option: None,
            answer: "Amber".into(),
        },
        &Default::default(),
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

// ------------------------------------------- spec-kit's markers (spec 032 US2)

const FEATURE: &str = "001-x";
const SPEC_MD: &str = "# Feature Specification: X\n\n**Status**: Draft\n\n\
    ## User Scenarios & Testing *(mandatory)*\n\nA person signs in.\n\n## Requirements\n\n\
    - **FR-006**: It MUST sign in with [NEEDS CLARIFICATION: which method?].\n\
    - **FR-007**: It MUST keep it for [NEEDS CLARIFICATION: how long?].\n";

impl Fixture {
    fn spec_md(&self) -> PathBuf {
        self.root().join("specs").join(FEATURE).join("spec.md")
    }

    /// A feature with one Task to import, committed so any write shows in `git status`.
    fn feature(&self, spec_md: &str) {
        std::fs::create_dir_all(self.spec_md().parent().unwrap()).unwrap();
        std::fs::write(self.spec_md(), spec_md).unwrap();
        std::fs::write(
            self.spec_md().with_file_name("tasks.md"),
            "# Tasks\n\n- [ ] T001 Sign in\n",
        )
        .unwrap();
        self.git(&["add", "-A", "specs"]);
        self.git(&["commit", "-q", "-m", "feature"]);
    }

    fn read_feature(&self) -> work::SpecDetail {
        speckit::read(&self.board, self.root(), FEATURE, &Default::default()).expect("the feature")
    }

    fn settle(
        &self,
        shown: &work::SpecDetail,
        index: usize,
        answer: &str,
    ) -> Result<work::QuestionResolved, tervin_app::commands::CommandError> {
        work::resolve_question(
            &self.board,
            self.root(),
            &QuestionAnswer {
                labels: Vec::new(),
                expected_project: Some(self.key()),
                source: DecisionSource::SpeckitMarker,
                question_ref: shown.questions[index].id.clone(),
                shown_sha256: shown.summary.hash.clone().expect("a digest"),
                chosen_option: None,
                answer: answer.to_string(),
            },
            &Default::default(),
        )
    }

    fn save(&self, shown: &work::SpecDetail) -> Result<usize, tervin_app::commands::CommandError> {
        speckit::save_answers(
            &self.board,
            self.root(),
            &self.key(),
            FEATURE,
            shown.summary.hash.as_deref().expect("a digest"),
        )
    }

    /// The lines the working tree adds, and that it takes none away.
    fn added(&self) -> Vec<String> {
        let diff = self.git(&["diff", "--unified=0", "--", "specs"]);
        assert!(!diff
            .lines()
            .any(|l| l.starts_with('-') && !l.starts_with("---")));
        diff.lines()
            .filter(|l| !l.starts_with("+++"))
            .filter_map(|l| l.strip_prefix('+').map(str::to_string))
            .collect()
    }

    fn rows(&self) -> Vec<tervin_work::Decision> {
        self.board
            .decisions_from(&self.key(), DecisionSource::SpeckitMarker)
            .expect("read")
    }
}

fn today() -> String {
    format!(
        "### Session {}",
        tervin_core::now().local().strftime("%Y-%m-%d")
    )
}

#[test]
fn two_markers_are_two_rows_and_reading_them_writes_nothing() {
    let f = Fixture::new();
    // A third marker with the first one's text is the first question again.
    f.feature(&format!(
        "{SPEC_MD}- **FR-008**: As FR-006 [NEEDS CLARIFICATION: which method?].\n"
    ));
    let listed = speckit::list(f.root(), &Default::default());
    assert_eq!(listed[0].open_questions, 2);
    let read = f.read_feature();
    let texts: Vec<_> = read.questions.iter().map(|q| q.text.as_str()).collect();
    assert_eq!(texts, ["which method?", "how long?"]);
    assert_ne!(read.questions[0].id, read.questions[1].id);
    assert_eq!(read.questions[0].source, DecisionSource::SpeckitMarker);
    assert_eq!(f.git(&["status", "--porcelain", "--", "specs"]), "");
    assert!(f.rows().is_empty());
}

#[test]
fn resolving_a_marker_records_it_and_leaves_spec_md_untouched_and_the_question_open() {
    let f = Fixture::new();
    f.feature(SPEC_MD);
    let resolved = f.settle(&f.read_feature(), 0, " SSO ").expect("answered");
    let spec = resolved.spec.expect("read again");
    assert_eq!(f.git(&["status", "--porcelain", "--", "specs"]), "");
    // Decision 2: the answer is here and the question is still open.
    let row = &spec.questions[0];
    let decision = row.decision.as_ref().expect("the answer given here");
    assert_eq!(
        (decision.answer.as_str(), decision.written_to_file),
        ("SSO", false)
    );
    assert_eq!(row.resolution, None);
    assert!(work::is_open(row));
    assert_eq!(spec.summary.open_questions, 2);
    let rows = f.rows();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].question, "which method?");
    assert_eq!(
        (&rows[0].spec_id, &rows[0].actor),
        (&None, &MoveActor::Person)
    );

    for (index, answer, code) in [
        (0, "Passkeys", "already_decided"),
        (1, " ", "empty_resolution"),
    ] {
        assert_eq!(f.settle(&spec, index, answer).unwrap_err().code, code);
    }
    std::fs::write(f.spec_md(), format!("{SPEC_MD}more\n")).unwrap();
    assert_eq!(
        f.settle(&spec, 1, "A day").unwrap_err().code,
        "spec_changed"
    );
    assert_eq!(f.rows().len(), 1);
}

#[test]
fn save_adds_only_the_clarifications_lines_before_user_scenarios() {
    let f = Fixture::new();
    f.feature(SPEC_MD);
    let shown = f
        .settle(&f.read_feature(), 0, "SSO,\nthen  email")
        .unwrap()
        .spec
        .unwrap();
    assert_eq!(f.save(&shown).expect("saved"), 1);
    assert_eq!(
        f.added(),
        [
            "## Clarifications",
            "",
            &today(),
            "",
            "- Q: which method? \u{2192} A: SSO, then  email",
            "",
        ]
    );
    assert_eq!(
        f.git(&["status", "--porcelain", "--", "specs"]),
        format!(" M specs/{FEATURE}/spec.md\n")
    );
    let text = std::fs::read_to_string(f.spec_md()).unwrap();
    assert!(text.find("## Clarifications") < text.find("## User Scenarios"));

    let read = f.read_feature();
    assert_eq!(read.summary.open_questions, 1);
    assert_eq!(
        read.questions[0].resolution.as_deref(),
        Some("SSO, then  email")
    );
    assert!(read.questions[0].decision.as_ref().unwrap().written_to_file);
    assert!(f.rows()[0].written_to_file_at.is_some());
    assert_eq!(f.save(&read).unwrap_err().code, "nothing_to_save");
}

#[test]
fn a_second_save_on_one_day_appends_under_the_same_session() {
    let f = Fixture::new();
    f.feature(SPEC_MD);
    for (index, answer) in [(0, "SSO"), (1, "A day")] {
        let shown = f
            .settle(&f.read_feature(), index, answer)
            .unwrap()
            .spec
            .unwrap();
        assert_eq!(f.save(&shown).expect("saved"), 1);
    }
    let added = f.added();
    assert_eq!(added.iter().filter(|line| line.starts_with('#')).count(), 2);
    assert_eq!(added[4], "- Q: which method? \u{2192} A: SSO");
    assert_eq!(added[5], "- Q: how long? \u{2192} A: A day");
    assert_eq!(f.read_feature().summary.open_questions, 0);
}

#[test]
fn a_save_against_a_file_edited_since_it_was_shown_is_refused_and_leaves_the_answer_open() {
    let f = Fixture::new();
    f.feature(SPEC_MD);
    let shown = f.settle(&f.read_feature(), 0, "SSO").unwrap().spec.unwrap();
    let edited = SPEC_MD.replace("A person signs in.", "Somebody signs in.");
    std::fs::write(f.spec_md(), &edited).unwrap();
    let refused = f.save(&shown).unwrap_err();
    assert_eq!(refused.code, "file_changed");
    assert!(
        refused.message.contains("still unsaved"),
        "{}",
        refused.message
    );
    assert_eq!(std::fs::read_to_string(f.spec_md()).unwrap(), edited);
    let read = f.read_feature();
    assert_eq!(read.summary.open_questions, 2);
    assert!(f.rows()[0].written_to_file_at.is_none());
    // Shown again, it can be saved; and for another project it cannot.
    let hash = read.summary.hash.as_deref().unwrap();
    let elsewhere = speckit::save_answers(&f.board, f.root(), "/elsewhere", FEATURE, hash);
    assert_eq!(elsewhere.unwrap_err().code, "project_moved");
    assert_eq!(f.save(&read).expect("saved"), 1);
}

#[test]
fn an_answer_that_would_not_read_back_is_not_written_and_stays_open() {
    let f = Fixture::new();
    f.feature(SPEC_MD);
    let shown = f
        .settle(&f.read_feature(), 0, "SSO [NEEDS CLARIFICATION: whose?]")
        .unwrap()
        .spec
        .unwrap();
    assert_eq!(f.save(&shown).unwrap_err().code, "clarification_unreadable");
    assert_eq!(f.git(&["status", "--porcelain", "--", "specs"]), "");
    assert_eq!(f.read_feature().summary.open_questions, 2);
}

#[cfg(unix)]
#[test]
fn a_save_the_disk_refuses_leaves_the_answer_open() {
    use std::os::unix::fs::PermissionsExt;
    let f = Fixture::new();
    f.feature(SPEC_MD);
    let shown = f.settle(&f.read_feature(), 0, "SSO").unwrap().spec.unwrap();
    let dir = f.spec_md().parent().unwrap().to_path_buf();
    let mode =
        |mode| std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(mode)).unwrap();
    mode(0o555);
    let refused = f.save(&shown);
    mode(0o755);
    // Root writes there whatever the mode says, and then there is nothing to see.
    let Err(refused) = refused else { return };
    assert_eq!(refused.code, "write_failed");
    assert_eq!(f.read_feature().summary.open_questions, 2);
    assert!(f.rows()[0].written_to_file_at.is_none());
}

#[test]
fn a_bullet_taken_out_of_the_file_again_is_open_and_can_be_saved_again() {
    let f = Fixture::new();
    f.feature(SPEC_MD);
    let shown = f.settle(&f.read_feature(), 0, "SSO").unwrap().spec.unwrap();
    f.save(&shown).expect("saved");
    f.git(&["checkout", "-q", "--", "specs"]);
    let read = f.read_feature();
    assert_eq!(read.summary.open_questions, 2);
    assert!(!read.questions[0].decision.as_ref().unwrap().written_to_file);
    assert_eq!(f.save(&read).expect("saved"), 1);
}

#[test]
fn approve_refuses_while_an_answer_is_unsaved() {
    let f = Fixture::new();
    f.feature(SPEC_MD);
    let shown = f.settle(&f.read_feature(), 0, "SSO").unwrap().spec.unwrap();
    let refused = work::approve_spec(
        &f.board,
        f.root(),
        &shown.summary.id,
        shown.summary.hash.clone().unwrap(),
    )
    .unwrap_err();
    assert_eq!(refused.code, "speckit_spec");
    assert_eq!(f.read_feature().summary.status, SpecStatus::Draft);
}

#[test]
fn a_marker_that_moves_lines_is_the_same_question() {
    let f = Fixture::new();
    f.feature(SPEC_MD);
    f.settle(&f.read_feature(), 1, "A day").expect("answered");
    let moved = SPEC_MD.replace("## Requirements\n", "## Requirements\n\nMore words.\n");
    std::fs::write(f.spec_md(), moved).unwrap();
    let read = f.read_feature();
    assert_eq!(read.questions[1].decision.as_ref().unwrap().answer, "A day");
    assert!(read.questions[0].decision.is_none());
}

/// A runtime the Board may launch: one Tervin has seen stop.
fn options() -> agent_runtime::runtime::LaunchOptions {
    agent_runtime::runtime::LaunchOptions {
        observed_termination: tervin_core::CapabilityLevel::Supported,
        ..Default::default()
    }
}

#[test]
fn an_imported_card_is_open_and_not_launched_until_the_answers_are_on_disk() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    f.feature(SPEC_MD);
    speckit::import(&f.board, f.root(), &f.key(), FEATURE).expect("imported");
    let card = || {
        work::list_tasks(&f.board, &f.key(), &work::TaskQuery::default())
            .expect("cards")
            .remove(0)
    };
    let id = card().task.id.to_string();
    let preview = || {
        let profile: agent_runtime::profile::AgentProfile = serde_json::from_value(
            serde_json::json!({ "id": "fixture", "name": "Fixture", "runtime_id": "fixture", "binary": "sh", "model": "fixture" }),
        )
        .unwrap();
        work::preview_launch(
            &f.board,
            &git_service::GitService::new(),
            f.root(),
            &f.root().join("trees"),
            &[profile],
            &std::collections::HashMap::from([("fixture".to_string(), options())]),
            &work::LaunchDraft {
                task_id: id.clone(),
                profile_id: Some("fixture".into()),
                ..Default::default()
            },
            &Default::default(),
        )
        .expect("a preview")
    };
    let unmet = || preview().view.launch_unmet;
    // Answered both, and saved neither: the three counts and the launch still say two.
    f.settle(&f.read_feature(), 0, "SSO").expect("answered");
    let shown = f
        .settle(&f.read_feature(), 1, "A day")
        .unwrap()
        .spec
        .unwrap();
    let open = shown.questions.iter().filter(|q| work::is_open(q)).count();
    assert_eq!(
        (shown.summary.open_questions, card().open_questions, open),
        (2, 2, 2)
    );
    assert_eq!(card().spec_slug.as_deref(), Some(FEATURE));
    assert_eq!(
        unmet().as_deref(),
        Some(
            "2 open questions on 001-x. Answer in Specs and save into spec.md before launching \
             this Task."
        )
    );

    assert_eq!(f.save(&shown).expect("saved"), 2);
    assert_eq!(card().open_questions, 0);
    assert_eq!(unmet(), None);
    // Saved and not committed, so the launch's checkout does not have them: the prompt does.
    let prepared = preview();
    let prompt = &prepared.view.prompt;
    for said in ["which method?", "SSO", "how long?", "A day"] {
        assert!(prompt.contains(said), "{said}: {prompt}");
    }

    // The file is asked again at the launch, whatever the preview standing open says.
    let launch = || {
        work::attempt_launch(
            &f.board,
            &block_engine::Store::open_in_memory().unwrap(),
            &git_service::GitService::new(),
            &prepared,
            &options(),
            &Default::default(),
            |_| -> Result<(), _> { panic!("launched") },
        )
        .err()
        .expect("refused")
        .code
    };
    let saved = std::fs::read_to_string(f.spec_md()).unwrap();
    std::fs::write(f.spec_md(), saved.replace("A: SSO", "A: Passkeys")).unwrap();
    assert_eq!(launch(), "stale_preview");
    std::fs::write(f.spec_md(), SPEC_MD).unwrap();
    assert_eq!(launch(), "launch_unmet");
    // One Tervin cannot read may hold an open question, so it is no reason to start.
    std::fs::write(f.spec_md(), [0xff, 0xfe]).unwrap();
    assert!(unmet()
        .expect("refused")
        .starts_with("Tervin could not read the spec.md of 001-x"));
}

#[test]
fn a_save_that_would_take_the_file_past_what_tervin_reads_is_refused() {
    let f = Fixture::new();
    // The second question would go out of sight with the file, and be launched past.
    let room = block_engine::workspace_dir::MAX_MEMBER_BYTES as usize - SPEC_MD.len() - 1;
    f.feature(&format!("{SPEC_MD}{}\n", "x".repeat(room)));
    let shown = f.settle(&f.read_feature(), 0, "SSO").unwrap().spec.unwrap();
    assert_eq!(f.save(&shown).unwrap_err().code, "spec_too_large");
    assert_eq!(f.read_feature().summary.open_questions, 2);
}

#[test]
fn an_answer_for_the_project_that_was_open_is_not_recorded_on_another() {
    let f = Fixture::new();
    f.feature(SPEC_MD);
    let shown = f.read_feature();
    let mut request = QuestionAnswer {
        labels: Vec::new(),
        expected_project: Some("/another/checkout".into()),
        source: DecisionSource::SpeckitMarker,
        question_ref: shown.questions[0].id.clone(),
        shown_sha256: shown.summary.hash.clone().unwrap(),
        chosen_option: None,
        answer: "SSO".into(),
    };
    for expected in [request.expected_project.clone(), None] {
        request.expected_project = expected;
        let refused =
            work::resolve_question(&f.board, f.root(), &request, &Default::default()).unwrap_err();
        assert_eq!(refused.code, "project_moved");
    }
    assert!(f.rows().is_empty());
}

#[test]
fn saves_from_many_windows_at_once_lose_no_answer() {
    let f = Fixture::new();
    f.feature(SPEC_MD);
    // One file each: every window holds its own connection to the board, as two processes do.
    let boards: Vec<Board> = (0..4)
        .map(|_| Board::open(&f.root().join(".board.sqlite3")).expect("a board"))
        .collect();
    f.settle(&f.read_feature(), 0, "SSO").expect("answered");
    let shown = f
        .settle(&f.read_feature(), 1, "A day")
        .unwrap()
        .spec
        .unwrap();
    let hash = shown.summary.hash.clone().unwrap();
    let key = f.key();
    let saved: usize = std::thread::scope(|scope| {
        let runs: Vec<_> = boards
            .iter()
            .map(|board| {
                scope.spawn(|| speckit::save_answers(board, f.root(), &key, FEATURE, &hash))
            })
            .collect();
        runs.into_iter()
            .map(|run| run.join().unwrap().unwrap_or(0))
            .sum()
    });
    assert_eq!(saved, 2, "one Save wrote both, and the rest were refused");
    assert_eq!(f.read_feature().summary.open_questions, 0);
}
