# Tasks: Agent Skills

**Input**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md),
[review-gate.md](review-gate.md). Brought up to the tree on 2026-11-19 (`4ee9e946`): spec 048 is
finished, so every former `[UI: after 048 phase N]` gate is open, and specs 012, 005, 001, 002, 030
and 054 have merged.

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and is watched failing first.

**Gate**: T003 writes `review-gate.md` and runs the review (read-only Codex, `codex exec --sandbox
read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: part A, the board
schema (`roles.skills`); part B, `skills_list`; part C, consent and `skills_consent`. At most three
rounds per part; a part with no GO after round 3 is taken out and its tasks are deferred with the
findings. Only what a GO covers is built.

**IPC rule**: a new or reshaped command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require.

**Status words**: `[x]` done, with what holds it; `BLOCKED` with what it waits on and who
unblocks it; `DEFERRED` with the reason and who takes it up.

---

## Phase 1: Research

- [x] T001 Read the agentskills.io specification; record the URL, the date read, the frontmatter fields, which are required, their limits and whether a folder may nest. **Done** in `research.md` (read 2026-11-19, `agentskills.io/specification` and the client-implementation guide). Every bound in `skills.rs` cites its source.
- [x] T002 Per host (Claude Code, Codex, Gemini CLI, Copilot CLI, Muse, the generic agents): documented directories, precedence, and whether the stream reports a loaded skill, each with page and date or "not confirmed"; then observe once, behind `TERVIN_LIVE_CLAUDE=1`, whether a prompt naming a skill makes `claude` load it. **Done** in `research.md`. Observed on 2026-11-19: Codex 0.169.0's `skills/list` over a real `codex app-server` pipe (reads `.agents/skills` in both places and `$CODEX_HOME/skills`, not `.claude/skills`); Claude Code 2.1.328's init `skills` array (`a_project_skill_tervin_finds_is_in_the_real_claude_init_skills`, run once: lists the project's `.claude/skills` skill and not its `.agents/skills` one; one `haiku` turn whose prompt named the skill made a `Skill` tool call naming it). Gemini CLI and Copilot CLI were not on PATH: documentation only.

## Phase 2: Foundational

- [x] T003 Write `review-gate.md` and run the review before every `[REVIEW]` task. **Done**: plan in `review-gate.md`, briefs in `docs/superpowers/plans/2026-11-19-038-review-brief*.txt`, verdicts in `reviews/round1.md` to `round3.md`. Every part ended NO-GO: C was taken out after round 2, A and B after round 3, at the cap. Nothing protected is built.
- [x] T004 [P] Failing unit tests in `crates/agent-runtime/src/skills.rs`: `a_skill_md_with_name_and_description_parses`, `a_skill_md_without_frontmatter_is_a_problem_naming_the_file`, `a_skill_md_without_a_name_is_a_problem_naming_the_field`, `a_name_outside_the_specifications_characters_is_a_problem`, `unknown_frontmatter_fields_are_kept_as_text_and_not_interpreted`, `the_digest_covers_every_file_read_keyed_by_relative_path`, `a_folder_over_a_bound_is_a_problem_the_project_digest_covers` (the plan's "skipped file in the digest" claim: a folder Tervin did not read whole is a problem, never a listed skill with a gap), `a_host_without_a_row_in_the_table_claims_no_skill`, `every_host_row_cites_a_page_and_a_date`, `no_route_here_writes_or_runs_anything`. Round 1 added `the_frontmatter_is_parsed_and_shown_as_written_trailing_lines_included`, `a_description_is_counted_as_written`, `a_name_outside_tervins_rule_says_the_rule_is_tervins`. **Done**: watched failing against a stub (8 of 10 failed; the two that passed were the table and route checks, which need no implementation).
- [x] T005 `serde_norway` 0.9.42, `sha2` 0.11.0 and `rustix` 1.1.4 (`fs`) in `crates/agent-runtime/Cargo.toml`, at `block-engine`'s versions, with the reason for each. **Done**: the lockfile gains no package.
- [x] T006 Implement `skills.rs`: `Skill`, `Scope`, `Problem`, `Searched`, `DirState`, `Discovered`, `discover(project_root, home)`, `HOST_SKILL_DIRS`, `Loadability`, the bounds, the link rule. `pub mod skills`; named in `docs/ARCHITECTURE.md` in the same commit (`docs.cratemap.test.ts`). **Done.** Departure from the old task text: origin is a scope and a skills directory with `read_by`, not `User { host }` (plan.md, "Where the spec is wrong", 2); no `Plugin` origin (T036).

**Checkpoint**: discovery is a tested pure read.

---

## Phase 3: User Story 1 - Every skill is listed with where it came from (P1) MVP

- [x] T007 [P] [US1] Failing tests in `crates/agent-runtime/tests/skill_discovery.rs`: `a_skill_is_listed_with_the_directory_it_was_read_from`, `a_skill_md_without_a_name_is_reported_and_not_listed_as_a_skill`, `two_skills_with_one_name_are_both_listed_and_neither_wins`, `a_skill_with_scripts_says_how_many_and_that_none_is_run`, `no_skill_anywhere_names_the_directories_searched`, `a_skill_folder_linked_out_of_its_root_is_reported_and_not_read`, `a_users_own_linked_skill_folder_is_followed`, `a_root_over_its_skill_bound_is_listed_as_partial`, `an_unreadable_home_is_said_and_project_skills_still_list`, `discovery_over_fifty_skills_creates_modifies_and_executes_nothing` (SC-001: bytes and mtimes of both trees before and after, and an executable script that would leave a file). Round 1 added `a_hidden_link_in_a_projects_skills_is_named_and_not_read`, `a_users_directory_inside_the_project_is_read_once_as_the_projects`, `a_folder_claude_code_reserves_is_not_claimed_for_it`, `a_directory_past_its_entry_bound_is_partial`, `a_listing_stops_reading_at_its_byte_budget_and_says_so`, `a_file_name_that_is_not_utf8_is_a_problem_and_never_collides_with_another` (returns early on APFS, which refuses such a name), `a_whole_project_listing_says_so_and_a_problem_makes_it_partial`. **Done**: the first fifteen watched failing against the stub (13 of 15); the project-link refusal mutation-checked (made to follow: `a_skill_folder_linked_out_of_its_root_is_reported_and_not_read` failed). The round 1 tests were written with their fixes, then mutation-checked in one run with six fixes undone: the reserved-name, hidden-link, inside-project and byte-budget tests failed. Not shown failing: the entry-bound test (undoing the read's `take` leaves the count check, which still marks the directory partial; the test holds the state, not how many entries were read) and the UTF-8 test (APFS refuses such a name, so it returns early on this machine).
- [x] T008 [US1] T007 passes in `skills.rs`. **Done.**
- [x] T009 [REVIEW] [US1] `skills_list` in `crates/tervin-app/src/commands.rs` beside `project_instructions`, over a pure `skills_view(root, home)`; registered in `lib.rs`; `skillsList()` in `ui/src/lib/api.ts`. **Done** on `feat-skills` (2026-12-17) under the revisit in `review-gate.md`: `the_skills_view_carries_no_file_body`. The view carries `project_key` so a list read for another project is never drawn as this one's.
- [x] T010 [US1] `ui/src/surfaces/settings/settings.skills.dom.test.tsx`: the six claims, plus `every_searched_state_is_drawn_inside_project_included` and `a_list_read_for_another_project_is_not_drawn_as_this_ones` (round 3's two window findings). **Done**, all eight watched failing first.
- [x] T011 [US1] A "Skills" group in Settings, Agent tools (`ui/src/surfaces/settings/skills.tsx`, strings in `strings.ts`, the group in `useSettings.ts`), keyed by the project root and re-read on a switch; `SECTION_COUNT` 17 and the census in `empty.dom.test.tsx` moved with it. **Done.** The `skills` capability rose to `Partial` for a cited host in the same commit (`a_host_the_table_cites_reads_partial_and_every_other_claims_no_skill`).

---

## Phase 4: User Story 2 - A host says which skills it can load, and how Tervin knows (P1)

- [x] T012 [P] [US2] `a_skill_in_one_hosts_directory_is_not_claimed_loadable_by_another`, `an_unconfirmed_host_says_tervin_has_not_confirmed_where_it_loads_skills_from` in `skill_discovery.rs`. **Done**, watched failing with T007.
- [x] T013 [US2] `loadability(skill, runtime_id)` from `HOST_SKILL_DIRS`. **Done.**
- [x] T014 [US2] Claude Code's init `skills` read into `SessionMetadata.skills` (`#[serde(default)]`) as names the host reported, with `string_array`, namespaced names kept. **Done** on `feat-skills` (2026-12-17): the DEFERRED reason was that no review covered the reshape, and the revisit (`review-gate.md`, "T014") did. Test: `init_skills_are_read_into_the_session_metadata_as_names_the_host_reported`, watched failing (did not compile). Found, not used, so the capability stays `Partial`.
- [x] T015 [US2] `skills: CapabilityLevel` on `Capabilities` (`crates/tervin-core/src/capability.rs`), in `unknown()`, `generic_terminal()` and `entries()`; every adapter declares it through `agent_runtime::skills::capability(runtime_id)`; the ACP adapter per agent, not per protocol; `skills` in `interface Capabilities` in `api.ts`, every full literal in `ui/src` tests, and `CAPABILITY_IN_PROSE` in `docs.changelog.test.ts`, in one commit. **Done, as `Unsupported` on every runtime** (raised to `Partial` for a cited host with T011 on 2026-12-17; the test is now `a_host_the_table_cites_reads_partial_and_every_other_claims_no_skill`): no surface lists a skill once part B was taken out, so none may read as `Partial`; the reason for a host the table cites names its directories, and the others say Tervin has not confirmed them. Test: `no_runtime_claims_skills_while_tervin_lists_none` in `crates/tervin-app/tests/capability_surface.rs`, watched failing with a cited host made `Partial`. No capability-field review, as spec 030 added `steer` and `channel_relay`.
- [x] T016 [US2] A Thread's Skills line in `ThreadPanel.tsx`, read on a press: each skill found where this Thread's host is documented to look, "found on disk" or "reported by the host" at the level of the name (two folders of one name are said to be two, review T014-2), a reported name not on disk, and a skill this host does not read. Tests in `ui/src/components/threadpanel.skills.dom.test.tsx`: `a_threads_inspector_lists_skills_its_host_can_load_and_says_how_tervin_knows`, `a_skill_the_host_did_not_report_is_found_on_disk_only`, `a_host_with_no_row_claims_no_skill`. **Done**, all three watched failing first.

---

## Phase 5: User Story 3 - A Role names skills and the launch says what became of each (P2)

- [x] T017 [REVIEW] [US3] Failing tests in `crates/tervin-work/src/store.rs`: `a_role_keeps_the_skills_it_names_across_a_reopen`, `a_board_file_before_the_skills_column_reads_every_role_as_naming_none` (step 10 on a file stamped 9), `a_role_edit_that_left_skills_alone_keeps_another_windows_save_of_them` (#292's merge); in `crates/tervin-app/tests/roles_and_what_a_delete_costs.rs`: `a_role_naming_a_skill_outside_tervins_rule_is_refused_by_name`, `a_role_naming_one_skill_twice_is_refused` (and 33 names), `a_draft_without_skills_is_refused_and_erases_nothing`. **Done** on `feat-skills` (2026-12-17), each watched failing (none compiled before the field).
- [x] T018 [REVIEW] [US3] `Role.skills`, board schema **step 10** (`roles_skills_step`, the batch too, `SCHEMA_VERSION` 10; the development-stamp shortcut the old plan had is gone, since the board now numbers its steps), `save_role_over` merging `skills` like `tools`, `RoleDraft.skills` required, `checked_skills` (Tervin's name rule, no name twice, `MAX_ROLE_SKILLS` 32, `role_skills_refused`); CLAUDE.md and ARCHITECTURE.md at schema 10. **Done**, in one commit with T022 (round 2, A-1).
- [x] T019 [REVIEW] [US3] Launch tests in `crates/tervin-app/tests/task_launch.rs`: `a_launch_naming_two_loadable_skills_carries_one_line_naming_both`, `a_launch_naming_a_skill_the_host_cannot_load_says_so_before_it_starts`, `a_launch_anyway_records_the_unresolved_name_in_the_run`, `a_skill_deleted_between_preview_and_launch_is_reported_unresolved`, `attaching_a_skill_writes_nothing_under_any_host_directory`, and from the revisit review `a_skill_replaced_between_preview_and_launch_is_a_stale_preview` (D-4), `a_role_whose_skills_changed_after_the_preview_is_a_stale_preview` (D-1), `a_project_skill_of_the_same_name_leaves_the_name_unresolved` and `a_project_skill_in_the_launch_base_refuses_the_name_before_the_agent_starts` (D-2), `a_profile_that_moves_the_hosts_home_resolves_no_personal_skill` (D-3). **Done** on `feat-skills` (2026-12-17): the block (spec 005 T004/T005 and #254) is closed. All written before the code (none compiled); D-1's watched failing with the rest passing.
- [x] T020 [REVIEW] [US3] `resolve_skills` in `work.rs`: a name resolves only to the user's own skill in a directory the launched host is documented to read, with no project folder of that name from the project to the repository's top, no container and no profile moving `HOME`, `CLAUDE_CONFIG_DIR` or `CODEX_HOME`. `launch_prompt` writes one `Skills: [..]` line of resolved names before the Role's instructions; `LaunchPreview.skills`; `unresolved_skills` in the Run's intent; resolved again before the claim and in the checkout before the agent starts; the board's claim compares a Role's skills. **Done.**
- [x] T021 [US3] `the_launch_lists_named_skills_and_each_unresolved_one_with_its_reason` and `a_role_naming_no_skill_draws_no_skills_row` in `launchmodal.dom.test.tsx`; the list under the Role picker in `LaunchModal.tsx`. **Done**, watched failing first.
- [x] T022 [US3] The Roles editor's Skills field over `skillsList()`: the named skills in order, a stored name not among the user's own drawn "not found", a picker offering the user's own parsed skills only, and the note that a project's skills are not offered. The form sends the stored list on every save. Tests in `settings.roles.dom.test.tsx`: `saving_a_roles_colour_keeps_the_skills_it_names`, `the_picker_offers_the_users_own_skills_and_no_project_skill`, `a_named_skill_not_on_disk_is_drawn_not_found`. **Done**, watched failing first; implementation drafted by Codex (`gpt-6.3-astra`) from these tests and read here.

---

## Phase 6: User Story 4 - A project's skills wait for consent to their bytes (P2)

- [ ] T023 [BLOCKED: owner, T028's second half, re-checked 2026-12-22: what a consent sheet must show of a script, a reference and a binary asset has no answer, and T028's decided default is that no consent is built until it has one] [REVIEW] [US4] Failing tests in a new `crates/tervin-app/tests/skills_consent.rs` against a real temporary git repository and a real `block_engine::Store`: `a_project_skill_consent_is_given_for_the_bytes_it_was_shown`, `a_changed_byte_in_a_script_makes_consent_stale` (SC-002), `a_pull_that_rewrites_a_skill_makes_its_consent_stale` (a real `git pull` from a second clone), `consent_to_skills_and_consent_to_tervin_dir_are_independent`, `a_consent_recorded_against_a_digest_no_longer_on_disk_is_refused`, `a_listing_that_is_not_whole_cannot_be_consented_to`, `a_consent_for_another_project_is_refused`, `forgetting_consent_returns_to_unasked`. `a_changed_byte_in_a_script_changes_the_digest` in `skill_discovery.rs` is done. Part C.
  - DEFERRED: part C taken out after review round 2 (`reviews/round2.md`, C-1 to C-7; plan.md, "Review rounds"). C-1 needs a decision on what a consent sheet must show of a skill's files before consent is revisited (put to the owner with T028); C-4 and C-7 are issues #289 and #290. Taken up by whoever revisits consent after that decision.
  - BLOCKED: owner (checked 2026-12-18). #289 and #290 are closed, but T028's answer builds no consent sheet, so C-1 (what a sheet must show of a skill's script, reference and binary asset) is still the owner's.
- [ ] T024 [BLOCKED: owner, with T023] [REVIEW] [US4] `SKILLS_CONSENT_PREFIX` beside `WORKSPACE_CONSENT_PREFIX`, the four consent functions generalised by prefix with the existing four as wrappers; **one** command, `skills_consent(project, granted, digest)`, registered with its `api.ts` caller; `SkillsView` gains `consent` and `project_key`. Commits with T025. Part C.
  - DEFERRED: part C taken out after review round 2 (`reviews/round2.md`, C-1 to C-7; plan.md, "Review rounds"). C-1 needs a decision on what a consent sheet must show of a skill's files before consent is revisited (put to the owner with T028); C-4 and C-7 are issues #289 and #290. Taken up by whoever revisits consent after that decision.
  - BLOCKED: owner (checked 2026-12-18). #289 and #290 are closed, but T028's answer builds no consent sheet, so C-1 (what a sheet must show of a skill's script, reference and binary asset) is still the owner's.
- [ ] T025 [BLOCKED: owner, with T023] [US4] In `settings.skills.dom.test.tsx`: `a_project_skill_without_consent_reads_not_consented_and_cannot_be_attached`, `the_consent_sheet_lists_every_file_with_its_size`, `a_stale_skill_says_its_bytes_differ_from_the_ones_consented_to`, `a_project_skill_row_says_the_host_may_load_it_whatever_is_decided_here`, `a_listing_that_is_not_whole_says_which_folders_stop_consent`. The sheet on the stock Dialog. Part C.
  - DEFERRED: part C taken out after review round 2 (`reviews/round2.md`, C-1 to C-7; plan.md, "Review rounds"). C-1 needs a decision on what a consent sheet must show of a skill's files before consent is revisited (put to the owner with T028); C-4 and C-7 are issues #289 and #290. Taken up by whoever revisits consent after that decision.
  - BLOCKED: owner (checked 2026-12-18). #289 and #290 are closed, but T028's answer builds no consent sheet, so C-1 (what a sheet must show of a skill's script, reference and binary asset) is still the owner's.

---

## Phase 7: Documents

- [x] T026 [P] `docs/AGENTS.md`: a Skills section (what is read, the host table, what a Role and a launch do with a name, what Tervin never does). `SECURITY.md`: the YAML parser's known gap now also reads every `SKILL.md`'s frontmatter. **Done** with T020.
- [x] T027 [P] `docs/ARCHITECTURE.md`: why discovery is in `agent-runtime` beside `instructions.rs`, the table as the one list, the link rule, the name rule. **Done** with T006.

---

## Phase 8: Owner questions

- [x] T028 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** was BLOCKED: owner. Is consent that cannot stop a host loading a project skill worth asking for, and (review round 2, C-1) what must a consent sheet show of a skill's script, reference and binary asset for a grant to be consent to their bytes? Default the plan builds on: yes to the first; for the second, none is built, so no project skill is offered anywhere until it is answered.
- [x] T029 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** was BLOCKED: owner. `skill_profile`: retire it, or make it a named set of skills? Default: leave it stored and unread; no task here touches it.
- [x] T030 **Decided 2026-12-10 by the owner: no.** was BLOCKED: owner. May a Task name skills of its own? Default: no, a Task inherits its Role's; no Task column.
- [x] T031 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** was BLOCKED: owner. Settings group or a panel beside the Thread? Default: the Settings group (T011), with the per-Thread filter in the Thread inspector (T016).

---

## Phase 9: Gates

- [x] T032 `cargo +1.97.1 fmt`, `cargo clippy -p <touched crates> --all-targets -- -D warnings`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files. **Done** on the last commit: `cargo +1.97.1 fmt --check` clean on the three touched crates; `cargo clippy -p agent-runtime -p tervin-core -p tervin-app --all-targets -- -D warnings` clean; the sweep, run with `bash`, found nothing over the files changed since `4ee9e946`.
- [x] T033 The touched crates' `--lib` tests, every touched test file, `capability_surface.rs`, `nothing_leaves_this_machine.rs`, the consistency tests (`docs.cratemap.test.ts`, `ipc.registered.test.ts`, `exports.reachable.test.ts`, `empty.dom.test.tsx`, `SECTION_COUNT`), `pnpm exec vitest run ui/src/*.test.ts ui/src/lib ui/src/design` and the touched UI directories, `pnpm lint`, `pnpm typecheck`. The full workspace suites are the coordinating session's, run one at a time. **Done** on the last commit: `--lib` for tervin-core (97), agent-runtime (692) and tervin-app (424); `skill_discovery.rs` (28), `capability_surface.rs` (17), `nothing_leaves_this_machine.rs` (5); vitest over `ui/src/*.test.ts ui/src/lib ui/src/design` and the touched test files and directories, 2,762 tests, after `docs.citations.test.ts` was given `SKILL.md` as a format's filename rather than a document; `pnpm lint`; `pnpm typecheck`. No command was added, so the IPC and module-count tests had nothing new to bind beyond `docs.cratemap.test.ts`, which passed with the module. The workspace-wide suites were not run here; they are the coordinating session's.
- [ ] T034 [PARTLY SEEN: the e2e build in its own window on a locked screen, 2026-12-22, scratch profile, screenshots read. Seen: Settings lists a skill from `~/.claude/skills` and one from a cloned project. LEFT: "not consented", which is not drawn until T023 to T025 are built.] Real window: Settings lists a skill from `~/.claude/skills` and one from a cloned project; the project one reads "not consented" until consented. BLOCKED: a person at the real window, for the listing half; "not consented" is not drawn until T023 to T025 are built.

## New tasks

- [x] T035 Read Codex's `skills/list` (app-server) as "reported by the host" for Codex Threads. **Built 2026-12-22**: `Shared::read_skills` in `codex/app_server.rs` asks once the first turn is started and again on `skills/changed`, off the turn, and fills `SessionMetadata.skills`, which T016's line already draws as "reported by the host"; so no new loadability arm. A skill turned off in Codex is not reported, and a list Codex can no longer give is dropped. Tests in `tests/codex_app_server.rs`, on the fake peer over a real pipe, watched failing first: `the_skills_codex_lists_for_the_threads_directory_are_the_ones_the_host_reported`, `a_change_codex_announces_replaces_the_skills_and_adds_no_row`, `skills_codex_can_no_longer_list_are_not_kept_as_reported`; `the_codex_app_server_contract_tervin_depends_on_still_exists` holds both names against the installed Codex (0.179.0). Not run against a live Codex Thread.
- [ ] T036 Plugin skills (Claude Code's `<plugin>/skills/`, Gemini CLI's extensions). DEFERRED to spec 004 (plugin bundles): which plugin is enabled, and which skill directories its manifest names, is plugin configuration Tervin would have to interpret. **Claude half built in spec 004 (2026-12-17):** a Claude plugin's skills are the directory names under the install path `claude plugin list --json` reports, drawn in that plugin's row; Codex reports no install path, and Gemini CLI's extensions are not read. **Codex half closed 2026-12-22 by T035**: `skills/list` includes the skills of its plugins (`pluginId` in its schema), so a Codex Thread names them. BLOCKED for what is left, Gemini CLI's extensions: no `gemini` is installed on this Mac, so neither its list of enabled extensions nor a skill it loads from one can be observed; the owner installs it or drops the row.

---

## Dependencies and execution order

- T001, T002 before T004 to T006. T003 before every `[REVIEW]` task.
- US1: T007, T008 after T006; T009 and T011 together, under part B's GO.
- US2: T012, T013 after T006; T015 after T013; T016 after T009.
- US3: T017, T018 under part A's GO; T019 to T021 blocked on spec 005 and #254; T022 after T018 and T024.
- US4: T023 to T025 under part C's GO.
