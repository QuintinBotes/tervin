# Quick terminal placement (#990) and a background image (#995)

Three commands are added to the IPC surface. Nothing in the rules, the ledger, the shell hooks or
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

- `terminal_image_set(path | null)`: the host opens the path the person picked in the dialog, refuses
  anything that is not a regular file of at most 20 MB, reads the first bytes for PNG or JPEG and the
  size in pixels from the header, and copies the bytes to `data_dir()/terminal-image`, owner-only.
  `null` deletes the copy. It answers nothing of the file but a refusal.
- `terminal_image_read()`: takes no path. It answers the copy's bytes, checked again, over the raw
  IPC channel. The page makes a `blob:` of them, which the content policy already allows. The asset
  protocol stays off and no capability changes.
- **A copy, not a path.** A stored path would be a path that `settings.toml`, or anything else that
  writes the row, could point at another file to be read at each launch. A copy also stays when the
  original moves, and macOS does not ask about the Desktop or Documents folder at each launch.
- The page draws the picture once on a canvas of at most 2560 pixels, reads the extremes of each
  channel from those pixels, and draws that canvas behind every pane. So what is measured is what is
  drawn, and an animated file is one still frame.
- The strength is a share of the picture over `--terminal`. Its limit is computed from the extremes.
- `allowTransparency` is set only while a picture is drawn.
