//! An agent that moves to a host with its conversation and its uncommitted work (spec 063, #1035).
//!
//! Against a real `sshd` on loopback, git and tmux, with the product's own `AppState`, worktree and
//! Claude Code adapter. **`claude` is a stand-in** on both sides: a Python script that keeps its
//! conversation in a real file where Claude Code keeps one, and answers what Tervin asks of it. So
//! what a real Claude Code makes of a conversation that was moved is not shown here
//! (`specs/063-move-agent/seen.md` has what was seen of that).
//!
//! The host is this machine, whose sign-in shell has the person's own `HOME`. `CLAUDE_CONFIG_DIR` is
//! set there, so nothing is written to their `~/.claude`.

mod throwaway_home;

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use session_manager::sshd_fixture::{SshdFixture, ALIAS};
use tervin_app::commands::{
    launched_thread, resolve_launch, resume_thread_agent, start_thread_agent, CommandError,
    ThreadStartRequest,
};
use tervin_app::remote::moving::{self, At, Counts, Record, Sheet, Step, Went};
use tervin_app::remote::{self, Ssh};
use tervin_app::state::{AppState, ThreadRuntime};
use tervin_app::work::{delete_task, move_task, TaskDraft};
use tervin_core::{TaskId, ThreadId};
use tervin_work::status::TaskStatus;
use tervin_work::RemoteRun;

/// `AppState::new` reads `HOME`, one value per process: tests take turns.
static HOME: Mutex<()> = Mutex::new(());

/// For interpreter startup on a loaded machine, not a product timeout.
const LAUNCH: Duration = Duration::from_secs(60);

const CONVERSATION: &str = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

/// `claude` on both sides. Under Tervin's own pipe it writes its process id; in a pane it writes down
/// how it was started and whether that process still ran.
const CLAUDE: &str = r#"#!/usr/bin/python3
import glob, json, os, re, sys
args = sys.argv[1:]
if '--version' in args:
    print('VERSION (Claude Code)'); sys.exit(0)
if args[:2] in (['auth', 'status'], ['plugin', 'list']):
    sys.exit(0)
config = os.environ.get('CLAUDE_CONFIG_DIR') or os.path.expanduser('~/.claude')
def option(name):
    for at, arg in enumerate(args):
        if arg == name: return args[at + 1]
        if arg.startswith(name + '='): return arg[len(name) + 1:]
given = option('--resume')
if given and given.startswith('/'):
    file = given
elif given:
    file = glob.glob(config + '/projects/*/' + given + '.jsonl')[0]
else:
    folder = config + '/projects/' + re.sub('[^a-zA-Z0-9]', '-', os.getcwd())
    os.makedirs(folder + '/CONVERSATION/tool-results', exist_ok=True)
    open(folder + '/CONVERSATION/tool-results/one.txt', 'w').write('a long answer\n')
    file = folder + '/CONVERSATION.jsonl'
    open(file, 'w').write(json.dumps({'type': 'user', 'message': 'remember the word heron'}) + '\n')
before = open(file).read()
def add(entry):
    with open(file, 'a') as out:
        out.write(json.dumps(entry) + '\n')
if '--input-format' in args:
    open('HERE/pid', 'w').write(str(os.getpid()))
    for line in sys.stdin:
        m = json.loads(line)
        if m['type'] == 'control_request':
            print(json.dumps({'type': 'control_response', 'response': {'subtype': 'success', 'request_id': m['request_id']}}), flush=True)
    add({'type': 'mode', 'mode': 'normal'})
    sys.exit(0)
def runs(pid):
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False
with open('HERE/there.log', 'a') as out:
    out.write(json.dumps({'pid': os.getpid(), 'argv': args, 'cwd': os.getcwd(), 'config': config, 'before': before,
        'here_runs': runs(int(open('HERE/pid').read()))}) + '\n')
add({'type': 'user', 'message': args[-1]})
print('the word is ' + before.split('remember the word ')[1].split('"')[0], flush=True)
for line in sys.stdin:
    pass
"#;

/// A program put before the host's own of that name, with `REAL` for where that is.
struct Wrapped(&'static str, &'static str);

struct World {
    rt: tokio::runtime::Runtime,
    state: Arc<AppState>,
    task: TaskId,
    thread: ThreadId,
    /// The agent's worktree here, and the repository there.
    here: PathBuf,
    repo: PathBuf,
    /// Claude Code's folder there, and where the host's `PATH` starts.
    config: PathBuf,
    bin: PathBuf,
    tmux: PathBuf,
    tmux_dir: PathBuf,
    sshd: SshdFixture,
    home: throwaway_home::ThrowawayHome,
    _turn: std::sync::MutexGuard<'static, ()>,
}

fn git(dir: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .args(["-c", "user.name=t", "-c", "user.email=t@t"])
        .args(["-c", "commit.gpgsign=false"])
        .args(args)
        .current_dir(dir)
        .output()
        .unwrap();
    let said = String::from_utf8_lossy(&out.stderr);
    assert!(out.status.success(), "git {args:?}: {said}");
    String::from_utf8(out.stdout).unwrap().trim().to_string()
}

fn program(at: &Path, text: &str) {
    use std::os::unix::fs::PermissionsExt;
    std::fs::write(at, text).unwrap();
    std::fs::set_permissions(at, std::fs::Permissions::from_mode(0o755)).unwrap();
}

fn until(what: &str, mut so: impl FnMut() -> bool) {
    let deadline = Instant::now() + LAUNCH;
    while !so() {
        assert!(Instant::now() < deadline, "never: {what}");
        std::thread::sleep(Duration::from_millis(100));
    }
}

impl World {
    /// A Task In progress, its agent at rest in a worktree with one commit, one changed, one new,
    /// one removed and one ignored file; and a host whose clone has none of it.
    fn start() -> Option<Self> {
        let located = |name: &str| {
            let found = tervin_core::binaries::locate(name);
            found.path().map(Path::to_path_buf)
        };
        let (Some(tmux), true) = (located("tmux"), Path::new("/usr/bin/python3").is_file()) else {
            eprintln!("skipped: this needs tmux and /usr/bin/python3");
            return None;
        };
        let turn = HOME.lock().unwrap_or_else(|p| p.into_inner());
        let home = throwaway_home::ThrowawayHome::new();
        let at = home.path().canonicalize().unwrap();
        std::env::set_var("HOME", &at);
        std::env::remove_var("CLAUDE_CONFIG_DIR");
        let [bin, tmux_dir, config] = ["bin", "tm", "there-config"].map(|name| at.join(name));
        for new in [&bin, &tmux_dir, &config] {
            std::fs::create_dir(new).unwrap();
        }
        let extra = format!(
            "SetEnv PATH={}:{}:/usr/bin:/bin:/usr/sbin:/sbin TMUX_TMPDIR={} CLAUDE_CONFIG_DIR={} HOME={}\n",
            bin.display(),
            tmux.parent().unwrap().display(),
            tmux_dir.display(),
            config.display(),
            at.display()
        );
        let sshd = match SshdFixture::start_with(&extra) {
            Ok(sshd) => sshd,
            Err(why) => {
                eprintln!("skipped: {why}");
                return None;
            }
        };
        let claude = CLAUDE
            .replace("HERE", &at.display().to_string())
            .replace("CONVERSATION", CONVERSATION);
        program(&at.join("claude"), &claude.replace("VERSION", "2.1.358"));
        program(&bin.join("claude"), &claude.replace("VERSION", "2.1.358"));

        let project = at.join("project");
        std::fs::create_dir(&project).unwrap();
        git(&project, &["init", "-q", "-b", "main"]);
        std::fs::write(project.join("README"), "hello\n").unwrap();
        std::fs::write(project.join("old.txt"), "old\n").unwrap();
        std::fs::write(project.join(".gitignore"), "secrets.txt\n").unwrap();
        git(&project, &["add", "."]);
        git(&project, &["commit", "-q", "-m", "first"]);
        git(&at, &["clone", "-q", "project", "repo"]);
        let dir = tervin_core::paths::config_dir();
        std::fs::create_dir_all(&dir).unwrap();
        let binary = at.join("claude");
        std::fs::write(
            dir.join("agents.toml"),
            format!(
                "default_profile = \"cc\"\n\n[[profile]]\nid = \"cc\"\nname = \"Claude\"\n\
                 runtime_id = \"claude-code\"\nbinary = \"{}\"\n",
                binary.display()
            ),
        )
        .unwrap();
        let state = AppState::new().expect("could not build application state");
        let rt = tokio::runtime::Runtime::new().unwrap();
        let (task, thread, here) = rt.block_on(launched(&state, &project));

        std::fs::write(here.join("done.txt"), "committed\n").unwrap();
        git(&here, &["add", "."]);
        git(&here, &["commit", "-q", "-m", "theirs"]);
        std::fs::write(here.join("README"), "half an edit\n").unwrap();
        std::fs::create_dir(here.join("sub")).unwrap();
        std::fs::write(here.join("sub/new file.txt"), "untracked\n").unwrap();
        std::fs::remove_file(here.join("old.txt")).unwrap();
        std::fs::write(here.join("secrets.txt"), "not sent\n").unwrap();
        Some(Self {
            rt,
            state,
            task,
            thread,
            here,
            repo: at.join("repo"),
            config,
            bin,
            tmux,
            tmux_dir,
            sshd,
            home,
            _turn: turn,
        })
    }

    fn wrap(&self, Wrapped(name, text): Wrapped) {
        let real = match name {
            "tmux" => self.tmux.clone(),
            _ => ["/usr/bin", "/bin"]
                .iter()
                .map(|dir| Path::new(dir).join(name))
                .find(|at| at.is_file())
                .unwrap(),
        };
        let text = text
            .replace("REAL", &real.display().to_string())
            .replace("HERE", &self.at().display().to_string());
        program(&self.bin.join(name), &format!("#!/bin/sh\n{text}\n"));
    }

    fn unwrap(&self, name: &str) {
        std::fs::remove_file(self.bin.join(name)).unwrap();
    }

    fn at(&self) -> PathBuf {
        self.home.path().canonicalize().unwrap()
    }

    fn ssh(&self) -> Ssh {
        Ssh {
            config: Some(self.sshd.client_config()),
            ..Ssh::default()
        }
    }

    fn check(&self) -> Sheet {
        let repo = self.repo.display().to_string();
        moving::check(&self.state, &self.task, ALIAS, &repo, &self.ssh()).expect("a sheet")
    }

    fn go(&self, sheet: &Sheet, ssh: &Ssh) -> (Result<Went, CommandError>, Vec<Step>) {
        let steps = Mutex::new(Vec::new());
        let tell = |step| steps.lock().unwrap().push(step);
        let went = moving::go(&self.state, self.rt.handle(), sheet, ssh, &tell);
        (went, steps.into_inner().unwrap())
    }

    /// Long enough for this host to answer what it does answer, and not minutes for what it does not.
    fn impatient(&self) -> Ssh {
        Ssh {
            wait: Some(Duration::from_secs(20)),
            ..self.ssh()
        }
    }

    fn resume(&self) -> Result<(), CommandError> {
        self.rt.block_on(async {
            let resumed =
                tokio::time::timeout(LAUNCH, resume_thread_agent(&self.state, &self.thread));
            let resumed = resumed.await.expect("the resume timed out")?;
            resumed.launched.session.shutdown().await.unwrap();
            // As the end of a Thread gives back what its registration held.
            self.state.starting.write().remove(&self.thread);
            self.state.placing.write().remove(&self.thread);
            self.state.release_hold(&self.thread);
            Ok(())
        })
    }

    /// Each time the host's `claude` was started on a conversation.
    fn there(&self) -> Vec<serde_json::Value> {
        std::fs::read_to_string(self.at().join("there.log"))
            .unwrap_or_default()
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect()
    }

    fn sessions(&self) -> String {
        let out = Command::new(&self.tmux)
            .env("TMUX_TMPDIR", &self.tmux_dir)
            .env_remove("TMUX")
            .args(["list-sessions", "-F", "#{session_name}"])
            .output()
            .unwrap();
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    }

    fn record(&self) -> Option<Record> {
        let text = std::fs::read(record_file(&self.thread)).ok()?;
        Some(serde_json::from_slice(&text).unwrap())
    }

    /// Nothing of a move is left on the host, and nothing was started there.
    fn nothing_there(&self) {
        assert_eq!(git(&self.repo, &["worktree", "list"]).lines().count(), 1);
        assert_eq!(git(&self.repo, &["branch", "--list"]), "* main");
        let moves = std::fs::read_dir(self.repo.join(".git/tervin-moves"));
        assert_eq!(moves.map(|dir| dir.count()).unwrap_or(0), 0);
        let talks = std::fs::read_dir(self.config.join("projects"));
        assert_eq!(talks.map(|dir| dir.count()).unwrap_or(0), 0);
        assert_eq!((self.sessions(), self.there().len()), (String::new(), 0));
    }

    /// The Task is its Thread's again, here, with nothing written down of a move.
    fn at_home(&self) {
        let task = self.state.work.task(&self.task).unwrap().unwrap();
        assert_eq!(task.thread_id.as_ref(), Some(&self.thread));
        assert_eq!(task.worktree, Some(self.here.display().to_string()));
        assert!(self.state.work.remote_run(&self.task).unwrap().is_none());
        assert!(self.record().is_none(), "a record is left");
        assert_eq!(
            std::fs::read_to_string(self.here.join("README")).unwrap(),
            "half an edit\n"
        );
    }
}

impl Drop for World {
    fn drop(&mut self) {
        // What a wrapper waits for, so that none outlives its test by more than a moment.
        let _ = std::fs::write(self.at().join("go-on"), "");
        let _ = Command::new(&self.tmux)
            .env("TMUX_TMPDIR", &self.tmux_dir)
            .env_remove("TMUX")
            .arg("kill-server")
            .output();
    }
}

fn record_file(thread: &ThreadId) -> PathBuf {
    let moves = tervin_core::paths::data_dir().join("moves");
    moves.join(format!("{}.json", thread.as_str()))
}

fn a_request(project: &Path) -> ThreadStartRequest {
    ThreadStartRequest {
        profile_id: Some("cc".into()),
        cwd: Some(project.display().to_string()),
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
    }
}

/// A Thread launched as the composer launches one and given to a Task, as the board's launch does.
async fn launched(state: &Arc<AppState>, project: &Path) -> (TaskId, ThreadId, PathBuf) {
    let resolved = resolve_launch(state, Some("cc"), None, None).unwrap();
    let mut request = a_request(project);
    let runtime = resolved.runtime.as_ref();
    let starting = start_thread_agent(state, &resolved.profile, runtime, &mut request, None);
    let started = tokio::time::timeout(LAUNCH, starting).await;
    let started = started.expect("the launch timed out").expect("the launch");
    let id = started.thread_id.clone();
    let worktree = started.placement.worktree().expect("isolated").clone();
    let draft = TaskDraft {
        spec_id: None,
        title: "Move me".into(),
        body: "Work".into(),
        role_id: None,
        execution_mode: None,
        isolation: None,
    };
    let root = project.display().to_string();
    let filed = tervin_app::work::create_task(&state.work, &root, &draft).unwrap();
    let mut task = state.work.task(&filed.task.id).unwrap().unwrap();
    // One already In progress, which is what a launch leaves.
    task.id = TaskId::new();
    task.key = "TERV-900".into();
    task.status = TaskStatus::InProgress;
    task.thread_id = Some(id.clone());
    task.branch = Some(worktree.branch.clone());
    task.worktree = Some(worktree.path.display().to_string());
    (state.work)
        .create_task(&task, &tervin_work::MoveActor::Person)
        .unwrap();

    let mut thread = launched_thread(
        resolved.runtime.identity(),
        id.clone(),
        started.placement.cwd().display().to_string(),
        "Move me".into(),
        None,
    );
    thread.worktree = Some(worktree.path.display().to_string());
    thread.git_branch = Some(worktree.branch.clone());
    thread.resume_id = Some(CONVERSATION.into());
    let mut launch = started.launch.clone();
    launch.task_id = Some(task.id.clone());
    thread.launch = Some(launch);
    state.store.upsert_thread(&thread).unwrap();
    state.threads.write().insert(
        id.clone(),
        ThreadRuntime {
            session: Arc::from(started.launched.session),
            profile_id: "cc".into(),
            runtime_id: resolved.profile.runtime_id.clone(),
            identity: thread.agent.clone(),
            placement: started.placement,
            task_hold: None,
        },
    );
    state.starting.write().remove(&id);
    state.placing.write().remove(&id);
    (task.id, id, worktree.path)
}

fn a_record(world: &World, at: At) -> Record {
    Record {
        at,
        thread: world.thread.clone(),
        conversation: CONVERSATION.into(),
        worktree: world.here.clone(),
        branch: None,
        task: world.task.clone(),
        there: ThreadId::from_external("there"),
        branch_there: "work-moved".into(),
        run: RemoteRun {
            alias: ALIAS.into(),
            repo: "/r".into(),
            worktree: "/r/w".into(),
            session: "tervin-there".into(),
            host_key_fingerprint: None,
            last_seen_at: None,
        },
        folder: "/r/f".into(),
        talk: "/r/t".into(),
        head: "0".into(),
        sent: false,
        counts: Counts::default(),
        processes: Vec::new(),
        start: Vec::new(),
    }
}

/// End the agent here as its own Stop does, so that a resume is asked for one that is gone.
fn stopped(world: &World) {
    let runtime = world.state.threads.write().remove(&world.thread).unwrap();
    world.rt.block_on(runtime.session.shutdown()).unwrap();
}

#[test]
fn an_agent_that_is_leaving_or_moved_is_never_started_here() {
    let Some(world) = World::start() else { return };
    stopped(&world);
    let file = record_file(&world.thread);
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    let pid = std::fs::read_to_string(world.at().join("pid")).unwrap();
    let unreadable = b"{ not a record".to_vec();
    let mut written: Vec<Vec<u8>> = [At::Leaving, At::Starting, At::Moved]
        .map(|at| serde_json::to_vec(&a_record(&world, at)).unwrap())
        .into();
    written.push(unreadable);
    for text in &written {
        std::fs::write(&file, text).unwrap();
        let said = String::from_utf8_lossy(text);
        assert_eq!(world.resume().unwrap_err().code, "agent_moved", "{said}");
        // Neither is its worktree touched, by anything that asks what holds one.
        assert!(tervin_app::holds::holding(&world.thread).is_some());
        assert!(tervin_app::holds::threads()
            .unwrap()
            .contains(&world.thread));
        // And it is not moved a second time.
        let repo = world.repo.display().to_string();
        moving::check(&world.state, &world.task, ALIAS, &repo, &world.ssh()).unwrap_err();
    }
    let now = std::fs::read_to_string(world.at().join("pid")).unwrap();
    assert_eq!(now, pid, "an agent was started");

    // A profile whose own arguments resume that conversation is no way around it.
    let resolved = resolve_launch(&world.state, Some("cc"), None, None).unwrap();
    let mut profile = resolved.profile.clone();
    profile.args = vec!["--resume".into(), format!("/x/{CONVERSATION}.jsonl")];
    let mut request = a_request(&world.at().join("project"));
    let starting = start_thread_agent(
        &world.state,
        &profile,
        resolved.runtime.as_ref(),
        &mut request,
        None,
    );
    std::fs::write(&file, &written[2]).unwrap();
    let refused = world.rt.block_on(starting);
    assert_eq!(refused.err().unwrap().code, "agent_moved");

    // Nor is its Task moved, deleted or its agent stopped while nobody knows.
    std::fs::write(&file, &written[1]).unwrap();
    let project = world.at().join("project").display().to_string();
    let unknown = |code: String| assert_eq!(code, "move_unknown");
    let board = &world.state.work;
    let review = TaskStatus::InReview;
    unknown(
        move_task(board, &project, &world.task, review, None)
            .unwrap_err()
            .code,
    );
    let records = world.at().join("containers");
    let deleted = delete_task(board, &project, &world.task, &Default::default(), &records);
    unknown(deleted.unwrap_err().code);
    let host = tervin_app::work::VerdictHost {
        board: board.clone(),
        git: world.state.git.clone(),
        root: world.at().join("project"),
        threads: &world.state.threads,
        worktrees: &world.state.worktrees,
        serial: &world.state.verdicts,
        containers: &world.state.containers,
        orbit: world.at().join("orbit"),
    };
    let back = tervin_work::Verdict::SendBack;
    let verdict = tervin_app::work::decide_verdict(
        host,
        &world.task,
        None,
        back,
        Some("no"),
        None,
        None,
        None,
        None,
        None,
    );
    unknown(world.rt.block_on(verdict).unwrap_err().code);
    let never = |_| async { unreachable!("a moved agent is not taken back by a Stop") };
    let stop = tervin_app::holds::stop(&world.state, &world.thread, never);
    assert_eq!(world.rt.block_on(stop).unwrap_err().code, "agent_moved");

    // Tervin ended while it stopped the agent, and that process still runs: it is found again.
    let mut old = Command::new("/bin/sleep").arg("600").spawn().unwrap();
    let mut leaving = a_record(&world, At::Leaving);
    leaving.processes = vec![terminal_core::process::read(old.id()).unwrap()];
    std::fs::write(&file, serde_json::to_vec(&leaving).unwrap()).unwrap();
    moving::settle_left(board, &world.state.store);
    let still = world.resume().unwrap_err();
    assert!(still.message.contains("still runs"), "{}", still.message);
    old.kill().unwrap();
    old.wait().unwrap();
    moving::settle_left(board, &world.state.store);
    assert!(world.record().is_none());

    // Tervin opened again takes back one that was leaving, which nothing there can have started,
    // and leaves one the host may have started as it is.
    let (board, store) = (&world.state.work, &world.state.store);
    let mut starting = a_record(&world, At::Starting);
    std::fs::write(&file, serde_json::to_vec(&starting).unwrap()).unwrap();
    let run = starting.run.clone();
    (board.move_to_host(&world.task, &world.thread, &starting.there, "b", &run)).unwrap();
    moving::settle_left(board, store);
    assert_eq!(world.record().map(|r| r.at), Some(At::Starting));
    world.resume().unwrap_err();
    let home = tervin_core::work::Holder {
        thread: world.thread.clone(),
        branch: None,
        worktree: Some(world.here.display().to_string()),
    };
    assert!(board
        .move_back(&world.task, &starting.there, &home)
        .unwrap());
    starting.at = At::Leaving;
    std::fs::write(&file, serde_json::to_vec(&starting).unwrap()).unwrap();
    moving::settle_left(board, store);
    assert!(world.record().is_none());
    world.resume().expect("it can carry on here");
}

#[test]
fn an_agent_is_stopped_here_before_it_starts_there() {
    let Some(world) = World::start() else { return };
    let sheet = world.check();
    let names = |rows: &[moving::pack::Row]| -> Vec<String> {
        rows.iter().map(|row| row.name.clone()).collect()
    };
    assert_eq!(sheet.commits, 1);
    assert_eq!(names(&sheet.changed), ["README"]);
    assert_eq!(names(&sheet.new), ["sub/new file.txt"]);
    assert_eq!(
        (&sheet.removed, &sheet.ignored),
        (&vec!["old.txt".into()], &vec!["secrets.txt".into()])
    );
    assert_eq!(sheet.conversation.beside, 1);
    assert!(
        !moving::way_back(&world.state.work, &world.task)
            .unwrap()
            .own
    );
    // The version is asked of the program a launch would find, by the profile's own PATH.
    let profile = serde_json::json!({
        "id": "p", "name": "P", "runtime_id": "claude-code", "binary": "claude",
        "env": { "PATH": world.at().display().to_string() },
    });
    let profile = serde_json::from_value(profile).unwrap();
    let version = moving::version_here(&profile, &world.here);
    assert_eq!(version.as_deref(), Some("2.1.358"));
    // Looking changed nothing there, and the agent still runs here.
    world.nothing_there();
    assert!(world.state.threads.read().contains_key(&world.thread));

    let (went, steps) = world.go(&sheet, &world.ssh());
    let went = went.expect("moved");
    assert!(went.known, "{}", went.words);
    use Step::*;
    assert_eq!(steps, [Stopping, Packing, Sending, Checking, Starting]);

    until("the agent there", || !world.there().is_empty());
    let there = world.there();
    assert_eq!(there.len(), 1);
    assert_eq!(there[0]["here_runs"], false, "it ran in two places");
    let run = world.state.work.remote_run(&world.task).unwrap().unwrap();
    let tree = PathBuf::from(&run.worktree);
    assert_eq!(there[0]["cwd"], run.worktree.as_str());
    // The three things it had here, and what was ignored is not there.
    assert_eq!(
        git(&tree, &["rev-parse", "HEAD"]),
        git(&world.here, &["rev-parse", "HEAD"])
    );
    for name in ["README", "sub/new file.txt", "done.txt"] {
        let read = |root: &Path| std::fs::read(root.join(name)).unwrap();
        assert_eq!(read(&tree), read(&world.here), "{name}");
    }
    assert!(!tree.join("old.txt").exists() && !tree.join("secrets.txt").exists());
    // Reached again as it was moved, over a connection that forwards nothing.
    assert!(
        moving::way_back(&world.state.work, &world.task)
            .unwrap()
            .own
    );
    // The conversation is where Claude Code there keeps that folder's, with what is beside it.
    let folder = agent_runtime::claude::project_folder(&run.worktree).unwrap();
    let talk = world.config.join("projects").join(folder);
    let file = talk.join(format!("{CONVERSATION}.jsonl"));
    let argv: Vec<&str> = there[0]["argv"]
        .as_array()
        .unwrap()
        .iter()
        .map(|a| a.as_str().unwrap())
        .collect();
    assert_eq!(argv[..2], ["--resume", file.to_str().unwrap()]);
    assert_eq!(argv[2..4], ["--permission-mode", "default"]);
    assert_eq!(argv.last(), Some(&sheet.first_message.as_str()));
    assert!(there[0]["before"].as_str().unwrap().contains("heron"));
    until("it goes on in that file", || {
        std::fs::read_to_string(&file)
            .unwrap()
            .contains("was moved to another machine")
    });
    assert!(talk
        .join(CONVERSATION)
        .join("tool-results/one.txt")
        .is_file());

    // Marked Moved here, never started here, its copy whole, and no pack left on either side.
    assert_eq!(world.record().map(|r| r.at), Some(At::Moved));
    assert_eq!(world.resume().unwrap_err().code, "agent_moved");
    assert!(world.here.join("sub/new file.txt").is_file());
    let packs = record_file(&world.thread).with_extension("d");
    assert_eq!(std::fs::read_dir(packs).map(|d| d.count()).unwrap_or(0), 0);
    let mark = world.repo.join(".git/tervin-moves").join(&run.session);
    assert!(!mark.join("pack").exists() && !mark.join("pack.tar").exists());

    // Written down as numbers: no file's name and nothing that was said.
    let rows = world.state.store.recent_audit(50).unwrap();
    let rows: Vec<String> = rows.iter().map(|row| format!("{row:?}")).collect();
    let moves: Vec<&String> = rows
        .iter()
        .filter(|row| row.contains("agent_move"))
        .collect();
    assert_eq!(moves.len(), 2, "{rows:?}");
    for row in moves {
        assert!(row.contains(ALIAS), "{row}");
        for never in ["README", "new file", "heron", "secrets.txt"] {
            assert!(!row.contains(never), "{row}");
        }
    }

    // It ends there, and is resumed there in its own conversation and folder, not in the latest.
    // SAFETY: the stand-in this test started, by the id it wrote down itself.
    unsafe { libc::kill(there[0]["pid"].as_i64().unwrap() as i32, libc::SIGKILL) };
    let reconnect = || {
        let (board, cc) = (&world.state.work, &world.state.tmux_cc);
        let events: tervin_app::tmux_cc::CcEventSink = Arc::new(|_| {});
        remote::reconnect(board, cc, &world.task, &world.ssh(), 80, 24, events).unwrap()
    };
    until("tmux says it ended", || {
        reconnect().heard == remote::Heard::Ended
    });
    let store = &world.state.store;
    remote::offer_resume(store, &world.task, |_| {
        Some(tervin_core::CapabilityLevel::Supported)
    });
    remote::resume(&world.state.work, store, &world.task, &world.ssh()).unwrap();
    until("the agent there again", || world.there().len() == 2);
    let again = world.there().remove(1);
    assert_eq!(again["cwd"], run.worktree.as_str());
    let words = [
        "--resume",
        file.to_str().unwrap(),
        "--permission-mode",
        "default",
    ];
    assert_eq!(again["argv"], serde_json::json!(words));
}

#[test]
fn one_missing_piece_moves_nothing_and_the_agent_can_carry_on_here() {
    let Some(world) = World::start() else { return };
    // Another version there, or a profile that is another agent by now, moves nothing.
    let repo = world.repo.display().to_string();
    let refused = || {
        let answer = moving::check(&world.state, &world.task, ALIAS, &repo, &world.ssh());
        answer.expect_err("a sheet was made").message
    };
    let claude = std::fs::read_to_string(world.bin.join("claude")).unwrap();
    program(
        &world.bin.join("claude"),
        &claude.replace("2.1.358", "2.1.357"),
    );
    let said = refused();
    assert!(
        said.contains("2.1.357") && said.contains("2.1.358"),
        "{said}"
    );
    program(&world.bin.join("claude"), &claude);

    // An older tmux drops what is typed into the pane the agent would move to.
    let tmux = std::fs::read(world.bin.join("tmux")).ok();
    let _ = std::fs::remove_file(world.bin.join("tmux"));
    program(&world.bin.join("tmux"), "#!/bin/sh\necho 'tmux 2.6'\n");
    let said = refused();
    assert!(said.contains("has tmux 2.6"), "{said}");
    std::fs::remove_file(world.bin.join("tmux")).unwrap();
    if let Some(tmux) = tmux {
        program(&world.bin.join("tmux"), std::str::from_utf8(&tmux).unwrap());
    }

    // Where Claude Code's own installer puts it, which an `ssh` command's `PATH` need not have.
    let local = world.at().join(".local/bin");
    std::fs::create_dir_all(&local).unwrap();
    let installed = local.join("claude");
    std::fs::rename(world.bin.join("claude"), &installed).unwrap();
    let command = world.check().command;
    let found = format!("'{}' ", installed.display());
    assert!(command.starts_with(&found), "{command}");
    std::fs::rename(&installed, world.bin.join("claude")).unwrap();
    let row = world
        .state
        .store
        .get_thread(&world.thread)
        .unwrap()
        .unwrap();
    let mut other = row.clone();
    other.launch.as_mut().unwrap().identity = "another".into();
    world.state.store.upsert_thread(&other).unwrap();
    let said = refused();
    assert!(said.contains("has changed since"), "{said}");
    world.state.store.upsert_thread(&row).unwrap();

    // Something written after the sheet was read is not sent, and the agent is not even stopped.
    let sheet = world.check();
    std::fs::write(world.here.join("late.txt"), "late\n").unwrap();
    let (went, steps) = world.go(&sheet, &world.ssh());
    assert_eq!(went.unwrap_err().code, "sheet_changed");
    assert!(steps.is_empty() && world.state.threads.read().contains_key(&world.thread));
    std::fs::remove_file(world.here.join("late.txt")).unwrap();

    for (what, wrapped) in [
        (
            "the send is cut short",
            Wrapped("cat", "REAL | head -c 4000"),
        ),
        (
            "a file does not arrive whole",
            Wrapped(
                "tar",
                "REAL \"$@\"; case \"$*\" in *work.tar) printf x >> README;; esac; exit 0",
            ),
        ),
        (
            "a part of the conversation is lost",
            Wrapped(
                "cp",
                "REAL \"$@\"; eval \"to=\\${$#}\"; rm -r \"$to\"/*/tool-results",
            ),
        ),
        (
            "tmux does not start it",
            Wrapped(
                "tmux",
                "case $1 in new-session) exit 1;; esac; exec REAL \"$@\"",
            ),
        ),
        (
            "a list is lost with the file it names",
            Wrapped(
                "tar",
                "REAL \"$@\" || exit; case \"$*\" in *work.tar) rm README;; *) rm pack/work.sums;; esac",
            ),
        ),
    ] {
        let name = wrapped.0;
        world.wrap(wrapped);
        let (went, _) = world.go(&world.check(), &world.ssh());
        let e = went.expect_err(what);
        assert!(
            e.message.ends_with("you can carry on here."),
            "{what}: {}",
            e.message
        );
        world.nothing_there();
        world.at_home();
        world
            .resume()
            .unwrap_or_else(|e| panic!("{what}: {}", e.message));
        world.unwrap(name);
    }

    // A folder of that name that Tervin did not make is not written in, and not deleted.
    let sheet = world.check();
    let theirs = sheet.crosses.iter().find_map(|line| {
        let (_, rest) = line.split_once("packed in ")?;
        Some(PathBuf::from(rest.split_once(',')?.0))
    });
    let theirs = theirs.expect("the folder is on the sheet");
    std::fs::create_dir_all(&theirs).unwrap();
    std::fs::write(theirs.join("keep.txt"), "mine\n").unwrap();
    world.go(&sheet, &world.ssh()).0.expect_err("it is taken");
    assert_eq!(std::fs::read_dir(&theirs).unwrap().count(), 1);
    assert!(theirs.join("keep.txt").is_file());
    std::fs::remove_dir_all(&theirs).unwrap();

    // The machine goes away after it was asked: what could not be deleted there is named, and the
    // next move to it deletes that, but not one a person went on in.
    world.wrap(Wrapped(
        "git",
        "case \"$*\" in *'worktree add'*) REAL \"$@\"; kill -9 $PPID;; *'worktree remove'*) kill -9 $PPID;; *) exec REAL \"$@\";; esac",
    ));
    for _ in 0..2 {
        let (went, _) = world.go(&world.check(), &world.ssh());
        let e = went.expect_err("the machine went away");
        assert!(e.message.contains("may still be on"), "{}", e.message);
        world.at_home();
    }
    world.unwrap("git");
    let sheet = world.check();
    let [found, untouched] = &sheet.left[..] else {
        panic!("{:?}", sheet.left);
    };
    let tree = |folder: &str| PathBuf::from(folder.replace("tervin-moves", "tervin-worktrees"));
    std::fs::write(tree(found).join("mine.txt"), "mine\n").unwrap();
    let (went, _) = world.go(&sheet, &world.ssh());
    assert!(went.expect("moved").known);
    assert!(!Path::new(untouched).exists() && !tree(untouched).exists());
    assert!(Path::new(found).exists() && tree(found).join("mine.txt").is_file());
}

#[test]
fn a_lost_answer_starts_neither_side() {
    let Some(world) = World::start() else { return };
    let sheet = world.check();
    world.wrap(Wrapped(
        "tmux",
        "case $1 in new-session) while [ ! -e HERE/go-on ]; do sleep 0.2; done; exit 1;; esac; exec REAL \"$@\"",
    ));
    let (went, _) = world.go(&sheet, &world.impatient());
    let went = went.expect("not a failure");
    assert!(!went.known);
    assert!(
        went.words.starts_with("Not known whether it started on"),
        "{}",
        went.words
    );
    assert_eq!(world.record().map(|r| r.at), Some(At::Starting));
    assert_eq!((world.sessions(), world.there().len()), (String::new(), 0));
    assert_eq!(world.resume().unwrap_err().code, "agent_moved");
    // The host has begun it and cannot say how it ended, which is not an answer.
    let e = moving::settle(&world.state, &world.task, &world.impatient()).unwrap_err();
    assert_eq!(e.code, "move_unknown", "{}", e.message);
    assert_eq!(world.resume().unwrap_err().code, "agent_moved");
    // Only the person's own word goes past it.
    moving::give_up(&world.state, &world.task).unwrap();
    world.at_home();
    world.resume().expect("it carries on here");
}

#[test]
fn a_tmux_that_does_not_say_is_not_a_start_that_failed() {
    let Some(world) = World::start() else { return };
    let sheet = world.check();
    world.wrap(Wrapped(
        "tmux",
        "case $1 in new-session) REAL \"$@\"; exit 1;; has-session) echo 'lost server' >&2; exit 1;; esac; exec REAL \"$@\"",
    ));
    // Asked before the start whether a session of that name is there, it has to say no.
    let (went, _) = world.go(&sheet, &world.ssh());
    assert!(!went.expect("not a failure").known);
    assert_eq!(world.resume().unwrap_err().code, "agent_moved");
    world.unwrap("tmux");
    // What an older move of this Task left says nothing about this one.
    for older in ["thread_0", "thread_z"].map(ThreadId::from_external) {
        let record = Record {
            thread: older.clone(),
            ..a_record(&world, At::Moved)
        };
        std::fs::write(record_file(&older), serde_json::to_vec(&record).unwrap()).unwrap();
    }
    assert_eq!(
        moving::settle(&world.state, &world.task, &world.ssh()).unwrap(),
        None
    );
    assert_eq!(world.record().map(|r| r.at), Some(At::Moved));
}

#[test]
fn the_hosts_answer_settles_a_move_nobody_heard_the_end_of() {
    // It did not start: the host's start is still on its way when it is asked, and finds it taken.
    let Some(world) = World::start() else { return };
    let sheet = world.check();
    world.wrap(Wrapped(
        "mkdir",
        "case $1 in */started) if REAL HERE/first 2>/dev/null; then \
         while [ ! -e HERE/go-on ]; do sleep 0.2; done; REAL \"$@\"; said=$?; \
         touch HERE/late; exit $said; fi;; esac; exec REAL \"$@\"",
    ));
    let (went, _) = world.go(&sheet, &world.impatient());
    assert!(!went.expect("not a failure").known);
    let words = moving::settle(&world.state, &world.task, &world.ssh()).unwrap();
    let words = words.expect("it did not start");
    assert!(words.starts_with("It did not start on"), "{words}");
    world.at_home();
    std::fs::write(world.at().join("go-on"), "").unwrap();
    until("the late start", || world.at().join("late").exists());
    std::thread::sleep(Duration::from_secs(1));
    world.nothing_there();
    world.resume().expect("it can carry on here");
    std::fs::remove_file(world.at().join("go-on")).unwrap();
    world.unwrap("mkdir");

    // It did start, and the answer was lost.
    world.wrap(Wrapped(
        "tmux",
        "case $1 in new-session) REAL \"$@\"; while [ ! -e HERE/go-on ]; do sleep 0.2; done; exit 0;; esac; exec REAL \"$@\"",
    ));
    let (went, _) = world.go(&world.check(), &world.impatient());
    assert!(!went.expect("not a failure").known);
    assert_eq!(world.resume().unwrap_err().code, "agent_moved");
    assert_eq!(
        moving::settle(&world.state, &world.task, &world.ssh()).unwrap(),
        None
    );
    assert_eq!(world.record().map(|r| r.at), Some(At::Moved));
    until("the agent there", || world.there().len() == 1);
    assert_eq!(world.there()[0]["here_runs"], false);
    assert_eq!(world.resume().unwrap_err().code, "agent_moved");
    // Settled, so it is no longer the person's to give up.
    moving::give_up(&world.state, &world.task).unwrap_err();
}
