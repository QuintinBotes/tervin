//! Arenas against real Git, SQLite, and ACP agents over real pipes (spec 031).
#[path = "support/shown.rs"]
mod shown;
use shown::shown;

use agent_runtime::{
    profile::AgentProfile,
    runtime::{AgentRuntime, AgentSession, LaunchChoice, LaunchOptions},
};
use parking_lot::RwLock;
use std::{
    collections::{BTreeSet, HashMap, HashSet},
    path::{Path, PathBuf},
    process::Command,
    sync::Arc,
};
use tervin_app::{
    commands::{CommandError, WorktreeOutcome},
    state::{ThreadRuntime, ThreadWorktree},
    work::{
        self,
        arena::{self, ArenaDraft, ArenaLaunched, LaneDraft, PreparedArena},
        TaskDraft, VerdictHost,
    },
};
use tervin_core::{TaskId, ThreadId, Verdict};
use tervin_work::{Arena, LaneOutcome, Store, Task, TaskStatus};

/// Answers one prompt and stays, writing what it was sent beside the script by its own PORT.
const PEER: &str = r#"
import sys,json,os,time
for line in sys.stdin:
 r=json.loads(line)
 method=r.get('method')
 if method=='initialize': result={'protocolVersion':1,'agentCapabilities':{}}
 elif method=='session/new': result={'sessionId':'fixture'}
 elif method=='session/prompt':
  got={'text':r['params']['prompt'][0]['text'],'cwd':os.getcwd()}
  open(os.path.join(sys.argv[1],os.environ['PORT']+'.json'),'w').write(json.dumps(got))
  result={'stopReason':'end_turn'}
 else: result={}
 if 'id' in r: print(json.dumps({'jsonrpc':'2.0','id':r['id'],'result':result}),flush=True)
while 'PEER_LEAVES' not in os.environ: time.sleep(1)
"#;

/// Where a fixture lives, removed with it unless another process made it.
struct Dir(PathBuf, #[allow(dead_code)] Option<tempfile::TempDir>);

impl Dir {
    fn path(&self) -> &Path {
        &self.0
    }
}

struct Fixture {
    dir: Dir,
    python: PathBuf,
    board: Arc<Store>,
    ledger: block_engine::Store,
    git: git_service::GitService,
    threads: RwLock<HashMap<ThreadId, ThreadRuntime>>,
    worktrees: RwLock<HashMap<ThreadId, ThreadWorktree>>,
    serial: tokio::sync::Mutex<()>,
    containers: tervin_app::containers::Reaper,
    saved: tervin_app::isolation_defaults::Saved,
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

fn options() -> LaunchOptions {
    LaunchOptions {
        observed_termination: tervin_core::CapabilityLevel::Supported,
        models: vec![LaunchChoice::new("m", "M")],
        ..Default::default()
    }
}

fn lanes(n: usize) -> Vec<LaneDraft> {
    vec![
        LaneDraft {
            profile_id: Some("fixture".into()),
            model: Some("m".into()),
            effort: None,
        };
        n
    ]
}

impl Fixture {
    /// `None` where Git or Python is not installed.
    fn new() -> Option<Self> {
        let made = tempfile::tempdir().unwrap();
        let root = made.path().join("project");
        std::fs::create_dir(&root).unwrap();
        let dir = Dir(made.path().to_path_buf(), Some(made));
        Self::on(dir, |dir| {
            git(&root, &["init", "-b", "main"]);
            git(&root, &["config", "user.name", "Fixture"]);
            git(&root, &["config", "user.email", "fixture@localhost"]);
            git(&root, &["config", "commit.gpgsign", "false"]);
            std::fs::write(root.join("source"), "base\n").unwrap();
            git(&root, &["add", "source"]);
            git(&root, &["commit", "-m", "base"]);
            std::fs::write(dir.join("peer.py"), PEER).unwrap();
        })
    }
    /// The board and project at `dir`, after `make` where this process makes them.
    fn on(dir: Dir, make: impl FnOnce(&Path)) -> Option<Self> {
        if !git_service::GitService::new().is_available() {
            return None;
        }
        // A PATH entry may be a shim, so the interpreter it selects is asked for its own path.
        let found = tervin_core::binaries::locate("python3");
        let said = Command::new(found.path()?)
            .args(["-c", "import sys; print(sys.executable)"])
            .output()
            .ok()?;
        let python = PathBuf::from(String::from_utf8(said.stdout).ok()?.trim());
        make(dir.path());
        let board = Arc::new(Store::open(&dir.path().join("board.sqlite3")).unwrap());
        let containers = tervin_app::containers::Reaper::new(
            dir.path().join("records"),
            board.clone(),
            git_service::GitService::new(),
        );
        Some(Self {
            python,
            board,
            ledger: block_engine::Store::open_in_memory().unwrap(),
            git: git_service::GitService::new(),
            threads: RwLock::default(),
            worktrees: RwLock::default(),
            serial: tokio::sync::Mutex::new(()),
            containers,
            saved: Default::default(),
            dir,
        })
    }
    fn root(&self) -> PathBuf {
        self.dir.path().join("project").canonicalize().unwrap()
    }
    fn project(&self) -> String {
        self.root().display().to_string()
    }
    fn host(&self) -> VerdictHost<'_> {
        VerdictHost {
            board: self.board.clone(),
            git: self.git.clone(),
            root: self.root(),
            threads: &self.threads,
            worktrees: &self.worktrees,
            serial: &self.serial,
            containers: &self.containers,
            orbit: self.dir.path().join("orbit"),
        }
    }
    fn task(&self) -> Task {
        work::create_task(
            &self.board,
            &self.project(),
            &TaskDraft {
                spec_id: None,
                title: "Compare the work".into(),
                body: "BODY MUST NOT BE SENT".into(),
                role_id: None,
                execution_mode: None,
                isolation: None,
            },
        )
        .unwrap()
        .task
    }
    fn draft(&self, task: &Task, n: usize) -> ArenaDraft {
        ArenaDraft {
            task_id: task.id.to_string(),
            lanes: lanes(n),
            ..Default::default()
        }
    }
    fn preview(&self, draft: &ArenaDraft) -> Result<PreparedArena, CommandError> {
        self.preview_after(draft, || {})
    }
    /// The same, with `before` run ahead of each lane's own read.
    fn preview_after(
        &self,
        draft: &ArenaDraft,
        before: impl FnMut(),
    ) -> Result<PreparedArena, CommandError> {
        let before = std::cell::RefCell::new(before);
        arena::preview_arena(&self.board, draft, |lane| {
            (before.borrow_mut())();
            self.prepare(lane)
        })
    }
    /// One launch's own preview.
    fn prepare(&self, draft: &work::LaunchDraft) -> Result<work::PreparedLaunch, CommandError> {
        let profiles: Vec<AgentProfile> = [("fixture", "/bin/sh"), ("absent", "/nowhere/agent")]
            .iter()
            .map(|(id, binary)| {
                serde_json::from_value(serde_json::json!({
                    "id": id, "name": id, "runtime_id": "fixture", "binary": binary, "model": "m"
                }))
                .unwrap()
            })
            .collect();
        let offered = HashMap::from([("fixture".into(), options())]);
        work::preview_launch(
            &self.board,
            &self.git,
            &self.root(),
            &self.dir.path().join("trees"),
            &profiles,
            &offered,
            draft,
            &work::LaunchIsolation {
                defaults: self.saved.clone(),
                ..Default::default()
            },
        )
    }
    /// Launch as the command does, with `exits` naming the lanes whose agent leaves before it
    /// answers. A started lane is held as `register_launched_thread` holds it.
    async fn launch(
        &self,
        prepared: PreparedArena,
        exits: &[&str],
    ) -> Result<ArenaLaunched, CommandError> {
        let letters: HashMap<String, String> = prepared
            .view
            .lanes
            .iter()
            .map(|lane| (lane.preview.worktree.clone(), lane.letter.clone()))
            .collect();
        let (_held, reserved) =
            arena::reserve(&self.board, &self.git, &Default::default(), prepared)?;
        arena::launch_lanes(
            &self.board,
            &self.serial,
            reserved,
            |thread| self.threads.read().contains_key(thread),
            |lane| {
                let leaves = exits.contains(&letters[&lane.view.worktree].as_str());
                async move { self.start(&lane, leaves) }
            },
        )
        .await
    }
    fn start(&self, lane: &work::PreparedLaunch, leaves: bool) -> Result<(), CommandError> {
        let args = if leaves {
            vec!["-c".to_string(), "raise SystemExit(3)".to_string()]
        } else {
            [self.dir.path().join("peer.py"), self.dir.path().into()]
                .iter()
                .map(|path| path.display().to_string())
                .collect()
        };
        let runtime = agent_runtime::acp::AcpRuntime::custom(
            "fixture",
            "Fixture",
            self.python.display().to_string(),
            args,
        );
        let attempt = tokio::task::block_in_place(|| {
            work::attempt_launch(
                &self.board,
                &self.ledger,
                &self.git,
                lane,
                &options(),
                &Default::default(),
                |mut config| {
                    // The profile's program is a stand-in the preview could find.
                    config.binary = None;
                    tokio::runtime::Handle::current()
                        .block_on(runtime.launch(config))
                        .map_err(work::launch_error)
                },
            )
        })?;
        let session: Arc<dyn AgentSession> = attempt.launched.session.into();
        self.worktrees
            .write()
            .insert(lane.thread_id.clone(), attempt.worktree.clone());
        self.threads.write().insert(
            lane.thread_id.clone(),
            ThreadRuntime {
                session,
                profile_id: "fixture".into(),
                runtime_id: "fixture".into(),
                identity: tervin_core::AgentIdentity::new(
                    "fixture",
                    "Fixture",
                    tervin_core::Tier::Structured,
                ),
                placement: tervin_app::commands::ThreadPlacement::Shared {
                    path: attempt.worktree.path,
                    reason: "fixture".into(),
                },
                task_hold: Some(attempt.task_hold),
            },
        );
        Ok(())
    }
    fn arena(&self, task: &Task) -> Arena {
        self.board.arena(&task.id).unwrap().expect("an arena")
    }
    fn row(&self, task: &Task) -> Task {
        self.board.task(&task.id).unwrap().unwrap()
    }
    fn move_to(&self, task: &Task, status: TaskStatus) {
        work::move_task(&self.board, &self.project(), &task.id, status, None).unwrap();
    }
    /// Three running lanes in Review, each with one commit of its own.
    async fn in_review(&self) -> Task {
        let task = self.task();
        let prepared = self.preview(&self.draft(&task, 3)).unwrap();
        self.launch(prepared, &[]).await.unwrap();
        for lane in self.arena(&task).lanes {
            commit(&lane.worktree, &format!("lane {}\n", lane.letter));
        }
        self.move_to(&task, TaskStatus::InReview);
        self.row(&task)
    }
    async fn pick(&self, task: &Task, lane: &str) -> Result<Task, CommandError> {
        arena::pick_lane(self.host(), &task.id, lane).await
    }
    async fn decide(
        &self,
        task: &Task,
        verdict: Verdict,
        note: Option<&str>,
    ) -> Result<Task, CommandError> {
        // As Review sends it: the commit of the picked lane it drew.
        let head = match (verdict, self.row(task).worktree) {
            (Verdict::Approve, Some(at)) => Some(git(Path::new(&at), &["rev-parse", "HEAD"])),
            _ => None,
        };
        let drawn = shown(&self.host(), &task.id);
        let (head, drawn) = (head.as_deref(), drawn.as_ref());
        work::give_verdict_on(self.host(), &task.id, None, verdict, note, head, drawn).await
    }
    fn branches(&self) -> BTreeSet<String> {
        git(&self.root(), &["branch", "--format=%(refname:short)"])
            .lines()
            .map(String::from)
            .collect()
    }
}

/// The agents these tests started are stopped however a test ends.
impl Drop for Fixture {
    fn drop(&mut self) {
        let held: Vec<_> = self.threads.write().drain().collect();
        tokio::task::block_in_place(|| {
            for (_, runtime) in held {
                let _ =
                    tokio::runtime::Handle::current().block_on(runtime.session.shutdown_and_wait());
            }
        });
    }
}

fn commit(worktree: &str, text: &str) {
    let path = Path::new(worktree);
    std::fs::write(path.join("source"), text).unwrap();
    git(path, &["commit", "-am", "agent work"]);
}

fn there(lane: &tervin_work::ArenaLane) -> bool {
    Path::new(&lane.worktree).exists()
}

#[tokio::test(flavor = "multi_thread")]
async fn three_lanes_cut_three_worktrees_from_one_base_and_are_sent_the_same_bytes() {
    let Some(f) = Fixture::new() else { return };
    let task = f.task();
    let base = git(&f.root(), &["rev-parse", "HEAD"]);
    let prepared = f.preview(&f.draft(&task, 3)).unwrap();
    assert_eq!(prepared.view.launch_unmet, None);
    let shown = prepared.view.prompt.clone();
    assert!(!shown.contains("BODY MUST NOT BE SENT"));
    let answered = f.launch(prepared, &[]).await.unwrap();
    assert!(answered.lanes.iter().all(|l| l.started && l.said.is_none()));

    let arena = f.arena(&task);
    let key = task.key.to_lowercase();
    for (lane, letter) in arena.lanes.iter().zip(["a", "b", "c"]) {
        assert_eq!(lane.branch, format!("task/{key}-{letter}"));
        assert_eq!(lane.outcome, LaneOutcome::Running);
        let checkout = Path::new(&lane.worktree);
        assert_eq!(git(checkout, &["rev-parse", "HEAD"]), base);
        // What the agent itself was handed, read from the agent.
        let got = f.dir.path().join(format!("{}.json", lane.port.unwrap()));
        for _ in 0..500 {
            if got.exists() && std::fs::metadata(&got).unwrap().len() > 0 {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
        let got: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&got).unwrap()).unwrap();
        assert_eq!(got["text"], shown);
        assert_eq!(got["cwd"], checkout.display().to_string());
    }
    let ports: HashSet<_> = arena.lanes.iter().map(|lane| lane.port).collect();
    assert_eq!(ports.len(), 3);

    let runs = f.ledger.all_runs().unwrap();
    assert_eq!(runs.len(), 3);
    let mut seats = BTreeSet::new();
    for sealed in &runs {
        assert_eq!(sealed.run.task_id.as_ref(), Some(&task.id));
        let intent: serde_json::Value = serde_json::from_str(&sealed.run.intent).unwrap();
        assert_eq!(intent["prompt"], shown);
        assert_eq!(intent["arena"]["of"], 3);
        seats.insert(intent["arena"]["lane"].as_str().unwrap().to_string());
        let trace = work::read_run_trace(&f.ledger, &sealed.run.id).unwrap();
        let letter = intent["arena"]["lane"].as_str().unwrap().to_uppercase();
        assert!(work::render_run_trace_markdown(&trace)
            .unwrap()
            .contains(&format!("Arena lane {letter} of 3.")));
        // Each lane's own route, as an ordinary launch records one (spec 002).
        let thread = sealed.run.thread_id.as_ref().unwrap();
        assert!(f.board.thread_route(thread.as_str()).unwrap().is_some());
    }
    assert_eq!(seats.len(), 3);
    let row = f.row(&task);
    assert_eq!(row.status, TaskStatus::InProgress);
    assert_eq!((row.thread_id, row.port, row.branch), (None, None, None));
    let cards = work::list_tasks(&f.board, &f.project(), &Default::default()).unwrap();
    assert_eq!(cards[0].arena.as_ref().unwrap().lanes.len(), 3);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_arena_that_could_not_be_launched_whole_is_refused_before_anything_starts() {
    let Some(f) = Fixture::new() else { return };
    let task = f.task();
    let code = |n| f.preview(&f.draft(&task, n)).err().unwrap().code;
    assert_eq!(code(1), "arena_lanes_too_few");
    assert_eq!(code(5), "arena_lanes_too_many");

    let mut draft = f.draft(&task, 3);
    draft.lanes[1].profile_id = Some("absent".into());
    let prepared = f.preview(&draft).unwrap();
    let why = prepared.view.launch_unmet.clone().unwrap();
    assert!(why.starts_with("Lane B: "), "{why}");
    assert_eq!(
        f.launch(prepared, &[]).await.err().unwrap().code,
        "launch_unmet"
    );

    let mut launched = f.task();
    launched.branch = Some("task/before".into());
    f.board.update_task(&launched).unwrap();
    let prepared = f.preview(&f.draft(&launched, 2)).unwrap();
    assert_eq!(
        prepared.view.launch_unmet.as_deref(),
        Some(tervin_work::store::ARENA_LAUNCHED)
    );
    assert!(f.ledger.all_runs().unwrap().is_empty());
    assert!(!f.dir.path().join("trees").exists());
}

#[tokio::test(flavor = "multi_thread")]
async fn an_open_plan_gate_refuses_every_lane() {
    let Some(f) = Fixture::new() else { return };
    let mut task = f.task();
    let now = tervin_core::now();
    let spec = tervin_work::Spec {
        id: tervin_core::SpecId::new(),
        project_root: f.project(),
        slug: "approved".into(),
        declared_id: None,
        title: "Approved".into(),
        status: tervin_work::SpecStatus::Approved,
        repos: vec![],
        execution_mode: tervin_work::ExecutionMode::SupervisedMultiAgent,
        skill_profile: None,
        spec_hash: Some(block_engine::run::spec_hash("approved")),
        created_at: now,
        updated_at: now,
        approved_at: Some(now),
    };
    f.board.save_spec(&spec).unwrap();
    task.spec_id = Some(spec.id.clone());
    f.board.update_task(&task).unwrap();
    let before = f.preview(&f.draft(&task, 2)).unwrap();
    assert_eq!(before.view.launch_unmet, None);
    f.board
        .request_gate(&tervin_work::GateRequest {
            id: tervin_work::mint_id("gate"),
            kind: tervin_work::GateKind::Plan,
            task_id: None,
            spec_id: Some(spec.id),
            thread_id: None,
            summary: "Approve this task list".into(),
            deadline_kind: tervin_work::DeadlineKind::NothingWaiting,
            requested_at: now,
            answered_at: None,
            answer: None,
        })
        .unwrap();
    // One sentence about the Task rather than one about lane A.
    let during = f.preview(&f.draft(&task, 2)).unwrap();
    assert_eq!(
        during.view.launch_unmet.as_deref(),
        Some(tervin_work::store::PLAN_GATE_OPEN)
    );
    assert!(f.launch(before, &[]).await.is_err());
    assert!(!f.dir.path().join("trees").exists());
    assert!(f.board.arena(&task.id).unwrap().is_none());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_lane_whose_agent_exits_is_failed_and_the_others_run() {
    let Some(f) = Fixture::new() else { return };
    let task = f.task();
    let prepared = f.preview(&f.draft(&task, 3)).unwrap();
    let answered = f.launch(prepared, &["b"]).await.unwrap();
    let started: Vec<bool> = answered.lanes.iter().map(|lane| lane.started).collect();
    assert_eq!(started, [true, false, true]);
    let arena = f.arena(&task);
    assert_eq!(arena.lanes[1].outcome, LaneOutcome::Failed);
    assert_eq!(arena.lanes[1].note, answered.lanes[1].said);
    assert!(arena.lanes[1].note.is_some());
    assert!(!there(&arena.lanes[1]));
    assert!(arena.closed_at.is_none());

    // An ordinary launch beside the lanes would be a fourth nobody compares.
    let beside = f.preview(&f.draft(&task, 2)).unwrap();
    assert_eq!(
        beside.view.launch_unmet.as_deref(),
        Some(tervin_work::store::ARENA_OPEN)
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn an_arena_where_no_lane_starts_says_why_of_each_and_gives_the_task_back() {
    let Some(f) = Fixture::new() else { return };
    let task = f.task();
    let prepared = f.preview(&f.draft(&task, 2)).unwrap();
    let refused = f.launch(prepared, &["a", "b"]).await.err().unwrap();
    assert_eq!(refused.code, "arena_not_started");
    assert!(refused.message.contains("Lane A: ") && refused.message.contains("Lane B: "));
    assert!(f.arena(&task).closed_at.is_some());
    let row = f.row(&task);
    assert_eq!(row.status, task.status);
    f.board
        .claim_task_launch(&row, &[], None, &ThreadId::new(), None)
        .expect("the Task takes an ordinary launch again");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_base_that_moved_since_the_preview_starts_no_lane() {
    let Some(f) = Fixture::new() else { return };
    let task = f.task();
    let prepared = f.preview(&f.draft(&task, 2)).unwrap();
    commit(&f.project(), "moved\n");
    let refused = f.launch(prepared, &[]).await.err().unwrap();
    assert_eq!(refused.code, "stale_preview");
    assert!(f.board.arena(&task.id).unwrap().is_none());
    assert!(!f.dir.path().join("trees").exists());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_preview_is_submitted_once_and_only_as_it_was_shown() {
    let Some(f) = Fixture::new() else { return };
    let task = f.task();
    let held = arena::Arenas::default();
    let mut draft = f.draft(&task, 2);
    let prepared = f.preview(&draft).unwrap();
    draft.preview_id = Some(prepared.view.preview_id.clone());
    held.remember(prepared);
    let mut other = draft.clone();
    other.lanes[1].profile_id = Some("absent".into());
    assert_eq!(
        held.take(&other, &f.root()).err().unwrap().code,
        "stale_preview"
    );
    assert!(held.take(&draft, f.dir.path()).is_err());
    assert!(held.take(&draft, &f.root()).is_ok());
    assert!(held.take(&draft, &f.root()).is_err());
}

#[tokio::test(flavor = "multi_thread")]
async fn every_lane_runs_under_the_one_role_whose_instructions_appear_once() {
    let Some(f) = Fixture::new() else { return };
    let task = f.task();
    let now = tervin_core::now();
    let role = tervin_work::Role {
        id: tervin_core::RoleId::new(),
        project_root: f.project(),
        name: "Coder".into(),
        colour: "#7C5CFF".into(),
        glyph: None,
        default_mode: tervin_work::ExecutionMode::SingleAgent,
        instructions: "Write the test first.".into(),
        handoff_rules: Vec::new(),
        subagent_policy: String::new(),
        tools: tervin_core::ToolKind::ALL.iter().copied().collect(),
        permission: tervin_core::PermissionLevel::AsRules,
        skills: Vec::new(),
        created_at: now,
        updated_at: now,
    };
    f.board.save_role(&role).unwrap();
    let mut draft = f.draft(&task, 2);
    draft.role_id = Some(role.id.to_string());
    let prepared = f.preview(&draft).unwrap();
    assert_eq!(prepared.view.prompt.matches(&role.instructions).count(), 1);
    f.launch(prepared, &[]).await.unwrap();
    let runs = f.ledger.all_runs().unwrap();
    assert_eq!(runs.len(), 2);
    assert!(runs
        .iter()
        .all(|sealed| sealed.run.role_name.as_deref() == Some("Coder")));
    assert_eq!(f.row(&task).role_id, Some(role.id));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_verdict_before_a_pick_is_refused_and_stops_no_lane() {
    let Some(f) = Fixture::new() else { return };
    let task = f.in_review().await;
    for (verdict, note) in [(Verdict::Approve, None), (Verdict::SendBack, Some("again"))] {
        let refused = f.decide(&task, verdict, note).await.err().unwrap();
        assert_eq!(refused.code, "arena_unpicked");
    }
    assert_eq!(f.threads.read().len(), 3);
    assert!(f.board.verdicts(&task.id).unwrap().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn approve_merges_the_picked_lane_alone_after_the_others_stopped_and_before_they_go() {
    let Some(f) = Fixture::new() else { return };
    let task = f.in_review().await;
    let arena = f.arena(&task);
    let picked = f.pick(&task, "b").await.unwrap();
    assert_eq!(picked.thread_id.as_ref(), Some(&arena.lanes[1].thread_id));
    assert_eq!(picked.worktree.as_ref(), Some(&arena.lanes[1].worktree));
    assert_eq!(picked.port, arena.lanes[1].port);
    assert!(f.pick(&task, "a").await.is_err(), "a second pick");

    // Runs inside the squash: both losing checkouts are still there while it is committed.
    let hook = f.root().join(".git/hooks/pre-commit");
    let losers = [&arena.lanes[0].worktree, &arena.lanes[2].worktree];
    std::fs::write(
        &hook,
        format!(
            "#!/bin/sh\ntest -d '{}' && test -d '{}'\n",
            losers[0], losers[1]
        ),
    )
    .unwrap();
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
    let done = f.decide(&picked, Verdict::Approve, None).await.unwrap();
    assert_eq!(done.status, TaskStatus::Done);
    assert!(
        f.threads.read().is_empty(),
        "a losing agent was left running"
    );
    let source = std::fs::read_to_string(f.root().join("source")).unwrap();
    assert_eq!(source, "lane b\n");
    assert_eq!(git(&f.root(), &["rev-list", "--count", "main"]), "2");

    let after = f.arena(&task);
    assert_eq!(after.verdict, Some(Verdict::Approve));
    let branches = f.branches();
    for at in [0, 2] {
        let lane = &after.lanes[at];
        assert!(!there(lane), "a clean losing checkout was left behind");
        assert!(
            branches.contains(&lane.branch),
            "a losing branch was deleted"
        );
        assert!(lane.note.as_ref().unwrap().contains(&lane.branch));
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_picked_lane_that_waits_in_the_merge_queue_is_named_there() {
    let Some(f) = Fixture::new() else { return };
    let task = f.in_review().await;
    let picked = f.pick(&task, "b").await.unwrap();
    std::fs::write(f.root().join("other"), "other\n").unwrap();
    git(&f.root(), &["add", "other"]);
    git(&f.root(), &["commit", "-m", "main moved"]);
    let waits = f.decide(&picked, Verdict::Approve, None).await.unwrap();
    assert_eq!(waits.status, TaskStatus::InReview);
    let queue = work::merge_queue::list_queue(&f.board, &f.git, &f.root(), f.dir.path()).unwrap();
    assert_eq!(queue.rows[0].lane.as_deref(), Some("B"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_losing_lanes_uncommitted_work_survives_the_verdict_and_the_archive() {
    let Some(f) = Fixture::new() else { return };
    let task = f.in_review().await;
    let loser = f.arena(&task).lanes[0].clone();
    let work_left = Path::new(&loser.worktree).join("unsaved");
    std::fs::write(&work_left, "not committed\n").unwrap();
    f.pick(&task, "b").await.unwrap();
    f.decide(&task, Verdict::Approve, None).await.unwrap();
    assert!(work_left.exists());
    let after = f.arena(&task);
    let note = after.lanes[0].note.clone().unwrap();
    assert!(
        note.contains("kept") && note.contains("untracked"),
        "{note}"
    );
    assert!(!there(&after.lanes[2]));

    let refused = work::archive_with_cleanup(f.host(), &task.id)
        .await
        .err()
        .unwrap();
    assert_eq!(refused.code, "archive_cleanup");
    assert!(refused.message.contains("lane A"), "{}", refused.message);
    assert!(work_left.exists());
}

#[tokio::test(flavor = "multi_thread")]
async fn an_approval_that_could_not_merge_removes_no_lane_and_leaves_the_arena_open() {
    let Some(f) = Fixture::new() else { return };
    let task = f.in_review().await;
    f.pick(&task, "b").await.unwrap();
    std::fs::write(f.root().join("source"), "dirty\n").unwrap();
    assert!(f.decide(&task, Verdict::Approve, None).await.is_err());
    let arena = f.arena(&task);
    assert!(arena.closed_at.is_none());
    assert!(arena.lanes.iter().all(there));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_reject_stops_every_lane_and_keeps_each_checkout_until_the_task_is_archived() {
    let Some(f) = Fixture::new() else { return };
    let task = f.in_review().await;
    f.decide(&task, Verdict::Reject, Some("None of these"))
        .await
        .unwrap();
    assert!(f.threads.read().is_empty());
    let arena = f.arena(&task);
    assert_eq!(arena.verdict, Some(Verdict::Reject));
    assert!(arena.lanes.iter().all(there));
    work::archive_with_cleanup(f.host(), &task.id)
        .await
        .unwrap();
    assert!(!f.arena(&task).lanes.iter().any(there));
    let branches = f.branches();
    assert!(arena
        .lanes
        .iter()
        .all(|lane| branches.contains(&lane.branch)));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_send_back_goes_to_the_picked_lane_and_stops_the_others() {
    let Some(f) = Fixture::new() else { return };
    let task = f.in_review().await;
    let arena = f.arena(&task);
    f.pick(&task, "c").await.unwrap();
    let back = f
        .decide(&task, Verdict::SendBack, Some("Handle the empty case"))
        .await
        .unwrap();
    assert_eq!(back.status, TaskStatus::InProgress);
    let held: Vec<ThreadId> = f.threads.read().keys().cloned().collect();
    assert_eq!(held, [arena.lanes[2].thread_id.clone()]);
    assert!(arena.lanes.iter().all(there));
}

/// A second window, or this one after a restart: the board and the disk without the agents.
#[tokio::test(flavor = "multi_thread")]
async fn a_losing_lane_this_window_never_saw_stop_keeps_its_checkout_until_archive() {
    let Some(f) = Fixture::new() else { return };
    let task = f.in_review().await;
    let held: Vec<_> = f.threads.write().drain().collect();
    f.pick(&task, "a").await.unwrap();
    f.decide(&task, Verdict::Approve, None).await.unwrap();
    for (_, runtime) in held {
        runtime.session.shutdown_and_wait().await.unwrap();
    }
    let after = f.arena(&task);
    for lane in &after.lanes[1..] {
        assert!(
            there(lane),
            "a checkout went while its agent may have been writing"
        );
        assert!(lane.note.as_ref().unwrap().contains("did not see"));
    }
    work::archive_with_cleanup(f.host(), &task.id)
        .await
        .unwrap();
    assert!(!f.arena(&task).lanes.iter().any(there));
}

#[tokio::test(flavor = "multi_thread")]
async fn stopping_a_lane_keeps_its_checkout_and_a_running_one_refuses_the_delete() {
    let Some(f) = Fixture::new() else { return };
    let task = f.task();
    let prepared = f.preview(&f.draft(&task, 2)).unwrap();
    f.launch(prepared, &[]).await.unwrap();
    let lane = f.arena(&task).lanes[0].clone();
    work::stop_before_retirement(f.host(), &lane.thread_id)
        .await
        .unwrap();
    let checkout = f.worktrees.read()[&lane.thread_id].clone();
    let kept =
        work::retire_unowned_worktree(&f.board, &f.git, &checkout, Some(&lane.thread_id)).unwrap();
    assert!(matches!(kept, WorktreeOutcome::Kept { .. }), "{kept:?}");
    let arena = f.arena(&task);
    assert!(there(&arena.lanes[0]));
    assert_eq!(arena.lanes[0].outcome, LaneOutcome::Stopped);
    assert_eq!(arena.lanes[1].outcome, LaneOutcome::Running);

    let live: HashSet<ThreadId> = f.threads.read().keys().cloned().collect();
    let records = f.dir.path().join("records");
    let delete = |id: &TaskId| work::delete_task(&f.board, &f.project(), id, &live, &records);
    let refused = delete(&task.id).err().unwrap();
    assert_eq!(refused.code, "thread_running");
    assert!(refused.message.contains("Lane B"), "{}", refused.message);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_lane_whose_checkout_is_gone_cannot_be_picked() {
    let Some(f) = Fixture::new() else { return };
    let task = f.in_review().await;
    let lane = f.arena(&task).lanes[0].clone();
    std::fs::remove_dir_all(&lane.worktree).unwrap();
    let refused = f.pick(&task, "a").await.err().unwrap();
    assert!(
        refused.message.contains("no checkout"),
        "{}",
        refused.message
    );
    assert!(f.arena(&task).picked.is_none());
}

#[tokio::test(flavor = "multi_thread")]
async fn review_reads_each_lanes_change_and_says_when_they_all_made_the_same_one() {
    let Some(f) = Fixture::new() else { return };
    let _task = f.in_review().await;
    let read = || {
        let live = HashSet::new();
        let mut rows = work::list_review_gates(&f.board, &f.git, &f.root(), &live).unwrap();
        arena::describe(&mut rows, &f.board, &f.git, &f.ledger).unwrap();
        rows.remove(0).arena.expect("an open arena")
    };
    let apart = read();
    assert!(!apart.converged);
    assert!(apart.lanes.iter().all(|lane| lane.files == Some(1)));
    // What the window asks for with the tip: that lane's committed work and no other's.
    let mode = git_service::DiffMode::Range {
        base: apart.arena.base_sha.clone(),
        candidate: apart.lanes[1].tip.clone().unwrap(),
    };
    let drawn = f.git.diff(&f.root(), mode, "").unwrap();
    assert_eq!(drawn.len(), 1);
    assert!(format!("{:?}", drawn[0].hunks).contains("lane b"));
    assert!(apart.lanes.iter().all(|lane| lane.uncommitted == Some(0)));
    for lane in &apart.arena.lanes {
        commit(&lane.worktree, "the same change\n");
    }
    assert!(read().converged);
    std::fs::write(Path::new(&apart.arena.lanes[0].worktree).join("new"), "x").unwrap();
    let dirty = read();
    assert_eq!(dirty.lanes[0].uncommitted, Some(1));
    assert_eq!(dirty.lanes[0].files, Some(2));
    // The base committed by every lane is nobody's work, not three lanes agreeing.
    for lane in &apart.arena.lanes {
        git(
            Path::new(&lane.worktree),
            &["reset", "--hard", &apart.arena.base_sha],
        );
    }
    assert!(!read().converged);
}

/// The commit Review showed is the commit merged, whatever the agent did since.
#[tokio::test(flavor = "multi_thread")]
async fn an_approve_merges_only_the_commit_review_showed_of_the_picked_lane() {
    let Some(f) = Fixture::new() else { return };
    let task = f.in_review().await;
    f.pick(&task, "b").await.unwrap();
    let lane = f.arena(&task).lanes[1].clone();
    // A tag of the branch's own name, on another commit, is not what Review reads.
    git(&f.root(), &["tag", &lane.branch, "main"]);
    let mut rows = work::list_review_gates(&f.board, &f.git, &f.root(), &HashSet::new()).unwrap();
    arena::describe(&mut rows, &f.board, &f.git, &f.ledger).unwrap();
    let tip = rows.remove(0).arena.unwrap().lanes[1].tip.clone().unwrap();
    assert_eq!(tip, git(Path::new(&lane.worktree), &["rev-parse", "HEAD"]));

    let drawn = shown(&f.host(), &task.id);
    commit(&lane.worktree, "written after the read\n");
    for head in [Some(tip.as_str()), None] {
        let refused = work::give_verdict_on(
            f.host(),
            &task.id,
            None,
            Verdict::Approve,
            None,
            head,
            drawn.as_ref(),
        )
        .await
        .unwrap_err();
        assert!(
            refused.message.contains("Refresh Review"),
            "{}",
            refused.message
        );
    }
    assert_eq!(git(&f.root(), &["rev-list", "--count", "main"]), "1");
    assert!(f.arena(&task).closed_at.is_none());
    f.decide(&task, Verdict::Approve, None).await.unwrap();
}

/// Approve beside an open pull request leaves the branch alone, and the press was that one.
#[tokio::test(flavor = "multi_thread")]
async fn an_approve_of_a_lanes_open_pull_request_squashes_nothing_once_it_is_closed() {
    let Some(f) = Fixture::new() else { return };
    let task = f.in_review().await;
    f.pick(&task, "b").await.unwrap();
    git(
        &f.root(),
        &["update-ref", "refs/remotes/origin/main", "main"],
    );
    let github_has = |state| {
        let pr = tervin_work::TaskPullRequest {
            number: 7,
            url: "https://github.com/owner/repo/pull/7".into(),
            state,
        };
        f.board.note_pull_request(&task.id, Some(&pr)).unwrap();
    };
    github_has(tervin_work::PullRequestState::Open);
    let drawn = shown(&f.host(), &task.id);
    let Some(work::Shown::Checkout { head, .. }) = &drawn else {
        panic!("{drawn:?}");
    };
    github_has(tervin_work::PullRequestState::Closed);
    let refused = work::give_verdict_on(
        f.host(),
        &task.id,
        None,
        Verdict::Approve,
        None,
        Some(head),
        drawn.as_ref(),
    )
    .await
    .unwrap_err();
    assert!(
        refused.message.contains("no longer open"),
        "{}",
        refused.message
    );
    assert_eq!(git(&f.root(), &["rev-list", "--count", "main"]), "1");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_role_whose_permission_changed_between_two_lanes_previews_launches_neither() {
    let Some(f) = Fixture::new() else { return };
    let task = f.task();
    let now = tervin_core::now();
    let mut role = tervin_work::Role {
        id: tervin_core::RoleId::new(),
        project_root: f.project(),
        name: "Planner".into(),
        colour: "#7C5CFF".into(),
        glyph: None,
        default_mode: tervin_work::ExecutionMode::SingleAgent,
        instructions: String::new(),
        handoff_rules: Vec::new(),
        subagent_policy: String::new(),
        tools: tervin_core::ToolKind::ALL.iter().copied().collect(),
        permission: tervin_core::PermissionLevel::Plan,
        skills: Vec::new(),
        created_at: now,
        updated_at: now,
    };
    f.board.save_role(&role).unwrap();
    let mut draft = f.draft(&task, 2);
    draft.role_id = Some(role.id.to_string());
    let read = std::cell::Cell::new(0);
    let prepared = f
        .preview_after(&draft, || {
            // Lowered for lane B's read and put back after it, so the row at launch matches A's.
            read.set(read.get() + 1);
            role.permission = if read.get() == 2 {
                tervin_core::PermissionLevel::AsRules
            } else {
                tervin_core::PermissionLevel::Plan
            };
            f.board.save_role(&role).unwrap();
        })
        .unwrap();
    let why = prepared.view.launch_unmet.clone().expect("a refusal");
    assert!(why.starts_with("Lane B") && why.contains("Role"), "{why}");
    assert!(f.launch(prepared, &[]).await.is_err());
    assert!(f.board.arena(&task.id).unwrap().is_none());
}

/// The project's own setting decides where a lane runs, as it does for one launch: no lane is
/// quietly put in a worktree on the host instead.
#[tokio::test(flavor = "multi_thread")]
async fn a_project_that_launches_in_a_container_has_every_lane_in_one_or_is_refused() {
    let Some(mut f) = Fixture::new() else { return };
    f.saved = tervin_app::isolation_defaults::Saved::Read {
        defaults: tervin_app::isolation_defaults::ProjectIsolation {
            default_tier: tervin_core::Isolation::Container,
            image: None,
            image_id: None,
            image_source: None,
            consented_digest: None,
            extra_mounts: Vec::new(),
        },
    };
    let task = f.task();
    let prepared = f.preview(&f.draft(&task, 2)).unwrap();
    for lane in &prepared.view.lanes {
        assert_eq!(lane.preview.isolation, tervin_core::Isolation::Container);
    }
    // No docker was read in this fixture.
    assert!(prepared.view.launch_unmet.is_some());
    assert!(f.launch(prepared, &[]).await.is_err());
    assert!(f.board.arena(&task.id).unwrap().is_none());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_lane_whose_container_was_not_seen_gone_stays_claimed_and_its_task_is_not_given_back() {
    let Some(f) = Fixture::new() else { return };
    let task = f.task();
    let prepared = f.preview(&f.draft(&task, 2)).unwrap();
    let (_held, lanes) = arena::reserve(&f.board, &f.git, &Default::default(), prepared).unwrap();
    let refused = arena::launch_lanes(
        &f.board,
        &f.serial,
        lanes,
        |_| false,
        |lane| async move {
            let code = match lane.view.branch.ends_with("-a") {
                true => "container_unconfirmed",
                false => "launch",
            };
            Err(CommandError {
                code: code.into(),
                message: "said".into(),
            })
        },
    )
    .await
    .unwrap_err();
    assert!(refused.message.contains("one may be"), "{refused:?}");
    let arena = f.arena(&task);
    assert_eq!(arena.lanes[0].outcome, LaneOutcome::Claimed);
    assert_eq!(arena.lanes[1].outcome, LaneOutcome::Failed);
    assert_eq!(
        arena.closed_at, None,
        "the Task could be launched beside it"
    );
}

/// The open project can be one directory of a repository, and a lane can commit beside it.
#[tokio::test(flavor = "multi_thread")]
async fn review_counts_what_a_lane_changed_outside_the_open_project() {
    let Some(f) = Fixture::new() else { return };
    let task = f.in_review().await;
    let mut rows = work::list_review_gates(&f.board, &f.git, &f.root(), &HashSet::new()).unwrap();
    arena::describe(&mut rows, &f.board, &f.git, &f.ledger).unwrap();
    assert_eq!(rows[0].arena.as_ref().unwrap().lanes[0].outside, Some(0));

    let inner = f.root().join("inner");
    std::fs::create_dir(&inner).unwrap();
    // A pick made after the listing was read is on the Task the answer carries.
    f.pick(&task, "a").await.unwrap();
    assert_eq!(rows[0].task.thread_id, None);
    arena::describe(&mut rows, &f.board, &f.git, &f.ledger).unwrap();
    assert_eq!(rows[0].task.thread_id, f.row(&task).thread_id);
    assert!(rows[0].task.thread_id.is_some());

    assert_eq!(
        arena::outside(&f.git, &inner, &["inner/kept".into(), "source".into()]),
        1
    );
}

const OWNER_DIR: &str = "TERVIN_TEST_TASK_OWNER";

/// The other Tervin: launches one Task's agent and an arena's three, says which Tasks they are,
/// and holds them. A line on its input stops the first agent and one lane; its end stops all.
async fn own_two_tasks(dir: PathBuf) {
    let f = Fixture::on(Dir(dir, None), |_| {}).expect("git and python");
    let single = f.task();
    let draft = work::LaunchDraft {
        task_id: single.id.to_string(),
        profile_id: Some("fixture".into()),
        model: Some("m".into()),
        ..Default::default()
    };
    let prepared = f.prepare(&draft).unwrap();
    f.start(&prepared, false).unwrap();
    let raced = f.in_review().await;
    // As a launch holds its Task before it writes the claim.
    let claiming = f.task();
    let _held = work::hold_task(&f.board, &claiming.id).unwrap();
    let say = |name: &str, what: &str| {
        let whole = f.dir.path().join("saying");
        std::fs::write(&whole, what).unwrap();
        std::fs::rename(whole, f.dir.path().join(name)).unwrap();
    };
    say(
        "owned",
        &format!("{} {} {}", single.id, raced.id, claiming.id),
    );
    let mut line = String::new();
    if tokio::task::block_in_place(|| std::io::stdin().read_line(&mut line)).unwrap() == 0 {
        return;
    }
    let lane = f.arena(&raced).lanes[2].thread_id.clone();
    for thread in [f.row(&single).thread_id.unwrap(), lane] {
        work::stop_before_retirement(f.host(), &thread)
            .await
            .unwrap();
    }
    say("stopped", "");
    let _ = tokio::task::block_in_place(|| std::io::stdin().read_line(&mut line));
}

/// Killed with its test, so a failed one leaves no process behind.
struct Killed(std::process::Child);

impl Drop for Killed {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// #786, against a second process that really runs the agents.
#[tokio::test(flavor = "multi_thread")]
async fn a_task_whose_agent_another_tervin_runs_is_not_deleted_judged_or_retired_until_it_ends() {
    if let Some(dir) = std::env::var_os(OWNER_DIR) {
        return own_two_tasks(dir.into()).await;
    }
    let Some(f) = Fixture::new() else { return };
    let mut owner = Killed(
        Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "a_task_whose_agent_another_tervin_runs_is_not_deleted_judged_or_retired_until_it_ends",
                "--nocapture",
            ])
            .env(OWNER_DIR, f.dir.path())
            // Its agents leave when their pipe closes, so killing it strands none of them.
            .env("PEER_LEAVES", "1")
            .stdin(std::process::Stdio::piped())
            .spawn()
            .unwrap(),
    );
    let said = |owner: &mut Killed, name: &str| {
        // Six git checkouts and four interpreters on a loaded machine.
        let until = std::time::Instant::now() + std::time::Duration::from_secs(90);
        loop {
            if let Ok(what) = std::fs::read_to_string(f.dir.path().join(name)) {
                return what;
            }
            assert!(owner.0.try_wait().unwrap().is_none(), "the owner left");
            assert!(std::time::Instant::now() < until, "no `{name}` in 90s");
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
    };
    let ids = said(&mut owner, "owned");
    let ids: Vec<&str> = ids.split(' ').collect();
    let task = |id: &str| f.board.task(&TaskId::from_external(id)).unwrap();
    let [single, raced, claiming] = [0, 1, 2].map(|at| task(ids[at]).unwrap());
    let records = f.dir.path().join("records");
    let delete =
        |t: &Task| work::delete_task(&f.board, &f.project(), &t.id, &HashSet::new(), &records);
    let elsewhere = |e: CommandError| {
        assert_eq!(e.code, "agent_elsewhere", "{}", e.message);
        assert!(e.message.contains("Another Tervin"), "{}", e.message);
    };

    // Alive.
    elsewhere(delete(&single).unwrap_err());
    elsewhere(delete(&raced).unwrap_err());
    let raced = f.pick(&raced, "a").await.unwrap();
    for (verdict, note) in [
        (Verdict::Approve, None),
        (Verdict::Reject, Some("no")),
        (Verdict::SendBack, Some("again")),
    ] {
        elsewhere(f.decide(&raced, verdict, note).await.unwrap_err());
    }
    f.move_to(&single, TaskStatus::Cancelled);
    elsewhere(
        work::archive_with_cleanup(f.host(), &single.id)
            .await
            .err()
            .unwrap(),
    );
    assert!(f.row(&single).archived_at.is_none());
    // An archive that keeps the checkout goes through, and a Stop here still removes nothing.
    f.move_to(&single, TaskStatus::Backlog);
    work::archive_with_cleanup(f.host(), &single.id)
        .await
        .unwrap();
    let checkout = ThreadWorktree {
        path: single.worktree.clone().unwrap().into(),
        cwd: single.worktree.clone().unwrap().into(),
        repo: f.root(),
        branch: single.branch.clone().unwrap(),
    };
    let retire = || {
        work::retire_unowned_worktree(&f.board, &f.git, &checkout, single.thread_id.as_ref())
            .unwrap()
    };
    match retire() {
        WorktreeOutcome::Kept { reason, .. } => {
            assert!(reason.contains("Another Tervin"), "{reason}")
        }
        other => panic!("{other:?}"),
    }
    // A Task has one arena, so a refused one must not have been spent.
    let prepared = f.preview(&f.draft(&claiming, 2)).unwrap();
    assert_eq!(prepared.view.launch_unmet, None);
    elsewhere(f.launch(prepared, &[]).await.unwrap_err());
    assert!(f.board.arena(&claiming.id).unwrap().is_none());
    assert!(Path::new(single.worktree.as_ref().unwrap()).exists());
    assert!(f.board.verdicts(&raced.id).unwrap().is_empty());
    assert!(f.arena(&raced).lanes.iter().all(there));
    assert_eq!(git(&f.root(), &["rev-list", "--count", "main"]), "1");

    // Still alive, with the first Task's agent stopped and two of the arena's three running.
    use std::io::Write;
    owner
        .0
        .stdin
        .as_mut()
        .unwrap()
        .write_all(b"stop\n")
        .unwrap();
    said(&mut owner, "stopped");
    let removed = retire();
    assert!(
        matches!(removed, WorktreeOutcome::Removed { .. }),
        "{removed:?}"
    );
    assert!(!Path::new(single.worktree.as_ref().unwrap()).exists());
    delete(&single).unwrap();
    elsewhere(delete(&raced).unwrap_err());

    // Killed, with nothing of its own done on the way out.
    owner.0.kill().unwrap();
    owner.0.wait().unwrap();
    f.decide(&raced, Verdict::Approve, None).await.unwrap();
    assert!(!Path::new(raced.worktree.as_ref().unwrap()).exists());
    delete(&raced).unwrap();
    assert!(f.board.task(&raced.id).unwrap().is_none());
}

/// A command `lane` ran, as its Block is kept.
fn block_of(lane: &ThreadId, command: &str, output: &str) -> block_engine::Block {
    let mut block = block_engine::Block::new(
        tervin_core::PaneId::new(),
        tervin_core::SessionId::new(),
        command,
        "/tmp",
        "local",
    );
    block.thread_id = Some(lane.clone());
    block.status = block_engine::BlockStatus::Succeeded;
    block.output.inline = output.as_bytes().to_vec();
    // As every Block of an agent's is.
    block.output.truncated = true;
    block.parsed = block_engine::parse::extract(output, "/");
    block
}

fn ran(f: &Fixture, lane: &ThreadId, command: &str, output: &str) {
    f.ledger
        .upsert_block(&block_of(lane, command, output))
        .unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_criterion_is_seen_only_where_that_lane_ran_the_test_it_names() {
    use tervin_app::work::evidence::Seen;
    let Some(f) = Fixture::new() else { return };
    let task = f.in_review().await;
    let criterion = |text: &str, test_name: Option<&str>| work::CriterionDraft {
        text: text.into(),
        test_name: test_name.map(String::from),
        ..serde_json::from_value(serde_json::json!({ "text": "" })).unwrap()
    };
    let drafts = [
        criterion("Two add up", Some("adds")),
        criterion("It reads well", None),
    ];
    work::set_task_criteria(&f.board, &f.project(), &task.id, &drafts).unwrap();
    let seen = |lane: usize| {
        let mut rows =
            work::list_review_gates(&f.board, &f.git, &f.root(), &HashSet::new()).unwrap();
        arena::describe(&mut rows, &f.board, &f.git, &f.ledger).unwrap();
        let lanes = &rows[0].arena.as_ref().unwrap().lanes;
        let seen = |at: usize| lanes[lane].criteria[at].seen.clone();
        assert_eq!(seen(1), Seen::NoTest);
        seen(0)
    };
    let lanes = f.arena(&task).lanes;
    let log = |line: &str| {
        format!("running 1 test\n{line}\ntest result: ok. 1 passed; 0 failed; 0 ignored\n")
    };
    assert_eq!(seen(0), Seen::NotSeen);
    // It names the test and passes, and ran something else; then a saved log is printed.
    ran(
        &f,
        &lanes[0].thread_id,
        "cargo test adds",
        &log("test a::other ... ok"),
    );
    ran(
        &f,
        &lanes[0].thread_id,
        "cat cargo test.log",
        &log("test a::adds ... ok"),
    );
    assert_eq!(seen(0), Seen::NotSeen);
    ran(
        &f,
        &lanes[0].thread_id,
        "cargo test",
        &log("test a::adds ... ok"),
    );
    assert!(matches!(seen(0), Seen::Passed { command, .. } if command == "cargo test"));
    assert_eq!(
        seen(1),
        Seen::NotSeen,
        "another lane's run was taken for it"
    );
    // A longer log an adapter cut may have held a later failure, so the older pass is not offered.
    let cut = format!(
        "running 90 tests\n{}\u{2026}",
        "test a::b ... ok\n".repeat(9)
    );
    let mut newer = block_of(&lanes[0].thread_id, "cargo test", &cut);
    f.ledger.upsert_block(&newer).unwrap();
    assert_eq!(seen(0), Seen::NotSeen);
    // A newer failure whose summary Tervin reads no count from is still the newest.
    newer.command = "pytest -v".into();
    newer.output.inline = b"a.py::adds FAILED\n".to_vec();
    f.ledger.upsert_block(&newer).unwrap();
    assert!(matches!(seen(0), Seen::Failed { command, .. } if command == "pytest -v"));
    // The newest run decides, and one failure of that name in it is a failure.
    let both = log("test a::adds ... ok\ntest b::adds ... FAILED");
    ran(&f, &lanes[0].thread_id, "cargo test", &both);
    assert!(matches!(seen(0), Seen::Failed { .. }));
    let met = f.board.criteria(&task.id).unwrap();
    assert!(met.iter().all(|c| c.met_at.is_none()), "one was marked met");
}
