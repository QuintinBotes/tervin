# Give a reattached pane its whole screen (#336)

The owner approved adding libghostty-vt 1.1.0 on 2026-12-24. The research is on the branch
`research-336`, under `specs/336-vt-in-daemon/`.

## What is built

1. `scripts/libghostty-vt.sh` puts the pinned static library under `target/`; `build.rs` links it.
   macOS only: elsewhere a pane is replayed from its bytes, as before.
2. `daemon/vt.rs` declares the C calls by hand and owns the handles. `daemon/screen.rs` keeps one
   terminal per pane and turns it into a replay.
3. `daemon/server.rs` broadcasts a chunk, then feeds it to the pane's terminal, under the pane's
   lock. An attach is sent the screen, the boundary, then any half-written sequence.
4. The byte ring stays. It is what is sent when the model cannot be.

## Protected surfaces this changes

| Surface | Change |
|---|---|
| Daemon protocol | Version 7. `Attach` gains `size`; `Replayed` gains `alternate_screen`. An app and a daemon either side of the change refuse each other at hello. |
| IPC command surface | `pty_attach` gains an optional `size`; `ReplayBoundary` gains `alternate_screen`. No new command. |

Rules, approvals, audit, the ledger, the SQLite schema and the shell hooks are untouched.

## What to review hardest

- `unsafe` in `vt.rs`: argument types against the 1.1.0 headers, and who frees what.
- `server.rs`: nothing live is lost, repeated or held up around an attach; no lock is taken in a new
  order (the pane's lock, then the registry's).
- A replay that says nothing is missing when something is.
