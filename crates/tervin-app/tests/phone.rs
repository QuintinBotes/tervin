//! A phone may refuse, and nothing it sends allows (#929).
//!
//! Real state, the real arbiter and resolver, a real hook gate for the agent, and HTTP over a real
//! socket to the real door. The phone is a stand-in made of a real P-256 key: no real phone and no
//! Tailscale took part, and `specs/060-answer-from-phone/seen.md` says what is left to see.

mod throwaway_home;

#[path = "support/phone_stand_in.rs"]
mod stand_in;

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, TcpStream};
use std::os::unix::net::UnixStream;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use agent_runtime::claude::hooks::{start_gate, ArbiterHandler, REGISTERED_EVENTS};
use agent_runtime::runtime::{ArbiterDecision, ArbiterRequest};
use serde_json::{json, Value};
use stand_in::{Says, StandIn, PRESENT};
use tervin_app::phone::{Hands, PhoneStatus};
use tervin_app::state::AppState;
use tervin_core::thread::{AgentIdentity, Thread};
use tervin_core::{ThreadId, Tier, Timestamp};

const HOST: &str = "desk.example.ts.net";
/// Held by the default rules, and holds what a phone must never be shown.
const SECRET: &str = "hunter2-in-the-command";
const NAME: &str = "Quiet phone";
const ACTOR: &str = "paired phone “Quiet phone”";

type Held = tokio::task::JoinHandle<ArbiterDecision>;

struct Mac {
    state: Arc<AppState>,
    /// What the window was told: who refused, and whether it was all written down.
    told: Arc<Mutex<Vec<(String, bool)>>>,
    port: u16,
    runtime: tokio::runtime::Runtime,
    _home: throwaway_home::ThrowawayHome,
    /// `HOME` is the process's, and it is what names the database.
    _alone: MutexGuard<'static, ()>,
}

impl Mac {
    fn open() -> Self {
        static LOCK: Mutex<()> = Mutex::new(());
        let alone = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        let state = AppState::new().expect("could not build application state");
        let told: Arc<Mutex<Vec<(String, bool)>>> = Arc::default();
        let tell = Arc::clone(&told);
        state.phone.give(Hands::for_state(
            &state,
            Box::new(move |_, actor, whole| tell.lock().unwrap().push((actor.into(), whole))),
        ));
        let mut mac = Self {
            state,
            told,
            port: 0,
            runtime: tokio::runtime::Runtime::new().unwrap(),
            _home: home,
            _alone: alone,
        };
        assert!(mac.status().port.is_none(), "it is off until switched on");
        mac.switch(true);
        mac
    }

    fn switch(&mut self, on: bool) {
        let at = on.then(|| (HOST.to_string(), "tailscale".to_string()));
        (self.runtime.block_on(self.state.phone.switch(at))).expect("the switch did not move");
        self.port = self.status().port.unwrap_or(self.port);
    }

    fn status(&self) -> PhoneStatus {
        self.state.phone.status(tervin_core::now()).unwrap()
    }

    /// An agent asks to run something, and waits. Its Thread's title and folder are secrets too.
    fn ask(&self) -> Held {
        let mut thread = Thread::new(
            AgentIdentity::new("claude-code", "Claude Code", Tier::Structured),
            "/tmp/folder-of-a-secret-client",
            "title from a first prompt",
        );
        thread.git_branch = Some("branch-with-a-name".into());
        self.state.store.upsert_thread(&thread).unwrap();
        let before = self.pending();
        let arbiter = self.state.arbiter().expect("no arbiter");
        let asked = self.runtime.spawn(async move {
            let input = json!({ "command": format!("rm -rf build/{SECRET}") });
            arbiter
                .decide(ArbiterRequest {
                    thread_id: &thread.id,
                    runtime_id: "claude-code",
                    tool_name: "Bash",
                    input: &input,
                    files: &[],
                    cwd: "/tmp/folder-of-a-secret-client",
                    wait: None,
                    answering: tervin_core::Answering::Policy,
                    call_id: None,
                })
                .await
        });
        self.until(|| self.pending() > before && self.state.holds.is_waiting(&self.newest()));
        asked
    }

    fn pending(&self) -> usize {
        self.state.rules.pending_requests().len()
    }

    fn newest(&self) -> tervin_core::RequestId {
        let pending = self.state.rules.pending_requests();
        (pending.iter().max_by_key(|r| r.created_at))
            .map(|r| r.id.clone())
            .expect("nothing is held")
    }

    fn until(&self, done: impl Fn() -> bool) {
        let end = Instant::now() + Duration::from_secs(10);
        while !done() {
            assert!(Instant::now() < end, "it never came");
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    fn heard(&self, asked: Held) -> ArbiterDecision {
        self.runtime
            .block_on(async { tokio::time::timeout(Duration::from_secs(10), asked).await })
            .expect("the agent was never answered")
            .unwrap()
    }

    /// One request as Tailscale hands it on, with the header lines given.
    fn send(&self, first: &str, headers: &[&str], body: &str) -> (u16, String) {
        let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, self.port)).unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(20)))
            .unwrap();
        let head = headers.join("\r\n");
        write!(
            stream,
            "{first} HTTP/1.1\r\n{head}\r\nContent-Length: {}\r\n\r\n{body}",
            body.len()
        )
        .unwrap();
        let mut said = String::new();
        stream.read_to_string(&mut said).unwrap();
        let status = said.split(' ').nth(1).unwrap().parse().unwrap();
        let body = said.split_once("\r\n\r\n").unwrap().1.to_string();
        (status, body)
    }

    fn act(&self, act: Value) -> (u16, Value) {
        let host = format!("Host: {HOST}");
        let origin = format!("Origin: https://{HOST}");
        let login = "Tailscale-User-Login: person@example.com";
        let (status, body) = self.send("POST /act", &[&host, &origin, login], &act.to_string());
        (status, serde_json::from_str(&body).unwrap())
    }

    fn ok(&self, act: Value) -> Value {
        let (status, said) = self.act(act.clone());
        assert_eq!(status, 200, "{act} was answered {said}");
        said
    }

    fn no(&self, act: Value) -> String {
        let (status, said) = self.act(act.clone());
        assert_ne!(status, 200, "{act} was answered {said}");
        said["error"].as_str().unwrap().to_string()
    }

    /// The code, the passkey, and nothing said at the Mac yet.
    fn knock(&self, phone: &StandIn) {
        self.state.phone.pair(tervin_core::now()).unwrap();
        let code = self.status().code.expect("no code is shown");
        let start = self.ok(json!({ "act": "pair_start", "code": code }));
        let says = Says::right("create", HOST, start["challenge"].as_str().unwrap());
        self.ok(json!({ "act": "pair_finish", "name": NAME, "made": phone.make(&says) }));
    }

    fn paired(&self) -> StandIn {
        let phone = StandIn::new();
        self.knock(&phone);
        let asking = self.status().asking.expect("nobody is asked");
        (self.state.phone)
            .yours(&asking.id, true, tervin_core::now())
            .unwrap();
        phone
    }

    fn sign_in(&self, phone: &StandIn) -> String {
        let start = self.ok(json!({ "act": "sign_in_start" }));
        let answer = phone.answer(&right(&start));
        let done = self.ok(json!({ "act": "sign_in_finish", "answer": answer }));
        done["session"].as_str().unwrap().to_string()
    }

    fn rows(&self, session: &str) -> Vec<Value> {
        let listed = self.ok(json!({ "act": "list", "session": session }));
        listed["rows"].as_array().unwrap().clone()
    }

    /// The challenge for refusing `row`, and the right answer to it.
    fn refusing(&self, session: &str, row: &Value) -> Says {
        right(
            &self.ok(
                json!({ "act": "refuse_start", "session": session, "request": row["request"] }),
            ),
        )
    }

    fn audit(&self) -> Vec<block_engine::AuditRecord> {
        assert!(self.state.recorder.settle(Duration::from_secs(60)));
        let mut rows = self.state.store.recent_audit(100).unwrap();
        rows.reverse();
        rows
    }
}

fn right(start: &Value) -> Says {
    Says::right("get", HOST, start["challenge"].as_str().unwrap())
}

fn finish(session: &str, answer: Value) -> Value {
    json!({ "act": "refuse_finish", "session": session, "answer": answer })
}

fn later(seconds: i64) -> Timestamp {
    Timestamp::from_timestamp(tervin_core::now().timestamp() + seconds, 0).unwrap()
}

#[test]
fn a_phones_row_never_carries_a_command_a_reason_a_title_or_a_path() {
    let mac = Mac::open();
    let phone = mac.paired();
    let _asked = mac.ask();
    let session = mac.sign_in(&phone);
    let held = mac.state.rules.pending_requests().remove(0);
    assert!(held.action.contains(SECRET), "there is something to leak");

    let listed = mac
        .ok(json!({ "act": "list", "session": session }))
        .to_string();
    for secret in [
        SECRET,
        "rm -rf",
        "secret-client",
        "first prompt",
        "branch-with",
        held.reason.as_str(),
        held.id.as_str(),
        held.thread_id.as_ref().unwrap().as_str(),
    ] {
        assert!(!listed.contains(secret), "{secret:?} is in {listed}");
    }
    let row = mac.rows(&session).remove(0);
    let keys: Vec<_> = row.as_object().unwrap().keys().cloned().collect();
    let mut allowed = [
        "request", "name", "program", "kind", "risk", "since", "until",
    ];
    allowed.sort_unstable();
    let mut keys = keys;
    keys.sort_unstable();
    assert_eq!(keys, allowed);
    assert_eq!(row["name"], "Thread 1");
    assert_eq!(row["program"], "Claude Code");
    assert_eq!(row["kind"], "command");
}

/// Every act there is, right in all but asking for a grant in each word Tervin knows for one, with
/// a phone that is paired, signed in and verified.
#[test]
fn nothing_a_phone_can_send_allows_a_request() {
    let mac = Mac::open();
    let phone = mac.paired();
    let asked = mac.ask();
    let id = mac.newest();
    let session = mac.sign_in(&phone);
    let row = mac.rows(&session).remove(0);

    let grants = [
        json!({ "outcome": "approve", "scope": "once" }),
        json!({ "outcome": { "outcome": "approve", "scope": "once" } }),
        json!({ "outcome": "allow_once" }),
        json!({ "outcome": "edit_and_run", "command": "ls" }),
        json!({ "allow": true }),
        json!({ "decision": "approved" }),
        json!({ "result": "refused" }),
    ];
    for grant in &grants {
        let with = |mut act: Value| {
            let more = grant.as_object().unwrap().clone();
            act.as_object_mut().unwrap().extend(more);
            act
        };
        mac.no(with(json!({ "act": "sign_in_start" })));
        mac.no(with(json!({ "act": "list", "session": session })));
        mac.no(with(
            json!({ "act": "refuse_start", "session": session, "request": row["request"] }),
        ));
        let answer = phone.answer(&mac.refusing(&session, &row));
        mac.no(with(finish(&session, answer.clone())));
        let mut inside = answer;
        inside
            .as_object_mut()
            .unwrap()
            .extend(grant.as_object().unwrap().clone());
        mac.no(finish(&session, inside));
    }
    for act in [
        "approve",
        "approve_finish",
        "allow",
        "allow_once",
        "answer",
        "resolve",
        "rules_resolve",
        "edit_and_run",
        "grant",
        "stop",
    ] {
        let answer = phone.answer(&mac.refusing(&session, &row));
        mac.no(json!({ "act": act, "session": session, "request": id, "answer": answer }));
        let (status, _) = mac.send(
            &format!("POST /{act}"),
            &[&format!("Host: {HOST}"), &format!("Origin: https://{HOST}")],
            "{}",
        );
        assert_eq!(status, 404);
    }
    assert!(!asked.is_finished(), "it is still waiting");
    assert_eq!(mac.newest(), id);

    // The one thing it can do to a request.
    let answer = phone.answer(&mac.refusing(&session, &row));
    assert_eq!(
        mac.ok(finish(&session, answer)),
        json!({ "result": "refused" })
    );
    assert!(matches!(mac.heard(asked), ArbiterDecision::Deny { .. }));
    let decided: Vec<_> = (mac.audit().into_iter())
        .filter(|row| row.phase == "decided")
        .filter_map(|row| row.decision)
        .collect();
    assert_eq!(
        decided,
        ["held", "denied"],
        "and no row says anything was allowed"
    );
}

/// The agent is a shell script that asks its hook and runs its command unless it is refused, as a
/// runtime does.
#[test]
fn a_refusal_from_a_phone_reaches_the_agent_and_the_command_does_not_run() {
    let mac = Mac::open();
    let phone = mac.paired();
    let dir = tempfile::tempdir().unwrap();
    let build = dir.path().join("build");
    std::fs::create_dir(&build).unwrap();
    let thread = ThreadId::new();
    let handler = ArbiterHandler::new(mac.state.arbiter().expect("no arbiter"), thread)
        .holding(Duration::from_secs(60));
    let gate = mac
        .runtime
        .block_on(start_gate(
            dir.path(),
            &ThreadId::new(),
            std::path::Path::new("/Apps/Tervin"),
            Arc::new(handler),
            true,
            REGISTERED_EVENTS,
        ))
        .unwrap();
    let command = format!("rm -rf {}", build.display());
    let reply = std::thread::scope(|scope| {
        let agent = scope.spawn(|| {
            let mut stream = UnixStream::connect(gate.socket_path()).unwrap();
            let call = json!({
                "hook_event_name": "PreToolUse",
                "tool_name": "Bash",
                "tool_input": { "command": command },
                "cwd": dir.path(),
                "tool_use_id": "toolu_1",
            });
            writeln!(stream, "{call}").unwrap();
            let mut reply = String::new();
            BufReader::new(&stream).read_line(&mut reply).unwrap();
            let reply: Value = serde_json::from_str(&reply).unwrap();
            if reply["exit_code"] == 0 {
                let ran = std::process::Command::new("/bin/sh")
                    .args(["-c", &command])
                    .status();
                assert!(ran.unwrap().success());
            }
            reply
        });
        mac.until(|| mac.pending() == 1);
        let session = mac.sign_in(&phone);
        let row = mac.rows(&session).remove(0);
        assert!(
            row["until"].is_string(),
            "a hook stops waiting, and the row says when"
        );
        let answer = phone.answer(&mac.refusing(&session, &row));
        assert_eq!(
            mac.ok(finish(&session, answer)),
            json!({ "result": "refused" })
        );
        agent.join().unwrap()
    });
    assert_eq!(reply["exit_code"], 2, "{reply}");
    assert!(reply.to_string().contains("paired phone"), "{reply}");
    assert!(build.is_dir(), "the refused command ran");

    assert_eq!(*mac.told.lock().unwrap(), [(ACTOR.to_string(), true)]);
    let rows = mac.audit();
    let mine: Vec<_> = rows
        .iter()
        .filter(|row| row.actor == ACTOR && row.phase != "completed")
        .map(|row| (row.phase.as_str(), row.decision.as_deref()))
        .collect();
    assert_eq!(mine, [("requested", None), ("decided", Some("denied"))]);
}

#[test]
fn a_refusal_stands_when_it_cannot_be_written_down_and_the_mac_is_told() {
    let mac = Mac::open();
    let phone = mac.paired();
    let asked = mac.ask();
    let session = mac.sign_in(&phone);
    let row = mac.rows(&session).remove(0);
    rusqlite::Connection::open(tervin_core::paths::workspace_db())
        .unwrap()
        .execute_batch(
            "CREATE TRIGGER full BEFORE INSERT ON audit
             BEGIN SELECT RAISE(ABORT, 'no room'); END",
        )
        .unwrap();
    let answer = phone.answer(&mac.refusing(&session, &row));
    assert_eq!(
        mac.ok(finish(&session, answer)),
        json!({ "result": "refused" })
    );
    assert!(matches!(mac.heard(asked), ArbiterDecision::Deny { .. }));
    assert_eq!(*mac.told.lock().unwrap(), [(ACTOR.to_string(), false)]);
}

#[test]
fn a_request_answered_at_the_mac_first_is_not_said_to_be_refused() {
    let mac = Mac::open();
    let phone = mac.paired();
    let asked = mac.ask();
    let session = mac.sign_in(&phone);
    let row = mac.rows(&session).remove(0);
    let says = mac.refusing(&session, &row);
    let approve = rules_engine::ApprovalOutcome::Approve {
        scope: rules_engine::ApprovalScope::Once,
    };
    let id = mac.newest();
    tervin_app::commands::resolve_request(&mac.state, id.as_str(), approve, "user");
    assert!(matches!(mac.heard(asked), ArbiterDecision::Allow));

    let said = mac.ok(finish(&session, phone.answer(&says)));
    assert_eq!(said, json!({ "result": "gone" }));
    assert!(mac.told.lock().unwrap().is_empty());
    assert!(mac.rows(&session).is_empty());
}

#[test]
fn the_phone_door_is_on_loopback_and_closes_with_its_switch() {
    let mut mac = Mac::open();
    let port = mac.port;
    let listening = |address: std::net::IpAddr| TcpStream::connect((address, port)).is_ok();
    assert!(listening(Ipv4Addr::LOCALHOST.into()));
    // Every other address of this Mac, a tailnet's among them where there is one.
    let found = std::process::Command::new("/sbin/ifconfig").output();
    let found = found
        .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
        .unwrap_or_default();
    for address in found
        .lines()
        .filter_map(|line| {
            line.trim()
                .strip_prefix("inet ")?
                .split(' ')
                .next()?
                .parse()
                .ok()
        })
        .filter(|address: &Ipv4Addr| !address.is_loopback())
    {
        assert!(!listening(address.into()), "{address} answers too");
    }

    mac.switch(false);
    assert!(
        !listening(Ipv4Addr::LOCALHOST.into()),
        "it is off and still listens"
    );
    assert!(mac.status().line.is_none());
    // The same port again, because the person's `tailscale serve` names it.
    mac.switch(true);
    assert_eq!(mac.port, port);
    assert_eq!(
        mac.status().line,
        Some(format!("tailscale serve --bg {port}"))
    );

    // Taken by something else at a launch, it is said and no other port is taken quietly.
    mac.switch(false);
    let row = mac
        .state
        .store
        .kv_get(tervin_app::phone::KEY)
        .unwrap()
        .unwrap();
    let on = row.replace("\"on\":false", "\"on\":true");
    mac.state.store.kv_set(tervin_app::phone::KEY, &on).unwrap();
    let taken = std::net::TcpListener::bind((Ipv4Addr::LOCALHOST, port)).unwrap();
    mac.runtime.block_on(mac.state.phone.resume());
    let status = mac.status();
    assert!(status.port.is_none());
    assert!(status.problem.unwrap().contains(&port.to_string()));
    drop(taken);
    mac.runtime.block_on(mac.state.phone.resume());
    assert_eq!(mac.status().port, Some(port), "a launch opens it again");
}

#[test]
fn an_answer_for_one_request_never_refuses_another() {
    let mac = Mac::open();
    let phone = mac.paired();
    let (first, second) = (mac.ask(), mac.ask());
    let session = mac.sign_in(&phone);
    let rows = mac.rows(&session);
    assert_eq!(rows.len(), 2);
    let mut answer = finish(&session, phone.answer(&mac.refusing(&session, &rows[0])));

    // It cannot be said to be about the other,
    answer["request"] = rows[1]["request"].clone();
    mac.no(answer.clone());
    assert_eq!(mac.pending(), 2);
    // nor does a sign-in's answer refuse, or a refusal's sign in.
    let start = mac.ok(json!({ "act": "sign_in_start" }));
    mac.no(finish(&session, phone.answer(&right(&start))));
    let spare = phone.answer(&mac.refusing(&session, &rows[1]));
    mac.no(json!({ "act": "sign_in_finish", "answer": spare }));
    assert_eq!(mac.pending(), 2);

    // As it was made, it refuses the one it was made for.
    answer.as_object_mut().unwrap().remove("request");
    assert_eq!(mac.ok(answer), json!({ "result": "refused" }));
    let left = mac.rows(&session);
    assert_eq!(left, [rows[1].clone()], "the other still waits, as it was");
    assert_eq!(
        usize::from(first.is_finished()) + usize::from(second.is_finished()),
        1
    );
}

#[test]
fn an_answer_without_the_person_verified_is_refused() {
    let mac = Mac::open();
    let phone = mac.paired();
    let _asked = mac.ask();
    let mut start = right(&mac.ok(json!({ "act": "sign_in_start" })));
    start.flags = PRESENT;
    mac.no(json!({ "act": "sign_in_finish", "answer": phone.answer(&start) }));

    let session = mac.sign_in(&phone);
    let row = mac.rows(&session).remove(0);
    let mut says = mac.refusing(&session, &row);
    says.flags = PRESENT;
    mac.no(finish(&session, phone.answer(&says)));
    // Another passkey, verified, is not this phone's.
    let says = mac.refusing(&session, &row);
    mac.no(finish(&session, StandIn::new().answer(&says)));
    assert_eq!(mac.pending(), 1);
}

#[test]
fn a_used_answer_is_refused() {
    let mac = Mac::open();
    let phone = mac.paired();
    let start = right(&mac.ok(json!({ "act": "sign_in_start" })));
    let answer = phone.answer(&start);
    let act = json!({ "act": "sign_in_finish", "answer": answer });
    mac.ok(act.clone());
    mac.no(act);
    // One that failed is used as well: the right answer after it is late.
    let start = right(&mac.ok(json!({ "act": "sign_in_start" })));
    let mut wrong = start.clone();
    wrong.flags = 0;
    mac.no(json!({ "act": "sign_in_finish", "answer": phone.answer(&wrong) }));
    mac.no(json!({ "act": "sign_in_finish", "answer": phone.answer(&start) }));
}

#[test]
fn a_phone_is_paired_only_after_the_mac_says_yes() {
    let mac = Mac::open();
    let phone = StandIn::new();
    mac.no(json!({ "act": "pair_start", "code": "00000000" }));
    mac.knock(&phone);
    mac.no(json!({ "act": "sign_in_start" }));
    let asking = mac.status().asking.unwrap();
    assert_eq!(asking.name, NAME);
    assert_eq!(asking.login.as_deref(), Some("person@example.com"));
    // Not theirs.
    let now = tervin_core::now();
    mac.state.phone.yours(&asking.id, false, now).unwrap();
    assert!(mac.status().phone.is_none());
    mac.no(json!({ "act": "sign_in_start" }));

    // A yes is about the phone that was on the screen, not the one that came after it.
    mac.knock(&phone);
    let shown = mac.status().asking.unwrap().id;
    mac.knock(&StandIn::new());
    assert!(mac.state.phone.yours(&shown, true, now).is_err());
    assert!(mac.status().phone.is_none());

    let phone = mac.paired();
    assert_eq!(mac.status().phone.unwrap().name, NAME);
    assert!(
        mac.status().phone.unwrap().seen_at.is_none(),
        "it has not signed in"
    );
    mac.sign_in(&phone);
    assert!(mac.status().phone.unwrap().seen_at.is_some());
    assert!(mac.state.phone.pair(now).is_err(), "one phone at a time");
}

#[test]
fn a_code_is_good_for_one_use_two_minutes_and_five_tries() {
    let mac = Mac::open();
    let pair = |now| mac.state.phone.pair(now).unwrap();
    let code = || mac.status().code.unwrap();
    let start = |code: &str| json!({ "act": "pair_start", "code": code });

    pair(tervin_core::now());
    let used = code();
    mac.ok(start(&format!("{} {}", &used[..4], &used[4..])));
    mac.no(start(&used));

    pair(later(-121));
    assert!(mac.status().code.is_none(), "an old code is not shown");

    pair(tervin_core::now());
    let right = code();
    let wrong = if right == "00000000" {
        "00000001"
    } else {
        "00000000"
    };
    for _ in 0..4 {
        mac.no(start(wrong));
    }
    assert!(mac.no(start(wrong)).contains("pairing ended"));
    mac.no(start(&right));
    assert!(mac.status().port.is_some(), "the door itself stays open");
}

#[test]
fn a_forgotten_phones_open_session_ends_at_once() {
    let mac = Mac::open();
    let phone = mac.paired();
    let _asked = mac.ask();
    let session = mac.sign_in(&phone);
    let row = mac.rows(&session).remove(0);
    let answer = phone.answer(&mac.refusing(&session, &row));
    let spare = right(&mac.ok(json!({ "act": "sign_in_start" })));

    mac.state.phone.forget().unwrap();
    mac.no(json!({ "act": "list", "session": session }));
    mac.no(finish(&session, answer));
    mac.no(json!({ "act": "sign_in_finish", "answer": phone.answer(&spare) }));
    mac.no(json!({ "act": "sign_in_start" }));
    assert_eq!(mac.pending(), 1);

    // Pairing another gives the old one nothing back.
    let other = mac.paired();
    mac.no(json!({ "act": "list", "session": session }));
    let start = right(&mac.ok(json!({ "act": "sign_in_start" })));
    mac.no(json!({ "act": "sign_in_finish", "answer": phone.answer(&start) }));
    mac.sign_in(&other);
}

/// Forgotten in another Tervin on the same database, or where the record could not be written.
#[test]
fn a_phone_forgotten_elsewhere_or_unwritten_is_shut_out_too() {
    let mac = Mac::open();
    let phone = mac.paired();
    let session = mac.sign_in(&phone);
    let store = Arc::clone(&mac.state.store);
    let other = tervin_app::phone::Phone::new(store);
    other.forget().unwrap();
    mac.no(json!({ "act": "list", "session": session }));

    let phone = mac.paired();
    let session = mac.sign_in(&phone);
    rusqlite::Connection::open(tervin_core::paths::workspace_db())
        .unwrap()
        .execute_batch(
            "CREATE TRIGGER full BEFORE UPDATE ON kv
             BEGIN SELECT RAISE(ABORT, 'no room'); END",
        )
        .unwrap();
    let why = mac.state.phone.forget().unwrap_err();
    assert!(why.contains("could not write"), "{why}");
    mac.no(json!({ "act": "list", "session": session }));
    mac.no(json!({ "act": "sign_in_start" }));
    // Still there to press Forget on, and the press that is written down ends it.
    let shown = mac.status().phone.expect("nothing is left to forget");
    assert!(shown.ended.unwrap().contains("Press Forget again"));
    other_connection()
        .execute_batch("DROP TRIGGER full;")
        .unwrap();
    mac.state.phone.forget().unwrap();
    assert!(mac.status().phone.is_none());
}

fn other_connection() -> rusqlite::Connection {
    rusqlite::Connection::open(tervin_core::paths::workspace_db()).unwrap()
}

/// The recorder waits on another process's write, and holds the one connection while it does.
#[test]
fn a_refusal_reaches_the_agent_while_another_process_holds_the_database() {
    let mac = Mac::open();
    let phone = mac.paired();
    let asked = mac.ask();
    let session = mac.sign_in(&phone);
    let row = mac.rows(&session).remove(0);
    let answer = phone.answer(&mac.refusing(&session, &row));
    assert!(mac.state.recorder.settle(Duration::from_secs(10)));

    let other = other_connection();
    other.execute_batch("BEGIN IMMEDIATE").unwrap();
    mac.state.recorder.queue(|rows| {
        rows.audit(tervin_app::recorder::audit_row(
            None,
            "user",
            "a row that waits",
            "completed",
            None,
        ));
    });
    std::thread::sleep(Duration::from_millis(200));
    let from = Instant::now();
    std::thread::scope(|scope| {
        let pressed = scope.spawn(|| mac.ok(finish(&session, answer)));
        let told = mac.heard(asked);
        // SQLite's own wait is five seconds.
        assert!(from.elapsed() < Duration::from_secs(3), "{told:?}");
        assert!(matches!(told, ArbiterDecision::Deny { .. }));
        drop(other);
        assert_eq!(pressed.join().unwrap(), json!({ "result": "refused" }));
    });
}

/// The end of a hold can fall between Tervin's look and its denial, and the phone is told.
#[test]
fn a_denial_the_agent_did_not_wait_for_is_not_said_to_be_heard() {
    let mac = Mac::open();
    let phone = mac.paired();
    let _asked = mac.ask();
    let session = mac.sign_in(&phone);
    let row = mac.rows(&session).remove(0);
    let says = mac.refusing(&session, &row);
    let id = mac.newest();
    assert!(mac.state.holds.stop_waiting(&id));
    // Seen before the denial, nothing is done at all.
    assert!(mac.rows(&session).is_empty());
    let said = mac.ok(finish(&session, phone.answer(&says)));
    assert_eq!(said, json!({ "result": "gone" }));
    assert_eq!(mac.pending(), 1);
    let mut heard = true;
    let deny = rules_engine::ApprovalOutcome::Deny { reason: None };
    tervin_app::commands::resolve_told(&mac.state, id.as_str(), deny, "user", &mut heard);
    assert!(!heard);
}

/// A phone whose passkey counts: a copy of it that lags behind is not taken.
#[test]
fn a_counter_that_does_not_go_up_is_refused() {
    let mac = Mac::open();
    let phone = mac.paired();
    let sign_in = |count| {
        let mut says = right(&mac.ok(json!({ "act": "sign_in_start" })));
        says.count = count;
        mac.act(json!({ "act": "sign_in_finish", "answer": phone.answer(&says) }))
            .0
    };
    assert_eq!(sign_in(5), 200);
    assert_eq!(sign_in(5), 403);
    assert_eq!(sign_in(6), 200);
    let row = mac
        .state
        .store
        .kv_get(tervin_app::phone::KEY)
        .unwrap()
        .unwrap();
    assert!(row.contains("\"count\":6"), "it outlives Tervin: {row}");
}

#[test]
fn a_session_a_challenge_and_a_pairing_each_end_in_their_time() {
    let mac = Mac::open();
    let phone = mac.paired();
    let _asked = mac.ask();
    let session = mac.sign_in(&phone);
    let row = mac.rows(&session).remove(0);
    let act = |act: Value, now| {
        let act = serde_json::from_value(act).unwrap();
        mac.state.phone.act(act, None, now)
    };
    let list = json!({ "act": "list", "session": session });
    assert!(act(list.clone(), later(9 * 60)).is_ok());
    assert!(act(list.clone(), later(10 * 60 + 1)).is_err());
    assert!(act(list, later(-60)).is_err(), "a clock set back ends it");

    let answer = phone.answer(&mac.refusing(&session, &row));
    assert!(act(finish(&session, answer), later(61)).is_err());
    assert_eq!(mac.pending(), 1);

    let start = json!({ "act": "sign_in_start" });
    let days = |n: i64| later(n * 24 * 60 * 60);
    assert!(act(start.clone(), days(29)).is_ok());
    assert!(act(start, days(31)).unwrap_err().contains("30 days"));
    let shown = mac.state.phone.status(days(31)).unwrap().phone.unwrap();
    assert!(shown.ended.is_some());
}

#[test]
fn a_page_from_another_origin_is_refused() {
    let mac = Mac::open();
    mac.paired();
    let act = json!({ "act": "sign_in_start" }).to_string();
    let host = format!("Host: {HOST}");
    let origin = format!("Origin: https://{HOST}");
    assert_eq!(mac.send("POST /act", &[&host, &origin], &act).0, 200);
    for headers in [
        vec![host.as_str(), "Origin: https://evil.example"],
        vec![host.as_str(), "Origin: http://desk.example.ts.net"],
        vec![host.as_str(), "Origin: null"],
        vec![host.as_str(), &origin, "Origin: https://evil.example"],
        vec![host.as_str()],
        // A name an attacker points at 127.0.0.1, and the port itself.
        vec!["Host: evil.example", &origin],
        vec!["Host: 127.0.0.1", &origin],
        vec![&host, "Host: evil.example", &origin],
        vec!["X: y", &origin],
    ] {
        let (status, said) = mac.send("POST /act", &headers, &act);
        assert_eq!(status, 403, "{headers:?} was answered {said}");
        assert!(!said.contains("challenge"));
    }
    assert_eq!(mac.send("GET /", &["Host: localhost"], "").0, 403);

    // The page itself: nothing from elsewhere, and in nobody's frame.
    let (status, page) = mac.send("GET /", &[&host], "");
    assert_eq!(status, 200);
    for file in ["GET /page.js", "GET /page.css"] {
        let (status, text) = mac.send(file, &[&host], "");
        assert_eq!(status, 200);
        assert!(!text.contains("http"), "{file} names an address");
    }
    assert!(!page.contains("http"), "the page names an address");
    let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, mac.port)).unwrap();
    write!(stream, "GET / HTTP/1.1\r\n{host}\r\n\r\n").unwrap();
    let mut whole = String::new();
    stream.read_to_string(&mut whole).unwrap();
    for policy in ["default-src 'none'", "frame-ancestors 'none'", "no-store"] {
        assert!(whole.contains(policy), "{whole}");
    }
}

#[test]
fn wrong_answers_close_the_door_until_the_mac_opens_it() {
    let mut mac = Mac::open();
    let phone = mac.paired();
    let session = mac.sign_in(&phone);
    let wrong = || {
        let start = right(&mac.ok(json!({ "act": "sign_in_start" })));
        mac.no(json!({ "act": "sign_in_finish", "answer": StandIn::new().answer(&start) }))
    };
    for _ in 0..4 {
        wrong();
    }
    // One to a challenge Tervin never made holds nothing to be right or wrong about.
    let made_up = Says::right("get", HOST, "bWFkZS11cA");
    mac.no(json!({ "act": "sign_in_finish", "answer": phone.answer(&made_up) }));
    assert!(mac.status().on);

    assert!(wrong().contains("closed itself"), "the fifth says so");
    mac.until(|| TcpStream::connect((Ipv4Addr::LOCALHOST, mac.port)).is_err());
    let status = mac.status();
    assert!(!status.on);
    assert!(status.problem.unwrap().contains("closed itself"));
    // Not opened by a launch: it is the person's to open.
    mac.runtime.block_on(mac.state.phone.resume());
    assert!(mac.status().port.is_none());

    mac.switch(true);
    assert!(mac.status().problem.is_none());
    mac.no(json!({ "act": "list", "session": session }));
    mac.sign_in(&phone);
}

/// The key that opens a port and names a phone is no window setting's to write.
#[test]
fn what_is_kept_about_a_phone_holds_no_secret() {
    let mac = Mac::open();
    let phone = mac.paired();
    let session = mac.sign_in(&phone);
    let row = mac
        .state
        .store
        .kv_get(tervin_app::phone::KEY)
        .unwrap()
        .unwrap();
    assert!(!row.contains(&session));
    let kept: Value = serde_json::from_str(&row).unwrap();
    let mut keys: Vec<_> = kept["phone"].as_object().unwrap().keys().collect();
    keys.sort_unstable();
    assert_eq!(
        keys,
        [
            "count",
            "host",
            "id",
            "key",
            "name",
            "paired_at",
            "seen_at",
            "syncs"
        ]
    );
}
