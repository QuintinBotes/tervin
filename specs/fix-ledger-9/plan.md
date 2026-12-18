# fix-ledger-9: plan

Protected surface touched: the ledger's claim (which dispatch a Run is claimed under), in
`crates/tervin-app/src/origin.rs`. No IPC, schema or seal change. One Codex review of the built
diff (owner's rule of 2026-12-10).

## #696 (renderer only, not protected)

The step runner held a Block's verdict only for a trigger, and only against `trigger_withheld`.
Now every step's verdict is held until the host answers its write: any failed write ends the run
`not_decided` with the error (the host withdraws a failed write's dispatch too: the bytes did not
go), and the step's timeout and cancel stay live while the answer is outstanding, so an answer
that never comes ends in `timed_out`. A pane with nothing to write to ends it the same way. The
`notRun` report is made once the write is known to have gone and the first Block was another
command, even if the run was cancelled or timed out meanwhile.

## #697

1. **A retired dispatch's late Block.** A retired dispatch A can still have its own Block to come
   after it was taken (by a person's queued identical line), expired, or evicted, and in another
   directory; a later identical dispatch B could then be taken by it. Every retirement is now
   noted (id, pane, line, A's dispatch time) in a list apart from the queue, pruned by age (twice
   the window) and not by count, so neither take, eviction nor other panes' retirements lose it.
   A dispatch of that line to that pane, in any directory, sent inside `CLAIMABLE_FOR_MS` after
   A is retired, at birth or, when A's retirement is learnt later (it is learnt when the judging
   Block finishes), at that moment. A's late Block then takes B `unresolved`; B's own Block then
   finds nothing and is the person's (pre-existing `actor_of(None)`). B's retirement is noted
   too, so the chain carries; a withdrawn write's note is taken back.
   Residual: B sent more than five seconds after A, while A's own line still waits in the pane's
   input, can still be taken by A's Block. Closing that needs knowing when a queued line has run,
   which the host does not.
2. **Another directory.** The host's "first Block after the write" judgement now also retires a
   dispatch whose first Block is its own line in another directory: the gate was asked about the
   first, and that Block may have been the dispatch (then nothing remains to claim) or a person's
   (then the dispatch runs later, ambiguous). Either way it is unresolved, never the tool's name.

Cost: a dispatch sent inside five seconds of an identical one retired in the same pane loses its
name.
