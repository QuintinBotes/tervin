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
        text.contains("\n```text\nRun the tests with one worker.\n```\n"),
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
        text.contains("```text\nOne worker.\n```") && text.contains("```text\nTwo.\n```"),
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
fn a_render_somebody_added_to_is_never_replaced() {
    let f = Fixture::new();
    add_note(&f.board, &f.ledger, &f.root, &f.key(), "One worker.").unwrap();
    let mine = format!(
        "{}\nMy own paragraph.\n",
        std::fs::read_to_string(f.file()).unwrap()
    );
    std::fs::write(f.file(), &mine).unwrap();
    let done = add_note(&f.board, &f.ledger, &f.root, &f.key(), "Two.").unwrap();
    assert!(done
        .problem
        .unwrap()
        .contains("did not render, or one changed since"));
    assert_eq!(std::fs::read_to_string(f.file()).unwrap(), mine);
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
    // A file a person puts beside the render is theirs, and git still sees it, so a
    // worktree holding it is never retired as clean.
    std::fs::write(f.root.join(".tervin/memory/research.md"), "mine\n").unwrap();
    assert_eq!(
        git(&f.root, &["status", "--porcelain", "--untracked-files=all"]).unwrap(),
        "?? .tervin/memory/research.md\n"
    );
}

#[test]
fn an_ignore_file_an_earlier_build_wrote_is_narrowed_and_any_other_is_left() {
    let f = Fixture::new();
    let ignore = f.root.join(".tervin/memory/.gitignore");
    std::fs::create_dir_all(ignore.parent().unwrap()).unwrap();
    std::fs::write(&ignore, "*\n").unwrap();
    add_note(&f.board, &f.ledger, &f.root, &f.key(), "One worker.").unwrap();
    assert_eq!(
        std::fs::read_to_string(&ignore).unwrap(),
        "/.gitignore\n/proj.md\n"
    );
    std::fs::write(&ignore, "mine\n").unwrap();
    add_note(&f.board, &f.ledger, &f.root, &f.key(), "Two.").unwrap();
    assert_eq!(std::fs::read_to_string(&ignore).unwrap(), "mine\n");
}

// ------------------------------------------------------------------ promotion

#[test]
fn promote_writes_one_skill_md_with_the_notes_text_and_a_human_ledger_row() {
    let f = Fixture::new();
    let id = f.propose("Run the tests with one worker.\n---\nname: evil");
    f.decide(&id, NoteDecision::Approve);
    let before = f.runs();
    let path = tervin_app::knowledge::promote_note(&f.board, &f.ledger, &f.root, &id, "one-worker")
        .unwrap();
    assert_eq!(path, ".tervin/skills/one-worker/SKILL.md");
    let written = std::fs::read_to_string(f.root.join(&path)).unwrap();
    assert_eq!(
        written,
        "---\nname: \"one-worker\"\ndescription: \"Run the tests with one worker.\"\n---\n\n\
         Run the tests with one worker.\n---\nname: evil\n"
    );
    assert_eq!(f.runs(), before + 1);
    let run = &f.ledger.all_runs().unwrap().last().unwrap().run.clone();
    assert!(matches!(run.actor, Actor::Human));
    assert!(matches!(run.gate, Gate::Ungated));
    assert!(run.intent.contains(&path), "{}", run.intent);
    assert_eq!(notes(&f.board, &f.root).unwrap().skills, ["one-worker"]);

    // A second press does not replace what is there.
    let again =
        tervin_app::knowledge::promote_note(&f.board, &f.ledger, &f.root, &id, "one-worker")
            .unwrap_err();
    assert_eq!(again.code, "skill_exists");
}

#[test]
fn a_proposed_note_cannot_be_promoted_and_nothing_is_written() {
    let f = Fixture::new();
    let id = f.propose("Run the tests with one worker.");
    let refused =
        tervin_app::knowledge::promote_note(&f.board, &f.ledger, &f.root, &id, "one-worker")
            .unwrap_err();
    assert_eq!(refused.code, "not_approved");
    assert!(!f.root.join(".tervin").exists());
    assert_eq!(f.runs(), 0);
}

#[test]
fn a_skill_name_that_is_not_a_plain_folder_name_is_refused() {
    let f = Fixture::new();
    let id = f.propose("One worker.");
    f.decide(&id, NoteDecision::Approve);
    for name in [
        "",
        "../up",
        "a/b",
        "Upper",
        "-lead",
        "two--hyphens",
        ".hidden",
        "x y",
    ] {
        let refused = tervin_app::knowledge::promote_note(&f.board, &f.ledger, &f.root, &id, name)
            .unwrap_err();
        assert_eq!(refused.code, "skill_name", "{name:?}");
    }
    assert!(!f.root.join(".tervin/skills").exists());
}

#[test]
fn before_any_promote_no_skills_directory_exists() {
    let f = Fixture::new();
    let id = f.propose("One worker.");
    f.decide(&id, NoteDecision::Approve);
    assert!(!f.root.join(".tervin/skills").exists());
    assert!(notes(&f.board, &f.root).unwrap().skills.is_empty());
}

// ------------------------------------------------------------------ text search

mod text {
    use std::path::{Path, PathBuf};

    use tervin_app::knowledge::{index_text, save_switch, search, status, Indexing, SWITCHED_OFF};
    use tervin_app::tasks::Tasks;
    use tervin_core::task::{TaskKind, TaskState};

    struct Text {
        dir: tempfile::TempDir,
        root: PathBuf,
        settings: block_engine::Store,
        tasks: Tasks,
        indexing: Indexing,
    }

    impl Text {
        fn new() -> Self {
            let dir = tempfile::tempdir().unwrap();
            let root = dir.path().canonicalize().unwrap().join("proj");
            std::fs::create_dir(&root).unwrap();
            std::fs::write(root.join("notes.md"), "The walrus sleeps at noon.\n").unwrap();
            std::fs::write(root.join("blob.bin"), b"walrus\0walrus").unwrap();
            std::fs::write(root.join("big.txt"), "walrus ".repeat(100_000)).unwrap();
            Self {
                root,
                settings: block_engine::Store::open_in_memory().unwrap(),
                tasks: Tasks::new(),
                indexing: Indexing::default(),
                dir,
            }
        }

        fn db(&self) -> PathBuf {
            self.dir.path().join("knowledge.sqlite3")
        }

        fn key(&self) -> String {
            self.root.display().to_string()
        }

        fn switch(&self, on: bool) {
            save_switch(&self.settings, &self.indexing, &self.db(), &self.key(), on).unwrap();
        }

        fn index(
            &self,
        ) -> Result<Option<file_index::store::Indexed>, tervin_app::commands::CommandError>
        {
            index_text(
                &self.settings,
                &self.tasks,
                &self.indexing,
                &self.db(),
                &self.root,
            )
        }

        fn found(&self, query: &str) -> Vec<String> {
            search(&self.settings, &self.db(), &self.root, query)
                .unwrap()
                .into_iter()
                .map(|p| p.path)
                .collect()
        }
    }

    fn no_file(path: &Path) -> bool {
        !path.exists()
    }

    #[test]
    fn with_indexing_off_no_file_content_is_read() {
        let t = Text::new();
        let refused = t.index().unwrap_err();
        assert_eq!(refused.message, SWITCHED_OFF);
        assert!(
            no_file(&t.db()),
            "a database was made for a project switched off"
        );
        assert!(
            t.tasks.list().is_empty(),
            "a run started for a project switched off"
        );
        let searched = search(&t.settings, &t.db(), &t.root, "walrus").unwrap_err();
        assert_eq!(searched.message, SWITCHED_OFF);
        assert!(!status(&t.settings, &t.db(), &t.root).on);
    }

    #[test]
    fn a_reindex_reports_chunks_as_a_count_on_task_changed_and_counts_what_it_skipped() {
        let t = Text::new();
        t.switch(true);
        let indexed = t.index().unwrap().expect("a run that finished");
        assert_eq!((indexed.files, indexed.chunks, indexed.skipped), (1, 1, 2));
        let task = &t.tasks.list()[0];
        assert_eq!(task.kind, TaskKind::KnowledgeIndex);
        assert_eq!(task.state, TaskState::Succeeded);
        let progress = task.progress.as_ref().expect("a count");
        assert_eq!((progress.done, progress.unit.as_str()), (1, "chunks"));
        assert_eq!(t.found("walrus noon"), ["notes.md"]);
        let shown = status(&t.settings, &t.db(), &t.root);
        assert!(shown.on);
        assert_eq!(shown.indexed, Some(indexed));
    }

    #[test]
    fn switching_off_forgets_the_projects_text_and_another_project_stays_off() {
        let t = Text::new();
        t.switch(true);
        t.index().unwrap();
        let other = t.dir.path().canonicalize().unwrap().join("other");
        std::fs::create_dir(&other).unwrap();
        let refused = index_text(&t.settings, &t.tasks, &t.indexing, &t.db(), &other).unwrap_err();
        assert_eq!(refused.message, SWITCHED_OFF);

        t.switch(false);
        t.switch(true);
        let said = search(&t.settings, &t.db(), &t.root, "walrus").unwrap_err();
        assert_eq!(said.code, "not_indexed", "switching off kept the text");
        assert_eq!(status(&t.settings, &t.db(), &t.root).indexed, None);
    }

    #[test]
    fn a_reindex_asked_while_one_runs_is_the_one_that_finishes() {
        let t = Text::new();
        t.switch(true);
        for n in 0..400 {
            std::fs::write(t.root.join(format!("f{n}.txt")), format!("badger {n}\n")).unwrap();
        }
        std::thread::scope(|scope| {
            let first = scope.spawn(|| t.index());
            let second = scope.spawn(|| t.index());
            let results = [
                first.join().unwrap().unwrap(),
                second.join().unwrap().unwrap(),
            ];
            // Whichever was asked last finishes; one asked earlier may finish first or
            // stand down, and never overwrites a later one.
            assert!(results.iter().any(Option::is_some));
        });
        // A run that stood down says so, and is never a failure.
        let states: Vec<TaskState> = t.tasks.list().iter().map(|task| task.state).collect();
        assert!(states.contains(&TaskState::Succeeded), "{states:?}");
        assert!(!states.contains(&TaskState::Failed), "{states:?}");
        assert_eq!(t.found("badger").len(), 20);
    }

    #[test]
    fn the_switch_is_written_by_its_own_command_and_never_by_settings_set() {
        let t = Text::new();
        t.switch(true);
        t.index().unwrap();
        let key = format!("knowledge.index.{}", t.key());
        let refused = tervin_app::commands::write_setting(&t.settings, &key, "off").unwrap_err();
        assert!(
            refused.message.contains("knowledge_settings_save"),
            "{}",
            refused.message
        );
        assert_eq!(t.found("walrus noon"), ["notes.md"]);
    }

    #[test]
    fn an_off_that_did_not_finish_is_finished_before_the_switch_goes_on_again() {
        let t = Text::new();
        t.switch(true);
        t.index().unwrap();
        // The switch went, and the app quit before the text did.
        t.settings
            .kv_delete(&format!("knowledge.index.{}", t.key()))
            .unwrap();
        t.switch(true);
        let said = search(&t.settings, &t.db(), &t.root, "walrus").unwrap_err();
        assert_eq!(said.code, "not_indexed");
    }

    #[test]
    fn a_project_switched_on_and_never_indexed_says_so_rather_than_finding_nothing() {
        let t = Text::new();
        t.switch(true);
        let said = search(&t.settings, &t.db(), &t.root, "walrus").unwrap_err();
        assert_eq!(said.code, "not_indexed");
        assert!(
            said.message.contains("knowledge_reindex"),
            "{}",
            said.message
        );
    }

    #[test]
    fn a_project_root_that_is_gone_says_not_indexed() {
        let t = Text::new();
        t.switch(true);
        std::fs::remove_dir_all(&t.root).unwrap();
        let said = t.index().unwrap_err();
        assert_eq!(said.code, "not_indexed");
        assert!(said.message.contains("not indexed"), "{}", said.message);
    }
}
