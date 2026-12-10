# Implementation Plan: The menu bar extra lists what programs asked of you, keeps the Mac awake on request, and reaches the window's own actions

**Branch**: built on `menu-bar-extra` in `7443d98f` (2026-11-15), merged as #186 (`9645c00e`) into
`origin/v3-p4-models`; this file written on `wave-0-plans-034-036` at `e902fd54` | **Date**:
2026-11-19, after the code | **Spec**: [spec.md](spec.md)

**Input**: `specs/050-menu-bar-extra/spec.md` and its mapping table against cmux's menu; PR #186;
the tree at `e902fd54`.

## What this file is

Retrospective. The four stories were built in one commit, `7443d98f`, after the spec in
`192e6bad`. This plan says where each part is in the tree. It plans no new work; `tasks.md` holds
one line per scenario, requirement and success criterion.

## Summary, as built

The menu bar extra of slice 18.3 (permissions waiting on you, the Threads Tervin can stop, "Open
Tervin") gains, from cmux's menu:

- a list of program notifications, "From programs in your panes", one row per pane, newest first,
  the program's text cleaned by spec 036's `program::clean`, the pane's folder and the time; a row
  pressed goes to its pane and is gone; "No program has notified you." when empty;
- "Go to the Pane Waiting on You", which runs the window's own `pane.focus.waiting` (⌥⌘U), and
  "Mark Program Notifications Read";
- "Search Everywhere…", "Show Agents", "Diagnostics…" and "Settings…", each a keymap action the
  window runs through `runAction`, and macOS's own Quit;
- "Keep Mac Awake", a checkmark over a real IOKit `PreventUserIdleSystemSleep` assertion,
  remembered across launches and released on exit.

Declined, with reasons in the spec's mapping table: bells in the list (BEL never reaches the
host), Clear All (it would be Mark Read under a second name), Check for Updates (no signed build).
Open for the owner: Sleepy Mode and Start Profiling.

No Tauri command was added or reshaped. Two emitted events, `menu://action` and
`pane://attention-cleared`, each with one listener in `App.tsx`; `menu://action` carries only an id
from the host's own list.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript (React 19).

**Primary Dependencies**: none new. The assertion is IOKit's `IOPMAssertionCreateWithName` and
`IOPMAssertionRelease`, declared in `macos::keep_awake` against the IOKit framework; the merge
changes no manifest or lock file.

**Storage**: one settings row, `power.keep_awake` (`keep_awake::SETTING`), in the existing
key-value table; the program notices are held in memory only (`AppState::program_notices`). No
SQLite schema change.

**Testing**: thirteen new tests in `crates/tervin-app/tests/menu_bar_extra.rs`, one of them against
the real power manager through `/usr/bin/pmset -g assertions`; three DOM tests in
`ui/src/app.attention.dom.test.tsx` under "the menu bar extra (spec 050)". No test can draw a status
item: the AppKit menu is built only by `menu_bar_menu` in `lib.rs`, which no test calls.

**Target Platform**: macOS.

## Stories to modules

| Story | Where it is built |
|---|---|
| US1 The menu lists what programs asked of you | `macos::menu_bar` in `crates/tervin-app/src/macos.rs`: `ProgramNotice`, `note_program_notification` (called in `commands::handle_block_events` before `pane://notification` is emitted), `NOTIFICATION`, `deck_menu_for`, `MOST_SHOWN`; `AppState::program_notices`; `pane://notification` as the menu's third rebuild signal (`PANE_NOTIFICATION_EVENT` in `lib.rs`) |
| US2 Go to it, or mark it read | `WINDOW_ACTIONS` (`pane.focus.waiting` first), `MARK_READ`, `ATTENTION_CLEARED_EVENT`; the listener in `ui/src/App.tsx` and the store action `clearPaneBells` |
| US3 The window's own actions | `WINDOW`, `WINDOW_ACTIONS`, `MENU_ACTION_EVENT`, `action_for`; `Entry::Quit`, built as `PredefinedMenuItem::quit` in `menu_bar_menu`; `MENU_ACTION_EVENT` and `ATTENTION_CLEARED_EVENT` in `ui/src/lib/api.ts` |
| US4 Keep the Mac awake | `macos::keep_awake` (`Assertion`, `take`, `set`, `restore`, `NAME`, `SETTING`); `KEEP_AWAKE`, `Entry::Toggle`, `DeckMenu::toggled`; `AppState::keep_awake`; restored before the menu is built and released on `RunEvent::Exit` in `lib.rs`; the `hold_sleep` capability row, now `Partial` |

## Protected areas

| Area | Touched? | Where the review is |
|---|---|---|
| IPC command surface in `tervin-app` | No. `7443d98f` changes no `generate_handler!` entry and does not edit `ui/src/lib/ipc.registered.test.ts` (SC-001). Two new emitted events. | None required by CLAUDE.md's list; none on record. |
| Rules engine policy, approvals, audit | No. The menu's existing approval items (slice 18.3) answer through `commands::resolve_request` as before; `7443d98f`'s diff of `macos.rs` and `lib.rs` changes no line on that path, and the new rows only go to a pane (FR-003). | None on record. |
| The ledger's seal | No | |
| SQLite schema in `block-engine` | No. `power.keep_awake` is a row in the existing settings table. | |
| Shell-integration hooks | No | |

No adversarial review of this spec is on record, and by CLAUDE.md's list none was owed: it adds no
command and changes no protected surface. PR #186 records the gates it was merged on.

## What the spec says that the tree does differently

- **"Debug…" is "Diagnostics…"**, keymap id `surface.diagnostics`: spec 048 renamed the surface. PR
  #186's description still says Debug; the spec already says Diagnostics.
- `tests/menu_bar_extra.rs` was edited after `7443d98f` by spec 037's approvals work (`16ff66f2`) and
  spec 048's merges; the spec 050 tests are as the spec names them.

## What could not be found

- Anything seen in the menu bar. The spec's foot says no test can draw a status item and nobody has
  opened the menu in the built app, ticked Keep Mac Awake there, watched the Mac stay awake through
  an idle timeout, or pressed a row. No issue tracks those checks.
- A test of the `RunEvent::Exit` release line; the test drops the assertion as quitting would.
- A test of the notice rail's sentence when taking the assertion fails (the spec's last edge case);
  the code sends it through `state.notice` in `lib.rs`.

## Source files

```text
crates/tervin-app/
├── src/macos.rs          # menu_bar (the model, the program notices, the window actions), keep_awake, the hold_sleep row
├── src/lib.rs            # menu_bar_menu (AppKit items), the answers' emits, the rebuild signals, restore and release
├── src/commands.rs       # handle_block_events records the program notice
├── src/state.rs          # AppState::program_notices, AppState::keep_awake
└── tests/menu_bar_extra.rs

ui/src/
├── App.tsx               # the menu://action and pane://attention-cleared listeners
├── lib/api.ts            # MENU_ACTION_EVENT, ATTENTION_CLEARED_EVENT
├── lib/store.ts          # clearPaneBells
└── app.attention.dom.test.tsx

docs/ARCHITECTURE.md      # the menu bar extra's paragraph, extended by 7443d98f
```
