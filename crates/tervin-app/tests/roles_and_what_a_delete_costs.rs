//! A Role belongs to one project, carries a tile somebody chose, and says what deleting
//! it costs before it costs it.
//!
//! These are claims about `role_list`, `role_save` and `role_delete`, driven through the
//! extracted bodies rather than the `#[tauri::command]` wrappers, for the reason
//! `board_tasks_and_the_plan_gate.rs` gives: a command takes a `State`, a `State` exists
//! only inside a webview call, and a rule only a command can reach is a rule no test can
//! drive.
//!
//! A real SQLite board in a real temporary directory throughout, and two project
//! directories wherever the claim is about scope, because `paths::board_db()` is one file
//! for the whole machine and a scope tested against one project is not tested at all.
//!
//! **The store's own tests already hold the store's half** — the upsert, the unique key,
//! the migration, and that a delete unassigns rather than refuses. What is here is the
//! half the command layer decides: which project a save lands in, which glyphs a new Role
//! may have, which colours are written at all, and that the number offered before a delete
//! and the number a delete reports are two different answers.

use std::collections::HashSet;
use std::path::PathBuf;
use tervin_app::work::{self, RoleDraft, TaskDraft, TaskQuery};
use tervin_core::PermissionLevel;
use tervin_work::{ExecutionMode, Role, RoleGlyph, RoleId, Store as Board, ToolKind};

/// One board, and as many project directories as a claim needs.
///
/// A file rather than `open_in_memory`, for the reason the store's own tests give: the
/// migration is half of what every open exercises, and a database created empty each time
/// is never the file that already existed.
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

    /// A Role written straight to the store, for the two states a command cannot produce:
    /// a row at the empty project root, and one with no glyph.
    fn legacy_role(&self, name: &str) -> RoleId {
        let now = tervin_core::now();
        let role = Role {
            id: RoleId::new(),
            // What the schema-4 migration writes: not a guess at which project the Role
            // was for, but the record that it was for none in particular.
            project_root: String::new(),
            name: name.to_string(),
            colour: "#7C5CFF".to_string(),
            glyph: None,
            default_mode: ExecutionMode::SingleAgent,
            instructions: "Read the spec before touching the store.".to_string(),
            handoff_rules: vec!["hand to Reviewer when the tests pass".to_string()],
            subagent_policy: "none".to_string(),
            tools: ToolKind::ALL.into_iter().collect(),
            permission: tervin_core::PermissionLevel::AsRules,
            skills: Vec::new(),
            created_at: now,
            updated_at: now,
        };
        self.board.save_role(&role).expect("a legacy role row");
        role.id
    }
}

/// The six tool words, as the Roles editor sends a Role nobody has narrowed.
const ALL_KINDS: [&str; 6] = ["read", "edit", "shell", "web", "mcp", "subagent"];

/// The plainest draft there is: a new Role with every required answer given.
fn draft(name: &str) -> RoleDraft {
    RoleDraft {
        opened: None,
        id: None,
        name: name.to_string(),
        colour: "#3CC9A7".to_string(),
        glyph: Some(RoleGlyph::Tester),
        default_mode: ExecutionMode::SingleAgent,
        instructions: String::new(),
        handoff_rules: Vec::new(),
        subagent_policy: String::new(),
        tools: ALL_KINDS.iter().map(|word| word.to_string()).collect(),
        permission: PermissionLevel::AsRules,
        skills: Vec::new(),
    }
}

/// A Task on `project` holding `role`, archived or not.
fn task_holding(f: &Fixture, project: &str, title: &str, role: &RoleId, archived: bool) {
    let card = work::create_task(
        &f.board,
        project,
        &TaskDraft {
            spec_id: None,
            title: title.to_string(),
            body: String::new(),
            role_id: Some(role.as_str().to_string()),
            execution_mode: None,
            isolation: None,
        },
    )
    .expect("a filed card");
    if archived {
        work::archive_task(&f.board, project, &card.task.id).expect("archived");
    }
}

#[test]
fn a_role_is_saved_into_the_open_project_and_is_not_offered_in_another() {
    // Ruling R11 reaching the command layer. The store is scoped; what this asserts is
    // that the scope a save writes is the host's own project and never the caller's.
    let f = Fixture::new();
    let (_, mine) = f.project("tervin");
    let (_, theirs) = f.project("forge");

    let saved =
        work::save_role(&f.board, &mine, &draft("Tester"), tervin_core::now()).expect("a new Role");
    assert_eq!(saved.role.project_root, mine);
    assert!(
        saved.role.id.as_str().starts_with("role_"),
        "the host minted no id: {}",
        saved.role.id
    );

    let here = work::list_roles(&f.board, &mine).expect("a listing");
    assert_eq!(
        here.iter()
            .map(|view| view.role.name.as_str())
            .collect::<Vec<_>>(),
        ["Tester"]
    );
    assert!(
        work::list_roles(&f.board, &theirs)
            .expect("a listing")
            .is_empty(),
        "another project's launch picker was offered this project's Role"
    );

    // Nothing holds it, and the prediction says so rather than being absent.
    assert_eq!(here[0].usage.live, 0);
    assert_eq!(here[0].usage.archived, 0);
}

#[test]
fn a_role_another_project_holds_is_not_this_ones_to_edit_or_delete() {
    // The half an id in a stale webview reaches. It matters more for a Role than for a
    // Task, because the store's upsert writes `project_root` from the row it is given —
    // deliberately, since that is how a pre-schema-5 Role is bound — so an unscoped edit
    // would not fail, it would *take* the Role.
    let f = Fixture::new();
    let (_, mine) = f.project("tervin");
    let (_, theirs) = f.project("forge");

    let elsewhere = work::save_role(&f.board, &theirs, &draft("Reviewer"), tervin_core::now())
        .expect("a Role on the other board")
        .role;

    let stolen = RoleDraft {
        id: Some(elsewhere.id.as_str().to_string()),
        name: "Mine now".to_string(),
        ..draft("unused")
    };
    let refused = work::save_role(&f.board, &mine, &stolen, tervin_core::now())
        .expect_err("another project's Role was edited from here");
    assert_eq!(refused.code, "no_such_role");
    assert!(
        !refused.message.contains("forge"),
        "the refusal named somebody else's project: {}",
        refused.message
    );

    let delete = work::delete_role(&f.board, &mine, &elsewhere.id)
        .expect_err("another project's Role was deleted from here");
    assert_eq!(delete.code, "no_such_role");

    // Untouched, which is what the two refusals are for.
    let survivor = f
        .board
        .role(&theirs, &elsewhere.id)
        .expect("a read")
        .expect("the Role is still there");
    assert_eq!(survivor, elsewhere);
}

#[test]
fn an_edit_keeps_the_creation_time_and_every_column_the_form_carried() {
    // The store fixed the conflict clause; this is the other half, that the value written
    // back is the one read out rather than a fresh timestamp from a form. And that all
    // three of the text columns make the crossing, since a payload that omitted two of
    // them is the defect the single `role_save` command exists to make unwritable.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");

    let first = work::save_role(
        &f.board,
        &project,
        &RoleDraft {
            instructions: "Run the suite before you answer.".to_string(),
            handoff_rules: vec![
                "hand to Reviewer".to_string(),
                "never to Planner".to_string(),
            ],
            subagent_policy: "one, for search".to_string(),
            ..draft("Tester")
        },
        tervin_core::now(),
    )
    .expect("a new Role")
    .role;

    let later = first.created_at + jiff::SignedDuration::from_hours(3);
    let edited = work::save_role(
        &f.board,
        &project,
        &RoleDraft {
            opened: None,
            id: Some(first.id.as_str().to_string()),
            name: "Tester".to_string(),
            colour: "#FF9F1C".to_string(),
            glyph: Some(RoleGlyph::Reviewer),
            default_mode: ExecutionMode::SupervisedMultiAgent,
            instructions: "Run the suite before you answer.".to_string(),
            handoff_rules: vec![
                "hand to Reviewer".to_string(),
                "never to Planner".to_string(),
            ],
            subagent_policy: "one, for search".to_string(),
            tools: ALL_KINDS.iter().map(|word| word.to_string()).collect(),
            permission: PermissionLevel::Plan,
            skills: Vec::new(),
        },
        later,
    )
    .expect("an edit")
    .role;

    assert_eq!(edited.id, first.id, "the edit minted a second Role");
    assert_eq!(edited.permission, PermissionLevel::Plan);
    assert_eq!(
        edited.created_at, first.created_at,
        "the edit moved the creation time forward"
    );
    assert_eq!(edited.updated_at, later);
    assert_eq!(edited.colour, "#FF9F1C");
    assert_eq!(edited.glyph, Some(RoleGlyph::Reviewer));
    assert_eq!(edited.default_mode, ExecutionMode::SupervisedMultiAgent);
    assert_eq!(edited.instructions, "Run the suite before you answer.");
    assert_eq!(edited.handoff_rules.len(), 2);
    assert_eq!(edited.subagent_policy, "one, for search");

    // Through a listing as well, because that is what the interface reads.
    let listed = work::list_roles(&f.board, &project).expect("a listing");
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].role, edited);
}

#[test]
fn a_new_role_must_name_a_tile_and_a_role_that_has_one_cannot_lose_it() {
    // R12 at the layer that owns it. `None` is this build's record that a row was written
    // before the column existed; minting one for a Role somebody is creating in front of a
    // picker of five would manufacture that record, and `Custom` is the answer for "none
    // of the other four" so there is always one available.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");

    let refused = work::save_role(
        &f.board,
        &project,
        &RoleDraft {
            glyph: None,
            ..draft("Refactorer")
        },
        tervin_core::now(),
    )
    .expect_err("a new Role was saved with no tile");
    assert_eq!(refused.code, "glyph_required");
    assert!(
        refused.message.contains("Custom"),
        "the refusal did not name the way out: {}",
        refused.message
    );
    assert!(
        work::list_roles(&f.board, &project)
            .expect("a listing")
            .is_empty(),
        "the refused Role was written anyway"
    );

    let has_one = work::save_role(&f.board, &project, &draft("Tester"), tervin_core::now())
        .expect("a new Role")
        .role;
    let stripped = work::save_role(
        &f.board,
        &project,
        &RoleDraft {
            id: Some(has_one.id.as_str().to_string()),
            glyph: None,
            ..draft("Tester")
        },
        tervin_core::now(),
    )
    .expect_err("a Role's tile was removed");
    assert_eq!(stripped.code, "glyph_required");
    assert_eq!(
        f.board
            .role(&project, &has_one.id)
            .expect("a read")
            .expect("the Role")
            .glyph,
        Some(RoleGlyph::Tester),
        "the refused save changed the row"
    );
}

#[test]
fn a_role_written_before_the_column_keeps_no_tile_through_a_rename_and_is_bound_by_it() {
    // The one case `None` is permitted on a save, and the reason: renaming or binding a
    // pre-schema-5 Role must not force somebody to invent a shape for a row they did not
    // write. Binding is the same save, because `project_root` is in the store's update set
    // for exactly this route.
    let f = Fixture::new();
    let (_, mine) = f.project("tervin");
    let (_, theirs) = f.project("forge");

    let legacy = f.legacy_role("Reviewer");
    for project in [&mine, &theirs] {
        let listed = work::list_roles(&f.board, project).expect("a listing");
        assert_eq!(
            listed.len(),
            1,
            "a Role at the empty root is offered in every project, which is the reach it had"
        );
        assert_eq!(listed[0].role.glyph, None);
        assert_eq!(listed[0].role.project_root, "");
    }

    let renamed = work::save_role(
        &f.board,
        &mine,
        &RoleDraft {
            opened: None,
            id: Some(legacy.as_str().to_string()),
            name: "Reviewer (old)".to_string(),
            colour: "#7C5CFF".to_string(),
            glyph: None,
            default_mode: ExecutionMode::SingleAgent,
            instructions: "Read the spec before touching the store.".to_string(),
            handoff_rules: vec!["hand to Reviewer when the tests pass".to_string()],
            subagent_policy: "none".to_string(),
            tools: ALL_KINDS.iter().map(|word| word.to_string()).collect(),
            permission: PermissionLevel::AsRules,
            skills: Vec::new(),
        },
        tervin_core::now(),
    )
    .expect("a legacy Role renamed without a tile being invented")
    .role;

    assert_eq!(renamed.glyph, None, "a shape was invented for the row");
    assert_eq!(
        renamed.project_root, mine,
        "saving a Role at the empty root did not bind it to this project"
    );
    assert!(
        work::list_roles(&f.board, &theirs)
            .expect("a listing")
            .is_empty(),
        "a bound Role is still offered to every other project"
    );
}

#[test]
fn a_colour_the_drawing_cannot_read_is_refused_rather_than_stored() {
    // `Role.colour` has exactly one reader and it sets the string as an inline background.
    // An unparseable value is a swatch that is simply not there, with nothing said, so the
    // refusal happens on the write where there is somebody to tell.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");

    for bad in [
        "",
        "  ",
        "rebeccapurple",
        "rgb(124, 92, 255)",
        "var(--tervin-role-tester)",
        "#12",
        "#12345",
        "#7C5CFG",
        "7C5CFF",
        "#7C5CFF; background-image: url(https://example.invalid/x.png)",
    ] {
        let refused = work::save_role(
            &f.board,
            &project,
            &RoleDraft {
                colour: bad.to_string(),
                ..draft("Tester")
            },
            tervin_core::now(),
        )
        .expect_err("a colour the one reader cannot draw was stored");
        assert_eq!(refused.code, "bad_colour", "for {bad:?}");
    }

    // The four lengths CSS hex notation has, and the space around one of them.
    for good in ["#abc", "#abcd", "#7C5CFF", "#7c5cffcc", "  #3CC9A7  "] {
        let saved = work::save_role(
            &f.board,
            &project,
            &RoleDraft {
                name: format!("Role {good}"),
                colour: good.to_string(),
                ..draft("unused")
            },
            tervin_core::now(),
        )
        .expect("a hex colour")
        .role;
        assert_eq!(
            saved.colour,
            good.trim(),
            "the colour was rewritten on the way through"
        );
    }
}

#[test]
fn a_name_another_role_in_this_project_holds_is_refused_and_nothing_is_merged() {
    // The refusal the editor has to draw, and the sentence it draws. The store's own test
    // holds that no row is merged; what this adds is that the command reports it as a name
    // to change rather than as a board that could not be written to.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");

    let first = work::save_role(&f.board, &project, &draft("Tester"), tervin_core::now())
        .expect("a new Role")
        .role;
    let refused = work::save_role(&f.board, &project, &draft("Tester"), tervin_core::now())
        .expect_err("two Roles in one project took one name");
    assert_eq!(refused.code, "role_name_taken");
    assert!(
        refused.message.contains("already called"),
        "the refusal did not say what was wrong: {}",
        refused.message
    );

    let listed = work::list_roles(&f.board, &project).expect("a listing");
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].role, first, "the refused save changed the row");
}

#[test]
fn the_count_offered_before_a_delete_and_the_count_it_returns_are_separate_answers() {
    // R13's whole point. The listing carries a prediction, the delete reports what it did,
    // and reporting the first as the second would be a prediction dressed as an
    // observation — so the board is changed between the two here, and the two numbers
    // differ. The live/archived split is the second half: `task_archive` keeps `role_id`
    // and the board hides archived cards, so one total would name cards nobody can see.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");

    let role = work::save_role(&f.board, &project, &draft("Tester"), tervin_core::now())
        .expect("a new Role")
        .role;
    task_holding(&f, &project, "On the board", &role.id, false);
    task_holding(&f, &project, "Off the board", &role.id, true);

    let predicted = work::list_roles(&f.board, &project).expect("a listing")[0].usage;
    assert_eq!(predicted.live, 1);
    assert_eq!(predicted.archived, 1);

    // Somebody files another card against the Role while the confirmation is open.
    task_holding(&f, &project, "Filed while you decided", &role.id, false);

    let happened = work::delete_role(&f.board, &project, &role.id).expect("the delete");
    assert_eq!(
        happened.live, 2,
        "the delete reported the count it was predicted to cost, not the one it cost"
    );
    assert_eq!(happened.archived, 1);

    // The Tasks keep everything except the Role, which is what the schema said.
    let cards = work::list_tasks(
        &f.board,
        &project,
        &TaskQuery {
            include_archived: true,
            ..TaskQuery::default()
        },
    )
    .expect("a listing");
    assert_eq!(cards.len(), 3);
    for card in &cards {
        assert_eq!(
            card.task.role_id, None,
            "{} kept a deleted Role",
            card.task.key
        );
    }
    assert!(
        work::list_roles(&f.board, &project)
            .expect("a listing")
            .is_empty(),
        "the Role survived its own delete"
    );
}

#[test]
fn a_role_that_is_gone_is_not_deleted_twice() {
    // What the interface does when two windows are open on one board, and the reason the
    // refusal is the same sentence as another project's: from here the two are one fact.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");

    let role = work::save_role(&f.board, &project, &draft("Tester"), tervin_core::now())
        .expect("a new Role")
        .role;
    work::delete_role(&f.board, &project, &role.id).expect("the first delete");

    let again = work::delete_role(&f.board, &project, &role.id).expect_err("deleted twice");
    assert_eq!(again.code, "no_such_role");

    // And an edit of the same absent row, which is the other way a stale picker reaches it.
    let edit = work::save_role(
        &f.board,
        &project,
        &RoleDraft {
            id: Some(role.id.as_str().to_string()),
            ..draft("Tester")
        },
        tervin_core::now(),
    )
    .expect_err("a Role that is gone was edited");
    assert_eq!(edit.code, "no_such_role");
}

/// An edit of `opened`, as the editor that read it sends one.
fn edit_of(opened: &Role) -> RoleDraft {
    RoleDraft {
        id: Some(opened.id.as_str().to_string()),
        opened: Some(opened.clone()),
        name: opened.name.clone(),
        colour: opened.colour.clone(),
        glyph: opened.glyph,
        default_mode: opened.default_mode,
        instructions: opened.instructions.clone(),
        handoff_rules: opened.handoff_rules.clone(),
        subagent_policy: opened.subagent_policy.clone(),
        tools: opened
            .tools
            .iter()
            .map(|kind| {
                serde_json::to_value(kind)
                    .unwrap()
                    .as_str()
                    .unwrap()
                    .to_string()
            })
            .collect(),
        permission: opened.permission,
        skills: opened.skills.clone(),
    }
}

#[test]
fn an_editor_holding_an_older_copy_keeps_the_newer_save_of_a_field_it_did_not_change() {
    // #292: one board, two windows. Both open the Role; B saves new instructions, and A,
    // which never showed them, saves a colour. A's draft still carries the old
    // instructions, and they are not what it changed.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let b = Board::open(&f.dir.path().join("board.sqlite3")).expect("the second window");
    let opened = work::save_role(&f.board, &project, &draft("Tester"), tervin_core::now())
        .expect("a new Role")
        .role;

    let newer = RoleDraft {
        instructions: "Run the suite before you answer.".to_string(),
        ..edit_of(&opened)
    };
    work::save_role(&b, &project, &newer, tervin_core::now()).expect("B's edit");

    let older = RoleDraft {
        colour: "#FF9F1C".to_string(),
        ..edit_of(&opened)
    };
    let saved = work::save_role(&f.board, &project, &older, tervin_core::now())
        .expect("A's edit touches nothing B changed")
        .role;
    let stored = f.board.role(&project, &opened.id).unwrap().unwrap();
    assert_eq!(stored, saved, "the answer is not what was written");
    assert_eq!(stored.instructions, "Run the suite before you answer.");
    assert_eq!(stored.colour, "#FF9F1C");
}

#[test]
fn an_editor_holding_an_older_copy_is_refused_where_both_changed_one_field() {
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let b = Board::open(&f.dir.path().join("board.sqlite3")).expect("the second window");
    let opened = work::save_role(&f.board, &project, &draft("Tester"), tervin_core::now())
        .expect("a new Role")
        .role;

    let newer = RoleDraft {
        instructions: "B's instructions.".to_string(),
        ..edit_of(&opened)
    };
    work::save_role(&b, &project, &newer, tervin_core::now()).expect("B's edit");

    let older = RoleDraft {
        instructions: "A's instructions.".to_string(),
        colour: "#FF9F1C".to_string(),
        ..edit_of(&opened)
    };
    let refused = work::save_role(&f.board, &project, &older, tervin_core::now())
        .expect_err("A's instructions were written over B's");
    assert_eq!(refused.code, "role_changed");
    let stored = f.board.role(&project, &opened.id).unwrap().unwrap();
    assert_eq!(stored.instructions, "B's instructions.");
    assert_eq!(
        stored.colour, opened.colour,
        "half of a refused save was written"
    );

    // The same text in both is no conflict: nothing of B's is lost by writing it.
    let same = RoleDraft {
        instructions: "B's instructions.".to_string(),
        colour: "#FF9F1C".to_string(),
        ..edit_of(&opened)
    };
    work::save_role(&f.board, &project, &same, tervin_core::now()).expect("an agreeing edit");
}

#[test]
fn two_windows_on_one_project_each_editing_an_unbound_role_both_keep_their_edit() {
    // A's save binds the Role to this project; B, which opened it unbound, changes another
    // field and saves into the same project, which is where A's save already put it.
    let f = Fixture::new();
    let (_, mine) = f.project("tervin");
    let b = Board::open(&f.dir.path().join("board.sqlite3")).expect("the second window");
    let legacy = f.legacy_role("Reviewer");
    let opened = f.board.role(&mine, &legacy).unwrap().unwrap();

    let a = RoleDraft {
        instructions: "A's instructions.".to_string(),
        ..edit_of(&opened)
    };
    work::save_role(&f.board, &mine, &a, tervin_core::now()).expect("A binds it");
    let theirs = RoleDraft {
        colour: "#FF9F1C".to_string(),
        ..edit_of(&opened)
    };
    let saved = work::save_role(&b, &mine, &theirs, tervin_core::now())
        .expect("B's edit touches nothing A changed")
        .role;
    assert_eq!(saved.instructions, "A's instructions.");
    assert_eq!(saved.colour, "#FF9F1C");
    assert_eq!(saved.project_root, mine);
}

#[test]
fn a_role_another_window_bound_to_its_project_is_not_saved_from_one_that_opened_it_unbound() {
    // Both windows list the Role at the empty root; B's save binds it to B's project, and
    // A's save, made from the unbound copy, would take it into A's.
    let f = Fixture::new();
    let (_, mine) = f.project("tervin");
    let (_, theirs) = f.project("forge");
    let b = Board::open(&f.dir.path().join("board.sqlite3")).expect("the second window");
    let legacy = f.legacy_role("Reviewer");
    let opened = f.board.role(&mine, &legacy).unwrap().unwrap();

    work::save_role(&b, &theirs, &edit_of(&opened), tervin_core::now()).expect("B binds it");
    let refused = work::save_role(
        &f.board,
        &mine,
        &RoleDraft {
            colour: "#FF9F1C".to_string(),
            ..edit_of(&opened)
        },
        tervin_core::now(),
    )
    .expect_err("A took B's Role");
    assert_eq!(refused.code, "no_such_role");
}

#[test]
fn a_role_with_no_name_is_refused_and_a_name_is_trimmed_before_the_key_sees_it() {
    // The unique key is `(project_root, name)`, so `"Tester "` and `"Tester"` are one name
    // to a reader and two to SQLite. Trimming is where that is settled; a bound on the
    // length is the other half, because the name is drawn on one line in three places.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");

    for blank in ["", "   ", "\t\n"] {
        let refused = work::save_role(
            &f.board,
            &project,
            &RoleDraft {
                name: blank.to_string(),
                ..draft("unused")
            },
            tervin_core::now(),
        )
        .expect_err("a Role with no name");
        assert_eq!(refused.code, "empty_role_name");
    }

    let saved = work::save_role(
        &f.board,
        &project,
        &RoleDraft {
            name: "  Tester  ".to_string(),
            ..draft("unused")
        },
        tervin_core::now(),
    )
    .expect("a padded name")
    .role;
    assert_eq!(saved.name, "Tester");

    let collides = work::save_role(
        &f.board,
        &project,
        &RoleDraft {
            name: "Tester ".to_string(),
            ..draft("unused")
        },
        tervin_core::now(),
    )
    .expect_err("a second Role took the same name with a space on it");
    assert_eq!(collides.code, "role_name_taken");

    let too_long = work::save_role(
        &f.board,
        &project,
        &RoleDraft {
            name: "R".repeat(61),
            ..draft("unused")
        },
        tervin_core::now(),
    )
    .expect_err("a name longer than a label");
    assert_eq!(too_long.code, "role_name_too_long");

    // Spec 005: a launch seals the name into the Ledger, which refuses a NUL, so a name
    // holding one is refused here rather than at a launch whose preview was offered.
    let nul = work::save_role(
        &f.board,
        &project,
        &RoleDraft {
            name: "te\u{0}ster".to_string(),
            ..draft("unused")
        },
        tervin_core::now(),
    )
    .expect_err("a name the Ledger cannot seal");
    assert_eq!(nul.code, "role_name_unrecordable");
}

#[test]
fn a_launch_preview_offers_this_projects_roles_and_not_the_machines() {
    // The sentence `LaunchModal.tsx` draws when the list is empty — "No roles are defined
    // in this project" — is true only if the picker is filled from a scoped read. It is
    // asserted here rather than in the UI because the scope is the host's.
    let f = Fixture::new();
    let (_, mine) = f.project("tervin");
    let (_, theirs) = f.project("forge");

    work::save_role(&f.board, &mine, &draft("Tester"), tervin_core::now()).expect("mine");
    work::save_role(&f.board, &theirs, &draft("Reviewer"), tervin_core::now()).expect("theirs");
    // And one written before the column, which belongs to no project and is offered to all
    // of them. The picker draws it beside this project's own, which is the reach it had.
    f.legacy_role("Planner");

    let offered: HashSet<String> = work::list_roles(&f.board, &mine)
        .expect("a listing")
        .into_iter()
        .map(|view| view.role.name)
        .collect();
    assert_eq!(
        offered,
        HashSet::from(["Tester".to_string(), "Planner".to_string()]),
        "the picker offered another project's Role, or dropped the unbound one"
    );
}

#[test]
fn role_save_stores_the_kinds_a_draft_names_and_lists_them() {
    // Spec 012, IPC B5: the editor's switches cross as words and come back as kinds. Stored
    // and shown only: nothing checks a call against them yet (plan.md D17).
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let saved = work::save_role(
        &f.board,
        &project,
        &RoleDraft {
            tools: vec!["shell".to_string(), "read".to_string()],
            ..draft("Reviewer")
        },
        tervin_core::now(),
    )
    .expect("a narrowed Role");
    let listed = work::list_roles(&f.board, &project).expect("a listing");
    for role in [&saved.role, &listed[0].role] {
        assert_eq!(
            role.tools,
            [ToolKind::Read, ToolKind::Shell].into_iter().collect(),
            "the Role's tools are not the ones its draft named"
        );
    }
}

#[test]
fn role_save_refuses_a_tool_word_outside_the_six_and_names_it() {
    // A seventh word is a board schema step, so no editor of this build sends one; a draft
    // that does is refused by name rather than stored for a reader to misread.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let refused = work::save_role(
        &f.board,
        &project,
        &RoleDraft {
            tools: vec!["read".to_string(), "browser".to_string()],
            ..draft("Reviewer")
        },
        tervin_core::now(),
    )
    .expect_err("a word outside the six");
    assert_eq!(refused.code, "unknown_tool_kind");
    assert!(
        refused.message.contains("\"browser\""),
        "{}",
        refused.message
    );
    assert!(work::list_roles(&f.board, &project)
        .expect("a listing")
        .is_empty());
}

#[test]
fn role_save_refuses_a_set_without_read_and_writes_nothing() {
    // Every Role holds read: two hosts read files without asking Tervin, so a Role without
    // it would name a hold nothing could give (plan.md A1, item 3; D6).
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let refused = work::save_role(
        &f.board,
        &project,
        &RoleDraft {
            tools: vec!["edit".to_string(), "shell".to_string()],
            ..draft("Reviewer")
        },
        tervin_core::now(),
    )
    .expect_err("a set without read");
    assert_eq!(refused.code, "read_required");
    assert!(work::list_roles(&f.board, &project)
        .expect("a listing")
        .is_empty());
}

#[test]
fn a_role_naming_a_skill_outside_tervins_rule_is_refused_by_name() {
    // Spec 038, part A: a name is what a launch writes into a prompt line, so it is held to
    // Tervin's rule, which is narrower than the specification's, and the refusal says whose.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let refused = work::save_role(
        &f.board,
        &project,
        &RoleDraft {
            skills: vec!["pdf".to_string(), "Café".to_string()],
            ..draft("Reader")
        },
        tervin_core::now(),
    )
    .expect_err("a name outside the rule was saved");
    assert_eq!(refused.code, "role_skills_refused");
    assert!(refused.message.contains("Café"), "{}", refused.message);
    assert!(refused.message.contains("Tervin"), "{}", refused.message);
    assert!(f.board.roles(&project).expect("roles").is_empty());
}

#[test]
fn a_role_naming_one_skill_twice_is_refused() {
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let refused = work::save_role(
        &f.board,
        &project,
        &RoleDraft {
            skills: vec!["pdf".to_string(), "review".to_string(), "pdf".to_string()],
            ..draft("Reader")
        },
        tervin_core::now(),
    )
    .expect_err("a name twice was saved");
    assert_eq!(refused.code, "role_skills_refused");
    assert!(refused.message.contains("pdf"), "{}", refused.message);
    let many = work::save_role(
        &f.board,
        &project,
        &RoleDraft {
            skills: (0..33).map(|n| format!("skill-{n}")).collect(),
            ..draft("Reader")
        },
        tervin_core::now(),
    )
    .expect_err("33 names were saved");
    assert_eq!(many.code, "role_skills_refused");
    let saved = work::save_role(
        &f.board,
        &project,
        &RoleDraft {
            skills: vec!["review".to_string(), "pdf".to_string()],
            ..draft("Reader")
        },
        tervin_core::now(),
    )
    .expect("two names in the rule")
    .role;
    assert_eq!(saved.skills, ["review", "pdf"]);
}

#[test]
fn a_draft_without_skills_is_refused_and_erases_nothing() {
    // Required, with no default: a draft that never mentioned skills is not one that named
    // none, and reading it as one would erase a Role's list on an ordinary save.
    let mut wire = serde_json::json!({
        "name": "Reader",
        "colour": "#3CC9A7",
        "glyph": "tester",
        "defaultMode": "single_agent",
        "tools": ALL_KINDS,
        "permission": "as_rules",
        "skills": ["pdf"],
    });
    serde_json::from_value::<RoleDraft>(wire.clone()).expect("the same draft with skills");
    wire.as_object_mut().expect("an object").remove("skills");
    assert!(serde_json::from_value::<RoleDraft>(wire).is_err());
}

#[test]
fn a_listed_role_quotes_back_each_handoff_rule_the_coordinator_cannot_read() {
    // Spec 012 T014: the Roles editor shows the words `coordinator::parse_rule` keeps for a
    // line it cannot read, from the host, so the editor has no grammar of its own.
    let f = Fixture::new();
    let (_, project) = f.project("tervin");
    let saved = work::save_role(
        &f.board,
        &project,
        &RoleDraft {
            handoff_rules: vec![
                "to Reviewer when tests pass".to_string(),
                "  hand it over  ".to_string(),
            ],
            ..draft("Coder")
        },
        tervin_core::now(),
    )
    .expect("a Role with two rules");
    let listed = work::list_roles(&f.board, &project).expect("a listing");
    for view in [&saved, &listed[0]] {
        assert_eq!(view.unreadable_rules, ["hand it over"]);
    }
}
