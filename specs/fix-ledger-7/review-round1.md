# fix-ledger-7: review round 1 (Codex gpt-6.3-astra, read-only, of 2373538d)

**#679 is fixed for the reported ledger race.** I found no ordering in which the new retirement loop transfers a name or approval to another Block. I did find an introduced loss of correct attribution, and two pre-existing attribution problems that remain.

## Findings

### P2 — A genuine dispatch can lose its name after its runner has already accepted a Block

**Introduced by this commit.**

[origin.rs:615–624](crates/tervin-app/src/origin.rs#L615-L624) · [steprunner.ts:1260–1272](ui/src/lib/steprunner.ts#L1260-L1272)

The host examines every subsequent Block while the dispatch remains unreserved. The runner stops at its first qualifying Block.

**Concrete input**, all in one pane and directory, within five seconds.

1. While the shell is busy, external tool B queues `pwd`.
2. The person queues `sleep 1`.
3. Trigger A submits approved `pwd`.
4. B's `pwd` runs. The ledger correctly claims B. A's runner accepts that Block as its own and finishes.
5. The person's `sleep 1` runs.
6. A's genuine `pwd` runs.

**Expected:** B and A each retain their own name and decision.

**Actual:** Step 5 retires A. Step 6 records `Unresolved`, `Ungated`.

The base preserves both ledger claims when B's completion reaches the runner during the sleep. I reproduced the runner accepting B's Block and issuing no `notRun` call.

There is also a simpler workflow example. Queue a person's `ls` ahead of an approved workflow `pwd`, then cancel the workflow after submission but before `ls` starts. The base retains the genuine step's approval. This commit strips it.

The plan explicitly accepts conservative attribution loss, but its assertion that the cost is identical to the runner's report is incorrect.

### P1 — Reordered completion events can advance a sequence on the person's command

**Pre-existing, unchanged.**

[commands.rs:1338–1384](crates/tervin-app/src/commands.rs#L1338-L1384) · [steprunner.ts:922–970](ui/src/lib/steprunner.ts#L922-L970)

**Input:** Trigger A has steps `pwd`, `echo next`. Leave `echo ` at the prompt. Delay persistence of `echo pwd` until the person's successful `pwd` reaches the renderer first.

**Expected:** The runner interrupts at step one.

**Actual:** It accepts the person's Block, records its ID as step one's result, and submits `echo next`.

I reproduced this with the actual runner and simulated completion delivery. The new host logic protects the ledger from A's approval, but the runner still draws the wrong conclusion about execution.

### P1 — A later identical dispatch can still lend its approval to the person

**Pre-existing, unchanged.** This is the previous review's P1.3.

[origin.rs:625–634](crates/tervin-app/src/origin.rs#L625-L634) · [ctl.rs:1648–1672](crates/tervin-app/src/ctl.rs#L1648-L1672)

**Input:** A's approved `pwd` becomes `echo pwd`. After that finishes, external tool B submits `pwd`. The person subsequently runs `pwd` within B's window.

**Expected:** B's Block belongs to B. The person's Block carries no approval.

**Actual:** B consumes A's retired entry and becomes unresolved. The person's Block takes B's external identity and decision.

Retaining the queue position preserves this existing error. The new loop neither creates nor resolves it.

## Why the reported race is closed

| Ordering | Result |
|---|---|
| `echo pwd` finishes before the person's `pwd` | A is retired synchronously on the pump, before either worker matters. |
| Both commands arrive in one PTY chunk | The builder closes the preceding Block before opening the next. Reservation follows event order. |
| A is still `writing` when `echo pwd` finishes | A is retired. A subsequent matching reservation waits and consumes the retired result on success. |
| A's own matching Block already reserved it | The new loop skips it. |
| A write fails and `settle` searches again | The replacement must still satisfy `fits` and be unreserved. A retired replacement remains retired. |

The decisive invariant is that retirement changes neither eligibility nor queue position. [Origin::claimed](crates/tervin-app/src/origin.rs#L717-L731) suppresses the decision only after consumption. [record_claimed_block](crates/tervin-app/src/ledger.rs#L227-L249) preserves `Unresolved` and resolves the missing decision to `Ungated`.

## Host versus runner

| Difference | Consequence |
|---|---|
| `submittedAt` | JavaScript stamps before IPC at millisecond precision. Rust stamps during promotion at full precision. The runner can accept an earlier Block that Rust excludes. |
| Cancellation, timeout, pane loss | The runner stops listening. The host continues retiring pending entries. |
| Multi-line commands | `isThisStep` accepts a first-line spelling, but `stepLine` rejects embedded newlines before submission, including edits. No reachable regression through this route. |
| Empty command | Both treat an empty reported command as different from a valid step. Missing metadata can therefore cost attribution. |
| Agent Blocks | Managed agent Blocks use synthetic `thread:` pane IDs and their separate recorder. Ordinary Thread-tagged pane Blocks participate normally. |
| External dispatches | Both control-socket submission paths create `Actor::External`, excluded from retirement. Their Blocks can still retire renderer dispatches. |
| Clock differences | `Block::new` and promotion both use local `tervin_core::now()`. SSH clock skew is irrelevant. Transport delay can affect observation order. tmux control-mode output bypasses this BlockBuilder path. |

One further distinction is that `not_run` itself does not check `reserved`. A late renderer report can still suppress a waiting reservation. That behavior predates this commit.

## Verification and recommendation

`git diff --check` passed. **65 focused Rust tests and 38 UI tests passed**, including both new origin tests. I also replayed the differing completion orders through the runner. The read-only sandbox prevented 25 additional database-backed tests from creating temporary directories, and the approval request to rerun them failed.

I would correct the architecture's claim of equivalence and add regression coverage for cancellation and an already accepted matching Block followed by a mismatch.

For this commit's stated scope, the introduced P2 is a conservative loss that the plan explicitly permits. The two P1s deserve separate fixes. Neither is introduced by this change, and neither defeats the specific #679 ledger fix.

**GO**
## What was done (owner's rule: one review, fix what is introduced)

- **P2 (introduced): fixed.** Only the first Block that starts in a dispatch's pane after its write
  can retire it (`Origin::judged`), as only that Block ends its runner's wait. Test:
  `only_the_first_block_after_a_write_can_retire_it` (fails on 2373538d). The plan and
  docs/ARCHITECTURE.md now say "the first Block". Still different from the runner, and stated in
  the plan: a run cancelled, timed out or with its pane lost after its write, whose first Block is
  then a queued type-ahead line, loses its dispatch's name and approval. A lost name, never a moved one.
- **P1, sequence advances on the person's command (pre-existing, unchanged): standing.** The
  runner reads Blocks from `block://finished`, which per-Block workers emit out of order. Not
  in #679's scope (the ledger); it is about what the runner does next.
- **P1, later identical dispatch lends its approval (pre-existing, unchanged; fix-ledger-6 P1.3):
  standing.**
