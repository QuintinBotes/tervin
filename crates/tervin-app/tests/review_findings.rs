//! Outside reviewers (spec 043 US2): a program the person names in `reviewers.toml`, handed
//! the change set the sheet showed on its standard input, its output read into one findings
//! shape. Real `/bin/sh` reviewers, real pipes, a temporary configuration directory.
use std::path::{Path, PathBuf};
use std::time::Duration;
use tervin_app::reviewers::{self, Outcome, RunRequest};
use tervin_work::findings::FindingsRead;

const DIFF: &str = "diff --git a/src/lib.rs b/src/lib.rs\n--- a/src/lib.rs\n+++ b/src/lib.rs\n@@ -1 +1 @@\n-let a = 1;\n+let a = 2;\n";

const TWO_FINDINGS: &str = r#"{"schema":"tervin.findings/v1","reviewer":{"name":"fixture"},"findings":[{"path":"src/lib.rs","line":1,"severity":"high","text":"Off by one."},{"path":"src/lib.rs","line":1,"text":"Unused."}]}"#;

struct Fixture {
    _dir: tempfile::TempDir,
    config: PathBuf,
    root: PathBuf,
    scripts: PathBuf,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path().canonicalize().unwrap();
        let (config, root, scripts) = (
            base.join("config"),
            base.join("project"),
            base.join("scripts"),
        );
        for d in [&config, &root, &scripts] {
            std::fs::create_dir(d).unwrap();
        }
        Self {
            _dir: dir,
            config,
            root,
            scripts,
        }
    }

    fn file(&self) -> PathBuf {
        self.config.join("reviewers.toml")
    }

    /// A `/bin/sh` reviewer, declared in `reviewers.toml` under `name`.
    fn reviewer(&self, name: &str, body: &str) -> Vec<String> {
        let script = self.scripts.join(format!("{name}.sh"));
        std::fs::write(&script, body).unwrap();
        let command = vec![
            "/bin/sh".to_string(),
            script.display().to_string(),
            self.scripts.display().to_string(),
        ];
        let mut toml = std::fs::read_to_string(self.file()).unwrap_or_default();
        toml.push_str(&format!(
            "[[reviewer]]\nname = {name:?}\ncommand = [{}]\n\n",
            command
                .iter()
                .map(|a| format!("{a:?}"))
                .collect::<Vec<_>>()
                .join(", ")
        ));
        std::fs::write(self.file(), toml).unwrap();
        command
    }

    fn request(&self, run_id: &str, name: &str, command: &[String]) -> RunRequest {
        RunRequest {
            run_id: run_id.into(),
            name: name.into(),
            command: command.to_vec(),
            cwd: self.root.clone(),
            input: DIFF.into(),
        }
    }

    async fn run(&self, run_id: &str, name: &str, command: &[String]) -> reviewers::RunAnswer {
        reviewers::run(&self.file(), self.request(run_id, name, command))
            .await
            .unwrap()
    }
}

fn read(dir: &Path, name: &str) -> String {
    std::fs::read_to_string(dir.join(name)).unwrap()
}

#[test]
fn reviewers_are_read_from_the_file_and_an_absent_file_is_none() {
    let f = Fixture::new();
    let none = reviewers::read_reviewers(&f.file());
    assert!(none.reviewers.is_empty());
    assert_eq!(none.problem, None);

    let command = f.reviewer("partner", "cat\n");
    let listed = reviewers::read_reviewers(&f.file());
    assert_eq!(listed.problem, None);
    assert_eq!(listed.reviewers.len(), 1);
    assert_eq!(listed.reviewers[0].name, "partner");
    assert_eq!(listed.reviewers[0].command, command);
    assert_eq!(listed.file, f.file().display().to_string());
}

#[test]
fn a_file_that_is_not_the_shape_lists_no_reviewer_and_says_why() {
    let f = Fixture::new();
    for bad in [
        "[[reviewer]]\nname = \"a\"\ncommand = [\"sh\", \"x\"]\n",
        "[[reviewer]]\nname = \"a\"\ncommand = []\n",
        "[[reviewer]]\nname = \"a\"\ncommand = [\"/bin/sh\", \"\"]\n",
        "[[reviewer]]\nname = \"\"\ncommand = [\"/bin/sh\"]\n",
        "[[reviewer]]\nname = \"a\"\ncommand = [\"/bin/sh\"]\nshell = true\n",
        "[[reviewer]]\nname = \"a\"\ncommand = [\"/bin/sh\"]\n[[reviewer]]\nname = \"a\"\ncommand = [\"/bin/cat\"]\n",
        "not toml at all [",
    ] {
        std::fs::write(f.file(), bad).unwrap();
        let read = reviewers::read_reviewers(&f.file());
        assert!(read.reviewers.is_empty(), "{bad}");
        assert!(read.problem.is_some(), "{bad}");
    }
    std::fs::write(f.file(), "#".repeat(reviewers::MAX_FILE_BYTES + 1)).unwrap();
    assert!(reviewers::read_reviewers(&f.file()).problem.is_some());
}

#[tokio::test]
async fn the_reviewer_receives_the_diff_on_stdin_in_the_directory_with_a_bare_environment() {
    let f = Fixture::new();
    let command = f.reviewer(
        "partner",
        &format!("cat > \"$1/stdin\"; pwd > \"$1/pwd\"; env > \"$1/env\"; printf '%s' '{TWO_FINDINGS}'\n"),
    );
    let answer = f.run("run-1", "partner", &command).await;

    assert_eq!(read(&f.scripts, "stdin"), DIFF);
    assert_eq!(read(&f.scripts, "pwd").trim(), f.root.display().to_string());
    let names: Vec<String> = read(&f.scripts, "env")
        .lines()
        .filter_map(|l| l.split_once('=').map(|(k, _)| k.to_string()))
        .collect();
    // `sh` sets PWD, SHLVL, OLDPWD and `_` itself; Tervin hands over HOME and PATH and nothing else.
    for name in &names {
        assert!(
            ["HOME", "PATH", "PWD", "SHLVL", "OLDPWD", "_"].contains(&name.as_str()),
            "{name} reached the reviewer"
        );
    }
    assert!(read(&f.scripts, "env").contains("PATH=/usr/bin:/bin:/usr/sbin:/sbin\n"));

    assert_eq!(answer.outcome, Outcome::Completed);
    assert_eq!(answer.exit.code, Some(0));
    assert!(answer.input_written.complete);
    assert_eq!(answer.input_written.bytes, DIFF.len() as u64);
    let Some(FindingsRead::Findings { findings, .. }) = answer.read else {
        panic!("{:?}", answer.read)
    };
    assert_eq!(findings.len(), 2);
    assert_eq!(findings[0].severity.as_deref(), Some("high"));
}

#[tokio::test]
async fn output_that_is_not_the_shape_is_one_raw_row() {
    let f = Fixture::new();
    let command = f.reviewer("loose", "cat >/dev/null; echo 'looks fine to me'\n");
    let answer = f.run("run-raw", "loose", &command).await;
    assert_eq!(answer.outcome, Outcome::Completed);
    assert!(
        matches!(answer.read, Some(FindingsRead::Raw { ref text, .. }) if text == "looks fine to me\n")
    );
}

#[tokio::test]
async fn a_non_zero_exit_draws_no_finding_from_partial_output_and_keeps_the_stderr_tail() {
    let f = Fixture::new();
    let command = f.reviewer(
        "broken",
        &format!(
            "cat >/dev/null; printf '%s' '{TWO_FINDINGS}'; echo 'model unavailable' >&2; exit 3\n"
        ),
    );
    let answer = f.run("run-3", "broken", &command).await;
    assert_eq!(answer.outcome, Outcome::Completed);
    assert_eq!(answer.exit.code, Some(3));
    assert_eq!(answer.read, None);
    assert_eq!(answer.stderr_tail, "model unavailable\n");
}

#[tokio::test]
async fn output_past_one_mebibyte_is_stopped_and_said() {
    let f = Fixture::new();
    let command = f.reviewer(
        "loud",
        "cat >/dev/null; while :; do printf '%01024d' 0; done\n",
    );
    let answer = f.run("run-loud", "loud", &command).await;
    assert_eq!(answer.outcome, Outcome::Overflow);
    assert_eq!(answer.read, None);
}

#[tokio::test]
async fn a_reviewer_has_no_timeout_and_stop_ends_it() {
    let f = Fixture::new();
    let command = f.reviewer("slow", "cat >/dev/null; exec sleep 60\n");
    let running = tokio::spawn({
        let file = f.file();
        let request = f.request("run-slow", "slow", &command);
        async move { reviewers::run(&file, request).await.unwrap() }
    });
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert!(!running.is_finished());
    assert!(reviewers::stop("run-slow").await);
    let answer = tokio::time::timeout(Duration::from_secs(10), running)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(answer.outcome, Outcome::Stopped);
    assert_eq!(answer.read, None);
    assert!(answer.exit.signal.is_some(), "{:?}", answer.exit);
    // A run that has ended cannot be stopped.
    assert!(!reviewers::stop("run-slow").await);
}

#[tokio::test]
async fn a_command_the_file_does_not_name_is_refused_and_nothing_runs() {
    let f = Fixture::new();
    let command = f.reviewer("partner", "touch \"$1/ran\"\n");
    let mut other = command.clone();
    other.push("--extra".into());
    for (name, command) in [("partner", other), ("stranger", command.clone())] {
        let refused = reviewers::run(&f.file(), f.request("run-x", name, &command))
            .await
            .unwrap_err();
        assert_eq!(refused.code, "reviewer_not_configured");
    }
    assert!(!f.scripts.join("ran").exists());
}

#[tokio::test]
async fn a_run_id_already_running_is_refused() {
    let f = Fixture::new();
    let command = f.reviewer("slow", "cat >/dev/null; exec sleep 60\n");
    let first = tokio::spawn({
        let file = f.file();
        let request = f.request("run-twice", "slow", &command);
        async move { reviewers::run(&file, request).await.unwrap() }
    });
    tokio::time::sleep(Duration::from_millis(200)).await;
    let refused = reviewers::run(&f.file(), f.request("run-twice", "slow", &command))
        .await
        .unwrap_err();
    assert_eq!(refused.code, "reviewer_running");
    assert!(reviewers::stop("run-twice").await);
    first.await.unwrap();
}

#[test]
fn a_reviewers_file_that_is_not_a_regular_file_is_refused_without_waiting_on_it() {
    let f = Fixture::new();
    let made = std::process::Command::new("/usr/bin/mkfifo")
        .arg(f.file())
        .status()
        .unwrap();
    assert!(made.success());
    let (tx, rx) = std::sync::mpsc::channel();
    let file = f.file();
    std::thread::spawn(move || tx.send(reviewers::read_reviewers(&file)).unwrap());
    let read = rx
        .recv_timeout(Duration::from_secs(5))
        .expect("a pipe with no writer held the read");
    assert!(read.reviewers.is_empty());
    assert!(read.problem.unwrap().contains("not a regular file"));
}

#[tokio::test]
async fn a_reviewer_that_closes_its_input_early_is_said_to_have_part_of_it_and_draws_nothing() {
    let f = Fixture::new();
    let command = f.reviewer(
        "hasty",
        &format!("head -c 10 >/dev/null; printf '%s' '{TWO_FINDINGS}'\n"),
    );
    let mut request = f.request("run-hasty", "hasty", &command);
    request.input = "x".repeat(4 * 1024 * 1024);
    let answer = reviewers::run(&f.file(), request).await.unwrap();
    assert_eq!(answer.outcome, Outcome::Completed);
    assert!(!answer.input_written.complete);
    // What reached the pipe, counted per write: never nothing when the reviewer read some.
    assert!(
        answer.input_written.bytes >= 10,
        "{:?}",
        answer.input_written
    );
    assert!(answer.input_written.bytes < 4 * 1024 * 1024);
    assert_eq!(answer.read, None);
}
