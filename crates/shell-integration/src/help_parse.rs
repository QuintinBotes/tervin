//! Reading a program's own `--help`, for people who have asked Tervin to.
//!
//! This is the approach Tervin rejected as a default, and the reason is not that it
//! works badly: it works well enough that Warp ships it. The reason is what it costs.
//! Learning that `mytool` takes `--dry-run` means *running `mytool`*, and Tervin has no
//! way to know what that program does before it does it. fish parses man pages instead
//! precisely to avoid this. So it is off, it stays off until someone turns it on, and
//! the setting says what turning it on means rather than describing a feature.
//!
//! Everything here is therefore built around one question — *did anything execute?* —
//! and the answer has to be readable from the outside:
//!
//! - [`HelpParsing`] is a type rather than a `bool`, so the decision cannot be
//!   defaulted into a call by an argument that was already there. Its `Default` is
//!   [`HelpParsing::Off`], and [`HelpParsing::from_setting`] reads an absent setting
//!   as off — absent and off are the same behaviour, which is what leaves room for a
//!   later slice to tell "off" from "never asked" without changing what runs.
//! - [`parse_help`] is a pure function over text. It never runs anything, so it can be
//!   tested against captured output from real programs, which is what
//!   `tests/help_parse.rs` does.
//! - [`help_completions`] is the only thing here that starts a process, and it reports
//!   [`HelpOutcome::NotRun`] with a reason far more often than it runs anything.
//!
//! ## What is executed, and what is not
//!
//! Only `<program> --help`, where `<program>` is the first word of the line resolved
//! against the search path — never `-h`, which is `--human-readable` on `df`, `du` and
//! `ls` and would answer a different question or none. Nothing else the user typed is
//! passed to it: the argv is `[program, "--help"]` and nothing more, so a half-typed
//! `rm -rf / -` runs `rm --help` and cannot run anything else. There is no shell in the
//! path, so no word is ever interpreted as shell syntax, and a command word containing
//! a path separator is refused outright — `./configure --help` is a reasonable thing to
//! want and a program out of the current directory is not a thing this should start on
//! a keystroke.
//!
//! Output is bounded twice, and both bounds have fired in testing: `yes --help` on
//! macOS prints `--help` forever, because BSD `yes` repeats its argument, so a reader
//! with no size cap never returns. See [`MAX_HELP_BYTES`] and [`HELP_TIMEOUT`].
//!
//! ## What the parser understands
//!
//! Two shapes, which between them cover clap, Python's argparse and Go's `flag`:
//!
//! ```text
//!   -v, --verbose            Use verbose output      (flags, then two spaces, then prose)
//!       --color=WHEN         Coloring                (the `=` form, kept as typed)
//!   -cpuprofile string
//!         write cpu profile to this file           (Go: description on the next line)
//! ```
//!
//! The third one is indented with a tab in the real output, written as spaces here
//! because a tab inside a doc comment renders differently everywhere it is read.
//!
//! Fixtures captured from `cargo build --help`, `python3 -m http.server --help` and
//! `gofmt --help` are what those claims are checked against. Two things it does not
//! do, said here rather than discovered: it reads **flags only**, not subcommands, so
//! a help text listing `Commands:` contributes nothing; and it does not reassemble a
//! description that the program wrapped onto a second line, so a long one arrives
//! truncated at the wrap. A program that colours its help despite writing to a pipe,
//! `NO_COLOR=1` and `TERM=dumb` would arrive with escape sequences inside the flag
//! names and simply not parse — nothing here interprets escapes.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use crate::completion::ShellCompletion;
use crate::option_help::{explain_options, OptionHelp};

/// Whether Tervin may run a program to find out what its flags are.
///
/// A type and not a `bool` on purpose. Every function that can start a process takes
/// one, so the permission has to be passed in at each hop and shows up in every
/// signature between the setting and the `Command`. A `bool` in the same position
/// would read as one more flag among several and could be defaulted in by a caller
/// that never considered the question.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum HelpParsing {
    /// Nothing is executed. The shipped default, and the value of an absent setting.
    #[default]
    Off,
    /// The user has read what this costs and asked for it anyway.
    On,
    /// Nobody asked: the line stood still for a moment (#972). Tervin executes nothing for its
    /// `--help`, whatever the setting says, and the shell that answers is kept off the network.
    WhileTyping,
}

impl HelpParsing {
    /// What a stored setting means, with absence reading as off.
    ///
    /// Exactly one spelling is accepted, which is the one Settings writes. This
    /// decides whether Tervin executes binaries out of `PATH`, so a value that merely
    /// looks affirmative — `yes`, `1`, `enabled`, a truncated write — falls to the
    /// side that runs nothing. Nothing writes a default row at startup either: an
    /// absent key and a stored `false` behave identically here, so the two can still
    /// be told apart by whoever needs to know whether the user was ever asked.
    pub fn from_setting(stored: Option<&str>) -> Self {
        match stored {
            Some("true") => Self::On,
            _ => Self::Off,
        }
    }

    pub fn is_on(self) -> bool {
        self == Self::On
    }
}

/// What came of being allowed to read a program's `--help`.
///
/// Three arms because the caller has to be able to say which happened, and two of
/// them are not "here are some flags". A menu that showed an empty list for all three
/// would be reporting an execution that happened as if it had not.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HelpOutcome {
    /// Nothing was executed, and why.
    ///
    /// The ordinary case even with the setting on: most completion requests are not
    /// about a flag, and most command words are not something to run.
    NotRun { reason: String },
    /// The program ran and this is what its help stated, which may be nothing.
    Ran {
        program: PathBuf,
        candidates: Vec<ShellCompletion>,
        /// What the same output says of the options already on the line.
        options: Vec<OptionHelp>,
    },
    /// The program ran and could not be read: it hung, or it could not be started.
    Failed { program: PathBuf, reason: String },
}

/// How long `<program> --help` may take.
///
/// Measured on this machine: `cargo build --help` 30 ms, `gh --help` 30 ms, `git
/// --help` 20 ms. Printing usage is not work, so anything approaching a second is a
/// program doing something else — contacting a daemon, reading a config, or ignoring
/// `--help` and waiting on something. One second is two orders of magnitude above the
/// measurement, which leaves room for a cold binary paged in off a slow disk, and is
/// short enough that a menu waiting on it still opens.
pub const HELP_TIMEOUT: Duration = Duration::from_secs(1);

/// How much of a program's help is read before the rest is discarded.
///
/// The largest real `--help` measured here is `curl --help all` at 17.6 KB; the ones
/// this exists for are 2–3 KB. 128 KiB is far above any of them and is a bound on the
/// case that is not about size at all: a program that does not implement `--help` and
/// takes it as an argument. `yes --help` on macOS prints `--help` forever, so a reader
/// without this cap does not return, and the deadline above would then be the only
/// thing standing between a keystroke and a gigabyte of pipe traffic.
pub const MAX_HELP_BYTES: usize = 128 * 1024;

/// What `--help` can add to a shell's answer, when the user has allowed it.
///
/// **The two conditions are both here, and both are refusals.** Nothing is executed
/// unless the user has turned the setting on *and* the shell offered nothing at all
/// for this line — a command the shell already completes must never cause a program to
/// run, which is why this takes the shell's answer rather than being called before it.
/// [`crate::completion::completions_from`] and
/// [`crate::completion::no_driver_completions`] are the only callers, for the same
/// reason: they are the two places where the shell's answer is a thing that exists.
///
/// When something does run, the answer that comes back names the program in
/// [`crate::ShellCompletions::help_program`], whether or not that program said anything
/// useful. "These flags came from your shell" and "these flags came from running the
/// program" are different claims, and a surface that could not tell them apart would
/// end up making the first on behalf of the second.
pub fn fall_back_to_help(
    answer: crate::ShellCompletions,
    line: &str,
    cwd: &Path,
    search_path: &str,
    help: HelpParsing,
) -> crate::ShellCompletions {
    fall_back_to_help_within(answer, line, cwd, search_path, help, HELP_TIMEOUT)
}

/// [`fall_back_to_help`] with the deadline supplied rather than taken from
/// [`HELP_TIMEOUT`].
///
/// Every other function on this path already takes its deadline as an argument —
/// [`help_completions`], [`crate::completion::completions_from`] — and this one reached
/// for the constant instead, which left a caller no way to ask for the *behaviour*
/// without also accepting the *latency budget*. Those are different questions.
/// [`HELP_TIMEOUT`] is a second because a menu is opening and someone is waiting; a test
/// asserting that a program was run and its help folded into the shell's note is making
/// no claim about how long that took, and on a machine running fifty-odd test binaries
/// at once the interactive budget expired before `/bin/sh` was scheduled at all. That
/// failed the suite for the machine's load rather than for a defect, twice, and
/// lengthening the constant to stop it would have charged every real keystroke for it.
pub fn fall_back_to_help_within(
    answer: crate::ShellCompletions,
    line: &str,
    cwd: &Path,
    search_path: &str,
    help: HelpParsing,
    timeout: Duration,
) -> crate::ShellCompletions {
    use tervin_core::CapabilityLevel;

    if !help.is_on() || !answer.candidates.is_empty() {
        return answer;
    }
    // Whatever the shell's own answer said about itself, kept so it can be said as well
    // as what happened next. bash on a stock macOS explains that nothing is registered
    // for the command; a shell with no driver explains that Tervin could not ask at all.
    // Both are still true after a program has been run, and neither is recoverable once
    // it has been overwritten.
    let from_the_shell = answer
        .support
        .note()
        .map(|note| format!("{note} "))
        .unwrap_or_else(|| "No completions came from your shell for this line. ".to_string());

    match help_completions(line, cwd, search_path, timeout) {
        // Nothing ran, so nothing about the answer changed. The reasons are all
        // ordinary states of a half-typed line — the word is not a flag, the command is
        // not on the path — and putting one of them in front of the user in place of
        // what their shell said would report a decision as a failure.
        HelpOutcome::NotRun { .. } => answer,
        HelpOutcome::Ran {
            program,
            candidates,
            options,
        } => {
            let program = program.display().to_string();
            if candidates.is_empty() {
                // Said rather than folded back into the shell's silence: a program was
                // started on the user's behalf, and that it happened and bought nothing
                // is the part they cannot see for themselves.
                return crate::ShellCompletions {
                    candidates,
                    support: CapabilityLevel::partial(format!(
                        "{from_the_shell}Tervin ran `{program} --help` and found no flags \
                         stated in its output."
                    )),
                    help_program: Some(program),
                    options,
                };
            }
            crate::ShellCompletions {
                candidates,
                // Observed per answer: the program ran and named these flags
                // (`turning_the_setting_on_is_what_runs_the_program`, tests/help_parse.rs).
                support: CapabilityLevel::Supported,
                help_program: Some(program),
                options,
            }
        }
        HelpOutcome::Failed { program, reason } => {
            let program = program.display().to_string();
            crate::ShellCompletions {
                candidates: Vec::new(),
                support: CapabilityLevel::partial(format!(
                    "{from_the_shell}`{program} --help` could not be read: {reason}."
                )),
                help_program: Some(program),
                options: Vec::new(),
            }
        }
    }
}

/// Ask a program what its flags are by running it.
///
/// Returns [`HelpOutcome::NotRun`] without starting anything unless all of these hold:
/// the word being completed starts with a dash, the line has a command word that is
/// not itself that word, the command word contains no path separator, and it resolves
/// on `search_path` to a file with an execute bit. The user's setting is checked by
/// [`fall_back_to_help`] rather than here, because it is only half the gate: the other
/// half is what the shell answered, which is not visible from inside this function.
pub fn help_completions(
    line: &str,
    cwd: &Path,
    search_path: &str,
    timeout: Duration,
) -> HelpOutcome {
    let word = word_being_completed(line);
    if !word.starts_with('-') {
        // The parser reads flags and nothing else, so a subcommand or a filename is a
        // question it could not answer even after paying for the execution.
        return not_run("the word being completed is not a flag");
    }

    let Some(command) = line.split_whitespace().next() else {
        return not_run("there is no command on the line");
    };
    if command == word {
        return not_run("the command itself is still being typed");
    }
    if command.contains('/') {
        // `./configure --help` is a fair thing to want and a program out of the
        // working directory is not something to start because a key was pressed. The
        // search path is a list the user maintains; a relative path is whatever
        // happens to be sitting in the directory they are standing in.
        return not_run("the command is a path rather than a name on the search path");
    }
    let Some(program) = executable_on_path(search_path, command) else {
        return not_run("the command was not found on the search path");
    };

    let mut cmd = Command::new(&program);
    // The only argument, ever. Nothing the user typed is passed to a program that is
    // about to run: `--help` is the whole request, and the line is used only to decide
    // which program is asked and which of its flags to keep.
    cmd.arg("--help");
    cmd.current_dir(cwd);
    cmd.env("PATH", search_path);
    // Colour would arrive as escape sequences wrapped around the flag names, and
    // nothing here interprets escapes. Writing to a pipe already suppresses it in
    // almost every tool; these three cover the ones that ask a different question.
    cmd.env("NO_COLOR", "1");
    cmd.env("CLICOLOR", "0");
    cmd.env("TERM", "dumb");
    // The same removals the shell drivers make: a child must not inherit whatever
    // started Tervin, or its behaviour changes for reasons the user cannot see.
    for key in ["CLAUDECODE", "CLAUDE_CODE_CHILD_SESSION"] {
        cmd.env_remove(key);
    }

    match run_capped(cmd, timeout, MAX_HELP_BYTES) {
        Ok(text) => {
            let mut candidates = parse_help(&text);
            // Filtered here rather than by the caller, because every other driver
            // returns what matches the word: compsys, fish and bash all filter before
            // answering, and a menu that had to know which of its sources filtered
            // would be holding one fact about four code paths.
            candidates.retain(|candidate| candidate.value.starts_with(word));
            HelpOutcome::Ran {
                program,
                candidates,
                options: explain_options(line, &text),
            }
        }
        Err(reason) => HelpOutcome::Failed { program, reason },
    }
}

fn not_run(reason: &str) -> HelpOutcome {
    HelpOutcome::NotRun {
        reason: reason.to_string(),
    }
}

/// The word the completion would replace: everything after the last space.
///
/// The same rule `CompletionMenu.tsx` applies when it works out what to insert, and it
/// ignores quoting for the same reason: parsing shell quoting here would be a second,
/// worse copy of the parser the shell already ran, and the case does not arise for the
/// flags this file exists for.
fn word_being_completed(line: &str) -> &str {
    match line.rfind(' ') {
        Some(cut) => &line[cut + 1..],
        None => line,
    }
}

/// The first executable named `name` on `search_path`.
///
/// Stricter than the resolver the shell drivers use, which only asks whether a file
/// exists. This one is about to *run* what it finds, so it checks the execute bit —
/// a directory or a data file with the right name would otherwise be spawned and fail
/// with an error reported as though the program had no flags.
fn executable_on_path(search_path: &str, name: &str) -> Option<PathBuf> {
    use std::os::unix::fs::PermissionsExt;
    search_path
        .split(':')
        .filter(|dir| !dir.is_empty())
        .map(|dir| Path::new(dir).join(name))
        .find(|candidate| {
            candidate
                .metadata()
                .is_ok_and(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
        })
}

/// Run it, read at most `cap` bytes of what it says, and stop it either way.
///
/// Both streams are read, and that is not defensive: `gofmt --help` writes its ten
/// lines of usage to **stderr and nothing at all to stdout**, measured here. Every Go
/// program using the `flag` package behaves the same way, as does anything that treats
/// an unrecognised `--help` as a usage error. A reader that took stdout alone would
/// report all of them as having no flags. Each stream is drained on its own thread,
/// since a pipe nobody reads fills up and stops the child — which would then be killed
/// for taking too long, by a deadline it was never over.
fn run_capped(mut cmd: Command, timeout: Duration, cap: usize) -> Result<String, String> {
    let mut child = cmd
        // Null rather than inherited: a program that reads stdin would otherwise be
        // handed Tervin's own, and one that waits on it would burn the whole deadline.
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;

    let (tx, rx) = std::sync::mpsc::channel();
    for (which, stream) in [
        (0usize, child.stdout.take().map(StreamOf::Out)),
        (1usize, child.stderr.take().map(StreamOf::Err)),
    ] {
        let tx = tx.clone();
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            if let Some(stream) = stream {
                // `take` is the cap: the reader stops at it and drops the pipe, which
                // is what ends a program writing without end.
                let _ = stream.into_reader().take(cap as u64).read_to_end(&mut buf);
            }
            let _ = tx.send((which, buf));
        });
    }
    drop(tx);

    let deadline = Instant::now() + timeout;
    let mut parts = [Vec::new(), Vec::new()];
    for _ in 0..parts.len() {
        let remaining = deadline.saturating_duration_since(Instant::now());
        match rx.recv_timeout(remaining) {
            Ok((which, bytes)) => parts[which] = bytes,
            Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!(
                    "it had not finished after {} ms and was stopped",
                    timeout.as_millis()
                ));
            }
        }
    }

    // Both pipes are at end of file, so the child has finished or is one instruction
    // from it — except when the cap ended the read, where it is still writing. Killing
    // unconditionally covers both; a kill on an exited process is an error nobody
    // needs, and the `wait` is what keeps a zombie out of the process table.
    let _ = child.kill();
    let _ = child.wait();

    let mut text = String::from_utf8_lossy(&parts[0]).into_owned();
    text.push('\n');
    text.push_str(&String::from_utf8_lossy(&parts[1]));
    Ok(text)
}

/// Which pipe a reader thread was handed. Two concrete types, one thread body.
enum StreamOf {
    Out(std::process::ChildStdout),
    Err(std::process::ChildStderr),
}

impl StreamOf {
    fn into_reader(self) -> Box<dyn Read + Send> {
        match self {
            Self::Out(out) => Box::new(out),
            Self::Err(err) => Box::new(err),
        }
    }
}

// ==================================================== the parser

/// Pull the flags out of a program's help text.
///
/// Pure: it starts nothing and reads nothing off disk, so what it claims can be
/// checked against captured output from real programs. See the module comment for the
/// two shapes it understands and the two it does not.
///
/// Order is the order the help text stated, which is the order the author grouped them
/// in and is more useful than sorting. A flag mentioned twice keeps its first position
/// and gains a description from the later mention if the first had none — clap prints
/// `-h, --help` in a usage line and again in the options list, and only one of the two
/// says what it does.
pub fn parse_help(text: &str) -> Vec<ShellCompletion> {
    let lines: Vec<&str> = text.lines().collect();
    let mut out: Vec<ShellCompletion> = Vec::new();
    let mut seen: std::collections::HashMap<String, usize> = std::collections::HashMap::new();

    for (i, line) in lines.iter().enumerate() {
        let body = line.trim_start();
        // The whole guard against usage lines and prose. `usage: gofmt [flags]` and
        // `Run 'cargo help build' for more` never reach the tokeniser, so their
        // bracketed fragments never have to be told apart from real entries.
        if !body.starts_with('-') {
            continue;
        }

        let (flags, described) = split_description(body);
        let description = described
            .map(str::trim)
            .filter(|d| !d.is_empty())
            .map(str::to_string)
            .or_else(|| description_below(&lines, i, indent_of(line)));

        for value in flags_in(flags) {
            match seen.get(&value) {
                Some(&at) => {
                    if out[at].description.is_none() {
                        out[at].description.clone_from(&description);
                    }
                }
                None => {
                    seen.insert(value.clone(), out.len());
                    out.push(ShellCompletion {
                        value,
                        description: description.clone(),
                    });
                }
            }
        }
    }

    out
}

/// Split `-v, --verbose   Use verbose output` into its two halves.
///
/// The boundary is a tab or a run of two spaces, which is what every generator here
/// uses to line the descriptions up into a column — and what lets `--message <MSG>`
/// keep its metavariable, since a single space does not end the flag half.
///
/// Byte scanning is safe on UTF-8: tab and space are ASCII, and no byte of a
/// multi-byte character is ever an ASCII byte.
pub(crate) fn split_description(body: &str) -> (&str, Option<&str>) {
    let bytes = body.as_bytes();
    for i in 0..bytes.len() {
        if bytes[i] == b'\t' {
            return (&body[..i], Some(&body[i + 1..]));
        }
        if bytes[i] == b' ' && bytes.get(i + 1) == Some(&b' ') {
            return (&body[..i], Some(&body[i..]));
        }
    }
    (body, None)
}

/// The description a program put on the line below the flag.
///
/// Go's `flag` package does this for every flag that takes a value:
///
/// ```text
///   -cpuprofile string
///         write cpu profile to this file
/// ```
///
/// — where that second line is four spaces and a tab in the real output — and argparse
/// does it whenever the flags and their metavariables are too wide for
/// the column. Taken only when the line below is indented further than the flag line
/// and is not itself a flag, which is what keeps the next entry in a list from being
/// read as the previous entry's description.
pub(crate) fn description_below(lines: &[&str], at: usize, indent: usize) -> Option<String> {
    let next = lines.get(at + 1)?;
    let body = next.trim();
    if body.is_empty() || body.starts_with('-') {
        return None;
    }
    (indent_of(next) > indent).then(|| body.to_string())
}

pub(crate) fn indent_of(line: &str) -> usize {
    line.len() - line.trim_start().len()
}

/// Every flag in the left-hand half of an entry.
///
/// Split on whitespace and commas, which is how all three generators separate a short
/// form from a long one. Metavariables — `<SPEC>`, `ADDRESS`, `string` — do not start
/// with a dash and fall out here rather than in [`flag_token`].
fn flags_in(part: &str) -> Vec<String> {
    part.split(|c: char| c.is_whitespace() || c == ',')
        .filter_map(flag_token)
        .collect()
}

/// One token, if it is a flag and not something that merely starts with a dash.
///
/// The terminator decides, and that is the whole subtlety. `--color[=WHEN]` is the
/// flag `--color` described with an optional value, so `[` ends the name and the flag
/// is kept. `--version]` is a fragment of `[-v | --version]` in a usage line, so `]`
/// means this was never a token on its own and it is dropped. `--config=PATH` keeps
/// its `=`, because that form does not accept a space and inserting `--config` alone
/// would produce a command line the program rejects.
pub(crate) fn flag_token(token: &str) -> Option<String> {
    let stripped = token.trim_start_matches('-');
    let dashes = token.len() - stripped.len();
    // `---x` is not a flag anywhere, and `x` is not one either.
    if dashes == 0 || dashes > 2 {
        return None;
    }

    let mut chars = stripped.chars();
    let mut name = String::new();
    match chars.next() {
        Some(c) if c.is_ascii_alphanumeric() => name.push(c),
        // Covers the bare `--` separator and `-` on its own, neither of which is a
        // flag to offer.
        _ => return None,
    }

    let prefix = "-".repeat(dashes);
    for c in chars {
        if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
            name.push(c);
            continue;
        }
        return match c {
            '=' => Some(format!("{prefix}{name}=")),
            // The name ended and what follows describes its argument or its arity:
            // `--target [<TRIPLE>]`, `--jobs<N>`, `-v...`, `--flag:`.
            '[' | '(' | '<' | '.' | ':' => Some(format!("{prefix}{name}")),
            _ => None,
        };
    }
    Some(format!("{prefix}{name}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_absent_setting_means_nothing_is_executed() {
        // The default is the product decision, so it is asserted rather than left to
        // whichever caller happens to construct one.
        assert_eq!(HelpParsing::default(), HelpParsing::Off);
        assert_eq!(HelpParsing::from_setting(None), HelpParsing::Off);
        assert_eq!(HelpParsing::from_setting(Some("false")), HelpParsing::Off);
        assert_eq!(HelpParsing::from_setting(Some("true")), HelpParsing::On);
        // Anything that merely looks affirmative falls to the side that runs nothing.
        for looks_true in ["1", "yes", "on", "TRUE", "true "] {
            assert_eq!(
                HelpParsing::from_setting(Some(looks_true)),
                HelpParsing::Off,
                "{looks_true} turned help parsing on"
            );
        }
    }

    #[test]
    fn a_usage_line_contributes_no_flags() {
        // Every fragment here starts with a dash somewhere and none of them is an
        // entry: this is the line that made the terminator rules necessary.
        let flags = parse_help("usage: git [-v | --version] [-h | --help] <command>\n");
        assert!(flags.is_empty(), "{flags:?}");
    }

    #[test]
    fn the_equals_form_keeps_its_equals() {
        let flags = parse_help("  --color=WHEN    Colour the output\n  --width[=COLS]  Wrap\n");
        let values: Vec<&str> = flags.iter().map(|f| f.value.as_str()).collect();
        // `--color=` because that form does not accept a space; `--width` because the
        // brackets say the value is optional and the flag stands alone.
        assert_eq!(values, ["--color=", "--width"]);
        assert_eq!(flags[0].description.as_deref(), Some("Colour the output"));
    }

    #[test]
    fn a_flag_keeps_the_first_description_it_was_given() {
        let flags = parse_help(concat!(
            "  -h, --help\n",
            "  -h, --help    Print help\n",
            "  -h, --help    Print help and exit\n",
        ));
        assert_eq!(flags.len(), 2, "{flags:?}");
        // The first mention had none, so the second supplies it; the third does not
        // overwrite what is already there.
        assert_eq!(flags[0].description.as_deref(), Some("Print help"));
    }
}
