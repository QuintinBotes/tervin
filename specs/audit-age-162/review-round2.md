# Review of #162 — audit retention

Reviewed `git diff origin/v3-p4-models...HEAD`, from `20b1c53a` to `d59739d6`, including the plan, first review and unchanged production callers.

**The in-place erasure is sound for both gate lookups. The subsequent deletion can still permanently falsify a Run, including recording an approval that never reached the agent.** That is the principal blocker.

The requested deletion policy is reasonable. The findings concern how it is implemented.

## P1 — Data loss or false records

### 1. Deleting a correction can resurrect an approval

**Introduced by this branch.**

`crates/block-engine/src/store.rs:2703–2736,2753,2790–2793`  
`crates/tervin-app/src/tasks.rs:299–304`  
`crates/tervin-app/src/ledger.rs:323–337`

Consider these decisions for one Thread and call, in insertion order.

| Decision | Scope |
|---|---|
| `approved` | `once` |
| `undelivered` | `once` |

The second row says the agent never heard the approval. Together they correctly produce no effective allowance.

I reproduced this sequence using the branch's SQL in SQLite:

1. Both rows are beyond the deletion cutoff. Another 999 expired rows have newer timestamps.
2. SQLite uses `audit_ts` in descending timestamp order. The first batch deletes those 999 rows and `undelivered`.
3. `approved` remains until the next batch.
4. A non-refused completion, including a replay without a persisted Block, arrives during the pause. `gate_of_call` now returns `EnforcedAllow`.
5. The Ledger seals that answer permanently.

Quitting after the first commit extends the inconsistency until another successful prune.

A backward clock adjustment makes the same problem possible **without a batch boundary**. Write the approval on December 1, set the clock back to January 2 for its correction, then prune on December 24 with the default window. Only the correction is deleted.

The analogous `denied` followed by `delivered` can suppress a Run that should have been recorded as `Observed`.

This contradicts `specs/audit-age-162/plan.md:25–26`, which says expiry can only understate what happened.

### 2. A short command can lose its gate permanently

**Introduced by this branch.**

`crates/block-engine/src/store.rs:2783–2795,4063–4068`  
`crates/tervin-app/src/ledger.rs:224–227,323–327`

1. A workflow receives an allowance and starts a command.
2. The machine clock moves forward 121 days.
3. Another Tervin starts against the same database with the default retention setting.
4. The command's decision is erased and deleted in the same transaction.
5. The clock is corrected and the command finishes.

The Run says `Ungated`. An agent call can instead say `Observed`. Both have precise, false meanings under `crates/block-engine/src/run.rs:149–173`.

This also affects the base build running alongside the new build. Both accept schema version 4.

No clock adjustment is necessary for an old replay. The existing adoption path at `pane_agents.rs:226–235,292–315` can reread a transcript from the beginning. `agent_blocks.rs:345–347,425–438` suppresses a replay only when its Block already exists.

The 90-day allowance postpones round one's lifetime problem. It does not establish that the evidence is no longer needed.

### 3. A reused rowid can erase a newly written entry

**Introduced by this branch.**

`crates/block-engine/src/store.rs:2752–2757,2783–2793`

The timestamp check protects ordinary rowid reuse. It does not establish row identity.

1. Process A collects expired rowid 1.
2. Process B deletes that row, leaving the table empty.
3. With the clock temporarily set back 60 days, another writer inserts a new decision. SQLite assigns rowid 1.
4. The clock is corrected.
5. A processes its old selection and erases the new decision.

I reproduced this using SQLite. The replacement carried a different audit UUID, which neither statement checked.

Carry the audit UUID through selection and check it again on both writes. The plan's claim at line 33 that a reused rowid is untouched is currently too strong.

### 4. Concurrent pruners can still starve a Ledger writer

**Introduced contention path. The timeout and failure handling predate this branch.**

`crates/tervin-app/src/tasks.rs:282–304,321–327`  
`crates/block-engine/src/store.rs:333,2778,2855`  
`crates/tervin-app/src/commands.rs:1436–1441`

The 120 ms pause gives a waiting writer a meaningful opportunity against one normally progressing pruner. It provides no process-wide gap.

For example, consider two pruners processing different portions of a backlog, each taking 80 ms per batch:

| Pruner | Write-lock intervals in milliseconds |
|---|---|
| A | 0–80, 200–280, 400–480… |
| B | 100–180, 300–380, 500–580… |

Each observes its own 120 ms pause.

I checked the bundled SQLite busy-handler schedule against those intervals. A competing writer starting at zero can miss every gap through its five-second timeout, including its initial shorter retries.

The Ledger caller logs the failed append and does not retry it. A single unusually slow batch can also exhaust the timeout because 1,000 rows impose no duration or byte bound.

This is a timing counterexample. I did not benchmark competing processes.

### 5. Agent history can still be deleted under a superseded setting

**Pre-existing.**

`crates/tervin-app/src/commands.rs:10618–10633`  
`crates/tervin-app/src/handoff_snapshots.rs:184–193`  
`crates/block-engine/src/store.rs:1784–1824`

Process A saves seven days. Process B saves forever before A enters the event prune. A still deletes agent events using seven days, while the new audit prune correctly rereads zero and deletes nothing.

The shared retention control consequently does not provide the same protection for both records. This remains separate from the new audit implementation.

## P2 — Wrong in a reachable case

### 6. Erased rows retain more readable information than promised

**Introduced by this branch.**

`crates/block-engine/src/store.rs:2784–2787,3796–3806`  
`crates/tervin-app/src/commands.rs:3893–3912,3965–3970`  
`crates/agent-runtime/src/claude/hooks.rs:545`  
`crates/agent-runtime/src/codex/app_server.rs:1319–1322,1386`

Two examples:

- Removing a deny rule leaves `phase = 'rule_removed'` and `decision = 'deny'`. Project-policy approvals and withdrawals similarly retain descriptive phases.
- A host-supplied call ID containing readable text survives verbatim. Neither adapter establishes that the ID is an opaque random identifier.

The six explicitly erased columns lose their contents correctly. The remaining columns have a wider vocabulary than the plan assumes.

This matters particularly for `SECURITY.md:225–227`, which promises that nothing of what was asked remains.

### 7. The previous build displays stubs

**Introduced compatibility issue.**

`crates/block-engine/src/store.rs:47,3263–3264`  
Base `crates/block-engine/src/store.rs:3197–3204`

Write an entry, age it 31 days, and erase it with HEAD. Open Settings, Rules in the previous build.

Its query has no stub exclusion. It returns an empty actor and action beside a real timestamp, phase and decision. Such rows also consume the 60-entry display limit.

I verified the difference using both versions' actual SQL against the same synthetic rows.

The previous build's gate lookup remains compatible with an intact stub. Its audit listing does not.

### 8. Deletion can manufacture an answer duration

**Introduced by this branch.**

`crates/block-engine/src/store.rs:3254–3264`  
`ui/src/lib/api.ts:3594–3604`  
`ui/src/surfaces/settings/rules.tsx:113–115`

The duration calculation requires exactly one preceding request for the Thread and call ID.

Write two requests with the same call ID, then an approval. Give the second request an old timestamp through clock rollback. Before deletion, `asked_at` is correctly absent. After deleting that request, the remaining request becomes the apparent unique match.

I reproduced the change from `NULL` to a timestamp.

The in-place erasure preserves ambiguity because the subquery counts stubs. Physical deletion loses it. The existing repeated-request case at `crates/block-engine/src/lib.rs:559–576` establishes why that ambiguity matters.

### 9. A failed history prune can leave forever selected while audit deletion proceeds

**Pre-existing UI defect with a new consequence.**

`crates/tervin-app/src/commands.rs:10618–10634`  
`ui/src/components/PromptHistory.tsx:96–112`

Change forever to seven days. The setting commits, but the event prune fails. The audit worker starts regardless, and the IPC returns the event-prune error.

The UI skips `readRetention()` and continues displaying forever while the audit log can be permanently reduced to seven days.

Refresh the stored setting after either outcome and distinguish failure to save from failure to prune.

### 10. The audit deletion notice reports work that may never happen

**Introduced by this branch.**

`ui/src/components/PromptHistory.tsx:102–108`  
`crates/tervin-app/src/tasks.rs:292–315`

Saving any nonzero period says “Older audit entries are being deleted.”

That sentence also appears when there are no eligible entries, when another process has already changed the setting to forever, or when the background read or write fails.

A second-batch failure additionally discards the committed count from the failed task. I reproduced a first batch committing 1,000 deletions and a second batch rolling back. The task failure path supplies no progress.

### 11. The two cutoffs can represent different clocks

**Introduced by this branch.**

`crates/block-engine/src/store.rs:4063–4068,4092–4094`

`days_ago` obtains the current time independently for each cutoff.

If the clock advances sufficiently between those reads, the deletion cutoff can become newer than the erasure cutoff. A previously selected row can then fail the update's age check and pass the delete's age check, disappearing with an erased count of zero.

I verified that SQL outcome with deliberately inconsistent cutoffs. Derive both from one captured instant per transaction.

## P3 — Documentation and tests

| Finding | Location | Origin |
|---|---|---|
| A row already 121 days old on first launch is erased and deleted immediately. No stub survives for a further 90 days. Switching to forever can instead retain existing stubs indefinitely. The lifetime is calculated from the original timestamp and current setting. | `CHANGELOG.md:20–22`, `SECURITY.md:226–227`, `docs/ARCHITECTURE.md:3423–3424` | Introduced |
| “No entry is changed” conflicts with the in-place update. The changelog's *allowed or denied* also omits held, unanswered, delivery and configuration records. | `ui/src/lib/strings.ts:2638–2639`, `CHANGELOG.md:20–21` | Introduced |
| Settings initially renders “No audit entry” before the read resolves. Delay or reject the read to see it. The test only checks after rejection. | `ui/src/surfaces/settings/rules.tsx:123,140–152,258–262`, `ui/src/components/indication.dom.test.tsx:437–448` | Pre-existing |
| A notebook export still offers retention as an explanation for a missing Block. A test requires that incorrect explanation. | `crates/tervin-app/src/commands.rs:16464–16466,24610–24613` | Pre-existing |
| The erasure test claims to inspect every column but examines six. It creates no spill file and uses a newly written, unrelated Ledger Run. | `crates/block-engine/src/store.rs:4732–4784` | Introduced test gap |
| The two-connection gate test exercises sequential erasure only. It never deletes a decision or seals a Run. The task test calls the synchronous helper directly with two expired entries, exercising neither startup nor batching. | `crates/block-engine/src/store.rs:4807–4856`, `crates/tervin-app/src/tasks.rs:443–487` | Introduced test gap |

## Checks that passed

- **In-place erasure.** Both gate readers retain every field they inspect. In particular, replacing a non-null scope with an empty string preserves `scope IS NOT NULL`, including the #688 delivery distinction.
- **Window reread.** `BEGIN IMMEDIATE` precedes the authoritative setting read. Missing settings default to 30. Zero, malformed values and unrepresentably long windows fail safely.
- **Ordinary timestamps.** The current and original audit writers use UTC RFC 3339 with `+00:00`. Their fractional precision sorts correctly as text. Exact cutoff equality survives both strict comparisons.
- **Current listing and refusal details.** `recent_audit` excludes stubs before applying the limit. `denials` excludes erased authority and detail. I found no separate production count or export returning stub rows. A surviving decision can still obtain `asked_at` from a stub.
- **Protected history.** Neither aging statement targets Blocks, spill files or existing Ledger rows. The sidecar's missing-decision fallback also remains consistent with its mandatory allowance at launch.
- **Interruption.** Each batch commits atomically. A failed batch rolls back and later launches can resume. The outstanding problem is the meaning of decisions split across committed batches.

## Recommendation

Keep the requested audit aging and the in-place erasure. Before merging, resolve three design questions:

1. How to preserve the evidence required by unfinished and replayed commands after audit expiry, including corrections to earlier decisions.
2. How to make selection identify the specific audit record and keep related decisions consistent across every committed batch.
3. How to prevent backlog maintenance from losing competing writes and accurately report partial completion.

The regression suite should cover those cases with independent connections, actual Run sealing, mixed decision ages, interrupted batches and competing writers.

**Verification:** Read-only source review, `git diff --check` passed, and synthetic in-memory SQLite exercises using the branch's SQL. I did not build the project, run its test suites or drive live runtimes. No repository files were changed.

**NO-GO**