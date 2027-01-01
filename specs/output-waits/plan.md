# A program that outruns the window waits (#1073)

**Status:** built.

xterm.js refuses a write once 50,000,000 bytes wait to be parsed, and nothing between a pane's
pseudo-terminal and the window makes the program wait.

## The change

1. **The reader of one pane stops reading.** `terminal-core/src/hold.rs`: a `Hold` per session, which its
   reader thread asks before each read. The kernel's own buffer then fills and the program's write waits.
   Input, resize, signals and every other pane use other threads. The queue between the reader and the pump
   is bounded, so a hold is not outrun by what was already read.
2. **A hold is a lease of 15 seconds.** Whoever holds has to ask again. So no lost message, dead window,
   hung process or ended connection can leave a program waiting for ever. Closing a pane ends its holds.
3. **The app counts** (`tervin-app/src/output_flow.rs`, one per `pane_move::Route`): bytes sent to the
   pane's channel, less what the window said it parsed. Above 16 MiB the pane is held, below 4 MiB it is let
   go. Bytes a move holds count too.
4. **The window says what it parsed**: `pty_output_read(channel, total)`, from xterm's write callback, once
   a MiB. The total since the channel began, so a later one makes up for a lost one. Named by channel, so a
   report from before a reload or a move counts for nothing.
5. **The host asks** every 5 seconds while a pane waits, with a message on its output channel, and takes the
   lease again itself. So no output is let through to keep a hold (review, finding 1), and the question
   reaches a hidden page whose timers WebKit slows. A window that answers nothing for 30 seconds is taken for gone, and the program runs on, until the
   window is heard again.
6. **The daemon.** A new control message, `hold { pane_id, on }`. `PaneStatus.holds` says a daemon takes it,
   optional like `size` and `watchers`, so the protocol keeps its number, an older daemon is never sent
   a message it would hang up on, and no live pane has to end. The daemon also holds a pane itself while a
   connection is 2 MiB behind and more than 64 KiB of that is this pane's, where it used to discard 8 MiB and hang up; a connection that takes nothing
   for 10 seconds is still ended.

## What an older daemon cannot do

It cannot pause. A pane it holds loses output as today, and the pane now says so in a notice.

## Not covered

tmux control mode: many panes share one stream from tmux, and there is no reader per pane to stop. A loss
there is said in the same notice.
