//! `tervin agent start` with Tervin closed (#1034): two real processes on one workspace database,
//! the real rules, holder and store, and the scripted app-server `thread_held.rs` drives. No real
//! Codex is started.
//!
//! A holder lets in the program that started it and no other, so where Tervin takes the agent back
//! the command is this test's own binary run again ([`the_command_in_a_process_of_its_own`]), as
//! the app and the command are one program. What takes it back is `holds::take_back`; drawing it
//! needs a window and is not driven.

#![cfg(target_os = "macos")]

mod throwaway_home;

use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use agent_runtime::hold::Now;
use rules_engine::{ApprovalOutcome, ApprovalScope};
use serde_json::json;
use tervin_app::agent_cli::{self, Asked};
use tervin_app::commands::resolve_request;
use tervin_app::holds::{self, Back, Record, Standing, Told};
use tervin_app::project_rules;
use tervin_app::state::{AppState, ThreadRuntime};
use tervin_core::{AgentIdentity, ThreadId, ThreadState};

/// One home per process: tests take turns.
static HOME: Mutex<()> = Mutex::new(());
/// For interpreter startup on a loaded machine, not a product timeout.
const SOON: Duration = Duration::from_secs(60);
const SESSION: &str = "0198c0de-0000-7000-8000-000000000001";
const PROMPT: &str = "look at the secret parser";
const ALLOW: &str = "rules:\n  - name: Start\n    match: control\n    request: start-agent kept\n    effect: allow\n    reason: I start this one myself.\n";
/// Names the run in which this binary is the command.
const COMMAND: &str = "TERVIN_TEST_AGENT_START";

struct World {
    _turn: std::sync::MutexGuard<'static, ()>,
    home: throwaway_home::ThrowawayHome,
    project: PathBuf,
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
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

fn tervin() -> &'static str {
    env!("CARGO_BIN_EXE_tervin")
}

/// What the command said, as [`the_command_in_a_process_of_its_own`] prints it.
fn ended(child: Child) -> Result<ThreadId, String> {
    let out = child.wait_with_output().unwrap();
    let said = String::from_utf8_lossy(&out.stdout).into_owned();
    let line = |word: &str| {
        let at = said.find(word)? + word.len();
        said[at..].lines().next().map(str::to_string)
    };
    if let Some(thread) = line("STARTED ") {
        return Ok(ThreadId::from_external(thread));
    }
    Err(line("REFUSED ").unwrap_or_else(|| {
        panic!(
            "the command said nothing: {said}{}",
            String::from_utf8_lossy(&out.stderr)
        )
    }))
}

/// Not a test: what [`World::command`] runs.
#[test]
fn the_command_in_a_process_of_its_own() {
    let Ok(what) = std::env::var(COMMAND) else {
        return;
    };
    let (profile, dir) = what.split_once('|').unwrap();
    let asked = Asked {
        profile: profile.into(),
        dir: dir.into(),
        prompt: PROMPT.into(),
    };
    let started = (|| {
        let _closed = holds::closed()?;
        let (state, dir) = agent_cli::open(&asked.dir)?;
        state.held.through(tervin().into());
        tauri::async_runtime::block_on(agent_cli::start(&state, &asked, &dir))
    })();
    match started {
        Ok(started) => println!("\nSTARTED {}", started.thread),
        Err(why) => println!("\nREFUSED {}", why.replace('\n', " ")),
    }
}

impl World {
    /// A home where Tervin was opened once, with a Codex profile that is kept and a project.
    fn start() -> Option<Self> {
        let python = ["/usr/bin/python3", "/opt/homebrew/bin/python3"]
            .into_iter()
            .find(|p| Path::new(p).is_file())?;
        let turn = HOME.lock().unwrap_or_else(|p| p.into_inner());
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        let path = |name: &str| home.path().join(name);
        let project = path("project");
        std::fs::create_dir_all(&project).unwrap();
        git(&project, &["init", "-q", "-b", "main"]);
        std::fs::write(project.join("README"), "hello\n").unwrap();
        git(&project, &["add", "."]);
        git(&project, &["commit", "-q", "-m", "first"]);
        let peer = include_str!("../../agent-runtime/tests/fixtures/fake_app_server.py");
        std::fs::write(path("peer.py"), peer.replace("thr_1", SESSION)).unwrap();
        let peer = path("peer.py").display().to_string();
        std::fs::write(
            path("codex"),
            // What a project leaves out is asked of it first, and that starts no agent.
            format!("#!/bin/sh\ncase \"$*\" in *remote_plugin*) exit 1 ;; esac\nexec {python} {peer} \"$@\"\n"),
        )
        .unwrap();
        std::fs::set_permissions(path("codex"), std::fs::Permissions::from_mode(0o755)).unwrap();
        let config = tervin_core::paths::config_dir();
        std::fs::create_dir_all(&config).unwrap();
        let profile = |id: &str, runtime: &str, kept: bool| {
            format!(
                "[[profile]]\nid = \"{id}\"\nname = \"{id}\"\nruntime_id = \"{runtime}\"\n\
                 binary = \"{}\"\nkeep_on_quit = {kept}\n\n[profile.env]\n\
                 PEER_SCENARIO = \"script\"\nPEER_LOG = \"{}\"\n\n",
                path("codex").display(),
                path("log").display()
            )
        };
        let profiles = [
            "default_profile = \"kept\"\n\n".to_string(),
            profile("kept", "codex", true),
            profile("plain", "codex", false),
            // Started in the app, it would first ask for this. Here nothing would help.
            profile("claude", "claude-code", false).replace(
                "[profile.env]",
                "secrets_from_env = [\"NOT_SET_HERE\"]\n\n[profile.env]",
            ),
        ];
        std::fs::write(config.join("agents.toml"), profiles.concat()).unwrap();
        let world = Self {
            _turn: turn,
            home,
            project: project.canonicalize().unwrap(),
        };
        drop(AppState::new().expect("could not build application state"));
        world.last_opened(&std::env::current_exe().unwrap());
        Some(world)
    }

    /// What an opening Tervin writes down of itself.
    fn last_opened(&self, program: &Path) {
        let at = tervin_core::paths::data_dir().join("holds");
        std::fs::create_dir_all(&at).unwrap();
        let program = program.canonicalize().unwrap();
        std::fs::write(at.join("program"), program.to_str().unwrap()).unwrap();
    }

    /// The person writes the rules file and approves it.
    fn rules(&self, text: &str) {
        let dir = self.project.join(".tervin");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("policy.yaml"), text).unwrap();
        let state = AppState::new().unwrap();
        let shown = serde_json::to_value(project_rules::reload(&state, &self.project)).unwrap();
        let digest = shown["digest"].as_str().expect("a digest");
        project_rules::answer(&state, &self.project, Some(digest)).unwrap();
    }

    /// Have the stand-in Codex behave as `scenario` from here on.
    fn codex_is(&self, scenario: &str) {
        let at = tervin_core::paths::config_dir().join("agents.toml");
        let text = std::fs::read_to_string(&at).unwrap();
        std::fs::write(&at, text.replace("\"script\"", &format!("\"{scenario}\""))).unwrap();
    }

    fn command(&self, profile: &str, dir: &Path) -> Child {
        Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "the_command_in_a_process_of_its_own",
                "--nocapture",
            ])
            .env(COMMAND, format!("{profile}|{}", dir.display()))
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap()
    }

    fn runs(&self, profile: &str) -> Result<ThreadId, String> {
        ended(self.command(profile, &self.project))
    }

    /// What reached the agent's program.
    fn sent(&self) -> String {
        std::fs::read_to_string(self.home.path().join("log")).unwrap_or_default()
    }

    /// That `why` refused a launch before anything of it was there.
    fn nothing_ran(&self, why: &str) {
        assert_eq!(self.sent(), "", "{why}");
        let state = AppState::new().unwrap();
        assert!(state.store.list_threads(10).unwrap().is_empty(), "{why}");
        assert!(holds::threads().unwrap().is_empty(), "{why}");
        let cut = std::fs::read_dir(tervin_core::paths::worktrees_dir());
        assert_eq!(cut.map_or(0, |all| all.count()), 0, "{why}");
    }
}

/// The request's audit rows, oldest first: phase, decision and detail.
fn audited(state: &AppState) -> Vec<(String, Option<String>, String)> {
    let mut rows: Vec<_> = (state.store.recent_audit(5000).unwrap().into_iter())
        .filter(|row| row.action == "start-agent kept")
        .map(|row| (row.phase, row.decision, row.detail.unwrap_or_default()))
        .collect();
    rows.reverse();
    rows
}

fn record(thread: &ThreadId) -> Record {
    let at = tervin_core::paths::data_dir().join(format!("holds/{thread}.json"));
    serde_json::from_slice(&std::fs::read(at).unwrap()).unwrap()
}

async fn taken_back(state: &Arc<AppState>) -> Vec<Told> {
    let host = state.clone();
    let register = move |back: Back| {
        let (state, id) = (host.clone(), back.thread.id.clone());
        state.threads.write().insert(
            id.clone(),
            ThreadRuntime {
                session: Arc::from(back.launched.session),
                profile_id: "kept".into(),
                runtime_id: "codex".into(),
                identity: AgentIdentity::new("codex", "kept", tervin_core::Tier::Structured),
                placement: back.placement,
                task_hold: None,
            },
        );
        state.starting.write().remove(&id);
        let mut events = back.launched.events;
        tokio::spawn(async move {
            while let Some(event) = events.recv().await {
                let _ = state.store.append_event(&event, None);
            }
        });
        std::future::ready(Ok(()))
    };
    holds::take_back(state, register).await.unwrap()
}

async fn ends(state: &Arc<AppState>, thread: &ThreadId) {
    let session = state.threads.read().get(thread).unwrap().session.clone();
    session.shutdown_and_wait().await.unwrap();
    holds::stopped(state, thread);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_question_asked_with_tervin_closed_is_waiting_when_it_opens() {
    let Some(world) = World::start() else { return };
    world.rules(ALLOW);
    let thread = world.runs("kept").expect("the launch was refused");
    // The command has ended, and the agent has not.
    let held = record(&thread);
    assert_eq!(held.agent.now(), Now::Running);
    assert!(world.sent().contains(PROMPT));
    assert_eq!(world.sent().matches("turn/start").count(), 1);

    let ask = json!({ "id": 9, "method": "item/commandExecution/requestApproval", "params": {
        "threadId": SESSION, "turnId": "turn_1", "itemId": "c9", "startedAtMs": 0,
        "command": "rm -rf build/", "kind": "command" } });
    let cwd = &held.worktree;
    std::fs::write(cwd.join("next"), format!("{ask}\n")).unwrap();
    std::fs::rename(cwd.join("next"), cwd.join("say-1")).unwrap();
    until("the agent to ask", || cwd.join("said-1").exists()).await;
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert!(!world.sent().contains("\"id\": 9"), "answered by nobody");

    let state = AppState::new().unwrap();
    holds::opened(&state).unwrap();
    let row = state.store.get_thread(&thread).unwrap().expect("its row");
    assert_eq!(row.task_title, PROMPT);
    assert_eq!(row.worktree.as_deref(), cwd.to_str());
    assert!(row.resume_id.is_some(), "its session was not stored");
    let told = taken_back(&state).await;
    assert_eq!(told.len(), 1, "{told:?}");
    assert_eq!(told[0].standing, Standing::Back, "{told:?}");
    assert!(!told[0].others, "{told:?}");
    let asked = || state.rules.pending_requests();
    until("the person to be asked", || asked().len() == 1).await;
    let request = asked().remove(0);
    assert_eq!(request.action, "rm -rf build/");
    let once = ApprovalOutcome::Approve {
        scope: ApprovalScope::Once,
    };
    resolve_request(&state, request.id.as_str(), once, "user");
    until("the answer to arrive", || cwd.join("side-effect").exists()).await;
    ends(&state, &thread).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn only_a_rule_the_person_wrote_starts_one_and_the_audit_has_both_rows() {
    let Some(world) = World::start() else { return };
    let why = world.runs("kept").unwrap_err();
    assert!(why.contains("nobody to ask"), "{why}");
    assert!(why.contains("request: start-agent kept"), "{why}");
    world.nothing_ran(&why);

    // Written and not approved is not the person's yet.
    std::fs::create_dir_all(world.project.join(".tervin")).unwrap();
    std::fs::write(world.project.join(".tervin/policy.yaml"), ALLOW).unwrap();
    let why = world.runs("kept").unwrap_err();
    assert!(why.contains("nobody to ask"), "{why}");

    world.rules(&ALLOW.replace("allow", "deny"));
    let why = world.runs("kept").unwrap_err();
    assert!(why.contains("I start this one myself."), "{why}");
    world.nothing_ran(&why);

    world.rules("rules:\n  - name: x\n    match: control\n    request: start-agent other\n    effect: allow\n");
    let why = world.runs("kept").unwrap_err();
    assert!(why.contains("nobody to ask"), "{why}");

    // One nobody can read may deny it.
    std::fs::write(world.project.join(".tervin/policy.yaml"), "rules: [").unwrap();
    let why = world.runs("kept").unwrap_err();
    assert!(why.contains("could not be read"), "{why}");
    world.nothing_ran(&why);

    world.rules(ALLOW);
    let thread = world.runs("kept").expect("the rule allows it");
    let state = AppState::new().unwrap();
    let rows = audited(&state);
    assert_eq!(rows.len(), 12, "{rows:?}");
    let (requested, decided) = (&rows[10], &rows[11]);
    assert_eq!(requested.0, "requested");
    assert!(
        requested.2.starts_with("origin: a command line"),
        "{rows:?}"
    );
    assert_eq!(decided.0, "decided");
    assert_eq!(decided.1.as_deref(), Some("allowed"));
    for pair in rows[..10].chunks(2) {
        assert_eq!(pair[0].0, "requested", "{rows:?}");
        assert_eq!(pair[1].1.as_deref(), Some("denied"), "{rows:?}");
    }
    assert!(
        !format!("{rows:?}").contains(PROMPT),
        "the prompt is in the audit"
    );
    let _ = taken_back(&state).await;
    ends(&state, &thread).await;
}

/// The window's own Stop reads it at once; from a command line nobody has read it yet.
#[tokio::test(flavor = "multi_thread")]
async fn what_an_agent_did_before_it_was_stopped_is_read_when_tervin_opens() {
    let Some(world) = World::start() else { return };
    world.rules(ALLOW);
    let thread = world.runs("kept").expect("the rule allows it");
    let cwd = record(&thread).worktree;
    let said = json!({ "method": "item/completed", "params": { "threadId": SESSION,
        "turnId": "turn_1", "completedAtMs": 0,
        "item": { "type": "agentMessage", "id": "m1", "text": "the answer is 42" } } });
    std::fs::write(cwd.join("next"), format!("{said}\n")).unwrap();
    std::fs::rename(cwd.join("next"), cwd.join("say-1")).unwrap();
    until("the agent to answer", || cwd.join("said-1").exists()).await;
    let told = holds::stop_closed(thread.as_str()).await.unwrap();
    assert!(told.contains("Open Tervin to read"), "{told}");
    assert_eq!(record(&thread).agent.now(), Now::Gone);
    let again = holds::stop_closed(thread.as_str()).await.unwrap();
    assert!(again.contains("already ended"), "{again}");

    let state = AppState::new().unwrap();
    holds::opened(&state).unwrap();
    let _ = taken_back(&state).await;
    let read = || format!("{:?}", state.store.thread_events(&thread, 1000).unwrap());
    until("the answer to be stored", || {
        read().contains("the answer is 42")
    })
    .await;
    until("its end to be stored", || {
        read().contains("while Tervin was closed")
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn an_agent_that_ran_and_was_ended_is_said_to_have_run_and_the_log_has_no_prompt() {
    let Some(world) = World::start() else { return };
    world.rules(ALLOW);
    world.codex_is("refuse-turn");
    let why = world.runs("kept").unwrap_err();
    assert!(why.contains("was sent your prompt and was ended"), "{why}");
    let kept = why.split("Its worktree ").nth(1).expect("where it worked");
    let kept = Path::new(kept.split(" is kept").next().unwrap());
    assert!(kept.join("worked").exists(), "{why}");

    let state = AppState::new().unwrap();
    let rows = audited(&state);
    assert_eq!(rows.len(), 2, "said to be refused: {rows:?}");
    assert_eq!(rows[1].1.as_deref(), Some("allowed"));
    assert!(!format!("{rows:?}").contains(PROMPT), "{rows:?}");
}

/// The code alone: a program can say anything, the prompt included.
#[tokio::test(flavor = "multi_thread")]
async fn what_the_agents_program_said_is_told_and_not_logged() {
    let Some(world) = World::start() else { return };
    world.rules(ALLOW);
    for (is, says) in [
        ("refuse-start", "not available"),
        ("wider", "dangerFullAccess"),
    ] {
        world.codex_is(is);
        let why = world.runs("kept").unwrap_err();
        assert!(why.contains(says), "{why}");
        assert!(
            !world.sent().contains(PROMPT),
            "{is}: it was sent the prompt"
        );
        let rows = audited(&AppState::new().unwrap());
        let last = rows.last().unwrap();
        assert_eq!(last.1.as_deref(), Some("denied"), "{rows:?}");
        assert!(last.2.ends_with("(launch)."), "{rows:?}");
        let at = tervin_core::paths::config_dir().join("agents.toml");
        let text = std::fs::read_to_string(&at).unwrap();
        std::fs::write(at, text.replace(&format!("\"{is}\""), "\"script\"")).unwrap();
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_question_nobody_can_be_shown_is_not_answered_and_ends_the_agent() {
    let Some(world) = World::start() else { return };
    world.rules(ALLOW);
    world.codex_is("ask-first");
    let why = world.runs("kept").unwrap_err();
    assert!(why.contains("could not be left running"), "{why}");
    assert!(why.contains("question is open"), "{why}");
    assert!(!world.sent().contains("decline"), "{}", world.sent());
}

#[tokio::test(flavor = "multi_thread")]
async fn an_agent_whose_thread_is_not_stored_is_ended_and_said_to_be() {
    let Some(world) = World::start() else { return };
    world.rules(ALLOW);
    rusqlite::Connection::open(tervin_core::paths::workspace_db())
        .unwrap()
        .execute_batch(
            "CREATE TRIGGER full BEFORE INSERT ON threads BEGIN SELECT RAISE(ABORT, 'no room'); END",
        )
        .unwrap();
    let why = world.runs("kept").unwrap_err();
    assert!(why.contains("no room"), "{why}");
    assert!(why.contains("so it was ended"), "{why}");
    assert!(!why.contains("window"), "{why}");
}

/// The app is the one that deletes an approval: it can have saved a new one meanwhile.
#[tokio::test(flavor = "multi_thread")]
async fn the_command_deletes_no_approval_and_asks_the_rules_of_the_folder_it_was_given() {
    let Some(world) = World::start() else { return };
    world.rules(ALLOW);
    let file = world.project.join(".tervin/policy.yaml");
    std::fs::write(&file, format!("{ALLOW}# changed\n")).unwrap();
    let why = world.runs("kept").unwrap_err();
    assert!(why.contains("nobody to ask"), "{why}");
    std::fs::write(&file, ALLOW).unwrap();
    let (state, dir) = agent_cli::open(&world.project).unwrap();
    // As if a checkout had appeared there after the rules were asked.
    state.held.only_kept("/another/repository".into());
    let asked = |dir: &Path| Asked {
        profile: "kept".into(),
        dir: dir.into(),
        prompt: PROMPT.into(),
    };
    let why = agent_cli::start(&state, &asked(&dir), &dir)
        .await
        .unwrap_err();
    assert!(why.contains("Another repository was found"), "{why}");
    drop(state);
    world.nothing_ran(&why);

    // A project that is a folder of its repository, approved for itself alone.
    std::fs::remove_file(&file).unwrap();
    let app = world.project.join("packages/app");
    std::fs::create_dir_all(&app).unwrap();
    std::fs::write(app.join("main"), "x\n").unwrap();
    git(&world.project, &["add", "packages"]);
    git(&world.project, &["commit", "-q", "-m", "app"]);
    let there = World {
        project: app,
        ..world
    };
    there.rules(ALLOW);
    let thread = there.runs("kept").expect("its own rule allows it");
    let state = AppState::new().unwrap();
    let _ = taken_back(&state).await;
    ends(&state, &thread).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_launch_whose_audit_row_is_not_written_does_not_happen() {
    let Some(world) = World::start() else { return };
    world.rules(ALLOW);
    let sql = |text: &str| {
        rusqlite::Connection::open(tervin_core::paths::workspace_db())
            .and_then(|c| c.execute_batch(text))
            .unwrap()
    };
    for phase in ["requested", "decided"] {
        sql(&format!(
            "CREATE TRIGGER full BEFORE INSERT ON audit WHEN NEW.phase = '{phase}'
             BEGIN SELECT RAISE(ABORT, 'no room'); END"
        ));
        let why = world.runs("kept").unwrap_err();
        assert!(why.contains("could not write this decision"), "{why}");
        sql("DROP TRIGGER full");
        world.nothing_ran(&why);
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn what_cannot_be_left_running_is_refused_before_anything_runs() {
    let Some(world) = World::start() else { return };
    world.rules(ALLOW);
    for (profile, says) in [
        ("claude", "only after it has asked Tervin about a tool call"),
        ("plain", "Keep running when Tervin closes"),
        ("absent", "no profile `absent`"),
    ] {
        let why = world.runs(profile).unwrap_err();
        assert!(why.contains(says), "{why}");
        world.nothing_ran(&why);
    }
    let outside = world.home.path().join("outside");
    std::fs::create_dir_all(&outside).unwrap();
    let why = ended(world.command("kept", &outside)).unwrap_err();
    assert!(why.contains("not in a Git repository"), "{why}");
    world.nothing_ran(&why);

    // A repository with no commit gives no worktree, so the agent would end with the command.
    let empty = world.home.path().join("empty");
    std::fs::create_dir_all(empty.join(".tervin")).unwrap();
    git(&empty, &["init", "-q"]);
    let there = World {
        project: empty.canonicalize().unwrap(),
        ..world
    };
    there.rules(ALLOW);
    let why = there.runs("kept").unwrap_err();
    assert!(
        why.contains("only a Thread in its own worktree is kept"),
        "{why}"
    );
    there.nothing_ran(&why);
}

#[tokio::test(flavor = "multi_thread")]
async fn it_is_refused_while_tervin_is_open_or_by_another_program_or_for_an_older_database() {
    let Some(world) = World::start() else { return };
    world.rules(ALLOW);
    {
        let state = AppState::new().unwrap();
        holds::opened(&state).unwrap();
        let why = world.runs("kept").unwrap_err();
        assert!(why.contains("Tervin is open"), "{why}");
        assert!(why.contains("launch-task"), "{why}");
        drop(state);
    }
    {
        // One that could not write down which program it is, is still open.
        let program = tervin_core::paths::data_dir().join("holds/program");
        std::fs::remove_file(&program).unwrap();
        std::fs::create_dir(&program).unwrap();
        let state = AppState::new().unwrap();
        holds::opened(&state).unwrap_err();
        let why = world.runs("kept").unwrap_err();
        assert!(why.contains("Tervin is open"), "{why}");
        std::fs::remove_dir(&program).unwrap();
        drop(state);
    }
    world.last_opened(Path::new("/bin/sh"));
    // The index walk of the Tervin above keeps its state a moment longer.
    let mut why = String::new();
    until("that Tervin to go", || {
        why = world.runs("kept").unwrap_err();
        !why.contains("Tervin is open")
    })
    .await;
    assert!(why.contains("not the Tervin you last opened"), "{why}");
    assert!(why.contains("/bin/sh"), "{why}");
    std::fs::remove_file(tervin_core::paths::data_dir().join("holds/program")).unwrap();
    let why = world.runs("kept").unwrap_err();
    assert!(why.contains("Open Tervin once first"), "{why}");
    world.last_opened(&std::env::current_exe().unwrap());
    world.nothing_ran(&why);

    // Only the app migrates.
    let db = rusqlite::Connection::open(tervin_core::paths::workspace_db()).unwrap();
    let version = || -> i64 {
        db.pragma_query_value(None, "user_version", |row| row.get(0))
            .unwrap()
    };
    let now = version();
    db.pragma_update(None, "user_version", now - 1).unwrap();
    let why = world.runs("kept").unwrap_err();
    assert!(why.contains("Open Tervin once"), "{why}");
    assert_eq!(version(), now - 1, "the command migrated the database");
    db.pragma_update(None, "user_version", now).unwrap();
}

/// What a second process on the workspace database does to the first, and a Tervin that opens
/// while the command is still starting an agent: nothing is lost, and the agent is taken back.
#[tokio::test(flavor = "multi_thread")]
async fn a_tervin_that_opens_while_an_agent_is_being_started_loses_no_row_and_takes_it_back() {
    let Some(world) = World::start() else { return };
    world.rules(ALLOW);
    for round in 0..3 {
        let child = world.command("kept", &world.project);
        let lock = std::fs::File::open(tervin_core::paths::data_dir().join("holds/open"));
        let lock = match lock {
            Ok(lock) => lock,
            Err(_) => {
                let at = tervin_core::paths::data_dir().join("holds/open");
                until("the command to run", || at.exists()).await;
                std::fs::File::open(at).unwrap()
            }
        };
        until("the command to take its turn", || {
            match lock.try_lock_shared() {
                Ok(()) => {
                    lock.unlock().unwrap();
                    false
                }
                Err(_) => true,
            }
        })
        .await;
        drop(lock);

        // Opening migrates, prunes and settles beside the command's own writes.
        let state = AppState::new().expect("Tervin did not open beside the command");
        holds::opened(&state).unwrap();
        let mine = ThreadId::from_external(format!("thread_mine_{round}"));
        let agent = || AgentIdentity::new("codex", "kept", tervin_core::Tier::Structured);
        let mut row = tervin_core::thread::Thread::new(agent(), "/", "mine");
        row.id = mine.clone();
        state.store.upsert_thread(&row).unwrap();
        let (writer, id) = (state.clone(), mine.clone());
        let writes = tokio::task::spawn_blocking(move || {
            for n in 0..400 {
                let event = tervin_core::TervinEvent::new(
                    agent(),
                    format!("event {n}"),
                    tervin_core::EventPayload::ThreadState {
                        state: ThreadState::Editing,
                    },
                )
                .with_thread(id.clone());
                writer.store.append_event(&event, None).unwrap();
                let detail = format!("{n}");
                (writer.store)
                    .append_audit(
                        Some(&id),
                        "me",
                        "mine",
                        "decided",
                        None,
                        None,
                        None,
                        None,
                        Some(&detail),
                    )
                    .unwrap();
            }
            writer
                .store
                .set_thread_state(&id, ThreadState::Editing)
                .unwrap();
        });
        let told = taken_back(&state).await;
        writes.await.unwrap();
        let thread = ended(child).expect("the command was disturbed by a Tervin that opened");
        assert_eq!(told.len(), 1, "round {round}: {told:?}");
        assert_eq!(told[0].thread_id, thread);
        assert_eq!(told[0].standing, Standing::Back, "round {round}: {told:?}");
        assert_eq!(record(&thread).agent.now(), Now::Running);

        assert_eq!(state.store.thread_events(&mine, 1000).unwrap().len(), 400);
        let mine_state = state.store.get_thread(&mine).unwrap().unwrap().state;
        assert_eq!(mine_state, ThreadState::Editing);
        let db = rusqlite::Connection::open(tervin_core::paths::workspace_db()).unwrap();
        let one = |sql: &str| -> String { db.query_row(sql, [], |row| row.get(0)).unwrap() };
        assert_eq!(
            one(&format!(
                "SELECT CAST(COUNT(*) AS TEXT) FROM audit WHERE thread_id = '{mine}'"
            )),
            "400"
        );
        assert_eq!(one("PRAGMA integrity_check"), "ok");
        assert_eq!(one("PRAGMA journal_mode"), "wal");
        assert_eq!(audited(&state).len(), 2 * (round + 1));
        ends(&state, &thread).await;
        // Let go of its share of the lock, as a Tervin that quits does.
        state.threads.write().clear();
        drop(db);
        let weak = Arc::downgrade(&state);
        drop(state);
        until("that Tervin to go", || weak.strong_count() == 0).await;
    }
}

#[test]
fn the_real_command_prints_its_thread_and_ends_while_the_agent_goes_on_until_it_is_stopped() {
    let Some(world) = World::start() else { return };
    world.rules(ALLOW);
    world.last_opened(Path::new(tervin()));
    let run = |args: &[&str]| {
        let out = Command::new(tervin())
            .args(["agent"])
            .args(args)
            .current_dir(&world.project)
            .stdin(Stdio::null())
            .output()
            .unwrap();
        let text = |bytes: &[u8]| String::from_utf8_lossy(bytes).into_owned();
        (out.status.code(), text(&out.stdout), text(&out.stderr))
    };
    let (code, said, told) = run(&["start", "--profile", "kept", PROMPT]);
    assert_eq!(code, Some(0), "{told}");
    let id = said.trim();
    assert_eq!(said, format!("{id}\n"));
    assert!(told.contains("24 hours"), "{told}");
    let Record { agent, holder, .. } = record(&ThreadId::from_external(id));
    assert_eq!(agent.now(), Now::Running);

    let (code, listed, _) = run(&["list"]);
    assert_eq!(code, Some(0));
    for part in [id, "running with no Tervin", PROMPT, &agent.pid.to_string()] {
        assert!(listed.contains(part), "{part}: {listed}");
    }
    let (code, _, why) = run(&["stop", "../open"]);
    assert_eq!(code, Some(1));
    assert!(why.contains("No agent is kept running"), "{why}");
    let (code, stopped, why) = run(&["stop", id]);
    assert_eq!(code, Some(0), "{why}");
    assert!(stopped.contains(id), "{stopped}");
    assert_eq!(agent.now(), Now::Gone);
    let (_, listed, _) = run(&["list"]);
    assert!(listed.contains("ended. Open Tervin to read"), "{listed}");
    // It waits for a Tervin this test does not open.
    // SAFETY: a signal to the process this test's command started, told by its id and start time.
    assert_eq!(holder.now(), Now::Running);
    unsafe { libc::kill(holder.pid as i32, libc::SIGTERM) };
    let gone = Instant::now() + SOON;
    while holder.now() != Now::Gone {
        assert!(Instant::now() < gone, "what held it did not go");
        std::thread::sleep(Duration::from_millis(20));
    }
}
