# fix-ledger-6: review round 1 (Codex gpt-6.3-astra, read-only, of 4e36627e)

Reviewed `4e36627e` against `origin/fix-ledger-5`, including the full origin queue implementation, both IPC commands, Block delivery, the step runner and the ledger recorder. Read-only review. `git diff --check` passed. I did not run the test suites.

| Question | Verdict |
|---|---|
| 1. Does retirement preserve every other Block's claim? | **Yes**, for the same ordering of queue operations. |
| 2. Does it close #666 item 2 end to end? | **No.** The retirement can arrive too late. |
| 3. Does the renderer gain new attribution capabilities? | **Yes**, selective suppression while preserving queue position. |
| 4. Other correctness issues? | **Yes.** A genuine trigger command can now be attributed to the person. |

## P1.1 — A genuine trigger command can be sealed as the person's

**Introduced by this change.**

[steprunner.ts:941–945](ui/src/lib/steprunner.ts#L941-L945) · [origin.rs:618–626](crates/tervin-app/src/origin.rs#L618-L626) · [ledger.rs:144–149](crates/tervin-app/src/ledger.rs#L144-L149)

**Input**

1. In an ordinary pane, a person queues `sleep 1` followed by Return while the shell is busy.
2. Before the shell starts that command, trigger A submits an approved `sleep 2`.
3. Both commands start within the five-second claim window.
4. The person's `sleep 1` finishes. Its Block reaches the runner while `sleep 2` is running.
5. The runner reports `other` and successfully retires A.
6. A's genuine `sleep 2` finishes.

**Expected:** A's Block carries A's name and approval.

**Actual:** A's Block consumes the retired entry and receives `None`. The ledger seals it as `Actor::Human`, `Gate::Ungated`. The [Ledger UI](ui/src/surfaces/ledger/useLedger.ts#L37-L38) displays **You**.

The base implementation correctly attributes A's Block in this sequence.

This is the distinction the plan misses. Losing a dispatch is itself a wrong attribution in an ordinary pane. The existing [architecture rule](docs/ARCHITECTURE.md#L2595-L2599) explicitly identifies this as unacceptable.

The new Rust test at [origin.rs:1885–1912](crates/tervin-app/src/origin.rs#L1885-L1912) actually establishes the problematic queue result. It stops before checking what the ledger records.

**Recommendation:** Preserve a distinct result for a consumed retired dispatch so the recorder can represent ambiguity with `Actor::Unresolved`. Returning `None` discards the information needed to distinguish this case from ordinary human input.

## P1.2 — The person's `pwd` can still claim the trigger's approval

**Pre-existing defect, incompletely fixed.**

[commands.rs:1333–1384](crates/tervin-app/src/commands.rs#L1333-L1384) · [origin.rs:607–627](crates/tervin-app/src/origin.rs#L607-L627) · [steprunner.ts:922–945](ui/src/lib/steprunner.ts#L922-L945)

**Input**

1. Leave `echo ` at the prompt.
2. Trigger A submits approved `pwd`. The write succeeds and settles.
3. The shell finishes `echo pwd`. The PTY pump reserves nothing and launches its persistence worker.
4. Delay that worker, for example behind SQLite activity.
5. The person submits `pwd` in the same pane and directory within five seconds.
6. The PTY pump processes this second finished Block before the first worker emits `block://finished`.
7. The first worker eventually emits its event and the renderer calls `pty_write_not_run(A)`.

**Actual:** At step 6, `reserve` removes A and returns `Held::Taken` containing its actor and decision. At step 7, `not_run` finds nothing. The person's Run is sealed under A with A's approval.

There are three independent timing problems.

- Reservation happens on the PTY pump before persistence, whereas the renderer hears about the mismatch after persistence, ledger recording and capture writing.
- Finished events come from independent workers. The person's matching `pwd` can reach the renderer first, ending the wait successfully without any retirement call.
- A trigger additionally awaits its write answer before reporting `other`. The new IPC itself is fire-and-forget.

[beginBlockWait](ui/src/lib/steprunner.ts#L1259-L1273) correctly subscribes before submission, but that guarantees listener registration only. It establishes no ordering between retirement and the host's next reservation.

The fix works when retirement reaches the queue in time. Neither new test exercises the competing ordering.

**Recommendation:** Establish ordering at the host's claim boundary. Awaiting the new IPC in the renderer alone cannot repair a dispatch already removed by `reserve`.

## P1.3 — Retirement leaves a later identical dispatch available to claim a person's command

**Pre-existing misattribution, still present even when retirement succeeds promptly.**

[origin.rs:610–626](crates/tervin-app/src/origin.rs#L610-L626)

**Input**

1. A's approved `pwd` runs as `echo pwd`.
2. The runner successfully retires A.
3. External tool B submits `pwd` in the same pane and directory.
4. B's `pwd` finishes and consumes A's retired entry.
5. The person runs `pwd` within five seconds of B's dispatch.

**Actual:** B's genuine Block is recorded as human and ungated. The person's Block takes B's external identity and decision.

Without this change, B's Block would have taken A's identity and the person's Block would still have taken B's. Retirement preserves that second claim exactly, which illustrates both the correctness and the limitation of the queue invariant.

This is a distinct residual case from the IPC race. It requires successful retirement and no unusual scheduling.

## P1.4 — The renderer can selectively suppress an existing dispatch while retaining its position

**Introduced capability. The broader ability to interfere with attribution already existed.**

[commands.rs:1964–1967](crates/tervin-app/src/commands.rs#L1964-L1967) · [origin.rs:570–580](crates/tervin-app/src/origin.rs#L570-L580)

**Input**

1. Trigger A and external tool B have successfully written the same command to one pane, in that order. Both dispatches remain pending.
2. The renderer reports A as not run despite no mismatching Block having occurred.
3. Both genuine commands finish in order.

**Actual:** A's Block becomes human and ungated. B retains its correct identity and decision.

The host accepts any existing non-external dispatch ID. It verifies neither the reporting runner nor the pane, the mismatch, or even whether the dispatch has been written.

The distinction from the existing IPC is important. A renderer could already omit an origin when submitting its own bytes. Also, [write_in_order](crates/tervin-app/src/origin.rs#L460-L485) already settles or withdraws a supplied ID even when that invocation did not promote it. Those are existing weaknesses. The new operation adds selective suppression after successful submission while preserving the original queue position.

The `Actor::External` exclusion works for direct retirement. I found no path through the new flag that directly retires an external entry or changes its eligibility.

## P3 — The new ordering test depends on wall-clock scheduling

**Introduced.**

[origin.rs:1890–1905](crates/tervin-app/src/origin.rs#L1890-L1905)

The test constructs Block timestamps relative to `at`, captured before either `write_in_order` call. Both writes replace their dispatch timestamps with a fresh `now()`. A sufficiently long scheduling pause can put the synthetic Blocks before their dispatches.

Capture the Block time reference after both writes settle.

## Queue invariant

The host-side implementation of retirement itself is sound for the narrow invariant in question 1.

| Path | Effect of retirement |
|---|---|
| `reserve` | Selects the same oldest eligible entry. Removes it before filtering its result. |
| Writing dispatch | Sets `reserved` and returns `Waiting(id)` exactly as before. |
| `settle` | Removes the same entry before suppressing its claim. |
| Re-look after withdrawal | Uses the unchanged `!reserved && fits(block)` predicate. A retired replacement still consumes the slot. |
| Eviction | Uses the same oldest unreserved entry. Retirement changes neither queue length nor eviction eligibility. |
| `write_in_order` | Preserves the flag during promotion and reordering. Settlement and withdrawal are unchanged. |
| Timeout | Removes the same unsettled entry and returns `None`. |

The only reads of `retired` that affect claiming occur **after removal**. Consequently, inserting a retirement into an otherwise identical execution cannot move another dispatch forward. I found no counterexample to that property.

The problem is what the product concludes from it. Preserving other claims does not establish that those claims were correct, that retirement arrived in time, or that the consumed Block can safely be attributed to the person.

**NO-GO**
## What was done (owner's rule: one review, fix what is introduced)

- **P1.1 (introduced): fixed.** A consumed retired dispatch is recorded as `Actor::Unresolved` and
  `Ungated`, never as the person and never with the dispatch's approval; a step's stays `human`.
  Tests: `a_dispatch_retired_by_its_runner_moves_no_other_dispatchs_name` (A's late Block is
  unresolved, B's is B's), `a_dispatch_its_runner_saw_run_as_another_command_names_no_later_block`,
  `a_steps_retired_dispatch_is_still_the_persons_without_its_approval`.
- **P1.2 (pre-existing, narrowed): standing.** The retirement can reach the queue after a person's
  identical Block was already reserved there, when the first Block's persistence worker is slower
  than the person's next command. Before the change it was claimed every time; now only in that
  race. Closing it needs ordering at the claim boundary (holding claims for a pane until its
  runner has spoken), which is more mechanism than the issue asked for.
- **P1.3 (pre-existing, unchanged): standing.** After a retirement, a later identical dispatch B
  to the same pane within the window has its own Block take the retired entry (now unresolved,
  before: A's name) and the person's next identical line takes B. The second half is exactly the
  baseline; the first half is better than the baseline.
- **P1.4 (introduced capability): not changed.** The renderer can mark any non-external dispatch
  retired. With P1.1's fix that makes a Block unresolved, never a wrong name, and the renderer
  could already file its own writes under nobody by omitting `origin`, or leave a step unsent.
  Read as the behaviour the issue asks for (the runner retiring its own dispatch).
- **P3 (introduced): fixed.** The new tests take the Blocks' time after the writes.
