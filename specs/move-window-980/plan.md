# Move a running tab or pane to another window (#980)

## What stood in the way

A pane's output goes down a Tauri channel bound to the webview that opened it, and its screen,
its scrollback and its cards live in that webview. So a move needs three things: somewhere else
to send the bytes, everything the first window had drawn, and one moment at which the pane stops
being the first window's and starts being the second's.

## Who owns the output, at each moment

One route per pane in the host (`pane_move.rs`) holds the channel. The PTY's sink writes to the
route and never to a channel of its own.

| Moment | Output goes to | The pane belongs to |
| --- | --- | --- |
| Before | the source's channel | the source |
| Held | a queue in the host, unread by anything | the source |
| Taken | the queue, in order, then live bytes, to the target's channel | the target |
| Given up | the queue, in order, then live bytes, to the source's channel | the source |

- The hold begins only where a chunk ended outside an escape sequence and outside a UTF-8
  character, because a terminal's half-read sequence is in no screen that can be sent. The host
  says `held` on the source's own channel, so the source knows it has every byte before it.
- Nothing downstream sees a held event: no Block, no exit, no notification. They all happen when
  the queue is read, once, in order. The password gate is the exception and is current throughout.
- What is typed meanwhile is queued and written after the output. A line Tervin itself checked a
  prompt for is refused while a pane is held, because the check would be of an old prompt.
- Setting `ending` on the move is the one decision. Whoever sets it (the target taking it, the
  deadline, a closing window, a full queue) decides, and nobody else can. The entry goes once the
  panes are let go.

## What goes along

One parcel of raw bytes: a length, a JSON description, then the screens. Terminal bytes are in the
raw part. The JSON holds the tab and pane records, the cards already read out of the grid (with
their Block records and bookmarks), and the line numbers of prompts and commands in the screen.

## When it goes wrong

Before the target takes the pane, every failure gives it back to the source, which kept its
terminal all along: the target closing, never answering, or saying it cannot; 15 seconds passing;
the queue filling. A window opened for the move and left empty is closed again. A source window
that is closed meanwhile stays until the move is over, and stays open if the pane came back to it.

## IPC

`pane_move_windows`, `pane_move_begin`, `pane_move_send`, `pane_move_give_up`,
`pane_move_emptied` (source);
`pane_move_listening`, `pane_move_parcel`, `pane_move_take` (target). `pane-move://arriving` is
sent to the target window alone.

## With what batch-3 added

- A move is not a layout change that can be undone (#986): it leaves no undo step, since undoing it
  would say the process ended.
- An agent's `wait-text` on the pane (#986) ends with `moved`, because the window it was shown by has
  none of the screen any more.

## Not moved, with a reason said

tmux tabs, a pane whose session has not answered yet, a pane that lost its supervisor, and the quick
terminal's pane. Inline images stay behind: no serializer writes them.

## Tests

Real PTYs in `crates/tervin-app/tests/pane_move.rs`: a flood moved midway, given back, closed
midway, an exit and typing during the hold, a daemon-held pane, vim. The window's half against real
xterm terminals.
