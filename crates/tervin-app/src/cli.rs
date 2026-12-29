//! The `tervin` command line, held in one table.
//!
//! Four things say what words this binary answers, and until spec 30.3 they were four
//! chances to disagree: the parsers (`daemon.rs`, `ctl.rs` and [`run_subcommand`]
//! below), the usage text a refusal prints, the `tervin(1)` manual page, and the
//! completion scripts a shell loads. `SURFACES` in `App.tsx` exists because the palette once
//! built a copy of that list and fell a member behind; this module is the same lesson
//! one layer down. Every word, verb and flag lives in [`SURFACE`], the renderers are
//! functions of it, and the dispatches match against the constants the table is built
//! from — `tests/man_and_completions.rs` holds both directions to it.
//!
//! What stays out of the table on purpose: `--tervin-daemon` and `--tervin-hook`,
//! which are Tervin talking to itself rather than words anyone is meant to type. A
//! manual that listed them would be an invitation to hand-run them.
//!
//! The renderers are pure — the table in, a `String` out — because the Homebrew
//! formula runs them against the freshly built binary, headless, inside its build
//! sandbox. A renderer that read `HOME` or opened anything would make installing the
//! manual a build step with side effects nobody asked for.

// ------------------------------------------------------------------- the vocabulary
//
// Declared as constants and entered into the table below, so the parsers can match on
// the very identifiers the documentation is rendered from. The one channel this cannot
// see is a constant declared here and never entered into the table; they sit directly
// above it so that gap is one screen wide.

/// The word that owns the pseudo-terminal daemon; `daemon.rs` dispatches on it.
pub const WORD_DAEMON: &str = "daemon";
pub const VERB_START: &str = "start";
pub const VERB_STATUS: &str = "status";
pub const VERB_STOP: &str = "stop";

/// The word that shows a kept terminal in this one; `attach.rs` dispatches on it.
pub const WORD_ATTACH: &str = "attach";

/// The option that moves the idle timeout, on `daemon start` and on the daemon itself.
pub const IDLE_TIMEOUT_FLAG: &str = "--idle-timeout";

/// The word that drives a running Tervin from outside; `ctl.rs` dispatches on it.
///
/// Its verbs double as the wire's `verb` field — one spelling for the word a person
/// types and the word the socket reads, so the client cannot ask for a verb this
/// page does not render.
pub const WORD_CTL: &str = "ctl";
pub const VERB_LIST_PANES: &str = "list-panes";
pub const VERB_SEND_TEXT: &str = "send-text";
/// `send-text --submit` and then `wait-block`, sent by the client as those two requests (#913):
/// a word of the command line only, which the socket does not answer.
pub const VERB_RUN_COMMAND: &str = "run-command";
pub const VERB_READ_BLOCK: &str = "read-block";
pub const VERB_OPEN_TAB: &str = "open-tab";
/// A pane beside the caller's own (#924), by the owner's answer of 2026-12-27.
pub const VERB_SPLIT_PANE: &str = "split-pane";

/// The read verbs, which answer and never act.
///
/// Separated from the four above by what they cost rather than by what they return:
/// nothing here reaches a pane, a window or a shell, so none of them is put to Tervin
/// Rules and none of them can be denied. What bounds them instead is
/// `crate::disclosure`, which decides what a reader outside is shown at all —
/// [`VERB_DISCLOSURE`] is that table, answered so a script is told what it is not being
/// shown rather than reading a short answer as a complete one.
pub const VERB_LIST_THREADS: &str = "list-threads";
pub const VERB_READ_THREAD: &str = "read-thread";
pub const VERB_READ_PLAN: &str = "read-plan";
pub const VERB_LIST_RUNS: &str = "list-runs";
pub const VERB_DISCLOSURE: &str = "disclosure";
/// The held permission requests, read like the five above (spec 030).
pub const VERB_LIST_APPROVALS: &str = "list-approvals";
/// Wait for one Block to end and say how, read like `read-block` (#553).
pub const VERB_WAIT_BLOCK: &str = "wait-block";
/// Wait for one Thread to finish its turn, need the person or end, read like `list-threads` (#923).
pub const VERB_WAIT_THREAD: &str = "wait-thread";
/// A pane's newest Blocks, without their output (#554).
pub const VERB_LIST_BLOCKS: &str = "list-blocks";
/// A pane's screen, once each time the person attaches that pane (spec 040 T028).
pub const VERB_READ_SCREEN: &str = "read-screen";
/// Whether a text came on the screen of a pane the person attached, and never the text (#986).
pub const VERB_WAIT_TEXT: &str = "wait-text";
/// What Tervin Rules would answer for a line, with nothing run, held or recorded (#101).
pub const VERB_TRY_COMMAND: &str = "try-command";

/// The one verb that decides a permission, and it can only refuse one (spec 030): a grant
/// over the socket waits on a confirmation an agent cannot give.
pub const VERB_ANSWER: &str = "answer";

/// How a command `send-text --submit` put to the person ended (#555): read, never decided.
pub const VERB_REQUEST_STATUS: &str = "request-status";

/// Named keys sent to a pane, each rated by Tervin Rules from what it does (#556).
pub const VERB_SEND_KEY: &str = "send-key";

/// The pane and tab verbs (#557) and tab group verbs (#572), each put to Tervin Rules as
/// itself. A pane names the tab holding it and its group, so there is no second kind of id.
pub const VERB_FOCUS_PANE: &str = "focus-pane";
pub const VERB_FOCUS_TAB: &str = "focus-tab";
/// The workspace windows (#1020): a pane names the one holding it, as it names its tab.
pub const VERB_LIST_WINDOWS: &str = "list-windows";
pub const VERB_FOCUS_WINDOW: &str = "focus-window";
/// The settings `settings.toml` may hold, read and never written (#1020).
pub const VERB_LIST_SETTINGS: &str = "list-settings";
pub const VERB_GET_SETTING: &str = "get-setting";
pub const VERB_CLOSE_PANE: &str = "close-pane";
pub const VERB_CLOSE_TAB: &str = "close-tab";
pub const VERB_RENAME_PANE: &str = "rename-pane";
pub const VERB_RENAME_TAB: &str = "rename-tab";
pub const VERB_GROUP_TAB: &str = "group-tab";
pub const VERB_COLLAPSE_GROUP: &str = "collapse-group";
pub const VERB_EXPAND_GROUP: &str = "expand-group";
/// A notice on a pane, through the path a program's OSC 777 takes (#558).
pub const VERB_NOTIFY: &str = "notify";
/// A line of status on a pane's header, in the tool's words and under its name (spec 040 T017).
pub const VERB_SET_STATUS: &str = "set-status";
/// Start an agent on a task, only where a rule the person wrote allows it (spec 040 T020).
pub const VERB_LAUNCH_TASK: &str = "launch-task";
/// One act in the preview the person let the asking Thread drive (spec 044 T013).
pub const VERB_BROWSER_ACT: &str = "browser-act";
/// A read of a preview the person attaches, once each (spec 034 US3).
pub const VERB_BROWSER_READ: &str = "browser-read";
/// A message left for the person to send to another agent (#1034).
pub const VERB_MESSAGE_AGENT: &str = "message-agent";
/// What the person's assistant reads and proposes (#1034); no other caller is answered.
pub const VERB_LIST_AGENTS: &str = "list-agents";
pub const VERB_PROPOSE_SPLIT: &str = "propose-split";
pub const VERB_PROPOSE_STOP: &str = "propose-stop";

/// What this surface offers and what is off (#560), and the stream of what happened (#559).
pub const VERB_CAPABILITIES: &str = "capabilities";
pub const VERB_WATCH: &str = "watch";

/// Only a sidecar holding the nonce of its current launch can use these (spec 041).
pub const VERB_CONTRIBUTE: &str = "contribute";
pub const VERB_READ_FORM: &str = "read-form";
/// Tervin's stand-in for `tmux`, which the program of that name in a pane runs (#1027).
pub const VERB_AGENT_TEAM: &str = "agent-team";

/// The `ctl` verbs that only answer: nothing they do reaches a pane, the window or a request.
/// Every other verb in [`CTL`] acts, and `disclosure` names those (spec 040 FR-009), so a verb
/// added to the table reads as acting until it is named here.
pub const CTL_READING: &[&str] = &[
    VERB_LIST_PANES,
    VERB_READ_BLOCK,
    VERB_WAIT_BLOCK,
    VERB_LIST_BLOCKS,
    VERB_READ_SCREEN,
    VERB_WAIT_TEXT,
    VERB_TRY_COMMAND,
    VERB_LIST_THREADS,
    VERB_WAIT_THREAD,
    VERB_READ_THREAD,
    VERB_READ_PLAN,
    VERB_LIST_RUNS,
    VERB_DISCLOSURE,
    VERB_LIST_APPROVALS,
    VERB_REQUEST_STATUS,
    VERB_LIST_AGENTS,
    VERB_CAPABILITIES,
    VERB_WATCH,
    // A sidecar reading the answer to its own form; `contribute` draws in the window, so it acts.
    VERB_READ_FORM,
    VERB_LIST_WINDOWS,
    VERB_LIST_SETTINGS,
    VERB_GET_SETTING,
];

/// The `ctl` verbs that act, in the table's order: [`CTL`] less [`CTL_READING`].
pub fn ctl_acting() -> Vec<&'static str> {
    CTL.verbs
        .iter()
        .map(|verb| verb.verb)
        .filter(|verb| !CTL_READING.contains(verb))
        .collect()
}

/// Whether a `ctl` verb takes [`KEY_FLAG`], read from the table that documents it.
pub fn takes_a_key(verb: &str) -> bool {
    let spec = CTL.verbs.iter().find(|spec| spec.verb == verb);
    spec.is_some_and(|spec| spec.flags.iter().any(|flag| flag.flag == KEY_FLAG))
}

/// The pane `ctl send-text` writes into. Required: text with nowhere to go is a typo.
pub const PANE_FLAG: &str = "--pane";
/// The switch that turns a fill into one command put to Tervin Rules.
pub const SUBMIT_FLAG: &str = "--submit";
/// The document `ctl browser-act`'s click or typing was addressed to, from an earlier answer.
pub const DOCUMENT_FLAG: &str = "--document";
/// Which preview `ctl browser-read` reads, by the number `browser-read list` gives.
pub const PREVIEW_FLAG: &str = "--preview";
/// How long `ctl browser-act wait-for-text` waits, at most thirty seconds.
pub const SECONDS_FLAG: &str = "--seconds";
/// The Thread `ctl list-runs` narrows to. Optional: without it, every actor's runs.
pub const THREAD_FLAG: &str = "--thread";
/// The caller's own name for one acting `ctl` request, so that a repeat does not act again (#925).
pub const KEY_FLAG: &str = "--key";
/// How long `ctl wait-block`, `ctl run-command` and `ctl wait-thread` wait, in seconds.
pub const TIMEOUT_FLAG: &str = "--timeout";

/// The word that prints the manual page, answered by [`run_subcommand`].
pub const WORD_MCP: &str = "mcp";

/// The word that opens a page on this machine in a process of its own; `preview.rs`
/// dispatches on it.
pub const WORD_PREVIEW: &str = "preview";
pub const VERB_PREVIEW_OPEN: &str = "open";
/// The person's internet window (#940). In no usage text, because only the app may run it:
/// anything else that does is refused with that sentence.
pub const VERB_PREVIEW_INTERNET: &str = "internet";
/// One more address the page may reach, for that window only.
pub const ALSO_FLAG: &str = "--also";
/// The descriptor the main app's channel arrives on (spec 044). Not in the usage: only the
/// app passes it, with a socket made for that one child, and a number typed at a prompt
/// names no such socket.
pub const CONTROL_FD_FLAG: &str = "--control-fd";
/// The page is drawn in one of the app's panes and not in a window of its own (#1029). Not in
/// the usage either, and refused without the app's channel.
pub const IN_PANE_FLAG: &str = "--in-pane";

/// The word that says which agent a task would go to, and starts it; `route_cli.rs`
/// dispatches on it (spec 002).
pub const WORD_ROUTE: &str = "route";
pub const VERB_ROUTE_PREVIEW: &str = "preview";
pub const VERB_ROUTE_RUN: &str = "run";
pub const VERB_ROUTE_HISTORY: &str = "history";
pub const VERB_ROUTE_SHOW: &str = "show";
pub const VERB_ROUTE_RATE: &str = "rate";
pub const VERB_ROUTE_DELETE: &str = "delete";
/// `route history --clear`: delete every recorded route, with `--yes`.
pub const CLEAR_FLAG: &str = "--clear";
pub const YES_FLAG: &str = "--yes";
/// A runtime id the person chose over the rules.
pub const AGENT_FLAG: &str = "--agent";
/// A category the rules' `categories` are matched against.
pub const CATEGORY_FLAG: &str = "--category";

/// The word that makes, checks and packs an extension's folder, and checks a catalogue's; `extension_cli.rs` dispatches
/// on it (spec 058).
pub const WORD_EXTENSION: &str = "extension";
pub const VERB_EXTENSION_NEW: &str = "new";
pub const VERB_EXTENSION_CHECK: &str = "check";
pub const VERB_EXTENSION_PACK: &str = "pack";
pub const VERB_EXTENSION_CATALOGUE: &str = "catalogue";
/// The id `extension new` writes into the manifest.
pub const ID_FLAG: &str = "--id";
/// `extension new` with a program in it rather than data.
pub const PROGRAM_FLAG: &str = "--program";
/// `extension catalogue`: write the next list, over one signed with this key.
pub const WRITE_FLAG: &str = "--write";
/// `extension catalogue --write`: an id whose new version does not wait seven days.
pub const AT_ONCE_FLAG: &str = "--at-once";

/// The word that starts, lists and stops an agent with Tervin closed; `agent_cli.rs` dispatches on
/// it (#1034).
pub const WORD_AGENT: &str = "agent";
pub const VERB_AGENT_START: &str = "start";
pub const VERB_AGENT_LIST: &str = "list";
pub const VERB_AGENT_STOP: &str = "stop";
pub const PROFILE_FLAG: &str = "--profile";
/// The folder an agent is to work in.
pub const IN_FLAG: &str = "--in";

pub const WORD_MAN: &str = "man";
/// The word that prints or installs Tervin's terminfo entry, answered by [`run_subcommand`].
pub const WORD_TERMINFO: &str = "terminfo";
pub const VERB_TERMINFO_SHOW: &str = "show";
pub const VERB_TERMINFO_INSTALL: &str = "install";
/// The word that prints a completion script, answered by [`run_subcommand`].
pub const WORD_COMPLETIONS: &str = "completions";
pub const SHELL_ZSH: &str = "zsh";
pub const SHELL_BASH: &str = "bash";
pub const SHELL_FISH: &str = "fish";

// -------------------------------------------------------------------- the exit codes
//
// Shared by both dispatches and rendered into the manual's EXIT STATUS section, so
// the page documents the codes the binary actually returns rather than a description
// of them.

/// Nothing was wrong.
pub const EXIT_OK: i32 = 0;
/// The command could not do what was asked, and said why on stderr.
pub const EXIT_FAILED: i32 = 1;
/// The words were recognised as Tervin's and refused, with usage on stderr.
pub const EXIT_USAGE: i32 = 2;
/// `daemon status` looked, or a `ctl` verb asked, and no running Tervin answered.
///
/// Not a failure — the question was answered — but a separate code so a script can
/// branch on it without parsing English. 3 is what `systemctl status` returns for the
/// same answer, and borrowing a convention costs nothing.
pub const EXIT_NOT_RUNNING: i32 = 3;

/// The codes above with the sentence each earns in `tervin(1)`.
///
/// A second list of four constants, which the manual test tolerates because it is a
/// list *of* them: a code added above without a row here leaves the page silent about
/// a value scripts will meet, and the unit test below counts both sides.
pub const EXITS: &[(i32, &str)] = &[
    (EXIT_OK, "nothing was wrong"),
    (
        EXIT_FAILED,
        "the command could not do what was asked, and said why on stderr",
    ),
    (
        EXIT_USAGE,
        "the words were recognised as Tervin's and refused, with usage on stderr",
    ),
    (
        EXIT_NOT_RUNNING,
        "daemon status looked, or a ctl verb asked, and no running Tervin answered",
    ),
];

// ------------------------------------------------------------------------ the table

/// One flag a verb takes, with the grammar of its value spelled out once.
pub struct FlagSpec {
    pub flag: &'static str,
    /// The placeholder the usage line shows, e.g. `<duration>` — or empty for a flag
    /// that takes no value, which every renderer then writes bare.
    pub value: &'static str,
    /// Rendered without brackets when true: the verb refuses to run without it.
    pub required: bool,
    /// What the flag decides, as the clause after "It says".
    pub sentence: &'static str,
    /// What a well-formed value looks like, as the clause after "A `<value>` is".
    /// Unused — and left empty — when `value` is empty, because a flag with no value
    /// has no grammar to explain.
    pub grammar: &'static str,
}

/// One positional a verb takes after its flags, e.g. `<block-id>`.
///
/// A placeholder and whether the verb runs without it, nothing more: an operand is
/// never more than the object of its verb's own sentence, so its meaning lives there.
pub struct OperandSpec {
    /// The placeholder the usage line shows, e.g. `<text>`.
    pub value: &'static str,
    /// Rendered without brackets when true: the verb refuses to run without it.
    pub required: bool,
}

/// One verb under a word, e.g. `start` under `daemon`.
pub struct VerbSpec {
    pub verb: &'static str,
    pub flags: &'static [FlagSpec],
    pub operands: &'static [OperandSpec],
    pub sentence: &'static str,
}

/// One first word the binary answers instead of opening the workspace.
pub struct WordSpec {
    pub word: &'static str,
    pub verbs: &'static [VerbSpec],
    pub sentence: &'static str,
}

/// `tervin daemon`, whose dispatch lives in `daemon.rs`.
pub static DAEMON: WordSpec = WordSpec {
    word: WORD_DAEMON,
    sentence: "the process that owns the pseudo-terminals, so panes outlive the window",
    verbs: &[
        VerbSpec {
            verb: VERB_START,
            flags: &[FlagSpec {
                flag: IDLE_TIMEOUT_FLAG,
                value: "<duration>",
                required: false,
                sentence: "how long a daemon holding no pane and carrying no client waits \
                           before it exits; one holding a pane is not idle and is not \
                           affected by it",
                grammar: "a whole number of seconds, or a number with a unit: 90s, 10m, 2h",
            }],
            operands: &[],
            sentence: "start a daemon if none is listening, and wait until it answers",
        },
        VerbSpec {
            verb: VERB_STATUS,
            flags: &[],
            operands: &[],
            sentence: "what the running daemon owns, or that nothing is running",
        },
        VerbSpec {
            verb: VERB_STOP,
            flags: &[],
            operands: &[],
            sentence: "stop the running daemon; the panes it owns end with it",
        },
    ],
};

/// `tervin attach`, whose dispatch lives in `attach.rs`.
///
/// No verbs: what follows it is the start of a terminal's id, which no table can list.
pub static ATTACH: WordSpec = WordSpec {
    word: WORD_ATTACH,
    sentence: "show the terminals that keep running in their tabs and splits; --prefix ctrl+a \
               sets the key before each command, and that key and then ? lists them, d leaves. \
               --list names them, and the start of an id shows one alone, which \
               Ctrl-Backslash and then d leaves",
    verbs: &[],
};

/// `--pane <pane-id>`, as the pane and tab verbs take it.
const PANE: FlagSpec = FlagSpec {
    flag: PANE_FLAG,
    value: "<pane-id>",
    required: true,
    sentence: "the pane, or for a tab verb a pane in the tab",
    grammar: "an id exactly as list-panes prints it",
};

/// First in every table row that has it, because it is read only straight after the verb.
const KEY: FlagSpec = FlagSpec {
    flag: KEY_FLAG,
    value: "<key>",
    required: false,
    sentence: "a name of your own for this one request, given straight after the verb; asked \
               again with it, Tervin gives the first answer and does nothing more",
    grammar: "1 to 128 printable ASCII characters, no space; kept for an hour, for this pane, \
              until Tervin restarts or external control goes off",
};
const KEY_AND_PANE: &[FlagSpec] = &[KEY, PANE];

/// `tervin ctl`, whose dispatch lives in `ctl.rs` beside the socket it speaks to.
///
/// The sentences carry the two rules the surface is built on — a fill sends no Return,
/// and a submitted command passes Tervin Rules — because the usage text and the
/// manual are where a script author learns them, not the Settings panel they may
/// never open.
pub static CTL: WordSpec = WordSpec {
    word: WORD_CTL,
    sentence: "drive a running Tervin from outside; off by default, switched on in \
               Settings, and a submitted command passes Tervin Rules",
    verbs: &[
        VerbSpec {
            verb: VERB_LIST_PANES,
            flags: &[],
            operands: &[],
            sentence: "list the open panes as JSON, with id, title, cwd and whether \
                       each is alive",
        },
        VerbSpec {
            verb: VERB_SEND_TEXT,
            flags: &[
                KEY,
                FlagSpec {
                    flag: PANE_FLAG,
                    value: "<pane-id>",
                    required: true,
                    sentence: "which pane the text goes to",
                    grammar: "an id exactly as list-panes prints it",
                },
                FlagSpec {
                    flag: SUBMIT_FLAG,
                    value: "",
                    required: false,
                    sentence: "the text is one command to run, put to Tervin Rules as \
                               an external actor; only an allow reaches the pane, and \
                               it lands on a line cleared first, so what runs is the \
                               command the rules read; refused where a command is \
                               running in the pane or its directory is not known; \
                               the answer names the Block it \
                               started, or says none was seen",
                    grammar: "",
                },
            ],
            operands: &[OperandSpec {
                value: "<text>",
                required: true,
            }],
            sentence: "put text at the prompt of a pane, where it is sent with no \
                       Return; a text carrying a return, or any other control character, \
                       is refused whole",
        },
        VerbSpec {
            verb: VERB_RUN_COMMAND,
            flags: &[
                KEY,
                FlagSpec {
                    flag: PANE_FLAG,
                    value: "<pane-id>",
                    required: true,
                    sentence: "which pane the command runs in",
                    grammar: "an id exactly as list-panes prints it",
                },
                FlagSpec {
                    flag: TIMEOUT_FLAG,
                    value: "<seconds>",
                    required: false,
                    sentence: "how long to wait before answering that it is still running",
                    grammar: "a whole number up to 600; 60 when not given",
                },
            ],
            operands: &[OperandSpec {
                value: "<command>",
                required: true,
            }],
            sentence: "submit one command as send-text --submit does, wait for its Block as \
                       wait-block does, and print, as JSON, its status and exit code, or that it \
                       was still running when the wait ran out; the exit code of the command is \
                       only in that answer, never the exit status of tervin; one that needs an \
                       approval answers with its request id and has not run",
        },
        VerbSpec {
            verb: VERB_READ_BLOCK,
            flags: &[],
            operands: &[OperandSpec {
                value: "<block-id>",
                required: true,
            }],
            sentence: "print one Block as JSON, by its id: the command, where and when it \
                       ran, and how it ended, running or not; never what it printed",
        },
        VerbSpec {
            verb: VERB_WAIT_BLOCK,
            flags: &[FlagSpec {
                flag: TIMEOUT_FLAG,
                value: "<seconds>",
                required: false,
                sentence: "how long to wait before answering that it is still running",
                grammar: "a whole number up to 600; 60 when not given",
            }],
            operands: &[OperandSpec {
                value: "<block-id>",
                required: true,
            }],
            sentence: "wait for one Block to end and print, as JSON, its status and exit \
                       code, or that it was still running when the wait ran out",
        },
        VerbSpec {
            verb: VERB_LIST_BLOCKS,
            flags: &[FlagSpec {
                flag: PANE_FLAG,
                value: "<pane-id>",
                required: true,
                sentence: "whose Blocks to list",
                grammar: "an id exactly as list-panes prints it",
            }],
            operands: &[],
            sentence: "list the newest Blocks of one pane as JSON, newest first: the id, command, \
                       status and exit code of each, and never what it printed",
        },
        VerbSpec {
            verb: VERB_READ_SCREEN,
            flags: &[FlagSpec {
                flag: PANE_FLAG,
                value: "<pane-id>",
                required: true,
                sentence: "whose screen to read",
                grammar: "an id exactly as list-panes prints it",
            }],
            operands: &[],
            sentence: "print, as JSON, the screen of one pane as the person saw it when they \
                       attached it from the menu of that pane; one attach serves one read, within \
                       five minutes, and never the scrollback",
        },
        VerbSpec {
            verb: VERB_WAIT_TEXT,
            flags: &[
                FlagSpec {
                    flag: PANE_FLAG,
                    value: "<pane-id>",
                    required: true,
                    sentence: "whose screen to watch",
                    grammar: "an id exactly as list-panes prints it",
                },
                FlagSpec {
                    flag: TIMEOUT_FLAG,
                    value: "<seconds>",
                    required: false,
                    sentence: "how long to wait before answering that the text did not come",
                    grammar: "a whole number up to 300; 60 when not given",
                },
            ],
            operands: &[OperandSpec {
                value: "<pattern>",
                required: true,
            }],
            sentence: "wait until a regular expression matches a line on the screen of a pane \
                       the person attached as for read-screen, and print, as JSON, only whether \
                       it did, never the text; it spends the attach, and ends if the person \
                       takes the screen back",
        },
        VerbSpec {
            verb: VERB_TRY_COMMAND,
            flags: &[FlagSpec {
                flag: PANE_FLAG,
                value: "<pane-id>",
                required: false,
                sentence: "the pane whose directory the line would run in; the open project \
                           when not given",
                grammar: "an id exactly as list-panes prints it",
            }],
            operands: &[OperandSpec {
                value: "<command>",
                required: true,
            }],
            sentence: "print, as JSON, what Tervin Rules would answer if this command were \
                       submitted: allow, ask or deny, the reason and the rule that decided; \
                       nothing is run, held or recorded",
        },
        VerbSpec {
            verb: VERB_OPEN_TAB,
            flags: &[KEY],
            operands: &[OperandSpec {
                value: "<directory>",
                required: false,
            }],
            sentence: "ask the open window for a new tab; the directory must be inside \
                       the project or your home, and without one the window chooses",
        },
        VerbSpec {
            verb: VERB_SPLIT_PANE,
            flags: &[KEY],
            operands: &[
                OperandSpec {
                    value: "<right|down>",
                    required: true,
                },
                OperandSpec {
                    value: "<directory>",
                    required: false,
                },
            ],
            sentence: "ask the open window for a pane beside the one this runs in, never another; \
                       the directory must be inside the project or your home, and is the current \
                       one when not given; nothing is typed, the keyboard stays where it was, \
                       and one caller may have four such panes open",
        },
        VerbSpec {
            verb: VERB_LIST_THREADS,
            flags: &[],
            operands: &[],
            sentence: "list the agent Threads this workspace knows as JSON, newest \
                       first: which runtime, what state each reached, where it is \
                       working, and whether it proposed a plan",
        },
        VerbSpec {
            verb: VERB_WAIT_THREAD,
            flags: &[FlagSpec {
                flag: TIMEOUT_FLAG,
                value: "<seconds>",
                required: false,
                sentence: "how long to wait before answering that nothing had changed",
                grammar: "a whole number up to 600; 60 when not given",
            }],
            operands: &[OperandSpec {
                value: "<thread-id>",
                required: true,
            }],
            sentence: "wait for one Thread to finish its turn, need the person or end, and \
                       print, as JSON, which it was, or that the wait ran out first; also which \
                       of these its agent does not ordinarily report to Tervin",
        },
        VerbSpec {
            verb: VERB_READ_THREAD,
            flags: &[],
            operands: &[OperandSpec {
                value: "<thread-id>",
                required: true,
            }],
            sentence: "print one Thread and its timeline as JSON: what it did, what it \
                       reached, and what was refused; prompts and agent replies are \
                       reported as withheld unless the disclosure settings say otherwise",
        },
        VerbSpec {
            verb: VERB_READ_PLAN,
            flags: &[],
            operands: &[OperandSpec {
                value: "<thread-id>",
                required: true,
            }],
            sentence: "print the newest plan one Thread proposed, as JSON: its steps, \
                       the files each expects to touch, and whether it was approved",
        },
        VerbSpec {
            verb: VERB_LIST_RUNS,
            flags: &[FlagSpec {
                flag: THREAD_FLAG,
                value: "<thread-id>",
                required: false,
                sentence: "only the runs one Thread produced",
                grammar: "an id exactly as list-threads prints one",
            }],
            operands: &[],
            sentence: "print the ledger as JSON, newest first: what ran, who asked, how \
                       it ended, and whether anything was really stopping it",
        },
        VerbSpec {
            verb: VERB_DISCLOSURE,
            flags: &[],
            operands: &[],
            sentence: "print what this surface serves and what it withholds, so a script \
                       can tell an absent answer from an answer it is not shown",
        },
        VerbSpec {
            verb: VERB_LIST_APPROVALS,
            flags: &[],
            operands: &[],
            sentence: "list the permission requests Tervin is holding, as JSON: the action \
                       as the approval sheet shows it, its risk and deadline, and the \
                       Thread holding it",
        },
        VerbSpec {
            verb: VERB_ANSWER,
            flags: &[KEY],
            operands: &[
                OperandSpec {
                    value: "<request-id>",
                    required: true,
                },
                OperandSpec {
                    value: "<outcome>",
                    required: true,
                },
            ],
            sentence: "refuse one held request, by its id from list-approvals; deny is the \
                       only outcome taken here, and the audit row names tervin ctl as the \
                       tool that refused",
        },
        VerbSpec {
            verb: VERB_REQUEST_STATUS,
            flags: &[],
            operands: &[OperandSpec {
                value: "<request-id>",
                required: true,
            }],
            sentence: "say how a submitted command Tervin put to you ended: waiting, \
                       allowed and whether it was sent, denied, expired after ten minutes, \
                       or withdrawn when external control went off; only the window grants",
        },
        VerbSpec {
            verb: VERB_SEND_KEY,
            flags: &[KEY, FlagSpec {
                flag: PANE_FLAG,
                value: "<pane-id>",
                required: true,
                sentence: "which pane the keys go to",
                grammar: "an id exactly as list-panes prints it",
            }],
            operands: &[OperandSpec {
                value: "<key>...",
                required: true,
            }],
            sentence: "send named keys to a pane, rated by Tervin Rules from what they do: \
                       ctrl-c and ctrl-z stop and are let through, enter runs a line Tervin \
                       cannot read and ctrl-d ends input, so those two are put to you; \
                       the keys are enter, tab, escape, backspace, delete, up, down, left, \
                       right, home, end, page-up, page-down, ctrl-c, ctrl-d, ctrl-l, \
                       ctrl-u and ctrl-z",
        },
        VerbSpec {
            verb: VERB_FOCUS_PANE,
            flags: KEY_AND_PANE,
            operands: &[],
            sentence: "bring the tab holding a pane forward and put the keyboard in that pane",
        },
        VerbSpec {
            verb: VERB_FOCUS_TAB,
            flags: KEY_AND_PANE,
            operands: &[],
            sentence: "bring forward the tab holding a pane, leaving its keyboard where it was",
        },
        VerbSpec {
            verb: VERB_LIST_WINDOWS,
            flags: &[],
            operands: &[],
            sentence: "list, as JSON, each window that holds a pane and the ids of the panes in it",
        },
        VerbSpec {
            verb: VERB_FOCUS_WINDOW,
            flags: KEY_AND_PANE,
            operands: &[],
            sentence: "bring forward the window holding a pane, among the windows of Tervin and \
                       never in front of another application; waits four seconds for a person who \
                       is typing to stop, and is refused if they do not",
        },
        VerbSpec {
            verb: VERB_LIST_SETTINGS,
            flags: &[],
            operands: &[],
            sentence: "list, as JSON, every setting settings.toml may hold, by its name there, \
                       with the value stored, or that none is; no verb changes one",
        },
        VerbSpec {
            verb: VERB_GET_SETTING,
            flags: &[],
            operands: &[OperandSpec {
                value: "<name>",
                required: true,
            }],
            sentence: "print one of those settings, as JSON; one that settings.toml does not take \
                       is refused with the reason",
        },
        VerbSpec {
            verb: VERB_CLOSE_PANE,
            flags: KEY_AND_PANE,
            operands: &[],
            sentence: "close a pane, without asking, when Tervin saw nothing running in it; \
                       with a command or an agent running, or no shell integration to tell, \
                       it is refused unless a rule you wrote allows it",
        },
        VerbSpec {
            verb: VERB_CLOSE_TAB,
            flags: KEY_AND_PANE,
            operands: &[],
            sentence: "close the tab holding a pane, and every pane in it, held to the same \
                       rule as close-pane for each of them",
        },
        VerbSpec {
            verb: VERB_RENAME_PANE,
            flags: KEY_AND_PANE,
            operands: &[OperandSpec {
                value: "<name>",
                required: true,
            }],
            sentence: "name a pane; an empty name gives it back its number",
        },
        VerbSpec {
            verb: VERB_RENAME_TAB,
            flags: KEY_AND_PANE,
            operands: &[OperandSpec {
                value: "<name>",
                required: true,
            }],
            sentence: "name the tab holding a pane and pin the name; an empty name unpins it",
        },
        VerbSpec {
            verb: VERB_GROUP_TAB,
            flags: KEY_AND_PANE,
            operands: &[OperandSpec {
                value: "<name>",
                required: true,
            }],
            sentence: "put the tab holding a pane in a named group, beside the other tabs of the \
                       group; an empty name takes it out",
        },
        VerbSpec {
            verb: VERB_COLLAPSE_GROUP,
            flags: KEY_AND_PANE,
            operands: &[],
            sentence: "collapse the group of the tab holding a pane, so the strip shows its \
                       name in place of its tabs",
        },
        VerbSpec {
            verb: VERB_EXPAND_GROUP,
            flags: KEY_AND_PANE,
            operands: &[],
            sentence: "expand the group of the tab holding a pane again",
        },
        VerbSpec {
            verb: VERB_NOTIFY,
            flags: &[KEY, FlagSpec {
                flag: PANE_FLAG,
                value: "<pane-id>",
                required: false,
                sentence: "the pane the notice is about",
                grammar: "an id exactly as list-panes prints it; TERVIN_PANE when not given",
            }],
            operands: &[OperandSpec {
                value: "<text>",
                required: true,
            }],
            sentence:
                "raise a notice on a pane, titled with the name of the external tool, on the \
                       notice rail and as a banner only if your switch for program \
                       notifications is on, exactly as OSC 777 from a program is",
        },
        VerbSpec {
            verb: VERB_SET_STATUS,
            flags: &[KEY, FlagSpec {
                flag: PANE_FLAG,
                value: "<pane-id>",
                required: false,
                sentence: "the pane whose header shows it",
                grammar: "an id exactly as list-panes prints it; TERVIN_PANE when not given",
            }],
            operands: &[OperandSpec {
                value: "<text>",
                required: true,
            }],
            sentence:
                "show one line of status on the header of a pane, as reported by the external \
                       tool, cleaned of control and bidi characters and cut at 80 characters; \
                       an empty text takes it away; it changes no Thread",
        },
        VerbSpec {
            verb: VERB_LAUNCH_TASK,
            flags: &[KEY],
            operands: &[OperandSpec {
                value: "<task>",
                required: true,
            }],
            sentence: "start an agent on a task of the open project, the launch the Launch \
                       dialog composes with every field at its default, only where a rule the \
                       person wrote with match: control allows launch-task <task>; it is \
                       never put to the person, and the Run names the external tool",
        },
        VerbSpec {
            verb: VERB_BROWSER_ACT,
            flags: &[
                FlagSpec {
                    flag: DOCUMENT_FLAG,
                    value: "<n>",
                    required: false,
                    sentence: "which document a click or typing was aimed at; one that has changed since is refused as stale",
                    grammar: "the document number the last browser-act answered with",
                },
                FlagSpec {
                    flag: SECONDS_FLAG,
                    value: "<n>",
                    required: false,
                    sentence: "how long wait-for-text waits",
                    grammar: "a whole number of seconds, at most 30",
                },
            ],
            operands: &[
                OperandSpec {
                    value: "<act>",
                    required: true,
                },
                OperandSpec {
                    value: "<operand>...",
                    required: false,
                },
            ],
            sentence: "act in the one preview the person let this Thread use, as Tervin Rules decide: navigate <address>, click <selector>, type <selector> <text>, wait-for-text <text>, console, network or capture; only a Thread Tervin launched can, by the token in TERVIN_DRIVE_TOKEN; typing and an address you give are always put to the person, and what comes back is labelled as written by the page",
        },
        VerbSpec {
            verb: VERB_BROWSER_READ,
            flags: &[FlagSpec {
                flag: PREVIEW_FLAG,
                value: "<n>",
                required: false,
                sentence: "which preview to read; needed when more than one is open",
                grammar: "the number browser-read list gives a preview",
            }],
            operands: &[OperandSpec {
                value: "<read>",
                required: true,
            }],
            sentence: "list the previews open, by number and the site Tervin opened each on, or ask the person to attach one read of one: screenshot, snapshot or console; it is taken when asked, waits until the person answers in Tervin, and is handed over once, only if they attach it and the page still shows the same document; only a Thread Tervin launched can, by the token in TERVIN_DRIVE_TOKEN, and what comes back is labelled as written by the page",
        },
        VerbSpec {
            verb: VERB_MESSAGE_AGENT,
            flags: &[],
            operands: &[
                OperandSpec {
                    value: "<thread-id>",
                    required: true,
                },
                OperandSpec {
                    value: "<text>",
                    required: true,
                },
            ],
            sentence: "leave a message for another agent, above the message box of its Thread, \
                       with the pane or the Thread that wrote it; the person sends it or \
                       discards it, and nothing else does; at most 4,000 characters, and four \
                       of yours may wait at once",
        },
        VerbSpec {
            verb: VERB_LIST_AGENTS,
            flags: &[],
            operands: &[],
            sentence: "list, as JSON, the agents running, what each is doing and the requests and \
                       question it waits on, and the panes that are open; only for the Thread \
                       the person made the assistant, by the token in TERVIN_DRIVE_TOKEN",
        },
        VerbSpec {
            verb: VERB_PROPOSE_SPLIT,
            flags: &[FlagSpec {
                flag: PANE_FLAG,
                value: "<pane-id>",
                required: true,
                sentence: "the pane the new one would stand beside",
                grammar: "an id exactly as list-agents prints it",
            }],
            operands: &[
                OperandSpec {
                    value: "<right|down>",
                    required: true,
                },
                OperandSpec {
                    value: "<directory>",
                    required: false,
                },
            ],
            sentence: "propose a shell beside a pane, in the directory of that pane when none is \
                       given; it is always put to the person; only for the assistant",
        },
        VerbSpec {
            verb: VERB_PROPOSE_STOP,
            flags: &[],
            operands: &[OperandSpec {
                value: "<thread-id>",
                required: true,
            }],
            sentence: "propose to interrupt the turn of another agent, whose Thread stays; it is \
                       always put to the person; only for the assistant",
        },
        VerbSpec {
            verb: VERB_CAPABILITIES,
            flags: &[],
            operands: &[],
            sentence: "print, as JSON, every verb here, whether it is answered now and why \
                       not, what each leaves out, and what a person can do in a pane that \
                       an agent cannot; printed even when nothing is serving",
        },
        VerbSpec {
            verb: VERB_WATCH,
            flags: &[],
            operands: &[],
            sentence: "print one JSON line for each approval answered, Block finished and \
                       pane exited, until Tervin quits or external control goes off; facts \
                       only, never what a command printed",
        },
        VerbSpec {
            verb: VERB_CONTRIBUTE,
            flags: &[],
            operands: &[OperandSpec {
                value: "<json>",
                required: true,
            }],
            sentence: "offer a JSON object with kind status, badge, row, form or finding for Tervin to \
                       draw under the sidecar name, using TERVIN_SIDECAR_TOKEN \
                       (unstable: may change without notice)",
        },
        VerbSpec {
            verb: VERB_READ_FORM,
            flags: &[],
            operands: &[OperandSpec {
                value: "<form-id>",
                required: true,
            }],
            sentence: "read the state and any answer to a form this sidecar asked for, using \
                       TERVIN_SIDECAR_TOKEN (unstable: may change without notice)",
        },
        VerbSpec {
            verb: VERB_AGENT_TEAM,
            flags: &[],
            operands: &[OperandSpec {
                value: "<tmux-words>...",
                required: true,
            }],
            sentence: "answer the tmux calls Claude Code makes for an agent team, as the program \
                       named tmux that Tervin puts before claude when that is switched on: a member \
                       opens beside the pane this runs in and starts once the person approves it; \
                       any other call runs your own tmux (unstable: may change without notice)",
        },
    ],
};

/// `tervin man`, answered by [`run_subcommand`].
pub static MAN: WordSpec = WordSpec {
    word: WORD_MAN,
    sentence: "write the tervin(1) manual page, as roff, to stdout",
    verbs: &[],
};

/// `tervin terminfo`, answered by [`run_subcommand`] (#568).
///
/// Installing on another machine is a pipe the person runs, never something Tervin does
/// over a connection on its own, so `show` says how.
pub static TERMINFO: WordSpec = WordSpec {
    word: WORD_TERMINFO,
    sentence: "the terminfo entry named tervin, which says what this terminal draws; a \
               pane uses it when a terminal profile sets TERM=tervin",
    verbs: &[
        VerbSpec {
            verb: VERB_TERMINFO_SHOW,
            flags: &[],
            operands: &[],
            sentence: "write the source of the entry to stdout; to install it on another machine, \
                       tervin terminfo show | ssh <host> -- tic -x -",
        },
        VerbSpec {
            verb: VERB_TERMINFO_INSTALL,
            flags: &[],
            operands: &[],
            sentence: "compile the entry with tic into ~/.terminfo, for you on this machine \
                       only",
        },
    ],
};

/// `tervin completions <shell>`, answered by [`run_subcommand`].
///
/// The shells are verbs rather than a value grammar because each is a word the parser
/// either knows or refuses, exactly like `daemon`'s three — and modelling them the
/// same way is what lets one renderer document and complete both.
pub static COMPLETIONS: WordSpec = WordSpec {
    word: WORD_COMPLETIONS,
    sentence: "write the completion script for a shell to stdout",
    verbs: &[
        VerbSpec {
            verb: SHELL_ZSH,
            flags: &[],
            operands: &[],
            sentence: "for zsh; save it as a file named _tervin on your fpath",
        },
        VerbSpec {
            verb: SHELL_BASH,
            flags: &[],
            operands: &[],
            sentence: "for bash; source it from your bashrc",
        },
        VerbSpec {
            verb: SHELL_FISH,
            flags: &[],
            operands: &[],
            sentence: "for fish; save it as tervin.fish in your completions directory",
        },
    ],
};

/// `tervin mcp`, whose dispatch lives in `mcp_server.rs`.
///
/// No verbs and no flags, because there is exactly one thing to do with it: an MCP client
/// starts it, speaks JSON-RPC over stdin and stdout, and stops it by closing the pipe. A
/// person never types this — it goes in an agent's own `mcpServers` configuration — which
/// is why the sentence says what to do with it rather than what it does.
pub static MCP: WordSpec = WordSpec {
    word: WORD_MCP,
    sentence: "serve the Tervin ledger to an agent over MCP on stdin and stdout; \
               read-only, and off unless switched on in Settings",
    verbs: &[],
};

/// `tervin preview`, whose dispatch lives in `preview.rs`.
///
/// One verb, so the word can gain others without changing what `open` means. The
/// sentences say the three things the window holds to, because a person deciding
/// whether to point it at something reads them here.
pub static PREVIEW: WordSpec = WordSpec {
    word: WORD_PREVIEW,
    sentence: "a page on this machine in a window and a process of its own, which can \
               reach nothing that belongs to Tervin",
    verbs: &[VerbSpec {
        verb: VERB_PREVIEW_OPEN,
        flags: &[FlagSpec {
            flag: ALSO_FLAG,
            value: "<address>",
            required: false,
            sentence: "one more address on this machine the page may reach, such as the \
                       API a dev server calls; give it again for another",
            grammar: "a port, a host and port, or a whole address, as for the page",
        }],
        operands: &[OperandSpec {
            value: "<address>",
            required: true,
        }],
        sentence: "open a port, a host and port, or a whole address on localhost or \
                   a loopback address; the page reaches that address and nothing else, \
                   and no cookie or storage is kept when the window closes",
    }],
};

/// The two flags `route preview` and `route run` share.
const ROUTE_FLAGS: &[FlagSpec] = &[
    FlagSpec {
        flag: AGENT_FLAG,
        value: "<runtime-id>",
        required: false,
        sentence: "the agent to use instead of what the rules pick; the rule it set aside is \
                   named",
        grammar: "a runtime id a profile in agents.toml runs, such as claude-code or codex",
    },
    FlagSpec {
        flag: CATEGORY_FLAG,
        value: "<name>",
        required: false,
        sentence: "a category matched against each rule category, before the keywords",
        grammar: "a word a rule lists under categories",
    },
];

/// `tervin route`, whose dispatch lives in `route_cli.rs` (spec 002).
///
/// The sentences say what a rule is, because a person reading the manual is deciding whether
/// to trust the pick: a preference somebody wrote, never a judgement of which agent is better.
pub static ROUTE: WordSpec = WordSpec {
    word: WORD_ROUTE,
    sentence: "say which agent a task goes to and which rule picked it, from agents.toml; a \
               rule is a preference, not a ranking",
    verbs: &[
        VerbSpec {
            verb: VERB_ROUTE_PREVIEW,
            flags: ROUTE_FLAGS,
            operands: &[OperandSpec {
                value: "<task>",
                required: true,
            }],
            sentence: "print the agent, the rule and why, the directory, the binary and any \
                       warnings, and start nothing; exits 1 when the agent binary is not found",
        },
        VerbSpec {
            verb: VERB_ROUTE_RUN,
            flags: ROUTE_FLAGS,
            operands: &[OperandSpec {
                value: "<task>",
                required: true,
            }],
            sentence: "start the interactive CLI of the chosen agent here, with the task as one \
                       argument and never through a shell; Claude Code and Codex only, and it \
                       exits with the status of the agent and records the route, its exit and \
                       its signal on the board, with no word of the task",
        },
        VerbSpec {
            verb: VERB_ROUTE_HISTORY,
            flags: &[
                FlagSpec {
                    flag: CLEAR_FLAG,
                    value: "",
                    required: false,
                    sentence: "delete every recorded route instead of listing them; asks for \
                               --yes and deletes nothing without it",
                    grammar: "",
                },
                FlagSpec {
                    flag: YES_FLAG,
                    value: "",
                    required: false,
                    sentence: "confirm --clear",
                    grammar: "",
                },
            ],
            operands: &[],
            sentence: "list the recorded routes, newest first: which rule, which agent, where, \
                       how each ended and its rating",
        },
        VerbSpec {
            verb: VERB_ROUTE_SHOW,
            flags: &[],
            operands: &[OperandSpec {
                value: "<id>",
                required: true,
            }],
            sentence: "print one recorded route",
        },
        VerbSpec {
            verb: VERB_ROUTE_RATE,
            flags: &[],
            operands: &[
                OperandSpec {
                    value: "<id>",
                    required: true,
                },
                OperandSpec {
                    value: "<good|wrong-agent|failed>",
                    required: true,
                },
            ],
            sentence: "rate a recorded route; a rating changes that row and no rule",
        },
        VerbSpec {
            verb: VERB_ROUTE_DELETE,
            flags: &[],
            operands: &[OperandSpec {
                value: "<id>",
                required: true,
            }],
            sentence: "delete one recorded route",
        },
    ],
};

/// `tervin agent`, whose dispatch lives in `agent_cli.rs` (#1034).
pub static AGENT: WordSpec = WordSpec {
    word: WORD_AGENT,
    sentence: "start a Codex agent with Tervin closed, and see or stop the agents that are kept \
               running; what one asks waits until Tervin is opened",
    verbs: &[
        VerbSpec {
            verb: VERB_AGENT_START,
            flags: &[
                FlagSpec {
                    flag: PROFILE_FLAG,
                    value: "<profile-id>",
                    required: true,
                    sentence: "the profile the agent runs under, which must be a Codex one that \
                               is kept running when Tervin closes",
                    grammar: "the id of a profile in agents.toml",
                },
                FlagSpec {
                    flag: IN_FLAG,
                    value: "<directory>",
                    required: false,
                    sentence: "the project it works on, the current directory without it",
                    grammar:
                        "a directory in a Git repository; the agent gets a worktree of its own",
                },
            ],
            operands: &[OperandSpec {
                value: "<prompt>",
                required: true,
            }],
            sentence: "start an agent, print the id of its Thread and leave it running, for at \
                       most 24 hours if Tervin is not opened; only where a rule you wrote with \
                       match: control allows start-agent <profile-id>, and refused while Tervin \
                       is open; what the agent asks waits until Tervin is opened",
        },
        VerbSpec {
            verb: VERB_AGENT_LIST,
            flags: &[],
            operands: &[],
            sentence: "list the agents kept running, and where each stands",
        },
        VerbSpec {
            verb: VERB_AGENT_STOP,
            flags: &[],
            operands: &[OperandSpec {
                value: "<thread-id>",
                required: true,
            }],
            sentence:
                "end an agent that no open Tervin has, and leave its worktree and what it did for \
                       when Tervin is opened",
        },
    ],
};

/// The folder each verb of [`EXTENSION`] is about.
const FOLDER: &[OperandSpec] = &[OperandSpec {
    value: "<folder>",
    required: true,
}];

/// `tervin extension`, whose dispatch lives in `extension_cli.rs` (spec 058).
pub static EXTENSION: WordSpec = WordSpec {
    word: WORD_EXTENSION,
    sentence: "write an extension: make its folder, check it as Tervin would, pack it, or check a \
               catalogue of them; nothing in the folder is run",
    verbs: &[
        VerbSpec {
            verb: VERB_EXTENSION_NEW,
            flags: &[
                FlagSpec {
                    flag: ID_FLAG,
                    value: "<publisher.name>",
                    required: true,
                    sentence: "the id the manifest is written with",
                    grammar: "a publisher and a name with a dot between them, in lowercase \
                              letters, digits and hyphens",
                },
                FlagSpec {
                    flag: PROGRAM_FLAG,
                    value: "",
                    required: false,
                    sentence: "that it starts from the example with a program instead of the one \
                               with a palette, a workflow and saved commands",
                    grammar: "",
                },
            ],
            operands: FOLDER,
            sentence: "make the folder with a small extension in it that works; refused where \
                       there is anything at that path",
        },
        VerbSpec {
            verb: VERB_EXTENSION_CHECK,
            flags: &[],
            operands: FOLDER,
            sentence: "read the folder as an install would, and print what each file adds, what \
                       its program may ask for, its SHA-256 and any warnings, or why Tervin \
                       would refuse it",
        },
        VerbSpec {
            verb: VERB_EXTENSION_PACK,
            flags: &[],
            operands: FOLDER,
            sentence: "check it, then write its files as one tar archive in this directory, the \
                       same bytes for the same files, and print the SHA-256 of the archive; \
                       Tervin does not install from an archive yet",
        },
        VerbSpec {
            verb: VERB_EXTENSION_CATALOGUE,
            flags: &[
                FlagSpec {
                    flag: WRITE_FLAG,
                    value: "<fingerprint>",
                    required: false,
                    sentence: "also write the next index.json, to be signed with ssh-keygen; \
                               refused unless the one there is signed with this key",
                    grammar: "SHA256: and 43 characters, as ssh-keygen -l prints it",
                },
                FlagSpec {
                    flag: AT_ONCE_FLAG,
                    value: "<id>",
                    required: false,
                    sentence: "with --write, list the new version of this extension without the \
                               wait of seven days; may be given more than once",
                    grammar: "",
                },
            ],
            operands: FOLDER,
            sentence: "check the entries of a catalogue in the folder against its signed list, \
                       fetching the files of each that is new from the address it names",
        },
    ],
};

/// Every word the binary answers before the app starts. The one list.
pub static SURFACE: &[&WordSpec] = &[
    &DAEMON,
    &ATTACH,
    &CTL,
    &MCP,
    &PREVIEW,
    &ROUTE,
    &AGENT,
    &EXTENSION,
    &MAN,
    &TERMINFO,
    &COMPLETIONS,
];

/// A flag that answers and exits instead of opening the workspace.
pub struct FlagWord {
    /// Every spelling, longest first, because the first is what the usage prints.
    pub aliases: &'static [&'static str],
    pub sentence: &'static str,
}

/// The two conventional flags, and the one list of them.
///
/// Not `WordSpec`s: a word here takes verbs and is a position, and these are neither.
/// They are separate for a plainer reason too. Every word in `SURFACE` is something only
/// this product has, so a reader has to be told it exists; `--version` and `--help` are
/// what a person types at a binary they have never seen, and the answer has to be the one
/// they expect rather than a window.
///
/// Both used to open the workspace. `run_subcommand` answered `None` for anything it did
/// not recognise and the last fallthrough in `main` starts the app, so `tervin --version`
/// on a binary Homebrew had just put on `PATH` opened a window and sat there. The
/// documented meaning of an unrecognised first word is still "open the workspace", and
/// these two stop being unrecognised rather than changing that rule.
///
/// One list, read by [`run_subcommand`] and by [`man_page`], for the reason `SURFACE` is
/// one list: a flag the binary answers and the manual does not mention is a flag nobody
/// finds, and two tables would disagree the first time one of them moved.
pub static INFORMATIONAL: &[FlagWord] = &[
    FlagWord {
        aliases: &["--version", "-V"],
        sentence: "print the version this binary was built at, and exit",
    },
    FlagWord {
        aliases: &["--help", "-h"],
        sentence: "print this summary and exit; `tervin man` is the full page",
    },
];

/// The summary `--help` prints: what the binary is, then one line per word.
///
/// Rendered from the same two tables the manual is, rather than written out, so a word
/// added to `SURFACE` appears here without anybody remembering to add it. Plain text and
/// not roff, which is the whole reason this exists beside `man`: `tervin man` emits a
/// page for `man` to format, and printing that at somebody who typed `--help` would
/// answer a reasonable question with markup.
pub fn overview() -> String {
    let width = SURFACE
        .iter()
        .map(|word| word.word.len())
        .chain(INFORMATIONAL.iter().map(|flag| flag.aliases[0].len()))
        .max()
        .unwrap_or(0);

    // Where a sentence starts: "usage: " or its blank, "tervin ", the widest word, and
    // two spaces. Computed rather than written, so the columns cannot drift apart when a
    // longer word joins either table.
    let column = "usage: tervin ".len() + width + 2;

    let mut text = String::from("tervin: agent-native terminal workspace\n\n");
    text.push_str(&format!(
        "usage: tervin {:<width$}  open the workspace\n",
        "",
        width = width
    ));

    let row = |name: &str, sentence: &str| {
        format!(
            "       tervin {name:<width$}  {}\n",
            wrap(first_clause(sentence), USAGE_WIDTH, column, column)
        )
    };
    for word in SURFACE {
        text.push_str(&row(word.word, word.sentence));
    }
    text.push('\n');
    for flag in INFORMATIONAL {
        text.push_str(&row(flag.aliases[0], flag.sentence));
    }
    text
}

/// The part of a table sentence that fits on one line beside a word.
///
/// The table's sentences are written for the manual, where a clause after a semicolon or
/// a comma is worth the space. Here they sit in a column and the first clause is the part
/// that tells a reader whether this is the word they want.
fn first_clause(sentence: &str) -> &str {
    sentence
        .split_once(';')
        .map_or(sentence, |(head, _)| head)
        .trim()
}

// -------------------------------------------------------------------- the dispatch

/// Handle `tervin man` and `tervin completions <shell>`, or hand the arguments back.
///
/// `None` means these were not our words: `daemon` was already answered by
/// `daemon::run_subcommand`, `ctl` by `ctl::run_subcommand`, and anything else opens
/// the workspace, which is the documented meaning of a bare or unrecognised `tervin`. Extra words after `man` and
/// a shell this build cannot complete for are refused rather than rounded down, for
/// the reason `daemon.rs` gives: a word this build does not know is far more likely
/// to be a typo for one it does than something to carry on past.
pub fn run_subcommand(args: &[String]) -> Option<i32> {
    let (first, rest) = args.split_first()?;

    // The two conventional flags, before the words and before anything opens a window.
    // Answered whatever follows them: `tervin --version --wrong` is somebody asking the
    // version, and refusing it over a second argument would be a usage error about a
    // question that has already been answered.
    if let Some(flag) = INFORMATIONAL
        .iter()
        .find(|flag| flag.aliases.contains(&first.as_str()))
    {
        if flag.aliases[0] == "--version" {
            println!("tervin {}", env!("CARGO_PKG_VERSION"));
        } else {
            print!("{}", overview());
        }
        return Some(EXIT_OK);
    }

    match first.as_str() {
        WORD_MAN => Some(if rest.is_empty() {
            print!("{}", man_page());
            EXIT_OK
        } else {
            eprintln!(
                "tervin: `{WORD_MAN}` takes nothing after it; the one page covers every \
                 word\n\n{}",
                word_usage(&MAN)
            );
            EXIT_USAGE
        }),
        WORD_COMPLETIONS => Some(match rest {
            [shell] => match completion(shell) {
                Ok(script) => {
                    print!("{script}");
                    EXIT_OK
                }
                Err(refusal) => {
                    eprintln!("tervin: {refusal}\n\n{}", word_usage(&COMPLETIONS));
                    EXIT_USAGE
                }
            },
            [] => {
                eprintln!(
                    "tervin: `{WORD_COMPLETIONS}` needs a shell after it\n\n{}",
                    word_usage(&COMPLETIONS)
                );
                EXIT_USAGE
            }
            [_, extra, ..] => {
                eprintln!(
                    "tervin: `{extra}` is not something `{WORD_COMPLETIONS}` takes; one \
                     shell, nothing else\n\n{}",
                    word_usage(&COMPLETIONS)
                );
                EXIT_USAGE
            }
        }),
        WORD_TERMINFO => Some(match rest {
            [verb] if verb == VERB_TERMINFO_SHOW => {
                print!("{}", crate::terminfo::SOURCE);
                EXIT_OK
            }
            [verb] if verb == VERB_TERMINFO_INSTALL => match crate::terminfo::install() {
                Ok(dir) => {
                    println!(
                        "tervin: installed the terminfo entry tervin in {}",
                        dir.display()
                    );
                    EXIT_OK
                }
                Err(why) => {
                    eprintln!("tervin: {why}");
                    EXIT_FAILED
                }
            },
            _ => {
                eprintln!("{}", word_usage(&TERMINFO));
                EXIT_USAGE
            }
        }),
        _ => None,
    }
}

/// The completion script for one shell, or a refusal naming the shells there are.
pub fn completion(shell: &str) -> Result<String, String> {
    match shell {
        SHELL_ZSH => Ok(zsh_completion()),
        SHELL_BASH => Ok(bash_completion()),
        SHELL_FISH => Ok(fish_completion()),
        other => Err(format!(
            "`{other}` is not a shell this build can write completions for; it can write {}",
            join_verbs(&COMPLETIONS, ", ", " or ")
        )),
    }
}

// ------------------------------------------------------------------- the usage text

/// The width usage paragraphs wrap at.
///
/// Eighty columns, because usage text is read in a terminal whose width nothing here
/// can observe, and eighty is the narrowest width a terminal is conventionally
/// assumed to have — text wrapped to it is never re-wrapped mid-word by a wider one.
const USAGE_WIDTH: usize = 80;

/// `tervin daemon`'s usage, printed by `daemon.rs` on a refusal.
pub fn daemon_usage() -> String {
    word_usage(&DAEMON)
}

/// `tervin ctl`'s usage, printed by `ctl.rs` on a refusal.
pub fn ctl_usage() -> String {
    format!(
        "{}\n\n{}\n",
        word_usage(&CTL).trim_end(),
        wrap(TMUX_WORDS, USAGE_WIDTH, 0, 0)
    )
}

/// What the usage text and `tervin(1)` say about tmux's words (`ctl::tmux_words`), which are
/// other spellings of the verbs above and so have no rows of their own.
pub const TMUX_WORDS: &str = "tmux's words for these are read too: split-window, new-window, \
     select-pane, select-window, kill-pane, kill-window, rename-window, send-keys, capture-pane \
     -p and display-message, and their short forms. Each needs -t <pane-id>, except the first \
     two, and does what the verb it names does. One that cannot be honoured is refused by name.";

/// The flags and operands after a verb, spelled once for the usage text.
///
/// A required part is bare and an optional one is bracketed, so the line itself says
/// what the parser refuses to run without; a flag with an empty `value` is written
/// alone, because a placeholder for a value that does not exist would be the line
/// documenting a grammar the parser does not have.
pub(crate) fn verb_suffix(verb: &VerbSpec) -> String {
    let mut suffix = String::new();
    for flag in verb.flags {
        let part = if flag.value.is_empty() {
            flag.flag.to_string()
        } else {
            format!("{} {}", flag.flag, flag.value)
        };
        if flag.required {
            suffix.push_str(&format!(" {part}"));
        } else {
            suffix.push_str(&format!(" [{part}]"));
        }
    }
    for operand in verb.operands {
        if operand.required {
            suffix.push_str(&format!(" {}", operand.value));
        } else {
            suffix.push_str(&format!(" [{}]", operand.value));
        }
    }
    suffix
}

/// The usage text for one word, rendered from its table entry.
pub fn word_usage(spec: &WordSpec) -> String {
    let mut text = usage_line(spec);
    if spec.verbs.is_empty() {
        return text;
    }
    text.push_str("\n\n");

    // Sentences align two columns past the longest verb, the layout the hand-written
    // text this replaced used; a verb whose flags or operands push past that gets the
    // sentence on its own line rather than a column that drifts per verb.
    let width = spec.verbs.iter().map(|v| v.verb.len()).max().unwrap_or(0);
    let column = 2 + width + 2;
    for verb in spec.verbs {
        let suffix = verb_suffix(verb);
        if suffix.is_empty() {
            text.push_str(&format!("  {:width$}  ", verb.verb));
        } else {
            text.push_str(&format!("  {}{}", verb.verb, suffix));
            text.push('\n');
            text.push_str(&" ".repeat(column));
        }
        text.push_str(&wrap(verb.sentence, USAGE_WIDTH, column, column));
        text.push('\n');
    }

    // A flag many verbs share in the same words is explained once.
    let mut said: Vec<String> = Vec::new();
    for verb in spec.verbs {
        for flag in verb.flags {
            // A valueless flag is all switch: there is no grammar to explain, so the
            // paragraph is only what the flag says.
            let paragraph = if flag.value.is_empty() {
                format!("{} says {}.", flag.flag, flag.sentence)
            } else {
                format!(
                    "A {} is {}. It says {}.",
                    flag.value, flag.grammar, flag.sentence
                )
            };
            if said.contains(&paragraph) {
                continue;
            }
            text.push('\n');
            text.push_str(&wrap(&paragraph, USAGE_WIDTH, 0, 0));
            text.push('\n');
            said.push(paragraph);
        }
    }
    // The paragraphs above end in their own newline; the caller adds none, so the
    // last one is trimmed to match the verb lines.
    text.truncate(text.trim_end().len());
    text
}

/// Word-wrap for a terminal whose width nothing here can observe.
///
/// `taken` is how many columns the caller has already written on the first line —
/// the aligned verb prefix — and `hang` indents every continuation line, so a
/// wrapped sentence stays in its column instead of snapping back to the margin.
fn wrap(text: &str, width: usize, taken: usize, hang: usize) -> String {
    let mut out = String::new();
    let mut line_len = taken;
    let mut fresh = true;
    for word in text.split_whitespace() {
        if fresh {
            out.push_str(word);
            line_len += word.len();
            fresh = false;
        } else if line_len + 1 + word.len() > width {
            out.push('\n');
            out.push_str(&" ".repeat(hang));
            out.push_str(word);
            line_len = hang + word.len();
        } else {
            out.push(' ');
            out.push_str(word);
            line_len += 1 + word.len();
        }
    }
    out
}

/// The `usage:` line, wrapped at the alternation bars when the verbs outgrow one line.
///
/// [`wrap`] breaks on spaces and an alternation has none, so the one line the page opens
/// with was also the one line nothing wrapped: nine `ctl` verbs are 108 columns, which
/// runs off the eighty this module assumes and off most terminals. The break goes
/// *after* a bar, so no continuation begins with a separator, and the continuation is
/// indented to sit under the first verb, so the alternation still reads as one group
/// rather than as a second sentence.
fn usage_line(spec: &WordSpec) -> String {
    let mut line = format!("usage: tervin {}", spec.word);
    let Some((last, rest)) = spec.verbs.split_last() else {
        return line;
    };
    // The column the first verb starts in: past the word, the space, and the `<`.
    let indent = line.len() + 2;
    line.push_str(" <");
    let mut column = indent;
    for (verb, closing) in rest
        .iter()
        .map(|verb| (verb, "|"))
        .chain(std::iter::once((last, ">")))
    {
        let piece = format!("{}{closing}", verb.verb);
        if column > indent && column + piece.len() > USAGE_WIDTH {
            line.push('\n');
            line.push_str(&" ".repeat(indent));
            column = indent;
        }
        column += piece.len();
        line.push_str(&piece);
    }
    line
}

fn join_verbs(spec: &WordSpec, separator: &str, last: &str) -> String {
    let names: Vec<&str> = spec.verbs.iter().map(|v| v.verb).collect();
    match names.split_last() {
        Some((tail, rest)) if !rest.is_empty() => {
            format!("{}{}{}", rest.join(separator), last, tail)
        }
        _ => names.join(separator),
    }
}

// ------------------------------------------------------------------ the manual page

/// The `tervin(1)` page, as roff the system's `man` renders.
///
/// Classic `man(7)` macros rather than `mdoc`, because that is the set both `mandoc`
/// (macOS) and `groff` (most Linuxes) render identically. Hyphens in flag names are
/// escaped so a renderer that typesets `-` as a real hyphen cannot break
/// copy-and-paste of `--idle-timeout`.
pub fn man_page() -> String {
    let mut page = String::new();
    page.push_str(
        ".\\\" Rendered by `tervin man` from the table in crates/tervin-app/src/cli.rs.\n\
         .\\\" Not hand-written: the parser and this page are held to that table by test.\n",
    );
    page.push_str(&format!(
        ".TH TERVIN 1 \"\" \"tervin {}\" \"User Commands\"\n",
        env!("CARGO_PKG_VERSION")
    ));

    page.push_str(".SH NAME\ntervin \\- agent\\-native terminal workspace\n");

    page.push_str(".SH SYNOPSIS\n.nf\n\\fBtervin\\fR\n");
    for flag in INFORMATIONAL {
        page.push_str(&format!("\\fBtervin {}\\fR\n", flag.aliases[0]));
    }
    for word in SURFACE {
        if word.verbs.is_empty() {
            page.push_str(&format!("\\fBtervin {}\\fR\n", word.word));
            continue;
        }
        for verb in word.verbs {
            let mut line = format!("\\fBtervin {} {}\\fR", word.word, verb.verb);
            line.push_str(&roff_suffix(verb));
            page.push_str(&line);
            page.push('\n');
        }
    }
    page.push_str(".fi\n");

    page.push_str(
        ".SH DESCRIPTION\n\
         Run bare, \\fBtervin\\fR opens the workspace: a window, not a command line.\n\
         The words below are answered in the terminal, before any window exists.\n\
         A misspelt verb under a word this build knows is refused with usage; a first\n\
         word it does not know opens the workspace, which is what a bare \\fBtervin\\fR\n\
         asked for.\n",
    );

    page.push_str(".SH COMMANDS\n");
    for word in SURFACE {
        page.push_str(".TP\n");
        if word.verbs.is_empty() {
            page.push_str(&format!("\\fB{}\\fR\n", word.word));
        } else {
            page.push_str(&format!(
                "\\fB{}\\fR <{}>\n",
                word.word,
                join_verbs(word, "|", "|")
            ));
        }
        page.push_str(&format!("{}\n", roff(word.sentence)));

        if word.verbs.is_empty() {
            continue;
        }
        page.push_str(".RS\n");
        for verb in word.verbs {
            page.push_str(".TP\n");
            let mut line = format!("\\fB{}\\fR", verb.verb);
            line.push_str(&roff_suffix(verb));
            page.push_str(&line);
            page.push('\n');
            page.push_str(&format!("{}\n", roff(verb.sentence)));
            for flag in verb.flags {
                page.push_str(".RS\n.TP\n");
                if flag.value.is_empty() {
                    // No placeholder and no grammar sentence: the flag is all switch.
                    page.push_str(&format!("\\fB{}\\fR\n", roff(flag.flag)));
                    page.push_str(&format!("{}.\n", roff(flag.sentence)));
                } else {
                    page.push_str(&format!(
                        "\\fB{}\\fR \\fI{}\\fR\n",
                        roff(flag.flag),
                        flag.value
                    ));
                    page.push_str(&format!(
                        "{}. A {} is {}.\n",
                        roff(flag.sentence),
                        flag.value,
                        roff(flag.grammar)
                    ));
                }
                page.push_str(".RE\n");
            }
        }
        if word.word == WORD_CTL {
            page.push_str(&format!(".PP\n{}\n", roff(TMUX_WORDS)));
        }
        page.push_str(".RE\n");
    }

    page.push_str(".SH EXIT STATUS\n");
    for (code, sentence) in EXITS {
        page.push_str(&format!(".TP\n.B {code}\n{}\n", roff(sentence)));
    }

    page.push_str(
        ".SH SEE ALSO\n\
         The repository and its documentation:\n\
         .UR https://github.com/QuintinBotes/tervin\n\
         .UE\n",
    );
    page
}

/// [`verb_suffix`] in the manual's own markup: flags bold, values italic, optional
/// parts bracketed — the same shape, so the page and the usage text cannot describe
/// two different grammars.
fn roff_suffix(verb: &VerbSpec) -> String {
    let mut suffix = String::new();
    for flag in verb.flags {
        let part = if flag.value.is_empty() {
            format!("\\fB{}\\fR", roff(flag.flag))
        } else {
            format!("\\fB{}\\fR \\fI{}\\fR", roff(flag.flag), flag.value)
        };
        if flag.required {
            suffix.push_str(&format!(" {part}"));
        } else {
            suffix.push_str(&format!(" [{part}]"));
        }
    }
    for operand in verb.operands {
        if operand.required {
            suffix.push_str(&format!(" \\fI{}\\fR", operand.value));
        } else {
            suffix.push_str(&format!(" [\\fI{}\\fR]", operand.value));
        }
    }
    suffix
}

/// Escape the characters `man(7)` treats as its own.
///
/// Hyphens become `\-` so flags survive typesetting, and a leading `.` or `'` would
/// turn a sentence into a macro call — none of the table's sentences start with one,
/// and the unit test on the table's characters is what keeps that true rather than
/// this function growing a rewrite.
fn roff(text: &str) -> String {
    text.replace('\\', "\\\\").replace('-', "\\-")
}

// -------------------------------------------------------------------- completions

/// The zsh completion function, rendered from the table.
///
/// Emitted as a `#compdef` file: dropped on the `fpath` as `_tervin`, `compinit`
/// registers it without the file ever being sourced by hand.
fn zsh_completion() -> String {
    let mut script = String::from(
        "#compdef tervin\n\
         # Emitted by `tervin completions zsh`, rendered from the same table as the\n\
         # parser and tervin(1), so it cannot offer a word the binary does not answer.\n\
         # Save as a file named _tervin somewhere on your fpath.\n\n\
         _tervin() {\n\
         \x20 local curcontext=\"$curcontext\" state line\n\
         \x20 typeset -A opt_args\n\n\
         \x20 _arguments -C '1: :->word' '*:: :->rest'\n\n\
         \x20 case $state in\n\
         \x20   word)\n\
         \x20     _values 'tervin command' \\\n",
    );
    for (i, word) in SURFACE.iter().enumerate() {
        let end = if i + 1 == SURFACE.len() {
            "\n"
        } else {
            " \\\n"
        };
        script.push_str(&format!("      '{}[{}]'{end}", word.word, word.sentence));
    }
    script.push_str("      ;;\n    rest)\n      case ${line[1]} in\n");
    for word in SURFACE {
        if word.verbs.is_empty() {
            continue;
        }
        script.push_str(&format!("        {})\n", word.word));
        script.push_str("          if (( CURRENT == 2 )); then\n");
        script.push_str(&format!("            _values '{} verb' \\\n", word.word));
        for (i, verb) in word.verbs.iter().enumerate() {
            let end = if i + 1 == word.verbs.len() {
                "\n"
            } else {
                " \\\n"
            };
            script.push_str(&format!(
                "              '{}[{}]'{end}",
                verb.verb, verb.sentence
            ));
        }
        for verb in word.verbs {
            if verb.flags.is_empty() {
                continue;
            }
            script.push_str(&format!(
                "          elif [[ ${{line[2]}} == {} ]]; then\n            _arguments",
                verb.verb
            ));
            for flag in verb.flags {
                // A valueless flag gets no message-and-action tail: `--submit` takes
                // nothing, and offering to complete a value for it would be the script
                // claiming a grammar the parser does not have.
                if flag.value.is_empty() {
                    script.push_str(&format!(" '{}[{}]'", flag.flag, flag.sentence));
                } else {
                    script.push_str(&format!(
                        " '{}[{}]:{}:'",
                        flag.flag,
                        flag.sentence,
                        flag.value.trim_matches(['<', '>'])
                    ));
                }
            }
            script.push('\n');
        }
        script.push_str("          fi\n          ;;\n");
    }
    script.push_str("      esac\n      ;;\n  esac\n}\n\n_tervin \"$@\"\n");
    script
}

/// The bash completion script, rendered from the table.
///
/// Written for the bash 3.2 macOS ships — no `+=`, no associative arrays — because a
/// script only newer bashes load is a script most Macs cannot load.
fn bash_completion() -> String {
    let words: Vec<&str> = SURFACE.iter().map(|w| w.word).collect();
    let mut script = format!(
        "# Emitted by `tervin completions bash`, rendered from the same table as the\n\
         # parser and tervin(1). Source it from your bashrc, or drop it into a\n\
         # bash_completion.d directory.\n\n\
         _tervin() {{\n\
         \x20 local cur first second\n\
         \x20 cur=${{COMP_WORDS[COMP_CWORD]}}\n\
         \x20 first=${{COMP_WORDS[1]}}\n\
         \x20 second=${{COMP_WORDS[2]}}\n\n\
         \x20 if [ \"$COMP_CWORD\" -eq 1 ]; then\n\
         \x20   COMPREPLY=( $(compgen -W \"{}\" -- \"$cur\") )\n\
         \x20   return\n\
         \x20 fi\n\n\
         \x20 case $first in\n",
        words.join(" ")
    );
    for word in SURFACE {
        if word.verbs.is_empty() {
            continue;
        }
        let verbs: Vec<&str> = word.verbs.iter().map(|v| v.verb).collect();
        script.push_str(&format!(
            "    {})\n      if [ \"$COMP_CWORD\" -eq 2 ]; then\n        \
             COMPREPLY=( $(compgen -W \"{}\" -- \"$cur\") )\n",
            word.word,
            verbs.join(" ")
        ));
        for verb in word.verbs {
            if verb.flags.is_empty() {
                continue;
            }
            let flags: Vec<&str> = verb.flags.iter().map(|f| f.flag).collect();
            script.push_str(&format!(
                "      elif [ \"$second\" = {} ]; then\n        \
                 COMPREPLY=( $(compgen -W \"{}\" -- \"$cur\") )\n",
                verb.verb,
                flags.join(" ")
            ));
        }
        script.push_str("      fi\n      ;;\n");
    }
    script.push_str("  esac\n}\n\ncomplete -F _tervin tervin\n");
    script
}

/// The fish completion script, rendered from the table.
fn fish_completion() -> String {
    let mut script = String::from(
        "# Emitted by `tervin completions fish`, rendered from the same table as the\n\
         # parser and tervin(1). Save as tervin.fish in your completions directory,\n\
         # usually ~/.config/fish/completions.\n\n\
         complete -c tervin -f\n",
    );
    for word in SURFACE {
        script.push_str(&format!(
            "complete -c tervin -n __fish_use_subcommand -a {} -d '{}'\n",
            word.word, word.sentence
        ));
    }
    for word in SURFACE {
        if word.verbs.is_empty() {
            continue;
        }
        let verbs: Vec<&str> = word.verbs.iter().map(|v| v.verb).collect();
        for verb in word.verbs {
            script.push_str(&format!(
                "complete -c tervin -n '__fish_seen_subcommand_from {}; and not \
                 __fish_seen_subcommand_from {}' -a {} -d '{}'\n",
                word.word,
                verbs.join(" "),
                verb.verb,
                verb.sentence
            ));
            for flag in verb.flags {
                // `-x` tells fish the flag takes a value; a valueless flag must not
                // carry it, or fish waits for a value that never comes.
                script.push_str(&format!(
                    "complete -c tervin -n '__fish_seen_subcommand_from {}' -l {} {}-d '{}'\n",
                    verb.verb,
                    flag.flag.trim_start_matches('-'),
                    if flag.value.is_empty() { "" } else { "-x " },
                    flag.sentence
                ));
            }
        }
    }
    script
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_word_verb_and_flag_the_table_declares_is_in_the_manual_page() {
        let page = man_page();
        for word in SURFACE {
            assert!(
                page.contains(word.word),
                "tervin(1) never names `{}`",
                word.word
            );
            assert!(
                page.contains(&roff(word.sentence)),
                "tervin(1) drops the sentence for `{}`",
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
                        page.contains(&roff(flag.flag)),
                        "tervin(1) never names `{}`",
                        flag.flag
                    );
                    assert!(
                        page.contains(&roff(flag.grammar)),
                        "tervin(1) drops the grammar of {}",
                        flag.value
                    );
                }
            }
        }
        for (code, sentence) in EXITS {
            assert!(
                page.contains(&format!(".B {code}")) && page.contains(&roff(sentence)),
                "tervin(1)'s EXIT STATUS is missing {code}"
            );
        }
    }

    #[test]
    fn every_exit_code_has_a_sentence_in_the_manual() {
        // The four constants and the four rows are the same list twice on purpose —
        // see `EXITS` — and this count is what keeps the copies from drifting apart.
        // A fifth constant without a fifth row leaves scripts meeting a code the page
        // never mentions.
        let documented: Vec<i32> = EXITS.iter().map(|(code, _)| *code).collect();
        assert_eq!(
            documented,
            vec![EXIT_OK, EXIT_FAILED, EXIT_USAGE, EXIT_NOT_RUNNING],
            "the EXIT STATUS table and the exit constants no longer agree"
        );
    }

    #[test]
    fn the_agent_guide_carries_every_exit_code_exactly() {
        const GUIDE: &str = include_str!("../../../docs/AGENT-GUIDE.md");
        let mut table = String::from("| Code | Meaning |\n| --- | --- |\n");
        for (code, sentence) in EXITS {
            table.push_str(&format!("| {code} | {sentence} |\n"));
        }
        let carried = GUIDE
            .split_once("<!-- exits:start -->\n")
            .and_then(|(_, rest)| rest.split_once("<!-- exits:end -->"))
            .map(|(table, _)| table);
        assert_eq!(
            carried,
            Some(table.as_str()),
            "docs/AGENT-GUIDE.md's exit codes differ from EXITS"
        );
    }

    #[test]
    fn the_daemon_usage_lists_every_verb_and_the_flag_grammar() {
        let usage = daemon_usage();
        assert!(usage.starts_with("usage: tervin daemon <start|status|stop>"));
        for verb in DAEMON.verbs {
            assert!(
                usage.contains(verb.verb),
                "usage never names `{}`",
                verb.verb
            );
            assert!(
                usage.contains(verb.sentence.split_whitespace().next().unwrap_or("")),
                "usage drops the sentence for `{}`",
                verb.verb
            );
        }
        assert!(usage.contains("[--idle-timeout <duration>]"));
        assert!(usage.contains("A <duration> is a whole number of seconds"));
        // Wrapped for a terminal, not emitted as one long line.
        assert!(
            usage.lines().all(|line| line.len() <= USAGE_WIDTH),
            "{usage}"
        );
    }

    #[test]
    fn a_shell_this_build_cannot_complete_for_is_refused_with_the_three_it_can() {
        let refusal = completion("powershell").expect_err("an unknown shell was accepted");
        for shell in [SHELL_ZSH, SHELL_BASH, SHELL_FISH] {
            assert!(refusal.contains(shell), "{refusal}");
        }
        for word in COMPLETIONS.verbs {
            assert!(
                completion(word.verb).is_ok(),
                "`{}` is in the table and refused",
                word.verb
            );
        }
    }

    #[test]
    fn man_with_a_word_after_it_is_refused_and_other_first_words_are_not_ours() {
        let words = |args: &[&str]| -> Vec<String> {
            args.iter().map(|word| (*word).to_string()).collect()
        };
        assert_eq!(run_subcommand(&words(&["man", "daemon"])), Some(EXIT_USAGE));
        assert_eq!(run_subcommand(&words(&["completions"])), Some(EXIT_USAGE));
        assert_eq!(
            run_subcommand(&words(&["completions", "zsh", "bash"])),
            Some(EXIT_USAGE)
        );
        assert_eq!(
            run_subcommand(&words(&["completions", "tcsh"])),
            Some(EXIT_USAGE)
        );
        // Not ours: `daemon` belongs to `daemon.rs` and anything unknown opens the
        // workspace, which is the documented meaning of an unrecognised first word.
        assert_eq!(run_subcommand(&words(&["daemon", "status"])), None);
        assert_eq!(run_subcommand(&[]), None);
        // `--version` was in this list and is the reason `INFORMATIONAL` exists. It was
        // never a decision that it should open a window, only the fallthrough for a word
        // nothing recognised, and on a binary Homebrew had just put on `PATH` that is
        // what `tervin --version` did.
        assert_eq!(run_subcommand(&words(&["--version"])), Some(EXIT_OK));
        assert_eq!(run_subcommand(&words(&["--wrong"])), None);
    }

    #[test]
    fn every_spelling_of_an_informational_flag_is_answered_rather_than_opening_a_window() {
        let words =
            |args: &[&str]| -> Vec<String> { args.iter().map(|a| (*a).to_string()).collect() };
        // Every alias in the table, so a spelling added there without a dispatch arm
        // fails here rather than opening the workspace on the one gesture that was
        // supposed to avoid it.
        for flag in INFORMATIONAL {
            for alias in flag.aliases {
                assert_eq!(
                    run_subcommand(&words(&[alias])),
                    Some(EXIT_OK),
                    "`tervin {alias}` did not answer"
                );
                // And with something after it. Somebody typing a second argument has
                // still asked the question, and a usage error about an answered question
                // is the wrong reply.
                assert_eq!(
                    run_subcommand(&words(&[alias, "extra"])),
                    Some(EXIT_OK),
                    "`tervin {alias} extra` did not answer"
                );
            }
        }
    }

    #[test]
    fn the_help_summary_names_every_word_and_every_flag_from_the_tables() {
        // The reason `overview` renders rather than being written out: a word added to
        // `SURFACE` has to appear in the summary without anybody remembering, which is
        // the same rule the manual is under.
        let text = overview();
        for word in SURFACE {
            assert!(
                text.contains(word.word),
                "the summary omits `{}`",
                word.word
            );
        }
        for flag in INFORMATIONAL {
            assert!(
                text.contains(flag.aliases[0]),
                "the summary omits `{}`",
                flag.aliases[0]
            );
        }
        // Plain text and not roff, which is the whole reason it exists beside `man`.
        assert!(!text.contains("\\fB"), "the summary is emitting roff");
        assert!(!text.contains(".TH"), "the summary is emitting roff");
    }

    #[test]
    fn the_version_printed_is_the_one_the_crate_was_built_at() {
        // Read from the same place the manual's `.TH` line reads it, so the two cannot
        // disagree about which build a person is holding.
        assert!(man_page().contains(env!("CARGO_PKG_VERSION")));
        assert!(!env!("CARGO_PKG_VERSION").is_empty());
    }

    #[test]
    fn the_tables_sentences_fit_the_quoting_the_scripts_carry_them_in() {
        // zsh descriptions travel inside `verb[sentence]`, fish's inside single
        // quotes, and roff sentences must not open with a control character. One
        // apostrophe in a table sentence would emit a script a shell refuses to
        // parse, which no renderer here checks at runtime — so the characters are a
        // property of the table, asserted where the table lives.
        let mut sentences: Vec<&str> = Vec::new();
        for word in SURFACE {
            sentences.push(word.sentence);
            for verb in word.verbs {
                sentences.push(verb.sentence);
                for flag in verb.flags {
                    sentences.push(flag.sentence);
                    sentences.push(flag.grammar);
                }
            }
        }
        for sentence in sentences {
            for forbidden in ['\'', '[', ']', '\n', '"'] {
                assert!(
                    !sentence.contains(forbidden),
                    "{sentence:?} contains {forbidden:?}, which the completion quoting \
                     cannot carry"
                );
            }
            assert!(
                !sentence.starts_with(['.', '\'']),
                "{sentence:?} would be read as a roff macro"
            );
        }
    }

    #[test]
    fn the_surface_words_are_the_constants_the_parsers_match_on() {
        // The bond between the table and the dispatches: `daemon.rs` and
        // `run_subcommand` above match against these constants, and this asserts the
        // table is built from the same ones — so a verb entered into either side
        // alone has no constant to share. The residual channel, a constant declared
        // beside the table and entered nowhere, is one screen wide by construction.
        let words: Vec<&str> = SURFACE.iter().map(|w| w.word).collect();
        assert_eq!(
            words,
            vec![
                WORD_DAEMON,
                WORD_ATTACH,
                WORD_CTL,
                WORD_MCP,
                WORD_PREVIEW,
                WORD_ROUTE,
                WORD_AGENT,
                WORD_EXTENSION,
                WORD_MAN,
                WORD_TERMINFO,
                WORD_COMPLETIONS
            ]
        );
        let daemon_verbs: Vec<&str> = DAEMON.verbs.iter().map(|v| v.verb).collect();
        assert_eq!(daemon_verbs, vec![VERB_START, VERB_STATUS, VERB_STOP]);
        let ctl_verbs: Vec<&str> = CTL.verbs.iter().map(|v| v.verb).collect();
        assert_eq!(
            ctl_verbs,
            vec![
                VERB_LIST_PANES,
                VERB_SEND_TEXT,
                VERB_RUN_COMMAND,
                VERB_READ_BLOCK,
                VERB_WAIT_BLOCK,
                VERB_LIST_BLOCKS,
                VERB_READ_SCREEN,
                VERB_WAIT_TEXT,
                VERB_TRY_COMMAND,
                VERB_OPEN_TAB,
                VERB_SPLIT_PANE,
                VERB_LIST_THREADS,
                VERB_WAIT_THREAD,
                VERB_READ_THREAD,
                VERB_READ_PLAN,
                VERB_LIST_RUNS,
                VERB_DISCLOSURE,
                VERB_LIST_APPROVALS,
                VERB_ANSWER,
                VERB_REQUEST_STATUS,
                VERB_SEND_KEY,
                VERB_FOCUS_PANE,
                VERB_FOCUS_TAB,
                VERB_LIST_WINDOWS,
                VERB_FOCUS_WINDOW,
                VERB_LIST_SETTINGS,
                VERB_GET_SETTING,
                VERB_CLOSE_PANE,
                VERB_CLOSE_TAB,
                VERB_RENAME_PANE,
                VERB_RENAME_TAB,
                VERB_GROUP_TAB,
                VERB_COLLAPSE_GROUP,
                VERB_EXPAND_GROUP,
                VERB_NOTIFY,
                VERB_SET_STATUS,
                VERB_LAUNCH_TASK,
                VERB_BROWSER_ACT,
                VERB_BROWSER_READ,
                VERB_MESSAGE_AGENT,
                VERB_LIST_AGENTS,
                VERB_PROPOSE_SPLIT,
                VERB_PROPOSE_STOP,
                VERB_CAPABILITIES,
                VERB_WATCH,
                VERB_CONTRIBUTE,
                VERB_READ_FORM,
                VERB_AGENT_TEAM
            ]
        );
        let shells: Vec<&str> = COMPLETIONS.verbs.iter().map(|v| v.verb).collect();
        assert_eq!(shells, vec![SHELL_ZSH, SHELL_BASH, SHELL_FISH]);
    }

    #[test]
    fn the_ctl_usage_brackets_only_what_the_parser_tolerates_being_absent() {
        let usage = ctl_usage();
        // Every verb the table declares, in the order it declares them, so a verb added
        // to the table without a line in the usage — or the other way round — is a
        // failure that names it rather than a page that quietly falls a word behind.
        // Whitespace-stripped because the alternation wraps once there are enough verbs
        // to need it, and where it wraps is a fact about the terminal's width rather
        // than about the surface.
        let header: String = usage
            .split("\n\n")
            .next()
            .unwrap_or_default()
            .split_whitespace()
            .collect();
        let verbs = CTL
            .verbs
            .iter()
            .map(|v| v.verb)
            .collect::<Vec<_>>()
            .join("|");
        assert_eq!(header, format!("usage:tervinctl<{verbs}>"), "{usage}");
        // The line is the grammar: required parts bare, optional parts bracketed, and
        // a valueless flag written alone — a placeholder after `--submit` would be the
        // page documenting a value the parser refuses.
        assert!(
            usage.contains("send-text [--key <key>] --pane <pane-id> [--submit] <text>"),
            "{usage}"
        );
        assert!(usage.contains("read-block <block-id>"), "{usage}");
        assert!(
            usage.contains("open-tab [--key <key>] [<directory>]"),
            "{usage}"
        );
        // Explained once, not once for each verb that takes it.
        assert_eq!(usage.matches("A <key> is").count(), 1, "{usage}");
        assert!(usage.contains("A <pane-id> is"), "{usage}");
        assert!(usage.contains("--submit says"), "{usage}");
        assert!(
            usage.lines().all(|line| line.len() <= USAGE_WIDTH),
            "{usage}"
        );
    }
}
