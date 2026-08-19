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

### 31.5 — Unicode input picker, `.terminal` import, theme generation
The remaining installable minor items with no refusal. `.terminal` import joins the
existing palette-import machinery in `session-manager`; theme generation derives a
`TerminalPalette` from a chosen image the way Warp does, subject to the contrast rules
the design doc pins (the well stays chrome-owned and darkest). *Exit:* a real
`.terminal` file from this machine's Terminal.app imports; the picker inserts at the
cursor; a generated palette passes the same contrast checks the shipped ones do.

### 31.6 — The other two keybinding items, established before built
The review's gap 9 names five items; 31.3 covers three. The remaining two first need
facts: **keyboard selection** may already exist as vi-mode scrollback
(`TerminalPane.tsx`, spec 08 "scrollback you can move a cursor over") — establish what
Ghostty has that it lacks before building anything; **bind-to-bytes** (a chord emitting
a byte sequence) extends the same table 31.3 extends. *Exit:* either each ships with a
test, or the capability/docs state precisely what exists and what does not.

### Not in this spec, with reasons
Telnet and portable mode are excluded: telnet is legacy surface the SSH stack does not
share, and portable mode contradicts how a macOS `.app` resolves its own support
directory. If either matters to a real user it becomes its own spec with that user's
case in it. The review's gap 14 (an embeddable engine) and gap 5 (platform reach) are
owner decisions, recorded in the roadmap rather than smuggled into a slice.

## Verification
```sh
cargo test --workspace --no-fail-fast && pnpm exec vitest run
```
