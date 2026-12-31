//! A question an agent asks while it works, answered here and recorded once (spec 032 US5, #828).
//!
//! The app's own launch, registry, board and event store, over the scripted Muse that
//! `agent-runtime/tests/muse_session.rs` drives, on a real pipe. What is asserted of a reply is what
//! that peer logged that it received. No real Muse is run. Registration needs a window, so what it does
//! with a session is written here once more, in [`World::launch`].

mod throwaway_home;

use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tervin_app::agent_questions::{answer, quit, read};
use tervin_app::commands::{
    launched_thread, open_project, resolve_launch, start_thread_agent, CommandError,
    ThreadStartRequest,
};
use tervin_app::state::{AppState, ThreadRuntime};
use tervin_app::work::{self, QuestionAnswer, QuestionResolved};
use tervin_core::{EventPayload, TaskId, ThreadId};
use tervin_work::{Decision, DecisionSource, MoveActor};

const PEER: &str = include_str!("../../agent-runtime/tests/fixtures/fake_muse.py");

/// `AppState::new` reads `HOME`, one value per process: tests take turns.
static HOME: Mutex<()> = Mutex::new(());

/// For interpreter startup on a loaded machine, not a product timeout.
const SOON: Duration = Duration::from_secs(30);

const WORDS: &str = "Which branch should I use?";

struct World {
    _turn: std::sync::MutexGuard<'static, ()>,
    home: throwaway_home::ThrowawayHome,
    project: PathBuf,
    state: Arc<AppState>,
}

fn prompt(questions: Value) -> Value {
    json!({"send": {"jsonrpc": "2.0", "id": "srv-u-1", "method": "userInput/request", "params": {
        "sessionId": "s-1", "userInputId": "u-1", "itemId": "i-q", "toolCallId": "c-q",
        "toolName": "request_user_input", "turnId": "t-1", "viewCursor": "v4",
        "autoResolutionMs": 30000, "questions": questions}}})
}

fn branch() -> Value {
    json!({"id": "q-1", "header": "Branch", "question": WORDS,
           "options": [{"label": "main"}, {"label": "dev"}], "selection": {"mode": "single"}})
}

fn checks() -> Value {
    json!({"id": "q-2", "header": "Checks", "question": "Which checks?",
           "options": [{"label": "lint"}, {"label": "test"}], "selection": {"mode": "multiple"}})
}

async fn until(what: &str, mut holds: impl FnMut() -> bool) {
    let deadline = Instant::now() + SOON;
    while !holds() {
        assert!(Instant::now() < deadline, "waited too long for {what}");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

fn spec_hash(text: &str) -> String {
    block_engine::run::spec_hash(text)
}

impl World {
    /// A project whose one agent profile is a Muse that sends `steps` and answers `overrides`.
    fn start(steps: Value, overrides: Value, settle: bool) -> Option<Self> {
        if !Path::new("/usr/bin/python3").is_file() {
            eprintln!("skipped: the Muse peer needs /usr/bin/python3");
            return None;
        }
        let turn = HOME.lock().unwrap_or_else(|p| p.into_inner());
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        let project = std::fs::canonicalize(home.path()).unwrap().join("project");
        std::fs::create_dir_all(project.join(".tervin/specs")).unwrap();
        std::fs::write(
            project.join(".tervin/specs/glow.md"),
            "---\ntitle: Glow\n---\n\n## Requirements\n\nIt glows.\n\n## Acceptance criteria\n\n\
             - [ ] It glows\n\n## Open questions\n\n- Which colour?\n",
        )
        .unwrap();
        let git = Command::new("git")
            .args(["init", "-q", "-b", "main"])
            .current_dir(&project)
            .status()
            .unwrap();
        assert!(git.success());
        let path = |name: &str| home.path().join(name);
        std::fs::write(path("peer.py"), PEER).unwrap();
        let muse = path("muse");
        let program = format!(
            "#!/bin/sh\nexec /usr/bin/python3 -I '{}' \"$@\"\n",
            path("peer.py").display()
        );
        std::fs::write(&muse, program).unwrap();
        std::fs::set_permissions(&muse, std::fs::Permissions::from_mode(0o755)).unwrap();
        let config = tervin_core::paths::config_dir();
        std::fs::create_dir_all(&config).unwrap();
        let profile = format!(
            "default_profile = \"muse\"\n\n[[profile]]\nid = \"muse\"\nname = \"Muse\"\n\
             runtime_id = \"muse\"\nbinary = \"{}\"\n[profile.env]\nPEER_LOG = \"{}\"\n\
             PEER_SETTLE = \"{}\"\nPEER_STEPS = '{steps}'\nPEER_OVERRIDES = '{overrides}'\n",
            muse.display(),
            path("peer.log").display(),
            u8::from(settle),
        );
        std::fs::write(config.join("agents.toml"), profile).unwrap();
        let state = AppState::new().expect("application state");
        open_project(&state, &project);
        Some(Self {
            _turn: turn,
            home,
            project,
            state,
        })
    }

    /// A Task under the project's Spec, which has one open question of its own.
    fn task(&self) -> TaskId {
        let spec = work::list_specs(&self.state.work, &self.project).unwrap()[0]
            .id
            .clone();
        let draft = work::TaskDraft {
            spec_id: Some(spec.to_string()),
            title: "Make it glow".into(),
            body: String::new(),
            role_id: None,
            execution_mode: None,
            isolation: None,
        };
        let project = work::project_key(&self.project);
        work::create_task(&self.state.work, &project, &draft)
            .unwrap()
            .task
            .id
    }

    /// Start the Muse, for `task` where one is given, and wait until it asked `question`.
    async fn launch(&self, task: Option<&TaskId>, question: &str) -> ThreadId {
        self.launch_in(&self.project, true, task, question).await
    }

    async fn launch_in(
        &self,
        folder: &Path,
        share: bool,
        task: Option<&TaskId>,
        question: &str,
    ) -> ThreadId {
        let resolved = resolve_launch(&self.state, Some("muse"), None, None).unwrap();
        let mut request = ThreadStartRequest {
            profile_id: Some("muse".into()),
            cwd: Some(folder.display().to_string()),
            prompt: String::new(),
            attachments: Vec::new(),
            model: None,
            effort: None,
            permission_mode: None,
            task_title: Some("Glow".into()),
            resume_id: None,
            share_worktree: share,
            trigger_match: None,
            read_only: false,
            fork_of: None,
            by_hand: false,
        };
        let runtime = resolved.runtime.as_ref();
        let starting =
            start_thread_agent(&self.state, &resolved.profile, runtime, &mut request, None);
        let started = tokio::time::timeout(SOON, starting)
            .await
            .expect("the launch timed out")
            .unwrap();
        let id = started.thread_id.clone();
        let identity = resolved.runtime.identity();
        let cwd = started.placement.cwd().display().to_string();
        let thread = launched_thread(identity.clone(), id.clone(), cwd, "Glow".into(), None);
        self.state.store.upsert_thread(&thread).unwrap();
        let hold = task.map(|task| work::hold_task(&self.state.work, task).unwrap());
        self.state.threads.write().insert(
            id.clone(),
            ThreadRuntime {
                session: Arc::from(started.launched.session),
                profile_id: "muse".into(),
                runtime_id: identity.runtime_id.clone(),
                identity,
                placement: started.placement,
                task_hold: hold,
            },
        );
        let (store, mut events) = (self.state.store.clone(), started.launched.events);
        tokio::spawn(async move {
            while let Some(event) = events.recv().await {
                store.append_event(&event, None).unwrap();
            }
        });
        until("the question", || {
            self.events(&id).iter().any(
                |e| matches!(e, EventPayload::QuestionAsked { question_id, .. } if question_id == question),
            )
        })
        .await;
        id
    }

    fn events(&self, thread: &ThreadId) -> Vec<EventPayload> {
        let events = self.state.store.question_events(thread).unwrap();
        events.into_iter().map(|e| e.payload).collect()
    }

    /// Every answer the peer received.
    fn received(&self) -> Vec<Value> {
        std::fs::read_to_string(self.home.path().join("peer.log"))
            .unwrap_or_default()
            .lines()
            .map(|line| serde_json::from_str::<Value>(line).unwrap())
            .filter(|line| line["recv"]["method"] == "userInput/answer")
            .map(|line| line["recv"]["params"]["answers"].clone())
            .collect()
    }

    fn decisions(&self) -> Vec<Decision> {
        let project = work::project_key(&self.project);
        (self.state.work)
            .decisions_from(&project, DecisionSource::Agent)
            .unwrap()
    }

    async fn press(
        &self,
        thread: &ThreadId,
        question: &str,
        words: &str,
        labels: &[&str],
    ) -> Result<QuestionResolved, CommandError> {
        let request = QuestionAnswer {
            source: DecisionSource::Agent,
            question_ref: format!("{thread}#{question}"),
            expected_project: None,
            shown_sha256: spec_hash(words),
            chosen_option: None,
            answer: labels.join(", "),
            labels: labels.iter().map(ToString::to_string).collect(),
        };
        answer(&self.state, &request).await
    }

    async fn stop(&self, thread: &ThreadId) {
        let ran = self.state.threads.write().remove(thread).unwrap();
        ran.session.shutdown_and_wait().await.unwrap();
    }
}

#[tokio::test]
async fn a_hosts_question_asked_is_one_row_tagged_with_its_runtime_and_one_agent_decision() {
    let Some(w) = World::start(json!([prompt(json!([branch()]))]), json!([]), true) else {
        return;
    };
    let task = w.task();
    let thread = w.launch(Some(&task), "u-1/q-1").await;
    let asked = w.state.store.question_events(&thread).unwrap();
    assert_eq!(asked.len(), 1);
    assert_eq!(asked[0].agent.runtime_id, "muse");
    let reference = format!("{thread}#u-1/q-1");
    assert_eq!(
        read(&w.state, &reference).unwrap().text_sha256,
        spec_hash(WORDS)
    );
    assert!(w.decisions().is_empty(), "asked is not answered");

    let resolved = w
        .press(&thread, "u-1/q-1", WORDS, &["dev"])
        .await
        .expect("answered");
    assert_eq!(resolved.decision.expect("recorded").answer, "dev");
    assert_eq!(
        w.received(),
        [json!([{"questionId": "q-1", "selectedLabel": "dev"}])]
    );
    let rows = w.decisions();
    assert_eq!(rows.len(), 1);
    let row = &rows[0];
    assert_eq!(row.question_ref, reference);
    assert_eq!(row.question, WORDS);
    assert_eq!(row.question_sha256, spec_hash(WORDS));
    assert_eq!(row.chosen_option.as_deref(), Some("dev"));
    assert_eq!((&row.actor, row.actor.name()), (&MoveActor::Person, ""));
    assert_eq!((&row.task_id, &row.spec_id), (&Some(task), &None));

    // The runtime's own word closes the row, and nothing offers it again.
    until("the settlement", || {
        w.events(&thread).iter().any(
            |e| matches!(e, EventPayload::QuestionAnswered { answers, .. } if answers == &["dev"]),
        )
    })
    .await;
    let over = read(&w.state, &reference).unwrap_err();
    assert_eq!(over.code, "already_decided", "{over:?}");
    let second = w.press(&thread, "u-1/q-1", WORDS, &["main"]).await;
    assert_eq!(second.unwrap_err().code, "already_decided");
    assert_eq!(w.received().len(), 1, "the second press was not sent");
    assert_eq!(w.decisions().len(), 1);
    w.stop(&thread).await;
}

#[tokio::test]
async fn two_presses_at_once_send_one_answer_and_record_that_one() {
    // Not settled, so only Tervin's own order stops the second from being accepted too.
    let Some(w) = World::start(json!([prompt(json!([branch()]))]), json!([]), false) else {
        return;
    };
    let thread = w.launch(None, "u-1/q-1").await;
    let (one, two) = tokio::join!(
        w.press(&thread, "u-1/q-1", WORDS, &["dev"]),
        w.press(&thread, "u-1/q-1", WORDS, &["main"]),
    );
    assert_eq!(
        [one.is_ok(), two.is_ok()].iter().filter(|ok| **ok).count(),
        1
    );
    let sent = w.received();
    assert_eq!(sent.len(), 1);
    let rows = w.decisions();
    assert_eq!(rows.len(), 1);
    assert_eq!(sent[0][0]["selectedLabel"], json!(rows[0].answer));
    assert_eq!(rows[0].task_id, None);
    // Muse has settled nothing yet, and another window is told it is answered.
    let again = read(&w.state, &format!("{thread}#u-1/q-1")).unwrap_err();
    assert_eq!(again.code, "already_decided");
    w.stop(&thread).await;
}

#[tokio::test]
async fn an_answer_the_runtime_did_not_take_writes_no_decision() {
    for (reply, said) in [
        (
            json!({"error": {"code": -32056, "message": "userInputAlreadySettled"}}),
            "Muse did not receive it",
        ),
        (
            json!({"result": {"status": "rejected"}}),
            "did not say that it accepted",
        ),
    ] {
        let mut over = reply;
        over["on"] = json!("userInput/answer");
        let steps = json!([prompt(json!([branch()]))]);
        let Some(w) = World::start(steps, json!([over]), false) else {
            return;
        };
        let thread = w.launch(None, "u-1/q-1").await;
        let refused = w.press(&thread, "u-1/q-1", WORDS, &["dev"]).await;
        let refused = refused.unwrap_err();
        assert!(refused.message.contains(said), "{refused:?}");
        assert_eq!(w.received().len(), 1, "it was tried");
        assert!(w.decisions().is_empty());
        w.stop(&thread).await;
    }
}

#[tokio::test]
async fn an_answer_that_waits_for_the_other_question_is_not_a_decision_until_both_are_sent() {
    let steps = json!([prompt(json!([branch(), checks()]))]);
    let Some(w) = World::start(steps, json!([]), true) else {
        return;
    };
    let thread = w.launch(None, "u-1/q-2").await;
    let held = w.press(&thread, "u-1/q-1", WORDS, &["main"]).await;
    assert!(held.unwrap().decision.is_none(), "held, and said to be");
    assert!(w.received().is_empty());
    assert!(w.decisions().is_empty());

    let both = w
        .press(&thread, "u-1/q-2", "Which checks?", &["lint", "test"])
        .await
        .unwrap();
    assert_eq!(both.decision.unwrap().answer, "lint, test");
    assert_eq!(w.received().len(), 1);
    let rows: Vec<_> = w
        .decisions()
        .into_iter()
        .map(|d| (d.question, d.answer, d.chosen_option))
        .collect();
    assert_eq!(rows.len(), 2);
    assert!(rows.contains(&(WORDS.into(), "main".into(), Some("main".into()))));
    assert!(rows.contains(&("Which checks?".into(), "lint, test".into(), None)));
    w.stop(&thread).await;
}

#[tokio::test]
async fn an_answer_to_other_words_than_the_agent_asked_is_not_sent() {
    let Some(w) = World::start(json!([prompt(json!([branch()]))]), json!([]), false) else {
        return;
    };
    let thread = w.launch(None, "u-1/q-1").await;
    let changed = w.press(&thread, "u-1/q-1", "Which tag?", &["dev"]).await;
    assert_eq!(changed.unwrap_err().code, "question_changed");
    let nothing = w.press(&thread, "u-1/q-1", WORDS, &[]).await;
    assert_eq!(nothing.unwrap_err().code, "empty_resolution");
    assert!(w.received().is_empty() && w.decisions().is_empty());
    w.stop(&thread).await;
}

#[tokio::test]
async fn a_question_whose_agent_is_gone_is_refused_with_why_and_a_restart_brings_none_back() {
    // The host goes away with its question open.
    let gone = json!([prompt(json!([branch()])), {"sleep": 0.5}, {"exit": 3}]);
    let Some(w) = World::start(gone, json!([]), false) else {
        return;
    };
    let thread = w.launch(None, "u-1/q-1").await;
    let reference = format!("{thread}#u-1/q-1");
    until("the agent to go", || read(&w.state, &reference).is_err()).await;
    let ended = w.press(&thread, "u-1/q-1", WORDS, &["dev"]).await;
    assert_eq!(ended.unwrap_err().code, "question_not_open");

    // The next Tervin has the question on its timeline and no session that asked it.
    let next = AppState::new().expect("the next Tervin");
    assert_eq!(next.store.question_events(&thread).unwrap().len(), 1);
    let after = read(&next, &reference).unwrap_err();
    assert_eq!(after.code, "no_thread");
    assert!(after.message.contains("no longer running"), "{after:?}");
    assert!(w.received().is_empty() && w.decisions().is_empty());
}

#[tokio::test]
async fn an_agents_question_leaves_the_three_open_counts_as_they_are() {
    let Some(w) = World::start(json!([prompt(json!([branch()]))]), json!([]), false) else {
        return;
    };
    let task = w.task();
    let project = work::project_key(&w.project);
    let counts = || {
        let spec = work::list_specs(&w.state.work, &w.project).unwrap()[0].clone();
        let detail = work::read_spec(&w.state.work, &w.project, &spec.id).unwrap();
        let cards = work::list_tasks(&w.state.work, &project, &work::TaskQuery::default()).unwrap();
        let blocking = (detail.findings.iter())
            .filter(|f| f.blocks_approval && f.kind == "question")
            .count();
        (spec.open_questions, cards[0].open_questions, blocking)
    };
    let thread = w.launch(Some(&task), "u-1/q-1").await;
    assert_eq!(counts(), (1, 1, 1), "the Spec's own question, and no other");
    w.press(&thread, "u-1/q-1", WORDS, &["dev"]).await.unwrap();
    assert_eq!(counts(), (1, 1, 1));
    // It is drawn where a Task's answers are: the Spec's Decided section.
    let spec = work::list_specs(&w.state.work, &w.project).unwrap()[0].clone();
    let detail = work::read_spec(&w.state.work, &w.project, &spec.id).unwrap();
    assert_eq!(detail.decided.len(), 1);
    assert_eq!(detail.decided[0].source, DecisionSource::Agent);
    assert_eq!(detail.decided[0].question, WORDS);
    w.stop(&thread).await;
}

/// Holds the board's write lock until the sender goes, as another process writing it would.
fn hold_the_board() -> std::sync::mpsc::Sender<()> {
    let (go, wait) = std::sync::mpsc::channel::<()>();
    let (held, is_held) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let other = rusqlite::Connection::open(tervin_core::paths::board_db()).unwrap();
        other.execute_batch("BEGIN IMMEDIATE").unwrap();
        held.send(()).unwrap();
        let _ = wait.recv();
        other.execute_batch("ROLLBACK").unwrap();
    });
    is_held.recv().unwrap();
    go
}

#[tokio::test(flavor = "multi_thread")]
async fn a_quit_waits_for_the_record_of_an_answer_the_agent_already_has() {
    let Some(w) = World::start(json!([prompt(json!([branch()]))]), json!([]), true) else {
        return;
    };
    let thread = w.launch(None, "u-1/q-1").await;
    let busy = hold_the_board();
    let (pressed, left) = tokio::join!(w.press(&thread, "u-1/q-1", WORDS, &["dev"]), async {
        until("the agent to have it", || !w.received().is_empty()).await;
        // Nothing here reads the board while it is held: that would wait for the same lock.
        let release = async {
            tokio::time::sleep(Duration::from_millis(300)).await;
            drop(busy);
        };
        let leaving = async {
            let asked = Instant::now();
            (quit(&w.state, SOON).await, asked.elapsed())
        };
        tokio::join!(leaving, release).0
    });
    pressed.unwrap();
    let (left, waited) = left;
    assert!(
        left && waited >= Duration::from_millis(300),
        "quit went on after {waited:?}, before the row was written"
    );
    assert_eq!(w.decisions().len(), 1);
    let after = w.press(&thread, "u-1/q-1", WORDS, &["main"]).await;
    assert_eq!(after.unwrap_err().code, "answer_question", "none is taken");
    w.stop(&thread).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn an_answer_the_board_could_not_keep_is_named_whole() {
    let Some(w) = World::start(json!([prompt(json!([branch()]))]), json!([]), true) else {
        return;
    };
    let thread = w.launch(None, "u-1/q-1").await;
    let busy = hold_the_board();
    let lost = w.press(&thread, "u-1/q-1", WORDS, &["dev"]).await;
    drop(busy);
    let lost = lost.unwrap_err();
    assert_eq!(lost.code, "board_unwritable");
    assert!(
        lost.message.contains(WORDS) && lost.message.contains("answered dev"),
        "{lost:?}"
    );
    assert_eq!(w.received().len(), 1);
    assert!(w.decisions().is_empty());
    w.stop(&thread).await;
}

#[tokio::test]
async fn labels_that_hold_a_comma_are_kept_apart_in_the_record() {
    let mut many = checks();
    many["options"] = json!([{"label": "A"}, {"label": "B, C"}, {"label": "A, B"}, {"label": "C"}]);
    let Some(w) = World::start(json!([prompt(json!([many]))]), json!([]), true) else {
        return;
    };
    let thread = w.launch(None, "u-1/q-2").await;
    w.press(&thread, "u-1/q-2", "Which checks?", &["A", "B, C"])
        .await
        .unwrap();
    assert_eq!(w.decisions()[0].answer, r#""A", "B, C""#);
    w.stop(&thread).await;
}

#[tokio::test]
async fn an_answer_in_a_worktree_of_its_own_is_kept_under_the_project_that_was_open() {
    let Some(w) = World::start(json!([prompt(json!([branch()]))]), json!([]), true) else {
        return;
    };
    // The project is a folder of the repository, and the checkout is cut from the repository.
    let inner = w.project.join("crates");
    std::fs::create_dir_all(&inner).unwrap();
    std::fs::write(inner.join("a.txt"), "a").unwrap();
    for args in [
        &["add", "-A"][..],
        &[
            "-c",
            "user.name=t",
            "-c",
            "user.email=t@example.com",
            "commit",
            "-qm",
            "one",
        ][..],
    ] {
        let git = Command::new("git")
            .args(args)
            .current_dir(&w.project)
            .status();
        assert!(git.unwrap().success());
    }
    let thread = w.launch_in(&inner, false, None, "u-1/q-1").await;
    let own = w.state.threads.read()[&thread]
        .placement
        .worktree()
        .cloned();
    assert!(own.expect("a checkout of its own").cwd.ends_with("crates"));
    w.press(&thread, "u-1/q-1", WORDS, &["dev"]).await.unwrap();
    let kept = (w.state.work)
        .decisions_from(&work::project_key(&inner), DecisionSource::Agent)
        .unwrap();
    assert_eq!(kept.len(), 1);
    w.stop(&thread).await;
}
