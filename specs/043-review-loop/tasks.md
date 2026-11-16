# Tasks: The review loop

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first.

**Gate**: T002 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: three board
schema steps, the new and reshaped commands, the classifier's `gh pr`, the `locate("gh")` construct,
and the verdict change.

**IPC rule**: a new or reshaped command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require, so a `[REVIEW]` host task whose
caller is a `[UI: after 048 phase N]` task commits with it.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [ ] T001 Fixtures, no behaviour: new `crates/tervin-app/tests/{review_comments,review_findings,pr_loop}.rs`, each compiling with zero tests; a helper building a temporary repository with a Task on a registry worktree and a two-hunk change; a helper starting the ACP fixture peer from `crates/agent-runtime/tests/acp_session.rs` over a real pipe and recording each prompt's bytes; `/bin/sh` reviewer scripts (two findings, not the shape, exit 3 with stderr, 150 findings, sleeps until killed); a `/bin/sh` script named `gh` on a temporary PATH that replays JSON from `tests/fixtures/gh/` and appends its argv, its stdin and its `GH_PROMPT_DISABLED` and `GIT_TERMINAL_PROMPT` values to a file; finding fixtures in all three existing shapes (stack-partner `findings.schema.json`, review-voice `ReviewReport` as 020's plan quotes it, 026's lane shape).

## Phase 2: Foundational

- [ ] T002 Write `specs/043-review-loop/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) three board schema steps in `crates/tervin-work/src/store.rs` (`line_comments`, `findings` with `reviewer`, `state`, `verified_by`, `at`, and `verdicts.head`), their order against 001, 012, 013, 014, 015 and 030's steps, and that an older verdict row reads with no head; (b) commands `comment_save`, `comment_list`, `comment_delete`, `comments_send`, `reviewer_list`, `reviewer_run`, `reviewer_stop`, `finding_list`, `finding_verify`, `pr_create`, `pr_status`, `pr_send_to_agent`, `pr_merge`, and `task_verdict` gaining `comment_ids`; (c) the classifier reading `gh pr create` and `gh pr merge` as publishing and `gh pr view`, `gh pr checks`, `gh run view` and `gh api graphql` queries as reads; (d) `locate("gh")` in `OUTBOUND_CONSTRUCTS` with its site in `pull_request.rs` and the `SECURITY.md` row (reaches github.com or the host `gh` is configured for; carries the pull request's title and body and read queries for one repository; through `gh` with `gh`'s own credential); (e) a reviewer spawn is the person's program reading the diff on stdin, said on the sheet and in `SECURITY.md` prose, and is not a Tervin network call; (f) each `gh` write a Ledger Run through a new `append_run` call site, `Actor::Human`, naming host and repository and not the body, and the header of `crates/tervin-app/src/ledger.rs`; merge through `RulesEngine::evaluate` as a publishing action by the person; (g) `give_verdict` on a Task with an open pull request (T026); (h) that no route reaches `pr_merge` without `approve` on the current head, held by a source scan. Record findings and resolutions in the same file.
- [ ] T003 [P] Failing unit tests in a new `crates/tervin-work/src/findings.rs`, pure: `each_of_the_three_existing_shapes_reads_into_the_one_shape_without_losing_a_field` (SC-002), `output_that_is_not_the_shape_is_one_raw_row`, `severity_is_kept_verbatim_and_never_mapped`, `state_or_verified_by_sent_by_a_reviewer_is_ignored`, `text_and_evidence_over_600_and_failing_case_over_400_are_cut_and_marked`, `more_than_100_findings_keeps_100_and_counts_the_rest`, `side_defaults_to_new`, `a_comment_whose_hunk_header_no_longer_matches_is_stale`, `a_comment_on_a_renamed_file_matches_by_old_path`, `approve_counts_only_on_the_head_it_was_given_on`.
- [ ] T004 Implement `crates/tervin-work/src/findings.rs`: `ReviewFinding`, `FindingState { Candidate, Verified, Dropped }`, `read_findings(bytes) -> Read`, the caps with their reasons (FR-004), `comment_is_stale`, `approved_on(head, verdicts)`. `pub mod findings` in `crates/tervin-work/src/lib.rs`, named in `docs/ARCHITECTURE.md` in the same commit (`docs.cratemap.test.ts`). T003 passes.

**Checkpoint**: the shape, the caps, staleness and the head rule are tested pure functions.

---

## Phase 3: User Story 1 - A comment on a diff line goes to the Thread that wrote the change (Priority: P1) MVP

- [ ] T005 [REVIEW] [US1] Failing tests in `crates/tervin-work/src/store.rs` (after T002): `a_board_file_before_the_comments_step_upgrades_with_none`, `a_comment_reads_back_with_path_side_line_and_hunk_header`, `a_sent_comment_keeps_when_it_was_sent`.
- [ ] T006 [REVIEW] [US1] Implement the `line_comments` step as the next free `SCHEMA_VERSION` in `crates/tervin-work/src/store.rs` and `LineComment` in `model.rs`; update the schema paragraph in `docs/ARCHITECTURE.md` in the same commit. T005 passes.
- [ ] T007 [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/review_comments.rs`: `a_line_comment_reaches_the_thread_as_a_diff_attachment_of_its_hunk`; `send_delivers_exactly_the_comments_ticked_and_only_their_hunks` (the recorded prompt bytes equal the comments and hunks and nothing else of the diff, SC-001); `with_no_thread_to_prompt_the_comments_are_attached_to_the_task_and_said_to_be_waiting`; `send_back_with_a_note_and_comments_sends_both_in_one_prompt`; `a_stale_comment_is_not_sent_unless_the_person_includes_it`.
- [ ] T008 [REVIEW] [US1] Implement `comment_save`, `comment_list`, `comment_delete` and `comments_send` in `crates/tervin-app/src/work.rs` (the hunk's patch from `parse_unified_diff` as `Attachment::Diff { path, patch }`, the text beside `path:line`, through `send_input`, or attached to the Task as `task_verdict` does today), and `comment_ids` on `task_verdict`; wrappers in `ui/src/lib/api.ts`. Commits with T010. T007 passes.
- [ ] T009 [US1] [UI: after 048 phase 5] Failing tests in a new `ui/src/surfaces/review/review.comments.dom.test.tsx`: `a_comment_is_addressed_to_the_line_it_was_written_on`, `send_delivers_exactly_the_comments_in_the_tray`, `a_comment_whose_line_moved_is_marked_written_against_an_earlier_diff_and_asked_about`, `the_tray_says_sent_to_runtime_at_a_time`, `the_note_sentence_no_longer_says_only_this_note_is_sent`; in `ui/src/design/tervin/diffview.dom.test.tsx`: `a_line_handler_is_optional_and_a_diff_without_one_is_unchanged`.
- [ ] T010 [US1] [UI: after 048 phase 5] Implement an optional `onLine(hunkId, side, line)` on `ui/src/design/tervin/DiffView.tsx` (048 T071), the tray in `ReviewSurface.tsx` (048 T073) through a new `useComments.ts`, and the corrected sentence in `VerdictBar.tsx`. T009 passes.

---

## Phase 4: User Story 2 - Outside reviewers return findings in one shape (Priority: P1)

- [ ] T011 [REVIEW] [US2] Failing tests in `crates/tervin-work/src/store.rs` (after T002): `a_board_file_before_the_findings_step_upgrades_with_none`, `a_finding_reads_back_with_its_reviewer_and_candidate_state`, `verifying_records_by_whom_and_when`.
- [ ] T012 [REVIEW] [US2] Implement the `findings` step as the next free `SCHEMA_VERSION`, distinct from the Spec `Finding` in `work.rs`; schema paragraph in `docs/ARCHITECTURE.md`. T011 passes.
- [ ] T013 [REVIEW] [US2] Failing tests in `crates/tervin-app/tests/review_findings.rs`: `the_reviewer_receives_the_runs_diff_on_stdin_and_nothing_else`; `the_reviewer_runs_in_the_tasks_worktree_by_absolute_path`; `output_that_is_not_the_shape_is_one_raw_row_pointing_at_the_run`; `a_non_zero_exit_draws_no_finding_from_partial_output_and_keeps_the_stderr_tail`; `output_past_one_mebibyte_is_stopped_and_said`; `a_reviewer_has_no_timeout_and_stop_ends_its_process_group`; `a_finding_is_candidate_until_a_person_or_a_check_verifies_it`; `a_block_whose_command_equals_the_failing_case_and_ended_non_zero_after_the_review_verifies_it`; `a_finding_on_a_line_outside_the_diff_is_listed_under_the_file`; `findings_read_reviewed_at_sha8_once_the_head_moves`.
- [ ] T014 [REVIEW] [US2] Implement `crates/tervin-app/src/reviewers.rs`: `reviewers.toml` (`[[reviewer]] name, command`) read from `tervin_core::paths::config_dir()`; `reviewer_run` spawns through `locate`, writes the Run's diff to stdin, reads stdout to 1 MiB, files rows through T004 and T012; `reviewer_stop`; `reviewer_list`, `finding_list`, `finding_verify`. Register with `api.ts` wrappers; name the module in `docs/ARCHITECTURE.md`. Commits with T015. T013 passes.
- [ ] T015 [US2] [UI: after 048 phase 5] Failing tests in a new `ui/src/surfaces/review/review.findings.dom.test.tsx`: `a_finding_row_names_its_reviewer_in_tervins_words`, `a_candidate_finding_is_never_offered_to_send_back`, `the_sheet_says_sends_this_diff_to_the_command_and_that_it_may_send_it_elsewhere`, `a_running_reviewer_shows_elapsed_time_and_stop_and_no_bar`. Then "Review with <name>", the sheet, findings under their hunks and Verify, in `ReviewSurface.tsx` with a new `useFindings.ts`.
- [ ] T016 [US2] [UI: after 048 phase 6] Settings, Advanced lists reviewers read from `reviewers.toml` with the file's path and no editor. Test in `ui/src/surfaces/settings/settings.dom.test.tsx`: `reviewers_are_listed_from_the_file_and_named_as_read_only`.
- [ ] T017 [US2] [BLOCKED: spec 026] A reviewer that is an MCP tool runs through an agent as 026's lane does, its last message read into T004's shape. 026 has a spec only; Tervin calls no MCP server.

---

## Phase 5: User Story 3 - The pull request loop (Priority: P2)

- [ ] T018 [REVIEW] [US3] Failing tests in `crates/tervin-work/src/store.rs` and `crates/tervin-app/tests/task_verdict.rs` (after T002): `a_verdict_records_the_head_it_was_given_on`, `a_verdict_row_from_before_the_step_has_no_head_and_is_never_approve_on_the_current_head`.
- [ ] T019 [REVIEW] [US3] Implement `verdicts.head` as the next free `SCHEMA_VERSION`, written by `give_verdict` from the worktree's `HEAD`; `VerdictRecord.head: Option<String>`; `api.ts`. T018 passes.
- [ ] T020 [REVIEW] [US3] Failing unit tests in `crates/rules-engine/src/classify.rs`: `gh_pr_create_is_publishing`, `gh_pr_merge_is_publishing_and_says_it_cannot_be_undone_from_here`, `gh_pr_view_checks_and_run_view_are_reads`, `gh_release_is_still_publishing`.
- [ ] T021 [REVIEW] [US3] Implement the `gh` arm at `classify.rs:1870` for `pr create` and `pr merge`; the explanation in `explain.rs` only where the clause holds for every form. T020 passes.
- [ ] T022 [REVIEW] [US3] Failing tests in `crates/tervin-app/tests/pr_loop.rs`: `opening_a_pull_request_runs_one_gh_command_the_sheet_showed_in_full`; `the_recording_gh_sees_no_argument_and_no_stdin_the_sheet_did_not_show` (SC-004); `gh_is_spawned_by_absolute_path_with_prompts_disabled`; `a_failed_check_is_drawn_failed_with_ghs_own_words_and_its_link`; `an_unresolved_review_thread_is_listed_with_its_author_as_github_reports_them`; `sending_failures_back_attaches_what_the_person_ticked_and_nothing_else`; `merge_is_absent_without_an_approve_verdict_on_the_current_head`; `no_sequence_of_commands_without_approve_on_the_current_head_reaches_gh_pr_merge` (SC-003); `gh_pr_merge_auto_is_never_run` (a source scan); `a_gh_that_is_not_signed_in_says_so_and_sends_nothing`; `a_missing_gh_is_not_installed_only_when_the_login_shell_answered`; `a_fork_or_a_repository_with_no_origin_has_no_create_and_says_why`.
- [ ] T023 [REVIEW] [US3] Implement `crates/tervin-app/src/pull_request.rs`: `pr_create` (013's `pr_compose` draft, `gh pr create --title --body-file -`), `pr_status` (`gh pr view --json`, `gh pr checks --json`, threads through `gh api graphql` on `reviewThreads` if T029 finds `pr view` lacks resolution), `pr_send_to_agent` (ticked checks as name, link and `gh run view --log-failed` tail; ticked threads as text and hunk), `pr_merge` (Rules first, `approve` on the current head required, `gh pr merge` without `--auto`); the environment of FR-007; `append_run` per write. Add `locate("gh")` and its site to `crates/tervin-app/tests/nothing_leaves_this_machine.rs` and the row to `SECURITY.md` in this commit. Register with `api.ts` wrappers; name the module in `docs/ARCHITECTURE.md`. Commits with T027. T022 passes.
- [ ] T024 [US3] [BLOCKED: spec 013 T030] `pr_create` takes its title, body and destination from 013's `pr_compose`, which is not built. Until it is, T023 builds `pr_status`, `pr_send_to_agent` and `pr_merge` against a pull request `gh` reports for the branch, and Create is absent with the sentence naming spec 013.
- [ ] T025 [BLOCKED: owner] On a Task with an open pull request, does `approve` still squash-merge locally and delete the branch? Default: no; it records the verdict and its head and leaves the branch, and the merge is `gh pr merge` (T026).
- [ ] T026 [REVIEW] [US3] Failing tests then implementation in `crates/tervin-app/tests/task_verdict.rs`: `approving_a_task_with_an_open_pull_request_records_the_head_and_does_not_squash_locally`, `approving_a_task_with_no_pull_request_squashes_as_before`; the branch in `give_verdict` (`crates/tervin-app/src/work.rs:1325`) on the default of T025.
- [ ] T027 [US3] [UI: after 048 phase 5] Failing tests in `ui/src/surfaces/review/pullrequest.dom.test.tsx` (shared with 013 T031): `checks_are_listed_with_ghs_state_elapsed_time_and_no_bar`, `threads_name_author_path_line_and_resolution_as_github_reports_them`, `the_read_line_says_read_through_gh_at_a_time`, `send_to_agent_sends_only_ticked_rows`, `merge_is_absent_with_the_sentence_saying_which_verdict_is_missing`, `merge_is_offered_with_approve_on_the_current_head_and_passing_checks`. Then the view in `ReviewSurface.tsx` with a new `usePullRequest.ts`, read on open, focus and Refresh.
- [ ] T028 [US3] Live, behind `TERVIN_LIVE_GITHUB=1` with `TERVIN_LIVE_GITHUB_REPO` naming a throwaway repository the person owns (never the project's `origin`): `a_real_gh_creates_reads_checks_and_threads_and_does_not_merge_without_approve` in `pr_loop.rs`.
- [ ] T029 [US3] Find out, with the real `gh` behind `TERVIN_LIVE_GITHUB=1`, whether `gh pr view --json` reports a review thread's resolution or only `gh api graphql` on `reviewThreads` does; write the answer and the `gh` version into this plan's "Where the spec is wrong or stale" before T023's thread read is final.

---

## Phase 6: Owner questions and documents

- [ ] T030 [P] Capability rows: line comments, outside reviewers and the pull request loop each `Partial` with what was not observed (FR-011), in `docs/AGENTS.md`'s Review section and, once spec 039 lands, its program status; moved only by T028 and the real-window check.
- [ ] T031 [BLOCKED: owner] Create through `gh` or through spec 015's token adapter (the same question as 013 T040)? Default: `gh` first; the adapter when 015 lands.
- [ ] T032 [BLOCKED: owner] May a reviewer be declared in `.tervin/`, under that directory's consent? Default: no; `reviewers.toml` only.
- [ ] T033 [BLOCKED: owner] A refresh timer for an open pull request? Default: none; open, focus and Refresh.
- [ ] T034 [BLOCKED: owner] Sidecar findings (spec 041) and reviewer findings in one "From reviewers" group, or apart? Default: one group, each row naming its source.

---

## Phase 7: Gates

- [ ] T035 `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files.
- [ ] T036 `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`docs.cratemap.test.ts` for T004, T014, T023; `ipc.registered.test.ts` for T008, T014, T023; `nothing_leaves_this_machine.rs` and the `SECURITY.md` table for T023).
- [ ] T037 Real window, after 048 phase 5: comment on two lines and send to a running Thread; run a `/bin/sh` reviewer and verify one finding; with the live repository, open a pull request, read a failed check, send it back, and see Merge absent until approve on the new head. Write what was and was not seen.

---

## Dependencies and execution order

- T001 first. T003 before T004. T002 before every `[REVIEW]` task.
- US1: T005, T006 after T002; T007, T008 after T004 and T006; T009, T010 after 048 phase 5.
- US2: T011, T012 after T002; T013, T014 after T004 and T012; T015 after 048 phase 5; T016 after 048 phase 6.
- US3: T018, T019 after T002; T020, T021 beside them; T022, T023 after T019 and T021; T026 after T025's answer (the default lets it start); T027 after 048 phase 5 and 013 T031; T029 before T023's thread read is final.
- Spec 020 T027 writes review-voice's findings into T012's table; spec 026 and 041 write the same shape.

## Parallel opportunities

- T003 beside T002. T020 (rules-engine) beside T005 and T011 (tervin-work).
- US1 and US2 host work in parallel after T004.

## Implementation strategy

1. MVP: T001, T003, T004, then after review T005 to T008. A comment on a line reaches the Thread.
2. Reviewers and findings (T011 to T014).
3. The verdict's head and the classifier (T018 to T021), then the `gh` loop (T022, T023, T026).
4. Surfaces with 048 phases 5 and 6.
5. Gates.
