# fix-ledger-8: plan

Protected surfaces touched: the ledger's seal (which dispatch a Run is claimed under) and the IPC
command surface (`pty_write_not_run` removed). No schema or rules-engine change. One Codex review
of the built diff (owner's rule of 2026-12-10).

## #689: a workflow can run its next step on the person's command

The step runner took the first `block://finished` after its write as its step's Block. Each
Block's end is announced by a worker of its own, so a person's `pwd` that started after the
step's `echo pwd` (`echo ` left at the prompt) can be announced first, and the run submits its
next step. `block://started` is emitted on the PTY pump, in the shell's order, and before that
Block's end. The runner now notes the first Block to *start* after its write and judges only
that Block's end. A finished Block whose start it did not hear is taken as the first, which is
the old behaviour and cannot happen while starts precede ends.

## #690: names swap after a retired dispatch; the control socket's dispatches are never retired

1. After A is retired (`echo pwd`), a later identical dispatch B's Block takes A's retired place
   (unresolved) and the person's next `pwd` then takes B's name and approval. Whenever a Block
   takes a retired dispatch, every other unreserved dispatch that fits that Block (same pane,
   line, directory, written before it started) is retired too: that Block may have been any of
   theirs, so the next Block to take one of them is as ambiguous. A lost name, never a moved one.
2. The host's "first Block after the write" judgement now covers `Actor::External` dispatches.
   It was scoped to the renderer's writes only to match `pty_write_not_run`.

Cost: in the type-ahead case (A's command queued behind a person's line, then runs), a B of the
same line written before A's Block started loses its name too.

## Not removed: `pty_write_not_run`

Removed in 9369c7cb on the reading that the host repeats it, and restored after review (P1.3):
the runner's write boundary (`submittedAt`, before the IPC) is earlier than the host's (`at`,
under `in_order`), so a Block started between the two (a `read` that swallows the line) is the
runner's evidence and not the host's.
