# Quickstart: validating the handoff packet

Prerequisites: `pnpm install --frozen-lockfile`; Rust 1.82 or later; `python3` on PATH for the ACP fixture (the integration test returns early, naming the reason, without it); `git` for the temporary repository. No network, no credentials.

## 1. The packet, in isolation (US1, US2, US3 left-out and ask, US4)

```sh
cargo test -p agent-runtime handoff -- --nocapture
```

Expected, by test name (all in `crates/agent-runtime/src/handoff.rs`):
- `a_packet_over_the_ceiling_is_cut_in_the_named_order_and_says_what_it_cut`: prompt at most 8,000 characters; `## Not included` names the applied cuts in order; both refusals present; the two non-zero commands keep their excerpts.
- `a_packet_under_the_ceiling_is_not_cut`, `a_command_keeps_its_own_output_not_its_predecessors`.
- `a_test_line_names_who_observed_it_and_a_relayed_count_is_reported`, `a_relayed_test_run_and_its_block_are_one_line_not_two`, `a_pointer_to_a_block_is_not_an_observation_of_its_exit`.
- `an_interrupted_step_is_left_out_first_and_named_once`, `nothing_in_flight_and_nothing_typed_reads_nothing_recorded`.
- `a_briefing_without_a_packet_line_is_read_as_v1`, `a_rendering_handed_over_through_another_tool_is_a_task_not_a_briefing`, `the_stint_rendering_pasted_as_a_prompt_is_a_task`.
- `a_stint_packet_is_shown_as_stints_and_its_refusals_keep_their_gate` (needs the vendored files; see tasks T039).
- Every pre-existing test in the module still passes unchanged in claim.

## 2. The observed bit, end to end on the Block side

```sh
cargo test -p tervin-app agent_blocks
cargo test -p block-engine exit_witness
```

Expected: a hosted ACP terminal's completion yields `exit_witness = tervin`; a Codex-shaped reported completion yields `runtime`; a Claude-shaped one yields none; the column round-trips through a real SQLite file and an adopted database gains it.

## 3. The send, over a real pipe (US3)

```sh
cargo test -p tervin-app --test handoff_packet -- --nocapture
```

Expected: SHA-256 of the receiver's first `user.prompted` text equals the `handoff.sent.bundle_sha256` in both streams and the hex in the handoff Run's `intent` (with `"kind":"handoff"`); one changed byte gives `edited: true`, a different hex, and the receiver's packet says "edited before it was sent"; unedited, "carried unedited (sha256 …)"; a stale digest and a blank ask are refused by `check_packet_send` and nothing is written. The test states in its header that it drives the pure helpers the `#[tauri::command]` bodies call, not the commands themselves.

## 4. The UI

```sh
pnpm exec vitest run --maxWorkers=4 ui/src/components/handoffmodal.dom.test.tsx ui/src/components/threadpanel.briefing.dom.test.tsx ui/src/surfaces/runs/runs.dom.test.tsx
```

Expected: the modal shows the whole packet, "about T tokens of 2,000", the cut list, the hash chip, the observers line; editing sets `edited` and recomputes only the estimate and the hash chip; a blank ask puts "Write one instruction for the next agent." in the reason slot and Launch sends nothing; the trace draws "Coder to Reviewer" with two Roles and "Claude Code to Codex" with none; `the_gate_names_the_strip_uses_are_the_ones_the_briefing_is_written_with` still passes.

## 5. The whole tree (SC-005)

```sh
cargo fmt --check && cargo clippy --workspace
cargo test --workspace --no-fail-fast
pnpm exec vitest run --maxWorkers=4
pnpm lint
pnpm typecheck
```

## 6. By hand in the app (optional, not a substitute for the above)

`pnpm app`; run a Claude Thread that runs `cargo test`; press Hand off: the modal shows the packet, the test line ends "as reported by Claude Code, which gave no exit status", the observers line reads "tests: 1 reported by Claude Code, 0 observed". Launch to another profile; open Runs: the new Run's trace has a `handoff` row naming both runtimes.
