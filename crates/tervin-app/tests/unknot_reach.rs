//! Spec 021 US1 and US3: Tervin's reads of Unknot's map, against the real `unknot` on a real
//! repository (see `support/unknot_fixture.rs` for the fixture and the times it was measured at).

#[path = "support/unknot_fixture.rs"]
mod fixture;

use std::path::Path;

use fixture::{git, mapped_fixture, setup};
use tervin_app::unknot;

#[test]
fn the_reach_of_an_imported_file_names_its_importer_with_unknots_provenance() {
    let Some(f) = mapped_fixture() else { return };
    let reach = unknot::reach(&f.root(), &[], "./b.ts", None).unwrap();
    assert!(!reach.outside_map);
    assert_eq!(reach.path, "b.ts");
    assert_eq!(reach.importers, ["module:a.ts"]);
    assert!(
        reach.expanded.is_none(),
        "provenance is read on a click, not on open"
    );

    let opened = unknot::reach(&f.root(), &[], "./b.ts", Some("module:a.ts")).unwrap();
    let expanded = opened.expanded.expect("the importer was opened");
    let provenance = expanded.provenance.expect("Unknot holds the node");
    assert!(
        provenance.iter().any(|p| p.source_ref == "a.ts:1"),
        "{provenance:?}"
    );
}

#[test]
fn a_second_commit_makes_the_map_stale_and_names_both_commits() {
    let Some(f) = mapped_fixture() else { return };
    let root = f.root();
    let first = git(&root, &["rev-parse", "HEAD"]);
    std::fs::write(root.join("c.ts"), "export const c = 2;\n").unwrap();
    git(&root, &["add", "."]);
    git(&root, &["commit", "-q", "-m", "two"]);
    let second = git(&root, &["rev-parse", "HEAD"]);
    let status = unknot::status(&root).unwrap();
    assert!(status.map.stale);
    assert_eq!(status.map.mapped_commit.as_deref(), Some(first.as_str()));
    assert_eq!(status.map.head.as_deref(), Some(second.as_str()));
    // Its rows still draw, labelled stale by the header they carry.
    let reach = unknot::reach(&root, &[], "b.ts", None).unwrap();
    assert!(reach.map.stale);
    assert_eq!(reach.importers, ["module:a.ts"]);
}

#[test]
fn the_version_comes_from_unknot_version_and_not_from_status() {
    let Some(f) = mapped_fixture() else { return };
    let out = std::process::Command::new(&f.unknot)
        .arg("--version")
        .output()
        .unwrap();
    let version = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let status = unknot::status(&f.root()).unwrap();
    assert_eq!(status.map.version, version);
    let said = setup(&f.unknot, &f.root(), &["status", "--json"]);
    assert!(
        !said.contains(&format!("\"{version}\"")),
        "status carries a version now"
    );
}

#[test]
fn a_project_without_dot_unknot_answers_not_initialized_and_no_rows() {
    if fixture::unknot().is_none() {
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    git(&root, &["init", "-q"]);
    let refused = unknot::reach(&root, &[], "b.ts", None).unwrap_err();
    assert_eq!(refused.code, "unknot_not_initialized");
    assert_eq!(
        refused.message,
        "no Unknot map for this project; `unknot map` builds one"
    );
    assert!(
        !root.join(".unknot").exists(),
        "Tervin made Unknot's directory"
    );
}

#[test]
fn a_path_the_map_does_not_hold_is_said_to_be_outside_the_map() {
    let Some(f) = mapped_fixture() else { return };
    let reach = unknot::reach(&f.root(), &[], "nowhere.ts", None).unwrap();
    assert!(reach.outside_map);
    assert!(reach.importers.is_empty());
}

#[test]
fn a_project_inside_another_unknot_project_is_not_initialized() {
    let Some(f) = mapped_fixture() else { return };
    // Its own repository, with no `.unknot/`, inside a mapped one: Unknot would answer about the
    // project above it.
    let nested = f.root().join("nested");
    std::fs::create_dir(&nested).unwrap();
    git(&nested, &["init", "-q"]);
    assert_eq!(
        unknot::status(&nested).unwrap_err().code,
        "unknot_not_initialized"
    );
    assert_eq!(
        unknot::reach(&nested, &[], "b.ts", None).unwrap_err().code,
        "unknot_not_initialized"
    );
}

#[test]
fn a_path_named_like_a_mapped_file_elsewhere_is_outside_the_map() {
    let Some(f) = mapped_fixture() else { return };
    let root = f.root();
    std::fs::create_dir(root.join("src")).unwrap();
    std::fs::write(root.join("src/c.ts"), "export const c = 1;\n").unwrap();
    std::fs::write(root.join("d.ts"), "import \"./src/c.ts\";\n").unwrap();
    git(&root, &["add", "."]);
    git(&root, &["commit", "-q", "-m", "nested"]);
    setup(&f.unknot, &root, &["map"]);
    // `c.ts` is not at the root; Unknot would answer with `src/c.ts`'s importers.
    let reach = unknot::reach(&root, &[], "c.ts", None).unwrap();
    assert!(reach.outside_map, "{reach:?}");
    assert!(reach.importers.is_empty());
    let held = unknot::reach(&root, &[], "src/c.ts", None).unwrap();
    assert_eq!(held.importers, ["module:d.ts"]);
}

#[test]
fn a_node_miss_printed_as_text_is_read_as_absent_and_not_as_a_parse_error() {
    let Some(f) = mapped_fixture() else { return };
    // The importer's node removed from the map's answers is not reachable on a real map, so the
    // miss is asked of `graph node` directly through the importer check: an id Unknot did not
    // list is refused before any spawn, and a listed one Unknot no longer holds reads as absent.
    let refused = unknot::reach(&f.root(), &[], "b.ts", Some("module:zz.ts")).unwrap_err();
    assert_eq!(refused.code, "unknot_bad_id");
    let absent = unknot::node_provenance_for_tests(&f.root(), "module:zz.ts").unwrap();
    assert_eq!(
        absent, None,
        "a node Unknot does not hold is absent, not an error"
    );
}

#[test]
fn edges_cut_by_the_limit_are_counted_as_cut() {
    let Some(f) = mapped_fixture() else { return };
    // Fifty-five importers of one file is past Unknot's default `--limit` of 50 edges.
    let root = f.root();
    for i in 0..55 {
        std::fs::write(root.join(format!("i{i}.ts")), "import \"./b.ts\";\n").unwrap();
    }
    git(&root, &["add", "."]);
    git(&root, &["commit", "-q", "-m", "many"]);
    setup(&f.unknot, &root, &["map"]);
    let reach = unknot::reach(&root, &[], "b.ts", None).unwrap();
    assert!(
        reach.cut,
        "{} shown of {}",
        reach.importers.len(),
        reach.edge_count
    );
    assert!(reach.edge_count > reach.importers.len() as u64);
}

#[test]
fn a_node_cap_is_counted_as_cut() {
    let cut = unknot::reach_from_answer_for_tests(
        r#"{"roots":["module:b.ts"],"depth":1,"nodes":[],"edges":[{"type":"IMPORTS","from":"module:a.ts","to":"module:b.ts"}],"edge_count":1,"capped":true}"#,
    );
    assert!(cut.cut);
    assert_eq!(cut.importers, ["module:a.ts"]);
}

#[test]
fn a_hub_rank_is_given_only_for_a_path_in_the_hubs_list() {
    let Some(f) = mapped_fixture() else { return };
    let imported = unknot::reach(&f.root(), &[], "b.ts", None).unwrap();
    let hub = imported.hub.expect("b.ts is the one IMPORTS fan-in hub");
    assert_eq!((hub.rank, hub.edge_type.as_str()), (1, "IMPORTS"));
    let importer = unknot::reach(&f.root(), &[], "a.ts", None).unwrap();
    assert_eq!(importer.hub, None);
}

#[test]
fn a_read_that_outlives_the_bound_says_it_did_not_answer_and_a_spawn_failure_says_it_could_not_start(
) {
    let dir = tempfile::tempdir().unwrap();
    let slow = dir.path().join("slow");
    std::fs::write(&slow, "#!/bin/sh\nexec /bin/sleep 5\n").unwrap();
    let broken = dir.path().join("broken");
    std::fs::write(&broken, "not a program").unwrap();
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(&slow, std::fs::Permissions::from_mode(0o755)).unwrap();
    std::fs::set_permissions(&broken, std::fs::Permissions::from_mode(0o644)).unwrap();
    let late =
        unknot::status_with_for_tests(&slow, dir.path(), std::time::Duration::from_millis(200))
            .unwrap_err();
    assert_eq!(late.code, "unknot_timed_out");
    assert!(late.message.contains("did not answer"), "{}", late.message);
    let unstarted =
        unknot::status_with_for_tests(&broken, dir.path(), std::time::Duration::from_secs(5))
            .unwrap_err();
    assert_eq!(unstarted.code, "unknot_not_started");
    assert!(
        unstarted.message.contains("could not be started"),
        "{}",
        unstarted.message
    );
}

#[test]
fn the_unknot_module_names_no_verb_outside_its_table() {
    let source =
        std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("src/unknot.rs"))
            .unwrap();
    // The verbs spawned: every literal list handed to `run` or `json`.
    let code = source.split("#[cfg(test)]").next().unwrap();
    for refused in [
        "accept", "reject", "approve", "attest", "keys", "config", "run", "apply", "verify",
        "rollback", "lane", "gc", "cli", "backup", "daemon", "policy", "exec", "map", "init",
    ] {
        assert!(
            !code.contains(&format!("&[\"{refused}\""))
                && !code.contains(&format!("\"{refused}\"]")),
            "unknot.rs spawns `{refused}`"
        );
    }
    assert!(
        !code.contains("&[\"plan\"]"),
        "unknot.rs spawns `plan` without `show`"
    );
    for verb in unknot::VERBS {
        assert!(
            !["accept", "approve", "apply", "map", "init"].contains(&verb[0]),
            "{verb:?}"
        );
    }
}

#[test]
fn unknot_architecture_reads_hubs_and_cycles_and_starts_no_run() {
    let Some(f) = mapped_fixture() else { return };
    let root = f.root();
    let runs = || {
        std::fs::read_dir(root.join(".unknot/runs"))
            .map(|d| d.count())
            .unwrap_or(0)
    };
    let events = || setup(&f.unknot, &root, &["status", "--json"]);
    let (before, said) = (runs(), events());
    let read = unknot::architecture(&root).unwrap();
    assert_eq!(read.edge_type, "IMPORTS");
    assert_eq!(read.hubs[0].id, "module:b.ts");
    assert!(read.cycles.is_empty(), "{:?}", read.cycles);
    assert_eq!(runs(), before, "a new directory under .unknot/runs/");
    assert_eq!(events(), said, "the read changed Unknot's status");
}

#[test]
fn explain_returns_unknots_ten_answers_in_unknots_order_and_keeps_alternatives() {
    let Some(f) = mapped_fixture() else { return };
    let diagnosis = unknot::diagnose(&f.root()).unwrap();
    let finding = &diagnosis.findings[0];
    let explained = unknot::explain(&f.root(), &finding.id).unwrap();
    let keys: Vec<_> = explained.answers.iter().map(|a| a.key.as_str()).collect();
    assert_eq!(keys.len(), 10, "{keys:?}");
    assert_eq!(keys[0], "1_what");
    assert_eq!(keys[1], "2_evidence");
    assert_eq!(keys[9], "10_uncertainty");
    let alternatives = explained.alternatives.to_string();
    assert!(alternatives.contains("\"retain\""), "{alternatives}");
}

/// Run `unknot` in `dir` on a terminal of its own, as an agent's shell can, with the marker Tervin
/// gives a Thread and no other. Its exit and everything it printed.
fn unknot_on_a_terminal(unknot: &Path, dir: &Path, args: &[&str]) -> (Option<i32>, String) {
    use std::io::Read as _;
    use std::os::fd::{FromRawFd as _, OwnedFd};
    let (mut ours, mut theirs) = (0, 0);
    // SAFETY: fills two descriptors; the name, the settings and the size are optional.
    let opened = unsafe {
        libc::openpty(
            &raw mut ours,
            &raw mut theirs,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        )
    };
    assert_eq!(opened, 0);
    // SAFETY: both were just opened and are owned here from now on.
    let (ours, theirs) = unsafe { (OwnedFd::from_raw_fd(ours), OwnedFd::from_raw_fd(theirs)) };
    let mut child = std::process::Command::new(unknot)
        .args(args)
        .current_dir(dir)
        .env("TERVIN_AGENT", "codex")
        .env_remove("CLAUDECODE")
        .env_remove("CLAUDE_CODE_ENTRYPOINT")
        .stdin(theirs.try_clone().unwrap())
        .stdout(theirs.try_clone().unwrap())
        .stderr(theirs)
        .spawn()
        .unwrap();
    // Read while it runs, or a long answer would fill the terminal and hold it. The end of a
    // terminal is an error on some systems and no bytes on others.
    let reader = std::thread::spawn(move || {
        let (mut from, mut said, mut chunk) = (std::fs::File::from(ours), Vec::new(), [0; 4096]);
        while let Ok(n @ 1..) = from.read(&mut chunk) {
            said.extend_from_slice(&chunk[..n]);
        }
        String::from_utf8_lossy(&said).into_owned()
    });
    let exit = child.wait().unwrap().code();
    (exit, reader.join().unwrap())
}

#[test]
fn unknot_refuses_accept_from_a_launched_threads_environment() {
    // Spec 021 T017, SC-001. Always with the marker set, and with a rationale too short for a
    // person's: an Unknot that takes this for a person refuses that, and accepts nothing.
    let Some(f) = mapped_fixture() else { return };
    let root = f.root();
    let finding = unknot::diagnose(&root).unwrap().findings[0].id.clone();
    let accept = ["accept", &finding, "--rationale", "x", "--json"];
    let before = setup(&f.unknot, &root, &["status", "--json"]);
    let (exit, said) = unknot_on_a_terminal(&f.unknot, &root, &accept);
    let after = setup(&f.unknot, &root, &["status", "--json"]);
    assert_eq!(before, after, "a decision was recorded: {said}");
    // The last release without it. The change itself still calls itself 0.5.1, so only a newer
    // Unknot that takes the Thread for a person is known to be a fault and not an old one.
    let version = setup(&f.unknot, &root, &["--version"]);
    let numbers = version.trim().split('.').map(|n| n.parse::<u32>().ok());
    let may_be_old = numbers
        .collect::<Option<Vec<_>>>()
        .is_some_and(|v| v <= vec![0, 5, 1]);
    if may_be_old && exit == Some(1) && said.contains("UK_SCHEMA_INVALID") {
        eprintln!(
            "skipped: this unknot does not read TERVIN_AGENT (its pull request 658), so it took \
             the Thread's shell for a person"
        );
        return;
    }
    assert_eq!(exit, Some(3), "{said}");
    let json = &said[said.find('{').expect("no JSON")..=said.rfind('}').expect("no JSON")];
    let answer: serde_json::Value = serde_json::from_str(json).unwrap();
    assert_eq!(answer["error"]["code"], "UK_POLICY_DENIED", "{said}");
    assert_eq!(
        answer["error"]["details"]["policy"], "decision.human_only",
        "{said}"
    );
}

#[test]
fn diagnose_records_a_run_and_returns_ranked_findings() {
    let Some(f) = mapped_fixture() else { return };
    let before = setup(&f.unknot, &f.root(), &["status", "--json"]);
    let diagnosis = unknot::diagnose(&f.root()).unwrap();
    assert!(!diagnosis.findings.is_empty());
    let first = &diagnosis.findings[0];
    assert!(first.id.starts_with("F-"), "{first:?}");
    assert!(first.priority.is_some());
    assert!(!first.evidence.is_empty());
    let after = setup(&f.unknot, &f.root(), &["status", "--json"]);
    assert_ne!(before, after, "diagnose recorded nothing in .unknot/");
}

#[test]
fn diagnose_is_spawned_only_by_unknot_diagnose() {
    let source =
        std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("src/unknot.rs"))
            .unwrap();
    let code = source.split("#[cfg(test)]").next().unwrap();
    let spawns: Vec<_> = code.match_indices("&[\"diagnose\"]").collect();
    // Once in VERBS, once in `diagnose`.
    assert_eq!(spawns.len(), 2, "{spawns:?}");
    let in_diagnose = code.find("pub fn diagnose(").unwrap();
    let next = code[in_diagnose + 1..].find("\npub fn ").unwrap() + in_diagnose;
    assert!(code[in_diagnose..next].contains("&[\"diagnose\"]"));
    let commands =
        std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("src/commands.rs"))
            .unwrap();
    assert_eq!(
        commands.matches("unknot::diagnose(").count(),
        1,
        "only the unknot_diagnose command calls it"
    );
}
