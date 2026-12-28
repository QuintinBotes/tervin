# Plan: copy files, Tailscale machines, mosh (#1012)

Three boxes, one commit each. Protected surfaces touched: two new IPC commands (`host_copy_plan`,
`tailscale_machines`), one new `SessionKind` that `connection_launch_spec` resolves, and the rules
engine's reading of `mosh`.

## 1. Copy a file or folder

- `session-manager/src/copy.rs` composes `scp -s [-r] <from> <to>` and runs nothing. `-s` names the SFTP
  protocol, so a remote path is no line for the host's shell, and an `scp` too old for it refuses.
- The path on this Mac is absolute (no leading dash, no colon read as a host). A remote path that is
  fetched is a pattern to `scp`, so pattern characters are escaped. The alias is a plain name.
- From a host: one file, into a folder the line makes first (`/bin/mkdir … && scp …`), so a name that is
  taken stops the copy. Never `-r`: names that differ only in capitals would become one file here.
- The press opens a new pane of the login shell with the line as its `pendingCommand`, which is how a saved
  layout's command waits: offered, typed on a press, never sent. No new sender of a Return. No `program`,
  so a restart does not run a copy again.

## 2. Tailscale machines

- `tailscale status --json` and nothing else, on a press, through `tervin_core::binaries` and then the Mac
  app's own path, 5 s and 4 MiB at most. Read into name, address and what Tailscale says of being online.
- Not installed, not running, signed out and unreadable are four sentences, never an empty list.
- Connecting is `SessionKind::Ssh` with the machine's name, checked to be a name or an address.

## 3. mosh

- `NestedKind::Mosh` in the one parser of what a line enters. Options that take values are read; a line whose
  options are not known is a machine without a name, never this Mac.
- No set-up line is offered: mosh redraws a screen and passes no mark on, so it could never be answered.
- Rules: the command after the host is read as one after `ssh` is. `--ssh`, `--client` and `--server` name
  programs Tervin does not read.
- `SessionKind::Mosh`, offered where `mosh` was found and the host is reached directly.
