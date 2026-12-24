# Design panels B: Insights, Ledger, History, Debug, Settings — verbatim extraction and diff against the tree

Researcher report, 2026-11-03, read-only. Design source: `docs/superpowers/specs/assets/claude-design/Tervin.dc.html` (1566 lines; the `panels` table is lines 1287–1471, the renderer that draws it lines 276–303, the blurbs lines 1262–1274). Tree: `~/Projects/tervin` at the commit the goal names. Every claim below is either a design line, a tree `path:line`, or a command whose output I saw; §10 lists what I could not verify.

Marks used per row: **built** · **drift** (built, different form or place) · **not built** · **needs measurement** (which, and the proposed source) · **honesty conflict** (the designed slot draws a claim the tree cannot observe; the honest form *in that slot* follows).

Colour vocabulary the design uses (verbatim): amber `#F5B860`, green `#4ADE80`, red `#F0716B`, cyan `#22D3EE` = `var(--cy)`, violet `#8B5CF6` = `var(--vi)`, grey `#7C7E8C`, and the tokens `var(--ink2)`, `var(--mut)`, `var(--bd)`, `var(--grad)`.

---

## 1. The rendering contract (what "a section" and "a row" are, verbatim)

`Tervin.dc.html:1472` fills section defaults: `border: "var(--bd)", bg: "transparent", hasCount: false, count: "", hasAction: false, actLabel: "", actColor: "var(--cy)", actBorder: "rgba(34,211,238,.4)", act: () => {}, empty: false, emptyText: "", rows: []`.

`Tervin.dc.html:1277` fills row defaults: `hasIcon, hasTag, hasSub, hasNote, hasBar, hasSpark, hasMeta, hasPill: false, buttons: [], border: "var(--bd)", bg: "transparent", glow: "none", weight: "500", font: "inherit", main: "", noteColor: "var(--mut)", metaColor: "var(--mut)", go: null, cursor: "default"`.

The markup (`:276–303`): a page with `<h1>` surface title (22px/600) and the blurb (13px, `var(--ink2)`, max 820px); each section is a box `max-width:1120px; border:1px solid {border}; border-radius:12px; background:{bg}; padding:14px 16px; margin-bottom:12px` (`:281`); its header is the title in mono 10.5px uppercase `.06em` in `titleColor`, an optional count chip (20px, radius 6, mono 10.5px, bordered with the section's `border`), and an optional action button `margin-left:auto; height:28px; padding 0 11px; radius 6; 11.5px/500` in `actColor`/`actBorder` (`:282`); `emptyText` is 13px `var(--mut)` with `padding:8px 0` (`:283`). Rows are `gap:8px` boxes `border:1px solid {border}; radius 10px; padding:10px 12px; background:{bg}; box-shadow:{glow}` (`:286`), holding in order: icon (24px tile, `:287`), tag (20px chip, mono 10.5px uppercase, `tagColor`/`tagBorder`, `:288`), main (13px, `weight`, `font`, ellipsised, `:290`) with sub (11.5px `var(--ink2)`, `:291`) and note (11.5px `noteColor`, `:292`), bar (120×6px track `rgba(255,255,255,0.08)`, fill `barColor` at `barPct`, `:294`), spark (80×24 svg, `:295`), meta (mono 11.5px tabular, right-aligned, `metaColor`, `:296`), pill (20px, mono 10.5px uppercase, dot 6px in `pillColor`, `pillBorder`, `box-shadow:pillGlow`, dot `animation:pillAnim`, `:297`), buttons (32px, radius 8, 12.5px/500, each with `color`/`border`, `:298`).

**Product counterpart.** `ui/src/design/glow/` holds `Bar.tsx`, `Card.tsx`, `Chip.tsx`, `Panel.tsx`, `Pill.tsx`, `Sparkline.tsx`, `Table.tsx`, `Empty.tsx`, `Button.tsx`, `StatChip.tsx` and others (`rtk ls ui/src/design/glow`, 8 names hidden by the listing's truncation). I found no composite named for the design's section-with-rows (unverified among the eight hidden names). The five surfaces below are each composed differently (`Panel`+`Table` for Ledger, `BlocksPanel` groups for History, a two-pane `Table`+dock for Debug, a nav rail for Settings), which is the drift this report records most often.

**Design-internal note to report upstream.** `SURF.settings.blurb` (`:1273`) reads *"Appearance, model providers, isolation defaults, integrations, policy, team, notifications."* and omits the three panels the same table draws (Spend and tool limits, Unattended runs, Context). `docs/research/2026-09-19-design-screen-inventory.md:111-115` repeats the blurb's list and misses the same three plus the panel order.

**Empty sentences.** Of the 19 sections below only two carry `empty`/`emptyText`: Insights *Tokens per day* and Settings *Team*. Every Ledger, History and Debug section, and eight of ten Settings panels, have none; the product has an `Empty` for every one of those surfaces (cited per section). Spec 016 item 10 already owns this for Ledger/History/Debug; it does not name Settings' eight.

---

## 2. Insights (`:1356–1368`) — product: `UnbuiltSurface` (`ui/src/components/UnbuiltSurface.tsx:56`, "phase 5")

Blurb (`:1268`): *"Observed metrics only. No forecasts."* The product draws one `Empty`: *"The Insights surface is not built in this tree yet"* with route `docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md section 6` (`UnbuiltSurface.tsx:87-94`). `insights_series` does not exist: `rtk grep -rn "insights_series\|fleet_graph\|fleet_events_since" crates ui/src` → no output.

### 2.1 "Cost per day, where reported" — `titleColor: var(--vi)`, no tint, no action, no empty

| row | main | bar | meta |
|---|---|---|---|
| 1–5 | `"Day " + d` (Day 1 … Day 5) | `barPct` 40% / 62% / 35% / 78% / 55%, `barColor: var(--grad)` | `$3.20` / `$4.90` / `$2.80` / `$6.20` / `$4.40`, `metaColor: var(--ink2)` |

Mark: **not built**; **needs measurement**; **honesty conflict** (denominator).
- Source that exists: `CostSnapshot.total_cost_usd` on `cost.updated` events (`crates/tervin-core/src/events.rs:218-232`), persisted (`docs/research/2026-09-19-design-parity.md:450-451` cites `block-engine/src/store.rs:352`). Snapshots are per-Thread cumulative totals, not deltas (spec 011 US2 says so correctly). Every ledger `cost_json` writer passes `None` (`crates/tervin-app/src/ledger.rs:239,298`, `work.rs:3851`, `mcp_server.rs:303,499`, `disclosure.rs:851`), so the Ledger is not a source.
- Coverage: `cost_reporting` is `Supported` on Claude Code (`crates/agent-runtime/src/claude/mod.rs:263`), `Partial` on Codex *"promises tokens and not money"* (`codex/runtime.rs:243`, test at `:1265`), `partial` on local (`local/mod.rs:417`), `unsupported` on ACP (`acp/mod.rs:235`). The title's *"where reported"* is right; the sub-line should name the excluded runtimes from these declarations rather than the design's hardcoded "Codex and LM Studio".
- Denominator: the bar is a proportion of nothing named. Honest form in the slot: bar = this day's cost over the highest day in the window, and the section sub or the first row's sub says so (*"bars are against the highest day shown, $6.20"*); a day whose only runtimes report no cost draws no bar and no `$0.00` (spec 011 US2 already has this rule).
- `barColor: var(--grad)` is a gradient on an idle bar. `CLAUDE.md` holds *"Gradient and glow encode state and focus only"* with `a_gradient_a_glow_or_a_blur_appears_only_under_a_live_state_selector` in `chrome.test.ts`. The design wins on pixels, so the spec must say how the test admits it (a `data-live`/state selector on the bar, or the bar is the one enumerated exception) rather than letting the build hit the test and quietly flatten it.

### 2.2 "Approval wait by deadline kind" — `titleColor: #F5B860`, no tint

| row | main | bar | meta |
|---|---|---|---|
| 1 | `ACP agent, waits indefinitely` | 72%, `#F5B860` | `median 2m 41s` (`var(--ink2)`) |
| 2 | `Claude Code hook, about 3.5s then fails open` | 9%, `#F0716B` | `median 2.9s` |

Mark: **not built**; sourceable now; **honesty conflict** (two of three kinds, unnamed denominator).
- Source: `gate_requests` table with `deadline_kind`, `requested_at`, `answered_at` (`crates/tervin-work/src/store.rs:926-940`, written at `:2667-2677`). `DeadlineKind` has **three** members, `NothingWaiting`, `AgentWaits`, and the fails-open kind (`crates/tervin-work/src/model.rs:418-432`); the design draws two. Population is board gates only; rules-engine command approvals are in-memory (parity audit `:443-445`, ruling R12) — the row set must say *"board gates"*.
- The 3.5 s is real: `HOLD_BUDGET = HOOK_TIMEOUT_SECS*1000 - 1500` with `HOOK_TIMEOUT_SECS = 5` (`crates/agent-runtime/src/claude/hooks.rs:55,75-76`); the main should read the constant, not a literal.
- Denominator: 72%/9% of what? Honest form: bar = share of requests of that kind over all board gate requests in the window (exhaustive by kind), meta keeps the median wait. Spec 011 US1 names the population but not what the bar is.

### 2.3 "Verdict outcomes" — `titleColor: #4ADE80`

| row | main | bar | meta |
|---|---|---|---|
| 1 | `Approved` | 64%, `#4ADE80` | `16` |
| 2 | `Sent back` | 28%, `#F5B860` | `7` |
| 3 | `Rejected` | 8%, `#F0716B` | `2` |

Mark: **not built**; sourceable now; honest as drawn.
- `Verdict = "approve" | "send_back" | "reject"` (`ui/src/lib/api.ts:4597`), `verdicts` table (`store.rs:911`), `Store::verdicts(task_id)` is per Task (`store.rs:2539`) so one project-wide query is missing. The three outcomes are exhaustive, so the percentages have a named denominator (all verdicts). Spec 011 US1 covers it.

### 2.4 "Tokens per day" — `titleColor: var(--mut)`, `rows: []`, `empty: true`

`emptyText: "No data yet. This series starts once a runtime reports tokens for a full day."`

Mark: **not built**; the empty sentence is honest; **needs a definition**.
- Source: `CostSnapshot.input_tokens/output_tokens/cache_read_tokens/cache_write_tokens` (`events.rs:218-230`); `ui/src/shell/TokenSparkline.tsx` draws a live series (parity audit `:447`); no per-day aggregation exists. "A full day" is undefined: propose a local calendar day with at least one `cost.updated` from a runtime whose `cost_reporting` is `Supported` or token-`Partial`, and the sub names which runtimes counted. Spec 011 US2 says deltas-not-totals, which is the right aggregation, but does not define the day.

---

## 3. Ledger (`:1388–1397`) — product: `ui/src/surfaces/ledger/LedgerSurface.tsx`, `useLedger.ts`

Blurb (`:1270`): *"Hash chained and append only. The check tells you nothing was altered after it was written. It is not a signature."* Product title line: *"One command or one agent turn, each row sealing the one before it."* and caveat *"Tamper-evident, not signed. Anything that can write this database can also reseal every row in it."* (`useLedger.ts:275-276`) — same claim, built.

### 3.1 "Chain check" — `titleColor: #4ADE80`, `border: rgba(74,222,128,.35)`, `bg: rgba(74,222,128,0.05)`, action `Verify` (`actColor: #4ADE80`, `actBorder: rgba(74,222,128,.4)`, toast *"Chain verified over 1,284 rows"*)

Row: `main: "Verified over 1,284 rows, head 9f2c41a"`, `sub: "Nothing was altered or removed after it was written. This is not a signature: anyone who can rewrite the whole file can rewrite the chain with it."`

Mark: **drift** (shape), **honesty conflict** (tint and sentence before a check; "removed"), **needs a small addition** (head hash).
- Built: `ledgerVerify()` walks the file (`api.ts:1675`; `crates/block-engine/src/run.rs:646-700`), result is `intact | broken | unsealable` with `checked` (`api.ts:1643-1661`); the product draws a seal `Pill` + detail from `lib/seal.ts`, a *Check seal* button, and an *Export* button disabled with a reason (`LedgerSurface.tsx:28-36`, `useLedger.ts:245-254`). Three outcomes vs the design's one sentence: spec 016 item 4 keeps the three and updates the design — correct.
- Head hash: `ledger_verify` returns no head; `SealedRun.hash` exists per row (`api.ts:1597`). Reading `ledger_recent(1)[0].hash` beside `ledger_verify()` can straddle a write. Propose `ledger_verify` return `head: { seq, hash }` of the last row it walked, drawn as the design's `head 9f2c41a` (first 7 hex).
- Tint: the design's section is green before anything was checked. Honest form in the slot: tint and `titleColor` follow `sealState` — none/`var(--mut)` while *not checked*, green on `intact`, amber on `broken`/`unsealable` (`lib/seal.ts` already has the four states).
- "or removed": a hash chain anchored at genesis (`run.rs:578-582`) detects an altered or removed row *between* the first row and the head, not a truncated tail (nothing outside the file anchors the head). Honest sub in the slot: *"No row between the first and row N was altered or removed. The tail cannot be proven present. This is not a signature: …"*. Nothing in the tree records a head anywhere outside the database (unverified: I did not grep for an external anchor; `run.rs:36` says the chain can be recomputed wholesale, which is the same limit).
- No `emptyText` in the design; the product has *"Nothing has run yet."* with a `pane.new` route (`useLedger.ts:255-258,289`). Keep in the slot.

### 3.2 "Entries" — `titleColor: var(--ink2)`, all rows `font: var(--mono)`

| tag (`tagColor` / `tagBorder`) | main | sub | meta |
|---|---|---|---|
| `Refused` (`#F0716B` / `rgba(240,113,107,.45)`) | `rm -rf ui-dist` | `Reviewer on Gemini CLI, you answered in 41s` | `10:42:10  9f2c41a` |
| `Observed` (`#F5B860` / `rgba(245,184,96,.45)`) | `git config user.email` | `Managed pane, Tervin could see it and not stop it` | `10:42:18  4b81d0e` |
| `Approved` (`#4ADE80` / `rgba(74,222,128,.4)`) | `git commit -m fix chain order` | `Coder on Claude Code, Touch ID confirmed` | `10:44:52  c07af13` |
| `Unattended` (`var(--mut)` / `var(--bd)`) | `cargo build --release` | `Classified moderate, ran without a prompt under policy` | `10:45:10  1de99b2` |

Mark: **drift** (six-column `Table` with Who / What they ran / When / Duration / What happened / Stoppable, search, seven filter chips, a count line — `useLedger.ts:294,129-160,170-174`, `LedgerSurface.tsx:41-102`), plus per-field:
- tag: `Refused` ← `gate: enforced_deny` or `outcome: refused`; `Observed` ← `gate: observed`; `Approved` ← `gate: enforced_allow` (`api.ts:1553-1561`, `GATE_LABEL` `:1689-1695`). **`Unattended` has no counterpart**: `ungated` is *"Nothing asked"*, the absence of a question (`:1685-1687`), and `enforced_allow` does not say whether a person or a rule answered. **Needs measurement**: who decided — propose a `decided_by` inside the sealed row (`"person" | "rule:<id>" | "runtime"`), or join `AuditRecord.authority` (`api.ts:533`) by `thread_id` + action; until then the fourth tag in the slot is `Not asked` for `ungated`, and `Unattended` is drawn only for a row whose decider is a rule.
- main: `SealedRun.intent` (`:1569`), built (mono, `LedgerSurface.tsx:87`).
- sub "Reviewer on Gemini CLI": runtime name is built (`AGENT_NAMES`, `useLedger.ts:19-29`); the **role is not on the row** (`SealedRun`, `api.ts:1564-1598`, has `task_id` but no role). Needs plumbing: join `tasks.role_id` through `task_id` (critic-rules §1 lists roles-into-the-trace-export as open). "you answered in 41s": `gate_requests.requested_at/answered_at` exist for board gates only (`store.rs:926-940`); command approvals are in memory (R12) — **needs measurement**: record the answer latency on the audit record or the run row. "Touch ID confirmed": Touch ID lives in `crates/tervin-app/src/macos.rs` and `commands.rs` (grep), nothing on `SealedRun` or `AuditRecord` names it — **needs measurement**: `authority` on the audit record carrying `touch_id`. "Managed pane, Tervin could see it and not stop it": built as the Stoppable column's `no` tooltip (`useLedger.ts:73-79`). "Classified moderate": `AuditRecord.risk` (`api.ts:535`) is on the audit, not the row.
- meta `10:42:10  9f2c41a`: `started_at` (built, `when()` `useLedger.ts:117-127`) + `hash[0..7]` (**not drawn**; spec 016 item 3 owns the seal column).
- The product's search, filters, count line and *Open Thread* button (`useLedger.ts:311-314`) are not in the design and must stay (nothing removed): put them in the section header beside the count chip.

---

## 4. History (`:1398–1405`) — product: `ui/src/surfaces/history/HistorySurface.tsx`, `useHistory.ts`

Blurb (`:1271`): *"Blocks and prompts, searchable months later."* One section, `"Blocks and prompts"`, `titleColor: var(--ink2)`, all rows mono, no empty text.

| tag (`tagColor` / `tagBorder`) | main | meta (`metaColor`) |
|---|---|---|
| `Block` (`#22D3EE` / `rgba(34,211,238,.4)`) | `pnpm exec vitest run ui/src/design` | `exit 0   2m ago` (`#4ADE80`) |
| `Block` | `cargo test -p terminal-core` | `exit 101   18m ago` (`#F0716B`) |
| `Prompt` (`#8B5CF6` / `rgba(139,92,246,.4)`) | `Split classify.rs so the gate is testable on its own` | `22m ago` (`var(--mut)`) |
| `Commit` (`#4ADE80` / `rgba(74,222,128,.4)`) | `c07af13 fix chain order` | `31m ago` |

Marks:
- Block rows: **built / drift**. `BlockSummary.command/exit_code/started_at/status` (`api.ts:45-67`); `BlocksPanel` draws `exit N` (`ui/src/components/BlocksPanel.tsx:859-860`) and duration (`:783`); sessions grouped by pane/project/branch/day with an absolute clock range (`useHistory.ts:342-367,353-354`). The design's relative `2m ago` with the absolute in a `title` is the drift; `formatElapsed` is already imported (`BlocksPanel.tsx:47`). `metaColor` by exit code is sourceable.
- Prompt rows: **built / drift**. `promptsSearch(text, 200)` (`ui/src/components/PromptHistory.tsx:62`), behind a `Segmented` Commands/Prompts switch (`HistorySurface.tsx:25`, `useHistory.ts:310-314`). The design interleaves. Spec 016 item 2 writes *"or ratify the segmented switch"* — critic-rules §2 says that is a finding: the design wins; the switch becomes the design's tags as filters on one time-ordered list.
- Commit row: **not built, silent** (spec 016 item 1). `gitLog(limit)` → `Commit[]` exists (`api.ts:1989`) and has one caller, the palette (`ui/src/components/CommandPalette.tsx:344`). Buildable now; the row's `go` should open Review at that commit.
- Product-only things that must stay in the slot (nothing removed): search over command *and output*, chips All/Failed/Slow/Noted/Bookmarked/This project/tags, host select, the count line that names the page cap (`useHistory.ts:247-279,389-412`), the About panel's facts and five slowest (`:282-296`), and the two empty sentences (`HistorySurface.tsx:75-80`).

---

## 5. Debug (`:1406–1419`) — product: `ui/src/surfaces/debug/DebugSurface.tsx`, `useDebug.ts`

Blurb (`:1272`): *"Diagnostics, the log feed, renderer and daemon state."*

### 5.1 "Diagnostics" — `titleColor: var(--ink2)`

| main | pill / meta / sub |
|---|---|
| `Daemon` | pill `Connected` (`#4ADE80` / `rgba(74,222,128,.4)`, glow `none`, anim `none`) |
| `Renderer` | meta `WebGL, 60fps, 0 dropped` (`var(--ink2)`) |
| `PTY host` | meta `3 panes, 0 orphaned` |
| `docker` | pill `Found` (`#4ADE80`), sub `runsc runtime not reported, gVisor unavailable` |

The product's "Diagnostics" dock is compiler diagnostics from `ParsedDiagnostic` grouped by severity (`useDebug.ts:311-329`, `DebugSurface.tsx:78-145`) plus a stated-progress strip (`:151-172`); the design's is a health panel. **Drift in what the word means**; both must exist (nothing removed): the health panel takes the design's slot and the compiler dock keeps its own section.

- **Daemon** — **needs measurement**. The window knows per pane that a supervisor was lost (`store.ts:294 supervisorLost`, event `pane://supervisor-lost`); nothing in `api.ts` asks the daemon whether it is reachable (`rtk grep "Request::Panes|daemon_status|supervisor_status"` over `crates/tervin-app/src` and `api.ts` → only `tmux_cc.rs:363`). The daemon answers `ControlMessage::List` with `Panes { panes: Vec<PaneStatus> }` (`crates/terminal-core/src/daemon/protocol.rs:154-156`), `PaneStatus { pane_id, alive }` (`:268-272`). Propose a `daemon_status` IPC that sends `List` and returns `{ reachable, socket, panes }`; pill `Connected` only after the reply arrived, `Not reachable` (amber) on a failed round trip, `No daemon` (muted) when this window spawned in-process PTYs.
- **Renderer** — name **built elsewhere**: `attachedRenderers()` (`ui/src/components/TerminalPane.tsx:2308`) and `rendererFellBack()` (`ui/src/lib/renderer.ts:299`), drawn in Appearance (`appearance.tsx:933-937`, `useSettings.ts:291-313`). `60fps, 0 dropped` — **needs measurement**: no frame counter exists (`grep "\bfps\b|dropped frame|frameDrop" ui/src` → none; every `requestAnimationFrame` hit is a focus/scroll helper). Propose, per attached xterm: subscribe to `term.onRender` and sample `requestAnimationFrame` timestamps while output is flowing; a gap over 2× the baseline interval measured during the first second of output counts as a late frame; report over a named window (*"58 frames/s over the last 60 s, 3 late"*) and *"idle, nothing to measure"* when no output arrived, because an idle terminal renders nothing and "60fps" over it is not a measurement. Spec 016 item 5 drops both numbers (*"no frame counter or orphan count claimed"*) — a finding under critic-rules §2.
- **PTY host** — pane count **built** (`useDebug.ts:303` already walks `s.panes`). `0 orphaned` — **needs measurement**: orphaned = held by the daemon ∧ `alive` ∧ not attached by this window, from the same `List` reply; the form must say *"not attached by this window"* because another window's attachments are unknown.
- **docker** — **not built**. *"Phase 3 deliberately makes no Docker or runsc observation"* (`crates/tervin-app/src/work.rs:3350-3353`; launch offers Worktree only, Container/gVisor `unmet`, `:3763`). Spec 008 FR-001/002 adds `isolation_probe` through `binaries`; pill `Found` only after `binaries` resolved docker, the sub only after `docker info` answered, and `Located::Unproven` draws *"could not check"*.

### 5.2 "Log feed" — `titleColor: var(--mut)`, rows `font: var(--mono)`, `weight: "400"`

```
10:45:12  INFO   supervisor: pane 3 attached
10:45:14  WARN   acp: gemini adapter reconnecting
10:45:15  INFO   ledger: appended 1de99b2
10:45:19  ERROR  wdio: tauri service timed out after 120s
```

Mark: **built / drift**, **partial source**. The product keeps the last `MAX_LOG_LINES` window-side lines with sources `thread | adapter | pty` (`ui/src/lib/logfeed.ts:38,49`), severity pills, chips, a text filter, a *behind* indicator and a `Table` (Time / Event / Severity / Message / Payload, `useDebug.ts:302`). The design's lines are host-side (`supervisor`, `acp`, `ledger`); no host→window log stream exists (`ui_log` is window→host, `api.ts` invoke list). Propose a bounded `log://line` event from a `tracing` layer in `tervin-app`, adding a `host` source; `wdio` is the e2e harness and will not appear in the product. The design's mono single line is the pixel target; the pills/filters/behind controls stay in the section header (nothing removed). No `emptyText` in the design; the product has five (`useDebug.ts:243-269`).

---

## 6. Settings (`:1420–1470`) — product: `ui/src/surfaces/settings/*.tsx`

**Shape.** The design is one scrolling page of ten panels in this order: Appearance, Model providers, Isolation defaults, Spend and tool limits, Unattended runs, Context, Team, Notifications, Policy, Integrations (`:1421,1426,1432,1438,1444,1451,1456,1457,1462,1464`). The product is a nine-row nav rail — Appearance, Model providers, Isolation defaults, Integrations, Policy, Team, Notifications, Board rules, Advanced (`useSettings.ts:107-150`) — argued at `SettingsSurface.tsx:12-33` (*"half of these sections ask the host a question when they mount"*). **The rail is a deliberate deviation and spec 016 has no item for it** (its table `:7-23` lists Settings items 6–9 only). `useSettings.ts:14-15` states a false premise: *"The design draws Appearance, Model providers, Isolation defaults, Integrations, Policy, Team, Notifications and Board rules, in that order"* — the design file has no Board rules panel and a different order. Honest form: the design's stacked page in the design's order, each panel reading on scroll-into-view (`IntersectionObserver`) so the mount-cost argument is answered rather than used to keep the rail; plus an eleventh *Advanced* panel the design does not draw, holding the nine groups (`useSettings.ts:181-195`: Roles, Keyboard, Shell integration, Agents, Bridge, Hosts, Ledger, macOS, About) and Board rules' absence, because nothing may be removed.

### 6.1 "Appearance" — `titleColor: var(--ink2)`

| main | sub | meta / pill |
|---|---|---|
| `Chrome` | `Glow is the default. Graphite and Paper are the flat chromes, same layout with the glow tokens at none.` | pill `Glow` (`#8B5CF6` / `rgba(139,92,246,.4)`) |
| `Terminal font size` | — | meta `14px` |
| `Terminal palette` | — | meta `Tervin Dark` |

Mark: **built / drift**. The product's `AppearanceSection` is ~20 controls: chrome (`appearance.tsx:76`), follow the system (`:170`), terminal palette (`:266`), terminal font (`:391-404`), size (`:491`), line height (`:502`), cursor (`:506`), translucency (`:586`), blinking cursor, copy on select, jump to bottom, bells, keyboard hint bar, scrollback, ligatures, reopen last session, paste history, accessibility, layout, prompt editing, renderer (`:937`), plus the Terminal profiles group (`useSettings.ts:167-175`). `Tervin Dark` is a real palette (`ui/src/design/themes.custom.test.ts:227`). The design's three rows are summaries; the honest composition is the design's row as the summary line with the product's control on the same row (the `meta`/`pill` slot becomes the control), and the seventeen rows the design does not draw follow in the same panel.

### 6.2 "Model providers" — `titleColor: var(--ink2)`

| main | sub | pill |
|---|---|---|
| `Anthropic` | `Reached api.anthropic.com, 6 models listed, 09:41` | `Connected` (`#4ADE80` / `rgba(74,222,128,.4)`) |
| `OpenAI` | `No key set. codex not found on PATH either.` | `No key` (`#F0716B` / `rgba(240,113,107,.4)`) |
| `Google` | `Reached generativelanguage.googleapis.com, 4 models listed, 09:41` | `Connected` |
| `Local` | `LM Studio at 127.0.0.1:1234 answered with 2 models. Ollama not answering on 11434.` | `Partial` (`#F5B860` / `rgba(245,184,96,.4)`) |

Product: absence — *"The Model providers settings are not built in this tree yet"* with line *"Phase 4 brings providers: Anthropic, OpenAI, Google and the local endpoints, each with a key and what it answered."* (`useSettings.ts:110-117`, `strings.ts:1604-1606`).
- `Local` — **built elsewhere / drift**: the local adapter probes `GET /v1/models` on nine loopback endpoints at startup (`crates/tervin-app/tests/nothing_leaves_this_machine.rs:14`, `capability_surface.rs:666` names `local-11434`), the result is the *Discovered runtimes* list under Advanced → Agents (`agents.tsx:222-293`) with a *Look again* control (`:220`) and *Add a model endpoint* (`:979-1064`). The design's sub form (*answered with N models*, *not answering on PORT*) is the honest observed form; it belongs in this panel.
- `Anthropic`, `Google` — **not built**; **honesty conflict**: nothing in the tree contacts `api.anthropic.com` or `generativelanguage.googleapis.com` (grep over `crates` → no non-test hit), and spec 009's edge case says the host CLIs manage their own sign-in. Honest form in the slot: pill `Not tested` (muted) with sub *"Claude Code manages its own sign-in; Tervin does not read it. Test connection sends one request to api.anthropic.com"*, and `Connected` only after `provider_test` answered with a timestamp (spec 009 FR-003, US2) — the design's *"6 models listed, 09:41"* is exactly that form once observed.
- `OpenAI` — **not built**; *"codex not found on PATH either"* is sourceable now from `Discovery.available/notes` through `binaries` (`api.ts:609-617`).
- The design draws no row for Muse; spec 009 US1 maps *Meta → Muse*. A row the table has and the panel lacks is a gap in spec 009 (it should list the panel's rows and add Muse's).

### 6.3 "Isolation defaults" — `titleColor: var(--ink2)`

| main | sub | meta |
|---|---|---|
| `Default tier` | — | `Worktree` |
| `Container image` | `No image set. Tervin ships none.` | — |
| mono `Mounts: the worktree, the runtime config directory, git identity as environment` | `Nothing else is mounted.` | — |
| `docker and runsc` | `docker found. runsc runtime not reported by docker, so gVisor cannot be chosen.` | — |

Product: absence (`useSettings.ts:118-123`, line `strings.ts:1608-1609`). Launch: Worktree only; Container and gVisor `unmet` with *"Phase 4 adds Container and gVisor isolation; this build launches only in a worktree."* (`work.rs:3352-3353,3763`).
- `Default tier` — **honesty**: today the honest meta is *"Worktree, the only tier this build launches"* (sourceable from `IsolationOption.unmet`); a choice appears with spec 008 US3.
- `Container image` — **not built** (spec 008 US3); the sub is already the honest absence.
- `Mounts` — **not built**; **honesty**: before a container ever launched this is a plan, not an observation. Honest form: *"will mount …"* from `launch_preview` and *"mounted …"* from the Ledger row after (spec 008 FR-003 records mounts in the row).
- `docker and runsc` — **not built**; needs `isolation_probe` (spec 008 FR-001/002) with the `Located` arms; *"could not check"* for `Unproven`.

### 6.4 "Spend and tool limits" — `titleColor: #F5B860`, `border: rgba(245,184,96,.28)` (no `bg`)

| main | sub | meta |
|---|---|---|
| `Cap per run` | `An agent that reaches its cap pauses and asks. It does not stop silently.` | `$5.00` |
| `Cap per day, whole workspace` | `Counted only over runtimes that report cost. Codex and LM Studio report none, so their spend is not in this figure.` | `$40.00` |
| `Wall clock per run` | `A run past this is flagged as stalled on the graph rather than killed.` | `45 min` |
| `Tools an agent may call without asking` | `read, grep, test, build. Everything else goes through Tervin Rules.` | `4 of 11` |

Product: nothing (no section, no setting; `grep -i "budget|spend|cap_per|wall_clock|stalled"` over `crates` finds only `HOLD_BUDGET` in `hooks.rs`). Spec 016 item 6 owns it as *"observed and advisory"*. Per row:
- `Cap per run` — **not built**; **honesty**: *"pauses and asks"* is enforceable only where the gate is. Claude Code reports cost per turn (`cost_reporting: Supported`) and the hook can `deny`/`defer` the next tool call once the total passes the cap — an enforceable pause on that host; on ACP the request can be held; on Codex (`native_permission_bridge: Unsupported`, parity audit `:318-319`) it is observed only. The sub must name enforceability per runtime; spec 016 item 6 says "advisory" for all and loses the one host where it is a gate.
- `Cap per day` — **not built**; the caveat is honest; the excluded list must come from the adapters' `cost_reporting` declarations (`claude/mod.rs:263`, `codex/runtime.rs:243`, `local/mod.rs:417`, `acp/mod.rs:235`), not a literal.
- `Wall clock per run` — **needs measurement**: Thread start times exist (`threads_recent`); the *stalled* flag is the graph's (spec 010) and nothing draws it today.
- `Tools an agent may call without asking` — **honesty conflict**: no catalogue of 11 tools exists. What exists: `PolicyRule.effect ∈ {allow, require_approval, deny}` (`api.ts:516-523`) and per-Thread `SessionMetadata.tools` (`api.ts:847`). Honest form in the slot: meta *"N allow rules of M in force"* from `rulesList()`, sub naming the allow rules and *"enforceable on ACP and Claude Code; observed on Codex"*.

### 6.5 "Unattended runs" — `titleColor: var(--vi)`, `border: rgba(139,92,246,.3)`, action `Add trigger` (`actColor: var(--cy)`, toast *"A trigger needs a spec, an agent and a branch, same as a Task"*)

| tag | main | sub | pill |
|---|---|---|---|
| `schedule` (`var(--vi)` / `rgba(139,92,246,.4)`) | `Nightly at 02:00, run the approved backlog` | `Headless. Verdicts wait for you in the morning; nothing merges unattended.` | `on` (`#4ADE80`) |
| `webhook` (violet) | `On a failing check on main, launch a Coder` | `Fires from the GitHub App. The run still faces the gate.` | `on` |
| `webhook` (`var(--mut)` / `var(--bd)`) | `On a review comment, reopen the Thread that wrote the line` | `Off. Needs the GitHub App's review scope, which is not granted.` | `off` (`#7C7E8C` / `var(--bd)`) |
| — | `Loop guard` | `At most 10 actions per rule per minute. A rule that trips the guard turns itself off and says so here.` | — |

Product: triggers exist and are regex-over-output with actions `highlight | notify | capture | run | start_thread{prompt, attach_output}` (`api.ts:3043-3060`), global or `.tervin/` project source gated on consent (`:3069-3094`), edited in `ui/src/components/Triggers.tsx` under Policy → Triggers (`useSettings.ts:177-179`). Spec 016 item 7 says "not built" flat.
- `schedule`, `webhook` — **not built**; webhooks need the GitHub adapter (spec 015 US1). The third row's *Off … scope not granted* is the honest pattern.
- Existing output triggers — **drift in place**: they are "what starts without being typed" (`strings.ts:1615`) and belong in this panel with tag `output`, pill from `enabled`/`in_force`, and `TriggerProblem.sentence` as the sub (`api.ts:3063-3067`).
- `Loop guard` — **needs measurement**: no rate limit found (`grep "per minute|rate|storm"` over `block-engine/src/trigger.rs` → doc lines only; `TriggerSet` carries `max_enabled`/`max_stored`, a bound on count not on rate). Source: count dispatches per trigger id per minute where `BlockEvent::TriggerFired` is handled; on trip set `enabled=false` and add a `TriggerProblem` — the slot the design's *"says so here"* already has.

### 6.6 "Context" — `titleColor: var(--ink2)`

| main | sub | meta |
|---|---|---|
| mono `AGENTS.md` | `Read by every agent at the start of a run. 84 lines, last edited 3 days ago.` | `in repo` |
| mono `.tervin/skills/` | `6 skills promoted from past runs. A skill is a note that earned its place by being reused; Tervin never writes one without asking.` | `6 skills` |
| `What an agent is told` | `The spec, AGENTS.md, the skills you promoted, and the files it opened. Nothing from another Task's Thread.` | — |

Product: *Project instructions* group under Advanced → Agents (`agents.tsx:38-39`), from `projectInstructions()` (`api.ts:2182`) → `DiscoveredInstructions.files: InstructionFile { path, kind, scope, bytes }` (`api.ts:760-803`) and a `Readership` per runtime: `native{evidence} | ignored | injectable | unknown` (`:773-782`; evidence strings in `crates/agent-runtime/src/instructions.rs:219-255`). `ContextBundle` is what a handoff carries (`api.ts:2222-2250`). Spec 016 item 8 owns this panel from `ContextInspector`/`ContextBundle`.
- `AGENTS.md` — **built elsewhere / drift**; **honesty**: *"Read by every agent"* is false — Gemini CLI *"is not known to read AGENTS.md"* (`instructions.rs:255`), Codex reads it natively (`:220`). Honest sub: the readership per runtime from `Readership`. `bytes` exists, lines and mtime do not (`InstructionFile`, `api.ts:760-765`) — add `modified_at` or draw bytes.
- `.tervin/skills/` — **not built, nothing in the tree** (`grep "\.tervin/skills" crates` → none), and **no spec owns it**: spec 014 names `.tervin/memory/<project>.md` (`specs/014-knowledge-memory/spec.md` US3), not skills. Finding for spec 014: either own `.tervin/skills/` (promotion needs the "never writes one without asking" consent path, which is a `.tervin/` write and must clear `no_route_here_writes_or_runs_anything`'s argument) or the row draws the absence *"No skills directory; memory notes are spec 014's nearest thing"* in the slot.
- `What an agent is told` — **partially sourceable**: the launch composes the Task's prompt, the Role's instructions and the spec hash (`SealedRun.spec_hash`, `api.ts:1593`; `review-roles-ipc.md:116-117` says the Ledger's sealed prompt is the record of what ran). *"Nothing from another Task's Thread"* is true of Tervin's composition and unknowable about what the runtime reads itself; honest sub names the composition and adds *"the runtime also reads its own files"* from the readership table.

### 6.7 "Team" — `titleColor: var(--mut)`, `rows: []`, `empty: true`

`emptyText: "No identity provider connected, nothing observed. SSO, SCIM and the role table stay unconfigured until a sign-in has happened."`

Product: absence *"The Team settings are not built in this tree yet"* (`useSettings.ts:131-136`, line `strings.ts:1617-1618`). Mark: **honesty conflict** on the sentence — *"nothing observed"* reports a probe that never ran (parity audit `:529`). Honest form in the designed slot (the empty panel, muted title): *"Team is not built in this tree yet. Single sign-on, provisioning and roles arrive with spec 015; nothing has been probed."* Spec 016 item 9 and spec 015 US4 already say this; keep the design's panel and emptiness, change only the words.

### 6.8 "Notifications" — `titleColor: var(--ink2)`

| main | meta (`var(--ink2)`) |
|---|---|
| `Approval requested` | `Desktop on   Email off   Slack: no webhook set` |
| `Run failed` | `Desktop on   Email off   Slack: no webhook set` |
| `Gate refused a command` | `Desktop on   Email off   Slack: no webhook set` |

Product: the macOS notification rows with three switches, `NotificationPrefs { long_command, approval, thread_end }` (`crates/tervin-app/src/macos.rs:1526-1534`, `api.ts:1493-1500`), the system authorisation notice (`macos.tsx:191-195`), and an `Empty` naming the matrix as unbuilt (`SettingsSurface.tsx:175-192`). Mark: **drift** (event vocabulary) + **not built** (two channels):
- `Approval requested` — **built** on the desktop channel (`approval`); Email and Slack **not built** (spec 015 US2/US3); *"Desktop on"* must read `authorisation` — `refused` draws *"Desktop: macOS refused delivery"*.
- `Run failed` — **partial**: `thread_end` fires on any terminal state. Either split the pref or the row says *"Thread ended (any state)"*.
- `Gate refused a command` — **not built**: no pref for a refusal; add `gate_refused` to `NotificationPrefs`.
- The product's `long_command` row has no design row; keep it (nothing removed).

### 6.9 "Policy" — `titleColor: var(--ink2)`, action `Open in editor` (`actColor: var(--cy)`, toast *"Opened .tervin/policy.yaml, editing is outside Tervin"*)

Row: mono `main: ".tervin/policy.yaml"`, `sub: "Read only. Consent is recorded against a digest of the bytes you were shown."`

Product: `DisclosureField` + `RulesSection` (clipboard-writes choice, policy rules from `rulesList()`, audit log `auditRecent(60)`; `rules.tsx:44-227`) + the Triggers group. `rules_list` returns `state.rules.rules()` (`commands.rs:2390-2391`); `rules_add`/`rules_remove` unwired (critic-rules §1). No `policy.yaml` exists (`grep "policy.yaml"` over `rules-engine`, `tervin-app`, `block-engine` → none). Mark: **drift** + **honesty conflict**. What is real and digest-shaped: `.tervin/` consent against a digest of the listing shown (`workspaceDirConsent(granted, digest)`, `api.ts:3011-3019`; `block-engine/src/workspace_dir.rs:181-183`) and spec approval against a digest of the file (`useSpecs`, parity audit `:507`). Honest form in the slot: main = where rules actually persist (see §10 — not verified), sub *"Rules below run in evaluation order. A `.tervin/` that arrives with a clone runs only after you consent to a digest of the listing you were shown."*, the action `Open in editor` → `open_path`/`reveal_path` IPC (exist) on the real file, or dropped if rules are not a file. Spec 006 FR-002 covers the text replacement.

### 6.10 "Integrations" — `titleColor: var(--ink2)`

| main | sub | pill |
|---|---|---|
| `GitHub App` | `Installed on QuintinBotes/tervin. Sends to github.com.` | `Connected` (`#4ADE80`) |
| `Slack webhook` | `No webhook set.` | `Off` (`var(--mut)` / `var(--bd)`) |
| `Board sync` | `Jira, Linear, Asana, Monday, ClickUp, Trello, GitLab. None connected.` | `Off` |
| `MCP connectors` | `filesystem, postgres, fetch. All local.` | `3 registered` (`#22D3EE` / `rgba(34,211,238,.4)`) |

Product: absence (`useSettings.ts:124-129`). GitHub, Slack, trackers: nothing (`grep -i "github app|slack|webhook|jira|sso|scim"` over `crates` → none). MCP: `McpConfigFile { path, kind, servers (names only), error }` (`api.ts:790-796`) via `projectInstructions`, the *MCP servers* group under Advanced → Agents (`agents.tsx:461-462`), Tervin's own MCP server (`:651-673`), and live `SessionMetadata.mcp_servers { name, status }` (`api.ts:848`).
- `GitHub App` — **not built**; **honesty conflict**: `Connected` from configuration. Spec 015 US1/FR-003: `Connected` only after `test()` answered, with the timestamp in the sub.
- `Slack webhook`, `Board sync` — **not built**; the `Off` form is honest as drawn.
- `MCP connectors` — **built elsewhere / drift**; **honesty**: *"3 registered"* is sourceable (names across config files); *"All local"* is not — commands are *"deliberately never read"* (`api.ts:793`). Honest sub: the names and which file each came from; *"local"* only once a session reported `status` (`:848`).

---

## 7. Cross-cutting findings (actionable)

1. **Spec 016 has no item for the Settings rail.** File `specs/016-design-parity/spec.md` table. Write: *item 18 — Settings: one stacked page in the design's panel order (Appearance, Model providers, Isolation defaults, Spend and tool limits, Unattended runs, Context, Team, Notifications, Policy, Integrations), reads on scroll-into-view; plus an Advanced panel the design does not draw for the nine groups and Board rules' absence; test: panels in that order, every Advanced group still reachable.* Evidence: `SettingsSurface.tsx:12-33` (rail argued), `useSettings.ts:14-15` (false premise about the design's order and a "Board rules" panel the design file does not have), `Tervin.dc.html:1420-1470`.
2. **Spec 016 item 5 drops two designed numbers.** Write instead: *Renderer frames per second and late frames measured per attached xterm from `term.onRender` + `requestAnimationFrame` gaps over a named window, "idle" when no output; orphaned panes from the daemon's `List` reply minus this window's attachments; both drawn in the design's meta slot.* Evidence: no counter in `ui/src` (grep), `protocol.rs:154-156,268-272`.
3. **Spec 016 item 2 offers to "ratify the segmented switch".** Write: *one time-ordered list with the design's Block/Prompt/Commit tags as filters; the switch goes.* Evidence: critic-rules §2; `HistorySurface.tsx:25`.
4. **Spec 016 item 11 is stale.** The gutter side was decided (left, `TODO.md:153`, `bc99974`); remove the item or mark it done.
5. **Spec 016 item 6 says "advisory" for all runtimes.** Write the per-runtime enforceability: a per-run cap is a real gate on Claude Code (hook `deny` on the next tool call after the cost total passes the cap) and on ACP (held request), observed on Codex; the day cap is advisory; "tools without asking" is `N allow rules of M`. Evidence: `claude/mod.rs:263`, `codex/runtime.rs:243`, `acp/mod.rs:235`, `api.ts:516-523`.
6. **Spec 016 item 7 ("Unattended runs — not built") misses what exists.** Output triggers (`api.ts:3043-3094`, `Triggers.tsx`) belong in the panel with tag `output`; add the loop-guard measurement (dispatch count per trigger per minute, trip → `enabled=false` + `TriggerProblem`).
7. **Spec 016 item 10 names six surfaces and not Settings.** Eight of ten Settings panels have no `emptyText` (`:1421-1469`); add Settings.
8. **Spec 011 defines no bar denominators and no "full day".** Write: cost bar against the highest day shown (named in the sub); approval-wait bar = share of board gate requests by kind; verdict bar = share of all verdicts; "full day" = local calendar day with ≥1 `cost.updated` from a token-reporting runtime. Also: `barColor: var(--grad)` on an idle bar must be reconciled with `a_gradient_a_glow_or_a_blur_appears_only_under_a_live_state_selector` (`chrome.test.ts`) in the spec, not at build time. Evidence: `Tervin.dc.html:1357-1366`, `events.rs:218-232`.
9. **Spec 011 US1 should read the hook constant.** The design's *"about 3.5s"* is `HOLD_BUDGET` (`hooks.rs:55,75-76`); draw the constant.
10. **Spec 009 does not list the panel's rows and lacks Muse.** Write the four designed rows plus a Muse row, the honest pre-test state (`Not tested`, *"the CLI manages its own sign-in"*), and that the Local row moves from Advanced → Agents (`agents.tsx:222,979`) into this panel. Evidence: `Tervin.dc.html:1426-1431`.
11. **Spec 008 US3 should state the Isolation panel's four rows and their honest forms today** (*"Worktree, the only tier this build launches"*; mounts as *will mount* from the preview / *mounted* from the Ledger row). Evidence: `work.rs:3352-3353,3763`.
12. **Spec 015 US2 should name the three designed events** (Approval requested, Run failed, Gate refused a command) against the product's three prefs (`macos.rs:1526-1534`), adding `gate_refused`, splitting or renaming `thread_end`, and keeping `long_command`.
13. **Spec 015 US1 should say what the GitHub row's sub reads before a test** and that *"All local"* on MCP connectors is not observable (`api.ts:793`).
14. **Spec 006 FR-002 should name the real store** the Policy row's `main` draws, and reuse the `.tervin/` digest-consent sentence (`api.ts:3011-3019`) as the honest *"digest of the bytes you were shown"*.
15. **Spec 014 does not own `.tervin/skills/`** and the design draws it (`:1453`). Either add it (with the consent path for a `.tervin/` write) or the row draws the absence; today the panel would show a directory nothing creates.
16. **The Ledger's `Unattended` tag needs a decider on the row.** No spec owns it. Write (spec 016 item 3's neighbour): *a `decided_by` inside the seal, or an audit join; until then `Not asked` for `ungated`.* Evidence: `api.ts:1553-1561,1685-1695`.
17. **The Ledger's "Reviewer on …", "you answered in 41s", "Touch ID confirmed" need three fields nothing records**: role via `task_id → tasks.role_id`, answer latency on the audit record or row, `authority: touch_id`. Evidence: `SealedRun` (`api.ts:1564-1598`), `AuditRecord.authority` (`:533`).
18. **The Chain check's green tint and "or removed" over-claim.** Tint follows `sealState`; the sub says the tail cannot be proven present. Evidence: `run.rs:578-582,646-700`, `lib/seal.ts`.
19. **The design's own Settings blurb omits three panels** (`:1273`) — report upstream with spec 016 item 17.

---

## 8. Row-count summary

| surface | sections | rows | built | drift | not built | needs measurement | honesty conflict |
|---|---|---|---|---|---|---|---|
| Insights | 4 | 10 + 1 empty | 0 | 0 | 4 sections | 2 (cost per day aggregation, full-day rule) | 2 (bar denominators ×2; gradient on idle bar) |
| Ledger | 2 | 5 | 2 (check, caveat) | 2 (shape, table) | 1 (seal column) | 4 (head hash, decider, latency, Touch ID; role) | 2 (tint/sentence, Unattended) |
| History | 1 | 4 | 2 (Block, Prompt data) | 2 (interleave, relative time) | 1 (Commit) | 0 | 0 |
| Debug | 2 | 8 | 2 (pane count, log feed) | 2 (dock meaning, feed shape) | 1 (docker) | 4 (daemon reachability, fps/late frames, orphans, host log) | 0 |
| Settings | 10 | 32 + 1 empty | ~6 (Appearance, approval notify, Local, MCP names, AGENTS.md, output triggers) | 7 (location/shape) | ~17 | 4 (loop guard, wall clock, mtime, decider) | 7 (Connected ×2, Team text, caps, "All local", "Read by every agent", policy.yaml) |

---

## 9. Commands run (for reproduction)

- `grep -n "panels" …/Tervin.dc.html` → `:1261,1287,1472`; the table read verbatim at `:1255-1494`; renderer at `:274-303`.
- `rtk grep -rn "insights_series\|fleet_graph\|fleet_events_since" crates ui/src` → empty.
- `rtk grep -rn "cost_json" crates/tervin-app/src crates/tervin-work/src` → six `None` writers plus `work.rs:932` read.
- `rtk grep -rn "cost_reporting" crates/agent-runtime/src` → the four declarations cited.
- `grep -rn -i "docker\|runsc\|gvisor" crates --include='*.rs'` → classifier, tests, `work.rs:3350-3353,3763` only.
- `grep -rn -i "github app\|slack\|webhook\|jira\|\bsso\b\|scim\|identity provider" crates --include='*.rs'` → none.
- `grep -rn "requestAnimationFrame\|\bfps\b\|dropped frame\|frameDrop" ui/src` (non-test) → focus/scroll helpers only.
- `rtk grep -rn "AGENTS.md\|\.tervin/skills\|fn project_instructions" crates --include='*.rs'` → `instructions.rs` lines; no `.tervin/skills`.
- `rtk grep -n "pub struct PaneStatus" -A 14 crates/terminal-core/src/daemon/protocol.rs` → `{ pane_id, alive }`.
- `rtk grep -rn "pub enum DeadlineKind" -A 14 crates/tervin-work/src/model.rs` → three members.
- `rtk grep -n "const HOOK_TIMEOUT_SECS" crates/agent-runtime/src/claude/hooks.rs` → `5`.

---

## 10. Not verified

- Where `rules_engine::PolicyRule`s persist on disk (the honest `main` for the Policy row): `rules_list` reads `state.rules.rules()` (`commands.rs:2390-2391`) and `policy.rs` holds the struct; I did not read `policy.rs` for a file path.
- Whether one of the eight `ui/src/design/glow` files the listing truncated is a section/row composite matching the design's renderer.
- Whether any external anchor for the ledger head exists (I only read `run.rs`'s own statements); the "tail cannot be proven present" claim rests on the chain being self-contained.
- Whether `block-engine` rate-limits trigger dispatch anywhere other than `trigger.rs` (two files grepped).
- `Discovery.notes` wording for the local endpoints (whether it already says *"answered with N models"*); I cited the probe, not the sentence.
- The precise `mtime` availability for instruction files: `InstructionFile` has `bytes` only in `api.ts`; the Rust side was not read.
- Spec 010's stalled flag and spec 005's role plumbing were not read; cited through critic-rules §1 and the parity audit.
