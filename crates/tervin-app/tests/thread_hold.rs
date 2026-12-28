//! The process that holds an agent's pipes while no Tervin is open (issue #911, spec 056).
//!
//! The real `tervin` binary holds real programs over real pipes, and this test process is the
//! Tervin that comes and goes. The agents here are shell scripts, because the holder reads
//! nothing an agent says; `tests/codex_app_server.rs` in `agent-runtime` is where one speaks.

#![cfg(target_os = "macos")]

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use agent_runtime::hold::{self, End, Hold, Link, Now, Piece, Taken};
use serde_json::{json, Value};
use tempfile::TempDir;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{UnixListener, UnixStream};
use tokio::sync::mpsc;
use tokio::time::{sleep, timeout};

const SOON: Duration = Duration::from_secs(15);

struct Held {
    dir: TempDir,
    hold: Hold,
}

impl Held {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let hold = Hold {
            tervin: PathBuf::from(env!("CARGO_BIN_EXE_tervin")),
            client: std::env::current_exe().unwrap(),
            build: "this build".into(),
            socket: dir.path().join("a.sock"),
            unattended: hold::UNATTENDED,
            reads: None,
            recorded: None,
        };
        Self { dir, hold }
    }

    fn path(&self, name: &str) -> PathBuf {
        self.dir.path().join(name)
    }

    /// Start a held `sh` running `script`, whose `$1` is this test's own folder.
    async fn start(&self, script: &str) {
        let dir = self.dir.path().to_str().unwrap();
        let args = ["-c", script, "sh", dir].map(String::from);
        hold::start(&self.hold, &[], dir, "/bin/sh", &args)
            .await
            .unwrap();
    }

    async fn take(&self) -> Taken {
        hold::take(&self.hold).await.unwrap()
    }
}

impl Drop for Held {
    /// A test that failed leaves nothing running: the socket is where its holder is.
    fn drop(&mut self) {
        let hold = self.hold.clone();
        let _ = std::thread::spawn(move || {
            let runtime = tokio::runtime::Runtime::new().unwrap();
            let _ = runtime.block_on(hold::stop_unowned(&hold));
        })
        .join();
    }
}

/// Read output into `said`, which ends at the offset it is as long as, until `until` holds.
async fn read(taken: &mut Taken, said: &mut Vec<u8>, until: impl Fn(&[u8]) -> bool) {
    while !until(said) {
        let piece = timeout(SOON, taken.pieces.recv()).await;
        match piece.expect("the agent went quiet") {
            Some(Piece::Out { offset, bytes, .. }) => {
                assert_eq!(offset, said.len() as u64, "a gap, or bytes sent twice");
                said.extend(bytes);
            }
            Some(_) => {}
            None => return,
        }
    }
}

async fn ended(link: &Link) -> hold::Ended {
    match timeout(SOON, link.ended()).await.expect("no ending came") {
        End::Exited(ended) => ended,
        End::Lost => panic!("the holder went and said nothing of the agent"),
    }
}

async fn until(what: &str, mut holds: impl FnMut() -> bool) {
    let deadline = Instant::now() + SOON;
    while !holds() {
        assert!(Instant::now() < deadline, "waited too long for {what}");
        sleep(Duration::from_millis(20)).await;
    }
}

fn runs(pid: u32) -> bool {
    hold::Process::read(pid).is_ok()
}

#[tokio::test]
async fn every_line_an_agent_prints_across_a_detach_is_delivered_once_and_in_order() {
    let held = Held::new();
    held.start("i=0; while [ $i -lt 4000 ]; do i=$((i+1)); echo \"line $i\"; done; read go")
        .await;
    let mut said = Vec::new();
    // Handed over in the middle of a line each time, and what came after is sent again.
    for round in 1..=3 {
        let mut taken = held.take().await;
        assert_eq!(taken.through, said.len() as u64);
        read(&mut taken, &mut said, |said| said.len() > round * 1000).await;
        said.truncate(round * 1000 - 3);
        let state = json!({ "round": round });
        taken.link.done(said.len() as u64 - 100);
        taken.link.detach(said.len() as u64, state).await.unwrap();
    }
    let mut taken = held.take().await;
    assert_eq!(taken.state, json!({ "round": 3 }));
    read(&mut taken, &mut said, |said| said.ends_with(b"line 4000\n")).await;
    let want: String = (1..=4000).map(|i| format!("line {i}\n")).collect();
    assert_eq!(String::from_utf8(said).unwrap(), want);
}

#[tokio::test]
async fn a_connection_that_ends_without_a_detach_ends_the_agent() {
    let held = Held::new();
    held.start("while :; do sleep 1; done").await;
    let taken = held.take().await;
    let agent = taken.link.agent.clone();
    assert_eq!(agent.now(), Now::Running);
    drop(taken);
    until("the agent to end", || agent.now() == Now::Gone).await;
    until("the holder to leave", || !held.hold.socket.exists()).await;
}

#[tokio::test]
async fn a_held_agent_that_prints_past_the_bound_is_paused_and_loses_nothing() {
    const PRINTED: usize = 80 * 1024 * 1024;
    let held = Held::new();
    held.start(&format!(
        "read go; yes 0123456789abcde | head -c {PRINTED}; touch \"$1/printed\"; read end"
    ))
    .await;
    let taken = held.take().await;
    taken.link.write("go\n".into()).await.unwrap();
    taken.link.detach(0, Value::Null).await.unwrap();
    // Longer than the whole of it takes when nothing pauses it.
    sleep(Duration::from_secs(2)).await;
    assert!(!held.path("printed").exists(), "it was never paused");
    let mut taken = held.take().await;
    let mut said = Vec::new();
    while said.len() < PRINTED {
        let end = said.len() + 1024 * 1024;
        read(&mut taken, &mut said, |s| s.len() >= end.min(PRINTED)).await;
        taken.link.done(said.len() as u64);
    }
    assert_eq!(said.len(), PRINTED);
    assert!(said.chunks(16).all(|line| line == b"0123456789abcde\n"));
    until("it to go on", || held.path("printed").exists()).await;
}

#[tokio::test]
async fn an_owner_is_caught_up_only_once_what_was_still_in_the_pipe_is_sent() {
    // What the holder keeps, exactly, and then something it has no room to read.
    const KEPT: usize = 64 * 1024 * 1024;
    let held = Held::new();
    held.start(&format!(
        "yes 0123456789abcde | head -c {KEPT}; echo in the pipe; read end"
    ))
    .await;
    let taken = held.take().await;
    taken.link.detach(0, Value::Null).await.unwrap();
    sleep(Duration::from_secs(2)).await;
    let mut taken = held.take().await;
    let (mut len, mut last) = (0, Vec::new());
    loop {
        match timeout(SOON, taken.pieces.recv()).await.unwrap().unwrap() {
            Piece::Out { bytes, .. } => {
                len += bytes.len();
                taken.link.done(len as u64);
                last = bytes;
            }
            Piece::CaughtUp => break,
            Piece::Err(_) => {}
        }
    }
    assert_eq!(len, KEPT + "in the pipe\n".len());
    assert!(last.ends_with(b"in the pipe\n"));
}

#[tokio::test]
async fn a_line_still_on_its_way_to_the_agent_holds_up_the_hand_over() {
    let held = Held::new();
    held.start("while :; do sleep 1; done").await;
    let taken = held.take().await;
    let (link, agent) = (taken.link.clone(), taken.link.agent.clone());
    let write = tokio::spawn(async move { link.write("x".repeat(1024 * 1024)).await });
    sleep(Duration::from_millis(300)).await;
    let detach = taken.link.detach(0, Value::Null);
    assert!(timeout(Duration::from_secs(1), detach).await.is_err());
    let (_, welcome) = hold::look(&held.hold).await.unwrap();
    assert_eq!(welcome.owned_by, Some(std::process::id()));
    // Its owner gives up and goes: no hand-over was made, so the agent ends.
    write.abort();
    let _ = write.await;
    drop(taken);
    until("the agent to end", || agent.now() == Now::Gone).await;
}

#[tokio::test]
async fn a_hand_over_the_holder_cannot_take_fails_and_does_not_hang() {
    let held = Held::new();
    held.start("while :; do sleep 1; done").await;
    let taken = held.take().await;
    // Deeper than a reader of JSON goes.
    let deep = (0..300).fold(Value::Null, |inner, _| json!([inner]));
    let refused = timeout(SOON, taken.link.detach(0, deep)).await.unwrap();
    assert!(refused.is_err());
    // Nor is output it was not sent, or had already said it was done with, handed over.
    let refused = timeout(SOON, taken.link.detach(9, Value::Null)).await;
    assert!(refused.unwrap().is_err());
}

#[tokio::test]
async fn a_hand_over_too_long_to_send_is_an_error_and_not_an_answer_that_was_lost() {
    let held = Held::new();
    held.start("read go").await;
    let taken = held.take().await;
    let long = Value::String("x".repeat(64 * 1024 * 1024));
    assert!(taken.link.detach(0, long).await.is_err());
}

#[tokio::test]
async fn an_agent_other_than_the_recorded_one_is_neither_taken_nor_stopped() {
    let (mut one, other) = (Held::new(), Held::new());
    one.start("read go").await;
    other.start("read go").await;
    let recorded = |(pid, welcome): (u32, hold::Welcome)| {
        Some((hold::Process::read(pid).unwrap(), welcome.agent))
    };
    let (is, theirs) = (
        recorded(hold::look(&one.hold).await.unwrap()),
        recorded(hold::look(&other.hold).await.unwrap()),
    );
    one.hold.recorded = theirs;
    assert!(hold::take(&one.hold).await.is_err());
    assert!(hold::stop_unowned(&one.hold).await.is_err());
    one.hold.recorded = is;
    assert!(hold::take(&one.hold).await.is_ok());
}

#[tokio::test]
async fn an_agent_that_ended_unattended_is_reported_with_its_own_status_and_time() {
    let held = Held::new();
    // Long enough after it is let go that nobody is attached by then.
    held.start("read go; sleep 1; echo bye; exit 7").await;
    let taken = held.take().await;
    taken.link.write("go\n".into()).await.unwrap();
    taken.link.detach(0, Value::Null).await.unwrap();
    let agent = taken.link.agent.clone();
    until("the agent to end", || agent.now() == Now::Gone).await;
    let gone = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis() as u64;
    sleep(Duration::from_millis(1500)).await;
    let mut taken = held.take().await;
    let mut said = Vec::new();
    read(&mut taken, &mut said, |_| false).await;
    assert_eq!(said, b"bye\n");
    let ended = ended(&taken.link).await;
    assert_eq!((ended.code, ended.signal), (Some(7), None));
    assert!(ended.unattended && !ended.left);
    assert!(
        ended.at <= gone,
        "the time is when it ended, not when it was asked"
    );
}

#[tokio::test]
async fn what_an_agent_left_running_is_reported_with_its_end() {
    let held = Held::new();
    held.start("sleep 600 > /dev/null 2>&1 & echo $!; read go")
        .await;
    let mut taken = held.take().await;
    let mut said = Vec::new();
    read(&mut taken, &mut said, |said| said.ends_with(b"\n")).await;
    let left: i32 = String::from_utf8(said).unwrap().trim().parse().unwrap();
    taken.link.write("go\n".into()).await.unwrap();
    let ended = ended(&taken.link).await;
    // SAFETY: the `sleep` this test's agent started, by the id it printed.
    unsafe { libc::kill(left, libc::SIGKILL) };
    assert_eq!(ended.code, Some(0));
    assert!(ended.left);
}

#[tokio::test]
async fn an_agent_is_asked_to_end_by_sigterm_as_it_is_without_a_holder() {
    let held = Held::new();
    held.start("exec sleep 600").await;
    let taken = held.take().await;
    // SAFETY: the agent this test started.
    unsafe { libc::kill(taken.link.agent.pid as i32, libc::SIGTERM) };
    assert_eq!(ended(&taken.link).await.signal, Some(libc::SIGTERM));
}

#[tokio::test]
async fn a_file_where_the_socket_would_go_is_left_alone() {
    let held = Held::new();
    std::fs::write(&held.hold.socket, "somebody's").unwrap();
    let dir = held.dir.path().to_str().unwrap();
    let refused = hold::start(&held.hold, &[], dir, "/bin/sh", &[]).await;
    assert!(refused.unwrap_err().unwrap().contains("not a socket"));
    let there = std::fs::read_to_string(&held.hold.socket).unwrap();
    assert_eq!(there, "somebody's");
}

#[tokio::test]
async fn a_client_that_only_looked_changes_nothing_when_it_goes() {
    let held = Held::new();
    held.start("while read line; do echo \"$line\"; done").await;
    let mut taken = held.take().await;
    for _ in 0..3 {
        let (_, welcome) = hold::look(&held.hold).await.unwrap();
        assert_eq!(welcome.owned_by, Some(std::process::id()));
        assert_eq!(welcome.owners, 1);
    }
    taken.link.write("still here\n".into()).await.unwrap();
    let mut said = Vec::new();
    read(&mut taken, &mut said, |said| said == b"still here\n").await;
}

#[tokio::test]
async fn a_second_owner_is_refused_and_the_first_is_not_disturbed() {
    let held = Held::new();
    held.start("while read line; do echo \"$line\"; done").await;
    let mut taken = held.take().await;
    let refused = hold::take(&held.hold).await.err().unwrap();
    assert!(refused.contains("held by another Tervin"), "{refused}");
    let refused = hold::stop_unowned(&held.hold).await.unwrap_err();
    assert!(refused.contains("held by another Tervin"), "{refused}");
    taken.link.write("mine\n".into()).await.unwrap();
    let mut said = Vec::new();
    read(&mut taken, &mut said, |said| said == b"mine\n").await;
}

/// A frame as any build of Tervin sends one: `[u32 length][0 = control]` and JSON.
async fn send(to: &mut UnixStream, message: &str) {
    let len = (message.len() as u32 + 1).to_be_bytes();
    let frame = [&len[..], &[0], message.as_bytes()].concat();
    to.write_all(&frame).await.unwrap();
}

/// The next control frame, past what the agent printed.
async fn heard(from: &mut UnixStream) -> Value {
    loop {
        let mut len = [0; 4];
        timeout(SOON, from.read_exact(&mut len))
            .await
            .unwrap()
            .unwrap();
        let mut frame = vec![0; u32::from_be_bytes(len) as usize];
        from.read_exact(&mut frame).await.unwrap();
        if frame[0] == 0 {
            return serde_json::from_slice(&frame[1..]).unwrap();
        }
    }
}

#[tokio::test]
async fn an_agent_is_taken_by_another_build_that_speaks_as_its_holder_does() {
    let held = Held::new();
    held.start("read go; echo \"$go\"; read end").await;
    let taken = held.take().await;
    taken.link.detach(0, json!("left")).await.unwrap();
    let mut other = held.hold.clone();
    other.build = "another build".into();
    let mut second = hold::take(&other).await.unwrap();
    assert_eq!(second.state, json!("left"));
    second.link.write("mine\n".into()).await.unwrap();
    read(&mut second, &mut Vec::new(), |said| said == b"mine\n").await;
    assert_eq!(second.link.agent, taken.link.agent);
    assert_eq!(hold::look(&other).await.unwrap().1.build, "this build");
}

#[tokio::test]
async fn a_holder_refuses_what_another_build_says_that_it_does_not_know_and_goes_on() {
    let held = Held::new();
    held.start("read go").await;
    let taken = held.take().await;
    taken.link.detach(0, json!("left")).await.unwrap();
    let mut raw = UnixStream::connect(&held.hold.socket).await.unwrap();
    // As the first builds that could hold an agent took one, a later protocol, one that looked
    // before another had it, and a message of no build yet.
    for (said, refused) in [
        (r#"{"take":{"build":"this build"}}"#, "another build"),
        (r#"{"take":{"protocol":3,"owners":1}}"#, "another build"),
        (
            r#"{"take":{"protocol":2,"owners":0}}"#,
            "another Tervin had it meanwhile",
        ),
        (r#"{"rename":{"to":"x"}}"#, "does not know that message"),
    ] {
        send(&mut raw, said).await;
        let answer = heard(&mut raw).await;
        let reason = answer["refused"]["reason"].as_str().unwrap();
        assert!(reason.contains(refused), "{said}: {answer}");
    }
    drop(raw);
    let taken = held.take().await;
    assert_eq!(taken.state, json!("left"));
    assert_eq!(hold::look(&held.hold).await.unwrap().1.owners, 2);
}

/// What every build may rely on, in the bytes it is said in. A change here strands the agents of
/// each build before it: see `hold::PROTOCOL`.
#[tokio::test]
async fn any_build_can_look_at_a_holder_and_stop_it_with_the_same_two_messages() {
    let held = Held::new();
    held.start("read go").await;
    let mut raw = UnixStream::connect(&held.hold.socket).await.unwrap();
    send(&mut raw, r#""hello""#).await;
    let welcome = heard(&mut raw).await["welcome"].clone();
    let agent = &welcome["agent"];
    for number in [
        &welcome["protocol"],
        &welcome["owners"],
        &agent["pid"],
        &agent["start_sec"],
        &agent["start_usec"],
    ] {
        assert!(number.is_u64(), "{welcome}");
    }
    assert!(welcome["build"].is_string(), "{welcome}");
    assert!(welcome["owned_by"].is_null() && welcome["ended"].is_null());
    send(&mut raw, r#""stop""#).await;
    let ended = heard(&mut raw).await["exited"].clone();
    assert!(ended["at"].is_u64() && ended["left"] == false, "{ended}");
}

#[tokio::test]
async fn a_holder_of_another_protocol_or_state_is_asked_for_nothing_but_can_be_stopped() {
    let older = json!({ "protocol": 1 });
    let of = |protocol: u32, format: u32| json!({ "protocol": protocol, "format": format });
    let unknown = "in a form this one does not know";
    for (says, which) in [
        (older, "an older one"),
        (of(hold::PROTOCOL + 1, hold::STATE), unknown),
        (of(hold::PROTOCOL, hold::STATE + 1), unknown),
        (of(hold::PROTOCOL, 0), unknown),
    ] {
        let mut held = Held::new();
        // This test is the holder too, so it is the program at the other end.
        held.hold.tervin = held.hold.client.clone();
        let me = hold::Process::read(std::process::id()).unwrap();
        let mut welcome = json!({ "build": "x", "agent": me, "owners": 1, "owned_by": null,
            "ended": null, "something new": true });
        (welcome.as_object_mut().unwrap()).extend(says.as_object().unwrap().clone());
        let listener = UnixListener::bind(&held.hold.socket).unwrap();
        let (asked_tx, mut asked) = mpsc::unbounded_channel();
        let holder = tokio::spawn(async move {
            loop {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut len = [0; 4];
                while stream.read_exact(&mut len).await.is_ok() {
                    let mut frame = vec![0; u32::from_be_bytes(len) as usize];
                    stream.read_exact(&mut frame).await.unwrap();
                    let said: Value = serde_json::from_slice(&frame[1..]).unwrap();
                    let answer = match said.as_str() {
                        Some("hello") => json!({ "welcome": welcome }),
                        _ => json!({ "exited": { "code": 0, "signal": null, "at": 1, "left": false,
                            "cut": false, "unattended": true, "something new": 1 } }),
                    };
                    asked_tx.send(said).unwrap();
                    send(&mut stream, &answer.to_string()).await;
                }
            }
        });
        let refused = hold::take(&held.hold).await.err().unwrap();
        assert!(refused.contains(which), "{refused}");
        assert_eq!(asked.recv().await.unwrap(), json!("hello"));
        assert!(asked.try_recv().is_err(), "it was asked for the agent");
        hold::stop_unowned(&held.hold).await.unwrap();
        assert_eq!(asked.recv().await.unwrap(), json!("hello"));
        assert_eq!(asked.recv().await.unwrap(), json!("stop"));
        holder.abort();
        std::fs::remove_file(&held.hold.socket).unwrap();
    }
}

/// A real holder of the first protocol: `TERVIN_HELD_BY_THE_FIRST` names a `tervin` built from
/// before `hold::PROTOCOL` 2. Skipped without it.
#[tokio::test]
async fn an_agent_a_first_build_holds_is_left_running_and_can_be_stopped() {
    let Some(first) = std::env::var_os("TERVIN_HELD_BY_THE_FIRST") else {
        eprintln!("skipped: TERVIN_HELD_BY_THE_FIRST names no build");
        return;
    };
    let mut held = Held::new();
    held.hold.tervin = PathBuf::from(first).canonicalize().unwrap();
    held.start("while :; do sleep 1; done").await;
    let mut raw = UnixStream::connect(&held.hold.socket).await.unwrap();
    send(&mut raw, r#"{"take":{"build":"this build"}}"#).await;
    assert!(heard(&mut raw).await["taken"].is_object());
    send(&mut raw, r#"{"detach":{"through":0,"state":"left"}}"#).await;
    while heard(&mut raw).await != "detached" {}
    let agent = hold::look(&held.hold).await.unwrap().1.agent;
    let refused = hold::take(&held.hold).await.err().unwrap();
    assert!(refused.contains("an older one"), "{refused}");
    assert_eq!(agent.now(), Now::Running);
    hold::stop_unowned(&held.hold).await.unwrap();
    assert_eq!(agent.now(), Now::Gone);
}

#[tokio::test]
async fn an_agent_whose_state_cannot_be_read_is_never_owned() {
    let held = Held::new();
    held.start("read go; sleep 1; echo about it >&2; read end")
        .await;
    let taken = held.take().await;
    taken.link.write("go\n".into()).await.unwrap();
    taken.link.detach(0, json!("left")).await.unwrap();
    sleep(Duration::from_secs(2)).await;
    let refused = hold::take_if(&held.hold, |state| {
        assert_eq!(state, "left");
        Err::<(), _>("not this one".into())
    });
    assert!(refused.await.err().unwrap().contains("not this one"));
    let (_, welcome) = hold::look(&held.hold).await.unwrap();
    assert_eq!((welcome.owners, welcome.owned_by), (1, None));
    // What it said meanwhile is still there for the one that can read the rest.
    let mut taken = held.take().await;
    assert_eq!(taken.state, "left");
    loop {
        match timeout(SOON, taken.pieces.recv()).await.unwrap().unwrap() {
            Piece::Err(said) => break assert_eq!(said, b"about it\n"),
            _ => continue,
        }
    }
}

#[tokio::test]
async fn a_holder_whose_program_was_replaced_and_deleted_gives_its_agent_back() {
    let mut held = Held::new();
    let app = held.path("Tervin.app");
    std::fs::create_dir(&app).unwrap();
    let program = app.join("tervin");
    std::fs::copy(env!("CARGO_BIN_EXE_tervin"), &program).unwrap();
    held.hold.tervin = program.clone();
    held.start("i=0; while :; do i=$((i+1)); echo \"line $i\"; sleep 0.1; done")
        .await;
    let (holder, welcome) = hold::look(&held.hold).await.unwrap();
    held.hold.recorded = Some((hold::Process::read(holder).unwrap(), welcome.agent));
    let taken = held.take().await;
    taken.link.detach(0, json!("left")).await.unwrap();
    // As an update does it: the old one aside, the new one at its place, and the old one gone.
    let aside = held.path("old.app");
    std::fs::rename(&app, &aside).unwrap();
    hold::look(&held.hold).await.expect("moved aside");
    std::fs::create_dir(&app).unwrap();
    std::fs::copy(env!("CARGO_BIN_EXE_tervin"), &program).unwrap();
    std::fs::remove_dir_all(&aside).unwrap();
    sleep(Duration::from_millis(500)).await;
    let mut taken = held.take().await;
    assert_eq!(taken.state, json!("left"));
    let mut said = Vec::new();
    read(&mut taken, &mut said, |said| said.len() > 60).await;
    assert!(said.starts_with(b"line 1\nline 2\nline 3\n"));
    taken.link.detach(0, Value::Null).await.unwrap();
    hold::stop_unowned(&held.hold).await.unwrap();
    assert_eq!(taken.link.agent.now(), Now::Gone);
}

#[tokio::test]
async fn a_detach_whose_answer_was_lost_is_still_a_detach() {
    let held = Held::new();
    held.start("while read line; do echo \"$line\"; done").await;
    let taken = held.take().await;
    // Given up on the moment it is sent, with its connection, so nobody acts on an answer.
    let sent = taken.link.detach(0, json!("kept"));
    let _ = timeout(Duration::from_millis(1), sent).await;
    let agent = taken.link.agent.clone();
    drop(taken);
    sleep(Duration::from_millis(500)).await;
    assert_eq!(agent.now(), Now::Running);
    assert_eq!(held.take().await.state, json!("kept"));
}

#[tokio::test]
async fn the_last_output_arrives_before_the_exit() {
    let held = Held::new();
    held.start("read go; i=0; while [ $i -lt 5000 ]; do i=$((i+1)); echo $i; done; exit 3")
        .await;
    let mut taken = held.take().await;
    taken.link.write("go\n".into()).await.unwrap();
    assert_eq!(ended(&taken.link).await.code, Some(3));
    let mut said = Vec::new();
    // Everything it said is already here once an ending is.
    while let Ok(piece) = taken.pieces.try_recv() {
        if let Piece::Out { bytes, .. } = piece {
            said.extend(bytes);
        }
    }
    assert!(said.ends_with(b"\n4999\n5000\n"));
}

#[tokio::test]
async fn an_agent_that_ignores_a_closed_stdin_is_killed_with_its_group_before_it_is_reported_ended()
{
    let held = Held::new();
    held.start("trap '' HUP TERM; sleep 600 & echo $!; while :; do sleep 1; done")
        .await;
    let mut taken = held.take().await;
    let mut said = Vec::new();
    read(&mut taken, &mut said, |said| said.ends_with(b"\n")).await;
    let started: u32 = String::from_utf8(said).unwrap().trim().parse().unwrap();
    assert!(runs(started));
    taken.link.stop();
    let ended = ended(&taken.link).await;
    assert_eq!(ended.signal, Some(libc::SIGKILL));
    assert!(!ended.left);
    assert!(!runs(started), "what the agent started outlived it");
}

#[tokio::test]
async fn an_agent_that_is_not_reading_does_not_hold_up_a_stop() {
    let held = Held::new();
    held.start("while :; do sleep 1; done").await;
    let taken = held.take().await;
    let link = taken.link.clone();
    // Far past what a pipe holds.
    let write = tokio::spawn(async move { link.write("x".repeat(1024 * 1024)).await });
    sleep(Duration::from_millis(300)).await;
    assert!(!write.is_finished(), "the agent's pipe never filled");
    taken.link.stop();
    ended(&taken.link).await;
    assert!(
        write.await.unwrap().is_err(),
        "a line it never read was reported written"
    );
}

#[tokio::test]
async fn a_holder_that_is_told_to_end_ends_its_agent_first_and_says_so() {
    let held = Held::new();
    held.start("while :; do sleep 1; done").await;
    let taken = held.take().await;
    let (holder, _) = hold::look(&held.hold).await.unwrap();
    // SAFETY: the holder this test started, by the id its socket gave.
    unsafe { libc::kill(holder as i32, libc::SIGTERM) };
    ended(&taken.link).await;
    assert_eq!(taken.link.agent.now(), Now::Gone);
}

#[tokio::test]
async fn a_held_agent_nobody_returns_to_is_ended_at_the_cap_and_was_sent_nothing() {
    let mut held = Held::new();
    held.hold.unattended = Duration::from_secs(1);
    // What it is sent is recorded, and nothing sends it anything: no owner, no answer.
    held.start("echo 'may I?'; exec cat > \"$1/stdin\"").await;
    let taken = held.take().await;
    // The cap is on being alone, and not on running.
    sleep(Duration::from_millis(1500)).await;
    let agent = taken.link.agent.clone();
    assert_eq!(agent.now(), Now::Running);
    taken.link.detach(0, Value::Null).await.unwrap();
    until("the cap", || agent.now() == Now::Gone).await;
    assert_eq!(std::fs::read(held.path("stdin")).unwrap(), b"");
    // Its ending and what it said are still there for whoever comes back.
    let mut taken = held.take().await;
    let mut said = Vec::new();
    read(&mut taken, &mut said, |_| false).await;
    assert_eq!(said, b"may I?\n");
    assert!(ended(&taken.link).await.unattended);
}

#[tokio::test]
async fn everything_a_holder_leaves_on_disk_is_owner_only_and_holds_no_output_or_environment() {
    use std::os::unix::fs::PermissionsExt;
    let held = Held::new();
    let env = [("HELD_VALUE".to_string(), "sekrit".to_string())];
    let dir = held.dir.path().to_str().unwrap();
    let args = ["-c", "echo \"$HELD_VALUE\"; read go"].map(String::from);
    hold::start(&held.hold, &env, dir, "/bin/sh", &args)
        .await
        .unwrap();
    let mut taken = held.take().await;
    let mut said = Vec::new();
    read(&mut taken, &mut said, |said| said == b"sekrit\n").await;
    taken.link.detach(0, json!("sekrit")).await.unwrap();
    let mut left: Vec<_> = std::fs::read_dir(held.dir.path())
        .unwrap()
        .map(|entry| entry.unwrap())
        .map(|entry| {
            let about = entry.metadata().unwrap();
            assert_eq!(about.permissions().mode() & 0o777, 0o600);
            assert_eq!(about.len(), 0);
            entry.file_name().into_string().unwrap()
        })
        .collect();
    left.sort();
    assert_eq!(left, ["a.lock", "a.sock"]);
}

#[tokio::test]
async fn an_agent_that_is_not_installed_is_told_from_one_that_could_not_start() {
    let held = Held::new();
    let dir = held.dir.path().to_str().unwrap();
    let start = |program: &'static str| hold::start(&held.hold, &[], dir, program, &[]);
    assert_eq!(start("/no/such/agent").await, Err(None));
    assert!(matches!(start("/etc/hosts").await, Err(Some(_))));
}

// ------------------------------------------------------------------- who may attach

/// `nc`, which macOS ships, sending the socket at `$1` a `Stop`: `[u32 length][0 = control]"stop"`.
/// Its stdin stays open while it reads the answer: one that closes has gone, and is told nothing.
const NC_STOP: &str =
    r#"(printf '\000\000\000\007\000"stop"'; sleep 5) | /usr/bin/nc -U "$1/a.sock""#;

async fn nc_stop(dir: &Path) -> String {
    let out = tokio::process::Command::new("/bin/sh")
        .args(["-c", NC_STOP, "sh"])
        .arg(dir)
        .output()
        .await
        .unwrap();
    String::from_utf8_lossy(&out.stdout).into_owned()
}

#[tokio::test]
async fn a_client_that_is_not_tervins_own_program_is_refused() {
    let held = Held::new();
    held.start("read go").await;
    let taken = held.take().await;
    taken.link.detach(0, Value::Null).await.unwrap();
    let said = nc_stop(held.dir.path()).await;
    assert!(said.contains("is not Tervin"), "{said}");
    assert_eq!(taken.link.agent.now(), Now::Running);
}

#[tokio::test]
async fn a_client_that_descends_from_the_agent_is_refused() {
    let mut held = Held::new();
    // The allowed program, so what refuses it is only where it came from.
    held.hold.client = "/usr/bin/nc".into();
    held.start(&format!(
        "{NC_STOP} > \"$1/said\"; touch \"$1/asked\"; while :; do sleep 1; done"
    ))
    .await;
    until("the agent to have asked", || held.path("asked").exists()).await;
    let said = std::fs::read(held.path("said")).unwrap();
    let said = String::from_utf8_lossy(&said).into_owned();
    assert!(said.contains("was started by the agent"), "{said}");
    // The same program from outside it is let in, so the refusal was not of the program.
    let said = nc_stop(held.dir.path()).await;
    assert!(said.contains("exited"), "{said}");
}
