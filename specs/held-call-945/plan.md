# held-call-945: a held call is not a started one, and a refused MCP call did not succeed (#945, #946)

No live run was made for this branch. The order of Claude Code's lines is taken from the recordings in
`crates/agent-runtime/tests/fixtures/claude-stream/` (2.1.325).

## #945

`Normalizer::ingest_tool_use` says a Bash call was proposed (`enforceable: false`, drawn "observed") and
started as soon as the assistant line names it. The `PreToolUse` hook is asked after that line, and
`can_use_tool` may ask again after the hook let the call go on. Everything after it reads
`command.started` as a fact: `AgentBlocks` opens a running Block, the timeline draws it, a handoff packet
lists it as run.

What Tervin can know of one call, by its `tool_use_id`:

| evidence | said |
|---|---|
| the assistant line | `tool.requested`, as before |
| the hook or `can_use_tool` asked | `command.proposed`, `enforceable: true` |
| still unanswered after `HELD_AFTER` | state `waiting_for_permission`, until it is answered or let go |
| `can_use_tool` answered with allow | `command.started` |
| the hook had no objection, and `can_use_tool` did not follow within `START_GRACE` | `command.started`, dated when the hook answered |
| a result that says it ran, with no start said | `command.started`, then its output and completion |
| a result that says it did not run, with no start said | neither a start, output nor a completion; `tool.completed` and the refusal stand |

- No arbiter: nothing asks Tervin, so the call is said proposed, observed and started at once, as before.
- An arbiter and no hook: only `can_use_tool` can ask, so the grace runs from the assistant line and the
  call stays "observed" unless it asks.
- The hook can reach Tervin before the assistant line is read, so what is known is kept by call id and
  not on the call's own record.
- A call no hook ever asked about is started at its result, or observed when the session ends.
- Each yes has a number, and a start names the yes it waited on, so the wait after the hook's answer cannot
  say the start of a later answer that is still being written. The end of a turn takes back every start not yet
  said; a call that did run is then started by its result.
- The Block, the ledger Run and the audit row are found by call id as before; nothing in their code changes.
  A refused call had no Run and has none; its refusal is still the arbiter's own row.

## #946

`Answer` carries how the call ended beside what is recorded of it. `record` writes it to the existing
`outcome` column: `ok`, `failed` or `refused`. A refusal is `gate: enforced_deny`: Tervin held the call, and
a switch, a limit or the answer to its form stopped it. The reason is in `intent`, where it was. A call that
failed, or was refused with no line of its own, wrote no row, and now writes one. A failure's row leaves out
the error's own words, which can carry what a database held. A switch that cannot be read serves nothing and is
a failure, not a refusal. No schema step, and the seal is untouched.

Unchanged: an unknown tool and a JSON-RPC error write no row.

## Tests

`crates/tervin-app/tests/claude_asks.rs`: the real adapter, the real hook client over its real socket,
the real arbiter and `tests/e2e/fixtures/claude-code.py` over a real pipe. Unit tests beside each change.

## Not changed

Codex (app-server) and Claude Code sessions read from a transcript in a pane say a start as early. Codex sends
`item/started` before its approval request, so it needs the same waiting in another adapter.

## The review

`review-round1.md`, one round. What was done about each finding:

- P1, a question later than `START_GRACE`: known when this was planned and not closed. Nothing in the protocol
  says a call has begun. The changelog now says so.
- P2, a delayed start after the turn ended: fixed, `a_turn_that_ended_is_not_put_back_to_work_by_a_call_that_never_began`.
- P2, the first timer and a second answer: fixed, `the_wait_after_a_first_yes_does_not_say_the_start_of_a_second_one`.
- P2, unreadable switches: fixed, `a_switch_tervin_cannot_read_serves_nothing_and_is_not_recorded_as_a_refusal`.
- P3, error text in a ledger row: fixed in `intent_of`, held by the test of the three outcomes.
- P2, the date of a call a fail-open runtime ran, and P2, two background calls exchanging results: both older
  than this branch, and not changed.
