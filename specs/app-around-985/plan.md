# The app around the terminal (#985): plan

None of the six parts existed (read on 2026-12-27). Two change nothing in the host: the search in
Settings and the palette's limit. Four add IPC commands, and this plan is about those.

## New commands

| Command | Module | What it does |
|---|---|---|
| `editors_list` | `editor.rs` | The editors found, the ones that could not be looked for, the choice in force |
| `editor_choose` | `editor.rs` | Stores the choice, and the person's own command after checking it |
| `open_in_editor` | `editor.rs` | Starts the chosen editor on one file at a line and column |
| `login_item` | `login_item.rs` | Reads, and with `on` changes, whether macOS starts Tervin at login |
| `dock_icon` | `dock_icon.rs` | Reads, and with `hidden` changes, whether the Dock icon is hidden |
| `command_file_next` | `command_file.rs` | The `.command` file this window has to show, read whole |
| `command_file_ask` | `command_file.rs` | Raises what the rules ask about in its text, for the new tab's shell (added after the review) |
| `command_file_check` | `command_file.rs` | Reads it again and refuses unless it is the file that was shown and nothing new is asked |
| `command_file_close` | `command_file.rs` | Forgets it |

## Editor

- Editors are looked for by name with `tervin_core::binaries::locate`, then at the command line tool
  inside the app in `/Applications` and `~/Applications`. "Not found" is `Located::NotInstalled`
  only; `Unproven` says why it could not be checked.
- `open_path`'s decision is used as it is (`decide_and_open`): outside the project and home it asks.
- The program is started with an argument vector. The file is the canonical, absolute path, so it
  begins with `/` and cannot be an option. The line and the column are numbers.
- The person's own command is split once, with `shell-words`, before any file is put in it. `{file}`,
  `{line}` and `{column}` are replaced inside one word. Refused: a shell anywhere in it, a
  placeholder in a word with a space or in the program's place. Both would make the name a line that is parsed again.
- The own command is not read from `settings.toml`: a file a program can write must not name a
  program Tervin starts. The choice among known editors is, and `own` is not one of those.

## Start at login

`SMAppService.mainApp`, declared by hand like `LAContext`. Nothing is stored: macOS's `status` is the
setting. An error is shown in macOS's words. A process with no application bundle never asks.

## Dock icon

Stored as `dock.icon`, `show` or `hide`. Hidden only while the menu bar item exists in this process;
otherwise refused, and at launch the icon stays and a notice says why. Opening Tervin again from
Finder reaches `RunEvent::Reopen`, which brings the window back. Tervin has no switch for the menu bar item;
a person can hide it in macOS's own settings, which Tervin cannot see, so the row names the relaunch.

## `.command`

- `Info.plist` declares the type as Viewer with `LSHandlerRank` Alternate, so Tervin is offered in
  Open With and does not become the default.
- `RunEvent::Opened` with a `file:` address queues it for the front window. Nothing is started.
- Read through one handle, opened without blocking: a regular file, at most 64 KiB, UTF-8, no NUL,
  executable, with no control character in its path. Otherwise the sheet says why, with no Run.
- Shown: the path, the file a link leads to, the whole text with every character that draws nothing
  named, that macOS marked it as from the internet, and what Tervin Rules say about the text.
- On the press a new tab is opened and `lib/steprunner.ts` submits the one line, the quoted path. It
  is the one place that presses Return, and its reason holds: the whole file was shown before.
- `command_file_check` runs just before the write. It refuses when the bytes, the resolved path, the
  mode or the quarantine mark changed, when a deny rule matches the text, or when the rules ask about
  something the person was not asked. Both it and `command_file_ask` read the rules for the directory and
  machine of the new tab's shell.
- Limit: a program that changes the file between that check and the shell's own read is not seen.
  The shell opens the file by its name, and a private copy would change `$0`, which most of these files use.

## Tests

The decision of each part is tested. Nothing registers a login item, changes the Dock or opens an
editor of the person's: the tests start a recording script of their own.
