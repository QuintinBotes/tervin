//! A project's checks, run on a Task's work when its Thread finishes (spec 001, US4).
//!
//! Real processes in real directories, a real board file and a real Ledger. The person who
//! answers a held check is the test, through the two calls `rules_resolve` makes.

#[path = "support/shown.rs"]
mod shown;
use shown::shown;

use std::path::PathBuf;
use std::sync::Arc;

use block_engine::run::{Actor, Gate, Outcome, SealedRun};
use parking_lot::Mutex;
use rules_engine::{
    ApprovalOutcome, ApprovalRequest, ApprovalScope, Effect, Pattern, PolicyRule, RulesEngine,
};
use tervin_app::gates::{self, Host};
use tervin_app::recorder::Recorder;
use tervin_app::state::{HeldAnswer, Holds};
use tervin_app::work;
use tervin_core::ThreadId;
use tervin_work::{
    ExecutionMode, GateResult, Isolation, MoveActor, ProjectGate, Store, Task, TaskGate, TaskId,
    TaskStatus,
};

struct World {
    dir: tempfile::TempDir,
    board: Arc<Store>,
    recorder: Arc<Recorder>,
    rules: Arc<RulesEngine>,
    holds: Arc<Holds>,
    task: Task,
}

impl World {
    /// A Task in progress in a worktree, and a project with these checks, each named by its
    /// own command. Rules lets `touch` and `sh` run, so a test says only what differs.
    fn with(commands: &[&str]) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let worktree = dir.path().join("worktree");
        std::fs::create_dir(&worktree).unwrap();
        // A Task's worktree is cut from a repository, and a check does not run without one (#922).
        let made = std::process::Command::new("git")
            .args(["init", "-q"])
            .arg(dir.path())
            .output()
            .unwrap();
        assert!(made.status.success(), "{made:?}");
        let board = Store::open(&dir.path().join("board.sqlite3")).unwrap();
        let now = tervin_core::now();
        let task = Task {
            id: TaskId::new(),
            project_root: dir.path().display().to_string(),
            spec_id: None,
            key: "T-1".into(),
            title: "Retry the charge".into(),
            body: String::new(),
            status: TaskStatus::InProgress,
            role_id: None,
            execution_mode: ExecutionMode::SingleAgent,
            isolation: Isolation::Worktree,
            branch: Some("t-1".into()),
            worktree: Some(worktree.display().to_string()),
            port: None,
            thread_id: Some(ThreadId::new()),
            created_at: now,
            updated_at: now,
            archived_at: None,
        };
        board.create_task(&task, &MoveActor::Person).unwrap();
        let gates: Vec<_> = commands
            .iter()
            .map(|command| ProjectGate {
                name: command.to_string(),
                command: command.to_string(),
            })
            .collect();
        board
            .save_project_gates(&task.project_root, &[], &gates)
            .unwrap();
        let ledger = Arc::new(block_engine::Store::open_in_memory().unwrap());
        let world = Self {
            dir,
            board: Arc::new(board),
            recorder: Arc::new(Recorder::new(ledger).unwrap()),
            rules: Arc::new(RulesEngine::new()),
            holds: Arc::new(Holds::default()),
            task,
        };
        for prefix in ["touch", "sh"] {
            world.rule(prefix, Effect::Allow);
        }
        world
    }

    fn rule(&self, prefix: &str, effect: Effect) {
        let pattern = Pattern::Prefix {
            prefix: prefix.into(),
        };
        self.rules
            .add_rule(PolicyRule::new(prefix, pattern, effect));
    }

    fn worktree(&self) -> PathBuf {
        self.dir.path().join("worktree")
    }

    fn script(&self, name: &str, text: &str) {
        std::fs::write(self.worktree().join(name), text).unwrap();
    }

    fn host(&self, asked: impl Fn(&ApprovalRequest) + Send + 'static) -> Host {
        Host {
            board: self.board.clone(),
            recorder: self.recorder.clone(),
            rules: self.rules.clone(),
            holds: self.holds.clone(),
            warden_cli: None,
            changed: Box::new(|| {}),
            asked: Box::new(asked),
        }
    }

    /// Run the checks, with `answer` as the person asked about a held one.
    fn run(&self, answer: ApprovalOutcome) -> (Vec<TaskGate>, usize) {
        let asked = Arc::new(Mutex::new(0));
        let (rules, holds, count) = (self.rules.clone(), self.holds.clone(), asked.clone());
        let host = self.host(move |request| {
            *count.lock() += 1;
            assert!(request.thread_id.is_some());
            let held = match &answer {
                ApprovalOutcome::Deny { reason } => HeldAnswer::Denied {
                    reason: reason.clone().unwrap_or_default(),
                },
                _ => HeldAnswer::Approved,
            };
            rules.resolve(&request.id, answer.clone());
            holds.release(&request.id, held);
        });
        gates::run(&host, &self.task.id).unwrap();
        let asked = *asked.lock();
        (self.board.task_gates(&self.task.id).unwrap(), asked)
    }

    /// What Tervin answers when the agent on `thread` says its task `subject` is complete.
    fn complete(&self, thread: &ThreadId, subject: &str) -> Result<Option<String>, String> {
        use agent_runtime::runtime::HostHooks;
        let checks = gates::Completion {
            board: self.board.clone(),
            recorder: self.recorder.clone(),
        };
        tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap()
            .block_on(checks.task_completed(thread, subject))
    }

    /// What the Ledger holds of the Task, oldest first.
    fn runs(&self) -> Vec<SealedRun> {
        let mut runs = self
            .recorder
            .rows()
            .store
            .list_runs(Some(&self.task.id), None, 100, None)
            .unwrap();
        runs.reverse();
        runs
    }
}

fn once() -> ApprovalOutcome {
    ApprovalOutcome::Approve {
        scope: ApprovalScope::Once,
    }
}

fn no() -> ApprovalOutcome {
    ApprovalOutcome::Deny {
        reason: Some("not now".into()),
    }
}

#[test]
fn checks_run_in_order_where_the_work_is_and_stop_at_the_first_that_fails() {
    let world = World::with(&["touch one", "sh two.sh", "touch three"]);
    world.script("two.sh", "ls one && echo 'and it broke' && exit 4");
    let (gates, _) = world.run(once());
    assert_eq!(gates.len(), 2);
    assert_eq!(
        (gates[0].result, &*gates[0].said),
        (GateResult::Pass, "exit 0")
    );
    assert_eq!(
        (gates[1].result, &*gates[1].said),
        (GateResult::Fail, "exit 4")
    );
    // Its own words, kept apart from what Tervin saw.
    assert_eq!(gates[1].output, "one\nand it broke");
    assert!(world.worktree().join("one").exists());
    assert!(!world.worktree().join("three").exists());

    let runs = world.runs();
    let seen: Vec<_> = runs
        .iter()
        .map(|sealed| {
            (
                &*sealed.run.intent,
                sealed.run.outcome,
                sealed.run.gate,
                sealed.run.exit_code,
            )
        })
        .collect();
    assert_eq!(
        seen,
        [
            ("touch one", Outcome::Ok, Gate::EnforcedAllow, Some(0)),
            ("sh two.sh", Outcome::Failed, Gate::EnforcedAllow, Some(4)),
        ]
    );
    assert_eq!(
        runs[0].run.actor,
        Actor::Trigger {
            name: "check touch one".into()
        }
    );
    assert_eq!(runs[0].run.thread_id, world.task.thread_id);
}

#[test]
fn a_check_that_needs_a_person_runs_only_once_one_approves_it() {
    let world = World::with(&["touch held"]);
    world.rule("touch held", Effect::RequireApproval);
    let (gates, asked) = world.run(no());
    assert_eq!(asked, 1);
    assert_eq!(gates[0].result, GateResult::Unverified);
    assert_eq!(gates[0].said, "Not run. It was refused: not now");
    assert!(!world.worktree().join("held").exists());
    let runs = world.runs();
    assert_eq!(
        (runs[0].run.outcome, runs[0].run.gate),
        (Outcome::Refused, Gate::EnforcedDeny)
    );

    let (gates, asked) = world.run(once());
    assert_eq!((asked, gates[0].result), (1, GateResult::Pass));
    assert!(world.worktree().join("held").exists());
}

#[test]
fn a_check_approved_after_its_task_has_gone_does_not_run() {
    let world = Arc::new(World::with(&["touch held"]));
    world.rule("touch held", Effect::RequireApproval);
    let inner = world.clone();
    let host = world.host(move |request| {
        inner.board.delete_task(&inner.task.id).unwrap();
        inner.rules.resolve(&request.id, once());
        inner.holds.release(&request.id, HeldAnswer::Approved);
    });
    gates::run(&host, &world.task.id).unwrap();
    assert!(!world.worktree().join("held").exists());
    assert!(world.runs().is_empty());
}

#[test]
fn how_long_a_person_took_to_answer_is_not_how_long_the_check_ran() {
    let world = Arc::new(World::with(&["touch held"]));
    world.rule("touch held", Effect::RequireApproval);
    let inner = world.clone();
    let answered = Arc::new(Mutex::new(None));
    let at = answered.clone();
    let host = world.host(move |request| {
        *at.lock() = Some(tervin_core::now());
        inner.rules.resolve(&request.id, once());
        inner.holds.release(&request.id, HeldAnswer::Approved);
    });
    gates::run(&host, &world.task.id).unwrap();
    assert!(world.runs()[0].run.started_at >= answered.lock().unwrap());
}

#[test]
fn a_check_rules_refuse_is_not_run_and_nobody_is_asked() {
    let world = World::with(&["touch denied", "touch after"]);
    world.rule("touch denied", Effect::Deny);
    let (gates, asked) = world.run(once());
    assert_eq!((asked, gates.len()), (0, 1));
    assert_eq!(gates[0].result, GateResult::Unverified);
    assert!(gates[0]
        .said
        .starts_with("Not run. Tervin Rules refused it"));
    assert!(!world.worktree().join("denied").exists());
    assert!(!world.worktree().join("after").exists());
    assert_eq!(world.runs()[0].run.outcome, Outcome::Refused);
}

#[test]
fn a_check_with_no_rule_about_it_is_classified_as_a_triggers_command_is() {
    let world = World::with(&["rm -rf build"]);
    let build = world.worktree().join("build");
    std::fs::create_dir(&build).unwrap();
    let (gates, asked) = world.run(no());
    assert_eq!((asked, gates[0].result), (1, GateResult::Unverified));
    assert!(build.exists());
}

#[test]
fn a_program_that_is_not_there_says_what_the_shell_said() {
    let world = World::with(&["sh -c no-such-program"]);
    let (gates, _) = world.run(once());
    assert_eq!(gates[0].result, GateResult::Fail);
    assert_eq!(
        gates[0].said,
        "exit 127, which a shell gives for a command it did not find"
    );
}

#[test]
fn work_in_a_container_is_not_run_on_the_mac() {
    let world = World::with(&["touch out"]);
    let mut task = world.task.clone();
    task.isolation = Isolation::Container;
    world.board.update_task(&task).unwrap();
    let (gates, _) = world.run(once());
    assert_eq!(gates[0].result, GateResult::Unverified);
    assert!(gates[0].said.contains("container"), "{}", gates[0].said);
    assert!(!world.worktree().join("out").exists());
}

#[test]
fn a_thread_that_finishes_again_meanwhile_is_checked_again_and_not_twice_at_once() {
    let world = Arc::new(World::with(&["sh count.sh"]));
    world.script("count.sh", "echo ran >> count");
    world.rule("sh count.sh", Effect::RequireApproval);
    let asked = Arc::new(Mutex::new(0));
    let (inner, count) = (world.clone(), asked.clone());
    let host = world.host(move |request| {
        *count.lock() += 1;
        if *count.lock() == 1 {
            assert!(gates::is_running(&inner.task.id));
            let again = inner.host(|_| panic!("a second run started beside the first"));
            gates::run(&again, &inner.task.id).unwrap();
        }
        inner.rules.resolve(&request.id, once());
        inner.holds.release(&request.id, HeldAnswer::Approved);
    });
    gates::run(&host, &world.task.id).unwrap();
    assert_eq!(*asked.lock(), 2);
    let ran = std::fs::read_to_string(world.worktree().join("count")).unwrap();
    assert_eq!(ran.lines().count(), 2);
    assert!(!gates::is_running(&world.task.id));
}

#[test]
fn another_tervin_checking_the_task_is_left_to_it() {
    let world = World::with(&["touch out"]);
    let dir = world.dir.path().join("board.checks");
    std::fs::create_dir(&dir).unwrap();
    let held = std::fs::File::create(dir.join(world.task.id.as_str())).unwrap();
    held.lock().unwrap();
    let host = world.host(|_| {});
    let refused = gates::run(&host, &world.task.id).unwrap_err();
    assert_eq!(refused, "Another Tervin is running this Task's checks.");
    assert!(!gates::is_running(&world.task.id));
    held.unlock().unwrap();
    gates::run(&host, &world.task.id).unwrap();
    assert!(world.worktree().join("out").exists());
}

#[test]
fn a_card_carries_what_its_checks_said() {
    let world = World::with(&["sh no.sh"]);
    world.script("no.sh", "exit 1");
    world.run(once());
    let card = work::list_tasks(
        &world.board,
        &world.task.project_root,
        &work::TaskQuery::default(),
    )
    .unwrap()
    .remove(0);
    assert_eq!(card.gates[0].said, "exit 1");
    assert!(!card.gates_running);
}

#[test]
fn a_project_saves_only_its_own_checks_and_only_whole_ones() {
    let world = World::with(&[]);
    let root = world.dir.path().canonicalize().unwrap();
    let key = root.display().to_string();
    let save = |expected: &str, name: &str, command: &str| {
        let gate = ProjectGate {
            name: name.into(),
            command: command.into(),
        };
        let was = world.board.project_gates(&key).unwrap();
        work::save_gates(&world.board, &root, expected, &was, vec![gate]).map_err(|e| e.code)
    };
    assert_eq!(
        save("/elsewhere", "test", "true").unwrap_err(),
        "project_moved"
    );
    assert_eq!(save(&key, "test", " ").unwrap_err(), "bad_check");
    assert_eq!(
        save(&key, "test", "true\nrm -rf x").unwrap_err(),
        "bad_check"
    );
    assert!(work::list_gates(&world.board, &key).unwrap().is_empty());

    let saved = save(&key, " test ", "no-such-program --all").unwrap();
    assert_eq!(saved[0].gate.name, "test");
    assert!(saved[0]
        .note
        .as_deref()
        .unwrap()
        .contains("no-such-program"));
    // The shell runs these itself, so there is no program to say anything about.
    assert_eq!(save(&key, "test", "cd ui && x").unwrap()[0].note, None);
    assert_eq!(save(&key, "test", "CI=1 x").unwrap()[0].note, None);
}

#[test]
fn a_task_cannot_be_marked_complete_until_each_of_its_checks_has_passed() {
    let world = World::with(&["touch one", "sh two.sh"]);
    world.script("two.sh", "exit 3");
    let thread = world.task.thread_id.clone().unwrap();
    let refused = |subject| world.complete(&thread, subject).unwrap().unwrap();

    let before = refused("write the retry");
    assert!(
        before.contains("no result for this Task's check \"touch one\""),
        "{before}"
    );
    world.run(once());
    let failed = refused("write the retry");
    assert!(failed.contains("\"sh two.sh\" did not pass"), "{failed}");
    assert!(failed.contains("exit 3"), "{failed}");
    assert!(
        failed.contains("sh two.sh"),
        "the agent is told what to run: {failed}"
    );

    world.script("two.sh", "exit 0");
    world.run(once());
    assert_eq!(world.complete(&thread, "write the retry"), Ok(None));

    // Each refusal is in the audit log as Tervin's, with the reason the agent was given.
    assert!(world.recorder.settle(std::time::Duration::from_secs(5)));
    let rows: Vec<_> = world
        .recorder
        .rows()
        .store
        .recent_audit(100)
        .unwrap()
        .into_iter()
        .filter(|row| row.action == "complete: write the retry" && row.phase == "decided")
        .collect();
    let said: Vec<_> = rows
        .iter()
        .map(|row| (row.decision.as_deref(), row.detail.clone()))
        .collect();
    assert_eq!(
        said,
        [
            (Some("denied"), Some(failed.clone())),
            (Some("denied"), Some(before.clone()))
        ]
    );
    assert!(rows
        .iter()
        .all(|row| row.thread_id.as_deref() == Some(thread.as_str())));
}

#[test]
fn a_completion_off_the_board_or_in_a_project_without_checks_is_never_refused() {
    let world = World::with(&[]);
    let thread = world.task.thread_id.clone().unwrap();
    assert_eq!(world.complete(&thread, "anything"), Ok(None));

    let gated = World::with(&["touch one"]);
    assert_eq!(gated.complete(&ThreadId::new(), "anything"), Ok(None));
}

fn git(root: &std::path::Path, args: &[&str]) -> String {
    let out = std::process::Command::new("git")
        .current_dir(root)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_SYSTEM", "/dev/null")
        .args(args)
        .output()
        .unwrap();
    assert!(out.status.success(), "git {args:?}: {out:?}");
    String::from_utf8(out.stdout).unwrap().trim().into()
}

/// SC-001 and SC-002 in one walk, every step through the code the window calls: a spec-kit
/// feature's `tasks.md` imported, its Task launched on an ACP peer over a real pipe in its own
/// worktree, the peer's commit checked by the project's check, and Approve squashing it onto
/// the branch the project is on. Each step but the verdict is a Ledger row naming its Task.
#[test]
fn a_feature_reaches_a_merged_branch_without_leaving_tervin_on_a_fake_host_and_fake_gates() {
    use agent_runtime::runtime::AgentRuntime;
    if !git_service::GitService::new().is_available() {
        return;
    }
    let Some(python) = tervin_core::binaries::locate("python3")
        .path()
        .map(std::path::Path::to_path_buf)
    else {
        return;
    };
    let executor = tokio::runtime::Runtime::new().unwrap();
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("project");
    for (name, text) in [
        ("specs/001-demo/spec.md", "# Feature Specification: Demo\n"),
        (
            "specs/001-demo/tasks.md",
            "# Tasks\n\n## Phase 1: Setup\n\n- [ ] T001 Write feature.txt\n",
        ),
    ] {
        let path = root.join(name);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }
    git(&root, &["init", "-q", "-b", "main"]);
    git(&root, &["config", "user.name", "Fixture"]);
    git(&root, &["config", "user.email", "fixture@localhost"]);
    git(&root, &["config", "commit.gpgsign", "false"]);
    git(&root, &["add", "-A"]);
    git(&root, &["commit", "-q", "-m", "the feature"]);
    let root = root.canonicalize().unwrap();
    let key = root.display().to_string();
    let board = Arc::new(Store::open(&dir.path().join("board.sqlite3")).unwrap());
    let ledger = Arc::new(block_engine::Store::open_in_memory().unwrap());
    let git_service = git_service::GitService::new();

    // Import: one Task, waiting for an agent.
    let imported = tervin_app::speckit::import(&board, &root, &key, "001-demo").unwrap();
    assert_eq!(imported.created, 1);
    let task = work::list_tasks(&board, &key, &Default::default()).unwrap()[0]
        .task
        .clone();
    assert_eq!(task.status, TaskStatus::ReadyForAgent);

    // Launch, on a peer that commits the line's work when it is prompted.
    let agent = dir.path().join("agent.py");
    std::fs::write(
        &agent,
        r#"import sys,json,os,subprocess
for line in sys.stdin:
 r=json.loads(line)
 method=r.get('method')
 if method=='initialize': result={'protocolVersion':1,'agentCapabilities':{}}
 elif method=='session/new': result={'sessionId':'fixture'}
 elif method=='session/prompt':
  open('feature.txt','w').write('done\n')
  subprocess.run(['git','add','feature.txt'],check=True)
  subprocess.run(['git','-c','user.name=Agent','-c','user.email=agent@localhost','-c','commit.gpgsign=false','commit','-qm','T001'],check=True)
  open(sys.argv[1],'w').write('committed')
  result={'stopReason':'end_turn'}
 else: result={}
 if 'id' in r: print(json.dumps({'jsonrpc':'2.0','id':r['id'],'result':result}),flush=True)
"#,
    )
    .unwrap();
    let marker = dir.path().join("committed");
    let runtime = agent_runtime::acp::AcpRuntime::custom(
        "fixture",
        "Fixture",
        python.display().to_string(),
        vec![agent.display().to_string(), marker.display().to_string()],
    );
    let profile: agent_runtime::profile::AgentProfile = serde_json::from_value(serde_json::json!({
        "id":"fixture", "name":"Fixture", "runtime_id":"fixture", "binary":python, "model":"fixture"
    }))
    .unwrap();
    let options =
        std::collections::HashMap::from([("fixture".to_string(), runtime.launch_options())]);
    let preview = work::preview_launch(
        &board,
        &git_service,
        &root,
        &dir.path().join("trees"),
        &[profile],
        &options,
        &work::LaunchDraft {
            task_id: task.id.to_string(),
            profile_id: Some("fixture".into()),
            ..Default::default()
        },
        &Default::default(),
    )
    .unwrap();
    assert!(
        preview.view.launch_unmet.is_none(),
        "{:?}",
        preview.view.launch_unmet
    );
    let attempt = work::attempt_launch(
        &board,
        &ledger,
        &git_service,
        &preview,
        &options["fixture"],
        &Default::default(),
        |config| {
            executor.block_on(runtime.launch(config)).map_err(|e| {
                tervin_app::commands::CommandError {
                    code: "launch".into(),
                    message: e.to_string(),
                }
            })
        },
    )
    .unwrap();
    let task = attempt.task;
    assert_eq!(task.status, TaskStatus::InProgress);
    let session: Arc<dyn agent_runtime::runtime::AgentSession> = attempt.launched.session.into();
    let _events = attempt.launched.events;
    // The launch sends the Task's title as the first prompt.
    let waited = std::time::Instant::now();
    while !marker.exists() {
        assert!(waited.elapsed().as_secs() < 20, "the peer did not commit");
        std::thread::sleep(std::time::Duration::from_millis(20));
    }

    // The project's check, on the Task's worktree, after the Thread's work.
    board
        .save_project_gates(
            &key,
            &[],
            &[ProjectGate {
                name: "feature".into(),
                command: "test -f feature.txt".into(),
            }],
        )
        .unwrap();
    let rules = Arc::new(RulesEngine::new());
    rules.add_rule(PolicyRule::new(
        "test",
        Pattern::Prefix {
            prefix: "test".into(),
        },
        Effect::Allow,
    ));
    let host = Host {
        board: board.clone(),
        recorder: Arc::new(Recorder::new(ledger.clone()).unwrap()),
        rules,
        holds: Arc::new(Holds::default()),
        warden_cli: None,
        changed: Box::new(|| {}),
        asked: Box::new(|_| panic!("nothing here needs a person")),
    };
    gates::run(&host, &task.id).unwrap();
    let checked = board.task_gates(&task.id).unwrap();
    assert_eq!(checked.len(), 1);
    assert_eq!(checked[0].result, GateResult::Pass, "{}", checked[0].said);

    // Review, and Approve, which squashes the branch onto main.
    executor.block_on(session.shutdown_and_wait()).unwrap();
    let task = work::move_task(&board, &key, &task.id, TaskStatus::InReview, None)
        .unwrap()
        .task;
    let threads = parking_lot::RwLock::new(std::collections::HashMap::new());
    let worktrees = parking_lot::RwLock::new(std::collections::HashMap::from([(
        task.thread_id.clone().unwrap(),
        attempt.worktree.clone(),
    )]));
    let serial = tokio::sync::Mutex::new(());
    let containers = tervin_app::containers::Reaper::new(
        dir.path().join("records"),
        board.clone(),
        git_service.clone(),
    );
    let verdict_host = work::VerdictHost {
        board: board.clone(),
        git: git_service.clone(),
        root: root.clone(),
        threads: &threads,
        worktrees: &worktrees,
        serial: &serial,
        containers: &containers,
        orbit: dir.path().join("orbit"),
    };
    let drawn = shown(&verdict_host, &task.id);
    let done = executor
        .block_on(work::give_verdict_on(
            verdict_host,
            &task.id,
            None,
            tervin_core::Verdict::Approve,
            None,
            None,
            drawn.as_ref(),
        ))
        .unwrap();
    assert_eq!(done.status, TaskStatus::Done);
    assert_eq!(
        std::fs::read_to_string(root.join("feature.txt")).unwrap(),
        "done\n"
    );
    assert!(git(&root, &["log", "--format=%s", "-1"]).contains("T001"));

    // The launch and the check are each a Run naming the Task; the verdict is not one.
    let runs = ledger.list_runs(Some(&task.id), None, 100, None).unwrap();
    let gate_runs = runs
        .iter()
        .filter(|r| matches!(r.run.actor, Actor::Trigger { .. }))
        .count();
    assert_eq!(gate_runs, 1, "{runs:?}");
    assert!(
        runs.len() >= 2,
        "a Run for the launch and one for the check: {runs:?}"
    );
    assert_eq!(board.verdicts(&task.id).unwrap().len(), 1);
}
