# Idle panes give their memory back (#927): is it worth it?

Measured on 2026-12-26; the table and method are in `docs/PERFORMANCE.md`, "Memory held by panes
nobody is looking at".

**Recommendation: build the smallest version, which releases the drawing and the leftover rows and
keeps the terminal. Do not release the scrollback.**

## The saving

A pane that has been shown gives nothing back today. The page's process, in MiB, medians of three:

| 20 panes, 19 unseen | today | drawing released | terminal released too |
|---|---|---|---|
| empty | 817 | 187 | 192 |
| full, command running | 1,445 | 810 | 504 |
| full, command finished | 1,354 | 856 | 295 |

| Part | Each unseen pane | What is lost |
|---|---|---|
| WebGL drawing | about 42 MiB, for at most 16 panes | nothing a person wrote or a program printed |
| Rows xterm keeps after a command's output moved to its card | about 25 MiB after 10,000 lines | nothing: no one can reach them |
| The live scrollback | about 27 MiB when full, none when empty | see below |

At five panes the drawing alone is 170 MiB of 519.

## Build

1. **Drop the WebGL addon of a pane nobody has seen for a while, and make a new one when it is shown.**
   xterm goes on reading the output, so the screen, scrollback, Blocks, search and replies to programs
   are untouched, and it needs no exception for agents, questions or full-screen programs. It also
   mends a fault: past sixteen panes, WebKit takes the context from one and it stays on the slower
   renderer for good.
2. **After a finished command clears the grid, make xterm let go of the cleared rows**, for every pane.
   Setting `scrollback` to one less and back did it in a unit test.

To settle while building: a pane must not show blank or in the wrong size when it returns; the crash
marker in `lib/renderer.ts` must not read a re-made context as a crash; inline images must survive;
and Settings must not report the DOM renderer as a fallback for a pane that is only resting.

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

## Not known

No pane was woken, so step 1's return is untried. Step 2 was not run in the window. The savings were read
after a forced collection; WebKit gives memory back in its own time.
