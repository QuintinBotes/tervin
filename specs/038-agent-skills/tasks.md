# Tasks: Agent Skills

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first.

**Gate**: T003 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the board
schema step for `roles.skills`, the three new IPC commands, and the `LaunchPreview` reshape.

**IPC rule**: a new or reshaped command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require, so a `[REVIEW]` host task whose
caller is a `[UI: after 048 phase N]` task commits with it.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Research (blocks every parser and table task)

- [ ] T001 Read the agentskills.io specification and record in `specs/038-agent-skills/research.md`, with the URL and the date read: the frontmatter fields, which are required, their length limits, and whether a folder may nest. Every bound in T006 cites a line of this. If the page cannot be read, the parser accepts `name` and `description` only and the bound is the one the spec proposes (`MAX_MEMBER_BYTES`), said so in the constant's comment.
- [ ] T002 In the same `research.md`, per host (Claude Code, Codex, Gemini CLI, any ACP agent in `crates/agent-runtime/src/registry.rs`): the directories it is documented to load skills from, the precedence when two share a name, and whether its event stream reports a loaded skill. Cite the vendor page and date for each; write "not confirmed" where none was found. Then, behind `TERVIN_LIVE_CLAUDE=1`, observe once whether a prompt line naming a skill makes `claude` load it (the Claude stream init's `skills` array is the evidence), and write what was and was not seen.

## Phase 2: Foundational

- [ ] T003 Write `specs/038-agent-skills/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) `roles.skills` as the next free board schema step and its migration (existing Roles read back with an empty list, so no launch changes on upgrade); (b) `skills_list` (read-only, returns the discovery result and per-project consent), `skills_consent_record` (takes the digest the person was shown, refuses if it no longer matches what is on disk) and `skills_consent_forget`; (c) the `kv` key `skills.consent:<canonical root>` and the rule that `Stale` acts as `Unasked`; (d) `LaunchPreview.skills: { named, unresolved: [{ name, reason }] }` and the prompt line; (e) the scan test that holds `skills.rs` to no write and no process route; (f) that nothing in a skill folder is copied, linked, executed or sent. Record findings and resolutions in the same file.
- [ ] T004 [P] Failing unit tests in a new `crates/agent-runtime/src/skills.rs`: `a_skill_md_with_name_and_description_parses`, `a_skill_md_without_frontmatter_is_a_problem_naming_the_file`, `a_skill_md_without_a_name_is_a_problem_naming_the_field`, `unknown_frontmatter_fields_are_kept_as_text_and_not_interpreted`, `the_digest_covers_every_file_read_keyed_by_relative_path`, `a_skipped_file_is_in_the_digest_as_the_sentence_saying_why`, `a_host_without_a_row_in_the_table_claims_no_skill`, `every_host_row_cites_a_page_and_a_date`, and `no_route_here_writes_or_runs_anything` in the shape of `crates/block-engine/src/workspace_dir.rs:1903`, scanning `skills.rs` before its test module.
- [ ] T005 Add `serde_norway` and `sha2` to `crates/agent-runtime/Cargo.toml` at the versions `crates/block-engine/Cargo.toml` pins (`0.9.42`, `0.11.0`), with the comment on `serde_norway` that `block-engine` carries.
- [ ] T006 Implement `crates/agent-runtime/src/skills.rs`: `Skill { name, description, folder, origin, script_count, digest, extra_frontmatter }`, `SkillOrigin { User { host }, Plugin { host, plugin }, Project }`, `Problem { path, reason }`, `Discovered { skills, problems, searched, partial }`, `discover(project_root, home)`, `HOST_SKILL_DIRS` (from T002, each row citing page and date in the form of `instructions::VERIFIED_AGAINST`), and `Loadability { Reported, FoundInDocumentedDir, NotInDirThisHostReads, NotConfirmed }`. Bounds, each a constant with its reason: `MAX_SKILL_MD_BYTES` reusing 256 KiB for the reason `MAX_MEMBER_BYTES` gives; files per folder, skills per root and depth from T001. Directory symlinks are not followed; a file symlink is confined to its skill folder after resolution, as `workspace_dir.rs` confines `.tervin/`. `pub mod skills` in `crates/agent-runtime/src/lib.rs`; named in `docs/ARCHITECTURE.md` in the same commit (bound by `ui/src/lib/docs.cratemap.test.ts`). T004 passes.

**Checkpoint**: discovery is a tested pure read; nothing calls it.

---

## Phase 3: User Story 1 - Every skill is listed with where it came from (Priority: P1) MVP

- [ ] T007 [P] [US1] Failing tests in a new `crates/agent-runtime/tests/skill_discovery.rs` against a temporary home and project: `a_skill_is_listed_with_the_directory_it_was_read_from`, `a_skill_md_without_a_name_is_reported_and_not_listed_as_a_skill`, `two_skills_with_one_name_are_both_listed_and_neither_wins`, `a_skill_with_scripts_says_how_many_and_that_none_is_run`, `no_skill_anywhere_names_the_directories_searched`, `a_skill_folder_linked_out_of_its_root_is_reported_and_not_read`, `a_root_over_its_skill_bound_is_listed_as_partial`, `an_unreadable_home_is_said_and_project_skills_still_list`, and `discovery_over_fifty_skills_creates_modifies_and_executes_nothing` (SC-001: the tree's bytes and mtimes before and after, and a script under `scripts/` that would write a file, absent afterwards).
- [ ] T008 [US1] Make T007 pass in `skills.rs`; no new public symbol beyond T006's.
- [ ] T009 [REVIEW] [US1] `skills_list` in `crates/tervin-app/src/commands.rs` beside `project_instructions` (`:3554`), off the UI thread with `blocking`, `home` from `dirs::home_dir()` as there; registered in `crates/tervin-app/src/lib.rs`; `skillsList()` in `ui/src/lib/api.ts`. Commits with T011.
- [ ] T010 [US1] [UI: after 048 phase 6] Failing tests in `ui/src/surfaces/settings/settings.skills.dom.test.tsx`: `each_skill_row_says_which_host_or_project_it_came_from`, `a_problem_row_names_the_file_and_the_missing_field`, `two_rows_with_one_name_each_say_the_other_exists`, `a_scripts_count_says_tervin_runs_none_of_them`, `no_skill_found_names_the_directories_looked_in`, `a_partial_list_says_it_is_partial`.
- [ ] T011 [US1] [UI: after 048 phase 6] A "Skills" group in Settings, Agent tools (048 T089), over `skillsList()`, strings in `ui/src/lib/strings.ts`. T010 passes.

---

## Phase 4: User Story 2 - A host says which skills it can load, and how Tervin knows (Priority: P1)

- [ ] T012 [P] [US2] Failing tests in `crates/agent-runtime/tests/skill_discovery.rs`: `a_skill_in_one_hosts_directory_is_not_claimed_loadable_by_another`, `an_unconfirmed_host_says_tervin_has_not_confirmed_where_it_loads_skills_from`.
- [ ] T013 [US2] Implement `loadability(skill, runtime_id) -> Loadability` in `skills.rs` from `HOST_SKILL_DIRS`. T012 passes.
- [ ] T014 [US2] Failing test in `crates/agent-runtime/src/claude/` (the normaliser's tests): `a_skill_named_in_the_init_event_is_marked_reported_by_the_host`, from a copy of `tests/fixtures/claude_stream_sample.jsonl` with one name in `skills`. Then read the init's `skills` into the Thread's state as reported names; a field this build does not recognise goes to `runtime.unclassified`, never dropped. Only if T002 observed the array being filled; otherwise this task is closed as "not observed" with the reason.
- [ ] T015 [US2] Failing test then implementation: `skills: CapabilityLevel` on `Capabilities` (`crates/tervin-core/src/capability.rs:99`), in `unknown()`, `generic_terminal()` and `entries()`; each adapter declares it (`Partial` with "found in a directory this host is documented to read; not observed loaded" where T002 confirmed a row, `Unsupported` with what to do instead otherwise); `skills` in `interface Capabilities` in `ui/src/lib/api.ts` and every full `Capabilities` literal in `ui/src` tests, in one commit (bound by `the_capability_panel_lists_every_field_the_type_declares`). `crates/tervin-app/tests/capability_surface.rs` `every_capability_a_runtime_declares_absent_says_why` passes with the new field.
- [ ] T016 [US2] [UI: after 048 phase 7] Failing test `a_threads_inspector_lists_skills_its_host_can_load_and_says_how_tervin_knows` in `ui/src/components/threadpanel.skills.dom.test.tsx`; implement the filter in `ThreadPanel.tsx` as 048 T097 redraws it.

---

## Phase 5: User Story 3 - A Role names skills and the launch says what became of each (Priority: P2)

- [ ] T017 [REVIEW] [US3] Failing tests in `crates/tervin-work/src/store.rs` (after T003): `a_role_keeps_the_skills_it_names_across_a_reopen`, `a_board_file_before_the_skills_step_upgrades_and_every_role_names_none`.
- [ ] T018 [REVIEW] [US3] Implement `Role.skills: Vec<String>` as the next free board schema step in `crates/tervin-work/src/store.rs` and `model.rs`; `RoleDraft` takes `skills`; update the schema paragraph in `docs/ARCHITECTURE.md` in the same commit. Coordinate the step number with specs 002, 012 and 030. T017 passes.
- [ ] T019 [REVIEW] [US3] Failing tests in `crates/tervin-app/tests/task_launch.rs` (after T003 and spec 005 T005): `a_launch_naming_two_loadable_skills_carries_one_line_naming_both`, `a_launch_naming_a_skill_the_host_cannot_load_says_so_before_it_starts`, `a_launch_anyway_records_the_unresolved_name_in_the_run`, `a_skill_deleted_between_preview_and_launch_is_reported_unresolved`, `attaching_a_skill_writes_nothing_under_any_host_directory` (SC-004: every host skill directory in the fixture byte-identical before and after).
- [ ] T020 [REVIEW] [US3] Implement in `crates/tervin-app/src/work.rs`: `launch_prompt` (`:3794`) takes the resolved skill names and writes one line after the Role's instructions; `LaunchPreview.skills` and `ui/src/lib/api.ts`; the Run's `intent` names unresolved skills. A project skill is resolved only under `Consent::Given` (US4). Commits with T021. T019 passes.
- [ ] T021 [US3] [UI: after 048 phase 4] Failing test `the_launch_lists_named_skills_and_each_unresolved_one_with_its_reason` in `ui/src/components/launchmodal.dom.test.tsx`; implement the lines in `LaunchModal.tsx` as 048 T067 rebuilds it.
- [ ] T022 [US3] [UI: after 048 phase 6] The Roles editor gains a skill picker over `skillsList()`, offering only parsed skills and, for project skills, only consented ones. Test in `ui/src/surfaces/settings/settings.roles.dom.test.tsx`: `a_role_offers_only_parsed_and_consented_skills`.

---

## Phase 6: User Story 4 - A project's skills wait for consent to their bytes (Priority: P2)

- [ ] T023 [REVIEW] [US4] Failing tests in a new `crates/tervin-app/tests/skills_consent.rs` against a real temporary repository (after T003): `a_project_skill_is_not_named_in_a_prompt_until_its_bytes_are_consented`, `a_changed_byte_in_a_script_makes_consent_stale` (SC-002), `a_pull_that_rewrites_a_skill_makes_its_consent_stale` (a real `git pull` from a second clone), `consent_to_skills_and_consent_to_tervin_dir_are_independent`, `a_consent_recorded_against_a_digest_no_longer_on_disk_is_refused`, `forgetting_consent_returns_to_unasked`. In `skill_discovery.rs`: `a_changed_byte_in_a_script_changes_the_digest`.
- [ ] T024 [REVIEW] [US4] Implement in `crates/tervin-app/src/state.rs`: `SKILLS_CONSENT_PREFIX = "skills.consent:"` beside `WORKSPACE_CONSENT_PREFIX` (`:2017`), the key canonicalised as `consent_key` does, and `read_consent`/`record_consent`/`forget_consent` generalised over the key rather than copied; `skills_consent_record` and `skills_consent_forget` in `commands.rs`, registered in `lib.rs`, with `api.ts` callers. Commits with T025. T023 passes.
- [ ] T025 [US4] [UI: after 048 phase 6] Failing tests in `settings.skills.dom.test.tsx`: `a_project_skill_without_consent_reads_not_consented_and_cannot_be_attached`, `the_consent_sheet_lists_every_file_with_its_size`, `a_stale_skill_says_its_bytes_differ_from_the_ones_consented_to`, `a_project_skill_row_says_the_host_may_load_it_whatever_is_decided_here`. Implement the sheet on the 048 Dialog.

---

## Phase 7: Documents

- [ ] T026 [P] `docs/AGENTS.md`: a Skills section (what is read, the host table and its citations, what Tervin never does). `SECURITY.md`: one paragraph under the `.tervin/` section saying skills arrive with a clone, consent is over their bytes, a host may load them regardless, and the YAML parser's known gap now also reads skill folders.
- [ ] T027 [P] `docs/ARCHITECTURE.md`: the `skills.rs` row (if not already written by T006) and why discovery is in `agent-runtime` beside `instructions.rs` rather than in `block-engine`.

---

## Phase 8: Owner questions

- [ ] T028 [BLOCKED: owner] Is consent that cannot stop a host loading a project skill worth asking for? Default: yes; it governs what Tervin names in a prompt, and the row says the limit.
- [ ] T029 [BLOCKED: owner] `skill_profile`: retire it, or make it a named set of skills? Default: leave it stored and unread; no task here touches it.
- [ ] T030 [BLOCKED: owner] May a Task name skills of its own? Default: no, a Task inherits its Role's; no Task column is added.
- [ ] T031 [BLOCKED: owner] Settings section or a panel beside the Thread? Default: Settings (T011), with the per-Thread filter in the Thread inspector (T016).

---

## Phase 9: Gates

- [ ] T032 `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files.
- [ ] T033 `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`docs.cratemap.test.ts` for T006, `ipc.registered.test.ts` for T009, T020, T024, `the_capability_panel_lists_every_field_the_type_declares` for T015).
- [ ] T034 Real window, after 048 phase 6: Settings lists a skill from `~/.claude/skills/` and one from a cloned project; the project one reads "not consented" until consented; a Role naming it launches with the line in the preview. Write what was and was not seen.

---

## Dependencies and execution order

- T001, T002 first; T004 and T006 need both. T003 before every `[REVIEW]` task.
- US1: T007, T008 after T006; T009 after T003; T010, T011 after 048 phase 6.
- US2: T012, T013 after T006; T014 after T002; T015 after T013; T016 after 048 phase 7.
- US3: T017, T018 after T003; T019, T020 after T018 and spec 005 T005; T021 after 048 phase 4; T022 after spec 005 T026 and 048 phase 6.
- US4: T023, T024 after T003 and T006; T020's project-skill rule needs T024.

## Parallel opportunities

- T004 beside T003. T007 beside T012. T017 (tervin-work) beside T023 (tervin-app). T026 beside T027.

## Implementation strategy

1. Research (T001, T002): nothing is claimed of a host until a page or an observation says it.
2. MVP: T004 to T011. Settings lists every skill with its origin, read-only.
3. Loadability and the capability row (T012 to T016).
4. Review (T003), then consent (T023 to T025) before the Role and launch half (T017 to T022), so a project skill is never named before consent exists.
5. Gates.
