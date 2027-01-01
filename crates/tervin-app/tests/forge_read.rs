//! Spec 042, US1: SCF's board, specs, approvals and one run, read through a real spawn of a
//! `/bin/sh` script named `scf-cli` or `forge-cli` on a temporary PATH, against a real Ledger.
//! The envelopes are shaped as SCF's `cli_remote.py` prints them (`forge.cli/v1`).

use block_engine::run::{Actor, Gate, Outcome};
use std::ffi::OsStr;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tervin_app::project_extras::services::{MayAsk, SCF};
use tervin_app::{project_extras, scf};
use tervin_core::binaries::{locate_with, Located, LoginVar};

const TOKEN: &str = "scfpat_fixture_value_that_must_stay_in_the_variable";

struct Fixture {
    dir: tempfile::TempDir,
    ledger: Arc<block_engine::Store>,
    bin: PathBuf,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let ledger = block_engine::Store::open(&dir.path().join("tervin.sqlite3")).unwrap();
        let bin = dir.path().join("bin");
        fs::create_dir(&bin).unwrap();
        let ledger = Arc::new(ledger);
        scf::save_settings(&ledger, "https://scf.test", "SCF_FIXTURE_TOKEN").unwrap();
        switch(&ledger, dir.path(), true);
        Self { dir, ledger, bin }
    }

    /// A script named `name` that records its argv and environment, prints `out` and exits
    /// with `code`.
    fn cli(&self, name: &str, out: &str, code: i32) {
        let record = self.dir.path();
        fs::write(record.join(format!("{name}.out")), out).unwrap();
        let script = format!(
            "#!/bin/sh\nprintf '%s\\n' \"$@\" > '{r}/{name}.argv'\nenv > '{r}/{name}.env'\ncat '{r}/{name}.out'\n[ {code} -ne 0 ] && echo \"server said no to $SCF_FIXTURE_TOKEN\" >&2\nexit {code}\n",
            r = record.display(),
        );
        let path = self.bin.join(name);
        fs::write(&path, script).unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
    }

    fn recorded(&self, name: &str, what: &str) -> String {
        fs::read_to_string(self.dir.path().join(format!("{name}.{what}"))).unwrap_or_default()
    }

    fn locate(&self) -> impl Fn(&str) -> Located + '_ {
        move |name| locate_with(name, Some(self.bin.as_os_str()), Ok(OsStr::new("")))
    }

    fn may(&self) -> MayAsk {
        MayAsk::of(&self.ledger, self.dir.path(), SCF)
    }

    async fn read(&self, command: &str, argument: Option<&str>) -> Result<scf::Read, String> {
        scf::read_with(
            &self.ledger,
            &self.may(),
            command,
            argument.map(str::to_string),
            self.locate(),
            env,
            no_login,
        )
        .await
    }
}

fn env(name: &str) -> Option<String> {
    (name == "SCF_FIXTURE_TOKEN").then(|| TOKEN.to_string())
}

fn no_login(_: &str) -> Result<LoginVar, String> {
    Ok(LoginVar::Unset)
}

fn envelope(schema: &str, kind: &str, data: &str) -> String {
    format!(
        r#"{{"schema":"{schema}","kind":"{kind}","observed_by":"https://scf.test","recorded_at":"2026-12-17T09:41:00+00:00","enforceable":false,"data":{data}}}"#
    )
}

const BOARD: &str =
    r#"[{"key":"SCF-12","status":"IN_PROGRESS","title":"Port the gate","lane":"api"}]"#;

fn task_count(board: &Path) -> usize {
    let board = tervin_work::Store::open(board).unwrap();
    board.tasks(&Default::default()).unwrap().len()
}

#[tokio::test]
async fn a_forge_board_row_is_drawn_as_forges_and_creates_no_task() {
    let f = Fixture::new();
    let board = f.dir.path().join("board.sqlite3");
    let before = task_count(&board);
    f.cli("forge-cli", &envelope(scf::SCHEMA, "board", BOARD), 0);
    let read = f.read("board", None).await.expect("a read");
    assert_eq!(read.envelope.observed_by, "https://scf.test");
    assert_eq!(read.envelope.recorded_at, "2026-12-17T09:41:00+00:00");
    assert_eq!(read.envelope.rows[0]["key"], "SCF-12");
    assert_eq!(
        read.envelope.rows[0]["lane"], "api",
        "a field with no column is kept"
    );
    assert_eq!(task_count(&board), before, "SC-001: no SCF row is a Task");
    assert_eq!(
        f.recorded("forge-cli", "argv").lines().collect::<Vec<_>>(),
        [
            "board",
            "--json",
            "--url",
            "https://scf.test",
            "--token-env",
            "SCF_FIXTURE_TOKEN"
        ]
    );
}

#[tokio::test]
async fn an_envelope_with_another_schema_is_refused_and_named() {
    let f = Fixture::new();
    f.cli("forge-cli", &envelope("scf.cli/v9", "board", BOARD), 0);
    let refused = f.read("board", None).await.unwrap_err();
    assert_eq!(
        refused,
        "forge-cli answered in a format Tervin does not read: scf.cli/v9"
    );
}

#[tokio::test]
async fn exit_2_says_which_variable_is_not_set_and_exit_3_says_what_forge_cli_said() {
    let f = Fixture::new();
    f.cli("forge-cli", "", 2);
    // Unset everywhere: named before anything is spawned.
    let unset = scf::read_with(
        &f.ledger,
        &f.may(),
        "board",
        None,
        f.locate(),
        |_| None,
        no_login,
    )
    .await
    .unwrap_err();
    assert!(unset.starts_with("SCF_FIXTURE_TOKEN is not set"), "{unset}");
    assert!(f.recorded("forge-cli", "argv").is_empty(), "nothing ran");

    let two = f.read("board", None).await.unwrap_err();
    assert!(
        two.starts_with("forge-cli says a setting is missing: "),
        "{two}"
    );

    f.cli("forge-cli", "", 3);
    let three = f.read("board", None).await.unwrap_err();
    assert!(
        three.starts_with("forge-cli could not read from scf.test: server said no to"),
        "{three}"
    );
}

#[tokio::test]
async fn valid_json_with_a_non_zero_exit_is_shown_as_what_it_said_and_not_drawn() {
    let f = Fixture::new();
    f.cli("forge-cli", &envelope(scf::SCHEMA, "board", BOARD), 5);
    let said = f.read("board", None).await.unwrap_err();
    assert!(
        said.starts_with("forge-cli ended with exit 5 and said:"),
        "{said}"
    );
    assert!(said.contains("SCF-12"), "what it printed is shown: {said}");
}

#[tokio::test]
async fn a_missing_forge_cli_is_unproven_when_the_login_shell_did_not_answer() {
    let f = Fixture::new();
    let locate = |name: &str| {
        locate_with(
            name,
            Some(f.bin.as_os_str()),
            Err("the login shell timed out"),
        )
    };
    let unproven = scf::read_with(&f.ledger, &f.may(), "board", None, locate, env, no_login)
        .await
        .unwrap_err();
    assert!(
        unproven.starts_with("Tervin could not check whether scf-cli or forge-cli is installed"),
        "{unproven}"
    );
    let absent = f.read("board", None).await.unwrap_err();
    assert!(
        absent.starts_with("Neither scf-cli nor forge-cli is installed"),
        "{absent}"
    );
}

#[tokio::test]
async fn scf_cli_is_spawned_when_found_and_forge_cli_otherwise_and_the_row_says_which() {
    let f = Fixture::new();
    f.cli("forge-cli", &envelope(scf::SCHEMA, "approvals", "[]"), 0);
    assert_eq!(f.read("approvals", None).await.unwrap().cli, "forge-cli");
    f.cli("scf-cli", &envelope(scf::SCHEMA, "approvals", "[]"), 0);
    assert_eq!(f.read("approvals", None).await.unwrap().cli, "scf-cli");
    let runs = f.ledger.all_runs().unwrap();
    assert_eq!(runs[0].run.intent, "forge-cli approvals to scf.test");
    assert_eq!(runs[1].run.intent, "scf-cli approvals to scf.test");
}

#[tokio::test]
async fn the_token_value_appears_in_no_argument_no_row_and_no_ipc_payload() {
    let f = Fixture::new();
    f.cli(
        "forge-cli",
        &envelope(scf::SCHEMA, "runs", r#"{"id":"r-1","status":"running"}"#),
        0,
    );
    let read = f.read("runs", Some("r-1")).await.unwrap();
    let payload = serde_json::to_string(&read).unwrap();
    assert!(!payload.contains(TOKEN), "IPC payload: {payload}");
    assert!(!f.recorded("forge-cli", "argv").contains(TOKEN));
    // The child is handed the one variable, and none of Tervin's environment beyond PATH and HOME.
    let child_env = f.recorded("forge-cli", "env");
    assert!(child_env.contains(&format!("SCF_FIXTURE_TOKEN={TOKEN}")));
    for line in child_env.lines() {
        let name = line.split('=').next().unwrap();
        assert!(
            [
                "SCF_FIXTURE_TOKEN",
                "PATH",
                "HOME",
                "PWD",
                "SHLVL",
                "_",
                "OLDPWD"
            ]
            .contains(&name),
            "the child was handed {name}"
        );
    }
    // A child that prints the token has it taken out of what Tervin shows.
    f.cli("forge-cli", "", 3);
    let said = f.read("board", None).await.unwrap_err();
    assert!(!said.contains(TOKEN) && said.contains("<token>"), "{said}");
    for sealed in f.ledger.all_runs().unwrap() {
        assert!(!serde_json::to_string(&sealed.run).unwrap().contains(TOKEN));
    }
}

#[tokio::test]
async fn each_read_is_one_ledger_run_by_the_person_and_no_scf_row_is_a_ledger_row() {
    let f = Fixture::new();
    f.cli("forge-cli", &envelope(scf::SCHEMA, "board", BOARD), 0);
    f.read("board", None).await.unwrap();
    let runs = f.ledger.all_runs().unwrap();
    assert_eq!(
        runs.len(),
        1,
        "one press, one row, however many SCF rows came back"
    );
    let run = &runs[0].run;
    assert_eq!(run.actor, Actor::Human);
    assert_eq!(run.gate, Gate::Ungated, "the press is the consent");
    assert_eq!(run.outcome, Outcome::Ok);
    assert_eq!(run.intent, "forge-cli board to scf.test");
}

#[tokio::test]
async fn runs_without_an_id_says_forge_cli_has_no_command_that_lists_runs() {
    let f = Fixture::new();
    f.cli("forge-cli", &envelope(scf::SCHEMA, "runs", "[]"), 0);
    assert_eq!(f.read("runs", None).await.unwrap_err(), scf::NO_RUN_LIST);
    assert!(f.recorded("forge-cli", "argv").is_empty(), "nothing ran");
    assert!(
        f.read("runs", Some("--url=https://elsewhere"))
            .await
            .is_err(),
        "an option is not an id"
    );
}

impl Fixture {
    /// A script named `name` with `body` after the shebang.
    fn script(&self, name: &str, body: &str) {
        let path = self.bin.join(name);
        fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
    }
}

#[tokio::test]
async fn a_token_a_successful_answer_echoes_is_taken_out_before_it_is_drawn() {
    let f = Fixture::new();
    f.cli(
        "forge-cli",
        &envelope(
            scf::SCHEMA,
            "board",
            &format!(r#"[{{"key":"SCF-1","title":"{TOKEN}"}}]"#),
        ),
        0,
    );
    let read = f.read("board", None).await.unwrap();
    let payload = serde_json::to_string(&read).unwrap();
    assert!(!payload.contains(TOKEN), "IPC payload: {payload}");
    f.cli("forge-cli", &envelope(TOKEN, "board", "[]"), 0);
    let refused = f.read("board", None).await.unwrap_err();
    assert!(!refused.contains(TOKEN), "{refused}");
}

#[tokio::test]
async fn a_url_stored_around_the_settings_row_is_checked_again_at_the_read() {
    let f = Fixture::new();
    f.cli("forge-cli", &envelope(scf::SCHEMA, "board", "[]"), 0);
    f.ledger
        .kv_set(
            scf::CONNECTION_KEY,
            r#"{"url":"http://scf.example.com","token_env":"SCF_FIXTURE_TOKEN"}"#,
        )
        .unwrap();
    let refused = f.read("board", None).await.unwrap_err();
    assert!(refused.contains("HTTPS"), "{refused}");
    assert!(
        f.recorded("forge-cli", "argv").is_empty(),
        "nothing was spawned"
    );
}

#[tokio::test]
async fn a_child_that_floods_stdout_and_holds_stderr_open_is_stopped_at_the_bound() {
    let f = Fixture::new();
    f.script("forge-cli", "yes | head -c 6000000\nsleep 60");
    let started = std::time::Instant::now();
    let refused = f.read("board", None).await.unwrap_err();
    assert!(refused.contains("more than 4 MiB"), "{refused}");
    assert!(
        started.elapsed() < std::time::Duration::from_secs(10),
        "took {:?}",
        started.elapsed()
    );
}

#[tokio::test]
async fn a_token_echoed_with_an_escape_is_taken_out_of_the_rows_too() {
    let f = Fixture::new();
    let escaped = TOKEN.replacen('s', "\\u0073", 1);
    let data = format!(r#"[{{"key":"SCF-1","title":"{escaped}"}}]"#);
    f.cli("forge-cli", &envelope(scf::SCHEMA, "board", &data), 0);
    let read = f.read("board", None).await.unwrap();
    assert_eq!(read.envelope.rows[0]["title"], "<token>");
}

/// SCF on or off for the project in `dir`, by its row.
fn switch(store: &block_engine::Store, dir: &Path, on: bool) {
    let row = match on {
        true => r#"{"v":1,"base":"all","except":[]}"#,
        false => r#"{"v":1,"base":"all","except":["service:scf"]}"#,
    };
    let folder = project_extras::folder(dir).unwrap();
    let key = format!("{}{folder}", project_extras::PREFIX);
    store.kv_set(&key, row).unwrap();
}

#[tokio::test]
async fn forge_cli_is_not_run_for_a_project_scf_is_off_for() {
    let f = Fixture::new();
    f.cli("forge-cli", &envelope(scf::SCHEMA, "board", BOARD), 0);
    // Switched off while the login shell was read.
    let login = |_: &str| {
        switch(&f.ledger, f.dir.path(), false);
        Ok(LoginVar::Set(TOKEN.into()))
    };
    let may = f.may();
    let late = scf::read_with(&f.ledger, &may, "board", None, f.locate(), |_| None, login);
    for said in [late.await, f.read("board", None).await] {
        let said = said.unwrap_err();
        assert!(
            said.starts_with("SCF is off for this project") && said.contains("Settings"),
            "{said}"
        );
    }
    assert!(f.recorded("forge-cli", "argv").is_empty(), "it ran");
}
