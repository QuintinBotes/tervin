# Pairing from the bytes: the marks say where, the events say what

**Status: research, tested against the tree, and built on 2026-09-13 on branch `v3-2d-pairing`.**
What shipped differs from the counts below in three places, and "What the rebuild found" at the
bottom says where. Originally: branch `v3-rethink-pairing`,
cut from `v3-phase-2d` at `a9bc99f`. The one file added is
`ui/src/terminal/pairingbytes.dom.test.ts`, eight real-xterm cases that are the evidence for
everything below. Nothing in `ui/src/components/TerminalPane.tsx` was changed.

## The design

The byte stream decides where a Block is and the events decide what it is. The pane keeps a
list of positions built only from the shell's own marks: `133;C` opens a position at the row
`133;B` recorded, `133;D` closes it. An event carries the Block's identity, command text,
status, duration and thread. An event whose position has not arrived is held until it does,
in one queue, and is drawn then. Nothing is drawn from the cursor. A Block with no marks gets
no card.

The probe in the test file is that design and nothing else. It reads no cursor when an event
arrives, keeps no credit, has no tripwire and no fallback. Every case below drives real bytes
into a real `Terminal`, with real `registerMarker` and real disposal.

## The five cases

**1. A fast command whose whole exchange arrives in one read. Recoverable.**
`is_the_command_s_own_row_when_the_whole_exchange_arrives_in_one_read`. Prompt, echo, output,
end mark and the next prompt in one write. The recovered position is `{ start: 0, end: 1 }`
and row 0 really holds `$ echo hi`. The same case reads the cursor at row 2, which is the
next prompt. This is the defect that drew a header at the end of its own Block, and the marks
never moved.

**2. A burst of ten. Recoverable.** `is_each_command_s_own_row_through_a_burst_of_ten_with_no_event_in_between`.
Ten exchanges in one write with nothing acknowledged. All ten positions are distinct and each
is its own command's row, `{ start: 2i, end: 2i + 1 }`, checked against the row text. The
burst that lost every prompt row past the eighth costs nothing here, because a position is
recorded where the mark sits rather than where an event finds the cursor.

**3. A delayed finish arriving after the next command has written. Recoverable.**
`is_unmoved_by_a_finish_that_arrives_after_the_next_command_has_written`. The first Block's
position is read before the second command writes and again after it, and the two are equal.
Half of this is already in the tree at `af0641c`, which reads a Block's end from `133;D`.

**4. A Block whose first row is trimmed. Not recoverable, and that is the front trim.**
`loses_its_start_and_keeps_its_end_when_the_first_row_is_trimmed_out_of_scrollback`. xterm
disposes the marker when the row leaves the buffer and a disposed marker reports no line, so
the marks alone cannot say where the start was. What survives is the end, so the recoverable
answer is "this Block ends here and began before the scrollback", which is the card the tree
already draws. The design keeps the front-trim sentinel, and this is why it has to.

**5. A Block a full-screen program ran inside. Recoverable in one shape, lost in the other.**
`survives_a_full_screen_program_that_restores_the_screen_it_borrowed` is `vim file`: the
prompt and the execute mark are on the normal buffer, the program takes the grid and gives it
back, and the start row is still 0.
`loses_a_start_a_program_took_the_grid_before_with_no_mark_left_to_say_so` is the other shape,
a program that exited without `\x1b[?1049l`, so the shell drew its prompt and its execute mark
on the alternate buffer. The next restore of the normal screen disposes every alternate-buffer
marker and the start goes with them.

**The case that refutes one third of the design.**
`cannot_tell_a_trimmed_start_from_an_alternate_screen_start_by_the_marker_alone` puts case 4
and case 5's second shape side by side and asks the only question a disposed marker can be
asked. They answer identically. The design proposes deleting the provenance flag and keeping
the front-trim sentinel, and the sentinel's own evidence check refuses to run unless the
marker is known to have been registered on the normal buffer. The flag stays.

## What a pane without shell integration loses

Nothing, and the brief's premise for this question is wrong in a way worth writing down.

`BlockBuilder::consume` in `crates/block-engine/src/builder.rs` builds Blocks from shell
signals only. `start_command` runs on `CommandExecuted`, which is `133;C`, and
`finish_command` runs only while `self.current.is_some()`, including on the `on_session_end`
path. A pane with no hook emits no `BlockEvent::Started` and no `BlockEvent::Finished`, ever,
so it already gets no cards. The cursor-anchored cards `docs/PERFORMANCE.md` attributes
67,466 row tints to came from a pane that *had* integration and whose events beat its own
bytes.

What the user sees instead is already written and already live. `noBlocksReason` holds the
finished sentence, the rail carries it, `pushNotice` raises it once for a pane the user opened
as a plain shell, and `paneObservability` answers `unobserved` with the same reason rather
than guessing. This is a defect removed rather than a loss.

## What it costs to hold an event until its position arrives

**The bound.** Holding events is unbounded memory in exactly the way holding rows is, so the
tripwire does not go away. It moves: `MAX_UNPAIRED_BLOCK_STARTS` bounds held events instead of
queued rows, and at the bound the oldest held events are dropped. What genuinely goes is the
third arm. A dropped held event was never drawn, so there is nothing to answer and no
`released` value to carry; the Block simply gets no card, which is a gap a reader can see.

**The measurement, byte-stream half.** For a thirty-line command arriving in one read, the
cursor is **31 rows** past the Block's own first row by the time the read has been applied,
and applying it took **0.874 ms and 1.803 ms** on two runs. The harness clock resolves
1.000 ms, so the millisecond figure is at the edge of what it can say and the row figure is
the one that matters: 31 rows is not an imprecision, it is another command's row.

**The measurement, the other half, which is not in this lane.** There is no backend here, so
the IPC crossing was not measured. The tree already carries a real reading of it.
`docs/PERFORMANCE.md` records 500 commands typed in 9.7 to 10.5 seconds whose bytes drained in
14.2 to 16.6, with every card starting on line 0 and rows running 21 to 10,001. That is the
event channel running **seconds and thousands of rows ahead of the byte channel**, which is
the direction the held-event queue exists for. The one-read case above is the opposite
direction. Both happen, which is why the rendezvous has to be symmetric.

## The count

Sixteen names, **97 references in `TerminalPane.tsx`**, spread over roughly 490 lines of code
and the comments that justify them. Deleted outright:

| Goes | Why it can |
| --- | --- |
| `promptTheCursorIsStandingOn`, `startRowPromptSpent` | nothing is drawn from the cursor |
| the `owed` / `counted` / `onAlternate` conditions in the start handler | same |
| the `unmarked` cursor read in `finishBlockB` | same |
| `BlockEnd`'s `released` arm, `startRowsForgotten`, `endRowsForgotten` | a dropped held event draws nothing, so it needs no answer |
| `lineFromPairingReset`'s cursor-header sentence | there are no cursor headers left to warn about |

Kept, renamed or rewritten rather than deleted:

| Stays | Why |
| --- | --- |
| `onNormalBuffer` on both queue entries | the front-trim sentinel cannot run without it, proved by case 7 |
| `blockStartsAhead` / `blockEndsAhead` | they become the held-event queues, the same accounting with a payload |
| `MAX_UNPAIRED_BLOCK_STARTS`, `resetBlockPairing`, `pairingReported` | a held queue is still unbounded memory |
| the null entry that keeps its slot | the pairing is still by order, because no `133` mark carries a Block id |
| `markedCommandOpen` | `builder.rs` still ends a command on three marks and a reader that disagreed puts the queue out by one |
| `forgetBlockStarts` on a supervisor replay | a replay is still a known discontinuity |

**Tests.** 59 dom cases across `terminal-blockcards.dom.test.tsx` and `wellb.dom.test.tsx`.
Nine name the machinery; **seven become unnecessary** because the case cannot occur, and two
(`stops_a_finished_block_at_the_mark_the_shell_wrote_and_not_at_a_later_cursor` and
`copies_a_delayed_finish_to_the_mark_the_shell_wrote_and_not_to_a_later_cursor`) become the
design's own claim and stay. Roughly five must be written: the held-event queue in both
directions, its bound, and the two Blocks that newly get no card.

Net, honestly: about half the machinery, not all of it. Sixteen names to eleven, 97 references
to something nearer fifty, and the asymmetry between the two channels goes entirely. That is a
simplification and it is smaller than the design claims.

## Recommendation

**Adopt it, with the three corrections above.** The byte stream carries enough for four of the
five cases outright and carries the honest partial answer for the fifth. The credit is not
deleted so much as given a payload, and that single change removes every cursor fallback and
the `released` arm with it, which is where the defects actually came from. Do not delete the
provenance flag, do not delete the bound, and do not describe the result as deleting the
credit.

**The cost if this is wrong.** Two states lose a card they get today, both currently served by
the `unmarked` cursor arm in `finishBlockB` and both named in its comment: a Block that
`on_session_end` closed, where the shell exited under the command and the cursor really is
where that command stopped, and a `133;D` written with no row above it to register on. Neither
gets a wrong card under the design; each gets no card. That is at most one Block per pane for
the first and a rare grid state for the second, and the honesty rule already prefers a gap a
reader can see to a header on a row the Block never wrote. If the estimate is wrong it is
wrong in the direction of drawing less, which is the recoverable direction.

## What the rebuild found

Three things this note had wrong, each discovered by building it.

**The bound cannot drop the oldest held event while the pairing is a queue.** Dropping one entry off
the front of a FIFO shifts every pairing after it by one for the life of the pane, which is the
defect `startRowsForgotten` existed to prevent, so "it moves: the bound holds held events instead of
queued rows" is not implementable as written. What replaced the queue is an **ordinal**: the pane
counts marks and events on each channel and they meet at the number, so releasing what one side holds
costs those Blocks their cards and leaves every later pairing exactly where it was. Both sides are
bounded, because both are memory.

**The null entry that keeps its slot is not needed.** With a queue it was load-bearing; with an
ordinal the counter has already counted the mark, so a `133;C` with no row leaves nothing behind and
its event still finds an ordinal below `marked` with nothing against it, which is a different answer
from "the bytes are still coming". The claim it carried is unchanged and
`counts_a_command_start_that_carried_no_prompt_mark_rather_than_skipping_it` still holds it.

**`startRowPromptSpent` does not go; it moves to the mark.** The note deletes it under "nothing is
drawn from the cursor", which was its reason for existing on the event side. The claim underneath it
is that the shell draws one prompt per command, and with positions built at `133;C` that claim is
needed *there*: two execute marks with no `133;B` between them would otherwise register two markers on
one command's row. It is `Handles.blockOpenedOnPrompt` now, and the design file's own probe spends the
prompt the same way, one line after it opens a position on it.

**And one the note did not reach: `releaseCardEnd` goes with the cursor, but only half of its reason
does.** Form A's card is sealed by the `133;D` itself, before the bound is consulted, so a card that
is already open costs nothing at a crossing, and
`seals_the_card_whose_end_mark_crossed_the_bound_and_keeps_the_rows_it_sealed` was written for it.
The first build then claimed there is *no* unsealed card at a crossing, and that was wrong: `sealCard`
answers false when the start event has not arrived, so the card opens afterwards, grows, and takes the
next command's mark. `openCardForStart` asks the same question from the start side, and
`draws_no_card_for_a_block_whose_end_the_bound_discarded_before_its_start_arrived` holds it in both
forms.

## The premise both of us were working from, and it is false

**The two channels do not correspond by arrival, because the finish half does not.**
`handle_block_events` emits `BlockEvent::Started` inline and in order, which is what makes positional
matching sound on the start channel; the finish arm spawns a thread per Block, writes it to SQLite
there and emits from inside the thread, so two finishes race each other. Counting them gave one
command the other's end row with both counters level, and nothing detects that. This is true at
`029d5a6` as well, so it is older than the rebuild and the rebuild's own doc comment repeated it.

The design is therefore narrower than this note describes: **ordinals are the start channel's alone.**
A `133;C` carries no id and has to be matched positionally; a finish event carries one, and that id
already has a start ordinal, so a finish is routed through its Block. The marks stay in stream order
on both channels, so the nth end mark is still the nth command's, and the rule is one sentence: a
Block's end row is the row of the end mark with its own command's ordinal, or nothing.
