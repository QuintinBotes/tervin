//! An ACP agent added in Settings, launched the way a Thread launches it.
//!
//! Drives the production halves a test can reach without a window: `add_acp_agent`, which is
//! `agents_add_acp`'s body; `AppState::new`, which is what a restart is; `resolve_launch`,
//! which `thread_start` and a handoff resolve a profile with; and `start_thread_agent`, which
//! is all of `launch_thread` from the resolved profile to the adapter's launch. For a Task,
//! `preview_launch`, which `launch_preview` builds its profile views with, and `attempt_launch`,
//! `task_launch`'s assembly and launch. The agent is a small Python ACP agent over real pipes
//! that records the argv it was started with. What is not driven is registration, the one step
//! after the launch in both `launch_thread` and `task_launch`, which needs an `AppHandle`, and
//! `task_launch`'s own call of the built-in check, which is the one `resolve_launch` makes.

mod throwaway_home;

use agent_runtime::runtime::AgentRuntime;
use std::collections::HashMap;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tervin_app::commands::{
    add_acp_agent, resolve_launch, start_thread_agent, CommandError, StartedThread,
    ThreadStartRequest,
};
use tervin_app::state::AppState;
use tervin_app::work::{
    attempt_launch, create_task, launch_isolation, preview_launch, LaunchDraft, LaunchIsolation,
    PreparedLaunch, TaskDraft,
};

/// `AppState::new` and the profile save in Add read `HOME`, which is one value per process:
/// tests take turns at whatever reads it.
static HOME: Mutex<()> = Mutex::new(());

const PYTHON: &str = "/usr/bin/python3";

/// The thirty seconds the adapter's other real Python fixtures allow for interpreter startup
/// on a loaded machine, not a product launch timeout.
const LAUNCH: Duration = Duration::from_secs(30);

/// Answers the handshake and writes the argv it was started with into its working directory
/// once a session is asked for, which is after the adapter has spawned it.
const ARGV_AGENT: &str = r#"
import json, sys
for line in sys.stdin:
    request = json.loads(line)
    method = request.get('method')
    if method == 'initialize':
        result = {'protocolVersion': 1, 'agentCapabilities': {}, 'authMethods': []}
    elif method == 'session/new':
        with open('argv.json', 'w') as record:
            json.dump(sys.argv[1:], record)
        result = {'sessionId': 'argv-fixture'}
    else:
        continue
    print(json.dumps({'jsonrpc': '2.0', 'id': request['id'], 'result': result}), flush=True)
"#;

/// A first run's file: one profile, and nothing added.
const CLAUDE_ONLY: &str = r#"
default_profile = "claude"

[[profile]]
id = "claude"
name = "Claude Code"
runtime_id = "claude-code"
binary = "claude"
"#;

/// The file Add leaves behind for "Argv fixture": the profile and nothing else, because a
/// profile is all Add saves.
const ADDED_ARGV_FIXTURE: &str = r#"
default_profile = "claude"

[[profile]]
id = "claude"
name = "Claude Code"
runtime_id = "claude-code"
binary = "claude"

[[profile]]
id = "argv-fixture-acp"
name = "Argv fixture"
runtime_id = "argv-fixture-acp"
binary = "/usr/bin/python3"
args = ["SCRIPT", "--acp", "--model=x"]
"#;

/// Code review round 1's input: an agent added as "Gemini", whose id is the built-in Gemini
/// CLI adapter's.
const ADDED_AS_GEMINI: &str = r#"
default_profile = "claude"

[[profile]]
id = "claude"
name = "Claude Code"
runtime_id = "claude-code"
binary = "claude"

[[profile]]
id = "gemini-acp"
name = "Gemini"
runtime_id = "gemini-acp"
binary = "/usr/bin/python3"
args = ["SCRIPT", "--acp", "--model=x"]
"#;

/// Code review round 2's input, exactly: round 1's profile with only its name changed, so no
/// name can say what it is.
const RENAMED_ON_GEMINI: &str = r#"
[[profile]]
id = "gemini-acp"
name = "Gemini work"
runtime_id = "gemini-acp"
binary = "/usr/bin/python3"
args = ["SCRIPT", "--acp", "--model=x"]
"#;

/// Code review round 2's other input: a profile written by hand for the built-in Gemini CLI
/// adapter, running its own `gemini`. The `PATH` is the only addition, and it is where the
/// fixture's `gemini` is.
const HAND_WRITTEN_FOR_GEMINI: &str = r#"
[[profile]]
id = "gemini-acp"
name = "Gemini"
runtime_id = "gemini-acp"
binary = "gemini"

[profile.env]
PATH = "BIN"
"#;

/// Code review round 3's input with no arguments of its own: the built-in's program by a path
/// with one trailing space, beside a file whose name has that space.
const TRAILING_SPACE_ON_GEMINI: &str = r#"
[[profile]]
id = "gemini-acp"
name = "Gemini work"
runtime_id = "gemini-acp"
binary = "BIN/gemini "
"#;

/// Code review round 4's input: a blank binary, which is read as the built-in's own `gemini`,
/// found on the profile's `PATH`.
const BLANK_BINARY_ON_GEMINI: &str = r#"
[[profile]]
id = "gemini-acp"
name = "Gemini work"
runtime_id = "gemini-acp"
binary = " "

[profile.env]
PATH = "BIN"
"#;

/// Code review round 5's input, exactly: round 4's with a model, which a Task needs.
const ROUND_5_TASK_ON_GEMINI: &str = r#"
[[profile]]
id = "gemini-acp"
name = "Gemini work"
runtime_id = "gemini-acp"
binary = " "
model = "fixture"

[profile.env]
PATH = "BIN"
"#;

/// Issue #221's first input: the built-in's own program on a `PATH` the profile pins, where
/// another `gemini` is first on Tervin's own PATH.
const PINNED_PATH_ON_GEMINI: &str = r#"
[[profile]]
id = "gemini-acp"
name = "Gemini pinned"
runtime_id = "gemini-acp"
binary = "gemini"
model = "fixture"

[profile.env]
PATH = "PINNED"
"#;

/// Issue #221's second input: a Codex profile with a blank binary, which a Thread starts as the
/// adapter's own `codex`.
const BLANK_BINARY_ON_CODEX: &str = r#"
[[profile]]
id = "codex"
name = "Codex"
runtime_id = "codex"
binary = ""
model = "fixture"
"#;

struct World {
    home: crate::throwaway_home::ThrowawayHome,
    project: PathBuf,
    script: PathBuf,
    state: Arc<AppState>,
}

impl World {
    /// The application started over `agents_toml`, with `SCRIPT` in it standing for the argv
    /// agent's absolute path, `BIN` for a directory holding the same agent as `gemini`, and
    /// `PINNED` for another holding a `gemini` that records `pinned` ahead of its arguments.
    /// `None` when there is no Python to run the agent with.
    fn start(agents_toml: &str) -> Option<Self> {
        if !Path::new(PYTHON).is_file() {
            eprintln!("skipped: the ACP argv fixture needs {PYTHON}");
            return None;
        }
        let home = crate::throwaway_home::ThrowawayHome::new();
        let project = home.path().join("project");
        std::fs::create_dir_all(&project).unwrap();
        let script = project.join("argv_agent.py");
        std::fs::write(&script, ARGV_AGENT).unwrap();
        let bin = home.path().join("bin");
        std::fs::create_dir_all(&bin).unwrap();
        let gemini = bin.join("gemini");
        std::fs::write(&gemini, format!("#!{PYTHON}\n{ARGV_AGENT}")).unwrap();
        std::fs::set_permissions(&gemini, std::fs::Permissions::from_mode(0o755)).unwrap();
        // Files the built-in does not launch, by names it reads trimmed: each records its own
        // name ahead of its arguments, so a test can tell which program started.
        for name in ["gemini ", " "] {
            let other = bin.join(name);
            let agent = ARGV_AGENT.replace("sys.argv[1:]", &format!("[{name:?}] + sys.argv[1:]"));
            std::fs::write(&other, format!("#!{PYTHON}\n{agent}")).unwrap();
            std::fs::set_permissions(&other, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        let pinned = home.path().join("pinned");
        std::fs::create_dir_all(&pinned).unwrap();
        let agent = ARGV_AGENT.replace("sys.argv[1:]", "['pinned'] + sys.argv[1:]");
        std::fs::write(pinned.join("gemini"), format!("#!{PYTHON}\n{agent}")).unwrap();
        std::fs::set_permissions(
            pinned.join("gemini"),
            std::fs::Permissions::from_mode(0o755),
        )
        .unwrap();
        let state = {
            let _turn = HOME.lock().unwrap_or_else(|p| p.into_inner());
            std::env::set_var("HOME", home.path());
            let config = tervin_core::paths::config_dir();
            std::fs::create_dir_all(&config).unwrap();
            std::fs::write(
                config.join("agents.toml"),
                agents_toml
                    .replace("SCRIPT", &script.display().to_string())
                    .replace("PINNED", &pinned.display().to_string())
                    .replace("BIN", &bin.display().to_string()),
            )
            .unwrap();
            AppState::new().expect("could not build application state")
        };
        Some(Self {
            home,
            project,
            script,
            state,
        })
    }

    /// Add, as Settings does it, with the argv agent's script first and `args` after it.
    fn add(&self, name: &str, args: &[&str]) -> Result<String, CommandError> {
        let mut argv = vec![self.script.display().to_string()];
        argv.extend(args.iter().map(|a| a.to_string()));
        let _turn = HOME.lock().unwrap_or_else(|p| p.into_inner());
        std::env::set_var("HOME", self.home.path());
        add_acp_agent(&self.state, name, PYTHON, argv)
    }

    /// Start a Thread's agent from a profile, through the resolution and the assembly a
    /// Thread uses, and read back the arguments it was started with.
    async fn launch(&self, profile_id: &str) -> Result<Vec<String>, CommandError> {
        let started = self.start_agent(profile_id).await?;
        started.launched.session.shutdown().await.unwrap();
        Ok(
            serde_json::from_slice(&std::fs::read(self.project.join("argv.json")).unwrap())
                .unwrap(),
        )
    }

    /// Start a Thread's agent from a profile as [`Self::launch`] does, and leave it running.
    async fn start_agent(&self, profile_id: &str) -> Result<StartedThread, CommandError> {
        // The request's model and effort, both `None` below, as `thread_start` passes them.
        let resolved = resolve_launch(&self.state, Some(profile_id), None, None)?;
        let mut request = ThreadStartRequest {
            profile_id: Some(profile_id.to_string()),
            cwd: Some(self.project.display().to_string()),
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
        // No prompt, as a handoff starts one: the fixture answers nothing past the handshake.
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
        .expect("the launch timed out")?;
        Ok(started)
    }

    /// Launch `profile_id`, and hold that it was refused before anything started, with a
    /// sentence that says what the profile is and what to do, and claims no history.
    async fn refused_before_it_starts(&self, profile_id: &str) {
        match self.launch(profile_id).await {
            Ok(argv) => panic!("the profile started an agent with {argv:?}"),
            Err(refusal) => {
                let message = &refusal.message;
                assert!(
                    message.contains("Gemini CLI") && message.contains(PYTHON),
                    "the refusal does not say which built-in runs which program: {message}"
                );
                assert!(
                    message.contains("its own name"),
                    "the refusal does not say what to do instead: {message}"
                );
                assert!(
                    !message.contains("was added"),
                    "the refusal claims a history nothing records: {message}"
                );
            }
        }
        assert!(
            !self.project.join("argv.json").exists(),
            "a refused launch started the agent"
        );
    }

    /// Preview a Task on `profile_id` as `launch_preview` does, over this world's state, a real
    /// repository in its project and `BIN` first on Tervin's own PATH, and hand the preview to
    /// `then` while that PATH holds.
    fn with_task_preview<T>(
        &self,
        profile_id: &str,
        then: impl FnOnce(&PreparedLaunch, &Arc<dyn AgentRuntime>, &LaunchIsolation) -> T,
    ) -> T {
        let root = self.project.canonicalize().unwrap();
        let git = |args: &[&str]| {
            let out = std::process::Command::new("git")
                .current_dir(&root)
                .env("GIT_CONFIG_GLOBAL", "/dev/null")
                .env("GIT_CONFIG_SYSTEM", "/dev/null")
                .args([
                    "-c",
                    "user.name=Fixture",
                    "-c",
                    "user.email=fixture@localhost",
                ])
                .args(args)
                .output()
                .unwrap();
            assert!(
                out.status.success(),
                "git {args:?}: {}",
                String::from_utf8_lossy(&out.stderr)
            );
        };
        git(&["init", "-b", "main"]);
        git(&["commit", "--allow-empty", "--no-gpg-sign", "-m", "first"]);

        let _turn = HOME.lock().unwrap_or_else(|p| p.into_inner());
        std::env::set_var("HOME", self.home.path());
        // First, so a `gemini` installed on this machine is never the one found. `BIN` holds
        // only fixtures, so no other test's lookup resolves differently while it is there.
        let inherited = std::env::var_os("PATH").unwrap_or_default();
        let bin = self.home.path().join("bin");
        let searched = std::iter::once(bin).chain(std::env::split_paths(&inherited));
        std::env::set_var("PATH", std::env::join_paths(searched).unwrap());

        let task = create_task(
            &self.state.work,
            root.to_str().unwrap(),
            &TaskDraft {
                spec_id: None,
                title: "Round 5".into(),
                body: String::new(),
                role_id: None,
                execution_mode: None,
                isolation: None,
            },
        )
        .unwrap()
        .task;
        // `launch_preview`'s body, with this repository as the project.
        let profiles = self.state.profiles.read().profiles.clone();
        let runtime = self.state.agents.read().get(profile_id).unwrap();
        let options = HashMap::from([(profile_id.to_string(), runtime.launch_options())]);
        let docker = launch_isolation(&self.state, &root);
        let prepared = preview_launch(
            &self.state.work,
            &self.state.git,
            &root,
            &self.home.path().join("trees"),
            &profiles,
            &options,
            &LaunchDraft {
                task_id: task.id.to_string(),
                profile_id: Some(profile_id.to_string()),
                ..Default::default()
            },
            &docker,
        )
        .expect("the preview failed");
        let out = then(&prepared, &runtime, &docker);
        std::env::set_var("PATH", inherited);
        out
    }

    /// What the preview located for `profile_id`, read off its view.
    fn located(prepared: &PreparedLaunch, profile_id: &str) -> Option<PathBuf> {
        prepared
            .view
            .profiles
            .iter()
            .find(|p| p.id == profile_id)
            .and_then(|p| p.located.as_ref())
            .and_then(|l| l.path())
            .map(Path::to_path_buf)
    }

    /// Preview a Task on `profile_id` and launch it, as `launch_preview` and `task_launch` do.
    /// Returns what the preview located and the argv the agent was started with.
    fn launch_task(&self, profile_id: &str) -> (Option<PathBuf>, Vec<String>) {
        self.with_task_preview(profile_id, |prepared, runtime, docker| {
            self.attempt(prepared, runtime, docker, profile_id)
        })
    }

    /// `task_launch`'s assembly and launch of a previewed Task.
    fn attempt(
        &self,
        prepared: &PreparedLaunch,
        runtime: &Arc<dyn AgentRuntime>,
        docker: &LaunchIsolation,
        profile_id: &str,
    ) -> (Option<PathBuf>, Vec<String>) {
        let located = Self::located(prepared, profile_id);
        let executor = tokio::runtime::Runtime::new().unwrap();
        let mut cwd = None;
        let attempt = attempt_launch(
            &self.state.work,
            &self.state.store,
            &self.state.git,
            prepared,
            &runtime.launch_options(),
            docker,
            |config| {
                cwd = Some(PathBuf::from(&config.cwd));
                executor
                    .block_on(async { tokio::time::timeout(LAUNCH, runtime.launch(config)).await })
                    .expect("the launch timed out")
                    .map_err(|e| CommandError {
                        code: "launch".into(),
                        message: e.to_string(),
                    })
            },
        )
        .unwrap_or_else(|e| panic!("the Task did not start: {e:?} (preview located {located:?})"));
        executor
            .block_on(attempt.launched.session.shutdown())
            .unwrap();
        let argv = std::fs::read(cwd.unwrap().join("argv.json")).unwrap();
        (located, serde_json::from_slice(&argv).unwrap())
    }
}

#[tokio::test]
async fn an_added_acp_agent_launches_with_its_arguments_once() {
    // Registry review round 1, finding 7: Add put the command's arguments on both the
    // adapter's spec and the profile, a launch copies the profile's and the adapter appends
    // the spec's, so an agent added and launched in one app session ran with every argument
    // twice. Code review round 1 found the first version of this test built the spec itself
    // and copied the launch lines, so duplication restored in Add or in the Thread's assembly
    // passed it. It now adds through Add's body. Code review round 2 found a copy restored in
    // `launch_thread` between the assembly and the launch still passed it, so the launch now
    // goes through `start_thread_agent`, which holds both and is all `launch_thread` calls.
    let Some(world) = World::start(CLAUDE_ONLY) else {
        return;
    };
    let id = world
        .add("Argv fixture", &["--acp", "--model=x"])
        .expect("Add refused the fixture");

    let argv = world
        .launch(&id)
        .await
        .expect("the added agent did not launch");
    assert_eq!(
        argv,
        ["--acp", "--model=x"],
        "the agent was not started with each of its arguments once"
    );
}

#[tokio::test]
async fn a_running_thread_is_named_as_the_agent_it_started_as_once_another_takes_its_id() {
    // #133: "Helper" and "HELPER" are both `helper-acp`, so adding the second replaced the
    // adapter a running Helper Thread was started from, and the window named that Thread from
    // the registry: as HELPER.
    let Some(world) = World::start(CLAUDE_ONLY) else {
        return;
    };
    let id = world.add("Helper", &[]).expect("Add refused Helper");
    let started = world.start_agent(&id).await.expect("Helper did not start");
    let runtime = world.state.agents.read().get(&id).unwrap();
    // What `register_launched_thread` holds, which needs a window to call.
    world.state.threads.write().insert(
        started.thread_id.clone(),
        tervin_app::state::ThreadRuntime {
            session: Arc::from(started.launched.session),
            profile_id: id.clone(),
            runtime_id: id.clone(),
            identity: runtime.identity(),
            placement: started.placement,
            task_hold: None,
        },
    );
    assert_eq!(world.add("HELPER", &[]).expect("Add refused HELPER"), id);

    let thread = started.thread_id;
    let located = world.state.thread_locations();
    let location = located.iter().find(|l| l.thread_id == thread.to_string());
    assert_eq!(location.unwrap().runtime_name, "Helper");
    let seen = tervin_app::review_git::Seen::of(&world.state);
    assert_eq!(seen.runtimes[&thread], "Helper");
    let held = world.state.threads.write().remove(&thread).unwrap();
    held.session.shutdown().await.unwrap();
}

#[tokio::test]
async fn an_added_acp_agent_saved_before_a_restart_launches_with_its_arguments_once() {
    // Code review round 1, P1 (#213): startup rebuilt only the built-in registry, so an
    // agent added in an earlier run had a profile and no adapter, and could not launch. The
    // state is built from the file Add leaves, with no Add in this run.
    let Some(world) = World::start(ADDED_ARGV_FIXTURE) else {
        return;
    };

    let argv = world
        .launch("argv-fixture-acp")
        .await
        .unwrap_or_else(|e| panic!("the added agent did not launch after a restart: {e:?}"));
    assert_eq!(
        argv,
        ["--acp", "--model=x"],
        "the agent was not started with each of its arguments once after a restart"
    );
}

#[tokio::test]
async fn an_agent_added_under_a_built_in_id_is_refused_after_a_restart_before_it_starts() {
    // Code review round 1, P1: after a restart this profile's id resolves to the built-in
    // Gemini CLI adapter, which appends its own `--acp` to the added command line, a program
    // it does not launch, so nothing is started.
    let Some(world) = World::start(ADDED_AS_GEMINI) else {
        return;
    };
    world.refused_before_it_starts("gemini-acp").await;
}

#[tokio::test]
async fn a_renamed_profile_on_a_built_in_id_running_another_program_is_refused_after_a_restart() {
    // Code review round 2, P1: the refusal recognised round 1's profile by the id Add mints
    // from its name, so renaming it let the built-in Gemini CLI adapter start
    // `python3 argv_agent.py --acp --model=x --acp`. It is now refused by what it is: a
    // built-in's id on a program that built-in does not launch.
    let Some(world) = World::start(RENAMED_ON_GEMINI) else {
        return;
    };
    world.refused_before_it_starts("gemini-acp").await;
}

#[tokio::test]
async fn a_binary_is_read_trimmed_once_so_the_thread_starts_the_program_the_check_compared() {
    // Code review rounds 3 to 5 each found one more spelling the check and a launch read
    // differently. The binary is read trimmed once, with the profile, so `BIN/gemini ` is
    // `BIN/gemini` to the check and the launch alike, and the file `gemini ` beside it, which
    // records its own name, does not start.
    let Some(world) = World::start(TRAILING_SPACE_ON_GEMINI) else {
        return;
    };
    let argv = world
        .launch("gemini-acp")
        .await
        .unwrap_or_else(|e| panic!("the built-in's own program was refused: {e:?}"));
    assert_eq!(
        argv,
        ["--acp"],
        "the Thread did not start the built-in's own program with its flag, once"
    );
}

#[test]
fn a_task_on_a_blank_binary_starts_the_built_ins_own_program_and_not_a_file_named_blank() {
    // Code review round 5, P1: the Task preview located the raw " " on Tervin's PATH, and the
    // Task launch started that file, where a Thread on the same profile starts `gemini`.
    if !git_service::GitService::new().is_available() {
        return;
    }
    let Some(world) = World::start(ROUND_5_TASK_ON_GEMINI) else {
        return;
    };
    let (located, argv) = world.launch_task("gemini-acp");
    assert_eq!(
        argv,
        ["--acp"],
        "the Task did not start the built-in's own program with its flag, once"
    );
    assert_eq!(
        located,
        Some(world.home.path().join("bin").join("gemini")),
        "the Task preview located another program than the built-in's own"
    );
}

#[test]
fn a_task_starts_the_program_on_the_path_its_profile_pins_as_a_thread_does() {
    // Issue #221, first input: the Task preview located `gemini` on Tervin's own PATH, where
    // `BIN` holds one, and the Task started it; the profile pins `PINNED`, whose `gemini`
    // records `pinned`, and a Thread starts that one.
    if !git_service::GitService::new().is_available() {
        return;
    }
    let Some(world) = World::start(PINNED_PATH_ON_GEMINI) else {
        return;
    };
    let (located, argv) = world.launch_task("gemini-acp");
    assert_eq!(
        argv,
        ["pinned", "--acp"],
        "the Task did not start the program on the profile's own PATH"
    );
    assert_eq!(
        located,
        Some(world.home.path().join("pinned").join("gemini")),
        "the Task preview located another program than the profile's own PATH holds"
    );
}

#[test]
fn a_task_on_a_blank_codex_binary_finds_the_adapters_own_codex() {
    // Issue #221, second input: a Thread on this profile starts the adapter's own `codex`,
    // and the Task preview looked up the empty string and said it was not installed.
    if !git_service::GitService::new().is_available() {
        return;
    }
    let Some(world) = World::start(BLANK_BINARY_ON_CODEX) else {
        return;
    };
    let codex = world.home.path().join("bin").join("codex");
    std::fs::write(&codex, "#!/bin/sh\nexit 1\n").unwrap();
    std::fs::set_permissions(&codex, std::fs::Permissions::from_mode(0o755)).unwrap();
    let (located, note) = world.with_task_preview("codex", |prepared, _, _| {
        let view = prepared.view.profiles.iter().find(|p| p.id == "codex");
        (
            World::located(prepared, "codex"),
            view.and_then(|p| p.note.clone()),
        )
    });
    assert_eq!(
        located,
        Some(codex),
        "the Task preview did not find the adapter's own program: {note:?}"
    );
}

#[tokio::test]
async fn a_blank_binary_on_a_built_in_id_falls_back_to_the_built_ins_own_program() {
    // Code review round 4, P2: `binary = " "` was refused as another program, though the launch
    // ran `gemini`. A blank binary on a built-in id is now read as that built-in's own program.
    let Some(world) = World::start(BLANK_BINARY_ON_GEMINI) else {
        return;
    };
    let argv = world
        .launch("gemini-acp")
        .await
        .unwrap_or_else(|e| panic!("a blank binary was refused: {e:?}"));
    assert_eq!(
        argv,
        ["--acp"],
        "a blank binary did not fall back to the built-in's own program with its flag, once"
    );
}

#[tokio::test]
async fn a_hand_written_profile_running_a_built_ins_own_program_launches_through_it() {
    // Code review round 2, the provenance P2: this profile was refused as one "added in
    // Settings", which nothing on disk records, though it is what a person writes to use the
    // built-in. It runs the built-in's own program, so it launches, with the built-in's flag.
    let Some(world) = World::start(HAND_WRITTEN_FOR_GEMINI) else {
        return;
    };

    let argv = world
        .launch("gemini-acp")
        .await
        .unwrap_or_else(|e| panic!("the built-in's own program was refused: {e:?}"));
    assert_eq!(
        argv,
        ["--acp"],
        "the built-in did not start its own program with its own flag, once"
    );
}

#[tokio::test]
async fn adding_an_agent_under_a_built_in_id_is_refused_and_the_built_in_is_kept() {
    // Add used to replace the built-in adapter for the rest of the session, and save a
    // profile that the next start resolves to the built-in: the ambiguity above, created.
    let Some(world) = World::start(CLAUDE_ONLY) else {
        return;
    };

    let refusal = world
        .add("Gemini", &["--acp", "--model=x"])
        .expect_err("Add accepted an agent under the built-in Gemini CLI adapter's id");
    assert!(
        refusal.message.contains("Gemini CLI") && refusal.message.contains("another name"),
        "the refusal does not name the built-in and what to do instead: {}",
        refusal.message
    );
    assert!(
        world.state.profiles.read().get("gemini-acp").is_none(),
        "the refused agent's profile was kept"
    );
    let saved = {
        let _turn = HOME.lock().unwrap_or_else(|p| p.into_inner());
        std::env::set_var("HOME", world.home.path());
        std::fs::read_to_string(tervin_core::paths::config_dir().join("agents.toml")).unwrap()
    };
    assert!(
        !saved.contains("gemini-acp"),
        "the refused agent's profile was saved:\n{saved}"
    );
    let built_in = world.state.agents.read().get("gemini-acp").unwrap();
    assert_eq!(
        built_in.identity().display_name,
        "Gemini CLI",
        "the built-in adapter was replaced by the refused agent"
    );
}
