Reviewed `43195e82` against `072210f1` (`HEAD~1`), including the requested consumers and the previous #945 review.

**The ordinary approval and take-back paths look sound. The commit does not yet satisfy the full honesty and exactly-once requirements.** I found two false execution claims, a lost execution case, and several timing and correlation problems.

This was a read-only source and fixture review. I ran no test suites or live agent sessions and changed no files. The inputs below are static counterexamples. I distinguish those from behavior established by the repository's recordings.

## Findings

### P1 — A refused Codex command still appears under “Commands run”

**Pre-existing, incompletely fixed.** [normalize.rs:686–700](crates/agent-runtime/src/codex/normalize.rs#L686), [normalize.rs:1003–1023](crates/agent-runtime/src/codex/normalize.rs#L1003), [handoff.rs:876–894](crates/agent-runtime/src/handoff.rs#L876), [handoff.rs:1438–1453](crates/agent-runtime/src/handoff.rs#L1438)

The new [refusal test](crates/agent-runtime/tests/codex_app_server.rs#L2774) supplies the counterexample itself.

1. Codex announces `rm -rf build` without a process ID.
2. Tervin denies its approval request.
3. Codex completes the item with `status: "failed"`, no exit code and no output.

The adapter suppresses the start but deliberately emits `command.completed` with `refused: false`. Handoff accepts a completion without a start as an execution and renders:

```text
## Commands run

- `rm -rf build` (the runtime said it failed)
```

The packet can also list the same action among the refusals. The timeline reports a failed command. AgentBlocks correctly opens no Block, and the execution ledger writes no Run.

The new test explicitly accepts this contradictory event stream. A failed approval request needs to remain distinguishable from a failed execution all the way through handoff.

### P1 — Claude permission acceptance can now create a false execution Run

**Introduced for the Ledger. The premature start existed before.** [transcript.rs:447–459](crates/agent-runtime/src/claude/transcript.rs#L447), [transcript.rs:547–553](crates/agent-runtime/src/claude/transcript.rs#L547), [ledger.rs:319–338](crates/tervin-app/src/ledger.rs#L319)

Consider a Bash call `t9` followed by this result:

```json
{
  "type": "user",
  "permissionDecision": {"decision": "accept"},
  "toolUseResult": "Error: spawn /bin/bash ENOENT",
  "message": {"content": [{
    "type": "tool_result",
    "tool_use_id": "t9",
    "is_error": true,
    "content": "spawn /bin/bash ENOENT"
  }]}
}
```

The shell never opened. `ran()` nevertheless returns true because permission was accepted. Tervin emits a start, output and completion, marks the completion `refused: false`, and can seal an observed failed execution.

The parent suppressed the execution Run for this unstructured error.

There is a second weakness in the same predicate. An unmarked error beginning `Exit code unavailable: permission denied` also passes. The implementation never checks for the numeric status the plan describes.

These are constructed transcript inputs. I found no recording establishing that every accepted error represents execution. That assumption needs stronger evidence before it determines permanent ledger history.

### P2 — Codex can release a start while its approval is open

**Pre-existing, incompletely fixed.** [normalize.rs:427–445](crates/agent-runtime/src/codex/normalize.rs#L427), [normalize.rs:675–684](crates/agent-runtime/src/codex/normalize.rs#L675), [app_server.rs:1632–1671](crates/agent-runtime/src/codex/app_server.rs#L1632)

Use the new test's `announced_and_asked()` input. Leave the arbiter unanswered, then send:

```json
{
  "method": "item/commandExecution/outputDelta",
  "params": {
    "threadId": "thr_1",
    "turnId": "turn_1",
    "itemId": "c1",
    "delta": "\n"
  }
}
```

The delta removes the pending start and publishes it immediately. Even a whitespace-only delta passes, although the output is subsequently trimmed to an empty excerpt. A later denial cannot retract the start.

Likewise, an announcement containing `processId: ""` immediately starts the command because only JSON null is checked.

I did not establish that either reviewed Codex version sends these sequences. The design currently depends on that protocol assumption. It does not enforce the unconditional claim in [CHANGELOG.md:37–39](CHANGELOG.md#L37).

### P2 — A failed command with execution evidence can lose its Block and Run

**Introduced.** [normalize.rs:686–700](crates/agent-runtime/src/codex/normalize.rs#L686), [normalize.rs:1258–1277](crates/agent-runtime/src/codex/normalize.rs#L1258), [agent_blocks.rs:251–258](crates/tervin-app/src/agent_blocks.rs#L251)

Announce `c1` without a process ID. Send no deltas. Complete it with:

```json
{
  "id": "c1",
  "type": "commandExecution",
  "command": "make",
  "status": "failed",
  "processId": "4242",
  "exitCode": null,
  "aggregatedOutput": "",
  "durationMs": 1500
}
```

The completion itself names the process. The new predicate ignores that evidence and discards the pending start. AgentBlocks receives a completion with no open call, so there is no Block, Run or checkpoint.

A related regression exists for the already-supported `exit_code` and `aggregated_output` aliases. The typed item accepts them, but the new raw-JSON predicate reads only camelCase. A failed completion containing `exit_code: 7` loses its start.

The parent retained the start in both cases. Execution evidence should be derived from one typed representation.

### P2 — A backdated start can disappear from the restored timeline

**Introduced interaction with a pre-existing UI assumption.** [store.ts:5541–5554](ui/src/lib/store.ts#L5541), [store.ts:6351–6354](ui/src/lib/store.ts#L6351), [commands.rs:9171–9177](crates/tervin-app/src/commands.rs#L9171), [commands.rs:9337–9344](crates/tervin-app/src/commands.rs#L9337)

1. Codex announces a processless command at 10:00.
2. A message at 10:01 becomes the last stored event.
3. Tervin quits. The command completes while it is away.
4. On take-back, the UI hears the newly released `command.started`, dated 10:00, before its database insert. The history query returns the page ending at 10:01.

There is no overlapping event ID. `fromPage()` uses timestamps to decide which live events belong after the page and discards the start as old. The completion can subsequently arrive without it.

The database and Ledger survive this race. The displayed timeline can remain incomplete until another history load.

The managed event drain broadcasts before persistence, despite the contrary comment at [store.ts:9098](ui/src/lib/store.ts#L9098). Backdated events make that distinction important.

### P2 — An interrupted turn can leave a start eligible for release indefinitely

**Introduced.** [normalize.rs:93–98](crates/agent-runtime/src/codex/normalize.rs#L93), [normalize.rs:619–653](crates/agent-runtime/src/codex/normalize.rs#L619), [normalize.rs:433](crates/agent-runtime/src/codex/normalize.rs#L433)

Announce `c1` without a process ID, interrupt the turn before its item completes, then deliver a late output delta for `c1`.

The turn ending does not retire the pending start. The delta releases it after `thread.completed`, opening a running Block after [AgentBlocks has already abandoned the turn's calls](crates/tervin-app/src/agent_blocks.rs#L279).

This does not change the Thread's explicit state to Executing. It can leave a running Block until another terminal event. The pending entry also survives detach and restore.

The plan's statement that an ended turn cannot be put back to work needs qualification. Pending starts need an explicit lifetime and a policy for late evidence.

### P2 — Multiple approval callbacks can overwrite another execution's evidence

**Pre-existing ledger attribution problem, with a new timing consequence.** [app_server.rs:453–455](crates/agent-runtime/src/codex/app_server.rs#L453), [app_server.rs:2082–2090](crates/agent-runtime/src/codex/app_server.rs#L2082), [normalize.rs:704–707](crates/agent-runtime/src/codex/normalize.rs#L704), [ledger.rs:325–329](crates/tervin-app/src/ledger.rs#L325)

The repository's [earlier Codex gate review](specs/027-codex-app-server/review-gate.md#L60) identifies multiple callbacks sharing an item ID.

Consider one processless item `c1` whose outer shell is approved at 10:00. It runs silently, then requests approval for a nested command under a distinct `approvalId` at 10:02.

- Approve the nested command and the pending outer start moves to 10:02.
- Deny it and let the outer shell finish successfully. The newest decision for `c1` can suppress the outer execution Run through `gate_of_call`.

The adapter passes only the item ID into both mechanisms. The plan's assertion that a second question merely moves the date assumes every question is about starting the same execution.

### P3 — The existing running-across-quit test no longer exercises an open Block

**Introduced coverage regression.** [thread_held.rs:87–90](crates/tervin-app/tests/thread_held.rs#L87), [thread_held.rs:507–536](crates/tervin-app/tests/thread_held.rs#L507)

The fixture's command has no `processId` and sends no delta before quitting. Under HEAD, that test carries an unannounced start in the normalizer. It previously carried an open Block through `AgentBlocks::carry` and `restore`.

The new approval test also exercises a pending start. Retain both cases and restore a genuine in-flight case using a process ID or a pre-quit delta. Assert the start is already recorded before quitting.

### P3 — The plan overstates transport isolation and deduplication

**Introduced.** [plan.md:27–31](specs/codex-start-948/plan.md#L27), [normalize.rs:307–308](crates/agent-runtime/src/codex/normalize.rs#L307), [normalize.rs:959–979](crates/agent-runtime/src/codex/normalize.rs#L959)

- `codex exec` is changed. An `item.completed` with `status: "declined"` and `aggregated_output: "rejected"` previously emitted output followed by a denial. HEAD emits only the denial. The change is sensible, but the plan says the transport is unchanged.
- Two `item/started` notifications for `c1` with `processId: "7"` produce two starts. The pending map prevents a second release of a saved start, but does not deduplicate already-emitted starts. That underlying behavior predates HEAD.

## Checks that held

- **Printed timestamps.** I found no unrelated timestamp regression from moving stamping into `CodexNormalizer::event`. The oversized-line diagnostic was reordered correctly, replayed approval events retain their explicit timestamp, and the held process exit retains its separately supplied time.
- **Ordinary take-back.** `detach` waits for the reader and approval handlers. The saved start retains its timestamp, command, identity and directory. `holds.rs` drains stored events before carrying Blocks and restores them before the new event drain begins.
- **Ordinary command correlation.** A processless announcement followed by output, more output and completion publishes one start. The declined branch correctly suppresses Codex's refusal text. The SCF consumer pairs the ordinary command lifecycle correctly.
- **Claude explicit refusals.** The structured rejection markers take precedence over acceptance and result text. The existing captured non-execution markers remain recognized. The transcript's successful result emits the expected start, output, completion and tool completion.
- **Pane timing.** [pane_agents.rs:247–250](crates/tervin-app/src/pane_agents.rs#L247) still dates events when read. The plan acknowledges this limitation accurately.

The documentation should distinguish the evidence actually available from the guarantees being claimed, particularly [ARCHITECTURE.md:160–164](docs/ARCHITECTURE.md#L160) and the changelog's unconditional refusal and failed-command statements.

The most important release blockers are the handoff contradiction and the new Claude execution classification. Both can put an execution into a durable record without sufficient evidence that it happened.

**NO-GO**