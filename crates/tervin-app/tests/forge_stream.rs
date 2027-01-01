//! Spec 042, US2: one SCF run followed as a Thread, against a hand-written HTTP/1.1 server on
//! `127.0.0.1` writing real chunked `text/event-stream`, as SCF's `run_events.py` does, into a
//! real store. Nothing here reaches a real SCF server.

use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tervin_app::project_extras::{
    self,
    services::{MayAsk, SCF},
};
use tervin_app::scf::{self, Drawn, End, Timing};
use tervin_core::thread::Thread;
use tervin_core::{EventPayload, ThreadState};
use tokio::sync::Notify;

const TOKEN: &str = "scfpat_stream_fixture_value";
const RUN: &str = "6f1c2a8e-run";

/// What one connection does once its request is read.
#[derive(Clone)]
enum Act {
    /// One chunk of the stream.
    Send(String),
    Pause(Duration),
    /// End the chunked body properly: the server closed the stream.
    Close,
    /// Drop the socket mid-body: the connection failed.
    Cut,
    /// Answer with this status and no stream.
    Status(u16),
}

struct Server {
    base: String,
    requests: Arc<Mutex<Vec<String>>>,
}

/// Serve `connections` in order, one per request; a request past the last is refused.
fn serve(connections: Vec<Vec<Act>>) -> Server {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let requests = Arc::new(Mutex::new(Vec::new()));
    let seen = requests.clone();
    std::thread::spawn(move || {
        let mut script = connections.into_iter();
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { return };
            seen.lock().unwrap().push(read_request(&stream));
            let Some(acts) = script.next() else {
                let _ = stream
                    .write_all(b"HTTP/1.1 503 Service Unavailable\r\ncontent-length: 0\r\n\r\n");
                continue;
            };
            std::thread::spawn(move || play(&mut stream, acts));
        }
    });
    Server { base, requests }
}

fn read_request(stream: &TcpStream) -> String {
    let mut reader = BufReader::new(stream.try_clone().unwrap());
    let mut text = String::new();
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
            return text;
        }
        text.push_str(&line);
    }
}

fn play(stream: &mut TcpStream, acts: Vec<Act>) {
    if let Some(Act::Status(code)) = acts.first() {
        let _ = write!(stream, "HTTP/1.1 {code} No\r\ncontent-length: 0\r\n\r\n");
        return;
    }
    let _ = stream.write_all(
        b"HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\ntransfer-encoding: chunked\r\n\r\n",
    );
    for act in acts {
        match act {
            Act::Send(text) => {
                let _ = write!(stream, "{:x}\r\n{text}\r\n", text.len());
                let _ = stream.flush();
            }
            Act::Pause(d) => std::thread::sleep(d),
            Act::Close => {
                let _ = stream.write_all(b"0\r\n\r\n");
                return;
            }
            Act::Cut => {
                let _ = write!(stream, "40\r\npartial");
                let _ = stream.shutdown(std::net::Shutdown::Both);
                return;
            }
            Act::Status(_) => {}
        }
    }
    // Held open until the test is done with it.
    std::thread::sleep(Duration::from_secs(30));
}

/// One SCF message, as `run_events.py` writes it.
fn event(seq: u64, kind: &str, enforcement: &str, summary: &str) -> Act {
    let data = serde_json::json!({
        "run_id": RUN, "seq": seq, "type": kind, "ts": "2026-12-17T09:41:00Z",
        "summary": summary, "enforcement": enforcement, "payload": {"n": seq},
        "observed_by": "forge", "recorded_at": "2026-12-17T09:41:00Z",
        "enforceable": enforcement == "gated",
    });
    Act::Send(format!("id: {seq}\nevent: {kind}\ndata: {data}\n\n"))
}

fn done(seq: u64) -> Act {
    event(seq, "thread.completed", "observed", "run finished")
}

const QUICK: Timing = Timing {
    first_retry: Duration::from_millis(20),
    longest_retry: Duration::from_millis(80),
    silence: Duration::from_secs(5),
};

/// Pressed in no project, which no switch is kept for.
fn anywhere(store: &Arc<block_engine::Store>) -> MayAsk {
    MayAsk::of(store, Path::new("/"), SCF)
}

struct Followed {
    end: End,
    thread: Thread,
    drawn: Vec<String>,
    store: Arc<block_engine::Store>,
    _dir: tempfile::TempDir,
}

impl Followed {
    fn events(&self) -> Vec<tervin_core::TervinEvent> {
        self.store.thread_events(&self.thread.id, 1000).unwrap()
    }
    fn summaries(&self) -> Vec<String> {
        self.events().into_iter().map(|e| e.summary).collect()
    }
    fn scf_seqs(&self) -> Vec<u64> {
        self.events()
            .iter()
            .filter_map(|e| e.raw.as_ref())
            .filter_map(|raw| self.store.raw_payload(&raw.pointer).unwrap())
            .filter_map(|body| {
                let raw: serde_json::Value = serde_json::from_str(&body).ok()?;
                raw["id"].as_str()?.parse().ok()
            })
            .collect()
    }
}

/// Follow `RUN` at `server` until the run ends, or until `stop_after` and then stop.
async fn follow(server: &Server, timing: Timing, stop_after: Option<Duration>) -> Followed {
    follow_as(server, timing, stop_after, &|| Ok(TOKEN.to_string())).await
}

/// [`follow`], with the token read by `token` at each connection.
async fn follow_as(
    server: &Server,
    timing: Timing,
    stop_after: Option<Duration>,
    token: &(dyn Fn() -> Result<String, String> + Send + Sync),
) -> Followed {
    let dir = tempfile::tempdir().unwrap();
    let store = Arc::new(block_engine::Store::open(&dir.path().join("tervin.sqlite3")).unwrap());
    let mut thread = Thread::new(scf::identity(), "/", "SCF run");
    store.upsert_thread(&thread).unwrap();
    let drawn = Arc::new(Mutex::new(Vec::new()));
    let sink = drawn.clone();
    let draw = move |d: Drawn| {
        let text = match d {
            Drawn::Thread(t) => serde_json::to_string(&t).unwrap(),
            Drawn::Event(e) | Drawn::Unstored(e) => serde_json::to_string(&e).unwrap(),
        };
        sink.lock().unwrap().push(text);
    };
    let stop = Arc::new(Notify::new());
    if let Some(after) = stop_after {
        let stop = stop.clone();
        tokio::spawn(async move {
            tokio::time::sleep(after).await;
            stop.notify_one();
        });
    }
    let end = tokio::time::timeout(
        Duration::from_secs(20),
        scf::follow_with(
            &store,
            &server.base,
            RUN,
            token,
            &mut thread,
            timing,
            &stop,
            &draw,
        ),
    )
    .await
    .expect("the follow ended");
    let drawn = drawn.lock().unwrap().clone();
    Followed {
        end,
        thread,
        drawn,
        store,
        _dir: dir,
    }
}

#[tokio::test]
async fn a_gated_forge_event_is_drawn_gated_by_forge_and_tervins_enforceable_is_false() {
    let server = serve(vec![vec![
        event(1, "tool.requested", "observed", "git push origin main"),
        event(2, "permission.denied", "gated", "push to main refused"),
        done(3),
    ]]);
    let f = follow(&server, QUICK, None).await;
    assert_eq!(f.end, End::Ended(ThreadState::Completed));
    let said = f.summaries();
    assert!(
        said.contains(&"observed by SCF: git push origin main".to_string()),
        "{said:?}"
    );
    assert!(
        said.contains(&"gated by SCF: push to main refused".to_string()),
        "{said:?}"
    );
    for e in f.events() {
        let stored = serde_json::to_string(&e.payload).unwrap();
        assert!(!stored.contains("\"enforceable\":true"), "SC-002: {stored}");
        assert!(!stored.contains("\"interceptable\":true"), "{stored}");
        assert!(
            !stored.contains("\"authority\":\"tervin"),
            "never Tervin's decision: {stored}"
        );
    }
}

#[tokio::test]
async fn a_reconnect_sends_last_event_id_and_draws_no_event_twice() {
    let server = serve(vec![
        vec![
            event(1, "agent.message", "observed", "one"),
            event(2, "agent.message", "observed", "two"),
            Act::Close,
        ],
        // A server that replays from the start anyway.
        vec![
            event(1, "agent.message", "observed", "one"),
            event(2, "agent.message", "observed", "two"),
            event(3, "agent.message", "observed", "three"),
            done(4),
        ],
    ]);
    let f = follow(&server, QUICK, None).await;
    let requests = server.requests.lock().unwrap().clone();
    assert_eq!(requests.len(), 2);
    assert!(
        !requests[0].to_ascii_lowercase().contains("last-event-id"),
        "{}",
        requests[0]
    );
    assert!(
        requests[1]
            .to_ascii_lowercase()
            .contains("last-event-id: 2\r\n"),
        "{}",
        requests[1]
    );
    assert_eq!(f.scf_seqs(), vec![1, 2, 3, 4]);
}

#[tokio::test]
async fn a_stream_cut_at_every_event_boundary_draws_each_seq_exactly_once() {
    // Connection k replays 1..=k and closes; the last ends the run.
    let mut connections: Vec<Vec<Act>> = (1..=5)
        .map(|k| {
            let mut acts: Vec<Act> = (1..=k)
                .map(|n| event(n, "agent.message", "observed", "m"))
                .collect();
            acts.push(Act::Close);
            acts
        })
        .collect();
    connections.push(
        (1..=5)
            .map(|n| event(n, "agent.message", "observed", "m"))
            .chain([done(6)])
            .collect(),
    );
    let server = serve(connections);
    let f = follow(&server, QUICK, None).await;
    assert_eq!(f.scf_seqs(), vec![1, 2, 3, 4, 5, 6], "SC-003");
}

#[tokio::test]
async fn a_gap_in_seq_is_said_and_not_filled() {
    let server = serve(vec![vec![
        event(6, "agent.message", "observed", "six"),
        event(8, "agent.message", "observed", "eight"),
        done(9),
    ]]);
    let f = follow(&server, QUICK, None).await;
    assert!(f
        .summaries()
        .contains(&"SCF sent no event 7. This Thread may be incomplete.".to_string()));
    assert_eq!(f.scf_seqs(), vec![6, 8, 9], "nothing is invented for 7");
}

#[tokio::test]
async fn an_event_type_tervin_does_not_know_becomes_runtime_unclassified_with_its_payload() {
    let server = serve(vec![vec![
        event(1, "forge.novelty", "observed", "something new"),
        done(2),
    ]]);
    let f = follow(&server, QUICK, None).await;
    let novel = f
        .events()
        .into_iter()
        .find(|e| matches!(&e.payload, EventPayload::RuntimeUnclassified { source_type } if source_type == "forge.novelty"))
        .expect("kept, as unclassified");
    let raw = f
        .store
        .raw_payload(&novel.raw.unwrap().pointer)
        .unwrap()
        .unwrap();
    assert!(
        raw.contains("something new") && raw.contains("\\\"n\\\":1"),
        "{raw}"
    );
}

#[tokio::test]
async fn a_stream_that_closes_without_a_terminal_event_says_the_end_was_not_observed() {
    let server = serve(vec![vec![
        event(1, "agent.message", "observed", "one"),
        Act::Close,
    ]]);
    let f = follow(&server, QUICK, Some(Duration::from_millis(400))).await;
    assert_eq!(f.end, End::Stopped);
    assert!(
        f.summaries()
            .iter()
            .any(|s| s.contains("the end was not observed")),
        "{:?}",
        f.summaries()
    );
    assert!(!matches!(
        f.thread.state,
        ThreadState::Completed | ThreadState::Failed
    ));
}

#[tokio::test]
async fn a_lost_connection_says_the_run_may_still_be_going_and_never_failed() {
    let server = serve(vec![vec![
        event(1, "agent.message", "observed", "one"),
        Act::Cut,
    ]]);
    let f = follow(&server, QUICK, Some(Duration::from_millis(400))).await;
    let lost = f
        .summaries()
        .into_iter()
        .find(|s| s.starts_with("Tervin lost the stream at "));
    assert!(lost.is_some_and(|s| s.ends_with(". The run may still be going in SCF.")));
    assert_eq!(f.thread.state, ThreadState::Disconnected);
    assert!(f.events().iter().all(|e| !matches!(
        e.payload,
        EventPayload::ThreadFailed { .. } | EventPayload::ThreadCompleted { .. }
    )));
}

#[tokio::test]
async fn after_a_terminal_event_there_is_no_reconnect() {
    let server = serve(vec![
        vec![done(1), Act::Close],
        vec![event(2, "agent.message", "observed", "late")],
    ]);
    let f = follow(&server, QUICK, None).await;
    assert_eq!(f.end, End::Ended(ThreadState::Completed));
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert_eq!(server.requests.lock().unwrap().len(), 1);
}

#[tokio::test]
async fn forty_five_seconds_without_a_keepalive_marks_the_stream_silent_and_keeps_it_open() {
    let timing = Timing {
        silence: Duration::from_millis(150),
        ..QUICK
    };
    let server = serve(vec![vec![
        event(1, "agent.message", "observed", "one"),
        Act::Pause(Duration::from_millis(500)),
        done(2),
    ]]);
    let f = follow(&server, timing, None).await;
    assert!(
        f.summaries()
            .iter()
            .any(|s| s.contains("not even a keepalive")),
        "{:?}",
        f.summaries()
    );
    assert_eq!(
        f.end,
        End::Ended(ThreadState::Completed),
        "the same stream went on"
    );
    assert_eq!(server.requests.lock().unwrap().len(), 1);
}

#[tokio::test]
async fn a_run_scf_does_not_have_for_this_token_is_said() {
    let server = serve(vec![vec![Act::Status(404)]]);
    let f = follow(&server, QUICK, None).await;
    assert_eq!(
        f.end,
        End::Refused(format!(
            "SCF has no events of a run {RUN} for this token. A run held at SCF's gates has none \
             until they pass."
        ))
    );
}

#[tokio::test]
async fn nothing_but_the_run_id_last_event_id_and_the_token_is_sent() {
    let server = serve(vec![
        vec![event(1, "agent.message", "observed", "one"), Act::Close],
        vec![done(2)],
    ]);
    follow(&server, QUICK, None).await;
    for request in server.requests.lock().unwrap().iter() {
        let mut lines = request.lines();
        assert_eq!(
            lines.next(),
            Some(format!("GET /agent/runs/{RUN}/events HTTP/1.1").as_str())
        );
        for header in lines {
            let name = header.split(':').next().unwrap().to_ascii_lowercase();
            assert!(
                ["host", "accept", "authorization", "last-event-id"].contains(&name.as_str()),
                "sent {header:?}"
            );
            if name == "authorization" {
                assert_eq!(header, format!("authorization: Bearer {TOKEN}"));
            }
        }
    }
}

#[tokio::test]
async fn the_token_is_in_no_thread_event_no_ledger_row_and_no_ipc_payload() {
    let server = serve(vec![vec![
        event(1, "agent.message", "observed", "one"),
        done(2),
    ]]);
    let f = follow(&server, QUICK, None).await;
    for drawn in &f.drawn {
        assert!(!drawn.contains(TOKEN), "IPC payload: {drawn}");
    }
    for e in f.events() {
        assert!(!serde_json::to_string(&e).unwrap().contains(TOKEN));
        if let Some(raw) = e.raw {
            assert!(!f
                .store
                .raw_payload(&raw.pointer)
                .unwrap()
                .unwrap_or_default()
                .contains(TOKEN));
        }
    }
    for sealed in f.store.all_runs().unwrap() {
        assert!(!serde_json::to_string(&sealed.run).unwrap().contains(TOKEN));
    }
}

#[tokio::test]
async fn a_drawn_event_the_store_refused_is_said_to_be_the_only_copy() {
    // Spec 037 US9: the window leaves old events out of memory because the store has them, so
    // it has to be told of one the store does not have.
    let server = serve(vec![vec![
        event(1, "agent.message", "observed", "kept"),
        event(2, "agent.message", "observed", "lost"),
        done(3),
    ]]);
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("tervin.sqlite3");
    let store = Arc::new(block_engine::Store::open(&path).unwrap());
    rusqlite::Connection::open(&path)
        .unwrap()
        .execute_batch(
            "CREATE TRIGGER refuse_lost BEFORE INSERT ON events WHEN NEW.summary LIKE '%lost%'
             BEGIN SELECT RAISE(ABORT, 'the disk is full'); END;",
        )
        .unwrap();
    let mut thread = Thread::new(scf::identity(), "/", "SCF run");
    store.upsert_thread(&thread).unwrap();
    let seen = Arc::new(Mutex::new((Vec::new(), Vec::new())));
    let sink = seen.clone();
    let end = tokio::time::timeout(
        Duration::from_secs(20),
        scf::follow_with(
            &store,
            &server.base,
            RUN,
            &|| Ok(TOKEN.to_string()),
            &mut thread,
            QUICK,
            &Arc::new(Notify::new()),
            &move |d: Drawn| match d {
                Drawn::Event(e) => sink.lock().unwrap().0.push(e.id),
                Drawn::Unstored(e) => sink.lock().unwrap().1.push((e.id, e.summary)),
                Drawn::Thread(_) => {}
            },
        ),
    )
    .await
    .expect("the follow ended");
    assert_eq!(end, End::Ended(ThreadState::Completed));
    let (drawn, unstored) = seen.lock().unwrap().clone();
    assert_eq!(unstored.len(), 1, "{unstored:?}");
    assert!(unstored[0].1.contains("lost"), "{unstored:?}");
    assert!(drawn.contains(&unstored[0].0), "it was drawn as well");
}

#[tokio::test]
async fn a_follow_is_one_ledger_run_by_the_person_with_no_token_in_it() {
    let server = serve(vec![vec![
        event(1, "agent.message", "observed", "one"),
        done(2),
    ]]);
    let dir = tempfile::tempdir().unwrap();
    let store = Arc::new(block_engine::Store::open(&dir.path().join("tervin.sqlite3")).unwrap());
    scf::save_settings(&store, &server.base, "SCF_STREAM_TOKEN").unwrap();
    let drawn = Arc::new(Mutex::new(Vec::<String>::new()));
    let sink = drawn.clone();
    let thread = scf::follow(
        store.clone(),
        anywhere(&store),
        RUN,
        QUICK,
        |name| (name == "SCF_STREAM_TOKEN").then(|| TOKEN.to_string()),
        |_| Ok(tervin_core::binaries::LoginVar::Unset),
        Arc::new(move |d: Drawn| {
            let text = match d {
                Drawn::Thread(t) => serde_json::to_string(&t).unwrap(),
                Drawn::Event(e) | Drawn::Unstored(e) => serde_json::to_string(&e).unwrap(),
            };
            sink.lock().unwrap().push(text);
        }),
    )
    .expect("a follow");
    let mut runs = Vec::new();
    for _ in 0..100 {
        runs = store.all_runs().unwrap();
        if !runs.is_empty() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert_eq!(runs.len(), 1, "one follow, one row");
    let run = &runs[0].run;
    assert_eq!(run.actor, block_engine::run::Actor::Human);
    assert_eq!(run.gate, block_engine::run::Gate::Ungated);
    assert_eq!(run.outcome, block_engine::run::Outcome::Ok);
    assert_eq!(run.thread_id.as_ref(), Some(&thread.id));
    assert!(
        run.intent
            .starts_with(&format!("follow SCF run {RUN} at 127.0.0.1:")),
        "{}",
        run.intent
    );
    assert!(!serde_json::to_string(run).unwrap().contains(TOKEN));
    for text in drawn.lock().unwrap().iter() {
        assert!(!text.contains(TOKEN), "{text}");
    }
    assert!(!scf::unfollow(RUN), "an ended follow is no longer listed");
}

#[tokio::test]
async fn stopping_a_follow_by_its_thread_leaves_the_run_in_scf_and_says_so() {
    let server = serve(vec![vec![event(1, "agent.message", "observed", "one")]]);
    let dir = tempfile::tempdir().unwrap();
    let store = Arc::new(block_engine::Store::open(&dir.path().join("tervin.sqlite3")).unwrap());
    scf::save_settings(&store, &server.base, "SCF_STREAM_TOKEN").unwrap();
    let run = "held-open-run";
    let thread = scf::follow(
        store.clone(),
        anywhere(&store),
        run,
        QUICK,
        |name| (name == "SCF_STREAM_TOKEN").then(|| TOKEN.to_string()),
        |_| Ok(tervin_core::binaries::LoginVar::Unset),
        Arc::new(|_: Drawn| {}),
    )
    .expect("a follow");
    assert!(
        scf::follow(
            store.clone(),
            anywhere(&store),
            run,
            QUICK,
            |_| Some(TOKEN.into()),
            |_| Ok(tervin_core::binaries::LoginVar::Unset),
            Arc::new(|_: Drawn| {})
        )
        .is_err(),
        "one follow per run"
    );
    tokio::time::sleep(Duration::from_millis(150)).await;
    assert!(scf::unfollow(thread.id.as_str()));
    let mut runs = Vec::new();
    for _ in 0..100 {
        runs = store.all_runs().unwrap();
        if !runs.is_empty() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert_eq!(runs[0].run.outcome, block_engine::run::Outcome::Interrupted);
    let said: Vec<String> = store
        .thread_events(&thread.id, 100)
        .unwrap()
        .into_iter()
        .map(|e| e.summary)
        .collect();
    assert!(
        said.iter()
            .any(|s| s.starts_with("Tervin stopped following at ")
                && s.ends_with("The run may still be going in SCF.")),
        "{said:?}"
    );
    let stored = store
        .list_threads(10)
        .unwrap()
        .into_iter()
        .find(|t| t.id == thread.id)
        .unwrap();
    assert_eq!(
        stored.state,
        ThreadState::Disconnected,
        "never completed or failed on Tervin's word"
    );
}

#[tokio::test]
async fn a_token_scf_echoes_in_an_event_is_taken_out_before_it_is_stored_or_drawn() {
    let server = serve(vec![vec![
        event(1, "agent.message", "observed", &format!("echo {TOKEN}")),
        done(2),
    ]]);
    let f = follow(&server, QUICK, None).await;
    for drawn in &f.drawn {
        assert!(!drawn.contains(TOKEN), "IPC payload: {drawn}");
    }
    for e in f.events() {
        assert!(!serde_json::to_string(&e).unwrap().contains(TOKEN), "{e:?}");
        if let Some(raw) = e.raw {
            let body = f
                .store
                .raw_payload(&raw.pointer)
                .unwrap()
                .unwrap_or_default();
            assert!(!body.contains(TOKEN), "{body}");
        }
    }
}

#[tokio::test]
async fn each_connection_reads_the_token_again() {
    let server = serve(vec![
        vec![event(1, "agent.message", "observed", "one"), Act::Cut],
        vec![done(2)],
    ]);
    let reads = Arc::new(Mutex::new(0));
    let counted = reads.clone();
    let token = move || {
        let mut n = counted.lock().unwrap();
        *n += 1;
        Ok(format!("rotated-token-{n}"))
    };
    let f = follow_as(&server, QUICK, None, &token).await;
    assert_eq!(f.end, End::Ended(ThreadState::Completed));
    let requests = server.requests.lock().unwrap();
    assert!(
        requests[0].contains("Bearer rotated-token-1"),
        "{}",
        requests[0]
    );
    assert!(
        requests[1].contains("Bearer rotated-token-2"),
        "{}",
        requests[1]
    );
}

#[tokio::test]
async fn a_connected_follow_is_drawn_as_working_and_never_under_finished() {
    let server = serve(vec![vec![event(1, "agent.message", "observed", "one")]]);
    let f = follow(&server, QUICK, Some(Duration::from_millis(300))).await;
    assert_eq!(f.end, End::Stopped);
    assert!(
        f.events().iter().any(|e| matches!(
            e.payload,
            EventPayload::ThreadState {
                state: ThreadState::WaitingForExternalTool
            }
        )),
        "{:?}",
        f.summaries()
    );
}

#[tokio::test]
async fn a_follow_the_window_closed_on_is_recorded_unobserved_at_the_next_start() {
    let server = serve(vec![vec![event(1, "agent.message", "observed", "one")]]);
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("tervin.sqlite3");
    let store = Arc::new(block_engine::Store::open(&path).unwrap());
    scf::save_settings(&store, &server.base, "SCF_STREAM_TOKEN").unwrap();
    let run = "closed-window-run";
    let thread = scf::follow(
        store.clone(),
        anywhere(&store),
        run,
        QUICK,
        |_| Some(TOKEN.into()),
        |_| Ok(tervin_core::binaries::LoginVar::Unset),
        Arc::new(|_: Drawn| {}),
    )
    .expect("a follow");
    tokio::time::sleep(Duration::from_millis(150)).await;

    // The next start opens the same file; the follow above never wrote its row.
    let next = block_engine::Store::open(&path).unwrap();
    assert!(next.all_runs().unwrap().is_empty());
    scf::reconcile(&next);
    let runs = next.all_runs().unwrap();
    assert_eq!(runs.len(), 1, "one row for the follow the window missed");
    let row = &runs[0].run;
    assert_eq!(row.outcome, block_engine::run::Outcome::Unobserved);
    assert_eq!(row.actor, block_engine::run::Actor::Human);
    assert_eq!(row.thread_id.as_ref(), Some(&thread.id));
    assert!(
        row.intent.starts_with(&format!("follow SCF run {run} at ")),
        "{}",
        row.intent
    );
    scf::reconcile(&next);
    assert_eq!(next.all_runs().unwrap().len(), 1, "reconciled once");
    scf::unfollow(run);
}

#[tokio::test]
async fn a_token_echoed_with_an_escape_is_taken_out_of_an_event_too() {
    let escaped = TOKEN.replacen('s', "\\u0073", 1);
    let Act::Send(echo) = event(1, "agent.message", "observed", "ECHO") else {
        unreachable!()
    };
    let echo = Act::Send(echo.replace("ECHO", &escaped));
    let server = serve(vec![vec![echo, done(2)]]);
    let f = follow(&server, QUICK, None).await;
    for drawn in &f.drawn {
        assert!(!drawn.contains(TOKEN), "IPC payload: {drawn}");
    }
    assert!(f.drawn.iter().any(|drawn| drawn.contains("<token>")));
}

#[tokio::test]
async fn a_tasks_run_is_not_asked_for_on_another_server_than_its_own() {
    let server = serve(vec![vec![done(1)]]);
    let store = Arc::new(block_engine::Store::open_in_memory().unwrap());
    scf::save_settings(&store, &server.base, "SCF_STREAM_TOKEN").unwrap();
    let link = serde_json::json!({
        "server": "https://first.test", "scf_task_id": "t", "run_id": "run-of-the-first",
        "workflow_run_id": null, "at": "2026-12-24T09:00:00Z",
    });
    store.kv_set("scf.run.tk-1", &link.to_string()).unwrap();
    let refused = scf::follow(
        store.clone(),
        anywhere(&store),
        "run-of-the-first",
        QUICK,
        |_| Some(TOKEN.into()),
        |_| Ok(tervin_core::binaries::LoginVar::Unset),
        Arc::new(|_: Drawn| {}),
    );
    let why = refused.unwrap_err();
    assert!(why.contains("first.test"), "{why}");
    assert!(server.requests.lock().unwrap().is_empty());
}

#[tokio::test]
async fn a_follow_stops_when_scf_is_switched_off_for_its_project_and_none_starts() {
    let server = serve(vec![vec![event(1, "agent.message", "observed", "one")]]);
    let dir = tempfile::tempdir().unwrap();
    let [ours, theirs] = ["ours", "theirs"].map(|name| {
        let at = dir.path().join(name);
        std::fs::create_dir(&at).unwrap();
        at
    });
    let store = Arc::new(block_engine::Store::open(&dir.path().join("tervin.sqlite3")).unwrap());
    let board = tervin_work::Store::open(&dir.path().join("board.sqlite3")).unwrap();
    scf::save_settings(&store, &server.base, "SCF_STREAM_TOKEN").unwrap();
    let switch = |root: &Path, on: bool| {
        let shown = project_extras::folder(root).unwrap();
        project_extras::set(&store, &board, root, &shown, SCF, on).unwrap();
    };
    switch(&ours, true);
    switch(&theirs, true);
    let follow = |run: &str| {
        scf::follow(
            store.clone(),
            MayAsk::of(&store, &ours, SCF),
            run,
            QUICK,
            |_| Some(TOKEN.into()),
            |_| Ok(tervin_core::binaries::LoginVar::Unset),
            Arc::new(|_: Drawn| {}),
        )
    };
    follow("switched-off-run").expect("a follow");
    tokio::time::sleep(Duration::from_millis(150)).await;
    switch(&theirs, false);
    tokio::time::sleep(Duration::from_millis(150)).await;
    assert!(store.all_runs().unwrap().is_empty(), "another project's");

    switch(&ours, false);
    let mut runs = Vec::new();
    for _ in 0..100 {
        runs = store.all_runs().unwrap();
        if !runs.is_empty() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert_eq!(runs[0].run.outcome, block_engine::run::Outcome::Interrupted);

    let asked = server.requests.lock().unwrap().len();
    let why = follow("another-run").unwrap_err();
    assert!(why.starts_with("SCF is off for this project"), "{why}");
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert_eq!(server.requests.lock().unwrap().len(), asked);
}
