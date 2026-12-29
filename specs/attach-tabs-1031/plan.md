# `tervin attach` with tabs and splits (#1031)

`tervin attach` in a terminal draws the kept terminals in their tabs and splits. `tervin attach <id>` stays
as it is. Without a terminal, or in one of Tervin's own panes, `tervin attach` lists them as before; `--list` always does.

## Where the arrangement comes from

- **Window open or closed: the saved session.** The window writes its tabs and pane trees to the `workspaces`
  rows (`last-session`, and `last-session@main-N` for later windows) a moment after each change, and each saved pane names
  the supervisor's id for its session (`backendId`). The rows are read once, read-only, at the start. No IPC command is added.
  A change made in the window while this is open is not followed; a terminal that ends is.
- **What is made here** is not in that session, and this does not write to it: the window owns those rows and would
  overwrite them, or be overwritten. Where a terminal made here stands is kept in `attach-tabs.json` in Tervin's data
  folder: beside which terminal, and in which direction. The window does not read it. It lists the terminal in Settings, Shell.
- **Nothing known:** session restore off, no database, one a newer Tervin wrote. Each kept terminal is then a tab, and the
  bottom line says that no arrangement was found. A kept terminal that no tab names is a tab of its own, and that is said too.

## Drawing

Every pane's bytes go into a libghostty-vt terminal of its own (`terminal-core/src/daemon/view.rs`, over the binding the daemon has).
Only cells come out: a row is formatted by the library and then passed through a filter that keeps printable
characters, `CSI … m` and the library's steps over blank cells, and nothing else. So no title, clipboard write, query, link, mouse mode or mode of a pane
reaches the outer terminal. The modes keys depend on (cursor keys, keypad) and the cursor's shape are read from the
focused pane's model and written as constants of this program.

A program's questions (device attributes, cursor position, mode reports) have to be answered or `fish` and `fzf` wait. The model
answers them, to that pane only, when this is the only viewer, asked of the supervisor at that moment. Otherwise the other
viewer does, as now. Two `tervin attach` on one pane and no window means nobody does: neither can know what the other is. An
answer is passed on only if it is a `CSI` of digits and separators, so a pane cannot have its own text typed back at it.
A kitty keyboard report is dropped, because this does not send those keys.

## Sizes

The rule stays: the pane has the size whoever asked last gave it. A pane is resized when it is drawn here, so only the tabs that
were looked at. Once a second the supervisor is asked for the sizes: one somebody else set is taken over, shown cut to its
part of the screen, and is what the pane keeps. On leaving, each pane that still has the size given here gets back
the one it had. That needs the size in `PaneStatus`, and the number of connections watching.

The supervisor holds the rest (after the review): it keeps what each connection last asked for, and when one goes, a pane
that has that connection's size goes back to the latest size asked for by one that is still there. So a window that is open is
right again also after `SIGKILL`, and whichever of two viewers leaves first. `tervin attach <id>` gains the same. Giving back from
here remains for the case that nobody else is connected.

**Protocol.** Two optional fields on `PaneStatus`, `size` and `watchers`, absent from an older supervisor. No version step: an older
peer ignores them, and this one reads absence as "not known": no size is put back and no question is answered.

## Keys

Prefix: `--prefix`, then Tervin's own setting (Settings, Shell; `attachPrefix`), then `prefix` in the person's tmux.conf, then Ctrl-b.
Escape after it takes it back. After it, tmux's keys as Tervin's window has them: `c n p 1-9 % " o` arrows `z x & d ?`. Closing asks first.
The prefix twice sends itself. The prefix and any other key are both sent, which is the window's rule. A paste is told from typing by the
outer terminal's bracketed paste, which is always on here, so a prefix byte in pasted text does nothing. The pane gets the
brackets only if it asked for them.

## Ending

Same path as one terminal: settings, alternate screen, cursor and modes go back on leaving, on a signal (a lost ssh is
`SIGHUP`), on a panic. A lost supervisor says it was lost, status 1, and never that something ended.

## What an agent in a pane could newly do

Nothing it could not do on the same socket. Reading a kept terminal, typing in it, starting and ending one are what any
process of this account that reaches the `0600` socket could do before. `tervin attach` is classified as `tervin ctl` is,
with or without an id, and refuses to draw in a pane of Tervin's. The prefix setting holds one key and runs nothing.

## Not in this piece

No scrollback, no mouse, no resizing a split from here, no pictures, no bell. The window does not show tabs made here. A shell made here has no
Tervin hook, so no command cards. macOS only, as the terminal model is.
