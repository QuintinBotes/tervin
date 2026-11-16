# Tasks: The code map

**Input**: [spec.md](spec.md), [research.md](research.md), [plan.md](plan.md), [review-gate.md](review-gate.md)

**Tests**: required (Principle II). Every task names its tests first, as claims about behaviour, against
the real thing: a real cargo workspace in a temporary directory read by the real `cargo`, real manifest
files, a real graphify output, real event shapes from each adapter. Each test must fail before the
implementation in its task is written. A Rust test that needs `cargo` returns early, saying so, when
`binaries::locate("cargo")` finds none; it never fails for an absent binary.

**Gate**: T003 (round 1 of the review of `review-gate.md`) is complete and was NO-GO; T022 (round 2,
over the tasks amended below) is complete and GO before any `[REVIEW]` task starts. Nothing here changes
the rules engine, the ledger, a SQLite schema or a shell hook.

**Amended 2026-11-16 for review round 1** (`docs/superpowers/plans/2026-11-16-graphs-review-round1.md`;
the answer to each finding is the table at the end of `review-gate.md`). Rewritten in place: T003 (done),
T007 to T010, T012, T014 to T018. New: T021 (built), T022 to T026. What moved, in one line each: no
`thread_worktrees`, `git_branches` or `gitStatus` call on the map path; roots from each Thread's recorded
placement, per render; HEAD from what the window already observed; `binaries::locate_cached` instead of
`locate`; `binaries::run_bounded` and `read_bounded` instead of size checks alone; answers bound to the
root and request generation they were asked under; the graph file's provenance in the header only;
"read" only with evidence the read completed; an execution test over the whole path.

**Amended 2026-11-16 for D1's answer** (the owner, through the coordinating session): the map is the
Code view of a Graph surface, not a fourth view of the dock. Spec 010's T069 builds the surface; T009
here is rewritten to add the view to it, and T004, T008, T011, T012 and T018 move with it. The gate
is unchanged: the surface adds no command, and `review-gate.md` claims nothing about where the view
is drawn beyond what it reads when it opens.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: US1 to US5 from spec.md
- **[REVIEW]**: part of the new IPC command `code_map_read`; waits for T003

---

## Phase 0: Owner decisions

The spec's D1 to D11, each with the default this file builds. An answer that differs reopens the task
named.

- [x] D1 [DECIDED by the owner 2026-11-16, through the coordinating session: its own surface, not a dock view] Where the map lives. A surface named Graph under More in the sidebar, full width, with Agents (spec 010) and Code (this spec) as its views and one timeline under both; the Terminal's column stays as a small live preview of the agent graph. Reopened T009, which is rewritten below; the surface itself is spec 010's T069.
- [ ] D2 [BLOCKED: owner] What opening the view reads. Default: the root listing only. Reopens T009.
- [ ] D3 [BLOCKED: owner] Which graph files. Default: `graphify-out/graph.json` at the project root, no picker. Reopens T015, T016 and `review-gate.md`.
- [ ] D4 [BLOCKED: owner] Unknot. Default: not read; no documented file exists. Reopens nothing until Unknot documents one.
- [ ] D5 [BLOCKED: owner] Links graphify inferred. Default: not drawn, counted. Reopens T017.
- [ ] D6 [BLOCKED: owner] Which relations make a module edge. Default: the import family. Reopens T016, T017.
- [ ] D7 [BLOCKED: owner] Whose events the overlay reads. Default: this window's Threads. Reopens T004, T012.
- [ ] D8 [BLOCKED: owner] Remembering a map across launches. Default: no. A yes that needs a schema change is a new gated task.
- [ ] D9 [BLOCKED: owner] Rust dev-dependency edges. Default: listed, not drawn. Reopens T008.
- [ ] D10 [BLOCKED: owner] One source at a time. Default: yes. Reopens T009.
- [ ] D11 [BLOCKED: owner] Which toolchain reads the workspace. Default: the person's default, cargo started from their home directory. Reopens T007, T008 and `review-gate.md`.

---

## Phase 1: Setup

- [ ] T001 [P] The graph file fixture. In a new empty temporary directory, write a three-file project (`a/x.ts` importing `b/y.ts`, `b/y.ts` importing `react`, and a `package.json` declaring `react`), run `graphify` 0.9.108 on it (`~/.local/bin/graphify`, the `graphifyy` package), and commit its `graphify-out/graph.json` and `.graphify_root` to `crates/tervin-app/tests/fixtures/graphify/` with the root rewritten to a placeholder the test substitutes. The exact command and graphify's version go in a comment at the top of `crates/tervin-app/tests/code_map.rs`. Check the fixture holds at least one `EXTRACTED` import link between two repository files, one link to `package.json`, and one `external` node; if graphify wrote no `INFERRED` link, add none by hand, and T015's inferred claim uses a second fixture whose one hand-edited link is said to be hand-edited in that comment.
- [ ] T002 [P] Test helpers in `crates/tervin-app/tests/code_map.rs`: `cargo_workspace(dir, members)` writing a real virtual workspace; `planted_traps(dir, marks)` writing a `.cargo/config.toml` that names `build.rustc`, `build.rustc-wrapper` and `build.rustc-workspace-wrapper`, and a `rust-toolchain.toml` whose `path` names a directory holding a `cargo`, each a script that writes a mark and then behaves; `tree_digest(dir)` hashing every file. These are `research.md` R1's experiments, kept.
- [x] T003 [DONE 2026-11-16, round 1: NO-GO, recorded at `docs/superpowers/plans/2026-11-16-graphs-review-round1.md`] Request the review of `review-gate.md` (`codex exec --sandbox read-only` over it and the files it cites) and write its findings and their resolution into that file. The findings needed no architectural change; each is answered in `review-gate.md`'s "Round 1 findings and answers" and in the tasks rewritten below.
- [ ] T022 Round 2: run `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-graphs-review-brief-round2.txt`, record the answer unedited in `docs/superpowers/plans/2026-11-16-graphs-review-round2.md`, and write its verdict and the resolution of each finding under "Round 2" in `review-gate.md`. Stop if a finding needs an architectural change. Blocks every `[REVIEW]` task.

---

## Phase 2: Foundational (no review needed)

- [x] T004 [US3] (placement) [BUILT b0b9273] Tests first, in a new `ui/src/surfaces/graph/codemap.test.ts`, over real event shapes copied from each adapter's constructor (Claude Code `file.read`, `patch.proposed`, `patch.applied`; ACP `file.read` and `patch.applied` with `authority: "tervin"`; Codex `file.changed`): `a_path_an_event_carries_is_placed_on_the_deepest_node_whose_directory_holds_it`, `a_relative_path_is_read_against_the_events_own_cwd`, `a_path_in_a_thread_worktree_is_placed_by_its_place_in_that_tree`, `a_path_outside_every_tree_is_counted_and_never_placed`, `a_prefix_that_is_not_a_whole_component_does_not_place_a_path` (`/src/tervin` does not hold `/src/tervin-app/x`), `a_shell_command_that_names_a_file_puts_nothing_on_the_map`, `a_tool_summary_that_names_a_file_puts_nothing_on_the_map`, `a_link_on_an_event_is_not_counted_a_second_time`, `a_proposed_change_is_never_counted_as_a_change`, `three_threads_reading_one_crate_are_three_on_its_node`, `a_scrubbed_playhead_counts_only_what_had_happened_by_then`, `a_codex_thread_says_it_reports_changes_and_not_reads`, `a_stored_thread_whose_events_are_not_loaded_is_named_as_not_included`, `the_overlay_reads_four_payload_fields_and_no_others` (asserts `OVERLAY_FIELDS` is exactly the four, and that an event of every other type in the vocabulary with a path-shaped string in every field places nothing). Then implement `codemap.ts`: `OVERLAY_FIELDS`, `touchesFrom(threads, cut)`, `placePath(path, cwd, roots)`, `overlayFor(nodes, touches)`. Pure; no IPC.
- [x] T005 [P] The transcript reader's `file.changed` (`research.md` R6, the finding). Tests first, in the `mod tests` of `crates/agent-runtime/src/claude/transcript.rs`, over transcript lines in the real JSONL shape the existing tests there use: `an_edit_in_a_transcript_is_a_change_only_once_its_result_says_it_succeeded`, `a_refused_edit_in_a_transcript_records_no_change`, `an_edit_whose_result_was_never_read_records_no_change`, `pending_file_changes_are_bounded_like_shell_calls`. Then hold a `FileChange` by `tool_use` id in a `FileChanges` beside `ShellCalls` (`transcript.rs:171-192`) and push `file.changed` on the matching `tool_result` when `is_error` is false. Run `crates/tervin-app/tests/review_attribution.rs` and say in the commit message that a refused edit in an observed session is no longer attributed.
- [x] T021 [P] [BUILT e994112] (review round 1, finding 3) A read is a read that completed. Tests first, in the `mod tests` of `crates/agent-runtime/src/claude/normalize.rs` (`a_read_is_recorded_only_once_its_result_says_it_succeeded`, `a_read_that_was_refused_or_found_nothing_records_no_read`) and `crates/agent-runtime/src/acp/normalize.rs` (`a_read_is_recorded_only_once_the_agent_reports_it_completed`, `a_read_the_agent_reports_failed_records_no_read`, `a_read_tervin_answered_itself_is_recorded_as_read`), each seen failing. Then both adapters write `file.read` from a successful result, Claude Code carrying the request's `limit` in `PendingTool`, and ACP closes a tool call that arrives already finished. No payload changed shape.
- [ ] T025 [P] [US3] (review round 1, finding 3, for events stored before T021) Tests first, in `ui/src/surfaces/graph/codemap.test.ts`: `a_read_whose_call_completed_successfully_just_before_it_is_drawn_as_read`, `a_read_with_no_successful_completion_before_it_is_drawn_as_asked_to_read` (the request-then-read order every stored event before `e994112` has), `a_read_after_a_failed_completion_is_drawn_as_asked_to_read`, `asked_to_read_is_never_counted_as_read_on_a_node`. Then `Verb` gains `"asked"`; `touchesFrom` draws a `file.read` as `read` only where the event before it in the same Thread is a `tool.completed` with `is_error` false, and `asked` otherwise; the inspector's word for it is "asked to read". `OVERLAY_FIELDS` keeps four rows; the verb of the `file.read` row is the condition's, which its comment says. The order this reads is a stated limit (`plan.md`, "The read fix").
- [ ] T006 [P] Tests first, in `ui/src/design/tervin/graph-layout.test.ts` and `graph.dom.test.tsx`: `the_code_view_is_laid_out_by_dagre_left_to_right_and_the_same_twice`, `an_edge_to_a_package_that_is_not_on_the_map_is_dropped_rather_than_creating_one`, `an_overlay_is_a_count_and_a_word_beside_the_node_and_in_its_name`, `a_package_is_never_drawn_running_or_waiting`, `in_the_code_view_an_edges_word_is_its_paths_title`, `the_canvas_names_packages_and_dependencies_in_the_code_view`. Then: `GraphView` gains `"code"`; `GraphNodeInput` gains `overlay`; the canvas `aria-label` per view; edge labels as `<title>` in the code view. `tailwind-usage.test.ts`, `type-floor.test.ts` and `dots.test.ts` must pass. If spec 010 T014 has landed, rebase onto its `GraphView` and keep both.

**Checkpoint**: the overlay is derivable and the canvas can draw a package. Nothing reaches the host yet.

---

## Phase 3: User Story 1 - The Rust workspace, when asked (P1) MVP

**Independent Test**: `cargo test -p tervin-app --test code_map` and `pnpm exec vitest run --maxWorkers=4 ui/src/design/tervin/codemap.dom.test.tsx ui/src/surfaces/graph`.

- [ ] T023 [US1] [REVIEW] (round 1, finding 1) A lookup that never starts the login shell. Tests first, in the `mod tests` of `crates/tervin-core/src/binaries.rs`, over a cache given rather than the process's own (as `forget_a_failure` is split out to be testable): `a_cached_lookup_finds_a_binary_on_the_inherited_path_without_the_cache`, `a_cached_lookup_before_the_probe_is_unproven_and_never_not_installed`, `a_cached_lookup_never_starts_the_login_shell` (a `$SHELL` that writes a mark; no mark, and the cache still empty), `a_cached_lookup_does_not_wait_on_a_probe_in_flight_past_its_deadline` (a lock held on another thread; the answer arrives within `LOOKUP_DEADLINE` plus one poll, as `Unproven`). Then `locate_cached(binary)` and `LOOKUP_DEADLINE` with its reason; `Located::note` gives the sentence. `locate` is unchanged.
- [ ] T024 [US1] [REVIEW] (round 1, finding 2) A runner whose output bound is enforced while it reads. Tests first, in `binaries.rs`'s `mod tests`, against real processes: `a_child_that_prints_past_the_bound_is_stopped_while_it_is_still_printing` (`/usr/bin/yes`, which never exits: the answer is `Overflow` and arrives well before the timeout, which is what shows the read stopped at the bound rather than collecting to the end), `a_child_within_the_bound_is_answered_with_its_status_and_output`, `a_child_that_outlives_the_deadline_is_killed_and_reported_as_timed_out`. Then `run_bounded(command, limit, max_bytes) -> Result<(ExitStatus, Vec<u8>), RunFailure>` with `RunFailure::{NotStarted, TimedOut, Overflow { limit }}`; the drain reads through `take(max_bytes + 1)`; one byte past kills and waits for the child. `run_briefly_for_status` becomes `run_bounded` with no byte bound, so the existing tests of it and of `run_briefly` pass unchanged.
- [ ] T007 [US1] [REVIEW] Tests first, in `crates/tervin-app/tests/code_map.rs`: `a_cargo_workspace_is_read_as_its_members_and_the_path_dependencies_between_them`, `a_registry_dependency_is_counted_and_not_drawn`, `a_dev_dependency_on_itself_draws_no_edge`, `a_dev_dependency_is_listed_and_not_drawn`, `reading_a_cargo_workspace_runs_nothing_the_repository_names` (T002's traps planted; no mark afterwards), `reading_a_cargo_workspace_writes_nothing_into_it` (`tree_digest` equal before and after; no `Cargo.lock` appears), `the_cargo_command_starts_in_home_with_fixed_arguments_and_no_network` (reads `cargo_command(cargo, root)`'s `get_current_dir`, `get_args` and `get_envs`: `--no-deps`, `--offline`, `--format-version 1`, `--manifest-path`, `RUSTUP_AUTO_INSTALL=0`, `CARGO_NET_OFFLINE=true`), `a_cargo_that_was_not_found_says_the_binaries_sentence_and_unproven_is_never_not_installed`, `a_cargo_that_fails_is_an_error_naming_its_status_and_never_an_empty_map`, `cargo_output_past_the_bound_is_an_overflow_error_and_never_a_truncated_map` (a real member whose `[package.metadata]` holds a string longer than the small bound handed to `read_cargo(root, max_bytes)`; the error names the bound), `the_answer_names_the_root_it_read`, `this_repository_reads_as_the_eleven_crates_the_architecture_document_draws` (reads the real tree from `CARGO_MANIFEST_DIR`'s workspace and compares member names and path edges with a list written in the test; returns early without cargo). They fail to compile until T008.
- [ ] T008 [US1] [REVIEW] Implement, in one commit because each pair is bound: `crates/tervin-app/src/code_map.rs` with `cargo_command`, `read_cargo`, the cargo arm (cargo's path from `binaries::locate_cached`, run through `binaries::run_bounded`), `read_bounded`, the `CodeMap` types with `root`, and `code_map_read`; `mod code_map` and `code_map_read` in `generate_handler!` (`crates/tervin-app/src/lib.rs:1089`); a section in `docs/ARCHITECTURE.md` naming `code_map.rs`, what it may run, why it starts cargo from home, that nothing on the path starts git or a login shell, and the trust boundary `review-gate.md` item 1 states (`docs.cratemap.test.ts`); `codeMapRead` and its types in `ui/src/lib/api.ts` with its `invoke()` (`ipc.registered.test.ts`) and a first reader in a new `ui/src/surfaces/graph/useCodeMap.ts` (`exports.reachable.test.ts`). Bounds per the plan's table, each with its reason. The message names the three tests that bound it. Depends on T023 and T024.
- [ ] T009 [US1] (placement) Tests first, in a new `ui/src/design/tervin/codemap.dom.test.tsx` and in `ui/src/surfaces/graph/graphsurface.dom.test.tsx` (spec 010 T069's): `opening_the_code_view_lists_the_root_and_reads_and_runs_nothing_else` (an API spy sees `fsListDir` and no `codeMapRead`, `threadWorktrees`, `gitBranches` or `gitStatus`), `each_source_the_root_has_is_offered_with_what_pressing_it_does`, `the_offer_for_a_graph_file_names_no_commit_and_no_time` (round 1, finding 8: the root listing cannot know either), `the_cargo_row_says_it_runs_cargo_metadata_from_your_home_directory` (and that it is the cargo the person's environment selects), `a_map_names_its_source_when_it_was_read_and_what_it_cannot_tell`, `a_root_with_no_source_says_which_files_it_looked_for`, `the_switch_offers_agents_and_code_and_keeps_the_timeline_under_both` (replaces T069's `no_view_switch_is_drawn_while_agents_is_the_only_view`), `the_palette_row_opens_the_graph_surface_on_the_code_view`, `leaving_the_surface_and_coming_back_keeps_the_maps_read_and_runs_nothing_again`, `changing_project_drops_the_map_and_returns_to_the_offer`, `an_answer_for_a_project_left_while_it_was_read_is_dropped`, `an_answer_from_before_a_return_to_the_same_project_is_dropped` (A, press, B, A, then A's first answer arrives: not kept), `an_answer_naming_another_root_than_the_one_asked_about_is_dropped`, `a_second_source_read_is_a_switch_and_never_a_merge`, `the_terminal_preview_draws_no_code_map` (in `ui/src/surfaces/terminal/dock.dom.test.tsx`). Then: `code` joins `GRAPH_VIEWS` in `GraphSurface.tsx` and the Code branch beside the Agents one (`graphView` and `showGraph` are spec 010 T069's); `codeMaps` and `codeMapGeneration` in `store.ts`, not persisted, the generation raised and the maps dropped on every adoption of a project root; `useCodeMap.ts` capturing `{ root, generation }` per press; `CodeMap.tsx`; the palette's "Show the code map" calling `showGraph("code")` in `CommandPalette.tsx`, with its test in `palette.dom.test.tsx`; the two empty sentences registered in `components/empty.dom.test.tsx` and every new file under `surfaces/graph/` in its census; the README's Graph bullet says the Code view reads only on a press and what each source runs. `surfaces/graph` is already in `REDRAWN_FOLDERS` (spec 010 T069), so nothing joins `REDRAWN_FILES`. Depends on spec 010 T069.
- [ ] T010 [US1] [REVIEW] Test first, in the `mod tests` of `code_map.rs`: `only_the_cargo_arm_starts_a_process_and_nothing_here_writes`, which reads the module's own non-test source and fails on a second `Command::new`, any `std::process` use outside `cargo_command`, any `fs::write`, `File::create`, `OpenOptions`, `create_dir` or `remove_` call, after `no_route_here_writes_or_runs_anything` in `crates/block-engine/src/workspace_dir.rs:1903`, and (round 1, finding 1) any call that reaches a process through a helper: `thread_worktrees`, `git_service`, `binaries::locate(`, `run_briefly`. It passes on T008's code and exists to fail on the next change. It is a tripwire for this file only; T026 is the test of the path.
- [ ] T026 [US1] [REVIEW] (round 1, finding 1) The whole path, executed. Test first, in a new `crates/tervin-app/tests/code_map_spawns.rs`, one `#[test]` in a test binary of its own so that the environment it sets and `binaries`' cache it inspects are its process's alone: `reading_every_arm_starts_no_git_and_no_login_shell`. It locates the real cargo first (returning early, saying so, without one), then sets `PATH` to a directory holding a `git` that writes a mark followed by the real cargo's directory, and `SHELL` to a script that writes a mark; plants in a temporary project a real `git init` with `core.fsmonitor` naming a marking script and a tracked `.gitattributes` selecting a filter whose `clean` is a marking script, with a modified tracked file; T002's cargo traps; a `package.json` workspace; and T001's graph file. It reads all three arms through the function `code_map_read` calls, and asserts no mark exists afterwards and `binaries::login_path_is_resolved()` is still false. Passes on T008 and T016's code. Seen failing first against a deliberate variant of the cargo arm that calls `binaries::locate` and `git_service`'s status read, which marks both, and the commit says so.

**Checkpoint**: US1 ships alone: the crate map of a Rust repository, read on press.

---

## Phase 4: User Story 2 - A way into one package (P1)

- [ ] T011 [US2] (placement) Tests first, in `codemap.dom.test.tsx` and `ui/src/surfaces/graph/usecodemap.test.ts`: `opening_a_package_lists_its_directory_one_level_at_a_time_through_the_existing_command`, `the_breadcrumb_says_where_the_reader_is_and_goes_back_a_level`, `a_level_with_no_graph_file_has_no_edges_and_says_where_module_edges_come_from`, `an_ignored_directory_is_drawn_as_ignored_in_words`, `the_overlay_is_drawn_at_every_level_by_the_same_placement`. Then implement the drill-in in `useCodeMap.ts` with `fsListDir`; no command is added.

---

## Phase 5: User Story 3 - The agents on the map (P1)

- [ ] T012 [US3] Tests first, in `codemap.dom.test.tsx`: `three_threads_in_rules_engine_read_three_threads_on_its_node`, `the_inspector_lists_each_thread_with_what_it_read_asked_to_read_proposed_and_changed_and_when`, `a_file_outside_the_map_is_counted_under_outside_this_map`, `a_codex_thread_reads_reports_changes_not_reads`, `a_stored_thread_not_opened_is_named_as_not_included`, `the_overlay_follows_the_surfaces_playhead` (placement: was `..._docks_playhead`), `the_overlay_is_never_a_colour_alone` (each count has its word in the node's accessible name); and for review round 1: `a_thread_launched_after_the_map_was_read_places_its_paths_in_its_worktree` (finding 7: a Thread added to the store with an `isolated` placement after the read, and its edit under `crates/rules-engine/` in that worktree lands on the node, with no read of anything), `a_thread_with_no_recorded_placement_says_so_in_the_inspector` (its paths under no root are outside this map, and the inspector says why), `a_thread_whose_loaded_events_reached_the_cap_says_its_later_events_are_not_on_the_map` (finding 5: from spec 010 T046's mark on the Thread; the beginning is on the map and the end is what is missing), `the_view_calls_no_thread_worktrees_and_no_git` (an API spy over a read and a scrub). Then draw it from T004's functions in `useCodeMap.ts` and `CodeMap.tsx`, with the roots derived per render from the project root and each Thread's `placement` (`isolated`: `worktree.path`; `shared`: `path`), and `codemap.ts`'s header comment saying so in place of `thread_worktrees`. Depends on T004, T005 and T025: the word "changed" is not drawn for an observed session until T005 has landed, nor "read" without T025's evidence; and on spec 010's timeline bounds (built, `spans_every_recorded_event_and_draws_dots_only_for_the_milestones`) and T046 (the capped-history mark).

---

## Phase 6: User Story 4 - TypeScript workspaces and project references (P2)

- [ ] T013 [US4] [REVIEW] Tests first, in `crates/tervin-app/tests/code_map.rs`, over real files written into a temporary directory: `an_npm_workspace_glob_finds_the_directories_that_hold_a_package_json_and_no_others`, `a_pnpm_exclusion_removes_the_directory_it_names_and_the_root_is_always_a_member`, `a_star_does_not_match_a_directory_whose_name_begins_with_a_dot`, `a_declared_dependency_on_a_workspace_name_is_an_edge_labelled_with_its_range`, `a_tsconfig_reference_is_an_edge_and_comments_and_a_slash_star_in_a_string_do_not_break_the_read` (the fixture copies this repository's `tsconfig.json` and `tests/e2e/tsconfig.json` verbatim beside the reference), `extends_is_not_an_edge`, `a_reference_outside_the_project_is_named_and_not_read`, `a_reference_cycle_stops_and_says_where`, `a_symlinked_workspace_directory_is_not_followed`, `a_manifest_over_the_bound_is_named_without_being_read`, `a_yarn_object_form_is_named_as_a_form_tervin_does_not_read`, `this_repository_reads_as_one_typescript_package_and_says_why`; and in `code_map.rs`'s `mod tests`, for `read_bounded` (round 1, finding 2): `a_file_that_grew_past_its_bound_after_the_check_is_refused_by_the_read` (`read_bounded` handed a file larger than its bound with no metadata check before it: the error names the file and the bound), `a_file_within_the_bound_is_read_whole`.
- [ ] T014 [US4] [REVIEW] Implement the `node` arm in `code_map.rs`: `jsonc_to_json` (with its own unit tests: a `//` inside a string, `/*` inside a string, a trailing comma before `}` and `]`, an unterminated comment refused), the workspace walk with `globset`, the `serde_norway` read of `pnpm-workspace.yaml` (its `Cargo.toml` line carrying `block-engine`'s note), and the edges. Every file through `read_bounded` after its metadata check. `MAX_MEMBER_BYTES` is `block_engine::workspace_dir::MAX_MEMBER_BYTES`.

---

## Phase 7: User Story 5 - Module edges from a graph file (P2)

- [ ] T015 [US5] [REVIEW] Tests first, in `crates/tervin-app/tests/code_map.rs`, over T001's fixture: `a_graphify_file_is_read_as_file_pairs_with_their_relations_and_confidence`, `a_link_inside_one_file_is_no_pair`, `an_external_node_places_nothing`, `a_link_to_a_manifest_is_counted_as_a_declared_package_and_is_no_pair`, `an_inferred_link_is_counted_and_never_a_pair`, `the_answer_carries_graphifys_version_its_commit_and_the_files_time_and_no_head` (round 1, findings 1 and 8: provenance is the answer's, HEAD is the window's), `a_graphify_out_without_a_graph_file_is_said_by_the_read`, `a_graph_built_for_another_root_is_refused_by_name`, `a_graph_file_over_the_bound_is_named_without_being_read`, `a_graph_file_without_source_files_or_relations_is_refused_rather_than_half_drawn`, `no_label_or_source_text_crosses_in_the_answer` (the fixture's node labels and any string field other than paths, relation names and confidence tiers are absent from the serialised answer).
- [ ] T016 [US5] [REVIEW] Implement the `graph_file` arm: size check before open, `read_bounded` under `MAX_GRAPH_FILE_BYTES`, `.graphify_root` comparison, the minimal structs, the reduction. No HEAD and no `git-service` call. `IMPORT_FAMILY` and `MANIFESTS` are constants with the reason for each member.
- [ ] T017 [US5] Tests first, in `codemap.test.ts` and `codemap.dom.test.tsx`: `file_pairs_roll_up_to_the_children_on_screen_and_a_pair_inside_one_child_is_no_edge`, `only_the_import_family_is_drawn_and_the_other_relations_are_counted_in_the_inspector`, `the_header_says_built_at_and_head_as_this_window_last_observed_it_or_built_at_head` (HEAD is the store's `gitStatus.head_sha` when `gitStatus.root` is the project root), `the_header_says_head_not_observed_when_the_window_has_no_status_for_this_root` (and asks for none), `the_header_counts_what_graphify_inferred_and_was_not_drawn`, `the_top_level_of_a_graph_file_is_the_repositorys_directories`. Then implement `rollUp` and the graph-file header.

---

## Phase 8: Polish and gates

- [ ] T018 (placement) In the real window (`pnpm app`) on this repository: open the Graph surface from More and the Code view from the palette, confirm nothing was read before a press, and leave the surface and come back to confirm nothing is read again; read the Cargo workspace and record which cargo answered, or the sentence `binaries` gave if none did (`research.md` R1 found none on a login, non-interactive PATH on this machine), and whether `binaries`' PATH cache was already warm when it was pressed; with `ps -A -o pid,ppid,comm` sampled while each arm is read, record that no `git` and no login shell was a child of Tervin; read `~/Projects/tervin`'s `graphify-out/graph.json` by opening that checkout, and time the host's reduction of the 20.2 MB file; run two agents that read and edit under `crates/rules-engine/` and check the node's count and the inspector against their timelines; photograph the Code view at full width in both themes. Write what was seen and what was not into the commit message and, where it is a defect, `docs/superpowers/TODO.md`.
- [ ] T019 `docs/COMPONENTS.md` gains the `CodeMap.tsx` row; the `Graph.tsx` row says it has a code view; `SECURITY.md` is read for its outbound list and is not changed, because nothing here sends anything, which the commit message says.
- [ ] T020 Run `cargo fmt`, `cargo clippy --workspace`, `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`, `pnpm lint`, `pnpm typecheck` and the NUL-byte sweep from `CLAUDE.md` with `bash`; record each result in the commit message.

---

## Dependencies and execution order

- T001 and T002 before the Rust tests that use them (T007, T013, T015, T026). T003 (done) and T022 before every `[REVIEW]` task.
- T004, T005 and T006 need no review and can start at once, in parallel; T021 is built; T025 needs no review and can start at once.
- US1: T023 and T024, then T007, then T008, then T009 and T010. MVP. T009 also needs spec 010's T069, the surface it adds a view to; T069 depends on nothing in either spec. T026 after T008 and T016, since it reads all three arms.
- US2 (T011) after T009.
- US3 (T012) after T004, T005, T009 and T025, and after spec 010's T046 for the capped-history mark.
- US4 (T013, T014) after T008; US5 (T015, T016, T017) after T008 and T001. US4 and US5 both edit `code_map.rs`; in one worktree, one after the other.
- **Spec 010** (placement) builds the Graph surface (its T069) and adds Trace and pan and zoom to `Graph.tsx` and `graph-layout.ts`. This spec waits on T069 alone; for the shared files, whichever lands second rebases, and both keep `dagre`.

## Parallel opportunities

```text
Agent A: T004 → T025 → T012 (after T009)         (codemap.ts, the overlay)
Agent B: T005, T021 (both built)                  (agent-runtime)
Agent C: T006                                     (Graph.tsx, graph-layout.ts)
After T022: T023 → T024 → T007 → T008 → T010 → T013 → T014 → T015 → T016 → T026   (binaries.rs, then code_map.rs, one at a time)
```

## Implementation strategy

1. MVP: T001 to T010 with T022 to T024 and T026. A Rust repository's crate map, read on press, with nothing run that the repository named and nothing started but cargo.
2. The overlay: T011, T012. Three agents in `rules-engine`, visible.
3. TypeScript and the graph file: T013 to T017.
4. Real window and gates: T018 to T020.

Commit per task group. Each message says which consistency tests bound it and what was verified and how.
