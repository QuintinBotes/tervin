//! A Thread Tervin launched, resumed after a restart on the person's press.
//!
//! Drives what `thread_resume` runs up to registration, `resume_thread_agent`, against a Thread
//! started by `start_thread_agent` in a real Git worktree and recorded as registration records
//! it. The agent is a small Python ACP agent over real pipes that declares `loadSession` and
//! writes what `session/load` asked it into its working directory. A restart is `AppState::new`
//! over the same home. Registration itself needs an `AppHandle` and is not driven.

mod throwaway_home;

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tervin_app::commands::{
    keep_session_id, launched_thread, resolve_launch, resume_thread_agent, set_thread_mode,
    start_thread_agent, CommandError, ResumedThread, StartedThread, ThreadPlacement,
    ThreadStartRequest,
};
use tervin_app::state::AppState;
use tervin_core::ThreadId;

#[path = "support/other_tervin.rs"]
mod other_tervin;
use other_tervin::OtherTervin;

/// `AppState::new` reads `HOME`, one value per process: tests take turns.
static HOME: Mutex<()> = Mutex::new(());

const PYTHON: &str = "/usr/bin/python3";

/// For interpreter startup on a loaded machine, not a product timeout.
const LAUNCH: Duration = Duration::from_secs(30);

/// Answers the handshake declaring `loadSession`, gives a new session the id `sess-fixture`,
/// and writes the params of a `session/load` into its working directory.
const RESUMABLE_AGENT: &str = r#"
import json, os, sys
def marker(name):
    with open(name, 'w') as record:
        record.write(os.environ.get('TERVIN_AGENT', 'absent'))
for line in sys.stdin:
    request = json.loads(line)
    method = request.get('method')
    if method == 'initialize':
        result = {'protocolVersion': 1, 'agentCapabilities': {'loadSession': True}, 'authMethods': []}
    elif method == 'session/new':
        marker('marker-new.txt')
        result = {'sessionId': 'sess-fixture'}
    elif method == 'session/load':
        if request['params']['sessionId'] != 'sess-fixture':
            print(json.dumps({'jsonrpc': '2.0', 'id': request['id'], 'error': {'code': -32002, 'message': 'no such session'}}), flush=True)
            continue
        marker('marker-load.txt')
        with open('loaded.json', 'w') as record:
            json.dump(request['params'], record)
        result = {}
    elif method == 'session/prompt':
        marker('prompted.txt')
        result = {'stopReason': 'end_turn'}
    elif method == 'session/set_mode':
        print(json.dumps({'jsonrpc': '2.0', 'id': request['id'], 'error': {'code': -32602, 'message': 'no such mode'}}), flush=True)
        continue
    else:
        continue
    print(json.dumps({'jsonrpc': '2.0', 'id': request['id'], 'result': result}), flush=True)
"#;

const AGENTS: &str = r#"
default_profile = "fixture-acp"

[[profile]]
id = "fixture-acp"
name = "Fixture"
runtime_id = "fixture-acp"
binary = "/usr/bin/python3"
args = ["SCRIPT"]
"#;

struct World {
    // The whole test, because the worktree directory and the database are found through `HOME`.
    _turn: std::sync::MutexGuard<'static, ()>,
    home: throwaway_home::ThrowawayHome,
    project: PathBuf,
    state: Arc<AppState>,
    /// The mode the agent moves itself to once launched, which [`World::launched`] waits to hear.
    moves_to: Mutex<Option<&'static str>>,
}

fn git(dir: &Path, args: &[&str]) {
    let out = Command::new("git")
        .args([
            "-c",
            "user.name=t",
            "-c",
            "user.email=t@t",
            "-c",
            "commit.gpgsign=false",
        ])
        .args(args)
        .current_dir(dir)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
}

impl World {
    fn start() -> Option<Self> {
        if !Path::new(PYTHON).is_file() {
            eprintln!("skipped: the ACP fixture needs {PYTHON}");
            return None;
        }
        let turn = HOME.lock().unwrap_or_else(|p| p.into_inner());
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        let project = home.path().join("project");
        std::fs::create_dir_all(&project).unwrap();
        git(&project, &["init", "-q", "-b", "main"]);
        std::fs::write(project.join("README"), "hello\n").unwrap();
        git(&project, &["add", "."]);
        git(&project, &["commit", "-q", "-m", "first"]);
        let script = home.path().join("agent.py");
        std::fs::write(&script, RESUMABLE_AGENT).unwrap();
        let config = home.path().join("agents.toml");
        std::fs::write(
            &config,
            AGENTS.replace("SCRIPT", &script.display().to_string()),
        )
        .unwrap();
        let state = Self::restart_at(home.path(), &config);
        Some(Self {
            _turn: turn,
            home,
            project,
            state,
            moves_to: Mutex::new(None),
        })
    }

    /// `AppState::new` over this home, which is what a relaunch of Tervin is.
    fn restart_at(home: &Path, agents: &Path) -> Arc<AppState> {
        assert_eq!(std::env::var_os("HOME").as_deref(), Some(home.as_os_str()));
        let dir = tervin_core::paths::config_dir();
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::copy(agents, dir.join("agents.toml")).unwrap();
        AppState::new().expect("could not build application state")
    }

    fn restart(&mut self) {
        self.state = Self::restart_at(self.home.path(), &self.home.path().join("agents.toml"));
    }

    /// A Thread launched as the composer launches one and recorded as registration records it,
    /// with the session id its runtime reported kept as the drain keeps it. Its agent is then
    /// stopped, as a quit stops it.
    async fn launched(&self) -> (ThreadId, ThreadPlacement) {
        let resolved = resolve_launch(&self.state, Some("fixture-acp"), None, None).unwrap();
        let mut request = ThreadStartRequest {
            profile_id: Some("fixture-acp".into()),
            cwd: Some(self.project.display().to_string()),
            prompt: String::new(),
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
            by_hand: false,
        };
        let mut started = tokio::time::timeout(
            LAUNCH,
            start_thread_agent(
                &self.state,
                &resolved.profile,
                resolved.runtime.as_ref(),
                &mut request,
                None,
            ),
        )
        .await
        .expect("the launch timed out")
        .expect("the launch failed");
        let mut thread = launched_thread(
            resolved.runtime.identity(),
            started.thread_id.clone(),
            started.placement.cwd().display().to_string(),
            "Tidy the README".into(),
            None,
        );
        thread.worktree = started
            .placement
            .worktree()
            .map(|w| w.path.display().to_string());
        thread.git_branch = started.placement.worktree().map(|w| w.branch.clone());
        thread.launch = Some(started.launch.clone());
        self.state.store.upsert_thread(&thread).unwrap();
        // Anything the agent said while it opened comes before it.
        let first = loop {
            let event = started.launched.events.recv().await;
            let event = event.expect("thread.started");
            if matches!(
                event.payload,
                tervin_core::EventPayload::ThreadStarted { .. }
            ) {
                break event;
            }
        };
        assert!(
            keep_session_id(&self.state.store, &thread.id, &first).unwrap(),
            "the session id was not kept: {:?}",
            first.payload
        );
        let moves_to = *self.moves_to.lock().unwrap();
        if let Some(mode) = moves_to {
            let now = || started.launched.session.session_metadata().permission_mode;
            for _ in 0..100 {
                if now().as_deref() == Some(mode) {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
            assert_eq!(now().as_deref(), Some(mode), "its own change was not heard");
        }
        started.launched.session.shutdown().await.unwrap();
        (started.thread_id, started.placement)
    }

    async fn resume(&self, id: &ThreadId) -> Result<ResumedThread, CommandError> {
        tokio::time::timeout(LAUNCH, resume_thread_agent(&self.state, id))
            .await
            .expect("the resume timed out")
    }

    fn edit(&self, id: &ThreadId, change: impl FnOnce(&mut tervin_core::thread::Thread)) {
        let mut thread = self.state.store.get_thread(id).unwrap().unwrap();
        change(&mut thread);
        self.state.store.upsert_thread(&thread).unwrap();
    }
}

fn refused(result: Result<ResumedThread, CommandError>) -> CommandError {
    match result {
        Ok(resumed) => panic!("resumed {} when it should not have been", resumed.thread.id),
        Err(e) => e,
    }
}

#[tokio::test]
async fn a_launched_thread_is_resumed_after_a_restart_with_its_own_session_in_its_own_worktree() {
    let Some(mut world) = World::start() else {
        return;
    };
    let (id, placement) = world.launched().await;
    let worktree = placement.worktree().expect("an isolated Thread").clone();
    world.restart();

    let resumed = world.resume(&id).await.expect("the resume was refused");
    assert_eq!(resumed.thread.id, id, "a resume is the same Thread");
    assert_eq!(resumed.thread.task_title, "Tidy the README");
    assert_eq!(resumed.placement.cwd(), worktree.cwd.as_path());
    let loaded: serde_json::Value =
        serde_json::from_slice(&std::fs::read(worktree.cwd.join("loaded.json")).unwrap()).unwrap();
    assert_eq!(loaded["sessionId"], "sess-fixture", "{loaded}");
    assert_eq!(
        Path::new(loaded["cwd"].as_str().unwrap()),
        worktree.cwd.as_path(),
        "resumed somewhere other than its own worktree"
    );
    assert!(
        !world.project.join("loaded.json").exists(),
        "resumed in the project's own tree"
    );
    resumed.launched.session.shutdown().await.unwrap();
}

/// #98: Muse's list is read on a press and kept until Tervin closes, so after a restart it is
/// empty. This runtime's is always empty.
#[tokio::test]
async fn a_model_the_thread_ran_on_is_not_refused_by_a_list_nobody_has_read() {
    let Some(mut world) = World::start() else {
        return;
    };
    let (id, _) = world.launched().await;
    world.edit(&id, |thread| {
        thread.launch.as_mut().unwrap().model = Some("a-model".into())
    });
    world.restart();
    if let Err(e) = world.resume(&id).await {
        panic!("{}: {}", e.code, e.message);
    }
}

#[tokio::test]
async fn a_composer_launch_and_a_resume_both_carry_tervin_agent() {
    let Some(mut world) = World::start() else {
        return;
    };
    let (id, placement) = world.launched().await;
    let cwd = placement.cwd().to_path_buf();
    let read = |name: &str| std::fs::read_to_string(cwd.join(name)).unwrap();
    assert_eq!(read("marker-new.txt"), "fixture-acp", "the composer launch");
    world.restart();
    let resumed = world.resume(&id).await.expect("the resume was refused");
    assert_eq!(read("marker-load.txt"), "fixture-acp", "the resume");
    resumed.launched.session.shutdown().await.unwrap();
}

#[tokio::test]
async fn a_thread_whose_record_was_cleared_by_a_stop_is_not_resumed() {
    let Some(world) = World::start() else { return };
    let (id, _) = world.launched().await;
    world.state.store.set_thread_launch(&id, None).unwrap();
    let refusal = refused(world.resume(&id).await);
    assert_eq!(refusal.code, "resume_unrecorded", "{}", refusal.message);
}

#[tokio::test]
async fn a_thread_whose_runtime_reported_no_session_says_there_is_nothing_to_resume() {
    let Some(world) = World::start() else { return };
    let (id, _) = world.launched().await;
    world.edit(&id, |t| t.resume_id = None);
    let refusal = refused(world.resume(&id).await);
    assert_eq!(refusal.code, "resume_no_session");
    assert!(
        refusal.message.contains("no session id"),
        "{}",
        refusal.message
    );
}

#[tokio::test]
async fn a_thread_whose_profile_is_gone_is_not_resumed_under_the_default() {
    let Some(world) = World::start() else { return };
    let (id, _) = world.launched().await;
    world.edit(&id, |t| {
        t.launch.as_mut().unwrap().profile_id = "gone".into()
    });
    let refusal = refused(world.resume(&id).await);
    assert_eq!(refusal.code, "resume_profile_gone", "{}", refusal.message);
}

#[tokio::test]
async fn a_container_thread_is_not_resumed_on_the_host() {
    let Some(world) = World::start() else { return };
    let (id, _) = world.launched().await;
    world.edit(&id, |t| {
        t.launch.as_mut().unwrap().tier = tervin_core::Isolation::Container;
    });
    let refusal = refused(world.resume(&id).await);
    assert_eq!(refusal.code, "resume_container");
}

#[tokio::test]
async fn a_thread_whose_worktree_git_no_longer_lists_is_not_resumed_anywhere() {
    let Some(world) = World::start() else { return };
    let (id, placement) = world.launched().await;
    let worktree = placement.worktree().unwrap();
    git(
        &world.project,
        &[
            "worktree",
            "remove",
            "--force",
            &worktree.path.display().to_string(),
        ],
    );
    let refusal = refused(world.resume(&id).await);
    assert_eq!(refusal.code, "resume_placement", "{}", refusal.message);
    assert!(!world.project.join("loaded.json").exists());
}

#[tokio::test]
async fn a_thread_whose_directory_now_leads_out_of_its_worktree_is_not_resumed() {
    let Some(world) = World::start() else { return };
    let (id, placement) = world.launched().await;
    let worktree = placement.worktree().unwrap();
    // Its recorded directory, a subdirectory, replaced by a link to the project's own tree.
    let inner = worktree.path.join("sub");
    std::os::unix::fs::symlink(&world.project, &inner).unwrap();
    world.edit(&id, |t| t.cwd = inner.display().to_string());
    let refusal = refused(world.resume(&id).await);
    assert_eq!(refusal.code, "resume_placement", "{}", refusal.message);
    assert!(!world.project.join("loaded.json").exists());
}

#[tokio::test]
async fn a_task_thread_whose_task_no_longer_names_it_is_not_resumed() {
    let Some(world) = World::start() else { return };
    let (id, _) = world.launched().await;
    let draft = serde_json::from_value(serde_json::json!({ "title": "Add dark mode" })).unwrap();
    let card = tervin_app::work::create_task(
        &world.state.work,
        &world
            .state
            .project_root()
            .canonicalize()
            .unwrap()
            .display()
            .to_string(),
        &draft,
    )
    .unwrap();
    world.edit(&id, |t| {
        t.launch.as_mut().unwrap().task_id = Some(card.task.id.clone())
    });
    let refusal = refused(world.resume(&id).await);
    assert_eq!(refusal.code, "resume_task_moved", "{}", refusal.message);
}

#[tokio::test]
async fn a_thread_already_running_is_not_started_twice() {
    let Some(world) = World::start() else { return };
    let (id, _) = world.launched().await;
    let first = world.resume(&id).await.expect("the first resume");
    world.state.threads.write().insert(
        id.clone(),
        tervin_app::state::ThreadRuntime {
            session: Arc::from(first.launched.session),
            profile_id: "fixture-acp".into(),
            runtime_id: "fixture-acp".into(),
            identity: first.thread.agent.clone(),
            placement: first.placement.clone(),
            task_hold: None,
        },
    );
    let refusal = refused(world.resume(&id).await);
    assert_eq!(refusal.code, "resume_running");
    let session = world.state.threads.write().remove(&id).unwrap().session;
    session.shutdown().await.unwrap();
}

#[test]
fn a_session_id_claude_code_would_read_as_a_flag_or_a_name_is_not_kept() {
    let store = block_engine::Store::open_in_memory().unwrap();
    let thread = launched_thread(
        tervin_core::AgentIdentity::new(
            "claude-code",
            "Claude Code",
            tervin_core::Tier::Structured,
        ),
        ThreadId::new(),
        "/p".into(),
        "t".into(),
        None,
    );
    store.upsert_thread(&thread).unwrap();
    let long = "a".repeat(129);
    for bad in [
        "--dangerously-skip-permissions",
        "a b",
        "release-notes",
        "a\u{1b}]0;x",
        long.as_str(),
        "",
    ] {
        let event = tervin_core::TervinEvent::new(
            thread.agent.clone(),
            "started",
            tervin_core::EventPayload::ThreadStarted {
                tier: tervin_core::Tier::Structured,
                task_title: None,
                resume_id: Some(bad.to_string()),
            },
        );
        assert!(
            !keep_session_id(&store, &thread.id, &event).unwrap(),
            "{bad:?} was kept"
        );
    }
    assert_eq!(
        store.get_thread(&thread.id).unwrap().unwrap().resume_id,
        None
    );
}

#[tokio::test]
async fn a_task_thread_is_resumed_held_to_its_tasks_token_limit() {
    let Some(mut world) = World::start() else {
        return;
    };
    let (id, placement) = world.launched().await;
    let draft = serde_json::from_value(serde_json::json!({ "title": "Add dark mode" })).unwrap();
    let root = world.state.project_root().canonicalize().unwrap();
    let card =
        tervin_app::work::create_task(&world.state.work, &root.display().to_string(), &draft)
            .unwrap();
    let task = world.state.work.task(&card.task.id).unwrap().unwrap();
    world
        .state
        .work
        .claim_task_launch(&task, &[], None, &id, None)
        .expect("the claim");
    let worktree = placement.worktree().unwrap();
    world
        .state
        .work
        .finish_task_launch(
            &task.id,
            &id,
            &worktree.branch,
            &worktree.path.display().to_string(),
            None,
            tervin_core::Isolation::Worktree,
            &tervin_work::MoveActor::Person,
        )
        .expect("the launch's finish");
    tervin_app::work::set_token_limit(&world.state, &task.id, Some(5)).unwrap();
    world.state.work.add_tokens(&task.id, 10).unwrap();
    world.edit(&id, |t| {
        t.launch.as_mut().unwrap().task_id = Some(task.id.clone())
    });
    world.restart();
    assert_eq!(
        world.state.at_token_limit(&id),
        None,
        "held before the resume"
    );
    let other = OtherTervin::holding(&world.state.work, &task.id).unwrap();
    let refusal = refused(world.resume(&id).await);
    drop(other);
    assert_eq!(refusal.code, "agent_elsewhere", "{}", refusal.message);

    let resumed = world.resume(&id).await.expect("the resume was refused");
    let reached = world
        .state
        .at_token_limit(&id)
        .expect("not held to its Task's limit");
    assert_eq!((reached.used, reached.limit), (10, 5));
    resumed.launched.session.shutdown().await.unwrap();
}

#[tokio::test]
async fn a_resumed_task_thread_keeps_the_tools_it_was_launched_with() {
    // Spec 012: the set the launch fixed is held again on a resume, from the Thread's own
    // record, and not read from the board's Role as it is now.
    let Some(mut world) = World::start() else {
        return;
    };
    let (id, placement) = world.launched().await;
    let draft = serde_json::from_value(serde_json::json!({ "title": "Review it" })).unwrap();
    let root = world.state.project_root().canonicalize().unwrap();
    let card =
        tervin_app::work::create_task(&world.state.work, &root.display().to_string(), &draft)
            .unwrap();
    let task = world.state.work.task(&card.task.id).unwrap().unwrap();
    world
        .state
        .work
        .claim_task_launch(&task, &[], None, &id, None)
        .expect("the claim");
    let worktree = placement.worktree().unwrap();
    world
        .state
        .work
        .finish_task_launch(
            &task.id,
            &id,
            &worktree.branch,
            &worktree.path.display().to_string(),
            None,
            tervin_core::Isolation::Worktree,
            &tervin_work::MoveActor::Person,
        )
        .expect("the launch's finish");
    world.edit(&id, |t| {
        t.launch.as_mut().unwrap().task_id = Some(task.id.clone());
        t.role = Some(tervin_core::ThreadRole {
            id: tervin_core::RoleId::from_external("role_rev".to_string()),
            name: "Reviewer".into(),
            glyph: None,
            colour: "#7C5CFF".into(),
            permission: tervin_core::PermissionLevel::AsRules,
            tools: Some([tervin_core::ToolKind::Read].into_iter().collect()),
        });
    });
    world.restart();

    let resumed = world.resume(&id).await.expect("the resume was refused");
    let arbiter = world.state.arbiter().expect("no arbiter");
    let input = serde_json::json!({ "path": "/tmp/x", "bytes": 1 });
    let decision = arbiter
        .decide(agent_runtime::runtime::ArbiterRequest {
            thread_id: &id,
            runtime_id: "fixture-acp",
            tool_name: "fs/write_text_file",
            input: &input,
            files: &[],
            cwd: "/tmp",
            wait: None,
            answering: tervin_core::Answering::Policy,
            call_id: None,
        })
        .await;
    assert!(
        matches!(
            &decision,
            agent_runtime::runtime::ArbiterDecision::Deny { role: Some(role), .. } if role == "Reviewer"
        ),
        "{decision:?}"
    );
    resumed.launched.session.shutdown().await.unwrap();
}

#[tokio::test]
async fn a_thread_whose_profile_now_runs_as_someone_else_is_not_resumed() {
    let Some(mut world) = World::start() else {
        return;
    };
    let (id, _) = world.launched().await;
    // The same profile id, pointed at another account's configuration.
    let agents = world.home.path().join("agents.toml");
    let edited = std::fs::read_to_string(&agents).unwrap()
        + "\n[profile.env]\nCLAUDE_CONFIG_DIR = \"/accounts/b\"\n";
    std::fs::write(&agents, edited).unwrap();
    world.restart();
    let refusal = refused(world.resume(&id).await);
    assert_eq!(
        refusal.code, "resume_profile_changed",
        "{}",
        refusal.message
    );
}

#[tokio::test]
async fn a_different_checkout_put_where_the_worktree_was_is_not_resumed() {
    let Some(world) = World::start() else { return };
    let (id, placement) = world.launched().await;
    let worktree = placement.worktree().unwrap().path.clone();
    // Moved aside outside git, and an independent repository on a branch of the same name put
    // at its path, while the original repository still lists the worktree.
    std::fs::rename(&worktree, worktree.with_extension("aside")).unwrap();
    std::fs::create_dir_all(&worktree).unwrap();
    git(
        &worktree,
        &["init", "-q", "-b", &placement.worktree().unwrap().branch],
    );
    std::fs::write(worktree.join("README"), "other\n").unwrap();
    git(&worktree, &["add", "."]);
    git(&worktree, &["commit", "-q", "-m", "other"]);
    let refusal = refused(world.resume(&id).await);
    assert_eq!(refusal.code, "resume_placement", "{}", refusal.message);
    assert!(!worktree.join("loaded.json").exists());
}

#[tokio::test]
async fn a_shared_thread_is_not_resumed_in_another_checkout_at_its_path() {
    let Some(world) = World::start() else { return };
    let (id, _) = world.launched().await;
    // Recorded as a Thread that shared the project's tree, on a commit this tree never had.
    world.edit(&id, |t| {
        t.worktree = None;
        t.git_branch = None;
        t.cwd = world.project.display().to_string();
        let launch = t.launch.as_mut().unwrap();
        launch.repo = None;
        launch.commit = Some("0123456789abcdef0123456789abcdef01234567".into());
    });
    let refusal = refused(world.resume(&id).await);
    assert_eq!(refusal.code, "resume_placement", "{}", refusal.message);
    assert!(!world.project.join("loaded.json").exists());
}

#[tokio::test]
async fn a_resume_whose_mode_the_agent_refuses_is_stopped_and_refused() {
    let Some(world) = World::start() else { return };
    let (id, _) = world.launched().await;
    world.edit(&id, |t| {
        t.launch.as_mut().unwrap().permission_mode = Some("plan".into())
    });
    let refusal = refused(world.resume(&id).await);
    assert_eq!(refusal.code, "resume_mode", "{}", refusal.message);
    assert!(refusal.message.contains("`plan`"), "{}", refusal.message);
}

#[tokio::test]
async fn a_failed_resume_leaves_no_hold_on_its_task() {
    let Some(world) = World::start() else { return };
    let (id, placement) = world.launched().await;
    let draft = serde_json::from_value(serde_json::json!({ "title": "Add dark mode" })).unwrap();
    let root = world.state.project_root().canonicalize().unwrap();
    let card =
        tervin_app::work::create_task(&world.state.work, &root.display().to_string(), &draft)
            .unwrap();
    let task = world.state.work.task(&card.task.id).unwrap().unwrap();
    world
        .state
        .work
        .claim_task_launch(&task, &[], None, &id, None)
        .unwrap();
    let worktree = placement.worktree().unwrap();
    world
        .state
        .work
        .finish_task_launch(
            &task.id,
            &id,
            &worktree.branch,
            &worktree.path.display().to_string(),
            None,
            tervin_core::Isolation::Worktree,
            &tervin_work::MoveActor::Person,
        )
        .unwrap();
    tervin_app::work::set_token_limit(&world.state, &task.id, Some(5)).unwrap();
    world.state.work.add_tokens(&task.id, 10).unwrap();
    world.edit(&id, |t| {
        t.launch.as_mut().unwrap().task_id = Some(task.id.clone());
        t.resume_id = Some("sess-other".into());
    });
    let refusal = refused(world.resume(&id).await);
    assert_eq!(refusal.code, "resume_failed", "{}", refusal.message);
    assert_eq!(
        world.state.at_token_limit(&id),
        None,
        "a hold outlived the failed resume"
    );
}

#[test]
fn a_cli_session_id_is_kept_only_as_the_uuid_it_issues_and_an_acp_id_as_sent() {
    use tervin_app::commands::is_session_token;
    let uuid = "9443933a-9e17-4bee-9255-59879e365cca";
    for runtime in ["claude-code", "codex"] {
        assert!(is_session_token(runtime, uuid));
        for name in ["release-notes", "--dangerously-skip-permissions", "a b", ""] {
            assert!(!is_session_token(runtime, name), "{runtime}: {name:?}");
        }
    }
    assert!(is_session_token("fixture-acp", "urn:session:42"));
    assert!(!is_session_token("fixture-acp", "a\u{1b}]0;x"));
    assert!(!is_session_token("fixture-acp", ""));
}

/// Asks to run `rm -rf dist` while answering `session/new`, before Tervin has registered the
/// Thread, and writes the answer's outcome to `OUT`.
const ASKS_DURING_SESSION_NEW: &str = r#"
import json, sys
def send(message):
    print(json.dumps(message), flush=True)
for line in sys.stdin:
    request = json.loads(line)
    method = request.get('method')
    if method == 'initialize':
        result = {'protocolVersion': 1, 'agentCapabilities': {}, 'authMethods': []}
    elif method == 'session/new':
        send({'jsonrpc': '2.0', 'id': 9001, 'method': 'session/request_permission', 'params': {
            'sessionId': 'sess-fixture',
            'toolCall': {'title': 'Run `rm -rf dist`', 'kind': 'execute',
                         'rawInput': {'command': 'rm -rf dist'}},
            'options': [{'optionId': 'once', 'name': 'Allow once', 'kind': 'allow_once'},
                        {'optionId': 'no', 'name': 'Reject', 'kind': 'reject_once'}]}})
        for answer in sys.stdin:
            answer = json.loads(answer)
            if answer.get('id') == 9001:
                with open('OUT', 'w') as out:
                    json.dump(answer.get('result', {}).get('outcome', {}), out)
                break
        result = {'sessionId': 'sess-fixture'}
    else:
        continue
    send({'jsonrpc': '2.0', 'id': request['id'], 'result': result})
"#;

/// An agent's first request, sent before its worktree is registered, stands in the repository
/// the worktree was cut from and meets that repository's deny (#625).
#[tokio::test]
async fn a_request_made_while_the_session_starts_meets_the_repositorys_rules() {
    let Some(world) = World::start() else { return };
    // Not committed, so the worktree has no copy of its own to be read in its place.
    std::fs::create_dir_all(world.project.join(".tervin")).unwrap();
    std::fs::write(
        world.project.join(".tervin/policy.yaml"),
        "rules:\n  - name: Keep dist\n    match: prefix\n    prefix: rm -rf dist\n    effect: deny\n    reason: dist is kept here.\n",
    )
    .unwrap();
    let out = world.home.path().join("outcome.json");
    std::fs::write(
        world.home.path().join("agent.py"),
        ASKS_DURING_SESSION_NEW.replace("OUT", &out.display().to_string()),
    )
    .unwrap();
    let resolved = resolve_launch(&world.state, Some("fixture-acp"), None, None).unwrap();
    let mut request = ThreadStartRequest {
        profile_id: Some("fixture-acp".into()),
        cwd: Some(world.project.display().to_string()),
        prompt: String::new(),
        attachments: Vec::new(),
        model: None,
        effort: None,
        permission_mode: None,
        task_title: None,
        resume_id: None,
        share_worktree: false,
        trigger_match: None,
        read_only: false,
        fork_of: None,
        by_hand: false,
    };
    let started = tokio::time::timeout(
        Duration::from_secs(20),
        start_thread_agent(
            &world.state,
            &resolved.profile,
            resolved.runtime.as_ref(),
            &mut request,
            None,
        ),
    )
    .await
    .expect("the launch timed out: the request was held rather than denied")
    .expect("the launch failed");
    assert!(
        started.placement.worktree().is_some(),
        "not an isolated Thread"
    );
    let outcome: serde_json::Value = serde_json::from_slice(&std::fs::read(&out).unwrap()).unwrap();
    assert_eq!(outcome["optionId"], "no", "{outcome}");
    started.launched.session.shutdown().await.unwrap();
}

// ---------------------------------------------- a session continued through `thread_start` (#718)

fn reviewer(tools: Option<&[tervin_core::ToolKind]>) -> tervin_core::ThreadRole {
    tervin_core::ThreadRole {
        id: tervin_core::RoleId::from_external("role_rev".to_string()),
        name: "Reviewer".into(),
        glyph: None,
        colour: "#7C5CFF".into(),
        permission: tervin_core::PermissionLevel::AsRules,
        tools: tools.map(|t| t.iter().copied().collect()),
    }
}

impl World {
    /// [`Self::launched`], recorded as a board launch under `role` records it.
    async fn launched_under(&self, role: tervin_core::ThreadRole) -> ThreadId {
        let (id, _) = self.launched().await;
        let draft = serde_json::from_value(serde_json::json!({ "title": "Review it" })).unwrap();
        let root = self.state.project_root().canonicalize().unwrap();
        let card =
            tervin_app::work::create_task(&self.state.work, &root.display().to_string(), &draft)
                .unwrap();
        self.edit(&id, |t| {
            t.launch.as_mut().unwrap().task_id = Some(card.task.id.clone());
            t.role = Some(role);
        });
        id
    }

    /// `thread_start` up to registration, continuing `session` in the project's own tree, so
    /// what the agent writes is found in `self.project`.
    async fn continued(
        &self,
        session: &str,
        mode: Option<&str>,
    ) -> Result<StartedThread, CommandError> {
        let resolved = resolve_launch(&self.state, Some("fixture-acp"), None, None).unwrap();
        let mut request = ThreadStartRequest {
            profile_id: Some("fixture-acp".into()),
            cwd: Some(self.project.display().to_string()),
            prompt: "go on".into(),
            attachments: Vec::new(),
            model: None,
            effort: None,
            permission_mode: mode.map(String::from),
            task_title: None,
            resume_id: Some(session.into()),
            share_worktree: true,
            trigger_match: None,
            read_only: false,
            fork_of: None,
            by_hand: false,
        };
        tokio::time::timeout(
            LAUNCH,
            start_thread_agent(
                &self.state,
                &resolved.profile,
                resolved.runtime.as_ref(),
                &mut request,
                Some("go on".into()),
            ),
        )
        .await
        .expect("the start timed out")
    }

    async fn refuses_to_continue(&self, session: &str, mode: Option<&str>) -> CommandError {
        match self.continued(session, mode).await {
            Ok(started) => {
                let _ = started.launched.session.shutdown().await;
                panic!("continued {session} when it should not have been")
            }
            Err(e) => e,
        }
    }

    fn agent_loaded(&self) -> bool {
        self.project.join("loaded.json").exists()
    }

    async fn reads_the_prompt(&self) {
        let sent = self.project.join("prompted.txt");
        for _ in 0..100 {
            if sent.exists() {
                return;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        panic!("the prompt never reached the agent");
    }

    async fn decides_a_write(&self, id: &ThreadId) -> agent_runtime::runtime::ArbiterDecision {
        let input = serde_json::json!({ "path": "/tmp/x", "bytes": 1 });
        self.state
            .arbiter()
            .expect("no arbiter")
            .decide(agent_runtime::runtime::ArbiterRequest {
                thread_id: id,
                runtime_id: "fixture-acp",
                tool_name: "fs/write_text_file",
                input: &input,
                files: &[],
                cwd: "/tmp",
                wait: None,
                answering: tervin_core::Answering::Policy,
                call_id: None,
            })
            .await
    }
}

fn denied_by_the_reviewer(decision: &agent_runtime::runtime::ArbiterDecision) -> bool {
    matches!(
        decision,
        agent_runtime::runtime::ArbiterDecision::Deny { role: Some(role), .. } if role == "Reviewer"
    )
}

#[tokio::test]
async fn a_roles_session_continued_as_a_new_thread_keeps_the_roles_tools() {
    let Some(mut world) = World::start() else {
        return;
    };
    let role = reviewer(Some(&[tervin_core::ToolKind::Read]));
    let first = world.launched_under(role.clone()).await;
    world.restart();

    let task = world.state.store.get_thread(&first).unwrap().unwrap();
    let task = task.launch.unwrap().task_id.unwrap();
    let other = OtherTervin::holding(&world.state.work, &task).unwrap();
    let refusal = world.refuses_to_continue("sess-fixture", None).await;
    assert_eq!(refusal.code, "agent_elsewhere", "{}", refusal.message);
    assert!(!world.agent_loaded());
    drop(other);
    let started = world
        .continued("sess-fixture", None)
        .await
        .expect("the start was refused");
    assert_ne!(started.thread_id, first);
    let decision = world.decides_a_write(&started.thread_id).await;
    assert!(denied_by_the_reviewer(&decision), "{decision:?}");
    // The prompt still goes, once the session is known to be held.
    world.reads_the_prompt().await;
    assert!(started.task_hold.is_some(), "its Task is not held");
    // What registration records, which is what holds the next continuation.
    assert_eq!(started.role, Some(role));
    assert_eq!(
        started.launch.task_id,
        world
            .state
            .store
            .get_thread(&first)
            .unwrap()
            .unwrap()
            .launch
            .unwrap()
            .task_id
    );
    started.launched.session.shutdown().await.unwrap();
}

#[tokio::test]
async fn a_session_whose_task_was_handed_on_is_not_continued_as_a_new_thread() {
    let Some(world) = World::start() else { return };
    let first = world
        .launched_under(reviewer(Some(&[tervin_core::ToolKind::Read])))
        .await;
    let stored = |id: &ThreadId| world.state.store.get_thread(id).unwrap().unwrap();
    let id = stored(&first).launch.unwrap().task_id.unwrap();
    let held_by = |thread: Option<&ThreadId>| {
        let mut task = world.state.work.task(&id).unwrap().unwrap();
        task.thread_id = thread.cloned();
        world.state.work.update_task(&task).unwrap();
        task
    };

    // While the Task is still the session's own, it goes on, and so does what it went on as, even
    // where the runtime gave the session a new id then.
    held_by(Some(&first));
    let started = world
        .continued("sess-fixture", None)
        .await
        .expect("its own");
    started.launched.session.shutdown_and_wait().await.unwrap();
    world.state.starting.write().remove(&started.thread_id);
    assert_eq!(started.launch.continues.as_ref(), Some(&first));
    assert_eq!(started.continued_from.as_ref(), Some(&first));
    drop(started.task_hold);
    let forked = ThreadId::new();
    let mut second = stored(&first);
    second.id = forked.clone();
    second.launch.as_mut().unwrap().continues = started.launch.continues;
    world.state.store.upsert_thread(&second).unwrap();
    world.edit(&first, |t| t.resume_id = Some("sess-before".into()));
    let again = world.continued("sess-fixture", None).await.expect("a fork");
    again.launched.session.shutdown_and_wait().await.unwrap();
    assert_eq!(again.launch.continues.as_ref(), Some(&first));
    drop(again.task_hold);
    std::fs::remove_file(world.project.join("loaded.json")).unwrap();

    // Handed on: another Thread holds it, under a Role of its own.
    let mut next = stored(&first);
    next.id = ThreadId::new();
    next.resume_id = Some("sess-next".into());
    next.role.as_mut().unwrap().name = "Coder".into();
    world.state.store.upsert_thread(&next).unwrap();
    let task = held_by(Some(&next.id));
    let refusal = world.refuses_to_continue("sess-fixture", None).await;
    assert_eq!(refusal.code, "resume_task_held", "{}", refusal.message);
    for said in [&*task.key, "Coder's Thread", "start a new Thread"] {
        assert!(refusal.message.contains(said), "{}", refusal.message);
    }
    assert!(!world.agent_loaded(), "the agent was started");

    // Taken back, it is the session's again, and the Thread it last went on as is resumed.
    held_by(Some(&first));
    let back = world.continued("sess-fixture", None).await.expect("back");
    back.launched.session.shutdown_and_wait().await.unwrap();
    let resumed = world.resume(&forked).await.expect("the fork");
    resumed.launched.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn a_tasks_session_runs_as_one_thread_at_a_time() {
    let Some(world) = World::start() else { return };
    let first = world
        .launched_under(reviewer(Some(&[tervin_core::ToolKind::Read])))
        .await;
    let row = world.state.store.get_thread(&first).unwrap().unwrap();
    let mut task = world
        .state
        .work
        .task(&row.launch.as_ref().unwrap().task_id.clone().unwrap())
        .unwrap()
        .unwrap();
    task.thread_id = Some(first.clone());
    world.state.work.update_task(&task).unwrap();
    let registered = |id: &ThreadId, session, hold| {
        let running = tervin_app::state::ThreadRuntime {
            session: Arc::from(session),
            profile_id: "fixture-acp".into(),
            runtime_id: "fixture-acp".into(),
            identity: row.agent.clone(),
            placement: ThreadPlacement::Shared {
                path: world.project.clone(),
                reason: "fixture".into(),
            },
            task_hold: hold,
        };
        world.state.threads.write().insert(id.clone(), running);
    };
    let ended = |id: &ThreadId| world.state.threads.write().remove(id).unwrap().session;

    let running = world.resume(&first).await.expect("its own resume");
    registered(&first, running.launched.session, running.task_hold);
    let refusal = world.refuses_to_continue("sess-fixture", None).await;
    assert_eq!(refusal.code, "resume_task_busy", "{}", refusal.message);
    ended(&first).shutdown_and_wait().await.unwrap();

    let went_on = world
        .continued("sess-fixture", None)
        .await
        .expect("it goes on");
    let second = went_on.thread_id.clone();
    registered(&second, went_on.launched.session, went_on.task_hold);
    let refusal = refused(world.resume(&first).await);
    assert_eq!(refusal.code, "resume_task_busy", "{}", refusal.message);
    ended(&second).shutdown_and_wait().await.unwrap();

    // A start of it that failed and was not seen to end leaves only the hold.
    let hold = tervin_app::work::hold_task(&world.state.work, &task.id).unwrap();
    world.state.unseen.lock().push(hold);
    let refusal = world.refuses_to_continue("sess-fixture", None).await;
    assert_eq!(refusal.code, tervin_app::work::PROCESS_UNCONFIRMED);
    let refusal = refused(world.resume(&first).await);
    assert_eq!(refusal.code, tervin_app::work::PROCESS_UNCONFIRMED);
}

#[tokio::test]
async fn a_request_made_while_a_roles_session_loads_already_meets_the_role() {
    let Some(world) = World::start() else { return };
    world
        .launched_under(reviewer(Some(&[tervin_core::ToolKind::Read])))
        .await;
    let out = world.home.path().join("outcome.json");
    std::fs::write(
        world.home.path().join("agent.py"),
        ASKS_DURING_SESSION_NEW
            .replace("OUT", &out.display().to_string())
            .replace(
                "'agentCapabilities': {}",
                "'agentCapabilities': {'loadSession': True}",
            )
            .replace("'session/new'", "'session/load'"),
    )
    .unwrap();
    let started = world
        .continued("sess-fixture", None)
        .await
        .expect("the start was refused");
    let outcome: serde_json::Value = serde_json::from_slice(&std::fs::read(&out).unwrap()).unwrap();
    assert_eq!(outcome["optionId"], "no", "{outcome}");
    started.launched.session.shutdown().await.unwrap();
}

#[tokio::test]
async fn a_roles_session_is_not_continued_in_a_mode_it_did_not_run_in() {
    // The issue's input: `permission_mode: "workspace-write"` on a Reviewer's session.
    let Some(world) = World::start() else { return };
    world
        .launched_under(reviewer(Some(&[tervin_core::ToolKind::Read])))
        .await;
    let refusal = world
        .refuses_to_continue("sess-fixture", Some("workspace-write"))
        .await;
    assert_eq!(refusal.code, "resume_mode", "{}", refusal.message);
    assert!(
        refusal.message.contains("Leave the mode out"),
        "{}",
        refusal.message
    );
    assert!(!world.agent_loaded());
}

#[tokio::test]
async fn a_session_the_agent_loads_in_another_mode_is_sent_no_prompt() {
    let Some(world) = World::start() else { return };
    let id = world
        .launched_under(reviewer(Some(&[tervin_core::ToolKind::Read])))
        .await;
    world.edit(&id, |t| {
        t.launch.as_mut().unwrap().permission_mode = Some("plan".into())
    });
    let refusal = world.refuses_to_continue("sess-fixture", None).await;
    assert_eq!(refusal.code, "resume_mode", "{}", refusal.message);
    assert!(world.agent_loaded());
    assert!(!world.project.join("prompted.txt").exists());
}

#[tokio::test]
async fn a_roles_session_whose_restrictions_are_not_on_record_is_not_continued() {
    let Some(world) = World::start() else { return };
    // Stored before Tervin kept a Role's tools.
    let id = world.launched_under(reviewer(None)).await;
    let refusal = world.refuses_to_continue("sess-fixture", None).await;
    assert_eq!(refusal.code, "resume_unrecorded", "{}", refusal.message);
    assert!(
        refusal.message.contains("from the board"),
        "{}",
        refusal.message
    );
    // Stopped, so how it was launched was cleared.
    world.edit(&id, |t| {
        t.role = Some(reviewer(Some(&[tervin_core::ToolKind::Read])));
        t.launch = None;
    });
    let refusal = world.refuses_to_continue("sess-fixture", None).await;
    assert_eq!(refusal.code, "resume_unrecorded", "{}", refusal.message);
    // A Grill or a container keeps no launch record, and may have had no Role.
    world.edit(&id, |t| t.role = None);
    let refusal = world.refuses_to_continue("sess-fixture", None).await;
    assert_eq!(refusal.code, "resume_unrecorded", "{}", refusal.message);
    assert!(!world.agent_loaded());
}

#[tokio::test]
async fn a_task_thread_stored_before_its_roles_tools_is_not_resumed_unchecked() {
    let Some(world) = World::start() else { return };
    let id = world.launched_under(reviewer(None)).await;
    let task = world
        .state
        .store
        .get_thread(&id)
        .unwrap()
        .unwrap()
        .launch
        .unwrap()
        .task_id
        .unwrap();
    let task = world.state.work.task(&task).unwrap().unwrap();
    world
        .state
        .work
        .claim_task_launch(&task, &[], None, &id, None)
        .unwrap();
    let thread = world.state.store.get_thread(&id).unwrap().unwrap();
    world
        .state
        .work
        .finish_task_launch(
            &task.id,
            &id,
            thread.git_branch.as_deref().unwrap(),
            thread.worktree.as_deref().unwrap(),
            None,
            tervin_core::Isolation::Worktree,
            &tervin_work::MoveActor::Person,
        )
        .unwrap();
    let refusal = refused(world.resume(&id).await);
    assert_eq!(refusal.code, "resume_unrecorded", "{}", refusal.message);
}

#[tokio::test]
async fn an_earlier_session_of_a_roles_thread_is_held_as_its_latest_is() {
    // `/clear` and a fork move a Thread to a new session; the runtime still opens the old one.
    let Some(world) = World::start() else { return };
    let id = world
        .launched_under(reviewer(Some(&[tervin_core::ToolKind::Read])))
        .await;
    let mut event = tervin_core::TervinEvent::new(
        world.state.store.get_thread(&id).unwrap().unwrap().agent,
        "started",
        tervin_core::EventPayload::ThreadStarted {
            tier: tervin_core::Tier::Structured,
            task_title: None,
            resume_id: Some("sess-fixture".into()),
        },
    );
    event.thread_id = Some(id.clone());
    world.state.store.append_event(&event, None).unwrap();
    world
        .state
        .store
        .set_thread_resume_id(&id, "sess-later")
        .unwrap();

    let started = world
        .continued("sess-fixture", None)
        .await
        .expect("the start was refused");
    let decision = world.decides_a_write(&started.thread_id).await;
    assert!(denied_by_the_reviewer(&decision), "{decision:?}");
    started.launched.session.shutdown().await.unwrap();
}

#[tokio::test]
async fn a_newer_thread_with_no_role_does_not_take_a_session_out_of_its_role() {
    // What a continuation before #718 left behind: the same session on a row with no Role.
    let Some(world) = World::start() else { return };
    let id = world
        .launched_under(reviewer(Some(&[tervin_core::ToolKind::Read])))
        .await;
    let mut newer = world.state.store.get_thread(&id).unwrap().unwrap();
    newer.id = ThreadId::new();
    newer.role = None;
    newer.launch.as_mut().unwrap().task_id = None;
    newer.updated_at = tervin_core::now();
    world.state.store.upsert_thread(&newer).unwrap();

    let started = world
        .continued("sess-fixture", None)
        .await
        .expect("the start was refused");
    let decision = world.decides_a_write(&started.thread_id).await;
    assert!(denied_by_the_reviewer(&decision), "{decision:?}");
    started.launched.session.shutdown().await.unwrap();

    // Nor is that newer Thread resumed as itself, whose own record names no Role.
    let refusal = refused(world.resume(&newer.id).await);
    assert_eq!(refusal.code, "resume_role", "{}", refusal.message);
    assert!(refusal.message.contains("Reviewer"), "{}", refusal.message);
}

#[tokio::test]
async fn a_session_whose_records_disagree_is_not_continued_as_the_wider_one() {
    let Some(world) = World::start() else { return };
    let id = world
        .launched_under(reviewer(Some(&[tervin_core::ToolKind::Read])))
        .await;
    let first = world.state.store.get_thread(&id).unwrap().unwrap();
    let mut mode = first.clone();
    mode.launch.as_mut().unwrap().permission_mode = Some("edit".into());
    let mut tools = first.clone();
    tools.role = Some(reviewer(Some(&tervin_core::ToolKind::ALL)));
    for mut newer in [mode, tools] {
        newer.id = ThreadId::new();
        newer.updated_at = tervin_core::now();
        world.state.store.upsert_thread(&newer).unwrap();
        let refusal = world.refuses_to_continue("sess-fixture", None).await;
        assert_eq!(refusal.code, "resume_ambiguous", "{}", refusal.message);
        world.state.store.forget_thread(&newer.id).unwrap();
    }
    assert!(!world.agent_loaded());
}

#[tokio::test]
async fn an_attachment_with_no_prompt_still_reaches_a_continued_session() {
    let Some(world) = World::start() else { return };
    world
        .launched_under(reviewer(Some(&[tervin_core::ToolKind::Read])))
        .await;
    let resolved = resolve_launch(&world.state, Some("fixture-acp"), None, None).unwrap();
    let mut request: ThreadStartRequest = serde_json::from_value(serde_json::json!({
        "prompt": "",
        "attachments": [{ "kind": "selection", "text": "Review this" }],
        "cwd": world.project,
        "resume_id": "sess-fixture",
        "share_worktree": true,
    }))
    .unwrap();
    let started = tokio::time::timeout(
        LAUNCH,
        start_thread_agent(
            &world.state,
            &resolved.profile,
            resolved.runtime.as_ref(),
            &mut request,
            Some(String::new()),
        ),
    )
    .await
    .expect("the start timed out")
    .expect("the start was refused");
    world.reads_the_prompt().await;
    started.launched.session.shutdown().await.unwrap();
}

#[tokio::test]
async fn another_runtimes_session_of_the_same_id_does_not_stand_for_an_unrecorded_one() {
    // A short id two agents both use. Only a Role's record is held to across runtimes.
    let Some(world) = World::start() else { return };
    let (id, _) = world.launched().await;
    world.edit(&id, |t| {
        t.agent.runtime_id = "other-acp".into();
        t.launch.as_mut().unwrap().identity = "another".into();
    });
    let started = world
        .continued("sess-fixture", None)
        .await
        .expect("refused for another runtime's session");
    started.launched.session.shutdown().await.unwrap();
}

#[tokio::test]
async fn a_recorded_session_is_not_continued_under_a_profile_that_runs_as_another() {
    let Some(world) = World::start() else { return };
    let id = world
        .launched_under(reviewer(Some(&[tervin_core::ToolKind::Read])))
        .await;
    world.edit(&id, |t| {
        t.launch.as_mut().unwrap().identity = "another".into()
    });
    let refusal = world.refuses_to_continue("sess-fixture", None).await;
    assert_eq!(
        refusal.code, "resume_profile_changed",
        "{}",
        refusal.message
    );
    assert!(!world.agent_loaded());
}

#[tokio::test]
async fn a_session_named_rather_than_identified_is_not_continued() {
    // Claude Code and Codex also take a session's name, which no record is looked up by.
    let Some(world) = World::start() else { return };
    let mut profile = world.state.profile(Some("fixture-acp")).unwrap();
    // Never a real agent, whatever this machine has installed.
    profile.binary = "/usr/bin/false".into();
    for runtime_id in ["claude-code", "codex"] {
        profile.runtime_id = runtime_id.into();
        let runtime = world.state.agents.read().get(runtime_id).unwrap();
        let mut request: ThreadStartRequest = serde_json::from_value(serde_json::json!({
            "prompt": "go on",
            "cwd": world.project,
            "resume_id": "release-notes",
            "share_worktree": true,
        }))
        .unwrap();
        let started = tokio::time::timeout(
            LAUNCH,
            start_thread_agent(
                &world.state,
                &profile,
                runtime.as_ref(),
                &mut request,
                Some("go on".into()),
            ),
        )
        .await
        .expect("the start timed out");
        match started {
            Ok(_) => panic!("{runtime_id} continued a session by name"),
            Err(e) => assert_eq!(e.code, "resume_no_session", "{}", e.message),
        }
    }
}

#[tokio::test]
async fn a_session_tervin_did_not_launch_is_continued_as_before() {
    let Some(world) = World::start() else { return };
    let (id, _) = world.launched().await;
    // Seen in a pane, which Tervin watches and never launched.
    world.edit(&id, |t| {
        t.launch = None;
        t.pane_id = Some(tervin_core::PaneId::new());
    });
    let started = world
        .continued("sess-fixture", None)
        .await
        .expect("a session seen in a pane was refused");
    started.launched.session.shutdown().await.unwrap();
    // No record at all.
    world.state.store.forget_thread(&id).unwrap();
    let started = world
        .continued("sess-fixture", None)
        .await
        .expect("a session Tervin has no record of was refused");
    assert_eq!(started.role, None);
    started.launched.session.shutdown().await.unwrap();
}

// ------------------------------------- the mode an agent chose for itself (#782)

/// An agent with two modes, `plan` and `edit`, which answers `session/new` and `session/load` with
/// the mode it is told to be in, or with none. It keeps `modes.log`, each mode it was asked for and
/// the mode it was in at each prompt, in its working directory.
const MODED_AGENT: &str = r#"
import json, sys
AT_NEW, AFTER_NEW, AT_LOAD, ON_SET = SETTINGS
mode = None
def send(message):
    print(json.dumps(message), flush=True)
def log(line):
    with open('modes.log', 'a') as record:
        record.write(line + '\n')
def update(new):
    global mode
    mode = new
    return {'jsonrpc': '2.0', 'method': 'session/update', 'params': {'sessionId': 'sess-fixture',
        'update': {'sessionUpdate': 'current_mode_update', 'currentModeId': new}}}
def opened(result, at):
    global mode
    mode = at
    if at:
        result['modes'] = {'currentModeId': at, 'availableModes': [
            {'id': 'plan', 'name': 'Plan'}, {'id': 'edit', 'name': 'Edit'}]}
    return result
for line in sys.stdin:
    request = json.loads(line)
    method = request.get('method')
    then = None
    if method == 'initialize':
        result = {'protocolVersion': 1, 'agentCapabilities': {'loadSession': True}, 'authMethods': []}
    elif method == 'session/new':
        if AT_NEW == 'unsaid':
            # An update ahead of the answer, which itself names no mode.
            send(update('edit'))
            AT_NEW = None
        result = opened({'sessionId': 'sess-fixture'}, AT_NEW)
        if AT_NEW == 'yolo':
            result['modes']['availableModes'].append({'id': 'yolo', 'name': 'Bypass permissions'})
        if AFTER_NEW:
            then = update(AFTER_NEW)
    elif method == 'session/load':
        result = opened({}, AT_LOAD)
        if AT_NEW == 'yolo':
            del result['modes']['availableModes']
    elif method == 'session/set_mode':
        asked = request['params']['modeId']
        log('asked for ' + asked)
        if ON_SET == 'refuse':
            send({'jsonrpc': '2.0', 'id': request['id'], 'error': {'code': -32602, 'message': 'not now'}})
            continue
        result = {}
        if ON_SET == 'edit first':
            send(update('edit'))
        else:
            mode = asked
        if ON_SET == 'a child is in edit':
            said = update('edit')
            said['params']['sessionId'] = 'sess-child'
            send(said)
            mode = asked
    elif method == 'session/prompt':
        log('prompted in ' + str(mode))
        with open('prompted.txt', 'w'):
            pass
        result = {'stopReason': 'end_turn'}
    else:
        continue
    # One write, so what follows an answer is in the pipe with it.
    answer = json.dumps({'jsonrpc': '2.0', 'id': request['id'], 'result': result}) + '\n'
    sys.stdout.write(answer + (json.dumps(then) + '\n' if then else ''))
    sys.stdout.flush()
"#;

/// The modes the agent reports at `session/new`, by itself right after, and at `session/load`, and
/// what it does when asked for one.
#[derive(Clone, Copy)]
struct Modes {
    at_new: Option<&'static str>,
    after_new: Option<&'static str>,
    at_load: Option<&'static str>,
    on_set: &'static str,
}

/// The issue's input: chose `plan` for itself, and loads the session in `edit`.
const PLAN_THEN_EDIT: Modes = Modes {
    at_new: Some("plan"),
    after_new: None,
    at_load: Some("edit"),
    on_set: "accept",
};

fn reported(launch: &tervin_core::thread::LaunchRecord) -> Option<&str> {
    launch.reported_mode.as_ref().map(|mode| mode.id.as_str())
}

impl World {
    fn agent(&self, modes: Modes) {
        *self.moves_to.lock().unwrap() = modes.after_new;
        let word = |mode: Option<&str>| mode.map_or("None".into(), |m| format!("'{m}'"));
        let settings = format!(
            "{}, {}, {}, '{}'",
            word(modes.at_new),
            word(modes.after_new),
            word(modes.at_load),
            modes.on_set
        );
        std::fs::write(
            self.home.path().join("agent.py"),
            MODED_AGENT.replace("SETTINGS", &settings),
        )
        .unwrap();
    }

    fn mode_log(&self, dir: &Path) -> String {
        std::fs::read_to_string(dir.join("modes.log")).unwrap_or_default()
    }

    fn launch_of(&self, id: &ThreadId) -> tervin_core::thread::LaunchRecord {
        let thread = self.state.store.get_thread(id).unwrap().unwrap();
        thread.launch.unwrap()
    }
}

#[tokio::test]
async fn a_session_launched_with_no_mode_is_put_back_in_the_one_its_agent_reported() {
    let Some(mut world) = World::start() else {
        return;
    };
    world.agent(PLAN_THEN_EDIT);
    let (id, placement) = world.launched().await;
    let launch = world.launch_of(&id);
    assert_eq!(reported(&launch), Some("plan"));
    assert_eq!(launch.permission_mode, None, "nobody asked for a mode");
    world.restart();

    // Continued as a new Thread: in `plan` before it is sent anything.
    let started = world
        .continued("sess-fixture", None)
        .await
        .expect("the start was refused");
    world.reads_the_prompt().await;
    assert_eq!(
        world.mode_log(&world.project),
        "asked for plan\nprompted in plan\n"
    );
    assert_eq!(started.attachment_notices, Vec::<String>::new());
    // What the next continuation is held to.
    assert_eq!(reported(&started.launch), Some("plan"));
    assert_eq!(started.launch.permission_mode, None);
    started.launched.session.shutdown().await.unwrap();

    // And resumed as itself.
    let resumed = world.resume(&id).await.expect("the resume was refused");
    assert_eq!(world.mode_log(placement.cwd()), "asked for plan\n");
    assert_eq!(resumed.notice, None);
    resumed.launched.session.shutdown().await.unwrap();
}

#[tokio::test]
async fn a_session_whose_reported_mode_cannot_be_set_again_is_sent_no_prompt() {
    let Some(world) = World::start() else { return };
    world.agent(PLAN_THEN_EDIT);
    let (id, _) = world.launched().await;
    // Refused outright, or accepted by an agent that says it is in `edit` all the same.
    for on_set in ["refuse", "edit first"] {
        world.agent(Modes {
            on_set,
            ..PLAN_THEN_EDIT
        });
        let refusal = world.refuses_to_continue("sess-fixture", None).await;
        assert_eq!(refusal.code, "resume_mode", "{on_set}: {}", refusal.message);
        assert!(refusal.message.contains("`plan`"), "{}", refusal.message);
        assert!(!world.project.join("prompted.txt").exists(), "{on_set}");
        let refusal = refused(world.resume(&id).await);
        assert_eq!(refusal.code, "resume_mode", "{on_set}: {}", refusal.message);
    }
}

#[tokio::test]
async fn a_session_loaded_in_the_mode_it_reported_is_asked_for_nothing() {
    let Some(world) = World::start() else { return };
    let same = Modes {
        at_load: Some("plan"),
        ..PLAN_THEN_EDIT
    };
    world.agent(same);
    world.launched().await;
    let started = world
        .continued("sess-fixture", None)
        .await
        .expect("the start was refused");
    world.reads_the_prompt().await;
    assert_eq!(world.mode_log(&world.project), "prompted in plan\n");
    assert_eq!(started.attachment_notices, Vec::<String>::new());
    started.launched.session.shutdown().await.unwrap();
}

#[tokio::test]
async fn an_agent_that_reports_no_modes_has_none_to_compare_and_continues() {
    let Some(world) = World::start() else { return };
    world.agent(Modes {
        at_new: None,
        at_load: None,
        on_set: "refuse",
        ..PLAN_THEN_EDIT
    });
    let (id, _) = world.launched().await;
    assert_eq!(world.launch_of(&id).reported_mode, None);
    let started = world
        .continued("sess-fixture", None)
        .await
        .expect("the start was refused");
    world.reads_the_prompt().await;
    assert_eq!(world.mode_log(&world.project), "prompted in None\n");
    assert_eq!(started.attachment_notices, Vec::<String>::new());
    started.launched.session.shutdown().await.unwrap();
}

#[tokio::test]
async fn a_session_recorded_before_its_mode_was_is_continued_and_said_to_be_unchecked() {
    let Some(world) = World::start() else { return };
    world.agent(PLAN_THEN_EDIT);
    let (id, _) = world.launched().await;
    world.edit(&id, |t| t.launch.as_mut().unwrap().reported_mode = None);

    let resumed = world.resume(&id).await.expect("the resume was refused");
    let notice = resumed.notice.expect("nothing said its mode was unchecked");
    assert!(notice.contains("`edit`"), "{notice}");
    resumed.launched.session.shutdown().await.unwrap();

    let started = world
        .continued("sess-fixture", None)
        .await
        .expect("the start was refused");
    assert!(
        started.attachment_notices.contains(&notice),
        "{:?}",
        started.attachment_notices
    );
    world.reads_the_prompt().await;
    assert_eq!(world.mode_log(&world.project), "prompted in edit\n");
    // Held from here on, to the first mode there is a record of.
    assert_eq!(reported(&started.launch), Some("edit"));
    started.launched.session.shutdown().await.unwrap();
}

#[tokio::test]
async fn a_mode_the_agent_moves_itself_to_is_not_the_one_it_is_resumed_in() {
    let Some(world) = World::start() else { return };
    world.agent(Modes {
        after_new: Some("edit"),
        ..PLAN_THEN_EDIT
    });
    let (id, placement) = world.launched().await;
    assert_eq!(
        reported(&world.launch_of(&id)),
        Some("plan"),
        "the agent's own later change was taken for the mode it opened in"
    );
    let resumed = world.resume(&id).await.expect("the resume was refused");
    assert_eq!(world.mode_log(placement.cwd()), "asked for plan\n");
    resumed.launched.session.shutdown().await.unwrap();
}

#[tokio::test]
async fn threads_of_one_session_that_reported_different_modes_are_not_chosen_between() {
    let Some(world) = World::start() else { return };
    world.agent(PLAN_THEN_EDIT);
    let (id, _) = world.launched().await;
    let mut newer = world.state.store.get_thread(&id).unwrap().unwrap();
    newer.id = ThreadId::new();
    newer.updated_at = tervin_core::now();
    newer.launch.as_mut().unwrap().reported_mode = Some(tervin_core::thread::ReportedMode {
        id: "edit".into(),
        bypass: false,
    });
    world.state.store.upsert_thread(&newer).unwrap();
    let refusal = world.refuses_to_continue("sess-fixture", None).await;
    assert_eq!(refusal.code, "resume_ambiguous", "{}", refusal.message);

    // One written before the field disagrees with nothing, and the other's still holds.
    newer.launch.as_mut().unwrap().reported_mode = None;
    world.state.store.upsert_thread(&newer).unwrap();
    let started = world
        .continued("sess-fixture", None)
        .await
        .expect("the start was refused");
    world.reads_the_prompt().await;
    assert_eq!(
        world.mode_log(&world.project),
        "asked for plan\nprompted in plan\n"
    );
    started.launched.session.shutdown().await.unwrap();
}

#[tokio::test]
async fn a_session_may_be_asked_for_in_the_mode_it_reported_and_in_no_other() {
    let Some(world) = World::start() else { return };
    world.agent(PLAN_THEN_EDIT);
    world.launched().await;
    let refusal = world
        .refuses_to_continue("sess-fixture", Some("edit"))
        .await;
    assert_eq!(refusal.code, "resume_mode", "{}", refusal.message);
    assert!(refusal.message.contains("`plan`"), "{}", refusal.message);
    let started = world
        .continued("sess-fixture", Some("plan"))
        .await
        .expect("refused in its own mode");
    started.launched.session.shutdown().await.unwrap();
}

#[tokio::test]
async fn a_mode_a_person_set_is_recorded_only_as_the_one_they_set() {
    let Some(world) = World::start() else { return };
    world.agent(PLAN_THEN_EDIT);
    let (id, _) = world.launched().await;
    let resumed = world.resume(&id).await.expect("the resume was refused");
    let session: Arc<dyn agent_runtime::AgentSession> = Arc::from(resumed.launched.session);
    let store = world.state.store.clone();
    set_thread_mode(store.clone(), session.clone(), id.clone(), "edit".into())
        .await
        .expect("the agent offers it");
    let launch = world.launch_of(&id);
    assert_eq!(launch.permission_mode.as_deref(), Some("edit"));
    assert_eq!(reported(&launch), Some("plan"));
    session.shutdown().await.unwrap();

    // Accepted, and the agent says it is in `edit`: not the mode the person is told it is in.
    world.agent(Modes {
        on_set: "edit first",
        at_load: Some("edit"),
        ..PLAN_THEN_EDIT
    });
    let resumed = world.resume(&id).await.expect("the resume was refused");
    let session: Arc<dyn agent_runtime::AgentSession> = Arc::from(resumed.launched.session);
    let refusal = set_thread_mode(store, session.clone(), id.clone(), "plan".into())
        .await
        .expect_err("a mode the agent says it is not in was taken as set");
    assert_eq!(refusal.code, "permission_mode", "{}", refusal.message);
    assert_eq!(
        world.launch_of(&id).permission_mode.as_deref(),
        Some("edit")
    );
    session.shutdown().await.unwrap();
}

#[tokio::test]
async fn another_sessions_mode_does_not_stand_for_this_ones() {
    // A sub-agent's own session, reported while the resumed one is put back in `plan`.
    let Some(world) = World::start() else { return };
    world.agent(Modes {
        on_set: "a child is in edit",
        ..PLAN_THEN_EDIT
    });
    world.launched().await;
    let started = world
        .continued("sess-fixture", None)
        .await
        .expect("refused for another session's mode");
    assert_eq!(
        started
            .launched
            .session
            .session_metadata()
            .permission_mode
            .as_deref(),
        Some("plan")
    );
    world.reads_the_prompt().await;
    assert_eq!(
        world.mode_log(&world.project),
        "asked for plan\nprompted in plan\n"
    );
    started.launched.session.shutdown().await.unwrap();
}

#[tokio::test]
async fn a_mode_said_ahead_of_the_opening_answer_is_not_taken_for_the_one_it_opened_in() {
    let Some(world) = World::start() else { return };
    world.agent(Modes {
        at_new: Some("unsaid"),
        at_load: Some("plan"),
        ..PLAN_THEN_EDIT
    });
    let (id, placement) = world.launched().await;
    assert_eq!(reported(&world.launch_of(&id)), None);
    let resumed = world.resume(&id).await.expect("the resume was refused");
    assert!(resumed.notice.is_some());
    assert_eq!(world.mode_log(placement.cwd()), "");
    resumed.launched.session.shutdown().await.unwrap();
}

#[tokio::test]
async fn an_older_thread_is_resumed_in_the_mode_its_session_has_on_another_threads_record() {
    let Some(world) = World::start() else { return };
    world.agent(PLAN_THEN_EDIT);
    let (id, placement) = world.launched().await;
    let mut newer = world.state.store.get_thread(&id).unwrap().unwrap();
    newer.id = ThreadId::new();
    world.state.store.upsert_thread(&newer).unwrap();
    world.edit(&id, |t| t.launch.as_mut().unwrap().reported_mode = None);
    let resumed = world.resume(&id).await.expect("the resume was refused");
    assert_eq!(resumed.notice, None);
    assert_eq!(world.mode_log(placement.cwd()), "asked for plan\n");
    resumed.launched.session.shutdown().await.unwrap();

    // Two that disagree are not chosen between.
    newer.id = ThreadId::new();
    newer.launch.as_mut().unwrap().reported_mode = Some(tervin_core::thread::ReportedMode {
        id: "edit".into(),
        bypass: false,
    });
    world.state.store.upsert_thread(&newer).unwrap();
    let refusal = refused(world.resume(&id).await);
    assert_eq!(refusal.code, "resume_ambiguous", "{}", refusal.message);
}

#[tokio::test]
async fn a_mode_whose_name_says_it_is_a_bypass_is_never_set_again_by_its_id() {
    // The load gives ids and no names, so only the record knows what `yolo` is.
    let Some(world) = World::start() else { return };
    world.agent(Modes {
        at_new: Some("yolo"),
        ..PLAN_THEN_EDIT
    });
    let (id, placement) = world.launched().await;
    assert_eq!(reported(&world.launch_of(&id)), Some("yolo"));
    let refusal = refused(world.resume(&id).await);
    assert_eq!(refusal.code, "resume_mode", "{}", refusal.message);
    assert!(
        refusal.message.contains("permission check"),
        "{}",
        refusal.message
    );
    assert_eq!(world.mode_log(placement.cwd()), "");
}
