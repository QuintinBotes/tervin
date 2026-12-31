//! A Codex Thread that goes on when Tervin closes, as the app sees it (spec 056 T005 to T009,
//! #911): the real quit path, the real arbiter, store and audit, the real holder, and the scripted
//! app-server `agent-runtime`'s own tests drive. No real Codex is started.
//!
//! A quit is `holds::quit` and a relaunch is `AppState::new` over the same home. Registration needs
//! an `AppHandle` and is not driven: what it does with a session is written here once more, in
//! [`World::register`], so what it stores and in what order is not proved by these tests.

#![cfg(target_os = "macos")]

mod throwaway_home;

use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use agent_runtime::hold::{self, Hold, Now};
use agent_runtime::runtime::{ArbiterRequest, LaunchedSession};
use rules_engine::{ApprovalOutcome, ApprovalRequest, ApprovalScope};
use serde_json::{json, Value};
use tervin_app::commands::{
    add_user_rule, keep_session_id, launched_thread, resolve_launch, resolve_request,
    resume_thread_agent, start_thread_agent, CommandError, RuleDraft, StartedThread,
    ThreadPlacement, ThreadStartRequest,
};
use tervin_app::holds::{self, Back, Record, Standing, Told};
use tervin_app::state::{AppState, ThreadRuntime, LEFT_WAITING};
use tervin_core::{AgentIdentity, EventPayload, ThreadId, ThreadState};
use tokio::time::sleep;

/// `AppState::new` reads `HOME`, one value per process: tests take turns.
static HOME: Mutex<()> = Mutex::new(());

/// For interpreter startup on a loaded machine, not a product timeout.
const SOON: Duration = Duration::from_secs(40);

/// Codex's id for the conversation. A UUID, as Codex's own are, because no other is kept.
const SESSION: &str = "0198c0de-0000-7000-8000-000000000001";

/// Held for a person by the classifier.
const LINE: &str = "rm -rf build/";

struct World {
    // The whole test, because every path is found through `HOME`.
    _turn: std::sync::MutexGuard<'static, ()>,
    home: throwaway_home::ThrowawayHome,
    project: PathBuf,
    state: Arc<AppState>,
    /// Where the agent runs, once one was started.
    cwd: PathBuf,
    said: std::cell::Cell<u32>,
}

fn git(dir: &Path, args: &[&str]) {
    let out = Command::new("git")
        .args(["-c", "user.name=t", "-c", "user.email=t@t"])
        .args(["-c", "commit.gpgsign=false"])
        .args(args)
        .current_dir(dir)
        .output()
        .unwrap();
    let said = String::from_utf8_lossy(&out.stderr);
    assert!(out.status.success(), "git {args:?}: {said}");
}

async fn until(what: &str, mut holds: impl FnMut() -> bool) {
    let deadline = Instant::now() + SOON;
    while !holds() {
        assert!(Instant::now() < deadline, "waited too long for {what}");
        sleep(Duration::from_millis(20)).await;
    }
}

fn message(text: &str) -> Value {
    json!({ "method": "item/completed", "params": { "threadId": SESSION, "turnId": "turn_1",
        "item": { "id": text, "type": "agentMessage", "text": text } } })
}

fn asks(id: u64, command: &str) -> Value {
    json!({ "id": id, "method": "item/commandExecution/requestApproval", "params": {
        "threadId": SESSION, "turnId": "turn_1", "itemId": format!("c{id}"), "startedAtMs": 0,
        "command": command, "kind": "command" } })
}

fn command(method: &str, status: &str, exit: Option<i32>) -> Value {
    json!({ "method": method, "params": { "threadId": SESSION, "turnId": "turn_1", "item": {
        "id": "run-1", "type": "commandExecution", "command": "cargo test", "cwd": "/",
        "processId": "7", "status": status, "exitCode": exit, "durationMs": exit.map(|_| 1500) } } })
}

fn once() -> ApprovalOutcome {
    ApprovalOutcome::Approve {
        scope: ApprovalScope::Once,
    }
}

impl World {
    fn start() -> Option<Self> {
        Self::start_with("codex")
    }

    /// Over the scripted `runtime`, which is `codex` or `claude-code`.
    fn start_with(runtime: &str) -> Option<Self> {
        let python = ["/usr/bin/python3", "/opt/homebrew/bin/python3"]
            .into_iter()
            .find(|p| Path::new(p).is_file())?;
        let turn = HOME.lock().unwrap_or_else(|p| p.into_inner());
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        let project = home.path().join("project");
        std::fs::create_dir_all(&project).unwrap();
        git(&project, &["init", "-q", "-b", "main"]);
        std::fs::write(project.join("README"), "hello\n").unwrap();
        git(&project, &["add", "."]);
        git(&project, &["commit", "-q", "-m", "first"]);
        let path = |name: &str| home.path().join(name);
        let peer = match runtime {
            "claude-code" => include_str!("../../agent-runtime/tests/fixtures/fake_claude.py"),
            _ => include_str!("../../agent-runtime/tests/fixtures/fake_app_server.py"),
        };
        std::fs::write(path("peer.py"), peer.replace("thr_1", SESSION)).unwrap();
        let program = format!(
            "#!/bin/sh\nexec {python} {} \"$@\"\n",
            path("peer.py").display()
        );
        std::fs::write(path("codex"), program).unwrap();
        std::fs::set_permissions(path("codex"), std::fs::Permissions::from_mode(0o755)).unwrap();
        let config = tervin_core::paths::config_dir();
        std::fs::create_dir_all(&config).unwrap();
        let profile = format!(
            "default_profile = \"kept\"\n\n[[profile]]\nid = \"kept\"\nname = \"Kept\"\n\
             runtime_id = \"{runtime}\"\nbinary = \"{}\"\nkeep_on_quit = true\n\n[profile.env]\n\
             PEER_SCENARIO = \"script\"\nPEER_LOG = \"{}\"\nFAKE_DIR = \"{}\"\n",
            path("codex").display(),
            path("log").display(),
            home.path().display()
        );
        std::fs::write(config.join("agents.toml"), profile).unwrap();
        Some(Self {
            _turn: turn,
            project,
            state: Self::tervin(),
            cwd: PathBuf::new(),
            home,
            said: 0.into(),
        })
    }

    /// A Tervin over this home, as opening one is.
    fn tervin() -> Arc<AppState> {
        let state = AppState::new().expect("could not build application state");
        state.held.through(env!("CARGO_BIN_EXE_tervin").into());
        state
    }

    fn request(&self, cwd: &Path) -> ThreadStartRequest {
        ThreadStartRequest {
            profile_id: Some("kept".into()),
            cwd: Some(cwd.display().to_string()),
            prompt: "look at the secret parser".into(),
            attachments: Vec::new(),
            model: None,
            effort: None,
            permission_mode: None,
            task_title: Some("Tidy the README".into()),
            resume_id: None,
            share_worktree: false,
            trigger_match: None,
            read_only: false,
            fork_of: None,
            by_hand: true,
        }
    }

    async fn starts(
        &self,
        state: &Arc<AppState>,
        mut request: ThreadStartRequest,
    ) -> Result<StartedThread, CommandError> {
        let resolved = resolve_launch(state, Some("kept"), None, None).unwrap();
        let runtime = resolved.runtime.as_ref();
        let prompt = Some(request.prompt.clone());
        let started = start_thread_agent(state, &resolved.profile, runtime, &mut request, prompt);
        tokio::time::timeout(SOON, started).await.expect("launch")
    }

    /// A Thread started as the composer starts one, and held.
    async fn launched(&mut self) -> ThreadId {
        let started = self
            .starts(&self.state.clone(), self.request(&self.project))
            .await
            .expect("the launch was refused");
        assert_eq!(started.attachment_notices, Vec::<String>::new());
        let id = started.thread_id;
        assert!(self.state.held.has(&id));
        let identity = Self::identity(&self.state);
        let cwd = started.placement.cwd().to_path_buf();
        let title = "Tidy the README".to_string();
        let mut thread =
            launched_thread(identity, id.clone(), cwd.display().to_string(), title, None);
        let worktree = started.placement.worktree().expect("a worktree");
        thread.worktree = Some(worktree.path.display().to_string());
        thread.git_branch = Some(worktree.branch.clone());
        thread.launch = Some(started.launch.clone());
        self.state.store.upsert_thread(&thread).unwrap();
        self.cwd = cwd;
        self.register(&id, started.placement, started.launched);
        let row = || self.row(&id);
        until("the session id", || row().resume_id.is_some()).await;
        id
    }

    fn identity(state: &Arc<AppState>) -> AgentIdentity {
        let runs = resolve_launch(state, Some("kept"), None, None).unwrap();
        let runtime = runs.profile.runtime_id.clone();
        AgentIdentity::new(&runtime, "Kept", tervin_core::Tier::Structured)
    }

    /// Give this window the session, and read it to its end as the app's own drain does.
    fn register(&self, id: &ThreadId, placement: ThreadPlacement, launched: LaunchedSession) {
        Self::register_in(self.state.clone(), id, placement, launched);
    }

    fn register_in(
        state: Arc<AppState>,
        id: &ThreadId,
        placement: ThreadPlacement,
        launched: LaunchedSession,
    ) {
        let identity = Self::identity(&state);
        state.threads.write().insert(
            id.clone(),
            ThreadRuntime {
                session: Arc::from(launched.session),
                profile_id: "kept".into(),
                runtime_id: identity.runtime_id.clone(),
                identity,
                placement,
                task_hold: None,
            },
        );
        state.starting.write().remove(id);
        let (id, mut events) = (id.clone(), launched.events);
        tokio::spawn(async move {
            while let Some(event) = events.recv().await {
                let (state, id) = (state.clone(), id.clone());
                tokio::task::spawn_blocking(move || {
                    let rows = state.recorder.rows();
                    let update = state.agent_blocks.observe(&id, &event);
                    tervin_app::agent_blocks::persist(rows, &update);
                    let _ = keep_session_id(&state.store, &id, &event);
                    if let Some(now) = event.payload.announces_state() {
                        if state.store.set_thread_state(&id, now).is_err() {
                            rows.not_stored(&id);
                        }
                    }
                    if state.store.append_event(&event, None).is_err() {
                        rows.not_stored(&id);
                    }
                })
                .await
                .unwrap();
            }
            tokio::task::spawn_blocking(move || holds::drained(&state, &id));
        });
    }

    async fn quit(&self) -> usize {
        holds::quit(&self.state, Duration::from_secs(20)).await
    }

    /// Open Tervin again and take back what went on. What it is told of each held Thread.
    async fn reopen(&mut self) -> Vec<Told> {
        self.state = Self::tervin();
        self.take_back().await
    }

    async fn take_back(&self) -> Vec<Told> {
        Self::taken_back(&self.state).await
    }

    /// `holds::stop`, with a session it reads given to this window.
    async fn stopped_in(state: &Arc<AppState>, id: &ThreadId) -> Result<(), CommandError> {
        let register = |back: Back| {
            Self::register_in(
                state.clone(),
                &back.thread.id,
                back.placement,
                back.launched,
            );
            std::future::ready(Ok(()))
        };
        holds::stop(state, id, register).await
    }

    /// Stop as `thread_stop` does, up to the worktree.
    async fn stops(&self, id: &ThreadId) -> Result<(), CommandError> {
        Self::stopped_in(&self.state, id).await?;
        let session = (self.state.threads.read().get(id)).map(|t| t.session.clone());
        if let Some(session) = session {
            session.shutdown_and_wait().await.unwrap();
            self.state.threads.write().remove(id);
        }
        holds::stopped(&self.state, id);
        Ok(())
    }

    async fn taken_back(state: &Arc<AppState>) -> Vec<Told> {
        let host = state.clone();
        let register = move |back: Back| {
            Self::register_in(host.clone(), &back.thread.id, back.placement, back.launched);
            std::future::ready(Ok(()))
        };
        holds::take_back(state, register).await.unwrap()
    }

    /// Quit and open again, with the agent let go and taken back.
    async fn across(&mut self) {
        assert_eq!(self.quit().await, 1);
        let told = self.reopen().await;
        assert_eq!(told.len(), 1, "{told:?}");
        assert_eq!(told[0].standing, Standing::Back, "{told:?}");
        assert!(!told[0].others, "{told:?}");
    }

    /// Have the agent print `lines`, and wait until it has.
    async fn say(&self, lines: &[Value]) {
        let n = self.said.get() + 1;
        self.said.set(n);
        let text: String = lines.iter().map(|l| format!("{l}\n")).collect();
        std::fs::write(self.cwd.join("next"), text).unwrap();
        std::fs::rename(self.cwd.join("next"), self.cwd.join(format!("say-{n}"))).unwrap();
        let said = self.cwd.join(format!("said-{n}"));
        until("the agent to say it", || said.exists()).await;
    }

    async fn stored(&self, id: &ThreadId, text: &str) {
        until(text, || self.summaries(id).iter().any(|s| s.contains(text))).await;
    }

    fn summaries(&self, id: &ThreadId) -> Vec<String> {
        let events = self.state.store.thread_events(id, 1000).unwrap();
        events.into_iter().map(|e| e.summary).collect()
    }

    fn row(&self, id: &ThreadId) -> tervin_core::thread::Thread {
        self.state.store.get_thread(id).unwrap().unwrap()
    }

    async fn asked(&self) -> ApprovalRequest {
        let one = || self.state.rules.pending_requests();
        until("the person to be asked", || one().len() == 1).await;
        one().remove(0)
    }

    fn answer(&self, request: &ApprovalRequest, outcome: ApprovalOutcome) -> Value {
        resolve_request(&self.state, request.id.as_str(), outcome, "user")
    }

    fn decided(&self) -> Vec<String> {
        assert!(self.state.recorder.settle(SOON));
        let rows = self.state.store.recent_audit(200).unwrap();
        (rows.into_iter())
            .filter(|row| row.phase == "decided" && row.action == LINE)
            .filter_map(|row| row.decision)
            // Put to a person, which is no answer.
            .filter(|decision| decision != "held")
            .collect()
    }

    /// Whether the agent was told it may run its command, and did.
    fn ran(&self) -> bool {
        self.cwd.join("side-effect").exists()
    }

    fn sql(&self, text: &str) {
        let db = rusqlite::Connection::open(tervin_core::paths::workspace_db()).unwrap();
        db.busy_timeout(SOON).unwrap();
        db.execute_batch(text).unwrap();
    }

    fn deny(&self, state: &AppState) {
        let draft = RuleDraft {
            name: "No cleaning".into(),
            pattern: rules_engine::Pattern::Prefix {
                prefix: "rm -rf".into(),
            },
            effect: rules_engine::Effect::Deny,
            reason: None,
        };
        add_user_rule(state, draft).unwrap();
    }
}

fn holds_dir() -> PathBuf {
    tervin_core::paths::data_dir().join("holds")
}

fn record_path(id: &ThreadId) -> PathBuf {
    holds_dir().join(format!("{}.json", id.as_str()))
}

fn record(id: &ThreadId) -> Record {
    serde_json::from_slice(&std::fs::read(record_path(id)).unwrap()).unwrap()
}

/// End a process this test's own Tervin started, by the id its record proves is that one.
fn kill(process: &hold::Process) {
    assert_eq!(process.now(), Now::Running);
    assert_eq!(unsafe { libc::kill(process.pid as i32, libc::SIGKILL) }, 0);
}

async fn gone(process: &hold::Process) {
    until("a process to be gone", || process.now() == Now::Gone).await;
}

impl Drop for World {
    fn drop(&mut self) {
        let records: Vec<Record> = (std::fs::read_dir(holds_dir()).into_iter().flatten())
            .filter_map(|e| std::fs::read(e.ok()?.path()).ok())
            .filter_map(|text| serde_json::from_slice(&text).ok())
            .collect();
        let sessions: Vec<_> = (self.state.threads.write().drain())
            .map(|(_, t)| t.session)
            .collect();
        let _ = std::thread::spawn(move || {
            let runtime = tokio::runtime::Runtime::new().unwrap();
            runtime.block_on(async {
                for session in sessions {
                    let _ = session.shutdown().await;
                }
                for r in records {
                    let _ = hold::stop_unowned(&Hold {
                        recorded: Some((r.holder, r.agent)),
                        tervin: r.tervin,
                        client: r.client,
                        build: r.build,
                        socket: r.socket,
                        unattended: hold::UNATTENDED,
                        reads: None,
                    })
                    .await;
                }
            });
        })
        .join();
    }
}

macro_rules! world {
    () => {{
        let Some(world) = World::start() else {
            eprintln!("skipped: the scripted app-server needs Python");
            return;
        };
        world
    }};
}

// ------------------------------------------------------------------ T005: the quit

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_request_left_at_quit_is_recorded_as_left_waiting_and_not_as_answered() {
    let mut world = world!();
    let id = world.launched().await;
    world.say(&[asks(600, LINE), message("asked")]).await;
    world.stored(&id, "asked").await;
    world.asked().await;
    assert_eq!(world.quit().await, 1);
    assert_eq!(world.decided(), [LEFT_WAITING]);
    let runs = world.state.store.list_runs(None, None, 50, None).unwrap();
    assert!(!runs.iter().any(|r| r.run.intent == LINE), "{runs:?}");
    // And nobody is told it was answered, or that it can be answered by a window that is closing.
    assert!(!world.ran());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn an_approval_given_while_the_audit_is_blocked_and_tervin_quits_is_delivered_or_the_agent_is_ended(
) {
    let mut world = world!();
    let id = world.launched().await;
    world.say(&[asks(600, LINE)]).await;
    let request = world.asked().await;
    let agent = record(&id).agent;
    let db = rusqlite::Connection::open(tervin_core::paths::workspace_db()).unwrap();
    db.busy_timeout(SOON).unwrap();
    db.execute_batch("BEGIN IMMEDIATE").unwrap();
    let state = world.state.clone();
    let answered = tokio::task::spawn_blocking(move || {
        resolve_request(&state, request.id.as_str(), once(), "user")
    });
    sleep(Duration::from_millis(200)).await;
    let quit = {
        let state = world.state.clone();
        tokio::spawn(async move { holds::quit(&state, Duration::from_secs(8)).await })
    };
    sleep(Duration::from_secs(1)).await;
    db.execute_batch("ROLLBACK").unwrap();
    let went_on = quit.await.unwrap();
    let answer = answered.await.unwrap();
    if went_on == 1 {
        // Whole: said, recorded and heard. Or nothing at all, and it is asked again.
        if answer["result"] == "approved" {
            until("the command", || world.ran()).await;
            assert_eq!(world.decided().len(), 1);
        } else {
            assert_eq!(answer["result"], "not_now", "{answer}");
            assert!(!world.ran());
        }
    } else {
        gone(&agent).await;
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_thread_with_any_row_that_could_not_be_stored_is_not_detached() {
    for table in ["events", "blocks", "runs", "audit"] {
        let mut world = world!();
        let id = world.launched().await;
        let agent = record(&id).agent;
        world.sql(&format!(
            "CREATE TRIGGER full BEFORE INSERT ON {table} BEGIN SELECT RAISE(ABORT, 'full'); END;"
        ));
        world
            .say(&[
                command("item/started", "inProgress", None),
                command("item/completed", "completed", Some(0)),
                asks(600, LINE),
                message("told"),
            ])
            .await;
        let request = world.asked().await;
        world.answer(&request, ApprovalOutcome::Deny { reason: None });
        sleep(Duration::from_millis(500)).await;
        world.sql("DROP TRIGGER full;");
        assert_eq!(world.quit().await, 0, "{table}");
        gone(&agent).await;
        let told = world.reopen().await;
        assert_eq!(told[0].standing, Standing::Ended, "{table}: {told:?}");
        assert!(told[0].said.contains("could not be stored"), "{told:?}");
        // Said once, and then it is a Thread like any that ended with Tervin.
        assert!(world.take_back().await.is_empty());
        assert!(world.row(&id).launch.is_some());
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_command_running_across_the_quit_is_one_block_and_one_run_with_its_own_times() {
    let mut world = world!();
    let id = world.launched().await;
    world
        .say(&[command("item/started", "inProgress", None), message("on")])
        .await;
    world.stored(&id, "on").await;
    let started = tervin_core::now();
    assert_eq!(world.quit().await, 1);
    world
        .say(&[command("item/completed", "completed", Some(0))])
        .await;
    let ended = tervin_core::now();
    sleep(Duration::from_secs(2)).await;
    world.reopen().await;
    let runs = || world.state.store.list_runs(None, None, 50, None).unwrap();
    until("its Run", || !runs().is_empty()).await;
    sleep(Duration::from_millis(300)).await;
    let runs = runs();
    assert_eq!(runs.len(), 1, "{runs:?}");
    let run = &runs[0].run;
    assert_eq!(run.exit_code, Some(0));
    let near =
        |a: tervin_core::Timestamp, b: tervin_core::Timestamp| (a - b).as_millis().abs() < 1500;
    assert!(near(run.started_at, started), "{run:?}");
    assert!(near(run.ended_at, ended), "{run:?}");
    let block = run.block_id.as_ref().expect("its Block");
    let block = world.state.store.get_block(block).unwrap().unwrap();
    assert_eq!(block.ended_at, Some(run.ended_at));
    assert_eq!(world.state.store.count_blocks().unwrap(), 1);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_command_asked_about_across_the_quit_starts_with_the_yes_and_is_one_run() {
    // #948: Codex announces the command and then asks, and neither says that it started.
    let mut world = world!();
    let id = world.launched().await;
    let about = |method: &str, status: &str, exit: Option<i32>| {
        let mut line = command(method, status, exit);
        line["params"]["item"]["id"] = "c600".into();
        line["params"]["item"]["command"] = LINE.into();
        line["params"]["item"]["processId"] = Value::Null;
        line
    };
    let started = |world: &World| {
        let events = world.state.store.thread_events(&id, 1000).unwrap();
        let kinds = events.iter().map(|e| e.payload.kind());
        kinds.filter(|k| *k == "command.started").count()
    };
    world
        .say(&[about("item/started", "inProgress", None), asks(600, LINE)])
        .await;
    world.asked().await;
    world.across().await;
    let request = world.asked().await;
    assert_eq!(started(&world), 0);
    sleep(Duration::from_secs(2)).await;
    let answered = tervin_core::now();
    assert_eq!(world.answer(&request, once())["result"], "approved");
    until("the command", || world.ran()).await;
    // Its end is printed with no Tervin running, and read by the next one.
    assert_eq!(world.quit().await, 1);
    world
        .say(&[about("item/completed", "completed", Some(0))])
        .await;
    sleep(Duration::from_secs(2)).await;
    world.reopen().await;
    let runs = || world.state.store.list_runs(None, None, 50, None).unwrap();
    until("its Run", || !runs().is_empty()).await;
    sleep(Duration::from_millis(300)).await;
    let runs = runs();
    assert_eq!(runs.len(), 1, "{runs:?}");
    let late = (runs[0].run.started_at - answered).as_millis();
    assert!(
        (0..1500).contains(&late),
        "{late}ms after the yes: {runs:?}"
    );
    assert_eq!(started(&world), 1);
}

// ------------------------------------------------------------------ T006: the rules

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_command_asked_about_with_no_tervin_running_has_not_run() {
    let mut world = world!();
    let id = world.launched().await;
    let sent = || std::fs::read_to_string(world.home.path().join("log")).unwrap();
    assert_eq!(world.quit().await, 1);
    let before = sent();
    world.say(&[asks(600, LINE)]).await;
    sleep(Duration::from_secs(1)).await;
    assert_eq!(sent(), before, "it was sent something");
    assert!(!world.ran());
    world.reopen().await;
    let request = world.asked().await;
    assert_eq!(request.thread_id.as_ref(), Some(&id));
    assert!(!world.ran());
    assert_eq!(world.answer(&request, once())["result"], "approved");
    until("the command", || world.ran()).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_deny_rule_added_while_tervin_was_closed_decides_the_waiting_request() {
    for of_project in [false, true] {
        let mut world = world!();
        world.launched().await;
        world.say(&[asks(600, LINE)]).await;
        world.asked().await;
        assert_eq!(world.quit().await, 1);
        if of_project {
            std::fs::create_dir_all(world.project.join(".tervin")).unwrap();
            let policy = "rules:\n  - name: No cleaning\n    match: prefix\n    \
                          prefix: rm -rf\n    effect: deny\n";
            std::fs::write(world.project.join(".tervin/policy.yaml"), policy).unwrap();
        } else {
            let other = World::tervin();
            world.deny(&other);
        }
        world.reopen().await;
        let denied = || world.decided().first().map(String::as_str) == Some("denied");
        let deadline = Instant::now() + SOON;
        while !denied() {
            assert!(
                Instant::now() < deadline,
                "{of_project}: {:?}",
                world.decided()
            );
            sleep(Duration::from_millis(50)).await;
        }
        assert!(world.state.rules.pending_requests().is_empty());
        assert!(!world.ran());
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_deny_rule_another_tervin_added_after_the_sheet_opened_refuses_the_approval() {
    let mut world = world!();
    world.launched().await;
    world.say(&[asks(600, LINE)]).await;
    let request = world.asked().await;
    world.deny(&World::tervin());
    let answer = world.answer(&request, once());
    assert_ne!(answer["result"], "approved", "{answer}");
    sleep(Duration::from_millis(500)).await;
    assert!(!world.ran());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_rule_that_cannot_be_read_leaves_the_agent_held() {
    let mut world = world!();
    let id = world.launched().await;
    world.say(&[asks(600, LINE)]).await;
    let request = world.asked().await;
    let junk = format!("{}junk", tervin_app::state::USER_RULE_PREFIX);
    world.state.store.kv_set(&junk, "not a rule").unwrap();
    // An approval first: it may be the one that rule would refuse.
    let answer = world.answer(&request, once());
    assert_eq!(answer["result"], "not_now", "{answer}");
    let why = answer["notice"].as_str().unwrap();
    assert!(why.contains("could not be read"), "{why}");
    assert_eq!(world.state.rules.pending_requests().len(), 1);
    assert_eq!(world.quit().await, 1);
    let told = world.reopen().await;
    assert_eq!(told[0].standing, Standing::Kept, "{told:?}");
    assert!(told[0].said.contains("could not be read"), "{told:?}");
    assert_eq!(record(&id).agent.now(), Now::Running);
    assert!(world.state.rules.pending_requests().is_empty());
    assert!(!world.ran());
    // The project's file is read as strictly, and the agent comes back once both can be read.
    world.state.store.kv_delete(&junk).unwrap();
    let policy = world.project.join(".tervin/policy.yaml");
    std::fs::create_dir_all(policy.parent().unwrap()).unwrap();
    std::fs::write(&policy, "rules: nonsense\n").unwrap();
    let told = world.take_back().await;
    assert_eq!(told[0].standing, Standing::Kept, "{told:?}");
    std::fs::remove_file(&policy).unwrap();
    assert_eq!(world.take_back().await[0].standing, Standing::Back);
    world.asked().await;
}

// ------------------------------------------------------------------ T007: coming back

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_grant_given_before_the_quit_does_not_answer_after_it() {
    let mut world = world!();
    let id = world.launched().await;
    // Codex's own requests take one answer each and use no grant, so this is the same question from
    // a caller that does.
    let ask = |world: &World| {
        let (arbiter, thread, cwd) = (
            world.state.arbiter().unwrap(),
            id.clone(),
            world.cwd.display().to_string(),
        );
        tokio::spawn(async move {
            let input = json!({ "command": LINE });
            let request = ArbiterRequest {
                thread_id: &thread,
                runtime_id: "codex",
                tool_name: "execute",
                input: &input,
                files: &[],
                cwd: &cwd,
                wait: None,
                answering: tervin_core::risk::Answering::Policy,
                call_id: None,
            };
            arbiter.decide(request).await
        })
    };
    let first = ask(&world);
    let request = world.asked().await;
    let scope = ApprovalScope::Task {
        thread_id: id.clone(),
    };
    let answer = world.answer(&request, ApprovalOutcome::Approve { scope });
    assert_eq!(answer["result"], "approved");
    first.await.unwrap();
    // It answers until the quit.
    tokio::time::timeout(SOON, ask(&world))
        .await
        .unwrap()
        .unwrap();
    world.across().await;
    let after = ask(&world);
    world.asked().await;
    assert!(!after.is_finished());
    after.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_thread_whose_worktree_was_replaced_is_not_taken_back_and_not_ended() {
    let mut world = world!();
    let id = world.launched().await;
    let own = record(&id);
    assert_eq!(world.quit().await, 1);
    // The agent goes on in the directory it was started in, wherever that is moved.
    let moved = own.worktree.with_extension("moved");
    std::fs::rename(&own.worktree, &moved).unwrap();
    std::fs::create_dir_all(&own.worktree).unwrap();
    let told = world.reopen().await;
    assert_eq!(told[0].standing, Standing::Kept, "{told:?}");
    assert!(told[0].can_stop);
    assert_eq!(own.agent.now(), Now::Running);
    std::fs::remove_dir(&own.worktree).unwrap();
    std::fs::rename(&moved, &own.worktree).unwrap();
    assert_eq!(world.take_back().await[0].standing, Standing::Back);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_held_thread_older_than_the_retention_is_not_pruned() {
    let mut world = world!();
    let id = world.launched().await;
    world.say(&[message("before")]).await;
    world.stored(&id, "before").await;
    assert_eq!(world.quit().await, 1);
    let days = |days| tervin_app::commands::set_history_retention(world.state.clone(), days);
    days(30).await.unwrap();
    world.sql(
        "UPDATE threads SET updated_at = '2001-01-01T00:00:00Z';
         UPDATE events SET ts = '2001-01-01T00:00:00Z';",
    );
    let told = world.reopen().await;
    assert_eq!(told[0].standing, Standing::Back, "{told:?}");
    assert!(world.summaries(&id).iter().any(|s| s.contains("before")));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_thread_that_was_waiting_comes_back_waiting() {
    let mut world = world!();
    let id = world.launched().await;
    world.say(&[asks(600, LINE)]).await;
    world.asked().await;
    let waiting = || world.row(&id).state;
    let before = {
        let known = |s: ThreadState| s != ThreadState::Starting && s != ThreadState::Executing;
        until("it to be waiting", || known(waiting())).await;
        waiting()
    };
    world.across().await;
    assert_eq!(world.row(&id).state, before);
    let request = world.asked().await;
    assert_eq!(request.thread_id.as_ref(), Some(&id));
    // And one asking is one row on the timeline, whoever answers it.
    let events = world.state.store.thread_events(&id, 1000).unwrap();
    let rows = events
        .iter()
        .filter(|e| matches!(e.payload, EventPayload::PermissionRequested { .. }));
    assert_eq!(rows.count(), 1);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn the_record_of_a_held_agent_is_its_owners_and_holds_nothing_it_said_or_was_told() {
    let mut world = world!();
    let id = world.launched().await;
    world.say(&[message("a private answer")]).await;
    world.stored(&id, "a private answer").await;
    assert_eq!(world.quit().await, 1);
    let mode = |p: &Path| std::fs::metadata(p).unwrap().permissions().mode() & 0o777;
    assert_eq!(mode(&holds_dir()), 0o700);
    assert_eq!(mode(&record_path(&id)), 0o600);
    let text = std::fs::read_to_string(record_path(&id)).unwrap();
    for never in ["secret parser", "private answer", "Tidy", "PEER_"] {
        assert!(!text.contains(never), "{never}: {text}");
    }
    // A Tervin that knows nothing of the record finds nothing to resume.
    assert!(world.row(&id).launch.is_none());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn an_agent_something_else_took_while_tervin_was_closed_is_said_when_it_comes_back() {
    let mut world = world!();
    let id = world.launched().await;
    world.across().await;
    assert_eq!(world.quit().await, 1);
    // What a program that got past the check leaves behind: one take more than Tervin's own.
    let mut held = record(&id);
    held.owners -= 1;
    held.write().unwrap();
    let told = world.reopen().await;
    assert!(told[0].others, "{told:?}");
    assert!(
        told[0].said.contains("Something else took it over"),
        "{told:?}"
    );
}

// ------------------------------------------------------------------ T008: lost, and not ours

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_killed_holder_is_reported_lost_and_never_ended() {
    let mut world = world!();
    let id = world.launched().await;
    assert_eq!(world.quit().await, 1);
    let held = record(&id);
    kill(&held.holder);
    gone(&held.holder).await;
    // Its pipes are gone, so this agent goes with them, unseen.
    gone(&held.agent).await;
    let told = world.reopen().await;
    assert_eq!(told[0].standing, Standing::Lost, "{told:?}");
    let said = told[0].said.to_lowercase();
    assert!(said.contains("lost"), "{said}");
    for never in ["ended", "exited", "stopped", "finished", "completed"] {
        assert!(!said.contains(never), "{said}");
    }
    // Nothing is left of it, so the Thread can be gone on with.
    assert!(told[0].can_resume);
    assert!(world.row(&id).launch.is_some());
    assert!(!record_path(&id).exists());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn an_agent_that_outlived_its_holder_blocks_resume_and_is_named() {
    let mut world = world!();
    let id = world.launched().await;
    assert_eq!(world.quit().await, 1);
    // An agent whose holder went and which did not: a process this test started stands for it.
    let mut sleeper = Command::new("/bin/sleep").arg("300").spawn().unwrap();
    let mut held = record(&id);
    let own = held.clone();
    kill(&held.holder);
    gone(&own.agent).await;
    held.agent = hold::Process::read(sleeper.id()).unwrap();
    held.write().unwrap();
    let told = world.reopen().await;
    let pid = sleeper.id().to_string();
    assert_eq!(told[0].standing, Standing::Lost, "{told:?}");
    assert!(told[0].said.contains(&pid), "{told:?}");
    assert!(!told[0].can_stop);
    let refusal = resume_thread_agent(&world.state, &id).await.err().unwrap();
    assert_eq!(refusal.code, "thread_held");
    assert!(refusal.message.contains(&pid), "{}", refusal.message);
    // Stop does not end what Tervin no longer holds.
    assert!(World::stopped_in(&world.state, &id).await.is_err());
    assert_eq!(held.agent.now(), Now::Running);
    sleeper.kill().unwrap();
    sleeper.wait().unwrap();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_process_that_could_not_be_checked_is_not_called_gone() {
    let mut world = world!();
    let id = world.launched().await;
    assert_eq!(world.quit().await, 1);
    let mut held = record(&id);
    kill(&held.holder);
    gone(&held.agent).await;
    // Something the agent started is still in its group, which no process of its own id names.
    let mut child = Command::new("/bin/sh");
    child.args(["-c", "/bin/sleep 300 & echo $!"]);
    std::os::unix::process::CommandExt::process_group(&mut child, 0);
    let mut child = child.stdout(std::process::Stdio::piped()).spawn().unwrap();
    held.agent.pid = child.id();
    let mut left = String::new();
    std::io::BufRead::read_line(
        &mut std::io::BufReader::new(child.stdout.take().unwrap()),
        &mut left,
    )
    .unwrap();
    let sleeper = hold::Process::read(left.trim().parse().unwrap()).unwrap();
    child.wait().unwrap();
    held.write().unwrap();
    let told = world.reopen().await;
    assert_eq!(told[0].standing, Standing::Lost, "{told:?}");
    assert!(told[0].said.contains("could not tell"), "{told:?}");
    let refusal = resume_thread_agent(&world.state, &id).await.err().unwrap();
    assert_eq!(refusal.code, "thread_held", "{}", refusal.message);
    assert!(record_path(&id).exists());
    kill(&sleeper);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_newer_build_takes_an_agent_back_with_its_turn_running_and_its_question_waiting() {
    let mut world = world!();
    let id = world.launched().await;
    let running = command("item/started", "inProgress", None);
    world
        .say(&[running, asks(600, LINE), message("before")])
        .await;
    world.stored(&id, "before").await;
    world.asked().await;
    assert_eq!(world.quit().await, 1);
    let held = record(&id);
    world.say(&[message("while away")]).await;
    // Another build each time it opens, over the holder the first one started.
    for build in ["a newer build", "one after that"] {
        world.state = World::tervin();
        world.state.held.as_build(build);
        let told = world.take_back().await;
        assert_eq!(told[0].standing, Standing::Back, "{told:?}");
        assert!(!told[0].others, "{told:?}");
        world.stored(&id, "while away").await;
        assert!(!world.ran(), "it ran with nobody asked");
        let request = world.asked().await;
        assert_eq!(request.thread_id.as_ref(), Some(&id));
        let session = world.state.threads.read()[&id].session.clone();
        assert!(session.turn_active());
        assert_eq!(session.held(), Some(held.agent.clone()));
        if build == "a newer build" {
            drop(session);
            assert_eq!(world.quit().await, 1);
        }
    }
    let request = world.asked().await;
    assert_eq!(world.answer(&request, once())["result"], "approved");
    until("the command", || world.ran()).await;
    let ended = command("item/completed", "completed", Some(0));
    world.say(&[ended, message("after")]).await;
    world.stored(&id, "after").await;
    let count = |text: &str| {
        let said = world.summaries(&id);
        said.iter().filter(|s| s.contains(text)).count()
    };
    for text in ["before", "while away", "after"] {
        assert_eq!(count(text), 1, "{text}: {:?}", world.summaries(&id));
    }
    let events = world.state.store.thread_events(&id, 1000).unwrap();
    let asked = |e: &&tervin_core::TervinEvent| {
        matches!(e.payload, EventPayload::PermissionRequested { .. })
    };
    assert_eq!(events.iter().filter(asked).count(), 1);
    let runs = || world.state.store.list_runs(None, None, 50, None).unwrap();
    until("its Run", || !runs().is_empty()).await;
    assert_eq!(runs().len(), 1);
    assert_eq!(held.agent.now(), Now::Running);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn an_agent_whose_holder_was_killed_before_a_newer_build_opened_is_lost() {
    let mut world = world!();
    let id = world.launched().await;
    assert_eq!(world.quit().await, 1);
    let held = record(&id);
    kill(&held.holder);
    gone(&held.agent).await;
    world.state = World::tervin();
    world.state.held.as_build("a newer build");
    let told = world.take_back().await;
    assert_eq!(told[0].standing, Standing::Lost, "{told:?}");
    assert!(told[0].can_resume, "{told:?}");
}

/// Take what the last Tervin left with the agent of `held`, and leave `with` of it instead.
async fn left_by_another(held: &Record, with: impl FnOnce(Value) -> Value) {
    let taken = hold::take(&Hold {
        recorded: Some((held.holder.clone(), held.agent.clone())),
        tervin: held.tervin.clone(),
        client: held.client.clone(),
        build: held.build.clone(),
        socket: held.socket.clone(),
        unattended: hold::UNATTENDED,
        reads: None,
    })
    .await
    .unwrap();
    let state = with(taken.state.clone());
    assert!(taken.link.detach(taken.through, state).await.unwrap());
    let counted = Record {
        owners: held.owners + 1,
        ..held.clone()
    };
    counted.write().unwrap();
}

/// A whole state as the first build that could hand one to another left it, with a request open,
/// one its item was announced for, and a command running. What a later build cannot read of it is
/// an agent an update strands: see `hold::STATE` before changing the file or making another.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn what_an_older_build_left_with_an_agent_is_read_whole() {
    let mut world = world!();
    let id = world.launched().await;
    assert_eq!(world.quit().await, 1);
    let left = include_str!("fixtures/held_state_1.json").replace("THREAD", id.as_str());
    left_by_another(&record(&id), |_| serde_json::from_str(&left).unwrap()).await;
    let told = world.reopen().await;
    assert_eq!(told[0].standing, Standing::Back, "{told:?}");
    assert!(!told[0].others, "{told:?}");
    let request = world.asked().await;
    assert_eq!(world.answer(&request, once())["result"], "approved");
    until("the command", || world.ran()).await;
    world
        .say(&[command("item/completed", "completed", Some(0))])
        .await;
    // It was shortening the conversation, and a prompt would go into that.
    let session = world.state.threads.read()[&id].session.clone();
    let refused = session.send_input("more".into(), vec![]).await.unwrap_err();
    assert!(refused.to_string().contains("shortening"), "{refused}");
    drop(session);
    // The Block that was running is the one that ends.
    let block = tervin_core::BlockId::from_external("BLOCK-OF-HELD-STATE-1");
    let store = &world.state.store;
    until("its Block", || store.get_block(&block).unwrap().is_some()).await;
    let block = store.get_block(&block).unwrap().unwrap();
    assert_eq!(block.exit_code, Some(0), "{block:?}");
    assert_eq!(block.thread_id, Some(id.clone()));
    assert_eq!(world.quit().await, 1);
    left_by_another(&record(&id), |state| {
        assert_eq!(state[0]["compacting"], true);
        state
    })
    .await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn an_agent_whose_holder_goes_quiet_while_it_is_taken_is_not_said_to_be_as_it_was() {
    let mut world = world!();
    let id = world.launched().await;
    assert_eq!(world.quit().await, 1);
    let was = record(&id);
    // This test is the holder on record: it says who it is, once, and hangs up on the rest.
    let me = hold::Process::read(std::process::id()).unwrap();
    let quiet = Record {
        holder: me,
        socket: world.home.path().join("quiet.sock"),
        ..was.clone()
    };
    quiet.write().unwrap();
    let listener = tokio::net::UnixListener::bind(&quiet.socket).unwrap();
    let welcome = json!({ "welcome": { "protocol": hold::PROTOCOL, "build": "x", "agent": was.agent,
        "owners": was.owners, "owned_by": null, "ended": null, "format": hold::STATE } });
    let answered = tokio::spawn(async move {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        for _ in 0..2 {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut hello = [0; 12];
            stream.read_exact(&mut hello).await.unwrap();
            let text = welcome.to_string();
            let len = (text.len() as u32 + 1).to_be_bytes();
            let frame = [&len[..], &[0], text.as_bytes()].concat();
            stream.write_all(&frame).await.unwrap();
        }
    });
    let told = world.reopen().await;
    assert_eq!(told[0].standing, Standing::Kept, "{told:?}");
    assert!(told[0].said.contains("could not tell"), "{told:?}");
    assert!(!told[0].said.contains("as it was"), "{told:?}");
    answered.await.unwrap();
    was.write().unwrap();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn what_this_build_does_not_know_of_an_agent_leaves_it_held_and_whole() {
    let mut world = world!();
    let id = world.launched().await;
    world
        .say(&[command("item/started", "inProgress", None)])
        .await;
    let running = || world.state.agent_blocks.in_flight() == 1;
    until("the command", running).await;
    assert_eq!(world.quit().await, 1);
    world.say(&[asks(600, LINE)]).await;
    let new = |state: &mut Value, (at, says): (&str, &Value)| {
        let part = state.pointer_mut(at).and_then(Value::as_object_mut);
        part.unwrap()
            .insert("of_a_newer_build".into(), says.clone());
    };
    // The adapter's part, and the host's, however deep, and one that says it has nothing.
    for (at, says) in [
        ("/0", json!(1)),
        ("/0/normalizer", Value::Null),
        ("/1/calls/0/1/block", json!(1)),
    ] {
        let mut was = Value::Null;
        left_by_another(&record(&id), |mut state| {
            was = state.clone();
            new(&mut state, (at, &says));
            state
        })
        .await;
        let told = world.reopen().await;
        assert_eq!(told[0].standing, Standing::Kept, "{at}: {told:?}");
        assert!(told[0].said.contains("of_a_newer_build"), "{told:?}");
        assert!(told[0].can_stop);
        assert!(world.state.rules.pending_requests().is_empty());
        assert_eq!(record(&id).agent.now(), Now::Running);
        // Given back as it was found, and with the one that can read it nothing is missing.
        left_by_another(&record(&id), |mut state| {
            new(&mut was, (at, &says));
            assert_eq!(state, was);
            let part = state.pointer_mut(at).and_then(Value::as_object_mut);
            part.unwrap().remove("of_a_newer_build");
            state
        })
        .await;
    }
    assert!(!world.ran());
    let told = world.reopen().await;
    assert_eq!(told[0].standing, Standing::Back, "{told:?}");
    assert!(
        !told[0].others,
        "its own takes were called another's: {told:?}"
    );
    world.asked().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_record_another_build_wrote_keeps_what_this_one_does_not_know_and_can_be_stopped() {
    let mut world = world!();
    let id = world.launched().await;
    assert_eq!(world.quit().await, 1);
    let rewrite = |change: &dyn Fn(&mut Value)| {
        let mut text: Value =
            serde_json::from_slice(&std::fs::read(record_path(&id)).unwrap()).unwrap();
        change(&mut text);
        std::fs::write(record_path(&id), text.to_string()).unwrap();
    };
    rewrite(&|text| text["of_a_newer_build"] = json!({ "a": 1 }));
    let told = world.reopen().await;
    assert_eq!(told[0].standing, Standing::Back, "{told:?}");
    let kept = || record(&id).more.get("of_a_newer_build").cloned();
    assert_eq!(kept(), Some(json!({ "a": 1 })));
    assert_eq!(world.quit().await, 1);
    assert_eq!(kept(), Some(json!({ "a": 1 })));
    // How it was launched is what a Resume goes by, so nothing of it is dropped.
    rewrite(&|text| text["launch"]["of_a_newer_build"] = json!("tighter"));
    let told = world.reopen().await;
    assert_eq!(told[0].standing, Standing::Kept, "{told:?}");
    assert!(told[0].said.contains("of_a_newer_build"), "{told:?}");
    // What the press below loses is said before it.
    assert!(told[0].said.contains("that is lost"), "{told:?}");
    let agent = record(&id).agent;
    assert_eq!(agent.now(), Now::Running);
    World::stopped_in(&world.state, &id).await.unwrap();
    assert_eq!(agent.now(), Now::Gone);
    assert!(!record_path(&id).exists());
}

/// By a holder of this build, and by one of the `tervin` that `TERVIN_HELD_BY` names, if it does: one
/// from before `End` refuses it, and its agent is taken back running and stopped then.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_stop_of_an_agent_not_taken_back_puts_what_it_printed_on_the_timeline() {
    let mut world = world!();
    if let Some(other) = std::env::var_os("TERVIN_HELD_BY") {
        let other = PathBuf::from(other).canonicalize().unwrap();
        world.state.held.through(other);
        world.state.held.as_build("the build that started it");
    }
    let id = world.launched().await;
    assert_eq!(world.quit().await, 1);
    world.say(&[message("the answer is 42")]).await;
    let held = record(&id);
    world.state = World::tervin();
    world.stops(&id).await.unwrap();
    assert_eq!(held.agent.now(), Now::Gone);
    world.stored(&id, "the answer is 42").await;
    gone(&held.holder).await;
    assert!(!record_path(&id).exists());
    assert!(world.state.threads.read().is_empty());
    assert!(!world.state.held.has(&id));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn an_agent_kept_for_a_tervin_elsewhere_is_left_alone_and_says_where() {
    let mut world = world!();
    let id = world.launched().await;
    assert_eq!(world.quit().await, 1);
    let was = record(&id);
    let there = Record {
        client: "/Applications/Tervin.app/Contents/MacOS/tervin".into(),
        ..was.clone()
    };
    there.write().unwrap();
    let told = world.reopen().await;
    assert_eq!(told[0].standing, Standing::Kept, "{told:?}");
    assert!(
        told[0].said.contains("/Applications/Tervin.app"),
        "{told:?}"
    );
    assert!(!told[0].can_stop);
    let refusal = World::stopped_in(&world.state, &id).await.unwrap_err();
    assert!(refusal.message.contains("/Applications/Tervin.app"));
    assert_eq!(was.agent.now(), Now::Running);
    was.write().unwrap();
}

/// Two builds that are really two: this one, and the holder of the one `TERVIN_HELD_BY` names, a
/// `tervin` built from another commit. Skipped without it.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn an_agent_held_by_the_build_named_is_taken_back() {
    let Some(other) = std::env::var_os("TERVIN_HELD_BY") else {
        eprintln!("skipped: TERVIN_HELD_BY names no other build");
        return;
    };
    let mut world = world!();
    world
        .state
        .held
        .through(PathBuf::from(other).canonicalize().unwrap());
    world.state.held.as_build("the build that started it");
    world.launched().await;
    assert_eq!(world.quit().await, 1);
    world.say(&[asks(600, LINE)]).await;
    let told = world.reopen().await;
    assert_eq!(told[0].standing, Standing::Back, "{told:?}");
    let request = world.asked().await;
    assert!(!world.ran());
    assert_eq!(world.answer(&request, once())["result"], "approved");
    until("the command", || world.ran()).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_second_tervin_does_not_resume_forget_or_stop_a_held_thread() {
    let mut world = world!();
    let id = world.launched().await;
    let agent = record(&id).agent;
    let second = World::tervin();
    let told = World::taken_back(&second).await;
    assert_eq!(told[0].standing, Standing::OtherTervin, "{told:?}");
    assert!(!told[0].can_stop);
    assert!(second.threads.read().is_empty());
    let refused = |r: Result<(), CommandError>| assert_eq!(r.unwrap_err().code, "thread_held");
    refused(resume_thread_agent(&second, &id).await.map(|_| ()));
    refused(holds::refuse_forget(&second, Some(&id)).map(drop));
    refused(holds::refuse_forget(&second, None).map(drop));
    let refusal = World::stopped_in(&second, &id).await.unwrap_err();
    assert_eq!(refusal.code, "thread_stop", "{}", refusal.message);
    assert_eq!(agent.now(), Now::Running);
    // The one that has it is not disturbed.
    world.say(&[message("still here")]).await;
    world.stored(&id, "still here").await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_second_tervin_cannot_start_an_agent_on_a_held_session_or_in_its_worktree() {
    let mut world = world!();
    let id = world.launched().await;
    let session = world.row(&id).resume_id;
    // Whether the first Tervin still has it or has closed.
    for closed in [false, true] {
        if closed {
            assert_eq!(world.quit().await, 1);
        }
        let second = World::tervin();
        let mut on_session = world.request(&world.project);
        on_session.resume_id = session.clone();
        let mut inside = world.request(&world.cwd);
        inside.share_worktree = true;
        for request in [on_session, inside] {
            let refusal = world.starts(&second, request).await.err().unwrap();
            assert_eq!(refusal.code, "thread_held", "{}", refusal.message);
        }
        // Another Thread in the project is nobody's business.
        let other = world.starts(&second, world.request(&world.project)).await;
        let other = other.expect("a Thread of its own");
        other.launched.session.shutdown_and_wait().await.unwrap();
        holds::abandon(&second, &other.thread_id);
    }
}

// ------------------------------------------------------------------ T009, and what is not held

/// Every path of plan.md §3 that could touch a held agent's session, files or record, each at the
/// function its command calls.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn every_path_that_could_touch_a_held_thread_is_refused() {
    let mut world = world!();
    let id = world.launched().await;
    assert_eq!(world.quit().await, 1);
    let second = World::tervin();
    let row = world.row(&id);
    let refuse = |t: Option<&ThreadId>, s: Option<&str>, f: Option<&Path>| {
        holds::refuse(&second, "no", t, s, f)
    };
    assert!(refuse(Some(&id), None, None).is_err());
    assert!(refuse(None, row.resume_id.as_deref(), None).is_err());
    assert!(refuse(None, None, Some(&world.cwd)).is_err());
    assert!(refuse(None, None, Some(&world.cwd.join("inside"))).is_err());
    assert!(refuse(None, Some("another"), Some(&world.project)).is_ok());
    assert!(holds::holding(&id).unwrap().contains("kept running"));
    assert!(resume_thread_agent(&second, &id).await.is_err());
    assert!(holds::refuse_forget(&second, Some(&id)).is_err());
    assert!(tervin_app::commands::fork_request(&second, &id)
        .await
        .is_err());
    // A record nobody can read still speaks for its Thread and its worktree.
    let own = record(&id);
    std::fs::write(record_path(&id), "{").unwrap();
    assert!(refuse(Some(&id), None, None).is_err());
    assert!(refuse(None, None, Some(&world.cwd)).is_err());
    assert!(holds::refuse_forget(&second, None).is_err());
    assert!(holds::holding(&id).is_some());
    // Put back, for the test's own cleanup to find its agent by.
    own.write().unwrap();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_profile_with_a_secret_by_a_local_address_is_refused_in_the_switch_and_at_launch() {
    let world = world!();
    let mut profile = world.state.profile(Some("kept")).unwrap();
    assert!(holds::refuse_profile(&world.state, &profile).is_ok());
    profile.secret_addresses =
        vec![
            serde_json::from_value(json!({ "name": "EXAMPLE_TOKEN", "host": "api.example.com",
            "address_env": "EXAMPLE_URL" }))
            .unwrap(),
        ];
    let refusal = holds::refuse_profile(&world.state, &profile).unwrap_err();
    assert_eq!(refusal.code, "hold_secret");
    assert!(refusal.message.contains("closes with Tervin"));
    let config = tervin_core::paths::config_dir().join("agents.toml");
    let text = std::fs::read_to_string(&config).unwrap();
    let mut table: toml::Table = toml::from_str(&text).unwrap();
    let profiles = table["profile"].as_array_mut().unwrap();
    profiles[0] = toml::Value::try_from(&profile).unwrap();
    std::fs::write(&config, toml::to_string(&table).unwrap()).unwrap();
    let state = World::tervin();
    let refusal = tervin_app::commands::resolve_launch_by_hand(&state, Some("kept"), None, None);
    let refusal = refusal.err().expect("it was not refused");
    assert_eq!(refusal.code, "hold_secret", "{}", refusal.message);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_new_profile_holds_nothing() {
    let world = world!();
    for profile in [
        agent_runtime::AgentProfile::default_claude(),
        serde_json::from_value(
            json!({ "id": "a", "name": "A", "runtime_id": "codex", "binary": "codex" }),
        )
        .unwrap(),
    ] {
        assert!(!profile.keep_on_quit, "{profile:?}");
    }
    // With it off nothing is written down and nothing is held: a quit ends the agent as it did.
    let config = tervin_core::paths::config_dir().join("agents.toml");
    let text = std::fs::read_to_string(&config).unwrap();
    std::fs::write(&config, text.replace("keep_on_quit = true\n", "")).unwrap();
    let state = World::tervin();
    let started = world.starts(&state, world.request(&world.project)).await;
    let started = started.unwrap();
    assert!(!state.held.has(&started.thread_id));
    assert!(started.launched.session.held().is_none());
    assert!(!holds_dir().exists());
    started.launched.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_thread_that_is_not_kept_although_its_profile_asks_says_so() {
    let world = world!();
    let mut shared = world.request(&world.project);
    shared.share_worktree = true;
    let started = world.starts(&world.state, shared).await.unwrap();
    assert!(!world.state.held.has(&started.thread_id));
    let said = started.attachment_notices.join(" ");
    assert!(said.contains("ends when Tervin closes"), "{said}");
    started.launched.session.shutdown_and_wait().await.unwrap();
}

// ------------------------------------------------------------------ the review of T005 to T011

/// A `.tervin` nobody may look in may hold a rule that denies.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_rules_folder_that_may_not_be_looked_in_is_not_a_project_without_rules() {
    let mut world = world!();
    let id = world.launched().await;
    world.say(&[asks(600, LINE)]).await;
    let request = world.asked().await;
    let folder = world.project.join(".tervin");
    std::fs::create_dir_all(&folder).unwrap();
    let mode = |m| std::fs::set_permissions(&folder, std::fs::Permissions::from_mode(m)).unwrap();
    mode(0o000);
    let answer = world.answer(&request, once());
    assert_eq!(answer["result"], "not_now", "{answer}");
    assert_eq!(world.quit().await, 1);
    let told = world.reopen().await;
    assert_eq!(told[0].standing, Standing::Kept, "{told:?}");
    assert_eq!(record(&id).agent.now(), Now::Running);
    assert!(!world.ran());
    mode(0o755);
    assert_eq!(world.take_back().await[0].standing, Standing::Back);
}

/// A handoff's Run and a preview's audit row go straight to the store, past the recorder.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_row_written_past_the_recorder_that_failed_stops_the_detach() {
    let mut world = world!();
    let id = world.launched().await;
    world.sql("CREATE TRIGGER full BEFORE INSERT ON audit BEGIN SELECT RAISE(ABORT, 'full'); END;");
    let store = &world.state.store;
    let row = store.append_audit(
        Some(&id),
        "user",
        "click",
        "requested",
        None,
        None,
        None,
        None,
        None,
    );
    assert!(row.is_err());
    world.sql("DROP TRIGGER full;");
    assert_eq!(world.quit().await, 0);
    assert_eq!(world.reopen().await[0].standing, Standing::Ended);
}

/// What it had asked is said to be unanswered, as it is of any agent that ended with Tervin.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_request_of_an_agent_that_was_ended_after_all_is_not_left_as_waiting() {
    let mut world = world!();
    let id = world.launched().await;
    world.say(&[asks(600, LINE)]).await;
    world.asked().await;
    world.state.store.not_stored(&id);
    assert_eq!(world.quit().await, 0);
    assert_eq!(world.decided(), ["unanswered", LEFT_WAITING]);
}

/// The database is locked from before the quit until past the time it had: giving up on the
/// hand-over leaves how the Thread was launched on record, wherever that got to.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_hand_over_given_up_on_keeps_how_the_thread_was_launched() {
    let mut world = world!();
    let id = world.launched().await;
    let db = rusqlite::Connection::open(tervin_core::paths::workspace_db()).unwrap();
    db.execute_batch("BEGIN IMMEDIATE").unwrap();
    assert_eq!(holds::quit(&world.state, Duration::from_secs(3)).await, 0);
    db.execute_batch("COMMIT").unwrap();
    until("what was still being written", || {
        record(&id).not_handed.is_some()
    })
    .await;
    gone(&record(&id).agent).await;
    assert!(world.row(&id).launch.is_some() || record(&id).launch.is_some());
    let told = world.reopen().await;
    assert!(told[0].can_resume, "{told:?}");
    assert!(world.row(&id).launch.is_some());
}

/// Setting out to end an agent is not having seen it end.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn an_agent_tervin_did_not_see_end_is_not_said_to_be_ended_by_it() {
    let mut world = world!();
    let id = world.launched().await;
    assert_eq!(world.quit().await, 1);
    let mut held = record(&id);
    kill(&held.holder);
    gone(&held.agent).await;
    held.not_handed = Some("it took too long".into());
    held.write().unwrap();
    let told = world.reopen().await;
    assert_eq!(told[0].standing, Standing::Lost, "{told:?}");
    assert!(told[0].said.contains("did not see it end"), "{told:?}");
}

/// A record whose socket is another holder's, as one put back from a copy could be.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_stop_does_not_reach_another_held_agent_through_its_socket() {
    let mut world = world!();
    let first = world.launched().await;
    let second = world.launched().await;
    assert_eq!(world.quit().await, 2);
    let (mut mixed, other) = (record(&first), record(&second));
    let own = mixed.clone();
    mixed.socket = other.socket.clone();
    mixed.write().unwrap();
    world.state = World::tervin();
    assert!(World::stopped_in(&world.state, &first).await.is_err());
    assert_eq!(other.agent.now(), Now::Running);
    assert!(record_path(&first).exists());
    own.write().unwrap();
    World::stopped_in(&world.state, &first).await.unwrap();
    assert_eq!(own.agent.now(), Now::Gone);
    assert_eq!(other.agent.now(), Now::Running);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn an_agent_is_not_written_down_as_held_while_history_is_being_deleted() {
    let world = world!();
    let second = World::tervin();
    let deleting = holds::refuse_forget(&second, None).unwrap();
    let state = world.state.clone();
    let started = world.starts(&state, world.request(&world.project));
    tokio::pin!(started);
    tokio::select! {
        _ = &mut started => panic!("it was written down meanwhile"),
        _ = sleep(Duration::from_secs(4)) => {}
    }
    assert!(holds::threads().unwrap().is_empty());
    drop(deleting);
    let started = started.await.expect("the launch was refused");
    assert_eq!(
        holds::threads().unwrap(),
        std::slice::from_ref(&started.thread_id)
    );
    started.launched.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_thread_that_shared_a_held_worktree_is_not_resumed_in_it() {
    let mut world = world!();
    let id = world.launched().await;
    let mut shared = world.row(&id);
    shared.id = ThreadId::new();
    shared.worktree = None;
    shared.resume_id = Some("0198c0de-0000-7000-8000-000000000002".into());
    world.state.store.upsert_thread(&shared).unwrap();
    assert_eq!(world.quit().await, 1);
    let second = World::tervin();
    let refusal = resume_thread_agent(&second, &shared.id)
        .await
        .err()
        .unwrap();
    assert_eq!(refusal.code, "thread_held", "{}", refusal.message);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_kept_thread_is_on_the_page_however_many_are_newer() {
    let mut world = world!();
    let id = world.launched().await;
    assert_eq!(world.quit().await, 1);
    let page = tervin_app::commands::recent_threads(&world.state.store, 0).unwrap();
    let on_it: Vec<_> = page.into_iter().map(|t| t.thread.id).collect();
    assert_eq!(on_it, [id]);
}

/// One holder that does not answer costs its own agent the wait and no other.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_holder_that_does_not_answer_holds_up_no_other_agent() {
    let mut world = world!();
    let slow = world.launched().await;
    let quick = world.launched().await;
    assert_eq!(world.quit().await, 2);
    let holder = record(&slow).holder;
    let signal = |s| {
        assert_eq!(holder.now(), Now::Running);
        assert_eq!(unsafe { libc::kill(holder.pid as i32, s) }, 0);
    };
    signal(libc::SIGSTOP);
    world.state = World::tervin();
    let state = world.state.clone();
    let taking = tokio::spawn(async move { World::taken_back(&state).await });
    until("the other agent", || {
        world.state.threads.read().contains_key(&quick)
    })
    .await;
    let still_asking = !taking.is_finished();
    let told = taking.await.unwrap();
    signal(libc::SIGCONT);
    assert!(still_asking, "{told:?}");
    let of = |id: &ThreadId| told.iter().find(|t| &t.thread_id == id).unwrap().standing;
    assert_eq!((of(&slow), of(&quick)), (Standing::Kept, Standing::Back));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn what_a_runtime_calls_its_session_is_not_written_down_unless_it_is_an_id() {
    let world = world!();
    let peer = world.home.path().join("peer.py");
    let text = std::fs::read_to_string(&peer).unwrap();
    std::fs::write(&peer, text.replace(SESSION, "the password is swordfish")).unwrap();
    let state = world.state.clone();
    let started = world.starts(&state, world.request(&world.project)).await;
    assert!(started.is_err());
    assert!(holds::threads().unwrap().is_empty());
}

/// Loosening the rules is this window's own commands' alone (`rules_edited_from_the_window.rs`).
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn reading_the_rules_again_takes_no_deny_out_that_another_tervin_removed() {
    let mut world = world!();
    world.launched().await;
    world.say(&[asks(600, LINE)]).await;
    let request = world.asked().await;
    world.deny(&world.state);
    let second = World::tervin();
    let saved = |r: &rules_engine::PolicyRule| r.source == rules_engine::RuleSource::User;
    let rule = second.rules.rules().into_iter().find(saved).unwrap();
    assert!(tervin_app::commands::remove_user_rule(&second, &rule.id).unwrap());
    let answer = world.answer(&request, once());
    assert_ne!(answer["result"], "approved", "{answer}");
    assert!(world.state.rules.rules().contains(&rule));
}

// ------------------------------------------------------------------ T015: what a holder costs

/// Physical footprint in bytes, which is what Activity Monitor calls Memory, and resident size.
fn memory(pid: u32) -> (u64, u64) {
    let mut usage: libc::rusage_info_v2 = unsafe { std::mem::zeroed() };
    // SAFETY: `usage` is the structure this flavour fills.
    let got = unsafe {
        libc::proc_pid_rusage(
            pid as i32,
            libc::RUSAGE_INFO_V2,
            (&mut usage as *mut libc::rusage_info_v2).cast(),
        )
    };
    assert_eq!(got, 0, "{}", std::io::Error::last_os_error());
    (usage.ri_phys_footprint, usage.ri_resident_size)
}

/// Prints what `docs/PERFORMANCE.md` records, and claims nothing. Run in release, as that says.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn what_a_holder_costs_in_memory_and_at_a_launch() {
    if std::env::var_os("TERVIN_MEASURE_HOLD").is_none() {
        eprintln!("skipped: TERVIN_MEASURE_HOLD is not set");
        return;
    }
    let world = world!();
    let mut took = [Vec::new(), Vec::new()];
    let mut idle = Vec::new();
    // Turn about, so that a machine that gets busy is busy for both. The first of each is warming up.
    for n in 0..62 {
        let held = n % 2 == 1;
        let mut request = world.request(&world.project);
        request.by_hand = held;
        let at = Instant::now();
        let started = world.starts(&world.state, request).await.unwrap();
        let spent = at.elapsed().as_secs_f64() * 1000.0;
        let session = started.launched.session;
        assert_eq!(session.held().is_some(), held);
        if n > 1 {
            took[usize::from(held)].push(spent);
        }
        if held && n > 1 {
            sleep(Duration::from_millis(300)).await;
            idle.push(memory(record(&started.thread_id).holder.pid));
        }
        session.shutdown_and_wait().await.unwrap();
        holds::abandon(&world.state, &started.thread_id);
    }
    let said = |name: &str, mut all: Vec<f64>| {
        all.sort_by(f64::total_cmp);
        let of = |part: usize| all[(all.len() - 1) * part / 4];
        eprintln!(
            "{name}: median {:.1}, middle half {:.1} to {:.1}, all {:.1} to {:.1} (n={})",
            of(2),
            of(1),
            of(3),
            of(0),
            of(4),
            all.len()
        );
    };
    let [without, with] = took;
    said("launch without a holder, ms", without);
    said("launch with a holder, ms", with);
    let mib = |b: u64| b as f64 / (1024.0 * 1024.0);
    said(
        "holder's footprint, MiB",
        idle.iter().map(|m| mib(m.0)).collect(),
    );
    said(
        "holder's resident size, MiB",
        idle.iter().map(|m| mib(m.1)).collect(),
    );

    // At its bound: an agent that printed more than is kept, with nobody there.
    let dir = tempfile::tempdir().unwrap();
    let hold = Hold {
        tervin: env!("CARGO_BIN_EXE_tervin").into(),
        client: std::env::current_exe().unwrap(),
        build: "x".into(),
        socket: dir.path().join("a.sock"),
        unattended: hold::UNATTENDED,
        recorded: None,
        reads: None,
    };
    let script = "yes 0123456789abcde | head -c 80000000; read end";
    let args = ["-c", script].map(String::from);
    let at = dir.path().to_str().unwrap();
    hold::start(&hold, &[], at, "/bin/sh", &args).await.unwrap();
    let taken = hold::take(&hold).await.unwrap();
    taken.link.detach(0, Value::Null).await.unwrap();
    sleep(Duration::from_secs(3)).await;
    let (holder, _) = hold::look(&hold).await.unwrap();
    let (footprint, resident) = memory(holder);
    eprintln!(
        "holder at its bound, MiB: footprint {:.1}, resident {:.1}",
        mib(footprint),
        mib(resident)
    );
    hold::stop_unowned(&hold).await.unwrap();
}

// ------------------------------------------------------------------ Claude Code

/// #911: the same quit, record and take-back over the other agent, whose question is a hook's.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_claude_call_made_with_tervin_closed_meets_the_rules_there_are_when_it_opens() {
    for denied in [false, true] {
        let Some(mut world) = World::start_with("claude-code") else {
            return;
        };
        let id = world.launched().await;
        let session = record(&id).session;
        assert_eq!(world.row(&id).resume_id, Some(session));
        // Where its script is, which is not its worktree.
        world.cwd = world.home.path().to_path_buf();
        let log = world.home.path().join("hooks");
        let hooks = || std::fs::read_to_string(&log).unwrap_or_default();
        world
            .say(&[json!({ "call": "first", "command": "git status" })])
            .await;
        until("the first call", || hooks().lines().count() == 1).await;
        world.stored(&id, "Bash completed").await;

        assert_eq!(world.quit().await, 1);
        world
            .say(&[json!({ "call": "away", "command": LINE })])
            .await;
        sleep(Duration::from_secs(1)).await;
        assert_eq!(hooks().lines().count(), 1, "answered with no Tervin open");
        if denied {
            let other = World::tervin();
            world.deny(&other);
        }
        let told = world.reopen().await;
        assert_eq!(told[0].standing, Standing::Back, "{told:?}");
        if !denied {
            let request = world.asked().await;
            assert_eq!(request.thread_id.as_ref(), Some(&id));
            assert_eq!(hooks().lines().count(), 1, "answered before the person did");
            assert_eq!(world.answer(&request, once())["result"], "approved");
        }
        until("the answer", || hooks().lines().count() == 2).await;
        let last: Value = serde_json::from_str(hooks().lines().last().unwrap()).unwrap();
        assert_eq!(last["exit"], if denied { 2 } else { 0 }, "{last}");
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_claude_that_ended_with_its_holder_leaves_no_hook_files() {
    let Some(mut world) = World::start_with("claude-code") else {
        return;
    };
    let id = world.launched().await;
    world.cwd = world.home.path().to_path_buf();
    world
        .say(&[json!({ "call": "first", "command": "git status" })])
        .await;
    world.stored(&id, "Bash completed").await;
    let held = record(&id);
    let settings = (held.socket.parent().unwrap()).join(format!("hooks-{id}.json"));
    assert_eq!(world.quit().await, 1);
    assert!(settings.exists());
    kill(&held.holder);
    gone(&held.agent).await;
    let told = world.reopen().await;
    assert_ne!(told[0].standing, Standing::Back, "{told:?}");
    assert!(!settings.exists(), "{told:?}");
}
