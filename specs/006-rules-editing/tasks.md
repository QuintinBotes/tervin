# Tasks: Tervin Rules edited from the window

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first.

**Gate**: this spec is almost entirely protected. T002 writes `review-gate.md` and runs the
adversarial review (read-only Codex, `codex exec --sandbox read-only`, allowed by the owner on
2026-11-14). Every `[REVIEW]` task waits for that review and for its findings to be resolved in the
same file. Only T001, T017 and T018 (a test harness and a parser that puts nothing in force) and the
documents may proceed before it.

**IPC rule**: a new or reshaped command lands in the same commit as its first `invoke()` caller in
`ui/src` (`ipc.registered.test.ts`, `exports.reachable.test.ts`), so the host halves of US1 and US2
land with their `[UI: after 048 phase 6]` tasks. The host work is written and tested first on a
branch, and committed with the UI.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [x] T001 Create `crates/tervin-app/tests/rules_edited_from_the_window.rs` with a fixture that builds a real `AppState` under a redirected `HOME` (the `approval_decision_path.rs` shape), a helper that rebuilds a second `AppState` on the same `HOME`, and a helper reading `recent_audit` rows in order. Zero tests; compiles. [Built 2026-12-10, plan.md "The 2026-12-10 build"]

## Phase 2: Foundational

- [x] T002 Write `specs/006-rules-editing/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) `PolicyRule.source: RuleSource { user, built_in, project }` with `#[serde(default)]` to `user`, and why a window-sent `RuleDraft` can never carry an id or a source; (b) persistence under `kv` `rules.user`, read after `default_rules()`, defaults never stored, a stored value that does not parse leaving the defaults in force and the error reported; (c) audit phases `rule_added`, `rule_removed`, `rule_disabled`, `rule_enabled`, each written before the engine or the store moves, with the rule's JSON in `detail`, and a failed audit write refusing the change; (d) `rules_add(RuleDraft) -> PolicyRule`, `rules_remove -> Result<bool>` refusing `built_in` and `project`, `rules_set_enabled`, `rules_preview(command, cwd, draft)`; (e) `RulesEngine::preview` as `evaluate_with` without the pending insert, under the same `Answering`, and `evaluate` rewritten over it; (f) the `Critical` override (an allow rule covering a `Critical` line does not decide it; the request names the rule); (g) `AddRule` from `rules_resolve` audited as `rule_added`, and still refused on a `once_only` request; (h) `.tervin/policy.yaml`: deny and ask only, ids `project:policy.yaml#<n>`, in force exactly while consent is `given` for the current digest, out of force at the moments `reload_project_triggers` names; (i) the order of an add against an in-flight `evaluate` (the rule applies to requests evaluated after the row is written). Record findings and resolutions in the same file. Stop if a finding needs an architectural change. **Written as plan.md's "The 2026-11-19 build" (revisions 1 to 3) rather than a `review-gate.md`, and run three rounds (`reviews/user-rules-round1.md` to `round3.md`, briefs `docs/superpowers/plans/2026-11-19-006-review-brief-user-rules*.txt`). All three NO-GO; round 3 held questions 1, 2 and 5 (tighten only, audit order, `AddRule` deleted). Only the deletion and two wording fixes ship; the deny-rule editor was built and taken out (`c19d2f30`) because no round returned GO for it (plan.md "After round 3"). US3 was not put to review (plan.md, US3 section).**

**Checkpoint**: the review is on record; nothing in force has changed.

---

## Phase 3: User Story 1 - Add a rule that denies, and keep it (Priority: P1) MVP

- [x] T003 [REVIEW] [US1] Failing unit tests in `crates/rules-engine/src/policy.rs`: `a_rule_stored_without_a_source_reads_back_as_the_users`, `every_default_rule_is_built_in`, `a_built_in_rule_can_be_disabled_and_enabled_and_not_removed`. [Built 2026-12-10, plan.md "The 2026-12-10 build"]
- [x] T004 [REVIEW] [US1] Implement `RuleSource` on `PolicyRule` and the built-in tag on `default_rules()` in `crates/rules-engine/src/policy.rs`; mirror the type in `ui/src/lib/api.ts`, and type `PolicyRule.pattern` there as the four tagged `match` variants instead of `Record<string, unknown>`. T003 passes. [Built 2026-12-10, plan.md "The 2026-12-10 build"]
- [x] T005 [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/rules_edited_from_the_window.rs`: `a_deny_rule_added_from_the_window_refuses_the_command_with_its_reason` (`deny`, `prefix "rm -rf"`; `evaluate_action` as `Asker::Step` for `rm -rf ui-dist` is `Deny` with the rule's reason); `the_rule_is_audited_before_it_decides_anything` (`rule_added` precedes `requested` and `decided/denied`); `a_restart_lists_each_user_rule_once_and_each_default_once`; `removing_a_rule_audits_it_with_its_json_before_the_engine_drops_it`; `an_empty_name_is_refused_and_nothing_is_stored`; `a_regex_that_does_not_compile_is_refused_with_the_regex_crates_message`; `a_built_in_rule_cannot_be_removed`; `disabling_a_built_in_rule_is_audited_and_survives_a_restart`; `a_failed_audit_write_refuses_the_change_and_the_engine_is_unchanged`; `two_rules_with_one_id_are_refused_before_anything_is_written`; `a_stored_set_that_does_not_parse_is_reported_and_the_defaults_stay_in_force`. [Built 2026-12-10, plan.md "The 2026-12-10 build"]
- [x] T006 [REVIEW] [US1] Implement in `crates/tervin-app/src/commands.rs` and `crates/tervin-app/src/state.rs`: `RuleDraft { name, pattern, effect, reason }`; `rules_add` validates, assigns the id with `PolicyRule::new`, writes the audit row, persists `rules.user`, then adds to the engine; `rules_remove` returns `Result<bool>` and refuses `built_in` with `built_in_rule` and `project` with the project-mark refusal; `rules_set_enabled` for the defaults, persisted as the set of disabled built-in ids; `AppState::new` reads `rules.user` after `default_rules()` (the `read_triggers` shape). Register `rules_set_enabled` in `lib.rs`. T005 passes. Committed with T010. [Built 2026-12-10, plan.md "The 2026-12-10 build"]
- [x] T007 [REVIEW] [US1] Failing tests in the same file, against the real thing: `a_rule_added_through_the_window_refuses_a_line_sent_by_ctl_with_submit` (a real PTY; `tervin ctl send-text --submit "rm -rf ui-dist"`; the scrollback never holds the line; audit rows `rule_added`, `requested`, `decided/denied` in that order) (SC-001); `a_claude_code_request_matching_a_user_deny_rule_is_denied_with_its_reason_and_ledgered_enforced_deny` (through the arbiter's `decide` in `state.rs` with `tool_name: "Bash"`; the reason is the rule's; the Ledger row's gate is `enforced_deny`). These must pass with T006 alone; if either fails, the fault is in T006. [Built 2026-12-10, plan.md "The 2026-12-10 build"]
- [x] T008 [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/rules_edited_from_the_window.rs`: `a_rule_kept_from_the_approval_sheet_is_audited_like_one_typed` (`rules_resolve` with `ApprovalOutcome::AddRule`); `a_once_only_request_still_refuses_to_add_a_rule`. Implement in `crates/tervin-app/src/commands.rs`: the `AddRule` path writes `rule_added` with `authority` `touch_id` where Touch ID answered, persists the rule to `rules.user`, then lets `resolve` add it (FR-010). Today a rule kept from the sheet also lives only until the process exits; this fixes that too. **Answered by deletion (plan.md, Narrowed; round 3 question 5 holds), `f3a2cd2d`: `ApprovalOutcome::AddRule` is gone, so no rule is kept from a sheet unaudited. Tests: `an_answer_naming_a_rule_is_not_an_answer_this_engine_reads`, `a_once_only_request_cannot_be_approved_for_longer_or_edited`; `approval_decision_path.rs` loses its `AddRule` Touch ID test with the variant.**
- [x] T009 [US1] [UI: after 048 phase 6] Failing tests in a new `ui/src/surfaces/settings/settings.rules.dom.test.tsx`: `the_table_lists_each_rule_with_its_pattern_effect_and_whose_it_is` (`built in`, `yours`, `this project`); `add_rule_sends_a_draft_with_no_id_and_no_source`; `a_refusal_names_the_field_and_shows_the_hosts_words`; `a_built_in_rule_offers_disable_and_not_remove`; `remove_asks_nothing_and_the_row_leaves_only_after_the_host_answers`; `changing_a_rules_effect_with_its_select_is_a_remove_and_an_add_in_one_audited_change_or_is_not_offered` (see T031). [Built 2026-12-10, plan.md "The 2026-12-10 build"]
- [x] T010 [US1] [UI: after 048 phase 6] Implement in Settings' Approvals section (048 T087, resolving 048 T088's "Add rule" and per-rule Select): the add form (name, pattern kind and text, effect, reason), Remove, and Disable or Enable on built-in rules, calling `rulesAdd`, `rulesRemove` and `rulesSetEnabled` in `ui/src/lib/api.ts`. Drop `rules_add` and `rules_remove` from `UNWIRED` in `ui/src/lib/ipc.registered.test.ts` (FR-009, SC-002). Commit with T004 and T006. T009 passes. [Built 2026-12-10, plan.md "The 2026-12-10 build"]

**Checkpoint**: a rule typed in the window is in force, audited first, and kept. (2026-11-19: not reached. The deny-rule editor was built after round 3 and taken out, `c19d2f30`, because no round returned GO for it.)

---

## Phase 4: User Story 2 - Try a command before saving (Priority: P2)

- [x] T011 Built 2026-12-14 (feat-rules-trial): `a_preview_leaves_no_request_pending_and_names_the_ask_rule`, `preview_and_evaluate_agree_on_every_line_the_policy_tests_name`, `a_project_rule_speaks_only_inside_its_root_and_an_unplaced_allow_never`. FR-006 is built: an allow rule never decides a line Tervin rates critical (`a_project_allow_decides_only_when_vouched_for_and_never_a_critical_line`). Was: DEFERRED: with US2 at review round 3 (findings 4 and 5: preview and evaluation normalise `cwd` differently; Settings could show an old answer under a new line). `an_allow_rule_never_decides_a_critical_line_and_the_request_names_it` (FR-006) is deferred because no route adds an allow rule (plan.md, Narrowed). Task as written: [REVIEW] [US2] Failing unit tests in `crates/rules-engine/src/policy.rs`: `a_preview_leaves_no_request_pending_and_no_row_behind` (preview `rm -rf /` with a draft `allow` rule `prefix "rm -rf /"`; the answer is `ask`, names the draft as overridden; `pending_requests()` is empty); `preview_and_evaluate_agree_on_every_line_the_policy_tests_name` (one table test over the lines this module's tests already use); `an_allow_rule_never_decides_a_critical_line_and_the_request_names_it` (FR-006, in `evaluate` as well as `preview`); `a_preview_under_human_once_answers_as_evaluate_would_under_it`. `allow_rules_suppress_prompts_for_known_safe_actions` and `default_rules_cover_the_always_confirm_list` keep passing unchanged.
- [x] T012 Built 2026-12-14 (feat-rules-trial): `RulesEngine::preview`, `decide` shared, nothing held without `before_held`. Was: DEFERRED: with T011. The engine change was written and reviewed (round 3 question 3 held for the engine half) and taken out, so no engine code is kept for a surface that is not drawn. Task as written: [REVIEW] [US2] Implement `RulesEngine::preview(action, kind, ctx, answering, extra: Option<&PolicyRule>)` in `crates/rules-engine/src/policy.rs` as `evaluate_with` without the pending insert, and rewrite `evaluate_with` over it so the two cannot drift; the `Critical` override in the allow-rule step. T011 passes.
- [x] T013 Built 2026-12-14 (feat-rules-trial): `trying_a_line_leaves_no_request_no_row_and_names_the_rule`; no draft is previewed. Was: DEFERRED: with T011. Task as written: [REVIEW] [US2] Failing tests in `crates/tervin-app/tests/rules_edited_from_the_window.rs`: `rules_preview_leaves_the_audit_unchanged` (SC-004); `a_draft_deny_on_curl_answers_deny_with_the_drafts_reason_and_the_lines_sentence`; `git_status_with_no_draft_is_allowed_with_the_classifiers_reason_and_explains_sentence`; `a_line_explain_has_no_sentence_for_answers_none_and_draws_nothing`; `an_alias_that_changed_the_line_is_reported_as_the_expansion`.
- [x] T014 Built 2026-12-14 (feat-rules-trial): `rules_preview(command, cwd)` and `commands::preview_line`, also served as `tervin ctl try-command`; `cwd` from `line_cwd`, shared with `rules_evaluate` (round 3 finding 4). Was: DEFERRED: with T011 (round 3 finding 4). Task as written: [REVIEW] [US2] Implement `rules_preview(command, cwd, draft: Option<RuleDraft>) -> RulePreview { decision, reason, matched_rule, risk, sentence, expansion }` in `crates/tervin-app/src/commands.rs` (alias expansion, `classify::inspect`, `explain`, `RulesEngine::preview`), registered in `lib.rs`, `rulesPreview` in `api.ts`. Committed with T016. T013 passes.
- [x] T015 Built 2026-12-14 (feat-rules-trial): `trying_a_command_shows_ask_the_reason_and_the_rule_and_says_nothing_ran`, `an_answer_is_never_drawn_under_another_line` (round 3 finding 5). Was: DEFERRED: with T011 (round 3 finding 5). Task as written: [US2] [UI: after 048 phase 6] Failing tests in `settings.rules.dom.test.tsx`: `trying_a_command_shows_allow_ask_or_deny_the_reason_the_rule_the_risk_and_the_sentence`, `no_sentence_is_drawn_where_explain_has_none`, `the_field_says_nothing_ran`, `trying_a_command_with_a_draft_open_previews_the_draft_too`.
- [x] T016 Built 2026-12-14 (feat-rules-trial): `TryCommand` under Your rules. Was: DEFERRED: with T011. Task as written: [US2] [UI: after 048 phase 6] Implement the "Try a command" field below the rules table in the Approvals section. T015 passes.

---

## Phase 5: User Story 3 - Rules a repository ships (Priority: P2)

- [x] T017 Built 2026-12-14 (feat-rules-trial), changed by the owner: denies and asks apply unapproved, allows need the person's approval of the bytes, every rule scoped to its project. `a_policy_file_is_read_whole_for_its_digest_and_never_listed`, `project_rules::tests::a_file_is_read_whole_or_refused_whole`. Was: DEFERRED: with US3: the engine holds one rule set per process while the window's project follows the focused pane, so a project's rules would be in force for every agent while it is focused and for none of its own otherwise; scoping a rule to a place is an engine change with its own plan and review (plan.md, US3 section). A parser with nothing to put in force was not built ahead of it. Task as written: [P] [US3] Failing tests in `crates/block-engine/src/workspace_dir.rs`: `a_policy_file_is_listed_as_its_own_member_and_folds_into_the_digest`, `a_policy_file_with_an_allow_rule_is_a_problem_and_yields_no_rule`, `a_policy_file_past_sixty_four_rules_is_refused_whole`, `a_policy_rule_with_an_unknown_match_kind_is_a_problem_naming_it`, `a_regex_that_does_not_compile_is_a_problem_with_the_regex_crates_message`, `project_rule_ids_are_the_file_and_the_position`. `no_route_here_writes_or_runs_anything` keeps passing.
- [x] T018 Built 2026-12-14 (feat-rules-trial): `Member::Policy`, read whole like the Dockerfile and not listed or in the directory digest; parsed in `tervin-app/src/project_rules.rs`. CLAUDE.md not edited (owner). Was: DEFERRED: with T017. Task as written: [US3] Implement `Member::Policy` at `.tervin/policy.yaml` (Q1's default) in `crates/block-engine/src/workspace_dir.rs` with `serde_norway` under `workflow.rs`'s bounds; `MAX_FILE_RULES = 64` with its reason (one screen of rows is what a person can be shown). Name it in `docs/ARCHITECTURE.md`'s `.tervin/` section and `CLAUDE.md`'s `.tervin/` sentence in the same commit. Parsing puts nothing in force. T017 passes.
- [x] T019 Built 2026-12-14 (feat-rules-trial): `a_project_file_adds_its_denies_at_once_and_its_allows_only_for_the_bytes_approved`. Was: DEFERRED: with T017. Task as written: [REVIEW] [US3] Failing tests in `crates/tervin-app/tests/rules_edited_from_the_window.rs`: `a_cloned_policy_file_tightens_only_and_only_after_consent` (before consent `rm -rf build` is classified alone; after `workspace_dir_consent` with the listing's digest the file's deny rule refuses it; rewriting the file takes the rule out of force and consent reads `stale`; a file holding an `allow` puts no rule in force) (SC-005); `a_project_denial_names_its_rule_in_the_audit_detail` (`project:policy.yaml#1`); `rules_add_refuses_a_rule_carrying_the_project_mark`.
- [x] T020 Built 2026-12-14 (feat-rules-trial): `project_rules::reload` at `reload_project_triggers` and `rules_project`, audited `project_rules_loaded`. Was: DEFERRED: with T017. Task as written: [REVIEW] [US3] Implement in `crates/tervin-app/src/state.rs`: project rules are added to the engine tagged `project` when consent is `given` for the current digest and removed at the moments `reload_project_triggers` names, each change audited like a user change with `actor` `project`. T019 passes.
- [x] T021 Built 2026-12-14 (feat-rules-trial): the row, the text and Approve or Withdraw; three dom tests. Open in editor is not built. Was: DEFERRED: with T017. Task as written: [US3] [UI: after 048 phase 6] Failing tests in `settings.rules.dom.test.tsx`: `with_no_policy_file_the_row_keeps_the_path_says_tervin_never_writes_it_and_disables_open_with_that_reason`, `an_unconsented_or_stale_file_says_which_and_routes_to_the_listing`, `a_consented_file_lists_its_rules_read_only_as_this_project`, `open_in_editor_opens_the_file_and_says_editing_is_outside_tervin`. Implement the design's row ("`.tervin/policy.yaml`", "Read only. Consent is recorded against a digest of the bytes you were shown.") above the table, with `openPath`.
- [ ] T022 DEFERRED: with T017. Task as written: [US3] [UI: after 048 phase 7] `policy.yaml` in the `.tervin/` listing (`ui/src/components/WorkspaceDirectory.tsx`, 048 T096) with its problems and the directory's consent, as every member is listed. Test: `a_policy_file_is_listed_with_its_rule_count_or_its_problem`.

---

## Phase 6: Documents

- [x] T023 [P] `docs/ARCHITECTURE.md`'s rules engine section: the three sources, `rules.user`, the four audit phases and their order, `preview` and why `evaluate` is written over it, the `Critical` override. Same commit as T012. [Built 2026-12-10, plan.md "The 2026-12-10 build"]
- [x] T024 [P] `docs/AGENTS.md` (or wherever Rules are described to a user): rules you add, rules a repository ships and when they apply, what a preview does not do. Any test name a document cites must exist (`docs.evidence.test.ts`). [Built 2026-12-10, plan.md "The 2026-12-10 build"]
- [x] T025 Built 2026-12-14 (feat-rules-trial): SECURITY.md's `.tervin/` section. Was: DEFERRED: with US3 (T017). Task as written: [P] `SECURITY.md`, if it describes what a cloned repository can change: a `.tervin/policy.yaml` can only tighten, and only after consent.

---

## Phase 7: Owner questions

- [x] T026 Built 2026-12-14 (feat-rules-trial): YAML. Was: DEFERRED: with US3 (T017): no project file is read in this build. Task as written: `.tervin/policy.yaml` (the design's name) or `policy.toml` (one dialect with `triggers.toml` and `routing.toml`)? Default: YAML; T018 builds it.
- [ ] T027 DEFERRED: no route adds an allow rule (plan.md, Narrowed). Task as written: May a user allow rule suppress the prompt on a `High` line? Default: yes, as today; T012 holds back only `Critical`.
- [x] T028 **Decided 2026-12-10 by the owner: yes for a rule that asks, with a clear warning; a rule that always blocks stays on.** was BLOCKED: owner: may a built-in rule be switched off? Disabling is the one window change that goes below the shipped set, so it is not built until the owner answers and it is reviewed. Task as written: May a built-in rule be removed, or only disabled? Default: disabled only (T006). [Built 2026-12-10, plan.md "The 2026-12-10 build"]
- [x] T029 **Decided 2026-12-10 by the owner: yes, "always deny this" on the approval.** was BLOCKED: owner. `AddRule` is deleted; a sheet control would need a reviewed add path, which is not built, rather than the outcome back. Task as written: Should the approval card offer "Deny this from now on" through `AddRule`? Default: no; 048's card links "Edit rule" to the row. [Built 2026-12-10, plan.md "The 2026-12-10 build"]
- [x] T030 **Decided 2026-12-10 by the owner: build the switches.** was BLOCKED: owner (unchanged: no rule carries a category; no switch is drawn). Task as written: What do the five category switches in 048's `Settings.png` turn on, given `PolicyRule` has no category? Default: not drawn (048 T088's default for this control stands). [Built 2026-12-10, plan.md "The 2026-12-10 build"]
- [x] T031 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** was BLOCKED: owner. Nothing is drawn: no rule editor ships, and Settings' rules list is read only. Task as written: Is the pack's per-rule Select an effect change in place? Default: offered only as a remove and an add written as one audited change with both rows in the audit; if the review (T002) objects, the Select is not drawn and the row offers Remove only.

---

## Phase 8: Gates

- [x] T032 `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files. **Run 2026-11-19 for the crates this spec touches, not the workspace: `cargo +1.97.1 fmt`; `cargo clippy -p rules-engine -p tervin-app --all-targets -- -D warnings` clean (the manifest's `rules-engine` unused `tracing` warning is pre-existing); the sweep over every changed `.rs`, `.ts` and `.tsx` printed nothing. Those runs covered a superset of what stays after `c19d2f30` (the code left is `8ed9852c`, `a9e58292` and `f3a2cd2d`); after the revert only `pnpm typecheck` and the touched vitest files were re-run. The workspace-wide runs are T033's.**
- [ ] T033 DEFERRED: the coordinating session runs the four gates one at a time on the merged tree. Task as written: `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals in the commit message and name the consistency tests bound (`ipc.registered.test.ts` for T010 and T016, `docs.cratemap.test.ts` is not touched, `chrome.test.ts`/`tailwind-usage.test.ts` for the new rows) (SC-006).
- [ ] T034 BLOCKED: observe in the real app; the screen was locked on 2026-11-19. Task as written: Real window, after 048 phase 6: add a deny rule, run the line in a pane and from a real Claude Code Thread (the hook answers deny with the rule's reason), relaunch and see the rule once, try a command, consent to a project's `policy.yaml` and change it to see `stale`. Write what was and was not seen.

---

## Dependencies and execution order

- T001 and T002 first. T002 before every `[REVIEW]` task.
- US1: T003, T004 before T005, T006; T007, T008 after T006; T009, T010 after 048 phase 6 and commit with T004, T006.
- US2: T011, T012 after T004; T013, T014 after T012; T015, T016 after 048 phase 6 and commit with T014.
- US3: T017, T018 may run before the review; T019, T020 after T002 and T006 (the project mark refusal); T021 after 048 phase 6; T022 after 048 phase 7.

## Parallel opportunities

- T017 and T018 (block-engine) beside the review.
- T011 (rules-engine) beside T005 (tervin-app tests).
- Documents beside any story.

## Implementation strategy

1. Review first (T002): nothing protected moves without it.
2. MVP: US1 host (T003 to T008), then its UI with 048 phase 6 (T009, T010).
3. Preview and the `Critical` override (T011 to T016). The override is a tightening and can land with US1 if the review prefers.
4. Repository rules (T017 to T022).
5. Gates.
