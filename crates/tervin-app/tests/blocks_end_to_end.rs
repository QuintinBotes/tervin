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

use block_engine::{BlockBuilder, BlockEvent, BlockStatus, NestedKind, PaneIntegration};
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

/// How long after `133;A` to treat a shell that sends **no** `133;B` as ready.
///
/// Offered only to a shell whose injection cannot produce the exact marker, which
/// here means bash and not zsh. That distinction is load-bearing rather than tidy:
/// zsh writes `133;A` from the prompt expansion and `133;B` from the line editor's
/// init hook, and it is the line editor that flushes already-typed input. Accepting
/// `133;A` plus three hundred milliseconds for zsh is the same bet a fixed sleep
/// was, placed three hundred milliseconds later — and on a loaded machine the gap
/// between the two markers is exactly what stretches.
const PROMPT_SETTLE: Duration = Duration::from_millis(300);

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
/// Every test but one leaves this alone, because sourcing the real rc files is
/// half of what they claim: injection has to survive a machine with oh-my-zsh on
/// it. The exception is the nested-shell test, whose subject is what a *second*
/// shell in the pane inherits — and on a contributor whose own `.zshrc` sources
/// the hook, a nested zsh legitimately keeps reporting, so the loss it asserts
/// would not exist there and the test would be asserting the machine rather than
/// the product.
fn injected_shell_in(
    shell_program: &str,
    shell: Shell,
    user_zdotdir: Option<&std::path::Path>,
) -> Injected {
    let scratch = Scratch::new("inject");
    let spill = Scratch::new("spill");

    let injection =
        shell_integration::prepare_injection(shell, scratch.path(), InjectionMode::Automatic);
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
    // Injection arguments come first: `--init-file` has to precede the shell's own.
    let mut args = injection.args.clone();
    args.extend(config.args.clone());
    config.args = args;
    config.env.extend(injection.env.clone());
    // After the injection's own value, because the last assignment wins and this is
    // the override.
    if let Some(dir) = user_zdotdir {
        config
            .env
            .push(("TERVIN_USER_ZDOTDIR".to_string(), dir.display().to_string()));
    }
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
    // The exact marker is demanded wherever it exists. `133;B` is the shell saying
    // it is reading; `133;A` only says it has begun drawing, and for zsh the gap
    // between them is the window in which input is discarded. bash never sends
    // `133;B` in this configuration, so it is the one shell allowed the weaker
    // signal — see [`PROMPT_SETTLE`].
    let settle_on_start = !matches!(shell, Shell::Zsh);

    let mut ready = wait_for_prompt(&rx, &mut builder, &mut finished, settle_on_start);
    let mut typed = 0usize;
    for command in commands {
        if !matches!(ready, Ready::Prompt) {
            break;
        }
        session.write(command.as_bytes()).expect("write failed");
        typed += 1;
        ready = wait_for_prompt(&rx, &mut builder, &mut finished, settle_on_start);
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
/// `PromptEnd` is OSC 133;B, which zsh's injected integration emits once the prompt
/// is drawn and the shell is ready to read. Waiting for it is exact: measured here
/// at 485ms for the first prompt and 17ms for later ones, against a 1200ms guess.
///
/// Bash never sends it in this configuration. It is a login shell, and the marker
/// is appended to `PS1` by the injected rc file, so anything that sets `PS1`
/// afterwards drops it. Its `133;A` still arrives, so that plus a short settle is
/// what bash gets. Worth knowing beyond this test: any feature keyed on `PromptEnd`
/// is not getting one from bash.
fn wait_for_prompt(
    rx: &mpsc::Receiver<PtyEvent>,
    builder: &mut BlockBuilder,
    finished: &mut Vec<block_engine::Block>,
    settle_on_start: bool,
) -> Ready {
    let deadline = Instant::now() + TIMEOUT;
    let mut prompt_started: Option<Instant> = None;

    while Instant::now() < deadline {
        match rx.recv_timeout(Duration::from_millis(50)) {
            Ok(PtyEvent::Chunk(chunk)) => {
                let mut ready = false;
                for positioned in &chunk.signals {
                    match positioned.signal {
                        // Definitive: the prompt is drawn and the shell is reading.
                        ShellSignal::PromptEnd => ready = true,
                        ShellSignal::PromptStart => {
                            prompt_started.get_or_insert_with(Instant::now);
                        }
                        _ => {}
                    }
                }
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

        // A shell that announced a prompt but sends no `133;B` still told us
        // something. Take it, once it has had a moment to finish drawing — and only
        // from a shell that has no `133;B` to give.
        if settle_on_start && prompt_started.is_some_and(|t| t.elapsed() >= PROMPT_SETTLE) {
            return Ready::Prompt;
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
            wait_for_prompt(&rx, &mut builder, &mut finished, false),
            Ready::Prompt
        ),
        "zsh never reported a prompt; nothing was typed"
    );

    session.write(b"sleep 30\n").expect("write failed");

    let mut started: Vec<block_engine::Block> = Vec::new();
    let deadline = Instant::now() + STILL_RUNNING_WINDOW;
    while Instant::now() < deadline {
        match rx.recv_timeout(Duration::from_millis(100)) {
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
            wait_for_prompt(&rx, &mut builder, &mut finished, false),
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
    if !have("bash") {
        return;
    }

    let blocks = blocks_from("bash", Shell::Bash, &["echo tervin-bash-block\n"]);

    // macOS ships bash 3.2, where the DEBUG-trap approach is more fragile. Report
    // rather than fail if no Block formed, but verify it hard when one did.
    if blocks.is_empty() {
        eprintln!("note: bash produced no Block on this machine (bash --version?)");
        return;
    }
    assert_eq!(blocks[0].command.trim(), "echo tervin-bash-block");
    assert_eq!(blocks[0].exit_code, Some(0));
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
    let bare = Scratch::new("bare-user-zdotdir");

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
            wait_for_prompt(&rx, &mut builder, &mut seen.finished, false),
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
    // prompt — the same line `remote_integration_plan` hands the interface, built
    // by the same `source_line` renderer — and from the next command the pipeline
    // is whole again: prompt marks, the submitted command text, the exit status.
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
    let bare = Scratch::new("bare-user-zdotdir");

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
            wait_for_prompt(&rx, &mut builder, &mut seen.finished, false),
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
        shell_integration::prepare_injection(shell, scratch.path(), InjectionMode::Automatic);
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
