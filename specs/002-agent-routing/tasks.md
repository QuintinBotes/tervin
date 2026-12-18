# Tasks: Deterministic agent routing

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first. A test that needs `git` returns early with the
reason when it is absent. The suite never runs a real agent CLI.

**Gate**: T004 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the reshaped
`launch_preview` reply (T007, T008), the board schema step (T019, T020) and the `route_rate` command
(T021, T022).

**Interface tasks** are marked `[UI: after 048 phase N]` and are written against spec 048's screens.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [x] T001 Fixtures, no behaviour: in `crates/tervin-app/tests/task_launch.rs` add a `Fixture::with_profiles` helper that writes profiles for runtimes `claude-code` and `codex`, each pointing at a fake executable in the fixture, and an `agents.toml` rules table; create `crates/tervin-app/tests/route_from_a_shell.rs` with fake `claude` and `codex` shell scripts on a temporary `PATH` that append their argv, cwd and stdin to a log, and a fake that traps `INT`, records it and sleeps. The file compiles with zero tests. Done 2026-11-19 for the shell half: `route_from_a_shell.rs` with fake `claude` and `codex` on a temporary `PATH` and `HOME`, and the fake that traps `INT`, records it and dies of it. The `task_launch.rs` half (`Fixture::with_profiles`) went with T007, deferred.

## Phase 2: Foundational

- [x] T002 [P] Failing unit tests in a new `crates/agent-runtime/src/routing.rs`: `the_first_rule_whose_keyword_occurs_picks_the_runtime_and_names_that_keyword`, `keywords_match_whole_words_after_case_folding_so_test_does_not_match_latest`, `the_title_is_read_before_the_body`, `an_explicit_category_matches_a_rules_categories`, `a_rule_with_categories_and_no_keywords_fires_only_from_a_category`, `an_explicit_runtime_wins_and_names_the_rule_it_overrode`, `explicit_means_a_different_runtime_not_a_different_profile_of_the_routed_one`, `with_no_rule_matching_the_default_runtime_is_used_and_said`, `a_rule_naming_a_runtime_no_profile_runs_is_skipped_with_a_warning`, `a_routed_runtime_that_is_not_installed_stops_with_its_own_sentence_and_substitutes_nothing`, `unproven_is_never_reported_as_not_installed`, `a_disabled_rule_is_skipped`, `equal_inputs_give_equal_decisions`, `no_sentence_says_an_agent_is_better`. Done 2026-11-19 (`fba6df3a`), 23 tests by the end of the review rounds, each watched failing against a stub or the previous wording first. `a_rule_naming_a_runtime_no_profile_runs_is_skipped_with_a_warning` also holds a profile id in a rule.
- [x] T003 Implement `crates/agent-runtime/src/routing.rs`: `RoutingRule { id, categories, keywords, agent, enabled, source }`, `RouteInput`, `RouteDecision { runtime_id, profile_id, rule, overridden_rule, matched, sentence, warnings }`, and `pub fn route(input: &RouteInput) -> RouteDecision` with no I/O (availability arrives as `Located` per candidate). `pub mod routing` in `crates/agent-runtime/src/lib.rs`. Name the module in `docs/ARCHITECTURE.md` under the agent-runtime crate in the same commit (bound by `ui/src/lib/docs.cratemap.test.ts`). T002 passes. Done 2026-11-19 (`fba6df3a`, `6ac1062e`, `bae0ad57`, `0f83a638`). `route` returns `Option<RouteDecision>` and `RouteDecision.unavailable` carries the chosen profile's own `Located` sentence. After review: names quoted with control and bidirectional characters replaced, a keyword named by its words, `plain()` for ids, categories and agents, "no rule applied", and a profile picked within the routed runtime credited to the person.
- [x] T004 Write `specs/002-agent-routing/review-gate.md` and run the adversarial review before T007, T008 and T019 to T022. The brief covers: `LaunchPreview.route` (a reply reshaped, drawn and never chosen from in the UI); the `routes` table, its columns (no task or prompt text; `cwd` and `dirty_at_start` only), the schema step number taken when it lands and the migration from 5; `route_rate(thread_id, rating)` and why a rating cannot reach a rule; `tervin route` writing to the board file while the app holds it (WAL, one immediate transaction per row); a repository file restricted to runtime ids and to adding rules; `tervin route --run` ignoring `SIGINT` while the child runs. Record findings and resolutions in the same file. Stop if a finding needs a change outside this spec. Done 2026-11-19, as plan.md's "Protected surfaces" sections and six briefs under `docs/superpowers/plans/2026-11-19-002-review-brief-*` rather than a `review-gate.md`: two surfaces (board schema; IPC), three rounds each, every verdict NO-GO, recorded verbatim in `reviews/`. Three is the cap, so no `[REVIEW]` task below is built; plan.md "After round 3" holds what is still open.
- [x] T005 [P] Failing tests in `crates/agent-runtime/src/profile.rs`: `routing_rules_in_agents_toml_are_read_in_file_order`, `a_rule_with_an_unknown_key_makes_the_file_a_reported_error_rather_than_a_dropped_rule`, `two_rules_with_one_id_refuse_the_file_naming_the_id`, `an_agents_toml_with_no_routing_section_loads_as_before`, `a_rule_naming_a_profile_id_rather_than_a_runtime_id_is_refused`. Done 2026-11-19 (`0c1e6870`, `bae0ad57`). Narrowed after IPC round 2: the profile-id test is now `a_rule_naming_a_profile_id_loads_and_is_left_to_select_nothing`, because refusing the file refused a valid runtime id and let a Settings save make `agents.toml` unreadable; the route skips such a rule with a warning. Added `a_rule_whose_id_category_or_agent_is_not_a_plain_word_is_refused`. The unknown-key test was not watched failing: before the field existed the key was silently ignored, which is the defect it holds.
- [x] T006 Implement `[[routing.rule]]` in `ProfileConfig` (`crates/agent-runtime/src/profile.rs`) with `deny_unknown_fields` on the rule only, errors reported the way `read` reports a parse error today; reload through `config_watch.rs` unchanged. T005 passes. Done 2026-11-19 (`0c1e6870`): `ProfileConfig.routing`, carried by `replacing_profiles`; the reload path is unchanged.

**Checkpoint**: the decision is a tested pure function; nothing calls it yet.

---

## Phase 3: User Story 1 - The launch modal says which agent and why (Priority: P1) MVP

- [x] T007 [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/task_launch.rs` (after T004): `the_preview_routes_fix_the_failing_auth_tests_to_codex_by_rule_debugging`, `with_no_rule_matching_the_preview_uses_the_default_profile_and_says_so`, `the_preview_uses_default_profile_and_not_the_first_profile_in_the_file` (today it takes `profiles.first()`), `choosing_another_runtime_records_explicit_and_names_the_overridden_rule`, `a_routed_profile_that_is_not_installed_or_unproven_or_lifecycle_unmet_keeps_the_rule_and_selects_no_other`, `a_rule_naming_a_runtime_with_no_profile_is_skipped_with_a_warning`, `two_previews_of_the_same_inputs_route_alike`. **DEFERRED: IPC review round 3 NO-GO at the cap (a bidirectional override in a profile name, P1; a picked profile credited to the rule, P2; a decomposed accent, P2). The first two are answered in `routing.rs` since, unreviewed; the reshaped `launch_preview` reply is not built. Restart from `reviews/ipc-round3.md`.** Done 2026-12-18 (`feat-routing-002`): the seven tests, watched failing against `route: None`, through `LaunchIsolation.routing`. The owner's 2026-12-10 rule (one review of the built diff) replaces the round cap; round 3's three findings are answered in `routing.rs` (`quoted`, the profile-choice sentence) and the spec's narrowed edge case.
- [x] T008 [REVIEW] [US1] Implement in `crates/tervin-app/src/work.rs` (after T004): `preview_launch` calls `routing::route` when the draft names no profile, selects the routed runtime's first profile (`default_profile` first when it runs that runtime), and carries `LaunchPreview.route: Option<RouteDecision>`; an explicit `profile_id` produces `rule: explicit` with the rule it overrode; the stop on an unavailable runtime is the profile's own `launch_unmet`. Mirror `RouteDecision` and `LaunchPreview.route` in `ui/src/lib/api.ts` (types only). T007 passes. **DEFERRED: with T007. `preview_launch` still takes `profiles.first()` and ignores `default_profile`.** Done 2026-12-18: `preview_launch` routes over the first profile per id, `default_profile` first; `LaunchPreview.route`; `RouteDecision` in `api.ts`.
- [x] T009 [US1] [UI: after 048 phase 4] Failing tests in `ui/src/components/launchmodal.dom.test.tsx`: `the_route_sentence_is_drawn_beneath_the_runtime_line_as_the_host_wrote_it`, `the_modal_opens_on_the_routed_profile_and_its_model`, `with_no_route_in_the_preview_no_sentence_is_drawn`, `the_modal_never_chooses_a_runtime_itself` (the draft it sends names only what the person picked). **DEFERRED: needs T008's `LaunchPreview.route`; 048 T067 has not landed either.** Done 2026-12-18: four tests; the route-line test watched failing. The pre-selection test passed first, because the modal already opened on `preview.profile_id` and its model.
- [x] T010 [US1] [UI: after 048 phase 4] Implement in `ui/src/components/LaunchModal.tsx` as rebuilt by 048 T067: one line under the runtime line holding `route.sentence` in the muted mono style, warnings beneath it; pre-selection from `LaunchPreview.profile_id`. T009 passes. **DEFERRED: with T009.** Done 2026-12-18: one muted mono block under the runtime line, drawn only while the preview is current (T030 as decided: pre-filled with the routed agent and model).

**Checkpoint**: every launch from Board says which runtime and why.

---

## Phase 4: User Story 2 - A repository's rules need consent and can only add rules (Priority: P2)

- [ ] T011 [P] [US2] Failing tests in `crates/block-engine/src/workspace_dir.rs`: `a_routing_file_is_listed_as_its_own_member_and_folds_into_the_digest`, `a_routing_file_with_any_top_level_key_but_rule_is_a_problem_naming_the_key`, `a_repository_rule_with_a_key_outside_the_five_is_a_problem`, `a_repository_rule_naming_a_profile_id_is_refused`. `no_route_here_writes_or_runs_anything` keeps passing with the new parser in scope. **DEFERRED: the four tests and `Member::Routing` were written and watched failing then passing (the member taken out of `discover` by hand), but the member changes the `.tervin/` listing reply (plan.md B3), which IPC round 3 left NO-GO: the submit-time recheck reads the digest and the consent at two moments (P1), and `block-engine`'s copy of the word test kept a 64-byte bound (P2). Not in the tree.**
- [ ] T012 [US2] Implement `Member::Routing` at `.tervin/routing.toml` in `crates/block-engine/src/workspace_dir.rs`, parsed under the no-write guard, folded into the digest beside `triggers.toml`. Name it in `docs/ARCHITECTURE.md`'s `.tervin/` section and `CLAUDE.md`'s `.tervin/` sentence in the same commit. T011 passes. **DEFERRED: with T011.**
- [ ] T013 [US2] Failing test in `crates/tervin-app/tests/task_launch.rs`: `a_repository_rule_applies_only_while_the_directory_digest_is_consented` (before consent the user's rules route; after `workspace_dir_consent(true, digest)` the repository rule routes and the sentence says `repository rule`; after the file changes the consent is `stale` and the repository rule is out of force) (SC-004). **DEFERRED: with T014.**
- [ ] T014 [US2] Implement in `crates/tervin-app/src/work.rs`: the preview reads the project's consent through `read_consent` and passes repository rules, tagged `source: repository`, into `route` before the user's (Q2's default). T013 passes. **DEFERRED: plan.md B2, IPC round 3 P1 open (the digest and the consent read at two moments).**
- [ ] T015 [US2] [UI: after 048 phase 7] `routing.toml` appears in the `.tervin/` listing (`ui/src/components/WorkspaceDirectory.tsx`, redrawn by 048 T096) with its problems and the directory's consent state, as every member does. Test in that component's dom test: `a_routing_file_is_listed_with_its_rule_count_or_its_problem`. **DEFERRED: plan.md B3; needs T012.**

---

## Phase 5: User Story 3 - `tervin route` from any shell (Priority: P2)

- [x] T016 [US3] Failing tests in `crates/tervin-app/tests/route_from_a_shell.rs` against the real binary: `an_empty_or_blank_task_exits_usage_and_launches_nothing`, `a_preview_prints_the_agent_rule_directory_binary_and_warnings_and_starts_nothing`, `a_dirty_tree_is_named_with_its_count_of_changed_files`, `outside_a_repository_the_warning_says_not_a_git_repository_and_the_route_still_prints`, `an_explicit_agent_that_is_not_on_either_path_exits_failed_with_its_located_sentence`, `run_hands_the_task_to_claude_as_one_argv_element_and_never_through_a_shell`, `run_hands_the_task_to_codex_in_its_documented_form`, `a_category_override_routes_by_category`, `ctrl_c_reaches_the_child_and_tervin_waits_for_it` (a real `SIGINT` to the process group; the fake records it). Done 2026-11-19 against the real binary: eleven tests, ten of them watched failing with every `route` verb refused as usage. Two added: `a_task_beginning_with_a_dash_is_refused_rather_than_read_as_an_option` and `a_repository_routing_file_decides_nothing_from_a_shell`.
- [x] T017 [US3] Implement `crates/tervin-app/src/route_cli.rs` and a `ROUTE` entry in `cli::SURFACE` (`crates/tervin-app/src/cli.rs`) so usage, `tervin(1)` and the completions render it (`tests/man_and_completions.rs` covers the word). The verb reads `agents.toml`, the workspace database for `.tervin/` consent, and calls `routing::route`; `--run` launches the absolute path `binaries` resolved with inherited stdio, ignores `SIGINT` while the child runs, and prints nothing over the agent's interface. Name `route_cli.rs` in `docs/ARCHITECTURE.md` in the same commit. T016 passes, except the records, which T023 adds. Done 2026-11-19, narrowed: `tervin route preview <task>` and `tervin route run <task>` (verbs, so the word fits `cli::SURFACE`'s one shape and the manual and completions render it), `--agent` and `--category` on both. It reads `agents.toml` only: no `.tervin/routing.toml` (deferred, T014) and no records (deferred, T023). `run` starts Claude Code and Codex only and refuses a task beginning with `-`. `route_cli.rs` is named in ARCHITECTURE.md; `man_and_completions.rs` probes both verbs and scans the dispatch for literals.
- [x] T018 [US3] By hand, record in `docs/AGENTS.md` (a "Routing" section) the argv form `--run` uses for each CLI and the `--version` it was checked against, with the date (SC-003). Running `claude --version` and `codex --version` sends nothing anywhere; no prompt is sent to either. Done 2026-11-19 in AGENTS.md, "Which agent a task goes to": Claude Code 2.1.328 and codex-cli 0.169.0, read from `--help` and `--version` only.

---

## Phase 6: User Story 4 - Route history and ratings as evidence (Priority: P3)

- [ ] T019 [REVIEW] [US4] Failing tests in `crates/tervin-work/src/store.rs` (after T004): `a_board_file_at_schema_five_upgrades_and_keeps_every_row`, `the_routes_table_has_no_column_for_task_or_prompt_text`, `a_rating_changes_its_own_row_and_nothing_else`, `deleting_one_route_leaves_the_others`. **DEFERRED: board schema review round 3 NO-GO at the cap: on a current-stamp board in rollback-journal mode, the CLI's open switches it to WAL before a rating that matches nothing rolls back (P1). Restart from `reviews/board-schema-round3.md`; plan.md A1 to A5 answers everything else three rounds raised.**
- [ ] T020 [REVIEW] [US4] Implement the `routes` table as the next free board schema step in `crates/tervin-work/src/store.rs`, with the columns FR-007 lists and `Store` functions to insert, finish (ended_at, exit_code, signal), rate, list, show, delete and clear. Update the board schema paragraph in `docs/ARCHITECTURE.md` in the same commit. T019 passes. **DEFERRED: with T019. `SCHEMA_VERSION` stays 5 and no `routes` table exists.**
- [ ] T021 [REVIEW] [US4] Failing tests in `crates/tervin-app/tests/task_launch.rs` and a new `crates/tervin-app/tests/route_records.rs`: `a_launch_from_the_modal_writes_one_route_row_with_source_window`, `a_thread_started_from_the_composer_records_explicit_with_its_profile`, `a_thread_started_with_no_profile_records_default`, `a_thread_whose_runtime_cannot_observe_termination_leaves_exit_null`, `rating_a_route_leaves_agents_toml_byte_identical`. **DEFERRED: with T019. The two composer tests were narrowed out in round 1 (N1).**
- [ ] T022 [REVIEW] [US4] Implement recording in `task_launch` (`crates/tervin-app/src/work.rs`) and `thread_start` (`crates/tervin-app/src/commands.rs`), the row finished on the Thread's end only when its runtime declares `observed_termination` `Supported`; and the `route_rate(thread_id, rating)` command in `commands.rs`, registered in `lib.rs`'s `generate_handler!`, with `routeRate` in `ui/src/lib/api.ts`. The command lands in the same commit as T024, its first caller, because `ipc.registered.test.ts` and `exports.reachable.test.ts` require one. T021 passes. **DEFERRED: with T019: `route_rate` and `route_show` (B4, B5) have no table to read. Nothing was open in either command itself after three rounds.**
- [ ] T023 [US4] Failing then passing tests in `crates/tervin-app/tests/route_from_a_shell.rs`: `a_run_from_the_shell_records_source_shell_its_exit_and_its_signal`, `history_clear_without_yes_asks_and_deletes_nothing`, `show_says_exit_not_observed_when_none_was`, `rate_from_the_shell_changes_only_that_row`. Implement `history`, `show <id>`, `rate <id> good|wrong-agent|failed`, `delete <id>` and `history --clear [--yes]` in `route_cli.rs`, writing the board file directly (no running Tervin needed). **DEFERRED: with T019, and plan.md A5's `Store::open_current` with it.**
- [ ] T024 [US4] [UI: after 048 phase 7] Failing tests in the `ThreadPanel` dom test: `a_routed_thread_shows_its_route_sentence`, `a_finished_thread_offers_three_ratings_and_sends_one`, `a_thread_with_no_route_row_shows_no_route_row`. Implement a `Route` row and, after the Thread ends, a three-way rating in `ui/src/components/ThreadPanel.tsx` as redrawn by 048 T097. Ships with T022. **DEFERRED: with T022.**
- [ ] T025 [US1] [UI: after 048 phase 6] Failing test in `ui/src/surfaces/settings/settings.dom.test.tsx`: `the_rules_row_names_agents_toml_its_rule_count_and_default_or_its_parse_error`. Implement the row in Settings' Agent tools section (048 T089): the abbreviated path of `agents.toml`, "N rules, default <runtime>" or the parser's sentence, and "Open in editor" through `openPath`. Read only; rules are written with the person's editor. **DEFERRED: taken out in IPC round 1 (N5): a count of the rules last loaded can stand beside a file the watcher refused, whose error the startup notice and the reload toast already carry.**

---

## Phase 7: Documents, owner questions and blocked work

- [x] T026 [P] `docs/AGENTS.md`: what routing is and is not (a rule picks a runtime; it changes no gate; ratings change no rule; no task text is stored), the rules format, the repository file and its consent. Any test name it cites must exist (`ui/src/lib/docs.evidence.test.ts`). Done 2026-11-19 in the same AGENTS.md section: the rules format, what a rule is and is not, and the three things not built. Cites no test name.
- [ ] T027 [BLOCKED: spec 003; spec 003 registers Muse] **BLOCKED: spec 003; `tervin route run` refuses Muse with a sentence until then.** Muse in routing: its runtime id and the argv form `--run` uses, plus a fake `muse` in `route_from_a_shell.rs`. Spec 003 has a spec and no plan; Muse is not registered. Until then a rule naming `muse` is skipped with T002's warning, which is the honest answer.
- [x] T028 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] **BLOCKED: the owner; the CLI uses `default_profile`, the default.** Is the fallback "default" `agents.toml`'s `default_profile`, or the window's active profile (held in memory by the chip)? Default: `default_profile`, so the CLI and the window decide alike from files; the composer's profile is recorded as `explicit`.
- [x] T029 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] **BLOCKED: the owner; moot until repository rules are built (T014).** Repository rules before the user's (the brief's order)? Default: yes (T014 builds it; the reverse is one line).
- [x] T030 **Decided 2026-12-10 by the owner: pre-filled with the routed agent and model.** [was BLOCKED: owner] **BLOCKED: the owner; moot until T010.** The modal opens pre-filled with the routed profile and its model, where the design's fixture opens on `model: null`? Default: pre-filled (T010).
- [x] T031 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] **BLOCKED: the owner; moot until T010, T015 and T024.** 048's pack draws neither the route line nor the rules row nor the `Route` row with its rating. Default: composed in 048's vocabulary where the table in plan.md says, and listed in 048's `seen.md` as composed.

---

## Phase 8: Gates

- [ ] T032 `cargo fmt`, `cargo clippy --workspace --all-targets`, and the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files. **DEFERRED: the coordinating session runs the four gates one at a time on the merged tree. Per commit: `cargo +1.97.1 fmt` and `cargo clippy -p <crate> --all-targets -- -D warnings` on each crate touched.**
- [ ] T033 `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals in the commit message and name the consistency tests each commit was bound by (`docs.cratemap.test.ts` for T003 and T017, `ipc.registered.test.ts` for T022 with T024). **DEFERRED: the coordinating session runs the four gates one at a time on the merged tree.**
- [ ] T034 **BLOCKED: observe in the real app; the screen was locked on 2026-11-19. The modal half is also deferred with T010.** Real window, after 048 phase 4: a Task titled "Fix the failing auth tests" in a project with three rules opens the modal on Codex with the sentence; picking Claude Code changes the sentence to name both; `tervin route "Implement pagination"` in a Tervin pane prints the same decision. Write what was and was not seen.

---

## Dependencies and execution order

- T001 first. T002 before T003; T005 before T006; T004 before every `[REVIEW]` task.
- US1 host (T007, T008) needs T003, T004, T006. UI (T009, T010) after 048 phase 4.
- US2 (T011 to T014) needs T003 and T012 before T014; T015 after 048 phase 7.
- US3 (T016, T017) needs T003 and T006; its records (T023) need T020.
- US4: T019, T020 before T021, T022; T022 lands with T024.
- T025 after 048 phase 6.

## Parallel opportunities

- T002 and T005 (different crates' files).
- T011 (block-engine) beside T007 (tervin-app).
- T016 to T018 beside US1 and US2.

## Implementation strategy

1. MVP: T001 to T010. The modal says which runtime and why.
2. Repository rules: T011 to T015.
3. The shell verb: T016 to T018.
4. Records and ratings: T019 to T024 (the review first).
5. Settings row, documents, gates.
