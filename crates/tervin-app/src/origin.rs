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
//! contract: nothing but age changes a row, and nothing deletes one. An audit row read twice would attribute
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
//! answers is deliberately a no-op. Except once retired: then the Block that takes it may be
//! another dispatch's, and it is `unresolved` like any retired claim (#690).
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
//!  - **Dispatched** — bytes are going out, and the pane they go to is known. This is where
//!    `ctl::send_text` starts, because that route writes the pane itself; it files the
//!    dispatch as being written, then settles it written or withdrawn (#586).
//!
//! [`PendingOrigins::write_in_order`] is the promotion, called from
//! [`crate::commands::pty_write`], the single door every renderer-side write goes
//! through. It promotes before the bytes go, as being written, so a command that ends
//! before the write returns is still claimed (#306). Both routes file and write under
//! [`PendingOrigins::in_order`], so dispatches are filed in the order their bytes reach
//! the panes, and `handle_block_events` claims as each Block finishes, in its pane's
//! order, rather than on the worker that writes the row. What tells it which dispatch a write is, is an id: the gate's answer carries
//! the id of the origin it recorded, `lib/steprunner.ts` hands that back with the bytes it
//! submits, and a write without one, which is every keystroke and every paste, promotes
//! nothing. It used to go by the bytes, and two triggers proposing one line could then take
//! each other's write (#496).
//!
//! ## What a claim requires
//!
//! Every one of these has to hold, and any one of them failing leaves the Block
//! [`Actor::Human`] (or, in a pane opened for a Thread, `Actor::Unresolved`, #307) and
//! `Gate::Ungated` — the under-claiming direction. A pane opened for a Thread is claimed like
//! any pane: a managed agent's own Blocks never reach a claim.
//!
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
//! **What that leaves, stated rather than left to be found.** One thing, bounded by the
//! window, by the pane and by consumption, and not zero: a person typing the byte-identical
//! line at that same prompt, into the gap between the write and the shell announcing it,
//! where the type-ahead lands behind the dispatch rather than in front of it. Nothing here
//! may be described as attribution that cannot be wrong.

use crate::commands::LOCAL_HOST;
use block_engine::run::Actor;
use block_engine::Block;
use jiff::SignedDuration;
use parking_lot::{Condvar, Mutex};
use std::collections::VecDeque;
use std::sync::atomic::{AtomicU64, Ordering};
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

/// How long a claim waits for a dispatch still being written to settle. A pty write takes
/// microseconds; past this the Block is recorded without it (#586). Long, because the wait
/// is on the worker writing the row and not where Blocks finish.
const SETTLES_WITHIN: std::time::Duration = std::time::Duration::from_secs(10);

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

/// How long a parked request no longer held is kept for the resolver that took it to unpark.
const PARKED_SETTLES_WITHIN: std::time::Duration = std::time::Duration::from_secs(60);

/// One unattended dispatch, waiting for the Block it becomes.
struct Origin {
    /// What the gate's answer carries, and the write it allowed hands back.
    id: u64,
    /// Who asked, in the ledger's own vocabulary.
    ///
    /// Only ever [`Actor::Trigger`], [`Actor::External`], [`Actor::Sidecar`] or [`Actor::Human`]:
    /// the constructors below are the whole of the way in, and none of them can be handed an
    /// actor. A route free to name its own would be a route that could file a command as
    /// an agent's, which is the mis-attribution this module exists to end rather than to
    /// move.
    ///
    /// The [`Actor::Human`] arm is the one that changes nothing, and that is why it is
    /// safe: `ledger::actor_of` already answers `Human` for a Block no origin claimed, so
    /// a step's claim can only agree with it, or say less once retired. See the header.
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
    /// The host it was decided for, `local` for this machine: `cwd` alone names a place on each.
    host: String,
    /// Filed before its write and not yet known to have reached the pane, which a failed
    /// write would take back (#586).
    writing: bool,
    /// Held for the claim waiting on that write, so a later Block cannot take it meanwhile.
    reserved: bool,
    /// Its runner, or [`PendingOrigins::reserve`] by the runner's rule, saw the pane run another
    /// command instead (#666, #679): kept in its place, so the Block that would have claimed it
    /// takes it, and no other moves up. See [`Origin::claimed`].
    retired: bool,
    /// The first Block in its pane after its write has finished: only that one ends its
    /// runner's wait, so only that one may retire it (#679).
    judged: bool,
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

/// A dispatch held for one Block by [`PendingOrigins::reserve`], for [`PendingOrigins::settle`].
#[derive(Debug)]
pub struct Reserved(Held);

#[derive(Debug)]
enum Held {
    /// Settled already, so taken out of the queue at once, where nothing can evict it.
    Taken(Claimed),
    /// Still being written, and kept from eviction until it settles.
    Waiting(u64),
}

/// Unattended dispatches waiting to be recognised as ledger rows.
#[derive(Default)]
pub struct PendingOrigins {
    next: AtomicU64,
    /// In arrival order, so the oldest is the one evicted and the oldest is the one
    /// matched. A `VecDeque` and a linear scan rather than a map: the scan is over at most
    /// [`MAX_PENDING_ORIGINS`] entries, and both readers want the front of it.
    origins: Mutex<VecDeque<Origin>>,
    /// Told when a dispatch still being written is settled, written or withdrawn.
    settled: Condvar,
    /// Held from filing a dispatch to settling its write, so dispatches are filed in the
    /// order their bytes reach the panes and the oldest that fits is the one the shell ran
    /// first (#306).
    order: Mutex<()>,
    /// Requests held for a person, by request id, each filed before its request could be
    /// answered. Apart from `origins`, so a pile of unanswered ones cannot evict a dispatch.
    parked: Mutex<VecDeque<(String, Parked, std::time::Instant)>>,
    /// Dispatches retired lately, as (id, pane, line, dispatched at), kept past their take,
    /// expiry or eviction: each one's own Block may still be to come, in any directory, and may
    /// then be any later identical dispatch's (#697). Locked after `origins`.
    retired: Mutex<VecDeque<(u64, String, String, Timestamp)>>,
}

/// A trigger's or step's request held for a person: who asked, for what, and where.
pub struct Parked {
    actor: Actor,
    command: String,
    host: String,
    cwd: String,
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
    ) -> u64 {
        self.record(
            Actor::Trigger {
                name: named(name, "an unnamed trigger"),
            },
            command,
            cwd,
            None,
            decision,
            at,
        )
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
    ) -> u64 {
        self.record(Actor::Human, command, cwd, None, decision, at)
    }

    /// A trigger's or step's request `request` is about to be held for a person.
    ///
    /// Called before the request can be answered (`evaluate_waiting`'s `before_held`), so
    /// whichever resolver takes it finds this (#306). `trigger` is `None` for a step.
    pub fn park(
        &self,
        request: &str,
        trigger: Option<&str>,
        command: &str,
        (host, cwd): (&str, &str),
        still_held: impl Fn(&str) -> bool,
    ) {
        let actor = match trigger {
            Some(name) => Actor::Trigger {
                name: named(name, "an unnamed trigger"),
            },
            None => Actor::Human,
        };
        let mut parked = self.parked.lock();
        // Never one still held, whose approval would then name nobody; and not one a resolver
        // took a moment ago and is about to unpark.
        if let Some(long_ago) = std::time::Instant::now().checked_sub(PARKED_SETTLES_WITHIN) {
            parked.retain(|(id, _, at)| *at > long_ago || still_held(id));
        }
        parked.push_back((
            request.to_string(),
            Parked {
                actor,
                command: command.to_string(),
                host: host.to_string(),
                cwd: cwd.to_string(),
            },
            std::time::Instant::now(),
        ));
    }

    /// The parked request `request`, taken by the one resolver that took it from the engine.
    pub fn unpark(&self, request: &str) -> Option<Parked> {
        let mut parked = self.parked.lock();
        let at = parked.iter().position(|(id, _, _)| id == request)?;
        parked.remove(at).map(|(_, parked, _)| parked)
    }

    /// A person approved a parked request, and `decision` is the row that says so. **Nothing
    /// has been sent**: gated, as an allow is, until a write carries the id this returns.
    pub fn approved(&self, parked: Parked, decision: Option<&str>, at: Timestamp) -> u64 {
        let id = self.record(
            parked.actor,
            &parked.command,
            &parked.cwd,
            None,
            decision,
            at,
        );
        self.decided_on(id, &parked.host);
        id
    }

    /// Dispatch `id` was decided for a line on `host`. Called before `id` is handed out.
    pub fn decided_on(&self, id: u64, host: &str) {
        let mut origins = self.origins.lock();
        if let Some(origin) = origins.iter_mut().find(|origin| origin.id == id) {
            origin.host = host.to_string();
        }
    }

    /// The host and directory dispatch `id` was decided for, while it is still to be written.
    pub fn decided_for(&self, id: u64) -> Option<(String, String)> {
        let origins = self.origins.lock();
        let origin = origins
            .iter()
            .find(|origin| origin.id == id && origin.pane_id.is_none())?;
        Some((origin.host.clone(), origin.cwd.clone()))
    }

    /// A process outside Tervin is about to submit a command over the control socket.
    ///
    /// Filed before the write, then [`Self::written`] or [`Self::withdraw`]n: a command that
    /// finishes at once can end, and be claimed by the ledger, before the writer gets the
    /// CPU back (#586), and such a claim waits to learn which. Born with its pane rather than gated, because that route writes the
    /// pane itself. The tool's name is its own self-report — a socket cannot prove who
    /// connected to it — which is what [`Actor::External`] already says on the row it becomes.
    pub fn dispatched_by_external(
        &self,
        tool: &str,
        command: &str,
        cwd: &str,
        pane_id: &str,
        decision: Option<&str>,
        at: Timestamp,
    ) -> u64 {
        self.record(
            Actor::External {
                tool: named(tool, "an unnamed tool"),
            },
            command,
            cwd,
            Some(pane_id.to_string()),
            decision,
            at,
        )
    }

    /// [`Self::dispatched_by_external`], for a request that carried a live sidecar nonce: filed
    /// under the name Tervin gave the nonce (spec 041).
    pub fn dispatched_by_sidecar(
        &self,
        name: &str,
        command: &str,
        cwd: &str,
        pane_id: &str,
        decision: Option<&str>,
        at: Timestamp,
    ) -> u64 {
        self.record(
            Actor::Sidecar {
                name: name.to_string(),
            },
            command,
            cwd,
            Some(pane_id.to_string()),
            decision,
            at,
        )
    }

    /// Held while one dispatch is filed, written and settled, so no other is filed between.
    pub fn in_order(&self) -> parking_lot::MutexGuard<'_, ()> {
        self.order.lock()
    }

    /// Write the bytes of the gated dispatch `id` (if any) to `pane_id`, in order.
    ///
    /// The dispatch reaches the pane before the bytes do, still being written, so a Block
    /// that ends before `write` returns waits for it rather than finding nothing (#306), and
    /// a write that fails takes it back.
    pub fn write_in_order<T, E>(
        &self,
        pane_id: &str,
        id: Option<u64>,
        write: impl FnOnce() -> Result<T, E>,
    ) -> Result<T, E> {
        let _order = self.in_order();
        if let Some(id) = id {
            let mut origins = self.origins.lock();
            if let Some(at) = origins
                .iter()
                .position(|origin| origin.id == id && origin.pane_id.is_none())
            {
                // Dispatched now, so a Block started before this write is not it, and queued in
                // write order rather than gate order: an approval is answered long before it is
                // written, and others may be written meanwhile.
                if let Some(mut origin) = origins.remove(at) {
                    origin.pane_id = Some(pane_id.to_string());
                    origin.writing = true;
                    origin.at = tervin_core::now();
                    self.shadow(&mut origin);
                    origins.push_back(origin);
                }
            }
        }
        let wrote = write();
        if let Some(id) = id {
            match wrote {
                Ok(_) => self.written(id),
                Err(_) => {
                    self.withdraw(id);
                }
            }
        }
        wrote
    }

    /// The write of a dispatch filed by [`Self::dispatched_by_external`] went through.
    pub fn written(&self, id: u64) {
        let mut origins = self.origins.lock();
        if let Some(origin) = origins.iter_mut().find(|origin| origin.id == id) {
            origin.writing = false;
        }
        self.settled.notify_all();
    }

    /// A dispatch whose bytes never reached the pane, so that the next command typed there
    /// is not filed under it. `false` when it was already gone, which a claim waiting for the
    /// write leaves only to a write slower than [`SETTLES_WITHIN`], and then no Block has it.
    pub fn withdraw(&self, id: u64) -> bool {
        let mut origins = self.origins.lock();
        let before = origins.len();
        origins.retain(|origin| origin.id != id);
        // Its bytes never went, so it has no Block to come (#697).
        self.retired.lock().retain(|(retired, ..)| *retired != id);
        self.settled.notify_all();
        origins.len() != before
    }

    fn record(
        &self,
        actor: Actor,
        command: &str,
        cwd: &str,
        pane_id: Option<String>,
        decision: Option<&str>,
        at: Timestamp,
    ) -> u64 {
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        let mut origins = self.origins.lock();
        if origins.len() >= MAX_PENDING_ORIGINS {
            // Never one a Block has reserved: its claim would then take the next that fits.
            let oldest = origins.iter().position(|origin| !origin.reserved);
            if let Some(dropped) = oldest.and_then(|at| origins.remove(at)) {
                tracing::warn!(
                    "dropped the ledger origin for `{}`, which has not become a block while \
                     {MAX_PENDING_ORIGINS} other unattended dispatches were made; it will be \
                     recorded as the user's",
                    dropped.command
                );
            }
        }
        // Only a control-socket submit is filed before its write; the others once written.
        let writing = matches!(actor, Actor::External { .. } | Actor::Sidecar { .. });
        let mut origin = Origin {
            id,
            actor,
            command: command.trim().to_string(),
            cwd: cwd.to_string(),
            pane_id,
            decision: decision.map(str::to_string),
            at,
            host: LOCAL_HOST.to_string(),
            writing,
            reserved: false,
            retired: false,
            judged: false,
        };
        self.shadow(&mut origin);
        origins.push_back(origin);
        id
    }

    /// Retires `origin`, now in a pane, if a retired dispatch of its line went there inside the
    /// window before it: that one's own Block may come later and take this (#697).
    fn shadow(&self, origin: &mut Origin) {
        let Some(pane_id) = &origin.pane_id else {
            return;
        };
        let since = origin.at - SignedDuration::from_millis(CLAIMABLE_FOR_MS);
        let shadowed = self.retired.lock().iter().any(|(_, pane, command, at)| {
            pane == pane_id && *command == origin.command && (since..=origin.at).contains(at)
        });
        self.retire(origin, shadowed);
    }

    /// [`Self::shadow`] for the dispatches already queued, as a retirement can be learnt only
    /// when the Block that judges it finishes, after later ones were filed (#697).
    fn shadow_queued(&self, origins: &mut VecDeque<Origin>) {
        loop {
            let mut more = false;
            for origin in origins.iter_mut() {
                if !origin.retired && !origin.reserved {
                    self.shadow(origin);
                    more |= origin.retired;
                }
            }
            if !more {
                return;
            }
        }
    }

    /// Retires `origin` if `retire`, and notes it for [`Self::shadow`].
    fn retire(&self, origin: &mut Origin, retire: bool) {
        if !retire || origin.retired {
            return;
        }
        origin.retired = true;
        let Some(pane_id) = &origin.pane_id else {
            return;
        };
        let mut retired = self.retired.lock();
        // By age and not by count, so other panes' retirements cannot push this one out early;
        // twice the window, for a dispatch stamped before it was filed.
        let since = tervin_core::now() - SignedDuration::from_millis(2 * CLAIMABLE_FOR_MS);
        retired.retain(|(.., at)| *at >= since);
        retired.push_back((
            origin.id,
            pane_id.clone(),
            origin.command.clone(),
            origin.at,
        ));
    }

    /// The bytes a gate allowed reached a pane. `id` is the one its answer carried.
    ///
    /// By id and not by text: the same line can be allowed for two triggers at once, and an
    /// allow nobody submitted is left behind under it (#496).
    pub fn written_to_a_pane(&self, pane_id: &str, id: u64) {
        let mut origins = self.origins.lock();
        if let Some(origin) = origins
            .iter_mut()
            .find(|origin| origin.id == id && origin.pane_id.is_none())
        {
            origin.pane_id = Some(pane_id.to_string());
            self.shadow(origin);
        }
    }

    /// The runner that wrote dispatch `id` saw its pane run another command instead (#666).
    ///
    /// Retired rather than withdrawn: the runner cannot tell a write that ran as part of that
    /// command (`echo ` left at the prompt) from one that runs after it, and withdrawing the
    /// second would hand its Block the next dispatch's name. `false` for a dispatch the control
    /// socket filed, which the renderer did not write, and for one already gone.
    pub fn not_run(&self, id: u64) -> bool {
        let mut origins = self.origins.lock();
        let Some(origin) = origins.iter_mut().find(|origin| {
            origin.id == id
                && !matches!(origin.actor, Actor::External { .. } | Actor::Sidecar { .. })
        }) else {
            return false;
        };
        self.retire(origin, true);
        self.shadow_queued(&mut origins);
        true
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
        self.settle(self.reserve(block), block)
    }

    /// The first half of [`Self::claim`]: the dispatch this Block is, held for it, taken where
    /// Blocks finish and in their order (#306), and never waiting there.
    pub fn reserve(&self, block: &Block) -> Option<Reserved> {
        // A Block with a Thread here is a pane's, opened for that Thread, and is claimed like
        // any pane's (#307): a managed agent's own go through `ledger::record_agent_block`.
        let mut origins = self.origins.lock();
        // The runner's own rule (#666), applied here, where Blocks finish in the shell's order,
        // and to the control socket's dispatches too (#690): if the first Block to start in the
        // pane after a write is another command, the write ran as part of it or runs later.
        for origin in origins.iter_mut() {
            if !origin.judged
                && origin.pane_id.as_deref() == Some(block.pane_id.as_str())
                && block.started_at >= origin.at
            {
                origin.judged = true;
                // In another directory too: the gate was asked about this one (#697).
                let other = origin.command != block.command.trim() || origin.cwd != block.cwd;
                self.retire(origin, other);
            }
        }
        self.shadow_queued(&mut origins);
        let at = origins
            .iter()
            .position(|origin| !origin.reserved && origin.fits(block))?;
        if origins[at].retired {
            // This Block may be any later dispatch of the line written before it started, so
            // each of those may be the next Block's to take, and none names it (#690).
            for origin in origins.iter_mut() {
                let fits = !origin.reserved && origin.fits(block);
                self.retire(origin, fits);
            }
            self.shadow_queued(&mut origins);
        }
        if origins[at].writing {
            origins[at].reserved = true;
            return Some(Reserved(Held::Waiting(origins[at].id)));
        }
        origins
            .remove(at)
            .map(|origin| Reserved(Held::Taken(origin.claimed())))
    }

    /// The second half of [`Self::claim`]: the reserved dispatch, once its write has settled.
    ///
    /// Waits, so it runs where the row is written and not where Blocks finish: a write still
    /// under way can fail, and then this Block is the person's, typed there meanwhile (#586).
    pub fn settle(&self, reserved: Option<Reserved>, block: &Block) -> Option<Claimed> {
        let mut id = match reserved? {
            Reserved(Held::Taken(claimed)) => return Some(claimed),
            Reserved(Held::Waiting(id)) => id,
        };
        let mut origins = self.origins.lock();
        let deadline = std::time::Instant::now() + SETTLES_WITHIN;
        loop {
            while origins
                .iter()
                .any(|origin| origin.id == id && origin.writing)
                && std::time::Instant::now() < deadline
            {
                self.settled.wait_until(&mut origins, deadline);
            }
            if let Some(at) = origins.iter().position(|origin| origin.id == id) {
                if origins[at].writing {
                    // Never settled: a lost name rather than a guessed one.
                    origins.remove(at);
                    tracing::warn!(
                        "a write to pane {} did not settle within {SETTLES_WITHIN:?}, so its \
                         Block is recorded without the dispatch",
                        block.pane_id.as_str()
                    );
                    return None;
                }
                return origins.remove(at).map(Origin::claimed);
            }
            // Gone is withdrawn: look again for one that fits.
            let at = origins
                .iter()
                .position(|origin| !origin.reserved && origin.fits(block))?;
            origins[at].reserved = true;
            id = origins[at].id;
        }
    }

    /// How many dispatches are waiting, gated and dispatched alike.
    ///
    /// Behind `cfg(test)` for `trigger_capture::PendingCaptures::waiting`'s reason: the
    /// bound is the only thing this answers, and a queue depth on a surface would be a
    /// number the reader can do nothing about.
    #[cfg(test)]
    pub(crate) fn waiting(&self) -> usize {
        self.origins.lock().len()
    }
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
    // The seal refuses a NUL in a name, and a refused row is a Run lost.
    let value = value.trim().replace('\0', "\u{FFFD}");
    if value.is_empty() {
        unnamed.to_string()
    } else {
        value
    }
}

impl Origin {
    /// What the Block that took this dispatch is recorded under.
    ///
    /// A retired one's Block is the dispatch run late, a person's identical line or a later
    /// dispatch's, and nothing says which (#666, #690): never the dispatch's approval, and
    /// unresolved rather than any name, a step's included.
    fn claimed(self) -> Claimed {
        if !self.retired {
            return Claimed {
                actor: self.actor,
                decision: self.decision,
            };
        }
        Claimed {
            actor: Actor::Unresolved,
            decision: None,
        }
    }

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
        (SignedDuration::ZERO..=SignedDuration::from_millis(CLAIMABLE_FOR_MS)).contains(&since)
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
        block.started_at = at + SignedDuration::from_millis(after_ms);
        block.ended_at = Some(block.started_at + SignedDuration::from_secs(1));
        block.status = BlockStatus::Succeeded;
        block.exit_code = Some(0);
        block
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
        let id = origins.gated_for_trigger(name, command, cwd, None, at);
        origins.written_to_a_pane(pane.as_str(), id);
    }

    /// The name a claim carries, for the cases whose question is who ran the command.
    fn actor_claimed(origins: &PendingOrigins, block: &Block) -> Option<Actor> {
        origins.claim(block).map(|claimed| claimed.actor)
    }

    #[test]
    fn a_triggers_block_that_ends_before_its_write_returns_is_still_the_triggers() {
        // #306, item 1: the dispatch reached a pane only after the write returned, so a fast
        // command's Block, claimed meanwhile, found nothing and was sealed as the person's.
        let origins = std::sync::Arc::new(PendingOrigins::default());
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        let id = origins.gated_for_trigger("Rust error", "cargo fmt", "/tmp/p", None, at);
        let ran = block(&pane, "cargo fmt", "/tmp/p", at, 1);
        let mut claim = None;
        let _ = origins.write_in_order(pane.as_str(), Some(id), || {
            let (origins, ran) = (std::sync::Arc::clone(&origins), ran.clone());
            claim = Some(std::thread::spawn(move || actor_claimed(&origins, &ran)));
            // The command ends and its Block is claimed while the write is still returning.
            std::thread::sleep(std::time::Duration::from_millis(100));
            Ok::<(), ()>(())
        });
        assert_eq!(
            claim.unwrap().join().unwrap(),
            Some(Actor::Trigger {
                name: "Rust error".to_string()
            })
        );
    }

    #[test]
    fn a_command_started_before_the_write_is_not_the_dispatch_however_early_its_gate() {
        // Review of #306 item 3: an approval is stamped when it is answered, and the person's
        // identical line started before the runner wrote the approved one.
        let origins = PendingOrigins::default();
        let gated_at = tervin_core::now() - SignedDuration::from_secs(2);
        let pane = tervin_core::PaneId::new();
        let id = origins.gated_for_trigger("Rust error", "sleep 2", "/tmp/p", None, gated_at);
        let persons = block(&pane, "sleep 2", "/tmp/p", gated_at, 1_000);
        origins
            .write_in_order(pane.as_str(), Some(id), || Ok::<(), ()>(()))
            .unwrap();
        assert_eq!(actor_claimed(&origins, &persons), None);
    }

    #[test]
    fn dispatches_are_claimed_in_the_order_they_were_written_not_gated() {
        // Review of #306 item 3: trigger A was approved first and written second.
        let origins = PendingOrigins::default();
        let gated_at = tervin_core::now() - SignedDuration::from_secs(1);
        let pane = tervin_core::PaneId::new();
        let a = origins.gated_for_trigger("A", "echo ok", "/tmp/p", None, gated_at);
        let b = origins.gated_for_trigger("B", "echo ok", "/tmp/p", None, gated_at);
        for id in [b, a] {
            origins
                .write_in_order(pane.as_str(), Some(id), || Ok::<(), ()>(()))
                .unwrap();
        }
        let first = block(&pane, "echo ok", "/tmp/p", tervin_core::now(), 10);
        assert_eq!(
            actor_claimed(&origins, &first),
            Some(Actor::Trigger {
                name: "B".to_string()
            })
        );
    }

    #[test]
    fn a_name_carrying_a_nul_is_still_one_a_row_can_hold() {
        // Review of #306/#307: the seal refuses a NUL, and a refused row is a lost Run.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        let id = origins.dispatched_by_external(
            "build\0worker",
            "ls",
            "/tmp/p",
            pane.as_str(),
            None,
            at,
        );
        origins.written(id);
        let actor = actor_claimed(&origins, &block(&pane, "ls", "/tmp/p", at, 1)).unwrap();
        assert!(!actor.name().contains('\0'), "{actor:?}");
    }

    #[test]
    fn a_request_still_held_keeps_its_parked_dispatch_however_many_follow_it() {
        // Review of #306 item 3: the 33rd parked request evicted the first, still pending.
        let origins = PendingOrigins::default();
        for n in 0..=MAX_PENDING_ORIGINS {
            origins.park(
                &format!("req_{n}"),
                Some("Rust error"),
                "ls",
                ("local", "/tmp/p"),
                |_| true,
            );
        }
        assert!(origins.unpark("req_0").is_some());
    }

    #[test]
    fn a_reserved_dispatch_is_the_blocks_however_many_are_filed_before_it_settles() {
        // Review of #586, P1.2: the 33rd filing evicted A's reservation, and A's Block then
        // took B's dispatch.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        let filed = |tool: &str, writing: bool| {
            let id = origins.dispatched_by_external(tool, "pwd", "/tmp/p", pane.as_str(), None, at);
            if !writing {
                origins.written(id);
            }
        };
        filed("A", false);
        filed("B", false);
        filed("C", true);
        for n in 3..MAX_PENDING_ORIGINS {
            origins.gated_for_trigger("t", &format!("echo {n}"), "/tmp/p", None, at);
        }
        let a = block(&pane, "pwd", "/tmp/p", at, 10);
        let reserved = origins.reserve(&a);
        let (b, c) = (
            block(&pane, "pwd", "/tmp/p", at, 20),
            block(&pane, "pwd", "/tmp/p", at, 30),
        );
        let (reserved_b, reserved_c) = (origins.reserve(&b), origins.reserve(&c));
        for n in 0..MAX_PENDING_ORIGINS {
            origins.gated_for_trigger("t", &format!("ls {n}"), "/tmp/p", None, at);
        }
        let tool = |claimed: Option<Claimed>| claimed.map(|c| c.actor.name().to_string());
        assert_eq!(tool(origins.settle(reserved, &a)), Some("A".to_string()));
        assert_eq!(tool(origins.settle(reserved_b, &b)), Some("B".to_string()));
        let written = origins
            .origins
            .lock()
            .iter()
            .find(|o| o.writing)
            .map(|o| o.id);
        origins.written(written.expect("C's write, reserved, was evicted"));
        assert_eq!(tool(origins.settle(reserved_c, &c)), Some("C".to_string()));
    }

    #[test]
    fn a_write_slower_than_a_second_that_fails_leaves_the_block_unclaimed() {
        // #586: the claim stopped waiting after a second and took the tool's name onto the
        // person's identical Block, typed while the write hung and then failed.
        let origins = std::sync::Arc::new(PendingOrigins::default());
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        let id =
            origins.dispatched_by_external("deploy.sh", "pwd", "/tmp/p", pane.as_str(), None, at);
        let persons = block(&pane, "pwd", "/tmp/p", at, 10);
        // Reserved where Blocks finish, in order, without waiting there.
        let asked = std::time::Instant::now();
        let reserved = origins.reserve(&persons);
        assert!(asked.elapsed() < std::time::Duration::from_millis(500));
        let failing = {
            let origins = std::sync::Arc::clone(&origins);
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(1_500));
                origins.withdraw(id)
            })
        };
        assert_eq!(origins.settle(reserved, &persons), None);
        assert!(failing.join().unwrap(), "a Block had claimed it");
    }

    #[test]
    fn a_write_that_fails_leaves_nothing_to_claim() {
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        let id = origins.gated_for_trigger("Rust error", "cargo fmt", "/tmp/p", None, at);
        assert!(origins
            .write_in_order(pane.as_str(), Some(id), || Err::<(), _>("closed"))
            .is_err());
        assert_eq!(
            actor_claimed(&origins, &block(&pane, "cargo fmt", "/tmp/p", at, 1)),
            None
        );
    }

    #[test]
    fn dispatches_are_filed_in_the_order_their_bytes_are_written() {
        // #306, round 1: socket client A filed its origin and paused; B filed, wrote and
        // finished, and B's Block took A's older origin. Filing and writing are one step now.
        let origins = std::sync::Arc::new(PendingOrigins::default());
        let pane = tervin_core::PaneId::new();
        let at = tervin_core::now();
        let (paused, resume) = (
            std::sync::Arc::new(std::sync::Barrier::new(2)),
            std::sync::Arc::new(std::sync::Barrier::new(2)),
        );
        let a = {
            let (origins, pane) = (std::sync::Arc::clone(&origins), pane.clone());
            let (paused, resume) = (
                std::sync::Arc::clone(&paused),
                std::sync::Arc::clone(&resume),
            );
            std::thread::spawn(move || {
                let _order = origins.in_order();
                let id =
                    origins.dispatched_by_external("a", "echo ok", "/tmp", pane.as_str(), None, at);
                paused.wait();
                resume.wait();
                origins.written(id);
            })
        };
        paused.wait();
        let b = {
            let (origins, pane) = (std::sync::Arc::clone(&origins), pane.clone());
            std::thread::spawn(move || {
                let _order = origins.in_order();
                let id =
                    origins.dispatched_by_external("b", "echo ok", "/tmp", pane.as_str(), None, at);
                origins.written(id);
            })
        };
        std::thread::sleep(std::time::Duration::from_millis(100));
        assert_eq!(
            origins.waiting(),
            1,
            "B was filed while A was still writing"
        );
        resume.wait();
        a.join().unwrap();
        b.join().unwrap();
        assert_eq!(
            actor_claimed(&origins, &block(&pane, "echo ok", "/tmp", at, 1)),
            Some(Actor::External {
                tool: "a".to_string()
            })
        );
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
        let id = origins.gated_for_trigger(
            "Rust error",
            "cargo fmt",
            "/tmp/project",
            Some("audit-1"),
            at,
        );
        origins.written_to_a_pane(trigger_pane.as_str(), id);
        let written = origins.dispatched_by_external(
            "deploy.sh",
            "make release",
            "/tmp/project",
            tool_pane.as_str(),
            Some("audit-2"),
            at,
        );
        origins.written(written);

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
        let id = origins.gated_for_a_step("cargo fmt", "/tmp/project", Some("audit-1"), at);
        origins.written_to_a_pane(pane.as_str(), id);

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
        just_before.started_at = at - SignedDuration::from_micros(500);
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
        let written = origins.dispatched_by_external(
            "deploy.sh",
            "make release",
            "/tmp/project",
            mine.as_str(),
            None,
            at,
        );
        origins.written(written);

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
            at + SignedDuration::from_millis(10),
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
        let written = origins.dispatched_by_external(
            "deploy.sh",
            "make release",
            "/tmp/p",
            one.as_str(),
            None,
            at,
        );
        origins.written(written);
        let written = origins.dispatched_by_external(
            "deploy.sh",
            "make release",
            "/tmp/p",
            two.as_str(),
            None,
            at,
        );
        origins.written(written);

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
    fn a_write_is_the_dispatch_that_was_gated_for_it_whichever_order_they_land_in() {
        // #496. Two triggers propose one line in one directory, and the second one's write
        // reaches its pane first. Told apart by the line alone, each took the other's name.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let (a, b) = (tervin_core::PaneId::new(), tervin_core::PaneId::new());
        // An allow the same trigger never submitted, which must not be taken either.
        origins.gated_for_trigger("B", "echo ready", "/tmp/project", None, at);
        let for_a = origins.gated_for_trigger("A", "echo ready", "/tmp/project", Some("a"), at);
        let for_b = origins.gated_for_trigger("B", "echo ready", "/tmp/project", Some("b"), at);
        origins.written_to_a_pane(b.as_str(), for_b);
        origins.written_to_a_pane(a.as_str(), for_a);

        for (pane, name, decision) in [(&b, "B", "b"), (&a, "A", "a")] {
            let ran = block(pane, "echo ready", "/tmp/project", at, 40);
            assert_eq!(
                origins.claim(&ran),
                Some(Claimed {
                    actor: Actor::Trigger {
                        name: name.to_string()
                    },
                    decision: Some(decision.to_string()),
                })
            );
            assert_eq!(
                origins.claim(&ran),
                None,
                "one write promoted two dispatches"
            );
        }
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
    fn a_pane_opened_for_a_thread_is_claimed_like_any_pane() {
        // #307: the Blocks with a Thread that reach a claim are a pane's; an agent's own go
        // through `ledger::record_agent_block`, which claims nothing.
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

        let mut tagged = block(&pane, "cargo fmt", "/tmp/project", at, 40);
        tagged.thread_id = Some(tervin_core::ThreadId::new());

        assert_eq!(
            actor_claimed(&origins, &tagged),
            Some(Actor::Trigger {
                name: "Rust error".to_string()
            })
        );
    }

    #[test]
    fn surrounding_whitespace_is_not_a_different_command() {
        // Tervin writes the line and a return; the shell reports the line it is running.
        // The one difference either side legitimately introduces is space around it.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        dispatched_by_trigger(
            &origins,
            "Rust error",
            " cargo fmt ",
            "/tmp/project",
            &pane,
            at,
        );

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
        // A pane each: in one pane, the first command run after them all would retire the rest (#679).
        let panes: Vec<_> = (0..=MAX_PENDING_ORIGINS)
            .map(|_| tervin_core::PaneId::new())
            .collect();
        for (n, pane) in panes.iter().enumerate() {
            let command = format!("echo {n}");
            dispatched_by_trigger(
                &origins,
                &format!("t{n}"),
                &command,
                "/tmp/project",
                pane,
                at,
            );
        }

        assert_eq!(
            origins.claim(&block(&panes[0], "echo 0", "/tmp/project", at, 40)),
            None,
            "the evicted dispatch was still claimable"
        );
        for (n, pane) in panes.iter().enumerate().skip(1) {
            let command = format!("echo {n}");
            assert_eq!(
                actor_claimed(&origins, &block(pane, &command, "/tmp/project", at, 40)),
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
        let written = origins.dispatched_by_external(
            "   ",
            "make release",
            "/tmp/project",
            pane.as_str(),
            None,
            at,
        );
        origins.written(written);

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
        long.ended_at = Some(long.started_at + SignedDuration::from_hours(1));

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
        let body = |of: &str| {
            let (_, after) = include_str!("commands.rs")
                .split_once(&format!("pub fn {of}("))
                .expect("it is no longer spelled that way");
            after.split_once("\n}\n").expect("it has no end").0
        };

        assert!(
            body("pty_write").contains("write_to_pane(&state, &pane, &data, origin)")
                && body("write_to_pane").contains("write_in_order(pane.as_str(), origin"),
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

    #[test]
    fn a_claim_waiting_on_a_write_keeps_its_dispatch_from_a_later_block() {
        // Review of fix-security-11, finding 2: the person's Block, ending while the tool's
        // claim waits, must not take the dispatch from it.
        let origins = std::sync::Arc::new(PendingOrigins::default());
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        let id = origins.dispatched_by_external(
            "deploy.sh",
            "make release",
            "/tmp/project",
            pane.as_str(),
            None,
            at,
        );
        let tools = {
            let (origins, pane) = (std::sync::Arc::clone(&origins), pane.clone());
            std::thread::spawn(move || {
                origins.claim(&block(&pane, "make release", "/tmp/project", at, 10))
            })
        };
        std::thread::sleep(std::time::Duration::from_millis(100));
        // Without waiting too: a wait would end on the write, and then race the tool's.
        let asked = std::time::Instant::now();
        assert_eq!(
            origins.claim(&block(&pane, "make release", "/tmp/project", at, 40)),
            None
        );
        assert!(
            asked.elapsed() < SETTLES_WITHIN / 2,
            "{:?}",
            asked.elapsed()
        );
        origins.written(id);
        assert!(
            tools.join().unwrap().is_some(),
            "the tool's Block lost its dispatch"
        );
    }

    #[test]
    fn a_dispatch_its_runner_saw_run_as_another_command_names_no_later_block() {
        // #666 item 2: `echo ` was left at the prompt, so the trigger's `pwd` ran as `echo pwd`,
        // and the person then typed `pwd` inside the window.
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        let id =
            origins.gated_for_trigger("Where", "pwd", "/tmp/p", Some("row"), tervin_core::now());
        origins
            .write_in_order(pane.as_str(), Some(id), || Ok::<(), ()>(()))
            .unwrap();
        let at = tervin_core::now();
        assert_eq!(
            origins.claim(&block(&pane, "echo pwd", "/tmp/p", at, 10)),
            None
        );
        assert!(origins.not_run(id));
        assert_eq!(
            origins.claim(&block(&pane, "pwd", "/tmp/p", at, 2_000)),
            Some(Claimed {
                actor: Actor::Unresolved,
                decision: None,
            })
        );
        assert_eq!(origins.waiting(), 0);
    }

    #[test]
    fn a_dispatch_the_pane_ran_as_another_command_names_no_later_block_before_its_runner_says_so() {
        // #679: `echo pwd`'s row is slow to be written, so the person's `pwd` reaches the claim
        // before the renderer hears of `echo pwd` and retires the trigger's dispatch.
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        let id =
            origins.gated_for_trigger("Where", "pwd", "/tmp/p", Some("row"), tervin_core::now());
        origins
            .write_in_order(pane.as_str(), Some(id), || Ok::<(), ()>(()))
            .unwrap();
        let at = tervin_core::now();
        let echo = origins.reserve(&block(&pane, "echo pwd", "/tmp/p", at, 10));
        let persons = block(&pane, "pwd", "/tmp/p", at, 2_000);
        let reserved = origins.reserve(&persons);
        assert_eq!(
            origins.settle(echo, &block(&pane, "echo pwd", "/tmp/p", at, 10)),
            None
        );
        assert_eq!(
            origins.settle(reserved, &persons),
            Some(Claimed {
                actor: Actor::Unresolved,
                decision: None,
            })
        );
    }

    #[test]
    fn a_dispatch_its_own_block_holds_is_not_retired_by_the_next() {
        // #679: the next command can finish before the write its Block waits on has settled.
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        let id = origins.gated_for_trigger("Where", "pwd", "/tmp/p", None, tervin_core::now());
        let mut own = None;
        origins
            .write_in_order(pane.as_str(), Some(id), || {
                let at = tervin_core::now();
                let pwd = block(&pane, "pwd", "/tmp/p", at, 10);
                own = Some((origins.reserve(&pwd), pwd));
                let _ = origins.reserve(&block(&pane, "ls", "/tmp/p", at, 20));
                Ok::<(), ()>(())
            })
            .unwrap();
        let (reserved, pwd) = own.unwrap();
        assert_eq!(
            origins.settle(reserved, &pwd).map(|claimed| claimed.actor),
            Some(Actor::Trigger {
                name: "Where".to_string()
            })
        );
    }

    #[test]
    fn only_the_first_block_after_a_write_can_retire_it() {
        // Review of fix-ledger-7, P2: B's `pwd` ran first and ended A's runner's wait as A's own,
        // so the person's `sleep 1` after it says nothing about A's `pwd`, which then ran.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        let b =
            origins.dispatched_by_external("deploy.sh", "pwd", "/tmp/p", pane.as_str(), None, at);
        origins.written(b);
        dispatched_by_trigger(&origins, "A", "pwd", "/tmp/p", &pane, at);
        assert!(origins
            .claim(&block(&pane, "pwd", "/tmp/p", at, 10))
            .is_some());
        assert_eq!(
            origins.claim(&block(&pane, "sleep 1", "/tmp/p", at, 20)),
            None
        );
        assert_eq!(
            actor_claimed(&origins, &block(&pane, "pwd", "/tmp/p", at, 1_030)),
            Some(Actor::Trigger {
                name: "A".to_string()
            })
        );
    }

    #[test]
    fn a_dispatch_retired_by_its_runner_moves_no_other_dispatchs_name() {
        // Review of fix-ledger-5, P1.1: a person's queued `echo pwd` ran after tool A wrote `pwd`,
        // so A's runner retired A, and A's `pwd` then ran after all, before B's.
        // Review of fix-ledger-6, P1.1: A's own Block is then unresolved, never the person's.
        // B's write came before `echo pwd` too, so B is retired with it (#679): unresolved, and
        // never A's name.
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        let a = origins.gated_for_trigger("A", "pwd", "/tmp/p", Some("a"), tervin_core::now());
        origins
            .write_in_order(pane.as_str(), Some(a), || Ok::<(), ()>(()))
            .unwrap();
        let b = origins.gated_for_trigger("B", "pwd", "/tmp/p", Some("b"), tervin_core::now());
        origins
            .write_in_order(pane.as_str(), Some(b), || Ok::<(), ()>(()))
            .unwrap();
        let at = tervin_core::now();
        assert_eq!(
            origins.claim(&block(&pane, "echo pwd", "/tmp/p", at, 10)),
            None
        );
        assert!(origins.not_run(a));
        assert_eq!(
            origins.claim(&block(&pane, "pwd", "/tmp/p", at, 20)),
            Some(Claimed {
                actor: Actor::Unresolved,
                decision: None,
            })
        );
        assert_eq!(
            origins.claim(&block(&pane, "pwd", "/tmp/p", at, 30)),
            Some(Claimed {
                actor: Actor::Unresolved,
                decision: None,
            })
        );
    }

    #[test]
    fn a_steps_retired_dispatch_names_nobody_as_another_dispatch_may_have_taken_it() {
        // Review of fix-ledger-8, P1.5: the step's `pwd` ran as `echo pwd`, then a tool sent
        // `pwd`, whose Block takes the step's retired place and so is not the person's either.
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        let id = origins.gated_for_a_step("pwd", "/tmp/p", Some("row"), tervin_core::now());
        origins
            .write_in_order(pane.as_str(), Some(id), || Ok::<(), ()>(()))
            .unwrap();
        let at = tervin_core::now();
        assert_eq!(
            origins.claim(&block(&pane, "echo pwd", "/tmp/p", at, 10)),
            None
        );
        let b = origins.dispatched_by_external(
            "deploy.sh",
            "pwd",
            "/tmp/p",
            pane.as_str(),
            Some("b"),
            at + SignedDuration::from_millis(20),
        );
        origins.written(b);
        assert_eq!(
            origins.claim(&block(&pane, "pwd", "/tmp/p", at, 30)),
            Some(Claimed {
                actor: Actor::Unresolved,
                decision: None,
            })
        );
    }

    #[test]
    fn a_later_identical_dispatch_lends_the_person_no_name_after_a_retired_one() {
        // #690: A's `pwd` ran as `echo pwd`; B then sent `pwd`, and the person typed `pwd`
        // within B's window. B's Block takes A's retired place, so the person's must not take B's.
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        let a = origins.gated_for_trigger("A", "pwd", "/tmp/p", Some("a"), tervin_core::now());
        origins
            .write_in_order(pane.as_str(), Some(a), || Ok::<(), ()>(()))
            .unwrap();
        let at = tervin_core::now();
        assert_eq!(
            origins.claim(&block(&pane, "echo pwd", "/tmp/p", at, 10)),
            None
        );
        let b = origins.dispatched_by_external(
            "deploy.sh",
            "pwd",
            "/tmp/p",
            pane.as_str(),
            Some("b"),
            at + SignedDuration::from_millis(20),
        );
        origins.written(b);
        let unresolved = Some(Claimed {
            actor: Actor::Unresolved,
            decision: None,
        });
        assert_eq!(
            origins.claim(&block(&pane, "pwd", "/tmp/p", at, 30)),
            unresolved
        );
        assert_eq!(
            origins.claim(&block(&pane, "pwd", "/tmp/p", at, 40)),
            unresolved
        );
    }

    #[test]
    fn a_control_socket_dispatch_the_pane_ran_as_another_command_names_no_later_block() {
        // #690: `echo ` was left at the prompt, so the tool's `pwd` ran as `echo pwd`, and the
        // person then typed `pwd` inside the window.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        let id = origins.dispatched_by_external(
            "deploy.sh",
            "pwd",
            "/tmp/p",
            pane.as_str(),
            Some("row"),
            at,
        );
        origins.written(id);
        assert_eq!(
            origins.claim(&block(&pane, "echo pwd", "/tmp/p", at, 10)),
            None
        );
        assert_eq!(
            origins.claim(&block(&pane, "pwd", "/tmp/p", at, 2_000)),
            Some(Claimed {
                actor: Actor::Unresolved,
                decision: None,
            })
        );
    }

    /// What a Block takes when nothing may be named: no actor and no decision.
    const UNRESOLVED: Option<Claimed> = Some(Claimed {
        actor: Actor::Unresolved,
        decision: None,
    });

    #[test]
    fn a_retired_dispatchs_late_block_takes_no_dispatch_written_after_it_was_taken() {
        // #697 (fix-ledger-8 review, P1.4): the person's `true` and `sleep 1` were queued ahead
        // of trigger A's `sleep 1`; B sent `sleep 1` while the person's was running.
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        let a = origins.gated_for_trigger("A", "sleep 1", "/tmp/p", Some("a"), tervin_core::now());
        origins
            .write_in_order(pane.as_str(), Some(a), || Ok::<(), ()>(()))
            .unwrap();
        let at = tervin_core::now();
        assert_eq!(origins.claim(&block(&pane, "true", "/tmp/p", at, 10)), None);
        assert_eq!(
            origins.claim(&block(&pane, "sleep 1", "/tmp/p", at, 20)),
            UNRESOLVED
        );
        let b = origins.dispatched_by_external(
            "deploy.sh",
            "sleep 1",
            "/tmp/p",
            pane.as_str(),
            Some("b"),
            at + SignedDuration::from_millis(30),
        );
        origins.written(b);
        // A's own `sleep 1`, late.
        assert_eq!(
            origins.claim(&block(&pane, "sleep 1", "/tmp/p", at, 1_030)),
            UNRESOLVED
        );
    }

    #[test]
    fn a_retired_dispatchs_block_after_its_window_takes_no_later_dispatch() {
        // #697 (P1.4, expiry): A's `pwd` was queued behind the person's `sleep 6`, and B sent
        // `pwd` four seconds into the sleep.
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        let a = origins.gated_for_trigger("A", "pwd", "/tmp/p", Some("a"), tervin_core::now());
        origins
            .write_in_order(pane.as_str(), Some(a), || Ok::<(), ()>(()))
            .unwrap();
        let at = tervin_core::now();
        let b = origins.dispatched_by_external(
            "deploy.sh",
            "pwd",
            "/tmp/p",
            pane.as_str(),
            Some("b"),
            at + SignedDuration::from_millis(4_000),
        );
        origins.written(b);
        // The sleep ends, and so retires A, only after B was sent (review of #697, P1.2).
        assert_eq!(
            origins.claim(&block(&pane, "sleep 6", "/tmp/p", at, 10)),
            None
        );
        assert_eq!(
            origins.claim(&block(&pane, "pwd", "/tmp/p", at, 6_010)),
            UNRESOLVED
        );
    }

    #[test]
    fn a_retired_dispatchs_block_after_its_eviction_takes_no_later_dispatch() {
        // #697 (P1.4, eviction): A was retired while its `pwd` still waited, enough gates were
        // filed to evict it, and B sent `pwd` before A's ran.
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        let a = origins.gated_for_trigger("A", "pwd", "/tmp/p", Some("a"), tervin_core::now());
        origins
            .write_in_order(pane.as_str(), Some(a), || Ok::<(), ()>(()))
            .unwrap();
        let at = tervin_core::now();
        assert_eq!(
            origins.claim(&block(&pane, "sleep 1", "/tmp/p", at, 10)),
            None
        );
        for n in 0..MAX_PENDING_ORIGINS {
            origins.gated_for_trigger("t", &format!("ls {n}"), "/tmp/p", None, at);
        }
        let b = origins.dispatched_by_external(
            "deploy.sh",
            "pwd",
            "/tmp/p",
            pane.as_str(),
            Some("b"),
            at + SignedDuration::from_millis(20),
        );
        origins.written(b);
        assert_eq!(
            origins.claim(&block(&pane, "pwd", "/tmp/p", at, 1_010)),
            UNRESOLVED
        );
    }

    #[test]
    fn a_retired_dispatch_is_remembered_however_many_other_panes_retire_theirs() {
        // Review of #697, P1.3: 32 retirements elsewhere pushed A's out before B was sent.
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        let a = origins.gated_for_trigger("A", "pwd", "/tmp/p", Some("a"), tervin_core::now());
        origins
            .write_in_order(pane.as_str(), Some(a), || Ok::<(), ()>(()))
            .unwrap();
        let at = tervin_core::now();
        assert_eq!(origins.claim(&block(&pane, "true", "/tmp/p", at, 10)), None);
        for _ in 0..=MAX_PENDING_ORIGINS {
            let elsewhere = tervin_core::PaneId::new();
            let id = origins.gated_for_trigger("t", "ls", "/tmp/p", None, at);
            origins
                .write_in_order(elsewhere.as_str(), Some(id), || Ok::<(), ()>(()))
                .unwrap();
            assert!(origins.not_run(id));
        }
        let b = origins.dispatched_by_external(
            "deploy.sh",
            "pwd",
            "/tmp/p",
            pane.as_str(),
            Some("b"),
            at + SignedDuration::from_millis(20),
        );
        origins.written(b);
        assert_eq!(
            origins.claim(&block(&pane, "pwd", "/tmp/p", at, 1_010)),
            UNRESOLVED
        );
    }

    #[test]
    fn a_retired_dispatchs_block_in_another_directory_takes_no_dispatch_sent_there() {
        // Review of #697, P1.4: A's `pwd` was gated in /a behind the person's `cd /b` and
        // `sleep 1`, and B sent `pwd` in /b during the sleep; A's `pwd` then ran in /b.
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        let a = origins.gated_for_trigger("A", "pwd", "/a", Some("a"), tervin_core::now());
        origins
            .write_in_order(pane.as_str(), Some(a), || Ok::<(), ()>(()))
            .unwrap();
        let at = tervin_core::now();
        assert_eq!(origins.claim(&block(&pane, "cd /b", "/a", at, 10)), None);
        let b = origins.dispatched_by_external(
            "deploy.sh",
            "pwd",
            "/b",
            pane.as_str(),
            Some("b"),
            at + SignedDuration::from_millis(500),
        );
        origins.written(b);
        assert_eq!(
            origins.claim(&block(&pane, "pwd", "/b", at, 1_020)),
            UNRESOLVED
        );
    }

    #[test]
    fn a_withdrawn_write_leaves_no_retirement_behind() {
        // Review of #697, P2.1: B was retired at birth after A, and its write failed; C, sent
        // after A's window but inside B's, keeps its name.
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        let a = origins.gated_for_trigger("A", "pwd", "/tmp/p", Some("a"), tervin_core::now());
        origins
            .write_in_order(pane.as_str(), Some(a), || Ok::<(), ()>(()))
            .unwrap();
        let at = tervin_core::now();
        assert!(origins.not_run(a));
        let sent = |tool: &str, after_ms: i64| {
            origins.dispatched_by_external(
                tool,
                "pwd",
                "/tmp/p",
                pane.as_str(),
                Some(tool),
                at + SignedDuration::from_millis(after_ms),
            )
        };
        let b = sent("B", 4_000);
        assert!(origins.withdraw(b));
        let c = sent("C", 8_000);
        origins.written(c);
        assert_eq!(
            actor_claimed(&origins, &block(&pane, "pwd", "/tmp/p", at, 8_010)),
            Some(Actor::External {
                tool: "C".to_string()
            })
        );
    }

    #[test]
    fn a_control_socket_dispatch_that_ran_in_another_directory_is_not_claimable_back_home() {
        // #697 (P1.4's directory case): the tool's `pwd` was filed in /a, a running command
        // moved the shell to /b, and the person ran `pwd` back in /a inside the window.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        let id = origins.dispatched_by_external(
            "deploy.sh",
            "pwd",
            "/a",
            pane.as_str(),
            Some("row"),
            at,
        );
        origins.written(id);
        assert_eq!(origins.claim(&block(&pane, "pwd", "/b", at, 10)), None);
        assert_ne!(
            actor_claimed(&origins, &block(&pane, "pwd", "/a", at, 2_000)),
            Some(Actor::External {
                tool: "deploy.sh".to_string()
            })
        );
    }

    #[test]
    fn a_dispatch_the_renderer_did_not_write_cannot_be_retired_from_it() {
        // A control-socket dispatch is the tool's: the renderer's runner never wrote it.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        let id =
            origins.dispatched_by_external("deploy.sh", "pwd", "/tmp/p", pane.as_str(), None, at);
        origins.written(id);
        assert!(!origins.not_run(id));
        assert_eq!(
            actor_claimed(&origins, &block(&pane, "pwd", "/tmp/p", at, 10)),
            Some(Actor::External {
                tool: "deploy.sh".to_string()
            })
        );
    }
}
