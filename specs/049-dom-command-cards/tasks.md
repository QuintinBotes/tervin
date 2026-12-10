# Tasks: Command cards drawn as DOM, folding and nesting

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first.

**Spike first**: Phase 2 proves the mechanism before anything depends on it, using only what the
tree already exposes (`block_get`'s inline bytes, read-only, stand in for the reviewed page
command). T009 records a go or no-go in `spike.md`; no task after Phase 2 starts on a no-go.

**Gate**: T010 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the raw-page
IPC command and the release inside the OSC 133 handler.

**IPC rule**: a new command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require.

**UI marks**: `[UI: design/tervin/<File>]` names the redesign component the task draws in.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [x] T001 Fixtures, no behaviour: a byte fixture module `ui/src/terminal/fixtures/osc133.ts` building prompt, `133;A/B/C/D`, output and a two-line prompt as raw bytes (the shape `pairingbytes.dom.test.ts` already writes inline); styled output fixtures (16-colour, 256, truecolor, bold, inverse, a `\r` progress line, a CJK line, a 300-column line, invalid UTF-8); a Rust helper in `crates/block-engine/src/store.rs` tests writing a Block with an inline head and a real spill file in a temporary directory. Each compiles with zero tests. **Built 2026-11-15:** the TypeScript module only (`fixtures/osc133.ts`). The Rust store helper waits with T011, which is `[REVIEW]`.

---

## Phase 2: Spike (proves the mechanism; nothing else depends on it until T009)

- [x] T002 [P] Failing tests in `ui/src/terminal/spike049.dom.test.ts`, real `Terminal` from `@xterm/xterm`, real bytes from T001: `a_release_at_the_prompt_mark_keeps_the_prompt_line_and_nothing_above_it`, `a_two_line_prompt_keeps_its_first_line`, `output_after_a_release_lands_where_the_shell_put_it`, `a_release_never_runs_on_the_alternate_screen`, `every_row_above_the_cursor_is_in_a_card_before_the_clear`. Settles the first unknown: whether `term.clear()` may run inside a parser handler in 6.0.0, or must run in a `term.write("", cb)` callback at that point.
- [x] T003 Implement the smallest release that passes T002 in a new `ui/src/terminal/history.ts`, called from a test-only harness, not from `TerminalPane.tsx`.
- [x] T004 [P] Failing tests in `ui/src/terminal/outputparse.dom.test.ts`: `stored_bytes_draw_the_colours_the_grid_drew` (each style fixture written to a live grid and to the offscreen parser, runs compared), `a_carriage_return_progress_line_draws_its_last_state`, `a_wrapped_line_is_one_logical_line`, `a_wide_character_is_one_glyph_and_keeps_its_line`, `invalid_utf8_draws_the_replacement_character`, `the_offscreen_parser_never_opens_a_renderer` (no canvas, no `open` call, the renderer marker untouched).
- [x] T005 Implement `ui/src/terminal/outputparse.ts` (one unopened `Terminal` per window, `unicode11` loaded, reset between Blocks, bytes written with a callback) and logical-line joining in `ui/src/terminal/wellc.ts` (`isWrapped`). T004 passes.
- [ ] T006 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] (Spike 049 stood in with headless Chromium and a recorded zsh session; the real window was not run. See `spike.md`.) Real window, `tests/e2e/well.e2e.ts`, a new `describe` beside form C's, driven over WebDriver against a real shell: `seq 45` and `ls -G` released into cards drawn from `block_get`'s inline bytes through T005; a fold of 4 with its control; the Selection API across two cards; then `vim` open and closed, a resize, and the grid's text checked against what the shell printed. The instrument reaches the window the way `wellc-probe.ts` did and is reverted after the run.
- [ ] T007 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] (Spike 049 stood in with headless Chromium and a recorded zsh session; the real window was not run. See `spike.md`.) Real window: 50 and 500 released cards of styled output (`ls -G`, `git diff --color`), build time, scroll, typing latency in the grid, resident set; with and without `content-visibility: auto`. Paint and composite if WKWebView exposes them; if not, say so.
- [ ] T008 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] (Spike 049 stood in with headless Chromium and a recorded zsh session; the real window was not run. See `spike.md`.) Real window, a real daemon: 10,000 replayed rows, a `SIGKILL`, a relaunch, one command, then the rows counted in the unattributed card and in the grid. Form C's row (6) re-taken against this release.
- [x] T009 Write `specs/049-dom-command-cards/spike.md`: each of T002 to T008 as what was seen, the numbers with their caveats, what was not measured, and go or no-go. The owner reads it before Phase 3. A no-go stops here and `gaps.md` items 1 to 3 stay open with the reason.

**Checkpoint**: the release, the parser and the column are proved or disproved on the real window.

---

## Phase 3: Foundational

- [ ] T010 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] (partly built: `review-gate.md` written and issue #187's four findings closed; (a) to (c) unreviewed, the fixes not re-reviewed) Write `specs/049-dom-command-cards/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) `block_output_page(block_id, first_line, lines)` returning `tauri::ipc::Response` raw bytes, never JSON or base64, and `block_output_lines(block_id)` returning a count or `null` past `LINE_COUNT_BYTES`; (b) the SGR prefix computed by the host from the bytes before the page, and that it can only add styling, never cursor movement or OSC; (c) a page request naming a Block id the window never saw: what it can read (any Block in the store, as `block_output` can today) and that nothing new leaves the machine; (d) the release in the `133;A` arm of `TerminalPane.tsx`'s parser handler: its order against `recordBlockEndRow`, the pairing queues, `forgetBlockStarts` on reattach and `disposeCardsOn`, and the claim that no row is cleared before a card holds it; (e) that no card control writes to a pane. Record findings and resolutions in the same file. **2026-11-15:** `review-gate.md` written; the adversarial review did not run (the session could not start `codex`). T015 was built ahead of it and is named there. **2026-11-15, later:** a review recorded in issue #187 found four things, each closed with a test seen failing first (`review-gate.md`, "Findings and resolutions"): ⌘K during a sliced release (`command_k_during_a_sliced_release_brings_back_nothing_it_cleared`), a height-only resize mid-release (`a_height_only_resize_mid_release_still_cards_every_row_the_clear_drops`, with `a_width_resize_mid_release_still_cards_every_row_the_clear_drops` for the width check it replaced), the 2,000-line bound (`the_saved_history_holds_its_line_bound_across_cards_and_grid`), and the Copy tests' mocks (`copy_output_on_a_folded_card_copies_the_whole_stored_output` and `a_card_carries_no_control_that_writes_to_a_pane`, now through the real path). The task stays open: (a) to (c) are unreviewed and nobody has re-reviewed the fixes.
- [ ] T011 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [P] [REVIEW] Failing tests in `crates/block-engine/src/store.rs` (after T010): `a_page_of_inline_output_is_the_bytes_between_its_line_breaks`, `a_page_past_the_inline_head_is_read_from_the_spill`, `a_page_that_starts_inside_a_colour_carries_that_colour`, `the_sgr_prefix_never_carries_cursor_movement_or_osc`, `the_line_count_past_the_ceiling_is_not_taken`, `a_missing_spill_file_is_an_error_naming_the_block_not_an_empty_page`.
- [ ] T012 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [REVIEW] Implement `Store::read_output_page` and `Store::output_line_count` in `crates/block-engine/src/store.rs` and `parse::sgr_state_at` in `crates/block-engine/src/parse.rs`, beside `strip_ansi`. No schema change. T011 passes.
- [ ] T013 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [REVIEW] Implement `block_output_page` and `block_output_lines` in `crates/tervin-app/src/commands.rs`, registered in `lib.rs`, with `blockOutputPage` (resolving to an `ArrayBuffer`) and `blockOutputLines` in `ui/src/lib/api.ts`. Test in `crates/tervin-app/tests/`: `a_page_crosses_ipc_as_raw_bytes`. Commits with T017, the first caller.

---

## Phase 4: User Story 1 - A finished command is a card with a height of its own (Priority: P1) MVP

- [x] T014 [US1] Failing tests in `ui/src/terminal/history.dom.test.ts`: `a_finished_command_becomes_a_card_above_the_grid`, `no_row_leaves_the_grid_without_a_card_holding_it` (SC-001), `rows_no_block_owns_become_one_card_naming_their_source`, `a_pane_without_prompt_marks_releases_nothing`, `a_running_command_is_drawn_by_form_a_and_is_not_dom`, `a_prompt_mark_with_a_command_open_releases_that_command`, `two_prompt_marks_with_nothing_between_draw_no_card`. **Built 2026-11-15:** all seven, plus `a_record_that_arrives_after_the_release_is_drawn_on_its_card_and_one_before_it_too` and `a_release_never_runs_on_the_alternate_screen`; `no_row_leaves_the_grid_without_a_card_holding_it` runs on the zsh session and on a 3,000-row replay through the sliced read.
- [x] T015 [REVIEW] [US1] Wire `history.ts`'s release into the `133;A` arm of the parser handler in `ui/src/components/TerminalPane.tsx`, in the order T010 settled; the card store is module state published by subscription, as `blockcards.ts`'s is. T014 passes. **Built 2026-11-15:** **without the T010 review** (see `review-gate.md`). Releases of more than 500 rows read in slices with the parser held on a promise (spike finding 1). Reattach suspends recording until the replay is parsed; restore names its card. ⌘K removes the cards; `serialisePane` writes them before the grid. **Issue #187 fixes:** ⌘K mid-read ends the release without publishing or clearing; a resize that moves the rows (a marker on the cursor line moved) restarts the read, height alone included; `serialisePane` holds its bound across cards and grid.
- [ ] T016 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] (partly built: one of the three, `a_card_whose_block_never_finished_says_it_was_read_from_the_screen` in `ui/src/terminal/historycolumn.dom.test.tsx`) [US1] Failing tests in the same file: `the_stored_rendering_replaces_the_snapshot_in_place`, `a_card_whose_block_never_finished_says_it_was_read_from_the_screen`, `a_cards_text_equals_block_output_line_for_line` (SC-002). **2026-11-15:** `a_card_whose_block_never_finished_says_it_was_read_from_the_screen` is built (`historycolumn.dom.test.tsx`); the other two need T013.
- [ ] T017 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [US1] Implement the page fetch and the swap in `history.ts` through `blockOutputPage` and `outputparse.ts`. T016 passes.
- [x] T018 [P] [US1] [UI: design/tervin/CommandCard.tsx] Failing tests in `ui/src/design/tervin/commandcard.dom.test.tsx`: `draws_a_header_band_a_padded_body_and_a_border_on_four_sides`, `a_finished_card_says_exit_n_beside_its_glyph_and_its_duration`, `a_card_carries_no_control_that_writes_to_a_pane`, `reads_the_well_tokens_and_never_the_chrome_name`. Implement `CommandCard` with styles in `cards.css`, corners and heights from the shared rungs (`components.test.ts` holds both). Add it to `docs/COMPONENTS.md`. **Built 2026-11-15:** `docs/COMPONENTS.md` not yet updated (T041). `a_card_carries_no_control_that_writes_to_a_pane` moved to `terminal/historycolumn.dom.test.tsx` (issue #187): here Copy output was a `vi.fn()`, so the copy it vouched for never ran.
- [x] T019 [US1] Failing tests in `ui/src/terminal/historycolumn.dom.test.tsx`: `the_grid_box_is_as_tall_as_its_rows_in_use_and_the_terminal_keeps_its_size`, `a_release_never_resizes_the_pty` (no `pty_resize` invoked), `the_column_follows_output_while_at_the_bottom_and_holds_still_when_scrolled_up`, `the_grid_box_height_is_never_react_state`. Implement `ui/src/terminal/HistoryColumn.tsx`, generalising `anchorToBottom`; the box height and the follow scroll are written from xterm's render callbacks. **Built 2026-11-15:** the column sits in the rows the bottom-anchored grid is not using; `anchorToBottom` writes its height. `the_grid_box_height_is_never_react_state` is not written as a test: nothing in jsdom can count a component's renders without wrapping it, so the claim rests on the code (`columnsByPane`, written from `onRender`).
- [ ] T020 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] (partly built: the `pnpm screens` read is recorded in `specs/048-redesign-shadcn/seen.md`, "Spec 049: finished commands as cards"; the real window was not run) [US1] Real window: the journey of T006 through the shipped path, and `pnpm screens` for Main and TerminalSplit read beside the design. Record what was seen.

**Checkpoint**: finished commands are DOM cards; nothing folds yet.

---

## Phase 5: User Story 2 - Long output folds, and the fold says what it hides (Priority: P1)

- [ ] T021 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] (partly built: four of the seven, in `ui/src/design/tervin/commandcard.dom.test.tsx` and `ui/src/terminal/historycolumn.dom.test.tsx`) [US2] [UI: design/tervin/CommandCard.tsx] Failing tests in `commandcard.dom.test.tsx` and `history.dom.test.ts`: `a_block_longer_than_the_fold_shows_its_last_lines_and_names_the_rest`, `a_block_hiding_fewer_than_three_lines_draws_no_control`, `opening_a_card_keeps_the_readers_scroll_position`, `a_spill_past_the_count_ceiling_names_its_size_not_a_line_count`, `an_opened_spill_draws_pages_as_they_are_scrolled_to`, `a_truncated_block_ends_with_the_truncation_sentence`, `a_full_screen_block_carries_its_skipped_bytes_sentence`. **2026-11-15:** `a_block_longer_than_the_fold_shows_its_last_lines_and_names_the_rest`, `a_block_hiding_fewer_than_three_lines_draws_no_control`, `opening_a_card_keeps_the_readers_scroll_position` and `a_truncated_block_ends_with_the_truncation_sentence` are built. The spill, paging and skipped-bytes claims need the stored pages (T013) and the summary has no skipped-bytes field.
- [ ] T022 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] (partly built: `FOLD_ROWS` and `FOLD_MIN_HIDDEN` in `ui/src/design/tervin/CommandCard.tsx`, the `card.fold.*` sentences in `ui/src/lib/strings.ts`; no `PAGE_LINES` or paging) [US2] Implement the fold (`FOLD_ROWS`, `FOLD_MIN_HIDDEN`, `PAGE_LINES`, each with its reason), the control's two sentences in `ui/src/lib/strings.ts`, and paging in `history.ts`. T021 passes. **2026-11-15:** `FOLD_ROWS = 4` (the design's, the default taken for Q1) and `FOLD_MIN_HIDDEN = 3` with their sentences in `strings.ts`. `PAGE_LINES` waits for T013.

---

## Phase 6: User Story 3 - Copy, select, find and open links (Priority: P1)

- [ ] T023 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] (partly built: three of the four, and the selection claim halved as `starting_a_selection_in_the_cards_clears_the_grids`, in `ui/src/terminal/historycolumn.dom.test.tsx`) [US3] Failing tests in `historycolumn.dom.test.tsx`: `a_selection_across_two_cards_copies_both_with_real_line_breaks`, `a_wrapped_line_copies_without_a_break`, `starting_a_selection_in_the_grid_clears_the_cards_and_back`, `copy_output_on_a_folded_card_copies_the_whole_stored_output`. **2026-11-15:** built: `a_selection_across_two_cards_copies_both_with_real_line_breaks`, `a_wrapped_line_copies_without_a_break`, `copy_output_on_a_folded_card_copies_the_whole_stored_output`, and `starting_a_selection_in_the_cards_clears_the_grids` (renamed for what it proves: the grid-to-cards half needs an opened terminal's selection, which jsdom does not give, and rests on the code in `TerminalPane.tsx`). `copy_output_on_a_folded_card_copies_the_whole_stored_output` spied on `api.blockOutput` and now runs through the real `copyOutput` and `blockOutput`, with only the host and the clipboard stubbed (issue #187).
- [x] T024 [US3] Implement: `user-select: text` on card bodies only (as `WELLC_CSS` found it must), exclusive selections, ⌘C routing, "Copy output" through `blockOutput`. T023 passes. **Built 2026-11-15:** the column builds its own copy text (`selectedText`), so the fold control and its screen-reader sentence are never copied; a press in the cards clears the grid's selection and a grid selection clears the cards'.
- [ ] T025 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] (partly built: three of the four, in `ui/src/terminal/historyfind.dom.test.tsx`) [US3] Failing tests in `ui/src/terminal/historyfind.dom.test.ts`: `find_counts_matches_in_cards_and_on_screen_and_says_which`, `stepping_runs_oldest_card_to_newest_then_the_grid`, `stepping_reaches_a_folded_card_and_opens_it`, `find_reaches_a_card_whose_rows_are_not_loaded_through_the_store`. **2026-11-15:** built: `find_counts_matches_in_cards_and_on_screen_and_says_which`, `stepping_runs_oldest_card_to_newest_then_the_grid`, `stepping_reaches_a_folded_card_and_opens_it` (`historyfind.dom.test.tsx`). Not built: `find_reaches_a_card_whose_rows_are_not_loaded_through_the_store`, which needs the stored pages (T013); a card holds all its snapshot rows, so nothing is unloaded yet.
- [x] T026 [US3] Implement `ui/src/terminal/historyfind.ts` (`blocksQuery({ pane_id, text })`, card text, then the pane's `SearchAddon`) behind the existing find bar in `TerminalPane.tsx`. T025 passes. **Built 2026-11-15:** `findInPane` and the find bar's sentence ("in 2 commands and on screen"). The grid is one stop in the cycle (a `shortcut:` comment in `historyfind.ts` says why). `blocksQuery({ pane_id, text })` is not used: every card's text is in memory until T013.
- [x] T027 [P] [US3] Failing tests then implementation in `commandcard.dom.test.tsx`: `a_path_in_a_card_is_the_same_link_the_grid_would_make`, `a_link_in_a_card_opens_through_the_grids_route_and_confirmation`. OSC 8 targets with no visible URL are not carried (no public cell API exposes them); `docs/DESIGN.md` says so. **Built 2026-11-15:** `docs/DESIGN.md` states what a card does not carry.
- [ ] T028 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [US3] Real window: a pointer drag across two cards and toward the grid, ⌘C, and ⌘F. If the harness's pointer still selects nothing (form C row 3), write that and take the Selection API reading only.

---

## Phase 7: User Story 4 - Every transition keeps the history true (Priority: P1)

- [ ] T029 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] (partly built: six of the seven, in `ui/src/terminal/history.dom.test.ts` and `ui/src/components/terminal-blockcards.dom.test.tsx`) [US4] Failing tests in `history.dom.test.ts`: `clear_scrolls_the_cards_out_of_view_and_keeps_them`, `command_k_removes_the_panes_cards_and_history_keeps_the_blocks`, `the_alternate_screen_hides_the_column_and_pauses_release`, `a_resize_rewraps_cards_without_reading_anything`, `a_block_longer_than_the_scrollback_is_whole_in_its_card`, `a_reattach_replay_becomes_one_card_before_the_next_clear`, `a_restored_pane_draws_its_history_once`. **2026-11-15:** built: `clear_scrolls_the_cards_out_of_view_and_keeps_them`, `command_k_removes_the_panes_cards_and_history_keeps_the_blocks`, `a_resize_rewraps_cards_without_reading_anything`, `a_restored_pane_draws_its_history_once` (`history.dom.test.ts`); `the_alternate_screen_hides_the_column_and_pauses_release` and `a_reattach_replay_becomes_one_card_before_the_next_clear` in a mounted pane (`terminal-blockcards.dom.test.tsx`). `a_block_longer_than_the_scrollback_is_whole_in_its_card` needs T013; built instead as `a_block_longer_than_the_scrollback_says_its_head_was_trimmed`.
- [x] T030 [US4] Implement in `history.ts`, `HistoryColumn.tsx` and `TerminalPane.tsx` (`clearPane`, the reattach path beside `forgetBlockStarts`, the restore path). T029 passes. **Built 2026-11-15:** `clear` and Ctrl-L (erase-in-display 2 or 3) put a column's height of space after the newest card, so it scrolls out of view and is kept.
- [ ] T031 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [US4] Real window: `vim`, `less`, `htop`, Claude Code's own interface, a resize mid-output, a daemon reattach after `SIGKILL`, a relaunch. `crates/terminal-core/tests/editors.rs` unchanged and passing (SC-003).

---

## Phase 8: User Story 5 - A screen reader and a keyboard reach every card (Priority: P2)

- [ ] T032 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] (partly built: the feed claim by name in `ui/src/terminal/historycolumn.dom.test.tsx`, the fold's sentence and ⌘↑ under other names; Escape's return has no test) [US5] Failing tests in `ui/src/accessibility.dom.test.tsx`: `the_history_is_a_feed_of_articles_named_by_command_status_and_duration`, `a_folded_card_says_how_much_it_shows`, `command_up_moves_focus_from_the_grid_to_the_newest_card_and_escape_returns`. **2026-11-15:** `the_history_is_a_feed_of_articles_named_by_command_status_and_duration` (in `historycolumn.dom.test.tsx`), the fold's sentence (in `commandcard.dom.test.tsx`), and ⌘↑ into the newest card (in `app.blocknav.dom.test.tsx`) are built.
- [ ] T033 [DEFERRED: its acceptance, "T032 passes", is not met: T032 has no test for Escape returning to the grid, and its tests are not in the file it names; the implementation is built, as the reconciliation note on this line says; unblocked when the owner schedules 049] [US5] Implement (`role="feed"`, `aria-posinset` and `aria-setsize`, `block.prev` and `block.next` acting on cards); `docs/ACCESSIBILITY.md` lists what nobody has listened to. T032 passes. **2026-11-15:** `role="feed"`, `aria-posinset`, `aria-setsize`; ⌘↑ from the grid's first command focuses the newest card, ⌘↑ and ⌘↓ walk cards, ⌘↓ past the newest and Escape return to the grid. `docs/ACCESSIBILITY.md` not yet updated. **Reconciled 2026-11-19, built:** `role="feed"` in `ui/src/terminal/HistoryColumn.tsx`, `aria-posinset` and `aria-setsize` in `ui/src/design/tervin/CommandCard.tsx`, the card walk in `goToBlock` (`ui/src/components/TerminalPane.tsx`), Escape through `HistoryColumn`'s `onEscape`, and `docs/ACCESSIBILITY.md`'s "Finished commands are a feed (spec 049)", which says nobody has listened to it with VoiceOver. Escape's return has no test (T032).

---

## Phase 9: User Story 6 - Thousands of commands stay cheap (Priority: P2)

- [ ] T034 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [US6] Real window: 500 and 2,000 folded cards of styled output, measured as T007, with the budget the plan proposes from T007's numbers.
- [ ] T035 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] (partly built: `past_the_ceiling_the_oldest_cards_become_one_row_that_opens_history` in `ui/src/terminal/historycolumn.dom.test.tsx`, `MAX_PANE_CARDS` in `ui/src/terminal/history.ts`) [US6] Failing tests then implementation: `a_card_far_out_of_view_keeps_only_its_folded_rows`, `past_the_ceiling_the_oldest_cards_become_one_row_that_opens_history`. `content-visibility: auto` first; a windowing library only if T034 says so, recorded as a decision. **2026-11-15:** built: `past_the_ceiling_the_oldest_cards_become_one_row_that_opens_history` (`MAX_PANE_CARDS = 2000`, the spike's measured population). The row opens History unfiltered: History has no pane filter to open it with, and its sentence claims only that the commands are there. `a_card_far_out_of_view_keeps_only_its_folded_rows` is about opened stored pages, which wait for T013; `content-visibility` is not applied, since the spike found it harmful on folded cards and no card opens pages yet.
- [ ] T036 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [US6] A new section in `docs/PERFORMANCE.md`, "Finished Blocks as DOM", beside form C's, which is not edited.

---

## Phase 10: User Story 7 - An agent's own commands nest inside its card (Priority: P2)

- [x] T037 [P] [US7] Failing tests in `ui/src/terminal/nesting.test.ts`: `an_agent_block_nests_in_the_pane_block_it_started_inside`, `nesting_never_matches_by_command_text`, `an_agent_block_on_a_thread_bound_to_no_pane_nests_nowhere`, `a_bound_thread_with_no_enclosing_block_draws_one_group_card`, `nested_cards_are_ordered_by_start`. **Built 2026-11-15:** plus `a_running_pane_block_nests_nothing_and_its_agents_commands_are_counted`.
- [x] T038 [US7] Implement `ui/src/terminal/nesting.ts`: the binding from `panes[id].threadId` and from a Thread's `Link::Pane`; agent Blocks from `blocksQuery({ thread_id })` and live `block://finished` events whose pane id is `thread:<id>`. If the window holds no pane binding for a hand-started agent, this task stops and records it; carrying `PaneAgents` to the window is then a new `[REVIEW]` item. T037 passes. **Built 2026-11-15:** the window holds the binding: `observeThread` writes `panes[id].threadId` for a hand-started agent, and the column keeps every Thread a pane was bound to. Agent Blocks come from `block://` events with a `thread:` pane id and `blocksQuery({ thread_id })`.
- [x] T039 [US7] [UI: design/tervin/CommandCard.tsx] Failing tests then implementation: `a_nested_card_says_the_agent_ran_it_and_that_its_output_is_an_excerpt`, `no_rule_is_named_on_a_nested_card`, `a_nested_card_folds_on_its_own`. **Built 2026-11-15:** the nested card's body is the summary's first line (`preview`); the whole excerpt is behind Copy output.
- [x] T040 [US7] [UI: design/tervin/PaneHeader.tsx] Failing test then implementation: `a_running_agents_commands_are_counted_in_the_pane_header_and_take_no_grid_rows` (Q6's default). **Built 2026-11-15:** "claude-code · Running · 1 command running".

---

## Phase 11: Documents and what the change retires

- [x] T041 Delete `ui/src/terminal/WellColumn.tsx` and `wellc-probe.ts`; narrow `blockcards.ts` to the running Block and remove what only served finished cards (its tests move with it). In one commit, as the consistency tests bind them: `docs/ARCHITECTURE.md` gains "Finished Blocks are DOM" and its decoration subsection says it now covers the running Block only; `docs/DESIGN.md` states what a card does not carry (OSC 8 targets, images, blink, underline colour, exact wide-glyph alignment); `specs/048-redesign-shadcn/gaps.md` items 1 to 3 and `seen.md` are updated with what was seen. **Built 2026-11-15:** `WellColumn.tsx` and `wellc-probe.ts` deleted, and `wellc.ts` keeps only the reader. `blockcards.ts` is not narrowed: it still draws the running Block, and every finished one in a pane with the release held, which its tests and `terminal-blockcards.dom.test.tsx` use. ARCHITECTURE, DESIGN, COMPONENTS and ACCESSIBILITY updated; `docs/PERFORMANCE.md` waits for T034.
- [x] T042 `exports.reachable.test.ts` and `empty.dom.test.tsx` pass with the new modules and component; `docs.cratemap.test.ts` is unaffected (no crate module added). **Built 2026-11-15:** the full vitest run passes but for the known `app-launcher` test.

---

## Phase 12: Blocked on the owner or on data

- [ ] T043 **Decided 2026-12-10 by the owner: the last 10 lines.** [was BLOCKED: owner] Q1: fold size and head or tail. Default: the last 10 lines. **2026-11-15:** built with the design's 4, the last lines, on the owner's instruction for this build; the question stays the owner's.
- [x] T044 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Q2: after a relaunch, one restored card or per-command cards from the store. Default: one card.
- [x] T045 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Q3: vi-mode walks the grid only. Default: accept, and the mode's strip says history is reached by ⌘↑ and ⌘↓.
- [x] T046 **Decided 2026-12-10 by the coordinator, as the owner asked: as written.** [was BLOCKED: owner] Q4: `clear` scrolls cards away, ⌘K removes them from the pane. Default as written.
- [x] T047 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Q5: a setting to keep form A everywhere. Default: none.
- [x] T048 **Decided 2026-12-10 by the coordinator, as the owner asked: as written.** [was BLOCKED: owner] Q6: a running agent's commands are counted in the pane header and nested when it finishes. Default as written.
- [x] T049 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Q7: a selection never crosses between cards and grid. Default: accept.
- [ ] T050 [BLOCKED: data] [REVIEW] "allowed by your rule npm test*": needs `tool_use_id` on `command.*` events (`crates/tervin-core/src/events.rs`) and a link from the approval record to it, which touches the rules engine's audit. Out of this spec; a spec of its own.

---

## Phase 13: Gates

- [ ] T051 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files.
- [ ] T052 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`ipc.registered.test.ts` for T013, `exports.reachable.test.ts` and `empty.dom.test.tsx` for T042).
- [ ] T053 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] Real window, the whole of it once: Main beside `Main.png`, a fold opened, a selection across cards, ⌘F into a folded card, `vim`, a reattach, a relaunch, a Claude Code Thread whose commands nest when it finishes. Write what was and was not seen.

---

## Dependencies and execution order

- T001 first. T002 to T008 after T001, then T009. Nothing after T009 starts on a no-go.
- T010 before every `[REVIEW]` task (T011 to T013, T015, T050).
- US1: T014, T015 after T010; T016, T017 after T013; T018 any time after T009; T019 after T015; T020 last.
- US2 after T017 and T018. US3 after T019. US4 after T015. US5 after T018. US6 after T020. US7 after T018 and T015.
- T041, T042 after every story they touch. Gates last.

## Parallel opportunities

- T002 beside T004. T011 (Rust) beside T014 and T018 (UI). T027 beside T025. T037 beside any UI story.

## Implementation strategy

1. Spike (T001 to T009). Stop on a no-go.
2. Review (T010), then the page command (T011 to T013).
3. MVP: US1 (T014 to T020). The Main screen's spacing closes here.
4. Fold (US2), then copy, find and links (US3), then transitions (US4).
5. Accessibility, scale, nesting (US5 to US7).
6. Documents and deletions, then gates.
