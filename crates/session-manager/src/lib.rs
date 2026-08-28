//! Sessions and connections.
//!
//! Everything a pane can be attached to: a local shell, an SSH host, a tmux or
//! zellij session, a serial device, or a WSL distribution. Each resolves to a
//! [`LaunchSpec`] — a program and arguments — which `terminal-core` runs in a PTY.
//!
//! The design decision that runs through this module: **attach, do not
//! reimplement.** Tervin does not speak the SSH protocol and does not manage serial
//! framing. It launches the user's own `ssh`, `tmux`, and `screen`, which means
//! their config, their credential helpers, their agent forwarding, and their
//! keybindings all keep working exactly as they already do. A reimplementation
//! would diverge from those in ways that are hard to see and worse to debug.
//!
//! [`tmux_control`] is the one deliberate, narrow exception, made knowingly rather
//! than drifted into: it speaks tmux's control-mode *protocol* — the line format a
//! `tmux -C` client reads and writes — while still running the user's own tmux
//! binary against their own server. The protocol is the interface tmux publishes
//! for exactly this; reimplementing the multiplexer is what stays refused.

// `panic = "abort"` in the release profile means a panic on any thread ends the
// whole window, so a production panic costs the session rather than one feature.
// Each one that remains carries an `#[allow]` whose `reason` is the argument for
// why it cannot fire; a new one has to make that argument or fail the build. What
// this list covers, and the one route it cannot, is written down in tervin-app's
// `tests/production_panics.rs`.
#![cfg_attr(
    not(test),
    deny(
        clippy::unwrap_used,
        clippy::expect_used,
        clippy::panic,
        clippy::todo,
        clippy::unimplemented,
        clippy::allow_attributes_without_reason
    )
)]

pub mod agent;
pub mod palette;
pub mod probe;
pub mod ssh;
// Test furniture, not product: a real throwaway sshd, feature-gated so that a
// normal build carries none of it. See the module for why it lives in `src`.
#[cfg(feature = "sshd-fixture")]
pub mod sshd_fixture;
pub mod terminal_profile;
pub mod tmux_control;
pub mod zellij;
// zellij's KDL layout files, read as geometry. Separate from `zellij` because it is a
// file format rather than a session: nothing in here runs, spawns or attaches to
// anything, and the split is what keeps the parser reviewable on its own.
pub mod zellij_layout;

pub use agent::{agent_state, key_status, AgentState, KeyStatus};
pub use palette::{palettes_in, PaletteImport, PaletteOutcome, PaletteSource};
pub use probe::{probe, Reachability};
pub use ssh::{SshConfig, SshHost};
pub use terminal_profile::{TerminalLaunch, TerminalProfile, TerminalProfileConfig};

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tervin_core::CapabilityLevel;

/// What a pane is attached to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SessionKind {
    /// A local shell.
    Shell { profile_id: String },
    /// A remote host from the user's SSH config.
    Ssh { alias: String },
    /// An existing tmux or zellij session.
    Multiplexer {
        program: MultiplexerKind,
        session: String,
    },
    /// A serial device, for embedded work.
    Serial { device: String, baud: u32 },
    /// A WSL distribution on Windows.
    Wsl { distribution: String },
    /// An arbitrary managed command — the Tier 3 agent case.
    Command { program: String, args: Vec<String> },
}

impl SessionKind {
    /// A short label for a tab.
    pub fn label(&self) -> String {
        match self {
            Self::Shell { profile_id } => profile_id.clone(),
            Self::Ssh { alias } => alias.clone(),
            Self::Multiplexer { program, session } => {
                format!("{} · {session}", program.binary())
            }
            Self::Serial { device, .. } => device.rsplit('/').next().unwrap_or(device).to_string(),
            Self::Wsl { distribution } => distribution.clone(),
            Self::Command { program, .. } => {
                program.rsplit('/').next().unwrap_or(program).to_string()
            }
        }
    }

    /// Whether this session reaches beyond the local machine.
    ///
    /// The status rail and the rules engine both need this: a destructive command
    /// on a remote host is not the same action as the same command locally.
    pub fn is_remote(&self) -> bool {
        matches!(self, Self::Ssh { .. } | Self::Serial { .. })
    }

    /// Whether a directory handed to [`resolve`] reaches the program.
    ///
    /// It does for the three kinds Tervin starts itself, and it does not for the
    /// three it hands to another program that decides where the session begins:
    /// `ssh` lands wherever the remote login shell puts you and a local path
    /// almost certainly does not exist on that machine; `tmux attach` and
    /// `zellij attach` return to a session that already has a directory; a serial
    /// device has none at all.
    ///
    /// This exists so a saved connection cannot carry a directory nobody applies.
    /// `resolve` is the authority and `a_kind_that_says_it_honours_a_directory_passes_it_on`
    /// checks this answer against it for every variant rather than trusting the
    /// list to stay in step.
    pub fn honours_cwd(&self) -> bool {
        matches!(
            self,
            Self::Shell { .. } | Self::Wsl { .. } | Self::Command { .. }
        )
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MultiplexerKind {
    Tmux,
    Zellij,
}

impl MultiplexerKind {
    pub fn binary(&self) -> &'static str {
        match self {
            Self::Tmux => "tmux",
            Self::Zellij => "zellij",
        }
    }
}

/// A resolved program to run in a PTY.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LaunchSpec {
    pub program: String,
    pub args: Vec<String>,
    pub cwd: Option<String>,
    pub env: Vec<(String, String)>,
    /// Human-readable description of what is being started, for the UI and for
    /// the audit log.
    pub description: String,
}

/// A configured local shell.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ShellProfile {
    pub id: String,
    pub name: String,
    /// Absolute path, so a `PATH` change cannot silently switch shells.
    pub program: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub env: Vec<(String, String)>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cwd: Option<String>,
    /// What Tervin can report from this shell, and why.
    pub integration: ShellIntegration,
}

/// How completely Tervin reports from a shell.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IntegrationLevel {
    /// Every signal a Block is made of arrives, and a test has watched it happen.
    ///
    /// Never set from the existence of a hook file. `shell-integration`'s
    /// `tests/real_shells.rs` and `tervin-app`'s `blocks_end_to_end.rs` drive the
    /// real binaries; a shell no test has driven does not get this level.
    /// `only_the_shells_a_test_drives_are_called_observed` is where the two lists
    /// are held against each other.
    Observed,
    /// Blocks form, but something a Block would normally carry does not arrive.
    ///
    /// Also earned by observation: to know that one signal is missing you have to
    /// have watched the others turn up.
    Partial,
    /// A hook is injected and nothing has ever watched what comes back.
    ///
    /// The level that had nowhere to go before, and its absence is what pushed
    /// fish and PowerShell into [`Self::Observed`] on the strength of a hook file
    /// existing. Neither is installed on any machine that has run this suite, so
    /// the honest answer is not a smaller claim than the others — it is no claim,
    /// said out loud. The note carries what the hook is *meant* to do and the fact
    /// that nobody has seen it do it.
    Unverified,
    /// Tervin hosts the shell and reports nothing structured from it.
    NoIntegration,
}

/// What Tervin can report from one shell, with the reason attached.
///
/// The note is not optional at any level, which is the point of the type. This
/// replaced a bare `bool`, and the bool is what let nushell sit in the shell list
/// labelled "no Blocks" for the whole life of the project while nushell was
/// emitting OSC 133 the entire time: there was nowhere for "actually, it reports
/// most of it" to be written down, so it was not.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ShellIntegration {
    pub level: IntegrationLevel,
    /// What the user gets, and what they do not. Rendered verbatim.
    pub note: String,
}

impl ShellIntegration {
    fn new(level: IntegrationLevel, note: &str) -> Self {
        Self {
            level,
            note: note.to_string(),
        }
    }
}

impl ShellProfile {
    pub fn to_launch(&self, cwd: Option<String>) -> LaunchSpec {
        LaunchSpec {
            program: self.program.clone(),
            args: self.args.clone(),
            cwd: cwd.or_else(|| self.cwd.clone()),
            env: self.env.clone(),
            description: format!("{} ({})", self.name, self.program),
        }
    }
}

/// Shells Tervin knows how to launch, in the order they are offered.
///
/// `-l` is used for POSIX shells so the user's real environment, `PATH`, and
/// prompt apply. A terminal that quietly runs a non-login shell produces a
/// different `PATH` from the user's other terminals, which is a confusing bug to
/// chase.
///
/// The fourth column is what Tervin reports from the shell and why. Each note is
/// a description of an observation, not of a config file — see the level's own
/// documentation for which test did the observing, and
/// [`IntegrationLevel::Unverified`] for the two rows where the honest answer is
/// that nothing did.
///
/// No note names a git branch, and that is deliberate rather than an omission.
/// Branch reporting exists in three of the hooks and is opt-in in all three —
/// `tervin.zsh`, `tervin.bash` and `tervin.fish` each return early unless
/// `TERVIN_REPORT_GIT` is `1` — and nothing in Tervin exports that variable. Four
/// of these notes used to promise a branch that is therefore always absent, and
/// its absence was then given as the reason nushell and PowerShell ranked below
/// the rest. `no_shell_promises_a_git_branch_no_hook_reports_by_default` keeps it
/// out.
const KNOWN_SHELLS: &[(&str, &str, &[&str], IntegrationLevel, &str)] = &[
    (
        "zsh",
        "zsh",
        &["-l"],
        IntegrationLevel::Observed,
        "Prompt boundaries, the exact command, exit status, duration and working directory. \
         Loaded through a generated ZDOTDIR; your own configuration runs first.",
    ),
    // bash reads no --init-file when it is a login shell, so Tervin takes the `-l`
    // off the launch and reproduces the login sequence in the file it injects.
    // This row said "Observed" for the whole time that was not happening and a
    // bash pane reported nothing at all; it is observed now, in
    // `shell-integration/tests/real_shells.rs`, which reads all four marks and the
    // command line back off a real pty.
    (
        "bash",
        "bash",
        &["-l"],
        IntegrationLevel::Observed,
        "Prompt boundaries, the exact command, exit status, duration and working directory. \
         Loaded with --init-file, which bash reads only when it is not a login shell — so Tervin \
         runs your login files itself, from /etc/profile onwards, before the hook. `shopt \
         login_shell` therefore answers false and ~/.bash_logout does not run.",
    ),
    // fish is not installed on any machine that has run this suite. The one fish
    // test asserts that a file was written into vendor_conf.d and that
    // XDG_DATA_DIRS points at it, which is a claim about injection, not about what
    // fish emits afterwards.
    (
        "fish",
        "fish",
        &["-l"],
        IntegrationLevel::Unverified,
        "Tervin writes its hook into vendor_conf.d, fish's own extension point, and the hook asks \
         for prompt boundaries, the exact command, exit status and working directory. No test has \
         driven fish, so none of that has been watched arriving.",
    ),
    // nushell reports OSC 133 and OSC 7 itself; Tervin's hook adds only the
    // submitted command line. Observed against nushell 0.114.1 in
    // `shell-integration/tests/real_shells.rs`, which reads all four back off a
    // real PTY.
    (
        "nu",
        "nushell",
        &[],
        IntegrationLevel::Observed,
        "Prompt boundaries, the exact command, exit status, duration and working directory. \
         nushell draws the boundaries itself and Tervin's hook adds only the command text, so \
         nothing of yours is replaced.",
    ),
    // Read from `tervin.ps1` rather than seen: PowerShell has no pre-execution
    // hook, so the hook reads the command back out of history when the next prompt
    // is drawn, which puts the command, its start and its exit status together at
    // completion. Nothing has run it.
    (
        "pwsh",
        "PowerShell",
        &["-NoLogo"],
        IntegrationLevel::Unverified,
        "The hook loads after your own profile, and by its construction a Block should carry the \
         exact command, exit status and working directory, appearing when its command finishes \
         rather than while it runs — PowerShell has no pre-execution hook. Nothing has run it: no \
         machine testing Tervin has had PowerShell installed.",
    ),
    // /bin/sh on macOS is bash, which starts in POSIX mode under that name and
    // reads $ENV instead of --init-file. Observed in
    // `shell-integration/tests/real_shells.rs`, which drives the real /bin/sh and
    // skips where it is not bash.
    (
        "sh",
        "sh",
        &["-l"],
        IntegrationLevel::Observed,
        "Prompt boundaries, the exact command, exit status, duration and working directory. A bash \
         started as sh ignores --init-file, so the hook arrives through $ENV instead; an sh that \
         is not bash loads nothing and Blocks fall back to prompt heuristics.",
    ),
];

/// Discover the shells installed on this machine.
///
/// `/etc/shells` is consulted first because it is the system's own answer to this
/// question, then known names are probed directly.
pub fn discover_shells() -> Vec<ShellProfile> {
    discover_shells_in(
        std::fs::read_to_string("/etc/shells").ok().as_deref(),
        &tervin_core::binaries::search_dirs(),
    )
}

/// [`discover_shells`] over the system list and the directories given.
///
/// The split is what lets a test put a real shell somewhere this process's `PATH` does
/// not reach — which is the case that matters, since a bundle opened from Finder
/// inherits launchd's four entries and nothing else.
fn discover_shells_in(etc_shells: Option<&str>, dirs: &[PathBuf]) -> Vec<ShellProfile> {
    let mut found: Vec<ShellProfile> = Vec::new();
    let mut seen: Vec<String> = Vec::new();

    let add = |path: PathBuf, found: &mut Vec<ShellProfile>, seen: &mut Vec<String>| {
        let resolved = path.display().to_string();
        if seen.contains(&resolved) || !path.is_file() {
            return;
        }
        let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
            return;
        };
        let Some((id, name, args, level, note)) = KNOWN_SHELLS
            .iter()
            .find(|(known, ..)| *known == stem)
            .map(|(id, name, args, level, note)| (*id, *name, *args, *level, *note))
        else {
            return;
        };

        seen.push(resolved.clone());
        found.push(ShellProfile {
            id: id.to_string(),
            name: name.to_string(),
            program: resolved,
            args: args.iter().map(|s| s.to_string()).collect(),
            env: Vec::new(),
            cwd: None,
            integration: ShellIntegration::new(level, note),
        });
    };

    // The system's own list.
    if let Some(text) = etc_shells {
        for line in text.lines() {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            add(PathBuf::from(line), &mut found, &mut seen);
        }
    }

    // Then every directory Tervin searches — the PATH this process inherited and the
    // one a login shell builds, from `tervin_core::binaries`. What this replaces is the
    // inherited PATH plus six directories named here: this crate's own second PATH
    // implementation, which made Homebrew work and left `~/.nix-profile/bin` and a
    // version manager's shims invisible, with nothing saying a shell had been skipped.
    for dir in dirs {
        for (known, ..) in KNOWN_SHELLS {
            add(dir.join(known), &mut found, &mut seen);
        }
    }

    // The user's own shell first: it is the one they expect.
    if let Ok(current) = std::env::var("SHELL") {
        if let Some(index) = found.iter().position(|s| s.program == current) {
            let profile = found.remove(index);
            found.insert(0, profile);
        }
    }

    found
}

/// The shell a new pane opens with when the user has expressed no preference.
pub fn default_shell() -> ShellProfile {
    let current = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".to_string());
    discover_shells()
        .into_iter()
        .find(|s| s.program == current)
        .unwrap_or(ShellProfile {
            id: "sh".to_string(),
            name: "sh".to_string(),
            program: current,
            args: vec!["-l".to_string()],
            env: Vec::new(),
            cwd: None,
            // The fallback is reached only when `$SHELL` names something not in
            // `KNOWN_SHELLS`, so by construction nothing has been observed about
            // it. Claiming integration here is exactly the upgrade-by-assumption
            // the honesty rule forbids.
            integration: ShellIntegration::new(
                IntegrationLevel::NoIntegration,
                "Tervin has not exercised this shell, so it reports nothing structured from it. \
                 Blocks fall back to heuristic prompt detection.",
            ),
        })
}

/// A tmux or zellij session that already exists.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MultiplexerSession {
    pub program: MultiplexerKind,
    pub name: String,
    /// Windows, panes, or whatever the multiplexer reports; display only.
    pub detail: Option<String>,
    pub attached: bool,
}

impl MultiplexerSession {
    pub fn to_launch(&self) -> LaunchSpec {
        let args = match self.program {
            // `-A` attaches if the session exists and creates it otherwise, which
            // avoids a race between listing and attaching.
            MultiplexerKind::Tmux => vec![
                "new-session".to_string(),
                "-A".to_string(),
                "-s".to_string(),
                self.name.clone(),
            ],
            MultiplexerKind::Zellij => {
                vec![
                    "attach".to_string(),
                    self.name.clone(),
                    "--create".to_string(),
                ]
            }
        };
        LaunchSpec {
            program: self.program.binary().to_string(),
            args,
            cwd: None,
            env: Vec::new(),
            description: format!("Attach to {} session {}", self.program.binary(), self.name),
        }
    }
}

/// List existing multiplexer sessions.
///
/// Absence of the binary is normal and yields an empty list rather than an error.
pub fn list_multiplexer_sessions() -> Vec<MultiplexerSession> {
    let mut out = Vec::new();

    // tmux: `#{session_name}` plus window count and attach state.
    if let Some(text) = run_capture(
        "tmux",
        &[
            "list-sessions",
            "-F",
            "#{session_name}\t#{session_windows}\t#{session_attached}",
        ],
    ) {
        for line in text.lines() {
            let mut fields = line.split('\t');
            let Some(name) = fields.next().filter(|n| !n.is_empty()) else {
                continue;
            };
            let windows = fields.next().unwrap_or("");
            let attached = fields.next().unwrap_or("0") != "0";
            out.push(MultiplexerSession {
                program: MultiplexerKind::Tmux,
                name: name.to_string(),
                detail: (!windows.is_empty()).then(|| format!("{windows} windows")),
                attached,
            });
        }
    }

    // zellij prints a decorated list; take the leading token of each line.
    if let Some(text) = run_capture("zellij", &["list-sessions", "--no-formatting"]) {
        for line in text.lines() {
            let name = line.split_whitespace().next().unwrap_or("");
            if name.is_empty() {
                continue;
            }
            out.push(MultiplexerSession {
                program: MultiplexerKind::Zellij,
                name: name.to_string(),
                detail: None,
                attached: line.contains("current"),
            });
        }
    }

    out
}

/// A serial device.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SerialDevice {
    pub path: String,
    /// A friendlier name where one can be derived from the device node.
    pub label: String,
}

/// Common baud rates, offered in the connection dialog.
pub const BAUD_RATES: [u32; 8] = [9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600];

/// Enumerate serial devices.
///
/// On macOS the `cu.*` nodes are listed rather than `tty.*`: opening a `tty.*`
/// node blocks until carrier detect, which would hang the pane on a device that
/// does not assert DCD.
pub fn list_serial_devices() -> Vec<SerialDevice> {
    let mut out = Vec::new();

    let Ok(entries) = std::fs::read_dir("/dev") else {
        return out;
    };

    for entry in entries.flatten() {
        let Some(name) = entry.file_name().to_str().map(String::from) else {
            continue;
        };
        let is_serial = name.starts_with("cu.usb")
            || name.starts_with("cu.SLAB")
            || name.starts_with("cu.wchusb")
            || name.starts_with("ttyUSB")
            || name.starts_with("ttyACM");
        if !is_serial {
            continue;
        }
        out.push(SerialDevice {
            label: name
                .trim_start_matches("cu.")
                .trim_start_matches("tty")
                .to_string(),
            path: entry.path().display().to_string(),
        });
    }

    out.sort_by(|a, b| a.path.cmp(&b.path));
    out
}

/// Build the command that opens a serial device.
///
/// `screen` is used because it is present on macOS and most Linux systems and
/// gives a real PTY-attached session. Where `picocom` exists it is preferred: it
/// exits cleanly on Ctrl-A Ctrl-X, whereas `screen` needs `quit` and strands the
/// device if the pane is closed abruptly.
pub fn serial_launch(device: &str, baud: u32) -> LaunchSpec {
    // The resolved path, for the reason `run_capture` resolves: `picocom` is a
    // Homebrew install on macOS, so a bare name here would be found by the lookup
    // above and then not found by the spawn — the preference silently degrading to
    // `screen` on exactly the machines that installed picocom for it.
    if let Some(picocom) = which("picocom") {
        return LaunchSpec {
            program: picocom.display().to_string(),
            args: vec!["--baud".to_string(), baud.to_string(), device.to_string()],
            cwd: None,
            env: Vec::new(),
            description: format!("Serial {device} at {baud} baud (picocom)"),
        };
    }
    LaunchSpec {
        // `screen` ships in `/usr/bin`, which is on even a launchd PATH, so an
        // unresolvable name here still has to reach the spawn and fail as itself.
        program: which("screen")
            .map(|p| p.display().to_string())
            .unwrap_or_else(|| "screen".to_string()),
        args: vec![device.to_string(), baud.to_string()],
        cwd: None,
        env: Vec::new(),
        description: format!("Serial {device} at {baud} baud (screen)"),
    }
}

/// A WSL distribution.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WslDistribution {
    pub name: String,
    pub is_default: bool,
}

/// List WSL distributions. Empty everywhere except Windows.
pub fn list_wsl_distributions() -> Vec<WslDistribution> {
    if !cfg!(windows) {
        return Vec::new();
    }
    // `--quiet` prints bare names; the default is marked in the verbose output,
    // so it is queried separately rather than parsed out of decorated text.
    let Some(text) = run_capture("wsl.exe", &["--list", "--quiet"]) else {
        return Vec::new();
    };
    let default = run_capture("wsl.exe", &["--list"])
        .and_then(|verbose| {
            verbose
                .lines()
                .find(|l| l.contains("(Default)"))
                .and_then(|l| l.split_whitespace().next().map(String::from))
        })
        .unwrap_or_default();

    text.lines()
        // wsl.exe emits UTF-16; interior NULs survive the lossy decode.
        .map(|l| l.replace('\u{0}', "").trim().to_string())
        .filter(|l| !l.is_empty())
        .map(|name| WslDistribution {
            is_default: name == default,
            name,
        })
        .collect()
}

/// Resolve a session into something runnable.
pub fn resolve(kind: &SessionKind, shells: &[ShellProfile], cwd: Option<String>) -> LaunchSpec {
    match kind {
        SessionKind::Shell { profile_id } => shells
            .iter()
            .find(|s| &s.id == profile_id)
            .map(|s| s.to_launch(cwd.clone()))
            .unwrap_or_else(|| default_shell().to_launch(cwd.clone())),

        SessionKind::Ssh { alias } => LaunchSpec {
            program: "ssh".to_string(),
            args: vec![
                // `-t` forces a TTY so a remote shell is interactive even when the
                // command line would otherwise suppress it.
                "-t".to_string(),
                // Carry the one marker that can tell a shell on the far side it is
                // inside a Tervin pane.
                //
                // `TERM_PROGRAM=Tervin` is set on this `ssh` process and stops
                // there: `sshd` builds the remote environment from the user's login
                // files, not from the client's. Every Tervin hook opens by refusing
                // to run unless `TERM_PROGRAM` says Tervin, so without this a hook
                // installed on the remote — see `shell_integration::remote` — would
                // return on its first line for ever.
                //
                // `SendEnv` rather than a rewritten command line because the user's
                // login shell on the far side is theirs to choose; and an `LC_`
                // name because the shipped `sshd_config` on Debian, Ubuntu, Fedora
                // and macOS accepts `LC_*` and refuses everything else. A host that
                // does not accept it loads nothing, and the pane goes on saying
                // Blocks are not forming — the honest failure rather than a shell
                // that no longer starts.
                //
                // It is a disclosure, and a small one said out loud: the value is a
                // constant `1` and the name is on the command line the row previews,
                // so a host learns that this pane is Tervin and nothing else.
                // Nothing of the user's is read to build it. `SECURITY.md` states it
                // where the promise about environment variables is made, because a
                // promise with an exception nobody wrote down is not a promise.
                //
                // It goes to every host rather than only to the ones with a recorded
                // answer, and that is a decision rather than an oversight now that
                // `remoteIntegrationHosts` exists. A hook installed by hand — copied
                // from the uninstall row, or put there by a colleague — has no answer
                // recorded against it, and narrowing would leave exactly that host's
                // hook loaded and inert with nothing anywhere to explain why. The
                // failure mode of sending it is one constant reaching a host that
                // ignores it; the failure mode of withholding it is a feature that
                // silently does not work.
                "-o".to_string(),
                format!("SendEnv={}", tervin_core::SSH_INTEGRATION_MARKER),
                alias.clone(),
            ],
            cwd: None,
            // `SendEnv` sends a variable from `ssh`'s own environment, so it has to
            // be here as well as on the command line. Both halves are what makes
            // the marker arrive; either alone is a no-op.
            env: vec![(
                tervin_core::SSH_INTEGRATION_MARKER.to_string(),
                "1".to_string(),
            )],
            description: format!("SSH to {alias}"),
        },

        SessionKind::Multiplexer { program, session } => MultiplexerSession {
            program: *program,
            name: session.clone(),
            detail: None,
            attached: false,
        }
        .to_launch(),

        SessionKind::Serial { device, baud } => serial_launch(device, *baud),

        SessionKind::Wsl { distribution } => LaunchSpec {
            program: "wsl.exe".to_string(),
            args: vec!["--distribution".to_string(), distribution.clone()],
            cwd,
            env: Vec::new(),
            description: format!("WSL · {distribution}"),
        },

        SessionKind::Command { program, args } => LaunchSpec {
            program: program.clone(),
            args: args.clone(),
            cwd,
            env: Vec::new(),
            description: format!("{program} {}", args.join(" ")),
        },
    }
}

/// A connection the user has given a name to.
///
/// Tervin's own layer over the machine's lists rather than a second copy of them.
/// Three decisions are worth stating, because each one is a thing this type
/// deliberately does not hold:
///
/// **No host, user or port.** [`ssh::SshHost::ssh_args`] passes the alias alone on
/// purpose — `ssh` reads the same `~/.ssh/config` Tervin read, so re-passing `-p`
/// and `-l` from a snapshot taken when the profile was saved diverges the moment a
/// `Match` block applies, and the divergence is invisible until it connects
/// somewhere the user did not mean.
///
/// **No credentials.** Nothing here is secret, and nothing here ever will be: what
/// key a host names is read from the user's config when it is needed, and the key
/// itself stays in their agent.
///
/// **No appearance.** Colours and font belong to a terminal profile, which is a
/// separate thing and now a real one: see [`terminal_profile::TerminalProfile`]. A
/// connection answers where a session goes; a terminal profile answers what a local
/// pane is. Duplicating the appearance fields here would give a pane two answers and
/// no rule for which wins.
///
/// The label is the whole point: it is Tervin's name for the connection and is not
/// the SSH alias. `prod` in `~/.ssh/config` can be "Production (eu-west)" here
/// without the config being touched.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ConnectionProfile {
    /// Stable across renames, so the label is free to change.
    pub id: String,
    /// What the user calls this connection.
    pub label: String,
    pub kind: SessionKind,
    /// Where the session starts, for the kinds that let Tervin choose.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cwd: Option<String>,
}

impl ConnectionProfile {
    /// Why this profile cannot be saved as it stands, in words for the user.
    ///
    /// The directory rule is the one that matters: a `cwd` on a kind that ignores
    /// it would be a field the user filled in, Tervin stored, and nothing ever
    /// applied — which is the silent-disabled-control failure with a database
    /// behind it. Refused at the point of saving, with the reason, rather than
    /// accepted and quietly dropped.
    pub fn problem(&self) -> Option<String> {
        if self.id.trim().is_empty() {
            return Some("A saved connection needs an id.".to_string());
        }
        if self.label.trim().is_empty() {
            return Some(
                "A saved connection needs a name. It is the name Tervin shows; it does not \
                 change your SSH config."
                    .to_string(),
            );
        }
        if self.cwd.is_some() && !self.kind.honours_cwd() {
            return Some(format!(
                "Tervin cannot choose the directory for {}: the session starts wherever the \
                 other end puts you. Save it without one.",
                self.kind.label()
            ));
        }
        None
    }

    /// What this profile runs, resolved now rather than when it was saved.
    ///
    /// Resolved on every read for the same reason the host is not stored: a shell
    /// that moved between Homebrew and `/usr/bin`, or an alias whose config
    /// changed, should change what the row previews — not silently run the old
    /// answer.
    pub fn to_launch(&self, shells: &[ShellProfile]) -> LaunchSpec {
        resolve(&self.kind, shells, self.cwd.clone())
    }
}

/// Everything Tervin can offer to connect to, gathered once.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Connections {
    pub shells: Vec<ShellProfile>,
    pub ssh_hosts: Vec<SshHost>,
    pub ssh_warnings: Vec<String>,
    pub multiplexers: Vec<MultiplexerSession>,
    pub serial: Vec<SerialDevice>,
    pub wsl: Vec<WslDistribution>,
    /// What attaching a tmux session as native tabs can and cannot do, carried on
    /// this payload because the row that offers the button is drawn from it. The
    /// note is stage one's scope in full — see [`tmux_control::capability_for`] —
    /// and the UI shows it verbatim rather than summarising it into a promise.
    #[serde(default = "capability_unknown")]
    pub tmux_control_mode: CapabilityLevel,
    /// The same claim for zellij, whose bound is upstream's rather than a stage: there
    /// is no control-mode equivalent for an attach-as-tabs to speak, so the note names
    /// what listing and attach are and why the mapping stops there — see
    /// [`zellij::capability_for`]. Shown verbatim for the same reason as the tmux note.
    #[serde(default = "capability_unknown")]
    pub zellij: CapabilityLevel,
}

/// The deserialisation default for a capability field: nothing was probed.
fn capability_unknown() -> CapabilityLevel {
    CapabilityLevel::Unknown
}

impl Default for Connections {
    fn default() -> Self {
        Self {
            shells: Vec::new(),
            ssh_hosts: Vec::new(),
            ssh_warnings: Vec::new(),
            multiplexers: Vec::new(),
            serial: Vec::new(),
            wsl: Vec::new(),
            // `Unknown` rather than a computed answer: a default is a value nothing
            // has probed, and claiming either arm from here would be the
            // upgrade-by-assumption the honesty rule forbids.
            tmux_control_mode: CapabilityLevel::Unknown,
            zellij: CapabilityLevel::Unknown,
        }
    }
}

impl Connections {
    /// Gather every available connection. Blocking; call off the UI thread.
    pub fn discover() -> Self {
        let ssh = SshConfig::load();
        Self {
            shells: discover_shells(),
            ssh_hosts: ssh.hosts,
            ssh_warnings: ssh.warnings,
            multiplexers: list_multiplexer_sessions(),
            serial: list_serial_devices(),
            wsl: list_wsl_distributions(),
            tmux_control_mode: tmux_control::capability(),
            zellij: zellij::capability(),
        }
    }
}

/// Run a command and capture stdout, or `None` if it is missing or fails.
fn run_capture(program: &str, args: &[&str]) -> Option<String> {
    // The resolved path rather than the name. A bare `tmux` is looked up by the OS
    // against the PATH this process inherited, which under launchd is four system
    // directories — so a Homebrew tmux went unfound and the multiplexer list came
    // back empty with nothing said about why.
    let program = which(program)?;
    let output = std::process::Command::new(program)
        .args(args)
        .stdin(std::process::Stdio::null())
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    Some(String::from_utf8_lossy(&output.stdout).to_string())
}

/// Where a binary is, over both PATHs Tervin can see.
///
/// [`tervin_core::binaries`] rather than a lookup of this crate's own: it used to read
/// `std::env::var_os("PATH")` alone, which is the launchd PATH in a bundle opened
/// from Finder, so `tmux`, `zellij` and `picocom` were invisible exactly where the
/// agents were. One resolution means one bug to fix rather than one per caller —
/// which is how this one arrived with three copies.
fn which(binary: &str) -> Option<PathBuf> {
    tervin_core::binaries::locate(binary)
        .path()
        .map(|p| p.to_path_buf())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn discovers_at_least_the_current_shell() {
        let shells = discover_shells();
        assert!(!shells.is_empty(), "no shells discovered");
        if let Ok(current) = std::env::var("SHELL") {
            // The user's own shell is offered first.
            if shells.iter().any(|s| s.program == current) {
                assert_eq!(shells[0].program, current);
            }
        }
    }

    #[test]
    fn discovered_shells_are_absolute_paths() {
        // A bare name would let a PATH change silently switch shells.
        for shell in discover_shells() {
            assert!(
                shell.program.starts_with('/'),
                "{} is not absolute",
                shell.program
            );
        }
    }

    #[test]
    fn posix_shells_launch_as_login_shells() {
        // Otherwise Tervin's PATH differs from every other terminal the user has.
        let shells = discover_shells();
        for shell in shells.iter().filter(|s| s.id != "nu" && s.id != "pwsh") {
            assert!(
                shell.args.iter().any(|a| a == "-l"),
                "{} should be a login shell",
                shell.id
            );
        }
    }

    #[test]
    fn every_shell_says_what_it_reports_rather_than_only_whether_it_does() {
        // The note is the product here. A level on its own tells a user nothing
        // they can act on, and "not supported" is the phrasing the honesty rule
        // names specifically as the wrong answer.
        for (id, .., note) in KNOWN_SHELLS {
            assert!(
                note.len() > 40,
                "{id} has no usable integration note: {note:?}"
            );
            assert!(
                !note.to_ascii_lowercase().contains("not supported"),
                "{id} says 'not supported' instead of what the user gets: {note:?}"
            );
        }
    }

    #[test]
    fn nushell_is_not_ranked_below_the_others_for_a_field_none_of_them_report() {
        // nushell emitted OSC 133 all along; the old `bool` had nowhere to say so
        // and rendered it identically to a shell Tervin cannot read at all. The
        // replacement then ranked it below zsh anyway, on the grounds that its
        // Blocks carry no git branch — which is true of every shell here, because
        // nothing exports `TERVIN_REPORT_GIT`. Ranking on a difference that does
        // not exist is the same error the bool made, spelled differently.
        //
        // Every signal is checked against `shell-integration`'s real-PTY
        // observation, so if nushell stops reporting one of them that test fails
        // first.
        let (.., level, note) = KNOWN_SHELLS
            .iter()
            .find(|(id, ..)| *id == "nu")
            .expect("nushell is not in the known shells");
        assert_eq!(*level, IntegrationLevel::Observed);
        // The one thing worth saying about nushell specifically: its hook is small
        // because the shell already does most of the work.
        assert!(
            note.contains("draws the boundaries itself"),
            "the note does not say where the boundaries come from: {note:?}"
        );
    }

    #[test]
    fn powershell_is_not_claimed_to_work_when_nothing_has_ever_run_its_hook() {
        // `tervin.ps1` has never been executed. `real_shells.rs` has a test for it
        // that has only ever printed "skipping: PowerShell is not installed", and
        // the level said `Partial` — a claim that Blocks form and one named thing
        // is missing, which is more than anyone knows.
        let (.., level, note) = KNOWN_SHELLS
            .iter()
            .find(|(id, ..)| *id == "pwsh")
            .expect("PowerShell is not in the known shells");
        assert_eq!(*level, IntegrationLevel::Unverified);
        assert!(
            note.contains("Nothing has run it"),
            "the note does not admit the hook is unrun: {note:?}"
        );
    }

    #[test]
    fn only_the_shells_a_test_drives_are_called_observed() {
        // Not a restatement of the table. This list is the set of shells some test
        // in this workspace actually starts and reads signals back from:
        // `shell-integration/tests/real_shells.rs` drives `nu` and `/bin/sh`, and
        // `tervin-app/tests/blocks_end_to_end.rs` drives `zsh` and `bash`.
        //
        // The failure it exists to catch has already happened twice. fish and `sh`
        // were both `Observed` with nothing behind them, and `sh` turned out to
        // emit nothing at all: a bash invoked under that name starts in POSIX mode
        // and never reads the `--init-file` the hook was riding on.
        const DRIVEN_BY_A_TEST: &[&str] = &["zsh", "bash", "nu", "sh"];

        for (id, .., level, _) in KNOWN_SHELLS {
            let claimed = *level == IntegrationLevel::Observed;
            let driven = DRIVEN_BY_A_TEST.contains(id);
            assert_eq!(
                claimed, driven,
                "{id} is Observed={claimed} but driven by a test={driven}; add the test or drop \
                 the level"
            );
        }
    }

    #[test]
    fn no_shell_promises_a_git_branch_no_hook_reports_by_default() {
        // Branch reporting is opt-in in all three hooks that have it — `tervin.zsh`,
        // `tervin.bash` and `tervin.fish` each return early unless
        // `TERVIN_REPORT_GIT` is `1` — and nothing in Tervin exports that variable.
        // So no Block from any shell carries a branch.
        //
        // Four notes promised one anyway, and the promise did more damage than a
        // stray sentence: the *absence* of that always-absent field was the stated
        // reason nushell and PowerShell were ranked below the rest.
        for (id, .., note) in KNOWN_SHELLS {
            assert!(
                !note.to_ascii_lowercase().contains("branch"),
                "{id} mentions a git branch, which no shell reports by default: {note:?}"
            );
        }
    }

    #[test]
    fn a_shell_outside_the_inherited_path_is_still_discovered() {
        // The launchd case, driven with a real file rather than described. A `.app`
        // opened from Finder gets `/usr/bin:/bin:/usr/sbin:/sbin`, so a shell installed
        // by Homebrew, Nix or a version manager is reachable only through the PATH the
        // login shell builds — and this crate used to search the inherited one plus six
        // hardcoded directories, which covered Homebrew and missed the rest silently.
        use std::os::unix::fs::PermissionsExt;

        let dir = tempfile::tempdir().expect("a temporary directory");
        let fish = dir.path().join("fish");
        std::fs::write(&fish, "#!/bin/sh\n").expect("write the shell");
        std::fs::set_permissions(&fish, std::fs::Permissions::from_mode(0o755))
            .expect("make it executable");

        let found = discover_shells_in(None, &[dir.path().to_path_buf()]);

        assert!(
            found
                .iter()
                .any(|s| s.program == fish.display().to_string()),
            "a shell in a directory only the login PATH names was not discovered: {:?}",
            found.iter().map(|s| &s.program).collect::<Vec<_>>()
        );
    }

    #[test]
    fn shell_discovery_searches_what_every_other_lookup_searches() {
        // Not a restatement of `search_dirs`: the claim is that this crate has no
        // directory list of its own left. The bug it records is one Tervin has already
        // shipped — a report that finds a binary while a launch cannot, and its mirror,
        // a launch that would work while discovery says there is nothing to launch.
        let dirs = tervin_core::binaries::search_dirs();
        let etc_shells = std::fs::read_to_string("/etc/shells").ok();
        let from_the_shared_list = discover_shells_in(etc_shells.as_deref(), &dirs);

        let programs =
            |shells: Vec<ShellProfile>| shells.into_iter().map(|s| s.program).collect::<Vec<_>>();
        assert_eq!(programs(discover_shells()), programs(from_the_shared_list));
    }

    #[test]
    fn no_duplicate_shells_from_overlapping_sources() {
        // /etc/shells and the two search paths overlap heavily: `/bin/zsh` is in the
        // system list and in `/bin`, and both PATHs usually name `/usr/bin`.
        let shells = discover_shells();
        let mut paths: Vec<&str> = shells.iter().map(|s| s.program.as_str()).collect();
        let before = paths.len();
        paths.sort_unstable();
        paths.dedup();
        assert_eq!(before, paths.len(), "duplicate shell entries");
    }

    #[test]
    fn ssh_sessions_force_a_tty() {
        let spec = resolve(
            &SessionKind::Ssh {
                alias: "bastion".to_string(),
            },
            &[],
            None,
        );
        assert_eq!(spec.program, "ssh");
        assert!(spec.args.contains(&"-t".to_string()));
        // Last, because everything after the destination is a command to run there.
        assert_eq!(spec.args.last().map(String::as_str), Some("bastion"));
    }

    #[test]
    fn an_ssh_pane_sends_the_marker_a_remote_hook_reads_and_shows_that_it_does() {
        // Two halves, and each is useless alone: `SendEnv` sends a variable out of
        // `ssh`'s own environment, so the variable has to be in it. They are
        // asserted together because a half-applied version of this fails silently —
        // the remote hook loads nothing and the pane truthfully reports no Blocks,
        // which is indistinguishable from a host that was never set up.
        let spec = resolve(
            &SessionKind::Ssh {
                alias: "prod".to_string(),
            },
            &[],
            None,
        );
        let marker = tervin_core::SSH_INTEGRATION_MARKER;

        assert!(
            spec.args.contains(&format!("SendEnv={marker}")),
            "the marker is never sent: {:?}",
            spec.args
        );
        assert!(
            spec.env.contains(&(marker.to_string(), "1".to_string())),
            "`ssh` has nothing to send: {:?}",
            spec.env
        );

        // And it is on the command line rather than hidden beside it, so the
        // Connections preview — which renders exactly program plus args — cannot
        // show one command while another runs.
        let previewed = std::iter::once(spec.program.clone())
            .chain(spec.args.iter().cloned())
            .collect::<Vec<_>>()
            .join(" ");
        assert_eq!(previewed, format!("ssh -t -o SendEnv={marker} prod"));
    }

    #[test]
    fn nothing_but_the_marker_is_sent_to_a_host() {
        // The standing rule, at the one place a variable of the user's could be
        // added by a well-meaning edit: `SendEnv` is a list, and each name on it is
        // something Tervin decided to disclose to a machine somewhere else.
        let spec = resolve(
            &SessionKind::Ssh {
                alias: "prod".to_string(),
            },
            &[],
            None,
        );
        let sent: Vec<&String> = spec
            .args
            .iter()
            .filter(|a| a.starts_with("SendEnv="))
            .collect();
        assert_eq!(
            sent,
            vec![&format!("SendEnv={}", tervin_core::SSH_INTEGRATION_MARKER)],
            "a remote host is being told more than that this is Tervin"
        );
        assert_eq!(spec.env.len(), 1, "an ssh pane carries {:?}", spec.env);
    }

    #[test]
    fn tmux_attach_creates_the_session_if_it_is_gone() {
        // Between listing and attaching a session can disappear; `-A` avoids the
        // race rather than erroring.
        let spec = MultiplexerSession {
            program: MultiplexerKind::Tmux,
            name: "work".to_string(),
            detail: None,
            attached: false,
        }
        .to_launch();
        assert_eq!(spec.program, "tmux");
        assert!(spec.args.contains(&"-A".to_string()));
        assert!(spec.args.contains(&"work".to_string()));
    }

    #[test]
    fn zellij_attach_creates_the_session_if_it_is_gone() {
        let spec = MultiplexerSession {
            program: MultiplexerKind::Zellij,
            name: "dev".to_string(),
            detail: None,
            attached: false,
        }
        .to_launch();
        assert_eq!(spec.program, "zellij");
        // The exact vector, not "`--create` is in there somewhere", because the window
        // reads this argv back positionally: `zellijSessionOf` in `ui/src/lib/store.ts`
        // takes `args[0] == "attach"` and `args[1]` as the session name, and it refuses
        // anything starting with `-` rather than calling a flag a session. Reordering
        // this to `["attach", "--create", "dev"]` would leave a `contains` assertion
        // green and silently remove every zellij row from the command palette, while the
        // capability note went on naming four actions nothing offered any more.
        assert_eq!(spec.args, vec!["attach", "dev", "--create"]);
    }

    #[test]
    fn serial_launch_names_a_program_that_can_actually_be_spawned() {
        let spec = serial_launch("/dev/cu.usbserial-1420", 115200);

        // **Returns early where no serial program is installed**, which is the testing
        // standard's rule and not a weakening of the claim: "a contributor without `vim`
        // installed should not see a red suite". `serial_launch` falls back to naming a
        // program it could not resolve, and on a machine with neither `screen` nor
        // `picocom` — a stock Ubuntu container, for instance — that bare name is the
        // honest answer rather than a defect. The claim below is about what happens when
        // one *is* found, so there is nothing to assert when none is.
        if !PathBuf::from(&spec.program).is_absolute() {
            eprintln!(
                "no serial program on this machine ({}); the resolution was not exercised",
                spec.program
            );
            return;
        }

        // Resolved, not just named. A bare `picocom` passed the old assertion and
        // then failed to spawn under a launchd PATH, which is the machine this is
        // for: found by the lookup, missing at the spawn.
        let program = PathBuf::from(&spec.program);
        assert!(
            program.is_absolute(),
            "the spawn needs a path, not a name: {}",
            spec.program
        );
        assert!(program.is_file(), "{} does not exist", spec.program);
        assert!(matches!(
            program.file_name().and_then(|n| n.to_str()),
            Some("screen" | "picocom")
        ));

        assert!(spec.args.iter().any(|a| a.contains("usbserial")));
        assert!(spec.args.iter().any(|a| a == "115200"));
        assert!(spec.description.contains("115200"));
        // The description names the program that was chosen, so a fallback to
        // `screen` is visible rather than silent.
        assert!(spec
            .description
            .contains(program.file_name().and_then(|n| n.to_str()).unwrap()));
    }

    #[test]
    fn a_binary_only_the_login_shell_can_see_is_still_found_here() {
        // The bug this crate escaped by carrying `EXTRA_SHELL_DIRS`: its own `which`
        // read `PATH` alone, so under launchd's four directories a Homebrew `tmux`
        // or `picocom` did not exist as far as Tervin was concerned. Sharing
        // `tervin-core`'s resolution is what closes that, and this is the assertion
        // that it is actually shared rather than reimplemented next door.
        assert_eq!(
            which("sh").as_deref(),
            tervin_core::binaries::locate("sh").path(),
            "session-manager must answer `where is this` the same way the rest of Tervin does"
        );
        assert_eq!(which("tervin-definitely-absent-binary"), None);
    }

    #[test]
    fn serial_enumeration_never_lists_blocking_tty_nodes() {
        // Opening /dev/tty.* blocks until carrier detect, which would hang a pane.
        for device in list_serial_devices() {
            assert!(
                !device.path.contains("/tty."),
                "{} would block on open",
                device.path
            );
        }
    }

    #[test]
    fn remote_sessions_are_marked_remote() {
        // The rules engine treats a destructive command differently off-machine.
        assert!(SessionKind::Ssh {
            alias: "prod".into()
        }
        .is_remote());
        assert!(SessionKind::Serial {
            device: "/dev/cu.x".into(),
            baud: 9600
        }
        .is_remote());
        assert!(!SessionKind::Shell {
            profile_id: "zsh".into()
        }
        .is_remote());
    }

    #[test]
    fn session_labels_are_short_enough_for_a_tab() {
        let cases = [
            SessionKind::Ssh {
                alias: "bastion".into(),
            },
            SessionKind::Serial {
                device: "/dev/cu.usbserial-1420".into(),
                baud: 9600,
            },
            SessionKind::Command {
                program: "/opt/homebrew/bin/aider".into(),
                args: vec!["--model".into()],
            },
        ];
        for kind in cases {
            let label = kind.label();
            assert!(!label.is_empty());
            assert!(!label.contains('/'), "{label} still contains a path");
        }
    }

    #[test]
    fn an_unknown_shell_profile_falls_back_rather_than_failing() {
        let spec = resolve(
            &SessionKind::Shell {
                profile_id: "does-not-exist".to_string(),
            },
            &[],
            Some("/tmp".to_string()),
        );
        assert!(!spec.program.is_empty());
        assert_eq!(spec.cwd.as_deref(), Some("/tmp"));
    }

    /// Every variant, so a kind added later has to appear here to compile past
    /// the exhaustive match below.
    fn every_kind() -> Vec<SessionKind> {
        vec![
            SessionKind::Shell {
                profile_id: "zsh".into(),
            },
            SessionKind::Ssh {
                alias: "prod".into(),
            },
            SessionKind::Multiplexer {
                program: MultiplexerKind::Tmux,
                session: "work".into(),
            },
            SessionKind::Serial {
                device: "/dev/cu.usbserial".into(),
                baud: 115200,
            },
            SessionKind::Wsl {
                distribution: "Ubuntu".into(),
            },
            SessionKind::Command {
                program: "/usr/bin/aider".into(),
                args: vec![],
            },
        ]
    }

    #[test]
    fn a_kind_that_says_it_honours_a_directory_passes_it_on() {
        // `honours_cwd` is what stops a saved connection carrying a directory
        // nothing applies, so it has to agree with the function that actually
        // builds the command rather than with a list someone kept in step by hand.
        for kind in every_kind() {
            let spec = resolve(&kind, &[], Some("/tmp/somewhere".to_string()));
            assert_eq!(
                kind.honours_cwd(),
                spec.cwd.as_deref() == Some("/tmp/somewhere"),
                "{kind:?} says honours_cwd() == {} but resolve produced cwd {:?}",
                kind.honours_cwd(),
                spec.cwd
            );
        }
        // And the list is not vacuously true in either direction.
        assert!(every_kind().iter().any(SessionKind::honours_cwd));
        assert!(every_kind().iter().any(|k| !k.honours_cwd()));
    }

    #[test]
    fn a_named_connection_keeps_its_own_label_and_launches_the_alias() {
        // The label is Tervin's and the alias is the config's; conflating them is
        // what makes a rename edit `~/.ssh/config`.
        let profile = ConnectionProfile {
            id: "cp_1".into(),
            label: "Production (eu-west)".into(),
            kind: SessionKind::Ssh {
                alias: "prod".into(),
            },
            cwd: None,
        };
        assert_eq!(profile.problem(), None);

        let spec = profile.to_launch(&[]);
        assert_eq!(spec.program, "ssh");
        assert_eq!(
            spec.args,
            vec![
                "-t".to_string(),
                "-o".to_string(),
                format!("SendEnv={}", tervin_core::SSH_INTEGRATION_MARKER),
                "prod".to_string(),
            ]
        );
        // The name never reaches the command line: `ssh` would look it up as a host.
        assert!(
            !spec.args.iter().any(|a| a.contains("Production")),
            "the label leaked into the command: {spec:?}"
        );
    }

    #[test]
    fn a_saved_connection_never_carries_a_host_user_or_port_of_its_own() {
        // Copying them out of the config at save time is the bug this shape exists
        // to prevent: `ssh` re-reads the same file, and a `Match` block applying
        // later makes the copy point somewhere else entirely.
        let json = serde_json::to_string(&ConnectionProfile {
            id: "cp_1".into(),
            label: "Production".into(),
            kind: SessionKind::Ssh {
                alias: "prod".into(),
            },
            cwd: None,
        })
        .expect("a profile serialises");
        for field in ["hostname", "\"user\"", "\"port\"", "identity"] {
            assert!(
                !json.contains(field),
                "a saved connection must not record {field}: {json}"
            );
        }
    }

    #[test]
    fn a_directory_cannot_be_saved_on_a_connection_that_would_ignore_it() {
        let profile = ConnectionProfile {
            id: "cp_1".into(),
            label: "Production".into(),
            kind: SessionKind::Ssh {
                alias: "prod".into(),
            },
            cwd: Some("/Users/me/work".into()),
        };
        let problem = profile
            .problem()
            .expect("a directory ssh cannot apply must be refused, not stored");
        // Says what to do, not only that something is wrong.
        assert!(problem.contains("Save it without one"), "{problem}");
        assert!(problem.contains("prod"), "{problem}");
    }

    #[test]
    fn a_connection_with_no_name_is_refused_rather_than_saved_blank() {
        let profile = ConnectionProfile {
            id: "cp_1".into(),
            label: "   ".into(),
            kind: SessionKind::Shell {
                profile_id: "zsh".into(),
            },
            cwd: None,
        };
        let problem = profile.problem().expect("a blank name is refused");
        assert!(problem.contains("name"), "{problem}");
    }

    #[test]
    fn a_local_connection_starts_in_the_directory_it_was_saved_with() {
        let profile = ConnectionProfile {
            id: "cp_2".into(),
            label: "API service".into(),
            kind: SessionKind::Shell {
                profile_id: "zsh".into(),
            },
            cwd: Some("/Users/me/work/api".into()),
        };
        assert_eq!(profile.problem(), None);
        assert_eq!(
            profile.to_launch(&[]).cwd.as_deref(),
            Some("/Users/me/work/api")
        );
    }

    #[test]
    fn wsl_is_empty_off_windows() {
        if !cfg!(windows) {
            assert!(list_wsl_distributions().is_empty());
        }
    }

    #[test]
    fn discovery_does_not_error_on_a_bare_machine() {
        // Missing tmux, zellij, serial devices, and ssh config are all normal.
        let connections = Connections::discover();
        assert!(!connections.shells.is_empty());
    }
}
