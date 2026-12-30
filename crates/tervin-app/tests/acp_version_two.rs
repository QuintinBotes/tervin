//! ACP 2 in the running application (spec 033 US2 and US3): which profile is asked for it, and what
//! a request of such an agent is shown, answered and recorded as.
//!
//! Real state, the real arbiter and resolver, and an agent on the official SDK over a real pipe.
//! Not driven: `agent_acp_version` itself, which needs a window and adds only the check for it, and
//! the registration of a launched Thread, which needs an app handle.

mod throwaway_home;

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use agent_runtime::AgentProfile;
use rules_engine::ApprovalOutcome;
use tervin_app::acp_version::{choose, record, rows};
use tervin_app::commands::{
    add_acp_agent, resolve_launch, resolve_request, save_profiles, start_thread_agent,
    write_setting, ShownProfiles, StartedThread, ThreadStartRequest,
};
use tervin_app::state::AppState;
use tervin_core::EventPayload;

const TIMEOUT: Duration = Duration::from_secs(60);
const ID: &str = "sdk-agent-acp";

struct World {
    state: Arc<AppState>,
    project: PathBuf,
    _home: throwaway_home::ThrowawayHome,
    /// `HOME` is the process's, and it names `agents.toml`.
    _alone: MutexGuard<'static, ()>,
}

impl World {
    fn open() -> Self {
        static LOCK: Mutex<()> = Mutex::new(());
        let alone = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        let project = home.path().join("project");
        std::fs::create_dir_all(&project).unwrap();
        let state = AppState::new().expect("could not build application state");
        let script = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../agent-runtime/tests/fixtures/acp_v2_agent.mjs")
            .display()
            .to_string();
        add_acp_agent(&state, "SDK agent", "node", vec![script, "v2".into()]).unwrap();
        Self {
            state,
            project: project.canonicalize().unwrap(),
            _home: home,
            _alone: alone,
        }
    }

    fn profile(&self) -> AgentProfile {
        self.state.profiles.read().get(ID).unwrap().clone()
    }

    /// What the window does with every other edit: the whole list, beside the one it was shown.
    fn save(&self, edit: impl Fn(&mut AgentProfile)) {
        let live = self.state.profiles.read().clone();
        let mut sent = live.profiles.clone();
        edit(sent.iter_mut().find(|p| p.id == ID).unwrap());
        let was = ShownProfiles {
            profiles: live.profiles,
            default_profile: live.default_profile.clone(),
        };
        save_profiles(&self.state, &was, sent, live.default_profile).unwrap();
    }

    async fn launch(&self, prompt: String) -> StartedThread {
        let resolved = resolve_launch(&self.state, Some(ID), None, None).unwrap();
        let mut request = ThreadStartRequest {
            profile_id: Some(ID.into()),
            cwd: Some(self.project.display().to_string()),
            prompt: prompt.clone(),
            attachments: Vec::new(),
            model: None,
            effort: None,
            permission_mode: None,
            task_title: None,
            resume_id: None,
            share_worktree: true,
            trigger_match: None,
            read_only: false,
            fork_of: None,
            by_hand: false,
        };
        let start = start_thread_agent(
            &self.state,
            &resolved.profile,
            resolved.runtime.as_ref(),
            &mut request,
            Some(prompt),
        );
        (tokio::time::timeout(TIMEOUT, start).await)
            .expect("the launch timed out")
            .expect("the launch failed")
    }
}

/// Node and the SDK, or a line that says which of them is missing.
fn able() -> bool {
    let sdk = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../node_modules/@agentclientprotocol/sdk/package.json");
    let node = std::env::var_os("PATH")
        .is_some_and(|path| std::env::split_paths(&path).any(|dir| dir.join("node").is_file()));
    if !node || !sdk.is_file() {
        eprintln!("skipped: needs `node` ({node}) and @agentclientprotocol/sdk (`pnpm install`)");
    }
    node && sdk.is_file()
}

async fn next(
    started: &mut StartedThread,
    wanted: impl Fn(&EventPayload) -> bool,
) -> Vec<EventPayload> {
    let mut seen = Vec::new();
    let wait = async {
        while let Some(event) = started.launched.events.recv().await {
            let last = wanted(&event.payload);
            seen.push(event.payload);
            if last {
                return;
            }
        }
        panic!("the stream closed first");
    };
    if tokio::time::timeout(TIMEOUT, wait).await.is_err() {
        panic!("it never came; seen: {seen:?}");
    }
    seen
}

#[test]
fn version_2_stands_for_the_profile_that_was_shown_and_for_no_other() {
    let world = World::open();
    let shown = world.profile();
    assert_eq!(shown.acp_protocol, None, "nobody confirmed it");
    let unseen = rows(&world.state, std::slice::from_ref(&shown));
    assert_eq!((unseen[0].version, unseen[0].last_session_at), (1, None));

    // A sheet drawn from another program than the one in force confirms nothing.
    let mut older = shown.clone();
    older.args.push("--other".into());
    let refused = choose(&world.state, ID, 2, &older).unwrap_err();
    assert_eq!(refused.code, "profiles_changed");
    assert!(choose(&world.state, ID, 3, &shown).is_err());
    let claude = world.state.profiles.read().get("claude").cloned();
    if let Some(claude) = claude {
        assert!(choose(&world.state, "claude", 2, &claude).is_err());
    }
    assert_eq!(world.profile(), shown);

    let after = choose(&world.state, ID, 2, &shown).unwrap();
    let row = after.iter().find(|row| row.profile_id == ID).unwrap();
    assert_eq!(row.version, 2);
    let file = std::fs::read_to_string(agent_runtime::ProfileConfig::path()).unwrap();
    assert!(file.contains("acp_protocol = 2"), "{file}");
    assert!(world.state.recorder.settle(TIMEOUT));
    let audit = world.state.store.recent_audit(10).unwrap();
    assert!(
        audit.iter().any(|row| row.phase == "acp_version_chosen"),
        "who asked for it is on the record: {audit:?}"
    );

    // An edit in Settings neither drops it nor carries it to another program.
    world.save(|p| {
        p.name = "Renamed".into();
        p.acp_protocol = None;
    });
    assert_eq!(world.profile().acp_protocol, Some(2));
    world.save(|p| {
        p.args.push("--other".into());
        p.acp_protocol = Some(2);
    });
    assert_eq!(world.profile().acp_protocol, None);
    world.save(|p| p.acp_protocol = Some(2));
    assert_eq!(world.profile().acp_protocol, None, "a window set it");

    // The same agent added again may be another program, for every profile of it.
    let mut other = world.profile();
    (other.id, other.binary) = ("other".into(), String::new());
    let live = world.state.profiles.read().clone();
    let was = ShownProfiles {
        profiles: live.profiles.clone(),
        default_profile: live.default_profile.clone(),
    };
    let mut sent = live.profiles;
    sent.push(other.clone());
    save_profiles(&world.state, &was, sent, live.default_profile).unwrap();
    choose(&world.state, "other", 2, &other).unwrap();
    add_acp_agent(&world.state, "SDK agent", "/bin/echo", Vec::new()).unwrap();
    let asks = world
        .state
        .profiles
        .read()
        .get("other")
        .unwrap()
        .acp_protocol;
    assert_eq!(asks, None);

    // Nor can the page write what a session is said to have shown.
    let key = format!("{}{ID}", tervin_app::acp_version::SEEN_PREFIX);
    assert!(write_setting(&world.state.store, &key, "[]").is_err());
}

#[tokio::test(flavor = "multi_thread")]
#[allow(
    clippy::await_holding_lock,
    reason = "HOME is the process's for the whole test, and one test runs at a time under it"
)]
async fn a_refused_request_is_shown_and_recorded_as_passed_on_and_never_as_stopped() {
    if !able() {
        return;
    }
    let world = World::open();
    choose(&world.state, ID, 2, &world.profile()).unwrap();
    let file = world.project.join("made");
    // A risky line, so the timeline and the sheet have a rating to disagree about.
    let command = format!("rm -rf ~/nothing-here; touch {}", file.display());
    let mut started = world.launch(format!("run {command}")).await;

    let seen = next(&mut started, |p| {
        matches!(p, EventPayload::PermissionRequested { .. })
    })
    .await;
    let Some(EventPayload::PermissionRequested { risk: drawn, .. }) = seen.last() else {
        unreachable!()
    };
    let until = std::time::Instant::now() + TIMEOUT;
    let request = loop {
        let held = world.state.rules.pending_requests();
        if let Some(request) = held.into_iter().next() {
            break request;
        }
        assert!(std::time::Instant::now() < until, "nothing was asked");
        tokio::time::sleep(Duration::from_millis(10)).await;
    };
    assert_eq!(request.action, command);
    assert!(request.interceptable, "the answer does reach it");
    assert!(
        request.unconfirmed && !request.risk.enforceable,
        "{request:?}"
    );
    assert!(request.once_only, "only a person may say yes");
    assert_eq!(drawn.level, request.risk.level, "one rating, drawn twice");
    assert_eq!(drawn.reasons, request.risk.reasons);

    let deny = ApprovalOutcome::Deny {
        reason: Some("Not on this machine.".into()),
    };
    resolve_request(&world.state, &request.id.to_string(), deny, "user");
    next(&mut started, |p| {
        matches!(p, EventPayload::ThreadCompleted { .. })
    })
    .await;
    assert!(!file.exists(), "the command ran");

    assert!(world.state.recorder.settle(TIMEOUT));
    // No sealed Run says that a refusal was enforced: nothing showed that it was.
    let runs = world.state.store.recent_runs(10).unwrap();
    assert!(runs.is_empty(), "{runs:?}");
    let audit: Vec<_> = (world.state.store.recent_audit(20).unwrap().into_iter())
        .map(|row| row.decision.unwrap_or(row.phase))
        .collect();
    assert!(audit.iter().any(|said| said == "denied"), "{audit:?}");

    let now = started.launched.session.session_metadata().protocol;
    record(&world.state.store, &world.profile(), &now.unwrap());
    let row = rows(&world.state, &[world.profile()]).remove(0);
    assert!(row.first_answer_at.is_some(), "{row:?}");
    // What version 2 showed is not evidence about version 1.
    let one = AgentProfile {
        acp_protocol: None,
        ..world.profile()
    };
    assert_eq!(rows(&world.state, &[one])[0].last_session_at, None);
    let _ = started.launched.session.shutdown().await;
}

#[tokio::test(flavor = "multi_thread")]
#[allow(
    clippy::await_holding_lock,
    reason = "HOME is the process's for the whole test, and one test runs at a time under it"
)]
async fn a_question_the_agent_took_back_is_asked_no_more() {
    if !able() {
        return;
    }
    let world = World::open();
    choose(&world.state, ID, 2, &world.profile()).unwrap();
    let mut started = world.launch("run true".into()).await;
    next(&mut started, |p| {
        matches!(p, EventPayload::PermissionRequested { .. })
    })
    .await;
    let until = std::time::Instant::now() + TIMEOUT;
    while world.state.rules.pending_requests().is_empty() {
        assert!(std::time::Instant::now() < until, "nothing was asked");
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    // The agent withdraws its question itself, as the protocol says it must.
    started.launched.session.interrupt().await.unwrap();
    next(&mut started, |p| {
        matches!(p, EventPayload::ThreadFailed { .. })
    })
    .await;
    let held = world.state.rules.pending_requests();
    assert!(held.is_empty(), "{held:?}");
    assert!(!started.launched.session.turn_active());
    let _ = started.launched.session.shutdown().await;
}
