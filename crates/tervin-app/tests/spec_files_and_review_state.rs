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
        .set_spec_status(&id, SpecStatus::Approved, chrono::Utc::now())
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
fn a_slug_that_would_leave_the_specs_directory_is_refused_and_writes_nothing() {
    let f = Fixture::new();
    // Written through the store directly, because no listing would ever produce this
    // slug: the point is that the write route checks the name it is handed rather than
    // trusting where it came from.
    let id = SpecId::from("spec_escape");
    let now = chrono::Utc::now();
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

/// What each bullet draws: its text and its answer.
fn drawn(detail: &work::SpecDetail) -> Vec<(&str, Option<&str>)> {
    detail
        .questions
        .iter()
        .map(|q| (q.text.as_str(), q.resolution.as_deref()))
        .collect()
}

/// What an earlier build left for one of two bullets with the same text.
fn stored(f: &Fixture, spec: &SpecId, id: &str, text: &str, answer: Option<&str>) {
    let made = tervin_core::now();
    f.board
        .save_question(&tervin_work::SpecQuestion {
            id: id.to_string(),
            spec_id: spec.clone(),
            text: text.to_string(),
            resolution: None,
            created_at: made,
            resolved_at: None,
        })
        .expect("the row");
    if let Some(answer) = answer {
        f.board
            .resolve_question(id, answer, made + chrono::Duration::seconds(1))
            .expect("the answer");
    }
}

#[test]
fn one_question_twice_blocks_approval_until_one_is_reworded_and_keeps_its_answer() {
    // #250: each bullet was minted a row, and every later read joined both to the first, so
    // an answer given to the second from the first read was never drawn again.
    let f = Fixture::new();
    let id = asking(&f, "- Which option?\n- Which option?\n- Another?\n");
    let first = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    for question in [&first.questions[1], &first.questions[2]] {
        work::resolve_spec_question(&f.board, f.root(), &id, &question.id, "The first.")
            .expect("the resolution");
    }

    let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    assert_eq!(
        drawn(&detail),
        [
            ("Which option?", Some("The first.")),
            ("Which option?", Some("The first.")),
            ("Another?", Some("The first.")),
        ]
    );
    let hash = detail.summary.hash.clone().expect("a digest");
    let result = work::approve_spec(&f.board, f.root(), &id, hash).expect("an answer");
    assert!(!result.approved, "a doubled question was approved");
    assert_eq!(
        result.refused_because.as_deref(),
        Some(
            "The question “Which option?” is in the file more than once, so an answer to one \
             cannot be told from an answer to the other. Reword one in the file."
        )
    );

    asking(&f, "- Which colour?\n- Which option?\n- Another?\n");
    let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    assert_eq!(
        drawn(&detail),
        [
            ("Which colour?", None),
            ("Which option?", Some("The first.")),
            ("Another?", Some("The first.")),
        ]
    );
    work::resolve_spec_question(&f.board, f.root(), &id, &detail.questions[0].id, "Magenta.")
        .expect("the resolution");
    let hash = detail.summary.hash.clone().expect("a digest");
    let result = work::approve_spec(&f.board, f.root(), &id, hash).expect("an answer");
    assert!(result.approved, "{:?}", result.refused_because);
}

#[test]
fn one_bullet_s_resolution_line_is_never_drawn_on_the_other_bullet_of_its_text() {
    let f = Fixture::new();
    let twice = "- Which option?\n  resolution: The first.\n- Which option?\n";
    let id = asking(&f, twice);
    let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    let each = [
        ("Which option?", Some("The first.")),
        ("Which option?", None),
    ];
    assert_eq!(drawn(&detail), each);
    // Reworded, the bullet left has no answer, because nobody gave it one.
    asking(
        &f,
        "- Which colour?\n  resolution: The first.\n- Which option?\n",
    );
    let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    assert_eq!(
        drawn(&detail),
        [
            ("Which colour?", Some("The first.")),
            ("Which option?", None),
        ]
    );
}

#[test]
fn a_spec_stored_with_two_rows_for_one_text_opens_and_rewording_keeps_every_answer() {
    // #250: what an earlier build's board holds. The answer is on the second row, which no
    // read drew.
    for (a, b) in [(None, Some("B")), (Some("A"), None), (Some("A"), Some("B"))] {
        let f = Fixture::new();
        let id = asking(&f, "");
        stored(&f, &id, "specq_a", "Which option?", a);
        stored(&f, &id, "specq_b", "Which option?", b);

        asking(&f, "- Which option?\n- Which option?\n");
        let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
        let mut answers: Vec<_> = detail.questions.iter().map(|q| &q.resolution).collect();
        answers.sort();
        assert_eq!(
            answers
                .iter()
                .filter_map(|a| a.as_deref())
                .collect::<Vec<_>>(),
            a.into_iter().chain(b).collect::<Vec<_>>(),
            "both answers are on the screen while the text is doubled"
        );
        assert!(detail.findings.iter().any(|f| f.blocks_approval));

        asking(&f, "- Which option?\n- Which colour?\n");
        let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
        assert_eq!(
            drawn(&detail),
            [("Which option?", a.or(b)), ("Which colour?", None)]
        );
        let kept: Vec<_> = f.board.questions(&id).expect("the rows");
        for (row, answer) in [("specq_a", a), ("specq_b", b)] {
            let row = kept.iter().find(|q| q.id == row).expect("the row stays");
            assert_eq!(row.resolution.as_deref(), answer);
        }
    }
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

    let now = chrono::Utc::now();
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

    let after = work::resolve_spec_question(
        &f.board,
        f.root(),
        &id,
        &question,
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
fn a_resolution_is_the_boards_and_never_rewrites_the_file() {
    let f = Fixture::new();
    let path = f.write("untouched.md", FULL);
    let listed = work::list_specs(&f.board, f.root()).expect("a listing");
    let id = listed[0].id.clone();
    let before = std::fs::read_to_string(&path).expect("read the file");

    let detail = work::read_spec(&f.board, f.root(), &id).expect("the detail");
    work::resolve_spec_question(
        &f.board,
        f.root(),
        &id,
        &detail.questions[0].id,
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
