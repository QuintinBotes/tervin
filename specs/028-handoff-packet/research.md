# Research: The handoff packet (Context Bundle format v2)

Phase 0 of `/speckit-plan`. Each entry is a decision, why, and what else was weighed. Every tree fact was read at the working tree on `v3-p4-models`. The spec's one `[NEEDS CLARIFICATION]` is an owner decision and is carried, not resolved (plan.md, Open questions 1).

## R1. The ceiling and the estimate

- **Decision**: `PACKET_CEILING_TOKENS: usize = 2_000` and `CHARS_PER_TOKEN: usize = 4` as constants in `handoff.rs`, each with the spec's reason written beside it; `tokens_estimate = ceil(prompt.chars().count() / 4)`, computed after `fit` on the final prompt.
- **Rationale**: the spec (US1, Decision 3) fixes the number and its reason; `handoff.rs:108` already assumes four characters per token for `CARRIED_BRIEFING`. Counting `chars()` matches `truncate` (`handoff.rs:893`), which also counts characters.
- **Alternatives**: Stint's 3.6 ratio (rejected by the spec: one ratio in the product); a runtime tokenizer (not available before the send, spec Assumptions).

## R2. How the six cuts are applied

- **Decision**: a method `ContextBundle::fit(&mut self)` that renders with `to_prompt`, and while the estimate exceeds the ceiling applies the next cut, in US1's order, re-rendering after each. Each applied cut pushes one entry to a new `cut: Vec<String>` and the same wording to `omissions`. Cut 2 ("N earlier commands") replaces the `"{} earlier commands"` entry `from_events` already writes (`handoff.rs:462-470`) so N counts every command not rendered, which is what the spec's test asserts (N = 40 minus rendered). `fit` is called by `thread_handoff` after the ask and left-out lines are set, so they count toward the estimate.
- **Rationale**: `to_prompt(&self)` is the renderer that `absorb_briefing` round-trips with; keeping it pure keeps every existing test meaningful. A loop over an ordered list of cuts is the "one list" form of the order.
- **Alternatives**: cutting inside `to_prompt` (makes the renderer stateful and hides what was cut); a token budget per section (the spec rejects per-list bounds as the only bound).

## R3. Command pairing and the in-flight step

- **Decision**: in `from_events`, `command.started` pushes a `CommandRecord { exit_code: None, .. }` and marks it open; `command.output` attaches to the open record when there is one, otherwise keeps today's behaviour (`handoff.rs:329-345`); `command.completed` sets the open record's exit code and closes it, or pushes a new record when none is open (today's behaviour, which `command_output_attaches_to_the_command_it_belongs_to`, `handoff.rs:986`, depends on). `tool.requested` entries are tracked by `tool_use_id` and closed by the matching `tool.completed`. At the end of the stream every still-open step becomes one `left_out` entry, "In-flight step unknown: <step>", where a `command.started` that follows an unmatched `tool.requested` with no other `tool.requested` between them is the same step and is named by the command. The open command's record is still rendered under `## Commands run` with no status.
- **Rationale**: all three normalisers emit output before completion (`claude/normalize.rs:1138`, `:1168`; `acp/normalize.rs:509`, `:523`; `codex/normalize.rs:341`, `:389`), so the current attachment gives each command its predecessor's output. US1's test is built in emission order and would fail. The same open record is what US3 calls the in-flight step; `agent_blocks.rs:79-82` closes the same case as `Unknown` on the Block side.
- **Alternatives**: leaving the attachment as it is and building the US1 test in completed-then-output order (tests a stream no adapter produces, Principle II); naming a `Bash` step twice (once as a tool, once as a command), which reads as two steps.

## R4. Where the "Tervin waited on this exit" bit lives

- **Decision**: `EventPayload::CommandCompleted` gains `#[serde(default)] exit_observed: bool` (`crates/tervin-core/src/events.rs:386`), set `true` only by `acp::normalize::Normalizer::command_finished` (`acp/normalize.rs:497`), the path whose comment says the code "comes from waiting on the ACP terminal" (`:527-528`). `Block` gains `exit_witness: Option<ExitWitness>` with `ExitWitness { Tervin, Runtime }` (`crates/block-engine/src/model.rs`), persisted in a new nullable `blocks.exit_witness TEXT` column added through `add_missing_columns`' `ADDED` list (`store.rs:653-661`) and appended at the end of the `blocks` DDL (`store.rs:257-285`) so the positional reader sees one shape. `BlockSummary` carries it. `agent_blocks.rs` sets it on completion: reported and observed is `Tervin`, reported and not observed is `Runtime`, not reported is `None` (the code is already `None` then, `:143-153`). An old event reads `exit_observed: false`, the safe side, as `exit_code_reported` does (`events.rs:399-400`).
- **Rationale**: both ACP and Codex set `exit_code_reported: true` (`acp/normalize.rs:529`, `codex/normalize.rs:393`), and both become `Block.exit_code: Some` (`agent_blocks.rs:143-147`), so nothing in the tree distinguishes them. The event is where the adapter knows; the Block is where the packet builder and its `Block <id>` reference need it. `NULL` for pane Blocks says "not recorded" rather than "not observed".
- **Alternatives**: infer from runtime id (Principle VI); pair Blocks to events by order (fragile; `pane_agents` feeds the same bridge at `commands.rs:1269`); stamp `block_id` onto `command.completed` before it is stored (requires reordering the emit/store path at `commands.rs:4721-4729` and the pane path); a user tag (forgeable).
- **Gate**: this is a SQLite schema change. Plan plus adversarial Codex review before code (tasks T005). Schema version per plan.md Open question 6. Constructions of `CommandCompleted` to update: `grep -rn "CommandCompleted {" crates` lists 20 hits over 9 files; the struct literals among them (not `..` patterns or `=>` arms) each gain the field.

## R5. One test run, one line

- **Decision**: `from_events_with_blocks(events, blocks: &[BlockSummary])` (the existing `from_events(events)` stays as `from_events_with_blocks(events, &[])` so its callers and tests are unchanged). Lines are built from Blocks with `tests: Some` first, in `started_at` order (`for_thread` sorts oldest first, `query.rs:98`). A `test.completed` with `block_id: Some(b)` uses Block `b` if present (its observer follows `b.exit_witness`; `b` with `exit_code: None` is `Runtime`, US2 scenario 4). A `test.completed` with `block_id: None` is matched against the first not-yet-matched Block line with the same command text and the same three counts; matched, it adds nothing; unmatched, it is its own `Runtime { name: event.agent.display_name }` line.
- **Rationale**: a Claude `cargo test` produces a `test.completed` (`claude/normalize.rs:1179-1205`) and an agent Block parsed from the same relayed excerpt (`agent_blocks.rs:219`). Both are the runtime's account (the Block's code is `None`), so one `Runtime` line is the truth and two would double the count. Codex emits no `test.completed` (grep finds the variant constructed only in the Claude normaliser), so its lines come from Blocks, `Runtime` by `exit_witness`.
- **Alternatives**: events only (loses the ACP-observed case, which emits no `test.completed`); Blocks only (loses a Claude run whose Block was never persisted).

## R6. The digest and the press binding

- **Decision**: `pub fn packet_hash(text: &str) -> String` in `crates/block-engine/src/run.rs` beside `spec_hash` (`:572`), same body shape and encoding. `HandoffResponse` gains `packet_sha256` (over `prompt`), `tokens_estimate`, `cut`. `thread_start` and `thread_send` take an optional `packet: PacketSend { from_thread, packet_sha256, prepared_sha256, ask_of_next, tokens_estimate }`. A pure `pub fn check_packet_send(prompt: &str, attachments: &[Attachment], packet: &PacketSend) -> Result<()>` in `commands.rs` runs before any side effect and refuses: a blank ask (`packet_blank_ask`, "Write one instruction for the next agent."), attachments present (`packet_attachments`), `packet_hash(prompt) != packet_sha256` (`packet_changed`, "the text changed after it was shown"). `edited = packet_sha256 != prepared_sha256`.
- **Rationale**: Constitution IV binds an approval to the digest of the displayed text; the modal hashes the box as it stands. `thread_start` sets `config.prompt = Some(request.prompt.clone())` (`commands.rs:4555`), so the request's prompt is the sent bytes when there are no attachments to rewrite (`rebase_attachments`, `:4549`). A pure function is what an integration test can call: `thread_start` is a `#[tauri::command]` no test drives (`thread_worktrees.rs:801-804`).
- **Alternatives**: hashing in TS only (the host would trust the client for the bytes it sends); a host-side store of prepared digests (more state for the same trust: `prepared_sha256` comes from `thread_handoff`'s answer, as `preview_id` comes from `launch_preview`'s).

## R7. What the send writes

- **Decision**: after `runtime.launch` (thread_start) or `session.send_input` (thread_send) succeeds, a `pub fn record_handoff(store: &Store, sent: &HandoffSent, from_agent, to_agent) -> Result<SealedRun>` in `commands.rs` appends one Run (`Actor::Human`, `Gate::Ungated`, `outcome: Ok`, `thread_id: Some(to_thread)`, `intent` = `{"kind":"handoff","from_thread":…,"to_thread":…,"bundle_sha256":…}`) through `Store::append_run` (`store.rs:1881`), and appends `handoff.sent` to both Threads' streams through `Store::append_event` (`store.rs:1267`), each copy carrying the identity of the Thread whose stream it is in, and emits each on `thread://event`. A record failure after a successful start is reported as a problem beside the started Thread, as `task_launch` does for its ledger row (`work.rs:3956-3958`), not as a refusal.
- **Rationale**: 012 FR-006 fixes `kind`, `from_thread`, `bundle_sha256` in the intent; `to_thread` is added because the Run names the receiver as its Thread and the intent is the place a reader finds the other end. Per-thread identity keeps `events.runtime_id` true for the Thread it is filed under, which the Blocks agent filter reads (`store.rs:876-886`).
- **Alternatives**: a Run per Thread (two rows for one press); writing before the launch (an event for a Thread that never started, against FR-012).

## R8. The second hop

- **Decision**: `from_events_with_blocks` collects the first `handoff.sent` whose `to_thread` equals the stream's Thread and the briefing it absorbed; after the loop, if both exist and `packet_hash(user_prompted_text) == bundle_sha256`, `## Where it got to` gains "carried unedited (sha256 <7 hex>)" when `edited` is false, or "edited before it was sent" when it is true. No event, or a digest mismatch, says nothing (plan.md Open question 5).
- **Rationale**: the event is written to the receiver's stream (R7), so no host comparison is needed and the reader stays a pure function over one Thread's record. The byte comparison alone is vacuous because the host refuses any send whose bytes differ from the digest.
- **Alternatives**: the spec's host-side comparison as written (always equal).

## R9. Reading a Stint packet

- **Decision**: `pub fn from_stint(json: &str) -> Result<ContextBundle, String>` in `handoff.rs`, using `serde_json::Value`. Checks, in order: `version == "stint.handoff/1"` (else "a Stint packet version Tervin does not read: <version>"), every key in the vendored schema's `required` list present, `askOfNext` 1 to 400 characters. Hash: recompute `"sha256:" + packet_hash(canonical)` where canonical is the packet without `hash`, serialised by `serde_json::to_string` of a `Value` (keys sorted, because the workspace does not enable `preserve_order`: `Cargo.toml:36` is `serde_json = "1"`). The mapping is US4's, field for field. Vendored files under `crates/agent-runtime/tests/fixtures/stint/` with a `SOURCE` note naming Stint commit 9a72d30.
- **Rationale**: no JSON Schema crate is in the workspace and Principle VIII forbids adding one for a required-field check. The test reads the schema's `required` array so the list is not copied.
- **Risk, unverified**: whether `serde_json`'s compact output byte-matches Stint's canonical form (number formatting, non-ASCII escaping) cannot be checked without the clone; the three vendored examples are the test. If they fail, the canonicaliser is the place to change, and the finding is reported rather than the check loosened.

## R10. The modal

- **Decision**: `ui/src/components/HandoffModal.tsx`, built from `design/glow` `Modal`, `Field`, `Select`, `Button`. Opened by `HandoffButton` with the `HandoffResponse`. Holds: the target `Select` (profiles from `s.agents?.profiles`, as `ThreadPanel.tsx:268`; and running Threads that accept input, for a reply through `threadSend`), the facts strip (`PreparedBriefing` moved here with `REFUSED_BY` still exported from `ThreadPanel.tsx:2359` so the binding test at `threadpanel.briefing.dom.test.tsx:299` is unchanged), the estimate line, the hash chip (first seven hex, D:1340), the observers line, an editable mono block, the `Ask of next` row (changing it or the typed left-out lines re-requests `thread_handoff`, debounced, so the packet stays Tervin's rendering), and Launch. The launch reason slot (D:450) shows the refusal sentence for a blank ask.
- **Rationale**: spec Decision 1's default; `LaunchModal.tsx` is Task-bound. `prepareHandoff` stays because `SpecsSurface.tsx` pushes a plan through it.
- **Alternatives**: keep the composer textarea (`ThreadPanel.tsx:1313`) as the reading surface (the owner question); extend `LaunchModal` (Task-bound).

## R11. The `## Packet` line and `is_briefing`

- **Decision**: `to_prompt` ends with `## Packet` reading "Format tervin.handoff/2. Built by Tervin from Thread <id> at <time>." from new fields `version`, `from_thread`, `built_at` (the caller sets `built_at`, so renders in tests are deterministic). `is_briefing` requires `BRIEFING_OPENING` and "handed over through Tervin" in the first paragraph. `absorb_briefing` reads the version from `## Packet`; absent means v1, read as today.
- **Rationale**: FR-008; a Stint rendering pasted in starts with the same sentence and would otherwise turn "- none" into a refusal (`handoff.rs:862-867`).

## R12. The trace row

- **Decision**: `RunTrace.tsx` draws, for a `handoff.sent` event, a row tagged `handoff` whose main is "<from_role> to <to_role>" when both Roles are present and "<from runtime> to <to runtime>" otherwise; runtime display names come from the event's `from_runtime` and `to_runtime` fields (data-model). No row for any other inference (FR-010, FR-012).
- **Rationale**: the trace reads `trace.events` (`work.rs:784-794`), which is the Run's Thread's stream; `handoff.sent` is in it because the Run names `to_thread`.
- **Note**: adding `from_runtime`/`to_runtime` to the event goes beyond the spec's field list, which has no way to name runtimes when Roles are absent. Flagged in data-model.md.

## Review (2026-11-05, adversarial, Codex, of the plan and T001-T013)

No-go for the MVP as planned. Findings:

- **High, a shipped defect, fixed.** Read-back took the first matching heading anywhere, so a line in
  the task reading `## Refused actions` came back as a refusal Tervin recorded, and the refusals
  section is written only when there are refusals, so nothing contradicted it. `to_prompt` now escapes
  every heading-like line in free text (task, plan, last message, carried briefing) and read-back
  unescapes the task; a briefing in which `## The task`, `## Where it got to` or `## Refused actions`
  appears twice is carried whole and nothing is lifted. Tests
  `a_heading_written_inside_the_task_is_not_read_back_as_a_section`,
  `a_briefing_with_a_section_heading_twice_is_carried_whole_not_lifted`.
- **High, a shipped defect, fixed.** The test list kept the first twelve, so a thirteenth, failing test
  vanished. Failures are now kept first. Test `a_failing_test_is_never_the_one_left_out`. A command
  whose exit code Tervin derived from a success flag read "(succeeded)"; it now reads "the runtime said
  it succeeded" or "failed". Test `an_exit_code_tervin_derived_is_not_stated_as_one_it_saw`.
- **Still open, blocks the MVP.** Lifted refusals are still the text's word, not Tervin's observation;
  a later `PacketSend` that lets the webview supply both hashes and `from_thread` would forge receipts,
  so provenance has to bind to a host-owned preparation snapshot; the modal must send its exact text
  with no attachments and no `@path` expansion, verified against the bytes the receiver got; every
  truncation outside `fit` must be named; v1 fixtures must be real v1 JSON and prose, with an
  unknown-version fallback.
