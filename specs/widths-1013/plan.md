# Same character widths in the daemon and the window (#1013)

**Protected surfaces touched**: the IPC command `pty_spawn` (one optional field) and the daemon's
`Spawn` message (the same field). No protocol step.

- `SpawnRequest.graphemes`, `SpawnConfig.graphemes` and `PtyConfig.graphemes`, false when absent.
- `pty.rs` puts `CSI ? 2027 h` ahead of the program's first byte when it is true. The daemon's model
  and the window both follow the mode out of the bytes, so neither is told anything the other is not.
- An older daemon ignores the field and never writes the mode, so the window stays off with it. An
  older app never sends the field. Neither misreads the other, which is why the version stays 8.
- A replay begins with `?2027h` or `l` for how the pane was opened, then for what it is in, and with
  nothing when both are off. The window keeps the first as what RIS goes back to, as the library does.
- The window's widths come from the library, recorded in a table a test holds to it.
- The setting reaches panes opened after it changes. It stays off by default: ARCHITECTURE.md has the
  numbers for zsh, bash and fish.
