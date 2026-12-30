//! `warden gate` read through `tervin_app::warden`, against the real Warden CLI over
//! `fixtures/warden/ctrf/` (spec 019 US2, T012).
//! Each test returns early, naming the path looked at, where there is no CLI.

use std::path::{Path, PathBuf};
use std::process::Command;

use tervin_app::warden::{node, resolve_cli, Cli, GateDecision, Warden};

const FIXTURES: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/warden");

/// The CLI by the script's rule from this checkout's root, or `None` after naming the path
/// looked at, so a machine without Warden skips rather than fails.
fn cli() -> Option<PathBuf> {
    // Canonical, because the sibling rule takes the parent and `..` has none to take.
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .unwrap();
    match resolve_cli(std::env::var_os("WARDEN_CLI").as_deref(), &root) {
        Cli::Found(path) => Some(path),
        Cli::Absent(path) => {
            eprintln!("skipped: no Warden CLI at {}", path.display());
            None
        }
    }
}

/// A project with a directory of the named fixtures.
fn reports(names: &[&str]) -> (tempfile::TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let ctrf = dir.path().join("ctrf");
    std::fs::create_dir(&ctrf).unwrap();
    for name in names {
        std::fs::copy(
            format!("{FIXTURES}/ctrf/{name}.json"),
            ctrf.join(name).with_extension("json"),
        )
        .unwrap();
    }
    (dir, ctrf)
}

fn decide(cli: &Path, names: &[&str]) -> GateDecision {
    let (project, ctrf) = reports(names);
    Warden::found(Some(cli.as_os_str()), project.path(), None, node)
        .unwrap_or_else(|why| panic!("{why}"))
        .gate(&ctrf)
        .unwrap()
}

#[test]
fn one_failing_result_reads_block_with_wardens_reason() {
    let Some(cli) = cli() else { return };
    let gate = decide(&cli, &["passed", "failed"]);
    assert_eq!(gate.decision, "BLOCK");
    assert_eq!(gate.reason, "1 test(s) failed");
    assert!(!gate.lets_through());
}

#[test]
fn all_passing_reads_pass() {
    let Some(cli) = cli() else { return };
    let gate = decide(&cli, &["passed"]);
    assert_eq!(gate.decision, "PASS");
    assert!(gate.lets_through());
}

#[test]
fn zero_results_reads_warn_no_tests_ran_and_is_treated_as_a_stop() {
    let Some(cli) = cli() else { return };
    let gate = decide(&cli, &[]);
    assert_eq!(
        (gate.decision.as_str(), gate.reason.as_str()),
        ("WARN", "no tests ran")
    );
    assert!(!gate.lets_through());
    let other = GateDecision {
        decision: "WARN".into(),
        reason: "2 test(s) flaky".into(),
    };
    assert!(other.lets_through(), "any other warning goes on");
    let unknown = GateDecision {
        decision: "MAYBE".into(),
        reason: String::new(),
    };
    assert!(!unknown.lets_through(), "a word nobody knows is no pass");
}

/// SC-002. `evaluateGate` itself, called in Warden's own built core over the same results.
#[test]
fn the_row_equals_evaluate_gate_over_the_same_three_fixtures() {
    let Some(cli) = cli() else { return };
    let core = cli.join("../../../../core/dist/index.js");
    let Ok(core) = core.canonicalize() else {
        eprintln!("skipped: no built @warden/core at {}", core.display());
        return;
    };
    for names in [&["passed"][..], &["passed", "failed"], &[]] {
        let (_project, ctrf) = reports(names);
        let script = format!(
            "import {{ DEFAULT_GATE_POLICY, evaluateGate }} from {core:?};
             import {{ readdirSync, readFileSync }} from 'node:fs';
             const dir = {ctrf:?};
             const status = {{ passed: 'PASS', failed: 'FAIL' }};
             const results = readdirSync(dir).flatMap((f) =>
               JSON.parse(readFileSync(dir + '/' + f, 'utf8')).results.tests)
               .map((t) => ({{ testCaseId: t.name, status: status[t.status], duration: 0, retries: 0 }}));
             const {{ decision, reason }} = evaluateGate(results, DEFAULT_GATE_POLICY);
             console.log(JSON.stringify({{ decision, reason }}));"
        );
        let ran = Command::new(node().unwrap())
            .args(["--input-type=module", "-e", &script])
            .output()
            .unwrap();
        let own: GateDecision = serde_json::from_slice(&ran.stdout)
            .unwrap_or_else(|e| panic!("{e}: {}", String::from_utf8_lossy(&ran.stderr)));
        assert_eq!(decide(&cli, names), own, "{names:?}");
    }
}

#[test]
fn with_no_cli_the_answer_names_the_path_and_is_never_a_pass() {
    let dir = tempfile::tempdir().unwrap();
    let absent = dir.path().join("warden.js");
    let refused = Warden::found(Some(absent.as_os_str()), dir.path(), None, node);
    let why = refused.err().expect("nothing to ask");
    assert!(why.contains(&absent.display().to_string()), "{why}");
    assert!(why.contains("not found"), "{why}");
}

/// A project's own `warden.config.ts` is the policy, so this repository's has to be one the CLI
/// accepts. It was not until 2026-12-30: it named an engine this Warden does not have.
#[test]
fn this_repositorys_own_configuration_is_one_the_gate_accepts() {
    let Some(cli) = cli() else { return };
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .unwrap();
    let (_project, ctrf) = reports(&["passed"]);
    let gate = Warden::found(Some(cli.as_os_str()), &root, None, node)
        .unwrap_or_else(|why| panic!("{why}"))
        .gate(&ctrf);
    assert_eq!(gate.map(|gate| gate.decision), Ok("PASS".to_string()));
}

/// A stand-in, because the real CLI cannot be made to fail after it answered.
#[test]
fn a_pass_from_a_cli_that_then_fails_is_not_used() {
    if node().is_none() {
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    let cli = dir.path().join("cli.js");
    let answer = r#"{"gate":{"decision":"PASS","reason":"All tests passed"}}"#;
    std::fs::write(
        &cli,
        format!("console.log('{answer}'); process.exitCode = 1;"),
    )
    .unwrap();
    let why = Warden::found(Some(cli.as_os_str()), dir.path(), None, node)
        .unwrap_or_else(|why| panic!("{why}"))
        .gate(dir.path())
        .unwrap_err();
    assert!(why.contains("answered PASS and then failed"), "{why}");
}
