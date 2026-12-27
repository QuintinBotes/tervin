//! Spec 014's host half over real files: a person's press on a note, the file it renders
//! and the Ledger row that says so.

use std::path::{Path, PathBuf};

use block_engine::run::{Actor, Gate};
use tervin_app::knowledge::{add_note, decide_note, notes, notes_path, write_notes};
use tervin_work::{NoteDecision, NoteState, Store as Board};

#[path = "support/embedder.rs"]
mod embedder;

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

    use tervin_app::knowledge::{
        index_text, save_settings, save_switch, search, status, Embedder, Indexing,
        KnowledgeSettings, Mode, SWITCHED_OFF,
    };
    use tervin_app::tasks::Tasks;
    use tervin_core::task::{TaskKind, TaskState};
    use tervin_core::CapabilityLevel;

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
                .passages
                .into_iter()
                .map(|p| p.path)
                .collect()
        }

        fn save(&self, transcripts: bool, embedder: Option<Embedder>) -> Result<(), String> {
            self.change(KnowledgeSettings {
                on: Some(true),
                transcripts: Some(transcripts),
                embedder: Some(embedder),
            })
        }

        fn change(&self, chosen: KnowledgeSettings) -> Result<(), String> {
            save_settings(
                &self.settings,
                &self.indexing,
                &self.db(),
                &self.key(),
                &chosen,
            )
            .map_err(|e| e.message)
        }
    }

    fn local(server: &super::embedder::Embedder) -> Embedder {
        Embedder {
            url: server.url(),
            model: "fixture-embed".into(),
            key_var: None,
            remote: false,
            folders: Vec::new(),
        }
    }

    /// The fixture as a remote embedder: on loopback, and asked for consent all the same,
    /// since the person chose it as one.
    fn remote(server: &super::embedder::Embedder, folders: &[&str]) -> Embedder {
        Embedder {
            remote: true,
            folders: folders.iter().map(|f| f.to_string()).collect(),
            ..local(server)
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
        let searched = search(&t.settings, &t.db(), &t.root, "walrus")
            .map(|_| ())
            .unwrap_err();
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
        let said = search(&t.settings, &t.db(), &t.root, "walrus")
            .map(|_| ())
            .unwrap_err();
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
        let said = search(&t.settings, &t.db(), &t.root, "walrus")
            .map(|_| ())
            .unwrap_err();
        assert_eq!(said.code, "not_indexed");
    }

    #[test]
    fn a_project_switched_on_and_never_indexed_says_so_rather_than_finding_nothing() {
        let t = Text::new();
        t.switch(true);
        let said = search(&t.settings, &t.db(), &t.root, "walrus")
            .map(|_| ())
            .unwrap_err();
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

    #[test]
    fn knowledge_search_answers_fts_and_says_why_when_no_embedder_is_chosen() {
        let t = Text::new();
        t.switch(true);
        t.index().unwrap();
        let found = search(&t.settings, &t.db(), &t.root, "walrus").unwrap();
        assert_eq!(found.mode, Mode::Fts);
        assert!(found.reason.unwrap().contains("No embedder"));
        let shown = status(&t.settings, &t.db(), &t.root);
        assert!(matches!(
            shown.embeddings,
            CapabilityLevel::Unsupported { .. }
        ));
    }

    #[test]
    fn a_chosen_local_endpoint_that_answered_makes_search_fused_with_both_ranks_and_the_score() {
        let server = super::embedder::Embedder::start();
        let t = Text::new();
        t.save(false, Some(local(&server))).unwrap();
        t.index().unwrap();
        let found = search(&t.settings, &t.db(), &t.root, "walrus").unwrap();
        assert_eq!(found.mode, Mode::Fused, "{:?}", found.reason);
        let first = &found.passages[0];
        assert_eq!(first.path, "notes.md");
        assert_eq!((first.fts_rank, first.vec_rank), (Some(1), Some(1)));
        assert_eq!(first.score, Some(2.0 / 61.0));
        let shown = status(&t.settings, &t.db(), &t.root);
        assert_eq!(shown.embeddings, CapabilityLevel::Supported);
        assert_eq!(shown.vectors, CapabilityLevel::Supported);
        let answered = shown.answered.expect("an answer");
        assert_eq!(answered.model, "fixture-embed");
        assert_eq!(answered.host, server.url().trim_end_matches("/v1"));
    }

    #[test]
    fn an_endpoint_that_stops_answering_falls_back_to_fts_with_its_error_and_retries_nothing() {
        let server = super::embedder::Embedder::start();
        let t = Text::new();
        t.save(false, Some(local(&server))).unwrap();
        t.index().unwrap();
        server.stop_answering();
        let before = server.requests().len();
        let found = search(&t.settings, &t.db(), &t.root, "walrus").unwrap();
        assert_eq!(found.mode, Mode::Fts);
        assert!(
            found.reason.as_deref().unwrap().contains("503"),
            "{:?}",
            found.reason
        );
        assert_eq!(found.passages[0].path, "notes.md");
        assert_eq!(server.requests().len(), before + 1, "a request was retried");
        match status(&t.settings, &t.db(), &t.root).embeddings {
            CapabilityLevel::Partial { note } => assert!(note.contains("503"), "{note}"),
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn embeddings_is_partial_until_a_response_was_observed_and_supported_after() {
        let server = super::embedder::Embedder::start();
        let t = Text::new();
        t.save(false, Some(local(&server))).unwrap();
        let shown = status(&t.settings, &t.db(), &t.root);
        assert!(
            matches!(shown.embeddings, CapabilityLevel::Partial { .. }),
            "{:?}",
            shown.embeddings
        );
        assert!(matches!(shown.vectors, CapabilityLevel::Unsupported { .. }));
        assert!(server.requests().is_empty(), "a choice sent something");
        t.index().unwrap();
        assert_eq!(
            status(&t.settings, &t.db(), &t.root).embeddings,
            CapabilityLevel::Supported
        );
    }

    #[test]
    fn a_local_choice_must_be_on_this_machine() {
        let t = Text::new();
        let far = Embedder {
            url: "https://embed.example.com/v1".into(),
            model: "m".into(),
            key_var: None,
            remote: false,
            folders: Vec::new(),
        };
        let said = t.save(false, Some(far)).unwrap_err();
        assert!(said.contains("embed.example.com"), "{said}");
    }

    #[test]
    fn a_remote_embedder_without_consent_for_this_project_is_sent_nothing() {
        let server = super::embedder::Embedder::start();
        let t = Text::new();
        let said = t.save(false, Some(remote(&server, &[]))).unwrap_err();
        assert!(said.contains("folder"), "{said}");
        // A choice kept from before, with no folder consented to.
        t.switch(true);
        let stale = serde_json::to_string(&remote(&server, &[])).unwrap();
        t.settings
            .kv_set(&format!("knowledge.embedder.{}", t.key()), &stale)
            .unwrap();
        t.index().unwrap();
        let found = search(&t.settings, &t.db(), &t.root, "walrus").unwrap();
        assert_eq!(found.mode, Mode::Fts);
        assert!(server.requests().is_empty(), "text went without consent");
        assert!(matches!(
            status(&t.settings, &t.db(), &t.root).embeddings,
            CapabilityLevel::Unsupported { .. }
        ));
    }

    #[test]
    fn a_folder_added_after_consent_is_not_sent_until_consent_is_given_again() {
        let server = super::embedder::Embedder::start();
        let t = Text::new();
        t.switch(true);
        t.index().unwrap();
        assert_eq!(status(&t.settings, &t.db(), &t.root).folders, ["."]);
        t.save(false, Some(remote(&server, &["."]))).unwrap();
        t.index().unwrap();
        assert_eq!(server.inputs(), ["The walrus sleeps at noon."]);

        std::fs::create_dir(t.root.join("new")).unwrap();
        std::fs::write(t.root.join("new/zebra.md"), "A zebra walrus.\n").unwrap();
        t.index().unwrap();
        let sent = server.requests().len();
        let found = search(&t.settings, &t.db(), &t.root, "walrus").unwrap();
        assert_eq!(found.mode, Mode::Fts);
        assert!(
            found.reason.as_deref().unwrap().contains("new"),
            "{:?}",
            found.reason
        );
        assert_eq!(
            server.requests().len(),
            sent,
            "the query went after the folders changed"
        );
        assert!(!server.inputs().iter().any(|text| text.contains("zebra")));
        let shown = status(&t.settings, &t.db(), &t.root);
        assert_eq!(shown.folders, [".", "new"]);
        match shown.embeddings {
            CapabilityLevel::Unsupported { reason } => assert!(reason.contains("new"), "{reason}"),
            other => panic!("{other:?}"),
        }

        t.save(false, Some(remote(&server, &[".", "new"]))).unwrap();
        t.index().unwrap();
        assert!(server.inputs().iter().any(|text| text.contains("zebra")));
    }

    #[test]
    fn the_request_carries_chunk_text_and_the_model_id_and_nothing_else() {
        let server = super::embedder::Embedder::start();
        let t = Text::new();
        t.save(false, Some(local(&server))).unwrap();
        t.index().unwrap();
        let requests = server.requests();
        assert_eq!(requests.len(), 1);
        assert_eq!(requests[0].path, "/v1/embeddings");
        assert_eq!(
            requests[0].body,
            serde_json::json!({
                "model": "fixture-embed",
                "input": ["The walrus sleeps at noon."],
            })
        );
        assert!(requests[0]
            .headers
            .iter()
            .all(|(name, _)| name != "authorization"));
    }

    #[test]
    fn a_named_key_variable_is_sent_as_a_bearer() {
        let server = super::embedder::Embedder::start();
        let t = Text::new();
        // Names no other test reads, so setting one races nothing.
        std::env::set_var("TERVIN_TEST_EMBEDDER_KEY_014", "k-014");
        let keyed = Embedder {
            key_var: Some("TERVIN_TEST_EMBEDDER_KEY_014".into()),
            ..local(&server)
        };
        t.save(false, Some(keyed)).unwrap();
        t.index().unwrap();
        let requests = server.requests();
        assert!(requests[0]
            .headers
            .iter()
            .any(|(name, value)| name == "authorization" && value == "Bearer k-014"));
    }

    /// A Thread of this project whose prompt holds `said`, and one Block it ran.
    fn a_thread(t: &Text, said: &str) -> tervin_core::ThreadId {
        let thread = tervin_core::thread::Thread::new(
            agent(),
            t.root.display().to_string(),
            "Fix the build",
        );
        store(t, thread, said)
    }

    fn agent() -> tervin_core::AgentIdentity {
        tervin_core::AgentIdentity::new("fixture", "Fixture", tervin_core::Tier::Structured)
    }

    fn store(t: &Text, thread: tervin_core::thread::Thread, said: &str) -> tervin_core::ThreadId {
        use tervin_core::{EventPayload, TervinEvent};
        t.settings.upsert_thread(&thread).unwrap();
        let prompt = TervinEvent::new(
            agent(),
            "row",
            EventPayload::UserPrompted {
                text: said.into(),
                attached: None,
            },
        )
        .with_thread(thread.id.clone());
        t.settings.append_event(&prompt, None).unwrap();
        let mut block = block_engine::Block::new(
            tervin_core::PaneId::new(),
            tervin_core::SessionId::new(),
            "cargo build",
            thread.cwd.clone(),
            "local",
        );
        block.thread_id = Some(thread.id.clone());
        block.output.inline = b"\x1b[31merror: the okapi is missing\x1b[0m\n".to_vec();
        t.settings.upsert_block(&block).unwrap();
        thread.id
    }

    #[test]
    fn with_the_opt_in_off_thread_events_are_not_read_and_the_chunk_count_is_unchanged() {
        let t = Text::new();
        a_thread(&t, "The aardvark broke the build.");
        t.switch(true);
        let indexed = t.index().unwrap().unwrap();
        assert_eq!(indexed.chunks, 1);
        assert!(t.found("aardvark").is_empty());
        assert!(!status(&t.settings, &t.db(), &t.root).transcripts);
    }

    #[test]
    fn after_the_opt_in_and_a_reindex_a_unique_sentence_from_a_thread_is_found_and_names_the_thread(
    ) {
        let server = super::embedder::Embedder::start();
        let t = Text::new();
        let id = a_thread(&t, "The aardvark broke the build.");
        t.save(true, Some(local(&server))).unwrap();
        assert!(status(&t.settings, &t.db(), &t.root).transcripts);
        let indexed = t.index().unwrap().unwrap();
        assert_eq!(indexed.chunks, 2);
        // No transcript goes to an embedder.
        assert!(!server.inputs().iter().any(|text| text.contains("aardvark")));
        let found = search(&t.settings, &t.db(), &t.root, "aardvark").unwrap();
        let passage = &found.passages[0];
        assert_eq!(passage.thread_id.as_deref(), Some(id.as_str()));
        assert!(passage.path.contains("Fix the build"), "{}", passage.path);
        assert!(passage.text.contains("aardvark"));
        assert_eq!(passage.vec_rank, None);
        // And the output of a command it ran, without its colours.
        let ran = search(&t.settings, &t.db(), &t.root, "okapi").unwrap();
        let ran = ran
            .passages
            .iter()
            .find(|p| p.thread_id.is_some())
            .expect("the Block");
        assert!(
            ran.text
                .contains("$ cargo build\nerror: the okapi is missing"),
            "{}",
            ran.text
        );

        t.save(false, Some(local(&server))).unwrap();
        t.index().unwrap();
        let found = search(&t.settings, &t.db(), &t.root, "aardvark").unwrap();
        assert!(
            found.passages.iter().all(|p| p.thread_id.is_none()),
            "switching off kept the transcript"
        );
    }

    #[test]
    fn a_press_on_a_stale_form_changes_only_what_it_pressed() {
        let server = super::embedder::Embedder::start();
        let t = Text::new();
        t.switch(true);
        t.index().unwrap();
        t.save(false, Some(remote(&server, &["."]))).unwrap();
        // Stop using it, then a transcripts press from a form still showing the embedder.
        t.change(KnowledgeSettings {
            embedder: Some(None),
            ..Default::default()
        })
        .unwrap();
        t.change(KnowledgeSettings {
            transcripts: Some(true),
            ..Default::default()
        })
        .unwrap();
        let shown = status(&t.settings, &t.db(), &t.root);
        assert_eq!(shown.embedder, None, "a stale press restored the consent");
        assert!(shown.transcripts && shown.on);
    }

    #[test]
    fn changing_transcripts_keeps_every_vector_and_sends_nothing_again() {
        let server = super::embedder::Embedder::start();
        let t = Text::new();
        t.save(false, Some(local(&server))).unwrap();
        t.index().unwrap();
        let sent = server.requests().len();
        t.change(KnowledgeSettings {
            transcripts: Some(true),
            ..Default::default()
        })
        .unwrap();
        t.index().unwrap();
        assert_eq!(
            server.requests().len(),
            sent,
            "the project's text was sent again"
        );
        assert_eq!(
            status(&t.settings, &t.db(), &t.root).vectors,
            CapabilityLevel::Supported
        );
    }

    #[test]
    fn a_thread_is_the_projects_only_where_it_ran_there_or_in_a_worktree_cut_from_it() {
        let t = Text::new();
        // Another project of the same folder name, in a worktree of its own.
        let mut elsewhere =
            tervin_core::thread::Thread::new(agent(), "/elsewhere/worktrees/t1", "Other");
        elsewhere.project = Some("proj".into());
        store(&t, elsewhere, "The pangolin is elsewhere.");
        // This project's, in a worktree cut from it, naming no project.
        let mut cut = tervin_core::thread::Thread::new(agent(), "/data/worktrees/t2", "Cut");
        cut.launch = Some(
            serde_json::from_value(serde_json::json!({
                "profile_id": "p", "identity": "i", "tier": "worktree",
                "repo": t.root.display().to_string(),
            }))
            .unwrap(),
        );
        store(&t, cut, "The tapir is here.");
        t.save(true, None).unwrap();
        t.index().unwrap();
        let found = |q| search(&t.settings, &t.db(), &t.root, q).unwrap().passages;
        assert!(
            found("pangolin").is_empty(),
            "another project's Thread was read"
        );
        assert_eq!(found("tapir").len(), 1);
    }

    #[test]
    fn a_forgotten_thread_and_a_switch_turned_off_are_not_found_before_the_next_reindex() {
        let t = Text::new();
        let id = a_thread(&t, "The aardvark broke the build.");
        a_thread(&t, "The axolotl fixed it.");
        t.save(true, None).unwrap();
        t.index().unwrap();
        t.settings.forget_thread(&id).unwrap();
        let found = |q| search(&t.settings, &t.db(), &t.root, q).unwrap().passages;
        assert!(found("aardvark").is_empty());
        assert_eq!(found("axolotl").len(), 1);
        t.change(KnowledgeSettings {
            transcripts: Some(false),
            ..Default::default()
        })
        .unwrap();
        assert!(found("axolotl").is_empty());
    }
}
