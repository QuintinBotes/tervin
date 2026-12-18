# fix-ledger-8: review round 1 (Codex gpt-6.3-astra, read-only, of 9369c7cb)

# Design and correctness review

Reviewed all three commits in `origin/fix-ledger-7..HEAD`, ending at `9369c7cb`, against the plan and both previous reviews.

**The two reported examples are fixed. The broader guarantees are not.** I found three P1 regressions, including one caused by removing `pty_write_not_run`.

| Question | Verdict |
|---|---|
| #689 — first Block in shell order | Correct with reliable, ordered starts and an accurate submission boundary. Both assumptions have exceptions. |
| #690 — retirement propagation | Correct for the retained, matching queue entries. Attribution can still move between dispatches. |
| External dispatches | Both submission paths now participate. Genuine external commands can lose attribution. |
| Removing `notRun` | Unsafe. The renderer and host have different submission boundaries. |

## P1 findings

### P1.1 — A command started before the host write can advance the sequence

**Introduced regression in event selection. The underlying timestamp discrepancy is pre-existing.**

[steprunner.ts:899–906](ui/src/lib/steprunner.ts#L899-L906) · [steprunner.ts:1244–1270](ui/src/lib/steprunner.ts#L1244-L1270) · [origin.rs:466–484](crates/tervin-app/src/origin.rs#L466-L484)

The renderer sets `submittedAt` before invoking IPC. Rust establishes the dispatch timestamp after acquiring `in_order`. These timestamps can differ substantially.

**Concrete input**

1. A workflow contains `pwd`, `echo next`.
2. The person has queued `pwd` followed by Return and then `echo ` while the shell is busy.
3. The runner timestamps submission. Its host write waits behind another write.
4. The person's `pwd` starts. The renderer receives its start.
5. The host promotes and writes the workflow's `pwd`, which runs as `echo pwd`.
6. The renderer receives the start of `echo pwd`, followed by its finish, followed by the delayed successful finish of the person's `pwd`.

**Base:** Interrupts on `echo pwd`.

**HEAD:** Pins the person's Block, ignores `echo pwd`, and submits `echo next`.

I reproduced this event sequence against both versions of the runner. Every start was delivered in shell order.

The ledger can correctly distinguish the earlier Block in this example. The runner cannot. Millisecond rounding in JavaScript creates a smaller version of the same discrepancy even without lock contention.

### P1.2 — A missing start can make the runner ignore the correct finish

**Introduced for this delivery order. The finish-only fallback also preserves the original #689 failure.**

[steprunner.ts:478–492](ui/src/lib/steprunner.ts#L478-L492) · [steprunner.ts:1257–1271](ui/src/lib/steprunner.ts#L1257-L1271) · [api.ts:6648–6669](ui/src/lib/api.ts#L6648-L6669) · [commands.rs:1306–1308](crates/tervin-app/src/commands.rs#L1306-L1308)

`first ??= block.id` accepts either event type. Once set, no evidence from another Block can correct it.

Let A be the step's `echo pwd` and B the person's subsequent `pwd`.

| Renderer delivery order | HEAD |
|---|---|
| Start A, start B, finish B, finish A | Correctly interrupts |
| Start B, finish A, finish B, with start A lost | **Advances on B** |
| Finish B, start A, start B, finish A | **Advances on B** |
| Start A, start B, finish B, with finish A lost | Waits until timeout |

I reproduced these results. In the second row, the base correctly interrupts on A.

The missing-event case has a concrete failure path. The host discards `app.emit` errors. Additionally, `api.on` resolves a failed subscription with a no-op unsubscribe. If the start subscription fails while the finish subscription succeeds, `Promise.all` succeeds and the runner submits with exactly the old finish-only behaviour.

I found no ordinary PTY producer that deliberately reverses starts. A complete stream of ordered starts, with each start preceding its finish, handles #689 correctly.

**Recommendation:** Refuse submission if either subscription fails. Ultimately, have the host identify the first eligible Block for the dispatch and communicate its ID to the runner.

### P1.3 — Removing `notRun` can leave an interrupted trigger's approval claimable

**Introduced by `9369c7cb`.**

[steprunner.ts:940–941](ui/src/lib/steprunner.ts#L940-L941) · [origin.rs:479](crates/tervin-app/src/origin.rs#L479) · [origin.rs:603–610](crates/tervin-app/src/origin.rs#L603-L610)

This is the counterexample to the plan's assertion that the renderer's report only repeated the host's judgement.

**Concrete input**

1. Trigger A is approved to submit `pwd`.
2. The renderer timestamps submission. Its IPC write waits for the host's write lock.
3. A person's queued `read -r answer` starts in that interval.
4. The host promotes A and writes `pwd\r`. `read` consumes those bytes as input.
5. `read` finishes. The host excludes its Block because it started before `origin.at`.
6. The renderer accepts the Block as eligible because it started after `submittedAt`, detects the mismatch and interrupts.
7. Within five seconds, the person runs `pwd`.

**Base:** The renderer reports A through `pty_write_not_run`. Allow that report to complete before step 7. The person's Block consumes a retired entry and is unresolved and ungated.

**HEAD:** A remains unjudged and claimable. The person's `pwd` takes A's trigger name and approval.

The same problem can occur with another foreground program consuming the submitted line.

Removing the renderer's unrestricted retirement capability is desirable. Removing its last piece of independent evidence requires reconciling these two submission boundaries first.

### P1.4 — A later dispatch can still name an earlier retired dispatch's genuine Block

**Pre-existing, incompletely fixed by #690.**

[origin.rs:603–628](crates/tervin-app/src/origin.rs#L603-L628) · [origin.rs:728–744](crates/tervin-app/src/origin.rs#L728-L744)

Propagation protects dispatches already eligible when the retired entry is consumed. It cannot protect a dispatch written afterwards.

**Concrete input**, one pane and directory, all within five seconds.

1. While the shell is busy, the person queues `true` and `sleep 1`.
2. Trigger A submits approved `sleep 1`.
3. The person's `true` starts and finishes. A is retired.
4. The person's `sleep 1` starts.
5. External tool B submits `sleep 1` while that command is running.
6. The person's `sleep 1` finishes and consumes retired A. B does not fit because its write came after this Block started.
7. A's genuine `sleep 1` starts and finishes.
8. B's genuine `sleep 1` runs.

At step 7, **A's Block takes B's external identity and decision**. At step 8, B's genuine Block falls through to the ordinary human default.

This requires neither eviction nor reordered workers.

Two other paths expose the same limitation.

- **Expiry.** Queue a person's `sleep 6`, then A's `pwd`, before the sleep starts. Submit B's `pwd` four seconds into the sleep. When A's actual `pwd` starts, A is retired and outside its five-second window. B is eligible and names A's Block.
- **Eviction.** Retire a queued A while its genuine command is still waiting. File enough gated origins to evict A, then submit identical B before A starts. A's Block consumes B.

The new loop is conservative where it runs. The stronger architectural claim that no other dispatch moves onto an unrelated Block remains false.

### P1.5 — A retired workflow step can still label an external command as human

**Pre-existing, unchanged.**

[origin.rs:711–724](crates/tervin-app/src/origin.rs#L711-L724) · [ledger.rs:144–149](crates/tervin-app/src/ledger.rs#L144-L149)

1. A human-initiated workflow step submits `pwd` into `echo `.
2. `echo pwd` retires its `Actor::Human` origin.
3. External tool B submits `pwd` in the same pane and directory.
4. B's genuine Block consumes the retired workflow entry.

The new propagation retires B, but `Origin::claimed` still returns `Actor::Human` for the consumed entry.

The Run therefore says the person executed B's command. Its approval is suppressed, but the actor is wrong.

The assumption that a retired step's Block belongs to a person either way excludes precisely the other-dispatch case #690 now recognises. A retired human origin needs an unresolved outcome when an unattended dispatch could have produced that Block.

### P1.6 — An unsuccessful write can still advance a workflow

**Pre-existing, unchanged.**

[steprunner.ts:901–929](ui/src/lib/steprunner.ts#L901-L929)

1. Start a workflow containing `pwd`, `echo next`.
2. The first `pty_write` rejects with an ordinary `pty_write` error, such as a full input queue.
3. The pane remains observed.
4. The person runs `pwd` successfully.

The rejection handler treats only `trigger_withheld` as a refusal. Other failures generate a rejected promise while leaving the Block wait active.

I replayed this against both versions. Both submitted `echo next` after the person's successful Block, despite the first workflow write having failed.

## P2 findings

### P2.1 — An external tool's genuine command can lose its identity and decision

**Introduced by `2586c77b`. Conservative attribution loss.**

[origin.rs:603–610](crates/tervin-app/src/origin.rs#L603-L610) · [ctl.rs:1648–1686](crates/tervin-app/src/ctl.rs#L1648-L1686) · [block_watch.rs:181–194](crates/tervin-app/src/block_watch.rs#L181-L194)

1. A person queues `sleep 1` while the shell is busy.
2. Tool B submits approved `pwd` before that sleep starts.
3. The sleep starts and finishes.
4. B's `pwd` starts and finishes within the submission window.

The base records B's external identity and decision. HEAD retires B on the sleep and records B's genuine Block as unresolved and ungated.

The socket can nevertheless return the **correct Block ID** for B. `BlockWatch` independently matches the oldest expectation with the same pane and command.

Both immediate and subsequently approved socket deliveries now participate in retirement. Their timestamps are taken inside `in_order`, which preserves the previous lock-order correction. The immediate path still stamps before `expect`, origin registration and the actual write. An unrelated Block starting during that interval can therefore produce the same attribution loss.

This is a defensible conservative cost, but it extends beyond the identical-dispatch cost documented in the plan.

### P2.2 — A trigger can wait indefinitely after receiving its Block

**Pre-existing, unchanged.**

[steprunner.ts:921–929](ui/src/lib/steprunner.ts#L921-L929) · [steprunner.ts:1133–1147](ui/src/lib/steprunner.ts#L1133-L1147)

1. Submit a trigger command whose write promise remains pending.
2. Deliver its matching start and successful finish.
3. Cancel the trigger or advance beyond its configured timeout.

Receiving the finish settles the Block wait and removes the timer and cancellation handler. The driver then awaits `answered` without a bound.

I reproduced the pending outcome after both cancellation and timeout. This requires a stalled write answer. I found no indefinite wait caused solely by reordering a complete set of Block events.

## Reservation and settlement review

| Path | Assessment |
|---|---|
| `Held::Taken` | Correct propagation before removal. Delayed workers cannot change the captured claim. |
| `Held::Waiting` | Correct propagation before reservation. Later Blocks skip the reserved entry. |
| Failed write and re-look | `settle` does not repeat propagation. Under normal serialized production writes, the failed writing entry is the newest dispatch, so a later eligible replacement cannot ordinarily exist. I found no independently reachable regression here. |
| Eviction | Reserved entries remain protected. Unreserved retired entries can disappear before their genuine Blocks arrive, as in P1.4. |
| Five-second window | Full-precision eligibility remains correct. Expiry can nevertheless expose a later dispatch to an earlier command. |
| Different panes | Correctly isolated by both judgement and `fits`. |
| Different directories | Propagation uses exact cwd matching. First judgement compares only the command. A same-line Block in the wrong directory can mark an origin judged while leaving it claimable back in its original directory. |
| Managed agent Blocks | Synthetic `thread:` pane IDs and separate recording prevent them from participating in ordinary pane attribution. |

One remaining directory counterexample is an external `pwd` filed in `/a` while an already-running command changes to `/b`. Its genuine `pwd` starts in `/b`, marks the origin judged, and fails `fits`. Return to `/a` and run `pwd` within five seconds. The person's command takes the external decision. **P1, pre-existing.**

## Verification

- Read the requested plan and both historical reviews in order.
- Ran the requested `git diff` and `git log`. `git diff --check` passed.
- **111 UI tests passed across seven files**, including all 35 `steprunner.test.ts` tests.
- Replayed the event-order, write-failure and stalled-answer cases against the base and HEAD runners in memory.
- Rust tests could not run because the read-only sandbox denied Cargo's build lock. The Rust findings are from source and execution-order analysis.
- No repository files changed.

The immediate blockers are P1.1–P1.3. I would establish one host-owned submission boundary and Block selection shared by the runner and ledger, and resolve the mixed-actor ambiguity before accepting the stronger #690 guarantee.

**NO-GO**
## What was done (owner's rule: one review, fix what is introduced)

- **P1.3 (introduced by 9369c7cb, removing `pty_write_not_run`): fixed by taking the removal out.**
  The removal was optional (brief item 3, "if it falls out naturally"), and it does not: the
  runner's write boundary is earlier than the host's. `pty_write_not_run`, the runner's `notRun`,
  their tests and mocks are back; docs/ARCHITECTURE.md says why the report stays.
- **P1.5 (pre-existing, inside #690's own case): fixed.** A retired dispatch's Block is
  `unresolved` for a step too, as it may be a later dispatch's. Test:
  `a_steps_retired_dispatch_names_nobody_as_another_dispatch_may_have_taken_it` (fails before).
- **P1.1 (read as pre-existing): standing.** The runner's boundary `submittedAt` is taken before
  the IPC, which predates this change (#534). In the reviewer's input the person's `pwd` runs to
  completion before `echo pwd` starts, so its finish is normally announced first and the base
  runner advances on it as well; the base interrupts only when that finish is delayed past
  `echo pwd`'s. The change moves which delivery order fails inside that window, not whether the
  window exists. Closing it needs the host's write boundary in the renderer.
- **P1.2: not changed.** Rows 2 and 3 need a lost or reordered `block://started` (emitted on the
  PTY pump, before the same Block's `block://finished`); no producer does that. A failed `started`
  subscription leaves exactly the base's finish-only behaviour (the fallback), never worse.
- **P1.4 (pre-existing, narrowed): standing.** A dispatch written after the Block that took a
  retired one started can still be taken by the retired dispatch's own late Block (also by expiry
  or eviction of the retired entry). Docs now say so.
- **P1.6, P2.2, the directory case (pre-existing, unchanged): standing.**
- **P2.1 (introduced): kept, read as the behaviour #690 asks for.** A control-socket dispatch whose
  first Block after the write is another command (a person's type-ahead) now loses its name, as a
  trigger's already did; a lost name, never a moved one.
