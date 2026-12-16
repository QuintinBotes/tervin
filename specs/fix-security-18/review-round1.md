# fix-security-18: the one review (Codex, gpt-6.3-astra, of ef7ff580..a233b21b)

## Disposition

| # | Finding | Read as | What was done |
|---|---|---|---|
| 1 | A quit can write an approval's `undelivered` twice (quit drains, then the failed send writes its own) | introduced P2, real | `Holds::disown` says whether the obligation was still there; the resolver writes its row only then. `state.rs` `a_quit_writes_what_an_approval_owes_once`. |
| 2 | A quit can finish with an approval still owed (inserted after the drain), and a settle removed then queued outside the lock | pre-existing outcome, incompletely fixed | Fixed: once a quit has drained, `owe` refuses and the approval's own job writes the row, which the quit waits for; settling and the resolver's late row are queued under the lock the quit drains by, and the late row is written inside the approval's job. `denial_first.rs` `an_approval_still_being_recorded_as_tervin_quits_is_recorded_undelivered` (seen failing on a233b21b). |
| 3 | A dropped wait for an adapter that does not report (Codex app server) lost its `undelivered` row | introduced P2, real | The dropped wait writes the row itself unless its adapter reports. `denial_first.rs` `an_approval_sent_as_a_wait_that_reports_nothing_was_dropped_is_not_heard` (seen failing on a233b21b). |
| 4 | An ACP refusal's report waited on a pipe the agent may not read, holding a recorder promise and so another Thread's Run | introduced P2, real | ACP reports a refusal `Stopped` as it is decided, before the write, as it was sealed before. `acp_session.rs` `a_refusal_is_reported_stopped_as_it_is_decided` (seen failing on a233b21b). |
| 5 | Stopping an unrelated Thread discards a delivered grant (one global clear counter) | pre-existing in the rules engine; window now runs to the report | Not changed: listed. It fails toward asking again; the fix (per-Thread clear generations) is a rules-engine change of its own. |
| 6 | A quit after the hook reported `PassedOn` but before the report task ran writes `undelivered` | introduced P2, real | The report is kept with what it settles, attached before the agent is answered, and the quit reads it. `state.rs` `a_quit_reads_a_report_already_given`. |
| 7 | Two approvals for one host call id collapse in `gate_of_call` | pre-existing P3 | Not changed: listed. |

Order changed by finding 2: a late approval's `undelivered` is now written in its own job, so
`an_approval_that_lost_to_the_end_of_its_hold_is_not_the_last_word` reads `approved, undelivered,
unanswered` (the log ends on what the agent was told, #439); `gate_of_call` reads it the same.

---

# Approval path review

**NO-GO.** I found three introduced audit and Ledger regressions, two remaining quit races, and an existing grant invalidation problem whose exposure this change increases.

Reviewed `ef7ff580..a233b21b`, both commits individually, the plan, the surrounding production paths, and the relevant tests. Static review only. No files modified or tests executed.

## Findings

### 1. P2 — Quit can record the same approval as `undelivered` twice

**Introduced by `a233b21b`.**

[commands.rs:4453–4463](crates/tervin-app/src/commands.rs#L4453) · [commands.rs:4489–4505](crates/tervin-app/src/commands.rs#L4489) · [state.rs:1603–1607](crates/tervin-app/src/state.rs#L1603)

**Concrete input.** A Claude hook requests `rm -rf build/`. The person approves for the Task while SQLite is busy. The hold expires before the approval job resumes.

1. The recorder writes `approved` and inserts `Owed`.
2. Quit drains `owed` and queues its scoped `undelivered` row.
3. The recorder resumes. `release` returns `false` because the hold expired.
4. `holds.settle()` returns `None`. The resolver ignores that result.
5. The resolver queues its own scoped `undelivered` row.

Both rows can reach SQLite before quit completes.

The mutex makes removal exclusive, but the failed-send path does not require successful removal before writing its row.

**Fix.** Make ownership of the failed-delivery row exclusive to the path that successfully takes the obligation.

### 2. P2 — Quit can finish successfully with an approval still owed

**Pre-existing incorrect outcome, incompletely fixed by `a233b21b`.**

[state.rs:1603–1607](crates/tervin-app/src/state.rs#L1603) · [commands.rs:4447–4472](crates/tervin-app/src/commands.rs#L4447) · [recorder.rs:249–272](crates/tervin-app/src/recorder.rs#L249) · [lib.rs:1528](crates/tervin-app/src/lib.rs#L1528)

**Concrete input.** Hold a hook with a 60-second budget, block SQLite, approve, and begin quitting. Release SQLite one second into the quit wait.

1. `take_owed()` finds nothing because the approval job is still inside `rows.record`.
2. `Recorder::close` begins waiting for pending jobs.
3. SQLite becomes available. The job records `approved`, inserts `Owed`, and successfully wakes the waiter.
4. The hook remains silent.
5. The job completes. The recorder count reaches zero and `close` returns `true`.

Nothing drains the newly inserted obligation. Process exit leaves `approved` as the final row.

There is also a smaller race in [state.rs:3450–3454](crates/tervin-app/src/state.rs#L3450). A negative delivery report removes the obligation and is descheduled before calling `recorder.queue`. Quit can observe both an empty map and zero pending jobs during that interval.

The failed-send path has an equivalent gap between removing the obligation and the resolver queuing its fallback row.

**Fix.** Synchronize approval admission, settlement, and quit through a shared closing state. Keep responsibility for the row accounted for until its recorder job is registered.

### 3. P2 — Dropping a non-reporting waiter now loses its `undelivered` row

**Introduced by `31bd0508`.**

[state.rs:4026–4032](crates/tervin-app/src/state.rs#L4026) · [state.rs:3450–3452](crates/tervin-app/src/state.rs#L3450) · [commands.rs:4464–4468](crates/tervin-app/src/commands.rs#L4464) · [codex/app_server.rs:1159–1179](crates/agent-runtime/src/codex/app_server.rs#L1159)

**Concrete input.** Codex requests approval for a shell command. The person approves Once. The recorder successfully sends `HeldAnswer::Approved`, and the turn is interrupted before the arbiter consumes it. The cancellation branch wins `tokio::select!`.

The `Waiting` destructor retrieves `Approved` and calls `settle_approval(false)`. Codex used `decide`, so the resolver never inserted an `Owed` entry. Settlement returns immediately.

The audit ends at `approved`, although Codex received cancellation.

At `ef7ff580`, this branch called `unheard_late(None)` unconditionally and recorded the missing delivery.

**Fix.** Preserve the previous dropped-wait behavior for non-reporting waiters. Use the waiter’s reporting flag to distinguish this case from an obligation already settled by quit.

### 4. P2 — A blocked ACP refusal can lose an unrelated Thread’s Ledger Run

**Introduced by `a233b21b`.**

[acp/mod.rs:1164–1183](crates/agent-runtime/src/acp/mod.rs#L1164) · [acp/mod.rs:2160–2170](crates/agent-runtime/src/acp/mod.rs#L2160) · [state.rs:3821–3826](crates/tervin-app/src/state.rs#L3821) · [commands.rs:7101–7112](crates/tervin-app/src/commands.rs#L7101) · [ledger.rs:282–283](crates/tervin-app/src/ledger.rs#L282)

**Concrete input.** ACP Thread A stops consuming stdin while keeping its session alive. A large outstanding response fills the pipe. A permission request from A receives a policy denial. Meanwhile, Claude Thread B completes an unrelated, already recorded command with a call ID.

The new reporting path creates a global recorder promise for A’s refusal. Its response waits for the stdin mutex or writable pipe indefinitely.

After five seconds, B’s `recorder.settle()` times out. The application clears `finished_call`, persists the Block, and skips its Ledger Run. Replay also skips the persisted Block.

This reintroduces through ACP the same class of failure identified in the [previous review](specs/fix-security-17/review-round1.md). Previously ACP policy denials recorded their refusal without waiting for the pipe.

**Fix.** Separate quit accounting from the settlement barrier used by completed Blocks, or make the latter specific to the Thread and call being recorded.

### 5. P2 — An unrelated Thread stopping can discard a genuinely delivered grant

**Pre-existing in the rules engine, with a larger race window introduced by `31bd0508`.**

[policy.rs:1346–1347](crates/rules-engine/src/policy.rs#L1346) · [policy.rs:1417–1423](crates/rules-engine/src/policy.rs#L1417) · [policy.rs:1474–1488](crates/rules-engine/src/policy.rs#L1474) · [commands.rs:8599](crates/tervin-app/src/commands.rs#L8599) · [state.rs:3455–3456](crates/tervin-app/src/state.rs#L3455)

**Concrete input.**

1. Thread A receives a Task approval for `rm -rf build/`, capturing `cleared = 7`.
2. Its hook reads the approval.
3. The person stops unrelated Thread B. `clear_task_grants(B)` increments the global counter to 8.
4. A reports `PassedOn`.
5. `put_in_force_if` rejects A’s grant because its saved counter is 7.

A’s next identical request asks again. A Workspace approval suffers the same problem, even though stopping B would retain an already published Workspace grant.

Previously, a clear occurring after the successful in-process send could not discard that unrelated grant. The deferred publication extends the vulnerable interval through acknowledgement.

**Fix.** Use a global generation for `clear_all_grants` and a per-Thread generation for Task clears. Workspace grants should ignore Task clears.

### 6. P2 — Quit can classify an already reported approval as unheard

**Introduced by `a233b21b`.**

[state.rs:1603–1607](crates/tervin-app/src/state.rs#L1603) · [state.rs:3862–3865](crates/tervin-app/src/state.rs#L3862) · [hooks.rs:752–758](crates/agent-runtime/src/claude/hooks.rs#L752)

**Concrete input.** A hook acknowledges an approval. `report.send(Delivery::PassedOn)` succeeds. Quit drains `owed` before the spawned receiver task runs.

Quit writes `undelivered`. The receiver subsequently obtains `PassedOn`, finds no obligation, and does nothing.

This exceeds the plan’s accepted brief delay in grant publication. It leaves a permanently incorrect audit record even though the adapter had reported success before quit began.

**Fix.** Make the delivery result available to the shutdown settlement path, or establish a synchronized completion point between reporting and draining.

### 7. P3 — Gate interpretation remains ambiguous with multiple approvals for one host call

**Pre-existing limitation, retained by `a233b21b`.**

[store.rs:2297–2306](crates/block-engine/src/store.rs#L2297) · [hooks.rs:525](crates/agent-runtime/src/claude/hooks.rs#L525) · [claude/mod.rs:1465–1486](crates/agent-runtime/src/claude/mod.rs#L1465)

**Concrete input.** Two independently held requests carry the same Thread and host call ID. Both are approved Once, and both delivery failures arrive after the second approval.

```text
approved(once)
approved(once)
undelivered(once)
undelivered(once)
```

The reverse scan collapses both markers into one `approval_unheard` boolean. It skips the second approval and returns `EnforcedAllow` for the first, although neither was delivered.

The application generates distinct request IDs, but `gate_of_call` does not use them. The hook and control bridge also both accept a host-supplied `tool_use_id`.

The ordinary single-approval case is correct. This limitation requires overlapping evaluations sharing a host call ID.

**Fix.** Associate a delivery marker with the particular approval decision it qualifies. A counter alone would still leave out-of-order reports ambiguous.

## Answers to the six review questions

| Question | Assessment |
|---|---|
| 1. Duplicate or missing `undelivered` | **Yes.** Findings 1–3. Ordinary reporting settlement without quit is exclusive. |
| 2. Incorrect standing grants | **Yes.** Finding 5 loses valid grants. Reporting adapters otherwise require `PassedOn`. |
| 3. `owed` ownership and leakage | No ordinary wrong-waiter settlement found. Quit and indefinitely blocked ACP writes require attention. |
| 4. `gate_of_call` ordering | Correct for the intended single-approval histories. Legacy ambiguity and repeated-call limitations remain. |
| 5. ACP refusal sealing | The decision mapping is sound under the plan’s pipe-write definition. Its shared recorder promise introduces finding 4. |
| 6. Lock ordering | No lock-order deadlock found among the three named locks. |

### Grant and waiter details

- `before_held` installs the waiter and its reporting flag before publishing the pending request. [policy.rs:1306–1315](crates/rules-engine/src/policy.rs#L1306)
- `AskAgain` requires successful withdrawal, which excludes a concurrent successful resolution. Reevaluation generates a fresh UUID-backed request ID and transfers the delivery receiver. [state.rs:4094–4112](crates/tervin-app/src/state.rs#L4094)
- Expiry retains the waiter entry with its sender removed. A subsequent approval still recognizes the reporting adapter and fails delivery correctly outside the quit races.
- A matching Task clear or global clear correctly prevents a delayed grant from returning. Publication and clearing serialize under the grants write lock.
- Non-reporting adapters retain the pre-existing possibility of publishing a grant after a successful in-process send followed by an external transport failure. That behavior is explicitly retained by the plan.

An ACP approval can remain in `owed` indefinitely while its pipe write is blocked. Session shutdown releases it through the closing signal. I found no independent permanent leak after ordinary transport completion.

### Gate ordering

For one approval and one unanswered hold, the new reader gives the following results after all rows arrive.

| Decisions in chronological order | Result |
|---|---|
| `approved → unanswered → undelivered(scoped)` | `EnforcedUnanswered` |
| `unanswered → approved → undelivered(scoped)` | `EnforcedUnanswered` |
| `approved → undelivered(scoped) → unanswered` | `EnforcedUnanswered` |
| Any of those with the refusal’s own later unscoped delivery marker | `Observed` |
| `held → approved → undelivered(scoped)` | No decision |
| Legacy `approved → unanswered → undelivered(unscoped)` | `Observed` |

The final legacy result preserves the previous interpretation as specified. Historical rows lack sufficient information to reliably distinguish which decision that marker qualified.

### ACP Ledger semantics

[acp/mod.rs:2256–2263](crates/agent-runtime/src/acp/mod.rs#L2256) · [state.rs:3834–3845](crates/tervin-app/src/state.rs#L3834) · [state.rs:4085–4091](crates/tervin-app/src/state.rs#L4085)

| ACP outcome | Before | HEAD |
|---|---|---|
| Policy denial, successfully written | `EnforcedDeny` | `EnforcedDeny` |
| Human denial, successfully written | No refusal Run | `EnforcedDeny` |
| Unanswered, refusal successfully written | `EnforcedUnanswered` | `EnforcedUnanswered` |
| Denial or unanswered, failed write | Could seal a refusal without delivery | `undelivered`, no refusal Run |

The newly sealed human denial is a genuine behavior change despite the plan’s “sealed as it is today” wording. It is consistent with the chosen delivery semantics. A successfully written `cancelled` outcome also refuses the request.

One qualification matters for grants. The new [ACP success fixture](crates/agent-runtime/tests/acp_session.rs#L490) literally sleeps without consuming the answer. It establishes successful pipe acceptance. It cannot establish that the agent consumed the approval. That distinction is inherent in the plan’s chosen evidence of delivery.

### Lock ordering

The non-reporting path nests `grants.write()` → `waiting.lock()`. The reporting path releases `waiting` before acquiring `owed`, and `settle()` releases `owed` before `put_in_force()` acquires `grants`.

I found no corresponding reverse acquisition. The shutdown defects arise from gaps between separately synchronized operations.

## Merge recommendation

Address findings 1–4 and 6 before merging. Add deterministic tests that pause the resolver before and after `owe`, pause settlement between removal and recorder registration, cancel a non-reporting waiter with an approval already buffered, and block an ACP refusal while another Thread finishes a command.

The deferred-grant design is sound in principle. Its remaining correctness problem is ownership of the outstanding audit obligation during cancellation and shutdown.

**NO-GO**