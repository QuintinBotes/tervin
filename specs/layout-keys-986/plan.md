# Plan: `split-pane` from outside (#924), and layout undo, tmux's keys and words, and `wait-text` (#986)

One branch, one commit for each issue. Both touch protected surfaces: the control socket and the
window's commands. The owner's answers of 2026-12-27 are the scope.

## #924: `tervin ctl split-pane <right|down> [<directory>]`

- **Whose pane.** The pane the caller's process descends from, which `serve_connection` already
  reads to admit it. No request field names a pane, so there is no id to lie about. A caller traced
  to no pane (tmux, a sidecar, another program of the user) is refused with why.
- **What it can say.** A direction and a folder. No text, no command, no name. The folder meets
  `open-tab`'s check, through one shared function.
- **Decided.** Tervin Rules judge it as `Subject::Control` with the effect `Opens`, rated Moderate and
  allowed by default; a rule can deny or ask. (`open-tab` is not put to the rules, only to the same
  folder check.) Both audit rows are written before
  the window is told.
- **The cap.** Four panes open at once for one caller, counted by the host. A pane a caller made counts
  for that caller, so a chain of panes shares one four. The place is held before the window is told
  and given up when the pane ends or does not start within 30 seconds.
- **The window** adds the pane beside the caller's and changes nothing else: not the front tab, the
  focused pane or a zoom. In a tab tmux arranges it adds none and says so.

## #986

- **Undo and redo** (window only). Steps between the tree before and after each of the person's own
  changes, or a `split-pane`. No pane is ended without the question a close asks. No process is brought
  back: undoing a close is `tab.reopen`, with its one minute and its one close. Refused in a tmux tab.
- **tmux's keys** (window only). Rows of the existing two-chord keymap, laid under the person's own
  bindings, off by default. `tmuxKeys` is a boolean of `[appearance]` in `settings.toml`.
- **tmux's words** (client only). A command line is rewritten into the words of an existing verb before
  the dispatch reads it. The socket learns nothing new. An unknown flag is refused by name.
- **`wait-text --pane <id> [--timeout <s>] <pattern>`** (socket, and two window commands).
  - It spends the attach `read-screen` spends: one attach, one read or one wait. The attached screen
    was still and the text comes later, so the wait looks at later screens. The menu row the person
    presses therefore says "read or watch".
  - The window sends the screen only between the host's two events, `ctl://screen-watch` on and off,
    at most four times a second (`ctl_watched_screen`). The host matches it and keeps the newest one only.
  - The answer is `matched`, and on a no why it ended. Never a line, a match, a position or a count.
  - It ends on a match, its timeout, five minutes from the attach, the person taking the screen back
    (`ctl_take_screen_back`), a pane that stops echoing, the pane going, or external control going off.
  - A deny or an ask on `read-screen` or `wait-text` refuses it, at the start and again before a yes.
  - Cost: the `regex` crate, which does not backtrack; 256 characters, 256 KiB compiled; one wait to a
    pane, and `wait-block`'s sixteen places for all waits.

## Not done, on purpose

- No new verb for tmux's words that have none, and no `list-panes` in tmux's format.
- No undo of a rename, a group or a moved tab: the issue names splits, moves, resizes and closes.
- No key table deeper than two chords, so none of tmux's own (`copy-mode-vi`).
- The rules engine's policy, the audit's shape and the SQLite schema do not change.
