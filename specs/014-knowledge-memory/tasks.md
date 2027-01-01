# Tasks: Knowledge and memory

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first. A test needing `git`, `python3` or a live
embedder returns early with the reason when it is absent.

**Gate**: T002 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the
`knowledge.sqlite3` schema, the `memory_notes` board step, the new IPC commands and the reshaped
`LaunchPreview`, the embeddings outbound site carrying file contents, and the two new Ledger write
moments.

**IPC rule**: a new or reshaped command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require, so a `[REVIEW]` host task whose
caller is a `[UI: after 048 phase N]` task commits with it.

**Consent rule**: the commit that adds the embeddings route amends `CLAUDE.md`'s honesty rule,
`SECURITY.md`'s data-handling promise and outbound table, the `tervin mcp` header in
`crates/tervin-app/src/mcp_server.rs` and the hint in `ui/src/lib/strings.ts`, in the owner's words
of 2026-11-14: content leaves only to the embedder the person chose for that project, after a sheet
listing the folders sent.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [x] T001 Fixtures, no behaviour: `crates/file-index/tests/fixtures/knowledge/` with twelve text files (one holding a unique sentence), one file with a NUL in its first 8 KiB and one over the size cap written at test time; a new `crates/tervin-app/tests/knowledge.rs` with a temporary data directory and project; a hand-written HTTP server on loopback answering `POST /v1/embeddings` with fixed vectors, in `crates/tervin-app/tests/support/embedder.rs`; a new `crates/tervin-app/tests/mcp_stdio.rs` that spawns `env!("CARGO_BIN_EXE_tervin")` with `mcp` under a temporary `HOME`. Each compiles with zero tests.

## Phase 2: Foundational

- [x] T002 Done 2026-12-18 as the owner's one review of the built diff per pass (2026-12-10): `review-gate.md` maps (a) to (f) to `specs/feat-knowledge/review-round1.md` and `review-round2.md`, with the standing pre-existing findings. Write `specs/014-knowledge-memory/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) `knowledge.sqlite3`, its owner (`file-index`), its `user_version` steps and what a newer file does to an older build; (b) the `memory_notes` board step and the second writer (`tervin mcp`) under `BEGIN IMMEDIATE`; (c) the commands `knowledge_status`, `knowledge_reindex`, `knowledge_search`, `knowledge_settings_save`, `memory_list`, `memory_append`, `memory_decide`, `memory_promote`, and `LaunchPreview` listing the notes file among its writes; (d) `crates/agent-runtime/src/local/embeddings.rs` as one `OUTBOUND` site that carries chunk text and query text, to a loopback endpoint or to a remote embedder named per project, the consent sheet's exact words, and that nothing is sent for a project whose consent is absent or whose folder list changed since it was given; (e) the two new `append_run` call sites and the rewrite of `crates/tervin-app/src/ledger.rs`'s "Two moments, and no others" header so it names every moment that exists; (f) `tervin_memory_append` as the first write verb on `tervin mcp`, recording a proposal and doing nothing else. Record findings and resolutions in the same file.
- [x] T003 [P] Failing test in `crates/tervin-core/src/task.rs`: `knowledge_index_counts_chunks_and_carries_no_total` (the `TaskProgress` wire shape for the new kind has `done` and `unit: "chunks"` and no `total`). Then add `TaskKind::KnowledgeIndex`; `progress_is_a_count_that_no_bar_can_be_drawn_from` stays green.
- [x] T004 [P] Failing test in `crates/tervin-core/src/paths.rs`: `the_knowledge_database_is_a_third_file_beside_the_other_two`. Then add `knowledge_db()`, extending the one-file-per-migrating-crate comment to name `file-index`.

**Checkpoint**: the vocabulary has the new kind and path; nothing reads them.

---

## Phase 3: User Story 1 - Search the project's own text (Priority: P1) MVP

- [x] T005 [P] [US1] Failing unit tests in a new `crates/file-index/src/chunk.rs`: `a_chunk_is_whole_lines_and_never_longer_than_the_cap`, `a_blank_line_is_the_first_place_a_chunk_is_split`, `a_nul_in_the_first_8_kib_makes_the_file_binary_and_it_is_skipped_and_counted`, `a_file_over_the_byte_cap_is_skipped_and_counted`, `equal_bytes_give_equal_chunks_and_hashes`. Then implement with `CHUNK_MAX_LINES` and `CHUNK_MAX_FILE_BYTES`, each with its reason.
- [x] T006 [P] [US1] Failing unit tests in a new `crates/file-index/src/fusion.rs`: `rrf_scores_a_passage_by_the_sum_of_one_over_sixty_plus_its_rank`, `a_passage_found_by_one_source_still_ranks`, `ties_break_by_path_then_line_so_equal_inputs_give_equal_order`. Then implement, the k = 60 comment naming Cormack, Clarke and Buettcher (2009) and SCF's `fusion.py`.
- [x] T007 [REVIEW] [US1] Failing tests in a new `crates/file-index/src/store.rs` (after T002): `a_fresh_file_is_created_at_user_version_one`, `a_file_from_a_newer_build_is_refused_with_both_versions_named`, `two_projects_share_the_file_and_never_each_others_rows`, `reindexing_one_file_replaces_its_chunks_and_leaves_the_rest`. Then implement `knowledge.sqlite3` (`files`, `chunks`, `chunks_fts` as an FTS5 table, `vectors` as `BLOB` rows with the model id) with `rusqlite` added to `crates/file-index/Cargo.toml` as the workspace already pins it.
- [x] T008 [US1] Failing tests in a new `crates/file-index/src/fts.rs`: `a_query_for_a_sentence_unique_to_one_file_returns_that_file_first`, `a_passage_names_its_path_and_whole_line_span`, `fts5_operators_in_a_query_are_read_as_words_not_syntax`. Then implement `bm25` search over `chunks_fts`.
- [x] T009 [US1] Failing tests in `crates/tervin-app/tests/knowledge.rs`: `with_indexing_off_no_file_content_is_read` (a reindex on a project not switched on reads no file and answers the sentence naming the switch), `a_reindex_reports_chunks_as_a_count_on_task_changed`, `the_binary_and_the_oversized_file_are_counted_as_skipped`, `a_reindex_asked_while_one_runs_is_the_one_that_finishes` (the `FileIndex::rebuild` rule), `a_project_root_that_is_gone_says_not_indexed`. Then implement `crates/tervin-app/src/knowledge.rs`'s indexer over the bounded walk's `Snapshot`, run as a `KnowledgeIndex` background task in `crates/tervin-app/src/tasks.rs`, triggered by the startup walk or a press, never on a timer.
- [x] T010 [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/knowledge.rs` for the commands (after T002): `knowledge_status_names_files_chunks_skipped_truncated_and_last_indexed`, `knowledge_search_answers_fts_and_says_why_when_no_embedder_is_chosen`, `knowledge_settings_save_switches_indexing_on_for_one_project_only`. Then register `knowledge_status`, `knowledge_reindex`, `knowledge_search` and `knowledge_settings_save` in `crates/tervin-app/src/lib.rs` with wrappers in `ui/src/lib/api.ts`. Commits with T018.
- [x] T011 [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/knowledge.rs` against the T001 loopback embedder (after T002): `a_chosen_local_endpoint_that_answered_makes_search_fused_with_both_ranks_and_the_score`, `an_endpoint_that_stops_answering_falls_back_to_fts_with_its_error_and_retries_nothing`, `embeddings_is_partial_until_a_response_was_observed_and_supported_after`, `a_remote_embedder_without_consent_for_this_project_is_sent_nothing`, `a_folder_added_after_consent_is_not_sent_until_consent_is_given_again`, `the_request_carries_chunk_text_and_the_model_id_and_nothing_else` (the fixture records the bodies). Then implement `crates/agent-runtime/src/local/embeddings.rs` (`POST /v1/embeddings`, the key for a remote embedder from a named variable through spec 009's `login_env_var`, 009 T009) and `crates/file-index/src/vectors.rs` (cosine scan over the `BLOB` rows). Add its `Site` to `OUTBOUND` in `crates/tervin-app/tests/nothing_leaves_this_machine.rs` (reaches: the loopback endpoint or the remote embedder the person named for this project; carries: chunk text of the consented folders and the query text) and its row to `SECURITY.md`'s table, and amend the four documents named under "Consent rule", in one commit.
- [x] T012 [US1] Failing test `every_knowledge_capability_absent_says_why` in `crates/tervin-app/tests/capability_surface.rs`, walking `embeddings` and `vectors` the way `every_capability_a_runtime_declares_absent_says_why` walks runtimes. Then fill the reasons in `knowledge.rs`.
- [x] T013 [US1] Bench `crates/file-index/benches/knowledge.rs` over 50,000 synthetic chunks with 384-float vectors: query time for `fts`, for the cosine scan and fused, and chunks per second indexed. Add the two rows to `docs/PERFORMANCE.md` with the method and the machine. If the cosine scan exceeds the query budget the bench states, write that down and open a task for `sqlite-vec` rather than adding it here.
- [x] T014 [US1] Name `chunk`, `fts`, `vectors`, `fusion` and `store` under `file-index` and `embeddings` under `agent-runtime` in `docs/ARCHITECTURE.md`, and move the `file-index` one-liners in `docs/ARCHITECTURE.md` and `CLAUDE.md`'s Layout, in the commit that adds the first module (bound by `ui/src/lib/docs.cratemap.test.ts`).
- [x] T015 [US1] [UI: after 048 phase 6] Failing tests in `ui/src/surfaces/diagnostics/knowledge.dom.test.tsx`: `the_four_rows_draw_observed_values_or_a_named_absence`, `indexing_is_a_count_and_a_unit_and_never_a_bar`, `a_truncated_walk_says_part_of_the_project_is_not_in_the_index`, `embeddings_reads_model_host_and_time_only_after_an_answer`, `the_per_project_switch_says_which_project_and_on_or_off_in_a_word`. Then draw the Knowledge section in Diagnostics beside the path index status (048 T081), reading `knowledge_status` and the `knowledge_index` task; the three Overview rows in `ui/src/surfaces/overview/useOverview.ts` move with it in the same commit if Overview still exists, so the section never has two writers.
- [x] T016 [US1] [UI: after 048 phase 6] Failing tests in the same file: `the_consent_sheet_lists_every_folder_the_remote_embedder_will_receive_and_its_host`, `nothing_is_saved_until_the_sheet_is_confirmed`, `choosing_a_local_endpoint_names_it_and_says_the_text_stays_on_this_machine`. Then the embedder choice and the consent sheet on a Dialog, saving through `knowledge_settings_save`.
- [x] T017 [US1] [UI: after 048 phase 2] Failing test in `ui/src/components/palette.dom.test.tsx`: `a_knowledge_result_names_its_path_and_lines_and_choosing_it_opens_the_file_and_runs_nothing`. Then palette search rows from `knowledge_search`, opening the file view; nothing is written to a pane.
- [x] T018 [US1] [UI: after 048 phase 6] The Reindex action on the section (`knowledge.dom.test.tsx`: `reindex_starts_one_task_and_the_row_counts_up`). Commits with T010.

---

## Phase 4: User Story 2 - Agents ask, Tervin answers, nothing is pushed (Priority: P1)

- [x] T019 **Decided 2026-12-10 by the owner: yes, off by default.** [US2] [was BLOCKED: owner Q1] Failing tests in `crates/tervin-app/src/mcp_server.rs`'s test module over `converse`: `with_passages_off_the_answer_is_one_sentence_naming_the_switch_and_no_text`, `with_both_on_at_most_most_passages_return`, `the_ledger_intent_names_the_verb_the_first_120_bytes_and_the_count_and_never_a_passage`, `in_a_directory_that_is_not_indexed_the_answer_names_knowledge_reindex`. Then add `tervin_knowledge_search` to `tools()`, `MOST_PASSAGES` with its reason beside `MOST_ROWS`, and `knowledge.serve_enabled` beside `ENABLED_KEY`; the MCP process opens `knowledge.sqlite3` read-only.
- [x] T020 [US2] Failing test in `crates/tervin-app/tests/mcp_stdio.rs`: `the_built_tervin_mcp_lists_its_tools_over_real_stdio` (the first test to spawn the binary). Extend it after T019: `a_knowledge_search_over_real_stdio_with_passages_off_returns_no_text`.
- [x] T021 [US2] [UI: after 048 phase 6] Failing tests in `ui/src/surfaces/settings/settings.mcpserver.dom.test.tsx`: `the_passages_switch_sits_beside_the_server_switch_and_says_what_it_hands_over`, `with_passages_off_the_hint_still_says_no_file_contents`. Then the second switch in Settings, Advanced (048 T091), its hint in `strings.ts`.
- [x] T022 [US2] Live, skipped by default (`TERVIN_LIVE_CLAUDE=1`, `TERVIN_LIVE_CODEX=1`): `a_real_claude_session_with_tervin_mcp_in_mcp_json_gets_passages` and the Codex equivalent through `.codex/config.toml`, in `crates/tervin-app/tests/mcp_wire.rs`. Muse is spec 003's and is not claimed. **Written 2026-12-22, not run** (the Codex one is `a_real_codex_session_with_tervin_mcp_in_config_toml_gets_passages`). **Run 2026-12-29: both got the passage, Claude Code 2.1.358 and codex-cli 0.180.0.**

---

## Phase 5: User Story 3 - Project memory, proposed by agents and approved by a person (Priority: P2)

- [x] T023 [REVIEW] [US3] Failing tests in `crates/tervin-work/src/store.rs` (after T002): `a_board_file_before_the_memory_step_upgrades_with_no_notes`, `a_note_is_proposed_approved_or_refused_and_never_two_of_them`, `a_note_with_a_nul_or_over_the_byte_cap_is_refused_before_any_row`, `a_second_process_writing_one_proposal_does_not_lose_a_board_write`. Then the `memory_notes` table as the next free `SCHEMA_VERSION` and `MemoryNote` in `crates/tervin-work/src/model.rs`; `MAX_NOTE_BYTES` and `MOST_PROPOSED` with their reasons; update the schema paragraph and the absent-tables line in `docs/ARCHITECTURE.md`, `store.rs` and `model.rs` in the same commit.
- [x] T024 [US3] Failing unit tests in `crates/tervin-app/src/knowledge.rs`: `the_render_opens_with_a_line_saying_it_is_rendered`, `the_render_holds_approved_notes_only`, `equal_rows_render_equal_bytes`. Then the renderer.
- [x] T025 [REVIEW] [US3] Failing tests in `crates/tervin-app/tests/knowledge.rs` (after T002): `approve_writes_the_file_after_the_row_commits_and_a_human_ledger_row_names_the_write`, `a_failed_file_write_leaves_the_row_approved_and_says_the_file_was_not_written`, `refuse_records_the_reason_and_writes_nothing`, `add_note_is_approved_by_the_press_and_renders`. Then `memory_list`, `memory_append` (a person's Add note) and `memory_decide` registered with `api.ts` wrappers, and the Ledger row through a new `append_run` call site with the header of `crates/tervin-app/src/ledger.rs` rewritten as T002 settled. Commits with T028.
- [x] T026 [US3] Failing tests over `converse` in `mcp_server.rs`: `an_agents_append_writes_a_proposed_row_and_answers_that_it_does_not_wait`, `the_ledger_row_is_external_ungated_and_names_the_note_id`, `past_most_proposed_the_append_is_refused_with_the_count_and_no_row`, `memory_list_returns_newest_first_capped_at_most_rows_with_the_author_framed_as_a_self_report`. Then `tervin_memory_append` and `tervin_memory_list` in `tools()`, behind `knowledge.serve_enabled` (T019's switch) as well as `ENABLED_KEY`; and in `crates/tervin-app/tests/mcp_stdio.rs`: `a_proposal_over_real_stdio_is_not_in_the_notes_file_until_approved` (SC-003).
- [x] T027 [REVIEW] [US3] Failing tests in `crates/tervin-app/tests/task_launch.rs` (after T002): `a_launch_with_approved_notes_writes_the_render_into_the_worktree_and_the_preview_lists_it`, `the_prompt_line_says_how_many_notes_or_that_the_file_does_not_exist`, `no_note_text_enters_the_prompt`. Then the write in `task_launch` and `preview_launch` (`crates/tervin-app/src/work.rs`), `LaunchPreview` naming the file among its writes in `work.rs` and `api.ts`; the `launch_prompt` line gains the count. Commits with a caller in `LaunchModal.tsx` (048 T067).
- [x] T028 [US3] [UI: after 048 phase 6] Failing tests in `ui/src/surfaces/diagnostics/knowledge.dom.test.tsx`: `a_proposed_note_shows_its_author_as_reported_and_approve_and_refuse`, `refuse_asks_for_a_reason`, `add_note_files_an_approved_note`, `the_proposed_count_is_a_number_on_the_row_and_not_a_glow_when_zero`. Then the Proposed notes row and Add note on the section.

---

## Phase 6: User Story 4 - Fleet status for an agent that asks (Priority: P3)

- [x] T029 [US4] Failing tests over `converse` in `mcp_server.rs`: `fleet_status_returns_stored_threads_with_the_as_last_written_sentence`, `a_thread_whose_window_closed_is_never_called_live`, `with_the_server_off_fleet_status_answers_switched_off`, `the_ledger_row_is_external_and_ungated`. Then `tervin_fleet_status` in `tools()` over `Store::list_threads`, capped at `MOST_ROWS`.

---

## Phase 7: User Story 5 - Promote a note to a skill (Priority: P3)

- [x] T030 **Decided 2026-12-10 by the coordinator, as the owner asked: as written.** [REVIEW] [US5] [was BLOCKED: owner Q4] Failing tests in `crates/tervin-app/tests/knowledge.rs` (after T002): `promote_writes_one_skill_md_with_the_notes_text_and_a_human_ledger_row`, `a_proposed_note_cannot_be_promoted_and_nothing_is_written`, `a_skill_name_that_is_not_a_plain_folder_name_is_refused`, `before_any_promote_no_skills_directory_exists`. Then `memory_promote` writing `.tervin/skills/<name>/SKILL.md` in agentskills.io's shape (name and description frontmatter, the note as the body); `block-engine` stays a reader and `no_route_here_writes_or_runs_anything` stays green.
- [x] T031 [US5] [UI: after 048 phase 6] Failing tests in `ui/src/surfaces/settings/settings.dom.test.tsx`: `with_no_skills_directory_the_row_says_tervin_writes_one_only_from_a_promoted_note`, `after_one_promote_the_row_says_one_skill`. Then the `.tervin/skills/` row in Settings, Advanced and Promote on an approved note's row.

---

## Phase 8: User Story 6 - Transcripts in the index, opt-in per project (Priority: P3)

- [x] T032 [US6] Failing tests in `crates/tervin-app/tests/knowledge.rs`: `with_the_opt_in_off_thread_events_are_not_read_and_the_chunk_count_is_unchanged`, `after_the_opt_in_and_a_reindex_a_unique_sentence_from_a_thread_is_found_and_names_the_thread`, `no_transcript_passage_is_served_over_mcp`. Then `knowledge.rs` feeds `Store::thread_events` and Block output as chunks tagged with their Thread when `knowledge.transcripts.<root>` is on; `file-index` gains no dependency on `block-engine`; the MCP search filters transcript chunks out.
- [x] T033 [US6] [UI: after 048 phase 6] Failing test `the_transcripts_switch_names_the_project_and_says_mcp_never_serves_them` in `knowledge.dom.test.tsx`; the switch on the section.

---

## Phase 9: Owner questions

- [x] T034 **Decided 2026-12-10 by the owner: yes, off by default.** [was BLOCKED: owner] Q1: may `tervin_knowledge_search` hand passages of file text to any agent that runs `tervin mcp`? The 2026-11-14 answer covers embeddings and does not name this route. Default: yes, behind `knowledge.serve_enabled`, off by default, its hint naming the payload and the audience. T019 waits on it.
- [x] T035 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Q2: where does the Knowledge section live once spec 048 removes Overview? Default: Diagnostics, beside the path index status.
- [x] T036 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Q3: a third database owned by `file-index`, or tables in `tervin-work`? Default: the third file (T004, T007).
- [x] T037 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Q4: build note promotion here, or leave it to spec 038 (agent skills)? Default: here, in agentskills.io's `SKILL.md` shape. T030 waits on it.
- [x] T038 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Q5: Reindex, Add note and Proposed notes are composed from the section's one action slot. Default: composed and listed in 048's `seen.md`.

---

## Phase 10: Gates

- [x] T042 [US1] Done: the scan scores from the blob and reads text only for the passages kept; 33 ms (32–33) against 50 ms in `cargo bench -p file-index --bench knowledge`, no new dependency; `passages_tied_at_the_limit_are_chosen_by_path_then_line`, `the_scan_scores_a_blob_as_cosine_scores_its_floats`. Fused is 98 ms because the words' query alone is 52 ms (`docs/PERFORMANCE.md`). Opened by T013 (2026-12-17): the cosine scan over 50,000 passages of 384 floats took 94 ms against the bench's 50 ms budget, and a fused answer 238 ms (`docs/PERFORMANCE.md`, "Project search at 50,000 passages"). Bring it under the budget: `sqlite-vec` if its MSRV and every platform's link allow, or a scan that keeps vectors decoded in memory per project.
- [x] T039 Done: `cargo clippy --workspace --all-targets -- -D warnings` 0 in gate 66 (2ba2325b, #738); `cargo fmt --all --check` clean and the NUL-byte sweep (with `bash`) finding only `ui/src/lib/markdown.test.ts`, CLAUDE.md's named exception, on a7e5bb2b (2026-12-18). `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files.
- [x] T040 Done in gate 66 (merge 2ba2325b, #738, tree 0dce1853): cargo 4918 passed, 0 failed, 3 ignored; vitest 6368 passed; lint, typecheck and clippy 0. The bound tests ran in those totals: `docs.cratemap.test.ts`, `ipc.registered.test.ts` (its `knowledge::` registration), `every_outbound_network_call_site_is_named_and_justified` in `nothing_leaves_this_machine.rs`. `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`docs.cratemap.test.ts` for T014, `ipc.registered.test.ts` for T010, T025, T027, T030, `every_outbound_network_call_site_is_named_and_justified` for T011) (SC-002).
- [ ] T041 **Seen 2027-01-01 in the e2e build's own window, on a locked screen, with a real Claude Code: it proposed a note, which was approved, listed and written to the project (after a fix that day). LEFT: passages by meaning from a real model, as the Ollama here has none that embeds.** [PARTLY SEEN: the e2e build in its own window on a locked screen, 2026-12-22, scratch profile, screenshots read. Seen: indexing on, Reindex, a passage found from the palette with its file and lines; a note written by hand, approved and in `.tervin/memory/`. Seen 2026-12-26 on an unlocked screen, with stand-ins: a small local server in place of LM Studio or Ollama is drawn with its model and the time it answered, and a search says "By words and meaning, fused."; a script speaking to `tervin mcp` proposed a note, Approve was pressed, and the note is under Approved and in `.tervin/memory/`. LEFT: the same with LM Studio or Ollama; a real Claude session proposing the note.] Real window, after 048 phase 6: switch indexing on for a project, reindex, search from the palette; choose LM Studio or Ollama and see `fused` with the model and the time (`TERVIN_LIVE_EMBEDDINGS=1` for the test); have a Claude session propose a note and approve it. Write what was and was not seen.

---

## Dependencies and execution order

- T001 first. T002 before every `[REVIEW]` task. T003 and T004 before T009.
- US1: T005, T006 need nothing; T007 after T002; T008 after T007; T009 after T005, T007, T008; T010 after T009; T011 after T010 and spec 009 T009 (only for a remote embedder's key; the local case does not need it); T013 after T011; T015 to T018 after 048 phases 2 and 6.
- US2: T019 after T008 and Q1; T020 needs only T001; T021 after 048 phase 6.
- US3: T023 after T002; T024 after T023; T025, T026 after T024; T027 after T025; T028 after 048 phase 6.
- US4: T029 needs only T001.
- US5: T030 after T025 and Q4. US6: T032 after T009.

## Parallel opportunities

- T003, T004, T005, T006 beside the review.
- T029 (MCP, read-only) beside all of US1.
- T023 (board) beside T007 (knowledge file).

## Implementation strategy

1. MVP: T001, T003 to T010 with T002's review. A person switches indexing on and searches text offline.
2. Embeddings (T011 to T013), the consent and the outbound row.
3. Fleet status (T029), which stands alone.
4. Memory (T023 to T028), then promotion and transcripts.
5. The Diagnostics section and the palette once 048 phases 2 and 6 land; gates.
