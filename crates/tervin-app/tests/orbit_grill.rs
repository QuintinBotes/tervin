//! Spec 018 US1: what a finished Grill's last message becomes, and what an answer to it writes.
//!
//! A real temporary Git repository, real SQLite stores and an agent process on the other end of a
//! real pipe: an ACP peer whose one message is the reply under test, and a `codex app-server` peer
//! that asks to run a command. The launch is the application's own, and so is every read after it.
//! Not driven here: the window, and the event loop that calls `grill::finished` when a turn ends.
//! Each test returns early without Git or Python.

mod throwaway_home;

use agent_runtime::acp::AcpRuntime;
use agent_runtime::codex::CodexRuntime;
use agent_runtime::profile::AgentProfile;
use agent_runtime::runtime::{AgentRuntime, LaunchChoice, LaunchOptions};
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;
use tervin_app::commands::CommandError;
use tervin_app::grill;
use tervin_app::work::{
    self, attempt_launch, create_task, preview_launch, LaunchDraft, LaunchPurpose, PreparedLaunch,
    QuestionAnswer, TaskDraft,
};
use tervin_core::{EventPayload, SpecId, TaskId, ThreadId, ThreadState};
use tervin_work::{DecisionSource, MoveActor, SpecStatus, TaskStatus};

/// Long enough for the one turn a real Claude takes; the peers answer at once.
const TIMEOUT: Duration = Duration::from_secs(300);
const REPLY: &str = include_str!("fixtures/orbit/inquisitor-reply.json");
const REFUSED: &str = "Resolve open questions in this spec first.";
const MATERIAL: &str = "Which cache should the reader use?";
const DEFAULTED: &str = "Should the cache log its hits?";

/// An ACP agent that answers one prompt with the words in `PEER_REPLY`, or gives up part way.
const ACP_PEER: &str = r#"
import json, os, sys
def send(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()
for line in sys.stdin:
    msg = json.loads(line)
    method, mid = msg.get("method"), msg.get("id")
    if method == "initialize":
        send({"jsonrpc": "2.0", "id": mid, "result": {"protocolVersion": 1, "agentCapabilities": {}, "authMethods": []}})
    elif method == "session/new":
        send({"jsonrpc": "2.0", "id": mid, "result": {"sessionId": "s1"}})
    elif method == "session/prompt":
        with open(os.environ["PEER_REPLY"]) as f:
            text = f.read()
        send({"jsonrpc": "2.0", "method": "session/update", "params": {"sessionId": "s1", "update": {
            "sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": text}}}})
        stop = os.environ.get("PEER_STOP", "end_turn")
        send({"jsonrpc": "2.0", "id": mid, "result": {"stopReason": stop}})
    elif mid is not None:
        send({"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": "no such method"}})
"#;

/// A `codex app-server` that asks to run `ls` outside its sandbox and logs all it is sent.
const CODEX_PEER: &str = r#"
import json, os, sys
def log(text):
    with open(os.environ["PEER_LOG"], "a") as f:
        f.write(text + "\n")
def send(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()
def note(method, params):
    send({"jsonrpc": "2.0", "method": method, "params": params})
def read():
    line = sys.stdin.readline()
    if not line:
        return None
    msg = json.loads(line)
    log(json.dumps(msg))
    return msg
if sys.argv[1] == "exec":
    log("EXEC")
    sys.exit(0)
while True:
    msg = read()
    if msg is None:
        break
    method, mid = msg.get("method"), msg.get("id")
    if method == "initialize":
        send({"jsonrpc": "2.0", "id": mid, "result": {"userAgent": "peer"}})
    elif method == "thread/start":
        send({"jsonrpc": "2.0", "id": mid, "result": {"thread": {"id": "thr_1"}}})
    elif method == "turn/start":
        turn = {"id": "turn_1", "status": "inProgress", "items": []}
        send({"jsonrpc": "2.0", "id": mid, "result": {"turn": turn}})
        note("turn/started", {"threadId": "thr_1", "turn": turn})
        send({"jsonrpc": "2.0", "id": 600, "method": "item/commandExecution/requestApproval",
              "params": {"threadId": "thr_1", "turnId": "turn_1", "itemId": "c1", "startedAtMs": 0,
                         "command": "ls", "kind": "command"}})
        while True:
            answer = read()
            if answer is None or answer.get("id") == 600:
                break
        note("turn/completed", {"threadId": "thr_1", "turn": {"id": "turn_1", "status": "completed", "items": []}})
    elif mid is not None and method is not None:
        send({"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": "no such method"}})
"#;

struct Fixture {
    dir: tempfile::TempDir,
    board: tervin_work::Store,
    store: block_engine::Store,
    runtime: tokio::runtime::Runtime,
    spec: SpecId,
    task: TaskId,
}

fn options() -> LaunchOptions {
    LaunchOptions {
        observed_termination: tervin_core::CapabilityLevel::Supported,
        models: vec![
            LaunchChoice::new("m", "M"),
            LaunchChoice::new("haiku", "Haiku"),
        ],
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
    assert!(out.status.success(), "git {args:?}");
    String::from_utf8(out.stdout).unwrap()
}

/// Every file under `dir` but Git's own, with its bytes.
fn files(dir: &Path) -> BTreeMap<PathBuf, Vec<u8>> {
    let mut out = BTreeMap::new();
    for entry in std::fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.file_name().is_some_and(|name| name == ".git") {
            continue;
        }
        if path.is_dir() {
            out.extend(files(&path));
        } else {
            out.insert(path.clone(), std::fs::read(&path).unwrap());
        }
    }
    out
}

/// The recorded reply, less the line that says where it came from.
fn reply() -> serde_json::Value {
    serde_json::from_str(REPLY.split_once('\n').unwrap().1).unwrap()
}

impl Fixture {
    /// A Task under an approved Spec on disk; `None` where a program this needs is absent.
    fn new() -> Option<Self> {
        if !git_service::GitService::new().is_available()
            || tervin_core::binaries::which("python3").is_none()
        {
            return None;
        }
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap().join("project");
        std::fs::create_dir_all(root.join(".tervin/specs")).unwrap();
        std::fs::create_dir_all(root.join("specs/001-x")).unwrap();
        std::fs::write(root.join("specs/001-x/spec.md"), "# Feature\n").unwrap();
        std::fs::write(
            root.join(".tervin/specs/cache.md"),
            "---\nid: cache\ntitle: Cache\nrepos:\n  - project\n---\n\n## Requirements\n\n\
             The reader caches.\n\n## Acceptance criteria\n\n- [ ] It caches\n",
        )
        .unwrap();
        git(&root, &["init", "-q", "-b", "main"]);
        for (key, value) in [
            ("user.name", "Fixture"),
            ("user.email", "fixture@localhost"),
            ("commit.gpgsign", "false"),
        ] {
            git(&root, &["config", key, value]);
        }
        git(&root, &["add", "-A"]);
        git(&root, &["commit", "-q", "-m", "first"]);
        let board = tervin_work::Store::open_in_memory().unwrap();
        let spec = work::list_specs(&board, &root).unwrap()[0].id.clone();
        let task = create_task(
            &board,
            root.to_str().unwrap(),
            &TaskDraft {
                spec_id: Some(spec.to_string()),
                title: "Cache the reader".into(),
                body: String::new(),
                role_id: None,
                execution_mode: None,
                isolation: None,
            },
        )
        .unwrap()
        .task
        .id;
        let f = Self {
            dir,
            board,
            store: block_engine::Store::open_in_memory().unwrap(),
            runtime: tokio::runtime::Runtime::new().unwrap(),
            spec,
            task,
        };
        f.approve();
        Some(f)
    }

    fn root(&self) -> PathBuf {
        self.dir.path().canonicalize().unwrap().join("project")
    }

    fn approve(&self) -> bool {
        let shown = self.spec().summary.hash.unwrap();
        work::approve_spec(&self.board, &self.root(), &self.spec, shown)
            .unwrap()
            .approved
    }

    fn spec(&self) -> work::SpecDetail {
        work::read_spec(&self.board, &self.root(), &self.spec).unwrap()
    }

    fn card(&self) -> work::TaskCard {
        work::list_tasks(
            &self.board,
            self.root().to_str().unwrap(),
            &work::TaskQuery::default(),
        )
        .unwrap()
        .into_iter()
        .find(|card| card.task.id == self.task)
        .unwrap()
    }

    fn preview(&self, runtime: &str, mode: Option<&str>, purpose: LaunchPurpose) -> PreparedLaunch {
        self.preview_of(&self.task, runtime, mode, purpose)
    }

    fn preview_of(
        &self,
        task: &TaskId,
        runtime: &str,
        mode: Option<&str>,
        purpose: LaunchPurpose,
    ) -> PreparedLaunch {
        let profile: AgentProfile = serde_json::from_value(serde_json::json!({
            "id": "p", "name": "P", "runtime_id": runtime, "binary": "/bin/sh", "model": "m",
            "permission_mode": mode,
        }))
        .unwrap();
        preview_launch(
            &self.board,
            &git_service::GitService::new(),
            &self.root(),
            &self.dir.path().canonicalize().unwrap().join("trees"),
            &[profile],
            &HashMap::from([(runtime.to_string(), options())]),
            &LaunchDraft {
                task_id: task.to_string(),
                profile_id: Some("p".into()),
                model: Some("m".into()),
                purpose,
                ..Default::default()
            },
            &Default::default(),
        )
        .unwrap()
    }

    /// Launch `prepared` on `runtime` with `env`, keep every event to the turn's end as the
    /// application does, and hand back the Thread.
    fn run(
        &self,
        prepared: &PreparedLaunch,
        runtime: &dyn AgentRuntime,
        binary: Option<&Path>,
        env: &[(&str, String)],
    ) -> ThreadId {
        let mut thread = None;
        let mut launched = attempt_launch(
            &self.board,
            &self.store,
            &git_service::GitService::new(),
            prepared,
            &options(),
            &Default::default(),
            |mut config| {
                thread = Some(config.thread_id.clone());
                config.binary = binary.map(|path| path.display().to_string());
                config.env.extend(
                    env.iter()
                        .map(|(name, value)| (name.to_string(), value.clone())),
                );
                self.runtime
                    .block_on(async { tokio::time::timeout(TIMEOUT, runtime.launch(config)).await })
                    .expect("the launch timed out")
                    .map_err(work::launch_error)
            },
        )
        .unwrap()
        .launched;
        self.runtime.block_on(async {
            tokio::time::timeout(TIMEOUT, async {
                while let Some(event) = launched.events.recv().await {
                    let state = event.payload.announces_state();
                    self.store.append_event(&event, None).unwrap();
                    if matches!(
                        state,
                        Some(
                            ThreadState::Completed | ThreadState::Failed | ThreadState::Interrupted
                        )
                    ) {
                        break;
                    }
                }
            })
            .await
            .expect("the turn never ended");
            let _ = launched.session.shutdown_and_wait().await;
        });
        thread.unwrap()
    }

    /// Grill the Task on the ACP peer, which answers `text`, and read what it left as the end of
    /// its turn does.
    fn grilled(&self, text: &str) -> ThreadId {
        let prepared = self.preview("peer", None, LaunchPurpose::Grill);
        assert_eq!(prepared.view.launch_unmet, None);
        let thread = self.answers(&prepared, text, "end_turn");
        grill::finished(&self.board, &self.store, &self.task, &thread).unwrap();
        thread
    }

    fn answers(&self, prepared: &PreparedLaunch, text: &str, stop: &str) -> ThreadId {
        let script = self.dir.path().join("peer.py");
        std::fs::write(&script, ACP_PEER).unwrap();
        let said = self.dir.path().join("reply");
        std::fs::write(&said, text).unwrap();
        let peer = AcpRuntime::custom(
            "peer",
            "Peer",
            "python3",
            vec![script.display().to_string()],
        );
        let env = [
            ("PEER_REPLY", said.display().to_string()),
            ("PEER_STOP", stop.to_string()),
        ];
        self.run(prepared, &peer, None, &env)
    }

    fn view(&self) -> grill::GrillView {
        let root = self.root();
        grill::of_spec(&self.board, &self.store, root.to_str().unwrap(), &self.spec)
            .unwrap()
            .remove(0)
    }

    fn resolve(
        &self,
        question: &work::SpecQuestionView,
        answer: &str,
        option: Option<&str>,
    ) -> Result<work::QuestionResolved, CommandError> {
        work::resolve_question(
            &self.board,
            &self.root(),
            &QuestionAnswer {
                labels: Vec::new(),
                source: question.source,
                question_ref: question.id.clone(),
                expected_project: None,
                shown_sha256: String::new(),
                chosen_option: option.map(str::to_string),
                answer: answer.into(),
            },
            &Default::default(),
        )
    }
}

#[test]
fn one_material_question_becomes_an_open_question_row_tagged_orbit() {
    let Some(f) = Fixture::new() else { return };
    let thread = f.grilled(&reply().to_string());
    let detail = f.spec();
    assert_eq!(detail.questions.len(), 1, "{:?}", detail.questions);
    let row = &detail.questions[0];
    assert_eq!(
        (row.text.as_str(), row.source),
        (MATERIAL, DecisionSource::Orbit)
    );
    assert!(work::is_open(row));
    let asked = row.asked.as_ref().unwrap();
    assert_eq!(asked.task_key.as_deref(), Some(f.card().task.key.as_str()));
    let question = asked.question.as_ref().unwrap();
    assert_eq!(question.recommendation, "disk");
    assert_eq!(question.options.len(), 2);

    // The same finished Thread read again, by the end of its turn or by the Spec being opened.
    assert_eq!(
        grill::finished(&f.board, &f.store, &f.task, &thread).unwrap(),
        0
    );
    assert_eq!(f.view().filed, 0);
    assert_eq!(f.spec().questions.len(), 1);
    // An agent's words take no approval off, and stop the next one.
    assert_eq!(f.spec().summary.status, SpecStatus::Approved);
    assert!(!f.approve());
}

#[test]
fn a_non_material_question_with_a_safe_default_is_drawn_as_assumed_with_its_reason() {
    let Some(f) = Fixture::new() else { return };
    f.grilled(&reply().to_string());
    let view = f.view();
    assert_eq!(view.problem, None);
    assert_eq!(view.assumed.len(), 1);
    let item = &view.assumed[0];
    assert_eq!(item.question, DEFAULTED);
    assert_eq!(item.option, "no (stay quiet)");
    assert_eq!(
        item.reason,
        "logging can be added later without a migration"
    );
    assert!(f.spec().questions.iter().all(|q| q.text != DEFAULTED));

    // Overturned, it is an open question and is not assumed any more. A second window is told so.
    let project = f.root().display().to_string();
    let overturn = |id: &str| grill::overturn(&f.board, &f.store, &project, &f.task, id);
    overturn(&item.id).unwrap();
    assert_eq!(overturn(&item.id).unwrap_err().code, "already_a_question");
    assert!(f.view().assumed.is_empty());
    assert_eq!(
        f.spec()
            .questions
            .iter()
            .filter(|q| q.text == DEFAULTED)
            .count(),
        1
    );
    assert_eq!(f.spec().summary.open_questions, 2);
    // What the window names is looked up, never written.
    assert_eq!(
        overturn("grill:forged").unwrap_err().code,
        "no_such_assumption"
    );
}

#[test]
fn a_question_that_is_not_material_and_has_no_whole_default_is_a_persons() {
    let Some(f) = Fixture::new() else { return };
    let mut said = reply();
    said["questions"][1]["safe_default"] =
        serde_json::json!({"exists": true, "option": "no", "reason": "  "});
    f.grilled(&said.to_string());
    assert!(f.view().assumed.is_empty());
    assert_eq!(f.spec().summary.open_questions, 2);

    // A default that is none of its options says nothing a person could overturn.
    let Some(f) = Fixture::new() else { return };
    let mut said = reply();
    said["questions"][1]["safe_default"]["option"] = serde_json::json!("B");
    f.grilled(&said.to_string());
    assert!(f.view().assumed.is_empty());
    assert_eq!(f.spec().summary.open_questions, 2);
}

/// One event on `thread`, as a runtime other than the peer's would have written it.
fn event(runtime: &str, thread: &ThreadId, payload: EventPayload) -> tervin_core::TervinEvent {
    let agent = tervin_core::AgentIdentity::new(runtime, runtime, tervin_core::Tier::Structured);
    tervin_core::TervinEvent::new(agent, "Turn", payload).with_thread(thread.clone())
}

fn said(text: &str, is_reasoning: bool) -> EventPayload {
    EventPayload::AgentMessage {
        text: text.into(),
        is_reasoning,
        parent_tool_use_id: None,
    }
}

#[test]
fn a_finished_grill_tervin_never_read_is_read_at_the_next_start() {
    let Some(f) = Fixture::new() else { return };
    let prepared = f.preview("peer", None, LaunchPurpose::Grill);
    f.answers(&prepared, &reply().to_string(), "end_turn");
    // Tervin quit here: the answer is stored and nobody read it.
    assert_eq!(f.spec().summary.open_questions, 0);
    grill::recover(&f.board, &f.store);
    assert_eq!(f.spec().summary.open_questions, 1);
    grill::recover(&f.board, &f.store);
    assert_eq!(f.spec().questions.len(), 1);
}

#[test]
fn an_answer_muse_streams_in_parts_is_read_whole() {
    let Some(f) = Fixture::new() else { return };
    let prepared = f.preview("peer", None, LaunchPurpose::Grill);
    let thread = f.answers(&prepared, "Nothing yet.", "cancelled");
    let whole = reply().to_string();
    let (first, second) = whole.split_at(whole.len() / 2);
    let idle = || EventPayload::ThreadState {
        state: ThreadState::Idle,
    };
    for payload in [
        said("Thinking aloud before it.", false),
        said("hm", true),
        said(first, false),
        said(second, false),
        idle(),
    ] {
        f.store
            .append_event(&event("muse", &thread, payload), None)
            .unwrap();
    }
    assert_eq!(
        grill::finished(&f.board, &f.store, &f.task, &thread).unwrap(),
        1
    );
}

#[test]
fn a_bare_ending_after_a_stopped_turn_does_not_make_its_words_an_answer() {
    let Some(f) = Fixture::new() else { return };
    let prepared = f.preview("peer", None, LaunchPurpose::Grill);
    let thread = f.answers(&prepared, &reply().to_string(), "cancelled");
    let done = EventPayload::ThreadCompleted {
        result: None,
        duration_ms: None,
        cost: None,
    };
    f.store
        .append_event(&event("peer", &thread, done), None)
        .unwrap();
    assert_eq!(
        grill::finished(&f.board, &f.store, &f.task, &thread).unwrap(),
        0
    );
    assert!(f.view().raw.is_empty());
}

#[test]
fn a_question_whose_spec_file_is_gone_is_still_listed_and_answered() {
    let Some(f) = Fixture::new() else { return };
    f.grilled(&reply().to_string());
    std::fs::remove_dir_all(f.root().join(".tervin")).unwrap();
    let listed = work::list_specs(&f.board, &f.root()).unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!((&listed[0].id, listed[0].open_questions), (&f.spec, 1));
    assert!(listed[0].problem.is_some());
    let question = f.spec().questions.remove(0);
    f.resolve(&question, "disk", None).unwrap();
    // Nothing is left that only this row can show.
    assert!(work::list_specs(&f.board, &f.root()).unwrap().is_empty());
}

#[test]
fn a_material_open_question_makes_the_card_clarifying_and_refuses_start_agent_run() {
    let Some(f) = Fixture::new() else { return };
    let other = create_task(
        &f.board,
        f.root().to_str().unwrap(),
        &TaskDraft {
            spec_id: Some(f.spec.to_string()),
            title: "Beside it".into(),
            body: String::new(),
            role_id: None,
            execution_mode: None,
            isolation: None,
        },
    )
    .unwrap()
    .task
    .id;
    let before = f.preview_of(&other, "peer", None, LaunchPurpose::Work);
    assert_eq!(before.view.launch_unmet, None);

    f.grilled(&reply().to_string());
    let card = f.card();
    assert_eq!((card.open_questions, card.grill_open), (1, true));
    assert_eq!(card.task.status, TaskStatus::InProgress);
    let unmet = |task: &TaskId| {
        f.preview_of(task, "peer", None, LaunchPurpose::Work)
            .view
            .launch_unmet
    };
    // The grilled Task and the one beside it: the Spec is what the question is about.
    assert_eq!(unmet(&f.task).as_deref(), Some(REFUSED));
    assert_eq!(unmet(&other).as_deref(), Some(REFUSED));
    // A preview that stood open while the Grill answered launches nothing either.
    let refused = attempt_launch(
        &f.board,
        &f.store,
        &git_service::GitService::new(),
        &before,
        &options(),
        &Default::default(),
        |_| -> Result<(), CommandError> { panic!("an agent was started") },
    )
    .err()
    .expect("refused");
    assert_eq!(
        (refused.code.as_str(), refused.message.as_str()),
        ("launch_unmet", REFUSED)
    );
    // With the Spec's file gone the board still says it.
    let file = f.root().join(".tervin/specs/cache.md");
    let text = std::fs::read(&file).unwrap();
    std::fs::remove_file(&file).unwrap();
    assert_eq!(f.card().open_questions, 1);
    std::fs::write(&file, text).unwrap();

    // Answered, and approved again as every answer asks: the next launch carries it.
    let row = f.spec().questions.remove(0);
    f.resolve(&row, "On disk", Some("disk")).unwrap();
    assert_eq!((f.card().open_questions, f.card().grill_open), (0, false));
    assert!(f.approve());
    assert_eq!(unmet(&other), None);
    let prompt = f
        .preview_of(&f.task, "peer", None, LaunchPurpose::Work)
        .view
        .prompt;
    let said = format!("\nDecisions:\n- \"{MATERIAL}\" -> \"On disk\"");
    assert!(prompt.contains(&said), "{prompt}");
}

#[test]
fn prose_makes_no_question_and_one_raw_row() {
    let Some(f) = Fixture::new() else { return };
    f.grilled("I looked at the reader and it seems fine to me.");
    let view = f.view();
    assert!(view.assumed.is_empty());
    assert_eq!(view.raw.len(), 1);
    assert_eq!(
        view.raw[0].text,
        "I looked at the reader and it seems fine to me."
    );
    assert!(view.raw[0].note.is_some());
    assert!(f.spec().questions.is_empty());
    assert_eq!(f.card().open_questions, 0);
}

#[test]
fn json_without_questions_is_one_raw_row_and_a_fence_round_the_json_is_not_prose() {
    let Some(f) = Fixture::new() else { return };
    f.grilled("{\"facts\": []}");
    assert_eq!(f.view().raw.len(), 1);
    assert!(f.spec().questions.is_empty());

    let Some(f) = Fixture::new() else { return };
    f.grilled(&format!("```json\n{}\n```", reply()));
    assert_eq!(f.spec().summary.open_questions, 1);
}

#[test]
fn every_key_other_than_questions_is_kept_raw() {
    let Some(f) = Fixture::new() else { return };
    f.grilled(&reply().to_string());
    let raw = f.view().raw;
    let keys: Vec<_> = raw.iter().map(|row| row.key.as_str()).collect();
    assert_eq!(keys, ["facts", "mode", "trigger"]);
    assert!(raw[0].text.contains("The reader has no cache"));
    assert_eq!(raw[1].text, "blocker");
}

#[test]
fn a_message_past_its_bound_files_nothing_and_questions_past_theirs_are_kept_raw() {
    let Some(f) = Fixture::new() else { return };
    let mut said = reply();
    said["facts"] = serde_json::json!("x".repeat(70 * 1024));
    f.grilled(&said.to_string());
    let view = f.view();
    assert_eq!(view.raw.len(), 1);
    assert!(view.raw[0].text.len() <= 64 * 1024);
    assert!(view.raw[0].note.as_deref().unwrap().contains("64 KiB"));
    assert!(f.spec().questions.is_empty());

    let Some(f) = Fixture::new() else { return };
    let mut said = reply();
    let one = said["questions"][0].clone();
    let mut many: Vec<_> = (0..12)
        .map(|n| {
            let mut question = one.clone();
            question["question"] = serde_json::json!(format!("Question {n}?"));
            question
        })
        .collect();
    many.push(many[0].clone());
    said["questions"] = serde_json::json!(many);
    f.grilled(&said.to_string());
    assert_eq!(f.spec().summary.open_questions, 10);
    let left = f.view().raw.remove(0);
    assert_eq!(left.key, "questions");
    assert!(left.text.contains("Question 11?") && left.text.contains("Question 0?"));

    let Some(f) = Fixture::new() else { return };
    let mut said = reply();
    for n in 0..500 {
        said[format!("key_{n:03}")] = serde_json::json!(n);
    }
    f.grilled(&said.to_string());
    let rows = f.view().raw;
    assert_eq!(rows.len(), 21);
    assert!(rows[20].text.contains("key_499"));
}

#[test]
fn a_grill_leaves_specs_and_the_worktree_byte_identical() {
    let Some(f) = Fixture::new() else { return };
    // A project whose approved notes a work launch writes into its checkout.
    let key = f.root().display().to_string();
    f.board
        .add_note(&key, "Person", "Prefer the disk cache", tervin_core::now())
        .unwrap();
    let before = files(&f.root());
    let prepared = f.preview("peer", None, LaunchPurpose::Grill);
    assert!(
        prepared.view.writes.is_empty(),
        "{:?}",
        prepared.view.writes
    );
    let thread = f.answers(&prepared, &reply().to_string(), "end_turn");
    let tree = PathBuf::from(&prepared.view.worktree);
    grill::finished(&f.board, &f.store, &f.task, &thread).unwrap();
    f.view();
    assert_eq!(files(&f.root()), before);
    assert_eq!(git(&tree, &["status", "--porcelain", "--ignored"]), "");
    // Nor does the project's own check run there when the Grill ends.
    assert!(grill::is_grill(&f.store, &f.task, &thread).unwrap());
}

#[test]
fn a_proof_change_resolved_writes_one_unmet_criterion_and_met_at_stays_none() {
    let Some(f) = Fixture::new() else { return };
    let mut said = reply();
    said["questions"][0]["changes"] = serde_json::json!(["implementation", "proof"]);
    f.grilled(&said.to_string());
    // Asked and not answered, it proves nothing.
    assert!(f.board.criteria(&f.task).unwrap().is_empty());
    let row = f.spec().questions.remove(0);
    f.resolve(&row, "A restart\n keeps the entries", None)
        .unwrap();
    let criteria = f.board.criteria(&f.task).unwrap();
    assert_eq!(criteria.len(), 1);
    assert_eq!(criteria[0].text, "A restart keeps the entries");
    assert_eq!(criteria[0].met_at, None);
    // Answered twice is refused, and writes no second one.
    assert_eq!(
        f.resolve(&row, "Again", None).unwrap_err().code,
        "already_decided"
    );
    assert_eq!(f.board.criteria(&f.task).unwrap().len(), 1);
}

#[test]
fn resolving_writes_one_decision_with_actor_person_and_no_ledger_row() {
    let Some(f) = Fixture::new() else { return };
    let thread = f.grilled(&reply().to_string());
    let runs = f.store.all_runs().unwrap().len();
    let row = f.spec().questions.remove(0);
    assert_eq!(
        f.resolve(&row, "Tape", Some("tape")).unwrap_err().code,
        "no_such_option"
    );
    assert_eq!(
        f.resolve(&row, " ", None).unwrap_err().code,
        "empty_resolution"
    );
    assert!(f.board.decisions_for_task(&f.task).unwrap().is_empty());

    let shown = f
        .resolve(&row, "On disk", Some("disk"))
        .unwrap()
        .spec
        .unwrap();
    let decisions = f.board.decisions_for_task(&f.task).unwrap();
    assert_eq!(decisions.len(), 1);
    let decision = &decisions[0];
    assert_eq!(decision.actor, MoveActor::Person);
    assert_eq!(decision.source, DecisionSource::Orbit);
    assert_eq!(decision.chosen_option.as_deref(), Some("disk"));
    assert_eq!(decision.spec_id.as_ref(), Some(&f.spec));
    assert_eq!(f.store.all_runs().unwrap().len(), runs);
    // An answer takes the approval off, as every answer to a Spec's question does.
    assert_eq!(shown.summary.status, SpecStatus::Clarifying);
    assert_eq!(shown.decided.len(), 1);
    assert_eq!(
        shown.decided[0].task_key.as_deref(),
        Some(f.card().task.key.as_str())
    );
    // The message is still there, and an answered question is not asked again by it.
    assert_eq!(
        grill::finished(&f.board, &f.store, &f.task, &thread).unwrap(),
        0
    );
    assert_eq!(f.spec().summary.open_questions, 0);
}

#[test]
fn a_turn_that_did_not_finish_is_not_an_answer() {
    let Some(f) = Fixture::new() else { return };
    // The peer says all of it, and then that the turn was cancelled.
    let prepared = f.preview("peer", None, LaunchPurpose::Grill);
    let thread = f.answers(&prepared, &reply().to_string(), "cancelled");
    assert_eq!(
        grill::finished(&f.board, &f.store, &f.task, &thread).unwrap(),
        0
    );
    let view = f.view();
    assert!(view.problem.is_some() && view.raw.is_empty() && view.assumed.is_empty());
    assert!(f.spec().questions.is_empty());
}

#[test]
fn a_later_turn_that_was_stopped_adds_nothing_to_the_answer_before_it() {
    let Some(f) = Fixture::new() else { return };
    let thread = f.grilled(&reply().to_string());
    let event = |summary: &str, payload| {
        let agent =
            tervin_core::AgentIdentity::new("codex", "Codex", tervin_core::Tier::Structured);
        tervin_core::TervinEvent::new(agent, summary, payload).with_thread(thread.clone())
    };
    let mut more = reply();
    more["questions"][0]["question"] = serde_json::json!("Half an answer?");
    let say = |text: String| EventPayload::AgentMessage {
        text,
        is_reasoning: false,
        parent_tool_use_id: None,
    };
    let done = || EventPayload::ThreadCompleted {
        result: None,
        duration_ms: None,
        cost: None,
    };
    // Codex ends an interrupted turn with the payload a finished one has.
    for (summary, payload) in [
        (
            "You",
            EventPayload::UserPrompted {
                text: "Go on".into(),
                attached: None,
            },
        ),
        ("Said", say(more.to_string())),
        (agent_runtime::codex::normalize::INTERRUPTED, done()),
    ] {
        f.store
            .append_event(&event(summary, payload), None)
            .unwrap();
    }
    assert_eq!(
        grill::finished(&f.board, &f.store, &f.task, &thread).unwrap(),
        0
    );
    assert_eq!(f.view().assumed.len(), 1);
    assert_eq!(f.spec().questions.len(), 1);
    // The same words in a turn that finished are read.
    f.store
        .append_event(&event("Said", say(more.to_string())), None)
        .unwrap();
    f.store
        .append_event(&event("Turn finished", done()), None)
        .unwrap();
    assert_eq!(
        grill::finished(&f.board, &f.store, &f.task, &thread).unwrap(),
        1
    );
}

#[test]
fn a_work_threads_answer_is_never_read_as_a_grills() {
    let Some(f) = Fixture::new() else { return };
    let prepared = f.preview("peer", None, LaunchPurpose::Work);
    let thread = f.answers(&prepared, &reply().to_string(), "end_turn");
    assert_eq!(
        grill::finished(&f.board, &f.store, &f.task, &thread).unwrap(),
        0
    );
    assert!(f.spec().questions.is_empty());
    let key = f.root().display().to_string();
    assert!(grill::of_spec(&f.board, &f.store, &key, &f.spec)
        .unwrap()
        .is_empty());
}

/// 018 T011: with no pick of a person's, a Grill starts where the routing rules send the Task, and
/// its sentence is that host's.
#[test]
fn a_grill_starts_on_the_host_the_routing_rules_pick() {
    let Some(f) = Fixture::new() else { return };
    let title = f.card().task.title;
    let profiles: Vec<AgentProfile> = serde_json::from_value(serde_json::json!([
        {"id": "first", "name": "First", "runtime_id": "claude-code", "binary": "/bin/sh", "model": "m"},
        {"id": "routed", "name": "Routed", "runtime_id": "codex", "binary": "/bin/sh", "model": "m"},
    ]))
    .unwrap();
    let grill = |rules| {
        preview_launch(
            &f.board,
            &git_service::GitService::new(),
            &f.root(),
            &f.dir.path().canonicalize().unwrap().join("trees"),
            &profiles,
            &HashMap::from(["claude-code", "codex"].map(|id| (id.to_string(), options()))),
            &LaunchDraft {
                task_id: f.task.to_string(),
                purpose: LaunchPurpose::Grill,
                ..Default::default()
            },
            &work::LaunchIsolation {
                routing: work::LaunchRouting {
                    rules,
                    default_profile: None,
                    consented: None,
                },
                ..Default::default()
            },
        )
        .unwrap()
        .view
    };
    let rule = agent_runtime::routing::RoutingRule {
        id: "asks".into(),
        categories: Vec::new(),
        keywords: vec![title.split_whitespace().next().unwrap().to_lowercase()],
        agent: "codex".into(),
        enabled: true,
        source: Default::default(),
    };
    let routed = grill(vec![rule]);
    assert_eq!(routed.profile_id.as_deref(), Some("routed"));
    assert_eq!(routed.route.unwrap().rule, "rule:asks");
    assert!(routed.purpose_note.unwrap().contains("Codex"));
    // No rule, no pick: the first profile, as any launch.
    assert_eq!(grill(Vec::new()).profile_id.as_deref(), Some("first"));
}

#[test]
fn a_grill_on_codex_runs_in_its_read_only_sandbox_and_each_command_it_asks_for_is_refused() {
    let home = throwaway_home::ThrowawayHome::new();
    std::env::set_var("HOME", home.path());
    let Some(f) = Fixture::new() else { return };
    let state = tervin_app::state::AppState::new().unwrap();
    let python = tervin_core::binaries::which("python3").unwrap();
    let (script, codex) = (f.dir.path().join("codex.py"), f.dir.path().join("codex"));
    std::fs::write(&script, CODEX_PEER).unwrap();
    std::fs::write(
        &codex,
        format!(
            "#!/bin/sh\nexec '{}' '{}' \"$@\"\n",
            python,
            script.display()
        ),
    )
    .unwrap();
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(&codex, std::fs::Permissions::from_mode(0o755)).unwrap();

    // `exec` asks nothing, so nothing would hold it there.
    let exec = f.preview("codex", Some("exec"), LaunchPurpose::Grill);
    assert!(exec.view.launch_unmet.unwrap().contains("codex exec"));

    let runtime = CodexRuntime::new().with_arbiter(state.arbiter().unwrap());
    let log = f.dir.path().join("log");
    // The profile asks for the wider sandbox; the Grill does not get it.
    let prepared = f.preview("codex", Some("workspace-write"), LaunchPurpose::Grill);
    assert_eq!(prepared.view.launch_unmet, None);
    let note = prepared.view.purpose_note.clone().unwrap();
    assert!(
        note.contains("read-only sandbox") && !note.contains("observed"),
        "{note}"
    );
    state
        .hold_to(
            &prepared.thread_id,
            Default::default(),
            f.task.clone(),
            work::role_hold(&prepared),
        )
        .unwrap();
    f.run(
        &prepared,
        &runtime,
        Some(&codex),
        &[("PEER_LOG", log.display().to_string())],
    );
    let got: Vec<serde_json::Value> = std::fs::read_to_string(&log)
        .unwrap()
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    let start = got.iter().find(|m| m["method"] == "thread/start").unwrap();
    assert_eq!(start["params"]["sandbox"], "read-only");
    let answer = got.iter().find(|m| m["id"] == 600).unwrap();
    assert_eq!(answer["result"]["decision"], "decline", "{answer}");
}

/// #824: a real Claude's Grill is read into questions for a person or assumptions, and leaves the
/// project as it was. One turn, on its own: `TERVIN_LIVE_CLAUDE=1 cargo test -p tervin-app --test
/// orbit_grill -- --nocapture a_real_claude_s_grill_is_read_into_questions`.
#[test]
fn a_real_claude_s_grill_is_read_into_questions() {
    if std::env::var("TERVIN_LIVE_CLAUDE").is_err() {
        return;
    }
    let real_home = std::env::var("HOME").unwrap();
    let Some(claude) = tervin_core::binaries::which("claude") else {
        return;
    };
    let home = throwaway_home::ThrowawayHome::new();
    std::env::set_var("HOME", home.path());
    let Some(f) = Fixture::new() else { return };
    let state = tervin_app::state::AppState::new().unwrap();
    let mut prepared = f.preview("claude-code", None, LaunchPurpose::Grill);
    assert_eq!(prepared.view.launch_unmet, None);
    prepared.view.model = Some("haiku".into());
    state
        .hold_to(
            &prepared.thread_id,
            Default::default(),
            f.task.clone(),
            work::role_hold(&prepared),
        )
        .unwrap();
    let runtime = agent_runtime::claude::ClaudeCodeRuntime::new()
        .with_arbiter(state.arbiter().unwrap())
        .with_executable(env!("CARGO_BIN_EXE_tervin").into());
    let mut env = vec![("HOME", real_home)];
    if let Ok(dir) = std::env::var("CLAUDE_CONFIG_DIR") {
        env.push(("CLAUDE_CONFIG_DIR", dir));
    }
    let before = files(&f.root());
    let thread = f.run(&prepared, &runtime, Some(Path::new(&claude)), &env);
    grill::finished(&f.board, &f.store, &f.task, &thread).unwrap();
    let (view, spec) = (f.view(), f.spec());
    for row in &spec.questions {
        eprintln!("RECORD question {:?}", row.text);
    }
    for item in &view.assumed {
        eprintln!("RECORD assumed {:?} -> {:?}", item.question, item.option);
    }
    eprintln!("RECORD raw={:?} problem={:?}", view.raw, view.problem);
    assert_eq!(files(&f.root()), before);
    assert_eq!(view.problem, None);
    assert!(
        !spec.questions.is_empty() || !view.assumed.is_empty(),
        "nothing was read back"
    );
}
