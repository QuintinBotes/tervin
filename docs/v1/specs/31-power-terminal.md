# Spec 31 — Power terminal: tmux control mode, progress, deeper keys

Gaps 3, 9, 13 and the terminal half of 15 from the review §3, plus one small true gap
the review's limits section found (scrollback has no Settings control).

## Slices

### 31.1 — tmux control mode (`tmux -CC`), stage one
The review calls this iTerm2's fifteen-year advantage. Stage one is honest scope:
attach to a `tmux -CC` session, map tmux windows to Tervin tabs and panes to splits,
route input/output, survive detach/reattach. Drive a real tmux in tests, as
`session-manager` already does for plain tmux. What stage one does not do is written
down where the capability is declared (`Partial`, with the note naming what works).
*Exit:* a real `tmux -CC` session round-trips windows/panes/input/detach in tests;
the capability says exactly what is and is not covered.

### 31.2 — OSC 9;4 progress
Programs already report progress; Tervin flattens it. Parse OSC 9;4 in the scanner
(non-destructively, like the rest), surface it on the Block and the tab. A
`TaskProgress` stays a count with no denominator unless the sequence itself carries
one — 9;4 does carry a percentage; show it as the program stated it.
*Exit:* a PTY test drives real emitted sequences; the Block shows the program's number.

### 31.3 — Keybinding depth, the non-refused half
From Ghostty's 85 documented ways past the wall: parameterized actions (argument-carrying
bindings), two-chord sequences (key tables), and per-binding fall-through. Keep the
existing data-driven keymap — this extends the table format, not the dispatch idiom.
*Exit:* a sequence binding and a parameterized binding both round-trip Settings → keymap
→ dispatch in tests; unhandled keys still reach the terminal (the load-bearing invariant).

### 31.4 — Scrollback becomes a Settings control
`scrollback: 10_000` is a real Appearance field no control exposes. Add the row, with
the bound reasoned in a comment as the style rules require. *Exit:* the control
round-trips and the pane consumes the change.

### 31.5 — Unicode input picker and `.terminal` profile import
The two remaining installable minor items with no refusal. `.terminal` import joins the
existing palette-import machinery in `session-manager`. *Exit:* a real `.terminal` file
from this machine's Terminal.app imports; the picker inserts at the cursor.

## Verification
```sh
cargo test --workspace --no-fail-fast && pnpm exec vitest run
```
