//! Spec 021 US4: an Unknot campaign becomes a Spec and its slices proposed Tasks; a proof bundle
//! is read in Review and recorded once in the ledger. Against the real `unknot` (see
//! `support/unknot_fixture.rs`), except the bundle: one exists only after a person signs `unknot
//! approve` at a terminal, so the real one is read only when `TERVIN_UNKNOT_BUNDLE` names it, and
//! the rest read a bundle laid out as Unknot 0.5.1's `runtime/verify/bundle.mjs` writes one.

#[path = "support/unknot_fixture.rs"]
mod fixture;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use fixture::planned_fixture;
use tervin_app::unknot;
use tervin_app::work::{
    approve_plan_gate, list_specs, project_key, write_campaign_spec, ProposedTask,
};

fn board() -> tervin_work::Store {
    tervin_work::Store::open_in_memory().unwrap()
}

/// Every file under `.unknot/` with its bytes, the store's own `-wal` and `-shm` left out.
fn unknot_tree(root: &Path) -> BTreeMap<PathBuf, Vec<u8>> {
    let mut out = BTreeMap::new();
    let mut stack = vec![root.join(".unknot")];
    while let Some(dir) = stack.pop() {
        for entry in std::fs::read_dir(&dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                stack.push(path);
            } else if path.extension().is_some_and(|e| e == "db") {
                // Seen on 2026-12-17 (unknot 0.5.1): every Unknot process, a read included,
                // checkpoints the store's WAL into `unknot.db` as it closes, so its bytes change
                // with no row changed; and `graph hubs` caches its answer in Unknot's own `meta`
                // row `graph:hubs:all`. Both are Unknot's process keeping its store. Its other
                // rows are compared, in sorted order, through `sqlite3 .dump`.
                let dump = std::process::Command::new("/usr/bin/sqlite3")
                    .arg(&path)
                    .arg(".dump")
                    .output()
                    .unwrap();
                assert!(dump.status.success());
                let text = String::from_utf8(dump.stdout).unwrap();
                let mut rows: Vec<&str> = text
                    .lines()
                    .filter(|l| !l.starts_with("INSERT INTO meta VALUES('graph:hubs:"))
                    .collect();
                rows.sort();
                out.insert(path.clone(), rows.join("\n").into_bytes());
            } else if !path.to_string_lossy().ends_with("-wal")
                && !path.to_string_lossy().ends_with("-shm")
            {
                out.insert(path.clone(), std::fs::read(&path).unwrap());
            }
        }
    }
    out
}

#[test]
fn a_campaign_becomes_a_spec_file_that_spec_list_adopts() {
    let Some((f, id)) = planned_fixture() else {
        return;
    };
    let root = f.root();
    let board = board();
    let campaign = unknot::campaign(&root, &id).unwrap();
    let spec = write_campaign_spec(&board, &root, &campaign).unwrap();
    assert_eq!(spec.slug, id);
    assert_eq!(spec.title, "Simplify the fixture");
    let text =
        std::fs::read_to_string(root.join(".tervin/specs").join(format!("{id}.md"))).unwrap();
    for part in [
        "Simplify the fixture",
        "## Selected",
        "## Alternatives",
        "retain_and_document",
        "## Rationale",
    ] {
        assert!(text.contains(part), "{part:?} is not in\n{text}");
    }
    assert!(list_specs(&board, &root)
        .unwrap()
        .iter()
        .any(|s| s.slug == id));
}

#[test]
fn an_existing_spec_file_is_refused_naming_it_and_nothing_is_written() {
    let Some((f, id)) = planned_fixture() else {
        return;
    };
    let root = f.root();
    let path = root.join(".tervin/specs").join(format!("{id}.md"));
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(&path, "the person's own\n").unwrap();
    let campaign = unknot::campaign(&root, &id).unwrap();
    let refused = write_campaign_spec(&board(), &root, &campaign).unwrap_err();
    assert_eq!(refused.code, "already_exists");
    assert!(
        refused.message.contains(&format!("{id}.md")),
        "{}",
        refused.message
    );
    assert_eq!(
        std::fs::read_to_string(&path).unwrap(),
        "the person's own\n"
    );
}

#[test]
fn a_spec_row_the_board_still_holds_is_refused_and_lends_the_campaign_nothing() {
    let Some((f, id)) = planned_fixture() else {
        return;
    };
    let root = f.root();
    let board = board();
    let campaign = unknot::campaign(&root, &id).unwrap();
    write_campaign_spec(&board, &root, &campaign).unwrap();
    // The file goes (a branch switch, a delete); the board's row, and any approval on it, stays.
    let path = root.join(".tervin/specs").join(format!("{id}.md"));
    std::fs::remove_file(&path).unwrap();
    let refused = write_campaign_spec(&board, &root, &campaign).unwrap_err();
    assert_eq!(refused.code, "already_exists");
    assert!(
        refused.message.contains(&format!("{id}.md")),
        "{}",
        refused.message
    );
    assert!(!path.exists(), "a file was written under the old row");
}

#[test]
fn a_bundle_whose_obligations_all_pass_as_unknot_spells_it_is_sealed_ok() {
    let dir = tempfile::tempdir().unwrap();
    let run = bundle_at(dir.path(), "R-7", "UK-0002");
    std::fs::write(
        run.join("verification.json"),
        r#"{"obligations":[{"id":"PO-1","kind":"tests","status":"pass","evidence":"E-1","human":false,"description":"d"}]}"#,
    )
    .unwrap();
    let ledger = ledger();
    unknot::bundle(dir.path(), &ledger, "UK-0002").unwrap();
    assert_eq!(
        ledger.all_runs().unwrap()[0].run.outcome,
        block_engine::run::Outcome::Ok
    );
}

#[test]
fn two_spellings_of_one_project_record_one_bundle_once() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("project");
    std::fs::create_dir(&root).unwrap();
    bundle_at(&root, "R-7", "UK-0002");
    let alias = dir.path().join("alias");
    std::os::unix::fs::symlink(&root, &alias).unwrap();
    let ledger = ledger();
    assert!(unknot::bundle(&root, &ledger, "UK-0002").unwrap().recorded);
    assert!(!unknot::bundle(&alias, &ledger, "UK-0002").unwrap().recorded);
    assert_eq!(ledger.all_runs().unwrap().len(), 1);
}

#[test]
fn the_proposed_tasks_are_one_per_slice_titled_with_the_slice_id() {
    let Some((f, id)) = planned_fixture() else {
        return;
    };
    let campaign = unknot::campaign(&f.root(), &id).unwrap();
    let titles: Vec<_> = campaign.proposed.iter().map(|p| p.title.as_str()).collect();
    assert_eq!(titles, ["UK-0001: Inline b", "UK-0002: Remove a"]);
    assert_eq!(campaign.slices.len(), 2);
    assert!(campaign
        .slices
        .iter()
        .all(|s| s.state == "AWAITING_APPROVAL"));
}

#[test]
fn filing_them_uses_plan_id_unknot_cmp_and_each_body_names_its_slice() {
    let Some((f, id)) = planned_fixture() else {
        return;
    };
    let root = f.root();
    let campaign = unknot::campaign(&root, &id).unwrap();
    assert_eq!(campaign.plan_id, format!("unknot:{id}"));
    let board = board();
    let tasks: Vec<ProposedTask> = campaign
        .proposed
        .iter()
        .map(|p| {
            serde_json::from_value(serde_json::json!({"title": p.title, "body": p.body})).unwrap()
        })
        .collect();
    let filed =
        approve_plan_gate(&board, &project_key(&root), &campaign.plan_id, None, &tasks).unwrap();
    assert_eq!(filed.created.len(), 2);
    for (card, slice) in filed.created.iter().zip(["UK-0001", "UK-0002"]) {
        assert_eq!(
            unknot::slice_of(&card.task.body),
            Some((slice.to_string(), id.clone())),
            "{:?}",
            card.task.body
        );
    }
    let again =
        approve_plan_gate(&board, &project_key(&root), &campaign.plan_id, None, &tasks).unwrap();
    assert!(
        again.replayed,
        "a second approval of one campaign filed it twice"
    );
}

#[test]
fn each_task_key_is_minted_by_the_board_and_never_the_slice_id() {
    let Some((f, id)) = planned_fixture() else {
        return;
    };
    let root = f.root();
    let campaign = unknot::campaign(&root, &id).unwrap();
    let tasks: Vec<ProposedTask> = campaign
        .proposed
        .iter()
        .map(|p| {
            serde_json::from_value(serde_json::json!({"title": p.title, "body": p.body})).unwrap()
        })
        .collect();
    let filed = approve_plan_gate(
        &board(),
        &project_key(&root),
        &campaign.plan_id,
        None,
        &tasks,
    )
    .unwrap();
    for card in &filed.created {
        assert!(!card.task.key.starts_with("UK-"), "{}", card.task.key);
    }
}

#[test]
fn tervin_writes_nothing_under_dot_unknot() {
    let Some((f, id)) = planned_fixture() else {
        return;
    };
    let root = f.root();
    let before = unknot_tree(&root);
    let board = board();
    let _ = unknot::status(&root).unwrap();
    let _ = unknot::reach(&root, &[], "b.ts", Some("module:a.ts")).unwrap();
    let _ = unknot::architecture(&root).unwrap();
    let campaign = unknot::campaign(&root, &id).unwrap();
    write_campaign_spec(&board, &root, &campaign).unwrap();
    let after = unknot_tree(&root);
    let changed: Vec<_> = before
        .keys()
        .chain(after.keys())
        .filter(|path| before.get(*path) != after.get(*path))
        .map(|path| path.strip_prefix(&root).unwrap().display().to_string())
        .collect();
    assert_eq!(changed, Vec::<String>::new());
}

#[test]
fn status_leaves_a_run_whose_owner_exited_open() {
    let Some((f, _)) = planned_fixture() else {
        return;
    };
    let root = f.root();
    // The newest finished command run, reopened: its owner process has exited, so a plain
    // `unknot status` would end it as abandoned, a write. `graph`, `plan` and `explain` have no
    // read-only mode and end it too; only `status` can be asked not to.
    let reopen = std::process::Command::new("/usr/bin/sqlite3")
        .arg(root.join(".unknot/state/unknot.db"))
        .arg(
            "UPDATE runs SET ended_at = NULL, outcome = NULL WHERE id = (SELECT id FROM runs \
             WHERE json_extract(owner, '$.kind') = 'process' ORDER BY started_at DESC LIMIT 1); \
             SELECT changes();",
        )
        .output()
        .unwrap();
    assert_eq!(
        String::from_utf8_lossy(&reopen.stdout).trim(),
        "1",
        "{reopen:?}"
    );
    let before = unknot_tree(&root);
    let _ = unknot::status(&root).unwrap();
    assert_eq!(unknot_tree(&root), before);
}

#[test]
fn the_chip_reads_awaiting_approval_per_unknot_and_the_task_status_is_unchanged() {
    let Some((f, id)) = planned_fixture() else {
        return;
    };
    let root = f.root();
    let campaign = unknot::campaign(&root, &id).unwrap();
    let tasks: Vec<ProposedTask> = campaign
        .proposed
        .iter()
        .map(|p| {
            serde_json::from_value(serde_json::json!({"title": p.title, "body": p.body})).unwrap()
        })
        .collect();
    let board = board();
    let filed =
        approve_plan_gate(&board, &project_key(&root), &campaign.plan_id, None, &tasks).unwrap();
    let status_before = filed.created[0].task.status;
    // One `unknot_status` for the whole board; each slice Task joined by its body line.
    let status = unknot::status(&root).unwrap();
    let (slice, _) = unknot::slice_of(&filed.created[0].task.body).unwrap();
    let state = status
        .slices
        .iter()
        .find(|s| s.id == slice)
        .map(|s| s.state.as_str());
    assert_eq!(state, Some("AWAITING_APPROVAL"));
    let card = board.task(&filed.created[0].task.id).unwrap().unwrap();
    assert_eq!(card.status, status_before);
}

// ------------------------------------------------------------------------- the proof bundle

/// A bundle laid out as `emitProofBundle` writes one, for `slice`, under `run`.
fn bundle_at(root: &Path, run: &str, slice: &str) -> PathBuf {
    let dir = root.join(".unknot/runs").join(run);
    std::fs::create_dir_all(&dir).unwrap();
    let put = |name: &str, text: &str| std::fs::write(dir.join(name), text).unwrap();
    put(
        "manifest.json",
        &format!(
            r#"{{"schema_version":"1.0","run_id":"{run}","slice_id":"{slice}","created_at":"2026-12-17T05:00:00.000Z","files":[]}}"#
        ),
    );
    put(
        "diff.patch",
        "diff --git a/a.ts b/a.ts\ndeleted file mode 100644\n",
    );
    put(
        "verification.json",
        r#"{"slice":"UK-0002","obligations":[{"id":"PO-1","kind":"tests","status":"pass","evidence":"E-1","human":false,"description":"the suite passes"},{"id":"PO-2","kind":"review","status":"pending","evidence":null,"human":true,"description":"a person reads the diff"}]}"#,
    );
    put(
        "uncertainties.md",
        "# Residual uncertainty for UK-0002\n\n- none\n",
    );
    put("recovery.md", "# Recovery for UK-0002\n\ngit revert\n");
    dir
}

fn ledger() -> block_engine::Store {
    block_engine::Store::open_in_memory().unwrap()
}

#[test]
fn the_bundle_reads_its_diff_obligations_uncertainties_and_recovery() {
    if let Some(real) = std::env::var_os("TERVIN_UNKNOT_BUNDLE") {
        let real = PathBuf::from(real);
        let manifest: serde_json::Value =
            serde_json::from_slice(&std::fs::read(real.join("manifest.json")).unwrap()).unwrap();
        let root = real.ancestors().nth(3).unwrap();
        let read = unknot::bundle(root, &ledger(), manifest["slice_id"].as_str().unwrap()).unwrap();
        assert!(!read.obligations.is_empty());
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    bundle_at(dir.path(), "R-7", "UK-0002");
    let read = unknot::bundle(dir.path(), &ledger(), "UK-0002").unwrap();
    assert_eq!(read.run_id, "R-7");
    assert_eq!(read.path, ".unknot/runs/R-7");
    assert!(read.diff.contains("deleted file mode"));
    assert_eq!(read.obligations.len(), 2);
    assert_eq!(read.obligations[1].status, "pending");
    assert!(read.obligations[1].human);
    assert!(read.uncertainties.contains("Residual uncertainty"));
    assert!(read.recovery.contains("git revert"));
}

#[test]
fn reading_a_bundle_twice_writes_one_sealed_row() {
    let dir = tempfile::tempdir().unwrap();
    bundle_at(dir.path(), "R-7", "UK-0002");
    let ledger = ledger();
    assert!(
        unknot::bundle(dir.path(), &ledger, "UK-0002")
            .unwrap()
            .recorded
    );
    assert!(
        !unknot::bundle(dir.path(), &ledger, "UK-0002")
            .unwrap()
            .recorded
    );
    assert_eq!(ledger.all_runs().unwrap().len(), 1);
}

#[test]
fn the_row_is_an_external_unknot_actor_with_the_bundle_path_as_intent() {
    let dir = tempfile::tempdir().unwrap();
    bundle_at(dir.path(), "R-7", "UK-0002");
    let ledger = ledger();
    unknot::bundle(dir.path(), &ledger, "UK-0002").unwrap();
    let row = &ledger.all_runs().unwrap()[0].run;
    assert_eq!(
        row.actor,
        block_engine::run::Actor::External {
            tool: "unknot".into()
        }
    );
    assert_eq!(row.intent, ".unknot/runs/R-7");
    assert_eq!(row.gate, block_engine::run::Gate::Observed);
}

#[test]
fn no_bundle_line_reaches_a_test_summary() {
    let dir = tempfile::tempdir().unwrap();
    bundle_at(dir.path(), "R-7", "UK-0002");
    let ledger = ledger();
    let read = unknot::bundle(dir.path(), &ledger, "UK-0002").unwrap();
    let wire = serde_json::to_string(&read).unwrap();
    assert!(
        !wire.contains("passed\":") && !wire.contains("tests_passed"),
        "{wire}"
    );
    let row = &ledger.all_runs().unwrap()[0].run;
    assert_eq!(
        row.block_id, None,
        "a bundle is no Block, and so has no test summary"
    );
    assert_eq!(row.exit_code, None);
}

#[test]
fn a_symlink_inside_the_bundle_is_refused() {
    let dir = tempfile::tempdir().unwrap();
    let run = bundle_at(dir.path(), "R-7", "UK-0002");
    let outside = dir.path().join("secret.txt");
    std::fs::write(&outside, "not Unknot's").unwrap();
    std::fs::remove_file(run.join("recovery.md")).unwrap();
    std::os::unix::fs::symlink(&outside, run.join("recovery.md")).unwrap();
    let ledger = ledger();
    let refused = unknot::bundle(dir.path(), &ledger, "UK-0002").unwrap_err();
    assert_eq!(refused.code, "unknot_bundle_refused");
    assert!(
        ledger.all_runs().unwrap().is_empty(),
        "a refused bundle was recorded"
    );
    // A linked run directory is not read either.
    let elsewhere = tempfile::tempdir().unwrap();
    bundle_at(elsewhere.path(), "R-9", "UK-0003");
    std::os::unix::fs::symlink(
        elsewhere.path().join(".unknot/runs/R-9"),
        dir.path().join(".unknot/runs/R-9"),
    )
    .unwrap();
    assert_eq!(
        unknot::bundle(dir.path(), &ledger, "UK-0003")
            .unwrap_err()
            .code,
        "unknot_no_bundle"
    );
}
