## Verdict

**NO-GO.** The ordinary failed-command case is fixed, and the distinction between a reported and an observed exit status is sound. The new refusal reconciliation can still lose evidence of execution or attribute a refusal to the wrong party.

I reviewed `811ce00d` against `0bea0d9e`, including the plan, recorded protocol fixtures, consumers and tests. The counterexamples below are from tracing the code. I did not run Claude Code or the test suites, in keeping with the read-only request.

## Findings

### P1 — A remembered refusal can override evidence that the command actually ran

**Introduced.** [normalize.rs:1601](crates/agent-runtime/src/claude/normalize.rs#L1601), [normalize.rs:2304–2315](crates/agent-runtime/src/claude/normalize.rs#L2304), [hooks.rs:606](crates/agent-runtime/src/claude/hooks.rs#L606).

Consider an older, fail-open runtime. Tervin decides to deny a call with reason `Denied by Tervin Rules: blocked`, but the runtime has already timed out and executes the command. Its result contains:

```json
{
  "is_error": true,
  "content": "Denied by Tervin Rules: blocked"
}
```

The surrounding line also contains:

```json
"tool_use_result": {
  "stdout": "Denied by Tervin Rules: blocked",
  "stderr": "",
  "interrupted": false
}
```

`settle_refusal` accepts a substring match as proof that Tervin stopped the call. `!refused_by_tervin && ran(...)` then discards the execution evidence. With no earlier start, the entire command disappears, including its Block, Run and checkpoint.

The parent accepted the streams as evidence of execution. This matters because the project explicitly supports runtimes whose hooks can fail open.

Separate evidence of execution from recognition of a refusal echo. Matching text alone cannot overrule execution evidence.

### P1 — An unmarked refusal can become a failed Run

**Introduced for launched Threads. Already possible in transcripts.** [normalize.rs:1596–1603](crates/agent-runtime/src/claude/normalize.rs#L1596), [normalize.rs:2425–2440](crates/agent-runtime/src/claude/normalize.rs#L2425).

Announce a Bash call, have `can_use_tool` ask about it, and let another permission handler refuse it before Tervin answers. Give the result no execution metadata or streams and the text:

```text
Exit code 2 is what this one gives
```

This is the wording of the new test, with its rejection metadata removed.

The parent treated an unanswered call with an error and no streams as never run. HEAD emits `command.started`, output and a completion with reported exit 2 and `refused: false`. The command can acquire a failed Run when no enforced denial is present in the audit.

The plan acknowledges this ambiguity. The parser makes it broader than necessary by accepting arbitrary prose after the number, signed numbers and whitespace crossing a line boundary. Require the exact status-line shape supported by evidence, and retain contrary permission evidence.

### P2 — A pending hook refusal is indistinguishable from a confirmed refusal

**Introduced.** [normalize.rs:1993–2001](crates/agent-runtime/src/claude/normalize.rs#L1993), [normalize.rs:2286–2291](crates/agent-runtime/src/claude/normalize.rs#L2286), [hooks.rs:599–606](crates/agent-runtime/src/claude/hooks.rs#L599).

Consider this order for call `x`:

1. Tervin's hook decides to deny it.
2. Another handler's refusal wins.
3. The final `result` lists `x` in `permission_denials`, before the corresponding tool result arrives, or without one.
4. The other handler's result, if it arrives, says `recorder refused probe-a`.

The hook inserts an entry with `report: None` immediately. The summary reader interprets that as confirmation and suppresses Claude's denial. The later text does not match `mentions_permission`, so it cannot restore the missing event.

Previously the hook had no entry in this map, and the summary surfaced the denial.

There is also a stale-state case. A delayed hook decision can register after the tool result has already been processed. Nothing retires that entry at turn end. Confirmed and unresolved hook entries both survive until disconnection.

Track pending and confirmed refusals explicitly, independently of whether a delivery report is waiting.

### P2 — A late hook decision can discard a pending delivery report

**Introduced.** [normalize.rs:2281–2295](crates/agent-runtime/src/claude/normalize.rs#L2281), [mod.rs:1873–1892](crates/agent-runtime/src/claude/mod.rs#L1873), [state.rs:4980–5003](crates/tervin-app/src/state.rs#L4980).

For the same call ID, let a delayed hook overlap a permission prompt on a fail-open runtime:

1. `can_use_tool` sends a denial and stores its oneshot sender through `await_refusal`.
2. The delayed hook records its own denial through `refused`.
3. Claude returns the prompt denial's reason.

The second `HashMap::insert` drops the first sender. The arbiter treats that cancellation as `Delivery::Unheard`, even though the result confirms the prompt denial. Its enforced refusal Run can be lost.

The mutex serializes the writes, but it does not preserve both decisions. The reverse order loses the hook reason instead. A failed prompt write can also remove whichever entry currently occupies the ID.

Different call IDs are isolated correctly. The problem is competing decisions for one ID.

### P2 — The shell execution heuristic suppresses refusals of other tools

**Introduced.** [normalize.rs:1601](crates/agent-runtime/src/claude/normalize.rs#L1601), [normalize.rs:1891](crates/agent-runtime/src/claude/normalize.rs#L1891), [normalize.rs:2425–2430](crates/agent-runtime/src/claude/normalize.rs#L2425).

Give an `Edit` or MCP call an unmarked error result containing `Permission denied` and a structured result such as:

```json
"tool_use_result": {"error": "Permission denied"}
```

With no separate summary denial, the parent emitted `permission.denied`. HEAD considers any JSON object evidence of streams, sets `ran` to true and suppresses that event.

The change applies a shell-specific inference before determining the tool's name. Restrict the new suppression to shell calls with execution evidence.

The related mistake of accepting `{}` as Bash output streams predates this change.

### P2 — A normal exit can now be described as an interruption

**New consequence of an existing convention.** [agent_blocks.rs:262–266](crates/tervin-app/src/agent_blocks.rs#L262), [model.rs:31–35](crates/block-engine/src/model.rs#L31), [useLedger.ts:120–121](ui/src/surfaces/ledger/useLedger.ts#L120).

Run `exit 137` deliberately. Claude reports `Exit code 137` without an interruption flag.

The event correctly says failed with reported exit 137. The Block becomes `Interrupted`, the Ledger inherits that outcome, and the window says **“stopped partway.”** The command actually completed normally with a nonzero status.

The parent transcript reader produced a failed Block for this input. The plan explicitly adopts the existing 129–192 convention, so this is a design concern with the plan. A reported number alone does not establish termination by signal.

### P2 — A late refusal still appears under Commands run

**Pre-existing.** [mod.rs:244–251](crates/agent-runtime/src/claude/mod.rs#L244), [normalize.rs:1692–1750](crates/agent-runtime/src/claude/normalize.rs#L1692), [handoff.rs:836–848](crates/agent-runtime/src/handoff.rs#L836), [handoff.rs:1438–1449](crates/agent-runtime/src/handoff.rs#L1438).

Let Tervin's hook allow a call. Wait more than one second, then return a marked refusal from another hook.

The start has already been emitted. The completion correctly carries `refused: true`, preventing its Run and checkpoint. However, the handoff ignores `refused` and lists the command under **Commands run**, saying the runtime reported failure. The refusal text can also be emitted as command output.

The plan acknowledges the premature start. Its consequences extend beyond the timeline.

## Exit status and readers

For a genuine Claude-generated `Exit code 101` failure, **`exit_code_reported: true` and `exit_observed: false` are correct** under the contract in [events.rs:445–466](crates/tervin-core/src/events.rs#L445).

| Reader | Assessment |
|---|---|
| [agent_blocks.rs:242–275](crates/tervin-app/src/agent_blocks.rs#L242) | Retains the number correctly. Signal-range caveat above. |
| [ledger.rs:319–339](crates/tervin-app/src/ledger.rs#L319) | Records an eligible failed call once and copies the Block's status and code. |
| [Checkpoints](crates/tervin-app/src/agent_blocks.rs#L447) | Correctly excludes refused and replayed Blocks. A new failure qualifies when it belongs to a managed worktree. |
| [handoff.rs:896–904](crates/agent-runtime/src/handoff.rs#L896) | Preserves reported versus observed provenance, including test results. Late-refusal caveat above. |
| [disclosure.rs:686–703](crates/tervin-app/src/disclosure.rs#L686) | Exposes the reported number and both flags correctly. |
| [scf_runner.rs:373–397](crates/tervin-app/src/scf_runner.rs#L373) | Uses the tool error or nonzero outcome. It does not claim observation of the number. |
| [Window](ui/src/surfaces/ledger/useLedger.ts#L110) | Displays ordinary reported failures correctly. Signal-range caveat above. |

The outstanding question is whether the text actually came from Claude's status formatting. The flags themselves have the right meaning.

## Test review

### P3 — The Ledger test does not assert the Ledger's exit code

**Introduced.** [claude_asks.rs:597–623](crates/tervin-app/tests/claude_asks.rs#L597).

The test checks the number and provenance on `CommandCompleted`, then checks only the Run count, intent and outcome. A regression that stores `exit_code: None` or substitutes `1` for `101` in the Ledger would pass.

Add `assert_eq!(runs[0].exit_code, Some(code))`.

### P3 — The refusal tests do not exercise summary reconciliation or competing decisions

**Introduced coverage gap.** [claude_asks.rs:555–581](crates/tervin-app/tests/claude_asks.rs#L555), [claude_asks.rs:628–652](crates/tervin-app/tests/claude_asks.rs#L628), [claude-code.py:74–100](tests/e2e/fixtures/claude-code.py#L74), [claude-code.py:124–125](tests/e2e/fixtures/claude-code.py#L124).

The stand-in chooses exactly one refusal and never emits `permission_denials`. Removing the summary suppression entirely would leave the new hook assertion passing.

The Claude-refusal test also never asserts that Claude's refusal was attributed to `ProviderNative`. It proves absence of execution for the immediate results supplied. Its name promises more than the timing coverage supports.

The tests otherwise exercise meaningful boundaries: a real shell command, the real adapter over pipes, the shipped hook client, the arbiter and SQLite. The fixture explicitly discloses that Claude itself is simulated. That meets the project's testing standard for those boundaries.

## Recommendation

Keep the shared classifier and the reported-status contract. Before merging, separate refusal confirmation from delivery bookkeeping, preserve execution evidence when it conflicts with refusal text, and add tests for the competing-decision orders and persisted exit code.

`git diff --check HEAD~1 HEAD` passed. No files were changed.

**NO-GO.**