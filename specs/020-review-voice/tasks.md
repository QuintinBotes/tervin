# Tasks: Review Voice inside Tervin

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first.

**Contract**: review-voice 1.25.0, read on 2026-11-15 from
`~/.claude-work/plugins/cache/review-voice/review-voice/1.25.0/` (plan, "Review-voice checked on this
machine"). A flag, field or exit code not listed there is not used by any task below.

**Gate**: T003 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the seven IPC
commands, the three outbound call sites, the new `append_run` site and the consent record.

**IPC rule**: a new command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require, so a `[REVIEW]` host task whose
caller is a `[UI: after 048 phase N]` task commits with it.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [ ] T001 Fixtures, no behaviour: `crates/tervin-app/tests/fixtures/review-voice/review-voice.mjs`, a Node script that answers `--version` with the version in `fixtures/review-voice/VERSION`, appends its argv and stdin to the file named by `FIXTURE_ARGV_LOG`, and prints the captured file for the subcommand with the captured exit code; a new `crates/tervin-app/tests/review_voice.rs` that puts it first on a test PATH; a new `crates/tervin-app/tests/review_voice_store.rs` that resolves the real bundle from `TERVIN_REVIEW_VOICE_BUNDLE` or the Claude Code plugin cache, and returns early naming the path it looked at when none resolves. Each compiles with zero tests.
- [ ] T002 [BLOCKED: owner] Capture the fixtures from a real 1.25.0 run, live, behind `TERVIN_LIVE_REVIEW_VOICE=1`: `review --pr <n> --repository <o/r> --mode auto --expect-head <sha> --out <dir> --json`, then on that run `explain --run <id> --json`, `post-check`, `post --pr <n> --head <sha> --run <id> --event COMMENT` without `--confirm` (the preview), `policy show`, `status` and `queue --json`; plus one `review` with `--expect-head` set to a stale commit (exit 3). Save stdout, stderr and exit code per call under `fixtures/review-voice/1.25.0/`, with `<runDir>/review.txt`. Redact the repository name if the owner asks. Question Q4: which pull request, and may the capture spend the owner's Claude quota? Default: the newest open pull request of `QuintinBotes/tervin`, run by the owner.

---

## Phase 2: Foundational

- [ ] T003 Write `specs/020-review-voice/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) `review_voice_run`, `review_voice_feedback`, `review_voice_explain`, `review_voice_policy`, `review_voice_status`, `review_voice_post`, `review_voice_queue`, each taking a project root confined by `confined_to_project` and no path from the interface, the bundle path read only from `settings_get("review_voice.bundle")` and checked to be a regular file that answers `--version`; (b) three outbound call sites made through a child process: `review` (reads the pull request from GitHub with review-voice's own credential; sends the diff, the convention files and bounded redacted precedent to Claude through `claude -p`), `queue` (GitHub search, read only), `post` (one GitHub write); how `nothing_leaves_this_machine.rs` sees a runtime-assembled spawn (an argv constant `REVIEW_VOICE_NETWORK_VERBS` as the scanned construct) and the `SECURITY.md` rows; (c) the verbs Tervin never spawns (`watch`, `reply`, `sync`, `outcomes`, `purge`, `decline`, and `review --post`) held by a source scan; (d) consent under the `kv` key `review-voice-consent:<canonical root>`, over the SHA-256 of the exact text the sheet showed (the `conventions` output and `PRIVACY.md`'s file list), and `REVIEW_VOICE_NO_COMMANDS=1` until the bytes of `.review-voice/config.yaml` at the pull request's base commit are consented to; (e) each spawn a Ledger Run through a new `append_run` call site, `Actor::Human`, `gate: ungated`, `intent` the argv without stdin, `exit_code` observed, `task_id` when run for a Task, and the rewrite of `crates/tervin-app/src/ledger.rs`'s header that names the sites; (f) the 45-minute bound and 10-second grace, SIGTERM to the process group then SIGKILL; (g) the environment: `REVIEW_VOICE_DATA_DIR`, `REVIEW_VOICE_CONFIG` and `REVIEW_VOICE_AGENT_RUNNER` never set outside tests; (h) `post --confirm` reachable only from a sheet answer whose preview digest equals a fresh preview's. Record findings and resolutions in the same file.
- [ ] T004 [P] Failing unit tests in a new `crates/tervin-app/src/review_voice.rs`: `the_review_argv_is_exactly_the_pinned_form_and_never_carries_post`, `a_report_reads_into_rows_with_every_field_verbatim`, `a_report_with_failure_draws_its_reasons_and_no_row`, `exit_3_reads_the_branch_moved_and_no_row`, `an_exit_code_outside_the_contract_is_drawn_as_its_number_and_stderr_tail`, `a_held_entry_is_never_a_blocking_row`, `costusd_null_reads_cost_not_reported`, `the_seven_feedback_actions_are_review_voices_seven`, `a_version_below_1_25_0_is_refused_with_install_1_25_0_or_newer`, `explain_with_no_recorded_run_reads_its_sentence_as_the_empty_answer`, `post_argv_carries_confirm_only_when_built_from_a_sheet_answer` (the `--confirm` builder takes a `SheetAnswer` value only `review_voice_post` constructs).
- [ ] T005 Implement the pure half of `crates/tervin-app/src/review_voice.rs`: `VoiceRun`, `FindingRow`, `FeedbackPress`, `PolicyRow`, `PostRequest`; argv builders; `MIN_VERSION = "1.25.0"` with the reason (the contract the fixture was captured from, not a claim that older bundles lack the command); `REVIEW_TIMEOUT = 45 min` (review-voice's own `watch.review_timeout` default) and `KILL_GRACE = 10 s` (what `watch` does), each with its reason beside it; `FEEDBACK_ACTIONS`; `NEVER_SPAWNED`. `mod review_voice` in `crates/tervin-app/src/lib.rs`; named in `docs/ARCHITECTURE.md` in the same commit (bound by `ui/src/lib/docs.cratemap.test.ts`). T004 passes.
- [ ] T006 Failing tests in `crates/tervin-app/tests/review_voice.rs`, then the resolution in `review_voice.rs`: `node_resolves_through_binaries_and_unproven_is_never_not_installed`, `a_settings_bundle_path_that_is_not_a_file_is_named_and_spawns_nothing`, `no_bundle_is_the_absence_sentence`. `node` through `tervin_core::binaries::locate`, the bundle from `settings_get("review_voice.bundle")`.

**Checkpoint**: argv, bounds and parsing are tested pure code; nothing spawns.

---

## Phase 3: User Story 1 - Findings on the diff, as review-voice's (Priority: P1) MVP

- [ ] T007 [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/review_voice.rs` with the fixture (after T002, T003): `a_finding_row_is_drawn_from_the_run_and_labelled_as_review_voices`, `a_moved_head_reads_the_branch_moved_and_draws_no_row`, `review_voice_absent_is_an_absence_sentence_never_a_failed_gate`, `nothing_spawns_before_consent_to_the_shown_conventions_text` (the argv log holds only `--version` and `conventions`), `consent_to_other_text_asks_again`, `review_voice_no_commands_is_set_until_the_base_config_bytes_are_consented`, `the_spawn_is_one_human_ungated_ledger_run_with_the_exact_argv_and_the_observed_exit`, `a_review_past_its_bound_is_stopped_with_its_process_group_and_reads_stopped_after_the_bound_nothing_recorded` (the bound passed as a parameter so the test waits two seconds, not 45 minutes).
- [ ] T008 [REVIEW] [US1] Implement `review_voice_run` in `crates/tervin-app/src/review_voice.rs` and `commands.rs`, registered in `lib.rs`: without consent it runs `conventions` and answers `NeedsConsent { text, digest }`; with a matching digest it records consent, spawns `review --pr <n> --repository <o/r> --mode auto --expect-head <HEAD Tervin read> --out <dataDir run dir> --json` in its own process group, writes the Ledger Run, stores `review-voice-run:<task id>`. `api.ts` wrapper. Commits with T010. T007 passes.
- [ ] T009 [REVIEW] [US1] Failing then passing in `crates/tervin-app/tests/nothing_leaves_this_machine.rs`: `OUTBOUND_CONSTRUCTS` gains `REVIEW_VOICE_NETWORK_VERBS` with its reason; `OUTBOUND` names `crates/tervin-app/src/review_voice.rs` with what `review`, `queue` and `post` reach and carry; a new `review_voice_never_names_a_verb_tervin_must_not_spawn` scans `review_voice.rs` for `NEVER_SPAWNED`'s words outside that constant. `SECURITY.md` rows in the same commit (bound by `the_security_document_enumerates_exactly_the_call_sites_this_test_declares`).
- [ ] T010 [US1] [UI: after 048 phase 5] Failing tests in a new `ui/src/surfaces/review/review.voice.dom.test.tsx`: `with_no_run_the_section_names_the_version_and_spawns_nothing`, `a_first_run_shows_the_files_and_the_destination_and_starts_nothing_before_confirm`, `the_sheet_says_the_agents_run_on_claude_code_outside_tervin_rules_and_are_billed_to_the_users_session`, `each_row_draws_path_line_text_verbatim_and_the_run_id`, `a_held_row_is_amber_with_its_reason_and_only_why`, `a_run_with_nothing_to_say_draws_review_voices_sentence_per_run_and_never_clean`, `an_unproven_node_draws_the_located_sentence_and_no_control`, `the_cost_line_reads_cost_not_reported_when_null`. Then the section in `ReviewSurface.tsx` as 048 redraws it, a `useReviewVoice.ts` hook, every string in `ui/src/lib/strings.ts`. T008's command commits here.
- [ ] T011 [US1] Live, skipped by default (`TERVIN_LIVE_REVIEW_VOICE=1`): `the_real_bundle_reviews_a_pull_request_and_the_rows_equal_its_report` in `crates/tervin-app/tests/review_voice.rs`, on the pull request T002 used.

---

## Phase 4: User Story 2 - Teach the voice from the finding row (Priority: P1)

- [ ] T012 [US2] Failing tests in `crates/tervin-app/tests/review_voice_store.rs` on the real bundle, `REVIEW_VOICE_DATA_DIR=<tmp>`, after `record --repository <o/r> --head <sha>` of T002's `review.txt` in a temporary repository: `dismiss_writes_one_feedback_record_and_nothing_else` (`explain --run <id> --json` lists it), `a_second_press_of_one_action_updates_its_record_rather_than_adding_one`, `an_unknown_finding_is_review_voices_refusal_drawn_verbatim` (exit 1), `an_eighth_action_word_is_refused_by_review_voice_with_exit_2`, `explain_lists_suppressed_findings_with_their_reason`.
- [ ] T013 [REVIEW] [US2] Implement `review_voice_feedback` (one `feedback <runId>:<findingId> <action>` process, `--reason` and `--replacement` passed only when given, an empty replacement on `rewrite` refused before any spawn) and `review_voice_explain` (`explain --run <id> --json`) in `review_voice.rs` and `commands.rs`, `api.ts` wrappers. Commits with T014. T012 passes.
- [ ] T014 [US2] [UI: after 048 phase 5] Failing tests in `review.voice.dom.test.tsx`: `keep_runs_exactly_one_feedback_and_the_row_shows_the_line_it_printed_in_review_voices_store`, `rewrite_with_an_empty_replacement_spawns_nothing_and_the_field_says_so`, `why_draws_the_policy_layer_and_precedents_and_every_suppressed_finding_with_no_buttons`, `no_row_says_learned`. Then the row's Keep, Dismiss, Rewrite, Never flag, the Kebab for the other three, the `Field`, and the Why panel under the row.

---

## Phase 5: User Story 3 - The owner's voice in the merge queue (Priority: P1)

- [ ] T015 [US3] [BLOCKED: spec 013 T019] Failing test on 013's queue harness in `crates/tervin-app/tests/merge_queue.rs`: `a_bundle_without_review_base_writes_the_absence_row_spawns_no_review_and_continues_to_the_next_gate`. Then that row through 013's `GateRow`, with the sentence from the spec's Design authority. Never a pass.
- [ ] T016 [US3] [BLOCKED: review-voice 1.25.0 has no `review --base`; spec 013 T019] Failing tests on 013 SC-003's real-repository harness with the fixture: `one_blocking_finding_leaves_main_unchanged_and_the_row_stopped_naming_the_line`, `the_same_finding_under_held_merges`, `a_report_head_other_than_the_rebased_tip_stops_reading_the_worktree_moved`, `a_finding_dismissed_by_you_on_that_run_does_not_block`. Then 013 T020's review-voice step: `review --base <merge_target> --mode auto --json` in the rebased worktree, writing `merge_gate_results { tool: "review-voice", run_id, verdict, observed_exit, diff_hash: head }`.
- [ ] T017 [US3] [UI: after 048 phase 5] [BLOCKED: spec 013] The gate row in 013's queue: "<n> findings, <b> blocking", "reported by review-voice run <runId> on head <sha8>; Tervin observed exit <code> after <wall>", `stopped` while a blocking finding stands. Test `the_gate_row_says_reported_by_review_voice_and_observed_by_tervin` in 013's queue test file.

---

## Phase 6: User Story 4 - Posting only through Tervin's sheet (Priority: P1)

- [ ] T018 [REVIEW] [US4] Failing tests in `crates/tervin-app/tests/review_voice.rs` with the fixture (after T003): `post_is_never_spawned_with_confirm_before_the_sheet_is_answered`, `the_confirmed_post_carries_the_run_and_the_event_and_review_txt_on_stdin`, `a_sheet_whose_preview_digest_no_longer_matches_is_refused_and_spawns_no_confirm`, `post_check_not_permitted_draws_its_reasons_and_the_sheet_has_no_confirm`, `exits_3_5_and_8_are_review_voices_refusal_and_nothing_reopens_without_a_new_press`, `exit_1_reads_the_send_failed`, `the_ledger_intent_omits_the_stdin_text`.
- [ ] T019 [REVIEW] [US4] Implement `review_voice_post` in `review_voice.rs`: phase one runs `post-check` and `post --pr <n> --head <sha> --run <runId> --event <EVENT>` without `--confirm` and returns the preview, its SHA-256 and the gate's reasons; phase two takes the digest, runs the preview again, and spawns `post ... --confirm` with `<runDir>/review.txt` on stdin only when the digests match. `api.ts` wrapper. Commits with T020. T018 passes.
- [ ] T020 [US4] [UI: after 048 phase 5] Failing tests in a new `ui/src/surfaces/review/review.post.dom.test.tsx`: `the_sheet_lists_repository_pr_head_run_event_and_every_comment_from_the_preview`, `the_sheet_says_it_sends_to_api_github_com_through_review_voice_post`, `with_posting_not_permitted_the_sheet_draws_the_reasons_and_has_no_confirm`. Then `ui/src/surfaces/review/PostSheet.tsx` on the Dialog 048 provides.

---

## Phase 7: User Story 5 - Review a local diff (Priority: P1)

- [ ] T021 [US5] [BLOCKED: review-voice 1.25.0 has no `review --base`] In `~/Projects/review-voice`, not this repository: `review --base <ref> [--staged] --json`, the same report with `head` the worktree's HEAD and `reviewUrl: null`, no GitHub read. Owner question Q3 (T035).
- [ ] T022 [US5] [BLOCKED: review-voice 1.25.0 has no `review --base`] Failing test in `crates/tervin-app/tests/review_voice_store.rs`: `a_local_review_of_one_commit_reports_the_worktrees_head_and_the_fixture_lines` (real bundle, `REVIEW_VOICE_AGENT_RUNNER=fake`, `REVIEW_VOICE_FAKE_AGENTS=<fixture dir>`, `REVIEW_VOICE_DATA_DIR=<tmp>`). Then "Review with Review Voice" on a Task with no pull request, through `review_voice_run`'s `base` arm, detected by the bundle's version once the change has one.

---

## Phase 8: User Story 6 - The voice's policies in Settings (Priority: P2)

- [ ] T023 [US6] Failing tests in `crates/tervin-app/tests/review_voice_store.rs` on the real bundle, temp store: `opening_reads_policy_show_and_status_and_never_runs_calibrate`, `calibrate_runs_once_per_press_and_each_stored_version_is_named_with_its_scope`, `a_rule_below_the_bar_is_listed_from_blocked_with_its_reason_and_no_approve`, `rollback_to_a_version_that_exists_changes_what_policy_show_reports`, `an_approve_refusal_is_drawn_verbatim_from_stderr`. If an activatable rule cannot be produced offline from `feedback` records alone, the approve path is tested on the fixture executable and the test file says so.
- [ ] T024 [REVIEW] [US6] Implement `review_voice_policy` (`show`, `approve <policyId>`, `rollback <version> --scope <scope>`, `calibrate` on a press only) and `review_voice_status` in `review_voice.rs` and `commands.rs`, `api.ts` wrappers. Commits with T025. T023 passes.
- [ ] T025 [US6] [UI: after 048 phase 6] Failing tests in `ui/src/surfaces/settings/settings.reviewvoice.dom.test.tsx`: `a_pending_version_has_approve_and_its_rules_have_no_button`, `a_rule_row_says_owner_signals_against_confidence_and_events`, `with_no_store_the_row_names_the_path_and_review_voice_init`, `no_proposal_reads_no_proposal_is_pending`, `the_corpus_row_is_status_text_verbatim`, `the_bundle_path_field_saves_through_settings_set`. Then the Review Voice group in Settings, Advanced (Q1).

---

## Phase 9: Launchpad and shared findings

- [ ] T026 [BLOCKED: spec 013 US5] Failing tests then `review_voice_queue` (`queue --json`) with its caller in 013's Launchpad: `queue_entries_are_rows_with_their_rule_word`, `exit_2_draws_review_voices_stderr_verbatim`, `exit_1_reads_a_github_read_failed`. The command has no caller until Launchpad exists, so it is not registered before.
- [ ] T027 [BLOCKED: spec 043 FR-003] When 043's `findings` table lands in 013's board schema step, a run's findings are filed there with `reviewer` "review-voice", `id` the `findingId`, `severity` verbatim, `state` `candidate`; 020's own rows then read from it. Until then nothing is copied out of review-voice's store.
- [ ] T028 [BLOCKED: spec 004 US3] The bundle from a host's plugin list, newest version first, in place of the Settings path as the default (Q2).

---

## Phase 10: Documents

- [ ] T029 [P] `docs/AGENTS.md`: a Review Voice section (what runs where, what leaves the machine, that its agents are outside Tervin Rules, the verbs Tervin never spawns). `docs/ARCHITECTURE.md` already names the module (T005).
- [ ] T030 `docs/PERFORMANCE.md`: a row for a review's wall time, from T011's live run, with the mode and the size of the diff. Unmeasured until T011 runs, and the row says so if it has not.
- [ ] T031 Tell the owner, as a note in `review-gate.md`, the review-voice changes this plan leans on and does not make: `review --base` (T021), `status --json`, the stale "does nothing yet" comment on `writes:` in `templates/config.example.yaml` if it is still there.

---

## Phase 11: Owner questions

- [ ] T032 [BLOCKED: owner] (Q4, also T002) Which pull request the fixture is captured from, and may the capture spend the owner's Claude quota? Default: the newest open pull request of `QuintinBotes/tervin`.
- [ ] T033 [BLOCKED: owner] (Q1) Where the voice's policy rows sit under 048. Default: Settings, Advanced, a Review Voice group.
- [ ] T034 [BLOCKED: owner] (Q2) Which bundle runs. Default: the newest a host reports, the Settings path until spec 004 lists them, never the checkout.
- [ ] T035 [BLOCKED: owner] (Q3) Will review-voice gain `review --base`? Default: yes; US3 and US5 wait for it.
- [ ] T036 [BLOCKED: owner] (Q5) The section, sheet and rows are composed, not drawn by 048's pack. Default: composed, listed in 048's `seen.md`.

---

## Phase 12: Gates

- [ ] T037 `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files.
- [ ] T038 `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals, whether `review_voice_store.rs` ran or returned early and why, and the consistency tests bound (`docs.cratemap.test.ts` for T005, `ipc.registered.test.ts` for T008, T013, T019, T024, `nothing_leaves_this_machine.rs` for T009).
- [ ] T039 Real window, after 048 phase 5: run Review with Review Voice on a real pull request, answer the consent sheet, see the rows on the diff, press Dismiss and read the line, open Why, open the posting sheet and close it without Confirm. Write what was and was not seen.

---

## Dependencies and execution order

- T001 first. T002 needs the owner. T004 before T005; T006 after T005. T003 before every `[REVIEW]` task.
- US1: T007, T008 after T002, T003, T006; T009 with T008; T010 after 048 phase 5; T011 after T002.
- US2: T012 after T002 (it records `review.txt`); T013 after T003; T014 after 048 phase 5.
- US3: T015 after 013 T019; T016 after T021 and 013 T019; T017 after both and 048 phase 5.
- US4: T018, T019 after T002, T003; T020 after 048 phase 5.
- US5: T021 in review-voice; T022 after it.
- US6: T023 needs only T001; T024 after T003; T025 after 048 phase 6.
- T026 after 013 US5; T027 after 043 FR-003; T028 after 004 US3.

## Parallel opportunities

- T004 beside T003. T023 beside the review, since it reads the real bundle and touches no protected area.
- T012 beside T018 once T002 is in.

## Implementation strategy

1. Pure core: T001, T004, T005, T006, T023. Nothing spawns from the app; the real bundle is exercised.
2. Owner: T002 (the capture) and T003 (the review).
3. MVP: US1 (T007 to T010), a pull request's findings on its diff, labelled as review-voice's.
4. The voice: US2 and US6.
5. Posting: US4.
6. With 013 and review-voice's `review --base`: US3 and US5.
7. Gates.
