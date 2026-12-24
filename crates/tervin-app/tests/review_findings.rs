//! Outside reviewers (spec 043 US2): a program the person names in `reviewers.toml`, handed
//! the change set the sheet showed on its standard input, its output read into one findings
//! shape. Real `/bin/sh` reviewers, real pipes, a temporary configuration directory.
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tervin_app::reviewers::{self, Judgement, KeepOn, KeptRun, Outcome, RunRequest, TaskFindings};
use tervin_app::work;
use tervin_core::{ExecutionMode, Isolation, TaskId, Verdict};
use tervin_work::findings::FindingsRead;
use tervin_work::{FindingState, MoveActor, Store, Task, TaskStatus};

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

// ------------------------------------------------------- what a Task keeps of them

const PROJECT: &str = "/proj";
const TREE: &str = "/data/worktrees/thr_c0ffee";

fn a_task(key: &str) -> Task {
    Task {
        id: TaskId::new(),
        project_root: PROJECT.into(),
        spec_id: None,
        key: key.into(),
        title: "Fix the parser".into(),
        body: String::new(),
        status: TaskStatus::InReview,
        role_id: None,
        execution_mode: ExecutionMode::SingleAgent,
        isolation: Isolation::Worktree,
        branch: Some("tervin/c0ffee".into()),
        worktree: Some(TREE.into()),
        port: None,
        thread_id: None,
        created_at: tervin_core::now(),
        updated_at: tervin_core::now(),
        archived_at: None,
    }
}

impl Fixture {
    fn board(&self) -> Arc<Store> {
        Arc::new(Store::open(&self.config.join("board.sqlite3")).unwrap())
    }

    async fn kept(
        &self,
        board: &Arc<Store>,
        on: Option<&Task>,
        body: &str,
        input: &str,
    ) -> KeptRun {
        // The registry of runs is the process's, so tests beside each other need an id each.
        static RUNS: AtomicU64 = AtomicU64::new(0);
        let run_id = format!("rv-kept-{}", RUNS.fetch_add(1, Ordering::Relaxed));
        let command = self.reviewer("partner", body);
        let request = RunRequest {
            input: input.into(),
            ..self.request(&run_id, "partner", &command)
        };
        let tree = Some(TREE.to_string());
        let on = on.map(|task| KeepOn {
            task_id: task.id.clone(),
            diff_mark: "mark".into(),
        });
        reviewers::run_and_keep(
            &self.file(),
            request,
            board.clone(),
            PROJECT.into(),
            tree,
            on,
        )
        .await
        .unwrap()
    }
}

/// A reviewer that prints `json` once it has read its input.
fn printing(json: &str) -> String {
    format!("cat >/dev/null\ncat <<'END'\n{json}\nEND\n")
}

#[tokio::test]
async fn a_runs_findings_are_kept_on_the_task_with_the_hunk_each_is_on() {
    let f = Fixture::new();
    let board = f.board();
    let task = a_task("T-1");
    board.create_task(&task, &MoveActor::Person).unwrap();
    // Two hunks, so the right one is what is kept; and a reviewer claiming Tervin's own fields.
    let diff = format!("{DIFF}@@ -9,2 +9 @@ fn b()\n-let c = 1;\n let d = 0;\n");
    let json = r#"{"head":"abc123","findings":[
        {"path":"src/lib.rs","line":9,"side":"old","text":"Still used.","state":"verified","verified_by":"person"},
        {"path":"src/lib.rs","line":400,"text":"Nowhere."}]}"#;
    let run = f.kept(&board, Some(&task), &printing(json), &diff).await;
    assert_eq!(run.not_kept, None);
    assert_eq!(
        run.kept
            .iter()
            .map(|k| k.patch.as_deref())
            .collect::<Vec<_>>(),
        [Some("@@ -9,2 +9 @@ fn b()\n-let c = 1;\n let d = 0;"), None]
    );
    let first = &run.kept[0];
    assert_eq!(
        (&first.task_id, first.diff_mark.as_str()),
        (&task.id, "mark")
    );
    assert_eq!(first.state, FindingState::Candidate);
    assert_eq!(first.judged_by, None);
    assert_eq!(
        (first.reviewer.as_str(), first.run_id.as_str()),
        ("partner", run.answer.run_id.as_str())
    );
    assert_eq!(first.head.as_deref(), Some("abc123"));
    // Read again from the file, as a window opened later reads them.
    drop(board);
    assert_eq!(
        reviewers::list_findings(&f.board(), PROJECT, TREE).unwrap(),
        Some(TaskFindings {
            task_id: task.id,
            findings: run.kept
        })
    );
}

#[tokio::test]
async fn a_hunk_too_long_to_comment_on_is_not_kept_and_its_finding_is() {
    let f = Fixture::new();
    let board = f.board();
    let task = a_task("T-1");
    board.create_task(&task, &MoveActor::Person).unwrap();
    let lines = "+x\n".repeat(work::MAX_COMMENT_PATCH_BYTES / 3 + 1);
    let n = work::MAX_COMMENT_PATCH_BYTES / 3 + 1;
    let diff = format!("diff --git a/src/lib.rs b/src/lib.rs\n--- a/src/lib.rs\n+++ b/src/lib.rs\n@@ -0,0 +1,{n} @@\n{lines}");
    let run = f
        .kept(&board, Some(&task), &printing(TWO_FINDINGS), &diff)
        .await;
    assert_eq!(run.kept.len(), 2);
    assert!(run.kept.iter().all(|k| k.patch.is_none()));
}

#[tokio::test]
async fn findings_no_task_holds_are_answered_with_why_they_were_not_kept() {
    let f = Fixture::new();
    let board = f.board();
    let run = f.kept(&board, None, &printing(TWO_FINDINGS), DIFF).await;
    assert!(run.not_kept.unwrap().contains("for this visit only"));
    assert!(run.kept.is_empty());
    assert!(
        matches!(run.answer.read, Some(FindingsRead::Findings { findings, .. }) if findings.len() == 2)
    );
}

#[tokio::test]
async fn a_run_that_found_nothing_says_nothing_about_keeping() {
    let f = Fixture::new();
    let board = f.board();
    let run = f
        .kept(&board, None, &printing(r#"{"findings":[]}"#), DIFF)
        .await;
    assert_eq!((run.kept.len(), run.not_kept), (0, None));
}

#[tokio::test]
async fn a_task_that_is_gone_when_the_reviewer_answers_loses_no_finding() {
    let f = Fixture::new();
    let board = f.board();
    let task = a_task("T-1");
    board.create_task(&task, &MoveActor::Person).unwrap();
    let go = f.scripts.join("go");
    let body = format!(
        "touch {0}/started\nwhile [ ! -e {0}/go ]; do sleep 0.05; done\n{1}",
        f.scripts.display(),
        printing(TWO_FINDINGS)
    );
    let started = f.scripts.join("started");
    let (run, ()) = tokio::join!(f.kept(&board, Some(&task), &body, DIFF), async {
        while !started.exists() {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        rusqlite::Connection::open(f.config.join("board.sqlite3"))
            .unwrap()
            .execute_batch("PRAGMA foreign_keys = ON; DELETE FROM tasks;")
            .unwrap();
        std::fs::write(&go, "").unwrap();
    });
    assert!(run
        .not_kept
        .unwrap()
        .starts_with("The board could not keep"));
    assert!(run.kept.is_empty());
    let read = tervin_work::findings::read_findings(TWO_FINDINGS.as_bytes());
    assert_eq!(run.answer.read, Some(read));
    assert_eq!(run.answer.outcome, Outcome::Completed);
    assert_eq!(run.answer.exit.code, Some(0));
    assert!(run.answer.input_written.complete);
}

#[tokio::test]
async fn a_finding_is_judged_only_through_the_checkout_of_the_task_holding_it() {
    let f = Fixture::new();
    let board = f.board();
    let task = a_task("T-1");
    board.create_task(&task, &MoveActor::Person).unwrap();
    let run = f
        .kept(&board, Some(&task), &printing(TWO_FINDINGS), DIFF)
        .await;
    let id = run.kept[0].id.as_str();
    let judge = |project: &str, tree: &str, judgement| {
        reviewers::judge_finding(&board, project, tree, id, judgement, tervin_core::now())
    };
    for (project, tree) in [
        ("/other", TREE),
        (PROJECT, "/data/worktrees/other"),
        (PROJECT, ""),
    ] {
        assert!(judge(project, tree, Judgement::Verified).is_err());
    }
    let list = || {
        let held = reviewers::list_findings(&board, PROJECT, TREE).unwrap();
        held.unwrap().findings
    };
    assert_eq!(list(), run.kept, "nothing was recorded");

    let verified = judge(PROJECT, TREE, Judgement::Verified).unwrap();
    assert_eq!(verified.state, FindingState::Verified);
    assert_eq!(verified.judged_by.as_deref(), Some("person"));
    assert_eq!(list()[0], verified);
    judge(PROJECT, TREE, Judgement::Dropped).unwrap();
    assert_eq!(list(), run.kept[1..]);
}

#[tokio::test]
async fn a_checkout_another_task_took_since_the_sheet_opened_keeps_nothing_on_it() {
    let f = Fixture::new();
    let board = f.board();
    let (seen, now) = (a_task("T-1"), a_task("T-2"));
    board.create_task(&now, &MoveActor::Person).unwrap();
    let run = f
        .kept(&board, Some(&seen), &printing(TWO_FINDINGS), DIFF)
        .await;
    assert!(run.kept.is_empty());
    assert!(run.not_kept.unwrap().contains("no longer held it"));
    let held = reviewers::list_findings(&board, PROJECT, TREE).unwrap();
    assert_eq!(held.unwrap().findings, []);
}

#[tokio::test]
async fn a_stop_reaches_a_run_whose_board_has_not_answered() {
    let f = Fixture::new();
    let board = f.board();
    let command = f.reviewer("partner", "exec sleep 30\n");
    let request = f.request("rv-board-busy", "partner", &command);
    let task = a_task("T-1");
    board.create_task(&task, &MoveActor::Person).unwrap();
    // A verdict holds the store's one connection while its merge runs.
    let (locked, wait) = std::sync::mpsc::channel();
    let (release, released) = std::sync::mpsc::channel::<()>();
    let busy = board.clone();
    let holder = std::thread::spawn(move || {
        let task = busy.task(&task.id).unwrap().unwrap();
        let now = tervin_core::now();
        busy.decide_verdict(
            &task,
            None,
            Verdict::SendBack,
            Some("no"),
            false,
            now,
            |_| {
                locked.send(()).unwrap();
                released.recv().unwrap();
                Ok(())
            },
        )
        .unwrap();
    });
    wait.recv().unwrap();
    let file = f.file();
    let tree = Some(TREE.to_string());
    let run = reviewers::run_and_keep(&file, request, board, PROJECT.into(), tree, None);
    let (run, stopped) = tokio::join!(run, async {
        let mut stopped = false;
        for _ in 0..100 {
            stopped = reviewers::stop("rv-board-busy").await;
            if stopped {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        release.send(()).unwrap();
        if !stopped {
            // Registered only once the board answered: end it, so the test can say so.
            while !reviewers::stop("rv-board-busy").await {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        }
        stopped
    });
    holder.join().unwrap();
    assert!(stopped, "Stop found no run while the board was busy");
    assert_eq!(run.unwrap().answer.outcome, Outcome::Stopped);
}
