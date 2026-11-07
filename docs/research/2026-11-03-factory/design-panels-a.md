# Design panels, part A: Overview, Agents, Specs, Review, Runs — verbatim extraction and diff against the tree

Read-only research, 2026-11-03. Every design fact is from
`docs/superpowers/specs/assets/claude-design/Tervin.dc.html` at commit `adfdf4a` (2026-09-20
18:49, "The design file is the one the owner is editing"; `git log --follow` shows two commits,
`8e3f446` then `adfdf4a`). Every tree fact is from the working tree at `f4d0a10`.

## 0. Two facts the controller should know before the tables

**The 2026-09-19 inventory is one design commit stale.** `docs/research/2026-09-19-design-screen-inventory.md`
was written at `60a0070` against `8e3f446`. `git diff 8e3f446 adfdf4a -- Tervin.dc.html` (520+, 54-)
adds three panel sections the inventory does not list: Runs gained **"Checkpoints on run_T1"**
(diff +724) and **"Replay"** (+730), Review gained **"Merge queue"** (+741), and the Review
**Overlap** row was reworded and made clickable (-739/+740). The inventory's "What each surface
holds" paragraphs for Runs and Review are therefore incomplete; this file supersedes them for the
five surfaces it covers.

**The design's "run" is a Thread; the product's Run is a ledger row.** In the design, Runs rows
are `s.threads.map(threadRow)` with `main` rewritten to `"run_" + t.id.toUpperCase()`
(Tervin.dc.html:1337), and "Trace of run_T1" lists that Thread's events. In the product,
`RunsSurface` lists `SealedRun` rows (`ui/src/lib/api.ts:1564-1598`: one command line or one
turn, sealed in a hash chain) and a trace is one sealed row plus its named Block plus its Thread's
events (`api.ts:1622-1630`). This is the single largest vocabulary gap in the five surfaces and
every Runs row mark below depends on which reading a spec adopts.

## 1. The shared component the ten panel surfaces are drawn with

Section wrapper (Tervin.dc.html:280-283): `max-width:1120px; border:1px solid {pn.border};
border-radius:12px; background:{pn.bg}; padding:14px 16px; margin-bottom:12px`. Title: mono
10.5px, letter-spacing .06em, uppercase, colour `{pn.titleColor}`. Count chip when `hasCount`:
height 20px, min-width 20px, padding 0 6px, radius 6, mono 10.5px, colour `titleColor`, border
`pn.border`. Action button when `hasAction`: `margin-left:auto`, height 28px, padding 0 11px,
radius 6, 11.5px weight 500, colour `actColor`, border `actBorder`. Empty text when `empty`:
13px, `var(--mut)`, padding 8px 0.

Section defaults (line 1472): `border "var(--bd)", bg "transparent", hasCount false, count "",
hasAction false, actLabel "", actColor "var(--cy)", actBorder "rgba(34,211,238,.4)", empty false,
emptyText "", rows []`. So a section with no `empty` key has **no empty sentence**; that is a
design gap wherever a list can be empty, and it is noted per section below.

Row (lines 284-299): column gap 8px; each row `display:flex; align-items:center; gap:12px;
border:1px solid {rw.border}; border-radius:10px; padding:10px 12px; background:{rw.bg};
box-shadow:{rw.glow}; cursor:{rw.cursor}` and `onClick={rw.go}`. Parts in draw order:

| part | geometry (verbatim) |
|---|---|
| `hasIcon` / `iconBg` / `icon` | 24×24, radius 7, background `iconBg`, 14px stroke SVG path, ink `#0A0B0F` |
| `hasTag` / `tag` / `tagColor` / `tagBorder` | height 20, padding 0 7px, radius 6, mono 10.5px, .06em, uppercase |
| `main` (`weight`, `font`) | 13px, `font-weight:{rw.weight}` (default 500), `font-family:{rw.font}` (default inherit), nowrap ellipsis |
| `hasSub` / `sub` | 11.5px, `var(--ink2)`, margin-top 2px |
| `hasNote` / `note` / `noteColor` | 11.5px, colour `noteColor` (default `var(--mut)`), margin-top 3px |
| `hasBar` / `barPct` / `barColor` | 120px wide, 6px high, radius 3, track `rgba(255,255,255,0.08)` |
| `hasSpark` / `spark` / `sparkFill` / `sparkColor` / `sparkGrad` | 80×24 SVG, area fill + 1.4px line |
| `hasMeta` / `meta` / `metaColor` | mono 11.5px, tabular-nums, right-aligned, nowrap; default `var(--mut)` |
| `hasPill` / `pill` / `pillColor` / `pillBorder` / `pillGlow` / `pillAnim` | height 20, padding 0 7px, radius 6, mono 10.5px 500 uppercase, 6px dot with `animation:{pillAnim}`, `box-shadow:{pillGlow}` |
| `buttons[]` (`label`, `color`, `border`, `run`) | each height 32, padding 0 13px, radius 8, 12.5px 500 |

Row defaults (line 1277): every `has*` false, `buttons []`, `border "var(--bd)"`, `bg
"transparent"`, `glow "none"`, `weight "500"`, `font "inherit"`, `noteColor "var(--mut)"`,
`metaColor "var(--mut)"`, `go null`, `cursor "default"` (pointer when `go` is set).

Geometry against the product: 28 and 32 are rungs (`ui/src/design/base.css:205,207`); radii 6/8/10/12
are the chip/button/card/panel corners `CLAUDE.md` names; 10.5px is the product's type floor
(`ui/src/design/type-floor.test.ts:50`). The glow/pulse on a live pill is what `Pill.tsx:17` and
`glow.css:394-420` already draw. No geometry conflict found in this component.

### `threadRow` — the one row Overview, Agents and Runs share (Tervin.dc.html:1278-1286)

Verbatim: `go: () => this._open(t.id)` (selects the Thread and switches to Terminal, line 614-618);
`hasIcon: true, iconBg: role.color, icon: role.icon` (ROLES, line 476-481: planner `#5B8DEF`,
coder `#22D3EE`, tester `#4ADE80`, reviewer `#8B5CF6`, custom `#B8BAC6`); `hasTag: true, tag:
t.tag` (sample data: `"CC"`, `"CDX"`, `"ACP"`, `"LM"`), `tagColor "var(--mut)", tagBorder
"var(--bd)"`; `main: t.name` (`"Claude Code"`, `"Codex CLI"`, `"Gemini CLI"`, `"qwen3-coder 30b"`);
`hasSub: true, sub: t.action` (`"Editing crates/rules-engine/src/classify.rs"`, `"cargo test -p
terminal-core, 148 of 212 done"`, `"Asked to run rm -rf ui-dist, classified High"`, `"Asked to
write .tervin/policy.yaml, classified High"`, `"Answered in the Thread, wrote no files"`, `"wdio
tauri service timed out after 120s"`); `hasNote: !!t.deadline, note: DEADLINE[t.deadline],
noteColor "#F5B860"` where `DEADLINE = { acp: "ACP agent, waits indefinitely for your answer",
hook: "Claude Code hook, waits about 3.5 seconds then fails open" }` (line 492); `hasSpark:
t.tokens && t.spark.length > 1`, `sparkColor: st.color`; `hasMeta: true, meta: fmtDur(t.t) +
(t.cost != null ? "   $" + t.cost.toFixed(2) : "")`, `metaColor "var(--ink2)"`; `hasPill: true,
pill: st.label, pillColor: st.color, pillBorder: st.color + "59", pillGlow: st.glow || "none",
pillAnim: st.glow ? "pulse 1.6s ease-in-out infinite" : "none"` where `ST` (line 483-491) is
`running "Running" #22D3EE glow`, `waiting "Waiting on you" #F5B860 glow`, `done "Done" #4ADE80`,
`failed "Failed" #F0716B`, `paused "Paused" #7C7E8C`, `clarifying "Clarifying" #F5B860`, `ready
"Ready" #7C7E8C`; `border: t.status === "waiting" ? "rgba(245,184,96,.28)" : "var(--bd)"`, `glow:
t.status === "waiting" ? "var(--sham)" : "none"`.

Part-by-part diff against `ui/src/surfaces/agents/useAgents.ts` (the one hook that derives every
Thread row the product draws):

| threadRow part | mark | evidence and what the spec must say |
|---|---|---|
| icon = role | **not built; needs plumbing** | `useAgents.ts:229` `ROLE_UNTIL_PHASE_3: Role = "custom"` and `:533` draws it for every row. A Thread has no role; the join is `Task.thread_id` → `Task.role_id` → `Role.glyph/colour` (`api.ts:4581,4589,4652-4658`), all stored, nothing exposes it per Thread. Honest form: the role's glyph where a Task launched the Thread, the `custom` tile with title "no role: not launched from a Task" otherwise. |
| tag = runtime short code | **drift** | `runtimeId` / `profile.name` exist (`useAgents.ts:534`); no short-code table (`CC`, `CDX`, `ACP`, `LM`) exists anywhere in `ui/src`. Spec must define the table or draw the runtime id in the tag slot. |
| main = runtime name | built | `useAgents.ts:534` `profile?.name ?? view.runtimeId`. |
| sub = current action sentence | **not built; measurement exists** | Nothing derives "what it is doing now". `threadStatus` (`ui/src/lib/threadstate.ts:95`) yields only the state word. The sentence is derivable from the newest event's `summary` (`TervinEvent.summary`, `api.ts:901`) and, for a waiting row, from `ApprovalRequest.action` + `risk.level` (`useAgents.ts:600-601`). Spec: define `lastAction(thread)` from the event stream; absence sentence "no action observed yet". |
| note = deadline kind | built (words differ, unverified) | `deadlineFor(mine, now)` (`useAgents.ts:557`, `ui/src/lib/deadline.ts:43-47`) gives `word`/`why` via `t("threads.deadline.*")`; I did not read those strings, so whether they match `DEADLINE` verbatim is **unverified**. |
| spark = token series | **needs a measurement the tree lacks** | `cost.updated` events carry a cumulative `CostSnapshot` with `input_tokens`/`output_tokens` (`crates/tervin-core/src/events.rs:219-232,512`). A series = successive snapshots; no sampling clock or per-interval rate exists. Honest form: draw only where ≥2 snapshots were observed (the design's own `hasSpark` guard), never for a runtime that reported none (the design's own `t2`/`t5` rows have `tokens:false`/`cost:null`). |
| meta = duration + cost | built | `spanOf` (`useAgents.ts:175-190`) and `observedCost` (`:148-161`); absences are words: `"not recorded"` (`strings.ts:792`), `"not reported"` (`strings.ts:755`). The design draws `fmtDur` unconditionally; a Thread with no observed span has no design form, so the product's absence word fills the meta slot. |
| pill = state word with glow | **drift (words), honesty marker must stay** | Product label is the runtime's own state word with underscores removed (`threadstate.ts:95`) plus the `· observed` suffix where the gate is not enforceable (`useAgents.ts:550`, held by `app.threadstate.dom.test.tsx` per the comment at `AgentsSurface.tsx:320-327`); colour by `PILL_FOR[group]` (`useAgents.ts:200-206`). Design uses five group words. Spec: pill label = `ST` word for the group, the `· observed` suffix is kept inside the label. Pulse/glow on running and waiting is already what `Pill.tsx:17` draws. |
| amber border + glow when waiting | built | `Card state="waiting"` (`AgentsSurface.tsx:98`), `Row state="waiting"` (`:272`). |
| `go` → Terminal | drift | Product `open()` replaces the table with the Thread's timeline in place (`useAgents.ts:428-441`, `AgentsSurface.tsx:188-194`); the kebab offers Terminal (`:487-498`). |

## 2. Overview

Design (Tervin.dc.html:1263): title `"Overview"`, blurb `"The fleet at a glance. Every number here
was observed."` Product: `ui/src/components/UnbuiltSurface.tsx:54-57` draws `Empty` with "The
Overview surface is not built in this tree yet", route `docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md
section 6`, "phase 5 of the v3 build adds it". **Every section below is not built**; the marks say
what the tree can measure for it. `specs/011-overview-insights/spec.md:19-21` already scopes it
("Recent verdicts (without a role or test count the table does not hold), Knowledge as a count with
no total").

### 2.1 Waiting on you (line 1289)

`title: "Waiting on you", titleColor: "#F5B860", border: "rgba(245,184,96,.3)", bg:
"rgba(245,184,96,0.04)", hasCount: true, count: String(pending.length), rows: pending.map(threadRow),
empty: pending.length === 0, emptyText: "Nothing is waiting on you."` where `pending = s.threads.filter(t
=> t.status === "waiting")` (line 646).

- Mark: **not built**. Data: `waitingOnYou(threads)` and `pendingDecisions(s)` in the store
  (imported at `useAgents.ts:28,31`). Count: the design counts **Threads** waiting; the product's
  Agents inbox counts **decisions** and says so (`AgentsSurface.tsx:75-83`). Spec must pick one and
  label it. Stored Threads need `threadsRecent` (`api.ts:2525`); in-window only otherwise.
- Empty sentence is verbatim what `AgentsSurface.tsx:90` already draws.

### 2.2 Running now (line 1290)

`title: "Running now", titleColor: "var(--cy)", rows: s.threads.filter(t => t.status ===
"running").map(threadRow), empty: running === 0, emptyText: "Nothing running. Write a spec on the
Specs surface, then add a Task to the Board."`

- Mark: **not built**. Data: `deckGroup(thread.state) === "working"` (`useAgents.ts:410`). Honest
  caveat the design lacks: liveness is observed in this window only (`useVerdict.ts:143`).

### 2.3 Recent verdicts (lines 1291-1295)

`title: "Recent verdicts", titleColor: "var(--ink2)"`, rows:
1. `tag "Approved" #4ADE80 / rgba(74,222,128,.4)`, `main "Context bundle format v2"`, `sub "Coder on LM Studio, 42 passed, 0 failed"`, `meta "12m ago"`
2. `tag "Sent back" #F5B860 / rgba(245,184,96,.4)`, `main "Ledger chain verifier"`, `sub "Reviewer on Gemini CLI, 23 passed, 1 failed"`, `meta "48m ago"`
3. `tag "Rejected" #F0716B / rgba(240,113,107,.4)`, `main "Auto merge on green"`, `sub "Coder on Claude Code, gate was observed not approved"`, `meta "2h ago"`

No `empty` key: **design gap**, the list can be empty.

- Mark: **not built; needs an IPC the tree lacks.** The `verdicts` table exists
  (`crates/tervin-work/src/store.rs:911-920`: id, task_id, verdict, note, actor_kind, actor_name,
  created_at) but the only reader is per Task (`store.rs:2539 pub fn verdicts(&self, task_id)`), used
  by `crates/tervin-app/src/work.rs:3731` to carry a Send back note into the next prompt. No
  cross-Task "recent" query, no IPC, nothing in `api.ts`. Spec: `verdict_recent(limit)`.
- `sub`: role ← `Task.role_id` → `Role.name`; runtime ← `Task.thread_id` → `StoredThread.agent.display_name`
  (`api.ts:2450`); tests ← `Block.tests: TestSummary` (`api.ts:38-43,65`) via
  `blocksQuery({ thread_id })` (`api.ts:166`) or `test.completed` events (`events.rs:449`). Honest
  form: `"{role or 'no role'} on {runtime}"`, then `", tests observed: N passed, M failed"` only
  from a `TestSummary` joined to the Task (same rule `specs/013-review-in-full/spec.md:34` states),
  else `", no test run observed"`. "gate was observed not approved" ← a ledger row for the Task
  with `gate: "observed"` (`api.ts:1557`) or a `permission.requested` with `interceptable:false`.
- `meta`: relative time from `verdicts.created_at`.
- Honesty note on the design's third row: a verdict row saying "gate was observed not approved" is
  the right slot for that fact; the product's verdict recording is outside the ledger (ruling AF,
  `store.rs:909-910`), so the sub must not say "in the Ledger".

### 2.4 Knowledge (lines 1296-1301)

`title: "Knowledge", titleColor: "var(--vi)"`, rows:
1. `main "Files indexed"`, `meta "8,412"`, `metaColor "var(--ink2)"`
2. `main "Last indexed"`, `meta "09:41 today"`
3. `main "Embeddings model"`, `meta "bge-small-en running locally"`
4. `main "Indexing"`, `sub "Counting up, no total known yet"`, `meta "1,204 chunks"`, `metaColor "#22D3EE"`

- Row 1: **measurable, not built.** `IndexStatus.files` (`api.ts:4022`) via `pathIndexStatus`;
  must carry `truncated` (`:4024`) as a word on the row when set, because the walk is capped.
- Row 2: **measurable, not built.** `BackgroundTask` of kind `project_index` has `ended_at`
  (`api.ts:4231,4237`) via `tasksList`.
- Row 3: **honesty conflict.** Nothing in the tree embeds anything (`grep -rli embedding crates/*/src
  ui/src` → only `crates/block-engine/src/notebook.rs` and a docs test, neither an embedder). The
  honest row in the designed slot: `main "Embeddings model"`, `meta "none"`, `sub "Tervin indexes
  paths, not content."` until spec 014 lands one.
- Row 4: **measurable, built in vocabulary.** `TaskProgress { done, unit }` with no total
  (`api.ts:4214-4218`) is exactly the design's "Counting up, no total known yet"; the unit the tree
  reports is `files`, not `chunks`. Drawn only while a task is `running`.

## 3. Agents

Design (line 1265): title `"Agents"`, blurb `"Everything waiting on you, then every run."`
Product header: kicker `"agents"`, title `agentsHeading(...)` (`useAgents.ts:372-387`: a count
sentence, or one of three zero sentences), line `t("agents.line")` = `"Each row says whether Tervin
can stop that agent."` (`strings.ts:770`), plus a `New Thread` button (`AgentsSurface.tsx:56`).
**Drift** on the blurb; the product's three zero-state headings are an honesty addition the design
lacks.

### 3.1 Needs your answer (lines 1309-1311)

`title: "Needs your answer", titleColor: "#F5B860", border: "rgba(245,184,96,.3)", bg:
"rgba(245,184,96,0.04)", hasCount: true, count: String(pending.length)`, rows `pending.map(t =>
threadRow(t) + buttons)` with buttons:
- `{ label: "Approve", color: "#4ADE80", border: "rgba(74,222,128,.45)" }` → sets the Thread
  `running`, `action: "Approved, resuming"`, toast `"Approved, " + t.name + " resumed"` with action
  `"Terminal"`.
- `{ label: "Refuse", color: "#F0716B", border: "rgba(240,113,107,.4)" }` → sets `paused`, `action:
  "Refused by you, recorded in the Ledger"`, toast `"Refused, recorded in the Ledger"` with action
  `"Ledger"`.
`empty: pending.length === 0, emptyText: "Nothing is waiting on you."`

Product (`AgentsSurface.tsx:63-186`, `useAgents.ts:579-661`): section `approval-inbox`, one
`Card state="waiting"` **per decision** (not per Thread): `who`, `held` ("held for …"), gate word
(`"can be stopped"`/`"cannot be stopped"`, `strings.ts:587-588`), risk chip, deadline word, the
action line (mono), reach line, `observed` line (`strings.ts:612`), `tooLate` line, `Detail`,
`Approve`, `Deny` buttons; empty: `Empty absent="Nothing is waiting on you."` (`:90`) verbatim.

| element | mark | evidence / honest form |
|---|---|---|
| section tint, count chip | built (tint); **drift** (count unit) | design counts Threads; product counts decisions (`useAgents.ts:728`, comment `AgentsSurface.tsx:75-78`). One Thread with three requests is one design row and three product cards. Spec must choose; the product's "which number this is" sentence should be kept in whichever slot. |
| row = threadRow | drift | see §1 table. The product's `reach` line (`useAgents.ts:602-613`) has no design slot; the `note` slot is the deadline. Spec: fold reach into `sub` ("Asked to run {action}, classified {risk}, reaches {reach}"). |
| `Approve` / `Refuse` labels | **honesty conflict** | Product switches labels on `interceptable`: `"Allow once"`/`"Don't run it"` when stoppable, `"Acknowledge"`/`"Record a refusal"` when not (`useAgents.ts:638-657`, `strings.ts:678-686`), because "Don't run it" over an action Tervin already watched is a promise about the past. Honest form in the designed two-button slot: the same two buttons, labels keyed on `interceptable`, pill label gains `· observed`. `specs/016-design-parity/spec.md:27` ("Approve/Refuse never offered on a fails-open request") is a different and stricter claim; the product offers them with `tooLate` beside (`useAgents.ts:615`). |
| toast "recorded in the Ledger" | **honesty conflict** | A person's answer at the sheet writes an audit row and **no ledger run** (`SpecsSurface.tsx:1622-1625` comment; `rulesResolve` → audit, `api.ts:2120,2154`). Honest toast: "Refused. Recorded in the audit." or the host writes a ledger row first. |
| Approve → "resumed" | honesty note | Resuming is the runtime's act; the toast should say "Allowed once; {name} was told" and let the pill move when the state event arrives. |

### 3.2 All agents (line 1312)

`title: "All agents", titleColor: "var(--ink2)", hasCount: true, count: String(s.threads.length),
rows: s.threads.map(threadRow)`. No `empty` key: **design gap**.

Product: a search field, five filter chips, a shown-of-total count (`AgentsSurface.tsx:204-236`,
`useAgents.ts:232-249,742-750`), then a `Table` with columns `Agent, Role, Spec, Status, Duration,
Cost, Isolation, Actions` (`useAgents.ts:752-761`), then a **"Tervin's own work"** background-task
section (`AgentsSurface.tsx:400-478`), then the composer. Three empty sentences (reading / could not
be read / none, `AgentsSurface.tsx:238-258`) and a no-match sentence.

| element | mark | evidence / what to write |
|---|---|---|
| rows vs table | **drift** | design draws `threadRow` list; product draws an 8-column table. Design wins on pixels. The table's `Spec` column is `"no spec"` on every row (`useAgents.ts:543`, `strings.ts:779`) and `Role` is `profile.name` or `"no role"` (`:541`); both facts move into the row's icon/sub under the design. |
| search + filter chips | **drift (addition)** | not in the design's Agents panels. Spec must either drop them or argue them; the filter words are the group words (`strings.ts:698-702`). |
| "Tervin's own work" section | **drift (addition)** | the design's nearest slot is Overview › Knowledge › Indexing (§2.4 row 4). Spec: move the background rows there or add a section to Agents and say why. |
| empty sentences | keep (design gap) | the design has none for this section; the product's three are the honest set. |

## 4. Specs

Design (line 1266): title `"Specs"`, blurb `"A spec reaches executing only when a Task under it
launches."` Product header (`useSpecs.ts:46-62` `specsHeader`): title `"Specs"` (or the Thread's
title when a plan is on screen), line `"Specs are the files under .tervin/specs in this project ·
Tervin reads them and writes one only when you press Save"`. **Drift** on the blurb; the product's
sentence is the consent rule and belongs in a sub somewhere, not dropped.

### 4.1 Specs (lines 1315-1320)

`title: "Specs", titleColor: "var(--ink2)"`, rows (all `font: "var(--mono)"`):
1. `main ".tervin/specs/glow-chrome.md"`, `sub "Glow chrome tokens, supervised multi-agent, design-system profile"`, `tag "Clarifying" #F5B860 / rgba(245,184,96,.4)`, `meta "2 open questions" #F5B860`
2. `main ".tervin/specs/alt-screen-floor.md"`, `sub "Alt-screen well floor, single agent, rust-core profile"`, `tag "Executing" #8B5CF6 / rgba(139,92,246,.4)`, `meta "3 of 4 criteria" var(--ink2)`
3. `main ".tervin/specs/context-bundle-v2.md"`, `sub "Context bundle format v2, single agent, handoff profile"`, `tag "Done" #4ADE80 / rgba(74,222,128,.4)`, `meta "4 of 4 criteria"`
4. `main ".tervin/specs/sse-latency.md"`, `sub "SSE latency budget, single agent, perf profile"`, `tag "Draft" var(--mut) / var(--bd)`, `meta "no criteria written" var(--mut)`

No `empty` key: **design gap**; product has `"No Specs in this project yet."` with a route
(`SpecFiles.tsx:114-130`) — keep it.

Product row (`SpecFiles.tsx:158-251`, a `run-row` button): `spec.title` large, status word
(`SPEC_STATUS_WORD`, `useSpecs.ts:25-31`, no colour), sub `"{slug}.md · N of M criteria met · N open
questions · N lines shown raw"`, problem line.

| part | mark | evidence |
|---|---|---|
| `main` = path | drift | product draws the title as main and `slug.md` in the sub; `SpecSummary.path`/`slug` exist (`api.ts:4390,4396`). |
| `sub` = title, mode, profile | **drift** | `execution_mode` and `skill_profile` (`api.ts:4398-4399`) are in the summary and never drawn. |
| `tag` = status, coloured | drift | product: word without colour. The design has no colour for `approved` (`SpecStatus` has five words, `api.ts:4365`; `ST` has none for approved) — **design gap**; spec must assign one (the product's `Pill` has an "executing" glow state per `Pill.tsx:17`, nothing for approved). |
| `meta` | drift | product omits "no criteria written" (draws nothing when `criteria_total === 0`, `SpecFiles.tsx:208`); the design's precedence (open questions while clarifying, else criteria) is not written anywhere — spec should state it. |
| "lines shown raw", problem line | keep (design gap) | honesty rows the design lacks (`SpecFiles.tsx:226-246`). |

### 4.2 Open question on glow-chrome (lines 1321-1322)

`title: "Open question on glow-chrome", titleColor: "#F5B860", border: "rgba(245,184,96,.28)", bg:
"rgba(245,184,96,0.04)", hasAction: true, actLabel: "Resolve", actColor: "#4ADE80", actBorder:
"rgba(74,222,128,.45)"`, `act` → toast `"Question resolved, spec is now approved"` with action
`"View"` → specs. One row: `main "Does Glow ship inside the exactly-two-chromes assertion, or as an
opt-in outside the suite?"`, `sub "Answer it here and the spec moves to approved."`

Product (`SpecFiles.tsx:311-325,481-539`): label `open questions`, per question the text, then
`Resolved: …` or an input `"How this was settled"` + `Resolve` (refused blank: "A resolution cannot
be blank…"), title "Records the answer in the board. The file is written only by Save."

| element | mark | evidence / honest form |
|---|---|---|
| one amber section per open question with a Resolve action | built (data+control), **drift** (form) | `specResolveQuestion` (`api.ts:4545`); product groups questions under one label. |
| `sub` "and the spec moves to approved", toast "spec is now approved" | **honesty conflict** | Resolving writes the board and nothing else (`api.ts:4538-4546`); approval is a separate press naming the on-disk digest (R17, `api.ts:4522-4536`, `useSpecs.ts:366-375`) and is refused while a question is open. Honest sub in the slot: `"Answer it here. Approve names the text on disk once nothing is open."` Honest toast: `"Question resolved. {n} still open."` / `"Question resolved. Nothing is open; Approve this Spec is available."` |
| Resolve with no text field | **honesty conflict** | the resolution is a recorded string; a section-level button cannot carry one. Spec: the row carries the input, or the action opens it. |

### 4.3 Proposed tasks, plan gate (lines 1323-1329)

`title: "Proposed tasks, plan gate", titleColor: "var(--vi)", border: "rgba(139,92,246,.3)",
hasAction: true, actLabel: "Approve task list", actColor: "#22D3EE", actBorder:
"rgba(34,211,238,.45)"`, `act` → toast `"4 Tasks created in Backlog"` with action `"Board"`. Rows,
each `hasIcon` with a `ROLES` tile:
1. planner tile, `main "Write the token table"`, `sub "3 criteria"`
2. coder tile, `main "Apply tokens behind the selector"`, `sub "4 criteria"`
3. tester tile, `main "Extend the chrome suite"`, `sub "2 criteria"`
4. reviewer tile, `main "Measure contrast on glass"`, `sub "2 criteria"`

Product: two halves. `SpecFiles.tsx:441-475`: `"File the N proposed Tasks"` / `"Plan filed"`
(`planGateApprove`, `api.ts:4931`; idempotent by plan id, `useSpecs.ts:103-136`) with the sentence
"ready for an agent under an approved Spec, in Backlog under one nobody has approved"; the notice
says which happened from `PlanGateResult.status` (`useSpecs.ts:420-430`). `SpecsSurface.tsx`
(1771 lines) draws the plan's steps, an editable document, a `refused` region of
`permission.denied` rows (`:1588-1668`), and `Approve`/`Send revision` to a running Thread
(`:1692-1718`).

| element | mark | evidence / honest form |
|---|---|---|
| section + "Approve task list" | built (control) | the design's fixed toast "created in Backlog" must become the host's answer (`PlanGateResult.status`, `api.ts:4865`), which the product already does. |
| row icon = role per proposed task | **needs plumbing** | `ProposedTask { title, body? }` only (`api.ts:4844-4847`, "A role and criteria are set after the card exists"). The proposal's source is `plan.proposed` steps `{description, touches[]}` (`useSpecs.ts:127-136`). Spec: either the step carries a role, or the tile is `custom` with title "role is set on the card". |
| row sub = "N criteria" | **needs plumbing** | no criteria on a proposed task. Honest sub today: `"{touches.length} files named"` or `"no criteria yet"`. |
| the plan document, refusals region, Approve/Send revision | drift (no design slot) | these are the Thread-plan half; the design's Specs has no transcript. Spec must say where they go (the Agents timeline is the nearest). |

### 4.4 Traceability (lines 1330-1334)

`title: "Traceability", titleColor: "var(--ink2)"`, rows (mono):
1. `main "R1 gradient encodes state  ->  C1  ->  Task k1  ->  chrome.test.ts"`, `tag "Satisfied" #4ADE80 / rgba(74,222,128,.4)`
2. `main "R2 nothing below 10.5px  ->  C2  ->  Task k1  ->  type-floor.test.ts"`, `tag "Satisfied"`
3. `main "R3 third chrome validated  ->  C3  ->  Task k1  ->  not written"`, `tag "Open" #F5B860 / rgba(245,184,96,.4)`

- Mark: **not built; needs a measurement the tree lacks for the first hop.** Nothing in `ui/src`
  or `crates/*/src` draws traceability (`grep -rni traceab` → only a Table comment). The parser
  (`crates/block-engine/src/spec_file.rs:282-315`) joins Requirements into one string with no ids;
  criteria carry `test_name` (`:328-332`, `api.ts:4435-4440`); a Task's `Criterion` carries
  `task_id`, `test_name`, `met_at` (`api.ts:4761-4768`). So `C → Task → test` is measurable today;
  `R → C` is not until requirements carry ids (`specs/016-design-parity/spec.md:25` already says
  "one hop until spec 023 adds R to A to T").
- "Satisfied" is a claim nothing observes: `met_at` is set through `taskCriteriaSet` by a caller
  (`api.ts:4836-4841`), and `TestSummary` holds counts, not names (`api.ts:38-43`). Honest tags in
  the slot: `"Met"` (recorded, with the date in a sub) / `"Open"`; `"Observed passing"` only if a
  `test.completed` event names the test.

## 5. Review

Design (line 1269): title `"Review"`, blurb `"Changes, graph, conflicts, rebase, blame, stashes,
pull requests, launchpad."` The design draws **no tab strip**: the other tabs are a row section
(§5.5). Product: a `Tabs` strip of eight (`useChanges.ts:15-24`), `VerdictBar` under the Changes
tab, title `t("review.title")` = `"{n} changed files"` (`strings.ts:1387`), line `"All in your
project directory, not in a copy of the repo an agent is editing."` or the worktree variant
(`useChanges.ts:31-35`), scope chips (all / unstaged / staged), view toggle, refresh, checkout
chooser, leftovers band, pane-elsewhere band. **Drift** on blurb and chrome; the checkout chooser,
leftovers and pane-elsewhere bands have no design slot and are honesty furniture (which copy of
the repo is on screen) — the spec must give them a row.

### 5.1 Verdict (lines 1370-1372)

`title: "Verdict", titleColor: "var(--vi)", border: "rgba(139,92,246,.32)", hasAction: false`. One
row: `main "Ledger chain verifier"`, `sub "Reviewer on Gemini CLI, tests observed: 23 passed, 1
failed"`, `hasNote: true, note "Gate was observed, not approved. Tervin saw the write and could not
stop it.", noteColor "#F5B860"`, buttons:
- `"Approve and merge" #4ADE80 / rgba(74,222,128,.45)` → toast `"Approved and merged, branch task/k7 closed"` → `"Ledger"`
- `"Send back" #F5B860 / rgba(245,184,96,.45)` → toast `"Sent back with a note"`
- `"Reject" #F0716B / rgba(240,113,107,.42)` → toast `"Rejected, recorded in the Ledger"` → `"Ledger"`

Product (`VerdictBar.tsx`, `useVerdict.ts`): label `Task verdict`, `Refresh verdicts`, empty
sentence `"No Task is awaiting a verdict. Move an In progress card to Review and approval on the
Board."`, a `Select` picker of Tasks in Review, six fact sentences (`useVerdict.ts:134-147`), a
required note field for Send back/Reject, three buttons with the design's labels
(`useVerdict.ts:160-163`) each with a `disabledReason`; endings pushed as notices
(`useVerdict.ts:102-111`).

| element | mark | evidence / honest form |
|---|---|---|
| three buttons, labels | built | `useVerdict.ts:161`. |
| one row per Task vs picker | **drift** | `gateList()` returns every `GateReview` (`api.ts:4600-4619`); the design's slot is one row per Task with its own buttons. |
| `sub` role / runtime / tests | **needs plumbing** | `GateReview` carries `task` (`role_id`, `thread_id`) but no role name, no runtime name, no tests. Role ← `roleList`; runtime ← Thread by `task.thread_id`; tests ← `blocksQuery({thread_id})` `Block.tests` or `test.completed`. `specs/013-review-in-full/spec.md:34`: "Verdict sub-line claims test counts: only from a TestSummary joined to the Task; otherwise…". Honest sub: `"{role|no role} on {runtime|runtime not recorded}, tests observed: N passed, M failed"` or `"no test run observed"`. |
| `note` "Gate was observed, not approved" | measurable | draw only when a ledger row for `task_id` has `gate: "observed"` (`api.ts:1557`, `SealedRun.task_id :1592`) or a `permission.requested` on the Thread had `interceptable:false`; else no note. |
| the six facts, the required note | keep | they are the consent surface (worktree deletion, merge target, liveness); design has one `note` slot per row. Spec: facts become the row's `note`, the text field stays beside the buttons. |
| toasts "recorded in the Ledger", "branch task/k7 closed" | **honesty conflict** | verdicts live in the board's `verdicts` table outside the ledger (ruling AF, `store.rs:909-910`); the product's endings are the honest ones (`useVerdict.ts:102-110`: "Approved and squash merged; the worktree and branch were deleted." etc.). |
| empty sentence | keep (design gap) | no `empty` key in the design. |

### 5.2 Changes, 4 files (lines 1373-1378)

`title: "Changes, 4 files", titleColor: "var(--ink2)"`, rows (mono):
1. `main "crates/rules-engine/src/chain.rs"`, `tag "Coder" #22D3EE / rgba(34,211,238,.4)`, `meta "+82  -14" #4ADE80`
2. `main "crates/rules-engine/src/verify.rs"`, `tag "Coder"`, `meta "+41  -3"`
3. `main "ui/src/components/Ledger.tsx"`, `tag "Reviewer" #8B5CF6 / rgba(139,92,246,.4)`, `meta "+19  -22"`
4. `main "docs/SECURITY.md"`, `tag "Reviewer"`, `meta "+7  -0"`

Product: title count built (`changedFilesTitle`, `useChanges.ts:27-29`); file `Table` rows with
kind marker, name, directory, `"+N −M"` (`useChanges.ts:379-390`), reviewed pill and seam; under
the list an attribution band (`ReviewSurface.tsx:92-98`); beside it the diff panel with hunk
stage/unstage/revert.

| element | mark | evidence |
|---|---|---|
| title count, `+N -M` | built | `FileDiff.added_lines/removed_lines`; glyph differs (`−` vs `-`). |
| `tag` = role | **needs plumbing** | `PathAttribution.author: ThreadClaim { runtime_name, thread_id }` (`api.ts:2026-2047`): the tag today can be the runtime name (`strings.ts:1417`), the role needs thread → Task → Role. Honest form until then: runtime name in the tag; `"no agent reported changing it"` (`strings.ts:1418`) as the tag's absence. |
| rows vs table | drift | design: row list; product: `Table` with marker/directory split. |
| diff panel, hunk actions, reviewed state | no design slot | the design's Review panels contain no diff; it is the blurb's first word. Spec must keep the diff (it is the review) and say where it sits. |

### 5.3 Overlap (line 1379)

`title: "Overlap", titleColor: "#F5B860", border: "rgba(245,184,96,.28)", bg: "rgba(245,184,96,0.04)"`,
one row: `go → _open("t1")`, mono `main "crates/rules-engine/src/chain.rs"`, `sub "Also changed by
Coder on AUTH-101, still running. Merging this first will make that agent rebase."`

Product: one `overlap` line under the file list for the **active file only**
(`useChanges.ts:134-139`): `"Also changed by {runtime} in thread {last4}. " + t("review.attribution.noMerge")`,
plus a file-level caveat (`:137-139`).

| element | mark | evidence / honest form |
|---|---|---|
| a section listing every overlapping file | **drift** | `PathAttribution.also` is per path (`api.ts:2046`); the product shows one file's at a time. |
| "Coder on AUTH-101" | needs plumbing | role and Task key via thread → Task (`Task.key`, `api.ts:4576`). |
| "still running" | measurable with a caveat | Thread liveness is observed in this window only (`useVerdict.ts:143`); `StoredThread.state` is what was last written (`api.ts:2451`). Honest: `"still running"` / `"not observed running in this window"`. |
| "Merging this first will make that agent rebase." | **honesty conflict** | a prediction; the tree has no queue that rebases (§5.4). Honest sub: `"Merging this first leaves that branch behind {merge_target}."` — `merge_target` is on `GateReview` (`api.ts:4616`). |
| `go` → open the other Thread | measurable | `thread_id` is on the claim. |

### 5.4 Merge queue (lines 1380-1385) — added in `adfdf4a`

`title: "Merge queue", titleColor: "var(--vi)", border: "rgba(139,92,246,.3)", hasAction: true,
actLabel: "Merge next", actColor: "var(--gr)", actBorder: "rgba(74,222,128,.45)"`, `act` → toast
`"AUTH-104 merged, squashed into main. AUTH-107 is rebasing."` → `"Ledger"`. Rows:
1. `tag "1" var(--gr) / rgba(74,222,128,.4)`, `main "AUTH-104  Context bundle format v2"`, `sub "Approved by you. 42 passed, 0 failed."`, `pill "merging" #4ADE80 / rgba(74,222,128,.4)`, `pillGlow "none"`, `pillAnim "pulse 1.6s ease-in-out infinite"`
2. `tag "2" var(--mut) / var(--bd)`, `main "AUTH-107  Ledger chain verifier"`, `sub "Queued behind AUTH-104 because both touch chain.rs."`, `pill "queued" #7C7E8C / var(--bd)`, no glow, no anim
3. `main "Branches merge one at a time"`, `sub "Two agents that touched the same file cannot merge in parallel. The queue rebases each branch on the one before it and reruns its tests."`

- Mark: **not built.** `grep -rni "merge queue|merge_queue|MergeQueue" crates/*/src ui/src` is
  empty. Approve today squash-merges immediately in the verdict call (`useVerdict.ts:104`, facts
  `:144`: "Per-project squash, merge or rebase settings are not built yet").
- Data a queue needs: the overlap relation across worktrees (`PathAttribution.also` is per root,
  `api.ts:2057-2061`), a queue table with order, a rebase-and-rerun step in `git-service`, and the
  test rerun's `TestSummary`. None exists.
- **Design gap the critic rules name**: no conflict/failed-merge state. Honest rows to add in the
  slot: pill `"stopped"` with sub carrying git's message; `"merging"` only while a merge is
  observed in flight.
- The design's row 1 pulses with `pillGlow "none"` while `threadRow` pulses only with a glow —
  a design inconsistency to record, not to copy: the product's `Pill` ties pulse to the three live
  states (`glow.css:394-420`).

### 5.5 Other tabs (line 1386)

`title: "Other tabs", titleColor: "var(--mut)"`, seven rows each `weight: "400"`, `main`:
`"Graph, three agent lanes"`, `"Conflicts, mid resolution between two agent branches"`, `"Rebase,
one squash pending"`, `"Blame, naming the agent and its Task"`, `"Stashes"`, `"Pull requests, sends
to github.com QuintinBotes/tervin"`, `"Launchpad, dispatch an issue into a Task"`.

Product: the seven are tabs in the strip, each drawing `Empty "The {label} tab is not built in
this tree yet"` with route `docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md section 10`,
"phase 7 of the v3 build adds it" (`useChanges.ts:322-325`).

- Mark: **drift (form)** — rows, not a tab strip — and **honesty conflict (copy)**: `"one squash
  pending"`, `"mid resolution"`, `"sends to github.com QuintinBotes/tervin"` describe live state
  the tree does not observe. Honest row in the slot: `main` = tab name and purpose, `sub` = `"not
  built in this tree; spec 013"`; `"sends to github.com …"` only once an installed GitHub App has
  been observed (Settings › Integrations is where the design claims it).

## 6. Runs

Design (line 1267): title `"Runs"`, blurb `"The decision trail: what each run read, ran, refused
and could only observe."` Product: kicker `runs`, title `Runs`, line `"Runs record what happened;
Thread events show what was observed."` (`useRuns.ts:152`), filter form (Task id, Spec hash), `Verify
chain` with the sentence "Tamper-evident, not signed…", a count line, pagination (`RunsSurface.tsx`).
**Drift** on the blurb; the chain check has no Runs slot in the design (it is the Ledger surface's
"Chain check" section, line 1389) — spec should move it there.

### 6.1 Runs (line 1337)

`title: "Runs", titleColor: "var(--ink2)", rows: s.threads.map(t => { const r = threadRow(t); r.main
= "run_" + t.id.toUpperCase() + "  " + ROLES[t.role].label; return r; })` → e.g. `"run_T1  Coder"`.
No `empty` key: **design gap** (product has `"No runs match this page"` with two routes,
`RunsSurface.tsx:39-45`).

Product: `Table columns ["Run", "Actor", "Outcome", "Gate", "Started", "Duration"]` over
`SealedRun` (`useRuns.ts:155-160`): actor word (`"You"`, runtime id, trigger name, `"{tool}
(self-reported)"`), `OUTCOME_LABEL`, `GATE_LABEL` with an enforceability title, started stamp,
duration or `"not observed"`.

| element | mark | evidence / what to write |
|---|---|---|
| unit of a row | **drift (vocabulary)** | design: one row per Thread; product: one row per sealed ledger row (§0). Spec must choose. Honest mapping that keeps both: group `SealedRun`s by `thread_id` (`api.ts:1580`) into one `threadRow` per Thread, and keep ungrouped rows (a person's own command, `actor.kind === "human"`) as rows with `main` = the intent, because the design has no shape for them. |
| `main` role word | **needs plumbing** | `SealedRun` has no role (`grep role crates/rules-engine/src/*.rs` → no ledger field; `RunTrace.tsx:26` draws "Role was not recorded on this Run; phase 5 adds role presentation"). `SealedRun.task_id` (`api.ts:1592`) → `Task.role_id` is the join. `specs/016-design-parity/spec.md:26` ("Rows carry role (spec 005)"). |
| rest of threadRow | see §1 | |
| Gate column (`"Observed, not gated"`, `"Held, and nobody answered"`, `api.ts:1689-1695`) | keep | the design's row has no gate slot; the honest home is the pill suffix `· observed` or the `sub`. Never drop `enforced_unanswered`. |
| filters, pagination | drift (addition) | no design slot; spec must keep a bound (`PAGE_SIZE = 50`, `useRuns.ts:9`) and say where "Older runs" lives. |

### 6.2 Checkpoints on run_T1 (lines 1338-1343) — added in `adfdf4a`

`title: "Checkpoints on run_T1", titleColor: "var(--vi)", hasAction: true, actLabel: "Rewind in
Terminal", actColor: "var(--vi)", actBorder: "rgba(139,92,246,.4)"`, `act → _open("t1")`. Rows
(mono):
1. `go → _open("t1")`, `tag "cp_4f2c1a0" var(--mut) / var(--bd)`, `main "after cargo test -p rules-engine"`, `sub "74 passed. Worktree clean at this point."`, `meta "10:42:04"`
2. `go → _open("t1")`, `tag "cp_9a71e3b"`, `main "after apply patch classify.rs"`, `sub "3 insertions, 1 deletion. The last point before the gate refused."`, `meta "10:42:12"`
3. `tag "live" #22D3EE / rgba(34,211,238,.4)`, `main "vitest run ui/src/design"`, `sub "No checkpoint until this Block finishes."`, `meta "running"`

- Mark: **not built; needs a record the tree lacks.** Nothing writes a checkpoint: `grep -n
  "checkpoint|rewind" crates/tervin-app/src/{work,commands,lib}.rs crates/tervin-work/src/store.rs
  crates/block-engine/src/store.rs ui/src/terminal/blockcards.ts` hits only a test helper
  `spec_checkpoint` (`work.rs:356,2443,2449,4120`) and a SQLite WAL comment
  (`block-engine/src/store.rs:5365`). `.superpowers/sdd/2026-09-19-design-fidelity/spec-rewind.md`
  specifies the display half (rebuild scrollback from recorded Block bytes; four rules) and says
  "What writes a checkpoint … nothing in this tree does it" (`:53-56`); `TODO.md` carries the same
  two open items; `specs/017-checkpoints/spec.md:8-10` names the self-contradiction ("Worktree clean
  at this point" vs "the worktree is not touched").
- What is measurable per row today, from `Block` (`api.ts:45-68`): `main "after {command}"`,
  `sub` from `tests: TestSummary` ("74 passed") and `exit_code`, `meta` from `started_at`/`duration_ms`,
  `tag` = the Block id (not a `cp_` hash). "Worktree clean at this point" needs a git status
  snapshot per Block; `Block.git` exists (`api.ts:122-148`, fields not read here — **unverified**),
  the branch is recorded (`BlockSummary.git_branch`), cleanliness is not. "3 insertions, 1 deletion"
  needs a diff stat per Block — not recorded.
- Honest form in the slot: rows per finished Block of the Thread, tagged by Block id, sub from
  `tests`/`exit_code` only, no worktree claim; the `live` row from a `running` Block; the action
  `"Rewind in Terminal"` absent (not a dim button) until rewind lands, per `UnbuiltSurface`'s rule.

### 6.3 Replay (lines 1344-1345) — added in `adfdf4a`

`title: "Replay", titleColor: "var(--ink2)", hasAction: true, actLabel: "Replay run_T1", actColor:
"var(--cy)", actBorder: "rgba(34,211,238,.4)"`, `act` → toast `"Replaying from the recorded trace. No
model is called and no file is written."` with action `"Trace"` → board. One row: `main "Replay is
deterministic"`, `sub "Tervin re-runs the recorded events in order. It calls no model and writes no
file, so a replay proves what happened, not what would happen now."`

- Mark: **not built as a control; the data exists.** The trace already lists the Thread's events
  in stored order (`RunTrace.tsx:51`: "These are the Thread's events in stored order, not a causal
  timeline of this Run"). The only "replay" in the tree is the pane's byte replay on reattach
  (`ReplayBoundary`, `api.ts:1234`), a different thing.
- Honest form: Replay = re-drawing the recorded events with their timestamps (a view, which is what
  the design's own sub describes); the toast must not say "re-runs". A replay that re-executes tools
  would call hosts and is out under the consent rule.

### 6.4 Trace of run_T1 (lines 1346-1354)

`title: "Trace of run_T1", titleColor: "var(--cy)", hasAction: true, actLabel: "Copy as Markdown",
actColor: "var(--cy)", actBorder: "rgba(34,211,238,.4)"`, `act` → toast `"Trace copied as
Markdown"`. Rows (mono):
1. `tag "read" var(--mut) / var(--bd)`, `main ".tervin/specs/glow-chrome.md"`, `meta "10:41:02"`
2. `tag "read"`, `main "ui/src/design/themes.ts"`, `meta "10:41:04"`
3. `tag "ran" #22D3EE / rgba(34,211,238,.4)`, `main "cargo test -p rules-engine"`, `meta "exit 0   12.4s" #4ADE80`
4. `tag "refused" #F0716B / rgba(240,113,107,.45)`, `main "rm -rf ui-dist"`, `sub "Classified High. You refused after 41s. The command never ran."`, `meta "10:42:10"`
5. `tag "observed" #F5B860 / rgba(245,184,96,.45)`, `main "git config user.email"`, `sub "Tervin saw this through the managed pane and could not stop it. Observed, not approved."`, `meta "10:42:18"`
6. `tag "handoff" #8B5CF6 / rgba(139,92,246,.4)`, `main "Coder to Reviewer"`, `meta "10:43:01"`

Product (`RunTrace.tsx`): header `dl` of run facts, "Named Block" with inline output, "Thread
events" as `ts · payload.type` + summary + an amber `"observed: Tervin could not stop this action"`
line derived from `permission.requested interceptable === false` or `risk.enforceable === false`
(`:61-63`), raw JSON in `details`; `Copy as Markdown` button (`RunsSurface.tsx:84`,
`runTraceMarkdown` `api.ts:1634`) with the result sentence `"Trace copied as Markdown."`
(`useRuns.ts:126`).

| tag | event in the vocabulary (`crates/tervin-core/src/events.rs`) | mark |
|---|---|---|
| `read` | `file.read` (`:407`) | measurable; not drawn as a tag |
| `ran` | `command.completed` (`:385`) with exit and duration; `command.started` (`:369`) | measurable; meta "exit N  Ns" composable |
| `refused` | `permission.denied` (`:494`) joined to `permission.requested` (`:475`) for "after 41s"; risk level from the request | measurable; "The command never ran" is true only for an enforceable deny (`gateWasEnforceable`, `api.ts:1678`) |
| `observed` | `permission.requested` with `interceptable:false` | **built** (`RunTrace.tsx:61-68`) |
| `handoff` | **no event** (`grep handoff events.rs` → nothing); `threadHandoff` is an IPC that builds a context bundle (`api.ts:2222-2265`) and emits no event | **needs a measurement**: a `handoff.*` event or a ledger row, plus roles for "Coder to Reviewer" |
| Copy as Markdown | — | **built** |
| row form | — | drift: product draws `payload.type` + summary + JSON; design draws tag + main + meta |

The product's header facts (`RunTrace.tsx:20-32`: enforceability sentence, "Role was not recorded",
"Nested timelines belong to phase 5", "The seal covers the Run row, not its mutable Block or Thread
events") are honesty sentences with no design slot; the spec must keep the seal sentence and the
"stored order, not a causal timeline" sentence somewhere on the section (a `note` on the first row,
or the section's empty text when no events were retained — `RunTrace.tsx:55-57` has that case).

## 7. Findings, ranked for the controller

1. **Runs' unit of a row** (§0, §6.1): the design's run is a Thread; the product's Run is a sealed
   ledger row. Whichever spec owns Runs (`specs/017-checkpoints` names Runs; `016-design-parity`
   row 14) must state the mapping; grouping `SealedRun` by `thread_id` keeps the ledger and draws
   the design.
2. **Roles reach none of the five surfaces** (§1, §2.3, §5.1, §5.2, §5.3, §6.1, §6.4): every role
   tile/tag/word in the design is derivable only through `Task.thread_id → Task.role_id`, and no
   IPC exposes a role per Thread, per ledger row, per file claim or per verdict. One `role_id` on
   `ThreadClaim`, `GateReview`, `SealedRun`-joined rows and `verdict_recent` closes all of them.
   `critic-rules.md` item 1 lists this as the open plumbing.
3. **Three honesty conflicts in the design's copy**, each with an honest form in the same slot:
   Specs "Answer it here and the spec moves to approved" (§4.2); Review Overlap "will make that
   agent rebase" and Other tabs' live-state descriptions (§5.3, §5.5); toasts "recorded in the
   Ledger" for a person's refusal and for a verdict (§3.1, §5.1).
4. **Four rows draw numbers nothing measures**: Knowledge "Embeddings model" (§2.4), Traceability's
   R-hop and "Satisfied" (§4.4), Checkpoints' "Worktree clean" and "3 insertions, 1 deletion"
   (§6.2), the Merge queue entire (§5.4). Each has the measurement named above; none should be
   dropped.
5. **Two IPCs the tree lacks and these panels need**: `verdict_recent` (§2.3) and a per-Thread
   token series (§1 spark). The checkpoint writer (§6.2) and the merge queue (§5.4) are larger and
   already have specs 017 and 013.
6. **Design gaps to report upward, not to copy**: no `empty` text on Agents › All agents, Specs ›
   Specs, Overview › Recent verdicts, Review › Verdict, Runs › Runs (§1 defaults); no colour for the
   `approved` Spec status (§4.1); no conflict state in the merge queue (§5.4); "merging" pulses
   without a glow (§5.4).
7. **Product additions with no design slot, each an honesty device the spec must place rather
   than delete**: Agents' three zero-state headings and search/filters (§3.2), Review's checkout
   chooser, leftovers band, pane-elsewhere band and the diff itself (§5), Runs' chain check (belongs
   on Ledger per line 1389), the trace's seal and "stored order" sentences (§6.4).

## 8. What I could not verify

- The exact `t("threads.deadline.*")` strings in `ui/src/lib/strings.ts` against the design's
  `DEADLINE` sentences (§1 note row): not read.
- The fields of `Block.git` (`api.ts:122-148`): only its presence was grepped (§6.2).
- Whether `specs/0xx` bodies beyond the lines grepped (`011:19-21`, `013:29-36`, `016:13-38`,
  `017:1-10`) already carry any of the marks above; this report diffs design against tree, not
  against specs.
- `docs/research/2026-09-19-design-parity.md` was not read, per `critic-rules.md` item 1; where it
  disagrees with a mark here, the tree evidence cited here is the later reading.
- No build, test, agent or model was run.
