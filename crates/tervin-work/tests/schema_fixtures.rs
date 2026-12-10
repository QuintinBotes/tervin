use rusqlite::{Connection, OpenFlags};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use tempfile::TempDir;
use tervin_core::{GateKind, RoleId, SpecId};
use tervin_work::{GateAnswer, MoveActor, Store, TaskFilter, TaskStatus};

const FIXTURES: &[(i64, &str)] = &[
    (1, "v1.sqlite3"),
    (2, "v2.sqlite3"),
    (3, "v3.sqlite3"),
    (3, "v3-plan.sqlite3"),
    (4, "v4.sqlite3"),
    (5, "v5.sqlite3"),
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

        let tasks = store.tasks(&TaskFilter::default()).unwrap();
        assert_eq!(tasks.len(), if has_plan { 3 } else { 2 }, "{name}");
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
