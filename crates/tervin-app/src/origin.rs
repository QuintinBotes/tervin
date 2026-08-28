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
//! This is the missing half of the join. A dispatch says here, in memory, who it was and
//! what it sent; the thread that writes the ledger row asks whether the Block it is about
//! to record is one of them.
//!
//! ## Why not the audit table
//!
//! The actor *is* already in the database — `evaluate_action` and `ctl::audit` both write
//! a `requested` row naming it — and reading it back is what `Store::gate_for` does for
//! the gate. It cannot be what happens here, for two reasons that are not preferences.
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
//! ## What a claim requires, and what it still cannot rule out
//!
//! A naive match on the command line alone is worse than the defect it fixes: a trigger
//! dispatching `pnpm build` and a person typing `pnpm build` a moment later are the same
//! string, and filing the person's command under the trigger's name is a mis-attribution
//! where the bug was merely a wrong default. So every one of these has to hold, and any
//! one of them failing leaves the Block [`Actor::Human`] — today's answer, and the
//! under-claiming direction:
//!
//!  - **The Block belongs to no Thread.** An agent's Block is already attributed, and an
//!    origin must never be allowed to overwrite an answer that was read from a Thread.
//!  - **The command line is the same**, compared trimmed. Tervin wrote that line and a
//!    carriage return; the shell's `preexec` hook reports the line it is about to run,
//!    unexpanded — so the two agree except for surrounding whitespace, and where they do
//!    not, nothing is claimed.
//!  - **The directory is the same.** Both routes gate against the pane's own cwd and a
//!    Block records the cwd it started in.
//!  - **The pane is the same, where the route knows one.** `ctl::send_text` names the pane
//!    it is writing to. The trigger route cannot: `rules_evaluate` is not told a pane, and
//!    telling it one is a change to the renderer boundary.
//!  - **The Block started after the dispatch and inside [`CLAIMABLE_FOR_MS`].**
//!  - **Nothing has claimed it already.** One dispatch attributes at most one Block, ever.
//!
//! **What that leaves, stated rather than left to be found.** A trigger's dispatch names
//! no pane, so the pane clause is the one narrowing it does not get, and any Block with
//! the byte-identical command line in the byte-identical directory that starts inside the
//! window and *finishes first* takes it — a person's command in another pane, or a second
//! trigger's. The dispatch's own Block then finds nothing and is filed as the user's, so
//! two rows are wrong rather than one. It is bounded by the window and by consumption and
//! it is not eliminated. What would eliminate it is a pane id on `rules_evaluate`, which
//! is a change to what the renderer sends and a separate argument. Nothing here may be
//! described as attribution that cannot be wrong.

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
/// window is also how long a person's identical command in an identical directory can be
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
const MAX_PENDING_ORIGINS: usize = 32;

/// One unattended dispatch, waiting for the Block it becomes.
struct Origin {
    /// Who asked, in the ledger's own vocabulary.
    ///
    /// Only ever [`Actor::Trigger`] or [`Actor::External`]: the two constructors below are
    /// the whole of the way in, and neither can be handed an actor. A route free to name
    /// its own would be a route that could file a command as an agent's, which is the
    /// mis-attribution this module exists to end rather than to move.
    actor: Actor,
    /// The line written to the pane, as written — never the alias expansion.
    ///
    /// The gate reads the expansion, because the risk of `deploy` is the risk of what
    /// `deploy` runs; the pane gets the words that were sent, and `preexec` reports those.
    command: String,
    cwd: String,
    /// The pane the line went to, where the route knows one. See the header.
    pane_id: Option<String>,
    at: Timestamp,
}

/// Unattended dispatches waiting to be recognised as ledger rows.
#[derive(Default)]
pub struct PendingOrigins {
    /// In arrival order, so the oldest is the one evicted. A `VecDeque` and a linear scan
    /// rather than a map: the scan is over at most [`MAX_PENDING_ORIGINS`] entries, and it
    /// starts at the back, where the dispatch that has just happened already is.
    origins: Mutex<VecDeque<Origin>>,
}

impl PendingOrigins {
    /// A trigger dispatched a command, with nobody present.
    ///
    /// `at` is the caller's, and has to be a stamp taken *before* the line can reach a
    /// pane: a Block that started before its dispatch is not that dispatch's Block, and
    /// the claim below refuses one.
    pub fn dispatched_by_trigger(&self, name: &str, command: &str, cwd: &str, at: Timestamp) {
        self.record(
            Actor::Trigger {
                name: named(name, "an unnamed trigger"),
            },
            command,
            cwd,
            None,
            at,
        );
    }

    /// A process outside Tervin submitted a command over the control socket.
    ///
    /// The tool's name is its own self-report — a socket cannot prove who connected to it
    /// — which is what [`Actor::External`] already says on the row it becomes.
    pub fn dispatched_by_external(
        &self,
        tool: &str,
        command: &str,
        cwd: &str,
        pane_id: &str,
        at: Timestamp,
    ) {
        self.record(
            Actor::External {
                tool: named(tool, "an unnamed tool"),
            },
            command,
            cwd,
            Some(pane_id.to_string()),
            at,
        );
    }

    fn record(
        &self,
        actor: Actor,
        command: &str,
        cwd: &str,
        pane_id: Option<String>,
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
            at,
        });
    }

    /// Who dispatched this Block, if an unattended route did and nothing has claimed it.
    ///
    /// Consuming, and that is the safeguard rather than an optimisation: one dispatch
    /// attributes one Block, so the second command with the same text is the user's
    /// however soon it arrives. `None` is the answer for everything else, and the caller
    /// reads it as [`Actor::Human`] — which is what this used to say about all of them.
    ///
    /// Newest first, which is the nearest *preceding* dispatch: every entry that fits
    /// started before this Block did, so the last one of them is the most recent thing
    /// that could have caused it. Two dispatches of one command line are two separate
    /// acts, and pairing a Block with the older of them would pair it with the one whose
    /// own Block has already been and gone.
    pub fn claim(&self, block: &Block) -> Option<Actor> {
        // An agent's Block is attributed from its Thread and is never up for claiming. It
        // is checked here as well as at the call site because this is the function that
        // hands out a name, and a second reader would have to remember.
        if block.thread_id.is_some() {
            return None;
        }
        let mut origins = self.origins.lock();
        let at = origins.iter().rposition(|origin| origin.fits(block))?;
        origins.remove(at).map(|origin| origin.actor)
    }

    /// How many dispatches are waiting.
    ///
    /// Behind `cfg(test)` for `trigger_capture::PendingCaptures::waiting`'s reason: the
    /// bound is the only thing this answers, and a queue depth on a surface would be a
    /// number the reader can do nothing about.
    #[cfg(test)]
    fn waiting(&self) -> usize {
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
        if self.command != block.command.trim() || self.cwd != block.cwd {
            return false;
        }
        if let Some(pane_id) = &self.pane_id {
            if pane_id != block.pane_id.as_str() {
                return false;
            }
        }
        let since = (block.started_at - self.at).num_milliseconds();
        (0..=CLAIMABLE_FOR_MS).contains(&since)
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

    #[test]
    fn a_triggers_dispatch_is_claimed_by_the_command_it_sent() {
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        origins.dispatched_by_trigger("Rust error", "cargo fmt", "/tmp/project", at);

        let pane = tervin_core::PaneId::new();
        let claimed = origins.claim(&block(&pane, "cargo fmt", "/tmp/project", at, 40));

        assert_eq!(
            claimed,
            Some(Actor::Trigger {
                name: "Rust error".to_string()
            })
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
        origins.dispatched_by_trigger("Rust error", "cargo fmt", "/tmp/project", at);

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
        // A trigger whose command never reached a prompt — the pane was closed, the write
        // failed, the shell has no integration — must not be sitting there waiting to put
        // its name on whatever a person types next.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        origins.dispatched_by_trigger("Rust error", "cargo fmt", "/tmp/project", at);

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
    fn a_block_that_started_before_the_dispatch_is_not_that_dispatch() {
        // The command that was already running when the trigger fired is the command the
        // trigger *matched*, not the one it sent.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        origins.dispatched_by_trigger("Rust error", "cargo fmt", "/tmp/project", at);

        assert_eq!(
            origins.claim(&block(&pane, "cargo fmt", "/tmp/project", at, -1)),
            None
        );
    }

    #[test]
    fn an_external_dispatch_is_claimed_only_in_the_pane_it_was_written_to() {
        // The narrowing the control socket can afford and the trigger route cannot: the
        // verb names the pane it writes to, so the same command line at another prompt is
        // demonstrably not this dispatch.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let (mine, other) = (tervin_core::PaneId::new(), tervin_core::PaneId::new());
        origins.dispatched_by_external(
            "deploy.sh",
            "make release",
            "/tmp/project",
            mine.as_str(),
            at,
        );

        assert_eq!(
            origins.claim(&block(&other, "make release", "/tmp/project", at, 40)),
            None
        );
        assert_eq!(
            origins.claim(&block(&mine, "make release", "/tmp/project", at, 40)),
            Some(Actor::External {
                tool: "deploy.sh".to_string()
            })
        );
    }

    #[test]
    fn the_same_command_in_another_directory_is_not_the_dispatch() {
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        origins.dispatched_by_trigger("Rust error", "cargo fmt", "/tmp/project", at);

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
        origins.dispatched_by_trigger("Rust error", "cargo fmt", "/tmp/project", at);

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
        origins.dispatched_by_trigger("Rust error", " cargo fmt ", "/tmp/project", at);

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
        origins.dispatched_by_trigger("Rust error", "cargo fmt", "/tmp/project", at);
        for n in 0..MAX_PENDING_ORIGINS {
            origins.dispatched_by_trigger("Rust error", &format!("echo {n}"), "/tmp/project", at);
        }

        assert_eq!(origins.waiting(), MAX_PENDING_ORIGINS);
        assert_eq!(
            origins.claim(&block(&pane, "cargo fmt", "/tmp/project", at, 40)),
            None,
            "the oldest dispatch outlived the bound"
        );
    }

    #[test]
    fn a_dispatch_that_named_nobody_still_says_what_kind_of_thing_it_was() {
        // A tool's name is whatever the socket client wrote, and it may have written
        // nothing. A blank cell in the *Who* column is not an answer; "a tool outside
        // Tervin, which did not say which" is, and it is the half that matters.
        let origins = PendingOrigins::default();
        let at = tervin_core::now();
        let pane = tervin_core::PaneId::new();
        origins.dispatched_by_external("   ", "make release", "/tmp/project", pane.as_str(), at);

        assert_eq!(
            origins.claim(&block(&pane, "make release", "/tmp/project", at, 40)),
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
        origins.dispatched_by_trigger("Rust error", "cargo build", "/tmp/project", at);

        let mut long = block(&pane, "cargo build", "/tmp/project", at, 40);
        long.ended_at = Some(long.started_at + chrono::Duration::hours(1));

        assert!(origins.claim(&long).is_some());
    }
}
