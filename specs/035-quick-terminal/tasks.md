# Tasks: A quick terminal that drops from the top of the screen

**Input**: `specs/035-quick-terminal/spec.md`, read against the tree at `e902fd54` on 2026-11-19.

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md).

**What this file is.** Written after the code, which landed in `5a8bd6d`. One task per acceptance
scenario, requirement and success criterion (a task that holds two says so in its label), each
naming the code that builds it and the tests that hold it, by the names they have in the tree. It
plans no new work.

**Ticks.** `[x]`: the code and a test for it are in the tree. A requirement about process or about
the text of a document says what stands in for the test. Every unticked task says `BLOCKED` or
`DEFERRED`, why, and who can unblock it. Ten of them are the on-screen checks the spec's "Not
observed" and "Not done" paragraphs list, which issue #150 tracks; each ends with the same line,
and the session that runs the built app ticks or re-marks them.

**2026-11-19: tried and not observed.** The coordinating session built the app at `8219d6f8`
(`tauri build --debug --bundles app`) and ran it under a scratch `HOME`. Nothing could be seen: the
Mac's screen was locked (`CGSSessionScreenIsLocked = Yes`), so a screenshot is black and a global
chord goes to the login window. The computer-use helper also needs its onboarding finished in cmux,
which only the owner can do. The checks stay BLOCKED until someone is at the unlocked machine.

## Format: `[ID] [Story] Description`

- **[Story]**: US1 to US3 from spec.md; FR-xxx and SC-xxx name the requirement or criterion.
- **[BLOCKED: owner]**: an owner decision; the default the code was built on is named.

---

## Phase 1: User Story 1 - A shell from anywhere, on one chord (P1)

- [x] T001 [US1] The window's frame: the work area of the screen under the pointer, below the menu bar, 40% of its height, never under ten rows and never past the bottom of the screen (also the edge case "too short for 40% to hold a prompt"). Built: `crates/tervin-app/src/quick.rs` (`frame_for`, `HEIGHT_FRACTION`, `MIN_ROWS`, `ROW_POINTS`, `place`). Tests: `the_window_spans_the_screen_below_the_menu_bar_at_forty_percent_of_its_height`, `a_second_screen_to_the_left_places_it_there_rather_than_on_the_first`, `a_short_screen_still_gets_room_for_a_prompt`, `the_floor_gives_way_before_the_window_runs_off_the_screen` (all in `quick.rs`). These hold the arithmetic on monitor rectangles; where the window server puts the window is T002, T006 and T007.
- [x] T002 [US1] AS1: the chord pressed in another application is delivered by macOS, and a borderless window appears over that application across the top of the screen the pointer is on, holding one terminal with the keyboard. Built: `hotkey::Slot::Quick` pressed → `quick::toggle` → `build` (`decorations(false)`, `always_on_top(true)`, `visible_on_all_workspaces(true)`, `skip_taskbar(true)`), `place`, `show`, `set_focus`; the page is T020. No test binary can press a global chord, and nobody has pressed this one. **Seen by the owner on 2026-12-31**: opened over another application by its chord, and typed in at once.
- [x] T003 [US1] AS2, the focus half: the window hides when it loses focus. Built: the `WindowEvent::Focused(false)` handler in `quick::build`. No test, not observed. The chord half (showing and focused, the chord hides it) is the decision `hotkey::toggle_for`, held by `the_hotkey_raises_a_window_that_is_behind_another_application` in `hotkey.rs`. **Seen by the owner on 2026-12-31**: a click in the other application hid it.
- [x] T004 [US1] AS3 and SC-004: hide, wait, show, and the shell's pid is unchanged, `sleep 600` still running with its scrollback. Built: hiding is `window.hide()` in `quick::put_away`, a close request on `quick` hides it (`window::close_intent` answers `HideOnly`, held by `closing_the_quick_window_hides_it_so_its_shell_keeps_running` in `window.rs`), and nothing closes the window while the app runs. The pid has not been read across a hide. **Seen by the owner on 2026-12-31**: `sleep 600` was still running after a hide and a show, and the process list held the same `sleep`.
- [x] T005 [US1] AS4: with no quick chord set, no window is made and nothing is registered. Built: `quick::toggle`, where the window is built on first use, is reached only from `hotkey::Slot::pressed` for `Slot::Quick`; `hotkey::restore` registers nothing for an empty row, and `hotkey.quick` is unset by default. Test: `each_slot_is_stored_under_its_own_row_and_the_quick_one_is_unset_by_default` (`hotkey.rs`).
- [x] T006 [US1] Edge case, a full-screen application on the active space: the window appears over it, or says it could not; it never appears on another space silently. Built: `visible_on_all_workspaces(true)` and `always_on_top(true)` in `quick::build`; nothing says "could not", because nothing can tell. **Seen by the owner on 2026-12-31, after a fix**: the plain window did not open over a full-screen browser; it is a panel now (`quick_panel.rs`) and it does.
- [ ] T007 [US1] AS1 on a second monitor: with the pointer on the second screen, the window drops on that screen. Built: `quick::place` reads `cursor_position` and `monitor_from_point`, falling back to the primary monitor; the geometry is T001's `a_second_screen_to_the_left_places_it_there_rather_than_on_the_first`. Not seen on two real screens. BLOCKED: observe in the real app (#150), wave 0 leftovers
- [ ] T008 [US1] The keyboard returns to the application that was in front when the quick terminal is put away with nothing else of Tervin's on screen. Built: `quick::put_away` hides the application on macOS when `main` is not visible; its own comment says which application macOS then puts in front is unobserved. BLOCKED: observe in the real app (#150), wave 0 leftovers
- [ ] T009 [US1] The story's independent test, `the_quick_chord_shows_a_terminal_at_the_top_of_the_screen_and_hides_it_again` in `tests/e2e`, is not written: WebDriver cannot press a global chord, and a test-only trigger would be a new IPC command (spec, "Not done"). BLOCKED: a test-only command changes the IPC command surface and needs a written plan and an adversarial review under CLAUDE.md; the owner decides whether it is worth one (#150)

---

## Phase 2: User Story 2 - Settings say what macOS did with the chord (P1)

- [x] T010 [US2] AS1: a chord macOS refused is drawn as refused, with the reason, and nothing on the row reads as working. Built: `hotkey::apply` records the system's refusal (`Hotkey::refused`); `quick_terminal_status`; the quick slot's row in `ui/src/surfaces/settings/keyboard.tsx`. Tests: `each_chord_draws_its_own_status_and_a_refused_one_says_why` (`ui/src/surfaces/settings/settings.hotkey.dom.test.tsx`, with the host stubbed at the IPC boundary), `a_refusal_does_not_disturb_the_hotkey_that_works` (`hotkey.rs`). Another application actually holding the chord has not been tried.
- [x] T011 [US2] AS2: the summon chord set as the quick chord, or the reverse, is refused with a sentence before anything is registered. Built: `hotkey::clash`, called in `hotkey::apply` before `on_shortcut`. Tests: `the_two_slots_refuse_the_same_chord` (`hotkey.rs`, two spellings of one chord); the second half of `each_chord_draws_its_own_status_and_a_refused_one_says_why`, which draws the host's sentence in the quick field.

---

## Phase 3: User Story 3 - A second window changes nothing about the first (P1)

- [x] T012 [US3] AS1 and SC-002: a trigger's commands run once with the quick window open. Built: `ui/src/quick.tsx` mounts no `App` and subscribes to no trigger event. Test: `a_trigger_fires_once_with_the_quick_window_open` (`ui/src/quick.dom.test.tsx`), which asserts the page registers no `TRIGGER_FIRED_EVENT`, `CTL_OPEN_TAB_EVENT` or `WINDOW_HIDDEN_EVENT` listener (and that it registered some), rather than counting a trigger's commands. The spec's "State" paragraph records that difference.
- [x] T013 [US3] AS2, the decision: with the quick window hidden, closing `main` hides `main` rather than destroying it, and summon brings it back. Built: `window::close_intent`, decided on the label alone; `hotkey::summon`. Test: `closing_main_with_a_hidden_quick_window_hides_main` (`window.rs`). The red button pressed on screen is T014.
- [ ] T014 [US3] AS2 on screen: `main`'s real close button, pressed with a hidden quick window, hides `main`, and the summon chord brings it back. BLOCKED: observe in the real app (#150), wave 0 leftovers
- [x] T015 [US3] AS3: a command of 40 s that finishes while the quick window has focus raises no long-command banner. Built: `window::in_front`, read over every window by `commands::notify_long_command` (and by `notify_program`, spec 036). Test: `a_command_watched_to_the_end_in_the_quick_window_raises_no_banner` (`window.rs`, with the control case that a banner is wanted when neither window had focus).
- [x] T016 [US3] AS4: after a relaunch the main window's session is as it was, and the quick pane is not in it. Built: `ui/src/quick.tsx` never sets `bootstrapped`, so the store's `saveSession` refuses, and makes no tab. Test: `the_quick_window_mounts_one_pane_and_no_app` (asserts no tab and `bootstrapped` false). No test drives a relaunch.
- [x] T017 [US3] AS5: `ctl open-tab` opens in `main` only. Built: the one `CTL_OPEN_TAB_EVENT` listener is in `App`, which nothing the quick page imports reaches. Tests: `a_trigger_fires_once_with_the_quick_window_open`; `the_quick_window_mounts_one_pane_and_no_app` (whose `App` mock throws on import).
- [x] T018 [US3] A click on the Dock tile while the quick window is showing brings back a hidden `main`. **Built 2026-11-19, `610cfead`**: `window::reopened` decides on whether `main` itself is on screen (`reopen_raises_main`), because macOS counts the quick window as visible and the old early return left `main` hidden. `a_dock_click_with_only_the_quick_window_showing_brings_back_a_hidden_main` in `crates/tervin-app/src/window.rs` failed against the old rule and passes. That the real Dock click does this is not observed; it joins the on-screen checks below (#150).

---

## Phase 4: Requirements

- [x] T019 FR-001: a second window, label `quick`, made by the host on first use and hidden thereafter, never closed while the app runs; no webview may create a window. Built: `quick::build` and `toggle`; `window::QUICK_WINDOW`; `close_intent` answers `HideOnly` for `quick` on every platform. Neither capability file grants `core:window:allow-create` or `core:webview:allow-create-webview-window`. Tests: `closing_the_quick_window_hides_it_so_its_shell_keeps_running`; `every_granted_permission_has_a_caller` (`tests/capability_surface.rs`, which fails a grant missing from the file's audited list).
- [x] T020 FR-002: its own entry point, `ui/quick.html` and `ui/src/quick.tsx`, mounting one `TerminalPane`, answering only its own pane's events, importing no `App`. Tests: `the_quick_window_mounts_one_pane_and_no_app` (`App` is mocked to throw when evaluated, so anything reachable from `quick.tsx` that imports it fails the test), `it_answers_only_its_own_panes_events` (`ui/src/quick.dom.test.tsx`). Also `the_quick_terminals_pane_menu_offers_none_of_them` (`ui/src/components/pane-contextmenu.dom.test.tsx`, spec 051): a pane with no tab offers no split, zoom or move.
- [x] T021 FR-003: its own capability file listing only what its code calls, and every file under `capabilities/` audited. Built: `crates/tervin-app/capabilities/quick.json` (`core:default`, event listen and unlisten, `opener:allow-open-url` scoped to three schemes); `CAPABILITY_FILES` and `QUICK_AUDITED` in `tests/capability_surface.rs`. Tests: `every_capability_file_is_in_the_audit_and_bound_to_its_one_window`, `every_granted_permission_has_a_caller`, `the_url_scope_admits_only_the_schemes_the_ui_produces`.
- [x] T022 FR-004: a second named slot, `hotkey.quick`, with its own `HotkeyStatus`; the two slots refuse the same chord. Built: `hotkey::Slot` (`Summon`, `Quick`), `AppState.quick_hotkey`, `hotkey::clash`. Tests: `each_slot_is_stored_under_its_own_row_and_the_quick_one_is_unset_by_default`, `the_two_slots_refuse_the_same_chord` (`hotkey.rs`).
- [x] T023 FR-005: `quick_terminal_status` and `quick_terminal_set_chord`, each with a caller in Settings. Built: both in `crates/tervin-app/src/commands.rs`, registered in `lib.rs`; called through `api.quickTerminalStatus` and `api.quickTerminalSetChord` from `ui/src/surfaces/settings/keyboard.tsx`. Tests: `every_command_the_ui_invokes_is_registered` and `every_registered_command_has_something_that_calls_it` (`ui/src/lib/ipc.registered.test.ts`); `each_chord_draws_its_own_status_and_a_refused_one_says_why`.
- [x] T024 FR-006: the close decision for `main` is made on its label, not a window count. Built: `window::close_intent(platform, label)`, which takes no count. Tests: `closing_main_with_a_hidden_quick_window_hides_main`, `closing_the_only_window_on_macos_puts_tervin_away_rather_than_ending_it`, `a_window_that_is_not_the_workspace_closes_normally` (`window.rs`).
- [x] T025 FR-007: "Tervin was in front of you" means any Tervin window was focused, and a window that cannot answer counts as focused. Built: `window::in_front`. Test: `a_command_watched_to_the_end_in_the_quick_window_raises_no_banner`.
- [x] T026 FR-008: the "listed and named" arm. The quick pane is in no saved session (T016) and is in `ctl list-panes`, each row naming its window, `main` or `quick`; `docs/ARCHITECTURE.md` says which arm was taken ("Where the quick pane is and is not listed"). Built: `PaneState.window` (`state.rs`), filled from the calling `tauri::Webview`'s label in `pty_spawn` and `pty_attach` (`commands.rs`); `window` on the `list-panes` row (`ctl.rs`). Test: `tervin_ctl_list_panes_round_trips_the_real_socket_from_the_real_binary` (`tests/external_control.rs`), which asserts `window` is `main` for a workspace pane. No test asserts `quick` for the quick pane.
- [x] T027 FR-009: the plan and its review are on record before the code. A process requirement; the record stands in for a test: `docs/superpowers/plans/2026-11-14-attention-quick-browser.md`, unit C, revision 2 (findings 3, 4 and 9) and "Round 2" (C GO). plan.md, "Protected areas", says what that review did not see.

---

## Phase 5: Success criteria

- [ ] T028 SC-001: one chord press from another application to a focused prompt, measured in the e2e harness and recorded in `docs/PERFORMANCE.md`. Not measured, and the e2e harness cannot press the chord (T009). BLOCKED: observe in the real app (#150), wave 0 leftovers
- SC-002 is T012.
- [x] T029 SC-003: `every_granted_permission_has_a_caller` passes over both capability files. It iterates `CAPABILITY_FILES`, which lists `default.json` and `quick.json`, and `every_capability_file_is_in_the_audit_and_bound_to_its_one_window` fails on a file under `capabilities/` the table does not list.
- SC-004 is T004.
- [ ] T030 A row for the quick terminal in the macOS capability table (`macos.rs`), stating what has and has not been seen. There is none; it would be `Partial` until T002 is observed, and adding it moves the count in `the_section_answers_every_switch_the_mockup_drew_and_names_each_difference`. BLOCKED: observe in the real app (#150), wave 0 leftovers

---

## Phase 6: Decisions for the owner

- [x] T031 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] The window's height. Default built on: 40% of the screen, `quick::HEIGHT_FRACTION`, with a floor of ten rows (`quick::MIN_ROWS`); each changes in one place. BLOCKED: owner decision, spec "Decisions for the owner"
- [x] T032 **Decided 2026-12-10 by the owner: home.** [was BLOCKED: owner] Whether the quick pane opens in the main window's project root or in home. Default built on: home, because the chord is pressed from any application (`ui/src/quick.tsx`, held by `the_quick_window_mounts_one_pane_and_no_app`). BLOCKED: owner decision, spec "Decisions for the owner"

---

## Summary

32 tasks: 19 ticked, 13 `BLOCKED`, none `DEFERRED`. Of the 13, ten are the on-screen checks of #150
(T002, T003, T004, T006, T007, T008, T014, T018, T028, T030), one waits on the owner and a review
(T009), and two are owner decisions (T031, T032).
