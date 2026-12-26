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
            lock: dir.path().join("a.lock"),
            unattended: hold::UNATTENDED,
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
        taken.link.done(said.len() as u64 - 100).await;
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
        taken.link.done(said.len() as u64).await;
    }
    assert_eq!(said.len(), PRINTED);
    assert!(said.chunks(16).all(|line| line == b"0123456789abcde\n"));
    until("it to go on", || held.path("printed").exists()).await;
}

#[tokio::test]
async fn an_agent_that_ended_unattended_is_reported_with_its_own_status_and_time() {
    let held = Held::new();
    held.start("read go; echo bye; exit 7").await;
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

#[tokio::test]
async fn an_agent_held_by_another_build_is_not_taken_and_can_be_ended() {
    let held = Held::new();
    held.start("read go").await;
    let taken = held.take().await;
    taken.link.detach(0, Value::Null).await.unwrap();
    let mut other = held.hold.clone();
    other.build = "another build".into();
    let refused = hold::take(&other).await.err().unwrap();
    assert!(refused.contains("another build"), "{refused}");
    assert_eq!(taken.link.agent.now(), Now::Running);
    hold::stop_unowned(&other).await.unwrap();
    assert_eq!(taken.link.agent.now(), Now::Gone);
}

#[tokio::test]
async fn a_detach_whose_answer_was_lost_is_still_a_detach() {
    let held = Held::new();
    held.start("while read line; do echo \"$line\"; done").await;
    let taken = held.take().await;
    // Dropped the moment it is sent, with its connection.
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
    taken.link.stop().await;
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
    taken.link.stop().await;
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
async fn a_held_agent_nobody_returns_to_is_ended_at_the_cap() {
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
