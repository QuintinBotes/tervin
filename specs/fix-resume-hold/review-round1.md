# Correctness review — #718

**Verdict: NO-GO.** The main `thread_start` path now restores the Role hold correctly for an unambiguous stored session. There are still ways to continue a recorded session without establishing its original restrictions, plus regressions in first-prompt delivery.

I reviewed the working-tree diff against `origin/v3-p4-models` and traced the launch, registration, persistence, arbiter and adapter paths. This was a read-only static review. I did not run tests or modify files.

## P1 — Restrictions

### 1. `thread_resume` can still resume a Role's session unheld

**Pre-existing, left open by this change.**

- **Input:** Two stored Threads share a session ID. The original is a read-only Reviewer Task. The newer one is a pre-#718 composer continuation with no Role or Task. Restart Tervin and call `thread_resume` on the newer Thread, with its checkout and profile intact.
- **Actual:** `prepare_resume` reads only the newer Thread. `stored_hold` returns `None`, and `runtime.resume` receives an unrestricted config. The arbiter has no Reviewer hold for this Thread.
- **Expected:** Resolve the session's recorded restrictions across both rows, or refuse the continuation.

[commands.rs:8085](crates/tervin-app/src/commands.rs#L8085), [8188](crates/tervin-app/src/commands.rs#L8188), [7510–7512](crates/tervin-app/src/commands.rs#L7510), [8001–8004](crates/tervin-app/src/commands.rs#L8001).

The new test at [thread_resume.rs:1079](crates/tervin-app/tests/thread_resume.rs#L1079) constructs exactly this historical state, but exercises only `thread_start`.

### 2. Selecting the newest equally ranked record can select wider restrictions

**Introduced by the new selection algorithm.**

- **Input:** Two Threads for the same ACP session both have a Role, Task and launch record. One records `plan`, the other a wider `edit` mode. The wider row has the later `updated_at`. Call `thread_start` with that session ID and no requested mode.
- **Actual:** Both rows have the same ranking key. The later row wins and its wider mode is used. The same issue applies to conflicting Role tool sets.
- **Expected:** Establish a result consistent with the recorded restrictions, or refuse when the records disagree and their restrictions cannot be ordered.

[commands.rs:7347–7355](crates/tervin-app/src/commands.rs#L7347), [7397–7402](crates/tervin-app/src/commands.rs#L7397), [store.rs:2051–2054](crates/block-engine/src/store.rs#L2051).

The ranking compares the *presence* of a Role, Task and launch record. It never compares their restrictions. `updated_at` also changes on ordinary Thread state transitions, so it does not establish which permission decision superseded another.

### 3. An ACP session launched in its default mode can resume wider

**Pre-existing in `thread_resume`, inherited by the new continuation path.**

- **Input:** An ACP profile specifies no mode. Its agent reports `plan` as the current mode at `session/new`, then loads the same session in a wider editing mode. Continue the recorded Role session without specifying a mode.
- **Actual:** The launch record stores `None`. The ACP adapter discards the `session/load` result, and `resumed_as_launched` returns success when the recorded mode is absent. The prompt goes through without establishing the original mode.
- **Expected:** Preserve the effective original mode where available and establish it on continuation, or refuse if it cannot be established.

[work.rs:8187](crates/tervin-app/src/work.rs#L8187), [9036–9041](crates/tervin-app/src/work.rs#L9036), [acp/mod.rs:698–705](crates/agent-runtime/src/acp/mod.rs#L698), [1171–1176](crates/agent-runtime/src/acp/mod.rs#L1171), [commands.rs:8057–8059](crates/tervin-app/src/commands.rs#L8057).

The Role tool hold remains in place. The independent permission-mode guarantee does not.

## P2 — Functional regressions

### 4. Explicit Codex `exec` continuations are refused

**Introduced for `thread_start`; pre-existing for `thread_resume`.**

- **Input:** A recorded Codex composer session launched explicitly with `permission_mode: "exec"`, a valid UUID and a normal text prompt.
- **Actual:** The adapter reports `"codex sandbox"`. The fallback check correctly exempts explicit `exec`, but the subsequent equality check fails and calls `set_permission_mode("exec")`, which `CodexHandle` always refuses.
- **Expected:** Accept the explicitly selected `exec` transport when the original restrictions permit it.

[commands.rs:8037–8063](crates/tervin-app/src/commands.rs#L8037), [codex/runtime.rs:500](crates/agent-runtime/src/codex/runtime.rs#L500), [1100–1115](crates/agent-runtime/src/codex/runtime.rs#L1100).

### 5. The new Task continuation cannot itself be resumed after restart

**Introduced.**

- **Input:** Board Task T owns Thread A. Continue A's session through `thread_start`, creating Thread B. Restart and call `thread_resume(B)`.
- **Actual:** B records T as its Task, but the board still names A. `prepare_resume` rejects B with `resume_task_moved`.
- **Expected:** A legitimate continuation should retain the information needed to resume under its inherited restrictions, while preserving the original Task ownership rules.

[commands.rs:7259–7260](crates/tervin-app/src/commands.rs#L7259), [7134–7155](crates/tervin-app/src/commands.rs#L7134), [8164–8187](crates/tervin-app/src/commands.rs#L8164).

The new test at [thread_resume.rs:905](crates/tervin-app/tests/thread_resume.rs#L905) checks the copied Task ID. It stops before registration and never exercises the next `thread_resume`.

### 6. Withholding the first prompt loses Muse reasoning effort

**Introduced.**

- **Input:** A recorded Muse session, a model whose catalogue advertises `high`, `effort: "high"` and a text prompt.
- **Actual:** The continuation removes the prompt from the launch config. Later `dispatch_prompt` reaches Muse's `send_input`, which calls `turn` with `None` for effort. The launch record still says `high`.
- **Expected:** The first `turn/start` carries the selected `reasoningEffort`, as it did before.

[commands.rs:7428–7444](crates/tervin-app/src/commands.rs#L7428), [muse/mod.rs:1428–1429](crates/agent-runtime/src/muse/mod.rs#L1428), [1463–1465](crates/agent-runtime/src/muse/mod.rs#L1463), [1505–1507](crates/agent-runtime/src/muse/mod.rs#L1505).

### 7. Attachment-only prompts silently disappear

**Introduced.**

- **Input:** A recorded Claude or ACP session with `prompt: ""` and `attachments: [{"kind":"selection","text":"Review this"}]`.
- **Actual:** `continue_session` takes the attachments, filters out the empty prompt and returns success without sending anything.
- **Expected:** Deliver the attachment as the original adapter launch path did, or explicitly refuse the request.

[commands.rs:7428–7442](crates/tervin-app/src/commands.rs#L7428), [claude/mod.rs:990–993](crates/agent-runtime/src/claude/mod.rs#L990), [acp/mod.rs:751–755](crates/agent-runtime/src/acp/mod.rs#L751).

### 8. The 30-second timeout can report failure after delivery

**Introduced.**

- **Input:** A recorded Codex app-server or Muse session whose agent reads `turn/start` promptly and acknowledges it after 35 seconds.
- **Actual:** Tervin times out at 30 seconds, requests shutdown, releases the hold and reports that the agent did not read the prompt. The agent may already have started work.
- **Expected:** Preserve the adapter's existing acknowledgement budget and distinguish an uncertain delivery from a prompt known not to have been read.

[commands.rs:7405–7407](crates/tervin-app/src/commands.rs#L7405), [7443–7457](crates/tervin-app/src/commands.rs#L7443), [codex/app_server.rs:53](crates/agent-runtime/src/codex/app_server.rs#L53), [1536–1548](crates/agent-runtime/src/codex/app_server.rs#L1536), [muse/mod.rs:203](crates/agent-runtime/src/muse/mod.rs#L203), [1466–1469](crates/agent-runtime/src/muse/mod.rs#L1466).

Both adapters allow 60 seconds for the response. The new wrapper measures more than the outgoing write.

### 9. Session lookup conflates unrelated runtimes

**Introduced.**

- **Input:** ACP runtime A has a recorded Role session named `sess-1`. Independently, runtime B issues `sess-1` outside Tervin. Continue B's session using B's profile.
- **Actual:** The query finds A's record, and the execution identity comparison refuses B with `resume_profile_changed`.
- **Expected:** B's unrelated, unrecorded session retains its previous behaviour. Session identifiers need their runtime namespace.

[store.rs:2045–2056](crates/block-engine/src/store.rs#L2045), [commands.rs:7349–7379](crates/tervin-app/src/commands.rs#L7349).

### 10. The working tree lacks the base branch's permission-gate E2E fixes

**Present in the requested diff, caused by branch divergence.** The change commit itself did not introduce these reversions.

- **Input:** Run the edit-approval scenario in `permission-gate.e2e.ts`.
- **Actual:** The scripted Proofmesh no longer answers `list_repositories` with a repository list. The application cannot resolve the fixture repository, so the expected impact statement cannot be produced. The earlier-Thread cleanup and agent identity assertion are also missing.
- **Expected:** Preserve the fixes already on `origin/v3-p4-models` in `e1cc43ff`.

[proofmesh.py:20–41](tests/e2e/fixtures/proofmesh.py#L20), [proofmesh.rs:694–717](crates/tervin-app/src/proofmesh.rs#L694), [permission-gate.e2e.ts:346–354](tests/e2e/permission-gate.e2e.ts#L346).

## P3 — Accuracy and coverage

- **UUID matching is asymmetric.** [store.rs:2041–2056](crates/block-engine/src/store.rs#L2041) normalizes the incoming ID but leaves stored values untouched. An uppercase stored UUID does not match a lowercase request. The test covers only the reverse direction.
- **The missing-Task refusal can misstate the record.** [commands.rs:7491–7505](crates/tervin-app/src/commands.rs#L7491) says the tools were not recorded even when the tools exist and only the Task is missing.
- **The architecture overstates the guarantee.** [ARCHITECTURE.md:814–818](docs/ARCHITECTURE.md#L814) promises preservation or refusal more broadly than findings 1–3 support. A recorded composer session without a Task also legitimately has no hold.
- **The mode check is not always an observation.** Claude's metadata initially echoes the requested mode at [claude/mod.rs:882–887](crates/agent-runtime/src/claude/mod.rs#L882). The comment at [commands.rs:7409–7410](crates/tervin-app/src/commands.rs#L7409) claims stronger evidence than that adapter supplies.

## What checks out

- I found no additional production route to `runtime.resume` beyond the two command paths reviewed.
- On both paths, when a hold is reconstructed, `hold_to` runs before `runtime.resume`. The arbiter reads that hold before evaluating ordinary Rules.
- Returned launch and mode-check errors release the hold. However, `shutdown()` only requests termination. The new failure path releases the hold and can retire a worktree before termination is confirmed, as the distinction at [runtime.rs:1493–1500](crates/agent-runtime/src/runtime.rs#L1493) makes clear.
- The new Thread carries the Role snapshot, Task ID and requested launch mode through registration. Finding 5 limits what that record can subsequently do.
- Ordinary composer launches, handoffs and triggers without `resume_id` retain their existing launch path. I found no direct production regression there.

The first three findings prevent the change from establishing its central guarantee. The adapter regressions also need addressing before merge.

**NO-GO.**