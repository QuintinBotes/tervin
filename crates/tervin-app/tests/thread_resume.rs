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
    keep_session_id, launched_thread, resolve_launch, resume_thread_agent, start_thread_agent,
    CommandError, ResumedThread, StartedThread, ThreadPlacement, ThreadStartRequest,
};
use tervin_app::state::AppState;
use tervin_core::ThreadId;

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
        let first = started
            .launched
            .events
            .recv()
            .await
            .expect("thread.started");
        assert!(
            keep_session_id(&self.state.store, &thread.id, &first).unwrap(),
            "the session id was not kept: {:?}",
            first.payload
        );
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
    // While another process holds the Task, as the Tervin running its agent does (#786).
    let mut board = world.state.work.path().unwrap().canonicalize().unwrap();
    board.as_mut_os_string().push(".task-locks");
    std::fs::create_dir_all(&board).unwrap();
    let mut other = std::process::Command::new(PYTHON)
        .args([
            "-c",
            "import fcntl,sys\nf=open(sys.argv[1],'a')\nfcntl.flock(f,fcntl.LOCK_EX)\n\
             print('held',flush=True)\nsys.stdin.read()",
        ])
        .arg(board.join(task.id.as_str()))
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    let mut held = [0; 4];
    std::io::Read::read_exact(other.stdout.as_mut().unwrap(), &mut held).unwrap();
    let refusal = refused(world.resume(&id).await);
    drop(other.stdin.take());
    other.wait().unwrap();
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

    let started = world
        .continued("sess-fixture", None)
        .await
        .expect("the start was refused");
    assert_ne!(started.thread_id, first);
    let decision = world.decides_a_write(&started.thread_id).await;
    assert!(denied_by_the_reviewer(&decision), "{decision:?}");
    // The prompt still goes, once the session is known to be held.
    world.reads_the_prompt().await;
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
