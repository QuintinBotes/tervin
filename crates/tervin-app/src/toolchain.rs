//! Which `node` and which `pnpm` this machine has, and which of the three things Tervin
//! may say about each of them.
//!
//! The v3 design draws two versions at the left of the strip under the terminal well —
//! `node v22.11.0`, `pnpm 10.32.1`. Nothing in this tree read either until now, and the
//! band said so by leaving both out: a version drawn from nothing is the shape of claim
//! the honesty rule exists to refuse. This is the source, so the two can be drawn.
//!
//! ## Three sentences, not two
//!
//! A version field can say *this version*, *not installed*, and *Tervin could not check*,
//! and the last two are different claims that a boolean cannot hold apart. That is
//! [`tervin_core::binaries::Located`]'s whole argument, and [`Tool`] is the same argument
//! one step further on, because resolution is only half of what can go wrong here:
//!
//! - `Located::OnPath` and `Located::OnLoginPath` are a program to run. What it prints is
//!   the version, and the second carries the login-shell note with it so the tooltip can
//!   say Tervin's own PATH does not reach this install.
//! - `Located::NotInstalled` is an *observation*: the login shell answered and neither
//!   PATH has it. That becomes [`Tool::NotInstalled`].
//! - `Located::Unproven` is "Tervin could not check", and it becomes [`Tool::Unknown`].
//!   **It is never collapsed into the arm above it.** A login shell that would not answer
//!   is not evidence that `pnpm` is missing, and a band that said "pnpm not installed" on
//!   that evidence would be Tervin's own short PATH worded as the user's mistake — the
//!   bug `binaries` was written to remove, reintroduced one field along.
//! - A fourth state `Located` cannot express: the program is there, it ran, and what came
//!   back is not a version. That is [`Tool::Unknown`] too, with a reason of its own, and
//!   it is why [`looks_like_a_version`] exists rather than the first line of stdout being
//!   taken at face value.
//!
//! ## Whose `node` this is
//!
//! The one Tervin itself resolves, through the one PATH implementation every spawn in this
//! product goes through, **asked from the user's home directory**. A version manager that
//! switches `node` per directory — `nvm`, `fnm`, `asdf`, `volta`, corepack — answers for the
//! directory the *asking* process is in, so without a directory of our own choosing the
//! answer would depend on how the app happened to be launched, and a repository's `.nvmrc`
//! or `packageManager` field would be deciding which program the host executes. Home is the
//! one directory that is the user's, is stable, and is where their own shell would answer.
//!
//! So this is not a claim about what a pane would run, and the interface does not make one:
//! the tooltip names the absolute path the answer came from, which is the thing that
//! distinguishes one install from another.
//!
//! ## What is printed
//!
//! Whatever the program printed, trimmed, and not a number re-formatted from it. `node
//! --version` prints `v22.11.0` and `pnpm --version` prints `10.32.1`; the `v` on one and
//! not the other is the programs' own, and normalising it would be this module inventing a
//! version string rather than reporting one.

use serde::Serialize;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;

/// How long a version query gets before Tervin stops waiting.
///
/// `node --version` is a process start and a `printf`; on an unloaded machine it is tens
/// of milliseconds. The budget is not for that. It is for the shim: `fnm`, `asdf` and
/// `volta` put a launcher on PATH that reads a `.nvmrc` or a `.tool-versions`, and one
/// that has to stat its way up a deep directory tree, or that is being asked for the first
/// time since boot, takes rather longer than the binary it forwards to.
///
/// Five seconds, an eighth of `binaries::LOGIN_PATH_TIMEOUT` and deliberately not shared
/// with it. That one buys the user's whole set of installed agents and is paid once; this
/// buys one line of a status bar, and a person waiting on it is looking at a band that has
/// nothing in it. Over the budget the field says Tervin could not check, which is true and
/// is the state a slow shim should produce — never an absence.
const VERSION_TIMEOUT: Duration = Duration::from_secs(5);

/// The longest a version string may be before it stops being one.
///
/// `node --version` is eight characters and a `pnpm` prerelease with a build tag is around
/// twenty. The bound is not about those: it is about what happens when a program answers
/// `--version` with a usage message, a banner or a stack trace, which is a paragraph that
/// would be drawn into a 28px band. Thirty-two is roomy for every real answer and far
/// short of any prose.
const VERSION_MAX_LEN: usize = 32;

/// The two the design draws, and the only two this command will run.
///
/// A constant rather than a parameter, and that is the security decision rather than a
/// tidiness one. The command behind this takes no arguments, so the webview cannot ask the
/// host to run a program of its choosing and read back what it printed. A third entry here
/// is a deliberate act in Rust with a review attached, which is the right cost for "Tervin
/// will execute this".
const TOOLS: [&str; 2] = ["node", "pnpm"];

/// What Tervin can say about one program on this machine.
///
/// Three arms because there are three sentences, and a shape that could hold a version and
/// a failure at once is a shape in which a surface draws the version and drops the reason.
/// The same argument `system_load::Reading` makes with two.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Tool {
    /// It ran and printed this.
    Version {
        /// Exactly what the program printed, trimmed. `v22.11.0`, `10.32.1`.
        text: String,
        /// Where this came from, for the tooltip: the absolute path, and the login-shell
        /// sentence where Tervin's own PATH does not reach it.
        note: String,
    },
    /// It is on neither PATH and the login shell answered. An observation.
    NotInstalled { reason: String },
    /// Tervin could not check. Never an absence, and never drawn as one.
    Unknown { reason: String },
}

impl Tool {
    /// Whether this answer will not change by asking again.
    ///
    /// A version and an observed absence are settled; "could not check" is not. Only a
    /// settled answer is kept, which is what stops one slow launch freezing a field for
    /// the life of the process — see [`read`].
    fn settled(&self) -> bool {
        matches!(self, Self::Version { .. } | Self::NotInstalled { .. })
    }
}

/// The two versions the strip draws.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Toolchain {
    pub node: Tool,
    pub pnpm: Tool,
}

/// Answers already settled, keyed by the program's name.
///
/// A version is not per-frame data and it is not per-minute data either: it changes when
/// somebody installs a different one, which they do from a shell, in a session this
/// process is not watching. So it is read once and kept, and what invalidates it is
/// restarting Tervin.
///
/// **That contract is written on the interface rather than only here**, in the one place a
/// reader can see it: every settled answer's sentence ends "when Tervin started". A field
/// that describes in the present tense an install replaced twenty minutes ago has stopped
/// being a measurement, and a comment claiming a disclosure the tooltip does not carry is
/// the honesty rule failing one level down.
///
/// **An unsettled answer is not kept**, which is the half that is not obvious. The login
/// shell's PATH is probed once per process and a probe that times out during launch is
/// remembered as a failure — `binaries::retry_login_search_path` exists because that bug
/// shipped. If "could not check" were cached here as well, the user would have two caches
/// to get past and no way to clear either from inside the running app. Instead the next
/// read asks again, which costs a lookup exactly in the state where the last one produced
/// no answer.
static SETTLED: Mutex<Option<HashMap<&'static str, Tool>>> = Mutex::new(None);

/// Read both versions, from the cache where there is one.
///
/// Blocking: it resolves against the login shell's PATH and starts up to two subprocesses.
/// The caller puts it on a blocking pool.
pub fn read() -> Toolchain {
    let [node, pnpm] = TOOLS;
    Toolchain {
        node: cached(node),
        pnpm: cached(pnpm),
    }
}

/// One program's answer, asked for only if the last one was not settled.
fn cached(binary: &'static str) -> Tool {
    // A panicking probe must not turn every later read into a panic of its own: this is a
    // status bar, and a poisoned mutex here would take the band with it.
    {
        let settled = SETTLED.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(found) = settled.as_ref().and_then(|map| map.get(binary)) {
            return found.clone();
        }
    }
    // The lock is deliberately *not* held across the lookup, unlike `binaries`'s own
    // cache. What that one is protecting against is two threads each starting a login
    // shell; by the time this runs, that probe has its own lock and its own answer, and
    // what is left here is at worst `node --version` run twice. A second subprocess is
    // cheaper than a status bar that can block on one.
    let answer = ask(binary);
    {
        let mut settled = SETTLED.lock().unwrap_or_else(|e| e.into_inner());
        keep_if_settled(settled.get_or_insert_with(HashMap::new), binary, &answer);
    }
    answer
}

/// Resolve one program and ask it its version, with nothing cached.
fn ask(binary: &str) -> Tool {
    let located = tervin_core::binaries::locate(binary);
    let path = match &located {
        tervin_core::binaries::Located::OnPath(path)
        | tervin_core::binaries::Located::OnLoginPath(path) => path.clone(),
        // Every arm that answers without running anything is `absence_for`'s, so the one
        // claim this module must not get wrong is decided in a function that can be handed
        // a `Located` rather than only in one that consults the real login shell.
        _ => return absence_for(binary, &located),
    };

    let mut command = std::process::Command::new(&path);
    command
        .arg("--version")
        // A shim may read a config file and a config file may hold a stray `read`.
        // Nothing is waiting to type at it.
        .stdin(std::process::Stdio::null());
    // **Asked from one directory rather than from wherever Tervin was started.**
    //
    // `fnm`, `asdf`, `volta` and corepack all put a launcher on PATH that resolves the real
    // binary against the *asking* process's directory — a `.nvmrc`, a `.tool-versions`, a
    // `packageManager` field. Without this the answer depends on how the app was launched:
    // the repository under `pnpm app`, `/` under a `.app` opened from the Dock. That is not
    // a version of anything in particular, and it means a repository decides which program
    // the host executes.
    //
    // The user's home directory is the one place that is theirs, is stable, and is what
    // their login shell would answer in. Left alone where `$HOME` is unset, because a
    // directory guessed at would be the same defect one step further along.
    if let Some(home) = dirs::home_dir() {
        command.current_dir(home);
    }

    let Some((status, stdout)) =
        tervin_core::binaries::run_briefly_for_status(&mut command, VERSION_TIMEOUT)
    else {
        return Tool::Unknown {
            reason: format!(
                "`{}` did not answer `--version` within {}s, or could not be started, so Tervin \
                 cannot say which version is installed.",
                path.display(),
                VERSION_TIMEOUT.as_secs()
            ),
        };
    };

    // **The status before the shape, because the shape cannot tell these apart.** A
    // version-manager shim asked for a version it does not have prints the version that was
    // *requested* and exits non-zero, and `20.11.0` is a well-formed version whichever of
    // those two things the program meant by it. Said as "could not check": the program is
    // demonstrably installed, and turning a program that failed into one that is absent is
    // the collapse this whole module exists to avoid.
    if !status.success() {
        return Tool::Unknown {
            reason: format!(
                "`{}` failed when asked for its version ({status}), so what it printed is not one.",
                path.display()
            ),
        };
    }

    match version_in(&String::from_utf8_lossy(&stdout)) {
        Some(text) => Tool::Version {
            text,
            // The login-shell sentence where there is one, and the path on its own where
            // there is not: `Located::note` answers `None` for the ordinary case, and a
            // field still needs something to put in its tooltip.
            //
            // And when, because the answer is kept for the life of the process. Without the
            // clause the band states in the present tense a fact it read at launch, which
            // is the cache's cost stated nowhere the reader can see it.
            note: match located.note(binary) {
                Some(note) => format!(
                    "{note}\nTervin asked {} for this when it started.",
                    path.display()
                ),
                None => format!("Reported by {} itself when Tervin started.", path.display()),
            },
        },
        // It ran, succeeded, and said something that is not a version.
        None => Tool::Unknown {
            reason: format!(
                "`{}` answered `--version` in a shape Tervin does not recognise, so it cannot say \
                 which version is installed.",
                path.display()
            ),
        },
    }
}

/// What to say about a program that was never run, from the resolution alone.
///
/// Split out because it holds the claim this module is most able to get wrong and the
/// claim [`ask`] cannot be tested on: `locate` consults the real login shell, so a test
/// cannot make it answer `Unproven` on a machine whose shell works. Here the arm is an
/// argument.
///
/// Both sentences are `Located`'s own. One place owns the wording of "not installed" and of
/// "cannot tell whether it is installed", so this module cannot drift into a third phrasing
/// of either — which is how the two claims come to be told apart by the reader rather than
/// only by the type.
fn absence_for(binary: &str, located: &tervin_core::binaries::Located) -> Tool {
    match located {
        tervin_core::binaries::Located::NotInstalled => Tool::NotInstalled {
            reason: located
                .note(binary)
                .unwrap_or_else(|| format!("`{binary}` is not installed.")),
        },
        tervin_core::binaries::Located::Unproven { .. } => Tool::Unknown {
            reason: located
                .note(binary)
                .unwrap_or_else(|| format!("`{binary}` could not be looked for.")),
        },
        // A program that resolved was not an absence, and a caller that reaches here has
        // one in hand. Said rather than silently treated as missing.
        tervin_core::binaries::Located::OnPath(path)
        | tervin_core::binaries::Located::OnLoginPath(path) => Tool::Unknown {
            reason: format!(
                "`{}` was found and not asked for its version.",
                path.display()
            ),
        },
    }
}

/// Keep an answer only if asking again could not change it.
///
/// A function over a map given rather than over the `static` one, for the reason
/// `binaries::forget_a_failure` is: the real cache is shared state every other test in this
/// module reaches through [`read`], and the decision worth pinning is this one rather than
/// the lock around it.
fn keep_if_settled(cache: &mut HashMap<&'static str, Tool>, binary: &'static str, answer: &Tool) {
    if answer.settled() {
        cache.insert(binary, answer.clone());
    }
}

/// The version out of a program's output, or nothing.
///
/// The first non-empty line, because `--version` under a shim can be preceded by a blank
/// line and followed by a second sentence, and only the first line is ever the answer.
///
/// Validated rather than trusted. The exit status is the first half of that and is checked
/// in [`ask`]; this is the second, for a program that succeeded and still said something
/// that is not a version — a banner, a usage line printed on the way to a zero exit, a shim
/// that forwards an unrelated tool's output. A band drawing `node Usage: node [op…` is
/// worse than one drawing nothing.
pub(crate) fn version_in(text: &str) -> Option<String> {
    let line = text.lines().map(str::trim).find(|line| !line.is_empty())?;
    looks_like_a_version(line).then(|| line.to_string())
}

/// Whether a line is a version rather than a sentence.
///
/// A leading `v` is optional and everything after it starts with a digit — which is true
/// of `v22.11.0`, of `10.32.1` and of every prerelease spelling either program emits, and
/// false of every usage message, banner and stack trace. The character set is the second
/// clause: a real version is digits, dots and the punctuation semver allows, so a space in
/// it means the line is prose that happened to begin with a number.
///
/// The third clause is a dot with a digit either side, and it is here because the first two
/// accept `0` and `9`. Both programs print three components and neither has ever printed a
/// bare integer, so a lone number on standard output is something else that happened to be
/// printed — a count, an exit code echoed by a wrapper — and `node 0` in the band is a
/// version nothing reported.
fn looks_like_a_version(line: &str) -> bool {
    if line.is_empty() || line.len() > VERSION_MAX_LEN {
        return false;
    }
    let digits = line.strip_prefix('v').unwrap_or(line);
    let bytes = digits.as_bytes();
    let dotted = digits.char_indices().any(|(at, c)| {
        c == '.'
            && at > 0
            && bytes[at - 1].is_ascii_digit()
            && bytes.get(at + 1).is_some_and(u8::is_ascii_digit)
    });
    digits.starts_with(|c: char| c.is_ascii_digit())
        && dotted
        && digits
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '+' | '_'))
}

#[cfg(test)]
mod tests {
    //! Against the real resolution and, where the machine has them, the real programs.
    //! A fabricated `Located` would test the match arms and say nothing about whether
    //! `node --version` answers in the shape this module reads — which is the half that
    //! decides whether the band draws a version or a refusal.

    use super::*;

    #[test]
    fn a_login_shell_that_did_not_answer_is_never_reported_as_a_program_that_is_not_there() {
        // The claim this module is most able to get wrong and the one that costs the most,
        // asserted on **this module's own mapping** rather than on the sentence `binaries`
        // already holds. `locate` consults the real login shell, so `ask` cannot be made to
        // produce `Unproven` on a machine whose shell works; `absence_for` takes the arm as
        // an argument, which is why it exists.
        let unknown = absence_for(
            "pnpm",
            &tervin_core::binaries::Located::Unproven {
                reason: "$SHELL is not set".to_string(),
            },
        );
        let Tool::Unknown { reason } = unknown else {
            panic!("a login shell that would not answer was not reported as unknown: {unknown:?}");
        };
        assert!(
            reason.contains(tervin_core::binaries::ABSENCE_NOT_ESTABLISHED),
            "{reason}"
        );
        assert!(
            !reason.contains("not installed"),
            "Tervin cannot claim an absence it did not check: {reason}"
        );
        assert!(!unknown_is_settled(), "and it must not be remembered");

        // The other arm, through the same function, so the two cannot be told apart only
        // by a reader who already knows which is which.
        let absent = absence_for("pnpm", &tervin_core::binaries::Located::NotInstalled);
        let Tool::NotInstalled { reason } = absent else {
            panic!("an established absence was not reported as one: {absent:?}");
        };
        assert!(reason.contains("not installed"), "{reason}");
        assert!(
            !reason.contains(tervin_core::binaries::ABSENCE_NOT_ESTABLISHED),
            "an observed absence must not also say it could not be checked: {reason}"
        );
    }

    /// Whether an `Unknown` would survive the cache, for the assertion above.
    fn unknown_is_settled() -> bool {
        let mut cache = HashMap::new();
        keep_if_settled(
            &mut cache,
            "pnpm",
            &Tool::Unknown {
                reason: "the login shell would not answer".into(),
            },
        );
        !cache.is_empty()
    }

    #[test]
    fn a_program_that_is_not_installed_is_an_observation_rather_than_an_unknown() {
        // A name nothing on any machine has. The login shell on the machine running this
        // will answer, so absence is established and the arm is the observed one; where
        // it will not answer, this is the other claim and both are acceptable — what is
        // not acceptable is the two being indistinguishable.
        let answer = ask("tervin-no-such-program");
        match answer {
            Tool::NotInstalled { reason } => {
                assert!(reason.contains("not installed"), "{reason}");
                assert!(
                    !reason.contains(tervin_core::binaries::ABSENCE_NOT_ESTABLISHED),
                    "an observed absence must not also say it could not be checked: {reason}"
                );
            }
            Tool::Unknown { reason } => {
                assert!(
                    reason.contains(tervin_core::binaries::ABSENCE_NOT_ESTABLISHED),
                    "a shell that would not answer must say so: {reason}"
                );
                assert!(!reason.contains("not installed"), "{reason}");
            }
            Tool::Version { text, .. } => panic!("a program nobody installs reported {text}"),
        }
    }

    #[test]
    fn the_version_this_machine_reports_is_the_one_the_program_printed() {
        // The real program, and a contributor without it sees the absence arm rather than
        // a red suite. What is asserted is that nothing here reformats the answer: the `v`
        // on node's and its absence from pnpm's are the programs' own.
        let Tool::Version { text, note } = ask("node") else {
            return;
        };
        // From the same directory this module asks from, so what is compared is whether the
        // answer was altered on its way through here — not whether a version manager gives
        // a different answer in two places, which is a true thing about the machine and
        // would be a false red about this code.
        let mut direct = std::process::Command::new(tervin_core::binaries::spawn_name("node"));
        direct.arg("--version");
        if let Some(home) = dirs::home_dir() {
            direct.current_dir(home);
        }
        let printed = direct.output().expect("the resolved node should start");
        assert_eq!(
            text,
            String::from_utf8_lossy(&printed.stdout).trim(),
            "the version was altered on its way through this module"
        );
        assert!(
            note.contains('/'),
            "the note must name the install this came from: {note}"
        );
    }

    #[test]
    fn a_line_that_is_not_a_version_is_not_read_as_one() {
        // The second half of the guard. The first is the exit status, which `ask` checks
        // and this cannot reach; what is left for the shape is a program that *succeeded*
        // and printed something else.
        assert_eq!(version_in("v22.11.0\n"), Some("v22.11.0".to_string()));
        assert_eq!(version_in("\n\n10.32.1\n"), Some("10.32.1".to_string()));
        assert_eq!(
            version_in("1.0.0-beta.3+build_7"),
            Some("1.0.0-beta.3+build_7".to_string())
        );

        assert_eq!(version_in("Usage: node [options] script.js"), None);
        // The case the character check is for: a line that starts with a number and is a
        // sentence. Without it this becomes a status bar drawing half an error message.
        assert_eq!(version_in("22 is not installed. Run `fnm install`."), None);
        assert_eq!(version_in(""), None);
        assert_eq!(version_in("   \n"), None);
        // A banner long enough to be prose, whatever it starts with.
        assert_eq!(
            version_in(&format!("1.{}", "0".repeat(VERSION_MAX_LEN))),
            None
        );
        // A bare number, which the first two clauses accept and the dot clause is for.
        // Neither program has ever printed one, so a lone digit on stdout is something
        // else that was printed, and `node 0` in the band is a version nothing reported.
        assert_eq!(version_in("0\n"), None);
        assert_eq!(version_in("v9\n"), None);
        // And a hyphen cannot smuggle prose past the character set either, because the
        // dot clause still has to hold.
        assert_eq!(version_in("22-not-installed"), None);
    }

    #[test]
    fn a_settled_answer_is_kept_and_an_unknown_one_is_asked_again() {
        // The bug this cache is shaped around, one level up from where it happened. The
        // login-shell probe can time out during launch, and `binaries` had to grow a way to
        // forget that failure because a `OnceLock` cannot express "ask me again". A cache
        // here that kept "could not check" would put a second one in front of it, with
        // nothing in the running app able to clear either.
        //
        // Over a map handed in rather than the process's own, for `forget_a_failure`'s
        // reason: the real one is shared state every other test here reaches through
        // `read`, and the decision worth pinning is this one.
        let mut cache = HashMap::new();
        let version = Tool::Version {
            text: "v22.11.0".into(),
            note: "Reported by /usr/bin/node itself when Tervin started.".into(),
        };
        keep_if_settled(&mut cache, "node", &version);
        assert_eq!(cache.get("node"), Some(&version), "a version was not kept");

        keep_if_settled(
            &mut cache,
            "pnpm",
            &Tool::NotInstalled {
                reason: "`pnpm` is not installed.".into(),
            },
        );
        assert!(
            cache.contains_key("pnpm"),
            "an observed absence must be kept: asking again cannot change it"
        );

        let mut unsettled = HashMap::new();
        keep_if_settled(
            &mut unsettled,
            "pnpm",
            &Tool::Unknown {
                reason: "the login shell would not answer".into(),
            },
        );
        assert!(
            unsettled.is_empty(),
            "an answer that says Tervin could not check was remembered as one"
        );
    }

    #[test]
    fn the_two_programs_this_will_run_are_the_two_the_design_draws() {
        // The command behind this takes no arguments, so what it will execute is decided
        // here and nowhere else. A *third* entry is caught by the compiler rather than by
        // this line — the array's type changes and `let [node, pnpm] = TOOLS` stops
        // building — so what this holds is the two names, which a rename would otherwise
        // change silently.
        assert_eq!(TOOLS, ["node", "pnpm"]);
        let both = read();
        // Read twice, which is the cache's own path. The second answer is the first one
        // for anything settled, and is at worst asked again for anything that is not.
        let again = read();
        for (first, second) in [(&both.node, &again.node), (&both.pnpm, &again.pnpm)] {
            if first.settled() {
                assert_eq!(first, second, "a settled answer changed between two reads");
            }
        }
    }
}
