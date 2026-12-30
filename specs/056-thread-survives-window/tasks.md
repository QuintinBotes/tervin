# Tasks: A Thread survives the window

**Input**: [spec.md](spec.md), [plan.md](plan.md)

**Tests**: each comes before what it proves, is named as a claim and is watched failing. Holder tests
start the real `tervin` binary (`CARGO_BIN_EXE_tervin`) and a real scripted app-server process over real
pipes. No test starts a real Codex, except T016.

**Waits on**: the owner's answers to Q1 to Q5. T001 to T004 depend on none of them; T010, which
lets anyone turn it on, waits for Q5.

## Slice 1: a Codex turn goes on through a quit

### The holder

- [x] T001 Tests in `crates/tervin-app/tests/thread_hold.rs`:
  `every_line_an_agent_prints_across_a_detach_is_delivered_once_and_in_order` (SC-001; detaches in the
  middle of a line too), `a_connection_that_ends_without_a_detach_ends_the_agent`,
  `a_held_agent_that_prints_past_the_bound_is_paused_and_loses_nothing`,
  `an_agent_that_ended_unattended_is_reported_with_its_own_status_and_time`,
  `a_client_that_only_looked_changes_nothing_when_it_goes`,
  `a_second_owner_is_refused_and_the_first_is_not_disturbed`,
  `a_detach_whose_answer_was_lost_is_still_a_detach`,
  `the_last_output_arrives_before_the_exit`,
  `an_agent_that_ignores_a_closed_stdin_is_killed_with_its_group_before_it_is_reported_ended`,
  `an_agent_that_is_not_reading_does_not_hold_up_a_stop`,
  `a_held_agent_nobody_returns_to_is_ended_at_the_cap_and_was_sent_nothing` (the cap is an argument, shortened).
- [x] T002 `agent-runtime/src/hold.rs`, the `main.rs` dispatch, and its row in ARCHITECTURE.md
  (`docs.cratemap.test.ts` binds them). T001 passes.
- [x] T003 Tests, then the check: `a_client_that_is_not_tervins_own_program_is_refused`,
  `a_client_that_descends_from_the_agent_is_refused`, `a_client_that_cannot_be_read_is_refused`,
  `everything_a_holder_leaves_on_disk_is_owner_only_and_holds_no_output_or_environment`,
  and that a holder never writes to its agent unasked, which the cap's test holds: the agent records its
  stdin through a question and a shortened cap.

### The adapter

- [x] T004 Tests in `crates/tervin-app/tests/thread_hold_codex.rs`, where the real `tervin` binary is, then `detach` and `take_back`:
  `a_detached_codex_is_answered_nothing`,
  `a_codex_taken_back_is_sent_no_handshake_and_no_prompt`,
  `an_open_request_is_asked_again_with_no_second_timeline_row`,
  `a_request_codex_withdrew_while_away_is_never_asked`,
  `what_happened_while_away_keeps_the_time_it_happened`,
  `a_line_past_the_limit_is_discarded_and_said_and_the_next_one_is_read`,
  `a_steer_not_yet_acknowledged_stops_the_detach`, `an_open_form_stops_the_detach`. The review of what was
  built (`reviews/round2.md`) added the tests its table names.

### The app

- [x] T005 [US2] Tests with the real arbiter and store, then the quit path:
  `a_request_left_at_quit_is_recorded_as_left_waiting_and_not_as_answered`,
  `an_approval_given_while_the_audit_is_blocked_and_tervin_quits_is_delivered_or_the_agent_is_ended`,
  `a_thread_with_any_row_that_could_not_be_stored_is_not_detached` (event, Block, Run, audit),
  `a_command_running_across_the_quit_is_one_block_and_one_run_with_its_own_times`.
- [x] T006 [US2] `a_command_asked_about_with_no_tervin_running_has_not_run` (SC-002) and
  `a_deny_rule_added_while_tervin_was_closed_decides_the_waiting_request`, global and project rule;
  `a_deny_rule_another_tervin_added_after_the_sheet_opened_refuses_the_approval`;
  `a_rule_that_cannot_be_read_leaves_the_agent_held`.
- [x] T007 [US1] The hold record, `holds.rs`, `threads_take_back`.
  `a_grant_given_before_the_quit_does_not_answer_after_it`,
  `a_thread_whose_worktree_was_replaced_is_not_taken_back_and_not_ended`,
  `a_held_thread_older_than_the_retention_is_not_pruned`,
  `a_thread_that_was_waiting_comes_back_waiting`.
- [x] T008 [US3] `a_killed_holder_is_reported_lost_and_never_ended` (SC-004),
  `an_agent_that_outlived_its_holder_blocks_resume_and_is_named`,
  `a_process_that_could_not_be_checked_is_not_called_gone`,
  `a_holder_of_another_build_is_left_running_and_can_be_stopped`,
  `a_second_tervin_does_not_resume_forget_or_stop_a_held_thread`,
  `a_second_tervin_cannot_start_an_agent_on_a_held_session_or_in_its_worktree`.
- [x] T009 [US3] `holds::refuse` in every path plan.md §3 names, with one test that walks them.

### The window and the documents

- [x] T010 [US1] The Settings switch, off, with the text D2 and D5 require. `a_new_profile_holds_nothing`.
  With it, and not before, the `hold` capability: `Partial` on the app-server and `Unsupported`, with what to
  do instead, everywhere else.
- [x] T011 [US3] The Deck's four sentences, the inspector, the Slack notice and the return notice, tested
  for the words SC-004 forbids. `events_from_before_the_quit_are_still_on_the_timeline_after_it`.
- [x] T012 [US1] e2e in the real window, `tests/e2e/thread-hold.e2e.ts`: start a scripted Codex turn, quit,
  open again; same process id and start time, output complete, the waiting request on screen (SC-003).
- [x] T013 [US1] The same with the setting off: the agent is gone and the Thread reads as it does today.
- [x] T014 README's "A Thread does not survive the window", ARCHITECTURE.md, AGENTS.md (capability ledger,
  runtime table) and SECURITY.md (D5, in full), in the commits that make them true.
- [x] T015 Measure one holder's memory and the added time to launch. Record both in PERFORMANCE.md.
  `what_a_holder_costs_in_memory_and_at_a_launch`, behind `TERVIN_MEASURE_HOLD`.
- [x] T016 `a_real_codex_turn_goes_on_and_waits_with_no_tervin_running`, behind `TERVIN_LIVE_CODEX=1`.
  Run 2026-12-29 on codex-cli 0.180.0: handed over during a `sleep 20`, nobody there for 60 s. The same
  agent was still running, its command had ended, its question was asked of the next Tervin, the file
  was absent until it was allowed and there after it, and the turn finished.
  **Not done: a request left overnight**, and quitting the real window. The capability stays `Partial`.

## Slice 2: a newer build takes the agent back (`../held-update-911/plan.md`)

- [x] T017 A form every later build can read, and what an unknown one does:
  `an_agent_is_taken_by_another_build_that_speaks_as_its_holder_does`,
  `a_holder_refuses_what_another_build_says_that_it_does_not_know_and_goes_on`,
  `any_build_can_look_at_a_holder_and_stop_it_with_the_same_two_messages`,
  `a_holder_of_another_protocol_or_state_is_asked_for_nothing_but_can_be_stopped`,
  `what_an_older_build_left_with_an_agent_is_read_whole`,
  `what_this_build_does_not_know_of_an_agent_leaves_it_held_and_whole`,
  `a_record_another_build_wrote_keeps_what_this_one_does_not_know_and_can_be_stopped`.
- [x] T018 The turn and the question across an update:
  `a_newer_build_takes_an_agent_back_with_its_turn_running_and_its_question_waiting`,
  `an_agent_whose_holder_was_killed_before_a_newer_build_opened_is_lost`.
- [x] T019 A replaced program: `a_holder_whose_program_was_replaced_and_deleted_gives_its_agent_back`,
  `an_agent_kept_for_a_tervin_elsewhere_is_left_alone_and_says_where`.
- [ ] T020 **Owner**: an installed app updated in `/Applications` while an agent is kept, signed or not. With T016.

## Later slices: not planned here

3. Claude Code. Its first task is done: on 2026-12-29 Claude Code 2.1.358 (`claude -p`, Haiku) waited 9,000 s on one
   `PreToolUse` hook, from 21:30:54 to 00:00:54, then honoured its refusal: the command did not run and Claude was given
   the reason. The limit was set in a project's settings file, on an awake Mac. Not seen: a session Tervin holds over
   stream-json, sleep, and longer than that.
   - [x] C1 The plan: `plan-claude.md`.
   - [x] C2 The hook's client waits, checks who answers and refuses when the holder is gone (`claude/hooks.rs`).
   - [x] C3 A held launch, its hand-over and its take-back (`claude/held.rs`), over the reader Codex's half uses (`hold::Lines`).
   - [x] C4 Tests with a scripted Claude Code, the real holder and the shipped hook client (`tervin-app/tests/thread_hold_claude.rs`).
   - [x] C5 The switch, the documents and the capability, which is `Partial`.
   - [x] C6 `a_real_claude_goes_on_with_no_tervin_and_its_next_call_waits` run once, 2026-12-30, with Claude Code 2.1.358 on Haiku: passed in 65 seconds. Not seen: longer than half a minute without Tervin, and the real window (C7).
   - [ ] C7 The real window: quit in the middle of a turn, look at the Thread after opening again.
4. Surviving a crash.
5. Threads of a Task or a Role.
6. ACP.
7. Rules deciding with no window: a spec of its own.
