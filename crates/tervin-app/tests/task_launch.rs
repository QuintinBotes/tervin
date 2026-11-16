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
use tervin_app::work::{attempt_launch, create_task, preview_launch, LaunchDraft, TaskDraft};

use tervin_work::TaskEdit;

struct Fixture {
    dir: tempfile::TempDir,
    board: tervin_work::Store,
    ledger: block_engine::Store,
}
impl Fixture {
    fn new() -> Self {
        let f = Self {
            dir: tempfile::tempdir().unwrap(),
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
        let profile: AgentProfile = serde_json::from_value(serde_json::json!({"id":"fixture","name":"Fixture","runtime_id":"fixture","binary":"/bin/sh","model":"fixture-model"})).unwrap();
        preview_launch(
            &self.board,
            &git_service::GitService::new(),
            root,
            &self.root().join("trees"),
            &[profile],
            options,
            draft,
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
        |_| {
            f.board
                .patch_task(
                    &id,
                    &TaskEdit {
                        body: Some("concurrent edit".into()),
                        ..Default::default()
                    },
                    chrono::Utc::now(),
                )
                .unwrap();
            f.board.archive_task(&id, chrono::Utc::now()).unwrap();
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
fn a_stale_task_cannot_start_and_phase_four_absences_do_not_claim_machine_observations() {
    let f = Fixture::new();
    let draft = f.draft();
    let preview = f.preview(&draft);
    assert!(preview.view.cost_basis.contains("Phase 4"));
    assert!(!preview.view.cost_basis.contains("history"));
    for option in preview.view.isolation_options.iter().skip(1) {
        assert!(option.unmet.as_ref().unwrap().contains("Phase 4"));
    }
    let id = tervin_core::TaskId::from_external(&draft.task_id);
    f.board
        .patch_task(
            &id,
            &TaskEdit {
                body: Some("edited after preview".into()),
                ..Default::default()
            },
            chrono::Utc::now(),
        )
        .unwrap();
    let result = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &preview,
        &fixture_options(),
        |_| -> Result<(), tervin_app::commands::CommandError> { panic!("stale task started") },
    );
    assert!(result.is_err());
}

fn approved_spec(f: &Fixture, draft: &LaunchDraft) -> tervin_core::SpecId {
    let hash = block_engine::run::spec_hash("the document the user approved");
    let now = chrono::Utc::now();
    let spec = tervin_work::Spec {
        id: tervin_core::SpecId::new(),
        project_root: f.root().display().to_string(),
        slug: "approved".into(),
        declared_id: None,
        title: "Approved".into(),
        status: tervin_work::SpecStatus::Approved,
        repos: vec![],
        execution_mode: tervin_work::ExecutionMode::SingleAgent,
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
        .invalidate_approval(&spec, chrono::Utc::now())
        .unwrap();
    let result = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        &prepared,
        &fixture_options(),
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
        |_| Ok(()),
    )
    .unwrap();
    f.board
        .move_task(
            &tervin_core::TaskId::from_external(&draft.task_id),
            tervin_work::TaskStatus::ReadyForAgent,
            &tervin_work::MoveActor::Person,
            None,
            chrono::Utc::now(),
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
    let error = attempt_launch(
        &f.board,
        &f.ledger,
        &git_service::GitService::new(),
        prepared,
        current,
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
