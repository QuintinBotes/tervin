//! Which machine this build is for, and what it is honest to claim there.
//!
//! Tervin compiles for any Unix and is exercised on exactly one platform. That gap is the
//! whole reason this module exists: *"should work on Linux" is not a claim, it is a
//! guess*, and a product whose one promise is that it never claims a capability it does
//! not have cannot make an exception for the largest claim of all.
//!
//! ## Compiling is not running
//!
//! The distinction every row here turns on. A pseudo-terminal layer with no
//! macOS-specific assumptions will very likely work on Linux, and *very likely* is not
//! what [`CapabilityLevel::Supported`] means anywhere else in this codebase — it means
//! something was observed working. So on a platform nobody has run, nothing reaches
//! `Supported`, however confident the code is. [`Support::exercised`] is the field that
//! decides, and it is a fact about people rather than about code.
//!
//! That is deliberately uncomfortable to change. Flipping a platform to exercised is a
//! claim somebody is making, in a commit, with their name on it.
//!
//! ## Why this is in `tervin-core`
//!
//! Because the answer is needed by things that cannot see each other: the window decides
//! what a close button means, the settings surface lists what is available, and
//! [`ControlSocket`] chooses between a Unix socket and a named pipe. Three copies of
//! "which platform is this" would be three places to disagree, and the interesting
//! disagreements are exactly the ones nobody notices — a build that believes it is on
//! Linux for the purpose of one decision and on "not macOS" for another.
//!
//! ## The three seams
//!
//! The table below is what a *reader* is told. [`Pty`], [`ControlSocket`] and
//! [`Biometrics`] are the same three answers written as the shape a *port* has to fill,
//! and [`PlatformCapabilities`] is the pair of them held together: the three levels,
//! taken from the same functions the rows are built from, so the trait a contributor
//! implements and the row a user reads cannot drift apart.
//!
//! They are three rather than seven because they are the three the rest of the codebase
//! cannot route around. A window close, a notification, a multiplexer and a shell hook
//! all degrade to something Tervin can say plainly and still be a terminal; a pane with
//! no pseudo-terminal is not a terminal at all, a control socket with the wrong access
//! control is a security claim rather than a missing feature, and a biometric gate that
//! cannot ask must refuse rather than pass. The other four rows stay rows.
//!
//! **A trait is structure and never a claim.** Nothing in this module upgrades a level
//! because a trait exists to be implemented, and [`Platform::exercised`] is untouched by
//! any of it: writing down the shape of a Windows pseudo-terminal is not the same as
//! having one, and neither is compiling on Linux.

use crate::capability::CapabilityLevel;
use serde::Serialize;

pub mod biometrics;
pub mod control_socket;
pub mod pty;

pub use biometrics::Biometrics;
pub use control_socket::ControlSocket;
pub use pty::Pty;

/// The machine a build is for.
///
/// Four arms rather than a boolean, because "not macOS" is not a platform and the two
/// places that used to ask it that way wanted different things: a close button wants to
/// know whether the Dock exists, and a socket wants to know whether it is a Unix socket
/// or a named pipe. `Other` keeps the answer honest on anything not named here rather
/// than rounding it to the nearest one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Platform {
    Macos,
    Linux,
    Windows,
    /// Anything else, carrying `std::env::consts::OS`.
    Other(&'static str),
}

impl Platform {
    /// The platform this build was compiled for.
    ///
    /// A constant folded at compile time rather than a runtime check, because it cannot
    /// change while the process runs and because the arms then differ in one place
    /// instead of once per caller.
    pub const fn host() -> Self {
        #[cfg(target_os = "macos")]
        {
            Self::Macos
        }
        #[cfg(target_os = "linux")]
        {
            Self::Linux
        }
        #[cfg(target_os = "windows")]
        {
            Self::Windows
        }
        #[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
        {
            Self::Other(std::env::consts::OS)
        }
    }

    /// What to call it in a sentence a person reads.
    pub fn name(self) -> &'static str {
        match self {
            Self::Macos => "macOS",
            Self::Linux => "Linux",
            Self::Windows => "Windows",
            Self::Other(os) => os,
        }
    }

    /// Whether anybody has actually run Tervin here.
    ///
    /// **The one field in this module that is about people rather than code**, and the
    /// only thing that lets a row reach `Supported`. macOS alone, and it stays that way
    /// until somebody who has run Tervin on another platform changes it — which is a
    /// claim, in a commit, with a name on it, rather than a consequence of the code
    /// compiling.
    pub fn exercised(self) -> bool {
        matches!(self, Self::Macos)
    }
}

/// One thing Tervin does, and what this platform makes of it.
#[derive(Debug, Clone, Serialize)]
pub struct Row {
    /// Stable across releases: it is the row's key, and a renamed label must not silently
    /// become a different row.
    pub id: &'static str,
    pub label: &'static str,
    pub level: CapabilityLevel,
}

/// What this build can honestly say about the platform it was compiled for.
#[derive(Debug, Clone, Serialize)]
pub struct Support {
    pub platform: &'static str,
    /// Whether anybody has run Tervin here. See [`Platform::exercised`].
    pub exercised: bool,
    /// Said once, above the rows, when nobody has.
    pub caveat: Option<String>,
    pub rows: Vec<Row>,
}

/// A capability that is present and observed, or present and merely compiled.
///
/// **The function this whole module is for.** `built` is what the code does; `platform`
/// decides whether anybody has seen it do it. On an unexercised platform the answer is
/// `Partial` with a note naming the gap, never `Supported` — and that is true even where
/// the implementation is plainly portable, because "plainly portable" is a prediction.
fn observed(platform: Platform, built: &'static str) -> CapabilityLevel {
    if platform.exercised() {
        CapabilityLevel::Supported
    } else {
        CapabilityLevel::partial(format!(
            "{built} Nothing has been run on {}, so this is what the code does rather \
             than something anybody has watched work.",
            platform.name()
        ))
    }
}

/// What this platform makes of [`Pty`].
///
/// Written as a function rather than inline in the table because it is read twice — once
/// by the row a person sees and once by [`PlatformCapabilities`], which is what a caller
/// holding an implementation asks. Two copies of this sentence would be two places for
/// the answer to change, and the one that stayed behind would be the one on screen.
fn pty_level(platform: Platform) -> CapabilityLevel {
    match platform {
        Platform::Windows => CapabilityLevel::unsupported(
            "Windows has no pseudo-terminal; the equivalent is ConPTY, and nothing in \
             this build opens one. Every pane depends on this, so the application does \
             not start here.",
        ),
        // Observed on macOS: `a_real_shell_receives_input_and_returns_output`
        // (terminal-core/tests/pty_roundtrip.rs) drives a real zsh over a PTY.
        other => observed(
            other,
            "Tervin opens a real pseudo-terminal through portable-pty and owns the read \
             side itself.",
        ),
    }
}

/// What this platform makes of [`ControlSocket`]. See [`pty_level`] for why it is a
/// function.
fn control_socket_level(platform: Platform) -> CapabilityLevel {
    match platform {
        Platform::Windows => CapabilityLevel::unsupported(
            "The socket is a Unix domain socket with its directory at 0700 and the \
             socket at 0600, and those permissions are the whole of its access control. \
             The Windows equivalent is a named pipe with a security descriptor, which is \
             a different object with a different failure mode; guessing at the \
             translation would be guessing about who can connect. The Claude Code hook \
             uses the same socket, so the gate goes with it.",
        ),
        // Observed on macOS: `the_control_socket_is_owner_only_in_an_owner_only_directory`
        // (tervin-app/tests/external_control.rs).
        other => observed(
            other,
            "A Unix domain socket, off by default, with its directory at 0700 and the \
             socket at 0600.",
        ),
    }
}

/// What this platform makes of [`Biometrics`]. See [`pty_level`] for why it is a
/// function.
fn biometrics_level(platform: Platform) -> CapabilityLevel {
    match platform {
        // Not `observed`: running on macOS is not seeing the prompt, and `touch_id_row` in
        // tervin-app's macos.rs says the same of this Mac's own row.
        Platform::Macos => CapabilityLevel::partial(
            "Touch ID, through LocalAuthentication, in front of High and Critical approvals \
             when the setting asks for it. A decision that is not confirmed resolves nothing: \
             the action does not run, no audit row is written, and the request stays waiting. \
             What no test can see is the prompt itself, because a fingerprint needs a finger, \
             and nobody has watched one appear by hand.",
        ),
        Platform::Windows => CapabilityLevel::unsupported(
            "Touch ID is macOS. The Windows equivalent is Windows Hello through \
             UserConsentVerifier, and nothing in this build calls it. Approvals are \
             answered in the sheet, which is where they are answered on macOS with the \
             setting off.",
        ),
        _ => CapabilityLevel::unsupported(
            "Touch ID is macOS, and there is no equivalent Tervin uses here. Approvals \
             are answered in the sheet, which is where they are answered on macOS with \
             the setting off.",
        ),
    }
}

/// What draws the window, and the one thing about it a platform has to be told.
///
/// Not a seam and deliberately not a trait: nothing in Tervin talks to the webview
/// directly, which is Tauri's to own. It is a row because the Linux answer is a decision
/// Tervin takes on the user's behalf at startup, and a decision taken silently about how
/// the window is drawn is exactly the kind of thing the capability table exists to state
/// out loud.
fn webview_rendering_level(platform: Platform) -> CapabilityLevel {
    match platform {
        // Observed on macOS: every journey in tests/e2e drives the real window.
        Platform::Macos => observed(
            platform,
            "The window is a WKWebView and Tervin configures nothing about how it draws.",
        ),
        Platform::Windows => CapabilityLevel::unsupported(
            "The application does not start here (see the pseudo-terminal row), so \
             nothing draws a window to have a renderer at all. WebView2 is what Tauri \
             would use, and it has none of the question below.",
        ),
        // Linux and anything else that is neither: the webview is WebKitGTK, so the
        // sentence is the same and `observed` is what appends the platform's own name.
        other => observed(
            other,
            "The window is WebKitGTK. Its DMA-BUF renderer draws nothing at all (a blank \
             window rather than a slow one) on a machine running NVIDIA's proprietary \
             driver, so at startup Tervin looks for that driver's own files under /proc \
             and /sys and sets WEBKIT_DISABLE_DMABUF_RENDERER=1 when it finds one. A value \
             you set yourself is never overwritten, in either direction.",
        ),
    }
}

/// The three seams, at the level this platform can honestly claim for each.
///
/// The value a port is written against. `support_on` is a table for a reader and grows a
/// row whenever something is worth saying; this is the fixed set of things that have to
/// exist for Tervin to run at all, and it does not grow without a trait growing with it.
///
/// Every field comes from the same function the matching row does, so this is not a
/// second opinion about the platform — it is the same answer, addressed by name instead
/// of by string lookup. A lookup would have needed a failure arm for a renamed id, and
/// the only honest thing to put in that arm is a level nobody asked for.
#[derive(Debug, Clone, Serialize)]
pub struct PlatformCapabilities {
    pub platform: &'static str,
    /// Whether anybody has run Tervin here. See [`Platform::exercised`].
    pub exercised: bool,
    /// [`Pty`]: a pane, or nothing that can be called one.
    pub pty: CapabilityLevel,
    /// [`ControlSocket`]: `tervin ctl` and the Claude Code hook.
    pub control_socket: CapabilityLevel,
    /// [`Biometrics`]: the prompt in front of a High or Critical approval.
    pub biometrics: CapabilityLevel,
}

impl PlatformCapabilities {
    /// What `platform` provides, taking the platform for the reason [`support_on`] does.
    pub fn for_platform(platform: Platform) -> Self {
        Self {
            platform: platform.name(),
            exercised: platform.exercised(),
            pty: pty_level(platform),
            control_socket: control_socket_level(platform),
            biometrics: biometrics_level(platform),
        }
    }

    /// What the platform this build was compiled for provides.
    pub fn host() -> Self {
        Self::for_platform(Platform::host())
    }
}

/// What Tervin does on `platform`, row by row.
///
/// Takes the platform rather than reading it, so the answer for a machine nobody has is
/// exercised by the suite on the machine this is developed on. A `#[cfg]` arm that can
/// only be reached from the platform it describes is an arm that only ever gets read.
pub fn support_on(platform: Platform) -> Support {
    let mut rows = vec![
        Row {
            id: "pty",
            label: "Pseudo-terminals",
            level: pty_level(platform),
        },
        Row {
            id: "control_socket",
            label: "External control socket",
            level: control_socket_level(platform),
        },
        Row {
            id: "biometric_confirmation",
            label: "Biometric confirmation before a high-risk approval",
            level: biometrics_level(platform),
        },
        Row {
            id: "notifications",
            label: "System notifications",
            level: match platform {
                Platform::Macos => CapabilityLevel::partial(
                    "Posted through Notification Center from the built application only; a \
                     process with no bundle has no notification centre to post to. Whether \
                     a banner then appears is the user's Focus and per-app settings, which \
                     Tervin does not read.",
                ),
                _ => CapabilityLevel::unsupported(
                    "Notification Center is macOS. Nothing here posts a desktop \
                     notification, and the switches in Settings still record what you \
                     want so that a build which can post one honours it.",
                ),
            },
        },
        Row {
            id: "window_close",
            label: "Closing the window puts Tervin away",
            level: match platform {
                Platform::Macos => CapabilityLevel::partial(
                    "The red button hides the window and the process keeps running, which \
                     is what a Mac application does and what keeps the shells in a \
                     window's panes alive. A close request reaches an application from the \
                     window server and no test binary has one, so the rule is held by \
                     `closing_the_only_window_on_macos_puts_tervin_away_rather_than_ending_it` \
                     and the button itself is a manual check.",
                ),
                other => CapabilityLevel::unsupported(format!(
                    "Closing the last window ends the application on {}, which is the \
                     convention there: without a Dock tile, a process still running after \
                     its only window went away is one the user cannot see and did not ask \
                     for.",
                    other.name()
                )),
            },
        },
        Row {
            id: "terminal_multiplexers",
            label: "tmux control mode",
            level: match platform {
                Platform::Windows => CapabilityLevel::unsupported(
                    "tmux does not run natively on Windows. Under WSL it works as it does \
                     on any Unix, and that is the full-fidelity path rather than a \
                     workaround.",
                ),
                // Observed on macOS: `an_attach_round_trips_the_sessions_windows_and_panes`
                // (session-manager/tests/tmux_control.rs), against tmux 3.7c.
                other => observed(other, "Tervin speaks tmux control mode."),
            },
        },
        Row {
            id: "shell_integration",
            label: "Shell integration",
            level: match platform {
                Platform::Windows => CapabilityLevel::partial(
                    "The zsh, bash and fish hooks are Unix shells' and reach a Windows \
                     machine only under WSL. The PowerShell hook is written and has not \
                     been run there. Without a hook a pane still works and stops forming \
                     Blocks, which Tervin says rather than hides.",
                ),
                // Not `observed`: real_shells.rs drives zsh and bash, and its fish and
                // PowerShell tests return early where those shells are absent (spec 037 T075).
                Platform::Macos => CapabilityLevel::partial(
                    "zsh, bash, fish and PowerShell hooks, injected automatically, with OSC \
                     133 marks and Tervin's own command metadata. The zsh and bash hooks are \
                     observed on a real pseudo-terminal; the fish and PowerShell hooks were \
                     each seen reporting a command once, by hand, and no regular test run does.",
                ),
                other => observed(
                    other,
                    "zsh, bash, fish and PowerShell hooks, injected automatically, with \
                     OSC 133 marks and Tervin's own command metadata.",
                ),
            },
        },
        Row {
            id: "webview_rendering",
            label: "What draws the window",
            level: webview_rendering_level(platform),
        },
    ];

    // Sorted by id so two readings of the same platform cannot come back in different
    // orders — a surface drawing this list would otherwise reorder itself between reads.
    rows.sort_by_key(|r| r.id);

    Support {
        platform: platform.name(),
        exercised: platform.exercised(),
        caveat: if platform.exercised() {
            None
        } else {
            Some(format!(
                "Nothing has been run on {}. Everything below is what the code does, not \
                 what anybody has watched it do. Treat a working feature as a pleasant \
                 surprise rather than as a promise.",
                platform.name()
            ))
        },
        rows,
    }
}

/// What Tervin does on the platform this build is for.
pub fn support() -> Support {
    support_on(Platform::host())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row<'a>(support: &'a Support, id: &str) -> &'a Row {
        support
            .rows
            .iter()
            .find(|r| r.id == id)
            .unwrap_or_else(|| panic!("no row `{id}`"))
    }

    #[test]
    fn nothing_reaches_supported_on_a_platform_nobody_has_run() {
        // The claim the module exists for. A pseudo-terminal layer with no
        // macOS-specific assumptions will very likely work on Linux, and "very likely" is
        // not what Supported means anywhere else in this codebase.
        let linux = support_on(Platform::Linux);
        assert!(!linux.exercised);
        for row in &linux.rows {
            assert!(
                !matches!(row.level, CapabilityLevel::Supported),
                "`{}` claims to be supported on a platform nobody has run",
                row.id
            );
        }
        assert!(
            linux.caveat.is_some(),
            "an unexercised platform said nothing"
        );
    }

    #[test]
    fn the_platform_that_has_been_run_can_claim_what_it_has_observed() {
        // The other half. A table where nothing is ever Supported is not honest either —
        // it is a table nobody reads, and the levels stop meaning anything.
        let macos = support_on(Platform::Macos);
        assert!(macos.exercised);
        assert!(macos.caveat.is_none());
        assert!(matches!(
            row(&macos, "pty").level,
            CapabilityLevel::Supported
        ));
    }

    #[test]
    fn a_capability_that_is_absent_for_a_platform_reason_says_which_reason() {
        // Not "unsupported on Windows", which is a verdict. A reader needs the thing that
        // is missing and what stands in for it.
        let windows = support_on(Platform::Windows);
        let CapabilityLevel::Unsupported { reason } = &row(&windows, "control_socket").level else {
            panic!("the control socket claims to work on Windows");
        };
        assert!(reason.contains("named pipe"), "{reason}");
        // And the consequence a reader would not work out for themselves: the gate rides
        // on the same socket.
        assert!(reason.contains("hook"), "{reason}");
    }

    #[test]
    fn the_absence_that_stops_the_application_starting_says_so() {
        // A pane is the product. An absent pseudo-terminal is not one missing feature
        // among several, and a row that read like the others would bury that.
        let windows = support_on(Platform::Windows);
        let CapabilityLevel::Unsupported { reason } = &row(&windows, "pty").level else {
            panic!("Windows claims pseudo-terminals");
        };
        assert!(reason.contains("ConPTY"));
        assert!(reason.contains("does not start"), "{reason}");
    }

    #[test]
    fn every_absence_says_why_and_every_caveat_says_what() {
        // The same rule `capability_surface.rs` holds the agent adapters to, applied to
        // platforms. `CapabilityLevel::unsupported("")` compiles; this is what does not.
        for platform in [
            Platform::Macos,
            Platform::Linux,
            Platform::Windows,
            Platform::Other("freebsd"),
        ] {
            for row in &support_on(platform).rows {
                match &row.level {
                    CapabilityLevel::Unsupported { reason } => assert!(
                        reason.len() > 40,
                        "`{}` on {} states an absence in {} characters",
                        row.id,
                        platform.name(),
                        reason.len()
                    ),
                    CapabilityLevel::Partial { note } => assert!(
                        note.len() > 40,
                        "`{}` on {} claims a partial capability in {} characters",
                        row.id,
                        platform.name(),
                        note.len()
                    ),
                    _ => {}
                }
            }
        }
    }

    #[test]
    fn an_unnamed_platform_is_answered_rather_than_rounded_to_the_nearest_one() {
        // FreeBSD is a Unix and much of this would work there. Reporting it as Linux
        // would be a claim about a machine nobody has, and reporting it as Windows would
        // be worse.
        let other = support_on(Platform::Other("freebsd"));
        assert_eq!(other.platform, "freebsd");
        assert!(!other.exercised);
        // It is a Unix, so it is not told the pseudo-terminal is missing — it is told
        // nobody has watched it work.
        assert!(matches!(
            row(&other, "pty").level,
            CapabilityLevel::Partial { .. }
        ));
    }

    #[test]
    fn the_rows_come_back_in_the_same_order_every_time() {
        // A surface drawing this would otherwise reorder itself between reads.
        let first: Vec<&str> = support_on(Platform::Linux)
            .rows
            .iter()
            .map(|r| r.id)
            .collect();
        let second: Vec<&str> = support_on(Platform::Linux)
            .rows
            .iter()
            .map(|r| r.id)
            .collect();
        assert_eq!(first, second);
        let mut sorted = first.clone();
        sorted.sort();
        assert_eq!(first, sorted);
    }

    #[test]
    fn the_three_seams_say_exactly_what_their_rows_say() {
        // The pairing, not the answers. Both sides call the same three functions today,
        // so what this guards is the edit that inlines one of them back into the table —
        // after which a Windows contributor implementing `Pty` against
        // `PlatformCapabilities` and a user reading the row would be told two different
        // things, and neither would have any way to notice.
        for platform in [
            Platform::Macos,
            Platform::Linux,
            Platform::Windows,
            Platform::Other("freebsd"),
        ] {
            let support = support_on(platform);
            let seams = PlatformCapabilities::for_platform(platform);
            assert_eq!(seams.platform, support.platform);
            assert_eq!(seams.exercised, support.exercised);
            assert_eq!(seams.pty, row(&support, "pty").level);
            assert_eq!(seams.control_socket, row(&support, "control_socket").level);
            assert_eq!(
                seams.biometrics,
                row(&support, "biometric_confirmation").level
            );
        }
    }

    #[test]
    fn writing_the_traits_down_did_not_upgrade_a_single_claim() {
        // The failure this whole module is arranged against, in the form this change
        // could have produced it: three traits are a description of what a port has to
        // fill in, and a description of Windows is not a Windows. Every seam on a
        // platform nobody has run is still short of Supported, and `exercised` is still
        // macOS alone.
        for platform in [
            Platform::Linux,
            Platform::Windows,
            Platform::Other("freebsd"),
        ] {
            let seams = PlatformCapabilities::for_platform(platform);
            assert!(
                !seams.exercised,
                "{} claims to be exercised",
                seams.platform
            );
            for (seam, level) in [
                ("pty", &seams.pty),
                ("control_socket", &seams.control_socket),
                ("biometrics", &seams.biometrics),
            ] {
                assert!(
                    !matches!(level, CapabilityLevel::Supported),
                    "`{seam}` claims to be supported on {}",
                    seams.platform
                );
            }
        }
    }

    #[test]
    fn this_build_reports_the_platform_it_was_compiled_for() {
        // The one row that is about this process rather than about a hypothetical.
        let here = support();
        assert_eq!(here.platform, Platform::host().name());
        #[cfg(target_os = "macos")]
        assert!(here.exercised);
    }
}
