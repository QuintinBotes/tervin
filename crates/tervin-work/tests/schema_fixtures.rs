use rusqlite::{Connection, OpenFlags};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use tempfile::TempDir;
use tervin_core::{GateKind, RoleId, SpecId, TaskId, Verdict};
use tervin_work::{
    DecisionSource, FindingState, GateAnswer, GateResult, MergeState, MoveActor, NoteState,
    PermissionLevel, ProjectGate, PullRequestState, Store, TaskFilter, TaskIssue, TaskPullRequest,
    TaskStatus, TokenUse,
};

const FIXTURES: &[(i64, &str)] = &[
    (1, "v1.sqlite3"),
    (2, "v2.sqlite3"),
    (3, "v3.sqlite3"),
    (3, "v3-plan.sqlite3"),
    (4, "v4.sqlite3"),
    (5, "v5.sqlite3"),
    (6, "v6.sqlite3"),
    (7, "v7.sqlite3"),
    (8, "v8.sqlite3"),
    (9, "v9.sqlite3"),
    (10, "v10.sqlite3"),
    (11, "v11.sqlite3"),
    (12, "v12.sqlite3"),
    (13, "v13.sqlite3"),
    (14, "v14.sqlite3"),
    (15, "v15.sqlite3"),
    (16, "v16.sqlite3"),
    (17, "v17.sqlite3"),
    (18, "v18.sqlite3"),
    (19, "v19.sqlite3"),
    (20, "v20.sqlite3"),
    (21, "v21.sqlite3"),
    (22, "v22.sqlite3"),
    (23, "v23.sqlite3"),
    (24, "v24.sqlite3"),
    (25, "v25.sqlite3"),
    (26, "v26.sqlite3"),
    // Last, so a failure here does not hide the others: it reads no `verdicts.head`, which
    // step 6 adds and a file this build already stamped 6 never runs.
    (6, "v6-factory.sqlite3"),
];
const PROJECT: &str = "/fixture/project";

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/schema")
        .join(name)
}

fn stamp(path: &Path) -> i64 {
    Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .unwrap()
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .unwrap()
}

fn open_copy(version: i64, name: &str) -> (TempDir, PathBuf, Store) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(name);
    fs::copy(fixture(name), &path).unwrap_or_else(|err| panic!("copy {name}: {err}"));
    assert_eq!(stamp(&path), version, "{name} original stamp");
    let store = Store::open(&path).unwrap_or_else(|err| panic!("open {name}: {err}"));
    (dir, path, store)
}

#[test]
fn every_schema_this_product_ever_stamped_opens_at_the_current_one_with_its_rows_intact() {
    let fresh = tempfile::tempdir().unwrap();
    let fresh_path = fresh.path().join("fresh.sqlite3");
    let _fresh_store = Store::open(&fresh_path).unwrap();
    let current = stamp(&fresh_path);
    let spec_id = SpecId::from_external("spec_fixture");
    let role_id = RoleId::from_external("role_fixture");
    for &(version, name) in FIXTURES {
        let (_dir, path, store) = open_copy(version, name);
        assert_eq!(stamp(&path), current, "{name}");

        let spec = store
            .spec(&spec_id)
            .unwrap()
            .unwrap_or_else(|| panic!("{name} lost the Spec"));
        assert_eq!(spec.title, "Fixture spec", "{name}");
        assert_eq!(spec.slug, "fixture", "{name}");
        assert_eq!(spec.repos, [PROJECT], "{name}");
        assert_eq!(
            spec.project_root,
            if version == 1 { "" } else { PROJECT },
            "{name}"
        );

        let role = store
            .role(PROJECT, &role_id)
            .unwrap()
            .unwrap_or_else(|| panic!("{name} lost the Role"));
        assert_eq!(role.name, "Fixture role", "{name}");
        assert_eq!(role.instructions, "Review the fixture", "{name}");
        assert_eq!(role.handoff_rules, ["Record evidence"], "{name}");
        assert_eq!(
            role.project_root,
            if version < 5 { "" } else { PROJECT },
            "{name}"
        );
        // Step 8 holds every older Role as the rules say.
        let level = if version >= 8 {
            PermissionLevel::Ask
        } else {
            PermissionLevel::AsRules
        };
        assert_eq!(role.permission, level, "{name}");
        // Step 10 reads every older Role as naming no skill.
        let skills: &[&str] = if version >= 10 {
            &["fixture-skill"]
        } else {
            &[]
        };
        assert_eq!(role.skills, skills, "{name}");

        // Step 12 adds the connectors' tables, empty for every older file.
        let integrations = store.integrations().unwrap();
        if version >= 12 {
            assert_eq!(integrations.len(), 1, "{name}");
            assert_eq!(integrations[0].variable, "FIXTURE_TOKEN", "{name}");
            assert!(
                integrations[0].last_test.as_ref().is_some_and(|t| t.ok),
                "{name}"
            );
        } else {
            assert!(integrations.is_empty(), "{name}");
        }

        let gate = store
            .gate("fixture-gate")
            .unwrap()
            .unwrap_or_else(|| panic!("{name} lost the gate"));
        assert_eq!(gate.kind, GateKind::Plan, "{name}");
        assert_eq!(gate.spec_id.as_ref(), Some(&spec_id), "{name}");
        assert_eq!(gate.summary, "Review the fixture plan", "{name}");
        // The historical filing APIs answered the Plan gate when they filed its card.
        let has_plan = version >= 4 || name == "v3-plan.sqlite3";
        assert_eq!(
            gate.answer,
            has_plan.then_some(GateAnswer::Approved),
            "{name}"
        );
        assert_eq!(gate.answered_at.is_some(), has_plan, "{name}");

        // Two builds stamped 6: the pull-request one, and the factory one before the merge
        // that renumbered its tables to 7.
        let has_factory = version >= 7 || name == "v6-factory.sqlite3";
        let has_pull_request = version >= 7 || name == "v6.sqlite3";
        let tasks = store.tasks(&TaskFilter::default()).unwrap();
        assert_eq!(
            tasks.len(),
            2 + usize::from(has_plan) + usize::from(has_factory),
            "{name}"
        );
        for n in 1..=2 {
            let id = format!("task_fixture_{n}");
            let task = tasks
                .iter()
                .find(|task| task.id.as_str() == id)
                .unwrap_or_else(|| panic!("{name} lost {id}"));
            assert_eq!(task.key, format!("FIX-{n}"), "{name}");
            assert_eq!(task.title, format!("Fixture task {n}"), "{name}");
            assert_eq!(task.body, "Preserve the task body", "{name}");
            assert_eq!(task.status, TaskStatus::Backlog, "{name}");
            assert_eq!(task.spec_id.as_ref(), Some(&spec_id), "{name}");
            assert_eq!(task.role_id.as_ref(), Some(&role_id), "{name}");
            assert_eq!(task.project_root, spec.project_root, "{name}");
        }
        for task in &tasks {
            let transitions = store.transitions(&task.id).unwrap();
            assert_eq!(transitions.len(), 1, "{name}: {}", task.id);
            assert_eq!(
                transitions[0].actor,
                MoveActor::Person,
                "{name}: {}",
                task.id
            );
            assert_eq!(transitions[0].to_status, task.status, "{name}: {}", task.id);
        }
        let sql = Connection::open_with_flags(&path, OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap();
        let approvals: i64 = sql
            .query_row("SELECT count(*) FROM plan_approvals", [], |r| r.get(0))
            .unwrap();
        assert_eq!(approvals, i64::from(has_plan), "{name}");
        if has_plan {
            let card = tasks
                .iter()
                .find(|task| task.title == "Fixture filed card")
                .unwrap_or_else(|| panic!("{name} lost the filed card"));
            assert_eq!(card.body, "Preserve the plan body", "{name}");
            assert_eq!(card.role_id.as_ref(), Some(&role_id), "{name}");
            let linked: String = sql
                .query_row(
                    "SELECT plan_id FROM tasks WHERE id = ?1",
                    [card.id.as_str()],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(linked, "fixture-plan", "{name}");
            let (id, project, digest): (String, String, String) = sql
                .query_row(
                    "SELECT id, project_root, task_digest FROM plan_approvals",
                    [],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .unwrap();
            assert_eq!(id, linked, "{name}");
            assert_eq!(project, PROJECT, "{name}");
            // This is the digest the v4 and v5 writers recorded for this card.
            // Step 4 must reconstruct the same digest on the pre-digest v3 fixture.
            assert_eq!(
                digest, "16bab0cbf04cd133a11c5781e3796f37bda9262cf7bf7b7fce6c1ea78bdbddf0",
                "{name}"
            );
        }

        let first = TaskId::from_external("task_fixture_1");
        // Step 8 adds both token columns empty, so every older Task has no limit.
        let tokens = if version >= 8 {
            (Some(100), Some(42))
        } else {
            (None, None)
        };
        assert_eq!(
            store.token_use(&first).unwrap(),
            Some(TokenUse {
                limit: tokens.0,
                used: tokens.1
            }),
            "{name}"
        );
        // Step 9 adds the notes table empty; v9 holds one note waiting and one a person approved.
        let notes = store.notes("/fixture/project").unwrap();
        let states: Vec<_> = notes
            .iter()
            .map(|n| (n.author_name.as_str(), n.state))
            .collect();
        if version >= 9 {
            assert_eq!(notes.len(), 2, "{name}: {states:?}");
            assert!(
                notes.iter().any(|n| n.state == NoteState::Approved),
                "{name}: {states:?}"
            );
            assert!(
                notes.iter().any(|n| n.state == NoteState::Proposed),
                "{name}: {states:?}"
            );
        } else {
            assert!(notes.is_empty(), "{name}: {states:?}");
        }
        if version >= 6 {
            let verdicts = store
                .verdicts(&TaskId::from_external("task_fixture_2"))
                .unwrap_or_else(|err| panic!("{name} cannot read its verdicts: {err}"));
            assert_eq!(verdicts.len(), 1, "{name}");
            assert_eq!(verdicts[0].verdict, Verdict::Approve, "{name}");
            assert_eq!(
                verdicts[0].note.as_deref(),
                Some("Preserve the verdict note"),
                "{name}"
            );
            assert_eq!(
                verdicts[0].head.as_deref(),
                has_pull_request.then_some("fixture-head"),
                "{name}"
            );
            assert_eq!(
                verdicts[0].base.as_deref(),
                (version >= 23).then_some("main"),
                "{name}"
            );
        }
        // Step 13 adds `spec_criterion` empty; v13 holds one criterion linked to C1.
        let criteria = store.criteria(&first).unwrap();
        if version >= 13 {
            assert_eq!(criteria.len(), 1, "{name}");
            assert_eq!(criteria[0].spec_criterion.as_deref(), Some("C1"), "{name}");
        } else {
            assert!(
                criteria.iter().all(|c| c.spec_criterion.is_none()),
                "{name}"
            );
        }
        // Step 14 adds the host columns empty; v14 records the first Task on a host.
        assert_eq!(
            store.remote_run(&first).unwrap().map(|run| run.alias),
            (version >= 14).then(|| "fixture-host".to_string()),
            "{name}"
        );
        // Step 15 adds the routes table empty; v15 holds one rated window route on the first Task.
        let routes = store.routes().unwrap();
        if version >= 15 {
            assert_eq!(routes.len(), 1, "{name}");
            assert_eq!(routes[0].rule, "rule:fixture", "{name}");
            assert_eq!(routes[0].task_id.as_ref(), Some(&first), "{name}");
            assert_eq!(
                routes[0].rating,
                Some(tervin_work::RouteRating::Good),
                "{name}"
            );
        } else {
            assert!(routes.is_empty(), "{name}");
        }
        // Step 16 adds the decision record empty; v16 holds one spec-kit answer.
        let decided = store
            .decisions_from(PROJECT, DecisionSource::SpeckitMarker)
            .unwrap();
        assert_eq!(
            decided
                .iter()
                .map(|d| d.answer.as_str())
                .collect::<Vec<_>>(),
            if version >= 16 {
                vec!["The disk one"]
            } else {
                vec![]
            },
            "{name}"
        );
        // Step 17 adds the comments table empty; v17 holds one comment on the first Task.
        let comments = store.line_comments(&first).unwrap();
        assert_eq!(
            comments.iter().map(|c| c.text.as_str()).collect::<Vec<_>>(),
            if version >= 17 {
                vec!["Fixture comment"]
            } else {
                vec![]
            },
            "{name}"
        );
        // Step 18 adds the arena tables empty; v18 holds one open arena on the first Task.
        let arena = store.arena(&first).unwrap();
        assert_eq!(
            arena
                .iter()
                .flat_map(|arena| &arena.lanes)
                .map(|lane| (lane.letter.as_str(), lane.port))
                .collect::<Vec<_>>(),
            if version >= 18 {
                vec![("a", Some(49200)), ("b", Some(49201))]
            } else {
                vec![]
            },
            "{name}"
        );
        // Step 22 adds who a handoff arena took its Task from, which nobody is in an older file.
        if version >= 18 {
            let from: Option<String> = Connection::open(&path)
                .unwrap()
                .query_row("SELECT from_thread FROM arenas", [], |row| row.get(0))
                .unwrap();
            let expected = (version >= 22).then_some("thread_fixture_maker");
            assert_eq!(from.as_deref(), expected, "{name}");
        }
        // Step 24 adds the opinions table empty; v24 holds one on the first Task's arena.
        let opinions = store.arena_opinions(&first).unwrap();
        assert_eq!(
            opinions
                .iter()
                .map(|o| (o.answer.as_deref(), o.shown[0].letter.as_str()))
                .collect::<Vec<_>>(),
            if version >= 24 {
                vec![(Some("Fixture opinion"), "a")]
            } else {
                vec![]
            },
            "{name}"
        );
        // Step 19 adds the routines' tables empty; v19 holds one routine that fired once.
        let routines = store.routines(PROJECT).unwrap();
        if version >= 19 {
            assert_eq!(routines.len(), 1, "{name}");
            assert_eq!(routines[0].name, "Fixture routine", "{name}");
            let fire = store.newest_fire(&routines[0].id).unwrap().unwrap();
            assert_eq!(fire.fire_key, "2026-11-17", "{name}");
            assert_eq!(
                fire.tasks[0].reason.as_deref(),
                Some("Fixture refusal"),
                "{name}"
            );
        } else {
            assert!(routines.is_empty(), "{name}");
        }
        // Step 20 adds the merge queue empty; v20 holds the first Task's approval, stopped.
        let queue = store.merge_queue(PROJECT).unwrap();
        assert_eq!(
            queue
                .iter()
                .map(|row| (row.task_id.as_str(), row.state, row.target.as_str()))
                .collect::<Vec<_>>(),
            if version >= 20 {
                vec![(first.as_str(), MergeState::Stopped, "main")]
            } else {
                vec![]
            },
            "{name}"
        );
        // Step 23 adds what each approval was shown against, which an older file does not say.
        assert_eq!(
            queue.first().and_then(|row| row.base.as_deref()),
            (version >= 23).then_some("fixture-base"),
            "{name}"
        );
        // Step 25 says who asked a question; every older one was read from a file.
        let questions = store.questions(&spec_id).unwrap();
        let raised: Vec<_> = questions
            .iter()
            .filter(|q| q.source == DecisionSource::Orbit)
            .map(|q| (q.text.as_str(), q.detail.as_deref(), q.task_id.clone()))
            .collect();
        assert_eq!(
            raised,
            if version >= 25 {
                vec![("Which cache?", Some("{}"), Some(first.clone()))]
            } else {
                vec![]
            },
            "{name}"
        );
        // Step 21 adds the findings table empty; v21 holds one candidate on the first Task.
        let findings = store.findings(&first).unwrap();
        assert_eq!(
            findings
                .iter()
                .map(|f| (f.finding.text.as_str(), f.state))
                .collect::<Vec<_>>(),
            if version >= 21 {
                vec![("Fixture finding", FindingState::Candidate)]
            } else {
                vec![]
            },
            "{name}"
        );
        // Step 26 adds the sets table empty; v26 holds the first two Tasks in one set.
        let sets = store.merge_sets(PROJECT).unwrap();
        assert_eq!(
            sets.iter().map(|set| set.tasks.len()).collect::<Vec<_>>(),
            if version >= 26 { vec![2] } else { vec![] },
            "{name}"
        );
        // Step 11 adds the issues table empty; v11 holds one closed issue on the first Task.
        assert_eq!(
            store.issue(&first).unwrap(),
            (version >= 11).then(|| TaskIssue {
                number: 9,
                url: "https://github.com/fixture/project/issues/9".into(),
                closed: true,
            }),
            "{name}"
        );
        assert_eq!(
            store.pull_request(&first).unwrap(),
            has_pull_request.then(|| TaskPullRequest {
                number: 7,
                url: "https://github.com/fixture/project/pull/7".into(),
                state: PullRequestState::Open,
            }),
            "{name}"
        );
        if has_factory {
            assert_eq!(
                store.project_gates(PROJECT).unwrap(),
                [ProjectGate {
                    name: "Fixture check".into(),
                    command: "cargo test".into(),
                }],
                "{name}"
            );
            let gates = store.task_gates(&first).unwrap();
            assert_eq!(gates.len(), 1, "{name}");
            assert_eq!(gates[0].result, GateResult::Pass, "{name}");
            assert_eq!(gates[0].output, "ok", "{name}");
            let imported = store.speckit_tasks(PROJECT).unwrap();
            assert_eq!(imported.len(), 1, "{name}");
            assert_eq!(imported[0].feature, "001-fixture", "{name}");
            assert_eq!(imported[0].t_id, "T001", "{name}");
            let task = tasks
                .iter()
                .find(|task| task.id == imported[0].task_id)
                .unwrap_or_else(|| panic!("{name} lost the imported task"));
            assert_eq!(task.title, "Fixture imported task", "{name}");
        }
    }
}

#[test]
fn no_fixture_on_disk_is_written_by_this_test() {
    for &(version, name) in FIXTURES {
        let digest = || {
            Sha256::digest(
                fs::read(fixture(name)).unwrap_or_else(|err| panic!("read {name}: {err}")),
            )
        };
        let before = digest();
        drop(open_copy(version, name));
        assert_eq!(digest(), before, "{name}");
    }
}
