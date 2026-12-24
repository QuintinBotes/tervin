# Feature Specification: The menu bar extra lists what programs asked of you, keeps the Mac awake on request, and reaches the window's own actions

**Feature Branch**: `050-menu-bar-extra` (pushed as `menu-bar-extra`)
**Created**: 2026-11-15 (written against `7b55340`, `wave-3-protocol-currency`)
**Status**: US1 to US4 built on 2026-11-15 (see the foot of this file). Sleepy Mode is implemented in T020. Start Profiling remains open.
**Input**: Owner, 2026-11-15: cmux's menu bar menu, top to bottom, and "add its features to Tervin's".

## Context

**What Tervin's menu bar extra is today.** Slice 18.3: `macos::menu_bar` in `crates/tervin-app/src/macos.rs` is a pure model (`deck_menu`, `DeckMenu`, `Entry`), `crate::menu_bar_menu` in `lib.rs` turns it into AppKit objects, `action_for` reads an item id as an intention, and `answer` carries it out through `commands::resolve_request`, the approval sheet's own body, Touch ID included. It lists permissions waiting on you (Approve once or Acknowledge, and Deny) and the Threads Tervin holds a session for (Stop), then "Open Tervin". It carries no accelerators on purpose. `tests/menu_bar_extra.rs` holds it.

**What cmux's menu has**, top to bottom: a notifications header ("No unread notifications", or each unread one with its source, time, title and project); Search All Windows (⌥⌘F); Task Manager…; Sleepy Mode; Keep Mac Awake (a checkmark); Start Profiling; Show Notifications (⌘I); Jump to Latest Unread (⇧⌘U, disabled when nothing is unread); Mark All Read; Clear All; Check for Updates…; Preferences…; Quit. Observed on this Mac: cmux's Keep Mac Awake is a `PreventUserIdleSystemSleep` power assertion named "cmux Keep Mac Awake" (`pmset -g assertions`, 2026-11-15).

**What the host knows about notifications.** A program's OSC 9, 99 and 777 arrive in Rust as `BlockEvent::NotificationRequested { pane_id, title, body }` (`commands::handle_block_events`), which emits `pane://notification` and asks `notify_program` about a banner (spec 036). The window marks the pane with `markPaneBell`; `paneWantsYou` and `nextPaneWantingYou` in `ui/src/lib/store.ts` decide the ring, the tab marker and ⌥⌘U (`pane.focus.waiting`). A terminal bell (BEL) is seen by xterm.js in the window only; the host never sees one. The host is also never told which pane has the keyboard.

## The mapping

| cmux | Tervin | Why |
|---|---|---|
| Notifications header and list | **Built (US1).** "From programs in your panes", newest first, one row per pane: the program's title and body, the pane's folder, the time. Clicking one goes to that pane. "No program has notified you." when there are none | The host sees every program notification. One row per pane, the latest, because a pane is the place you go; that bounds the list by the panes open and needs no other cap. At most eight are drawn, `MOST_SHOWN`, and the rest are counted |
| (the list's source and project) | Source is the program's own title; project is the last component of the pane's working directory, said as a folder | The host knows the pane's cwd from its `BlockBuilder`, not a project. A folder name is what was observed |
| Bells in the list | **Declined.** Stay on the pane ring and tab marker | BEL never reaches the host. Sending it would need a new command or a window-to-host event |
| Jump to Latest Unread (⇧⌘U) | **Built (US2)** as "Go to the Pane Waiting on You", which runs the window's own `pane.focus.waiting` | One derivation, `paneWantsYou`, decides it, so the menu and ⌥⌘U cannot disagree. Always offered: the host cannot see the window's derivation, and when nothing waits the window says "No other pane is waiting on you." rather than the item being a silent disabled control. Tervin's chord is ⌥⌘U; the menu carries none |
| Mark All Read | **Built (US2)** as "Mark Program Notifications Read" | Empties the menu's list and clears every bell and program-notification mark in the window. A permission or a Thread waiting on you is not marked read: it is a question still open |
| Clear All | **Declined** | The menu keeps no read history, so clearing and marking read would be one act under two names |
| Show Notifications (⌘I) | **Built (US3)** as "Show Agents" | Tervin has no notification panel; the notice rail is in the window. The Agents surface is where what waits on you is answered. Named for what it opens |
| Search All Windows (⌥⌘F) | **Built (US3)** as "Search Everywhere…", the window's `search.everywhere` | cmux searches what its windows hold. Tervin's ⇧⌘F searches what was stored across panes, which is the nearer match than the command palette |
| Task Manager… | **Built (US3)** as "Diagnostics…", the window's `surface.diagnostics` | Diagnostics, Debug before spec 048 renamed it, is the surface that holds the log and diagnostics. Tervin has no per-process CPU or memory view, so it is not called a task manager. Background tasks are in the status bar |
| Keep Mac Awake | **Built (US4).** A checkmark, an IOKit `PreventUserIdleSystemSleep` assertion, persisted | The checkmark reads whether the assertion is held, not the setting. The menu says the display can still sleep and closing the lid still sleeps the Mac |
| Sleepy Mode | **Built (T020).** A fullscreen animated saver on every connected display, also available in the command palette | Holds the display and Mac awake until any key or click dismisses it. Reduce Motion keeps the artwork still. Does not change Keep Mac Awake |
| Start Profiling | **Open question** | Same |
| Check for Updates… | **Declined** | The owner decided on 2026-11-14: no signed build yet, so no updater |
| Preferences… | **Built (US3)** as "Settings…", the window's `settings.open` | |
| Quit | **Built (US3)** as macOS's own Quit item | The same terminate path as ⌘Q |

## User Scenarios & Testing

### User Story 1 - The menu lists what programs asked of you (Priority: P1)

**Independent Test**: `tests/menu_bar_extra.rs`.

**Acceptance Scenarios**:

1. **Given** a program in a pane sent a notification, **Then** the menu lists it under "From programs in your panes", with its text, the pane's folder and the time, and nothing else on the row is Tervin's word. (`a_program_notification_is_listed_under_its_own_heading_with_its_folder`)
2. **Given** two notifications from one pane, **Then** one row shows the later one. **Given** notifications from two panes, **Then** the newer is first. (`one_pane_is_one_row_and_the_newest_pane_is_first`)
3. **Given** a program writes control or text-direction characters, or more than 80 characters, **Then** the row carries what `program::clean` leaves. (`a_programs_text_reaches_the_menu_cleaned_and_capped`)
4. **Given** the row is pressed, **Then** that pane takes the keyboard (`pane://focus-request`) and the row is gone. (`pressing_a_notification_goes_to_its_pane_and_marks_it_read`)
5. **Given** the pane is closed, **Then** its row is gone. (`closing_a_pane_drops_its_notification`)
6. **Given** nothing has notified, **Then** the menu says "No program has notified you." (`an_empty_deck_says_nothing_is_waiting_rather_than_showing_an_empty_menu`)

### User Story 2 - Go to it, or mark it read (Priority: P1)

**Acceptance Scenarios**:

1. **Given** the menu, **Then** "Go to the Pane Waiting on You" is offered whatever the host knows, and pressing it emits `menu://action` with `pane.focus.waiting`. (`the_window_actions_are_the_keymaps_own_ids_and_nothing_else_is_sent`)
2. **Given** notifications are listed, **Then** "Mark Program Notifications Read" empties the list, and the window clears every bell mark on `pane://attention-cleared`. Absent when nothing is listed. (`marking_read_empties_the_list_and_is_offered_only_when_there_is_something_to_mark`; `ui/src/app.attention.dom.test.tsx` ("the menu bar extra (spec 050)"))

### User Story 3 - The window's own actions, from the menu (Priority: P2)

**Acceptance Scenarios**:

1. **Given** "Search Everywhere…", "Show Agents", "Diagnostics…" or "Settings…", **Then** the window comes forward and runs `search.everywhere`, `surface.agents`, `surface.diagnostics` or `settings.open` through `runAction`, the function a keystroke reaches. No other action id can be sent: the host accepts only its own list. (`the_window_actions_are_the_keymaps_own_ids_and_nothing_else_is_sent`, `ui/src/app.attention.dom.test.tsx` ("the menu bar extra (spec 050)"))
2. **Given** Quit, **Then** it is macOS's predefined Quit item. (`the_menu_ends_with_settings_and_quit`)

### User Story 4 - Keep the Mac awake while agents run (Priority: P2)

**Acceptance Scenarios**:

1. **Given** Keep Mac Awake is switched on, **Then** `pmset -g assertions` lists a `PreventUserIdleSystemSleep` assertion from this process under Tervin's name; switched off, it is gone. (`keep_awake_holds_a_real_assertion_and_releasing_it_removes_it`)
2. **Given** it was on when Tervin quit, **Then** it is on again at the next launch, and the checkmark reads the assertion actually held. (`keep_awake_is_remembered_and_the_checkmark_reads_what_is_held`)
3. **Given** the menu, **Then** a line under the checkmark says the display can still sleep and closing the lid still sleeps the Mac. (`keep_awake_says_what_it_does_not_hold`)

### Edge Cases

- A notification from a pane the host has no record of: listed with no folder, and pressing it goes nowhere the window does not hold (the existing `pane://focus-request` listener ignores an unknown pane).
- A pane that has exited keeps its row until it is closed: its last word may be the one worth reading.
- The window marks read on its own (looking at the pane clears its ring). The host is never told which pane has the keyboard, so the menu's row stays until it is pressed, marked read, or its pane is closed. The heading's line says so.
- Taking the assertion fails: the checkmark stays clear, and the notice rail says why.

## Requirements

### Functional Requirements

- **FR-001**: No new or reshaped Tauri command. Two new emitted events, `menu://action` and `pane://attention-cleared`, each with one listener in `ui/src/App.tsx`.
- **FR-002**: `menu://action` carries a keymap action id from a fixed host list, `menu_bar::WINDOW_ACTIONS`, and the window runs it through `runAction`. It can do nothing a keystroke in that window cannot.
- **FR-003**: Nothing in the menu answers an approval in a new way. The program rows go to a pane; they never approve, deny or acknowledge.
- **FR-004**: A program's words are shown only under the heading that names them as a program's, cleaned by `program::clean`.
- **FR-005**: Keep Mac Awake holds `PreventUserIdleSystemSleep` (not display sleep), persisted under `power.keep_awake`, released on toggle off and on `RunEvent::Exit`.
- **FR-006**: The `hold_sleep` capability row becomes `Partial`, saying what was observed and what was not.

### Key Entities

- **Program notice**: pane id, the program's title and body (cleaned), the pane's folder, when it arrived. At most one per pane.

## Success Criteria

- **SC-001**: `ipc.registered.test.ts` passes unedited.
- **SC-002**: The assertion test reads the real `pmset` before and after.

## Decisions for the owner

- **Start Profiling**: what should it mean in Tervin, if anything? Not built.
- The row wording ("From programs in your panes", "Go to the Pane Waiting on You", "Show Agents") was chosen without you; each is one constant.
- Keep Mac Awake prevents idle system sleep only. cmux's does the same. Holding the display awake too is a second assertion type if you want it.

## State on 2026-11-15

US1 to US4 are built with no new command. Host: `menu_bar::ProgramNotice`, `note_program_notification` (called in `commands::handle_block_events` before `pane://notification` is emitted), `NOTIFICATION`, `MARK_READ`, `KEEP_AWAKE`, `WINDOW`, `WINDOW_ACTIONS`, `MENU_ACTION_EVENT`, `ATTENTION_CLEARED_EVENT`, `Entry::Toggle`, `Entry::Quit`, `DeckMenu::toggled`; `macos::keep_awake` (`Assertion`, `set`, `restore`, `NAME`, `SETTING`); `AppState::program_notices` and `AppState::keep_awake`; `pane://notification` is a third rebuild signal; `RunEvent::Exit` releases the assertion. Window: `MENU_ACTION_EVENT` and `ATTENTION_CLEARED_EVENT` in `api.ts`, one listener each in `App.tsx`, and the store action `clearPaneBells`. The `hold_sleep` capability row is `Partial`.

Tests: thirteen new in `crates/tervin-app/tests/menu_bar_extra.rs` (the names in the stories above, plus the third signal in `the_signal_the_menu_follows_is_one_the_app_actually_emits`), and three in `ui/src/app.attention.dom.test.tsx` under "the menu bar extra (spec 050)". The four whole-menu assertions already in the file now end in a shared `footer()`. Each new test was seen failing: ten by breaking ten lines of `macos.rs` at once, one each, which failed exactly those ten; then the heading and the two `App.tsx` listeners, which failed the remaining two Rust tests and the three DOM tests.

**Observed:** the assertion, by `pmset -g assertions` from the test process, present while held and gone after release.

**Not observed:** any of this in the menu bar. No test binary can draw a status item, and nobody has opened the menu in the built app, ticked Keep Mac Awake there, watched the Mac stay awake through an idle timeout, or pressed a row and watched the pane take the keyboard. The checkmark's `CheckMenuItem` and the predefined Quit are built only by `crate::menu_bar_menu`, which no test calls.
