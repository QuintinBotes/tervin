# feat-handoff-packet: what spec 028 still owed, against the redesign

Spec 028 (#124). The redesign (`specs/028-handoff-packet/redesign.md`) replaced the digest-bound
send with `thread_handoff_send` and a receipt naming one prompt event. This branch builds the
parts of US3 still owed on top of that, and nothing the redesign superseded.

## Protected surfaces touched

- **IPC (`tervin-app`)**: `thread_handoff` gains two optional arguments, `askOfNext` and
  `leftOut`. Absent, the command answers as before. A supplied ask that is blank after trim or
  over 400 characters is refused with `packet_blank_ask`, "Write one instruction for the next
  agent.", before the Thread is read, so nothing is kept. `ContextBundle` gains `ask_of_next` and
  `left_out` (both `#[serde(default)]`). No command is added; `thread_handoff_send` is unchanged.
- **Ledger**: one new moment, the ninth: a handoff that reached an agent. `deliver_handoff` writes
  one Run after the adapter handed the bytes over (`Sent.handed_over`), through `append_run`, with
  no change to the seal: actor `human` (the person's press), gate `ungated` (no rule is asked about
  a person's press), outcome `ok`, `thread_id` the receiving Thread, intent
  `{"kind":"handoff","from_thread","to_thread","prompt_event_id","bundle_sha256","edited","from_runtime","to_runtime","from_role","to_role"}`;
  `prompt_event_id` is the prompt the receipt names, so a trace draws each receipt's row from its
  own Run.
  `bundle_sha256` is the sha256 of the bytes sent (`handoff_snapshots::sha256_hex`, already the
  receipt's comparison). No Run for a send refused, failed, possibly sent, or only queued, the
  same rule as the receipt. A failed Run write never undoes the send: its sentence joins
  `receipt_problem`. `ledger.rs`'s header and `docs/ARCHITECTURE.md` name the ninth moment.

No event is added (`handoff.sent`, T028/T033, stays superseded by `handoff.received`), no schema
change, no digest in `block-engine` (T027/T032 superseded).

## The packet (`agent-runtime/src/handoff.rs`, not protected)

- T005: `from_events` keeps every `tool.requested` by id, closed by `tool.completed`; a
  `command.started` whose `call_id` is a request's id, or that follows a request with only a
  proposal between, is that call's command, one step named by the command. Unkeyed commands pair
  with their completions by `call_id`. A turn's end (idle, completed, failed) closes every open
  step, as `agent_blocks.rs` does: the host reports nothing more for one.
- T034: a step begun and never ended is "In-flight step unknown: <step>" in `left_out`; the
  proposed ask follows US3's three sentences; `## Left out` ("- nothing recorded" when empty) and
  `## Ask of next` are written after `## Refused actions` and before `## What it said last`, each
  line on one line and heading-escaped; neither is lifted on the next hop. A foreign (Stint)
  packet draws its own two sections only.

## The window and the trace (UI, not protected)

- The handoff window gains an `Ask of next` row and a `Left out` box; a change re-prepares the
  packet (a new snapshot) unless the text has been edited, in which case both are read-only, so an
  edit is never lost to a rebuild. A blank ask is the unmet reason and Launch sends nothing.
- The strip's "Left out:" over `omissions` becomes "Not included:".
- The Runs trace draws a `handoff` row for a `handoff.received` event when the Run's intent is a
  handoff: "<from role> to <to role>" when both Roles are recorded, otherwise the two runtimes.
