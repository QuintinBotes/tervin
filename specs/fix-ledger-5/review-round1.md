# Design and correctness review

**NO-GO for the ledger changes. GO for #667.**

I reviewed `37c5f3ef..02bb21ec`, all four commits, the plan, the previous review, and the dispatch, Block delivery, ledger recording and approval paths.

| Issue | Verdict | Assessment |
|---|---|---|
| #666 item 1 — approved socket ordering | Partial | Write ordering is fixed. The new lock creates a gap after the final pane validation. |
| #666 item 2 — mismatched commands | No-go | Fixes the example in the plan, but can discard an unrelated dispatch and can leave the original defect intact. |
| #586 — slow socket writes | No-go | The slow failure is handled correctly. Reservations remain evictable, and settlement delays persistence and UI delivery. |
| #667 — cancelled confirmation | Go | The runner continues waiting and still requires a genuine approval. |

## P1 findings

### P1.1 — A person's type-ahead can retire another dispatch

**Introduced by `02bb21ec`.**

[origin.rs:586–613](crates/tervin-app/src/origin.rs#L586-L613)

**Input**

1. While the shell is busy, a person queues `echo pwd` followed by Return.
2. Before the shell starts that command, tool A submits `pwd`, followed by tool B submitting `pwd`. Both writes settle.
3. The shell reports `echo pwd`, `pwd`, `pwd` in that order, inside five seconds.

**Expected:** The first Run belongs to the person. The next two belong to A and B, each with its own decision.

**Actual:** `ends_with("pwd")` retires A when the person's `echo pwd` finishes. A's actual Block claims B's actor and decision. B's Block has no dispatch left.

The suffix establishes no relationship between the two writes. The base implementation preserved both dispatches in this sequence.

This is the most significant problem with the retirement design. Even adding a word-boundary check would leave this example broken.

### P1.2 — A reserved dispatch can be evicted and replaced by another tool's dispatch

**Introduced for settled writes by `193641ac`. Eviction of outstanding writes was pre-existing.**

[origin.rs:513–521](crates/tervin-app/src/origin.rs#L513-L521) · [origin.rs:609–653](crates/tervin-app/src/origin.rs#L609-L653) · [commands.rs:1338–1342](crates/tervin-app/src/commands.rs#L1338-L1342)

**Input**

1. A and B successfully submit `pwd` into the same pane before A's Block starts.
2. Add 30 gated origins, filling the queue with A at its front.
3. A's Block finishes. `reserve` marks A reserved. Delay its detached worker.
4. Record one more gated origin.
5. Run A's settlement worker before B's Block finishes.

**Expected:** A's reservation owns A's actor and decision. B remains available for B's Block.

**Actual:** `record` unconditionally pops A. `settle` interprets the missing reservation as a withdrawn write, finds B and consumes it for A. B subsequently loses its attribution.

At the base commit, claiming an already settled dispatch removed it under the same mutex acquisition. The new split opens this interval even for ordinary successful writes.

A settled reservation should carry its claimed data out of the queue immediately. A reservation awaiting a write also needs protection from eviction.

### P1.3 — An approved socket command can be sent after its pane has moved

**The validation race existed before. `47cf0b0a` introduces a potentially long wait inside it.**

[ctl/ask.rs:472–518](crates/tervin-app/src/ctl/ask.rs#L472-L518)

**Input**

1. Approve an external `pwd` in pane P, currently in `/work/a`.
2. Another pane's slow write holds `in_order`.
3. Both `unfit()` checks succeed. Delivery waits for the order lock.
4. An already-running command in P changes its directory to `/work/b`, and the host observes the change.
5. Release the order lock.

**Expected:** Delivery refuses the moved pane, as the approval promises.

**Actual:** Delivery writes without checking again. The resulting Block has cwd `/work/b`, while its origin carries `/work/a`. It fails `fits` and is recorded as human and ungated in an ordinary pane. That origin can subsequently claim a person's `pwd` back in `/work/a` within the window.

Repeat the final pane validation after acquiring the order lock.

### P1.4 — A stale dispatch can prevent the requested mismatch retirement

**Pre-existing misattribution, incompletely fixed by `02bb21ec`.**

[origin.rs:586–611](crates/tervin-app/src/origin.rs#L586-L611) · [origin.rs:692–708](crates/tervin-app/src/origin.rs#L692-L708)

**Input**

1. Tool A queues `true` behind a foreground command lasting over five seconds.
2. Its `true` Block starts outside the claim window and finishes. A remains in the queue.
3. Leave `echo ` at the prompt. A trigger submits approved `pwd`, producing `echo pwd`.
4. The person runs `pwd` within five seconds of the trigger's write.

**Expected:** The person's `pwd` has no trigger attribution or approval.

**Actual:** The retirement search selects the stale `true` dispatch. `echo pwd` does not end in `true`, so nothing is retired. The person's later `pwd` claims the trigger's actor and approval decision.

There is a second surviving case. If `echo pwd` finishes while the trigger's write is still marked `writing`, retirement is skipped and never reconsidered after `written()`.

Both cases retain the defect #666 item 2 intends to resolve.

## P2 findings

### P2.1 — Settlement can delay the UI finish event and lose a completed Run on quit

**The detached-worker shutdown race was pre-existing. `193641ac` substantially extends its exposure.**

[commands.rs:1321–1380](crates/tervin-app/src/commands.rs#L1321-L1380) · [lib.rs:1508–1530](crates/tervin-app/src/lib.rs#L1508-L1530)

**Input**

1. A socket write of `pwd` stalls for 20 seconds.
2. A previously queued, identical human command starts and finishes while the write is outstanding.
3. Its reservation waits for settlement.
4. Quit Tervin five seconds later.

**Expected:** The completed Block and Run survive shutdown. The renderer receives completion without waiting for an unrelated write to finish.

**Actual:** Settlement precedes `upsert_block`, ledger recording, capture persistence and `app.emit("block://finished")`. None has happened when the application exits. Shutdown drains the permission recorder, which does not own this detached worker.

If the application stays open, the renderer's finish event can be delayed for up to 30 seconds. The PTY pump and `ctl wait-block` remain responsive.

The defect is the placement of persistence and notification behind the wait. Dropping an unsettled attribution at the deadline is the intended behavior.

### P2.2 — Immediate socket submissions still timestamp before acquiring write order

**Pre-existing at `37c5f3ef`.**

[ctl.rs:1642–1660](crates/tervin-app/src/ctl.rs#L1642-L1660)

**Input**

1. Another dispatch holds the order lock.
2. Tool B submits `sleep 2`, timestamps it, registers its expected Block and waits for the lock.
3. A person's already queued `sleep 2` starts.
4. Release the lock. B writes before the person's command finishes.

**Expected:** The person's Block cannot claim a dispatch written after it started.

**Actual:** B's origin carries the timestamp from before the lock wait. The person's Block satisfies `fits` and consumes B's actor and decision. B's actual command loses them.

The approved socket path correctly stamps inside the lock. The immediate path still needs the equivalent change, including the Block expectation.

## What checked out

- **Approved socket ordering.** Filing, writing and settling now share the order lock with renderer submissions and immediate socket submissions. Two successful approved writes cannot reverse their publication order independently of their write order.
- **Slow failure handling.** A write withdrawn after 1.5 seconds no longer attributes the person's identical Block to the failed tool. The condition-variable wait releases the origins mutex. I found no new lock cycle in the claim path.
- **Block ordering.** Reservation occurs synchronously in finish order. Ordinary later Blocks skip reserved entries. Worker scheduling alone cannot swap two retained reservations.
- **Ledger recording.** Actor and decision remain paired in `Claimed`. The ledger reads the exact decision ID and persists the resulting `Gate`. No schema or seal-format change is involved.
- **Step approvals.** `unconfirmed`, `unavailable` and `once_only` keep the waiter subscribed. Denial still stops submission, edits are gated again, cancellation retains cleanup, and a matching `approved` result preserves the origin. I found no new path that submits a held step without approval.

## Verification

- **Passed** — all 34 tests in `ui/src/lib/steprunner.test.ts`, using Vitest's thread pool with caching disabled.
- **Passed** — `git diff --check 37c5f3ef..HEAD`.
- **Blocked** — Cargo could not open `target/debug/.cargo-build-lock` in the read-only sandbox. The Rust findings are based on source inspection and explicit interleavings.
- **Unchanged** — no files modified.

**Recommendation:** Keep #667 and the ordered-write mechanism. Before merging the ledger changes, address reservation ownership and pane revalidation, and replace suffix-only retirement with evidence that ties a dispatch to the command the shell actually started.