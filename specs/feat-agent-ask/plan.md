# feat-agent-ask: a command from outside that needs approval is put to the person (#555)

Protected surfaces touched: the rules engine's approvals and audit (as a caller: no change in
`rules-engine`), the agent boundary (the control socket), and the window's approval sheet.

## What changes

`ctl send-text --submit` used to answer a `RequireApproval` with a refusal. Now:

1. `ctl::ask::evaluate` calls `RulesEngine::evaluate_waiting` with `Answering::Policy`. Its
   `before_held` marks the request `once_only` with `available_scopes = [Once]`, sets
   `holds_until` to now + ten minutes, adds a reason naming the pane (and the typed words when an
   alias changed the line), registers a `Holds` waiter with that deadline, and writes the
   `requested` (external actor) and `decided held` audit rows, all before the request is pending.
2. `ctl::ask::put_to_person` records the request in a per-server `Asks` table (at most eight
   waiting), tells the window (`ctl://requests`, plus the approval banner), spawns a waiter on the
   socket's runtime (time enabled), and answers `{ok, held, request_id, state: waiting,
   expires_at}` at once.
3. The waiter: an approval (from `commands::resolve_request`, so only the window, the banner or the
   menu bar, all of which take Touch ID where it is on) re-checks the pane is open and echoing and
   writes kill-line + the text + Return, as an allowed submit does, then a `decided allowed` row
   whose id goes to `origins` so the Ledger names the gate. A denial records the reason. The
   deadline (or an approval `Holds::release` drops as late) refuses the request through
   `resolve_request` with "expired"; when it was already answered too late, a `decided expired` row
   says nothing was sent.
4. Dropping the `CtlServer` (Bridge switch off, or quit) withdraws every waiting request through
   `resolve_request` with "withdrawn" before the runtime stops.
5. New verb `request-status <request-id>`: waiting / allowed (+ `sent`) / denied / expired /
   withdrawn, only for ids this server handed out; anything else is "No request … was asked".
6. The sheet: "Who asked" shows `external tool “name”` with the name drawn through `Literal` and a
   line saying the name is the tool's own claim; a line with any invisible character is written out
   again below the box; reasons are drawn through `Runs`; the once-only sentence is the outside one.

## Invariants and their tests (`crates/tervin-app/tests/external_control.rs` unless named)

- Nobody outside the window grants: `nobody_outside_the_window_can_grant_a_command_put_to_the_person`
- What runs is what was shown, invisibles written out:
  `a_submit_that_needs_approval_is_put_to_the_person_and_runs_as_shown_once_approved`,
  `ui/src/components/approval.external.dom.test.tsx`
- Expiry: `a_command_nobody_answers_expires_and_runs_nothing`
- Withdrawal: `switching_external_control_off_withdraws_what_is_waiting`
- Audit of request and answer: the first test asserts the four rows in order
- Denied or expired runs nothing: `a_denied_command_runs_nothing_and_the_caller_learns_who_refused`,
  the expiry and withdrawal tests
- The id is unguessable and says nothing: `the_request_id_is_random_and_says_nothing_about_the_request`
- CLI: `tervin_ctl_hands_back_a_request_id_and_request_status_reports_the_answer`

## Differences from docs/AGENTS.md's sketch

The request is the command itself, not a separate "takeover" action, and the caller polls
`request-status` rather than reading the Ledger. No blocking wait verb.

## #201

Not the same path. See the hand-back.
