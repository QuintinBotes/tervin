# Implementation Plan: The orchestration graph dock

**Branch**: `010-fleet-graph` | **Date**: 2026-11-14 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/010-fleet-graph/spec.md`, read against the working
tree of `v3-p4-models` on 2026-11-14 (about 110 uncommitted paths; `crates/rules-engine/` and
`crates/tervin-app/src/commands.rs` were being edited by other agents while this was written).

## Summary

The dock stops being a two-view panel with an empty edge layer and becomes the design's three-view
aside (Trace, Threads, Roles) on Board and Terminal, with an inspector that opens in place, flags
for a stall, a bottleneck and a deadline, honest token meters, and a timeline whose Live and
Scrubbed states follow the design.

The work is split by what the window already holds:

1. **Stage A, no review (Phases 1 to 8).** Everything the dock can draw from data that already
   crosses IPC: the window's own Thread events, and five commands that are already registered and
   already have `invoke()` callers (`task_list`, `spec_list`, `role_list`, `run_list`,
   `thread_events`). This stage adds no command, no event, no schema and no crate module. It is
   the whole of US1 to US5 and the measurement half of US6.
2. **Stage B, review first (Phases 9 and 10).** The two things the window cannot derive: the
   source Thread of a handoff (a change to the shared event vocabulary and to what the host writes
   after a send) and the host feed `fleet_events_since` (a new Tauri command). Each sits behind an
   owner decision and a written plan with an adversarial Codex review.

Technical approach: one new pure module, `ui/src/surfaces/terminal/fleet.ts`, turns Threads,
Tasks, Specs, Roles and sealed Runs into nodes, edges, clusters, flags and inspector rows.
`useFleet.ts` keeps the playhead and calls it. `graph-layout.ts` loses dagre for the design's lane
arithmetic. `Graph.tsx` gains shapes, the fit with a ceiling, and pan and zoom written to the DOM
by ref. `Timeline.tsx` gains the readout slot and the gap mark.

## What the dock can draw today with no new command

| Drawn | From | Already crosses IPC as |
|---|---|---|
| A node per Thread, with `failed` as its own state | `ThreadView.state` | `thread://state`, `thread_start` |
| Tool nodes and `calls` edges | `tool.requested` / `tool.completed` on the Thread, joined by `tool_use_id` | the Thread's event stream |
| Gate and You nodes, `gate` and `blocked` edges from the agent | `permission.requested` / `granted` / `denied`, joined by `request_id` | the Thread's event stream |
| Subagent nodes and `spawn` edges | `subagent.progress` / `subagent.finished`, whose `tool_use_id` names the parent's `Task` call; `tool.requested.parent_tool_use_id` for a subagent's own tools | the Thread's event stream |
| "Launched from Task T-14": a cluster and an inspector row | a sealed Run carrying both `thread_id` and `task_id` | `run_list` (`ui/src/lib/api.ts:1653`) |
| Task key, Spec slug | `Task.key`, `Task.spec_id`, `SpecSummary.slug` | `task_list`, `spec_list` |
| Role colour, default mode, the Roles fold | `ThreadView.role.id` joined to `Role.colour` and `Role.default_mode` | `role_list` |
| "This Thread began from a packet Tervin built": a timeline dot and an inspector row | `handoff.received` on the receiving Thread | the Thread's event stream |
| Stall, bottleneck and deadline flags | event `ts`, `duration_ms`, `ApprovalRequest.holds_until` | the Thread's event stream, `ThreadView.permissions` |
| Tokens last turn, with the gap named | `costPoints` in `store.ts` | `cost.updated` |
| The track of a Thread from an earlier session | stored events | `thread_events` (`api.ts:2644`, called today by `openStoredThread`, `store.ts:7447`) |

**Not drawable today, and not drawn:**

- **A handoff edge between two Threads.** `handoff.received` names the prompt it arrived as
  (`prompt_event_id`), whether it was edited, and when the packet was built. It does not name the
  Thread the packet was built from. The source is known to the host at the moment of the send
  (`taken.snapshot().from_thread`, `crates/tervin-app/src/commands.rs:5395`) and is written into the
  packet's text ("Built by Tervin from Thread ...", `crates/agent-runtime/src/handoff.rs:1356`) and
  into the new Thread's title ("Handoff from ..."). Reading either back would be inferring an edge
  from text anyone can type, which `events.rs:551-557` refuses by name. So Stage A draws the
  receipt on the receiving node and no line.
- **"Launched by" between two Threads.** No field anywhere records a parent Thread (`grep` for
  `parent_thread`, `launched_by`, `spawned_by`, `origin_thread` across `crates` and `ui/src`: no
  hit). A subagent is inside its parent's Thread, and that is the `spawn` edge above.
- **An edge from a tool node to its gate.** `permission.requested` carries `request_id` and
  `action` and no `tool_use_id` (`events.rs:484-492`), so nothing observed joins a request to the
  tool call it was raised for. See "Spec claims checked against the tree", item 3.

## Technical Context

**Language/Version**: TypeScript (React 19) for Stage A. Rust 1.82 MSRV for Stage B only.

**Primary Dependencies**: none added. `dagre` is removed from `ui/package.json` and
`pnpm-lock.yaml` in the task that removes its last importer (T014), if `grep -rn "dagre" ui/src`
is then empty.

**Storage**: none. No SQLite schema change in `block-engine` or `tervin-work`, in either stage. A
new event variant is stored as JSON in the existing events table and takes no `SCHEMA_VERSION`.

**Testing**: `pnpm exec vitest run --maxWorkers=4` (pure tests for `fleet.ts` and
`graph-layout.ts`, dom tests for `Graph`, `Timeline`, `Dock`, Board and Terminal); one real-window
measurement under `tests/e2e`; `cargo test --workspace --no-fail-fast` for Stage B, against a real
`Store` in a temporary directory.

**Target Platform**: macOS (the only exercised platform).

**Project Type**: desktop app (Tauri host, Rust crates, React UI).

**Performance Goals**: none asserted. Frame time at 200 and 500 nodes during a 5 s drag and during
4x playback is measured (T050) and written to `docs/PERFORMANCE.md` with the machine named (T051).
The v3 spec's "SVG to 200, canvas above" is a claim that measurement confirms or replaces; nothing
switches renderer in this plan.

**Constraints**:

- *An edge is drawn only if an event named both of its ends.* No edge from list order, shared
  directory, title text or packet text. An inferred edge is not drawn. (One owner question, T007,
  asks whether a single labelled-inferred edge is wanted; the default is no.)
- *State that changes per frame does not live in React* (CLAUDE.md, Load-bearing invariants). Pan
  and wheel zoom write a `transform` on the canvas group through a ref; React state is written
  once, when the gesture ends, for the Reset title's percentage.
- *A loop runs only on something live.* `pulse` and `dash` sit only under selectors already in
  `ui/src/design/live.ts` (`.is-running`, `.is-waiting`, `[data-live]`); no selector is added to
  that list. `motion.test.ts` holds it.
- *Gradient and glow encode state and focus only.* The bloom is on a live, unflagged node; the
  elapsed part of the track keeps `.glow-bar-fill`, the one resting gradient `live.ts` allows.
- *A count has no denominator.* The readout "3m 12s of 12m 48s" is a position on a recorded span
  the reader set, the same argument `docs/INDICATION.md` section 8 makes for the playhead. "live,
  12m 48s so far" is an elapsed time. Neither is a progress claim, and no bar is added.
- *No rate without its interval.* R8: tokens per turn with the gap named; `tok/s` nowhere.
- *Quiet chrome* (`appearance.quietChrome`) covers the top bar and the status bar. The dock is in
  neither band, so nothing in it is hidden by that setting. Flags, the alert row and the gate
  deadline are amber or red and would be exempt in any case.
- *One navigation.* The rail is the only surface navigation since 2026-11-14 and a launch opens on
  the Terminal. The Board's "Show orchestration graph" button is a panel toggle, not a surface
  link. The inspector's "Open in Terminal" and the toast's "Graph" action call `setSurface` with an
  id from `SURFACES`; no surface id is written a second time.

**Scale/Scope**: one new UI module, about 14 edited UI files, 9 edited or new test files, one new
e2e file, 4 documents. Stage B: one new event variant or field, one new Rust module, one command.

## Constitution Check

*GATE: checked before Phase 0 and again after the design below.*

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | Edges only from events naming both ends; the handoff receipt is drawn as a receipt and not as an edge; a permission row on a runtime that cannot intercept reads "observed"; every unreported value reads "not reported by this runtime"; the gap mark says what this window did not keep. |
| II Real-thing testing | Pass, with a stated limit | `fleet.ts` is pure and tested on real event shapes; dom tests read rules and attributes; the scale figure is taken in the real window. Limit: jsdom lays nothing out, so fit, pan and zoom are asserted on the arithmetic and the written transform, and photographed once in the real window (T052). |
| III Consent | Pass | Nothing is sent anywhere. Stage A only reads. |
| IV Gate integrity | Pass with required review | Stage B's event vocabulary change and new command each have a plan-and-review task before any code (T054, T059). Stage A touches no rules, approvals, audit, seal, schema, command or shell hook. |
| V Out-of-process | Pass | No runtime is linked in. |
| VI Host neutrality | Pass | `fleet.ts` reads the provider-neutral vocabulary only. The one runtime-specific fact, that only Claude Code emits `subagent.progress`, is not coded: a `spawn` edge appears wherever the event does. |
| VII One list | Pass | Edge kinds, node kinds and flag kinds are each one exported table in `fleet.ts`; surface ids come from `SURFACES`; Stage B's event names are one list read by both sides. |
| VIII Smallest change | Pass | No new dependency, crate or surface; one dependency removed; five existing commands reused in place of `fleet_graph`. |

## Spec claims checked against the tree

Verified as written: the dock's mount and width (`TerminalSurface.tsx:295-303`,
`useTerminalSurface.ts:22,33,52,79-84`); the Board's absence row (`useBoard.ts:290-291`); the
heading, Live pill and control band (`Graph.tsx:100,107,113-120`); Auto-follow (`Dock.tsx:55-60`);
thirteen claims in `dock.dom.test.tsx`; `GraphView = "threads" | "roles"` and four states
(`graph-layout.ts:34,37`); 56 and 60 (`:132-133`); `rankdir: "LR"` (`:170`); a failed Thread drawn
idle (`useFleet.ts:69-78`); `tool.requested` mapped to the approval dot (`:90`); empty edges and
"No handoffs recorded" (`:253-256`); a node click leaving for Agents (`:235-241`); no pan or zoom
and a fit with no ceiling (`Graph.tsx:129`); `TRACE_PER_SECOND` (`useFleet.ts:42`); Reset touching
the view, playhead and Live (`:274-278`); `fleet_graph`, `fleet_events_since`, `fleet_status` and
`fleet://` absent from `crates`, `ui/src` and `tests`; `ThreadView.role` as `{ id, name }` only;
`SealedRun.thread_id` and `task_id` (`api.ts:1601,1613`); `Task.key`, `spec_id`, `thread_id`,
`role_id`; `Role.colour` and `default_mode`; `subagent.progress` and `subagent.finished`
(`events.rs:338-359`); `deadlineKind` reading `holds_until` (`ui/src/lib/deadline.ts:41`).

Not re-read (the builder verifies by symbol before relying on them): `HOOK_TIMEOUT_SECS` and
`HOLD_BUDGET` in `crates/agent-runtime/src/claude/hooks.rs`; `normalize.rs:334`, `:1146-1155`,
`:1650`; `store.rs:1755,2385-2389,2489`; `store.ts:4430-4503`; every `D:line` citation into
`Tervin.dc.html`; `chrome.test.ts:430-446`; `components.test.ts:361,487`; `base.css:189-225`.

Found false or drifted:

1. **"No event carries ... a handoff" is no longer true.** `handoff.received` exists
   (`crates/tervin-core/src/events.rs:559-564`), is written by the host after a send whose bytes
   were handed over (`crates/tervin-app/src/commands.rs:5488`), and is already read by
   `ThreadPanel.tsx:496`. The event the spec waits for, `handoff.sent` with `from_thread`
   (028 `tasks.md` T033), is not built, and 028's stage 7 handover
   (`docs/superpowers/plans/2026-11-14-028-stage7-handover.md:74-77`) leaves who builds the edge to
   the owner. This plan draws the receipt in Stage A (T031, T045) and carries the edge as T004 and
   Phase 9.
2. **"No host feed exists" is true of the three names and misleading about the need.**
   `thread_events(thread_id, limit)` (`commands.rs:5082`, capped at 5000) and `threads_recent`
   (`:4433`, the spec cites `:4285`) are registered, and `openStoredThread` (`store.ts:7447`)
   already loads a stored Thread's events through them. US6.2's scenario, a relaunched window
   drawing the track a live window drew, is reachable in Stage A by calling `thread_events` for the
   Threads on the dock (T046). What `fleet_events_since(seq)` would add is one ordered cursor
   across Threads and no 5000 cap. Whether that is worth a new command is T005.
3. **US2.1's edge "tool→gate, deferred" has nothing observed behind it.** `permission.requested`
   carries `request_id`, `action`, `risk` and `interceptable` (`events.rs:484-492`) and no
   `tool_use_id`; `ApprovalRequest` has none either (`api.ts:453-488`). Joining a gate to a tool
   by matching `action` against `input_summary`, or by adjacency in the stream, is inference. This
   plan draws the `gate` edge from the agent node, which the event does name (the request is on
   that Thread), and places the gate under the most recent open tool only as layout, with no line
   between them. T007 asks the owner.
4. **US5.3's defect is half fixed.** `useFleet.ts:187-190` already draws one tick when the span is
   exactly zero, and `labels_a_track_that_stands_for_no_elapsed_time_once_rather_than_six_times`
   holds it. The open case is a span above zero and under about five seconds, where
   `formatElapsed` rounds several ticks to the same text. T042 deduplicates by text.
5. **Spec 005 FR-001 has not landed.** `ThreadView.role` has no `colour`. This plan does not wait:
   `fleet.ts` joins `role.id` to `role_list`'s `Role.colour`, and a role id with no row in the
   list draws the no-role ink. When 005 lands, the join becomes a fallback.
6. **`Graph.tsx:216-218` colours a node by one of four fixed class names** (`planner`, `coder`,
   `tester`, `reviewer`, else `custom`), read from the role's display name. A Role is now a row
   with its own `colour`. The class route stays for those names and the stored colour is applied
   as an SVG `fill`/`stroke` attribute, not as an interpolated custom property, because
   `design/tokens.test.ts` refuses a `var()` it cannot expand (`Graph.tsx:209-215` says so).
7. **Line drift, none of it changing the design**: `role_list` is at `lib.rs:1199` (spec `:1186`);
   `ThreadView` at `store.ts:2638` (spec `:2606`); the Graph section of `docs/COMPONENTS.md` at
   `:529-577` (spec `:522-526`) and the Dock paragraph at `:959-963`; the spring-in at
   `glow.css:2680-2689` and `@keyframes glow-node-in` at `:3386` (spec `:2668-2679`); the two TODO
   defects at `docs/superpowers/TODO.md:218-219` (spec `:157-158`), R8's re-read at `:319` (spec
   `:258`), phase 5's rows at `:379-380` (spec `:318-319`).
8. **The spec predates today's shell.** The top bar's tab row is gone and a launch opens on the
   Terminal. Nothing in the spec depends on the tab row; US1.1's Board button and US1.3's toast are
   unaffected. The spec's `shell.dom.test.tsx` claim "one flag drives both" is placed in
   `dock.dom.test.tsx` and `board.dom.test.tsx` instead (T017), because the flag is the store's and
   the shell draws neither aside.

### The tree moved while this plan was written

`crates/tervin-app/src/commands.rs` and `crates/rules-engine/` had other agents' uncommitted edits.
Stage A does not touch either. Stage B's T056 edits `send_handoff` in `commands.rs`; its line
numbers here (`:5286`, `:5395`, `:5488`) are as read on 2026-11-14 and the builder re-reads them
by symbol.

## Open questions

Each is a `[BLOCKED: owner]` task in `tasks.md` (T001 to T008) with the default this plan builds.
Only T004 and T005 stop work; the other six have a default that Stage A proceeds on.

- **Q1** (spec decision 1) Where the legend, view note and filter sit. Default: one 34px row under
  the alert row.
- **Q2** (spec decision 2) Off-rung geometry, 22, 26, 30, 34 and radius 7, and mono labels at 10.5
  and 11px against the 12px body floor. Default: the design's numbers, as named exceptions in
  `components.test.ts`.
- **Q3** (spec decision 3) Threads with no role in the Roles view. Default: in no node.
- **Q4** Who builds the handoff edge, 028 or 010. Default: 010, as Phase 9 here, and nothing in
  Phase 9 starts before the answer.
- **Q5** Whether `fleet_events_since` is built at all, given finding 2. Default: not built; Phase
  10 stays unstarted and `TODO.md:379` is rewritten to say why.
- **Q6** (spec decision 4) Readout or wall clock in the stamp slot. Default: the readout, the wall
  clock as its `title` and `aria-valuetext`.
- **Q7** The tool-to-gate edge, finding 3. Default: gate edge from the agent, no tool-to-gate line.
- **Q8** (spec decision 5) Re-opening the dock on Terminal. Default: the band chevron stays.

## Review gates

No Stage A task changes the rules engine's policy, approvals or audit, the ledger's seal, a SQLite
schema, the IPC command surface or a shell-integration hook. Calling a command that is already in
`generate_handler!` from a second place in the UI is not a change to the surface;
`ipc.registered.test.ts` is already satisfied by the existing callers.

Stage B has two gated changes, each with its own plan-and-review task:

| Change | Why it is gated | Plan and review | Gated tasks |
|---|---|---|---|
| The source Thread of a handoff becomes a recorded fact: `from_thread` on `handoff.received`, or a new `handoff.sent` | A change to the shared event vocabulary in `tervin-core` and to what the host writes in `send_handoff`; 028's handover names it as plan-then-review; the event is also read by `disclosure.rs:689`, which decides what leaves the process | T054 | T055, T056 |
| `fleet_events_since(seq)` | A new Tauri command in `generate_handler!` | T059 | T060, T061 |

Both reviews are written to `specs/010-fleet-graph/review-gate.md` (the 027 precedent) with the
findings and their resolution. A finding that needs an architectural change stops the phase.

## Project Structure

### Documentation (this feature)

```text
specs/010-fleet-graph/
├── plan.md           # This file (research is the two sections above; no separate research.md)
├── tasks.md          # The task list
└── review-gate.md    # Written by T054 and T059, Stage B only
```

### Source Code (repository root)

```text
ui/src/surfaces/terminal/
├── fleet.ts                 # NEW: pure derivation (nodes, edges, clusters, flags, rows, meters)
├── fleet.test.ts            # NEW
├── fleet.fixture.ts         # NEW: Thread and event builders shared by the tests
├── useFleet.ts              # edit: playhead, selection, filter, clock; calls fleet.ts
├── usefleet.test.ts         # edit
├── Dock.tsx                 # edit: the 44px head, alert row, legend row, inspector
├── dock.dom.test.tsx        # edit: five claims leave, the new head's arrive
├── useTerminalSurface.ts    # edit: dockOpen moves to the store
├── TerminalSurface.tsx      # edit: reads the store's flag; chevron labels
└── terminal.css             # edit: the aside's glass ground
ui/src/surfaces/board/       # edit: BoardSurface.tsx, useBoard.ts, board.dom.test.tsx (mount, button, absence row leaves)
ui/src/surfaces/agents/      # edit: useAgents.ts role filter and its test
ui/src/design/glow/
├── graph-layout.ts          # edit: "trace" view, lane arithmetic, fit; dagre leaves
├── graph-layout.test.ts     # edit
├── Graph.tsx                # edit: shapes, halo, pan and zoom by ref, HTML hit targets; head and band leave
├── graph.dom.test.tsx       # edit
├── Timeline.tsx             # edit: readout slot, gap mark, titles
├── timeline.dom.test.tsx    # edit
├── Chip.tsx                 # edit: amber tone for the filter
└── glow.css                 # edit: node shapes, edge kinds; the spring-in rule leaves
ui/src/lib/store.ts          # edit: dockOpen, persisted under the existing `terminalDockOpen` key
ui/src/lib/strings.ts        # edit: every dock sentence
ui/src/design/chrome.test.ts, components.test.ts   # edit: GLASS gains the dock; named height exceptions
tests/e2e/fleet-scale.e2e.ts # NEW: the 200 and 500 node measurement
docs/COMPONENTS.md, docs/PERFORMANCE.md, docs/superpowers/TODO.md   # edit

Stage B only:
crates/tervin-core/src/events.rs        # edit: the handoff source
crates/tervin-app/src/commands.rs       # edit: send_handoff writes it
crates/tervin-app/src/disclosure.rs     # edit: the match arm
crates/tervin-app/src/fleet.rs          # NEW (only if Q5 is answered yes)
crates/tervin-app/src/lib.rs            # edit: generate_handler! (only if Q5 is answered yes)
docs/ARCHITECTURE.md                    # edit: names fleet.rs in the same commit
ui/src/lib/api.ts, ui/src/lib/severity.test.ts   # edit
```

**Structure Decision**: the dock stays in `ui/src/surfaces/terminal/` and the Board imports
`Dock` from there. The Terminal is static and in the first chunk, so the import adds nothing to
the Board's load, and moving three files and four tests to a shared folder is churn with no
reader. If a third surface ever mounts it, that is the moment to move it to `ui/src/components/`,
which is where CLAUDE.md puts panels. Derivation lives in `fleet.ts` and not in `ui/src/lib`, so
`exports.reachable.test.ts` is not engaged; if a builder moves any of it into `ui/src/lib`, every
export needs a reader outside its own module in the same commit.

## Consistency tests this plan engages

| Test | What moves with what | Task |
|---|---|---|
| `ui/src/design/chrome.test.ts` (GLASS list) | `.terminal-dock` gaining blur | T019 |
| `ui/src/design/components.test.ts` (heights, corners) | the dock's 22, 26, 30, 34 and r7 | T020 |
| `ui/src/design/type-floor.test.ts`, `ui/src/design/dim.test.ts` (neither read for this plan) | the design's 10.5 and 11px mono labels and the 0.22 dim; if either test refuses them, the figure goes to the owner (T002) and the test is not weakened | T020, T037 |
| `ui/src/design/motion.test.ts`, `design/live.ts` | every `pulse` and `dash` rule under an existing live selector; the spring-in's removal | T027, T030 |
| `ui/src/design/dots.test.ts` | the alert dot, the legend dots, the gap mark, the live dot each declare which kind of dot they are | T018, T036, T044 |
| `ui/src/design/tokens.test.ts` | no interpolated `var()` for a Role's colour | T030 |
| `ui/src/design/design-doc.test.ts`, `docs/COMPONENTS.md` | Graph at 30/28, three views, the Dock paragraph | T053 |
| `ui/src/empty.dom.test.tsx`, `board.dom.test.tsx:190` | the Board's absence row leaving | T017 |
| `ui/src/lib/docs.evidence.test.ts` | any document citing a test this plan renames or deletes | T010, T053 |
| `ui/src/lib/docs.cratemap.test.ts` | `crates/tervin-app/src/fleet.rs` named in `docs/ARCHITECTURE.md` | T061 |
| `ui/src/lib/ipc.registered.test.ts` | `fleet_events_since` in `generate_handler!` with an `invoke()` caller | T061 |
| `ui/src/lib/severity.test.ts:70` | a new event name | T055 |
| `docs.claudemd.test.ts`, `docs.readme.test.ts` | not engaged: the surface count stays twelve | none |

## Complexity Tracking

| Deviation | Why | Simpler alternative rejected because |
|---|---|---|
| `dagre` removed and layout hand-written | The design's positions are lane arithmetic (`74 + gi*118`, rows from 96 stepping 78), not a Sugiyama layout; with observed edges only, the graph is columns of one Thread each | Keeping dagre for Threads and Roles leaves two layouts and a dependency whose only job is two views the design draws on the same grid |
| Pan and zoom bypass React state | Per-frame state does not live in React | A `useState` transform re-renders up to 500 nodes on every pointer move |
