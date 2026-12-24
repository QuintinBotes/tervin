//! A pane that is reading a password says so, and says it about that moment only.
//!
//! The defect this closes is `18-macos-integration.md` 18.4: a password typed at a
//! `sudo` prompt could reach anything Tervin persists. The signal Tervin uses is the
//! pty master's own line discipline — `ECHO` cleared while `ICANON` is still set,
//! which is a canonical read with echo suppressed and is what `getpass(3)` does. It
//! is deliberately not macOS's `IsSecureEventInputEnabled()`, which is process-global
//! and cannot say which of six panes is asking.
//!
//! **The false positive is the failure that matters more than the false negative.** A
//! line editor clears `ECHO` too — zsh's ZLE and bash's readline draw each character
//! themselves — and so does every full-screen program. A signal that read as "secure"
//! at an idle prompt would pause capture for the whole session, and a capture that is
//! never running is not a safety feature, it is a broken terminal. So the cases that
//! must read as *false* are tested at the same weight as the one that must read true,
//! and against the same real binaries: `zsh` at its own prompt, `less`, and `cat`,
//! which echoes every character it is given.
//!
//! Every claim runs over both transports. The pane's fd lives in whichever process
//! opened it, so a daemon-supervised pane could only ever answer this through the
//! socket — and the wire is the real one, frames and all.

mod harness;

use harness::{Daemon, InProcess, Pane, Transport};

/// The string typed while the pane is not echoing.
///
/// Long, unmistakable, and nothing a shell, a prompt or a `stty` error could produce
/// on its own — so "it is not in the output" is a claim about this test's own input
/// rather than a claim about a substring that happened not to appear.
const SECRET: &str = "TERVIN-SECURE-INPUT-CANARY-9d41b7";

/// What the shell is told to do: stop echoing, read one line, start echoing again.
///
/// `read` rather than a real `sudo`, and that is not a shortcut — `sudo` would need a
/// password this machine's owner has, and a test that prompts a contributor for one
/// is a test nobody runs. What is under test is the mechanism, and the mechanism is
/// identical: `crates/terminal-core/src/pty.rs` documents the four implementations
/// this matches, and `read -s` in both shells and Python's `getpass` were driven over
/// a real pty while it was written. `stty -echo` is the same `tcsetattr` with none of
/// the indirection.
const PROMPT_SEQUENCE: &[u8] = b"stty -echo; read secret; stty echo; echo DONE-READING\n";

/// Open `/bin/sh` and wait until its line editor has taken the terminal over.
///
/// The wait is not politeness. Until the shell has armed its editor the pty is in the
/// state it was opened in — canonical and echoing — and a test that started typing
/// before then would be asserting about a terminal nothing had claimed yet.
fn shell(transport: &dyn Transport) -> Pane {
    let mut pane = Pane::open(transport, "/bin/sh", &[]);
    pane.send(b"echo READY-$((6*7))\n");
    assert!(
        pane.wait_for_text("READY-42"),
        "{}: /bin/sh never answered; got {:?}",
        pane.transport,
        pane.plain()
    );
    assert!(
        pane.secure_input.is_empty(),
        "{}: a shell that has printed a prompt and run one command reported secure \
         input {:?} — a line editor clears ECHO and this must not read as a password",
        pane.transport,
        pane.secure_input
    );
    pane
}

fn a_password_prompt_is_reported_for_exactly_as_long_as_it_lasts(transport: &dyn Transport) {
    let mut pane = shell(transport);

    pane.send(PROMPT_SEQUENCE);
    assert!(
        pane.wait_for(|pane| !pane.secure_input.is_empty()),
        "{}: the pane never reported the unechoed read; output was {:?}",
        pane.transport,
        pane.plain()
    );
    assert_eq!(
        pane.secure_input,
        vec![true],
        "{}: the window opened more than once before anything was typed",
        pane.transport
    );

    // Typed only now, which is what makes the window "exactly that window": the pane
    // had already said it was holding one before this crossed the pty.
    pane.send(format!("{SECRET}\n").as_bytes());

    assert!(
        pane.wait_for_text("DONE-READING"),
        "{}: the shell never came back from `read`; output was {:?}",
        pane.transport,
        pane.plain()
    );
    // Pumped past the restore, because the watcher polls the master and the pump
    // carries the bytes — two threads, deliberately unordered against each other.
    assert!(
        pane.wait_for(|pane| pane.secure_input.len() >= 2),
        "{}: the pane went on reporting secure input after echo came back; \
         transitions were {:?}",
        pane.transport,
        pane.secure_input
    );

    assert_eq!(
        pane.secure_input,
        vec![true, false],
        "{}: the window is meant to open once and close once",
        pane.transport
    );
    assert!(
        !pane.text.contains(SECRET),
        "{}: the string typed while the pane was not echoing reached the chunk \
         stream, which is every consumer Tervin has",
        pane.transport
    );
}

/// The control, and the reason the assertion above is a claim rather than a coincidence.
///
/// Identical in every respect except that echo is left on. If the harness could not see
/// the string here, "the string is not in the output" would be true of a test that was
/// looking in the wrong place.
fn the_same_string_typed_with_echo_on_does_reach_the_stream(transport: &dyn Transport) {
    let mut pane = shell(transport);

    pane.send(b"echo AT-$((40+2)); read secret; echo DONE-READING\n");
    // Typed once the command is running and not before. The shell's editor does not
    // echo through the terminal, so a string that arrives while the editor still holds
    // it is drawn by nobody, and two writes sent back to back can reach the terminal as
    // one. The arithmetic is so the echo of the command line cannot pass for its output.
    assert!(
        pane.wait_for_text("AT-42"),
        "{}: the command never started; output was {:?}",
        pane.transport,
        pane.plain()
    );
    pane.send(format!("{SECRET}\n").as_bytes());

    // Waited for by the string itself. `DONE-READING` is in the command line the editor
    // drew, so waiting on it returns before the terminal has echoed anything.
    assert!(
        pane.wait_for_text(SECRET),
        "{}: a `read` with echo on did not echo — this test can no longer tell a \
         suppressed string from one it failed to look for; output was {:?}",
        pane.transport,
        pane.plain()
    );
    assert!(
        pane.secure_input.is_empty(),
        "{}: a `read` that echoes everything typed into it reported secure input {:?}",
        pane.transport,
        pane.secure_input
    );
}

/// The false positive that would pause capture for a whole session.
///
/// `zsh` is the shell most Tervin panes actually run, and ZLE clears `ECHO` on every
/// keystroke it draws. Driven with `-f` so a contributor's own configuration cannot
/// decide the answer.
fn a_line_editor_at_its_own_prompt_is_not_a_password_prompt(transport: &dyn Transport) {
    if which("zsh").is_none() {
        return;
    }
    let mut pane = Pane::open(transport, "zsh", &["-f", "-i"]);
    pane.send(b"echo EDITOR-$((6*7))\n");
    assert!(
        pane.wait_for_text("EDITOR-42"),
        "{}: zsh never answered; got {:?}",
        pane.transport,
        pane.plain()
    );
    // Typed without a newline and left sitting in the editor, which is where a person
    // spends most of a session: the line is half written and ZLE is holding the tty.
    pane.send(b"echo half-typed");
    assert!(
        pane.wait_for_text("half-typed"),
        "{}: zsh did not echo what was typed at its prompt; got {:?}",
        pane.transport,
        pane.plain()
    );

    assert!(
        pane.secure_input.is_empty(),
        "{}: an idle zsh prompt reported secure input {:?}, which would pause \
         capture for the entire session",
        pane.transport,
        pane.secure_input
    );
}

/// The other shape that clears `ECHO` and must not read as a password: full screen.
fn a_full_screen_program_is_not_a_password_prompt(transport: &dyn Transport) {
    let Some(less) = which("less") else {
        return;
    };
    let mut pane = shell(transport);
    pane.send(format!("{less} /etc/hosts\n").as_bytes());
    assert!(
        pane.wait_for(|pane| pane.alternate_screen),
        "{}: less never took the alternate screen; got {:?}",
        pane.transport,
        pane.plain()
    );
    pane.keystroke(b"q");
    pane.send(b"echo BACK-AT-PROMPT\n");
    assert!(
        pane.wait_for_text("BACK-AT-PROMPT"),
        "{}: less never exited; got {:?}",
        pane.transport,
        pane.plain()
    );

    assert!(
        pane.secure_input.is_empty(),
        "{}: a pager reported secure input {:?}; it clears ECHO and ICANON together, \
         which is a program reading keys and not a program reading a password",
        pane.transport,
        pane.secure_input
    );
}

/// And the shape that is canonical *and* echoing, which is the ordinary case.
fn a_program_that_echoes_what_you_type_is_not_a_password_prompt(transport: &dyn Transport) {
    let mut pane = shell(transport);
    pane.send(b"cat\n");
    pane.send(b"typed-into-cat\n");
    assert!(
        pane.wait_for(|pane| pane.plain().matches("typed-into-cat").count() >= 2),
        "{}: cat never echoed the line back; got {:?}",
        pane.transport,
        pane.plain()
    );
    pane.send(b"\x04");
    pane.send(b"echo BACK-AT-PROMPT\n");
    assert!(
        pane.wait_for_text("BACK-AT-PROMPT"),
        "{}: cat never ended; got {:?}",
        pane.transport,
        pane.plain()
    );

    assert!(
        pane.secure_input.is_empty(),
        "{}: `cat` reported secure input {:?} — ICANON is set, but so is ECHO, and \
         every character typed into it is on the screen",
        pane.transport,
        pane.secure_input
    );
}

/// Where a program lives, or `None` when this machine does not have it.
///
/// A contributor without `less` gets a skipped claim rather than a red suite.
fn which(program: &str) -> Option<String> {
    let out = std::process::Command::new("/usr/bin/which")
        .arg(program)
        .output()
        .ok()?;
    let path = String::from_utf8(out.stdout).ok()?.trim().to_string();
    (out.status.success() && !path.is_empty()).then_some(path)
}

/// Run each claim twice, once per transport.
///
/// The outer `secure_input` module is not decoration: cargo's `--` filter matches a
/// test's *path*, not the file it lives in, so without it
/// `cargo test -p terminal-core -- secure_input` reports a cheerful green run of zero
/// tests. Slice 18.0 found that the hard way and `completion_notice.rs` set the
/// precedent.
macro_rules! both_transports {
    ($($claim:ident),+ $(,)?) => {
        mod secure_input {
            $(
                mod $claim {
                    #[test]
                    fn in_process() {
                        crate::$claim(&crate::InProcess);
                    }

                    #[test]
                    fn through_the_daemon() {
                        crate::$claim(&crate::Daemon::start());
                    }
                }
            )+
        }
    };
}

both_transports!(
    a_password_prompt_is_reported_for_exactly_as_long_as_it_lasts,
    the_same_string_typed_with_echo_on_does_reach_the_stream,
    a_line_editor_at_its_own_prompt_is_not_a_password_prompt,
    a_full_screen_program_is_not_a_password_prompt,
    a_program_that_echoes_what_you_type_is_not_a_password_prompt,
);

/// The claim the daemon exists for, and the one place 18.4a's leak comes back.
///
/// Outside [`both_transports`] because it is not a claim about a transport: an in-process
/// pane cannot be attached to by a second client, because there is no second client — the
/// process that opened the pty is the only one that has it. Named to start with
/// `secure_input` all the same, so `cargo test -p terminal-core -- secure_input` still
/// runs it.
mod secure_input_on_attach {
    use parking_lot::Mutex;
    use std::sync::Arc;

    use terminal_core::daemon::DaemonClient;
    use terminal_core::{PtyConfig, PtyEvent};
    use tervin_core::PaneId;

    use crate::harness::{wait_until, Daemon};
    use crate::{PROMPT_SEQUENCE, SECRET};

    /// A pane already sitting at an unechoed read when a second client arrives.
    ///
    /// This is the reattach the daemon was built for — the window died, or was rebuilt by
    /// the watcher, and asks for its panes back by id — and it is exactly where the leak
    /// 18.4a closed reappears. The transition was sent to whoever was subscribed at the
    /// time; a client that arrives after it and is told nothing starts from the default,
    /// which is "this pane is not holding one". It would then persist that pane's screen
    /// and duplicate the password into every other member of a broadcast, where echo is
    /// on. So the state is re-sent on attach, and this is what asserts it.
    ///
    /// The whole path is real: a real `/bin/sh` behind a real pty in the supervisor, a
    /// real `stty -echo`, and two real `UnixStream` clients speaking real frames.
    #[test]
    fn a_client_attaching_to_a_pane_already_at_a_password_prompt_is_told_it_is() {
        let daemon = Daemon::start();
        let pane_id = PaneId::new();

        // The first client: the window that opened the pane and then went away.
        let opened = Arc::new(Mutex::new(String::new()));
        let opened_secure = Arc::new(Mutex::new(Vec::<bool>::new()));
        let text = Arc::clone(&opened);
        let transitions = Arc::clone(&opened_secure);
        let first = DaemonClient::connect(daemon.socket()).expect("could not connect");
        first
            .spawn(
                PtyConfig::command(
                    pane_id.clone(),
                    "/bin/sh",
                    Vec::new(),
                    Some(std::env::temp_dir().display().to_string()),
                ),
                Arc::new(move |event: PtyEvent| match event {
                    PtyEvent::Chunk(chunk) => {
                        text.lock().push_str(&String::from_utf8_lossy(&chunk.bytes))
                    }
                    PtyEvent::SecureInput { active, .. } => transitions.lock().push(active),
                    PtyEvent::Exited { .. } => {}
                }),
            )
            .expect("could not open a pane");

        first
            .write(&pane_id, b"echo READY-$((6*7))\n")
            .expect("could not write to the pane");
        wait_until("/bin/sh answering", || opened.lock().contains("READY-42"));

        first
            .write(&pane_id, PROMPT_SEQUENCE)
            .expect("could not put the pane at a prompt");
        wait_until("the pane reporting the unechoed read", || {
            opened_secure.lock().last() == Some(&true)
        });

        // The window dying with the prompt still open, which is the only interesting
        // moment for this: hanging up closes no pane, so the child is still waiting for
        // a password that nobody has typed.
        drop(first);

        let attached = Arc::new(Mutex::new(Vec::<bool>::new()));
        let replayed = Arc::new(Mutex::new(false));
        // What the new client had been told about this pane at the moment the replay
        // ended. The order is the claim as much as the message is: a `SecureInput`
        // arriving *inside* a replay would read as history rather than as the state of
        // the pane now, and the gates it closes are about now.
        let at_boundary = Arc::new(Mutex::new(None::<Vec<bool>>));

        let sink_secure = Arc::clone(&attached);
        let boundary_secure = Arc::clone(&attached);
        let boundary_seen = Arc::clone(&replayed);
        let boundary_state = Arc::clone(&at_boundary);

        let second = DaemonClient::connect(daemon.socket()).expect("could not reconnect");
        let status = second
            .attach(
                &pane_id,
                None,
                Arc::new(move |event: PtyEvent| {
                    if let PtyEvent::SecureInput { active, .. } = event {
                        sink_secure.lock().push(active);
                    }
                }),
                Box::new(move |_replay| {
                    *boundary_state.lock() = Some(boundary_secure.lock().clone());
                    *boundary_seen.lock() = true;
                }),
            )
            .expect("could not attach to the pane the first client left running");
        assert!(
            status.alive,
            "the daemon answered an attach with a pane that is not running"
        );

        wait_until("the replay ending", || *replayed.lock());
        wait_until(
            "the new client being told the pane is holding a prompt",
            || attached.lock().last() == Some(&true),
        );

        assert_eq!(
            at_boundary.lock().clone().expect("the boundary is set"),
            Vec::<bool>::new(),
            "the pane's current state was delivered inside the replay, where it reads as \
             something that happened rather than as something that is true now"
        );
        assert_eq!(
            *attached.lock(),
            vec![true],
            "a client attaching to a pane at a password prompt was told about it more \
             than once, or told the wrong thing"
        );

        // And it is the live pane rather than a recording of one: the password typed now
        // is still not echoed, so nothing this client persists could carry it.
        let after = Arc::new(Mutex::new(String::new()));
        let after_sink = Arc::clone(&after);
        let watching = DaemonClient::connect(daemon.socket()).expect("could not reconnect");
        watching
            .attach(
                &pane_id,
                None,
                Arc::new(move |event: PtyEvent| {
                    if let PtyEvent::Chunk(chunk) = event {
                        after_sink
                            .lock()
                            .push_str(&String::from_utf8_lossy(&chunk.bytes));
                    }
                }),
                Box::new(|_replay| {}),
            )
            .expect("could not attach a third client");
        second
            .write(&pane_id, format!("{SECRET}\n").as_bytes())
            .expect("could not answer the prompt through the reattached client");
        wait_until("the shell coming back from `read`", || {
            after.lock().contains("DONE-READING")
        });
        assert!(
            !after.lock().contains(SECRET),
            "the string typed at the prompt reached the reattached client's chunk stream"
        );

        second.close(&pane_id).expect("could not close the pane");
    }
}
