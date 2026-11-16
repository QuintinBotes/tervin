# Gate plan for 029's protected changes, for a design and correctness review (T002, T048, T061)

Written 2026-11-16 against `0c4f52c` on `wave-3-host-hooks` (cut from `origin/v3-p4-models`) with
this branch's own commits on top, after the re-plan in `plan.md` ("Re-plan, 2026-11-16") and the
host observations in `research.md` R13. Everything below changes what Tervin's gate answers, what
the approvals path holds, or whom a refusal is credited to, which CLAUDE.md puts behind a written
plan and a recorded review, and spec FR-010 says the same. No code for any item here exists on this
branch. The review answers each numbered decision GO, GO with changes, or NO-GO.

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
  `RequireApproval` (`crates/rules-engine/src/policy.rs:619-651`). The plan's `standing_deny` "over
  `RulesEngine::evaluate` returning `Decision::Deny` only" would therefore open a second pending
  request beside the one `can_use_tool` opens for the same call.
- F6. `init.plugins` lists four built-in plugins (`path: "builtin"`) in every 2.1.325 session.
- F7. `WorktreeCreate` replaces git; the printed path becomes the session directory; `WorktreeRemove`
  did not fire at the end of a `-p -w` session.
- F8. Codex accepts `-c hooks.<Event>=[…]` as a `sessionFlags` hook, lists it `trustStatus:
  "untrusted"` with a `currentHash`, and offers no app-server method to trust it. Its `PreToolUse`
  output enum is `allow | deny | ask` (no `defer`).
- F9. A user's hook that times out under `onFailure: "block"` produces `hook_response {exit_code: 1,
  outcome: "cancelled"}` and then `system/informational` whose `content` says `timed out; blocking
  because onFailure is "block"`. The normalizer reports the first as a failed hook and keeps the
  second as `runtime.unclassified`.

## The decisions

**D1. One printed-output path, closed.** The socket reply gains `stdout` (contracts/hook-socket.md),
printed verbatim by the client, but the server builds it only from a closed set of variants, never
from free text: `PermissionRequestDeny { message }`, `WorktreePath(PathBuf)` (after Q1) and
`Defer { reason }` (US3, Claude only). `HookDecision`'s silent variant is renamed from `Defer` to
`NoObjection`, because the runtime's `defer` is a real answer (F2). The client also refuses, with
exit 1 and a `Tervin hook:` line, any `stdout` that contains the token `"allow"`, so a server bug
cannot print one. `tervin_never_returns_allow_so_it_can_only_tighten` walks every variant's printed
bytes. A reply from an older server without `stdout` prints nothing.

**D2. The server branches on the event before anything is asked.** `serve_one` dispatches on
`hook_event_name`: `PreToolUse` (and an empty name, which is every payload today's tests send) goes
to the arbiter exactly as now; `SubagentStart`, `SubagentStop` and `Stop` are observed, exit 0, print
nothing and never reach the arbiter; `PermissionRequest` goes to D3; `TaskCompleted` exits 0 until
spec 001; `WorktreeCreate`/`WorktreeRemove` are not registered until Q1 and Q7 are decided. Any other
name exits 0 and prints nothing, because exit 2 means something different on each event (on `Stop`
it keeps the model working). `HookGate` keeps the set of events that called in, and `confirmed()`
means `PreToolUse` called in (F4), so a `SubagentStart` can never upgrade the gate.

**D3. `PermissionRequest` refuses on a deny rule only, and opens nothing.** A new
`RulesEngine::deny_rule_for(action, kind) -> Option<(rule, reason)>` is step 1 of `evaluate_with`
factored out and shared with it (the same rule list, the same `pattern.matches`), so it can never
disagree with `evaluate`. It registers no request, writes no audit row and posts no banner (F5 is
why `evaluate` itself cannot be used). `PermissionArbiter::standing_deny` defaults to `None`;
`TervinArbiter` implements it over `deny_rule_for`. A match prints D1's deny JSON with exit 0 and
emits `permission.denied { authority: TervinPolicy }`; anything else prints nothing and
`can_use_tool` holds the call as today. Tervin never prints `allow` here.

**D4. Registration and `onFailure`.** `REGISTERED_EVENTS` is one `const` read by `hook_settings` and
its test: `PreToolUse, PermissionRequest, SubagentStart, SubagentStop, Stop, TaskCompleted` (the
worktree pair after Q1/Q7). `onFailure: "block"` goes on every handler when `fails_closed`; on
`Stop`, `SubagentStop` and `TaskCompleted` the runtime ignores it (F1), and no sentence claims a fail
closed there. On `PermissionRequest` it means a Tervin that cannot be reached refuses the prompt,
which is the same outcome as `can_use_tool` with Tervin gone.

**D5. Subagent events go through the normalizer.** `Shared.normalizer` becomes shared with the gate
observer so `SubagentStart`/`SubagentStop` and the later `task_started`/`task_notification` for the
same subagent update one record. The correlation key is not chosen here: whether the hook's
`agent_id` equals `task_started.tool_use_id` is T001b's recording.

**D6. `defer` (US3), only if the review keeps US3.** Printed only when the hold is about to expire,
the runtime `fails_closed`, the run is `-p` (always) and exactly one `tool_use` is pending in the
turn, re-checked at expiry; otherwise the expired hold is the denial it is today. The request keeps
its pending entry with `holds_until` cleared and an audit row `deferred` (a new audit word). The
answer resumes the session with `--resume`, the same `--permission-mode` and the same `--settings`;
the re-fired `PreToolUse` is answered from the recorded decision: deny exits 2, allow prints nothing.
Three facts are still unobserved and gate the code, not the review: whether the `-p` process exits or
idles after `tool_deferred`, what prompt the resume sends, and whether "nothing" on the re-fired hook
reaches `can_use_tool` (T001b, T040).

**D7. A denial the host overruled (US4, event half).** The gate observer shares the set of
`tool_use_id`s Tervin denied with the normalizer; a later `tool_result` for one of them with
`is_error: false` emits `permission.granted { authority: ProviderNative, scope: "overruled a Tervin
denial" }` and the gate sentence gains "one denial was overruled by the host". The Ledger row
(Q2) and the plugin sentence (Q5, F6) are not decided here.

**D8. The fixed socket for Codex (T048).** `<runtime_dir>/hook.sock`, owner-only, one per user,
mapping a stdin `session_id` to a Thread through ids the app-server adapter registers; an unknown
session exits 2 with "Tervin does not know this session". Prints Codex's deny JSON or nothing; never
`allow`, `ask` or `defer` (F8). Installed with `-c hooks.PreToolUse=…` only, never by writing
`~/.codex/hooks.json` or passing `--dangerously-bypass-hook-trust`. `hooks` stays `Partial` with the
hash's first eight characters until `hooks/list` reports it `trusted`; whether the work is worth
doing at all is the owner's Q6.

**D9. A user's hook that blocked by timing out (T061).** When a `system/informational` line's
`content` reports a block "because onFailure is \"block\"", the normalizer emits `permission.denied
{ authority: ProviderNative }` naming the hook from the bracketed command, keeps the raw line, and
stops reporting the preceding `cancelled` response as a mere failure. Keyed on the runtime's own
sentence because no structured field names the block (F9).

## Questions for the reviewer

- R1. D1: is refusing any `stdout` containing `"allow"` in the client right, or does it hide a server
  bug that should be loud elsewhere as well?
- R2. D2: an empty `hook_event_name` is treated as `PreToolUse` for compatibility. Should it be a
  refusal instead, since no runtime sends it empty?
- R3. D3: does a deny rule matched on `PermissionRequest`'s `tool_input` agree with the one
  `PreToolUse` already applied to the same call, or can the two inputs differ (`updatedInput` from
  another hook)?
- R4. D4: with `onFailure: "block"` on `PermissionRequest`, can a slow Tervin refuse a prompt that
  `can_use_tool` was about to answer yes to, given "whichever decides first applies"?
- R5. D6: is a new audit word `deferred` the right record for a parked call, or should it be the
  existing `held` with no deadline?
- R6. D9: is the runtime's sentence a stable enough key, or should T061 wait for a structured field?

## Not decided here

Q1 and Q7 (worktree registry and who retires a host-requested worktree), Q2 (the Ledger and an
overruled denial), Q5 (built-in plugins), Q6 (whether US5 is worth building) are the owner's
(`plan.md` Open questions).

## Review

Not yet requested. The brief is `docs/superpowers/plans/2026-11-16-029-review-brief.txt`.
