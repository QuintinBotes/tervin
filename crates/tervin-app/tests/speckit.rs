//! Spec-kit's features as the Specs view lists them (spec 001).

use std::path::Path;
use tervin_app::{speckit, work};
use tervin_work::{MoveActor, SpecId, Store, TaskStatus};

/// A project with one filled-in feature that has a plan, and one that is a template.
fn project() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    write(
        dir.path(),
        "specs/002-payments/spec.md",
        "# Feature Specification: Payments\n\n**Status**: Draft\n\n## Requirements\n\n\
         - **FR-001**: It MUST retry. [NEEDS CLARIFICATION: how often?]\n\n\
         ## Success Criteria\n\n- **SC-001**: No charge is made twice.\n\
         - **SC-002**: A refusal is drawn.\n",
    );
    write(dir.path(), "specs/002-payments/plan.md", "# Plan\n");
    write(
        dir.path(),
        "specs/001-empty/spec.md",
        include_str!("../../block-engine/tests/fixtures/speckit/001-unfilled/spec.md"),
    );
    write(dir.path(), "specs/notes/spec.md", "# Not a feature\n");
    std::fs::create_dir_all(dir.path().join("specs/003-no-spec")).unwrap();
    dir
}

fn write(root: &Path, name: &str, text: &str) {
    let path = root.join(name);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, text).unwrap();
}

#[test]
fn every_feature_with_a_spec_is_listed_with_what_its_directory_holds() {
    let dir = project();
    let listed = speckit::list(dir.path(), &Default::default());
    let slugs: Vec<_> = listed.iter().map(|spec| spec.slug.as_str()).collect();
    assert_eq!(slugs, ["001-empty", "002-payments"]);

    let payments = &listed[1];
    assert_eq!(payments.id.as_str(), "speckit:002-payments");
    assert_eq!(payments.title, "Payments");
    assert_eq!(payments.open_questions, 1);
    assert_eq!((payments.criteria_met, payments.criteria_total), (0, 2));
    let facts = payments.speckit.as_ref().unwrap();
    assert_eq!(facts.status.as_deref(), Some("Draft"));
    assert_eq!(
        (facts.plan, facts.tasks, facts.checklists),
        (true, false, false)
    );
}

#[test]
fn a_feature_reads_its_criteria_and_questions_and_says_when_it_is_a_template() {
    let dir = project();
    let read = speckit::read(
        &Store::open_in_memory().unwrap(),
        dir.path(),
        "002-payments",
        &Default::default(),
    )
    .unwrap();
    assert_eq!(read.criteria[0].text, "SC-001: No charge is made twice.");
    assert_eq!(read.questions[0].text, "how often?");
    // FR-001 has no SC naming it, which is a traceability finding and nothing else.
    assert!(read.findings.iter().all(|f| f.kind == "traceability"));

    let template = speckit::read(
        &Store::open_in_memory().unwrap(),
        dir.path(),
        "001-empty",
        &Default::default(),
    )
    .unwrap();
    assert!(template.findings[0]
        .message
        .starts_with("Template not filled in"));
}

#[test]
fn fr_and_sc_lines_fill_requirements_and_criteria_and_draw_every_fr_without_a_link_as_open() {
    // Spec 023 T014: an SC line is for an FR only where it names one, and nothing here does.
    let dir = project();
    write(
        dir.path(),
        "specs/005-linked/spec.md",
        "# Feature Specification: Linked\n\n## Requirements\n\n\
         - **FR-001**: It MUST retry.\n- **FR-002**: It MUST stop.\n\n\
         ## Success Criteria\n\n- **SC-001**: Retries are counted (FR-001, NFR-002).\n",
    );
    let read = speckit::read(
        &Store::open_in_memory().unwrap(),
        dir.path(),
        "005-linked",
        &Default::default(),
    )
    .unwrap();
    assert_eq!(
        read.requirement_rows
            .iter()
            .map(|r| r.id.as_deref())
            .collect::<Vec<_>>(),
        [Some("FR-001"), Some("FR-002")]
    );
    assert_eq!(read.criteria[0].id.as_deref(), Some("SC-001"));
    assert_eq!(read.criteria[0].req_refs, ["FR-001"]);
    assert_eq!(read.trace.len(), 2);
    assert_eq!(read.trace[0].criterion_ids, ["SC-001"]);
    assert_eq!(read.trace[0].sub, "no Task names SC-001");
    assert_eq!(read.trace[1].sub, "no criterion names FR-002");
    assert!(read.trace.iter().all(|row| row.tag == "Open"));
    // The panel and validation read one answer (FR-005).
    assert!(read
        .findings
        .iter()
        .any(|f| f.kind == "traceability" && f.message == "FR-002 has no criterion naming it"));
}

#[test]
fn a_link_anywhere_on_the_way_is_not_followed() {
    let dir = project();
    let outside = tempfile::tempdir().unwrap();
    write(outside.path(), "spec.md", "# Secret\n");
    std::os::unix::fs::symlink(outside.path(), dir.path().join("specs/004-linked")).unwrap();
    std::fs::create_dir(dir.path().join("specs/005-inner")).unwrap();
    std::os::unix::fs::symlink(
        outside.path().join("spec.md"),
        dir.path().join("specs/005-inner/spec.md"),
    )
    .unwrap();
    std::os::unix::fs::symlink(
        outside.path().join("spec.md"),
        dir.path().join("specs/002-payments/tasks.md"),
    )
    .unwrap();

    let listed = speckit::list(dir.path(), &Default::default());
    assert_eq!(listed.len(), 2, "{listed:?}");
    assert!(
        !listed[1].speckit.as_ref().unwrap().tasks,
        "a linked tasks.md was counted"
    );
    assert!(speckit::read(
        &Store::open_in_memory().unwrap(),
        dir.path(),
        "004-linked",
        &Default::default()
    )
    .is_err());

    let linked = tempfile::tempdir().unwrap();
    std::os::unix::fs::symlink(dir.path().join("specs"), linked.path().join("specs")).unwrap();
    assert!(speckit::list(linked.path(), &Default::default()).is_empty());
}

#[test]
fn an_id_names_a_feature_only_where_it_is_a_features_name() {
    assert_eq!(
        speckit::feature_of("speckit:002-payments").as_deref(),
        Some("002-payments")
    );
    for id in [
        "speckit:../../etc",
        "speckit:002-a/../b",
        "speckit:",
        "spec_1",
    ] {
        assert_eq!(speckit::feature_of(id), None, "{id}");
    }
}

#[test]
fn nothing_that_writes_a_spec_takes_a_spec_kit_feature() {
    let dir = project();
    let board = Store::open_in_memory().unwrap();
    let id = SpecId::from_external("speckit:002-payments");
    let refusals = [
        work::save_spec_text(&board, dir.path(), &id, "x").map(drop),
        work::approve_spec(&board, dir.path(), &id, "x".into()).map(drop),
    ];
    for refused in refusals {
        assert_eq!(refused.unwrap_err().code, "speckit_spec");
    }
}

const TASKS: &str = "# Tasks: Payments\n\n## Phase 1: Setup\n\n- [x] T001 Make the crate\n\
- [ ] T002 Write the schema\n- [ ] T003 [P] Draw the icon\n- [ ] T04 not a task\n\n\
## Phase 2: User Story 1\n\n- [ ] T005 [US1] Retry the charge\n";

fn imported() -> (tempfile::TempDir, Store, speckit::Imported) {
    let dir = project();
    write(dir.path(), "specs/002-payments/tasks.md", TASKS);
    let board = Store::open_in_memory().unwrap();
    let did = speckit::import(&board, dir.path(), &key(dir.path()), "002-payments").unwrap();
    (dir, board, did)
}

fn key(root: &Path) -> String {
    root.canonicalize().unwrap().display().to_string()
}

#[test]
fn an_import_files_a_task_for_each_line_that_is_not_done_and_says_what_it_left() {
    let (dir, board, did) = imported();
    assert_eq!((did.created, did.done_in_file, did.not_imported), (3, 1, 1));
    assert!(!did.replayed);

    let cards = work::list_tasks(&board, &key(dir.path()), &work::TaskQuery::default()).unwrap();
    let titles: Vec<_> = cards.iter().map(|card| card.task.title.as_str()).collect();
    assert_eq!(
        titles,
        [
            "[002] T002 Write the schema",
            "[002] T003 Draw the icon",
            "[002] T005 [US1] Retry the charge",
        ]
    );
    // The finished T001 and the parallel T003 hold nothing up.
    assert_eq!(cards[0].waits_on, None);
    assert_eq!(cards[2].waits_on.as_deref(), Some("T005 waits on T002."));

    let again = speckit::import(&board, dir.path(), &key(dir.path()), "002-payments").unwrap();
    assert_eq!((again.created, again.already, again.replayed), (0, 3, true));
}

#[test]
fn an_import_for_another_project_or_of_a_linked_file_files_nothing() {
    let dir = project();
    write(dir.path(), "specs/002-payments/tasks.md", TASKS);
    let board = Store::open_in_memory().unwrap();
    let moved = speckit::import(&board, dir.path(), "/elsewhere", "002-payments").unwrap_err();
    assert_eq!(moved.code, "project_moved");

    let file = dir.path().join("specs/002-payments/tasks.md");
    std::fs::rename(&file, dir.path().join("tasks.md")).unwrap();
    std::os::unix::fs::symlink(dir.path().join("tasks.md"), &file).unwrap();
    let linked = speckit::import(&board, dir.path(), &key(dir.path()), "002-payments").unwrap_err();
    assert_eq!(linked.code, "no_tasks");
    assert!(
        work::list_tasks(&board, &key(dir.path()), &work::TaskQuery::default())
            .unwrap()
            .is_empty()
    );
}

#[test]
fn where_the_file_and_the_board_differ_both_are_said_and_neither_is_changed() {
    let (dir, board, _) = imported();
    let cards = work::list_tasks(&board, &key(dir.path()), &work::TaskQuery::default()).unwrap();
    for to in [TaskStatus::InProgress, TaskStatus::Done] {
        board
            .move_task(
                &cards[0].task.id,
                to,
                &MoveActor::Person,
                None,
                tervin_core::now(),
            )
            .unwrap();
    }
    let edited = TASKS
        .replace("T003 [P] Draw the icon", "T003 [P] Draw two icons")
        .replace("- [ ] T005 [US1] Retry the charge\n", "");
    write(dir.path(), "specs/002-payments/tasks.md", &edited);

    let read = speckit::read(&board, dir.path(), "002-payments", &Default::default()).unwrap();
    let file = read.tasks_md.unwrap();
    assert_eq!((file.lines, file.unreadable, file.imported), (3, 1, 2));
    let key = |n: usize| cards[n].task.key.clone();
    assert_eq!(
        file.differences,
        [
            format!("T002 ({}): tasks.md says [ ], board says done.", key(0)),
            format!(
                "T003 ({}): its line changed since it was imported. It was: \
                 - [ ] T003 [P] Draw the icon",
                key(1)
            ),
            format!("T005 ({}) is no longer in tasks.md.", key(2)),
        ]
    );
    assert_eq!(
        std::fs::read_to_string(dir.path().join("specs/002-payments/tasks.md")).unwrap(),
        edited
    );
}

#[test]
fn a_save_ticks_the_lines_whose_tasks_are_done_and_leaves_every_other_byte() {
    let (dir, board, _) = imported();
    let path = dir.path().join("specs/002-payments/tasks.md");
    // Windows line ends and no last newline are somebody's bytes too, and a line rewritten
    // under its T-id is not the work that was done.
    let edited = TASKS
        .replace("T003 [P] Draw the icon", "T003 [P] Review the invoices")
        .replace("# Tasks: Payments\n", "# Tasks: Payments\r\n")
        + "the end";
    std::fs::write(&path, &edited).unwrap();
    let saved = || speckit::save_ticks(&board, dir.path(), &key(dir.path()), "002-payments");
    assert_eq!(saved().unwrap(), 0);
    assert_eq!(std::fs::read_to_string(&path).unwrap(), edited);

    for card in work::list_tasks(&board, &key(dir.path()), &work::TaskQuery::default()).unwrap() {
        if card.waits_on.is_none() {
            for to in [TaskStatus::InProgress, TaskStatus::Done] {
                board
                    .move_task(
                        &card.task.id,
                        to,
                        &MoveActor::Person,
                        None,
                        tervin_core::now(),
                    )
                    .unwrap();
            }
        }
    }
    let read = speckit::read(&board, dir.path(), "002-payments", &Default::default()).unwrap();
    assert_eq!(read.tasks_md.unwrap().to_tick, 1);
    assert_eq!(saved().unwrap(), 1);
    assert_eq!(
        std::fs::read_to_string(&path).unwrap(),
        edited.replace("- [ ] T002", "- [x] T002")
    );
    let moved = speckit::save_ticks(&board, dir.path(), "/elsewhere", "002-payments");
    assert_eq!(moved.unwrap_err().code, "project_moved");
}

#[test]
fn a_feature_is_imported_under_the_name_its_directory_has() {
    let dir = project();
    write(dir.path(), "specs/003-Upper/spec.md", "# Upper\n");
    write(dir.path(), "specs/003-Upper/tasks.md", TASKS);
    let board = Store::open_in_memory().unwrap();
    let refused = speckit::import(&board, dir.path(), &key(dir.path()), "003-upper").unwrap_err();
    assert_eq!(refused.code, "no_such_spec");
    speckit::import(&board, dir.path(), &key(dir.path()), "003-Upper").unwrap();
}

#[test]
fn an_import_links_each_new_task_to_the_criteria_its_line_names_and_they_can_be_ticked() {
    let dir = project();
    write(
        dir.path(),
        "specs/002-payments/tasks.md",
        "## Phase 1: Setup\n\n- [ ] T001 Charge once (SC-001, SC-009, NSC-002)\n- [ ] T002 Rename SC-002draft\n",
    );
    let board = Store::open_in_memory().unwrap();
    let project = key(dir.path());
    // Filed now, the lines would never be given the criteria nobody could read.
    let spec = dir.path().join("specs/002-payments/spec.md");
    let whole = std::fs::read_to_string(&spec).unwrap();
    std::fs::write(&spec, format!("{whole}{}", "x".repeat(300 * 1024))).unwrap();
    let unread = speckit::import(&board, dir.path(), &project, "002-payments").unwrap_err();
    assert_eq!(unread.code, "spec_unreadable");
    assert!(board.speckit_tasks(&project).unwrap().is_empty());
    std::fs::write(&spec, whole).unwrap();
    speckit::import(&board, dir.path(), &project, "002-payments").unwrap();
    let held = board.speckit_tasks(&project).unwrap();
    let of = |t_id: &str| {
        let task = held.iter().find(|task| task.t_id == t_id).unwrap();
        (task.task_id.clone(), task.key.clone())
    };
    let ((first, named), (second, _)) = (of("T001"), of("T002"));
    let criteria = board.criteria(&first).unwrap();
    // SC-009 is nothing the spec writes, and NSC-002 names another thing.
    assert_eq!(criteria.len(), 1);
    assert_eq!(criteria[0].spec_criterion.as_deref(), Some("SC-001"));
    assert_eq!(criteria[0].text, "SC-001: No charge is made twice.");
    assert!(criteria[0].met_at.is_none() && board.criteria(&second).unwrap().is_empty());

    // Ticking it sends the whole list back, links and all.
    let draft = |spec_criterion: &str| work::CriterionDraft {
        id: Some(criteria[0].id.clone()),
        text: criteria[0].text.clone(),
        test_name: None,
        met: true,
        spec_criterion: Some(spec_criterion.into()),
    };
    work::set_task_criteria(&board, &project, &first, &[draft("SC-001")]).unwrap();
    let ticked = board.criteria(&first).unwrap();
    assert!(ticked[0].met_at.is_some());
    assert_eq!(ticked[0].spec_criterion.as_deref(), Some("SC-001"));
    let refused = work::set_task_criteria(&board, &project, &first, &[draft("SC-009")]);
    assert_eq!(refused.unwrap_err().message, "This Spec writes no SC-009");

    let read = speckit::read(&board, dir.path(), "002-payments", &Default::default()).unwrap();
    assert!(!read.findings.iter().any(|f| f.message.contains(&named)));
}
