# Contract: `handoff.sent` and the handoff Run

## Event

Wire form (one `TervinEvent` per receiving stream; envelope as every event, `crates/tervin-core/src/events.rs:22`):

```json
{
  "type": "handoff.sent",
  "from_thread": "thr_a",
  "to_thread": "thr_b",
  "from_role": null,
  "to_role": null,
  "from_runtime": "Claude Code",
  "to_runtime": "Codex",
  "bundle_sha256": "<64 lowercase hex>",
  "edited": false,
  "tokens_estimate": 640
}
```

- Entered once: one `EventPayload` variant, one `kind()` arm. `docs/ARCHITECTURE.md:73`'s count rises from 32 to 33 in the same commit (`docs.cratemap.test.ts:430`). If `events.rs` names `handoff.sent` in backticks in its own prose, `docs/ARCHITECTURE.md` must name it too (`docs.cratemap.test.ts:460`).
- Written to `from_thread`'s stream and `to_thread`'s stream, each copy with the identity of the Thread it is filed under, and emitted on `thread://event`.
- Never written for a refused send, a closed modal, or a prompt that merely looks like a briefing (FR-010, FR-012).
- Readers in 028: `from_events_with_blocks` (receipt sentence) and `RunTrace.tsx` (trace row). Spec 010 reads it for the edge and the dot.

## Trace row (D:1353)

Tag `handoff`; main "<from_role> to <to_role>" when both Roles are present, else "<from_runtime> to <to_runtime>"; meta the event's time. One side alone is never drawn.

## Handoff Run

`intent` (compact JSON string, inside the existing seal):

```json
{"kind":"handoff","from_thread":"thr_a","to_thread":"thr_b","bundle_sha256":"<64 hex>"}
```

`actor: human`, `gate: ungated`, `outcome: ok`, `thread_id: to_thread`, `task_id`/`spec_hash`: none. 012 FR-006 names `kind`, `from_thread`, `bundle_sha256`; `to_thread` is added (research R7).
