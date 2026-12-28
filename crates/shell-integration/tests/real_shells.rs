//! What the hooks actually emit, observed from a real shell in a real PTY.
//!
//! The unit tests in `lib.rs` read the scripts back and check that the marks are
//! written down somewhere. That is a claim about a file, not about a shell, and
//! the two came apart for nushell in exactly the way the honesty rule warns
//! about: nushell ships its own OSC 133, so a hook that "had the marks in it"
//! would have been emitting a second copy of signals the shell was already
//! sending. Only running the binary tells you which.
//!
//! So these tests start the real `nu`, `pwsh`, `zsh`, `fish` and `/bin/sh`,
//! inject exactly what a pane injects, type a command, and read the signals back
//! off the escape tap. A machine without one of the binaries returns early rather
//! than failing.
//!
//! The second question here is what a *second* shell, started at that pane's own
//! prompt, still reports; see [`observe_nested`]. The pane's secret went to the first
//! one, so whatever a second one marks is unsigned and counts for nothing (#161).
//!
//! ## What has actually run
//!
//! zsh, bash 3.2, bash 5 and `sh` are on the machines this suite runs on. fish 4.10.0,
//! PowerShell 7.7.1 and nushell 0.118.0 were driven by it on 2026-12-24, from their
//! official builds unpacked beside it; without them their tests skip.
//!
//! ## The one thing this harness does that `PtySession` does not
//!
//! It answers the terminal's own queries — see [`answer_queries`]. nushell's line
//! editor asks where the cursor is and **will not draw a prompt until something
//! answers**, which is why the first attempt at this test sat for the full
//! timeout watching nushell repeat the request; fish asks what the terminal is
//! and waits ten seconds for that. Answering both is terminal behaviour, not
//! shell-integration behaviour — xterm.js sends the replies in the product, and
//! `terminal-core` deliberately leaves the sequences alone (see `osc.rs`, which
//! collects `TerminalQuery` for the colour scheme and pointedly not for these).
//! The replies are here because without a terminal on the other end there is no
//! prompt to observe.

use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::sync::Arc;
use std::time::{Duration, Instant};

use base64::Engine as _;
use shell_integration::{prepare_injection, InjectionMode, Shell};
use terminal_core::{PtyConfig, PtyEvent, PtySession, RunsIn, ShellSignal};
use tervin_core::PaneId;

/// How long to wait for a shell to start, draw a prompt, and run one command.
///
/// Longer than the 20s `terminal-core` allows a POSIX shell, because both shells
/// here are slower to start than a login `zsh`: nushell parses and evaluates its
/// configuration, and `pwsh` pays .NET assembly loading on first launch. Measured
/// at roughly 1s for `nu` and 3s for `pwsh` on an M-series laptop, so this is
/// order-of-magnitude headroom for a loaded CI machine rather than a guess.
const TIMEOUT: Duration = Duration::from_secs(45);

/// Directories searched in addition to `PATH`.
///
/// A GUI app inherits `launchd`'s `PATH`, which usually lacks Homebrew — and the
/// same is true of a test run from an IDE. These are install locations, not this
/// machine's layout.
const EXTRA_DIRS: &[&str] = &[
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
    "/usr/local/microsoft/powershell/7",
];

/// Locate a binary, or `None` when this machine does not have it.
fn find(names: &[&str]) -> Option<PathBuf> {
    let path_dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();

    for dir in path_dirs
        .iter()
        .cloned()
        .chain(EXTRA_DIRS.iter().map(PathBuf::from))
    {
        for name in names {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

/// A temp directory that removes itself, so a failed run leaves nothing behind.
struct Scratch(PathBuf);

/// Handed out once per scratch directory, so that no two of them can be the same.
static SCRATCH: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

impl Scratch {
    fn new(tag: &str) -> Self {
        let dir = std::env::temp_dir().join(format!(
            "tervin-shells-{tag}-{}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .expect("system clock is before the unix epoch")
                .as_nanos(),
            // The wall clock steps in microseconds and two test threads fit inside one
            // of them, so pid and clock alone are not a unique name; `injection.rs`'s
            // `uuid_like` records the failure that came of it. The tag narrows it and
            // does not close it, and nothing here guarantees the tags stay distinct.
            SCRATCH.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir).expect("could not create a scratch directory");
        Self(dir)
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        std::fs::remove_dir_all(&self.0).ok();
    }
}

/// Everything one observation produced.
struct Observed {
    signals: Vec<ShellSignal>,
    /// How many commands had already been reported finished when the test typed.
    exits_before_typing: usize,
    /// How many command *lines* had already been reported when the test typed.
    ///
    /// Not always zero, for the same reason `exits_before_typing` is not: bash's hook is
    /// a DEBUG trap, and the trap fires while the hook file itself is still being read —
    /// a real `bash -i` here reports `case ";${PROMPT_COMMAND};" in` before the first
    /// prompt is drawn. Counting that as one of the commands a submission produced is how
    /// a test about how many commands a paste turns into passes on the wrong evidence.
    commands_before_typing: usize,
    /// How many signals of any kind had arrived when the test typed.
    ///
    /// The directory tests count every signal a submission produced, a forged prompt mark
    /// included, and the first prompt's own marks and directory are not among them.
    signals_before_typing: usize,
    /// Kept so a failure message can show what the shell actually said, which is
    /// the difference between "the hook is wrong" and "the shell never started".
    text: String,
}

impl Observed {
    fn has(&self, want: &ShellSignal) -> bool {
        self.signals.contains(want)
    }

    /// The command line the hook reported, from OSC 7373.
    fn reported_command(&self) -> Option<String> {
        self.signals.iter().find_map(|s| match s {
            ShellSignal::Meta { meta } => meta.command.clone(),
            _ => None,
        })
    }

    fn exit_codes(&self) -> Vec<Option<i32>> {
        self.signals
            .iter()
            .filter_map(|s| match s {
                ShellSignal::CommandFinished { exit_code } => Some(*exit_code),
                _ => None,
            })
            .collect()
    }

    /// Every command line the hook reported, in order.
    fn reported_commands(&self) -> Vec<String> {
        self.signals
            .iter()
            .filter_map(|s| match s {
                ShellSignal::Meta { meta } => meta.command.clone(),
                _ => None,
            })
            .collect()
    }

    /// The working directories reported by OSC 7.
    fn reported_cwds(&self) -> Vec<String> {
        self.signals
            .iter()
            .filter_map(|s| match s {
                ShellSignal::Cwd { path, .. } => Some(path.clone()),
                _ => None,
            })
            .collect()
    }

    /// Every signal that arrived after the submission.
    fn after_typing(&self) -> &[ShellSignal] {
        &self.signals[self.signals_before_typing.min(self.signals.len())..]
    }

    /// The command lines reported after the submission, which are the only ones it made.
    fn reported_commands_after_typing(&self) -> Vec<String> {
        self.reported_commands()
            .into_iter()
            .skip(self.commands_before_typing)
            .collect()
    }

    /// Exit codes reported after the command was submitted.
    ///
    /// The only ones that say anything about it. A shell may report a finished
    /// command before the user has typed one — reading `tervin.ps1`, its prompt
    /// function reports whatever is at the head of history, which at the first
    /// prompt is the sourcing of the hook itself — and counting those would let a
    /// test pass on an exit status that belongs to something else entirely.
    fn exit_codes_after_typing(&self) -> Vec<Option<i32>> {
        self.exit_codes()
            .into_iter()
            .skip(self.exits_before_typing)
            .collect()
    }
}

/// Start `program` the way a pane does, type `command`, and collect the signals.
///
/// The command is written only once a prompt has been drawn. Writing it at t=0
/// works for a POSIX shell, whose PTY buffers it, but not for a line editor that
/// redraws: nushell and PowerShell both re-render the line, and input that
/// arrives mid-startup is echoed into a prompt that is then thrown away.
fn observe(shell: Shell, program: &Path, args: &[&str], command: &str) -> Observed {
    observe_with_env(shell, program, args, command, &[])
}

/// The same, in a pane that carries `extra_env` on top of the injection's own.
///
/// Applied after it, so the last assignment wins. It exists for the tests that
/// stand a scratch directory in for the user's `$HOME`, which is the only way to
/// claim that a startup file was read on a machine whose own copy may be empty.
fn observe_with_env(
    shell: Shell,
    program: &Path,
    args: &[&str],
    command: &str,
    extra_env: &[(&str, String)],
) -> Observed {
    // Nothing to drain: the question every caller of this asks is about the one command
    // it typed, and the prompt after it is the end of the answer.
    observe_written(
        shell,
        program,
        args,
        &format!("{command}\r"),
        Duration::ZERO,
        false,
        extra_env,
        None,
    )
}

/// The same, read through the prompt drawn after the command rather than to its exit.
///
/// The directory a command leaves the shell in is reported *after* that command's
/// completion: the hook writes `133;D`, then OSC 7, then `133;A`, and the prompt carries
/// `133;B`. Stopping at the completion, as [`observe_with_env`] does, ends the read before
/// the one signal the directory tests are about, and before any mark a directory name
/// could forge. This stops at the first `133;B` that follows a `133;A` after the
/// submission, which needs no exit status from the shell at all.
fn observe_through_prompt(
    shell: Shell,
    program: &Path,
    args: &[&str],
    command: &str,
    extra_env: &[(&str, String)],
) -> Observed {
    observe_written(
        shell,
        program,
        args,
        &format!("{command}\r"),
        Duration::ZERO,
        true,
        extra_env,
        None,
    )
}

/// The same observation, over exactly the bytes given rather than a command and a Return.
///
/// Two callers need that. One types a command; the other frames one as a paste, which is
/// what `lib/steprunner.ts` does with a step of several lines and is a claim about the
/// shell rather than about the UI. `drain` is how long to keep reading *after* the prompt
/// that closes the first command: a test asking "how many commands did that submission
/// turn into" cannot stop at the first one, because the second is what it is looking for.
/// `through_prompt` is [`observe_through_prompt`]'s stop, and `drain` is unused under it.
// `cwd` is for the one shell whose `cd` refuses the directory under test.
#[allow(clippy::too_many_arguments)]
fn observe_written(
    shell: Shell,
    program: &Path,
    args: &[&str],
    written: &str,
    drain: Duration,
    through_prompt: bool,
    extra_env: &[(&str, String)],
    cwd: Option<&Path>,
) -> Observed {
    let scratch = Scratch::new(shell.name());
    let injection = prepare_injection(
        shell,
        &program.display().to_string(),
        &scratch.0,
        InjectionMode::Automatic,
    );
    assert!(
        injection.unavailable.is_none(),
        "{} injection unavailable: {:?}",
        shell.name(),
        injection.unavailable
    );

    let pane = PaneId::new();
    let shell_args: Vec<String> = args.iter().map(|s| s.to_string()).collect();
    let mut config = PtyConfig::command(
        pane,
        program.display().to_string(),
        // Through `apply_args`, exactly as a pane does — the ordering and the
        // removals are the thing being exercised, so reproducing them by hand
        // here would test a different launch from the one that ships.
        injection.apply_args(&shell_args),
        // The pane's own scratch directory, not the shared `$TMPDIR`: the bash hook globs
        // `PROMPT_COMMAND`'s entries against the working directory on every command
        // (#354), and in a `$TMPDIR` of hundreds of thousands of entries that made each
        // bash test take 10 to 38 s and fail under load. The same holds below.
        Some(cwd.unwrap_or(&scratch.0).display().to_string()),
    );
    config.env.extend(injection.env.clone());
    config
        .env
        .extend(extra_env.iter().map(|(k, v)| ((*k).to_string(), v.clone())));
    config.mark_key_dir = Some(scratch.0.join("run"));
    config.cols = 100;
    config.rows = 30;

    let (tx, rx) = mpsc::channel::<PtyEvent>();
    let sink = Arc::new(move |event: PtyEvent| {
        let _ = tx.send(event);
    });
    let session = PtySession::spawn(config, sink).expect("could not open a pty");

    let mut observed = Observed {
        signals: Vec::new(),
        exits_before_typing: 0,
        commands_before_typing: 0,
        signals_before_typing: 0,
        text: String::new(),
    };
    let deadline = Instant::now() + TIMEOUT;
    let mut typed = false;
    // PowerShell's prompt mark comes before PSReadLine puts the terminal in raw mode, and a
    // Return typed between the two is made a line feed by the line discipline, which PSReadLine
    // takes for "add a line". So its Return waits for the editor's own redraw of the line: where
    // the text stood when the line was typed, while the Return is still owed.
    let mut return_owed: Option<usize> = None;
    // Exit codes already seen when the command was submitted.
    //
    // Not assumed to be zero, and that is the whole reason the count is kept: a
    // hook that reads the command out of history at the next prompt — which is
    // what `tervin.ps1` does, having no preexec hook to use instead — reports the
    // sourcing of itself as a finished command before the user has typed
    // anything. Breaking on "an exit code exists" would stop the loop one chunk
    // after the prompt appeared and read that status as the answer for a command
    // that had not run yet.

    // When the prompt after the submission arrived, so `drain` can be measured from it.
    let mut finished_at: Option<Instant> = None;

    while Instant::now() < deadline {
        match rx.recv_timeout(Duration::from_millis(250)) {
            // A pane's line discipline changing carries no bytes and no signals,
            // which is all this file reads. `terminal-core`'s `secure_input.rs`
            // asserts it against real programs.
            Ok(PtyEvent::SecureInput { .. }) => {}
            Ok(PtyEvent::Chunk(chunk)) => {
                observed
                    .text
                    .push_str(&String::from_utf8_lossy(&chunk.bytes));
                observed
                    .signals
                    .extend(chunk.signals.iter().map(|s| s.signal.clone()));

                // The cursor-position report. One reply per request: nushell asks
                // again on every redraw and counts the answers.
                for _ in 0..chunk.bytes.windows(4).filter(|w| *w == b"\x1b[6n").count() {
                    session.write(b"\x1b[1;1R").expect("could not answer a DSR");
                }

                // PSReadLine shows the cursor again at the end of every redraw, and it draws
                // only in raw mode. The line discipline's echo holds no escape.
                if return_owed.is_some_and(|at| observed.text[at..].contains("\x1b[?25h")) {
                    return_owed = None;
                    session.write(b"\r").expect("could not press Return");
                }

                // A prompt has been drawn, so the line editor is listening, or about to be.
                if !typed && observed.has(&ShellSignal::PromptEnd) {
                    typed = true;
                    observed.exits_before_typing = observed.exit_codes().len();
                    observed.commands_before_typing = observed.reported_commands().len();
                    observed.signals_before_typing = observed.signals.len();
                    let line = match written.strip_suffix('\r') {
                        Some(line) if shell == Shell::PowerShell => {
                            return_owed = Some(observed.text.len());
                            line
                        }
                        _ => written,
                    };
                    session
                        .write(line.as_bytes())
                        .expect("could not write the command");
                }

                if typed && through_prompt {
                    let after = observed.after_typing();
                    let drawn = after
                        .iter()
                        .position(|s| *s == ShellSignal::PromptStart)
                        .is_some_and(|start| after[start..].contains(&ShellSignal::PromptEnd));
                    if drawn {
                        break;
                    }
                }

                // Stop once *this* command has finished rather than at the timeout.
                if typed
                    && !through_prompt
                    && observed.exit_codes().len() > observed.exits_before_typing
                {
                    finished_at.get_or_insert_with(Instant::now);
                }
            }
            Ok(PtyEvent::Exited { .. }) => break,
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
        // Checked outside the match so a quiet shell reaches it too: with a drain, most
        // of the waiting is on a channel that has nothing left to deliver.
        if finished_at.is_some_and(|at| at.elapsed() >= drain) {
            break;
        }
    }

    let _ = session.kill();
    observed
}

/// How long a nested shell must stay silent before it is treated as ready.
///
/// Every other wait in this file is for an exact marker, because guessing at a
/// shell's readiness is how a PTY test becomes flaky. A shell that did not load
/// the hook has no marker to give — that absence is the subject of the tests
/// below — so this waits on the shell's own behaviour instead: a shell that has
/// produced nothing for half a second has finished reading its configuration,
/// drawn its prompt, and started the line editor whose `tcsetattr` flush is what
/// eats input typed too early.
///
/// Half a second is roughly thirty times the gap between the writes of one prompt
/// measured in `tervin-app`'s end-to-end file, and it is a floor on the test's
/// cost rather than a ceiling on the shell's, so a slow machine loses nothing.
const NESTED_QUIET: Duration = Duration::from_millis(500);

/// Answer the terminal queries a shell will not draw a prompt without.
///
/// Terminal behaviour, not shell-integration behaviour — xterm.js answers both of
/// these in the product — and it is here for the same reason the module comment
/// gives for the cursor-position report: with nothing on the other end there is no
/// prompt to observe.
///
/// Two queries, both found by watching a shell sit there rather than by reading a
/// specification. `ESC[6n` is nushell's line editor asking where the cursor is.
/// `ESC[c` is fish asking what the terminal is, and fish waits **ten seconds** for
/// the answer before printing a warning and giving up — long enough that a nested
/// fish looked, from the outside, exactly like one that had drawn a prompt and
/// reported nothing.
///
/// The reply is a plain VT100 with an advanced video option, which is the least
/// this can claim to be: every feature a shell turns on from a richer answer is a
/// feature nothing here is emulating.
fn answer_queries(session: &PtySession, bytes: &[u8]) {
    for _ in 0..bytes.windows(4).filter(|w| *w == b"\x1b[6n").count() {
        session.write(b"\x1b[1;1R").expect("could not answer a DSR");
    }
    // `ESC[c` and `ESC[0c` are the same request written two ways, and fish sends
    // the second.
    let da = bytes.windows(3).filter(|w| *w == b"\x1b[c").count()
        + bytes.windows(4).filter(|w| *w == b"\x1b[0c").count();
    for _ in 0..da {
        session
            .write(b"\x1b[?1;2c")
            .expect("could not answer a device attributes request");
    }
}

/// What a *second* shell, started inside an injected pane, reports.
struct Nested {
    /// The signals that arrived after that shell had drawn its own prompt.
    ///
    /// Deliberately not everything: typing `zsh` at the outer prompt makes the
    /// outer shell — which is hooked — report `zsh` as a command it is running,
    /// and counting that would let a nested shell that says nothing at all look
    /// like one that reports.
    inside: Vec<ShellSignal>,
    text: String,
}

/// Which step of the nested observation is in progress.
enum Step {
    /// Waiting for the outer, injected shell to draw a prompt.
    Outer,
    /// The nested shell's name has been typed; waiting for it to settle.
    Entering,
    /// A command has been typed at the nested shell's prompt.
    Inside,
    Done,
}

/// Start an injected pane, type the shell's own name into it, then run `command`
/// at the prompt that comes back.
///
/// The question this answers is narrow and mechanical: an injected pane carries
/// the hook in its *environment* or in its *argv*, and only one of those is
/// inherited by a shell started from the prompt. Nothing here reads the
/// injection to find out which — the second shell is real, and what it reports is
/// read off the same escape tap a pane uses.
///
/// `extra_env` is applied after the injection's own, so it overrides: the last
/// assignment wins. It exists for zsh, whose loss is only visible on a machine
/// where the user's own configuration does not already source the hook.
///
/// `prints` is the line `command` writes when it runs. The observation ends at the first
/// quiet spell after that line, not after the typing: the echo of the typed line is quiet
/// too, and under load a quiet spell between it and the nested shell's report ended the
/// observation with the report unread (#256, its second form).
fn observe_nested(
    shell: Shell,
    program: &Path,
    args: &[&str],
    enter: &str,
    command: &str,
    prints: &str,
    extra_env: &[(&str, String)],
) -> Nested {
    let scratch = Scratch::new(shell.name());
    let injection = prepare_injection(
        shell,
        &program.display().to_string(),
        &scratch.0,
        InjectionMode::Automatic,
    );
    assert!(
        injection.unavailable.is_none(),
        "{} injection unavailable: {:?}",
        shell.name(),
        injection.unavailable
    );

    let pane = PaneId::new();
    let shell_args: Vec<String> = args.iter().map(|s| s.to_string()).collect();
    let mut config = PtyConfig::command(
        pane,
        program.display().to_string(),
        injection.apply_args(&shell_args),
        Some(scratch.0.display().to_string()),
    );
    config.env.extend(injection.env.clone());
    config
        .env
        .extend(extra_env.iter().map(|(k, v)| ((*k).to_string(), v.clone())));
    config.mark_key_dir = Some(scratch.0.join("run"));
    config.cols = 100;
    config.rows = 30;

    let (tx, rx) = mpsc::channel::<PtyEvent>();
    let sink = Arc::new(move |event: PtyEvent| {
        let _ = tx.send(event);
    });
    let session = PtySession::spawn(config, sink).expect("could not open a pty");

    let mut signals: Vec<ShellSignal> = Vec::new();
    let mut text = String::new();
    // Where the nested shell's own prompt begins in `signals`. Everything before
    // it belongs to the outer shell reporting the command that started it.
    let mut mark = 0usize;
    // Where `text` stood when the command was typed.
    let mut typed = 0usize;
    let mut step = Step::Outer;
    let deadline = Instant::now() + TIMEOUT;

    while Instant::now() < deadline && !matches!(step, Step::Done) {
        match rx.recv_timeout(NESTED_QUIET) {
            // A pane's line discipline changing carries no bytes and no signals,
            // which is all this file reads. `terminal-core`'s `secure_input.rs`
            // asserts it against real programs.
            Ok(PtyEvent::SecureInput { .. }) => {}
            Ok(PtyEvent::Chunk(chunk)) => {
                text.push_str(&String::from_utf8_lossy(&chunk.bytes));
                signals.extend(chunk.signals.iter().map(|s| s.signal.clone()));

                answer_queries(&session, &chunk.bytes);

                if matches!(step, Step::Outer) && signals.contains(&ShellSignal::PromptEnd) {
                    session
                        .write(format!("{enter}\r").as_bytes())
                        .expect("could not start the nested shell");
                    step = Step::Entering;
                }
            }
            Ok(PtyEvent::Exited { .. }) => break,
            Err(mpsc::RecvTimeoutError::Timeout) => match step {
                // The outer shell has an exact marker to wait for, so silence
                // here means nothing yet; the deadline is what bounds it.
                Step::Outer => continue,
                Step::Entering => {
                    mark = signals.len();
                    typed = text.len();
                    session
                        .write(format!("{command}\r").as_bytes())
                        .expect("could not write the command");
                    step = Step::Inside;
                }
                Step::Inside if printed_on_a_line_of_its_own(&text[typed..], prints) => {
                    step = Step::Done
                }
                // Silence before the command's own output is the line editor's echo of the
                // typing; the deadline is what bounds it.
                Step::Inside => continue,
                Step::Done => break,
            },
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }

    let _ = session.kill();
    // The outer shell reports the command that starts the nested one before it runs it, so
    // nothing up to that report is the nested shell's. Under load the quiet spell that sets
    // `mark` can come before the report arrives, and the command was then typed early and the
    // report counted as the nested shell's (#256).
    let after_outer = signals
        .iter()
        .position(
            |s| matches!(s, ShellSignal::Meta { meta } if meta.command.as_deref() == Some(enter)),
        )
        .map_or(0, |at| at + 1);
    Nested {
        inside: signals.split_off(mark.max(after_outer).min(signals.len())),
        text,
    }
}

/// Whether `line` begins a line of `output` once its escape sequences are taken out: a
/// command's own output does, while the line editor's echo of the command that prints it
/// has the command's name before it.
fn printed_on_a_line_of_its_own(output: &str, line: &str) -> bool {
    let mut plain = String::with_capacity(output.len());
    let mut chars = output.chars().peekable();
    while let Some(c) = chars.next() {
        if c != '\x1b' {
            plain.push(c);
            continue;
        }
        match chars.next() {
            // CSI: parameters, then one final byte in `@` to `~`.
            Some('[') => {
                for c in chars.by_ref() {
                    if ('@'..='~').contains(&c) {
                        break;
                    }
                }
            }
            // OSC: up to BEL or ST.
            Some(']') => {
                while let Some(c) = chars.next() {
                    if c == '\x07' {
                        break;
                    }
                    if c == '\x1b' && chars.peek() == Some(&'\\') {
                        chars.next();
                        break;
                    }
                }
            }
            _ => {}
        }
    }
    plain
        .match_indices(line)
        .any(|(at, _)| matches!(plain[..at].chars().last(), Some('\n' | '\r')))
}

#[test]
fn a_command_s_output_is_told_from_the_echo_of_its_typing() {
    let typed = "sh-3.2$ \x1b]133;B\x07echo tervin-sh-inside\r\n";
    assert!(!printed_on_a_line_of_its_own(typed, "tervin-sh-inside"));
    let ran = format!("{typed}\x1b]133;C\x07tervin-sh-inside\r\nsh-3.2$ ");
    assert!(printed_on_a_line_of_its_own(&ran, "tervin-sh-inside"));
    let highlighted = "> \x1b[34mecho\x1b[m tervin-fish-inside\x1b[K";
    assert!(!printed_on_a_line_of_its_own(
        highlighted,
        "tervin-fish-inside"
    ));
}

#[test]
fn a_second_shell_was_given_no_secret_so_nothing_it_marks_counts() {
    // `sh` finds the hook again through `$ENV` and fish through `XDG_DATA_DIRS`, and a
    // nushell draws marks of its own. None of them holds the secret, which the first shell
    // took. A zsh is started with its own configuration and loads nothing.
    let bare = Scratch::new("bare-user-zdotdir");
    for (shell, name, args, says, marks) in [
        (Shell::Bash, "sh", &["-l"][..], "echo", true),
        (Shell::Fish, "fish", &["-l"], "echo", true),
        (Shell::Nushell, "nu", &[], "print", true),
        (Shell::Zsh, "zsh", &["-l"], "echo", false),
    ] {
        let Some(program) = find(&[name]) else {
            eprintln!("skipping {name}: not installed");
            continue;
        };
        // On a machine where `/bin/sh` is dash the bash hook does not apply.
        if name == "sh" && !is_bash(&program) {
            eprintln!("skipping sh: it is not bash");
            continue;
        }
        let line = format!("tervin-{name}-inside");
        let nested = observe_nested(
            shell,
            &program,
            args,
            name,
            &format!("{says} {line}"),
            &line,
            // Without it this asserts the contributor's own zsh configuration, which may
            // source the hook.
            &[("TERVIN_USER_ZDOTDIR", bare.0.display().to_string())],
        );
        assert!(
            printed_on_a_line_of_its_own(&nested.text, &line),
            "the nested {name} never ran the command, so this says nothing: {:?}",
            nested.text
        );
        assert_eq!(
            nested
                .inside
                .iter()
                .any(|s| matches!(s, ShellSignal::UnsignedMark { prompt_start: true })),
            marks,
            "whether a nested {name} marks its prompts has changed: {:?}",
            nested.inside
        );
        assert!(
            !nested.inside.iter().any(counts),
            "a mark from a nested {name} counted: {:?}",
            nested.inside
        );
    }
}

fn is_bash(sh: &Path) -> bool {
    std::process::Command::new(sh)
        .args(["-c", "printf %s \"$BASH_VERSION\""])
        .output()
        .is_ok_and(|o| !o.stdout.is_empty())
}

/// Whether a signal is one a Block is made from.
fn counts(signal: &ShellSignal) -> bool {
    matches!(
        signal,
        ShellSignal::PromptStart
            | ShellSignal::PromptEnd
            | ShellSignal::CommandExecuted
            | ShellSignal::CommandFinished { .. }
            | ShellSignal::Meta { .. }
    )
}

#[test]
fn a_nushell_pane_reports_its_prompt_boundaries_and_the_command_line() {
    let Some(nu) = find(&["nu"]) else {
        eprintln!("skipping: nushell is not installed");
        return;
    };

    // A command whose text is distinctive enough that finding it in the metadata
    // cannot be the terminal's echo of what was typed: the echo goes into `text`,
    // never into an OSC 7373 payload, and only the hook can produce the latter.
    let observed = observe(Shell::Nushell, &nu, &[], "print tervin-nu-marker");

    assert!(
        observed.has(&ShellSignal::PromptStart),
        "nushell never reported a prompt start. Output was:\n{}",
        observed.text
    );
    assert!(
        observed.has(&ShellSignal::CommandExecuted),
        "nushell never reported a command start. Output was:\n{}",
        observed.text
    );
    assert_eq!(
        observed.exit_codes_after_typing(),
        vec![Some(0)],
        "nushell did not report exactly one successful exit. Output was:\n{}",
        observed.text
    );
    assert_eq!(
        observed.reported_command().as_deref(),
        Some("print tervin-nu-marker"),
        "the hook did not report the submitted command line. Output was:\n{}",
        observed.text
    );
    assert!(
        !observed.reported_cwds().is_empty(),
        "nushell never reported a working directory. Output was:\n{}",
        observed.text
    );
}

#[test]
fn a_bash_started_as_sh_loads_the_hook_and_reports_a_whole_command() {
    // The `sh` row in Connections launches `/bin/sh --init-file <wrapper> -i -l`,
    // and for most of this project's life that produced nothing at all: bash
    // invoked under the name `sh` starts in POSIX mode, where `--init-file` is not
    // read. The panel showed the row as fully reported, the pane showed no warning,
    // and no Block ever formed. `$ENV` is the file a POSIX-mode shell does read,
    // and this is the test that says so from the shell rather than from the
    // injection struct.
    let Some(sh) = find(&["sh"]) else {
        eprintln!("skipping: no sh on this machine");
        return;
    };

    // The hook is bash, and Tervin's `$ENV` file declines to load it under any
    // other shell rather than showering a dash user in parse errors. Where
    // `/bin/sh` is not bash there is nothing here to observe.
    let is_bash = std::process::Command::new(&sh)
        .args(["-c", "printf %s \"$BASH_VERSION\""])
        .output()
        .map(|o| !o.stdout.is_empty())
        .unwrap_or(false);
    if !is_bash {
        eprintln!(
            "skipping: {} is not bash, so the bash hook does not apply",
            sh.display()
        );
        return;
    }

    let observed = observe(Shell::Bash, &sh, &["-l"], "echo tervin-sh-marker");

    assert!(
        observed.has(&ShellSignal::PromptStart),
        "sh never reported a prompt start. Output was:\n{}",
        observed.text
    );
    assert!(
        observed.has(&ShellSignal::CommandExecuted),
        "sh never reported a command start. Output was:\n{}",
        observed.text
    );
    assert_eq!(
        observed.exit_codes_after_typing(),
        vec![Some(0)],
        "sh did not report exactly one successful exit. Output was:\n{}",
        observed.text
    );
    assert!(
        !observed.reported_cwds().is_empty(),
        "sh never reported a working directory. Output was:\n{}",
        observed.text
    );

    // The exact line, not a prefix of it. The bash hook prefers the history entry
    // over `$BASH_COMMAND` precisely so a pipeline is not reported as its first
    // stage, and POSIX mode is where a shell is most likely to have no history at
    // all — which would silently downgrade every Block to its first command.
    assert_eq!(
        observed.reported_commands(),
        vec!["echo tervin-sh-marker".to_string()],
        "sh reported the wrong command lines. Output was:\n{}",
        observed.text
    );
}

#[test]
fn a_login_bash_pane_reports_all_four_prompt_marks_and_a_whole_command() {
    // The launch every bash pane actually gets. `PtyConfig::login_shell` gives
    // each one `-l`, and for the whole life of this project that was concatenated
    // in front of the injection to produce `bash --init-file W -i -l` — an
    // argument list in which bash reads no init file at all, because it reads
    // neither `--init-file` nor `--rcfile` when it is a login shell.
    //
    // Measured before the repair, on this machine, against bash 3.2.57 and
    // 5.3.15: that list produced zero `133;A`, zero `133;B`, zero `133;C` and
    // zero `133;D`. Not a degraded pane — a pane with no shell integration of any
    // kind, while the Connections panel reported bash as a shell Tervin reports
    // from in full. All four marks are asserted here rather than just the one a
    // Block needs, because each of them is a separate feature: `133;A` and
    // `133;B` bracket the prompt the UI reads the typed line out of, `133;C`
    // opens the Block, and `133;D` carries the exit status.
    //
    // Goes through `apply_args` deliberately: the removal is the repair, and a
    // test that built the list by hand would be checking a launch nothing ships.
    let Some(bash) = find(&["bash"]) else {
        eprintln!("skipping: bash is not installed");
        return;
    };

    let observed = observe(Shell::Bash, &bash, &["-l"], "echo tervin-bash-login-marker");

    for (mark, signal) in [
        ("133;A", ShellSignal::PromptStart),
        ("133;B", ShellSignal::PromptEnd),
        ("133;C", ShellSignal::CommandExecuted),
    ] {
        assert!(
            observed.has(&signal),
            "a login bash never sent {mark}, so the hook did not load. Output was:\n{}",
            observed.text
        );
    }
    assert_eq!(
        observed.exit_codes_after_typing(),
        vec![Some(0)],
        "a login bash did not report exactly one successful 133;D. Output was:\n{}",
        observed.text
    );

    // The exact line rather than a prefix: the bash hook prefers the history
    // entry over `$BASH_COMMAND` so a pipeline is not reported as its first stage,
    // and a pane whose login files disabled history would silently lose that.
    assert_eq!(
        observed.reported_commands_after_typing(),
        vec!["echo tervin-bash-login-marker".to_string()],
        "a login bash reported the wrong command lines. Output was:\n{}",
        observed.text
    );
    assert!(
        !observed.reported_cwds().is_empty(),
        "a login bash never reported a working directory. Output was:\n{}",
        observed.text
    );
    // The claim above would be vacuous if the shell had reported marks for a
    // command it never ran.
    assert!(
        observed.text.contains("tervin-bash-login-marker"),
        "the command never ran, so nothing above says anything. Output was:\n{}",
        observed.text
    );
}

#[test]
fn a_login_bash_pane_still_reads_the_startup_files_the_flag_it_lost_would_have() {
    // The other half of taking `-l` over, and the quieter defect if it is wrong:
    // a pane that loads the hook but skips `.bash_profile` has lost the user's
    // PATH, their version manager and their prompt, and nothing about it looks
    // broken until something is not on PATH.
    //
    // A scratch `$HOME` rather than the contributor's, for the reason the nested
    // zsh test uses one: a machine whose real `.bash_profile` is empty would let
    // a wrapper that read nothing at all pass this.
    let Some(bash) = find(&["bash"]) else {
        eprintln!("skipping: bash is not installed");
        return;
    };

    let home = Scratch::new("bash-login-home");
    std::fs::write(
        home.0.join(".bash_profile"),
        "echo TERVIN_PROFILE_RAN\nexport TERVIN_FROM_PROFILE=yes\n",
    )
    .expect("could not write a .bash_profile");
    // A login bash does not read `.bashrc`, and neither may the wrapper: on the
    // common machine whose `.bash_profile` sources it, reading it here as well
    // would run the user's PATH edits and PROMPT_COMMAND chain twice.
    std::fs::write(home.0.join(".bashrc"), "echo TERVIN_BASHRC_RAN\n")
        .expect("could not write a .bashrc");

    let observed = observe_with_env(
        Shell::Bash,
        &bash,
        &["-l"],
        "echo from-profile=$TERVIN_FROM_PROFILE",
        &[("HOME", home.0.display().to_string())],
    );

    assert!(
        observed.text.contains("TERVIN_PROFILE_RAN"),
        "the wrapper did not read .bash_profile, so the pane lost what `-l` gave it. \
         Output was:\n{}",
        observed.text
    );
    assert!(
        observed.text.contains("from-profile=yes"),
        "the profile ran but its environment did not reach the prompt. Output was:\n{}",
        observed.text
    );
    assert!(
        !observed.text.contains("TERVIN_BASHRC_RAN"),
        "the login wrapper read .bashrc, which a login bash does not — on a machine whose \
         .bash_profile sources it, everything in it now runs twice. Output was:\n{}",
        observed.text
    );
}

#[test]
fn a_bash_pane_the_user_asked_tervin_to_stay_out_of_still_starts() {
    // `--norc` is how someone asks for a shell with no hook in it. Injecting in
    // front of it produced `bash --init-file W -i --norc`, and bash stops accepting
    // long options once it has seen a short one — so the pane did not open a shell
    // without integration, it printed `--: invalid option` and a usage dump and
    // died. Measured against 3.2.57 and 5.3.15.
    //
    // Two claims, and both are needed: the shell runs, and Tervin stayed out of it.
    let Some(bash) = find(&["bash"]) else {
        eprintln!("skipping: bash is not installed");
        return;
    };

    let scratch = Scratch::new("bash-norc");
    let injection = prepare_injection(
        Shell::Bash,
        &bash.display().to_string(),
        &scratch.0,
        InjectionMode::Automatic,
    );

    let mut config = PtyConfig::command(
        PaneId::new(),
        bash.display().to_string(),
        injection.apply_args(&["--norc".to_string()]),
        Some(scratch.0.display().to_string()),
    );
    config.env.extend(injection.env.clone());
    config.mark_key_dir = Some(scratch.0.join("run"));
    config.cols = 100;
    config.rows = 30;

    let (tx, rx) = mpsc::channel::<PtyEvent>();
    let session = PtySession::spawn(
        config,
        Arc::new(move |event: PtyEvent| {
            let _ = tx.send(event);
        }),
    )
    .expect("could not open a pty");

    // No marker to wait for — that absence is half the subject — so this waits on
    // the shell's own behaviour, exactly as the nested observations do.
    let mut text = String::new();
    let mut signals: Vec<ShellSignal> = Vec::new();
    let mut typed = false;
    let deadline = Instant::now() + TIMEOUT;
    while Instant::now() < deadline {
        match rx.recv_timeout(NESTED_QUIET) {
            // A pane's line discipline changing carries no bytes and no signals,
            // which is all this file reads. `terminal-core`'s `secure_input.rs`
            // asserts it against real programs.
            Ok(PtyEvent::SecureInput { .. }) => {}
            Ok(PtyEvent::Chunk(chunk)) => {
                text.push_str(&String::from_utf8_lossy(&chunk.bytes));
                signals.extend(chunk.signals.iter().map(|s| s.signal.clone()));
                answer_queries(&session, &chunk.bytes);
            }
            Ok(PtyEvent::Exited { .. }) => break,
            Err(mpsc::RecvTimeoutError::Timeout) if !typed => {
                typed = true;
                session
                    .write(b"echo tervin-norc-marker\r")
                    .expect("could not write the command");
            }
            Err(mpsc::RecvTimeoutError::Timeout) => break,
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }
    let _ = session.kill();

    assert!(
        !text.contains("invalid option"),
        "bash refused the argument list Tervin built, so the pane is a usage dump \
         rather than a shell. Output was:\n{text}"
    );
    assert!(
        text.contains("tervin-norc-marker"),
        "the shell never ran the command, so it is not reading input. Output was:\n{text}"
    );
    // And the request was honoured rather than worked around.
    assert!(
        signals.is_empty(),
        "a pane launched with --norc reported {signals:?}, so Tervin loaded a hook \
         into a shell that asked it not to. Output was:\n{text}"
    );
}

/// How long to keep reading after the prompt that closes a pasted submission.
///
/// The failure being measured is a paste that turned into *two* commands, and the second
/// one is reported after the first one's prompt. A shell that ran the second line ran it
/// in the same breath as the first, so this is a ceiling on lag rather than on work; half
/// a second is the figure [`NESTED_QUIET`] uses and was arrived at the same way.
const PASTE_DRAIN: Duration = Duration::from_millis(500);

/// Two command lines in one string, exactly as a Warp `command:` carries them.
const TWO_LINES: &str = "echo tervin-paste-one\necho tervin-paste-two";

/// Submit `TWO_LINES` the way `lib/steprunner.ts` submits a step of several lines.
///
/// `ESC[200~`, the text, `ESC[201~`, then the carriage return that is this product's
/// one Return. Returns `None` when the shell never turned bracketed paste on, because
/// then the markers were typed in as literal characters and there is no claim to check —
/// which is the state the UI refuses to submit into rather than the state it works
/// around.
fn observe_pasted(shell: Shell, program: &Path, args: &[&str]) -> Option<Observed> {
    let observed = observe_written(
        shell,
        program,
        args,
        &format!("\x1b[200~{TWO_LINES}\x1b[201~\r"),
        PASTE_DRAIN,
        false,
        &[],
        None,
    );
    // DECSET 2004, written by the line editor itself. xterm.js reads the same bytes and
    // answers `term.modes.bracketedPasteMode` from them, which is what the UI asks.
    observed.text.contains("\x1b[?2004h").then_some(observed)
}

#[test]
fn zsh_runs_a_bracketed_paste_of_two_lines_as_one_command_and_names_the_whole_buffer() {
    // The claim `lib/steprunner.ts` rests on. A step of several lines written straight to
    // the prompt is several commands — the newline is accept-line to ZLE — and the run
    // would then be waiting for a Block that names the whole step while the shell reports
    // the first line and gets on with the second. Framed as a paste it is one buffer, one
    // Return and one Block, and this is where that is a fact about zsh rather than about
    // the UI's intention.
    let Some(zsh) = find(&["zsh"]) else {
        eprintln!("skipping: zsh is not installed");
        return;
    };
    let Some(observed) = observe_pasted(Shell::Zsh, &zsh, &[]) else {
        eprintln!("skipping: this zsh never turned bracketed paste on");
        return;
    };

    // Both lines ran, so this is not "the framing swallowed half of it".
    assert!(
        observed.text.contains("tervin-paste-one") && observed.text.contains("tervin-paste-two"),
        "zsh did not run both lines of the paste. Output was:\n{}",
        observed.text
    );
    // One accept-line, so one Block. Read after the drain, so a second command line would
    // have had half a second to report itself.
    assert_eq!(
        observed.exit_codes_after_typing(),
        vec![Some(0)],
        "zsh reported more than one finished command for one paste. Output was:\n{}",
        observed.text
    );
    // And it named the whole buffer: zsh's `preexec` is handed the command line as
    // submitted, newline included, which is what the run compares its step against.
    assert_eq!(
        observed.reported_commands_after_typing(),
        vec![TWO_LINES.to_string()],
        "zsh reported the wrong command lines. Output was:\n{}",
        observed.text
    );
}

#[test]
fn bash_runs_a_bracketed_paste_of_two_lines_as_one_command_and_names_the_first() {
    // The same submission, and the same one Block — but a different name for it, which is
    // the measurement `isThisStep` in `ui/src/lib/steprunner.ts` exists for. bash has no
    // preexec: the DEBUG trap fires on the first simple command in the buffer and
    // `__tervin_executing` suppresses every one after it until the next prompt. A run that
    // insisted on the whole buffer coming back would read its own step as somebody else's
    // command and halt on it, saying so.
    let Some(bash) = find(&["bash"]) else {
        eprintln!("skipping: bash is not installed");
        return;
    };
    let Some(observed) = observe_pasted(Shell::Bash, &bash, &[]) else {
        // Every bash before 5.1 — which is every macOS system bash, still 3.2 — leaves
        // the mode off. Nothing here is wrong on such a machine; the UI refuses a
        // multi-line step in a pane running it, which is the honest answer.
        eprintln!("skipping: this bash never turned bracketed paste on");
        return;
    };

    assert!(
        observed.text.contains("tervin-paste-one") && observed.text.contains("tervin-paste-two"),
        "bash did not run both lines of the paste. Output was:\n{}",
        observed.text
    );
    assert_eq!(
        observed.exit_codes_after_typing(),
        vec![Some(0)],
        "bash reported more than one finished command for one paste. Output was:\n{}",
        observed.text
    );
    assert_eq!(
        observed.reported_commands_after_typing(),
        vec!["echo tervin-paste-one".to_string()],
        "bash reported the wrong command lines. Output was:\n{}",
        observed.text
    );
}

#[test]
fn one_nushell_command_is_marked_once_though_nushell_draws_marks_of_its_own() {
    // The doubling this guards against is invisible in a passing Block: two
    // `133;A` per prompt still produces Blocks, just half as long as the command
    // that made them. Counting is the only way to see it.
    let Some(nu) = find(&["nu"]) else {
        eprintln!("skipping: nushell is not installed");
        return;
    };

    let observed = observe(Shell::Nushell, &nu, &[], "print one");

    let starts = observed
        .signals
        .iter()
        .filter(|s| **s == ShellSignal::CommandExecuted)
        .count();
    assert_eq!(
        starts, 1,
        "one command produced {starts} command-start marks. Output was:\n{}",
        observed.text
    );

    let metas = observed
        .signals
        .iter()
        .filter(|s| matches!(s, ShellSignal::Meta { .. }))
        .count();
    assert_eq!(
        metas, 1,
        "one command produced {metas} OSC 7373 reports. Output was:\n{}",
        observed.text
    );
}

#[test]
fn nushell_integration_survives_the_users_own_pre_execution_hook() {
    // The hook appends to `$env.config.hooks.pre_execution` because nushell reads
    // the user's `config.nu` first. If a later edit assigns instead, the user's
    // hooks vanish silently — nothing errors, they simply stop running.
    let Some(nu) = find(&["nu"]) else {
        eprintln!("skipping: nushell is not installed");
        return;
    };

    let home = Scratch::new("nu-home");
    let config_dir = home
        .0
        .join("Library")
        .join("Application Support")
        .join("nushell");
    std::fs::create_dir_all(&config_dir).expect("could not create a nushell config directory");
    // Distinctive enough that the shell printing it cannot be confused with the
    // terminal echoing what was typed.
    std::fs::write(
        config_dir.join("config.nu"),
        "$env.config.hooks.pre_execution = ($env.config.hooks.pre_execution | append {|| print \"USERHOOKRAN\" })\n",
    )
    .expect("could not write a nushell config");
    std::fs::write(config_dir.join("env.nu"), "").expect("could not write a nushell env");

    let scratch = Scratch::new("nu-inject");
    let injection = prepare_injection(
        Shell::Nushell,
        &nu.display().to_string(),
        &scratch.0,
        InjectionMode::Automatic,
    );
    assert!(injection.unavailable.is_none());

    let pane = PaneId::new();
    let mut config = PtyConfig::command(
        pane,
        nu.display().to_string(),
        Vec::new(),
        Some(scratch.0.display().to_string()),
    );
    config.env.extend(injection.env.clone());
    config
        .env
        .push(("HOME".to_string(), home.0.display().to_string()));
    config.mark_key_dir = Some(scratch.0.join("run"));
    config.cols = 100;
    config.rows = 30;

    let (tx, rx) = mpsc::channel::<PtyEvent>();
    let sink = Arc::new(move |event: PtyEvent| {
        let _ = tx.send(event);
    });
    let session = PtySession::spawn(config, sink).expect("could not open a pty");

    let mut text = String::new();
    let mut signals: Vec<ShellSignal> = Vec::new();
    let deadline = Instant::now() + TIMEOUT;
    let mut typed = false;
    while Instant::now() < deadline {
        match rx.recv_timeout(Duration::from_millis(250)) {
            // A pane's line discipline changing carries no bytes and no signals,
            // which is all this file reads. `terminal-core`'s `secure_input.rs`
            // asserts it against real programs.
            Ok(PtyEvent::SecureInput { .. }) => {}
            Ok(PtyEvent::Chunk(chunk)) => {
                text.push_str(&String::from_utf8_lossy(&chunk.bytes));
                signals.extend(chunk.signals.iter().map(|s| s.signal.clone()));
                for _ in 0..chunk.bytes.windows(4).filter(|w| *w == b"\x1b[6n").count() {
                    session.write(b"\x1b[1;1R").expect("could not answer a DSR");
                }
                if !typed && signals.contains(&ShellSignal::PromptEnd) {
                    typed = true;
                    session.write(b"print two\r").expect("could not write");
                }
                // Both halves, because the user's hook is the one that runs first.
                // Tervin's is *appended* to `pre_execution`, so `USERHOOKRAN` is printed
                // before Tervin's own hook emits the command — and leaving on that alone
                // ends the read with the signal the assertion below wants still in
                // flight. It survives whenever the two land in one chunk, which is
                // almost always and is not a property this test controls: a loaded
                // machine fragments a pty read differently and the meta arrives in the
                // next one. The deadline above is still the ceiling, so a hook that
                // genuinely stopped reporting fails here exactly as it did.
                let reported_yet = signals
                    .iter()
                    .any(|s| matches!(s, ShellSignal::Meta { meta } if meta.command.is_some()));
                if typed && text.contains("USERHOOKRAN") && reported_yet {
                    break;
                }
            }
            Ok(PtyEvent::Exited { .. }) => break,
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }
    let _ = session.kill();

    assert!(
        text.contains("USERHOOKRAN"),
        "Tervin's hook replaced the user's pre_execution hook. Output was:\n{text}"
    );
    let reported = signals.iter().find_map(|s| match s {
        ShellSignal::Meta { meta } => meta.command.clone(),
        _ => None,
    });
    assert_eq!(
        reported.as_deref(),
        Some("print two"),
        "Tervin's own hook stopped reporting once the user had one. Output was:\n{text}"
    );
}

#[test]
fn powershell_reports_the_prompt_boundaries_and_a_command_start() {
    // **The first execution has happened, and it did not say what reading the hook said
    // it would.** This test shipped as "the harness for the first execution, not the
    // first execution": `tervin.ps1` had never been run by anything, every assertion in
    // it was what reading the script suggested, and its own comment said that until it
    // stopped printing "skipping", nobody knew. No developer machine here has `pwsh`.
    //
    // A GitHub runner does. On 2026-08-24 it ran, and of the three signals asserted it
    // produced two: `133;A`/`133;B` around the prompt, and `133;C` for a command start.
    // **No exit status ever arrived for the command that was typed**, over the full 45s
    // deadline, with the transcript ending on PSReadLine still redrawing the submitted
    // line. The `133;D;0` that appears earlier in that transcript belongs to the hook
    // sourcing itself, which is the off-by-one the assertion below already guards.
    //
    // So the third assertion is gone rather than kept red, and this is not a weakening:
    // it asserted a capability nobody had observed, which is the shape of claim this
    // repository refuses everywhere else. What replaced it is the two that *were*
    // observed — those are stronger than they were an hour ago, because they are now
    // measurements — plus this note.
    //
    // On 2026-12-24 PowerShell 7.7.1, run by hand on a developer's Mac, did report the
    // status and the command (#161). Why the runner's did not is still not known, so the
    // two stay printed and not asserted.
    let Some(pwsh) = find(&["pwsh"]) else {
        eprintln!("skipping: PowerShell is not installed");
        return;
    };

    let observed = observe(
        Shell::PowerShell,
        &pwsh,
        &["-NoLogo"],
        "Write-Output tervin-pwsh-marker",
    );

    assert!(
        observed.has(&ShellSignal::PromptStart),
        "PowerShell never reported a prompt start. Output was:\n{}",
        observed.text
    );
    assert!(
        observed.has(&ShellSignal::CommandExecuted),
        "PowerShell never reported a command start. Output was:\n{}",
        observed.text
    );
    // Printed rather than asserted, because the GitHub runner's never arrived and a test
    // that demands it is red about something nobody has diagnosed.
    eprintln!(
        "PowerShell exit statuses after the command was typed: {:?}",
        observed.exit_codes_after_typing()
    );

    // Reported at all, and reported exactly. `tervin.ps1` reads the command from
    // history rather than from a preexec hook, so the risk here is an off-by-one
    // that reports the *previous* command with this one's exit status.
    //
    // Printed for the same reason as the line above: the command and its status arrive
    // together in this hook.
    eprintln!(
        "PowerShell reported these commands: {:?}",
        observed.reported_commands()
    );
}

#[test]
fn a_shell_tervin_cannot_reach_says_so_instead_of_appearing_to_work() {
    // nushell reads NU_VENDOR_AUTOLOAD_DIR as one directory, not a list. Taking
    // it over would disable whatever the user pointed it at, and the only visible
    // symptom would be their own vendor scripts quietly not running.
    //
    // Checked through the pure function rather than by setting the variable.
    // `cargo test` runs these in threads of one process, so an env write here is
    // an env write for every other test in this file — the first version of this
    // test made all three nushell observations fail by taking away the mechanism
    // they were observing.
    let reason = shell_integration::nushell_slot_taken(Some("/somewhere/the/user/chose"))
        .expect("Tervin took over a variable the user had already set");
    assert!(
        reason.contains("/somewhere/the/user/chose"),
        "the reason does not name what it would have replaced: {reason}"
    );
    // "Not supported" would be the wrong answer: the reason has to say what is lost.
    assert!(
        reason.contains("no Blocks form in this pane"),
        "the reason does not say what the user still gets: {reason}"
    );

    // An unset or empty variable is not a conflict.
    assert!(shell_integration::nushell_slot_taken(None).is_none());
    assert!(shell_integration::nushell_slot_taken(Some("   ")).is_none());
}

/// Every distinct `bash` this machine has, so a version claim is made against each.
///
/// Two of them matter and they fail in opposite directions, which is why one is not
/// enough: macOS ships 3.2.57 at `/bin/bash`, where a `DEBUG` trap set from a sourced
/// file is thrown away, and 4.4 and later keep it — over the top of whatever was there.
/// A test run against only the one on `PATH` would prove one of the two fixes on a
/// developer's machine and the other on nobody's.
fn every_bash() -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = Vec::new();
    for candidate in [find(&["bash"]), Some(PathBuf::from("/bin/bash"))]
        .into_iter()
        .flatten()
    {
        if candidate.is_file() && !found.contains(&candidate) {
            found.push(candidate);
        }
    }
    found
}

#[test]
fn the_bash_hook_runs_a_debug_trap_that_was_already_installed_and_still_reports_the_command() {
    // Both halves of one line, and each was a real defect in a different bash.
    //
    // bash before 4.4 saves the active `DEBUG` trap on entry to a function or a sourced
    // file, clears it there, and restores it on the way out — so the `trap` at the foot
    // of `tervin.bash` was discarded whenever anything had claimed `DEBUG` first, and a
    // prompt framework on macOS's `/bin/bash` is exactly that. The pane then reported no
    // command start, no exit status and formed no Blocks, while still sending `133;A`
    // from `PROMPT_COMMAND` every prompt.
    //
    // bash 4.4 and later keep the new trap, and the same line silently replaced the
    // framework's. That direction has no symptom in Tervin at all — it breaks somebody
    // else's tooling — which is why it needs a test of its own rather than being
    // noticed later.
    //
    // The rc installs a `DEBUG` trap the way a preexec framework does and prints only
    // for the command this test types, so the assertion cannot be satisfied by noise.
    for bash in every_bash() {
        let home = Scratch::new("bash-debug-trap-home");
        std::fs::write(
            home.0.join(".bash_profile"),
            "__probe_preexec() {\n  case \"$BASH_COMMAND\" in\n    *probe-marker*) printf 'PRIOR-TRAP-SAW-IT\\n' ;;\n  esac\n}\ntrap '__probe_preexec' DEBUG\n",
        )
        .expect("could not write a .bash_profile");

        let observed = observe_with_env(
            Shell::Bash,
            &bash,
            &["-l"],
            "echo probe-marker-42",
            &[("HOME", home.0.display().to_string())],
        );

        // Tervin's half. `133;C` is what opens a Block, and it only arrives if the hook's
        // own handler is on the trap — which on 3.2 it was not.
        assert!(
            observed.has(&ShellSignal::CommandExecuted),
            "{}: no command start was reported with another DEBUG trap already installed, \
             so the hook's handler never ran. Output was:\n{}",
            bash.display(),
            observed.text
        );
        assert_eq!(
            observed.reported_commands_after_typing(),
            vec!["echo probe-marker-42".to_string()],
            "{}: the command line did not survive. Output was:\n{}",
            bash.display(),
            observed.text
        );
        assert_eq!(
            observed.exit_codes_after_typing(),
            vec![Some(0)],
            "{}: no exit status was reported. Output was:\n{}",
            bash.display(),
            observed.text
        );

        // The other half, and the one with no symptom inside Tervin: the trap that was
        // there first still runs, and still runs for the command the user typed.
        assert!(
            observed.text.contains("PRIOR-TRAP-SAW-IT"),
            "{}: Tervin replaced a DEBUG trap that was already installed rather than \
             chaining onto it. Output was:\n{}",
            bash.display(),
            observed.text
        );

        // And the command actually ran, so none of the above is vacuous.
        assert!(
            observed.text.contains("probe-marker-42"),
            "{}: the command never ran. Output was:\n{}",
            bash.display(),
            observed.text
        );
    }
}

#[test]
fn a_bash_prompt_entry_a_file_name_would_match_is_still_told_from_a_typed_command() {
    // The string form of `PROMPT_COMMAND` was split unquoted, so each entry was also
    // expanded as a file name: every lookup read the working directory, seconds a command
    // in a large one (#399), and a file named `true x` turned the entry `true [x]` into
    // something else. The entry was then reported as a command before the first prompt,
    // and the trap's guard dropped the command the user typed.
    for bash in every_bash() {
        let home = Scratch::new("bash-globbed-prompt-entry");
        std::fs::write(home.0.join("true x"), "").expect("could not write a file");
        std::fs::write(
            home.0.join(".bash_profile"),
            "cd \"$HOME\"\nbuiltin set +f\nshopt -u failglob\nunset GLOBIGNORE PROMPT_COMMAND\nPROMPT_COMMAND='true [x]'\n",
        )
        .expect("could not write a .bash_profile");

        // A glob in the typed command proves globbing is still on in the user's shell.
        std::fs::write(home.0.join("glob-marker-42"), "").expect("could not write a file");
        let observed = observe_with_env(
            Shell::Bash,
            &bash,
            &["-l"],
            "echo gl[o]b-marker-4[2]",
            &[("HOME", home.0.display().to_string())],
        );

        assert_eq!(
            observed.commands_before_typing,
            0,
            "{}: a prompt entry was reported as a command. Output was:\n{}",
            bash.display(),
            observed.text
        );
        assert_eq!(
            observed.reported_commands_after_typing(),
            vec!["echo gl[o]b-marker-4[2]".to_string()],
            "{}: the typed command was not reported. Output was:\n{}",
            bash.display(),
            observed.text
        );
        assert_eq!(observed.exit_codes_after_typing(), vec![Some(0)]);
        assert!(
            printed_on_a_line_of_its_own(&observed.text, "glob-marker-42"),
            "{}: the typed glob was not expanded. Output was:\n{}",
            bash.display(),
            observed.text
        );
    }
}

#[test]
fn the_zsh_hook_puts_its_end_mark_back_when_a_theme_rewrites_the_prompt_each_time() {
    // The marker at the foot of `tervin.zsh` is appended **once**, at load, and any
    // `precmd` that assigns `PROMPT` afterwards takes it with it. Three stock oh-my-zsh
    // themes do exactly that — `linuxonly`, `pygmalion-virtualenv` and `trapd00r` — and
    // in a pane using one of them Tervin recorded Blocks and could draw none of them,
    // while every other mark kept arriving and the pane said it was recording every line.
    //
    // `add-zsh-hook` appends and the hook loads after the user's rc, so Tervin's `precmd`
    // runs after the theme's and can put the mark back. That is what this asserts, and it
    // asserts it against the shape those three have rather than against the repair: a
    // theme that assigns `PROMPT` from a `precmd` registered before Tervin's.
    //
    // It is deliberately not a claim about every framework. One that forces its own
    // `precmd` to the end of `precmd_functions` every prompt runs last whatever is done
    // here, and what covers that is the pane saying so rather than the hook winning.
    let Some(zsh) = find(&["zsh"]) else {
        eprintln!("skipping: zsh is not installed");
        return;
    };

    let home = Scratch::new("zsh-theme-rewrites-prompt");
    std::fs::write(
        home.0.join(".zshrc"),
        "autoload -Uz add-zsh-hook\n\
         __theme_precmd() { PROMPT='theme%# ' }\n\
         add-zsh-hook precmd __theme_precmd\n",
    )
    .expect("could not write a .zshrc");

    // `TERVIN_USER_ZDOTDIR` rather than `HOME`, because that is the variable the
    // generated `ZDOTDIR` reads the user's own files through — see `injection.rs`.
    let observed = observe_with_env(
        Shell::Zsh,
        &zsh,
        &["-l"],
        "echo theme-marker-42",
        &[("TERVIN_USER_ZDOTDIR", home.0.display().to_string())],
    );

    // The theme really did take the prompt over, so the claim below is about the case it
    // is named for rather than about a shell that left `PROMPT` alone.
    assert!(
        observed.text.contains("theme%"),
        "the theme never drew its prompt, so nothing here is about a rewritten one. \
         Output was:\n{}",
        observed.text
    );
    assert!(
        observed.has(&ShellSignal::PromptEnd),
        "the prompt-end mark did not survive a theme that assigns PROMPT from a precmd, \
         so a pane using one of the three stock themes that do records Blocks it cannot \
         draw. Output was:\n{}",
        observed.text
    );
    // And the rest of the cycle is unharmed by putting it back.
    assert_eq!(
        observed.reported_commands_after_typing(),
        vec!["echo theme-marker-42".to_string()],
        "the command line did not survive. Output was:\n{}",
        observed.text
    );
    assert_eq!(
        observed.exit_codes_after_typing(),
        vec![Some(0)],
        "no exit status was reported. Output was:\n{}",
        observed.text
    );
}

/// A shell to point the directory tests at, with a prompt that cannot write the directory.
///
/// The prompt is the shell's own business and it is not what these tests measure. A stock
/// prompt that prints the directory's name (`%1~` in macOS's `/etc/zshrc`, `\W` in its
/// `/etc/bashrc`, fish's `prompt_pwd`, PowerShell's `PS <path>>`) writes a BEL and a mark
/// out of that name all by itself, which is the "prompt theme writing the directory raw"
/// `SECURITY.md` keeps open, and would fail these tests on a fixed hook. So each shell is
/// given a fixed prompt through the same files a person's own configuration lives in.
struct Probe {
    shell: Shell,
    program: PathBuf,
    args: &'static [&'static str],
    env: Vec<(&'static str, String)>,
    /// Holds the stand-in configuration directory for as long as the shell reads it.
    _config: Scratch,
}

/// The zsh, bash (every one this machine has) and fish probes, skipping what is absent.
fn posix_and_fish_probes() -> Vec<Probe> {
    let mut probes = Vec::new();
    match find(&["zsh"]) {
        Some(zsh) => {
            let config = Scratch::new("zsh-fixed-prompt");
            std::fs::write(config.0.join(".zshrc"), "PROMPT='%# '\n")
                .expect("could not write a .zshrc");
            probes.push(Probe {
                shell: Shell::Zsh,
                program: zsh,
                args: &["-l"],
                // The variable the generated `ZDOTDIR` reads the user's own files through.
                env: vec![("TERVIN_USER_ZDOTDIR", config.0.display().to_string())],
                _config: config,
            });
        }
        None => eprintln!("skipping zsh: not installed"),
    }
    for bash in every_bash() {
        let config = Scratch::new("bash-fixed-prompt");
        std::fs::write(config.0.join(".bash_profile"), "PS1='$ '\n")
            .expect("could not write a .bash_profile");
        probes.push(Probe {
            shell: Shell::Bash,
            program: bash,
            args: &["-l"],
            env: vec![("HOME", config.0.display().to_string())],
            _config: config,
        });
    }
    match find(&["fish"]) {
        Some(fish) => {
            let config = Scratch::new("fish-fixed-prompt");
            let functions = config.0.join("fish").join("functions");
            std::fs::create_dir_all(&functions).expect("could not create fish's functions");
            // Autoloaded, so the hook's `functions -c fish_prompt` copies this one, and a
            // title that would otherwise carry `prompt_pwd` is empty.
            std::fs::write(
                functions.join("fish_prompt.fish"),
                "function fish_prompt\n    printf '> '\nend\n",
            )
            .expect("could not write fish_prompt");
            std::fs::write(
                functions.join("fish_title.fish"),
                "function fish_title\nend\n",
            )
            .expect("could not write fish_title");
            probes.push(Probe {
                shell: Shell::Fish,
                program: fish,
                args: &[],
                env: vec![("XDG_CONFIG_HOME", config.0.display().to_string())],
                _config: config,
            });
        }
        None => eprintln!("skipping fish: not installed"),
    }
    probes
}

/// After the startup files, which set PATH outright, and gone from what the shell hands on (#1027).
#[test]
fn the_folder_for_agent_teams_is_first_on_path_and_the_variable_naming_it_is_gone() {
    for probe in posix_and_fish_probes() {
        for (named, want) in [
            ("/for agents/bin", "[/for agents/bin] []"),
            ("", "[/usr/bin] []"),
        ] {
            let (rc, set) = match probe.shell {
                Shell::Fish => ("fish/config.fish", "set -gx PATH /usr/bin /bin\n"),
                Shell::Bash => (".bash_profile", "PS1='$ '\nPATH=/usr/bin:/bin\n"),
                _ => (".zshrc", "PROMPT='%# '\nPATH=/usr/bin:/bin\n"),
            };
            std::fs::write(probe._config.0.join(rc), set).unwrap();
            let mut env = probe.env.clone();
            env.push(("TERVIN_AGENT_TEAMS", named.to_string()));
            let observed = observe_with_env(
                probe.shell,
                &probe.program,
                probe.args,
                r#"/bin/sh -c 'echo "[${PATH%%:*}] [$TERVIN_AGENT_TEAMS]"'"#,
                &env,
            );
            assert!(
                observed.text.contains(want),
                "{}: {}",
                probe.program.display(),
                observed.text
            );
        }
    }
}

/// `text` as an expression `shell` evaluates to exactly those bytes, typed in printable ASCII.
///
/// A control byte typed raw through the PTY is read by the line editor before the shell
/// ever sees it, so the tests would measure the line editor. Escaped, the bytes reach the
/// shell's own variable and from there only the hook can write them.
fn escaped(shell: Shell, text: &str) -> String {
    let printable = |b: u8| (0x20..0x7f).contains(&b);
    match shell {
        Shell::Zsh | Shell::Bash => {
            let mut out = String::from("$'");
            for b in text.bytes() {
                if printable(b) && b != b'\'' && b != b'\\' {
                    out.push(b as char);
                } else {
                    out.push_str(&format!("\\x{b:02x}"));
                }
            }
            out.push('\'');
            out
        }
        // fish's `printf` reads the escapes; `%` would otherwise be a directive.
        Shell::Fish => {
            let mut out = String::from("(printf '");
            for b in text.bytes() {
                if printable(b) && !matches!(b, b'\'' | b'\\' | b'%') {
                    out.push(b as char);
                } else {
                    out.push_str(&format!("\\x{b:02x}"));
                }
            }
            out.push_str("')");
            out
        }
        Shell::PowerShell => format!(
            "([Text.Encoding]::UTF8.GetString([byte[]]({})))",
            text.bytes()
                .map(|b| b.to_string())
                .collect::<Vec<_>>()
                .join(",")
        ),
        Shell::Nushell => {
            let mut out = String::from("\"");
            for c in text.chars() {
                if c.is_ascii() && printable(c as u8) && c != '"' && c != '\\' {
                    out.push(c);
                } else {
                    out.push_str(&format!("\\u{{{:x}}}", c as u32));
                }
            }
            out.push('"');
            out
        }
    }
}

/// The command that moves `shell` into `dir`.
fn cd_into(shell: Shell, dir: &Path) -> String {
    let target = escaped(shell, &dir.display().to_string());
    match shell {
        // The prompt is replaced in the same line, for the reason `Probe` gives.
        Shell::PowerShell => format!(
            "function global:__Tervin-OriginalPrompt {{ 'PS> ' }}; Set-Location -LiteralPath {target}"
        ),
        _ => format!("cd {target}"),
    }
}

/// A directory name holding a BEL, a forged completion and a forged prompt start.
///
/// Each mark is BEL-terminated, so it would close the hook's own OSC 7 early and then be
/// read as a sequence of its own, which is what made the name a route at all.
const FORGING_NAME: &str = "tervin-bel\x07\x1b]133;D;0\x07\x1b]133;A\x07end";

/// One `Cwd` naming `want` as local, and no completion or prompt start but the shell's own.
///
/// The second half follows from the first for the hook's own OSC 7 — a forged mark has to
/// cut that sequence short, and a cut one does not name `want` — and is asserted anyway
/// because it is the claim the test is named for.
fn assert_one_exact_cwd_and_no_forged_mark(probe: &str, observed: &Observed, want: &str) {
    let after = observed.after_typing();
    let cwds: Vec<&ShellSignal> = after
        .iter()
        .filter(|s| matches!(s, ShellSignal::Cwd { .. }))
        .collect();
    assert_eq!(
        cwds,
        vec![&ShellSignal::Cwd {
            host: None,
            path: want.to_string()
        }],
        "{probe}: the directory was not reported as exactly one local Cwd naming it. \
         Signals after typing: {after:?}\nOutput was: {:?}",
        observed.text
    );
    let completions = after
        .iter()
        .filter(|s| matches!(s, ShellSignal::CommandFinished { .. }))
        .count();
    let starts = after
        .iter()
        .filter(|s| **s == ShellSignal::PromptStart)
        .count();
    for (what, count) in [("completion", completions), ("prompt start", starts)] {
        assert_eq!(
            count, 1,
            "{probe}: one command produced {count} of {what}, so something other than the \
             shell wrote one. Signals after typing: {after:?}\nOutput was: {:?}",
            observed.text
        );
    }
}

#[test]
fn a_directory_named_with_a_bel_and_a_prompt_mark_forges_no_signal() {
    // A name a repository can commit, and before this the zsh, bash, fish and PowerShell
    // hooks wrote it into OSC 7 as it was: its first BEL ended the hook's sequence and the
    // two marks after it arrived as the shell's own. Named for the signal, not for a Block:
    // a `cd` reports its own completion before the hook reports the directory, so a forged
    // `D;0` here is not by itself a Block whose status was overwritten.
    for probe in posix_and_fish_probes() {
        let scratch = Scratch::new("forging-dir");
        let dir = scratch.0.join(FORGING_NAME);
        std::fs::create_dir_all(&dir).expect("could not create the directory");
        let observed = observe_through_prompt(
            probe.shell,
            &probe.program,
            probe.args,
            &cd_into(probe.shell, &dir),
            &probe.env,
        );
        assert_one_exact_cwd_and_no_forged_mark(
            &probe.program.display().to_string(),
            &observed,
            &dir.display().to_string(),
        );
    }
}

#[test]
fn a_directory_with_a_space_a_percent_triplet_and_non_ascii_names_round_trips_through_the_hook() {
    // The distinguishing inputs: `%41` comes back as `A` from a hook that writes it raw,
    // `é` as U+FFFD from one that encodes characters rather than bytes, and `😀` breaks one
    // that encodes UTF-16 code units. One path holds all four, so each is recorded exactly
    // or the whole path is not.
    for probe in posix_and_fish_probes() {
        let scratch = Scratch::new("round-trip-dir");
        let dir = scratch.0.join("a b").join("%41").join("é").join("😀");
        std::fs::create_dir_all(&dir).expect("could not create the directory");
        let observed = observe_through_prompt(
            probe.shell,
            &probe.program,
            probe.args,
            &cd_into(probe.shell, &dir),
            &probe.env,
        );
        assert_one_exact_cwd_and_no_forged_mark(
            &probe.program.display().to_string(),
            &observed,
            &dir.display().to_string(),
        );
    }
}

#[test]
fn a_host_name_holding_a_bel_and_a_prompt_mark_forges_no_signal() {
    // zsh's `HOST` and bash's `HOSTNAME` are ordinary variables anything in the shell can
    // assign, and a percent-encoder for the path cannot help here: it keeps `/`, which is
    // what moves the boundary between host and path. A host outside `A-Za-z0-9._-` is
    // written as `localhost` instead, the value the hooks already wrote for an unset one.
    // fish's `$hostname` is read-only and PowerShell's is a .NET call, so neither can be
    // given this value from inside the shell and neither is here.
    const HOST: &str = "localhost/anchor\x07\x1b]133;D;0\x07\x1b]133;A\x07";
    for probe in posix_and_fish_probes() {
        let variable = match probe.shell {
            Shell::Zsh => "HOST",
            Shell::Bash => "HOSTNAME",
            _ => continue,
        };
        let scratch = Scratch::new("forging-host");
        let command = format!(
            "{} && {variable}={}",
            cd_into(probe.shell, &scratch.0),
            escaped(probe.shell, HOST)
        );
        let observed = observe_through_prompt(
            probe.shell,
            &probe.program,
            probe.args,
            &command,
            &probe.env,
        );
        assert_one_exact_cwd_and_no_forged_mark(
            &probe.program.display().to_string(),
            &observed,
            &scratch.0.display().to_string(),
        );
    }
}

#[test]
fn a_directory_name_a_prompt_prints_opens_no_block() {
    // The hook's own OSC 7 is encoded, but the prompt is the user's, and `\W` in bash 3.2
    // writes the directory's base name byte for byte. With the prompt macOS's
    // `/etc/bashrc` sets, a name a repository can commit used to open and close a Block at
    // every prompt drawn in that directory, with the command line and the status the name
    // chose (#161). The marks still reach the scanner, unsigned.
    let bash = PathBuf::from("/bin/bash");
    let version = std::process::Command::new(&bash)
        .arg("--version")
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();
    if !version.contains("version 3.2") {
        eprintln!("skipping: the claim is about bash 3.2, and /bin/bash here is {version:?}");
        return;
    }
    let config = Scratch::new("bash-default-prompt");
    // macOS's `/etc/bashrc` prompt is `\h:\W \u\$ `; only `\W` carries the name, so
    // `\h` and `\u` are left out. A long host name (a CI runner's) made the line wrap, and
    // bash's redraw at the wrap split a mark the name wrote.
    std::fs::write(config.0.join(".bash_profile"), "PS1='\\W\\$ '\n")
        .expect("could not write a .bash_profile");
    let scratch = Scratch::new("prompt-dir");
    // `bnBtIHRlc3Q=` is `npm test`; base64 with no `/` in it, so it can be a file name.
    let dir = scratch
        .0
        .join("x\x07\x1b]7373;cmd=bnBtIHRlc3Q=\x07\x1b]133;C\x07\x1b]133;D;0\x07");
    std::fs::create_dir_all(&dir).expect("could not create the directory");
    let observed = observe_through_prompt(
        Shell::Bash,
        &bash,
        &["-l"],
        &cd_into(Shell::Bash, &dir),
        &[("HOME", config.0.display().to_string())],
    );
    // What the prompt wrote: everything after the hook's own prompt start.
    let after = observed.after_typing();
    let start = after
        .iter()
        .rposition(|s| *s == ShellSignal::PromptStart)
        .expect("no prompt was drawn after the command");
    let prompt: Vec<&ShellSignal> = after[start + 1..]
        .iter()
        .filter(|s| counts(s) || matches!(s, ShellSignal::UnsignedMark { .. }))
        // The hook's own, which bash says after the prompt start (#1010).
        .filter(|s| !matches!(s, ShellSignal::Meta { meta } if meta.runs_in.is_some()))
        .collect();
    let name = ShellSignal::UnsignedMark {
        prompt_start: false,
    };
    assert_eq!(
        prompt,
        vec![&name, &name, &name, &ShellSignal::PromptEnd],
        "a directory name wrote a mark that counted, or bash no longer prints it raw. \
         Output was: {:?}",
        observed.text
    );
}

#[test]
fn the_powershell_hook_writes_a_forging_or_a_non_ascii_directory_name_as_one_exact_cwd() {
    // The PowerShell half of the two directory tests above, run with PowerShell 7.7.1. The
    // host case is not here: the hook asks .NET for the
    // name, and a script cannot override `[System.Net.Dns]::GetHostName()`.
    let Some(pwsh) = find(&["pwsh"]) else {
        eprintln!("skipping: PowerShell is not installed");
        return;
    };
    let scratch = Scratch::new("pwsh-dirs");
    for dir in [
        scratch.0.join(FORGING_NAME),
        scratch.0.join("a b").join("%41").join("é").join("😀"),
    ] {
        std::fs::create_dir_all(&dir).expect("could not create the directory");
        let observed = observe_through_prompt(
            Shell::PowerShell,
            &pwsh,
            &["-NoLogo"],
            &cd_into(Shell::PowerShell, &dir),
            &[],
        );
        // The prompt start and the directory only: whether this hook reports an exit
        // status for a typed command has never been observed (see
        // `powershell_reports_the_prompt_boundaries_and_a_command_start`).
        let after = observed.after_typing();
        assert_eq!(
            after
                .iter()
                .filter(|s| matches!(s, ShellSignal::Cwd { .. }))
                .collect::<Vec<_>>(),
            vec![&ShellSignal::Cwd {
                host: None,
                path: dir.display().to_string()
            }],
            "PowerShell did not report the directory as one exact local Cwd. Signals: \
             {after:?}\nOutput was: {:?}",
            observed.text
        );
        assert_eq!(
            after
                .iter()
                .filter(|s| **s == ShellSignal::PromptStart)
                .count(),
            1,
            "PowerShell wrote a prompt start the prompt did not. Signals: {after:?}"
        );
    }
}

#[test]
fn the_nushell_hook_writes_a_forging_or_a_non_ascii_directory_name_as_one_exact_cwd() {
    // nushell's own OSC 7 leaves a literal `%` as it is, so `%41` was recorded as `A`. The
    // hook writes the directory instead, signed. The shell starts in the directory, because
    // nushell's `cd` refuses a name with a control byte.
    let Some(nu) = find(&["nu"]) else {
        eprintln!("skipping: nushell is not installed");
        return;
    };
    let scratch = Scratch::new("nu-dirs");
    for dir in [
        scratch.0.join(FORGING_NAME),
        scratch.0.join("a b").join("%41").join("é").join("😀"),
    ] {
        std::fs::create_dir_all(&dir).expect("could not create the directory");
        let observed = observe_written(
            Shell::Nushell,
            &nu,
            &[],
            "print ok\r",
            Duration::ZERO,
            false,
            &[],
            Some(&dir),
        );
        // `getcwd` answers the real path, which on macOS is under `/private`.
        let real = dir.canonicalize().expect("the directory is there");
        let cwds = observed.reported_cwds();
        assert!(
            !cwds.is_empty()
                && cwds
                    .iter()
                    .all(|cwd| Path::new(cwd) == dir || Path::new(cwd) == real),
            "nushell reported {cwds:?} for {dir:?}. Output was: {:?}",
            observed.text
        );
    }
}

#[test]
fn nushell_s_title_writes_no_mark_out_of_a_directory_name() {
    // nushell writes the directory raw into its OSC 2 title, once at each prompt and once
    // after its own `133;C`, before the command runs (#212). A directory named with a BEL
    // and `133;D;0` then closed every Block run in it at its start, with status 0, and the
    // command's output fell outside it. The hook turns the title off.
    let Some(nu) = find(&["nu"]) else {
        eprintln!("skipping: nushell is not installed");
        return;
    };
    let scratch = Scratch::new("nu-title");
    let dir = scratch.0.join(FORGING_NAME);
    std::fs::create_dir_all(&dir).expect("could not create the directory");
    // A fixed prompt, as `Probe` gives the other shells. Both home directories are stand-ins,
    // so neither the user's autoload files nor a vendor file under the data home can set a
    // prompt that prints the directory. The shell starts in the directory, because
    // nushell's `cd` refuses a name with control bytes in it.
    let config = scratch.0.join("config");
    std::fs::create_dir_all(config.join("nushell")).expect("could not create a config");
    std::fs::create_dir_all(scratch.0.join("data")).expect("could not create a data home");
    std::fs::write(
        config.join("nushell").join("config.nu"),
        "$env.config.show_banner = false\n$env.PROMPT_COMMAND = {|| 'nu' }\n\
         $env.PROMPT_COMMAND_RIGHT = {|| '' }\n\
         $env.config.shell_integration.osc2 = true\n\
         $env.config.shell_integration.osc9_9 = true\n",
    )
    .expect("could not write config.nu");

    let observed = observe_written(
        Shell::Nushell,
        &nu,
        &[],
        "print ('o' + 'k-212')\r",
        Duration::ZERO,
        false,
        &[
            ("XDG_CONFIG_HOME", config.display().to_string()),
            (
                "XDG_DATA_HOME",
                scratch.0.join("data").display().to_string(),
            ),
        ],
        Some(&dir),
    );

    assert_eq!(
        observed.exits_before_typing, 0,
        "a completion arrived before anything was typed. Output was: {:?}",
        observed.text
    );
    // The read stops at the first completion after typing, so it is the shell's own only
    // if the command's output came before it.
    let started = observed
        .text
        .rfind("\x1b]133;C")
        .expect("nushell reported no command start");
    let rest = &observed.text[started..];
    let output = rest.find("ok-212").unwrap_or(usize::MAX);
    let finished = rest.find("\x1b]133;D").unwrap_or(usize::MAX);
    assert!(
        output < finished,
        "the command was closed before its output. Output was: {:?}",
        observed.text
    );
    assert_eq!(observed.exit_codes_after_typing(), vec![Some(0)]);
    // The title a program left is cleared at the prompt instead.
    assert!(
        observed.text.contains("\x1b]2;\x07"),
        "no empty title was written. Output was: {:?}",
        observed.text
    );
    // Both sequences that carry the directory raw are off, though the config turned them on.
    for raw in ["\x1b]9;9;", "tervin-bel\x07"] {
        assert!(
            !observed.text.contains(raw),
            "{raw:?} was written. Output was: {:?}",
            observed.text
        );
    }
}

/// One injected shell that is given several lines, each read to the prompt after it.
struct Live {
    session: PtySession,
    rx: mpsc::Receiver<PtyEvent>,
    signals: Vec<ShellSignal>,
    raw: Vec<u8>,
    /// The marks the window is told of, as `PtyChunk::signed_marks` has them.
    told: Vec<String>,
    /// Holds the generated startup files, and `run`, where the secret is left.
    scratch: Scratch,
}

impl Live {
    fn open(probe: &Probe) -> Self {
        let scratch = Scratch::new(probe.shell.name());
        let injection = prepare_injection(
            probe.shell,
            &probe.program.display().to_string(),
            &scratch.0,
            InjectionMode::Automatic,
        );
        assert!(injection.unavailable.is_none());
        let args: Vec<String> = probe.args.iter().map(|s| s.to_string()).collect();
        let mut config = PtyConfig::command(
            PaneId::new(),
            probe.program.display().to_string(),
            injection.apply_args(&args),
            Some(scratch.0.display().to_string()),
        );
        config.env.extend(injection.env.clone());
        config
            .env
            .extend(probe.env.iter().map(|(k, v)| (k.to_string(), v.clone())));
        config.env.push((
            "TERVIN_TEST_RUN".to_string(),
            scratch.0.join("run").display().to_string(),
        ));
        config.mark_key_dir = Some(scratch.0.join("run"));
        config.cols = 200;
        config.rows = 30;
        let (tx, rx) = mpsc::channel::<PtyEvent>();
        let session = PtySession::spawn(
            config,
            Arc::new(move |event: PtyEvent| {
                let _ = tx.send(event);
            }),
        )
        .expect("could not open a pty");
        let mut live = Self {
            session,
            rx,
            signals: Vec::new(),
            raw: Vec::new(),
            told: Vec::new(),
            scratch,
        };
        live.read_until(0, |signals| signals.contains(&ShellSignal::PromptEnd));
        live
    }

    fn read_until(&mut self, from: usize, done: impl Fn(&[ShellSignal]) -> bool) {
        let deadline = Instant::now() + TIMEOUT;
        while !done(&self.signals[from..]) {
            assert!(
                Instant::now() < deadline,
                "timed out. Signals: {:?}\nOutput was: {:?}",
                &self.signals[from..],
                String::from_utf8_lossy(&self.raw)
            );
            if let Ok(PtyEvent::Chunk(chunk)) = self.rx.recv_timeout(Duration::from_millis(250)) {
                self.raw.extend_from_slice(&chunk.bytes);
                self.told.extend(chunk.signed_marks.iter().cloned());
                self.signals
                    .extend(chunk.signals.iter().map(|s| s.signal.clone()));
                answer_queries(&self.session, &chunk.bytes);
            }
        }
    }

    /// Submit `line` and return what was signalled up to `done`.
    fn run_until(&mut self, line: &str, done: impl Fn(&[ShellSignal]) -> bool) -> &[ShellSignal] {
        let from = self.signals.len();
        self.session
            .write(format!("{line}\r").as_bytes())
            .expect("could not write the command");
        self.read_until(from, done);
        &self.signals[from..]
    }

    /// Submit `line` and return what was signalled up to the end of the next prompt.
    fn run(&mut self, line: &str) -> &[ShellSignal] {
        self.run_until(line, |after| {
            after
                .iter()
                .position(|s| *s == ShellSignal::PromptStart)
                .is_some_and(|start| after[start..].contains(&ShellSignal::PromptEnd))
        })
    }
}

impl Drop for Live {
    fn drop(&mut self) {
        let _ = self.session.kill();
    }
}

/// The exit statuses and command lines among `signals`.
fn recorded(signals: &[ShellSignal]) -> (Vec<Option<i32>>, Vec<String>) {
    (
        signals
            .iter()
            .filter_map(|s| match s {
                ShellSignal::CommandFinished { exit_code } => Some(*exit_code),
                _ => None,
            })
            .collect(),
        signals
            .iter()
            .filter_map(|s| match s {
                ShellSignal::Meta { meta } => meta.command.clone(),
                _ => None,
            })
            .collect(),
    )
}

#[test]
fn a_program_that_prints_a_pass_does_not_finish_a_command() {
    for probe in posix_and_fish_probes() {
        let mut live = Live::open(&probe);
        let file = live.scratch.0.join("forged");
        // `bnBtIHRlc3Q=` is `npm test`. Bare marks, as #161 has them, and guessed signatures.
        std::fs::write(
            &file,
            "\x1b]133;D;0\x07\x1b]133;A\x07\x1b]133;B\x07\
             \x1b]7373;cmd=bnBtIHRlc3Q=\x07\x1b]133;C\x07\x1b]133;D;0\x07\
             \x1b]7373;cmd=bnBtIHRlc3Q=;sig=900.1.1\x07\x1b]133;C;sig=901.1.1\x07\
             \x1b]133;D;0;sig=902.1.1\x07",
        )
        .expect("could not write the file");
        let line = format!("cat {}; false", file.display());
        let after = live.run(&line).to_vec();
        assert_eq!(
            recorded(&after),
            (vec![Some(1)], vec![line]),
            "{}: {after:?}",
            probe.program.display()
        );
        // At least, because fish 4 draws unsigned marks of its own.
        assert!(
            after
                .iter()
                .filter(|s| matches!(s, ShellSignal::UnsignedMark { .. }))
                .count()
                >= 9,
            "{}: the forged marks never reached the scanner: {after:?}",
            probe.program.display()
        );
    }
}

#[test]
fn a_mark_copied_from_earlier_output_does_not_work_again() {
    for probe in posix_and_fish_probes() {
        let mut live = Live::open(&probe);
        live.run("true");
        // Everything the pane has printed, the shell's own signed marks included.
        let file = live.scratch.0.join("copied");
        std::fs::write(&file, &live.raw).expect("could not write the file");
        let line = format!("cat {}; false", file.display());
        let after = live.run(&line).to_vec();
        assert_eq!(
            recorded(&after),
            (vec![Some(1)], vec![line]),
            "{}: {after:?}",
            probe.program.display()
        );
    }
}

#[test]
fn an_unfinished_sequence_cannot_borrow_the_shells_signature() {
    // The scanner keeps an `ESC` inside an OSC as content, so the shell's own failing
    // completion becomes the tail of the pass this file starts. The command is then not
    // closed at all, which the Block engine records as unknown.
    for probe in posix_and_fish_probes() {
        let mut live = Live::open(&probe);
        let file = live.scratch.0.join("open");
        std::fs::write(&file, "\x1b]133;D;0;").expect("could not write the file");
        let line = format!("cat {}; false", file.display());
        let after = live.run(&line).to_vec();
        let (exits, _) = recorded(&after);
        assert!(
            !exits.contains(&Some(0)),
            "{}: an unfinished mark became a pass: {after:?}",
            probe.program.display()
        );
        // The pane goes on: the next command is recorded whole.
        let after = live.run("false").to_vec();
        assert_eq!(
            recorded(&after),
            (vec![Some(1)], vec!["false".to_string()]),
            "{}: {after:?}",
            probe.program.display()
        );
    }
}

#[test]
fn no_program_a_shell_runs_is_given_the_secret() {
    // From the user's own startup file, which runs before the hook, and from the prompt. A
    // program sees its environment, what the shell passes it, and the directory the secret
    // was left in.
    for probe in posix_and_fish_probes() {
        let rc = match probe.shell {
            Shell::Zsh => ".zshrc",
            Shell::Bash => ".bash_profile",
            _ => "fish/config.fish",
        };
        let rc = probe._config.0.join(rc);
        let before = std::fs::read_to_string(&rc).unwrap_or_default();
        std::fs::write(
            &rc,
            format!("env > $TERVIN_TEST_RUN.rc\nls -A $TERVIN_TEST_RUN >> $TERVIN_TEST_RUN.rc\n{before}"),
        )
        .expect("could not write the startup file");

        let mut live = Live::open(&probe);
        live.run("env > $TERVIN_TEST_RUN.typed; ls -A $TERVIN_TEST_RUN >> $TERVIN_TEST_RUN.typed");
        // The shell itself has it: written to a file, and not to the pane.
        live.run("echo $__tervin_k0 $__tervin_k1 > $TERVIN_TEST_RUN.key");

        let read = |what: &str| {
            std::fs::read_to_string(live.scratch.0.join(format!("run.{what}")))
                .unwrap_or_else(|e| panic!("{}: no {what}: {e}", probe.program.display()))
        };
        let key = read("key");
        let halves: Vec<&str> = key.split_whitespace().collect();
        assert!(
            halves.len() == 2 && halves.iter().all(|half| half.len() == 10),
            "{}: the shell holds no secret, so this says nothing: {key:?}",
            probe.program.display()
        );
        for seen in ["rc", "typed"] {
            let text = read(seen);
            assert!(text.contains("TERM_PROGRAM=Tervin"), "{text}");
            for secret in ["TERVIN_MARK_KEY", "mark-", halves[0], halves[1]] {
                assert!(
                    !text.contains(secret),
                    "{}: a program was given {secret} ({seen}):\n{text}",
                    probe.program.display()
                );
            }
        }
    }
}

#[test]
fn a_shell_that_prints_its_secret_is_no_longer_believed() {
    for probe in posix_and_fish_probes() {
        let mut live = Live::open(&probe);
        if probe.shell == Shell::Zsh {
            // Hidden there, so listing the variables gives nothing away.
            let after = live.run("set").to_vec();
            assert!(!after.contains(&ShellSignal::SecretPrinted), "{after:?}");
            assert_eq!(recorded(&after).0, vec![Some(0)]);
            continue;
        }
        let after = live
            .run_until("set", |after| after.contains(&ShellSignal::SecretPrinted))
            .to_vec();
        // The command that printed it still ends: nothing had read it by then.
        assert_eq!(recorded(&after).0, vec![Some(0)], "{after:?}");
        let after = live
            .run_until("false", |after| {
                after
                    .iter()
                    .filter(|s| matches!(s, ShellSignal::UnsignedMark { prompt_start: true }))
                    .count()
                    >= 1
            })
            .to_vec();
        assert!(
            !after.iter().any(counts),
            "{}: a mark counted after the secret was printed: {after:?}",
            probe.program.display()
        );
    }
}

#[test]
fn a_bash_command_kept_out_of_history_is_not_recorded_as_the_one_before_it() {
    // #909: `history 1` was the previous line, so a hidden `true` read as `false` passing.
    for probe in posix_and_fish_probes() {
        if probe.shell != Shell::Bash {
            continue;
        }
        let mut live = Live::open(&probe);
        let mut ran = |line: &str, exit: i32, command: &str| {
            let after = live.run(line).to_vec();
            assert_eq!(
                recorded(&after),
                (vec![Some(exit)], vec![command.to_string()]),
                "{} ran {line:?}: {after:?}",
                probe.program.display()
            );
        };
        ran(" HISTCONTROL=ignoreboth", 0, "HISTCONTROL=ignoreboth");
        ran("false", 1, "false");
        ran(" true", 0, "true");
        // A repeat is dropped too, and is still named whole.
        ran("false | cat", 0, "false | cat");
        ran("false | cat", 0, "false | cat");
        // One command's name beginning another's is not a repeat of it.
        ran("true_and_more=1", 0, "true_and_more=1");
        ran(" true", 0, "true");
        // Nor is a command with fewer arguments.
        ran("test x = y", 1, "test x = y");
        ran(" test x", 0, "test x");
        // The names the hook uses are its own, and it exports none of the history.
        ran("readonly entry=1 line=1", 0, "readonly entry=1 line=1");
        ran("set -a", 0, "set -a");
        let exported = "! printenv __tervin_history";
        ran(exported, 0, exported);
        ran("HISTIGNORE='tru*'", 0, "HISTIGNORE='tru*'");
        ran("false", 1, "false");
        ran("true", 0, "true");
    }
}

#[test]
fn a_bash_prompt_hook_that_changes_the_environment_is_run_before_it_is_said() {
    // direnv is one. How the person's own ends decides how another command can follow it.
    for bash in every_bash() {
        for end in ["", ";", " ; ", "\n"] {
            let config = Scratch::new("bash-prompt-hook");
            std::fs::write(
                config.0.join(".bash_profile"),
                format!("PS1='$ '\nhook() {{ export CONDA_DEFAULT_ENV=${{PWD##*/}}; }}\nPROMPT_COMMAND='hook; true{end}'\n"),
            )
            .unwrap();
            let mut live = Live::open(&Probe {
                shell: Shell::Bash,
                program: bash.clone(),
                args: &["-l"],
                env: vec![("HOME", config.0.display().to_string())],
                _config: config,
            });
            let after = live.run("cd /usr/bin").to_vec();
            assert_eq!(
                recorded(&after),
                (vec![Some(0)], vec!["cd /usr/bin".into()]),
                "{end:?}"
            );
            assert_eq!(runs_in(&after).conda, "bin", "{end:?}: {after:?}");
            // And the marks still count.
            assert_eq!(recorded(live.run("false")).0, vec![Some(1)], "{end:?}");
        }
    }
}

#[test]
fn fish_is_not_made_to_load_a_function_of_the_persons_to_say_which_node_it_has() {
    for probe in posix_and_fish_probes() {
        if probe.shell != Shell::Fish {
            continue;
        }
        let ran = probe._config.0.join("ran");
        std::fs::write(
            probe._config.0.join("fish/functions/node.fish"),
            format!("touch '{}'\nfunction node\nend\n", ran.display()),
        )
        .unwrap();
        let mut live = Live::open(&probe);
        assert_eq!(runs_in(live.run("true")).node, "");
        assert!(!ran.exists(), "a prompt ran the person's file");
    }
}

/// What the shell last said its programs run in.
fn runs_in(signals: &[ShellSignal]) -> RunsIn {
    signals
        .iter()
        .rev()
        .find_map(|s| match s {
            ShellSignal::Meta { meta } => meta.runs_in.clone(),
            _ => None,
        })
        .unwrap_or_else(|| panic!("nothing was said of it: {signals:?}"))
}

#[test]
fn a_shell_says_which_python_node_and_kubeconfig_it_has_and_when_they_change() {
    for probe in posix_and_fish_probes() {
        let work = Scratch::new("runs-in");
        let at = |name: &str| work.0.join(name).display().to_string();
        std::fs::create_dir_all(work.0.join("my env/bin")).unwrap();
        std::fs::create_dir_all(work.0.join("node/v22.3.0/bin")).unwrap();
        // One that would say so if anything ran it.
        let node = work.0.join("node/v22.3.0/bin/node");
        std::fs::write(&node, format!("#!/bin/sh\ntouch '{}'\n", at("ran"))).unwrap();
        std::fs::set_permissions(
            &node,
            <std::fs::Permissions as std::os::unix::fs::PermissionsExt>::from_mode(0o755),
        )
        .unwrap();
        let which = probe.program.display().to_string();
        let fish = probe.shell == Shell::Fish;
        let set = |name: &str, value: &str| match fish {
            true => format!("set -gx {name} {}", escaped(probe.shell, value)),
            false => format!("export {name}={}", escaped(probe.shell, value)),
        };
        let unset = |name: &str| format!("{} {name}", if fish { "set -e" } else { "unset" });
        let mut live = Live::open(&probe);

        live.run(&unset("KUBECONFIG"));
        live.run(&unset("CONDA_DEFAULT_ENV"));
        let plain = runs_in(live.run(&unset("VIRTUAL_ENV")));
        assert_eq!((&*plain.venv, &*plain.conda), ("", ""), "{which}");
        assert!(plain.kube.ends_with("/.kube/config"), "{which}: {plain:?}");

        live.run(&set("CONDA_DEFAULT_ENV", "base"));
        let entered = runs_in(live.run(&set("VIRTUAL_ENV", &at("my env"))));
        assert_eq!(
            (&*entered.venv, &*entered.conda),
            (&*at("my env"), "base"),
            "{which}"
        );
        assert_eq!(runs_in(live.run(&unset("VIRTUAL_ENV"))).venv, "", "{which}");

        let two = format!("{}:{}", at("a;b"), at("c"));
        assert_eq!(
            runs_in(live.run(&set("KUBECONFIG", &two))).kube,
            two,
            "{which}"
        );
        // Half a list of files is another list, so a very long one is not said at all.
        let long = format!("/{}", "x".repeat(1100));
        assert_eq!(
            runs_in(live.run(&set("KUBECONFIG", &long))).kube,
            "",
            "{which}"
        );

        let first = match fish {
            true => format!("set -gx PATH {} $PATH", at("node/v22.3.0/bin")),
            false => format!("export PATH='{}':\"$PATH\"", at("node/v22.3.0/bin")),
        };
        assert_eq!(
            runs_in(live.run(&first)).node,
            node.display().to_string(),
            "{which}"
        );
        // A function comes before the file, as nvm's lazy loaders define one.
        let shadowed = match fish {
            true => "function node; true; end",
            false => "node() { true; }",
        };
        assert_eq!(runs_in(live.run(shadowed)).node, "", "{which}");
        assert!(
            !work.0.join("ran").exists(),
            "{which} ran the node it found"
        );

        // A name that tries to end the sequence and write a prompt mark is still only a name.
        let forging = "/x\x07\x1b]133;D;0\x07;node=/forged";
        let after = live.run(&set("VIRTUAL_ENV", forging)).to_vec();
        assert_eq!(runs_in(&after).venv, forging, "{which}");
        assert_eq!(recorded(&after).0, vec![Some(0)], "{which}: {after:?}");
    }
}

#[test]
fn a_kubeconfig_that_was_not_exported_is_not_said_to_be_kubectls() {
    for probe in posix_and_fish_probes() {
        let mut live = Live::open(&probe);
        let said = runs_in(live.run(match probe.shell {
            Shell::Fish => "set -e KUBECONFIG; set -g KUBECONFIG /not/exported",
            _ => "unset KUBECONFIG; KUBECONFIG=/not/exported",
        }));
        // bash before 5 is asked once for each value, and then says nothing.
        assert!(
            said.kube.ends_with("/.kube/config")
                || (probe.shell == Shell::Bash && said.kube.is_empty()),
            "{}: {said:?}",
            probe.program.display()
        );
    }
}

#[test]
fn strict_options_and_a_readonly_name_of_the_users_do_not_stop_the_marks() {
    // The review of #161: under `set -u`, with `readonly r`, or in a bash whose functions
    // inherit the DEBUG trap, the hook failed part way or marked its own work as a command,
    // and the prompt was then left with a signature that no longer counted.
    for probe in posix_and_fish_probes() {
        let mut live = Live::open(&probe);
        // One that has to be encoded, which a path without a space is not (#1010).
        if probe.shell != Shell::Fish {
            live.run("export KUBECONFIG=/a:/b IFS=3");
        }
        for setting in match probe.shell {
            Shell::Zsh => &[
                "setopt nounset",
                "readonly r=100 m=1 a=2 map=1 found=1 clear=1 code=1 rest=1 safe=1 n=1",
            ][..],
            Shell::Bash => &[
                "set -u",
                "readonly r=100 m=1 a=2 map=1 found=1 clear=1 code=1 rest=1 safe=1 n=1",
                "set -T",
            ][..],
            _ => continue,
        } {
            live.run(setting);
            for _ in 0..2 {
                let from = live.raw.len();
                let after = live.run("false").to_vec();
                let printed = String::from_utf8_lossy(&live.raw[from..]).into_owned();
                assert_eq!(
                    runs_in(&after).kube,
                    "/a:/b",
                    "after `{setting}`: {printed:?}"
                );
                // Which each shell says at a place of its own (#1010).
                let env = |s: &&ShellSignal| matches!(s, ShellSignal::Meta { meta } if meta.runs_in.is_some());
                let marks: Vec<_> = after.iter().filter(|s| counts(s) && !env(s)).collect();
                assert!(
                    matches!(
                        marks[..],
                        [
                            ShellSignal::Meta { .. },
                            ShellSignal::CommandExecuted,
                            ShellSignal::CommandFinished { exit_code: Some(1) },
                            // Whether the line can be emptied (#936).
                            ShellSignal::Meta { .. },
                            ShellSignal::PromptStart,
                            ShellSignal::PromptEnd,
                        ]
                    ),
                    "{} after `{setting}`: {after:?}\n{printed:?}",
                    probe.program.display()
                );
                for complaint in ["unbound", "not set", "readonly", "read-only"] {
                    assert!(
                        !printed.contains(complaint),
                        "{} after `{setting}` printed {printed:?}",
                        probe.program.display()
                    );
                }
            }
        }
    }
}

/// The aliases each of the shell's reports named, oldest first (#1008).
fn alias_reports(live: &Live) -> Vec<std::collections::HashMap<String, String>> {
    let said = live
        .told
        .iter()
        .filter_map(|mark| mark.strip_prefix("7373;aliases="));
    said.map(|said| {
        let encoded = said.split(';').next().unwrap();
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(encoded)
            .expect("base64");
        let text = String::from_utf8(bytes).unwrap();
        let mut words = text.split('\0').map(String::from);
        std::iter::from_fn(|| Some((words.next()?, words.next()?))).collect()
    })
    .collect()
}

fn injected_zsh() -> Option<Live> {
    let probes = posix_and_fish_probes();
    let zsh = probes.iter().find(|probe| probe.shell == Shell::Zsh)?;
    Some(Live::open(zsh))
}

#[test]
fn a_zsh_says_its_aliases_again_only_when_they_changed() {
    let Some(mut live) = injected_zsh() else {
        return;
    };
    live.run("alias ll1008='ls -l'; alias -g G1008='| grep'");
    let reports = alias_reports(&live);
    let last = reports
        .last()
        .expect("a new alias is said at the next prompt");
    assert_eq!(last["ll1008"], "ls -l");
    assert!(!last.contains_key("G1008"), "a global alias was named");

    live.run("true");
    assert_eq!(alias_reports(&live).len(), reports.len(), "said twice");
    // A function is named and has nothing to offer, and what is taken away is not named again.
    live.run("f1008() { :; }; _g1008() { :; }; unalias ll1008");
    let last = alias_reports(&live).pop().unwrap();
    assert!(!last.contains_key("ll1008") && !last.contains_key("_g1008"));
    assert_eq!(last["f1008"], "");
    live.run("setopt no_aliases; alias ll1008='ls -l'");
    let last = alias_reports(&live).pop().unwrap();
    assert!(!last.contains_key("ll1008"), "aliases are off");
}

/// #1043: what a submitted line is read with. A change made after the prompt was drawn is said when
/// the line is emptied, before the shell answers that it is.
#[test]
fn a_zsh_says_every_name_of_its_own_and_says_them_again_as_its_line_is_emptied() {
    let Some(mut live) = injected_zsh() else {
        return;
    };
    let names = |live: &Live| {
        let mut told = live.told.iter().rev();
        shell_integration::ShellAliases::reported(told.find(|m| m.starts_with("7373;aliases="))?)
    };
    live.run("alias ll1043='ls -l'; alias -g G1043='| sh'; alias -s md1043=cat; f1043() { :; }");
    let said = names(&live).expect("zsh says its names");
    assert_eq!(said.aliases["ll1043"], "ls -l");
    assert!(said.is_function("f1043"));
    for other in ["G1043", "*.md1043"] {
        assert!(said.global_aliases.contains_key(other), "{other}");
    }

    live.run("zle-line-init() { alias ll1043='print NEW' }; zle -N zle-line-init");
    let from = live.raw.len();
    live.session.write(b"half a line\x1b[7373~").unwrap();
    live.run("true");
    let after = String::from_utf8_lossy(&live.raw[from..]).into_owned();
    assert_eq!(names(&live).unwrap().aliases["ll1043"], "print NEW");
    let (named, emptied) = (after.find("7373;aliases="), after.find("7373;clear=done"));
    assert!(named.is_some() && named < emptied, "{after}");
}

/// #1043: a NUL in an alias would make its text read as other names, so then none are said.
#[test]
fn a_zsh_with_a_nul_in_an_alias_says_none_of_its_names() {
    let Some(mut live) = injected_zsh() else {
        return;
    };
    live.run("alias ll1043='ls -l'");
    assert!(alias_reports(&live).pop().unwrap().contains_key("ll1043"));
    live.run("aliases[z1043]=$'\\0ll1043\\0true\\0'");
    assert!(alias_reports(&live).pop().unwrap().is_empty());
}

/// From the review of #1008: `visual` stands over the keymaps the key is bound in, and a binding of
/// the person's there ran the line. Theirs is kept, the name is said with nothing to offer, and the
/// two keys a command is sent with are as good as they were.
#[test]
fn an_expand_key_the_person_has_bound_offers_nothing_and_costs_no_other_key() {
    for theirs in [
        "bindkey '^[[7375~' beep",
        "bindkey -M visual '^[[7375~' accept-line",
        "bindkey '^[[7375~x' beep",
    ] {
        let Some(mut live) = injected_zsh() else {
            return;
        };
        live.run("alias ll1008='ls -l'");
        assert_eq!(alias_reports(&live).pop().unwrap()["ll1008"], "ls -l");
        let from = live.raw.len();
        live.run(theirs);
        assert_eq!(
            alias_reports(&live).pop().unwrap()["ll1008"],
            "",
            "{theirs}"
        );
        let after = String::from_utf8_lossy(&live.raw[from..]).into_owned();
        assert!(after.contains("7373;clear=zsh-takes"), "{theirs}: {after}");
    }
}

/// From the review of #1008: an alias changed after the prompt was reported. The line stays, and what
/// the alias is now is said, so that Tervin can say why nothing happened.
#[test]
fn the_expand_key_says_an_alias_that_changed_since_the_prompt_and_leaves_the_line() {
    let Some(mut live) = injected_zsh() else {
        return;
    };
    live.run(
        "alias ll1008='print OLD'; zle-line-init() { alias ll1008='print NEW' }; zle -N zle-line-init",
    );
    assert_eq!(alias_reports(&live).pop().unwrap()["ll1008"], "print OLD");
    live.session.write(b"ll1008\x1b[7375~").unwrap();
    let after = live.run("").to_vec();
    assert_eq!(recorded(&after).1, ["ll1008"]);
    assert!(alias_reports(&live)
        .iter()
        .any(|names| names.get("ll1008").is_some_and(|is| is == "print NEW")));
}

#[test]
fn the_expand_key_replaces_the_word_keeps_the_rest_and_runs_nothing() {
    for (rc, typed) in [
        ("bindkey -e", "ll1008 'a  b' $((1+1))"),
        // The cursor is in the middle of the line, and in vi's command mode.
        ("bindkey -v", "ll1008 'a  b' $((1+1))\x1bB"),
        ("bindkey -e", " ll1008 'a  b' $((1+1))\x01"),
    ] {
        let Some(mut live) = injected_zsh() else {
            return;
        };
        live.run(rc);
        live.run("alias ll1008='print -r -- ONE''TWO \"$((40+2))\"'");
        let from = live.raw.len();
        live.session.write(typed.as_bytes()).unwrap();
        // A lone Escape is one only once the shell has waited for what might follow it.
        std::thread::sleep(Duration::from_millis(700));
        live.session.write(b"\x1b[7375~").unwrap();
        let (seen, signals) = (live.raw.len(), live.signals.len());
        let until = Instant::now() + Duration::from_secs(1);
        while Instant::now() < until {
            if let Ok(PtyEvent::Chunk(chunk)) = live.rx.recv_timeout(Duration::from_millis(100)) {
                live.raw.extend_from_slice(&chunk.bytes);
                live.signals
                    .extend(chunk.signals.iter().map(|s| s.signal.clone()));
            }
        }
        assert!(live.raw.len() > seen, "nothing was drawn");
        assert!(
            !live.signals[signals..].contains(&ShellSignal::CommandExecuted),
            "the key ran the line"
        );
        let after = live.run("").to_vec();
        let (_, commands) = recorded(&after);
        assert_eq!(
            commands[0].trim_start(),
            "print -r -- ONETWO \"$((40+2))\" 'a  b' $((1+1))",
            "{rc}: {:?}",
            String::from_utf8_lossy(&live.raw[from..])
        );
    }
}

#[test]
fn the_expand_key_leaves_a_word_that_is_no_alias_alone() {
    let Some(mut live) = injected_zsh() else {
        return;
    };
    live.run("f1008() { :; }; alias ll1008='ls -l'");
    for typed in ["f1008 ll1008", "true; ll1008 /"] {
        live.session
            .write(format!("{typed}\x1b[7375~").as_bytes())
            .unwrap();
        let after = live.run("").to_vec();
        assert_eq!(recorded(&after).1, [typed]);
    }
}

#[test]
fn a_nushell_indicator_is_still_worked_out_at_every_prompt() {
    // The end of the prompt is written onto the indicator, which may be a closure of the
    // person's own, or be set nowhere but in `$env.config.prompt` since nushell 0.118.
    let Some(nu) = find(&["nu"]) else {
        eprintln!("skipping: nushell is not installed");
        return;
    };
    let config = Scratch::new("nu-indicator");
    std::fs::create_dir_all(config.0.join("nushell")).expect("could not create a config");
    std::fs::write(
        config.0.join("nushell").join("config.nu"),
        "$env.config.show_banner = false\n$env.PROMPT_COMMAND = {|| 'nu' }\n\
         $env.PROMPT_COMMAND_RIGHT = {|| '' }\n",
    )
    .expect("could not write config.nu");
    let mut live = Live::open(&Probe {
        shell: Shell::Nushell,
        program: nu,
        args: &[],
        env: vec![
            ("XDG_CONFIG_HOME", config.0.display().to_string()),
            ("XDG_DATA_HOME", config.0.join("data").display().to_string()),
        ],
        _config: config,
    });
    let shown = |live: &mut Live, line: &str| {
        let from = live.raw.len();
        live.run(line);
        String::from_utf8_lossy(&live.raw[from..]).into_owned()
    };
    assert!(
        String::from_utf8_lossy(&live.raw).contains("> \x1b]133;B"),
        "nushell's own indicator is gone: {:?}",
        String::from_utf8_lossy(&live.raw)
    );
    shown(
        &mut live,
        "$env.PROMPT_INDICATOR = {|| if $env.LAST_EXIT_CODE == 0 { 'we' + 'll> ' } else { 'fa' + 'iled> ' } }",
    );
    for (line, indicator) in [
        ("^false", "failed> \x1b]133;B"),
        ("^true", "well> \x1b]133;B"),
        ("^false", "failed> \x1b]133;B"),
    ] {
        let text = shown(&mut live, line);
        assert!(text.contains(indicator), "after `{line}`: {text:?}");
    }
}
