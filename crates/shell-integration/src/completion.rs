//! Asking the user's own shell what completes.
//!
//! The alternative approaches were weighed in COMPETITIVE-SPEC §3.2 and rejected:
//! shipping a corpus of specs goes stale and knows nothing about internal tools,
//! and running `--help` executes an arbitrary program out of `PATH` to find out
//! what its flags are. fish parses man pages specifically to avoid that.
//!
//! zsh's compsys already knows every spec the user has installed and is already
//! correct about them. So this drives a real zsh and reads what it offers. Nothing
//! is guessed, nothing the user has not already installed is consulted, and a
//! private tool with its own completion works for free.
//!
//! It lives in `shell-integration` rather than `terminal-core` because it reads
//! *rendered* output — columns, padding, a redrawn prompt. `terminal-core` is an
//! OSC/CSI scanner that deliberately does not interpret the screen, so it has no
//! screen lines to hand over; and this crate already owns [`crate::Shell`] and
//! already starts the user's shell to ask it questions.
//!
//! ## Three shells, three drivers
//!
//! There is no common mechanism to abstract over, so there is no abstraction:
//!
//! - **zsh** has no way to answer except by being driven interactively on a pty,
//!   because compsys only exists inside a widget context. That is the rest of this
//!   comment, and [`zsh_completions`].
//! - **fish** answers a plain subprocess in one line, `complete --do-complete=`,
//!   and writes value and description on stdout. [`fish_completions`].
//! - **bash** sits between them: it has the machinery, but nothing is registered
//!   until something registers it, and on macOS nothing does. [`bash_completions`]
//!   therefore reports what it *observed* — candidates from a completion that ran,
//!   or `Partial` with the reason there was none — which is what
//!   [`ShellCompletions::support`] is for. `Supported` is written only where a
//!   completion actually ran, never because a shell was found or a file existed.
//!
//! [`completion_shell`] picks between them from the user's own `$SHELL`, and anything
//! else answers `Unsupported` with a reason rather than failing — see
//! [`UndrivableShell`] and [`no_driver_completions`]. The other completions in the
//! product — `PathComplete` and `CommandHistory` — already work without a shell, so an
//! unrecognised one costs flags and subcommands, not completion, and every reason here
//! says so.
//!
//! Resolving and asking are two calls rather than one, and the split is not for
//! tidiness: the shipped caller is the cache in `tervin-app`, which files each answer
//! under the shell that gave it and so has to resolve before it asks. A single
//! resolve-and-ask function is one the cache cannot use, and the arm inside it is one
//! that never runs — which is exactly what happened to the `--help` fallback for a
//! shell with no driver.
//!
//! ## The one path that does execute something
//!
//! `--help` parsing exists, and it is off. [`crate::help_parse`] holds it, and
//! [`completions_from`] and [`no_driver_completions`] are the only things that call it:
//! only when the user has turned it on in Settings *and* the shell offered nothing for
//! this line. When it runs, the answer carries [`ShellCompletions::help_program`]
//! naming the binary that was started, so nothing downstream can present a program's
//! own account of itself as something the user's completion system knew.
//!
//! ## zsh: the parts that are not obvious
//!
//! Established against a real zsh 5.9 on a real pty (spec 03, slice 03.1). Every
//! one of these fails *silently* when it is wrong, and the failure looks exactly
//! like "this shell has no completions installed":
//!
//! - Completion functions only exist inside a widget context, so there has to be an
//!   **interactive zsh on a pty** to send keystrokes to. A plain subshell has no
//!   completion system to ask.
//! - **`-f`** skips the user's rc files. Their plugins and prompt must not affect
//!   the answer, and their startup code should not run to service a keystroke.
//!   The cost is that `compinit` must be loaded explicitly.
//! - **`compinit -u -D`**: without `-u` it prompts about insecure directories and
//!   hangs; without `-D` it rebuilds the dump — and writing the user's `.zcompdump`
//!   behind their back is not this module's business.
//! - **`LISTMAX` large, and *not* `list-prompt`.** Without `LISTMAX` zsh asks "do
//!   you wish to see all 141 possibilities (560 lines)?" and lists nothing. Setting
//!   `list-prompt` as well — which an earlier version of this did — enables the
//!   scrolling pager instead: on a 24-row pty the listing stops after 23 of git's
//!   141 subcommands and ends `At Top: Hit TAB for more`. That reads as a short but
//!   successful answer, which is worse than an obvious failure.
//! - **`TERM=dumb` disables ZLE**, and without ZLE there is no completion system at
//!   all: Tab is inserted as a literal tab and the reply is empty.
//! - **The cwd decides the answer.** `git checkout ` outside a repository offers
//!   nothing at all, so the caller says which directory it is asking about.
//! - **`PATH` decides it too**, and it is passed rather than inherited. Which
//!   completion specs `compinit` finds and which binaries the specs then run both
//!   follow from the search path, so it is an input to the answer in the same way
//!   the directory is — and a cache above this one has to be able to say which
//!   search path an answer came from. Passing it means the child really did run
//!   under the path the answer is filed under, rather than under whatever the
//!   process happened to have at the time.
//! - **`Read` on a pty blocks with no way to interrupt it**, so a deadline checked
//!   between reads is not a deadline. Reading happens on its own thread behind a
//!   channel. This is the failure that would otherwise freeze typing.
//! - **The redraw does not reprint the prompt, it steps over it.** When the widget
//!   returns, zsh moves the cursor up over the whole listing and forward past the
//!   prompt — `ESC[141A … ESC[16C` — so there is no second prompt to find in the
//!   text. Strip the CSI without applying it and the redrawn line arrives welded to
//!   the last candidate: `write-tree  -- create tree from the current indexgit`. The
//!   cursor-up is the boundary, and it has to be found before decoding.
//!
//! ## Synchronisation, which is the actual problem
//!
//! Knowing when a listing has finished needs a marker the child prints and a read
//! loop that waits for it. The first attempt printed one from inside the completing
//! widget and read back an empty listing every time: **ZLE flushes the completion
//! display when the widget returns**, so anything the widget prints lands *before*
//! the candidates. The stream reads `<echo of the line><MARKER>\r\n<candidates>`.
//!
//! The terminator therefore has to be a second *keystroke*, not a second statement:
//! `^T` runs completion and nothing else, `^G` prints the end marker and nothing
//! else, and the line, `^T` and `^G` are written together. ZLE reads `^G` after the
//! flush, so the marker is genuinely last. Verified at pty widths 1, 100, 110 and
//! 200 for `git commit -`, `git ` and `git checkout `, and still last when `^G` was
//! written 50 ms later while compsys was still working.
//!
//! The flush that forces that decision hands the *opening* edge over for free: what
//! `^T`'s widget prints before it completes lands after the echo and before the
//! candidates, which is precisely where a start marker belongs. So `_tervin_go`
//! prints one, and the answer is what lies between the two markers rather than what
//! lies after a row that looked like the echo. That was the earlier rule and it broke
//! on rendering: an echo wider than the pty wraps, zsh's wrap workaround inserts a
//! space, and a search for the typed text then finds it nowhere — see
//! [`parse_listing`], which now fails rather than reporting the loss as an answer.
//!
//! There is a race in front of that, and on macOS it is fatal rather than flaky.
//! Until ZLE takes the tty into raw mode the line discipline still owns the control
//! characters, and `^T` is `VSTATUS` there: the kernel eats it and prints `load:
//! 4.72  cmd: zsh 73522 running 0.07u 0.12s` where the candidates should be. So the
//! driver sends a bare `^G` first and waits for the marker it prints. `^G` is safe
//! to send early — it means nothing to the line discipline, so it simply waits in
//! the input queue — and a marker coming back is proof that ZLE is running, that the
//! bindings exist, and that `^T` will now reach the widget rather than the kernel.
//!
//! Everything is bounded by a deadline. A shell that does not answer promptly is
//! one that offers no completions, never one that hangs the caller.
//!
//! `TERVIN_COMP_DEBUG=1` dumps the raw and decoded streams. Every failure in here
//! is silent and looks identical to every other failure, so use it.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use tervin_core::CapabilityLevel;

use crate::help_parse::{fall_back_to_help_within, HelpParsing, HELP_TIMEOUT};
use crate::Shell;

/// One thing the shell offered.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct ShellCompletion {
    /// The candidate itself, e.g. `--all`.
    pub value: String,
    /// zsh's own description, where it gave one.
    pub description: Option<String>,
}

/// One shell's answer, and how much of an answer it is.
///
/// The second field is the honesty rule made structural, and bash is why it exists:
/// `/bin/bash` on macOS is 3.2 with no bash-completion installed, so "the shell was
/// driven" and "the shell had something to say" are different facts. A caller that
/// only ever saw candidates would show the second as the first — an empty menu, with
/// nothing to say why it is empty. `Partial` carries the reason; `Supported` is
/// written only where a completion actually ran.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct ShellCompletions {
    pub candidates: Vec<ShellCompletion>,
    /// What was observed, never what was configured. A registered completion that
    /// ran and offered nothing is `Supported` with an empty list — `git checkout `
    /// outside a repository is exactly that, and it is an answer.
    pub support: CapabilityLevel,
    /// The program Tervin executed to read this answer, when it executed one.
    ///
    /// `None` for every answer that came out of a shell, which is every answer unless
    /// `--help` parsing has been turned on in Settings. When it is `Some`, a binary
    /// was started to produce this — see [`crate::help_parse`] — and the menu says so
    /// instead of crediting the shell. The two are a different claim: one is what the
    /// user's completion system already knew, the other is what a program said about
    /// itself when Tervin ran it.
    pub help_program: Option<String>,
    /// The options typed so far, each with its line of that program's help (#1008). Empty where no
    /// program was run.
    #[serde(default)]
    pub options: Vec<crate::option_help::OptionHelp>,
}

impl ShellCompletions {
    /// A completion ran and this is what it said.
    fn observed(candidates: Vec<ShellCompletion>) -> Self {
        Self {
            candidates,
            // Observed per answer: reached only after a completion ran, as in a real bash in
            // `bash_offers_the_branch_when_a_completion_for_git_is_registered`.
            support: CapabilityLevel::Supported,
            help_program: None,
            options: Vec::new(),
        }
    }

    /// The shell was driven and had nothing to offer, for a reason worth stating.
    fn partial(note: impl Into<String>) -> Self {
        Self {
            candidates: Vec::new(),
            support: CapabilityLevel::partial(note),
            help_program: None,
            options: Vec::new(),
        }
    }

    /// Nothing was asked, because there is no driver for this shell.
    ///
    /// The third arm of the same vocabulary, and an *answer* rather than an error on
    /// purpose. "Tervin cannot ask" is a fact about Tervin, not a failure of the
    /// request: nothing went wrong, nothing timed out, and a caller that has to catch
    /// it separately is a caller that will eventually report it as a broken shell.
    /// Empty candidates with the reason in the field every other shortfall arrives in
    /// means one code path draws all three.
    pub fn undrivable(shell: &UndrivableShell) -> Self {
        Self {
            candidates: Vec::new(),
            support: CapabilityLevel::unsupported(shell.reason.clone()),
            help_program: None,
            options: Vec::new(),
        }
    }
}

/// A shell there is no driver for, and what completion falls back to.
///
/// Two fields rather than one sentence because the two halves are wanted separately.
/// The completion menu is answering a question just asked and shows the reason alone;
/// the surface that states this wants the shell in a column of its own. A single string
/// would have to be taken apart again by whichever of them needed the halves.
///
/// **Where this is said, and it is said in exactly two places.** [`Self::notice`] is
/// recorded in `AppState::startup_notices`, which de-duplicates by exact string, so
/// twenty keystrokes against an undrivable shell leave one line rather than twenty —
/// that is 03.6's "said once", and it is a property of the recording rather than of a
/// flag anyone has to remember to set. The pair is also drawn as a row in
/// Settings → **Bridge**, reached by `commands::environment`, so a nushell user who
/// never presses ⌘E is still told. That row was in Settings → Shell integration until
/// `21-new-surfaces.md` §21.8 built Bridge as a Settings tab, and it **moved** rather
/// than gaining a twin: `settings.bridge.dom.test.tsx` renders both sections and counts
/// the sentence, because two surfaces stating one degradation is how one of them goes
/// stale. 03.6's exit criterion named a Bridge *panel*, which was never built and will
/// not be; the tab is what satisfies it.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct UndrivableShell {
    /// The shell as the user would name it: `nushell`, `PowerShell`.
    pub shell: String,
    /// Why, and what still works.
    ///
    /// Never a bare "not supported": this is the only sentence a nushell user is ever
    /// shown about completion, so it has to end somewhere other than a dead end.
    pub reason: String,
}

impl UndrivableShell {
    /// The one sentence this is worth saying, once.
    ///
    /// Built here rather than at whichever call site shows it, so that the notice and
    /// the row beside it cannot drift: they are the same fact in two shapes.
    ///
    /// A pure function of the two fields, and it has to stay one. "Once" is enforced by
    /// `AppState::notice` refusing a string it already holds, so a sentence carrying a
    /// timestamp, a line, or a count would be a different string every keystroke and the
    /// de-duplication would silently stop working.
    pub fn notice(&self) -> String {
        format!("Completion: {}. {}", self.shell, self.reason)
    }
}

/// What is true of every shell Tervin has no driver for.
///
/// Both halves are load-bearing and both were arrived at by reading the sentence as a
/// user with no idea what Tervin drives. Naming zsh, bash and fish is what keeps it
/// from being a dead end in the first clause — a nushell user otherwise learns only
/// that this shell is not driven, and cannot tell whether any shell is. `PathComplete`
/// and `CommandHistory` never needed a shell and are unaffected, so the second clause
/// is the honest report that one kind of completion is missing rather than that
/// completion is.
const NO_DRIVER: &str = "Tervin has no completion driver for this shell: it drives zsh, \
                         bash and fish. Path and command history still complete.";

#[derive(Debug, thiserror::Error)]
pub enum CompletionError {
    /// A driver was entered and its own binary was not where the caller said.
    ///
    /// Not the shell-with-no-driver case, which is [`UndrivableShell`] and an answer
    /// rather than a failure. This is the narrow one where [`completion_shell`] found
    /// a `zsh` and the driver then could not: a search path that changed underneath
    /// the two calls. It carries a reason because a bare variant would leave the
    /// caller to invent one.
    ///
    /// The reason is a whole sentence ending in what still completes, for the same
    /// reason [`UndrivableShell::reason`] is: the menu prints it verbatim — this is the
    /// one failure code it does not wrap in "could not complete this line", because
    /// nothing about the line failed — and a fragment would leave the user at a dead end
    /// with no idea that path and history completion are unaffected.
    #[error("{reason}")]
    Unsupported { reason: String },
    #[error("the shell did not answer in time")]
    TimedOut,
    #[error("could not drive the shell: {0}")]
    Io(String),
    /// The shell answered and Tervin could not read the answer.
    ///
    /// A failure and not an empty list, which is the distinction the honesty rule turns
    /// on here: "your shell offered nothing for this line" is a claim about the user's
    /// completion system, and a parser that lost the answer has observed nothing of the
    /// kind. Reported as an error rather than a `Partial` so it also cannot reach
    /// [`crate::help_parse::fall_back_to_help`], which would read the empty candidate
    /// list as the shell having nothing to say and run a program to make up the
    /// difference — for a line the shell had in fact completed.
    #[error("{reason}")]
    Unreadable { reason: String },
}

impl CompletionError {
    fn unsupported(reason: impl Into<String>) -> Self {
        Self::Unsupported {
            reason: reason.into(),
        }
    }
}

/// The child's prompt, made recognisable.
///
/// This is `PS1`, not something printed once: it is here so the prompt can be told
/// apart from a candidate wherever zsh chooses to redraw it. Deliberately not a
/// word — a plausible-looking marker is how a reader ends up cutting a listing at a
/// candidate that merely resembled one.
///
/// It cannot synchronise anything on its own, which is the mistake worth not
/// repeating: the prompt is emitted again on every redraw, so counting occurrences
/// cannot tell "setup finished" from "listing finished".
const MARKER: &str = "@@TERVIN-READY@@";

/// The same marker, written so the shell's echo of the setup line cannot match it.
///
/// zsh echoes what is typed. A setup line containing the marker literally is a
/// setup line whose *echo* contains the marker, so a reader sees it before the
/// command has run and carries on to read the echo as candidates — precisely the
/// mistake the spike made. Split by an empty quote, the echo reads
/// `@@TERVIN''-READY@@` while the value zsh uses is unchanged.
const MARKER_LITERAL: &str = "@@TERVIN''-READY@@";

/// Printed by the `^G` widget, after the listing has been flushed.
///
/// The only thing in the stream that means "the shell has finished answering", and
/// the reason it is a second *keystroke* rather than a second statement is in the
/// module comment: anything the completing widget prints lands before the listing.
const END: &str = "@@TERVIN-END@@";
const END_LITERAL: &str = "@@TERVIN''-END@@";

/// Printed by the `^T` widget *before* it completes, so the answer has a left edge.
///
/// The flush that makes [`END`] have to be a keystroke is what makes this one work as a
/// statement: anything the completing widget prints lands before the candidates, which
/// is wrong for an end marker and exactly right for a start marker.
///
/// It is preceded by `\r\n` and that is not cosmetic. Printed at the cursor, the marker
/// would begin wherever the echo happened to leave it, and a marker that starts in the
/// last few columns is a marker the terminal wraps — with a padding space inserted into
/// the middle of it, so the thing being searched for is not in the stream. On a fresh
/// row it cannot wrap: 16 characters against [`COLS`].
const START: &str = "@@TERVIN-START@@";
const START_LITERAL: &str = "@@TERVIN''-START@@";

/// How long the whole exchange may take: spawn, `compinit`, and one completion.
///
/// Measured end to end on zsh 5.9 / git 2.50.1 / macOS: 378 ms for `git `, 551 ms
/// for `git commit -`, 657 ms for `git checkout `, which shells out to git. A budget
/// tuned on the fast case reports "this shell has no completions" for the slow one,
/// which is a lie about the user's shell rather than a lost frame, so this is a
/// ceiling with roughly three times the headroom rather than a target. Nobody waits
/// on it: 03.3 puts this behind a cache and an async command.
///
/// The other two drivers share the ceiling and are nowhere near it — `git checkout `
/// takes about 100 ms under both bash and fish on the same machine, since neither
/// needs a pty or an interactive shell. They keep the same number because what it
/// bounds is the same thing: a completion is arbitrary code, and `git` on a slow
/// filesystem is slow in any shell.
pub const DEFAULT_TIMEOUT: Duration = Duration::from_secs(2);

/// The pty the child believes it is drawing on.
///
/// Width is a real trade and there is no setting that wins both halves. At
/// `COLUMNS=1` every candidate lands on its own line, but a group that carries
/// descriptions has its *values* truncated to fit: `git ` returns 141 rows cut to
/// three characters — `add am app arc arc …`, 87 distinct out of 141 — which is the
/// wrong answer rather than a plainer one. A real width keeps whole values and
/// their descriptions, and charges column packing instead: `git checkout ` put
/// twelve entries on one row. Columns can be unpacked (see [`parse_listing`]);
/// truncated values cannot be recovered. So: a real width.
///
/// 120 fits every row git produces here — the longest, `blame`'s, is 84 characters —
/// and is no wider than it needs to be, since every extra column is another entry
/// packed onto a row that has to be split apart again. A description longer than the
/// row is still truncated by zsh before it is written, and there is nothing this can
/// do about that: what arrives is all there is.
const COLS: u16 = 120;

/// Enough rows that a long listing is not the child's problem.
///
/// This reads the byte stream rather than a screen grid, so scrolling costs
/// nothing; the height only has to keep zsh from deciding the listing needs
/// managing. `LISTMAX` is what actually suppresses the "all N possibilities"
/// question, and there is no pager because `list-prompt` is unset.
const ROWS: u16 = 200;

// ==================================================== which shell gets asked

/// A shell there is a driver for, and the binary that will answer.
///
/// Not `Shell`: that enum names every shell Tervin can *report from*, which includes
/// two it cannot ask about completion. Making the difference a type means the
/// dispatch below has no arm for a shell with no driver, rather than an arm that
/// cannot be reached and would have to panic if it were.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CompletionShell {
    Zsh(PathBuf),
    Bash(PathBuf),
    Fish(PathBuf),
}

impl CompletionShell {
    /// The binary that will be run.
    ///
    /// Public because it is part of a cached answer's identity: the same prefix in
    /// the same directory means something different under a different shell, so a
    /// caller that keeps answers has to be able to name the one each came from.
    pub fn program(&self) -> &Path {
        match self {
            Self::Zsh(p) | Self::Bash(p) | Self::Fish(p) => p,
        }
    }
}

/// Ask a shell what completes `line`, once [`completion_shell`] has said which.
///
/// Resolution is a separate step because the caller that keeps answers has to resolve
/// the shell anyway — it is part of what an answer is filed under, since the same
/// prefix in the same directory means something different under a different shell —
/// and because whoever states the degradation needs the [`UndrivableShell`] itself,
/// not an empty list derived from it. Resolving twice would be two chances to
/// disagree. [`no_driver_completions`] is the other half of the pair, for the case
/// where resolution found nothing to drive.
///
/// The dispatch is on `$SHELL` and not on "whatever is installed", because the answer
/// is meant to be the user's own: a fish user's completions live in fish, and offering
/// them zsh's — which macOS always has — would be answering a question they did not
/// ask.
///
/// `help` is the user's own answer to whether Tervin may run a program to learn its
/// flags, and it is [`HelpParsing::Off`] unless they have turned it on.
///
/// **The `--help` fallback is consulted here and in [`no_driver_completions`], and
/// nowhere else** — the two places where the shell's own answer is known, which is the
/// only place the decision can be taken. A command the user's shell already completes
/// must never cause an execution, so [`crate::help_parse::fall_back_to_help`] is handed the shell's answer
/// and declines on the strength of it. Called any earlier — from the menu, from the
/// cache — that condition would not be in scope, and the feature would run a program on
/// every keystroke instead of on the few where the shell had nothing to say.
pub fn completions_from(
    shell: &CompletionShell,
    line: &str,
    cwd: &Path,
    search_path: &str,
    help: HelpParsing,
    timeout: Duration,
) -> Result<ShellCompletions, CompletionError> {
    completions_from_within(shell, line, cwd, search_path, help, timeout, HELP_TIMEOUT)
}

/// [`completions_from`] with both deadlines supplied rather than one supplied and one
/// reached for.
///
/// There are two executions on this path and they are bounded separately — the shell
/// driver by `timeout`, the program's own `--help` by `help_timeout` — because they are
/// different questions. [`DEFAULT_TIMEOUT`] is three times a measured `compinit` and one
/// completion; [`HELP_TIMEOUT`] is two orders of magnitude above a measured `--help`.
/// Collapsing them would either charge a keystroke for the wrong budget or make one of
/// the two constants unreachable, so [`completions_from`] keeps passing the shipped pair
/// and this is the seam for a caller that wants the behaviour without the latency
/// budget.
///
/// That caller is the test suite, and the gap it was left in is the one
/// [`fall_back_to_help_within`] was added to close — closed halfway, because the only
/// way in from outside this crate still hard-coded the second deadline.
/// `turning_the_setting_on_is_what_runs_the_program` asks whether the setting is what
/// runs the program, which is a claim about a gate and not about a clock; on a machine
/// running fifty-odd test binaries at once it failed three different ways for the same
/// reason — the shell driver timed out, or the help run was killed before `/bin/sh` had
/// written anything (reading as "the probe was not executed"), or it was killed after
/// that and before the text arrived (reading as an empty answer). All three are the
/// interactive budget charged to a claim that was never about latency.
#[allow(
    clippy::too_many_arguments,
    reason = "both deadlines are inputs to the answer, and collapsing either into a \
              struct would hide which execution it bounds"
)]
pub fn completions_from_within(
    shell: &CompletionShell,
    line: &str,
    cwd: &Path,
    search_path: &str,
    help: HelpParsing,
    timeout: Duration,
    help_timeout: Duration,
) -> Result<ShellCompletions, CompletionError> {
    let confined = help == HelpParsing::WhileTyping;
    let answer = match shell {
        CompletionShell::Zsh(_) => zsh_completions(line, cwd, search_path, confined, timeout)
            .map(ShellCompletions::observed),
        CompletionShell::Bash(_) => bash_completions(line, cwd, search_path, confined, timeout),
        CompletionShell::Fish(_) => fish_completions(line, cwd, search_path, confined, timeout),
    }?;
    Ok(fall_back_to_help_within(
        answer,
        line,
        cwd,
        search_path,
        help,
        help_timeout,
    ))
}

/// What a shell there is no driver for answers, and what `--help` may add to it.
///
/// The other arm of [`completion_shell`], and a function rather than two lines at the
/// one call site because of how it went wrong: the arm lived inside a `completions`
/// that resolved the shell for itself, the shipped caller resolves the shell for its
/// own cache key and so never entered that function, and the `--help` fallback
/// therefore ran for every shell **except** the one it was written for. A nushell user
/// who had turned the setting on read "Tervin has no driver for this shell" while the
/// same line under a bash with nothing registered ran `mytool --help`.
///
/// Nothing was asked here, so there is nothing for the fallback to be a fallback *to* —
/// which is the whole reason it applies: it is exactly the user this feature is for, if
/// they have asked for it. [`crate::help_parse::fall_back_to_help`] leaves the reason in place when it
/// declines to run anything, so a nushell user who has not turned it on still reads why
/// their shell was not asked rather than reading nothing.
pub fn no_driver_completions(
    undrivable: &UndrivableShell,
    line: &str,
    cwd: &Path,
    search_path: &str,
    help: HelpParsing,
) -> ShellCompletions {
    no_driver_completions_within(undrivable, line, cwd, search_path, help, HELP_TIMEOUT)
}

/// [`no_driver_completions`] with the help deadline as an argument.
///
/// **The other half of the seam [`completions_from_within`] describes, and the half that
/// was left open.** That doc says the gap was "closed halfway, because the only way in
/// from outside this crate still hard-coded the second deadline" — and it was closed for
/// the shells with drivers while this path, the one the fallback exists *for*, kept
/// reaching for the constant. The failure is the same one written up there and it
/// arrived the same way: `an_undrivable_shell_reaches_the_help_fallback_the_user_turned_on`
/// asks whether the fallback ran for a shell Tervin cannot drive, which is a claim about
/// a code path and not about a clock, and on a Linux runner building the whole workspace
/// the interactive second expired before `/bin/sh` was scheduled. It read an empty list
/// and reported the machine's load as the defect the test was written for.
///
/// [`HELP_TIMEOUT`] stays a second, because a menu is opening and someone is waiting.
/// Lengthening it to quiet a test would charge every real keystroke for the runner.
pub fn no_driver_completions_within(
    undrivable: &UndrivableShell,
    line: &str,
    cwd: &Path,
    search_path: &str,
    help: HelpParsing,
    help_timeout: Duration,
) -> ShellCompletions {
    fall_back_to_help_within(
        ShellCompletions::undrivable(undrivable),
        line,
        cwd,
        search_path,
        help,
        help_timeout,
    )
}

/// The shell that will be asked, from the user's own environment.
pub fn completion_shell(search_path: &str) -> Result<CompletionShell, UndrivableShell> {
    completion_shell_named(&std::env::var("SHELL").unwrap_or_default(), search_path)
}

/// The same, told which shell to look for rather than reading the process's own.
///
/// The seam is here for the same reason `PATH` is an argument and not a global read
/// (see the module comment): "an unrecognised shell is refused with a reason" is a
/// claim that has to be testable, and the only other way to test it is to write
/// `SHELL` into the process environment while other threads are spawning children
/// off it. That is a data race, not a test.
pub fn completion_shell_named(
    program: &str,
    search_path: &str,
) -> Result<CompletionShell, UndrivableShell> {
    // A driver exists and its binary is not here, which is a different fact from
    // having no driver and reads differently: the first is fixable by installing the
    // shell, the second is not fixable by the user at all.
    let missing = |shell: &str| UndrivableShell {
        shell: shell.to_string(),
        reason: format!(
            "$SHELL is {program}, and no {shell} was found on the search path. \
             Path and command history still complete."
        ),
    };
    match Shell::detect(program) {
        Some(Shell::Zsh) => zsh_program(search_path)
            .map(CompletionShell::Zsh)
            .ok_or_else(|| missing("zsh")),
        Some(Shell::Bash) => bash_program(search_path)
            .map(CompletionShell::Bash)
            .ok_or_else(|| missing("bash")),
        Some(Shell::Fish) => fish_program(search_path)
            .map(CompletionShell::Fish)
            .ok_or_else(|| missing("fish")),
        Some(other) => Err(UndrivableShell {
            shell: other.name().to_string(),
            reason: NO_DRIVER.to_string(),
        }),
        // Named `none` rather than left blank, because the shell is a column in
        // Settings and a blank cell there reads as a row that failed to load.
        None if program.is_empty() => Err(UndrivableShell {
            shell: "none".to_string(),
            reason: "$SHELL is not set, so there is no shell to ask what completes a \
                     command line. Path and command history still complete."
                .to_string(),
        }),
        // The name the user would recognise, which is the one they typed into `chsh`.
        // The whole path would be accurate and unreadable in a 96px column.
        None => Err(UndrivableShell {
            shell: Path::new(program)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or(program)
                .to_string(),
            reason: NO_DRIVER.to_string(),
        }),
    }
}

/// The zsh that will be driven, or `None` when there is none.
///
/// The user's own when `$SHELL` is a zsh, so their compsys version is the one asked;
/// otherwise the first `zsh` on the search path, then the usual absolute locations
/// for the case where the path handed in is a narrow one.
fn zsh_program(search_path: &str) -> Option<PathBuf> {
    named_shell("zsh")
        .or_else(|| program_on_path(search_path, "zsh"))
        .or_else(|| first_existing(&["/bin/zsh", "/usr/bin/zsh", "/usr/local/bin/zsh"]))
}

fn bash_program(search_path: &str) -> Option<PathBuf> {
    named_shell("bash")
        .or_else(|| program_on_path(search_path, "bash"))
        // Always present on macOS, and always 3.2 there. The driver works against it;
        // what it will not have is anything registered. See [`bash_completions`].
        .or_else(|| first_existing(&["/bin/bash", "/usr/bin/bash"]))
}

fn fish_program(search_path: &str) -> Option<PathBuf> {
    named_shell("fish")
        .or_else(|| program_on_path(search_path, "fish"))
        .or_else(|| {
            first_existing(&[
                "/opt/homebrew/bin/fish",
                "/usr/local/bin/fish",
                "/usr/bin/fish",
            ])
        })
}

/// `$SHELL`, when it is exactly the binary asked for.
///
/// Exact rather than [`Shell::detect`]: `detect` reads `sh` as bash, which is right
/// for reporting prompt marks and wrong here, because `/bin/sh` is bash in POSIX
/// mode and refuses the flags this driver passes it.
fn named_shell(name: &str) -> Option<PathBuf> {
    let shell = PathBuf::from(std::env::var("SHELL").ok()?);
    (shell.file_name()? == name && shell.exists()).then_some(shell)
}

fn program_on_path(search_path: &str, name: &str) -> Option<PathBuf> {
    search_path
        .split(':')
        .filter(|dir| !dir.is_empty())
        .map(|dir| Path::new(dir).join(name))
        .find(|candidate| candidate.is_file())
}

fn first_existing(paths: &[&str]) -> Option<PathBuf> {
    paths
        .iter()
        .map(PathBuf::from)
        .find(|candidate| candidate.exists())
}

/// macOS's own way to start a process under a rule. By its full path: a `sandbox-exec` found on
/// `PATH` would be a program choosing its own rule.
const SANDBOX: &str = "/usr/bin/sandbox-exec";

/// Everything a shell does, less any socket: `network*` covers Unix ones, so an `ssh` that is
/// already connected and a Docker daemon are out of reach as well.
const NO_NETWORK: &str = "(version 1)(allow default)(deny network*)";

/// The program and first arguments that start `shell`.
///
/// `confined` is a completion nobody pressed a key for (#972). A completion function is anybody's
/// code: zsh's own lists `scp build:/reports/` by running `ssh build`, which at a pause in typing
/// would be Tervin contacting a machine unasked. No list of commands says which of them do that,
/// so the kernel refuses all of them, and where it cannot be asked to the shell is not started.
fn launch(shell: &Path, confined: bool) -> Result<Vec<std::ffi::OsString>, CompletionError> {
    if !confined {
        return Ok(vec![shell.into()]);
    }
    if !Path::new(SANDBOX).exists() {
        return Err(CompletionError::unsupported(
            "a shell is asked for a suggestion only where it can be kept off the network, which \
             needs macOS. ⌘E still asks it.",
        ));
    }
    Ok(vec![
        SANDBOX.into(),
        "-p".into(),
        NO_NETWORK.into(),
        shell.into(),
    ])
}

// ==================================================== zsh

/// Ask zsh what completes `line`, as if it had been typed in `cwd`.
///
/// `line` is the command line as typed, e.g. `git commit -`. `cwd` is not a
/// convenience: `git checkout ` asked from outside a repository offers nothing at
/// all, and a driver that inherits Tervin's own directory answers a different
/// question from the one the user is typing. `search_path` is the `PATH` the child
/// runs under, for the same reason — see the module comment — and the caller that
/// has one to hand is [`crate::completion`]'s only production caller, the cache in
/// `tervin-app`, which files each answer under the path that produced it.
///
/// The returned candidates are whatever the user's own compsys offers. Nothing is
/// added, nothing is guessed, and no binary is executed to find out its flags.
pub fn zsh_completions(
    line: &str,
    cwd: &Path,
    search_path: &str,
    confined: bool,
    timeout: Duration,
) -> Result<Vec<ShellCompletion>, CompletionError> {
    let zsh = zsh_program(search_path).ok_or_else(|| {
        CompletionError::unsupported(
            "no zsh was found on the search path or in $SHELL. Path and command \
             history still complete.",
        )
    })?;

    let pty = portable_pty::native_pty_system();
    let pair = pty
        .openpty(portable_pty::PtySize {
            rows: ROWS,
            cols: COLS,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| CompletionError::Io(e.to_string()))?;

    let mut argv = launch(&zsh, confined)?.into_iter();
    let mut cmd = portable_pty::CommandBuilder::new(argv.next().unwrap_or_default());
    cmd.args(argv);
    cmd.arg("-f");
    cmd.arg("-i");
    cmd.cwd(cwd);
    // Not `dumb`. zsh disables ZLE on a terminal it cannot drive, and without ZLE
    // there is no completion system to ask: Tab is inserted as a literal tab and
    // the reply is empty. That failure looks exactly like a shell with no
    // completions installed, which is the wrong conclusion to draw from it.
    cmd.env("TERM", "xterm-256color");
    // Stated rather than inherited: the search path is what decides which specs
    // `compinit` finds and which binary a spec shells out to, so an answer is only
    // filed correctly if the child really ran under the path it is filed under.
    cmd.env("PATH", search_path);
    // The child must not inherit whatever started Tervin, for the same reason a
    // pane must not: it changes the answer for reasons the user cannot see.
    for key in ["ZDOTDIR", "CLAUDECODE", "CLAUDE_CODE_CHILD_SESSION"] {
        cmd.env_remove(key);
    }

    let mut child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| CompletionError::Io(e.to_string()))?;
    drop(pair.slave);

    let reader = pair
        .master
        .try_clone_reader()
        .map_err(|e| CompletionError::Io(e.to_string()))?;
    let mut writer = pair
        .master
        .take_writer()
        .map_err(|e| CompletionError::Io(e.to_string()))?;

    let rx = spawn_reader(reader);
    let mut acc: Vec<u8> = Vec::new();
    let deadline = Instant::now() + timeout;
    let result = (|| -> Result<Vec<ShellCompletion>, CompletionError> {
        // Two widgets, not one, and that is the whole protocol: `^T` completes and
        // says nothing, `^G` says so and completes nothing. See the module comment
        // for why a single widget that does both cannot work.
        //
        // `list-choices` and not `expand-or-complete`: that one lists nothing where it can add to
        // the line, so a word with one completion, or one shared beginning, came back as its
        // missing letters, `ut` for `git checko` (#972).
        //
        // `bindkey -e` because the user's `$EDITOR` decides which keymap is `main`,
        // and `bindkey` writes into whichever that is. Pinning it removes a source
        // of difference between two machines running the same code.
        let setup = format!(
            "PS1='{MARKER_LITERAL}'; PS2=''; RPS1=''; \
             LISTMAX=9999; \
             autoload -Uz compinit && compinit -u -D; \
             zstyle ':completion:*' menu no; \
             bindkey -e; \
             _tervin_go() {{ print -n '\\r\\n{START_LITERAL}'; zle list-choices; }}; \
             _tervin_end() {{ print -n '{END_LITERAL}'; }}; \
             zle -N _tervin_go; zle -N _tervin_end; \
             bindkey '^T' _tervin_go; bindkey '^G' _tervin_end\n"
        );
        write_all(&mut writer, setup.as_bytes())?;

        // A bare `^G` first, and wait for the marker it prints. This is a handshake
        // about the *terminal*, not about the shell, and it is not optional on
        // macOS: until ZLE takes the tty into raw mode the line discipline still
        // owns the control characters, and `^T` is `VSTATUS` there — the kernel
        // eats it, prints `load: 4.72  cmd: zsh running 0.07u 0.12s`, and the
        // completion never happens. `^G` is safe to send early because it has no
        // meaning to the line discipline: it waits in the input queue and ZLE runs
        // the widget when it gets there. So an END that comes back is proof that
        // ZLE is running, the bindings exist, and `^T` will reach the widget.
        write_all(&mut writer, b"\x07")?;
        read_until(&rx, &mut acc, END, deadline, 1)?;

        // The line and both keystrokes in one write. ZLE consumes them in order and
        // reads `^G` only after it has flushed the listing that `^T` produced, so
        // there is nothing to be gained by spacing them out — 03.1 checked that
        // too, with `^G` delayed 50 ms into a completion still in progress.
        let mut keys = line.as_bytes().to_vec();
        keys.extend_from_slice(b"\x14\x07");
        write_all(&mut writer, &keys)?;

        let listing = read_until(&rx, &mut acc, END, deadline, 1)?;
        parse_listing(&listing, line)
    })();

    let _ = writer.write_all(b"\x03\x04");
    let _ = child.kill();
    let _ = child.wait();
    result
}

fn write_all(w: &mut Box<dyn Write + Send>, bytes: &[u8]) -> Result<(), CompletionError> {
    w.write_all(bytes)
        .and_then(|()| w.flush())
        .map_err(|e| CompletionError::Io(e.to_string()))
}

/// Read until the marker has been seen `count` times, or time runs out.
///
/// Returns everything read and clears the accumulator, so the next wait starts from
/// the bytes that follow rather than re-matching a marker already consumed.
///
/// **The accumulator holds bytes, and the conversion to text happens over all of
/// them.** Each read is up to 4096 bytes off a pty and a character does not have to
/// respect that boundary, so converting chunk by chunk replaced any multi-byte
/// character that straddled one with `U+FFFD` before anything downstream could see it:
/// a branch or filename with an accent in it, corrupted by nothing more than where the
/// kernel happened to cut the stream. Converting the whole buffer instead means the
/// only partial character that can be replaced is one at the very end, and the loop
/// only ends on a marker — which is ASCII, and therefore never mid-character.
fn read_until(
    rx: &std::sync::mpsc::Receiver<Vec<u8>>,
    acc: &mut Vec<u8>,
    marker: &str,
    deadline: Instant,
    count: usize,
) -> Result<String, CompletionError> {
    loop {
        let text = String::from_utf8_lossy(acc).into_owned();
        if decode(&text).matches(marker).count() >= count {
            acc.clear();
            return Ok(text);
        }
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return Err(CompletionError::TimedOut);
        }
        match rx.recv_timeout(left) {
            Ok(chunk) => acc.extend_from_slice(&chunk),
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                return Err(CompletionError::TimedOut)
            }
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
                return Err(CompletionError::TimedOut)
            }
        }
    }
}

/// Drain the pty on its own thread.
///
/// `Read` on a pty blocks with no way to bound it, so a deadline checked between
/// reads is not a deadline at all: with nothing arriving, the call never returns
/// and the caller hangs. This runs while someone is typing, so that is the one
/// failure this must not have — and it had it.
fn spawn_reader(mut reader: Box<dyn Read + Send>) -> std::sync::mpsc::Receiver<Vec<u8>> {
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let mut buf = [0u8; 4096];
        while let Ok(n) = reader.read(&mut buf) {
            if n == 0 || tx.send(buf[..n].to_vec()).is_err() {
                break;
            }
        }
    });
    rx
}

/// Undo the terminal's own rendering: `X \b` pairs first, then escape sequences.
///
/// The order matters. At narrow widths zsh writes a character followed by a space
/// and a backspace, so the text is interleaved with padding before any escape
/// sequence is even considered.
///
/// **Characters, not bytes.** This scanned bytes and rebuilt the text with `byte as
/// char`, which maps `0x00–0xFF` onto `U+0000–U+00FF` and turns every non-ASCII byte
/// into the Latin-1 code point that shares its number. A branch named `feature/café`
/// arrives as the UTF-8 bytes `63 61 66 C3 A9` and came back out as `cafÃ©` — offered
/// in the menu that way, and typed into the pane that way, leaving a command line
/// naming a branch that does not exist. Every rule below is about ASCII punctuation,
/// so nothing is lost by scanning what the text is actually made of.
///
/// The `Vec<char>` is for the two-ahead lookahead the `X \b` rule needs, which no
/// iterator gives. It costs four bytes a character over a listing the pty already
/// bounded — `git ` is the largest measured here at about 8 KB.
pub fn decode(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let chars: Vec<char> = raw.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        // A character, a space, and a backspace: keep the character.
        if i + 2 < chars.len() && chars[i + 1] == ' ' && chars[i + 2] == '\u{8}' {
            out.push(chars[i]);
            i += 3;
            continue;
        }
        if chars[i] == '\u{1b}' {
            i += 1;
            if i >= chars.len() {
                break;
            }
            match chars[i] {
                '[' => {
                    i += 1;
                    // A CSI ends at its final byte, which is always ASCII. A character
                    // outside that range inside one is a sequence that never terminated.
                    while i < chars.len() && !matches!(chars[i], '\u{40}'..='\u{7e}') {
                        i += 1;
                    }
                    i += 1;
                }
                ']' => {
                    i += 1;
                    while i < chars.len() && chars[i] != '\u{7}' {
                        i += 1;
                    }
                    i += 1;
                }
                _ => i += 1,
            }
            continue;
        }
        if chars[i] == '\u{8}' || chars[i] == '\r' {
            i += 1;
            continue;
        }
        out.push(chars[i]);
        i += 1;
    }
    out
}

/// Pull candidates out of a decoded listing.
///
/// The answer is what lies between the two markers the widgets print, and both edges
/// are marked rather than inferred. Everything before [`START`] belongs to the
/// exchange — whatever the setup read left behind, and zsh's echo of the typed line —
/// and everything from [`END`] on is the shell saying it has finished.
///
/// **The left edge used to be found by looking for the typed line in the text, and
/// that is the bug this signature exists because of.** zsh echoes what is typed, but
/// the terminal renders it: past [`COLS`] the echo wraps, and zsh's wrap workaround
/// writes a space and a carriage return, so the rendered echo holds a space the typed
/// line does not — inside a word when the boundary falls inside one. `git commit
/// --message <82 characters> -` is 121 columns with the prompt, no row then contained
/// the typed text, every candidate row was skipped as part of the exchange, and 46
/// flags came back as an empty answer that said `Supported`. A parse failure presented
/// as an observation is the substitution [`ShellCompletions::support`] exists to
/// prevent, so a stream with no left edge in it is now an error and not an answer.
///
/// Two more things in the stream are not candidates. The input line zsh redraws *over*
/// the listing when the widget returns is cut off by [`before_redraw`]; the `MARKER`
/// check below is the second line of defence for the case where zsh reprints the
/// prompt rather than stepping over it.
fn parse_listing(raw: &str, line: &str) -> Result<Vec<ShellCompletion>, CompletionError> {
    let decoded = decode(before_redraw(raw));
    // Behind an env var because the next person to work on this will need it: the
    // failures here are silent and look identical to "this shell has no
    // completions", so seeing the actual bytes is the difference between an hour
    // and a day.
    if std::env::var_os("TERVIN_COMP_DEBUG").is_some() {
        eprintln!("--- RAW ---\n{raw:?}\n--- DECODED ---\n{decoded}\n--- END ---");
    }

    let Some((_exchange, answer)) = decoded.split_once(START) else {
        return Err(CompletionError::Unreadable {
            reason: format!(
                "zsh answered, and the marker its completion widget prints before it \
                 completes was not in the reply, so there is no way to tell the answer \
                 from the echo of the line. Nothing was read from it, and this is not a \
                 statement that your shell had nothing to offer. Set \
                 TERVIN_COMP_DEBUG=1 to see the {} bytes that came back. Path and \
                 command history still complete.",
                raw.len()
            ),
        });
    };
    // Split on the end marker, not on the ready marker: the ready marker is also
    // the prompt, so it occurs again on every redraw and cannot delimit anything.
    let body = answer.split(END).next().unwrap_or(answer);

    let typed = line.trim();
    let mut out = Vec::new();
    let mut seen: Vec<String> = Vec::new();

    // The listing starts on a row of its own. What is on the marker's row is what zsh added to the
    // line, the letters every candidate shares: `k` for `git chec`, which completes nothing.
    for raw_line in body.lines().skip(1) {
        // Cut the redrawn prompt off the row it landed on. Nothing after a prompt
        // on the same line is a candidate.
        let text = match raw_line.find(MARKER) {
            Some(at) => &raw_line[..at],
            None => raw_line,
        };
        for (value, description) in split_row(text) {
            // The whole line is not a completion of itself, and a redraw that reached
            // this far would otherwise arrive as one. Kept now that the echo is cut by
            // a marker, because the redraw is the case `before_redraw` can still miss.
            if value == typed || seen.contains(&value) {
                continue;
            }
            seen.push(value.clone());
            out.push(ShellCompletion { value, description });
        }
    }
    Ok(out)
}

/// Everything before zsh starts redrawing the input line over the listing.
///
/// This has to happen on the raw bytes, because the boundary *is* an escape
/// sequence: when the widget returns, zsh moves the cursor back up over the whole
/// listing — `ESC[141A` after 141 rows — and reprints the line from there. It does
/// not reprint the prompt, it steps over it with `ESC[16C`, so there is no marker
/// to find afterwards. Strip the CSI without applying it and `git` arrives welded
/// to the last row: `write-tree  -- create tree from the current indexgit`.
fn before_redraw(raw: &str) -> &str {
    let bytes = raw.as_bytes();
    for (at, _) in raw.match_indices("\u{1b}[") {
        let mut j = at + 2;
        while j < bytes.len() && bytes[j].is_ascii_digit() {
            j += 1;
        }
        // `A` is cursor-up, and nothing in a listing moves the cursor up: the
        // candidates are printed downward, one row after another.
        if j < bytes.len() && bytes[j] == b'A' {
            return &raw[..at];
        }
    }
    raw
}

/// Split one row of a listing into its candidates.
///
/// zsh packs a row with as many candidates as the width allows and pads the gaps,
/// so a row is `HEAD    main    release/2.1` or, once a group carries descriptions,
/// `--all   -a   -- stage all modified and deleted paths`. Two spaces is the
/// separator in both cases: a single space inside a value survives, which is what
/// keeps a filename with a space in it in one piece. A value containing *two*
/// consecutive spaces would still be split, and there is no way to tell that from a
/// column gap without a screen grid to measure against.
fn split_row(row: &str) -> Vec<(String, Option<String>)> {
    // `  -- ` is compsys's own separator between the values of a group and the one
    // description they share. Found rather than split on, so a candidate that is
    // literally `--` keeps its place.
    let (values, description) = match row.find("  -- ") {
        Some(at) => (&row[..at], Some(row[at + 5..].trim().to_string())),
        None => (row, None),
    };
    let description = description.filter(|d| !d.is_empty());

    values
        .split("  ")
        .map(str::trim)
        // A control character here is zsh's bell on an ambiguous completion, not
        // part of anything the user could type.
        .map(|v| v.trim_matches(|c: char| c.is_control()))
        .filter(|v| !v.is_empty())
        .map(|v| (v.to_string(), description.clone()))
        .collect()
}

// ==================================================== fish

/// Printed last by the helpers that are ordinary subprocesses.
///
/// Not synchronisation — stdout ends when the process does — but proof the script
/// reached its end. Without it, a fish that died on startup and a fish that found no
/// candidates are the same empty stdout, and the first would be reported as the
/// second: a confident "nothing completes that" from a shell that never answered.
const HELPER_DONE: &str = "@@TERVIN-DONE@@";

/// Ask fish what completes `line`.
///
/// One subprocess, no pty, no marker protocol and nothing to decode, because nothing
/// is rendered: `complete --do-complete=<line>` runs the completion fish itself would
/// run for that line and writes the result to stdout, one candidate per line, value
/// and description separated by a tab.
///
/// `--do-complete=` rather than `-C `: `-C`'s argument is optional, so `complete -C
/// --` takes the `--` as its value, and a line beginning with a dash is then read as
/// fish's own option — `fish: -x : unknown option`, and no answer. The line is passed
/// as `$argv[1]` rather than pasted into the script, so nothing the user typed is
/// ever parsed as fish source: `echo hi; touch /tmp/x` completes and does not run,
/// which was checked rather than assumed.
///
/// **What `--no-config` costs, observed on fish 4.8.1.** It is `zsh -f` in intent —
/// the user's startup code must not run to service a keystroke — but not in effect.
/// Under it `$fish_complete_path` is *empty*, so `~/.config/fish/completions` and
/// every vendor directory are skipped and only the completions compiled into the
/// fish binary answer. Those cover git, and they are why this returns branches at
/// all; a completion the user installed themselves is not consulted, and this driver
/// cannot tell that apart from a command with nothing to complete. Written down here
/// rather than left to be found: it is the one thing fish users would notice.
pub fn fish_completions(
    line: &str,
    cwd: &Path,
    search_path: &str,
    confined: bool,
    timeout: Duration,
) -> Result<ShellCompletions, CompletionError> {
    let fish = fish_program(search_path).ok_or_else(|| {
        CompletionError::unsupported(
            "no fish was found on the search path or in $SHELL. Path and command \
             history still complete.",
        )
    })?;

    let mut argv = launch(&fish, confined)?.into_iter();
    let mut cmd = Command::new(argv.next().unwrap_or_default());
    cmd.args(argv);
    cmd.arg("--no-config")
        .arg("-c")
        .arg(format!(
            "complete --do-complete=$argv[1]\necho {HELPER_DONE}"
        ))
        // `--` before the line, or fish reads a line that starts with a dash as one
        // of its own options and exits before the script runs.
        .arg("--")
        .arg(line);
    cmd.current_dir(cwd);
    // The directory and the search path decide the answer here exactly as they do
    // for zsh: `git checkout ` outside a repository offers nothing, and which
    // binaries a completion shells out to follows from the path.
    cmd.env("PATH", search_path);
    for key in ["CLAUDECODE", "CLAUDE_CODE_CHILD_SESSION"] {
        cmd.env_remove(key);
    }

    let out = run_bounded(cmd, timeout)?;
    let Some((body, _)) = out.split_once(HELPER_DONE) else {
        return Err(CompletionError::Io(
            "fish exited before it answered".to_string(),
        ));
    };
    Ok(ShellCompletions::observed(
        body.lines().filter_map(fish_candidate).collect(),
    ))
}

/// One line of fish's answer: value, tab, description.
///
/// The description is padded out to the column fish would have drawn it in, so it is
/// trimmed on the right. The value is left exactly as fish wrote it, because it is
/// meant to be inserted verbatim.
fn fish_candidate(row: &str) -> Option<ShellCompletion> {
    let (value, description) = match row.split_once('\t') {
        Some((value, description)) => (value, Some(description.trim_end().to_string())),
        None => (row, None),
    };
    (!value.is_empty()).then(|| ShellCompletion {
        value: value.to_string(),
        description: description.filter(|d| !d.is_empty()),
    })
}

// ==================================================== bash

/// Printed by the helper when `complete -p` had a spec for the command.
const BASH_SPEC: &str = "@@TERVIN-SPEC@@";

/// ...and when it had none, which on stock macOS is every command there is.
///
/// Distinguished because the two mean opposite things to a user: candidates that are
/// empty because nothing matches what they typed, against a bash with nothing
/// registered at all. Only the second is worth saying anything about.
const BASH_NO_SPEC: &str = "@@TERVIN-NO-SPEC@@";

/// What bash is asked to do, which is what bash does for itself on Tab.
///
/// `$1` is the line as typed and `$2` is the bash-completion entry point to load, or
/// empty. Neither is interpolated into the script — they arrive as arguments, so
/// nothing the user typed is ever parsed as bash source.
///
/// The protocol is bash's own: set `COMP_WORDS`, `COMP_CWORD`, `COMP_LINE` and
/// `COMP_POINT`, find the registered function with `complete -p`, call it with the
/// command, the current word and the previous one, and read `COMPREPLY` back. Four
/// details are worth the ink:
///
/// - **`complete -p` failing is not the end.** bash-completion 2.x registers a
///   default handler with `complete -D` that loads a command's completion on first
///   use and returns 124 to say "ask me again". Without the retry, every command
///   would look unregistered on a machine where completion works perfectly well.
/// - **The function's stdout is discarded.** It communicates through `COMPREPLY`;
///   anything it prints is noise, and printing it would put it in the candidate list.
/// - **`set -f` is confined to a command substitution.** `func_of` splits bash's own
///   output on whitespace, which would also glob it — a spec carrying `-W '*.txt'`
///   would expand against the current directory. It is only ever called as
///   `$(func_of …)`, and a command substitution is a subshell, so the option cannot
///   leak into the completion function, some of which need globbing to work.
/// - **Words are split on whitespace, not the way bash splits them.** Real
///   programmable completion splits on `COMP_WORDBREAKS` and honours quoting, so
///   `git commit -m "two words"` is one word to bash and two here, which moves
///   `COMP_CWORD`. It costs nothing in the case this exists for — completing a
///   subcommand, a flag or a branch — and re-implementing bash's tokeniser in bash
///   would cost more than it buys.
const BASH_SCRIPT: &str = r#"
line=$1
entry=$2
if [ -n "$entry" ] && [ -r "$entry" ]; then . "$entry" >/dev/null 2>&1; fi
IFS=$' \t\n' read -ra COMP_WORDS <<< "$line"
case "$line" in *' '|'') COMP_WORDS+=("") ;; esac
COMP_LINE=$line
COMP_POINT=${#COMP_LINE}
COMP_CWORD=$(( ${#COMP_WORDS[@]} - 1 ))
COMP_TYPE=9
COMP_KEY=9
cmd=${COMP_WORDS[0]}
cur=${COMP_WORDS[$COMP_CWORD]}
prev=
if [ "$COMP_CWORD" -gt 0 ]; then prev=${COMP_WORDS[$COMP_CWORD-1]}; fi
spec_of() { complete -p "$1" 2>/dev/null; }
func_of() { set -f; set -- $1; while [ $# -gt 0 ]; do if [ "$1" = "-F" ]; then printf '%s' "$2"; return; fi; shift; done; }
spec=$(spec_of "$cmd")
if [ -z "$spec" ]; then
  loader=$(func_of "$(spec_of -D)")
  if [ -n "$loader" ]; then
    "$loader" "$cmd" "$cur" "$prev" >/dev/null 2>&1
    spec=$(spec_of "$cmd")
  fi
fi
if [ -z "$spec" ]; then printf '%s\n' '@@TERVIN-NO-SPEC@@'; exit 0; fi
printf '%s\n' '@@TERVIN-SPEC@@'
func=$(func_of "$spec")
if [ -n "$func" ]; then
  COMPREPLY=()
  "$func" "$cmd" "$cur" "$prev" >/dev/null 2>&1
  printf '%s\n' "${COMPREPLY[@]}"
else
  opts=${spec#complete }
  opts=${opts% $cmd}
  eval "compgen $opts -- \"\$cur\"" 2>/dev/null
fi
exit 0
"#;

/// Ask bash what completes `line`, and say plainly when it had nothing.
///
/// bash is the shell where "driven" and "has an answer" come apart, so this returns
/// [`ShellCompletions`] rather than a list. `/bin/bash` on macOS is 3.2 with no
/// bash-completion installed: the driver works against it and finds nothing
/// registered for any command, which is a fact about the machine and not a failure
/// of the driver. Reporting that as an empty candidate list would say "nothing
/// completes `git checkout`", which is false; it comes back as `Partial` carrying
/// what is missing.
///
/// Nothing is upgraded on the strength of configuration. Finding a bash-completion
/// install does not make this `Supported` — a completion has to have run.
pub fn bash_completions(
    line: &str,
    cwd: &Path,
    search_path: &str,
    confined: bool,
    timeout: Duration,
) -> Result<ShellCompletions, CompletionError> {
    let bash = bash_program(search_path).ok_or_else(|| {
        CompletionError::unsupported(
            "no bash was found on the search path or in $SHELL. Path and command \
             history still complete.",
        )
    })?;

    // bash registers completions against a command name, so there is nothing to look
    // up before the line has one. Said rather than answered with an empty list, which
    // would read as "there is nothing to complete here".
    let Some(command) = line.split_whitespace().next() else {
        return Ok(ShellCompletions::partial(
            "bash registers completions against a command name, and this line has \
             none yet.",
        ));
    };

    let entry = bash_completion_entry_point(search_path);
    let mut argv = launch(&bash, confined)?.into_iter();
    let mut cmd = Command::new(argv.next().unwrap_or_default());
    cmd.args(argv);
    cmd.arg("--norc")
        .arg("--noprofile")
        .arg("-c")
        .arg(BASH_SCRIPT)
        // `$0` for the helper. It appears in any error bash prints about the script,
        // so it says where the script came from.
        .arg("tervin-completion")
        .arg(line)
        .arg(entry.clone().unwrap_or_default());
    cmd.current_dir(cwd);
    cmd.env("PATH", search_path);
    // `--norc --noprofile` does not cover `BASH_ENV`: a non-interactive bash sources
    // whatever that names, which would put the caller's startup code straight back
    // into a shell started to answer a keystroke.
    for key in ["BASH_ENV", "ENV", "CLAUDECODE", "CLAUDE_CODE_CHILD_SESSION"] {
        cmd.env_remove(key);
    }

    let out = run_bounded(cmd, timeout)?;
    let mut answer = out
        .lines()
        .skip_while(|row| *row != BASH_SPEC && *row != BASH_NO_SPEC);
    match answer.next() {
        None => Err(CompletionError::Io(
            "bash exited before it answered".to_string(),
        )),
        Some(marker) if marker == BASH_NO_SPEC => Ok(ShellCompletions::partial(match &entry {
            // Both notes are observations: the shell ran, and this is what it had.
            // Neither says the command has no completions in the world, because that
            // is not what was observed.
            None => format!(
                "bash has nothing registered for '{command}', and no bash-completion \
                 install was found beside any directory on PATH. Without one, bash \
                 completes filenames and nothing else."
            ),
            Some(entry) => format!(
                "bash has nothing registered for '{command}'. The bash-completion at \
                 {} was loaded and did not supply one.",
                entry.display()
            ),
        })),
        Some(_) => Ok(ShellCompletions::observed(
            answer.filter_map(bash_candidate).collect(),
        )),
    }
}

/// One candidate from `COMPREPLY`.
///
/// The trailing space comes off. git's own completion appends one to a word it
/// considers finished — `COMPREPLY` really does hold `"main "` — and that space is
/// what the line editor would type next, not part of the branch name. bash has no
/// descriptions to give, and inventing one would be worse than the blank the UI will
/// show beside the value.
fn bash_candidate(row: &str) -> Option<ShellCompletion> {
    let value = row.trim_end();
    (!value.is_empty()).then(|| ShellCompletion {
        value: value.to_string(),
        description: None,
    })
}

/// The bash-completion install this search path leads to, if there is one.
///
/// Public because a bash with nothing registered owes the user a reason, and a test
/// asserting which of the two answers this machine gives has to be able to see what
/// the driver saw.
///
/// Derived from `PATH` rather than from a hardcoded list, because the prefix is
/// exactly what varies: Homebrew is `/opt/homebrew` on Apple silicon and
/// `/usr/local` on Intel, MacPorts is `/opt/local`, a distribution is `/usr`. Every
/// directory on the path is the `bin` of some prefix, and the package puts its entry
/// point at a fixed place in the same prefix — so the path that finds the binaries
/// finds their completions too, in the same order of preference.
pub fn bash_completion_entry_point(search_path: &str) -> Option<PathBuf> {
    search_path
        .split(':')
        .filter(|dir| !dir.is_empty())
        .filter_map(|dir| Path::new(dir).parent())
        .find_map(|prefix| {
            [
                // First, because it is what a login shell sources: it checks the bash
                // version and sets the compat directory before sourcing the script
                // below, which the script itself does not do.
                "etc/profile.d/bash_completion.sh",
                "share/bash-completion/bash_completion",
                "etc/bash_completion",
            ]
            .iter()
            .map(|rel| prefix.join(rel))
            .find(|entry| entry.is_file())
        })
}

// ==================================================== running a helper

/// Run a completion helper and read what it wrote, or give up on it.
///
/// Neither helper is interactive, so there is no marker to synchronise on and no pty
/// to open: the output ends when the process does. What there still has to be is a
/// deadline. A completion is arbitrary code from the user's own machine — bash's
/// `_git` shells out to git, and git on a network mount can block for a long time —
/// and the caller is a keystroke handler. `wait` cannot be bounded, so stdout is
/// drained on its own thread and the child is killed when the clock runs out.
fn run_bounded(mut cmd: Command, timeout: Duration) -> Result<String, CompletionError> {
    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        // Discarded rather than captured: fish writes commentary here for a line that
        // is not yet a valid command — `fish: -x : unknown option` — which is the
        // normal state of a line someone is still typing. A pipe nobody drains would
        // fill and stop the child instead.
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| CompletionError::Io(e.to_string()))?;

    let Some(mut stdout) = child.stdout.take() else {
        let _ = child.kill();
        let _ = child.wait();
        return Err(CompletionError::Io(
            "the completion helper was started without a pipe to read".to_string(),
        ));
    };
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = stdout.read_to_end(&mut buf);
        let _ = tx.send(buf);
    });

    match rx.recv_timeout(timeout) {
        Ok(bytes) => {
            // stdout is at end of file, so the child has finished or is about to;
            // reaping it here keeps a zombie out of the process table.
            let _ = child.wait();
            // Lossy rather than refused: a completion can offer a filename in any
            // encoding the filesystem accepts, and dropping the whole answer because
            // one candidate is not UTF-8 would be the wrong trade.
            Ok(String::from_utf8_lossy(&bytes).into_owned())
        }
        Err(_) => {
            let _ = child.kill();
            let _ = child.wait();
            Err(CompletionError::TimedOut)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_bash_helper_and_the_reader_agree_on_the_markers() {
        // The script carries the markers as literals — it has to, since it is a raw
        // string that cannot interpolate — so nothing but this test stops the two
        // from drifting apart. If they do, every bash answer becomes "bash exited
        // before it answered", which is a lie about a shell that ran fine.
        assert!(
            BASH_SCRIPT.contains(BASH_SPEC),
            "{BASH_SPEC} is not printed"
        );
        assert!(
            BASH_SCRIPT.contains(BASH_NO_SPEC),
            "{BASH_NO_SPEC} is not printed"
        );
    }

    #[test]
    fn a_shell_with_no_driver_is_refused_with_a_reason() {
        // The whole point of the verdict carrying a reason: this is what a PowerShell
        // user is told instead of an empty menu.
        let refused = completion_shell_named("/usr/local/bin/pwsh", "/usr/bin:/bin");
        let Err(undrivable) = refused else {
            panic!("pwsh was accepted as a completion shell: {refused:?}");
        };
        assert_eq!(undrivable.shell, "PowerShell");
        // Never a dead end, and 03.4's exit is both halves of that. What still works
        // has to be in the sentence, and so does what Tervin *does* drive: a user who
        // reads only that this shell is not driven cannot tell whether any shell is,
        // and has no way to find out from here.
        assert!(
            undrivable.reason.contains("Path and command history"),
            "{}",
            undrivable.reason
        );
        for driven in ["zsh", "bash", "fish"] {
            assert!(
                undrivable.reason.contains(driven),
                "the reason does not name {driven}, which Tervin does drive: {}",
                undrivable.reason
            );
        }

        let unset = completion_shell_named("", "/usr/bin:/bin");
        let Err(undrivable) = unset else {
            panic!("an unset $SHELL was accepted: {unset:?}");
        };
        assert!(
            undrivable.reason.contains("$SHELL is not set"),
            "{undrivable:?}"
        );
        // The shell is a column in Settings, so it has to hold something even when
        // there is no shell to name.
        assert!(!undrivable.shell.is_empty());
    }

    #[test]
    fn the_notice_names_the_shell_and_says_what_still_works() {
        // The exact sentence, written out rather than assembled here: a test that
        // builds the string the same way the code does asserts nothing about it.
        //
        // This is the string `AppState::notice` de-duplicates on, so it is also what
        // makes "said once" mean anything: two spellings of the same fact would be two
        // notices. `tervin-app`'s
        // `an_undrivable_shell_is_reported_once_however_often_completion_is_asked`
        // holds the other end.
        let undrivable = completion_shell_named("/usr/local/bin/nu", "/usr/bin:/bin")
            .expect_err("nushell has no driver");
        assert_eq!(
            undrivable.notice(),
            "Completion: nushell. Tervin has no completion driver for this shell: \
             it drives zsh, bash and fish. Path and command history still complete."
        );
    }

    #[test]
    fn an_undrivable_shell_answers_empty_carrying_its_reason() {
        // An error would have to be caught and re-described by every caller, and the
        // one that forgot would report a shell Tervin never learned to drive as a
        // shell that broke. The reason travels in the same field a `Partial` note does,
        // so one code path in the UI draws all three shortfalls.
        //
        // That the shipped call really takes this arm is asserted where a shell can be
        // named without writing `$SHELL` into the process: `tervin-app`'s
        // `an_undrivable_shell_reaches_the_help_fallback_the_user_turned_on` and
        // `an_undrivable_shell_runs_nothing_until_the_user_turns_it_on`, which go
        // through `CompletionCache::complete_as_shell` — the path `shell_complete`
        // takes. Nothing asserts that the degradation is reported *once*, because
        // nothing states it once yet; that is 03.6.
        let undrivable = completion_shell_named("/usr/local/bin/nu", "/usr/bin:/bin")
            .expect_err("nushell has no driver");
        let empty = ShellCompletions::undrivable(&undrivable);
        assert!(empty.candidates.is_empty());
        assert_eq!(empty.support.note(), Some(NO_DRIVER));
        // Not `is_usable`: an unsupported capability is one the UI must not offer as
        // working, and this is the arm that says so.
        assert!(!empty.support.is_usable());
    }

    #[test]
    fn the_shell_that_gets_driven_is_the_one_named_not_whichever_is_installed() {
        // macOS has a zsh whatever the user runs, so "ask a shell" and "ask *their*
        // shell" come apart here and nowhere else: a bash user offered zsh's
        // completions is being answered about a shell they are not typing into.
        let path = std::env::var("PATH").unwrap_or_default();
        for (name, want) in [
            ("/bin/zsh", "zsh"),
            ("/bin/bash", "bash"),
            ("/opt/homebrew/bin/fish", "fish"),
        ] {
            match completion_shell_named(name, &path) {
                Ok(shell) => assert_eq!(
                    shell.program().file_name().and_then(|n| n.to_str()),
                    Some(want),
                    "$SHELL named {name} and {shell:?} would have been driven"
                ),
                // Not installed on this machine. The refusal is the other half of the
                // claim: it must not fall back to a shell that happens to be here.
                Err(undrivable) => assert_eq!(undrivable.shell, want, "{undrivable:?}"),
            }
        }
    }

    #[test]
    fn a_fish_row_splits_into_a_value_and_the_description_fish_padded() {
        let got = fish_candidate("tervin-completion-branch\tLocal Branch        ")
            .expect("a row with a tab is a candidate");
        assert_eq!(got.value, "tervin-completion-branch");
        assert_eq!(got.description.as_deref(), Some("Local Branch"));

        let bare = fish_candidate("HEAD").expect("a row without a tab is still a candidate");
        assert_eq!(bare.value, "HEAD");
        assert_eq!(bare.description, None);
        assert!(fish_candidate("").is_none());
    }

    #[test]
    fn column_padding_is_undone_before_anything_else() {
        // What zsh writes at a narrow width: a character followed by a space and a
        // backspace. Read without undoing this, `--all` is unreadable and every
        // candidate looks like nonsense.
        let raw = "- \u{8}- \u{8}a \u{8}l \u{8}l \u{8}";
        assert_eq!(decode(raw), "--all");
    }

    #[test]
    fn escape_sequences_come_off_too() {
        assert_eq!(decode("\u{1b}[1m--force\u{1b}[0m"), "--force");
        assert_eq!(decode("\u{1b}]0;title\u{7}ok"), "ok");
    }

    #[test]
    fn a_candidate_that_is_not_ascii_survives_being_decoded() {
        // This rebuilt the text one byte at a time as `byte as char`, so every byte
        // above 0x7F became the Latin-1 character with its number: `café` came back as
        // `cafÃ©`. The menu showed that, and accepting it typed that into the pane —
        // a command line naming a branch that does not exist. Accents, CJK and emoji
        // are all one rule, so all three are here.
        assert_eq!(decode("feature/café"), "feature/café");
        assert_eq!(decode("ドキュメント/読む.md"), "ドキュメント/読む.md");
        // The rules still apply around it: padding pairs and escapes come off, and the
        // character between them is not cut in half by either.
        assert_eq!(decode("\u{1b}[1mcafé\u{1b}[0m"), "café");
        assert_eq!(decode("é \u{8}t \u{8}é \u{8}"), "été");
    }

    #[test]
    fn the_echo_of_the_typed_line_is_not_a_candidate() {
        // The mistake the spike made: reading the exchange back as completions. The
        // marker is what keeps it out, so the exchange here carries everything that
        // has ever been mistaken for an answer — a setup line left over from the
        // previous read, and the prompt with the echo behind it.
        let raw = format!(
            "compinit -u -D\n{MARKER}git commit -\n\
             {START}\n--all\n--amend  -- amend the commit\n{END}"
        );
        let got = parse_listing(&raw, "git commit -").expect("a marked listing is readable");
        assert_eq!(got.len(), 2, "{got:?}");
        assert_eq!(got[0].value, "--all");
        assert_eq!(got[1].value, "--amend");
        assert_eq!(got[1].description.as_deref(), Some("amend the commit"));
    }

    #[test]
    fn an_echo_the_terminal_wrapped_still_leaves_the_candidates_readable() {
        // The failure that made the marker necessary, in the shape the pty produces
        // it: at 121 columns zsh's wrap workaround writes a space and a carriage
        // return, so the echo holds a space the typed line does not — here inside
        // `--message`. The old rule looked for the typed line in a row, found it in
        // none, and skipped every candidate as part of the exchange.
        let typed = format!("git commit --message {} -", "a".repeat(82));
        let wrapped = typed.replacen("--message", "--mes sage", 1);
        let raw = format!("{MARKER}{wrapped}\n{START}\n--all\n--amend\n{END}");
        let got = parse_listing(&raw, &typed).expect("a marked listing is readable");
        let values: Vec<&str> = got.iter().map(|c| c.value.as_str()).collect();
        assert_eq!(values, ["--all", "--amend"]);
    }

    #[test]
    fn a_reply_with_no_start_marker_is_a_failure_and_not_an_empty_answer() {
        // The honesty half of the same fix. Without the marker the completion did not
        // happen — `^T` reached the line discipline instead of ZLE, or the shell died
        // between the two keystrokes — and an empty `Vec` here would travel up as
        // `Supported` with no candidates, which is the sentence "your shell offered
        // nothing for this line". That is a claim about the user's completion system
        // that nothing observed. It would also reach `fall_back_to_help` as an empty
        // list and run a program for a line the shell may well have completed.
        let raw = format!("{MARKER}git commit -\n--all\n--amend\n{END}");
        let Err(CompletionError::Unreadable { reason }) = parse_listing(&raw, "git commit -")
        else {
            panic!("a reply with no start marker was read as an answer");
        };
        // Never a dead end, and never a statement about the shell's own answer.
        assert!(reason.contains("Path and command history"), "{reason}");
        assert!(!reason.contains("no completions"), "{reason}");
    }

    #[test]
    fn a_marked_reply_with_nothing_after_it_is_an_empty_answer() {
        // The other side of the line above, and it is an *answer*: `git checkout `
        // outside a repository really does complete to nothing, and reporting that as
        // a failure would be the same substitution in the opposite direction.
        let raw = format!("{MARKER}git checkout \n{START}\n{END}");
        let got = parse_listing(&raw, "git checkout ").expect("a marked listing is readable");
        assert!(got.is_empty(), "{got:?}");
    }

    #[test]
    fn a_packed_row_is_unpacked_into_one_candidate_each() {
        // What a real width costs: `git checkout ` put twelve entries on one row.
        let raw = format!("{MARKER}git checkout \n{START}\nHEAD  main  release/2.1  wip\n{END}");
        let got = parse_listing(&raw, "git checkout ").expect("a marked listing is readable");
        let values: Vec<&str> = got.iter().map(|c| c.value.as_str()).collect();
        assert_eq!(values, ["HEAD", "main", "release/2.1", "wip"]);
    }

    #[test]
    fn aliases_of_one_option_all_carry_its_description() {
        let raw =
            format!("{MARKER}git commit -\n{START}\n--all  -a  -- stage all modified paths\n{END}");
        let got = parse_listing(&raw, "git commit -").expect("a marked listing is readable");
        assert_eq!(got.len(), 2, "{got:?}");
        assert_eq!(got[0].value, "--all");
        assert_eq!(got[1].value, "-a");
        for c in &got {
            assert_eq!(c.description.as_deref(), Some("stage all modified paths"));
        }
    }

    #[test]
    fn the_prompt_redrawn_over_the_listing_is_not_a_candidate() {
        // zsh reprints the prompt and the line by moving the cursor back up over
        // the listing, so with CSI stripped it arrives glued to the last row.
        let raw = format!("{MARKER}git commit -\n{START}\n--all\n--amend{MARKER}git commit -{END}");
        let got = parse_listing(&raw, "git commit -").expect("a marked listing is readable");
        let values: Vec<&str> = got.iter().map(|c| c.value.as_str()).collect();
        assert_eq!(values, ["--all", "--amend"]);
    }

    #[test]
    fn the_widget_prints_the_marker_the_parser_looks_for() {
        // The setup line carries the marker split by an empty quote so its own echo
        // cannot match, which means the two spellings are only held together here.
        // Drift makes every zsh answer unreadable, which is a loud failure rather than
        // a quiet one — but only because of the arm above.
        assert_eq!(START_LITERAL.replace("''", ""), START);
        assert_eq!(END_LITERAL.replace("''", ""), END);
        assert_eq!(MARKER_LITERAL.replace("''", ""), MARKER);
    }
}
