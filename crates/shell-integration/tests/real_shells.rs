//! What the hooks actually emit, observed from a real shell in a real PTY.
//!
//! The unit tests in `lib.rs` read the scripts back and check that the marks are
//! written down somewhere. That is a claim about a file, not about a shell, and
//! the two came apart for nushell in exactly the way the honesty rule warns
//! about: nushell ships its own OSC 133, so a hook that "had the marks in it"
//! would have been emitting a second copy of signals the shell was already
//! sending. Only running the binary tells you which.
//!
//! So these tests start the real `nu`, the real `pwsh` and the real `/bin/sh`,
//! inject exactly what a pane injects, type a command, and read the signals back
//! off the escape tap. A machine without one of the binaries returns early rather
//! than failing.
//!
//! ## What has actually run
//!
//! nushell and `sh` have been observed here; PowerShell has not. No machine that
//! has run this suite has had `pwsh` installed, so
//! [`powershell_reports_the_command_its_exit_status_and_the_prompt_boundaries`]
//! has only ever skipped, and `tervin.ps1` has never been executed by anything.
//! `session-manager` says the same thing to the user, through
//! `IntegrationLevel::Unverified`, rather than leaving the gap for a reader of
//! this file to find.
//!
//! ## The one thing this harness does that `PtySession` does not
//!
//! It answers `ESC[6n`. nushell's line editor asks the terminal where the cursor
//! is and **will not draw a prompt until something answers**, which is why the
//! first attempt at this test sat for the full timeout watching nushell repeat
//! the request. Answering it is terminal behaviour, not shell-integration
//! behaviour — xterm.js sends the reply in the product, and `terminal-core`
//! deliberately leaves the sequence alone (see `osc.rs`, which collects
//! `TerminalQuery` for the colour scheme and pointedly not for this). The reply
//! is here because without a terminal on the other end there is no prompt to
//! observe.

use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::sync::Arc;
use std::time::{Duration, Instant};

use shell_integration::{prepare_injection, InjectionMode, Shell};
use terminal_core::{PtyConfig, PtyEvent, PtySession, ShellSignal};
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

impl Scratch {
    fn new(tag: &str) -> Self {
        let dir = std::env::temp_dir().join(format!(
            "tervin-shells-{tag}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .expect("system clock is before the unix epoch")
                .as_nanos()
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
    let scratch = Scratch::new(shell.name());
    let injection = prepare_injection(shell, &scratch.0, InjectionMode::Automatic);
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
        // Through `apply_args`, exactly as a pane does — the ordering is the
        // thing being exercised, so reproducing it by hand here would test a
        // different launch from the one that ships.
        injection.apply_args(&shell_args),
        Some(std::env::temp_dir().display().to_string()),
    );
    config.env.extend(injection.env.clone());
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
        text: String::new(),
    };
    let deadline = Instant::now() + TIMEOUT;
    let mut typed = false;
    // Exit codes already seen when the command was submitted.
    //
    // Not assumed to be zero, and that is the whole reason the count is kept: a
    // hook that reads the command out of history at the next prompt — which is
    // what `tervin.ps1` does, having no preexec hook to use instead — reports the
    // sourcing of itself as a finished command before the user has typed
    // anything. Breaking on "an exit code exists" would stop the loop one chunk
    // after the prompt appeared and read that status as the answer for a command
    // that had not run yet.

    while Instant::now() < deadline {
        match rx.recv_timeout(Duration::from_millis(250)) {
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

                // A prompt has been drawn, so the line editor is listening.
                if !typed && observed.has(&ShellSignal::PromptEnd) {
                    typed = true;
                    observed.exits_before_typing = observed.exit_codes().len();
                    session
                        .write(format!("{command}\r").as_bytes())
                        .expect("could not write the command");
                }

                // Stop once *this* command has finished rather than at the timeout.
                if typed && observed.exit_codes().len() > observed.exits_before_typing {
                    break;
                }
            }
            Ok(PtyEvent::Exited { .. }) => break,
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }

    let _ = session.kill();
    observed
}

#[test]
fn nushell_reports_prompt_boundaries_itself_and_tervin_adds_the_command_line() {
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
    // The last signal a Block carries, and the only one nobody had checked. It is
    // also the one the hook has to *ask* for — `$env.config.shell_integration.osc7`
    // is set inside the Tervin guard — so a nushell that stopped honouring that
    // setting would leave every Block from this shell without a directory while
    // every other assertion above still passed.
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
fn the_nushell_hook_reports_the_command_line_and_nothing_the_shell_already_sends() {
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
    let injection = prepare_injection(Shell::Nushell, &scratch.0, InjectionMode::Automatic);
    assert!(injection.unavailable.is_none());

    let pane = PaneId::new();
    let mut config = PtyConfig::command(
        pane,
        nu.display().to_string(),
        Vec::new(),
        Some(std::env::temp_dir().display().to_string()),
    );
    config.env.extend(injection.env.clone());
    config
        .env
        .push(("HOME".to_string(), home.0.display().to_string()));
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
                if typed && text.contains("USERHOOKRAN") {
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
fn powershell_reports_the_command_its_exit_status_and_the_prompt_boundaries() {
    // Written, and never yet run: `tervin.ps1` has shipped since the beginning
    // without anything executing it, and this test does not change that on a
    // machine with no `pwsh`. It is the harness for the first execution, not the
    // first execution. Everything asserted below is what reading the hook says
    // should happen; until this stops printing "skipping", nobody knows.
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
    assert!(
        observed.exit_codes_after_typing().contains(&Some(0)),
        "PowerShell never reported a successful exit for the command it was given. \
         Output was:\n{}",
        observed.text
    );

    // Reported at all, and reported exactly. `tervin.ps1` reads the command from
    // history rather than from a preexec hook, so the risk here is an off-by-one
    // that reports the *previous* command with this one's exit status.
    let commands = observed.reported_commands();
    assert!(
        commands
            .iter()
            .any(|c| c == "Write-Output tervin-pwsh-marker"),
        "PowerShell reported {commands:?}, none of them the submitted command. Output was:\n{}",
        observed.text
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
    // "Not supported" would be the wrong answer: Blocks still form, they are just
    // missing the command text. The reason has to say which.
    assert!(
        reason.contains("Blocks still form"),
        "the reason does not say what the user still gets: {reason}"
    );

    // An unset or empty variable is not a conflict.
    assert!(shell_integration::nushell_slot_taken(None).is_none());
    assert!(shell_integration::nushell_slot_taken(Some("   ")).is_none());
}
