# fix-ledger-5: plan

Protected surface touched: the ledger's seal (which dispatch a Run is claimed under, so which
actor and gate row it seals). No IPC command, schema or rules-engine change. One Codex review of
the built diff (owner's rule of 2026-12-10).

## #666 item 1: approved socket deliveries write outside `in_order`

`ctl/ask.rs` `deliver` now files, writes and settles its dispatch under
`PendingOrigins::in_order`, exactly as `ctl::send_text` does, stamping `at` once it holds the
order. Two approved deliveries of one line to one pane are then filed in their write order.

## #666 item 2: a write that runs as another command leaves a claimable dispatch

`PendingOrigins::reserve` (the ordered half of a claim): the first unreserved dispatch written to
the Block's pane at or before the Block started is the one that pane's shell ran first. If it is
settled (not still being written), does not fit the Block, and the Block's line ends with its
line (words were left at the prompt before it), it is retired. Narrow on purpose: retiring any
mismatch would cost the next dispatch its name whenever an unknown command ran first (a person's
type-ahead, an evicted dispatch); the eviction test holds that.

## #586: a slow socket write

The claim used to wait at most 1 s, on the thread that delivers a pane's Block events, and then
take the dispatch as written: a write that hung longer and then failed put the tool's name on the
person's identical Block. Now the claim is split: `reserve` runs on that thread in Block order and
never waits; `settle` runs on the detached worker that writes the row and waits up to 30 s for
the write to settle. Withdrawn: look again for another that fits, as before. Never settled: the
dispatch is dropped and the Block recorded without it (a lost name, never a guessed one).

## #667 (UI, not protected)

The step runner's wait ignores `unconfirmed`, `unavailable` and `once_only`, which decide nothing
and leave the request pending.

## Review round 1 (review-round1.md), and what was done

One review of the built diff (owner's rule). NO-GO for the ledger changes, GO for #667.

1. P1.1 A person's queued `echo pwd` retires a tool's `pwd` (introduced by the #666 item 2
   retirement): **taken out** (revert of 02bb21ec). Nothing the host sees ties a Block to the
   bytes that started it, so any rule on the Block's text alone can retire the wrong dispatch.
   #666 item 2 stays open. A fix that cannot misfire: the step runner, which already sees the
   unexpected Block (`other`), retires its own dispatch by id over IPC.
2. P1.2 A reserved dispatch evicted and replaced by the next that fits (introduced by the split):
   a settled dispatch is taken out of the queue at reservation; one still being written is
   reserved and never evicted. Test:
   `a_reserved_dispatch_is_the_blocks_however_many_are_filed_before_it_settles`.
3. P1.3 An approved line waiting for the order is sent after its pane moved (the wait is
   introduced): the pane is asked again once the order is held. Test:
   `an_approved_line_waiting_its_turn_is_not_sent_once_the_pane_has_moved`.
4. P1.4 A stale dispatch prevents retirement: moot with item 2 taken out.
5. P2.1 Settling delayed the Block's persistence and announcement: the Block is written first and
   only its Run waits; the bound is 10 s, not 30. A Run whose write is still unsettled at quit is
   lost with its worker, as any unfinished worker's is (pre-existing).
6. P2.2 `send_text` stamped its dispatch before waiting for the order (pre-existing): stamped and
   expected once in order. Test: `a_block_started_while_a_submit_waits_its_turn_is_not_that_submit`.
