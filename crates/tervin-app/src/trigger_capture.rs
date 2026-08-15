//! Capture: the mark a trigger's match leaves on the Block it happened in.
//!
//! The action is one line of `docs/v1/specs/07-triggers.md` — *"Capture writes the match
//! to a Block annotation"* — and it has a sequencing constraint the spec does not
//! mention. A Block reaches the database when it *finishes*: `handle_block_events`
//! upserts it on [`BlockEvent::Finished`](block_engine::BlockEvent), and until then
//! `Store::add_annotation` refuses it by name and the foreign key refuses it again. A
//! match happens while the command is still running, which is the whole point of a
//! trigger. So a capture waits here, in memory, and is written by the same thread that
//! does the upsert — before `block://finished` is emitted, so the panel's first read of
//! the annotations already holds them.
//!
//! What the note says names the trigger, and that is what makes *"a capture is
//! retrievable later"* true rather than decorative: `annotations_fts` indexes the text,
//! so the trigger's own name typed into History's text filter finds the run it fired on.
//! It is the same sentence the notice rail says for the same match — `App.tsx` builds it
//! from the same two parts — so the thing on screen and the thing in the database are
//! not two wordings of one event.

use block_engine::{CompiledTriggers, Store, TriggerAction};
use parking_lot::Mutex;
use std::collections::VecDeque;
use tervin_core::BlockId;

/// How many captures Tervin writes onto one Block.
///
/// None of the three safe actions executes anything, which is not the same as none of
/// them costing anything: `^warning` against a 200,000-line build log is a row in
/// `block_annotations` and an indexed row in `annotations_fts` *per line*, written in a
/// transaction each, on the thread that has just persisted the Block. A hundred marks on
/// one command's output is already past the number a person reads — the gutter draws
/// them as hairlines and they stop being distinguishable — so past this the count is the
/// useful fact and it is written down as one, see [`Queued::over_cap`].
pub const MAX_CAPTURES_PER_BLOCK: usize = 100;

/// How many Blocks may be holding captures at once.
///
/// One entry per pane that has a command running which has matched something, and an
/// entry leaves only when its Block finishes. A pane killed mid-command never finishes
/// one, so without a bound this grows with every command that was interrupted for the
/// life of the process. 32 is well past the number of panes anyone splits a window into.
///
/// What is evicted is the oldest, and it is the entry least likely to have a destination
/// left: a Block that has not finished is a Block that is not in the database, and its
/// captures had nowhere to go anyway.
const MAX_BLOCKS_AWAITING_CAPTURE: usize = 32;

/// Longest matched line written into a note, in characters.
///
/// The same 120 as `MATCH_PREVIEW_CHARS` in `App.tsx`, so the sentence in the rail and
/// the sentence in the database are one sentence rather than two renderings of it. The
/// scanner reads up to 8 KiB of a line — a minified bundle is a normal thing to match —
/// and `MAX_ANNOTATION` is 2 KiB, so something has to give; 120 characters is around a
/// terminal's width, which is what makes the line recognisable as the one that matched.
/// Nothing is lost by cutting here: the note is drawn directly under the full line it
/// points at, which is the copy a reader actually reads.
const MAX_CAPTURED_CHARS: usize = 120;

/// One match waiting for its Block to be written.
struct Capture {
    /// 1-based over `block_output`'s text, which is what the annotation's range means.
    line: u32,
    /// The whole note, rendered when the match happened rather than when it is written.
    ///
    /// Rendered early because that is what bounds the memory this queue holds: the raw
    /// text can be 8 KiB a line, and [`MAX_CAPTURES_PER_BLOCK`] of those per pane is a
    /// megabyte of matched output being kept alive by a build nobody is watching.
    note: String,
}

/// The captures one Block accumulated, and what did not fit.
pub struct Queued {
    captures: Vec<Capture>,
    /// Matches past [`MAX_CAPTURES_PER_BLOCK`], counted rather than dropped in silence.
    over_cap: u32,
    /// The line the last uncounted match was on, so the sentence saying how many there
    /// were sits where they stopped being drawn rather than at the top of the output.
    over_cap_line: u32,
}

/// One Block's queue, with the id it is waiting on.
struct Waiting {
    block_id: BlockId,
    queued: Queued,
}

/// Matches waiting for the Blocks they happened in to reach the database.
///
/// Bounded on both axes — [`MAX_CAPTURES_PER_BLOCK`] and
/// [`MAX_BLOCKS_AWAITING_CAPTURE`] — because everything in it is put there by output a
/// remote process is producing, at a rate nobody here controls.
#[derive(Default)]
pub struct PendingCaptures {
    /// In arrival order, so the oldest is the one evicted. A `VecDeque` and a linear scan
    /// rather than a map plus an order to keep in step with it: the scan is over at most
    /// [`MAX_BLOCKS_AWAITING_CAPTURE`] entries and it starts at the back, where the pane
    /// that is currently producing output already is.
    waiting: Mutex<VecDeque<Waiting>>,
}

impl PendingCaptures {
    /// Queue what one match should leave behind, if its trigger asked for it.
    ///
    /// `block_id` and `line` are `None` together — a pane opened as `ssh build-server`
    /// never forms a Block — and that case is not captured, because an annotation is a
    /// range of a Block's stored output and there is no such output to anchor to. Not a
    /// failure and not a silence either: the match is still reported as
    /// `trigger://fired` and still says so in the rail, and what capture needs is stated
    /// where the action is chosen.
    ///
    /// The trigger is looked up in the set *in force now* rather than carried on the
    /// event. A user who deleted a trigger between the match and this call gets no
    /// capture from it, which is the honest reading of a trigger that no longer exists.
    pub fn observe(
        &self,
        triggers: &CompiledTriggers,
        block_id: Option<&BlockId>,
        line: Option<u32>,
        trigger_id: &str,
        trigger_name: &str,
        text: &str,
    ) {
        let (Some(block_id), Some(line)) = (block_id, line) else {
            return;
        };
        let asked = triggers
            .trigger_by_id(trigger_id)
            .is_some_and(|t| t.actions.contains(&TriggerAction::Capture));
        if !asked {
            return;
        }

        let capture = Capture {
            line,
            note: capture_note(trigger_name, text),
        };

        let mut waiting = self.waiting.lock();
        if let Some(entry) = waiting.iter_mut().rev().find(|w| w.block_id == *block_id) {
            if entry.queued.captures.len() >= MAX_CAPTURES_PER_BLOCK {
                entry.queued.over_cap += 1;
                entry.queued.over_cap_line = line;
                return;
            }
            entry.queued.captures.push(capture);
            return;
        }

        if waiting.len() >= MAX_BLOCKS_AWAITING_CAPTURE {
            if let Some(dropped) = waiting.pop_front() {
                tracing::warn!(
                    "dropped {} queued trigger captures for block {}, which has not finished \
                     while {MAX_BLOCKS_AWAITING_CAPTURE} other blocks matched",
                    dropped.queued.captures.len(),
                    dropped.block_id
                );
            }
        }
        waiting.push_back(Waiting {
            block_id: block_id.clone(),
            queued: Queued {
                captures: vec![capture],
                over_cap: 0,
                over_cap_line: 0,
            },
        });
    }

    /// Take everything queued for one Block, because it has finished.
    ///
    /// Called on the thread that handles the Block's events rather than on the one that
    /// writes them, which is what makes the ordering safe to state: every
    /// `TriggerFired` a Block will ever produce is pushed before its `Finished` — the
    /// builder flushes the scanner inside `finish_command` — so a take here has already
    /// seen all of them.
    pub fn take(&self, block_id: &BlockId) -> Option<Queued> {
        let mut waiting = self.waiting.lock();
        let at = waiting.iter().rposition(|w| w.block_id == *block_id)?;
        waiting.remove(at).map(|w| w.queued)
    }

    /// How many Blocks are holding captures.
    ///
    /// Behind `cfg(test)` because the bound is the only thing this answers and nothing
    /// in the product asks: a queue depth on a surface would be a number the user can
    /// do nothing about.
    #[cfg(test)]
    fn waiting(&self) -> usize {
        self.waiting.lock().len()
    }
}

/// Write one Block's captures onto it, returning how many rows landed.
///
/// The Block has to be in the database already — `add_annotation` refuses one that is
/// not, by name — so this runs after `upsert_block` and before anything is told the
/// Block finished.
///
/// A refusal is logged and the rest are still written. The alternative is one bad range
/// taking the other ninety-nine notes down with it, and every one of these was produced
/// by the same code path, so the second failure would say nothing the first did not.
pub fn write(store: &Store, block_id: &BlockId, queued: Queued) -> usize {
    let mut written = 0;
    for capture in &queued.captures {
        match store.add_annotation(block_id, capture.line, capture.line, &capture.note) {
            Ok(_) => written += 1,
            Err(e) => tracing::warn!(
                "could not write a trigger capture on block {block_id} line {}: {e}",
                capture.line
            ),
        }
    }

    // Said on the Block itself rather than logged, because the person this matters to is
    // the one reading the output later and wondering why the marks stop. It is not
    // phrased as a capture: no trigger claimed this line, the cap did.
    if queued.over_cap > 0 {
        let note = format!(
            "Tervin writes at most {MAX_CAPTURES_PER_BLOCK} trigger captures on one Block. \
             {} further matches in this Block were not written.",
            queued.over_cap
        );
        let line = queued.over_cap_line.max(1);
        match store.add_annotation(block_id, line, line, &note) {
            Ok(_) => written += 1,
            Err(e) => tracing::warn!("could not record the capture cap on block {block_id}: {e}"),
        }
    }
    written
}

/// The sentence one capture writes.
///
/// Word for word what the notice rail says about the same match, and deliberately so:
/// the two are the same event, and a stored note worded differently from the one that
/// went past on screen is a second account of it that has to be reconciled by whoever
/// finds it three weeks later.
///
/// Public because it is what the interface parses back out — the panel draws the
/// trigger's name as a chip beside the line it matched — and a format only one side
/// knows is a format the other side is guessing at.
pub fn capture_note(trigger_name: &str, text: &str) -> String {
    format!(
        "Trigger \u{201c}{}\u{201d} matched: {}",
        clip(trigger_name),
        clip(text)
    )
}

/// One line of text, as a note can hold it.
///
/// Control characters become spaces rather than being dropped, the same treatment
/// `matchPreview` gives them: a line that is mostly control bytes must still look like
/// something, and a note is stored text that will be drawn in a panel and indexed for
/// search. The trigger's name goes through this too — nothing caps a name's length, and
/// a note is refused whole past `MAX_ANNOTATION`.
fn clip(text: &str) -> String {
    let flat: String = text
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect();
    let flat = flat.trim();
    if flat.chars().count() > MAX_CAPTURED_CHARS {
        let head: String = flat.chars().take(MAX_CAPTURED_CHARS).collect();
        format!("{head}\u{2026}")
    } else {
        flat.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use block_engine::{Trigger, TriggerAction};

    fn capturing(name: &str) -> Trigger {
        Trigger::new(name, "^error").with_actions(vec![TriggerAction::Capture])
    }

    fn compiled(triggers: &[Trigger]) -> CompiledTriggers {
        let (compiled, problems) = CompiledTriggers::compile(triggers);
        assert!(problems.is_empty(), "{problems:?}");
        compiled
    }

    fn queue(
        pending: &PendingCaptures,
        set: &CompiledTriggers,
        t: &Trigger,
        block: &BlockId,
        line: u32,
    ) {
        pending.observe(set, Some(block), Some(line), &t.id, &t.name, "error: nope");
    }

    #[test]
    fn a_trigger_that_did_not_ask_to_capture_queues_nothing() {
        // Naming an action is the whole of what asks for it. A trigger with `notify`
        // alone matching a line must leave no mark on the Block, or every trigger
        // anybody writes starts annotating their history.
        let notify = Trigger::new("Rust error", "^error").with_actions(vec![TriggerAction::Notify]);
        let set = compiled(std::slice::from_ref(&notify));
        let pending = PendingCaptures::default();
        let block = BlockId::new();

        queue(&pending, &set, &notify, &block, 1);

        assert_eq!(pending.waiting(), 0);
        assert!(pending.take(&block).is_none());
    }

    #[test]
    fn a_match_with_no_block_to_anchor_to_queues_nothing() {
        // A pane that never opens a Block — `ssh build-server` — has no stored output
        // for a line number to mean anything against. Nothing is queued, and nothing is
        // queued under a placeholder id either, which would be a note on another Block.
        let trigger = capturing("Rust error");
        let set = compiled(std::slice::from_ref(&trigger));
        let pending = PendingCaptures::default();

        pending.observe(&set, None, None, &trigger.id, &trigger.name, "error: nope");

        assert_eq!(pending.waiting(), 0);
    }

    #[test]
    fn a_trigger_deleted_before_the_match_was_handled_captures_nothing() {
        // The set in force is the answer to "what did this trigger ask for", and a
        // trigger that is no longer in it asked for nothing that is still true.
        let trigger = capturing("Rust error");
        let set = compiled(&[]);
        let pending = PendingCaptures::default();
        let block = BlockId::new();

        queue(&pending, &set, &trigger, &block, 1);

        assert_eq!(pending.waiting(), 0);
    }

    #[test]
    fn matches_past_the_cap_are_counted_rather_than_queued() {
        let trigger = capturing("Rust error");
        let set = compiled(std::slice::from_ref(&trigger));
        let pending = PendingCaptures::default();
        let block = BlockId::new();

        for line in 1..=(MAX_CAPTURES_PER_BLOCK as u32 + 7) {
            queue(&pending, &set, &trigger, &block, line);
        }

        let queued = pending.take(&block).expect("the block had captures");
        assert_eq!(queued.captures.len(), MAX_CAPTURES_PER_BLOCK);
        assert_eq!(queued.over_cap, 7);
        // Where the marks stopped, not where they started: the sentence about the cap is
        // drawn under the last line that hit it.
        assert_eq!(queued.over_cap_line, MAX_CAPTURES_PER_BLOCK as u32 + 7);
    }

    #[test]
    fn a_block_that_never_finished_is_evicted_rather_than_kept_forever() {
        // Every one of these is a command that was interrupted. Without the bound the
        // queue grows for the life of the process, holding matched output nobody will
        // ever read because the Block it belongs to was never written.
        let trigger = capturing("Rust error");
        let set = compiled(std::slice::from_ref(&trigger));
        let pending = PendingCaptures::default();

        let first = BlockId::new();
        queue(&pending, &set, &trigger, &first, 1);
        for _ in 0..MAX_BLOCKS_AWAITING_CAPTURE {
            queue(&pending, &set, &trigger, &BlockId::new(), 1);
        }

        assert_eq!(pending.waiting(), MAX_BLOCKS_AWAITING_CAPTURE);
        assert!(
            pending.take(&first).is_none(),
            "the oldest block's captures outlived the bound"
        );
    }

    #[test]
    fn taking_one_blocks_captures_leaves_every_other_blocks_alone() {
        // Two panes building at once is the ordinary case, and the two Blocks finish in
        // whatever order their commands do.
        let trigger = capturing("Rust error");
        let set = compiled(std::slice::from_ref(&trigger));
        let pending = PendingCaptures::default();
        let (one, two) = (BlockId::new(), BlockId::new());

        queue(&pending, &set, &trigger, &one, 3);
        queue(&pending, &set, &trigger, &two, 9);

        let taken = pending.take(&one).expect("the first block had captures");
        assert_eq!(taken.captures.len(), 1);
        assert_eq!(taken.captures[0].line, 3);
        assert_eq!(pending.waiting(), 1);
        assert_eq!(pending.take(&two).expect("the second").captures[0].line, 9);
    }

    #[test]
    fn a_note_names_its_trigger_and_stays_inside_what_an_annotation_holds() {
        // The name is what History's text filter is typed with, so it has to survive
        // into the note; the matched line is what makes the note recognisable. Both are
        // cut, because either can arrive longer than an annotation may be.
        let note = capture_note("Rust error", "error: mismatched types");
        assert_eq!(
            note,
            "Trigger \u{201c}Rust error\u{201d} matched: error: mismatched types"
        );

        let long = capture_note(&"n".repeat(4000), &"x".repeat(9000));
        assert!(
            long.len() < block_engine::model::MAX_ANNOTATION,
            "a note {} bytes long would be refused by the store",
            long.len()
        );
    }

    #[test]
    fn a_line_of_control_bytes_still_reads_as_a_line() {
        let note = capture_note("Rust error", "error:\u{7}\u{0}\tsomething");
        assert_eq!(
            note,
            "Trigger \u{201c}Rust error\u{201d} matched: error:   something"
        );
    }
}
