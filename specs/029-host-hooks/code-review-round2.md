# Spec 029 code review, round 2

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-029-code-review-brief-round2.txt` (codex-cli 0.169.0; 102,090 tokens) against c318e21 on wave-3-host-hooks. The final answer is recorded below unedited. Its pre-existing P2 (the raw consumer clears a backlog over 64 bodies, commands.rs:5107) is outside this diff and is tracked as its own issue.

```

Reviewed `c2ee662..c318e21` read-only. No files changed; no tests or live-host runs performed.

1. **Finding 1 — CLOSED.** [publish, mod.rs:160](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/mod.rs:160) holds one normalizer guard through normalization, raw draining, every raw send, and every event send. Both producers and all former `emit` callers use it.

   The regression checks the relevant persistence behavior. Its result with the fix is independent of scheduling; detection of the former split critical section remains probabilistic, accurately acknowledged in the comment. I did not independently reproduce the historical run counts. `user_prompt` unconditionally appends `UserPrompted`, which `prompted` recognizes, so the changed error branch is unreachable.

2. **Finding 2 — CLOSED.** [normalize.rs:548](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/normalize.rs:548) leaves a finished record’s tool ID and detached entry untouched. The completion guard independently rejects a finished record, including if the start check were disabled. The regression covers hook-first and stream-only `22, 46, 22, 46`, asserting one start, one finish, and an unclassified repeated completion with a raw reference.

3. **Finding 3 — CLOSED.** [normalize.rs:1010](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/normalize.rs:1010) uses ownership-neutral wording while retaining the diagnostic. The expanded test checks the complete recording’s emitted sentences and serialized events. I found no remaining emitted ownership claim lacking evidence on these recorded paths: blocking responses expose the command, and Tervin’s marker causes an earlier return.

4. **Finding 4 — CLOSED.** [ARCHITECTURE.md:973](/Users/quintinbotes/Projects/tervin-hooks/docs/ARCHITECTURE.md:973) now matches R14: five additional registrations, four observed firing, and `TaskCompleted` explicitly unobserved.

For live channels, **`publish` introduces no deadlock, raw loss, publication reordering, or event-before-raw delivery** across the stream, observer, inbound reply, interrupt, prompt, or reaper paths. Production closures perform synchronous normalization without acquiring another shared lock. `fire` releases the fired-set guard before observation, so metadata’s normalizer→fired-set order has no reverse acquisition.

No production path drains `raw_sink` or sends raw/events outside `publish`, except the unchanged, raw-free `gate_events` sends. The other two normalizer acquisitions only read. Nothing builds deferred functionality or changes the rules engine, schema, IPC commands, or shell-integration hooks.

**No new findings introduced by this diff.** One existing limitation qualifies any broader claim about persistence:

**P2, pre-existing and outside this diff — queued raw bodies can be discarded**, [commands.rs:5107](/Users/quintinbotes/Projects/tervin-hooks/crates/tervin-app/src/commands.rs:5107). Concrete input/interleaving: publish 66 `{"type":"system","subtype":"status"}` lines before the consumer runs. Its first iteration drains all 66 raws, removes the first event’s body, then clears the remaining 65 because the map exceeds 64 entries. Those later events persist without bodies. This occurs with correctly ordered publication and existed at `c2ee662`; the new test does not exercise that backlog.

**GO for merging this diff.** All four round-1 findings are closed. The unchanged consumer backlog issue warrants a separate fix.
```
