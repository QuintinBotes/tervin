# Tasks: A Thread survives the window

**Input**: [spec.md](spec.md), [plan.md](plan.md)

**Tests**: each comes before what it proves, is named as a claim and is watched failing. Holder tests
start the real `tervin` binary (`CARGO_BIN_EXE_tervin`) and a real scripted app-server process over real
pipes. No test starts a real Codex, except T016.

**Waits on**: the owner's answers to Q1 to Q5. T001 to T004 depend on none of them.

## Slice 1: a Codex turn goes on through a quit

### The holder

- [ ] T001 Tests in `crates/tervin-app/tests/thread_hold.rs`:
  `every_line_an_agent_prints_across_a_detach_is_delivered_once_and_in_order` (SC-001; detaches in the
  middle of a line too), `a_connection_that_ends_without_a_detach_ends_the_agent`,
  `a_held_agent_that_prints_past_the_bound_is_paused_and_loses_nothing`,
  `an_agent_that_ended_unattended_is_reported_with_its_own_status_and_time`,
  `a_second_client_is_refused_and_the_first_is_not_disturbed`,
  `an_agent_that_is_not_reading_does_not_hold_up_a_stop`,
  `a_held_agent_nobody_returns_to_is_ended_at_the_cap` (the cap shortened by a test-only argument).
- [ ] T002 `agent-runtime/src/hold.rs`, the `main.rs` dispatch, and its row in ARCHITECTURE.md
  (`docs.cratemap.test.ts` binds them). T001 passes.
- [ ] T003 Tests, then the check: `a_client_that_is_not_tervins_own_program_is_refused`,
  `a_client_that_descends_from_the_agent_is_refused`,
  `everything_a_holder_leaves_on_disk_is_owner_only_and_holds_no_output_or_environment`,
  `a_holder_never_writes_to_its_agent_unasked` (the agent records its stdin through an hour of a
  shortened clock, a request and the cap).

### The adapter

- [ ] T004 Tests in `crates/agent-runtime/tests/codex_app_server.rs`, then `detach` and `take_back`:
  `a_detached_codex_is_answered_nothing`,
  `a_codex_taken_back_is_sent_no_handshake_and_no_prompt`,
  `an_open_request_is_asked_again_with_no_second_timeline_row`,
  `a_request_codex_withdrew_while_away_is_never_asked`,
  `what_happened_while_away_keeps_the_time_it_happened`,
  `a_state_from_the_last_release_still_opens` (a recorded fixture). The `hold` capability is `Partial`
  on the app-server and `Unsupported`, with what to do instead, everywhere else.

### The app

- [ ] T005 [US2] Tests with the real arbiter and store, then the quit path:
  `a_request_left_at_quit_is_recorded_as_left_waiting_and_not_as_answered`,
  `an_approval_given_as_tervin_quits_reaches_the_agent_or_ends_it`,
  `a_thread_whose_last_events_could_not_be_stored_is_not_detached`.
- [ ] T006 [US2] `a_command_asked_about_with_no_tervin_running_has_not_run` (SC-002) and
  `a_deny_rule_added_while_tervin_was_closed_decides_the_waiting_request`, global and project rule.
- [ ] T007 [US1] `LaunchRecord.held`, `holds.rs`, `threads_take_back`.
  `a_grant_given_before_the_quit_does_not_answer_after_it`,
  `a_thread_whose_worktree_was_replaced_is_not_taken_back`.
- [ ] T008 [US3] `a_killed_holder_is_reported_lost_and_never_ended` (SC-004),
  `an_agent_that_outlived_its_holder_blocks_resume_and_is_ended_by_stop`,
  `a_process_id_reused_by_another_program_is_never_signalled`,
  `a_holder_of_another_protocol_is_left_running_and_can_be_stopped`,
  `a_second_tervin_does_not_resume_forget_or_stop_a_held_thread`.
- [ ] T009 [US3] `holds::standing` in every command plan.md §3 names, with one test that walks them.

### The window and the documents

- [ ] T010 [US1] The Settings switch, off, with the text D2 and D5 require. `a_new_profile_holds_nothing`.
- [ ] T011 [US3] The Deck's four sentences and the notice, tested for the words SC-004 forbids.
- [ ] T012 [US1] e2e in the real window, `tests/e2e/thread-hold.e2e.ts`: start a scripted Codex turn, quit,
  open again; same process id and start time, output complete, the waiting request on screen (SC-003).
- [ ] T013 The same with the binary replaced between quit and reopen.
- [ ] T014 README's "A Thread does not survive the window", ARCHITECTURE.md, AGENTS.md (capability ledger,
  runtime table) and SECURITY.md (D5, in full), in the commits that make them true.
- [ ] T015 Measure one holder's memory and the added time to launch. Record both in PERFORMANCE.md.
- [ ] T016 **Owner, live and paid (Q4)**: `TERVIN_LIVE_CODEX=1`,
  `a_real_codex_turn_goes_on_and_waits_with_no_tervin_running`, a request left overnight, and one update of
  the real `.app` during a turn. Until then the capability stays `Partial` and says so.

## Later slices: not planned here

2. Claude Code. First task: the owner's live run of a `PreToolUse` hook held for hours. No code before it.
3. Surviving a crash.
4. Threads of a Task or a Role.
5. ACP.
6. Rules deciding with no window: a spec of its own.
