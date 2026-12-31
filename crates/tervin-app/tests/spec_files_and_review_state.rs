//! A Spec is two halves: a file in the repository and a row in the board's database.
//!
//! These are claims about the six `spec_*` commands, driven through the extracted
//! bodies rather than the `#[tauri::command]` wrappers, for the reason
//! `plan_file_and_thread_name.rs` gives one file over: a command takes a `State`, a
//! `State` exists only inside a webview call, and a rule only a command can reach is a
//! rule no test can drive.
//!
//! Real files in a real temporary project and a real SQLite board throughout. The thing
//! under test is which file is read, what is written back, and which rows move when a
//! Spec is approved, and a mock of either half would be a mock of the answer.

use std::path::{Path, PathBuf};
use tervin_app::work;
use tervin_work::{ExecutionMode, Isolation, SpecId, SpecStatus};
use tervin_work::{MoveActor, Spec, Store as Board, Task, TaskFilter, TaskStatus};

/// A person's Resolve of one `.tervin/specs` question, as `question_resolve` takes it, with the
/// Spec read again after it.
fn resolve(
    board: &Board,
    root: &Path,
    question: &str,
    shown: &str,
    answer: &str,
) -> Result<work::SpecDetail, tervin_app::commands::CommandError> {
    work::resolve_question(
        board,
        root,
        &work::QuestionAnswer {
            labels: Vec::new(),
            expected_project: None,
            source: tervin_work::DecisionSource::TervinSpec,
            question_ref: question.to_string(),
            shown_sha256: shown.to_string(),
            chosen_option: None,
            answer: answer.to_string(),
        },
        &Default::default(),
    )
    .map(|resolved| resolved.spec.expect("the Spec read again"))
}

/// A project directory with `.tervin/specs/` in it, and the board beside it.
struct Fixture {
    dir: tempfile::TempDir,
    board: Board,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("a temporary directory");
        std::fs::create_dir_all(dir.path().join(".tervin/specs")).expect("the specs directory");
        // A file on disk rather than `open_in_memory`, because the migration is part of
        // what every one of these exercises and a database created empty each time is
        // never the file that already existed.
        let board = Board::open(&dir.path().join("board.sqlite3")).expect("a board");
        Self { dir, board }
    }

    fn root(&self) -> &Path {
        self.dir.path()
    }

    /// The key the board scopes this project's Specs by, as `work.rs` computes it.
    fn key(&self) -> String {
        std::fs::canonicalize(self.dir.path())
            .unwrap_or_else(|_| self.dir.path().to_path_buf())
            .display()
            .to_string()
    }

    fn write(&self, slug: &str, body: &str) -> PathBuf {
        let path = self.dir.path().join(".tervin/specs").join(slug);
        std::fs::write(&path, body).expect("write the spec file");
        path
    }
}

const FULL: &str = "---\n\
    id: spec_0192abc\n\
    title: The work model and the board\n\
    repos:\n  - tervin\n\
    execution_mode: supervised_multi_agent\n\
    ---\n\
    \n\
    ## Requirements\n\
    \n\
    A Spec is a file with state in SQLite.\n\
    \n\
    ## Acceptance criteria\n\
    \n\
    - [x] The parser reads every section (test: `a_file_with_every_section_parses`)\n\
    - [ ] Unclassified lines are kept, not dropped\n\
    \n\
    ## Open questions\n\
    \n\
    - Should Runs share the Ledger's own command?\n\
    \n\
    ## Constraints\n\
    \n\
    No em dash on any added line.\n\
    \n\
    ## Decisions\n\
    \n\
    R3: the transition table is Tervin's, seeded from SCF's.\n";

#[test]
fn a_spec_file_nobody_has_reviewed_is_listed_as_a_draft_and_keeps_that_id_next_time() {
    let f = Fixture::new();
    f.write("work-model.md", FULL);

    let first = work::list_specs(&f.board, f.root()).expect("a listing");
    assert_eq!(
        first.len(),
        1,
        "the one file in the directory was not listed"
    );
    let summary = &first[0];
    assert_eq!(summary.slug, "work-model");
    assert_eq!(summary.title, "The work model and the board");
    assert_eq!(
        summary.status,
        SpecStatus::Draft,
        "a file nobody has reviewed is a draft, not an approved Spec"
    );
    // Ruling R16: the row's id is minted here and the frontmatter's is reported beside
    // it. That id is the file's claim about itself, so a file a stranger wrote would
    // otherwise name a row in this database.
    assert_ne!(
        summary.id.as_str(),
        "spec_0192abc",
        "the file's own claim about its id became the board's key for it"
    );
    assert_eq!(
        summary.declared_id.as_ref().map(SpecId::as_str),
        Some("spec_0192abc"),
        "the id the file claims was not reported"
    );

    // The identity has to survive the next launch, or every command that names a Spec
    // names a different one each time the surface is opened.
    let again = work::list_specs(&f.board, f.root()).expect("a second listing");
    assert_eq!(again.len(), 1);
    assert_eq!(again[0].id, summary.id);
}

#[test]
fn a_file_with_no_frontmatter_id_is_still_listed_and_keeps_the_id_it_was_adopted_under() {
    let f = Fixture::new();
    f.write("no-id.md", "## Requirements\n\nJust the body.\n");

    let first = work::list_specs(&f.board, f.root()).expect("a listing");
    assert_eq!(first.len(), 1);
    // The title falls back to the slug rather than to an empty string: a row drawn with
    // no name at all is a Spec the reader cannot tell from the one beside it.
    assert_eq!(first[0].title, "no-id");

    let again = work::list_specs(&f.board, f.root()).expect("a second listing");
    assert_eq!(
        again[0].id, first[0].id,
        "a minted id that changes per listing is an id nothing can name a Spec by"
    );
}

#[test]
fn lines_the_parser_could_not_classify_reach_the_surface_rather_than_being_dropped() {
    let f = Fixture::new();
    f.write(
        "raw.md",
        "## Requirements\n\nRead the file.\n\n## Threat model\n\nA hostile .tervin/ is untrusted input.\n",
    );
    let listed = work::list_specs(&f.board, f.root()).expect("a listing");
    let detail = work::read_spec(&f.board, f.root(), &listed[0].id).expect("the detail");

    assert_eq!(
        detail.raw,
        vec![
            "## Threat model".to_string(),
            "A hostile .tervin/ is untrusted input.".to_string(),
        ],
        "the two lines this build could not classify were dropped instead of kept"
    );
    assert_eq!(detail.summary.unparsed_lines, 2);
    assert_eq!(detail.requirements, "Read the file.");
}

#[test]
fn a_spec_whose_frontmatter_is_broken_is_listed_with_the_problem_and_the_body_intact() {
    let f = Fixture::new();
    f.write(
        "broken.md",
        "---\nid: [unterminated\n---\n\n## Requirements\n\nThis still has to be readable.\n",
    );

    let listed = work::list_specs(&f.board, f.root()).expect("a listing");
    assert_eq!(listed.len(), 1);
    assert!(
        listed[0].problem.is_some(),
        "a file whose header did not parse was listed as though nothing was wrong"
    );

    let detail = work::read_spec(&f.board, f.root(), &listed[0].id).expect("the detail");
    assert!(detail.frontmatter_problem.is_some());
    assert_eq!(
        detail.requirements, "This still has to be readable.",
        "a broken header is not a reason to hide the rest of somebody's spec"
    );
}

#[test]
fn the_text_a_reader_sees_is_the_file_verbatim() {
    let f = Fixture::new();
    f.write("verbatim.md", FULL);
    let listed = work::list_specs(&f.board, f.root()).expect("a listing");
    let detail = work::read_spec(&f.board, f.root(), &listed[0].id).expect("the detail");
    assert_eq!(
        detail.text, FULL,
        "the surface edits the file, so what it is given has to be the file"
    );
}

#[test]
fn saving_a_spec_writes_the_file_and_leaves_it_waiting_to_be_reviewed_again() {
    let f = Fixture::new();
    let path = f.write("save.md", FULL);
    let listed = work::list_specs(&f.board, f.root()).expect("a listing");
    let id = listed[0].id.clone();

    // Approved first, so the status change below is an observation rather than a
    // coincidence: a Spec edited after approval has to go back for review.
    f.board
        .set_spec_status(&id, SpecStatus::Approved, tervin_core::now())
        .expect("approve it by hand");

    let revised = FULL.replace("A Spec is a file", "A Spec is one file");
    let detail = work::save_spec_text(&f.board, f.root(), &id, &revised).expect("the save");

    assert_eq!(
        std::fs::read_to_string(&path).expect("read the file back"),
        revised,
        "the file on disk is not what was saved"
    );
    assert_eq!(
        detail.summary.status,
        SpecStatus::Clarifying,
        "an edited Spec was left approved, so nobody has to look at the change"
    );
    assert!(detail.text.contains("A Spec is one file"));
}

#[test]
fn a_spec_changed_on_disk_after_it_was_read_is_not_saved_over() {
    // #246: another editor saved the file after the surface read it.
    let f = Fixture::new();
    let path = f.write("raced.md", FULL);
    let id = work::list_specs(&f.board, f.root()).expect("a listing")[0]
        .id
        .clone();
    let theirs = FULL.replace("A Spec is a file", "A Spec is their file");
    std::fs::write(&path, &theirs).expect("the other editor's save");

    // Approved as it stands, by the other window: a refused stale save leaves that be.
    f.board
        .set_spec_status(&id, SpecStatus::Approved, tervin_core::now())
        .expect("approve it by hand");

    let mine = FULL.replace("A Spec is a file", "A Spec is my file");
    let refused = work::save_spec_text_over(&f.board, f.root(), &id, &mine, Some(FULL))
        .expect_err("a Spec changed on disk was saved over");
    assert_eq!(refused.code, "changed_on_disk", "{refused:?}");
    assert_eq!(std::fs::read_to_string(&path).expect("read"), theirs);
    assert_eq!(
        work::read_spec(&f.board, f.root(), &id)
            .expect("the detail")
            .summary
            .status,
        SpecStatus::Approved,
        "a save that wrote nothing withdrew the approval of what is there"
    );

    work::save_spec_text_over(&f.board, f.root(), &id, &mine, Some(&theirs))
        .expect("a save of what is there");
    assert_eq!(std::fs::read_to_string(&path).expect("read"), mine);
}

#[test]
fn a_spec_too_large_to_read_is_not_saved_over_without_a_comparison() {
    // #673: the editor had no text to name, because the file was past the read limit. A
    // save that names nothing only creates, so the other editor's file stays.
    let f = Fixture::new();
    let theirs = format!("{FULL}\n{}", "x".repeat(300 * 1024));
    let path = f.write("large.md", &theirs);
    let id = work::list_specs(&f.board, f.root()).expect("a listing")[0]
        .id
        .clone();
    f.board
        .set_spec_status(&id, SpecStatus::Approved, tervin_core::now())
        .expect("approve it by hand");

    let refused = work::save_spec_text_over(&f.board, f.root(), &id, FULL, None)
        .expect_err("an unread Spec was saved over");
    assert_eq!(refused.code, "already_exists", "{refused:?}");
    assert_eq!(std::fs::read_to_string(&path).expect("read"), theirs);
    assert_eq!(
        work::read_spec(&f.board, f.root(), &id)
            .expect("the detail")
            .summary
            .status,
        SpecStatus::Approved,
        "a save that wrote nothing withdrew the approval of what is there"
    );

    // Gone from disk, it is restored by saving, as before.
    std::fs::remove_file(&path).expect("remove it");
    work::save_spec_text_over(&f.board, f.root(), &id, FULL, None).expect("the restore");
    assert_eq!(std::fs::read_to_string(&path).expect("read"), FULL);
}

#[test]
fn a_slug_that_would_leave_the_specs_directory_is_refused_and_writes_nothing() {
    let f = Fixture::new();
    // Written through the store directly, because no listing would ever produce this
    // slug: the point is that the write route checks the name it is handed rather than
    // trusting where it came from.
    let id = SpecId::from("spec_escape");
    let now = tervin_core::now();
    f.board
        .save_spec(&Spec {
            id: id.clone(),
            project_root: f.key(),
            declared_id: None,
            slug: "../../escaped".to_string(),
            title: "Escaped".to_string(),
            status: SpecStatus::Draft,
            repos: Vec::new(),
            execution_mode: ExecutionMode::SingleAgent,
            skill_profile: None,
            spec_hash: None,
            created_at: now,
            updated_at: now,
            approved_at: None,
        })
        .expect("store the row");

    let refused = work::save_spec_text(&f.board, f.root(), &id, "anything at all");
    assert!(refused.is_err(), "a traversal in a slug was accepted");
    assert!(
        !f.root().join("../../escaped.md").exists(),
        "the refused write still landed"
    );
}

#[test]
fn approving_a_spec_with_an_open_question_is_refused_and_names_the_question() {
    let f = Fixture::new();
    f.write("questions.md", FULL);
    let listed = work::list_specs(&f.board, f.root()).expect("a listing");
    let id = listed[0].id.clone();

    let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    let result = work::approve_spec(
        &f.board,
        f.root(),
        &id,
        block_engine::run::spec_hash(&detail.text),
    )
    .expect("an answer");
    assert!(
        !result.approved,
        "a Spec with an unanswered question was approved"
    );
    let refusal = result.refused_because.expect("a reason");
    assert!(
        refusal.contains("Should Runs share the Ledger's own command?"),
        "the refusal did not say which question is open: {refusal}"
    );
    assert_eq!(
        f.board
            .spec(&id)
            .expect("read it back")
            .expect("the row")
            .status,
        SpecStatus::Draft,
        "a refused approval moved the Spec anyway"
    );
}

#[test]
fn a_resolution_line_with_nothing_after_it_leaves_the_question_open_and_blocks_approval() {
    // #251: `resolution:` with nothing after it was stored as an empty answer, so the
    // question was drawn resolved, counted as answered and raised no finding.
    let f = Fixture::new();
    f.write(
        "blank.md",
        "## Requirements\n\nSomething.\n\n## Acceptance criteria\n\n- [ ] It works\n\n\
         ## Open questions\n\n- Which option?\n  resolution:\n",
    );
    let id = work::list_specs(&f.board, f.root()).expect("a listing")[0]
        .id
        .clone();

    let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    assert_eq!(detail.questions.len(), 1);
    assert_eq!(
        detail.questions[0].resolution, None,
        "a blank resolution line was drawn as an answer"
    );
    assert_eq!(detail.summary.open_questions, 1);
    let result = work::approve_spec(
        &f.board,
        f.root(),
        &id,
        detail.summary.hash.clone().unwrap(),
    )
    .expect("an answer");
    assert!(
        !result.approved,
        "a Spec whose only question has a blank answer was approved"
    );
}

#[test]
fn a_blank_answer_an_earlier_build_stored_still_reads_as_an_open_question() {
    // #251's other half: the parser before the fix minted the board's row with "", and
    // that row outlives the fix.
    let f = Fixture::new();
    f.write(
        "stored.md",
        "## Requirements\n\nSomething.\n\n## Open questions\n\n- Which option?\n",
    );
    let id = work::list_specs(&f.board, f.root()).expect("a listing")[0]
        .id
        .clone();
    let mut row = f.board.questions(&id).expect("the questions").remove(0);
    row.resolution = Some(String::new());
    row.resolved_at = Some(tervin_core::now());
    f.board.save_question(&row).expect("the old parser's row");

    let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    assert_eq!(detail.questions[0].resolution, None);
    assert_eq!(detail.summary.open_questions, 1);
}

/// A Spec with these lines under Open questions, listed once so it has a row.
fn asking(f: &Fixture, questions: &str) -> SpecId {
    f.write(
        "asking.md",
        &format!(
            "## Requirements\n\nSomething.\n\n## Acceptance criteria\n\n- [ ] It works\n\n\
             ## Open questions\n\n{questions}"
        ),
    );
    work::list_specs(&f.board, f.root()).expect("a listing")[0]
        .id
        .clone()
}

/// Read the Spec, and try to approve exactly what was read.
fn read_and_approve(f: &Fixture, id: &SpecId) -> (work::SpecDetail, work::ApprovalResult) {
    let detail = work::read_spec(&f.board, f.root(), id).expect("the detail");
    let hash = detail.summary.hash.clone().expect("a digest");
    let result = work::approve_spec(&f.board, f.root(), id, hash).expect("an answer");
    (detail, result)
}

#[test]
fn one_question_twice_blocks_approval_until_one_is_reworded() {
    // #250. Answered or not: what a person is told apart by is the text alone.
    let f = Fixture::new();
    let twice = "- Which option?\n  resolution: The first.\n";
    let id = asking(&f, &twice.repeat(2));
    let (detail, result) = read_and_approve(&f, &id);
    let said = "The question “Which option?” is in the file more than once, so an answer to one \
                cannot be told from an answer to the other. Reword one in the file.";
    assert!(detail
        .findings
        .iter()
        .any(|finding| finding.message == said && finding.blocks_approval));
    assert!(!result.approved, "a doubled question was approved");
    assert_eq!(result.refused_because.as_deref(), Some(said));

    asking(
        &f,
        &format!("{twice}- Which option now?\n  resolution: The second.\n"),
    );
    let (_, result) = read_and_approve(&f, &id);
    assert!(result.approved, "{:?}", result.refused_because);
}

#[test]
fn a_spec_stored_with_two_rows_for_one_question_opens_and_rewording_hides_no_answer() {
    // #250: the first read of a doubled text gives each bullet a row and every later one
    // draws the first on both, so an answer to the second was never drawn again.
    for (first, second) in [(None, Some("B")), (Some("A"), Some("B"))] {
        let f = Fixture::new();
        let id = asking(&f, "");
        let made = tervin_core::now();
        for (row, answer) in [("specq_a", first), ("specq_b", second)] {
            f.board
                .save_question(&tervin_work::SpecQuestion {
                    id: row.to_string(),
                    spec_id: id.clone(),
                    text: "Which option?".to_string(),
                    resolution: answer.map(str::to_string),
                    created_at: made,
                    resolved_at: answer.map(|_| made),
                    source: tervin_work::DecisionSource::TervinSpec,
                    detail: None,
                    task_id: None,
                })
                .expect("the row");
        }
        let held = "Tervin also holds this answer to “Which option?”, which no question here \
                    shows: B";
        // Doubled, one bullet reworded, and the other one reworded.
        for (questions, left, approved) in [
            ("- Which option?\n- Which option?\n", 0, false),
            (
                "- Which option?\n- Which colour?\n  resolution: C\n",
                0,
                first.is_some(),
            ),
            (
                "- Which colour?\n  resolution: C\n- Which option?\n",
                1,
                first.is_some(),
            ),
        ] {
            asking(&f, questions);
            let (detail, result) = read_and_approve(&f, &id);
            // Never as the answer to the bullet left, which nobody gave it to.
            assert_eq!(detail.questions[left].resolution.as_deref(), first);
            assert!(detail
                .findings
                .iter()
                .any(|finding| finding.message == held && !finding.blocks_approval));
            assert_eq!(result.approved, approved, "{:?}", result.refused_because);
        }
    }
}

#[test]
fn a_resolution_line_that_differs_from_the_answer_drawn_is_said() {
    // #451. The answer given here is drawn over the file's line, written before or after it.
    let f = Fixture::new();
    let id = asking(&f, "- Q?\n");
    let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    let hash = detail.summary.hash.as_deref().unwrap();
    resolve(&f.board, f.root(), &detail.questions[0].id, hash, "SQLite").expect("the answer");
    let said = "Tervin reads the file's answer to “Q?” as: Memory. It holds another, and shows \
                that one: SQLite";

    for (line, differs) in [
        ("  resolution: Memory\n", true),
        ("  resolution: SQLite\n", false),
        ("", false),
    ] {
        asking(&f, &format!("- Q?\n{line}"));
        let (detail, result) = read_and_approve(&f, &id);
        assert_eq!(detail.questions[0].resolution.as_deref(), Some("SQLite"));
        let told: Vec<_> = detail
            .findings
            .iter()
            .map(|found| (found.message.as_str(), found.blocks_approval))
            .filter(|(message, _)| message.contains("Q?"))
            .collect();
        assert_eq!(told, vec![(said, false); usize::from(differs)]);
        assert!(result.approved, "{:?}", result.refused_because);
    }
}

#[test]
fn an_answer_a_bullet_draws_is_not_also_said_to_be_drawn_by_none() {
    // The read that mints the rows gives two bullets of one text a row each, and draws both.
    let f = Fixture::new();
    let id = asking(&f, "");
    let detail = work::save_spec_text(
        &f.board,
        f.root(),
        &id,
        "## Open questions\n\n- Q?\n  resolution: A\n- Q?\n  resolution: B\n",
    )
    .expect("the save");
    let answers: Vec<_> = detail.questions.iter().map(|q| &q.resolution).collect();
    assert_eq!(answers, [&Some("A".to_string()), &Some("B".to_string())]);
    assert!(!detail
        .findings
        .iter()
        .any(|finding| finding.message.starts_with("Tervin also holds")));
}

#[test]
fn approving_a_spec_promotes_its_backlog_tasks_and_records_the_approval_as_the_mover() {
    let f = Fixture::new();
    // No Open questions section at all, so there is nothing to refuse on.
    f.write(
        "ready.md",
        "---\nid: spec_ready\ntitle: Ready to go\n---\n\n## Requirements\n\nDo the thing.\n\n\
         ## Acceptance criteria\n\n- [ ] The thing is done\n",
    );
    let listed = work::list_specs(&f.board, f.root()).expect("a listing");
    let id = listed[0].id.clone();

    let now = tervin_core::now();
    let task = Task {
        id: tervin_core::TaskId::new(),
        // The same key `spec_approve` scopes its promotion by, which is R16 reaching the
        // Task: a card on another project's board is not one this approval may move.
        project_root: f.key(),
        spec_id: Some(id.clone()),
        key: "T-1".to_string(),
        title: "Do the thing".to_string(),
        body: "In full.".to_string(),
        status: TaskStatus::Backlog,
        role_id: None,
        execution_mode: ExecutionMode::SingleAgent,
        isolation: Isolation::Worktree,
        branch: None,
        worktree: None,
        port: None,
        thread_id: None,
        created_at: now,
        updated_at: now,
        archived_at: None,
    };
    f.board
        .create_task(&task, &MoveActor::Person)
        .expect("file the task");

    let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    let result = work::approve_spec(
        &f.board,
        f.root(),
        &id,
        block_engine::run::spec_hash(&detail.text),
    )
    .expect("an answer");
    assert!(result.approved, "{:?}", result.refused_because);
    assert_eq!(
        result.promoted, 1,
        "decision 25 promotes every Task under an approved Spec"
    );

    let moved = f
        .board
        .tasks(&TaskFilter::default())
        .expect("the board")
        .into_iter()
        .find(|t| t.id == task.id)
        .expect("the task");
    assert_eq!(moved.status, TaskStatus::ReadyForAgent);

    let history = f.board.transitions(&task.id).expect("the history");
    let promotion = history
        .iter()
        .find(|row| row.to_status == TaskStatus::ReadyForAgent)
        .expect("a row for the promotion");
    assert_eq!(
        promotion.actor,
        MoveActor::SpecApproval {
            spec_id: id.clone()
        },
        "the promotion was filed as a person's own drag, which nobody did"
    );

    assert_eq!(
        f.board
            .spec(&id)
            .expect("read it back")
            .expect("the row")
            .status,
        SpecStatus::Approved
    );
}

#[test]
fn resolving_a_question_records_the_answer_and_sends_the_spec_back_for_review() {
    let f = Fixture::new();
    f.write("resolve.md", FULL);
    let listed = work::list_specs(&f.board, f.root()).expect("a listing");
    let id = listed[0].id.clone();

    let before = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    assert_eq!(before.questions.len(), 1);
    let question = before.questions[0].id.clone();
    assert_eq!(before.questions[0].resolution, None);

    let after = resolve(
        &f.board,
        f.root(),
        &question,
        before.summary.hash.as_deref().unwrap(),
        "No, section 6 keeps them apart.",
    )
    .expect("the resolution");

    assert_eq!(
        after.questions[0].resolution.as_deref(),
        Some("No, section 6 keeps them apart."),
    );
    assert_eq!(after.summary.status, SpecStatus::Clarifying);
    assert_eq!(
        after.summary.open_questions, 0,
        "an answered question was still counted as open"
    );
}

#[test]
fn an_answer_to_a_file_that_changed_since_it_was_drawn_is_refused() {
    // #476. A window draws one `Retain logs?`. Another copies the bullet and rewords the
    // original, and the words the answer is filed by are now the copy's.
    let f = Fixture::new();
    let id = asking(&f, "- Retain logs?\n");
    let drawn = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    asking(&f, "- Retain audit logs?\n- Retain logs?\n");

    let refused = resolve(
        &f.board,
        f.root(),
        &drawn.questions[0].id,
        drawn.summary.hash.as_deref().unwrap(),
        "Yes",
    )
    .expect_err("an answer to what is no longer asked");
    assert_eq!(refused.code, "spec_changed");
    let now = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    assert!(now.questions.iter().all(|q| q.resolution.is_none()));

    let hash = now.summary.hash.as_deref().unwrap();
    resolve(&f.board, f.root(), &now.questions[0].id, hash, "Yes")
        .expect("an answer to what is asked now");

    asking(&f, "- Something else?\n");
    let last = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    let hash = last.summary.hash.as_deref().unwrap();
    let gone = &now.questions[0].id;
    resolve(&f.board, f.root(), gone, hash, "Yes")
        .expect_err("an answer to what the file no longer asks");

    // And a refusal files nothing, an answer the file holds included.
    let path = f.root().join(".tervin/specs/asking.md");
    let text = std::fs::read_to_string(&path).unwrap();
    let text = text + "- Unread?\n  resolution: 30 days\n";
    std::fs::write(&path, &text).unwrap();
    let rows = f.board.questions(&id).unwrap();
    let hash = block_engine::run::spec_hash(&text);
    resolve(&f.board, f.root(), "specq_none", &hash, "Yes").expect_err("a question nobody asked");
    assert_eq!(f.board.questions(&id).unwrap(), rows);
}

#[test]
fn a_resolution_is_the_boards_and_never_rewrites_the_file() {
    let f = Fixture::new();
    let path = f.write("untouched.md", FULL);
    let listed = work::list_specs(&f.board, f.root()).expect("a listing");
    let id = listed[0].id.clone();
    let before = std::fs::read_to_string(&path).expect("read the file");

    let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    resolve(
        &f.board,
        f.root(),
        &detail.questions[0].id,
        detail.summary.hash.as_deref().unwrap(),
        "Answered in the database.",
    )
    .expect("the resolution");

    assert_eq!(
        std::fs::read_to_string(&path).expect("read the file back"),
        before,
        "section 8.2 says the file is written only by an explicit Save"
    );
}

#[test]
fn validation_names_what_the_file_is_missing_and_says_nothing_about_what_is_there() {
    let f = Fixture::new();
    f.write("thin.md", "## Requirements\n\nSomething.\n");
    let listed = work::list_specs(&f.board, f.root()).expect("a listing");
    let findings = work::validate_spec(&f.board, f.root(), &listed[0].id).expect("the findings");

    let said: Vec<&str> = findings.iter().map(|f| f.message.as_str()).collect();
    assert!(
        said.iter().any(|m| m.contains("no acceptance criteria")),
        "a Spec with no criteria was reported as complete: {said:?}"
    );
    assert!(
        said.iter().any(|m| m.contains("frontmatter names no id")),
        "a Spec with no id in its frontmatter was not reported: {said:?}"
    );
    assert!(
        !said.iter().any(|m| m.contains("requirements")),
        "validation reported a section that is present: {said:?}"
    );

    // And the complete file has nothing said about it, which is the other half of the
    // claim: a validator that always finds something is a validator nobody reads.
    f.write("complete.md", FULL);
    let all = work::list_specs(&f.board, f.root()).expect("a listing");
    let complete = all
        .iter()
        .find(|s| s.slug == "complete")
        .expect("the complete spec");
    let clean = work::validate_spec(&f.board, f.root(), &complete.id).expect("the findings");
    let blocking: Vec<&str> = clean
        .iter()
        .filter(|f| f.blocks_approval)
        .map(|f| f.message.as_str())
        .collect();
    assert_eq!(
        blocking,
        vec!["One open question has no resolution: Should Runs share the Ledger's own command?"],
        "the only thing standing between this Spec and approval is its open question"
    );
}

#[test]
fn a_spec_file_too_large_to_read_is_named_rather_than_left_out_of_the_list() {
    let f = Fixture::new();
    f.write("small.md", FULL);
    // One byte over the cap the rest of `.tervin/` uses, so the entry is seen and the
    // bytes are not. A file left out of the listing would look like a file that is not
    // there, which is the one answer this must not give.
    let huge = "x".repeat((block_engine::workspace_dir::MAX_MEMBER_BYTES + 1) as usize);
    f.write("huge.md", &huge);

    let listed = work::list_specs(&f.board, f.root()).expect("a listing");
    let names: Vec<&str> = listed.iter().map(|s| s.slug.as_str()).collect();
    assert!(
        names.contains(&"huge"),
        "the large file vanished: {names:?}"
    );
    let huge_row = listed
        .iter()
        .find(|s| s.slug == "huge")
        .expect("the large file");
    let problem = huge_row.problem.as_deref().expect("a stated problem");
    assert!(
        problem.contains("too large"),
        "the large file was listed with no reason it could not be read: {problem}"
    );
    assert_eq!(huge_row.unparsed_lines, 0);
}

#[test]
fn a_symlink_in_the_specs_directory_is_not_followed_out_of_the_project() {
    let f = Fixture::new();
    let outside = tempfile::tempdir().expect("somewhere else");
    let secret = outside.path().join("secret.md");
    std::fs::write(&secret, "## Requirements\n\nNot yours.\n").expect("write it");
    #[cfg(unix)]
    std::os::unix::fs::symlink(&secret, f.root().join(".tervin/specs/linked.md"))
        .expect("the symlink");
    f.write("real.md", FULL);

    let listed = work::list_specs(&f.board, f.root()).expect("a listing");
    let names: Vec<&str> = listed.iter().map(|s| s.slug.as_str()).collect();
    assert_eq!(
        names,
        vec!["real"],
        "a cloned repository can link to anywhere on the disk, and the link was followed"
    );
}

#[test]
fn a_project_with_no_specs_directory_lists_nothing_rather_than_failing() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let board = Board::open(&dir.path().join("board.sqlite3")).expect("a board");
    let listed = work::list_specs(&board, dir.path()).expect("a listing");
    assert!(listed.is_empty());
}

#[test]
fn a_spec_whose_file_has_gone_is_read_with_the_reason_rather_than_as_an_empty_spec() {
    let f = Fixture::new();
    let path = f.write("vanishing.md", FULL);
    let listed = work::list_specs(&f.board, f.root()).expect("a listing");
    let id = listed[0].id.clone();
    std::fs::remove_file(&path).expect("delete it");

    let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    assert!(
        detail.read_problem.is_some(),
        "a Spec whose file is gone came back as a Spec with nothing in it"
    );
    assert_eq!(detail.text, "");
}
