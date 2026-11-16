# Implementation Plan: Overview, Insights and stat chips

**Branch**: `011-overview-insights` | **Date**: 2026-11-14 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/011-overview-insights/spec.md`, reconciled against
the tree as it is on `v3-p4-models` on 2026-11-14 ([research.md](research.md)).

## Summary

Overview and Insights are the two surfaces still drawn by `ui/src/components/UnbuiltSurface.tsx`.
This plan builds them in two halves, split at the review line.

**Before any review.** Overview is built from data that already crosses IPC or already sits in the
store: Threads waiting and running in this window, open board gates (`gate_list`), Tasks per board
column (`task_list`), recent Runs (`ledger_recent`), the repository's status and the path index
(`path_index_status`, the background task list). It leaves `UNBUILT` at the end of that phase and
names, on its own face, the one section it does not draw yet: recent verdicts. The Board's stat
chips gain sparklines from a per-window ring of their own reads, which also needs no command.

**After the review.** Two commands are new to the IPC surface, `verdict_recent` and
`insights_series`. One task writes `review-gate.md` and requests the adversarial Codex review;
every task that adds either command comes after it and is marked `[REVIEW]`. With them, Overview
gains Recent verdicts, Insights is built and leaves `UNBUILT`, `UnbuiltSurface.tsx` is deleted,
and the Board gains its fourth and fifth chips.

No SQLite schema changes in either database. No rules-engine, ledger-seal or shell-hook change.

Technical approach: each surface is a folder under `ui/src/surfaces/` in the shape of
`ui/src/surfaces/runs/` (a component, a hook that decides every string, a dom test) with a
pure-derivation test in the shape of `ui/src/surfaces/board/useboard.test.ts`. Both are
`React.lazy` under the existing `Suspense` boundary. Both compose from the existing Glow
vocabulary: `Panel`, `Table`/`Row`/`Cell`, `Pill`, `Chip`, `Empty`, `Button`, and for Insights
`Chart`, which already draws labelled bar rows with the count as text and has no caller yet. The
host side is one new module, `crates/tervin-app/src/insights.rs`, holding both commands and
calling new read-only queries on the two existing stores.

## Technical Context

**Language/Version**: TypeScript and React 19 for the surfaces; Rust 1.82 MSRV for the two commands.

**Primary Dependencies**: none new. `rusqlite`, `serde`, `chrono` as already used by
`crates/tervin-work` and `crates/block-engine`; the Glow library in `ui/src/design/glow/`.

**Storage**: read-only. The board file stays at schema 5 (`crates/tervin-work/src/store.rs:53`)
and the workspace file at schema 2 (`crates/block-engine/src/store.rs:39`). No table, column or
index is added; research R3 says why no index is needed.

**Testing**: `pnpm exec vitest run --maxWorkers=4` (jsdom dom tests beside each surface, pure
tests for each hook's derivations); `cargo test --workspace --no-fail-fast` with host tests
against real in-memory SQLite stores (`crates/tervin-app/tests/verdict_recent.rs`,
`crates/tervin-app/tests/insights_series.rs`, in the shape of `crates/tervin-app/tests/task_verdict.rs`).
The IPC boundary is mocked in dom tests the way `runs.dom.test.tsx` mocks it; the thing under
test there is the surface, and the commands are tested against the real stores on the host side.

**Target Platform**: macOS, the only exercised platform.

**Project Type**: desktop app (Tauri host, Rust crates, React UI).

**Performance Goals**: `insights_series` answers within one frame budget of a surface open at
10,000 stored events and is measured, not assumed, at 10,000 and 100,000 (FR-011, T038). Overview
makes four reads on open and none per frame.

**Constraints**: the honesty rule (a figure is drawn only if something measured it; see the
figures table); no bar over work in flight (`docs/INDICATION.md` section 8); colour is never the
only statement of a state; gradient and glow only under a live-state selector; every string is
decided in the surface's hook; nothing is sent anywhere (both commands are window-only and are
not added to `ctl`, the MCP server or `disclosure.rs`).

**Scale/Scope**: two surface folders (about 6 files each with tests), one new Rust module with
two commands, three read-only store queries, edits to `App.tsx`, `UnbuiltSurface.tsx` (then its
deletion), `useBoard.ts`, `api.ts`, five consistency tests and four documents.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | Every figure has a named source and a named absence (table below). Money is drawn only from `total_cost_usd` a runtime reported; tokens are never priced. Overview says which section it lacks. A count has a denominator only where one is stored. |
| II Real-thing testing | Pass | Host tests open real SQLite stores in memory and seed real rows and events. Dom tests mock IPC only, which is external to the surface under test, and say so. |
| III Consent | Pass | Both commands read local stores and answer the window. Neither is reachable from `ctl`, MCP or the disclosure path. |
| IV Gate integrity | Pass with required review | Two commands join `generate_handler!`. T019 writes `review-gate.md` and requests the adversarial Codex review before T021 and everything marked `[REVIEW]`. No approval, policy, audit or seal code is touched; an observed gate is drawn "observed", never "approved". |
| V Out-of-process | Pass | Nothing here extends anything. |
| VI Host neutrality | Pass | Coverage is read from each adapter's declared `cost_reporting`; no runtime id is special-cased in the UI. Approval wait is grouped by the stored `runtime_id`, not by a guess about a host's deadline. |
| VII One list | Pass | `SURFACES` stays the one list. `UNBUILT` loses an entry in the same commit its surface gains a case in `App.tsx`, and the file goes with the last entry. |
| VIII Smallest change | Pass | No new Glow component, no new dependency, no schema change. `Chart` gets its first caller instead of a new `ProportionBar`. |

Post-design re-check: unchanged.

## Spec claims checked against the tree

Verified as the spec states them: `UNBUILT` holds `overview` and `insights`; `insights_series`
and `verdict_recent` do not exist; the `verdicts`, `gate_requests` and `task_transitions` tables
and their columns; `Verdict` is `approve | send_back | reject`; `gate_list` reads open gates only;
`events` table columns and its `kind` and `ts` indexes; `permission.requested { request_id,
interceptable }` and the optional `request_id` on granted and denied; `HOOK_TIMEOUT_SECS = 5` and
`HOLD_BUDGET`; the Board's three chips and its absence rows (`ui/src/surfaces/board/useBoard.ts:264-300`,
`:842-855`); `StatChip` takes `series` and no caller passes one; `IndexStatus` and `TaskProgress`
with no total; `COST_SERIES_POINTS = 60`; `Chart`'s empty sentence; the consistency tests read
only the count word twelve.

Found false or drifted (research R1 has the evidence for each):

1. **One navigation, not two renderings.** The tab row was removed on 2026-11-14. Both surfaces
   are `primary: false` and sit under the rail's More disclosure. A launch opens on the Terminal,
   so the v3 design's "Board is home" no longer holds.
2. **Approval wait cannot be grouped by deadline kind from stored data.** The stored event has no
   deadline kind. The spec's rule (Claude is the hook row, everything else waits indefinitely
   under a row labelled "ACP agent") is wrong three ways now: Codex gates and waits, Claude's
   `can_use_tool` bridge waits, and the Claude hook holds either about 3.5 s fail-open or about
   60 s fail-closed. This plan groups by runtime (Q2).
3. **FR-005's `Row` collides** with `Row` exported from `ui/src/design/glow/Table.tsx`. `Chart`
   already covers `ProportionBar`'s job. This plan adds no composite (Q3).
4. **`observedCost` and `spanOf` are not exported** from `useAgents.ts`. The first Overview rows
   do not need them; the lift to `ui/src/lib/threadrow.ts` is T037.
5. **A Thread's Role does not wait for spec 005.** `ThreadView.role` exists.
6. **US3.5's "the Terminal opens"** does not match how a Thread is opened today (Agents shows the
   timeline). Q5.
7. **Line numbers**: `App.tsx:1228` is `:1237`; `CLAUDE.md:328-331` is `:336-341`, with `:296-299`
   and `:333` also naming the component; `docs/ARCHITECTURE.md:2010` is `:2134-2135` and `:2145`;
   `store.ts:8051-8063` is `:8138-8150`; `store.ts:4484-4503` is `:4543-4565`.
8. **`UnbuiltSurface.tsx:47` "The three"** is still wrong and still unbound (the bound sentence is
   the header's). T001.
9. **Spec priority order.** The spec makes Insights P1 and Overview P2. The owner's goal is that
   Overview stops saying "not built yet", and Overview is the one drawable without review, so this
   plan builds it first. The stories keep their spec numbers.
10. **A single UTC offset is wrong across a daylight-saving change** inside a 30-day window
    (FR-001's `utc_offset_minutes`). The plan passes the window's local day boundaries instead
    (see "The two commands").
11. **Event retention can be shorter than the window.** Events are pruned by the history retention
    setting; verdicts and transitions are not. The series carries how far back events were kept.

### The tree is moving

Other agents are editing `crates/rules-engine/` and `crates/tervin-app/src/commands.rs` while this
plan is written. Nothing here edits `commands.rs` or `rules-engine`: the two commands live in a
new module, which is one reason it is a new module. `crates/tervin-app/src/lib.rs` (the
`generate_handler!` list) is the one shared file the `[REVIEW]` tasks touch.

## Figures: where each comes from and what is said without it

| Figure | Source | Drawn as | When absent |
|---|---|---|---|
| Threads waiting on you | `waitingOnYou` over this window's Threads | count chip and rows | "Nothing is waiting on you." |
| Decisions waiting on a Thread | `pendingApprovals` filtered by Thread | "N decisions waiting" in the row | row omits the phrase at one |
| Threads running | `deckGroup === "working"`, this window | rows; the section title says "in this window" | the design's sentence with the route to Specs |
| Open gates | `gate_list` | rows: kind, Task, summary, age, deadline word | "No gate is open." |
| Tasks per column | `task_list` + `columnFor` | a count per column and "N in no column" | "No Task has been filed in this project." |
| Criteria met | `Criterion.met_at` over `task_list` | "M of N criteria met", both typed by a person | "no acceptance criteria written" (no track) |
| Recent Runs | `ledger_recent(10)` | intent, actor, outcome word, gate word | "Nothing has run in this project yet." |
| Repository | store `gitStatus` | branch and changed count | "not a Git repository" |
| Files indexed | `IndexStatus.files` | count; "walk capped" when `truncated` | "the index could not be read" with the host's reason |
| Indexing | running `project_index` task | `{done} {unit}`, "Counting up, no total known yet" | "not running", "last walk took N ms" |
| Embeddings | nothing embeds | "none"; "Tervin indexes paths, not content." | same |
| Recent verdicts | `verdict_recent` (new) | tag word, Task, Role and runtime, tests, age | before the command: an absence row naming it. After: "No verdict has been given in this project yet." |
| Tests on a verdict | `TestSummary` on a Block of the verdict's Thread | "tests observed: N passed, M failed" | "no test run observed" |
| Verdict outcomes | `verdicts` joined to `tasks.project_root` | three rows, "16 of 25" | "No verdict has been given yet." No bar. |
| Approval wait | `permission.requested` paired by `request_id` to granted or denied; `gate_requests` | per runtime: "median 2m 41s, 4 of 31" | "none answered yet, 0 of 31"; with no request at all, "No request has been stored." |
| Requests not counted | `interceptable: false`, or an answer with no `request_id` | one prose row with the count | row omitted at zero |
| Cost per day | `cost.updated` deltas of `total_cost_usd`, clamped at zero | `$x.xx` per local day; bar against the highest day shown, named in the row | "no cost reported", never `$0.00`, no bar |
| Tokens per day | `cost.updated` deltas of the four token fields | tokens per ended local day | the design's "No data yet" sentence |
| Cost in money | only a runtime-reported `total_cost_usd` | dollars | there is no price table; tokens are never converted |
| Coverage | each registered adapter's `cost_reporting` level and note | one prose row naming who reports money and who does not | always drawn |
| Events kept | history retention | "events are kept N days" when N is under the window | omitted otherwise |
| Cost this week (chip) | sum of 7 days of `cost_per_day` | "$18.40" | "none reported", no sparkline |
| Average cycle time (chip) | `task_transitions`: first `in_progress` to first `done`, window by the `done` row | "3.3h", `title` names mean, count and window | "none yet" |
| Chip sparklines | a ring of the Board's own last 12 reads, per window | 60x24 line; `title` "last N reads this window" | no line under two samples |

No figure above has a denominator that is not stored: shares are over rows counted in the same
query, the criteria fraction is over criteria a person wrote, and the cost bars are against the
highest day shown and say so. Nothing is drawn over work in flight.

## The two commands (the subject of the review)

Both live in `crates/tervin-app/src/insights.rs`, are registered in `lib.rs`, wrapped in
`ui/src/lib/api.ts`, and gain their `invoke()` caller in the commit that registers them.

- **`verdict_recent(limit)`** returns the newest verdicts in the open project, newest first,
  bounded (default 10, ceiling 50, each with its reason in a comment). Each row: verdict, note
  presence (not the note text), Task title and key, Role name or null, the verdict's Thread (the
  `thread_id` of the newest sealed Run for that Task started before the verdict, not
  `tasks.thread_id`, which a Send back clears), that Thread's runtime display name or null, the
  newest `TestSummary` of that Thread's Blocks or null, the count of that Task's ledger rows with
  gate `observed`, and `created_at`.
- **`insights_series({ day_starts })`** takes the window's own local-midnight instants (ISO, at
  most 31, oldest first, plus the instant "now") and returns `{ coverage, events_kept_days,
  cost_per_day, tokens_per_day, approval_wait, verdict_outcomes, cycle_time }`. Each member is
  `{ ok: rows, population }` or `{ failed: reason }`, so one failed read is reported in its panel
  and does not fail the call. Boundaries come from the window because the host does not know the
  window's zone and one offset is wrong across a daylight-saving change.

New read-only queries, each with a unit test in its own crate against a real in-memory store:
`tervin_work::Store::verdicts_recent(project_root, limit)`, `verdicts_since`, `gate_waits_since`,
`cycle_spans_since` in `crates/tervin-work/src/store.rs`; `block_engine::Store::cost_snapshots_since(ts)`
and `permission_events_since(ts)` in `crates/block-engine/src/store.rs`, both through the existing
`events_kind` and `events_ts` indexes.

## Open questions

Each is a `[BLOCKED: owner]` task in tasks.md with the default this plan builds.

- **Q1** Insights before the review: draw it early from the ledger alone (Runs by outcome, gates
  enforced against observed, over the rows `ledger_recent` reads), which the design does not
  draw? Default: no. Insights stays in `UNBUILT` until `insights_series` passes review.
- **Q2** Approval wait grouped by deadline kind needs a `deadline_kind` field on
  `permission.requested`, an event-vocabulary change in `tervin-core` and every adapter. Default:
  group by runtime, which is stored, and add no field.
- **Q3** New Glow composites `Section`, a design row and `ProportionBar` (FR-005) for pixel parity
  with D:276-303? Default: none; compose from `Panel`, `Table`, `Chart`. Pixel parity is spec 016's.
- **Q4** The "Blocked" chip (spec decision 1): the design counts Threads waiting on you, the
  product counts cards in `blocked`. Default: keep the product's count; the waiting count is
  already on the rail, the bell and Overview.
- **Q5** A click on a Thread row: Terminal (spec) or Agents (where a Thread is opened today)?
  Default: select the Thread and switch to Agents.
- **Q6** Cycle time (spec decision 2): does a Send back restart the clock? Default: no, one span
  from the first `in_progress` to the first `done`.

## Project Structure

### Documentation (this feature)

```text
specs/011-overview-insights/
├── spec.md
├── plan.md          # This file
├── research.md      # What the code says now
├── review-gate.md   # T019: the plan section the adversarial review reads
└── tasks.md
```

### Source Code (repository root)

```text
ui/src/surfaces/overview/
├── OverviewSurface.tsx        # NEW: root `data-testid="overview-surface"`
├── useOverview.ts             # NEW: every string; exports its pure derivations
├── useoverview.test.ts        # NEW: the derivations as claims
└── overview.dom.test.tsx      # NEW: the surface mounted over a mocked IPC

ui/src/surfaces/insights/
├── InsightsSurface.tsx        # NEW (after review): root `data-testid="insights-surface"`
├── useInsights.ts             # NEW
├── useinsights.test.ts        # NEW
└── insights.dom.test.tsx      # NEW

ui/src/App.tsx                          # edit: two lazy imports, two cases in the switch
ui/src/components/UnbuiltSurface.tsx    # edit, then delete with the last entry
ui/src/components/empty.dom.test.tsx    # edit: sites, UNBUILT set, prose count, census
ui/src/app.codesplit.test.ts            # edit: LAZY_MARKERS gains two, STATIC loses one
ui/src/surfaces/board/useBoard.ts       # edit: sample ring; chips 4 and 5; absences leave
ui/src/surfaces/board/BoardSurface.tsx  # edit: pass `series`, draw two more chips
ui/src/lib/api.ts                       # edit (after review): two wrappers and their types
ui/src/lib/threadrow.ts                 # NEW (T037): the row derivation Agents and Overview share

crates/tervin-app/src/insights.rs       # NEW (after review): both commands
crates/tervin-app/src/lib.rs            # edit (after review): `mod insights`, two handler entries
crates/tervin-app/tests/verdict_recent.rs   # NEW
crates/tervin-app/tests/insights_series.rs  # NEW
crates/tervin-work/src/store.rs         # edit (after review): four read-only queries
crates/block-engine/src/store.rs        # edit (after review): two read-only queries

CLAUDE.md, README.md, docs/ARCHITECTURE.md, docs/COMPONENTS.md,
docs/PERFORMANCE.md, docs/superpowers/TODO.md   # edits, each in the commit its test binds
```

**Structure Decision**: one folder per surface, as phase 2c set. The commands get a module of
their own because they read two stores (the board's and the workspace's), `work.rs` is the
board's, and `commands.rs` is being edited by others today. `docs.cratemap.test.ts` then requires
`docs/ARCHITECTURE.md` to name `insights.rs` in the same commit.

## What is atomic

Three commits cannot be split, each bound by the tests named:

1. **Overview leaves `UNBUILT`** (T014): `App.tsx`, `UnbuiltSurface.tsx`, `empty.dom.test.tsx`,
   `app.codesplit.test.ts`, `CLAUDE.md`, `README.md`, `docs/ARCHITECTURE.md`,
   `docs/superpowers/TODO.md`, `ui/src/lib/keymap.ts`'s comment. Bound by
   `names_only_surfaces_the_one_list_has_and_none_that_the_app_renders_a_component_for`,
   `counts_the_surfaces_it_draws_an_absence_for`, the empty-state census and the code-split census.
2. **A command and its caller** (T023, T031): `insights.rs`, `lib.rs`, `api.ts`, the hook that
   calls it and `docs/ARCHITECTURE.md`. Bound by `every_registered_command_has_something_that_calls_it`
   and `docs.cratemap.test.ts`.
3. **Insights leaves `UNBUILT` and the file goes** (T033): the same set as 1, plus the deletion
   and `STATIC`'s entry. Bound by the same tests.

## Complexity Tracking

No violations to justify.
