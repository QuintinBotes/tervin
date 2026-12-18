# Implementation Plan: A quick terminal that drops from the top of the screen

**Branch**: built in `5a8bd6d` ("Wave 0: attention, quick terminal, preview, ...", 2026-11-15), now in
`origin/v3-p4-models`; this file written on `wave-0-plans-034-036` at `e902fd54` | **Date**:
2026-11-19, after the code | **Spec**: [spec.md](spec.md)

**Input**: `specs/035-quick-terminal/spec.md`; the plan reviewed before the code,
`docs/superpowers/plans/2026-11-14-attention-quick-browser.md` (unit C, "Revision 2" findings 3, 4
and 9, and "Round 2"); issue #150; the tree at `e902fd54`.

## What this file is

Retrospective. The quick terminal was built on 2026-11-14 and committed in `5a8bd6d`; this plan
says what it became in the tree, so a reader can find each requirement's code and test. It plans
no new work. `tasks.md` holds one line per requirement, story and success criterion, and says
which are still open and who can close them.

## Summary, as built

A second window, label `quick`, made by the host on the first press of its own chord and hidden,
never closed, after that. It loads its own page, `quick.html`, which mounts one `TerminalPane` and
no `App`, so none of the workspace's listeners (triggers, `ctl open-tab`, the session flush) run a
second time. It has its own capability file. The close decision for `main` is made on the label,
not on a count of windows, and the long-command banner asks whether any Tervin window had focus.
Two hotkey slots, each with its own status, refuse each other's chord. No `unstable` Tauri feature
and no new dependency.

Nothing of it has been seen on screen. Every claim about where the window server puts the window,
whether macOS delivers the chord, and what happens to the keyboard is open in `tasks.md` and in
#150.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript (React 19).

**Primary Dependencies**: none new. `tauri-plugin-global-shortcut` was already the summon chord's.

**Storage**: one settings row, `hotkey.quick`, in the existing key-value table
(`block_engine::Store::kv_set`). No SQLite schema change.

**Testing**: unit tests in `crates/tervin-app/src/quick.rs`, `hotkey.rs` and `window.rs`;
`crates/tervin-app/tests/capability_surface.rs` over every file under `capabilities/`;
`crates/tervin-app/tests/external_control.rs` over a real `ctl` socket; DOM tests in
`ui/src/quick.dom.test.tsx` and `ui/src/surfaces/settings/settings.hotkey.dom.test.tsx`. No e2e
test: WebDriver cannot press a global chord.

**Target Platform**: macOS. Off macOS, closing `main` exits the app (`window::close_intent`), since
a hidden quick window would otherwise keep a process with nothing on screen.

## Stories to modules

| Story | Where it is built |
|---|---|
| US1 A shell from anywhere, on one chord | `crates/tervin-app/src/quick.rs` (`toggle`, `build`, `place`, `put_away`, `frame_for` and its three constants); `hotkey::Slot::Quick` and `hotkey::toggle_for`; `ui/quick.html`, `ui/src/quick.tsx` |
| US2 Settings say what macOS did with the chord | `hotkey::apply`, `hotkey::clash`, `HotkeyStatus`; commands `quick_terminal_status` and `quick_terminal_set_chord` in `commands.rs`; `api.quickTerminalStatus` and `api.quickTerminalSetChord` in `ui/src/lib/api.ts`; the quick slot's row in `ui/src/surfaces/settings/keyboard.tsx` |
| US3 A second window changes nothing about the first | `window::close_intent` (by label), `window::in_front` (read by `commands::notify_long_command` and `notify_program`), `window::QUICK_WINDOW`; `capabilities/quick.json`; `PaneState.window`, filled by `pty_spawn` and `pty_attach` from the calling `tauri::Webview`, and shown by `ctl list-panes` |

## Protected areas

| Area | Touched? | Where the review is |
|---|---|---|
| IPC command surface in `tervin-app` | Yes. Two new commands, `quick_terminal_status` and `quick_terminal_set_chord`. `pty_spawn` and `pty_attach` gained a `tauri::Webview` parameter, which Tauri injects; no argument a caller passes changed. | The plan, `2026-11-14-attention-quick-browser.md` unit C, revision 2 (findings 3, 4 and 9) and round 2: **C GO**. The `Webview` parameter is not in that plan; it was added while building FR-008. No review of the built code is on record. |
| The window model | Yes. A second window, its own page and capability, the close decision by label. | Same record (findings 3 and 4). |
| Rules engine policy, approvals, audit | No | |
| The ledger's seal | No | |
| SQLite schema in `block-engine` | No. `hotkey.quick` is a row in the existing settings table. | |
| Shell-integration hooks | No | |

## What the spec says that the tree does differently

- The trigger test lives in `ui/src/quick.dom.test.tsx`, not an App DOM test, and asserts the page
  registers no trigger, `ctl open-tab` or session listener rather than counting a trigger's
  commands. The spec's "State" paragraph records this.
- FR-008 took the "listed and named" arm. `ctl list-panes` rows carry `window`; the only test of it,
  `tervin_ctl_list_panes_round_trips_the_real_socket_from_the_real_binary`, asserts `main` for a
  workspace pane. No test asserts `quick` for the quick pane.
- `ui/src/quick.tsx` and `ui/quick.html` were touched by spec 048's restyle (`0c05b335` to
  `d6704e31`). `quick.rs`, `quick.json`, `window.rs`, `hotkey.rs` and `quick.dom.test.tsx` are as
  `5a8bd6d` left them.
- A Dock click while the quick window is showing does not bring back a hidden `main`. Read from
  `window::reopened`: macOS reports a visible window (the quick one), and the early return leaves
  `main` hidden. The spec lists it under "Not done"; it is not fixed.
- The Context section's line numbers are `c1a352a`'s and were not re-checked here.

## What could not be found

- A review of the code as built. The round 2 GO was given to the plan before any code existed.
- A row for the quick terminal in the macOS capability table (`macos.rs`). The spec asks for one;
  there is none.
- A measurement for SC-001 in `docs/PERFORMANCE.md`.

## Source files

```text
crates/tervin-app/
├── src/quick.rs                 # the window: build, place, toggle, put_away, frame_for
├── src/hotkey.rs                # two slots, clash, apply, restore
├── src/window.rs                # QUICK_WINDOW, close_intent by label, in_front
├── src/commands.rs              # quick_terminal_status, quick_terminal_set_chord; pty_spawn/pty_attach record the window
├── src/state.rs                 # PaneState.window, AppState.quick_hotkey
├── src/ctl.rs                   # list-panes rows carry `window`
├── capabilities/quick.json      # the quick window's grants
└── tests/capability_surface.rs, tests/external_control.rs

ui/
├── quick.html
└── src/
    ├── quick.tsx, quick.dom.test.tsx
    ├── lib/api.ts               # quickTerminalStatus, quickTerminalSetChord
    └── surfaces/settings/keyboard.tsx, settings.hotkey.dom.test.tsx

docs/ARCHITECTURE.md             # "The quick terminal is a second window with a page of its own"
```
