//! The consent a person gives before Muse Code loads a project's own files (spec 003 T029).
//!
//! Every launch here is the app's own (`start_thread_agent`, `resume_thread_agent`) and starts a
//! peer that speaks MSP over a real pipe, as `agent-runtime/tests/muse_session.rs` does. The peer
//! logs how it was started, so what is asserted is the command line Muse would have got. No real
//! Muse is run, so what Muse does with the flag is not shown here.

mod throwaway_home;

use agent_runtime::runtime::AgentRuntime;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tervin_app::commands::{
    answer_workspace_dir, keep_session_id, launched_thread, open_project, resolve_launch,
    resume_thread_agent, start_thread_agent, write_setting, StartedThread, ThreadStartRequest,
};
use tervin_app::muse_trust::{answer, look, Standing};
use tervin_app::state::AppState;
use tervin_core::ThreadId;

const PEER: &str = include_str!("../../agent-runtime/tests/fixtures/fake_muse.py");

/// `AppState::new` reads `HOME`, one value per process: tests take turns.
static HOME: Mutex<()> = Mutex::new(());

/// For interpreter startup on a loaded machine, not a product timeout.
const LAUNCH: Duration = Duration::from_secs(30);

struct World {
    _turn: std::sync::MutexGuard<'static, ()>,
    home: throwaway_home::ThrowawayHome,
    project: PathBuf,
    state: Arc<AppState>,
}

fn git(dir: &Path, args: &[&str]) {
    let out = Command::new("git")
        .args(["-c", "user.name=t", "-c", "user.email=t@t"])
        .args(["-c", "commit.gpgsign=false"])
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

fn write(path: PathBuf, text: &str) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, text).unwrap();
}

impl World {
    /// A committed project that brings Muse a skill, rules, a hook and an MCP server.
    fn start() -> Option<Self> {
        if !Path::new("/usr/bin/python3").is_file() {
            eprintln!("skipped: the Muse peer needs /usr/bin/python3");
            return None;
        }
        let turn = HOME.lock().unwrap_or_else(|p| p.into_inner());
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        // As the sheet names it: resolved.
        let project = std::fs::canonicalize(home.path()).unwrap().join("project");
        for path in [
            "AGENTS.md",
            ".agents/skills/a/SKILL.md",
            ".muse/hooks.json",
            ".mcp.json",
            ".tervin/commands.toml",
        ] {
            write(project.join(path), "");
        }
        git(&project, &["init", "-q", "-b", "main"]);
        git(&project, &["add", "-A"]);
        git(&project, &["commit", "-q", "-m", "first"]);
        write(home.path().join("peer.py"), PEER);
        let muse = home.path().join("muse");
        write(
            muse.clone(),
            &format!(
                "#!/bin/sh\nexec /usr/bin/python3 -I '{}' \"$@\"\n",
                home.path().join("peer.py").display()
            ),
        );
        std::fs::set_permissions(&muse, std::fs::Permissions::from_mode(0o755)).unwrap();
        let config = tervin_core::paths::config_dir();
        let profile = |id: &str, more: &str| {
            format!(
                "[[profile]]\nid = \"{id}\"\nname = \"{id}\"\nruntime_id = \"muse\"\n\
                 binary = \"{}\"\n{more}[profile.env]\nPEER_LOG = \"{}\"\n\n",
                muse.display(),
                home.path().join("peer.log").display()
            )
        };
        write(
            config.join("agents.toml"),
            &format!(
                "default_profile = \"muse\"\n\n{}{}{}",
                profile("muse", ""),
                profile("other", "args = [\"serve\", \"--trust-workspace\"]\n")
                    .replace("runtime_id = \"muse\"", "runtime_id = \"other-acp\""),
                profile("trusting", "args = [\"--trust-workspace\"]\n")
            ),
        );
        let state = AppState::new().expect("could not build application state");
        open_project(&state, &project);
        Some(Self {
            _turn: turn,
            home,
            project,
            state,
        })
    }

    async fn launch(&self, profile: &str, share: bool) -> Result<StartedThread, String> {
        let resolved =
            resolve_launch(&self.state, Some(profile), None, None).map_err(|e| e.message)?;
        let mut request = ThreadStartRequest {
            profile_id: Some(profile.into()),
            cwd: Some(self.project.display().to_string()),
            prompt: String::new(),
            attachments: Vec::new(),
            model: None,
            effort: None,
            permission_mode: None,
            task_title: Some("Tidy".into()),
            resume_id: None,
            share_worktree: share,
            trigger_match: None,
            read_only: false,
            fork_of: None,
            by_hand: false,
        };
        let started = start_thread_agent(
            &self.state,
            &resolved.profile,
            resolved.runtime.as_ref(),
            &mut request,
            None,
        );
        tokio::time::timeout(LAUNCH, started)
            .await
            .expect("the launch timed out")
            .map_err(|e| e.message)
    }

    /// Start one Muse Thread, end it, and say whether its Muse was told to trust the workspace,
    /// with what the Thread panel said of it.
    async fn trusted(&self, share: bool) -> (bool, String) {
        let started = self.launch("muse", share).await.expect("the launch");
        self.end(started.launched).await
    }

    async fn end(&self, launched: agent_runtime::runtime::LaunchedSession) -> (bool, String) {
        let said = launched.session.permissions().explanation;
        let told = launched.session.session_metadata().workspace_trusted;
        launched.session.shutdown_and_wait().await.unwrap();
        let passed = self
            .starts()
            .pop()
            .unwrap()
            .contains(&"--trust-workspace".to_string());
        assert_eq!(told, Some(passed), "the panel is told what was passed");
        (passed, said)
    }

    /// The arguments of every Muse started so far.
    fn starts(&self) -> Vec<Vec<String>> {
        std::fs::read_to_string(self.home.path().join("peer.log"))
            .unwrap_or_default()
            .lines()
            .map(|line| serde_json::from_str::<serde_json::Value>(line).unwrap())
            .filter_map(|line| serde_json::from_value(line.get("argv")?.clone()).ok())
            .collect()
    }

    fn agree(&self) {
        let shown = look(&self.state, &self.project).unwrap();
        let digest = Some(shown.read.digest.as_str());
        let given = answer(&self.state, &self.project, digest, shown.revision).unwrap();
        assert_eq!(given.standing, Standing::Given);
    }
}

#[tokio::test]
async fn trust_workspace_is_passed_only_after_consent_to_these_bytes() {
    let Some(world) = World::start() else { return };
    assert!(!world.trusted(true).await.0);

    let shown = look(&world.state, &world.project).unwrap();
    assert_eq!(shown.standing, Standing::Unasked);
    let paths: Vec<_> = shown.read.files.iter().map(|f| f.path.as_str()).collect();
    assert_eq!(
        paths,
        [
            ".agents/skills/a/SKILL.md",
            ".mcp.json",
            ".muse/hooks.json",
            "AGENTS.md"
        ]
    );
    let refused = answer(&world.state, &world.project, Some("other"), shown.revision);
    assert_eq!(refused.unwrap_err().code, "consent_stale");
    assert!(!world.trusted(true).await.0, "a digest nobody was shown");

    world.agree();
    let (trusted, said) = world.trusted(true).await;
    assert!(trusted);
    assert_eq!(
        world.starts().pop().unwrap(),
        ["serve", "--trust-workspace"]
    );
    assert!(
        said.contains("You agreed to this project's Muse files"),
        "{said}"
    );

    // Taken back, it is gone at the next start.
    let after = answer(&world.state, &world.project, None, 0).unwrap();
    assert_eq!(after.standing, Standing::Unasked);
    assert!(!world.trusted(true).await.0);
}

#[tokio::test]
async fn a_changed_byte_withdraws_trust_as_stale() {
    let Some(world) = World::start() else { return };
    world.agree();
    std::fs::write(world.project.join(".muse/hooks.json"), "{}").unwrap();
    write(world.project.join(".agents/skills/b/SKILL.md"), "new");
    std::fs::remove_file(world.project.join("AGENTS.md")).unwrap();
    let now = look(&world.state, &world.project).unwrap();
    assert_eq!(now.standing, Standing::Stale);
    assert_eq!(now.changed, [".muse/hooks.json"]);
    assert_eq!(now.added, [".agents/skills/b/SKILL.md"]);
    assert_eq!(now.removed, ["AGENTS.md"]);
    let (trusted, said) = world.trusted(true).await;
    assert!(!trusted);
    assert!(
        said.contains("cannot be read as, the ones you agreed to"),
        "{said}"
    );

    // The very bytes that were agreed to, and nothing else, stand again.
    std::fs::write(world.project.join(".muse/hooks.json"), "").unwrap();
    std::fs::remove_dir_all(world.project.join(".agents/skills/b")).unwrap();
    std::fs::write(world.project.join("AGENTS.md"), "").unwrap();
    assert!(world.trusted(true).await.0);

    // What cannot be read whole is not what was agreed to, whatever the rest says.
    std::os::unix::fs::symlink("/etc/hosts", world.project.join("CLAUDE.md")).unwrap();
    let blocked = look(&world.state, &world.project).unwrap();
    assert!(!blocked.agreeable && blocked.standing == Standing::Stale);
    let again = answer(
        &world.state,
        &world.project,
        Some(&blocked.read.digest),
        blocked.revision,
    );
    assert_eq!(again.unwrap_err().code, "not_agreeable");
    assert!(!world.trusted(true).await.0);
}

#[tokio::test]
async fn the_tervin_consent_does_not_grant_muse_trust() {
    let Some(world) = World::start() else { return };
    let root = std::fs::canonicalize(&world.project).unwrap();
    let digest = block_engine::workspace_dir::discover(&root).digest;
    let key = tervin_app::state::consent_key(&root);
    let revision = world.state.store.consent_read(&key).unwrap().1;
    answer_workspace_dir(&world.state, true, &digest, &key, revision).unwrap();
    let tervin = || tervin_app::state::read_consent(&world.state.store, &root, &digest);
    assert!(matches!(tervin(), tervin_app::state::Consent::Given { .. }));
    assert_eq!(
        look(&world.state, &root).unwrap().standing,
        Standing::Unasked
    );
    assert!(!world.trusted(true).await.0);

    // Nor the reverse: this answer, given and taken back, leaves that one where it was.
    world.agree();
    assert!(world.trusted(true).await.0);
    answer(&world.state, &root, None, 0).unwrap();
    assert!(matches!(tervin(), tervin_app::state::Consent::Given { .. }));
    answer_workspace_dir(&world.state, false, "", &key, 0).unwrap();
    world.agree();
    assert!(matches!(tervin(), tervin_app::state::Consent::Unasked));
}

#[tokio::test]
async fn a_declined_trust_launches_without_the_flag_and_says_untrusted() {
    let Some(world) = World::start() else { return };
    // Read and closed without agreeing, which is what declining is.
    look(&world.state, &world.project).unwrap();
    let (trusted, said) = world.trusted(true).await;
    assert!(!trusted);
    assert_eq!(world.starts(), [["serve"]]);
    assert!(
        said.contains(
            "workspace untrusted: you have not agreed to them. Muse's documentation says it then \
             does not load the project's own Muse skills, rules, hooks and MCP servers."
        ),
        "{said}"
    );
}

/// Neither a profile nor the window's general setting writer is a way round the sheet.
#[tokio::test]
async fn nothing_but_the_sheets_answer_passes_the_flag() {
    let Some(world) = World::start() else { return };
    let refused = world.launch("trusting", true).await.err().unwrap();
    assert!(refused.contains("`--trust-workspace`"), "{refused}");
    // Nor as an agent of another kind that runs Muse.
    let refused = world.launch("other", true).await.err().unwrap();
    assert!(refused.contains("`--trust-workspace`"), "{refused}");
    assert!(world.starts().is_empty(), "nothing was spawned");

    let root = std::fs::canonicalize(&world.project).unwrap();
    let key = format!(
        "{}{}",
        tervin_app::muse_trust::PREFIX,
        tervin_app::state::consent_key(&root)
    );
    let written = write_setting(&world.state.store, &key, "{}");
    assert_eq!(written.unwrap_err().code, "reserved_setting");
    // Nor does the `.tervin/` command take this key for one of its own.
    assert!(!tervin_app::state::is_consent_key(&key));
}

/// A sheet read before the answer was taken back in another window does not put it back.
#[test]
fn an_answer_taken_back_since_the_sheet_was_read_stands() {
    let Some(world) = World::start() else { return };
    let shown = look(&world.state, &world.project).unwrap();
    answer(&world.state, &world.project, None, 0).unwrap();
    let late = answer(
        &world.state,
        &world.project,
        Some(&shown.read.digest),
        shown.revision,
    );
    assert_eq!(late.unwrap_err().code, "consent_withdrawn");
    let now = look(&world.state, &world.project).unwrap();
    assert_eq!(now.standing, Standing::Unasked);
}

/// The bytes that count are those in the folder Muse starts in, on a start and on a resume.
#[tokio::test]
async fn a_threads_own_worktree_is_read_itself_and_again_at_resume() {
    let Some(world) = World::start() else { return };
    world.agree();
    let mut started = world.launch("muse", false).await.unwrap();
    let id: ThreadId = started.thread_id.clone();
    let worktree = started.placement.worktree().expect("its own").clone();
    let view = look(&world.state, &worktree.cwd).unwrap();
    assert_eq!(view.standing, Standing::Given);
    let project = std::fs::canonicalize(&world.project).unwrap();
    assert_eq!(view.through.as_deref(), project.to_str());

    // Recorded as registration records it, so it can be resumed.
    let mut thread = launched_thread(
        agent_runtime::muse::MuseRuntime::new().identity(),
        id.clone(),
        worktree.cwd.display().to_string(),
        "Tidy".into(),
        None,
    );
    thread.worktree = Some(worktree.path.display().to_string());
    thread.git_branch = Some(worktree.branch.clone());
    thread.launch = Some(started.launch.clone());
    world.state.store.upsert_thread(&thread).unwrap();
    let first = loop {
        let event = started.launched.events.recv().await.expect("an event");
        if matches!(
            event.payload,
            tervin_core::EventPayload::ThreadStarted { .. }
        ) {
            break event;
        }
    };
    assert!(keep_session_id(&world.state.store, &id, &first).unwrap());
    assert!(world.end(started.launched).await.0);

    let resume = || async {
        let resumed = tokio::time::timeout(LAUNCH, resume_thread_agent(&world.state, &id));
        let resumed = resumed.await.expect("the resume timed out");
        world
            .end(resumed.unwrap_or_else(|e| panic!("{}", e.message)).launched)
            .await
    };
    assert!(resume().await.0, "the same bytes");
    // Only the checkout changed: the project's own files are still the ones agreed to.
    std::fs::write(worktree.cwd.join(".mcp.json"), "{\"mcpServers\":{}}").unwrap();
    let (trusted, said) = resume().await;
    assert!(!trusted, "{said}");
    assert_eq!(
        look(&world.state, &world.project).unwrap().standing,
        Standing::Given
    );
    std::fs::write(worktree.cwd.join(".mcp.json"), "").unwrap();
    assert!(resume().await.0);

    // A session another folder's Thread also ran in: Muse opens the session's own folder.
    let mut other = thread.clone();
    other.id = ThreadId::new();
    other.cwd = world.home.path().display().to_string();
    other.resume_id = world
        .state
        .store
        .get_thread(&id)
        .unwrap()
        .unwrap()
        .resume_id;
    world.state.store.upsert_thread(&other).unwrap();
    let (trusted, said) = resume().await;
    assert!(!trusted);
    assert!(
        said.contains("no record that this session ran in this folder"),
        "{said}"
    );

    // Taking it back from the checkout's sheet is a no for the checkout.
    answer(&world.state, &worktree.cwd, None, 0).unwrap();
    let after = look(&world.state, &worktree.cwd).unwrap();
    assert_eq!(after.standing, Standing::Unasked);
}

/// A checkout Tervin cut stands on its project's answer only while git says it is one.
#[tokio::test]
async fn another_repository_where_a_checkout_was_has_no_part_in_the_projects_answer() {
    let Some(world) = World::start() else { return };
    world.agree();
    let started = world.launch("muse", false).await.unwrap();
    let id = started.thread_id.clone();
    let worktree = started.placement.worktree().expect("its own").clone();
    let mut thread = launched_thread(
        agent_runtime::muse::MuseRuntime::new().identity(),
        id,
        worktree.cwd.display().to_string(),
        "Tidy".into(),
        None,
    );
    thread.worktree = Some(worktree.path.display().to_string());
    thread.launch = Some(started.launch.clone());
    world.state.store.upsert_thread(&thread).unwrap();
    world.end(started.launched).await;
    let standing = || look(&world.state, &worktree.cwd).unwrap().standing;
    assert_eq!(standing(), Standing::Given);

    std::fs::remove_file(worktree.path.join(".git")).unwrap();
    git(&worktree.path, &["init", "-q", "-b", "main"]);
    assert_eq!(standing(), Standing::Unasked);
}

/// An answer to a checkout's own files and the project's to its files are two answers.
#[tokio::test]
async fn a_checkouts_own_answer_is_given_and_taken_back_without_the_projects() {
    let Some(world) = World::start() else { return };
    world.agree();
    let started = world.launch("muse", false).await.unwrap();
    let worktree = started.placement.worktree().expect("its own").clone();
    let at = std::fs::canonicalize(&worktree.cwd).unwrap();
    world
        .state
        .worktrees
        .write()
        .insert(started.thread_id.clone(), worktree);
    std::fs::write(at.join("AGENTS.md"), "its own").unwrap();
    let sheet = || look(&world.state, &at).unwrap();
    let shown = sheet();
    assert_eq!(shown.standing, Standing::Stale);
    let agree = |to: &tervin_app::muse_trust::MuseTrust| {
        answer(&world.state, &at, Some(&to.read.digest), to.revision)
    };

    // The project's answer taken back while this sheet was open is an answer it did not show.
    answer(&world.state, &world.project, None, 0).unwrap();
    assert_eq!(agree(&shown).unwrap_err().code, "consent_withdrawn");

    world.agree();
    assert_eq!(agree(&sheet()).unwrap().standing, Standing::Given);
    answer(&world.state, &at, None, 0).unwrap();
    assert_ne!(sheet().standing, Standing::Given);
    let project = look(&world.state, &world.project).unwrap();
    assert_eq!(project.standing, Standing::Given, "the project's stands");
    world.end(started.launched).await;
}

/// The sheet named one folder, and its path leads to another by the time of the answer.
#[test]
fn an_answer_is_kept_for_the_folder_the_sheet_named_and_no_other() {
    let Some(world) = World::start() else { return };
    let shown = look(&world.state, &world.project).unwrap();
    let other = world.project.with_file_name("other");
    std::fs::rename(&world.project, &other).unwrap();
    std::os::unix::fs::symlink(&other, &world.project).unwrap();
    let refused = answer(
        &world.state,
        Path::new(&shown.root),
        Some(&shown.read.digest),
        shown.revision,
    );
    assert_eq!(refused.unwrap_err().code, "folder_moved");
    let now = look(&world.state, &other).unwrap();
    assert_eq!(now.standing, Standing::Unasked);
}
