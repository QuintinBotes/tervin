//! Spec 014's host half over real files: a person's press on a note, the file it renders
//! and the Ledger row that says so.

use std::path::{Path, PathBuf};

use block_engine::run::{Actor, Gate};
use tervin_app::knowledge::{add_note, decide_note, notes, notes_path, write_notes};
use tervin_work::{NoteDecision, NoteState, Store as Board};

struct Fixture {
    _dir: tempfile::TempDir,
    root: PathBuf,
    board: Board,
    ledger: block_engine::Store,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap().join("proj");
        std::fs::create_dir(&root).unwrap();
        Self {
            root,
            board: Board::open(&dir.path().join("board.sqlite3")).unwrap(),
            ledger: block_engine::Store::open_in_memory().unwrap(),
            _dir: dir,
        }
    }

    fn propose(&self, text: &str) -> String {
        self.board
            .propose_note(&self.key(), "claude-code", text, tervin_core::now())
            .unwrap()
            .id
    }

    fn key(&self) -> String {
        self.root.display().to_string()
    }

    fn file(&self) -> PathBuf {
        self.root.join(".tervin/memory/proj.md")
    }

    fn decide(&self, id: &str, decision: NoteDecision) -> tervin_app::knowledge::NoteChange {
        decide_note(&self.board, &self.ledger, &self.root, id, &decision).unwrap()
    }

    fn refuse(&self, id: &str) -> tervin_app::knowledge::NoteChange {
        let reason = "Not true any more.".to_string();
        self.decide(id, NoteDecision::Refuse { reason })
    }

    fn runs(&self) -> usize {
        self.ledger.all_runs().unwrap().len()
    }
}

#[test]
fn approve_writes_the_file_after_the_row_commits_and_a_human_ledger_row_names_the_write() {
    let f = Fixture::new();
    let id = f.propose("Run the tests with one worker.");
    assert!(!f.root.join(".tervin").exists(), "a proposal wrote a file");

    let done = f.decide(&id, NoteDecision::Approve);
    assert_eq!(done.note.state, NoteState::Approved);
    assert_eq!(done.written.as_deref(), Some(".tervin/memory/proj.md"));
    assert_eq!(done.problem, None);
    let text = std::fs::read_to_string(f.file()).unwrap();
    assert!(
        text.contains("\n> Run the tests with one worker.\n"),
        "{text}"
    );
    assert!(text.contains("called itself claude-code"), "{text}");

    let runs = f.ledger.all_runs().unwrap();
    assert_eq!(runs.len(), 1);
    assert_eq!(runs[0].run.actor, Actor::Human);
    assert_eq!(runs[0].run.gate, Gate::Ungated);
    assert_eq!(
        runs[0].run.intent,
        "notes rendered to .tervin/memory/proj.md: 1 approved"
    );

    // Taking it back reaches the file too, or the next agent is still told it.
    let back = f.refuse(&id);
    assert_eq!(back.written.as_deref(), Some(".tervin/memory/proj.md"));
    let text = std::fs::read_to_string(f.file()).unwrap();
    assert!(!text.contains("one worker"), "{text}");
}

#[test]
fn a_failed_file_write_leaves_the_row_approved_and_says_the_file_was_not_written() {
    let f = Fixture::new();
    let outside = f.root.parent().unwrap().join("outside");
    std::fs::create_dir(&outside).unwrap();
    std::os::unix::fs::symlink(&outside, f.root.join(".tervin")).unwrap();
    let id = f.propose("One worker.");
    let done = f.decide(&id, NoteDecision::Approve);
    assert_eq!(done.written, None);
    let problem = done.problem.expect("a problem");
    assert!(
        problem.starts_with("The notes file was not written: "),
        "{problem}"
    );
    assert_eq!(std::fs::read_dir(&outside).unwrap().count(), 0);
    assert_eq!(
        notes(&f.board, &f.root).unwrap().notes[0].state,
        NoteState::Approved
    );
    assert_eq!(f.runs(), 0, "a write that failed is in the ledger");

    // And the next press renders both.
    std::fs::remove_file(f.root.join(".tervin")).unwrap();
    add_note(&f.board, &f.ledger, &f.root, &f.key(), "Two.").unwrap();
    let text = std::fs::read_to_string(f.file()).unwrap();
    assert!(
        text.contains("> One worker.") && text.contains("> Two."),
        "{text}"
    );
}

#[test]
fn a_file_tervin_did_not_render_is_never_replaced() {
    let f = Fixture::new();
    std::fs::create_dir_all(f.file().parent().unwrap()).unwrap();
    std::fs::write(f.file(), "My own notes.\n").unwrap();
    let id = f.propose("One worker.");
    let done = f.decide(&id, NoteDecision::Approve);
    assert!(done.problem.unwrap().contains("did not render"));
    assert_eq!(
        std::fs::read_to_string(f.file()).unwrap(),
        "My own notes.\n"
    );
    // With nothing to write there is nothing to complain of.
    assert!(!write_notes(&f.root, &notes_path(&f.root), &[]).unwrap());
}

#[test]
fn refuse_records_the_reason_and_writes_nothing() {
    let f = Fixture::new();
    let id = f.propose("One worker.");
    let done = f.refuse(&id);
    assert_eq!(done.note.state, NoteState::Refused);
    assert_eq!(done.note.reason.as_deref(), Some("Not true any more."));
    assert_eq!((done.written, done.problem), (None, None));
    assert!(!f.root.join(".tervin").exists());
    assert_eq!(f.runs(), 0);
}

#[test]
fn add_note_is_approved_by_the_press_and_renders() {
    let f = Fixture::new();
    let done = add_note(&f.board, &f.ledger, &f.root, &f.key(), "One worker.").unwrap();
    assert_eq!(done.note.state, NoteState::Approved);
    assert_eq!(done.note.decided_by.as_deref(), Some("person"));
    assert!(std::fs::read_to_string(f.file())
        .unwrap()
        .contains("written by a person"));

    let refused = add_note(&f.board, &f.ledger, &f.root, "/elsewhere", "Not here.").err();
    assert_eq!(refused.expect("a refusal").code, "project_changed");
}

#[test]
fn the_notes_file_leaves_the_checkout_clean() {
    let git = |root: &Path, args: &[&str]| {
        let out = std::process::Command::new("git")
            .current_dir(root)
            .args(args)
            .output();
        out.map(|out| String::from_utf8_lossy(&out.stdout).into_owned())
    };
    let f = Fixture::new();
    if git(&f.root, &["init"]).is_err() {
        eprintln!("skipped: no git on this machine");
        return;
    }
    add_note(&f.board, &f.ledger, &f.root, &f.key(), "One worker.").unwrap();
    assert!(f.file().exists());
    assert_eq!(git(&f.root, &["status", "--porcelain"]).unwrap(), "");
}
