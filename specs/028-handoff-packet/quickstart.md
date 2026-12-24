# Quickstart: validating the handoff packet

Rewritten 2026-12-22 to what was built. The redesign (`redesign.md`) replaced the digest-bound send,
the `handoff.sent` event and `exit_witness` with a prepared packet the host keeps, one command that
sends it, and a receipt naming the prompt event the send produced.

Prerequisites: `pnpm install --frozen-lockfile`; Rust 1.89 or later; `python3` on PATH for the ACP
agent the send tests talk to (they return early without it, so a pass there without `python3` is not
evidence). No network, no credentials, no paid agent.

## 1. The packet, in isolation (US1, US3's ask and left out, US4)

```sh
cargo test -p agent-runtime --lib handoff
```

All in `crates/agent-runtime/src/handoff.rs`. What to look for:

- The ceiling and the cuts: `a_packet_over_the_ceiling_is_cut_in_the_named_order_and_says_what_it_cut`,
  `a_packet_under_the_ceiling_is_not_cut`, `a_packet_still_over_after_every_cut_says_by_how_much`,
  `a_command_keeps_its_own_output_not_its_predecessors`.
- The ask and what was left out: `an_interrupted_step_is_left_out_first_and_named_once`,
  `nothing_in_flight_and_nothing_typed_reads_nothing_recorded`, `the_proposed_ask_follows_the_state`,
  `the_ask_sits_after_refusals_and_is_not_carried_to_the_next_hop`,
  `left_out_and_not_included_are_two_sections`.
- Reading a packet back: `a_briefing_in_a_format_this_tervin_does_not_read_is_read_as_v1_and_says_so`,
  `a_received_packet_is_said_to_be_tervins_only_when_a_receipt_names_its_prompt`,
  `an_edited_packet_is_said_to_be_edited`.
- Another tool's packet: `a_stint_packet_is_shown_as_stints_and_its_refusals_keep_their_gate`,
  `a_changed_byte_fails_the_stint_hash`, `the_stint_rendering_pasted_as_a_prompt_is_a_task`,
  `an_orbit_report_is_carried_verbatim_as_orbits_and_never_as_an_observation`.

## 2. Who observed a test run (US2)

```sh
cargo test -p agent-runtime --lib a_command_tervin_waited_on_is_marked_observed_and_names_its_block
cargo test -p tervin-core --lib an_older_completion_reads_as_not_observed
cargo test -p tervin-app --lib agent_blocks
cargo test -p tervin-app --test handoff_send_command a_test_run_tervin_hosted_is_observed_by_tervin_in_its_block
```

A completion says itself whether Tervin waited on the exit (`exit_observed`), and names its Block; an
older stored one reads as not observed. The last test hosts a real command for a real ACP agent. The
packet's lines are section 1's: `a_test_line_names_who_observed_it_and_a_relayed_count_is_reported`,
`a_pointer_to_a_block_is_not_an_observation_of_its_exit`, `a_claude_run_is_one_line_not_two`.

## 3. The packet kept, and the send over a real pipe (US3)

```sh
cargo test -p tervin-app --test handoff_snapshots --test handoff_send --test handoff_send_command
```

- What is sent is what was shown: `the_bytes_the_agent_received_are_the_bytes_the_modal_sent`,
  `a_launched_thread_receives_the_exact_bytes_as_one_text_block_and_a_receipt`.
- The receipt: `a_receipt_names_the_one_prompt_event_the_send_produced_and_says_unedited`,
  `an_edited_send_is_recorded_as_edited`, `a_queued_send_writes_no_receipt_and_spends_the_packet`.
- The Run: `a_handoff_is_one_run_naming_both_threads_and_the_bytes_sent`,
  `a_handoff_runs_trace_carries_the_handoff_event`, `a_send_that_did_not_reach_an_agent_writes_no_run`.
- A packet is spent once, and put back when nothing went: `a_packet_sent_once_cannot_be_sent_again`,
  `a_launch_that_fails_puts_the_packet_back_and_says_so`,
  `a_send_that_may_have_gone_spends_the_packet_and_claims_nothing`.
- `a_supplied_ask_and_typed_lines_are_written_and_a_blank_ask_is_refused`, `an_empty_thread_has_no_packet`.

## 4. The window and the trace

```sh
pnpm exec vitest run --maxWorkers=4 ui/src/components/handoffmodal.dom.test.tsx \
  ui/src/components/threadpanel.briefing.dom.test.tsx ui/src/components/threadpanel.handoff.dom.test.tsx \
  ui/src/surfaces/runs/runs.dom.test.tsx
```

- `hand_off_opens_a_window_holding_the_whole_packet_and_the_record_beside_it`,
  `the_estimate_is_recounted_from_the_box_and_names_the_cuts`,
  `editing_the_packet_says_edited_and_moves_no_count`.
- `the_record_says_how_many_test_runs_tervin_observed_and_how_many_were_reported`.
- `the_ask_row_is_prefilled_with_the_proposed_ask`,
  `a_blank_ask_is_refused_beside_the_press_and_nothing_is_sent`,
  `an_edited_box_is_never_rebuilt_under_the_person`.
- `the_press_calls_thread_handoff_send_with_the_box_and_the_target_and_nothing_else`.
- `a_handoff_row_names_two_roles_or_two_runtimes_never_one`,
  `no_row_is_drawn_for_a_briefing_that_was_not_sent`.
- `the_gate_names_the_strip_uses_are_the_ones_the_briefing_is_written_with`.

## 5. The whole tree (SC-005)

```sh
cargo fmt --check && cargo clippy --workspace
cargo test --workspace --no-fail-fast
pnpm exec vitest run --maxWorkers=4
pnpm lint
pnpm typecheck
```

## 6. By hand in the app (optional, not a substitute for the above)

`pnpm app`; run a Claude Thread that runs `cargo test`; press Hand off. The window shows the packet, a
test line that ends "as reported by Claude Code" with what it gave for an exit, and "Test runs: 0
observed by Tervin, 1 as the agent reported them." Launch to another profile; open History, Runs: the
new Run's trace has a `handoff` row naming both runtimes.
