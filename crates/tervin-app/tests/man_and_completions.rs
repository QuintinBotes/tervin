//! The CLI surface, its manual and its completions, held to one table.
//!
//! `tervin_app::cli::SURFACE` is the single list of words the binary answers before
//! the app starts, and three renderers read it: the usage text, `tervin(1)` and the
//! completion scripts. What this file drives is the two directions that table could
//! drift in. Every word the table declares is fed through the *real binary* —
//! `env!("CARGO_BIN_EXE_tervin")`, the executable a user runs — and must be
//! recognised; and the dispatch sources are scanned for word literals, so a verb
//! matched anywhere but against the table's constants is named by a failure rather
//! than shipped undocumented.
//!
//! The completions are loaded by the real shells, per the testing standard: a script
//! zsh's own `compinit` refuses is not a completion, whatever a string assertion
//! says. A shell that is not installed early-returns rather than failing, so a
//! contributor without `fish` does not see a red suite.
//!
//! What no test here can drive: a fabricated *first* word. `tervin quux` opens the
//! workspace by design — that is what a bare `tervin` means — and a test that opened
//! a window headless would hang the suite. The fabricated probes stop at the verb
//! level, where a refusal is the contract.

use std::path::{Path, PathBuf};
use std::process::Command;
use tervin_app::cli;

fn tervin() -> PathBuf {
    PathBuf::from(env!("CARGO_BIN_EXE_tervin"))
}

struct Ran {
    code: Option<i32>,
    stdout: String,
    stderr: String,
}

/// Run the real binary with `HOME` pointed somewhere disposable.
///
/// The daemon verbs compute their socket from `paths::socket_dir`, which hangs off
/// `HOME` — a probe against the developer's real home would answer about whatever
/// daemon they happen to be running, and `stop` would be a test ending it.
fn run(home: &Path, args: &[&str]) -> Ran {
    let out = Command::new(tervin())
        .args(args)
        .env("HOME", home)
        .output()
        .expect("could not run the tervin binary");
    Ran {
        code: out.status.code(),
        stdout: String::from_utf8_lossy(&out.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&out.stderr).into_owned(),
    }
}

/// Whether `name` starts at all, so an absent shell skips rather than fails.
fn installed(name: &str) -> bool {
    Command::new(name)
        .arg("--version")
        .output()
        .is_ok_and(|out| out.status.success())
}

#[test]
fn the_man_page_and_the_parser_cannot_disagree() {
    let home = tempfile::tempdir().expect("could not make a scratch home");

    // The page, from the binary rather than the renderer, so what is asserted is what
    // `man1/tervin.1` will hold after a formula install.
    let man = run(home.path(), &["man"]);
    assert_eq!(man.code, Some(0), "`tervin man` failed: {}", man.stderr);
    let page = man.stdout;

    // Direction one: everything the table declares is in the page. Flags are checked
    // in their roff spelling because the page escapes hyphens.
    for word in cli::SURFACE {
        assert!(
            page.contains(word.word),
            "tervin(1) never names `{}`",
            word.word
        );
        for verb in word.verbs {
            assert!(
                page.contains(verb.verb),
                "tervin(1) never names `{} {}`",
                word.word,
                verb.verb
            );
            for flag in verb.flags {
                assert!(
                    page.contains(&flag.flag.replace('-', "\\-")),
                    "tervin(1) never names `{}`",
                    flag.flag
                );
            }
        }
    }

    // Direction one, other half: everything the table declares, the real parser
    // accepts. Each probe is chosen to leave nothing behind — `start` is fed a broken
    // duration so its recognition is proven by the *duration* refusal, not by a
    // daemon this test would then own. A verb added to the table lands in the
    // unmatched arm below and fails by name, which is what makes adding one without
    // deciding its probe impossible.
    for verb in cli::DAEMON.verbs {
        match verb.verb {
            "start" => {
                let ran = run(home.path(), &["daemon", "start", "--idle-timeout", "wrong"]);
                assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
                assert!(
                    ran.stderr.contains("is not a duration"),
                    "`daemon start --idle-timeout` did not reach the duration parser: {}",
                    ran.stderr
                );
            }
            "status" => {
                let ran = run(home.path(), &["daemon", "status"]);
                assert_eq!(ran.code, Some(cli::EXIT_NOT_RUNNING), "{}", ran.stderr);
                assert!(ran.stdout.contains("not running"), "{}", ran.stdout);
            }
            "stop" => {
                let ran = run(home.path(), &["daemon", "stop"]);
                assert_eq!(ran.code, Some(cli::EXIT_OK), "{}", ran.stderr);
                assert!(
                    ran.stdout.contains("no daemon is listening"),
                    "{}",
                    ran.stdout
                );
            }
            added => panic!(
                "`daemon {added}` is in the table and this test has no probe for it; \
                 decide what proves the parser accepts it without side effects"
            ),
        }
    }
    for verb in cli::CTL.verbs {
        match verb.verb {
            // Recognised and answered about the socket: with no Tervin serving one in
            // this scratch home, a well-formed ask reaches the connect and comes back
            // as the enable-it sentence — which proves the verb passed the parser
            // without this test having to serve a window. The sentence has to name
            // both possibilities and point at the switch, because a missing socket
            // and a switched-off one are the same absent file from outside.
            // The four that take nothing are joined by the read verbs that take
            // nothing, which is the whole of what they have in common here: no
            // argument to get wrong, so recognition is proven by reaching the connect.
            "list-panes" | "open-tab" | "list-threads" | "list-runs" | "disclosure"
            | "list-approvals" | "list-windows" | "list-settings" | "list-agents" => {
                let ran = run(home.path(), &["ctl", verb.verb]);
                assert_eq!(ran.code, Some(cli::EXIT_NOT_RUNNING), "{}", ran.stderr);
                assert!(ran.stderr.contains("not running"), "{}", ran.stderr);
                assert!(ran.stderr.contains("external control"), "{}", ran.stderr);
                assert!(ran.stderr.contains("Settings"), "{}", ran.stderr);
            }
            // Recognition proven by each verb's own argument refusal, the way `daemon
            // start` is proven by the duration refusal: the sentence names the missing
            // part, so the words got exactly as far as that verb's grammar.
            "send-text" => {
                let ran = run(home.path(), &["ctl", "send-text", "hello"]);
                assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
                assert!(ran.stderr.contains("--pane"), "{}", ran.stderr);
            }
            "run-command" => {
                let ran = run(home.path(), &["ctl", "run-command", "ls"]);
                assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
                assert!(
                    ran.stderr.contains("`run-command` needs --pane"),
                    "{}",
                    ran.stderr
                );
            }
            "read-block" => {
                let ran = run(home.path(), &["ctl", "read-block"]);
                assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
                assert!(ran.stderr.contains("Block id"), "{}", ran.stderr);
            }
            // The same shape one noun along: each takes a Thread id, and each refuses
            // by naming what is missing, so the words reached that verb's grammar.
            "read-thread" | "read-plan" | "wait-thread" => {
                let ran = run(home.path(), &["ctl", verb.verb]);
                assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
                assert!(ran.stderr.contains("Thread id"), "{}", ran.stderr);
            }
            "split-pane" => {
                let ran = run(home.path(), &["ctl", "split-pane", "left"]);
                assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
                assert!(ran.stderr.contains("right or down"), "{}", ran.stderr);
            }
            "message-agent" | "propose-stop" => {
                let ran = run(home.path(), &["ctl", verb.verb]);
                assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
                assert!(ran.stderr.contains("Thread id"), "{}", ran.stderr);
            }
            "propose-split" => {
                let ran = run(home.path(), &["ctl", "propose-split", "right"]);
                assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
                assert!(ran.stderr.contains("--pane"), "{}", ran.stderr);
            }
            "wait-block" => {
                let ran = run(home.path(), &["ctl", "wait-block"]);
                assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
                assert!(ran.stderr.contains("Block id"), "{}", ran.stderr);
            }
            "try-command" => {
                let ran = run(home.path(), &["ctl", "try-command"]);
                assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
                assert!(ran.stderr.contains("needs the command"), "{}", ran.stderr);
            }
            "list-blocks" => {
                let ran = run(home.path(), &["ctl", "list-blocks"]);
                assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
                assert!(ran.stderr.contains("--pane"), "{}", ran.stderr);
            }
            "answer" => {
                let ran = run(home.path(), &["ctl", "answer"]);
                assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
                assert!(ran.stderr.contains("request id"), "{}", ran.stderr);
            }
            "get-setting" => {
                let ran = run(home.path(), &["ctl", "get-setting"]);
                assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
                assert!(ran.stderr.contains("setting's name"), "{}", ran.stderr);
            }
            "focus-pane" | "focus-tab" | "focus-window" | "close-pane" | "close-tab"
            | "rename-pane" | "rename-tab" | "group-tab" | "collapse-group" | "expand-group"
            | "read-screen" | "wait-text" => {
                let ran = run(home.path(), &["ctl", verb.verb]);
                assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
                assert!(ran.stderr.contains("--pane"), "{}", ran.stderr);
            }
            "set-status" => {
                let ran = run(home.path(), &["ctl", "set-status"]);
                assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
                assert!(ran.stderr.contains("--pane"), "{}", ran.stderr);
            }
            "browser-act" => {
                let ran = run(home.path(), &["ctl", "browser-act"]);
                assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
                assert!(ran.stderr.contains("wait-for-text"), "{}", ran.stderr);
            }
            "browser-read" => {
                let ran = run(home.path(), &["ctl", "browser-read"]);
                assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
                assert!(ran.stderr.contains("screenshot"), "{}", ran.stderr);
            }
            "launch-task" => {
                let ran = run(home.path(), &["ctl", "launch-task"]);
                assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
                assert!(ran.stderr.contains("task id"), "{}", ran.stderr);
            }
            "notify" => {
                let ran = run(home.path(), &["ctl", "notify"]);
                assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
                assert!(ran.stderr.contains("--pane"), "{}", ran.stderr);
            }
            "send-key" => {
                let ran = run(home.path(), &["ctl", "send-key", "ctrl-c"]);
                assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
                assert!(ran.stderr.contains("--pane"), "{}", ran.stderr);
            }
            "request-status" => {
                let ran = run(home.path(), &["ctl", "request-status"]);
                assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
                assert!(ran.stderr.contains("request id"), "{}", ran.stderr);
            }
            // Reaches the connect like the read verbs, and with nothing serving still prints
            // the table on stdout, every verb off (#560).
            "capabilities" => {
                let ran = run(home.path(), &["ctl", "capabilities"]);
                assert_eq!(ran.code, Some(cli::EXIT_NOT_RUNNING), "{}", ran.stderr);
                assert!(ran.stderr.contains("external control"), "{}", ran.stderr);
                assert!(ran.stdout.contains("\"serving\":false"), "{}", ran.stdout);
            }
            "watch" => {
                let ran = run(home.path(), &["ctl", "watch"]);
                assert_eq!(ran.code, Some(cli::EXIT_NOT_RUNNING), "{}", ran.stderr);
                assert!(ran.stderr.contains("external control"), "{}", ran.stderr);
            }
            "contribute" | "read-form" => {
                let ran = run(home.path(), &["ctl", verb.verb]);
                assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
                let missing = if verb.verb == "contribute" {
                    "JSON object"
                } else {
                    "form id"
                };
                assert!(ran.stderr.contains(missing), "{}", ran.stderr);
            }
            // Every word after it is tmux's, and with no `TMUX` of Tervin's each is the real one's.
            "agent-team" => {
                let ran = run(home.path(), &["ctl", "agent-team", "-V"]);
                let real = tervin_core::binaries::which("tmux").is_some();
                assert_eq!(ran.code == Some(0), real, "{}", ran.stderr);
            }
            added => panic!(
                "`ctl {added}` is in the table and this test has no probe for it; \
                 decide what proves the parser accepts it without side effects"
            ),
        }
    }
    for verb in cli::ROUTE.verbs {
        match verb.verb {
            // Recognised and refused by the verb's own grammar: no task is the sentence, so
            // the words reached it and nothing was routed or started.
            "preview" | "run" => {
                let ran = run(home.path(), &["route", verb.verb]);
                assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
                assert!(ran.stderr.contains("no task"), "{}", ran.stderr);
            }
            // Refused by their own grammar before the board is opened: a missing id, or a
            // flag `history` does not take, is a usage error and nothing is read or deleted.
            "history" | "show" | "rate" | "delete" => {
                let words: &[&str] = if verb.verb == "history" {
                    &["route", "history", "--no-such-flag"]
                } else {
                    &["route", verb.verb]
                };
                let ran = run(home.path(), words);
                assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
                assert!(ran.stderr.contains(verb.verb), "{}", ran.stderr);
            }
            added => panic!(
                "`route {added}` is in the table and this test has no probe for it; \
                 decide what proves the parser accepts it without side effects"
            ),
        }
    }
    for verb in cli::AGENT.verbs {
        // Refused by the words alone, or an answer about a home that keeps none: nothing starts.
        let (code, said) = match verb.verb {
            "start" => (cli::EXIT_USAGE, "no prompt"),
            "stop" => (cli::EXIT_USAGE, "no Thread to stop"),
            "list" => (cli::EXIT_OK, "No agent is kept running."),
            added => panic!("`agent {added}` is in the table and this test has no probe for it"),
        };
        let ran = run(home.path(), &["agent", verb.verb]);
        assert_eq!(ran.code, Some(code), "{}", ran.stderr);
        let all = ran.stdout + &ran.stderr;
        assert!(all.contains(said), "{all}");
    }
    for verb in cli::EXTENSION.verbs {
        // With no folder named, nothing is read or written.
        let ran = run(home.path(), &["extension", verb.verb]);
        assert_eq!(ran.code, Some(cli::EXIT_USAGE), "{}", ran.stderr);
        let missing = match verb.verb {
            "new" => "needs --id",
            "check" | "pack" | "catalogue" => "needs one folder",
            added => panic!(
                "`extension {added}` is in the table and this test has no probe for it; \
                 decide what proves the parser accepts it without side effects"
            ),
        };
        assert!(ran.stderr.contains(missing), "{}", ran.stderr);
    }
    for shell in cli::COMPLETIONS.verbs {
        let ran = run(home.path(), &["completions", shell.verb]);
        assert_eq!(ran.code, Some(cli::EXIT_OK), "{}", ran.stderr);
        assert!(
            !ran.stdout.is_empty(),
            "`completions {}` wrote nothing",
            shell.verb
        );
    }

    // Direction two: a word the table does not declare is refused, with the usage the
    // table renders — so the parser is not quietly wider than the page.
    let unknown = run(home.path(), &["daemon", "condense"]);
    assert_eq!(unknown.code, Some(cli::EXIT_USAGE));
    assert!(
        unknown.stderr.contains("usage: tervin daemon"),
        "{}",
        unknown.stderr
    );
    let unknown_shell = run(home.path(), &["completions", "powershell"]);
    assert_eq!(unknown_shell.code, Some(cli::EXIT_USAGE));
    for named in ["zsh", "bash", "fish"] {
        assert!(
            unknown_shell.stderr.contains(named),
            "{}",
            unknown_shell.stderr
        );
    }
    let unknown_route = run(home.path(), &["route", "condense"]);
    assert_eq!(unknown_route.code, Some(cli::EXIT_USAGE));
    assert!(
        unknown_route.stderr.contains("usage: tervin route"),
        "{}",
        unknown_route.stderr
    );
    let unknown_ctl = run(home.path(), &["ctl", "condense"]);
    assert_eq!(unknown_ctl.code, Some(cli::EXIT_USAGE));
    assert!(
        unknown_ctl.stderr.contains("usage: tervin ctl"),
        "{}",
        unknown_ctl.stderr
    );

    // Direction two cannot be closed by probing — no probe enumerates every string a
    // match arm could hide — so the dispatches themselves are scanned: a verb matched
    // as a literal instead of as one of the table's constants is a word the page and
    // the completions would never learn of. The same technique as block-engine's
    // `no_route_here_writes_or_runs_anything`, for the same reason: the property is
    // about the source, so the source is what gets read.
    for (name, source, function, literal) in [
        (
            "daemon.rs",
            include_str!("../src/daemon.rs"),
            "pub fn run_subcommand",
            "Some(\"",
        ),
        (
            "cli.rs",
            include_str!("../src/cli.rs"),
            "pub fn run_subcommand",
            "\" =>",
        ),
        (
            "ctl.rs",
            include_str!("../src/ctl.rs"),
            "pub fn run_subcommand",
            "\" =>",
        ),
        (
            "route_cli.rs",
            include_str!("../src/route_cli.rs"),
            "pub fn run_subcommand",
            "\" =>",
        ),
        (
            "extension_cli.rs",
            include_str!("../src/extension_cli.rs"),
            "pub fn run_subcommand",
            "\" =>",
        ),
    ] {
        let from = source
            .find(function)
            .unwrap_or_else(|| panic!("{name} no longer has `{function}`"));
        let body = &source[from..];
        let body = &body[..body.find("\n}\n").unwrap_or(body.len())];
        assert!(
            !body.contains(literal),
            "{name}'s `run_subcommand` matches a word as a literal (`{literal}…`); match \
             against the constants in `cli` so the manual and the completions render it too"
        );
    }
}

#[test]
fn the_manual_renders_under_a_real_man() {
    let home = tempfile::tempdir().expect("could not make a scratch home");
    let page = run(home.path(), &["man"]);
    assert_eq!(page.code, Some(0), "{}", page.stderr);

    let dir = tempfile::tempdir().expect("could not make a scratch dir");
    let path = dir.path().join("tervin.1");
    std::fs::write(&path, &page.stdout).expect("could not write the page");

    // `mandoc` is what macOS's own `man` runs; `-T ascii` renders without a pager, so
    // there is nothing interactive to drive. An exit of 0 is mandoc accepting the
    // macros, which is the claim — a page it cannot parse renders as garbage or not
    // at all under `man -l`.
    let rendered = match Command::new("mandoc")
        .args(["-T", "ascii"])
        .arg(&path)
        .output()
    {
        Ok(out) => out,
        Err(_) => {
            eprintln!("mandoc is not installed; the roff was emitted but not rendered here");
            return;
        }
    };
    assert!(
        rendered.status.success(),
        "mandoc refused the page: {}",
        String::from_utf8_lossy(&rendered.stderr)
    );
    let text = String::from_utf8_lossy(&rendered.stdout).into_owned();
    // `-T ascii` writes bold as overstrike — `E\bE` — which is what a terminal's
    // `man` hands its pager. Folded the way `col -b` folds it, so the assertions
    // read the text a person sees rather than the control bytes underneath it.
    let mut plain = String::new();
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if chars.peek() == Some(&'\u{8}') {
            chars.next();
            continue;
        }
        plain.push(c);
    }
    assert!(plain.contains("TERVIN(1)"), "{plain}");
    // A section a broken macro would swallow, checked in the rendered text rather
    // than the roff: this is what a reader of `man tervin` actually sees.
    assert!(plain.contains("EXIT STATUS"), "{plain}");
}

#[test]
fn the_zsh_completion_is_a_file_compinit_actually_registers() {
    if !installed("zsh") {
        eprintln!("zsh is not installed; the script was emitted but not loaded here");
        return;
    }
    let home = tempfile::tempdir().expect("could not make a scratch home");
    let emitted = run(home.path(), &["completions", "zsh"]);
    assert_eq!(emitted.code, Some(0), "{}", emitted.stderr);

    let dir = tempfile::tempdir().expect("could not make a scratch dir");
    let functions = dir.path().join("functions");
    std::fs::create_dir(&functions).expect("could not make an fpath dir");
    std::fs::write(functions.join("_tervin"), &emitted.stdout).expect("could not write _tervin");

    // A real zsh, no rc files (`-f`), the emitted file on `fpath`, and `compinit`
    // pointed at a scratch dump so nothing lands in anyone's home. `$_comps[tervin]`
    // is compinit's own registry: `_tervin` there means the `#compdef` line was read
    // and the function is what Tab will call — which is the whole claim, and more
    // than "the file parses".
    let script = format!(
        "fpath=({} $fpath)\nautoload -Uz compinit\ncompinit -u -d {}\nprint -r -- ${{_comps[tervin]}}",
        functions.display(),
        dir.path().join("zcompdump").display()
    );
    let loaded = Command::new("zsh")
        .args(["-f", "-c", &script])
        .env("HOME", dir.path())
        .output()
        .expect("could not run zsh");
    assert!(
        loaded.status.success(),
        "zsh could not load the completion: {}",
        String::from_utf8_lossy(&loaded.stderr)
    );
    assert_eq!(
        String::from_utf8_lossy(&loaded.stdout).trim(),
        "_tervin",
        "compinit did not register _tervin for tervin"
    );
}

#[test]
fn the_bash_completion_is_a_file_a_real_bash_sources_and_registers() {
    if !installed("bash") {
        eprintln!("bash is not installed; the script was emitted but not loaded here");
        return;
    }
    let home = tempfile::tempdir().expect("could not make a scratch home");
    let emitted = run(home.path(), &["completions", "bash"]);
    assert_eq!(emitted.code, Some(0), "{}", emitted.stderr);

    let dir = tempfile::tempdir().expect("could not make a scratch dir");
    let file = dir.path().join("tervin.bash");
    std::fs::write(&file, &emitted.stdout).expect("could not write the script");

    // `--norc` so the claim is about the emitted file and not about whatever the
    // machine's bashrc does; `complete -p` reads the registration back out of the
    // shell that sourced it. This has to hold on the bash 3.2 macOS ships, which is
    // exactly the bash this runs on there.
    let script = format!("source {} && complete -p tervin", file.display());
    let loaded = Command::new("bash")
        .args(["--norc", "-c", &script])
        .env("HOME", dir.path())
        .output()
        .expect("could not run bash");
    assert!(
        loaded.status.success(),
        "bash could not source the completion: {}",
        String::from_utf8_lossy(&loaded.stderr)
    );
    assert!(
        String::from_utf8_lossy(&loaded.stdout).contains("_tervin"),
        "bash did not register _tervin for tervin"
    );
}

#[test]
fn the_fish_completion_is_a_file_a_real_fish_sources_and_registers() {
    if !installed("fish") {
        eprintln!("fish is not installed; the script was emitted but not loaded here");
        return;
    }
    let home = tempfile::tempdir().expect("could not make a scratch home");
    let emitted = run(home.path(), &["completions", "fish"]);
    assert_eq!(emitted.code, Some(0), "{}", emitted.stderr);

    let dir = tempfile::tempdir().expect("could not make a scratch dir");
    let file = dir.path().join("tervin.fish");
    std::fs::write(&file, &emitted.stdout).expect("could not write the script");

    // `HOME` is the scratch dir so fish builds its config tree there and not in the
    // developer's. `complete` with no arguments lists every registration the sourced
    // file made; `-a daemon` appearing for `tervin` is the table's first word coming
    // back out of the shell.
    let script = format!("source {}; and complete", file.display());
    let loaded = Command::new("fish")
        .args(["-c", &script])
        .env("HOME", dir.path())
        .output()
        .expect("could not run fish");
    assert!(
        loaded.status.success(),
        "fish could not source the completion: {}",
        String::from_utf8_lossy(&loaded.stderr)
    );
    let listing = String::from_utf8_lossy(&loaded.stdout).into_owned();
    assert!(
        listing.contains("tervin") && listing.contains("daemon"),
        "fish did not list the sourced completions: {listing}"
    );
}

/// `docs/AGENTS.md` counts the `ctl` verbs in words, and the table is the authority: a verb
/// added without the sentence moving is a document that has fallen a verb behind.
#[test]
fn the_agents_guide_counts_the_ctl_verbs_the_table_declares() {
    const WORDS: [&str; 49] = [
        "zero",
        "one",
        "two",
        "three",
        "four",
        "five",
        "six",
        "seven",
        "eight",
        "nine",
        "ten",
        "eleven",
        "twelve",
        "thirteen",
        "fourteen",
        "fifteen",
        "sixteen",
        "seventeen",
        "eighteen",
        "nineteen",
        "twenty",
        "twenty-one",
        "twenty-two",
        "twenty-three",
        "twenty-four",
        "twenty-five",
        "twenty-six",
        "twenty-seven",
        "twenty-eight",
        "twenty-nine",
        "thirty",
        "thirty-one",
        "thirty-two",
        "thirty-three",
        "thirty-four",
        "thirty-five",
        "thirty-six",
        "thirty-seven",
        "thirty-eight",
        "thirty-nine",
        "forty",
        "forty-one",
        "forty-two",
        "forty-three",
        "forty-four",
        "forty-five",
        "forty-six",
        "forty-seven",
        "forty-eight",
    ];
    let guide = include_str!("../../../docs/AGENTS.md");
    let stated = format!(
        "`tervin ctl` is the scripting surface: {} verbs",
        WORDS[cli::CTL.verbs.len()]
    );
    assert!(
        guide.contains(&stated),
        "docs/AGENTS.md does not say \"{stated}\""
    );
}
