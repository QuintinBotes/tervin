//! A shell Tervin cannot drive, reported once however often completion is asked.
//!
//! Slice 03.6. One test, in a binary of its own, and the second fact is the reason for
//! the first: the claim is about `AppState`, building one means opening the workspace
//! database and writing the example config files, and pointing those somewhere other
//! than the account this runs on means redirecting `HOME`.
//!
//! `HOME` is process-wide. In `shell_completion.rs` — where this test began — that put
//! a `setenv` on one thread beside sibling tests spawning `zsh` children on others,
//! which is the same data race `completion_shell_named`, `complete_on_path` and
//! `complete_as_shell` all carry an explicit seam to avoid; and it left the temporary
//! directory deleted while `HOME` still named it, so every test scheduled afterwards in
//! that binary ran with a home that was not there. Neither is a hazard about what zsh
//! reads: `setenv` against `getenv` and against the `environ` a `fork` is copying is a
//! race whatever the child does with the result.
//!
//! Cargo gives each file under `tests/` its own process, which is the whole fix. Nothing
//! else runs in this one, so there is no thread to race and nothing scheduled after the
//! temporary home is removed. Keep it that way: a second test added here brings the race
//! back, and it would be invisible until it was not.
//!
//! Named `completion` inside so `cargo test -p tervin-app -- completion` still runs it
//! beside the rest of the slice's tests.

mod throwaway_home;

use std::path::Path;
use std::time::Duration;

use shell_integration::completion::{CompletionError, DEFAULT_TIMEOUT};
use shell_integration::HelpParsing;
use tervin_app::state::AppState;
use tervin_core::CapabilityLevel;

mod completion {
    use super::*;

    /// Nothing here asks Tervin to run a program to read its flags, which is both the
    /// shipped default and what keeps the claim about the shell.
    const NO_HELP: HelpParsing = HelpParsing::Off;

    /// The deadline for the one drive here that starts a real shell.
    ///
    /// [`DEFAULT_TIMEOUT`] is two seconds because someone pressed a key and a menu owes
    /// them an answer; it is measured against `git commit -` on an idle machine at
    /// 551 ms. This test does not care how long zsh takes — it cares that a shell which
    /// *was* driven adds no notice — and `cargo test --workspace` runs it beside fifty-odd
    /// other binaries, several of them spawning their own pseudo-terminals. Under that
    /// load the interactive budget ran out, this binary holds exactly one test, and the
    /// whole target went to `0 passed` for a busy machine rather than a defect.
    ///
    /// Thirty seconds is a bound on a hang rather than a latency anyone waits: far above
    /// any scheduling delay a loaded suite produces, and low enough that a zsh which
    /// never answers still ends the run. The product's own budget is unchanged and is
    /// asserted where it belongs, in `shell-integration`'s driver tests.
    const UNDER_LOAD: Duration = Duration::from_secs(30);

    /// True when there is a zsh to drive. Without one there is nothing to claim.
    fn zsh_present() -> bool {
        ["/bin/zsh", "/usr/bin/zsh", "/usr/local/bin/zsh"]
            .iter()
            .any(|p| Path::new(p).exists())
    }

    fn here() -> std::path::PathBuf {
        std::env::current_dir().expect("a working directory")
    }

    #[test]
    fn an_undrivable_shell_is_reported_once_however_often_completion_is_asked() {
        // A shell Tervin cannot drive is a standing fact about this installation, so it
        // is worth saying — and worth saying once. Twenty keystrokes against one is what
        // a user types in a few seconds, and twenty notices for it would be the
        // toast-per-keystroke the slice exists to rule out.
        //
        // `HOME` is redirected before the state is built, because `AppState::new` opens
        // the workspace database and writes the example config files under the user's
        // own data directory, and a test must not write into the account it runs on. It
        // is process-wide, which is why this test has a binary to itself — see the
        // module comment. The directory is held until the test returns, so `HOME` never
        // names something that has been deleted.
        let home = crate::throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        let state = AppState::new().expect("could not build application state");

        // Prefixes of one line, because that is the shape of the question: a menu that
        // asks on a keystroke asks about a different string every time, so answering
        // "once" with a cache hit would not be answering at all.
        let typed = "git commit --amend --no-edit";
        for length in 1..=20 {
            let answer = state
                .shell_completions(
                    // Passed rather than written into `$SHELL`: the layers below take
                    // the shell as an argument precisely so this claim can be made
                    // without a second process-wide mutation.
                    "/usr/local/bin/nu",
                    &typed[..length],
                    &here(),
                    NO_HELP,
                    DEFAULT_TIMEOUT,
                )
                .expect("a shell with no driver is an answer, not an error");
            // Empty rather than an error, and empty *with a reason*: the menu draws this
            // through the same path it draws a shell that was asked and had nothing, and
            // `Unsupported` is the arm that says the shell was never asked at all.
            assert!(answer.candidates.is_empty(), "{answer:?}");
            assert!(
                matches!(answer.support, CapabilityLevel::Unsupported { .. }),
                "a shell with no driver was not reported as unsupported: {answer:?}"
            );
        }

        let notices = state.startup_notices.read().clone();
        let about_completion: Vec<&String> = notices
            .iter()
            .filter(|notice| notice.starts_with("Completion:"))
            .collect();
        assert_eq!(
            about_completion.len(),
            1,
            "twenty keystrokes left {} notices: {notices:?}",
            about_completion.len()
        );
        // The row and the notice are the same fact, so the sentence has to carry both
        // halves: which shell, and what is true of it. A notice naming neither would
        // still be one notice.
        let said = about_completion[0];
        // The shell as the user would name it, not the path `$SHELL` held: `nushell` is
        // what they typed into `chsh`, and it is the value the Settings row puts in its
        // own column.
        assert!(said.contains("nushell"), "the shell is unnamed: {said}");
        assert!(
            said.contains("Path and command history still complete"),
            "the notice is a dead end: {said}"
        );

        // And it is a fact about *this* shell rather than about completion: a shell
        // there is a driver for adds nothing to the list.
        //
        // `commands::environment` also records this sentence, on every install, every
        // alias reload and every project opened — and it is not driven here, because it
        // reads the process's own `$SHELL` with no seam to pass one through, so what it
        // added would depend on the shell of whoever ran the suite. It reaches
        // `startup_notices` through the same `AppState::notice` the loop above pins, and
        // the half that is not Rust's — a dismissal surviving the next reread — is held
        // by `does_not_hand_back_a_notice_the_user_dismissed_when_the_environment_is_reread`.
        if zsh_present() {
            let driven = state.shell_completions(
                "/bin/zsh",
                "git commit -",
                &here(),
                NO_HELP,
                // `UNDER_LOAD`, not `DEFAULT_TIMEOUT` — see the constant.
                UNDER_LOAD,
            );
            match driven {
                Ok(_) => {
                    let after = state.startup_notices.read().clone();
                    assert_eq!(
                        after
                            .iter()
                            .filter(|n| n.starts_with("Completion:"))
                            .count(),
                        1,
                        "a shell that was driven was reported as one that could not be: {after:?}"
                    );
                }
                // Said rather than swallowed, and skipped rather than failed. A drive that
                // timed out is a shell that was *not* driven, so the precondition for the
                // claim above is absent — and asserting it anyway would be asserting
                // against a zsh that never answered. It cannot silently pass either: the
                // count is 1 whether or not this ran, because `shell_completions` returns
                // the error before it reaches the branch that records anything, so the
                // assertion would hold for the one reason that proves nothing.
                Err(CompletionError::TimedOut) => {
                    eprintln!(
                        "unverified: zsh did not answer within {UNDER_LOAD:?}, so the half of \
                         this test about a shell that *can* be driven did not run"
                    );
                }
                // Every other error is the driver failing rather than the machine being
                // busy, and that is the defect this test would want to hear about.
                Err(other) => panic!("driving zsh failed: {other:?}"),
            }
        }

        // Dropped explicitly, and only here: `HOME` still points at it, so removing it
        // any earlier would leave the rest of this test running against a home that is
        // not there.
        drop(home);
    }
}
