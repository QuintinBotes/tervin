# Correctness review — #782

**NO-GO.** The ordinary continuation works, but there are still ways to continue a session without enforcing its recorded mode. One of them lets an agent's own mode change become the mode Tervin restores.

Reviewed `git diff origin/v3-p4-models...HEAD` at `659d4613` against the plan. This was a static, read-only review. I ran no agents or test suites.

## P1 — Correctness blockers

### 1. An update before the opening answer can become the recorded mode

**Introduced.** `crates/agent-runtime/src/acp/mod.rs:1120–1123, 1825–1828, 2050–2060, 2122–2127`

The reader calls `record_modes` and then copies the normalizer's **current** mode into `reported_mode`. When the answer contains no mode, `record_modes` leaves the previous value intact.

**Input:** An ACP agent emits `current_mode_update(edit)` before answering `session/new`, then answers with a session ID and no `modes`. On the next load it reports `plan`.

**Actual:** Tervin records `edit` and subsequently asks the agent to enter `edit`. Nobody selected that mode, and the opening answer never reported it.

**Expected:** `reported_mode` remains absent. The subsequent load continues with the unchecked-mode notice.

An update naming a child session can cause the same problem before the parent session ID is known. The new foreign-session check cannot distinguish them at that point.

This affects both composer and board launches. The opening observation needs to come directly from the answer.

### 2. A contradictory update following the answer can escape the check

**Pre-existing ordering problem, incompletely fixed.** `crates/agent-runtime/src/acp/mod.rs:1614–1634, 1831–1850`; `crates/tervin-app/src/commands.rs:7473–7482, 8135–8145`

**Input:** Recorded `plan`, loaded `edit`. The agent answers `session/set_mode(plan)` successfully and immediately emits `current_mode_update(edit)`.

There is a valid execution order in which the waiter processes the successful answer, finds the report counter unchanged and returns success. The reader then processes the update before the prompt is written.

**Actual:** The agent can receive the prompt in `edit`. The update produces a timeline event, but there is no refusal or warning that restoration failed.

**Expected:** A contradictory mode already observed before dispatch prevents that prompt from being sent.

The counter catches an update processed before the waiter examines it. It does not establish that the mode still matches when the prompt is dispatched. The same gap exists after the already-matching fast path.

An agent changing its mode after dispatch is a separate limitation. Tervin cannot guarantee what the agent will do in the future.

### 3. Resuming an older Thread ignores a mode recorded for the same session

**Introduced coverage gap.** `crates/tervin-app/src/commands.rs:7392–7394, 8064, 8126–8134, 8187–8202`

**Input:**

1. Thread A predates this change and has neither mode field populated.
2. Continuing its session creates Thread B, which records `plan`.
3. After restart, resume A directly. The agent loads in `edit`.

**Actual:** `stored_session` would recover B's `plan` for a continuation by session ID. `prepare_resume` only consults sibling Threads for Roles. Direct resume therefore accepts `edit` and claims Tervin has no record of the session's mode. If the load reports no mode, it continues silently.

**Expected:** Both routes respect the available session record. Recover the unambiguous mode or refuse if the applicable records disagree.

The unchecked notice is itself inaccurate in this example. Tervin has the record.

### 4. Automatic restoration can select a mode Tervin explicitly excluded

**Introduced automatic path through a pre-existing validation gap.** `crates/agent-runtime/src/acp/mod.rs:1151–1178, 1588–1600`; `crates/tervin-app/src/commands.rs:8138`

**Input:** The opening answer reports a mode whose ID is `yolo` and whose display name is `Bypass permissions`. On load the agent reports another mode and supplies no available-mode list.

**Actual:** Tervin remembers the ID even though it excluded the mode by name. Restoration checks the ID alone, and an empty available-mode list permits the request. Tervin can automatically select the mode it declined to present.

**Expected:** Preserve the observation but refuse automatic selection of a mode known to be excluded.

The existing product rule explicitly covers both names and IDs in `crates/agent-runtime/src/runtime.rs:661–675`.

## P2 — Behaviour and honesty

### 5. Explicit modes are applied twice, and the first refusal is swallowed

**Pre-existing.** `crates/agent-runtime/src/acp/mod.rs:740–748`; `crates/tervin-app/src/commands.rs:7253–7255, 8135–8145, 8286`

**Input:** A session explicitly recorded as `plan` loads in `edit`. The agent refuses the first `set_mode(plan)` and accepts the second.

**Actual:** ACP records a diagnostic for the first refusal. `resumed_as_launched` retries and permits continuation. An already matching explicit mode also receives an unnecessary set request.

**Expected:** Under the plan, an already matching mode requires no request, and a refusal stops the resume. There should be one authoritative restoration attempt.

The new reported-mode route avoids this duplication because it leaves `config.permission_mode` empty.

### 6. The unchecked notice can disappear despite an observed mode

**Introduced.** `crates/tervin-app/src/commands.rs:8126–8134`

**Input:** A legacy Thread has no recorded mode. `session/load` answers without modes, then a `current_mode_update(edit)` is processed before `resumed_as_launched` reads metadata.

**Actual:** `permission_mode` is `edit`, but `reported_mode` is absent, so the notice is suppressed.

**Expected:** Tell the person that the observed mode could not be checked. Keep the autonomous update out of the launch record.

The code uses the opening observation as a proxy for whether the current mode is observable.

### 7. The failure message claims confirmed shutdown without checking it

**Pre-existing, retained in rewritten copy.** `crates/tervin-app/src/commands.rs:7501, 8067, 8140–8142`; `crates/agent-runtime/src/runtime.rs:140–149`

**Input:** Restoration fails and `shutdown_and_wait()` returns an error because process termination could not be observed.

**Actual:** Both callers discard that error. The person receives “it was stopped again.”

**Expected:** Report that resumption was refused and shutdown was requested. Claim termination only when the wait confirms it.

Two other existing sentences overstate the evidence:

- `commands.rs:7426–7431` claims the session ran in a particular mode, including the runtime default when neither mode is recorded. An explicit request can also have been refused at launch.
- `ui/src/lib/strings.ts:1283–1290` promises the original mode and says Tervin sent nothing. Legacy resumes may be unchecked, and restoration can send `session/set_mode`. “No prompt was sent” is the precise claim.

## P3 — Test coverage and maintenance

| Finding | Origin | Location |
|---|---|---|
| The autonomous-change test never establishes that Tervin processed the `edit` update. It passes if mode updates are ignored entirely. | Introduced | `thread_resume.rs:1500–1514` |
| The refusal test exercises a contradictory update **before** the acknowledgement only. It also checks the prompt marker only in the continuation directory, not the resumed worktree. | Introduced | `thread_resume.rs:1309–1310, 1412–1428` |
| The legacy test writes a present field containing `null`. It does not deserialize a genuinely old row or persist and continue the new Thread a second time. | Introduced | `thread_resume.rs:1472–1496` |
| The person-selected-mode test never produces a successful selection followed by an autonomous change before persistence. Its successful case would also pass with the previous metadata-based write. | Introduced | `thread_resume.rs:1563–1594` |
| The child-session test checks cached metadata without checking the agent's prompt log. | Introduced | `thread_resume.rs:1598–1619` |
| The static per-Thread mutex map retains every Thread ID ever used to change a mode. | Introduced | `commands.rs:8527–8531` |
| The plan says the IPC shape is unchanged, but `SessionMetadata` derives `Serialize`, so `thread_info` now exposes another field. The TypeScript interface omits it. | Introduced | `runtime.rs:518–527`, `commands.rs:8710`, `ui/src/lib/api.ts:1131–1135` |

## What checks out

- **Ordinary ACP restoration.** With `plan` reported at creation and `edit` at load, the reader captures the load answer before waking the waiter. The continuation removes the prompt and attachments before resuming, restores the mode, then dispatches them.
- **Normal opening-answer ordering.** A `plan` answer followed by an autonomous `edit` update preserves `plan` as the opening observation.
- **Board launches.** `work.rs:9139–9144, 9177–9185` keeps the requested mode and opening observation separate, with the existing container and Grill exclusions intact.
- **Competing records.** `stored_session` rejects conflicting reported modes when none was requested and recovers a known observation from an otherwise equivalent older row.
- **Other adapters.** I found no regression in ordinary Claude Code, Codex or Muse modes. The Codex read-only hold and `exec` checks remain intact. Recording the accepted choice fixes the pending-sandbox problem.
- **Compatibility.** The serde default supports missing fields without a schema migration. Agents reporting no modes on either opening continue normally. The standard legacy case with a mode in the load answer receives the notice.
- **Strongest tests.** The main continuation test at `thread_resume.rs:1377–1408` and the matching-mode test at `1432–1447` check the agent's own prompt log. Those assertions genuinely establish the ordering for their particular inputs.

`git diff --check` produced no whitespace findings. No files were modified.

**NO-GO**