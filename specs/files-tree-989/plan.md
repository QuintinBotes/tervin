# Files: create, rename, Trash, Vim keys, language servers (#989)

Checked in the code first: the tree's row menu has Open, Copy path, Insert and Reveal and nothing that changes a
file; `CodeEditor.tsx` has no Vim keys; nothing in the tree speaks the language server protocol.

## 1. Three commands (IPC surface)

`fs_create`, `fs_rename` and `fs_trash`, thin in `commands.rs` and written in `file_ops.rs`. Each is a person's press
in the window, so none goes through Tervin Rules, for the reason `fs_write_text` gives.

| Command | Takes | Does |
|---|---|---|
| `fs_create` | the folder, one name, file or folder | makes an empty one, exclusively |
| `fs_rename` | the entry, one name | renames it in the folder it is in |
| `fs_trash` | the entry | hands it to macOS's Trash |

- **Confined.** The folder is resolved by `confined_to_project`, opened once with `O_NOFOLLOW`, and the kernel is asked
  where that open directory is; `inside_project` decides on that answer. Create and rename are then made relative to
  the descriptor (`openat`, `mkdirat`, `renameatx_np`), as `replace_beside` does. After the change the directory is
  asked where it is once more, and one that left the project is reported; the change stays made.
- **The entry, never what a link names.** Only the folder above an entry is resolved. The last name is looked at with
  `AT_SYMLINK_NOFOLLOW`, so renaming a link renames the link.
- **Nothing is overwritten.** `O_EXCL`, `mkdirat`, and `RENAME_EXCL` (`RENAME_NOREPLACE` on Linux). The refusal is the
  kernel's, so there is no gap between a look and the act. A filesystem without an exclusive rename refuses.
- **A name is one name.** Empty, `.`, `..`, a `/`, a NUL or any control character is refused.
- **The Trash and never an unlink.** `NSFileManager trashItemAtURL`. Its error is the refusal, and there is no other
  route: not on a volume with no Trash and not on another platform. That call takes a path, so it cannot be made
  relative to the held directory. The path given is the kernel's own for it, asked for just before; the gap between
  the two is left and is written down. Afterwards the name is looked at again, so "moved" is not said of an entry
  that is still there.
- **A link is not moved to the Trash**: whether that call takes the link or what it names was not observed here, and
  what it names can be outside the project. It is refused with that reason.
- **Not a Thread's checkout.** An entry that is, or holds, a worktree Tervin cut is refused in both.
- `.git` and `.tervin` are treated as a save treats them: inside the project, and not special.

**In the window.** The row menu gains New file, New folder, Rename and Move to the Trash. Each opens one bar under the
search field: a name field, or a question. Nothing is sent before its button. An unsaved edit under the path is named in
the bar: a rename carries the edit to the new name, and the Trash drops it only after that sentence was on screen.
Names are drawn as text, with control and direction characters written as their code points.

**Tests.** Real files in a temporary project for all three, a link out of the project, an
existing destination, a dangling link at the destination. The one call that reaches the Trash is a parameter; tests pass
a function that moves the file into a folder of their own. `NSFileManager` itself is not tested.

## 2. Vim keys

`@replit/codemirror-vim` 6.4.0. MIT; 205 kB unpacked and 520 kB for its one dependency (`-vim-core` 0.1.0, MIT, same
repository); releases 2023-11, 2024-03, 2025-03, 2026-07. `appearance.editorVim`, off, in Settings, in `settings.toml`
and in the settings history. The package is an `import()` made only when the switch is on.

`App.tsx` reads a chord before the editor sees it, so every chord of the app keeps working. Escape is the one both want:
it closes the panel. With Vim keys on it goes to the editor while Vim has something to leave (a mode other than normal,
a half-typed command, its command line), and closes the panel otherwise. `:w` presses the panel's own Save.

## 3. Language servers: planned, not built

Built since, from `specs/language-servers-989/plan.md`, which replaces this section.

Left out of this branch. It is a program from outside with a protocol, a consent, a life and three pieces of interface,
and half of it would be a process with nothing on screen.

**First slice.** Errors, hover and go to definition, for `rust-analyzer` (`.rs`) and `typescript-language-server --stdio`
(`.ts`, `.tsx`, `.js`, `.jsx`). A closed table in Rust, of program and fixed arguments: a project can name neither.

**What a person agrees to.** One switch per project and per server, off, kept under the canonical project root in the
store and never read from the repository or from `settings.toml`. The sheet says what the program does on its own:
rust-analyzer runs the project's build scripts and procedural macros, and the TypeScript server loads the project's own
`typescript` and the plugins its `tsconfig.json` names. So turning one on is agreeing to run code from that project, and
to hand the server the text of each open file it serves, an unsaved edit included. The sheet says both. It is offered
only for a project whose `.tervin/` consent would be asked for in the same place.

**The start.** `binaries::locate`, and the four answers it gives, so "not installed" is only said when it was looked for.
The absolute path and arguments are put to Tervin Rules as the actor `language server “<name>”`; a hold goes to the
approval sheet, a denial is the reason on the row, both in the audit. The path that was read is the one started. No
shell. Its own process group. Standard error goes to a bounded ring. Tervin downloads nothing; what the server
itself fetches is the server's, and the sheet says that too.

**The host, `lsp.rs`.** It starts on the first open of a file it serves and stops on: the switch, another project, the
last such file closing (after a minute), and quitting, with `sidecar.rs`'s SIGTERM then SIGKILL to the group. A crash is
said and not restarted. Requests from the server get an answer: `workspace/configuration` nulls,
`workspace/applyEdit` always `applied: false`, `window/showDocument` false, anything else "method not found".

**Bounds.** A message over 8 MiB, or a header over 4 KiB, stops the server and says so. 500 errors a file, 32 files, 4 kB
a message, 16 kB of hover text. A request is given up after 5 seconds. Text is drawn as text: hover goes through
`parseMarkdown`, whose links are actions, and no `command:` link does anything. A position is clamped to the document.

**Four commands.** `lsp_state` (rows for Settings), `lsp_switch`, `lsp_sync` (a file's text with a version, confined as
`fs_read_text`), `lsp_ask` (hover or definition at a line and a column in UTF-16). A definition is a URI from outside:
only `file:`, through `confined_to_project`; one outside the project (a crate's source) is named and not opened. Errors
come on one event, with the version they are about; an answer for an older version is dropped.

**In the editor.** `@codemirror/lint` for the errors, `hoverTooltip` for hover, and a key and a menu row for the
definition. The footer says which server is speaking, and "no server" where none is, never "no errors".

**Tests it needs.** A small program that speaks the protocol over a real pipe: split and joined frames, an oversized one,
a request it must not be granted, a crash, silence; the process group gone after a project change; a denial by Rules
that started nothing; and the two real servers where they are installed, skipped otherwise.
