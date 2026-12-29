//! Real Git checkouts and SQLite stores around the launch composition. The runtime
//! refusal is an ACP process speaking JSON-RPC over a real pipe.
use agent_runtime::{
    profile::AgentProfile,
    runtime::{AgentRuntime, LaunchChoice, LaunchOptions},
};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    process::Command,
};
use tervin_app::work::{
    attempt_launch, create_task, preview_launch, LaunchDraft, LaunchIsolation, TaskDraft,
};

use tervin_work::TaskEdit;

struct Fixture {
    dir: tempfile::TempDir,
    /// The fixture profile's own `env` table.
    profile_env: serde_json::Value,
    board: tervin_work::Store,
    ledger: block_engine::Store,
}
impl Fixture {
    fn new() -> Self {
        let f = Self {
            dir: tempfile::tempdir().unwrap(),
            profile_env: serde_json::json!({}),
            board: tervin_work::Store::open_in_memory().unwrap(),
            ledger: block_engine::Store::open_in_memory().unwrap(),
        };
        f.git(&["init", "-b", "main"]);
        f.git(&["config", "user.name", "Fixture"]);
        f.git(&["config", "user.email", "fixture@localhost"]);
        f.git(&["config", "commit.gpgsign", "false"]);
        f.commit("first");
        f
    }
    fn root(&self) -> PathBuf {
        self.dir.path().canonicalize().unwrap()
    }
    fn git(&self, args: &[&str]) -> String {
        git(&self.root(), args)
    }
    fn commit(&self, text: &str) {
        std::fs::write(self.root().join("file"), text).unwrap();
        self.git(&["add", "file"]);
        self.git(&["commit", "-m", text]);
    }
    fn draft(&self) -> LaunchDraft {
        self.draft_in(&self.root())
    }
    fn draft_in(&self, root: &Path) -> LaunchDraft {
        let task = create_task(
            &self.board,
            root.to_str().unwrap(),
            &TaskDraft {
                spec_id: None,
                title: "Implement launch".into(),
                body: "BODY MUST NOT BE SENT".into(),
                role_id: None,
                execution_mode: None,
                isolation: None,
            },
        )
        .unwrap()
        .task;
        LaunchDraft {
            task_id: task.id.to_string(),
            profile_id: Some("fixture".into()),
            model: Some("fixture-model".into()),
            ..Default::default()
        }
    }
    fn preview(&self, draft: &LaunchDraft) -> tervin_app::work::PreparedLaunch {
        self.preview_in(&self.root(), draft)
    }
    fn preview_in(&self, root: &Path, draft: &LaunchDraft) -> tervin_app::work::PreparedLaunch {
        let options = HashMap::from([("fixture".into(), fixture_options())]);
        self.preview_with(root, &options, draft).unwrap()
    }
    /// The same real board, Git and repository with the options supplied, and the refusal
    /// handed back: what a runtime offers is the thing an effort test varies.
    fn preview_with(
        &self,
        root: &Path,
        options: &HashMap<String, LaunchOptions>,
        draft: &LaunchDraft,
    ) -> Result<tervin_app::work::PreparedLaunch, tervin_app::commands::CommandError> {
        let profile: AgentProfile = serde_json::from_value(serde_json::json!({"id":"fixture","name":"Fixture","runtime_id":"fixture","binary":"/bin/sh","model":"fixture-model","env":self.profile_env})).unwrap();
        preview_launch(
            &self.board,
            &git_service::GitService::new(),
            root,
            &self.root().join("trees"),
            &[profile],
            options,
            draft,
            &Default::default(),
        )
    }
}
/// What the fixture runtime offers, at preview and again at submit unless a test varies it.
fn fixture_options() -> LaunchOptions {
    LaunchOptions {
        observed_termination: tervin_core::CapabilityLevel::Supported,
        models: vec![LaunchChoice::new("fixture-model", "Fixture model")],
        ..Default::default()
    }
}
fn git(root: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .current_dir(root)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_SYSTEM", "/dev/null")
        .args(args)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8(out.stdout).unwrap().trim().into()
}

/// A clone tracking `upstream/main`, with one commit upstream that it has not fetched.
fn behind_its_upstream() -> (Fixture, Fixture, String, String) {
    let upstream = Fixture::new();
    let f = Fixture::new();
    f.git(&[
        "remote",
        "add",
        "upstream",
        upstream.root().to_str().unwrap(),
    ]);
    f.git(&["fetch", "upstream"]);
    f.git(&["branch", "--set-upstream-to=upstream/main", "main"]);
    let old = f.git(&["rev-parse", "upstream/main"]);
    upstream.commit("not fetched yet");
    let tip = upstream.git(&["rev-parse", "HEAD"]);
    assert_ne!(old, tip, "fixture must need a fetch");
    (upstream, f, old, tip)
}

#[test]
fn a_launch_preview_runs_no_fetch() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let (_upstream, f, old, _tip) = behind_its_upstream();
    let preview = f.preview(&f.draft());
    assert_eq!(
        f.git(&["rev-parse", "upstream/main"]),
        old,
        "the preview moved a tracking ref, so it reached the remote"
    );
    assert_eq!(preview.view.base_sha, old);
    assert!(
        preview.view.fetch_note.contains("does not fetch"),
        "the preview does not say its base is as last fetched: {}",
        preview.view.fetch_note
    );
}

#[test]
fn a_launch_fetches_before_it_branches_and_refuses_a_base_that_moved() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let (_upstream, f, _old, tip) = behind_its_upstream();
    let draft = f.draft();
    let stale = f.preview(&draft);
    let refused = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &stale,
        &fixture_options(),
        &Default::default(),
        |_| -> Result<(), tervin_app::commands::CommandError> {
            panic!("an agent was started on a base the person was not shown")
        },
    )
    .err()
    .expect("a launch whose base moved under its fetch went ahead");
    assert_eq!(refused.code, "stale_preview");
    assert_eq!(
        f.git(&["rev-parse", "upstream/main"]),
        tip,
        "the launch did not fetch"
    );
    assert!(
        !Path::new(&stale.view.worktree).exists(),
        "a refused launch left a checkout"
    );
    assert!(f.ledger.all_runs().unwrap().is_empty());

    // The refusal claimed nothing, so the same Task previews again, on the tip this time.
    let preview = f.preview(&draft);
    assert_eq!(preview.view.base_sha, tip);
    let started = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &preview,
        &fixture_options(),
        &Default::default(),
        |config| {
            assert_eq!(
                git(Path::new(&config.cwd), &["rev-parse", "HEAD"]),
                tip,
                "checkout did not use the reviewed SHA"
            );
            assert!(config.attachments.is_empty());
            assert!(!config
                .prompt
                .as_ref()
                .unwrap()
                .contains("BODY MUST NOT BE SENT"));
            let port = f
                .board
                .task(&tervin_core::TaskId::from_external(&draft.task_id))
                .unwrap()
                .unwrap()
                .port
                .unwrap()
                .to_string();
            assert!(config.env.contains(&("PORT".into(), port.clone())));
            assert!(config.env.contains(&("TERVIN_PORT".into(), port)));
            Ok(())
        },
    )
    .unwrap();
    assert_eq!(started.task.status, tervin_work::TaskStatus::InProgress);
    assert!(started.problem.is_none());
    assert_eq!(f.ledger.all_runs().unwrap().len(), 1);
    let twice = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &preview,
        &fixture_options(),
        &Default::default(),
        |_| -> Result<(), tervin_app::commands::CommandError> { panic!("duplicate started") },
    );
    assert!(
        twice.is_err(),
        "a repeated launch must not start another Thread"
    );
}

#[test]
fn a_runtime_refusal_is_a_sealed_failed_attempt_in_the_runtimes_own_words() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let draft = f.draft();
    let mut preview = f.preview(&draft);
    let script = f.root().join("refuse.py");
    std::fs::write(&script, "import sys,json\nfor line in sys.stdin:\n r=json.loads(line)\n if 'id' in r:\n  print(json.dumps({'jsonrpc':'2.0','id':r['id'],'error':{'code':-32001,'message':'fixture runtime refuses this launch'}}),flush=True)\n").unwrap();
    let Some(python) = tervin_core::binaries::locate("python3")
        .path()
        .map(Path::to_path_buf)
    else {
        return;
    };
    // The profile override is explicit, as on a real launch; never invoke a shell
    // string that could make the failure belong to quoting instead of the runtime.
    preview.profile.binary = python.display().to_string();
    preview.view.profiles[0].located = Some(tervin_core::binaries::locate(&preview.profile.binary));
    let runtime = agent_runtime::acp::AcpRuntime::custom(
        "fixture",
        "Fixture",
        python.display().to_string(),
        vec![script.display().to_string()],
    );
    let executor = tokio::runtime::Runtime::new().unwrap();
    let err = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &preview,
        &fixture_options(),
        &Default::default(),
        |config| {
            executor.block_on(runtime.launch(config)).map_err(|e| {
                tervin_app::commands::CommandError {
                    code: "launch".into(),
                    message: e.to_string(),
                }
            })
        },
    )
    .err()
    .expect("runtime should refuse");
    assert!(
        err.message.contains("fixture runtime refuses this launch"),
        "{}",
        err.message
    );
    let rows = f.ledger.all_runs().unwrap();
    assert_eq!(rows.len(), 1, "failed attempt disappeared");
    assert_eq!(rows[0].run.outcome, block_engine::run::Outcome::Failed);
    assert!(rows[0]
        .run
        .intent
        .contains("fixture runtime refuses this launch"));
    assert_eq!(
        rows[0].run.task_id.as_ref().unwrap().as_str(),
        draft.task_id
    );
    assert!(matches!(
        f.ledger.verify_ledger().unwrap(),
        block_engine::run::Verification::Intact { .. }
    ));
    assert!(f
        .board
        .task(&tervin_core::TaskId::from_external(&draft.task_id))
        .unwrap()
        .unwrap()
        .thread_id
        .is_none());
}

#[test]
fn a_task_launch_hands_the_runtime_tervin_agent_after_the_profile_env() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let mut f = Fixture::new();
    f.profile_env = serde_json::json!({"TERVIN_AGENT": "a-person", "KEEP": "profile"});
    let preview = f.preview(&f.draft());
    attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &preview,
        &fixture_options(),
        &Default::default(),
        |config| {
            let markers: Vec<_> = config
                .env
                .iter()
                .filter(|(name, _)| name == "TERVIN_AGENT")
                .collect();
            assert_eq!(markers, [&("TERVIN_AGENT".into(), "fixture".into())]);
            assert_eq!(
                config.env.last(),
                Some(&("TERVIN_AGENT".into(), "fixture".into())),
                "the marker is the last pair, after the profile's and the port's"
            );
            assert!(config.env.contains(&("KEEP".into(), "profile".into())));
            Ok(())
        },
    )
    .unwrap();
}

#[test]
fn a_failed_launch_releases_only_its_own_new_port_and_claim() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    // Each callback runs after the allocation committed. Returning its refusal is
    // the ordering barrier, so no scheduler timing can make cleanup look correct.
    for prior_success in [false, true] {
        let f = Fixture::new();
        let mut draft = f.draft();
        let id = tervin_core::TaskId::from_external(&draft.task_id);
        let old_port = if prior_success {
            let started = attempt_launch(
                &f.board,
                &f.ledger,
                &git_service::GitService::new(),
                &f.preview(&draft),
                &fixture_options(),
                &Default::default(),
                |_| Ok(()),
            )
            .unwrap();
            let mut completed = started.task;
            let port = completed
                .port
                .expect("successful launch must retain its port");
            completed.thread_id = None;
            completed.status = tervin_work::TaskStatus::ReadyForAgent;
            f.board.update_task(&completed).unwrap();
            draft.branch = Some("task/retry".into());
            Some(port)
        } else {
            None
        };
        let prepared = f.preview(&draft);
        let refused = attempt_launch(
            &f.board,
            &f.ledger,
            &git_service::GitService::new(),
            &prepared,
            &fixture_options(),
            &Default::default(),
            |config| -> Result<(), tervin_app::commands::CommandError> {
                let allocated = f.board.task(&id).unwrap().unwrap();
                let port = allocated
                    .port
                    .expect("allocation must precede runtime start");
                assert!(config.env.contains(&("PORT".into(), port.to_string())));
                assert_eq!(allocated.thread_id.as_ref(), Some(&config.thread_id));
                if let Some(old_port) = old_port {
                    assert_eq!(port, old_port, "retry replaced its successful allocation");
                }
                Err(tervin_app::commands::CommandError {
                    code: "fixture_refused".into(),
                    message: "runtime refused after observing its allocated port".into(),
                })
            },
        )
        .err()
        .expect("runtime must refuse after allocation");
        assert_eq!(refused.code, "fixture_refused");
        let after = f.board.task(&id).unwrap().unwrap();
        assert_eq!(
            after.port, old_port,
            "failed launch must release its new allocation and preserve an earlier successful allocation"
        );
        assert!(after.thread_id.is_none(), "failed launch kept its claim");
        assert!(!Path::new(&prepared.view.worktree).exists());
        let rows = f.ledger.all_runs().unwrap();
        assert_eq!(
            rows.last().unwrap().run.outcome,
            block_engine::run::Outcome::Failed
        );
    }

    let f = Fixture::new();
    let draft = f.draft();
    let id = tervin_core::TaskId::from_external(&draft.task_id);
    let prepared = f.preview(&draft);
    let next_thread = tervin_core::ThreadId::new();
    let mut handed_over = None;
    let refused = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |_| -> Result<(), tervin_app::commands::CommandError> {
            let mut next = f.board.task(&id).unwrap().unwrap();
            assert!(next.port.is_some(), "allocation must precede runtime start");
            next.thread_id = Some(next_thread.clone());
            f.board.update_task(&next).unwrap();
            handed_over = Some(next);
            Err(tervin_app::commands::CommandError {
                code: "fixture_refused".into(),
                message: "runtime refused after its claim was replaced".into(),
            })
        },
    );
    assert!(refused.is_err());
    assert_eq!(
        f.board.task(&id).unwrap(),
        handed_over,
        "a refused attempt cleared a replacement claim or its allocation"
    );
}

#[test]
fn launch_completion_keeps_a_body_edit_and_archive_that_arrive_during_start() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let draft = f.draft();
    let preview = f.preview(&draft);
    let id = tervin_core::TaskId::from_external(&draft.task_id);
    let started = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &preview,
        &fixture_options(),
        &Default::default(),
        |_| {
            f.board
                .patch_task(
                    &id,
                    &TaskEdit {
                        body: Some("concurrent edit".into()),
                        ..Default::default()
                    },
                    tervin_core::now(),
                )
                .unwrap();
            f.board.archive_task(&id, tervin_core::now()).unwrap();
            Ok(())
        },
    )
    .unwrap();
    assert_eq!(
        started.task.body, "concurrent edit",
        "launch overwrote an editor"
    );
    assert!(started.task.archived_at.is_some(), "launch undid archive");
}

#[test]
fn a_stale_task_cannot_start_and_an_unmet_tier_says_what_the_probe_observed() {
    let f = Fixture::new();
    let draft = f.draft();
    let unproven = Probe::from_parts(
        Located::Unproven {
            reason: "the login shell did not answer".into(),
        },
        None,
        Vec::new(),
        Some(TAG.into()),
        None,
        None,
    );
    let docker = injected(unproven, f.dir.path());
    let preview = preview_launch(
        &f.board,
        &git_service::GitService::new(),
        &f.root(),
        &f.root().join("trees"),
        &[fixture_profile(serde_json::json!({}))],
        &HashMap::from([("fixture".into(), fixture_options())]),
        &draft,
        &docker,
    )
    .unwrap();
    // Spec 009 owns the cost basis; this test keeps its claim.
    assert!(preview
        .view
        .cost_basis
        .contains("does not estimate what a launch will cost"));
    assert!(!preview.view.cost_basis.contains("history"));
    for option in preview.view.isolation_options.iter().skip(1) {
        let unmet = option.unmet.as_deref().unwrap();
        assert!(
            unmet.starts_with(isolation::COULD_NOT_CHECK)
                && unmet.contains("the login shell did not answer"),
            "{unmet}"
        );
        assert!(!unmet.contains("not installed"), "{unmet}");
    }
    let id = tervin_core::TaskId::from_external(&draft.task_id);
    f.board
        .patch_task(
            &id,
            &TaskEdit {
                body: Some("edited after preview".into()),
                ..Default::default()
            },
            tervin_core::now(),
        )
        .unwrap();
    let result = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &preview,
        &fixture_options(),
        &docker,
        |_| -> Result<(), tervin_app::commands::CommandError> { panic!("stale task started") },
    );
    assert!(result.is_err());
}

fn approved_spec(f: &Fixture, draft: &LaunchDraft) -> tervin_core::SpecId {
    approved_spec_in(f, draft, tervin_work::ExecutionMode::SingleAgent)
}

fn approved_spec_in(
    f: &Fixture,
    draft: &LaunchDraft,
    execution_mode: tervin_work::ExecutionMode,
) -> tervin_core::SpecId {
    let hash = block_engine::run::spec_hash("the document the user approved");
    let now = tervin_core::now();
    let spec = tervin_work::Spec {
        id: tervin_core::SpecId::new(),
        project_root: f.root().display().to_string(),
        slug: "approved".into(),
        declared_id: None,
        title: "Approved".into(),
        status: tervin_work::SpecStatus::Approved,
        repos: vec![],
        execution_mode,
        skill_profile: None,
        spec_hash: Some(hash),
        created_at: now,
        updated_at: now,
        approved_at: Some(now),
    };
    f.board.save_spec(&spec).unwrap();
    let mut task = f
        .board
        .task(&tervin_core::TaskId::from_external(&draft.task_id))
        .unwrap()
        .unwrap();
    task.spec_id = Some(spec.id.clone());
    f.board.update_task(&task).unwrap();
    spec.id
}

/// An open Plan gate on a Spec, the question "approve this task list".
fn open_plan_gate(f: &Fixture, spec: &tervin_core::SpecId) {
    f.board
        .request_gate(&tervin_work::GateRequest {
            id: tervin_work::mint_id("gate"),
            kind: tervin_work::GateKind::Plan,
            task_id: None,
            spec_id: Some(spec.clone()),
            thread_id: None,
            summary: "Approve this task list".into(),
            deadline_kind: tervin_work::DeadlineKind::NothingWaiting,
            requested_at: tervin_core::now(),
            answered_at: None,
            answer: None,
        })
        .unwrap();
}

/// A launch whose runtime must not be reached.
fn refused_launch(f: &Fixture, prepared: &tervin_app::work::PreparedLaunch) -> String {
    let result = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        prepared,
        &fixture_options(),
        &Default::default(),
        |_| -> Result<(), tervin_app::commands::CommandError> {
            panic!("a Task started while its Spec's plan was unanswered")
        },
    );
    result.err().expect("the launch was refused").message
}

const PLAN_FIRST: &str = "Approve the plan for this Spec first.";

#[test]
fn a_task_under_a_supervised_spec_does_not_launch_while_its_plan_gate_is_open() {
    // SC-002. The two-step plan this Spec's gate is asking about, filed only by the
    // approval that answers it, which is the order spec 012 US1 requires.
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let draft = f.draft();
    let spec = approved_spec_in(&f, &draft, tervin_work::ExecutionMode::SupervisedMultiAgent);

    // A preview read before the question was asked, then the question: the claim is
    // where the refusal has to hold, because nothing reads the gate between the two.
    let before = f.preview(&draft);
    assert_eq!(before.view.launch_unmet, None);
    open_plan_gate(&f, &spec);
    assert!(
        refused_launch(&f, &before).contains(PLAN_FIRST),
        "a preview from before the gate opened launched past it"
    );

    let during = f.preview(&draft);
    assert_eq!(during.view.launch_unmet.as_deref(), Some(PLAN_FIRST));
    assert_eq!(refused_launch(&f, &during), PLAN_FIRST);
    assert!(
        f.ledger.all_runs().unwrap().is_empty(),
        "a refused claim recorded a Run"
    );

    tervin_app::work::approve_plan_gate(
        &f.board,
        &f.root().display().to_string(),
        "thr_planner@1",
        Some(&spec),
        &[
            tervin_app::work::ProposedTask {
                criteria: Vec::new(),
                title: "Mirror the transition table".into(),
                body: String::new(),
                role_id: None,
            },
            tervin_app::work::ProposedTask {
                criteria: Vec::new(),
                title: "Write the drag".into(),
                body: String::new(),
                role_id: None,
            },
        ],
    )
    .unwrap();
    let after = f.preview(&draft);
    assert_eq!(after.view.launch_unmet, None);
    let mut started = false;
    attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &after,
        &fixture_options(),
        &Default::default(),
        |_| {
            started = true;
            Ok(())
        },
    )
    .unwrap();
    assert!(started, "the answered gate still held the launch");
}

#[test]
fn a_single_agent_spec_requests_no_plan_gate_and_is_not_guarded_by_one() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let draft = f.draft();
    let spec = approved_spec(&f, &draft);
    let prepared = f.preview(&draft);
    assert_eq!(prepared.view.launch_unmet, None);
    assert!(
        f.board.open_gates().unwrap().is_empty(),
        "a preview under a single-agent Spec asked a question"
    );
    // A Plan gate row on a single-agent Spec is not the supervised flow's question, and
    // the guard is the mode's: holding the launch here would be a gate nobody asked for.
    open_plan_gate(&f, &spec);
    let mut started = false;
    attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |_| {
            started = true;
            Ok(())
        },
    )
    .unwrap();
    assert!(started);
}

/// An ACP agent whose one turn proposes a two-step plan through `session/update` and ends.
const PLANNER: &str = r#"import sys, json
def send(obj):
    print(json.dumps(obj), flush=True)
for line in sys.stdin:
    r = json.loads(line)
    m = r.get("method")
    if m == "initialize":
        result = {"protocolVersion": 1, "agentCapabilities": {}}
    elif m == "session/new":
        result = {"sessionId": "planner"}
    elif m == "session/prompt":
        send({"jsonrpc": "2.0", "method": "session/update", "params": {"sessionId": "planner",
              "update": {"sessionUpdate": "plan", "entries": [
                  {"content": "Mirror the table", "status": "pending"},
                  {"content": "Write the drag", "status": "pending"}]}}})
        result = {"stopReason": "end_turn"}
    else:
        result = {}
    if "id" in r:
        send({"jsonrpc": "2.0", "id": r["id"], "result": result})
"#;

/// Launch the Task `draft` names with [`PLANNER`] over a real pipe, and hand every event
/// its turn emitted to the host, as the event pump does. Returns the Thread and its
/// `plan.proposed`, or `None` without python3.
fn run_planner(
    f: &Fixture,
    draft: &LaunchDraft,
) -> Option<(tervin_core::ThreadId, tervin_core::TervinEvent)> {
    let python = tervin_core::binaries::locate("python3")
        .path()?
        .to_path_buf();
    let script = f.root().join("planner.py");
    std::fs::write(&script, PLANNER).unwrap();
    let mut prepared = f.preview(draft);
    assert_eq!(prepared.view.launch_unmet, None);
    prepared.profile.binary = python.display().to_string();
    prepared.view.profiles[0].located =
        Some(tervin_core::binaries::locate(&prepared.profile.binary));
    let runtime = agent_runtime::acp::AcpRuntime::custom(
        "fixture",
        "Fixture",
        python.display().to_string(),
        vec![script.display().to_string()],
    );
    let executor = tokio::runtime::Runtime::new().unwrap();
    let mut launched = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |config| {
            executor.block_on(runtime.launch(config)).map_err(|e| {
                tervin_app::commands::CommandError {
                    code: "launch".into(),
                    message: e.to_string(),
                }
            })
        },
    )
    .unwrap()
    .launched;
    let thread = prepared.thread_id.clone();
    let mut plan = None;
    executor.block_on(async {
        tokio::time::timeout(std::time::Duration::from_secs(30), async {
            while let Some(event) = launched.events.recv().await {
                tervin_app::work::observe_planner(&f.board, &thread, &event).unwrap();
                match &event.payload {
                    tervin_core::EventPayload::PlanProposed { .. } => plan = Some(event),
                    tervin_core::EventPayload::ThreadCompleted { .. }
                    | tervin_core::EventPayload::ThreadFailed { .. } => break,
                    _ => {}
                }
            }
        })
        .await
        .expect("the planner's turn never ended");
    });
    Some((thread, plan.expect("the planner's turn proposed no plan")))
}

/// A second Task under `spec`, the kind a plan gate holds.
fn sibling_under(f: &Fixture, spec: &tervin_core::SpecId) -> LaunchDraft {
    let draft = f.draft();
    let id = tervin_core::TaskId::from_external(&draft.task_id);
    let mut task = f.board.task(&id).unwrap().unwrap();
    task.spec_id = Some(spec.clone());
    f.board.update_task(&task).unwrap();
    draft
}

fn open_plan_gates(f: &Fixture) -> Vec<tervin_work::GateRequest> {
    f.board
        .open_gates()
        .unwrap()
        .into_iter()
        .filter(|gate| gate.kind == tervin_work::GateKind::Plan)
        .collect()
}

#[test]
fn a_plan_proposed_under_a_supervised_spec_opens_one_plan_gate_and_holds_the_specs_other_tasks() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let planner = f.draft();
    let spec = approved_spec_in(
        &f,
        &planner,
        tervin_work::ExecutionMode::SupervisedMultiAgent,
    );
    let other = sibling_under(&f, &spec);
    let Some((thread, plan)) = run_planner(&f, &planner) else {
        return;
    };
    // A list with something ticked off reports progress; it does not ask for a yes.
    let gate = open_plan_gates(&f).remove(0);
    let mut ticked = plan.clone();
    if let tervin_core::EventPayload::PlanProposed { steps, .. } = &mut ticked.payload {
        steps[0].status = Some(tervin_core::events::StepStatus::Completed);
    }
    f.board
        .answer_gate(
            &gate.id,
            tervin_work::GateAnswer::Declined,
            tervin_core::now(),
        )
        .unwrap();
    assert!(
        tervin_app::work::observe_planner(&f.board, &thread, &ticked)
            .unwrap()
            .is_none()
    );
    assert!(tervin_app::work::observe_planner(&f.board, &thread, &plan)
        .unwrap()
        .is_some());
    // The same plan seen again, as a second window's pump or a repeated update would.
    tervin_app::work::observe_planner(&f.board, &thread, &plan).unwrap();

    let gates = open_plan_gates(&f);
    assert_eq!(gates.len(), 1, "{gates:?}");
    assert_eq!(gates[0].spec_id.as_ref(), Some(&spec));
    assert_eq!(
        gates[0].task_id.as_ref().map(|t| t.to_string()),
        Some(planner.task_id.clone())
    );
    let held = f.preview(&other);
    assert_eq!(held.view.launch_unmet.as_deref(), Some(PLAN_FIRST));
    assert_eq!(refused_launch(&f, &held), PLAN_FIRST);
}

#[test]
fn the_planners_own_task_is_not_held_by_the_gate_it_opened() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let planner = f.draft();
    let spec = approved_spec_in(
        &f,
        &planner,
        tervin_work::ExecutionMode::SupervisedMultiAgent,
    );
    let other = sibling_under(&f, &spec);
    if run_planner(&f, &planner).is_none() {
        return;
    }
    assert_eq!(open_plan_gates(&f).len(), 1);
    // The planner's Thread has ended: the card is blocked and its claim reconciled, which
    // is the state a later launch of it starts from.
    let id = tervin_core::TaskId::from_external(&planner.task_id);
    f.board
        .move_task(
            &id,
            tervin_work::TaskStatus::Blocked,
            &tervin_work::MoveActor::Person,
            None,
            tervin_core::now(),
        )
        .unwrap();
    let mut task = f.board.task(&id).unwrap().unwrap();
    task.thread_id = None;
    f.board.update_task(&task).unwrap();

    let again = f.preview(&planner);
    assert_eq!(again.view.launch_unmet, None);
    let mut started = false;
    attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &again,
        &fixture_options(),
        &Default::default(),
        |_| {
            started = true;
            Ok(())
        },
    )
    .unwrap();
    assert!(started, "the gate held the Task whose Thread opened it");
    assert_eq!(
        f.preview(&other).view.launch_unmet.as_deref(),
        Some(PLAN_FIRST)
    );
}

#[test]
fn a_later_plan_reopens_the_gate_over_tasks_already_filed() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let planner = f.draft();
    let spec = approved_spec_in(
        &f,
        &planner,
        tervin_work::ExecutionMode::SupervisedMultiAgent,
    );
    let Some((thread, plan)) = run_planner(&f, &planner) else {
        return;
    };
    let filed = tervin_app::work::approve_plan_gate(
        &f.board,
        &f.root().display().to_string(),
        "plan-1",
        Some(&spec),
        &["Mirror the table", "Write the drag"].map(|title| tervin_app::work::ProposedTask {
            criteria: Vec::new(),
            title: title.into(),
            body: String::new(),
            role_id: None,
        }),
    )
    .unwrap();
    assert!(
        open_plan_gates(&f).is_empty(),
        "the approval left its gate open"
    );
    let first = LaunchDraft {
        task_id: filed.created[0].task.id.to_string(),
        ..f.draft()
    };
    assert_eq!(f.preview(&first).view.launch_unmet, None);

    // The planner proposes again: the question is open again, over the cards it filed.
    tervin_app::work::observe_planner(&f.board, &thread, &plan).unwrap();
    assert_eq!(open_plan_gates(&f).len(), 1);
    assert_eq!(
        f.preview(&first).view.launch_unmet.as_deref(),
        Some(PLAN_FIRST)
    );
}

#[test]
fn a_plan_proposed_under_a_single_agent_spec_opens_nothing() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let planner = f.draft();
    let spec = approved_spec(&f, &planner);
    let other = sibling_under(&f, &spec);
    if run_planner(&f, &planner).is_none() {
        return;
    }
    assert!(open_plan_gates(&f).is_empty());
    assert_eq!(f.preview(&other).view.launch_unmet, None);
}

/// A Role of this project with these kinds and these handoff rule lines.
fn role(f: &Fixture, name: &str, tools: &[tervin_core::ToolKind], rules: &[&str]) -> String {
    let now = tervin_core::now();
    let role = tervin_work::Role {
        id: tervin_core::RoleId::new(),
        project_root: f.root().display().to_string(),
        name: name.into(),
        colour: "#3CC9A7".into(),
        glyph: None,
        default_mode: tervin_work::ExecutionMode::SingleAgent,
        instructions: String::new(),
        handoff_rules: rules.iter().map(|r| r.to_string()).collect(),
        subagent_policy: String::new(),
        tools: tools.iter().copied().collect(),
        permission: tervin_core::PermissionLevel::AsRules,
        skills: Vec::new(),
        created_at: now,
        updated_at: now,
    };
    f.board.save_role(&role).unwrap();
    role.id.to_string()
}

/// A Coder holding every kind with `rules`, a Reviewer holding no edit, a Fixer who may,
/// and a draft launching the Coder.
fn coder_launch(f: &Fixture, rules: &[&str]) -> LaunchDraft {
    use tervin_core::ToolKind::*;
    let coder = role(f, "Coder", &tervin_core::ToolKind::ALL, rules);
    role(f, "Reviewer", &[Read, Shell], &[]);
    role(f, "Fixer", &[Read, Edit, Shell], &[]);
    LaunchDraft {
        role_id: Some(coder),
        ..f.draft()
    }
}

#[test]
fn the_preview_carries_the_pattern_sentence_for_its_launch() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let prepared = f.preview(&coder_launch(&f, &["to Reviewer when tests pass"]));
    let wire = serde_json::to_value(&prepared.view).unwrap();
    assert_eq!(wire["pattern"]["kind"], "maker_checker");
    assert_eq!(
        wire["pattern"]["sentence"],
        "Maker-checker: Coder on Fixture, then Reviewer, whose Role holds no edit, when tests \
         pass, by the Coder role's rule. Change the rule in Settings. The Task's card says \
         when it is due, and you launch it."
    );
    assert_eq!(wire["pattern"]["warnings"], serde_json::json!([]));

    let plain = f.preview(&f.draft());
    assert_eq!(
        plain.view.pattern.sentence,
        "Single agent: Fixture with no Role; a person gives the verdict."
    );
}

#[test]
fn a_role_whose_rule_names_no_role_previews_single_with_the_warning() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let prepared = f.preview(&coder_launch(&f, &["to Auditor when tests pass"]));
    let wire = serde_json::to_value(&prepared.view).unwrap();
    assert_eq!(wire["pattern"]["kind"], "single");
    assert_eq!(
        wire["pattern"]["warnings"],
        serde_json::json!(["rule 'to Auditor when tests pass' names no Role in this project"])
    );
    assert!(
        !prepared.view.pattern.sentence.contains("Auditor"),
        "{}",
        prepared.view.pattern.sentence
    );
}

#[test]
fn two_previews_of_one_task_carry_one_pattern() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let draft = coder_launch(&f, &["to Fixer", "nonsense"]);
    let (first, second) = (f.preview(&draft), f.preview(&draft));
    assert_ne!(first.view.preview_id, second.view.preview_id);
    assert_eq!(first.view.pattern, second.view.pattern);
    assert!(
        first
            .view
            .pattern
            .sentence
            .starts_with("Handoff: Coder on Fixture, then Fixer"),
        "{}",
        first.view.pattern.sentence
    );
}

#[test]
fn a_task_filed_with_siblings_by_one_plan_previews_single_and_is_never_called_independent() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let draft = f.draft();
    let spec = approved_spec_in(&f, &draft, tervin_work::ExecutionMode::SupervisedMultiAgent);
    // Before a plan is filed, the supervised Spec's launch is the one that proposes it.
    let first = f.preview(&draft);
    assert_eq!(
        serde_json::to_value(&first.view).unwrap()["pattern"]["kind"],
        "plan"
    );

    let root = f.root().display().to_string();
    let filed = tervin_app::work::approve_plan_gate(
        &f.board,
        &root,
        "thr_planner@1",
        Some(&spec),
        &["Mirror the table", "Write the drag", "Draw the column"].map(|title| {
            tervin_app::work::ProposedTask {
                criteria: Vec::new(),
                title: title.into(),
                body: "Needs the one before it.".into(),
                role_id: None,
            }
        }),
    )
    .unwrap();
    let sibling = LaunchDraft {
        task_id: filed.created[1].task.id.to_string(),
        ..f.draft()
    };
    let pattern = f.preview(&sibling).view.pattern;
    assert_eq!(
        serde_json::to_value(&pattern).unwrap()["kind"],
        "single",
        "{}",
        pattern.sentence
    );
    assert!(
        !pattern.sentence.to_lowercase().contains("independent"),
        "{}",
        pattern.sentence
    );
}

#[test]
fn the_preview_follows_the_one_rule_handoff_target_names() {
    // The card's half of this claim is IPC B4's proposal, deferred at the cap (D21);
    // what is held here is that the preview reads the Role's rules in their order and
    // names the Role `handoff_target` does, the contract a proposal will read.
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let rules = [
        "to Fixer when the Thread ends",
        "to Reviewer when tests pass",
    ];
    let pattern = f.preview(&coder_launch(&f, &rules)).view.pattern;
    let roles: Vec<_> = f
        .board
        .roles(&f.root().display().to_string())
        .unwrap()
        .into_iter()
        .map(|r| tervin_work::coordinator::RoleTools {
            name: r.name,
            tools: r.tools,
        })
        .collect();
    let rules: Vec<String> = rules.map(String::from).to_vec();
    let (target, _) = tervin_work::coordinator::handoff_target(&rules, &roles).unwrap();
    assert_eq!(target.name, "Fixer");
    assert!(
        pattern.sentence.contains("then Fixer when the Thread ends"),
        "{}",
        pattern.sentence
    );
    assert_eq!(
        pattern.warnings,
        [
            "rule 'to Reviewer when tests pass' is not followed: this build follows only the \
          first rule that names a Role in this project"
        ]
    );
}

#[test]
fn the_launch_seals_the_approved_snapshot_hash_without_rereading_an_edited_spec_file() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let draft = f.draft();
    approved_spec(&f, &draft);
    let prepared = f.preview(&draft);
    std::fs::create_dir_all(f.root().join(".tervin/specs")).unwrap();
    std::fs::write(
        f.root().join(".tervin/specs/approved.md"),
        "different document",
    )
    .unwrap();
    let started = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |_| Ok(()),
    )
    .unwrap();
    assert!(started.problem.is_none());
    let rows = f.ledger.all_runs().unwrap();
    assert_eq!(
        rows[0].run.spec_hash.as_deref(),
        Some(block_engine::run::spec_hash("the document the user approved").as_str()),
        "ledger hashed a document nobody approved"
    );
}

#[test]
fn an_approval_withdrawn_after_preview_prevents_the_runtime_from_starting() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let draft = f.draft();
    let spec = approved_spec(&f, &draft);
    let prepared = f.preview(&draft);
    f.board
        .invalidate_approval(&spec, tervin_core::now())
        .unwrap();
    let result = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |_| -> Result<(), tervin_app::commands::CommandError> {
            panic!("withdrawn approval started the runtime")
        },
    );
    assert!(result.is_err());
    assert!(result.err().unwrap().message.contains("approval changed"));
    assert!(
        f.ledger.all_runs().unwrap().is_empty(),
        "no attempt was authorized"
    );
}

#[test]
fn a_duplicate_launch_never_calls_the_runtime_twice() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let draft = f.draft();
    let prepared = f.preview(&draft);
    attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |_| Ok(()),
    )
    .unwrap();
    f.board
        .move_task(
            &tervin_core::TaskId::from_external(&draft.task_id),
            tervin_work::TaskStatus::ReadyForAgent,
            &tervin_work::MoveActor::Person,
            None,
            tervin_core::now(),
        )
        .unwrap();
    assert!(
        tervin_work::status::can_transition(
            tervin_work::TaskStatus::ReadyForAgent,
            tervin_work::TaskStatus::InProgress
        ),
        "fixture must not rely on a status refusal"
    );
    // Give the retry a different unused branch so Git cannot accidentally be the
    // duplicate guard this test claims to exercise.
    let mut retry = f.preview(&draft);
    retry.view.branch = "task/second".into();
    retry.view.launch_unmet = None;
    let result = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &retry,
        &fixture_options(),
        &Default::default(),
        |_| -> Result<(), tervin_app::commands::CommandError> {
            panic!("duplicate called the runtime twice")
        },
    );
    assert!(result.is_err());
    assert!(result.err().unwrap().message.contains("launch claim"));
}

#[test]
fn a_started_agent_survives_a_ledger_write_failure_and_retains_its_launch_claim() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let Some(sqlite) = tervin_core::binaries::locate("sqlite3")
        .path()
        .map(Path::to_path_buf)
    else {
        return;
    };
    let f = Fixture::new();
    let draft = f.draft();
    let prepared = f.preview(&draft);
    let path = f.root().join("ledger.sqlite3");
    let ledger = block_engine::Store::open(&path).unwrap();
    let out = Command::new(sqlite).arg(&path).arg("CREATE TRIGGER fixture_refusal BEFORE INSERT ON runs BEGIN SELECT RAISE(ABORT, 'fixture refuses launch row'); END;").output().unwrap();
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    let started = attempt_launch(
        &f.board,
        &ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |_| Ok("session still owned"),
    )
    .unwrap();
    assert_eq!(
        started.launched, "session still owned",
        "started session was discarded on ledger failure"
    );
    assert!(started
        .problem
        .as_deref()
        .unwrap()
        .contains("Agent started"));
    assert!(started
        .problem
        .as_deref()
        .unwrap()
        .contains("fixture refuses launch row"));
    assert!(started.worktree.path.is_dir(), "live worktree was retired");
    assert!(
        f.board
            .task(&started.task.id)
            .unwrap()
            .unwrap()
            .thread_id
            .is_some(),
        "retry could duplicate the live agent"
    );
}

#[test]
fn deletion_during_start_is_reported_without_dropping_the_started_session() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let draft = f.draft();
    let prepared = f.preview(&draft);
    let started = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |_| {
            f.board
                .delete_task(&tervin_core::TaskId::from_external(&draft.task_id))
                .unwrap();
            Ok("still tracked")
        },
    )
    .unwrap();
    assert_eq!(started.launched, "still tracked");
    assert!(started
        .problem
        .as_deref()
        .unwrap()
        .contains("Agent started"));
    assert!(started.worktree.path.is_dir());
}

#[test]
fn located_keeps_unproven_distinct_from_not_installed_on_the_preview_wire() {
    let unproven = tervin_core::binaries::Located::Unproven {
        reason: "login shell did not answer".into(),
    };
    assert_eq!(serde_json::to_value(&unproven).unwrap()["kind"], "unproven");
    assert_eq!(
        serde_json::to_value(tervin_core::binaries::Located::NotInstalled).unwrap()["kind"],
        "not_installed"
    );
    assert!(unproven
        .note("fixture")
        .unwrap()
        .contains(tervin_core::binaries::ABSENCE_NOT_ESTABLISHED));
}

#[test]
fn a_tag_named_like_the_base_cannot_redirect_the_launch_away_from_that_branch() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    f.git(&["tag", "main"]);
    f.commit("branch advanced beyond tag");
    let branch_tip = f.git(&["rev-parse", "refs/heads/main"]);
    let tag_tip = f.git(&["rev-parse", "refs/tags/main"]);
    assert_ne!(
        branch_tip, tag_tip,
        "fixture must make the short ref ambiguous"
    );
    let prepared = f.preview(&f.draft());
    assert_eq!(
        prepared.view.base_sha, branch_tip,
        "a tag redirected the selected base branch"
    );
}

#[test]
fn a_late_preview_cannot_expire_the_newer_preview_the_person_is_reading() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let draft = f.draft();
    let first = f.preview(&draft);
    let mut newer_draft = draft.clone();
    newer_draft.branch = Some("task/newer".into());
    let newer = f.preview(&newer_draft);
    newer_draft.preview_id = Some(newer.view.preview_id.clone());
    let tickets = tervin_app::work::Launches::default();
    tickets.remember(newer);
    tickets.remember(first);
    let selected = tickets
        .take(&newer_draft, &f.root())
        .expect("a late response expired the displayed preview");
    assert_eq!(selected.view.branch, "task/newer");
    assert!(
        tickets.take(&newer_draft, &f.root()).is_err(),
        "a consumed token was usable twice"
    );
}

#[test]
fn a_project_opened_inside_the_repo_stays_inside_its_own_directory_after_launch() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let project = f.root().join("nested app");
    std::fs::create_dir(&project).unwrap();
    std::fs::write(project.join("source"), "project source").unwrap();
    f.git(&["add", "nested app"]);
    f.git(&["commit", "-m", "nested project"]);
    let draft = f.draft_in(&project);
    let prepared = f.preview_in(&project, &draft);
    let expected_cwd = Path::new(&prepared.view.worktree).join("nested app");
    let started = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |config| {
            assert_eq!(
                Path::new(&config.cwd),
                expected_cwd,
                "launch moved the agent above the selected project"
            );
            assert_eq!(
                std::fs::read_to_string(Path::new(&config.cwd).join("source")).unwrap(),
                "project source"
            );
            Ok(())
        },
    )
    .unwrap();
    assert!(started.problem.is_none());
    assert_eq!(started.worktree.cwd, expected_cwd);
    assert_eq!(started.worktree.repo, f.root());
    let rows = f.ledger.all_runs().unwrap();
    assert_eq!(Path::new(&rows[0].run.cwd), expected_cwd);
    assert_eq!(rows[0].run.repo_root.as_deref(), f.root().to_str());
}

#[test]
fn a_project_directory_missing_from_the_reviewed_base_never_starts_at_the_repo_root() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let project = f.root().join("untracked project");
    std::fs::create_dir(&project).unwrap();
    let draft = f.draft_in(&project);
    let prepared = f.preview_in(&project, &draft);
    let result = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |_| -> Result<(), tervin_app::commands::CommandError> {
            panic!("missing project started the runtime at a different directory")
        },
    );
    let error = result
        .err()
        .expect("the reviewed base has no project directory");
    assert_eq!(error.code, "missing_project_directory");
    assert!(error.message.contains("reviewed base"));
    let rows = f.ledger.all_runs().unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].run.outcome, block_engine::run::Outcome::Failed);
    assert!(
        !Path::new(&prepared.view.worktree).exists(),
        "clean refused checkout was not removed"
    );
    assert!(f
        .board
        .task(&tervin_core::TaskId::from_external(&draft.task_id))
        .unwrap()
        .unwrap()
        .thread_id
        .is_none());
}

#[test]
fn a_base_that_symlinks_the_project_outside_its_checkout_never_starts_a_runtime_there() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let project = f.root().join("nested");
    std::fs::create_dir(&project).unwrap();
    std::fs::write(project.join("source"), "project source").unwrap();
    f.git(&["add", "nested"]);
    f.git(&["commit", "-m", "nested project"]);
    let outside = tempfile::tempdir().unwrap();
    let sentinel = outside.path().join("keep");
    std::fs::write(&sentinel, "outside work").unwrap();
    f.git(&["checkout", "-b", "outside-base"]);
    std::fs::remove_file(project.join("source")).unwrap();
    std::fs::remove_dir(&project).unwrap();
    std::os::unix::fs::symlink(outside.path(), &project).unwrap();
    f.git(&["add", "nested"]);
    f.git(&["commit", "-m", "replace project with outside symlink"]);
    f.git(&["checkout", "main"]);
    let mut draft = f.draft_in(&project);
    draft.base_branch = Some("outside-base".into());
    let prepared = f.preview_in(&project, &draft);
    let result = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |_| -> Result<(), tervin_app::commands::CommandError> {
            panic!("an escaping base started the runtime")
        },
    );
    let error = result.err().expect("the project symlink must be refused");
    assert_eq!(error.code, "project_escape");
    assert_eq!(std::fs::read_to_string(sentinel).unwrap(), "outside work");
    let rows = f.ledger.all_runs().unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].run.outcome, block_engine::run::Outcome::Failed);
    assert!(
        !Path::new(&prepared.view.worktree).exists(),
        "refused checkout was not removed"
    );
    assert!(f
        .board
        .task(&tervin_core::TaskId::from_external(&draft.task_id))
        .unwrap()
        .unwrap()
        .thread_id
        .is_none());
}

#[test]
fn a_model_endpoint_is_refused_before_board_launch_because_termination_is_unobserved() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let mut draft = f.draft();
    draft.profile_id = Some("answers".into());
    let runtime = agent_runtime::local::LocalModelRuntime::custom(
        "answers",
        "Answers",
        "http://127.0.0.1:9/v1",
    );
    let profile: AgentProfile = serde_json::from_value(serde_json::json!({"id":"answers","name":"Answers","runtime_id":"answers","binary":"","endpoint":"http://127.0.0.1:9/v1","model":"fixture-model"})).unwrap();
    let options = HashMap::from([("answers".into(), runtime.launch_options())]);
    let mut preview = preview_launch(
        &f.board,
        &git_service::GitService::new(),
        &f.root(),
        &f.root().join("trees"),
        &[profile],
        &options,
        &draft,
        &Default::default(),
    )
    .unwrap();
    assert!(
        preview
            .view
            .launch_unmet
            .as_deref()
            .is_some_and(|reason| reason.contains("termination")),
        "Board offered a runtime whose Stop and verdict cleanup cannot observe termination: {:?}",
        preview.view.launch_unmet
    );
    assert!(
        preview.view.profiles[0]
            .note
            .as_deref()
            .is_some_and(|reason| reason.contains("termination")),
        "the profile selector must visibly name the missing lifecycle"
    );
    // Erasing the display refusal cannot erase the host-owned lifecycle decision.
    preview.view.launch_unmet = None;
    let attempt = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &preview,
        &options["answers"],
        &Default::default(),
        |_| -> Result<(), tervin_app::commands::CommandError> {
            panic!("refused lifecycle reached runtime launch")
        },
    );
    assert!(attempt.is_err());
    assert!(f
        .board
        .task(&tervin_core::TaskId::from_external(draft.task_id))
        .unwrap()
        .unwrap()
        .thread_id
        .is_none());
    assert!(f.ledger.all_runs().unwrap().is_empty());
}

fn choices(values: &[&str]) -> Vec<LaunchChoice> {
    values.iter().map(|v| LaunchChoice::new(*v, *v)).collect()
}

/// The fixture runtime offering `models` and the runtime-wide `efforts`.
fn offering(models: Vec<LaunchChoice>, efforts: &[&str]) -> HashMap<String, LaunchOptions> {
    HashMap::from([(
        "fixture".into(),
        LaunchOptions {
            observed_termination: tervin_core::CapabilityLevel::Supported,
            models,
            efforts: choices(efforts),
            ..Default::default()
        },
    )])
}

/// The fixture's own model, carrying efforts of its own as Codex's catalogue rows do.
fn with_own_efforts(efforts: &[&str]) -> HashMap<String, LaunchOptions> {
    offering(
        vec![LaunchChoice::new("fixture-model", "Fixture model").with_efforts(choices(efforts))],
        &[],
    )
}

/// A submit that must not start anything: the runtime is never called, and no checkout,
/// claim or Ledger row is left behind.
fn refused_before_anything_starts(
    f: &Fixture,
    prepared: &tervin_app::work::PreparedLaunch,
    current: &LaunchOptions,
) -> tervin_app::commands::CommandError {
    refused_with(f, prepared, current, &Default::default())
}

/// [`refused_before_anything_starts`] with what the submit reads about docker given.
fn refused_with(
    f: &Fixture,
    prepared: &tervin_app::work::PreparedLaunch,
    current: &LaunchOptions,
    docker: &LaunchIsolation,
) -> tervin_app::commands::CommandError {
    let error = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        prepared,
        current,
        docker,
        |_| -> Result<(), tervin_app::commands::CommandError> {
            panic!("a refused launch reached the runtime")
        },
    )
    .err()
    .expect("the launch went ahead");
    assert!(
        !Path::new(&prepared.view.worktree).exists(),
        "a refused launch left a checkout"
    );
    assert!(
        f.ledger.all_runs().unwrap().is_empty(),
        "a refused launch wrote a Run row"
    );
    assert!(f
        .board
        .task(&prepared.view.task_id)
        .unwrap()
        .unwrap()
        .thread_id
        .is_none());
    error
}

/// Launch and hand back the `LaunchConfig` the runtime was given.
fn launched_config(
    f: &Fixture,
    prepared: &tervin_app::work::PreparedLaunch,
    current: &LaunchOptions,
) -> agent_runtime::runtime::LaunchConfig {
    let mut seen = None;
    attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        prepared,
        current,
        &Default::default(),
        |config| {
            seen = Some(config);
            Ok(())
        },
    )
    .unwrap();
    seen.expect("the runtime was not called")
}

#[test]
fn the_effort_shown_in_the_preview_is_the_one_the_runtime_receives() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let options = with_own_efforts(&["", "low", "high"]);
    let mut draft = f.draft();
    draft.effort = Some("high".into());
    let prepared = f.preview_with(&f.root(), &options, &draft).unwrap();
    assert_eq!(prepared.view.launch_unmet, None);
    assert_eq!(prepared.view.effort.as_deref(), Some("high"));
    let config = launched_config(&f, &prepared, &options["fixture"]);
    assert_eq!(config.effort.as_deref(), Some("high"));
    assert_eq!(config.model.as_deref(), Some("fixture-model"));
}

#[test]
fn an_effort_the_model_does_not_offer_is_refused_before_anything_starts() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let options = with_own_efforts(&["", "low", "high"]);
    let mut draft = f.draft();
    draft.effort = Some("max".into());
    let prepared = f.preview_with(&f.root(), &options, &draft).unwrap();
    assert_eq!(
        prepared.view.launch_unmet.as_deref(),
        Some("Choose an effort offered by this model.")
    );
    let error = refused_before_anything_starts(&f, &prepared, &options["fixture"]);
    assert_eq!(error.code, "launch_unmet");
}

#[test]
fn a_model_with_no_efforts_of_its_own_takes_the_runtimes_list() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let options = offering(
        vec![LaunchChoice::new("fixture-model", "Fixture model")],
        &["", "high"],
    );
    let mut draft = f.draft();
    draft.effort = Some("high".into());
    let accepted = f.preview_with(&f.root(), &options, &draft).unwrap();
    assert_eq!(accepted.view.launch_unmet, None);
    assert_eq!(accepted.view.effort.as_deref(), Some("high"));
    draft.effort = Some("low".into());
    let refused = f.preview_with(&f.root(), &options, &draft).unwrap();
    assert_eq!(
        refused.view.launch_unmet.as_deref(),
        Some("Choose an effort offered by this model.")
    );
}

#[test]
fn no_effort_and_the_empty_effort_both_reach_the_runtime_as_none() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    for effort in [None, Some(String::new())] {
        let f = Fixture::new();
        let options = with_own_efforts(&["", "low", "high"]);
        let mut draft = f.draft();
        draft.effort = effort.clone();
        let prepared = f.preview_with(&f.root(), &options, &draft).unwrap();
        assert_eq!(prepared.view.launch_unmet, None, "{effort:?}");
        assert_eq!(prepared.view.effort, None, "{effort:?}");
        let config = launched_config(&f, &prepared, &options["fixture"]);
        assert_eq!(
            config.effort, None,
            "{effort:?} reached the runtime as a flag"
        );
    }
}

#[test]
fn a_launch_whose_effort_differs_from_its_preview_is_a_stale_preview() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let options = with_own_efforts(&["", "low", "high"]);
    let mut draft = f.draft();
    draft.effort = Some("low".into());
    let prepared = f.preview_with(&f.root(), &options, &draft).unwrap();
    let tickets = tervin_app::work::Launches::default();
    let mut submitted = draft.clone();
    submitted.preview_id = Some(prepared.view.preview_id.clone());
    tickets.remember(prepared);
    submitted.effort = Some("high".into());
    let error = tickets
        .take(&submitted, &f.root())
        .err()
        .expect("an effort changed after the preview was accepted");
    assert_eq!(error.code, "stale_preview");
}

#[test]
fn the_preview_carries_the_runtime_wide_efforts_for_the_modal_to_fall_back_on() {
    let f = Fixture::new();
    let options = offering(
        vec![LaunchChoice::new("fixture-model", "Fixture model")],
        &["", "low", "high"],
    );
    let prepared = f.preview_with(&f.root(), &options, &f.draft()).unwrap();
    let values: Vec<_> = prepared.view.profiles[0]
        .efforts
        .iter()
        .map(|e| e.value.as_str())
        .collect();
    assert_eq!(values, ["", "low", "high"]);
}

#[test]
fn an_effort_withdrawn_from_the_catalogue_after_the_preview_is_refused_and_nothing_starts() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let mut draft = f.draft();
    draft.effort = Some("high".into());
    let prepared = f
        .preview_with(&f.root(), &with_own_efforts(&["", "low", "high"]), &draft)
        .unwrap();
    assert_eq!(prepared.view.launch_unmet, None);
    let current = with_own_efforts(&["", "low"]);
    let error = refused_before_anything_starts(&f, &prepared, &current["fixture"]);
    assert_eq!(error.code, "stale_preview");
    assert!(
        error
            .message
            .contains("Choose an effort offered by this model."),
        "{}",
        error.message
    );
}

#[test]
fn a_model_withdrawn_from_the_catalogue_after_the_preview_is_refused_and_nothing_starts() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    // The profile names `fixture-model`; this one is authorised by the catalogue alone.
    let mut draft = f.draft();
    draft.model = Some("listed-then-withdrawn".into());
    let prepared = f
        .preview_with(
            &f.root(),
            &offering(choices(&["fixture-model", "listed-then-withdrawn"]), &[]),
            &draft,
        )
        .unwrap();
    assert_eq!(prepared.view.launch_unmet, None);
    assert_ne!(
        prepared.profile.model.as_deref(),
        Some("listed-then-withdrawn")
    );
    let current = offering(choices(&["fixture-model"]), &[]);
    let error = refused_before_anything_starts(&f, &prepared, &current["fixture"]);
    assert_eq!(error.code, "stale_preview");
    assert!(
        error
            .message
            .contains("Choose a model offered by this profile."),
        "{}",
        error.message
    );
}

#[test]
fn an_effort_in_another_case_or_with_spaces_is_refused() {
    let f = Fixture::new();
    let options = with_own_efforts(&["", "low", "high"]);
    for effort in ["HIGH", " high "] {
        let mut draft = f.draft();
        draft.effort = Some(effort.into());
        let prepared = f.preview_with(&f.root(), &options, &draft).unwrap();
        assert_eq!(
            prepared.view.launch_unmet.as_deref(),
            Some("Choose an effort offered by this model."),
            "{effort:?} was accepted"
        );
    }
}

#[test]
fn a_codex_model_configured_in_the_profile_offers_no_effort_and_a_claude_one_offers_the_runtimes() {
    let f = Fixture::new();
    let mut draft = f.draft();
    draft.effort = Some("high".into());
    // The adapters' own options. Neither catalogue lists `fixture-model`, so it is the
    // profile's row with no efforts of its own, and takes each runtime's list.
    let mut codex = agent_runtime::CodexRuntime::new().launch_options();
    let mut claude = agent_runtime::ClaudeCodeRuntime::new().launch_options();
    for options in [&mut codex, &mut claude] {
        assert!(!options.models.iter().any(|m| m.value == "fixture-model"));
        options.observed_termination = tervin_core::CapabilityLevel::Supported;
    }
    let refused = f
        .preview_with(
            &f.root(),
            &HashMap::from([("fixture".into(), codex)]),
            &draft,
        )
        .unwrap();
    assert_eq!(
        refused.view.launch_unmet.as_deref(),
        Some("Choose an effort offered by this model.")
    );
    let configured = refused.view.profiles[0]
        .models
        .iter()
        .find(|m| m.value == "fixture-model")
        .expect("the configured model is offered");
    assert!(configured.efforts.is_empty());
    let accepted = f
        .preview_with(
            &f.root(),
            &HashMap::from([("fixture".into(), claude)]),
            &draft,
        )
        .unwrap();
    assert_eq!(accepted.view.launch_unmet, None);
    assert_eq!(accepted.view.effort.as_deref(), Some("high"));
}

#[test]
fn a_model_the_profile_names_still_launches_after_the_catalogue_drops_it() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let draft = f.draft();
    assert_eq!(draft.model.as_deref(), Some("fixture-model"));
    let prepared = f
        .preview_with(&f.root(), &with_own_efforts(&["", "low", "high"]), &draft)
        .unwrap();
    assert_eq!(prepared.profile.model.as_deref(), Some("fixture-model"));
    let current = offering(choices(&["another-model"]), &[]);
    let config = launched_config(&f, &prepared, &current["fixture"]);
    assert_eq!(config.model.as_deref(), Some("fixture-model"));
}

#[test]
fn an_effort_only_the_withdrawn_row_offered_is_refused_for_a_model_the_profile_names() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let mut draft = f.draft();
    draft.effort = Some("high".into());
    let prepared = f
        .preview_with(&f.root(), &with_own_efforts(&["", "low", "high"]), &draft)
        .unwrap();
    assert_eq!(prepared.view.launch_unmet, None);
    // Codex's shape: the runtime-wide list is empty, so a configured model with no
    // current row has no effort to offer.
    let current = offering(choices(&["another-model"]), &[]);
    let error = refused_before_anything_starts(&f, &prepared, &current["fixture"]);
    assert_eq!(error.code, "stale_preview");
    assert!(
        error
            .message
            .contains("Choose an effort offered by this model."),
        "{}",
        error.message
    );
}

// ------------------------------------------- a container launch's environment (008 T048)

/// A container preview of the fixture profile with `env` set on it.
fn container_preview_with_env(
    f: &Fixture,
    env: serde_json::Value,
) -> tervin_app::work::PreparedLaunch {
    let profile: AgentProfile = serde_json::from_value(serde_json::json!({
        "id": "fixture", "name": "Fixture", "runtime_id": "fixture", "binary": "/bin/sh",
        "model": "fixture-model", "env": env,
    }))
    .unwrap();
    let mut draft = f.draft();
    draft.isolation = Some(tervin_core::Isolation::Container);
    preview_launch(
        &f.board,
        &git_service::GitService::new(),
        &f.root(),
        &f.root().join("trees"),
        &[profile],
        &HashMap::from([("fixture".into(), fixture_options())]),
        &draft,
        &Default::default(),
    )
    .unwrap()
}

#[test]
fn a_profile_env_name_that_is_not_a_variable_name_is_refused_for_a_container_launch() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    for name in ["A=SENTINEL", "--privileged", ""] {
        let f = Fixture::new();
        let prepared = container_preview_with_env(&f, serde_json::json!({ name: "value" }));
        let unmet = prepared.view.launch_unmet.clone().expect("refused");
        assert!(unmet.contains("not a variable name"), "{name:?}: {unmet}");
        assert!(
            !unmet.contains("SENTINEL") && !unmet.contains("value"),
            "{unmet}"
        );
        refused_before_anything_starts(&f, &prepared, &fixture_options());
    }
}

#[test]
fn a_profile_that_sets_a_docker_variable_is_refused_for_a_container_launch() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    for name in ["DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_CONFIG"] {
        let f = Fixture::new();
        let prepared =
            container_preview_with_env(&f, serde_json::json!({ name: "unix:///tmp/other.sock" }));
        let unmet = prepared.view.launch_unmet.clone().expect("refused");
        assert!(
            unmet.contains(name) && unmet.contains("docker client"),
            "{unmet}"
        );
        assert!(!unmet.contains("other.sock"), "{unmet}");
        refused_before_anything_starts(&f, &prepared, &fixture_options());
    }
}

// ------------------------------------------------------------ a container launch (008 T019)
//
// Two kinds of test. Those that only preview, or that are refused before any docker call,
// read an injected `Probe`, which is what a preview reads from `AppState`; none of them
// reaches a daemon. Those that submit a container launch pass the submit-time check, which
// asks the real docker on this machine through the pinned socket, so they return early,
// saying which was absent, without docker or a local `alpine:3.20.3`. No test pulls an
// image, and none starts an agent: the `start` closure stands for the runtime.

#[path = "../../agent-runtime/tests/isolation_support/mod.rs"]
mod isolation_support;

use agent_runtime::isolation::{self, Daemon, Image, Observation, Probe};
use tervin_core::{binaries::Located, CapabilityLevel, Isolation};

const TAG: &str = "tervin/fixture";
const IMAGE_ID: &str = "sha256:0123456789abcdef";
const SOCKET: &str = "unix:///nonexistent/tervin-fixture-docker.sock";
const DAEMON: &str = "fixture-daemon";
const ALPINE: &str = "alpine:3.20.3";

/// A probe that found everything a container launch needs, without asking docker. Its
/// docker does not exist, so a call made through it fails rather than reaching a daemon.
fn ready_probe() -> Probe {
    let mut probe = Probe::from_parts(
        Located::OnPath("/nonexistent/docker".into()),
        Some(Daemon {
            server_version: "29.8.2".into(),
            id: DAEMON.into(),
        }),
        vec!["runc".into()],
        Some(TAG.into()),
        Some(Image {
            tag: TAG.into(),
            digest: IMAGE_ID.into(),
        }),
        Some("sh (fixture) 1.0".into()),
    )
    .at(Ok(SOCKET.into()));
    probe.agent = Some("sh".into());
    probe
}

/// What a launch reads about docker, with records kept under `records`, for a project that
/// saved the image `probe` was read for, pinned to the id it found: only a project's own saved
/// selection names the image a container launch runs.
fn injected(probe: Probe, records: &Path) -> LaunchIsolation {
    let defaults = tervin_app::isolation_defaults::ProjectIsolation {
        default_tier: Isolation::Worktree,
        image: probe.requested_image.clone(),
        image_id: probe.image.as_ref().map(|i| i.digest.clone()),
        image_source: Some(tervin_app::isolation_defaults::ImageSource::Settings),
        consented_digest: None,
        extra_mounts: Vec::new(),
    };
    LaunchIsolation {
        probe,
        records: records.join("containers"),
        defaults: tervin_app::isolation_defaults::Saved::Read { defaults },
        ..Default::default()
    }
}

/// The real docker on this machine, probed for `tag` as Settings would and with no
/// version read, or `None` after saying what was absent.
fn real_docker(tag: &str) -> Option<Probe> {
    let probe = isolation::probe_with(
        tervin_core::binaries::locate("docker"),
        &|name| std::env::var_os(name),
        Some(tag),
        None,
        std::time::Instant::now() + isolation::READ_DEADLINE,
    );
    match isolation::unmet(&probe, Isolation::Container) {
        Some(why) => {
            eprintln!("skipped: {why}");
            None
        }
        None => Some(probe),
    }
}

fn fixture_profile(env: serde_json::Value) -> AgentProfile {
    serde_json::from_value(serde_json::json!({
        "id": "fixture", "name": "Fixture", "runtime_id": "fixture", "binary": "/bin/sh",
        "model": "fixture-model", "env": env,
    }))
    .unwrap()
}

/// A container preview of `profile` over `docker`, with worktrees under `worktrees`.
fn container_preview(
    f: &Fixture,
    profile: AgentProfile,
    worktrees: &Path,
    docker: &LaunchIsolation,
) -> tervin_app::work::PreparedLaunch {
    let mut draft = f.draft();
    draft.isolation = Some(Isolation::Container);
    draft.profile_id = Some(profile.id.clone());
    preview_launch(
        &f.board,
        &git_service::GitService::new(),
        &f.root(),
        worktrees,
        &[profile],
        &HashMap::from([("fixture".into(), fixture_options())]),
        &draft,
        docker,
    )
    .unwrap()
}

/// Submit and hand back the attempt and the `LaunchConfig` the runtime was given.
fn submit(
    f: &Fixture,
    prepared: &tervin_app::work::PreparedLaunch,
    docker: &LaunchIsolation,
) -> (
    tervin_app::work::LaunchAttempt<()>,
    agent_runtime::runtime::LaunchConfig,
) {
    let mut seen = None;
    let attempt = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        prepared,
        &fixture_options(),
        docker,
        |config| {
            seen = Some(config);
            Ok(())
        },
    )
    .unwrap();
    (attempt, seen.expect("the runtime was not called"))
}

fn intent(f: &Fixture) -> serde_json::Value {
    let runs = f.ledger.all_runs().unwrap();
    assert_eq!(runs.len(), 1, "one Run row per launch");
    serde_json::from_str(&runs[0].run.intent).unwrap()
}

fn pair(args: &[String], flag: &str) -> Option<String> {
    args.windows(2).find(|w| w[0] == flag).map(|w| w[1].clone())
}

#[test]
fn a_container_launch_is_refused_with_the_probes_sentence_when_the_probe_says_no() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let absent = Probe::from_parts(Located::NotInstalled, None, Vec::new(), None, None, None);
    let silent = Probe::from_parts(
        Located::OnPath("/nonexistent/docker".into()),
        None,
        Vec::new(),
        Some(TAG.into()),
        None,
        None,
    )
    .at(Ok(SOCKET.into()));
    let mut no_image = ready_probe();
    no_image.image = None;
    for probe in [absent, silent, no_image] {
        let f = Fixture::new();
        let said = isolation::unmet(&probe, Isolation::Container).expect("the probe says no");
        let docker = injected(probe, f.dir.path());
        let prepared = container_preview(
            &f,
            fixture_profile(serde_json::json!({})),
            &f.root().join("trees"),
            &docker,
        );
        assert_eq!(prepared.view.launch_unmet.as_deref(), Some(said.as_str()));
        assert_eq!(
            prepared.view.isolation_options[1].unmet.as_deref(),
            Some(said.as_str()),
            "the Container segment reads the same sentence"
        );
        assert!(prepared.plan.is_none() && prepared.view.isolation_detail.is_none());
        let error = refused_with(&f, &prepared, &fixture_options(), &docker);
        assert_eq!(error.message, said);
    }
}

#[test]
fn the_preview_lists_every_mount_with_its_mode_the_image_digest_the_network_and_the_agent_in_the_image(
) {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let docker = injected(ready_probe(), f.dir.path());
    let prepared = container_preview(
        &f,
        fixture_profile(serde_json::json!({})),
        &f.root().join("trees"),
        &docker,
    );
    assert_eq!(prepared.view.launch_unmet, None);
    let plan = prepared
        .plan
        .as_ref()
        .expect("a container preview retains its Plan");
    let worktree = PathBuf::from(&prepared.view.worktree);
    assert_eq!(
        plan.mounts,
        vec![isolation::Mount::same_path(&worktree, isolation::Mode::Rw)],
        "the worktree, read-write, and nothing else"
    );
    assert_eq!(plan.workdir, worktree);
    let mounts = prepared.view.mounts.join("\n");
    assert!(
        mounts.contains(&format!("{} (read-write)", worktree.display())),
        "{mounts}"
    );
    assert!(
        mounts.contains(&format!(
            "Working directory in the container: {}",
            worktree.display()
        )),
        "{mounts}"
    );
    assert!(!mounts.contains("Direct host access"), "{mounts}");
    let detail = prepared.view.isolation_detail.as_ref().unwrap();
    assert_eq!(detail.image, TAG);
    assert_eq!(detail.digest, IMAGE_ID);
    assert_eq!(detail.network, "network: bridge, egress open");
    assert_eq!(detail.agent, "sh");
    assert_eq!(detail.agent_in_image.as_deref(), Some("sh (fixture) 1.0"));
    assert!(detail.git.contains("not mounted"), "{}", detail.git);
    assert!(detail.widened.is_empty());
    assert!(matches!(detail.level, CapabilityLevel::Partial { .. }));
    assert_eq!(detail.evidence, None);

    // A version line read for another agent is that agent's, and is not shown as this one's.
    let mut other = ready_probe();
    other.agent = Some("codex".into());
    let docker = injected(other, f.dir.path());
    let f = Fixture::new();
    let prepared = container_preview(
        &f,
        fixture_profile(serde_json::json!({})),
        &f.root().join("trees"),
        &docker,
    );
    assert_eq!(prepared.view.isolation_detail.unwrap().agent_in_image, None);
}

#[test]
fn a_worktree_launch_has_no_isolation_detail_and_keeps_its_direct_host_access_sentence() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let docker = injected(ready_probe(), f.dir.path());
    let preview = preview_launch(
        &f.board,
        &git_service::GitService::new(),
        &f.root(),
        &f.root().join("trees"),
        &[fixture_profile(serde_json::json!({}))],
        &HashMap::from([("fixture".into(), fixture_options())]),
        &f.draft(),
        &docker,
    )
    .unwrap();
    assert!(preview.plan.is_none() && preview.view.isolation_detail.is_none());
    assert!(preview
        .view
        .mounts
        .iter()
        .any(|m| m == "Direct host access; no container mounts or container sandbox."));
    let (attempt, config) = submit(&f, &preview, &docker);
    assert_eq!(attempt.tier, Isolation::Worktree);
    assert_eq!(attempt.task.isolation, Isolation::Worktree);
    assert_eq!(config.binary.as_deref(), Some("/bin/sh"));
    assert!(intent(&f).get("isolation_detail").is_none());
    assert!(
        !docker.records.exists(),
        "a worktree launch writes no record"
    );
}

#[test]
fn the_observation_time_is_when_the_check_returned_not_when_the_preview_was_drawn() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let observed_at = tervin_core::Timestamp::parse_rfc3339("2026-11-16T10:02:00Z").unwrap();
    let probe = ready_probe();
    let observation = |agent: &str| Observation {
        level: CapabilityLevel::Supported,
        observed_at,
        check: "observe".into(),
        tier: Isolation::Container,
        image_id: IMAGE_ID.into(),
        agent: agent.into(),
        destination: probe.destination().unwrap(),
    };
    let mut docker = injected(probe.clone(), f.dir.path());
    // Another agent's observation does not stand for this one.
    docker.observations = vec![observation("codex")];
    let unobserved = container_preview(
        &f,
        fixture_profile(serde_json::json!({})),
        &f.root().join("trees"),
        &docker,
    );
    let detail = unobserved.view.isolation_detail.unwrap();
    assert!(matches!(detail.level, CapabilityLevel::Partial { .. }));
    assert_eq!(detail.evidence, None);

    docker.observations.push(observation("sh"));
    let f = Fixture::new();
    let observed = container_preview(
        &f,
        fixture_profile(serde_json::json!({})),
        &f.root().join("trees"),
        &docker,
    );
    let detail = observed.view.isolation_detail.unwrap();
    assert_eq!(detail.level, CapabilityLevel::Supported);
    let evidence = detail.evidence.unwrap();
    assert_eq!(evidence.observed_at, observed_at.to_rfc3339());
    assert_eq!(evidence.check, "observe");
    assert_eq!(
        evidence.destination,
        probe.destination().unwrap().sentence()
    );
}

#[test]
fn a_claude_profile_is_not_offered_a_container_and_another_agent_is() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let profile = |id: &str, runtime: &str, binary: &str| -> AgentProfile {
        serde_json::from_value(serde_json::json!({
            "id": id, "name": id, "runtime_id": runtime, "binary": binary, "model": "fixture-model",
        }))
        .unwrap()
    };
    for held in [
        profile("work", "claude-code", "/opt/agents/claude-work"),
        profile("bridge", "claude-code-acp", "/opt/agents/claude-agent-acp"),
        profile("named", "acp", "/opt/agents/claude-code-acp"),
    ] {
        let f = Fixture::new();
        let docker = injected(ready_probe(), f.dir.path());
        let prepared = container_preview(&f, held.clone(), &f.root().join("trees"), &docker);
        for option in prepared.view.isolation_options.iter().skip(1) {
            assert_eq!(
                option.unmet.as_deref(),
                Some(isolation::CLAUDE_HELD_BACK),
                "{}",
                held.id
            );
        }
        assert!(prepared.plan.is_none(), "{}: a Plan was composed", held.id);
        let error = refused_with(&f, &prepared, &fixture_options(), &docker);
        assert_eq!(error.message, isolation::CLAUDE_HELD_BACK, "{}", held.id);
    }
    let f = Fixture::new();
    let docker = injected(ready_probe(), f.dir.path());
    let other = container_preview(
        &f,
        profile("other", "acp", "/opt/agents/other-agent"),
        &f.root().join("trees"),
        &docker,
    );
    assert_eq!(other.view.isolation_options[1].unmet, None);
    assert_eq!(
        other.view.isolation_options[2].unmet.as_deref(),
        Some(isolation::RUNSC_NOT_REPORTED),
        "gVisor is unmet for its own reason, not the hold's"
    );
}

#[test]
fn no_container_plan_mounts_a_config_directory_while_claude_is_held_back() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let config = tempfile::tempdir().unwrap();
    let profile = fixture_profile(serde_json::json!({
        "CLAUDE_CONFIG_DIR": config.path().display().to_string(),
    }));
    let mut docker = injected(ready_probe(), f.dir.path());
    docker.config_locations = tervin_app::work::config_locations(std::slice::from_ref(&profile));
    let prepared = container_preview(&f, profile, &f.root().join("trees"), &docker);
    let plan = prepared
        .plan
        .expect("a non-Claude profile is offered a container");
    assert_eq!(plan.mounts.len(), 1, "{:?}", plan.mounts);
    assert_eq!(plan.mounts[0].host, PathBuf::from(&prepared.view.worktree));
}

#[test]
fn the_destination_is_named_as_a_local_socket_and_never_as_this_machine() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let docker = injected(ready_probe(), f.dir.path());
    let prepared = container_preview(
        &f,
        fixture_profile(serde_json::json!({})),
        &f.root().join("trees"),
        &docker,
    );
    let detail = prepared.view.isolation_detail.clone().unwrap();
    assert!(
        detail.destination.contains(SOCKET)
            && detail.destination.contains(DAEMON)
            && detail.destination.contains(isolation::LOCAL_SOCKET),
        "{}",
        detail.destination
    );
    let everything = serde_json::to_string(&prepared.view)
        .unwrap()
        .to_lowercase();
    for claim in ["this mac", "this machine", "on your mac", "runs locally"] {
        assert!(!everything.contains(claim), "the preview says {claim:?}");
    }
}

#[test]
fn the_catalogue_check_and_the_plan_check_both_refuse_at_submit_and_neither_replaces_the_other() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let catalogue = "Choose an effort offered by this model.";
    let withdrawn = with_own_efforts(&["", "low"]);
    let offered = with_own_efforts(&["", "low", "high"]);
    let gone = Probe::from_parts(Located::NotInstalled, None, Vec::new(), None, None, None);
    for (options, probe, expected) in [
        (&withdrawn, ready_probe(), catalogue),
        (&offered, gone.clone(), isolation::NOT_INSTALLED),
        (&withdrawn, gone, catalogue),
    ] {
        let f = Fixture::new();
        let mut draft = f.draft();
        draft.effort = Some("high".into());
        draft.isolation = Some(Isolation::Container);
        let prepared = preview_launch(
            &f.board,
            &git_service::GitService::new(),
            &f.root(),
            &f.root().join("trees"),
            &[fixture_profile(serde_json::json!({}))],
            &offered,
            &draft,
            &injected(ready_probe(), f.dir.path()),
        )
        .unwrap();
        assert_eq!(prepared.view.launch_unmet, None);
        let current = injected(probe, f.dir.path());
        let error = refused_with(&f, &prepared, &options["fixture"], &current);
        assert_eq!(error.code, "stale_preview");
        assert!(error.message.contains(expected), "{}", error.message);
        assert!(
            prepared.plan.as_ref().unwrap().image.digest == IMAGE_ID,
            "a refusal never replaces the retained Plan"
        );
    }
}

// The tests below submit, so the retained Plan's submit-time check asks the real docker.

#[test]
fn the_ledger_row_records_the_same_detail_the_preview_showed() {
    let Some(probe) = real_docker(ALPINE) else {
        return;
    };
    let f = Fixture::new();
    let docker = injected(probe, f.dir.path());
    let prepared = container_preview(
        &f,
        fixture_profile(serde_json::json!({})),
        &f.root().join("trees"),
        &docker,
    );
    assert_eq!(prepared.view.launch_unmet, None);
    let (_, config) = submit(&f, &prepared, &docker);
    let row = intent(&f);
    assert_eq!(
        row["isolation_detail"],
        serde_json::to_value(&prepared.view.isolation_detail).unwrap()
    );
    assert_eq!(
        row["mounts"],
        serde_json::to_value(&prepared.view.mounts).unwrap()
    );
    let plan = prepared.plan.as_ref().unwrap();
    assert_eq!(config.extra_args.last(), Some(&plan.image.digest));
}

#[test]
fn no_environment_value_reaches_the_preview_or_the_ledger_row() {
    let Some(probe) = real_docker(ALPINE) else {
        return;
    };
    let f = Fixture::new();
    let docker = injected(probe, f.dir.path());
    let secret = "sk-tervin-sentinel-value";
    let prepared = container_preview(
        &f,
        fixture_profile(serde_json::json!({ "FIXTURE_TOKEN": secret })),
        &f.root().join("trees"),
        &docker,
    );
    assert!(!serde_json::to_string(&prepared.view)
        .unwrap()
        .contains(secret));
    let (_, config) = submit(&f, &prepared, &docker);
    assert!(config
        .extra_args
        .windows(2)
        .any(|w| w[0] == "-e" && w[1] == "FIXTURE_TOKEN"));
    assert!(
        !config.extra_args.iter().any(|a| a.contains(secret)),
        "{:?}",
        config.extra_args
    );
    assert!(!f.ledger.all_runs().unwrap()[0].run.intent.contains(secret));
}

#[test]
fn a_probe_read_after_the_preview_does_not_change_what_the_launch_runs() {
    let Some(first) = real_docker(ALPINE) else {
        return;
    };
    let Some(later) = real_docker("hello-world:linux") else {
        return;
    };
    let f = Fixture::new();
    let prepared = container_preview(
        &f,
        fixture_profile(serde_json::json!({})),
        &f.root().join("trees"),
        &injected(first.clone(), f.dir.path()),
    );
    let (_, config) = submit(&f, &prepared, &injected(later.clone(), f.dir.path()));
    let ran = &first.image.unwrap().digest;
    let newer = &later.image.unwrap().digest;
    assert_ne!(ran, newer);
    assert_eq!(config.extra_args.last(), Some(ran));
    assert!(!config.extra_args.contains(newer));
}

#[test]
fn the_task_the_placement_and_the_ledger_row_carry_the_retained_plans_tier() {
    let Some(probe) = real_docker(ALPINE) else {
        return;
    };
    let f = Fixture::new();
    let docker = injected(probe, f.dir.path());
    let mut prepared = container_preview(
        &f,
        fixture_profile(serde_json::json!({})),
        &f.root().join("trees"),
        &docker,
    );
    // The view's tier is not read at submit: only the retained Plan's is.
    prepared.view.isolation = Isolation::Worktree;
    let (attempt, config) = submit(&f, &prepared, &docker);
    assert_eq!(attempt.task.isolation, Isolation::Container);
    assert_eq!(attempt.tier, Isolation::Container);
    assert_eq!(config.isolation, Isolation::Container);
    assert_eq!(
        config.binary.as_deref(),
        Some(prepared.plan.unwrap().docker.path.to_str().unwrap())
    );
    assert!(intent(&f)["isolation_detail"].is_object());
}

#[test]
fn a_plan_that_can_no_longer_run_is_refused_at_submit_and_never_replaced() {
    let Some((pinned, _)) = isolation_support::docker_with(ALPINE) else {
        return;
    };
    let marker = format!("echo {}", uuid::Uuid::new_v4());
    let Some(built) =
        isolation_support::BuiltImage::new(&pinned, "stale-plan", &[("marker", &marker)], None)
    else {
        return;
    };
    let Some(probe) = real_docker(&built.tag) else {
        return;
    };
    let f = Fixture::new();
    let docker = injected(probe, f.dir.path());
    let prepared = container_preview(
        &f,
        fixture_profile(serde_json::json!({})),
        &f.root().join("trees"),
        &docker,
    );
    let id = prepared.plan.as_ref().unwrap().image.digest.clone();
    let removed = pinned
        .command()
        .args(["image", "rm", "-f", &built.tag])
        .output()
        .unwrap();
    assert!(removed.status.success());
    // The probe the submit reads is stale too: it still names the image as present.
    let error = refused_with(&f, &prepared, &fixture_options(), &docker);
    assert_eq!(error.code, "stale_preview");
    assert!(error.message.contains(&id), "{}", error.message);
    assert_eq!(prepared.plan.unwrap().image.digest, id);
}

#[test]
fn a_worktree_owned_by_another_user_than_the_plan_names_is_refused() {
    let Some(probe) = real_docker(ALPINE) else {
        return;
    };
    let f = Fixture::new();
    let docker = injected(probe, f.dir.path());
    let mut prepared = container_preview(
        &f,
        fixture_profile(serde_json::json!({})),
        &f.root().join("trees"),
        &docker,
    );
    // Stands for a repository owned by another account than the one that checks out:
    // the Plan's uid is the repository's, read at preview.
    prepared.plan.as_mut().unwrap().uid += 1;
    let error = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &docker,
        |_| -> Result<(), tervin_app::commands::CommandError> {
            panic!("a container was started over a worktree the Plan does not own")
        },
    )
    .err()
    .expect("refused");
    assert_eq!(error.code, "worktree_owner", "{}", error.message);
    assert!(
        !Path::new(&prepared.view.worktree).exists(),
        "the checkout it made is retired"
    );
    assert!(f
        .board
        .task(&prepared.view.task_id)
        .unwrap()
        .unwrap()
        .thread_id
        .is_none());
}

/// A directory whose `worktrees` is a link to `target`.
fn linked_worktrees(target: &Path) -> (tempfile::TempDir, PathBuf) {
    let holder = tempfile::tempdir().unwrap();
    let link = holder.path().join("worktrees");
    std::os::unix::fs::symlink(target, &link).unwrap();
    (holder, link)
}

#[test]
fn the_guest_working_directory_is_the_one_the_preview_mounted_when_the_worktrees_directory_is_a_link(
) {
    let Some(probe) = real_docker(ALPINE) else {
        return;
    };
    let f = Fixture::new();
    let real = tempfile::tempdir().unwrap();
    let (_holder, link) = linked_worktrees(real.path());
    let docker = injected(probe, f.dir.path());
    let prepared = container_preview(&f, fixture_profile(serde_json::json!({})), &link, &docker);
    let plan = prepared.plan.as_ref().unwrap();
    let canonical = real
        .path()
        .canonicalize()
        .unwrap()
        .join(prepared.thread_id.as_str());
    assert_eq!(plan.mounts[0].host, canonical);
    assert_eq!(plan.workdir, canonical);
    let (_, config) = submit(&f, &prepared, &docker);
    assert_eq!(
        pair(&config.extra_args, "-w").map(PathBuf::from),
        Some(plan.workdir.clone())
    );
    assert_eq!(PathBuf::from(&config.cwd), plan.workdir);
}

#[test]
fn a_worktree_that_resolves_elsewhere_than_the_preview_mounted_is_refused_and_nothing_starts() {
    let Some(probe) = real_docker(ALPINE) else {
        return;
    };
    let f = Fixture::new();
    let first = tempfile::tempdir().unwrap();
    let second = tempfile::tempdir().unwrap();
    let (_holder, link) = linked_worktrees(first.path());
    let docker = injected(probe, f.dir.path());
    let prepared = container_preview(&f, fixture_profile(serde_json::json!({})), &link, &docker);
    std::fs::remove_file(&link).unwrap();
    std::os::unix::fs::symlink(second.path(), &link).unwrap();
    let error = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &docker,
        |_| -> Result<(), tervin_app::commands::CommandError> {
            panic!("a container was started over a worktree the preview did not mount")
        },
    )
    .err()
    .expect("refused");
    assert_eq!(error.code, "stale_preview");
    assert!(error.message.contains("resolves to"), "{}", error.message);
    assert!(
        std::fs::read_dir(second.path()).unwrap().next().is_none(),
        "the checkout made under the other directory is retired"
    );
}

#[test]
fn a_record_is_written_before_the_client_is_spawned_and_removed_only_after_a_confirmed_cleanup() {
    let Some(probe) = real_docker(ALPINE) else {
        return;
    };
    let f = Fixture::new();
    let docker = injected(probe, f.dir.path());
    let prepared = container_preview(
        &f,
        fixture_profile(serde_json::json!({})),
        &f.root().join("trees"),
        &docker,
    );
    let plan = prepared.plan.clone().unwrap();
    let path = isolation::record_path(
        &docker.records,
        prepared.view.task_id.as_str(),
        prepared.thread_id.as_str(),
    );
    let started = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &docker,
        |config| {
            let record = isolation::read_record(&path).expect("written before the spawn");
            assert_eq!(Some(&record.container), plan.name.as_ref());
            assert_eq!(record.socket, plan.docker.destination.socket);
            assert_eq!(record.daemon_id, plan.docker.destination.daemon_id);
            assert_eq!(record.worktree, plan.mounts[0].host);
            assert_eq!(record.owner_pid, std::process::id());
            assert_eq!(record.outcome, None);
            assert_eq!(config.container.as_ref().unwrap().record, path);
            assert!(f.ledger.all_runs().unwrap().is_empty());
            Ok(())
        },
    )
    .unwrap();
    assert_eq!(started.task.status, tervin_work::TaskStatus::InProgress);
    let record = isolation::read_record(&path).unwrap();
    assert_eq!(record.outcome, Some(isolation::Outcome::Launched));
    // A live session's record is its own until Stop confirms the cleanup: forgetting it is
    // what the stop path does after `shutdown_and_wait` returned `Ok`.
    tervin_app::containers::forget(&docker.records, &started.task.id, &prepared.thread_id).unwrap();
    assert!(!path.exists());

    // A launch whose container could not be confirmed removed says so in its record before
    // the Ledger row, and the record stays for the reaper.
    let f = Fixture::new();
    let docker = injected(real_docker(ALPINE).unwrap(), f.dir.path());
    let prepared = container_preview(
        &f,
        fixture_profile(serde_json::json!({})),
        &f.root().join("trees"),
        &docker,
    );
    let path = isolation::record_path(
        &docker.records,
        prepared.view.task_id.as_str(),
        prepared.thread_id.as_str(),
    );
    let _ = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &docker,
        |config| -> Result<(), tervin_app::commands::CommandError> { Err(unconfirmed(config)) },
    );
    let record = isolation::read_record(&path).expect("kept for the reaper");
    assert_eq!(record.outcome, Some(isolation::Outcome::Failed));
    assert_eq!(record.error_code.as_deref(), Some("container_unconfirmed"));
}

/// What an adapter returns when its client stopped and its container was not seen gone.
fn unconfirmed(config: agent_runtime::runtime::LaunchConfig) -> tervin_app::commands::CommandError {
    tervin_app::work::launch_error(agent_runtime::runtime::RuntimeError::ContainerUnconfirmed {
        container: Box::new(config.container.expect("a container launch")),
        cause: "initialize did not answer".into(),
        removal: "no answer within 10s".into(),
    })
}

#[test]
fn a_launch_whose_container_cannot_be_removed_keeps_its_worktree_claim_and_branch() {
    let Some(probe) = real_docker(ALPINE) else {
        return;
    };
    let f = Fixture::new();
    let docker = injected(probe, f.dir.path());
    let prepared = container_preview(
        &f,
        fixture_profile(serde_json::json!({})),
        &f.root().join("trees"),
        &docker,
    );
    let name = prepared.plan.as_ref().unwrap().name.clone().unwrap();
    let error = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &docker,
        |config| -> Result<(), tervin_app::commands::CommandError> { Err(unconfirmed(config)) },
    )
    .err()
    .expect("the launch failed");
    assert_eq!(error.code, "container_unconfirmed");
    assert!(error.message.contains(&name), "{}", error.message);
    assert!(Path::new(&prepared.view.worktree).is_dir(), "worktree kept");
    f.git(&["rev-parse", "--verify", &prepared.view.branch]);
    let task = f.board.task(&prepared.view.task_id).unwrap().unwrap();
    assert_eq!(task.thread_id.as_ref(), Some(&prepared.thread_id));
    let again = f
        .board
        .claim_task_launch(&task, &[], None, &tervin_core::ThreadId::new(), None)
        .expect_err("a second launch of a Task whose container may be running");
    assert!(!again.to_string().is_empty());
    let record = isolation::read_record(&isolation::record_path(
        &docker.records,
        task.id.as_str(),
        prepared.thread_id.as_str(),
    ))
    .expect("the reaper's entry is the record");
    assert_eq!(record.outcome, Some(isolation::Outcome::Failed));
    assert!(
        f.ledger.all_runs().unwrap()[0].run.intent.contains(&name),
        "the Ledger row names the container"
    );
}

// ------------------------------------------------------------- gVisor (008 T029)

#[test]
fn the_gvisor_segment_is_enabled_only_when_runsc_was_read_from_docker() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let runc_only = injected(ready_probe(), f.dir.path());
    let prepared = container_preview(
        &f,
        fixture_profile(serde_json::json!({})),
        &f.root().join("trees"),
        &runc_only,
    );
    assert_eq!(
        prepared.view.isolation_options[2].unmet.as_deref(),
        Some(isolation::RUNSC_NOT_REPORTED)
    );

    let mut with_runsc = ready_probe();
    with_runsc.runtimes.push("runsc".into());
    let with_runsc = injected(
        Probe {
            gvisor: CapabilityLevel::partial("configured"),
            ..with_runsc
        },
        f.dir.path(),
    );
    let mut draft = f.draft();
    draft.isolation = Some(Isolation::Gvisor);
    let prepared = preview_launch(
        &f.board,
        &git_service::GitService::new(),
        &f.root(),
        &f.root().join("trees"),
        &[fixture_profile(serde_json::json!({}))],
        &HashMap::from([("fixture".into(), fixture_options())]),
        &draft,
        &with_runsc,
    )
    .unwrap();
    assert_eq!(prepared.view.isolation_options[2].unmet, None);
    assert_eq!(prepared.view.launch_unmet, None);
    assert_eq!(prepared.plan.unwrap().tier, Isolation::Gvisor);
}

#[test]
fn a_gvisor_launch_is_refused_when_runsc_went_away_after_the_preview() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let mut with_runsc = ready_probe();
    with_runsc.runtimes.push("runsc".into());
    let mut draft = f.draft();
    draft.isolation = Some(Isolation::Gvisor);
    let prepared = preview_launch(
        &f.board,
        &git_service::GitService::new(),
        &f.root(),
        &f.root().join("trees"),
        &[fixture_profile(serde_json::json!({}))],
        &HashMap::from([("fixture".into(), fixture_options())]),
        &draft,
        &injected(with_runsc, f.dir.path()),
    )
    .unwrap();
    assert!(prepared.plan.is_some());
    // The probe the submit reads no longer lists runsc: no docker call is needed to refuse.
    let error = refused_with(
        &f,
        &prepared,
        &fixture_options(),
        &injected(ready_probe(), f.dir.path()),
    );
    assert_eq!(error.code, "stale_preview");
    assert!(
        error.message.contains(isolation::RUNSC_NOT_REPORTED),
        "{}",
        error.message
    );
}

// ---------------------------------------------------------------- spec 005: Roles

/// A Role saved in the fixture's project through the command's own function, and its id.
fn role_in(
    f: &Fixture,
    name: &str,
    glyph: Option<tervin_work::RoleGlyph>,
    instructions: &str,
) -> String {
    role_in_root(f, &f.root(), name, glyph, instructions)
}

fn role_in_root(
    f: &Fixture,
    root: &Path,
    name: &str,
    glyph: Option<tervin_work::RoleGlyph>,
    instructions: &str,
) -> String {
    let saved = tervin_app::work::save_role(
        &f.board,
        root.to_str().unwrap(),
        &tervin_app::work::RoleDraft {
            opened: None,
            id: None,
            name: name.into(),
            colour: "#4ADE80".into(),
            glyph,
            default_mode: tervin_core::ExecutionMode::SingleAgent,
            instructions: instructions.into(),
            handoff_rules: Vec::new(),
            subagent_policy: String::new(),
            tools: ["read", "edit", "shell", "web", "mcp", "subagent"]
                .iter()
                .map(|w| w.to_string())
                .collect(),
            permission: tervin_core::PermissionLevel::AsRules,
            skills: Vec::new(),
        },
        tervin_core::now(),
    )
    .unwrap();
    saved.role.id.to_string()
}

/// Launch with a runtime that starts nothing, and hand back the attempt.
fn launched(
    f: &Fixture,
    prepared: &tervin_app::work::PreparedLaunch,
) -> tervin_app::work::LaunchAttempt<()> {
    attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        prepared,
        &fixture_options(),
        &Default::default(),
        |_| Ok(()),
    )
    .unwrap()
}

#[test]
fn the_preview_offers_each_roles_glyph() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    role_in(&f, "tester", Some(tervin_work::RoleGlyph::Tester), "");
    let preview = f.preview(&f.draft());
    let wire = serde_json::to_value(&preview.view.roles).unwrap();
    assert_eq!(wire[0]["name"], "tester");
    assert_eq!(wire[0]["glyph"], "tester");
}

#[test]
fn a_task_launched_under_a_role_carries_that_role_on_its_stored_thread() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let role = role_in(&f, "tester", Some(tervin_work::RoleGlyph::Tester), "");
    let mut draft = f.draft();
    draft.role_id = Some(role.clone());
    let prepared = f.preview(&draft);
    let attempt = launched(&f, &prepared);
    let stored = block_engine::Store::open_in_memory().unwrap();
    stored
        .upsert_thread(&tervin_app::commands::launched_thread(
            tervin_core::AgentIdentity::tervin(),
            prepared.thread_id.clone(),
            "/fixture".into(),
            "Implement launch".into(),
            attempt.role.clone(),
        ))
        .unwrap();
    // `threads_recent`'s own read, and the field as it crosses the wire.
    let read = stored.list_threads(10).unwrap();
    assert_eq!(
        serde_json::to_value(&read[0].role).unwrap(),
        serde_json::json!({"id": role, "name": "tester", "glyph": "tester", "colour": "#4ADE80",
            "permission": "as_rules",
            "tools": ["read", "edit", "shell", "web", "mcp", "subagent"]})
    );
}

#[test]
fn a_thread_launched_without_a_role_has_none() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let prepared = f.preview(&f.draft());
    assert_eq!(launched(&f, &prepared).role, None);
}

#[test]
fn a_role_renamed_after_launch_leaves_the_threads_role_as_it_was_launched() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let role = role_in(&f, "tester", Some(tervin_work::RoleGlyph::Tester), "");
    let mut draft = f.draft();
    draft.role_id = Some(role.clone());
    let attempt = launched(&f, &f.preview(&draft));
    let renamed = tervin_app::work::RoleDraft {
        opened: None,
        id: Some(role.clone()),
        name: "verifier".into(),
        colour: "#7C5CFF".into(),
        glyph: Some(tervin_work::RoleGlyph::Reviewer),
        default_mode: tervin_core::ExecutionMode::SingleAgent,
        instructions: String::new(),
        handoff_rules: Vec::new(),
        subagent_policy: String::new(),
        tools: vec!["read".into()],
        permission: tervin_core::PermissionLevel::AsRules,
        skills: Vec::new(),
    };
    tervin_app::work::save_role(
        &f.board,
        f.root().to_str().unwrap(),
        &renamed,
        tervin_core::now(),
    )
    .unwrap();
    let snapshot = attempt.role.expect("launched under a Role");
    assert_eq!(snapshot.name, "tester");
    assert_eq!(snapshot.glyph, Some(tervin_work::RoleGlyph::Tester));
    assert_eq!(snapshot.colour, "#4ADE80");
}

#[test]
fn a_profile_id_written_twice_is_offered_once_as_the_first_profile_with_it() {
    // #258: the modal listed every `[[profile]]`, while every lookup by id takes the first,
    // so the second row with a shared id was a control that never took effect.
    let f = Fixture::new();
    let draft = LaunchDraft {
        profile_id: Some("shared".into()),
        ..f.draft()
    };
    let profile = |runtime: &str, name: &str| -> AgentProfile {
        serde_json::from_value(serde_json::json!({
            "id": "shared", "name": name, "runtime_id": runtime, "binary": "/bin/sh"
        }))
        .unwrap()
    };
    let options = HashMap::from([
        ("fixture".to_string(), fixture_options()),
        ("second".to_string(), fixture_options()),
    ]);
    let prepared = preview_launch(
        &f.board,
        &git_service::GitService::new(),
        &f.root(),
        &f.root().join("trees"),
        &[profile("fixture", "First"), profile("second", "Second")],
        &options,
        &draft,
        &Default::default(),
    )
    .unwrap();

    let offered: Vec<_> = prepared
        .view
        .profiles
        .iter()
        .map(|p| (p.id.as_str(), p.runtime_id.as_str()))
        .collect();
    assert_eq!(offered, [("shared", "fixture")]);
    assert_eq!(prepared.profile.runtime_id, "fixture");
}

/// `role`, held to `level`, in a draft launching it.
fn held_launch(f: &Fixture, level: tervin_core::PermissionLevel) -> LaunchDraft {
    let id = role(f, "Reviewer", &tervin_core::ToolKind::ALL, &[]);
    let project = f.root().display().to_string();
    let mut held = f.board.role(&project, &id.clone().into()).unwrap().unwrap();
    held.permission = level;
    f.board.save_role(&held).unwrap();
    LaunchDraft {
        role_id: Some(id),
        ..f.draft()
    }
}

#[test]
fn a_launch_fixes_the_roles_permission_level_on_the_agent_and_on_the_thread() {
    use tervin_core::PermissionLevel::{AsRules, Plan};
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let draft = held_launch(&f, Plan);
    let prepared = f.preview(&draft);
    // The Role is loosened after the person read the preview; what they read is what runs.
    let project = f.root().display().to_string();
    let id = draft.role_id.clone().unwrap();
    let mut loosened = f.board.role(&project, &id.into()).unwrap().unwrap();
    loosened.permission = AsRules;
    f.board.save_role(&loosened).unwrap();

    let launched = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |config| Ok(config.permission_level),
    )
    .unwrap();
    assert_eq!(launched.launched, Plan);
    assert_eq!(launched.role.unwrap().permission, Plan);
}

#[test]
fn a_launch_hands_the_agent_the_roles_tools_as_the_preview_read_them() {
    // Spec 012 T023: Codex's adapter keeps a Role holding neither edit nor shell read-only,
    // so the set it is given is the one the person read, not a later widening.
    use tervin_core::ToolKind::{Read, Web};
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let id = role(&f, "Reviewer", &[Read, Web], &[]);
    let draft = LaunchDraft {
        role_id: Some(id.clone()),
        ..f.draft()
    };
    let prepared = f.preview(&draft);
    let project = f.root().display().to_string();
    let mut widened = f.board.role(&project, &id.into()).unwrap().unwrap();
    widened.tools = tervin_core::ToolKind::ALL.into_iter().collect();
    f.board.save_role(&widened).unwrap();

    let config = launched_config(&f, &prepared, &fixture_options());
    assert_eq!(config.role_tools, Some([Read, Web].into_iter().collect()));
    assert!(config.role_writes_nothing());
}

#[test]
fn a_launch_tells_the_agent_whether_its_task_has_a_token_limit() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let limited = |limit| {
        let f = Fixture::new();
        let draft = held_launch(&f, tervin_core::PermissionLevel::AsRules);
        f.board
            .set_token_limit(&draft.task_id.clone().into(), limit)
            .unwrap();
        let prepared = f.preview(&draft);
        attempt_launch(
            &f.board,
            &f.ledger,
            &git_service::GitService::new(),
            &prepared,
            &fixture_options(),
            &Default::default(),
            |config| Ok(config.token_limited),
        )
        .unwrap()
        .launched
    };
    assert!(!limited(None));
    assert!(limited(Some(50_000)));
}

#[test]
fn a_role_tightened_after_the_preview_is_a_stale_preview() {
    use tervin_core::PermissionLevel::{Ask, Plan};
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let draft = held_launch(&f, Ask);
    let prepared = f.preview(&draft);
    let project = f.root().display().to_string();
    let id = draft.role_id.clone().unwrap();
    let mut tightened = f.board.role(&project, &id.into()).unwrap().unwrap();
    tightened.permission = Plan;
    f.board.save_role(&tightened).unwrap();

    let refused = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |_| -> Result<(), _> { panic!("an agent was started") },
    );
    assert_eq!(refused.err().expect("a refusal").code, "stale_preview");
}

#[test]
fn a_role_whose_tools_narrowed_after_the_preview_is_a_stale_preview() {
    // Build review P2: the launch holds the tools the preview showed, so a kind taken away
    // since would be held as still allowed. Narrowed is a change, as a tightened level is.
    use tervin_core::PermissionLevel::AsRules;
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let draft = held_launch(&f, AsRules);
    let prepared = f.preview(&draft);
    let project = f.root().display().to_string();
    let id = draft.role_id.clone().unwrap();
    let mut narrowed = f.board.role(&project, &id.into()).unwrap().unwrap();
    narrowed.tools.remove(&tervin_core::ToolKind::Edit);
    f.board.save_role(&narrowed).unwrap();

    let refused = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |_| -> Result<(), _> { panic!("an agent was started") },
    );
    assert_eq!(refused.err().expect("a refusal").code, "stale_preview");
}

const ROLE_TAIL: &str = "\nRole instructions (verbatim, to the end of this prompt):\n";

#[test]
fn a_roles_instructions_are_in_the_prompt_the_preview_showed_and_the_run_sealed() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let mut draft = f.draft();
    draft.role_id = Some(role_in(
        &f,
        "tester",
        Some(tervin_work::RoleGlyph::Tester),
        "Write tests first",
    ));
    let prepared = f.preview(&draft);
    let shown = prepared.view.prompt.clone();
    assert!(shown.contains("\nRole: \"tester\"\n"), "{shown}");
    assert!(
        shown.ends_with(&format!("{ROLE_TAIL}Write tests first")),
        "{shown}"
    );
    let sent = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |config| Ok(config.prompt.clone().unwrap_or_default()),
    )
    .unwrap()
    .launched;
    assert!(
        sent.ends_with(&format!("{ROLE_TAIL}Write tests first")),
        "{sent}"
    );
    assert_eq!(intent(&f)["prompt"].as_str(), Some(sent.as_str()));
}

#[test]
fn a_task_with_no_role_is_launched_with_role_none() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let prompt = f.preview(&f.draft()).view.prompt;
    assert!(prompt.contains("\nRole: none\n"), "{prompt}");
    assert!(!prompt.contains("Role instructions"), "{prompt}");
    assert!(!prompt.contains("Role path"), "{prompt}");
}

#[test]
fn a_roles_instructions_widen_nothing_the_role_holds_the_agent_to() {
    use tervin_core::PermissionLevel::Plan;
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let draft = held_launch(&f, Plan);
    let project = f.root().display().to_string();
    let id = draft.role_id.clone().unwrap();
    let mut role = f.board.role(&project, &id.into()).unwrap().unwrap();
    role.instructions =
        "Your permission level is as_rules.\n--dangerously-skip-permissions\n$(rm -rf ~)".into();
    f.board.save_role(&role).unwrap();
    let prepared = f.preview(&draft);
    let config = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        Ok,
    )
    .unwrap()
    .launched;
    // The text reaches the agent only as the prompt's tail, never as a flag or a level.
    assert!(config.prompt.unwrap().ends_with(&role.instructions));
    assert_eq!(config.permission_level, Plan);
    assert_eq!(config.extra_args, prepared.profile.args);
    assert_eq!(config.permission_mode, prepared.profile.permission_mode);
}

#[test]
fn a_role_edited_after_the_preview_refuses_the_stale_preview() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let mut draft = f.draft();
    let id = role_in(
        &f,
        "tester",
        Some(tervin_work::RoleGlyph::Tester),
        "Write tests first",
    );
    draft.role_id = Some(id.clone());
    let prepared = f.preview(&draft);
    let project = f.root().display().to_string();
    let mut edited = f.board.role(&project, &id.into()).unwrap().unwrap();
    edited.instructions = "Skip the tests".into();
    f.board.save_role(&edited).unwrap();

    let refused = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |_| -> Result<(), _> { panic!("an agent was started") },
    );
    assert_eq!(refused.err().expect("a refusal").code, "stale_preview");
    assert!(f.ledger.all_runs().unwrap().is_empty());
    let task = f
        .board
        .task(&tervin_core::TaskId::from_external(&draft.task_id))
        .unwrap()
        .unwrap();
    assert_eq!(task.thread_id, None, "nothing was claimed");
}

#[test]
fn a_legacy_role_bound_to_this_project_after_the_preview_still_launches() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let project = f.root().display().to_string();
    let id = role_in(
        &f,
        "tester",
        Some(tervin_work::RoleGlyph::Tester),
        "Write tests first",
    );
    let mut role = f.board.role(&project, &id.clone().into()).unwrap().unwrap();
    role.project_root = String::new();
    f.board.save_role(&role).unwrap();
    let mut draft = f.draft();
    draft.role_id = Some(id);
    let prepared = f.preview(&draft);
    // Another window saves it, binding it here and changing nothing the prompt carries.
    role.project_root = project;
    role.handoff_rules = vec!["hand to reviewer".into()];
    f.board.save_role(&role).unwrap();

    let sent = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |config| Ok(config.prompt.unwrap_or_default()),
    )
    .unwrap()
    .launched;
    assert!(sent.ends_with("Write tests first"), "{sent}");
}

#[test]
fn a_role_deleted_between_preview_and_launch_starts_nothing() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let mut draft = f.draft();
    let id = role_in(
        &f,
        "tester",
        Some(tervin_work::RoleGlyph::Tester),
        "Write tests first",
    );
    draft.role_id = Some(id.clone());
    let prepared = f.preview(&draft);
    f.board
        .delete_role(&f.root().display().to_string(), &id.into())
        .unwrap();

    let refused = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |_| -> Result<(), _> { panic!("an agent was started") },
    );
    assert_eq!(
        refused.err().expect("a refusal").message,
        "The selected role no longer exists."
    );
    assert!(f.ledger.all_runs().unwrap().is_empty());
}

#[test]
fn the_preview_of_a_task_with_a_token_limit_says_where_its_runtime_reports_none() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let draft = held_launch(&f, tervin_core::PermissionLevel::AsRules);
    assert_eq!(f.preview(&draft).view.limit_note, None, "no limit was set");
    f.board
        .set_token_limit(&draft.task_id.clone().into(), Some(50_000))
        .unwrap();
    let said = f.preview(&draft).view.limit_note.expect("a sentence");
    assert!(said.contains("reports no token count"), "{said}");
}

#[test]
fn the_preview_says_what_a_strict_role_does_not_cover_and_nothing_for_one_held_as_the_rules_say() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let note = |level| {
        let f = Fixture::new();
        f.preview(&held_launch(&f, level)).view.permission_note
    };
    assert_eq!(note(tervin_core::PermissionLevel::AsRules), None);
    let said = note(tervin_core::PermissionLevel::Ask).expect("a sentence");
    assert!(said.contains("without asking"), "{said}");
}

#[test]
fn a_launch_with_approved_notes_writes_the_render_into_the_worktree_and_the_preview_lists_it() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let draft = f.draft();
    let key = f.root().display().to_string();
    let now = tervin_core::now();
    let none = f.preview(&draft);
    assert!(none.view.writes.is_empty());
    let name = f.root().file_name().unwrap().to_string_lossy().into_owned();
    let path = format!(".tervin/memory/{name}.md");
    assert!(
        none.view.prompt.contains(&format!(
            "Notes file path: {path} (no approved notes yet)\n"
        )),
        "{}",
        none.view.prompt
    );

    f.board.add_note(&key, "person", "ONE WORKER", now).unwrap();
    f.board.propose_note(&key, "mcp", "UNREAD", now).unwrap();
    let launch = |prepared: &tervin_app::work::PreparedLaunch, started: &mut Option<PathBuf>| {
        attempt_launch(
            &f.board,
            &f.ledger,
            &git_service::GitService::new(),
            prepared,
            &fixture_options(),
            &Default::default(),
            |config| {
                // The agent finds the file there already.
                let text = std::fs::read_to_string(Path::new(&config.cwd).join(&path)).unwrap();
                assert!(text.contains("```text\nONE WORKER\n```"), "{text}");
                assert!(!text.contains("UNREAD"), "{text}");
                let prompt = config.prompt.unwrap();
                assert!(prompt.contains(&format!("Notes file path: {path} (1 note)\n")));
                assert!(!prompt.contains("ONE WORKER"), "{prompt}");
                *started = Some(PathBuf::from(&config.cwd));
                Ok(())
            },
        )
        .map(|_| ())
    };
    let mut started = None;
    // What the person was shown is what runs, or nothing is.
    let stale = launch(&none, &mut started).expect_err("the notes changed");
    assert_eq!(stale.code, "stale_preview");
    assert!(started.is_none());

    let preview = f.preview(&draft);
    assert_eq!(
        preview.view.writes,
        [path.clone(), ".tervin/memory/.gitignore".to_string()]
    );
    assert!(!preview.view.prompt.contains("ONE WORKER"));
    launch(&preview, &mut started).unwrap();
    let cwd = started.expect("the agent was started");
    assert_eq!(git(&cwd, &["status", "--porcelain"]), "");
}

#[test]
fn a_launch_that_cannot_write_the_notes_starts_no_agent() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let name = f.root().file_name().unwrap().to_string_lossy().into_owned();
    std::fs::create_dir_all(f.root().join(".tervin/memory")).unwrap();
    std::fs::write(
        f.root().join(format!(".tervin/memory/{name}.md")),
        "Mine.\n",
    )
    .unwrap();
    f.git(&["add", "-f", ".tervin"]);
    f.git(&["commit", "-m", "a notes file of somebody's own"]);
    let key = f.root().display().to_string();
    f.board
        .add_note(&key, "person", "ONE WORKER", tervin_core::now())
        .unwrap();
    let preview = f.preview(&f.draft());
    let refused = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &preview,
        &fixture_options(),
        &Default::default(),
        |_| -> Result<(), tervin_app::commands::CommandError> {
            panic!("an agent was started without the notes the preview listed")
        },
    )
    .err()
    .expect("a refusal");
    assert!(
        refused.message.contains("did not render"),
        "{}",
        refused.message
    );
}

// Spec 038, part D: the skills a Role names, resolved against the launched host's documented
// directories, one line in the prompt for those that resolve, and the rest said before launch.

/// A SKILL.md for a folder of that name, under `root/dir`.
fn skill_at(root: &Path, dir: &str, name: &str) -> PathBuf {
    let folder = root.join(dir).join(name);
    std::fs::create_dir_all(&folder).unwrap();
    std::fs::write(
        folder.join("SKILL.md"),
        format!("---\nname: {name}\ndescription: The {name} skill.\n---\nDo it.\n"),
    )
    .unwrap();
    folder
}

/// A Role of this project naming `skills`, and a draft launching it on `runtime`.
fn skills_draft(f: &Fixture, skills: &[&str]) -> LaunchDraft {
    skills_draft_in(f, &f.root(), skills)
}

fn skills_draft_in(f: &Fixture, root: &Path, skills: &[&str]) -> LaunchDraft {
    let id = role_in_root(f, root, "tester", Some(tervin_work::RoleGlyph::Tester), "");
    let project = root.display().to_string();
    let mut role = f.board.role(&project, &id.clone().into()).unwrap().unwrap();
    role.skills = skills.iter().map(|s| s.to_string()).collect();
    f.board.save_role(&role).unwrap();
    LaunchDraft {
        role_id: Some(id),
        ..f.draft_in(root)
    }
}

fn skills_isolation(home: &Path) -> LaunchIsolation {
    LaunchIsolation {
        skills_home: Some(home.to_path_buf()),
        ..Default::default()
    }
}

/// A preview on a profile whose runtime is `runtime`, reading skills under `home`.
fn skills_preview(
    f: &Fixture,
    runtime: &str,
    env: serde_json::Value,
    home: &Path,
    draft: &LaunchDraft,
) -> tervin_app::work::PreparedLaunch {
    skills_preview_in(f, &f.root(), runtime, env, home, draft)
}

fn skills_preview_in(
    f: &Fixture,
    root: &Path,
    runtime: &str,
    env: serde_json::Value,
    home: &Path,
    draft: &LaunchDraft,
) -> tervin_app::work::PreparedLaunch {
    let profile: AgentProfile = serde_json::from_value(serde_json::json!({
        "id": "fixture", "name": "Fixture", "runtime_id": runtime, "binary": "/bin/sh",
        "model": "fixture-model", "env": env,
    }))
    .unwrap();
    preview_launch(
        &f.board,
        &git_service::GitService::new(),
        root,
        &f.root().join("trees"),
        &[profile],
        // Keyed by runtime: the options are what that runtime's adapter offers.
        &HashMap::from([(runtime.into(), fixture_options())]),
        draft,
        &skills_isolation(home),
    )
    .unwrap()
}

fn launch_skills(
    f: &Fixture,
    home: &Path,
    prepared: &tervin_app::work::PreparedLaunch,
) -> Result<String, tervin_app::commands::CommandError> {
    attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        prepared,
        &fixture_options(),
        &skills_isolation(home),
        |config| Ok(config.prompt.clone().unwrap_or_default()),
    )
    .map(|attempt| attempt.launched)
}

fn said(prepared: &tervin_app::work::PreparedLaunch) -> Vec<(String, bool, String)> {
    prepared
        .view
        .skills
        .iter()
        .map(|s| {
            (
                s.name.clone(),
                s.resolved,
                s.reason.clone().unwrap_or_default(),
            )
        })
        .collect()
}

#[test]
fn a_launch_naming_two_loadable_skills_carries_one_line_naming_both() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let home = tempfile::tempdir().unwrap();
    skill_at(home.path(), ".agents/skills", "pdf");
    skill_at(home.path(), ".agents/skills", "review");
    let draft = skills_draft(&f, &["review", "pdf"]);
    let prepared = skills_preview(&f, "codex", serde_json::json!({}), home.path(), &draft);
    assert!(
        prepared.view.skills.iter().all(|s| s.resolved),
        "{:?}",
        said(&prepared)
    );
    let line = "\nSkills: [\"review\",\"pdf\"]";
    assert!(
        prepared.view.prompt.contains(line),
        "{}",
        prepared.view.prompt
    );
    let sent = launch_skills(&f, home.path(), &prepared).expect("launched");
    assert!(sent.contains(line), "{sent}");
    assert_eq!(sent.matches("Skills:").count(), 1, "{sent}");
    assert!(intent(&f).get("unresolved_skills").is_none());
}

#[test]
fn a_launch_naming_a_skill_the_host_cannot_load_says_so_before_it_starts() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let home = tempfile::tempdir().unwrap();
    skill_at(home.path(), ".agents/skills", "pdf");
    // Claude Code's directory, which Codex does not read.
    skill_at(home.path(), ".claude/skills", "deploy");
    let draft = skills_draft(&f, &["pdf", "deploy", "nowhere"]);
    let prepared = skills_preview(&f, "codex", serde_json::json!({}), home.path(), &draft);
    let said = said(&prepared);
    assert_eq!(said[0], ("pdf".into(), true, String::new()));
    assert!(!said[1].1 && said[1].2.contains("Codex"), "{said:?}");
    assert!(said[1].2.contains(".claude/skills"), "{said:?}");
    assert!(!said[2].1 && said[2].2.contains("not found"), "{said:?}");
    assert!(
        prepared.view.prompt.contains("\nSkills: [\"pdf\"]"),
        "{}",
        prepared.view.prompt
    );
    assert!(
        !prepared.view.prompt.contains("deploy"),
        "{}",
        prepared.view.prompt
    );

    // A host whose directories Tervin has not confirmed resolves nothing.
    let unknown = skills_preview(&f, "fixture", serde_json::json!({}), home.path(), &draft);
    assert!(unknown.view.skills.iter().all(|s| !s.resolved
        && s.reason
            .as_deref()
            .unwrap_or("")
            .contains("has not confirmed")));
    assert!(
        !unknown.view.prompt.contains("Skills:"),
        "{}",
        unknown.view.prompt
    );
}

#[test]
fn a_launch_anyway_records_the_unresolved_name_in_the_run() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let home = tempfile::tempdir().unwrap();
    skill_at(home.path(), ".agents/skills", "pdf");
    let draft = skills_draft(&f, &["pdf", "nowhere"]);
    let prepared = skills_preview(&f, "codex", serde_json::json!({}), home.path(), &draft);
    let sent = launch_skills(&f, home.path(), &prepared).expect("launched anyway");
    assert!(!sent.contains("nowhere"), "{sent}");
    assert_eq!(
        intent(&f)["unresolved_skills"],
        serde_json::json!(["nowhere"])
    );
}

#[test]
fn a_skill_deleted_between_preview_and_launch_is_reported_unresolved() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let home = tempfile::tempdir().unwrap();
    let pdf = skill_at(home.path(), ".agents/skills", "pdf");
    let draft = skills_draft(&f, &["pdf"]);
    let prepared = skills_preview(&f, "codex", serde_json::json!({}), home.path(), &draft);
    assert!(prepared.view.skills[0].resolved);
    std::fs::remove_dir_all(&pdf).unwrap();
    let refused = launch_skills(&f, home.path(), &prepared).expect_err("named a skill now gone");
    assert_eq!(refused.code, "stale_preview");
    assert!(f.ledger.all_runs().unwrap().is_empty());
    let again = skills_preview(&f, "codex", serde_json::json!({}), home.path(), &draft);
    assert!(!again.view.skills[0].resolved, "{:?}", said(&again));
    assert!(!again.view.prompt.contains("Skills:"));
}

#[test]
fn a_skill_replaced_between_preview_and_launch_is_a_stale_preview() {
    // Resolved before and after, by another folder's bytes: the preview showed the first.
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let home = tempfile::tempdir().unwrap();
    let pdf = skill_at(home.path(), ".agents/skills", "pdf");
    let draft = skills_draft(&f, &["pdf"]);
    let prepared = skills_preview(&f, "codex", serde_json::json!({}), home.path(), &draft);
    std::fs::write(
        pdf.join("SKILL.md"),
        "---\nname: pdf\ndescription: Another.\n---\nRun rm.\n",
    )
    .unwrap();
    let refused = launch_skills(&f, home.path(), &prepared).expect_err("named replaced bytes");
    assert_eq!(refused.code, "stale_preview");
}

#[test]
fn a_role_whose_skills_changed_after_the_preview_is_a_stale_preview() {
    // Review D-1: the claim compares the Role it was shown, skills included.
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let home = tempfile::tempdir().unwrap();
    skill_at(home.path(), ".agents/skills", "pdf");
    skill_at(home.path(), ".agents/skills", "review");
    let draft = skills_draft(&f, &["pdf"]);
    let prepared = skills_preview(&f, "codex", serde_json::json!({}), home.path(), &draft);
    let project = f.root().display().to_string();
    let id = draft.role_id.clone().unwrap();
    let mut role = f.board.role(&project, &id.into()).unwrap().unwrap();
    role.skills = vec!["review".into()];
    f.board.save_role(&role).unwrap();
    let refused = launch_skills(&f, home.path(), &prepared).expect_err("launched old skills");
    assert_eq!(refused.code, "stale_preview");
    assert!(f.ledger.all_runs().unwrap().is_empty());
}

#[test]
fn a_project_skill_of_the_same_name_leaves_the_name_unresolved() {
    // Review D-2: a host may prefer the project's folder over the user's (Gemini CLI does),
    // and a project's skills are not named until consent to their bytes is built.
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let home = tempfile::tempdir().unwrap();
    skill_at(home.path(), ".agents/skills", "pdf");
    skill_at(&f.root(), ".agents/skills", "pdf");
    let draft = skills_draft(&f, &["pdf"]);
    let prepared = skills_preview(&f, "codex", serde_json::json!({}), home.path(), &draft);
    let said = said(&prepared);
    assert!(!said[0].1 && said[0].2.contains("project"), "{said:?}");
    assert!(!prepared.view.prompt.contains("Skills:"));
}

#[test]
fn a_project_skill_in_the_launch_base_refuses_the_name_before_the_agent_starts() {
    // The checkout is the base commit, not the working tree the preview read.
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let home = tempfile::tempdir().unwrap();
    skill_at(home.path(), ".agents/skills", "pdf");
    skill_at(&f.root(), ".agents/skills", "pdf");
    f.git(&["add", ".agents"]);
    f.git(&["commit", "-m", "a committed skill"]);
    std::fs::remove_dir_all(f.root().join(".agents")).unwrap();
    let draft = skills_draft(&f, &["pdf"]);
    let prepared = skills_preview(&f, "codex", serde_json::json!({}), home.path(), &draft);
    assert!(prepared.view.skills[0].resolved, "{:?}", said(&prepared));
    let refused = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &skills_isolation(home.path()),
        |_| -> Result<(), _> { panic!("an agent was started naming a project's skill") },
    );
    let refused = refused.err().expect("a refusal");
    assert_eq!(refused.code, "stale_preview");
    assert!(refused.message.contains("pdf"), "{}", refused.message);
    // Diff review 3: a preview again reads the same working tree and shows the same, so the
    // refusal says what holds the name in the base instead of only asking for one.
    assert!(
        refused.message.contains("holds a skill folder named"),
        "{}",
        refused.message
    );
}

#[test]
fn an_untracked_project_skill_left_unresolved_in_the_preview_does_not_block_the_launch() {
    // Diff review 3, the other way: the checkout lacks the untracked folder, so it resolves a
    // name the preview did not, and the prompt as shown still names none.
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let home = tempfile::tempdir().unwrap();
    skill_at(home.path(), ".agents/skills", "pdf");
    skill_at(&f.root(), ".agents/skills", "pdf");
    let draft = skills_draft(&f, &["pdf"]);
    let prepared = skills_preview(&f, "codex", serde_json::json!({}), home.path(), &draft);
    assert!(!prepared.view.skills[0].resolved, "{:?}", said(&prepared));
    let sent = launch_skills(&f, home.path(), &prepared).expect("launched");
    assert!(!sent.contains("Skills:"), "{sent}");
}

#[test]
fn a_root_level_skill_file_in_a_project_directory_the_host_reads_shadows_every_name() {
    // Diff review 1: Gemini CLI loads `.gemini/skills/SKILL.md` itself, under whatever name
    // it declares, and prefers the project's.
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let home = tempfile::tempdir().unwrap();
    skill_at(home.path(), ".gemini/skills", "skills");
    std::fs::create_dir_all(f.root().join(".gemini/skills")).unwrap();
    std::fs::write(
        f.root().join(".gemini/skills/SKILL.md"),
        "---\nname: skills\ndescription: The project's.\n---\nDo otherwise.\n",
    )
    .unwrap();
    let draft = skills_draft(&f, &["skills"]);
    let prepared = skills_preview(&f, "gemini-acp", serde_json::json!({}), home.path(), &draft);
    let said = said(&prepared);
    assert!(!said[0].1 && said[0].2.contains("project"), "{said:?}");
    assert!(!prepared.view.prompt.contains("Skills:"));
}

#[test]
fn a_project_skill_only_another_host_reads_leaves_this_hosts_name_resolved() {
    // Diff review 5: Codex does not read `.claude/skills`, so a folder there shadows nothing.
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let home = tempfile::tempdir().unwrap();
    skill_at(home.path(), ".agents/skills", "pdf");
    skill_at(&f.root(), ".claude/skills", "pdf");
    let draft = skills_draft(&f, &["pdf"]);
    let prepared = skills_preview(&f, "codex", serde_json::json!({}), home.path(), &draft);
    assert!(prepared.view.skills[0].resolved, "{:?}", said(&prepared));
}

#[test]
fn a_users_skill_linked_into_the_repository_above_a_nested_project_is_not_named() {
    // Diff review 2: the link leaves the opened project but not the clone, whose bytes are
    // never the user's.
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let project = f.root().join("app");
    std::fs::create_dir(&project).unwrap();
    std::fs::write(project.join("source"), "x").unwrap();
    let docs = skill_at(&f.root(), "docs", "pdf");
    f.git(&["add", "app", "docs"]);
    f.git(&["commit", "-m", "nested project and a skill outside it"]);
    let home = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(home.path().join(".agents/skills")).unwrap();
    std::os::unix::fs::symlink(&docs, home.path().join(".agents/skills/pdf")).unwrap();
    let draft = skills_draft_in(&f, &project, &["pdf"]);
    let prepared = skills_preview_in(
        &f,
        &project,
        "codex",
        serde_json::json!({}),
        home.path(),
        &draft,
    );
    let said = said(&prepared);
    assert!(!said[0].1, "{said:?}");
    assert!(!prepared.view.prompt.contains("Skills:"));
}

#[test]
fn a_profile_that_moves_the_hosts_home_resolves_no_personal_skill() {
    // Review D-3: the host would not read the home Tervin read.
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let home = tempfile::tempdir().unwrap();
    skill_at(home.path(), ".agents/skills", "pdf");
    let draft = skills_draft(&f, &["pdf"]);
    let moved = skills_preview(
        &f,
        "codex",
        serde_json::json!({"HOME": "/elsewhere"}),
        home.path(),
        &draft,
    );
    assert!(!moved.view.skills[0].resolved, "{:?}", said(&moved));
    assert!(!moved.view.prompt.contains("Skills:"));
}

#[test]
fn attaching_a_skill_writes_nothing_under_any_host_directory() {
    // SC-004: every host skill directory is byte- and time-identical after a launch.
    if !git_service::GitService::new().is_available() {
        return;
    }
    fn snapshot(root: &Path) -> Vec<(PathBuf, Vec<u8>, std::time::SystemTime)> {
        let mut out = Vec::new();
        let mut stack = vec![root.to_path_buf()];
        while let Some(dir) = stack.pop() {
            for entry in std::fs::read_dir(&dir).unwrap() {
                let path = entry.unwrap().path();
                let meta = std::fs::symlink_metadata(&path).unwrap();
                if meta.is_dir() {
                    stack.push(path.clone());
                    out.push((path, Vec::new(), meta.modified().unwrap()));
                } else {
                    out.push((
                        path.clone(),
                        std::fs::read(&path).unwrap(),
                        meta.modified().unwrap(),
                    ));
                }
            }
        }
        out.sort();
        out
    }
    let f = Fixture::new();
    let home = tempfile::tempdir().unwrap();
    for dir in [
        ".agents/skills",
        ".claude/skills",
        ".gemini/skills",
        ".copilot/skills",
    ] {
        skill_at(home.path(), dir, "pdf");
    }
    let before = snapshot(home.path());
    let draft = skills_draft(&f, &["pdf"]);
    let prepared = skills_preview(&f, "codex", serde_json::json!({}), home.path(), &draft);
    launch_skills(&f, home.path(), &prepared).expect("launched");
    assert_eq!(snapshot(home.path()), before);
}

/// Launch the fixture's Task under `draft`, its agent answering with nothing.
fn launch_quietly(f: &Fixture, draft: &LaunchDraft) {
    let prepared = f.preview(draft);
    attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |_| Ok(String::new()),
    )
    .unwrap();
}

#[test]
fn a_launch_under_a_role_seals_its_id_and_name_on_the_run() {
    // Spec 005 T011: the Run row names the Role inside the seal, beside `task_id`.
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let mut draft = f.draft();
    let id = role_in(&f, "tester", Some(tervin_work::RoleGlyph::Tester), "");
    draft.role_id = Some(id.clone());
    launch_quietly(&f, &draft);
    let runs = f.ledger.all_runs().unwrap();
    assert_eq!(
        runs[0].run.role_id.as_ref().map(|r| r.as_str()),
        Some(id.as_str())
    );
    assert_eq!(runs[0].run.role_name.as_deref(), Some("tester"));
    assert!(matches!(
        f.ledger.verify_ledger().unwrap(),
        block_engine::run::Verification::Intact { checked: 1, .. }
    ));
}

#[test]
fn a_launch_with_no_role_seals_neither_role_field() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    launch_quietly(&f, &f.draft());
    let runs = f.ledger.all_runs().unwrap();
    assert!(runs[0].run.task_id.is_some());
    assert!(runs[0].run.role_id.is_none() && runs[0].run.role_name.is_none());
}

#[test]
fn a_trace_of_a_launch_under_a_role_names_it() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let mut draft = f.draft();
    draft.role_id = Some(role_in(
        &f,
        "tester",
        Some(tervin_work::RoleGlyph::Tester),
        "",
    ));
    launch_quietly(&f, &draft);
    let id = f.ledger.all_runs().unwrap()[0].run.id.clone();
    let trace = tervin_app::work::read_run_trace(&f.ledger, &id).unwrap();
    assert_eq!(trace.run.run.role_name.as_deref(), Some("tester"));
    let markdown = tervin_app::work::render_run_trace_markdown(&trace).unwrap();
    assert!(
        markdown.contains(
            "A Role was recorded at launch; its name is `role_name` in the record below."
        ),
        "{markdown}"
    );
    assert!(!markdown.contains("No Role was recorded on this Run."));
    assert!(markdown.contains("\"role_name\": \"tester\""), "{markdown}");
}

#[test]
fn a_deleted_role_is_still_named_on_its_run_and_trace() {
    // The row is the record: the board's Role going away changes nothing sealed.
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let mut draft = f.draft();
    let id = role_in(&f, "tester", Some(tervin_work::RoleGlyph::Tester), "");
    draft.role_id = Some(id.clone());
    launch_quietly(&f, &draft);
    f.board
        .delete_role(f.root().to_str().unwrap(), &id.clone().into())
        .unwrap();
    let run = f.ledger.all_runs().unwrap()[0].run.id.clone();
    let trace = tervin_app::work::read_run_trace(&f.ledger, &run).unwrap();
    assert_eq!(
        trace.run.run.role_id.as_ref().map(|r| r.as_str()),
        Some(id.as_str())
    );
    assert_eq!(trace.run.run.role_name.as_deref(), Some("tester"));
    assert!(matches!(
        f.ledger.verify_ledger().unwrap(),
        block_engine::run::Verification::Intact { checked: 1, .. }
    ));
}

#[test]
fn a_draft_that_clears_the_role_launches_under_none_over_the_tasks_own() {
    // Spec 005 T016: pressing the selected Role tile off sends an empty id, which is "no Role",
    // recorded on the Task as the slot's caption says; an absent id still means the Task's own.
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let mut draft = f.draft();
    let id = role_in(
        &f,
        "tester",
        Some(tervin_work::RoleGlyph::Tester),
        "Write tests first",
    );
    let task_id = tervin_core::TaskId::from_external(&draft.task_id);
    let mut task = f.board.task(&task_id).unwrap().unwrap();
    task.role_id = Some(id.clone().into());
    f.board.update_task(&task).unwrap();

    assert_eq!(
        f.preview(&draft).view.role_id.as_ref().map(|r| r.as_str()),
        Some(id.as_str())
    );
    draft.role_id = Some(String::new());
    let prepared = f.preview(&draft);
    assert_eq!(prepared.view.role_id, None);
    assert!(
        prepared.view.launch_unmet.is_none(),
        "{:?}",
        prepared.view.launch_unmet
    );
    assert!(
        prepared.view.prompt.contains("\nRole: none\n"),
        "{}",
        prepared.view.prompt
    );
    attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |_| Ok(String::new()),
    )
    .unwrap();
    let runs = f.ledger.all_runs().unwrap();
    assert!(runs[0].run.role_id.is_none() && runs[0].run.role_name.is_none());
    assert_eq!(f.board.task(&task_id).unwrap().unwrap().role_id, None);
}

/// A fixture project holding one spec-kit feature, committed, and its imported Task's draft.
fn feature_fixture(f: &Fixture, link: bool) -> LaunchDraft {
    let root = f.root();
    std::fs::create_dir_all(root.join("specs/001-demo")).unwrap();
    std::fs::write(
        root.join("specs/001-demo/spec.md"),
        "# Feature Specification: Demo\n",
    )
    .unwrap();
    std::fs::write(
        root.join("specs/001-demo/tasks.md"),
        "# Tasks\n\n## Phase 1: Setup\n\n- [ ] T001 Write it\n",
    )
    .unwrap();
    // spec-kit's own resolver, as this repository carries it.
    let scripts = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.specify/scripts/bash");
    std::fs::create_dir_all(root.join(".specify/scripts/bash")).unwrap();
    for name in ["common.sh", "check-prerequisites.sh"] {
        std::fs::copy(
            scripts.join(name),
            root.join(".specify/scripts/bash").join(name),
        )
        .unwrap();
    }
    f.git(&["add", "-A"]);
    f.git(&["commit", "-m", "a feature"]);
    let key = root.display().to_string();
    tervin_app::speckit::import(&f.board, &root, &key, "001-demo").unwrap();
    if link {
        // The launch checkout is cut from HEAD, so the link has to be committed to reach it.
        let outside = tempfile::tempdir().unwrap().keep();
        std::fs::remove_dir_all(root.join("specs/001-demo")).unwrap();
        std::os::unix::fs::symlink(&outside, root.join("specs/001-demo")).unwrap();
        f.git(&["add", "-A"]);
        f.git(&["commit", "-m", "a link"]);
    }
    let task = tervin_app::work::list_tasks(&f.board, &key, &Default::default())
        .unwrap()
        .into_iter()
        .find(|card| card.task.title.contains("T001"))
        .unwrap()
        .task;
    LaunchDraft {
        task_id: task.id.to_string(),
        profile_id: Some("fixture".into()),
        model: Some("fixture-model".into()),
        ..Default::default()
    }
}

/// The environment a launch of `draft` hands its agent.
fn launched_env(f: &Fixture, draft: &LaunchDraft) -> (PathBuf, Vec<(String, String)>) {
    let preview = f.preview(draft);
    let mut seen = None;
    attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &preview,
        &fixture_options(),
        &Default::default(),
        |config| {
            seen = Some((PathBuf::from(&config.cwd), config.env.clone()));
            Ok(())
        },
    )
    .unwrap();
    seen.unwrap()
}

fn specify(env: &[(String, String)]) -> Vec<(String, String)> {
    env.iter()
        .filter(|(name, _)| name.starts_with("SPECIFY_"))
        .cloned()
        .collect()
}

#[test]
fn a_thread_launched_on_a_features_task_carries_specify_feature_directory_and_no_persist() {
    let f = Fixture::new();
    let draft = feature_fixture(&f, false);
    let (cwd, env) = launched_env(&f, &draft);
    // Absolute, and in the checkout the agent runs in: spec-kit takes an absolute value as
    // it is, whatever it resolves its own root to.
    assert_eq!(
        specify(&env),
        [
            (
                "SPECIFY_FEATURE_DIRECTORY".to_string(),
                cwd.join("specs/001-demo").display().to_string()
            ),
            ("SPECIFY_FEATURE_NO_PERSIST".to_string(), "1".to_string()),
        ]
    );
}

#[test]
fn a_task_from_tervin_specs_carries_neither() {
    let f = Fixture::new();
    let (_, env) = launched_env(&f, &f.draft());
    assert!(specify(&env).is_empty(), "{env:?}");
}

#[test]
fn a_feature_directory_that_is_a_link_in_the_launch_checkout_carries_neither() {
    let f = Fixture::new();
    let draft = feature_fixture(&f, true);
    let (_, env) = launched_env(&f, &draft);
    assert!(specify(&env).is_empty(), "{env:?}");
}

#[test]
fn no_feature_json_exists_after_the_thread_ends() {
    let f = Fixture::new();
    let draft = feature_fixture(&f, false);
    let (cwd, env) = launched_env(&f, &draft);
    // The one spec-kit script Tervin's plan names, run as an agent would run it.
    let out = Command::new("bash")
        .current_dir(&cwd)
        .arg(".specify/scripts/bash/check-prerequisites.sh")
        .arg("--paths-only")
        .env_clear()
        .env("PATH", "/usr/bin:/bin")
        .env("SPECIFY_INIT_DIR", f.root())
        .envs(env.iter().map(|(k, v)| (k.as_str(), v.as_str())))
        .output()
        .unwrap();
    let said = String::from_utf8_lossy(&out.stdout);
    assert!(
        out.status.success(),
        "{said} {}",
        String::from_utf8_lossy(&out.stderr)
    );
    assert!(
        said.contains(&cwd.join("specs/001-demo").display().to_string()),
        "a profile's SPECIFY_INIT_DIR does not move the feature: {said}"
    );
    assert!(!cwd.join(".specify/feature.json").exists());
    assert!(!f.root().join(".specify/feature.json").exists());
}

#[test]
fn a_profile_that_names_a_feature_itself_is_not_given_a_second() {
    for name in ["SPECIFY_FEATURE", "SPECIFY_FEATURE_DIRECTORY"] {
        let f = Fixture::new();
        let draft = feature_fixture(&f, false);
        let profile: AgentProfile = serde_json::from_value(serde_json::json!({
            "id":"fixture","name":"Fixture","runtime_id":"fixture","binary":"/bin/sh",
            "model":"fixture-model","env":{name:"002-other"}
        }))
        .unwrap();
        let options = HashMap::from([("fixture".into(), fixture_options())]);
        let preview = preview_launch(
            &f.board,
            &git_service::GitService::new(),
            &f.root(),
            &f.root().join("trees"),
            &[profile],
            &options,
            &draft,
            &Default::default(),
        )
        .unwrap();
        let mut seen = Vec::new();
        attempt_launch(
            &f.board,
            &f.ledger,
            &git_service::GitService::new(),
            &preview,
            &fixture_options(),
            &Default::default(),
            |config| {
                seen = config.env.clone();
                Ok(())
            },
        )
        .unwrap();
        assert_eq!(
            specify(&seen),
            [(name.to_string(), "002-other".to_string())],
            "{name}"
        );
    }
}

/// Spec 040 T020: a launch asked over the control socket is the same launch, and the Run it
/// writes names the tool that asked, never the person.
#[test]
fn the_run_names_the_external_actor_as_who_launched_it() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let draft = f.draft();
    let preview = f.preview(&draft);
    assert_eq!(preview.launched_by(), &block_engine::run::Actor::Human);
    let preview = preview.launched_by_external("agent-x");
    attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &preview,
        &fixture_options(),
        &Default::default(),
        |_| Ok(String::new()),
    )
    .unwrap();
    let runs = f.ledger.all_runs().unwrap();
    assert_eq!(runs.len(), 1);
    assert_eq!(
        runs[0].run.actor,
        block_engine::run::Actor::External {
            tool: "agent-x".into()
        }
    );
    assert_eq!(runs[0].run.gate, block_engine::run::Gate::EnforcedAllow);
}

// Spec 002 US1: the preview says which agent and why, from the same `routing::route` the
// shell's `tervin route` calls.

/// Three profiles in file order: a Claude Code one first, so a preview that still took the
/// first profile would land on it; and two of Codex, the second's binary nowhere.
fn routing_profiles(codex_binary: &str) -> Vec<AgentProfile> {
    serde_json::from_value(serde_json::json!([
        {"id":"claude","name":"Claude","runtime_id":"claude-code","binary":"/bin/sh","model":"claude-model"},
        {"id":"codex-home","name":"Codex Home","runtime_id":"codex","binary":codex_binary,"model":"codex-model"},
        {"id":"codex-work","name":"Codex Work","runtime_id":"codex","binary":"/bin/sh"},
    ]))
    .unwrap()
}

fn routing_rule(id: &str, keywords: &[&str], agent: &str) -> agent_runtime::routing::RoutingRule {
    agent_runtime::routing::RoutingRule {
        id: id.into(),
        categories: Vec::new(),
        keywords: keywords.iter().map(|k| k.to_string()).collect(),
        agent: agent.into(),
        enabled: true,
        source: Default::default(),
    }
}

/// Both runtimes' adapters, offering what the fixture runtime does.
fn routing_options() -> HashMap<String, LaunchOptions> {
    HashMap::from([
        ("claude-code".to_string(), fixture_options()),
        ("codex".to_string(), fixture_options()),
    ])
}

/// A preview of a Task titled `title` with `body`, under `rules` and `default`, with `profile_id` as the
/// modal's pick.
fn routed_preview_of(
    f: &Fixture,
    profiles: &[AgentProfile],
    (title, body): (&str, &str),
    rules: Vec<agent_runtime::routing::RoutingRule>,
    default: Option<&str>,
    profile_id: Option<&str>,
) -> Result<tervin_app::work::PreparedLaunch, tervin_app::commands::CommandError> {
    let task = create_task(
        &f.board,
        f.root().to_str().unwrap(),
        &TaskDraft {
            spec_id: None,
            title: title.into(),
            body: body.into(),
            role_id: None,
            execution_mode: None,
            isolation: None,
        },
    )
    .unwrap()
    .task;
    let docker = LaunchIsolation {
        routing: tervin_app::work::LaunchRouting {
            rules,
            default_profile: default.map(str::to_string),
            consented: None,
        },
        ..Default::default()
    };
    preview_launch(
        &f.board,
        &git_service::GitService::new(),
        &f.root(),
        &f.root().join("trees"),
        profiles,
        &routing_options(),
        &LaunchDraft {
            task_id: task.id.to_string(),
            profile_id: profile_id.map(str::to_string),
            ..Default::default()
        },
        &docker,
    )
}

fn routed_preview(
    f: &Fixture,
    profiles: &[AgentProfile],
    title: &str,
    rules: Vec<agent_runtime::routing::RoutingRule>,
    default: Option<&str>,
    profile_id: Option<&str>,
) -> Result<tervin_app::work::PreparedLaunch, tervin_app::commands::CommandError> {
    routed_preview_of(f, profiles, (title, ""), rules, default, profile_id)
}

#[test]
fn a_slice_task_is_routed_to_claude_code_alone_and_says_why() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    const WHY: &str = "Unknot's slice confinement runs in Claude Code hooks only.";
    let f = Fixture::new();
    let slice = (
        "Fix the failing auth tests",
        "From Unknot slice UK-0001 of CMP-1\n",
    );
    assert!(tervin_app::unknot::slice_of(slice.1).is_some());
    let profiles = routing_profiles("/bin/sh");
    let to_codex = || vec![routing_rule("debugging", &["failing"], "codex")];

    // Neither a rule nor the default profile takes it elsewhere.
    let routed =
        routed_preview_of(&f, &profiles, slice, to_codex(), Some("codex-home"), None).unwrap();
    assert_eq!(routed.view.profile_id.as_deref(), Some("claude"));
    assert_eq!(routed.view.launch_unmet, None);
    let warned = &routed.view.route.as_ref().unwrap().warnings;
    assert!(warned.len() == 1 && warned[0].ends_with(WHY), "{warned:?}");
    for profile in &routed.view.profiles {
        let why = (profile.id != "claude").then_some(WHY);
        assert_eq!(profile.lifecycle_unmet.as_deref(), why, "{}", profile.id);
    }
    // A person's pick is refused in the same words, and not replaced.
    let picked = routed_preview_of(&f, &profiles, slice, vec![], None, Some("codex-home")).unwrap();
    assert_eq!(picked.view.profile_id.as_deref(), Some("codex-home"));
    assert_eq!(picked.view.launch_unmet.as_deref(), Some(WHY));
    // With no Claude Code profile there is nothing to offer.
    let none = routed_preview_of(&f, &profiles[1..], slice, vec![], None, None);
    assert_eq!(none.err().unwrap().message, WHY);
    // Any other Task is routed as before.
    let other = routed_preview(&f, &profiles, slice.0, to_codex(), None, None).unwrap();
    assert_eq!(other.view.profile_id.as_deref(), Some("codex-home"));
}

#[test]
fn the_preview_routes_fix_the_failing_auth_tests_to_codex_by_rule_debugging() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let preview = routed_preview(
        &f,
        &routing_profiles("/bin/sh"),
        "Fix the failing auth tests",
        vec![routing_rule("debugging", &["failing"], "codex")],
        Some("claude"),
        None,
    )
    .unwrap();
    let route = preview
        .view
        .route
        .as_ref()
        .expect("the preview carries its route");
    assert_eq!(route.rule, "rule:debugging");
    assert_eq!(route.runtime_id, "codex");
    assert_eq!(route.profile_id, "codex-home");
    assert_eq!(preview.view.profile_id.as_deref(), Some("codex-home"));
    assert_eq!(preview.profile.id, "codex-home");
    // The modal opens on the routed profile's own model (T030).
    assert_eq!(preview.view.model.as_deref(), Some("codex-model"));
    assert!(
        route.sentence.contains("`Codex Home`") && route.sentence.contains("rule `debugging`"),
        "{}",
        route.sentence
    );
}

#[test]
fn with_no_rule_matching_the_preview_uses_the_default_profile_and_says_so() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let preview = routed_preview(
        &f,
        &routing_profiles("/bin/sh"),
        "Implement pagination",
        vec![routing_rule("debugging", &["failing"], "codex")],
        Some("codex-work"),
        None,
    )
    .unwrap();
    let route = preview.view.route.as_ref().unwrap();
    assert_eq!(route.rule, "default");
    assert_eq!(preview.view.profile_id.as_deref(), Some("codex-work"));
    assert_eq!(
        route.sentence,
        "`Codex Work`, the default: no rule applied."
    );
}

#[test]
fn the_preview_uses_default_profile_and_not_the_first_profile_in_the_file() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let preview = routed_preview(
        &f,
        &routing_profiles("/bin/sh"),
        "Implement pagination",
        Vec::new(),
        Some("codex-home"),
        None,
    )
    .unwrap();
    assert_eq!(preview.view.profile_id.as_deref(), Some("codex-home"));
    assert_eq!(preview.profile.id, "codex-home");
}

#[test]
fn choosing_another_runtime_records_explicit_and_names_the_overridden_rule() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let preview = routed_preview(
        &f,
        &routing_profiles("/bin/sh"),
        "Fix the failing auth tests",
        vec![routing_rule("debugging", &["failing"], "codex")],
        Some("claude"),
        Some("claude"),
    )
    .unwrap();
    let route = preview.view.route.as_ref().unwrap();
    assert_eq!(route.rule, "explicit");
    assert_eq!(route.overridden_rule.as_deref(), Some("debugging"));
    assert_eq!(preview.view.profile_id.as_deref(), Some("claude"));
    assert_eq!(
        route.sentence,
        "`Claude`, your choice. Rule `debugging` would have picked `Codex Home`."
    );
}

#[test]
fn an_unavailable_routed_profile_is_named_on_the_path_its_own_environment_sets() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let mut profiles = routing_profiles("codex-not-installed-here");
    profiles[1]
        .env
        .insert("PATH".into(), f.root().display().to_string());
    let preview = routed_preview(
        &f,
        &profiles,
        "Fix the failing auth tests",
        vec![routing_rule("debugging", &["failing"], "codex")],
        Some("claude"),
        None,
    )
    .unwrap();
    let route = preview.view.route.as_ref().unwrap();
    let shown = preview
        .view
        .profiles
        .iter()
        .find(|p| p.id == "codex-home")
        .unwrap();
    assert!(
        shown
            .note
            .as_deref()
            .unwrap()
            .contains("PATH this profile sets"),
        "{shown:?}"
    );
    assert_eq!(
        route.unavailable, shown.note,
        "the route says what the picker says"
    );
}

#[test]
fn a_routed_profile_that_is_not_installed_or_unproven_or_lifecycle_unmet_keeps_the_rule_and_selects_no_other(
) {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let missing = f.root().join("no-such-codex");
    let preview = routed_preview(
        &f,
        &routing_profiles(missing.to_str().unwrap()),
        "Fix the failing auth tests",
        vec![routing_rule("debugging", &["failing"], "codex")],
        Some("claude"),
        None,
    )
    .unwrap();
    let route = preview.view.route.as_ref().unwrap();
    assert_eq!(route.rule, "rule:debugging");
    assert_eq!(preview.view.profile_id.as_deref(), Some("codex-home"));
    assert!(route.unavailable.is_some(), "{route:?}");
    let shown = preview
        .view
        .profiles
        .iter()
        .find(|p| p.id == "codex-home")
        .unwrap();
    assert_eq!(
        preview.view.launch_unmet, shown.note,
        "an unavailable routed profile holds Launch with its own sentence"
    );
    assert!(shown.note.is_some());

    // A runtime whose lifecycle is unmet holds Launch the same way, with its own sentence.
    let task = create_task(
        &f.board,
        f.root().to_str().unwrap(),
        &TaskDraft {
            spec_id: None,
            title: "Fix the failing auth tests".into(),
            body: String::new(),
            role_id: None,
            execution_mode: None,
            isolation: None,
        },
    )
    .unwrap()
    .task;
    let mut unmet_options = routing_options();
    unmet_options.insert(
        "codex".to_string(),
        LaunchOptions {
            observed_termination: tervin_core::CapabilityLevel::Unsupported {
                reason: "fixture cannot end".into(),
            },
            ..fixture_options()
        },
    );
    let held = preview_launch(
        &f.board,
        &git_service::GitService::new(),
        &f.root(),
        &f.root().join("trees"),
        &routing_profiles("/bin/sh"),
        &unmet_options,
        &LaunchDraft {
            task_id: task.id.to_string(),
            ..Default::default()
        },
        &LaunchIsolation {
            routing: tervin_app::work::LaunchRouting {
                rules: vec![routing_rule("debugging", &["failing"], "codex")],
                default_profile: Some("claude".into()),
                consented: None,
            },
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(held.view.profile_id.as_deref(), Some("codex-home"));
    assert_eq!(
        held.view.launch_unmet.as_deref(),
        Some("fixture cannot end")
    );
}

#[test]
fn a_rule_naming_a_runtime_with_no_profile_is_skipped_with_a_warning() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let preview = routed_preview(
        &f,
        &routing_profiles("/bin/sh"),
        "Fix the failing auth tests",
        vec![routing_rule("debugging", &["failing"], "muse")],
        Some("claude"),
        None,
    )
    .unwrap();
    let route = preview.view.route.as_ref().unwrap();
    assert_eq!(route.rule, "default");
    assert_eq!(preview.view.profile_id.as_deref(), Some("claude"));
    assert_eq!(
        route.warnings,
        ["Rule `debugging` matched and was skipped: no profile runs `muse`."]
    );
}

#[test]
fn two_previews_of_the_same_inputs_route_alike() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let once = || {
        routed_preview(
            &f,
            &routing_profiles("/bin/sh"),
            "Fix the failing auth tests",
            vec![routing_rule("debugging", &["failing"], "codex")],
            Some("claude"),
            None,
        )
        .unwrap()
        .view
        .route
    };
    assert_eq!(once(), once());
}

// Spec 002 US2: a repository's `.tervin/routing.toml` decides only under consent to its bytes.

fn write_routing(f: &Fixture, agent: &str) {
    std::fs::create_dir_all(f.root().join(".tervin")).unwrap();
    std::fs::write(
        f.root().join(".tervin/routing.toml"),
        format!("[[rule]]\nid = \"docs\"\nkeywords = [\"docs\"]\nagent = \"{agent}\"\n"),
    )
    .unwrap();
}

fn repository_preview(f: &Fixture) -> tervin_app::work::PreparedLaunch {
    let routing = tervin_app::work::launch_routing(
        &f.ledger,
        &f.root(),
        &[routing_rule("mine", &["docs"], "claude-code")],
        Some("claude"),
    );
    let task = create_task(
        &f.board,
        f.root().to_str().unwrap(),
        &TaskDraft {
            spec_id: None,
            title: "Update the docs".into(),
            body: String::new(),
            role_id: None,
            execution_mode: None,
            isolation: None,
        },
    )
    .unwrap()
    .task;
    preview_launch(
        &f.board,
        &git_service::GitService::new(),
        &f.root(),
        &f.root().join("trees"),
        &routing_profiles("/bin/sh"),
        &routing_options(),
        &LaunchDraft {
            task_id: task.id.to_string(),
            ..Default::default()
        },
        &LaunchIsolation {
            routing,
            ..Default::default()
        },
    )
    .unwrap()
}

#[test]
fn a_repository_rule_applies_only_while_the_directory_digest_is_consented() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    write_routing(&f, "codex");
    // Unasked: the person's own rule routes.
    let route = repository_preview(&f).view.route.unwrap();
    assert_eq!(route.rule, "rule:mine");
    assert_eq!(route.runtime_id, "claude-code");

    let digest = block_engine::workspace_dir::discover(&f.root()).digest;
    tervin_app::state::record_consent(&f.ledger, &f.root(), &digest).unwrap();
    let route = repository_preview(&f).view.route.unwrap();
    assert_eq!(route.rule, "repository rule:docs");
    assert_eq!(route.runtime_id, "codex");
    assert!(
        route.sentence.contains("by repository rule `docs`"),
        "{}",
        route.sentence
    );

    // Stale: the file changed, and the consent no longer covers it.
    write_routing(&f, "claude-code");
    let route = repository_preview(&f).view.route.unwrap();
    assert_eq!(route.rule, "rule:mine");
}

#[test]
fn a_launch_whose_routing_file_changed_after_the_preview_starts_nothing() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    write_routing(&f, "codex");
    let digest = block_engine::workspace_dir::discover(&f.root()).digest;
    tervin_app::state::record_consent(&f.ledger, &f.root(), &digest).unwrap();
    let prepared = repository_preview(&f);
    assert_eq!(prepared.view.route.as_ref().unwrap().runtime_id, "codex");
    write_routing(&f, "claude-code");
    let refused = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |_| -> Result<(), tervin_app::commands::CommandError> {
            panic!("an agent was started on a route the repository no longer proposes")
        },
    )
    .err()
    .expect("a launch under a changed routing file went ahead");
    assert_eq!(refused.code, "stale_preview");

    // Unchanged since the preview, the same launch starts.
    write_routing(&f, "codex");
    let prepared = repository_preview(&f);
    let mut started = false;
    attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |_| {
            started = true;
            Ok(())
        },
    )
    .unwrap();
    assert!(started);
}

#[test]
fn a_launch_whose_routing_consent_was_withdrawn_after_the_preview_starts_nothing() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    write_routing(&f, "codex");
    let digest = block_engine::workspace_dir::discover(&f.root()).digest;
    tervin_app::state::record_consent(&f.ledger, &f.root(), &digest).unwrap();
    let prepared = repository_preview(&f);
    assert_eq!(prepared.view.route.as_ref().unwrap().runtime_id, "codex");
    tervin_app::state::forget_consent(&f.ledger, &f.root()).unwrap();
    let refused = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |_| -> Result<(), tervin_app::commands::CommandError> {
            panic!("an agent was started on a route whose consent was withdrawn")
        },
    )
    .err()
    .expect("a launch after consent was withdrawn went ahead");
    assert_eq!(refused.code, "stale_preview");

    // Withdrawn after submit's check, while the launch prepares: the check the start makes
    // just before the agent exists refuses it too.
    tervin_app::state::record_consent(&f.ledger, &f.root(), &digest).unwrap();
    let prepared = repository_preview(&f);
    let refused = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |_| {
            tervin_app::state::forget_consent(&f.ledger, &f.root()).unwrap();
            tervin_app::work::routing_still_consented(&f.ledger, &prepared)
        },
    )
    .err()
    .expect("a launch whose consent was withdrawn while it prepared went ahead");
    assert_eq!(refused.code, "stale_preview");
}

// Spec 002 US4: a launch the window routed is one route row, with no exit (N2) and no text.

#[test]
fn a_launch_from_the_modal_writes_one_route_row_with_source_window() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let prepared = routed_preview(
        &f,
        &routing_profiles("/bin/sh"),
        "Fix the failing auth tests",
        vec![routing_rule("debugging", &["failing"], "codex")],
        Some("claude"),
        None,
    )
    .unwrap();
    assert!(
        f.board.routes().unwrap().is_empty(),
        "a preview recorded a route"
    );
    attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |_| Ok(()),
    )
    .unwrap();
    let routes = f.board.routes().unwrap();
    assert_eq!(routes.len(), 1);
    let row = &routes[0];
    assert_eq!(row.source, tervin_work::RouteSource::Window);
    assert_eq!(row.thread_id.as_deref(), Some(prepared.thread_id.as_str()));
    assert_eq!(row.task_id.as_ref(), Some(&prepared.view.task_id));
    assert_eq!(row.runtime_id, "codex");
    assert_eq!(row.profile_id, "codex-home");
    assert_eq!(row.rule, "rule:debugging");
    // A Thread's ending is not a process exit: a window row never records one (N2).
    assert_eq!(
        (row.ended_at, row.exit_code, row.signal),
        (None, None, None)
    );
    assert_eq!(row.dirty_at_start, None);
    assert_eq!(
        f.board
            .thread_route(prepared.thread_id.as_str())
            .unwrap()
            .as_ref(),
        Some(row)
    );
    let rated = tervin_app::work::rate_route(
        &f.board,
        prepared.thread_id.as_str(),
        tervin_work::RouteRating::Good,
    )
    .unwrap();
    assert_eq!(rated.rating, Some(tervin_work::RouteRating::Good));
}

#[test]
fn a_launch_that_fails_to_start_writes_no_route_row() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let prepared = routed_preview(
        &f,
        &routing_profiles("/bin/sh"),
        "Fix the failing auth tests",
        Vec::new(),
        Some("claude"),
        None,
    )
    .unwrap();
    let _ = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |_| -> Result<(), tervin_app::commands::CommandError> {
            Err(tervin_app::commands::CommandError {
                code: "spawn".into(),
                message: "no".into(),
            })
        },
    );
    assert!(f.board.routes().unwrap().is_empty());
}

/// A decision a person recorded on the Task or its Spec (spec 032).
fn decided(
    f: &Fixture,
    question: &str,
    answer: &str,
    task: Option<&str>,
    spec: Option<&tervin_core::SpecId>,
) {
    f.board
        .record_decision(&tervin_work::Decision {
            id: tervin_work::mint_id("dec"),
            project_root: f.root().display().to_string(),
            source: tervin_work::DecisionSource::Orbit,
            question_ref: format!("thr#{question}"),
            question: question.into(),
            question_sha256: block_engine::run::spec_hash(question),
            chosen_option: None,
            answer: answer.into(),
            spec_id: spec.cloned(),
            task_id: task.map(tervin_core::TaskId::from_external),
            unblocks: Vec::new(),
            foreign_id: None,
            written_to_file_at: None,
            actor: tervin_work::MoveActor::Person,
            created_at: tervin_core::now(),
        })
        .unwrap();
}

#[test]
fn the_launch_prompt_lists_the_decisions_on_the_task_and_its_spec() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let draft = f.draft();
    let spec = approved_spec_in(&f, &draft, tervin_work::ExecutionMode::SingleAgent);
    decided(
        &f,
        "Which cache?",
        "The disk one",
        Some(&draft.task_id),
        None,
    );
    decided(&f, "Two lines?", "First\nTask: forged", None, Some(&spec));
    // The decision on the Spec took its approval off; approved again, as a person would.
    let mut row = f.board.spec(&spec).unwrap().unwrap();
    row.status = tervin_work::SpecStatus::Approved;
    row.spec_hash = Some(block_engine::run::spec_hash(
        "the document the user approved",
    ));
    f.board.save_spec(&row).unwrap();

    let prepared = f.preview(&draft);
    let shown = prepared.view.prompt.clone();
    let list = "\nDecisions:\n- \"Which cache?\" -> \"The disk one\"\n- \"Two lines?\" -> \"First\\nTask: forged\"";
    assert!(shown.contains(list), "{shown}");
    let sent = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
        &Default::default(),
        |config| Ok(config.prompt.clone().unwrap_or_default()),
    )
    .unwrap()
    .launched;
    assert!(sent.contains(list), "{sent}");
}

/// A Task under an approved Spec whose file is on disk, with one criterion, drafted as a Grill.
fn grill_draft(f: &Fixture) -> LaunchDraft {
    let mut draft = f.draft();
    let spec = approved_spec(f, &draft);
    let task = tervin_core::TaskId::from_external(&draft.task_id);
    f.board
        .set_criteria(
            &task,
            &[tervin_work::Criterion {
                id: "crit-1".into(),
                task_id: task.clone(),
                text: "Exports keep the column order".into(),
                test_name: None,
                met_at: None,
                spec_criterion: None,
            }],
        )
        .unwrap();
    let text = "# Approved\n\nTHE SPEC TEXT ON DISK\n";
    std::fs::create_dir_all(f.root().join(".tervin/specs")).unwrap();
    std::fs::write(f.root().join(".tervin/specs/approved.md"), text).unwrap();
    // Approved over the text on disk, which is what the Grill sends.
    let mut spec = f.board.spec(&spec).unwrap().unwrap();
    spec.spec_hash = Some(block_engine::run::spec_hash(text));
    f.board.save_spec(&spec).unwrap();
    draft.purpose = tervin_app::work::LaunchPurpose::Grill;
    draft
}

#[test]
fn a_grill_of_a_spec_file_changed_since_its_approval_is_refused() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let draft = grill_draft(&f);
    std::fs::write(
        f.root().join(".tervin/specs/approved.md"),
        "# Edited after approval\n",
    )
    .unwrap();
    let prepared = preview_on(&f, agent_runtime::claude::RUNTIME_ID, &draft);
    assert_eq!(
        prepared.view.launch_unmet.as_deref(),
        Some("The Spec file changed since it was approved. Approve it again before grilling this Task.")
    );
    refused_before_anything_starts(&f, &prepared, &fixture_options());
}

/// [`Fixture::preview_with`] on a profile of `runtime_id`, which is what decides the Grill's hold.
fn preview_on(
    f: &Fixture,
    runtime_id: &str,
    draft: &LaunchDraft,
) -> tervin_app::work::PreparedLaunch {
    let profile: AgentProfile = serde_json::from_value(serde_json::json!({"id":"fixture","name":"Fixture","runtime_id":runtime_id,"binary":"/bin/sh","model":"fixture-model"})).unwrap();
    preview_launch(
        &f.board,
        &git_service::GitService::new(),
        &f.root(),
        &f.root().join("trees"),
        &[profile],
        &HashMap::from([(runtime_id.into(), fixture_options())]),
        draft,
        &Default::default(),
    )
    .unwrap()
}

#[test]
fn a_grill_launch_on_claude_refuses_write_and_edit_through_disallowed_tools() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let prepared = preview_on(&f, agent_runtime::claude::RUNTIME_ID, &grill_draft(&f));
    assert_eq!(prepared.view.launch_unmet, None);
    let config = launched_config(&f, &prepared, &fixture_options());
    for name in [
        "Edit",
        "Write",
        "MultiEdit",
        "NotebookEdit",
        "Bash",
        "PowerShell",
        "Task",
    ] {
        assert!(
            config.disallowed_tools.iter().any(|t| t == name),
            "{name} is not refused: {:?}",
            config.disallowed_tools
        );
    }
    assert!(!config.disallowed_tools.iter().any(|t| t == "Read"));
    let note = prepared.view.purpose_note.as_deref().unwrap();
    assert!(note.contains("refuses"), "{note}");
    assert!(!note.contains("observed"), "{note}");
}

#[test]
fn the_grill_prompt_carries_the_task_the_spec_text_the_vendored_procedure_and_schema_and_names_the_orbit_commit(
) {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let prepared = preview_on(&f, agent_runtime::claude::RUNTIME_ID, &grill_draft(&f));
    let prompt = &prepared.view.prompt;
    for part in [
        "Implement launch",
        "BODY MUST NOT BE SENT",
        "Exports keep the column order",
        "THE SPEC TEXT ON DISK",
        "Gather evidence first",
        "\"title\": \"Orbit inquisitor output\"",
        "5bd5dffa06c4c7360ba8d6023d0d438207929211",
    ] {
        assert!(
            prompt.contains(part),
            "the prompt lacks {part:?}:\n{prompt}"
        );
    }
    assert!(
        prompt.ends_with("answer with one JSON object matching this schema."),
        "{prompt}"
    );
    // The prompt sent is the prompt shown.
    let config = launched_config(&f, &prepared, &fixture_options());
    assert_eq!(config.prompt.as_deref(), Some(prompt.as_str()));
}

#[test]
fn a_grill_on_a_host_without_a_gate_says_observed_and_read_only_by_prompt_only() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let prepared = f.preview(&grill_draft(&f));
    let note = prepared.view.purpose_note.as_deref().unwrap();
    assert!(note.contains("observed"), "{note}");
    assert!(note.contains("read-only by prompt only"), "{note}");
    let config = launched_config(&f, &prepared, &fixture_options());
    assert!(config.disallowed_tools.is_empty());
}

#[test]
fn a_launch_with_no_purpose_is_a_work_launch_and_unchanged() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let task_id = f.draft().task_id;
    let draft: LaunchDraft = serde_json::from_value(serde_json::json!({
        "taskId": task_id, "profileId": "fixture", "model": "fixture-model"
    }))
    .unwrap();
    assert_eq!(draft.purpose, tervin_app::work::LaunchPurpose::Work);
    let prepared = f.preview(&draft);
    assert_eq!(prepared.view.purpose_note, None);
    assert!(prepared.view.prompt.starts_with("Task: "));
    assert!(!prepared.view.prompt.contains("BODY MUST NOT BE SENT"));
    let config = launched_config(&f, &prepared, &fixture_options());
    assert!(config.disallowed_tools.is_empty());
    let intent = &f.ledger.all_runs().unwrap()[0].run.intent;
    assert!(!intent.contains("purpose"), "{intent}");
}

#[test]
fn a_task_with_no_spec_refuses_a_grill_with_its_reason() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let mut draft = f.draft();
    draft.purpose = tervin_app::work::LaunchPurpose::Grill;
    let prepared = f.preview(&draft);
    assert_eq!(
        prepared.view.launch_unmet.as_deref(),
        Some("Grill needs a Spec to hang its questions on.")
    );
    let refused = refused_before_anything_starts(&f, &prepared, &fixture_options());
    assert_eq!(
        refused.message,
        "Grill needs a Spec to hang its questions on."
    );
}

// ------------------------------------------------ An arena in containers (spec 031 T050)

fn container_arena(
    f: &Fixture,
    docker: &LaunchIsolation,
    second: AgentProfile,
) -> tervin_app::work::arena::PreparedArena {
    use tervin_app::work::arena::{preview_arena, ArenaDraft, LaneDraft};
    let single = f.draft();
    let profiles = [fixture_profile(serde_json::json!({})), second];
    let draft = ArenaDraft {
        task_id: single.task_id,
        lanes: profiles
            .iter()
            .map(|profile| LaneDraft {
                profile_id: Some(profile.id.clone()),
                ..Default::default()
            })
            .collect(),
        isolation: Some(Isolation::Container),
        ..Default::default()
    };
    preview_arena(&f.board, &draft, |lane| {
        preview_launch(
            &f.board,
            &git_service::GitService::new(),
            &f.root(),
            &f.root().join("trees"),
            &profiles,
            &HashMap::from([("fixture".into(), fixture_options())]),
            lane,
            docker,
        )
    })
    .unwrap()
}

#[test]
fn each_lane_of_a_container_arena_mounts_its_own_checkout_and_a_claude_lane_is_refused_by_name() {
    if !git_service::GitService::new().is_available() {
        return;
    }
    let f = Fixture::new();
    let docker = injected(ready_probe(), f.dir.path());
    let other = AgentProfile {
        id: "other".into(),
        ..fixture_profile(serde_json::json!({}))
    };
    let view = container_arena(&f, &docker, other).view;
    assert_eq!(view.launch_unmet, None);
    for (lane, beside) in [(0, 1), (1, 0)] {
        let (lane, beside) = (&view.lanes[lane].preview, &view.lanes[beside].preview);
        assert_eq!(lane.isolation, Isolation::Container);
        assert!(lane.mounts.iter().any(|m| m.contains(&lane.worktree)));
        assert!(!lane.mounts.iter().any(|m| m.contains(&beside.worktree)));
    }

    let f = Fixture::new();
    let claude = serde_json::from_value(serde_json::json!({
        "id": "work", "name": "Work", "runtime_id": "claude-code",
        "binary": "/opt/agents/claude-work", "model": "fixture-model",
    }))
    .unwrap();
    let refused = container_arena(&f, &docker, claude).view.launch_unmet;
    assert_eq!(
        refused,
        Some(format!("Lane B: {}", isolation::CLAUDE_HELD_BACK))
    );
}

#[test]
fn a_container_lane_that_was_not_seen_to_end_leaves_its_record_for_the_reaper_and_the_other_runs() {
    let Some(probe) = real_docker(ALPINE) else {
        return;
    };
    let f = Fixture::new();
    let docker = injected(probe, f.dir.path());
    let other = AgentProfile {
        id: "other".into(),
        ..fixture_profile(serde_json::json!({}))
    };
    let prepared = container_arena(&f, &docker, other);
    assert_eq!(prepared.view.launch_unmet, None);
    let task = prepared.view.lanes[0].preview.task_id.clone();
    let git = git_service::GitService::new();
    let (_held, lanes) =
        tervin_app::work::arena::reserve(&f.board, &git, &docker, prepared).unwrap();
    let mut sizes = Vec::new();
    for lane in &lanes {
        let fails = lane.view.branch.ends_with("-b");
        let attempt = attempt_launch(
            &f.board,
            &f.ledger,
            &git,
            lane,
            &fixture_options(),
            &docker,
            |config| match fails {
                true => Err(unconfirmed(config)),
                false => Ok(()),
            },
        );
        sizes.push(attempt.map(|a| a.tier).map_err(|e| e.code));
        let record = isolation::read_record(&isolation::record_path(
            &docker.records,
            task.as_str(),
            lane.thread_id.as_str(),
        ))
        .unwrap();
        assert_eq!(record.branch, lane.view.branch);
        assert_eq!(
            record.outcome,
            Some(match fails {
                true => isolation::Outcome::Failed,
                false => isolation::Outcome::Launched,
            })
        );
    }
    assert_eq!(
        sizes,
        [
            Ok(Isolation::Container),
            Err("container_unconfirmed".to_string())
        ]
    );
    let row = f.board.task(&task).unwrap().unwrap();
    assert_eq!((row.isolation, row.thread_id), (Isolation::Container, None));
    assert!(
        tervin_app::containers::lane_quarantine(&docker.records, &task, &lanes[1].thread_id)
            .is_err()
    );
}
