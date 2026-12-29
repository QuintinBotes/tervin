//! A Task handed from one Thread to the next (spec 012 US4, SC-001), over a real Git repository, a
//! real board and Ledger, and a real ACP agent on a real pipe.
//!
//! What is not here: `launch_prepared`, which needs a window's application. `Fixture::launch`
//! stands where it does, around the same `attempt_launch`, and hands the prompt to the same
//! `send_task_handoff`.

mod throwaway_home;

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex, MutexGuard};

use agent_runtime::profile::AgentProfile;
use agent_runtime::runtime::AgentSession;
use tervin_app::commands::{self, CommandError, HandoffSent};
use tervin_app::state::{AppState, ThreadRuntime};
use tervin_app::work::{
    self, arena, attempt_launch, create_task, launch_error, launch_isolation, prepare_launch,
    project_key, LaunchDraft, LaunchPurpose, PreparedLaunch, TaskDraft,
};
use tervin_core::thread::Thread;
use tervin_core::{EventPayload, RoleId, TervinEvent, ThreadId, ToolKind};
use tervin_work::{Task, TaskStatus};

/// `HOME` is process-wide and names the databases, so one test has it at a time.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

/// An ACP agent that writes each prompt it is sent to `argv[1]`, one JSON line each.
const AGENT: &str = r#"
import json, sys
for line in sys.stdin:
    msg = json.loads(line)
    method = msg.get("method")
    result = {}
    if method == "initialize":
        result = {"protocolVersion": 1, "agentCapabilities": {}, "authMethods": []}
    elif method == "session/new":
        result = {"sessionId": "s1"}
    elif method == "session/prompt":
        with open(sys.argv[1], "a") as f:
            f.write(json.dumps(msg["params"]["prompt"]) + "\n")
        result = {"stopReason": "end_turn"}
    if "id" in msg:
        print(json.dumps({"jsonrpc": "2.0", "id": msg["id"], "result": result}), flush=True)
"#;

struct Fixture {
    _home: throwaway_home::ThrowawayHome,
    repo: tempfile::TempDir,
    state: Arc<AppState>,
    agents: tokio::runtime::Runtime,
    received: PathBuf,
}

type Launched = (ThreadId, Task, Option<HandoffSent>);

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
        std::fs::write(&script, AGENT).unwrap();
        let received = home.path().join("received.jsonl");
        state.agents.write().add_acp_agent(
            agent_runtime::acp::AcpAgentSpec {
                runtime_id: "test-acp".into(),
                display_name: "Test ACP agent".into(),
                binary: python.clone(),
                args: vec![script.display().to_string(), received.display().to_string()],
                note: String::new(),
                install_hint: String::new(),
            },
            state.arbiter(),
        );
        let profile: AgentProfile = serde_json::from_value(serde_json::json!({
            "id": "acp", "name": "ACP agent", "runtime_id": "test-acp",
            "binary": python, "model": "m1",
        }))
        .unwrap();
        state.profiles.write().profiles = vec![profile];
        let f = Self {
            _home: home,
            repo: tempfile::tempdir().unwrap(),
            state,
            agents: tokio::runtime::Runtime::new().unwrap(),
            received,
        };
        *f.state.project_root.lock() = f.root();
        let root = f.root();
        git(&root, &["init", "-b", "main"]);
        git(&root, &["config", "user.name", "Ada Owner"]);
        git(&root, &["config", "user.email", "ada@localhost"]);
        git(&root, &["config", "commit.gpgsign", "false"]);
        commit(&root, "file", "first");
        Some(f)
    }

    fn root(&self) -> PathBuf {
        self.repo.path().canonicalize().unwrap()
    }

    fn role(&self, name: &str, tools: &[ToolKind], rules: &[&str]) -> RoleId {
        let now = tervin_core::now();
        let role = tervin_work::Role {
            id: RoleId::new(),
            project_root: project_key(&self.root()),
            name: name.into(),
            colour: "#3CC9A7".into(),
            glyph: None,
            default_mode: tervin_work::ExecutionMode::SingleAgent,
            instructions: format!("You are the {name}."),
            handoff_rules: rules.iter().map(|r| r.to_string()).collect(),
            subagent_policy: String::new(),
            tools: tools.iter().copied().collect(),
            permission: tervin_core::PermissionLevel::AsRules,
            skills: Vec::new(),
            created_at: now,
            updated_at: now,
        };
        self.state.work.save_role(&role).unwrap();
        role.id
    }

    /// A Task a Coder was launched on, whose rule hands it to the Reviewer, and who committed.
    fn made(&self) -> Launched {
        self.role("Reviewer", &[ToolKind::Read, ToolKind::Shell], &[]);
        let coder = self.role("Coder", &ToolKind::ALL, &["to Reviewer when tests pass"]);
        let task = create_task(
            &self.state.work,
            &project_key(&self.root()),
            &TaskDraft {
                spec_id: None,
                title: "Fix the parser".into(),
                body: String::new(),
                role_id: Some(coder.to_string()),
                execution_mode: None,
                isolation: None,
            },
        )
        .unwrap()
        .task;
        let made = self
            .launch(self.preview(&task, LaunchPurpose::Work).unwrap())
            .unwrap();
        commit(&worktree(&made.1), "parser", "fixed");
        made
    }

    fn preview(&self, task: &Task, purpose: LaunchPurpose) -> Result<PreparedLaunch, CommandError> {
        let draft = LaunchDraft {
            task_id: task.id.to_string(),
            purpose,
            ..Default::default()
        };
        prepare_launch(&self.state, &self.root(), &draft)
    }

    fn handoff(&self, task: &Task) -> PreparedLaunch {
        self.preview(task, LaunchPurpose::Handoff).unwrap()
    }

    /// Why the launch of a handoff is refused, which the preview says and the press repeats.
    fn refused(&self, task: &Task) -> String {
        let prepared = self.handoff(task);
        let said = prepared.view.launch_unmet.clone().expect("not refused");
        let before = self.stored(task);
        assert_eq!(self.launch(prepared).unwrap_err().message, said);
        assert_eq!(
            self.stored(task),
            before,
            "a refused handoff moved the Task"
        );
        said
    }

    /// Register a session of the test's own as `thread`, working in `cwd`.
    fn register(&self, thread: &ThreadId, session: Arc<dyn AgentSession>, cwd: PathBuf) {
        let identity = self.state.agents.read().get("test-acp").unwrap().identity();
        let runtime = ThreadRuntime {
            session,
            profile_id: "acp".into(),
            runtime_id: "test-acp".into(),
            identity,
            placement: commands::ThreadPlacement::Shared {
                path: cwd,
                reason: "fixture".into(),
            },
            task_hold: None,
        };
        self.state.threads.write().insert(thread.clone(), runtime);
    }

    fn stored(&self, task: &Task) -> Task {
        self.state.work.task(&task.id).unwrap().unwrap()
    }

    /// `launch_prepared` without its window: start the agent, register its Thread, and send a
    /// handoff's prompt.
    fn launch(&self, prepared: PreparedLaunch) -> Result<Launched, CommandError> {
        let runtime = self.state.agents.read().get("test-acp").unwrap();
        self.launch_with(prepared, |config| {
            self.agents
                .block_on(runtime.launch(config))
                .map_err(launch_error)
        })
    }

    fn launch_with(
        &self,
        prepared: PreparedLaunch,
        start: impl FnOnce(
            agent_runtime::runtime::LaunchConfig,
        ) -> Result<agent_runtime::runtime::LaunchedSession, CommandError>,
    ) -> Result<Launched, CommandError> {
        let runtime = self.state.agents.read().get("test-acp").unwrap();
        let id = prepared.thread_id.clone();
        let handing = prepared.view.purpose_note.is_some();
        let attempt = attempt_launch(
            &self.state.work,
            &self.state.store,
            &self.state.git,
            &prepared,
            &runtime.launch_options(),
            &launch_isolation(&self.state, &self.root()),
            |config| {
                assert_eq!(config.prompt.is_none(), handing);
                start(config)
            },
        )?;
        assert_eq!(attempt.problem, None);
        let session: Arc<dyn AgentSession> = attempt.launched.session.into();
        let mut thread = Thread::new(runtime.identity(), "/tmp", "Fix the parser");
        thread.id = id.clone();
        self.state.store.upsert_thread(&thread).unwrap();
        self.record(
            &id,
            EventPayload::UserPrompted {
                text: "Fix the parser, please.".into(),
                attached: None,
            },
        );
        self.register(&id, session, PathBuf::from("/tmp"));
        let sent = attempt.handoff.map(|(packet, text)| {
            self.agents
                .block_on(commands::send_task_handoff(
                    &self.state,
                    &packet,
                    text,
                    &id,
                    |receipt| {
                        assert!(matches!(
                            receipt.payload,
                            EventPayload::HandoffReceived { .. }
                        ))
                    },
                ))
                .unwrap()
        });
        Ok((id, attempt.task, sent))
    }

    fn record(&self, thread: &ThreadId, payload: EventPayload) {
        let event = TervinEvent::new(tervin_core::thread::AgentIdentity::tervin(), "row", payload)
            .with_thread(thread.clone());
        self.state.store.append_event(&event, None).unwrap();
    }

    fn stop(&self, thread: &ThreadId) {
        let held = self.state.threads.write().remove(thread).unwrap();
        self.agents
            .block_on(held.session.shutdown_and_wait())
            .unwrap();
    }

    /// The text of every prompt an agent here was sent, once there are `n`.
    fn received(&self, n: usize) -> Vec<String> {
        for _ in 0..400 {
            let text = std::fs::read_to_string(&self.received).unwrap_or_default();
            if text.ends_with('\n') && text.lines().count() >= n {
                return text
                    .lines()
                    .map(|line| {
                        let blocks: serde_json::Value = serde_json::from_str(line).unwrap();
                        assert_eq!(blocks.as_array().unwrap().len(), 1, "{blocks}");
                        blocks[0]["text"].as_str().unwrap().to_string()
                    })
                    .collect();
            }
            std::thread::sleep(std::time::Duration::from_millis(25));
        }
        panic!("{n} prompts never arrived");
    }

    fn intents(&self) -> Vec<serde_json::Value> {
        let runs = self.state.store.recent_runs(50).unwrap();
        runs.iter()
            .map(|r| serde_json::from_str(&r.run.intent).unwrap_or_default())
            .collect()
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let held: Vec<_> = self.state.threads.write().drain().collect();
        for (_, thread) in held {
            let _ = self.agents.block_on(thread.session.shutdown());
        }
    }
}

fn git(at: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .current_dir(at)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_SYSTEM", "/dev/null")
        .args(args)
        .output()
        .unwrap();
    assert!(out.status.success(), "git {args:?}: {out:?}");
    String::from_utf8(out.stdout).unwrap().trim().to_string()
}

fn commit(at: &Path, file: &str, text: &str) {
    std::fs::write(at.join(file), text).unwrap();
    git(at, &["add", file]);
    git(at, &["commit", "-m", text]);
}

fn worktree(task: &Task) -> PathBuf {
    PathBuf::from(task.worktree.as_deref().unwrap())
}

/// The port is the one line a launch fills in after the preview.
fn but_the_port(prompt: &str) -> String {
    let kept = prompt.lines().filter(|l| !l.starts_with("Port:"));
    kept.collect::<Vec<_>>().join("\n")
}

#[test]
fn a_handoff_starts_the_receiver_on_the_makers_commit_with_the_packet_the_person_read() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let (maker, task, _) = f.made();

    // The owner's decision (012 T039): a press never stops a live maker.
    assert_eq!(
        f.refused(&task),
        "Coder's Thread is still running on this Task. Stop it or wait for it to end."
    );
    f.stop(&maker);

    // The receiver starts from the maker's last commit, so work outside it is said, not lost.
    std::fs::write(worktree(&task).join("notes"), "not committed").unwrap();
    let said = f.refused(&task);
    assert!(said.contains("uncommitted changes in 1 file"), "{said}");
    commit(&worktree(&task), "notes", "committed");

    let tip = git(&worktree(&task), &["rev-parse", "HEAD"]);
    let prepared = f.handoff(&task);
    let view = &prepared.view;
    assert_eq!(view.launch_unmet, None);
    assert_eq!(
        view.branch,
        format!("task/{}-reviewer", task.key.to_lowercase())
    );
    assert_eq!(view.base_sha, tip);
    assert!(
        view.prompt.contains("Fix the parser, please."),
        "{}",
        view.prompt
    );
    assert!(view.prompt.contains(maker.as_str()), "{}", view.prompt);
    let shown = view.prompt.clone();
    // Read again, as every change to the form does, the packet is the one already on screen,
    // although its own text says when it was built and that was a second or more ago.
    f.state.launches.remember(prepared);
    std::thread::sleep(std::time::Duration::from_millis(1_100));
    let prepared = f.handoff(&task);
    assert_eq!(prepared.view.prompt, shown);
    // Unless the Thread's record says something else by then.
    assert!(shown.contains("still working"), "{shown}");
    f.record(
        &maker,
        EventPayload::ThreadCompleted {
            result: None,
            duration_ms: None,
            cost: None,
        },
    );
    let moved = f.handoff(&task).view.prompt;
    assert!(!moved.contains("still working"), "{moved}");

    let (receiver, handed, sent) = f.launch(prepared).unwrap();
    assert!(sent.unwrap().handed_over);
    let prompts = f.received(2);
    assert_eq!(prompts.len(), 2, "the receiver was prompted more than once");
    assert_eq!(but_the_port(&prompts[1]), but_the_port(&shown));

    assert_eq!(handed.thread_id.as_ref(), Some(&receiver));
    assert_eq!(handed.status, TaskStatus::InProgress);
    assert_eq!(
        handed.branch,
        Some(format!("task/{}-reviewer", task.key.to_lowercase()))
    );
    assert_eq!(git(&worktree(&handed), &["rev-parse", "HEAD"]), tip);
    let role = f
        .state
        .work
        .role(&project_key(&f.root()), handed.role_id.as_ref().unwrap())
        .unwrap();
    assert_eq!(role.unwrap().name, "Reviewer");
    assert!(
        worktree(&task).is_dir(),
        "the maker's worktree was taken away"
    );

    let sha = tervin_app::handoff_snapshots::sha256_hex(&prompts[1]);
    // A Run outlives its Threads, so it holds no copy of the packet.
    let said = f
        .intents()
        .iter()
        .map(ToString::to_string)
        .collect::<String>();
    assert!(said.contains("Fix the parser"), "{said}");
    assert!(!said.contains("Worked on by"), "{said}");
    let intents = f.intents();
    let runs: Vec<_> = intents.iter().filter(|i| i["kind"] == "handoff").collect();
    assert_eq!(runs.len(), 1, "{intents:?}");
    assert_eq!(runs[0]["from_thread"], maker.as_str());
    assert_eq!(runs[0]["to_thread"], receiver.as_str());
    assert_eq!(runs[0]["bundle_sha256"], sha);
    let launch = intents.iter().find(|i| i["purpose"] == "handoff").unwrap();
    assert_eq!(launch["bundle_sha256"], sha);

    let events = f.state.store.thread_events(&receiver, 50).unwrap();
    let receipts = events
        .iter()
        .filter(|e| matches!(&e.payload, EventPayload::HandoffReceived { from_thread: Some(from), .. } if from == &maker));
    assert_eq!(receipts.count(), 1);
}

#[test]
fn a_handoff_whose_agent_never_started_leaves_the_task_with_its_maker() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let (maker, task, _) = f.made();
    f.stop(&maker);
    let before = f.stored(&task);
    let refused = f
        .launch_with(f.handoff(&task), |_| {
            Err(CommandError {
                code: "launch".into(),
                message: "the agent could not start".into(),
            })
        })
        .unwrap_err();
    assert!(
        refused.message.contains("could not start"),
        "{}",
        refused.message
    );
    let after = f.stored(&task);
    assert_eq!(after.thread_id, Some(maker));
    assert_eq!(
        (after.branch, after.worktree, after.port),
        (before.branch, before.worktree, before.port)
    );
}

#[test]
fn a_handoff_built_from_a_forgotten_thread_is_not_launched() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let (maker, task, _) = f.made();
    f.stop(&maker);
    let (prepared, held) = (f.handoff(&task), f.handoff(&task));
    let forgotten = f
        .state
        .handoff_snapshots
        .forget_thread(&f.state.store, &maker)
        .unwrap();
    assert!(forgotten > 0);
    let refused = f.launch(prepared).unwrap_err();
    assert_eq!(refused.code, "stale_preview", "{}", refused.message);
    assert_eq!(f.stored(&task).thread_id, Some(maker.clone()));
    // A preview still held is dropped with the Thread its packet is of.
    let submit = LaunchDraft {
        task_id: task.id.to_string(),
        purpose: LaunchPurpose::Handoff,
        preview_id: Some(held.view.preview_id.clone()),
        ..Default::default()
    };
    f.state.launches.remember(held);
    f.state.launches.forget_packets(&f.state.store);
    let gone = f.state.launches.take(&submit, &f.root()).err().unwrap();
    assert!(gone.message.contains("expired"), "{}", gone.message);
    // Nor is a new one previewed from a record that is gone.
    assert!(f.preview(&task, LaunchPurpose::Handoff).is_err());
}

#[test]
fn a_reviewers_handoff_carries_what_it_was_handed() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let (maker, task, _) = f.made();
    f.stop(&maker);
    let (reviewer, handed, _) = f.launch(f.handoff(&task)).unwrap();
    f.stop(&reviewer);
    // The Reviewer names no rule, so the person picks who is next; here, no Role.
    let next = f.handoff(&handed);
    assert_eq!(next.view.launch_unmet, None);
    assert_eq!(
        next.view.branch,
        format!("task/{}-handoff", task.key.to_lowercase())
    );
    let (third, last, _) = f.launch(next).unwrap();
    assert_eq!(last.thread_id, Some(third));
    assert!(f.received(3)[2].contains(reviewer.as_str()));
}

#[test]
fn work_outside_the_branchs_last_commit_is_said_wherever_it_is() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let (maker, task, _) = f.made();
    f.stop(&maker);
    let at = worktree(&task);

    // In a submodule, where a status of the checkout never looks.
    let library = tempfile::tempdir().unwrap();
    git(library.path(), &["init", "-b", "main"]);
    git(library.path(), &["config", "user.name", "Ada Owner"]);
    git(library.path(), &["config", "user.email", "ada@localhost"]);
    commit(library.path(), "lib", "first");
    let from = library.path().display().to_string();
    let add = [
        "-c",
        "protocol.file.allow=always",
        "submodule",
        "add",
        &from,
        "library",
    ];
    git(&at, &add);
    git(&at, &["commit", "-m", "with a library"]);
    assert_eq!(f.handoff(&task).view.launch_unmet, None);
    std::fs::write(at.join("library/lib"), "edited").unwrap();
    let said = f.refused(&task);
    assert!(said.contains("uncommitted changes in 1 file"), "{said}");
    git(&at.join("library"), &["checkout", "--", "lib"]);
    assert_eq!(f.handoff(&task).view.launch_unmet, None);

    // In a checkout a person moved: Git will not move one with a submodule, so its directory is
    // renamed and Git told where it went.
    std::fs::write(at.join("notes"), "not committed").unwrap();
    let moved = f
        .repo
        .path()
        .canonicalize()
        .unwrap()
        .with_extension("moved");
    std::fs::rename(&at, &moved).unwrap();
    git(&f.root(), &["worktree", "repair", moved.to_str().unwrap()]);
    let said = f.refused(&task);
    assert!(said.contains(moved.to_str().unwrap()), "{said}");

    // Gone from disk, there is nothing to leave behind.
    std::fs::remove_dir_all(&moved).unwrap();
    assert_eq!(f.handoff(&task).view.launch_unmet, None);
}

/// A session whose stream has closed: it takes no prompt, and its process may not have ended.
struct Closed {
    exited: bool,
    asked: std::sync::atomic::AtomicBool,
}

#[async_trait::async_trait]
impl AgentSession for Closed {
    async fn send_input(
        &self,
        _: String,
        _: Vec<agent_runtime::runtime::Attachment>,
    ) -> agent_runtime::runtime::Result<agent_runtime::runtime::Sent> {
        unreachable!()
    }
    async fn interrupt(&self) -> agent_runtime::runtime::Result<()> {
        Ok(())
    }
    async fn set_permission_mode(&self, _: &str) -> agent_runtime::runtime::Result<()> {
        Ok(())
    }
    fn session_metadata(&self) -> agent_runtime::runtime::SessionMetadata {
        agent_runtime::runtime::SessionMetadata::default()
    }
    fn permissions(&self) -> agent_runtime::runtime::PermissionState {
        unreachable!()
    }
    fn diagnostics(&self) -> Vec<agent_runtime::runtime::RuntimeDiagnostic> {
        Vec::new()
    }
    fn capabilities(&self) -> tervin_core::Capabilities {
        tervin_core::Capabilities::unknown(tervin_core::Tier::Structured)
    }
    fn is_running(&self) -> bool {
        false
    }
    async fn shutdown(&self) -> agent_runtime::runtime::Result<()> {
        self.shutdown_and_wait().await
    }
    async fn shutdown_and_wait(&self) -> agent_runtime::runtime::Result<()> {
        self.asked.store(true, std::sync::atomic::Ordering::SeqCst);
        if self.exited {
            return Ok(());
        }
        Err(agent_runtime::runtime::RuntimeError::Io(
            std::io::Error::other("the process is still there"),
        ))
    }
}

#[test]
fn a_task_leaves_its_maker_only_once_every_process_in_the_checkout_is_confirmed_gone() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let (maker, task, _) = f.made();
    f.stop(&maker);
    let closed = |exited| {
        Arc::new(Closed {
            exited,
            asked: Default::default(),
        })
    };
    let confirm = |prepared: &PreparedLaunch| {
        f.agents
            .block_on(tervin_app::work::confirm_maker_ended(&f.state, prepared))
    };
    let elsewhere = closed(false);
    f.register(&ThreadId::new(), elsewhere.clone(), f.root());

    f.register(&maker, closed(false), worktree(&task));
    let prepared = f.handoff(&task);
    let refused = confirm(&prepared).unwrap_err();
    assert!(
        refused.message.contains("still there"),
        "{}",
        refused.message
    );
    assert!(f.state.threads.read().contains_key(&maker));
    f.register(&maker, closed(true), worktree(&task));
    confirm(&prepared).unwrap();
    assert!(!f.state.threads.read().contains_key(&maker));
    let asked = elsewhere.asked.load(std::sync::atomic::Ordering::SeqCst);
    assert!(!asked, "a Thread of other work was stopped");

    // The maker's session, continued under another id in the same checkout.
    let runtime = f.state.agents.read().get("test-acp").unwrap();
    let config = agent_runtime::runtime::LaunchConfig::new(ThreadId::new(), "/tmp".to_string());
    let live = f.agents.block_on(runtime.launch(config)).unwrap();
    f.register(&ThreadId::new(), live.session.into(), worktree(&task));
    let said = f.refused(&task);
    assert_eq!(
        said,
        "Another Thread is running in Coder's worktree. Stop it or wait for it to end."
    );
}

#[test]
fn a_task_is_not_handed_on_while_its_makers_session_goes_on_in_another_worktree() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let (maker, task, _) = f.made();
    f.stop(&maker);
    assert_eq!(f.handoff(&task).view.launch_unmet, None);
    let continued = f.goes_on_beside(&task);
    assert_eq!(f.refused(&task), ANOTHER_RUNS);
    f.stop(&continued);
    assert_eq!(f.handoff(&task).view.launch_unmet, None);

    // Its stream closed and its process still there: the press sees it end first, or refuses.
    let confirm = || {
        let prepared = f.handoff(&task);
        f.agents
            .block_on(work::confirm_maker_ended(&f.state, &prepared))
    };
    f.register(&continued, closed(false), f.root());
    f.on_task(&continued, &task);
    let refused = confirm().unwrap_err();
    assert!(
        refused.message.contains("still there"),
        "{}",
        refused.message
    );
    f.register(&continued, closed(true), f.root());
    f.on_task(&continued, &task);
    confirm().unwrap();
    assert!(!f.state.threads.read().contains_key(&continued));
}

const ANOTHER_RUNS: &str =
    "Another Thread is still running on this Task. Stop it or wait for it to end.";

fn closed(exited: bool) -> Arc<Closed> {
    Arc::new(Closed {
        exited,
        asked: Default::default(),
    })
}

impl Fixture {
    /// Hold `task` under a registered Thread, as registration holds a session it continued to the
    /// Task that session was launched for.
    fn on_task(&self, thread: &ThreadId, task: &Task) {
        let hold = work::hold_task(&self.state.work, &task.id).unwrap();
        let mut threads = self.state.threads.write();
        threads.get_mut(thread).unwrap().task_hold = Some(hold);
    }

    /// A live session of `task` gone on with as a new Thread, in a directory of its own.
    fn goes_on_beside(&self, task: &Task) -> ThreadId {
        let runtime = self.state.agents.read().get("test-acp").unwrap();
        let id = ThreadId::new();
        let config = agent_runtime::runtime::LaunchConfig::new(id.clone(), "/tmp".to_string());
        let live = self.agents.block_on(runtime.launch(config)).unwrap();
        self.register(&id, live.session.into(), self.root());
        self.on_task(&id, task);
        id
    }

    fn sends_back(&self, task: &Task) -> Result<Task, CommandError> {
        let project = project_key(&self.root());
        if self.stored(task).status != TaskStatus::InReview {
            let review = TaskStatus::InReview;
            work::move_task(&self.state.work, &project, &task.id, review, None).unwrap();
        }
        let host = work::VerdictHost {
            board: self.state.work.clone(),
            git: self.state.git.clone(),
            root: self.root(),
            threads: &self.state.threads,
            worktrees: &self.state.worktrees,
            serial: &self.state.verdicts,
            containers: &self.state.containers,
            orbit: self.root().join("orbit"),
        };
        let back = tervin_core::Verdict::SendBack;
        self.agents.block_on(work::give_verdict(
            host,
            &task.id,
            None,
            back,
            Some("Again."),
        ))
    }
}

#[test]
fn a_task_sent_back_is_not_launched_beside_a_session_of_it_that_went_on() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let (maker, task, _) = f.made();
    f.stop(&maker);
    let went_on = ThreadId::new();
    f.register(&went_on, closed(false), f.root());
    f.on_task(&went_on, &task);
    let refused = f.sends_back(&task).unwrap_err();
    assert_eq!(refused.code, "verdict_stop", "{}", refused.message);
    assert_eq!(f.stored(&task).thread_id.as_ref(), Some(&maker));
    f.register(&went_on, closed(true), f.root());
    f.on_task(&went_on, &task);
    f.sends_back(&task).unwrap();
    assert!(!f.state.threads.read().contains_key(&went_on));
    let freed = f.stored(&task);
    assert_eq!(freed.thread_id, None);

    // Nobody holds it now, so a session of it may go on, and then no other is started beside it.
    let next = f.preview(&freed, LaunchPurpose::Work).unwrap();
    assert_eq!(next.view.launch_unmet, None);
    let went_on = f.goes_on_beside(&freed);
    assert_eq!(f.launch(next).unwrap_err().message, ANOTHER_RUNS);
    let next = f.preview(&freed, LaunchPurpose::Work).unwrap();
    assert_eq!(next.view.launch_unmet.as_deref(), Some(ANOTHER_RUNS));
    f.stop(&went_on);
    let next = f.preview(&freed, LaunchPurpose::Work).unwrap();
    f.launch(next).unwrap();
}

#[test]
fn a_task_is_not_launched_on_a_host_beside_a_session_of_it_that_went_on() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let (maker, task, _) = f.made();
    f.stop(&maker);
    f.sends_back(&task).unwrap();
    let freed = f.stored(&task);
    let on_host = || {
        let mut next = f.preview(&freed, LaunchPurpose::Work).unwrap();
        next.view.launch_unmet = None;
        // An alias no ssh config names, so a launch past the check stops at the missing host key.
        next.view.host = Some(tervin_app::remote::HostPreview {
            alias: "tervin-no-such-host".into(),
            repo: "/srv/repo".into(),
            worktree: "/srv/repo/.git/tervin-worktrees/t".into(),
            session: "tervin-t".into(),
            command_line: String::new(),
            stdin: String::new(),
            crosses: Vec::new(),
            capability: tervin_core::CapabilityLevel::Supported,
        });
        let ssh = tervin_app::remote::Ssh {
            config: Some("/dev/null".into()),
            ..Default::default()
        };
        f.agents
            .block_on(work::launch_on_host(f.state.clone(), next, ssh))
            .unwrap_err()
    };
    let went_on = f.goes_on_beside(&freed);
    assert_eq!(on_host().message, ANOTHER_RUNS);
    f.stop(&went_on);
    assert_eq!(on_host().code, "host_key_unread");
}

/// A runtime's answer to a launch that failed and whose process it did not see end.
fn unseen() -> CommandError {
    launch_error(agent_runtime::runtime::RuntimeError::ProcessUnconfirmed {
        cause: "the agent did not answer".into(),
        why: "its supervisor ended".into(),
    })
}

#[test]
fn a_launch_whose_process_cannot_be_seen_to_end_keeps_the_task() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let (maker, task, _) = f.made();
    f.stop(&maker);
    let prepared = f.handoff(&task);
    let (receiver, at) = (prepared.thread_id.clone(), prepared.view.worktree.clone());
    let branch = prepared.view.branch.clone();
    let refused = f.launch_with(prepared, |_| Err(unseen())).unwrap_err();
    assert_eq!(refused.code, work::PROCESS_UNCONFIRMED);
    for said in ["could not be confirmed ended", &at, "send it back"] {
        assert!(refused.message.contains(said), "{}", refused.message);
    }
    // It may still be writing there, so the Task is not its maker's and nothing is taken away.
    let after = f.stored(&task);
    assert_eq!(after.thread_id.as_ref(), Some(&receiver));
    assert_eq!(after.worktree.as_ref(), Some(&at));
    assert!(Path::new(&at).is_dir(), "its worktree was removed");
    git(&f.root(), &["rev-parse", "--verify", &branch]);

    // The way out the sentence names.
    f.sends_back(&task).unwrap();
    let freed = f.stored(&task);
    let next = ThreadId::new();
    f.state
        .work
        .claim_task_launch(&freed, &[], None, &next, None)
        .expect("the Task takes a launch again");
}

#[test]
fn a_lane_whose_process_cannot_be_seen_to_end_keeps_the_task_from_its_maker() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let (maker, task, _) = f.made();
    f.stop(&maker);
    let (held, lanes) = f.reserve(f.arena(&task));
    let first = lanes[0].thread_id.clone();
    let refused = f
        .agents
        .block_on(arena::launch_lanes(
            &f.state.work,
            &f.state.verdicts,
            lanes,
            |_| false,
            |lane| {
                let mut failed = unseen();
                if lane.thread_id != first {
                    failed.code = "launch".into();
                }
                let failed = f.launch_with(lane, |_| Err(failed)).unwrap_err();
                async { Err(failed) }
            },
        ))
        .unwrap_err();
    assert!(
        refused.message.contains("could not be confirmed ended"),
        "{}",
        refused.message
    );
    assert!(!refused.message.contains("No lane started"));
    assert!(refused.message.contains("pick another lane or reject it"));
    // Nor by what settles an arena its Tervin did not live to answer.
    drop(held);
    arena::settle_abandoned(&f.state.work);
    assert_eq!(f.stored(&task).thread_id, None, "given back to its maker");
    let arena = f.state.work.arena(&task.id).unwrap().unwrap();
    assert_eq!(arena.closed_at, None);
    assert_eq!(
        arena.lanes.iter().map(|l| l.outcome).collect::<Vec<_>>(),
        [
            tervin_work::LaneOutcome::Claimed,
            tervin_work::LaneOutcome::Failed
        ]
    );
}

#[test]
fn a_handoff_in_the_ledger_with_no_receipt_gets_it_at_the_next_start() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let (maker, task, _) = f.made();
    f.stop(&maker);
    let (receiver, _, _) = f.launch(f.handoff(&task)).unwrap();
    f.stop(&receiver);
    let receipts = |state: &AppState| -> Vec<TervinEvent> {
        let events = state.store.thread_events(&receiver, 50).unwrap();
        let received = |e: &TervinEvent| matches!(e.payload, EventPayload::HandoffReceived { .. });
        events.into_iter().filter(received).collect()
    };
    let payload = |e: &TervinEvent| serde_json::to_value(&e.payload).unwrap();
    let written = receipts(&f.state);
    assert_eq!(written.len(), 1);

    // A Tervin that ended between the two writes left the Run and no receipt.
    let database = rusqlite::Connection::open(tervin_core::paths::workspace_db()).unwrap();
    let lose = || {
        let id = written[0].id.as_str();
        assert_eq!(
            database
                .execute("DELETE FROM events WHERE id = ?1", [id])
                .unwrap(),
            1
        );
    };
    lose();
    // What a command printed or was typed as is not the host's word for a handoff.
    let runs = f.state.store.recent_runs(50).unwrap();
    let mut typed = runs
        .iter()
        .find(|r| r.run.intent.contains(r#""kind":"handoff""#))
        .expect("the handoff's Run")
        .run
        .clone();
    let mut other: serde_json::Value = serde_json::from_str(&typed.intent).unwrap();
    other["prompt_event_id"] = "evt_typed".into();
    typed.id = tervin_core::RunId::new();
    typed.intent = other.to_string();
    typed.block_id = Some(tervin_core::BlockId::new());
    f.state.store.append_run(&typed).unwrap();

    for start in ["the next start", "the one after it"] {
        let state = AppState::new().expect("the state");
        let restored = receipts(&state);
        assert_eq!(restored.len(), 1, "{start}");
        assert_eq!(restored[0].id, written[0].id, "{start}");
        assert_eq!(payload(&restored[0]), payload(&written[0]), "{start}");
        assert_eq!(restored[0].agent, written[0].agent, "{start}");
        let ledger = f.state.store.verify_ledger().unwrap();
        assert!(
            matches!(ledger, block_engine::run::Verification::Intact { .. }),
            "{start}: {ledger:?}"
        );
    }

    // A Run changed since it was sealed is not the host's word either.
    lose();
    database
        .execute_batch("DROP TRIGGER runs_refuse_update")
        .unwrap();
    let edited = |from: &str, to: &str| {
        let changed = database.execute(
            "UPDATE runs SET intent = replace(intent, ?1, ?2) WHERE block_id IS NULL
              AND json_extract(intent, '$.kind') = 'handoff'",
            [from, to],
        );
        assert_eq!(changed.unwrap(), 1);
    };
    let (sent, claimed) = (r#""edited":false"#, r#""edited":true"#);
    edited(sent, claimed);
    let restore = || commands::restore_handoff_receipts(&f.state.store).unwrap();
    assert_eq!(restore(), 0, "a changed Run was believed");
    edited(claimed, sent);
    assert_eq!(restore(), 1);

    // Where retention took the Thread's record from then, what is left begins after the handoff.
    lose();
    f.record(
        &receiver,
        EventPayload::UserPrompted {
            text: "later".into(),
            attached: None,
        },
    );
    database
        .execute(
            "DELETE FROM events WHERE thread_id = ?1 AND ts <= ?2",
            [receiver.as_str(), &written[0].ts.to_rfc3339()],
        )
        .unwrap();
    assert_eq!(restore(), 0);
    // And a forgotten Thread is not brought back.
    f.state
        .handoff_snapshots
        .forget_thread(&f.state.store, &receiver)
        .unwrap();
    assert_eq!(restore(), 0);
}

/// Two lanes of the one agent here, taking `task` from its maker.
fn arena_draft(task: &Task) -> arena::ArenaDraft {
    arena::ArenaDraft {
        task_id: task.id.to_string(),
        lanes: vec![arena::LaneDraft::default(); 2],
        handoff: true,
        ..Default::default()
    }
}

impl Fixture {
    fn arena(&self, task: &Task) -> arena::PreparedArena {
        arena::compose(&self.state, &self.root(), &arena_draft(task)).unwrap()
    }

    fn reserve(&self, prepared: arena::PreparedArena) -> (work::TaskHold, Vec<PreparedLaunch>) {
        self.agents
            .block_on(arena::claim(&self.state, prepared))
            .unwrap()
    }
}

#[test]
fn a_handoff_arena_sends_the_confirmed_packet_byte_identically_to_every_lane() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let (maker, task, _) = f.made();
    // A press never stops a live maker, whatever the preview is asked for.
    let refused = f.arena(&task).view.launch_unmet.unwrap();
    assert!(refused.contains("still running"), "{refused}");
    f.stop(&maker);

    let prepared = f.arena(&task);
    assert_eq!(prepared.view.launch_unmet, None);
    let shown = prepared.view.prompt.clone();
    assert!(shown.contains("Fix the parser, please."), "{shown}");
    let tip = git(&worktree(&task), &["rev-parse", "HEAD"]);
    assert!(prepared
        .view
        .lanes
        .iter()
        .all(|lane| lane.preview.base_sha == tip));
    // Read again, as every change to the form does, it is the packet already on screen.
    f.state.arenas.remember(prepared);
    std::thread::sleep(std::time::Duration::from_millis(1_100));
    let prepared = f.arena(&task);
    assert_eq!(prepared.view.prompt, shown);

    let (_held, lanes) = f.reserve(prepared);
    let taken = f.stored(&task);
    assert_eq!(
        (taken.thread_id, taken.branch, taken.worktree),
        (None, None, None)
    );
    let mut to = Vec::new();
    for lane in lanes {
        let (thread, moved, sent) = f.launch(lane).unwrap();
        assert!(sent.unwrap().handed_over);
        assert_eq!(
            (moved.thread_id, moved.status),
            (None, TaskStatus::InProgress)
        );
        to.push(thread);
    }
    let prompts = f.received(3);
    assert_eq!(prompts[1..], [shown.clone(), shown.clone()]);

    let sha = tervin_app::handoff_snapshots::sha256_hex(&shown);
    let intents = f.intents();
    for thread in &to {
        let sent: Vec<_> = intents
            .iter()
            .filter(|i| i["kind"] == "handoff" && i["to_thread"] == thread.as_str())
            .collect();
        assert_eq!(sent.len(), 1, "{intents:?}");
        assert_eq!(sent[0]["from_thread"], maker.as_str());
        assert_eq!(sent[0]["bundle_sha256"], sha);
        let events = f.state.store.thread_events(thread, 50).unwrap();
        let receipts = events.iter().filter(|e| {
            matches!(&e.payload, EventPayload::HandoffReceived { from_thread: Some(from), .. } if from == &maker)
        });
        assert_eq!(receipts.count(), 1);
    }
    let launches: Vec<_> = intents
        .iter()
        .filter(|i| i["purpose"] == "handoff")
        .collect();
    assert_eq!(launches.len(), 2);
    assert!(launches
        .iter()
        .all(|i| i["bundle_sha256"] == sha && i["arena"]["of"] == 2));
    assert!(
        worktree(&task).is_dir(),
        "the maker's worktree was taken away"
    );

    // Agents are running, so nothing is given back whatever else is asked.
    f.state.work.fail_arena_lane(&to[0], "said late").unwrap();
    arena::settle_abandoned(&f.state.work);
    assert_eq!(f.stored(&task).thread_id, None);
}

#[test]
fn a_handoff_arena_no_lane_starts_in_leaves_the_task_with_its_maker() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let (maker, task, _) = f.made();
    f.stop(&maker);
    let before = f.stored(&task);
    let (_held, lanes) = f.reserve(f.arena(&task));
    let refused = f
        .agents
        .block_on(arena::launch_lanes(
            &f.state.work,
            &f.state.verdicts,
            lanes,
            |_| false,
            |_| async {
                Err(CommandError {
                    code: "launch".into(),
                    message: "the agent could not start".into(),
                })
            },
        ))
        .unwrap_err();
    assert_eq!(refused.code, "arena_not_started");
    let after = f.stored(&task);
    assert_eq!(
        (&after.thread_id, &after.branch, &after.worktree, after.port),
        (
            &before.thread_id,
            &before.branch,
            &before.worktree,
            before.port
        )
    );
    // The Task has had its arena, so it goes to one agent from here.
    let again = f.arena(&task).view.launch_unmet.unwrap();
    assert!(again.contains("Hand it to one agent"), "{again}");
    assert_eq!(f.handoff(&after).view.launch_unmet, None);
}

#[test]
fn a_task_whose_handoff_arena_ended_with_its_tervin_goes_back_to_its_maker() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let (maker, task, _) = f.made();
    f.stop(&maker);
    let before = f.stored(&task);
    let (held, _lanes) = f.reserve(f.arena(&task));
    // This process is still launching it, and asks itself as another preview would.
    arena::settle_abandoned(&f.state.work);
    assert_eq!(f.stored(&task).thread_id, None);
    // The system lets the hold go with the process, however it ends.
    drop(held);
    arena::settle_abandoned(&f.state.work);
    let after = f.stored(&task);
    assert_eq!(
        (after.thread_id, after.branch, after.worktree),
        (Some(maker), before.branch, before.worktree)
    );
    let arena = f.state.work.arena(&task.id).unwrap().unwrap();
    assert!(arena.closed_at.is_some());
    assert!(arena.lanes.iter().all(|lane| lane
        .note
        .as_deref()
        .is_some_and(|n| n.contains("ended before"))));
}

#[test]
fn a_lane_that_may_have_an_agent_keeps_the_task_from_its_maker() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let (maker, task, _) = f.made();
    f.stop(&maker);
    let (held, lanes) = f.reserve(f.arena(&task));
    // The last write before an agent is started, and then nothing more is known.
    f.state
        .work
        .allocate_arena_lane_port(&lanes[0].thread_id, 49152..=65535)
        .unwrap();
    drop(held);
    arena::settle_abandoned(&f.state.work);
    assert_eq!(f.stored(&task).thread_id, None);
    let arena = f.state.work.arena(&task.id).unwrap().unwrap();
    assert_eq!(arena.closed_at, None);
    assert_eq!(
        arena.lanes.iter().map(|l| l.outcome).collect::<Vec<_>>(),
        [
            tervin_work::LaneOutcome::Claimed,
            tervin_work::LaneOutcome::Failed
        ]
    );
}

#[test]
fn a_makers_checkout_is_kept_while_its_arena_can_give_the_task_back() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let (maker, task, _) = f.made();
    f.stop(&maker);
    let at = tervin_app::state::ThreadWorktree {
        path: worktree(&task),
        cwd: worktree(&task),
        repo: f.root(),
        branch: task.branch.clone().unwrap(),
    };
    let (_held, lanes) = f.reserve(f.arena(&task));
    let kept =
        work::retire_unowned_worktree(&f.state.work, &f.state.git, &at, Some(&maker)).unwrap();
    assert!(
        matches!(&kept, commands::WorktreeOutcome::Kept { reason, .. } if reason.contains("arena")),
        "{kept:?}"
    );
    assert!(at.path.is_dir());
    for lane in lanes {
        f.state.work.fail_arena_lane(&lane.thread_id, "no").unwrap();
    }
    assert_eq!(f.stored(&task).worktree, task.worktree);
}

#[test]
fn a_handoff_arena_names_no_branch_that_is_taken() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let (maker, task, _) = f.made();
    f.stop(&maker);
    let taken = format!("task/{}-a", task.key.to_lowercase());
    git(&f.root(), &["branch", &taken]);
    let lanes = f.arena(&task).view.lanes;
    assert_ne!(lanes[0].preview.branch, taken);
    assert!(lanes[0].preview.branch.starts_with(&taken));
}

#[test]
fn a_lane_of_an_archived_task_is_not_started() {
    let _lock = one_at_a_time();
    let Some(f) = Fixture::new() else { return };
    let (maker, task, _) = f.made();
    f.stop(&maker);
    let (_held, mut lanes) = f.reserve(f.arena(&task));
    f.launch(lanes.remove(0)).unwrap();
    f.state
        .work
        .archive_task(&task.id, tervin_core::now())
        .unwrap();
    let refused = f.launch(lanes.remove(0)).unwrap_err();
    assert!(refused.message.contains("archived"), "{}", refused.message);
}
