# fix-ledger-9: plan

Protected surface touched: the ledger's claim (which dispatch a Run is claimed under), in
`crates/tervin-app/src/origin.rs`. No IPC, schema or seal change. One Codex review of the built
diff (owner's rule of 2026-12-10).

## #696 (renderer only, not protected)

The step runner held a Block's verdict only for a trigger, and only against `trigger_withheld`.
Now every step's verdict is held until the host answers its write: any failed write ends the run
`not_decided` with the error (the host withdraws a failed write's dispatch too: the bytes did not
go), and the step's timeout and cancel stay live while the answer is outstanding, so an answer
that never comes ends in `timed_out`.

## #697

1. **A retired dispatch's late Block.** A retired dispatch A can still have its own Block to come
   after it was taken (by a person's queued identical line), expired, or evicted; a later identical
   dispatch B could then be taken by it. Every retirement is now noted (pane, line, directory,
   A's dispatch time) in a small list apart from the queue, so neither take nor eviction loses it,
   and a dispatch B reaching a pane with a noted retirement of its line inside
   `CLAIMABLE_FOR_MS` before it is retired at birth. A's late Block then takes B unresolved, and
   B's own Block names nobody: a lost name, never a moved one. B's retirement is noted too, so the
   chain carries.
   Residual: B written more than five seconds after A, while A's own line still waits in the
   pane's input, can still be taken by A's Block. Closing that needs knowing when a queued line
   has run, which the host does not.
2. **Another directory.** The host's "first Block after the write" judgement now also retires a
   dispatch whose first Block is its own line in another directory: the gate was asked about the
   first, and that Block may have been the dispatch (then nothing remains to claim) or a person's
   (then the dispatch runs later, ambiguous). Either way it is unresolved, never the tool's name.

Cost: a dispatch sent inside five seconds of an identical one retired in the same pane and
directory loses its name.
