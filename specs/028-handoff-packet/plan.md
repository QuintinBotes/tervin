# Implementation Plan: The handoff packet (Context Bundle format v2)

**Branch**: `028-handoff-packet` | **Date**: 2026-11-04 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/028-handoff-packet/spec.md`, checked against the working tree on branch `v3-p4-models` (baseline `f4d0a10` plus the uncommitted ACP edits listed in `git status`, none of which touch a file this plan changes except `docs/AGENTS.md` and `docs/superpowers/TODO.md`, whose edits are outside the handoff section).

## Summary

`ContextBundle` (`crates/agent-runtime/src/handoff.rs:200`) becomes the v2 packet in place: a document ceiling with named cuts, a test line that says who observed it, an ask for the next agent, a left-out list, a `## Packet` version line, and a SHA-256 digest that the send binds to. The digest is `block_engine::run::packet_hash`, beside `spec_hash` (`crates/block-engine/src/run.rs:572`). The send writes a handoff Run and a new `handoff.sent` event to both Threads. The observed-versus-reported bit for an exit status is carried by a new `exit_observed` field on `command.completed` and a new nullable `exit_witness` column on `blocks`. A Stint `stint.handoff/1` packet is read by a mapper in the same module (US4). The packet is read and edited in a new `HandoffModal` before any send (the spec's default for owner decision 1).

## Technical Context

**Language/Version**: Rust 1.82 MSRV (workspace `Cargo.toml`), TypeScript with React 19 (`ui/`).

**Primary Dependencies**: existing only. `sha2 0.11` stays in `block-engine`, `tervin-app`, `tervin-work` (`crates/*/Cargo.toml`); `agent-runtime` gains none and calls `block_engine::run::packet_hash` (it already depends on `block-engine`, `crates/agent-runtime/Cargo.toml:28`). No JSON Schema crate exists in the workspace (grep for `jsonschema` in every `Cargo.toml` finds nothing), so Stint validation is hand-written against the vendored schema's `required` list (research R9).

**Storage**: workspace SQLite in `block-engine` (`crates/block-engine/src/store.rs`, `SCHEMA_VERSION = 2` at `:39`). One new nullable column `blocks.exit_witness`; see research R4 and the review gate in tasks. The board's SQLite (`tervin-work`) is untouched.

**Testing**: `cargo test --workspace --no-fail-fast`; `pnpm exec vitest run --maxWorkers=4`; `pnpm lint`; `pnpm typecheck`. Real-thing tests: unit tests over real event streams in `handoff.rs`; a tervin-app integration test that launches a real ACP agent (a Python script over a real pipe, the pattern of `crates/tervin-app/tests/task_launch.rs:197-213`) against a real temporary `Store`; jsdom tests for the modal and the trace row.

**Target Platform**: macOS (the only exercised platform, CLAUDE.md Status).

**Project Type**: desktop app (Tauri host plus React UI) over a Rust workspace.

**Performance Goals**: building a packet stays one read of up to 50,000 events (`commands.rs:4934`) plus one `query_blocks` page for the Thread; the fit loop re-renders at most seven times (six cuts plus the first render).

**Constraints**: the packet is at most `PACKET_CEILING_TOKENS = 2_000` estimated tokens at `ceil(chars / 4)`, so 8,000 characters, unless the never-cut sections alone exceed it (US1). Nothing new leaves the machine; a packet send carries no attachments.

**Scale/Scope**: one Rust module extended (`handoff.rs`), one event added, one column added, three IPC commands' request or response shapes extended (`thread_handoff`, `thread_start`, `thread_send`), one UI component added (`HandoffModal`), one trace row kind drawn.

## Constitution Check

*GATE: evaluated before Phase 0 and re-evaluated after Phase 1. Numerals are `.specify/memory/constitution.md`'s.*

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | `Observer::Tervin` only for an exit Tervin waited on (`exit_witness = tervin`), never for a runtime's reported code (Codex) or an inferred one (Claude). Every test line not `Tervin` gets the sentence under the list. A Stint verdict is `Foreign`, never a `TestSummary`. An over-ceiling packet says by how much. "about" is always drawn beside the estimate. |
| II Real-thing testing | Pass | Packet tests run real event streams through `from_events`; the send test drives a real ACP agent over a real pipe and hashes the receiver's real `user.prompted` bytes; the store test opens a real SQLite file in a temp dir. Python absent returns early with the reason. What the integration test cannot reach (the `#[tauri::command]` bodies) is written down in the test, as `thread_worktrees.rs:801-804` does. |
| III Consent | Pass | The whole packet is on screen in `HandoffModal` before Launch; Launch is refused when the box's digest differs from the one the press carried; a packet send with attachments is refused. No new data source enters a packet. |
| IV Gate integrity | Pass with gate | The press binds to the digest of the displayed text. IPC surface change (FR-007) and the `blocks` column (SQLite schema) each get a written plan and an adversarial Codex review task before code (T002, T003). No policy, approval, audit, seal or hook change. A handoff Run uses the existing seal unchanged. |
| V Out-of-process extension | Pass | Stint's packet is data, validated and drawn by Tervin; Stint's rules are `Unattributed` with "refused by Stint rules:", never relabelled as Tervin's. |
| VI Host neutrality | Pass | `Observer::Runtime { name }` takes `event.agent.display_name`; no adapter is named in `handoff.rs`. Only the ACP adapter sets `exit_observed: true`, because only it waits on a process (`acp/normalize.rs:497-533`). |
| VII One list | Pass | `handoff.sent` is entered once in `EventPayload` and `kind()`; `docs/ARCHITECTURE.md:73` "32 event names" becomes 33 in the same commit (`docs.cratemap.test.ts:430`); the severity test's `EVERY_KIND` (`ui/src/lib/severity.test.ts`) gains the name. Headings stay single literals read and written from one place. The Stint `required` list is read from the vendored schema by the test rather than copied. |
| VIII Smallest change | Pass with notes | No new Rust module (FR-001), no new dependency, no new IPC command. Two additions are justified in Complexity Tracking. |

Post-design re-check (after Phase 1): unchanged. The design added no module, command or dependency beyond the two rows below.

## Project Structure

### Documentation (this feature)

```text
specs/028-handoff-packet/
├── plan.md              # This file
├── research.md          # Phase 0: decisions R1-R12
├── data-model.md        # Phase 1: entities and rules
├── quickstart.md        # Phase 1: validation scenarios
├── contracts/
│   ├── packet-format.md # the rendered document, headings, cut order, read-back
│   ├── ipc.md           # thread_handoff / thread_start / thread_send changes
│   └── handoff-sent.md  # the event and the handoff Run intent
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
crates/tervin-core/src/events.rs            # handoff.sent variant + kind(); command.completed gains exit_observed
crates/block-engine/src/run.rs              # packet_hash beside spec_hash
crates/block-engine/src/model.rs            # Block.exit_witness, ExitWitness
crates/block-engine/src/query.rs            # BlockSummary.exit_witness
crates/block-engine/src/store.rs            # blocks DDL, ADDED row, upsert_block, row_to_block, query_blocks
crates/agent-runtime/src/handoff.rs         # the packet: fit, TestLine/Observer, ask, left_out, ## Packet, Stint mapper
crates/agent-runtime/src/lib.rs             # export line :60 gains the new public types
crates/agent-runtime/src/acp/normalize.rs   # command_finished sets exit_observed: true
crates/agent-runtime/src/{claude,codex}/…   # constructions of command.completed gain exit_observed: false
crates/agent-runtime/tests/fixtures/stint/  # vendored schema and three examples (Stint 9a72d30)
crates/tervin-app/src/agent_blocks.rs       # Block.exit_witness from the event
crates/tervin-app/src/commands.rs           # thread_handoff, thread_start, thread_send; pub helpers for tests
crates/tervin-app/tests/handoff_packet.rs   # new integration test (ACP over a real pipe)
ui/src/lib/api.ts                           # TS mirror: ContextBundle v2, TestLine, Observer, HandoffResponse, PacketSend
ui/src/lib/strings.ts                       # packet strings; "Left out:" relabelled "Not included:"
ui/src/components/HandoffModal.tsx          # new: packet block, facts strip, Ask of next row, Launch
ui/src/components/ThreadPanel.tsx           # HandoffButton opens the modal; PreparedBriefing moves into the modal
ui/src/surfaces/runs/RunTrace.tsx           # handoff row for handoff.sent
docs/AGENTS.md, docs/ARCHITECTURE.md, docs/superpowers/TODO.md
```

**Structure Decision**: every change lands in an existing module of an existing crate, except one UI component (`ui/src/components/HandoffModal.tsx`, which `ui/src/components/empty.dom.test.tsx`'s table must list) and one integration test file. `docs.cratemap.test.ts:224` (`every_module_added_since_the_first_release_is_named_in_the_document`) is unaffected because no module is added under `crates/*/src/`.

## Design summary (detail in research.md and data-model.md)

1. **Fit, not cap.** `ContextBundle::fit(&mut self)` renders, measures `ceil(chars/4)`, and applies the six cuts of US1 in order, re-rendering after each, recording each in `cut` and in `omissions`; `to_prompt(&self)` stays the pure renderer. The existing per-list caps in `from_events` (`MAX_ITEMS`, `:457-470`) stay; cut 2's "N earlier commands" replaces the cap's entry rather than adding a second one (R2).
2. **Command pairing fix.** Every normaliser emits `command.output` before `command.completed` (`claude/normalize.rs:1138` then `:1168`; `acp/normalize.rs:509` then `:523`; `codex/normalize.rs:341` then `:389`), but `from_events` attaches output to `commands.last_mut()` (`handoff.rs:329-345`), which is the previous completed command. US1's own test stream exposes this. `command.started` now opens a record that output attaches to and `command.completed` closes (R3). The same open record is US3's in-flight step.
3. **Observer.** `TestLine.by` comes from the Thread's Blocks (`BlockFilter::for_thread`, `query.rs:95`, through `Store::query_blocks`, `store.rs:832`, which returns `BlockSummary` with `exit_code` and `tests`, `query.rs:116-139`) and from `test.completed` events. `Tervin` requires `exit_witness == Some(Tervin)` (R4). A relayed event and the Block built from the same command are one line (R5).
4. **Digest and send.** `HandoffResponse` gains `tokens_estimate`, `cut`, `packet_sha256`; `thread_start` and `thread_send` take an optional `packet: PacketSend`; the host checks ask, attachments and digest before any side effect, then writes the Run and both `handoff.sent` copies after the launch or send succeeds (R6, R7).
5. **Second hop.** `handoff.sent` sits in the receiver's own stream, so `from_events` on the receiver sees it and the briefing together; no host-side comparison is needed (R8).
6. **Stint.** `ContextBundle::from_stint(json: &str)` in `handoff.rs` (R9); its product caller is 025 US2.
7. **UI.** `HandoffButton` (`ThreadPanel.tsx:2527`) opens `HandoffModal` instead of `prepareHandoff`; the modal holds the target choice, the editable mono block, the strip's facts, the `Ask of next` row and Launch (R10). `prepareHandoff` stays for `SpecsSurface.tsx`, its other caller.

## Open questions (carried from the spec, defaults unchanged)

1. **Where the packet is read** (spec Decision 1). [NEEDS CLARIFICATION: if the composer is to keep a reading surface, the design needs a second row drawn for it]. Default used by this plan: the modal. `PreparedBriefing` leaves the composer.
2. **Design gaps** (spec Decision 2): the packet block, the `Ask of next` row, and the strip's facts (chip, estimate, hash chip, observers line) in the modal are composed from D:414-456 and Glow primitives, not drawn. Also not drawn: the target choice in a modal opened from a Thread (D:414-456 is a Task launch with a profile row, not a reply-into-Thread choice), and which colour token the trace's `handoff` tag reads (`themes.ts` writes `#8B5CF6` as `roleReviewer` at `:649` and `wellAcc` at `:741`; neither is verified as the right chrome token).
3. **The ceiling** (spec Decision 3): 2,000 estimated tokens at 4 characters per token, kept as the spec argues.

Raised by planning, defaults stated, for the owner or the integrator:

4. **`task_launch` and FR-007.** FR-007 lists `task_launch` among the commands that gain packet fields; 012 FR-006 (`specs/012-coordinator/spec.md:102`) says 012 emits `handoff.sent` on every handoff launch, and no 028 story drives `task_launch`. Default: 028 defines `PacketSend` and the host check `check_packet_send` and wires them into `thread_start` and `thread_send`; 012 US4 wires `task_launch`. If the owner wants 028 to change `task_launch` too, one task is added after T040.
5. **The second-hop comparison as written is vacuous.** US3 compares SHA-256 of the receiver's first prompt with `handoff.sent.bundle_sha256`, but the host refuses any send whose bytes differ from that digest, so the two are always equal and "edited before it was sent" could never be drawn. This plan keys the sentence on `handoff.sent.edited` (the press's comparison of the sent digest with the digest `thread_handoff` answered) and uses the byte comparison only as a precondition for saying anything. When the bytes do not match the recorded digest (an adapter changed the prompt), nothing is said. Default: that third case draws no sentence.
6. **Schema version.** The brief for this plan says a schema change takes the next free `SCHEMA_VERSION` when it lands; `store.rs:60-79` says a new nullable column is a row in `ADDED` and needs no step. Default: add the `ADDED` row and take the next free version at landing, and let the adversarial review (T003) say whether the bump is needed.
7. **Orbit** (US4, FR-009): `orbit.final/1`'s field mapping is 018's against a fixture that does not exist in the tree. Default: 028 ships `Observer::Foreign`; the `## Reported by orbit` section is a task blocked on 018's fixture.
8. **Pane Blocks.** FR-003 counts a shell-integration pane as Tervin-observed, but no pane Block carries a `thread_id` (only `agent_blocks.rs:95` and test code in `ledger.rs` set it), so no pane Block can enter a packet. Default: pane Blocks keep `exit_witness = NULL`; no writer for them in 028.

## Spec claims found false or imprecise against the tree

- `run_trace.rs` "gains the `handoff` tag": `crates/tervin-app/tests/run_trace.rs` is a test of trace assembly; trace rows are drawn by `ui/src/surfaces/runs/RunTrace.tsx`, which today draws no tags at all (each row is `ts · payload.type`, `RunTrace.tsx:66`). The row is new UI; the Rust test asserts only that the trace carries the event.
- US1's test stream (`command.started`, `command.output`, `command.completed`) cannot pass against `from_events` as it is: output attaches to the previous command (`handoff.rs:329-345`). Fixed by design item 2.
- A Claude `cargo test` yields both a `test.completed` (`claude/normalize.rs:1179-1205`) and an agent Block whose `parsed.tests` is recovered from the same excerpt (`agent_blocks.rs:219`); the spec does not say these are one line. R5 makes them one.
- An interrupted Claude `Bash` step leaves both an unmatched `tool.requested` and an open `command.started` (`claude/normalize.rs:866-900`); `## Left out` names it once (R3).
- Spec line numbers are within a few lines everywhere checked (e.g. `spec_hash` is at `run.rs:572`, `thread_handoff` at `commands.rs:4925`).
- Stint line numbers and file contents (`handoff.schema.json`, `packet.md`, the three examples) are unverified here: no Stint clone is in the tree.

## Complexity Tracking

| Addition | Why needed | Simpler alternative rejected because |
|---|---|---|
| `command.completed.exit_observed` plus `blocks.exit_witness` column | FR-003 needs to tell an exit Tervin waited on (ACP terminal) from one a runtime reported (Codex); both arrive today as `exit_code_reported: true` and both become `Block.exit_code: Some` (`agent_blocks.rs:143-150`). | Inferring from the runtime id breaks Principle VI; pairing Blocks to events by order is fragile and wrong once `pane_agents` feeds the same bridge (`commands.rs:1269`); `Block.tags` is user-editable and would make an observation forgeable. |
| `HandoffModal.tsx` (new component) | The spec's default for Decision 1: a ten-section document cannot be read in a one-row composer (D:256-263). | `LaunchModal.tsx` is bound to a Task, `launch_preview` and `task_launch` (`LaunchModal.tsx:45-110`); a Thread handoff has no Task. Extending it would put a Thread-reply path into a Task-consent component. |
