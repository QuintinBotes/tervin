# Plan: a menu on a finished command (#969), and its one new IPC command

Everything in #969 and #970 is drawn from what the window already has, except one box: "Save the
command and its output to a file you choose". Nothing existing can write that file.
`fs_write_text` creates nothing and stays inside the project, and `workflow_export` and
`notebook_export` write only a document `.tervin/` holds.

## The command

`block_export(block_id, destination) -> Export`

- **The contents are never the caller's.** The window names a Block and a place. The host reads the
  command and the stored output and composes the file: `$ <command>`, then the output with its
  escape sequences off, by the routine `block_output` already uses. This is the bound
  `write_export` argues for the other two.
- **The destination** is what the save dialog returned, and goes through `write_export` unchanged:
  absolute, not a directory, no directory created, the system's own words on a refusal.
- **It never writes less than it says.** A spill file that is gone is an error:
  `read_full_output` would answer with the first lines only. Output cut at the capture limit,
  or stored in part, is written with a last line that says there may be more, because the file
  outlives the window. A command still
  running has no stored output yet and is refused.
- No schema change and no new grant: `dialog:allow-save` is held already. The quick window holds no
  dialog grant, so its cards do not offer Save.

## Nothing here sends a Return

"Put back at the prompt" and "with sudo" go through `writeToPane`, which refuses a line break or a
control character whole and appends nothing. This replaces FR-012 of spec 049 ("nothing on a card
writes to a pane"), at the owner's request in #969.

`sudo` is offered only for one simple command. Text holding any of `| & ; < > ( )`, a backtick or a
line break is not offered it, quoted or not, and that is a test on characters and not a parse. The
rest is the host's reading (`command_inspect`): one command, no leading variable, no alias, no
shell function, no global alias, an alias table that was read. A shell builtin or keyword is not
offered it either, because `sudo` starts programs.

## Filtering (#970)

A view of the stored output, drawn in the card. It writes nothing and calls no new command. A
person's regular expression runs in a Web Worker that is ended after two seconds.
