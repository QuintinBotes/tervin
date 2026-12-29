# A tmux connection that stops reading freezes only itself (#998)

`ControlMode::dispatch_all` wrote to tmux's stdin on the caller's thread. A client that stops reading fills
that pipe, and the write then never returns. `pty_write` runs on the window's main thread and holds two locks
that every pane shares, `PendingOrigins::in_order` and `AppState::pane_order`, so one such client stopped them all.

## What is built

1. **One queue, one writer** (`session-manager/src/tmux_control.rs`), as `PtySession::write` has. What waits for
   tmux and the replies still expected are one value behind one lock, so they cannot be in different orders.
   Nothing blocks under it: the writer thread takes one batch out and writes it after it lets go.
2. **Whole or not at all.** A call's commands enter together or are refused together. A paste is one call now, where
   it was one for every 128 bytes.
3. **Two bounds.** Input is refused past 16 MiB of control text, about 5 MB typed. Everything else (sizes,
   questions, detach) has 1 MiB of its own, so a queue full of input does not refuse them, and the
   tabs of a followed session do not fall out of step because of a paste. After input was refused, all input is until
   what waits has gone. A question or a size the queue refuses is sent again a second later.
4. **How it ends.** A failed write stops the client, and the reader then ends the connection and fails every waiting
   reply, as for a client that died. Closing kills the client, which is what ends a write in progress.
   Detach asks tmux first, and stops the client if there is no answer in 5 s. Before, it waited for ever.
5. **Taken back.** A command whose ten seconds run out while it waits in the queue is withdrawn, so that it does not run
   after the person was told it failed.

## The protected surface

No IPC command is added or changed. One refusal is new, `ControlError::NotSent`, and it can come out of `pty_write`,
`pty_resize`, `tmux_cc_open_pane` and `tmux_cc_run`, each through the error they already return. Before, the same
call never returned. From a write or a resize it has the code
`pane_not_sent`, which the window says in a notice (`ui/src/lib/notsent.ts`).

## Who relied on the write having happened

- `write_in_order` marks a dispatch written when the call returns. For a PTY that has meant queued already, and no
  dispatch is written to a tmux pane.
- `detach` returned once the line was in the pipe. It waits for the answer now (4 above).
- `Follow::ask` and `Follow::settle` send from threads of their own so that the reader never waits to write. The threads stay, because one
  that was refused waits and asks again.
- `resize` sends two sizes in a row to make a program draw again. They are one batch now; tmux
  sends the program both when the last equals the first. `kept_shell.rs` holds it.

## After the review (review-round1.md, NO-GO)

Fixed, each a P1 or P2 this change introduced: a Return after a refused paste, and no notice of a refusal; a
command run after its time was over; a size told without its layout; a question lost; a shell left a row short after a
reconnect. Also a detach that tmux refuses, which was there before.

Left as they were before: `%exit` with a stream that stays open releases callers only at their time limit, and
dropping a `TmuxCc` does not end its connections, which the application never does while it runs.

Narrowed and not closed: the one batch being written when the client stops cannot be taken back. A command in it
still runs if the client reads again, as any command already in the pipe always did.
