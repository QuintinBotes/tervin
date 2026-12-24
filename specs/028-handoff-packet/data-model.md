# Data model: The handoff packet (Context Bundle format v2)

Every type below extends an existing one in place unless marked new. Paths are checked against the working tree; new names are this plan's.

## HandoffPacket = `ContextBundle` v2

`crates/agent-runtime/src/handoff.rs:200` (struct), TS mirror `ui/src/lib/api.ts:2222`.

| Field | Type | Status | Rule |
|---|---|---|---|
| `task`, `origin`, `outcome`, `plan`, `files_touched`, `commands`, `problems`, `refusals`, `last_message`, `carried_from`, `carried_briefing`, `omissions` | as today | unchanged | `omissions` is what Tervin did not carry, rendered `## Not included`. |
| `tests` | `Vec<TestLine>` | changed from `Vec<String>` | See TestLine. Never cut. Not lifted on read-back (`handoff.rs:496-499`). |
| `ask_of_next` | `String` | new | 1 to 400 characters after trim; blank refuses the send. Proposed by Tervin (below), confirmed or rewritten by a person. Rendered `## Ask of next`; never cut; not lifted by `absorb_briefing`. |
| `left_out` | `Vec<String>` | new | Required, may be empty, never absent. Entries: "In-flight step unknown: <step>" for each step still open at the end of the stream, then lines the person typed. Rendered `## Left out`, "- nothing recorded" when empty. Never cut. |
| `cut` | `Vec<String>` | new | The cuts `fit` applied, in order, in the same words as their `## Not included` entries. Empty when nothing was cut. |
| `tokens_estimate` | `usize` | new | `ceil(prompt.chars().count() / 4)` of the final prompt. |
| `over_ceiling_by` | `Option<usize>` | new | `Some(tokens_estimate - 2000)` when still over after cut 6. |
| `version` | `String` | new | `"tervin.handoff/2"` on every packet built; read back from `## Packet`; absent means v1. |
| `from_thread` | `Option<String>` | new | The Thread id the packet was built from, from the events' `thread_id`. |
| `built_at` | `Option<Timestamp>` | new | Set by the caller (`thread_handoff`), so tests render deterministically. |
| `receipt` | `Option<String>` | new | Second-hop sentence for `## Where it got to`: "carried unedited (sha256 <7 hex>)" or "edited before it was sent"; `None` otherwise (research R8). |

**Proposed ask** (US3): "Check the unknown step first: <command>." when `left_out` has a Tervin entry; "Continue from where it got to." when the outcome is Completed; otherwise "Continue the task; it was still working when this handoff was taken, so check its last edits first."

**Cut order** (US1, applied by `fit` until the estimate is at most 2,000):
1. excerpts of every command but the last three that exited non-zero: "excerpts of M commands";
2. commands beyond the last six: "N earlier commands" (one entry; N counts every command not rendered, including those `from_events` already dropped);
3. `carried_briefing` to 2,000 characters;
4. files beyond six (wording follows the existing "{n} further files", `handoff.rs:445`);
5. the last message to 1,000 characters;
6. the task to its first 1,200 characters: "the task, cut at 1,200 characters; the Thread's first prompt holds the rest".

Never cut: refusals, tests, `## Left out`, `## Ask of next`, `## Packet`.

**Section order**: opening, `## The task`, `## Where it got to`, `## The plan it was following`, `## Files involved`, `## Commands run`, `## Tests`, `## Problems still open`, `## Refused actions`, `## Ask of next`, `## What it said last`, `## The briefing this Thread began with`, `## Left out`, `## Not included`, `## Packet`. (`## Left out` placement before `## Not included` is this plan's choice; the spec fixes only the ask's position and `## Packet` last.)

## TestLine (new)

`handoff.rs`. `{ suite: String, passed: u32, failed: u32, skipped: u32, exit_code: Option<i32>, by: Observer }`.

Rendered:
- `Tervin`: "- `<suite>`: P passed, F failed, S skipped; exit <code> observed by Tervin in Block <id>"
- `Runtime` with `exit_code: None`: "- `<suite>`: …; as reported by <name>, which gave no exit status"
- `Runtime` with `exit_code: Some(c)`: "- `<suite>`: …; exit <c> as reported by <name>"
- `Foreign`: "- verified by <tool>: `<suite>`, P passed, F failed (exit <c>)"

When any line is not `Tervin`, one sentence follows the list: "Reported lines are the agent's own account of its tool output; Tervin did not see the process exit." When there is no line, no `## Tests` section and `omissions` gains "no test run was recorded on this Thread".

Built (research R5): Blocks of the Thread with `tests: Some` first; then `test.completed` events, deduplicated against Block lines by command text and counts.

## Observer (new)

`handoff.rs`, serde `tag = "kind"`, snake_case. `Tervin { block_id: String } | Runtime { name: String } | Foreign { tool: String }`.

- `Tervin` iff the Block's `exit_witness == Some(ExitWitness::Tervin)` and `exit_code.is_some()` and `tests.is_some()`.
- `Runtime { name }`: every other Block line, and every `test.completed` not matched to a Block; `name` is `event.agent.display_name` for an event and the Thread's runtime display name for a Block.
- `Foreign { tool }`: only from `from_stint` ("Stint's daemon") and, later, Orbit ("orbit verify").

## ExitWitness (new) and `Block.exit_witness`

`crates/block-engine/src/model.rs`: `enum ExitWitness { Tervin, Runtime }`, snake_case. `Block.exit_witness: Option<ExitWitness>` (`model.rs:178`), `BlockSummary.exit_witness` (`query.rs:116`). Column `blocks.exit_witness TEXT` NULL, appended to the DDL (`store.rs:257-285`) and to `ADDED` (`store.rs:653-661`); written by `upsert_block` (`store.rs:712`), read by `row_to_block` (`store.rs:2849`) and the summary select (`store.rs:962`). `NULL` means not recorded (every pane Block, every row written before this change).

Set by `agent_blocks.rs` on `command.completed`: `exit_code_reported && exit_observed` is `Tervin`; `exit_code_reported && !exit_observed` is `Runtime`; otherwise `None`.

## `command.completed.exit_observed` (new field)

`crates/tervin-core/src/events.rs:386`. `#[serde(default)] exit_observed: bool`. True only from `acp::normalize::Normalizer::command_finished` (`acp/normalize.rs:497`). Every other construction writes `false`.

## `handoff.sent` (new event)

`EventPayload::HandoffSent`, `#[serde(rename = "handoff.sent")]`, `kind()` arm `"handoff.sent"`.

| Field | Type | Rule |
|---|---|---|
| `from_thread` | `ThreadId` | The Thread the packet was built from. |
| `to_thread` | `ThreadId` | The Thread that received it: new (`thread_start`) or existing (`thread_send`). |
| `from_role`, `to_role` | `Option<String>` | Role names when 005 supplies them; `None` until then. |
| `from_runtime`, `to_runtime` | `String` | Runtime display names. **Not in the spec's field list**; added so the trace row can name two runtimes when either Role is absent (FR-012). Flagged for the owner. |
| `bundle_sha256` | `String` | 64 lowercase hex, `packet_hash` of the sent bytes. |
| `edited` | `bool` | `bundle_sha256 != prepared_sha256`. |
| `tokens_estimate` | `usize` | As in the packet sent (recomputed by the modal from the box when edited). |

Written once to each Thread's stream after the send succeeds; never for a refused or unsent packet (FR-012).

## Handoff Run

A `block_engine::run::Run` (`run.rs:242`) appended by `record_handoff`: `actor: Human`, `gate: Ungated`, `outcome: Ok`, `thread_id: Some(to_thread)`, `cwd` of the receiving Thread, `intent` = compact JSON `{"kind":"handoff","from_thread":"…","to_thread":"…","bundle_sha256":"…"}`. Sealed by the existing chain; no seal change.

## PacketSend (new, IPC request part)

`commands.rs`, `#[derive(Deserialize)]`: `{ from_thread: String, packet_sha256: String, prepared_sha256: String, ask_of_next: String, tokens_estimate: usize }`. Validation in `check_packet_send` (contracts/ipc.md).

## Foreign packet (Stint)

Input to `from_stint`: a `stint.handoff/1` JSON document. Field mapping is US4's, verbatim. Refusal mapping: `stint-rules` to `Unattributed` with reason prefixed "refused by Stint rules: "; `runtime` to `Runtime` with `carried_from = from.adapter`; `unattributed` stays `Unattributed`; every refusal has `carried_from` set from `carriedFrom` or `from.adapter`.

## State transitions of a handoff

`prepared` (thread_handoff answered; nothing recorded) → `edited` (box digest differs from prepared; UI only) → `refused` (check failed; nothing recorded) or `sent` (Run + two events). A prepared packet that is closed is discarded with nothing recorded.
