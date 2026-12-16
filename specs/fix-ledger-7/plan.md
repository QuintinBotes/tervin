# fix-ledger-7: plan

Protected surface touched: the ledger's seal (which dispatch a Run is claimed under). No schema,
rules-engine or IPC change. One Codex review of the built diff (owner's rule of 2026-12-10).

## #679: the retirement of a dispatch can arrive after a person's command took it

fix-ledger-6 has the step runner retire its own dispatch over `pty_write_not_run` when the first
Block after its write is another command (`echo ` left at the prompt, so `pwd` ran as
`echo pwd`). The runner hears of that Block only after its row is written, on a worker of its
own, while dispatches are reserved on the PTY pump as Blocks finish. A slow worker for
`echo pwd` lets the person's `pwd` reserve the trigger's dispatch first (fix-ledger-6 review, P1.2).

The proposed direction was to hold a pane's claims until its runner reports, with a bound.
Smaller, and with nothing waiting at all: the runner's rule needs nothing the host does not
already have at the claim boundary. A dispatch knows its pane and when its write began, and
the pump sees each Block of that pane finish in the shell's order. So `reserve` applies the
runner's rule itself, in that order: if the first Block that started on a dispatch's pane after
its write is another command, it retires that dispatch (later Blocks do not: the runner's wait
ended at the first), in its place, exactly as
`pty_write_not_run` does. The person's `pwd`, reserved after `echo pwd` finished, takes the
retired entry and is `unresolved` with no approval.

Same scope as `not_run`: dispatches the renderer wrote (triggers, approvals, steps), not those
the control socket filed. `pty_write_not_run` stays; it now only repeats what the host did.

What it costs, as the runner's report does: a dispatch whose write is followed by another
command before its own (a person's queued type-ahead) is unresolved rather than named; a lost
name, never a moved one.

Where the host still differs from the runner: a run cancelled, timed out or with its pane lost
after its write stops listening, and the host still retires on that first Block. The cost is a
lost name in a type-ahead case, never a moved one.
