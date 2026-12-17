**All six named cases are closed.** I found no P1 or P2 correctness regression in the reviewed paths. Two P3 test-quality findings remain.

I reviewed `24d6c40c..2d9880c3` against the plan and the documented round-seven cases, including locking, delivery and cleanup. My security assessment is limited to those documented cases.

## Original findings

| Finding | Grade | At `24d6c40c` | Result |
|---|---|---|---|
| 2 — Stale project approval | P1 | Present | **Closed** |
| 3 — Mixed-project busy tab | P1 | Present | **Closed** |
| 4 — First-contact key restriction | P1 | Present | **Closed** |
| 5 — Immediate key delivery | P1 | Present | **Closed** |
| 6 — Nested `ContainerUnconfirmed` | P1 | Present | **Closed** |
| 8 — Transient pending close | P2 | Present | **Closed** |

I retain the original review’s independent P1 assessment of the container cleanup issue, although the implementation plan labels it P2.

### 2. Stale project approval

Instance A has loaded an approved `launch-task task_1` allow. Instance B approves the same file with an additional deny.

A now supplies the complete project rule snapshot used by its decision. The additional deny makes the comparison fail, so the old project allow cannot authorize the launch. Reloading brings the deny into force.

The equality check is sound for parsed project rules because their IDs incorporate their position and root.

`policy.rs:1209–1258` · `project_rules.rs:95–97,518–526`

### 3. Mixed-project busy tab

P belongs to A, Q belongs to B, Q is running a command, and only A permits `close-tab`.

The request through P now visits both panes. Q lacks a named allow, so the request is refused before delivery. With both projects permitting the close, the normal path remains available.

`ctl/acting.rs:285–330`

### 4. First-contact key restriction

An unopened local project denies `send-key ctrl-z`. Its first request is `send-key up ctrl-z`.

Context construction now runs project discovery before individual previews. The second key refuses the entire sequence. A restriction belonging solely to an unrelated project no longer rejects the placed sequence.

The distinction between an explicit ask and a classifier-generated ask is preserved through `preview.rule`.

`ctl/acting.rs:399–428` · `policy.rs:1391–1396`

### 5. Immediate key delivery

An approved `send-key enter` waits while SQLite records its audit pair. The pane changes directory, changes host or begins reading a password.

The subsequent `unfit` check refuses delivery and records the unsuccessful outcome. The existing stop-only exception remains intact.

`ctl/acting.rs:150–175,565–575`

### 6. Nested container cleanup

Codex fails to record its client and cannot confirm container removal, returning `Dispatch(PossiblySent, ContainerUnconfirmed)`.

`RuntimeError::cause()` recursively unwraps the dispatch. `launch_error` consequently returns `container_unconfirmed`, the failure branch retains the checkout, branch and launch claim, and `launch_prepared` hands cleanup to the reaper.

`runtime.rs:104–109` · `work.rs:6235–6244,6741–6756,7315–7325`

### 8. Transient pending close

A busy `close-pane` passes its first preview, then its approval is withdrawn before the second decision.

Both decisions now use `preview_subject`. The second decision refuses the close without inserting a pending request.

`ctl/acting.rs:545–563,605–611` · `policy.rs:1379–1397`

## Locking and held acts

**No new lock-order problem found.**

- `decide` copies the project snapshot under the rules guard, releases that guard, and clones the vouch callback before invoking it.
- `reload` and `put_in_force` continue to record the edit outside the rules write guard.
- `meet` continues to install restrictions without reading approval from SQLite or acquiring the editing mutex. Its recorder queue retains the existing bounded shutdown exception.
- Individual key previews can now perform additional vouch reads, but these occur after placement and outside engine locks.

**Held delivery retains its behavior.** `deliver_act` still checks eligibility before and after the audit write, using the original pane ID, directory and host. The helper extraction changes the wording of the moved-prompt refusal. I found no change to delivery eligibility, approval scope or settlement.

`ctl/ask.rs:566–603`

## New findings

### P3 — The pending-set regression test depends on scheduling

**Introduced by this commit.** `ctl.rs:3483–3505`

The watcher repeatedly samples `pending_count()` while 300 requests execute. It can miss a short-lived insertion, and the test does not establish that the watcher ran during those requests.

Prefer a deterministic assertion at the pending-insertion boundary. The production implementation itself correctly avoids that boundary.

### P3 — The immediate-delivery test does not establish audit ordering

**Introduced by this commit.** `ctl.rs:3432–3461`

The test changes pane state according to callback invocation counts. It establishes that another check occurs, but would also pass if that check were moved immediately before the audit write.

Tie the state transition to the audit operation and add an explicit host-change case. That would exercise the ordering guarantee the fix depends on.

## Verification

`git diff --check` passed. The working tree remained clean. This was a static, read-only review. I did not compile or run the Rust tests.

For the specified commit and six documented cases, the remaining findings are non-blocking.

**GO**