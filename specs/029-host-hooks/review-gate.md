# Gate plan for 029's protected changes, for a design and correctness review (T002, T061)

Written 2026-11-16 against `0c4f52c` on `wave-3-host-hooks` (cut from `origin/v3-p4-models`) with
this branch's own commits on top, after the re-plan in `plan.md` ("Re-plan, 2026-11-16") and the
host observations in `research.md` R13. Everything below changes what Tervin's gate answers, what
the approvals path holds, or whom a refusal is credited to, which CLAUDE.md puts behind a written
plan and a recorded review, and spec FR-010 says the same. No code for any item here exists on this
branch. The review answers each numbered decision GO, GO with changes, or NO-GO.

**Amended after round 1, the same day.** Round 1 (`review-round1.md`, run against `2a9c474`) answered
D4, D6 and D8 NO-GO and the other six GO with changes. This revision narrows the plan the way that
record's closing paragraph allows, amends the six, and answers each numbered finding below. The
decision numbers are kept so the record still reads against them: D6 and D8 are now one line each
saying where they went.

## What is already in the tree and not under review

US1's fail-closed half and its hold, reviewed 2026-11-05 (research "Review" section):
`FAIL_CLOSED_SINCE`, `fails_closed`, `onFailure: "block"` on the `PreToolUse` handler, the launched
binary's version probe, `HELD_HOOK_TIMEOUT_SECS = 60` and `hold_budget` (58.5 s from 2.1.295, 3.5 s
before). This branch adds tests and comments for that code and changes none of it.

## Facts the plan rests on

Observed 2026-11-16 on claude 2.1.325, codex 0.169.0 and muse 1.4.20 without a model turn
(research R13), or read in the tree:

- F1. Claude's `onFailure` is "Ignored for async hooks and on Stop, SubagentStop, TaskCompleted and
  TeammateIdle" (the binary's description). A timed-out `UserPromptSubmit` hook under
  `onFailure: "block"` blocked the prompt; the `PreToolUse` case is the same mechanism, unobserved.
- F2. Claude's `PreToolUse` `permissionDecision` is `allow | deny | ask | defer`; `PermissionRequest`'s
  `decision` is `{behavior: allow, …} | {behavior: deny, message?, interrupt?}`.
- F3. Tervin's socket server sends **every** payload to `PermissionArbiter::decide` as a tool call
  (`hooks.rs` `serve_one` → `ArbiterHandler::decide`), whatever its `hook_event_name`. Today only
  `PreToolUse` is registered, so only tool calls arrive.
- F4. `HookGate::confirmed()` becomes true on the first connection of any kind (`start_gate`'s
  accept loop), and it is what upgrades `native_permission_bridge` to `Supported`.
- F5. `RulesEngine::evaluate_with` **registers a pending request** whenever it returns
  `RequireApproval` (`crates/rules-engine/src/policy.rs:619-651`), so `standing_deny` cannot be built
  over `evaluate`.
- F6. `init.plugins` lists four built-in plugins (`path: "builtin"`) in every 2.1.325 session.
- F7. `WorktreeCreate` replaces git; the printed path becomes the session directory; `WorktreeRemove`
  did not fire at the end of a `-p -w` session.
- F8. Codex accepts `-c hooks.<Event>=[…]` as a `sessionFlags` hook, lists it `trustStatus:
  "untrusted"` with a `currentHash`, and offers no app-server method to trust it. (Evidence for the
  follow-up spec now; nothing below rests on it.)
- F9. A user's hook that times out under `onFailure: "block"` produces `hook_response {exit_code: 1,
  outcome: "cancelled"}` and then `system/informational` whose `content` says `timed out; blocking
  because onFailure is "block"`. The normalizer reports the first as a failed hook and keeps the
  second as `runtime.unclassified`.

Added for round 2, each read in the tree or in R13:

- F10. On `Stop` an exit 2 means "show stderr to model and continue conversation", and on
  `SubagentStop` "show stderr to subagent and continue having it run" (the binary's `/hooks` text,
  R13). A stop hook firing is an attempt to stop that another hook can refuse.
- F11. Claude's `PreToolUse` stdin has `tool_use_id` as a required string (2.1.325's schema, R13).
  `PermissionRequest`'s schema has no such field while its help text names one (R13).
- F12. The `can_use_tool` reply waits for a person with no deadline (`claude/mod.rs:1192`), and the
  stdout reader awaits that arbitration inline (`mod.rs:1128`).
- F13. `TervinArbiter::decide` drops `matched_rule` (`crates/tervin-app/src/state.rs:2639`); the hook
  observer labels every denial `Tervin` (`claude/mod.rs:1298`), and the bridge's `tervin_decision`
  does the same (`claude/normalize.rs:1576-1598`).
- F14. An error `tool_result` whose text mentions permission becomes a `ProviderNative` denial
  (`normalize.rs:1300`, `mentions_permission` at `:1689`), which today includes the host's echo of
  Tervin's own "Denied by Tervin Rules" refusal. A `tool_result` with no `is_error` reads as `false`
  (`:1057-1060`).
- F15. `ArbiterHandler::decide` calls its observer before `serve_one` writes the reply
  (`hooks.rs:440-443`, `:548-550`), so anything the observer records exists before the host can act
  on the answer.

## Decision by the coordinating session, 2026-11-16

Recorded as the coordinating session's, which holds this repository's architecture decisions
(CLAUDE.md "Repository-specific agent policy"). Three items leave 029 for a new follow-up spec, the
alternative round 1's closing paragraph offers:

1. **D4's additional `PermissionRequest` failure veto**, that is `onFailure: "block"` on the
   `PermissionRequest` handler (finding 3, R4).
2. **US3, deferring a tool call to the host**: D6's eligibility and the parked-request replay
   (findings 1 and 2, R5).
3. **D8, Codex hooks**: routing, trust, arbitration and attribution (findings 9 and 10).

029 no longer claims any of them. Each is listed with the review's reason under "Deferred to a
follow-up spec" below, and `tasks.md` carries their task ids the same way. None of the remaining
decisions depends on them.

One consequence follows from item 3 and is this revision's, not the coordinating session's, so it is
named for confirmation: **US6's Tervin-authored Muse hook** is the same fixed socket D8 described
(FR-005, data-model E7), and finding 9's questions (whose session identity, who owns the one listener,
how a hook's answer relates to the host's own approvals) apply to `MUSE_SESSION_ID` exactly as to
Codex's `session_id`. US6 moves with D8 rather than staying in 029 on a socket 029 no longer designs.

## The decisions, as amended

**D1. Typed replies, checked and rendered by the client.** The socket reply gains a typed field
`reply`, one of a closed set: `no_objection`, `deny { reason, authority }`,
`permission_deny { message }`, `protocol_error { reason }`. The server sends no bytes meant for the
host. The client renders the host's stdout itself from the variant, and before printing anything it
checks the variant against the event its own stdin names (the client already holds that JSON; it
reads `hook_event_name` from it). The check is one closed table, the matrix in
`contracts/hook-replies.md`:

| Event the client's stdin names | Replies it accepts |
|---|---|
| `PreToolUse` | `no_objection`, `deny`, `protocol_error` |
| `PermissionRequest` | `no_objection`, `permission_deny`, `protocol_error` |
| `SubagentStart`, `SubagentStop`, `Stop`, `TaskCompleted` | `no_objection`, `protocol_error` |

A variant the table does not admit for that event, a kind the client does not know, or a field of the
wrong type is a protocol violation: nothing is printed, and the client gives the event's failure
response from D2 with a `Tervin hook:` line naming the violation. `allow`, `ask`, `defer` and the
legacy `approve` have no variant, so no reply can carry one. The only stdout the client ever renders
is `PermissionRequest`'s `hookSpecificOutput.decision.behavior: "deny"`; every other answer is
nothing on stdout, with a `PreToolUse` refusal given as exit 2 and the reason on stderr.

`tervin_never_returns_allow_so_it_can_only_tighten` becomes a walk over every (event, variant) pair
the table admits: it decodes the rendered stdout as JSON and asserts each decision field present is
`deny`. Decoded values, so an escape such as `"\u0061llow"` is checked as `allow`; and the walk is
over what the client renders, which is the only thing that reaches the host.

The silent variant is `HookDecision::NoObjection`, renamed from `Defer` because the runtime's `defer`
is a real answer (F2); it prints nothing. Round 1 kept both.

**Compatibility, both directions.** A reply with no `reply` field is from an older server (a running
app meeting a binary rebuilt under it). The client reads it as it does today and only for
`PreToolUse`: `exit_code` 2 prints the reason on stderr and exits 2; `exit_code` 0 prints nothing
whatever `decision` holds, because an older server's `"permissionDecision": "defer"` is its internal
word for no objection; anything else, or a legacy reply for any other event, is a protocol violation.
The new server keeps `exit_code` (and the legacy `decision` carrying a deny's reason) in every reply
for an older client, and sets it to 2 only on a payload it read as `PreToolUse` (a deny, or a
protocol error there), so an older client meeting a new event exits 0 or 1 and never prolongs a
`Stop`. An older client meeting a `PermissionRequest` deny exits 0 and prints nothing, and the call
goes on to `can_use_tool`, which still holds it.

**Loud.** The client's violation line carries `HOOK_STDERR_PREFIX`, so the normalizer already knows
the run is Tervin's (`normalize.rs:662-665`). It records Tervin's runs and returns
(`:676-678`); a Tervin run whose stderr carries the violation line is also raised as
`diagnostic.detected` at `Error`, so a server bug is visible beyond the hook list.

This replaces round 1's client check for the token `"allow"` in stdout (finding 4), and it changes
`research.md` R4: the client still does a connect, a write and a read, and now also knows one table.

**D2. Dispatch before arbitration, no empty-event fallback, and an error response per event.**
`serve_one` reads `hook_event_name` and dispatches before anything is asked:

- `PreToolUse`: `tool_name` must be a non-empty string and `tool_input` an object; then the arbiter
  as today. Otherwise `protocol_error`.
- `PermissionRequest`: the same validation, then D3.
- `SubagentStart`, `SubagentStop`, `Stop`: observed (D5), `no_objection`; never the arbiter.
- `TaskCompleted`: `no_objection` until spec 001 gives it something to check.
- Empty or missing name: `protocol_error`; never the arbiter. Round 1's compatibility fallback is
  removed, and the tests that send `{}` send a recorded payload instead (R2).
- Any other name: `no_objection`, plus a `runtime.unclassified` observation that keeps the raw
  payload, so an event Tervin did not register is neither answered nor dropped.

The server's own failures before dispatch (input over `MAX_PAYLOAD_BYTES`, input that is not JSON)
reply `protocol_error` rather than `deny`, and no longer push an action into the denial list.

The failure response is chosen by the client from the event its own stdin names:

| Event | On `protocol_error` or a violation | Why |
|---|---|---|
| `PreToolUse` | exit 2, reason on stderr | A refusal on every runtime, including one below 2.1.295, where exit 1 lets the call run. |
| `PermissionRequest` | exit 1, `Tervin hook:` line | Non-blocking ("show stderr to user only", R13); the call goes on to `can_use_tool`, which still holds it. |
| `SubagentStart`, `SubagentStop`, `Stop`, `TaskCompleted`, empty, unknown | exit 1, `Tervin hook:` line | Never 2: on `Stop` and `SubagentStop` it keeps the model working (F10), on `TaskCompleted` it refuses completion. |
| stdin not JSON, so no event known | exit 1 | Blocks only where `onFailure` is honoured, which is `PreToolUse` from 2.1.295 (D4). |

Transport failures (stdin unreadable, Tervin unreachable, no answer within the timeout, an answer
that is not JSON) keep the reviewed exit 1 on every event (US1, R1): a block on `PreToolUse` under
`onFailure`, non-blocking everywhere else. Only a reply that arrived and was wrong is a protocol
violation.

`HookGate` keeps the set of events that called in with a valid payload, and `confirmed()` means a
valid `PreToolUse` called in (F4), so no other event can upgrade the gate.

**D3. `PermissionRequest` refuses on a deny rule only, opens nothing, and renders the action the
arbiter's way.**

- `RulesEngine::deny_rule_for(action) -> Option<(rule name, reason)>` is step 1 of `evaluate_with`
  (`policy.rs:536-547`) factored out and called by it. It registers no request and posts no banner
  (F5).
- The action string and the `ActionKind` are rendered by one function, factored out of
  `TervinArbiter::decide` (`state.rs:2584-2597`: `shell_command`, else `summarise_tool_input`; the
  kind from the tool name) and called by both `decide` and `standing_deny`. No second summarizer.
- The claim is narrowed: for the same rendered action and the same rule snapshot, `deny_rule_for`
  and `evaluate_with` give the same deny. Across the two events they can differ, and that is correct:
  `PermissionRequest` evaluates the input it receives, which another `PreToolUse` hook may have
  rewritten through `updatedInput`, and the rules can change between the two events. Each route
  answers for the input it was given (R3).
- Nothing keys on a `PermissionRequest` `tool_use_id` until T001b records whether the runtime sends
  one (F11).
- A match replies `permission_deny { message }` and emits `permission.denied { authority:
  TervinPolicy }` naming the rule (D7). Anything else replies `no_objection`, at once, and
  `can_use_tool` holds the call as today. The hook route never holds, so it never races a person:
  with the failure veto deferred, a `PermissionRequest` hook that fails is reported and the request
  goes on to `can_use_tool` (F12).
- **One refusal, one record.** Whether the host still sends `can_use_tool` for a call a
  `PermissionRequest` hook refused is unrecorded (T001b). If it does, the bridge reaches the same rule
  on the same input and writes the `decided denied` audit row and the Ledger's `EnforcedDeny` as it
  does today, and the hook route writes neither. If it does not, the hook route writes exactly those
  two rows and nothing a hold writes. The code is written after the recording, and the test
  (`a_call_refused_on_permission_request_has_one_refusal_record`) asserts one record for one call
  either way. The timeline may still hold one `permission.denied` from each route for the same call;
  they are not joined, because there is no confirmed key to join them on.

**D4. Registration and `onFailure`, narrowed.**

- `REGISTERED_EVENTS` is one `const` read by `hook_settings` and its test: `PreToolUse,
  PermissionRequest, SubagentStart, SubagentStop, Stop, TaskCompleted` (the worktree pair after Q1 and
  Q7).
- The full list is written only when the launched binary reports at least
  `FULL_REGISTRATION_SINCE = 2.1.325`, the one version on which a settings file registering these
  events has been observed accepted (R13: T001a's recorder registered all 33 events in exec form, and
  each fired). Below it the file is today's, `PreToolUse` alone, byte-identical to the reviewed shape
  for that version. `-p` silently discards a settings file that fails validation (R13, `--help`), and
  a discarded file would take the `PreToolUse` gate with it, so a version nobody has observed keeps the
  shape that is known to work (finding 12).
- `onFailure: "block"` goes on the `PreToolUse` handler only, from 2.1.295 as today. Not on
  `PermissionRequest` (deferred). Not on `Stop`, `SubagentStop` or `TaskCompleted`, where the runtime
  ignores it (F1): round 1's "writing it there is harmless" goes with the writing. Not on
  `SubagentStart`, where a block would only show stderr to the user. No sentence, note or doc claims a
  fail-closed hook for any event but `PreToolUse`.
- `matcher: "*"` on `PreToolUse` and `PermissionRequest`; omitted on the other four, which the
  runtime reads without one.

**D5. Subagent and stop events: correlation and completion settled before any conclusion.**

- Hook observations go through the normalizer, which the gate observer shares (round 1's shape), but
  sharing is not deduplication. The normalizer keeps one record per subagent whose state is `started`
  then `finished`, and `finished` is terminal.
- Correlation is exact: one key present in both the hook payload and the stream line, chosen from
  T001b's recording (whether `SubagentStart.agent_id` equals `task_started.tool_use_id`, or which
  field links them). No ordering, timing or `agent_type` heuristic. **If T001b finds no such key, the
  hook route emits no lifecycle event**: `SubagentStart` and `SubagentStop` stay hook-list rows and the
  stream path keeps today's behaviour.
- A start is emitted once, by whichever source with a matched key arrives first (the hook's
  `SubagentStart` or the stream's `task_started`); the other enriches the record and emits nothing.
  Today's `task_started` arm emits a start on every matching line (`normalize.rs:400-423`); it checks
  the record first.
- A finish comes only from a completion signal: `task_notification` with `status: "completed"`
  (today's arm, `normalize.rs:505-571`), or the parent Agent tool's own result for a subagent that
  returned within the turn. `SubagentStop` is an observation that the subagent tried to stop (F10): it
  is stored on the record, with `agent_transcript_path` kept for the finish's raw, and is never
  `subagent.finished` (finding 7).
- Counts from `task_progress` update the record in either arrival order up to the finish. After
  `finished`, later lines for that key emit nothing new.
- A stop or completion whose identity matches no record stays `runtime.unclassified` with its raw.
- `Stop` is treated the same way, by the same fact (F10): the hook firing is recorded as an attempt
  to stop, with its instant and `transcript_path`, and the turn boundary spec 030 reads is the
  `result` line (`normalize.rs:203`, `:1316`), not the `Stop` hook. This extends finding 7 from
  `SubagentStop` to `Stop`; the record did not say it of `Stop`.

**D6. Deferred** to the follow-up spec with US3. See below.

**D7. A denial that did not hold (US4, event half), with its author kept.**

- **Authority survives arbitration.** `ArbiterDecision::Deny` gains `authority: DecisionAuthority`:
  `TervinPolicy` when `evaluate_with` matched a deny rule (its `matched_rule`, today discarded at
  `state.rs:2639`), `Tervin` when a person answered deny or a hold expired unanswered.
  `HookDecision::Deny` carries it to the reply and to `gate_events`, which uses it instead of the
  constant at `mod.rs:1298`; the bridge's `tervin_decision` takes it too. A standing rule's refusal is
  then `TervinPolicy` on `PreToolUse`, on `PermissionRequest` and on `can_use_tool` alike (F13). The
  ACP and Codex adapters match `ArbiterDecision` as well and carry the same field through.
- **Exact correlation.** The gate records each `PreToolUse` refusal under that call's stdin
  `tool_use_id` (F11), with its authority, before the reply is written (F15). A refusal without an
  exact id (a `PermissionRequest` until T001b, a payload that failed validation) is never entered.
- The first `tool_result` carrying that id consumes the entry, once:
  - `is_error: true` is the host's echo of the refusal. No second `permission.denied` is emitted for
    it (today's `ProviderNative` denial at `normalize.rs:1300` is skipped for that id, F14), and the
    original author stands.
  - `is_error: false`, present, means the denial did not hold: `permission.granted { authority:
    ProviderNative, scope: "ran after a refusal by Tervin Rules" }` (or "by the Tervin policy rule
    <name>"). It says the call ran. It names nobody as having let it run: a plugin, a mod's
    `tool.check` and a host rule are all possible and none is observed.
  - `is_error` absent: no conclusion. The result is recorded as today and no overrule is emitted; the
    missing-field default of `false` at `:1057-1060` is not reused for this.
- **The gate sentence.** `permissions()`'s "a refusal stops the action before it runs"
  (`mod.rs:967`) is false once a refusal can be overruled, so it becomes: "a refusal is sent before
  the action runs, and Claude Code honours it unless something it consults after the hook lets the call
  through; Tervin reports any refused call it then sees run." After an overrule has been seen in the
  session it adds "A refusal did not hold in this session: Claude Code ran a call Tervin refused."
  The affected action is drawn as observed, by the `ProviderNative` grant above, not as refused.
- The Ledger row is still Q2 and separately BLOCKED: the refusal row written at decision time
  (`state.rs:2654`) stays as written. The plugin sentence is still Q5 (F6).

**D8. Deferred** to the follow-up spec. See below.

**D9. A hook that blocked by timing out (T061).**

- **The recogniser reads the whole line.** A `system` line with `subtype: "informational"`, `level:
  "warning"` and `prevent_continuation: true`, whose `content` parses in full as two lines and nothing
  more: `<Event> operation blocked by hook:`, with `<Event>` one of the 33 event names R13 lists, then
  `[<command>]: timed out; blocking because onFailure is "block"`. A structural indicator the event
  carries must agree: for `UserPromptSubmit`, `prompt_submit_outcome.no_verdict_kind:
  "hook_timed_out"`. The format is admitted per event only where a line was recorded:
  `UserPromptSubmit` now (R13), `PreToolUse` after T001b records its line. A near miss, an unknown
  event or a different shape stays `runtime.unclassified` with its raw, as today.
- **Nothing is suppressed.** The `cancelled` `hook_response` keeps its diagnostic, which is a true
  report that a hook timed out, and the refusal is added beside it. No attempt is made to tie the
  block to one particular `hook_response`, so with hooks running in parallel one hook's failure
  cannot disappear under another's block (finding 11).
- **Attribution.** The block is the runtime's, enforced through `onFailure`: `permission.denied {
  authority: ProviderNative }`, action `<Event> (a hook timed out)`. The hook is named from the
  bracketed command. When the command carries `HOOK_FLAG` it is Tervin's own hook: "Claude Code
  blocked <Event>: Tervin's hook timed out, and onFailure is \"block\"", never "your hook". Otherwise
  "Claude Code blocked <Event>: your `<command>` hook timed out, and onFailure is \"block\"". Whether
  Claude prints an exec-form hook's `args` inside the brackets is unobserved; T001b's `PreToolUse`
  line settles it before the Tervin branch is relied on.

## Deferred to a follow-up spec

Not numbered yet. Each item leaves 029 whole, with the reason round 1 gave, and with the evidence
already gathered for it.

| Item | Round 1's reason | Leaves 029 with |
|---|---|---|
| D4's `PermissionRequest` failure veto (`onFailure: "block"` on that handler) | Finding 3, R4: a failing hook can refuse while `can_use_tool` still holds the same call with no deadline (F12); the reader awaits arbitration inline and cannot process a cancellation, so the losing approval is never retired, and a later answer is audited for a call already refused. Needs inbound-request cancellation and reconciliation first. | The `onFailure` half of T015 and T020 |
| US3, `defer`: D6's eligibility and the parked-request replay | Findings 1, 2, R5: the outstanding-call count is not batch cardinality (A and B issued together, A completes, the map holds one), so `defer` could be printed where Claude ignores it; and expiry already writes `unanswered` and `EnforcedUnanswered` before a defer would be printed, with no state machine tying approval, session, tool id, input and launch configuration through parking, answer races, exactly-once resume and replay. | T031 to T041, plan Q4, data-model E3's `Deferred` |
| D8, Codex hooks: routing, trust, arbitration, attribution | Findings 9, 10: equality of the app-server's thread id and a hook's `session_id` is unrecorded; listener ownership across app processes and the per-session socket's unconditional unlink; the hook handler hardcodes `claude-code` while Codex approvals use `HumanOnce`; promotion on `hooks/list` trust is configuration, not an observed refusal; the Codex normalizer credits every hook block to the user's configuration. | US5, FR-005, data-model E7, T048 to T052, plan Q6; T047's probe (done) as evidence |
| US6, the Tervin-authored Muse hook (this revision's consequence of D8) | The same fixed socket and the same unspecified routing and arbitration, keyed on `MUSE_SESSION_ID`; the rest of US6 waits on spec 003's adapter. | T054, T055; T053's probe (done) as evidence |

## Round 1 findings and answers

| # | Decision | Answer |
|---|---|---|
| 1 | D6 | Deferred with US3. |
| 2 | D6 | Deferred with US3. |
| 3 | D4 | The failure veto is deferred. `PermissionRequest` carries no `onFailure`, and its hook only ever answers at once (D3), so there is no losing request to retire. |
| 4 | D1 | The byte check is gone. Typed replies, validated against a closed per-event table and rendered by the client after validation; decoded values checked; an older server's `defer` read as silence; the violation response is per event (D2). |
| 5 | D2 | The empty-name fallback is removed and the fixtures updated; tool-event fields validated before arbitration; the server's oversized and unreadable paths reply `protocol_error`, and the client turns that into exit 2 only on `PreToolUse`; an unknown event is silent toward the host and kept as an unclassified observation. |
| 6 | D3 | One renderer and kind selection shared by `decide` and `standing_deny`; "cannot disagree" replaced by agreement for the same action and rule snapshot; no dependence on a `PermissionRequest` `tool_use_id` until T001b. |
| 7 | D5 | `SubagentStop` is an observation, never a finish; a finish comes only from a completion signal; one record per subagent with a terminal state, exact correlation from T001b or no hook-route lifecycle events at all, enrichment in either order, unmatched identities unclassified. Extended to `Stop`. |
| 8 | D7 | Authority carried through `ArbiterDecision::Deny`; the echo of Tervin's refusal no longer becomes a second `ProviderNative` denial; overrule needs an explicit `is_error: false` on the exact id, consumes the entry once, keeps the original author and names no plugin; the gate sentence corrected and the action drawn observed. Q2 stays separately blocked. |
| 9 | D8 | Deferred. |
| 10 | D8 | Deferred. |
| 11 | D9 | No suppression; whole-line recogniser with event and structural checks, admitted per recorded event; a timed-out `--tervin-hook` is Tervin's hook, enforced by Claude, never "your hook"; unknown formats stay unclassified. |
| 12 | D4, all | One matrix, `contracts/hook-replies.md`, read by every changed sentence: fail-closed claimed for `PreToolUse` alone. The minimal registration is kept below 2.1.325, the lowest observed version (D4). `data-model.md` reconciled: E3 (`HoldExpiry`, `Proceeds`) is removed, as the 2026-11-05 review already did in code, and E2's generic `Reply` is replaced by D1's closed set. |
| R1 | D1 | As finding 4. |
| R2 | D2 | As finding 5. |
| R3 | D3 | As finding 6. |
| R4 | D4 | Deferred with the veto. |
| R5 | D6 | Deferred with US3. Round 1's answer (keep `held`, write neither `unanswered` nor an enforced refusal for a parked call) is recorded for the follow-up. |
| R6 | D9 | As finding 11. |

## Questions for the reviewer, round 2

- Q1. D1: does any (event, variant) pair the table admits render stdout that decodes to anything but a
  deny or nothing? Is the legacy read for an older server safe for every event?
- Q2. D2: a protocol violation on `PreToolUse` exits 2 while a transport failure keeps the reviewed
  exit 1. Is that split right on both runtimes?
- Q3. D3: is one refusal record per call, with the writer chosen by T001b's recording, sound, and is
  leaving the two routes' timeline events unjoined right?
- Q4. D4: is `FULL_REGISTRATION_SINCE = 2.1.325` the right floor, given that R13's recorder was not
  Tervin's file?
- Q5. D5: if T001b finds no shared key, the hook route emits no lifecycle event. Is that the right
  fallback, and is the `Stop` extension right?
- Q6. D7: is `Tervin` the right authority for a refusal that is an expired hold, and is the corrected
  gate sentence true on both runtimes?
- Q7. D9: is leaving the `cancelled` diagnostic beside the refusal right?

## Not decided here

Q1 and Q7 (worktree registry and who retires a host-requested worktree), Q2 (the Ledger and an
overruled denial) and Q5 (built-in plugins) are the owner's (`plan.md` Open questions). Q6 (whether
US5 is worth building) went with D8.

## Review

- **Round 1**, 2026-11-16, against `2a9c474`: recorded in `review-round1.md`. D4, D6 and D8 NO-GO;
  D1, D2, D3, D5, D7 and D9 GO with changes; starting code NO-GO until the plan is amended or the
  three items deferred. Answered above.
- **Round 2**: brief `docs/superpowers/plans/2026-11-16-029-review-brief-round2.txt`, against this
  revision. Not yet run.
