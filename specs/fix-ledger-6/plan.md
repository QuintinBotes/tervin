# fix-ledger-6: plan

Protected surfaces touched: the ledger's seal (which dispatch a Run is claimed under) and the IPC
command surface (one new command, `pty_write_not_run`). No schema or rules-engine change. One
Codex review of the built diff (owner's rule of 2026-12-10).

## #666 item 2: a write the shell ran as another command stays claimable

`echo ` is left at the prompt, so a trigger's or step's approved `pwd` runs as `echo pwd`. The
dispatch for `pwd` fits nothing, stays in the queue, and a person's own `pwd` within five seconds
takes the trigger's name and decision.

fix-ledger-5 retired the dispatch from the Block's text (the Block's line ended with it) and its
review (P1.1) showed that misattributes: nothing the host sees ties a Block to the bytes that
started it.

Instead, the step runner, which waits for the Block its own write produces and already ends the
run as `interrupted` on a Block for another command (`other`), tells the host by id that its
dispatch did not run as itself: `pty_write_not_run(origin)`. The host marks that dispatch
*retired* rather than removing it. A retired dispatch keeps its place in the pane's queue, and the
Block that would have claimed it consumes it and is recorded `unresolved` and `Ungated` (a step's
stays `human`, whose dispatcher is the person either way). So every other Block is claimed exactly
as it would have been without the call; the only change is that one Block loses the retired
dispatch's name and decision. A lost name, never a moved one, whichever of the two cases `other`
was:

- the write ran as `echo pwd`: the person's `pwd` takes the retired entry and is unresolved;
- the write ran later, after someone's command (P1.1's queued `echo pwd`, tools A and B each
  sending `pwd`): A's own `pwd` Block takes A's retired entry and is unresolved; B's is B's.

Unresolved and not `human` (review round 1, P1.1): the consumed Block may be the dispatch's own,
and naming the person for a trigger's command is the wrong name the ledger must not write.

Narrowed: a dispatch filed by the control socket (`Actor::External`) cannot be retired from the
renderer, which did not write it. A retired dispatch expires like any other (window, eviction).
