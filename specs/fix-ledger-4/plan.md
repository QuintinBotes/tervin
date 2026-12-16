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
