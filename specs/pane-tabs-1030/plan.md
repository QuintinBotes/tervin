# Tabs inside a split, and columns that scroll (#1030)

No protected surface is touched: no IPC command, no schema, no rule, no hook. The three new actions have a
row in `ctl/parity.rs`, which is a table the tests read.

## The form

A split node in `panes.ts` may carry one of two fields, and the tree stays a tree.

- `front`: its children stand behind one another with tabs, and this pane is in front. The children are leaves:
  splitting one opens beside all of them.
- `columns`: a row whose children are each that many pixels wide, and which scrolls sideways. It is one more shape
  in `ARRANGE_PRESETS`, so choosing another shape is the way out of it.

A field on the node and not on the tab, because the tree is what the session, the layouts, undo, reopen and a move
to another window already carry. `LAYOUT_MODES` is about surfaces and does not change.

## Older and newer sessions

`SESSION_VERSION` stays 1. An older session has neither field and reads as before. An older Tervin reads both as a
plain row: the same panes beside each other, none lost. It then saves without the fields. A `front` that names
nothing, or a split with tabs that holds a split, is read as a plain split or with its first pane in front; a width
from a file is held between 240 and 4000.

## What is hidden

- A pane behind another is hidden as one behind a zoom is: `display: none`, never unmounted, and a box of no size
  does not resize its PTY.
- The pane with the keyboard is the one in front. That is kept inside every write to the store (`fronted` in
  `spaces.ts`), not in the dozen actions that decide which pane has it.
- A column scrolled away: 100 ms after the scroll rests, the keyboard goes to the column that shows most. Not while
  something else, such as the prompt box, is being typed in.
- `visiblePanes` leaves both out, so a bell, a finished command and a password question there stay marked.
- A row of tabs stands over either, never scrolled away: each waiting pane has a glyph, and "2 waiting" stands at
  the end in words.

## Everything that walks a tab's panes

| Place | Now |
| --- | --- |
| Close pane | The next tab in the split comes to the front and has the keyboard. It was the tab's first pane. |
| Close question, close tab, replace tab, quit | Count and name panes behind and scrolled away, as before: all of `listPanes`. |
| Move to a tab, detach, move to a space | One pane leaves; the others stay as they were. |
| Move to a window | A whole tab keeps its tabs and columns. One pane goes alone. |
| Zoom | The pane fills the tab. Its split's tabs stay above it, and pressing one ends the zoom. |
| Float, dock | One pane goes out. A box of its own can hold tabs and columns. Put back beside columns, it is one more. |
| Floating over columns | What a box covers is reckoned from where the columns were scrolled to. |
| Spaces | Act on tabs. No change. |
| Duplicate, split, New pane, `ctl split-pane` | Beside the whole split with tabs; in a row of columns, one more column. |
| Undo, redo | Every act here is a step. Which tab is in front, and a scroll, are not. |
| Reopen | Back in the tabs it was in, in front. |
| Layouts, templates | Kept with the tree. |
| `.tervin` layouts | Kept, and the review says that not every pane listed will be seen. |
| Arrange presets | Panes with tabs move as one. A row made columns keeps what is stacked in each. |
| Even out | Columns go back to the width they start at. |
| Kept terminals, restart | Every pane comes back, and the same one in front. |
| tmux tabs | Refused with "tmux arranges this tab". |
| `ctl list-panes` | Lists them all, and does not say which is behind another. |
| `ctl focus-pane` | Brings the pane to the front or on screen, under the rule it already asks. |
| `ctl` sending and reading | By pane, as before. |
| Side strip, spaces and tab marks, notices, mutes | Read every pane of the tab. No change. |
| Focus by direction | Reaches the pane in front only. |
| Focus next and previous, next waiting | Reach every pane, and bring it to the front. |
| Move by direction, swap | Trade places; the one that comes in is in front where the other was. |
| Resize by direction | In columns, changes the one width. |
| Broadcast | Switching it on leaves out panes out of sight and names them. One added by name stays in, and its tab says broadcast. |
| Drag onto a pane | Not onto the part of a column that is scrolled away. |
| A file pane | Can be one of the tabs, by "Join another split's tabs". |

## Less than it could be

- The tabs cannot be dragged, and no pane can be dropped on them.
- Columns have one width for the whole row.
- A tab that comes down to one pane is no longer columns.
