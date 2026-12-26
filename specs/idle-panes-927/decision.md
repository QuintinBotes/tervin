# Idle panes give their memory back (#927): is it worth it?

**Built on 2026-12-26**: the drawing and the leftover rows go, and the terminal and its scrollback stay.
The readings are in `docs/PERFORMANCE.md`, "Memory held by panes nobody is looking at".

## What it saves

The page's process, in MiB, medians of three launches, all panes but one unseen:

| | before | after |
|---|---|---|
| 10 panes, command running over a full scrollback | 858 | 511 |
| 10 panes, command finished | 893 | 218 |
| 20 panes, command running over a full scrollback | 1,411 | 836 |
| 20 panes, command finished | 1,516 | 392 |

## What was built

1. **A pane nobody has seen for a minute drops its WebGL addon, and gets a new one when it is shown**
   (`ui/src/terminal/drawing.ts`). xterm goes on reading the output, so it needs no exception for agents,
   questions or full-screen programs. It also mends a fault: past sixteen panes, WebKit took the
   context from one and it stayed on the slower renderer for good.
2. **After a finished command clears the grid, xterm lets go of the cleared rows** (`clearGrid` in
   `ui/src/terminal/history.ts`). On xterm's own list of lines and not by setting `scrollback` and back,
   which goes through a resize and drops the scroll region a program set.

A pane coming back is drawn before the browser paints it, at about 27 ms from the click against 9.

## Do not build: releasing the terminal

| At risk | Why |
|---|---|
| Output while asleep | Without the daemon nothing else keeps it. The daemon promises the last 1,000 lines, not 10,000. |
| Screen and scrollback | Kept as text and drawn again; a saved pane is capped at 2,000 lines today. |
| Blocks | Cards are made from marks xterm parses. The event would arrive with no row to pair it with. |
| Search | Search across panes reads each live terminal; a sleeping pane would drop out unannounced. |
| Waiting agents | xterm answers a program's questions about the terminal. With none, the program waits. |
| Full-screen programs | The alternate screen would have to be redrawn by the program. |
| Memory itself | Saving the text makes garbage first: ten full panes went from 897 to 1,485 MiB until WebKit collected. |

After the two steps above it would add about 27 MiB, only for a pane whose command is still running over
a full scrollback. That is the pane where losing output matters most.
