# Tasks: Unknot inside Tervin

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first. Every test that needs Unknot runs the real
`unknot` resolved through `tervin_core::binaries::locate` and returns early, naming the `Located`
arm, when it does not resolve or when `node --version` is below 22.13.

**Contract read**: Unknot 0.3.3 from `~/.claude-work/plugins/cache/quintinbotes/unknot/0.3.3/`
(`unknot --version` = `0.3.3`; no git metadata, so no commit). Every flag, field and exit code below
is from that copy's source; see plan.md "Unknot's interface, read on this machine".

**Gate**: T003 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the eight IPC
commands and the sealed Run row.

**IPC rule**: a new command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require, so a `[REVIEW]` host task whose
caller is a `[UI: after 048 phase N]` task commits with it.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [x] T001 [P] Fixture, no behaviour: a new `crates/tervin-app/tests/unknot_reach.rs` with `mapped_fixture()`: resolve `unknot` through `binaries::locate`, return early naming `NotInstalled` or `Unproven`, or a `node` below 22.13 (`package.json` `engines.node`); a temporary git repository with `a.ts` holding `import "./b.ts"` and `b.ts`, one commit, then `unknot init` and `unknot map` run as real subprocesses with `--cwd`. Record in the file's header the wall time of `unknot status --json`, `unknot graph neighbourhood ./b.ts --depth 1 --json` and `unknot graph node <id>` on this fixture, for T005's bound. Compiles with zero tests. Done: `tests/support/unknot_fixture.rs` `mapped_fixture()`, used by `unknot_reach.rs`.
- [x] T002 [P] Fixture, no behaviour: a new `crates/tervin-app/tests/unknot_campaign.rs` with a planned campaign of two slices from `unknot plan "<objective>" --proposal <fixture>.json` on T001's repository. The proposal file is written to Unknot 0.3.3's `schemas/` and is accepted only if `unknot` exits 0 on it; no `config accept` is needed because `plan` is the default mode and the cap for an unaccepted config (`runtime/policy/config.mjs:129`). Compiles with zero tests. Done: `planned_fixture()` in the same support file, used by `unknot_campaign.rs`.

## Phase 2: Foundational

- [x] T003 Write `specs/021-unknot/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) the eight commands in `crates/tervin-app/src/unknot.rs` (`unknot_status`, `unknot_reach`, `unknot_architecture`, `unknot_explain`, `unknot_diagnose`, `unknot_campaign`, `unknot_campaign_spec`, `unknot_bundle`), their argument shapes, and that each spawns only the verbs in one table, never a human-only or writing verb except `diagnose` from its own command; (b) arguments from the webview (paths, `F-` ids, `CMP-` ids, run ids) validated before they reach argv, and passed after `--` where Unknot allows it, so no value is read as a flag; (c) `--cwd` set to the project root Tervin already holds, never a path from the webview; (d) `unknot_campaign_spec` writing one new file through `spec_file`'s slug check and the regular-file check `save_spec_text` uses, refusing an existing path, and writing nothing under `.unknot/`; (e) `unknot_bundle` reading only `<project>/.unknot/runs/<run-id>/` for a run id Unknot named, with symlinks refused; (f) the sealed Run row through `append_run` with `Actor::External { tool: "unknot" }`, at most one per bundle path, and its `intent`; (g) that nothing in `unknot.rs` reaches `PermissionRequest`, `RiskAssessment`, the arbiter or the Ledger's gate rows. Record findings and resolutions in the same file. Done: `review-gate.md`, one Codex review, findings and fixes recorded there.

**Checkpoint**: fixtures compile; the review is on record.

---

## Phase 3: User Story 1 - Blast radius gains Unknot's fan-in (Priority: P1) MVP

- [x] T004 [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/unknot_reach.rs` (after T003): `the_reach_of_an_imported_file_names_its_importer_with_unknots_provenance` (one importer `module:a.ts`; its provenance row's `source_ref` names `a.ts`, the exact form recorded as Unknot printed it); `a_second_commit_makes_the_map_stale_and_names_both_commits`; `the_version_comes_from_unknot_version_and_not_from_status`; `a_project_without_dot_unknot_answers_not_initialized_and_no_rows` (`UK_NOT_INITIALIZED`); `a_path_the_map_does_not_hold_is_said_to_be_outside_the_map` (`UK_SCHEMA_INVALID`, exit 1); `a_node_miss_printed_as_text_is_read_as_absent_and_not_as_a_parse_error` (`graph node` prints `no node <id>` with exit 0); `edges_cut_by_the_limit_are_counted_as_cut` (`edge_count` greater than the edges returned) and `a_node_cap_is_counted_as_cut`; `a_hub_rank_is_given_only_for_a_path_in_the_hubs_list`; `a_read_that_outlives_the_bound_says_it_did_not_answer_and_a_spawn_failure_says_it_could_not_start`; `the_unknot_module_names_no_verb_outside_its_table` (a source scan over `crates/tervin-app/src/unknot.rs` refusing `accept`, `reject`, `approve`, `attest`, `keys`, `config`, `run`, `apply`, `verify`, `rollback`, `lane`, `gc`, `cli`, `backup`, `daemon`, `policy`, `exec`, `map`, `init`, `plan` without `show`) (FR-005). Done: `unknot_reach.rs`, 17 tests.
- [x] T005 [REVIEW] [US1] Implement `crates/tervin-app/src/unknot.rs` with the verb table, a spawn through `binaries::spawn_name` and `run_briefly_for_status` with `--json` and `--cwd <project root>`, the elapsed time measured beside it, parsing of the JSON or the `{"error":{...}}` envelope, exit codes 0, 1, 2 and 3 kept apart, and `UNKNOT_READ_BOUND` with the time T001 recorded written beside it (the spec's 10 s is a guess until then); `unknot_status` (`status --json` plus `--version`) and `unknot_reach` (`graph neighbourhood <path> --depth 1 --type IMPORTS,CALLS --json`, the edges whose `to` is a root, `graph node <id>` per importer the person expands, `graph hubs --json` for the rank) returning `UnknotReach`. `mod unknot` and the handlers in `crates/tervin-app/src/lib.rs`; `unknotStatus`, `unknotReach` and their types in `ui/src/lib/api.ts`; `unknot.rs` named in `docs/ARCHITECTURE.md` (bound by `docs.cratemap.test.ts`). Commits with T007. T004 passes. Done: `crates/tervin-app/src/unknot.rs`; Unknot 0.5.1, not 0.3.3, so flags before `--`, `UK_NOT_FOUND` exit 1 and `status --read-only`.
- [x] T006 [US1] [UI: after 048 phase 3] Failing tests in `ui/src/design/tervin/approvalcard.unknot.dom.test.tsx` (beside 048 T048's card): `the_reach_rows_appear_under_the_named_path_with_the_version_and_map_commit`; `the_risk_row_and_every_widening_are_the_same_dom_with_and_without_unknot` (SC-003); `a_stale_map_draws_both_commits_and_still_draws_its_rows_labelled_stale`; `not_installed_and_could_not_tell_are_two_sentences`; `the_buttons_draw_before_the_reach_answers_and_the_section_says_reading_unknots_map`; `a_cut_list_says_n_shown_cut_by_unknots_cap`; `a_path_elsewhere_or_at_system_root_draws_no_unknot_row`; `an_inference_source_draws_its_confidence_in_the_sub`; `a_redacted_value_is_drawn_as_unknot_wrote_it`. Done: `approvalcard.unknot.dom.test.tsx`.
- [x] T007 [US1] [UI: after 048 phase 3] Implement the section in `ui/src/design/tervin/ApprovalCard.tsx` under the named paths, filled after the card draws, from one `unknotReach` per path placed `inside_worktree` or `inside_project`; strings in `ui/src/lib/strings.ts`. T006 passes. Done: `ApprovalCard.tsx`, `UnknotReach.tsx`.
- [x] T008 [US1] [UI: after 048 phase 4] The same section on the Agents waiting card (`ui/src/surfaces/agents/AgentsSurface.tsx` and `useAgents.ts` as 048 T063 redraws them). Test in `ui/src/surfaces/agents/agents.dom.test.tsx`: `the_waiting_card_draws_the_reach_rows_from_the_same_read_as_the_approval_card`. Done: `agents.dom.test.tsx`.
- [x] T009 [US1] [UI: after 048 phase 5] Review: Unknot sub-rows under each changed file and under the overlap line (`review.attribution.overlap`, `ui/src/surfaces/review/useChanges.ts`). Tests in `ui/src/surfaces/review/review.unknot.dom.test.tsx`: `each_changed_file_draws_its_importers_as_sub_rows_with_the_map_commit`, `the_overlap_line_carries_the_shared_paths_reach`, `a_project_with_no_map_draws_one_sentence_naming_unknot_map` (SC-002). Done: `review.unknot.dom.test.tsx`.

**Checkpoint**: a command naming a mapped file shows who imports it, with Unknot's version and commit, and the gate is unchanged.

---

## Phase 4: User Story 2 - An agent Tervin launched is not a human to Unknot (Priority: P1)

- [x] T010 [P] [US2] Failing unit tests in `crates/agent-runtime/src/runtime.rs`, beside the `with_port` test: `the_agent_marker_is_written_after_the_profiles_environment` (a profile pair `TERVIN_AGENT=x` or `TERVIN_AGENT=` is replaced by the runtime id); `a_child_spawned_through_apply_env_prints_the_runtime_id` (`/bin/sh -c 'printf %s "$TERVIN_AGENT"'` prints `claude-code`).
- [x] T011 [US2] Implement `LaunchConfig::with_agent_marker(runtime_id)` in `crates/agent-runtime/src/runtime.rs`, removing any earlier `TERVIN_AGENT` pair and appending the marker last. T010 passes.
- [x] T012 [US2] Failing tests: in `crates/tervin-app/tests/task_launch.rs`, `a_task_launch_hands_the_runtime_tervin_agent_after_the_profile_env` (through `attempt_launch`'s `start` closure); for the composer, `a_composer_launch_and_a_resume_both_carry_tervin_agent`, launching an ACP fixture peer that prints its environment (the `crates/tervin-app/src/ports.rs:410-428` pattern) through `thread_start`'s config path in `crates/tervin-app/src/commands.rs`. Done: the composer and resume test is `a_composer_launch_and_a_resume_both_carry_tervin_agent` in `crates/tervin-app/tests/thread_resume.rs`, whose ACP fixture already drives `start_thread_agent` and `resume_thread_agent`.
- [x] T013 [US2] Implement the marker at both sites: `thread_start` (`commands.rs`, after `config.env = profile.resolved_env()`, before launch or resume) and `attempt_launch` (`work.rs`, after `config.env = prepared.env.clone()`), each with `runtime.identity()`. In the same commit, `docs/AGENTS.md` says `TERVIN_AGENT` is a marker an agent can unset and that Unknot 0.3.3 does not read it yet. T012 passes. Done: also at the resume site (`prepare_resume`), with the profile's `runtime_id`, which a resume already requires to equal the Thread's runtime id.
- [x] T014 [US2] Failing test then confirmation in `crates/tervin-app/tests/unknot_reach.rs`: `a_pane_a_person_types_in_carries_no_tervin_agent` (a pane's shell environment from `session-manager` has no such variable). Done in `crates/terminal-core/tests/pty_roundtrip.rs` beside the pane's other scrub test; it failed first (a Tervin started from a Thread passed the marker to its panes), and `pty.rs` now removes it.
- [x] T015 Built 2026-12-22 (feat-remainders-e): spec 004's rows are in `hostplugins.tsx`; `the_unknot_row_says_a_host_in_a_pane_carries_no_tervin_agent_and_no_other_row_does` in `settings.hostplugins.dom.test.tsx`. [US2] The Unknot plugin row in Settings says "a host started in a pane carries no `TERVIN_AGENT`". The plugin rows are spec 004's, which has a spec only.
- [x] T016 **Done 2026-12-30 in QuintinBotes/unknot, pull request 658**, merged and in no release yet (0.5.1 does not have it). `accept` and `reject` refuse with "needs the person to ask for it" and only the other human-only commands name the variable. [US2] In QuintinBotes/unknot, `runtime/cli/util.mjs` `currentActor` and `requireHumanTTY` read `TERVIN_AGENT` beside `CLAUDECODE`, the refusal names it, `docs/commands.md` is updated, with one test. No checkout exists on this machine and the plugin cache is not a repository; this repository's plan cannot land it (T041).
- [x] T017 **Built 2026-12-31 (tools-828)**; asserts the policy and not the sentence, always with the marker set. An older Unknot refuses the one-letter rationale (exit 1, `UK_SCHEMA_INVALID`), and the test returns early there. [US2] After T016 is released: `unknot_refuses_accept_from_a_launched_threads_environment` in `crates/tervin-app/tests/unknot_reach.rs`: on a real pty with `TERVIN_AGENT=codex`, `unknot accept <F-id> --rationale x` for a finding `diagnose` listed exits 3 with `UK_POLICY_DENIED` and `details.policy` `decision.human_only` (SC-001). Against 0.3.3 the same run is treated as a person, which the test's skip message says.

---

## Phase 5: User Story 3 - Findings with their provenance (Priority: P2)

- [x] T018 [REVIEW] [US3] Failing tests in `crates/tervin-app/tests/unknot_reach.rs` (after T003): `unknot_architecture_reads_hubs_and_cycles_and_starts_no_run` (no new directory under `.unknot/runs/`); `explain_returns_unknots_ten_answers_in_unknots_order_and_keeps_alternatives`; `diagnose_records_a_run_and_returns_ranked_findings`; `diagnose_is_spawned_only_by_unknot_diagnose` (source scan). Done: `unknot_reach.rs`.
- [x] T019 [REVIEW] [US3] Implement `unknot_architecture` (`graph hubs --json`, `graph cycles --json`), `unknot_explain` (`explain <F-id> --json`) and `unknot_diagnose` (`diagnose --json`) in `crates/tervin-app/src/unknot.rs` returning `UnknotFinding` and the explain keys as Unknot wrote them; registered with `api.ts` callers. Commits with T021. T018 passes. Done: `unknot.rs` and the commands in `commands.rs`.
- [x] T020 [US3] [UI: after 048 phase 6] [BLOCKED: spec 011 T033] Failing tests in the Usage surface's folder (`ui/src/surfaces/insights/architecture.dom.test.tsx`, renamed with 048): `a_contradicted_finding_draws_its_tag_and_both_evidence_items`; `an_empty_answer_draws_cannot_answer`; `no_bar_is_drawn_anywhere_in_the_panel`; `opening_the_panel_spawns_no_diagnose_and_the_button_says_what_it_records`; `explain_draws_ten_rows_in_unknots_order_with_retain_among_the_alternatives`; `the_accept_action_fills_the_pane_and_runs_nothing` (no carriage return reaches `writeToPane`). Done: `ui/src/surfaces/usage/architecture.dom.test.tsx`; the spec 011 T033 block is obsolete, Usage is built.
- [x] T021 [US3] [UI: after 048 phase 6] [BLOCKED: spec 011 T033] Implement "Architecture, per Unknot": hubs and cycles on open, findings from the last `diagnose` answer with its time, the button "Run unknot diagnose (records a run in .unknot/)", Explain, and the fill of `unknot accept <F-id> --rationale ""`. T020 passes. Done: `UsageSurface.tsx`, `useArchitecture.ts`.

---

## Phase 6: User Story 4 - A campaign as a Spec, slices as proposed Tasks, the bundle in Review (Priority: P3)

- [x] T022 [REVIEW] [US4] Failing tests in `crates/tervin-app/tests/unknot_campaign.rs` (after T003): `a_campaign_becomes_a_spec_file_that_spec_list_adopts`; `an_existing_spec_file_is_refused_naming_it_and_nothing_is_written`; `the_proposed_tasks_are_one_per_slice_titled_with_the_slice_id` (`UK-0001: <objective>`, `UK-0002: ...`, in Unknot's `ORDER BY id`); `filing_them_uses_plan_id_unknot_cmp_and_each_body_names_its_slice`; `each_task_key_is_minted_by_the_board_and_never_the_slice_id`; `tervin_writes_nothing_under_dot_unknot` (every path under `.unknot/` other than the store's own `-wal` and `-shm` has the same bytes before and after; write down what was seen of those two) (SC-005). Done: `unknot_campaign.rs`.
- [x] T023 [REVIEW] [US4] Implement `unknot_campaign` (`plan show <CMP-id> --json`) and `unknot_campaign_spec` in `crates/tervin-app/src/unknot.rs` and `work.rs`: the file's body is the objective, `selected`, `alternatives` and `rationale`; created with `create_new` through `spec_file`; the proposed rows carry the body line `From Unknot slice <id> of <CMP-id>`. `api.ts` callers. Commits with T026. T022 passes. Done: `unknot::campaign`, `work::write_campaign_spec`.
- [x] T024 [US4] Failing test in `unknot_campaign.rs`: `the_chip_reads_awaiting_approval_per_unknot_and_the_task_status_is_unchanged` (the state from `unknot_status`'s `slices`, one spawn for the board) (FR-006). Done: `unknot_campaign.rs` and `useboard.test.ts` `the_chip_state_is_joined_to_a_task_by_its_body_line`.
- [x] T025 [US4] Implement the chip's read in `ui/src/surfaces/board/useBoard.ts` from `unknotStatus().slices`, joined to a Task by its body line. Nothing calls a move. T024 passes. Done: `useBoard.ts` `sliceState`.
- [x] T026 [US4] [UI: after 048 phase 4] Specs view inside Board: "Plan from an Unknot campaign" (a `CMP-` id from `unknotStatus().campaigns`), the proposed rows, "File the 2 proposed Tasks"; the Board card chip "<STATE> per unknot". Tests in `ui/src/surfaces/specs/specs.files.dom.test.tsx`: `a_campaign_files_one_row_per_slice_titled_with_its_id`, `an_existing_file_is_named_in_the_refusal`; in `ui/src/surfaces/board/board.dom.test.tsx`: `a_slice_task_draws_its_unknot_state_as_a_chip_and_stays_in_its_column`. Done: `SpecFiles.tsx`, `specs.files.dom.test.tsx`.
- [x] T027 **Decided 2026-12-22 by the owner: no. A slice Task keeps its own isolated worktree, and Tervin does not launch `/unknot:apply` in the shared checkout. Closed, nothing to build.** Was: [US4] Failing test then implementation in `crates/tervin-app/tests/task_launch.rs` and `work.rs`: `a_slice_task_launches_shared_with_unknots_reason_and_the_apply_prompt` (placement `Shared` with "Unknot creates the slice worktree itself (`unknot apply start`)", prompt `/unknot:apply <slice>`). Builds on Q1's default (T037).
  - BLOCKED: owner (checked 2026-12-18). The coordinator put T027 to the owner again in OWNER-BATCH.md ("From batches 65/66", recommending the isolated worktree slices launch in today), because `Shared` reaches launch, merge and the records. Unanswered.
  - Still unanswered 2026-12-22, and checked in the code: a Board launch cuts a worktree without a choice (`attempt_launch`, `git.add_worktree_from`), a verdict merges and removes the Task's own `worktree` and `branch` (`squash_for_verdict`, `cleanup_approved`), and Review finds a Task's changes and findings by its `worktree`. A `Shared` slice Task would record the project's own tree there or nothing, so all three need the owner's answer first.
- [x] T028 Built 2026-12-22 (feat-remainders-e-protected): `preview_launch`; `a_slice_task_is_routed_to_claude_code_alone_and_says_why` in `task_launch.rs`. Rules and the default profile choose among Claude Code's profiles, another profile is drawn with the sentence, and picking one holds Launch. [US4] A slice Task's route offers Claude Code only, with "Unknot's slice confinement runs in Claude Code hooks only". Routing is spec 002's and not built.
- [x] T029 [REVIEW] [US4] Failing tests in `unknot_campaign.rs` (after T003), gated behind `TERVIN_UNKNOT_BUNDLE=<path to a real .unknot/runs/<id>>` because a bundle exists only after a person signs `unknot approve` at a terminal: `the_bundle_reads_its_diff_obligations_uncertainties_and_recovery`; `reading_a_bundle_twice_writes_one_sealed_row`; `the_row_is_an_external_unknot_actor_with_the_bundle_path_as_intent`; `no_bundle_line_reaches_a_test_summary`; `a_symlink_inside_the_bundle_is_refused`. Done: on synthetic bundles written by the test (Unknot 0.5.1 spells results `pass`), not behind `TERVIN_UNKNOT_BUNDLE`.
- [x] T030 [REVIEW] [US4] Implement `unknot_bundle` in `crates/tervin-app/src/unknot.rs` (the four files, `verification.json` obligations as `{id, kind, status, evidence, human, description}`) and the sealed row through `append_run` with `Actor::External { tool: "unknot" }` (FR-007). Commits with T031. T029 passes. Done: `unknot::bundle`, descriptor-held directories after review P1-3.
- [x] T031 [US4] [UI: after 048 phase 5] Review: the bundle as rows, `diff.patch` as Changes, each obligation with its status word and a "human" tag, `uncertainties.md` and `recovery.md`, every line "verified by Unknot's broker"; the Verdict note "Unknot's change approval is separate: `unknot approve <slice> --role <role> --as <you>` in a pane you type in; this slice is <state> per unknot". Tests in `ui/src/surfaces/review/review.unknot.dom.test.tsx`: `bundle_rows_say_verified_by_unknots_broker_and_never_tests_passed`, `the_verdict_note_names_unknots_separate_approval_and_the_slice_state`; in History, Runs (048 phase 6) `an_unknot_row_is_drawn_self_reported`. Done: `VerdictBar.tsx` `SliceReview`, `review.unknot.dom.test.tsx`.

---

## Phase 7: User Story 5 - Other hosts read; only Claude Code applies (Priority: P3)

- [x] T032 [P] [US5] Test in `crates/agent-runtime/tests/acp_session.rs` (existing peer): `an_mcp_json_naming_unknot_mcp_reaches_session_new_with_args_and_env_intact`, returning early when `unknot-mcp` does not resolve. `mcp.rs` already forwards servers, so this may pass on its first run; say so in the commit rather than writing a failing variant. Done: in a new `crates/agent-runtime/tests/acp_mcp_unknot.rs`; passed on its first run, as this task allowed.
- [x] T033 [US5] [UI: after 048 phase 4] A Thread row says "inside an Unknot run, MCP servers outside Unknot's `mcp.allowed_servers` are denied by Unknot's hooks" when `unknotStatus().active_run` is set. Tervin never reads or edits `.unknot/config.yaml`. Test in `ui/src/surfaces/agents/agents.dom.test.tsx`: `an_active_unknot_run_names_unknots_mcp_rule_and_never_tervins`. Done: `agents.dom.test.tsx` `an_active_unknot_run_names_unknots_mcp_rule_and_never_tervins`.
- [x] T034 Done 2026-12-22 (feat-remainders-e), test only: 027's route already answers a Codex shell command as Tervin; `an_unknot_command_codex_asks_about_is_answered_by_tervin_rules_and_never_by_unknot` in `codex_app_server.rs`, against the stand-in app-server. Codex's file changes stay declined. [US5] A Codex Thread's gate row for `unknot graph hubs` names Tervin Rules on 027's route and never Unknot's confinement. 027's route for Codex shell commands is open.

---

## Phase 8: Blocked on the owner

- [x] T035 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] (spec 001 T027 composes this) Unknot's own gate kind in the pipeline is spec 001's; this spec adds none. Question: should a slice Task carry an `unknot` gate kind in 001's pipeline, or stay a `tool` gate whose exit and first line are all Tervin reads? Default: a `tool` gate, drawn "reported".
- [x] T036 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Whether `unknot_reach` may expand every importer's provenance at once (one `graph node` spawn each) or only on the person's click. Default: on click, so a file with 40 importers costs one spawn on open.
- [x] T037 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Q1: a slice Task's Thread `Shared` because `unknot apply start` makes its own worktree, or Tervin's worktree? Default: `Shared` (T027).
- [x] T038 **Decided 2026-12-10 by the owner: refuses, with an override that records the reason.** [was BLOCKED: owner] Q2: refuse Approve and merge on a slice Task until Unknot says `ACCEPTED`? Default: refuse, with the Verdict note's sentence; the refusal is a host check in `task_verdict` reading `unknot_status`, added with its own failing test once answered. Done: `task_verdict.rs` (refusal, override, gate-answer override), `pr_loop.rs` (held at merge), and "Approve over Unknot" in the verdict bar.
- [x] T039 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Q3: where "Architecture, per Unknot" lives now that Insights is Usage and hidden until built. Default: Usage, after spec 011 T033 (T020, T021).
- [x] T040 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Q4: how Tervin finds `unknot` outside Claude Code. Default: PATH through `binaries` only, never the plugin cache; `NotInstalled` reads "unknot is not on PATH; from a terminal, run the plugin's `bin/unknot cli install`" (a human-only verb the person types).
- [x] T041 **Done 2026-12-31 (tools-828): the owner merged it (unknot 658) and `docs/AGENTS.md` says what it needs.** [was BLOCKED: owner] Q5: the Unknot change (T016) is in QuintinBotes/unknot, not checked out here. Default: the owner lands it; until then SC-001's second half is unmet and `docs/AGENTS.md` says so.

---

## Phase 9: Gates

- [ ] T042 `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files.
- [ ] T043 `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals, how many Unknot tests ran against the real binary and how many returned early and why, and the consistency tests bound (`docs.cratemap.test.ts` for T005, `ipc.registered.test.ts` and `exports.reachable.test.ts` for T005, T019, T023, T030).
- [ ] T044 **Seen 2027-01-01 in the e2e build's own window, on a locked screen, with a real Claude Code: held on `rm -rf ./b.ts`, the reach rows filled after the buttons, denied, the file still there. LEFT: only the launch from Finder.** [PARTLY SEEN: the e2e build in its own window, scratch profile, WebDriver input rather than a person's, on a locked screen, 2026-12-23, `unknot` 0.5.1 on a mapped scratch repository, a stand-in for Claude Code held on `rm -rf ./b.ts` (`rm ./b.ts` is not held). Seen: the reach rows on the waiting card in Agents, not on the sheet, as `plan.md` 10 has it; after a commit, "stale: map at 47c42c3, HEAD at 898bfd1; `unknot map` refreshes it"; `$TERVIN_AGENT` prints `claude-code`. LEFT: the launch from Finder; a real Claude Code Thread; whether the rows fill after the buttons, which was not timed.] Real window, after 048 phase 3: launch Tervin from Finder (launchd's PATH) and see which `unknot` sentence it draws; with `unknot` on PATH, hold a Claude Code Thread on `rm ./b.ts` in a mapped repository and see the reach rows fill after the buttons; see the stale header after a commit; launch a Thread and run `printf %s "$TERVIN_AGENT"` in it. Write what was and was not seen.

---

## Dependencies and execution order

- T001, T002 first. T003 before every `[REVIEW]` task.
- US1: T004, T005 after T003; T006, T007 after 048 phase 3; T008 after 048 phase 4; T009 after 048 phase 5.
- US2: T010, T011 need nothing; T012, T013 after T011; T014 after T001; T015 after spec 004; T016 outside this repository; T017 after T016.
- US3: T018, T019 after T005; T020, T021 after spec 011 T033 and 048 phase 6.
- US4: T022, T023 after T002 and T005; T024, T025 after T023; T026 after 048 phase 4; T027 after T037's answer or on its default; T028 after spec 002; T029, T030 after T003 and a bundle the owner produces; T031 after 048 phases 5 and 6.
- US5: T032 any time; T033 after T005 and 048 phase 4; T034 after spec 027.

## Parallel opportunities

- T001 and T002 beside T003.
- US2 (T010 to T014) needs no review and runs beside the whole of US1.
- T032 beside anything.

## Implementation strategy

1. MVP: T001, T010 to T014. Every launched Thread carries the marker, which needs no review.
2. Review (T003), then the reach host (T004, T005), drawn with 048 phase 3 (T006, T007).
3. Campaign to Spec (T022 to T025), drawn with 048 phase 4.
4. Findings and the bundle, as specs 011 and the owner's answers allow.
5. Gates.
