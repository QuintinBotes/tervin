//! Clarify (spec 032 US4) up to registration, which needs a window: a stand-in `claude` and a
//! stand-in `codex app-server` over real pipes, real Git and real SQLite stores. One
//! test asks a real Claude, and only where `TERVIN_LIVE_CLAUDE` is set. Not driven: the event loop that ends the process after its one turn.
//! Each test returns early without Git or Python.

use std::collections::BTreeMap;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use agent_runtime::runtime::{ArbiterDecision, ArbiterRequest};
use serde_json::json;
use tervin_app::clarify::{self, ClarifySheet, StartedClarify};
use tervin_app::commands::CommandError;
use tervin_app::state::AppState;
use tervin_app::work::{self, QuestionAnswer};
use tervin_app::{grill, speckit};
use tervin_core::{TaskId, ThreadId};
use tervin_work::DecisionSource;

const FEATURE: &str = "001-x";
const SPEC: &str = "# Feature Specification: X\n\n- **FR-001**: It caches \
                    [NEEDS CLARIFICATION: for how long?].\n";

/// Says its version, records its argv and what it was sent, then answers with `answer.txt`.
const CLAUDE: &str = r#"#!/usr/bin/python3
import json, os, sys
here = os.path.dirname(os.path.abspath(__file__))
if "--version" in sys.argv:
    print("2.1.356 (Claude Code)")
    sys.exit(0)
def send(obj):
    print(json.dumps(obj), flush=True)
def opened():
    # What Claude Code's own SessionStart hook would say, straight to Tervin's socket.
    import socket
    if "--settings" not in sys.argv: return
    hooks = json.load(open(sys.argv[sys.argv.index("--settings") + 1]))["hooks"]
    with socket.socket(socket.AF_UNIX) as tervin:
        tervin.connect(hooks["SessionStart"][0]["hooks"][0]["args"][1])
        tervin.sendall(b'{"hook_event_name": "SessionStart"}\n')
        tervin.recv(4096)
opened()
for line in sys.stdin:
    msg = json.loads(line)
    if msg.get("type") == "control_request":
        send({"type": "control_response", "response": {
            "subtype": "success", "request_id": msg["request_id"], "response": {}}})
    elif msg.get("type") == "user":
        with open(os.path.join(here, "seen.json"), "w") as out:
            json.dump({"argv": sys.argv[1:], "cwd": os.getcwd(), "message": msg}, out)
        text = open(os.path.join(here, "answer.txt")).read()
        send({"type": "assistant", "message": {"id": "m1", "role": "assistant",
              "content": [{"type": "text", "text": text}]}, "session_id": "s1"})
        send({"type": "result", "subtype": "success", "is_error": False,
              "result": text, "session_id": "s1", "num_turns": 1})
"#;

/// A `codex app-server` that asks to run a command and to change a file, and logs the answers.
const CODEX: &str = r#"#!/usr/bin/python3
import json, os, sys
here = os.path.dirname(os.path.abspath(__file__))
if "--version" in sys.argv:
    print("codex-cli 0.144.0")
    sys.exit(0)
def log(msg):
    with open(os.path.join(here, "codex.log"), "a") as f:
        f.write(json.dumps(msg) + "\n")
def send(obj):
    print(json.dumps(dict(obj, jsonrpc="2.0")), flush=True)
def read():
    line = sys.stdin.readline()
    if not line:
        sys.exit(0)
    msg = json.loads(line)
    log(msg)
    return msg
while True:
    msg = read()
    method, mid = msg.get("method"), msg.get("id")
    if method == "initialize":
        send({"id": mid, "result": {"userAgent": "peer"}})
    elif method == "thread/start":
        send({"id": mid, "result": {"thread": {"id": "thr_1"}}})
    elif method == "turn/start":
        send({"id": mid, "result": {"turn": {"id": "turn_1", "status": "inProgress", "items": []}}})
        for rid, kind in ((600, "commandExecution"), (601, "fileChange")):
            send({"id": rid, "method": "item/%s/requestApproval" % kind,
                  "params": {"threadId": "thr_1", "turnId": "turn_1", "itemId": "c%d" % rid,
                             "startedAtMs": 0, "command": "ls", "kind": "command"}})
            while read().get("id") != rid:
                pass
        send({"method": "turn/completed", "params": {"threadId": "thr_1",
              "turn": {"id": "turn_1", "status": "completed", "items": []}}})
    elif mid is not None and method is not None:
        send({"id": mid, "error": {"code": -32601, "message": "no such method"}})
"#;

/// `AppState::new` reads `HOME`, one value per process: tests take turns.
static HOME: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// A project whose one spec-kit feature has a Task on the board and one open marker.
struct Bench {
    _turn: tokio::sync::MutexGuard<'static, ()>,
    _home: tempfile::TempDir,
    at: PathBuf,
    project: PathBuf,
    state: Arc<AppState>,
    task: TaskId,
}

impl Bench {
    async fn new() -> Option<Self> {
        if !Path::new("/usr/bin/python3").is_file()
            || !git_service::GitService::new().is_available()
        {
            return None;
        }
        let turn = HOME.lock().await;
        // Claude Code's adapter binds its hook's socket below the home, which `$TMPDIR` is too
        // deep for.
        let home = tempfile::tempdir_in("/tmp").unwrap();
        std::env::set_var("HOME", home.path());
        let at = home.path().canonicalize().unwrap();
        for (name, script) in [("claude", CLAUDE), ("codex", CODEX)] {
            std::fs::write(at.join(name), script).unwrap();
            let runs = std::fs::Permissions::from_mode(0o755);
            std::fs::set_permissions(at.join(name), runs).unwrap();
        }
        let config = tervin_core::paths::config_dir();
        std::fs::create_dir_all(&config).unwrap();
        let profile = |id: &str, runtime: &str, binary: &str, more: &str| {
            format!(
                "[[profile]]\nid = \"{id}\"\nname = \"{id}\"\nruntime_id = \"{runtime}\"\n\
                 binary = \"{}\"\n{more}",
                at.join(binary).display()
            )
        };
        std::fs::write(
            config.join("agents.toml"),
            profile("claude", "claude-code", "claude", "")
                + &profile("codex", "codex", "codex", "")
                + &profile("exec", "codex", "codex", "permission_mode = \"exec\"\n")
                + &profile("gemini", "gemini", "gemini", ""),
        )
        .unwrap();
        let project = at.join("project");
        let feature = project.join("specs").join(FEATURE);
        std::fs::create_dir_all(&feature).unwrap();
        std::fs::write(feature.join("spec.md"), SPEC).unwrap();
        std::fs::write(feature.join("tasks.md"), "- [ ] T001 Cache it\n").unwrap();
        for args in [
            vec!["init", "-q", "-b", "main"],
            vec!["add", "."],
            vec![
                "-c",
                "user.name=t",
                "-c",
                "user.email=t@t",
                "-c",
                "commit.gpgsign=false",
                "commit",
                "-qm",
                "first",
            ],
        ] {
            let mut git = std::process::Command::new("git");
            assert!(git
                .args(args)
                .current_dir(&project)
                .status()
                .unwrap()
                .success());
        }
        let state = AppState::new().unwrap();
        *state.project_root.lock() = project.clone();
        let key = work::project_key(&project);
        speckit::import(&state.work, &project, &key, FEATURE).unwrap();
        let task = state.work.tasks(&Default::default()).unwrap()[0].id.clone();
        Some(Self {
            _turn: turn,
            _home: home,
            at,
            project,
            state,
            task,
        })
    }

    fn sheet(&self, profile: &str) -> Result<ClarifySheet, CommandError> {
        clarify::sheet(&self.state, FEATURE, Some(profile))
    }

    async fn start(&self, id: &str) -> Result<StartedClarify, CommandError> {
        tokio::time::timeout(Duration::from_secs(60), clarify::start(&self.state, id))
            .await
            .expect("the launch timed out")
    }

    /// Clarify the feature with an agent that answers `text`, keeping its events as the
    /// application does to the end of the turn.
    async fn clarified(&self, text: &str) -> ThreadId {
        std::fs::write(self.at.join("answer.txt"), text).unwrap();
        let sheet = self.sheet("claude").unwrap();
        self.run(&sheet.id).await
    }

    async fn run(&self, id: &str) -> ThreadId {
        let mut started = self.start(id).await.unwrap();
        loop {
            let event =
                tokio::time::timeout(Duration::from_secs(60), started.launched.events.recv())
                    .await
                    .expect("the turn never ended")
                    .expect("it ended without a word");
            self.state.store.append_event(&event, None).unwrap();
            if clarify::ended(&started.thread_id, &event.payload) {
                break;
            }
        }
        started.launched.session.shutdown_and_wait().await.unwrap();
        started.thread_id
    }

    fn asked(&self) -> clarify::Asked {
        let key = work::project_key(&self.project);
        clarify::asked(&self.state.work, &self.state.store, &key)
    }

    fn read(&self) -> work::SpecDetail {
        speckit::read(&self.state.work, &self.project, FEATURE, &self.asked()).unwrap()
    }

    fn questions(&self) -> Vec<work::SpecQuestionView> {
        let mut rows = self.read().questions;
        rows.retain(|row| row.source == DecisionSource::Clarify);
        rows
    }

    fn view(&self) -> Vec<grill::GrillView> {
        let key = work::project_key(&self.project);
        clarify::view(&self.state.store, &key, FEATURE).unwrap()
    }

    fn answer(
        &self,
        row: &work::SpecQuestionView,
        answer: &str,
        option: Option<&str>,
    ) -> Result<work::QuestionResolved, CommandError> {
        work::resolve_question(
            &self.state.work,
            &self.project,
            &QuestionAnswer {
                labels: Vec::new(),
                source: row.source,
                question_ref: row.id.clone(),
                expected_project: Some(work::project_key(&self.project)),
                shown_sha256: self.read().summary.hash.unwrap(),
                chosen_option: option.map(str::to_string),
                answer: answer.into(),
            },
            &self.asked(),
        )
    }

    fn save(&self) -> Result<usize, CommandError> {
        let shown = self.read().summary.hash.unwrap();
        let key = work::project_key(&self.project);
        speckit::save_answers(&self.state.work, &self.project, &key, FEATURE, &shown)
    }

    fn spec_md(&self) -> String {
        std::fs::read_to_string(self.project.join("specs").join(FEATURE).join("spec.md")).unwrap()
    }

    /// What the board would launch the feature's Task as now.
    fn launch_view(&self) -> work::LaunchPreview {
        let state = &self.state;
        let profiles = state.profiles.read().profiles.clone();
        let options = agent_runtime::runtime::LaunchOptions {
            observed_termination: tervin_core::CapabilityLevel::Supported,
            ..Default::default()
        };
        work::preview_launch(
            &state.work,
            &state.git,
            &self.project,
            &self.at.join("trees"),
            &profiles[..1],
            &[("claude-code".to_string(), options)].into(),
            &work::LaunchDraft {
                task_id: self.task.to_string(),
                profile_id: Some("claude".into()),
                ..Default::default()
            },
            &work::LaunchIsolation {
                clarify: self.asked(),
                ..Default::default()
            },
        )
        .unwrap()
        .view
    }

    fn task(&self) -> tervin_work::Task {
        self.state.work.task(&self.task).unwrap().unwrap()
    }
}

/// Every file under `dir`, with its bytes.
fn files(dir: &Path) -> BTreeMap<PathBuf, Vec<u8>> {
    let mut out = BTreeMap::new();
    for entry in std::fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            out.extend(files(&path));
        } else {
            out.insert(path.clone(), std::fs::read(&path).unwrap());
        }
    }
    out
}

fn question(text: &str) -> serde_json::Value {
    json!({
        "question": text,
        "options": [
            { "label": "A", "description": "memory", "consequences": "lost on restart" },
            { "label": "B", "description": "disk", "consequences": "survives" },
        ],
        "recommendation": { "option": "B", "reason": "it survives" },
        "changes": "implementation",
        "evidence": ["src/cache.rs:12"],
    })
}

fn reply(texts: &[&str]) -> String {
    json!({ "questions": texts.iter().map(|t| question(t)).collect::<Vec<_>>() }).to_string()
}

const THREE: [&str; 3] = ["Which cache?", "Who may clear it?", "What if it is full?"];

#[tokio::test(flavor = "multi_thread")]
async fn a_clarify_thread_s_three_questions_become_three_clarify_rows() {
    let Some(b) = Bench::new().await else { return };
    b.clarified(&reply(&THREE)).await;
    let rows = b.questions();
    let texts: Vec<_> = rows.iter().map(|row| row.text.as_str()).collect();
    assert_eq!(texts, THREE);
    let ask = rows[0].asked.as_ref().unwrap().question.as_ref().unwrap();
    assert_eq!(ask.options[1].label, "B");
    assert_eq!(ask.recommendation, "B");
    // The marker of the file and these three, on the feature's row and on its Task's card.
    assert_eq!(b.read().summary.open_questions, 4);
    assert_eq!(speckit::list(&b.project, &b.asked())[0].open_questions, 4);
    let key = work::project_key(&b.project);
    let mut cards = work::list_tasks(&b.state.work, &key, &Default::default()).unwrap();
    b.asked().count_on(&key, &mut cards);
    assert_eq!(cards[0].open_questions, 4);
    // Asked again in the same words by another, they are the same three.
    b.clarified(&reply(&THREE)).await;
    assert_eq!(b.questions().len(), 3);
}

#[tokio::test(flavor = "multi_thread")]
async fn prose_from_a_clarify_thread_makes_one_raw_row_and_no_question() {
    let Some(b) = Bench::new().await else { return };
    b.clarified("The spec looks complete to me.").await;
    assert!(b.questions().is_empty());
    let view = b.view();
    assert_eq!(view[0].raw.len(), 1);
    assert_eq!(view[0].raw[0].text, "The spec looks complete to me.");
    assert_eq!(view[0].task_id, None);
}

#[tokio::test(flavor = "multi_thread")]
async fn six_clarify_questions_are_all_kept_and_the_row_says_spec_kit_asks_five() {
    let Some(b) = Bench::new().await else { return };
    let six = ["a?", "b?", "c?", "d?", "e?", "f?"];
    b.clarified(&reply(&six)).await;
    assert_eq!(b.questions().len(), 6);
    let said = b.view()[0].problem.clone().unwrap();
    assert!(
        said.contains("6 questions") && said.contains("at most 5"),
        "{said}"
    );
}

/// The stand-in cannot write, so what is held here is Tervin's own half: neither the launch nor
/// the reading of the answer changes a file.
#[tokio::test(flavor = "multi_thread")]
async fn a_clarify_thread_leaves_the_worktree_and_specs_byte_identical() {
    let Some(b) = Bench::new().await else { return };
    let before = files(&b.project);
    b.clarified(&reply(&THREE)).await;
    assert_eq!(b.questions().len(), 3);
    assert_eq!(files(&b.project), before);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_clarify_prompt_is_in_the_launch_modal_before_any_send() {
    let Some(b) = Bench::new().await else { return };
    std::fs::write(b.at.join("answer.txt"), "{\"questions\": []}").unwrap();
    let sheet = b.sheet("claude").unwrap();
    assert!(!b.at.join("seen.json").exists(), "it was sent unasked");
    b.run(&sheet.id).await;
    let seen: serde_json::Value =
        serde_json::from_slice(&std::fs::read(b.at.join("seen.json")).unwrap()).unwrap();
    let sent = &seen["message"]["message"]["content"];
    let sent = sent.as_str().or_else(|| sent[0]["text"].as_str()).unwrap();
    assert_eq!(sent, sheet.prompt);
    assert_eq!(seen["cwd"].as_str(), b.project.to_str());
    let argv = seen["argv"].to_string();
    for tool in ["Edit", "Write", "Bash", "Agent"] {
        let withheld = argv.split("--disallowed-tools").nth(1).unwrap_or_default();
        assert!(withheld.contains(tool), "{tool} was offered: {argv}");
    }
    // Once: what was shown is not sent again on a second press.
    let again = b.start(&sheet.id).await.err().expect("it was sent twice");
    assert_eq!(again.code, "stale_preview");
    assert_eq!(
        b.view()[0].problem.as_deref(),
        Some("The newest Clarify found nothing to ask.")
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_clarify_claims_no_task_and_its_record_holds_no_prompt() {
    let Some(b) = Bench::new().await else { return };
    let before = b.task();
    let sheet = b.sheet("claude").unwrap();
    assert!(sheet.lines.iter().any(|line| line.contains("no Task")));
    let thread = b.clarified(&reply(&THREE)).await;
    let after = b.task();
    assert_eq!(after.status, before.status);
    assert_eq!(
        (after.thread_id, after.updated_at),
        (None, before.updated_at)
    );
    let runs = b.state.store.recent_runs(10).unwrap();
    let of: Vec<_> = runs
        .iter()
        .filter(|sealed| sealed.run.thread_id.as_ref() == Some(&thread))
        .collect();
    assert_eq!(of.len(), 1);
    assert_eq!(of[0].run.task_id, None);
    assert!(
        !of[0].run.intent.contains("JSON object"),
        "{:?}",
        of[0].run.intent
    );
}

/// The arbiter is what the hook asks, and it is asked here directly: no real Claude made a call.
#[tokio::test(flavor = "multi_thread")]
async fn a_clarify_is_refused_a_write_a_command_and_a_helper_and_may_read() {
    let Some(b) = Bench::new().await else { return };
    std::fs::write(b.at.join("answer.txt"), "{}").unwrap();
    let sheet = b.sheet("claude").unwrap();
    let started = b.start(&sheet.id).await.unwrap();
    let arbiter = b.state.arbiter().expect("no arbiter");
    let cwd = b.project.to_str().unwrap();
    let file = b.project.join("specs/001-x/spec.md");
    for (tool, held) in [
        ("Edit", true),
        ("Write", true),
        ("Bash", true),
        ("Agent", true),
        ("Read", false),
    ] {
        let input = json!({ "file_path": file, "command": "touch x", "prompt": "go" });
        let said = arbiter
            .decide(ArbiterRequest {
                thread_id: &started.thread_id,
                runtime_id: "claude-code",
                tool_name: tool,
                input: &input,
                files: &[],
                cwd,
                wait: None,
                answering: tervin_core::Answering::Policy,
                call_id: None,
            })
            .await;
        let by = match &said {
            ArbiterDecision::Deny { role, .. } => role.as_deref(),
            _ => None,
        };
        assert_eq!(by, held.then_some("Clarify"), "{tool}: {said:?}");
    }
    started.launched.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn codex_clarifies_in_its_read_only_sandbox_and_is_refused_what_it_asks_outside_it() {
    let Some(b) = Bench::new().await else { return };
    let sheet = b.sheet("codex").unwrap();
    assert!(sheet.lines[0].contains("read-only sandbox"));
    b.run(&sheet.id).await;
    let log = std::fs::read_to_string(b.at.join("codex.log")).unwrap();
    let said: Vec<serde_json::Value> = log
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    let opened = said.iter().find(|m| m["method"] == "thread/start").unwrap();
    assert_eq!(opened["params"]["sandbox"], "read-only", "{opened}");
    for id in [600, 601] {
        let answer = said
            .iter()
            .find(|m| m["id"] == id && m["method"].is_null())
            .unwrap();
        assert_eq!(answer["result"]["decision"], "decline", "{answer}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn an_agent_tervin_cannot_keep_read_only_is_refused_before_anything_starts() {
    let Some(b) = Bench::new().await else { return };
    let refused = b.sheet("gemini").unwrap_err();
    assert!(
        refused.message.contains("only Claude Code and Codex"),
        "{refused:?}"
    );
    let refused = b.sheet("exec").unwrap_err();
    assert!(refused.message.contains("codex exec"), "{refused:?}");
    let profiles = b.sheet("claude").unwrap().profiles;
    let unmet: Vec<_> = profiles.iter().map(|p| p.unmet.is_some()).collect();
    assert_eq!(unmet, [false, false, true, true]);
    // A profile changed since the sheet was read is not the one consented to.
    let sheet = b.sheet("claude").unwrap();
    b.state.profiles.write().profiles[0]
        .args
        .push("--verbose".into());
    let refused = b.start(&sheet.id).await.err().expect("it ran as another");
    assert_eq!(refused.code, "stale_preview");
    assert!(!b.at.join("seen.json").exists());
}

#[tokio::test(flavor = "multi_thread")]
async fn an_answer_is_held_here_and_reaches_spec_md_only_by_save() {
    let Some(b) = Bench::new().await else { return };
    let thread = b.clarified(&reply(&THREE)).await;
    let rows = b.questions();
    let refused = b.answer(&rows[0], "C: tape", Some("C")).unwrap_err();
    assert_eq!(refused.code, "no_such_option");
    b.answer(&rows[0], "B: disk", Some("B")).unwrap();
    b.answer(&rows[1], "Only\nits owner", None).unwrap();
    assert_eq!(b.spec_md(), SPEC, "an answer touched the file");
    assert_eq!(b.read().summary.open_questions, 4, "answered is not saved");

    // What nobody answered goes with its Thread; an answer does not.
    b.state.store.forget_thread(&thread).unwrap();
    let left = b.questions();
    assert_eq!(left.len(), 2);
    assert!(left.iter().all(|row| row.decision.is_some()));
    assert!(b.view()[0]
        .problem
        .as_deref()
        .unwrap()
        .contains("forgotten"));

    assert_eq!(b.save().unwrap(), 2);
    let text = b.spec_md();
    assert!(
        text.contains("- Q: Which cache? \u{2192} A: B: disk\n"),
        "{text}"
    );
    assert!(
        text.contains("- Q: Who may clear it? \u{2192} A: Only its owner\n"),
        "{text}"
    );
    assert!(text.contains("[NEEDS CLARIFICATION: for how long?]"));
    let read = b.read();
    assert_eq!(read.summary.open_questions, 1);
    let decided: Vec<_> = read.decided.iter().map(|row| row.asked).collect();
    assert_eq!(decided, [Some(true), Some(true)]);
    assert!(b.save().is_err(), "there was nothing left to save");
}

#[tokio::test(flavor = "multi_thread")]
async fn an_open_clarify_question_refuses_the_feature_s_launches_until_it_is_saved() {
    let Some(b) = Bench::new().await else { return };
    // Without the file's own marker, so that the Clarify's question is all that is open.
    let path = b.project.join("specs/001-x/spec.md");
    std::fs::write(
        &path,
        "# Feature Specification: X\n\n- **FR-001**: It caches.\n",
    )
    .unwrap();
    let open = || {
        b.launch_view()
            .launch_unmet
            .filter(|why| why.contains("open question"))
    };
    assert_eq!(open(), None);
    b.clarified(&reply(&["Which cache?"])).await;
    assert!(
        open().is_some(),
        "a launch was allowed with a question open"
    );
    let row = &b.questions()[0];
    b.answer(row, "B: disk", Some("B")).unwrap();
    assert!(open().is_some(), "an unsaved answer let it launch");
    b.save().unwrap();
    assert_eq!(open(), None);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_question_around_a_marker_s_words_answers_the_marker_too() {
    let Some(b) = Bench::new().await else { return };
    b.clarified(&reply(&["It caches: for how long?"])).await;
    b.answer(&b.questions()[0], "A day", None).unwrap();
    assert_eq!(b.save().unwrap(), 1);
    assert_eq!(b.read().summary.open_questions, 0);
}

/// A profile can hold a prompt of its own, a session to resume or a mode that skips every question,
/// and the sheet shows none of them.
#[tokio::test(flavor = "multi_thread")]
async fn nothing_of_the_profile_that_the_sheet_does_not_show_reaches_the_agent() {
    let Some(b) = Bench::new().await else { return };
    {
        let mut saved = b.state.profiles.write();
        saved.profiles[0].args = vec!["--append-system-prompt".into(), "Be brief.".into()];
        saved.profiles[0].permission_mode = Some("bypassPermissions".into());
        let mut shadowed = saved.profiles[0].clone();
        shadowed.name = "Shadowed".into();
        saved.profiles.push(shadowed);
    }
    let sheet = b.sheet("claude").unwrap();
    assert!(sheet
        .lines
        .iter()
        .any(|line| line.contains("own arguments are not passed")));
    assert!(sheet.profiles.iter().all(|p| p.name != "Shadowed"));
    std::fs::write(b.at.join("answer.txt"), "{}").unwrap();
    b.run(&sheet.id).await;
    let seen: serde_json::Value =
        serde_json::from_slice(&std::fs::read(b.at.join("seen.json")).unwrap()).unwrap();
    let argv = seen["argv"].to_string();
    assert!(
        !argv.contains("Be brief") && !argv.contains("bypassPermissions"),
        "{argv}"
    );
    assert!(argv.contains("\"--permission-mode\",\"default\""), "{argv}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_clarify_at_work_takes_no_other_message_and_no_second_one_starts_beside_it() {
    let Some(b) = Bench::new().await else { return };
    std::fs::write(b.at.join("answer.txt"), "{}").unwrap();
    let (first, second) = (b.sheet("claude").unwrap(), b.sheet("claude").unwrap());
    let started = b.start(&first.id).await.unwrap();
    assert!(clarify::refuse_more(&started.thread_id).is_err());
    let refused = b.start(&second.id).await.err().expect("two at once");
    assert!(refused.message.contains("already running"), "{refused:?}");
    assert!(b.sheet("claude").is_err());
    started.launched.session.shutdown_and_wait().await.unwrap();
    // Its agent went without a last event.
    assert!(clarify::unanswered(&started.thread_id));
    assert!(clarify::refuse_more(&started.thread_id).is_ok());
    assert!(b.sheet("claude").is_ok());
}

/// Somebody writes the question into the file after it was answered here and before Save.
#[tokio::test(flavor = "multi_thread")]
async fn an_answer_follows_its_question_into_a_marker_of_the_same_words() {
    let Some(b) = Bench::new().await else { return };
    b.clarified(&reply(&["Which cache?"])).await;
    b.answer(&b.questions()[0], "B: disk", Some("B")).unwrap();
    let path = b.project.join("specs/001-x/spec.md");
    let marked = SPEC.replace("It caches", "It caches [NEEDS CLARIFICATION: which cache?]");
    std::fs::write(&path, marked).unwrap();
    assert!(b.questions().is_empty(), "one question was listed twice");
    let rows = b.read().questions;
    let row = rows.iter().find(|row| row.text == "which cache?").unwrap();
    assert_eq!(row.decision.as_ref().unwrap().answer, "B: disk");
    let refused = b.answer(row, "A: memory", None).unwrap_err();
    assert_eq!(refused.code, "already_decided");
    assert_eq!(b.save().unwrap(), 1);
    assert_eq!(b.spec_md().matches("\u{2192} A:").count(), 1);
    assert_eq!(b.read().summary.open_questions, 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_answer_does_not_settle_a_marker_whose_word_is_only_part_of_the_question_s() {
    let Some(b) = Bench::new().await else { return };
    let path = b.project.join("specs/001-x/spec.md");
    std::fs::write(&path, SPEC.replace("for how long?", "age")).unwrap();
    b.clarified(&reply(&["Which storage?"])).await;
    b.answer(&b.questions()[0], "B: disk", Some("B")).unwrap();
    assert_eq!(b.save().unwrap(), 1);
    assert_eq!(
        b.read().summary.open_questions,
        1,
        "the marker is still open"
    );
}

/// Claude Code attaches the file an `@path` names, and an agent wrote this question.
#[tokio::test(flavor = "multi_thread")]
async fn a_saved_question_that_names_a_file_attaches_none_to_the_next_launch() {
    let Some(b) = Bench::new().await else { return };
    let path = b.project.join("specs/001-x/spec.md");
    std::fs::write(&path, "# Feature Specification: X\n").unwrap();
    b.clarified(&reply(&["Is @/etc/hosts read?"])).await;
    b.answer(&b.questions()[0], "Never", None).unwrap();
    b.save().unwrap();
    assert!(
        b.spec_md().contains("@/etc/hosts"),
        "the file holds its words as asked"
    );
    let prompt = b.launch_view().prompt;
    assert!(
        prompt.contains("/etc/hosts") && !prompt.contains('@'),
        "{prompt}"
    );
}

/// A command line is kept in the same table, and an agent can run one that reads as this record.
#[tokio::test(flavor = "multi_thread")]
async fn a_run_that_a_person_did_not_launch_is_no_clarify() {
    let Some(b) = Bench::new().await else { return };
    let thread = b.clarified(&reply(&THREE)).await;
    let genuine = b
        .state
        .store
        .recent_runs(10)
        .unwrap()
        .into_iter()
        .find(|sealed| sealed.run.thread_id.as_ref() == Some(&thread))
        .unwrap()
        .run;
    use block_engine::run::Actor;
    let mut by_agent = genuine.clone();
    by_agent.actor = Actor::Agent {
        runtime_id: "codex".into(),
    };
    let mut by_block = genuine.clone();
    by_block.block_id = Some(tervin_core::BlockId::new());
    let mut command = genuine;
    command.intent = "echo '{\"kind\":\"clarify_launch\"}'".into();
    for mut forged in [by_agent, by_block, command] {
        forged.id = tervin_core::RunId::new();
        let other = ThreadId::new();
        forged.thread_id = Some(other.clone());
        b.state.store.append_run(&forged).unwrap();
        let key = work::project_key(&b.project);
        let known = b.state.store.clarifies(&key).unwrap();
        assert_eq!(
            known,
            [(FEATURE.to_string(), thread.clone())],
            "{:?}",
            forged.intent
        );
    }
}

/// Give the bench's Claude profile the `claude` on this machine, on its own sign-in and the
/// cheapest model. `home` is the person's, read before the bench replaced it.
fn real_claude(b: &Bench, claude: &str, home: &str) {
    let mut profiles = b.state.profiles.write();
    let profile = &mut profiles.profiles[0];
    // The hook is the program that is running, which is this test: named as `tervin` instead.
    let shim = b.at.join("real").join("claude");
    std::fs::create_dir_all(shim.parent().unwrap()).unwrap();
    let hook = std::env::current_exe().unwrap();
    let script = format!(
        "#!/bin/sh\nfor last; do :; done\n\
         [ -f \"$last\" ] && sed -i '' 's#{}#{}#' \"$last\"\nexec '{claude}' \"$@\"\n",
        hook.display(),
        env!("CARGO_BIN_EXE_tervin")
    );
    std::fs::write(&shim, script).unwrap();
    std::fs::set_permissions(&shim, std::fs::Permissions::from_mode(0o755)).unwrap();
    profile.binary = shim.display().to_string();
    profile.model = Some("haiku".into());
    profile.env.insert("HOME".into(), home.into());
    if let Ok(dir) = std::env::var("CLAUDE_CONFIG_DIR") {
        profile.env.insert("CLAUDE_CONFIG_DIR".into(), dir);
    }
}

/// #824: a real Claude's Clarify is read into questions and changes no file. One turn, on its own: `TERVIN_LIVE_CLAUDE=1 cargo test -p tervin-app --test clarify
/// -- --nocapture a_real_claude_s_clarify_is_read_into_questions`.
#[tokio::test(flavor = "multi_thread")]
async fn a_real_claude_s_clarify_is_read_into_questions() {
    if std::env::var("TERVIN_LIVE_CLAUDE").is_err() {
        return;
    }
    let home = std::env::var("HOME").unwrap();
    let Some(claude) = tervin_core::binaries::which("claude") else {
        return;
    };
    let Some(b) = Bench::new().await else { return };
    real_claude(&b, &claude, &home);
    let before = files(&b.project);
    let sheet = b.sheet("claude").unwrap();
    b.run(&sheet.id).await;
    let (questions, view) = (b.questions(), b.view());
    for row in &questions {
        let options = row.asked.as_ref().and_then(|a| a.question.as_ref());
        eprintln!(
            "RECORD question {:?} options={:?}",
            row.text,
            options.map(|q| q.options.len())
        );
    }
    for left in &view {
        eprintln!("RECORD raw={:?} problem={:?}", left.raw, left.problem);
    }
    assert_eq!(files(&b.project), before);
    assert!(!questions.is_empty(), "no question was read back");
}
