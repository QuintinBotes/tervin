//! Routines firing (spec 030, US2), over a real Git repository, a real board and Ledger, the
//! launch a person's own press makes, and a real ACP agent on a real pipe. The time is handed
//! in, so no test waits for one.
//!
//! What is not here: the half-minute loop itself, and `launch_prepared`, which needs a
//! window's application. `launch` below stands where it does, around the same
//! `attempt_launch` and the same hold.

mod throwaway_home;

use std::cell::RefCell;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use agent_runtime::profile::AgentProfile;
use agent_runtime::runtime::AgentSession;
use jiff::ZonedDateTime;
use tervin_app::commands::CommandError;
use tervin_app::routines::{self, Claimed};
use tervin_app::state::AppState;
use tervin_app::work::{
    attempt_launch, create_task, launch_error, launch_isolation, move_task, prepare_launch,
    project_key, routine_may_start, PreparedLaunch, TaskDraft,
};
use tervin_core::{Isolation, Timestamp};
use tervin_work::{
    Day, FireOutcome, FireTaskOutcome, MoveActor, Routine, RoutineDraft, RoutineFire, Task,
    TaskStatus,
};

/// Starting Python and three JSON-RPC exchanges take milliseconds. Twenty seconds is a
/// loaded machine, and reaching it is a failure.
const TIMEOUT: Duration = Duration::from_secs(20);

/// `HOME` is process-wide and names the databases, so one test has it at a time.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

/// An ACP agent that asks, on its prompt, to run a command, and says in `argv[1]` that it
/// was answered. Nothing answers it here, so that file must never exist.
const ASKING_AGENT: &str = r#"
import json, sys

def send(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()

for line in sys.stdin:
    if not line.strip():
        continue
    msg = json.loads(line)
    method, mid = msg.get("method"), msg.get("id")
    if method == "initialize":
        send({"jsonrpc": "2.0", "id": mid, "result": {
            "protocolVersion": 1, "agentCapabilities": {}, "authMethods": []}})
    elif method == "session/new":
        send({"jsonrpc": "2.0", "id": mid, "result": {"sessionId": "s1"}})
    elif method == "session/prompt":
        send({"jsonrpc": "2.0", "id": 7, "method": "terminal/create", "params": {
            "sessionId": "s1", "command": "rm", "args": ["-rf", "build/"]}})
    elif mid == 7:
        open(sys.argv[1], "w").write(line)
    elif mid is not None:
        send({"jsonrpc": "2.0", "id": mid, "result": {}})
"#;

struct Fixture {
    _home: throwaway_home::ThrowawayHome,
    repo: tempfile::TempDir,
    state: Arc<AppState>,
    agents: tokio::runtime::Runtime,
    sessions: RefCell<Vec<Box<dyn AgentSession>>>,
    answered: PathBuf,
}

impl Fixture {
    /// `None` on a machine without Git or Python, which is said by the test returning.
    fn new() -> Option<Self> {
        if !git_service::GitService::new().is_available() {
            return None;
        }
        let python = tervin_core::binaries::locate("python3")
            .path()?
            .display()
            .to_string();
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        let state = AppState::new().expect("the state");
        let script = home.path().join("agent.py");
        std::fs::write(&script, ASKING_AGENT).unwrap();
        let answered = home.path().join("answered.json");
        let arbiter = state.arbiter();
        assert!(arbiter.is_some(), "the state wired no arbiter");
        state.agents.write().add_acp_agent(
            agent_runtime::acp::AcpAgentSpec {
                runtime_id: "test-acp".into(),
                display_name: "Test ACP agent".into(),
                binary: python.clone(),
                args: vec![script.display().to_string(), answered.display().to_string()],
                note: String::new(),
                install_hint: String::new(),
            },
            arbiter,
        );
        let f = Self {
            _home: home,
            repo: tempfile::tempdir().unwrap(),
            state,
            agents: tokio::runtime::Runtime::new().unwrap(),
            sessions: RefCell::default(),
            answered,
        };
        f.profile("test-acp", &python);
        *f.state.project_root.lock() = f.root();
        f.git(&["init", "-b", "main"]);
        f.git(&["config", "user.name", "Ada Owner"]);
        f.git(&["config", "user.email", "ada@localhost"]);
        f.git(&["config", "commit.gpgsign", "false"]);
        std::fs::write(f.root().join("file"), "first").unwrap();
        f.git(&["add", "file"]);
        f.git(&["commit", "-m", "first"]);
        Some(f)
    }

    /// Make the one profile, `night`, this runtime and this program.
    fn profile(&self, runtime: &str, binary: &str) {
        let profile: AgentProfile = serde_json::from_value(serde_json::json!({
            "id": "night", "name": "Night agent", "runtime_id": runtime,
            "binary": binary, "model": "m1",
        }))
        .unwrap();
        self.state.profiles.write().profiles = vec![profile];
    }

    fn root(&self) -> PathBuf {
        self.repo.path().canonicalize().unwrap()
    }

    fn project(&self) -> String {
        project_key(&self.root())
    }

    fn git(&self, args: &[&str]) {
        let out = Command::new("git")
            .current_dir(self.root())
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_SYSTEM", "/dev/null")
            .args(args)
            .output()
            .unwrap();
        assert!(out.status.success(), "git {args:?}: {out:?}");
    }

    fn task(&self, title: &str, isolation: Option<Isolation>) -> Task {
        let draft = TaskDraft {
            spec_id: None,
            title: title.into(),
            body: String::new(),
            role_id: None,
            execution_mode: None,
            isolation,
        };
        create_task(&self.state.work, &self.project(), &draft)
            .unwrap()
            .task
    }

    /// A Task a person filed by hand, which is filed ready for an agent.
    fn ready(&self, title: &str) -> Task {
        let task = self.task(title, None);
        assert_eq!(task.status, TaskStatus::ReadyForAgent);
        task
    }

    fn blocked(&self, title: &str) -> Task {
        let task = self.task(title, None);
        let to = TaskStatus::Blocked;
        move_task(&self.state.work, &self.project(), &task.id, to, None).unwrap();
        task
    }

    fn save(&self, id: Option<String>, enabled: bool) -> Result<(), CommandError> {
        self.save_at(id, enabled, "2026-11-16T12:00:00Z")
    }

    fn save_at(&self, id: Option<String>, on: bool, when: &str) -> Result<(), CommandError> {
        let (root, project) = (self.root(), self.project());
        routines::save(&self.state, &root, &project, &draft(id, on), instant(when))
    }

    /// Why the saved routine may not be turned on.
    fn unfit(&self) -> String {
        let refused = self.save(Some(self.routine().id), true).unwrap_err();
        assert_eq!(refused.code, "routine_refused");
        refused.message
    }

    /// The nightly routine, saved switched on.
    fn nightly(&self) -> Routine {
        self.save(None, false).unwrap();
        self.save(Some(self.routine().id), true).unwrap();
        self.routine()
    }

    fn routine(&self) -> Routine {
        let mut all = self.state.work.routines(&self.project()).unwrap();
        assert_eq!(all.len(), 1, "{all:?}");
        all.remove(0)
    }

    fn claim(&self, now: &str) -> Vec<Claimed> {
        routines::claim_due(&self.state.work, &self.project(), || at(now)).unwrap()
    }

    /// Claim what is due at `now` and fire each, starting agents for real.
    fn tick(&self, now: &str) {
        for claimed in self.claim(now) {
            self.fire(&claimed, |prepared| self.launch(prepared));
        }
    }

    fn fire(&self, claimed: &Claimed, launch: impl Fn(PreparedLaunch) -> Result<(), CommandError>) {
        let prepare = |draft: &_| prepare_launch(&self.state, &self.root(), draft);
        routines::fire(&self.state.work, claimed, prepare, launch).unwrap();
    }

    /// `launch_prepared` without its window.
    fn launch(&self, prepared: PreparedLaunch) -> Result<(), CommandError> {
        let runtime = self
            .state
            .agents
            .read()
            .get(&prepared.profile.runtime_id)
            .unwrap();
        let attempt = attempt_launch(
            &self.state.work,
            &self.state.store,
            &self.state.git,
            &prepared,
            &runtime.launch_options(),
            &launch_isolation(&self.state, &self.root()),
            |config| {
                routine_may_start(&self.state, &prepared)?;
                self.state
                    .hold_to(
                        &config.thread_id,
                        config.permission_level,
                        prepared.view.task_id.clone(),
                        None,
                    )
                    .unwrap();
                self.agents
                    .block_on(runtime.launch(config))
                    .map_err(launch_error)
            },
        )?;
        self.sessions.borrow_mut().push(attempt.launched.session);
        Ok(())
    }

    fn newest(&self) -> RoutineFire {
        self.state
            .work
            .newest_fire(&self.routine().id)
            .unwrap()
            .expect("no fire was recorded")
    }

    fn sub(&self) -> String {
        routines::list(&self.state, &self.root()).unwrap().routines[0]
            .sub
            .clone()
    }

    fn status(&self, task: &Task) -> TaskStatus {
        self.state.work.task(&task.id).unwrap().unwrap().status
    }

    fn started(&self) -> usize {
        self.sessions.borrow().len()
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        for session in self.sessions.borrow_mut().drain(..) {
            let _ = self.agents.block_on(session.shutdown());
        }
    }
}

fn draft(id: Option<String>, enabled: bool) -> RoutineDraft {
    RoutineDraft {
        id,
        name: "Nightly".into(),
        at: "02:00".into(),
        days: vec![Day::Tue, Day::Wed],
        profile_id: "night".into(),
        enabled,
    }
}

fn at(text: &str) -> ZonedDateTime {
    text.parse().unwrap()
}

fn instant(text: &str) -> Timestamp {
    Timestamp::parse_rfc3339(text).unwrap()
}

/// 2026-11-17 is a Tuesday.
const DUE: &str = "2026-11-17T02:00:10[Europe/Amsterdam]";

/// A launch that starts nothing, for the tests about which Tasks are reached.
fn pretend(_: PreparedLaunch) -> Result<(), CommandError> {
    Ok(())
}

#[test]
fn a_schedule_fires_once_a_day_and_a_ready_task_is_launched_by_it() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let task = f.ready("Ready");
    let waiting = f.blocked("Not ready");
    let routine = f.nightly();

    f.tick("2026-11-17T01:59:30[Europe/Amsterdam]");
    assert_eq!(f.started(), 0, "it fired before its time");
    f.tick(DUE);
    f.tick("2026-11-17T02:00:40[Europe/Amsterdam]");
    f.tick("2026-11-17T14:00:00[Europe/Amsterdam]");

    assert_eq!(f.started(), 1);
    assert_eq!(f.status(&task), TaskStatus::InProgress);
    assert_ne!(f.status(&waiting), TaskStatus::InProgress);
    let fire = f.newest();
    assert_eq!(fire.outcome, FireOutcome::Fired);
    assert_eq!(fire.fire_key, "2026-11-17");
    assert_eq!(fire.tasks.len(), 1);
    assert_eq!(fire.tasks[0].outcome, FireTaskOutcome::Launched);

    // On the board as well: the move into In progress is not a person's drag.
    let moved = f.state.work.transitions(&task.id).unwrap().pop().unwrap();
    assert_eq!(
        moved.actor,
        MoveActor::Automation {
            rule_id: routine.id.clone()
        }
    );

    // Filed as the routine, naming whose it is, and never as a person's press.
    let runs = f.state.store.all_runs().unwrap();
    assert_eq!(runs.len(), 1);
    assert_eq!(
        runs[0].run.actor,
        block_engine::run::Actor::Trigger {
            name: "Nightly".into()
        }
    );
    let intent: serde_json::Value = serde_json::from_str(&runs[0].run.intent).unwrap();
    assert_eq!(intent["routine"]["id"], routine.id);
    assert_eq!(intent["routine"]["owner"], "Ada Owner");
}

#[test]
fn no_request_a_routines_thread_raises_is_answered_by_the_routine() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    f.ready("Ready");
    f.nightly();
    f.tick(DUE);
    let thread = f.newest().tasks[0].thread_id.clone().expect("a Thread");

    let deadline = Instant::now() + TIMEOUT;
    while routines::thread_now(&f.state, &thread) != routines::ThreadNow::Held {
        assert!(Instant::now() < deadline, "the agent's request never came");
        std::thread::sleep(Duration::from_millis(20));
    }
    // Later looks at the clock answer nothing either.
    f.tick("2026-11-17T02:01:00[Europe/Amsterdam]");
    f.tick("2026-11-17T09:00:00[Europe/Amsterdam]");
    assert_eq!(f.state.rules.pending_requests().len(), 1);
    // Only ever a hold, whose row the recorder may not have written yet.
    let audit = f.state.store.recent_audit(1000).unwrap();
    assert!(
        audit
            .iter()
            .filter(|row| row.phase == "decided")
            .all(|row| row.decision.as_deref() == Some("held")),
        "{audit:?}"
    );
    assert!(!f.answered.exists(), "the agent was answered");
}

#[test]
fn a_window_that_ended_with_tervin_closed_is_said_to_be_missed_and_launches_nothing() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let task = f.ready("Ready");
    f.nightly();
    f.tick("2026-11-17T09:00:00[Europe/Amsterdam]");
    assert_eq!(f.started(), 0);
    assert_eq!(f.status(&task), TaskStatus::ReadyForAgent);
    assert_eq!(f.newest().outcome, FireOutcome::Missed);
    // Dated when its window closed, however much later the absence was found.
    assert_eq!(f.newest().claimed_at, instant("2026-11-17T01:02:00Z"));
    assert_eq!(
        f.sub(),
        "Owner: Ada Owner. Missed 2026-11-17. No fire was recorded between 02:00 and 02:02."
    );
}

#[test]
fn a_routine_that_is_off_launches_nothing_and_misses_nothing() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    f.ready("Ready");
    f.save(None, false).unwrap();
    f.tick(DUE);
    f.tick("2026-11-17T09:00:00[Europe/Amsterdam]");
    assert_eq!(f.started(), 0);
    assert_eq!(f.sub(), "Owner: Ada Owner. It has not fired.");
}

#[test]
fn switched_off_in_the_middle_of_a_fire_the_rest_is_left() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    f.ready("One");
    f.ready("Two");
    let id = f.nightly().id;
    let claimed = f.claim(DUE).remove(0);
    let launched = RefCell::new(0);
    f.fire(&claimed, |prepared| {
        *launched.borrow_mut() += 1;
        f.save(Some(id.clone()), false).unwrap();
        pretend(prepared)
    });
    assert_eq!(*launched.borrow(), 1);
    let fire = f.newest();
    assert_eq!(fire.left_over, Some(1));
    assert!(fire.reason.unwrap().contains("turned off or changed"));
}

#[test]
fn switched_off_after_the_checkout_and_before_the_agent_nothing_starts() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let task = f.ready("Ready");
    let id = f.nightly().id;
    let claimed = f.claim(DUE).remove(0);
    f.fire(&claimed, |prepared| {
        f.save(Some(id.clone()), false).unwrap();
        f.launch(prepared)
    });
    assert_eq!(f.started(), 0);
    let fire = f.newest();
    assert_eq!(fire.tasks[0].outcome, FireTaskOutcome::Refused);
    assert_ne!(f.status(&task), TaskStatus::InProgress);
}

#[test]
fn turned_off_and_on_again_before_the_agent_the_fire_under_way_starts_nothing() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    f.ready("Ready");
    let id = f.nightly().id;
    let claimed = f.claim(DUE).remove(0);
    f.fire(&claimed, |prepared| {
        f.save(Some(id.clone()), false).unwrap();
        f.save_at(Some(id.clone()), true, "2026-11-17T01:00:20Z")
            .unwrap();
        f.launch(prepared)
    });
    assert_eq!(f.started(), 0);
}

#[test]
fn a_task_a_person_took_out_of_ready_during_the_fire_is_not_launched() {
    // Review finding 3. Blocked to In progress is a move a person's own launch may make.
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let older = f.ready("Taken out while the newer one launches");
    let newer = f.ready("Taken out during its own launch");
    f.nightly();
    let claimed = f.claim(DUE).remove(0);
    let take_out = |task: &Task| {
        let to = TaskStatus::Blocked;
        move_task(&f.state.work, &f.project(), &task.id, to, None).unwrap();
    };
    f.fire(&claimed, |prepared| {
        take_out(&newer);
        take_out(&older);
        f.launch(prepared)
    });
    assert_eq!(f.started(), 0);
    let fire = f.newest();
    assert_eq!(fire.tasks.len(), 2);
    for row in &fire.tasks {
        assert_eq!(row.outcome, FireTaskOutcome::Refused, "{fire:?}");
    }
    assert_eq!(f.status(&older), TaskStatus::Blocked);
}

#[test]
fn another_project_opened_during_the_checkout_starts_nothing() {
    // Review finding 4.
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    f.ready("Ready");
    f.nightly();
    let claimed = f.claim(DUE).remove(0);
    f.fire(&claimed, |prepared| {
        *f.state.project_root.lock() = PathBuf::from("/elsewhere");
        f.launch(prepared)
    });
    assert_eq!(f.started(), 0);
    let fire = f.newest();
    assert_eq!(fire.tasks[0].outcome, FireTaskOutcome::Refused, "{fire:?}");
}

#[test]
fn a_look_that_was_held_up_past_the_window_fires_nothing() {
    // Review finding 7: the Mac slept between reading the clock and taking the date.
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    f.ready("Ready");
    f.nightly();
    let reads = RefCell::new(vec!["2026-11-17T09:00:00[Europe/Amsterdam]", DUE]);
    let clock = || at(reads.borrow_mut().pop().unwrap());
    let claimed = routines::claim_due(&f.state.work, &f.project(), clock).unwrap();
    assert!(claimed.is_empty());
    let fire = f.newest();
    assert_eq!(fire.outcome, FireOutcome::Refused);
    assert!(fire.reason.unwrap().contains("had passed"));
}

#[test]
fn an_agent_that_started_and_could_not_be_recorded_is_launched_and_says_so() {
    // Review finding 8.
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    f.ready("Ready");
    f.nightly();
    let claimed = f.claim(DUE).remove(0);
    f.fire(&claimed, |_| {
        Err::<(), _>(CommandError {
            code: "launch_persistence".into(),
            message: "Agent started, but the ledger row could not be written.".into(),
        })
    });
    assert_eq!(f.newest().tasks[0].outcome, FireTaskOutcome::Launched);
    let sub = f.sub();
    assert!(sub.contains("1 launched, "), "{sub}");
    assert!(sub.contains("ledger row could not be written"), "{sub}");
}

#[test]
fn one_task_that_does_not_read_does_not_stop_the_others() {
    // Review finding 12.
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let torn = f.ready("Torn");
    f.ready("Fine");
    f.nightly();
    rusqlite::Connection::open(tervin_core::paths::board_db())
        .unwrap()
        .execute(
            "UPDATE tasks SET isolation = 'later' WHERE id = ?1",
            [torn.id.as_str()],
        )
        .unwrap();
    let claimed = f.claim(DUE).remove(0);
    f.fire(&claimed, pretend);
    let fire = f.newest();
    assert_eq!(fire.outcome, FireOutcome::Fired);
    assert_eq!(fire.tasks.len(), 1);
    assert!(fire.reason.unwrap().contains("1 Task could not be read"));
}

#[test]
fn an_agent_whose_requests_are_not_held_is_refused_at_save_and_again_at_the_fire() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let task = f.ready("Ready");
    f.nightly();
    // The routine was saved for an agent that qualified; its profile now names another.
    f.profile("claude-code", "/bin/sh");
    f.tick(DUE);
    assert_eq!(f.started(), 0);
    assert_eq!(f.status(&task), TaskStatus::ReadyForAgent);
    let fire = f.newest();
    assert_eq!(fire.outcome, FireOutcome::Refused);
    assert!(fire.tasks.is_empty(), "{fire:?}");
    let why = "A routine launches only an agent whose permission requests are held";
    assert!(fire.reason.unwrap().starts_with(why));
    assert!(f.sub().contains("Not fired at"), "{}", f.sub());

    assert!(f.unfit().starts_with(why), "{}", f.unfit());
    // Turning it off is never refused for its agent.
    f.save(Some(f.routine().id), false).unwrap();
}

#[test]
fn a_program_named_by_a_relative_path_is_refused_at_save_and_at_the_fire() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    f.ready("Ready");
    f.nightly();
    // Both run from here, and from the checkout a launch changes into they name another file.
    let climbing = format!("{}bin/sh", "../".repeat(40));
    let searched = format!("{}bin", "../".repeat(40));
    let refused = |binary: &str, path: Option<&str>| {
        f.profile("test-acp", binary);
        if let Some(path) = path {
            let mut profiles = f.state.profiles.write();
            profiles.profiles[0].env = [("PATH".to_string(), path.to_string())].into();
        }
        f.unfit()
    };
    assert!(refused("no-such-agent-anywhere", None).contains("no-such-agent-anywhere"));
    assert!(refused(&climbing, None).contains("by a relative path"));
    assert!(refused("sh", Some(&searched)).contains("by a relative path"));
    f.tick(DUE);
    assert_eq!(f.started(), 0);
    let fire = f.newest();
    assert_eq!(fire.outcome, FireOutcome::Refused);
    assert!(fire.reason.unwrap().contains("by a relative path"));
}

#[test]
fn a_removed_agent_is_said_on_the_routines_row() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    f.ready("Ready");
    f.nightly();
    f.state.profiles.write().profiles.clear();
    f.tick(DUE);
    assert_eq!(f.started(), 0);
    assert_eq!(f.newest().outcome, FireOutcome::Refused);
    assert!(
        f.sub().contains("no longer in Settings"),
        "the row says: {}",
        f.sub()
    );
}

#[test]
fn a_fire_starts_ten_and_says_what_it_left() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let tasks: Vec<_> = (0..12).map(|n| f.ready(&format!("Task {n}"))).collect();
    f.nightly();
    let claimed = f.claim(DUE).remove(0);
    f.fire(&claimed, pretend);
    let fire = f.newest();
    assert_eq!(fire.tasks.len(), routines::LAUNCHES_PER_FIRE);
    assert_eq!(fire.left_over, Some(2));
    // Newest first, so what is left is the two oldest.
    for left in &tasks[..2] {
        assert!(!fire.tasks.iter().any(|t| t.task_id == left.id));
    }
    assert!(
        f.sub().ends_with("2 left for the next fire."),
        "{}",
        f.sub()
    );
}

#[test]
fn a_task_a_routine_may_not_launch_is_refused_and_the_others_launch() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let fine = f.ready("Fine");
    let contained = f.task("Contained", Some(Isolation::Container));
    let outside = f.blocked("Made ready by a tool");
    f.state
        .work
        .move_task(
            &outside.id,
            TaskStatus::ReadyForAgent,
            &MoveActor::External {
                tool: "orbit".into(),
            },
            None,
            tervin_core::now(),
        )
        .unwrap();
    f.nightly();
    f.tick(DUE);
    let fire = f.newest();
    let outcome = |task: &Task| {
        let row = fire.tasks.iter().find(|t| t.task_id == task.id).unwrap();
        (row.outcome, row.reason.clone())
    };
    assert_eq!(outcome(&fine), (FireTaskOutcome::Launched, None));
    let (refused, why) = outcome(&contained);
    assert_eq!(refused, FireTaskOutcome::Refused);
    assert!(why.unwrap().starts_with("It launches in a container"));
    let (refused, why) = outcome(&outside);
    assert_eq!(refused, FireTaskOutcome::Refused);
    assert!(why.unwrap().starts_with("No person made it ready"));
    assert_eq!(f.started(), 1);
    assert_eq!(f.status(&contained), TaskStatus::ReadyForAgent);
    assert_eq!(f.status(&outside), TaskStatus::ReadyForAgent);
    assert!(f.sub().contains("1 launched; 2 refused, "), "{}", f.sub());
}

#[test]
fn a_launch_that_failed_at_the_agents_start_is_failed_and_not_refused() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    f.ready("Ready");
    f.nightly();
    // It resolves, and it speaks no ACP.
    f.profile("test-acp", "/usr/bin/false");
    f.tick(DUE);
    let fire = f.newest();
    assert_eq!(fire.outcome, FireOutcome::Fired);
    assert_eq!(fire.tasks[0].outcome, FireTaskOutcome::Failed, "{fire:?}");
    assert!(fire.tasks[0].reason.is_some());
}

#[test]
fn another_project_opened_in_the_middle_of_a_fire_stops_it() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    f.ready("Ready");
    f.nightly();
    let claimed = f.claim(DUE).remove(0);
    routines::fire(
        &f.state.work,
        &claimed,
        |_| {
            Err(CommandError {
                code: routines::PROJECT_LEFT.into(),
                message: "Another project was opened.".into(),
            })
        },
        |_| -> Result<(), CommandError> { panic!("launched in a project the window left") },
    )
    .unwrap();
    let fire = f.newest();
    assert_eq!(fire.left_over, Some(1));
    assert!(fire.tasks.is_empty());
    assert_eq!(fire.reason.as_deref(), Some("Another project was opened."));
}

#[test]
fn nothing_a_repository_carries_makes_or_turns_on_a_routine() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let routine =
        r#"{"name":"Nightly","enabled":true,"at":"02:00","days":["tue"],"profile_id":"night"}"#;
    for name in [
        "routines.json",
        "routines/nightly.json",
        "launch/nightly.json",
    ] {
        let path = f.root().join(".tervin").join(name);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, routine).unwrap();
    }
    f.ready("Ready");
    f.tick(DUE);
    assert_eq!(f.started(), 0);
    assert!(f.state.work.routines(&f.project()).unwrap().is_empty());
}

#[test]
fn a_save_sent_from_a_project_that_is_no_longer_open_is_refused() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let now = tervin_core::now();
    let elsewhere = project_key(Path::new("/elsewhere"));
    routines::save(&f.state, &f.root(), &elsewhere, &draft(None, false), now)
        .expect_err("saved into a project the form was not drawn from");
    assert!(f.state.work.routines(&f.project()).unwrap().is_empty());
}
