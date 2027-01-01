//! Acting on SCF from Tervin (spec 042 US4): the one bounded request, an approval answered and a
//! run started, against a hand-written HTTP/1.1 server on `127.0.0.1` that records each
//! request's line, headers and body. The answers are shaped as SCF's `approvals.py` and
//! `agent.py` write them at `30de54b0f`. Nothing here reaches a real SCF server.

#[path = "support/scf_server.rs"]
mod scf_server;
use scf_server::{serve, Act, Seen, Server};

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::Path;
use std::sync::{Arc, Mutex};

use block_engine::run::{Actor, Gate as RunGate, Outcome};
use serde_json::{json, Value};
use tervin_app::project_extras::services::{MayAsk, SCF};
use tervin_app::scf::{self, Answer, Desk, Sent, SentState};
use tervin_app::{project_extras, work};
use tervin_core::binaries::LoginVar;
use tervin_core::requests::{self, By, Ended, Feature};

const START: &str = "scfpat_start_fixture_value";

async fn post(server: &Server, body: &Value) -> Answer {
    let method = reqwest::Method::POST;
    let feature = Feature::Scf;
    scf::request(
        feature,
        method,
        &server.base,
        "/x",
        START,
        Some(body),
        &[START],
    )
    .await
}

#[tokio::test]
async fn a_request_carries_its_body_and_the_bearer_and_the_answer_is_read_without_the_token() {
    // An echo written with an escape is the token too, once it is parsed.
    let escaped = START.replacen('s', "\\u0073", 1);
    let server = serve(move |_, _| {
        let body = format!(r#"{{"echo":"{escaped}","{START}":[1,"{START}"]}}"#);
        Act::Raw(format!(
            "HTTP/1.1 201 X\r\ncontent-length: {}\r\n\r\n{body}",
            body.len()
        ))
    });
    let sent = json!({"decision": "approve", "note": "é"});
    let Answer::Said { status, body } = post(&server, &sent).await else {
        panic!("no answer");
    };
    assert_eq!(status, 201);
    assert_eq!(body, json!({"echo": "<token>", "<token>": [1, "<token>"]}));
    let seen = server.seen();
    assert_eq!(seen.len(), 1);
    assert_eq!(seen[0].line, "POST /x HTTP/1.1");
    assert!(seen[0].head.contains(&format!("Bearer {START}")));
    assert_eq!(serde_json::from_str::<Value>(&seen[0].body).unwrap(), sent);
}

#[tokio::test]
async fn a_request_is_listed_once_with_its_size_and_neither_its_path_nor_the_token() {
    requests::list_loopback_too();
    let server = serve(|_, _| Act::Json(200, json!({"ok": true})));
    post(&server, &json!({"note": "words of a person"})).await;
    let rows: Vec<_> = requests::read()
        .requests
        .into_iter()
        .filter(|row| row.to.as_deref() == Some(server.base.as_str()))
        .collect();
    assert_eq!(rows.len(), 1, "{rows:?}");
    assert_eq!(
        (rows[0].feature, rows[0].ended),
        (Feature::Scf, Ended::Answered)
    );
    assert_eq!(rows[0].by, By::Tervin);
    assert_eq!(rows[0].sent, Some(server.seen()[0].body.len() as u64));
    assert_eq!(rows[0].received, Some(r#"{"ok":true}"#.len() as u64));
}

#[tokio::test]
async fn a_connection_cut_before_or_inside_a_success_is_unseen_and_sent_once() {
    for cut in ["", "HTTP/1.1 200 OK\r\ncontent-length: 90\r\n\r\n{\"sta"] {
        let server = serve(move |_, _| Act::Raw(cut.into()));
        let answer = post(&server, &json!({})).await;
        assert!(matches!(answer, Answer::Unseen(_)), "{cut:?}: {answer:?}");
        assert_eq!(server.seen().len(), 1, "it is never repeated: {cut:?}");
    }
}

#[tokio::test]
async fn a_server_that_is_not_there_was_sent_nothing() {
    let port = TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap();
    let gone = Server {
        base: format!("http://{port}"),
        seen: Arc::default(),
    };
    let answer = post(&gone, &json!({})).await;
    assert!(matches!(answer, Answer::NotSent(_)), "{answer:?}");
    // Checked again here, whatever the caller read the address from.
    let far = scf::request(
        Feature::Scf,
        reqwest::Method::GET,
        "http://scf.test",
        "/x",
        START,
        None,
        &[],
    )
    .await;
    assert!(matches!(far, Answer::NotSent(_)), "{far:?}");
}

#[tokio::test]
async fn a_redirect_is_not_followed_and_an_endless_answer_is_stopped() {
    let elsewhere = serve(|_, _| Act::Json(200, json!({})));
    let to = elsewhere.base.clone();
    let server = serve(move |_, _| {
        Act::Raw(format!(
            "HTTP/1.1 307 X\r\nlocation: {to}/x\r\ncontent-length: 0\r\n\r\n"
        ))
    });
    let answer = post(&server, &json!({})).await;
    assert!(
        matches!(answer, Answer::Said { status: 307, .. }),
        "{answer:?}"
    );
    assert!(elsewhere.seen().is_empty(), "the token went nowhere else");

    let flood = serve(|_, _| {
        Act::Raw(format!(
            "HTTP/1.1 200 OK\r\n\r\n{}",
            "x".repeat(scf::READ_LIMIT + 1)
        ))
    });
    let Answer::Unseen(why) = post(&flood, &json!({})).await else {
        panic!("a flood is not an answer");
    };
    assert!(why.contains("more than 4 MiB"), "{why}");
}

#[test]
fn a_refusal_is_quoted_in_each_shape_scf_writes_one() {
    let words = |detail: Value| scf::said_no(409, &json!({ "detail": detail }));
    assert_eq!(
        words(json!("already approved")),
        "SCF answered HTTP 409: already approved"
    );
    assert_eq!(
        words(json!({"error": "held_out_scenarios_undecided", "message": "Decide 2 first"})),
        "SCF answered HTTP 409: Decide 2 first"
    );
    assert_eq!(
        words(json!([{"loc": ["body", "note"], "msg": "too long"}])),
        "SCF answered HTTP 409: [\"body\",\"note\"] too long"
    );
    assert_eq!(scf::said_no(502, &Value::Null), "SCF answered HTTP 502.");
}

// ------------------------------------------------------------------ deciding

const DECIDE: &str = "scfpat_decide_fixture_value";
const GATE: &str = "11111111-2222-4333-8444-555555555555";
const FACT: &str = "99999999-2222-4333-8444-555555555555";

fn env(name: &str) -> Option<String> {
    (name == "SCF_FIXTURE_TOKEN").then(|| START.to_string())
}

fn no_login(_: &str) -> Result<LoginVar, String> {
    Ok(LoginVar::Unset)
}

/// SCF with one pending gate. `context` is read on each request, so a test can change it.
#[derive(Clone)]
struct Gate {
    kind: &'static str,
    status: &'static str,
    enforceable: bool,
    cannot_decide: Value,
    context: Arc<Mutex<Value>>,
    decision: Act,
}

fn gate() -> Gate {
    Gate {
        kind: "pr",
        status: "pending",
        enforceable: true,
        cannot_decide: Value::Null,
        context: Arc::new(Mutex::new(json!({
            "approval_id": GATE,
            "gate_type": "pr",
            "goal": "Merge the port",
            "details_missing": null,
            "available_actions": ["approve", "reject", "request_changes", "escalate"],
        }))),
        decision: Act::Json(200, resolved("approved")),
    }
}

fn resolved(status: &str) -> Value {
    json!({"approval_id": GATE, "status": status, "outcome": {"completed": true, "blocking_reasons": []}})
}

impl Gate {
    fn serve(&self) -> Server {
        let gate = self.clone();
        serve(move |line, _| {
            let row = json!({
                "id": GATE, "gate_type": gate.kind, "status": gate.status,
                "enforceable": gate.enforceable, "project_id": null,
            });
            let path = line.split(' ').nth(1).unwrap();
            if path.ends_with("/decision") {
                return gate.decision.clone();
            }
            if path.ends_with("/context") {
                return Act::Json(200, gate.context.lock().unwrap().clone());
            }
            if path.starts_with("/approvals?") {
                let mut row = row;
                row["cannot_decide"] = gate.cannot_decide.clone();
                return Act::Json(200, json!([row]));
            }
            Act::Json(200, row)
        })
    }
}

/// A window on one server, with a deciding token held for it.
struct Window {
    dir: tempfile::TempDir,
    store: Arc<block_engine::Store>,
    desk: Desk,
}

impl Window {
    fn on(server: &Server) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let store = block_engine::Store::open(&dir.path().join("tervin.sqlite3")).unwrap();
        scf::save_settings(&store, &server.base, "SCF_FIXTURE_TOKEN").unwrap();
        let desk = Desk::default();
        let shown = desk.held(&store).unwrap().digest;
        desk.hold(&store, &format!("  {DECIDE}\n"), &shown).unwrap();
        let store = Arc::new(store);
        switch(&store, dir.path(), true);
        Self { dir, store, desk }
    }

    fn may(&self) -> MayAsk {
        MayAsk::of(&self.store, self.dir.path(), SCF)
    }

    async fn open(&self) -> Result<scf::Approval, String> {
        scf::approval(&self.store, &self.may(), &self.desk, GATE, env, no_login).await
    }

    async fn press(&self, action: &str, note: Option<&str>, shown: &str) -> Result<Sent, String> {
        let note = note.map(str::to_string);
        scf::decide(
            &self.store,
            &self.may(),
            &self.desk,
            GATE,
            action,
            note,
            shown,
            env,
            no_login,
        )
        .await
    }

    fn rows(&self) -> Vec<(String, Outcome)> {
        let rows = self.store.all_runs().unwrap();
        for row in &rows {
            assert!(matches!(row.run.actor, Actor::Human));
            assert!(matches!(row.run.gate, RunGate::Ungated));
        }
        let mut rows: Vec<_> = rows
            .into_iter()
            .map(|r| (r.run.intent, r.run.outcome))
            .collect();
        rows.sort_by_key(|(intent, _)| !intent.starts_with("read"));
        rows
    }
}

fn decisions(server: &Server) -> Vec<Seen> {
    let seen = server.seen().into_iter();
    seen.filter(|s| s.line.contains("/decision")).collect()
}

#[tokio::test]
async fn an_approval_is_answered_with_the_deciding_token_and_what_the_person_wrote() {
    let server = gate().serve();
    let w = Window::on(&server);
    let read = w.open().await.unwrap();
    assert!(read.held);
    assert_eq!(read.actions, scf::ACTIONS);
    assert_eq!(read.context["goal"], "Merge the port");

    let sent = w
        .press("approve", Some("Reads right"), &read.digest)
        .await
        .unwrap();
    assert_eq!(sent.state, SentState::Recorded);
    assert_eq!(sent.words, "Approved in SCF.");
    let sent = decisions(&server);
    assert_eq!(sent.len(), 1);
    assert_eq!(
        sent[0].line,
        format!("POST /approvals/{GATE}/decision HTTP/1.1")
    );
    assert_eq!(
        serde_json::from_str::<Value>(&sent[0].body).unwrap(),
        json!({"decision": "approve", "note": "Reads right"})
    );
    for one in server.seen() {
        assert!(
            one.head.contains(&format!("Bearer {DECIDE}")),
            "{}",
            one.line
        );
    }
    let host = server.base.trim_start_matches("http://");
    let host = host.split(':').next().unwrap();
    let rows = w.rows();
    assert_eq!(rows.len(), 2);
    assert!(rows[0]
        .0
        .starts_with(&format!("read SCF approval {GATE} at {host}")));
    assert!(rows[1]
        .0
        .starts_with(&format!("approve SCF approval {GATE} at {host}")));
    assert_eq!((rows[0].1, rows[1].1), (Outcome::Ok, Outcome::Ok));
}

#[tokio::test]
async fn an_approval_that_changed_since_it_was_shown_is_not_sent() {
    let gate = gate();
    let server = gate.serve();
    let w = Window::on(&server);
    let read = w.open().await.unwrap();
    gate.context.lock().unwrap()["goal"] = json!("Merge something else");
    let why = w.press("approve", None, &read.digest).await.unwrap_err();
    assert!(why.contains("changed in SCF after it was shown"), "{why}");
    assert!(decisions(&server).is_empty());
    let last = w.rows().pop().unwrap();
    assert!(last.0.ends_with("(not sent)"), "{}", last.0);
    assert_eq!(last.1, Outcome::Failed);
}

#[tokio::test]
async fn two_presses_of_one_answer_send_one_request() {
    let server = gate().serve();
    let w = Window::on(&server);
    let read = w.open().await.unwrap();
    let (one, two) = tokio::join!(
        w.press("approve", None, &read.digest),
        w.press("approve", None, &read.digest)
    );
    assert!(one.is_ok() != two.is_ok(), "{one:?} {two:?}");
    assert_eq!(decisions(&server).len(), 1);
    // Nor is a gate answered that this window never showed.
    let unshown = Window::on(&server);
    assert!(unshown.press("approve", None, &read.digest).await.is_err());
    assert_eq!(decisions(&server).len(), 1);
}

#[tokio::test]
async fn approve_is_absent_without_details_and_only_scfs_own_actions_are_offered() {
    let mut missing = gate();
    missing.context.lock().unwrap()["details_missing"] = json!("The plan was not found.");
    let server = missing.serve();
    let w = Window::on(&server);
    let read = w.open().await.unwrap();
    assert_eq!(read.actions, ["reject", "request_changes", "escalate"]);
    let why = w.press("approve", None, &read.digest).await.unwrap_err();
    assert!(why.contains("does not offer approve"), "{why}");
    assert!(decisions(&server).is_empty());

    missing.context.lock().unwrap()["available_actions"] = json!(["reject", "delete"]);
    assert_eq!(w.open().await.unwrap().actions, ["reject"]);

    missing.cannot_decide = json!("You asked for this one.");
    let own = missing.serve();
    let w = Window::on(&own);
    let read = w.open().await.unwrap();
    assert!(read.actions.is_empty());
    assert_eq!(
        read.cannot_decide.as_deref(),
        Some("You asked for this one.")
    );

    missing.cannot_decide = Value::Null;
    missing.status = "approved";
    let done = missing.serve();
    assert!(Window::on(&done).open().await.unwrap().actions.is_empty());
}

#[tokio::test]
async fn without_a_deciding_token_an_approval_is_read_and_no_answer_is_offered() {
    let server = gate().serve();
    let w = Window::on(&server);
    w.desk.forget();
    let read = w.open().await.unwrap();
    assert!(!read.held && read.actions.is_empty());
    assert!(server.seen()[0].head.contains(&format!("Bearer {START}")));
    let why = w.press("reject", None, &read.digest).await.unwrap_err();
    assert!(why.contains("holds no deciding token"), "{why}");
    assert!(decisions(&server).is_empty());
}

#[tokio::test]
async fn a_changed_server_drops_the_deciding_token_for_good() {
    let server = gate().serve();
    let w = Window::on(&server);
    let save = |url: &str| {
        scf::save_connection(&w.store, &w.desk, url, "SCF_FIXTURE_TOKEN").unwrap();
    };
    save(&server.base);
    assert!(w.desk.holds(&w.store), "the same server keeps it");
    let shown = w.desk.held(&w.store).unwrap().digest;
    save("https://elsewhere.test");
    assert!(!w.desk.holds(&w.store));
    // A paste beside the first server's name is not kept for the second.
    let why = w.desk.hold(&w.store, DECIDE, &shown).unwrap_err();
    assert!(why.contains("elsewhere.test"), "{why}");
    assert!(!w.desk.holds(&w.store));
    save(&server.base);
    assert!(!w.desk.holds(&w.store), "going back does not bring it back");
}

#[tokio::test]
async fn an_answer_that_did_not_arrive_is_neither_approved_nor_failed() {
    let cut = Act::Raw("HTTP/1.1 200 OK\r\ncontent-length: 90\r\n\r\n{\"sta".into());
    for decision in [
        cut,
        Act::Raw(String::new()),
        Act::Json(200, json!("a page from a proxy")),
        Act::Json(503, json!({"detail": "database is locked"})),
    ] {
        let server = Gate { decision, ..gate() }.serve();
        let w = Window::on(&server);
        let read = w.open().await.unwrap();
        let sent = w.press("approve", None, &read.digest).await.unwrap();
        assert_eq!(sent.state, SentState::Unseen, "{sent:?}");
        assert!(sent
            .words
            .starts_with("Sent, and SCF's answer was not seen."));
        assert_eq!(decisions(&server).len(), 1, "never repeated");
        let last = w.rows().pop().unwrap();
        assert!(last.0.ends_with("(answer not seen)"), "{}", last.0);
        assert_eq!(last.1, Outcome::Unobserved);
    }
}

#[tokio::test]
async fn a_refusal_is_quoted_and_is_the_rows_outcome() {
    let decision = Act::Json(
        403,
        json!({"detail": format!("{DECIDE} may not decide this")}),
    );
    let server = Gate { decision, ..gate() }.serve();
    let w = Window::on(&server);
    let read = w.open().await.unwrap();
    let sent = w.press("approve", None, &read.digest).await.unwrap();
    assert_eq!(sent.state, SentState::Refused);
    assert_eq!(
        sent.words,
        "Refused. SCF answered HTTP 403: <token> may not decide this"
    );
    let last = w.rows().pop().unwrap();
    assert!(last.0.ends_with("(HTTP 403)"), "{}", last.0);
    assert_eq!(last.1, Outcome::Failed);
}

#[tokio::test]
async fn only_a_spec_gates_approval_carries_the_facts_that_were_on_the_screen() {
    let mut spec = gate();
    spec.kind = "spec";
    {
        let mut context = spec.context.lock().unwrap();
        context["gate_type"] = json!("spec");
        context["knowledge_refs"] = json!([{"fact_id": FACT, "statement": "The API is v2"}]);
    }
    let mut pr = gate();
    pr.context = Arc::new(Mutex::new(spec.context.lock().unwrap().clone()));
    pr.context.lock().unwrap()["gate_type"] = json!("pr");
    for (gate, action, carried) in [
        (&spec, "approve", Some(json!([FACT]))),
        (&spec, "reject", None),
        (&pr, "approve", None),
    ] {
        let server = gate.serve();
        let w = Window::on(&server);
        let read = w.open().await.unwrap();
        w.press(action, Some("  "), &read.digest).await.unwrap();
        let body: Value = serde_json::from_str(&decisions(&server)[0].body).unwrap();
        assert_eq!(body.get("fact_ids"), carried.as_ref());
        assert_eq!(body["note"], Value::Null, "a blank note is none");
    }
}

#[tokio::test]
async fn the_words_say_what_scf_did_and_not_more() {
    let blocked = json!({"approval_id": GATE, "status": "approved", "outcome": {"completed": false, "blocking_reasons": ["CI is red"]}});
    for (action, status, enforceable, words) in [
        (
            "approve",
            blocked,
            true,
            "Approved in SCF. SCF says: CI is red",
        ),
        (
            "approve",
            resolved("pending"),
            true,
            "Recorded in SCF. The gate is still pending.",
        ),
        (
            "escalate",
            resolved("pending"),
            true,
            "Escalated in SCF. The gate is still pending.",
        ),
        (
            "approve",
            resolved("approved"),
            false,
            "Approval recorded in SCF. SCF says it holds nothing on this kind of gate.",
        ),
    ] {
        let decision = Act::Json(200, status);
        let server = Gate {
            decision,
            enforceable,
            ..gate()
        }
        .serve();
        let w = Window::on(&server);
        let read = w.open().await.unwrap();
        let sent = w.press(action, None, &read.digest).await.unwrap();
        assert_eq!(sent.words, words);
    }
}

#[tokio::test]
async fn neither_token_reaches_the_window_or_the_database_and_the_note_is_not_kept() {
    let gate = gate();
    gate.context.lock().unwrap()["goal"] = json!(format!("echo {DECIDE} and {START}"));
    let decision = Act::Json(409, json!({"detail": format!("{DECIDE} {START}")}));
    let server = Gate { decision, ..gate }.serve();
    let w = Window::on(&server);
    let read = w.open().await.unwrap();
    let mut said = serde_json::to_string(&read).unwrap();
    let note = "words only SCF gets";
    let sent = w.press("approve", Some(note), &read.digest).await;
    said.push_str(&format!("{sent:?}"));
    said.push_str(&w.press("approve", None, "x").await.unwrap_err());
    assert!(said.contains("echo <token> and <token>"));
    let shown = w.desk.held(&w.store).unwrap().digest;
    let pasted = w
        .desk
        .hold(&w.store, &format!("{DECIDE}\nsecond line"), &shown)
        .unwrap_err();
    said.push_str(&pasted);
    // Every byte of the database: `kv`, the Ledger and anything else.
    let mut kept = Vec::new();
    for file in std::fs::read_dir(w.dir.path()).unwrap() {
        kept.extend(std::fs::read(file.unwrap().path()).unwrap());
    }
    let kept = String::from_utf8_lossy(&kept);
    assert!(kept.contains("approve SCF approval"), "the row is there");
    for secret in [DECIDE, START] {
        assert!(!said.contains(secret), "{said}");
        assert!(!kept.contains(secret));
    }
    assert!(!kept.contains(note));
}

/// The app's own desk is one for the process, so this is the one test that holds in it.
#[tokio::test]
async fn the_deciding_token_is_not_given_to_scfs_command_line_and_is_out_of_what_it_says() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let store = Arc::new(block_engine::Store::open_in_memory().unwrap());
    scf::save_settings(&store, "https://scf.test", "SCF_FIXTURE_TOKEN").unwrap();
    let held = "scfpat_held_by_the_app_itself";
    let shown = scf::desk().held(&store).unwrap().digest;
    scf::desk().hold(&store, held, &shown).unwrap();
    let cli = dir.path().join("scf-cli");
    let seen = dir.path().join("env");
    std::fs::write(
        &cli,
        format!(
            "#!/bin/sh\n(env; echo \"$@\") > '{}'\necho 'no: {held}' >&2\nexit 3\n",
            seen.display()
        ),
    )
    .unwrap();
    std::fs::set_permissions(&cli, std::fs::Permissions::from_mode(0o755)).unwrap();
    let locate = |name: &str| {
        let on = Some(dir.path().as_os_str());
        tervin_core::binaries::locate_with(name, on, Ok(std::ffi::OsStr::new("")))
    };
    switch(&store, dir.path(), true);
    let may = MayAsk::of(&store, dir.path(), SCF);
    let said = scf::read_with(&store, &may, "board", None, locate, env, no_login).await;
    scf::desk().forget();
    let said = said.unwrap_err();
    let child = std::fs::read_to_string(&seen).unwrap();
    assert!(child.contains(START), "the child was given its own token");
    assert!(!child.contains(held));
    assert!(said.contains("no: <token>"), "{said}");
}

#[test]
fn a_request_a_closed_window_left_is_recorded_as_not_seen() {
    let store = block_engine::Store::open_in_memory().unwrap();
    let left = format!("approve SCF approval {GATE} at scf.test");
    store.kv_set("scf.sending.run-1", &left).unwrap();
    scf::reconcile(&store);
    scf::reconcile(&store);
    let rows = store.all_runs().unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].run.intent, format!("{left} (answer not seen)"));
    assert_eq!(rows[0].run.outcome, Outcome::Unobserved);
}

/// The press is a person's, so what sends one is the window's own command and nothing else:
/// not `tervin ctl`, `tervin mcp`, a rule, a trigger or an agent's launch.
#[test]
fn nothing_but_the_windows_commands_answers_an_approval_or_starts_a_run() {
    let src = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let mut dirs = vec![src];
    let mut named = Vec::new();
    while let Some(dir) = dirs.pop() {
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                dirs.push(path);
            } else if path.extension().is_some_and(|e| e == "rs") {
                let text = std::fs::read_to_string(&path).unwrap();
                let file = path.file_name().unwrap().to_string_lossy().into_owned();
                let mut sends = vec!["scf_decide", "scf::decide", "scf_start", "scf::start"];
                // The runner holds and reports a lease through the same two doors, and
                // `tests/scf_runner.rs` says who may call it.
                if file != "scf_runner.rs" {
                    sends.extend(["scf::desk", "scf::request"]);
                }
                if sends.iter().any(|name| text.contains(name)) {
                    named.push(file);
                }
            }
        }
    }
    named.sort();
    assert_eq!(named, ["lib.rs", "scf.rs"]);
}

// ------------------------------------------------------------------ starting

const TASK: &str = "77777777-2222-4333-8444-555555555555";
const RUN: &str = "88888888-2222-4333-8444-555555555555";
const REMOTE: Option<&str> = Some("https://github.com/acme/widgets.git");

fn a_card(body: &str) -> work::TaskCard {
    let board = tervin_work::Store::open_in_memory().unwrap();
    let draft = serde_json::from_value(json!({"title": "Port the gate", "body": body})).unwrap();
    let criteria: Vec<work::CriterionDraft> = serde_json::from_value(
        json!([{"text": "It ports all of it"}, {"text": "No test is lost"}]),
    )
    .unwrap();
    work::file_task(&board, "/p", &draft, &criteria).unwrap()
}

impl Window {
    fn sheet(&self, card: &work::TaskCard) -> Result<scf::StartSheet, String> {
        scf::start_sheet(&self.store, &self.desk, &card.task, &card.criteria, REMOTE)
    }

    async fn start(&self, card: &work::TaskCard, shown: &str) -> Result<Sent, String> {
        let (task, criteria) = (&card.task, &card.criteria);
        scf::start(
            &self.store,
            &self.may(),
            &self.desk,
            task,
            criteria,
            REMOTE,
            TASK,
            shown,
            env,
            no_login,
        )
        .await
    }

    fn link(&self, card: &work::TaskCard) -> Option<scf::Link> {
        scf::links(&self.store).remove(card.task.id.as_str())
    }
}

#[tokio::test]
async fn what_the_start_sheet_shows_is_the_body_that_is_sent_and_nothing_else_is() {
    let accepted =
        json!({"run_id": RUN, "workflow_run_id": GATE, "task_id": TASK, "status": "pending"});
    let server = serve(move |_, _| Act::Json(202, accepted.clone()));
    let w = Window::on(&server);
    let card = a_card("Every call goes through it.");
    let sheet = w.sheet(&card).unwrap();
    assert!(server.seen().is_empty(), "a sheet sends nothing");
    assert_eq!(
        sheet.body,
        json!({
            "objective": "Port the gate",
            "description": "Every call goes through it.",
            "acceptance_criteria": [
                {"id": "AC-1", "text": "It ports all of it"},
                {"id": "AC-2", "text": "No test is lost"},
            ],
            "repo_targets": [{"repo": "acme/widgets"}],
        })
    );

    let (one, two) = tokio::join!(w.start(&card, &sheet.digest), w.start(&card, &sheet.digest));
    assert!(one.is_ok() != two.is_ok(), "{one:?} {two:?}");
    let sent = one.or(two).unwrap();
    assert_eq!(sent.state, SentState::Recorded);
    assert!(sent
        .words
        .starts_with(&format!("SCF accepted this as run {RUN}.")));
    assert!(sent.words.contains("gates come first"), "{}", sent.words);

    let seen = server.seen();
    assert_eq!(seen.len(), 1, "two presses are one request");
    assert_eq!(seen[0].line, "POST /agent/runs HTTP/1.1");
    assert!(
        seen[0].head.contains(&format!("Bearer {START}")),
        "never the deciding token"
    );
    let mut shown = sheet.body.clone();
    shown["task_id"] = json!(TASK);
    assert_eq!(serde_json::from_str::<Value>(&seen[0].body).unwrap(), shown);

    let link = w.link(&card).unwrap();
    assert_eq!(link.run_id.as_deref(), Some(RUN));
    assert_eq!(link.workflow_run_id.as_deref(), Some(GATE));
    let rows = w.rows();
    assert_eq!(rows.len(), 1);
    assert!(rows[0]
        .0
        .starts_with(&format!("start SCF run for {} at ", card.task.key)));
    assert!(
        !rows[0].0.contains("Port the gate"),
        "no text of the Task's"
    );
    scf::unlink(&w.store, &card.task.id);
    assert_eq!(w.link(&card), None);
}

#[tokio::test]
async fn a_task_edited_since_the_sheet_was_read_is_not_sent() {
    let server = serve(|_, _| Act::Json(202, json!({"run_id": RUN})));
    let w = Window::on(&server);
    let mut card = a_card("");
    let sheet = w.sheet(&card).unwrap();
    assert_eq!(sheet.body.get("description"), None);
    card.task.title = "Something else".into();
    let why = w.start(&card, &sheet.digest).await.unwrap_err();
    assert!(why.contains("changed after it was shown"), "{why}");
    let bad = scf::start(
        &w.store,
        &w.may(),
        &w.desk,
        &card.task,
        &card.criteria,
        REMOTE,
        "../approvals",
        "x",
        env,
        no_login,
    )
    .await;
    assert!(bad.unwrap_err().contains("is not an SCF id"));
    assert!(server.seen().is_empty());
}

#[tokio::test]
async fn a_refused_start_keeps_the_run_that_was_there_and_an_unseen_one_says_so() {
    let answers = [
        Act::Json(202, json!({"run_id": RUN, "workflow_run_id": null})),
        Act::Json(409, json!({"detail": "governed_run_active"})),
        Act::Raw(String::new()),
    ];
    let server = serve(move |_, before| answers[before].clone());
    let w = Window::on(&server);
    let card = a_card("");
    let mut said = Vec::new();
    let mut runs = Vec::new();
    for _ in 0..3 {
        let sheet = w.sheet(&card).unwrap();
        said.push(w.start(&card, &sheet.digest).await.unwrap());
        runs.push(w.link(&card).unwrap().run_id);
    }
    assert_eq!(said[0].words, format!("SCF accepted this as run {RUN}."));
    assert_eq!(
        said[1].words,
        "Refused. SCF answered HTTP 409: governed_run_active"
    );
    assert_eq!(said[2].state, SentState::Unseen);
    assert_eq!(
        runs,
        vec![Some(RUN.to_string()); 3],
        "the run SCF named stays"
    );
    assert!(w.link(&card).unwrap().unseen_at.is_some());
}

#[test]
fn a_project_with_no_remote_scf_could_name_has_no_sheet_and_no_credential_leaves_one() {
    let server = Server {
        base: "https://scf.test".into(),
        seen: Arc::default(),
    };
    let w = Window::on(&server);
    let card = a_card("");
    let named = |remote: Option<&str>| {
        scf::start_sheet(&w.store, &w.desk, &card.task, &card.criteria, remote)
            .map(|sheet| {
                sheet.body["repo_targets"][0]["repo"]
                    .as_str()
                    .unwrap()
                    .to_string()
            })
            .ok()
    };
    assert_eq!(named(REMOTE).as_deref(), Some("acme/widgets"));
    let with_a_login = format!("https://{START}@github.com/acme/widgets");
    assert_eq!(named(Some(&with_a_login)).as_deref(), Some("acme/widgets"));
    assert_eq!(
        named(Some("https://gitlab.test:22/a/b/c/")).as_deref(),
        Some("a/b/c")
    );
    for none in [
        None,
        Some("https://github.com/widgets"),
        Some("https://h.test/a/b?token=x"),
    ] {
        assert_eq!(named(none), None, "{none:?}");
    }
}

// ------------------------------------------------------------------ what a review found

const PAUSE: std::time::Duration = std::time::Duration::from_millis(400);

async fn soon() {
    tokio::time::sleep(PAUSE / 4).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_sheet_opened_again_while_one_is_being_sent_sends_no_second() {
    let server = serve(|_, _| {
        std::thread::sleep(PAUSE);
        Act::Json(202, json!({"run_id": RUN}))
    });
    let w = Window::on(&server);
    let card = a_card("");
    let sheet = w.sheet(&card).unwrap();
    let again = async {
        soon().await;
        let sheet = w.sheet(&card).unwrap();
        w.start(&card, &sheet.digest).await
    };
    let (one, two) = tokio::join!(w.start(&card, &sheet.digest), again);
    assert_eq!(one.unwrap().state, SentState::Recorded);
    assert!(two.unwrap_err().contains("still being sent"));
    assert_eq!(server.seen().len(), 1);
    // And once it is answered, a sheet opened again may send.
    let sheet = w.sheet(&card).unwrap();
    assert!(w.start(&card, &sheet.digest).await.is_ok());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_deciding_token_forgotten_before_the_answer_is_sent_sends_none() {
    let inner = gate();
    let server = {
        let gate = inner.serve();
        // The gate's own server, behind one that waits: the re-read is the slow part.
        let to = gate.base.clone();
        serve(move |line, before| {
            if before > 2 {
                std::thread::sleep(PAUSE / 2);
            }
            let path = line.split(' ').nth(1).unwrap().to_string();
            let mut parts = line.split(' ');
            let method = parts.next().unwrap().to_string();
            Act::Json(200, pass_on(&to, &method, &path))
        })
    };
    let w = Window::on(&server);
    let read = w.open().await.unwrap();
    let forget = async {
        soon().await;
        w.desk.forget();
    };
    let (sent, ()) = tokio::join!(w.press("approve", None, &read.digest), forget);
    let why = sent.unwrap_err();
    assert!(why.contains("Nothing was sent"), "{why}");
    assert!(decisions(&server).is_empty());
}

/// One request made again on another server, with no body, for a server standing in front.
fn pass_on(base: &str, method: &str, path: &str) -> Value {
    let mut stream = TcpStream::connect(base.trim_start_matches("http://")).unwrap();
    write!(stream, "{method} {path} HTTP/1.1\r\nhost: x\r\n\r\n").unwrap();
    let mut all = String::new();
    let _ = stream.read_to_string(&mut all);
    serde_json::from_str(all.split_once("\r\n\r\n").unwrap().1).unwrap()
}

#[tokio::test]
async fn a_success_about_something_else_is_not_this_ones_answer() {
    let mut other = resolved("approved");
    other["approval_id"] = json!(FACT);
    for said in [other, json!({"status": "ok"}), resolved("merged_maybe")] {
        let decision = Act::Json(200, said.clone());
        let server = Gate { decision, ..gate() }.serve();
        let w = Window::on(&server);
        let read = w.open().await.unwrap();
        let sent = w.press("approve", None, &read.digest).await.unwrap();
        assert_eq!(sent.state, SentState::Unseen, "{said}");
        assert_eq!(w.rows().pop().unwrap().1, Outcome::Unobserved);
    }
    for said in [
        json!({"run_id": ""}),
        json!({"run_id": "queued"}),
        json!({"run_id": RUN, "task_id": GATE}),
    ] {
        let shown = said.clone();
        let server = serve(move |_, _| Act::Json(202, said.clone()));
        let w = Window::on(&server);
        let card = a_card("");
        let sheet = w.sheet(&card).unwrap();
        let sent = w.start(&card, &sheet.digest).await.unwrap();
        assert_eq!(sent.state, SentState::Unseen, "{shown}");
        assert_eq!(w.link(&card).unwrap().run_id, None);
    }
}

#[tokio::test]
async fn a_redirect_or_a_refusal_cut_short_is_not_scfs_no() {
    for raw in [
        "HTTP/1.1 303 X\r\nlocation: /elsewhere\r\ncontent-length: 0\r\n\r\n",
        "HTTP/1.1 409 X\r\ncontent-length: 90\r\n\r\n{\"det",
    ] {
        let decision = Act::Raw(raw.into());
        let server = Gate { decision, ..gate() }.serve();
        let w = Window::on(&server);
        let read = w.open().await.unwrap();
        let sent = w.press("approve", None, &read.digest).await.unwrap();
        assert_eq!(sent.state, SentState::Unseen, "{raw}: {sent:?}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_start_on_its_way_keeps_the_run_before_it_and_brings_back_no_deleted_tasks_link() {
    let server = serve(|_, before| {
        if before > 0 {
            std::thread::sleep(PAUSE);
        }
        Act::Json(202, json!({"run_id": RUN}))
    });
    let w = Window::on(&server);
    let card = a_card("");
    let sheet = w.sheet(&card).unwrap();
    w.start(&card, &sheet.digest).await.unwrap();
    let sheet = w.sheet(&card).unwrap();
    let meanwhile = async {
        soon().await;
        let link = w.link(&card).unwrap();
        scf::unlink(&w.store, &card.task.id);
        link
    };
    let (sent, link) = tokio::join!(w.start(&card, &sheet.digest), meanwhile);
    assert_eq!(
        link.run_id.as_deref(),
        Some(RUN),
        "a window closed now loses no run"
    );
    assert!(link.unseen_at.is_some(), "and says one was asked for");
    sent.unwrap();
    assert_eq!(w.link(&card), None, "the Task was deleted");
}

#[tokio::test]
async fn a_marker_left_beside_its_own_row_adds_no_second_row() {
    let server = gate().serve();
    let w = Window::on(&server);
    let read = w.open().await.unwrap();
    w.press("approve", None, &read.digest).await.unwrap();
    let row = w.store.all_runs().unwrap().pop().unwrap().run;
    assert!(row.intent.starts_with("approve"), "{}", row.intent);
    // As `act` names it: by the id before the Ledger marks it.
    let key = format!("scf.sending.{}", row.unmarked_id());
    w.store.kv_set(&key, &row.intent).unwrap();
    scf::reconcile(&w.store);
    assert_eq!(w.store.all_runs().unwrap().len(), 2);
    assert_eq!(w.store.kv_get(&key).unwrap(), None);
}

#[tokio::test]
async fn a_cut_answer_is_not_listed_as_answered() {
    requests::list_loopback_too();
    let half = "HTTP/1.1 200 OK\r\ncontent-length: 90\r\n\r\n{\"st";
    let server = serve(move |_, _| Act::Raw(half.into()));
    post(&server, &json!({})).await;
    let rows = requests::read().requests;
    let row = rows
        .iter()
        .find(|row| row.to.as_deref() == Some(server.base.as_str()))
        .expect("no row");
    assert_eq!((row.ended, row.received), (Ended::CutOff, Some(4)));
}

/// SCF on or off for the project in `dir`, by its row.
fn switch(store: &block_engine::Store, dir: &Path, on: bool) {
    let row = match on {
        true => r#"{"v":1,"base":"all","except":[]}"#,
        false => r#"{"v":1,"base":"all","except":["service:scf"]}"#,
    };
    let folder = project_extras::folder(dir).unwrap();
    let key = format!("{}{folder}", project_extras::PREFIX);
    store.kv_set(&key, row).unwrap();
}

#[tokio::test]
async fn scf_is_sent_no_answer_and_no_start_for_a_project_it_is_off_for() {
    let server = gate().serve();
    let w = Window::on(&server);
    let read = w.open().await.unwrap();
    let card = a_card("Every call goes through it.");
    let sheet = w.sheet(&card).unwrap();
    let before = server.seen().len();
    switch(&w.store, w.dir.path(), false);
    let refused = [
        w.open().await.unwrap_err(),
        w.press("approve", None, &read.digest).await.unwrap_err(),
        w.start(&card, &sheet.digest).await.unwrap_err(),
    ];
    for why in refused {
        assert!(why.starts_with("SCF is off for this project"), "{why}");
    }
    assert_eq!(server.seen().len(), before, "SCF was asked");
    assert!(w.link(&card).is_none(), "a run that was never asked for");
}

#[tokio::test]
async fn a_start_switched_off_while_its_token_is_read_is_not_sent() {
    let server = serve(move |_, _| Act::Json(202, json!({})));
    let w = Window::on(&server);
    let card = a_card("Every call goes through it.");
    let sheet = w.sheet(&card).unwrap();
    let login = |_: &str| {
        switch(&w.store, w.dir.path(), false);
        Ok(LoginVar::Set(START.into()))
    };
    let why = scf::start(
        &w.store,
        &w.may(),
        &w.desk,
        &card.task,
        &card.criteria,
        REMOTE,
        TASK,
        &sheet.digest,
        |_| None,
        login,
    )
    .await
    .unwrap_err();
    assert!(why.starts_with("SCF is off for this project"), "{why}");
    assert!(server.seen().is_empty());
    assert!(w.link(&card).is_none(), "the card says a run was started");
}

#[tokio::test]
async fn an_approval_switched_off_while_it_is_read_is_asked_about_no_further() {
    let row = json!({"id": GATE, "gate_type": "pr", "status": "pending"});
    let server = serve(move |_, _| {
        let answer = Box::new(Act::Json(200, row.clone()));
        Act::Slow(std::time::Duration::from_millis(400), answer)
    });
    let w = Window::on(&server);
    let off = async {
        while server.seen().is_empty() {
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
        switch(&w.store, w.dir.path(), false);
    };
    let (read, ()) = tokio::join!(w.open(), off);
    let why = read.unwrap_err();
    assert!(why.starts_with("SCF is off for this project"), "{why}");
    assert_eq!(server.seen().len(), 1, "its context was asked for");
}
