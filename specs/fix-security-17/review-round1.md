# fix-security-17: the one review (Codex, gpt-6.3-astra, of 1376e44c..417bc9a4)

## Disposition

| # | Finding | Read as | What was done |
|---|---|---|---|
| 1 | The hook appends "the request is still waiting in Tervin; answer it there and retry" to an arbiter reason that says it is gone | P2, within #501.2 (the fix was incomplete) | The hook passes the arbiter's reason on with nothing added; the arbiter's reason says which. `hooks.rs` `a_hold_answered_too_late_does_not_send_the_agent_back_to_answer_it` (seen failing with the old suffix). |
| 2 | The approval's delivery wait was a recorder promise, so a Block's settle could time out and lose its Run | introduced P2, real | The `undelivered` row is queued without a promise. `denial_first.rs` `a_hook_slow_to_say_it_took_an_approval_on_holds_up_no_other_record` (seen failing with the promise). |
| 3 | A quit can end before an approval's delivery report is registered | pre-existing (the base recorded no delivery for an approval at all), wider now that finding 2 dropped the promise | Not changed: listed. The row is lost only if Tervin quits while a hook has read an approval and neither acknowledged nor hung up. |
| 4 | `approved → unanswered → undelivered` (approval taken while SQLite is locked, hold expired) makes `gate_of_call` read `Observed` instead of `EnforcedUnanswered` on a fail-closed runtime | pre-existing (the same rows and order at the base, test `an_approval_that_lost_to_the_end_of_its_hold_is_not_the_last_word`) | Not changed: listed. |
| 5 | Raising a token limit withdraws the request but not its banner | pre-existing, same defect as #501.1 by another input | Fixed: `set_token_limit` withdraws the banner the same way. Covered by the ordering test of `withdraw_banner`; the native call is not observable in a test binary. |
| 6 | Other windows are not told of an `undelivered` answer, and keep offering the request | pre-existing, within #501 ("two places ask for an answer to a request already answered") | Fixed: `undelivered` is broadcast as a terminal answer. `commands.rs` `every_answer_that_takes_a_request_is_told_to_the_other_windows` (seen failing first). |
| 7 | The client acknowledges non-`PreToolUse` events | introduced P3 | Fixed: only `PreToolUse`. |

Not verified by any test: macOS's own ordering of `addNotificationRequest` and `removeDelivered/PendingNotificationRequests` (the post has no completion handler).

---

**NO-GO.** The change improves approval delivery accounting, but #501.2 remains reproducible through the shipping Claude hook. I also found a Ledger regression caused by the new acknowledgement wait.

I reviewed `1376e44c..417bc9a4`, the plan, and the discussions on [#500](https://github.com/QuintinBotes/tervin/issues/500), [#501](https://github.com/QuintinBotes/tervin/issues/501), and [#660](https://github.com/QuintinBotes/tervin/issues/660).

## Findings

### 1. P2 — Claude still asks the agent to answer an already answered request

**Pre-existing, incompletely fixed.** HEAD now produces a contradictory message.

[hooks.rs:548–553](crates/agent-runtime/src/claude/hooks.rs#L548) · [state.rs:4047–4061](crates/tervin-app/src/state.rs#L4047) · [denial_first.rs:630–651](crates/tervin-app/tests/denial_first.rs#L630)

**Input:** A Claude `PreToolUse` request for `rm -rf build/` is held. Lock SQLite after the hold is recorded, approve from the sheet, and let the hold expire before releasing the lock.

The arbiter correctly reports that the request is no longer waiting. `ArbiterHandler::decide_reporting` then unconditionally appends:

> Nothing was decided and the request is still waiting in Tervin; answer it there and retry.

That suffix is unchanged from the base. The updated test examines the arbiter's reason before the hook adds it.

**Fix:** Let the arbiter supply the complete explanation, or carry pending status explicitly in `Unanswered`. Test the final socket reply and client stderr for both pending and already answered requests.

### 2. P2 — Waiting for approval acknowledgements can lose an unrelated Ledger Run

**Introduced by `13167777`.**

[state.rs:3776–3789](crates/tervin-app/src/state.rs#L3776) · [hooks.rs:752–754](crates/agent-runtime/src/claude/hooks.rs#L752) · [recorder.rs:249–258](crates/tervin-app/src/recorder.rs#L249) · [commands.rs:6986–6997](crates/tervin-app/src/commands.rs#L6986)

**Input:** Two held hook calls are approved two seconds apart. Both clients read their replies and remain connected without acknowledging. Immediately after the first approval, a third Thread reports successful completion of an unrelated, already recorded command with a call ID.

Each approval creates a recorder promise lasting up to five seconds. The overlapping promises keep the shared recorder continuously nonempty for approximately seven seconds.

The third command waits five seconds for **all** recorder work to settle. On timeout, `commands.rs` clears its `finished_call`, so [ledger.rs:282–283](crates/tervin-app/src/ledger.rs#L282) skips its Run. The Block is still persisted, and [agent_blocks.rs:424–426](crates/tervin-app/src/agent_blocks.rs#L424) skips a replay.

The base created no delivery promise for approvals. This input therefore introduces a missing Run even with a healthy database.

**Fix:** Track outstanding delivery reports by Thread and call ID. A completed command should wait only for its own decision and delivery, with a retry path if recording cannot finish in time.

### 3. P2 — Quit can finish before the approval's delivery report is registered

**Pre-existing incorrect outcome, incompletely fixed by the new promise mechanism.**

[commands.rs:4352–4362](crates/tervin-app/src/commands.rs#L4352) · [state.rs:3950–3952](crates/tervin-app/src/state.rs#L3950) · [state.rs:4000–4004](crates/tervin-app/src/state.rs#L4000) · [lib.rs:1527–1529](crates/tervin-app/src/lib.rs#L1527)

**Input:** Hold a hook request, prevent its Tokio worker from polling the waiter, and approve it. Let the recorder finish its approval job, disconnect the client, then quit before the worker resumes.

The approval job has recorded `approved` and successfully sent `HeldAnswer::Approved`. Its recorder count can reach zero. The promise for the subsequent `undelivered` row is created only when the waiter resumes or is dropped.

Consequently, `Recorder::close` can return successfully while the delivery outcome remains unaccounted for. Process exit can leave `approved` as the last row.

**Fix:** Reserve the delivery promise before the approval job releases the waiter, transferring ownership through the held answer. Complete or cancel it on every delivery and cancellation path.

### 4. P2 — A late approval can change an enforced unanswered gate to `Observed`

**Pre-existing.** The new test preserves the problematic row ordering.

[store.rs:2266–2277](crates/block-engine/src/store.rs#L2266) · [commands.rs:4305](crates/tervin-app/src/commands.rs#L4305) · [denial_first.rs:647–651](crates/tervin-app/tests/denial_first.rs#L647)

**Input:** Use a fail-closed Claude hook with call ID `toolu_1`. Approve while SQLite is locked, let the hold expire, then release the lock after the unanswered decision has been queued.

The resulting decisions for that call can be:

```text
held → approved → unanswered → undelivered
```

The final marker belongs to the late approval. Reading backwards, `gate_of_call` applies it to `unanswered` and returns `Observed`, although the fail-closed runtime produced an `EnforcedUnanswered` refusal Run.

The existing [store test at line 4035](crates/block-engine/src/store.rs#L4035) covers the opposite ordering, `unanswered → approved → undelivered`.

**Fix:** Associate delivery records with the specific decision they qualify. Add tests for both orderings, including fail-closed and older runtimes.

### 5. P2 — Raising a token limit leaves the old approval banner actionable

**Pre-existing, outside the resolver path fixed by `417bc9a4`.**

[state.rs:1749–1756](crates/tervin-app/src/state.rs#L1749) · [state.rs:3894–3900](crates/tervin-app/src/state.rs#L3894) · [commands.rs:4309–4317](crates/tervin-app/src/commands.rs#L4309)

**Input:** Enable approval notifications. A Task has used 120 tokens against a limit of 100. Its next `ls` request posts a banner. Raise the limit to 200 from the sheet.

`set_token_limit` removes the request directly through `rules.withdraw` and releases it with `AskAgain`. The command is allowed on reevaluation, as covered by [token_limit.rs:172–197](crates/tervin-app/tests/token_limit.rs#L172). Nothing withdraws the original banner.

It can continue offering Deny and Open thread for a request that no longer exists.

**Fix:** Queue `withdraw_banner` whenever a successful engine withdrawal retires a request, including the token-limit path. Centralize retirement if possible.

### 6. P2 — Other workspace windows retain a request resolved as `undelivered`

**Pre-existing.**

[commands.rs:4224–4241](crates/tervin-app/src/commands.rs#L4224) · [App.tsx:750–764](ui/src/App.tsx#L750) · [store.ts:8460–8465](ui/src/lib/store.ts#L8460)

**Input:** Two workspace windows display the same pending approval. The agent disconnects. Approve from the first window after the waiter has gone.

`resolve_request` removes the request and returns `undelivered`. The originating window refreshes its pending set. The other window receives no `rules://resolved` event because the broadcaster accepts only `approved`, `denied`, and `re_evaluate`.

Until another refresh occurs, the second window can offer a decision that returns `unknown`.

**Fix:** Broadcast `undelivered` as a terminal resolution with a null command. Continue excluding outcomes that leave the request pending.

### 7. P3 — The client acknowledges unrelated hook events

**Introduced by `13167777`.**

[hooks.rs:238](crates/agent-runtime/src/claude/hooks.rs#L238) · [hooks.rs:960–962](crates/agent-runtime/src/claude/hooks.rs#L960) · [hook-socket.md:34](specs/029-host-hooks/contracts/hook-socket.md#L34)

**Input:** Send a valid `Stop`, `TaskCompleted`, or `PermissionRequest` event receiving `no_objection`.

All produce exit code zero, so the client attempts to write `delivered` for each. The contract specifies the new acknowledgement for `PreToolUse`. The server does not read it on these other events.

**Fix:** Restrict acknowledgement to `PreToolUse`, retaining the existing stderr-success condition for refusals.

## Other checks

| Area | Assessment |
|---|---|
| Ordinary acknowledged approval | Correct. `approved` remains the final decision. |
| Approval concurrent with hook hang-up | The new drop path preserves `approved` and adds `undelivered` under normal scheduling, without `unanswered`. |
| Refusal delivery | Existing fail-closed and older-runtime handling is preserved. |
| Automatic allows | The production arbiter drops the unused receiver, so the server skips the acknowledgement wait. |
| Quit duration | The five-second recorder close bound remains intact. Finding 3 concerns incomplete accounting within that bound. |
| Banner withdrawal while still pending | The resolver correctly excludes `Unknown`, `Refused`, and failed confirmation outcomes. |
| Native notification ordering | The recorder test establishes submission order. It does not establish completion ordering inside macOS Notification Center, since posting uses no completion handler. Native behavior remains unverified. |

No P1 identified. The wider-grant and ACP transport limitations are explicitly excluded by the plan.

**Verification:** Static review only, including the issue comments, both commits, surrounding production paths, and tests. No files modified, builds run, or tests executed.

**NO-GO**