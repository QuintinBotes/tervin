# 022 T031 and T026: circuit-breaker in the merge queue and on a refusal's row

Issue #117. Protected because T031 changes what `merge_queue_list` and `circuit_breaker_session`
answer, and T026 changes what `ledger_recent` answers and the id a sealed refusal is given. No
schema changes, no new command, no change to the rules, the seal or the audit's rows.

## T031: the merge queue asks `cb check-stop`

- **When.** In `prepare`, after the approval still stands and the worktree is clean, and before the
  rebase and the squash. circuit-breaker measures a verification against the tree, so asked after a
  rebase it would call every one stale, and the tree a person approved is the one the session is
  about. A project's own checks still run on the rebased commit.
- **What stops.** Only exit 2, `unsupported`. The step stops before git is written, naming
  circuit-breaker. Exit 3, an honest unknown, a session that could not be read and a `cb` that is
  missing stop nothing: the row says which it was. 022 says so ("only `unsupported` sets the queue
  stopped"), and a check that was never made must not read as one that failed.
- **It can only be stricter.** No answer of `cb` skips a check, a gate, or a question. No session
  file means no process.
- **The message** given to `cb` is the last thing the Task's Thread said, from the event store. With
  none, `cb` is asked without one and the words say no report was read.
- **One copy of the words.** The sentence for each exit moves from `useBreaker.ts` to
  `circuit_breaker.rs`, which both readers draw. The session's answer gains `words`.
- **Where it is kept.** In memory, by Task, beside the step that asked. A restart forgets it, and the
  reason of a row that stopped is on the board already. A column on `merge_queue` would keep it for
  longer than the tree it was about.

## T026: a refusal's row says who refused and why

A refusal writes two rows: an audit row, with the authority and the first line of the reason, and a
sealed Run, with neither. Nothing joins them but the time. The options:

1. A `reason` column on `runs`. It is sealed, so the seal's field list, the mark and the schema
   version all change.
2. An audit id column on `runs`, unsealed: anything could re-point a sealed row's reason unseen.
3. A `run_id` column on `audit`, written before the Run exists.
4. **The Run's own id is made from the audit row's**: `refused-<audit id>`. The id is inside the seal
   already, a merge's Run does the same with `merge-<commit>`, and no column is added.

Built: 4. The recorder writes both rows on one thread in order, so the audit id is known when the Run
is written, also where the Run waits for the adapter to report the refusal passed on. Where the audit
row could not be written, the Run keeps an id of its own and shows no reason.

`ledger_recent` answers each row as it did, plus `refusal: { by, detail }` where the id names an audit
row that is a denial. The audit is not sealed, and the row's words say the text is from the audit
log. Rows written before this, and a person's denial, have none and draw as they did.

The row draws `circuit-breaker: <what it said>`, and circuit-breaker's sentence names its state in
most cases. The state is not parsed out: a sentence with none shows none. Where Tervin refused
because `cb` gave no answer, the authority is `tervin` and the row says Tervin.

T026 also asks for `<Runtime> on <host>`. The runtime is in the Who column, and no Run records a
host, so neither is added.

## Tests

- `crates/tervin-app/tests/merge_queue.rs`, a stand-in `cb` run as a process:
  `an_unsupported_session_stops_the_queue_and_nothing_is_merged`,
  `an_honest_unknown_is_shown_and_neither_stops_the_queue_nor_skips_a_check`,
  `an_answer_about_one_approval_is_not_shown_on_the_next`,
  `a_commit_made_while_circuit_breaker_was_asked_is_not_merged`,
  `a_session_is_read_where_the_agent_works_and_never_from_above_its_checkout`,
  `circuit_breaker_is_given_the_agents_own_last_words_and_not_a_subagents`,
  `a_session_that_could_not_be_read_is_said_and_does_not_stop_the_queue`.
- `a_cb_refusals_run_names_the_audit_row_that_says_who_refused` in `state.rs`, over the real `cb`.
- `a_refusal_whose_reason_cannot_be_read_is_still_a_row_and_gives_none` in `ledger.rs`.
- `a_cb_refusal_row_names_circuit_breaker_and_its_state` in `ui/src/surfaces/ledger/`.

## After the review

`review-round1.md` was NO-GO on what this plan first built. What was done for each finding:

1. **Fixed.** `cb` is asked between two checks of the approval, and the rebase is refused where the
   branch is not at the commit the approval is of. The older, shorter race is closed with it.
2. **Fixed.** An answer is kept with the time its step started and drawn on that step's row only.
3. **Fixed.** Exit 2 with nothing on stdout is still `unsupported`, with stderr or a plain sentence.
4. **Fixed.** The session is read where the agent was started, as Review reads it, and never from above
   the Task's checkout. Git's repository variables are taken out of `cb`'s environment.
5. **Kept, and written down.** Putting back what an interrupted step squashed restores the commits the
   approval is of, which is the tree `cb` has to be asked about. The interrupted case is now tested.
6. **Fixed.** `cb` runs without the verdict lock.
7. **Fixed.** `Store::newest_report` skips reasoning and a subagent's words, and so does `lastMessage`,
   which Review's reading and an Agents row share.
8. **Fixed.** A reason that is not text is skipped, and an audit log that cannot be read is logged and
   costs the page its reasons, not its rows.
9. **Fixed**, except the retry after a raised limit, which has no test of its own here.
10. **Fixed** in both documents and above.
