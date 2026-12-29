# Quick terminal placement (#990) and a background image (#995)

Five commands are added to the IPC surface. Nothing in the rules, the ledger, the shell hooks or
the SQLite schema changes.

## #990

- The five choices are one `kv` row, `quickTerminal`, written with `settings_set` and read by the host
  at each press and each loss of focus. `settings.toml` gets a `[quick_terminal]` table. No command
  for them. An absent row, or one that cannot be read, is what Tervin does today.
- `quick::screen_for` and `quick::frame_for` are pure and work in points. The window server's space
  is in points, and each screen's pixels are scaled by its own factor, so a pixel position cannot be
  compared between two screens with different factors.
- `quick_terminal_hold(open)`: the quick page says that a question of its own is on screen. Only the
  quick window may call it. The most a caller can do is keep that window visible.

## #995

- `terminal_image_choose()`: the host opens the dialog, refuses anything that is not a regular file of
  at most 20 MB, a PNG or JPEG by its bytes and at most 50 megapixels by its header, and answers the bytes.
- `terminal_image_keep(keep)`: stores what was chosen in `data_dir()/terminal-image`, owner-only, once the
  page has drawn it. `terminal_image_remove()` deletes it. Both tell the other windows.
- `terminal_image_read()` answers the copy, checked again, over the raw IPC channel. The page makes a
  `blob:` of it, which the content policy already allows.
- None of the four takes a path. The asset protocol stays off and no capability changes.
- **A copy, not a path.** A stored path would be a path that `settings.toml`, or anything else that
  writes the row, could point at another file to be read at each launch. A copy also stays when the
  original moves, and macOS does not ask about the Desktop or Documents folder at each launch.
- The page draws the picture once on a canvas of at most 2560 pixels, reads the extremes of each
  channel from those pixels, and draws that canvas behind every pane. So what is measured is what is
  drawn, and an animated file is one still frame.
- The strength is a share of the picture over `--terminal`. Its limit is computed from the extremes.
- `allowTransparency` is set only while a picture is drawn.
- The limit holds the terminal's two inks at 4.5:1 and each palette colour that clears 3:1 on the plain
  ground at 3:1. `docs/DESIGN.md`, "The one picture", has the numbers.
