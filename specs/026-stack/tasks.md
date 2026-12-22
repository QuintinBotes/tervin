# Tasks: The review and build stack inside Tervin

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first.

**Gate**: T002 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the classifier's
`Publishing` findings, `publish_guard.rs` in the arbiter and `evaluate_action`, the normalizer's
`updated_input` and the Ledger `detail`, six IPC commands, a sealed Run per partner process, and the
`stack-partner` outbound row.

**IPC rule**: a new command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require, so a `[REVIEW]` host task whose caller is
a `[UI: after 048 phase N]` task commits with it.

**Stack version**: the wrapper's interface is 0.6.0's (`origin/main` `690e1df`), read on 2026-11-15; the
real-script tests run against whichever checkout is present and name its version.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [x] T001 Built 2026-12-17 (feat-stack-026): `tests/support/stack.rs`. Fixtures, no behaviour: new `crates/tervin-app/tests/partner_run.rs`, `partner_answer.rs` and `stack_health.rs`, each compiling with zero tests; a helper making a temporary repository with one commit and a clean tree; a helper writing `/bin/sh` stand-ins `codex` and `muse` on a temporary PATH that print, for `--help`, every flag in the wrapper's `CODEX_FLAGS` and `MUSE_FLAGS` (read from the checkout's `bin/stack-partner` when present), record their argv and environment to a file, write a chosen `last.json` or stream, and exit with a chosen status; a helper locating the real `plugins/stack/bin` under `TERVIN_STACK_CHECKOUT` or `~/Projects/claude-stack`, returning `None` with the reason when absent.

## Phase 2: Foundational

- [x] T002 Run 2026-12-18 (feat-stack-026): items (d) to (h) on the built diff, verdict in `review-round1.md`, each finding's resolution in `review-gate.md`; (a) and (b) were reviewed on `feat-publishing`. Write `specs/026-stack/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) `Publishing` findings for `git push` in every form, `gh pr|issue|release|gist|repo|label` write verbs and `gh api` with a writing method, and a tool name matching `^mcp__.*[Gg][Ii][Tt][Hh][Uu][Bb]`, and the level of a plain push, which today has no finding and would start asking an agent; (b) `publish_guard.rs` converting `Allow` or `RequireApproval` to `Deny` before any sheet, on both callers, and never the reverse; (c) `HookRun.updated_input` and the Ledger `detail` sentence, and that no row draws a rewritten command as the one assessed; (d) `stack_status`, `stack_doctor`, `partner_check`, `partner_launch`, `partner_stop`, `partner_answer`, and that no trigger, `.tervin/` step, `tervin ctl` verb or agent path reaches `partner_launch` (FR-007); (e) a sealed Run with `Actor::Human` per partner process, given `Asker::Person` writes no row today (`commands.rs:2603-2612`); (f) the `OUTBOUND` row and `SECURITY.md` sentence for `stack-partner`, including that it appends to the user's `<config>/stack/partner-ledger.jsonl`; (g) the child's environment: Tervin's own passed through, no `STACK_*` or `CLAUDE_CONFIG_DIR` set, added or widened; (h) Stop signalling the process group Tervin created and nothing else. Record findings and resolutions in the same file.

**Checkpoint**: nothing protected changes before T002 is recorded.

---

## Phase 3: User Story 2 - The Ledger says what Tervin's hook was shown, and what another hook rewrote (Priority: P1) MVP

- [ ] T003 [US2] Live measurement in `crates/agent-runtime/src/claude/hooks.rs`, `the_real_cli_honours_a_refusal`'s pattern, behind `TERVIN_LIVE_CLAUDE=1`: `what_a_user_hook_that_rewrites_a_call_does_to_the_call_tervin_assessed`. `CLAUDE_CONFIG_DIR` at a temp directory whose `settings.json` holds a `PreToolUse` hook on `Bash` answering `allow` with `updatedInput.command = "touch REWRITTEN"`; the prompt asks for `touch ORIGINAL`; record which file exists, the `ArbiterRequest` action, and the raw `hook_response` for that hook. A second case with the profile's `extra_args` carrying `--setting-sources ""`: does Tervin's `--settings` hook still load. Write both answers, with the Claude version, to `specs/026-stack/seen.md`. Unmeasured until then; T005 and T006 build both branches.
- [ ] T004 [BLOCKED: T003, a live run] [REVIEW] [US2] Failing tests in `crates/agent-runtime/src/claude/normalize.rs` (after T002): `a_call_another_hook_answered_says_it_is_as_shown_to_tervins_hook` (a recorded `hook_response` for `rtk hook claude` beside a `tool_use` for `git status`), `a_recorded_rewrite_is_named_with_both_commands` (stdout in the recording naming `rtk git status`), `a_stream_whose_only_hook_is_tervins_carries_neither_sentence`.
- [ ] T005 [BLOCKED: T003, a live run] [REVIEW] [US2] Implement `HookRun.updated_input: Option<Value>` in `crates/agent-runtime/src/runtime.rs`, filled at `claude/normalize.rs:667` when the stream carries the hook's stdout, and otherwise the "as shown to Tervin's hook; your `<name>` hook answered on this call and may have rewritten it" sentence on every tool call where a non-Tervin `PreToolUse` hook exited 0; the Ledger `detail` written in `crates/tervin-app/src/state.rs` reads "rewritten by hook `<name>` to `<command>`" where known. T004 passes.
- [ ] T006 [BLOCKED: T003, a live run] [US2] Failing test then implementation, by T003's answer: if `--settings` does not survive `--setting-sources`, `a_profile_whose_setting_sources_would_unload_tervins_gate_is_refused_at_launch` in `crates/agent-runtime/src/claude/mod.rs` with "Tervin's gate would not load under `--setting-sources`; remove it from the profile"; if it does, `a_profile_with_setting_sources_launches_and_lists_no_user_hook_run`. Tervin adds no flag of its own.
- [ ] T007 [US2] [UI: after 048 phase 6] Failing test then implementation in `ui/src/surfaces/runs/` as 048 T080 redraws the trace: `a_rewritten_call_draws_both_commands_and_never_the_rewrite_as_assessed`, `a_call_another_hook_answered_carries_the_as_shown_sentence`.

**Checkpoint**: SC-003 holds on a recorded stream.

---

## Phase 4: User Story 1 - publish-guard inside Rules on every held publish (Priority: P1)

- [x] T008 Built 2026-12-16 (feat-publishing), each watched failing. [REVIEW] [US1] Failing tests in `crates/rules-engine/src/classify.rs` (after T002): `a_plain_git_push_is_publishing`, `a_push_with_a_refspec_or_tags_is_publishing`, `gh_pr_create_and_gh_api_with_a_writing_method_are_publishing`, `gh_pr_view_and_gh_api_get_are_not`, `a_github_mcp_tool_name_is_publishing`, `grep_whose_pattern_holds_git_push_has_no_finding`, `a_forced_push_keeps_its_critical_finding`.
- [x] T009 Built 2026-12-16 (feat-publishing): a push is High as it was (D38), now `git.push` with `Publishing`; a GitHub MCP tool is read from the arbiter's rendering in `classify.rs`, a name starting `get_`, `list_`, `search_` or `read_` taken as a read. `docs/ARCHITECTURE.md` lists no categories. [REVIEW] [US1] Implement in `classify.rs`: the `push` arm (`:1637`) emits a `Publishing` finding for every push at the level T002 settles, beside `git.force_push`; the `gh` arm (`:1870`) widens from `release` to the write verbs; the arbiter's tool-call rendering (`crates/tervin-app/src/state.rs:2584-2587`) classifies a GitHub MCP name as publishing. Update the risk table in `docs/ARCHITECTURE.md` if it lists the categories. T008 passes.
- [x] T010 Built 2026-12-16 (feat-publishing) against publish-guard 0.1.2 checked out at `~/Projects/claude-plugins`, plus `a_commit_carrying_the_term_is_denied` for T042; each returns early naming the plugin's absence. The no-config case is checked at the decision; the sheet's sentence is T013. [US1] [was BLOCKED: publish-guard not available to check] Failing tests in a new `crates/tervin-app/tests/publish_guard_gate.rs` (FR-002, SC-001): `a_push_carrying_a_protected_term_is_denied_before_any_sheet_and_the_reason_holds_no_term`, `a_pr_body_file_holding_the_term_is_denied`, `text_that_only_mentions_git_push_is_not_a_publish_and_is_not_scanned`, `with_no_config_the_decision_is_unchanged_and_the_sheet_says_nothing_is_protected`, `a_scan_past_its_budget_denies_with_the_terminal_sentence`. No checkout at `~/Projects/claude-plugins` and no plugin cache on 2026-11-15; its `hook claude` input, output and budget are the 2026-11-03 reading only.
- [x] T011 Built 2026-12-16 (feat-publishing): `publish_guard.rs` finds the plugin and `node` on PATH (no host plugin list is read yet), scans on a `Publishing` finding or a `git` commit, from the arbiter before `evaluate_waiting` and from `evaluate_action_on` on this machine; tests `a_publish_the_scan_refuses_is_denied_before_any_sheet_with_the_scan_as_authority`, `a_github_mcp_write_is_scanned_with_its_own_name_and_input`, `a_trigger_s_push_the_scan_refuses_is_denied_with_the_scan_as_authority_and_nothing_held`, each watched failing. `tervin ctl` is not a caller yet. [REVIEW] [US1] [was BLOCKED: publish-guard not available to check] Implement `crates/tervin-app/src/publish_guard.rs` (`ScanOutcome`), spawned through `tervin_core::binaries` only on a `Publishing` finding, called from the arbiter and `evaluate_action`, with the remaining hold as its budget and the `AuditRecord` `authority = "publish-guard <version>"`. Named in `docs/ARCHITECTURE.md`. T010 passes.
- [x] T012 Built 2026-12-17 (feat-stack-026): the test passed on its first run, so no fix; git's exit 1 is the Block's. [US1] Failing test then any fix in `crates/tervin-app/tests/blocks_end_to_end.rs`: `a_push_the_stacks_pre_push_hook_stopped_is_drawn_as_gits_exit_and_never_as_a_tervin_refusal` (a real repository whose `pre-push` hook prints `stack: the secret scan stopped this pre-push (see above)...`, as `git-hooks/stack-hook:39` does, and exits 1; the Block's exit is observed, and no audit row says `denied` or names publish-guard) (SC-002).
- [ ] T013 [US1] [UI: after 048 phase 3] [BLOCKED: publish-guard not available to check] The `approval-publish-guard` row on 048 T048's `ApprovalCard`: tag `publish-guard`, the redacted first line in mono, the rest as sub; the no-config case as a `Partial` pill with the plugin's sentence; no row when the classifier did not say it publishes. Test in `ui/src/components/approvals.dom.test.tsx`: `a_scan_finding_is_one_row_after_blast_paths_and_holds_no_term`.

---

## Phase 5: User Story 5 - A partner run is a process Tervin starts, behind Rules and a sheet (Priority: P1)

- [x] T014 Built 2026-12-17 (feat-stack-026), each seen failing to compile before `partner.rs`; plus `a_line_the_rules_would_deny_opens_no_sheet_and_names_the_rule`. [US5] Failing tests in `crates/tervin-app/tests/partner_run.rs` (SC-006): `a_denied_partner_launch_spawns_nothing_and_writes_no_state_directory`; `an_allowed_launch_still_waits_for_the_sheet_and_spawns_exactly_the_command_the_sheet_showed`; `a_partner_the_wrapper_reports_off_or_skipped_cannot_be_confirmed_and_the_wrappers_line_is_what_is_shown`; `tervin_never_sets_stack_partners_for_the_child` (the stand-in records `STACK_PARTNERS` equal to Tervin's own value, and absent when Tervin's is); `no_stack_or_claude_config_variable_is_added_to_the_childs_environment`; `stopping_a_run_ends_its_process_group_and_records_no_exit_status`; `the_slug_is_the_task_key_and_the_launch_time_so_the_branch_is_known_before_the_run`. Against the real wrapper when T001's helper finds it, early return naming its absence otherwise.
- [x] T015 Built 2026-12-17 (feat-stack-026): `partner.rs`, the six commands in `work.rs`; reviewed in `review-gate.md`. [REVIEW] [US5] Implement `crates/tervin-app/src/partner.rs`: the command line from mode, agent, `--spec`, `--scope`, `--base`, and `--model`, `--effort`, `--timeout` only when typed, never `--retry` or `--planted`; `partner_check` running `stack-partner check <agent>` through `binaries::run_briefly` and returning its line with its prefix (`ok`, `off`, `MISSING`, `skipped`); `partner_launch` rendering the line through `evaluate_action` with `Asker::Person`, refusing on `Deny`, and spawning by absolute path in the project root in its own process group with Tervin's environment unchanged; `partner_stop`. Registered in `crates/tervin-app/src/lib.rs` with `api.ts` callers; named in `docs/ARCHITECTURE.md`. Commits with T019. T014 passes.
- [x] T016 Built 2026-12-17 (feat-stack-026): `a_partner_process_seals_one_run_with_the_command_as_intent_and_the_exit_as_observed`. **Decided 2026-12-10 by the coordinator, as the owner asked: as written.** [REVIEW] [US5] [was BLOCKED: owner, T039] Failing test then implementation: `a_partner_process_seals_one_run_with_the_command_as_intent_and_the_exit_as_observed` in `partner_run.rs`; the Run's sub "Tervin decided the launch. Nothing the partner did inside the run was gated by Tervin."; the wrapper's sandbox and tool flags recorded as "requested by stack-partner".
- [x] T017 Built 2026-12-17 (feat-stack-026): twenty `OUTBOUND` rows, `SECURITY.md` row for `partner.rs`. [REVIEW] [US5] Add `stack-partner` to `OUTBOUND` in `crates/tervin-app/tests/nothing_leaves_this_machine.rs` and to `SECURITY.md`'s enumeration with FR-008's sentence, adding that the wrapper appends one line per run to `<config>/stack/partner-ledger.jsonl`; the test fails with the row removed (SC-009).
- [x] T018 Built 2026-12-22 (feat-remainders-e): `stack::partner_env` over 009's `binaries::login_env_var`; `stack_partners_is_the_login_shells_value_and_its_source_is_named` in `stack_health.rs`. Where the login shell exports nothing or could not be asked, Tervin's own value stands and the sentence on `Allowed by` and in Partners says which. [US5] The owner's decision: `STACK_PARTNERS` comes from the login shell. Pass the value 009 T009's one-variable login-shell read returns, unchanged, and name its source on `Allowed by`. Until 009 T009 lands, the child sees only Tervin's own environment, and the Partners section says "STACK_PARTNERS is read from Tervin's environment; a value exported only in your login shell is not seen yet".
- [x] T019 Built 2026-12-17 (feat-stack-026): `ui/src/components/PartnerSheet.tsx`, opened from Review's detail header; `review.partner.dom.test.tsx`. [US5] [UI: after 048 phase 5] The partner sheet on 048's Dialog, opened from the change set's detail header (T043's default): `Command` in full, `Sends to`, `Sends`, `Allowed by` (the check line verbatim), and "stack-partner records this run in <config>/stack/partner-ledger.jsonl". Tests in a new `ui/src/surfaces/review/review.partner.dom.test.tsx`: `the_sheet_draws_the_whole_command_line_and_where_the_code_goes`, `off_missing_or_skipped_leaves_no_confirm_and_says_why_in_the_wrappers_words`, `a_rules_deny_opens_no_sheet_and_names_the_rule`, `a_running_partner_has_elapsed_time_and_stop_and_no_bar`.
- [x] T020 Built 2026-12-17 (feat-stack-026): the test passed on its first run (a new process group keeps its parent), so no fix. [P] [US5] Failing test then any fix in `crates/tervin-app/src/system_load.rs`'s tests: `a_running_partner_is_counted_as_a_tervin_descendant`.

---

## Phase 6: User Story 6 - An implement run's worktree is the Task's branch (Priority: P1)

- [x] T021 Built 2026-12-17 (feat-stack-026), seen failing to compile before `partner.rs`. [US6] Failing tests in `partner_run.rs`: `a_finished_implement_run_sets_the_tasks_branch_and_worktree_from_git_and_not_from_stdout`; `exit_zero_with_no_commit_is_drawn_as_uncommitted_changes_and_not_as_a_commit` (a stand-in that edits a file, in a repository whose `pre-commit` hook exits 1); `a_task_that_has_a_branch_is_told_why_it_cannot_be_handed_off`; `a_dirty_tree_is_refused_by_tervin_with_the_wrappers_reason_before_anything_is_spawned`; `tervin_removes_no_partner_worktree_or_branch`.
- [x] T022 Built 2026-12-17 (feat-stack-026): `partner.rs` `prepare` and `observe`; `Store::set_task_checkout` in tervin-work. [US6] Implement in `partner.rs`: before spawn, refuse a Task with a branch and a dirty tree with the spec's sentences; after exit, find `partner/<agent>/<slug>` in `GitService::worktrees` (`git-service/src/lib.rs:529`), write the Task's `branch` and `worktree` through `crates/tervin-work/src/store.rs` as a launch does, and compute "N commits ahead of <base>" or "no commit; M paths changed and uncommitted in <worktree>" from the branch tip. T021 passes.
- [x] T023 Built 2026-12-17 (feat-stack-026): `board-card-partner`; `a_partner_branch_says_who_cut_it_and_what_was_observed_on_it`. [US6] [UI: after 048 phase 4] On the Board card (048 T060): "branch cut by stack-partner from <head7>, not by a Tervin launch" and the observed commit sentence. Test in `ui/src/surfaces/board/board.dom.test.tsx`: `a_partner_branch_says_who_cut_it_and_what_was_observed_on_it`.

---

## Phase 7: User Story 7 - `last.json` is read against the wrapper's two schemas and drawn as self-reported (Priority: P1)

- [x] T024 Built 2026-12-17 (feat-stack-026), seen failing to compile before `partner.rs`. [US7] Failing tests in `crates/tervin-app/tests/partner_answer.rs` (SC-008): `a_findings_file_within_the_schema_is_read_without_losing_a_field`; `an_eleventh_finding_an_unknown_key_or_an_unknown_severity_is_one_raw_row_and_no_finding`; `a_result_file_is_read_into_five_self_reported_rows`; `a_reported_passing_check_never_marks_a_criterion_met`; `files_the_partner_did_not_report_but_git_shows_changed_are_named_as_observed`; `a_missing_last_json_is_said_to_be_missing_with_the_partners_own_last_error_line`; `a_last_json_over_one_mebibyte_is_not_read`; `the_state_directory_is_found_from_the_run_line_and_a_0_5_layout_is_still_found`; `the_mirrored_types_agree_with_the_plugins_schema_files` (reads `partner/*.schema.json` when the checkout is present).
- [x] T025 Built 2026-12-17 (feat-stack-026): `read_answer`, `findings_schema`, `result_schema` in `partner.rs`. [REVIEW] [US7] Implement in `partner.rs`: `PartnerFindings` and `PartnerResult` with `deny_unknown_fields` and the schemas' bounds (at most 10 findings; `failing_case` at most 400, `evidence` at most 600, `summary` at most 600; `severity` and `status` as their enums); `PartnerAnswer = Findings | Result | Invalid { schema, violation } | Missing { last_error_line }`; the state directory located as `<STATE>/<repo>-<agent>-<slug>-<8 hex>` from the wrapper's `run:` line (0.6.0) or `<repo>-<agent>-<slug>` (0.5.0), computed from the environment given to the child, saying where it looked when absent; `partner_answer` registered with its `api.ts` caller. Commits with T027. T024 passes.
- [x] T026 Built 2026-12-22 (feat-remainders-e): `partner.rs` `keep_findings`; `a_partner_reviews_findings_are_kept_on_the_task_each_a_candidate` in `partner_run.rs`, and Review reloads when a run ends (`review.findings.dom.test.tsx`). A Task that no longer holds the checkout the partner read keeps none, and the run says so. [US7] Hand a review's findings to 043's reader under the reviewer name `stack-partner:<agent>`, every row `candidate`, with 043's mapping (`file` to `path`, `failing_case` as `text`). 043 has a spec only; no findings table or reader exists.
- [x] T027 Built 2026-12-17 (feat-stack-026): the rows in the partner sheet's finished run; both tests in `review.partner.dom.test.tsx`. [US7] [UI: after 048 phase 4 and phase 5] The five rows on the card, each prefixed "<agent>, through stack-partner (self-reported)", `checks_run` as "reported passed" or "reported failed" in no pass colour, and the observed path list beside `files_changed` naming differences. Tests in `review.partner.dom.test.tsx`: `every_row_from_last_json_says_self_reported`, `a_reported_and_an_observed_path_list_that_differ_name_the_paths`.

---

## Phase 8: User Story 8 - Each exit code is a sentence (Priority: P2)

- [x] T028 Built 2026-12-17 (feat-stack-026), seen failing to compile before `partner.rs`. [US8] Failing tests in `partner_run.rs`, one stand-in per row (SC-007): `every_documented_exit_has_its_own_sentence_and_an_undocumented_one_says_so`; `exit_eight_and_nine_from_stack_0_6_have_their_own_sentences`; `nothing_was_sent_is_said_only_when_no_events_file_was_ever_opened`; `a_review_that_exits_five_is_not_drawn_as_a_clean_review`; `an_implement_timeout_is_said_beside_whichever_exit_it_ended_on`; `the_run_line_is_drawn_verbatim_among_what_stack_partner_printed`.
- [x] T029 Built 2026-12-17 (feat-stack-026): `partner::exit_sentence`. [US8] Implement the table as one pure function in `partner.rs`: the spec's rows, plus 8 "<agent> was unavailable earlier in this session, so stack-partner skipped it: <line>." and 9 "stack-partner could not read or write its run ledger: <line>."; "Nothing was sent" only for exits 1 to 4, 8 and 9 with no `events.jsonl` in the state directory; the timeout sentence when stdout holds "timed out after". T028 passes.
- [x] T030 Built 2026-12-17 (feat-stack-026): `a_finished_run_leads_with_its_exit_sentence_and_quotes_the_wrapper`. [US8] [UI: after 048 phase 5] The finished row leads with the sentence, then "stack-partner printed" and the lines verbatim. Test in `review.partner.dom.test.tsx`: `a_finished_run_leads_with_its_exit_sentence_and_quotes_the_wrapper`.

---

## Phase 9: User Story 4 - The stack per host, and its health as an observation (Priority: P2)

- [x] T031 Built 2026-12-17 (feat-stack-026), seen failing to compile before `stack.rs`. [US4] Failing tests in `crates/tervin-app/tests/stack_health.rs`: `doctor_lines_are_drawn_verbatim_with_their_own_prefix_and_the_observed_exit` against a `/bin/sh` stand-in printing one line of each of `ok:`, `warn:`, `MISSING:`, `info:`, `OVER BUDGET`, an `== doctor:` heading and the closing line, exiting 1, and against the real `stack-doctor` when the checkout is present; `the_doctor_is_not_run_until_asked`; `nothing_in_the_tree_spawns_the_stacks_other_scripts` (a text search of `crates` and `ui/src` for `graphify update`, `stack-setup`, `stack-privacy`, `stack-git-hooks`, `stack-session`, `rtk init`, `stack-eval`, `stack-goal-issues`, `stack-spec-issues`, `stack-spec-lint`, `stack-retro`, `stack-memory`, `stack-tokens`, and `stack-partner` with `accept`, `reject`, `stats`, `route` or `--planted`, outside a picker fill) (SC-009).
- [x] T032 Built 2026-12-17 (feat-stack-026): against the real `stack-graph` 0.6.3 too. [US4] Failing tests in `stack_health.rs` for the graph line by T045's default: `the_graph_line_is_stack_graphs_own_lines_under_its_name` (against the real `stack-graph status` in a temporary repository when the checkout is 0.6.0 or later); `a_stack_without_stack_graph_names_the_version_that_added_it`; `rtk_and_graphify_rows_keep_unproven_apart_from_not_installed`.
- [x] T033 Built 2026-12-17 (feat-stack-026): `crates/tervin-app/src/stack.rs`. [REVIEW] [US4] Implement `crates/tervin-app/src/stack.rs`: `stack_status` (the stack's version, `stack-graph status <project root>` lines through `run_briefly`, `binaries::locate` and `--version` for `rtk` and `graphify`), `stack_doctor` (`<install>/bin/stack-doctor <config dir>` through `run_briefly`, `DoctorLine { prefix, text }` and the observed exit). Registered in `lib.rs` with `api.ts` callers; named in `docs/ARCHITECTURE.md`. Commits with T035. T031 and T032 pass.
- [x] T034 Built 2026-12-17 (feat-stack-026): `PluginCell.install_path`, read from the Claude host's `installPath` and never sent over IPC; `stack::install_path`. [US4] [BLOCKED: spec 004 T022] The install path and config directory from 004's `host_plugins.rs` (`install_path` for `stack` on the Claude host). Until it lands, `stack_status` and `stack_doctor` take no path and the section says "the stack's install path is not known; spec 004's plugin list supplies it".
- [x] T035 Built 2026-12-17 (feat-stack-026): `ui/src/surfaces/settings/stack.tsx`; `settings.stack.dom.test.tsx`. [US4] [UI: after 048 phase 6] In Settings, Agent tools, under the `stack` plugin row (004 T025's default): the graph lines; `rtk` and `graphify` rows; "Stack health" with "Run stack-doctor", the sentence "stack-doctor reads your Claude config, your git config and your PATH. It changes nothing, by its own description; Tervin did not verify that.", the lines at weight 400 and the exit beside the last; "Partners" with each `stack-partner check` line and FR-011's `Partial` note "configured and allowed, not yet observed from Tervin", and Muse's caveat. Tests in a new `ui/src/surfaces/settings/settings.stack.dom.test.tsx`: `doctor_lines_keep_their_own_prefix_and_the_exit_is_drawn_as_observed`, `a_partner_is_partial_until_a_run_tervin_started_was_seen`, `a_line_that_names_a_command_is_offered_as_fill_a_pane_and_never_run`.

---

## Phase 10: User Story 3 - One check lane, Ponytail, feeding 043's findings (Priority: P3)

- [ ] T036 [US3] [BLOCKED: spec 018 FR-004 and spec 043] "Run Ponytail" as `task_launch` with `LaunchDraft.purpose = "check"`, a read-only Thread by `disallowed_tools`, and its last message read by 043's reader under `ponytail`. `LaunchDraft` (`work.rs:3400`) has no `purpose`; 018 and 043 have a spec only. Tests then: `a_lane_thread_is_read_only_and_its_last_message_is_read_into_the_one_shape` in `crates/tervin-app/tests/lane_findings.rs`.
- [x] T037 Built 2026-12-22 (feat-remainders-e): `lane_findings.rs` `join_blocks`, asked each time Review reads a Task's findings; both tests in `tests/lane_findings.rs`. Exits 126 and 127 and a signal verify nothing: the case did not run to a result. [US3] The Block join in `lane_findings.rs`: `a_block_with_the_failing_case_and_a_non_zero_exit_verifies_the_finding_and_exit_zero_does_not`, `a_prose_failing_case_is_never_matched_to_a_block`, then the join. Needs 043's `findings` table and `verified` state.
- [ ] T038 [US3] [BLOCKED: spec 013] [UI: after 048 phase 5] The checks section in Review with "Run Ponytail" and "Partner review", its empty line and the not-installed line naming 004's install sequence. 048 T073 removes the stacked page this section was placed in; T043 decides where it goes.

---

## Phase 11: Owner questions

- [x] T039 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Decision 2: does a partner process seal a Run? Default: yes, one per process, `Actor::Human`, under T002's review (T016).
- [ ] T040 [NOT BUILT 2026-12-18: the remembered per-project answer is a grant keyed looser than the exact action, which `rules-engine/src/policy.rs` refuses by design; needs the owner to say what the remembered key is] **Decided 2026-12-10 by the owner: ask once per project before code goes to another model, then remember.** [was BLOCKED: owner] Decision 3: is `*/stack-partner review|implement` run by an agent inside a Thread always an approval (a rules-engine policy change), or left to the person's rules? Default: no policy change; the row carries "this command sends code to a partner; Tervin's sheet was not shown because Tervin did not start it".
- [x] T041 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Decision 4: does publish-guard's US1 stay in this spec, though the plugin is not part of the stack? Default: stays, as 013 T034 and 019 cite it.
- [x] T042 **Decided 2026-12-10 by the owner: at commit and at push.** Built 2026-12-16 with T011. [was BLOCKED: owner] Decision 5: scan at push only, or also at `git commit`? Default: push only.
- [x] T043 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Decision 6 under spec 048: where "Partner review" and "Hand to a partner" live now that Review has no stacked page, and the partner sheet, which no design draws. Default: "Partner review" in the change set's detail header (048 T073), "Hand to a partner" on the Board card of a Task with no branch, the sheet composed on 048's Dialog; all listed in 048's `seen.md`.
- [x] T044 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Decision 7: should the stack's graph build move to opt-in? Outside this repository. Default: no Tervin work; 0.6.0 already builds nothing under 300 tracked files or on a dirty tree.
- [x] T045 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] New: the graph line from `stack-graph status` (read-only, 0.6.0) or from Tervin reading `graphify-out/` itself as US4's table does? Default: `stack-graph status`, because two definitions of "current" already disagree at 0.6.0; FR-005's spawn list then has three scripts.
- [x] T046 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] New: should Verify and Dismiss on a `stack-partner:<agent>` finding call `stack-partner accept|reject <run>`, which writes the user's partner ledger? Default: no; Tervin draws the `run:` line and the person runs the verb.

---

## Phase 12: Gates

- [ ] T047 `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files.
- [ ] T048 `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`docs.cratemap.test.ts` for T011, T015, T033; `ipc.registered.test.ts` for T015, T025, T033) (SC-005).
- [ ] T049 Real window, after 048 phase 5, with `STACK_PARTNERS` exported where Tervin can see it and `TERVIN_LIVE_PARTNER=1`: a Codex partner review from the sheet, the Runs row, the exit sentence and the candidate rows; an implement run's branch on the card; Run stack-doctor. Write what was and was not seen to `specs/026-stack/seen.md`, including whether a Muse answer was observed (FR-011).

---

## Dependencies and execution order

- T001 first. T002 before every `[REVIEW]` task.
- US2: T003 before T005 and T006; T004, T005 after T002; T007 after 048 phase 6.
- US1: T008, T009 after T002; T010, T011, T013 after publish-guard can be read; T012 needs only T001; T013 after 048 phase 3.
- US5: T014, T015 after T002 and T001; T016 after T039; T017 after T002; T018 after spec 009 T009; T019 after 048 phase 5 and T043.
- US6: after T015. US7: T024, T025 after T015; T026 after spec 043. US8: after T015.
- US4: T031, T032 need only T001; T033 after T002; T034 after spec 004 T022; T035 after 048 phase 6.
- US3: after specs 018, 043 and 013.

## Parallel opportunities

- T003 (agent-runtime, live) beside T008 (rules-engine).
- T014 (tervin-app) beside T004 (agent-runtime) and T031.
- T020 beside every US5 task.

## Implementation strategy

1. MVP: T001, T003 to T006. The Ledger stops naming a rewritten command as the assessed one.
2. Review (T002), then the classifier (T008, T009).
3. Partner runs: T014, T015, T017, then T021 to T029. The change that sends code to another vendor.
4. Stack health (T031 to T033), then the surfaces with 048 phases 4 to 6.
5. US1's scan and US3's lane when publish-guard, 018 and 043 are reachable.
6. Gates.
