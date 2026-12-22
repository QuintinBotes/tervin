# Spec 049: the review gate (T010)

**Status, 2026-12-22: reviewed once, NO-GO, and fixed.** The review of the built diff covers (a)
to (e) and is in `review-round1.md` with what was done about each finding. Nobody has reviewed the
fixes. What follows is the state before it.

**Status, 2026-11-15: the brief is written; the adversarial review has not run.** The build session of
2026-11-15 could not run `codex exec --sandbox read-only`: the call was refused by the
session's permission check before it started. Nothing below has been reviewed by anyone other
than the agent that wrote it.

## What was built without this review, and why

T015, the release inside the `133;A` arm of `TerminalPane.tsx`'s parser handler, is marked
`[REVIEW]` and was built in this session. It is not on `CLAUDE.md`'s list of protected
boundaries (the plan says so), and every visible task the owner asked for (cards, fold, nesting,
the screens read beside the design) depends on it. It is in the commit named "Spec 049: finished
commands leave the grid as cards" and can be reverted on its own. **It must be reviewed against
(d) and (e) below before this branch merges.** T011 to T013 (the paged output command and the
store read) were not built.

## The brief

(a) to (c) concern `block_output_page` and `block_output_lines`, which do not exist yet and are
unchanged from `tasks.md` T010.

(d) **The release in the `133;A` arm** (`ui/src/components/TerminalPane.tsx`, `promptHandler`;
`ui/src/terminal/history.ts`):

1. Order within the arm: `recordBlockEndRow` runs first, so the end channel counts the command
   whatever the clear then does to its marker. Then `history.promptStart()`, which reads every
   row above the cursor line into cards, publishes them, disposes form A's decorations, and
   calls `term.clear()`. Claim to break: a finish event whose end row the clear disposed is
   still routed by ordinal to the right card (`drawBlockFinish` calls `history.finish(block)`
   before it looks at the row).
2. `commandStart(handles.startPairing.marked)` in the `C` arm, read before
   `recordBlockStartRow` increments it. Claim to break: the ordinal a card is keyed by is the
   ordinal `drawBlockStart` later passes to `history.bind`, including after a burst, a
   `C` with no prompt, and the bound in `releaseUnpaired`.
3. `forgetBlockStarts` on reattach realigns the ordinals to `max(marked, evented)`. The history
   is suspended from just before `ptyAttach` to the write callback that runs
   `forgetBlockStarts`, so no replayed mark records a command; the replay becomes one card
   ("Output the pane supervisor replayed") at the next live prompt. Claim to break: a replay
   whose boundary never arrives leaves the history suspended, which degrades to form A for
   the pane's life rather than losing rows. Is that the only consequence?
4. A release of more than 500 rows returns a promise from the OSC handler, which holds xterm's
   parser; the rows are read in slices of 500 across timer turns and cleared only when the cards
   hold them. A resize mid-read restarts the read. Claim to break: nothing else can move the
   buffer while the parser waits (input echo arrives as PTY bytes, which queue). **Broken twice,
   and fixed: ⌘K and a height-only resize both could (findings 1 and 2).**
5. `clear()` disposes every marker in the buffer, including `handles.prompt`, the start and end
   rows held for unpaired events, the vi-mode marks and `fronttrim`'s sentinel. The claim is
   that each of those either belongs to rows the cards now hold or is re-registered by the next
   `B`. `clearPane` already ran this sequence on ⌘K; the release runs it at every prompt.
6. `serialisePane` now writes the cards (`historyansi.ts`) before the grid, so a relaunch
   restores finished commands as one card. Claim to break: the 2,000-line bound still bounds
   what is saved. **Broken, and fixed (finding 3).**

(e) **No card control writes to a pane.** The card has two controls, Copy output (`blockOutput`
and the clipboard) and the fold. `a_card_carries_no_control_that_writes_to_a_pane` in
`terminal/historycolumn.dom.test.tsx` clicks both through the real copy path and asserts the host
was asked to read the Block and nothing else (finding 4 moved it there from
`design/tervin/commandcard.dom.test.tsx`, where Copy output was a mock).

## Findings and resolutions

A review of the build, recorded in GitHub issue #187, found three defects in (d) and one test
that broke the testing standard in (e). Each is closed below with the test that holds it, and
each test was seen failing before its fix. The issue does not say the review covered the whole
brief, so the status line above still stands: nobody has reviewed (a) to (c), and nobody has
re-reviewed the fixes.

1. **(d)4, ⌘K during a sliced release.** ⌘K (`clearPane`) is not output, so it ran between two
   slices of a read the parser was held on. `term.clear()` cut the buffer to one screen, but
   xterm's `getLine` past the new end still answers with the rows that were there, so the read
   finished with every cleared row and published them as a card after ⌘K had removed the cards,
   then cleared again. `removeCards` now moves a generation the read started under; the read
   stops at its next slice and ends the release without publishing or clearing. Held by
   `command_k_during_a_sliced_release_brings_back_nothing_it_cleared`
   (`components/terminal-blockcards.dom.test.tsx`, a mounted pane and the real `clearPane`).
2. **(d)4, a resize of height alone.** The read restarted only on a change of width. A shorter
   grid on a full buffer trims its top, so every row moves with the width unchanged, and the
   read went on at stale addresses: it skipped the rows that moved, read past the end, and the
   clear dropped rows no card held. Each pass now puts a marker on the cursor line, which xterm
   moves with its row on a trim or a reflow; a moved marker restarts the pass. Held by
   `a_height_only_resize_mid_release_still_cards_every_row_the_clear_drops` and, for the width
   check the marker replaced, `a_width_resize_mid_release_still_cards_every_row_the_clear_drops`
   (`terminal/history.dom.test.ts`).
3. **(d)6, the 2,000-line bound.** `serialisePane` wrote up to 2,000 lines of cards and then the
   grid with 2,000 lines of scrollback plus the screen. The grid is now serialised first with the
   bound less the screen's rows as its scrollback, and the cards take what is left. A bound
   below the pane's height is still exceeded by the difference; every caller passes 2,000.
   Held by `the_saved_history_holds_its_line_bound_across_cards_and_grid`
   (`components/terminal-blockcards.dom.test.tsx`).
4. **(e), a mock for the thing under test.** `a_card_carries_no_control_that_writes_to_a_pane`
   passed the card a `vi.fn()` for Copy output, so the copy it vouched for never ran, and
   `copy_output_on_a_folded_card_copies_the_whole_stored_output` spied on `api.blockOutput`.
   Both now run in `terminal/historycolumn.dom.test.tsx` through a real `Terminal`, the real
   column and card and the real `copyOutput`, with only the host (`window.__TAURI_INTERNALS__`)
   and `navigator.clipboard.writeText` stubbed; the mocked test is removed from
   `commandcard.dom.test.tsx`. Seen failing where the old ones passed: `blockOutput` sending
   `{ id }`, and `copyOutput` also calling `ptyWrite`.
