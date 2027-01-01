//! A Thread forked into a worktree of its own, on the person's press (#915).
//!
//! Drives what `thread_fork` runs up to registration, `fork_request` and `start_thread_agent`,
//! through the real Codex adapter over real pipes, in a real Git repository. The peer is a small
//! Python app-server that logs every request with the directory it was started in. It stands in
//! for Codex, so what a real Codex's copy remembers is not shown here; that a real one takes the
//! request is `a_real_thread_resumes_where_it_ran_and_forks_anywhere_else` in `agent-runtime`.
//! Registration needs an `AppHandle` and is not driven.

mod throwaway_home;

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tervin_app::commands::{
    fork_request, launched_thread, resolve_launch, start_thread_agent, CommandError, StartedThread,
    ThreadStartRequest,
};
use tervin_app::state::{AppState, ThreadRuntime};
use tervin_core::ThreadId;

/// `AppState::new` reads `HOME`, one value per process: tests take turns.
static HOME: Mutex<()> = Mutex::new(());

const PYTHON: &str = "/usr/bin/python3";

/// For interpreter startup on a loaded machine, not a product timeout.
const LAUNCH: Duration = Duration::from_secs(30);

const PARENT: &str = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const FORKED: &str = "22222222-2222-4222-8222-222222222222";

/// `mute` is a codex that is no app-server; `same` answers a fork with the original, spelled
/// another way; `wider` says it put the copy in a wider sandbox. A turn starts and never ends.
const PEER: &str = r#"
import json, os, sys
def scenario():
    try:
        return open('HOME_DIR/scenario').read()
    except OSError:
        return ''
def log(entry):
    with open('HOME_DIR/peer.log', 'a') as out:
        out.write(json.dumps(entry) + '\n')
if scenario() == 'mute':
    log({'method': 'exited', 'argv': sys.argv[1:]})
    sys.exit(2)
for line in sys.stdin:
    request = json.loads(line)
    method, params = request.get('method'), request.get('params')
    log({'method': method, 'params': params, 'cwd': os.getcwd()})
    if 'id' not in request:
        continue
    if method == 'thread/start':
        open('HOME_DIR/ran-in', 'w').write(os.getcwd())
        result = {'thread': {'id': 'PARENT'}}
    elif method == 'thread/read':
        result = {'thread': {'id': 'PARENT', 'cwd': open('HOME_DIR/ran-in').read()}}
    elif method == 'thread/fork':
        sandbox = {'type': 'workspaceWrite' if scenario() == 'wider' else 'readOnly'}
        result = {'thread': {'id': 'PARENT'.upper() if scenario() == 'same' else 'FORKED'}, 'sandbox': sandbox}
    elif method == 'turn/start':
        result = {'turn': {'id': 'turn_1', 'status': 'inProgress', 'items': []}}
    else:
        result = {}
    print(json.dumps({'jsonrpc': '2.0', 'id': request['id'], 'result': result}), flush=True)
"#;

/// A `claude` that answers the handshake and keeps what it was started with.
const CLAUDE: &str = r#"#!/usr/bin/python3
import json, os, socket, sys
if '--version' in sys.argv:
    print('2.1.358 (Claude Code)'); sys.exit(0)
with open('HOME_DIR/peer.log', 'a') as out:
    out.write(json.dumps({'method': 'started', 'argv': sys.argv[1:], 'cwd': os.getcwd()}) + '\n')
# What Claude Code's own SessionStart hook would say, straight to Tervin's socket.
with open(sys.argv[sys.argv.index('--settings') + 1]) as settings:
    hooks = json.load(settings)['hooks']
with socket.socket(socket.AF_UNIX) as tervin:
    tervin.connect(hooks['SessionStart'][0]['hooks'][0]['args'][1])
    tervin.sendall(b'{"hook_event_name": "SessionStart"}\n')
    tervin.recv(1)
for line in sys.stdin:
    m = json.loads(line)
    if m['type'] == 'control_request':
        print(json.dumps({'type': 'control_response', 'response': {'subtype': 'success', 'request_id': m['request_id']}}), flush=True)
"#;

struct World {
    _turn: std::sync::MutexGuard<'static, ()>,
    home: throwaway_home::ThrowawayHome,
    project: PathBuf,
    state: Arc<AppState>,
}

fn git(dir: &Path, args: &[&str]) -> String {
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
    String::from_utf8(out.stdout).unwrap().trim().to_string()
}

impl World {
    fn start() -> Option<Self> {
        if !Path::new(PYTHON).is_file() {
            eprintln!("skipped: the Codex peer needs {PYTHON}");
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
        let script = home.path().join("peer.py");
        let peer = PEER
            .replace("HOME_DIR", &home.path().display().to_string())
            .replace("PARENT", PARENT)
            .replace("FORKED", FORKED);
        std::fs::write(&script, peer).unwrap();
        // Claude Code is asked under its own name and not through an interpreter's arguments.
        let claude = home.path().join("claude");
        std::fs::write(
            &claude,
            CLAUDE.replace("HOME_DIR", &home.path().display().to_string()),
        )
        .unwrap();
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&claude, std::fs::Permissions::from_mode(0o755)).unwrap();
        let dir = tervin_core::paths::config_dir();
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join("agents.toml"),
            format!(
                "default_profile = \"cx\"\n\n[[profile]]\nid = \"cx\"\nname = \"Codex\"\n\
                 runtime_id = \"codex\"\nbinary = \"{PYTHON}\"\nargs = [\"{}\"]\n\n\
                 [[profile]]\nid = \"cc\"\nname = \"Claude\"\nruntime_id = \"claude-code\"\n\
                 binary = \"{}\"\n",
                script.display(),
                claude.display()
            ),
        )
        .unwrap();
        let state = AppState::new().expect("could not build application state");
        Some(Self {
            _turn: turn,
            home,
            project,
            state,
        })
    }

    /// A Thread launched as the composer launches one, in `mode`, and registered with its agent
    /// still running between turns.
    async fn parent(&self, mode: &str) -> (ThreadId, PathBuf) {
        self.parent_on("cx", mode).await
    }

    async fn parent_on(&self, profile: &str, mode: &str) -> (ThreadId, PathBuf) {
        let resolved = resolve_launch(&self.state, Some(profile), None, None).unwrap();
        let mut request = ThreadStartRequest {
            profile_id: Some(profile.into()),
            cwd: Some(self.project.display().to_string()),
            prompt: String::new(),
            attachments: Vec::new(),
            model: None,
            effort: None,
            permission_mode: Some(mode.into()),
            task_title: None,
            resume_id: None,
            share_worktree: false,
            trigger_match: None,
            read_only: false,
            fork_of: None,
            by_hand: false,
        };
        let started = tokio::time::timeout(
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
        assert!(started.parent.is_none(), "an ordinary Thread has no parent");
        let id = started.thread_id.clone();
        let worktree = started.placement.worktree().expect("isolated").clone();
        let mut thread = launched_thread(
            resolved.runtime.identity(),
            id.clone(),
            started.placement.cwd().display().to_string(),
            "Tidy the README".into(),
            None,
        );
        thread.worktree = Some(worktree.path.display().to_string());
        thread.git_branch = Some(worktree.branch.clone());
        thread.resume_id = Some(PARENT.into());
        thread.launch = Some(started.launch.clone());
        self.state.store.upsert_thread(&thread).unwrap();
        self.state.threads.write().insert(
            id.clone(),
            ThreadRuntime {
                session: Arc::from(started.launched.session),
                profile_id: profile.into(),
                runtime_id: resolved.profile.runtime_id.clone(),
                identity: thread.agent.clone(),
                placement: started.placement,
                task_hold: None,
            },
        );
        // As registration takes both back.
        self.state.starting.write().remove(&id);
        self.state.placing.write().remove(&id);
        std::fs::remove_file(self.home.path().join("peer.log")).unwrap();
        (id, worktree.path)
    }

    async fn fork(&self, id: &ThreadId) -> Result<StartedThread, CommandError> {
        let (resolved, mut request) = fork_request(&self.state, id).await?;
        assert_eq!(
            request.task_title.as_deref(),
            Some("Fork of Tidy the README")
        );
        tokio::time::timeout(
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
        .expect("the fork timed out")
    }

    async fn refused(&self, id: &ThreadId) -> CommandError {
        let before = git(&self.project, &["worktree", "list"]);
        let branches = git(&self.project, &["branch", "--list"]);
        let refusal = match self.fork(id).await {
            Ok(_) => panic!("forked when it should not have been"),
            Err(e) => e,
        };
        // Nothing of the fork is left behind either.
        assert!(self.state.starting.read().is_empty());
        assert!(self.state.placing.read().is_empty());
        assert_eq!(git(&self.project, &["worktree", "list"]), before);
        assert_eq!(git(&self.project, &["branch", "--list"]), branches);
        refusal
    }

    fn asked(&self) -> Vec<serde_json::Value> {
        std::fs::read_to_string(self.home.path().join("peer.log"))
            .unwrap_or_default()
            .lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect()
    }

    /// A new agent's handshake: the parent's was before its log was cleared, and the parent may
    /// still be asked for its skills.
    fn agent_started(&self) -> bool {
        self.asked().iter().any(|a| a["method"] == "initialize")
    }

    fn row(&self, id: &ThreadId) -> serde_json::Value {
        serde_json::to_value(self.state.store.get_thread(id).unwrap().unwrap()).unwrap()
    }

    fn edit(&self, id: &ThreadId, change: impl FnOnce(&mut tervin_core::thread::Thread)) {
        let mut thread = self.state.store.get_thread(id).unwrap().unwrap();
        change(&mut thread);
        self.state.store.upsert_thread(&thread).unwrap();
    }

    fn scenario(&self, name: &str) {
        std::fs::write(self.home.path().join("scenario"), name).unwrap();
    }
}

#[tokio::test]
async fn a_fork_copies_the_conversation_into_a_worktree_of_its_own_and_leaves_the_parent_as_it_was()
{
    let Some(world) = World::start() else { return };
    let (parent, theirs) = world.parent("read-only").await;
    // Work of the parent's: one file committed on its own branch, one not committed.
    std::fs::write(theirs.join("done.txt"), "committed\n").unwrap();
    git(&theirs, &["add", "."]);
    git(&theirs, &["commit", "-q", "-m", "theirs"]);
    std::fs::write(theirs.join("README"), "half an edit\n").unwrap();
    std::fs::write(theirs.join("new.txt"), "untracked\n").unwrap();
    let (row, head) = (world.row(&parent), git(&theirs, &["rev-parse", "HEAD"]));
    let status = git(&theirs, &["status", "--porcelain", "--branch"]);

    let fork = world.fork(&parent).await.expect("the fork was refused");
    let ours = fork.placement.worktree().expect("isolated").clone();

    // The parent's commit is in it and the parent's uncommitted work is not.
    assert_ne!(ours.path, theirs);
    assert_eq!(git(&ours.path, &["rev-parse", "HEAD"]), head);
    assert_eq!(
        std::fs::read_to_string(ours.path.join("README")).unwrap(),
        "hello\n"
    );
    assert!(!ours.path.join("new.txt").exists());

    // Copied, never resumed, and nothing was put to it.
    let asked = world.asked();
    let methods: Vec<&str> = asked.iter().filter_map(|a| a["method"].as_str()).collect();
    assert!(methods.contains(&"thread/fork"), "{methods:?}");
    for never in ["thread/resume", "thread/start", "turn/start", "turn/steer"] {
        assert!(!methods.contains(&never), "{never} was sent: {methods:?}");
    }
    let sent = asked.iter().find(|a| a["method"] == "thread/fork").unwrap();
    assert_eq!(sent["params"]["threadId"], PARENT);
    assert_eq!(sent["params"]["cwd"], ours.cwd.display().to_string());
    assert_eq!(
        fork.launched
            .session
            .session_metadata()
            .resume_id
            .as_deref(),
        Some(FORKED)
    );
    assert!(!fork.launched.session.turn_active());

    // The parent's settings, and no wider.
    assert_eq!(sent["params"]["sandbox"], "read-only");
    assert_eq!(sent["params"]["approvalPolicy"], "on-request");
    let theirs_ran = world.state.store.get_thread(&parent).unwrap().unwrap();
    let ran = theirs_ran.launch.unwrap();
    assert_eq!(fork.launch.permission_mode, ran.permission_mode);
    assert_eq!(fork.launch.identity, ran.identity);
    assert_eq!(fork.launch.project, ran.project);
    // The repository whose rules are read is the parent's, not the parent's worktree.
    assert_eq!(fork.launch.repo, ran.repo);
    assert_eq!(ours.repo.display().to_string(), ran.repo.unwrap());

    assert_eq!(fork.parent.as_ref(), Some(&parent));
    // A copy goes on with nobody's session, so it is not also recorded as a continued one.
    assert_eq!(fork.continued_from, None);

    // Nothing of the parent's moved.
    assert_eq!(world.row(&parent), row);
    assert_eq!(git(&theirs, &["rev-parse", "HEAD"]), head);
    assert_eq!(git(&theirs, &["status", "--porcelain", "--branch"]), status);
    assert_eq!(
        std::fs::read_to_string(theirs.join("README")).unwrap(),
        "half an edit\n"
    );
    let threads = world.state.threads.read();
    let session = &threads.get(&parent).unwrap().session;
    assert!(session.is_running());
    assert_eq!(
        session.session_metadata().resume_id.as_deref(),
        Some(PARENT)
    );
}

#[tokio::test]
async fn a_thread_in_a_turn_is_not_forked() {
    let Some(world) = World::start() else { return };
    let (parent, _) = world.parent("workspace-write").await;
    let session = world
        .state
        .threads
        .read()
        .get(&parent)
        .unwrap()
        .session
        .clone();
    session
        .send_input("go on".into(), Vec::new())
        .await
        .unwrap();
    assert!(session.turn_active(), "the peer's turn does not end");
    let refusal = world.refused(&parent).await;
    assert_eq!(refusal.code, "fork_busy", "{}", refusal.message);
}

#[tokio::test]
async fn a_codex_that_cannot_fork_is_refused_rather_than_going_on_with_the_original() {
    let Some(world) = World::start() else { return };
    let (parent, theirs) = world.parent("workspace-write").await;
    // Ahead of the project, which is where git would keep the fork's branch as unmerged.
    std::fs::write(theirs.join("done.txt"), "committed\n").unwrap();
    git(&theirs, &["add", "."]);
    git(&theirs, &["commit", "-q", "-m", "theirs"]);

    world.scenario("mute");
    let refusal = world.refused(&parent).await;
    assert!(
        refusal.message.contains("codex exec"),
        "{}",
        refusal.message
    );
    assert!(
        refusal.message.contains("The original is unchanged"),
        "{}",
        refusal.message
    );
    let asked = world.asked();
    assert!(
        asked
            .iter()
            .all(|a| !a["argv"].to_string().contains("exec")),
        "codex exec was run: {asked:?}"
    );

    // One session under either spelling, so the next prompt would go into the original.
    world.scenario("same");
    let refusal = world.refused(&parent).await;
    assert!(
        refusal.message.contains("original thread"),
        "{}",
        refusal.message
    );
}

#[tokio::test]
async fn a_copy_put_in_a_wider_sandbox_than_its_parents_is_stopped() {
    let Some(world) = World::start() else { return };
    let (parent, _) = world.parent("read-only").await;
    world.scenario("wider");
    let refusal = world.refused(&parent).await;
    assert!(
        refusal.message.contains("workspaceWrite"),
        "{}",
        refusal.message
    );
}

/// A turn sent from another window while the worktree is being cut.
#[tokio::test]
async fn a_turn_that_starts_while_the_fork_is_placed_stops_the_fork() {
    let Some(world) = World::start() else { return };
    let (parent, _) = world.parent("workspace-write").await;
    let (resolved, mut request) = fork_request(&world.state, &parent).await.unwrap();
    let session = world
        .state
        .threads
        .read()
        .get(&parent)
        .unwrap()
        .session
        .clone();
    session
        .send_input("go on".into(), Vec::new())
        .await
        .unwrap();
    let before = git(&world.project, &["worktree", "list"]);
    let started = start_thread_agent(
        &world.state,
        &resolved.profile,
        resolved.runtime.as_ref(),
        &mut request,
        None,
    )
    .await;
    assert_eq!(started.err().expect("it was forked").code, "fork_busy");
    assert!(!world.agent_started());
    assert_eq!(git(&world.project, &["worktree", "list"]), before);
}

/// The parent is held to a rule in its own worktree that nobody committed (#626), and a checkout
/// cut from its last commit has no such file.
#[tokio::test]
async fn a_fork_that_would_lose_a_rule_its_parent_is_held_to_is_refused() {
    let Some(world) = World::start() else { return };
    let (parent, theirs) = world.parent("workspace-write").await;
    std::fs::create_dir_all(theirs.join(".tervin")).unwrap();
    std::fs::write(
        theirs.join(".tervin/policy.yaml"),
        "rules:\n  - name: Keep dist\n    match: prefix\n    prefix: rm -rf dist\n    effect: deny\n",
    )
    .unwrap();
    let refusal = world.refused(&parent).await;
    assert_eq!(refusal.code, "fork_rules", "{}", refusal.message);
    assert!(!world.agent_started());

    git(&theirs, &["add", "."]);
    git(&theirs, &["commit", "-q", "-m", "rules"]);
    let fork = world.fork(&parent).await.expect("committed, it is kept");
    assert!(fork.placement.cwd().join(".tervin/policy.yaml").is_file());
}

/// The last commit holds a link where the parent runs in a directory of its own, so the new
/// checkout's copy of it leads back to the parent's.
#[tokio::test]
async fn a_fork_is_never_started_through_a_link_back_into_its_parents_directory() {
    let Some(world) = World::start() else { return };
    let (parent, _) = world.parent("workspace-write").await;
    let app = world.project.join("app");
    std::os::unix::fs::symlink(&app, &app).unwrap();
    git(&world.project, &["add", "."]);
    git(&world.project, &["commit", "-q", "-m", "a link"]);
    std::fs::remove_file(&app).unwrap();
    std::fs::create_dir(&app).unwrap();
    world.edit(&parent, |t| {
        t.cwd = app.display().to_string();
        t.worktree = None;
        t.launch.as_mut().unwrap().repo = None;
    });
    let refusal = world.refused(&parent).await;
    assert_eq!(refusal.code, "fork_no_worktree", "{}", refusal.message);
    assert!(!world.agent_started());
}

#[tokio::test]
async fn what_a_thread_was_held_to_or_ran_as_is_never_lost_by_forking_it() {
    let Some(world) = World::start() else { return };
    let (parent, _) = world.parent("read-only").await;
    let kept = world.state.store.get_thread(&parent).unwrap().unwrap();
    let edited = |change: &dyn Fn(&mut tervin_core::thread::Thread)| {
        world.state.store.upsert_thread(&kept).unwrap();
        world.edit(&parent, change);
    };

    edited(&|t| t.launch.as_mut().unwrap().task_id = Some(tervin_core::TaskId::new()));
    assert_eq!(world.refused(&parent).await.code, "fork_task");
    edited(&|t| t.launch = None);
    assert_eq!(world.refused(&parent).await.code, "fork_unrecorded");
    edited(&|t| t.resume_id = None);
    assert_eq!(world.refused(&parent).await.code, "fork_no_session");
    edited(&|t| t.launch.as_mut().unwrap().profile_id = "gone".into());
    assert_eq!(world.refused(&parent).await.code, "fork_profile_gone");
    edited(&|t| t.launch.as_mut().unwrap().identity = "another account".into());
    assert_eq!(world.refused(&parent).await.code, "fork_profile_changed");
    edited(&|t| t.launch.as_mut().unwrap().can_fork = false);
    assert_eq!(world.refused(&parent).await.code, "fork_unsupported");
    edited(&|t| t.cwd = "/nowhere".into());
    assert_eq!(world.refused(&parent).await.code, "fork_placement");
    assert!(!world.agent_started());

    // Another Thread of the session ran under the profile as it is now: the parent did not.
    edited(&|t| t.launch.as_mut().unwrap().identity = "another account".into());
    let mut since = kept.clone();
    since.id = ThreadId::new();
    world.state.store.upsert_thread(&since).unwrap();
    assert_eq!(world.refused(&parent).await.code, "fork_profile_changed");

    // Its session ran in a wider mode as another Thread: which one it is held to is not guessed.
    world.state.store.upsert_thread(&kept).unwrap();
    let mut wider = kept.clone();
    wider.id = ThreadId::new();
    wider.launch.as_mut().unwrap().permission_mode = Some("workspace-write".into());
    world.state.store.upsert_thread(&wider).unwrap();
    assert_eq!(world.refused(&parent).await.code, "resume_ambiguous");
}

#[tokio::test]
async fn a_thread_outside_git_is_not_forked_into_the_directory_it_shares() {
    let Some(world) = World::start() else { return };
    let (parent, _) = world.parent("workspace-write").await;
    let plain = world.home.path().join("plain");
    std::fs::create_dir_all(&plain).unwrap();
    world.edit(&parent, |t| {
        t.cwd = plain.display().to_string();
        t.worktree = None;
        t.launch.as_mut().unwrap().repo = None;
    });
    let refusal = world.refused(&parent).await;
    assert_eq!(refusal.code, "fork_no_worktree", "{}", refusal.message);
    assert!(!world.agent_started());
}

/// #1017. That the copy is one, and is stopped where it is not, is `agent-runtime`'s
/// `tests/claude_fork.rs`; this is that the app reaches it, and refuses in a turn, which Claude
/// Code's `turn_active` never says.
#[tokio::test]
async fn a_claude_code_thread_forks_by_its_own_flag_and_not_in_a_turn() {
    let Some(world) = World::start() else { return };
    let (parent, theirs) = world.parent_on("cc", "default").await;
    let kept = world.home.path().join(".claude/projects/p");
    std::fs::create_dir_all(&kept).unwrap();
    let transcript = kept.join(format!("{PARENT}.jsonl"));
    std::fs::write(&transcript, "{}\n").unwrap();

    let fork = world.fork(&parent).await.expect("the fork was refused");
    let ours = fork.placement.worktree().expect("isolated").clone();
    assert_ne!(ours.path, theirs);
    let asked = world.asked();
    let argv = asked.last().unwrap()["argv"].to_string();
    assert!(
        argv.contains(&format!(r#""--resume","{PARENT}""#)),
        "{argv}"
    );
    assert!(argv.contains("--fork-session"), "{argv}");
    assert_eq!(asked.last().unwrap()["cwd"], ours.cwd.display().to_string());
    assert_eq!(fork.parent.as_ref(), Some(&parent));
    assert_eq!(std::fs::read_to_string(&transcript).unwrap(), "{}\n");

    let session = world.state.threads.read()[&parent].session.clone();
    session
        .send_input("go on".into(), Vec::new())
        .await
        .unwrap();
    assert!(!session.turn_active() && session.mid_turn());
    let refusal = world
        .fork(&parent)
        .await
        .err()
        .expect("half a turn was copied");
    assert_eq!(refusal.code, "fork_busy", "{}", refusal.message);
    let refusal = tervin_app::commands::compact_session(&*session, &parent).await;
    assert_eq!(refusal.unwrap_err().code, "compact_busy");
}
