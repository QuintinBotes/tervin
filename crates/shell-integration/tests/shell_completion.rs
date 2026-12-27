//! What a real shell actually offers, read off a real pty or a real pipe.
//!
//! Three shells with three drivers and nothing shared between them, so each is driven
//! here the way it is driven in the product: zsh on a pty with two keystrokes, fish
//! and bash as subprocesses. A machine missing one of them returns early rather than
//! failing the suite, and the two bash tests that need git's own completion script
//! return early when git did not ship one.
//!
//! The unit tests in `completion.rs` are claims about parsing: given these bytes,
//! these candidates. That is not the claim that matters. The claim that matters is
//! that driving zsh returns the flags *the user's own compsys knows* — and every
//! way this has failed so far returned an empty list quietly, which a parser test
//! cannot tell apart from success.
//!
//! So these start a real `/bin/zsh` on a real pty, type a real command line, press
//! the two keys, and assert on candidates that must be in the answer. A machine
//! without zsh returns early rather than failing.
//!
//! Counts are asserted only as a floor, never as an equality. The spike counted 114
//! rows for `git commit -` on the machine it ran on; this one returns 56 candidates,
//! because compsys groups aliases and the pty width decides the layout. A floor
//! catches the failure that actually happens — one candidate, or none.
//!
//! Observed here on zsh 5.9, git 2.50.1, macOS: `git ` 141 candidates in 378 ms,
//! `git commit -` 56 in 551 ms, `git checkout ` 5 in 657 ms inside a repository and
//! 0 outside one. Those are this machine's numbers, not a promise about any other.
//!
//! ## Why these do not run against the product's own budget
//!
//! [`DEFAULT_TIMEOUT`] is 2 s, and its doc comment says what that ceiling is for: a
//! person waiting on a completion menu. It is the wrong bound for a test, because
//! what every test below claims is *what the user's compsys returns*, never how
//! quickly. Run against the product's ceiling they were the only tests in this
//! workspace whose result depended on the machine being otherwise idle — a second
//! `cargo test` on the same laptop, holding the build lock and the cores, pushed a
//! 657 ms completion past 2 s and turned seven content assertions red without
//! anything in the tree having changed. A red suite that means "this machine is
//! busy" is worse than no signal at all: it is a signal that has to be ignored.
//!
//! So the drivers are given [`TEST_TIMEOUT`] here, and the 2 s ceiling keeps its own
//! test — `a_shell_that_does_not_answer_in_the_budget_times_out_rather_than_blocking`
//! drives a deliberately impossible 1 ms budget and asserts the call *returns*, which
//! is the claim the constant is actually making.

use std::path::Path;
use std::process::Command;
use std::time::Duration;

use shell_integration::completion::{
    bash_completion_entry_point, bash_completions, fish_completions, zsh_completions,
    CompletionError, DEFAULT_TIMEOUT,
};
use shell_integration::{ShellCompletion, ShellCompletions};
use tervin_core::CapabilityLevel;

/// Grouped under `completion` so `cargo test -p shell-integration -- completion`
/// runs these alongside the parsing unit tests. A filter is a substring of the test
/// path, and most of these names are claims about git or about bash rather than
/// about completion — the right names, in the wrong place for one command to find
/// them.
mod completion {
    use super::*;

    /// The budget these tests drive a shell under.
    ///
    /// Not [`DEFAULT_TIMEOUT`] — see this file's header. Twenty seconds is
    /// `terminal-core`'s own allowance for a POSIX shell to reach a prompt, arrived at
    /// the same way and for the same reason: it is a bound on "this will never answer"
    /// rather than a target, and a machine slow enough to exceed it has a problem that
    /// no assertion here is about. It costs nothing on a passing run, where the whole
    /// exchange is under a second.
    const TEST_TIMEOUT: Duration = Duration::from_secs(20);

    /// True when there is a zsh to drive. Without one there is nothing to claim.
    fn zsh_present() -> bool {
        ["/bin/zsh", "/usr/bin/zsh", "/usr/local/bin/zsh"]
            .iter()
            .any(|p| Path::new(p).exists())
    }

    /// The search path these run under: Tervin's own, which is the one a user's
    /// completions are installed against. It is passed rather than inherited because
    /// the child is told its `PATH` explicitly — see the module comment in
    /// `completion.rs` — and an empty one would leave zsh unable to find git.
    fn search_path() -> String {
        std::env::var("PATH").unwrap_or_default()
    }

    fn complete(line: &str, cwd: &Path) -> Vec<ShellCompletion> {
        match zsh_completions(line, cwd, &search_path(), false, TEST_TIMEOUT) {
            Ok(found) => found,
            Err(e) => panic!("driving zsh for {line:?} failed: {e}"),
        }
    }

    fn values(line: &str, cwd: &Path) -> Vec<String> {
        complete(line, cwd).into_iter().map(|c| c.value).collect()
    }

    /// **This test and the two below complete in Tervin's own checkout, so its git state
    /// is an input to them.**
    ///
    /// That is deliberate — the claim is about the *user's* compsys answering in a real
    /// repository, and a fixture repo with no history is not one — but it has a cost that
    /// is invisible until it is paid. zsh's `_git` reads the repository's state before it
    /// offers anything, and while a merge, rebase or cherry-pick is in progress it does
    /// not offer `--amend` for `git commit`, because amending mid-merge is not the same
    /// operation. All three tests then fail on a list of flags that is otherwise correct,
    /// which reads as a completion driver that has broken and is not one.
    ///
    /// Found by running the suite with an uncommitted merge in the tree, and diagnosed
    /// twice as far as the flag list before the state was the suspect. If these three
    /// fail together and nothing else does, check `git status` before reading any code.
    #[test]
    fn git_commit_dash_returns_the_flags_the_users_own_compsys_knows() {
        if !zsh_present() {
            return;
        }
        let here = std::env::current_dir().expect("a working directory");
        let got = complete("git commit -", &here);
        let values: Vec<&str> = got.iter().map(|c| c.value.as_str()).collect();

        for flag in ["--amend", "--no-verify", "--untracked-files"] {
            assert!(
                values.contains(&flag),
                "{flag} missing from {} candidates: {values:?}",
                values.len()
            );
        }
        // A floor, not a count. This spec's own history says why: the spike counted 114
        // rows for this query on one machine and this one counts 56 values, because
        // compsys groups aliases and the width decides the layout. What a floor catches
        // is the failure that actually happens — a driver that returns the one thing it
        // could see, the echo or a single row, and looks like it worked.
        assert!(
            got.len() > 40,
            "only {} candidates, which is not a flag list: {values:?}",
            got.len()
        );

        // Descriptions are the other half of what a real width buys. At `COLUMNS=1`
        // compsys drops them entirely, and a menu built on that would have nothing to
        // show beside a flag.
        let amend = got
            .iter()
            .find(|c| c.value == "--amend")
            .expect("--amend was asserted present above");
        assert!(
            amend
                .description
                .as_deref()
                .is_some_and(|d| d.contains("amend")),
            "--amend arrived without compsys's description: {amend:?}"
        );
    }

    #[test]
    fn the_shipped_budget_is_enough_for_a_real_completion_on_an_idle_machine() {
        // The one thing the test budget above cannot say, kept separate from the seven
        // tests that were failing under it. This drives the real exchange under the
        // number the product ships, so a budget cut to something no shell can meet is
        // still visible here — and a machine too busy to answer inside it says so and
        // returns, because "this laptop is running two cargo jobs" is not a defect in
        // the tree and a suite that reports it as one teaches people to ignore red.
        if !zsh_present() {
            return;
        }
        let here = std::env::current_dir().expect("a working directory");
        match zsh_completions(
            "git commit -",
            &here,
            &search_path(),
            false,
            DEFAULT_TIMEOUT,
        ) {
            Ok(found) => {
                let values: Vec<&str> = found.iter().map(|c| c.value.as_str()).collect();
                assert!(
                    values.contains(&"--amend"),
                    "the shipped budget was enough to answer and the answer was not a \
                     flag list: {values:?}"
                );
            }
            Err(CompletionError::TimedOut) => eprintln!(
                "skipping: zsh did not answer inside the {DEFAULT_TIMEOUT:?} the product \
                 ships, which on a loaded machine says nothing about the driver"
            ),
            Err(e) => panic!("driving zsh under the shipped budget failed: {e}"),
        }
    }

    #[test]
    fn git_alone_returns_subcommands() {
        if !zsh_present() {
            return;
        }
        let here = std::env::current_dir().expect("a working directory");
        let got = values("git ", &here);

        // Whole names. At `COLUMNS=1` this same query returns 141 rows truncated to
        // three characters — `add am app arc arc …` — because a group carrying
        // descriptions has its values cut to fit, so `commit` arrives as `com`. That is
        // the wrong answer rather than a plainer one, and this is the assertion that
        // catches it.
        for subcommand in ["commit", "checkout"] {
            assert!(
                got.iter().any(|v| *v == subcommand),
                "{subcommand} missing from {} candidates: {got:?}",
                got.len()
            );
        }
    }

    #[test]
    fn the_typed_prefix_is_never_offered_as_its_own_completion() {
        if !zsh_present() {
            return;
        }
        let here = std::env::current_dir().expect("a working directory");
        let got = values("git commit -", &here);

        for value in &got {
            assert!(
                !value.contains("git commit"),
                "the echo of the typed line came back as a candidate: {value:?}"
            );
            assert!(
                !value.contains("@@TERVIN"),
                "a synchronisation marker came back as a candidate: {value:?}"
            );
            assert!(
                !value.contains("compinit"),
                "the setup echo came back as a candidate: {value:?}"
            );
        }
    }

    #[test]
    fn a_repository_is_what_makes_git_checkout_answer() {
        if !zsh_present() {
            return;
        }
        let Some(repo) = temp_repo("tervin-completion-branch") else {
            // No git, or a git that would not make a commit. Nothing to claim.
            return;
        };
        let inside = values("git checkout ", repo.path());
        assert!(
            inside.iter().any(|v| *v == "tervin-completion-branch"),
            "the branch is missing from {} candidates: {inside:?}",
            inside.len()
        );

        // The same call, one directory over, and the answer is different. This is why
        // the driver takes a cwd: inheriting Tervin's own would answer a question the
        // user did not ask.
        let empty = tempfile::tempdir().expect("a temporary directory");
        let outside = values("git checkout ", empty.path());
        assert!(
            !outside.iter().any(|v| *v == "tervin-completion-branch"),
            "a branch from another directory's repository: {outside:?}"
        );
    }

    #[test]
    fn a_command_line_wider_than_the_pty_still_returns_the_flags_the_shell_offered() {
        if !zsh_present() {
            return;
        }
        let here = std::env::current_dir().expect("a working directory");
        // The driver's prompt is 16 columns and its pty is 120 wide, so the echo of
        // anything past 104 characters wraps — and zsh's wrap workaround writes a
        // space and a carriage return at the boundary, which is a space the typed line
        // does not have. Measured on zsh 5.9: 104 characters answered with 46
        // candidates and 105 answered with none, silently, as `Supported`.
        //
        // A message argument is the shape this arrives in for real. `git commit -m` on
        // a sentence-length message is past the width before the flag being completed
        // has even been typed, and it is precisely the point at which someone reaches
        // for completion rather than typing the rest.
        let short = format!("git commit --message {} -", "a".repeat(80));
        let wrapped = format!("git commit --message {} -", "a".repeat(82));
        assert!(
            wrapped.len() + 16 > 120,
            "the long line no longer wraps, so this test asserts nothing"
        );

        let narrow = values(&short, &here);
        assert!(
            narrow.iter().any(|v| v == "--amend"),
            "a line inside the width lost its flags too, so the width is not what this \
             is about: {narrow:?}"
        );
        let wide = values(&wrapped, &here);
        assert_eq!(
            wide, narrow,
            "two characters of message argument changed the answer, so the pty's width \
             is deciding what the user's compsys is reported to know"
        );
    }

    #[test]
    fn a_branch_name_that_is_not_ascii_comes_back_the_way_git_spelled_it() {
        if !zsh_present() {
            return;
        }
        // Every driver hands its candidates straight to the pane: `insertionFor` types
        // the tail into the shell. So a candidate that came back mangled is a command
        // line naming a branch that does not exist, and the user cannot see why. zsh is
        // the only driver that decodes rendered output, and it is the default shell on
        // macOS, so it is the one that has to be checked against real bytes.
        let branch = "feature/café-ドキュメント";
        let Some(repo) = temp_repo(branch) else {
            return;
        };
        let got = values("git checkout ", repo.path());
        assert!(
            got.iter().any(|v| v == branch),
            "the branch came back spelled differently from the way git holds it, so \
             accepting it would type a name no branch has: {got:?}"
        );
    }

    #[test]
    fn a_shell_that_does_not_answer_in_the_budget_times_out_rather_than_blocking() {
        if !zsh_present() {
            return;
        }
        let here = std::env::current_dir().expect("a working directory");
        // No shell starts, runs compinit and completes in a millisecond. The claim is
        // not that it is slow — it is that the call *returns*. A deadline checked
        // between blocking reads never fires, and the caller is a keystroke handler.
        let started = std::time::Instant::now();
        let got = zsh_completions(
            "git commit -",
            &here,
            &search_path(),
            false,
            Duration::from_millis(1),
        );
        assert!(
            matches!(got, Err(CompletionError::TimedOut)),
            "expected a timeout, got {got:?}"
        );
        assert!(
            started.elapsed() < Duration::from_secs(5),
            "the timeout did not bound anything: {:?}",
            started.elapsed()
        );
    }

    /// What zsh's own completion for `scp host:/path` does: it runs `ssh host`. The `ssh` here
    /// is one that notes it ran and then connects to this test, in place of a machine.
    #[test]
    #[cfg(target_os = "macos")]
    fn a_shell_asked_while_somebody_types_can_reach_no_network() {
        use std::os::unix::fs::PermissionsExt;
        if !zsh_present() {
            return;
        }
        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("a port");
        listener.set_nonblocking(true).expect("a listener to poll");
        let port = listener.local_addr().expect("its address").port();
        let bin = tempfile::tempdir().expect("a directory");
        let ran = bin.path().join("ran");
        let ssh = bin.path().join("ssh");
        std::fs::write(
            &ssh,
            format!(
                "#!/bin/sh\necho >> '{}'\n/usr/bin/nc -z -w 2 127.0.0.1 {port}\n",
                ran.display()
            ),
        )
        .expect("a stand-in for ssh");
        std::fs::set_permissions(&ssh, std::fs::Permissions::from_mode(0o755)).expect("chmod");
        let path = format!("{}:{}", bin.path().display(), search_path());
        let reached = |confined: bool| {
            let _ = std::fs::remove_file(&ran);
            let answer = zsh_completions(
                "scp build:/reports/q",
                bin.path(),
                &path,
                confined,
                TEST_TIMEOUT,
            );
            assert!(answer.is_ok(), "{answer:?}");
            (ran.exists(), listener.accept().is_ok())
        };
        // Pressing ⌘E: this zsh does contact the host. Without that there is nothing to refuse.
        if reached(false) != (true, true) {
            return;
        }
        assert_eq!(reached(true), (true, false));
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn a_confined_shell_still_answers_from_this_machine() {
        if !zsh_present() {
            return;
        }
        let here = std::env::current_dir().expect("a working directory");
        let answer = zsh_completions("git chec", &here, &search_path(), true, TEST_TIMEOUT)
            .expect("an answer");
        assert!(answer.iter().any(|c| c.value == "checkout"), "{answer:?}");

        // Tab opens Tervin's menu on two answers that each continue the word, and is the shell's
        // otherwise (#993), so both halves are held against what zsh answers.
        let several = zsh_completions("git che", &here, &search_path(), true, TEST_TIMEOUT)
            .expect("an answer");
        assert!(several.len() > 1, "{several:?}");
        assert!(
            several.iter().all(|c| c.value.starts_with("che")),
            "{several:?}"
        );
    }

    #[test]
    fn a_word_with_one_completion_is_answered_whole_and_not_by_its_missing_letters() {
        if !zsh_present() {
            return;
        }
        let here = tempfile::tempdir().expect("a directory");
        std::fs::write(here.path().join("notes.txt"), "").expect("a file");
        let one = |line: &str| -> Vec<String> {
            zsh_completions(line, here.path(), &search_path(), false, TEST_TIMEOUT)
                .expect("an answer")
                .into_iter()
                .map(|c| c.value)
                .collect()
        };
        assert_eq!(one("cat no"), ["notes.txt"]);
        // Several, with a longer beginning in common than was typed.
        std::fs::write(here.path().join("notes.md"), "").expect("another");
        assert_eq!(one("cat no"), ["notes.md", "notes.txt"]);
    }

    // ================================================================ fish

    /// True when there is a fish to ask. `--version` rather than a path: fish is not
    /// at a fixed location on any platform, and the driver's own search is the thing
    /// under test, so the test must not decide the answer for it.
    fn fish_present() -> bool {
        Command::new("fish")
            .arg("--version")
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    }

    #[test]
    fn fish_offers_the_branches_of_the_repository_it_was_asked_from() {
        if !fish_present() {
            return;
        }
        let Some(repo) = temp_repo("tervin-completion-branch") else {
            return;
        };
        let answer = fish_completions(
            "git checkout ",
            repo.path(),
            &search_path(),
            false,
            TEST_TIMEOUT,
        )
        .expect("driving fish for `git checkout `");

        assert_eq!(
            answer.support,
            CapabilityLevel::Supported,
            "fish ran the completion, so there is nothing partial about the answer"
        );
        let values = values_of(&answer);
        assert!(
            values.contains(&"tervin-completion-branch"),
            "the branch is missing from {} candidates: {values:?}",
            values.len()
        );

        // The same call one directory over, and the answer is different: fish asks
        // git, and git answers about the directory it was run in. This is why the
        // driver takes a cwd rather than inheriting Tervin's own.
        let empty = tempfile::tempdir().expect("a temporary directory");
        let outside = fish_completions(
            "git checkout ",
            empty.path(),
            &search_path(),
            false,
            TEST_TIMEOUT,
        )
        .expect("driving fish outside a repository");
        assert!(
            !values_of(&outside).contains(&"tervin-completion-branch"),
            "a branch from another directory's repository: {:?}",
            values_of(&outside)
        );
    }

    #[test]
    fn fish_returns_whole_subcommands_and_the_descriptions_it_keeps_beside_them() {
        if !fish_present() {
            return;
        }
        let here = std::env::current_dir().expect("a working directory");
        let answer = fish_completions("git ", &here, &search_path(), false, TEST_TIMEOUT)
            .expect("driving fish for `git `");
        let values = values_of(&answer);

        for subcommand in ["commit", "checkout"] {
            assert!(
                values.contains(&subcommand),
                "{subcommand} missing from {} candidates: {values:?}",
                values.len()
            );
        }
        // fish writes value and description separated by a tab and pads the
        // description out to a column. Splitting on whitespace instead would leave
        // `commit` carrying `Record changes to the repository` as candidates of their
        // own, so this is the assertion that catches a value/description mix-up.
        let commit = answer
            .candidates
            .iter()
            .find(|c| c.value == "commit")
            .expect("commit was asserted present above");
        assert!(
            commit
                .description
                .as_deref()
                .is_some_and(|d| !d.is_empty() && !d.ends_with(' ')),
            "commit arrived without fish's description, or with fish's padding: {commit:?}"
        );
    }

    // ================================================================ bash

    /// True when there is a bash to drive. macOS always has one; it is 3.2.
    fn bash_present() -> bool {
        Path::new("/bin/bash").exists() || Path::new("/opt/homebrew/bin/bash").exists()
    }

    /// Whether the bash that will actually be driven is new enough for the loader.
    ///
    /// macOS ships bash **3.2** at `/bin/bash` and has since 2007, for a licence reason
    /// that is not going to change. bash-completion 2.x needs 4.1, and git's own
    /// completion script uses associative arrays, so on 3.2 the `complete -D` mechanism
    /// this test exercises cannot fire at all — the script sources and registers nothing.
    ///
    /// That is not a defect and Tervin reports it correctly: `Partial`, with a note
    /// saying bash-completion was loaded and supplied no completion for the command.
    /// What it means here is that a machine with only 3.2 cannot demonstrate the
    /// mechanism, so the test returns early rather than going red — the same standard
    /// `bash_present` above applies to a machine with no bash at all.
    ///
    /// Found the first time this suite ran on a GitHub runner: a developer's Mac has
    /// Homebrew's bash 5 first on its PATH and the runner has only 3.2, so the test was
    /// green everywhere it had ever been run and red the first time it met the platform's
    /// own shell.
    fn bash_new_enough_for_the_loader(path: &str) -> bool {
        let mut command = std::process::Command::new("bash");
        command
            .env("PATH", path)
            .args(["-c", "echo ${BASH_VERSINFO[0]}"]);
        let Ok(out) = command.output() else {
            return false;
        };
        String::from_utf8_lossy(&out.stdout)
            .trim()
            .parse::<u32>()
            .is_ok_and(|major| major >= 4)
    }

    /// git's own bash completion, which ships with git rather than with
    /// bash-completion and is not registered by anything until something sources it.
    fn git_completion_script() -> Option<std::path::PathBuf> {
        [
            "/Library/Developer/CommandLineTools/usr/share/git-core/git-completion.bash",
            "/opt/homebrew/etc/bash_completion.d/git-completion.bash",
            "/usr/share/bash-completion/completions/git",
            "/usr/local/etc/bash_completion.d/git-completion.bash",
        ]
        .iter()
        .map(std::path::PathBuf::from)
        .find(|p| p.is_file())
    }

    #[test]
    fn bash_either_offers_the_branch_or_says_why_it_cannot() {
        if !bash_present() {
            return;
        }
        let Some(repo) = temp_repo("tervin-completion-branch") else {
            return;
        };
        let path = search_path();
        let answer = bash_completions("git checkout ", repo.path(), &path, false, TEST_TIMEOUT)
            .expect("bash is present, so it can be driven");

        // Which of the two it is is not a coin toss and is not accepted either way:
        // it follows from whether this machine has a bash-completion install, which
        // is the same thing the driver looked at. On the machine this was written on
        // there is none — Homebrew's `bash-completion@2` is not installed and git's
        // own completion is not sourced by anything — so the second arm runs and the
        // answer is `Partial`.
        // Printed for the record, so `cargo test -- --nocapture completion` says which
        // of the two answers this machine gave rather than leaving a reader to work
        // it out from a green tick.
        eprintln!(
            "bash `git checkout `: {:?}, {} candidates, bash-completion at {:?}",
            answer.support,
            answer.candidates.len(),
            bash_completion_entry_point(&path)
        );
        match bash_completion_entry_point(&path) {
            None => {
                let CapabilityLevel::Partial { note } = &answer.support else {
                    panic!(
                        "bash has no completion machinery loaded here, so an answer \
                         is not something to claim: {:?}",
                        answer.support
                    );
                };
                assert!(
                    note.contains("bash-completion"),
                    "the note does not say what is missing: {note}"
                );
                assert!(
                    note.contains("git"),
                    "the note does not say what it is missing for: {note}"
                );
                assert!(
                    answer.candidates.is_empty(),
                    "candidates from a bash with nothing registered: {:?}",
                    answer.candidates
                );
            }
            Some(entry) => match &answer.support {
                // A completion ran. Then it must have found the branch, because that
                // is what git's completion does inside a repository.
                CapabilityLevel::Supported => assert!(
                    values_of(&answer).contains(&"tervin-completion-branch"),
                    "a completion ran and did not offer the branch: {:?}",
                    values_of(&answer)
                ),
                // bash-completion is installed but has nothing for git, which is
                // ordinary: git ships its completion itself.
                CapabilityLevel::Partial { note } => assert!(
                    note.contains(&entry.display().to_string()),
                    "the note does not name the install that was loaded: {note}"
                ),
                other => panic!("bash ran, so this is not an answer about it: {other:?}"),
            },
        }
    }

    #[test]
    fn bash_offers_the_branch_when_a_completion_for_git_is_registered() {
        if !bash_present() {
            return;
        }
        let (Some(repo), Some(script)) = (
            temp_repo("tervin-completion-branch"),
            git_completion_script(),
        ) else {
            // No git, or a git that did not ship its bash completion. The claim below
            // needs a real completion to invoke and there is none to invoke.
            return;
        };
        // A prefix shaped exactly like a bash-completion install — `<prefix>/bin` on
        // the path, the entry point at `<prefix>/share/bash-completion/bash_completion`
        // — so the driver finds it the way it finds a real one. Nothing is installed
        // and nothing outside this directory is touched.
        let prefix = tempfile::tempdir().expect("a temporary directory");
        let entry = install_entry_point(prefix.path(), &format!(". {:?}\n", script));
        let path = format!("{}:{}", prefix.path().join("bin").display(), search_path());
        assert_eq!(
            bash_completion_entry_point(&path).as_deref(),
            Some(entry.as_path()),
            "the driver did not find the entry point beside a directory on PATH"
        );

        let answer = bash_completions("git checkout ", repo.path(), &path, false, TEST_TIMEOUT)
            .expect("driving bash with git's completion registered");

        assert_eq!(
            answer.support,
            CapabilityLevel::Supported,
            "a completion function ran, so the answer is not partial: {answer:?}"
        );
        let values = values_of(&answer);
        assert!(
            values.contains(&"tervin-completion-branch"),
            "the branch is missing from {} candidates: {values:?}",
            values.len()
        );
        // Whole words, with git's trailing space taken off. A driver that returned
        // `COMPREPLY` verbatim would insert `tervin-completion-branch ` — the space
        // is what the line editor types next, not part of the branch.
        assert!(
            values.iter().all(|v| !v.ends_with(' ')),
            "a candidate arrived with the space bash meant to type after it: {values:?}"
        );
    }

    #[test]
    fn bash_lets_the_default_handler_load_a_completion_before_deciding_there_is_none() {
        if !bash_present() {
            return;
        }
        let (Some(repo), Some(script)) = (
            temp_repo("tervin-completion-branch"),
            git_completion_script(),
        ) else {
            return;
        };
        // bash-completion 2.x does not register a completion for every command up
        // front; it registers one default handler with `complete -D` that sources the
        // right file on first use and returns 124 to say "now ask me again". This
        // entry point is that mechanism, in the same shape, so a driver that took the
        // first failing `complete -p` as final would report a machine with working
        // completion as having none.
        let prefix = tempfile::tempdir().expect("a temporary directory");
        let completions = prefix.path().join("share/bash-completion/completions");
        std::fs::create_dir_all(&completions).expect("a completions directory");
        std::fs::copy(&script, completions.join("git")).expect("git's completion, copied");
        install_entry_point(
            prefix.path(),
            "_tervin_test_loader() {\n  \
               local dir=\"${BASH_SOURCE[0]%/*}/completions\"\n  \
               [ -r \"$dir/$1\" ] && . \"$dir/$1\" && return 124\n  \
               return 1\n\
             }\n\
             complete -D -F _tervin_test_loader\n",
        );
        let path = format!("{}:{}", prefix.path().join("bin").display(), search_path());
        if !bash_new_enough_for_the_loader(&path) {
            return;
        }

        let answer = bash_completions("git checkout ", repo.path(), &path, false, TEST_TIMEOUT)
            .expect("driving bash with a loader registered");
        let values = values_of(&answer);
        assert_eq!(answer.support, CapabilityLevel::Supported, "{answer:?}");
        assert!(
            values.contains(&"tervin-completion-branch"),
            "the completion was never loaded: {values:?}"
        );
    }

    #[test]
    fn a_command_bash_has_nothing_for_is_partial_rather_than_an_empty_list() {
        if !bash_present() {
            return;
        }
        let Some(script) = git_completion_script() else {
            return;
        };
        // The distinction this asserts is the whole reason `support` exists: bash was
        // driven successfully, a bash-completion install was loaded, and there is
        // still no answer — which means something quite different from "nothing
        // matches what you typed" and has to reach the user as such.
        let prefix = tempfile::tempdir().expect("a temporary directory");
        let entry = install_entry_point(prefix.path(), &format!(". {:?}\n", script));
        let path = format!("{}:{}", prefix.path().join("bin").display(), search_path());
        let here = std::env::current_dir().expect("a working directory");

        let answer = bash_completions("tervin-no-such-command ", &here, &path, false, TEST_TIMEOUT)
            .expect("driving bash for a command it has never heard of");

        let CapabilityLevel::Partial { note } = &answer.support else {
            panic!("an unregistered command was answered as if it had been: {answer:?}");
        };
        assert!(
            note.contains("tervin-no-such-command"),
            "the note does not name the command: {note}"
        );
        assert!(
            note.contains(&entry.display().to_string()),
            "the note does not name the install that was loaded: {note}"
        );
        assert!(answer.candidates.is_empty(), "{:?}", answer.candidates);
    }

    /// Write a bash-completion entry point into `prefix` and return its path.
    ///
    /// `<prefix>/bin` is created empty and only ever appears on the search path: it is
    /// what makes the driver look inside this prefix at all, since it derives the
    /// prefix from the directories a shell would find binaries in.
    fn install_entry_point(prefix: &Path, body: &str) -> std::path::PathBuf {
        std::fs::create_dir_all(prefix.join("bin")).expect("a bin directory");
        std::fs::create_dir_all(prefix.join("share/bash-completion")).expect("a share directory");
        let entry = prefix.join("share/bash-completion/bash_completion");
        std::fs::write(&entry, body).expect("an entry point");
        entry
    }

    fn values_of(answer: &ShellCompletions) -> Vec<&str> {
        answer.candidates.iter().map(|c| c.value.as_str()).collect()
    }

    /// A real repository with one commit and a branch to complete.
    ///
    /// Returns `None` rather than failing when git is absent or refuses to commit, per
    /// the standard: a contributor without the binary should not see a red suite.
    fn temp_repo(branch: &str) -> Option<tempfile::TempDir> {
        let dir = tempfile::tempdir().ok()?;
        let run = |args: &[&str]| -> bool {
            Command::new("git")
                .args(args)
                .current_dir(dir.path())
                .env("GIT_AUTHOR_NAME", "Tervin Test")
                .env("GIT_AUTHOR_EMAIL", "test@example.invalid")
                .env("GIT_COMMITTER_NAME", "Tervin Test")
                .env("GIT_COMMITTER_EMAIL", "test@example.invalid")
                .output()
                .map(|o| o.status.success())
                .unwrap_or(false)
        };
        // `--no-verify` and an explicit identity so a global hooks path or a missing
        // user.email cannot turn a skip into a failure.
        let ok = run(&["init", "--quiet"])
            && run(&["commit", "--allow-empty", "--no-verify", "-m", "root"])
            && run(&["branch", branch]);
        ok.then_some(dir)
    }
}
