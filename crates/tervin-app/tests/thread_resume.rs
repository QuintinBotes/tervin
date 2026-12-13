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
    CommandError, ResumedThread, ThreadPlacement, ThreadStartRequest,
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
import json, sys
for line in sys.stdin:
    request = json.loads(line)
    method = request.get('method')
    if method == 'initialize':
        result = {'protocolVersion': 1, 'agentCapabilities': {'loadSession': True}, 'authMethods': []}
    elif method == 'session/new':
        result = {'sessionId': 'sess-fixture'}
    elif method == 'session/load':
        with open('loaded.json', 'w') as record:
            json.dump(request['params'], record)
        result = {}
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
        .args(["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false"])
        .args(args)
        .current_dir(dir)
        .output()
        .unwrap();
    assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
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
        std::fs::write(&config, AGENTS.replace("SCRIPT", &script.display().to_string())).unwrap();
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
        let first = started.launched.events.recv().await.expect("thread.started");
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
    let Some(mut world) = World::start() else { return };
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
    assert!(refusal.message.contains("no session id"), "{}", refusal.message);
}

#[tokio::test]
async fn a_thread_whose_profile_is_gone_is_not_resumed_under_the_default() {
    let Some(world) = World::start() else { return };
    let (id, _) = world.launched().await;
    world.edit(&id, |t| t.launch.as_mut().unwrap().profile_id = "gone".into());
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
        &["worktree", "remove", "--force", &worktree.path.display().to_string()],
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
        &world.state.project_root().canonicalize().unwrap().display().to_string(),
        &draft,
    )
    .unwrap();
    world.edit(&id, |t| t.launch.as_mut().unwrap().task_id = Some(card.task.id.clone()));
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
        },
    );
    let refusal = refused(world.resume(&id).await);
    assert_eq!(refusal.code, "resume_running");
    let session = world.state.threads.write().remove(&id).unwrap().session;
    session.shutdown().await.unwrap();
}

#[test]
fn a_session_id_that_is_not_a_short_token_is_not_kept() {
    let store = block_engine::Store::open_in_memory().unwrap();
    let thread = launched_thread(
        tervin_core::AgentIdentity::new("fixture", "Fixture", tervin_core::Tier::Structured),
        ThreadId::new(),
        "/p".into(),
        "t".into(),
        None,
    );
    store.upsert_thread(&thread).unwrap();
    let long = "a".repeat(129);
    for bad in ["--dangerously-skip-permissions", "a b", "a\u{1b}]0;x", long.as_str(), ""] {
        let event = tervin_core::TervinEvent::new(
            thread.agent.clone(),
            "started",
            tervin_core::EventPayload::ThreadStarted {
                tier: tervin_core::Tier::Structured,
                task_title: None,
                resume_id: Some(bad.to_string()),
            },
        );
        assert!(!keep_session_id(&store, &thread.id, &event).unwrap(), "{bad:?} was kept");
    }
    assert_eq!(store.get_thread(&thread.id).unwrap().unwrap().resume_id, None);
}

#[tokio::test]
async fn a_task_thread_is_resumed_held_to_its_tasks_token_limit() {
    let Some(mut world) = World::start() else { return };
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
        .claim_task_launch(&task, &[], None, &id)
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
    world.edit(&id, |t| t.launch.as_mut().unwrap().task_id = Some(task.id.clone()));
    world.restart();
    assert_eq!(world.state.at_token_limit(&id), None, "held before the resume");

    let resumed = world.resume(&id).await.expect("the resume was refused");
    let reached = world.state.at_token_limit(&id).expect("not held to its Task's limit");
    assert_eq!((reached.used, reached.limit), (10, 5));
    resumed.launched.session.shutdown().await.unwrap();
}
