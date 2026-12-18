//! Blocks, end to end, through the real pipeline.
//!
//! This is the test that says whether Tervin's headline feature actually works
//! when someone opens the app. It exercises every layer with nothing stubbed:
//!
//! real zsh → automatic `ZDOTDIR` injection → OSC markers → the escape tap →
//! `BlockBuilder` → a finished `Block`
//!
//! The unit tests cover each of those in isolation against synthetic input. Only
//! this one proves they compose, and that injection reaches a shell that was
//! never configured for Tervin.

use block_engine::{
    BlockBuilder, BlockEvent, BlockStatus, MissingMark, NestedKind, PaneIntegration,
};
use shell_integration::{InjectionMode, Shell};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use terminal_core::{PtyConfig, PtyEvent, ShellSignal};
use tervin_core::{PaneId, SessionId};

/// Generous, because a login shell sources the user's rc files — which on a real
/// machine can mean a version manager and a completion framework. It bounds waiting
/// for a prompt as well as waiting for a Block, because those are the same question
/// asked twice and this file used to answer them on two different clocks.
///
/// The second clock was five seconds. When the first prompt did not arrive inside
/// it, a *timeout* was recorded as the answer "this shell does not report prompts",
/// and from there commands were typed into a shell nobody had observed to be ready.
/// `wait_for_prompt` below explains what zsh does to input typed that early: it
/// discards it. The visible result was an empty Block list and a failure that read
/// as if the pipeline were broken, in a different test each run.
///
/// That clock did not *cause* the slow shells — [`ONE_SHELL_AT_A_TIME`] has what
/// did, and shells that lose there sit for far longer than five seconds. What the
/// clock did was turn a slow shell into a lie about the product. Both had to go.
///
/// The measured first prompt is 485ms with nothing else running, so this is roughly
/// sixty times the cost of the thing being waited for. It is only ever reached when
/// something is actually wrong, and [`Ready`] is what keeps that case from being
/// read as data.
const TIMEOUT: Duration = Duration::from_secs(30);

/// What waiting for a prompt established.
///
/// These three were one `bool`, and collapsing them is what made this file flaky:
/// `false` meant both "this shell does not report prompts" and "the stopwatch ran
/// out", and only the first of those is an answer.
enum Ready {
    /// A prompt marker arrived. The shell has drawn and is reading.
    Prompt,
    /// The session ended. Nothing further will arrive.
    Gone,
    /// Nothing arrived within [`TIMEOUT`]. The shell's state is unknown.
    Unknown,
}

/// One shell at a time, across every test in this file.
///
/// Each of them starts a **login** zsh, which sources the user's real rc files —
/// that is the claim, and a shell with no user configuration would not be the shell
/// worth testing. Those files are not the test's to control, and they are not safe
/// to run eight times at once.
///
/// Measured here, under `cargo test --workspace` on a machine whose `.zshrc` loads
/// oh-my-zsh: six of eight concurrent shells drew a prompt in well under a second
/// and two sat for **thirty seconds flat** without emitting `133;A` at all. Not
/// slow — stopped. That is the shape the flake always had: a different test each
/// run, always with no Blocks, always passing when run alone.
///
/// The obvious mechanism is `compinit` contending on one `~/.zcompdump`, which
/// oh-my-zsh runs on every login, but that was not proven and is written here as
/// the suspect rather than the finding. What is certain is that the shells were
/// concurrent and that removing the concurrency removed the failure.
///
/// So the contention is removed rather than the configuration. Serial is also what
/// the tests describe: a person opens a pane, not eight. The cost is the sum rather
/// than the maximum, which on this file is seconds.
///
/// A poisoned lock is taken anyway. The test that panicked has already failed, and
/// turning that into seven more failures hides which one broke.
static ONE_SHELL_AT_A_TIME: Mutex<()> = Mutex::new(());

/// A scratch directory that cleans itself up.
struct Scratch(std::path::PathBuf);

/// Handed out once per scratch directory, so that no two of them can be the same.
static SCRATCH: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

impl Scratch {
    fn new(tag: &str) -> Self {
        let dir = std::env::temp_dir().join(format!(
            "tervin-e2e-{tag}-{}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos(),
            // The wall clock steps in microseconds and two test threads fit inside one
            // of them, so pid and clock alone are not a unique name; `injection.rs`'s
            // `uuid_like` records the failure that came of it. The tag narrows it and
            // does not close it — `Scratch::new("bare-user-zdotdir")` is written twice
            // in this file, in two tests that run at the same time.
            SCRATCH.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }

    /// A scratch directory that stands in for a user's own zsh configuration, holding
    /// nothing but an empty `.zshrc`.
    ///
    /// **The empty file is the whole point of this constructor.** A directory with no
    /// startup file in it is not "a user with no configuration" to zsh — it is a user
    /// who has never logged in, and an interactive zsh greets that with
    /// `zsh-newuser-install`, a full-screen wizard that waits for a keypress. Under a
    /// pty, which is what these tests give it, nothing arrives and the shell never
    /// reaches a prompt: the first Linux run of this suite failed here with the wizard's
    /// own text in the captured output, including the line telling us the fix —
    /// "To prevent this, execute: touch <dir>/.zshrc".
    ///
    /// It stays bare in the sense the callers need. What they are avoiding is the
    /// contributor's *own* dotfiles — a machine whose `.zshrc` sources the hook produces
    /// a nested zsh that reports perfectly well, and demanding otherwise would fail a
    /// correct pane. An empty file sources nothing and defines nothing, so the shell is
    /// in the same position as the far side of an `ssh` hop, which is the position the
    /// callers describe.
    fn bare_zdotdir() -> Self {
        let scratch = Self::new("bare-user-zdotdir");
        std::fs::write(scratch.path().join(".zshrc"), "").unwrap();
        scratch
    }

    fn path(&self) -> &std::path::Path {
        &self.0
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        std::fs::remove_dir_all(&self.0).ok();
    }
}

/// A real, injected shell plus everything needed to read Blocks out of it.
///
/// **Destructure every field by name.** `Scratch` deletes its directory on drop, and
/// the injected `ZDOTDIR` has to outlive the shell reading from it — so `..` here does
/// not ignore the last two fields, it removes the shell's configuration out from under
/// it. Written down because it has already happened once: every zsh in this file then
/// started a login shell with no injection and sat for the full timeout without ever
/// drawing a prompt, which reads exactly like a broken pipeline.
struct Injected {
    session: terminal_core::PtySession,
    rx: mpsc::Receiver<PtyEvent>,
    builder: BlockBuilder,
    zdotdir: Scratch,
    spill: Scratch,
}

/// Open an unconfigured shell with automatic injection, exactly as a pane does.
fn injected_shell(shell_program: &str, shell: Shell) -> Injected {
    injected_shell_in(shell_program, shell, None)
}

/// The same, with somewhere other than `$HOME` standing in for the user's own zsh
/// configuration.
///
/// Most tests leave this alone, because sourcing the real rc files is half of
/// what they claim: injection has to survive a machine with oh-my-zsh on it. The
/// exceptions are the two nested-shell tests, whose subject is what a *second*
/// shell in the pane inherits — on a contributor whose own `.zshrc` sources the
/// hook, a nested zsh legitimately keeps reporting, so the loss they assert would
/// not exist there and they would be asserting the machine rather than the
/// product — and the burst test, whose subject is byte-for-byte capture and which
/// anything a user's `preexec` prints would land inside.
fn injected_shell_in(
    shell_program: &str,
    shell: Shell,
    user_zdotdir: Option<&std::path::Path>,
) -> Injected {
    let env: Vec<(String, String)> = user_zdotdir
        .map(|dir| vec![("TERVIN_USER_ZDOTDIR".to_string(), dir.display().to_string())])
        .unwrap_or_default();
    injected_shell_with(shell_program, shell, &env)
}

/// The same again, over any environment the caller wants on top of the injection's.
///
/// `TERVIN_USER_ZDOTDIR` is how a zsh test stands somewhere else in for the user's
/// configuration; `HOME` is how a bash test does, because a login bash reads
/// `.bash_profile` from there and knows nothing about `ZDOTDIR`. One function for both,
/// so the two do not drift in how faithfully they build the launch.
fn injected_shell_with(
    shell_program: &str,
    shell: Shell,
    extra_env: &[(String, String)],
) -> Injected {
    let scratch = Scratch::new("inject");
    let spill = Scratch::new("spill");

    let injection = shell_integration::prepare_injection(
        shell,
        shell_program,
        scratch.path(),
        InjectionMode::Automatic,
    );
    assert!(
        injection.unavailable.is_none(),
        "injection unavailable: {:?}",
        injection.unavailable
    );

    let pane = PaneId::new();
    let mut config = PtyConfig::command(
        pane.clone(),
        shell_program,
        // Login+interactive, which is how Tervin opens a pane.
        vec!["-l".to_string()],
        Some(std::env::temp_dir().display().to_string()),
    );
    // Through `apply_args`, exactly as `pty_spawn` does. Building the list here
    // instead is what hid the bash defect for the whole life of this file: the
    // obvious concatenation produces `bash --init-file W -i -l`, and a login bash
    // reads no init file at all, so the wrapper never ran and no Block ever formed.
    config.args = injection.apply_args(&config.args);
    config.env.extend(injection.env.clone());
    // After the injection's own values, because the last assignment wins and these are
    // the overrides.
    config.env.extend(extra_env.iter().cloned());
    config.cols = 100;
    config.rows = 30;

    let (tx, rx) = mpsc::channel::<PtyEvent>();
    let session = spawn_session(config, tx);

    let builder = BlockBuilder::new(
        pane,
        SessionId::new(),
        std::env::temp_dir().display().to_string(),
        spill.path().to_path_buf(),
    );

    Injected {
        session,
        rx,
        builder,
        zdotdir: scratch,
        spill,
    }
}

/// Run commands in an injected shell and collect the Blocks that form.
fn blocks_from(shell_program: &str, shell: Shell, commands: &[&str]) -> Vec<block_engine::Block> {
    let _serial = ONE_SHELL_AT_A_TIME
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    // Named, not `..`: the two directories are guards, and dropping them here would
    // delete the shell's injected configuration before it reads it.
    let Injected {
        session,
        rx,
        mut builder,
        zdotdir: _zdotdir,
        spill: _spill,
    } = injected_shell(shell_program, shell);

    let mut finished: Vec<block_engine::Block> = Vec::new();

    // Wait for the shell to say it is ready, rather than betting on how long that
    // takes. One command at a time, each typed into a drawn prompt, so each forms
    // its own Block.
    //
    // Nothing is ever typed into a shell that has not been observed ready. That is
    // the whole repair: a command sent early is not delayed, it is eaten, and the
    // run then reports an empty Block list — an accusation against the pipeline for
    // something the harness did.
    //
    // The exact marker, from every shell. `133;B` is the shell saying it is
    // reading; `133;A` only says it has begun drawing, and the gap between them is
    // the window in which typed input is discarded. bash used to be given the
    // weaker signal plus a settling delay, on the belief that it could not send
    // `133;B` — it can, and the reason it was not sending one is the reason this
    // file now builds its argument list through `apply_args`.
    let mut ready = wait_for_prompt(&rx, &mut builder, &mut finished);
    let mut typed = 0usize;
    for command in commands {
        if !matches!(ready, Ready::Prompt) {
            break;
        }
        session.write(command.as_bytes()).expect("write failed");
        typed += 1;
        ready = wait_for_prompt(&rx, &mut builder, &mut finished);
    }

    // Said out loud rather than folded into whichever assertion fails next. The
    // tests' own messages — "injection did not reach the shell" — describe the
    // symptom without saying that nothing was ever typed, and how many commands
    // actually reached the shell is the first thing a reader needs.
    match ready {
        Ready::Prompt => {}
        Ready::Gone => eprintln!(
            "note: {shell_program} exited after {typed} of {} commands",
            commands.len()
        ),
        Ready::Unknown => eprintln!(
            "note: {shell_program} reported no prompt within {TIMEOUT:?}; \
             {typed} of {} commands were sent",
            commands.len()
        ),
    }

    // Only as many Blocks as there were commands typed. Waiting out the full timeout
    // for Blocks nobody asked for turns a broken shell into a minute of silence.
    let deadline = Instant::now() + TIMEOUT;

    while Instant::now() < deadline && finished.len() < typed {
        match rx.recv_timeout(Duration::from_millis(250)) {
            // A pane's line discipline changing is not a Block event and carries
            // no bytes; `terminal-core`'s `secure_input.rs` is where it is
            // asserted. Named rather than swept up by a wildcard, so a variant
            // added later still stops here and gets a decision.
            Ok(PtyEvent::SecureInput { .. }) => {}
            Ok(PtyEvent::Chunk(chunk)) => {
                for event in builder.consume(&chunk) {
                    if let BlockEvent::Finished(block) = event {
                        finished.push(block);
                    }
                }
            }
            Ok(PtyEvent::Exited { exit_code, .. }) => {
                for event in builder.on_session_end(exit_code) {
                    if let BlockEvent::Finished(block) = event {
                        finished.push(block);
                    }
                }
                break;
            }
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }

    let _ = session.kill();
    finished
}

/// Drain events until the shell has drawn a prompt, keeping any Blocks that finish.
///
/// A fixed sleep here is a bet on how fast someone else's machine starts a shell,
/// and losing that bet is not merely slow. zsh's line editor calls `tcsetattr` with
/// a flush when it initialises, which discards whatever has already been typed, so
/// a sleep that is fractionally too short does not delay the input — it eats the
/// front of it. The Linux runner produced `cho` where this test typed `echo`, and
/// reported it as a command that "did not survive the round trip", which points at
/// the marker pipeline rather than at the clock.
///
/// `PromptEnd` is OSC 133;B, which the injected integration emits once the prompt
/// is drawn and the shell is ready to read. Waiting for it is exact: measured here
/// at 485ms for the first prompt and 17ms for later ones, against a 1200ms guess.
///
/// Both shells send it, which was not always believed. This file used to record
/// that "bash never sends it in this configuration — the marker is appended to
/// `PS1` and anything setting `PS1` afterwards drops it", and let bash through on
/// `133;A` plus a settle instead. `PS1` was never the reason: `--init-file` was
/// ignored outright, because the pane's argument list ended in `-l` and a login
/// bash reads no init file. With the flag taken over, a bash pane sends `133;B`
/// like every other shell and nothing here needs a weaker signal.
fn wait_for_prompt(
    rx: &mpsc::Receiver<PtyEvent>,
    builder: &mut BlockBuilder,
    finished: &mut Vec<block_engine::Block>,
) -> Ready {
    let deadline = Instant::now() + TIMEOUT;

    while Instant::now() < deadline {
        match rx.recv_timeout(Duration::from_millis(50)) {
            // A pane's line discipline changing is not a Block event and carries
            // no bytes; `terminal-core`'s `secure_input.rs` is where it is
            // asserted. Named rather than swept up by a wildcard, so a variant
            // added later still stops here and gets a decision.
            Ok(PtyEvent::SecureInput { .. }) => {}
            Ok(PtyEvent::Chunk(chunk)) => {
                // Definitive: the prompt is drawn and the shell is reading.
                let ready = chunk
                    .signals
                    .iter()
                    .any(|positioned| positioned.signal == ShellSignal::PromptEnd);
                for event in builder.consume(&chunk) {
                    if let BlockEvent::Finished(block) = event {
                        finished.push(block);
                    }
                }
                if ready {
                    return Ready::Prompt;
                }
            }
            Ok(PtyEvent::Exited { .. }) => return Ready::Gone,
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => return Ready::Gone,
        }
    }
    Ready::Unknown
}

/// Small helper so the sink closure stays readable at the call site.
fn spawn_session(config: PtyConfig, tx: mpsc::Sender<PtyEvent>) -> terminal_core::PtySession {
    terminal_core::PtySession::spawn(
        config,
        Arc::new(move |event| {
            let _ = tx.send(event);
        }),
    )
    .expect("could not open a pty")
}

fn have(program: &str) -> bool {
    std::env::var_os("PATH")
        .map(|path| std::env::split_paths(&path).any(|dir| dir.join(program).is_file()))
        .unwrap_or(false)
}

#[test]
fn an_unconfigured_zsh_produces_blocks_after_injection() {
    // The headline claim: Blocks work on first launch, with nothing installed and
    // no file of the user's modified.
    if !have("zsh") {
        return;
    }

    let blocks = blocks_from("zsh", Shell::Zsh, &["echo tervin-block-one\n"]);

    assert!(
        !blocks.is_empty(),
        "no Block formed — injection did not reach the shell"
    );
    let block = &blocks[0];
    assert_eq!(
        block.command, "echo tervin-block-one",
        "the command text did not survive the round trip"
    );
    assert_eq!(block.exit_code, Some(0));
    assert_eq!(block.status, BlockStatus::Succeeded);
    assert!(
        block.output.inline_text().contains("tervin-block-one"),
        "output was not captured: {:?}",
        block.output.inline_text()
    );
    // The marker bytes themselves must not be in the output.
    assert!(!block.output.inline_text().contains("133;"));
}

/// How long to watch a command that should not finish.
///
/// The claim is a negative one — no `Finished` while the command is still going — and a
/// negative claim is only as strong as the window it is made over. Two seconds is
/// roughly a hundred times the gap between `Started` and `Finished` for a command that
/// really does end (measured at 17ms for a later prompt in this file), and it keeps a
/// test that has to hold a shell open from costing the suite half a minute.
const STILL_RUNNING_WINDOW: Duration = Duration::from_secs(2);

#[test]
fn a_command_that_has_not_finished_is_announced_as_started_and_left_open() {
    // The state the whole "background block" idea rests on, and it had never been
    // observed against a real shell: a Block that exists, is named, and has no
    // completion behind it. Everything the UI shows as running is this event and
    // nothing else — a Block is only written to SQLite when it ends, so if `Started`
    // did not arrive, or arrived without the command text, the running list would be
    // empty or anonymous and no test would have said so.
    if !have("zsh") {
        return;
    }
    let _serial = ONE_SHELL_AT_A_TIME
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    // Named, not `..` — see [`Injected`].
    let Injected {
        session,
        rx,
        mut builder,
        zdotdir: _zdotdir,
        spill: _spill,
    } = injected_shell("zsh", Shell::Zsh);

    let mut finished: Vec<block_engine::Block> = Vec::new();
    assert!(
        matches!(
            wait_for_prompt(&rx, &mut builder, &mut finished),
            Ready::Prompt
        ),
        "zsh never reported a prompt; nothing was typed"
    );

    session.write(b"sleep 30\n").expect("write failed");

    let mut started: Vec<block_engine::Block> = Vec::new();
    let deadline = Instant::now() + STILL_RUNNING_WINDOW;
    while Instant::now() < deadline {
        match rx.recv_timeout(Duration::from_millis(100)) {
            // A pane's line discipline changing is not a Block event and carries
            // no bytes; `terminal-core`'s `secure_input.rs` is where it is
            // asserted. Named rather than swept up by a wildcard, so a variant
            // added later still stops here and gets a decision.
            Ok(PtyEvent::SecureInput { .. }) => {}
            Ok(PtyEvent::Chunk(chunk)) => {
                for event in builder.consume(&chunk) {
                    match event {
                        BlockEvent::Started(block) => started.push(block),
                        BlockEvent::Finished(block) => finished.push(block),
                        _ => {}
                    }
                }
            }
            Ok(PtyEvent::Exited { .. }) => panic!("the shell exited while sleeping"),
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }

    let sleeping = started
        .iter()
        .find(|b| b.command == "sleep 30")
        .unwrap_or_else(|| {
            panic!(
                "no Started event for the command: {:?}",
                started.iter().map(|b| &b.command).collect::<Vec<_>>()
            )
        });
    assert_eq!(sleeping.status, BlockStatus::Running);
    assert_eq!(sleeping.exit_code, None);
    assert!(
        !finished.iter().any(|b| b.command == "sleep 30"),
        "the command was reported finished while it was still sleeping"
    );

    // And the other half of the claim: killing the shell out from under an open
    // command closes it, rather than leaving a Block that says "running" forever.
    // This is `kill -9` on the pane's shell, which is a thing that happens.
    session.kill().expect("could not kill the shell");
    let exit = loop {
        match rx.recv_timeout(TIMEOUT) {
            // A pane's line discipline changing is not a Block event and carries
            // no bytes; `terminal-core`'s `secure_input.rs` is where it is
            // asserted. Named rather than swept up by a wildcard, so a variant
            // added later still stops here and gets a decision.
            Ok(PtyEvent::SecureInput { .. }) => {}
            Ok(PtyEvent::Exited { exit_code, .. }) => break exit_code,
            Ok(PtyEvent::Chunk(_)) => {}
            Err(_) => panic!("the shell never reported its exit"),
        }
    };

    let closed = builder
        .on_session_end(exit)
        .into_iter()
        .find_map(|event| match event {
            BlockEvent::Finished(block) => Some(block),
            _ => None,
        })
        .expect("the open Block was not closed when the shell died");
    assert_eq!(closed.command, "sleep 30");
    // No longer running is the claim the UI depends on: a registry fed by these events
    // has nothing else to tell it the command is over.
    assert_ne!(closed.status, BlockStatus::Running);
    // The status the *shell* died with, not one invented for the command. Nothing
    // observed `sleep 30`'s own outcome — it never had one — so this reports what did
    // happen and lets `BlockStatus::from_exit_code` classify it. A killed shell reaches
    // here with a status; a shell that ends without one arrives as `None`, and the
    // builder's own unit test covers that it becomes `Unknown` rather than a guess.
    assert_eq!(closed.exit_code, exit);
}

/// How long to watch for a title after asking a real shell to print one.
///
/// A positive claim, unlike [`STILL_RUNNING_WINDOW`], so this is only ever a ceiling:
/// the sequence is written by `printf` and arrives in the next read. Three seconds is
/// far past that and short enough that a shell which never printed it fails quickly.
const TITLE_WINDOW: Duration = Duration::from_secs(3);

#[test]
fn a_title_a_real_shell_prints_reaches_the_pane_as_an_event() {
    // OSC 0 was parsed into `ShellSignal::Title` and then dropped by the only thing
    // that ever saw it, so a shell announcing its title spoke into nothing. This is the
    // whole path — real zsh, real PTY, the escape tap, the builder — because the unit
    // test that covers de-duplication feeds the builder bytes a test wrote, and the
    // question a test cannot answer that way is whether a shell's own sequence survives
    // being read off a pty in whatever pieces the kernel hands over.
    //
    // Only the arrival is asserted here. How *many* events a real shell produces is not
    // this test's to claim: an injected zsh sources the user's own configuration, and a
    // prompt that retitles the window on every draw is a normal thing for it to do —
    // which is exactly why the builder de-duplicates, and why that claim is made
    // against controlled input in `builder.rs` instead.
    if !have("zsh") {
        return;
    }
    let _serial = ONE_SHELL_AT_A_TIME
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    // Named, not `..` — see [`Injected`].
    let Injected {
        session,
        rx,
        mut builder,
        zdotdir: _zdotdir,
        spill: _spill,
    } = injected_shell("zsh", Shell::Zsh);

    let mut finished: Vec<block_engine::Block> = Vec::new();
    assert!(
        matches!(
            wait_for_prompt(&rx, &mut builder, &mut finished),
            Ready::Prompt
        ),
        "zsh never reported a prompt; nothing was typed"
    );

    // Unlikely to be anything a prompt would choose for itself, so finding it proves it
    // came from here rather than from the user's configuration.
    session
        .write(b"printf '\\033]0;tervin-osc-title\\007'\n")
        .expect("write failed");

    let mut titles: Vec<String> = Vec::new();
    let deadline = Instant::now() + TITLE_WINDOW;
    while Instant::now() < deadline && !titles.iter().any(|t| t == "tervin-osc-title") {
        match rx.recv_timeout(Duration::from_millis(100)) {
            // A pane's line discipline changing is not a Block event and carries
            // no bytes; `terminal-core`'s `secure_input.rs` is where it is
            // asserted. Named rather than swept up by a wildcard, so a variant
            // added later still stops here and gets a decision.
            Ok(PtyEvent::SecureInput { .. }) => {}
            Ok(PtyEvent::Chunk(chunk)) => {
                for event in builder.consume(&chunk) {
                    if let BlockEvent::TitleChanged { title, .. } = event {
                        titles.push(title);
                    }
                }
            }
            Ok(PtyEvent::Exited { .. }) => break,
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }
    let _ = session.kill();

    assert!(
        titles.iter().any(|t| t == "tervin-osc-title"),
        "the shell's OSC 0 never reached the builder; titles seen: {titles:?}"
    );
}

#[test]
fn a_failing_command_records_its_real_exit_code() {
    // Derived-from-nothing exit codes are worse than none; this must be the
    // shell's own status.
    if !have("zsh") {
        return;
    }

    let blocks = blocks_from("zsh", Shell::Zsh, &["(exit 42)\n", "false\n"]);
    assert!(!blocks.is_empty(), "no Block formed");

    let subshell = blocks
        .iter()
        .find(|b| b.command == "(exit 42)")
        .expect("no Block for the subshell");
    assert_eq!(
        subshell.exit_code,
        Some(42),
        "the shell's own status was not recorded"
    );
    assert_eq!(subshell.status, BlockStatus::Failed);

    if let Some(false_block) = blocks.iter().find(|b| b.command == "false") {
        assert_eq!(false_block.exit_code, Some(1));
        assert_eq!(false_block.status, BlockStatus::Failed);
    }
}

#[test]
fn several_commands_produce_several_blocks_in_order() {
    if !have("zsh") {
        return;
    }

    let blocks = blocks_from(
        "zsh",
        Shell::Zsh,
        &["echo first\n", "echo second\n", "echo third\n"],
    );

    assert!(
        blocks.len() >= 3,
        "expected three Blocks, got {}: {:?}",
        blocks.len(),
        blocks.iter().map(|b| &b.command).collect::<Vec<_>>()
    );
    assert_eq!(blocks[0].command, "echo first");
    assert_eq!(blocks[1].command, "echo second");
    assert_eq!(blocks[2].command, "echo third");

    // Each Block holds only its own output.
    assert!(blocks[0].output.inline_text().contains("first"));
    assert!(!blocks[0].output.inline_text().contains("second"));
}

#[test]
fn the_working_directory_is_recorded_per_block() {
    if !have("zsh") {
        return;
    }

    let blocks = blocks_from("zsh", Shell::Zsh, &["cd /usr\n", "pwd\n"]);
    let pwd_block = blocks.iter().find(|b| b.command == "pwd");
    assert!(
        pwd_block.is_some(),
        "no pwd Block: {:?}",
        blocks.iter().map(|b| &b.command).collect::<Vec<_>>()
    );
    // OSC 7 reported the new directory before the command ran.
    assert_eq!(
        pwd_block.unwrap().cwd,
        "/usr",
        "cwd was not tracked across `cd`"
    );
}

#[test]
fn a_command_with_quotes_and_semicolons_survives_intact() {
    // The reason the command travels base64-encoded rather than as plain text.
    if !have("zsh") {
        return;
    }

    let blocks = blocks_from("zsh", Shell::Zsh, &["echo 'a;b' \"c d\"\n"]);
    assert!(!blocks.is_empty(), "no Block formed");
    assert_eq!(blocks[0].command, r#"echo 'a;b' "c d""#);
}

#[test]
fn parsed_structure_is_attached_to_the_block() {
    // Ports and paths become affordances, so they have to be extracted from real
    // captured output rather than from a fixture.
    if !have("zsh") {
        return;
    }

    let blocks = blocks_from(
        "zsh",
        Shell::Zsh,
        &["echo 'listening on http://localhost:4321/'\n"],
    );
    assert!(!blocks.is_empty());
    let parsed = &blocks[0].parsed;
    assert!(
        parsed.ports.contains(&4321) || parsed.urls.iter().any(|u| u.contains("4321")),
        "no port or url extracted from {:?}",
        blocks[0].output.inline_text()
    );
}

#[test]
fn an_unconfigured_bash_produces_blocks_after_injection() {
    // bash uses a different mechanism entirely (`--init-file`), so it needs its
    // own proof.
    //
    // This used to report and return on an empty Block list, blaming bash 3.2 for
    // being "more fragile" — and it passed green for months while producing
    // nothing, after waiting out the full thirty seconds for a prompt that was
    // never coming. The note it printed said so plainly ("bash reported no prompt
    // within 30s; 0 of 1 commands were sent") and nothing read it. bash was not
    // fragile; the pane's argument list ended in `-l`, which makes bash ignore
    // `--init-file` entirely, so the hook was never loaded at all.
    if !have("bash") {
        return;
    }

    let blocks = blocks_from("bash", Shell::Bash, &["echo tervin-bash-block\n"]);

    assert!(
        !blocks.is_empty(),
        "no Block formed — injection did not reach bash"
    );
    assert_eq!(blocks[0].command.trim(), "echo tervin-bash-block");
    assert_eq!(blocks[0].exit_code, Some(0));
    assert_eq!(blocks[0].status, BlockStatus::Succeeded);
    assert!(
        blocks[0].output.inline_text().contains("tervin-bash-block"),
        "output was not captured: {:?}",
        blocks[0].output.inline_text()
    );
}

/// How long a nested shell must stay silent before it is treated as ready.
///
/// Everywhere else in this file waits for an exact marker, because guessing at a
/// shell's readiness is what made it flaky. A shell with no hook has no marker to
/// give — that absence is the whole subject of the test below — so this waits on
/// the shell's own behaviour instead: a zsh that has produced nothing for half a
/// second has finished sourcing the user's rc, drawn its prompt, and started the
/// line editor whose `tcsetattr` flush is what eats input typed too early.
///
/// Half a second is roughly thirty times the 17ms gap measured between writes of
/// one prompt in this file, and it is a floor on the test's cost rather than a
/// ceiling on the shell's, so a slow machine loses nothing by it.
const NESTED_QUIET: Duration = Duration::from_millis(500);

/// Everything a pane reported while a nested shell had it.
#[derive(Default)]
struct Seen {
    integration: Vec<PaneIntegration>,
    finished: Vec<block_engine::Block>,
    /// Raw output, lossily. A test needs this to tell "the command ran" from "the
    /// line editor echoed what was typed", which look identical in a Block list
    /// that is empty for both.
    text: String,
}

fn absorb(chunk: &terminal_core::PtyChunk, builder: &mut BlockBuilder, seen: &mut Seen) {
    seen.text.push_str(&String::from_utf8_lossy(&chunk.bytes));
    for event in builder.consume(chunk) {
        match event {
            BlockEvent::Finished(block) => seen.finished.push(block),
            BlockEvent::IntegrationChanged { state, .. } => seen.integration.push(state),
            _ => {}
        }
    }
}

/// The shell died. Keep whatever the builder closes on its way out, so a test that
/// then finds no Block says the shell exited rather than blaming the pipeline.
fn absorb_exit(exit_code: Option<i32>, builder: &mut BlockBuilder, seen: &mut Seen) {
    for event in builder.on_session_end(exit_code) {
        if let BlockEvent::Finished(block) = event {
            seen.finished.push(block);
        }
    }
}

/// Drain until the pane has said something specific, or the deadline passes.
fn drain(
    rx: &mpsc::Receiver<PtyEvent>,
    builder: &mut BlockBuilder,
    seen: &mut Seen,
    window: Duration,
    done: impl Fn(&Seen) -> bool,
) {
    let deadline = Instant::now() + window;
    while Instant::now() < deadline && !done(seen) {
        match rx.recv_timeout(Duration::from_millis(50)) {
            // A pane's line discipline changing is not a Block event and carries
            // no bytes; `terminal-core`'s `secure_input.rs` is where it is
            // asserted. Named rather than swept up by a wildcard, so a variant
            // added later still stops here and gets a decision.
            Ok(PtyEvent::SecureInput { .. }) => {}
            Ok(PtyEvent::Chunk(chunk)) => absorb(&chunk, builder, seen),
            Ok(PtyEvent::Exited { exit_code, .. }) => {
                absorb_exit(exit_code, builder, seen);
                return;
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => return,
        }
    }
}

/// Drain until the pane stops producing output — see [`NESTED_QUIET`].
fn drain_until_quiet(rx: &mpsc::Receiver<PtyEvent>, builder: &mut BlockBuilder, seen: &mut Seen) {
    let deadline = Instant::now() + TIMEOUT;
    while Instant::now() < deadline {
        match rx.recv_timeout(NESTED_QUIET) {
            // A pane's line discipline changing is not a Block event and carries
            // no bytes; `terminal-core`'s `secure_input.rs` is where it is
            // asserted. Named rather than swept up by a wildcard, so a variant
            // added later still stops here and gets a decision.
            Ok(PtyEvent::SecureInput { .. }) => {}
            Ok(PtyEvent::Chunk(chunk)) => absorb(&chunk, builder, seen),
            Ok(PtyEvent::Exited { exit_code, .. }) => {
                absorb_exit(exit_code, builder, seen);
                return;
            }
            // Silence, which is the answer this was waiting for, or a channel that
            // has nothing left to give.
            Err(_) => return,
        }
    }
}

/// The end of a byte stream, for a failure message that has to show terminal output.
fn tail(text: &str) -> String {
    let cut = text.char_indices().rev().nth(300).map_or(0, |(i, _)| i);
    text[cut..].to_string()
}

#[test]
fn a_nested_shell_tervin_cannot_see_is_reported_and_its_commands_form_no_blocks() {
    // The loss this whole spec exists for, against a real second shell rather than
    // a description of one. Typing `zsh` in an injected pane starts a shell that
    // reads the user's own configuration — `injection.rs` restores `ZDOTDIR` before
    // anything can observe it, on purpose, so that a plugin manager or an `exec
    // zsh` sees their value and not Tervin's. Where that configuration has no hook
    // in it, which is every machine Tervin was not already installed on, the pane
    // produces no Blocks from that point.
    //
    // Until now that was silent: a pane that had stopped working looked exactly
    // like a pane nobody was typing in. What is asserted here is that it says so,
    // says it before the first command is lost rather than after several are, and
    // takes it back when the nested shell exits.
    if !have("zsh") {
        return;
    }

    let _serial = ONE_SHELL_AT_A_TIME
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    // An empty directory standing in for the user's zsh configuration, and the one
    // deviation from the other tests here. It has to outlive the shell, so it is
    // held for the whole test rather than passed as a temporary.
    //
    // Without it this test asserts the contributor's dotfiles: a machine whose own
    // `.zshrc` sources the hook produces a nested zsh that reports perfectly well,
    // and demanding otherwise would fail a correct pane. With it, the nested shell
    // reads a directory with nothing in it on every machine — which is the same
    // position as the far side of an `ssh` hop, and the position `injection.rs`
    // deliberately leaves a subshell in by restoring `ZDOTDIR` to the user's value.
    let bare = Scratch::bare_zdotdir();

    // Named, not `..` — see [`Injected`].
    let Injected {
        session,
        rx,
        mut builder,
        zdotdir: _zdotdir,
        spill: _spill,
    } = injected_shell_in("zsh", Shell::Zsh, Some(bare.path()));

    let mut seen = Seen::default();
    assert!(
        matches!(
            wait_for_prompt(&rx, &mut builder, &mut seen.finished),
            Ready::Prompt
        ),
        "zsh never reported a prompt; nothing was typed"
    );

    session.write(b"zsh\n").expect("write failed");
    drain(&rx, &mut builder, &mut seen, TIMEOUT, |s| {
        matches!(
            s.integration.last(),
            Some(PaneIntegration::Unreported { .. })
        )
    });

    // Two states, in this order and no other. The first is what the command line
    // said and the second is what the pane observed, and collapsing them would mean
    // either guessing from text alone or waiting on a clock for a shell that may
    // never speak.
    match seen.integration.as_slice() {
        [PaneIntegration::Entered { env, command }, PaneIntegration::Unreported {
            env: confirmed,
            command: same,
        }] => {
            assert_eq!(env.kind, NestedKind::Subshell);
            assert_eq!(confirmed.kind, NestedKind::Subshell);
            assert_eq!(command, "zsh");
            assert_eq!(same, "zsh");
        }
        other => panic!(
            "the pane did not report losing its shell: {other:?}; last output: {:?}",
            tail(&seen.text)
        ),
    }

    // The nested shell has no `133;B` to offer, so wait for it to go quiet instead.
    drain_until_quiet(&rx, &mut builder, &mut seen);
    assert!(
        seen.finished.is_empty(),
        "a Block formed while a shell with no hook held the prompt: {:?}",
        seen.finished.iter().map(|b| &b.command).collect::<Vec<_>>()
    );

    // A command whose output is not its own text, so the assertion below cannot be
    // satisfied by the line editor echoing what was typed.
    session
        .write(b"echo tervin-nested-$((21+21))\n")
        .expect("write failed");
    drain_until_quiet(&rx, &mut builder, &mut seen);

    assert!(
        seen.text.contains("tervin-nested-42"),
        "the nested shell never ran the command, so the claim below would be vacuous; \
         last output: {:?}",
        tail(&seen.text)
    );
    assert!(
        seen.finished.is_empty(),
        "a command inside an unhooked shell produced a Block: {:?}",
        seen.finished.iter().map(|b| &b.command).collect::<Vec<_>>()
    );

    // `exit`, and the outer shell's own marks come back.
    session.write(b"exit\n").expect("write failed");
    drain(&rx, &mut builder, &mut seen, TIMEOUT, |s| {
        matches!(
            s.integration.last(),
            Some(PaneIntegration::Reporting { .. })
        )
    });
    let _ = session.kill();

    match seen.integration.last() {
        Some(PaneIntegration::Reporting { host }) => assert_eq!(
            host, "local",
            "a nested shell's own name was written into the pane's host"
        ),
        other => panic!(
            "the pane never reported that it could see again: {other:?}; last output: {:?}",
            tail(&seen.text)
        ),
    }

    // Where the lost command actually went: into the Block for `zsh`, which was
    // open the whole time. Stating this is the difference between "Blocks stopped"
    // and "Blocks were wrong" — the output was captured, it just was not divided.
    let outer = seen
        .finished
        .iter()
        .find(|b| b.command == "zsh")
        .unwrap_or_else(|| {
            panic!(
                "the outer shell never closed its Block for the nested shell: {:?}",
                seen.finished.iter().map(|b| &b.command).collect::<Vec<_>>()
            )
        });
    assert!(
        outer.output.inline_text().contains("tervin-nested-42"),
        "the nested shell's output was captured nowhere"
    );
    assert!(
        !seen
            .finished
            .iter()
            .any(|b| b.command.contains("tervin-nested-")),
        "the nested command formed a Block of its own, which would mean the hook \
         did travel and this test proves nothing"
    );
}

#[test]
fn a_nested_zsh_forms_blocks_again_once_the_hook_is_re_emitted_into_it() {
    // The repair for the loss the test above records, end to end and with nothing
    // described rather than run. The pane types one line at the nested shell's own
    // prompt, built by the same `source_line` renderer the installed hook is loaded
    // by, and from the next command the pipeline is whole again: prompt marks, the
    // submitted command text, the exit status.
    //
    // It works because of three facts that are easy to assume and are each load
    // bearing. The hook is on this machine already, so nothing is installed and
    // nothing is fetched. `TERM_PROGRAM=Tervin` is set by the PTY and inherited by
    // every child, so the hook's own guard lets it run. And `__tervin_loaded` is a
    // plain shell variable rather than an exported one, so the second zsh does not
    // inherit a claim that it is already loaded — which is exactly what stops
    // nushell, and is why nushell is offered no line at all.
    if !have("zsh") {
        return;
    }

    let _serial = ONE_SHELL_AT_A_TIME
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    // Same reason as the test above: without this the nested shell reads the
    // contributor's own configuration, and on a machine that already sources the
    // hook there is no loss here to repair.
    let bare = Scratch::bare_zdotdir();

    // Named, not `..` — see [`Injected`].
    let Injected {
        session,
        rx,
        mut builder,
        zdotdir,
        spill: _spill,
    } = injected_shell_in("zsh", Shell::Zsh, Some(bare.path()));

    let mut seen = Seen::default();
    assert!(
        matches!(
            wait_for_prompt(&rx, &mut builder, &mut seen.finished),
            Ready::Prompt
        ),
        "zsh never reported a prompt; nothing was typed"
    );

    session.write(b"zsh\n").expect("write failed");
    drain(&rx, &mut builder, &mut seen, TIMEOUT, |s| {
        matches!(
            s.integration.last(),
            Some(PaneIntegration::Unreported { .. })
        )
    });
    assert!(
        matches!(
            seen.integration.last(),
            Some(PaneIntegration::Unreported { .. })
        ),
        "the pane never reported losing its shell, so there is nothing to repair; \
         last output: {:?}",
        tail(&seen.text)
    );

    // The line, from the renderer the interface uses, naming the script injection
    // wrote for this pane. Building it by hand here would prove that *a* line
    // works rather than that the offered one does.
    let script = zdotdir.path().join(Shell::Zsh.script_name());
    let loader = Shell::Zsh.source_line(&script);
    session
        .write(format!("{loader}\n").as_bytes())
        .expect("write failed");
    drain(&rx, &mut builder, &mut seen, TIMEOUT, |s| {
        matches!(
            s.integration.last(),
            Some(PaneIntegration::Reporting { .. })
        )
    });
    match seen.integration.last() {
        Some(PaneIntegration::Reporting { host }) => assert_eq!(
            host, "local",
            "the re-emitted hook reported a host this pane never went to"
        ),
        other => panic!(
            "the nested shell did not start reporting after the hook was loaded into it: \
             {other:?}; last output: {:?}",
            tail(&seen.text)
        ),
    }

    // Output that is not the command's own text, so a Block cannot be satisfied by
    // the line editor echoing what was typed.
    let before = seen.finished.len();
    session
        .write(b"echo tervin-reemitted-$((21+21))\n")
        .expect("write failed");
    drain(&rx, &mut builder, &mut seen, TIMEOUT, |s| {
        s.finished.len() > before
    });
    let _ = session.kill();

    let block = seen
        .finished
        .iter()
        .find(|b| b.command.contains("tervin-reemitted"))
        .unwrap_or_else(|| {
            panic!(
                "the command inside the nested shell formed no Block: {:?}; last output: {:?}",
                seen.finished.iter().map(|b| &b.command).collect::<Vec<_>>(),
                tail(&seen.text)
            )
        });
    // The literal submitted line, which is the whole point of the hook being back:
    // a Block that formed from process boundaries alone would carry no command
    // text at all, and one built from the screen would carry the expansion.
    assert_eq!(block.command, "echo tervin-reemitted-$((21+21))");
    assert_eq!(block.exit_code, Some(0));
    assert_eq!(block.status, BlockStatus::Succeeded);
    assert!(
        block.output.inline_text().contains("tervin-reemitted-42"),
        "the Block captured none of the command's output: {:?}",
        block.output.inline_text()
    );
    // And the second half of "the hook loaded once": a doubled source would give
    // two preexec hooks and two `133;C` per command, which the builder reads as
    // two commands rather than as belt and braces.
    assert_eq!(
        seen.finished
            .iter()
            .filter(|b| b.command.contains("tervin-reemitted"))
            .count(),
        1,
        "one command produced more than one Block"
    );
}

/// Lines the burst command prints, and how wide each one is on the wire.
///
/// 3000 lines of 40 bytes — 38 printed plus the `\r\n` the line discipline makes
/// of each `\n` — is 120,000, and the number is picked against four constants.
/// `terminal-core`'s PTY read buffer is 64 KiB, so this cannot reach the builder
/// in one read; its flush threshold is 32 KiB, so it cannot arrive as one chunk
/// either; `block-engine`'s inline cap is 256 KiB, so the whole of it is in
/// `output.inline` and the assertion below can compare bytes rather than a
/// prefix; and 3000 keeps the shell loop under a tenth of a second.
const BURST_LINES: usize = 3000;
const BURST_PAD: usize = 20;

#[test]
fn a_burst_of_output_is_captured_exactly_and_stops_at_the_completion_mark() {
    // The Block boundary at `133;D`, against a real shell and with the output
    // large enough that read boundaries fall inside it rather than politely
    // between commands. Both edges are asserted, because each has its own way of
    // going wrong and only one of them was known about.
    //
    // *Past* the mark, issue #10 reports the next prompt's bytes being
    // captured as part of the command. Checked here and absent, and absent
    // structurally rather than by luck: `handle_signal`'s `CommandFinished` arm
    // calls `finish_command`, which `take`s the in-flight Block, and every later
    // `append_output` returns at its `let Some(flight)` guard. There is no path
    // from a `133;D` the builder sees to a byte after it being stored. A `133;D`
    // that never *arrives* is a different failure with a different shape — the
    // Block stays open and swallows the prompt and everything after it — and it
    // belongs to the shell that did not send one, which is why it is asserted in
    // `a_nested_shell_tervin_cannot_see…` rather than here.
    //
    // What #10 most likely saw is asserted below instead, because it is real and
    // it is not over-capture: zsh's own PROMPT_SP fixup goes out *before* precmd
    // runs, so it arrives before `133;D` and is captured as the last hundred-odd
    // bytes of the command's output. Measured, not assumed — the first version of
    // this test called it over-capture and was wrong.
    //
    // *Before* the mark is where the defect that cost output was, and it is the
    // reason this test compares every byte instead of asking whether the output
    // "contains" something. The PTY pump coalesces several reads into one chunk,
    // and a marker split across two of those reads used to arrive with no start
    // offset at all; the builder read that as "the head is in an earlier chunk"
    // and advanced its cursor past it, discarding every byte in between. That is a
    // command's own output going missing, silently, and likeliest immediately
    // after a burst — which is exactly this command.
    //
    // How often that is *caught here* was measured rather than hoped at: with the
    // fix reverted, thirty runs of this test all passed. The read boundary has to
    // land inside the ten bytes of `\x1b]133;D;0\x07`, and across seven chunks of
    // output it did not once. So this test is the end-to-end claim — everything
    // the command printed, nothing from past the mark — and not the pin for the
    // split. The pins are deterministic and elsewhere: `terminal-core`'s
    // `a_marker_split_between_two_reads_still_says_where_it_began` and
    // `block-engine`'s
    // `keeps_the_output_in_front_of_a_completion_mark_that_split_across_two_reads`,
    // both of which fail when the fix is reverted.
    if !have("zsh") {
        return;
    }

    let _serial = ONE_SHELL_AT_A_TIME
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    // No contributor rc files, for this test's own reason rather than the
    // nested-shell tests'. Its claim is byte-for-byte equality between what the
    // command printed and what the Block stored, and a `preexec` of the user's
    // that prints anything at all would land between `133;C` and `133;D` and make
    // that claim about the machine rather than about Tervin. Tervin's own hook
    // prints nothing there: `133;C` is the last thing its preexec emits and
    // `133;D` the first thing its precmd does.
    let bare = Scratch::bare_zdotdir();

    // Named, not `..` — see [`Injected`].
    let Injected {
        session,
        rx,
        mut builder,
        zdotdir: _zdotdir,
        spill: _spill,
    } = injected_shell_in("zsh", Shell::Zsh, Some(bare.path()));

    let mut finished: Vec<block_engine::Block> = Vec::new();
    assert!(
        matches!(
            wait_for_prompt(&rx, &mut builder, &mut finished),
            Ready::Prompt
        ),
        "zsh never reported a prompt; nothing was typed"
    );

    // The padding is built once and used for both the command and the expectation,
    // so the two cannot drift apart into a test that passes by agreeing with
    // itself about the wrong length.
    let pad = "a".repeat(BURST_PAD);
    let command =
        format!("for i in {{1..{BURST_LINES}}}; do printf 'tervin-burst-%04d-{pad}\\n' $i; done");
    let expected: String = (1..=BURST_LINES)
        .map(|i| format!("tervin-burst-{i:04}-{pad}\r\n"))
        .collect();

    session
        .write(format!("{command}\n").as_bytes())
        .expect("write failed");

    // Counted rather than assumed: "several reads" is half the claim, and a run
    // where the shell somehow delivered everything at once would prove the other
    // half against a stream this test was not trying to make.
    let mut chunks = 0usize;
    let deadline = Instant::now() + TIMEOUT;
    let block = loop {
        if Instant::now() >= deadline {
            panic!("no Block finished within {TIMEOUT:?} for the burst command");
        }
        match rx.recv_timeout(Duration::from_millis(250)) {
            // A pane's line discipline changing is not a Block event and carries
            // no bytes; `terminal-core`'s `secure_input.rs` is where it is
            // asserted. Named rather than swept up by a wildcard, so a variant
            // added later still stops here and gets a decision.
            Ok(PtyEvent::SecureInput { .. }) => {}
            Ok(PtyEvent::Chunk(chunk)) => {
                chunks += 1;
                for event in builder.consume(&chunk) {
                    if let BlockEvent::Finished(block) = event {
                        finished.push(block);
                    }
                }
                if let Some(block) = finished.iter().find(|b| b.command == command) {
                    break block.clone();
                }
            }
            Ok(PtyEvent::Exited { exit_code, .. }) => {
                for event in builder.on_session_end(exit_code) {
                    if let BlockEvent::Finished(block) = event {
                        finished.push(block);
                    }
                }
                panic!(
                    "zsh exited before the burst command finished; Blocks seen: {:?}",
                    finished.iter().map(|b| &b.command).collect::<Vec<_>>()
                );
            }
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(mpsc::RecvTimeoutError::Disconnected) => panic!("the pane's pump stopped"),
        }
    };
    let _ = session.kill();

    assert_eq!(block.command, command);
    assert_eq!(block.exit_code, Some(0));
    assert_eq!(block.status, BlockStatus::Succeeded);
    // Measured at 7 chunks here; two is the floor the constants guarantee, and a
    // run that somehow delivered everything at once would be proving the exact
    // claim against a stream this test was not trying to make.
    assert!(
        chunks >= 2,
        "{} bytes arrived in {chunks} chunk(s), so no read boundary fell inside \
         the output and this proves nothing about one that does",
        expected.len()
    );
    assert_eq!(
        block.output.total_bytes,
        block.output.inline.len() as u64,
        "the output outgrew the inline cap, so the comparison below reads a prefix \
         and not the whole of it"
    );

    // Nothing missing and nothing altered: every byte the command printed, in
    // order, at the front of what the Block stored. This is the assertion the
    // split-marker defect fails — it took out whole runs of lines between a read
    // boundary and the marker after it.
    //
    // Compared by hand rather than with `assert_eq!`, because a 120,000-byte diff
    // is not a failure message anybody can read.
    if !block.output.inline.starts_with(expected.as_bytes()) {
        let at = block
            .output
            .inline
            .iter()
            .zip(expected.as_bytes())
            .position(|(got, want)| got != want)
            .unwrap_or(block.output.inline.len());
        let from = at.saturating_sub(60);
        panic!(
            "captured output diverges from what the command printed at byte {at} of \
             {}, having captured {} in all:\n  captured: {:?}\n  printed:  {:?}",
            expected.len(),
            block.output.inline.len(),
            String::from_utf8_lossy(
                &block.output.inline[from..(at + 60).min(block.output.inline.len())]
            ),
            &expected[from..(at + 60).min(expected.len())],
        );
    }

    // And nothing from past the mark. Everything the shell emits after `133;D` is
    // an OSC — the mark itself, the OSC 7 cwd report, the `133;A` that opens the
    // next prompt — so an OSC introducer anywhere in the captured output is
    // over-capture, and it is the one shape of it that survives escape stripping
    // invisibly rather than absently.
    let tail = &block.output.inline[expected.len()..];
    assert!(
        !tail.windows(2).any(|pair| pair == b"\x1b]"),
        "a sequence from after the completion mark was captured as command output: {:?}",
        String::from_utf8_lossy(&tail[..tail.len().min(200)])
    );

    // What that tail is, measured rather than assumed, because the first version
    // of this test asserted it away as over-capture and it is not.
    //
    // zsh writes an inverse-video `%`, a screen width of spaces and a carriage
    // return before drawing each prompt — the PROMPT_SP heuristic, which exists so
    // that output ending without a newline is visible instead of being overwritten
    // by the prompt. It goes out *before* `precmd` runs, so it lands before
    // `133;D` and inside the command's span, and Tervin captures it because from
    // the marker protocol's point of view it is indistinguishable from something
    // the command printed. Telling zsh not to do it would mean Tervin quietly
    // changing how the user's shell behaves, which is a worse trade than a bounded
    // run of chrome at the end of a Block. Bounded is asserted; if it ever stops
    // being bounded, something else is being captured.
    //
    // The bound is four screen widths, read from the pane rather than written
    // down twice: one width of spaces is the fixup itself, and the rest is room
    // for the handful of SGR sequences around it and for a shell that pads
    // differently. Measured here at 124 bytes on a 100-column pane.
    let (cols, _) = session.size();
    assert!(
        tail.len() <= 4 * cols as usize,
        "{} bytes of shell chrome after the command's own output is more than the \
         prompt fixup can account for: {:?}",
        tail.len(),
        String::from_utf8_lossy(&tail[..tail.len().min(200)])
    );
}

#[test]
fn injection_leaves_the_users_own_config_untouched() {
    // The promise that makes automatic injection acceptable at all.
    let home = dirs::home_dir().expect("no home directory");
    let watched = [
        ".zshrc",
        ".zshenv",
        ".zprofile",
        ".zlogin",
        ".bashrc",
        ".bash_profile",
    ];

    let before: Vec<Option<std::time::SystemTime>> = watched
        .iter()
        .map(|name| {
            std::fs::metadata(home.join(name))
                .and_then(|m| m.modified())
                .ok()
        })
        .collect();

    let scratch = Scratch::new("untouched");
    for shell in shell_integration::ALL_SHELLS {
        shell_integration::prepare_injection(
            shell,
            shell.name(),
            scratch.path(),
            InjectionMode::Automatic,
        );
    }

    let after: Vec<Option<std::time::SystemTime>> = watched
        .iter()
        .map(|name| {
            std::fs::metadata(home.join(name))
                .and_then(|m| m.modified())
                .ok()
        })
        .collect();

    for (i, name) in watched.iter().enumerate() {
        assert_eq!(
            before[i], after[i],
            "{name} was modified — injection must never touch a file the user owns"
        );
    }
}

#[test]
fn a_prompt_that_stops_sending_its_end_mark_is_reported_rather_than_left_claiming_to_record() {
    // The defect the `Partial` state exists for, driven through a real zsh whose
    // configuration does what a mainstream prompt framework does: rebuild `PROMPT` from
    // a `precmd` hook, every prompt. Tervin's hook loads *after* the user's rc by design,
    // so its zero-width `133;B` is appended to a prompt string that is then thrown away
    // before the first prompt is ever drawn.
    //
    // `133;A`, `133;C` and `133;D` all keep arriving, because none of them lives in the
    // prompt — so every signal the pane read as health was still there while the well
    // silently stopped drawing cards and the typed line stopped being readable. The pane
    // said `recording every line`, which was true and useless.
    if !have("zsh") {
        return;
    }

    let _serial = ONE_SHELL_AT_A_TIME
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    // A scratch directory standing in for the user's own zsh configuration, for the
    // reason the nested-shell test gives: on a contributor whose real `.zshrc` leaves
    // `PROMPT` alone, the loss asserted below would not happen and this would be a test
    // of their dotfiles.
    //
    // Written out rather than installed, and it is powerlevel10k's shape rather than a
    // generic one, because that shape is the one nothing in the hook can answer. Two
    // things make it: `PROMPT` is rebuilt from a `precmd`, and that `precmd` moves itself
    // to the end of `precmd_functions` on every prompt, so it runs after Tervin's however
    // the hooks were registered. `_p9k_precmd_impl` does exactly this, and the hook's own
    // repair — putting the marker back from `__tervin_precmd` — is defeated by it and by
    // nothing else. A fixture that only assigned `PROMPT` would now be repaired, and this
    // test would be asserting a loss that no longer happens.
    let framework = Scratch::new("precmd-rewrites-prompt");
    std::fs::write(
        framework.path().join(".zshrc"),
        "autoload -Uz add-zsh-hook\n\
         __fixture_precmd() {\n\
         \x20 PROMPT='fixture%# '\n\
         \x20 precmd_functions=(${precmd_functions:#__fixture_precmd} __fixture_precmd)\n\
         }\n\
         add-zsh-hook precmd __fixture_precmd\n",
    )
    .unwrap();

    // Named, not `..` — see [`Injected`].
    let Injected {
        session,
        rx,
        mut builder,
        zdotdir: _zdotdir,
        spill: _spill,
    } = injected_shell_in("zsh", Shell::Zsh, Some(framework.path()));

    let mut seen = Seen::default();
    // The first prompt still carries the marker, and that is the framework's own shape
    // rather than a flaw in the fixture: the reorder happens *during* the first `precmd`
    // run, after Tervin's has already put the mark back, so it is the second prompt
    // onwards that loses it. A real powerlevel10k pane behaves the same way.
    assert!(
        matches!(
            wait_for_prompt(&rx, &mut builder, &mut seen.finished),
            Ready::Prompt
        ),
        "zsh never drew a prompt, so nothing below is about one: {:?}",
        tail(&seen.text)
    );

    session
        .write(b"echo tervin-unplaced-$((21+21))\n")
        .expect("write failed");
    drain(&rx, &mut builder, &mut seen, TIMEOUT, |s| {
        s.finished
            .iter()
            .any(|b| b.command.contains("tervin-unplaced-"))
    });
    drain_until_quiet(&rx, &mut builder, &mut seen);

    // Blocks still form. This is what makes the state worth having rather than folding
    // into the one that says Blocks are not forming: they are, and they are complete.
    let block = seen
        .finished
        .iter()
        .find(|b| b.command.contains("tervin-unplaced-"))
        .unwrap_or_else(|| {
            panic!(
                "no Block formed for the command, so the claim below would be the wrong \
                 one: {:?}; last output: {:?}",
                seen.finished.iter().map(|b| &b.command).collect::<Vec<_>>(),
                tail(&seen.text)
            )
        });
    assert!(
        block.output.inline_text().contains("tervin-unplaced-42"),
        "the Block formed without its output, so the command never really ran"
    );

    // The premise, stated against the bytes rather than assumed. From here the prompt no
    // longer carries its end mark; if one did arrive, this shell is not the one the test
    // is about and everything after it would be checking something else.
    let after_first = seen.text.len();
    assert!(
        seen.integration.is_empty(),
        "the pane refused before the mark had actually gone: {:?}",
        seen.integration
    );

    session
        .write(b"echo tervin-unplaced-$((22+21))\n")
        .expect("write failed");
    drain(&rx, &mut builder, &mut seen, TIMEOUT, |s| {
        s.finished
            .iter()
            .any(|b| b.command.contains("tervin-unplaced-$((22"))
    });
    drain_until_quiet(&rx, &mut builder, &mut seen);
    assert!(
        !seen.text[after_first.min(seen.text.len())..].contains("133;B"),
        "the prompt still carried its end mark, so the loss under test did not happen"
    );
    assert_eq!(
        seen.finished.len(),
        2,
        "the second command did not form a Block of its own, so the state below would be \
         describing the wrong loss: {:?}",
        seen.finished.iter().map(|b| &b.command).collect::<Vec<_>>()
    );

    // And the pane said so, naming which mark went rather than which program took it.
    match seen
        .integration
        .iter()
        .find(|state| matches!(state, PaneIntegration::Partial { .. }))
    {
        Some(PaneIntegration::Partial { missing, host }) => {
            assert_eq!(*missing, MissingMark::PromptEnd);
            assert_eq!(host, "local");
        }
        _ => panic!(
            "the pane never said its prompt had stopped marking where it ends: {:?}; \
             last output: {:?}",
            seen.integration,
            tail(&seen.text)
        ),
    }

    // Said once, whatever else arrives. `133;A` and `133;D` keep coming and neither is
    // evidence about the mark that did not, so a pane that took the observation back on
    // every prompt would flicker between two claims once per command.
    session.write(b"echo again\n").expect("write failed");
    drain(&rx, &mut builder, &mut seen, TIMEOUT, |s| {
        s.finished.len() > 2
    });
    let _ = session.kill();
    assert_eq!(
        seen.integration
            .iter()
            .filter(|s| matches!(s, PaneIntegration::Partial { .. }))
            .count(),
        1,
        "the same absence was announced more than once: {:?}",
        seen.integration
    );
    assert!(
        !seen
            .integration
            .iter()
            .any(|s| matches!(s, PaneIntegration::Reporting { .. })),
        "the pane went back to claiming it could see everything without a prompt-end \
         mark ever arriving: {:?}",
        seen.integration
    );
}

#[test]
fn a_pane_whose_shell_stops_marking_commands_at_all_stops_claiming_to_record() {
    // The worse half, and the one that was a false claim rather than a useless true one.
    // On macOS's `/bin/bash` a prompt framework that owns the `DEBUG` trap used to take
    // Tervin's preexec hook with it, so `133;B`, `133;C` and `133;D` all went and only
    // `133;A` was left — which the pane read as proof that it was recording every line
    // while it was recording nothing at all.
    //
    // Reproduced here as the shell doing it rather than as a framework, because after
    // `tervin.bash` learned to chain onto an existing trap that framework no longer
    // causes it — and this stream shape is reachable by anything that clears `DEBUG` or
    // rewrites `PS1` afterwards, which is what the detection has to cover. Both are one
    // line the user can type, which keeps the test off any third-party binary.
    let bash = std::path::Path::new("/bin/bash");
    if !bash.is_file() {
        return;
    }

    let _serial = ONE_SHELL_AT_A_TIME
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());

    // A `$HOME` with nothing in it, so the shell under test is bash's own default rather
    // than the contributor's login setup — a `.bash_profile` that rewrote `PS1` would
    // put this pane in the state below before the test had asked for it.
    let home = Scratch::new("bare-bash-home");
    std::fs::write(home.path().join(".bash_profile"), "").unwrap();

    // Named, not `..` — see [`Injected`].
    let Injected {
        session,
        rx,
        mut builder,
        zdotdir: _zdotdir,
        spill: _spill,
    } = injected_shell_with(
        "/bin/bash",
        Shell::Bash,
        &[("HOME".to_string(), home.path().display().to_string())],
    );

    let mut seen = Seen::default();
    assert!(
        matches!(
            wait_for_prompt(&rx, &mut builder, &mut seen.finished),
            Ready::Prompt
        ),
        "bash never reported a prompt, so it was never healthy to begin with: {:?}",
        tail(&seen.text)
    );

    // One ordinary command first. It proves the pane works, and it is also what lets the
    // hook's own trap arming settle before the next line takes the trap away.
    session
        .write(b"echo tervin-before\n")
        .expect("write failed");
    drain(&rx, &mut builder, &mut seen, TIMEOUT, |s| {
        s.finished
            .iter()
            .any(|b| b.command.contains("tervin-before"))
    });
    assert!(
        seen.integration.is_empty(),
        "a healthy bash pane announced something about its marks: {:?}",
        seen.integration
    );

    // Both marks away in one line: the trap that reports command starts, and the prompt
    // string that carries the end mark.
    session
        .write(b"trap - DEBUG; PS1='tervin-blind$ '\n")
        .expect("write failed");
    // Until the new, unmarked prompt is the last thing printed, not until a quiet spell:
    // under load the quiet came before the line's own marks, which then read as the blind
    // stream's (#259). The typed line's echo also holds the prompt's text, between quotes, and
    // a read can end on it before the closing one arrives: the opening quote tells them apart.
    drain(&rx, &mut builder, &mut seen, TIMEOUT, |s| {
        s.text.ends_with("tervin-blind$ ") && !s.text.ends_with("'tervin-blind$ ")
    });

    let before = seen.text.len();
    // Two of them, which is the cost `SILENT_CYCLES_BEFORE_BLIND` is there to explain:
    // one quiet prompt cycle is also what a bare Return produces, and a pane that
    // announced on it would say "nothing is being recorded" to somebody whose shell
    // still records everything.
    session
        .write(b"echo tervin-blind-42\n")
        .expect("write failed");
    drain_until_quiet(&rx, &mut builder, &mut seen);
    assert!(
        seen.integration.is_empty(),
        "one quiet prompt cycle was enough to refuse a pane: {:?}",
        seen.integration
    );
    session
        .write(b"echo tervin-blind-43\n")
        .expect("write failed");
    drain(&rx, &mut builder, &mut seen, TIMEOUT, |s| {
        matches!(
            s.integration.last(),
            Some(PaneIntegration::Partial {
                missing: MissingMark::CommandBoundary,
                ..
            })
        )
    });
    let _ = session.kill();

    // The premise: the command really ran and really produced no marks.
    let after = &seen.text[before.min(seen.text.len())..];
    assert!(
        after.contains("tervin-blind-42"),
        "the command never ran, so the claim below would be vacuous: {:?}",
        tail(&seen.text)
    );
    assert!(
        !after.contains("133;C") && !after.contains("133;B"),
        "the shell was still marking commands, so this is not the stream under test"
    );
    assert!(
        !seen
            .finished
            .iter()
            .any(|b| b.command.contains("tervin-blind-42")),
        "a Block formed without a command mark, which would mean nothing was lost"
    );

    // And the pane said it. Before this it said `recording every line`, with nothing
    // being recorded — the honesty rule's worst case, and it was silent.
    match seen.integration.last() {
        Some(PaneIntegration::Partial { missing, host }) => {
            assert_eq!(*missing, MissingMark::CommandBoundary);
            assert_eq!(host, "local");
        }
        other => panic!(
            "the pane went on claiming to record while nothing was recorded: {other:?}; \
             last output: {:?}",
            tail(&seen.text)
        ),
    }
}

#[test]
fn a_push_the_stacks_pre_push_hook_stopped_is_drawn_as_gits_exit_and_never_as_a_tervin_refusal() {
    // Spec 026 SC-002: a push typed in a pane is observed, never scanned or held. The stack's
    // global pre-push hook stops it with its own line, as `git-hooks/stack-hook` does, and
    // what Tervin records is git's exit and nothing it decided itself.
    if !have("zsh") || !have("git") {
        return;
    }
    let dir = Scratch::new("prepush");
    let git = |cwd: &std::path::Path, args: &[&str]| {
        let out = std::process::Command::new("git")
            .current_dir(cwd)
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .args(args)
            .output()
            .unwrap();
        assert!(out.status.success(), "git {args:?}: {out:?}");
    };
    let remote = dir.path().join("remote.git");
    let repo = dir.path().join("repo");
    std::fs::create_dir_all(&repo).unwrap();
    git(
        dir.path(),
        &["init", "-q", "--bare", remote.to_str().unwrap()],
    );
    git(&repo, &["init", "-q", "-b", "main"]);
    git(
        &repo,
        &[
            "-c",
            "user.name=F",
            "-c",
            "user.email=f@localhost",
            "commit",
            "-q",
            "--allow-empty",
            "-m",
            "one",
        ],
    );
    git(
        &repo,
        &["remote", "add", "origin", remote.to_str().unwrap()],
    );
    let hooks = dir.path().join("hooks");
    std::fs::create_dir_all(&hooks).unwrap();
    std::fs::write(
        hooks.join("pre-push"),
        "#!/bin/sh\necho 'stack: the secret scan stopped this pre-push (see above). Remove the secret, or push from a terminal you trust.' >&2\nexit 1\n",
    )
    .unwrap();
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(
        hooks.join("pre-push"),
        std::fs::Permissions::from_mode(0o755),
    )
    .unwrap();

    let command = format!(
        "git -C {} -c core.hooksPath={} push -q origin main",
        repo.display(),
        hooks.display()
    );
    let blocks = blocks_from("zsh", Shell::Zsh, &[&format!("{command}\n")]);
    let push = blocks
        .iter()
        .find(|b| b.command == command)
        .unwrap_or_else(|| panic!("no Block for the push: {blocks:?}"));
    assert_eq!(push.exit_code, Some(1), "git's own exit is what is drawn");
    assert_eq!(push.status, BlockStatus::Failed);
    // Nothing reached the remote, and no part of Tervin refused it: the pane path holds nothing.
    let refs = std::process::Command::new("git")
        .args(["--git-dir", remote.to_str().unwrap(), "for-each-ref"])
        .output()
        .unwrap();
    assert!(refs.stdout.is_empty(), "the hook did not stop the push");
}
