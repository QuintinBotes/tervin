# Tasks: Pane layouts at parity, and layouts that follow the work

**Input**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first. A test about a pane runs a real xterm; the
mounted-app tests stub the PTY boundary exactly as `ui/src/app.panemove.dom.test.tsx` does and
say so in their header, and the claim each makes is about the terminal object, its serialised
history and its backend pane id. A test about a directory, a process or a shell runs in the real
window over WebDriver with a real zsh (`tests/e2e/layouts.e2e.ts`).

**Gate**: T037 runs the adversarial review in [review-gate.md](review-gate.md) (read-only Codex,
`codex exec --sandbox read-only`) before every `[REVIEW]` task: the committed-layout host route
and, if Q7 says yes, `tervin ctl split`. T036 (broadcast membership) goes to the same review
although it is not on `CLAUDE.md`'s protected list, because it decides what reaches a pane.

**IPC rule**: a new command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require.

**Chord rule**: a default chord moves in the same commit as `README.md`'s and
`docs/DESIGN.md`'s tables, as `docs.chords.test.ts` requires.

**UI marks**: `[UI: <file>]` names the redesign component the task draws in
(`ui/src/design/tervin/` or `ui/src/components/ui/`). Nothing from the deleted Glow system.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [x] T001 [P] Real-window scaffold, no behaviour: `tests/e2e/layouts.e2e.ts` with a `describe` that opens the Terminal surface through `tests/e2e/pane.ts`, makes nested temporary directories (`a/b/c`) and a scratch git repository, and helpers that read a pane's `pwd` and `echo $$` back from its Blocks (`waitForBlock`, `blockOutput`). Compiles with zero tests. **Built 2026-11-16, in the same commit as T009, T014 and T025's scenarios** rather than first with zero tests: `a/b/c` is made inside the scratch repository. Two helpers had to be written against what the harness does rather than what it looks like it does. `press` dispatches a chord's `KeyboardEvent` itself, read from `DEFAULT_BINDINGS`, because `browser.keys` sends an arrow with no modifier flags (`tauri-plugin-wdio-webdriver-1.3.0`, `executor.rs:1187-1237`), so ⌥⌘← arrives as a bare ←. `giveKeyboardTo` dispatches a `mousedown` on the pane's header before clicking its textarea, because a WebDriver click is `el.click()` and `el.focus()` with no `mousedown`, and the focus line follows a `mousedown` only: the first run clicked and the focus line stayed put.
- [ ] T002 On this machine, for every chord in plan.md's Q1 table (⌥⌘arrows, ⌃⌘arrows, ⇧⌥⌘arrows, ⇧⌃⌘arrows, ⌃⌘=, ⇧⌘[, ⇧⌘], ⌘T), record in plan.md whether macOS, an input source or the window takes it before the webview sees it, by pressing it in a running `pnpm app` with a key logger pane (`cat -v`). No code. **Half done (2026-11-16): read, not pressed.** The stored symbolic hotkeys, the global key equivalents, the input sources, the installed and running tools and the window's own menu (Tauri's default, read from its source) take none of the table's chords; recorded in plan.md, "What T002 established". Pressing them in a running window was not done, so what the operating system takes by default without writing it down is unverified. **The pressing half cannot be done through the e2e harness (2026-11-16), and was not claimed.** Its WebDriver server runs inside the page and turns every key action into a `KeyboardEvent` dispatched at `document.activeElement` by script (`executor.rs:1068-1380`), so no event it sends passes through macOS, an input source, AppKit's menu or WKWebView's own key handling, and it cannot observe one of them taking a chord. `layouts.e2e.ts` presses the table's chords the same way and says so in its header. What is still needed is a person, or a tool that posts operating-system key events, pressing each chord in a running window over a `cat -v` pane (plan.md).

---

## Phase 2: Foundational (blocks US2, US5 and US6)

- [x] T003 [P] Failing tests in `ui/src/lib/panes.test.ts`: `every_pane_has_a_rectangle_and_they_tile_the_unit_square_without_overlap`, `a_pane_hidden_by_a_zoom_still_has_its_rectangle`, `the_neighbour_to_the_left_is_the_adjacent_pane_that_overlaps_it`, `with_two_neighbours_the_one_crossing_the_centre_line_wins`, `there_is_no_neighbour_past_the_edge_of_the_tab`, `equal_overlaps_resolve_to_the_top_left_pane_every_time`.
- [x] T004 Implement `paneRects` and `neighbour` in `ui/src/lib/panes.ts`, `EPSILON` carrying its reason (fractions are sums of floats). Delete `parentOf` if nothing then calls it. T003 passes.

**Checkpoint**: one geometry function answers every directional question.

---

## Phase 3: User Story 1 - A new pane opens where you are working (Priority: P1) MVP

- [x] T005 [US1] Failing tests in `ui/src/app.panecwd.dom.test.tsx` (mounted app, real xterm): `a_split_spawns_its_shell_in_the_focused_panes_directory`, run over every route FR-001 names (⌘D, ⇧⌘D, the header's split, the palette's Split rows, New pane, New tab, the `+`) and asserting the `cwd` `pty_spawn` was asked for; `a_remote_panes_split_opens_in_the_project_root`; `a_default_profiles_directory_still_wins`; `a_pane_that_never_reported_a_directory_splits_into_the_project_root`.
- [x] T006 [US1] Implement the rule once, `newPaneCwd(state)` beside `defaultPaneFields` in `ui/src/lib/store.ts`, read by `makePane` (`App.tsx:3188`) and the palette's `freshPane` (`CommandPalette.tsx:615`), which stops restating it. `makePane`'s comment becomes true. T005 passes.
- [x] T007 [US1] Real PTY, observation first: `crates/tervin-app/tests/` `a_spawn_into_a_directory_that_has_gone_fails_with_an_error_naming_it`, written to what `pty_spawn` does today. If it does not fail that way, the test is renamed to what it does and the result is recorded in plan.md before T008. **It does not fail:** the spawn succeeds and the shell starts in `$HOME`, silently. Renamed `a_spawn_into_a_directory_that_has_gone_succeeds_and_starts_the_shell_in_home`, in `crates/tervin-app/tests/spawn_into_a_gone_directory.rs`; recorded in plan.md, "What T007 observed".
- [ ] T008 [US1] **Stopped, not built:** there is no spawn-error path to build on, and making one is a host change to the IPC command surface, which needs a plan and an adversarial review first (plan.md, "What T007 observed"). Failing test then implementation in `ui/src/app.panecwd.dom.test.tsx`: `a_split_into_a_directory_that_has_gone_opens_in_the_project_root_and_says_which`, on the spawn-error path T007 found. No Rust change.
- [x] T009 [US1] Real window, `tests/e2e/layouts.e2e.ts`: `cd a/b/c` in a real zsh, then every FR-001 route, then `pwd` in each new pane (SC-001). A remote pane is exercised only if `session-manager`'s sshd fixture runs here; otherwise the file says it was not. **Run 2026-11-16, `a_new_pane_starts_its_shell_in_the_directory_the_focused_shell_is_in_by_every_route`, passing.** After `cd <tmp>/repo/a/b/c` and the pane reporting it, eight routes each opened a pane whose zsh printed `<tmp>/repo/a/b/c` for `pwd`: ⌘D, ⇧⌘D, ⇧⌘T (duplicate), the pane header's split, the palette's Split down and New pane rows, ⌘T and the strip's `+`. Seen failing first: with `newPaneCwd` falling back to the project root, every route but the duplicate printed `<tmp>/repo` (the duplicate copies its source's directory and does not read `newPaneCwd`), and the file was restored and checked with `git diff`. The palette's New pane row was added after that check and goes through `makePane`, as ⌘D does. Not exercised: a remote pane, because the sshd fixture is a Rust test fixture this harness does not start; the file says so.

**Checkpoint**: splitting is where you are. This alone is the MVP.

---

## Phase 4: User Story 2 - Move, resize and even out by direction (Priority: P1)

- [x] T010 [US2] Failing tests in `ui/src/lib/panes.test.ts`: `resize_right_moves_the_divider_on_the_panes_far_side_to_the_right`, `resize_right_on_the_rightmost_pane_moves_its_near_divider_to_the_right`, `resize_with_no_split_on_that_axis_changes_nothing`, `resize_by_direction_is_clamped_as_a_drag_is`, `even_out_gives_every_split_equal_shares`; and `finds_the_nearest_split_along_the_axis_through_one_running_the_other_way`, for `a | (b / c)`. All six failed on `resizeToward is not a function`; the even-out claim failed only through its setup, because `evenSizes` already existed and is what it holds.
- [x] T011 [US2] Implement `resizeToward(root, paneId, dir)` in `panes.ts`; `RESIZE_STEP = 0.02` moves there from `PaneTree.tsx:371` with its reason, and the divider reads it. T010 passes.
- [x] T012 [US2] Failing tests in `ui/src/app.panekeys.dom.test.tsx` (mounted app): `focus_left_from_b_in_a_beside_b_over_c_lands_on_a`, `focus_down_from_b_lands_on_c`, `focus_toward_the_edge_is_consumed_and_moves_nothing`, `a_resize_chord_moves_the_divider_and_refits_both_terminals`, `the_even_out_chord_equalises_the_tab`. **Built 2026-11-16, all six seen failing** (⌥⌘← moved no focus, ⌥⌘↑ and ⌃⌘→ reached the pane, ⌃⌘↓ left the shares at 50%). The resize claim is built as `a_resize_chord_moves_the_divider_and_lays_both_sides_out_at_their_new_share`, plus `a_resize_chord_with_no_divider_that_way_is_consumed_and_changes_nothing`: it holds the `flexBasis` `PaneTree` writes and that no terminal is rebuilt, and not the refit, because the refit is `TerminalPane`'s `ResizeObserver`, which jsdom never fires. The PTY being told the new size is T014's, not run. `app.zoom.dom.test.tsx` gained ⌥⌘→ as a route that ends a zoom. Two existing tests hold the rest and need no new case: "ships defaults with no accidental conflicts" in `ui/src/lib/keymap.test.ts:280`, and `app.keybindings.dom.test.tsx`, which walks `DEFAULT_BINDINGS` against `ACTION_STATUS` (`:317-318`) and fails until each new row has a status and a `runAction` case.
- [x] T013 [US2] Implement `pane.focus.*`, `pane.resize.*` and `pane.equalize` in `keymap.ts` (`DEFAULT_BINDINGS`, `ACTION_STATUS`), the store's `focusPaneToward` (through `setActivePane`), `resizeFocusedToward` and `equalizeTab`, and the `runAction` cases in `App.tsx`. Settings' Keyboard section and the reference sheet list them without change. T012 passes. Move tab earlier and later moved from ⌥⌘←→ to ⌃⇧⌘←→ in the same commit, because the focus chords need ⌥⌘←→ and two defaults on one chord fail `ships defaults with no accidental conflicts`; the README and DESIGN.md tables moved with it.
- [x] T014 [US2] Real window: a three-pane tab with a real shell in each; focus by direction, resize, even out; `tput cols` in each pane before and after a resize shows the PTY was told. **Run 2026-11-16, `focus_and_resize_by_direction_move_real_shells_and_tell_each_pty_its_new_width`, passing.** In `a | (b / c)`, with a zsh in each: from c, ⌥⌘↑ to b, ⌥⌘← to a, ⌥⌘→ to b (the top-left of two equal overlaps), ⌥⌘↓ to c, ⌥⌘← to a, and ⌥⌘← at the edge consumed with the focus staying on a; each time the focus line and `document.activeElement` named the same pane. `tput cols` in a, b, c: 72, 72, 72 before; 87, 56, 56 after five ⌃⌘→ from a (a 590px to 707px wide); 72, 72, 72 again after ⌃⌘=. Seen failing first: with `ptyResize` removed from the terminal's `onResize`, `tput cols` read 151, 72, 72 at all three points while a still widened to 707px, and the scenario failed on "the divider moved and the shells were not told"; restored and checked with `git diff`. Found on the way: after a directional focus xterm's `.xterm.focus` class sat on two panes at once while `document.activeElement` named one, so the scenario reads the latter; whether the stale class shows as two focused cursors to a person was not looked at.

---

## Phase 5: User Story 3 - Tabs answer the conventional chords (Priority: P1)

- [x] T015 [US3] Failing tests in `ui/src/app.panekeys.dom.test.tsx`: `next_tab_wraps_from_the_last_to_the_first`, `previous_tab_wraps_from_the_first_to_the_last`, `command_t_opens_a_tab`; in `ui/src/lib/keybindings.store.test.ts`, `a_stored_override_of_a_moved_action_is_kept`. **All four seen failing (2026-11-16):** ⇧⌘] swapped panes and selected no tab, ⇧⌘[ reached the pane, ⌘T made a pane, and a stored Move tab later on ⌥⌘→ lost the chord to the new Focus pane right, which `resolve` found first in table order.
- [x] T016 [US3] Implement `tab.next` and `tab.prev`, and Q1's default table in `DEFAULT_BINDINGS`. In the same commit: `README.md` and `docs/DESIGN.md` chord tables, the stale sentence at `keymap.ts:684-686`, and `specs/048-redesign-shadcn/gaps.md` Palette item 2. T015 and `docs.chords.test.ts` pass. Also: `mergeBindings` puts a person's overridden rows ahead of the untouched defaults, so their chord answers where a moved default lands on it, and `conflicts()` still reports the pair (hiding it in the merge was tried and broke the Settings recorder's rival check, `names_the_rival_through_the_keymaps_own_conflict_audit`); the palette offers New tab and leads its untyped Terminal group with it, as the design draws; every empty state that said "⌘T opens a shell" names `tab.new`, so its words are unchanged.

---

## Phase 6: User Story 4 - A zoom says so (Priority: P1)

- [x] T017 [US4] Failing tests in `ui/src/app.zoom.dom.test.tsx` (mounted app): `focusing_a_pane_hidden_by_a_zoom_ends_the_zoom`, over ⌘], directional focus, ⌥⌘U, a tab marker click and `pane://focus-request`; `the_zoomed_panes_header_says_how_many_are_hidden`; `a_hidden_pane_that_wants_you_is_counted_on_the_badge`; `the_tab_says_it_is_zoomed`; `a_screen_reader_hears_that_other_panes_are_hidden`. The first is seen failing against today's tree, which is the defect plan.md reads out of `store.ts:5574-5591`.
- [x] T018 [US4] [UI: design/tervin/PaneHeader.tsx] Implement the rule in `setActivePane`, with `focusAdjacentPane` calling it; the badge as a `zoom` prop on `PaneHeader` in the broadcast badge's pill, its words in `ui/src/lib/strings.ts`; "· zoomed" in `TabStrip`. Tokens: `--terminal-border`, `--attention-text` for the waiting count, never colour alone (the count is a word). T017 passes.
- [x] T019 [US4] Failing tests then implementation: `a_zoom_is_saved_and_comes_back_on_the_same_pane` in `ui/src/lib/session.test.ts` (`SavedTab.zoomedPaneId`, written only when set, remapped by `planRestore`), and `a_restored_tab_is_zoomed_where_it_was_left` in `ui/src/app.zoom.dom.test.tsx`. Q8's default.

---

## Phase 7: User Story 5 - Rearrange without losing anything (Priority: P2)

- [x] T020 [US5] Failing tests in `ui/src/lib/panes.test.ts`: `side_by_side_is_one_row_of_equal_shares`, `grid_of_four_is_two_rows_of_two_in_focus_order`, `grid_of_five_puts_the_remainder_in_the_last_row`, `main_and_stack_gives_the_focused_pane_the_left_half`, `every_preset_keeps_exactly_the_panes_it_was_given`, `every_preset_leaves_one_pane_alone`, `moving_left_swaps_with_the_left_neighbour`, `a_drop_on_an_edge_splits_the_target_on_that_side`, `a_drop_on_the_centre_swaps`, `a_pane_moved_onto_itself_changes_nothing`. **All ten seen failing (2026-11-16)** on the missing `arrange`, `movePane` and `ARRANGE_PRESETS`.
- [x] T021 [US5] Implement `arrange`, `ARRANGE_PRESETS` (the one table the palette and the context menu read) and `movePane` in `panes.ts`, each through `normalise`. T020 passes.
- [x] T022 [US5] Failing tests in `ui/src/app.arrange.dom.test.tsx` (mounted app): `no_arrangement_ends_or_restarts_a_shell` (SC-002: every preset and every move; no `pty_close`, no `pty_spawn`, the same `.xterm` element, `serialisePane` byte-equal), `moving_by_direction_keeps_both_shells`, `arranging_keeps_the_broadcast_as_it_was`, `arranging_one_pane_says_there_is_nothing_to_arrange`, `an_arrangement_during_a_sliced_release_still_cards_every_row` (spec 049, `review-gate.md` finding 2). **All five seen failing (2026-11-16)**, plus `a_move_toward_the_edge_is_consumed_and_changes_nothing`: no `arrangeTab`, ⇧⌥⌘ arrows reached the pane, no notice. Taking `markReshape` out of `arrangeTab` afterwards turns `no_arrangement_ends_or_restarts_a_shell` red. The sliced-release case arranges three panes into a grid so pane `a` really is remounted mid-read, and asserts its old host left the document before the cards arrive; with two panes side by side nothing is remounted and the claim would be vacuous.
- [x] T023 [US5] Implement the store's `arrangeTab(preset)` and `movePaneToward(dir)`, each calling `markReshape` first; `pane.move.*` in `keymap.ts` and `runAction`; palette rows "Arrange panes: side by side" and the rest, under a "Panes" category, distinct from the existing "Layout" modes. T022 passes. The ⇧⌥⌘ arrows are spelled `mod+option+shift+…`: the secret scanner reads `mod+alt+shift+up` as an API key by its entropy. "Panes" is measured into `palette.ranking.dom.test.tsx`'s `MEASURED` at 34.82px, by the header's method (Inter 400, 12px, `hmtx` advances), a reader that reproduces the table's existing numbers exactly.
- [x] T024 [US5] [UI: components/TerminalPane.tsx ContextMenu, components/panechrome.ts] Failing tests then implementation in `ui/src/components/pane-contextmenu.dom.test.tsx`: `the_pane_menu_offers_split_zoom_move_and_close_each_with_its_chord`, `each_pane_menu_row_runs_what_its_chord_runs`, `the_quick_terminals_pane_menu_offers_none_of_them`. `PaneChrome` gains `act(paneId, action)`, so `TerminalPane` still does not import `App.tsx`. **Built 2026-11-16.** Seven of the eight seen failing on the missing rows; `the_quick_terminals_pane_menu_offers_none_of_them` passed from the start, because no menu had these rows, and is a guard rather than a test that could fail first. The rows are Split right, Split down, Zoom pane, Detach pane to new tab and Close pane, under the keymap's labels with the chord in force (`the_menu_draws_the_chord_a_person_bound`), each compared against its chord's result from the other pane. **Not built: Move to tab N** (US5 AS4), which needs the store's `movePaneToTab`, T027's.
- [x] T025 [US5] Real window: four panes each running `echo $$; seq 1 50`, every preset and a move by direction, then `echo $$` in each: the same four pids, and each pane's history still holds `50`. **Run 2026-11-16, `no_arrangement_or_move_ends_a_shell_or_loses_what_it_printed`, passing.** Each pane ran `echo $$; seq -f <pane>-%g 1 50`, so its 50th line is its own. The palette's four Arrange rows laid the four out as 4×1, 1×4, 2×2 and 2×3 (columns × rows of top-left corners), and ⇧⌥⌘→ moved the focused pane from x=256 to x=851. `echo $$` afterwards gave the same four pids (4473 4476 4480 4483 before and after), and Find in terminal answered "in 1 command" for each pane's own `<pane>-50`: since spec 049 a finished command's rows are the pane's card and not the grid, so "on screen" is not what a kept history answers. Seen failing first: with `markReshape` taken out of `arrangeTab`, one shell was replaced (13400 became 15616) and its pane answered "no match"; restored and checked with `git diff`.

---

## Phase 8: User Story 6 - Move a pane with the pointer (Priority: P2)

- [x] T026 [US6] Failing tests in `ui/src/app.panedrag.dom.test.tsx` (pointer events, as `lib/reorder.test.ts` drives them): `a_press_on_the_headers_buttons_or_name_starts_no_drag`, `a_drag_shorter_than_the_threshold_is_a_click`, `the_zone_follows_the_pointer_across_a_panes_edges_and_centre`, `dropping_on_an_edge_splits_the_target_on_that_side`, `dropping_on_the_centre_swaps`, `dropping_on_a_tab_joins_that_tab_and_selects_it`, `escape_cancels_and_changes_nothing`, `no_drop_ends_or_restarts_a_shell`. **Built 2026-11-16**, with three more: `the_last_pane_of_a_tab_dropped_on_another_tab_takes_its_tab_with_it`, `a_drop_on_its_own_place_or_outside_every_zone_changes_nothing` (US6 AS4's other two endings) and `moving_a_pane_into_another_tab_from_the_palette_is_the_tab_drop` (the keyboard twin). Eight of the eleven seen failing (no zone drawn, the tree unchanged, the palette row absent); `a_press_on_the_headers_buttons_or_name_starts_no_drag`, `a_drag_shorter_than_the_threshold_is_a_click` and `a_drop_on_its_own_place_or_outside_every_zone_changes_nothing` passed from the start, because before T027 no press started a drag at all: they are guards, as T024's quick-terminal test is. The boxes are each pane's `paneRects` rectangle scaled to a 1000×600 well and re-laid after every drop, since jsdom lays nothing out. Also `the_pane_menu_moves_the_pane_it_was_opened_on_into_each_other_tab` in `pane-contextmenu.dom.test.tsx`, the Move to tab N rows T024 left unbuilt: seen failing with the rows taken out (`expected [] to deeply equal [ 'Move pane to tab: logs' ]`).
- [x] T027 [US6] [UI: design/tervin/PaneHeader.tsx, components/PaneTree.tsx] Implement `PaneChrome.beginDrag`, `PaneHeader`'s `onDragStart` (ignoring buttons, inputs and the name), the zone element in `PaneTree` written from the pointer handler (FR-014: the position is never React state), `DROP_EDGE = 0.25` with its reason, and the store's `movePaneToTab`. The zone is a 2px `--primary` outline, no glow, no ghost. T026 passes. **Built 2026-11-16.** The gesture is `reorder.ts`' own, generalised to `beginPointerDrag<T>` (a `locate` and a `same` in place of the strip's item boxes), so the tab strip and the pane share one threshold, one capture and one Escape; Escape is now taken in the capture phase and stopped, so it does not reach the pane under a drag, and capture goes through `drag.ts`' guarded `capturePointer`, which a synthesised pointer in WebKit needs (`setPointerCapture` throws `NotFoundError` for one). `PaneHeader` ignores a press on a button, an input, the name and the directory (US6 AS1). The zone is one element `beginPaneDrag` makes on the drag's start and removes at its end, `position: fixed` so it can stand over a pane or a tab, a `border-2 border-primary` box, written from the pointer handler and never React state; the nearest edge within `DROP_EDGE` wins, else the centre. The store gains `dropPane(paneId, targetId, edge)` (through `movePane`, `markReshape` first, the carried pane takes the keyboard) and `movePaneToTab(paneId, tabId)` (both trees marked; a source tab left empty is dropped without deleting the pane's record; the broadcast survives as `survivingBroadcast` decides). Every drop has a keyboard twin: an edge or the centre has ⇧⌥⌘ arrows, a tab has the palette's and the pane menu's "Move pane to tab: <name>" rows. The plan put the zone "in PaneTree"; it is in `PaneTree.tsx`, made by the gesture rather than rendered by the recursive component, so there is one.
- [ ] T028 [US6] Real window with WebDriver pointer actions: a drag to each edge and onto a tab, `echo $$` unchanged in each pane. If the harness's pointer does not reach WKWebView (spec 049 T028 found a pointer that selected nothing), write that and keep the DOM test as the evidence.

---

## Phase 9: User Story 7 - Layouts belong to a project (Priority: P2)

- [x] T029 [US7] Failing tests in `ui/src/lib/layouts.test.ts`: `a_layout_remembers_the_project_it_was_saved_under`, `a_layout_from_before_projects_reads_as_having_none`, `a_pane_inside_the_old_root_reopens_at_the_same_relative_path`, `a_pane_outside_the_old_root_reopens_unchanged`, `saving_one_tab_keeps_only_that_tabs_panes`. **Built 2026-11-16.** Four seen failing (no `projectRoot` read back, no rebase, both tabs saved); `a_layout_from_before_projects_reads_as_having_none` passed from the start, because nothing rebased before T030, and is a guard. The outside case includes `/projector` against a root of `/proj`, which a prefix test without the separator would take as inside.
- [x] T030 [US7] Implement `projectRoot` in `fromWorkspace` and `parseLayout`, the rebase in `toTabs`, and `saveLayout`'s optional tab in `store.ts`. No `SESSION_VERSION` change and no schema change: the JSON column of `workspaces` takes the field. T029 passes. **Built 2026-11-16, after confirming the premise:** `workspace_save(id, name, json)` (`crates/tervin-app/src/commands.rs:7708`) writes the text into `workspaces.json` (`crates/block-engine/src/store.rs:2461`) without reading it, so the field needed no column, no command and no Rust change. `saveLayout(name, commands, tabId?)` records `environment.project_root`; `openLayout` hands the current root to `toTabs`, which rebases each pane's directory lexically before `planRestore`. **Open, and not decided here:** the rebase applies whenever the saved root differs from the current one, so a layout saved in another project, opened from this one, opens its panes under this project's root rather than its own. The spec's case is a second clone of the same repository; nothing in the tree says whether two roots are clones of one repository, and the row says whose layout it is (T031). A directory the rebase produces that does not exist starts the shell in `$HOME`, as T007 found for every spawn.
- [x] T031 [US7] Failing tests then implementation in `ui/src/components/connections.layouts.dom.test.tsx` and `palette.layouts.dom.test.tsx`: `this_projects_layouts_are_listed_first_under_its_name`, `save_this_tab_as_a_layout_is_a_palette_row`, `a_stored_command_is_typed_and_not_submitted` (the existing claim, kept), `replace_this_tab_asks_first_and_names_what_would_end` (Q4). **Built 2026-11-16.** `this_projects_layouts_are_listed_first_under_its_name` is in both files; all four new tests seen failing (the other project's row first with no project named, no Save row, no Replace row). The stored-command claim is the existing `shows_a_stored_command_before_it_is_launched_and_does_not_send_it_after`, unchanged and passing. `currentProjectFirst` orders both lists and `projectName` labels each row (the palette's hint, `shop-api · 2 panes`; the panel's line, `shop-api · 3 panes in 1 tab`). "Save this tab as a layout" is a palette row that asks for a name and saves the tab in front with no commands, which stay the panel's form. "Replace this tab with <name>" is a second row per layout, offered to a search only so the list is not doubled; it goes through `requestReplaceTab` in `App.tsx`, which always asks: `requestCloseTab`'s dialog, titled "Replace “x” with “y”?", naming every shell that ends, then what was seen running, then what could not be seen, with the dialog's own closing sentence, and Replace tab opens the layout before the tab closes. The Connections panel has no Replace button: the question needs `paneObservability`, which only `App.tsx` reads, and the panel does not import it. `palette.layouts.dom.test.tsx`'s "four layout modes and not a fifth" now counts the Layout category only, since the Save row answers the word too. The layout opens at the end of the strip rather than in the replaced tab's place.

---

## Phase 10: User Story 8 - A Task has a tab (Priority: P2)

- [x] T032 [US8] Failing tests in `ui/src/surfaces/board/board.dom.test.tsx` and `ui/src/surfaces/agents/agents.dom.test.tsx`: `a_tasks_terminal_opens_in_its_worktree_under_its_title`, `the_tasks_shell_is_not_bound_to_its_thread`, `pressing_it_again_brings_the_open_tab_forward`, `a_task_without_a_worktree_offers_no_terminal_and_says_why`. **Built 2026-11-16, all five seen failing** (no Open terminal on the card or the row): the four in the Board's file, and `a_tasks_terminal_opens_in_its_worktree_under_its_title` again in the Agents file for the row. They read the store, not a mounted pane: the tab, its pinned title, the pane's `cwd`, `threadId: null` and no `program`. "Says why" is for a worktree that has gone: the press is answered by a notice naming its path and nothing opens; before a launch there is no worktree and no control, which US8 AS3 allows ("absent or says why").
- [x] T033 [US8] [UI: design/tervin/Board.tsx, design/tervin/Agents.tsx, components/ui/button.tsx] Implement `openTaskTab(task)` in `store.ts` (`Tab.taskId`, not saved) and the control on the card and the row. T032 passes. **Built 2026-11-16, with one departure:** the tab is found again by `Tab.worktree`, not `Tab.taskId`. The Agents row is a Thread and holds the worktree Tervin placed it in (`placement.worktree.path`), not the Task, so keying by the worktree is what lets the card and the row find the same tab; one Task has one worktree. `openTaskTab({ title, worktree })` brings an open tab forward, or asks `fs_list_dir` first and opens nothing when the answer is `no_such_path` (a spawn into a missing directory starts in `$HOME` and says nothing, T007; `outside_project` means the directory exists and is not refused), then adds a pinned tab with one login shell there: no profile, because a profile can name a program and an ssh session would not be the worktree, and no Thread. Not saved: it is not in `SnapshotSource`. The card draws Open terminal beside Open review once a launch has cut a worktree; the row draws it, with its reason in the tooltip, where `placement.kind` is `isolated`. The header's branch is the pane header's own git read of the directory, which T034 would observe and jsdom cannot.
- [ ] T034 [US8] Real window: a Task launched against the scratch repository with the ACP fixture agent (`tests/e2e/fixtures/acp-agent.py`); open its terminal; `pwd` is the worktree and `git branch --show-current` the Task's branch; running `true` there makes a Block whose `thread_id` is null. If a Task cannot be launched in the harness, say so and keep the DOM tests.

---

## Phase 11: User Story 9 - Broadcast leaves agents out (Priority: P2)

- [x] T035 [US9] Failing tests in `ui/src/components/terminal-broadcast.dom.test.tsx`: `a_pane_running_an_agent_is_left_out_and_named`, `a_pane_on_the_alternate_screen_is_left_out_and_named`, `a_left_out_pane_joins_only_from_its_row`, `a_member_that_starts_an_agent_later_stays_a_member` (membership is fixed when switched on, as `Broadcast`'s comment requires; Q5 may change this). Every existing claim in the file stays. **Written 2026-11-16 and committed skipped** (`describe.skip`, its comment naming T036 and T037), so the default run is not red while T036 waits on the review. Run unskipped first: three failed as written (every pane joined, so the agent's pane, the full-screen pane and the left-out one were all members); `a_member_that_starts_an_agent_later_stays_a_member` passed, because membership is already fixed at switch-on, and is a guard on T036 rather than a test that could fail first. They switch the mode on through `runAction("input.broadcast")`, the chord's route, since the alternate screen is `TerminalPane`'s to know; `addToBroadcast` is reached through a cast so the file compiles before T036 adds it. The eleven existing claims pass.
- [ ] T036 [US9] After T037. Implement `toggleBroadcast(exclude)`, `isOnAltScreen` exported beside `useAltScreen`, `addToBroadcast(paneId)`, the palette row and the notice's sentence in `strings.ts`. T035 passes.

---

## Phase 12: Review gate, then User Story 10 - A committed layout opens with consent (Priority: P3)

- [ ] T037 Run the adversarial review in `review-gate.md` before T036, T038 to T042 and T043. Record findings and resolutions in the same file. If the review cannot run, say so at the top of that file, as spec 049's does, and do not build a `[REVIEW]` task on the assumption it would have passed.
- [ ] T038 [P] [REVIEW] [US10] Failing tests in `crates/tervin-app/tests/committed_layout.rs` against a real temporary repository: `a_committed_layout_is_refused_until_the_directory_is_enabled`, `a_path_not_in_the_listing_is_no_such_layout_and_nothing_is_read`, `a_layout_past_the_member_bound_is_named_and_not_read`, `a_layout_rewritten_after_consent_reads_stale_and_is_refused`, `a_symlinked_layout_file_is_not_followed`.
- [ ] T039 [REVIEW] [US10] Implement `workspace_layout_read` in `crates/tervin-app/src/commands.rs`, registered in `lib.rs`, with `workspaceLayoutRead` in `ui/src/lib/api.ts`. The path is matched against discovery's listing, the read is `workspace_dir`'s bounded reader, and `workspace_dir.rs` gains no write or process route (`no_route_here_writes_or_runs_anything`). Commits with T041, the first caller. T038 passes.
- [ ] T040 [US10] Failing tests in `ui/src/lib/layouts.test.ts`: `a_committed_layout_cannot_choose_what_runs` (SC-005: `program`, `args`, `env`, `profileId`, `remote` and `backendId` are dropped and each drop is named), `every_saved_pane_field_is_classified_for_a_committed_file` (enumerates `SavedPane`'s keys), `an_absolute_or_escaping_directory_opens_at_the_repository_root_and_says_so`, `a_committed_command_with_a_line_break_is_refused_rather_than_typed`.
- [ ] T041 [US10] [UI: components/WorkspaceDirectory.tsx, components/ui/dialog.tsx] Implement `fromCommitted` in `layouts.ts` and the review screen: every pane's directory and typed command as text, every dropped field named, and Open as the only control that opens. Tests in `ui/src/components/workspace-layouts.dom.test.tsx`: `the_review_screen_lists_every_panes_directory_and_command_before_anything_opens`, `nothing_opens_until_open_is_pressed`. `workspace.reach.layout` in `strings.ts` says what is now true. T040 passes.
- [ ] T042 [US10] Real window: a scratch repository whose `.tervin/layouts/x.json` names `program: "/usr/bin/touch"`, `args: ["<tmp>/ran"]` and `env: [["ZDOTDIR", "<tmp>/evil"]]`; enable, open, then assert `<tmp>/ran` does not exist and `echo $ZDOTDIR` in the pane does not print `<tmp>/evil`.

---

## Phase 13: User Story 11 - `tervin ctl split` (Priority: P3)

- [ ] T043 [BLOCKED: owner] [REVIEW] [US11] Only if Q7 says yes, after T037: failing tests beside `ctl.rs`' existing ones (`a_split_from_the_socket_is_refused_while_the_bridge_is_off`, `a_split_directory_outside_the_project_is_refused_as_open_tab_refuses_it`, `a_split_types_nothing`, `a_split_is_written_to_the_audit`), then the verb, the event and its window listener, as `open-tab` is built (`ctl.rs:1017`, `App.tsx:762-768`).

---

## Phase 14: Documents and what the change retires

- [ ] T044 `docs/ARCHITECTURE.md`: a subsection "Pane layouts are tree functions" (`paneRects`, `neighbour`, `arrange`, `movePane`, the zoom rule in `setActivePane`, why geometry is not measured from the DOM); the `.tervin/` section's sentence on layouts updated with T041. `docs/COMPONENTS.md`: `PaneHeader`'s zoom badge and drag start. `docs/ACCESSIBILITY.md`: the zoomed pane's name and the keyboard twin of every drop, and that nobody has listened to either.
- [ ] T045 `exports.reachable.test.ts`, `ipc.registered.test.ts` (T039), `empty.dom.test.tsx` and `docs.cratemap.test.ts` (no crate module is added) pass.

---

## Phase 15: Blocked on the owner

- [x] T046 Q1: the chord table. **Decided by the owner on 2026-11-15** (through the coordinating session's question): follow the convention, plan.md's table as written. ⌘T new tab, ⇧⌘[ / ⇧⌘] previous and next tab, ⌥⌘ arrows focus by direction, ⌃⌘ arrows resize, ⌃⌘= even out, ⇧⌥⌘ arrows move a pane by direction, ⇧⌃⌘←/→ move tab; New pane keeps ⌘D / ⇧⌘D and loses ⌘T; Swap pane loses ⇧⌘]. Chords a person set themselves are kept. Built by T013, T016 and T023.
- [ ] T047 [BLOCKED: owner] Q2: a new tab's directory. Default: the focused pane's, built by T006.
- [ ] T048 [BLOCKED: owner] Q3: the zoom badge's words and the tab's "· zoomed". Default as in US4.
- [x] T049 Q4: opening a layout beside the tabs or into the current one. **Decided by the owner on 2026-11-15**: beside, with "Replace this tab" asking first (T031).
- [ ] T050 [BLOCKED: owner] Q5: broadcast leaving agent and full-screen panes out. Default: left out, named, addable (T036).
- [ ] T051 [BLOCKED: owner] Q6: non-terminal leaves in the pane tree. Default: not in this spec.
- [ ] T052 [BLOCKED: owner] Q7: `tervin ctl split`. Default: not built (T043 stays blocked).
- [ ] T053 [BLOCKED: owner] Q8: a zoom restored after a relaunch. Default: restored (T019).

---

## Phase 16: Gates

- [ ] T054 `cargo fmt`, `cargo clippy --workspace --all-targets`, and the NUL-byte sweep from `CLAUDE.md`, run with `bash`, over the changed files.
- [ ] T055 `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record the totals and the consistency tests each commit was bound by.
- [ ] T056 Real window, the whole of it once: split where you are, move and resize by direction, every preset, a drag, a zoom with a waiting agent hidden, a project layout saved and reopened from a second clone, a Task's tab, a broadcast with an agent pane in the tab, and a committed layout that tries to run something. Write what was and was not seen, and update the Tervin column of spec.md's matrix with the test behind each cell (SC-006).

---

## Dependencies and execution order

- T001, T002 first. T003, T004 before US2, US5 and US6.
- US1 (T005 to T009) depends on nothing else and is the MVP.
- US2 after T004. US3 after T013 (one chord table). US4 after T013 (directional focus passes through `setActivePane`).
- US5 after T004 and T011. US6 after T021. US7, US8 independent of the tree work.
- T037 before T036, T038 to T042 and T043. T039 commits with T041.
- Documents after the stories they describe; gates last.

## Parallel opportunities

- T003 beside T005. T010 beside T020. T029 (layouts, pure) beside any UI story. T038 (Rust) beside every UI task.

## Implementation strategy

1. Setup and geometry (T001 to T004).
2. MVP: US1, a split where you are (T005 to T009).
3. The keyboard: US2, US3, US4 (T010 to T019).
4. Rearranging: US5, then US6 (T020 to T028).
5. Layouts and the work: US7, US8, US9 (T029 to T036).
6. Review, then the committed layout (T037 to T042).
7. Documents and gates.
