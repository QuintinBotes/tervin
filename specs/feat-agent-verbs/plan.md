# feat-agent-verbs: send-key, pane and tab verbs, notify (#556, #557, #558)

Protected surfaces touched: the rules engine's classification (a new `Subject::Control`), the
audit's contents (new actions), and the approvals path (`ctl/ask.rs` carries an act, not only a
line). Reviewed once, on the built diff, by Codex (owner's rule of 2026-12-10); the verdict and
what was done with each finding are in `review-round1.md`.

- `rules-engine`: `Subject::Control { kind, effect }`, rated only from `ControlEffect`, which
  Tervin's own tables assign: `Shows` Low, `Stops` and `Discards` Moderate, `Runs` and `Ends` High.
- `send-key` (#556): a closed table of named keys. Ctrl-C and Ctrl-Z stop (let through); Return
  runs a line Tervin does not serve (held for the person); Ctrl-D ends input (held). Only stopping
  keys reach a pane reading a password.
- `focus-pane`, `focus-tab`, `close-pane`, `close-tab`, `rename-pane`, `rename-tab` (#557): each a
  verb rated and audited as itself, handed to the window as `ctl://window`. A close where
  something runs, or Tervin cannot see, is `Ends` and refused unless an allow rule covers it.
- `notify` (#558): a seventh window act whose production door is `raise_program_notice`, the OSC
  777 path, so the person's notification switches apply.
- Every verb: absent while external control is off (no socket), two audit rows, a held one put
  through the #555 request path once-only.
