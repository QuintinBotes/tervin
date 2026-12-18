# Feature Specification: A quick terminal that drops from the top of the screen

**Feature Branch**: `035-quick-terminal`
**Created**: 2026-11-14 (written against `c1a352a`)
**Status**: Built on 2026-11-14, uncommitted, never run in the real application (see the foot of this file); plan reviewed, Codex round 2 GO (`docs/superpowers/plans/2026-11-14-attention-quick-browser.md`, unit C and revision 2)
**Input**: Owner, 2026-11-14: the features the popular terminals have. Ghostty, Kitty (0.42) and iTerm2 each ship a drop-down terminal on a global chord; Tervin's hotkey only shows or hides the one window.

## Context

**What the tree has.** One hotkey slot: `hotkey.rs` registers a chord (`:69`) to `summon_or_hide` (`:207-229`) on `main`, stored under `hotkey.summon` (`:45`), unset by default; `HotkeyStatus { accelerator, registered, problem }` (`:57-65`) is true only when macOS accepted the chord. The host registers it, never the webview (`docs/ARCHITECTURE.md:1966-1981`). One window, `main` (`window.rs:53`), and one capability bound to it (`capabilities/default.json:5-7`), with no window-creation grant. A pane's bytes travel on a per-invoke `Channel` owned by the webview that spawned it (`commands.rs:336`, `:507`); everything else is `app.emit`, which reaches every webview (`pane://progress` `:530`, `pane://exited` `:591`, `block://*`, `thread://*`, `ctl://open-tab` `ctl.rs:272-281`). `notify_long_command` asks only whether `main` is focused (`commands.rs:1031`, `:1050`). The close handler counts windows, hidden ones included (`window.rs:101`, `lib.rs:940`). `App.tsx:851` subscribes to `TRIGGER_FIRED_EVENT` and runs a trigger's commands.

**What review found.** A second window running `App` would run every trigger twice and could save its one pane over the main window's session. A hidden second window makes closing `main` destroy it instead of hiding it.

## User Scenarios & Testing

### User Story 1 - A shell from anywhere, on one chord (Priority: P1)

**Independent Test**: e2e through the real window (`tests/e2e`): `the_quick_chord_shows_a_terminal_at_the_top_of_the_screen_and_hides_it_again`. Host unit tests on the geometry function with real monitor rectangles.

**Acceptance Scenarios**:

1. **Given** a quick chord is set and accepted, **When** it is pressed in any application, **Then** a borderless window appears across the top of the screen the pointer is on, 40% of its height, holding one terminal with the keyboard.
2. **Given** it is showing and focused, **When** the chord is pressed or it loses focus, **Then** it hides.
3. **Given** it was hidden while `sleep 600` ran, **When** it is shown again, **Then** the same shell is there, still running, with its scrollback.
4. **Given** no chord is set, **Then** no window is made and nothing is registered.

### User Story 2 - Settings say what macOS did with the chord (Priority: P1)

**Independent Test**: `settings` DOM test: `each_chord_draws_its_own_status_and_a_refused_one_says_why`; `ipc.registered.test.ts` binds the two new commands to their callers.

**Acceptance Scenarios**:

1. **Given** the chord is already taken by another application, **Then** Settings says macOS refused it and why, and draws no state that reads as working.
2. **Given** the summon chord and the quick chord are the same, **Then** the second is refused with that sentence before anything is registered.

### User Story 3 - A second window changes nothing about the first (Priority: P1)

**Independent Test**: `quick.dom.test.tsx`: `the_quick_window_mounts_one_pane_and_no_app`, `it_answers_only_its_own_panes_events`. Host: `closing_main_with_a_hidden_quick_window_hides_main`, `a_command_watched_to_the_end_in_the_quick_window_raises_no_banner`. App DOM: `a_trigger_fires_once_with_the_quick_window_open`.

**Acceptance Scenarios**:

1. **Given** a trigger matches output in a main-window pane while the quick window exists, **Then** its commands run once.
2. **Given** the quick window is hidden and `main` is closed, **Then** `main` hides and summon brings it back.
3. **Given** a command of 40 s finishes while the quick window has focus, **Then** no long-command banner is raised.
4. **Given** the app quits and relaunches, **Then** the main window's session is as it was and the quick pane is not in it.
5. **Given** `ctl open-tab`, **Then** the tab opens in `main` only.

### Edge Cases

- The daemon is running: the quick pane's shell survives a restart of the window like any other; whether it is re-attached after an app relaunch is decided by the daemon's own evidence, per pane.
- A full-screen application on the active space: the window appears over it or says it could not; it never appears on another space silently.
- The screen is too short for 40% to hold a prompt: a floor in rows, the constant carrying its reason.
- Secure input is active elsewhere: the chord may not be delivered; `HotkeyStatus` cannot observe that and does not claim to.

## Requirements

### Functional Requirements

- **FR-001**: A second window, label `quick`, made by the host on first use and hidden thereafter, never closed while the app runs. No window-creation permission is granted to any webview.
- **FR-002**: Its own entry point (`quick.html`, `ui/src/quick.tsx`) mounting one `TerminalPane` and subscribing only to `pane://*` events whose id is its own pane's. It imports no `App`; a test fails if it does.
- **FR-003**: Its own capability file listing only the permissions its code calls. `capability_surface.rs` audits every file under `capabilities/`, not `default.json` alone.
- **FR-004**: A second named hotkey slot, `hotkey.quick`, with its own `HotkeyStatus`; the two slots are refused the same chord.
- **FR-005**: Commands `quick_terminal_status` and `quick_terminal_set_chord`, each with a caller in Settings.
- **FR-006**: The close decision for `main` is made on its label, not on a window count.
- **FR-007**: "Tervin was in front of you" for the long-command policy means any Tervin window was focused.
- **FR-008**: The quick pane is absent from the saved session and from `ctl list-panes`' main-window rows, or is listed and named as the quick pane; one of the two, stated in `docs/ARCHITECTURE.md`.
- **FR-009**: Principle IV: this changes the IPC command surface and the window model; the plan and its review are on record.

### Key Entities

- **Hotkey slot**: name, accelerator, status.
- **Quick window**: label, the one pane id, geometry derived from the active screen.

## Success Criteria

- **SC-001**: One chord press from another application to a focused prompt, measured in the e2e harness and recorded in `docs/PERFORMANCE.md`.
- **SC-002**: With the quick window open, a trigger's command count is one.
- **SC-003**: `every_granted_permission_has_a_caller` passes over both capability files.
- **SC-004**: Hide, wait, show: the shell's pid is unchanged.

## Assumptions

- A borderless always-on-top window positioned from the host is available without Tauri's `unstable` feature; unverified until the first task.
- Hiding on focus loss is observable through the window's focus event on macOS 14 and later.

## State on 2026-11-14

Built: `crates/tervin-app/src/quick.rs` (the window, `frame_for`), two hotkey slots with a clash refusal (`hotkey.rs`), `close_intent` by label and `in_front` (`window.rs`), `quick_terminal_status` and `quick_terminal_set_chord` with their caller in `ui/src/surfaces/settings/keyboard.tsx`, `ui/quick.html` and `ui/src/quick.tsx`, `capabilities/quick.json`, and `capability_surface.rs` auditing every capability file. No `unstable` feature and no new dependency.

Seen failing first: `closing_main_with_a_hidden_quick_window_hides_main`, `a_command_watched_to_the_end_in_the_quick_window_raises_no_banner`, `the_quick_window_mounts_one_pane_and_no_app`, `each_chord_draws_its_own_status_and_a_refused_one_says_why`, `every_granted_permission_has_a_caller`. Seen passing only: the clash test, the four geometry tests, `it_answers_only_its_own_panes_events`, the capability-binding test.

Differences from the stories above. FR-008 took the "listed and named" arm: `PaneState.window` and `ctl list-panes` say `main` or `quick`, and `pty_spawn` and `pty_attach` take the calling `Webview` to learn it. The trigger test lives in `quick.dom.test.tsx` and asserts the page registers no trigger, open-tab or session listener. Off macOS, closing `main` exits the app, since a hidden quick window would otherwise keep a process with nothing on screen. The quick pane opens in the home directory; hiding it with nothing else of Tervin's showing also hides the app, so the keyboard returns to the other application.

**Not observed, and so not claimed:** the window appearing over another application or a full-screen space, macOS delivering the chord, the hide on focus loss, the keyboard returning, a second monitor, the real close button. No capability row is `Supported`.

Not done: the e2e test of US1 (WebDriver cannot press a global chord, and a test-only trigger would be a new IPC command); SC-001's timing; SC-004's pid check; a macOS-table row for the quick terminal; a Dock click while the quick window is showing does not bring back a hidden `main`.

## Decisions for the owner

- 40% of the screen height is proposed; the constant and its reason change in one place.
- Whether the quick pane shares the main window's project root or opens in home.
