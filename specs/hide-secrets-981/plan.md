# Keys, tokens and passwords are covered on screen (#981)

What is drawn, and nothing else. The program printed the value, the store holds it, and `ctl`, a
trigger and an agent it was attached for read it as before. Settings says so. It is not called
protection anywhere, because it is not: a value is found by its shape and a pattern can miss one.

No IPC command and no stored schema changes. Two fields are added to the appearance record,
`hideSecrets` (off) and `hideSecretPatterns` (none), in Settings, Appearance and in `settings.toml`.

## How a value is found

There was no list of key shapes to reuse. publish-guard is a program of its own that is asked and
answers, and the lists in `profile.rs`, `runtime.rs` and `identify.rs` are names of variables and the
password in an address. `ui/src/lib/secrets.ts` is the one list of shapes: tokens as their issuers
document them, a value after a name such as `DB_PASSWORD=`, `Bearer`, the password in an address, and
the lines of a private key. Each pattern is linear in the line, which `secrets.test.ts` holds with
lines made to be slow, so these are read at once.

A person's own patterns can be anything, so they run in a worker (`coverworker.ts`) that is ended
after 2 seconds a batch, as #970's search inside a card does. A pattern that is stopped, or that is no
regular expression, is set aside, named in a notice and named in Settings.

## How it is covered

- **The terminal**: buttons over the grid, placed in xterm's own `onRender`, which is the frame the
  rows were painted in (`ui/src/terminal/gridcover.ts`). Not decorations, which xterm does not draw
  on the alternate screen. No React state.
- **The page**: `Covered.tsx` draws dots. The value is in no text, title or attribute.
- **A label, a title or a name**: `[covered]` in the value's place.

A press shows one value for **10 seconds**, or until its text or its place changes. In the terminal
one is shown at a time. From the keyboard: Tab in a card, and the action "Show a covered value" in a
pane, which goes up from the lowest and has no chord until the person gives it one.

A line the terminal wrapped is one line, so a value over the edge is covered on both rows and shown
by one press. One the program rewrites is read again in that frame.

**The alternate screen is covered too.** `less .env` and an editor show the same file `cat` does, and
somebody sharing a screen does not know which screen a program is on. An editor is still usable: a
press or the action shows the value, and typing changes the file whether or not it is drawn. Under a
program that has the mouse, a press on a cover is not sent to that program.

## Each place text is shown

| Place | What happens |
|---|---|
| A pane's grid, and its scrollback in the grid | covered |
| A full-screen program | covered |
| xterm's rows and live region for a screen reader | "covered" in the value's place; the terminal's own reader is not given it |
| A finished command's card: header, output, tooltip, spoken name, menu's name | covered, or `[covered]` in a name |
| The bar that filters a card | the lines are covered; the search itself still finds text in them |
| The pinned header, the command over a full-screen program, the correction under a card | `[covered]` |
| The grey suggestion | not drawn when the line it makes has a covered value, and no key types it |
| Labels for links and hashes, a link under the pointer | none inside a covered value |
| History, Commands: the row, its tooltip, a running row, output, the inspector's card | covered |
| History, Prompts; History, Runs: checkpoints and the command and output a Run names | covered |
| Notebook: what a run printed and the command it ran | covered |
| Search everywhere, the palette, command history, paste history | `[covered]`; choosing the row uses the whole text |
| Tab and pane names, their tooltips, the question before closing, a notice, what is announced | `[covered]` |
| Diagnostics: a message and the command it came from | `[covered]` |
| macOS notices | name the program only, as before |
| An approval | **not covered**: a person has to read what they approve |
| Agent Threads, Review, the file editor and preview, search's own field, a rename field | **not covered** |
| `ctl`, triggers, agents, a Block attached to a prompt, the store | **unchanged** |

A person's own pattern answers a moment after a line is drawn. In the terminal the line is drawn
until then, since holding back every new line would flicker under any output; everywhere else it is
covered until then.

## Each way text is copied

| Way | What happens |
|---|---|
| Command-C, the menu's Copy, copy on select, copy with lines joined, a yank | asks first when the selection touches a covered value, half of one included, shown or not |
| A selection in the cards | the same; the value is copied whole on a yes |
| A selection of page text outside the cards | dots copy as dots; a shown value asks |
| Copy command, Copy output, Copy both, one or several; History's two buttons | ask |
| A hint's copy, a commit's or an issue's link | ask |
| A prompt, a Run's trace, a Thread's briefing | ask |
| Save a card to a file, export a notebook with output | ask |
| Copy a file's path, a program's own clipboard request (OSC 52) | unchanged; the second has its own question |

A no copies nothing and says nothing. A copy with nothing covered in it is written at once, inside
the key press, as before.

## What it does less than the issue could be read to ask

- A value a program itself broke inside a margin or a box is two texts, and its second half is shown.
- In a card, a private key or a value over two printed lines is pressed line by line.
- A search result is one line without its neighbours. A line of 60 characters or more from inside a
  private key is covered there, and the key's shorter last line is not.
- Search still answers whether text is there: typing part of a key finds its line.
- A rectangle selected beside a value counts as touching it on its middle rows, and asks.
- A pattern's text is kept as it was typed, in the store and in `settings.toml`. Settings says so.

## Speed

Headless Chromium with xterm's WebGL renderer, 130 by 32 cells, 15 MB a run, five runs of each taken
in turn on a loaded machine (load average 80):

| | Output | Frame, median / 95th | Cover, median / 99th a frame |
|---|---|---|---|
| Off | 11.3 MB/s | 16.7 / 18.4 ms | 0 / 0.1 ms |
| On | 11.2 MB/s | 16.6 / 18.3 ms | 0.1 / 0.2 to 0.4 ms |
| On, a key on every fifth line | 11.1 MB/s (11.2 off) | 16.6 / 18.4 ms | 0.1 / 0.2 to 0.3 ms |
| On, with two patterns of the person's | 11.1 MB/s | 16.6 / 18.4 ms | 0.1 / 0.2 ms |

The covers are under 1% of the time, and it does not grow with the amount of output: only the rows on
screen are read. Not measured in the app's own WKWebView.
