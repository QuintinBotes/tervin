//! Origins: the mark an unattended dispatch leaves so the ledger can name who asked.
//!
//! A Block carries a `thread_id` when an agent ran it and carries nothing when anything
//! else did, so [`crate::ledger`]'s `actor_of` had exactly two answers and gave the second
//! one — `Actor::Human`, *a person at a prompt in this window* — to every command a
//! trigger dispatched and every command an external tool submitted over the control
//! socket. That is not an understatement in the direction `ledger.rs` is documented to
//! fail in. It names the wrong actor in the one table this product asks to be believed
//! about, and `Actor::Trigger` had no producer anywhere in the workspace while
//! `LedgerSurface` had been drawing an arm for it.
//!
//! This is the missing half of the join. A dispatch says here, in memory, who it was,
//! what it sent and **which pane it went to**; the thread that writes the ledger row asks
//! whether the Block it is about to record is one of them.
//!
//! ## Why not the audit table
//!
//! The actor *is* already in the database — `evaluate_action` and `ctl::audit` both write
//! a `requested` row naming it. Reading it back cannot be what happens here, for two
//! reasons that are not preferences.
//!
//! The first is that a claim has to be **consumed**, and the audit table is append-only by
//! contract: nothing updates or deletes from it. An audit row read twice would attribute
//! two Blocks to one dispatch, and the second of those Blocks is somebody else's command.
//!
//! The second is that the audit's actor is a rendered sentence — `trigger “Rust error”`,
//! `external tool “deploy.sh”` — composed by `ActionContext` so that a caller cannot write
//! `user` into it. Reading a structured [`Actor`] back out means parsing that sentence,
//! which is guessing at a format, and a build that changed the wording would file
//! everything under a name nobody wrote. The dispatcher hands over the name it already
//! has instead.
//!
//! ## The gate comes back by pointer, and never by name
//!
//! The paragraph above is about the **actor** and does not extend to the **gate**, which
//! was in the audit table all along and unreachable for a different reason: a route
//! without a Thread writes its pair with `thread_id` NULL, and every one of those rows
//! said `Gate::Ungated` — *no rule asked about this* — beside a command an enforceable
//! rule had just allowed. That is not the under-claim it looks
//! like. It is a sentence about Tervin's own involvement, and it was false.
//!
//! So an origin also carries [`Origin::decision`]: the **id** of the `decided` row this
//! dispatch's gate wrote, handed over by the dispatcher that wrote it. Two things about
//! that are the whole of why it does not reopen the case above.
//!
//! It is an id and never a verdict. The gate the ledger reports is still read out of the
//! audit table by [`block_engine::Store::gate_of_decision`] at the moment the row is
//! written, so this queue cannot become a second opinion about what was allowed — it says
//! only *which* row to believe. And it is the row's own primary key rather than the
//! action text and a window, because two decisions about one command line are ordinary
//! and the pair a looser key would confuse is an `allowed` and a `denied`.
//!
//! What bounds it is what bounds everything else here: a claim is narrow, spent once and
//! inside [`CLAIMABLE_FOR_MS`], so a pointer that is never claimed is never read. Where
//! the audit write failed, this is `None` and the row says `Ungated`, which is the
//! direction the whole module fails in.
//!
//! ## The third route carries a pointer and no name
//!
//! A `.tervin/` workflow or notebook step is not an unattended dispatch and never becomes
//! one. It asks Tervin Rules as [`Actor::Human`] and its Run says `human`, which is a
//! decision — docs/ARCHITECTURE.md carries it — and not a gap this module is here to
//! fill: a person read every line of the sequence and pressed Run, so the person who gave
//! that consent is who is asking for step three.
//!
//! But the paragraph above was true of its gate as well, and there it was a false
//! sentence. Tervin genuinely holds a step's command — a denial means the bytes are not
//! written — and its Run still said *no rule asked about this*, because
//! [`crate::commands::evaluate_action`] wrote its audit pair only for an actor that was
//! not the user, so `gate_of` had no row to reach. That pair is now
//! written for a step too, and [`PendingOrigins::gated_for_a_step`] is what carries its id
//! to the Run.
//!
//! **That origin names [`Actor::Human`], and the point of saying so is that it cannot
//! move the *Who* column.** `ledger::actor_of` falls back to `Actor::Human` when no origin
//! is claimed, so a step's claim hands it the answer it already had: the column is
//! settled by a decision about consent, not by whether this queue happened to match. One
//! claim answers both columns — see [`Claimed`] — and this is the arm where one of the two
//! answers is deliberately a no-op.
//! ## An allow is not a dispatch
//!
//! **Nothing here is claimable until a write to a pane has been observed**, and that one
//! rule is what the rest of the module is arranged around. Tervin Rules allowing a
//! trigger's command is a decision; it is not evidence that anything was sent, and the two
//! are separated by a whole renderer. `lib/steprunner.ts` gates a step and *then* re-checks
//! that the line is still one command, that the pane is still observed, and that the run
//! has not been cancelled — any of which can end the run with the gate's answer already
//! given and nothing written. A queue filled on the strength of the allow is then sitting
//! there with a trigger's name on it, waiting for the command the user runs themselves a
//! moment later, which is the ordinary thing to do after watching a trigger propose one.
//! That is a *person's* command filed under something else's name: worse than the wrong
//! default this module replaces, and it is the honesty rule's "observed working, not
//! configured" one layer down.
//!
//! So an origin is born in one of two states and only ever moves one way between them:
//!
//!  - **Gated** — the rules allowed it and nothing has been written. Not claimable by
//!    anything, at any age, however well a Block matches it. This is where a trigger and a
//!    `.tervin/` step both start, because [`crate::commands::evaluate_action`] is the gate
//!    and not the pty.
//!  - **Dispatched** — bytes went out, and the pane they went to is known. This is where
//!    `ctl::send_text` starts, because that route writes the pane itself and files the
//!    dispatch only after the write returns `Ok`.
//!
//! [`PendingOrigins::written_to_a_pane`] is the promotion, called from
//! [`crate::commands::pty_write`] — the single door every renderer-side write goes
//! through, and the one `lib/steprunner.ts` submits a step through. What lets it tell that
//! write apart from a person typing is stated in CLAUDE.md as an invariant of the product:
//! *"`steprunner` appends the carriage return; nothing else in `ui/src` does."* A person's
//! Return is one byte with no command attached to it; a submitted step is the whole line
//! and the return in a single write. See [`command_submitted`].
//!
//! ## What a claim requires
//!
//! Every one of these has to hold, and any one of them failing leaves the Block
//! [`Actor::Human`] and `Gate::Ungated` — the answer before this module existed, and the
//! under-claiming direction:
//!
//!  - **The Block belongs to no Thread.** An agent's Block is already attributed, and an
//!    origin must never be allowed to overwrite an answer that was read from a Thread.
//!  - **A write was observed, and this is the pane it went to.** `block://finished` names
//!    a pane by the id the host generated, which is the same id `writeToPane` writes to —
//!    `backendPaneId` in `TerminalPane.tsx` is the one place both are known.
//!  - **The command line is the same**, compared trimmed. Tervin wrote that line and a
//!    carriage return; the shell's `preexec` hook reports the line it is about to run,
//!    unexpanded — so the two agree except for surrounding whitespace, and where they do
//!    not, nothing is claimed.
//!  - **The directory is the same.** Both routes gate against the pane's own cwd and a
//!    Block records the cwd it started in.
//!  - **The Block started after the dispatch and inside [`CLAIMABLE_FOR_MS`].**
//!  - **Nothing has claimed it already.** One dispatch attributes at most one Block, ever.
//!
//! **What that leaves, stated rather than left to be found.** Three things, all of them
//! bounded by the window, by the pane and by consumption, and none of them zero. Nothing
//! here may be described as attribution that cannot be wrong.
//!
//!  1. **A person typing the byte-identical line at that same prompt inside the window.**
//!     That means typing it into the gap between the write and the shell announcing the
//!     write, where the type-ahead lands behind the dispatch rather than in front of it.
//!  2. **Another single write of exactly that line, arriving before the dispatch's own.**
//!     A paste whose text is the command with a trailing newline, or a `.tervin/` step
//!     that happens to be the same line. [`PendingOrigins::written_to_a_pane`] promotes
//!     the *oldest* unwritten origin with that text, and at the moment of a gate no origin
//!     has a pane yet to be told apart by — so a trigger's allow that was never submitted
//!     can be promoted by somebody else's write and file their Block under the trigger.
//!     The step route existing does not widen that, and in one direction it narrows it: a
//!     step's origin names [`Actor::Human`], so a trigger's write that crosses onto one
//!     loses a name rather than inventing one, which is this module's failing direction.
//!     The reverse — a step's write taking a trigger's origin — is the one that invents,
//!     and it is unchanged.
//!  3. **Two triggers proposing one line in one directory, whose writes arrive in the
//!     opposite order to their gates.** Each takes the other's pane, and the two rows name
//!     each other's trigger. Both still say a trigger ran it, which is the half the *Who*
//!     column is read for, and no person and no agent is named by either.

use block_engine::run::Actor;
use block_engine::Block;
use parking_lot::Mutex;
use std::collections::VecDeque;
use tervin_core::Timestamp;

/// How long after a dispatch a Block may still be that dispatch's, in milliseconds.
///
/// Measured against the Block's *start*, never against the clock at the moment the row is
/// written: a trigger's `pnpm build` runs for three minutes and is still the trigger's
/// command when it ends. What has to fit inside this number is only the gap between
/// Tervin deciding and the shell announcing — the reply to the renderer, one write to a
/// pty, the line editor echoing it, and the shell's `preexec` hook — which is
/// milliseconds, and hundreds of milliseconds on a loaded machine or a pane at the far
/// end of a slow link.
///
/// Five seconds is two orders of magnitude of headroom on that, and the number is chosen
/// from that side deliberately, because the other side is what a longer window costs: the
/// window is also how long a person's identical command *at that same prompt* can be
/// mistaken for the dispatch. There is no length that makes both perfect, and the one
/// that must not be got wrong is the second.
const CLAIMABLE_FOR_MS: i64 = 5_000;

/// How many dispatches may be waiting for their Blocks at once.
///
/// One entry per unattended dispatch that has not yet ended as a Block, and both routes
/// are one-at-a-time per pane: `lib/triggers.ts` holds a pane while a trigger's sequence
/// runs, and a control-socket request is answered before the next is read. So this is
/// bounded in practice by the panes a window has, and 32 is well past the number anyone
/// splits one into — the same bound, for the same reason, as
/// `trigger_capture::MAX_BLOCKS_AWAITING_CAPTURE`.
///
/// Nothing here expires by the wall clock, and that is deliberate: an entry whose Block is
/// still running must survive however long it runs, so a stale entry is not evicted for
/// being old, it is simply no longer claimable by anything — [`CLAIMABLE_FOR_MS`] is
/// tested against the Block's start. This bound is therefore about memory alone, and what
/// it evicts is the oldest, which is the entry least likely to have a Block still coming.
///
/// A *gated* entry that is never written costs a slot and nothing else: it cannot be
/// claimed at any age, so the worst a pile of them can do is push a real dispatch out of
/// the queue, which loses a name and never invents one.
const MAX_PENDING_ORIGINS: usize = 32;

/// The framing xterm puts a paste inside, which `lib/steprunner.ts` also puts a step of
/// several lines inside — without it every newline in the step is a second Return.
/// Stripped in [`command_submitted`] so such a step is recognised as the command it is.
const PASTE_BEGIN: &[u8] = b"\x1b[200~";
const PASTE_END: &[u8] = b"\x1b[201~";

/// One unattended dispatch, waiting for the Block it becomes.
struct Origin {
    /// Who asked, in the ledger's own vocabulary.
    ///
    /// Only ever [`Actor::Trigger`], [`Actor::External`] or [`Actor::Human`]: the three
    /// constructors below are the whole of the way in, and none of them can be handed an
    /// actor. A route free to name its own would be a route that could file a command as
    /// an agent's, which is the mis-attribution this module exists to end rather than to
    /// move.
    ///
    /// The [`Actor::Human`] arm is the one that changes nothing, and that is why it is
    /// safe: `ledger::actor_of` already answers `Human` for a Block no origin claimed, so
    /// a step's claim can only agree with it. See the header.
    actor: Actor,
    /// The line written to the pane, as written — never the alias expansion.
    ///
    /// The gate reads the expansion, because the risk of `deploy` is the risk of what
    /// `deploy` runs; the pane gets the words that were sent, and `preexec` reports those.
    command: String,
    cwd: String,
    /// The pane the line was written to, and the evidence that it was written at all.
    ///
    /// `None` is *gated*: allowed, not yet sent, and not claimable by anything. See the
    /// header — this field being an `Option` is the whole safeguard, so nothing may read
    /// `None` as "any pane" and no constructor may default it to one.
    pane_id: Option<String>,
    /// The `decided` audit row this dispatch's gate wrote, by its id.
    ///
    /// A pointer and never a verdict, for the reason in the header: the ledger reads the
    /// decision out of that row rather than out of this queue, so nothing here can come
    /// to disagree with the audit trail about what was allowed. `None` where the audit
    /// write failed, and the row it becomes then says `Ungated`.
    decision: Option<String>,
    at: Timestamp,
}

/// A dispatch, once a Block has been recognised as it.
///
/// Two answers rather than one, because a claim settles two of the row's columns at once
/// and settling them from two separate lookups would let a Block be one dispatch's for
/// the *Who* column and another's for the gate.
///
/// A step's claim carries [`Actor::Human`], which is the value the ledger reaches for a
/// Block nothing claimed — so for that route this struct answers one column and confirms
/// the other. Both are still taken together, because taking only the half that changes
/// would be a second lookup by another name.
#[derive(Debug, PartialEq, Eq)]
pub struct Claimed {
    /// Who asked, in the ledger's own vocabulary.
    pub actor: Actor,
    /// Where the gate that let this command through wrote itself down, if it did.
    pub decision: Option<String>,
}

/// Unattended dispatches waiting to be recognised as ledger rows.
#[derive(Default)]
pub struct PendingOrigins {
    /// In arrival order, so the oldest is the one evicted and the oldest is the one
    /// matched. A `VecDeque` and a linear scan rather than a map: the scan is over at most
    /// [`MAX_PENDING_ORIGINS`] entries, and both readers want the front of it.
    origins: Mutex<VecDeque<Origin>>,
}

impl PendingOrigins {
    /// Tervin Rules allowed a trigger's command. **Nothing has been sent.**
    ///
    /// The gate and the pty are a renderer apart, and the header says at length why that
    /// difference is the whole safety of this module: until
    /// [`PendingOrigins::written_to_a_pane`] sees the bytes go out, this attributes
    /// nothing to anything.
    ///
    /// `at` is the caller's, and has to be a stamp taken *before* the line can reach a
    /// pane: a Block that started before its dispatch is not that dispatch's Block, and
    /// the claim below refuses one.
    ///
    /// `decision` is the id of the `decided` audit row the gate has just written, so the
    /// caller writes that row first and stamps `at` after it. `None` is a decision that
    /// could not be recorded, which leaves the ledger saying `Ungated` about a command it
    /// did gate — under-claiming, and the only direction available when the record of the
    /// decision is missing.
    pub fn gated_for_trigger(
        &self,
        name: &str,
        command: &str,
        cwd: &str,
        decision: Option<&str>,
        at: Timestamp,
    ) {
        self.record(
            Actor::Trigger {
                name: named(name, "an unnamed trigger"),
            },
            command,
            cwd,
            None,
            decision,
            at,
        );
    }

    /// Tervin Rules allowed a `.tervin/` workflow or notebook step. **Nothing has been
    /// sent.**
    ///
    /// The third caller of this machinery and the only one that is not an unattended
    /// dispatch. It exists for the gate alone: a step's Run has always said `human` and
    /// still does, and what it could not say was which decision let the command through.
    /// See the header for why a step is the user and why an origin naming [`Actor::Human`]
    /// therefore cannot change that answer — `ledger::actor_of` reaches the same value
    /// with or without this claim.
    ///
    /// No name and no way to pass one, for the reason the other two constructors take a
    /// name rather than an actor: this is the arm a caller would reach for to file a
    /// command under somebody, and there is nobody here to file it under but the person
    /// who pressed Run.
    ///
    /// `decision` and `at` carry the same meaning and the same warning as
    /// [`Self::gated_for_trigger`]'s: the id of the `decided` row the gate has just
    /// written, and a stamp taken before the line can reach a pane.
    pub fn gated_for_a_step(
        &self,
        command: &str,
        cwd: &str,
        decision: Option<&str>,
        at: Timestamp,
    ) {
        self.record(Actor::Human, command, cwd, None, decision, at);
    }

    /// A process outside Tervin submitted a command over the control socket, and the write
    /// to the pane returned `Ok`.
    ///
    /// Born dispatched rather than gated, because that route writes the pane itself and so
    /// already holds the fact the trigger route has to wait for. The tool's name is its
    /// own self-report — a socket cannot prove who connected to it — which is what
    /// [`Actor::External`] already says on the row it becomes.
    pub fn dispatched_by_external(
        &self,
        tool: &str,
        command: &str,
        cwd: &str,
        pane_id: &str,
        decision: Option<&str>,
        at: Timestamp,
    ) {
        self.record(
            Actor::External {
                tool: named(tool, "an unnamed tool"),
            },
            command,
            cwd,
            Some(pane_id.to_string()),
            decision,
            at,
        );
    }

    fn record(
        &self,
        actor: Actor,
        command: &str,
        cwd: &str,
        pane_id: Option<String>,
        decision: Option<&str>,
        at: Timestamp,
    ) {
        let mut origins = self.origins.lock();
        if origins.len() >= MAX_PENDING_ORIGINS {
            if let Some(dropped) = origins.pop_front() {
                tracing::warn!(
                    "dropped the ledger origin for `{}`, which has not become a block while \
                     {MAX_PENDING_ORIGINS} other unattended dispatches were made; it will be \
                     recorded as the user's",
                    dropped.command
                );
            }
        }
        origins.push_back(Origin {
            actor,
            command: command.trim().to_string(),
            cwd: cwd.to_string(),
            pane_id,
            decision: decision.map(str::to_string),
            at,
        });
    }

    /// Bytes reached a pane. Promote the dispatch they are, if they are one.
    ///
    /// On the keystroke path — see [`crate::commands::pty_write`] — so the first thing it
    /// does is the test that costs nothing and rejects every ordinary keypress:
    /// [`command_submitted`] returns `None` for anything that is not a whole command line
    /// carrying its own Return, which a person typing cannot produce and the one submitter
    /// in `ui/src` always does. The lock is taken only after that.
    ///
    /// The **oldest** gated match, and unlike [`Self::claim`] that is not symmetry for its
    /// own sake: a gate is followed immediately by its write, so the first unwritten
    /// dispatch of a line is the one these bytes are. Taking the newest would cross two
    /// triggers that proposed the same command, putting each one's name on the other's
    /// pane.
    pub fn written_to_a_pane(&self, pane_id: &str, data: &[u8]) {
        let Some(command) = command_submitted(data) else {
            return;
        };
        let mut origins = self.origins.lock();
        let Some(at) = origins
            .iter()
            .position(|origin| origin.pane_id.is_none() && origin.command.as_bytes() == command)
        else {
            return;
        };
        origins[at].pane_id = Some(pane_id.to_string());
    }

    /// What gated this Block, if one of the three routes here did and nothing has claimed
    /// it.
    ///
    /// Consuming, and that is the safeguard rather than an optimisation: one dispatch
    /// attributes one Block, so the second command with the same text is the user's
    /// however soon it arrives. `None` is the answer for everything else, and the caller
    /// reads it as [`Actor::Human`] and `Gate::Ungated` — which is what this used to say
    /// about all of them.
    ///
    /// One call answers both columns, and it is one call for the reason [`Claimed`] is one
    /// struct: asking twice would let a Block take one dispatch's name and another
    /// dispatch's gate, which is a row that never happened.
    ///
    /// Oldest first. Every entry that fits was written to *this pane* before this Block
    /// started, and a prompt runs one command at a time, so the earliest unclaimed
    /// dispatch to it is the one that produced this Block. Pairing with the newest instead
    /// hands the second of two dispatches its name to the first one's Block and then the
    /// first's to the second's — two rows, each naming the other's trigger, and neither of
    /// them `human` enough to look wrong.
    pub fn claim(&self, block: &Block) -> Option<Claimed> {
        // An agent's Block is attributed from its Thread and is never up for claiming. It
        // is checked here as well as at the call site because this is the function that
        // hands out a name, and a second reader would have to remember.
        if block.thread_id.is_some() {
            return None;
        }
        let mut origins = self.origins.lock();
        let at = origins.iter().position(|origin| origin.fits(block))?;
        origins.remove(at).map(|origin| Claimed {
            actor: origin.actor,
            decision: origin.decision,
        })
    }

    /// How many dispatches are waiting, gated and dispatched alike.
    ///
    /// Behind `cfg(test)` for `trigger_capture::PendingCaptures::waiting`'s reason: the
    /// bound is the only thing this answers, and a queue depth on a surface would be a
    /// number the reader can do nothing about.
    #[cfg(test)]
    fn waiting(&self) -> usize {
        self.origins.lock().len()
    }
}

/// The command line one write to a pane submitted, or `None` if it did not submit one.
///
/// This is the whole of how a dispatch is told apart from somebody typing, so it is worth
/// being exact about which half of that it can be wrong in. A person at a prompt sends one
/// keystroke per write and their Return is a bare `\r` — one byte, no command attached to
/// it, rejected on the first line here. The one thing in `ui/src` that puts a command *and*
/// a return in a single write is `lib/steprunner.ts`, which CLAUDE.md names as an invariant
/// of the product: *"`steprunner` appends the carriage return; nothing else in `ui/src`
/// does."* Every picker fills the prompt and stops.
///
/// What it cannot rule out is a paste whose text is the byte-identical command line with a
/// trailing newline, which xterm delivers as one write ending in `\r`. That is strictly
/// narrower than what it replaces — before this, a person merely *typing* the command could
/// take a trigger's name — and what it acts on is an observed write of exactly that line,
/// which is as much as anything on this path ever has.
///
/// **That invariant is a document and not a test**, and it is worth being clear about what
/// a second submitter appearing in `ui/src` would and would not cost. It would widen this
/// the same way a paste does — one more thing whose write of that exact line could be taken
/// for the dispatch's — and it would not reopen the case this exists to close, because the
/// origin still has to have been gated for a trigger, in that directory, inside the window,
/// and is still spent once.
fn command_submitted(data: &[u8]) -> Option<&[u8]> {
    // A bare Return is a person pressing Return. Rejected before the lock is taken, which
    // is also what keeps this off the cost of a keystroke.
    let line = data.strip_suffix(b"\r").filter(|line| !line.is_empty())?;
    let line = line
        .strip_prefix(PASTE_BEGIN)
        .and_then(|inner| inner.strip_suffix(PASTE_END))
        .unwrap_or(line);
    let line = line.trim_ascii();
    (!line.is_empty()).then_some(line)
}

/// A name as a ledger row may carry it: trimmed, and never empty.
///
/// The same guard `ActionContext::trigger` and `ActionContext::external` put on the same
/// two strings, for the same reason — a trigger's name crosses an IPC boundary and a
/// tool's name is whatever a socket client wrote, and neither `trigger “”` in an audit row
/// nor a blank cell in the Ledger's *Who* column names anything at all. A row that cannot
/// say which trigger is still a row that says a trigger ran it, which is the true half and
/// the half the column is read for.
///
/// The tool's phrase is the shorter "an unnamed tool" rather than the audit's "an unnamed
/// external tool", and only because the row carries the kind in its own column: the Ledger
/// draws `outside` beside the name, so the longer form would say `outside` twice.
fn named(value: &str, unnamed: &'static str) -> String {
    let value = value.trim();
    if value.is_empty() {
        unnamed.to_string()
    } else {
        value.to_string()
    }
}

impl Origin {
    /// Whether this Block could be this dispatch's. Every clause is in the header.
    fn fits(&self, block: &Block) -> bool {
        // Gated, and so not a dispatch at all. Never read as "no pane, therefore any
        // pane": nothing was sent, so there is no Block this can be. See the header.
        let Some(pane_id) = &self.pane_id else {
            return false;
        };
        if pane_id != block.pane_id.as_str() {
            return false;
        }
        if self.command != block.command.trim() || self.cwd != block.cwd {
            return false;
        }
        // At full precision: milliseconds would round a start 500 µs before the dispatch to 0.
        let since = block.started_at - self.at;
        (chrono::Duration::zero()..=chrono::Duration::milliseconds(CLAIMABLE_FOR_MS))
            .contains(&since)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use block_engine::BlockStatus;

    /// A finished Block in a named pane, started `after_ms` after `at`.
    fn block(
        pane: &tervin_core::PaneId,
        command: &str,
        cwd: &str,
        at: Timestamp,
        after_ms: i64,
    ) -> Block {
        let mut block = Block::new(
            pane.clone(),
            tervin_core::SessionId::new(),
            command,
            cwd,
            "local",
        );
        block.started_at = at + chrono::Duration::milliseconds(after_ms);
        block.ended_at = Some(block.started_at + chrono::Duration::seconds(1));
        block.status = BlockStatus::Succeeded;
        block.exit_code = Some(0);
        block
    }

    /// The bytes `lib/steprunner.ts` submits a one-line step as, spelled out rather than
    /// built from a constant, because the exact form is the thing under test.
    fn submitted(command: &str) -> Vec<u8> {
        format!("{command}\r").into_bytes()
    }

    /// A trigger's whole dispatch: the gate allowed it and then the bytes went to a pane.
    ///
    /// The decision is left unrecorded here, and every case below that names an actor is
    /// about the join rather than about the gate. What a claim does with a decision the
    /// gate *did* write down is
    /// [`a_dispatch_hands_over_the_row_its_gate_wrote_and_not_a_verdict`], and what the
    /// ledger then makes of that row belongs with a real `Store`, in `ledger.rs`.
    fn dispatched_by_trigger(
        origins: &PendingOrigins,
        name: &str,
        command: &str,
        cwd: &str,
        pane: &tervin_core::PaneId,
        at: Timestamp,
    ) {
        origins.gated_for_trigger(name, command, cwd, None, at);
        origins.written_to_a_pane(pane.as_str(), &submitted(command));
    }

    /// The name a claim carries, for the cases whose question is who ran the command.
    fn actor_claimed(origins: &PendingOrigins, block: &Block) -> Option<Actor> {
        origins.claim(block).map(|claimed| claimed.actor)
    }

    #[test]
    fn a_triggers_dispatch_is_claimed_by_the_command_it_sent() {
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo fmt",
            "/tmp/project",
            &pane,
            at,
        );

        let claimed = actor_claimed(&origins, &block(&pane, "cargo fmt", "/tmp/project", at, 40));

        assert_eq!(
            claimed,
            Some(Actor::Trigger {
                name: "Rust error".to_string()
            })
        );
    }

    #[test]
    fn a_dispatch_hands_over_the_row_its_gate_wrote_and_not_a_verdict() {
        // The half that closes `Gate::Ungated` on a command Tervin did gate. What the
        // queue carries is the id of the `decided` audit row — so the ledger reads the
        // verdict from the arbiter's own row and this cannot become a second opinion
        // about what was allowed. Both routes hand one over; both are checked, because a
        // route that quietly stopped would put `Ungated` back with nothing red.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let (trigger_pane, tool_pane) = (tervin_core::PaneId::new(), tervin_core::PaneId::new());
        origins.gated_for_trigger(
            "Rust error",
            "cargo fmt",
            "/tmp/project",
            Some("audit-1"),
            at,
        );
        origins.written_to_a_pane(trigger_pane.as_str(), &submitted("cargo fmt"));
        origins.dispatched_by_external(
            "deploy.sh",
            "make release",
            "/tmp/project",
            tool_pane.as_str(),
            Some("audit-2"),
            at,
        );

        assert_eq!(
            origins
                .claim(&block(&trigger_pane, "cargo fmt", "/tmp/project", at, 40))
                .and_then(|claimed| claimed.decision)
                .as_deref(),
            Some("audit-1")
        );
        assert_eq!(
            origins
                .claim(&block(&tool_pane, "make release", "/tmp/project", at, 40))
                .and_then(|claimed| claimed.decision)
                .as_deref(),
            Some("audit-2")
        );
    }

    #[test]
    fn a_step_carries_the_row_its_gate_wrote_and_still_names_nobody_but_the_user() {
        // The whole of what the step route is for, in one claim: the gate becomes
        // reachable and the *Who* column does not move. `Actor::Human` here is not a
        // fallback that happened to be reached — it is the value the origin carries, and
        // `ledger::actor_of` reaches the same value with no origin at all, which is what
        // makes this arm unable to change the answer whatever else goes wrong.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        origins.gated_for_a_step("cargo fmt", "/tmp/project", Some("audit-1"), at);
        origins.written_to_a_pane(pane.as_str(), &submitted("cargo fmt"));

        assert_eq!(
            origins.claim(&block(&pane, "cargo fmt", "/tmp/project", at, 40)),
            Some(Claimed {
                actor: Actor::Human,
                decision: Some("audit-1".to_string()),
            })
        );
    }

    #[test]
    fn a_step_the_rules_allowed_and_nothing_submitted_is_not_claimable_either() {
        // `lib/steprunner.ts` re-checks the line, the pane and the cancellation flag
        // *after* the allow, and any of them can end the run with nothing written. A step
        // cannot put a wrong name on the Block a person then runs themselves — it has no
        // name to put — but it can put a gate there, and `EnforcedAllow` beside a command
        // that never passed that gate is the over-claim this whole area exists to avoid.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        origins.gated_for_a_step("cargo fmt", "/tmp/project", Some("audit-1"), at);

        assert_eq!(
            origins.claim(&block(&pane, "cargo fmt", "/tmp/project", at, 40)),
            None,
            "a step's gate attached itself to a command nothing submitted"
        );
        assert_eq!(
            origins.waiting(),
            1,
            "a gated step was spent on a block it was never eligible for"
        );
    }

    #[test]
    fn a_dispatch_whose_decision_was_not_recorded_points_at_nothing() {
        // The audit write can fail — both dispatchers discard its error, because a
        // command already on its way to a pane is not stopped by a log — and a claim then
        // names the actor and no gate at all. The ledger reads that as `Ungated`, which
        // is what it said about every one of these rows before, and is the direction this
        // module fails in. Inventing a verdict from the fact that a dispatch happened
        // would be the ledger claiming a decision that is written down nowhere.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo fmt",
            "/tmp/project",
            &pane,
            at,
        );

        let claimed = origins
            .claim(&block(&pane, "cargo fmt", "/tmp/project", at, 40))
            .expect("the dispatch was not claimed at all");
        assert_eq!(claimed.decision, None);
        assert_eq!(
            claimed.actor,
            Actor::Trigger {
                name: "Rust error".to_string()
            },
            "an unrecorded decision cost the row its actor as well"
        );
    }

    #[test]
    fn a_step_of_several_lines_is_recognised_inside_the_framing_a_paste_gets() {
        // `lib/steprunner.ts` wraps a step of more than one line in bracketed paste, or
        // every newline in it is a second Return. Unwrapped here, because otherwise a
        // multi-line trigger step would be gated, written, and then filed as the user's.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        let command = "cd build\nmake";
        origins.gated_for_trigger("Rust error", command, "/tmp/project", None, at);
        origins.written_to_a_pane(
            pane.as_str(),
            format!("\x1b[200~{command}\x1b[201~\r").as_bytes(),
        );

        assert!(origins
            .claim(&block(&pane, command, "/tmp/project", at, 40))
            .is_some());
    }

    #[test]
    fn a_command_the_rules_allowed_and_nothing_sent_attributes_nothing_at_all() {
        // **The claim this module's design rests on.** `lib/steprunner.ts` gates a step
        // and then re-checks three things before it writes — the line is still one
        // command, the pane is still observed, the run has not been cancelled — and any of
        // them can end the run with the allow already given and nothing written. The user
        // then runs the command themselves, which is the ordinary thing to do after
        // watching a trigger propose one, and filing *their* command under the trigger's
        // name is worse than the wrong default this module replaces.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        origins.gated_for_trigger("Rust error", "cargo fmt", "/tmp/project", None, at);

        assert_eq!(
            origins.claim(&block(&pane, "cargo fmt", "/tmp/project", at, 1_500)),
            None,
            "a command nothing was written for took a trigger's name"
        );
        assert_eq!(
            origins.waiting(),
            1,
            "a gated origin was spent on a block it was never eligible for"
        );
    }

    #[test]
    fn a_gated_dispatch_is_not_claimable_at_any_age() {
        // The other half of the one above, and the reason the state is a state rather than
        // a shorter window: a gated origin does not become safe by expiring, it was never
        // eligible. It has to attribute nothing at every point in its life.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        origins.gated_for_trigger("Rust error", "cargo fmt", "/tmp/project", None, at);

        for after_ms in [0, 1, 40, 900, CLAIMABLE_FOR_MS] {
            assert_eq!(
                origins.claim(&block(&pane, "cargo fmt", "/tmp/project", at, after_ms)),
                None,
                "a gated origin was claimable {after_ms}ms in"
            );
        }
    }

    #[test]
    fn a_person_typing_the_command_and_pressing_return_dispatches_nothing() {
        // What makes a write tellable from typing at all: a person's Return is one byte
        // and carries no command with it. If a bare `\r` promoted a gated origin, every
        // command the rules had allowed for a trigger would attach itself to whatever ran
        // next at whichever prompt the user pressed Return at.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        origins.gated_for_trigger("Rust error", "cargo fmt", "/tmp/project", None, at);

        // Every byte the pane sees as somebody types the same command and runs it,
        // including ⇧Enter, which is the one keystroke that sends a return with something
        // in front of it.
        for keystroke in [&b"c"[..], b"a", b"cargo fmt", b"\x1b\r", b"\r"] {
            origins.written_to_a_pane(pane.as_str(), keystroke);
        }

        assert_eq!(
            origins.claim(&block(&pane, "cargo fmt", "/tmp/project", at, 40)),
            None,
            "typing a command and pressing Return promoted a gated dispatch"
        );
    }

    #[test]
    fn one_dispatch_attributes_one_block_and_never_a_second() {
        // The safeguard the whole design rests on. The second identical command is
        // somebody else's — a person retyping what they just watched a trigger run is
        // exactly the case — and a queue that answered twice would file it as the
        // trigger's.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo fmt",
            "/tmp/project",
            &pane,
            at,
        );

        assert!(origins
            .claim(&block(&pane, "cargo fmt", "/tmp/project", at, 40))
            .is_some());
        assert_eq!(
            origins.claim(&block(&pane, "cargo fmt", "/tmp/project", at, 900)),
            None,
            "a second block took an origin that had already been spent"
        );
        assert_eq!(origins.waiting(), 0);
    }

    #[test]
    fn a_dispatch_nobody_claimed_stops_being_claimable() {
        // A trigger whose command reached the pty and never reached a prompt — the shell
        // has no integration, the line landed as type-ahead behind something else — must
        // not be sitting there waiting to put its name on whatever a person types next.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo fmt",
            "/tmp/project",
            &pane,
            at,
        );

        assert_eq!(
            origins.claim(&block(
                &pane,
                "cargo fmt",
                "/tmp/project",
                at,
                CLAIMABLE_FOR_MS + 1
            )),
            None
        );
    }

    #[test]
    fn the_window_is_closed_at_its_far_end_and_not_one_millisecond_short_of_it() {
        // The bound is inclusive. A test that only checked the outside of it would pass
        // just as well against a window of any other length.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo fmt",
            "/tmp/project",
            &pane,
            at,
        );

        assert!(
            origins
                .claim(&block(
                    &pane,
                    "cargo fmt",
                    "/tmp/project",
                    at,
                    CLAIMABLE_FOR_MS
                ))
                .is_some(),
            "the last millisecond of the window was outside it"
        );
    }

    #[test]
    fn a_block_that_started_before_the_dispatch_is_not_that_dispatch() {
        // The command that was already running when the trigger fired is the command the
        // trigger *matched*, not the one it sent.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo fmt",
            "/tmp/project",
            &pane,
            at,
        );

        assert_eq!(
            origins.claim(&block(&pane, "cargo fmt", "/tmp/project", at, -1)),
            None
        );
        let mut just_before = block(&pane, "cargo fmt", "/tmp/project", at, 0);
        just_before.started_at = at - chrono::Duration::microseconds(500);
        assert_eq!(
            origins.claim(&just_before),
            None,
            "a Block that started 500 µs before the dispatch was taken for it"
        );
    }

    #[test]
    fn a_dispatch_is_claimed_only_in_the_pane_it_was_written_to() {
        // The narrowing that used to be available to the control socket and not to a
        // trigger, and is now available to both because both wait for a write. Without it
        // a person's identical command at another prompt in the same directory took the
        // trigger's name, and the trigger's own Block was then filed as the user's — two
        // rows wrong out of one coincidence.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let (mine, other) = (tervin_core::PaneId::new(), tervin_core::PaneId::new());
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo fmt",
            "/tmp/project",
            &mine,
            at,
        );

        assert_eq!(
            origins.claim(&block(&other, "cargo fmt", "/tmp/project", at, 40)),
            None,
            "a command at another prompt took a dispatch written to this one"
        );
        assert_eq!(
            actor_claimed(&origins, &block(&mine, "cargo fmt", "/tmp/project", at, 40)),
            Some(Actor::Trigger {
                name: "Rust error".to_string()
            })
        );
    }

    #[test]
    fn an_external_dispatch_is_claimed_only_in_the_pane_it_was_written_to() {
        // The same claim for the route that has always named its pane: `ctl::send_text`
        // writes the pane itself, so it files a dispatch rather than a gate.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let (mine, other) = (tervin_core::PaneId::new(), tervin_core::PaneId::new());
        origins.dispatched_by_external(
            "deploy.sh",
            "make release",
            "/tmp/project",
            mine.as_str(),
            None,
            at,
        );

        assert_eq!(
            origins.claim(&block(&other, "make release", "/tmp/project", at, 40)),
            None
        );
        assert_eq!(
            actor_claimed(
                &origins,
                &block(&mine, "make release", "/tmp/project", at, 40)
            ),
            Some(Actor::External {
                tool: "deploy.sh".to_string()
            })
        );
    }

    #[test]
    fn two_triggers_proposing_one_command_do_not_end_up_under_each_others_names() {
        // Two panes, two triggers, the same line. Every clause except the pane matched
        // both dispatches, so before a write named the pane the Block that finished first
        // took whichever origin the scan reached first, and the two rows named each
        // other's trigger. Neither of them said `human`, so nothing about the pair looked
        // wrong.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let (first, second) = (tervin_core::PaneId::new(), tervin_core::PaneId::new());
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo fmt",
            "/tmp/project",
            &first,
            at,
        );
        dispatched_by_trigger(
            &origins,
            "Build failed",
            "cargo fmt",
            "/tmp/project",
            &second,
            at,
        );

        // Out of order on purpose: the second pane's command is the one that finishes
        // first, which is the interleaving that crossed them.
        assert_eq!(
            actor_claimed(
                &origins,
                &block(&second, "cargo fmt", "/tmp/project", at, 40)
            ),
            Some(Actor::Trigger {
                name: "Build failed".to_string()
            })
        );
        assert_eq!(
            actor_claimed(
                &origins,
                &block(&first, "cargo fmt", "/tmp/project", at, 60)
            ),
            Some(Actor::Trigger {
                name: "Rust error".to_string()
            })
        );
    }

    #[test]
    fn two_dispatches_to_one_pane_are_claimed_in_the_order_they_were_sent() {
        // A prompt runs one command at a time, so the first Block to end at it is the
        // first line that was written to it. Pairing a Block with the newest dispatch
        // instead put each of two triggers' names on the other's Block.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo fmt",
            "/tmp/project",
            &pane,
            at,
        );
        dispatched_by_trigger(
            &origins,
            "Build failed",
            "cargo fmt",
            "/tmp/project",
            &pane,
            at + chrono::Duration::milliseconds(10),
        );

        assert_eq!(
            actor_claimed(&origins, &block(&pane, "cargo fmt", "/tmp/project", at, 20)),
            Some(Actor::Trigger {
                name: "Rust error".to_string()
            })
        );
        assert_eq!(
            actor_claimed(
                &origins,
                &block(&pane, "cargo fmt", "/tmp/project", at, 1_000)
            ),
            Some(Actor::Trigger {
                name: "Build failed".to_string()
            })
        );
    }

    #[test]
    fn two_tools_reporting_one_name_are_still_two_dispatches_to_two_panes() {
        // A socket cannot prove who connected to it, so two connections may both call
        // themselves `deploy.sh` — and they are still two writes to two panes. What must
        // not happen is one of them taking the other's Block and leaving that one `human`.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let (one, two) = (tervin_core::PaneId::new(), tervin_core::PaneId::new());
        origins.dispatched_by_external(
            "deploy.sh",
            "make release",
            "/tmp/p",
            one.as_str(),
            None,
            at,
        );
        origins.dispatched_by_external(
            "deploy.sh",
            "make release",
            "/tmp/p",
            two.as_str(),
            None,
            at,
        );

        assert!(origins
            .claim(&block(&two, "make release", "/tmp/p", at, 40))
            .is_some());
        assert!(
            origins
                .claim(&block(&one, "make release", "/tmp/p", at, 60))
                .is_some(),
            "the second pane's block took the first pane's dispatch"
        );
    }

    #[test]
    fn a_write_promotes_one_gated_dispatch_and_not_every_matching_one() {
        // Two triggers proposed the same line and only one of them was submitted. If a
        // single write promoted both, the abandoned one would be left claimable and would
        // name whatever ran at that prompt next.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        origins.gated_for_trigger("Rust error", "cargo fmt", "/tmp/project", None, at);
        origins.gated_for_trigger("Build failed", "cargo fmt", "/tmp/project", None, at);
        origins.written_to_a_pane(pane.as_str(), &submitted("cargo fmt"));

        assert!(origins
            .claim(&block(&pane, "cargo fmt", "/tmp/project", at, 40))
            .is_some());
        assert_eq!(
            origins.claim(&block(&pane, "cargo fmt", "/tmp/project", at, 60)),
            None,
            "one write promoted two dispatches"
        );
    }

    #[test]
    fn a_write_of_a_different_command_promotes_nothing() {
        // The pane is written to constantly and almost none of it is this dispatch. A
        // write that submits some other line — the next step of a `.tervin/` workflow,
        // which leaves an origin of its own under a different command — must not promote
        // the trigger's.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        origins.gated_for_trigger("Rust error", "cargo fmt", "/tmp/project", None, at);
        origins.written_to_a_pane(pane.as_str(), &submitted("cargo clippy"));

        assert_eq!(
            origins.claim(&block(&pane, "cargo fmt", "/tmp/project", at, 40)),
            None
        );
    }

    #[test]
    fn the_same_command_in_another_directory_is_not_the_dispatch() {
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo fmt",
            "/tmp/project",
            &pane,
            at,
        );

        assert_eq!(
            origins.claim(&block(&pane, "cargo fmt", "/tmp/elsewhere", at, 40)),
            None
        );
    }

    #[test]
    fn an_agents_block_never_takes_an_unattended_dispatchs_name() {
        // An answer read from a Thread is evidence; an origin is a join. The join must not
        // be able to overwrite the evidence, whatever else lines up.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo fmt",
            "/tmp/project",
            &pane,
            at,
        );

        let mut agents = block(&pane, "cargo fmt", "/tmp/project", at, 40);
        agents.thread_id = Some(tervin_core::ThreadId::new());

        assert_eq!(origins.claim(&agents), None);
        assert_eq!(
            origins.waiting(),
            1,
            "the dispatch was spent on a block that was never up for claiming"
        );
    }

    #[test]
    fn surrounding_whitespace_is_not_a_different_command() {
        // Tervin writes the line and a return; the shell reports the line it is running.
        // The one difference either side legitimately introduces is space around it.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        origins.gated_for_trigger("Rust error", " cargo fmt ", "/tmp/project", None, at);
        origins.written_to_a_pane(pane.as_str(), b" cargo fmt \r");

        assert!(origins
            .claim(&block(&pane, "cargo fmt", "/tmp/project", at, 40))
            .is_some());
    }

    #[test]
    fn a_dispatch_that_never_became_a_block_is_evicted_rather_than_kept_forever() {
        // Every one of these is a command that was refused, cancelled, or written into a
        // pane that closed. Without the bound the queue grows for the life of the process.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo fmt",
            "/tmp/project",
            &pane,
            at,
        );
        for n in 0..MAX_PENDING_ORIGINS {
            let command = format!("echo {n}");
            dispatched_by_trigger(&origins, "Rust error", &command, "/tmp/project", &pane, at);
        }

        assert_eq!(origins.waiting(), MAX_PENDING_ORIGINS);
        assert_eq!(
            origins.claim(&block(&pane, "cargo fmt", "/tmp/project", at, 40)),
            None,
            "the oldest dispatch outlived the bound"
        );
    }

    #[test]
    fn eviction_drops_the_oldest_and_leaves_every_other_dispatch_on_its_own_command() {
        // The bound has to cost exactly one attribution and disturb nothing else. An
        // eviction that shifted what the queue held would file every remaining dispatch
        // under its neighbour's name, which is a mis-attribution produced by a memory
        // bound — the least visible way to get one.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        for n in 0..=MAX_PENDING_ORIGINS {
            let command = format!("echo {n}");
            dispatched_by_trigger(
                &origins,
                &format!("t{n}"),
                &command,
                "/tmp/project",
                &pane,
                at,
            );
        }

        assert_eq!(
            origins.claim(&block(&pane, "echo 0", "/tmp/project", at, 40)),
            None,
            "the evicted dispatch was still claimable"
        );
        for n in 1..=MAX_PENDING_ORIGINS {
            let command = format!("echo {n}");
            assert_eq!(
                actor_claimed(&origins, &block(&pane, &command, "/tmp/project", at, 40)),
                Some(Actor::Trigger {
                    name: format!("t{n}")
                }),
                "eviction moved a name onto the wrong command"
            );
        }
    }

    #[test]
    fn a_dispatch_that_named_nobody_still_says_what_kind_of_thing_it_was() {
        // A tool's name is whatever the socket client wrote, and it may have written
        // nothing. A blank cell in the *Who* column is not an answer; "a tool outside
        // Tervin, which did not say which" is, and it is the half that matters.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        origins.dispatched_by_external(
            "   ",
            "make release",
            "/tmp/project",
            pane.as_str(),
            None,
            at,
        );

        assert_eq!(
            actor_claimed(
                &origins,
                &block(&pane, "make release", "/tmp/project", at, 40)
            ),
            Some(Actor::External {
                tool: "an unnamed tool".to_string()
            })
        );
    }

    #[test]
    fn a_long_running_command_is_still_its_dispatchs_when_it_finally_ends() {
        // The window is measured from the Block's start and not from the clock at the
        // moment the row is written, which is the whole reason nothing here expires by
        // wall time: a build that runs for an hour is still the trigger's build.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo build",
            "/tmp/project",
            &pane,
            at,
        );

        let mut long = block(&pane, "cargo build", "/tmp/project", at, 40);
        long.ended_at = Some(long.started_at + chrono::Duration::hours(1));

        assert!(origins.claim(&long).is_some());
    }

    #[test]
    fn nothing_survives_a_restart_and_what_that_costs_is_a_name_and_not_a_row() {
        // The queue is memory. A window that quits between the write and the command
        // ending loses the attribution, and the Block is still recorded — as the user's,
        // which is the direction this is documented to fail in. Written down because the
        // alternative, persisting it, would mean a dispatch from a previous run of the
        // application waiting to attach itself to something typed in this one.
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        let before = PendingOrigins::default();
        dispatched_by_trigger(
            &before,
            "Rust error",
            "cargo fmt",
            "/tmp/project",
            &pane,
            at,
        );

        let after_restart = PendingOrigins::default();
        assert_eq!(
            after_restart.claim(&block(&pane, "cargo fmt", "/tmp/project", at, 40)),
            None
        );
    }

    #[test]
    fn the_write_door_is_wired_to_promote_a_dispatch() {
        // The one seam nothing here can drive: `pty_write` takes a Tauri `State`, so no
        // test in this crate can call it, and every test above would still pass with the
        // single line that reports the write deleted. What that deletion produces is a
        // feature that stops working in the *safe* direction — every trigger's command
        // filed as the user's again, no test red, nothing on screen — which is the failure
        // nobody notices. Read out of the source for the reason `block-engine`'s
        // `no_route_here_writes_or_runs_anything` is.
        let after = include_str!("commands.rs")
            .split_once("pub fn pty_write(")
            .expect("`pty_write` is no longer spelled that way")
            .1;
        let body = after.split_once("\n}\n").expect("`pty_write` has no end").0;

        assert!(
            body.contains("written_to_a_pane"),
            "`pty_write` is the door a renderer-side dispatch is observed at, and it no \
             longer tells `PendingOrigins` about the write"
        );
    }

    #[test]
    fn two_blocks_ending_at_once_cannot_both_take_one_dispatch() {
        // `handle_block_events` spawns a thread per finished Block, so two panes finishing
        // together reach `claim` concurrently with nothing ordering them. One name, one
        // Block: a queue that let both through would put a trigger's name on a command it
        // did not send, and would only do it under load.
        use std::sync::atomic::{AtomicUsize, Ordering};

        let origins = std::sync::Arc::new(PendingOrigins::default());
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo fmt",
            "/tmp/project",
            &pane,
            at,
        );

        let claimed = std::sync::Arc::new(AtomicUsize::new(0));
        let mut threads = Vec::new();
        // Eight, which is more than the cores CI gives this: the point is that they
        // contend, and a number below the parallelism would let them run one after
        // another and prove nothing.
        for _ in 0..8 {
            let origins = std::sync::Arc::clone(&origins);
            let claimed = std::sync::Arc::clone(&claimed);
            let pane = pane.clone();
            threads.push(std::thread::spawn(move || {
                if origins
                    .claim(&block(&pane, "cargo fmt", "/tmp/project", at, 40))
                    .is_some()
                {
                    claimed.fetch_add(1, Ordering::SeqCst);
                }
            }));
        }
        for thread in threads {
            thread.join().unwrap();
        }

        assert_eq!(claimed.load(Ordering::SeqCst), 1);
        assert_eq!(origins.waiting(), 0);
    }
}
