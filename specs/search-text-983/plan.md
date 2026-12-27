# Text in every file and every open terminal (#983)

## What was there

Search everywhere (⇧⌘F) matched file names, and the lines each pane's grid holds, the newest 2,000 rows of it.
Since spec 049 a finished command's output leaves the grid for a card, so that search no longer saw what a finished
command printed. Text in files was the open files only, in the file tree. No row opened a file at a line.

## Protected surface touched: IPC

Two commands, in `tervin-app/src/text_search.rs`. Nothing else protected changes.

- `text_search { id, query, regex, case_sensitive, limit }` with a channel. The root is the host's own open project;
  the window cannot name a directory. Batches of `{ root, files, hits: [{ path, line, text }] }` go over the channel
  as they are found, at most ten a second, and the answer is a report of counts: what was read, what was left out
  and why it ended.
- `text_search_stop { id }`. It works whichever of the two calls arrives first.

## The search (`file-index/src/grep.rs`)

- The name index's own walk (`walker`), run now over the files as they are. Nothing is stored. So it leaves out what
  git ignores, every hidden file (`.env` included, also where an ignore
  file lets it in) and the folders macOS guards, and follows no link. Each file is
  opened by `CheckedDir`, which refuses a link at every step, as the project's word index already does.
- Bounds, each said on screen when it was reached: 4 MiB a file (what the file panel opens), 64 KiB a line, about
  200 characters of a line sent, 500 results, and from one file a tenth of the asked number or five, the larger, 20 seconds, 24 folders
  deep. Files that are not UTF-8 text, or hold a NUL, are counted and left out.
- `regex`, which cannot backtrack, with a cap on the compiled pattern. A stop is looked for at every line.

## Terminals (`ui/src/components/terminalsearch.ts`)

- Every row of every pane's grid and every finished command's card, newest first, in slices of 8 ms so typing is not
  blocked. Text above what a long card holds is read by the find bar's own `loadTexts`, with its bounds.
- Nothing goes to the host. What is kept in React is the few matched lines that are drawn.
- A full-screen program: what it is drawing. A pane that is reading a password, or comes to one
  while it is searched: nothing is taken from it, and said.
- No regular expression: JavaScript's engine can hang the window on one (SECURITY.md has the measurement for ⌘F).
  The group says so and names ⌘F.

## Opening a result

`setMarkdownFile(path, line)`; the editor and the read-only view both go to the line. A terminal row brings its pane
forward and looks for the line's text again, since output may have moved it, or moved it into a card.
