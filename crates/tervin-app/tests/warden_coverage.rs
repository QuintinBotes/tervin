//! `warden coverage` read through `tervin_app::warden`, against the real Warden CLI and a store it
//! wrote from `fixtures/warden/` (spec 019 US1, T006).
//! Each test returns early, naming the path looked at, where there is no CLI.

use std::path::{Path, PathBuf};
use std::process::Command;

use tervin_app::warden::{node, resolve_cli, store_path, Cli, Overview, Warden};
use tervin_work::traceability::TestAnswer;

const FIXTURES: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/warden");
const PASSES: &str = "ui/src/fixture.test.ts::a fixture that passes";
const FAILS: &str = "ui/src/fixture.test.ts::a fixture that fails";
const NEVER_RUN: &str = "ui/src/fixture.test.ts::a test nobody ran";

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

/// A project whose store the real CLI wrote from `reports`, linked by `requirements`, and the
/// execution id `ingest` printed.
struct Project {
    dir: tempfile::TempDir,
    cli: PathBuf,
    execution: String,
}

impl Project {
    fn new(requirements: &str) -> Option<Self> {
        let cli = cli()?;
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("requirements.yaml");
        std::fs::write(&file, requirements).unwrap();
        std::fs::create_dir_all(store_path(dir.path()).parent().unwrap()).unwrap();
        let ran = Command::new(node().expect("node, which the CLI needs"))
            .arg(&cli)
            .args(["ingest", "--db"])
            .arg(store_path(dir.path()))
            .args(["--reports", &format!("{FIXTURES}/ctrf"), "--requirements"])
            .arg(&file)
            .args(["--environment", "local", "--trigger-ref", "fixture"])
            .output()
            .unwrap();
        let printed = String::from_utf8_lossy(&ran.stdout).into_owned();
        assert!(
            ran.status.success(),
            "{printed}{}",
            String::from_utf8_lossy(&ran.stderr)
        );
        let execution = printed
            .lines()
            .find_map(|line| line.rsplit_once(" as "))
            .map(|(_, id)| id.trim().to_string())
            .expect("ingest names its execution");
        assert!(execution.starts_with("EXEC-"), "{printed}");
        Some(Self {
            dir,
            cli,
            execution,
        })
    }

    fn linked() -> Option<Self> {
        let linked = std::fs::read_to_string(format!("{FIXTURES}/requirements.yaml")).unwrap();
        Self::new(&format!("{}\n    - \"{NEVER_RUN}\"\n", linked.trim_end()))
    }

    fn warden(&self) -> Warden {
        Warden::found(Some(self.cli.as_os_str()), self.dir.path(), None, node)
            .unwrap_or_else(|why| panic!("{why}"))
    }

    fn overview(&self) -> Result<Overview, String> {
        let shown = store_path(self.dir.path()).display().to_string();
        self.warden().overview(&shown)
    }

    fn answer(&self, key: &str) -> TestAnswer {
        let mut answers = self.warden().answers(&[key.to_string()]).unwrap();
        assert_eq!(answers.len(), 1, "{answers:?}");
        answers.remove(0)
    }
}

#[test]
fn a_passing_key_reads_observed_passing_with_the_execution_id_ingest_printed() {
    let Some(project) = Project::linked() else {
        return;
    };
    let answer = project.answer(PASSES);
    assert_eq!(answer.word, "Observed passing");
    assert_eq!(answer.execution_id, Some(project.execution.clone()));
    assert!(answer.at.is_some());
}

#[test]
fn a_failing_key_reads_failed_with_the_first_line_of_its_error() {
    let Some(project) = Project::linked() else {
        return;
    };
    let answer = project.answer(FAILS);
    assert_eq!(answer.word, "Failed");
    assert_eq!(answer.execution_id, Some(project.execution.clone()));
    let said = answer.said.unwrap();
    assert_eq!(said, format!("{FAILS}: expected 2 to be 3"));
}

#[test]
fn a_key_no_execution_holds_reads_not_tested() {
    let Some(project) = Project::linked() else {
        return;
    };
    let answer = project.answer(NEVER_RUN);
    assert_eq!(answer.word, "Not tested");
    assert_eq!(answer.execution_id, None);
    assert!(answer.said.unwrap().contains(NEVER_RUN));
}

#[test]
fn a_key_in_no_requirement_reads_unlinked_and_names_the_requirements_file() {
    let only = format!("- id: REQ-ONE\n  title: One\n  type: story\n  tests:\n    - \"{FAILS}\"\n");
    let Some(project) = Project::new(&only) else {
        return;
    };
    let answer = project.answer(PASSES);
    assert_eq!(answer.word, "Unlinked");
    assert_eq!(answer.execution_id, Some(project.execution.clone()));
    let said = answer.said.unwrap();
    assert!(said.contains(".warden/requirements.yaml"), "{said}");
    assert!(said.contains("passed"), "{said}");
}

#[test]
fn a_key_that_is_not_in_wardens_form_is_never_sent_to_warden() {
    // A CLI that leaves a mark where it is run at all.
    let dir = tempfile::tempdir().unwrap();
    let cli = dir.path().join("warden.js");
    std::fs::write(
        &cli,
        "require('fs').writeFileSync(__dirname + '/ran', process.argv.join(' '))",
    )
    .unwrap();
    std::fs::create_dir_all(store_path(dir.path()).parent().unwrap()).unwrap();
    std::fs::write(store_path(dir.path()), "").unwrap();
    let Some(node) = node() else { return };
    let warden = Warden::found(Some(cli.as_os_str()), dir.path(), None, || Some(node))
        .unwrap_or_else(|why| panic!("{why}"));
    let answers = warden.answers(&["a bare name".to_string()]).unwrap();
    assert_eq!(answers[0].word, "Not tested");
    assert!(answers[0]
        .said
        .as_ref()
        .unwrap()
        .contains("<filePath>::<name>"));
    assert!(warden.answers(&[]).unwrap().is_empty());
    assert!(!dir.path().join("ran").exists(), "the CLI was run");
}

#[test]
fn a_cli_at_another_path_than_the_one_shown_is_not_run() {
    let dir = tempfile::tempdir().unwrap();
    let cli = dir.path().join("warden.js");
    std::fs::write(&cli, "").unwrap();
    let mut looked = false;
    let refused = Warden::found(Some(cli.as_os_str()), dir.path(), Some("/other.js"), || {
        looked = true;
        None
    });
    let why = refused.err().expect("a refusal");
    assert!(why.contains("/other.js"), "{why}");
    assert!(!looked, "node was looked for");
}

#[test]
fn the_whole_store_answers_each_requirement_with_wardens_word_and_its_unlinked_keys() {
    let Some(project) = Project::linked() else {
        return;
    };
    let overview = project.overview().unwrap();
    assert_eq!(overview.requirements.len(), 1);
    let one = &overview.requirements[0];
    assert_eq!(
        (one.id.as_str(), one.status.as_str()),
        ("REQ-FIXTURE", "FAILED")
    );
    assert_eq!(one.unlinked_keys, [NEVER_RUN]);
    assert_eq!(
        one.latest.as_ref().map(|latest| &latest.execution_id),
        Some(&project.execution)
    );
    assert!(overview.flaky.is_empty());
}

#[test]
fn a_project_with_no_store_is_said_and_none_is_made() {
    let Some(cli) = cli() else { return };
    let dir = tempfile::tempdir().unwrap();
    let warden = Warden::found(Some(cli.as_os_str()), dir.path(), None, node)
        .unwrap_or_else(|why| panic!("{why}"));
    let shown = store_path(dir.path()).display().to_string();
    let why = warden.overview(&shown).unwrap_err();
    assert!(
        why.contains(&store_path(dir.path()).display().to_string()),
        "{why}"
    );
    assert!(why.contains("node scripts/warden.mjs"), "{why}");
    assert!(!dir.path().join("artifacts").exists());
}

/// Two projects can share one CLI, so the CLI that was shown does not say which project was.
#[test]
fn a_store_other_than_the_one_that_was_shown_is_not_asked() {
    let Some(project) = Project::linked() else {
        return;
    };
    let why = project.warden().overview("/other/warden.sqlite");
    let why = why.unwrap_err();
    assert!(why.contains("/other/warden.sqlite"), "{why}");
}

/// A stand-in, because the real CLI cannot be made to leave out a key or to fail after answering.
#[test]
fn an_answer_that_leaves_out_a_key_or_comes_before_a_failure_is_not_used() {
    if node().is_none() {
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    let store = store_path(dir.path());
    std::fs::create_dir_all(store.parent().unwrap()).unwrap();
    std::fs::write(&store, "").unwrap();
    let cli = dir.path().join("cli.js");
    let ask = |script: &str| {
        std::fs::write(&cli, script).unwrap();
        let warden = Warden::found(Some(cli.as_os_str()), dir.path(), None, node)
            .unwrap_or_else(|why| panic!("{why}"));
        warden.answers(&["a.test.ts::one".to_string()]).unwrap_err()
    };
    let empty =
        r#"console.log('{"schema":"SCHEMA","keys":[]}');"#.replace("SCHEMA", "warden.coverage/1");
    assert!(ask(&empty).contains("answered without a.test.ts::one"));
    assert!(ask(&format!("{empty} process.exitCode = 1;")).contains("then failed"));
}
