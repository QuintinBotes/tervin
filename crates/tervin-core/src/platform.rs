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
//! what a close button means, the settings surface lists what is available, and a future
//! `ControlSocket` chooses between a Unix socket and a named pipe. Three copies of "which
//! platform is this" would be three places to disagree, and the interesting disagreements
//! are exactly the ones nobody notices — a build that believes it is on Linux for the
//! purpose of one decision and on "not macOS" for another.

use crate::capability::CapabilityLevel;
use serde::Serialize;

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
            level: match platform {
                Platform::Windows => CapabilityLevel::unsupported(
                    "Windows has no pseudo-terminal; the equivalent is ConPTY, and nothing \
                     in this build opens one. Every pane depends on this, so the \
                     application does not start here.",
                ),
                other => observed(
                    other,
                    "Tervin opens a real pseudo-terminal through portable-pty and owns the \
                     read side itself.",
                ),
            },
        },
        Row {
            id: "control_socket",
            label: "External control socket",
            level: match platform {
                Platform::Windows => CapabilityLevel::unsupported(
                    "The socket is a Unix domain socket with its directory at 0700 and the \
                     socket at 0600, and those permissions are the whole of its access \
                     control. The Windows equivalent is a named pipe with a security \
                     descriptor, which is a different object with a different failure \
                     mode; guessing at the translation would be guessing about who can \
                     connect. The Claude Code hook uses the same socket, so the gate goes \
                     with it.",
                ),
                other => observed(
                    other,
                    "A Unix domain socket, off by default, with its directory at 0700 and \
                     the socket at 0600.",
                ),
            },
        },
        Row {
            id: "biometric_confirmation",
            label: "Biometric confirmation before a high-risk approval",
            level: match platform {
                Platform::Macos => observed(
                    platform,
                    "Touch ID, through LocalAuthentication, in front of High and Critical \
                     approvals when the setting asks for it.",
                ),
                Platform::Windows => CapabilityLevel::unsupported(
                    "Touch ID is macOS. The Windows equivalent is Windows Hello through \
                     UserConsentVerifier, and nothing in this build calls it. Approvals \
                     are answered in the sheet, which is where they are answered on macOS \
                     with the setting off.",
                ),
                _ => CapabilityLevel::unsupported(
                    "Touch ID is macOS, and there is no equivalent Tervin uses here. \
                     Approvals are answered in the sheet, which is where they are answered \
                     on macOS with the setting off.",
                ),
            },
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
            label: "tmux control mode and zellij",
            level: match platform {
                Platform::Windows => CapabilityLevel::unsupported(
                    "Neither runs natively on Windows. Under WSL both work as they do on \
                     any Unix, and that is the full-fidelity path rather than a \
                     workaround.",
                ),
                other => observed(
                    other,
                    "Tervin speaks tmux control mode, lists and attaches zellij sessions, \
                     and imports a zellij layout.",
                ),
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
                other => observed(
                    other,
                    "zsh, bash, fish and PowerShell hooks, injected automatically, with \
                     OSC 133 marks and Tervin's own command metadata.",
                ),
            },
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
                 what anybody has watched it do — and the difference is the only reason \
                 this page exists. Treat a working feature as a pleasant surprise rather \
                 than as a promise.",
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
    fn this_build_reports_the_platform_it_was_compiled_for() {
        // The one row that is about this process rather than about a hypothetical.
        let here = support();
        assert_eq!(here.platform, Platform::host().name());
        #[cfg(target_os = "macos")]
        assert!(here.exercised);
    }
}
