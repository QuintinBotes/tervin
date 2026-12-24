# fix-sockdir-e2e: plan for #407 (socket directory lifecycle)

Protected surface touched: `CtlServer::start`, reached by the IPC command `ctl_set`
through `ctl::apply`, now runs the socket directory's symlink refusal itself (it used to
run once at startup in `ensure_dirs`). No other IPC command, hook, schema or policy
changes.

## Problem

`paths::ensure_dirs` (run by every `AppState::new`) creates `paths::socket_dir()`. Under a
home deep enough that `run/` cannot hold a socket path, that is `$TMPDIR/tervin-<hash>`,
and nothing removes it: one directory per throwaway HOME, ~139 per `cargo test`.

## Change (round 3, after review-round1.md and review-round2.md)

1. `paths::is_private_dir(dir)`: owned by this euid and not group- or other-writable.
   True for macOS's per-account `TMPDIR`; false for Linux's shared sticky `/tmp`.
2. `paths::ensure_dirs` makes `runtime_dir` as before. The socket directory:
   - absent (`NotFound` only) and the temp directory is private: not made here;
   - otherwise (present, any other lookup error, or a shared temp directory): made and
     vetted with `create_socket_dir` exactly as the base did (0700, symlink refused,
     EPERM on another account's). So on a shared `/tmp` the fallback is still reserved at
     startup and kept (round 2, P1-1), a present directory is still vetted before a client
     trusts it, and a lookup error is no longer read as absence (round 2, P2).
3. `paths::create_socket_dir(dir)`: the old `ensure_socket_dir_for` body. Called just
   before a bind: `CtlServer::start` and `tervin daemon start` on `paths::socket_dir()`
   (the managed directory only).
4. `paths::release_socket_dir(dir)`: only when the temp directory is private, and only
   when `dir` is this data directory's `socket_dir()` and not `run/`; then `remove_dir`,
   which refuses a non-empty directory (a live socket, a daemon lock file). In a private
   temp directory no other account can take the name once it is given up, so a
   same-account binder racing the removal fails its bind loudly rather than binding
   somewhere foreign (round 2, P1-2). On a shared `/tmp` nothing is released.
5. `CtlServer` records its socket's (dev, inode) at bind and its drop unlinks the path
   only if it is still that file, so a quit (or a toggle-off) of an older instance no
   longer removes a newer instance's live `ctl.sock` (round 2, P2). It then releases the
   directory. A failed bind also releases it.
6. `RunEvent::Exit` drops the control server, so a normal quit removes the socket and the
   fallback directory. The stored setting is not touched.

Withdrawn after round 1: the connect probe in `CtlServer::start` that refused a second
server. It added a refusal to `ctl_set` with problems of its own (round 1, P1-2, P2
probe, P2 wording). `CtlServer::start` still unlinks whatever is at `ctl.sock` before
binding, as before this branch; that is reported for a separate issue.

The daemon's lock file is never unlinked (by design), so a fallback directory a daemon
has run in persists; `daemon_lifecycle.rs` removes its own.

## Known limits

- A starter that has created the directory but not yet bound can lose a race with another
  owner's `remove_dir` of the then-empty directory; its bind fails and the start reports
  an error. `remove_dir` never removes a live socket.
- Pre-existing and unchanged: a second Tervin on the same profile unlinks the first one's
  live `ctl.sock` when it starts serving.

## Tests

- `external_control.rs::the_fallback_socket_directory_lives_only_while_a_socket_is_in_it`
  (no directory after `AppState::new`; a second socket in it keeps it; the last stop
  removes it). Points `TMPDIR` at a private tempdir and clears `XDG_DATA_HOME` /
  `XDG_CONFIG_HOME`, restoring all three on drop, so it holds on Linux too.
- `paths.rs::a_temp_directory_others_can_write_to_is_not_private`.
- `paths.rs::releasing_a_socket_dir_removes_only_an_empty_fallback` (`run/` of a data
  directory under `/tmp` short enough for it, and an unrelated directory, are kept; a fallback with a lock file in it is kept; an empty one
  is removed).

## Outcome

Round 3 was still NO-GO (review-round3.md), so the change was taken out of the branch and
the standing findings were posted on #407. Nothing under `crates/` changes on this branch.
What stands in the way is the directory's reservation: the base makes the fallback at
startup and never gives the name up, which is what lets clients (`tervin ctl`, `daemon
stop`, the desktop's daemon connect) trust it without checking. Creating it only at bind
and removing it at exit gives the name up, and the private-parent test that limits that
to macOS's per-account `TMPDIR` misses ACL grants. A fix that holds probably needs the
clients to vet the directory themselves, or the fallback under a parent Tervin owns.
