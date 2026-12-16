# fix-ledger-3: plan

Protected surfaces touched: the ledger's seal (verification), the audit (a new column) and
the SQLite schema in `block-engine`. One Codex review of the built diff (owner's rule of
2026-12-10).

## #646: an edit the reader normalises away

`verify_ledger` reads each row's stored `actor_name`, `exit_code`, `started_at` and
`ended_at` beside the decoded Run, and a row whose stored value is not what `append_run`
would write for the decoded Run is `Broken` at that row (in chain order with what `verify`
checks). The seal format does not change and no schema step is needed, so old ledgers
verify as before (the four fixtures pass). A gate, outcome or actor kind this build cannot
read stays `Unreadable`.

## #303: the host's call id

- `ArbiterRequest.call_id`: the host's id for the call (Claude's hook and `can_use_tool`
  `tool_use_id`, Codex's `itemId`, Muse's `itemId`; ACP passes none here, its terminals
  are recorded as before).
- Audit: `audit.call_id` (an added column, `ADDED` and the batch; index on
  `(thread_id, call_id)`; no version step: an older writer leaves it NULL). The arbiter
  writes it on every row it writes for the call; a person's answer reaches it through the
  hold (`Holds` keeps the call id beside the waiter, `resolve_request` stamps it).
  `Store::gate_of_call(thread, call)`: the newest `decided` row for that call whose word
  is a decision (`held` and `undelivered` are not).
- Events: `CommandStarted`, `CommandOutput` and `CommandCompleted` carry `call_id`;
  `CommandStarted.by_person` returns (Muse's `userShell`); `CommandCompleted.refused`
  marks a result the host reports as a permission refusal (Claude's
  `is_error` + permission text). Emitted by the Claude stream and transcript, Codex and
  Muse's `userShell`.
- `agent_blocks`: a call-keyed command is kept by `(Thread, call id)` so parallel calls
  pair with their own results; its Block id is derived from that key, so a replay of the
  same call is the same Block. A call left open when the Thread ends or goes idle is closed
  Unknown and writes no Run (nothing says it ran).
- `ledger::record_agent_block`: a call-keyed Block writes one Run when the host reported
  its result, unless the host said it was refused, a Run already names that Block
  (replay), or the call's own decision was a denial or went unanswered (the arbiter
  already recorded that call's refusal). Gate: `EnforcedAllow` when its decision allowed
  it, otherwise `Observed` (Tervin saw it and could not have stopped it). Actor: the
  person for `by_person`, else the Thread's agent. A command with no call id writes none.
- An adopted observed session (resumed or after a restart) reads its transcript from the
  end at adoption, so its history is not replayed as new commands.

Not covered: Muse's agent tool calls are not Blocks at all (no `CommandStarted`), so they
get no Run here.

## #306: the origin join

- Item 1 (sealed before the origin exists): `pty_write` promotes a trigger's or step's
  dispatch before the bytes go, as being written (`PendingOrigins::write_in_order`), and
  settles it written or withdrawn after; a claim waits for a dispatch still being written,
  as the socket route's already did (#586).
- Item 2 (claimed out of shell order): both routes file and write under one lock
  (`PendingOrigins::in_order`), so dispatches are filed in the order their bytes reach the
  panes; `handle_block_events` claims as each Block finishes, in its pane's order, and the
  detached worker writes the row with that claim (`ledger::record_claimed_block`).
- Item 3 (an approved trigger has no origin) is not attempted: it needs a parked origin
  registered with the request's publication and settled only by the resolver that took it
  (round 1's third finding on `fix-ledger-recording`).

#307 depends on item 3 and on an unresolved-actor representation; not attempted.

## Review round 1 (review-round1.md), and what was done

1. Claude refusals missed by the text heuristic (introduced): a result is read as not run
   from the host's own evidence (`tool_result_meta.non_execution_kind`, a `reject`
   decision, `toolDenialKind`), or an error with no streams; the permission-text heuristic
   is gone from this path. Test: `a_call_the_host_did_not_run_completes_as_refused`
   (the three captured refusals).
2. A late approval read as the call's allow (introduced): `undelivered` voids the
   `approved` before it in `gate_of_call`, and a hold that stopped waiting drops its call
   id. Test: `a_calls_gate_is_its_own_latest_decision_and_never_another_calls`.
3. Codex `exec` ids reused per process (introduced): scoped by a nonce per process turn.
   Test: `an_exec_items_id_names_one_command_however_many_turns_count_from_item_0`.
4. A replay wrote over a Block's annotations (introduced): a call's Block already written
   is not written again. Test: `a_replayed_call_keeps_what_the_person_gave_its_block`.
5. Codex `userShell` named the agent (introduced): `source` is read. Test:
   `the_persons_own_command_in_codexs_session_is_theirs`.
6. The decision not in the audit when the Run reads it (introduced): a settle that times
   out, or a decision SQLite refused for the call, leaves the call with no Run. Test:
   `a_call_whose_decision_was_not_written_is_known_by_its_id`.
7. A forgotten or first-seen session replayed (introduced): an observed session's
   transcript is read from where it stood when Tervin began following it. Test:
   `a_session_first_seen_part_way_through_reads_only_what_comes_after`.
8. A background Bash sealed at its launch (introduced): not keyed by its call id, so it
   writes no Run. Test: `a_background_call_is_not_keyed_by_its_launch`.
9. The replay check not atomic (introduced): asked inside the append's transaction
   (`Store::append_run_once_for_block`).
10. Observed calls left open (introduced): closed at the turn's end and the pane's exit.
    Test: `a_pane_turn_that_ends_closes_its_open_calls`.
11. A person's denial has no refusal Run (pre-existing): not changed; reported.
12. Legacy unmarked rows and an empty-vs-NULL optional field (pre-existing, seal format):
    not changed; reported on #646.
13. A year-10000 time from an older build (pre-existing): not changed; reported on #646.
