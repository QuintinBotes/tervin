# The file panel: pictures, PDFs, code at the prompt, Mermaid, saving by itself (#1014)

Checked in the code first: a picture or a PDF is refused as "not UTF-8 text", a code block has no
control, `mermaid` is not a dependency, and the only save is a press. None of the four is there.

A file's contents are untrusted: they can come with a clone.

## Three commands (the protected surface)

| Command | Does |
|---|---|
| `fs_read_picture` | the bytes of one PNG, JPEG, GIF or WebP |
| `fs_pdf_page` | one page of a PDF, drawn as a PNG, with the number of pages in front of it |
| `lsp_format` | the edits an agreed, running language server asks for to format one numbered text |

The two paths go through `confined_to_project`, like `fs_read_text`. `lsp_format` goes through the checks
`lsp_ask` has: agreed, running, and the text numbered `version` is the one the server holds. It starts
nothing. All three answer the window; none writes.

**Pictures.** The name decides which reader is asked, and the bytes whether it is a picture. At most 20 MB and 50 megapixels, from the header, so
a small file cannot make the window allocate gigabytes. The window shows them in an `<img>` from a `blob:`
address, which the content security policy allows today. An SVG is text: it is read by `fs_read_text`, edited
like text, and its preview is an `<img>` too, where no script runs and nothing is fetched. It is never put
in the page.

**PDFs.** A frame would need `frame-src blob:` and would leave links, script and the network to WebKit's PDF
view. Instead macOS draws one page to a picture and the window shows that. No policy changes, and there
is no link to follow. The parser reads a stranger's file, so it is a process of its own: this binary as
`--pdf-page <n>`, under `/usr/bin/sandbox-exec` with no network and no file writes, with the open file as its
standard input. 15 seconds, 64 MB, one page of at most 1600 by 3200 pixels. Where that cannot be done
the panel says so. Annotations, forms and text selection are not there, and the footer says it.

**Formatting.** 5 seconds, then the save goes on without it. The edits are applied through the editor, only on
the very text that was asked about, so the cursor moves with them and one undo takes them back.

## Without a new command

**A code block at the prompt.** `writeToPane`, by a press. Several lines are refused whole and nothing is typed, as
in every picker. Not into a pane that reads without echo, shows a full-screen program or is at no prompt Tervin
can see.

**Mermaid.** `mermaid` 13.0.0, MIT, loaded by `import()` when a block in a document names it. Security
level `stricter`, no HTML labels, colours from the theme's tokens, except where the file styles a node. It draws to a string
without touching the page, and that string is shown as the SVG above is.

**Saving after a pause.** One second after the last change, for the file on screen. Not while a save runs, not over a
file that changed on disk since the edit began, not in a file the host could not open for writing. The base
of each edit is remembered, because an edit kept while the panel was closed can be older than the file it comes
back to. A refused save stops it until a press on Save. The host compares the whole file as for every save.

Both settings are off by default, in Settings and in `settings.toml`.

## Not done

HEIC, AVIF, TIFF and ICO; PDF text, search and links; a picture that changes on disk is read again when it is
opened again.
