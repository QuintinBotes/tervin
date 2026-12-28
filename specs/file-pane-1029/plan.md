# A file in a split beside a terminal (#1029, first box)

A pane holds a terminal unless its record carries `content`, a union told apart by `kind`. The only
kind now is `file`, with a path. A conversation and a browser page join the union later; nothing is
built for them here. The tree in `panes.ts` does not change: it orders ids and never knew what they
are.

## What is built

- **Opening.** The file panel ("Open in a split"), the palette (a row under the best file matches),
  the explorer's row menu, and the menu of a file link in a terminal, beside what a press does today.
- **One viewer.** `MarkdownView` becomes a frame around `FileViewer`, and `FilePane` is the other
  frame. Reading, editing, saving, formatting, the question about a change on disk: one code.
- **One state per file.** What was read, the edit, the save that is out and the change on disk are
  kept by path in `components/openfile.ts` and `drafts.ts`, and both frames read them. So the same
  file open twice in a window is one text, and two windows are kept apart by the host, which refuses
  a save over a file that is not what was read. That refusal now raises the question.
- **Kept by path.** `SavedPane.content`. `SESSION_VERSION` stays 1: an older Tervin drops the field
  and opens a shell in the pane's folder, and an older session has no such field.
- **Its folder** is the project the file was opened in, so focusing it brings that project back,
  which is also what lets the host read and write it.

## Host (IPC)

- `window_files(panes, unsaved)`, new: the window says which panes show files and which files hold
  unsaved text. Read by `ctl` and by the two questions below. Dropped when the window goes.
- `list-panes` gives each row a `kind`, and lists file panes with their `file`. Every verb that needs
  a terminal answers that the pane shows a file.
- Quitting asks when text is unsaved, and names the files. A log out waits for that answer too.
  Closing a later window asks for the same reason.
- `OpenFiles` is one per window: closing a file in one window no longer stops the other's watch, and
  a save in one is a change in the other. `fs_watch_close` works after the project moved.

No read or write is allowed that was refused before.

## Everything that took a pane for a terminal

| Place | With a file pane |
| --- | --- |
| Writes: `writeToPane`, `submitToPane`, `pasteIntoPane`, every picker | They go through `handlesByPane`, which has no entry for it: "no shell this window can reach". Nothing is sent. |
| Broadcast | Left out, named as left out; two terminals are still needed. "Add to broadcast" refuses it. |
| `tervin ctl` | Listed with its kind; sending, keys, reading a screen, waiting, focusing and closing are refused by name. Closing a tab that holds one is refused by the window, whose panes are then not the ones checked. |
| Triggers, OSC marks, notices from a program | Come from a session's bytes. It has none. |
| Workflows, notebooks, templates | Ask `paneObservability`, which answers "no shell". A layout's file pane has no command. |
| Agent waiting, attention ring, bell | Read from a Thread, a program status or a bell, and it has none. |
| Agent paused where you look, `pane_looked_at` | Sends null, as for no pane. |
| Tab names, side tabs | The file's name, from `title`. |
| Session, reopen (⇧⌘T), ⌘Z | The path is kept and the pane comes back as a file; unsaved text is still in the window. |
| Layouts in Tervin | Kept, with the path. |
| Layouts committed to `.tervin/` | Not carried: the pane opens as a terminal, and the review names what was dropped. A file from a clone does not choose what opens. |
| Quit | Not a shell, so not counted; its unsaved text is asked about. |
| Kept shells | Counted from the supervisor's list. It is not in it. |
| Close pane, close tab, replace tab | No "cannot see" for it. Unsaved text is kept, and a notice says so. |
| Duplicate | A second pane on the same file. |
| Split, New pane | A terminal beside it, in its folder. |
| Move, swap, float, dock, space, tab, zoom, resize | Act on ids. No change. |
| Move to another window | Goes with its unsaved text. A move with no session in it skips the host's hold. |
| tmux tabs | tmux arranges them, so the file opens in a tab of its own. |
| Focus follows mouse | It can take focus. Typing in its editor holds focus, as any field does. |
| Keyboard focus | Moves into the pane, so keys never go on to the terminal that had it. |
| ⌘W, focus, zoom | As for any pane. |
| ⌘F | The editor's own find. |
| ⌘Z, ⌘A, ⌘C | The editor's own: the bindings are for a terminal. |
| Clear, hints, vi mode, blocks, bookmarks, send text, completion | Refused with one sentence. |
| Explorer rename | The pane follows the file. In the Trash, the pane says it is gone. |
| Project root follows focus | Its folder is its project, so focusing it goes there. |
