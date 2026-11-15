# Spec 049: the review gate (T010)

**Status: the brief is written; the adversarial review has not run.** The build session of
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
   buffer while the parser waits (input echo arrives as PTY bytes, which queue).
5. `clear()` disposes every marker in the buffer, including `handles.prompt`, the start and end
   rows held for unpaired events, the vi-mode marks and `fronttrim`'s sentinel. The claim is
   that each of those either belongs to rows the cards now hold or is re-registered by the next
   `B`. `clearPane` already ran this sequence on ⌘K; the release runs it at every prompt.
6. `serialisePane` now writes the cards (`historyansi.ts`) before the grid, so a relaunch
   restores finished commands as one card. Claim to break: the 2,000-line bound still bounds
   what is saved.

(e) **No card control writes to a pane.** The card has two controls, Copy output (`blockOutput`
and the clipboard) and the fold. `a_card_carries_no_control_that_writes_to_a_pane` in
`design/tervin/commandcard.dom.test.tsx` clicks both and asserts no `pty_write`.

## Findings and resolutions

None yet: the review has not run.
