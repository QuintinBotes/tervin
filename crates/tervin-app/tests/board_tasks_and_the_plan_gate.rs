//! A Task is a card on one project's board, and the plan gate is what files a list of
//! them.
//!
//! These are claims about the seven `task_*` commands and `plan_gate_approve`, driven
//! through the extracted bodies rather than the `#[tauri::command]` wrappers, for the
//! reason `spec_files_and_review_state.rs` gives: a command takes a `State`, a `State`
//! exists only inside a webview call, and a rule only a command can reach is a rule no
//! test can drive.
//!
//! A real SQLite board in a real temporary directory throughout, and two project
//! directories wherever the claim is about scope, because `paths::board_db()` is one file
//! for the whole machine and a scope tested against one project is not tested at all.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use tervin_app::work::{self, CriterionDraft, ProposedTask, TaskDraft, TaskPatch, TaskQuery};
use tervin_core::ThreadId;
use tervin_work::{
    DeadlineKind, ExecutionMode, GateKind, GateRequest, Isolation, MoveActor, Role, RoleGlyph,
    RoleId, Spec, SpecId, SpecStatus, Store as Board, TaskStatus, ToolKind,
};

/// One board, and as many project directories as a claim needs.
///
/// The board is a file rather than `open_in_memory`, for the reason the store's own tests
/// give: the migration is half of what every open exercises, and a database created empty
/// each time is never the file that already existed.
struct Fixture {
    dir: tempfile::TempDir,
    board: Board,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("a temporary directory");
        let board = Board::open(&dir.path().join("board.sqlite3")).expect("a board");
        Self { dir, board }
    }

    /// A project directory with the given name, and the key `work.rs` scopes it by.
    fn project(&self, name: &str) -> (PathBuf, String) {
        let root = self.dir.path().join(name);
        std::fs::create_dir_all(&root).expect("the project directory");
        let key = std::fs::canonicalize(&root)
            .unwrap_or_else(|_| root.clone())
            .display()
            .to_string();
        (root, key)
    }

    /// A Spec row for a project, in the status given.
    fn spec(&self, project: &str, slug: &str, status: SpecStatus) -> SpecId {
        let now = tervin_core::now();
        let spec = Spec {
            id: SpecId::new(),
            project_root: project.to_string(),
            slug: slug.to_string(),
            declared_id: None,
            title: slug.to_string(),
            status,
            repos: Vec::new(),
            execution_mode: ExecutionMode::SupervisedMultiAgent,
            skill_profile: None,
            spec_hash: None,
            created_at: now,
            updated_at: now,
            approved_at: None,
        };
        self.board.save_spec(&spec).expect("a spec row");
        spec.id
    }

    /// A Role row at `project_root`. The empty root is a Role written before Roles were
    /// per project, which every project is offered.
    fn role(&self, project_root: &str, name: &str) -> RoleId {
        let now = tervin_core::now();
        let role = Role {
            id: RoleId::new(),
            project_root: project_root.to_string(),
            name: name.to_string(),
            colour: "#3CC9A7".to_string(),
            glyph: Some(RoleGlyph::Reviewer),
            default_mode: ExecutionMode::SingleAgent,
            instructions: String::new(),
            handoff_rules: Vec::new(),
            subagent_policy: String::new(),
            tools: ToolKind::ALL.into_iter().collect(),
            permission: tervin_core::PermissionLevel::AsRules,
            skills: Vec::new(),
            created_at: now,
            updated_at: now,
        };
        self.board.save_role(&role).expect("a role row");
        role.id
    }
}

/// A proposed row, with the Role somebody chose on it in the Specs view.
fn row(title: &str, role: Option<&RoleId>) -> ProposedTask {
    ProposedTask {
        criteria: Vec::new(),
        title: title.to_string(),
        body: String::new(),
        role_id: role.map(|id| id.as_str().to_string()),
    }
}

/// The plainest draft there is: a title and nothing else.
fn draft(title: &str) -> TaskDraft {
    TaskDraft {
        spec_id: None,
        title: title.to_string(),
        body: String::new(),
        role_id: None,
        execution_mode: None,
        isolation: None,
    }
}

/// A draft filed under a Spec.
fn draft_under(title: &str, spec: &SpecId) -> TaskDraft {
    TaskDraft {
        spec_id: Some(spec.as_str().to_string()),
        ..draft(title)
    }
}

/// Nothing is running. Every claim but the delete refusal uses this.
fn nothing_running() -> HashSet<ThreadId> {
    HashSet::new()
}

/// A criterion as the New task sheet sends one.
fn criterion(text: &str) -> CriterionDraft {
    CriterionDraft {
        spec_criterion: None,
        id: None,
        text: text.to_string(),
        test_name: None,
        met: true,
    }
}

#[test]
fn a_task_is_filed_with_its_criteria_and_none_of_them_is_met() {
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let filed = work::file_task(
        &f.board,
        &project,
        &draft("A"),
        &[criterion(" first "), criterion("second")],
    )
    .expect("filed");

    let read = work::list_tasks(&f.board, &project, &TaskQuery::default()).expect("listed");
    assert_eq!(read[0].criteria, filed.criteria);
    let said: Vec<_> = read[0]
        .criteria
        .iter()
        .map(|c| (c.text.as_str(), c.met_at))
        .collect();
    assert_eq!(said, [("first", None), ("second", None)]);
}

#[test]
fn a_blank_criterion_files_no_task() {
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let refused = work::file_task(
        &f.board,
        &project,
        &draft("A"),
        &[criterion("ok"), criterion(" ")],
    );
    assert_eq!(refused.unwrap_err().code, "empty_criterion");
    assert!(work::list_tasks(&f.board, &project, &TaskQuery::default())
        .unwrap()
        .is_empty());
}

#[test]
fn a_project_other_than_the_one_the_form_was_drawn_for_is_refused() {
    let f = Fixture::new();
    let (mine, mine_key) = f.project("mine");
    let (theirs, theirs_key) = f.project("theirs");
    assert_eq!(work::expected_project(&mine, &mine_key).unwrap(), mine_key);
    let refused = work::expected_project(&theirs, &mine_key).unwrap_err();
    assert_eq!(refused.code, "project_moved");

    // A root that is a link keeps its spelling while what it names changes.
    let link = mine.parent().unwrap().join("link");
    std::os::unix::fs::symlink(&mine, &link).unwrap();
    assert!(work::expected_project(&link, &mine_key).is_ok());
    std::fs::remove_file(&link).unwrap();
    std::os::unix::fs::symlink(&theirs, &link).unwrap();
    assert_eq!(
        work::expected_project(&link, &mine_key).unwrap_err().code,
        "project_moved"
    );
    assert!(work::expected_project(&link, &theirs_key).is_ok());
}

#[test]
fn a_card_is_filed_on_the_open_project_and_never_appears_on_another_projects_board() {
    // Ruling R16 reaching the Task. One database for the whole machine, so a listing that
    // is not scoped draws every project's cards onto whichever board happens to be open.
    let f = Fixture::new();
    let (_, mine) = f.project("tervin");
    let (_, theirs) = f.project("forge");

    work::create_task(&f.board, &mine, &draft("Mirror the transition table")).expect("filed");
    work::create_task(&f.board, &theirs, &draft("Wrap the adapter's argv")).expect("filed");

    let here = work::list_tasks(&f.board, &mine, &TaskQuery::default()).expect("a listing");
    assert_eq!(
        here.iter()
            .map(|card| card.task.title.as_str())
            .collect::<Vec<_>>(),
        ["Mirror the transition table"],
        "this project's board drew another project's card"
    );
    assert_eq!(here[0].task.project_root, mine);
}

#[test]
fn a_task_named_by_another_project_cannot_be_read_moved_or_deleted_from_here() {
    // The other half of the scope, and the half an id in a stale webview reaches: a
    // listing that is scoped buys nothing if every command that takes an id is not.
    let f = Fixture::new();
    let (_, mine) = f.project("tervin");
    let (_, theirs) = f.project("forge");

    let elsewhere = work::create_task(&f.board, &theirs, &draft("Wrap the adapter's argv"))
        .expect("filed")
        .task
        .id;

    let read = work::task_row(&f.board, &mine, &elsewhere);
    assert!(read.is_err(), "another project's Task was read from here");
    assert!(
        work::move_task(&f.board, &mine, &elsewhere, TaskStatus::InProgress, None).is_err(),
        "another project's Task was moved from here"
    );
    assert!(
        work::update_task(
            &f.board,
            &mine,
            &elsewhere,
            &TaskPatch {
                title: Some("Renamed by the wrong board".to_string()),
                ..TaskPatch::default()
            }
        )
        .is_err(),
        "another project's Task was edited from here"
    );
    assert!(
        work::archive_task(&f.board, &mine, &elsewhere).is_err(),
        "another project's Task was archived from here"
    );
    assert!(
        work::delete_task(
            &f.board,
            &mine,
            &elsewhere,
            &nothing_running(),
            Path::new("/nonexistent-records")
        )
        .is_err(),
        "another project's Task was deleted from here"
    );

    // And it is untouched, which is the claim the five refusals are for.
    let survivor = f
        .board
        .task(&elsewhere)
        .expect("a read")
        .expect("the Task is still there");
    assert_eq!(survivor.title, "Wrap the adapter's argv");
    assert_eq!(survivor.status, TaskStatus::ReadyForAgent);
    assert_eq!(survivor.archived_at, None);
}

#[test]
fn the_status_a_new_card_lands_in_is_decided_by_its_spec_and_never_by_the_caller() {
    // Ruling R5 with decision 25. The three arms are three different facts about review:
    // nobody has approved this, somebody has, and nobody was ever asked.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let unapproved = f.spec(&project, "work-model", SpecStatus::Clarifying);
    let approved = f.spec(&project, "the-board", SpecStatus::Approved);

    let under_unapproved = work::create_task(&f.board, &project, &draft_under("A", &unapproved))
        .expect("filed")
        .task;
    let under_approved = work::create_task(&f.board, &project, &draft_under("B", &approved))
        .expect("filed")
        .task;
    let under_none = work::create_task(&f.board, &project, &draft("C"))
        .expect("filed")
        .task;

    assert_eq!(under_unapproved.status, TaskStatus::Backlog);
    assert_eq!(under_approved.status, TaskStatus::ReadyForAgent);
    assert_eq!(
        under_none.status,
        TaskStatus::ReadyForAgent,
        "a Task nobody is reviewing is not a Task waiting on a review"
    );

    // A Spec past approval is still approved. Neither state is reachable without one, and
    // a card filed beside Tasks that are already running must not wait for an approval
    // that has happened.
    for status in [SpecStatus::Executing, SpecStatus::Done] {
        let later = f.spec(&project, &format!("later-{status:?}"), status);
        let card = work::create_task(&f.board, &project, &draft_under("D", &later))
            .expect("filed")
            .task;
        assert_eq!(card.status, TaskStatus::ReadyForAgent, "under {status:?}");
    }
}

#[test]
fn a_spec_in_another_project_is_never_a_parent_for_a_card_on_this_board() {
    // The two roots would otherwise disagree about which board the card is on, and
    // approving that Spec would promote a card its own project cannot see.
    let f = Fixture::new();
    let (_, mine) = f.project("tervin");
    let (_, theirs) = f.project("forge");
    let elsewhere = f.spec(&theirs, "isolation", SpecStatus::Approved);

    let refused = work::create_task(&f.board, &mine, &draft_under("A", &elsewhere));
    assert!(refused.is_err(), "a Spec from another project was adopted");
    assert!(
        work::list_tasks(&f.board, &mine, &TaskQuery::default())
            .expect("a listing")
            .is_empty(),
        "the refused draft was filed anyway"
    );
}

#[test]
fn keys_are_minted_per_project_so_two_checkouts_of_one_name_both_start_at_one() {
    // The accepted default is `<PREFIX>-<n>` with the prefix per project, from the first
    // four letters of the repository name. Two checkouts called `tervin` therefore both
    // want TERV-1, and under one machine-wide key the second could not file a card at all.
    let f = Fixture::new();
    let (_, one) = f.project("tervin");
    let two_root = f.dir.path().join("elsewhere/tervin");
    std::fs::create_dir_all(&two_root).expect("the second checkout");
    let two = std::fs::canonicalize(&two_root)
        .unwrap_or(two_root)
        .display()
        .to_string();

    let first = work::create_task(&f.board, &one, &draft("A")).expect("filed");
    let second = work::create_task(&f.board, &one, &draft("B")).expect("filed");
    let other = work::create_task(&f.board, &two, &draft("C")).expect("the other checkout");

    assert_eq!(first.task.key, "TERV-1");
    assert_eq!(second.task.key, "TERV-2");
    assert_eq!(
        other.task.key, "TERV-1",
        "the second checkout's numbering started where the first one's had reached"
    );
    assert_eq!(work::key_prefix(&one), "TERV");
    // A directory whose name offers no letters still names its cards something.
    assert_eq!(work::key_prefix("/"), "TASK");
}

#[test]
fn a_move_the_transition_table_refuses_changes_nothing_and_says_which_move_it_was() {
    // The mirror in `ui/src/lib/board.ts` is what stops the board offering this drop.
    // This is the second line of that defence, and it has to be a refusal rather than a
    // write, or the mirror going wrong would be a card landing where nobody chose.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let card = work::create_task(&f.board, &project, &draft("A")).expect("filed");
    let id = card.task.id.clone();

    let refused = work::move_task(&f.board, &project, &id, TaskStatus::InReview, None)
        .expect_err("ready_for_agent to in_review is not a legal move");
    assert_eq!(refused.code, "illegal_move");
    assert!(
        refused.message.contains("ready_for_agent") && refused.message.contains("in_review"),
        "the refusal should name both ends: {}",
        refused.message
    );

    let unmoved = work::task_row(&f.board, &project, &id).expect("still there");
    assert_eq!(unmoved.status, TaskStatus::ReadyForAgent);
    assert!(
        f.board
            .transitions(&id)
            .expect("its history")
            .iter()
            .all(|row| row.to_status != TaskStatus::InReview),
        "a refused move wrote a row saying it happened"
    );
}

#[test]
fn a_move_made_from_the_window_is_recorded_as_a_person_and_never_as_an_approval() {
    // `task_move` takes no actor, and this is what that buys: every mover that reaches it
    // is a person, and the actors that are not, a Spec approval and a verdict, are written
    // from inside the host. A webview that could name one could file its own drag under
    // somebody else's name.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let card = work::create_task(&f.board, &project, &draft("A")).expect("filed");

    work::move_task(
        &f.board,
        &project,
        &card.task.id,
        TaskStatus::InProgress,
        Some("starting on this"),
    )
    .expect("a legal move");

    let history = f.board.transitions(&card.task.id).expect("its history");
    let moved = history
        .iter()
        .find(|row| row.to_status == TaskStatus::InProgress)
        .expect("the move was recorded");
    assert_eq!(moved.actor, MoveActor::Person);
    assert_eq!(moved.from_status, Some(TaskStatus::ReadyForAgent));
    assert_eq!(moved.note.as_deref(), Some("starting on this"));
}

#[test]
fn an_edit_leaves_the_status_the_project_and_the_key_where_they_were() {
    // `update_task` is not a second door into the transition table, and it is not a way to
    // move a card to another project's board by writing a field.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let card = work::create_task(&f.board, &project, &draft("A")).expect("filed");
    work::move_task(
        &f.board,
        &project,
        &card.task.id,
        TaskStatus::InProgress,
        None,
    )
    .expect("a legal move");

    let edited = work::update_task(
        &f.board,
        &project,
        &card.task.id,
        &TaskPatch {
            title: Some("  Mirror the transition table  ".to_string()),
            isolation: Some(Isolation::Container),
            ..TaskPatch::default()
        },
    )
    .expect("an edit")
    .task;

    assert_eq!(edited.title, "Mirror the transition table");
    assert_eq!(edited.isolation, Isolation::Container);
    assert_eq!(
        edited.status,
        TaskStatus::InProgress,
        "the edit moved a card"
    );
    assert_eq!(edited.project_root, project);
    assert_eq!(edited.key, card.task.key);
    // An absent field is left alone rather than cleared, which is what makes this safe to
    // call from a form that knows about one field.
    assert_eq!(edited.body, card.task.body);
    assert_eq!(edited.execution_mode, card.task.execution_mode);

    let refused = work::update_task(
        &f.board,
        &project,
        &card.task.id,
        &TaskPatch {
            title: Some("   ".to_string()),
            ..TaskPatch::default()
        },
    );
    assert!(refused.is_err(), "a card was renamed to nothing");
    assert_eq!(
        work::task_row(&f.board, &project, &card.task.id)
            .expect("still there")
            .title,
        "Mirror the transition table"
    );
}

#[test]
fn a_criterion_that_was_already_met_keeps_the_moment_it_was_met_at() {
    // The bar's denominator is the criteria somebody wrote, and `met_at` is a moment
    // rather than a flag so "when was this met" is answerable. A re-parse of the Spec's
    // checklist replaces the list wholesale, so without carrying the id through, every
    // re-parse would rewrite when everything happened to now.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let card = work::create_task(&f.board, &project, &draft("A")).expect("filed");
    let id = card.task.id.clone();

    let first = work::set_task_criteria(
        &f.board,
        &project,
        &id,
        &[
            CriterionDraft {
                spec_criterion: None,
                id: None,
                text: "The mirror and the table agree".to_string(),
                test_name: Some("the_transition_table_is_one_table".to_string()),
                met: true,
            },
            CriterionDraft {
                spec_criterion: None,
                id: None,
                text: "A refused drop says which statuses were legal".to_string(),
                test_name: None,
                met: false,
            },
        ],
    )
    .expect("criteria written");
    assert_eq!(first.criteria.len(), 2);
    let met_at = first.criteria[0].met_at.expect("the first one is met");
    assert_eq!(first.criteria[1].met_at, None);

    // The same list again, ids carried, which is what a re-parse of the file looks like.
    let again = work::set_task_criteria(
        &f.board,
        &project,
        &id,
        &first
            .criteria
            .iter()
            .map(|row| CriterionDraft {
                spec_criterion: None,
                id: Some(row.id.clone()),
                text: row.text.clone(),
                test_name: row.test_name.clone(),
                met: true,
            })
            .collect::<Vec<_>>(),
    )
    .expect("criteria written again");

    let kept = again
        .criteria
        .iter()
        .find(|row| row.id == first.criteria[0].id)
        .expect("the first one came back");
    assert_eq!(
        kept.met_at,
        Some(met_at),
        "a criterion already met was met again just now"
    );
    let newly = again
        .criteria
        .iter()
        .find(|row| row.id == first.criteria[1].id)
        .expect("the second one came back");
    assert!(
        newly.met_at.is_some() && newly.met_at != Some(met_at),
        "the one that has just been met took its own moment"
    );

    let refused = work::set_task_criteria(
        &f.board,
        &project,
        &id,
        &[CriterionDraft {
            spec_criterion: None,
            id: None,
            text: "   ".to_string(),
            test_name: None,
            met: false,
        }],
    );
    assert!(refused.is_err(), "a blank criterion counted towards a bar");
    assert_eq!(
        f.board.criteria(&id).expect("unchanged").len(),
        2,
        "the refused write replaced the list anyway"
    );
}

#[test]
fn a_task_whose_thread_this_window_is_running_is_not_deleted() {
    // The accepted default's own sentence. Deleting it would leave an agent running with
    // nothing to report back to, and `live` is what this window is running rather than a
    // claim about every process on the machine.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let card = work::create_task(&f.board, &project, &draft("A")).expect("filed");
    let thread = ThreadId::new();
    f.board
        .update_task(&tervin_work::Task {
            thread_id: Some(thread.clone()),
            ..card.task.clone()
        })
        .expect("the launch attaches a Thread");

    let mut live = HashSet::new();
    live.insert(thread.clone());
    let refused = work::delete_task(
        &f.board,
        &project,
        &card.task.id,
        &live,
        Path::new("/nonexistent-records"),
    )
    .expect_err("a live Thread stops a delete");
    assert_eq!(refused.code, "thread_running");
    assert!(
        refused.message.starts_with("Stop the agent first."),
        "{}",
        refused.message
    );
    assert!(
        f.board.task(&card.task.id).expect("a read").is_some(),
        "the card went anyway"
    );

    // Once that Thread is not running, the card goes.
    work::delete_task(
        &f.board,
        &project,
        &card.task.id,
        &nothing_running(),
        Path::new("/nonexistent-records"),
    )
    .expect("deleted");
    assert!(f.board.task(&card.task.id).expect("a read").is_none());
}

#[test]
fn an_archived_card_leaves_the_board_and_keeps_everything_it_recorded() {
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let card = work::create_task(&f.board, &project, &draft("A")).expect("filed");
    work::set_task_criteria(
        &f.board,
        &project,
        &card.task.id,
        &[CriterionDraft {
            spec_criterion: None,
            id: None,
            text: "It is done".to_string(),
            test_name: None,
            met: false,
        }],
    )
    .expect("criteria written");

    let archived = work::archive_task(&f.board, &project, &card.task.id).expect("archived");
    assert!(archived.task.archived_at.is_some());
    assert_eq!(archived.criteria.len(), 1);

    assert!(
        work::list_tasks(&f.board, &project, &TaskQuery::default())
            .expect("a listing")
            .is_empty(),
        "an archived card is still on the board"
    );
    let with_archived = work::list_tasks(
        &f.board,
        &project,
        &TaskQuery {
            include_archived: true,
            ..TaskQuery::default()
        },
    )
    .expect("a listing");
    assert_eq!(with_archived.len(), 1);
    assert_eq!(with_archived[0].criteria.len(), 1);
}

#[test]
fn approving_a_plan_files_every_task_in_it_in_the_status_the_spec_decides() {
    // Ruling R5: the gate decides that the cards exist and decision 25 decides where they
    // land.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let unapproved = f.spec(&project, "work-model", SpecStatus::Clarifying);

    let proposed = vec![
        ProposedTask {
            criteria: Vec::new(),
            title: "Mirror the transition table".to_string(),
            body: "ui/src/lib/board.ts".to_string(),
            role_id: None,
        },
        ProposedTask {
            criteria: Vec::new(),
            title: "Write the drag".to_string(),
            body: String::new(),
            role_id: None,
        },
    ];

    let filed = work::approve_plan_gate(
        &f.board,
        &project,
        "thr_1@one",
        Some(&unapproved),
        &proposed,
    )
    .expect("the plan is filed");
    assert_eq!(filed.status, TaskStatus::Backlog);
    assert_eq!(
        filed
            .created
            .iter()
            .map(|card| (card.task.key.as_str(), card.task.title.as_str()))
            .collect::<Vec<_>>(),
        [
            ("TERV-1", "Mirror the transition table"),
            ("TERV-2", "Write the drag"),
        ],
        "the cards are filed in the order they were proposed, with keys of their own"
    );
    for card in &filed.created {
        assert_eq!(card.task.status, TaskStatus::Backlog);
        assert_eq!(card.task.spec_id.as_ref(), Some(&unapproved));
        assert_eq!(card.task.project_root, project);
    }

    // And under a Spec somebody approved they are ready for an agent instead, which is
    // the other arm of decision 25 and the reason `status` is on the answer.
    let approved = f.spec(&project, "the-board", SpecStatus::Approved);
    let ready = work::approve_plan_gate(
        &f.board,
        &project,
        "thr_1@two",
        Some(&approved),
        &[ProposedTask {
            criteria: Vec::new(),
            title: "Compose the launch".to_string(),
            body: String::new(),
            role_id: None,
        }],
    )
    .expect("the plan is filed");
    assert_eq!(ready.status, TaskStatus::ReadyForAgent);
    assert_eq!(ready.created[0].task.status, TaskStatus::ReadyForAgent);

    // A plan with no Spec is a plan nobody is reviewing, and its cards are ready.
    let loose = work::approve_plan_gate(
        &f.board,
        &project,
        "thr_1@three",
        None,
        &[ProposedTask {
            criteria: Vec::new(),
            title: "Allocate the port".to_string(),
            body: String::new(),
            role_id: None,
        }],
    )
    .expect("the plan is filed");
    assert_eq!(loose.status, TaskStatus::ReadyForAgent);
    assert_eq!(loose.created[0].task.spec_id, None);
}

#[test]
fn approving_one_plan_twice_files_it_once_and_hands_back_the_cards_it_filed() {
    // The double click, which is the case this is actually for: the control is enabled
    // until the answer comes back, and every press before then is the same approval.
    // Sequential rather than raced, because that is what the defect needs and because a
    // spawned thread with a sleep would pass whether or not the second call overlapped.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let proposed = vec![
        ProposedTask {
            criteria: Vec::new(),
            title: "Mirror the transition table".to_string(),
            body: String::new(),
            role_id: None,
        },
        ProposedTask {
            criteria: Vec::new(),
            title: "Write the drag".to_string(),
            body: String::new(),
            role_id: None,
        },
    ];

    let first = work::approve_plan_gate(&f.board, &project, "thr_1@09:00", None, &proposed)
        .expect("the plan is filed");
    assert!(!first.replayed);
    let again = work::approve_plan_gate(&f.board, &project, "thr_1@09:00", None, &proposed)
        .expect("the same plan again");
    assert!(
        again.replayed,
        "the second approval filed the plan again instead of replaying it"
    );
    assert_eq!(
        again.created.iter().map(|c| &c.task.id).collect::<Vec<_>>(),
        first.created.iter().map(|c| &c.task.id).collect::<Vec<_>>(),
    );
    assert_eq!(
        work::list_tasks(&f.board, &project, &TaskQuery::default())
            .expect("a listing")
            .len(),
        2,
        "the board holds the plan twice"
    );

    // A plan with no identity is refused rather than filed, because filing it would be
    // filing something that cannot be recognised on the way back.
    let nameless = work::approve_plan_gate(&f.board, &project, "  ", None, &proposed);
    assert!(nameless.is_err(), "a plan with no identity was filed");

    // **A revised list under the same identity is refused, not replayed.** Replaying it
    // would hand back the two original cards and drop the third without a word, which is
    // the failure the digest on the approval exists for.
    let revised = [
        proposed[0].clone(),
        proposed[1].clone(),
        ProposedTask {
            criteria: Vec::new(),
            title: "Re-run the suite".to_string(),
            body: String::new(),
            role_id: None,
        },
    ];
    let conflict = work::approve_plan_gate(&f.board, &project, "thr_1@09:00", None, &revised)
        .expect_err("a revised list under the original identity");
    assert_eq!(conflict.code, "plan_conflict");
    assert!(
        conflict.message.contains("different list"),
        "{}",
        conflict.message
    );
    assert_eq!(
        work::list_tasks(&f.board, &project, &TaskQuery::default())
            .expect("a listing")
            .len(),
        2,
        "the refused revision filed something"
    );
    assert_eq!(
        work::list_tasks(&f.board, &project, &TaskQuery::default())
            .expect("a listing")
            .len(),
        2,
        "the refused plan was filed anyway"
    );
}

#[test]
fn an_edit_does_not_revert_what_happened_between_the_reading_and_the_write() {
    // The interleaving, forced by ordering rather than by racing for it: the caller's
    // reading of the card is taken, something else archives it and rewrites its body, and
    // the caller's title edit then lands. Writing a whole row back from that reading
    // restores the card to the board and reverts the body, which is what a review
    // reproduced against the real `UPDATE`.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let card = work::create_task(&f.board, &project, &draft("A")).expect("filed");
    let id = card.task.id.clone();

    // The reading the editor is working from.
    let stale = work::task_row(&f.board, &project, &id).expect("a reading");
    assert_eq!(stale.archived_at, None);

    work::archive_task(&f.board, &project, &id).expect("archived under them");
    work::update_task(
        &f.board,
        &project,
        &id,
        &TaskPatch {
            body: Some("Expanded by somebody else".to_string()),
            ..TaskPatch::default()
        },
    )
    .expect("a body edit under them");

    let after = work::update_task(
        &f.board,
        &project,
        &id,
        &TaskPatch {
            title: Some("Renamed".to_string()),
            ..TaskPatch::default()
        },
    )
    .expect("the title edit")
    .task;

    assert_eq!(after.title, "Renamed");
    assert!(
        after.archived_at.is_some(),
        "a title edit put an archived card back on the board"
    );
    assert_eq!(
        after.body, "Expanded by somebody else",
        "a title edit reverted somebody else's body edit"
    );
    // And what comes back is the row as it now stands rather than the caller's reading.
    assert_ne!(after.body, stale.body);
}

#[test]
fn a_plan_with_nothing_in_it_or_a_blank_title_in_it_files_no_cards_at_all() {
    // Refused whole rather than partway, because a plan that filed the three cards above
    // the blank line and stopped is a list somebody approved and a board that holds half
    // of it.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");

    let empty = work::approve_plan_gate(&f.board, &project, "thr_1@empty", None, &[])
        .expect_err("an empty plan is not an approval");
    assert_eq!(empty.code, "empty_plan");

    let blank = work::approve_plan_gate(
        &f.board,
        &project,
        "thr_1@blank",
        None,
        &[
            ProposedTask {
                criteria: Vec::new(),
                title: "Mirror the transition table".to_string(),
                body: String::new(),
                role_id: None,
            },
            ProposedTask {
                criteria: Vec::new(),
                title: "   ".to_string(),
                body: String::new(),
                role_id: None,
            },
        ],
    );
    assert!(blank.is_err(), "a plan with a nameless card was filed");
    assert!(
        work::list_tasks(&f.board, &project, &TaskQuery::default())
            .expect("a listing")
            .is_empty(),
        "the cards above the blank one were filed anyway"
    );
}

#[test]
fn approving_a_plan_answers_the_plan_gate_that_was_waiting_on_it() {
    // The same closing `spec_approve` does for an open Spec gate. A row left open beside a
    // plan somebody has already approved sits in the inbox asking a question that has been
    // answered.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let spec = f.spec(&project, "work-model", SpecStatus::Approved);
    let other = f.spec(&project, "isolation", SpecStatus::Approved);

    let now = tervin_core::now();
    let gate = GateRequest {
        id: tervin_work::mint_id("gate"),
        kind: GateKind::Plan,
        task_id: None,
        spec_id: Some(spec.clone()),
        thread_id: None,
        summary: "Approve this task list".to_string(),
        deadline_kind: DeadlineKind::NothingWaiting,
        requested_at: now,
        answered_at: None,
        answer: None,
    };
    let untouched = GateRequest {
        id: tervin_work::mint_id("gate"),
        spec_id: Some(other.clone()),
        ..gate.clone()
    };
    for row in [&gate, &untouched].iter().copied() {
        f.board.request_gate(row).expect("a gate request");
    }

    work::approve_plan_gate(
        &f.board,
        &project,
        "thr_1@gate",
        Some(&spec),
        &[ProposedTask {
            criteria: Vec::new(),
            title: "Mirror the transition table".to_string(),
            body: String::new(),
            role_id: None,
        }],
    )
    .expect("the plan is filed");

    let answered = f
        .board
        .gate(&gate.id)
        .expect("a read")
        .expect("the gate is still there");
    assert!(!answered.is_open(), "the gate it answered stayed open");
    assert_eq!(answered.answer, Some(tervin_work::GateAnswer::Approved));

    // And only that one: another Spec's gate is another Spec's question.
    assert!(
        f.board
            .gate(&untouched.id)
            .expect("a read")
            .expect("still there")
            .is_open(),
        "approving one plan answered another Spec's gate"
    );
}

#[test]
fn a_listing_scoped_to_a_spec_from_another_project_says_so_rather_than_answering_none() {
    // "This Spec has no Tasks" and "that Spec is not in this project" are different
    // sentences, and the project filter alone would answer the first to a caller holding a
    // stale id.
    let f = Fixture::new();
    let (_, mine) = f.project("tervin");
    let (_, theirs) = f.project("forge");
    let elsewhere = f.spec(&theirs, "isolation", SpecStatus::Approved);

    let refused = work::list_tasks(
        &f.board,
        &mine,
        &TaskQuery {
            spec_id: Some(elsewhere.as_str().to_string()),
            ..TaskQuery::default()
        },
    );
    assert!(refused.is_err(), "an empty board was reported instead");
}

#[test]
fn a_status_filter_and_a_spec_filter_both_narrow_this_projects_board() {
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let spec = f.spec(&project, "work-model", SpecStatus::Approved);

    let under_spec = work::create_task(&f.board, &project, &draft_under("A", &spec))
        .expect("filed")
        .task;
    let loose = work::create_task(&f.board, &project, &draft("B"))
        .expect("filed")
        .task;
    work::move_task(&f.board, &project, &loose.id, TaskStatus::InProgress, None)
        .expect("a legal move");

    let of_spec = work::list_tasks(
        &f.board,
        &project,
        &TaskQuery {
            spec_id: Some(spec.as_str().to_string()),
            ..TaskQuery::default()
        },
    )
    .expect("a listing");
    assert_eq!(
        of_spec.iter().map(|c| &c.task.id).collect::<Vec<_>>(),
        [&under_spec.id]
    );

    let in_progress = work::list_tasks(
        &f.board,
        &project,
        &TaskQuery {
            statuses: vec![TaskStatus::InProgress],
            ..TaskQuery::default()
        },
    )
    .expect("a listing");
    assert_eq!(
        in_progress.iter().map(|c| &c.task.id).collect::<Vec<_>>(),
        [&loose.id]
    );
}

#[test]
fn a_card_carries_its_criteria_so_the_board_draws_a_bar_without_a_second_round_trip() {
    // The departure from the plan's `Vec<Task>`, stated as the behaviour it buys:
    // decision 8 draws the bar as criteria met over criteria written, and a board of a
    // hundred cards would otherwise make a hundred calls on every open of the surface the
    // window opens on.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    for (index, title) in ["A", "B"].into_iter().enumerate() {
        let card = work::create_task(&f.board, &project, &draft(title)).expect("filed");
        work::set_task_criteria(
            &f.board,
            &project,
            &card.task.id,
            &[CriterionDraft {
                spec_criterion: None,
                id: None,
                text: format!("criterion {index}"),
                test_name: None,
                met: index == 0,
            }],
        )
        .expect("criteria written");
    }

    let listed = work::list_tasks(&f.board, &project, &TaskQuery::default()).expect("a listing");
    assert_eq!(listed.len(), 2);
    for card in &listed {
        assert_eq!(
            card.criteria.len(),
            1,
            "a card arrived without what it is judged by"
        );
    }
    assert_eq!(
        listed
            .iter()
            .filter(|card| card.criteria.iter().any(|row| row.met_at.is_some()))
            .count(),
        1
    );
}

// ------------------------------------------- spec 012, IPC B1: a Role on a proposed row

#[test]
fn a_role_chosen_on_a_proposed_row_is_on_the_filed_card() {
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let reviewer = f.role(&project, "Reviewer");

    let filed = work::approve_plan_gate(
        &f.board,
        &project,
        "thr_1@one",
        None,
        &[
            row("Review the drag", Some(&reviewer)),
            row("Write the drag", None),
        ],
    )
    .expect("the plan is filed");
    assert_eq!(filed.created[0].task.role_id.as_ref(), Some(&reviewer));
    let listed = work::list_tasks(&f.board, &project, &TaskQuery::default()).expect("a listing");
    let card = listed
        .iter()
        .find(|card| card.task.title == "Review the drag")
        .expect("the card");
    assert_eq!(
        card.task.role_id.as_ref(),
        Some(&reviewer),
        "the board lost the Role"
    );
}

#[test]
fn a_row_with_no_role_files_a_card_with_none() {
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    f.role(&project, "Reviewer");

    let filed = work::approve_plan_gate(
        &f.board,
        &project,
        "thr_1@one",
        None,
        &[
            row("Mirror the transition table", None),
            row("Write the drag", None),
        ],
    )
    .expect("the plan is filed");
    for card in &filed.created {
        assert_eq!(
            card.task.role_id, None,
            "{} was given a Role nobody chose",
            card.task.title
        );
    }
}

#[test]
fn approving_again_with_different_roles_is_replayed_and_applies_none_of_them() {
    // The digest is titles and bodies, so the same plan with other Roles is the same plan.
    // The host answers `replayed` with the cards as they stand and applies no Role; saying
    // that the Roles chosen were not applied is the Specs view's (T010), not a host field.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let reviewer = f.role(&project, "Reviewer");
    let coder = f.role(&project, "Coder");

    let first = work::approve_plan_gate(
        &f.board,
        &project,
        "thr_1@09:00",
        None,
        &[
            row("Mirror the table", Some(&reviewer)),
            row("Write the drag", None),
        ],
    )
    .expect("the plan is filed");
    assert!(!first.replayed);
    let again = work::approve_plan_gate(
        &f.board,
        &project,
        "thr_1@09:00",
        None,
        &[
            row("Mirror the table", Some(&coder)),
            row("Write the drag", Some(&coder)),
        ],
    )
    .expect("the same plan again");

    assert!(
        again.replayed,
        "the second approval was filed instead of replayed"
    );
    assert_eq!(again.created[0].task.role_id.as_ref(), Some(&reviewer));
    assert_eq!(again.created[1].task.role_id, None);
    let listed = work::list_tasks(&f.board, &project, &TaskQuery::default()).expect("a listing");
    assert_eq!(listed.len(), 2, "the replay filed cards");
    assert!(
        listed
            .iter()
            .all(|card| card.task.role_id.as_ref() != Some(&coder)),
        "the replay applied a Role"
    );
}

#[test]
fn a_role_from_another_project_is_refused_and_nothing_is_filed() {
    // Checked inside the filing's transaction, so a Role bound to another project between
    // the drawing and the press is refused rather than filed onto this board.
    let f = Fixture::new();
    let (_, mine) = f.project("tervin");
    let (_, theirs) = f.project("forge");
    let elsewhere = f.role(&theirs, "Reviewer");

    let refused = work::approve_plan_gate(
        &f.board,
        &mine,
        "thr_1@one",
        None,
        &[
            row("Mirror the table", None),
            row("Review it", Some(&elsewhere)),
        ],
    )
    .expect_err("another project's Role");
    assert_eq!(refused.code, "role_not_in_project");
    assert!(refused.message.contains("Row 2"), "{}", refused.message);
    assert!(
        refused.message.contains("Nothing was filed"),
        "{}",
        refused.message
    );
    assert!(work::list_tasks(&f.board, &mine, &TaskQuery::default())
        .expect("a listing")
        .is_empty());

    // Nothing recorded the plan either, so the same identity files once the row is fixed.
    let fixed = work::approve_plan_gate(
        &f.board,
        &mine,
        "thr_1@one",
        None,
        &[row("Mirror the table", None), row("Review it", None)],
    )
    .expect("the fixed plan");
    assert!(!fixed.replayed, "the refused filing recorded its plan");
}

#[test]
fn a_role_deleted_before_the_press_refuses_the_filing_and_names_the_row() {
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let reviewer = f.role(&project, "Reviewer");
    f.board
        .delete_role(&project, &reviewer)
        .expect("deleted in another window");

    let refused = work::approve_plan_gate(
        &f.board,
        &project,
        "thr_1@one",
        None,
        &[row("Review it", Some(&reviewer))],
    )
    .expect_err("a deleted Role");
    assert_eq!(refused.code, "role_not_in_project");
    assert!(refused.message.contains("Row 1"), "{}", refused.message);
    assert!(work::list_tasks(&f.board, &project, &TaskQuery::default())
        .expect("a listing")
        .is_empty());
}

#[test]
fn a_legacy_role_may_be_named_and_filing_does_not_bind_it() {
    // A Role at the empty root is offered in every project; naming it on a row files it on
    // the card and leaves it unbound, because only a save from one project binds it.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let legacy = f.role("", "Planner");

    let filed = work::approve_plan_gate(
        &f.board,
        &project,
        "thr_1@one",
        None,
        &[row("Plan the drag", Some(&legacy))],
    )
    .expect("a legacy Role may be named");
    assert_eq!(filed.created[0].task.role_id.as_ref(), Some(&legacy));
    let stored = f
        .board
        .role(&project, &legacy)
        .expect("a read")
        .expect("the legacy Role");
    assert_eq!(
        stored.project_root, "",
        "filing bound the legacy Role to this project"
    );
}

#[test]
fn a_replay_is_answered_even_when_a_role_in_the_stale_request_was_deleted() {
    // The replay is resolved before any Role is checked: a second press of an approval whose
    // Role has since been deleted is still that approval, and it hands back the cards as
    // they stand, the delete's unassignment included.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let reviewer = f.role(&project, "Reviewer");
    let rows = [row("Review it", Some(&reviewer))];

    let first = work::approve_plan_gate(&f.board, &project, "thr_1@09:00", None, &rows)
        .expect("the plan is filed");
    f.board.delete_role(&project, &reviewer).expect("deleted");
    let again = work::approve_plan_gate(&f.board, &project, "thr_1@09:00", None, &rows)
        .expect("the replay is answered");

    assert!(again.replayed);
    assert_eq!(again.created[0].task.id, first.created[0].task.id);
    assert_eq!(
        again.created[0].task.role_id, None,
        "not the cards as they stand"
    );
}

// ------------------------------------------------- spec 023 US3: criteria filed with the card

/// A Spec row whose file writes `C1` and `C2`.
fn spec_writing_c1_and_c2(f: &Fixture, root: &Path, project: &str) -> SpecId {
    std::fs::create_dir_all(root.join(".tervin/specs")).expect("the specs directory");
    std::fs::write(
        root.join(".tervin/specs/traced.md"),
        "## Requirements\n\n- R1: One.\n\n## Acceptance criteria\n\n\
         - [ ] C1: First (for: R1)\n- [ ] C2: Second (for: R1)\n",
    )
    .expect("the spec file");
    f.spec(project, "traced", SpecStatus::Clarifying)
}

fn proposed_with(title: &str, spec_criterion: &str) -> ProposedTask {
    ProposedTask {
        criteria: vec![CriterionDraft {
            spec_criterion: Some(spec_criterion.to_string()),
            ..criterion("It is proved")
        }],
        ..row(title, None)
    }
}

#[test]
fn a_proposed_rows_criteria_are_filed_with_the_card_and_keep_their_spec_criterion() {
    let f = Fixture::new();
    let (root, project) = f.project("tervin");
    let spec = spec_writing_c1_and_c2(&f, &root, &project);
    let filed = work::approve_plan_gate(
        &f.board,
        &project,
        "thr_1@trace",
        Some(&spec),
        &[proposed_with("Draw the row", "C2")],
    )
    .expect("the plan is filed");
    let criteria = &filed.created[0].criteria;
    assert_eq!(criteria.len(), 1);
    assert_eq!(criteria[0].spec_criterion.as_deref(), Some("C2"));
    assert_eq!(
        criteria[0].met_at, None,
        "a card nobody started has met nothing"
    );
}

#[test]
fn a_draft_naming_c9_refuses_the_whole_filing_and_files_no_card() {
    let f = Fixture::new();
    let (root, project) = f.project("tervin");
    let spec = spec_writing_c1_and_c2(&f, &root, &project);
    let refused = work::approve_plan_gate(
        &f.board,
        &project,
        "thr_1@bad",
        Some(&spec),
        &[proposed_with("Fine", "C1"), proposed_with("Not fine", "C9")],
    )
    .expect_err("refused");
    assert_eq!(refused.message, "This Spec writes no C9");
    assert!(work::list_tasks(&f.board, &project, &TaskQuery::default())
        .expect("a listing")
        .is_empty());
}

#[test]
fn a_replayed_filing_keeps_the_first_filings_criteria() {
    let f = Fixture::new();
    let (root, project) = f.project("tervin");
    let spec = spec_writing_c1_and_c2(&f, &root, &project);
    let first = work::approve_plan_gate(
        &f.board,
        &project,
        "thr_1@again",
        Some(&spec),
        &[proposed_with("Draw the row", "C1")],
    )
    .expect("filed");
    let again = work::approve_plan_gate(
        &f.board,
        &project,
        "thr_1@again",
        Some(&spec),
        &[proposed_with("Draw the row", "C2")],
    )
    .expect("replayed");
    assert!(again.replayed);
    assert_eq!(again.created[0].task.id, first.created[0].task.id);
    assert_eq!(
        again.created[0].criteria[0].spec_criterion.as_deref(),
        Some("C1")
    );
}

#[test]
fn a_replay_after_the_spec_dropped_a_linked_criterion_still_hands_back_the_cards() {
    let f = Fixture::new();
    let (root, project) = f.project("tervin");
    let spec = spec_writing_c1_and_c2(&f, &root, &project);
    let first = work::approve_plan_gate(
        &f.board,
        &project,
        "thr_1@dropped",
        Some(&spec),
        &[proposed_with("Draw the row", "C1")],
    )
    .expect("filed");
    std::fs::write(
        root.join(".tervin/specs/traced.md"),
        "## Requirements\n\n- R1: One.\n\n## Acceptance criteria\n\n- [ ] C2: Second (for: R1)\n",
    )
    .expect("C1 removed");
    let again = work::approve_plan_gate(
        &f.board,
        &project,
        "thr_1@dropped",
        Some(&spec),
        &[proposed_with("Draw the row", "C1")],
    )
    .expect("a replay, not a refusal");
    assert!(again.replayed);
    assert_eq!(again.created[0].task.id, first.created[0].task.id);
    assert_eq!(
        again.created[0].criteria[0].spec_criterion.as_deref(),
        Some("C1")
    );
}

#[test]
fn a_card_with_an_isolation_this_build_does_not_know_leaves_the_rest_of_the_board_drawn() {
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let kept = work::file_task(&f.board, &project, &draft("kept"), &[]).expect("filed");
    let newer = work::file_task(&f.board, &project, &draft("newer"), &[]).expect("filed");
    // A newer build's tier (spec 047's Pod), written beside this build's connection.
    rusqlite::Connection::open(f.dir.path().join("board.sqlite3"))
        .expect("the same file")
        .execute(
            "UPDATE tasks SET isolation = 'pod' WHERE id = ?1",
            [newer.task.id.as_str()],
        )
        .expect("write a newer tier");

    let drawn = work::list_tasks(&f.board, &project, &TaskQuery::default()).expect("the board");
    assert_eq!(
        drawn.iter().map(|c| &c.task.id).collect::<Vec<_>>(),
        [&kept.task.id]
    );
}

#[test]
fn a_card_whose_own_rows_hold_a_value_this_build_does_not_know_leaves_the_rest_of_the_board_drawn()
{
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let kept = work::file_task(&f.board, &project, &draft("kept"), &[]).expect("filed");
    let newer = work::file_task(&f.board, &project, &draft("newer"), &[]).expect("filed");
    // A check result a newer build might write, on the per-card table the board reads (#763).
    rusqlite::Connection::open(f.dir.path().join("board.sqlite3"))
        .expect("the same file")
        .execute(
            "INSERT INTO task_gates (task_id, position, name, command, result, said, output, ran_at)
             VALUES (?1, 0, 'test', 'cargo test', 'skipped', '', '', '2026-12-18T00:00:00Z')",
            [newer.task.id.as_str()],
        )
        .expect("write a newer result");
    let files = || {
        let mut all: Vec<(PathBuf, Vec<u8>)> = std::fs::read_dir(f.dir.path())
            .expect("the board's directory")
            .map(|entry| entry.expect("an entry").path())
            // The file and its WAL, and not `-shm`: every read, however clean, moves a read
            // mark in SQLite's shared-memory index.
            .filter(|path| {
                let name = path.file_name().unwrap_or_default().to_string_lossy();
                name == "board.sqlite3" || name == "board.sqlite3-wal"
            })
            .map(|path| {
                let bytes = std::fs::read(&path).expect("its bytes");
                (path, bytes)
            })
            .collect();
        all.sort();
        all
    };
    let before = files();

    let drawn = work::list_tasks(&f.board, &project, &TaskQuery::default()).expect("the board");

    assert_eq!(
        drawn.iter().map(|c| &c.task.id).collect::<Vec<_>>(),
        [&kept.task.id]
    );
    assert!(
        before == files(),
        "drawing the board changed the stored card"
    );
}

#[test]
fn a_board_whose_every_card_is_unreadable_is_refused_rather_than_drawn_empty() {
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let only = work::file_task(&f.board, &project, &draft("only"), &[]).expect("filed");
    rusqlite::Connection::open(f.dir.path().join("board.sqlite3"))
        .expect("the same file")
        .execute(
            "INSERT INTO task_gates (task_id, position, name, command, result, said, output, ran_at)
             VALUES (?1, 0, 'test', 'cargo test', 'skipped', '', '', '2026-12-18T00:00:00Z')",
            [only.task.id.as_str()],
        )
        .expect("write a newer result");

    let refused = work::list_tasks(&f.board, &project, &TaskQuery::default())
        .expect_err("an empty board would say there is no work");
    assert_eq!(refused.code, "board_unreadable");
}

#[test]
fn a_board_whose_only_task_row_is_unreadable_is_refused_rather_than_drawn_empty() {
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let only = work::file_task(&f.board, &project, &draft("only"), &[]).expect("filed");
    rusqlite::Connection::open(f.dir.path().join("board.sqlite3"))
        .expect("the same file")
        .execute(
            "UPDATE tasks SET isolation = 'pod' WHERE id = ?1",
            [only.task.id.as_str()],
        )
        .expect("write a newer tier");

    let refused = work::list_tasks(&f.board, &project, &TaskQuery::default())
        .expect_err("an empty board would say there is no work");
    assert_eq!(refused.code, "board_unreadable");
}

/// A Coder's Task in progress on a Thread, under `rule`, and the ledger that Thread writes to.
struct Handing {
    f: Fixture,
    project: String,
    ledger: block_engine::Store,
    thread: ThreadId,
}

impl Handing {
    fn new(rule: &str) -> Self {
        let f = Fixture::new();
        let (_, project) = f.project("tervin");
        f.role(&project, "Reviewer");
        let coder = f.role(&project, "Coder");
        let mut role = f.board.role(&project, &coder).unwrap().unwrap();
        role.handoff_rules = vec![rule.to_string()];
        f.board.save_role(&role).unwrap();
        let thread = ThreadId::new();
        let task = work::create_task(&f.board, &project, &draft("A"))
            .unwrap()
            .task;
        f.board
            .update_task(&tervin_work::Task {
                thread_id: Some(thread.clone()),
                role_id: Some(coder),
                ..task.clone()
            })
            .unwrap();
        work::move_task(&f.board, &project, &task.id, TaskStatus::InProgress, None).unwrap();
        let ledger = block_engine::Store::open_in_memory().unwrap();
        Self {
            f,
            project,
            ledger,
            thread,
        }
    }

    /// A command that started `start` seconds into the hour and ran for `ran` seconds.
    fn block(
        &self,
        start: i64,
        ran: u64,
        exit: i32,
        tests: Option<(u32, u32)>,
    ) -> tervin_core::BlockId {
        let mut block = block_engine::Block::new(
            tervin_core::PaneId::new(),
            tervin_core::SessionId::new(),
            "cargo test",
            "/tmp",
            "local",
        );
        block.thread_id = Some(self.thread.clone());
        block.started_at = tervin_core::Timestamp::parse_rfc3339("2026-12-01T10:00:00Z").unwrap()
            + jiff::SignedDuration::from_secs(start);
        block.ended_at = Some(block.started_at + jiff::SignedDuration::from_secs(ran as i64));
        block.exit_code = Some(exit);
        block.status = block_engine::BlockStatus::from_exit_code(Some(exit));
        block.parsed.tests = tests.map(|(passed, failed)| block_engine::TestSummary {
            runner: "cargo".into(),
            passed,
            failed,
            skipped: 0,
        });
        self.ledger.upsert_block(&block).unwrap();
        block.id
    }

    fn event(&self, payload: tervin_core::EventPayload) {
        let agent = tervin_core::thread::AgentIdentity::tervin();
        let event =
            tervin_core::TervinEvent::new(agent, "row", payload).with_thread(self.thread.clone());
        self.ledger.append_event(&event, None).unwrap();
    }

    fn proposed(&self) -> Option<work::HandoffReady> {
        let mut cards =
            work::list_tasks(&self.f.board, &self.project, &TaskQuery::default()).unwrap();
        work::propose_handoffs(&mut cards, &self.f.board, &self.ledger, &self.project).unwrap();
        cards.remove(0).handoff
    }
}

#[test]
fn a_handoff_is_proposed_while_the_threads_newest_finished_command_passed_its_tests() {
    let h = Handing::new("to Reviewer when tests pass");
    assert_eq!(h.proposed(), None);
    let passed = h.block(0, 10, 0, Some((3, 0)));
    let ready = h.proposed().expect("passing tests propose the handoff");
    assert_eq!(ready.to_role, "Reviewer");
    assert!(matches!(
        ready.because,
        work::HandoffBecause::TestsPassed { block_id, passed: 3, at }
            if block_id == passed && at == tervin_core::Timestamp::parse_rfc3339("2026-12-01T10:00:10Z").unwrap()
    ));
    // A turn that ended is not the tests this rule waits for.
    h.event(tervin_core::EventPayload::ThreadCompleted {
        result: None,
        duration_ms: None,
        cost: None,
    });
    assert!(h.proposed().is_some());

    // The command that ended last decides, however many began after it.
    for at in 10..40 {
        h.block(at, 1, 0, Some((3, 0)));
    }
    assert!(h.proposed().is_some());
    h.block(-5, 65, 101, None);
    assert_eq!(
        h.proposed(),
        None,
        "a later failure left the proposal standing"
    );
    for (start, exit, tests) in [
        (100, 0, Some((0, 0))),
        (110, 0, Some((2, 1))),
        (120, 1, Some((3, 0))),
        (130, 0, None),
    ] {
        h.block(start, 1, exit, tests);
        assert_eq!(h.proposed(), None, "exit {exit}, tests {tests:?}");
    }
    h.block(200, 1, 0, Some((4, 0)));
    assert!(h.proposed().is_some(), "the tests pass again");
}

#[test]
fn a_rule_that_waits_for_the_thread_proposes_once_it_completed_and_not_after_a_new_prompt() {
    use tervin_core::EventPayload::*;
    let h = Handing::new("to Reviewer");
    let done = || ThreadCompleted {
        result: None,
        duration_ms: None,
        cost: None,
    };
    h.event(UserPrompted {
        text: "go".into(),
        attached: None,
    });
    h.block(0, 1, 0, Some((3, 0)));
    assert_eq!(h.proposed(), None);
    h.event(done());
    assert!(matches!(
        h.proposed().unwrap().because,
        work::HandoffBecause::ThreadCompleted { .. }
    ));
    // However much was recorded between the two.
    for _ in 0..60 {
        h.event(RuntimeUnclassified {
            source_type: "row".into(),
        });
    }
    assert!(h.proposed().is_some());
    h.event(UserPrompted {
        text: "more".into(),
        attached: None,
    });
    assert_eq!(h.proposed(), None);
    h.event(done());
    assert!(h.proposed().is_some());
}

#[test]
fn a_task_not_in_progress_or_under_no_rule_proposes_no_handoff() {
    let h = Handing::new("to Nobody when tests pass");
    h.block(0, 1, 0, Some((3, 0)));
    assert_eq!(h.proposed(), None, "a rule naming no Role proposed one");
    let h = Handing::new("to Reviewer when tests pass");
    h.block(0, 1, 0, Some((3, 0)));
    assert!(h.proposed().is_some());
    let task = h.f.board.tasks(&Default::default()).unwrap().remove(0);
    let to = TaskStatus::Blocked;
    work::move_task(&h.f.board, &h.project, &task.id, to, None).unwrap();
    assert_eq!(h.proposed(), None);
}
