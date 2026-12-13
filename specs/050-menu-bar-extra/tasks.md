# Tasks: The menu bar extra lists what programs asked of you, keeps the Mac awake on request, and reaches the window's own actions

**Input**: `specs/050-menu-bar-extra/spec.md`, read against the tree at `e902fd54` on 2026-11-19.

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md).

**What this file is.** Written after the code, which landed in `7443d98f` and was merged as #186.
One task per acceptance scenario, requirement and success criterion (a task that holds two says so
in its label), each naming the code that builds it and the tests that hold it, by the names they
have in the tree. The spec's stories already name their tests; each was found under that name. It
plans no new work.

**Ticks.** `[x]`: the code and a test for it are in the tree. What the tests hold is the menu Tervin
decides on and what an item does when pressed; the status item drawn in the menu bar has been seen
by nobody, and T017 to T019 say so. Every unticked task says `BLOCKED`, why, and who can unblock it.

## Format: `[ID] [Story] Description`

- **[Story]**: US1 to US4 from spec.md; FR-xxx and SC-xxx name the requirement or criterion.
- **[BLOCKED: owner]**: an owner decision; the default the code was built on is named.

All tests below are in `crates/tervin-app/tests/menu_bar_extra.rs` unless a file is named.

---

## Phase 1: User Story 1 - The menu lists what programs asked of you (P1)

- [x] T001 [US1] AS1 and FR-004: a program's notification is listed under "From programs in your panes" with its text, the pane's folder and the time, and nothing else on the row is Tervin's word. Built: `menu_bar::ProgramNotice`, `note_program_notification` (called in `commands::handle_block_events` before `pane://notification` is emitted), `NOTIFICATION`, `deck_menu_for` (`crates/tervin-app/src/macos.rs`); `AppState::program_notices`. Tests: `a_program_notification_is_listed_under_its_own_heading_with_its_folder`, `the_signal_the_menu_follows_is_one_the_app_actually_emits` (the menu is rebuilt on `pane://notification`).
- [x] T002 [US1] AS2: two notifications from one pane are one row, the later one; of two panes, the newer is first. Test: `one_pane_is_one_row_and_the_newest_pane_is_first`.
- [x] T003 [US1] AS3 and FR-004: control and text-direction characters, and text past 80 characters, reach the row as `program::clean` leaves them. Test: `a_programs_text_reaches_the_menu_cleaned_and_capped`.
- [x] T004 [US1] AS4 and FR-003: pressing a row puts the keyboard in that pane through `pane://focus-request`, and the row is gone; a row never approves, denies or acknowledges. Built: `menu_bar::answer` returns `MenuAnswer::FocusPane`, which `lib.rs` emits after `hotkey::summon`; the window's listener is spec 036's. Tests: `pressing_a_notification_goes_to_its_pane_and_marks_it_read`; `puts_the_keyboard_in_the_pane_it_came_from_in_whichever_tab_and_surface` (`ui/src/app.attention.dom.test.tsx`). Pressed in a real menu: T019.
- [x] T005 [US1] AS5: closing a pane drops its row. Test: `closing_a_pane_drops_its_notification`.
- [x] T006 [US1] AS6: with nothing notified, the menu says "No program has notified you." Tests: `an_empty_deck_says_nothing_is_waiting_rather_than_showing_an_empty_menu`, `marking_read_empties_the_list_and_is_offered_only_when_there_is_something_to_mark` (which asserts the sentence on an empty menu).

---

## Phase 2: User Story 2 - Go to it, or mark it read (P1)

- [x] T007 [US2] AS1: "Go to the Pane Waiting on You" is offered whatever the host knows, and pressing it emits `menu://action` with `pane.focus.waiting`, which the window runs as ⌥⌘U. Built: the first entry of `menu_bar::WINDOW_ACTIONS`; the `MENU_ACTION_EVENT` listener in `ui/src/App.tsx`, which calls `runAction`. Tests: `the_window_actions_are_the_keymaps_own_ids_and_nothing_else_is_sent`; `its_go_to_the_waiting_pane_item_is_the_chords_own_action` (`ui/src/app.attention.dom.test.tsx`).
- [x] T008 [US2] AS2: "Mark Program Notifications Read" empties the list and the window clears every bell mark on `pane://attention-cleared`; it is absent when nothing is listed. Built: `MARK_READ`, `ATTENTION_CLEARED_EVENT`; the listener in `App.tsx` and `clearPaneBells` in `ui/src/lib/store.ts`. Tests: `marking_read_empties_the_list_and_is_offered_only_when_there_is_something_to_mark`; `mark_read_clears_every_bell_and_leaves_the_keyboard_where_it_was` (`ui/src/app.attention.dom.test.tsx`).

---

## Phase 3: User Story 3 - The window's own actions, from the menu (P2)

- [x] T009 [US3] AS1 and FR-002: "Search Everywhere…", "Show Agents", "Diagnostics…" and "Settings…" bring the window forward and run `search.everywhere`, `surface.agents`, `surface.diagnostics` or `settings.open` through `runAction`; the host sends no id outside its own list, and each id is one the keymap defines. Built: `WINDOW`, `WINDOW_ACTIONS`, `MENU_ACTION_EVENT`, `action_for`; `MENU_ACTION_EVENT` in `ui/src/lib/api.ts`. Tests: `the_window_actions_are_the_keymaps_own_ids_and_nothing_else_is_sent` (reads `ui/src/lib/keymap.ts`, and refuses `terminal.sendText`, `pane.close`, `agent.approve` and the empty id), `the_window_listens_for_the_events_the_menu_emits`; `opens_the_surface_it_names` (`ui/src/app.attention.dom.test.tsx`). "Diagnostics…" was "Debug…" until spec 048 renamed the surface.
- [x] T010 [US3] AS2: Quit is macOS's predefined Quit item, last, after "Settings…". Built: `Entry::Quit` in the model, made `PredefinedMenuItem::quit` by `menu_bar_menu` in `lib.rs`. Test: `the_menu_ends_with_settings_and_quit`, which holds the model; `menu_bar_menu` is called by no test (T017).

---

## Phase 4: User Story 4 - Keep the Mac awake while agents run (P2)

- [x] T011 [US4] AS1 and SC-002: switched on, `pmset -g assertions` lists a `PreventUserIdleSystemSleep` assertion from this process under Tervin's name; switched off, it is gone. Built: `keep_awake::Assertion` (`take`, released on drop), `keep_awake::NAME`. Test: `keep_awake_holds_a_real_assertion_and_releasing_it_removes_it`, which reads the real `/usr/bin/pmset` before and after and returns early where there is none. Observed by that test (the spec's foot).
- [x] T012 [US4] AS2: on at quit means on again at the next launch, and the checkmark reads the assertion actually held, not the setting. Built: `keep_awake::set`, `restore`, `SETTING` (`power.keep_awake`); `DeckMenu::toggled`; `restore` runs before the menu is built (`lib.rs`). Test: `keep_awake_is_remembered_and_the_checkmark_reads_what_is_held`.
- [x] T013 [US4] AS3: a line under the checkmark says the display can still sleep and closing the lid still sleeps the Mac. Test: `keep_awake_says_what_it_does_not_hold`.

---

## Phase 5: Requirements and success criteria

- [x] T014 FR-001 and SC-001: no new or reshaped Tauri command; two new emitted events, each with one listener in `ui/src/App.tsx`. `7443d98f` changes no `generate_handler!` entry in `lib.rs` and does not touch `ui/src/lib/ipc.registered.test.ts`, which passes as it was (`every_command_the_ui_invokes_is_registered`, `every_registered_command_has_something_that_calls_it`). Test for the two listeners: `the_window_listens_for_the_events_the_menu_emits`.
- FR-002 is T009. FR-003 is T004. FR-004 is T001 and T003.
- [x] T015 FR-005: Keep Mac Awake holds `PreventUserIdleSystemSleep` and not display sleep, is stored under `power.keep_awake`, and is released when switched off and on `RunEvent::Exit`. Built: `macos::keep_awake`; the release in the `RunEvent::Exit` arm in `lib.rs`. Tests: `keep_awake_holds_a_real_assertion_and_releasing_it_removes_it`, `keep_awake_is_remembered_and_the_checkmark_reads_what_is_held` (which drops the assertion as quitting does). The `RunEvent::Exit` line itself has no test.
- [x] T016 FR-006: the `hold_sleep` capability row is `Partial` (`MacosRow::caveated` in `macos.rs`), saying the assertion was seen in `pmset` and that nobody has ticked the item in the built app and watched the Mac stay awake. Tests: `every_stated_absence_says_why_and_every_caveat_says_what`, `the_section_answers_every_switch_the_mockup_drew_and_names_each_difference` (`crates/tervin-app/tests/macos_capabilities.rs`, which names `hold_sleep`).
- SC-001 is T014. SC-002 is T011.

---

## Phase 6: Not observed

- [ ] T017 The status item drawn in the menu bar of the built `Tervin.app`, and its menu opened: the program rows under their heading, "Go to the Pane Waiting on You", "Mark Program Notifications Read", the four window actions, the Keep Mac Awake checkmark and Quit. `crate::menu_bar_menu`, which builds the `CheckMenuItem` and the predefined Quit, is called by no test. BLOCKED: observing in the real app; no issue tracks it
- [ ] T018 Keep Mac Awake ticked in the real menu, and the Mac staying awake through an idle timeout. BLOCKED: observing in the real app; no issue tracks it
- [ ] T019 A program row pressed in the real menu, and its pane taking the keyboard. BLOCKED: observing in the real app; no issue tracks it

---

## Phase 7: Decisions for the owner

- [x] T020 Sleepy Mode, defined by the owner as a fullscreen animated saver, starts from the menu bar or palette. AppKit consumes the dismissal before it reaches the workspace, and IOKit holds idle display and system sleep until dismissal, close, or quit, independently of Keep Mac Awake. Reduce Motion keeps the artwork still. Start Profiling remains out of scope. Native presentation in the built app is not yet observed.
- [x] T021 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] The row wording, "From programs in your panes", "Go to the Pane Waiting on You", "Show Agents", chosen without the owner; each is one constant in `macos::menu_bar`. Default built on: as written. BLOCKED: owner decision, spec "Decisions for the owner"
- [x] T022 **Decided 2026-12-10 by the owner: no, the screen may sleep.** [was BLOCKED: owner] Whether Keep Mac Awake also holds the display awake, which is a second assertion type. Default built on: idle system sleep only, as cmux's does. BLOCKED: owner decision, spec "Decisions for the owner"

---

## Summary

22 tasks: 17 ticked, 5 `BLOCKED`, none `DEFERRED`. Open: the menu as drawn and used in the built app
(T017 to T019), and two owner decisions (T021 and T022).
