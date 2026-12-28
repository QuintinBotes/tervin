//! What a reattaching pane is actually shown.
//!
//! Stage 1 is met by a pane that reattaches and is live. That is not the same as a
//! pane a user can read: a daemon that kept nothing would hand back a pane that is
//! live and blank, and a blank pane is indistinguishable from one whose build has
//! said nothing at all. These tests are about the difference — that the output a
//! detached pane produced comes back, that it is bounded and says so, and that a
//! pane holding the alternate screen is not replayed into a broken one.
//!
//! The last two are about a pane the daemon has no screen for, which is every pane off
//! macOS and one that is too large on it: they are opened [`UNMODELLED_COLS`] wide. A
//! pane whose screen comes back is `src/daemon/screen/tests.rs`, inside the crate,
//! because what those compare is two terminals.
//!
//! Nothing here is mocked. Every test binds a real `UnixListener`, drives a real
//! `Supervisor`, and speaks the wire protocol over it by hand against real
//! `/bin/sh`, real `awk` and real `vim`. The client is hand-written rather than
//! `DaemonClient` on purpose: the claim under test is an *ordering* — buffered
//! output, then the boundary, then live output — and a library client that filed
//! the boundary alongside its other control messages would hide exactly the thing
//! being asserted.
//!
//! The tests coordinate with the shells they start through files rather than
//! sleeps. "Print this only once nothing is attached" is a claim about ordering
//! too, and a `sleep` long enough to be probably-true on a loaded machine is how a
//! suite acquires a test that fails once a fortnight for no reason anyone can find.

use std::collections::VecDeque;
use std::io::{Read, Write};
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use tempfile::TempDir;
use terminal_core::daemon::protocol::{
    encode_control, encode_input, ControlMessage, Decoder, Message, PaneStatus, SpawnConfig,
    PROTOCOL_VERSION,
};
use terminal_core::daemon::server::MAX_REPLAY_BYTES;
use terminal_core::daemon::Supervisor;
use tervin_core::PaneId;

/// How long to wait for a real program to say something.
///
/// The same generosity `daemon_server.rs` gives, and for the same reason: a shell
/// on a real machine sources the user's own configuration first, and vim starting
/// under load is slow in a way that has nothing to do with any claim here.
const TIMEOUT: Duration = Duration::from_secs(25);

/// Wider than the daemon keeps a screen for, so a pane this wide is replayed from its
/// bytes on every system.
const UNMODELLED_COLS: u16 = 1_001;

/// How long a single read may block before the deadline is re-checked.
const POLL: Duration = Duration::from_millis(50);

// -------------------------------------------------------------------- the client

/// A connection that speaks the protocol by hand and remembers where the replay
/// ended.
struct Client {
    stream: UnixStream,
    decoder: Decoder,
    ready: VecDeque<Message>,
    eof: bool,
    /// Every output byte this connection has been sent, in arrival order.
    output: Vec<u8>,
    /// How many bytes had arrived when the replay boundary did.
    ///
    /// This is the whole point of the file. Everything below this index is output
    /// the daemon buffered; everything above it is the pane speaking now.
    boundary_at: Option<usize>,
    /// The boundary's own account of itself: bytes replayed, and what was not.
    boundary: Option<(u64, Option<String>)>,
    /// Control messages after the hello, in order.
    controls: Vec<ControlMessage>,
    /// Whether the alternate screen was set at the last chunk.
    alternate_screen: bool,
}

impl Client {
    fn connect(socket: &Path) -> Self {
        let stream = UnixStream::connect(socket).expect("could not connect to the daemon");
        stream
            .set_read_timeout(Some(POLL))
            .expect("could not set a read timeout");
        Self {
            stream,
            decoder: Decoder::new(),
            ready: VecDeque::new(),
            eof: false,
            output: Vec::new(),
            boundary_at: None,
            boundary: None,
            controls: Vec::new(),
            alternate_screen: false,
        }
    }

    fn send(&mut self, message: &ControlMessage) {
        let mut wire = Vec::new();
        encode_control(message, &mut wire).expect("could not encode a control message");
        self.stream
            .write_all(&wire)
            .expect("could not write to the daemon");
    }

    /// Type into the pane, at the pace a program reading one key at a time reads.
    fn keystroke(&mut self, pane_id: &PaneId, bytes: &[u8]) {
        let mut wire = Vec::new();
        encode_input(pane_id, bytes, &mut wire).expect("could not encode an input frame");
        self.stream
            .write_all(&wire)
            .expect("could not write to the daemon");
        std::thread::sleep(Duration::from_millis(120));
    }

    fn handshake(&mut self) {
        self.send(&ControlMessage::Hello {
            protocol: PROTOCOL_VERSION,
        });
        let deadline = Instant::now() + TIMEOUT;
        match self.pump(deadline) {
            Some(Message::Control(ControlMessage::Hello { protocol })) => assert_eq!(
                protocol, PROTOCOL_VERSION,
                "the daemon greeted with a protocol version this build does not speak"
            ),
            Some(other) => panic!("expected the daemon's hello, got {other:?}"),
            None => panic!("the daemon did not greet within {TIMEOUT:?}"),
        }
    }

    /// Open a pane running `script` under `/bin/sh`, and wait for the answer.
    fn open(&mut self, pane_id: &PaneId, script: &str, cwd: &Path, cols: u16, rows: u16) {
        self.send(&ControlMessage::Spawn {
            config: SpawnConfig {
                pane_id: pane_id.clone(),
                program: "/bin/sh".to_string(),
                args: vec!["-c".to_string(), script.to_string()],
                cwd: Some(cwd.display().to_string()),
                env: Vec::new(),
                cols,
                rows,
                term: "xterm-256color".to_string(),
                mark_key_dir: None,
                graphemes: false,
            },
        });
        self.wait_for("the daemon's answer to a spawn", |client| {
            !client.controls.is_empty()
        });
        assert!(
            matches!(
                self.controls.first(),
                Some(ControlMessage::Panes { panes }) if matches!(
                    panes.as_slice(),
                    [PaneStatus { pane_id: id, alive: true, child: Some(_), secure_input: false, .. }] if id == pane_id
                )
            ),
            "a spawn is answered with the pane it opened and its child; saw {:?}",
            self.controls
        );
        self.controls.clear();
    }

    /// Subscribe to a pane this connection did not open, and read to the boundary.
    fn attach(&mut self, pane_id: &PaneId) {
        self.send(&ControlMessage::Attach {
            pane_id: pane_id.clone(),
            size: None,
        });
        self.wait_for("the replay boundary", |client| client.boundary.is_some());

        // The answer comes before the replay, so a client is never reading frames
        // for a pane it has not yet been told it has.
        assert!(
            matches!(
                self.controls.first(),
                Some(ControlMessage::Panes { panes }) if matches!(
                    panes.as_slice(),
                    [PaneStatus { pane_id: id, alive: true, child: Some(_), secure_input: false, .. }] if id == pane_id
                )
            ),
            "an attach is answered before anything is replayed; saw {:?}",
            self.controls
        );
    }

    /// Pull the next message, updating what this connection has seen.
    fn pump(&mut self, deadline: Instant) -> Option<Message> {
        loop {
            if let Some(message) = self.ready.pop_front() {
                match &message {
                    Message::Chunk(chunk) => {
                        self.output.extend_from_slice(&chunk.bytes);
                        self.alternate_screen = chunk.alternate_screen;
                    }
                    Message::Control(ControlMessage::Replayed { bytes, missing, .. }) => {
                        assert!(
                            self.boundary.is_none(),
                            "the daemon marked the end of one attach's replay twice"
                        );
                        self.boundary_at = Some(self.output.len());
                        self.boundary = Some((*bytes, missing.clone()));
                    }
                    Message::Control(_) => {}
                    Message::Input { .. } => panic!("the daemon sent an input frame"),
                }
                if let Message::Control(control) = &message {
                    if !matches!(control, ControlMessage::Hello { .. }) {
                        self.controls.push(control.clone());
                    }
                }
                return Some(message);
            }
            if self.eof || Instant::now() >= deadline {
                return None;
            }

            let mut buf = vec![0u8; 64 * 1024];
            match self.stream.read(&mut buf) {
                Ok(0) => self.eof = true,
                Ok(read) => {
                    self.decoder.feed(&buf[..read]);
                    while let Some(message) = self
                        .decoder
                        .next_message()
                        .expect("the daemon sent something this build cannot decode")
                    {
                        self.ready.push_back(message);
                    }
                }
                Err(err)
                    if matches!(
                        err.kind(),
                        std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                    ) => {}
                Err(err) => panic!("could not read from the daemon: {err}"),
            }
        }
    }

    /// Read until `done` holds, or fail saying what did arrive.
    fn wait_for(&mut self, what: &str, done: impl Fn(&Client) -> bool) {
        let deadline = Instant::now() + TIMEOUT;
        while Instant::now() < deadline {
            if done(self) {
                return;
            }
            // One poll at a time rather than the whole deadline. Some of these
            // conditions are not about this socket at all — they wait on a file the
            // shell writes — and a read that blocked until the deadline would never
            // give `done` another chance to be asked.
            let slice = deadline.min(Instant::now() + POLL);
            if self.pump(slice).is_none() && self.eof {
                break;
            }
        }
        assert!(
            done(self),
            "{what} did not arrive within {TIMEOUT:?}; the connection had seen {} bytes and \
             {:?}",
            self.output.len(),
            self.controls
        );
    }

    /// Output sent before the replay boundary, as a reader would see it.
    fn replayed(&self) -> &[u8] {
        let end = self.boundary_at.unwrap_or(self.output.len());
        &self.output[..end]
    }

    /// Output sent after the replay boundary: the pane speaking now.
    fn live(&self) -> &[u8] {
        match self.boundary_at {
            Some(at) => &self.output[at..],
            None => &[],
        }
    }

    fn replayed_text(&self) -> String {
        String::from_utf8_lossy(self.replayed()).to_string()
    }

    fn live_text(&self) -> String {
        String::from_utf8_lossy(self.live()).to_string()
    }

    fn all_text(&self) -> String {
        String::from_utf8_lossy(&self.output).to_string()
    }

    /// The boundary's own account: how much it replayed, and what it did not.
    fn boundary(&self) -> (u64, Option<String>) {
        self.boundary
            .clone()
            .expect("no replay boundary arrived for this attach")
    }
}

// ------------------------------------------------------------------- fixtures

/// A socket path inside a temporary directory.
///
/// The name is one character because a Unix socket path is capped near 104 bytes,
/// far below `PATH_MAX`, and a temporary directory has already spent half of it.
fn socket_in(dir: &TempDir) -> PathBuf {
    dir.path().join("d.sock")
}

/// Whether a program is installed. A contributor without `vim` should not see a
/// red suite.
fn have(program: &str) -> bool {
    std::env::var_os("PATH")
        .map(|path| std::env::split_paths(&path).any(|dir| dir.join(program).is_file()))
        .unwrap_or(false)
}

/// Let a shell blocked on this file carry on.
fn release(path: &Path) {
    std::fs::write(path, b"").expect("could not write a coordination file");
}

/// Wait for something another process or thread reaches on its own.
fn wait_until(what: &str, mut ready: impl FnMut() -> bool) {
    let deadline = Instant::now() + TIMEOUT;
    while Instant::now() < deadline {
        if ready() {
            return;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    panic!("{what} did not happen within {TIMEOUT:?}");
}

fn contains(haystack: &[u8], needle: &[u8]) -> bool {
    haystack.windows(needle.len()).any(|w| w == needle)
}

/// The sequence that enters the alternate screen, and the one that leaves it.
const ENTER_ALTERNATE: &[u8] = b"\x1b[?1049h";
const LEAVE_ALTERNATE: &[u8] = b"\x1b[?1049l";

/// Idle the shell past the pump's coalescing window before it says it has printed.
///
/// The daemon batches for 6 ms before a flush, so a file written the instant after a
/// `printf` says the *program* has written, not that the daemon has seen it — and a
/// test attaching on that signal races a timer it cannot observe. Two hundred
/// milliseconds of the pane doing nothing is thirty flush intervals, which makes
/// this a wait for a bound rather than a hope about scheduling.
///
/// A macro rather than a `const`, because these scripts are assembled with `concat!`
/// and the awk program inside one of them is full of the braces `format!` would want
/// escaped.
macro_rules! settle {
    () => {
        "sleep 0.2; "
    };
}

// ---------------------------------------------------------------------- tests

/// The claim stage 1 is actually for: a pane that comes back is readable, not
/// merely running.
///
/// The second marker is printed only once the shell can see that the client has
/// gone, so "the daemon kept this while nothing was watching" is observed rather
/// than assumed. The third is printed only once the new client has attached, which
/// is what makes "before any live byte" an assertion about order and not timing.
#[test]
fn a_reattached_pane_is_given_the_output_it_missed() {
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");

    let pane = PaneId::from("pane_missed");
    let mut first = Client::connect(&socket);
    first.handshake();
    first.open(
        &pane,
        concat!(
            r#"printf 'REPLAY-ONE\n'; "#,
            "until [ -f detached ]; do sleep 0.05; done; ",
            r#"printf 'REPLAY-TWO\n'; "#,
            settle!(),
            ": > wrote-two; ",
            "until [ -f attached ]; do sleep 0.05; done; ",
            r#"printf 'LIVE-THREE\n'; "#,
            "sleep 60",
        ),
        dir.path(),
        80,
        24,
    );
    first.wait_for("the pane's first line", |client| {
        client.all_text().contains("REPLAY-ONE")
    });

    // The app crashed, or the watcher restarted it. Only the connection goes.
    drop(first);
    wait_until("the daemon noticed the client leave", || {
        supervisor.client_count() == 0
    });

    release(&dir.path().join("detached"));
    wait_until("the pane printed its second line while detached", || {
        dir.path().join("wrote-two").exists()
    });

    let mut second = Client::connect(&socket);
    second.handshake();
    second.attach(&pane);

    let replayed = second.replayed_text();
    let one = replayed.find("REPLAY-ONE").unwrap_or_else(|| {
        panic!("the line printed before the detach was not replayed: {replayed:?}")
    });
    let two = replayed.find("REPLAY-TWO").unwrap_or_else(|| {
        panic!("the line printed while nothing was attached was not replayed: {replayed:?}")
    });
    assert!(
        one < two,
        "the replay put the pane's history out of order: {replayed:?}"
    );
    assert!(
        !replayed.contains("LIVE-THREE"),
        "the pane printed its third line before the client asked it to"
    );

    let (bytes, missing) = second.boundary();
    assert_eq!(
        bytes as usize,
        second.replayed().len(),
        "the boundary counts the bytes the daemon actually sent"
    );
    assert_eq!(
        missing, None,
        "nothing was evicted, so the daemon claims the whole of this pane's output"
    );

    // Now the live half of the same claim: the boundary is where the replay stops
    // and the pane starts speaking for itself.
    release(&dir.path().join("attached"));
    second.wait_for("the pane's next live line", |client| {
        client.live_text().contains("LIVE-THREE")
    });
    assert!(
        !second.replayed_text().contains("LIVE-THREE"),
        "a live line was counted as part of the replay"
    );
}

/// A buffer with no cap is a memory leak with a nice name, and one with a cap the
/// client cannot see is a silent truncation.
///
/// `awk` writes far more than the cap while the pane is attached, so what survives
/// is decided by the buffer and not by who was listening. The claim is that the
/// replay is a *suffix* — the newest output, never a window out of the middle — and
/// that the boundary says how much was dropped and why.
#[test]
fn a_replay_from_bytes_is_bounded_and_says_where_it_ends() {
    if !have("awk") {
        return;
    }
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");

    let pane = PaneId::from("pane_bounded");
    let mut first = Client::connect(&socket);
    first.handshake();
    // 40,000 numbered lines is about 460 KB, comfortably past the cap, and numbered
    // so that "which end survived" is answerable rather than a matter of opinion.
    first.open(
        &pane,
        concat!(
            r#"awk 'BEGIN{for(i=0;i<40000;i++)printf "line-%d\n", i}'; "#,
            settle!(),
            ": > burst-done; ",
            "until [ -f attached ]; do sleep 0.05; done; ",
            r#"printf 'LIVE-AFTER-BURST\n'; "#,
            "sleep 60",
        ),
        dir.path(),
        UNMODELLED_COLS,
        24,
    );
    first.wait_for("the burst to finish", |_| {
        dir.path().join("burst-done").exists()
    });

    drop(first);
    wait_until("the daemon noticed the client leave", || {
        supervisor.client_count() == 0
    });

    let mut second = Client::connect(&socket);
    second.handshake();
    second.attach(&pane);

    let (bytes, missing) = second.boundary();
    assert_eq!(
        bytes as usize,
        second.replayed().len(),
        "the boundary counts the bytes the daemon actually sent"
    );
    assert!(
        bytes as usize <= MAX_REPLAY_BYTES,
        "the daemon replayed {bytes} bytes, past its own {MAX_REPLAY_BYTES}-byte cap"
    );
    // The other half of "bounded": a cap that had quietly become zero would satisfy
    // the line above and be useless.
    assert!(
        bytes as usize > MAX_REPLAY_BYTES / 2,
        "the daemon replayed only {bytes} bytes of a {MAX_REPLAY_BYTES}-byte buffer after a \
         burst several times its size"
    );

    let replayed = second.replayed_text();
    assert!(
        replayed.contains("line-39999"),
        "the replay dropped the newest output rather than the oldest"
    );
    assert!(
        !replayed.contains("line-0"),
        "the whole burst fitted in the buffer, so this test no longer tests eviction"
    );

    let missing = missing.expect("output was evicted and the boundary said nothing about it");
    assert!(
        missing.contains(&format!("{} KiB", MAX_REPLAY_BYTES / 1024)),
        "the reason a replay is short does not name the bound that shortened it: {missing:?}"
    );

    release(&dir.path().join("attached"));
    second.wait_for("the pane's next live line", |client| {
        client.live_text().contains("LIVE-AFTER-BURST")
    });
}

/// The failure a byte buffer invites, and the reason the buffer is reset on a
/// screen change.
///
/// `1049h` and `1049l` are only meaningful as a pair. A ring that evicted the enter
/// while the leave had not happened yet would hand a freshly opened terminal a
/// sequence that puts it into the alternate screen with nothing to take it back
/// out, and the pane would then be live, attached, and unusable.
///
/// vim is the test because it is the real thing: it takes the screen with a real
/// `smcup`, redraws with real cursor addressing, and gives the screen back on `:q!`.
#[test]
fn a_replay_from_bytes_does_not_put_a_window_into_the_alternate_screen() {
    if !have("vim") {
        return;
    }
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");

    let pane = PaneId::from("pane_altscreen");
    let mut first = Client::connect(&socket);
    first.handshake();
    // The shell outlives vim, so quitting the editor does not end the pane and the
    // second half of this test still has something to attach to. The pause is what
    // puts the line after vim in a chunk of its own rather than in the one that
    // gave the screen back.
    first.open(
        &pane,
        concat!(
            "vim -u NONE -N scratch.txt; ",
            "sleep 0.3; ",
            r#"printf 'AFTER-VIM\n'; "#,
            "sleep 60",
        ),
        dir.path(),
        UNMODELLED_COLS,
        26,
    );
    first.wait_for("vim to take the screen", |client| client.alternate_screen);

    drop(first);
    wait_until("the daemon noticed the client leave", || {
        supervisor.client_count() == 0
    });

    // Attaching while the editor holds the screen.
    let mut second = Client::connect(&socket);
    second.handshake();
    second.attach(&pane);

    let (bytes, missing) = second.boundary();
    assert!(
        !contains(second.replayed(), ENTER_ALTERNATE),
        "the daemon replayed the sequence that enters the alternate screen"
    );
    assert_eq!(
        bytes, 0,
        "a pane showing a full-screen program was replayed from a buffer of bytes"
    );
    let missing = missing.expect("nothing was replayed and the boundary gave no reason");
    assert!(
        missing.contains("alternate screen"),
        "the reason nothing was replayed does not say what stopped it: {missing:?}"
    );

    // Give the screen back, and check the buffer resumes without carrying the
    // editor's half of the pair with it.
    second.keystroke(&pane, b"\x1b");
    second.keystroke(&pane, b":q!\r");
    second.wait_for("vim to give the screen back", |client| {
        !client.alternate_screen && client.live_text().contains("AFTER-VIM")
    });

    drop(second);
    wait_until("the daemon noticed the second client leave", || {
        supervisor.client_count() == 0
    });

    let mut third = Client::connect(&socket);
    third.handshake();
    third.attach(&pane);

    let replayed = third.replayed();
    assert!(
        !contains(replayed, ENTER_ALTERNATE),
        "the buffer kept the sequence that enters the alternate screen across a whole editor \
         session"
    );
    assert!(
        !contains(replayed, LEAVE_ALTERNATE),
        "the buffer kept the sequence that leaves the alternate screen, which a terminal that \
         was never in one would act on"
    );
    assert!(
        String::from_utf8_lossy(replayed).contains("AFTER-VIM"),
        "the buffer never resumed after the editor left: {:?}",
        String::from_utf8_lossy(replayed)
    );

    let (_, missing) = third.boundary();
    let missing = missing.expect("the editor's output was discarded and the boundary said nothing");
    assert!(
        missing.contains("alternate screen"),
        "the boundary does not say why the editor's own output is absent: {missing:?}"
    );
}
