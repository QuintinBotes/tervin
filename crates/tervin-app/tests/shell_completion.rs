//! What the completion cache is for, measured rather than asserted.
//!
//! Slice 03.2 made a shell answerable; it did not make it affordable. One query costs
//! a pty, an interactive zsh and a `compinit` — 180 ms for `git commit -` and up to
//! 510 ms for `git checkout `, which shells out to git — and slice 03.5 asks on a
//! keystroke. So the claim this file makes is not "the cache returns the same list";
//! it is that **the second identical question does not reach a shell at all**, which
//! is a claim about how many processes were started and cannot be checked by
//! comparing two return values.
//!
//! `CompletionCache::spawns` exists for that reason: a counter that is asserted
//! rather than a comment that is believed. Everything here drives a real zsh through
//! the same entry point `commands::shell_complete` uses. The bookkeeping that needs
//! no shell — expiry, eviction, and what belongs in the key — is unit-tested beside
//! the type in `state.rs`.
//!
//! **Nothing in this file writes to the process environment**, and the seams that make
//! that possible — `complete_on_path`, `complete_as_shell` — exist for it: every test
//! here is spawning children, and a `setenv` on one thread while another is copying
//! `environ` into a `fork` is a data race rather than a test. The one 03.6 claim that
//! needs a whole `AppState`, and so a redirected `HOME`, lives in `completion_notice.rs`
//! and has a process to itself for exactly that reason.
//!
//! Observed here on zsh 5.9, git 2.50.1, macOS: a cold `git commit -` takes 500–700
//! ms and the cached answer to the same question comes back in 30–80 µs, which is
//! four orders of magnitude and comfortably inside one 60 Hz frame. Those are this
//! machine's numbers, not a promise about another; the assertions are a frame and the
//! spawn count, both of which hold on a much slower machine than this.

use std::path::Path;
use std::time::{Duration, Instant};

use shell_integration::completion::DEFAULT_TIMEOUT;
use shell_integration::HelpParsing;
use tervin_app::state::CompletionCache;

/// Grouped under `completion` so `cargo test -p tervin-app -- completion` runs these
/// together with the cache's unit tests. A filter matches the test path, and these
/// names are claims about shells and frames rather than about completion.
mod completion {
    use super::*;

    /// One frame at 60 Hz.
    ///
    /// The budget a cached answer has to fit inside, because the caller is a keystroke
    /// handler: anything that misses this drops a frame while the user is typing, and
    /// dropping frames while typing is the thing the cache was added to prevent.
    const FRAME: Duration = Duration::from_millis(16);

    /// How long a test lets a real zsh take, which is deliberately not [`DEFAULT_TIMEOUT`].
    ///
    /// The shipped ceiling is 2s and it is right for what it bounds: one shell, driven
    /// behind a cache, on a machine doing the user's work. This file runs inside
    /// `cargo test --workspace`, where dozens of real ptys, interactive shells and
    /// temporary git repositories are being driven at once by other binaries — and under
    /// that contention a cold `git commit -` does not reliably answer inside 2s. It was
    /// observed failing there and passing on its own, which is a claim about the load on
    /// the machine rather than about the cache these tests are for.
    ///
    /// So the ceiling and the budget are separated. Nothing here asserts the shipped
    /// number — `completion.rs` owns it, and the product's answer to exceeding it is
    /// `completion_timeout`, which is honest and already distinct from "your shell
    /// offered nothing". What these tests assert is how many shells were started, and a
    /// budget large enough that contention cannot decide that.
    ///
    /// 20s: an order of magnitude over the 750 ms a cold `git ` takes on this machine
    /// when it has the machine to itself, and still a bound — a shell that has genuinely
    /// hung fails the test rather than hanging the suite behind it.
    const DRIVE_BUDGET: Duration = Duration::from_secs(20);

    /// Nothing here asks Tervin to run a program to read its flags, which is both the
    /// shipped default and what keeps these claims about the shell: an answer that a
    /// `--help` fallback had contributed to would be a second thing the cache could be
    /// returning. That gate has its own tests, in `shell-integration`.
    const NO_HELP: HelpParsing = HelpParsing::Off;

    /// True when there is a zsh to drive. Without one there is nothing to claim.
    fn zsh_present() -> bool {
        ["/bin/zsh", "/usr/bin/zsh", "/usr/local/bin/zsh"]
            .iter()
            .any(|p| Path::new(p).exists())
    }

    /// The search path the child runs under: Tervin's own, which is the one the user's
    /// completions are installed against.
    fn search_path() -> String {
        std::env::var("PATH").unwrap_or_default()
    }

    fn here() -> std::path::PathBuf {
        std::env::current_dir().expect("a working directory")
    }

    /// Whether this machine's zsh has anything to say about `git commit -` at all.
    ///
    /// The three cache tests below all assert that a *real* answer was cached, and the
    /// non-empty check in each is load-bearing: without it a cache that answered every
    /// question with an empty list would pass them. That check needs a machine whose
    /// compsys actually offers something, and a GitHub runner is not one — the first
    /// time this suite ran there, zsh offered nothing for that prefix from the
    /// repository root while `shell-integration`'s direct-drive tests, which ask the
    /// same question the same way, passed on the same machine.
    ///
    /// So the question is put through the same shell the cache would pick, driven
    /// directly with a generous budget and no cache anywhere near it. Nothing offered
    /// means this machine cannot demonstrate the claim and the test returns early;
    /// something offered means the cache is still required to produce it, which is the
    /// guard those tests exist for — a cache that answered everything with an empty list
    /// cannot make this probe empty, because the probe does not go through it.
    ///
    /// **`completion_shell`, not `zsh_completions`, and the first attempt at this got it
    /// wrong.** It probed zsh by name, which passed on a runner whose `$SHELL` is bash —
    /// so the probe answered, the shipped route drove bash instead, and bash 3.2 with no
    /// git completion registered had nothing to say. Probing a different shell from the
    /// one under test is not a probe. What decides this is which shell the user runs and
    /// which completions it has, never which operating system is running.
    fn the_users_shell_answers_the_probe() -> bool {
        let path = search_path();
        let Ok(shell) = shell_integration::completion::completion_shell(&path) else {
            return false;
        };
        shell_integration::completion::completions_from(
            &shell,
            "git commit -",
            &here(),
            &path,
            NO_HELP,
            DRIVE_BUDGET,
        )
        .is_ok_and(|answer| !answer.candidates.is_empty())
    }

    #[test]
    fn a_second_identical_prefix_does_not_spawn_a_second_shell() {
        if !zsh_present() || !the_users_shell_answers_the_probe() {
            return;
        }
        let cache = CompletionCache::new();
        let cwd = here();

        // The same entry point `shell_complete` calls, including its reading of the
        // process's own `PATH`. A test that only exercised the explicit-path variant
        // would leave the shipped route unproven.
        let first = cache
            .complete("git commit -", &cwd, NO_HELP, DRIVE_BUDGET)
            .expect("driving zsh for `git commit -`");
        let second = cache
            .complete("git commit -", &cwd, NO_HELP, DRIVE_BUDGET)
            .expect("the cached answer");

        assert_eq!(
            cache.spawns(),
            1,
            "two identical questions started {} shells",
            cache.spawns()
        );
        // Both halves matter. Without the first, a cache that answered every question
        // with an empty list would pass; without the second, one that answered the
        // second question from a different key would.
        assert!(
            !first.completions.candidates.is_empty(),
            "the shell offered nothing for `git commit -`, so nothing was cached"
        );
        assert_eq!(first, second, "the cached answer is not the one on file");
    }

    #[test]
    fn a_changed_path_discards_what_the_old_path_answered() {
        if !zsh_present() || !the_users_shell_answers_the_probe() {
            return;
        }
        let cache = CompletionCache::new();
        let cwd = here();
        let original = search_path();
        // A real directory prepended to a real path, so the child still finds git and
        // still answers. Whether the *answer* changes is not the claim — a `PATH`
        // change is what installs a new completion spec, and the cache cannot know
        // whether this one did, so it has to ask again either way.
        let installed = tempfile::tempdir().expect("a temporary directory");
        let changed = format!("{}:{original}", installed.path().display());

        let old = cache
            .complete_on_path("git commit -", &cwd, &original, NO_HELP, DRIVE_BUDGET)
            .expect("driving zsh under the current path");
        assert_eq!(cache.spawns(), 1);

        let new = cache
            .complete_on_path("git commit -", &cwd, &changed, NO_HELP, DRIVE_BUDGET)
            .expect("driving zsh under the changed path");
        assert_eq!(
            cache.spawns(),
            2,
            "the answer from before the path changed was served again"
        );
        // The child really did run under the path it was handed: an answer this size
        // is only possible if zsh found git where the new path said it was.
        assert!(
            !new.completions.candidates.is_empty(),
            "the shell offered nothing once it was told its own search path"
        );
        assert!(!old.completions.candidates.is_empty());

        // Asking twice under the new path is a hit, so the re-ask above was
        // invalidation and not a cache that never worked.
        cache
            .complete_on_path("git commit -", &cwd, &changed, NO_HELP, DRIVE_BUDGET)
            .expect("the cached answer under the changed path");
        assert_eq!(cache.spawns(), 2, "the new answer was not cached at all");

        // And the original path is gone rather than sitting beside the new one: going
        // back to it starts a shell.
        cache
            .complete_on_path("git commit -", &cwd, &original, NO_HELP, DRIVE_BUDGET)
            .expect("driving zsh under the original path again");
        assert_eq!(
            cache.spawns(),
            3,
            "the answer taken under the old path survived the change"
        );
    }

    #[test]
    fn a_cached_answer_returns_inside_one_frame() {
        if !zsh_present() || !the_users_shell_answers_the_probe() {
            return;
        }
        let cache = CompletionCache::new();
        let cwd = here();

        let started = Instant::now();
        let cold = cache
            .complete("git ", &cwd, NO_HELP, DRIVE_BUDGET)
            .expect("driving zsh for `git `");
        let cold_took = started.elapsed();

        let started = Instant::now();
        let warm = cache
            .complete("git ", &cwd, NO_HELP, DRIVE_BUDGET)
            .expect("the cached answer");
        let warm_took = started.elapsed();

        assert_eq!(cold, warm);
        assert!(
            warm_took < FRAME,
            "a cached answer took {warm_took:?}, which does not fit in a {FRAME:?} \
             frame; the shell itself took {cold_took:?}"
        );
        // The other half, and the reason the first assertion means anything: if the
        // shell answered inside a frame there would be nothing to cache. It is stated
        // as an assertion rather than a note so that a machine where completion is
        // free says so instead of leaving this file claiming a saving it did not make.
        assert!(
            cold_took > FRAME,
            "the shell answered in {cold_took:?}, inside a frame, so this cache is \
             buying nothing on this machine"
        );
        // Printed for the record: `cargo test -- --nocapture completion` shows the two
        // numbers this machine actually produced rather than the two it was checked
        // against.
        eprintln!("git : shell {cold_took:?}, cached {warm_took:?}");
    }

    /// A real program on a real search path, which answers `--help` and nothing else.
    ///
    /// Written rather than borrowed from the machine so the flags are known: the claim
    /// is that Tervin ran *this* and read *these*, and a test that asserted against
    /// whatever `git --help` says today would be asserting about git.
    fn help_probe() -> Option<(tempfile::TempDir, String)> {
        use std::io::Write;
        use std::os::unix::fs::PermissionsExt;

        let dir = tempfile::tempdir().ok()?;
        let program = dir.path().join("tervin-help-probe");
        let mut file = std::fs::File::create(&program).ok()?;
        file.write_all(
            b"#!/bin/sh\n\
              echo 'Usage: tervin-help-probe [OPTIONS]'\n\
              echo '  -n, --dry-run    Say what would happen'\n\
              echo '      --drop-all   Remove everything'\n",
        )
        .ok()?;
        drop(file);
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).ok()?;

        // **Wait for Linux to agree the file can be executed.**
        //
        // Writing an executable and running it immediately races every fork in this
        // process. A child forked while our write descriptor was open holds a copy of it
        // until it execs, and Linux refuses to exec a file any process has open for
        // writing — `ETXTBSY`, "Text file busy". The descriptor above is closed and
        // carries `O_CLOEXEC`, so the window is only fork-to-exec in some other thread,
        // but this binary starts a shell per test and the window is hit: it took down
        // `an_undrivable_shell_reaches_the_help_fallback_the_user_turned_on` on Linux CI,
        // twice, having first been misdiagnosed as a deadline.
        //
        // macOS does not enforce this, which is why it has never been seen here.
        //
        // **Waiting rather than retrying the assertion, and the difference matters.** The
        // product is not at fault and must not be re-run to make it look better: it ran
        // the probe, the exec failed, and it reported the operating system's own reason in
        // the note. That is the behaviour under test. What is retried is the *fixture*
        // establishing its precondition — that a file it just wrote is executable — which
        // is a claim about this machine and not about Tervin.
        for _ in 0..50 {
            match std::process::Command::new(&program)
                .arg("--version")
                .output()
            {
                Err(e) if e.raw_os_error() == Some(26) => {
                    std::thread::sleep(std::time::Duration::from_millis(20));
                }
                _ => break,
            }
        }

        let path = dir.path().display().to_string();
        Some((dir, path))
    }

    #[test]
    fn an_undrivable_shell_reaches_the_help_fallback_the_user_turned_on() {
        // The combination that shipped broken: a shell Tervin has no driver for, and
        // `--help` parsing turned on in Settings. The fallback exists for exactly this
        // user — nothing was asked, so there is nothing for it to override — and the
        // shipped path skipped it, because the only code that ran it resolved the shell
        // for itself and the cache resolves the shell for its own key.
        //
        // `$SHELL` is passed rather than written into the environment: other tests in
        // this binary are spawning children off it, and mutating it here would be a
        // data race rather than a test.
        let Some((_dir, path)) = help_probe() else {
            return;
        };
        let cache = CompletionCache::new();
        let cwd = here();

        // `DRIVE_BUDGET`, not `DEFAULT_TIMEOUT` — see the constant. The claim below is
        // that the fallback was reached and read the probe's flags, which is about which
        // code path ran and not about how fast it ran. On a full-workspace run the
        // shipped 2s expired before the probe was scheduled and the assertion read an
        // empty list, reporting the machine's load as the shipped defect this test was
        // written for.
        let answer = cache
            .complete_as_shell(
                "/usr/local/bin/nu",
                "tervin-help-probe --dr",
                &cwd,
                &path,
                HelpParsing::On,
                DRIVE_BUDGET,
            )
            .expect("a shell with no driver is an answer, not an error");

        let candidates = &answer.completions.candidates;
        let values: Vec<&str> = candidates.iter().map(|c| c.value.as_str()).collect();
        // **The message carries the answer's own account of itself, and it has to.**
        // `fall_back_to_help_within` returns the shell's untouched answer for every reason
        // it declines to run — the word is not a flag, the command was not found on the
        // search path, the deadline expired — and every one of those arrives here as an
        // empty list. Asserting on the list alone reports five different causes as one
        // sentence, which is what happened: this failed on Linux, was diagnosed as the
        // interactive help deadline being charged to a test, fixed by threading the
        // caller's budget through `no_driver_completions_within`, and failed again the
        // same way. The budget was not the cause, and nothing in the output said so.
        //
        // `support` holds the reason and `help_program` holds what ran, so a failure now
        // distinguishes "never started" from "ran and found nothing" without a rebuild.
        assert_eq!(
            values,
            ["--dry-run", "--drop-all"],
            "the fallback did not run for the shell it was written for.\n               support: {:?}\n  help_program: {:?}\n  probe dir: {}\n  probe is executable: {}",
            answer.completions.support,
            answer.completions.help_program,
            path,
            std::fs::metadata(std::path::Path::new(&path).join("tervin-help-probe"))
                .map(|m| {
                    use std::os::unix::fs::PermissionsExt;
                    format!("mode {:o}", m.permissions().mode())
                })
                .unwrap_or_else(|e| format!("cannot stat: {e}")),
        );
        // Which program was started is the part the menu must be able to say, because
        // "your shell knows these flags" and "Tervin ran this and read them" are
        // different claims about the same list.
        assert!(
            answer
                .completions
                .help_program
                .as_deref()
                .is_some_and(|p| p.ends_with("tervin-help-probe")),
            "the answer does not name what was executed: {answer:?}"
        );
        // And the shell that could not be driven comes back beside the answer rather
        // than only inside its reason. It is what the notice names, and a caller that
        // had to cut the shell back out of a sentence written for a human would be a
        // second parser of that sentence.
        assert_eq!(
            answer.undrivable.as_ref().map(|u| u.shell.as_str()),
            Some("nushell"),
            "{answer:?}"
        );
        // No shell was driven to get here, which is the other half: the cost of this
        // path is one `--help`, not a pty that could not have answered anyway.
        assert_eq!(cache.spawns(), 0);
    }

    #[test]
    fn an_undrivable_shell_runs_nothing_until_the_user_turns_it_on() {
        // The default, and the more important half. The setting is the only thing
        // standing between a keystroke and an arbitrary binary out of `PATH`, so the
        // arm above must not have made "no driver" a reason to run one.
        let Some((_dir, path)) = help_probe() else {
            return;
        };
        let cache = CompletionCache::new();

        let answer = cache
            .complete_as_shell(
                "/usr/local/bin/nu",
                "tervin-help-probe --dr",
                &here(),
                &path,
                NO_HELP,
                DEFAULT_TIMEOUT,
            )
            .expect("a shell with no driver is an answer, not an error");

        assert!(answer.completions.candidates.is_empty(), "{answer:?}");
        assert_eq!(
            answer.completions.help_program, None,
            "a program was started: {answer:?}"
        );
        // And the user still reads why, rather than reading nothing: this reason is the
        // only sentence about completion a nushell user is shown, so what it has to end
        // with is asserted rather than its wording.
        let note = answer
            .completions
            .support
            .note()
            .unwrap_or_default()
            .to_string();
        assert!(note.contains("Path and command history"), "{answer:?}");
        for driven in ["zsh", "bash", "fish"] {
            assert!(note.contains(driven), "{driven} is unnamed: {answer:?}");
        }
    }

    #[test]
    fn the_completion_command_is_registered_on_the_ipc_surface() {
        // Nothing in the UI invokes `shell_complete` yet — 03.5 brings the menu that
        // does — so `ui/src/lib/ipc.registered.test.ts` cannot catch its removal: that
        // test checks every invoked command exists, not that every command has an
        // invoker. Until there is a caller, this is the only thing standing between a
        // registered command and a tidy-up that drops it.
        let lib = include_str!("../src/lib.rs");
        assert!(
            lib.contains("commands::shell_complete"),
            "shell_complete is no longer in generate_handler!, so invoking it from the \
             UI fails at runtime with a command-not-found error"
        );
    }
}
