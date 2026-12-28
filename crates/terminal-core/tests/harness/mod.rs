//! One set of terminal claims, run over whichever transport opened the pane.
//!
//! `DaemonClient` wears `TerminalRegistry`'s surface, which is only worth anything
//! if the things that are true of a pane opened in this process are true of one
//! opened through a socket. Two copies of those assertions would be two chances to
//! weaken one of them and not notice — so there is one copy, in [`claims`], and
//! each test file supplies the transport.
//!
//! Nothing here is a substitute for the real thing on either side. The in-process
//! transport drives a real `PtySession`; the daemon transport binds a real
//! `UnixListener`, speaks the real wire protocol over it, and the PTYs it opens are
//! as real as the other's. The difference under test is ownership, not fidelity.

// Each test binary uses a different part of this module, so what one does not call
// is dead code from its point of view and live code from another's.
#![allow(dead_code)]

use std::path::Path;
use std::sync::mpsc;
use std::sync::Arc;
use std::time::{Duration, Instant};
use terminal_core::daemon::{DaemonClient, Supervisor};
use terminal_core::{
    PrivateMode, ProgramStatus, ProgressState, PtyChunk, PtyConfig, PtyEvent, PtySession,
    ShellSignal,
};
use tervin_core::PaneId;

/// How long to wait for a real program to say something.
///
/// Generous, and for the reason `pty_roundtrip.rs` and `editors.rs` were generous
/// before this file existed: a shell on a real machine sources the user's own
/// configuration first, and an editor starting under load is slow in a way that has
/// nothing to do with any claim here.
pub const TIMEOUT: Duration = Duration::from_secs(25);

// ---------------------------------------------------------------- the transports

/// A pane's handle, whichever side of a socket its PTY is on.
pub trait PaneHandle: Send + Sync {
    fn write(&self, bytes: &[u8]);
    fn resize(&self, cols: u16, rows: u16);
    /// End the child. Called when the pane is dropped, so a test that fails part
    /// way through does not leave a shell running.
    fn close(&self);
}

/// Something that can open a pane and deliver its events to a sink.
pub trait Transport {
    fn open(
        &self,
        config: PtyConfig,
        sink: Arc<dyn Fn(PtyEvent) + Send + Sync>,
    ) -> Box<dyn PaneHandle>;

    /// Named in every failure message a shared claim produces, so a red test says
    /// which of the two paths broke without the reader having to work it out.
    fn name(&self) -> &'static str;
}

/// The PTY in this process, as `tervin-app` opens one today.
pub struct InProcess;

impl Transport for InProcess {
    fn open(
        &self,
        config: PtyConfig,
        sink: Arc<dyn Fn(PtyEvent) + Send + Sync>,
    ) -> Box<dyn PaneHandle> {
        Box::new(InProcessPane(
            PtySession::spawn(config, sink).expect("could not open a pty"),
        ))
    }

    fn name(&self) -> &'static str {
        "in process"
    }
}

struct InProcessPane(PtySession);

impl PaneHandle for InProcessPane {
    fn write(&self, bytes: &[u8]) {
        self.0.write(bytes).expect("could not write to the pty");
    }

    fn resize(&self, cols: u16, rows: u16) {
        self.0.resize(cols, rows).expect("could not resize the pty");
    }

    fn close(&self) {
        let _ = self.0.kill();
    }
}

/// A supervisor on a real socket, with a client attached to it.
///
/// Both halves are in the test process, which is what makes the supervisor's own
/// state assertable — but nothing between them is shortcut: every byte crosses a
/// `UnixStream` as a real frame.
pub struct Daemon {
    /// Held for the daemon's lifetime: dropping it removes the socket's directory.
    _dir: tempfile::TempDir,
    socket: std::path::PathBuf,
    supervisor: Arc<Supervisor>,
    client: Arc<DaemonClient>,
}

impl Daemon {
    pub fn start() -> Self {
        let dir = tempfile::tempdir().expect("could not make a temporary directory");
        // One character, because a Unix socket path is capped near 104 bytes — far
        // below `PATH_MAX` — and a temporary directory has already spent half of it.
        let socket = dir.path().join("d.sock");
        let supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");
        let client = DaemonClient::connect(&socket).expect("could not connect to the daemon");
        Self {
            _dir: dir,
            socket,
            supervisor,
            client,
        }
    }

    /// Where a *second* client connects, which is what a reattach after a crash is:
    /// the process that opened the pane is gone and another one asks for it by id.
    pub fn socket(&self) -> &Path {
        &self.socket
    }

    pub fn client(&self) -> &Arc<DaemonClient> {
        &self.client
    }

    pub fn supervisor(&self) -> &Arc<Supervisor> {
        &self.supervisor
    }
}

impl Transport for Daemon {
    fn open(
        &self,
        config: PtyConfig,
        sink: Arc<dyn Fn(PtyEvent) + Send + Sync>,
    ) -> Box<dyn PaneHandle> {
        let pane_id = config.pane_id.clone();
        let status = self
            .client
            .spawn(config, sink)
            .expect("the daemon could not open a pane");
        // `alive` is not asserted: a child that exits at once can be gone before the
        // daemon answers, and that is a pane that ran. Whether its status still
        // arrives is the claim's to check, through the sink.
        assert_eq!(status.pane_id, pane_id);
        Box::new(DaemonPane {
            client: Arc::clone(&self.client),
            pane_id,
        })
    }

    fn name(&self) -> &'static str {
        "through the daemon socket"
    }
}

struct DaemonPane {
    client: Arc<DaemonClient>,
    pane_id: PaneId,
}

impl PaneHandle for DaemonPane {
    fn write(&self, bytes: &[u8]) {
        self.client
            .write(&self.pane_id, bytes)
            .expect("could not write to the pane through the daemon");
    }

    fn resize(&self, cols: u16, rows: u16) {
        self.client
            .resize(&self.pane_id, cols, rows)
            .expect("could not resize the pane through the daemon");
    }

    fn close(&self) {
        let _ = self.client.close(&self.pane_id);
    }
}

// ------------------------------------------------------------------ the collector

/// A live pane and everything it has said since it opened.
pub struct Pane {
    handle: Box<dyn PaneHandle>,
    rx: mpsc::Receiver<PtyEvent>,
    /// Which transport opened this, for failure messages.
    pub transport: &'static str,
    pub text: String,
    pub signals: Vec<ShellSignal>,
    /// Requests the program made that the terminal is expected to answer.
    ///
    /// Collected because an empty list is itself a claim: this is the only channel a
    /// reply to the program travels on, so "Tervin sent nothing back" is exactly
    /// "nothing arrived here".
    pub queries: Vec<terminal_core::TerminalQuery>,
    /// Every chunk, in the order it was delivered.
    ///
    /// Kept whole as well as flattened, because two things about a chunk are only
    /// visible while it is still a chunk: which read a mode change arrived on, and
    /// whether its offset points at the right place in *those* bytes.
    pub chunks: Vec<PtyChunk>,
    /// Every private-mode change observed, in order.
    pub modes: Vec<(PrivateMode, bool)>,
    /// Whether the alternate screen was active at the last chunk.
    pub alternate_screen: bool,
    /// Every secure-input transition the pane reported, in order.
    ///
    /// The whole sequence rather than the current state, because the claim these
    /// tests make is about a *window* — it opened once, it closed once, and it did
    /// not open at any other point in the session.
    pub secure_input: Vec<bool>,
    /// The child's status, once it has exited.
    pub exit: Option<Option<i32>>,
}

impl Pane {
    /// Open `program` at 80x24 in the temporary directory.
    pub fn open(transport: &dyn Transport, program: &str, args: &[&str]) -> Self {
        Self::open_in(transport, program, args, &std::env::temp_dir(), 80, 24)
    }

    pub fn open_in(
        transport: &dyn Transport,
        program: &str,
        args: &[&str],
        cwd: &Path,
        cols: u16,
        rows: u16,
    ) -> Self {
        let mut config = PtyConfig::command(
            PaneId::new(),
            program,
            args.iter().map(|arg| arg.to_string()).collect(),
            Some(cwd.display().to_string()),
        );
        config.cols = cols;
        config.rows = rows;
        Self::open_config(transport, config)
    }

    pub fn open_config(transport: &dyn Transport, config: PtyConfig) -> Self {
        let (tx, rx) = mpsc::channel::<PtyEvent>();
        let handle = transport.open(
            config,
            Arc::new(move |event: PtyEvent| {
                let _ = tx.send(event);
            }),
        );

        Self {
            handle,
            rx,
            transport: transport.name(),
            text: String::new(),
            signals: Vec::new(),
            queries: Vec::new(),
            chunks: Vec::new(),
            modes: Vec::new(),
            alternate_screen: false,
            secure_input: Vec::new(),
            exit: None,
        }
    }

    /// Write to the pane with no delay whatsoever.
    ///
    /// Deliberately no sleep: input written the instant a pane opens is held by the
    /// PTY until the child has taken the terminal over, and that gate is what these
    /// tests exist to keep honest. It stays with the PTY in both transports, which
    /// is the point — the daemon did not reimplement it.
    pub fn send(&self, bytes: &[u8]) {
        self.handle.write(bytes);
    }

    /// Send a keystroke to a program that reads one at a time.
    ///
    /// Editors process a key per read; typing faster than they read makes a test
    /// flaky rather than fast.
    pub fn keystroke(&self, bytes: &[u8]) {
        self.handle.write(bytes);
        std::thread::sleep(Duration::from_millis(120));
    }

    pub fn resize(&self, cols: u16, rows: u16) {
        self.handle.resize(cols, rows);
    }

    /// Pump events until `done` is satisfied or the deadline passes.
    pub fn wait_for(&mut self, done: impl Fn(&Pane) -> bool) -> bool {
        let deadline = Instant::now() + TIMEOUT;
        while Instant::now() < deadline {
            if done(self) {
                return true;
            }
            match self.rx.recv_timeout(Duration::from_millis(200)) {
                Ok(PtyEvent::Chunk(chunk)) => self.absorb(chunk),
                Ok(PtyEvent::SecureInput { active, .. }) => self.secure_input.push(active),
                // Everything the pane produced arrived before this on the same
                // channel, so nothing is lost by stopping here.
                Ok(PtyEvent::Exited { exit_code, .. }) => {
                    self.exit = Some(exit_code);
                    return done(self);
                }
                Err(mpsc::RecvTimeoutError::Timeout) => continue,
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
        }
        done(self)
    }

    /// Wait for text the user would be able to read on the screen.
    pub fn wait_for_text(&mut self, needle: &str) -> bool {
        self.wait_for(|pane| plain(&pane.text).contains(needle))
    }

    /// The output with escape sequences stripped, as a user would read it.
    pub fn plain(&self) -> String {
        plain(&self.text)
    }

    pub fn saw_mode(&self, mode: PrivateMode, enabled: bool) -> bool {
        self.modes.iter().any(|&(m, e)| m == mode && e == enabled)
    }

    fn absorb(&mut self, chunk: PtyChunk) {
        self.text.push_str(&String::from_utf8_lossy(&chunk.bytes));
        self.signals
            .extend(chunk.signals.iter().map(|s| s.signal.clone()));
        self.queries.extend(chunk.queries.iter().copied());
        self.alternate_screen = chunk.alternate_screen;
        for change in &chunk.mode_changes {
            self.modes.push((change.mode, change.enabled));
        }
        self.chunks.push(chunk);
    }
}

impl Drop for Pane {
    fn drop(&mut self) {
        self.handle.close();
    }
}

/// Run `program`, write `input`, and collect until `done` is satisfied.
pub fn run(
    transport: &dyn Transport,
    program: &str,
    args: &[&str],
    input: &[&str],
    done: impl Fn(&str) -> bool,
) -> Pane {
    let mut pane = Pane::open(transport, program, args);
    for line in input {
        pane.send(line.as_bytes());
    }
    pane.wait_for(|p| done(&p.text));
    pane
}

/// Write a word so the terminal's echo of it cannot pass for the shell's output.
///
/// A PTY echoes what is typed. A test that types `echo FOO` and then waits for
/// `FOO` is therefore satisfied by its own echo, before the shell has run at all,
/// and every assertion after it is reading the input back. Splitting the word with
/// an empty quote leaves the echo reading `F''OO` while the shell still prints
/// `FOO`, so only real output can match.
///
/// This is not hypothetical. Every marker in `pty_roundtrip.rs` was written the
/// plain way, which is why the burst test stopped collecting after 81 bytes and
/// then reported the missing lines as though the pump had dropped them.
pub fn only_in_output(word: &str) -> String {
    let (head, tail) = word.split_at(1);
    format!("{head}''{tail}")
}

/// Strip escape sequences so assertions match what a user would read.
pub fn plain(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let bytes = text.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == 0x1B {
            i += 1;
            if i >= bytes.len() {
                break;
            }
            match bytes[i] {
                b'[' => {
                    i += 1;
                    while i < bytes.len() && !(0x40..=0x7E).contains(&bytes[i]) {
                        i += 1;
                    }
                    i += 1;
                }
                b']' | b'P' | b'_' | b'^' => {
                    i += 1;
                    while i < bytes.len() {
                        if bytes[i] == 0x07 {
                            i += 1;
                            break;
                        }
                        if bytes[i] == 0x1B && i + 1 < bytes.len() && bytes[i + 1] == b'\\' {
                            i += 2;
                            break;
                        }
                        i += 1;
                    }
                }
                _ => i += 1,
            }
            continue;
        }
        out.push(bytes[i] as char);
        i += 1;
    }
    out
}

/// Whether a program is installed. A contributor without `vim` should not see a red
/// suite.
pub fn have(program: &str) -> bool {
    std::env::var_os("PATH")
        .map(|path| std::env::split_paths(&path).any(|dir| dir.join(program).is_file()))
        .unwrap_or(false)
}

/// Wait for something another thread reaches on its own.
pub fn wait_until(what: &str, mut ready: impl FnMut() -> bool) {
    let deadline = Instant::now() + TIMEOUT;
    while Instant::now() < deadline {
        if ready() {
            return;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    panic!("{what} did not happen within {TIMEOUT:?}");
}

// ---------------------------------------------------------------------- the claims

/// The claims that must hold however the pane was opened.
///
/// Each is written once and run twice. A claim that only held for one of the two
/// transports would be a claim `DaemonClient` had quietly failed to keep.
pub mod claims {
    use super::*;

    /// The input path: keystrokes reach the shell and its output comes back.
    ///
    /// A screenshot of a prompt proves only the output half.
    pub fn a_real_shell_receives_input_and_returns_output(transport: &dyn Transport) {
        let line = format!("echo {}\n", only_in_output("tervin-roundtrip-ok"));
        let pane = run(transport, "/bin/sh", &[], &[&line], |text| {
            text.contains("tervin-roundtrip-ok")
        });
        let text = pane.plain();
        assert!(
            text.contains("tervin-roundtrip-ok"),
            "{}: the shell did not echo the command's output. Got:\n{text}",
            pane.transport
        );
    }

    /// Emitted by the shell, extracted by the tap, delivered on the chunk.
    ///
    /// If this breaks, Blocks silently stop forming. Through the socket it is also
    /// the claim that a chunk's metadata — the signals and their offsets — survives
    /// being encoded, framed and decoded, which the byte stream alone would not say.
    ///
    /// A real bash reading the real hook, because a mark counts only if the shell signed it
    /// with the secret the spawn left for it (#161).
    pub fn shell_integration_markers_survive_the_round_trip(transport: &dyn Transport) {
        if !have("/bin/bash") {
            return;
        }
        let keys = tempfile::tempdir().expect("could not make a temporary directory");
        let hook = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../shell-integration/assets/tervin.bash"
        );
        let mut config = PtyConfig::command(
            PaneId::new(),
            "/bin/bash",
            ["--init-file", hook, "-i"].map(String::from).to_vec(),
            Some(std::env::temp_dir().display().to_string()),
        );
        config.mark_key_dir = Some(keys.path().join("run"));
        let mut pane = Pane::open_config(transport, config);
        pane.wait_for(|pane| pane.signals.contains(&ShellSignal::PromptEnd));
        pane.send(b"echo hi\n");
        pane.wait_for(|pane| {
            pane.signals
                .contains(&ShellSignal::CommandFinished { exit_code: Some(0) })
        });

        assert!(
            pane.signals.contains(&ShellSignal::CommandExecuted),
            "{}: no CommandExecuted signal: {:?}",
            pane.transport,
            pane.signals
        );
        assert!(
            pane.signals
                .contains(&ShellSignal::CommandFinished { exit_code: Some(0) }),
            "{}: no CommandFinished(0): {:?}",
            pane.transport,
            pane.signals
        );
        assert!(
            pane.signals.iter().any(
                |s| matches!(s, ShellSignal::Meta { meta } if meta.command.as_deref() == Some("echo hi"))
            ),
            "{}: the base64 command did not decode: {:?}",
            pane.transport,
            pane.signals
        );
        // What the window is told it may act on: these marks, as they were written.
        let told: Vec<&String> = pane.chunks.iter().flat_map(|c| &c.signed_marks).collect();
        assert!(
            told.iter().any(|mark| mark.starts_with("D;0;sig=")),
            "{}: the accepted marks were not passed on: {told:?}",
            pane.transport
        );
        // zsh's list of aliases is on it too, whole.
        for mark in told.into_iter().filter(|mark| !mark.starts_with("7373;")) {
            assert!(
                pane.text.contains(&format!("\x1b]133;{mark}\x07")),
                "{}: {mark:?} is not in the bytes",
                pane.transport
            );
        }

        // The offsets have to index the chunk they were reported on. A consumer
        // cutting output at `end` uses it against these bytes, and one rebased onto
        // the wrong batch would slice a Block at an arbitrary point.
        for chunk in &pane.chunks {
            for signal in &chunk.signals {
                assert!(
                    signal.end <= chunk.bytes.len(),
                    "{}: a signal's offset {} is past the {} bytes it arrived with",
                    pane.transport,
                    signal.end,
                    chunk.bytes.len()
                );
            }
        }
    }

    /// OSC 9;4, ConEmu's progress sequence, from a real program in a real PTY.
    ///
    /// The 42 asserted is the program's own number passed through untouched —
    /// nothing here derives, clamps or invents one. The indeterminate state
    /// arrives with no number at all, because none exists, and the clear arrives
    /// as its own state rather than as silence. Through the socket this is also
    /// the claim protocol 3 was bumped for: the new signal variant survives the
    /// chunk-metadata framing.
    pub fn a_programs_own_progress_number_survives_the_round_trip(transport: &dyn Transport) {
        let script = format!(
            concat!(
                r#"printf '\033]9;4;1;42\007';"#,
                r#"printf '\033]9;4;3\007';"#,
                r#"printf '\033]9;4;0\007';"#,
                "echo {}\n",
            ),
            only_in_output("PROGRESS-DONE"),
        );
        let pane = run(transport, "/bin/sh", &[], &[&script], |text| {
            text.contains("PROGRESS-DONE")
        });

        assert!(
            pane.plain().contains("PROGRESS-DONE"),
            "{}: the script never ran, so nothing reported progress:\n{:?}",
            pane.transport,
            pane.text
        );
        let reported: Vec<ProgressState> = pane
            .signals
            .iter()
            .filter_map(|s| match s {
                ShellSignal::Progress { progress } => Some(*progress),
                _ => None,
            })
            .collect();
        // In order, because a clear overtaking the number it clears would leave
        // the UI holding a percentage the program had already withdrawn.
        assert_eq!(
            reported,
            vec![
                ProgressState::Percent { percent: 42 },
                ProgressState::Indeterminate,
                ProgressState::Clear,
            ],
            "{}: the program's own states did not survive the round trip: {:?}",
            pane.transport,
            pane.signals
        );
    }

    /// OSC 7501, the Program Status Protocol, from a real program in a real PTY.
    ///
    /// One report per state revision 0.4 defines, then the withdrawal, each ended
    /// with one of the two terminators the protocol allows. The bytes are the ones
    /// `specs/039-program-status/research.md` quotes. **Printed by this test**: no
    /// program on the machine this was written on is known to emit the sequence,
    /// so "observed from a real program" is not what passing here means. Through
    /// the socket this is also the claim protocol 4 was taken for.
    pub fn every_state_the_protocol_defines_survives_a_real_terminal(transport: &dyn Transport) {
        let script = format!(
            concat!(
                r#"printf '\033]7501;state=idle\033\\';"#,
                r#"printf '\033]7501;state=working:app=rsync:progress=40\033\\';"#,
                r#"printf '\033]7501;state=done\007';"#,
                r#"printf '\033]7501;state=blocked:kind=permission\033\\';"#,
                r#"printf '\033]7501;state=error\007';"#,
                r#"printf '\033]7501;state=clear\033\\';"#,
                "echo {}\n",
            ),
            only_in_output("STATUS-DONE"),
        );
        let pane = run(transport, "/bin/sh", &[], &[&script], |text| {
            text.contains("STATUS-DONE")
        });

        assert!(
            pane.plain().contains("STATUS-DONE"),
            "{}: the script never ran, so nothing reported a status:\n{:?}",
            pane.transport,
            pane.text
        );
        let reported: Vec<Option<ProgramStatus>> = pane
            .signals
            .iter()
            .filter_map(|s| match s {
                ShellSignal::ProgramStatus { status } => Some(*status),
                _ => None,
            })
            .collect();
        // In order, because a withdrawal overtaking the state it withdraws would
        // leave the pane holding a claim the program had already taken back.
        assert_eq!(
            reported,
            vec![
                Some(ProgramStatus::Idle),
                Some(ProgramStatus::Working),
                Some(ProgramStatus::Done),
                Some(ProgramStatus::Blocked),
                Some(ProgramStatus::Error),
                None,
            ],
            "{}: the program's own states did not survive the round trip: {:?}",
            pane.transport,
            pane.signals
        );
    }

    /// Both halves of OSC 52 in one real stream.
    ///
    /// The write is surfaced as a request carrying the decoded bytes — the terminal
    /// does not touch the clipboard, which is a decision for someone who can see who
    /// is asking. The read is surfaced as a refusal and answered with nothing at
    /// all: a reply would put this machine's clipboard into a program that may be
    /// running on another one.
    pub fn an_osc_52_write_becomes_a_request_and_an_osc_52_read_gets_no_answer(
        transport: &dyn Transport,
    ) {
        let script = format!(
            concat!(
                r#"printf '\033]52;c;aGVsbG8=\007';"#,
                r#"printf '\033]52;c;?\007';"#,
                "echo {}\n",
            ),
            only_in_output("CLIP-DONE"),
        );
        let pane = run(transport, "/bin/sh", &[], &[&script], |text| {
            text.contains("CLIP-DONE")
        });

        assert!(
            pane.plain().contains("CLIP-DONE"),
            "{}: the script never ran, so nothing asked for the clipboard:\n{:?}",
            pane.transport,
            pane.text
        );
        assert!(
            pane.signals.iter().any(|s| matches!(
                s,
                ShellSignal::ClipboardWriteRequested { selection, bytes }
                    if selection == "c" && bytes == b"hello"
            )),
            "{}: the write did not survive the round trip: {:?}",
            pane.transport,
            pane.signals
        );
        assert!(
            pane.signals.iter().any(|s| matches!(
                s,
                ShellSignal::ClipboardReadRequested { selection } if selection == "c"
            )),
            "{}: the read was dropped rather than refused out loud: {:?}",
            pane.transport,
            pane.signals
        );

        // The claim the rest of this is in aid of. `queries` is the one list a
        // consumer answers the program from; nothing else in Tervin writes to a pane
        // on the program's behalf. An OSC 52 read leaves it empty, so there is no
        // reply to send.
        assert!(
            pane.queries.is_empty(),
            "{}: an OSC 52 read produced something for the terminal to answer: {:?}",
            pane.transport,
            pane.queries
        );
    }

    /// The pump flushes early at a size threshold; nothing may be dropped at the
    /// boundary. 5000 lines crosses it many times over — and, through the socket,
    /// crosses a frame boundary just as often.
    pub fn a_large_burst_of_output_arrives_intact(transport: &dyn Transport) {
        let script = format!(
            "i=0; while [ $i -lt 5000 ]; do echo line-$i; i=$((i+1)); done; echo {}\n",
            only_in_output("BURST-DONE"),
        );
        let pane = run(transport, "/bin/sh", &[], &[&script], |text| {
            text.contains("BURST-DONE")
        });
        let text = pane.plain();
        assert!(
            text.contains("BURST-DONE"),
            "{}: the burst never completed",
            pane.transport
        );
        for probe in ["line-0", "line-2500", "line-4999"] {
            assert!(
                text.contains(probe),
                "{}: {probe} missing from a 5000-line burst",
                pane.transport
            );
        }
    }

    /// The signal Block capture depends on.
    ///
    /// Without it, opening vim inside a command stores every screen redraw as that
    /// command's output. vim is the test because it uses nearly everything at once:
    /// the alternate screen, cursor addressing, scroll regions and raw
    /// single-keystroke input with no line discipline.
    pub fn vim_enters_the_alternate_screen_and_leaves_it_cleanly(transport: &dyn Transport) {
        if !have("vim") {
            return;
        }
        let dir = tempfile::tempdir().expect("could not make a temporary directory");
        let mut vim = Pane::open_in(
            transport,
            "vim",
            &["-u", "NONE", "-N", "scratch.txt"],
            dir.path(),
            90,
            26,
        );

        assert!(
            vim.wait_for(|p| p.alternate_screen && p.saw_mode(PrivateMode::AlternateScreen, true)),
            "{}: vim did not enter the alternate screen. Modes seen: {:?}",
            vim.transport,
            vim.modes
        );

        // `:q!` leaves without writing.
        vim.keystroke(b"\x1b");
        vim.keystroke(b":q!\r");

        assert!(
            vim.wait_for(|p| p.saw_mode(PrivateMode::AlternateScreen, false) || !p.alternate_screen),
            "{}: vim did not leave the alternate screen",
            vim.transport
        );
    }

    /// An ending, and the number that came with it.
    ///
    /// Two claims, and the second is the one a transport can lose on its own. A pane
    /// told `Exited` with no status is a pane that knows the process is gone and can
    /// say nothing about how it went — and the status is what `BlockBuilder` closes a
    /// Block with, so a suite that failed would be recorded as merely finished. It is
    /// also the only event on this stream carrying a value rather than bytes, which
    /// makes it the one an encoder can drop without any output going missing.
    pub fn a_child_that_exits_is_reported_with_its_status(transport: &dyn Transport) {
        // 3 rather than 0 or 1: neither the status a success produces nor the one a
        // failed command would, so it cannot be arrived at by accident. The pause keeps the
        // child alive past the spawn answer, which `open` requires to say it is running: a
        // bare `exit 3` could end first on a loaded machine.
        let mut pane = Pane::open(transport, "/bin/sh", &["-c", "sleep 0.2; exit 3"]);

        assert!(
            pane.wait_for(|p| p.exit.is_some()),
            "{}: the pane never reported the child ending",
            pane.transport
        );
        assert_eq!(
            pane.exit,
            Some(Some(3)),
            "{}: the child ended, but not with the status it exited with",
            pane.transport
        );
    }

    /// A control byte is a keystroke, not a character to be tidied up on the way.
    ///
    /// Ctrl-U kills the line being typed. If the byte is swallowed, rewritten, or
    /// escaped anywhere between the keyboard and the child, the killed text survives
    /// and runs — which is the visible half of a defect whose invisible half is every
    /// Ctrl-C, Ctrl-A and Ctrl-W in every shell and editor. `/bin/sh` rather than an
    /// editor so this runs on every machine; `\x15` is handled by the line discipline
    /// attached to the far end of the PTY, so what is proved is that the byte got
    /// there unaltered.
    pub fn a_control_byte_reaches_the_child_unaltered(transport: &dyn Transport) {
        let mut pane = Pane::open(transport, "/bin/sh", &[]);
        // Typed only once the shell has answered. Bytes written before the child takes
        // the terminal over are held by the PTY, and a kill sent into that window would
        // be testing the gate rather than the transport.
        let ready = only_in_output("SH-IS-READING");
        pane.send(format!("echo {ready}\n").as_bytes());
        assert!(
            pane.wait_for_text("SH-IS-READING"),
            "{}: the shell never reached a prompt. Got:\n{}",
            pane.transport,
            pane.plain()
        );

        pane.keystroke(b"echo SHOULD-NOT-APPEAR");
        pane.keystroke(b"\x15");
        let done = only_in_output("CONTROL-BYTE-OK");
        pane.keystroke(format!("echo {done}\r").as_bytes());

        assert!(
            pane.wait_for_text("CONTROL-BYTE-OK"),
            "{}: the retyped command never ran. Got:\n{}",
            pane.transport,
            pane.plain()
        );
        // On its own line, because the echo of what was typed is on the screen either
        // way — the claim is that the shell did not *run* it.
        let text = pane.plain();
        assert!(
            !text.lines().any(|line| line.trim() == "SHOULD-NOT-APPEAR"),
            "{}: Ctrl-U did not reach the shell and the killed line ran. Got:\n{text}",
            pane.transport
        );
    }

    /// Escape is a keystroke a modal program depends on, and a byte that starts every
    /// escape sequence a terminal has to parse.
    ///
    /// That overlap is the risk: anything scanning the stream on the way past has to
    /// hand a lone `\x1b` on unchanged, and a pane that swallowed it would leave `vim`
    /// stuck in insert mode with `:wq` typed into the file as text. Asserted from the
    /// file on disk rather than from the screen, because the screen is what a redraw
    /// would agree with and the file is what the program actually did.
    pub fn escape_reaches_a_full_screen_program(transport: &dyn Transport) {
        if !have("vim") {
            return;
        }
        let dir = tempfile::tempdir().expect("could not make a temporary directory");
        let file = dir.path().join("esc.txt");
        let mut vim = Pane::open_in(
            transport,
            "vim",
            &["-u", "NONE", "-N", "esc.txt"],
            dir.path(),
            90,
            26,
        );
        assert!(
            vim.wait_for(|p| p.alternate_screen),
            "{}: vim never started",
            vim.transport
        );

        vim.keystroke(b"iabc");
        vim.keystroke(b"\x1b");
        vim.keystroke(b":wq\r");

        // Pumped rather than slept on: the write happens when vim gets round to it.
        vim.wait_for(|_| file.exists());
        let written = std::fs::read_to_string(&file).unwrap_or_default();
        assert!(
            written.contains("abc") && !written.contains(":wq"),
            "{}: Escape did not leave insert mode, so the command was typed as text. \
             File: {written:?}",
            vim.transport
        );
    }

    /// Resizing must deliver `SIGWINCH`, or every full-screen program reflows wrong.
    ///
    /// Asked about *after* the resize, so the answer cannot be the size the pane was
    /// opened with.
    pub fn a_resize_reaches_the_child(transport: &dyn Transport) {
        let mut pane = Pane::open(transport, "/bin/sh", &[]);
        pane.send(b"read x; stty size 2>/dev/null || echo no-stty\n");
        pane.resize(120, 40);
        pane.send(b"go\n");

        pane.wait_for(|p| {
            let text = plain(&p.text);
            text.contains("40 120") || text.contains("no-stty")
        });
        let text = pane.plain();

        if text.contains("no-stty") {
            // No `stty` here; the resize call itself still succeeded above.
            return;
        }
        assert!(
            text.contains("40 120"),
            "{}: the child did not observe the new size. Got:\n{text}",
            pane.transport
        );
    }
}
