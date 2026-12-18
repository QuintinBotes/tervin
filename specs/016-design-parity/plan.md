# Implementation Plan: The design parity remainder

**Branch**: `016-design-parity` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/016-design-parity/spec.md` (rewritten 2026-11-03 against `4a5c3a9`), checked against the
tree at `2336885` (`plans-001-013-014-015`) and against spec 048 (`specs/048-redesign-shadcn/`).

## Summary

Spec 016 is a ledger of pixel and composition differences between the product and
`docs/superpowers/specs/assets/claude-design/Tervin.dc.html` at `7525980`. Spec 048, approved by the
owner on 2026-11-15, replaces the window's design: its authority is the pack in
`specs/048-redesign-shadcn/design/` (`PROMPT.md`, `tervin-theme.css`, `screens/*.html` and `.png`), it
moves the window onto Tailwind and shadcn on Base UI, cuts the surfaces from twelve to eight, removes
the top bar and the status bar, and in phase 8 deletes `base.css`, `design/glow/` and the three chromes
(048 T105). Every row of 016 that measures a pixel against `Tervin.dc.html` therefore either lands in a
048 task that redraws the same slot from the new pack (SUPERSEDED) or names a slot, component or token
048 deletes (MOOT).

What survives is the part of 016 that was never a pixel: facts the product does not measure or record.
Those rows stay here as real work, ordered behind the 048 phase that builds the screen they draw on:

- **US3 (A7)**: no toast is raised anywhere; `pushToast` (`ui/src/lib/toasts.ts`) has no caller outside
  its own module and test. Behind an owner question (T016).
- **US4 (E9)**: the Ledger cannot name the hash it verified up to, draws no row hash, and the audit does
  not record a Touch ID confirmation. Two protected changes.
- **US5 (E7, E8)**: Diagnostics cannot say whether the daemon answered, how many frames the renderer
  drew, or which daemon panes no window attached; the log feed has no host source. One new IPC command
  and one new event, both protected.
- **E4**: output triggers have no loop guard. Behind spec 012's constant.
- **C7**: a Board card's body is not a click target.
- **F2, F3**: the design file is read by no test; the form C prototype is still in the tree.

Protected, each covered by `review-gate.md` (T001): `daemon_status` (new IPC command);
`Verification::Intact` gaining `head` (the ledger's check, read over IPC); the `log://line` event; the
Touch ID fact on the audit `decided` row.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for the surfaces.

**Primary Dependencies**: none new. `tracing` is already a dependency of `tervin-app` (the host log
layer reads it); verify at T034 and stop if it is not.

**Storage**: no schema step. E3's `project_limits` (a board schema step) is not planned here (T015).
The Touch ID fact is a field of the audit row's existing detail; T001 decides whether that is a column
change, and if it is, the task stops for its own schema review.

**Testing**: unit tests in `crates/block-engine/src/run.rs` for the chain head; a new
`crates/tervin-app/tests/daemon_status.rs` against a real `tervin daemon` on a temporary socket
(skipped with a printed reason when no `tervin` binary with the daemon is built); dom tests for every
surface claim; `pnpm exec vitest run --maxWorkers=4`.

**Constraints**: no surface says Connected before a reply; no frame counter state lives in React (the
sampler keeps its counts outside the store and the panel reads them once a second); no host log line
leaves the machine; "Touch ID confirmed" is drawn only from a recorded fact.

**Scale/Scope**: 56 rows (A1 to F4). 78 tasks: 28 superseded by a 048 task, 20 moot, 30 open, of
which 8 are `[REVIEW]`, 3 `[BLOCKED: owner]` and 2 blocked on spec 012.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | Daemon reachability only after a round trip; frames measured, "idle, nothing to measure" otherwise; Touch ID and answer time drawn only from recorded rows; the chain's tail is said to be unprovable. |
| II Real-thing testing | Pass | A real daemon over its real socket for `daemon_status`; a real ledger file for the head; the frame sampler against a real xterm in the window (T078), jsdom cannot paint. |
| III Consent | Pass | Nothing new is sent anywhere; the log layer emits to this window only. |
| IV Gate integrity | Pass with required review | Four protected changes behind T001. The loop guard can only switch a trigger off. |
| VII One list | Pass | Toast verbs are one table; the loop guard reads spec 012's one constant. |
| VIII Smallest change | Pass | 48 of 78 tasks build nothing here: 048 owns the pixels. |

## Spec claims checked against the tree

Verified by symbol at `2336885`.

### Already built, or built differently

- **A1, the tab row, is gone.** `TAB_SURFACES` and the `tab` field no longer exist; `SURFACES`
  (`ui/src/App.tsx:333`) carries `primary: boolean`, and the comment above it says the tab row was
  removed. The rail draws six primary members and folds six under More. The `CLAUDE.md` paragraph
  "Five carry `tab: true`" is now stale (048 T110 rewrites it).
- **F4 is written**: `docs/research/2026-11-03-design-defects.md` exists and collects the design-file
  defects by owning spec.

### Still as the spec says

- `pushToast` has no caller outside `ui/src/lib/toasts.ts` and `toasts.test.ts`.
- `design/glow/` has no `Section`, `Row` or `Note`.
- The Board card is a bare `<Card>` (`ui/src/surfaces/board/BoardSurface.tsx:86`) with no click handler.
- History is a `Segmented` switch (`ui/src/surfaces/history/HistorySurface.tsx:25`).
- Settings is `SETTINGS_SECTIONS` (`ui/src/surfaces/settings/useSettings.ts:107`), nine sections with
  sub-sections.
- `ledger_verify` (`crates/tervin-app/src/commands.rs:5693`) returns
  `block_engine::run::Verification`, whose `Intact` arm is `{ checked }` (`run.rs:601`) and names no head;
  `LedgerSurface.tsx` reads no `hash`.
- The audit's decided row writes the authority literal `"tervin"` (`commands.rs:2619-2641`).
- No `daemon_status`, no `log://line`, no `project_limits`, no loop guard on triggers, no
  `toastverbs`, no `design-asset.test.ts`.
- Form C is in the tree: `ui/src/terminal/wellc.ts`, `WellColumn.tsx`, `wellc-probe.ts`, read by
  `ui/src/design/type-floor.test.ts` and described in `tests/e2e/well.e2e.ts`.
- Output triggers fire from `BlockEvent::TriggerFired` (`commands.rs:1463`); `TriggerProblem` exists in
  `crates/block-engine/src/trigger.rs`, `commands.rs` and `ui/src/lib/api.ts:3217`; `enabled` is a
  trigger field (`trigger.rs:173`).

### Where the spec is wrong or stale

1. **The pixel authority is replaced.** Every `D:n` and `C:n` value is read from a file 048 retires as
   the window's design. 048's pack governs the window; `Tervin.dc.html` governs nothing once 048 phase 8
   lands, and SC-001's "parity audit against `7525980`" has no subject.
2. **A1 and A2 describe a tree that moved.** The tab row was removed with the `primary` flag rather
   than as A1 wrote it; the rail does not draw twelve. Line citations into `App.tsx` (`:327-357`,
   `:366`) have drifted to `:333-362`.
3. **F4 is listed as work** and is done.
4. **FR-001's owner overturns are moot.** A1 to A3 and D1 overturned 2026-09-19 choices in favour of
   the old file; 048 makes its own choices (048 T021, T052) and the owner approved them on 2026-11-15.
5. **E5's `.tervin/skills/`** (Decision 2) is spec 038's (agent skills), not an open question here.
6. **E7 assumes Debug survives as a surface.** Under 048 it is Diagnostics under More (048 T021, T081),
   and 048 T081 draws the daemon's state from what `HealthDot` already knew; the reachability reply
   that row asks for is still unbuilt and stays here.

## How each story stands after spec 048

| Story | Rows | Verdict |
|---|---|---|
| US1 The shell | A1-A6, A8-A11 | Superseded: 048 T021, T025-T031, T100. Moot: Bell, `HealthDot`, Identity, the agent chip (048 T029 removes the top bar). |
| US2 Settings one page | E1, E2, E5, E3 | Superseded: 048 T082-T085, T091. E5 moot (004, 005, 038). E3 blocked on the owner. |
| US3 Toasts | A7 | Open, after 048 phase 7 (T100 restyles `ToastHost`). Owner question T016. |
| US4 History one list | E6, E9, E10 | E6 and E10 moot (048 T022, T079-T080 set History's views). E9 open: the head, the hash, the answer time, Touch ID. |
| US5 Debug measures | E7, E8 | Open: `daemon_status`, frames, orphans, the host log source; drawn after 048 phase 6 (T081). |
| US6 Terminal columns | D1-D12 | Superseded: 048 T041, T043-T045, T052-T054, T098. D4, D11 moot. |
| US7 Every panel says why it is empty | F1, B3 | Moot: `Section` dies with Glow; 048 T036's empty-site table is what holds each empty. |
| (no story) | B1-B9, C1-C8, E4, E11, E12, F2-F4 | B and C mostly superseded or moot; C7, E4, F2, F3 open. |

## Where each open interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| Toast verbs | `ToastHost` (048 T100) | 7 |
| Ledger head, row hash, answer time, Touch ID clause | History, Decisions (048 T080) | 6 |
| Health section: daemon, renderer frames, panes not attached | Diagnostics (048 T081) | 6 |
| Host log lines | Diagnostics log table (048 T081) | 6 |
| Card body click | Board card (048 T060) | 4 |
| A tripped trigger | Triggers overlay (048 T096) | 7 |
| Design-pack hash line | `docs/DESIGN.md` rewritten (048 T107) | 8 |

## Open questions

- **Q1 (new)** Does the redesign raise toasts with a verb? 048's pack draws none and deletes none.
  Default: yes, one table, verbs pointing at 048's places (T016).
- **Q2 (E3)** Spend and tool limits are a feature with a schema step and enforcement, not a parity
  row, and 048's Settings has no slot for them. Default: hand them to spec 011's cost work; nothing is
  built here (T015).
- **Q3 (Decision 3)** The Ledger's "Unattended" tag needs a decider inside the seal. Default: no seal
  change; `ungated` reads "Not asked" (T029).
- Decisions 1 (identity menu) and 4 (dwell) are moot: 048 T029 moves the menu rows to More and the
  dwell value was the old file's.

## Project Structure

### Documentation (this feature)

```text
specs/016-design-parity/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T001
└── tasks.md
```

### Source Code (repository root)

```text
crates/block-engine/src/run.rs                    # Verification::Intact gains head
crates/tervin-app/src/commands.rs                 # daemon_status; Touch ID on the decided row; trigger loop guard
crates/tervin-app/src/hostlog.rs                  # NEW: bounded tracing layer emitting log://line
crates/tervin-app/src/lib.rs                      # registers daemon_status
crates/tervin-app/tests/daemon_status.rs          # NEW: real daemon
ui/src/lib/{api,toasts,toastverbs,framesample,logfeed}.ts
ui/src/surfaces/{board,ledger,diagnostics,agents}/
ui/src/terminal/{wellc.ts,WellColumn.tsx,wellc-probe.ts}   # deleted
ui/src/design/design-pack.test.ts                 # NEW
docs/ARCHITECTURE.md, docs/PERFORMANCE.md, docs/DESIGN.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| 48 of 78 tasks marked superseded or moot rather than built | 048 redraws the window from another authority and deletes the Glow library | Building them would draw pixels 048 deletes within the same wave |
| `daemon_status` added after 048, whose rule is "never add a Tauri command" | 048's rule is scoped to the redesign; a reachability fact needs a round trip | Reading the dot's existing state cannot tell "connected" from "not yet asked" |
