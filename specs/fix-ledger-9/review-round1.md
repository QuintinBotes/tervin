# fix-ledger-9: review round 1 (Codex gpt-6.3-astra, read-only, of 359cb2e9)

# Design and correctness review

Reviewed `git diff 08bd2d7a..HEAD`, covering `84df55b5` and `359cb2e9`, against the plan and the previous review.

**NO-GO.** The renderer fixes both reported write-answer failures, but introduces a retirement regression. The ledger fixes the reported take and eviction examples under bounded conditions. The original expiry example still fails in production event order.

| Question | Verdict |
|---|---|
| #696 — rejected writes | Fixed for every rejected write promise, including `trigger_withheld`. |
| #696 — stalled answers | Fixed. Timeout, cancellation and observed pane loss remain effective. |
| #696 — every submission confirmed | Incomplete. An absent write target counts as success. |
| #697 — take | Fixed while the retirement record survives. |
| #697 — expiry | **Still broken in the original P1.4 example.** |
| #697 — eviction | Fixed for ordinary queue eviction, subject to a second eviction limit. |
| #697 — directory | The original return-to-directory example is fixed. Cross-directory attribution remains possible. |
| Lock order and promotion paths | Correct. |

## P1 findings

### P1.1 — A delayed write answer can suppress the renderer's retirement report

**Introduced by `84df55b5`.**

[steprunner.ts:916–942](ui/src/lib/steprunner.ts#L916-L942) · [steprunner.ts:1256–1280](ui/src/lib/steprunner.ts#L1256-L1280) · [origin.rs:685–694](crates/tervin-app/src/origin.rs#L685-L694)

Holding the `other` verdict also delays `ports.notRun`. That report carries independent evidence the host needs, precisely the reason it was restored after the previous review.

**Concrete input**

1. An approved workflow step submits `pwd`.
2. Between the renderer's `submittedAt` and the host's promotion of the dispatch, the person's queued `read -r answer` starts.
3. The host writes `pwd\r` successfully. `read` consumes it. Delay delivery of the successful IPC answer.
4. `read` finishes. The host excludes it because its start precedes `origin.at`. The renderer recognises the mismatch.
5. The person cancels the workflow before the write answer arrives.
6. Deliver the successful answer. Within five seconds, the person runs `pwd`.

**Base:** The workflow reports `notRun` at step 4, retiring its dispatch.

**HEAD:** Cancellation wins, the later answer cannot settle the wait again, and `notRun` is never called. The person's `pwd` can inherit the workflow's approval.

I reproduced the difference in retirement calls against both runner versions. A trigger also loses its report if cancellation wins before the successful answer.

Keep retirement reporting independent of whether the run is still waiting for its outcome. A confirmed successful write with an observed mismatch must still retire its origin after cancellation.

### P1.2 — The original P1.4 expiry input still moves B's name and decision onto A

**Pre-existing, incompletely fixed by `359cb2e9`.**

[origin.rs:588–597](crates/tervin-app/src/origin.rs#L588-L597) · [origin.rs:685–705](crates/tervin-app/src/origin.rs#L685-L705) · [commands.rs:1355–1374](crates/tervin-app/src/commands.rs#L1355-L1374)

The critical distinction is when retirement becomes known. `reserve` runs when a Block **finishes**.

| Time | Event |
|---|---|
| 0 s | A submits approved `pwd` behind the person's queued `sleep 6`. |
| 0.01 s | `sleep 6` starts. A has not been retired. |
| 4 s | External B submits `pwd`. `shadow` finds no retirement for A. |
| 6.01 s | `sleep 6` finishes. `reserve` retires A. B is excluded because the sleep started before B's write. |
| 6.02 s | A's genuine `pwd` starts. A is expired. B fits and remains unretired. |
| 6.03 s | A's Block takes B's external identity and decision. |

The new [expiry test](crates/tervin-app/src/origin.rs#L2253-L2281) calls `claim(sleep)` **before** dispatching B. It therefore supplies retirement information production does not yet possess.

Move B's dispatch before that `claim` to exercise the actual failure.

Retirement also needs to propagate to already-filed later dispatches within the dispatch-time window, including those that do not fit the Block causing retirement.

### P1.3 — Retirement history can itself be evicted inside five seconds

**Pre-existing attribution failure, incompletely fixed by the new design.**

[origin.rs:190](crates/tervin-app/src/origin.rs#L190) · [origin.rs:608–617](crates/tervin-app/src/origin.rs#L608-L617)

The second queue retains 32 retirements globally, irrespective of pane or age.

**Concrete input**

1. Queue a person's `true` and `sleep 4` ahead of A's `pwd`.
2. `true` finishes and retires A.
3. While the sleep runs, produce 32 other retired dispatches in other panes, evicting A from both queues.
4. B submits `pwd` in A's pane and directory before the sleep finishes.
5. A's genuine `pwd` takes B's identity and decision.

The new eviction test covers 32 **gates**, which do not consume retirement-history slots. It does not cover 32 retirements.

This is another residual inside the documented five-second window. A bounded history needs conservative behaviour on overflow.

### P1.4 — A retired dispatch can take another directory's dispatch

**Pre-existing. The exact directory example in the plan is fixed.**

[origin.rs:593–595](crates/tervin-app/src/origin.rs#L593-L595) · [origin.rs:690–699](crates/tervin-app/src/origin.rs#L690-L699)

**Concrete input**, all within five seconds.

1. In `/a`, the person queues `cd /b` and `sleep 1`.
2. A submits `pwd`, gated in `/a`.
3. The directory change finishes and retires A.
4. During the sleep, B submits `pwd`, correctly gated in `/b`.
5. A's queued `pwd` runs in `/b`.

A's retirement history is keyed to `/a`, so B escapes retirement. A's Block fits B and takes its actor and decision.

The original example now prevents a later person's `pwd` back in `/a` from inheriting A's approval. That narrower guarantee holds.

### P1.5 — No write can still count as a successful write

**Pre-existing, explicitly preserved by the new fallback.**

[steprunner.ts:919–926](ui/src/lib/steprunner.ts#L919-L926) · [TerminalPane.tsx:1713–1722](ui/src/components/TerminalPane.tsx#L1713-L1722) · [TerminalPane.tsx:2543–2549](ui/src/components/TerminalPane.tsx#L2543-L2549)

`submitStep` returns `undefined` when there is no writable target. The runner calls `wait.written()` in that case.

**Concrete input**

1. Start `pwd`, `echo next`.
2. Lose the supervisor while retaining the backend pane ID. `paneObservability` can still report `observed`.
3. `submitStep` returns `undefined`. No IPC write occurs.
4. Deliver an eligible matching successful Block, for example after reconnection to the same session.
5. The runner advances to `echo next`.

I reproduced the advance with the runner's actual port contract on both versions.

Treat `undefined` as submission failure or pane loss.

## P2 findings

### P2.1 — A withdrawn write extends retirement history

**Introduced by `359cb2e9`.**

[origin.rs:502–518](crates/tervin-app/src/origin.rs#L502-L518) · [origin.rs:535–540](crates/tervin-app/src/origin.rs#L535-L540)

1. A is retired at dispatch time 0.
2. At 4 seconds, identical B is retired at birth, but its write fails.
3. `withdraw` removes B from `origins`, leaving its retirement record.
4. At 8 seconds, identical C is successfully written.

C loses its legitimate actor and decision because of B, whose bytes never went. Repeated failures can extend that loss indefinitely.

A retirement created provisionally for a write should be retractable on withdrawal.

### P2.2 — The write acknowledgement has weaker semantics than the new explanation assumes

**Pre-existing transport limitation, with newly misleading reporting.**

[pty.rs:1076–1096](crates/terminal-core/src/pty.rs#L1076-L1096) · [daemon/client.rs:426–440](crates/terminal-core/src/daemon/client.rs#L426-L440) · [daemon/server.rs:437–451](crates/terminal-core/src/daemon/server.rs#L437-L451) · [tmux_control.rs:523–534](crates/session-manager/src/tmux_control.rs#L523-L534)

The renderer agrees with `write_in_order` about withdrawing a failed dispatch. The underlying transports provide different guarantees.

- In-process PTY queue rejection occurs before enqueueing any bytes.
- The daemon client can return success before the daemon subsequently refuses the input.
- tmux sends chunks of 128 bytes independently.

For example, submit a 200-byte step through tmux, successfully send the first chunk, then lose the connection before the second. The host withdraws the dispatch and HEAD reports that nothing was submitted, although part of the command may remain at the prompt.

Likewise, a daemon-side queue refusal after successful socket delivery can still leave the runner waiting for a matching person's Block. The renderer cannot detect that failure from the current IPC result.

### P2.3 — An unclaimed external Block can still be recorded as human

**Pre-existing, unchanged.**

[ledger.rs:144–149](crates/tervin-app/src/ledger.rs#L144-L149) · [origin.rs:2246–2250](crates/tervin-app/src/origin.rs#L2246-L2250)

In the new take test, let A's late Block consume retired B, then deliver B's genuine Block in an ordinary pane.

There is no remaining claim. `actor_of(None)` returns `Actor::Human`, with an ungated decision.

The plan says B's own Block names nobody. The actual row names the person. The test stops one Block too early to expose this distinction.

## P3 — Timeout wording

**Introduced by `84df55b5`.**

[steprunner.ts:582–587](ui/src/lib/steprunner.ts#L582-L587)

A Block can now arrive successfully while the write answer stalls. The timeout message still says no Block arrived. The message should distinguish an unconfirmed submission from a missing Block.

## What checked out

- Both matching and mismatched Block verdicts wait for a successful write promise.
- Every ordinary promise rejection terminates the run without advancing. `trigger_withheld` retains its intended behaviour.
- Timeout, cancellation and observed pane loss remain live while a verdict is held.
- The original P1.4 take example and ordinary gate-driven eviction example are covered.
- `record` with a pane, `write_in_order` and `written_to_a_pane` all invoke `shadow`. Immediate and approved control-socket submissions share the covered path.
- Lock acquisition consistently proceeds from `origins` to `retired`. The temporary history guard in `shadow` is released before `retire` reacquires it. I found no new deadlock or change to reservation ownership.
- I found no new persistent data deletion or ordinary successful-workflow regression.

## Verification

- **199 UI tests passed across 16 files**, including the runner, triggers, workflows, notebooks and run records.
- Replayed delayed answers, cancellation, pane loss, rejection and absent submission against the runner in memory, comparing HEAD with `08bd2d7a`.
- `git diff --check` passed.
- Rust conclusions are from source and event-order analysis. I did not run Cargo in the read-only sandbox.
- No repository files changed.

The immediate blockers are **P1.1**, which this branch introduces, and **P1.2**, which leaves one of the expressly targeted inputs unfixed. I would also correct the architectural residual-risk statement before accepting the protected ledger change.

**NO-GO**
## What was done (owner's rule: one review, fix what is introduced)

- **P1.1 (introduced): fixed.** `notRun` is now made by the wait once the write is known to have
  gone and the first Block was another command, even after a cancel or timeout. Test:
  `a_step_cancelled_before_its_write_is_answered_still_gives_up_its_dispatch` (fails before).
- **P1.2 (pre-existing, in #697's own input): fixed.** A retirement learnt late now retires the
  queued dispatches of that line and pane sent inside the window after it. The expiry test is in
  production order. Test: `a_retired_dispatchs_block_after_its_window_takes_no_later_dispatch`.
- **P1.3 (pre-existing): fixed.** Retirements are pruned by age (twice the window), not count.
  Test: `a_retired_dispatch_is_remembered_however_many_other_panes_retire_theirs`.
- **P1.4 (pre-existing): fixed.** The retirement note no longer carries the directory. Test:
  `a_retired_dispatchs_block_in_another_directory_takes_no_dispatch_sent_there`.
- **P1.5 (pre-existing): fixed.** A pane with no write target ends the run `not_decided`. Test:
  `a_step_with_no_way_to_write_does_not_advance_on_the_persons_block`.
- **P2.1 (introduced): fixed.** `withdraw` takes the dispatch's retirement note back. Test:
  `a_withdrawn_write_leaves_no_retirement_behind`.
- **P2.2 (pre-existing transport limits): standing.** "Nothing was submitted" is the host's own
  reading of a failed write (`withdraw`); a tmux chunked write that fails part way, or a daemon
  that refuses after acknowledging, can still differ. Not changed.
- **P2.3 (pre-existing): standing; wording corrected.** A later dispatch's own Block, after the
  retired one's late Block took it, is the person's (`actor_of(None)`); plan and docs now say so.
- **P3 (timeout wording): not changed.** A Block that arrived while the write's answer stalled
  times out with the ordinary "no Block arrived" sentence.
