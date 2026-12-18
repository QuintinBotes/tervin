# Design and correctness review

Reviewed `f8de8ce4..8716e44c`, the two requested commits, against the plan, GitHub issues [#646](https://github.com/QuintinBotes/tervin/issues/646) and [#303](https://github.com/QuintinBotes/tervin/issues/303), and the previous branch’s review.

**#646 addresses the reported decoder problems. The additive schema change is compatible. #303 has blocking correctness defects**, including false execution records, lost command history and incorrect attribution.

All line references are to the committed revision `8716e44c`.

## P1 — Incorrect records or data loss

### 1. Claude refusals in the repository’s own captures become executions

**Introduced by this diff.**

`crates/agent-runtime/src/claude/normalize.rs:1523–1528,2097–2103`  
`crates/agent-runtime/src/claude/transcript.rs:439–449`  
`crates/tervin-app/src/ledger.rs:265–278`

**Input:** Replay the following captured Bash results without a corresponding Tervin denial, as happens with a native host refusal.

| Fixture under `crates/agent-runtime/tests/fixtures/claude-stream/` | Host evidence | New refusal check |
|---|---|---|
| `subagent-with-hooks.jsonl:12` | `permission-rule`, “recorder refused probe-a” | Missed |
| `subagent-with-hooks.jsonl:36` | `user-rejected`, “needs approval” | Missed |
| `tool-deferred.jsonl:20` | `permission-rule`, hook timed out and blocked | Missed |

**Expected:** No execution Run.

**Actual:** Each result produces `CommandCompleted` with `refused: false`, making it eligible for a failed execution Run. An earlier Tervin allowance makes the false execution appear enforceably approved.

I checked the predicate against all four captured results carrying `non_execution_kind`. It missed three.

The inverse also occurs. A command that actually runs and returns an unstructured error containing “permission denied” loses its Run.

Use the host’s structured non-execution evidence, matched by call ID. Treat ambiguous errors conservatively.

### 2. A late approval can turn an unanswered refusal into an allowed execution

**Introduced by this diff.**

`crates/tervin-app/src/state.rs:3292–3299,3862–3868`  
`crates/tervin-app/src/commands.rs:4133–4152,4169–4205`  
`crates/block-engine/src/store.rs:2192–2204,3196–3202`

**Input:** Let a Claude hook hold expire. Approve the still-pending request later, before its result is processed or during subsequent transcript replay.

The resulting audit sequence is:

```text
held → unanswered → approved → undelivered
```

**Expected:** The original attempt remains unanswered. Its late approval cannot authorize that attempt.

**Actual:** `stop_waiting` retains the call ID. The late approval receives that ID, and `gate_of_call` skips `undelivered` before accepting `approved`. It returns `EnforcedAllow`.

I reproduced that lookup in SQLite. Combined with a refusal message such as the hook’s own “Held by Tervin Rules for a person and not answered in time” (`claude/hooks.rs:532–537`), the ledger can contain both the unanswered refusal and an allowed, failed execution for the same attempt.

The lookup needs to account for delivery. An undelivered approval must never supersede the attempt’s effective verdict.

### 3. Codex `exec` reuses IDs across turns and loses executions

**Introduced by this diff.**

`crates/agent-runtime/src/codex/runtime.rs:757–764,800–809,897–907`  
`crates/agent-runtime/src/codex/normalize.rs:241–242,806`  
`crates/tervin-app/src/agent_blocks.rs:147–150,325–329`  
`crates/tervin-app/src/ledger.rs:265–267`

**Input:** Use Codex’s supported `exec` transport. In one turn, `item_0` runs `cargo check`. In the next `codex exec resume` process, `item_0` runs `cargo test`.

This is a real identity collision. [Codex’s JSONL producer](https://github.com/openai/codex/blob/main/codex-rs/exec/src/event_processor_with_jsonl_output.rs) initializes its item counter to zero and generates `item_N` identifiers. Tervin starts a fresh process for each turn while retaining its Thread ID.

**Expected:** Two Blocks and two Runs.

**Actual:** Both generate the same Block ID. The second command overwrites the first Block and `has_run_for_block` suppresses the second Run. The first sealed Run now points to a Block describing another command.

Scope `exec` item IDs to their producing invocation. The app-server and `exec` transports need distinct identity handling.

### 4. Replaying a command destroys user annotations

**Introduced by this diff through deterministic Block IDs. The destructive upsert already existed.**

`crates/tervin-app/src/agent_blocks.rs:400–409`  
`crates/block-engine/src/store.rs:855–875`  
`crates/tervin-app/src/ledger.rs:265–267`

**Input:** Record a Claude command, bookmark its Block, add a note and tags, then replay its start and completion with the same Thread and call ID.

**Expected:** One Run, with the original Block and annotations preserved.

**Actual:** The newly constructed Block reaches `upsert_block` before the replay check. Its empty annotations replace the existing annotations. The Run count remains one.

I exercised the committed upsert SQL on an in-memory fixture. The note became `NULL`, the bookmark became `0`, and the tags became `[]`.

The replay check must protect Block persistence as well as ledger insertion.

### 5. Codex commands initiated by a person are attributed to the agent

**Introduced as a ledger attribution error by this diff.**

`crates/agent-runtime/src/codex/normalize.rs:797–825,1127–1144`  
`crates/tervin-app/src/ledger.rs:273–278`

**Input:** An app-server `commandExecution` item with `id: "c1"`, `source: "userShell"`, command `git status`, followed by successful completion.

The [Codex protocol schema](https://github.com/openai/codex/blob/main/codex-rs/app-server-protocol/schema/json/v2/ThreadStartResponse.json) explicitly distinguishes `userShell` from `agent`.

**Expected:** `Actor::Human`.

**Actual:** The deserializer discards `source`, and every Codex command start specifies `by_person: false`. The sealed actor is Codex.

Muse’s equivalent `userShell` path correctly preserves human attribution.

### 6. The recorder barrier can expire before the decision is written

**Introduced by this diff.**

`crates/tervin-app/src/commands.rs:6745–6751`  
`crates/tervin-app/src/recorder.rs:155–159,188–191`  
`crates/tervin-app/src/ledger.rs:268–272`

**Input:** Delay the recorder with an earlier queued job for more than five seconds. Queue an unanswered or denied decision, let the host receive the refusal immediately, and deliver an error result that does not match the permission-text heuristic.

**Expected:** The execution recorder waits for the relevant decision or leaves the Run pending.

**Actual:** `settle` returns `false`, but its return value is ignored. The recorder proceeds to the lookup. If the decision is still queued, it seals `Observed` and a failed execution. The refusal can subsequently be recorded too.

A second version of this defect needs no timing race. Use the existing `will_not_record` trigger at `recorder.rs:194–209`, approve a held command and let it succeed. The approval stands, but the missing audit row makes the ledger say `Observed`, falsely asserting Tervin could not have stopped it.

A missing persisted decision cannot distinguish an ungated observation from an outstanding or failed audit write.

### 7. Resuming a forgotten observed session duplicates its executions

**Introduced as a ledger duplication by this diff. The transcript replay behavior predates it.**

`crates/tervin-app/src/pane_agents.rs:226–235,289–315`  
`crates/block-engine/src/store.rs:2046–2071`  
`crates/tervin-app/src/agent_blocks.rs:325–329`

**Input:** Record a pane Claude command. Close the pane, forget its Thread, then resume Claude’s original session, submit a prompt and receive Stop against the existing transcript.

**Expected:** The historical execution retains its single Run. Only new commands are recorded.

**Actual:** Forgetting removes the Thread while preserving Blocks and Runs. Adoption finds no existing Thread, creates a new ID and reads the transcript from offset zero. The historical call receives a different deterministic Block ID because the Thread ID changed. It gets another Run.

The same offset problem imports historical commands when Tervin first encounters a previously existing Claude session.

### 8. Background Claude commands can be sealed successful before finishing

**Introduced as a ledger error by this diff. The premature Block completion predates it.**

`crates/agent-runtime/src/claude/normalize.rs:519–528,860–878,1492–1529`  
`crates/tervin-app/src/agent_blocks.rs:245–261`

**Input:** Claude starts a background Bash command that returns a successful launch result, then exits unsuccessfully later. The host reports the background task as `local_bash` and subsequently sends a task notification.

**Expected:** No successful execution outcome until the process outcome is known.

**Actual:** The successful launch result produces `CommandCompleted` with inferred success. The ledger seals `Ok`. The later shell task notification is retained as unclassified and cannot correct the sealed outcome.

The repository already documents this host lifecycle in `claude/normalize.rs:3845–3880`.

## P2 — Edge cases and remaining gaps

### 9. Duplicate prevention is not atomic

**Introduced by this diff.**

`crates/block-engine/src/store.rs:2208–2218,2258–2267`  
`crates/tervin-app/src/ledger.rs:265–278`

**Input:** Two consumers process the same completed call concurrently. Both check `has_run_for_block` before either appends.

**Expected:** One Run.

**Actual:** Both lookups can return false. The immediate append transactions serialize the appends but never repeat the existence check. The new `runs_block` index is non-unique.

I reproduced this interleaving with two SQLite connections in memory. Both inserts were accepted.

Put the existence check inside the same immediate transaction that appends the Run.

### 10. Observed pane calls can remain open indefinitely

**Introduced for call-keyed Blocks by this diff.**

`crates/tervin-app/src/pane_agents.rs:264–267`  
`crates/tervin-app/src/commands.rs:637,1419–1452`  
`crates/tervin-app/src/agent_blocks.rs:265–286,296–299`

**Input:** An observed transcript contains a Bash request without its result, followed by Stop and pane exit.

**Expected:** The Block closes `Unknown`, without a Run.

**Actual:** The observed Idle state is carried separately from the events supplied to `AgentBlocks::observe`. Pane exit forgets the session without abandoning its keyed calls. Even `close_thread` removes only the old `by_thread` entry.

The call remains in `by_call`, and its running Block is never closed.

### 11. A person’s denial of a held request has no refusal Run

**Pre-existing. The new recorder relies on this record existing.**

`crates/tervin-app/src/commands.rs:4227–4257`  
`crates/tervin-app/src/state.rs:3818–3822`  
`crates/tervin-app/src/ledger.rs:268–269`

**Input:** Tervin holds a command, and the person presses Deny while the agent is waiting.

**Expected:** One `Refused / EnforcedDeny` Run.

**Actual:** `resolve_request` writes the audit decision, and the arbiter returns the denial without calling `record_refusal`. The new Block recorder correctly suppresses the execution Run. The ledger therefore contains zero records for this refusal.

Automatic Rules denials and unanswered holds do call `record_refusal`.

### 12. Legacy unmarked rows still admit invisible stored edits

**Pre-existing, outside the four decoder fixes in #646.**

`crates/block-engine/src/run.rs:378–397,588–629`  
`crates/block-engine/src/store.rs:3162–3184`

**Input:** On an in-memory copy of `ledger-schema-1.sqlite3`, `schema/v0.sqlite3` or `schema/v1.sqlite3`, disable the update trigger and execute:

```sql
UPDATE runs SET cost = '' WHERE seq = 1;
```

The original value is `NULL`.

**Expected:** A stored edit is detectable.

**Actual:** The canonical encoding maps both values to the same bytes. These historical IDs have no presence mark, so the presence check accepts either representation. The new stored-value check does not cover this field.

I reproduced the unchanged seal calculation on all three fixtures. This is a limitation of the historical seal format. Current marked rows distinguish these values.

### 13. An extreme timestamp written by an older build remains falsely Broken

**Pre-existing.**

`crates/block-engine/src/store.rs:3130–3131,3215–3218`  
`crates/block-engine/src/run.rs:506–515`

**Input:** A build preceding commit `5d652680` appends a Run with a timestamp in year 10000.

**Expected:** An untouched row written by Tervin verifies successfully, or the reader identifies an unsupported representation.

**Actual:** Chrono writes the extended year, the RFC3339 parser rejects it, and `parse_ts` substitutes the current time. Verification reports `Broken`.

The current writer already refuses this input. I found no new false `Broken` result attributable to #646.

## Schema and checks that passed

**Adding `audit.call_id` without a version step is safe for the reviewed builds.**

- Migration runs inside an immediate transaction, including on an already-current schema.
- The nullable column is added before `audit_call` is created (`store.rs:669–680,784`).
- Both older audit insertion paths explicitly enumerate their columns. They continue to work and leave `call_id` NULL.
- The older reader selects explicit columns. Neither added index changes the seal.
- The schema-3 head trigger remains intact.

I also found that:

- All 18 rows across the five committed SQLite fixtures matched the independently recomputed seal and the new stored-value comparisons.
- The four edits targeted by #646 are covered, with earlier chain failures and unreadable words retaining precedence.
- Distinct parallel call IDs pair correctly, including reverse completion order.
- A normal, timely human approval carries the correct call ID.
- Codex’s explicit `declined` status produces no execution completion. The managed turn’s end abandons its open Block without a Run.
- ACP’s existing Tervin-hosted terminal path remains intact.

The review was read-only. I inspected both commits, the plan, the previous review and both GitHub issues. I exercised SQLite behavior on in-memory copies and checked captured host messages. I did not run the Rust suite. Concurrent uncommitted workspace changes were excluded from the review.

**#646 can proceed independently. #303 needs correction before merge.**

**NO-GO**