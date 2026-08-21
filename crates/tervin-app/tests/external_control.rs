//! The external control socket, driven the way an external tool drives it.
//!
//! Slice 32.1a. Every test here connects a real `std::os::unix::net::UnixStream` to a
//! socket a real [`tervin_app::ctl::CtlServer`] is serving, over the toggle path the
//! Settings command runs — nothing speaks to `handle` directly, because the claim
//! under test is the surface another process reaches, and that surface includes the
//! framing, the bound, and the socket file itself. The panes are real: a `/bin/sh` on
//! a real PTY, spawned through the same `Terminals` the window uses, written through
//! the same `AppState::pane_write` door — so "the command reached the pane" is read
//! back out of the pty as the shell's own output, and "the command was denied" is the
//! pty never carrying its bytes.
//!
//! The `tervin ctl` CLI is proven here too, as slice 32.1b left it: the *real binary*
//! — `env!("CARGO_BIN_EXE_tervin")`, the executable a user runs — with `HOME` pointed
//! at the same temporary home the server bound under, so client and server compute
//! one socket path. Its round trips ride the same real panes, and the no-socket case
//! asserts the enable-it sentence and the exit code scripts branch on.
//!
//! What is not here, said plainly: no test drives the `open-tab` verb end to end into
//! a window. Its listener in `App.tsx` opens the tab, and a webview is the one thing
//! this suite does not have — the verb's own containment refusal and audit rows are
//! asserted, and its reply claims only that the request was handed on.

use std::io::{BufRead, BufReader, Write};
use std::os::unix::net::UnixStream;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use block_engine::BlockBuilder;
use serde_json::{json, Value};
use tervin_app::state::{AppState, PaneState, CTL_KEY};
use tervin_app::{cli, ctl};
use tervin_core::{PaneId, SessionId};

/// How long to wait for a shell that prints a line and returns to its prompt.
///
/// Everything driven here is `/bin/sh` echoing input and running `printf`, measured
/// in milliseconds; ten seconds is two orders of magnitude past that, so reaching it
/// means something is actually wrong — and it is short enough to arrive as a failure
/// rather than a suite that appears to hang.
const TIMEOUT: Duration = Duration::from_secs(10);

/// How long a *negative* claim watches for bytes that must never arrive.
///
/// Sized against the positive half of the same test: the allowed writes land well
/// inside this on a loaded machine, so bytes that were going to arrive have had their
/// chance. A negative wait can never be proof, only the same chance the positive
/// claim needed — which is why every negative here is also anchored to an ordering
/// (a later write observed, the refused one still absent).
const GRACE: Duration = Duration::from_millis(500);

/// One test at a time.
///
/// `HOME` is process-wide, and it is what points `tervin_core::paths` — and therefore
/// both the workspace database and the socket directory — at a temporary home instead
/// of the developer's own. Same shape, same reason, as `approval_decision_path.rs`.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    // A poisoned lock only means an earlier test panicked while holding it; the next
    // test sets `HOME` itself before touching anything.
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

/// A workspace with a real database and its own socket directory, under a home of
/// its own.
struct Workspace {
    /// Held for the test's lifetime: dropping it removes the temporary home, and
    /// `HOME` still names it until then.
    home: tempfile::TempDir,
    state: Arc<AppState>,
}

impl Workspace {
    fn open() -> Self {
        let home = tempfile::tempdir().expect("could not make a temporary home");
        std::env::set_var("HOME", home.path());
        let state = AppState::new().expect("could not build application state");
        Self { home, state }
    }

    /// The home the CLI tests hand to the real binary, so the client computes the
    /// same socket path the server bound.
    fn home(&self) -> &std::path::Path {
        self.home.path()
    }

    fn deps(&self) -> ctl::CtlDeps {
        // The production wiring minus the one dependency that needs a window; the
        // stand-in records nothing because most tests here assert through the pane
        // or the audit table instead.
        ctl::CtlDeps::for_state(&self.state, Arc::new(|_| {}))
    }

    /// Turn the socket on through the same path the Settings toggle runs.
    fn serve(&self) -> Client {
        self.serve_with(Arc::new(|_| {}))
    }

    /// The same, with a caller-supplied `open_tab` — the seam the window plugs into,
    /// and therefore the seam a test records through.
    fn serve_with(&self, open_tab: ctl::OpenTab) -> Client {
        let deps = ctl::CtlDeps::for_state(&self.state, open_tab);
        let status = ctl::apply(&self.state, deps, true).expect("could not serve ctl.sock");
        assert!(status.listening, "apply(true) did not report a listener");
        Client::connect()
    }

    /// A real `/bin/sh` on a real PTY, registered the way `pty_spawn` registers one.
    ///
    /// Returns the pane id and the accumulating output — the shell's echo and
    /// whatever it runs — which is what every claim about "reached the pane" reads.
    fn open_shell(&self) -> (PaneId, Arc<Mutex<String>>) {
        self.open_pane(Vec::new())
    }

    /// The same pane, with `script` in it — for the one test whose pane has to be at a
    /// prompt of its own rather than at the shell's.
    fn open_shell_running(&self, script: &str) -> (PaneId, Arc<Mutex<String>>) {
        self.open_pane(vec!["-c".to_string(), script.to_string()])
    }

    fn open_pane(&self, args: Vec<String>) -> (PaneId, Arc<Mutex<String>>) {
        let pane_id = PaneId::new();
        let cwd = std::env::temp_dir().display().to_string();

        let mut builder = BlockBuilder::new(
            pane_id.clone(),
            SessionId::new(),
            cwd.clone(),
            self.state.spill_dir.clone(),
        );
        builder.set_triggers(Arc::clone(&self.state.triggers().compiled));
        self.state.panes.write().insert(
            pane_id.clone(),
            PaneState {
                builder,
                thread_id: None,
                title: None,
                exited: false,
                supervisor_lost: None,
            },
        );

        let output = Arc::new(Mutex::new(String::new()));
        let sink_output = Arc::clone(&output);
        let sink_state = Arc::clone(&self.state);
        let mut config =
            terminal_core::PtyConfig::command(pane_id.clone(), "/bin/sh", args, Some(cwd));
        // Wide enough that nothing sent here wraps: a wrapped echo carries a CRLF in
        // the middle of the text, and every assertion below is a substring match.
        config.cols = 200;
        config.rows = 50;
        self.state
            .terminals
            .spawn(
                config,
                Arc::new(move |event| match event {
                    terminal_core::PtyEvent::Chunk(chunk) => {
                        sink_output
                            .lock()
                            .unwrap_or_else(|e| e.into_inner())
                            .push_str(&String::from_utf8_lossy(&chunk.bytes));
                    }
                    // The one line `commands::pane_sink` runs for this event. Without it
                    // the host would have no record that a pane is reading an unechoed
                    // line, and a gate reading `AppState::is_secure_input` would be
                    // asking a question this test never let anything answer.
                    terminal_core::PtyEvent::SecureInput { pane_id, active } => {
                        sink_state.set_secure_input(&pane_id, active);
                    }
                    _ => {}
                }),
            )
            .expect("could not spawn /bin/sh on a pty");

        (pane_id, output)
    }
}

impl Drop for Workspace {
    fn drop(&mut self) {
        // The socket must not outlive the test that opened it, whatever the test's
        // own exit was.
        let _ = ctl::apply(&self.state, self.deps(), false);
    }
}

/// A connected external tool: one stream, one JSON object per line each way.
struct Client {
    write: UnixStream,
    read: BufReader<UnixStream>,
}

impl Client {
    fn connect() -> Self {
        let stream = UnixStream::connect(ctl::socket_path()).expect("could not connect");
        stream
            .set_read_timeout(Some(TIMEOUT))
            .expect("could not bound the read");
        let read = BufReader::new(stream.try_clone().expect("could not clone the stream"));
        Self {
            write: stream,
            read,
        }
    }

    fn call(&mut self, request: Value) -> Value {
        let mut line = request.to_string();
        line.push('\n');
        self.write
            .write_all(line.as_bytes())
            .expect("could not send the request");
        let mut response = String::new();
        self.read
            .read_line(&mut response)
            .expect("no response arrived");
        serde_json::from_str(response.trim()).expect("the response was not JSON")
    }
}

/// Poll the pane's accumulated output until `wanted` shows up, or fail with what
/// actually arrived — which is the difference between "wrong" and "late".
fn wait_for_output(output: &Arc<Mutex<String>>, wanted: &str) {
    let deadline = Instant::now() + TIMEOUT;
    while Instant::now() < deadline {
        if output
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .contains(wanted)
        {
            return;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    panic!(
        "{wanted:?} never reached the pane; the pane said:\n{}",
        output.lock().unwrap_or_else(|e| e.into_inner())
    );
}

fn snapshot(output: &Arc<Mutex<String>>) -> String {
    output.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

/// Wait until the host's own record of this pane says `want`.
///
/// `AppState::is_secure_input` rather than anything read out of the bytes: the pty
/// watcher reads the line discipline and the host stores the edge, and that stored
/// answer is the one every gate in the crate asks. Polled because the transition is a
/// real `tcsetattr` in a real shell arriving on another thread.
fn wait_for_secure_input(
    state: &Arc<AppState>,
    pane_id: &PaneId,
    want: bool,
    output: &Arc<Mutex<String>>,
) {
    let deadline = Instant::now() + TIMEOUT;
    while Instant::now() < deadline {
        if state.is_secure_input(pane_id) == want {
            return;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    panic!(
        "the pane never {} an unechoed read; the pane said:\n{}",
        if want { "reported" } else { "released" },
        snapshot(output)
    );
}

#[test]
fn the_ctl_socket_does_not_exist_until_the_setting_turns_it_on() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();

    // Off by default, in every sense there is: no stored row, no socket file, and
    // the startup path — the same `start_if_enabled` `run` calls — starts nothing.
    assert_eq!(
        ws.state
            .store
            .kv_get(CTL_KEY)
            .expect("could not read the setting"),
        None,
        "a fresh profile carries a ctl setting"
    );
    assert!(!ctl::socket_path().exists(), "the socket predates consent");
    assert!(
        !ctl::start_if_enabled(&ws.state, ws.deps()).expect("start_if_enabled failed"),
        "the startup path served a socket no setting asked for"
    );
    assert!(!ctl::socket_path().exists());
    let status = ctl::status(&ws.state);
    assert!(!status.listening);
    assert_eq!(status.socket, None);

    // The setting turns it on, and only then is there something to connect to.
    let status = ctl::apply(&ws.state, ws.deps(), true).expect("could not enable");
    assert!(status.listening);
    assert!(ctl::socket_path().exists());
    assert_eq!(
        ws.state
            .store
            .kv_get(CTL_KEY)
            .expect("could not read the setting"),
        Some("on".to_string()),
        "the listener is up but the setting does not say so"
    );
    let mut client = Client::connect();
    let response = client.call(json!({ "verb": "list-panes" }));
    assert_eq!(response["ok"], json!(true));
    assert!(response["panes"].is_array());

    // And off again removes the socket, not just the answers.
    let status = ctl::apply(&ws.state, ws.deps(), false).expect("could not disable");
    assert!(!status.listening);
    assert!(
        !ctl::socket_path().exists(),
        "the socket file survived being switched off"
    );
    assert!(
        UnixStream::connect(ctl::socket_path()).is_err(),
        "something still answers on a socket the setting turned off"
    );
}

/// The mode bits of a path, with the file type stripped off.
fn mode_of(path: &std::path::Path) -> u32 {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(path)
        .unwrap_or_else(|e| panic!("could not stat {}: {e}", path.display()))
        .permissions()
        .mode()
        & 0o777
}

/// Set the process umask and hand back what it was.
///
/// Held for as long as one `apply(true)` takes and no longer. `one_at_a_time` is what
/// makes a process-wide value safe to move here: nothing else in this binary is
/// running while it is 0, and the other test binaries are other processes with umasks
/// of their own.
fn set_umask(mask: libc::mode_t) -> libc::mode_t {
    // SAFETY: `umask` swaps one integer inside the process and touches nothing else.
    unsafe { libc::umask(mask) }
}

/// The socket file is the whole of this surface's authentication.
///
/// There is no token in the protocol and no check on who connected: `ctl`'s own module
/// comment says a connection proves the caller runs as this user, and every test above
/// takes that as given. This is where it is observed rather than described. Behind the
/// socket are verbs that read a Block's captured output and put text at a prompt, so
/// what stops another account on this machine from reading the one or filling the
/// other is that it cannot open the file — the mode bits here and the mode bits of the
/// directory holding them, and nothing else.
///
/// Bound under a cleared umask on purpose, the way its daemon twin
/// `a_daemon_socket_is_owner_only_in_an_owner_only_directory` is. A machine whose umask
/// is 077 narrows a socket nobody narrowed deliberately, so a green run there would be
/// a statement about the machine rather than about the code. At a mask of 0, both
/// numbers below are ones `CtlServer::start` set.
#[test]
fn the_control_socket_is_owner_only_in_an_owner_only_directory() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();

    let socket = ctl::socket_path();
    // The socket's own directory, read off the path the server binds rather than
    // recomputed here, so a socket that moved somewhere else is checked where it went.
    let dir = socket
        .parent()
        .expect("the control socket has no directory to check")
        .to_path_buf();

    // Removed first, and this is the half of the test that is easy to leave out.
    // `AppState::new` has already run `paths::ensure_dirs`, which makes this directory
    // 0700 at startup — so a test that only looked would be reading that call's work
    // and would stay green with the toggle's own `create_private_dir` deleted. The
    // directory is per-run state that nothing is meant to outlive, in a temp directory
    // a sweeper may empty between the launch and the toggle; what has to hold is that
    // the bind makes its own directory private rather than trusting one made hours ago.
    std::fs::remove_dir_all(&dir).expect("could not clear the socket directory");

    let umask = set_umask(0);
    let status = ctl::apply(&ws.state, ws.deps(), true).expect("could not serve ctl.sock");
    set_umask(umask);
    assert!(status.listening, "apply(true) did not report a listener");

    assert_eq!(
        mode_of(&socket),
        0o600,
        "another account on this machine can reach the socket that reads Blocks and fills prompts"
    );
    assert_eq!(
        mode_of(&dir),
        0o700,
        "the directory is the control socket's authentication and it is not owner-only"
    );

    // Asserted last, so the modes above are the modes of a socket that is actually
    // serving rather than of a file that happened to be created.
    let mut client = Client::connect();
    let response = client.call(json!({ "verb": "list-panes" }));
    assert_eq!(response["ok"], json!(true), "{response}");
}

#[test]
fn send_text_without_submit_never_carries_a_return_and_a_return_in_the_payload_is_refused() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();
    let (pane_id, output) = ws.open_shell();
    let mut client = ws.serve();

    // A fill whose execution would be unmistakable: run, it prints RAN-FILL-; typed,
    // the echo shows the quoted source, in which that string never appears.
    let response = client.call(json!({
        "verb": "send-text",
        "pane_id": pane_id.as_str(),
        "text": "printf 'RAN%s' -FILL-",
        "tool": "external-control-test",
    }));
    assert_eq!(response["ok"], json!(true), "{response}");
    assert_eq!(response["submitted"], json!(false));

    // The echo is the pty reporting the bytes that arrived — the positive half that
    // gives the negative below its meaning.
    wait_for_output(&output, "printf 'RAN%s' -FILL-");
    std::thread::sleep(GRACE);
    assert!(
        !snapshot(&output).contains("RAN-FILL-"),
        "a fill executed: send-text without submit carried a return"
    );

    // A payload smuggling its own return is refused whole — nothing trimmed, nothing
    // sent — and the caller is told which flag routes a run through the rules.
    let refused = client.call(json!({
        "verb": "send-text",
        "pane_id": pane_id.as_str(),
        "text": "echo polite\rrm -rf /tmp/nope",
        "tool": "external-control-test",
    }));
    assert_eq!(refused["ok"], json!(false));
    let reason = refused["error"]
        .as_str()
        .expect("the refusal has no reason");
    assert!(
        reason.contains("return"),
        "the refusal does not say why: {reason}"
    );

    // Anchor the negative to an ordering: a later fill through the same door arrives,
    // and the refused text is still nowhere in front of it.
    let marker = client.call(json!({
        "verb": "send-text",
        "pane_id": pane_id.as_str(),
        "text": "AFTER-THE-REFUSAL",
        "tool": "external-control-test",
    }));
    assert_eq!(marker["ok"], json!(true));
    wait_for_output(&output, "AFTER-THE-REFUSAL");
    let seen = snapshot(&output);
    assert!(
        !seen.contains("polite") && !seen.contains("/tmp/nope"),
        "a refused payload still reached the pane:\n{seen}"
    );

    // The refusal is on the record: an external actor tried to sneak a run past the
    // fill form, and the audit table says so in the actor's own frame.
    let audit = ws
        .state
        .store
        .recent_audit(10)
        .expect("could not read the audit");
    let denied = audit
        .iter()
        .find(|r| r.phase == "decided" && r.action.contains("polite"))
        .expect("the refused fill left no decided row");
    assert_eq!(denied.decision.as_deref(), Some("denied"));
    let requested = audit
        .iter()
        .find(|r| r.phase == "requested" && r.action.contains("polite"))
        .expect("the refused fill left no requested row");
    assert_eq!(requested.actor, "external tool “external-control-test”");
}

#[test]
fn a_denied_submit_is_actually_denied_and_lands_in_the_audit_log() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();
    let (pane_id, output) = ws.open_shell();

    let mut rule = rules_engine::PolicyRule::new(
        "No deploys from outside",
        rules_engine::Pattern::Prefix {
            prefix: "deploy.sh".to_string(),
        },
        rules_engine::Effect::Deny,
    );
    rule.reason = "Deploys are not run from outside Tervin.".to_string();
    ws.state.rules.add_rule(rule);

    let mut client = ws.serve();
    let response = client.call(json!({
        "verb": "send-text",
        "pane_id": pane_id.as_str(),
        "text": "deploy.sh prod",
        "submit": true,
        "tool": "ci-script",
    }));

    // The caller is told no, and told why — the rule's own words, not a generic no.
    assert_eq!(response["ok"], json!(false), "{response}");
    assert_eq!(
        response["error"],
        json!("Deploys are not run from outside Tervin."),
    );

    // The command never reached the PTY. Anchored to an ordering rather than a
    // sleep: a later allowed submit lands, and the denied bytes are still absent —
    // both go through the same single door, so arrival order is write order.
    let allowed = client.call(json!({
        "verb": "send-text",
        "pane_id": pane_id.as_str(),
        "text": "printf 'sentinel %s\\n' done",
        "submit": true,
        "tool": "ci-script",
    }));
    assert_eq!(allowed["ok"], json!(true), "{allowed}");
    wait_for_output(&output, "sentinel done");
    let seen = snapshot(&output);
    assert!(
        !seen.contains("deploy.sh"),
        "a denied submit reached the pane anyway:\n{seen}"
    );

    // Both halves of the story are in the audit: the ask, in the external actor's
    // own frame, and the refusal with the rule's reason — the same two rows, in the
    // same words, a refused trigger leaves.
    let audit = ws
        .state
        .store
        .recent_audit(20)
        .expect("could not read the audit");
    let requested = audit
        .iter()
        .find(|r| r.phase == "requested" && r.action == "deploy.sh prod")
        .expect("the denied submit left no requested row");
    assert_eq!(requested.actor, "external tool “ci-script”");
    let decided = audit
        .iter()
        .find(|r| r.phase == "decided" && r.action == "deploy.sh prod")
        .expect("the denied submit left no decided row");
    assert_eq!(decided.decision.as_deref(), Some("denied"));
    assert_eq!(
        decided.detail.as_deref(),
        Some("Deploys are not run from outside Tervin.")
    );
}

#[test]
fn a_submit_replaces_whatever_was_left_at_the_prompt_rather_than_joining_it() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();
    let (pane_id, output) = ws.open_shell();
    let mut client = ws.serve();

    // The composition the gate could not see: a fill is ungated by design — it cannot
    // execute — so anything may be left at the prompt, including a comment that
    // swallows whatever is typed after it. Run, this prints JOIN-ED-; typed, the echo
    // shows the quoted source, in which that string never appears.
    let filled = client.call(json!({
        "verb": "send-text",
        "pane_id": pane_id.as_str(),
        "text": "printf 'JOIN%s' -ED- #",
        "tool": "external-control-test",
    }));
    assert_eq!(filled["ok"], json!(true), "{filled}");
    // The echo is the pty saying the bytes are sitting at the prompt, which is what
    // makes the submit below land on a line that is not empty.
    wait_for_output(&output, "printf 'JOIN%s' -ED- #");

    // One command through the gate, on a prompt holding another. The rules read
    // `printf 'ctl alone %s\n' ok` and the audit records that; the shell has to run
    // the same line, not this one appended to the one above.
    let submitted = client.call(json!({
        "verb": "send-text",
        "pane_id": pane_id.as_str(),
        "text": "printf 'ctl alone %s\\n' ok",
        "submit": true,
        "tool": "external-control-test",
    }));
    assert_eq!(submitted["ok"], json!(true), "{submitted}");
    assert_eq!(submitted["submitted"], json!(true));

    // The allowed command ran on its own: `ctl alone ok` is what running it prints,
    // and it cannot print at all while the `#` above is still in front of it.
    wait_for_output(&output, "ctl alone ok");
    let seen = snapshot(&output);
    assert!(
        !seen.contains("JOIN-ED-"),
        "the text left at the prompt ran under the allowed command's decision:\n{seen}"
    );

    // And the record is a record of what happened: the decided row names the command
    // the pane actually ran, with nothing else joined to it.
    let audit = ws
        .state
        .store
        .recent_audit(20)
        .expect("could not read the audit");
    let decided = audit
        .iter()
        .find(|r| r.phase == "decided" && r.action.contains("ctl alone"))
        .expect("the allowed submit left no decided row");
    assert_eq!(decided.decision.as_deref(), Some("allowed"));
    assert_eq!(decided.action, "printf 'ctl alone %s\\n' ok");
}

#[test]
fn a_control_character_that_would_run_the_line_is_refused_like_a_return() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();
    let (pane_id, output) = ws.open_shell();
    let mut client = ws.serve();

    // 0x0F is readline's operate-and-get-next and zsh's accept-line-and-down-history:
    // it runs the line without being a return, so a fill carrying it would execute
    // while the audit row read "nothing ran". The execution itself was observed on a
    // real interactive zsh rather than here — the pane below is `/bin/sh`, and what is
    // asserted is Tervin's refusal, which does not depend on which shell is at the far
    // end and must not. Run, this prints RAN-BY-CTRL-O-.
    let refused = client.call(json!({
        "verb": "send-text",
        "pane_id": pane_id.as_str(),
        "text": "printf 'RAN%s' -BY-CTRL-O-\u{000F}",
        "tool": "external-control-test",
    }));
    assert_eq!(refused["ok"], json!(false), "{refused}");
    let reason = refused["error"]
        .as_str()
        .expect("the refusal has no reason");
    assert!(
        reason.contains("control character") && reason.contains("U+000F"),
        "the refusal does not name what was refused: {reason}"
    );

    // Anchored to an ordering rather than a sleep, as the return case is: a later fill
    // through the same door arrives, and nothing of the refused payload is in front of
    // it — neither the command's output nor its echo, because nothing was written.
    let marker = client.call(json!({
        "verb": "send-text",
        "pane_id": pane_id.as_str(),
        "text": "AFTER-THE-CONTROL-BYTE",
        "tool": "external-control-test",
    }));
    assert_eq!(marker["ok"], json!(true), "{marker}");
    wait_for_output(&output, "AFTER-THE-CONTROL-BYTE");
    let seen = snapshot(&output);
    assert!(
        !seen.contains("RAN-BY-CTRL-O-") && !seen.contains("BY-CTRL-O"),
        "a refused payload still reached the pane:\n{seen}"
    );

    // On the record in the external actor's frame, exactly as a smuggled return is.
    let audit = ws
        .state
        .store
        .recent_audit(10)
        .expect("could not read the audit");
    let decided = audit
        .iter()
        .find(|r| r.phase == "decided" && r.action.contains("BY-CTRL-O"))
        .expect("the refused fill left no decided row");
    assert_eq!(decided.decision.as_deref(), Some("denied"));
    let requested = audit
        .iter()
        .find(|r| r.phase == "requested" && r.action.contains("BY-CTRL-O"))
        .expect("the refused fill left no requested row");
    assert_eq!(requested.actor, "external tool “external-control-test”");
}

/// A pane sitting at a prompt that does not echo — the arrangement `sudo` puts one in.
///
/// `stty -echo` around a `read` rather than a real `sudo`, for the reason
/// `secure_input_capture.rs` gives: a real one would want the password of whoever is
/// running the suite, and `crates/terminal-core/tests/secure_input.rs` is where the four
/// real implementations' `tcsetattr` is recorded. What the pty watcher reads is the line
/// discipline, which is the same either way and is the only thing this pane has to be
/// right about.
///
/// **`secret=[…]` is what turns the negative below into a measurement.** With echo off
/// the kernel puts arriving bytes on no screen at all, so "the canary is not in the
/// output" would be equally true of a pane the text did reach. Printing `$secret` once
/// echo is back names what the unechoed read actually consumed — the process that would
/// have received the bytes saying whether it did, instead of a search where they were
/// never going to appear.
///
/// The trailing `read _done` holds the shell open past `stty echo`, for the reason its
/// twin gives: the watcher polls the master, and a shell that exits a millisecond after
/// the restore can be gone before the restore is observed.
const PASSWORD_PROMPT: &str = "printf 'Password: '; stty -echo; read secret; stty echo; \
     printf '\\nsecret=[%s]\\n' \"$secret\"; read _done";

/// Nothing from outside this window may land on a line the user cannot see.
///
/// `AppState::is_secure_input` is the host's record that a pane's pty has stopped
/// echoing, and until this test `ctl` never asked it: an external tool could fill — or,
/// through the gate, submit into — a pane sitting at a `sudo` prompt. That is not an
/// ordinary unwanted fill one layer down. The picker rule's whole safeguard is that the
/// text lands at your prompt, where you read it before anything runs it; at an unechoed
/// read there is no line to read, the bytes are invisible, and the process waiting on
/// them is one whose next act is to decide with the answer. It is the same fact the
/// window's broadcast fan-out stops on and the same one `commands::save_scrollback`
/// prints its refusal for, asked one layer further out.
///
/// Both forms are asserted, because they fail differently: the fill is ungated by
/// design and would simply arrive, and the submit would arrive carrying a return — which
/// at a `read` is the answer, so an allowed `printf` becomes a password of the attacker's
/// choosing handed to `sudo`.
#[test]
fn text_from_outside_never_reaches_a_pane_reading_a_password() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();
    let (pane_id, output) = ws.open_shell_running(PASSWORD_PROMPT);
    let mut client = ws.serve();

    wait_for_output(&output, "Password: ");
    wait_for_secure_input(&ws.state, &pane_id, true, &output);

    // The fill form, which is ungated by the rules on purpose — the picker rule is that
    // it cannot execute — and is exactly what has nowhere to be read here.
    let refused_fill = client.call(json!({
        "verb": "send-text",
        "pane_id": pane_id.as_str(),
        "text": "AT-THE-PROMPT-FILL",
        "tool": "external-control-test",
    }));
    assert_eq!(refused_fill["ok"], json!(false), "{refused_fill}");
    let reason = refused_fill["error"]
        .as_str()
        .expect("the refusal has no reason");
    assert!(
        reason.contains("does not echo") && reason.contains("nothing was sent"),
        "the refusal does not say what happened and why: {reason}"
    );

    // And the submit form, refused before the rules are asked: `printf` is low risk and
    // would be allowed, and being allowed is what would put a return into the `read`.
    let refused_submit = client.call(json!({
        "verb": "send-text",
        "pane_id": pane_id.as_str(),
        "text": "printf 'AT-THE-PROMPT-%s' SUBMIT",
        "submit": true,
        "tool": "external-control-test",
    }));
    assert_eq!(refused_submit["ok"], json!(false), "{refused_submit}");
    assert_eq!(refused_submit["error"], refused_fill["error"]);

    // The user answers the prompt, through the single door every write uses — so the
    // pane is demonstrably reachable, and the refusals above were a decision rather
    // than a pane that could not be written to.
    ws.state
        .pane_write(&pane_id, b"ANSWER\n")
        .expect("could not answer the prompt");
    wait_for_output(&output, "secret=[");
    let seen = snapshot(&output);
    assert!(
        seen.contains("secret=[ANSWER]"),
        "the unechoed read received something other than what the user typed:\n{seen}"
    );
    assert!(
        !seen.contains("AT-THE-PROMPT"),
        "text from outside reached a pane reading a password:\n{seen}"
    );

    // The gate opens again with the prompt. A refusal that outlived the prompt would be
    // the surface silently dead from the session's first `sudo` onwards.
    wait_for_secure_input(&ws.state, &pane_id, false, &output);
    let allowed = client.call(json!({
        "verb": "send-text",
        "pane_id": pane_id.as_str(),
        "text": "GATE-REOPENED",
        "tool": "external-control-test",
    }));
    assert_eq!(allowed["ok"], json!(true), "{allowed}");
    wait_for_output(&output, "GATE-REOPENED");

    // Both refusals are on the record, in the external actor's own frame — the same two
    // rows, in the same words, every other refusal on this path writes.
    let audit = ws
        .state
        .store
        .recent_audit(20)
        .expect("could not read the audit");
    for canary in ["AT-THE-PROMPT-FILL", "AT-THE-PROMPT-%s"] {
        let requested = audit
            .iter()
            .find(|r| r.phase == "requested" && r.action.contains(canary))
            .unwrap_or_else(|| panic!("the refused send of {canary} left no requested row"));
        assert_eq!(requested.actor, "external tool “external-control-test”");
        let decided = audit
            .iter()
            .find(|r| r.phase == "decided" && r.action.contains(canary))
            .unwrap_or_else(|| panic!("the refused send of {canary} left no decided row"));
        assert_eq!(decided.decision.as_deref(), Some("denied"));
        assert!(
            decided
                .detail
                .as_deref()
                .is_some_and(|detail| detail.contains("does not echo")),
            "the decided row does not say why: {:?}",
            decided.detail
        );
    }
}

#[test]
fn read_block_returns_the_block_over_the_socket_and_names_an_id_it_does_not_have() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();

    // A real Block in the real store — the same `upsert_block` a finished command
    // takes — so what comes back over the wire is a row that went through SQLite and
    // not a value this test handed the handler.
    let mut block = block_engine::Block::new(
        PaneId::new(),
        SessionId::new(),
        "cargo test --workspace",
        "/tmp/a-project",
        "local",
    );
    block.status = block_engine::BlockStatus::Failed;
    block.exit_code = Some(101);
    block.output.inline = b"error[E0308]: mismatched types\n".to_vec();
    block.output.total_bytes = block.output.inline.len() as u64;
    ws.state
        .store
        .upsert_block(&block)
        .expect("could not record the Block");

    let mut client = ws.serve();
    let response = client.call(json!({
        "verb": "read-block",
        "block_id": block.id.as_str(),
    }));
    assert_eq!(response["ok"], json!(true), "{response}");

    // The fields a script branches on, in the shape `docs/AGENTS.md` and the manual
    // page document: the command, how it ended, and the output as base64 rather than
    // as a per-byte array.
    let returned = &response["block"];
    assert_eq!(returned["id"], json!(block.id.as_str()));
    assert_eq!(returned["command"], json!("cargo test --workspace"));
    assert_eq!(returned["status"], json!("failed"));
    assert_eq!(returned["exit_code"], json!(101));
    let inline = returned["output"]["inline"]
        .as_str()
        .expect("the output is not a base64 string");
    use base64::Engine as _;
    let decoded = base64::engine::general_purpose::STANDARD
        .decode(inline)
        .expect("the output did not decode");
    assert_eq!(
        String::from_utf8_lossy(&decoded),
        "error[E0308]: mismatched types\n"
    );

    // An id this workspace has no Block for is the stated refusal, naming the id back:
    // a script that mistypes one must not read an empty answer as an empty Block.
    let missing = client.call(json!({ "verb": "read-block", "block_id": "blk_not_here" }));
    assert_eq!(missing["ok"], json!(false), "{missing}");
    assert_eq!(
        missing["error"],
        json!("No Block blk_not_here in this workspace.")
    );

    // And the same round trip from the binary a script actually runs, since the man
    // page documents `tervin ctl read-block <id>` rather than the wire.
    let (code, stdout, stderr) = run_ctl(ws.home(), &["read-block", block.id.as_str()]);
    assert_eq!(code, Some(cli::EXIT_OK), "{stderr}");
    let piped: Value = serde_json::from_str(stdout.trim()).expect("stdout was not JSON");
    assert_eq!(piped["block"]["command"], json!("cargo test --workspace"));

    // A refusal leaves stdout empty and the reason on stderr, so a pipe never parses
    // the apology as data.
    let (code, stdout, stderr) = run_ctl(ws.home(), &["read-block", "blk_not_here"]);
    assert_eq!(code, Some(cli::EXIT_FAILED));
    assert_eq!(stdout, "");
    assert!(stderr.contains("No Block blk_not_here"), "{stderr}");
}

#[test]
fn a_submit_the_rules_allow_reaches_the_pane() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();
    let (pane_id, output) = ws.open_shell();
    let mut client = ws.serve();

    // `printf` is low risk under the default rules, so this is the whole allowed
    // path: gate, single door, pty, shell, output.
    let response = client.call(json!({
        "verb": "send-text",
        "pane_id": pane_id.as_str(),
        "text": "printf 'ctl proof %s\\n' ok",
        "submit": true,
        "tool": "external-control-test",
    }));
    assert_eq!(response["ok"], json!(true), "{response}");
    assert_eq!(response["submitted"], json!(true));

    // Not the echo: `ctl proof ok` is what running the command prints, and the
    // echoed source — `'ctl proof %s\n' ok` — never contains it.
    wait_for_output(&output, "ctl proof ok");

    // An unattended actor ran something; the record says who asked and what was
    // decided, exactly as it does when a trigger runs something.
    let audit = ws
        .state
        .store
        .recent_audit(10)
        .expect("could not read the audit");
    let decided = audit
        .iter()
        .find(|r| r.phase == "decided" && r.action.contains("ctl proof"))
        .expect("the allowed submit left no decided row");
    assert_eq!(decided.decision.as_deref(), Some("allowed"));
}

#[test]
fn open_tab_outside_the_project_and_home_is_refused_and_never_reaches_the_window() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();

    // The window's half of the verb is the `open_tab` seam; recording it is what
    // lets "never reaches the window" be an observation rather than an inference.
    let handed: Arc<Mutex<Vec<Option<std::path::PathBuf>>>> = Arc::new(Mutex::new(Vec::new()));
    let recorder = Arc::clone(&handed);
    let mut client = ws.serve_with(Arc::new(move |cwd| {
        recorder
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .push(cwd.map(|p| p.to_path_buf()));
    }));

    // `/` is outside the open project and outside the temporary home — the same
    // containment a `tervin://project` link is held to.
    let refused = client.call(json!({ "verb": "open-tab", "cwd": "/", "tool": "ci-script" }));
    assert_eq!(refused["ok"], json!(false), "{refused}");
    let reason = refused["error"]
        .as_str()
        .expect("the refusal has no reason");
    assert!(
        reason.contains("outside"),
        "the refusal does not say why: {reason}"
    );
    assert!(
        handed.lock().unwrap_or_else(|e| e.into_inner()).is_empty(),
        "a refused open-tab still reached the window"
    );

    // And the refusal is on the record, in the external actor's own frame.
    let audit = ws
        .state
        .store
        .recent_audit(10)
        .expect("could not read the audit");
    let requested = audit
        .iter()
        .find(|r| r.phase == "requested" && r.action.starts_with("open-tab"))
        .expect("the refused open-tab left no requested row");
    assert_eq!(requested.actor, "external tool “ci-script”");
    let decided = audit
        .iter()
        .find(|r| r.phase == "decided" && r.action.starts_with("open-tab"))
        .expect("the refused open-tab left no decided row");
    assert_eq!(decided.decision.as_deref(), Some("denied"));

    // A directory inside the home passes the same rule, and what the window is
    // handed is the canonicalised path the rule accepted — not the request's text.
    let inside = dirs::home_dir()
        .expect("the test set HOME")
        .join("a-project");
    std::fs::create_dir_all(&inside).expect("could not make a directory in the home");
    let allowed = client.call(json!({
        "verb": "open-tab",
        "cwd": inside.display().to_string(),
        "tool": "ci-script",
    }));
    assert_eq!(allowed["ok"], json!(true), "{allowed}");
    assert_eq!(allowed["handed_to"], json!("window"));
    let seen = handed.lock().unwrap_or_else(|e| e.into_inner()).clone();
    assert_eq!(
        seen,
        vec![Some(inside.canonicalize().expect("the directory exists"))],
        "the window was handed something other than the validated directory"
    );
}

// ------------------------------------------------------------------ the tervin ctl CLI

/// The real binary, which is what `tervin ctl` means outside this suite.
fn tervin() -> std::path::PathBuf {
    std::path::PathBuf::from(env!("CARGO_BIN_EXE_tervin"))
}

/// Run `tervin ctl …` with `HOME` pointed at a workspace's temporary home.
///
/// The override matters even though the test process already set `HOME`: it is the
/// whole mechanism by which the client's `socket_path()` and the server's bind agree,
/// and passing it explicitly keeps that true if these tests ever stop sharing one
/// process-wide value.
fn run_ctl(home: &std::path::Path, args: &[&str]) -> (Option<i32>, String, String) {
    let out = std::process::Command::new(tervin())
        .arg("ctl")
        .args(args)
        .env("HOME", home)
        .output()
        .expect("could not run the tervin binary");
    (
        out.status.code(),
        String::from_utf8_lossy(&out.stdout).into_owned(),
        String::from_utf8_lossy(&out.stderr).into_owned(),
    )
}

#[test]
fn tervin_ctl_list_panes_round_trips_the_real_socket_from_the_real_binary() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();
    let (pane_id, _output) = ws.open_shell();
    let _client = ws.serve();

    let (code, stdout, stderr) = run_ctl(ws.home(), &["list-panes"]);
    assert_eq!(code, Some(cli::EXIT_OK), "{stderr}");
    // One JSON line on stdout, verbatim from the server — what a script pipes into
    // jq: `ok`, and the pane opened above under the id the window knows it by.
    let response: Value = serde_json::from_str(stdout.trim()).expect("stdout was not JSON");
    assert_eq!(response["ok"], json!(true), "{response}");
    let ids: Vec<&str> = response["panes"]
        .as_array()
        .expect("panes is not an array")
        .iter()
        .filter_map(|p| p["id"].as_str())
        .collect();
    assert!(
        ids.contains(&pane_id.as_str()),
        "the pane opened here is not in the rows: {ids:?}"
    );
}

#[test]
fn tervin_ctl_send_text_fills_without_running_and_submit_routes_through_the_gate() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();
    let (pane_id, output) = ws.open_shell();
    let _client = ws.serve();

    // The submit first, while the prompt is empty: `--submit` reaches the wire as
    // `submit: true`, the rules allow `printf`, and the proof of the run is the
    // command's own output — a string the echoed source never contains. First because
    // the fill below deliberately leaves unrun text at the prompt, and a submit
    // landing after it would run the concatenation of the two.
    let (code, stdout, stderr) = run_ctl(
        ws.home(),
        &[
            "send-text",
            "--pane",
            pane_id.as_str(),
            "--submit",
            "printf 'cli proof %s\\n' ok",
        ],
    );
    assert_eq!(code, Some(cli::EXIT_OK), "{stderr}");
    let response: Value = serde_json::from_str(stdout.trim()).expect("stdout was not JSON");
    assert_eq!(response["submitted"], json!(true), "{response}");
    wait_for_output(&output, "cli proof ok");

    // The fill, in the socket tests' own unmistakable shape: run, it prints
    // RAN-VIA-CLI-; typed, the echo shows the quoted source, which never contains it.
    let (code, stdout, stderr) = run_ctl(
        ws.home(),
        &[
            "send-text",
            "--pane",
            pane_id.as_str(),
            "printf 'RAN%s' -VIA-CLI-",
        ],
    );
    assert_eq!(code, Some(cli::EXIT_OK), "{stderr}");
    let response: Value = serde_json::from_str(stdout.trim()).expect("stdout was not JSON");
    assert_eq!(response["submitted"], json!(false), "{response}");
    wait_for_output(&output, "printf 'RAN%s' -VIA-CLI-");
    std::thread::sleep(GRACE);
    assert!(
        !snapshot(&output).contains("RAN-VIA-CLI-"),
        "a CLI fill executed: send-text without --submit carried a return"
    );

    // The transport named itself: the audit's requested row carries the CLI's own
    // self-report inside the frame that keeps it from reading as the user.
    let audit = ws
        .state
        .store
        .recent_audit(10)
        .expect("could not read the audit");
    let requested = audit
        .iter()
        .find(|r| r.phase == "requested" && r.action.contains("cli proof"))
        .expect("the CLI submit left no requested row");
    assert_eq!(requested.actor, "external tool “tervin ctl”");
}

#[test]
fn with_no_socket_tervin_ctl_names_both_reasons_and_exits_not_running() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();

    // No serve: off is the default, so this is what the first script anyone writes
    // meets. The answer has to name both possibilities — not running, switched off —
    // because from outside they are the same absent socket, and it has to point at
    // the switch rather than leave the reader to find it.
    let (code, stdout, stderr) = run_ctl(ws.home(), &["list-panes"]);
    assert_eq!(code, Some(cli::EXIT_NOT_RUNNING), "{stderr}");
    assert_eq!(
        stdout, "",
        "a refusal must leave stdout empty, or a script parses the apology as data"
    );
    assert!(stderr.contains("not running"), "{stderr}");
    assert!(stderr.contains("external control"), "{stderr}");
    assert!(stderr.contains("Settings"), "{stderr}");
}

/// The switch Settings draws is the switch the Apple-event verbs consult.
///
/// Slice 34.1d made the stored row the gate for a second transport — the two verbs the
/// scripting dictionary declares, which are registered once at startup and go on being
/// delivered whatever a socket is doing — while Settings kept drawing its tick from
/// whether a socket is bound. Those are two different questions, and the state below is
/// where they part company: a bind that fails at launch leaves the row saying on and
/// nothing listening, so the box read unticked under copy that says "Off, there is no
/// socket, and both verbs refuse in words naming this switch" while `osascript -e 'tell
/// application "Tervin" to new tab'` opened a tab with a login shell in it. A capability
/// the interface actively denies having is the case the honesty rule exists for.
///
/// The bind is made to fail the way a bind fails — a directory sitting at the socket's
/// own path, which `remove_file` cannot clear and `bind` cannot use — rather than by
/// stubbing the error, so `start_if_enabled` takes the same `Err` arm `run` handles.
#[test]
fn what_settings_draws_is_the_switch_the_apple_verbs_consult() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();

    // The row a previous session's toggle left on, and a socket path that cannot be
    // bound. Together they are the state `lib.rs` answers with "The setting is still on".
    ws.state
        .store
        .kv_set(CTL_KEY, "on")
        .expect("could not write the setting");
    let socket = ctl::socket_path();
    std::fs::create_dir_all(&socket).expect("could not block the socket path");

    let failed = ctl::start_if_enabled(&ws.state, ws.deps())
        .expect_err("a directory at the socket path did not stop the bind");
    assert!(
        !ctl::status(&ws.state).listening,
        "a failed bind reported a listener: {failed}"
    );

    // The claim. What the checkbox is drawn from and what both verbs ask before they
    // act are one answer, so there is no state in which the box reads off while a verb
    // acts — whatever a socket is or is not doing.
    let status = ctl::status(&ws.state);
    assert_eq!(
        status.enabled,
        ctl::is_enabled(&ws.state.store),
        "Settings draws its tick from a different answer than the verbs consult"
    );

    // And the behaviour under it, so the equality above is not two names for one wrong
    // value: with the row on, `new tab` really does hand the window a tab, which is the
    // capability the box now says is there.
    let opened: Arc<Mutex<Vec<Option<std::path::PathBuf>>>> = Arc::new(Mutex::new(Vec::new()));
    let recorder = Arc::clone(&opened);
    let deps = ctl::CtlDeps::for_state(
        &ws.state,
        Arc::new(move |cwd: Option<&std::path::Path>| {
            recorder
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .push(cwd.map(|p| p.to_path_buf()))
        }),
    );
    tervin_app::scripting_new_tab(&deps, None).expect("a script was refused while the row said on");
    assert_eq!(
        opened.lock().unwrap_or_else(|e| e.into_inner()).len(),
        1,
        "the window was not asked for a tab, so this state proves nothing"
    );
    assert!(
        status.enabled,
        "the box reads off while a script opens tabs — the state this test exists for"
    );

    // The way out of it, which the old drawing made unreachable: a box that reads on is
    // a box you can turn off, and turning it off closes the transport that was still
    // open. `apply` has no listener to stop here, which is the point — the row is the
    // gate, and writing it is what shuts the verbs.
    let off = ctl::apply(&ws.state, ws.deps(), false).expect("could not switch it off");
    assert!(!off.enabled && !off.listening);
    let refused = tervin_app::scripting_new_tab(&deps, None)
        .expect_err("a script opened a tab after the switch was turned off");
    assert_eq!(refused, ctl::SWITCHED_OFF);

    std::fs::remove_dir_all(&socket).expect("could not clear the blocked socket path");
}
