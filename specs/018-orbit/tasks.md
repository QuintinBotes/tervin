# Tasks: Orbit inside Tervin

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first.

**Gate**: T003 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the new IPC
commands and the `LaunchDraft`, `Trace` and `git_diff` reshapes, the new sealed-row writer,
`MoveActor::External`, the outbound spawn and the config digest binding.

**IPC rule**: a reshaped or new command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require, so a `[REVIEW]` host task whose
caller is a `[UI: after 048 phase N]` task commits with it.

**Who starts a run**: a person, always (owner decision, 2026-11-14). No task adds a timer, trigger or
automation path to `run`, `resume`, `verify` or `init`.

**Orbit version read**: `orbit` 0.3.1 on PATH (the Claude plugin cache) and the source at `main`
`5bd5dff` (0.3.2). A fixture names the version that produced it.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [x] T001 Record fixtures in `crates/tervin-app/tests/fixtures/orbit/`, each file headed with the `orbit --version` that wrote it: from the real 0.3.1 in a scratch repository, the read-only verbs `doctor --json` (with and without `.orbit/config.yaml`), `status --json`, `questions --pending --json`, `service status --json` with its exit code, and `help exit-codes`. `run`, `timeline --json`, `report --json`, `verify --json` and `decide --json` need a run, which only a person starts: record them from a run the owner starts under `TERVIN_LIVE_ORBIT=1`, or write them from the types at `5bd5dff` (`run.ts:75, 84`, `timeline.ts:34-52`, `report.ts:63-136`, `verify.ts:139-151`, `decide.ts:103`) and say so in the header. Share the recording with 032 T025. Done: the read-only verbs recorded from the real `orbit` 0.4.1 (the one on PATH on 2026-12-17) with paths scrubbed; `run`, `timeline`, `report`, `verify`, `decide`, `questions <id>` and the Grill reply written from the types at the orbit checkout `76b34cf` (0.5.0), each header saying so.
- [x] T002 Fixtures, no behaviour: a new `crates/tervin-app/tests/orbit_run.rs` with a helper writing a fake `orbit` shell script into a temporary directory placed on the PATH `tervin_core::binaries` resolves, answering each verb from T001's files and logging argv and stdin; a new `crates/tervin-app/tests/orbit_grill.rs` launching the ACP fixture peer (`crates/agent-runtime/tests/acp_session.rs`) over a real pipe in a temporary repository with a Task under a Spec. Each compiles with zero tests and returns early with the reason when `sh` or Python is absent. Done (feat-orbit-018): the fake `orbit` in `orbit_run.rs`. `orbit_grill.rs` belongs to the Grill (US1, T008) and is not written; see T009.

## Phase 2: Foundational

- [x] T003 Write `specs/018-orbit/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) the new commands (`orbit_doctor`, `orbit_preview`, `orbit_launch`, `orbit_resume`, `orbit_report`, `orbit_verify`, `orbit_init`; names fixed in the gate) and that each spawns only on a person's press; (b) `LaunchDraft.purpose` (`"work" | "grill"`, coordinated with 032 T030's `"clarify"`), and the Grill's read-only enforcement per host: `disallowed_tools` on Claude, "observed" where the host has no gate; (c) a new writer of sealed rows through `Store::append_run`: actor `External { tool: "orbit" }`, gate `Ungated`, the exit-code-to-`Outcome` table, `Unobserved` when Tervin exits first, and the captured NDJSON path in `intent` outside the seal; (d) `Trace.reported` and how `read_run_trace` reads the captured file; (e) `MoveActor::External { tool }` in the existing `actor_kind`, `actor_name` columns, and what an older build reads (`Unknown`, by `from_columns`); (f) spawning `orbit`, which sends the goal and the repository to Claude and possibly Codex, against `crates/tervin-app/tests/nothing_leaves_this_machine.rs` and `SECURITY.md`; (g) consent bound to the SHA-256 of `.orbit/config.yaml`, re-checked immediately before the spawn; (h) `DiffMode` gaining a commit-range arm in `git-service` and `git_diff` accepting it; (i) the `Task.branch` write from `revision.branch`. Record findings and resolutions in the same file. Done (feat-orbit-018): `review-gate.md` holds the brief; one read-only review, findings and resolutions in `review-round1.md`. The Grill (b) is not built, so it was not reviewed.
- [x] T004 [P] Failing unit tests in a new `crates/tervin-app/src/orbit.rs`: `the_first_started_line_names_the_run_id_and_mode`, `a_detached_reply_names_the_run_id_and_whether_the_service_runs`, `a_timeline_line_keeps_all_nine_fields_and_its_category_word`, `a_category_word_this_build_does_not_know_is_kept_as_written`, `a_timeline_line_that_is_not_json_is_one_raw_row`, `a_question_record_maps_one_to_one_onto_a_row`, `an_inquisitor_reply_without_questions_makes_no_question_and_one_raw_row`, `a_report_with_a_null_branch_reads_base_dot_dot_candidate`, `a_report_with_null_evidence_says_no_evidence_record`, `exit_0_is_ok_10_13_and_20_are_interrupted_11_12_and_others_failed`, `exit_2_is_drawn_as_usage_with_the_version_named`, `verify_exit_14_is_fail_and_15_is_incomplete`, `a_doctor_reply_lists_each_failing_check_with_its_fix`, `each_orbit_state_maps_to_exactly_one_pill_word` (running states Running; BLOCKED Waiting on you with open questions else Paused; SUCCEEDED Waiting on you; EXHAUSTED and IMPOSSIBLE Failed; CANCELLED Paused), `a_config_digest_is_the_sha256_of_the_bytes_read`.
- [x] T005 Implement the parsers and tables in `crates/tervin-app/src/orbit.rs`, pure, no spawn; `mod orbit` in `crates/tervin-app/src/lib.rs`; named in `docs/ARCHITECTURE.md` in the same commit (bound by `ui/src/lib/docs.cratemap.test.ts`). T004 passes. This is the reader 032 T024 waits on.

**Checkpoint**: Orbit's output is parsed and classified; nothing spawns it.

---

## Phase 3: User Story 1 - Grill this Task before launch (Priority: P1)

- [ ] T006 [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/task_launch.rs` (after T003): `a_grill_launch_on_claude_refuses_write_and_edit_through_disallowed_tools`, `the_grill_prompt_carries_the_task_the_spec_text_the_vendored_procedure_and_schema_and_names_the_orbit_commit`, `a_grill_on_a_host_without_a_gate_says_observed_and_read_only_by_prompt_only`, `a_launch_with_no_purpose_is_a_work_launch_and_unchanged`, `a_task_with_no_spec_refuses_a_grill_with_its_reason`.
- [ ] T007 [REVIEW] [US1] Implement `LaunchDraft.purpose` in `crates/tervin-app/src/work.rs` and `ui/src/lib/api.ts` (`"work"` default, `"grill"`; if 032 T033 has landed, add only the arm); vendor `skills/inquisition/SKILL.md` steps 1 to 5 and `schemas/inquisitor-output.schema.json` from orbit `5bd5dff` into `crates/tervin-app/assets/orbit/` with a header naming the commit, read with `include_str!`; the grill prompt in `launch_prompt` ends "answer with one JSON object matching this schema"; `disallowed_tools` is the host's write and edit tools. Commits with T010. T006 passes.
- [ ] T008 [US1] Failing tests in `crates/tervin-app/tests/orbit_grill.rs`: `one_material_question_becomes_an_open_question_row_tagged_orbit`, `a_non_material_question_with_a_safe_default_is_drawn_as_assumed_with_its_reason`, `a_material_open_question_makes_the_card_clarifying_and_refuses_start_agent_run`, `prose_makes_no_question_and_one_raw_row`, `every_key_other_than_questions_is_kept_raw`, `a_grill_leaves_specs_and_the_worktree_byte_identical`, `a_proof_change_resolved_writes_one_unmet_criterion_and_met_at_stays_none`, `resolving_writes_one_decision_with_actor_person_and_no_ledger_row`.
- [ ] T009 [US1] [BLOCKED: spec 032 T013] Implement in `crates/tervin-app/src/work.rs`: the Grill Thread's last assistant message parsed by T005 into 032's question row function with `source: orbit`; Resolve through 032's `question_resolve`; a `changes` containing `proof` also calls `task_criteria_set` with an unmet Criterion; otherwise the answer joins 032's `Decisions:` lines in the next launch prompt. Needs 032's decision record and `question_resolve`, which are open. T008 passes.
- [ ] T010 [US1] [UI: after 048 phase 4] Failing tests then implementation: in `ui/src/surfaces/board/board.dom.test.tsx` `the_grill_row_is_in_the_card_menu_and_off_with_its_reason_when_the_task_has_no_spec`, `a_grill_opens_the_launch_modal_with_its_prompt_before_anything_is_sent`; in `ui/src/surfaces/specs/specs.files.dom.test.tsx` `the_assumed_section_lists_each_safe_default_with_its_reason_and_an_overturn_action`. The card menu row in the 048 card (T060), the prompt in `LaunchModal` (048 T067), the Assumed section in `SpecFiles.tsx` beside 032's `OpenQuestion`; strings in `ui/src/lib/strings.ts`.
- [ ] T011 [US1] [BLOCKED: spec 002, spec 027 T036, spec 003] The Grill on the routed host, and a Rules deny on Codex's and Muse's write requests. Until then the Grill launches on the chosen Claude profile, and on any other runtime the Thread row says "observed" and "read-only by prompt only".

---

## Phase 4: User Story 2 - Run a Task with Orbit and watch it (Priority: P1)

- [x] T012 [REVIEW] [US2] Failing tests in `crates/tervin-app/tests/orbit_run.rs` (after T003): `doctor_runs_first_and_each_failing_check_is_a_row_with_its_fix`, `an_unproven_orbit_spawns_nothing_and_is_never_called_not_installed`, `a_not_installed_orbit_spawns_nothing_and_says_binaries_own_sentence`, `a_missing_config_offers_init_and_names_the_file_and_the_git_exclude_it_writes`, `init_runs_only_on_a_press`. Done: `orbit_run.rs`, the five tests named.
- [x] T013 [REVIEW] [US2] Implement `orbit_doctor` and `orbit_init` in `crates/tervin-app/src/orbit.rs` through `binaries::locate` and `spawn_name` with `--repo <project root> --json`; register in `lib.rs`, callers in `ui/src/lib/api.ts`. Commits with T023. T012 passes. Done: `orbit::doctor`, `orbit::init`, the `orbit_doctor` and `orbit_init` commands; T012 passes.
- [x] T014 [REVIEW] [US2] Failing tests in `orbit_run.rs`: `the_sheet_shows_the_goal_with_each_criterion_on_its_own_line_and_the_spec_path`, `the_sheet_names_the_check_commands_and_install_command_from_the_config`, `the_codex_sentence_follows_data_policy_eligible_as_read_and_the_file_is_unchanged`, `a_config_changed_after_the_sheet_refuses_the_spawn`, `detach_is_offered_only_when_service_status_exited_0`, `the_goal_goes_on_stdin_and_the_argv_is_the_line_the_sheet_showed`, `the_run_id_is_the_first_lines_run_id`, `a_delivery_mode_is_refused` (Q1 default; becomes "names the remote and says Orbit will push" if the owner answers yes), `g39s_sentence_is_on_the_sheet`. Done: `orbit_run.rs`, the nine tests named.
- [x] T015 [REVIEW] [US2] Implement `orbit_preview` and `orbit_launch` in `orbit.rs`: preview reads `.orbit/config.yaml` with `serde_norway` (checks, `install_command`, `providers.codex.data_policy_eligible`) and its SHA-256, writes nothing; launch re-reads the digest, refuses on change, spawns `orbit run --goal - --repo <root> --mode <m> --foreground --json` (or `--detach` when offered and chosen) with the goal on stdin, and takes the run id from the first stdout line. Add the outbound row to `nothing_leaves_this_machine.rs` if T003 rules the spawn in its scope. Commits with T021. T014 passes. Done: `orbit::preview`, `orbit::launch`; the outbound row is in `nothing_leaves_this_machine.rs` and `SECURITY.md`. T014 passes.
- [x] T016 [REVIEW] [US2] Failing tests in `crates/tervin-work/src/model.rs`: `an_external_actor_round_trips_through_its_two_columns`, `an_older_reader_of_actor_kind_external_gets_unknown_with_both_columns_kept` (the `from_columns` test extended); in `orbit_run.rs`: `orbit_driven_moves_carry_the_external_orbit_actor_and_the_launch_move_is_the_persons`. Done: the two `model.rs` tests and `orbit_run.rs`.
- [x] T017 [REVIEW] [US2] Implement `MoveActor::External { tool }` in `crates/tervin-work/src/model.rs` (kind `external`, name the tool) and its `api.ts` mirror. No schema step and no transition edge. T016 passes. Done; T016 passes.
- [x] T018 [REVIEW] [US2] Failing tests in `orbit_run.rs` against the fake `orbit`: `the_card_walks_in_progress_blocked_in_progress_in_review`, `two_sealed_rows_are_written_exit_10_interrupted_then_exit_0_ok_both_ungated_and_external_orbit`, `a_run_tervin_did_not_see_end_is_unobserved_and_the_card_is_reread_from_status`, `the_trace_holds_every_replayed_line_with_orbits_category_and_no_ran_observed_or_refused_tag`, `a_question_entry_reads_questions_once`, `a_cost_entry_updates_the_cards_cost`, `a_line_that_is_not_json_is_a_raw_row_and_the_follow_continues`, `a_verb_answering_exit_2_is_drawn_as_usage_with_the_version_and_never_as_orbit_failed`, `no_string_on_the_path_contains_approved`. Done: `orbit_run.rs`, the nine tests named.
- [x] T019 [REVIEW] [US2] Implement in `orbit.rs`: the `run` child supervised as the daemon is (`crates/tervin-app/src/daemon.rs`); a second child `orbit timeline <id> --follow --json` captured line by line into an NDJSON file under the data directory and parsed by T005; card moves through `crates/tervin-work` with `MoveActor::External { tool: "orbit" }` (`blocked` on BLOCKED, `in_review` on SUCCEEDED); one sealed row per child on exit through `Store::append_run` with the T003 table; at start-up, an Orbit row with no exit becomes `Unobserved` and the card is re-read from `orbit status --json`. `Trace.reported` in `work.rs` read from the captured file, and in `api.ts`. Commits with T022. T018 passes. Done: `orbit::launch`, `follow`, `reconcile` (start-up, `lib.rs`), `work::read_run_trace_in`; T018 passes.
- [x] T020 [REVIEW] [US2] Failing test then implementation: `resume_spawns_a_fresh_follow_and_moves_the_card_in_progress` and `resume_is_offered_only_when_open_questions_is_empty` in `orbit_run.rs`; `orbit_resume` spawns `orbit resume <id> --foreground --json` on a press and starts a new `timeline --follow`, since the first stopped at BLOCKED. Never `--force`. Done: both tests in `orbit_run.rs`.
- [ ] T021 [US2] [BLOCKED: spec 032 T028] Resolve on an Orbit question runs `orbit decide <run> <q> -` with the answer on stdin and no `--by`, keeping `decision_id` in 032's record. 032 US3 owns the call and the rows and starts after T005; nothing here duplicates it. Edge case carried to 032: a question answered in a terminal closes on Resume's re-read as "answered outside Tervin" with no actor.
- [x] T022 [US2] [UI: after 048 phase 4] Failing tests then implementation in `ui/src/surfaces/board/board.dom.test.tsx`: `run_with_orbit_is_in_the_card_menu_and_off_with_doctors_first_fix`, `the_pill_says_one_word_per_orbit_state`, `the_card_meta_draws_cost_from_cost_entries_and_no_file_count`; `ui/src/components/launchmodal.dom.test.tsx`: `the_orbit_sheet_lists_goal_command_line_checks_digest_and_what_leaves_the_machine_before_launch`; `ui/src/surfaces/agents/agents.dom.test.tsx`: `an_open_orbit_question_is_a_waiting_row_that_says_parked_and_nothing_is_running`. In the 048 card, `LaunchModal` (048 T067) and Agents' "Waiting on you" (048 T063). Done: the five tests named and `resume_is_a_menu_row_only_when_the_run_has_no_open_question_and_runs_on_its_press`. After review round 1 (finding 3) the menu row is not off with doctor's fix: opening a menu runs nothing, and doctor runs on the sheet with the digest of the file shown (`run_with_orbit_is_in_the_card_menu_and_opening_the_menu_asks_orbit_nothing`, `doctor_runs_on_a_press_on_the_sheet_with_the_digest_shown_and_its_first_fix_holds_launch`). The sheet is `components/OrbitSheet.tsx`.
- [x] T023 [US2] [UI: after 048 phase 6] In Settings, Agent tools (048 T089): one row per doctor check with its `fix`, the version from `orbit --version`, and the binary arm's own sentence. Test in `ui/src/surfaces/settings/settings.dom.test.tsx`: `orbit_doctor_rows_show_each_failing_check_and_unproven_is_never_not_installed`. Done: `surfaces/settings/orbit.tsx`, test in `settings.orbit.dom.test.tsx`. Where the repository has `.orbit/config.yaml` the host answers that doctor runs from the sheet (review round 1, finding 3).
- [x] T024 [US2] [UI: after 048 phase 6] In History, Runs (048 T022, T080): the row `run_<id>  orbit` labelled "orbit (self-reported)" as `useRuns.ts` already draws `External`; the trace titled "Trace of run_<id>, as reported by orbit" with each row tagged by Orbit's `category`. Test in `ui/src/surfaces/history/history.dom.test.tsx`: `an_orbit_trace_is_titled_as_reported_and_every_tag_is_an_orbit_category_word`. Done: `RunTrace` in `design/tervin/Runs.tsx`; the test is in `surfaces/runs/runs.dom.test.tsx`, where Runs is mounted.
- [x] T025 [US2] FR-009: `no_orbit_row_claims_a_gate_or_an_observation` in `ui/src/lib/strings.orbit.test.ts`, failing on "approved", "gated" or "observed" in any Orbit string in `ui/src/lib/strings.ts` and any string literal in `crates/tervin-app/src/orbit.rs` (SC-004). Done: `orbit.*` keys in `strings.ts`; the test passes.

---

## Phase 5: User Story 3 - Orbit's report meets the verdict (Priority: P2)

- [x] T026 [REVIEW] [US3] Failing tests in `orbit_run.rs` (after T003): `a_criterion_matched_on_exact_text_draws_orbits_status_and_artifacts_and_met_at_stays_none`, `unmatched_report_criteria_are_counted_as_orbits_own`, `a_report_branch_becomes_the_task_branch`, `a_null_branch_leaves_the_task_branch_and_reads_base_dot_dot_candidate_in_a_real_repository`, `report_exit_3_says_not_found_and_the_verdict_stays_usable`, `verify_exit_14_draws_fail_on_its_tree_hash_with_its_reasons`, `verify_runs_only_on_a_press`, `task_verdicts_three_endings_are_unchanged`; in `crates/git-service`: `a_range_diff_between_two_commits_lists_the_files_and_hunks_git_does`. Done: the tests named in `orbit_run.rs` and `git-service`.
- [x] T027 [REVIEW] [US3] Implement `orbit_report` (read once on SUCCEEDED, EXHAUSTED or IMPOSSIBLE) and `orbit_verify` in `orbit.rs`; `Task.branch` set from a non-null `revision.branch`; a commit-range arm in `DiffMode` (`crates/git-service/src/model.rs`) and `git_diff` (`crates/tervin-app/src/commands.rs`) taking it. Tervin writes no ref and pushes nothing. Commits with T028. T026 passes. Done: `orbit::report`, `orbit::verify`, `DiffMode::Range`; `git_apply_hunks` and `review_deletions` refuse a range. T026 passes.
- [x] T028 [US3] [UI: after 048 phase 5] In Review: the verdict sub "Orbit run <id>: <outcome>, K of M mandatory criteria PASS, review <verdict> by <provider> (as reported)" or "no evidence record"; the note "Orbit's workers ran outside Tervin's hooks; Tervin held none of their actions."; "orbit: <status>, N artifacts" beside a matched criterion; "Orbit added N criteria of its own"; Verify with Orbit with its result as reported; Changes by range when the branch is null. Tests in the Review surface's dom test: `the_verdict_sub_and_note_name_orbit_and_say_as_reported`, `a_matched_criterion_shows_orbits_status_and_no_tick`. Done: `useVerdict.ts`, `VerdictBar.tsx`; tests `the_verdict_sub_and_note_name_orbit_and_say_as_reported`, `a_matched_criterion_shows_orbits_status_and_no_tick`, `an_orbit_verify_fail_holds_approve_until_a_reason_is_written_and_sends_it` in `review.verdict.dom.test.tsx`.
- [ ] T029 [US3] [BLOCKED: spec 013] The merge queue reading an Orbit `Task.branch` (013 US2). Until it lands Approve and merge runs today's path on that branch.

---

## Phase 6: User Story 4 - Orbit on three hosts (Priority: P3)

- [ ] T030 [US4] [BLOCKED: spec 004] Settings draws Orbit's presence per host from each host's `plugin list --json` (004 US3), an absence sentence where a host omits it. 004 has a spec only. The other half is in the Orbit repository and outside this one: `plugin/hooks/hooks.json` still has two `"command": "node"` handlers with `"args"` at `5bd5dff`; the Muse reviewer the spec waited for is already on Orbit's `main` (`src/adapters/muse.ts`).

---

## Phase 7: Owner questions

- [x] T031 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Decision 4: what Approve and merge does when the report's `revision.branch` is `null` (every `supervised` and `autonomous` run). Default: cut `task/<key>` at `revision.candidate` on the person's press, named on the verdict sheet; that ref write is `[REVIEW]` under T003 when built.
- [x] T032 **Decided 2026-12-10 by the owner: refuses, with an override that records the reason.** [was BLOCKED: owner] Decision 5: does `orbit verify` FAIL or INCOMPLETE refuse Approve and merge? Default: refuses, with the reasons as the refusal; a refusal on `task_verdict` is `[REVIEW]` when built. Built: `orbit::approval` read by `work::decide_verdict` (`task_verdict`, `gate_answer`, `orbit_override`); tests `an_orbit_verify_fail_or_incomplete_refuses_approve_until_an_override_names_its_reason`, `task_verdicts_three_endings_are_unchanged`. The reason box is in Review (T028).
- [x] T033 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Decision 1: offer `autonomous-delivery` and `release`? Default: no; `supervised` and `autonomous` only (T014's `a_delivery_mode_is_refused`).
- [x] T034 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Decision 2: the menu rows, the consent sheet, Verify with Orbit, Assumed, the "orbit:" column and the waiting row are not drawn by 048's pack. Default: composed from 048's components and listed in 048's `seen.md`.
- [x] T035 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Decision 3: does Orbit's Codex review count as the review gate, or does 020 run on the branch regardless? Default: 013's queue decides per queue; both drawn as reported.
- [x] T036 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Where an Assumed item lives, since 032's `decisions` table has no `overturned_at`. Default: no storage; re-read from the Grill Thread's last message, and Overturn files the item as an open question through 032.

---

## Phase 8: Gates

- [ ] T037 `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files.
- [ ] T038 `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`docs.cratemap.test.ts` for T005, `ipc.registered.test.ts` and `exports.reachable.test.ts` for T007, T013, T015, T019, T027).
- [ ] T039 Real window, after 048 phase 4, with `TERVIN_LIVE_ORBIT=1` and the real `orbit`: doctor rows in Settings; the owner presses Run with Orbit on a scratch repository in `supervised` mode, sees the sheet, the card move and the trace in History as reported; a Grill on a Claude Thread shows its questions and its refused write. Write what was and was not seen, and that G39 still stands.

---

## Dependencies and execution order

- T001, T002 first. T004 before T005. T003 before every `[REVIEW]` task.
- US1: T006, T007 after T003 and T005; T008 after T002; T009 after 032 T013; T010 after 048 phase 4 and 032 T015; T011 after 002, 027 T036, 003.
- US2: T012, T013 after T005; T014, T015 after T013; T016, T017 beside them; T018, T019 after T015 and T017; T020 after T019; T021 is 032 T028, which starts after T005; T022 after 048 phase 4; T023, T024 after 048 phase 6; T025 after the strings exist.
- US3: T026, T027 after T019; T028 after 048 phase 5; T029 after 013 US2.
- US4: after 004 US3 and the change in the Orbit repository.

## Parallel opportunities

- T004 beside T003. T016, T017 (tervin-work) beside T012 to T015 (tervin-app).
- T006 to T008 (US1) beside the US2 host tasks.
- The `git-service` range arm in T026, T027 beside everything in `tervin-app`.

## Implementation strategy

1. MVP: T001, T002, T004, T005. Orbit's output is parsed and 032 US3 can start.
2. Review (T003), then doctor and the sheet (T012 to T015): Orbit is visible and its config is consented to.
3. A run a person starts, followed and recorded (T016 to T020).
4. The Grill (T006 to T008), the rows when 032 lands.
5. The report beside the verdict (T026, T027), the surfaces with 048 phases 4 to 6.
6. Gates.
