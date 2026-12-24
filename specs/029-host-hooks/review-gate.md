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

**Amended after round 2, the same day.** Round 2 (`review-round2.md`, run against `6a1c5d0`) answered
D1, D5 and D9 GO, D2 and D4 GO with changes, and D3 and D7 NO-GO. This revision narrows the plan the
way that record's closing paragraph allows: `PermissionRequest` becomes observational (D3, rewritten),
D7 leaves 029 whole, D2 and D4 are amended, and "Round 2 findings and answers" below answers each
numbered finding. D1, D5 and D9 change only where a deferral removes what they carried.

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

Added for round 3:

- F16. The runtime echoes a hook's command line in `hook_response` only when the hook blocked
  (`normalize.rs:657-661`), so a Tervin run that answered with silence carries neither `HOOK_FLAG`
  nor `HOOK_STDERR_PREFIX` and is recorded with `is_tervin: false` (`:662-665`). Round 2's finding 5
  input, a silent `Stop`, is such a run. `HookRuns` counts these under "{n} of your hooks ran"
  (`ThreadPanel.tsx:2928`, `strings.ts:1084`), today for every silent `PreToolUse` run.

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

## Decisions by the coordinating session after round 2, 2026-11-16

Recorded as the coordinating session's, which holds this repository's architecture decisions:

1. **D3: the `PermissionRequest` hook is observational until the follow-up spec.** Tervin records
   what the hook saw and never answers it with a veto, so no hook refusal can race an outstanding
   bridge approval. Round 2's closing paragraph offered exactly this. `PreToolUse` keeps Tervin's
   `deny`: never `allow`, never `defer`. The `PermissionRequest` veto and the choice of which route
   writes the refusal record go to the follow-up spec with round 2's reason (finding 1).
2. **D7 is deferred to the follow-up spec**: detecting a Tervin denial the host did not hold, and
   reconciling the host's echoes of a refusal, with round 2's findings 2 to 4 as the reason. Kept from
   D7: only what stands alone and was not faulted, and arbitration authority (`TervinPolicy` against
   `Tervin`) only if something else in 029 needs it. The gate sentence and every UI claim that
   depended on D7 are removed.
3. **D2: the panel reads the server's validated fired-event evidence**, not E4's `HookRun.is_tervin`
   (round 2 finding 5). E4 and the tests are amended.
4. **D4: the sentence claiming every registered event fired is corrected** to what R13 observed
   (round 2 finding 6).

Three consequences follow from these and are this revision's, named for confirmation:

- **D1 narrows.** `permission_deny` was produced only by D3's veto, and `deny`'s `authority` was read
  only by D7, so both leave the closed set. The client then renders no stdout on any event.
- **Arbitration authority goes with D7, and so nothing of D7 stays.** Authority stands alone and
  round 2 faulted it only for the missing rule name (finding 7), but no remaining decision reads it
  (the arbitration-authority row under "Deferred" says where each would have). D7's other parts were
  each faulted or exist only to serve the reconciliation.
- **US4's Ledger half follows D7.** T044 to T046 and SC-007 record an overruled refusal, which 029 no
  longer detects; Q2 stays the owner's and is asked in the follow-up spec.

## The decisions, as amended

**D1. Typed replies, checked and rendered by the client.** The socket reply gains a typed field
`reply`, one of a closed set: `no_objection`, `deny { reason }`, `protocol_error { reason }`. Round
2's set had two more members, and each left with the decision that used it: `permission_deny`, which
only D3's veto produced, and `deny`'s `authority`, which only D7 read (both now under "Deferred").
The server sends no bytes meant for the host. The client renders what the host sees itself from the
variant, and before rendering anything it checks the variant against the event its own stdin names
(the client already holds that JSON; it reads `hook_event_name` from it). The check is one closed table, the matrix in
`contracts/hook-replies.md`:

| Event the client's stdin names | Replies it accepts |
|---|---|
| `PreToolUse` | `no_objection`, `deny`, `protocol_error` |
| `PermissionRequest`, `SubagentStart`, `SubagentStop`, `Stop`, `TaskCompleted` | `no_objection`, `protocol_error` |

A variant the table does not admit for that event, a kind the client does not know, or a field of the
wrong type is a protocol violation: nothing is printed, and the client gives the event's failure
response from D2 with a `Tervin hook:` line naming the violation. `allow`, `ask`, `defer` and the
legacy `approve` have no variant, so no reply can carry one. The client renders no stdout on any
event: every answer is nothing on stdout, and a `PreToolUse` refusal is exit 2 with the reason on
stderr.

`tervin_never_returns_allow_so_it_can_only_tighten` becomes a walk over every (event, variant) pair
the table admits, and over the older server's replies the client still reads, asserting that the
client's stdout is empty for each whatever the server sent beside the variant. Round 2's form of the
walk decoded the stdout and checked each decision field, so an escape such as `"\u0061llow"` was
checked as `allow`; with nothing rendered, emptiness is the stronger check, and a legacy `decision`
holding that escape is among the replies walked. The walk is over what the client prints, which is the only thing that reaches the host.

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
`Stop`.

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
- `PermissionRequest`: the same validation, then D3: the fired set and `no_objection`; never the
  arbiter.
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

**Amended after round 2 (finding 5): the fired set is the panel's evidence, and the only one.** A
name enters it only if it is in `REGISTERED_EVENTS` and its payload passed the validation above; an
empty name, an unknown name and a payload that failed validation never do. `session_metadata()`
(`mod.rs:924`) reads the set at the moment it reads `hook_runs` and writes `tervin_hook_events` as
one list of `{ event, fired }`, one entry per event registered for this launch (data-model E4), and
the panel draws "fired" from that flag and nothing else. `HookRun.is_tervin` is not evidence that
Tervin was consulted: a Tervin run that answered with silence carries no marker (F16), so round 2's
silent `Stop` would have read as unconsulted.

The same fact touches a second reader, which no decision here changes and which is named for the
review: `HookRuns` counts a silent Tervin run under "{n} of your hooks ran" (F16). It does that today
for every silent `PreToolUse` run, and the five events 029 registers add to the count. The stream
cannot tell a silent Tervin run from a silent user hook on the same event, so the fix is a wording
or a counting decision rather than a lookup.

**D3. `PermissionRequest` is observed and never answered with a veto, until the follow-up spec.**
Rewritten after round 2 by the coordinating session's decision, taking the alternative that round's
closing paragraph offered. The earlier D3 was round 2's NO-GO; the deny-rule factoring that round
found correct (round 1 finding 6, CLOSED) goes to the follow-up spec intact.

- **Why.** Round 2 finding 1: with both routes live, the bridge receives `can_use_tool` for
  `rm -rf build`, no deny rule matches, and the approval is registered and waits with no deadline
  (F12); the owner adds a matching deny rule before the `PermissionRequest` hook is evaluated; the hook
  refuses. The bridge question stays pending, and a later approval writes `approved` and sends
  `allow` for a call the hook already refused. Nothing in 029 makes the two routes mutually
  exclusive, and retiring the losing bridge request is the inbound-request cancellation already
  deferred with the failure veto. A refusal that is never sent cannot race.
- **What the server does.** After D2's validation (a non-empty `tool_name`, an object `tool_input`)
  it adds `PermissionRequest` to the fired set and replies `no_objection` at once, every time. It
  does not ask the arbiter, read a rule, open a hold, post a banner, write an audit or Ledger row, or
  emit a `permission.*` event. `can_use_tool` holds and answers the call exactly as today, so one
  Tervin route answers each permission question and nothing answers beside it.
- **What is recorded is what the hook saw**: the fired-set entry, which the panel reads (D2, E4), and
  the runtime's own `hook_response` row, as today. The tool and input are not stated a second time:
  no `permission.requested` comes from this route, because the bridge's request for the same call
  already states it, and with no confirmed key between the two (F11) a second request would count one
  call twice.
- **The matrix admits `no_objection` and `protocol_error` on this event and nothing else**, so
  `permission_deny` leaves D1's set. A protocol error or a transport failure is exit 1, which the
  runtime shows to the user and does not take as a decision (R13); with no `onFailure` on this
  handler (D4) the call goes on to `can_use_tool`.
- **Leaves 029 with the veto**: `RulesEngine::deny_rule_for`, `PermissionArbiter::standing_deny` and
  the action renderer shared with `TervinArbiter::decide`, which have no caller here; the claim that
  the two routes agree for the same action and rule snapshot, which has nothing to compare; and the
  choice of which route writes the refusal record (round 2 finding 1, Q3), since this event writes
  none. `crates/rules-engine` is not changed by 029.
- **`PreToolUse` keeps Tervin's `deny`** as reviewed: never `allow`, never `defer`.
- Nothing keys on a `PermissionRequest` `tool_use_id` (F11). T001b still records whether the runtime
  sends one, and whether the host still sends `can_use_tool` after a `PermissionRequest` hook refuses
  (with the recorder refusing, not Tervin), as evidence for the follow-up spec.

**D4. Registration and `onFailure`, narrowed.**

- `REGISTERED_EVENTS` is one `const` read by `hook_settings` and its test: `PreToolUse,
  PermissionRequest, SubagentStart, SubagentStop, Stop, TaskCompleted` (the worktree pair after Q1 and
  Q7).
- The full list is written only when the launched binary reports at least
  `FULL_REGISTRATION_SINCE = 2.1.325`, the one version on which a settings file registering these
  events has been observed accepted. Corrected after round 2 (finding 6), the evidence is exactly
  this (R13): T001a's recorder file registered all 33 events in exec form, and `-p` showed it
  accepted by hooks firing from it (a discarded file fires none). Four fired and were recorded:
  `SessionStart`, `UserPromptSubmit`, `SessionEnd`, and `WorktreeCreate` in the `-w` run.
  `WorktreeRemove` did not fire. None of the six this list registers fired, because the recorder's
  exit 2 on `UserPromptSubmit` ended its runs before any model turn. Below 2.1.325 the file is
  today's, `PreToolUse` alone, byte-identical to the reviewed shape for that version. `-p` silently
  discards a settings file that fails validation (R13, `--help`), and a discarded file would take
  the `PreToolUse` gate with it, so a version nobody has observed keeps the shape that is known to
  work (finding 12).
- **Tervin's own file is unexercised.** R13 accepted a recorder's file, not the one `hook_settings`
  writes. Before any sentence, note or test claims that the six-event registration works, T001b runs
  once under the file `hook_settings` writes for 2.1.325, unmodified, and records which of the six
  reached the server's fired set. Until an event has, it is drawn "registered, not consulted yet" and
  is `Partial` like any other (D2). T001b's per-event prerequisites stand: no handler reads a field
  T001b has not recorded.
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
- A detached subagent keeps today's exclusion, as round 2's GO for D5 asks: it is finished only by
  its `task_notification`, never by the parent Agent tool's return (`detached_subagents`,
  `normalize.rs:73-85`; the exclusion at `:1094-1099`), and
  `a_finished_background_task_is_not_reported_as_a_second_subagent_finishing` passes unchanged.
- Counts from `task_progress` update the record in either arrival order up to the finish. After
  `finished`, later lines for that key emit nothing new.
- A stop or completion whose identity matches no record stays `runtime.unclassified` with its raw.
- `Stop` is treated the same way, by the same fact (F10): the hook firing is recorded as an attempt
  to stop, with its instant and `transcript_path`, and the turn boundary spec 030 reads is the
  `result` line (`normalize.rs:203`, `:1316`), not the `Stop` hook. This extends finding 7 from
  `SubagentStop` to `Stop`; the record did not say it of `Stop`.

**D6. Deferred** to the follow-up spec with US3. See below.

**D7. Deferred** to the follow-up spec after round 2, whole (round 2 findings 2 to 4, and 7). See
below. 029 changes none of what D7 would have changed, and says so rather than leaving it implied:
every hook and bridge refusal is still labelled `Tervin` (F13); the host's echo of a Tervin refusal
is still a `ProviderNative` denial (F14); `permissions()` keeps "a refusal stops the action before it
runs" (`mod.rs:967`), which round 1 finding 8 called false once a refusal can be overruled; and the
Ledger's refusal row is written at decision time as today. No sentence, note or UI state that 029
adds says a refusal held, did not hold, or was echoed.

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

Not numbered yet. Each item leaves 029 whole, with the reason the review gave, and with the evidence
already gathered for it. The first four rows left after round 1, the last four after round 2.

| Item | The review's reason | Leaves 029 with |
|---|---|---|
| D4's `PermissionRequest` failure veto (`onFailure: "block"` on that handler) | Round 1 finding 3, R4: a failing hook can refuse while `can_use_tool` still holds the same call with no deadline (F12); the reader awaits arbitration inline and cannot process a cancellation, so the losing approval is never retired, and a later answer is audited for a call already refused. Needs inbound-request cancellation and reconciliation first. | The `onFailure` half of T015 and T020 |
| US3, `defer`: D6's eligibility and the parked-request replay | Round 1 findings 1, 2, R5: the outstanding-call count is not batch cardinality (A and B issued together, A completes, the map holds one), so `defer` could be printed where Claude ignores it; and expiry already writes `unanswered` and `EnforcedUnanswered` before a defer would be printed, with no state machine tying approval, session, tool id, input and launch configuration through parking, answer races, exactly-once resume and replay. | T031 to T041, plan Q4, data-model E3's `Deferred` |
| D8, Codex hooks: routing, trust, arbitration, attribution | Round 1 findings 9, 10: equality of the app-server's thread id and a hook's `session_id` is unrecorded; listener ownership across app processes and the per-session socket's unconditional unlink; the hook handler hardcodes `claude-code` while Codex approvals use `HumanOnce`; promotion on `hooks/list` trust is configuration, not an observed refusal; the Codex normalizer credits every hook block to the user's configuration. | US5, FR-005, data-model E7, T048 to T052, plan Q6; T047's probe (done) as evidence |
| US6, the Tervin-authored Muse hook (round 1 revision's consequence of D8) | The same fixed socket and the same unspecified routing and arbitration, keyed on `MUSE_SESSION_ID`; the rest of US6 waits on spec 003's adapter. | T054, T055; T053's probe (done) as evidence |
| D3's `PermissionRequest` veto, the rest of it: a refusal on a deny rule (`permission_deny`), `deny_rule_for`, `standing_deny`, the action renderer shared with `decide`, and the choice of which route writes the refusal record | Round 2 finding 1: a successful hook refusal can win while `can_use_tool` still holds an approval it registered before a deny rule was added; the bridge question stays pending, and a later approval is audited `approved` and answered `allow` for a call already refused. Choosing the writer from one recorded routing outcome does not establish that the two routes exclude each other (round 2's answer to Q3). Needs mutual exclusion, or reconciliation of the outstanding bridge request, which is the cancellation the failure veto also needs. | T016's `a_permission_request_a_deny_rule_matches_is_refused_in_the_decision_shape`, T018, T021's D3 half, `permission_deny` from D1's set |
| D7, a Tervin refusal that did not hold: the refused-call set, echo reconciliation, overrule detection and the corrected gate sentence | Round 2 findings 2 to 4. Only `PreToolUse` refusals were to be reconciled, so the echo of a `PermissionRequest` or bridge refusal (`is_error: true`, "Denied by Tervin Rules") would still become a second, `ProviderNative` denial, and a `result` summary's `permission_denials` another. `is_error: true` was read as the echo, though a refused call that ran anyway and exited non-zero carries the same flag with its own output (`RUN_MARK`). Below 2.1.295 a hold delayed past the host's five-second timeout lets the call run and its result arrive before the observer records the refusal, which then lands stale after execution, so "a refusal is sent before the action runs" is false there. Needs every refusal route, a three-way reading of an error result (a recognised echo, evidenced execution, indeterminate), and result-before-observer handling. | US4 AS2, AS3, AS5; FR-004's correlation half; data-model E10; T042 except its plugins test; T043 except its plugins half |
| D7's arbitration authority: `ArbiterDecision::Deny.authority`, `TervinPolicy` for a matched rule and `Tervin` otherwise | Not faulted beyond round 2 finding 7: the rule name has to travel with it, because `{ authority, reason }` cannot reconstruct a rule named `Protect build`. It goes because nothing left in 029 reads it: D1's `deny` needs no author to render exit 2, D3 no longer refuses, D9 credits the runtime, and a `TaskCompleted` refusal (after spec 001) is `Tervin` by construction. Today's `Tervin` on a rule's refusal (F13) is less specific than `TervinPolicy` and not false: `Tervin` is "Tervin Rules gated the action before it could run" (`events.rs:193`). | US4 AS4, T062, `deny`'s `authority` from D1's set |
| US4's Ledger half (this revision's consequence of D7) | Its row records an overruled refusal, which 029 no longer detects. T045's plugin-count test sits on the same row and goes with it. Q2 stays the owner's and is asked in the follow-up spec. | T044 to T046, SC-007 |

## Round 1 findings and answers

Answered after round 1 and kept as written. Three answers no longer describe 029: finding 3's "its
hook only ever answers at once" now means it answers nothing but silence (D3); finding 6's shared
renderer and finding 8 went to the follow-up spec after round 2 ("Round 2 findings and answers").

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

## Round 2 findings and answers

| # | Severity | Decision | Answer |
|---|---|---|---|
| 1 | P2 | D3 | Taken as the review offered: `PermissionRequest` is observational until the follow-up spec (D3, rewritten). The hook never refuses, so no refusal races the bridge's approval and there is no refusal record to assign; the veto, its rule lookup and the writer choice are under "Deferred". |
| 2 | P2 | D7 | Deferred with D7. Until then the echo is what it is in the tree (F14), and D7 says so. |
| 3 | P2 | D7 | Deferred with D7. The three-way reading of an error result is recorded as the follow-up's requirement. |
| 4 | P2 | D7 | Deferred with D7, and the gate sentence with it: 029 changes no sentence about whether a refusal holds. |
| 5 | P3 | D2, E4 | The panel reads `tervin_hook_events[].fired`, written from the server's fired set, and never `HookRun.is_tervin` (D2, F16). T019 and T023 drive the finding's silent `Stop`. The same fact's effect on `HookRuns`' "of your hooks ran" count is named in D2 and not changed. |
| 6 | P3 | D4 | The sentence now says what R13 observed: the file accepted, four events fired from it, `WorktreeRemove` and the six this list registers did not. T001b runs Tervin's own file before any registration claim. |
| 7 | P3 | D7 | Deferred with arbitration authority; the follow-up carries the rule name beside it. |
| Round 1, 8 | OPEN | D7 | Deferred with D7. |
| D5's GO | | D5 | The detached-subagent exclusion is written into D5. |
| Q1, Q2, Q5, Q7 | | D1, D2, D5, D9 | Recorded as answered. |
| Q3 | | D3 | Moot: no refusal record is written on `PermissionRequest`. Round 2's answer (a routing invariant or per-call reconciliation) is the follow-up's. |
| Q4 | | D4 | Recorded; its second half ("not that Tervin's exact file was exercised") is why T001b now runs that file. |
| Q6 | | D7 | Deferred with D7. Its answer (`Tervin` for an expired hold, with `Unanswered` and `EnforcedUnanswered` kept) matches the tree, which 029 does not change. |

Round 2's closing paragraph named D3's reconciliation as the one place a remaining decision depended
on deferred work. With D3 observational, none does; round 3 is asked to check that (Q6 below).

## Questions for the reviewer, round 3

- Q1. D1, narrowed: with `permission_deny` and `deny`'s `authority` gone, does any (event, variant)
  pair the table admits, or any older server's reply the client still reads, put anything on stdout?
- Q2. D3, observational: can any path make the `PermissionRequest` hook refuse, allow, reach the
  arbiter or a rule, open a hold, write an audit or Ledger row, or emit a `permission.*` event? Can any
  remaining path leave a `can_use_tool` approval answering a call that a hook already decided?
- Q3. D2, amended: can the panel draw an event "fired" when no valid payload for it reached the
  server, or "registered, not consulted yet" after one did? Is naming, rather than changing, the
  "of your hooks ran" count right for 029?
- Q4. D4: does the corrected sentence say exactly what R13 observed, and is T001b's run under
  Tervin's own file the right prerequisite for claiming the registration?
- Q5. With D7 deferred, 029 leaves the `Tervin` label on a rule's refusal, the echo's `ProviderNative`
  denial and `permissions()`'s "a refusal stops the action before it runs" as they are in the tree.
  Does any remaining decision make any of them less true than it is today?
- Q6. Does any remaining decision still depend on deferred work, and does anything in the
  specification still claim a deferred item?

## Not decided here

Q1 and Q7 (worktree registry and who retires a host-requested worktree) and Q5 (built-in plugins) are
the owner's (`plan.md` Open questions); 029 reads the plugin list into the session metadata and
draws no sentence from it. Q2 (the Ledger and an overruled denial) is the owner's and is asked in the
follow-up spec with D7. Q6 (whether US5 is worth building) went with D8.

## Review

- **Round 1**, 2026-11-16, against `2a9c474`: recorded in `review-round1.md`. D4, D6 and D8 NO-GO;
  D1, D2, D3, D5, D7 and D9 GO with changes; starting code NO-GO until the plan is amended or the
  three items deferred. Answered above.
- **Round 2**, 2026-11-16, against `6a1c5d0`: recorded in `review-round2.md`. D1, D5 and D9 GO; D2
  and D4 GO with changes; D3 and D7 NO-GO; starting code NO-GO until D3 is made mutually exclusive or
  observational and D7 is amended. Answered above: D3 observational, D7 deferred.
- **Round 3**, 2026-11-16, against `4854a41`: recorded in `review-round3.md`. No new P1 or P2. D3,
  D5 and D9 GO; D1, D2 and D4 GO with P3 wording changes; **GO for starting code** for the remaining
  decisions. Its two P3 findings are carried into the work: the Thread panel's hook count says "{n}
  hook runs completed" and infers no ownership from the fired set (finding 1, D2), and the three stale
  sentences it names (`tasks.md` checkpoint, `plan.md` "every handler" and "is planned") are replaced
  and marked superseded (finding 2). T001b's evidence prerequisites stand.
