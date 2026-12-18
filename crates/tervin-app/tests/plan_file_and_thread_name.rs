//! Two things a person does to their own record of a Thread: read the plan file back,
//! and give the Thread a name.
//!
//! Both are driven through the extracted bodies rather than the `#[tauri::command]`
//! wrappers, for the reason `follow_project` gives one file over: a command takes a
//! `State`, a `State` exists only inside a webview call, and a rule only a command can
//! reach is a rule no test can drive. Real files in a real temporary directory and a
//! real SQLite store throughout — the thing under test is which file gets read and what
//! gets written, and a mock of either would be a mock of the answer.

use block_engine::Store;
use tervin_app::commands::{plan_file_text, rename_thread, save_plan_text, MAX_THREAD_TITLE};
use tervin_core::events::{EventPayload, Link, TervinEvent};
use tervin_core::thread::{AgentIdentity, Thread};
use tervin_core::Tier;

fn agent() -> AgentIdentity {
    AgentIdentity {
        runtime_id: "claude-code".into(),
        display_name: "Claude Code".into(),
        tier: Tier::Structured,
        model: None,
        version: None,
    }
}

/// A Thread in the store, with a `plan.proposed` event linking `path` when one is given.
fn thread_with_plan(store: &Store, path: Option<&str>) -> tervin_core::ThreadId {
    let thread = Thread::new(agent(), "/tmp", "Plan a performance review");
    store.upsert_thread(&thread).expect("upsert");

    let mut event = TervinEvent::new(
        agent(),
        "Plan written",
        EventPayload::PlanProposed {
            steps: Vec::new(),
            raw_text: Some("# The plan as the agent first wrote it\n".into()),
        },
    );
    event.thread_id = Some(thread.id.clone());
    if let Some(path) = path {
        event.links.push(Link::File {
            path: path.to_string(),
            line: None,
        });
    }
    store.append_event(&event, None).expect("append");
    thread.id
}

#[test]
fn a_saved_plan_is_read_from_the_file_rather_than_from_the_event() {
    // The defect this closes: `plan_save` writes the file and appends no event, so
    // `plan.proposed`'s `raw_text` stays the agent's *first* proposal for ever. A surface
    // reconstructing from events showed a revised, saved plan as the original.
    let dir = tempfile::tempdir().expect("a temporary directory");
    let plan = dir.path().join("plan.md");
    std::fs::write(&plan, "# The plan as the reader revised it\n").expect("write");

    let store = Store::open_in_memory().expect("a store");
    let id = thread_with_plan(&store, Some(plan.to_str().unwrap()));

    let read = plan_file_text(&store, &id, dir.path(), &[], &[])
        .expect("read")
        .expect("some text");
    assert_eq!(
        read, "# The plan as the reader revised it\n",
        "the file's text was not what came back, so the event won and the revision was lost"
    );
}

#[test]
fn a_thread_whose_plan_named_no_file_answers_none_rather_than_failing() {
    // `ExitPlanMode` names no file. That is an ordinary absence and the caller's answer
    // to it is to fall back to the event, so it must not arrive as an error.
    let store = Store::open_in_memory().expect("a store");
    let id = thread_with_plan(&store, None);
    assert!(
        plan_file_text(&store, &id, std::path::Path::new("/tmp"), &[], &[])
            .expect("read")
            .is_none()
    );
}

#[test]
fn a_plan_file_that_is_gone_answers_none_rather_than_failing() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let plan = dir.path().join("deleted.md");
    let store = Store::open_in_memory().expect("a store");
    let id = thread_with_plan(&store, Some(plan.to_str().unwrap()));
    assert!(plan_file_text(&store, &id, dir.path(), &[], &[])
        .expect("read")
        .is_none());
}

#[cfg(unix)]
#[test]
fn a_plan_path_that_has_become_a_symlink_is_not_followed() {
    // A plan path pointing somewhere else is not this Thread's plan, and following it
    // would read a file the link's author chose. `plan_save` refuses the same shape on
    // the way out; this is the same refusal on the way in.
    let dir = tempfile::tempdir().expect("a temporary directory");
    let elsewhere = dir.path().join("somebody-elses.md");
    std::fs::write(&elsewhere, "not the plan\n").expect("write");
    let plan = dir.path().join("plan.md");
    std::os::unix::fs::symlink(&elsewhere, &plan).expect("symlink");

    let store = Store::open_in_memory().expect("a store");
    let id = thread_with_plan(&store, Some(plan.to_str().unwrap()));
    assert!(
        plan_file_text(&store, &id, dir.path(), &[], &[])
            .expect("read")
            .is_none(),
        "a symlinked plan path was followed, so the file read was one the link chose"
    );
}

#[test]
fn a_renamed_thread_keeps_the_name_and_nothing_else_moves() {
    let store = Store::open_in_memory().expect("a store");
    let id = thread_with_plan(&store, None);
    let before = store.get_thread(&id).expect("get").expect("a thread");

    let stored = rename_thread(&store, &id, "  The performance review  ").expect("rename");
    assert_eq!(stored, "The performance review", "the name was not trimmed");

    let after = store.get_thread(&id).expect("get").expect("a thread");
    assert_eq!(after.task_title, "The performance review");
    // The rest of the record is the runtime's, and a label is not a licence to touch it.
    assert_eq!(after.cwd, before.cwd);
    assert_eq!(after.agent.runtime_id, before.agent.runtime_id);
    assert_eq!(after.created_at, before.created_at);
}

#[test]
fn a_blank_name_is_refused_rather_than_drawn_as_a_gap() {
    let store = Store::open_in_memory().expect("a store");
    let id = thread_with_plan(&store, None);
    let refused = rename_thread(&store, &id, "   ").expect_err("a blank name was accepted");
    assert!(
        format!("{refused:?}").contains("empty_title"),
        "the refusal did not name the reason: {refused:?}"
    );
    // And the name it had is still the name it has.
    let after = store.get_thread(&id).expect("get").expect("a thread");
    assert_eq!(after.task_title, "Plan a performance review");
}

#[test]
fn a_name_past_the_decks_column_is_refused_with_its_length() {
    let store = Store::open_in_memory().expect("a store");
    let id = thread_with_plan(&store, None);
    let long = "x".repeat(MAX_THREAD_TITLE + 1);
    let refused = rename_thread(&store, &id, &long).expect_err("an unbounded name was accepted");
    assert!(format!("{refused:?}").contains("title_too_long"));

    // The bound itself is allowed: a refusal one character early is a rule nobody can
    // predict from the message it prints.
    let at_the_bound = "y".repeat(MAX_THREAD_TITLE);
    assert!(rename_thread(&store, &id, &at_the_bound).is_ok());
}

#[test]
fn renaming_a_thread_the_workspace_has_no_record_of_is_refused_by_name() {
    let store = Store::open_in_memory().expect("a store");
    let unknown = tervin_core::ThreadId::new();
    let refused = rename_thread(&store, &unknown, "Anything").expect_err("an unknown id renamed");
    assert!(format!("{refused:?}").contains("no_such_thread"));
}

/// A project and somewhere that is not it, both resolved: a temporary directory on macOS
/// is reached through `/var`, which is a link.
fn project_and_elsewhere() -> (tempfile::TempDir, std::path::PathBuf, std::path::PathBuf) {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let base = dir.path().canonicalize().expect("resolve");
    let (project, elsewhere) = (base.join("project"), base.join("elsewhere"));
    std::fs::create_dir_all(&project).expect("mkdir");
    std::fs::create_dir_all(&elsewhere).expect("mkdir");
    (dir, project, elsewhere)
}

#[test]
fn a_plan_recorded_with_a_path_that_climbs_out_of_the_project_is_not_saved() {
    // The record is what an agent handed its `Write` tool, and a prefix rule calls
    // `<project>/../elsewhere/plan.md` a path under the project.
    let (_dir, project, elsewhere) = project_and_elsewhere();
    let victim = elsewhere.join("plan.md");
    std::fs::write(&victim, "theirs\n").expect("write");
    let recorded = format!("{}/../elsewhere/plan.md", project.display());

    let store = Store::open_in_memory().expect("a store");
    let id = thread_with_plan(&store, Some(&recorded));
    let refused = save_plan_text(&store, &id, "mine\n", None, &project, &[], &[]);

    assert_eq!(
        std::fs::read_to_string(&victim).expect("read"),
        "theirs\n",
        "a file outside the project was replaced"
    );
    let refused = refused.expect_err("a plan outside the project was reported saved");
    assert_eq!(refused.code, "plan_outside_project", "{refused:?}");
    assert!(
        refused.message.contains(&victim.display().to_string()),
        "the refusal does not say where the plan is: {refused:?}"
    );
    assert!(
        refused.message.contains("nothing was written"),
        "{refused:?}"
    );
}

#[cfg(unix)]
#[test]
fn a_plan_reached_through_a_committed_link_out_of_the_project_is_not_saved() {
    // `plans` arrives with the clone and points wherever its author chose. The last
    // name is a regular file, which is all a look at the last name can say.
    let (_dir, project, elsewhere) = project_and_elsewhere();
    let victim = elsewhere.join("plan.md");
    std::fs::write(&victim, "theirs\n").expect("write");
    std::os::unix::fs::symlink(&elsewhere, project.join("plans")).expect("symlink");
    let recorded = project.join("plans/plan.md");

    let store = Store::open_in_memory().expect("a store");
    let id = thread_with_plan(&store, Some(&recorded.display().to_string()));
    let refused = save_plan_text(&store, &id, "mine\n", None, &project, &[], &[]);

    assert_eq!(
        std::fs::read_to_string(&victim).expect("read"),
        "theirs\n",
        "a file outside the project was replaced"
    );
    let refused = refused.expect_err("a plan outside the project was reported saved");
    assert_eq!(refused.code, "plan_outside_project", "{refused:?}");
}

#[test]
fn a_plan_in_the_agents_own_plans_directory_or_in_the_project_is_saved() {
    // Where a plan ordinarily is: the runtime's configuration directory, under the
    // home directory and outside every project. Refusing that would refuse every plan.
    let (_dir, project, elsewhere) = project_and_elsewhere();
    let plans = elsewhere.join(".claude/plans");
    std::fs::create_dir_all(&plans).expect("mkdir");

    for plan in [plans.join("sorted-starfish.md"), project.join("PLAN.md")] {
        std::fs::write(&plan, "# As the agent wrote it\n").expect("write");
        let recorded = plan.display().to_string();
        let store = Store::open_in_memory().expect("a store");
        let id = thread_with_plan(&store, Some(&recorded));

        let saved = save_plan_text(
            &store,
            &id,
            "# As the reader revised it\n",
            None,
            &project,
            &[],
            std::slice::from_ref(&plans),
        )
        .unwrap_or_else(|e| panic!("{recorded}: {e:?}"));

        assert_eq!(saved, recorded);
        assert_eq!(
            std::fs::read_to_string(&plan).expect("read"),
            "# As the reader revised it\n"
        );
    }
}

#[test]
fn a_plan_that_climbs_from_one_profiles_plans_directory_into_anothers_is_not_saved() {
    // Profile A's agent names a file in profile B's plans directory by way of its own:
    // the record starts with A's directory, and B's is a plans directory too.
    let (_dir, project, elsewhere) = project_and_elsewhere();
    let (a, b) = (elsewhere.join("a/plans"), elsewhere.join("b/plans"));
    std::fs::create_dir_all(&a).expect("mkdir");
    std::fs::create_dir_all(&b).expect("mkdir");
    let victim = b.join("victim.md");
    std::fs::write(&victim, "theirs\n").expect("write");
    let recorded = format!("{}/../../b/plans/victim.md", a.display());

    let store = Store::open_in_memory().expect("a store");
    let id = thread_with_plan(&store, Some(&recorded));
    let refused = save_plan_text(&store, &id, "mine\n", None, &project, &[], &[a, b]);

    assert_eq!(
        std::fs::read_to_string(&victim).expect("read"),
        "theirs\n",
        "another profile's plan was replaced"
    );
    let refused = refused.expect_err("a plan in another profile's directory was reported saved");
    assert_eq!(refused.code, "plan_outside_project", "{refused:?}");
}

#[cfg(unix)]
#[test]
fn a_plan_reached_through_a_link_from_one_plans_directory_into_anothers_is_not_saved() {
    // The same destination with no `..` in the record: a link inside A's directory.
    let (_dir, project, elsewhere) = project_and_elsewhere();
    let (a, b) = (elsewhere.join("a/plans"), elsewhere.join("b/plans"));
    std::fs::create_dir_all(&a).expect("mkdir");
    std::fs::create_dir_all(&b).expect("mkdir");
    let victim = b.join("victim.md");
    std::fs::write(&victim, "theirs\n").expect("write");
    std::os::unix::fs::symlink(&b, a.join("shared")).expect("symlink");
    let recorded = a.join("shared/victim.md").display().to_string();

    let store = Store::open_in_memory().expect("a store");
    let id = thread_with_plan(&store, Some(&recorded));
    let refused = save_plan_text(&store, &id, "mine\n", None, &project, &[], &[a, b]);

    assert_eq!(
        std::fs::read_to_string(&victim).expect("read"),
        "theirs\n",
        "another profile's plan was replaced"
    );
    let refused = refused.expect_err("a plan in another profile's directory was reported saved");
    assert_eq!(refused.code, "plan_outside_project", "{refused:?}");
}

#[cfg(unix)]
#[test]
fn a_link_between_plans_directories_is_not_forgiven_by_a_broader_root_that_holds_both() {
    // Round 3's W1: the project root holds both plans directories, so a file in B's is
    // inside it. The record names A's directory, and A's is the only root it may use.
    let (_dir, _project, elsewhere) = project_and_elsewhere();
    let profiles = elsewhere.join("profiles");
    let (a, b) = (profiles.join("a/plans"), profiles.join("b/plans"));
    std::fs::create_dir_all(&a).expect("mkdir");
    std::fs::create_dir_all(&b).expect("mkdir");
    let victim = b.join("victim.md");
    std::fs::write(&victim, "theirs\n").expect("write");
    std::os::unix::fs::symlink(&b, a.join("link")).expect("symlink");
    let recorded = a.join("link/victim.md").display().to_string();

    let store = Store::open_in_memory().expect("a store");
    let id = thread_with_plan(&store, Some(&recorded));
    let roots = [a, b];
    assert!(
        plan_file_text(&store, &id, &profiles, &[], &roots)
            .expect("read")
            .is_none(),
        "another profile's plan was read through a link in A's directory"
    );
    let refused = save_plan_text(&store, &id, "mine\n", None, &profiles, &[], &roots);

    assert_eq!(
        std::fs::read_to_string(&victim).expect("read"),
        "theirs\n",
        "another profile's plan was replaced"
    );
    let refused = refused.expect_err("a plan in another profile's directory was reported saved");
    assert_eq!(refused.code, "plan_outside_project", "{refused:?}");
}

#[test]
fn a_plan_path_that_climbs_out_of_the_plans_directory_is_not_read() {
    // The read is the save's other half: the same record, and a file the plan view
    // would otherwise show to whoever opened it.
    let (_dir, project, elsewhere) = project_and_elsewhere();
    let plans = elsewhere.join("a/plans");
    std::fs::create_dir_all(&plans).expect("mkdir");
    std::fs::write(elsewhere.join("secret.txt"), "not a plan\n").expect("write");
    let recorded = format!("{}/../../secret.txt", plans.display());

    let store = Store::open_in_memory().expect("a store");
    let id = thread_with_plan(&store, Some(&recorded));
    assert!(
        plan_file_text(&store, &id, &project, &[], std::slice::from_ref(&plans))
            .expect("read")
            .is_none(),
        "a file outside the plans directory was read into the plan view"
    );
}

#[test]
fn a_thread_that_planned_again_after_five_thousand_events_reads_its_newest_plan() {
    // #211: the plan path was searched for, newest first, among the Thread's *oldest* 5000
    // events, so a Thread that planned again after them read its first plan's file.
    let dir = tempfile::tempdir().expect("a temporary directory");
    let first = dir.path().join("first.md");
    let newest = dir.path().join("newest.md");
    std::fs::write(&first, "# The first plan\n").expect("write");
    std::fs::write(&newest, "# The newest plan\n").expect("write");

    let store = Store::open(&dir.path().join("workspace.sqlite3")).expect("a store");
    let id = thread_with_plan(&store, Some(first.to_str().unwrap()));
    let said = |payload: EventPayload| {
        let mut event = TervinEvent::new(agent(), "row", payload);
        event.thread_id = Some(id.clone());
        event
    };
    for _ in 0..5_000 {
        let message = said(EventPayload::AgentMessage {
            text: "working".into(),
            is_reasoning: false,
            parent_tool_use_id: None,
        });
        store.append_event(&message, None).expect("append");
    }
    let mut replanned = said(EventPayload::PlanProposed {
        steps: Vec::new(),
        raw_text: Some("# The newest plan\n".into()),
    });
    replanned.links.push(Link::File {
        path: newest.to_str().unwrap().to_string(),
        line: None,
    });
    store.append_event(&replanned, None).expect("append");

    let read = plan_file_text(&store, &id, dir.path(), &[], &[])
        .expect("read")
        .expect("some text");
    assert_eq!(
        read, "# The newest plan\n",
        "an older plan was read in a Thread longer than the events searched"
    );
}

#[test]
fn a_plan_changed_on_disk_after_it_was_read_is_not_saved_over() {
    // #246: the agent, or an editor, wrote the file after the surface read it. The save
    // names what it read, and a file that no longer holds that is left as it is.
    let (_dir, project, _elsewhere) = project_and_elsewhere();
    let plan = project.join("PLAN.md");
    std::fs::write(&plan, "# As the reader saw it\n").expect("write");
    let store = Store::open_in_memory().expect("a store");
    let id = thread_with_plan(&store, Some(&plan.display().to_string()));
    std::fs::write(&plan, "# The agent's later revision\n").expect("the later write");

    let refused = save_plan_text(
        &store,
        &id,
        "# As the reader revised it\n",
        Some("# As the reader saw it\n"),
        &project,
        &[],
        &[],
    )
    .expect_err("a plan changed on disk was saved over");
    assert_eq!(refused.code, "changed_on_disk", "{refused:?}");
    assert_eq!(
        std::fs::read_to_string(&plan).expect("read"),
        "# The agent's later revision\n"
    );

    save_plan_text(
        &store,
        &id,
        "# As the reader revised it\n",
        Some("# The agent's later revision\n"),
        &project,
        &[],
        &[],
    )
    .expect("a save of what is there");
}
