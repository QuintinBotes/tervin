//! Turning a byte stream plus shell signals into Blocks.
//!
//! One builder per pane. It consumes coalesced PTY chunks, splits them on signal
//! boundaries so marker bytes never land in captured output, and emits Blocks as
//! they start and finish.
//!
//! Without shell integration the builder simply never opens a Block, and the pane
//! behaves as a continuous terminal. That is the honest fallback: inferring
//! command boundaries by scraping prompts guesses wrong on multi-line prompts,
//! right-hand prompts, and reflow, and a wrong boundary is worse than none.

use crate::far::{self, Far, FarAnswer, FarMark, FarOffered, FarRefusal};
use crate::model::{
    Block, BlockOutput, BlockStatus, GitContext, DEFAULT_MAX_SPILL, MAX_INLINE_OUTPUT,
};
use crate::nested::{self, NestedEnvironment, NestedKind};
use crate::parse;
use crate::trigger::{
    CompiledTriggers, Fired, ProjectRead, Trigger, TriggerScanner, TriggerSource,
};
use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;
use terminal_core::{
    AgentActivity, CommandMeta, PendingMarker, PositionedSignal, PrivateMode, PtyChunk, RunsIn,
    ShellSignal,
};
use tervin_core::{BlockId, PaneId, SessionId, ThreadId};

/// What the builder produces as it observes a pane.
#[derive(Debug, Clone)]
pub enum BlockEvent {
    /// A command started. The Block is `Running` and has no output yet.
    Started(Block),
    /// More output arrived for the open Block.
    Progress {
        block_id: BlockId,
        total_bytes: u64,
    },
    /// A command finished. This Block is complete and ready to persist.
    Finished(Block),
    /// A shell set up inside this pane's own says a command started, or finished (#994).
    ///
    /// Apart from the two above so that nothing that acts on a command of this machine takes
    /// that shell's word for one: `far.rs`.
    FarStarted(Block),
    FarFinished(Block),
    /// The working directory changed, which the status rail reflects even when
    /// no command is running.
    ///
    /// The pane travels with it. Without that, a workspace with two panes cannot tell
    /// which one moved — so nothing could act on this, and nothing did.
    CwdChanged {
        pane_id: PaneId,
        cwd: String,
        host: Option<String>,
    },
    /// The answer of [`BlockBuilder::runs_in`] was given again, or came or went (#1010).
    RunsIn {
        pane_id: PaneId,
    },
    /// A program asked to write the system clipboard via OSC 52.
    ///
    /// Surfaced rather than performed: honouring it blindly would let anything
    /// running — including a process on a remote host — take the local clipboard.
    ///
    /// The pane and the host travel with it because between them they *are* the
    /// question. A write arriving over SSH is a different decision from one a local
    /// script made, and an answer worth keeping is an answer about a named machine —
    /// neither of which could be asked when the event carried only the bytes.
    ClipboardRequested {
        pane_id: PaneId,
        host: String,
        selection: String,
        bytes: Vec<u8>,
    },
    /// A program asked to *read* the system clipboard via OSC 52.
    ///
    /// Nothing is answered here. The app asks the person, and hands nothing over without a
    /// yes (#1025).
    ClipboardReadRequested {
        pane_id: PaneId,
        host: String,
        selection: String,
        /// The command it was asked under, read as the request was: the next one can begin in
        /// the same chunk, and must not get the answer.
        block_id: Option<BlockId>,
    },
    /// An agent running inside the pane reported its own lifecycle.
    ///
    /// Carried through the Block engine because it arrives in the same byte stream
    /// and the builder is what already sees every signal — but it is not a Block.
    /// The pane id travels with it so the app layer can say *which* pane an agent
    /// is working in, which is the only reason to surface it at all.
    AgentActivity {
        pane_id: PaneId,
        activity: AgentActivity,
    },
    /// A program asked for a desktop notification via OSC 777.
    ///
    /// Surfaced, never raised here: a long build finishing is worth a banner, and
    /// a process deciding that for itself is not.
    NotificationRequested {
        pane_id: PaneId,
        title: String,
        body: String,
    },
    /// The program in the pane named itself via OSC 0 or OSC 2.
    ///
    /// Not a Block, and carried here for the same reason as `AgentActivity`: it arrives
    /// in the pane's byte stream and the builder is the one thing that already sees
    /// every signal. The pane id travels with it because a title only means anything
    /// once you know which pane is wearing it.
    ///
    /// Emitted only when the title actually changed — see `last_title`.
    TitleChanged {
        pane_id: PaneId,
        title: String,
    },
    /// What this pane can currently see of the shell at its prompt changed.
    ///
    /// Emitted only on a change, so a pane that never leaves its own shell never
    /// sends one — see [`PaneIntegration`] for what each state is backed by.
    IntegrationChanged {
        pane_id: PaneId,
        state: PaneIntegration,
    },
    /// A trigger the user wrote matched a line this pane displayed.
    ///
    /// Says what matched and nothing else: the actions a trigger names are performed
    /// by whoever holds the trigger set, not here. Today that is the notify action —
    /// the in-app notice rail — and the capture action, which turns this into a note on
    /// the Block named below.
    ///
    /// `block_id` is `None` for a pane with no Block open, which is not an edge case:
    /// a pane opened as `ssh build-server`, and every pane in
    /// [`PaneIntegration::Unreported`], never opens one, and a trigger on a remote
    /// build's errors is exactly the case with nothing else watching it. Such a match
    /// is notified and not captured: an annotation is a range of a Block's stored
    /// output, and here there is none.
    ///
    /// `line` is `None` in the same case, and for a reason of its own. A line number
    /// only means something against a numbering someone can find, and the only one is
    /// `block_output`'s — line 1 is the first line of a Block's output. With no Block
    /// there is no such numbering, and reporting the pane's own running count would be
    /// a number that points at no row.
    TriggerFired {
        pane_id: PaneId,
        block_id: Option<BlockId>,
        /// The trigger that matched, whole: the set it came from may be replaced before
        /// this is read, and its id can be another trigger's in the next one.
        trigger: Arc<Trigger>,
        /// For a project's own trigger, the read of the project it came from.
        project: Option<ProjectRead>,
        line: Option<u32>,
        /// The matched line, escape sequences already off — the text a reader saw.
        text: String,
    },
    /// Matches this pane found and did not report.
    ///
    /// The rate cap in [`TriggerScanner`] is what keeps a trigger on a word every line
    /// contains from handing the interface a list nobody can read. Carried rather than
    /// dropped in silence: a number is the honest form of "there were more of these
    /// than anyone can read", and silence is the form that makes a timeline look
    /// complete when it is not.
    TriggersSuppressed {
        pane_id: PaneId,
        count: u32,
    },
}

/// What Tervin can see of the shell that owns a pane's prompt.
///
/// The builder has always known this and has never said it: `is_synced` has been
/// on it since the beginning with no caller anywhere, so a pane that stopped
/// producing Blocks looked exactly like a pane where nothing was being typed. The
/// difference matters because one of them is Tervin working and the other is
/// Tervin blind, and only the pane can tell them apart.
///
/// The initial value is [`Reporting`](PaneIntegration::Reporting) and is never
/// announced, which is what keeps the announcement honest: every `Reporting` that
/// reaches a consumer follows an OSC 133 mark that actually arrived, rather than
/// an assumption made when the pane opened. Whether a hook was *installed* is a
/// separate question with a separate answer — `pty_spawn` reports that — and
/// installing one is not evidence that it loaded.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum PaneIntegration {
    /// OSC 133 marks are arriving, so Blocks form.
    ///
    /// `host` is whatever OSC 7 last said — a name this pane was told by the shell
    /// reporting to it, never one taken from a command line.
    Reporting { host: String },
    /// The command that opened the running Block hands the prompt somewhere
    /// Tervin's hook may not reach, and nothing has yet been heard from inside it.
    ///
    /// A hypothesis about a command line, named as one. `ssh build-server` may
    /// reach a host that already has the hook, in which case the far side's first
    /// mark corrects this to `Reporting` before anyone had to guess.
    Entered {
        env: NestedEnvironment,
        command: String,
    },
    /// Confirmed: bytes have come back from inside that command and no mark came
    /// with them, so nothing in the pane is reporting prompt boundaries any more.
    ///
    /// This is where a `docker exec` shell, a nested `zsh` and an SSH hop to an
    /// unhooked host all end up. Commands typed from here produce no Blocks, and
    /// saying so is the point of the whole enum — the alternative is a pane that
    /// quietly stops working.
    Unreported {
        env: NestedEnvironment,
        command: String,
    },
    /// The shell inside that command was set up, and says what it runs (#994).
    ///
    /// Not `Reporting`, which is this pane's own shell: whoever sends a line or a step only
    /// where the shell reports must go on refusing one.
    SetUp {
        env: NestedEnvironment,
        command: String,
    },
    /// Marks are arriving from this pane's own shell, and not all of them are.
    ///
    /// The three states above are all about *where* the prompt is. This one is
    /// about a prompt that is still here and has stopped saying everything it used
    /// to, which is a different failure and had no state at all: `133;A` alone was
    /// enough to claim integration, and `133;A` is the one mark that does not
    /// travel through the prompt string. So a prompt framework that rebuilds `PS1`
    /// after Tervin appended to it took the product's visible promise away and left
    /// the pane claiming to record every line.
    ///
    /// [`MissingMark`] says which half is gone, because the two cost different
    /// things and a single sentence for both would be false for one of them.
    Partial { missing: MissingMark, host: String },
    /// Whole prompts are being marked and none of the marks carries this pane's signature,
    /// so none is recorded (#161).
    ///
    /// Said where the pane's own shell has never signed one, or where the last command
    /// handed the prompt to another shell. An unsigned mark that a command printed in a pane
    /// that is reporting is that command's output and changes nothing.
    Unsigned,
    /// The shell printed the secret it signs its marks with, so nothing it marks from here
    /// on is recorded.
    SecretPrinted,
}

/// Which of a shell's own marks stopped arriving, as this pane's stream showed it.
///
/// An observation about the byte stream and never a reading of anybody's
/// configuration — that is what lets it cover causes nobody predicted, and it is
/// why neither arm names a program. Tervin saw a mark go missing; it did not see
/// what removed it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MissingMark {
    /// A prompt was drawn and a command started after it with no `133;B` between.
    ///
    /// Blocks still form: `133;C` is what opens one and it arrived. What is lost is
    /// everything keyed to *where on the screen* the prompt ended — the Block cards
    /// the well draws, and the reading of the line the user typed.
    PromptEnd,
    /// A prompt was drawn, output followed, and the next `133;A` arrived with
    /// neither a `133;B` nor a `133;C` in between.
    ///
    /// Nothing is being recorded. `133;A` is still arriving, which is exactly why
    /// this has to be said out loud: the one mark that survives is the one the pane
    /// used to take as proof that all of them were.
    CommandBoundary,
}

/// Longest title carried through, in characters.
///
/// The OSC scanner accepts a 64KB payload, which is the right bound for a sequence
/// that might be a base64 clipboard write and the wrong one for something a tab strip
/// shows about twenty characters of. A title long enough to fill this is a program
/// misusing the sequence, and keeping the rest would cost an IPC message and a store
/// entry per change for characters nothing will ever draw. Truncated on a character
/// boundary so the result is still a string.
const MAX_TITLE_CHARS: usize = 256;

/// What a pane running on this machine is called.
///
/// A name rather than an `Option<String>` because it travels to the UI as the identity a
/// clipboard answer is remembered against, and "no host" is not something a permission
/// can be keyed to. `describeHost` in the workspace turns it back into "this machine".
const LOCAL_HOST: &str = "local";

/// What has happened since the last `133;A`, which is the window a mark goes missing in.
///
/// Booleans rather than a state machine because the question asked of them is
/// not "what order did these arrive in" but "which of them never did".
#[derive(Debug, Clone, Copy, Default)]
struct PromptCycle {
    /// A `133;B` arrived: the shell said where its prompt ends.
    ended: bool,
    /// A `133;C` arrived: the shell said a command was submitted.
    executed: bool,
    /// The shell said where it stands on the way to this prompt, and not only at an earlier one.
    placed: bool,
    /// A Return was written to the pane, and no other prompt has been drawn since.
    entered: bool,
    /// Bytes were drawn, off the alternate screen.
    ///
    /// The condition that keeps this an observation about a *prompt* rather than
    /// about a mark count. A shell that emitted `133;A` and then `133;C` with
    /// nothing drawn between them displayed no prompt for an end mark to be missing
    /// from, and in an interactive shell that never happens: the prompt itself, and
    /// the echo of what was typed, are both bytes through here.
    printed: bool,
}

/// Prompt cycles in a row that draw something and report nothing, before it is said.
///
/// Two, and one would be wrong twice over. Both were measured on real shells rather
/// than reasoned about.
///
/// A healthy zsh writes its partial-line indicator — the inverse `%`, a row of spaces
/// and a `\r \r` — between the `133;A` the hook emits as its own last act and the one
/// `precmd` emits a moment later, and no prompt is drawn in between for an end mark to
/// belong to. That window is excluded by [`BlockBuilder::prompt_marks`] rather than by
/// this count, because it is the *first* one and not merely a quiet one.
///
/// What this count is for is the second case: a bare Return at a prompt that has
/// already lost its end mark produces exactly one cycle that drew a prompt, echoed a
/// newline and reported nothing else — and on such a shell commands *are* still being
/// recorded, so calling that "nothing is being recorded" would be a worse claim than
/// the one it replaced.
///
/// The cost is written down rather than hidden: a shell that really has stopped
/// marking commands gets two prompt cycles, and so up to two commands, before the pane
/// says so. That is the trade against a false refusal on a pane that works, and it is
/// only this absence that pays it — a prompt that lost its end mark alone is announced
/// on the first command, from the `133;C` that proves the shell is still marking them.
const SILENT_CYCLES_BEFORE_BLIND: u32 = 2;

/// Where the builder is in the prompt/command cycle.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Phase {
    /// No integration seen yet, or between sessions. Output is not captured.
    Unsynced,
    /// A prompt is displayed; the user is typing.
    AtPrompt,
    /// A command is running; output is being captured.
    Executing,
}

/// Output accumulation for the Block currently running.
struct InFlight {
    block: Block,
    started: Instant,
    inline: Vec<u8>,
    /// Opened lazily once output outgrows the inline cap.
    spill: Option<(PathBuf, File)>,
    /// The first failure to open or write the spill file. Nothing is written to it after
    /// that, so what is kept is the beginning of the output and never one with a hole in it.
    spill_error: Option<String>,
    written: u64,
    truncated: bool,
    /// A shell set up inside this pane's own ran it.
    far: bool,
}

impl InFlight {
    fn new(block: Block, far: bool) -> Self {
        Self {
            block,
            started: Instant::now(),
            inline: Vec::with_capacity(8 * 1024),
            spill: None,
            spill_error: None,
            written: 0,
            truncated: false,
            far,
        }
    }
}

/// What the Block of the command that led to a set-up shell says about its own end (#994).
const HANDED_OVER: &str = "The shell inside this command was set up to report its own commands. What \
                           was printed from then on is not kept here, and is on their cards where one \
                           of them printed it.";

/// Builds Blocks for one pane.
pub struct BlockBuilder {
    pane_id: PaneId,
    session_id: SessionId,
    host: String,
    /// Another machine something in the pane says the prompt is on, without the signature of
    /// this pane's shell. Until that shell reports its own directory again, a clipboard
    /// request is that machine's; no Block is ever recorded there on the strength of it.
    away: Option<String>,
    /// Whether this pane is, or may be, on another machine, from what was started in it and
    /// not from a report (#932). Only a mark its own shell signed ends it, because a far side
    /// that says nothing, or calls itself `localhost`, looks just like this machine.
    unplaced: bool,
    /// The last directory this pane's own shell reported, which is what a line meets the denies
    /// of while the pane is unplaced: a far side could otherwise name its way out of them.
    local_cwd: String,
    /// Whether [`Self::cwd`] was reported as a directory of this machine while unplaced, and
    /// waits for a mark of this pane's shell to be believed.
    withheld: bool,
    /// The person's aliases, put into a typed line before it is read for [`Self::unplaced`]:
    /// the shell reports the line as it was typed.
    expand: Option<ExpandAliases>,
    /// Whether an unsigned prompt has started since this pane's shell last marked its own.
    unsigned_prompt: bool,
    /// See [`BlockBuilder::runs_in`].
    runs_in: Option<RunsIn>,
    /// Whether that had an answer when it was last announced.
    told_runs_in: bool,
    /// Whether the running command may have put another shell at the prompt.
    may_be_inside: bool,
    /// See [`BlockBuilder::line_clearing`].
    clear_key: Option<String>,
    /// See [`BlockBuilder::line_taken`].
    taken: Option<String>,
    /// See [`BlockBuilder::names`].
    names: Option<std::sync::Arc<str>>,
    cleared: u64,
    cwd: String,
    /// Whether the shell has reported `cwd` since its last prompt began.
    told_cwd: bool,
    shell: Option<String>,
    project: Option<String>,
    git: GitContext,
    thread_id: Option<ThreadId>,

    phase: Phase,
    /// Metadata from the most recent OSC 7373, consumed by the next command start.
    pending_meta: Option<CommandMeta>,
    current: Option<InFlight>,
    /// The shell inside the command that took the prompt.
    far: Option<Far>,
    /// The command that led to it, once it was set up, and the redraws counted for that command.
    /// It is still running, and ends when this pane's own shell says so.
    outer: Option<(InFlight, u64)>,
    /// What the next Block is told of what was missed before it.
    next_note: Option<String>,
    /// Something was written to the pane after the last Return.
    typed: bool,
    /// True while a full-screen program owns the screen.
    ///
    /// Output is then a stream of redraws, not a command's results, so it is
    /// counted but not stored — see `append_output`.
    alternate_screen: bool,
    /// Bytes produced while the alternate screen was active, so the Block can say
    /// what happened instead of appearing empty.
    alt_screen_bytes: u64,
    /// Trailing bytes of an escape sequence that a chunk cut in half.
    ///
    /// Held back rather than captured: if the next chunk completes a sequence we
    /// recognise, these bytes were marker and must be dropped; if it turns out to
    /// be something else, they were real output and get flushed.
    marker_carry: Vec<u8>,
    /// The last title announced for this pane, so an unchanged one stays quiet.
    ///
    /// zsh's default prompt rewrites the title before every prompt and again before
    /// every command, almost always with the same string. Unfiltered, that is an IPC
    /// message and a store write per prompt redraw saying nothing changed.
    last_title: Option<String>,
    /// What the pane can currently see, so only changes are announced.
    integration: PaneIntegration,
    /// What this prompt cycle has produced, which is how a missing mark is seen.
    ///
    /// `None` until the first `133;A`, and that is load-bearing rather than tidy: a
    /// mark is missing *since the last prompt start*, so a stream joined in the
    /// middle has no window to judge. Without it, the first `133;C` in a pane that
    /// had never sent a prompt start would be read as a prompt that lost its end
    /// mark, when what actually happened is that Tervin was not watching yet.
    cycle: Option<PromptCycle>,
    /// How many `133;A` marks this pane has seen, which is what excludes the first.
    ///
    /// The hook emits one of its own as the last line of the file it lives in, before
    /// the shell has drawn a prompt, and `precmd` emits another immediately after. The
    /// window between those two is not a prompt cycle and must not be judged as one:
    /// zsh writes its partial-line indicator into it, so a rule that looked at every
    /// window would open every healthy zsh pane with a refusal. Observed on a real
    /// zsh, which is the only way it would have been.
    prompt_marks: u32,
    /// Prompt cycles in a row that drew something and reported nothing else.
    silent_cycles: u32,
    /// Which mark this pane has been observed to stop sending, if any.
    ///
    /// Sticky, and cleared by exactly one thing: a `133;B`. Every other mark is
    /// evidence about itself and none of them is evidence about the one that did not
    /// come — which is the whole defect this field exists for. Left to
    /// [`BlockBuilder::integration_reporting`], a `133;A` one line later would take
    /// the observation back on every prompt, and the pane would flicker between two
    /// claims once per command.
    missing: Option<MissingMark>,

    /// The trigger set this pane matches against.
    ///
    /// Shared rather than owned: the set is one answer that belongs to the
    /// application, and a pane holding its own copy would go on matching a pattern the
    /// user had just deleted. Replaced whole by [`BlockBuilder::set_triggers`].
    triggers: Arc<CompiledTriggers>,
    /// The partial line, the partial escape sequence and the fire budget, per pane.
    scanner: TriggerScanner,

    spill_dir: PathBuf,
    max_spill: u64,
}

/// What a line reads as once the person's aliases are in it.
pub type ExpandAliases = Arc<dyn Fn(&str) -> String + Send + Sync>;

/// A remote machine named the way this one is recorded would be read as this one; its fully
/// qualified spelling is the same name and cannot be (#659).
pub fn remote_name(host: &str) -> String {
    if host == LOCAL_HOST {
        format!("{host}.")
    } else {
        host.to_string()
    }
}

impl BlockBuilder {
    pub fn new(
        pane_id: PaneId,
        session_id: SessionId,
        cwd: impl Into<String>,
        spill_dir: impl Into<PathBuf>,
    ) -> Self {
        let cwd = cwd.into();
        Self {
            pane_id,
            session_id,
            host: LOCAL_HOST.to_string(),
            away: None,
            unplaced: false,
            local_cwd: cwd.clone(),
            withheld: false,
            expand: None,
            unsigned_prompt: false,
            runs_in: None,
            told_runs_in: false,
            may_be_inside: false,
            clear_key: None,
            taken: None,
            names: None,
            cleared: 0,
            cwd,
            told_cwd: false,
            shell: None,
            project: None,
            git: GitContext::default(),
            thread_id: None,
            phase: Phase::Unsynced,
            pending_meta: None,
            current: None,
            far: None,
            outer: None,
            next_note: None,
            typed: false,
            alternate_screen: false,
            alt_screen_bytes: 0,
            marker_carry: Vec::new(),
            last_title: None,
            integration: PaneIntegration::Reporting {
                host: LOCAL_HOST.to_string(),
            },
            cycle: None,
            prompt_marks: 0,
            silent_cycles: 0,
            missing: None,
            // Nothing until someone hands this pane a set. A builder that matched
            // against a default would be matching against whatever the default was.
            triggers: Arc::new(CompiledTriggers::empty()),
            scanner: TriggerScanner::new(),
            spill_dir: spill_dir.into(),
            max_spill: DEFAULT_MAX_SPILL,
        }
    }

    /// Match this pane's output against a compiled trigger set.
    ///
    /// Replaceable while the pane is open, and taken by `Arc` for both halves of that:
    /// the set is compiled once for the whole application, and a pane that kept a copy
    /// of an older one would keep firing a trigger the user had deleted for as long as
    /// it stayed open. Swapping it disturbs neither the line count nor the fire budget.
    pub fn set_triggers(&mut self, triggers: Arc<CompiledTriggers>) {
        self.triggers = triggers;
    }

    /// The pane was opened to run a command rather than to run a shell.
    ///
    /// `ssh build-server` typed at a prompt and a pane *launched* as `ssh
    /// build-server` are the same handoff seen from two places, and only the first
    /// has a local shell to bracket it. [`BlockBuilder::start_command`] is the other
    /// way into [`PaneIntegration::Entered`], and it runs on a `133;C` mark — which a
    /// pane opened on `ssh` never sees, because nothing local is running. Without
    /// this, the app's own connect path is the one place a pane can never say Blocks
    /// have stopped forming, which is exactly where it is most often true.
    ///
    /// Assigned rather than announced. The constructor's initial state is not
    /// announced either, and nothing has been observed yet: the first event this pane
    /// sends is the promotion to [`PaneIntegration::Unreported`], which is the first
    /// thing here that bytes have backed. A far side that already has the hook sends
    /// a mark instead, and `Entered` is replaced without ever having been shown.
    pub fn set_launch_command(&mut self, argv: &[String]) {
        if let Some(env) = nested::classify_argv(argv) {
            let command = argv.join(" ");
            self.far = Some(Far::new(env.clone(), command.clone(), self.typed));
            self.integration = PaneIntegration::Entered { env, command };
        }
    }

    /// The pane holds a shell that was running before Tervin saw it, in `inside`: a tmux. Its
    /// `shell` is what that names, if a shell, and the rest is [`Far::found`]'s.
    ///
    /// Said at once and not on the next output: that no mark came with its screen was observed.
    pub fn set_found_inside(
        &mut self,
        inside: &str,
        shell: Option<String>,
        line: &[u8],
        reading: bool,
    ) {
        let env = NestedEnvironment {
            kind: NestedKind::Subshell,
            target: None,
            shell,
        };
        let command = inside.to_string();
        self.far = Some(Far::new(env.clone(), command.clone(), false).found(line, reading));
        self.integration = PaneIntegration::Unreported { env, command };
    }

    pub fn integration(&self) -> &PaneIntegration {
        &self.integration
    }

    /// The next Block carries `note`.
    pub fn note_next(&mut self, note: impl Into<String>) {
        self.next_note = Some(note.into());
    }

    /// Nothing more of this pane will be seen, though it may run on. An open Block closes with no
    /// status and no duration, and with `note`.
    pub fn lose_sight(&mut self, note: &str) -> Vec<BlockEvent> {
        let open = self.current.as_mut().into_iter();
        for flight in open.chain(self.outer.as_mut().map(|(flight, _)| flight)) {
            let before = flight.block.note.take();
            flight.block.note = Some(match before {
                Some(before) => format!("{before} {note}"),
                None => note.to_string(),
            });
        }
        // The command's own end was not seen, even where it was `exit`.
        let mut events = self.on_session_end(None);
        for event in &mut events {
            if let BlockEvent::Finished(block) | BlockEvent::FarFinished(block) = event {
                block.duration_ms = None;
            }
        }
        events
    }

    /// `data` is about to be written to the pane, by whoever.
    pub fn written(&mut self, data: &[u8]) {
        self.typed = far::typed_after(self.typed, data);
        if let Some(far) = &mut self.far {
            far.written(data);
        }
    }

    /// The shell inside this pane's own, if its prompt is waiting for the line that sets it up.
    pub fn may_set_up(&self) -> Result<&NestedEnvironment, FarRefusal> {
        let far = self.far.as_ref().ok_or(FarRefusal::NotOffered)?;
        far.may_set_up().map(|()| &far.env)
    }

    /// The command that took the prompt.
    pub fn far_command(&self) -> Option<&str> {
        self.far.as_ref().map(|far| far.command.as_str())
    }

    /// What kind of shell took the prompt.
    pub fn far_kind(&self) -> Option<crate::NestedKind> {
        self.far.as_ref().map(|far| far.env.kind)
    }

    /// The person is being shown the line with `token`.
    pub fn offer_far(&mut self, token: String) {
        if let Some(far) = &mut self.far {
            far.offered = Some(token);
        }
    }

    /// The token of the line the person was shown, which one press spends.
    pub fn take_far_offer(&mut self) -> Option<String> {
        self.far.as_mut()?.offered.take()
    }

    /// Read marks that carry `token` from here on, if the first comes `within` this: the line that
    /// makes them is about to be sent.
    pub fn expect_far(&mut self, token: &str, within: std::time::Duration) {
        if let Some(far) = &mut self.far {
            far.expect(token.to_string(), within);
        }
    }

    /// What became of the line sent with `token`.
    pub fn far_answer(&self, token: &str) -> FarAnswer {
        match &self.far {
            Some(far) => far.answer(token),
            None => FarAnswer::Gone,
        }
    }

    /// The key that asks a set-up shell what completes its line is about to be sent (#1033).
    pub fn ask_far(&mut self) -> Result<(), FarRefusal> {
        self.far.as_mut().ok_or(FarRefusal::NotSetUp)?.ask()
    }

    /// It was not sent.
    pub fn far_not_asked(&mut self) {
        if let Some(far) = &mut self.far {
            far.not_asked();
        }
    }

    /// What that shell answered, or `None` while it has not.
    pub fn far_offered(&self) -> Result<Option<&FarOffered>, FarRefusal> {
        self.far
            .as_ref()
            .ok_or(FarRefusal::NotSetUp)?
            .offered_names()
    }

    /// Whether `rest` is the rest of a word it offered for the line as it stands.
    pub fn may_fill_far(&self, rest: &str) -> Result<(), FarRefusal> {
        self.far
            .as_ref()
            .ok_or(FarRefusal::NotSetUp)?
            .may_fill(rest)
    }

    /// [`Self::consume`], and the prompt marks in `chunk` that it believed of a set-up shell, as
    /// they were written after `133;`: see [`PtyChunk::signed_marks`]. In one call, because a line
    /// that was given up between the two would leave the window with a start and no card for it.
    pub fn consume_with_marks(&mut self, chunk: &PtyChunk) -> (Vec<String>, Vec<BlockEvent>) {
        if let Some(far) = &mut self.far {
            far.expire();
        }
        (self.far_marks(chunk), self.read_chunk(chunk))
    }

    /// Whether a set-up line was sent, so the marks have to be known before the bytes are drawn.
    pub fn may_believe_far(&self) -> bool {
        self.far
            .as_ref()
            .is_some_and(|far| far.answered().is_some())
    }

    fn far_marks(&self, chunk: &PtyChunk) -> Vec<String> {
        let Some(mut answered) = self.far.as_ref().and_then(Far::answered) else {
            return Vec::new();
        };
        let mut marks = Vec::new();
        for sig in &chunk.signals {
            // This pane's own shell is back.
            if self.is_its_own(&sig.signal) {
                break;
            }
            let Some(sequence) = self.unsigned(chunk, sig) else {
                continue;
            };
            // Only what `consume` can read: the window goes by the first character, and one start
            // it counted and the builder did not would put every later card on the wrong rows.
            let signed = self.far.as_ref().and_then(|far| far.signed(&sequence));
            let Some(mark) = signed
                .filter(|payload| payload.starts_with("133;"))
                .and_then(far::parse_mark)
            else {
                continue;
            };
            answered |= mark == FarMark::PromptStart;
            if answered {
                let whole = String::from_utf8_lossy(&sequence);
                let whole = whole.trim_start_matches("\u{1b}]133;");
                marks.push(
                    whole
                        .trim_end_matches(['\u{7}', '\\', '\u{1b}'])
                        .to_string(),
                );
            }
        }
        marks
    }

    /// The whole of an unsigned mark, with the head an earlier chunk held.
    fn unsigned(&self, chunk: &PtyChunk, sig: &PositionedSignal) -> Option<Vec<u8>> {
        if !matches!(sig.signal, ShellSignal::UnsignedMark { .. }) {
            return None;
        }
        let end = sig.end.min(chunk.bytes.len());
        Some(match sig.start {
            Some(start) => chunk.bytes.get(start..end)?.to_vec(),
            None => [&self.marker_carry, &chunk.bytes[..end]].concat(),
        })
    }

    /// The command this pane was opened to run, read for whether it reaches another machine.
    ///
    /// Apart from [`BlockBuilder::set_launch_command`], which is about whether Blocks form and
    /// is not asked of a pane whose shell loads the hook.
    pub fn set_launch_place(&mut self, argv: &[String]) {
        self.unplaced |= nested::argv_may_reach_another_host(argv);
    }

    /// The pane was already running when this builder was made, so what is in it was not seen.
    pub fn set_place_unseen(&mut self) {
        self.unplaced = true;
    }

    pub fn set_expand(&mut self, expand: ExpandAliases) {
        self.expand = Some(expand);
    }

    /// Attribute Blocks from this pane to an agent Thread.
    pub fn set_thread(&mut self, thread_id: Option<ThreadId>) {
        self.thread_id = thread_id;
    }

    /// Update cached Git context, resolved off the prompt path by `git-service`.
    pub fn set_git(&mut self, git: GitContext) {
        self.git = git;
    }

    pub fn set_project(&mut self, project: Option<String>) {
        self.project = project;
    }

    /// The host a line written now would reach: the one last reported, `local` for this
    /// machine, and empty where Tervin cannot tell, as in a Block with no host recorded.
    ///
    /// Empty is never this machine for anything that allows, and never a name to show.
    pub fn host(&self) -> &str {
        match &self.away {
            Some(away) => away,
            None if self.unplaced => "",
            None => &self.host,
        }
    }

    /// Where a line written now stands: this shell's own last directory while [`Self::host`] is
    /// empty, and the last one reported otherwise.
    pub fn cwd(&self) -> &str {
        if self.host().is_empty() {
            &self.local_cwd
        } else {
            &self.cwd
        }
    }

    /// The shell this pane last ran a command in, by the name its hook gives, or `None` before one.
    pub fn shell(&self) -> Option<&str> {
        self.shell.as_deref()
    }

    /// What this pane's own shell said its programs run in, at its last prompt (#1010).
    ///
    /// `None` while another shell or another machine has the prompt, or may have: the answer is this
    /// shell's and says nothing of that one, which reports none.
    pub fn runs_in(&self) -> Option<&RunsIn> {
        let its_own = matches!(
            self.integration,
            PaneIntegration::Reporting { .. } | PaneIntegration::Partial { .. }
        );
        // Named by the line, or seen by the prompt it draws where the line did not say.
        let inside = self.current.is_some() && (self.may_be_inside || self.unsigned_prompt);
        let unseen = self
            .cycle
            .is_some_and(|cycle| cycle.entered && !cycle.executed);
        self.runs_in.as_ref().filter(|said| {
            its_own && !inside && self.host() == LOCAL_HOST && !(said.late && unseen)
        })
    }

    /// Which key empties this shell's line, as its hook said at the last prompt, and how many
    /// times the shell has answered at this prompt that one did (#936).
    pub fn line_clearing(&self) -> (Option<&str>, u64) {
        (self.clear_key.as_deref(), self.cleared)
    }

    /// The shell's last answer to a command Tervin gave it to run: `ran.` or `refused.`, and the
    /// token the command was sent with (#942). Kept past the prompt after it, which a fast command
    /// is back at before anybody asks.
    pub fn line_taken(&self) -> Option<&str> {
        self.taken.as_deref()
    }

    /// The aliases and functions the pane's own shell last said it has, as its whole signed
    /// `7373;aliases=` mark (#1043). `None` where it never said.
    pub fn names(&self) -> Option<std::sync::Arc<str>> {
        self.names.clone()
    }

    /// A Return is about to be written to the pane, by whoever. See [`Self::standing`].
    ///
    /// shortcut: one typed ahead, before the prompt that reads it is drawn, is not counted;
    /// it needs a continuation prompt marked by the shell hooks.
    pub fn return_written(&mut self) {
        if let Some(cycle) = &mut self.cycle {
            cycle.entered = true;
        }
    }

    /// The host and directory a line written now would run in: the ones this pane's own shell
    /// reported on the way to the prompt it is at, with no command seen since (#920).
    ///
    /// `None` while a command runs, which can move the shell; between a command's end and the
    /// prompt after it, because the directory is reported there and later than the end; at a
    /// prompt that came without a report, as PowerShell's does outside the filesystem; and where
    /// another machine's unsigned report is the last word. `None` too after a Return that has
    /// brought neither a command nor another prompt: the shell is asking for the rest of an
    /// unfinished line, and would run what comes next joined to it (#936).
    pub fn standing(&self) -> Option<(&str, &str)> {
        let at_a_prompt = !self.unplaced
            && self.phase == Phase::AtPrompt
            && self.current.is_none()
            && self.away.is_none()
            && self
                .cycle
                .is_some_and(|cycle| cycle.placed && !cycle.executed && !cycle.entered);
        at_a_prompt.then_some((&self.host, &self.cwd))
    }

    /// True once shell integration has been observed on this pane.
    pub fn is_synced(&self) -> bool {
        self.phase != Phase::Unsynced
    }

    /// True when this pane's own shell has marked a prompt and is still marking them, which
    /// is what "nothing running" can be read from. Unlike [`Self::is_synced`], an OSC 7
    /// directory report alone does not make it true: plenty of shells that never mark a
    /// command announce their directory.
    pub fn reports_commands(&self) -> bool {
        self.prompt_marks > 0 && matches!(self.integration, PaneIntegration::Reporting { .. })
    }

    pub fn open_block_id(&self) -> Option<BlockId> {
        let outer = self.outer.as_ref().map(|(flight, _)| flight);
        outer.or(self.current.as_ref()).map(|f| f.block.id.clone())
    }

    /// The command that runs now, as the innermost shell that reports one names it. Unlike
    /// [`Self::open_block_id`], never the one that led to a shell which has the prompt.
    pub fn command_id(&self) -> Option<BlockId> {
        self.current.as_ref().map(|f| f.block.id.clone())
    }

    /// Consume one coalesced chunk of terminal output.
    pub fn consume(&mut self, chunk: &PtyChunk) -> Vec<BlockEvent> {
        self.consume_with_marks(chunk).1
    }

    fn read_chunk(&mut self, chunk: &PtyChunk) -> Vec<BlockEvent> {
        let mut events = Vec::new();
        let len = chunk.bytes.len();
        let mut cursor = 0usize;
        // The chunk carries the state at its end, which is what the next chunk
        // will be governed by. Mid-chunk transitions are handled by the offsets
        // below.
        self.alternate_screen = chunk.alternate_screen;
        let mut said = chunk.signed_marks.iter().rev();
        if let Some(names) = said.find(|mark| mark.starts_with("7373;aliases=")) {
            self.names = Some(names.as_str().into());
        }
        // Where what the shell inside this pane's own printed begins.
        let mut far_from = 0;

        for sig in &chunk.signals {
            // Before the carried head of it is dropped below.
            let unsigned = self.unsigned(chunk, sig);
            match sig.start {
                Some(start) => {
                    // This marker began inside this chunk, so anything carried
                    // from the previous chunk completed as a sequence we do not
                    // consume: those bytes were output after all.
                    self.flush_carry(&mut events);
                    let boundary = start.max(cursor).min(len);
                    if boundary > cursor {
                        self.append_output(&chunk.bytes[cursor..boundary], &mut events);
                    }
                }
                None => {
                    // The marker began in an earlier chunk; the carried bytes are
                    // its head and must not be captured.
                    //
                    // Nothing is dropped by advancing the cursor past it, and that
                    // rests on a guarantee from the pump rather than on luck: a
                    // sequence open at the start of a chunk is the first thing in
                    // that chunk that can end, so `cursor` is still 0 here. When
                    // the head is inside these bytes — a marker split across two
                    // reads of one chunk — the pump reports it as `Some` instead,
                    // and the arm above cuts at it. Before it did, this line was
                    // discarding every byte between the cursor and the marker,
                    // which is a command's own output going missing with nothing
                    // said.
                    self.marker_carry.clear();
                }
            }
            cursor = sig.end.min(len);
            if unsigned.is_some_and(|mark| self.read_far(&mark, &mut events)) {
                continue;
            }
            if self.is_its_own(&sig.signal) {
                self.leave_far(&mut events);
                far_from = cursor;
            }
            self.handle_signal(&sig.signal, &mut events);
        }

        // Split the tail on whether it ends mid-sequence.
        match chunk.pending_marker {
            PendingMarker::StartedAt(start) if start >= cursor => {
                self.flush_carry(&mut events);
                if start > cursor {
                    self.append_output(&chunk.bytes[cursor..start], &mut events);
                }
                self.marker_carry.extend_from_slice(&chunk.bytes[start..]);
            }
            PendingMarker::Earlier => {
                // The whole remaining tail continues a sequence already open.
                self.marker_carry.extend_from_slice(&chunk.bytes[cursor..]);
            }
            _ => {
                self.flush_carry(&mut events);
                if cursor < len {
                    self.append_output(&chunk.bytes[cursor..], &mut events);
                }
            }
        }

        if let Some(far) = &mut self.far {
            let paste = chunk
                .mode_changes
                .iter()
                .filter(|change| {
                    change.mode == PrivateMode::BracketedPaste && change.end_offset > far_from
                })
                .map(|change| change.enabled);
            far.printed(&chunk.bytes[far_from..], paste, chunk.alternate_screen);
        }

        // Every time it is said, though the words are the same: the file it names can have changed.
        let said = chunk
            .signals
            .iter()
            .any(|s| matches!(&s.signal, ShellSignal::Meta { meta } if meta.runs_in.is_some()));
        let answers = self.runs_in().is_some();
        if std::mem::replace(&mut self.told_runs_in, answers) != answers || said {
            events.push(BlockEvent::RunsIn {
                pane_id: self.pane_id.clone(),
            });
        }

        events
    }

    /// Whether `signal` is a mark this pane's own shell signed at a prompt or for a command.
    ///
    /// Not the first prompt start: the hook writes that one as it loads, and a startup file after
    /// it can still `ssh`.
    fn is_its_own(&self, signal: &ShellSignal) -> bool {
        match signal {
            ShellSignal::PromptStart => self.prompt_marks > 0,
            ShellSignal::PromptEnd
            | ShellSignal::CommandExecuted
            | ShellSignal::CommandFinished { .. } => true,
            _ => false,
        }
    }

    /// The shell inside this pane's own is over: the pane's own shell spoke, or the pane ended.
    fn leave_far(&mut self, events: &mut Vec<BlockEvent>) {
        // That shell never said how its last command ended.
        if self.current.as_ref().is_some_and(|flight| flight.far) {
            self.finish_command(None, events);
        }
        self.far = None;
        if let Some((flight, redrawn)) = self.outer.take() {
            // Its last partial line was the far shell's, and no line of this command's.
            self.flush_triggers(events);
            self.current = Some(flight);
            self.alt_screen_bytes = redrawn;
        }
    }

    /// Read `sequence` as a mark of the set-up shell, and say whether it was one.
    fn read_far(&mut self, sequence: &[u8], events: &mut Vec<BlockEvent>) -> bool {
        let Some(far) = &mut self.far else {
            return false;
        };
        let Some(payload) = far.signed(sequence).map(String::from) else {
            return false;
        };
        let was_answered = far.answered() == Some(true);
        let Some(mark) = far.read(&payload) else {
            return true;
        };
        let state = PaneIntegration::SetUp {
            env: far.env.clone(),
            command: far.command.clone(),
        };
        match mark {
            FarMark::PromptStart => {
                if !was_answered {
                    self.flush_triggers(events);
                    if let Some(mut flight) = self.current.take() {
                        flight.block.note = Some(HANDED_OVER.to_string());
                        self.outer = Some((flight, std::mem::take(&mut self.alt_screen_bytes)));
                    }
                }
                self.finish_command(None, events);
                self.set_integration(state, events);
            }
            FarMark::Executed => self.start_far(events),
            FarMark::Finished(exit_code) => self.finish_command(exit_code, events),
            FarMark::PromptEnd
            | FarMark::Command(_)
            | FarMark::Again(_)
            | FarMark::Asks
            | FarMark::Offered(_) => {}
        }
        true
    }

    /// Open a Block for what the set-up shell says it is about to run.
    ///
    /// Nothing this machine knows of the pane goes on it, and nothing about the pane changes:
    /// where it stands, what it may be asked and what its own shell said are as they were.
    fn start_far(&mut self, events: &mut Vec<BlockEvent>) {
        self.finish_command(None, events);
        let Some(far) = &mut self.far else { return };
        let command = far.pending.take().unwrap_or_default();
        let mut note = format!(
            "Reported by the shell inside `{}`. Tervin cannot check what it says.",
            far.command
        );
        if command.is_empty() {
            note.push_str(" It did not say which command this was.");
        }
        let mut block = Block::new(
            self.pane_id.clone(),
            self.session_id.clone(),
            command,
            // No directory is told, and none of this machine's is where it ran.
            String::new(),
            far::host_name(&far.env),
        );
        block.note = Some(note);
        events.push(BlockEvent::FarStarted(block.clone()));
        self.current = Some(InFlight::new(block, true));
    }

    /// Emit carried bytes as ordinary output, having learned they were not part
    /// of a marker Tervin consumes.
    fn flush_carry(&mut self, events: &mut Vec<BlockEvent>) {
        if self.marker_carry.is_empty() {
            return;
        }
        let carried = std::mem::take(&mut self.marker_carry);
        self.append_output(&carried, events);
    }

    /// The pane's process exited. Close any open Block rather than leaving it
    /// running forever.
    ///
    /// `exit_code` is the shell's. The open command's own end was not seen, so its Block closes
    /// with no status, unless the command was the shell's own end.
    pub fn on_session_end(&mut self, exit_code: Option<i32>) -> Vec<BlockEvent> {
        let mut events = Vec::new();
        // A pane that never opened a Block — one launched as `ssh host` — reaches the
        // end of its output here and nowhere else, so this is the only chance its last
        // line has to be matched. Harmless when a Block is open: `finish_command`
        // flushes too, and the second flush finds an empty buffer.
        self.flush_triggers(&mut events);
        self.leave_far(&mut events);
        if let Some(flight) = &self.current {
            let exit_code = exit_code.filter(|_| ends_the_shell(&flight.block.command));
            self.finish_command(exit_code, &mut events);
        }
        self.phase = Phase::Unsynced;
        events
    }

    fn handle_signal(&mut self, signal: &ShellSignal, events: &mut Vec<BlockEvent>) {
        // Signed, so written by the shell Tervin started here.
        let its_own = self.is_its_own(signal);
        if its_own && std::mem::take(&mut self.unplaced) && std::mem::take(&mut self.withheld) {
            // The report withheld below, now known to be this shell's.
            self.local_cwd.clone_from(&self.cwd);
            events.push(BlockEvent::CwdChanged {
                pane_id: self.pane_id.clone(),
                cwd: self.cwd.clone(),
                host: None,
            });
        }
        match signal {
            ShellSignal::PromptStart => {
                self.unsigned_prompt = false;
                // A prompt while a command is open means we missed the completion
                // mark; close it as Unknown rather than leaving it running.
                if self.current.is_some() {
                    self.finish_command(None, events);
                }
                self.phase = Phase::AtPrompt;
                // A whole prompt cycle in which the shell drew something and then
                // reported neither the end of its prompt nor a command. That is a
                // shell whose only surviving mark is this one — and this one is the
                // one that used to be taken as proof of all four.
                //
                // The first window is never judged: it is opened by the mark the hook
                // emits at load and closed by `precmd`'s, with no prompt drawn between
                // them. See `prompt_marks`, and `SILENT_CYCLES_BEFORE_BLIND` for why
                // one silent cycle after that is still not enough.
                if let Some(cycle) = self.cycle.filter(|_| self.prompt_marks > 1) {
                    if cycle.printed && !cycle.ended && !cycle.executed {
                        self.silent_cycles = self.silent_cycles.saturating_add(1);
                        if self.silent_cycles >= SILENT_CYCLES_BEFORE_BLIND {
                            self.missing = Some(MissingMark::CommandBoundary);
                        }
                    } else {
                        self.silent_cycles = 0;
                    }
                }
                self.prompt_marks = self.prompt_marks.saturating_add(1);
                self.cleared = 0;
                self.cycle = Some(PromptCycle {
                    placed: std::mem::take(&mut self.told_cwd),
                    ..Default::default()
                });
                // The way back from a nested shell, and the one a person actually
                // types: `exit` ends the far side, the outer shell draws its prompt,
                // and this is the mark it draws it with.
                self.integration_reporting(events);
            }

            ShellSignal::PromptEnd => {
                self.phase = Phase::AtPrompt;
                if let Some(cycle) = &mut self.cycle {
                    cycle.ended = true;
                }
                // The one mark that refutes a missing mark, and the only thing that
                // clears the observation. Withdrawn here rather than on a timer or on
                // a state that merely looked ambiguous: the prompt sent its end mark,
                // so the reason the pane was giving no longer holds.
                self.missing = None;
                self.integration_reporting(events);
            }

            ShellSignal::CommandExecuted => {
                self.unsigned_prompt = false;
                self.told_cwd = false;
                if let Some(cycle) = self.cycle {
                    // A prompt was drawn and a command started after it with no end
                    // mark between the two. Blocks still form — this signal is what
                    // opens one — so the loss is the placement of them, not the
                    // record. Assigned before `start_command`, which announces the
                    // state this decides.
                    if cycle.printed && !cycle.ended {
                        self.missing = Some(MissingMark::PromptEnd);
                    }
                }
                if let Some(cycle) = &mut self.cycle {
                    cycle.executed = true;
                }
                self.start_command(events);
            }

            ShellSignal::CommandFinished { exit_code } => {
                if self.current.is_some() {
                    self.finish_command(*exit_code, events);
                }
                self.phase = Phase::AtPrompt;
                // The command that held the prompt has ended and something reported
                // its status, which is the same evidence a prompt mark carries.
                self.integration_reporting(events);
            }

            ShellSignal::Cwd { host, path } => {
                self.cwd = path.clone();
                self.told_cwd = true;
                // Assigned on every OSC 7, including the ones naming no remote host.
                // `None` means this machine — `remote_host` returns it for the local
                // hostname and for `localhost` — and reading that as "unchanged" left a
                // pane stuck on the last host it had ever visited for the rest of its
                // life. That was cosmetic while the host only decorated a finished Block.
                // It stopped being cosmetic when a clipboard grant started being keyed to
                // it: `exit` from an SSH session, and a local script's OSC 52 write was
                // covered by a decision the user made about a build server, and announced
                // as having come from one.
                let named = host.as_deref().map(remote_name);
                if self.unplaced {
                    // No mark of this pane's own shell since it went, so this is not its report:
                    // a name is taken, and `localhost` is not this machine.
                    if let Some(name) = &named {
                        self.host.clone_from(name);
                    }
                    self.withheld = named.is_none();
                    self.away = named;
                } else {
                    if named.is_none() {
                        self.local_cwd.clone_from(path);
                    }
                    self.host = named.unwrap_or_else(|| LOCAL_HOST.to_string());
                    self.away = None;
                }
                if self.phase == Phase::Unsynced {
                    self.phase = Phase::AtPrompt;
                }
                // Not said of a pane Tervin cannot place: no host here reads as this machine's
                // directory.
                if !self.unplaced || host.is_some() {
                    events.push(BlockEvent::CwdChanged {
                        pane_id: self.pane_id.clone(),
                        cwd: path.clone(),
                        host: host.clone(),
                    });
                }
                // Deliberately no integration transition here, in either direction.
                // OSC 7 is not a 133 mark: plenty of shells that will never produce a
                // Block announce their directory, and reading that as integration is
                // the configuration-shaped claim the honesty rule refuses. The host a
                // pane reports *for* is refreshed by the next mark instead, which in
                // the hook's own precmd is the very next sequence in the stream.
            }

            ShellSignal::Away { host, path } => {
                self.away = Some(remote_name(host));
                events.push(BlockEvent::CwdChanged {
                    pane_id: self.pane_id.clone(),
                    cwd: path.clone(),
                    host: Some(host.clone()),
                });
            }

            ShellSignal::UnsignedMark { prompt_start: true } => self.unsigned_prompt = true,

            ShellSignal::UnsignedMark {
                prompt_start: false,
            } => {
                // Both halves of a prompt, and not one mark: fish 4 writes marks of its own
                // beside the signed ones, and a pane that is reporting must not say it is not.
                let elsewhere = matches!(
                    self.integration,
                    PaneIntegration::Entered { .. } | PaneIntegration::Unreported { .. }
                );
                let set_up = matches!(self.integration, PaneIntegration::SetUp { .. });
                if self.unsigned_prompt
                    && !set_up
                    && (elsewhere || (self.prompt_marks == 0 && self.current.is_none()))
                {
                    self.set_integration(PaneIntegration::Unsigned, events);
                }
            }

            ShellSignal::SecretPrinted => {
                // No mark counts from here on, so an `ssh` typed next would not be seen.
                self.unplaced = true;
                self.away = None;
                self.set_integration(PaneIntegration::SecretPrinted, events);
            }

            ShellSignal::Meta { meta } => {
                match meta.clear.as_deref() {
                    Some("done") => self.cleared += 1,
                    Some(answer) if answer.contains('.') => self.taken = Some(answer.to_string()),
                    Some(key) => self.clear_key = Some(key.to_string()),
                    None => {}
                }
                if let Some(runs_in) = &meta.runs_in {
                    self.runs_in = Some(runs_in.clone());
                }
                if let Some(shell) = &meta.shell {
                    self.shell = Some(shell.clone());
                }
                if let Some(branch) = &meta.git_branch {
                    self.git.branch = Some(branch.clone());
                }
                if let Some(dirty) = meta.git_dirty {
                    self.git.dirty = Some(dirty);
                }
                // Merge rather than replace: the command arrives in one OSC and
                // git context may arrive in another.
                match &mut self.pending_meta {
                    Some(existing) => {
                        if meta.command.is_some() {
                            existing.command = meta.command.clone();
                        }
                        if meta.duration_ms.is_some() {
                            existing.duration_ms = meta.duration_ms;
                        }
                        if meta.exit_code.is_some() {
                            existing.exit_code = meta.exit_code;
                        }
                    }
                    None => self.pending_meta = Some(meta.clone()),
                }
                if self.phase == Phase::Unsynced {
                    self.phase = Phase::AtPrompt;
                }
            }

            ShellSignal::ClipboardWriteRequested { selection, bytes } => {
                events.push(BlockEvent::ClipboardRequested {
                    pane_id: self.pane_id.clone(),
                    // [`Self::host`], empty where Tervin cannot tell — so the answer is remembered about the machine the
                    // program is actually running on rather than about the pane, which
                    // travels somewhere else the moment someone types `ssh`.
                    host: self.host().to_string(),
                    selection: selection.clone(),
                    bytes: bytes.clone(),
                });
            }

            ShellSignal::ClipboardReadRequested { selection } => {
                events.push(BlockEvent::ClipboardReadRequested {
                    pane_id: self.pane_id.clone(),
                    block_id: self.command_id(),
                    host: self.host().to_string(),
                    selection: selection.clone(),
                });
            }

            ShellSignal::AgentActivity { activity } => {
                // Deliberately does not touch Block state. An agent's TUI runs as
                // one long-lived command, and treating a prompt as a command
                // boundary would chop that Block into fragments while the agent is
                // still running.
                events.push(BlockEvent::AgentActivity {
                    pane_id: self.pane_id.clone(),
                    activity: activity.clone(),
                });
            }

            ShellSignal::Notification { title, body } => {
                events.push(BlockEvent::NotificationRequested {
                    pane_id: self.pane_id.clone(),
                    title: title.clone(),
                    body: body.clone(),
                });
            }

            ShellSignal::Title { title } => {
                // Deliberately does not touch Block state: a title says what the
                // program calls itself, not that anything ran. It is forwarded rather
                // than dropped because the pane's tab is the only place a terminal
                // title has ever been shown, and nothing else in the pipeline sees it.
                let title: String = title.chars().take(MAX_TITLE_CHARS).collect();
                if self.last_title.as_deref() != Some(title.as_str()) {
                    self.last_title = Some(title.clone());
                    events.push(BlockEvent::TitleChanged {
                        pane_id: self.pane_id.clone(),
                        title,
                    });
                }
            }

            // A hyperlink is an attribute of the text being drawn. The renderer has
            // already applied it by the time this arrives, and a Block has nothing to
            // add to it.
            ShellSignal::Hyperlink { .. } => {}

            // Progress is read off the chunk by the host, deliberately not through
            // here: this consume path pauses on the alternate screen, and a TUI
            // installer at 42% is exactly who reports progress. A Block records what
            // ran and what came of it; a percentage mid-flight is current state, not
            // record.
            ShellSignal::Progress { .. } => {}

            // A program's status is read off the chunk by the host for the reason
            // progress is: this path pauses on the alternate screen, and a
            // full-screen agent is exactly who reports one. It is the program's
            // claim about now, so it makes no event and changes no Block.
            ShellSignal::ProgramStatus { .. } => {}
        }
    }

    /// Announce what the pane can see, and only when it is different.
    fn set_integration(&mut self, next: PaneIntegration, events: &mut Vec<BlockEvent>) {
        if self.integration == next {
            return;
        }
        self.integration = next.clone();
        events.push(BlockEvent::IntegrationChanged {
            pane_id: self.pane_id.clone(),
            state: next,
        });
    }

    /// A 133 mark arrived, so whatever sent it is reporting prompt boundaries.
    ///
    /// This is the whole return path, and it covers more than leaving an SSH
    /// session: the far side of a hop may already have the hook, in which case its
    /// first mark says so and no guess about the command line survives.
    ///
    /// It is also where a mark already observed missing stops being overwritten. A
    /// `133;A` says a prompt started; it says nothing about the `133;B` that did not
    /// follow the last one, and reading it as a clean bill of health is precisely how
    /// a pane went on claiming to record every line with the well empty.
    fn integration_reporting(&mut self, events: &mut Vec<BlockEvent>) {
        let host = self.host.clone();
        let next = match self.missing {
            Some(missing) => PaneIntegration::Partial { missing, host },
            None => PaneIntegration::Reporting { host },
        };
        self.set_integration(next, events);
    }

    /// Turn the hypothesis in `Entered` into the observation in `Unreported`.
    ///
    /// A discriminant test in the common case, because this sits on the output
    /// path: every captured chunk of every command passes through it.
    fn confirm_unreported(&mut self, events: &mut Vec<BlockEvent>) {
        let PaneIntegration::Entered { env, command } = &self.integration else {
            return;
        };
        let confirmed = PaneIntegration::Unreported {
            env: env.clone(),
            command: command.clone(),
        };
        self.set_integration(confirmed, events);
    }

    fn start_command(&mut self, events: &mut Vec<BlockEvent>) {
        // A second execute mark without a completion mark: close the previous.
        if self.current.is_some() {
            self.finish_command(None, events);
        }

        let meta = self.pending_meta.take().unwrap_or_default();
        let command = meta.command.unwrap_or_default();

        // Read before the Block takes the text: the command line is the only thing
        // that states a handoff, because entering SSH or a container shell produces
        // no marker of its own. `None` is the ordinary case and says nothing about
        // the pane — the mark that opened this Block already did, which is why the
        // other arm returns to `Reporting` rather than staying silent.
        // A line whose text did not arrive, one too long for its mark, says nothing of where it
        // goes.
        self.unplaced = command.is_empty()
            || match &self.expand {
                Some(expand) => nested::may_reach_another_host(&expand(&command)),
                None => nested::may_reach_another_host(&command),
            };
        self.may_be_inside = command.is_empty()
            || match &self.expand {
                Some(expand) => nested::may_start_a_shell(&expand(&command)),
                None => nested::may_start_a_shell(&command),
            };
        let entered = nested::classify(&command).map(|env| {
            self.far = Some(Far::new(env.clone(), command.clone(), self.typed));
            PaneIntegration::Entered {
                env,
                command: command.clone(),
            }
        });

        let mut block = Block::new(
            self.pane_id.clone(),
            self.session_id.clone(),
            command,
            self.cwd.clone(),
            self.host.clone(),
        );
        block.shell = self.shell.clone();
        block.project = self.project.clone();
        block.git = self.git.clone();
        block.thread_id = self.thread_id.clone();
        block.note = self.next_note.take();

        // This Block's output starts here, and so does the only line numbering a hit
        // can be reported against — see [`TriggerScanner::restart_lines`].
        self.scanner.restart_lines();
        self.phase = Phase::Executing;
        events.push(BlockEvent::Started(block.clone()));
        self.current = Some(InFlight::new(block, false));

        match entered {
            Some(state) => self.set_integration(state, events),
            None => self.integration_reporting(events),
        }
    }

    fn append_output(&mut self, bytes: &[u8], events: &mut Vec<BlockEvent>) {
        if bytes.is_empty() {
            return;
        }
        // A full-screen program (vim, less, htop) repaints the whole screen
        // continuously. Storing that would fill a Block with cursor movement and
        // bury whatever the command actually produced, so it is counted and
        // summarised instead. The renderer still receives every byte.
        if self.alternate_screen {
            if self.current.is_some() {
                self.alt_screen_bytes += bytes.len() as u64;
            }
            return;
        }

        // Something was drawn in this prompt cycle. Recorded after the alternate-screen
        // return above, for that return's own reason: a full-screen program repaints
        // rather than prints, and no prompt is being drawn while it holds the grid.
        if let Some(cycle) = &mut self.cycle {
            cycle.printed = true;
        }

        // Bytes came back from inside the command that took the prompt, and no mark
        // came with them. That is the observation `Entered` was waiting for, and it
        // is why nothing here runs on a clock: promotion is driven by the pane
        // producing output, so it happens exactly as fast as the far side does.
        //
        // Deliberately after the alternate-screen return above. A full-screen
        // program repainting says nothing about who owns the prompt, and the state
        // being described is the prompt's.
        //
        // Deliberately *before* the "is a Block open" return below, which it used to
        // sit after. A pane opened as `ssh build-server` — `set_launch_command` — has
        // no open Block and never will have one, because nothing local brackets
        // anything there; requiring one meant the app's own connect path could not
        // reach `Unreported` at all.
        self.confirm_unreported(events);
        if let Some(far) = &mut self.far {
            far.echoed(bytes);
        }

        // Triggers, matched against the same marker-free span the Block captures.
        //
        // Here rather than in the PTY pump because this is the one place that already
        // receives output with Tervin's own OSC sequences split out of it — so a
        // pattern cannot match a `133;C` the user never saw, and cannot be written to
        // depend on one.
        //
        // Deliberately *after* the alternate-screen return above. A full-screen program
        // repaints with cursor movement rather than producing output, so a pattern
        // evaluated against it would match whatever the redraw happened to leave on a
        // line; capture stops there for the same reason.
        //
        // Deliberately *before* the "is a Block open" return below. A pane opened as
        // `ssh build-server`, and every pane in `PaneIntegration::Unreported`, never
        // opens a Block at all — and a trigger on a remote build's errors is exactly
        // the case with nothing else watching it.
        self.match_triggers(bytes, events);

        // Outside a command there is nothing to capture: prompts, and the shell's
        // own redraws, are not Block content.
        let Some(flight) = self.current.as_mut() else {
            return;
        };
        flight.written += bytes.len() as u64;

        // Fill the inline buffer first; it is what the row stores and what a
        // collapsed Block renders from.
        let take = (MAX_INLINE_OUTPUT - flight.inline.len()).min(bytes.len());
        flight.inline.extend_from_slice(&bytes[..take]);

        // Everything is mirrored to the spill file once one exists, so the raw
        // output stays complete and available.
        if flight.written > MAX_INLINE_OUTPUT as u64 {
            if flight.spill.is_none() && flight.spill_error.is_none() {
                // Seeded with the inline head so the file is the whole output.
                match open_spill(&self.spill_dir, &flight.block.id, &flight.inline) {
                    Ok(opened) => flight.spill = Some(opened),
                    Err(err) => flight.spill_error = Some(err.to_string()),
                }
            }
            if let (Some((_, file)), None) = (&mut flight.spill, &flight.spill_error) {
                // What the seed did not already hold, up to the ceiling.
                let over = flight.written.saturating_sub(self.max_spill);
                let fits = bytes.len().saturating_sub(over as usize).max(take);
                if let Err(err) = file.write_all(&bytes[take..fits]) {
                    flight.spill_error = Some(err.to_string());
                } else if over > 0 && !flight.truncated {
                    flight.truncated = true;
                    // Not an error if it does not fit: what is above it is whole.
                    let _ = file.write_all(
                        b"\n[tervin] output exceeded the per-block capture limit and was truncated here\n",
                    );
                }
            }
        }

        events.push(BlockEvent::Progress {
            block_id: flight.block.id.clone(),
            total_bytes: flight.written,
        });
    }

    /// Feed one span of displayed bytes to the trigger scanner.
    ///
    /// Fed even when no trigger is compiled, which costs the assembler on every pane.
    /// The alternative is worse than the cost: the scanner's line count is what a hit
    /// reports, and skipping the feed while the set is empty would number every line
    /// after a user switched a trigger on as though the command had started there.
    fn match_triggers(&mut self, bytes: &[u8], events: &mut Vec<BlockEvent>) {
        let fired = self.scanner.feed(&self.triggers, bytes);
        self.report_fired(fired, events);
    }

    /// Evaluate the line the scanner is still holding, because nothing more is coming.
    ///
    /// Output is not obliged to end in a newline — `printf 'error: no newline'` does
    /// not — so the last line of a command is only ever matched because of this.
    fn flush_triggers(&mut self, events: &mut Vec<BlockEvent>) {
        let fired = self.scanner.finish(&self.triggers);
        self.report_fired(fired, events);
    }

    /// Turn what the scanner found into events, and say what it could not report.
    fn report_fired(&self, fired: Fired, events: &mut Vec<BlockEvent>) {
        if fired.is_empty() {
            return;
        }
        // Never a set-up shell's: a note on one would be written on that machine's word.
        let block_id = self
            .current
            .as_ref()
            .filter(|flight| !flight.far)
            .map(|flight| flight.block.id.clone());
        for hit in fired.hits {
            let Some(trigger) = self.triggers.trigger(hit.trigger_index) else {
                continue;
            };
            events.push(BlockEvent::TriggerFired {
                pane_id: self.pane_id.clone(),
                block_id: block_id.clone(),
                trigger: Arc::clone(trigger),
                project: match trigger.source {
                    TriggerSource::Project => self.triggers.project.clone(),
                    TriggerSource::Global => None,
                },
                // Reported only where a reader could find the row it names — see
                // [`BlockEvent::TriggerFired`].
                line: block_id.is_some().then_some(hit.line),
                text: hit.text,
            });
        }
        if fired.suppressed > 0 {
            events.push(BlockEvent::TriggersSuppressed {
                pane_id: self.pane_id.clone(),
                count: fired.suppressed,
            });
        }
    }

    fn finish_command(&mut self, exit_code: Option<i32>, events: &mut Vec<BlockEvent>) {
        // Before the Block is taken, so a final line without a newline is matched while
        // there is still a Block for the hit to name.
        self.flush_triggers(events);

        let Some(mut flight) = self.current.take() else {
            return;
        };

        if let Some((_, file)) = flight.spill.as_mut() {
            let _ = file.flush();
            // Its age is a sweep's measure of how long nobody has had it, and it is let go
            // here, before the row that names it is written (#312).
            let _ = file.set_modified(std::time::SystemTime::now());
        }

        // A last line the shell blanked again before its prompt is not output (#188).
        // Only a Block held whole inline; a larger one keeps those bytes at the end of its
        // file, and `Store::read_output_page` drops them from its last page.
        let mut inline = flight.inline;
        let mut written = flight.written;
        if flight.written <= MAX_INLINE_OUTPUT as u64 {
            let blank = blanked_tail(&inline);
            inline.truncate(inline.len() - blank);
            written -= blank as u64;
        }

        let duration = flight.started.elapsed();
        let mut block = flight.block;
        block.exit_code = exit_code;
        block.status = BlockStatus::from_exit_code(exit_code);
        block.ended_at = Some(tervin_core::now());
        block.duration_ms = Some(duration.as_millis() as u64);
        block.output = BlockOutput {
            inline,
            spill_path: flight.spill.map(|(p, _)| p),
            total_bytes: written,
            truncated: flight.truncated,
        };
        // Parse the inline head only. It holds the command's first output, which
        // is where compiler errors and served URLs appear; scanning a multi-
        // gigabyte spill on the completion path would stall the UI.
        // A set-up shell's paths and ports are not of this machine, so none is read as one.
        if !flight.far {
            block.parsed = parse::extract(&block.output.inline_text(), &block.cwd);
        }

        // Say what happened rather than presenting an empty Block.
        if self.alt_screen_bytes > 0 {
            let redrawn = format!(
                "A full-screen program used this terminal. {} of screen redraws were \
                 not captured as Block output.",
                human_bytes(self.alt_screen_bytes)
            );
            block.note = Some(match block.note.take() {
                Some(note) => format!("{note} {redrawn}"),
                None => redrawn,
            });
            self.alt_screen_bytes = 0;
        }
        if let Some(err) = flight.spill_error {
            let lost = format!(
                "The full output could not be saved ({err}). Only the beginning of it was kept."
            );
            block.note = Some(match block.note.take() {
                Some(note) => format!("{note} {lost}"),
                None => lost,
            });
        }

        if flight.far {
            events.push(BlockEvent::FarFinished(block));
        } else {
            self.phase = Phase::AtPrompt;
            events.push(BlockEvent::Finished(block));
        }
    }
}

/// Whether `command` is one line that ends the shell with its own status: `exit 3`, or an
/// `exec` that takes the shell's place. Anything joined to it could be what was running.
fn ends_the_shell(command: &str) -> bool {
    !command.contains([';', '&', '|', '\n'])
        && matches!(
            command.split_whitespace().next(),
            Some("exit" | "logout" | "exec")
        )
}

/// How many bytes at the end of `inline` are a last line that a carriage return
/// overwrote with nothing but spaces, which a terminal shows as nothing.
///
/// zsh's `PROMPT_SP` is what put it here (#188). Before `precmd` runs, and so before the
/// hook's `133;D`, zsh draws its end-of-line mark, pads the line with spaces, returns the
/// carriage and writes spaces over the mark; read as text, every Block's output ended in a
/// line holding `%`. Only a line blanked whole is dropped: one the overwrite leaves
/// anything on, a partial line and its mark included, is kept as it was.
pub(crate) fn blanked_tail(inline: &[u8]) -> usize {
    let start = inline
        .iter()
        .rposition(|&b| b == b'\n')
        .map_or(0, |i| i + 1);
    let tail = &inline[start..];
    if !tail.contains(&b'\r') {
        return 0;
    }
    let mut cells: Vec<char> = Vec::new();
    for piece in parse::strip_ansi(&String::from_utf8_lossy(tail)).split('\r') {
        for (column, ch) in piece.chars().enumerate() {
            match cells.get_mut(column) {
                Some(cell) => *cell = ch,
                None => cells.push(ch),
            }
        }
    }
    if cells.iter().all(|&c| c == ' ') {
        tail.len()
    } else {
        0
    }
}

/// Round bytes for a human-readable note.
fn human_bytes(bytes: u64) -> String {
    if bytes < 1024 {
        format!("{bytes} B")
    } else if bytes < 1024 * 1024 {
        format!("{:.0} KB", bytes as f64 / 1024.0)
    } else {
        format!("{:.1} MB", bytes as f64 / (1024.0 * 1024.0))
    }
}

/// Open the file a Block's output spills to, holding the output so far.
fn open_spill(dir: &Path, block_id: &BlockId, head: &[u8]) -> std::io::Result<(PathBuf, File)> {
    std::fs::create_dir_all(dir)?;
    let path = dir.join(format!("{block_id}.raw"));
    // A name already there is not this Block's to truncate.
    let mut file = File::create_new(&path)?;
    // Held while the command runs, so a sweep in this process or another leaves it be (#312).
    // A file system with no locks is covered by the sweep's age instead.
    let _ = file.try_lock();
    if let Err(err) = file.write_all(head) {
        // No Block will name it, so nothing would ever prune it (#430).
        let _ = std::fs::remove_file(&path);
        return Err(err);
    }
    Ok((path, file))
}

/// Remove the spill files in `dir` of commands that never finished, and say how many (#312).
///
/// A file goes only when its name is a spill's, no Block names it (as stored, or where a stored
/// link leads), nobody holds its lock, and it has not changed for `older_than` since: a running
/// command's builder holds the lock, and touches the file as it lets go, so the age covers the
/// moment between a command's end and the row that names its file.
/// `dir` is one database's own, so `named` is the whole of what could name a file in it.
pub fn sweep_spills(dir: &Path, named: &[PathBuf], older_than: std::time::Duration) -> usize {
    // The directory itself, not a link to somebody else's.
    if !std::fs::symlink_metadata(dir).is_ok_and(|meta| meta.is_dir()) {
        return 0;
    }
    let named: std::collections::HashSet<PathBuf> = named
        .iter()
        .flat_map(|path| [Some(path.clone()), std::fs::canonicalize(path).ok()])
        .flatten()
        .collect();
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };
    let mut swept = 0;
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = std::fs::symlink_metadata(&path) else {
            continue;
        };
        if !meta.is_file()
            || !is_spill_name(&entry.file_name())
            || named.contains(&path)
            || std::fs::canonicalize(&path).is_ok_and(|real| named.contains(&real))
        {
            continue;
        }
        // Held through the removal, so a builder that has just made it cannot be writing, and
        // aged from then: one that let it go has just touched it.
        let Ok(file) = File::open(&path) else {
            continue;
        };
        if file.try_lock().is_err() {
            continue;
        }
        let young = file
            .metadata()
            .and_then(|meta| meta.modified())
            .ok()
            .and_then(|at| at.elapsed().ok())
            .is_none_or(|age| age < older_than);
        if !young && std::fs::remove_file(&path).is_ok() {
            swept += 1;
        }
    }
    swept
}

/// Whether a file's name is one [`open_spill`] gives: a Block's id, then `.raw`.
fn is_spill_name(name: &std::ffi::OsStr) -> bool {
    name.to_str()
        .and_then(|name| name.strip_prefix("blk_")?.strip_suffix(".raw"))
        .is_some_and(|id| id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::Engine as _;
    use terminal_core::{ChunkAssembler, PositionedSignal};

    /// Build a chunk with the PTY pump's own assembler, so these tests are
    /// governed by the same offset arithmetic the product runs.
    ///
    /// This helper used to hand-write that arithmetic, which is why it agreed with
    /// the pump about an answer they were both getting wrong: a marker split
    /// across two reads of one chunk arrived with no start offset, and the `None`
    /// arm of [`BlockBuilder::consume`] read that as "the head is in an earlier
    /// chunk" and discarded the output in front of it.
    fn chunk(pane: &PaneId, bytes: &[u8]) -> PtyChunk {
        chunk_from_reads(pane, &[bytes])
    }

    /// The same, from several PTY reads coalesced into one chunk.
    ///
    /// A read boundary falls wherever the kernel put it, so this is how a test
    /// puts one somewhere specific — inside a marker, most of all.
    fn chunk_from_reads(pane: &PaneId, reads: &[&[u8]]) -> PtyChunk {
        let mut batch = ChunkAssembler::believing_every_mark();
        for read in reads {
            batch.push(read);
        }
        batch.take(pane.clone(), false, false)
    }

    fn b64(s: &str) -> String {
        base64::engine::general_purpose::STANDARD.encode(s)
    }

    fn builder() -> (BlockBuilder, PaneId) {
        let pane = PaneId::new();
        let dir = std::env::temp_dir().join(format!("tervin-blocks-{}", uuid::Uuid::new_v4()));
        (
            BlockBuilder::new(pane.clone(), SessionId::new(), "/tmp", dir),
            pane,
        )
    }

    #[test]
    fn builds_a_block_from_a_full_command_cycle() {
        let (mut b, pane) = builder();
        let stream = format!(
            "\x1b]7373;cmd={}\x07\x1b]133;C\x07hello\r\n\x1b]133;D;0\x07",
            b64("echo hello")
        );
        let events = b.consume(&chunk(&pane, stream.as_bytes()));

        let started = events.iter().find_map(|e| match e {
            BlockEvent::Started(b) => Some(b),
            _ => None,
        });
        assert!(started.is_some(), "no Started event: {events:?}");

        let finished = events
            .iter()
            .find_map(|e| match e {
                BlockEvent::Finished(b) => Some(b),
                _ => None,
            })
            .expect("no Finished event");

        assert_eq!(finished.command, "echo hello");
        assert_eq!(finished.exit_code, Some(0));
        assert_eq!(finished.status, BlockStatus::Succeeded);
        // Critically: the output is exactly the command's output, with no
        // marker bytes and no prompt.
        assert_eq!(finished.output.inline, b"hello\r\n");
    }

    #[test]
    fn a_program_status_makes_no_block_event_and_changes_no_block() {
        // OSC 7501 is the program's claim about now. The same command cycle is run
        // with a report in the middle of its output and without, and what the
        // Block engine says has to be the same thing both times.
        let run = |report: &str| {
            let (mut b, pane) = builder();
            let stream = format!(
                "\x1b]7373;cmd={}\x07\x1b]133;C\x07hel{report}lo\r\n\x1b]133;D;0\x07",
                b64("echo hello")
            );
            b.consume(&chunk(&pane, stream.as_bytes()))
        };
        // Kinds, with a run of one kind counted once: the report's bytes are cut
        // out of the output like any marker's, so the output on either side of it
        // is counted in two `Progress` events where the bare run has one.
        let shape = |events: &[BlockEvent]| -> Vec<String> {
            let mut kinds: Vec<String> = events
                .iter()
                .map(|e| match e {
                    BlockEvent::Finished(b) => format!(
                        "finished {:?} {:?} {:?} {:?}",
                        b.command, b.exit_code, b.status, b.output.inline
                    ),
                    other => format!("{:?}", std::mem::discriminant(other)),
                })
                .collect();
            kinds.dedup();
            kinds
        };

        let without = run("");
        let with = run("\x1b]7501;state=blocked:kind=permission\x1b\\");
        assert_eq!(shape(&with), shape(&without));
        assert!(shape(&with).iter().any(|e| e.starts_with("finished")));
    }

    /// The bytes zsh 5.9 wrote between `133;C` and `133;D` for `echo hi` in an 80-column
    /// pane, captured from a real PTY on 2026-11-20: `PROMPT_SP` draws before `precmd`.
    const ZSH_PROMPT_SP: &[u8] = b"\x1b[1m\x1b[7m%\x1b[27m\x1b[1m\x1b[0m                                                                               \r \r";

    fn finished_output(output: &[u8]) -> Vec<u8> {
        let (mut b, pane) = builder();
        let mut stream = format!("\x1b]7373;cmd={}\x07\x1b]133;C\x07", b64("echo hi")).into_bytes();
        stream.extend_from_slice(output);
        stream.extend_from_slice(b"\x1b]133;D;0\x07");
        b.consume(&chunk(&pane, &stream))
            .into_iter()
            .find_map(|e| match e {
                BlockEvent::Finished(b) => Some(b.output.inline),
                _ => None,
            })
            .expect("no Finished event")
    }

    #[test]
    fn a_zsh_blocks_output_ends_where_the_command_s_output_ends() {
        let mut output = b"hi\r\n".to_vec();
        output.extend_from_slice(ZSH_PROMPT_SP);
        assert_eq!(
            finished_output(&output),
            b"hi\r\n",
            "zsh's end-of-line mark was kept as the Block's last line"
        );
    }

    #[test]
    fn a_partial_last_line_keeps_what_the_terminal_shows_of_it() {
        // No newline, so zsh's mark follows `hi` on the same line and the overwrite at
        // column 0 leaves the rest standing, as it does on screen: nothing is dropped.
        let mut output = b"hi".to_vec();
        output.extend_from_slice(ZSH_PROMPT_SP);
        assert_eq!(finished_output(&output), output);
        // And a line a carriage return only partly covers is kept too.
        assert_eq!(finished_output(b"ok\r\n50%\r  "), b"ok\r\n50%\r  ");
    }

    #[test]
    fn excludes_marker_bytes_and_prompt_from_output() {
        let (mut b, pane) = builder();
        let stream = format!(
            "\x1b]7373;cmd={}\x07\x1b]133;C\x07out\x1b]133;D;1\x07\x1b]7;file://h/tmp\x07\x1b]133;A\x07user@host $ ",
            b64("false")
        );
        let events = b.consume(&chunk(&pane, stream.as_bytes()));
        let finished = events
            .iter()
            .find_map(|e| match e {
                BlockEvent::Finished(b) => Some(b),
                _ => None,
            })
            .unwrap();

        assert_eq!(finished.output.inline, b"out");
        assert_eq!(finished.status, BlockStatus::Failed);
        // The prompt that followed must not have been captured.
        assert!(!finished.output.inline_text().contains("user@host"));
    }

    #[test]
    fn keeps_the_output_in_front_of_a_completion_mark_that_split_across_two_reads() {
        // The read boundary lands inside `133;D`, which is where it lands whenever a
        // command's output fills the read buffer and its completion mark arrives on
        // the next read — so this is the burst case, not an exotic one.
        //
        // The bytes are identical to the single-read stream; only where the reads
        // were cut differs. Anything but `out` here is output the pipeline saw,
        // carried into the chunk, and then dropped on the floor.
        let (mut b, pane) = builder();
        let head = format!(
            "\x1b]7373;cmd={}\x07\x1b]133;C\x07out\x1b]133",
            b64("false")
        );
        let events = b.consume(&chunk_from_reads(
            &pane,
            &[head.as_bytes(), b";D;1\x07\x1b]133;A\x07user@host $ "],
        ));
        let finished = events
            .iter()
            .find_map(|e| match e {
                BlockEvent::Finished(b) => Some(b),
                _ => None,
            })
            .expect("no Finished event");

        assert_eq!(
            finished.output.inline,
            b"out",
            "output before the split marker was dropped: {:?}",
            finished.output.inline_text()
        );
        assert_eq!(finished.status, BlockStatus::Failed);
        assert!(!finished.output.inline_text().contains("user@host"));
    }

    #[test]
    fn keeps_the_output_in_front_of_a_mark_split_between_esc_and_its_introducer() {
        // One byte narrower than the case above, and lost the same way until the
        // scanner learned to report a head it had seen only the `ESC` of.
        let (mut b, pane) = builder();
        let head = format!("\x1b]7373;cmd={}\x07\x1b]133;C\x07out\x1b", b64("false"));
        let events = b.consume(&chunk_from_reads(
            &pane,
            &[head.as_bytes(), b"]133;D;1\x07"],
        ));
        let finished = events
            .iter()
            .find_map(|e| match e {
                BlockEvent::Finished(b) => Some(b),
                _ => None,
            })
            .expect("no Finished event");

        assert_eq!(
            finished.output.inline,
            b"out",
            "output before the split marker was dropped: {:?}",
            finished.output.inline_text()
        );
    }

    #[test]
    fn ignores_output_produced_outside_a_command() {
        // A bare Enter, or the shell redrawing its prompt, must not create or
        // pollute a Block.
        let (mut b, pane) = builder();
        let events = b.consume(&chunk(&pane, b"\x1b]133;A\x07prompt text here"));
        assert!(!events
            .iter()
            .any(|e| matches!(e, BlockEvent::Started(_) | BlockEvent::Finished(_))));
    }

    #[test]
    fn handles_a_cycle_split_across_chunks() {
        // Real PTY reads split anywhere, including mid-escape-sequence.
        let (mut b, pane) = builder();
        let mut batch = ChunkAssembler::believing_every_mark();
        let full = format!(
            "\x1b]7373;cmd={}\x07\x1b]133;C\x07part-one part-two\x1b]133;D;0\x07",
            b64("ls -la")
        );
        let bytes = full.as_bytes();

        // Split at an awkward point: inside the trailing completion sequence.
        let split = bytes.len() - 5;
        let mut all_events = Vec::new();
        for piece in [&bytes[..split], &bytes[split..]] {
            batch.push(piece);
            all_events.extend(b.consume(&batch.take(pane.clone(), false, false)));
        }

        let finished = all_events
            .iter()
            .find_map(|e| match e {
                BlockEvent::Finished(b) => Some(b),
                _ => None,
            })
            .expect("no Finished event across chunk boundary");
        assert_eq!(finished.command, "ls -la");
        assert_eq!(finished.output.inline, b"part-one part-two");
    }

    #[test]
    fn a_missing_completion_mark_closes_the_block_as_unknown() {
        // If the shell dies mid-command we must not leave a Block running.
        let (mut b, pane) = builder();
        b.consume(&chunk(
            &pane,
            format!(
                "\x1b]7373;cmd={}\x07\x1b]133;C\x07working",
                b64("sleep 100")
            )
            .as_bytes(),
        ));
        let events = b.on_session_end(None);
        let finished = events
            .iter()
            .find_map(|e| match e {
                BlockEvent::Finished(b) => Some(b),
                _ => None,
            })
            .unwrap();
        assert_eq!(finished.status, BlockStatus::Unknown);
        assert_eq!(finished.exit_code, None);
    }

    #[test]
    fn the_shells_own_status_is_a_commands_only_when_the_command_ended_the_shell() {
        for (command, expected) in [
            ("sleep 30", None),
            ("exec 2>&1; sleep 30", None),
            ("exit 1", Some(1)),
            ("exec cargo test", Some(1)),
        ] {
            let (mut b, pane) = builder();
            b.consume(&chunk(
                &pane,
                format!("\x1b]7373;cmd={}\x07\x1b]133;C\x07", b64(command)).as_bytes(),
            ));
            let closed = b
                .on_session_end(Some(1))
                .into_iter()
                .find_map(|e| match e {
                    BlockEvent::Finished(b) => Some(b),
                    _ => None,
                })
                .unwrap();
            assert_eq!(closed.exit_code, expected, "{command}");
            assert_eq!(
                closed.status,
                BlockStatus::from_exit_code(expected),
                "{command}"
            );
        }
    }

    #[test]
    fn a_new_prompt_closes_an_orphaned_block() {
        let (mut b, pane) = builder();
        b.consume(&chunk(
            &pane,
            format!("\x1b]7373;cmd={}\x07\x1b]133;C\x07x", b64("cmd")).as_bytes(),
        ));
        // Prompt start without a completion mark.
        let events = b.consume(&chunk(&pane, b"\x1b]133;A\x07"));
        assert!(events
            .iter()
            .any(|e| matches!(e, BlockEvent::Finished(b) if b.status == BlockStatus::Unknown)));
    }

    #[test]
    fn a_remote_host_named_local_is_not_this_machine() {
        // #659 review: the rules read `local` as this machine and meet its project's allows.
        let (mut b, pane) = builder();
        b.consume(&chunk(&pane, b"\x1b]7;file://local/Users/dev/proj\x07"));
        assert_ne!(b.host(), LOCAL_HOST);
        b.consume(&chunk(&pane, b"\x1b]7;file://localhost/Users/dev/proj\x07"));
        assert_eq!(b.host(), LOCAL_HOST);
    }

    /// #920: only a prompt started since the last command says where the next line would run.
    #[test]
    fn where_a_pane_stands_is_known_only_at_a_prompt_its_shell_has_started() {
        let (mut b, pane) = builder();
        assert_eq!(b.standing(), None);
        b.consume(&chunk(&pane, b"\x1b]7;file://localhost/a\x07"));
        assert_eq!(b.standing(), None);
        b.consume(&chunk(&pane, b"\x1b]133;A\x07$ \x1b]133;B\x07"));
        assert_eq!(b.standing(), Some(("local", "/a")));
        b.consume(&chunk(&pane, b"\x1b]133;C\x07"));
        assert_eq!(b.standing(), None);
        // Ended, and its shell has not said yet that it moved.
        b.consume(&chunk(&pane, b"\x1b]133;D;0\x07"));
        assert_eq!(b.standing(), None);
        b.consume(&chunk(
            &pane,
            b"\x1b]7;file://build-server/b\x07\x1b]133;A\x07",
        ));
        assert_eq!(b.standing(), Some(("build-server", "/b")));
        // `make &&` and Return: the shell asks for the rest, and marks nothing (#936).
        b.return_written();
        assert_eq!(b.standing(), None);
        b.consume(&chunk(
            &pane,
            b"\x1b]7;file://build-server/b\x07\x1b]133;A\x07",
        ));
        assert_eq!(b.standing(), Some(("build-server", "/b")));
        // A prompt that says nothing of where it is does not stand where the last one did.
        b.consume(&chunk(
            &pane,
            b"\x1b]133;C\x07\x1b]133;D;0\x07\x1b]133;A\x07",
        ));
        assert_eq!(b.standing(), None);
    }

    #[test]
    fn tracks_cwd_changes_and_stamps_them_on_later_blocks() {
        let (mut b, pane) = builder();
        let events = b.consume(&chunk(&pane, b"\x1b]7;file://mac/Users/dev/proj\x07"));
        assert!(events
            .iter()
            .any(|e| matches!(e, BlockEvent::CwdChanged { cwd, .. } if cwd == "/Users/dev/proj")));
        assert_eq!(b.cwd(), "/Users/dev/proj");

        let events = b.consume(&chunk(
            &pane,
            format!(
                "\x1b]7373;cmd={}\x07\x1b]133;C\x07\x1b]133;D;0\x07",
                b64("pwd")
            )
            .as_bytes(),
        ));
        let finished = events
            .iter()
            .find_map(|e| match e {
                BlockEvent::Finished(b) => Some(b),
                _ => None,
            })
            .unwrap();
        assert_eq!(finished.cwd, "/Users/dev/proj");
        assert_eq!(finished.host, "mac");
    }

    /// Every title this consumption announced, in order.
    fn titles(events: &[BlockEvent]) -> Vec<String> {
        events
            .iter()
            .filter_map(|e| match e {
                BlockEvent::TitleChanged { title, .. } => Some(title.clone()),
                _ => None,
            })
            .collect()
    }

    #[test]
    fn an_unchanged_title_is_announced_once_and_a_changed_one_again() {
        let (mut b, pane) = builder();

        // Both spellings, because OSC 0 sets icon *and* window title while OSC 2 sets
        // only the window title — the shell picks one and Tervin shows the same tab
        // either way.
        assert_eq!(
            titles(&b.consume(&chunk(&pane, b"\x1b]0;build\x07"))),
            ["build"]
        );

        // The reason this filter exists: zsh's default prompt rewrites the title before
        // every prompt and again before every command, nearly always with the string it
        // just wrote. Announced each time, that is an IPC message per prompt redraw
        // reporting no change.
        assert!(
            titles(&b.consume(&chunk(&pane, b"\x1b]0;build\x07"))).is_empty(),
            "the same title announced twice"
        );
        assert!(
            titles(&b.consume(&chunk(&pane, b"\x1b]2;build\x07"))).is_empty(),
            "OSC 2 re-announced a title OSC 0 had already set"
        );

        assert_eq!(
            titles(&b.consume(&chunk(&pane, b"\x1b]0;deploy\x07"))),
            ["deploy"]
        );
        // And back again: de-duplication is against the last title, not a set of every
        // title ever seen, or a shell alternating between two would go quiet.
        assert_eq!(
            titles(&b.consume(&chunk(&pane, b"\x1b]0;build\x07"))),
            ["build"]
        );
    }

    #[test]
    fn a_title_does_not_open_or_close_a_block() {
        // The title arm used to drop the signal entirely, and the risk in forwarding it
        // is that it starts participating in the prompt/command cycle. A shell titles
        // itself in the middle of a running command; if that were treated as a boundary
        // the command's output would be cut in half.
        let (mut b, pane) = builder();
        let events = b.consume(&chunk(
            &pane,
            format!(
                "\x1b]7373;cmd={}\x07\x1b]133;C\x07before\x1b]0;make\x07after\x1b]133;D;0\x07",
                b64("make")
            )
            .as_bytes(),
        ));

        assert_eq!(titles(&events), ["make"]);
        let finished = events
            .iter()
            .find_map(|e| match e {
                BlockEvent::Finished(b) => Some(b),
                _ => None,
            })
            .expect("no Finished event");
        assert_eq!(finished.output.inline, b"beforeafter");
        assert_eq!(
            events
                .iter()
                .filter(|e| matches!(e, BlockEvent::Started(_)))
                .count(),
            1
        );
    }

    #[test]
    fn a_title_longer_than_a_tab_can_show_is_cut_on_a_character_boundary() {
        // 64KB is what the OSC scanner accepts, and holding that per pane for something
        // a tab strip shows twenty characters of is a cost with no reader.
        let (mut b, pane) = builder();
        let long = "é".repeat(MAX_TITLE_CHARS + 40);
        let events = b.consume(&chunk(&pane, format!("\x1b]0;{long}\x07").as_bytes()));
        let announced = titles(&events);
        assert_eq!(announced.len(), 1);
        assert_eq!(announced[0].chars().count(), MAX_TITLE_CHARS);
    }

    #[test]
    fn surfaces_clipboard_writes_instead_of_performing_them() {
        let (mut b, pane) = builder();
        let events = b.consume(&chunk(&pane, b"\x1b]52;c;c2VjcmV0\x07"));
        assert!(events.iter().any(|e| matches!(
            e,
            BlockEvent::ClipboardRequested { bytes, .. } if bytes == b"secret"
        )));
    }

    #[test]
    fn a_clipboard_write_says_which_pane_and_which_machine_asked() {
        // The answer is a decision about one program on one machine, and neither could
        // be named while the event carried only the bytes: every request looked the
        // same, so an answer could not be remembered and a write arriving over SSH read
        // exactly like one from a local script.
        let (mut b, pane) = builder();

        let local = b.consume(&chunk(&pane, b"\x1b]52;c;bG9jYWw=\x07"));
        assert!(local.iter().any(|e| matches!(
            e,
            BlockEvent::ClipboardRequested { pane_id, host, .. }
                if pane_id == &pane && host == "local"
        )));

        // Same pane, after an OSC 7 saying its shell is somewhere else. The host on the
        // request has to follow, or an answer given about this machine would silently
        // cover a remote one.
        b.consume(&chunk(&pane, b"\x1b]7;file://build-server-07/srv\x07"));
        let remote = b.consume(&chunk(&pane, b"\x1b]52;c;cmVtb3Rl\x07"));
        assert!(remote.iter().any(|e| matches!(
            e,
            BlockEvent::ClipboardRequested { host, .. } if host == "build-server-07"
        )));
    }

    #[test]
    fn a_pane_that_leaves_an_ssh_session_asks_as_this_machine_again() {
        // The half that was missing, and it is the dangerous half. `remote_host` answers
        // `None` for the local machine, and the builder only assigned on `Some` — so a
        // pane that had ever run `ssh` kept that hostname for the rest of its life. After
        // `exit`, a local script's OSC 52 write was covered by an "always allow" the user
        // had granted to a build server, and the rail named the build server while
        // describing something that happened here. Both halves are wrong on their own.
        let (mut b, pane) = builder();
        b.consume(&chunk(&pane, b"\x1b]7;file://build-server-07/srv\x07"));

        // `exit`: the local shell redraws its prompt and reports where it is. zsh sends
        // the hostname, which `remote_host` recognises as this machine and drops.
        b.consume(&chunk(&pane, b"\x1b]7;file://localhost/Users/dev\x07"));
        let local = b.consume(&chunk(&pane, b"\x1b]52;c;bG9jYWw=\x07"));

        assert!(local.iter().any(|e| matches!(
            e,
            BlockEvent::ClipboardRequested { host, .. } if host == "local"
        )));
    }

    #[test]
    fn a_clipboard_read_is_the_command_s_that_asked_and_not_the_next_one_s() {
        let (mut b, pane) = builder();
        let run = |name: &str| format!("\x1b]7373;cmd={}\x07\x1b]133;C\x07", b64(name));
        let all = format!(
            "{}\x1b]52;c;?\x07\x1b]133;D;0\x07\x1b]133;A\x07{}",
            run("first"),
            run("second")
        );
        let events = b.consume(&chunk(&pane, all.as_bytes()));
        let started: Vec<_> = events
            .iter()
            .filter_map(|e| match e {
                BlockEvent::Started(block) => Some(block.id.clone()),
                _ => None,
            })
            .collect();
        assert_eq!(started.len(), 2);
        assert!(events.iter().any(|e| matches!(
            e,
            BlockEvent::ClipboardReadRequested { block_id, .. }
                if block_id.as_ref() == Some(&started[0])
        )));
        assert_eq!(b.command_id().as_ref(), Some(&started[1]));
    }

    #[test]
    fn a_clipboard_read_is_reported_rather_than_dropped() {
        let (mut b, pane) = builder();
        let events = b.consume(&chunk(&pane, b"\x1b]52;c;?\x07"));

        // Reported, so a person can be asked…
        assert!(events.iter().any(|e| matches!(
            e,
            BlockEvent::ClipboardReadRequested { pane_id, selection, .. }
                if pane_id == &pane && selection == "c"
        )));
        // …and never turned into a write, which is the shape that would put the local
        // clipboard's contents on a path towards the program that asked for them.
        assert!(!events
            .iter()
            .any(|e| matches!(e, BlockEvent::ClipboardRequested { .. })));
    }

    #[test]
    fn spills_large_output_to_disk_and_keeps_it_complete() {
        // The one test here that writes a spill, so the one that owns where it goes:
        // removed when the test ends however it ends (#400).
        let spill_dir = tempfile::Builder::new()
            .prefix("tervin-blocks-")
            .tempdir()
            .unwrap();
        let pane = PaneId::new();
        let mut b = BlockBuilder::new(pane.clone(), SessionId::new(), "/tmp", spill_dir.path());
        b.consume(&chunk(
            &pane,
            format!("\x1b]7373;cmd={}\x07\x1b]133;C\x07", b64("yes")).as_bytes(),
        ));

        // Push past the inline cap in several chunks.
        let piece = vec![b'A'; 64 * 1024];
        for _ in 0..6 {
            b.consume(&PtyChunk {
                pane_id: pane.clone(),
                bytes: piece.clone(),
                signals: vec![],
                pending_marker: PendingMarker::None,
                mode_changes: vec![],
                queries: Vec::new(),
                color_scheme_updates: false,
                alternate_screen: false,
                signed_marks: Vec::new(),
            });
        }
        let events = b.consume(&chunk(&pane, b"\x1b]133;D;0\x07"));
        let finished = events
            .iter()
            .find_map(|e| match e {
                BlockEvent::Finished(b) => Some(b),
                _ => None,
            })
            .unwrap();

        assert_eq!(finished.output.total_bytes, 6 * 64 * 1024);
        assert_eq!(finished.output.inline.len(), MAX_INLINE_OUTPUT);
        let spill = finished
            .output
            .spill_path
            .clone()
            .expect("expected a spill file");
        let on_disk = std::fs::metadata(&spill).unwrap().len();
        // The spill holds the whole stream, not just the overflow.
        assert_eq!(on_disk, finished.output.total_bytes);
    }

    /// A builder spilling into `dir`, with a command running in it.
    fn running_in(dir: &Path) -> (BlockBuilder, PaneId) {
        let pane = PaneId::new();
        let mut b = BlockBuilder::new(pane.clone(), SessionId::new(), "/tmp", dir);
        b.consume(&chunk(
            &pane,
            format!("\x1b]7373;cmd={}\x07\x1b]133;C\x07", b64("yes")).as_bytes(),
        ));
        (b, pane)
    }

    fn finish(b: &mut BlockBuilder, pane: &PaneId) -> Block {
        b.consume(&chunk(pane, b"\x1b]133;D;0\x07"))
            .into_iter()
            .find_map(|e| match e {
                BlockEvent::Finished(b) => Some(b),
                _ => None,
            })
            .unwrap()
    }

    fn says_it_lost_output(block: &Block) -> bool {
        block
            .note
            .as_deref()
            .is_some_and(|n| n.contains("could not be saved"))
    }

    /// A spill opened on a later try would lack everything in between and still be named as
    /// the whole output (#369).
    #[test]
    fn a_spill_that_could_not_open_is_said_rather_than_opened_late_with_a_hole() {
        let dir = tempfile::tempdir().unwrap();
        let spill_dir = dir.path().join("blocks");
        std::fs::write(&spill_dir, b"not a directory").unwrap();
        let (mut b, pane) = running_in(&spill_dir);
        b.consume(&chunk(&pane, &vec![b'A'; MAX_INLINE_OUTPUT]));
        b.consume(&chunk(&pane, &[b'B'; 4096]));
        std::fs::remove_file(&spill_dir).unwrap();
        b.consume(&chunk(&pane, &[b'C'; 4096]));
        let block = finish(&mut b, &pane);

        assert_eq!(
            block.output.spill_path, None,
            "a file with a hole was named"
        );
        assert_eq!(block.output.inline, vec![b'A'; MAX_INLINE_OUTPUT]);
        assert!(!block.output.truncated);
        assert!(says_it_lost_output(&block), "{:?}", block.note);
    }

    /// The same hole, made by a write that fails between two that work (#369).
    #[test]
    fn nothing_is_written_to_a_spill_after_a_write_that_failed() {
        let dir = tempfile::tempdir().unwrap();
        let (mut b, pane) = running_in(dir.path());
        b.consume(&chunk(&pane, &vec![b'A'; MAX_INLINE_OUTPUT + 1]));
        let swap = |b: &mut BlockBuilder, file: File| {
            let spill = b.current.as_mut().unwrap().spill.as_mut().unwrap();
            std::mem::replace(&mut spill.1, file)
        };
        let path = std::fs::read_dir(dir.path())
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        let writable = swap(&mut b, File::open(&path).unwrap());
        b.consume(&chunk(&pane, &[b'B'; 4096]));
        swap(&mut b, writable);
        b.consume(&chunk(&pane, &[b'C'; 4096]));
        let block = finish(&mut b, &pane);

        let kept = std::fs::read(block.output.spill_path.as_ref().unwrap()).unwrap();
        assert_eq!(kept, vec![b'A'; MAX_INLINE_OUTPUT + 1]);
        assert!(says_it_lost_output(&block), "{:?}", block.note);
    }

    /// The file of a command that never finished is removed once it is old and nobody holds
    /// it; one a Block names, one being written, a young one, and one that is not a spill's
    /// own file are kept (#312).
    #[test]
    fn a_spill_nobody_names_or_writes_is_swept_and_no_other() {
        let dir = tempfile::tempdir().unwrap();
        let at = |name: &str| {
            let hex: String = name.bytes().map(|b| format!("{b:02x}")).collect();
            dir.path().join(format!("blk_{hex:0>32}.raw"))
        };
        let old = std::time::SystemTime::now() - std::time::Duration::from_secs(3600);
        let age = |path: &Path| {
            let file = File::options().write(true).open(path).unwrap();
            file.set_modified(old).unwrap();
        };
        for name in ["named", "linked", "orphan", "stale", "young"] {
            std::fs::write(at(name), name).unwrap();
            if name != "young" {
                age(&at(name));
            }
        }
        std::fs::write(dir.path().join("notes.txt"), "not a spill").unwrap();
        let foreign = dir.path().join("somebody-elses.raw");
        std::fs::write(&foreign, "not a spill either").unwrap();
        age(&foreign);
        let link = at("link");
        std::os::unix::fs::symlink(at("linked"), &link).unwrap();
        // The handle a running command's builder holds, in this process or another.
        let (mut b, pane) = running_in(dir.path());
        b.consume(&chunk(&pane, &vec![b'A'; MAX_INLINE_OUTPUT + 1]));
        let (held_path, held) = b.current.take().unwrap().spill.unwrap();
        age(&held_path);

        let named = [at("named"), link.clone()];
        let swept = sweep_spills(dir.path(), &named, std::time::Duration::from_secs(600));

        assert_eq!(swept, 2, "the two old ones nobody names or holds");
        assert!(!at("orphan").exists() && !at("stale").exists());
        for kept in [at("named"), at("linked"), at("young"), link, held_path] {
            assert!(kept.exists(), "{kept:?} was removed");
        }
        assert!(dir.path().join("notes.txt").exists() && foreign.exists());
        drop(held);

        // Review of #312: a directory that is a link to another is not swept at all.
        let elsewhere = tempfile::tempdir().unwrap();
        let other = elsewhere.path().join(at("orphan").file_name().unwrap());
        std::fs::write(&other, "another's").unwrap();
        age(&other);
        let linked_dir = dir.path().join("linked-dir");
        std::os::unix::fs::symlink(elsewhere.path(), &linked_dir).unwrap();
        let swept = sweep_spills(&linked_dir, &[], std::time::Duration::from_secs(600));
        assert_eq!(swept, 0);
        assert!(other.exists());
    }

    /// Finishing touches the file it lets go, so a sweep's age starts there (review of #312).
    #[test]
    fn a_finished_spill_is_as_young_as_its_ending() {
        let dir = tempfile::tempdir().unwrap();
        let (mut b, pane) = running_in(dir.path());
        b.consume(&chunk(&pane, &vec![b'A'; MAX_INLINE_OUTPUT + 1]));
        let old = std::time::SystemTime::now() - std::time::Duration::from_secs(3600);
        let flight = b.current.as_ref().unwrap();
        flight.spill.as_ref().unwrap().1.set_modified(old).unwrap();
        let block = finish(&mut b, &pane);
        let at = std::fs::metadata(block.output.spill_path.unwrap())
            .unwrap()
            .modified()
            .unwrap();
        assert!(at.elapsed().unwrap() < std::time::Duration::from_secs(60));
    }

    /// A name already on disk is not this Block's to truncate (#369).
    #[test]
    fn a_spill_leaves_a_file_already_at_its_name_as_it_was() {
        let dir = tempfile::tempdir().unwrap();
        let (mut b, pane) = running_in(dir.path());
        let taken = dir
            .path()
            .join(format!("{}.raw", b.open_block_id().unwrap()));
        std::fs::write(&taken, b"somebody else's").unwrap();
        b.consume(&chunk(&pane, &vec![b'A'; MAX_INLINE_OUTPUT + 1]));
        let block = finish(&mut b, &pane);

        assert_eq!(std::fs::read(&taken).unwrap(), b"somebody else's");
        assert_eq!(block.output.spill_path, None);
        assert!(says_it_lost_output(&block), "{:?}", block.note);
    }

    /// A spill whose first write fails leaves no file for nothing to prune (#430). In a
    /// process of its own, because the file size limit that fails the write is the process's.
    #[test]
    fn a_spill_whose_first_write_fails_leaves_no_file_behind() {
        const LIMITED: &str = "TERVIN_TEST_SPILL_UNDER_A_SIZE_LIMIT";
        if let Some(dir) = std::env::var_os(LIMITED) {
            let (mut b, pane) = running_in(Path::new(&dir));
            b.consume(&chunk(&pane, &vec![b'A'; MAX_INLINE_OUTPUT + 1]));
            let block = finish(&mut b, &pane);
            assert!(says_it_lost_output(&block), "{:?}", block.note);
            assert_eq!(block.output.spill_path, None);
            return;
        }

        let dir = tempfile::tempdir().unwrap();
        let out = std::process::Command::new("/bin/sh")
            .args([
                "-c",
                "trap '' XFSZ; ulimit -f 1; exec \"$0\" --exact \
                 builder::tests::a_spill_whose_first_write_fails_leaves_no_file_behind",
            ])
            .arg(std::env::current_exe().unwrap())
            .env(LIMITED, dir.path())
            .output()
            .unwrap();
        let said = String::from_utf8_lossy(&out.stdout);
        assert!(said.contains("1 passed"), "{said}");
        let left: Vec<_> = std::fs::read_dir(dir.path()).unwrap().collect();
        assert!(left.is_empty(), "{left:?}");
    }

    /// A chunk crossing the inline cap is written once, and one crossing the ceiling is kept
    /// up to it (#369).
    #[test]
    fn a_chunk_that_crosses_a_cap_is_kept_up_to_it_and_once() {
        let dir = tempfile::tempdir().unwrap();
        let (mut b, pane) = running_in(dir.path());
        let ceiling = MAX_INLINE_OUTPUT + 8192;
        b.max_spill = ceiling as u64;
        let output: Vec<u8> = (b'a'..=b'z').cycle().take(ceiling + 100).collect();
        b.consume(&chunk(&pane, &output[..MAX_INLINE_OUTPUT + 4096]));
        b.consume(&chunk(&pane, &output[MAX_INLINE_OUTPUT + 4096..]));
        b.consume(&chunk(&pane, b"past the ceiling"));
        let block = finish(&mut b, &pane);

        let kept = std::fs::read(block.output.spill_path.as_ref().unwrap()).unwrap();
        assert!(
            kept[..ceiling] == output[..ceiling],
            "the file is not the output"
        );
        let rest = String::from_utf8_lossy(&kept[ceiling..]);
        assert!(rest.starts_with("\n[tervin] output exceeded"), "{rest}");
        assert!(!rest.contains("past the ceiling"));
        assert!(block.output.truncated);
        assert_eq!(block.note, None);
    }

    #[test]
    fn a_full_screen_program_does_not_fill_the_block_with_redraws() {
        // Running `vim` inside a command would otherwise store megabytes of
        // cursor movement as that command's output.
        let (mut b, pane) = builder();
        b.consume(&chunk(
            &pane,
            format!("\x1b]7373;cmd={}\x07\x1b]133;C\x07", b64("vim notes.md")).as_bytes(),
        ));

        // Enter the alternate screen and repaint heavily.
        let redraws = vec![b'\x1b'; 200_000];
        b.consume(&PtyChunk {
            pane_id: pane.clone(),
            bytes: redraws,
            signals: vec![],
            pending_marker: PendingMarker::None,
            mode_changes: vec![],
            queries: Vec::new(),
            color_scheme_updates: false,
            alternate_screen: true,
            signed_marks: Vec::new(),
        });

        // Leave it, then finish the command.
        let events = b.consume(&PtyChunk {
            pane_id: pane.clone(),
            bytes: b"\x1b]133;D;0\x07".to_vec(),
            signals: {
                let mut sc = terminal_core::OscScanner::new();
                sc.feed_indexed(b"\x1b]133;D;0\x07")
                    .into_iter()
                    .filter_map(|hit| {
                        terminal_core::signals::parse(&hit.payload).map(|signal| PositionedSignal {
                            start: hit.start_offset,
                            end: hit.end_offset,
                            signal,
                        })
                    })
                    .collect()
            },
            pending_marker: PendingMarker::None,
            mode_changes: vec![],
            queries: Vec::new(),
            color_scheme_updates: false,
            alternate_screen: false,
            signed_marks: Vec::new(),
        });

        let finished = events
            .iter()
            .find_map(|e| match e {
                BlockEvent::Finished(b) => Some(b),
                _ => None,
            })
            .expect("no Finished event");

        assert_eq!(
            finished.output.total_bytes, 0,
            "redraws must not be captured as Block output"
        );
        // But the Block says what happened rather than looking empty.
        let note = finished.note.as_deref().unwrap_or("");
        assert!(note.contains("full-screen"), "note was {note:?}");
        assert!(
            note.contains("KB") || note.contains("MB"),
            "note was {note:?}"
        );
    }

    /// Every integration state this consumption announced, in order.
    fn integration(events: &[BlockEvent]) -> Vec<PaneIntegration> {
        events
            .iter()
            .filter_map(|e| match e {
                BlockEvent::IntegrationChanged { state, .. } => Some(state.clone()),
                _ => None,
            })
            .collect()
    }

    /// The stream a shell produces for one submitted command that is still running.
    fn submitted(command: &str) -> String {
        format!("\x1b]7373;cmd={}\x07\x1b]133;C\x07", b64(command))
    }

    fn reporting(host: &str) -> PaneIntegration {
        PaneIntegration::Reporting {
            host: host.to_string(),
        }
    }

    /// The same bytes in a pane whose shell signed none of the marks in them.
    fn unsigned(pane: &PaneId, bytes: &[u8]) -> PtyChunk {
        let mut batch = ChunkAssembler::new();
        batch.push(bytes);
        batch.take(pane.clone(), false, false)
    }

    /// A chunk of nothing but signals.
    fn signalled(pane: &PaneId, signals: impl IntoIterator<Item = ShellSignal>) -> PtyChunk {
        let mut chunk = unsigned(pane, b"");
        chunk.signals = signals
            .into_iter()
            .map(|signal| PositionedSignal {
                start: Some(0),
                end: 0,
                signal,
            })
            .collect();
        chunk
    }

    #[test]
    fn an_unsigned_mark_makes_and_ends_no_block() {
        let (mut b, pane) = builder();
        let forged = whole_cycle("npm test");
        let events = b.consume(&unsigned(&pane, forged.as_bytes()));
        assert!(
            !events
                .iter()
                .any(|e| matches!(e, BlockEvent::Started(_) | BlockEvent::Finished(_))),
            "{events:?}"
        );

        // Inside a command, it is what the command printed and says nothing of the pane.
        b.consume(&chunk(&pane, submitted("cat log").as_bytes()));
        let events = b.consume(&unsigned(&pane, forged.as_bytes()));
        assert!(b.open_block_id().is_some(), "a printed mark ended a Block");
        assert!(integration(&events).is_empty(), "{events:?}");
    }

    #[test]
    fn a_shell_whose_marks_are_not_signed_is_said_to_be_unsigned() {
        const PROMPT: &[u8] = b"\x1b]133;A\x07$ \x1b]133;B\x07";
        let (mut b, pane) = builder();
        // A pane whose own shell never signed one.
        let events = b.consume(&unsigned(&pane, PROMPT));
        assert_eq!(integration(&events), vec![PaneIntegration::Unsigned]);
        let events = b.consume(&unsigned(&pane, PROMPT));
        assert!(integration(&events).is_empty(), "said twice");
        // One signed prompt is the way back.
        let events = b.consume(&chunk(&pane, PROMPT));
        assert_eq!(integration(&events), vec![reporting("local")]);

        // A shell the prompt was handed to.
        b.consume(&chunk(&pane, submitted("ssh build-server").as_bytes()));
        let events = b.consume(&unsigned(&pane, PROMPT));
        assert_eq!(
            integration(&events).last(),
            Some(&PaneIntegration::Unsigned),
            "{events:?}"
        );
    }

    #[test]
    fn marks_fish_writes_beside_the_signed_ones_do_not_say_the_pane_is_unsigned() {
        let (mut b, pane) = builder();
        let prompt_start = |prompt_start| ShellSignal::UnsignedMark { prompt_start };
        let events = b.consume(&signalled(
            &pane,
            [
                prompt_start(true),
                ShellSignal::PromptStart,
                ShellSignal::PromptEnd,
                prompt_start(false),
            ],
        ));
        assert!(integration(&events).is_empty(), "{events:?}");
        // fish's own command start, after the signed one of an `ssh`.
        b.consume(&chunk(&pane, submitted("ssh build-server").as_bytes()));
        let events = b.consume(&signalled(&pane, [prompt_start(false)]));
        assert!(integration(&events).is_empty(), "{events:?}");
    }

    #[test]
    fn an_unsigned_directory_names_the_other_machine_until_the_shell_reports_its_own() {
        let (mut b, pane) = builder();
        let away = ShellSignal::Away {
            host: "build-server".to_string(),
            path: "/srv".to_string(),
        };
        let clip = ShellSignal::ClipboardWriteRequested {
            selection: "c".to_string(),
            bytes: b"x".to_vec(),
        };
        let events = b.consume(&signalled(&pane, [away, clip]));
        assert_eq!(b.host(), "build-server");
        assert_eq!(b.cwd(), "/tmp", "an unsigned directory moved the pane");
        assert!(events.iter().any(
            |e| matches!(e, BlockEvent::ClipboardRequested { host, .. } if host == "build-server")
        ));
        // A Block is this machine's until its shell says otherwise.
        let events = b.consume(&chunk(&pane, submitted("make").as_bytes()));
        assert!(events
            .iter()
            .any(|e| matches!(e, BlockEvent::Started(block) if block.host == "local")));

        b.consume(&chunk(&pane, b"\x1b]7;file://localhost/home\x07"));
        assert_eq!((b.host(), b.cwd()), ("local", "/home"));
    }

    /// #932: a far shell that says nothing is not this machine.
    #[test]
    fn a_pane_handed_to_a_silent_host_is_nowhere_known_until_its_own_shell_reports() {
        for line in [
            "ssh build-1",
            "exec ssh -p 22 me@build-1",
            "cd /srv && ssh build-1",
            "gcloud compute ssh vm",
            "prod",
        ] {
            let (mut b, pane) = builder();
            b.set_expand(Arc::new(|line| line.replace("prod", "ssh prod")));
            b.consume(&chunk(
                &pane,
                b"\x1b]7;file://localhost/a\x07\x1b]133;A\x07",
            ));
            assert_eq!(b.host(), LOCAL_HOST);
            let events = b.consume(&chunk(&pane, submitted(line).as_bytes()));
            // The `ssh` itself ran here.
            assert!(events
                .iter()
                .any(|e| matches!(e, BlockEvent::Started(block) if block.host == "local")));
            b.consume(&chunk(&pane, b"far$ "));
            assert_eq!(b.host(), "", "{line}");
            // Its end is written by the shell here.
            b.consume(&chunk(&pane, b"\x1b]133;D;0\x07"));
            assert_eq!(b.host(), LOCAL_HOST, "{line}");
        }
        for line in [
            "make",
            "docker exec -it ssh-box sh",
            "sudo -i",
            "cat ~/.ssh/config",
        ] {
            let (mut b, pane) = builder();
            b.consume(&chunk(&pane, submitted(line).as_bytes()));
            assert_eq!(b.host(), LOCAL_HOST, "{line}");
        }
    }

    #[test]
    fn a_pane_opened_on_a_host_is_never_put_back_here_by_what_the_far_side_says() {
        let argv = |words: &[&str]| words.iter().map(|w| w.to_string()).collect::<Vec<_>>();
        for launch in [
            argv(&["ssh", "-t", "build-1"]),
            argv(&["/usr/bin/env", "/usr/bin/ssh", "build-1"]),
            argv(&["zsh", "-c", "ssh build-1"]),
        ] {
            let (mut b, pane) = builder();
            b.set_launch_place(&launch);
            let home = b.cwd().to_string();
            assert!(!home.is_empty());
            assert_eq!(b.host(), "", "{launch:?}");
            // No secret in this pane, so its directory reports are taken unsigned.
            let events = b.consume(&chunk(&pane, b"\x1b]7;file://localhost/srv\x07"));
            assert_eq!(b.host(), "", "{launch:?}");
            // Nor does it move the pane out of the denies of the directory it was opened in.
            assert_eq!(b.cwd(), home, "{launch:?}");
            // Nor is that directory told to the window as one of this machine's.
            assert!(!events
                .iter()
                .any(|e| matches!(e, BlockEvent::CwdChanged { .. })));
            b.consume(&chunk(&pane, b"\x1b]7;file://build-1/srv\x07"));
            assert_eq!(b.host(), "build-1", "{launch:?}");
            b.consume(&chunk(&pane, b"\x1b]7;file://localhost/srv\x07"));
            assert_eq!(b.host(), "", "{launch:?}");
        }
        for launch in [argv(&["zsh", "-l"]), argv(&["claude", "explain ssh to me"])] {
            let (mut b, _pane) = builder();
            b.set_launch_place(&launch);
            assert_eq!(b.host(), LOCAL_HOST, "{launch:?}");
        }
    }

    /// What ran in it before this process is not known, so an `ssh` may be holding it.
    #[test]
    fn a_pane_taken_back_is_placed_by_its_shells_next_prompt() {
        let (mut b, pane) = builder();
        b.set_place_unseen();
        b.consume(&chunk(&pane, b"far$ "));
        assert_eq!(b.host(), "");
        let events = b.consume(&chunk(
            &pane,
            b"\x1b]7;file://localhost/a\x07\x1b]133;A\x07",
        ));
        assert!(!events
            .iter()
            .any(|e| matches!(e, BlockEvent::CwdChanged { .. })));
        assert_eq!((b.host(), b.standing()), ("", None));
        let events = b.consume(&chunk(&pane, b"$ \x1b]133;B\x07"));
        assert_eq!((b.host(), b.cwd()), (LOCAL_HOST, "/a"));
        assert_eq!(b.standing(), Some((LOCAL_HOST, "/a")));
        assert!(events
            .iter()
            .any(|e| matches!(e, BlockEvent::CwdChanged { cwd, host: None, .. } if cwd == "/a")));
    }

    /// The hook marks a prompt as it loads, and `.zlogin` runs after it.
    #[test]
    fn a_startup_file_that_goes_to_a_host_leaves_the_pane_unplaced() {
        let (mut b, pane) = builder();
        b.set_place_unseen();
        let mark = b"\x1b]7;file://localhost/a\x07\x1b]133;A\x07";
        b.consume(&chunk(&pane, mark));
        b.consume(&chunk(&pane, b"far$ "));
        assert_eq!((b.host(), b.standing()), ("", None));
        // The `ssh` ended, and this is the shell's first prompt.
        b.consume(&chunk(&pane, mark));
        assert_eq!((b.host(), b.cwd()), (LOCAL_HOST, "/a"));
    }

    #[test]
    fn a_line_whose_text_did_not_arrive_leaves_the_pane_unplaced_until_it_ends() {
        let (mut b, pane) = builder();
        b.consume(&chunk(&pane, b"\x1b]133;A\x07\x1b]133;C\x07"));
        assert_eq!(b.host(), "");
        b.consume(&chunk(&pane, b"\x1b]133;D;0\x07"));
        assert_eq!(b.host(), LOCAL_HOST);
    }

    #[test]
    fn a_pane_whose_secret_was_printed_keeps_no_name_a_host_gave_before() {
        let (mut b, pane) = builder();
        let away = ShellSignal::Away {
            host: "build-1".into(),
            path: "/srv".into(),
        };
        b.consume(&signalled(&pane, [away, ShellSignal::SecretPrinted]));
        assert_eq!(b.host(), "");
    }

    #[test]
    fn a_shell_that_printed_its_secret_is_said_to_have() {
        let (mut b, pane) = builder();
        b.consume(&chunk(&pane, submitted("set").as_bytes()));
        let events = b.consume(&signalled(
            &pane,
            [
                ShellSignal::CommandFinished { exit_code: Some(0) },
                ShellSignal::SecretPrinted,
            ],
        ));
        assert!(events.iter().any(|e| matches!(e, BlockEvent::Finished(_))));
        assert_eq!(integration(&events), vec![PaneIntegration::SecretPrinted]);
    }

    #[test]
    fn what_a_pane_runs_in_is_this_shells_and_goes_while_another_has_the_prompt() {
        let told = |events: &[BlockEvent]| {
            events
                .iter()
                .filter(|e| matches!(e, BlockEvent::RunsIn { .. }))
                .count()
        };
        let venv = |b: &BlockBuilder| b.runs_in().map(|r| r.venv.clone());
        let prompt =
            b"\x1b]7373;venv=/w/.venv;conda=;node=;kube=\x07\x1b]133;A\x07$ \x1b]133;B\x07";
        // A container and a second shell are on this machine and are still not this shell; the last
        // is a line that only may go to another one.
        for away in [
            "ssh build-server",
            "docker exec -it api sh",
            "bash",
            "cd /srv && ssh prod",
        ] {
            let (mut b, pane) = builder();
            assert_eq!(b.runs_in(), None, "nothing was said yet");
            assert_eq!(told(&b.consume(&chunk(&pane, prompt))), 1);
            assert_eq!(venv(&b).as_deref(), Some("/w/.venv"));

            // It stays for as long as an ordinary command runs.
            b.consume(&chunk(&pane, submitted("make").as_bytes()));
            assert!(venv(&b).is_some());
            b.consume(&chunk(&pane, b"\x1b]133;D;0\x07"));
            b.consume(&chunk(&pane, prompt));

            let left = b.consume(&chunk(&pane, submitted(away).as_bytes()));
            assert_eq!((venv(&b), told(&left)), (None, 1), "{away}");
            b.consume(&chunk(&pane, b"\x1b]133;D;0\x07"));
            b.consume(&chunk(&pane, prompt));
            assert_eq!(venv(&b).as_deref(), Some("/w/.venv"), "{away}");
        }

        // One whose command line says nothing is seen when it draws a prompt of its own.
        let (mut b, pane) = builder();
        b.consume(&chunk(&pane, prompt));
        b.consume(&chunk(&pane, submitted("./enter").as_bytes()));
        assert!(venv(&b).is_some());
        let events = b.consume(&PtyChunk {
            signals: vec![PositionedSignal {
                start: Some(0),
                end: 0,
                signal: ShellSignal::UnsignedMark { prompt_start: true },
            }],
            ..chunk(&pane, b"")
        });
        assert_eq!((venv(&b), told(&events)), (None, 1));

        // PowerShell names a command after it ended, so from a Return on nobody knows.
        let (mut b, pane) = builder();
        let late = b"\x1b]7373;venv=/w/.venv;late=1\x07\x1b]133;A\x07$ \x1b]133;B\x07";
        b.consume(&chunk(&pane, late));
        assert!(venv(&b).is_some());
        b.return_written();
        assert_eq!(told(&b.consume(&chunk(&pane, b"welcome to build\r\n"))), 1);
        assert_eq!(venv(&b), None);
        b.consume(&chunk(&pane, late));
        assert!(venv(&b).is_some());
    }

    #[test]
    fn a_pane_handed_to_an_unhooked_shell_says_so_and_says_when_it_is_back() {
        let (mut b, pane) = builder();

        // An ordinary local command changes nothing about what the pane can see, and
        // must not spend an event per command saying so.
        let quiet = b.consume(&chunk(
            &pane,
            format!(
                "{}hi\r\n\x1b]133;D;0\x07\x1b]133;A\x07",
                submitted("echo hi")
            )
            .as_bytes(),
        ));
        assert!(
            integration(&quiet).is_empty(),
            "a local command announced a change: {:?}",
            integration(&quiet)
        );

        // `ssh build-server` with no remote command: after this, the prompt belongs
        // to a shell Tervin did not launch. Nothing has been heard from it yet, so
        // this is still only what the command line said.
        let entering = b.consume(&chunk(&pane, submitted("ssh build-server").as_bytes()));
        match integration(&entering).as_slice() {
            [PaneIntegration::Entered { env, command }] => {
                assert_eq!(env.kind, crate::NestedKind::Ssh);
                assert_eq!(env.target.as_deref(), Some("build-server"));
                assert_eq!(command, "ssh build-server");
            }
            other => panic!("expected one hypothesis, got {other:?}"),
        }

        // The far side answers with bytes and no mark. That is the confirmation, and
        // it is what makes this deterministic: no clock decides it, the far side does.
        let confirmed = b.consume(&chunk(&pane, b"Last login: Tue Aug 12\r\nbuild-server% "));
        match integration(&confirmed).as_slice() {
            [PaneIntegration::Unreported { env, command }] => {
                assert_eq!(env.kind, crate::NestedKind::Ssh);
                assert_eq!(command, "ssh build-server");
            }
            other => panic!("expected the confirmation, got {other:?}"),
        }

        // Everything after it is the same state, and saying it again per chunk would
        // put an IPC message on every line of remote output.
        let more = b.consume(&chunk(&pane, b"total 0\r\ndrwxr-xr-x  2 deploy\r\n"));
        assert!(
            integration(&more).is_empty(),
            "the same state was announced twice: {:?}",
            integration(&more)
        );

        // `exit`: ssh ends and the local shell draws its prompt. The mark it draws
        // with is the evidence that this pane can see again.
        let back = b.consume(&chunk(&pane, b"\x1b]133;A\x07"));
        assert_eq!(integration(&back), vec![reporting("local")]);
    }

    #[test]
    fn a_far_side_that_reports_corrects_the_guess_rather_than_being_called_blind() {
        // The case that makes `Entered` a separate state rather than an immediate
        // verdict: with the hook installed on the far side, the pane is not blind at
        // all, and the only honest way to find out is to let it answer.
        let (mut b, pane) = builder();
        b.consume(&chunk(&pane, submitted("ssh build-server").as_bytes()));

        // The remote hook's own precmd: its directory, then its prompt mark.
        let answered = b.consume(&chunk(
            &pane,
            b"\x1b]7;file://build-server-07/srv\x07\x1b]133;A\x07",
        ));
        assert_eq!(
            integration(&answered),
            vec![reporting("build-server-07")],
            "a host that reports was still described as unreported"
        );
    }

    #[test]
    fn a_full_screen_program_is_not_a_shell_boundary_and_announces_nothing() {
        // `vim` takes the screen, not the prompt. Its redraws are the loudest thing
        // in the byte stream, and if they counted as "output from inside a command
        // that took the prompt" every editor session would announce a lost pane.
        let (mut b, pane) = builder();
        let start = b.consume(&chunk(&pane, submitted("vim notes.md").as_bytes()));
        assert!(integration(&start).is_empty());

        let redraws = b.consume(&PtyChunk {
            pane_id: pane.clone(),
            bytes: vec![b'\x1b'; 8192],
            signals: vec![],
            pending_marker: PendingMarker::None,
            mode_changes: vec![],
            queries: Vec::new(),
            color_scheme_updates: false,
            alternate_screen: true,
            signed_marks: Vec::new(),
        });
        assert!(integration(&redraws).is_empty());

        let done = b.consume(&chunk(&pane, b"\x1b]133;D;0\x07"));
        assert!(
            integration(&done).is_empty(),
            "editing a file changed what the pane claims to see: {:?}",
            integration(&done)
        );
    }

    #[test]
    fn a_host_a_command_line_named_never_becomes_the_panes_host() {
        // The line between the two halves of this feature. `ssh build-server` is a
        // claim made by text a user typed; OSC 7 is a report from a shell that is
        // running. Only the second may name a Block, or a typo in a command line
        // would file work against a machine that was never contacted.
        let (mut b, pane) = builder();
        b.consume(&chunk(&pane, submitted("ssh build-server").as_bytes()));
        let confirmed = b.consume(&chunk(&pane, b"build-server% "));
        assert!(matches!(
            integration(&confirmed).as_slice(),
            [PaneIntegration::Unreported { env, .. }]
                if env.target.as_deref() == Some("build-server")
        ));

        // Back at the local prompt, with no OSC 7 having said anything else: the
        // pane reports for this machine, and so does the next Block.
        let back = b.consume(&chunk(&pane, b"\x1b]133;D;0\x07\x1b]133;A\x07"));
        assert_eq!(integration(&back), vec![reporting("local")]);

        let events = b.consume(&chunk(
            &pane,
            format!("{}\x1b]133;D;0\x07", submitted("pwd")).as_bytes(),
        ));
        let finished = events
            .iter()
            .find_map(|e| match e {
                BlockEvent::Finished(b) => Some(b),
                _ => None,
            })
            .expect("no Finished event");
        assert_eq!(finished.host, "local");
    }

    /// One healthy prompt cycle: a prompt drawn, its end marked, a command, its status.
    ///
    /// Written out because the tests below are about what is *missing* from it, and a
    /// fixture that quietly left out `133;B` would be asserting the defect rather than
    /// the repair.
    fn whole_cycle(command: &str) -> String {
        format!(
            "\x1b]133;A\x07$ \x1b]133;B\x07{command}\r\n{}ok\r\n\x1b]133;D;0\x07",
            submitted(command)
        )
    }

    #[test]
    fn a_directory_report_alone_is_not_a_pane_that_reports_its_commands() {
        let (mut b, pane) = builder();
        b.consume(&chunk(&pane, b"\x1b]7;file://localhost/tmp\x07"));
        assert!(b.is_synced());
        assert!(!b.reports_commands());
        b.consume(&chunk(&pane, whole_cycle("echo hi").as_bytes()));
        assert!(b.reports_commands());
    }

    #[test]
    fn a_prompt_that_stops_marking_where_it_ends_is_announced_rather_than_left_reporting() {
        // The defect this state exists for. A prompt framework that rebuilds the prompt
        // string after Tervin appended to it takes `133;B` with it, and `133;A`, `133;C`
        // and `133;D` all keep arriving — so every signal the pane used to read as
        // health is still there while the well has stopped drawing anything.
        let (mut b, pane) = builder();
        assert!(
            integration(&b.consume(&chunk(&pane, whole_cycle("echo hi").as_bytes()))).is_empty()
        );

        // The same cycle with the end mark gone. The prompt is drawn, the command is
        // echoed, and `133;C` arrives with no `133;B` behind it.
        let lost = b.consume(&chunk(
            &pane,
            format!("\x1b]133;A\x07$ ls\r\n{}", submitted("ls")).as_bytes(),
        ));
        assert_eq!(
            integration(&lost),
            vec![PaneIntegration::Partial {
                missing: MissingMark::PromptEnd,
                host: "local".to_string(),
            }],
            "a prompt that lost its end mark went on reporting"
        );

        // And the Block is still forming, which is why this may not borrow the sentence
        // the unreported states use: what is lost is where it goes, not whether it exists.
        let done = b.consume(&chunk(&pane, b"a b c\r\n\x1b]133;D;0\x07"));
        assert!(
            done.iter()
                .any(|e| matches!(e, BlockEvent::Finished(block) if block.command == "ls")),
            "the Block stopped forming, so the state above is describing the wrong loss"
        );

        // Said once. The marks that keep arriving are not evidence about the one that
        // does not, and a pane that re-announced this per prompt would spend an IPC
        // message a command saying nothing had changed.
        let again = b.consume(&chunk(
            &pane,
            format!(
                "\x1b]133;A\x07$ pwd\r\n{}\x1b]133;D;0\x07",
                submitted("pwd")
            )
            .as_bytes(),
        ));
        assert!(
            integration(&again).is_empty(),
            "the same absence was announced twice: {:?}",
            integration(&again)
        );

        // One thing takes it back, and it is the mark itself.
        let back = b.consume(&chunk(&pane, b"\x1b]133;A\x07$ \x1b]133;B\x07"));
        assert_eq!(integration(&back), vec![reporting("local")]);
    }

    #[test]
    fn a_shell_whose_only_surviving_mark_is_the_prompt_start_stops_being_read_as_healthy() {
        // macOS's `/bin/bash`: a prompt framework installs a `DEBUG` trap before the
        // hook loads, the hook's own trap is discarded, and `133;B`, `133;C` and
        // `133;D` all go. `133;A` arrives from `PROMPT_COMMAND` regardless — and it
        // was, on its own, enough for the pane to claim it was recording every line
        // while nothing at all was being recorded.
        let (mut b, pane) = builder();
        assert!(
            integration(&b.consume(&chunk(&pane, whole_cycle("echo hi").as_bytes()))).is_empty()
        );

        // A prompt, what the user typed, what it printed, and the next prompt. No
        // mark in any of it but the one that opens and closes the cycle. Two of them,
        // because one is what a bare Return produces on a shell that is still marking
        // commands — see `SILENT_CYCLES_BEFORE_BLIND`.
        let first = b.consume(&chunk(
            &pane,
            b"\x1b]133;A\x07$ date\r\nTue Sep 19\r\n\x1b]133;A\x07",
        ));
        assert!(
            integration(&first).is_empty(),
            "one quiet prompt cycle was enough to claim a shell had gone blind: {:?}",
            integration(&first)
        );

        let blind = b.consume(&chunk(&pane, b"$ uname\r\nDarwin\r\n\x1b]133;A\x07"));
        assert_eq!(
            integration(&blind),
            vec![PaneIntegration::Partial {
                missing: MissingMark::CommandBoundary,
                host: "local".to_string(),
            }],
            "a pane recording nothing went on claiming to record"
        );

        // Nothing was recorded, which is the half of this the sentence has to carry.
        assert!(
            !first.iter().any(|e| matches!(e, BlockEvent::Started(_)))
                && !blind.iter().any(|e| matches!(e, BlockEvent::Started(_))),
            "a Block formed without a command mark"
        );
    }

    #[test]
    fn a_prompt_start_with_nothing_drawn_after_it_is_not_read_as_a_prompt_that_lost_a_mark() {
        // Two `133;A` in a row is what every pane sends at startup: the hook emits one
        // as its last act and `precmd` emits another before the prompt is drawn. No
        // prompt was displayed in that window, so nothing can be missing from it — and
        // a real zsh does not leave it empty either. It writes its partial-line
        // indicator there, which is why the window is excluded by its position rather
        // than by being quiet; the bytes below are what `tervin.zsh` produces on a
        // machine whose last output did not end in a newline.
        let (mut b, pane) = builder();
        let startup = b.consume(&chunk(
            &pane,
            b"\x1b]7;file://local/tmp\x07\x1b]133;A\x07\x1b[1m\x1b[7m%\x1b[27m\x1b[0m  \r \r\x1b]133;A\x07$ \x1b]133;B\x07",
        ));
        assert!(
            !startup.iter().any(|e| matches!(
                e,
                BlockEvent::IntegrationChanged {
                    state: PaneIntegration::Partial { .. },
                    ..
                }
            )),
            "a pane opened by claiming a mark was missing: {:?}",
            integration(&startup)
        );

        // And a bare Return, which produces a cycle with a prompt and no command in
        // it, is not the same observation either: the end mark arrived.
        let bare = b.consume(&chunk(&pane, b"\r\n\x1b]133;A\x07$ \x1b]133;B\x07"));
        assert!(
            integration(&bare).is_empty(),
            "pressing Return at a healthy prompt was read as a loss: {:?}",
            integration(&bare)
        );
    }

    #[test]
    fn a_directory_report_from_a_shell_tervin_cannot_see_is_not_evidence_of_integration() {
        // Shells announce their directory without being asked — a stock Linux zsh
        // does it from `/etc/profile.d` — and none of that produces a Block. Reading
        // OSC 7 as integration would upgrade the pane on someone else's
        // configuration rather than on anything Tervin observed.
        let (mut b, pane) = builder();
        b.consume(&chunk(&pane, submitted("ssh build-server").as_bytes()));
        b.consume(&chunk(&pane, b"build-server% "));

        let cwd = b.consume(&chunk(&pane, b"\x1b]7;file://build-server-07/srv\x07"));
        assert!(
            integration(&cwd).is_empty(),
            "a directory report was taken as integration: {:?}",
            integration(&cwd)
        );

        // A real mark, and only then: the host it reports for is the one OSC 7 gave,
        // because that is the one a running shell stated.
        let mark = b.consume(&chunk(&pane, b"\x1b]133;A\x07"));
        assert_eq!(integration(&mark), vec![reporting("build-server-07")]);
    }

    #[test]
    fn a_nested_shell_is_announced_before_the_first_command_is_lost_in_it() {
        // The local case, and the one a person hits without meaning to. `zsh` inside
        // an injected pane starts a shell that reads the user's own configuration —
        // Tervin restores `ZDOTDIR` on purpose — so the hook is not there and every
        // command typed from here forms no Block. The pane says that before the
        // first one is lost rather than after several have been.
        let (mut b, pane) = builder();
        let entering = b.consume(&chunk(&pane, submitted("zsh").as_bytes()));
        assert!(matches!(
            integration(&entering).as_slice(),
            [PaneIntegration::Entered { env, .. }] if env.kind == crate::NestedKind::Subshell
        ));

        let confirmed = b.consume(&chunk(&pane, b"dev@mac ~ %% "));
        assert!(matches!(
            integration(&confirmed).as_slice(),
            [PaneIntegration::Unreported { env, .. }] if env.kind == crate::NestedKind::Subshell
        ));

        // `exit`, and the outer shell reports the nested shell's own status.
        let back = b.consume(&chunk(&pane, b"\x1b]133;D;0\x07"));
        assert_eq!(integration(&back), vec![reporting("local")]);
    }

    #[test]
    fn a_pane_opened_as_an_ssh_connection_says_no_blocks_without_a_local_shell_to_say_it() {
        // The app's own connect path, and the one that had no voice at all: a pane
        // launched as `ssh` has no local shell, so no `133;C` ever opens a Block and
        // `start_command` — the only other way into `Entered` — never runs. The pane
        // stayed in its initial `Reporting { local }` for ever while reporting
        // nothing, which is the one state that must never be reached by assumption.
        let (mut b, pane) = builder();
        let argv: Vec<String> = ["ssh", "-t", "-o", "SendEnv=LC_TERVIN", "build-server"]
            .iter()
            .map(|s| s.to_string())
            .collect();
        b.set_launch_command(&argv);

        // Seeding announces nothing: nothing has come back yet, and `ssh` may be
        // reaching a host that has the hook.
        assert!(b.consume(&chunk(&pane, b"")).is_empty());

        // The far side's first bytes with no mark among them are the observation.
        let confirmed = b.consume(&chunk(&pane, b"deploy@build-server:~$ "));
        match integration(&confirmed).as_slice() {
            [PaneIntegration::Unreported { env, command }] => {
                assert_eq!(env.kind, crate::NestedKind::Ssh);
                assert_eq!(env.target.as_deref(), Some("build-server"));
                assert_eq!(command, "ssh -t -o SendEnv=LC_TERVIN build-server");
            }
            other => panic!("an ssh pane never said Blocks were not forming: {other:?}"),
        }
    }

    #[test]
    fn a_far_side_that_already_has_the_hook_corrects_the_launch_command_before_it_is_shown() {
        // The other half of the reason `set_launch_command` assigns rather than
        // announces. A host with the hook installed marks its first prompt, and the
        // pane must never have claimed otherwise — an offer to install what is
        // already there is a question with no true answer.
        let (mut b, pane) = builder();
        b.set_launch_command(&["ssh".to_string(), "build-server".to_string()]);

        let marked = b.consume(&chunk(&pane, b"\x1b]133;A\x07"));
        assert_eq!(integration(&marked), vec![reporting("local")]);
    }

    #[test]
    fn a_pane_opened_on_a_program_that_is_not_a_handoff_is_left_alone() {
        // tmux starts a shell that re-reads this pane's environment, which is where
        // the injected hook lives, and an agent CLI has no prompt at all. Seeding
        // either would put a permanent "no Blocks" on a pane that reports fine.
        for argv in [vec!["tmux", "new-session", "-A"], vec!["claude"]] {
            let (mut b, pane) = builder();
            b.set_launch_command(&argv.iter().map(|s| s.to_string()).collect::<Vec<_>>());
            let output = b.consume(&chunk(&pane, b"some output\r\n"));
            assert!(
                integration(&output).is_empty(),
                "{argv:?} was read as a handoff: {:?}",
                integration(&output)
            );
        }
    }

    /// A compiled set from `(name, pattern)` pairs, as `set_triggers` takes it.
    fn triggers(patterns: &[(&str, &str)]) -> Arc<CompiledTriggers> {
        let list: Vec<crate::Trigger> = patterns
            .iter()
            .map(|(name, pattern)| crate::Trigger::new(*name, *pattern))
            .collect();
        let (compiled, problems) = CompiledTriggers::compile(&list);
        assert!(problems.is_empty(), "unexpected problems: {problems:?}");
        Arc::new(compiled)
    }

    /// Every match this consumption reported, as (trigger, line, text).
    fn fired(events: &[BlockEvent]) -> Vec<(String, Option<u32>, String)> {
        events
            .iter()
            .filter_map(|e| match e {
                BlockEvent::TriggerFired {
                    trigger,
                    line,
                    text,
                    ..
                } => Some((trigger.name.clone(), *line, text.clone())),
                _ => None,
            })
            .collect()
    }

    /// The Block each match named, in order.
    fn fired_blocks(events: &[BlockEvent]) -> Vec<Option<BlockId>> {
        events
            .iter()
            .filter_map(|e| match e {
                BlockEvent::TriggerFired { block_id, .. } => Some(block_id.clone()),
                _ => None,
            })
            .collect()
    }

    #[test]
    fn a_match_carries_the_trigger_and_the_read_of_the_project_it_came_from() {
        // #470, #471: by the time it is handled both may be another project's.
        let mine = crate::Trigger::new("Mine", "error");
        let theirs = crate::Trigger {
            source: TriggerSource::Project,
            ..crate::Trigger::new("Theirs", "error")
        };
        let read = ProjectRead {
            key: "/work/a".to_string(),
            digest: "d1".to_string(),
        };
        let (mut compiled, _) = CompiledTriggers::compile(&[mine.clone(), theirs.clone()]);
        compiled.project = Some(read.clone());
        let (mut b, pane) = builder();
        b.set_triggers(Arc::new(compiled));

        let events = b.consume(&chunk(&pane, b"error: no\r\n"));
        let carried: Vec<_> = events
            .iter()
            .filter_map(|e| match e {
                BlockEvent::TriggerFired {
                    trigger, project, ..
                } => Some((trigger.as_ref().clone(), project.clone())),
                _ => None,
            })
            .collect();
        assert_eq!(carried, [(mine, None), (theirs, Some(read))]);
    }

    #[test]
    fn a_match_inside_a_command_names_the_open_block_and_the_line_within_it() {
        // Both halves of what makes a hit findable. The Block is where the output was
        // stored, and the line number is counted the way `block_output` numbers it —
        // from the first line the command printed, not from the first line this pane
        // has ever shown.
        let (mut b, pane) = builder();
        b.set_triggers(triggers(&[("Rust error", r"^error\[E\d+\]:")]));

        // A prompt first, so the count has something to be wrong by if it were not
        // restarted where the Block starts.
        b.consume(&chunk(&pane, b"\x1b]133;A\x07dev@mac ~ % cargo build\r\n"));

        let events = b.consume(&chunk(
            &pane,
            format!(
                "\x1b]7373;cmd={}\x07\x1b]133;C\x07error[E0308]: mismatched types\r\n   --> src/a.rs:3:9\r\n\x1b]133;D;101\x07",
                b64("cargo build")
            )
            .as_bytes(),
        ));

        assert_eq!(
            fired(&events),
            vec![(
                "Rust error".to_string(),
                Some(1),
                "error[E0308]: mismatched types".to_string()
            )]
        );

        let started = events
            .iter()
            .find_map(|e| match e {
                BlockEvent::Started(block) => Some(block.id.clone()),
                _ => None,
            })
            .expect("no Started event");
        assert_eq!(fired_blocks(&events), vec![Some(started)]);
    }

    #[test]
    fn a_pane_that_never_opens_a_block_still_fires_and_names_no_line() {
        // The `ssh build-server` pane, which has no local shell to bracket anything and
        // will never produce a Block. A trigger is the only thing watching that output,
        // so it has to fire — and it has to say plainly that there is no row to point
        // at, rather than reporting the pane's own running count as though there were.
        let (mut b, pane) = builder();
        b.set_triggers(triggers(&[("Rust error", "^error:")]));
        b.set_launch_command(&["ssh".to_string(), "build-server".to_string()]);

        let events = b.consume(&chunk(&pane, b"building\r\nerror: mismatched types\r\n"));

        assert_eq!(
            fired(&events),
            vec![(
                "Rust error".to_string(),
                None,
                "error: mismatched types".to_string()
            )]
        );
        assert_eq!(fired_blocks(&events), vec![None]);
        assert!(b.open_block_id().is_none(), "a Block formed after all");
    }

    #[test]
    fn a_full_screen_program_fires_nothing_while_it_owns_the_screen() {
        // `less` on a build log paints the word `error:` onto the screen over and over
        // as someone scrolls. Those bytes are a repaint, not output, and matching them
        // would fire a trigger per keystroke — which is why capture stops here too.
        let (mut b, pane) = builder();
        b.set_triggers(triggers(&[("Rust error", "^error:")]));

        let while_up = b.consume(&PtyChunk {
            pane_id: pane.clone(),
            bytes: b"error: mismatched types\r\n".to_vec(),
            signals: vec![],
            pending_marker: PendingMarker::None,
            mode_changes: vec![],
            queries: Vec::new(),
            color_scheme_updates: false,
            alternate_screen: true,
            signed_marks: Vec::new(),
        });
        assert!(
            fired(&while_up).is_empty(),
            "a repaint fired a trigger: {:?}",
            fired(&while_up)
        );

        // And the negative above is not vacuous: the same line, once the program has
        // given the screen back, is a match.
        let after = b.consume(&chunk(&pane, b"error: mismatched types\r\n"));
        assert_eq!(fired(&after).len(), 1, "{:?}", fired(&after));
    }

    #[test]
    fn a_pattern_cannot_match_the_marker_bytes_the_builder_removed() {
        // Why matching lives here and not in the PTY pump. Tervin's own OSC sequences
        // are split out of the byte stream at this point, so a trigger sees what a
        // reader saw. Written against the two the shell hook sends on every command: a
        // pattern that could match those would fire on every command in every pane.
        let (mut b, pane) = builder();
        b.set_triggers(triggers(&[
            ("Prompt mark", "133;"),
            ("Command mark", "7373"),
            ("Real output", "^hello$"),
        ]));

        let events = b.consume(&chunk(
            &pane,
            format!(
                "\x1b]7373;cmd={}\x07\x1b]133;C\x07hello\r\n\x1b]133;D;0\x07",
                b64("echo hello")
            )
            .as_bytes(),
        ));

        assert_eq!(
            fired(&events),
            vec![("Real output".to_string(), Some(1), "hello".to_string())],
            "a marker Tervin wrote reached a user's pattern"
        );
    }

    #[test]
    fn the_last_line_of_a_command_fires_even_without_a_newline_after_it() {
        // `printf 'error: no newline'` is output, and it is the line a person is most
        // likely to be watching for: the one a command ended on.
        let (mut b, pane) = builder();
        b.set_triggers(triggers(&[("Rust error", "^error:")]));

        let running = b.consume(&chunk(
            &pane,
            format!(
                "\x1b]7373;cmd={}\x07\x1b]133;C\x07error: no newline",
                b64("printf 'error: no newline'")
            )
            .as_bytes(),
        ));
        assert!(fired(&running).is_empty(), "fired on an unfinished line");

        let done = b.consume(&chunk(&pane, b"\x1b]133;D;1\x07"));
        assert_eq!(
            fired(&done),
            vec![(
                "Rust error".to_string(),
                Some(1),
                "error: no newline".to_string()
            )]
        );
    }

    #[test]
    fn a_flood_of_matches_is_capped_and_what_was_not_reported_is_counted() {
        // The cliff the spec asks not to leave unstated, at the place it is actually
        // paid: one builder per pane, on the pump thread. A trigger on a word every
        // line of a build contains must not hand the interface a hit per line — and
        // what it dropped is a number, never silence.
        let (mut b, pane) = builder();
        b.set_triggers(triggers(&[("Every line", "line")]));

        let flood: String = (0..20_000).map(|i| format!("line {i}\r\n")).collect();
        let events = b.consume(&chunk(&pane, flood.as_bytes()));

        let hits = fired(&events).len() as u32;
        let suppressed: u32 = events
            .iter()
            .filter_map(|e| match e {
                BlockEvent::TriggersSuppressed { count, .. } => Some(*count),
                _ => None,
            })
            .sum();

        assert!(hits < 20_000, "every one of 20,000 matches was reported");
        assert!(suppressed > 0, "the cap dropped nothing but reported none");
        assert_eq!(
            hits + suppressed,
            20_000,
            "matches went missing without being counted"
        );
        // What got through is the start of the flood, so the first thing that went
        // wrong is what is reported rather than the last.
        assert_eq!(fired(&events)[0].2, "line 0");
    }

    #[test]
    fn a_set_swapped_under_an_open_pane_replaces_what_that_pane_matches() {
        // A pane holding its own copy of the set would go on firing a trigger the user
        // deleted for as long as it stayed open, which is why the set is shared and
        // replaceable rather than passed to the constructor.
        let (mut b, pane) = builder();
        b.set_triggers(triggers(&[("Rust error", "^error:")]));
        assert_eq!(fired(&b.consume(&chunk(&pane, b"error: one\r\n"))).len(), 1);

        b.set_triggers(triggers(&[("Warning", "^warning:")]));
        let after = b.consume(&chunk(&pane, b"error: two\r\nwarning: three\r\n"));
        assert_eq!(
            fired(&after),
            vec![("Warning".to_string(), None, "warning: three".to_string())],
            "the deleted trigger was still matching"
        );
    }

    #[test]
    fn a_pane_with_no_triggers_reports_nothing_and_still_builds_blocks() {
        // The default state of every pane, and the one that must cost nothing visible.
        let (mut b, pane) = builder();
        let events = b.consume(&chunk(
            &pane,
            format!(
                "\x1b]7373;cmd={}\x07\x1b]133;C\x07error: nobody is watching\r\n\x1b]133;D;1\x07",
                b64("cargo build")
            )
            .as_bytes(),
        ));

        assert!(fired(&events).is_empty());
        let finished = events
            .iter()
            .find_map(|e| match e {
                BlockEvent::Finished(block) => Some(block),
                _ => None,
            })
            .expect("no Finished event");
        assert_eq!(finished.output.inline, b"error: nobody is watching\r\n");
    }

    #[test]
    fn parses_diagnostics_from_captured_output() {
        let (mut b, pane) = builder();
        let stream = format!(
            "\x1b]7373;cmd={}\x07\x1b]133;C\x07error[E0308]: mismatched types\n  --> src/a.rs:3:9\n\x1b]133;D;101\x07",
            b64("cargo build")
        );
        let events = b.consume(&chunk(&pane, stream.as_bytes()));
        let finished = events
            .iter()
            .find_map(|e| match e {
                BlockEvent::Finished(b) => Some(b),
                _ => None,
            })
            .unwrap();
        assert_eq!(finished.parsed.error_count, 1);
        assert_eq!(finished.parsed.diagnostics[0].line, Some(3));
        assert!(finished.is_notable());
    }
}
