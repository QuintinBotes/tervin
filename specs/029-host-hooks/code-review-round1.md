# Spec 029 code review, round 1

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-029-code-review-brief.txt` (codex-cli 0.169.0; 168,441 tokens) against 0ff2dd1 on wave-3-host-hooks. The final answer is recorded below unedited.

```

Reviewed `65776f7..0ff2dd1` read-only. No files changed; no tests or live host runs performed.

1. **P2 — Concurrent normalization can permanently lose an event’s raw evidence.**  
   Locations: [mod.rs:519](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/mod.rs:519), [mod.rs:1191](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/mod.rs:1191).

   **Input:** The recorded `task_started` from `subagent-with-hooks.jsonl:22` and the matching `SubagentStart.json`, with this interleaving:

   - The stream normalizes `task_started`, creating its start event and stashing its raw, then releases the mutex before `Shared.emit`.
   - The hook observer acquires the mutex. Its duplicate start emits nothing, but `take(raw_sink)` takes the stream event’s raw.
   - The observer pauses before sending that raw. The stream’s `Shared.emit` finds an empty sink and sends its start event.
   - The persistence consumer processes the event before the observer sends the raw.

   [commands.rs:5099](/Users/quintinbotes/Projects/tervin-hooks/crates/tervin-app/src/commands.rs:5099) consequently persists the event without its body. Later raw delivery does not backfill it. The event’s raw pointer permanently names missing evidence.

   **Required:** Serialize normalization, raw draining and channel publication across both producers. Add a deterministic interleaving test that verifies the persisted raw body exists.

2. **P2 — `finished` is not terminal when a start is replayed.**  
   Locations: [normalize.rs:546](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/normalize.rs:546), [normalize.rs:712](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/normalize.rs:712).

   **Input:** Feed the recorded `SubagentStart` hook, then stream fixture lines **22, 46, 22, 46**: start, completed notification, repeated start, repeated completed notification.

   The repeated start finds the finished record but restores its `detached_subagents` entry. The notification arm checks that entry without rejecting `record.finished`, so Tervin records **two `subagent.finished` events for the same subagent**, each reporting 1 tool and 11,400 tokens. This violates D5’s terminal-state requirement.

   **Required:** Prevent later starts from rearming finished records, and make completion itself enforce terminal deduplication. Cover the entire replay sequence.

3. **P2 — The Tervin timeout recording still calls its run “Your … hook.”**  
   Locations: [normalize.rs:998](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/normalize.rs:998), [normalize.rs:3718](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/normalize.rs:3718).

   **Input:** Feed `user-prompt-submit-timed-out-tervin.jsonl` in order.

   Its markerless cancelled `hook_response` records the diagnostic summary:

   > Your `UserPromptSubmit` hook failed (exit 1)

   The later informational line correctly names Tervin’s hook, but does not correct that diagnostic. The new test checks only the denial reason, so it misses the false ownership claim.

   **Required:** Use ownership-neutral wording where the run carries no ownership evidence, preserving the diagnostic as D9 requires. Assert all emitted summaries and messages for the Tervin fixture.

4. **P3 — Architecture prose claims one more observed event than R14 establishes.**  
   Location: [ARCHITECTURE.md:973](/Users/quintinbotes/Projects/tervin-hooks/docs/ARCHITECTURE.md:973).

   **Evidence/check:** “five observed events beside” `PreToolUse` claims six observed events. R14 establishes five total; `TaskCompleted` never fired.

   **Required:** Say five additional events are registered, with four observed beside `PreToolUse`; keep `TaskCompleted` explicitly unobserved.

The remaining checks are sound on inspection: stdout has no rendering path; no hook permission decision prints `allow`, `ask` or `defer`; `Stop` and `SubagentStop` cannot receive exit 2 from the new client. Valid `PermissionRequest` returns silence without arbitration or permission side effects; malformed requests receive non-blocking errors. Older settings retain the reviewed PreToolUse-only shape, with `onFailure` confined to PreToolUse. Panel fired flags use server evidence, independently of `HookRun.is_tervin`. The normal recorded lifecycle correlates `agent_id` with `task_id` and preserves the detached parent-return exclusion. I found no mutex deadlock.

**NO-GO for merging.** Fix findings 1–3 with regression coverage and correct finding 4’s sentence first.
```
