# fix-security-11: the one review (Codex, gpt-6.3-astra, of ca399def..1d69f4b3)

## Disposition

| # | Finding | Read as | What was done |
|---|---|---|---|
| 1 | #500.2: cancelling before the arbiter loses a deny rule's audit rows and ledger refusal | introduced P1, real | The request goes to the arbiter under a new `Answering::RefuseOnly`: a deny rule answers with its reason, and otherwise Tervin Rules refuse it (`NO_YES_REACHES`) without holding it for anyone, recorded as any refusal. `policy.rs` `a_request_no_yes_can_reach_is_refused_and_held_for_nobody`, `acp_session.rs` `a_request_no_approval_could_reach_is_refused_without_asking_anyone`. |
| 2 | #586: a waiting claim can lose its dispatch to a later Block | introduced P1, real | The claim reserves the dispatch while it waits; another Block skips it. `origin.rs` `a_claim_waiting_on_a_write_keeps_its_dispatch_from_a_later_block` (seen failing without the reservation). |
| 3 | #621: an ACP agent that exits while held leaves its arbiter wait running, so a later wider approval is heard and granted | pre-existing P1, within #621's input ("the Thread was interrupted") | Fixed: the ACP adapter drops the wait when the session closes, as the hook server does on hang-up, so the arbiter records `unanswered` and a later approval is `undelivered` with no grant. `acp_session.rs` `a_question_whose_agent_has_gone_stops_waiting_for_a_person` (seen failing first). |
| 4 | #586: a write slower than 1 s still misfiles | pre-existing, narrowed | Kept, as the plan says. |
| 5 | `record` has eight arguments, a clippy failure | introduced P2 (lint) | `writing` is read from the actor: only a control-socket dispatch is filed before its write. |
| 6 | "Your approval stood" beside `undelivered` when SQLite also refused the row | pre-existing P3 | Not changed: the base said the same for a Once approval. |

---

Reviewed `ca399def..HEAD` (`1d69f4b3`) against the plan and all four GitHub issues, including comments. Read-only inspection. No builds or tests run.

## Findings

### 1. P1 · Introduced · #500.2 — ACP refusals disappear from the audit log and ledger

[acp/mod.rs:1948–1965](crates/agent-runtime/src/acp/mod.rs#L1948) · [state.rs:3513–3529](crates/tervin-app/src/state.rs#L3513) · [state.rs:3579–3585](crates/tervin-app/src/state.rs#L3579)

**Input:** Configure a deny rule for `git push`. Have an ACP agent request permission to execute `git push` with only `allow_always` and `reject_once`.

At the base, the arbiter records `requested`, applies the deny rule, records `denied` with its reason, writes an `EnforcedDeny` ledger entry, and selects `reject_once`.

HEAD returns `cancelled` before consulting the arbiter. The Thread contains a denial and warning, but both audit rows, the ledger refusal and the policy reason are lost. The action remains blocked.

The new test at [acp_session.rs:1011](crates/agent-runtime/tests/acp_session.rs#L1011) explicitly asserts that the arbiter is never consulted.

**Fix:** Give the arbiter a refusal-only path that preserves deny-rule evaluation and recording without publishing an approval request. Test the actual audit and ledger contents.

### 2. P1 · Introduced · #586 — A waiting claim can lose its dispatch to a later Block

[origin.rs:448–461](crates/tervin-app/src/origin.rs#L448) · [commands.rs:1325–1339](crates/tervin-app/src/commands.rs#L1325)

**Input:**

1. A tool submits `pwd`. The write succeeds, but its handler is descheduled before `written()`.
2. The tool's Block finishes. Its ledger worker finds the matching dispatch and waits.
3. A person runs `pwd` in the same pane and directory.
4. The writer marks the dispatch written. The person's ledger worker acquires the mutex before the original claimant resumes.

The second worker consumes the dispatch. The tool's Block becomes human and ungated, while the person's Block receives the tool's actor and gate.

The base already allowed independently scheduled ledger workers to arrive out of order. HEAD introduces this failure **even when the correct worker found the dispatch first**, because waiting relinquishes the mutex without reserving the match.

**Fix:** Reserve the matching dispatch for the first claimant before waiting, with settlement tracked by dispatch ID. Add a two-Block concurrency test.

### 3. P1 · Pre-existing · #621/#500.1 — A disconnected ACP session can still receive a standing grant

[acp/mod.rs:1734](crates/agent-runtime/src/acp/mod.rs#L1734) · [acp/mod.rs:1297](crates/agent-runtime/src/acp/mod.rs#L1297) · [state.rs:3226](crates/tervin-app/src/state.rs#L3226) · [commands.rs:3800](crates/tervin-app/src/commands.rs#L3800)

**Input:** An ACP agent requests `rm -rf build/` with `allow_once`, then exits while the approval is pending. Approve for Workspace afterward, in a workspace where that scope is available.

The inbound request runs in a detached task with an unlimited wait. Session termination clears outgoing RPC waiters, but does not cancel this arbiter future. Consequently, the oneshot send succeeds, the grant enters force, and the later ACP pipe write fails because the session ended.

The new conditional publication correctly fixes an **expired or dropped hold**. It does not establish that the ACP agent is still listening. The existing test simulates departure by aborting the decision task, which the actual ACP shutdown path does not do.

**Fix:** Tie incoming permission waits to session closure. Separately retain the acknowledged-delivery limitation identified in the plan for hooks.

### 4. P2 · Pre-existing, narrowed · #586 — The failed-write attribution race remains after one second

[origin.rs:163–165](crates/tervin-app/src/origin.rs#L163) · [origin.rs:454–461](crates/tervin-app/src/origin.rs#L454)

**Input:** File a tool's `pwd` dispatch, suspend its writer for more than one second, let a person's identical command finish, close the pane, then resume the writer.

The claimant times out and consumes the unresolved dispatch. Withdrawal subsequently fails, leaving the person's Block permanently attributed to the tool.

This is explicitly accepted by the plan. It narrows the original defect but does not close it.

### 5. P2 · Introduced · Likely Clippy failure

[origin.rs:373–382](crates/tervin-app/src/origin.rs#L373) · [ci.yml:81](.github/workflows/ci.yml#L81)

**Input:** The repository's normal workspace Clippy check with `-D warnings`.

Adding `writing` makes `record` an eight-argument method including `self`, exceeding Clippy's default seven-argument threshold. There is no local allowance. This is a static prediction, since builds were excluded.

Consider representing dispatch state with an enum replacing the combination of `pane_id` and `writing`.

### 6. P3 · Pre-existing reporting defect, made more misleading · #621

[commands.rs:3844–3849](crates/tervin-app/src/commands.rs#L3844) · [recorder.rs:104–108](crates/tervin-app/src/recorder.rs#L104) · [store.ts:8384–8389](ui/src/lib/store.ts#L8384)

**Input:** Approve for Task after the hold expires while SQLite refuses the approval row.

The UI receives both “Your approval stood” and the undelivered notice. HEAD correctly leaves no standing grant, making the first message misleading about the outcome.

Use a separate recording-failure message when the result is `undelivered`.

## Locking and execution-path review

| Area | Assessment |
|---|---|
| Grants and holds | **No lock inversion found.** Publication takes grants → holds. `find_grant` releases its read guard before `before_held` registers a waiter. Grant clearing takes only grants. Hold removal, expiry and abandonment do not acquire grants while holding the registry mutex. |
| Immediate repeat request | Correct. A woken agent performing grant lookup must wait until publication releases the grants write lock. The existing clear-generation check remains protected. |
| Claim blocking | **No production deadlock found.** `record_block` calls `claim` on a detached persistence thread, after `upsert_block` returns. The PTY pump and control-socket writer do not depend on that worker. The wait can delay `block://finished`, however. |
| `stop_past_limit` | The predicate changes for expired but unpolled waiters. I found no current production runtime combining a finite arbiter deadline with `turn_active() == true`. Claude hooks use finite waits, while Claude inherits the default `false`. The other relevant adapters wait indefinitely. No current behavioural regression found. |
| Banner | The new predicate handles answers and expirations that precede the queued check. A small check-to-post race remains from the base. An ID-specific pending lookup would also avoid cloning and sorting every pending request on the shared recorder thread. |
| UI | The notice survives sheet dismissal as intended. |

The grant-lock design is sound for the hold semantics it implements. The ACP audit regression and the newly introduced competing-claim race are the merge blockers.

**NO-GO**