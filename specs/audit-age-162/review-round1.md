# Review of `3cfc3e73`

**The deletion policy is sound. The implementation can still change a gate permanently recorded in the Ledger.** The main problem is that the lifetime and ordering of the in-memory decisions do not necessarily match those of the calls they describe.

I reviewed `git show HEAD`, the plan, the parent implementation and the relevant production callers. All line numbers below refer to HEAD unless indicated otherwise.

## P1 — Data loss or false records

### 1. Ending one turn can discard the next turn's decision

**Introduced by this commit.**

`crates/tervin-app/src/commands.rs:8430–8443`, `crates/block-engine/src/store.rs:2777–2779`, `crates/agent-runtime/src/claude/mod.rs:1591–1657`

The runtime's event consumer and the permission recorder run independently. Nothing makes the recorder wait for the consumer to process the previous turn's ending.

1. Claude finishes turn A. Its `ThreadCompleted` event is queued behind earlier events awaiting persistence.
2. A follow-up prompt starts turn B. The recorder writes and caches an allowance for call B.
3. The consumer reaches turn A's `ThreadCompleted` and calls `forget_calls(thread_id)`. This removes B's decision too.
4. The consumer processes B's start. B runs for more than a day, and another process prunes its decision.
5. B completes. `ledger.rs:346–349` seals `Observed` instead of `EnforcedAllow`.

The wait for the recorder at `commands.rs:8460–8470` cannot recover a decision already written and subsequently forgotten.

This requires no reused call ID, failed write or clock change. It is the strongest blocker.

Cleanup needs to identify the calls or generation actually ending. A Thread-wide removal based on when an asynchronous consumer reaches an event is insufficient.

### 2. Cached decisions take precedence over newer decisions from another process

**Introduced by this commit.**

`crates/block-engine/src/store.rs:2722–2747`, `crates/tervin-app/src/commands.rs:8739–8758,9131`, `crates/agent-runtime/src/codex/app_server.rs:1319–1322,1378–1386`

The merge in `gate_of_call` orders decisions by which Store wrote them. The parent orders them by insertion.

For the same Thread and host call ID, consider these rows in insertion order.

| Writer | Decision |
|---|---|
| A | `approved` |
| B | `denied` |

A reads `approved` first. The undeleted table reads `denied` first. If A receives a non-refused completion, it writes an allowed Run where the previous implementation would suppress the Run.

This difference exists **even without pruning**.

The resume checks are process-local. A resume retains the Thread ID, and the Codex app-server uses the host's item ID directly. Two processes resuming the same session and receiving the same item are therefore not excluded by Tervin. I did not establish how frequently a real provider produces that overlap.

The existing test at `store.rs:4770–4812` has two connections, but only one writes decisions. It misses this case.

### 3. A replay without an existing Block can lose its original gate

**Introduced by this commit, using a pre-existing replay path.**

`crates/tervin-app/src/pane_agents.rs:226–235,292–315`, `crates/tervin-app/src/agent_blocks.rs:350–354,432–444`, `crates/tervin-app/src/ledger.rs:346–360`

A persisted Block protects against replay. An audit row alone no longer does.

1. A managed session receives approval and runs a command. Tervin exits before persisting its finished Block.
2. Another process adopts the existing Thread by resume ID. Its first notification has no transcript path.
3. The decision ages out. The Thread itself can remain because it has newer events.
4. A subsequent `Stop` supplies the transcript path. The adopted session has `prompts = 1`, so this path constructs `TranscriptReader::new`, reading from the beginning.
5. The old command and result arrive together. There is no existing Block to suppress them and no cached decision in this process.

The resulting Run says `Observed`. With the undeleted audit table it would say `EnforcedAllow`.

The ordinary replay of an already persisted Block is handled correctly. The missing-Block case is the gap.

### 4. The 23-hour test does not establish whether a decision could have expired

**Introduced by this commit.**

`crates/tervin-app/src/ledger.rs:202–204,230–246`, `crates/tervin-app/src/origin.rs:487–508`, `crates/tervin-app/src/commands.rs:4659–4672`

The decision and the Block have different clocks.

For example, with a one-day window, a workflow receives approval, then the machine sleeps for two hours before its write. On waking, `write_in_order` resets the origin's timestamp. The command starts immediately and runs for 22½ hours.

Another process can now legitimately delete the 24½-hour-old decision. The Block is only 22½ hours old, so the Run is sealed `Ungated`.

A forward clock adjustment followed by pruning and a correction before command completion produces the same failure for a short command.

The one-hour allowance is an assumption with no enforced bound. The origin already knows whether it came from a successfully recorded allowance. Preserve that evidence explicitly.

### 5. Updating while another process runs the previous build loses its gate

**Introduced by this commit.**

`crates/tervin-app/src/state.rs:1691–1699`, `crates/block-engine/src/store.rs:47,2805–2822`, parent `crates/tervin-app/src/ledger.rs:224–227,323–327`

Start a long command in the parent build. Leave it running while launching this build against the same database after its decision has expired.

The new process deletes the decision. The old process has neither the cache nor the fallback. It records `Ungated` for a dispatch or `Observed` for an agent call.

Both builds accept schema version 4. There is no compatibility check protecting the transition. This matters particularly on the first launch that removes the backlog.

### 6. An unrelated typed command can inherit a control dispatch's allowance

**Pre-existing. The new fallback preserves the existing misattribution after expiry.**

`crates/tervin-app/src/ctl.rs:2379–2399,2460–2492`, `crates/tervin-app/src/origin.rs:700–737,834–848`

A concrete example is a pane running `head -n 1`, with terminal echo enabled.

1. An allowed control-socket submission sends `pwd` to that pane.
2. `head` consumes the line as input and exits. Its Block started before the dispatch, so it does not retire the origin.
3. The person types `pwd` at the returned prompt within five seconds, in the same directory.

That person's command matches the outstanding origin and receives its actor and `EnforcedAllow`. No rule evaluated that execution.

I found no new path that files a denied decision as an allowed origin. The problem here is the association between a successful PTY write and a particular execution.

## P2 — Reachable correctness problems

### 7. Late recorder jobs can permanently repopulate `calls`

**Introduced by this commit.**

`crates/block-engine/src/store.rs:2698–2706,2777–2779`, `crates/tervin-app/src/state.rs:4730–4756,4970–4975`, `crates/tervin-app/src/commands.rs:8440–8443,8621–8635`

A denial can reach the runtime before it is recorded. A delivery report can queue another decision later still.

If the Thread ends before that job runs, `forget_calls` removes the current map. The delayed append subsequently recreates it. A terminated Thread need never produce another cleanup event.

Repeated short-lived Threads with delayed decisions therefore grow the map indefinitely. There is also no bound within a single long turn. Every decided call is retained, including completed calls and non-command tool calls.

The event stream closing without a final event has no cleanup either.

Cleanup needs to account for pending recorder jobs and reject or separately handle decisions belonging to retired generations.

### 8. The 20 ms pause does not prevent writer starvation

**Introduced by this commit.**

`crates/tervin-app/src/tasks.rs:286–305`, `crates/block-engine/src/store.rs:344,2805–2822,4068–4070`

The 1,000-row limit bounds the row count. It does not bound the duration of a write transaction.

The bundled SQLite busy handler eventually retries at 100 ms intervals. A possible schedule is a slow initial transaction ending at 260 ms, followed by 80 ms transactions with 20 ms gaps. A competing writer polling at 228, 328, 428 ms and so forth misses every gap and exhausts its five-second timeout.

I checked that schedule against the bundled SQLite retry delays. It is a timing counterexample, not a measured benchmark.

Several simultaneous pruners worsen this risk. A competing Ledger append can fail, and the callers log that failure without retrying the Run.

Use a contention strategy that gives waiting writers a meaningful opportunity to proceed. Exercise it with independent connections, a substantial backlog and actual competing Ledger writes.

### 9. A partial failure leaves the retention control displaying the previous setting

**New failure path introduced by this commit. The underlying UI behaviour predates it.**

`crates/tervin-app/src/commands.rs:10624–10641`, `crates/tervin-app/src/tasks.rs:289–304`, `ui/src/components/PromptHistory.tsx:96–112`

Change the setting from forever to seven days. The setting commits, the event prune succeeds, and the first audit batch commits. The next batch encounters a database error.

The IPC returns an error. The UI skips `readRetention()` and continues displaying forever, even though seven days is now saved and some records have already been deleted.

The failed task also loses the number of committed deletions. A failure during the first batch produces no task at all, and startup only logs it.

Refresh the setting after either outcome and distinguish a failed save from an incomplete prune.

### 10. Pruning can manufacture a unique audit request pairing

**Introduced by this commit.**

`crates/block-engine/src/store.rs:3281–3290`, `crates/block-engine/src/lib.rs:535–579`, `ui/src/lib/api.ts:3594–3604`

The duration calculation relies on exactly one earlier `requested` row for a Thread and call ID. The existing test explicitly covers two requests for the same call, as happens when a token limit is raised.

Once the older request expires, the formerly ambiguous decision acquires an `asked_at` value. Settings now displays an answer duration it previously could not establish. A clock rollback can also leave the wrong request as the sole survivor.

I confirmed the change in pairing with a read-only SQLite query using synthetic rows.

### 11. The neighbouring history prune can still use a superseded window

**Pre-existing. The new audit prune correctly avoids this particular race.**

`crates/tervin-app/src/commands.rs:10625–10640`, `crates/tervin-app/src/handoff_snapshots.rs:184–193`, `crates/block-engine/src/store.rs:1790–1799`

Process A saves seven days. Process B saves forever before A reaches `prune_events_reporting`. A still deletes agent events using seven days, while its audit prune rereads zero and deletes nothing.

The combined retention notice can consequently describe a result that did not occur. This is separate from the requested audit deletion, but relevant to the shared setting.

## P3 — Documentation and copy

| Finding | Location | Origin |
|---|---|---|
| The architecture still says the gate is never kept separately and every missing decision produces `Ungated`. Both statements contradict this implementation. | `docs/ARCHITECTURE.md:3420–3424,3432–3438`, `crates/tervin-app/src/ledger.rs:224–229` | Introduced inconsistency |
| The changelog says deletion happens when shortening the setting. Saving any nonzero value triggers it, including lengthening seven days to thirty. | `CHANGELOG.md:17–19`, `commands.rs:10624–10640` | Introduced |
| The notebook export tells people a missing Block may have passed retention. The test explicitly requires that incorrect explanation. | `commands.rs:16471–16473,24618–24619` | Pre-existing |
| The agent guide still says workflow steps receive `Ungated` because their audit rows are never written. | `docs/AGENTS.md:397–399` | Pre-existing |
| The rules-engine package description still promises an append-only audit log. | `crates/rules-engine/Cargo.toml:7` | Introduced inconsistency |

## Checks that passed

- **Lock ordering.** Both nested acquisitions take `conn` before `calls`. `forget_calls` takes only `calls`. I found no reverse acquisition. The cleanup race is a lifetime problem, independent of lock ordering.
- **Retention transaction.** `BEGIN IMMEDIATE` precedes the setting read. Missing settings default to 30, malformed values fail without deleting the batch, zero deletes nothing, and each subsequent batch rereads the setting.
- **Interrupted pruning.** Committed batches remain committed. An unfinished transaction rolls back. A later launch can continue. This agrees with the requested deletion policy.
- **Protected records.** The new deletion targets only `audit`. I found no deletion of Blocks, spill files or Runs.
- **Origin creation.** The automatic and approved paths in `commands.rs:4659,5149`, `ctl.rs:2421–2476`, `ctl/ask.rs:581–583,711–733` and `sidecar.rs:832–838,943–957,1209–1216` all require an allowance or approval. Retired origins discard their decision IDs.
- **Refusal display.** `ledger.rs:441–462` tolerates absent audit details and preserves the sealed Run. Losing the reason is intentional.

## Recommendation

Keep the requested audit deletion. Replace the Thread-wide decision cache with a mechanism that preserves decision ordering and survives the actual lifetime of a call, including delayed recording and replay. Carry explicit allowance evidence through dispatches instead of inferring it from elapsed time.

Before merging, add regression tests for consecutive queued turns, two decision writers, replay without a persisted Block, delayed dispatch, backward clock correction, late recorder jobs and competing writers during backlog removal.

This was a read-only review. I ran `git diff --check` successfully and performed read-only SQLite and retry-schedule checks. I did not build the project, run its test suites, or exercise live runtimes. No repository files were changed.

**NO-GO**