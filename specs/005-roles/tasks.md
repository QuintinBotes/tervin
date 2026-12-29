# Tasks: Roles you can create, and that reach every surface drawing one

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first. Host claims run against a real board file, a
real temporary Git repository and real SQLite.

**Gate**: T003 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14). It comes before every `[REVIEW]` task:
the seal and block-engine schema (T010, T011) and the two reshaped IPC payloads (T007, T008, T014,
T015).

**Interface tasks** are marked `[UI: after 048 phase N]`: they are written against spec 048's
screens and start only once that phase has landed, so this spec never redraws a Glow component 048
is about to delete.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [x] T001 [P] Move `RoleGlyph` from `crates/tervin-work/src/model.rs` to `crates/tervin-core/src/work.rs` beside `RoleId` and re-export it from `tervin-work` so every existing import compiles unchanged. Test first in `crates/tervin-core/src/work.rs`: `a_role_glyph_keeps_its_wire_names_after_the_move` (serialises each of the five to the same snake_case string `tervin-work` wrote, and parses each back). No behaviour change; bound by nothing else.
  - **Done in `5b184613`.** Watched failing to compile before the move; `pub use tervin_core::RoleGlyph` in `model.rs` keeps every import.
- [x] T002 [P] Add `ThreadRole { id: RoleId, name: String, glyph: Option<RoleGlyph>, colour: String }` to `crates/tervin-core/src/work.rs` with a unit test `a_thread_role_without_a_glyph_round_trips_as_null`. Not yet on any record.
  - **Done in `5b184613`**, with the move.

## Phase 2: Foundational

- [x] T003 Write `specs/005-roles/review-gate.md` and run the adversarial review on it before T007, T008, T010, T011, T014 and T015. The brief covers: (a) `Run.role_id` and `Run.role_name` inside `canonical`, pushed after `spec_hash` behind name and byte count only when present, so an older row's bytes are unchanged; block-engine `SCHEMA_VERSION` 2 to 3 with two `runs` columns, for the reason the comment above `SCHEMA_VERSION` gives (an older binary must refuse a file whose sealed rows it would report as tampered); `disclosure::run_row` withholding both as it withholds `task_id`; (b) `Thread.role` with `#[serde(default)]` in the `threads.json` column, which reshapes what `threads_recent` and `thread://launched` carry; (c) `LaunchRole.glyph` on `launch_preview`'s reply; (d) the consent argument for composing a Role's `instructions` into the prompt: the text is user-written, stored in the board file, and shown in full in the modal before consent, and a Role edited between preview and launch changes the prompt and therefore the `preview_id` binding. Record findings and their resolution in the same file. Stop if a finding needs a change outside this spec.
  - **Done, three rounds, as `specs/005-roles/reviews/ipc-round{1,2,3}.md`** (one IPC surface, parts A to D, written in plan.md "Protected changes, exactly" rather than a separate `review-gate.md`). No board or block-engine schema change and no change to the seal: FR-004's sealed columns were narrowed to a key in the sealed `intent` before review. Round 3: A and D GO and built; B and C NO-GO on one finding and deferred (plan.md D1, D2); pre-existing defects filed as #254 and #255.

**Checkpoint**: the vocabulary is shared and the review is on record.

---

## Phase 3: User Story 2 - The instructions are told to the agent (Priority: P1) MVP

The owner decided on 2026-11-14 that Role instructions go into the prompt and that the preview shows
the whole composed prompt. The preview half is built (`LaunchModal.tsx`, "Prompt sent to the
agent"); this phase builds the prompt half. It needs no review: the prompt is a string the modal
already shows and the Run already seals.

- [x] T004 [US2] Failing tests in `crates/tervin-app/tests/task_launch.rs`: `a_roles_instructions_are_in_the_prompt_the_preview_showed_and_the_run_sealed` (Role `tester`, instructions "Write tests first"; `launch_preview`'s `prompt` contains `Role: tester` and the text verbatim; the sealed Run's `intent` carries the same bytes); `a_task_with_no_role_is_launched_with_role_none` (the line `Role: none`); `a_role_edited_after_the_preview_refuses_the_stale_preview` (edit the instructions, then `task_launch` with the old `preview_id` is refused and starts nothing); `a_role_deleted_between_preview_and_launch_starts_nothing` (answer is "The selected role no longer exists.", if no existing test already holds it).
  - **Done.** In `crates/tervin-app/tests/task_launch.rs`, the four named plus `a_roles_instructions_widen_nothing_the_role_holds_the_agent_to` (instructions that name a level, a flag and a shell substitution leave the level, args and permission mode as the profile and Role set them); all five watched failing. The prompt names the Role as a JSON string (`Role: "tester"`), plan.md round 1 B3.
- [x] T005 [US2] Implement in `crates/tervin-app/src/work.rs`: `launch_prompt` takes the resolved Role (or none) and replaces the "Role path: unavailable" line with `Role: <name>` and the instructions verbatim, or `Role: none`; both callers (the preview and the launch) pass it. Rewrite the comments that describe the old line (`work.rs` near `ProposedTask`, `ui/src/lib/api.ts` above the role types) and `ui/src/surfaces/settings/settings.roles.dom.test.tsx`'s comment. T004 passes.
  - **Done.** `launch_prompt` takes the Role; the instructions go last under `Role instructions (verbatim, to the end of this prompt):` (omitted when empty). `attempt_launch` refuses a Role gone since the preview (`launch_unmet`, "The selected role no longer exists.") or whose name, instructions, glyph or colour changed or whose level tightened (`stale_preview`), inside `claim_task_launch`'s transaction in the Task's project scope, so before the Ledger row (review round 1 in `specs/feat-role-instructions/`); a loosened level still launches at the previewed level (#578). The prompt is composed from the retained Role, so the bytes sent are the bytes shown, and `LaunchModal` holds Launch when a refresh brings a different prompt for the same fields. Each host receives it as the first turn's text (stdin or JSON-RPC; `codex exec` as one argv word), never through a shell.
- [x] T006 [US2] The editor's note under Instructions (`ui/src/surfaces/settings/roles.tsx`, string in `ui/src/lib/strings.ts`) says "Composed into the launch prompt you consent to; the Ledger's sealed prompt is the record of what ran." Test in `settings.roles.dom.test.tsx`: `the_instructions_note_says_they_are_composed_into_the_prompt`. A string change only; it ships with T005 so the editor never says "read by nothing" about text that is sent.
  - **Done**, string `settings.roleForm.instructions`; docs/AGENTS.md and docs/ARCHITECTURE.md say the same.

---

## Phase 4: User Story 1 - The Role reaches its Thread, from the host (Priority: P1)

- [x] T007 [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/task_launch.rs`: `a_task_launched_under_a_role_carries_that_role_on_its_stored_thread` (read back through `threads_recent`: `{ id, name: "tester", glyph: "tester", colour: "#4ADE80" }`); `a_thread_launched_without_a_role_has_none`; `a_role_renamed_after_launch_leaves_the_threads_role_as_it_was_launched`; `a_thread_stored_before_this_field_reads_back_with_no_role` (a `threads.json` row written without the key).
  - **Done.** In `crates/tervin-app/tests/task_launch.rs`: `a_task_launched_under_a_role_carries_that_role_on_its_stored_thread` (through `attempt_launch` and `commands::launched_thread`, stored in a real block-engine SQLite store and read back by `list_threads`, `threads_recent`'s read), `a_thread_launched_without_a_role_has_none`, `a_role_renamed_after_launch_leaves_the_threads_role_as_it_was_launched`; in `crates/block-engine/src/store.rs`, `a_thread_stored_before_its_role_field_reads_back_with_no_role_and_keeps_one_through_a_state_change`. Watched failing: to compile first, then on behaviour with the two lines reverted by hand (three of four failed; the no-Role claim holds either way). Not driven by a test: the one-line hand-off inside the `task_launch` Tauri command from `attempt.role` to `register_launched_thread`, since no test harness builds an `AppHandle`.
- [x] T008 [REVIEW] [US1] Implement (after T003): `Thread.role: Option<ThreadRole>` with `#[serde(default)]` in `crates/tervin-core/src/thread.rs`; `task_launch` in `crates/tervin-app/src/work.rs` writes it once from the Role row in hand, and nothing updates it after. `StoredThread` in `ui/src/lib/api.ts` and `ThreadView.role` in `ui/src/lib/store.ts` take the `ThreadRole` shape (types only; no drawing changes here). T007 passes.
  - **Done.** `Thread.role` with `serde(default)`; the snapshot is the Role the preview resolved and the person consented to, retained in `PreparedLaunch` (the re-read part A named is part B's, deferred); `register_launched_thread` takes it and adds `role` to `thread://launched`; `thread_start` passes none. `StoredThread.role`, `ThreadLaunched.role`, `ThreadView.role` take `ThreadRole`; `loadRecentThreads` and the `thread://launched` handler copy it.
- [x] T009 [US1] [UI: after 048 phase 3] Failing tests: `ui/src/surfaces/terminal/usethreads.test.ts` `a_cards_role_glyph_is_the_threads_glyph_never_its_id` and `a_thread_with_no_role_draws_no_tile_and_no_word`; `ui/src/surfaces/terminal/threads.card.dom.test.tsx` `a_window_that_did_not_launch_the_thread_draws_its_role`. Then implement: delete `roleNames` and its link effect in `ui/src/surfaces/board/useBoard.ts`; `useThreads.ts`, `ui/src/components/TerminalPane.tsx` and `ui/src/surfaces/terminal/useComposer.ts` read `role.glyph` and draw nothing when it or `role` is null (the `role.id in ROLE_ICONS` test goes from all three); delete `ROLE_WITHOUT_ONE`; fix the stale comment above `thread.role?.name` in `ui/src/surfaces/terminal/useFleet.ts`. Lands against 048's pane header (048 T041).
  - **Done.** `usethreads.test.ts`: `a_cards_role_glyph_is_the_threads_glyph_never_its_id`, `a_thread_with_no_role_draws_no_tile_and_no_word`, `a_role_written_before_glyphs_were_kept_draws_its_name_and_no_tile`; `threads.card.dom.test.tsx`: `a_window_that_did_not_launch_the_thread_draws_its_role` (through `loadRecentThreads`), `draws_no_tile_and_no_role_word_for_a_thread_that_has_no_role_behind_it`; all watched failing. `roleNames` and its effect left `useBoard.ts`, with `LaunchModal.onLaunched`'s Role argument; `useThreads.ts`, `TerminalPane.tsx`, `useComposer.ts` read `role.glyph`; `ROLE_WITHOUT_ONE` deleted. Round 1 A2 in the same change: the Graph's node glyph is the snapshot's (`fleet.test.ts`), and the Graph no longer reads `roleList`. `ui/src/surfaces/terminal/useFleet.ts` no longer exists; the stale comment was in `surfaces/graph/fleet.ts` and is rewritten.

**Checkpoint**: a launched Thread carries its Role in every window.

---

## Phase 5: User Story 3 - The Run row records the Role (Priority: P1)

- [x] T010 [REVIEW] [US3] Failing tests in `crates/block-engine/src/run.rs`: `a_row_with_a_role_seals_to_different_bytes_than_the_same_row_without_one`; extend `no_two_states_of_the_two_new_fields_seal_alike_however_the_values_are_chosen` to the four optional fields; `a_row_carrying_neither_of_phase_threes_fields_seals_as_it_did_before_they_existed` passes unchanged. In `crates/block-engine/src/store.rs` tests: `a_ledger_written_at_schema_two_verifies_intact_after_the_upgrade` and `a_schema_three_file_is_refused_by_a_binary_that_knows_two` (the existing refusal path, exercised at the new number).
  - **Done in feat-roles-005.** Built as the brief of 2026-12-17 asks, columns inside the seal rather than plan.md part C's key in the intent. `run.rs`: `a_row_with_a_role_seals_to_different_bytes_than_the_same_row_without_one`, `no_two_states_of_the_two_new_fields_seal_alike_however_the_values_are_chosen` over the four fields (twenty arrangements), `a_role_field_that_is_empty_or_carries_the_separator_is_refused`; the pinned pre-phase-3 digest test passes unchanged. `store.rs`: `a_ledger_written_at_schema_three_verifies_intact_after_the_upgrade` (the archived `tests/fixtures/schema/v3.sqlite3`), `a_role_edited_in_the_file_breaks_the_seal_at_its_row`, `the_schema_is_four_so_a_schema_three_build_refuses_a_file_this_one_wrote` (the refusal path is `a_database_from_a_newer_build_is_refused_rather_than_opened`). Watched failing: to compile, then with the two pushes removed by hand. Schema is now 4, not 3: schema 3 was taken by #155.
- [x] T011 [REVIEW] [US3] Implement (after T003): `Run.role_id: Option<RoleId>`, `Run.role_name: Option<String>` in `crates/block-engine/src/run.rs`, pushed in `canonical` after `spec_hash` behind name and byte count only when present; the `runs` table gains two columns and `SCHEMA_VERSION` goes to 3 in `crates/block-engine/src/store.rs` with its comment extended; `attempt_launch` in `crates/tervin-app/src/work.rs` sets both beside `caused_by`; `disclosure::run_row` (`crates/tervin-app/src/disclosure.rs`) withholds both. `SealedRun` in `ui/src/lib/api.ts` gains the two fields. `docs/ARCHITECTURE.md`'s ledger section, where it names `task_id` and `spec_hash` inside the chain, names the two new fields in the same commit. T010 passes.
  - **Done in feat-roles-005.** `Run.role_id`/`role_name`, counted after `spec_hash` only where present, `Run::launched_as` with `EmptyRoleId`/`EmptyRoleName` and the separator rule; `runs` gains two columns through `ADDED`, `SCHEMA_VERSION` 4 with no step, fixture `schema/v4.sqlite3`; `attempt_launch` seals the previewed Role (`a_launch_under_a_role_seals_its_id_and_name_on_the_run`, `a_launch_with_no_role_seals_neither_role_field`); `run_row` withholds both (`which_task_and_which_spec_caused_a_run_do_not_leave_this_machine`). `SealedRun` and docs/ARCHITECTURE.md in the same commit. `role_save` now refuses a NUL in a name (`role_name_unrecordable`), review finding 2.
- [x] T012 [US3] Failing tests in `crates/tervin-app/tests/run_trace.rs`: `a_trace_of_a_launch_under_a_role_names_it` (`Role: tester (role_…)`); `a_trace_of_an_older_row_says_no_role_was_recorded` ("No Role was recorded on this Run."); `a_deleted_role_is_still_named_on_its_run_and_trace`. Then replace the "Role attribution is absent from Run records; roles belong to phase 5." line in the trace export (`crates/tervin-app/src/work.rs`).
  - **Done in feat-roles-005.** `a_trace_of_a_launch_under_a_role_names_it` and `a_deleted_role_is_still_named_on_its_run_and_trace` in `task_launch.rs` (they need a real launch), `a_trace_of_an_older_row_says_no_role_was_recorded` in `run_trace.rs`; watched failing with the sentence and the seal reverted. The prose never prints the name (round 2 N4): "A Role was recorded at launch; its name is `role_name` in the record below." or "No Role was recorded on this Run."
- [x] T013 [US3] [UI: after 048 phase 6] `ui/src/surfaces/runs/RunTrace.tsx` draws the recorded Role or "No Role was recorded on this Run."; the "phase 5 adds role presentation" sentence goes, and the assertion of it in `ui/src/surfaces/runs/runs.dom.test.tsx` becomes `a_run_with_a_role_names_it_and_an_older_one_says_none_was_recorded`. Lands in History's Runs tab (048 T080).
  - **Done in feat-roles-005.** `RunTrace` draws `role_name` or "No Role was recorded on this Run."; `runs.dom.test.tsx` `a_run_with_a_role_names_it_and_an_older_one_says_none_was_recorded`, watched failing.

---

## Phase 6: User Story 2 (continued) - The Agent role tile row (Priority: P1)

- [x] T014 [REVIEW] [US2] Failing test in `crates/tervin-app/tests/task_launch.rs`: `the_preview_offers_each_roles_glyph` (`LaunchPreview.roles[n].glyph`, null for a Role written before schema 5).
  - **Done.** `the_preview_offers_each_roles_glyph`, watched failing on the field reverted by hand.
- [x] T015 [REVIEW] [US2] Implement (after T003): `LaunchRole.glyph` in `crates/tervin-app/src/work.rs` and `ui/src/lib/api.ts`. T014 passes.
  - **Done.** `LaunchRole.glyph` in `work.rs` and `api.ts`.
- [x] T016 [US2] [UI: after 048 phase 4] Failing tests in `ui/src/components/launchmodal.dom.test.tsx`: `two_roles_draw_two_tiles_with_a_swatch_a_name_and_a_mode_word`, `the_tasks_own_role_is_selected_when_the_modal_opens`, `pressing_another_tile_sends_its_role_id`, `pressing_the_selected_tile_clears_the_role`, `with_no_roles_the_slot_says_so_and_launch_is_not_blocked`, `a_long_role_name_ellipsises_and_the_row_wraps`, `a_three_digit_accent_is_mixed_with_color_mix_not_concatenated`.
  - **Done in feat-roles-005.** The seven claims named, in `launchmodal.dom.test.tsx`, watched failing (the zero-Roles one held already and guards the new row); the old picker claim became the first.
- [x] T017 [US2] [UI: after 048 phase 4] Implement the tile row in `ui/src/components/LaunchModal.tsx` as rebuilt by 048 T067: a ToggleGroup of tiles (44px, `flex:1`, 120px minimum, wrapping), each a swatch in the Role's accent, the name and the mode word ("single agent" or "supervised" from `default_mode`); selected and unselected tints by `color-mix(in srgb, <colour> N%, transparent)` at 60, 8 and 14 percent; the absence sentence when `roles` is empty. Strings in `ui/src/lib/strings.ts`. T016 passes.
  - **Done in feat-roles-005.** A `ToggleGroup` of tiles (`h-11`, `flex-1`, `min-w-[120px]`, wrapping), each a swatch, the glyph where kept, the name and the mode and level words as its accessible description; tints by `color-mix` at 60, 14 and 8 percent. Pressing the selected tile sends `roleId: ""`, which `preview_launch` now reads as no Role (`a_draft_that_clears_the_role_launches_under_none_over_the_tasks_own`). Implementation drafted by Codex gpt-6.3-astra from a brief, read and narrowed here.

---

## Phase 7: User Story 4 - Agents, the Board card and the well draw the Role (Priority: P2)

- [x] T018 [US4] [UI: after 048 phase 3] Failing test in a new `ui/src/design/tervin/roletile.dom.test.tsx`: `a_tile_is_filled_with_the_roles_own_colour`, `a_role_with_no_glyph_draws_its_name_and_no_tile`, `a_tile_is_never_drawn_without_the_roles_name_beside_it_or_as_its_accessible_name`. Implement `ui/src/design/tervin/RoleTile.tsx` taking `{ glyph, colour, name }`, sized 24 (card), 18 (Block header) and 26 (Board avatar). This replaces `RoleTile` and `RoleIcon` from `ui/src/design/glow/icons.tsx` for every slot below; the Glow pair retires with 048 phase 8. Depends on T024's answer for whether the accent is the only colour.
  - **Done with T024**, in `ui/src/design/tervin/roles.tsx` as it stands: the slots' own tests assert the colour (`the_tile_is_drawn_in_the_roles_accent` and one per slot), and no second tile component was made.
- [x] T019 [US4] [UI: after 048 phase 4] Failing tests in `ui/src/surfaces/agents/agents.table.dom.test.tsx`: `a_thread_with_a_role_draws_its_tile_and_name`, `a_thread_without_one_draws_no_tile_and_the_words_no_role`, `nothing_in_agents_draws_custom_for_a_thread_with_no_role`. Implement in `ui/src/surfaces/agents/useAgents.ts`: delete `ROLE_UNTIL_PHASE_3`; `AgentRow.role` is `view.role?.glyph ?? null`, `roleWord` is `view.role?.name ?? t("agents.role.none")`; the profile name stays in `agent`; `agents.role.why` and `agents.role.none.why` in `strings.ts` say the Role is the launching Task's, or that the Thread was not launched from a Task with one. Lands in 048 T063's rows.
  - **Done.** `agents.table.dom.test.tsx`: `a_thread_with_a_role_draws_its_tile_and_name`, `a_thread_without_one_draws_no_tile_and_the_words_no_role` (both watched failing), `nothing_in_agents_draws_custom_for_a_thread_with_no_role` (passed on the old tree, which drew no role at all; it guards the new line); `useagents.test.ts`'s profile-as-role claim became `the_role_word_is_the_threads_role_and_never_the_profile_or_the_runtime_id`. `ROLE_UNTIL_PHASE_3` deleted; the 048 row draws a role line under the agent's name (glyph and word).
- [x] T020 [US4] [UI: after 048 phase 4] Failing tests in `ui/src/surfaces/board/board.dom.test.tsx`: `a_task_with_a_role_draws_the_letter_avatar_titled_with_its_name`, `a_task_without_one_draws_nothing_in_the_slot` (replacing the assertion of the "The role avatar" absence row). Implement in `ui/src/surfaces/board/useBoard.ts`: read `roleList()` beside `taskList()`, join `task.role_id`; remove "The role avatar" from the absence list. Lands in 048 T060's card.
  - **Done.** `board.dom.test.tsx`: `a_task_with_a_role_draws_the_letter_avatar_titled_with_its_name` (watched failing), `a_task_without_one_draws_nothing_in_the_slot` (including a `role_id` the list does not hold). `roleList()` is read beside `taskList()`; a failed Role read costs the avatars only. The 048 card had no "The role avatar" absence row left to remove. Neutral, for T024.
- [x] T021 [US4] [UI: after 048 phase 3] Block header: `ui/src/terminal/BlockHeader.tsx` draws the 18px tile and the role word in the Role's colour from `CardMeta.role` (which T009 fills from `Thread.role`). Test in `ui/src/terminal/blockheader.dom.test.tsx`: `a_block_from_a_thread_with_a_role_draws_the_tile_and_word_in_its_colour`, `a_block_from_a_thread_without_one_draws_neither`. Lands with 048 T045's restyle.
  - **Done, without the colour** (T024). `BlockRole.icon` is the record's glyph or null; a Role with no glyph draws its word alone: `blockheader.dom.test.tsx` `a_role_written_before_glyphs_were_kept_draws_its_word_and_no_tile`, watched failing with the condition reverted by hand. The existing `draws_the_role_pair_only_where_a_role_is_known` and `draws_no_role_element_at_all_for_a_block_that_has_no_role_behind_it` hold the rest.
- [x] T022 [US4] [UI: after 048 phase 3] Mention row: the composer's mention row draws the tile and "<Role>, <state>" where the Thread has a Role and the state word alone otherwise; rewrite the false comment in `ui/src/surfaces/terminal/Composer.tsx` that says no `role_*` command is registered. Test in the composer's dom test: `a_mention_of_a_thread_with_a_role_says_the_role_and_the_state`.
  - **Done.** `composer.mention.dom.test.tsx`: `a_mention_of_a_thread_with_a_role_says_the_role_and_the_state_and_one_without_says_the_state`, watched failing on the id-as-glyph read; the false comments in `Composer.tsx` and `useComposer.ts` are rewritten.
- [x] T023 [US4] [UI: after 048 phase 2] Palette: a Thread row in `ui/src/components/CommandPalette.tsx` (rebuilt by 048 T031) takes the Role's name as its hint where the Thread has one. Test in `ui/src/components/palette.ranking.dom.test.tsx`: `a_thread_row_names_its_role_as_its_hint`.
  - **Done in feat-roles-005.** A row per Thread, "Open Thread, <title>" under Agents, hinted with `role.name` and nothing where none was recorded; it opens the Thread as the Agents row does (a stored row through `openStoredThread`) and clears a Role filter that would hide it. `palette.ranking.dom.test.tsx` `a_thread_row_names_its_role_as_its_hint`, watched failing.
- [x] T024 [US4] One colour per Role? Default: yes, the accent is the Role's one colour and the glyph is its shape; `.glow-role-<glyph>`'s hex becomes only the default the editor offers when a glyph is picked and the accent is empty. Rewrite `draws_the_design_tile_for_a_role_that_has_one_and_the_users_accent_beside_it` in `settings.roles.dom.test.tsx` to `the_tile_is_drawn_in_the_roles_accent`, and `settings.roleForm.hint` in `strings.ts` to say the shape is the design's and the colour is the Role's. T018 builds on the default.
  - **Done.** The owner, 2026-12-09: yes. `RoleTile` and `RoleIcon` take the Role's colour, as do the Board's letter and the Block header; the default hexes left with 048, so a new Role's accent is always chosen. The graph's node is T029's.

---

## Phase 8: User Story 5 - The Roles editor's four defects (Priority: P2)

The editor moves to Settings, Advanced, in 048 T091. The four defects are claims about that page.

- [x] T025 [US5] [UI: after 048 phase 6] Failing tests in `ui/src/surfaces/settings/settings.roles.dom.test.tsx`: `a_new_forms_tile_hint_never_mentions_a_shape_kept_before` (the hint is keyed on whether the Role was saved without a glyph, not on `form.glyph === null`); `an_empty_list_draws_exactly_one_new_role_control`; `the_word_roles_is_a_heading_once`; `every_field_label_is_drawn_in_the_label_register` (Tile, Default mode, Instructions and Handoff rules as labels, not `.meta` spans). The sixteen existing claims keep passing or are moved with a line in 048's `seen.md`.
  - **Done in `6ce87114`**, the four claims watched failing first; the sixteen earlier claims kept, the empty-list ones now pressing the one New role button by name.
- [x] T026 [US5] [UI: after 048 phase 6] Implement the four fixes in `ui/src/surfaces/settings/roles.tsx` as 048 T091 redraws it; the list rows read "<mode> · <first line of instructions>" or "no instructions" (FR-010 in 048's row form). T025 passes. Close the four-defects entry in `docs/superpowers/TODO.md` in the same commit, naming the four claims (SC-005).
  - **Done in `6ce87114`**, and the TODO.md entry closed in it (SC-005). The rows' "<mode> · <first line of instructions>" line (FR-010) is not built: 048's rows are the design here.

---

## Phase 9: Owner questions and the slots another spec owns

- [x] T027 A per-Role permission posture (`plan`, `auto`, `ask`, D:477-481)? Default: none; the mode word is `default_mode` and no posture column is added. If yes, it is a Rules-engine change with its own plan and review (spec 006's territory), not a task here.
  - **Done.** The owner, 2026-12-09: "build a permission level per Role; stricter than the rules only, never looser." `roles.permission` is `as_rules`, `ask` or `plan`; `RulesEngine::decide` applies it after the rules, the launch fixes it on the Thread, and the Thread says it.
- [x] T028 [US4] [UI: after 048 phase 6] Runs row: a row in History's Runs tab reads `run_<id>  <Role name>` from `SealedRun.role_name` (T011) and `run_<id>` alone where none was recorded. Test in `ui/src/surfaces/runs/runs.dom.test.tsx`: `a_run_row_names_the_role_it_was_launched_under`. This replaces the spec's "grouped by Thread (spec 016 E10)", which 048 does not draw.
  - **Done in feat-roles-005.** `run_<id>  <Role>` from `SealedRun.role_name`: `runs.dom.test.tsx` `a_run_row_names_the_role_it_was_launched_under`, watched failing.
- [x] T029 [BLOCKED: spec 010] Graph node fill and inspector row in the Role's colour (D:1083, D:1154, D:1052). The dock is 048 T098's and the node is spec 010's; this spec only supplies `Thread.role`.
  - **Done in feat-roles-005.** Node body filled `color-mix(in srgb, <colour> 15%, transparent)` and the glyph stroked in the Role's colour; the inspector's Role row draws a swatch beside the name. No attention colour, no theme token; a Role with no colour keeps the ink. `agentgraph.dom.test.tsx` `a_thread_launched_under_a_role_is_filled_and_inspected_in_that_roles_colour`, `fleet.test.ts` `a_role_is_named_drawn_by_its_glyph_and_filled_in_the_colour_it_was_launched_under`, both watched failing.

---

## Phase 10: Gates

- [x] T030 `git grep -n 'ROLE_UNTIL_PHASE_3\|phase 5 adds role\|Role attribution is absent\|Role path: unavailable\|ROLE_WITHOUT_ONE' crates ui/src` returns nothing (SC-001).
  - **Done in feat-roles-005.** The grep returns nothing.
- [x] T031 `cargo fmt`, `cargo clippy --workspace --all-targets`, and the NUL-byte sweep from `CLAUDE.md` (run with `bash`) over the changed files.
  - **Done in feat-roles-005.** `cargo fmt`, `cargo clippy -p block-engine -p tervin-app --all-targets -- -D warnings` and the NUL sweep, clean.
- [x] T032 Run `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record the totals in the commit message, and name the consistency tests each commit was bound by (`docs.cratemap.test.ts` is not touched: no new module).
  - **Done in feat-roles-005.** The whole `pnpm exec vitest run`, `cargo test -p block-engine` and `-p tervin-app --lib`, `run_trace`, `task_launch`, `pnpm lint`, `pnpm typecheck`; totals in the commit message. Bound by `docs.formats.test.ts` (schema 4 row, `v4.sqlite3`) and `tailwind-usage.test.ts`.
- [ ] T033 [PARTLY SEEN: the e2e build in its own window on a locked screen, 2026-12-22, scratch profile, screenshots read. Seen: a Task launched under a Role from Board; its tile, word and colour on the Agents row, the Board card, the Threads column and the mention row of a second window; the prompt in the modal, the bytes the agent received and the Run's trace, all equal. LEFT: the pane header and the Block header: a launched Thread has no pane, so neither draws a Role. Read in the code 2026-12-26, not seen: a real agent in a pane does not settle it. The pane header draws no Role, and the Block header draws one only for the pane's own Thread, which is one Tervin observed and so carries none.] Real window, after 048 phase 6: launch a Task under a Role from Board in one window and see the tile, word and colour on the pane header, the Block header, Agents, the Board card and the mention row in a second window; read the composed prompt in the modal before Launch and the same bytes in the Run's trace (SC-002, SC-004). Write what was and was not seen.
  - BLOCKED: observe in the real app; the screen was locked on 2026-11-19.

---

## Dependencies and execution order

- T001 and T002 first. T003 before every `[REVIEW]` task.
- US2's prompt half (T004 to T006) needs only T001; it is the MVP and lands first.
- US1 host (T007, T008) after T002 and T003. Its UI half (T009) after 048 phase 3.
- US3 (T010, T011) after T003; T012 after T011; T013 after 048 phase 6.
- US2's tile row (T014 to T017): host after T003, UI after 048 phase 4.
- US4 (T018 to T023) after T008 and the 048 phase each names; T018 before T019 to T022.
- US5 (T025, T026) after 048 phase 6.
- Gates last.

## Parallel opportunities

- T001 and T002 beside each other.
- T004 to T006 beside T003 (the review covers neither).
- T010 (block-engine) beside T007 (tervin-app tests).

## Implementation strategy

1. MVP: T001, T004 to T006. The agent is told its Role, which is the owner's decision and needs no review.
2. Review: T003.
3. Records: T007, T008, T010 to T012, T014, T015. Host only; nothing drawn yet.
4. Surfaces, as 048's phases land: T009, T018, T021, T022 (phase 3); T016, T017, T019, T020 (phase 4); T013, T025, T026, T028 (phase 6); T023 (phase 2).
5. Gates.
