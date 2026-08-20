//! What zellij support is, stated as a capability.
//!
//! There is deliberately no `zellij_control` sibling to [`crate::tmux_control`],
//! because the protocol it would speak does not exist: zellij has no control-mode
//! equivalent — no machine-readable protocol that streams pane output and layout
//! events the way `tmux -C` does — so the window-becomes-tab mapping tmux got cannot
//! be built for zellij, only claimed. This module states that bound in the product's
//! own words, beside the two things that were observed working: listing sessions and
//! attaching to one.
//!
//! What zellij's CLI *does* offer from outside a session is carried here as a [`Verb`]:
//! new tab, new pane, rename, go-to, and the two read verbs anything outside a session
//! needs to see what it did. One function builds the argv, so the line the audit
//! records, the line a gate evaluates and the line the spawn runs can never be three
//! renderings of "the same" command. Every verb was exercised by hand against zellij
//! 0.44.3 on 2026-08-20, and `tests/zellij.rs` round-trips them against a real session.
//!
//! Nothing in the interface calls a verb yet — there is no command carrying one across
//! IPC and no palette entry offering one — so [`capability`] names listing and attach
//! and stops there. A note that named the verbs because this file has them would be a
//! capability upgraded by the existence of code, which is the thing the honesty rule
//! forbids; when the route and its gate are written, the note grows then.

use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tervin_core::binaries::Located;
use tervin_core::CapabilityLevel;

/// What zellij support can and cannot do, on the machine as it stands.
pub fn capability() -> CapabilityLevel {
    capability_for(&tervin_core::binaries::locate("zellij"))
}

/// The same answer, decided from what the search for zellij established — separated so
/// a test can hold every arm without needing a machine in any of them.
///
/// The argument is the [`Located`] and not a path, for the reason
/// [`crate::tmux_control::capability_for`] documents at length: `NotInstalled` and
/// `Unproven` are different claims, an `Option` spells them identically, and collapsing
/// them told a user with a Homebrew tmux to install one. CLAUDE.md pins the
/// distinction, so this function starts with it rather than rediscovering it.
///
/// The `Partial` note ends at the upstream bound and says whose bound it is. A note
/// that read "Tervin does not map zellij windows to tabs" would name the wrong party:
/// nothing on Tervin's side is missing, there is no protocol for such a mapping to
/// speak, and the sentence has to survive a reader asking "so when will you build it?"
pub fn capability_for(zellij: &Located) -> CapabilityLevel {
    match zellij {
        Located::OnPath(_) | Located::OnLoginPath(_) => CapabilityLevel::partial(
            "Listing and attach, exercised against zellij 0.44.3: sessions come from \
             `zellij list-sessions --no-formatting`, and attaching opens the session in \
             a pane running your own zellij binary — your config and keybindings as they \
             already are. Not the tmux mapping: zellij has no control-mode equivalent, \
             no machine-readable protocol that streams pane output and layout events the \
             way `tmux -C` does, so windows cannot become native tabs until zellij ships \
             one.",
        ),
        // Absence established: both PATHs were read and neither had it, so the action
        // is the one that changes the answer.
        Located::NotInstalled => CapabilityLevel::unsupported(format!(
            "{} Attach runs your own zellij binary; install zellij, then Rescan in \
             Connections.",
            note(zellij)
        )),
        // Absence *not* established. Unsupported all the same — an attach needs a
        // binary to run and there is no path to hand a spawn — but the reason says
        // which of the two searches did not happen, and asks for the thing that would
        // let it happen rather than for an install the user may already have done.
        Located::Unproven { .. } => CapabilityLevel::unsupported(format!(
            "{} Attach runs your own zellij binary and there is no path to start one \
             with. Open Tervin from a terminal, so it inherits your shell's PATH, then \
             Rescan in Connections.",
            note(zellij)
        )),
    }
}

/// [`Located::note`] for zellij, which is `Some` for every arm this file asks it
/// about — the same shape as tmux_control's helper, for the same reason: the
/// observation half of each sentence is written once, in `tervin-core`, and drifting
/// copies of it are how the original PATH bug stayed three separate bugs.
fn note(zellij: &Located) -> String {
    zellij.note("zellij").unwrap_or_default()
}

/// One thing zellij's CLI can carry to a running session from outside it.
///
/// The four write verbs are the tab and pane actions `zellij action` accepts against a
/// `--session`; the two read verbs are how anything outside the session learns what it
/// looks like — a test checking its work today, a palette labelling go-to targets if
/// one comes to offer them. Nothing here attaches, kills or deletes: those are session
/// lifecycle, not actions inside one, and they already have homes.
///
/// Serialises as `{"kind":"new_tab","name":…}`, which is the shape a route across IPC
/// would send and not one it sends today: internally tagged so a unit verb is one field
/// rather than a bare string beside three objects, snake_case because that is the casing
/// every other payload on this boundary already wears. What such a route must carry is
/// the verb and never a command line to parse back apart, so that the argv the host runs
/// is [`args_for`]'s own, built from the same value the gate's line was rendered from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Verb {
    /// A new tab, named at creation when a name is given — zellij numbers it otherwise.
    NewTab { name: Option<String> },
    /// A new pane in the focused tab, split into the biggest available space.
    NewPane,
    /// Rename the focused tab. zellij offers no rename-by-target from the CLI, so which
    /// tab this lands on is decided by focus — a caller that just created a tab renamed
    /// that tab, because creation focuses it.
    RenameTab { name: String },
    /// Move focus to the tab with this name.
    GoToTabName { name: String },
    /// Every tab name, one per line, in tab order.
    QueryTabNames,
    /// The session's current layout as KDL, the same text `zellij setup --dump-layout`
    /// users share.
    DumpLayout,
}

/// The exact argv for one verb against one session — built here and nowhere else.
///
/// The audit row, the gate and the spawn must all describe one action, and the way that
/// fails is each rendering "the same" command for itself: `ctl.rs` paid for that when
/// the words a gate approved drifted from the words that ran. Three callers reading one
/// vector cannot drift.
pub fn args_for(session: &str, verb: &Verb) -> Vec<String> {
    // `--session` before `action`: it is a top-level flag naming the target, and it is
    // always present so a verb can never fall through to "the session this process
    // happens to be inside".
    let mut args = vec![
        "--session".to_string(),
        session.to_string(),
        "action".to_string(),
    ];
    match verb {
        Verb::NewTab { name } => {
            args.push("new-tab".to_string());
            if let Some(name) = name {
                args.push("--name".to_string());
                args.push(name.clone());
            }
        }
        Verb::NewPane => args.push("new-pane".to_string()),
        Verb::RenameTab { name } => {
            args.push("rename-tab".to_string());
            args.push(name.clone());
        }
        Verb::GoToTabName { name } => {
            args.push("go-to-tab-name".to_string());
            args.push(name.clone());
        }
        Verb::QueryTabNames => args.push("query-tab-names".to_string()),
        Verb::DumpLayout => args.push("dump-layout".to_string()),
    }
    args
}

/// How long one verb may take before the answer is that it took too long.
///
/// A verb is one IPC round-trip to a server on a local socket, observed answering well
/// under a second on 0.44.3. The ceiling is generous for a loaded machine and is only
/// ever paid when something is already wrong; without it a wedged server would hang
/// the caller forever, and the palette with it.
const VERB_WAIT: Duration = Duration::from_secs(10);

/// Run one verb against one session, returning zellij's stdout or the sentence saying
/// why not.
///
/// The refusal for an unresolved binary is [`capability_for`]'s own sentence — the same
/// fact stated once, for the reason `tmux_control::binary_or_refusal` documents: the
/// attach surface and the capability surface each writing their own version of "no
/// tmux" is how one user read two different answers to one question.
pub fn run(zellij: &Located, session: &str, verb: &Verb) -> Result<String, String> {
    run_with_env(zellij, session, verb, &[])
}

/// [`run`], with extra environment set on the child.
///
/// This exists for the integration tests, which point every zellij process — the
/// attached client and each verb — at a private TMPDIR and HOME so no test can touch
/// the user's sessions: the socket keys off TMPDIR and the resurrection metadata off
/// HOME, and 0.44.3 was observed ignoring ZELLIJ_SOCK_DIR and ZELLIJ_CACHE_DIR, so
/// those two variables are the whole of the isolation. Any caller that is not a test
/// passes nothing: a verb must find the same socket the user's own attach used, and
/// the ambient environment is what knows where that is.
pub fn run_with_env(
    zellij: &Located,
    session: &str,
    verb: &Verb,
    env: &[(&str, &str)],
) -> Result<String, String> {
    let binary = binary_or_refusal(zellij)?;
    let mut command = Command::new(&binary);
    command.args(args_for(session, verb));
    // The target is the session named in the argv, never the session this process
    // happens to sit inside: with the inherited markers left in place, zellij treats
    // the caller as a pane of *its* session, and a verb aimed at one session lands in
    // another. This also lets the test suite run inside someone's zellij.
    command.env_remove("ZELLIJ");
    command.env_remove("ZELLIJ_SESSION_NAME");
    for (key, value) in env {
        command.env(key, value);
    }

    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("zellij could not start: {e}"))?;

    // Both pipes drained off-thread: a child that fills either buffer blocks until
    // someone reads it, so waiting for exit without draining is waiting on ourselves.
    let stdout = drain(child.stdout.take());
    let stderr = drain(child.stderr.take());

    let deadline = Instant::now() + VERB_WAIT;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                if status.success() {
                    let out = stdout.recv_timeout(VERB_WAIT).unwrap_or_default();
                    return Ok(String::from_utf8_lossy(&out).into_owned());
                }
                // zellij writes its refusal to stderr — "Session 'x' not found. …" was
                // observed there — and its own sentence beats any paraphrase of it.
                let err = stderr.recv_timeout(VERB_WAIT).unwrap_or_default();
                let said = String::from_utf8_lossy(&err);
                let said = said.trim();
                return Err(if said.is_empty() {
                    format!("zellij exited with {status} and said nothing")
                } else {
                    said.to_string()
                });
            }
            Ok(None) if Instant::now() < deadline => {
                std::thread::sleep(Duration::from_millis(25));
            }
            // Out of time, or a child that cannot be waited on at all. Kill it either
            // way: whatever it is still doing, nobody is waiting for it now.
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!(
                    "zellij did not answer within {}s; the action may or may not have \
                     reached the session",
                    VERB_WAIT.as_secs()
                ));
            }
        }
    }
}

/// Collect one pipe to its end on another thread.
fn drain(pipe: Option<impl std::io::Read + Send + 'static>) -> mpsc::Receiver<Vec<u8>> {
    let (tx, rx) = mpsc::channel();
    if let Some(mut pipe) = pipe {
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = std::io::Read::read_to_end(&mut pipe, &mut buf);
            let _ = tx.send(buf);
        });
    }
    rx
}

/// The zellij a verb will run, or the sentence saying why there is none.
///
/// Taking the [`Located`] rather than resolving inside is what lets a test hold an
/// answer this machine is not in; every machine with zellij installed would otherwise
/// skip the only claim worth making here.
fn binary_or_refusal(found: &Located) -> Result<PathBuf, String> {
    match found.path() {
        Some(path) => Ok(path.to_path_buf()),
        None => Err(capability_for(found)
            .note()
            .unwrap_or("zellij did not resolve")
            .to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn the_capability_is_partial_with_the_note_when_zellij_exists_and_unsupported_with_a_reason_when_not(
    ) {
        // The honesty rule as a type: both arms carry their sentence, and neither is
        // a bare level.
        match capability_for(&Located::OnPath(PathBuf::from("/usr/bin/zellij"))) {
            CapabilityLevel::Partial { note } => {
                for named in ["list-sessions --no-formatting", "attach", "tmux -C"] {
                    assert!(note.contains(named), "the note no longer names {named}");
                }
            }
            other => panic!("expected Partial, got {other:?}"),
        }
        // Found only through the login shell is still found, and an attach runs it
        // from there. An arm that read this as absent would hide zellij on every
        // Finder-launched bundle with a Homebrew install — which is most of them.
        assert!(
            capability_for(&Located::OnLoginPath(PathBuf::from(
                "/opt/homebrew/bin/zellij"
            )))
            .is_usable(),
            "a zellij found on the login shell's PATH is a zellij an attach can run"
        );
        match capability_for(&Located::NotInstalled) {
            CapabilityLevel::Unsupported { reason } => {
                assert!(
                    reason.contains("install zellij"),
                    "the reason stopped saying what to do: {reason}"
                );
            }
            other => panic!("expected Unsupported, got {other:?}"),
        }
    }

    #[test]
    fn the_stated_bound_is_zellijs_missing_protocol_and_not_a_tervin_limitation() {
        // The exit criterion of the slice, pinned: the subject of the bounding clause
        // is zellij, and the note names the thing whose absence is the bound. A note
        // that shifted the reason onto Tervin would be inviting work that cannot be
        // done — there is no protocol for it to speak.
        let CapabilityLevel::Partial { note } =
            capability_for(&Located::OnPath(PathBuf::from("/usr/bin/zellij")))
        else {
            panic!("a resolved zellij is Partial");
        };
        assert!(
            note.contains("zellij has no control-mode equivalent"),
            "the bound stopped being stated as upstream's: {note}"
        );
        assert!(
            note.contains("until zellij ships one"),
            "the note stopped saying whose move it is: {note}"
        );
    }

    #[test]
    fn a_login_shell_that_did_not_answer_is_never_reported_as_a_zellij_that_is_not_there() {
        // The case the whole `Located` argument exists for: absent from the PATH this
        // process inherited, with the login shell's PATH unread — so nothing has been
        // established about whether zellij is installed, and a user with a Homebrew
        // zellij and sessions running in it is in exactly this state on a
        // Finder-launched bundle whose shell probe failed.
        let unproven = Located::Unproven {
            reason: "$SHELL is not set".to_string(),
        };
        let CapabilityLevel::Unsupported { reason } = capability_for(&unproven) else {
            panic!("an attach cannot run without a path, so the level is still Unsupported");
        };

        // What it must not say: "install zellij" is advice to someone who may have
        // installed it already, on a machine where the install is not what is wrong.
        assert!(
            !reason.contains("install zellij"),
            "an unproven absence was given the advice for an established one: {reason}"
        );
        // And what it must: that the second search did not happen, in whose words, and
        // the thing that would let it happen.
        assert!(
            reason.contains(tervin_core::binaries::ABSENCE_NOT_ESTABLISHED),
            "the reason no longer says the absence was not established: {reason}"
        );
        assert!(
            reason.contains("$SHELL is not set"),
            "the reason the probe failed is dropped: {reason}"
        );
        assert!(
            reason.contains("Open Tervin from a terminal"),
            "the reason stopped saying what would answer the question: {reason}"
        );
    }

    #[test]
    fn every_verb_builds_the_one_argv_the_audit_the_gate_and_the_spawn_share() {
        // Exact vectors, not substring checks: an extra flag smuggled in here would be
        // an extra flag in what the gate approved, and the whole point of one builder
        // is that there is nothing else to compare it against.
        let cases: [(Verb, &[&str]); 7] = [
            (
                Verb::NewTab { name: None },
                &["--session", "s", "action", "new-tab"],
            ),
            (
                Verb::NewTab {
                    name: Some("build".to_string()),
                },
                &["--session", "s", "action", "new-tab", "--name", "build"],
            ),
            (Verb::NewPane, &["--session", "s", "action", "new-pane"]),
            (
                Verb::RenameTab {
                    name: "tests".to_string(),
                },
                &["--session", "s", "action", "rename-tab", "tests"],
            ),
            (
                Verb::GoToTabName {
                    name: "tests".to_string(),
                },
                &["--session", "s", "action", "go-to-tab-name", "tests"],
            ),
            (
                Verb::QueryTabNames,
                &["--session", "s", "action", "query-tab-names"],
            ),
            (
                Verb::DumpLayout,
                &["--session", "s", "action", "dump-layout"],
            ),
        ];
        for (verb, expected) in cases {
            assert_eq!(args_for("s", &verb), expected, "argv drifted for {verb:?}");
        }
    }

    #[test]
    fn a_verbs_refusal_says_the_same_thing_the_capability_says() {
        // Two surfaces, one fact — the tmux lesson, applied before it can repeat. Both
        // unresolved arms, because they refuse with different sentences and each must
        // be the capability's own.
        for found in [
            Located::NotInstalled,
            Located::Unproven {
                reason: "the login shell did not answer in time".to_string(),
            },
        ] {
            let Err(said) = run(&found, "any", &Verb::QueryTabNames) else {
                panic!("{found:?} resolves to no path, so a verb cannot run anything");
            };
            assert_eq!(
                said,
                capability_for(&found).note().unwrap_or_default(),
                "the verb path is writing its own sentence again"
            );
        }
    }
}
