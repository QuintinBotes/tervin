# fix-ledger-4: plan

Protected surfaces touched: the rules engine's approvals (`resolve_request`), the audit (which
row a Run's gate points at), the ledger's seal (a new actor word) and the IPC surface
(`rules_resolve`'s answer gains a field). One Codex review of the built diff (owner's rule of
2026-12-10).

## #306 item 3: an approved trigger or step has no origin

- `evaluate_action` asks a trigger's or step's line through `RulesEngine::evaluate_waiting`
  (the same decision as `evaluate`: same rating, same answering), whose `before_held` runs
  before the request enters the pending set. It **parks** the request there
  (`PendingOrigins::park`: request id, actor, command as written, cwd). So a request no
  resolver can see has no parked entry, and every one a resolver can see has one.
- `resolve_request`: only the resolver whose `resolve_held` consumed the request (`Approved`,
  `Denied`, `ReEvaluate`) takes its parked entry (`PendingOrigins::unpark`); `Unknown` and
  `Refused` touch nothing. On `approved` (recorded and heard), the entry becomes a gated origin
  carrying the approval row's id (`Rows::record` now returns it), stamped after the row and
  before the answer is returned; its id goes back as `origin` in the answer. A denial or an edit
  drops the entry.
- The answer's `origin` reaches the step runner the way `command` already does
  (`lastApprovalAnswer`, the `rules://resolved` payloads), and `passGate` hands it to
  `pty_write` as it does an allow's. An approval nobody submits is never written, so it is never
  claimable (the id rule of #496).
- Parked entries live apart from the origin queue, so they cannot evict a live dispatch, and
  are bounded the same way (oldest dropped: a lost name, never an invented one). A request that
  leaves the pending set some other way leaves its entry until evicted; it is never claimable.

## #307: a Thread-tagged pane's Block

- `PendingOrigins::claim` no longer refuses a Block with a Thread: the Blocks with a Thread that
  reach the claim are a pane's (`handle_block_events`); a managed agent's go through
  `record_agent_block`, which does not claim.
- A pane Block's actor: the claimed dispatch's; else `Actor::Human` for an untagged pane (the
  standing decision); else, for a Thread-tagged pane, the new `Actor::Unresolved` (kind word
  `unresolved`, no name). Nothing in the record says whether the person or the Thread's agent
  typed it, so it names neither. Readers draw it as not known, and neither "You" nor "Not you"
  keeps it.
- What made #307's round-2 P1s stand: a missed claim named the person (now: unresolved), and a
  socket origin published after its Block (fixed by fix-ledger-3, item 1) or the millisecond
  rounding in `fits` (fixed, full precision).

## Review round 1 (review-round1.md), and what was done

One review of the built diff (owner's rule). NO-GO for #306 item 3 and #307, GO for #297.

1. P1.1 A Block started before the approved write claims it (introduced for approvals): promotion
   in `write_in_order` restamps the dispatch at the write. Test:
   `a_command_started_before_the_write_is_not_the_dispatch_however_early_its_gate`.
2. P1.2 Queue order is gate order, not write order (introduced for approvals): promotion moves the
   dispatch to the back. Test: `dispatches_are_claimed_in_the_order_they_were_written_not_gated`.
   Its second half, `ctl/ask.rs`'s approved socket delivery writing outside `in_order`, is
   pre-existing and not changed.
3. P1.3 A write that runs as a different command leaves a claimable dispatch (pre-existing for
   every allow; approvals now take the same path, which is what #306 asks for): not changed.
4. P1.4 The 33rd parked request evicts a still-held one (introduced): parked entries are dropped
   only once the engine no longer holds the request and a minute has passed
   (`RulesEngine::is_pending`). Test:
   `a_request_still_held_keeps_its_parked_dispatch_however_many_follow_it`.
5. P1.5 A NUL in a dispatcher's name loses the Run (pre-existing, newly reachable): `named`
   replaces it. Test: `a_name_carrying_a_nul_is_still_one_a_row_can_hold`.
6. P2.1 `unconfirmed` ends a step runner's wait (pre-existing, UI): not changed.
7. P2.2 The unresolved actor's sentence named only the person or the agent (introduced): neutral
   wording in the Ledger, Runs and the Thread button.
8. P3: the architecture paragraph updated; the ctl reply's added `origin: null` left as is.
