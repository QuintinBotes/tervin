# Feature Specification: Overview, Insights and stat chips

**Feature Branch**: `011-overview-insights` | **Created**: 2026-11-03 | **Status**: Draft, corrected 2026-11-16 for spec 048 and after review round 1
**Input**: v3 spec phase 5 (`docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md:204,210,280`);
parity findings 5 and 7 (`docs/research/2026-09-19-design-parity.md:395,432`); `TODO.md:321-323`;
design `Tervin.dc.html` at `7525980` (D:1263, D:1268, D:1288-1301, D:1356-1368, D:757-762).

## Corrections after spec 048 (2026-11-16)

This specification was written against the Glow design. The shadcn redesign (spec 048) made
parts of it false; [plan.md](plan.md) of 2026-11-16 has the evidence and is what is built. Read
the rest of this file with these corrections, which win over the text below them.

1. **Overview is removed** (048 brief and decision 4), and User Story 3 is obsolete. Each of its
   sections is drawn elsewhere (plan.md, the table under "What the redesign already decided");
   Recent verdicts is drawn nowhere and is owner question T005. FR-002 (`verdict_recent`) is
   not built by this spec.
2. **Insights is Usage**, the surface id `usage`, under More, hidden until it is built (048
   decision 2; owner, 2026-11-15). Every "Insights" below means Usage. There are eight surfaces,
   not twelve, and the success criterion is eight of eight built (SC-002), with `UNBUILT` and
   `hidden` both gone.
3. **The design authority is gone for this surface.** The Glow artboard (D:276-303,
   D:1356-1368) was replaced by the 048 design pack, which has no Usage screen. The panel
   renderer, the 120x6 bars, the gradient fill and the "Day N" rows are not requirements.
   Usage is composed from `ui/src/components/ui` and `ui/src/design/tervin` on theme tokens.
4. **The Board's stat strip is gone**, so User Story 4 and FR-006 to FR-009 are obsolete, and
   decision 1 below (the "Blocked" chip) has no subject.
5. **The Glow vocabulary is deleted**, so FR-005 (`Section`, `Row`, `ProportionBar`, the
   `threadRow` lift) is obsolete. FR-010 was done and its file is deleted with Usage's entry.
6. **FR-004's surface folders**: `ui/src/surfaces/usage/` alone; no `overview/`.
7. **FR-001 narrows**: `insights_series` carries cost and tokens per day, verdict outcomes and
   approval wait. Cycle time is not computed by default (owner question T006); approval wait is
   grouped by the stored runtime, not by deadline kind (T004). It still needs a written plan and
   a review before code (FR-003), which `review-gate.md` is.
8. **What Usage draws before that command** is new and is not in the stories below: this
   window's agents with the tokens and money each runtime reported, per-turn token counts the
   window kept, and the gate column of the newest runs in the ledger, with a stated list of what
   it cannot show yet (plan.md, "What Usage draws without a new command").
9. **After review round 1 (2026-11-16), FR-001 narrows again**, and this item wins over item 7
   and everything below it. `insights_series` carries two figures, both from the board and both
   for the open project over the last 30 local days: verdict outcomes, counted as stored
   decisions, and how long board gates waited, as a median over answered gates with every
   exclusion counted (`review-gate.md`). It takes one instant, the window's start, and no
   `days` or `utc_offset_minutes`. **Not computed**: cost and tokens per day, because no stored
   usage report says whether its counts are a running total or one turn's; and approval wait
   from Thread events, because no stored answer carries its request's id. So User Story 1's
   scenarios 2 and 3 (the ACP and hook rows), User Story 2 entire, FR-001's `coverage`,
   `cost_per_day`, `tokens_per_day` and `approval_wait`, the Cost per day, Approval wait and
   Tokens per day rows of the Design authority table, SC-003's money clause and FR-011's events
   are not built by this spec. Usage says why on its face (plan.md, "What Usage says it cannot
   show"), and `review-gate.md`'s follow-up notes say what would bring each back. The command
   lives in `work.rs`, as FR-001 first said, and not in a new module.

## Context

1. Overview and Insights are the two surfaces the tree has not written. `UNBUILT` in
   `ui/src/components/UnbuiltSurface.tsx:54-57` holds them, `App.tsx:1228` mounts the absence
   unconditionally, `empty.dom.test.tsx:546-556` records the site and `:2378` the sentence,
   `app.codesplit.test.ts:93-100` keeps the component in the entry chunk, and `CLAUDE.md:328-331`
   and `README.md:71` say "Two are not built yet" and "ten are built". `UnbuiltSurface.tsx:47`
   still reads "The three"; `:4` was fixed in `bc99974`.
2. No IPC serves either surface. `insights_series`, `verdict_recent` and any cycle-time query are
   absent from `crates`, `ui/src` (grep, 0 hits); `ui/src/lib/ipc.registered.test.ts:136-152`
   lists today's unwired commands and none of these is among them. Phase 3 emits no events and
   every surface reads on demand (`docs/ARCHITECTURE.md:2685`).
3. Verdicts: `verdicts` table (`crates/tervin-work/src/store.rs:911-920`: id, task_id, verdict,
   note, actor_kind, actor_name, created_at), kept outside the Ledger by ruling AF (`:909-910`).
   `Verdict` is `approve | send_back | reject` (`ui/src/lib/api.ts:4597`; `model.rs:258`), so the
   three outcomes are exhaustive. The only reader is per Task, `Store::verdicts(task_id)`
   (`store.rs:2539`), used by `crates/tervin-app/src/work.rs:3731` to carry a Send back note.
4. Gates: `gate_requests` (`store.rs:926-943`: kind, task_id, deadline_kind, requested_at,
   answered_at), board gates only; the rules engine's approval map is in memory (R12, `:923-925`), and
   the two production writers of `gate_requests` both write `NothingWaiting` (`store.rs:2008`, `:3350`).
   The agent permission requests the design's two rows describe are persisted as events:
   `permission.requested { request_id, interceptable }` and `permission.granted/denied { request_id? }`
   (`crates/tervin-core/src/events.rs:475-502`) go into `block-engine`'s `events` table with every
   Thread event (`crates/tervin-app/src/commands.rs:4784`).
   `DeadlineKind` has three members, `NothingWaiting`, `AgentWaits`, `FailsOpen`
   (`crates/tervin-work/src/model.rs:418-437`); the design draws two (D:1359-1360). The Claude hook
   holds `HOLD_BUDGET = HOOK_TIMEOUT_SECS * 1000 - 1500` ms with `HOOK_TIMEOUT_SECS = 5`
   (`crates/agent-runtime/src/claude/hooks.rs:55,75-76`), which is the design's "about 3.5s".
5. Cost and tokens: `cost.updated` carries a `CostSnapshot` (`crates/tervin-core/src/events.rs:218-236,512`)
   that is a per-Thread cumulative total, set from Claude's `result` message
   (`crates/agent-runtime/src/claude/normalize.rs:1313-1327`). Every event is persisted in
   `block-engine`'s `events` table with `thread_id`, `ts`, `kind`, `runtime_id`, `payload`
   (`crates/block-engine/src/store.rs:352-362`, insert at `:1283-1285`), so a day series is one SQL
   over `kind = 'cost.updated'`. The window already turns totals into clamped deltas
   (`ui/src/lib/store.ts:4484-4503`) and sums the four token fields (`:4446-4457`); the host query
   uses the same two rules. Coverage is declared per adapter: Claude `Supported`
   (`claude/mod.rs:263`), Codex `Partial` "tokens, never money" (`codex/runtime.rs:243`), local
   `partial` (`local/mod.rs:417`), ACP `unsupported` (`acp/mod.rs:235`); `codex/normalize.rs:188`
   and `local/mod.rs:1204` write `total_cost_usd: None`. No Muse adapter exists (spec 003).
6. Cycle time: `task_transitions` (`store.rs:864-875`: task_id, from_status, to_status, at) records
   every move; `Store::transitions(task_id)` (`:2106`) is per Task and has no caller on the Board
   (`ui/src/surfaces/board/useBoard.ts:271-276` says so). `TaskStatus` is `status.rs:31-54`.
7. The Board draws three of the design's five chips and lists the other two as absences
   (`useBoard.ts:264-276,293-299,846-856`; `BoardSurface.tsx:425-452,503-525`), pinned by
   `board.dom.test.tsx:182-194` and `useboard.test.ts:217-233`; `useboard.test.ts:276-284` pins
   the Blocked chip to `status === "blocked"` cards. `StatChip` takes `series`, `live` and a tone
   (`ui/src/design/glow/StatChip.tsx:50-72`); no caller passes a series.
8. Knowledge: `IndexStatus { files, directories, truncated, duration_ms }` via `pathIndexStatus`
   (`api.ts:4020-4026,4054`); `BackgroundTask` of kind `project_index` has `started_at`,
   `ended_at`, and `TaskProgress { done, unit }` with no total (`api.ts:4201-4240`,
   `CLAUDE.md` "A task's progress is a count with no denominator"); nothing in the tree embeds
   anything (spec 014 owns that).
9. Thread rows: `waitingOnYou` and `threadsNeedingUser` (`ui/src/lib/store.ts:8051-8063`),
   `deckGroup` (`ui/src/lib/threadstate.ts:237`), `observedCost` and `spanOf`
   (`ui/src/surfaces/agents/useAgents.ts:148,175`), the `· observed` suffix (`:550`),
   `deadlineFor` (`ui/src/lib/deadline.ts:60`), per-Thread `costPoints` bounded at
   `COST_SERIES_POINTS = 60` (`store.ts:2293,4430`). The Agents inbox counts decisions, not
   Threads, and says so (`AgentsSurface.tsx:75-83`); its empty sentence is "Nothing is waiting on
   you." (`:90`). A Thread's Role arrives with spec 005 FR-001 (`ThreadView.role`); the Run row's
   Role with 005 FR-004; today `RunTrace.tsx:26` says "Role was not recorded".
10. Gradient at rest: `.glow-bar-fill` is one of three selectors allowed the gradient idle
    (`ui/src/design/live.ts:99-103`; `glow.css:1264-1269`), and `chrome.test.ts:531` pins the list
    at three. `Bar` is the criteria meter with a denominator (`Bar.tsx:2-23`); `Chart` draws the
    "No data yet" sentence for an empty series (`Chart.tsx:19,80-88`). No Section, Row or
    proportion-bar composite exists in `ui/src/design/glow/` (listing; design-components §4).

## Design authority

The panel renderer is D:276-303: a 22px title and 13px blurb (D:278-279), sections at
`max-width:1120px`, radius 12, padding `14px 16px` with a mono 10.5px uppercase title, an optional
count chip and an optional 28px action (D:281-282), the 13px muted empty sentence (D:283), and rows
at radius 10, padding `10px 12px`, with icon, tag, main 13px, sub 11.5px, note, 120x6 bar, 80x24
spark, mono meta, pill and buttons in that order (D:286-298). A share bar names its denominator in
its row's meta (controller ruling 5). Defaults: D:1277 (row), D:1472
(section). `threadRow` is D:1278-1286. Blurbs: Overview "The fleet at a glance. Every number here
was observed." (D:1263); Insights "Observed metrics only. No forecasts." (D:1268).

| Slot | Design | What the slot shows, and when empty |
|---|---|---|
| Overview › Waiting on you | D:1289: amber title and tint, count chip = Threads waiting (D:646), `threadRow` rows, empty "Nothing is waiting on you." | Threads with `deckGroup(state) === "waiting"` in this window (`waitingOnYou`). A Thread with more than one open request says "N decisions waiting" in its sub. Empty: the design's sentence, verbatim with `AgentsSurface.tsx:90`. |
| Overview › Running now | D:1290: cyan title, rows = running Threads, empty "Nothing running. Write a spec on the Specs surface, then add a Task to the Board." | `deckGroup(state) === "working"` in this window; liveness is this window's only (`useVerdict.ts:143`), said in the section title's `title`. Empty: the design's sentence, with `Empty`'s route to Specs. |
| Overview › Recent verdicts | D:1291-1295: tag Approved/Sent back/Rejected in green/amber/red, main = Task title, sub "<role> on <runtime>, N passed, M failed" or "gate was observed not approved", meta relative time | From `verdict_recent` (FR-002). Sub = "<Role name or 'no role'> on <runtime display name or 'runtime not recorded'>", then ", tests observed: N passed, M failed" only from a `TestSummary` on a Block of the verdict's Thread (FR-002; spec 013's rule), else ", no test run observed"; ", gate was observed not approved" when the row's `observed_gates > 0`. Meta: relative, absolute in `title`. Design gap, no `empty`: "No verdict has been given in this project yet." with the route to Review. |
| Overview › Knowledge | D:1296-1301: Files indexed, Last indexed, Embeddings model, Indexing "Counting up, no total known yet" | Row 1: `IndexStatus.files`, with "walk capped" in the sub when `truncated`. Row 2: `ended_at` of the newest finished `project_index` task, else "no walk has finished since this launch". Row 3: meta "none", sub "Tervin indexes paths, not content." until spec 014 lands an embedder. Row 4: while a `project_index` task runs, meta `{done} {unit}` and the design's sub verbatim; otherwise meta "not running", sub "last walk took {duration_ms} ms". |
| Insights › Cost per day, where reported | D:1357: five "Day N" rows, bar `var(--grad)`, meta `$x.xx` | One row per local calendar day of the last five, the design's count, newest last, today labelled "Today, so far". Bar = that day's cost over the highest day shown; the first prose row names it: "Bars are against the highest day shown, $X. Counted over runtimes that report money: <names>; <names> report none." A day with no money reported draws no bar and meta "no cost reported", never `$0.00`. |
| Insights › Approval wait by deadline kind | D:1358-1361: amber title, two rows with amber and red bars, meta "median 2m 41s" | Three rows, one per `DeadlineKind`: "Spec and Plan gates, nothing waits" (grey) from `gate_requests`; "ACP agent, waits indefinitely" (amber) and "Claude Code hook, about {HOLD_BUDGET}s then fails open" (red; the figure is the constant formatted by the host, and "then fails open" reads "then is denied" once spec 029 sets `onFailure: block`) from `permission.requested` events with `interceptable: true` paired by `request_id` to their `permission.granted/denied`, the Claude hook adapter's being the hook row and every other runtime's the waits row. Bar = that row's share of all requests in the window; meta = "median 2m 41s, 4 of 31" (median of answer `ts` less request `ts` over answered ones, then the row's requests of the window's), or "none answered yet, 0 of 31". A prose row names what is left out: "Requests Tervin could only observe, and answers that carry no request id, are not counted: N." |
| Insights › Verdict outcomes | D:1362-1366: Approved/Sent back/Rejected, green/amber/red bars, meta counts | Exhaustive, so bar = share of all verdicts in the window and meta = the count and its denominator, "16 of 25". Design gap, no `empty`: "No verdict has been given yet." |
| Insights › Tokens per day | D:1367: `empty: true`, "No data yet. This series starts once a runtime reports tokens for a full day." | One row per full day (a local day that has ended) with at least one `cost.updated` carrying a token field; meta = tokens, bar against the highest day, sub = the runtimes counted. Empty: the design's sentence verbatim. |
| Board stat strip | D:116-124 geometry; D:757-762 the five chips; D:764 a 12-point sparkline each | Chips 4 and 5 drawn in their slots (FR-006, FR-007); the two absence rows leave `useBoard.ts`. Sparklines from a per-window ring of samples (FR-008), absent below two samples. |

Design-file defects to report upward, not copied: no `empty` on Recent verdicts (D:1291) or
Verdict outcomes (D:1362); two of three deadline kinds (D:1358); five fixed "Day N" labels (D:1357).

## User Scenarios & Testing

### User Story 1 - Insights: verdict outcomes and approval wait (Priority: P1)

The two panels whose source exists today. **Independent Test**:
`crates/tervin-app/tests/insights_series.rs` opens `Store::open_in_memory()` (`store.rs:569`),
files Tasks, gates and verdicts with known timestamps, appends `permission.*` events to a `block_engine::Store` in memory, and asserts the series equal hand-computed
figures; `ui/src/surfaces/insights/insights.dom.test.tsx` draws them.

1. **Given** 16 approve, 7 send_back and 2 reject verdicts in the window, **When** Insights opens,
   **Then** the three bars are 64%, 28%, 8% with meta "16 of 25", "7 of 25", "2 of 25", and the section's `title` names
   "25 verdicts in the last 30 days".
2. **Given** four ACP `permission.requested` events answered by `permission.granted/denied` with the
   same `request_id` after 1m, 2m, 3m 22s and 4m, one unanswered, and no other request, **Then** the
   waits row's meta is "median 2m 41s, 5 of 5" and its bar is full.
3. **Given** no request from the Claude hook adapter, **Then** the hook row is still drawn with "none
   answered yet, 0 of 5" and a 0% bar, because the set of kinds is the enum and not the data; a
   `permission.requested` with `interceptable: false` is in no row and in the prose row's count.
4. **Given** an empty board, **Then** Verdict outcomes draws "No verdict has been given yet." and
   no bar anywhere on the surface draws a percentage of nothing.

### User Story 2 - Tokens and cost per day, partial and saying so (Priority: P2)

**Independent Test**: the same host test stores `cost.updated` events for two Threads, one Claude
with `total_cost_usd` rising 0.5, 1.2, 1.2 and one Codex with tokens only, across two local days.

1. **Given** those events, **Then** cost per day is $1.20 on the first day (deltas, not the
   last total), nothing on the second, and the Codex Thread adds tokens to Tokens per day and
   nothing to cost; the prose row names Claude as reporting money and Codex as not.
2. **Given** a day whose only events are from runtimes with no `total_cost_usd`, **Then** that
   day's row has no bar and meta "no cost reported".
3. **Given** a snapshot whose total is lower than the previous one on the same Thread, **Then**
   the delta is clamped at zero (`store.ts:4480-4483`'s reason), never negative.
4. **Given** events only from today, **Then** Tokens per day draws the design's empty sentence.
5. **Given** the gradient bar on Cost per day, **Then** `chrome.test.ts`
   `a_gradient_a_glow_or_a_blur_appears_only_under_a_live_state_selector` stays green because the
   fill wears `.glow-bar-fill` (live.ts:99-103) and the three other panels' fills are flat tones.

### User Story 3 - Overview (Priority: P2) [OBSOLETE: Overview removed by spec 048]

**Independent Test**: `ui/src/surfaces/overview/overview.dom.test.tsx` seeds the workspace store
with one waiting, one working and one finished Thread and mocks `verdict_recent`,
`pathIndexStatus` and `tasksList`.

1. **Given** one waiting Thread with two open requests, **Then** Waiting on you's chip reads 1,
   the row's sub says "2 decisions waiting", and the pill carries `· observed` when the gate is
   not enforceable.
2. **Given** a verdict whose Task has no Thread, **Then** the sub reads "no role on runtime not
   recorded, no test run observed" and claims no count.
3. **Given** `IndexStatus.truncated`, **Then** Files indexed carries "walk capped" in its sub.
4. **Given** no Thread in this window, **Then** both top sections draw their design sentences
   and the Knowledge rows still draw observed values.
5. **Given** a click on a Thread row, **Then** the Thread is selected and the Terminal opens
   (D:1280 `_open`, D:614-618).

### User Story 4 - Stat chips (Priority: P3) [OBSOLETE: the stat strip left with Glow in spec 048]

**Independent Test**: `useboard.test.ts` and `board.dom.test.tsx` assert five chips and no absence
row for cost or cycle time; `insights_series.rs` asserts the cycle-time figure.

1. **Given** three Tasks moved `in_progress` then `done` in the last seven days after 2h, 3h and
   5h, **Then** Average cycle time reads "3.3h" and its `title` reads "mean of 3 Tasks moved from
   in progress to done in the last 7 days".
2. **Given** no Task done in the window, **Then** the chip reads "none yet" in the muted tone.
3. **Given** no runtime reported money this week, **Then** Cost this week reads "none reported"
   with no sparkline; **Given** Claude reported $18.40 over the week, **Then** "$18.40".
4. **Given** one board read, **Then** no sparkline is drawn; **Given** two or more, **Then** each
   chip's 60x24 sparkline draws the ring and its `title` names "last N reads this window".

## Requirements

- **FR-001**: `insights_series` IPC (`crates/tervin-app/src/work.rs`, registered in `lib.rs`'s
  `generate_handler!`, wrapped in `api.ts` as `insightsSeries(opts)`) takes `{ days: 7 | 30,
  utc_offset_minutes }` and returns `{ window, coverage, cost_per_day[], tokens_per_day[],
  approval_wait[], verdict_outcomes[], cycle_time }`, each series carrying its `population`
  sentence and `denominator`. Days are the window's local calendar days (the offset the window
  passes). Cost and tokens read `block-engine`'s `events` table (`kind = 'cost.updated'`) ordered
  by rowid per Thread, delta-clamped. `coverage` lists each registered adapter's `cost_reporting`
  level and note. Approval wait reads the same `events` table for `permission.requested` and
  `permission.granted/denied` paired by `request_id`, and `tervin-work` for the nothing-waiting row;
  board gates and verdicts are read through two new scoped queries,
  `Store::gate_requests_since(project_root, since)` and `Store::verdicts_since(project_root,
  since)`; cycle time reads `task_transitions` per Task (first `to_status = in_progress` to first
  `to_status = done`, window by the `done` row) and returns `{ mean_hours, tasks }`.
- **FR-002**: `verdict_recent(limit)` IPC returns the newest verdicts across the project joined to
  `tasks` (title, role_id), the Role name (`Store::role`, `store.rs:2197`), the verdict's Thread, which
  is the `thread_id` of the newest sealed Run with that `task_id` started before the verdict's
  `created_at` (`api.ts:1580,1592`) and not `tasks.thread_id`, which a Send back clears and a relaunch
  overwrites (`crates/tervin-work/src/store.rs:2385-2389`, `:1755`), that Thread's
  `agent.display_name` (`StoredThread`, `api.ts:2448-2452`), `tests: TestSummary | null` from the
  newest Block of that Thread with `tests` set (`api.ts:65`), and `observed_gates`: the count of
  Ledger rows for that `task_id` with `gate = "observed"` (`api.ts:1553-1561,1592`).
- **FR-003**: Both IPCs are additions to the command surface: a written plan and an adversarial
  Codex review before code (`CLAUDE.md`, Constitution IV); each gains an `invoke()` caller in the
  same commit (`ipc.registered.test.ts`).
- **FR-004**: `ui/src/surfaces/overview/` (`OverviewSurface.tsx`, `useOverview.ts`) and
  `ui/src/surfaces/insights/` are added, lazy under the `Suspense` boundary (`App.tsx:170-191`
  pattern). `UNBUILT` loses both entries, `UnbuiltSurface.tsx` is deleted with its site in
  `empty.dom.test.tsx:546-556`, its test at `:2378`, its row in `app.codesplit.test.ts:93-100`
  and its mount at `App.tsx:1228`, in one commit, because `empty.dom.test.tsx` and
  `app.codesplit.test.ts` bind the pairs. `CLAUDE.md:328-331` and `README.md:71` are rewritten to
  say twelve are built, and the other sentences that name the component go in the same commit:
  `CLAUDE.md:296` (the Suspense invariant's exceptions), `CLAUDE.md:317-333` ("Three files write
  surface ids a second time" becomes two) and `docs/ARCHITECTURE.md:2010`; `docs.claudemd.test.ts:261` and `docs.readme.test.ts:141-150` read the
  count word twelve (`README.md:62`), which does not change. Every string lives in the surface's
  hook (`CLAUDE.md`, "the hook every string on it is decided in").
- **FR-005**: `ui/src/design/glow/` gains `Section` (D:280-283: title, tone, count, action,
  empty) and `Row` (D:286-298: every part optional, an absent part draws no element) and
  `ProportionBar` (D:294: 120x6, `fraction`, `tone: "gradient" | "amber" | "red" | "green" |
  "grey"`, the gradient fill wearing `.glow-bar-fill`), each with a dom test per drawn state
  (`docs/COMPONENTS.md` entries added). Spec 005 FR-010 reads them. `threadRow` is lifted to
  `ui/src/lib/threadrow.ts` and `useAgents.ts` reads it in the same commit, so one derivation
  serves Agents and Overview: icon = `ThreadView.role` glyph (spec 005) or none; tag = the short
  tag the graph derives from `runtime_id` with no table (`tagFor`, `useFleet.ts:62-66`, lifted
  beside `threadrow.ts` so both read one function; D:1280 draws `CC`); sub = the newest
  event's `summary`, or for a waiting row the request's action and risk, else "no action observed
  yet"; note = `deadlineFor`; spark = `costPoints[id]` when two or more points; meta = `spanOf` and
  `observedCost` with "not recorded" and "not reported"; pill = the group word, `· observed` kept;
  a waiting row's border is `rgba(245,184,96,.28)` with `--sham` (D:1285), a live state.
- **FR-006**: "Cost this week, where reported" chip: value = `insights_series.cost_per_day`
  summed over 7 days, "none reported" when every day is unreported; violet, never live.
- **FR-007**: "Average cycle time" chip: `cycle_time.mean_hours` as "N.Nh", "none yet" when
  `tasks = 0`; neutral tone; `title` names the mean, the count and the window.
- **FR-008**: `useBoard` keeps a ring of the last 12 reads of the three live counts, each
  sample on a board read or Thread change (D:764 samples on `tick`), passes it as `series` when it
  holds two or more, and the chip's `title` names the window. The "Blocked" chip takes D:760's
  value, Threads waiting on you, live when above zero, with `title` "Threads waiting on you in
  this window"; the `status === "blocked"` card count moves to the column head's count chip, and
  `useboard.test.ts:276-284` is rewritten to the new claim.
- **FR-009**: Absence rows "Cost this week", "Average cycle time" and "The stat chips'
  sparklines" leave `useBoard.ts:264-300`; `board.dom.test.tsx:186-187` and
  `useboard.test.ts:229-230` move with them.
- **FR-010**: `UnbuiltSurface.tsx:47` reads "The two" in this spec's first commit; spec 016 hands
  this line here (`specs/016-design-parity/spec.md:12`).
- **FR-011**: `docs/PERFORMANCE.md` gains a row for `insights_series` at 10,000 and 100,000
  stored events, measured against the real app (`TODO.md:385`).
- **Key Entities**: `InsightsSeries` (window, coverage, five series); `SeriesRow` (label, value,
  fraction, denominator, meta); `VerdictRow` (verdict, task_title, role_name, runtime_name,
  tests, observed_gates, created_at); `ThreadRow` (the D:1278-1286 parts); `StatSample` ring.

## Success Criteria

- **SC-001**: No share bar on Overview, Insights or the Board draws a percentage whose denominator
  is not named in the same row's meta (ruling 5); Cost per day's bars are against the highest day
  shown, which is that row's own meta and is also named in the prose row.
- **SC-002** (048: read "eight of eight", and `hidden` gone as well): Twelve of twelve surfaces built; `UnbuiltSurface.tsx` gone; `CLAUDE.md`, `README.md`,
  `empty.dom.test.tsx` and `app.codesplit.test.ts` agree in one commit, and no sentence in the
  tree still says a surface is unbuilt (`rtk grep -rn "not built in this tree yet" ui/src CLAUDE.md
  README.md` names only the Settings sections and Review tabs other specs own).
- **SC-003**: Every figure on both surfaces traces to a stored row or a declared capability; a
  runtime with `total_cost_usd: None` contributes to no dollar figure and is named as excluded.
- **SC-004**: The host test in `insights_series.rs` reproduces every number in the design's
  Verdict outcomes rows from seeded data, and the dom tests draw every empty sentence verbatim.
- **SC-005**: `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`,
  `pnpm lint`, `pnpm typecheck` green; `cargo fmt` and `cargo clippy` clean.

## Assumptions

- The design's five "Day N" labels are sample data and its five rows are the count: five local
  days with real dates is the reading. The series covers seven, which the Cost this week chip sums,
  and 30 days is the one other window, for verdicts and gates (chosen so a quiet week still draws
  something; the `title` names it).
- "Average" on the chip is the arithmetic mean, because that is the label's word; the median is
  not drawn.
- Verdict rows carry a Role only after spec 005 lands; before that the sub says "no role".
- Codex is drawn observed for cost until spec 027; Muse has no row until spec 003.
- The v3 spec's "configurable stat chips" (`TODO.md:323`) is not built: the design draws five
  fixed chips and no configuration (D:757-762).
- `insights_series` is one IPC rather than five so the window makes one round trip; the series
  are independent members and a failed one is reported in place rather than failing the call.

## Changes outside this repository

The owner's Claude Design file, reported rather than copied: Recent verdicts (D:1291) and Verdict
outcomes (D:1362) have no `empty`; Approval wait draws two of three deadline kinds (D:1358); Cost
per day's five rows carry fixed "Day N" labels (D:1357).

## Decisions for the owner

1. "Blocked" chip (FR-008): the design's value is Threads waiting on you (D:760), the product's is
   cards in `blocked`. This spec takes the design's and names the unit in the `title`; the card
   count moves to the column head. [NEEDS CLARIFICATION: keep the card count as a sixth chip
   instead, which the design does not draw?]
2. Cycle time counts `in_progress` to `done` only; a Task that went `in_review` and back twice is
   one span from its first start to its first finish. Say if a Send back should restart the clock.
