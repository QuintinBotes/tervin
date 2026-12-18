# Research: Overview, Insights and stat chips

Read on `v3-p4-models`, 2026-11-14, with about 110 uncommitted paths in the working tree. Line
numbers are as read that day; a builder re-reads by symbol before editing. Nothing here was run:
no test, no build. Every claim below is a reading of source.

## R1. What changed since the spec was written (2026-11-03)

| Spec says | Tree says now | Effect on the plan |
|---|---|---|
| Two renderings of `SURFACES`, a tab row and a rail (v3 design row 4) | One navigation. `SURFACES` rows carry `primary: boolean` (`ui/src/App.tsx:330-358`); Overview and Insights are `primary: false` and sit under the rail's More disclosure. The tab row is gone (`CLAUDE.md:313-324`). | Neither surface gains a `primary` flag. No rail badge is added for either: Agents already carries the waiting count and a second badge would count the same Threads twice. |
| Board is home (v3 design row 4) | A launch opens on the Terminal (`ui/src/lib/store.ts:180`, `:4661`). | Overview is reached by `mod+6`, the palette or More. Nothing opens on it. |
| `App.tsx:1228` mounts the absence | `App.tsx:1237`, inside `<Suspense fallback={null}>` at `:1205-1238`. | Drift only. |
| `CLAUDE.md:328-331` "Two are not built yet" | `CLAUDE.md:336-341`. `CLAUDE.md:296-299` and `:333` also name the component. `docs/ARCHITECTURE.md:2134-2135` and `:2145` (spec says `:2010`). `README.md:71` is correct. | The atomic tasks name the current lines. |
| `UnbuiltSurface.tsx:47` reads "The three" | Still true. The header at `:4` reads "two of them are built by later phases" and is bound to `UNBUILT.length` by `counts_the_surfaces_it_draws_an_absence_for` (`ui/src/components/empty.dom.test.tsx:2469-2486`). The regex there is `(\w+) of them are built`, which "one of them is built" will not match. | T001 fixes `:47`. T014 rewords the sentence and the regex together when the table drops to one. |
| A Thread's Role "arrives with spec 005" | `ThreadView.role?: { id, name } | null` exists (`ui/src/lib/store.ts:2662`), written by a launch. `roleList` IPC exists (`ui/src/lib/api.ts:4850`). | Overview draws a Role name where the Thread has one, with no dependency on 005. |
| `observedCost`, `spanOf` at `useAgents.ts:148,175` are readable | Both are module-private functions. `useAgents.ts` exports only `AgentRow`, `InboxRow`, `TaskRow`, `agentsHeading`, `useAgents`. | The first Overview rows do not use them. Lifting them to `ui/src/lib/threadrow.ts` (FR-005) is a later task with two readers, as `exports.reachable.test.ts` requires. |
| FR-005 adds glow composites `Section`, `Row`, `ProportionBar` | `Row` is already exported from `ui/src/design/glow/Table.tsx` (`index.ts:42`). `Chart` (`Chart.tsx`) already draws labelled bar rows with the count as text and an empty sentence, and has no caller in `ui/src` outside its test. `Panel`, `Table`, `Pill`, `Chip`, `Empty`, `StatChip`, `Sparkline`, `Bar` exist. | The plan composes from what exists. A new composite named `Row` cannot be added. New composites are an owner decision (T003). |
| Approval wait: "Claude hook adapter's being the hook row and every other runtime's the waits row", hook "about 3.5s then fails open" | Three things moved. (1) Codex now gates over its app-server and emits `permission.requested { interceptable: true }` with no deadline (`crates/agent-runtime/src/codex/app_server.rs:860`). (2) The Claude hook has two budgets: `HOOK_TIMEOUT_SECS = 5` fail-open, and `HELD_HOOK_TIMEOUT_SECS = 60` where the runtime blocks a failed hook (`crates/agent-runtime/src/claude/hooks.rs:56-95`). (3) Claude's `can_use_tool` bridge waits indefinitely (same file, `:72-74`). The stored event carries `request_id`, `action`, `risk`, `interceptable` and no deadline kind (`crates/tervin-core/src/events.rs:484-492`). | A stored `permission.requested` cannot be assigned a deadline kind without guessing from `runtime_id`, and the guess is wrong for Claude twice over. The plan groups by runtime, which is a stored column. Grouping by deadline kind needs a new event field and is an owner decision (T004). |
| US3.5: a click on a Thread row "selects the Thread and the Terminal opens" | The Agents surface's `open` calls `setActiveThread` or `openStoredThread` and shows the timeline on Agents (`ui/src/surfaces/agents/useAgents.ts:428-441`). A Thread Tervin launched has no pane; `revealThreadPane` returns a bool for the ones that do (`store.ts:3721`). | Default: select the Thread and switch to Agents. Owner decision T005. |
| "Codex is drawn observed for cost until spec 027" | 027 landed the gate; cost is unchanged: Codex still reports tokens and `total_cost_usd: None`. | No change to the cost rule. |

## R2. What an Overview can draw today with no new command

Everything below already crosses IPC or is already in the store.

| Section | Source | Notes |
|---|---|---|
| Waiting on you | `waitingOnYou(Object.values(threads))` (`store.ts:8138`), `pendingApprovals` (`store.ts:2364`), `threadStatus` (`ui/src/lib/threadstate.ts:88`), `deadlineFor` (`ui/src/lib/deadline.ts:63`), `ThreadView.role` | This window's Threads only. Same predicate as the bell, the rail badge and the Agents heading. |
| Running now | `deckGroup(state) === "working"` (`threadstate.ts:237`) over the same Threads | This window only; the section says so. |
| Gates open | `gateList()` → `gate_list` (`api.ts:4738`, `crates/tervin-app/src/work.rs:1177`), which reads `open_gates()` (answered ones are not returned) | Kind, Task title, summary, `requested_at`, `deadline_kind`, `thread_live`. |
| Tasks | `taskList()` → `task_list` (`api.ts:4993`), `columnFor` (`ui/src/lib/board.ts:157`) | A count per board column, and the count in no column (the two terminal statuses). Criteria met of criteria written is the one legitimate denominator (`Criterion.met_at`). |
| Recent runs | `ledgerRecent(limit)` → `ledger_recent` (`api.ts:1684`, `crates/tervin-app/src/commands.rs:5592`), `OUTCOME_LABEL`, `GATE_LABEL`, `gateWasEnforceable` | Intent, actor, outcome, gate word. `cost_json` is `None` at every production writer (`ledger.rs:239,298`, `work.rs:3854`, `mcp_server.rs:303,499`), so the ledger gives no cost. |
| Repository | `gitStatus` in the store (`store.ts:2140`) | Branch and changed count, or "not a Git repository". |
| Knowledge | `pathIndexStatus()` → `path_index_status` (`api.ts:4173`), background `tasks` in the store (`store.ts:2274`, `runningTasks` at `:8125`) | Files, `truncated`, `duration_ms`; a running `project_index` task gives `done` and `unit`, no total. |

What it cannot draw: Recent verdicts. `gate_list` returns open gates only, `Store::verdicts(task_id)`
is per Task and has no IPC reader, and nothing lists verdicts across a project. That section needs
`verdict_recent`, a new command.

## R3. What Insights needs that does not exist

- No command returns a series. `insights_series` and `verdict_recent` have zero hits in `crates`
  and `ui/src` beyond the surface id, the icon and the chord.
- Verdicts: `verdicts` table (`crates/tervin-work/src/store.rs:912-921`), index on `task_id` only.
  A project-wide read is a join to `tasks.project_root`. No index on `created_at`; the table is
  one row per human decision, so a scan is acceptable and no index is added (an index is a schema
  change and would take `SCHEMA_VERSION` 6 on the board file, currently 5 at `store.rs:53`).
- Cycle time: `task_transitions` (`store.rs:864-875`), index on `task_id`.
- Board gates: `gate_requests` (`store.rs:926-943`), `requested_at`, `answered_at`.
- Agent permission waits and cost: `block-engine`'s `events` table (`crates/block-engine/src/store.rs:352-378`),
  indexed on `thread_id`, `kind`, `ts`, `runtime_id`. `SCHEMA_VERSION` there is 2 (`:39`). Both
  series are read-only queries over existing columns and indexes. Events are pruned by the history
  retention setting (`historyRetention`, `api.ts:1493`), so a 30-day window can be longer than
  what is kept; the series has to say how far back events go.
- Tokens and money: `cost.updated` carries a cumulative per-Thread `CostSnapshot`. The window's
  delta rule is `withCostPoint` (`ui/src/lib/store.ts:4543-4565`): sum of four token fields, delta
  against the previous snapshot, clamped at zero. Money is `total_cost_usd`, which only the Claude
  adapter fills. There is no price table anywhere in the tree, so tokens are never converted.

No schema change is needed for any figure in the spec. Two commands are new, which is the review.

## R4. Stat chips and Quiet chrome

`appearance.quietChrome` (`store.ts:1035`, default `true` at `:1226`) is read by
`ui/src/shell/TopBar.tsx`, `StatusBar.tsx` and `HealthDot.tsx` only. It governs the two bands. The
Board's stat strip is on a surface and is not a band field, so the chips are drawn with Quiet
chrome on and off, and nothing in this spec adds a field to either band. Insights is then the one
place the cost and token figures the status bar hides by default can be read on request; no
surface in this spec reads the setting.

## R5. Tests that bind what this feature touches

- `ui/src/components/empty.dom.test.tsx`: the site table (`:546-556`), `UNBUILT` set equality and
  order (`:2335-2353`), the mounted sentences (`:2360-2410`), the prose count (`:2469-2486`), and
  the census that asserts set equality with the components on disk.
- `ui/src/app.codesplit.test.ts`: `LAZY_MARKERS` (`:67-76`) needs a `data-testid` per lazy
  surface; `STATIC` (`:92-105`) holds `./components/UnbuiltSurface` with its reason phrase.
- `ui/src/lib/ipc.registered.test.ts`: every command in `generate_handler!`
  (`crates/tervin-app/src/lib.rs:1089`) needs an `invoke()` caller in the same commit.
- `ui/src/lib/exports.reachable.test.ts`: every export in `ui/src/lib` has a reader outside its module.
- `ui/src/lib/docs.cratemap.test.ts`: a new module under `crates/*/src/` is named in `docs/ARCHITECTURE.md`.
- `ui/src/lib/docs.claudemd.test.ts:257-282` and `docs.readme.test.ts:141-150` read the surface
  count word, twelve, which does not move.
- `ui/src/design/chrome.test.ts` (gradient and glow only under a live-state selector) and the scan
  `no_component_outside_the_criteria_meter_renders_a_bar_element` (`docs/INDICATION.md` section 8).
- `ui/src/design/components.test.ts` counts heights, corners and the glow vocabulary; CLAUDE.md
  says "twelve primitives and twelve composites", so a new composite moves a document.

T013, checked by reading on 2026-11-14 before Overview left `UNBUILT`:

- `tests/e2e/visual.e2e.ts` and `tests/e2e/baselines/` (`graphite/`, `paper/`, `well/`,
  `README.md`) hold no baseline of the Overview absence. The one hit under `tests/e2e` is prose:
  the notice in `tests/e2e/screenshots.ts` that lists the built surfaces and names the two it
  omits. It joined T014's file list.
- `.warden/cuj/surfaces.yaml` does not name `unbuilt-overview` or Overview's absence.
  `.warden/requirements.yaml` does not name the testid either, but `REQ-SURFACE-overview` linked
  the two tests that hold an unbuilt surface. It joined T014's file list and now links
  `draws_nothing_at_all_on_a_surface_the_tree_does_have`, as the built surfaces do.
- No test binds `docs/ARCHITECTURE.md`'s "ten are built": a search of `ui/src`, `tests` and
  `scripts` for the sentence finds only the README heading check, which reads the count word
  twelve. The sentence was moved by hand in T014 and nothing would have failed had it not been.
