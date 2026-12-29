//! `--help` parsing: what it reads, and — the part that matters — when it runs.
//!
//! Two kinds of claim live here and they are checked in two different ways.
//!
//! **The parser is a pure function over text, so it is tested against text.** Fixtures
//! are the right shape of real thing here: the input to `parse_help` *is* a string, and
//! a fixture captured from a real program is that string exactly. The three under
//! `tests/fixtures/help/` were captured on this machine, unedited:
//!
//! | file | command | version |
//! |---|---|---|
//! | `cargo-build.txt` | `cargo build --help` | cargo 1.97.1 (clap) |
//! | `python-http-server.txt` | `python3 -m http.server --help` | Python 3.12.10 (argparse) |
//! | `gofmt.txt` | `gofmt --help` | go 1.26.4 (the `flag` package) |
//!
//! `gofmt --help` writes those ten lines to stderr and nothing to stdout, which is why
//! the runner reads both streams.
//!
//! **The gate is not about text at all, so it is tested by running something.** The
//! claim is "nothing was executed", and the only way to make that fail loudly is a
//! program that leaves a mark when it runs. `Probe` writes its own argv to a file beside
//! itself, is put on a search path of its own, and a completion is then requested for a
//! command line the shell cannot answer — driving a real `/bin/zsh` on a real pty, the
//! same as in production. With the setting off that file must not exist; with it on it
//! must, holding exactly `--help`, and the answer must carry the one flag that appears
//! nowhere but in that probe's own help.
//!
//! Grouped under `mod help_parse` so that `cargo test -p shell-integration -- help_parse`
//! runs all of it. A filter matches the test *path*, and names like
//! `nothing_is_executed_while_the_setting_is_off` are claims about the feature rather
//! than about a file — the right names, in the wrong place for one command to find.

mod help_parse {
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::time::{Duration, Instant};

    use shell_integration::completion::{completions_from_within, CompletionShell};
    use shell_integration::help_parse::{HelpOutcome, HELP_TIMEOUT};
    use shell_integration::{
        fall_back_to_help, fall_back_to_help_within, help_completions, parse_help, HelpParsing,
        ShellCompletion, ShellCompletions,
    };
    use tervin_core::CapabilityLevel;

    // ============================================================ the parser

    /// Everything the fixture's help states, as `value` -> `description`.
    fn flags(text: &str) -> Vec<(String, Option<String>)> {
        parse_help(text)
            .into_iter()
            .map(|f| (f.value, f.description))
            .collect()
    }

    fn description_of(text: &str, flag: &str) -> Option<String> {
        flags(text)
            .into_iter()
            .find(|(value, _)| value == flag)
            .unwrap_or_else(|| panic!("{flag} is not in the parsed help:\n{:#?}", flags(text)))
            .1
    }

    #[test]
    fn clap_flags_arrive_with_the_description_printed_beside_them() {
        let help = include_str!("fixtures/help/cargo-build.txt");
        let values: Vec<String> = flags(help).into_iter().map(|(v, _)| v).collect();

        // A long form, a short form, and the pairing of the two on one line.
        assert!(values.contains(&"--release".to_string()), "{values:?}");
        assert!(values.contains(&"-r".to_string()), "{values:?}");
        assert_eq!(
            description_of(help, "--release").as_deref(),
            Some("Build artifacts in release mode, with optimizations"),
        );

        // The metavariable is not a candidate, and it does not stop the flag being one:
        // `-j, --jobs <N>` is two flags and an argument, not three flags.
        assert!(values.contains(&"--jobs".to_string()), "{values:?}");
        assert!(!values.iter().any(|v| v.contains('<')), "{values:?}");
        // `--target [<TRIPLE>]` keeps its name and drops the bracketed argument, which
        // is the case that would otherwise insert `--target` as `--target[<TRIPLE>]`.
        assert!(values.contains(&"--target".to_string()), "{values:?}");
        // `-v, --verbose...` — the ellipsis is arity, not part of what gets typed.
        assert!(values.contains(&"--verbose".to_string()), "{values:?}");
        assert!(!values.contains(&"--verbose...".to_string()), "{values:?}");
        // A single-dash long name, which clap uses for unstable flags: `-Z <FLAG>`.
        assert!(values.contains(&"-Z".to_string()), "{values:?}");

        // `Usage: cargo build [OPTIONS]` and `Run 'cargo help build' …` are prose. The
        // only guard against them is that a line has to start with a dash to be read
        // at all, so the count is what says the guard held: 40-odd flags, not 40-odd
        // flags and a handful of words out of two sentences.
        assert!(
            values.iter().all(|v| v.starts_with('-')),
            "something that is not a flag was read as one: {values:?}"
        );
    }

    #[test]
    fn argparse_descriptions_wrapped_onto_the_next_line_are_still_read() {
        let help = include_str!("fixtures/help/python-http-server.txt");
        let values: Vec<String> = flags(help).into_iter().map(|(v, _)| v).collect();

        // argparse breaks the line when the flags and their metavariables are wider
        // than its column, so `-b ADDRESS, --bind ADDRESS` has its description one line
        // below and indented. Both forms have to end up carrying it.
        assert_eq!(
            description_of(help, "--bind").as_deref(),
            Some("bind to this address (default: all interfaces)"),
        );
        assert_eq!(
            description_of(help, "-b").as_deref(),
            Some("bind to this address (default: all interfaces)"),
        );
        // ...and the ordinary same-line case in the same output still works.
        assert_eq!(
            description_of(help, "--help").as_deref(),
            Some("show this help message and exit"),
        );

        // `port` is a positional argument, listed the same way with the same
        // indentation. It is not something to insert after a dash.
        assert!(!values.contains(&"port".to_string()), "{values:?}");
        // The `usage:` line at the top is full of `[-h] [--cgi] [-b ADDRESS]`, and none
        // of those brackets may be read as a flag with a bracket in its name.
        assert!(
            values.iter().all(|v| !v.contains('[') && !v.contains(']')),
            "{values:?}"
        );
    }

    #[test]
    fn both_of_the_go_flag_packages_shapes_parse() {
        let help = include_str!("fixtures/help/gofmt.txt");
        let values: Vec<String> = flags(help).into_iter().map(|(v, _)| v).collect();

        // Shape one: flag, tab, description, all on one line.
        assert_eq!(
            description_of(help, "-d").as_deref(),
            Some("display diffs instead of rewriting files"),
        );
        // Shape two: the flag and its type on one line, the description indented on the
        // next. Every Go flag that takes a value prints this way.
        assert_eq!(
            description_of(help, "-cpuprofile").as_deref(),
            Some("write cpu profile to this file"),
        );
        assert_eq!(
            description_of(help, "-r").as_deref(),
            Some("rewrite rule (e.g., 'a[b:len(a)] -> a[b:]')"),
        );
        // `string` on `-cpuprofile string` is the type, not a second flag.
        assert!(!values.contains(&"string".to_string()), "{values:?}");
        assert_eq!(values.len(), 7, "{values:?}");
    }

    // ============================================================ the gate

    /// A program that leaves a mark when it runs.
    ///
    /// The mark is written beside the binary by the binary, rather than to a path the
    /// test hands it: an assertion about a file the test wrote would prove only that
    /// the test ran. What it writes is its own argv, so one file answers both of the
    /// questions worth asking — whether it was started at all, and what it was given.
    struct Probe {
        dir: tempfile::TempDir,
        name: String,
    }

    /// The first thing every probe does: record the arguments it was called with.
    const RECORD_ARGV: &str = "printf '%s\\n' \"$@\" > \"$(dirname \"$0\")/argv\"";

    impl Probe {
        /// A probe on its own search path, printing `help` when it runs.
        fn new(name: &str, help: &str) -> Probe {
            Probe::written(
                name,
                &format!("{RECORD_ARGV}\ncat <<'TERVIN_HELP_EOF'\n{help}\nTERVIN_HELP_EOF\n"),
            )
        }

        /// A probe that writes without end instead of printing help.
        fn endless(name: &str, line: &str) -> Probe {
            // `yes` repeats its argument until it is stopped, which is exactly what a
            // program that does not implement `--help` and takes it as an argument
            // does — `yes --help` on macOS being the original of this case.
            Probe::written(name, &format!("{RECORD_ARGV}\nexec yes '{line}'\n"))
        }

        fn written(name: &str, body: &str) -> Probe {
            let dir = tempfile::tempdir().expect("a temporary directory");
            let path = dir.path().join(name);
            fs::write(&path, format!("#!/bin/sh\n{body}")).expect("writing the probe");
            executable(&path);
            Probe {
                dir,
                name: name.to_string(),
            }
        }

        /// A search path with the probe on it, ahead of the machine's own.
        fn search_path(&self) -> String {
            format!(
                "{}:{}",
                self.dir.path().display(),
                std::env::var("PATH").unwrap_or_default()
            )
        }

        /// Whether the probe was executed. The whole point of the type.
        fn ran(&self) -> bool {
            self.dir.path().join("argv").exists()
        }

        /// What it was called with, in order.
        fn argv(&self) -> Vec<String> {
            fs::read_to_string(self.dir.path().join("argv"))
                .expect("the probe recorded no argv")
                .lines()
                .map(str::to_string)
                .collect()
        }
    }

    fn executable(path: &Path) {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o755)).expect("chmod +x");
    }

    /// What a probe prints: one flag nothing else on the machine would offer.
    const PROBE_HELP: &str = "Usage: tervin-help-probe [OPTIONS]\n\n\
         Options:\n  \
         -s, --sentinel <VALUE>  Stated only by this probe's own help\n      \
         --dry-run               Print what would happen and stop\n";

    /// The deadline for a probe that has to be *observed running*, rather than timed.
    ///
    /// [`HELP_TIMEOUT`] is one second because a menu is opening and a person is waiting
    /// on it, and it stays that way. It is the wrong deadline for a claim about what the
    /// answer contains: `cargo test --workspace` runs fifty-odd binaries at once, many of
    /// them spawning shells and pseudo-terminals of their own, and under that load the
    /// second expired before `/bin/sh` had been scheduled — so
    /// `what_the_shell_said_survives_a_help_run_that_found_nothing` failed on a full run
    /// and passed on its own, reporting the machine's load as a defect.
    ///
    /// Thirty seconds is not a latency any user pays; it is a bound on a hang, chosen so
    /// that a probe which genuinely never runs still fails this test rather than wedging
    /// the suite.
    ///
    /// This doc comment used to say that
    /// `a_program_that_writes_without_end_is_cut_off_rather_than_waited_out` keeps
    /// [`HELP_TIMEOUT`] because it is a claim about the clock. That was wrong twice
    /// over, and it failed on the next full run. It is not a claim about the clock but
    /// about which of two mechanisms ended a read, and the variant answers that on its
    /// own — a deadline yields `Failed` and only the cap yields `Ran`. Worse, keeping
    /// the shipped second made the two mechanisms race: under contention the deadline
    /// expired before the cap filled, and the test called that a broken cap. It takes
    /// `UNDER_LOAD` now, which is what leaves the cap as the only thing that can have
    /// produced an answer.
    ///
    /// The two tests that drive a real zsh take it as well, and for a longer chain of
    /// the same reason. `complete` below asks the shipped entry point, so there are two
    /// executions between the keystroke and the claim — the pty'd zsh under
    /// [`DEFAULT_TIMEOUT`](shell_integration::completion::DEFAULT_TIMEOUT), then the
    /// probe under [`HELP_TIMEOUT`] — and under a full-workspace run either can expire.
    /// `turning_the_setting_on_is_what_runs_the_program` failed three separate ways from
    /// that one cause: the shell driver timing out, which surfaced as
    /// `driving zsh … failed`; the probe killed before `/bin/sh` had written its argv,
    /// which reads as *the probe was not executed* and so accuses the gate of the
    /// opposite of what it did; and the probe killed after that and before its help
    /// arrived, which reads as an empty answer. None of the three is a claim this test
    /// makes. It asks whether turning the setting on is what runs the program, and that
    /// is a question about a gate rather than about a clock, so both deadlines are the
    /// bound-on-a-hang kind here — which is what
    /// [`completions_from_within`](shell_integration::completion::completions_from_within)
    /// exists to let a caller say.
    ///
    /// What still takes [`HELP_TIMEOUT`] is
    /// `a_line_that_is_not_asking_about_a_flag_runs_nothing`, and that one is safe under
    /// any load because it is refused before anything is spawned — the deadline it is
    /// handed is never consulted.
    const UNDER_LOAD: Duration = Duration::from_secs(30);

    /// The zsh that will be driven, or `None` on a machine without one.
    ///
    /// Returned rather than asserted: a contributor without zsh should see a skipped
    /// claim, not a red suite.
    fn zsh() -> Option<PathBuf> {
        ["/bin/zsh", "/usr/bin/zsh", "/usr/local/bin/zsh"]
            .iter()
            .map(PathBuf::from)
            .find(|p| p.exists())
    }

    /// Ask for completions the way the product does: through the shell, then whatever
    /// the setting allows afterwards.
    ///
    /// `cwd` is an empty directory on purpose. `zsh -f` has no completion spec for the
    /// probe, so compsys falls through to completing filenames — and in an empty
    /// directory there are none, which is the "your shell had nothing for this line"
    /// state the fallback exists for.
    ///
    /// Both deadlines are [`UNDER_LOAD`] rather than the shipped pair, and the constant
    /// says why: what is being asked of this path is which of two gates decided, not how
    /// long either took.
    fn complete(probe: &Probe, line: &str, cwd: &Path, help: HelpParsing) -> ShellCompletions {
        let Some(zsh) = zsh() else {
            unreachable!("callers check for zsh first")
        };
        completions_from_within(
            &CompletionShell::Zsh(zsh),
            line,
            cwd,
            &probe.search_path(),
            help,
            UNDER_LOAD,
            UNDER_LOAD,
        )
        .unwrap_or_else(|e| panic!("driving zsh for {line:?} failed: {e}"))
    }

    #[test]
    fn nothing_is_executed_while_the_setting_is_off() {
        if zsh().is_none() {
            return;
        }
        let probe = Probe::new("tervin-help-probe", PROBE_HELP);
        let empty = tempfile::tempdir().expect("a temporary directory");

        let answer = complete(
            &probe,
            "tervin-help-probe --s",
            empty.path(),
            HelpParsing::Off,
        );

        // The claim, and it is about the filesystem rather than about the answer: the
        // probe is on `PATH`, the shell had nothing to say about it, and the setting is
        // off — so the binary must not have been started.
        assert!(
            !probe.ran(),
            "the probe was executed with `--help` parsing off"
        );
        assert_eq!(answer.help_program, None);
        assert!(
            !answer
                .candidates
                .iter()
                .any(|c| c.value.starts_with("--sentinel")),
            "a flag arrived that only the probe's own help states: {:?}",
            answer.candidates
        );
    }

    #[test]
    fn turning_the_setting_on_is_what_runs_the_program() {
        if zsh().is_none() {
            return;
        }
        let probe = Probe::new("tervin-help-probe", PROBE_HELP);
        let empty = tempfile::tempdir().expect("a temporary directory");

        let answer = complete(
            &probe,
            "tervin-help-probe --s",
            empty.path(),
            HelpParsing::On,
        );

        assert!(
            probe.ran(),
            "the probe was not executed with the setting on"
        );
        // What the same run says of an option already typed (#1008).
        let typed = complete(
            &probe,
            "tervin-help-probe --dry-run --s",
            empty.path(),
            HelpParsing::On,
        );
        assert_eq!(typed.options[0].option, "--dry-run");
        assert!(typed.options[0].help.is_some(), "{:?}", typed.options);
        // What it was handed, which is the other half of "it ran". `--help` and nothing
        // else: not `-h`, which several common tools read as `--human-readable`, and
        // not a word of what the user typed. A program about to be run gets the one
        // argument the question is being asked with.
        assert_eq!(probe.argv(), ["--help"]);
        // Not merely "something came back": this flag exists nowhere but in the text
        // that probe prints, so it could only have come from running it.
        let sentinel = answer
            .candidates
            .iter()
            .find(|c| c.value == "--sentinel")
            .unwrap_or_else(|| panic!("--sentinel is missing from {:?}", answer.candidates));
        assert_eq!(
            sentinel.description.as_deref(),
            Some("Stated only by this probe's own help")
        );
        // `--dry-run` is in the same help text and does not match what was typed. The
        // shell drivers all filter before answering; this one has to as well, or the
        // menu's behaviour would depend on which source answered.
        assert!(
            !answer.candidates.iter().any(|c| c.value == "--dry-run"),
            "{:?}",
            answer.candidates
        );
        // The answer says a program was run to produce it. Without this the UI would
        // credit the user's shell with flags it never knew.
        assert_eq!(
            answer.help_program.as_deref(),
            Some(probe.dir.path().join(&probe.name).display().to_string()).as_deref(),
        );
        assert_eq!(answer.support, CapabilityLevel::Supported);
    }

    #[test]
    fn a_command_the_shell_answered_is_never_executed() {
        let probe = Probe::new("tervin-help-probe", PROBE_HELP);
        let empty = tempfile::tempdir().expect("a temporary directory");

        // The other half of the gate, and the half that decides how often this feature
        // starts a process at all. The setting is on and the word is a flag; the only
        // thing standing between the probe and being run is that the shell already had
        // something to offer.
        let from_the_shell = ShellCompletions {
            candidates: vec![ShellCompletion {
                value: "--sentinel".to_string(),
                description: None,
            }],
            support: CapabilityLevel::Supported,
            help_program: None,
            options: Vec::new(),
        };
        let answer = fall_back_to_help(
            from_the_shell.clone(),
            "tervin-help-probe --s",
            empty.path(),
            &probe.search_path(),
            HelpParsing::On,
        );

        assert!(
            !probe.ran(),
            "a command the shell had already answered was executed anyway"
        );
        assert_eq!(answer, from_the_shell);
    }

    #[test]
    fn what_the_shell_said_survives_a_help_run_that_found_nothing() {
        // bash on a stock macOS explains that nothing is registered for the command, and
        // a shell with no driver explains that Tervin could not ask at all. Both are
        // still true after a program has been run, and the run is the only thing the
        // user cannot see for themselves — so the answer has to carry both, rather than
        // the second overwriting the first.
        let probe = Probe::new(
            "tervin-silent-probe",
            "Usage: tervin-silent-probe\n\nThis program states no flags at all.\n",
        );
        let empty = tempfile::tempdir().expect("a temporary directory");
        let from_the_shell = ShellCompletions {
            candidates: Vec::new(),
            support: CapabilityLevel::partial(
                "bash has nothing registered for 'tervin-silent-probe'.",
            ),
            help_program: None,
            options: Vec::new(),
        };

        // `UNDER_LOAD` rather than `HELP_TIMEOUT`: the claim below is that the run
        // happened and both halves of the sentence survived it, which is a claim about
        // composition and not about latency. See the constant.
        let answer = fall_back_to_help_within(
            from_the_shell,
            "tervin-silent-probe --s",
            empty.path(),
            &probe.search_path(),
            HelpParsing::On,
            UNDER_LOAD,
        );

        assert!(
            probe.ran(),
            "the probe did not run within {UNDER_LOAD:?}, so there is no execution for the \
             rest of this claim to be about"
        );
        assert!(answer.candidates.is_empty(), "{:?}", answer.candidates);
        let note = answer.support.note().unwrap_or_default();
        assert!(note.contains("bash has nothing registered"), "{note}");
        assert!(
            note.contains("found no flags stated in its output"),
            "{note}"
        );
        // And the execution is on the record even though it produced nothing, which is
        // what stops "the shell had nothing" from being the whole story.
        assert!(answer.help_program.is_some(), "{answer:?}");
    }

    #[test]
    fn a_line_that_is_not_asking_about_a_flag_runs_nothing() {
        let probe = Probe::new("tervin-help-probe", PROBE_HELP);
        let empty = tempfile::tempdir().expect("a temporary directory");
        let path = probe.search_path();

        for line in [
            // Completing a filename or a subcommand: the parser reads flags, so this
            // would pay for an execution and have nothing to answer with.
            "tervin-help-probe src/",
            "tervin-help-probe ",
            // The command word itself is still being typed.
            "tervin-help-pro",
            // A path rather than a name on the search path.
            "./tervin-help-probe --s",
            // Nothing by that name to run.
            "tervin-absent-command --s",
        ] {
            let outcome = help_completions(line, empty.path(), &path, HELP_TIMEOUT);
            assert!(
                matches!(outcome, HelpOutcome::NotRun { .. }),
                "{line:?} was not refused: {outcome:?}"
            );
        }
        assert!(!probe.ran(), "one of those lines started the probe");
    }

    #[test]
    fn a_program_that_writes_without_end_is_cut_off_rather_than_waited_out() {
        let probe = Probe::endless("tervin-endless-probe", "  --forever  Never stops");
        let empty = tempfile::tempdir().expect("a temporary directory");

        let started = Instant::now();
        let outcome = help_completions(
            "tervin-endless-probe --f",
            empty.path(),
            &probe.search_path(),
            // `UNDER_LOAD` rather than `HELP_TIMEOUT`, and the generous deadline is what
            // makes the claim below discriminating rather than what weakens it. Which
            // mechanism ended the read is answered by the variant, not by the clock: the
            // deadline yields `Failed`, and only the size cap can yield `Ran`. With the
            // shipped second, filling the cap and expiring the deadline are the same
            // order of magnitude under a full-workspace run — this failed there with
            // `Failed { reason: "it had not finished after 1000 ms" }`, which reports
            // contention as a broken cap. Given thirty seconds, an answer that still
            // arrives can only have come from the cap.
            UNDER_LOAD,
        );
        let took = started.elapsed();

        // `Ran`, not `Failed`: the size cap ended the read, so this is an answer rather
        // than a program that had to be waited out and killed.
        let HelpOutcome::Ran { candidates, .. } = &outcome else {
            panic!("an endless program was not read to the cap: {outcome:?}");
        };
        // A bound on a hang rather than a latency anyone pays. An endless program read
        // to a fixed byte cap finishes in milliseconds; if this ever approaches the
        // deadline, the cap has stopped ending the read.
        assert!(
            took < UNDER_LOAD,
            "reading stopped at the deadline rather than at the cap, after {took:?}"
        );
        // Deduplicated on the way out, so several thousand identical lines are one
        // candidate. A menu is not a place to put a repeated flag.
        assert_eq!(
            candidates
                .iter()
                .map(|c| c.value.as_str())
                .collect::<Vec<_>>(),
            ["--forever"],
        );
        assert!(took < Duration::from_secs(5), "{took:?}");
    }
}
