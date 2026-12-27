# Plan: a finished command, an image or a file for an agent (#979)

Protected surface touched: the IPC commands. Three commands are added and `agents_overview` gains one field.

## What was there

- `Attachment::Image` and `Attachment::File` in the host, sent by Claude Code and by an ACP agent that says it takes
  images. No way in the window to make an image, and a dropped image became a path in the draft.
- A command and its output behind `@` (#987), and a selection from the pane's menu. No entry on the card.
- A file's path in the draft with `@`. No entry in the file tree.

## In the window only

- The card's menu and the file tree's stage an attachment and show the composer. Nothing is sent by either.
- An image is pasted or dropped into the composer, drawn there with its size, and sent as `Attachment::Image`.
- The composer shows the exact text of a staged command or selection, and says how many values in it look like a key,
  a token or a password. This does not depend on the covering setting: that is about the screen, this about sending.
- An image is held back, with the runtime's own reason, where the agent does not take one.

## `dropped_image(path)`

- The page has no bytes for a dropped file, only its path. This answers the bytes of a PNG or JPEG of 20 MB at most,
  and **only of a path the last drop on that window carried**, which the host hears from the system itself. So it is no
  way for the page to read another picture.

## `pane_image_offer(pane_id, data)`

- Says where the pane's program is. On this Mac: writes the picture to a private folder in this account's temporary
  directory, which macOS empties, and answers its path. The window types that path with no Return.
- On a host over the person's own `ssh`: writes nothing, connects to nothing, and answers a sheet: the alias, what
  `ssh` resolves it to, the host keys, the file's path there, its size and the exact command.
- Refused where the pane is in a container or a pod, where `ssh` was given options or a `user@host` that Tervin would
  have to repeat, and where this Mac knows no key for the host.
- The kind of picture and its size are read from its bytes, never from what the page says of them.

## `pane_image_copy(pane_id, sheet, data)`

- Composes the sheet again from the pane, the ssh config and the bytes, and refuses where it is not the one shown.
- One `ssh <alias> 'sh' '-c' '<script>' ...` on a connection of its own (`OWN_CONNECTION`), the picture on standard
  input. The script creates the file with `set -C`, so a file of that name is never written over, and removes its own
  file where fewer bytes arrived than were shown.
- 20 MB at most and two minutes at most. The name is 128 random bits under `/tmp`, mode 0600.
- No new place in the source that starts `ssh`: it goes through `remote.rs`'s `Ssh`.

## Runtimes

- The local endpoint declared that images are sent and dropped them. It now says it takes none and refuses, as Codex and
  Muse do. An ACP agent that takes none was sent a sentence in the image's place; that is refused before anything is
  sent. No level is raised.

## `agents_overview.image_input`

- Each adapter's declaration, as `model_selection` is, so the composer can say it before a Thread has started.

## Not widened

- What a command printed is still withheld from `tervin ctl` and MCP. Nothing here answers either of them.
