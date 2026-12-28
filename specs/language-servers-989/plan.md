# Errors, hover and go to definition from an installed language server (#989, last box)

Section 3 of `specs/files-tree-989/plan.md` is the first draft. This replaces it. Checked in the code
first: nothing in the tree speaks the language server protocol, and `CodeEditor.tsx` says so.

## The table

A closed table in `language_server.rs`: the program, its fixed arguments and the suffixes it reads.

| Program | Arguments | Files |
|---|---|---|
| `rust-analyzer` | | `.rs` |
| `typescript-language-server` | `--stdio` | `.ts .mts .cts .tsx .js .mjs .cjs .jsx` |
| `gopls` | | `.go` |
| `pyright-langserver` | `--stdio` | `.py .pyi` |
| `clangd` | | `.c .h .cc .cpp .cxx .hpp .hh .m .mm` |

No setting, no `.tervin/` file and no `settings.toml` line adds one or changes an argument.

## What a person agrees to

A bar in the file panel, under the editor. It is off and starts nothing. Turn on opens the question: the
program's absolute path (and where a link leads), its arguments, the folder, what this program does on its
own, that it can run the project's code and use the network, and that it is given the text of the files
opened here, unsaved edits included. The yes is kept in `kv` under the server and the canonical project
root, holding the path and the arguments. A server starts only while the program found now is that same
path with those arguments; another path asks again. No schema change.

- Found only by `tervin_core::binaries`. Opening a file never starts the login shell, so the answer can be
  "could not check"; Look again is a press and may ask it.
- A program inside the project or a Thread's checkout, or found through a relative PATH entry, is refused.
- `rustup` puts a stand-in for `rust-analyzer` on PATH, and that reads `rust-toolchain.toml`, so the project
  would choose the program. `rustup which`, run outside the project, names the real one; that is what is
  shown and started. `RUSTUP_AUTO_INSTALL=0` for the rest.
- Tervin Rules reads the command line. A deny stops it. A rule that would ask is answered by the yes above.
  Every start is an audit pair, and one that cannot be written starts nothing.

## The host

Threads, as the other long-lived programs have. A process group of its own, PATH from `binaries`.

- **Reader.** Header over 4 KiB, body over 8 MiB, or text that is not the protocol: the server is stopped and
  that is the reason shown.
- **Writer.** A thread of its own behind a queue of 256 messages and 32 MiB. A file's text joins it only while less than
  1 MiB waits; otherwise the newest text is held and sent when the queue is empty. A write that is stuck for
  30 s stops the server. Nothing in the window waits on a pipe.
- **Requests.** 5 s, then `$/cancelRequest` and a sentence. A newer hover cancels the older one. 60 s for the
  first answer.
- **Asked by the server.** `workspace/applyEdit` answers `applied: false`, `window/showDocument`
  `success: false`, configuration nulls, and anything else "method not found". The first two are said on the
  bar. Tervin never sends `workspace/executeCommand` and advertises none of them.
- **Positions** are UTF-16; a server that answers with another encoding is stopped.
- **Versions.** The host numbers every text it hands over, with one count for every window and server. A report
  for another number is dropped, and the
  window draws a report only on the very text it sent. An edit takes the marks off at once. Where the server
  offers `textDocument/diagnostic` it is asked for each text, because some do not repeat an unchanged set.
- **Files.** One per window, 32 per server. One more is refused; nothing is traded for it, or the two windows would
  take it from each other for ever.
- **Stop.** The switch, another project, and quitting. SIGTERM to the group, SIGKILL after 2 s, and then the
  processes it had started in groups of their own, matched by id and start time. A server that ends by itself is said
  and not restarted.

## Commands

| Command | Does |
|---|---|
| `lsp_state` | the bar for one file; starts nothing |
| `lsp_switch` | the person's yes, for exactly the path and arguments shown, or their no |
| `lsp_sync` | a file's text, or that the panel left it; starts an agreed server |
| `lsp_ask` | hover or definition at a line and UTF-16 column of one numbered text |

Each path goes through `confined_to_project` and must also be under the project's own folder. The event
`lsp://changed` carries nothing; the window reads `lsp_state`.

A definition outside the project is named and not opened, which is what `fs_read_text` decides.

## The window

Marks and the hover box are `@codemirror/view`; no new package. `@codemirror/lint` was not needed: the
errors are a list of buttons in the bar, which a keyboard and a screen reader reach. Hover text goes
through `parseMarkdown` and `MarkdownBlocks`: no HTML, no image is fetched, a link is a button. F12 and a
button go to the definition; Describe draws the hover text in the bar without a mouse.

## Left out

Completion, rename, formatting, fixes, a Ledger Run per server, a row in Settings, servers for a Thread's
checkout, and telling a server of changes made outside the panel.

## After the review

`review-round1.md` is the verdict as it came. Each finding rated P1 or P2 was fixed with a test where one can hold it.
Narrowed: a report without a number can still be about any earlier text, and the bar now says that; a signal to a
process outside the group still goes by id a moment after its start time was checked, since macOS has no other way.
Left: the audit helper starts a program when only its second row was written, as it does for sidecars; a definition in
a Thread's checkout opens, as the file editor opens it.

## Tests

`tests/language_server.rs`: a server that is a real process over a real pipe, in modes (split and joined
frames, an oversized one, silence, a stopped reader, a late report, a refused request, a child in a group
of its own), and each real server of the table that is installed.
