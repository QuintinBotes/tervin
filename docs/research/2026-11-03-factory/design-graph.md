# The orchestration graph dock, extracted from the design to the T

Source: `docs/superpowers/specs/assets/claude-design/Tervin.dc.html` at commit `adfdf4a`
(2026-09-20, "The design file is the one the owner is editing"; 1566 lines). The previous
revision `8e3f446` (2026-09-02) was 1100 lines; `git show adfdf4a^:… | sed -n 735,742p` shows
it drew **two** views (`["Threads","Roles"]`), an "Orchestration graph" heading (old :310) and an
Auto-follow switch (old :316-317). **The product was built against that old revision**, which is
why every `Tervin.dc.html:3xx` anchor in `Dock.tsx`, `Graph.tsx`, `glow.css` and
`dock.dom.test.tsx` now points at the wrong lines (see §3). All line numbers below are the
current file unless marked "old".

Read-only; nothing in any repository was modified. Verification method per fact: `path:line`
or a command and its output.

## 0. One fact that governs the whole extract: what the markup draws vs what the script computes

The artboard is markup (`:1-474`) plus a script (`:475-1566`). The script computes several
dock props that **no template hole in the markup reads** (verified with
`sed -n 1,474p … | grep -c '{{ <prop>'` = 0 for each):

| Computed, not rendered | Script line | What it would draw |
|---|---|---|
| `V.legend` | :866-874 | the per-view legend (Agent/Tool call/Gate/Join/You; Planner…Reviewer; Running/Waiting on you/Idle) |
| `V.viewNote` | :875-879 | "Every recorded event. Click a node for its detail." etc. |
| `V.tlReadout` | :1241 | `"live, 12m 48s so far"` / `"3m 10s of 12m 48s"` (old revision rendered it at old :331) |
| `V.problemLabel/Tip/Color/Border/Bg`, `V.toggleProblems` | :1031-1036, :1066-1071, :1135-1140 | the `Flagged only` / `Waiting only` filter button |
| `V.autoFollow`, `V.followTrack/X/Thumb/Glow`, `V.toggleFollow` | :844-845 | Auto-follow switch (old :316-317) |
| `V.liveGlow` | :1259 | glow on the Live pill |
| `nodeLabels[].role/caption/meter/width/weight/hasMeter` | :1223-1232 | the role word under the node, the caption, the meter line |
| `V.edgeLabels` | :1233 is `[]` | the edge-label pill at :358-359 renders nothing; an edge's word is only its `<title>` (:342) |

What the markup *does* draw for a node is the shape (:346), the flag halo (:345), the tag inside
it (`tagLabels`, :355-357) and an invisible circular hit target whose `title`/`aria-label` is
`"<role> · <caption> · <meter>"` (:361-365, :1228). **So in the current markup a node shows a
tag and nothing else visible; role, caption and meter are tooltip text.** `s.problems` (the
filter state, :533) still dims nodes (:1008, :1087, :1158) but nothing in the markup can set it.

I could not determine whether this is an in-progress edit (the file is "the one the owner is
editing") or a deliberate cut. `docs/research/2026-09-19-design-parity.md:124-126` describes the
*live* Claude Design file as having "a per-view note, a `Flagged only` / `Waiting only` filter, a
collapsible alert row, and a legend bar", and `TODO.md:258` repeats it; of those four only the
alert row is in this committed markup. **This needs an owner decision before a spec pins it.**

## 1. The dock, element by element

### 1.1 Placement, sizes, show/hide

- Drawn on **Board and Terminal**: `V.dockOpen = (surface === "board" || surface === "terminal") && s.dock` (:740); initial `dock: true` (:531).
- Width **360**: `V.mainCols = dockOpen ? "1fr 360px" : "1fr"` (:742), the grid at :98.
- Hidden: a top-bar button **"Show orchestration graph"** (:105): `margin-left:auto`, h 28, radius 6, padding 0 12, 12px/500, `--ink2`, 1px `--bd`.
- Shown: `<aside>` (:310): `border-left:1px solid var(--bd)`, column flex, `background:rgba(13,14,20,0.5)` (= `--well` #0D0E14 at 50%), `backdrop-filter:var(--glass)` (= `blur(20px) saturate(1.2)`, :15).
- Collapse: an X icon button in the head, 26×26, `--mut`, title **"Collapse dock"** (:315) → `toggleDock` (:743).
- Canvas size state `gw: 360, gh: 360, insH: 0` (:533), re-measured every 400ms from `[data-graph-canvas]` and `[data-graph-sheet]` rects (:582-589). `insH` is the inspector sheet's height and is subtracted from the fit viewport (:1212).

### 1.2 Head (:311-316), 44px, `gap 8`, `padding 0 10px 0 12px`, `border-bottom 1px --bd`

1. **View switch** (:312): a 28px box, 1px `--bd`, radius 6, `overflow:hidden`; three buttons h 26, padding 0 10, 11.5px/500, nowrap; selected = `#0A0B0F` on `var(--grad)`, else `var(--mut)` on transparent (:843). Labels and tooltips (:838-841):
   - **Trace** — "Every recorded event: agents, the tools they ran, the gate's verdicts, and where work joined"
   - **Threads** — "Agents only, one node per Thread"
   - **Roles** — "One node per role, agents folded together"
   Picking a view clears selection (`sel: null`, :842). Default view **`trace`** (:533).
2. **Live dot** (:313) when `graphLive = timeline.live && running > 0` (:837): 7px circle, `--cy`, `box-shadow: var(--shcy)`, `animation: pulse 1.4s ease-in-out infinite`, title **"Following new events as they arrive"**. No word beside it.
3. **Reset** (:314): `margin-left:auto`, 26×26, radius 6, `--mut`, 14px four-corner glyph; `aria-label` **"Reset the view to fit"**, title **"Reset the view to fit, {zoomPct} now"** (`zoomPct = round(K*100)+"%"`, :1218); resets `graph` to `{dx:0,dy:0,dk:1}` (:853).
4. **Collapse** X (:315), above.

No panel heading. No Auto-follow. No second control band.

### 1.3 Alert row (:317-335), and when it collapses

Present only while `hasAlerts` (flag count > 0; :1029, :1064, :1133). A 34px full-width button,
`gap 9`, `padding 0 12`, `background rgba(245,184,96,0.04)`: 6px `--am` dot, 11.5px `--am`
nowrap **`alertSummary`**, and an 11px `--am` chevron pushed right, `transition: transform 160ms`,
`rotate(180deg)` when open (:847). `alertsOpen` starts **false** (:533) and toggles on press
(:848) — so the row is *collapsed by default* and absent entirely with no flags. Open: a list
with `border-top rgba(255,255,255,0.05)`; each alert is a button `min-height 34`, `align-items:
flex-start`, `gap 9`, `padding 8px 12px`, `border-bottom rgba(255,255,255,0.04)`, background
`al.bg`, a 6px dot `al.color` (margin-top 5), text 11.5px/1.35 `--ink2` left-aligned; press →
`sel = node id` (opens the inspector on it).

Summary strings: `"N node needs a look" / "N nodes need a look"` (Trace, :1030); `"N Thread
needs a look" / "N Threads need a look"` (:1065); `"N role needs a look" / "N roles need a
look"` (:1134).

### 1.4 Canvas (:336-367)

- `[data-graph-canvas]`: `flex:1`, `overflow:hidden`, `cursor: grab` / `grabbing` while dragging (:850), `onMouseDown=graphDown`, `onWheel=graphWheel`; dot grid `radial-gradient(circle, rgba(255,255,255,.045) 1px, transparent 1px)` at `22px 22px`.
- Empty: **"No agents running"**, 13px `--mut`, centred (:338) when `visible.length === 0` (:857).
- One `<svg>` with `<g transform="translate(TX,TY) scale(K)">` (:340, :1217) holding, in paint order: cluster rects (:341) → edge paths (:342) → nodes (:343-348). Then an HTML overlay with `pointer-events:none` (:351) for cluster labels (:352-354), tag labels (:355-357), edge labels (:358-360, empty) and node hit targets (:361-365). Reason given at :1219-1220: SVG `<text>` cannot hold a template hole.
- **Drag/zoom** (`dx dy dk`): `graphDown` sets `dragging` (:851); `mousemove` adds `movementX/Y` to `dx/dy` (:609); `mouseup` clears (:598); wheel multiplies `dk` by 0.92 (down) or 1.08 (up), clamped **0.35–3** (:852).
- **Fit** (:1203-1215): bounds from `fitPts` (each node `x±r`, each cluster centre `± half + 6`), pad 16 each side; viewport `vh = max(140, gh − insH)`; `k = clamp(min(gw/bw, vh/bh), 0.2, 1.35)`; centred. `K = fit.k · dk`, `TX = fit.tx + dx`, `TY = fit.ty + dy` (:1216). Reset returns to the fit, "so first paint and Reset cannot drift apart" (:1203).

### 1.5 Node geometry, all views (:977-1010 Trace; :1078-1093 Threads; :1143-1165 Roles)

| Property | Trace | Threads / Roles |
|---|---|---|
| Radius | `RAD = {agent 30, tool 24, gate 22, join 20, you 26}` (:962) | 30 active (running/waiting && `timeline.live`), 28 otherwise (:1081, :1148) |
| Shape | tool: rect 78×38 r8; gate: diamond r; join: hexagon r (h = 0.62r); agent/you: circle (:985-988) | circle |
| Fill | `you`: `rgba(242,243,247,0.06)`; else `tint + "26"` (alpha 38/255 ≈ 15%); tint = role colour for agents, `#F5B860` gate, `#8B5CF6` join, `#B8BAC6` tool (:984, :995) | `role.color + "26"` (:1083, :1154) |
| Ring (stroke / width) | selected `#F2F3F7` / 2.5; live or flagged → state colour / 2; else `rgba(255,255,255,0.18)` / 1 (:996-997) | selected `#F2F3F7` / 2.5; active → `st.color` / 2; else `rgba(255,255,255,0.18)` / 1 |
| Bloom | `drop-shadow(0 0 10px <color>aa)` only when live **and not flagged** (:998) | when active and not stale/waiting (:1085, :1156) |
| State colour | `ST[state].color`, except `stalled` → `#F5B860` (:980) | `ST[status]` (Threads); waiting ? ST.waiting : ST.running (Roles, :1146) |
| Flag halo | same shape, +6 (circle) / +7 (diamond, hex) / rect 90×50 r10 (:989-992); stroke `flagColor` 1.5, dasharray `3 3`, opacity .8 (:345); `flagColor` = `#F0716B` for `deadline`, else `#F5B860` (:999) | circle r+6, `#F5B860` (:1082, :1086, :1153, :1157) |
| Tag (inside) | mono 11px/500, `.06em`, centred; `#B8BAC6` for tool and gate nodes, `#F2F3F7` otherwise (:356, :1000); tool's tag is the command's first word (:919); gate's is `"Q"` while pending else `"gate"` (:934) | runtime tag (`CC`, `CDX`, `ACP`, `LM`); Roles: all tags joined by space or `"none"` (:1161) |
| Role word (computed, not drawn) | `ly = y + r + 18`, weight 600 if live else 500 (:1002, :1007) | same (:1091, :1163) |
| Caption (computed, not drawn) | `sy = y + r + 33` (tool: +18) (:1003); text = `action.slice(0,18)` (:906), tool: `"exit 0, 12.4s"` or the note (:922), gate: `"decision open"`/`"refused"` (:935) | Threads: `fmtDur(t) + " · " + state.toLowerCase()` (:1090); Roles: `"N agent(s)" + (" · 1 waiting")` (:1162) |
| Meter (computed, not drawn) | `my = y + r + 48` (:1005); `"1,842 tok/s"` or the owner `"CC Claude Code"` (:1006); colour = state colour, else `#7C7E8C` (:1004) | Threads: `tokens ? (rate ? "N tok/s" : cost ? "$0.41" : "idle") : "no tokens reported"` (:1089); Roles: `rate ? "N tok/s" : anyCost ? "$sum" : "no tokens reported"` (:1160) |
| Dim | `0.22` when `problems && !flag` (:1008) | `problems && status !== "waiting"` (:1087); `problems && !waits` (:1158) |
| Hit target | circle `max(28, 2rK)` px, `title`/`aria-label` = `[role, caption, meter].join(" · ")` (:363, :1228-1230) | same |
| Spring-in | none in this file (no node animation; `glow.css:2677` cites "section 8 of the prompt") | — |

`ST` (:483-491): running `#22D3EE` glow `0 0 24px rgba(34,211,238,0.35)`; waiting **"Waiting on
you"** `#F5B860` glow `0 0 18px rgba(245,184,96,0.30)`; done `#4ADE80`; failed `#F0716B`; paused
`#7C7E8C`; clarifying `#F5B860`; ready `#7C7E8C`. `ROLES` (:476-481): planner `#5B8DEF` mode
`plan`; coder `#22D3EE` `auto`; tester `#4ADE80` `auto`; reviewer `#8B5CF6` `ask`; custom `#B8BAC6` `ask`.

### 1.6 Trace view — nodes derived from Thread state (:883-1060)

- **Grouping**: Threads grouped by `t.task` in Thread order; **first three groups only** (`GROUPS.slice(0,3)`, :892). Column `gi` at `cx = 74 + gi·118` (`X0 74`, `COLW 118`, :893); rows start `y = 96` and step **78** per node (:900, :916, :928, :942). The lane width 118 also sizes the (undrawn) label width (:1229).
- **Agent node** for each Thread whose `t0 ≤ playhead` (:902-915): `state = stalled ? "stalled" : status` where `stalled = running && rate < 200` (:904). Inspector rows: Runtime (`"Claude Code 2.1"` / `"Codex CLI, managed pane"` / `"Gemini CLI 0.9"` / `"LM Studio"` by tag), Tokens (`"8,410 in  3,902 out"` or **"not reported by this runtime"**), Finish reason (`still running` / `none yet` / `tool_calls` / `stop` / `error`), Elapsed, Cost (`"$0.41"` or "not reported by this runtime"), Isolation (`Worktree` / `Container`).
- **Tool node** when `t.tool && tool.t0 ≤ playhead` (:917-929): id `<thread>_tool`; rows Command, Exit code (`"0"`, `"1"`, `"none, still open"`), Duration, Result. Edge agent→tool kind `calls`, label **"ran"** (:927).
- **Gate node** when `t.gate && gate.t0 ≤ playhead` (:930-943): `pending = gate.state === "waiting"`; kind `you` (pending) or `gate`; rows Command, Classified (`High`), Verdict (`"refused by you"` / `"no verdict yet"`), Answered in (`"41s"` / `"3s ago"`), Deadline kind (`DEADLINE[t.deadline]` or `"none"`), Ledger (hash or `"pending"`). Edge from the tool node if shown else the agent → gate, kind `blocked` label **"no verdict yet"** (pending) or kind `gate` label **"deferred"** (:941).
- **Handoff edges** (:945-950): between each consecutive pair of Threads in the same task group, once both have started, kind `handoff`, label **"handoff"**. *This is inferred from list order, not from any event.*
- **Edge kinds** `EK` (:954-961): `spawn` `#8B5CF6` dash `4 5` marker `#ah`; `handoff` and `calls` `#22D3EE` dash `8 6` **live** marker `#ahc`; `gate` `#F5B860` dash `4 5`; `blocked` `#F0716B` dash `2 4`; `join` `#8B5CF6` dash `4 5`. `spawn` and `join` are defined and never emitted.
- **Edge path** (:1016): cubic from `(a.x, a.y + ra)` to `(b.x, b.y − rb − 2)` with both control points at mid-y (vertical S). Stroke width 2, round caps (:342). Opacity `.95` live kinds / `.45` else; `animation: dash 1.2s linear infinite` only for live kinds **and** `timeline.live` (:1018); `@keyframes dash { to { stroke-dashoffset: -28 } }` (:28). Markers 5×5, `refX 9`, `#ah` violet, `#ahc` cyan (:58-59).
- **Clusters** (:963-972): one per shown group with nodes; `x = cx − 53`, `w = 106`, `top = min(node y) − 46`, `h = (max(node y) + 40) − top`; `rx 12`, fill `rgba(255,255,255,0.018)`, stroke `rgba(255,255,255,0.09)` 1px, dasharray `3 4` (:341). Label = the Task's key (`AUTH-101`) or the task id (:971), HTML overlay at `(cx − 44, top + 16 − 10)`, mono 10.5px `.06em` `--mut` opacity .85, ellipsised to `max(60, (106−24)·K)` px (:353, :1236-1237).
- **Flags** (:908, :923, :936) and their texts:
  - `stalled` (agent; `running && rate < 200`): inspector **"No tokens for 4m 02s. Nothing failed; a stall is only visible as an absence, so Tervin names it."**; alert **"Tester has produced no output for 4m 02s. Nothing failed; it is waiting on a tool that is waiting on nothing."**
  - `bottleneck` (tool; `tool.state === "stalled"`): **"The longest open span in this run. It is the reason the agent above it has not moved."**; alert **"wdio e2e is the longest open span in this run, six times the next."**
  - `deadline` (gate; pending): **"This request expires in about three and a half seconds and then fails open. The hook holds the clock, not Tervin."**; alert **"A gate request expires in about 3.5s and then fails open."**; colour `#F0716B`, bg `rgba(240,113,107,0.05)` (:1026-1027).
- **Filter** (computed only): label **"Flagged only"** → **"Showing N flagged"**; tip **"Dim every node Tervin has not flagged"**; on: `#0A0B0F` on `--am`; off: `--am` text, border `rgba(245,184,96,.4)` (:1031-1035).
- **Inspector** (:1038-1060): kind chip colours `KC = {agent #22D3EE, tool #B8BAC6, gate #F5B860, join #8B5CF6, you #F2F3F7}`; chip text `"You"` or the kind; title = tool's tag, else `"<Role> · <caption>"`; first row **Thread** = `"CC Claude Code, Coder"` or `"none"`; actions **"Open Claude Code"** (or **"Open in Terminal"**, cyan `rgba(34,211,238,.4)` border) → `_open`, **"Show in Threads view"** → `view: threads, sel: thread`, **"Full trail"** → Runs.

### 1.7 Threads view (:1061-1129)

- Nodes: **hardcoded positions** `t1 [104,86] t3 [104,216] t2 [280,86] t6 [280,216] t4 [192,344]` (:1072), filtered by `visible`. Clusters **hardcoded**: `{30,36,148,232 "SPEC glow-chrome"}`, `{206,36,148,232 "SPEC alt-screen"}` (:1073-1076) — label at `(42,56)`.
- Flag: `stale = running && rate < 200` → halo; alert **"Codex CLI has reported no tokens for 4m 02s. Nothing failed."** (:1063). Filter label **"Waiting only"** / **"Showing waiting"**, tip **"Dim every Thread that is not waiting on you"** (:1066-1067).
- Edges **hardcoded** (:1103): `t1→t3` live "handoff"; `t2→t6` "results"; `t1→t2` "artifacts"; `t3→t4` live "task 2/5". Live: `#22D3EE`, `#ahc`, `.95`, dash `8 6`, animated while `timeline.live`; else `#8B5CF6`, `#ah`, `.4`, dash `4 5` (:1099-1100). Path from `y+30` to `y−32`.
- Click: toggles `sel` **and** sets `activeThread` (:1092) — one selection shared by every pane (:613).
- Inspector: chip **"Thread"** in the role colour; title `"Claude Code · Coder"`; flag text **"No tokens reported for 4m 02s. Nothing has failed; a stall is only visible as an absence, so Tervin names it rather than letting the elapsed time climb quietly."** (:1113); rows Runtime, State, Doing, Elapsed, Tokens (`"1,842 tok/s"` or "not reported by this runtime"), Cost, Isolation, Deadline kind (`DEADLINE` or **"none, not waiting on you"**); actions **"Open in Terminal"**, **"Full trail"**.

### 1.8 Roles view (:1130-1200)

- Always **four** nodes, `planner [192,86] coder [104,210] tester [280,210] reviewer [192,334]` (:1141); `custom` is omitted; no clusters (:1142). A role with no agents is still drawn: tag `"none"`, caption `"0 agents"`, meter `"no tokens reported"`.
- Per role: `active` = any running/waiting && `timeline.live`; colour waiting if any waiting else running; flagged = any waiting; meter = summed rate of token-reporting agents, else summed cost `"$0.49"` if any reported, else "no tokens reported" (:1150-1160).
- Alert **"Reviewer has a decision open. Work behind this role does not move until you answer."** (:1132); filter "Waiting only", tip **"Dim every role with nothing waiting on you"** (:1136).
- Edges **hardcoded** (:1199): `planner→coder` live "2 handoffs"; `coder→reviewer` live "1 handoff"; `tester→reviewer` "1 handoff".
- Inspector: chip **"Role"**; title `"Coder · 2 agents"`; flag **"One agent in this role is waiting on your decision. Everything downstream of it is idle until you answer."** (:1176); rows Default mode (`plan`/`auto`/`ask`), Agents (`"CC Claude Code, LM qwen3-coder 30b"` or `"none"`), Running, Waiting on you, Tokens (`"N tok/s combined"` or **"not reported by these runtimes"**), Cost (`"$x, where reported"` or "not reported by these runtimes"), Isolation (distinct set); actions **"Filter Agents by role"** → Agents, **"Full trail"** → Runs.

### 1.9 Legend (computed, not rendered; :865-874)

Trace: **Agent** circle r5 fill `rgba(34,211,238,0.24)` stroke `#22D3EE`; **Tool call** rect 11×8 r2 `rgba(184,186,198,0.18)`/`#B8BAC6`; **Gate** diamond 5.5 `rgba(245,184,96,0.2)`/`#F5B860`; **Join** hex 5.5 `rgba(139,92,246,0.2)`/`#8B5CF6`; **You** circle, no fill, `#F2F3F7`. Threads: Planner/Coder/Tester/Reviewer dots (`c+"3D"` fill, `c` stroke). Roles: **Running** `#22D3EE`, **Waiting on you** `#F5B860`, **Idle** `#7C7E8C`.

### 1.10 Inspector sheet (:370-392)

`[data-graph-sheet]`, absolute bottom of the canvas, `max-height 48%`, `overflow-y auto`,
`border-top 1px --bd`, `padding 12`, `background rgba(10,11,15,0.94)`, glass blur, `box-shadow 0
-12px 32px rgba(0,0,0,0.45)`. Header: kind chip (h 20, padding 0 7, radius 6, mono 10.5
uppercase `.06em`, colour `insKindColor`, border `insKindColor + "66"`), title 13.5px/600
ellipsised, close 22×22 `--mut` (`aria-label "Close"`). Flag box when flagged: 1px
`insFlagBorder` (`rgba(240,113,107,.35)` deadline / `rgba(245,184,96,.3)`), radius 8, padding 8
10, margin-bottom 10, bg `insFlagBg`, 6px dot, 11.5px/1.4 `--ink2`. Rows: `gap 3`, each
12px/1.6, key column **112px** `--mut`, value mono; value colour `--ink2` when known, **`--mut`
when the row is an absence** (third tuple member 0 → :1053, :1123, :1185). Actions: wrap, gap 8,
margin-top 11, h 30, padding 0 12, radius 7, 12px/500.

### 1.11 Timeline (:394-408; :1239-1259; :590-595; :610)

- Section: `flex:none`, `border-top 1px --bd`, `padding 10px 12px 12px`, column `gap 8`.
- **Scrub area** 48px, `cursor: ew-resize`, `onMouseDown=scrubDown` (:395, :1249); on move `pos = clamp((clientX − left)/width, 0, 1)`, **`live = pos > 0.995`**, `playing = false` (:610).
- Rail 3px radius 2 `rgba(255,255,255,.08)` (:396); elapsed fill 3px `var(--grad)` width `tlPct` (:397).
- **Event dots** (:398, :1243-1247): `translateX(-50%)`, `border 2px solid #0A0B0F`; **9px with glow `0 0 8px <c>88` once passed, 6px before**; colours start `#22D3EE`, handoff `#8B5CF6`, approval `#F5B860`, completion `#4ADE80`, failure `#F0716B`; title `"<kind> at 3m 10s"`. The nine events are hardcoded fractions (:1243).
- **Playhead** (:399): 2px, `top 4 bottom 16`, `--ink`, `box-shadow 0 0 10px rgba(242,243,247,.5)`, with a 9×9 radius-2 grip at `top −4`.
- **Ticks** (:400, :1248): six, mono 10.5 `--mut`, space-between, **hardcoded `0m 2m 4m 6m 8m 10m`** against a `total` of **768s** (:1239).
- **Transport** (:402-407): play/pause 28×28 radius 7 1px `--bd` `--ink` (`aria-label` "Play"/"Pause", :1252); speed button h 28 padding 0 9 mono 11 `--mut`, cycles **1x → 2x → 4x** (:1254), title "Playback speed"; **stamp** `margin-left:auto` mono 11.5 tabular `--ink2` = a fake wall clock `"10:35:00"` (:1242); **Live/Scrubbed** button h 28 gap 6 radius 7 padding 0 9 11.5px/500 with 6px dot, colour `#22D3EE` + border `rgba(34,211,238,.4)` when live, `#7C7E8C` + `--bd` when scrubbed (:1256-1258), title **"Jump to the newest event"**, label **"Live"** / **"Scrubbed"**; press → `pos 1, live true, playing false` (:1255).
- Play (:1250): toggles `playing`, restarts from 0 if at the end, sets `live false`. While playing, `pos += 0.006 · speed` per second (:593); at `≥ 1` → `pos 1, playing false, live true`.
- Computed, not rendered: `tlReadout` = **"live, 12m 48s so far"** when live, else `"<pos> of 12m 48s"` (:1241).
- **What moves when scrubbed** (`at = timeline.pos`): `visible = threads.filter(status !== "done" || at > 0.6)` (:856, a demo rule); Trace nodes appear when their `t0 ≤ at`, tools and gates when their own `t0 ≤ at` (:902, :917, :930); handoff edges when both ends are in (:946-948); the live ring/bloom (:981, :1080, :1145), the travelling dash (:1018, :1100, :1196) and the head's dot (:837) all switch off while `!timeline.live`; dots shrink from 9 to 6 ahead of the playhead (:1246); the Threads column, the Board and the Agents panel are **not** filtered by the playhead (only `visible` readers are).

### 1.12 Every colour token the dock uses (`:15`, `:27-28`, `:53-59`)

`--bg #0A0B0F` · `--panel rgba(23,25,34,0.82)` · `--bd rgba(255,255,255,0.09)` · `--well #0D0E14` · `--ink #F2F3F7` · `--ink2 #B8BAC6` · `--mut #7C7E8C` · `--cy #22D3EE` · `--vi #8B5CF6` · `--gr #4ADE80` · `--am #F5B860` · `--rd #F0716B` · `--grad linear-gradient(135deg,#22D3EE 0%,#8B5CF6 100%)` · `--shcy 0 0 24px rgba(34,211,238,0.35)` · `--shvi` · `--sham 0 0 18px rgba(245,184,96,0.30)` · `--mono 'Geist Mono'` · `--glass blur(20px) saturate(1.2)`; literals `rgba(13,14,20,0.5)` aside, `rgba(10,11,15,0.94)` sheet, `rgba(10,11,15,0.82)` edge-label pill, `rgba(255,255,255,.045)` grid, `rgba(255,255,255,0.018|0.09)` cluster, `rgba(255,255,255,0.18)` idle ring, `rgba(242,243,247,0.06)` You node, `rgba(245,184,96,0.04)` alert bg, `rgba(240,113,107,0.05)` deadline bg. Keyframes `pulse` (opacity 1 → .42, :27) and `dash` (:28); `prefers-reduced-motion` disables both (:33). Markers `#ah` `#8B5CF6`, `#ahc` `#22D3EE` (:58-59).

### 1.13 Other dock strings

"Show orchestration graph" (:105) · "Following new events as they arrive" (:313) · "Reset the view to fit, 100% now" (:314) · "Collapse dock" (:315) · "No agents running" (:338) · `DEADLINE`: **"ACP agent, waits indefinitely for your answer"** / **"Claude Code hook, waits about 3.5 seconds then fails open"** (:492) · toast on open: **"Following Claude Code across every pane"** with action **"Graph"** → Board, Threads view, that node selected (:617) · "Auto-follow off, the view stays where you put it" (:845, orphaned).

## 2. The data model the dock needs from the host

Per Thread (design reads at the line shown; host source or absence verified in the tree):

| Field | Design reads | Host today |
|---|---|---|
| `id`, `name` | :905, :1110 | `ThreadView.id`, `TervinEvent.agent.display_name` (`api.ts:888-898`) |
| `tag` (CC/CDX/ACP/LM) | :905, :1000 | derived in `useFleet.ts:62-66` from `runtimeId` |
| `role` | :903, :1079, :1144 | `ThreadView.role` (`store.ts:2630`), null unless launched from a Task with a role |
| `status` → running/waiting/done/failed/paused | :906, :1079 | `ThreadState` (`api.ts:869-886`) via `deckGroup` (`useFleet.ts:69-78`); **no `paused`/`stalled`** |
| `action` ("Editing crates/…") | :906 (caption), :1117 (Doing) | `ThreadView.title` only; the last event `summary` is on `events[]` |
| `t` elapsed | :913, :1090, :1118 | derivable: first `thread.started` `ts` → now / `thread.completed.duration_ms` (`events.rs:520`) |
| `rate` tok/s | :907, :1089, :1119, :1150, :1182 | **none** — `costPoints` are per-turn deltas with `at` (`store.ts:1703-1721`); R8 forbids a rate without its interval; `useThreads.ts:206` computes one *between the last two snapshots* and says so (`strings.ts:919-921`) |
| `tokens` (reports at all) | :907, :1089 | key present in `costPoints` (`store.ts:2276-2279`) |
| `tokIn`/`tokOut` | :911 | `CostSnapshot.input_tokens/output_tokens` (`events.rs:222-224`) |
| `cost` | :914, :1120, :1151 | `CostSnapshot.total_cost_usd` (`events.rs:232`) |
| `finish` reason (`stop`, `tool_calls`, `error`) | :912 | **absent** — `thread.completed` carries `result`, `thread.failed` carries `reason` (`events.rs:515-529`); no finish-reason field |
| `iso` (Worktree/Container) | :915, :1121, :1184 | `ThreadPlacement` isolated/shared (`api.ts:2337-2339`); **Container/gVisor absent** (spec 008; `agent-runtime/src/isolation.rs` open, `TODO.md:269`) |
| `deadline` kind (acp/hook) | :939, :1122, :492 | `PermissionState.tervin_can_intercept` + `runtime_id` (`api.ts:817-822`); the 3.5s is a Claude Code hook fact, not reported |
| `task` (group key) | :888 | **not on `ThreadView`**; `LaunchConfig.task_title` (`api.ts:2304`) and the Ledger row's `task_id`/`spec_hash` (`api.ts:1592-1593`) |
| `card.key` (cluster label) | :971 | Task key from `tervin-work` (not verified which field) |
| `t0` (start fraction) | :902, :917, :930 | first event `ts`, as `useFleet.ts:214` already does |
| `tool {cmd, exit, dur, note, state}` | :919-926 | `tool.requested {tool_name, input_summary}` + `tool.completed {is_error, output_summary, duration_ms}` (`events.rs:312-330`); `command.completed {exit_code, exit_code_reported, duration_ms}` (`:385-405`); "last stdout 4m 02s ago" = now − last `command.output` `ts` |
| `gate {cmd, risk, verdict, answered, hash, state}` | :933-940 | `permission.requested {action, risk, interceptable}`, `permission.granted/denied {authority, reason}` (`events.rs:475-502`); `answered` = denied.ts − requested.ts; `hash` = Ledger row `hash` by `thread_id` (`api.ts:1580, :1597`) |
| handoff edges | :949, :1103, :1199 | **no event** (`events.rs` rename list has no handoff; `useFleet.ts:4-11`) |
| spawn/join edges | :955, :960 | `subagent.progress/finished {tool_use_id, subagent_type}` (`events.rs:338-359`), Claude Code only |
| timeline events (5 kinds) | :1243 | event `ts` by `payload.type`; `useFleet.ts:88-94` maps `thread.started`/`user.prompted`→start, `tool.requested`→approval, `thread.completed`→completion, `thread.failed`→failure; **no handoff source**; `permission.requested` is the better "approval" source than `tool.requested` |
| `total` span | :1239 | `trace.span` (`useFleet.ts:157-174`) |
| runtime version string | :910, :1115 | `TervinEvent.agent.version` / `SessionMetadata.runtime_version` (`api.ts:846`) |
| roles table (label, colour, mode) | :476-481 | `role_list` (landed `60a0070`, `ui/src/surfaces/settings/roles.tsx`) |

Host IPC named by the plan for this dock: `fleet_graph`, `fleet_events_since` — `grep -rn` over
`crates` and `ui/src` returns nothing (command run 2026-11-03; `TODO.md:318` open).

## 3. Diff against the product

Product files: `ui/src/surfaces/terminal/Dock.tsx` (109 lines), `useFleet.ts` (302),
`dock.dom.test.tsx` (248), `usefleet.test.ts`, `TerminalSurface.tsx:170-183, :295-303`,
`useTerminalSurface.ts:22-33, :79-94`, `terminal.css:454-460`, `ui/src/design/glow/Graph.tsx`,
`graph-layout.ts`, `Timeline.tsx`, `glow.css:2545-3020`. Last dock commits `e4fc89e`,
`60a0070` (2026-09-19) — one day **before** the design was replaced.

| Design element | Status | Design | Product |
|---|---|---|---|
| Dock on Board as well as Terminal | **not built** | :740 | `TerminalSurface.tsx:295-303` only; Board has no `<Dock/>` (`grep Dock ui/src/surfaces/board` empty) |
| 360 wide, `border-left --bd` | built | :742, :310 | `DOCK_WIDTH = 360` (`useTerminalSurface.ts:33`), `terminal.css:458` |
| Aside ground: well at 50% + glass | **conflict** (deliberate) | :310 | `background: var(--tervin-panel)`, no blur, argued at `terminal.css:450-452` ("blur over a flat background is invisible"). Critic rule 2: design wins on pixels |
| Show/hide control: top-bar "Show orchestration graph" + head X "Collapse dock" | **drift** | :105, :315 | chevron in the centre column's band, labels "Hide the dock"/"Show the dock" (`TerminalSurface.tsx:170-183`, `useTerminalSurface.ts:94`) |
| Head: segmented **Trace/Threads/Roles** + live dot + reset icon + X, 44px, no heading | **conflict** (built to old revision) | :311-316 | 44px head with heading "Orchestration graph" + Live pill (`Graph.tsx:98-109`), then a 36px band with Segmented **Threads/Roles**, "Auto-follow" word + Toggle, "Reset view" text button (`Dock.tsx:43-62`, `Graph.tsx:113-120`, `glow.css:2581-2621`). Matches old :310-317, cited as `:309-318`/`:314-317` in `Dock.tsx:9-10`, `dock.dom.test.tsx:146, :212`, `glow.css:2591` — all stale anchors |
| Trace view | **not built** | :883-1060 | `GraphView = "threads" \| "roles"` (`graph-layout.ts:34`); `useFleet.ts:245-249` |
| Default view `trace` | not built | :533 | `useState<GraphView>("threads")` (`useFleet.ts:101`) |
| View tooltips | not built | :839-841 | `Segmented` options carry `label` only (`useFleet.ts:246-249`) |
| Live dot (bare, titled) when `live && running>0` | **drift** | :313, :837 | `Pill "Live"` with `live={activity}` in the head (`Graph.tsx:106-108`); same condition, different form |
| Reset = refit pan/zoom, title shows zoom % | **conflict** | :314, :853, :1218 | "Reset view" resets **view mode, playhead and Live** (`useFleet.ts:274-278`); no pan/zoom exists to reset |
| Pan (`dx dy`) and wheel zoom (`dk` 0.35–3), fit clamp 0.2–1.35 | **not built** | :609, :852, :1204-1216 | `viewBox` fit only (`Graph.tsx:129`) |
| Alert row (34px, amber, collapsed by default, N "need a look") | **not built** | :317-335, :1022-1030 | `grep 'need a look' ui/src` empty |
| Flags: stalled / bottleneck / deadline, halo, inspector flag box | **not built** | :908-937, :345, :377-382 | nothing derives a flag; `GraphNodeState` has no `stalled` (`graph-layout.ts:37`) |
| `Flagged only` / `Waiting only` filter (dim 0.22) | not built — and **not in design markup** | :1031-1036, :1008 | none |
| Legend | not built — and **not in design markup** | :866-874 | none |
| Inspector sheet inside the dock (kind chip, rows, actions) | **conflict** | :370-392, :1038-1060 | node click → `setActiveThread` + `setSurface("agents")` (`useFleet.ts:235-241`): leaves the surface |
| Selection (sel, 2.5px `#F2F3F7` ring, toggles; shared `activeThread`) | **not built** | :993-997, :1092, :613 | no selected state on nodes |
| Node fill tint 15%, idle ring 18% 1px, active 2px ring + `drop-shadow 10px` 67% | built | :995-998 | `glow.css:2691-2734`; `Graph.tsx:216-218` |
| Node radius 28 idle / 30 active | built (Threads/Roles) | :1081, :1148 | `IDLE_DIAMETER 56 / ACTIVE 60` (`graph-layout.ts:132-133`) |
| Trace shapes: rect tool 78×38, diamond gate r22, hex join r20, You r26 | not built | :962, :985-988 | circles only (`Graph.tsx:229-234`) |
| `stalled` colour `#F5B860` on an agent node | not built | :980 | — |
| failed Thread | drift | ST.failed `#F0716B` (:487) | drawn as `idle` (`useFleet.ts:74-77`) |
| Tag inside node, mono 11px/500 `.06em` | built (11.5 by rung) | :356 | `glow.css:2746-2752`, documented at `:2737-2745` |
| Role word under node, caption below | **product draws more than the design markup** | computed :1002-1003, not rendered (:361-365) | SVG `<text>` at `y+r+18` and `y+r+34` (`Graph.tsx:243-260`) — the old revision's form |
| Meter line (`tok/s` / `$` / "no tokens reported" / "idle") | not built in the graph | :1006, :1089, :1160 | Threads column only (`useThreads.ts:206`, `strings.ts:919-921`) |
| Hit target with `"role · caption · meter"` title | drift | :363, :1228 | `aria-label` = `"<role>: <caption>"` (`Graph.tsx:221`) |
| Clusters: dashed rect rx12, 1.8%/9%, `3 4` | built (geometry) | :341 | `glow.css:2644-2649`, `Graph.tsx:168-175` |
| Cluster sizing | drift | Trace: lane `w 106`, `top −46`, `bot +40` from node extents (:966-969); Threads: hardcoded 148×232 | dagre compound box (`graph-layout.ts:244-258`) |
| Cluster data (Thread → Task) | **not built** | :888, :971 | `clusters: []` (`useFleet.ts:254`); `ThreadView` has no task id |
| Cluster label: HTML, mono 10.5, inside top-left `(x+9, top+6)` | drift | :353, :1236 | SVG text **above** the box at `(x+8, y−6)` (`Graph.tsx:176-182`) |
| Layout: Trace = task columns 118 apart, 78 per row, agent→tool→gate downward; Threads/Roles = fixed positions | **drift** | :893-942, :1072, :1141 | dagre `rankdir: "LR"` (`graph-layout.ts:170`) |
| Edge colours/dash/opacity/anim: resolved violet `.4` `4 5`; live cyan `.95` `8 6` `dash 1.2s` | built | :954-961, :1018 | `glow.css:2773-2787`, `base.css` `edge-flow` |
| Edge kinds `gate` amber `4 5`, `blocked` red `2 4` | not built | :958-959 | two kinds only |
| Edge path: vertical cubic S | drift | :1016, :1098 | dagre polyline (`graph-layout.ts:233-235`) |
| Edge label | drift | `<title>` only; pill style unused (:342, :358, :1233) | SVG text above midpoint (`Graph.tsx:196-203`, `glow.css:2804-2809`) |
| Edges from data | built (absence) / **design hardcodes** | Trace handoff inferred from order (:945-950); Threads/Roles literals (:1103, :1199) | `edges: []` with "No handoffs recorded" (`useFleet.ts:253-256`, `Dock.tsx:72-78`); the design has no such sentence |
| Roles view = one node per role, folded | **conflict** | :1143-1165 | same per-Thread nodes in both views; only clusters dropped (`useFleet.ts:211-233`, `graph-layout.ts:186-189`); `aria-label` says "N roles" (`Graph.tsx:135-137`) while drawing Threads |
| Empty "No agents running" 13px `--mut` | built | :338 | `Graph.tsx:125`, `glow.css:2559-2566` |
| Dot grid 22px at 4.5% | built | :337 | `glow.css:2573-2578` |
| Timeline: 48 track, 3px rail 8%, gradient elapsed, dots 6→9 with `2px` bg border, 2px ink playhead, six ticks, play/pause, 1x/2x/4x, stamp, Live/Scrubbed | built | :395-407 | `Timeline.tsx`, `glow.css:2844-3020` (verified `.glow-timeline` h `--glow-row-h`, track 3px 8%, dot passed 9px, playhead 2px) |
| Ticks | drift (design is a fixture) | hardcoded `0m…10m` (:1248) | derived from span (`useFleet.ts:187-190`) — the honest form |
| Dot glow when passed `0 0 8px <c>88` | unverified | :1246 | `glow.css:2918` `.is-passed` not read in full |
| Scrub to the end returns to Live (`pos > 0.995`) | drift | :610 | `onScrub` always `setLive(false)` (`useFleet.ts:283-288`) |
| Play reaching the end returns to Live | drift | :593 | stays scrubbed (`useFleet.ts:133-136, :143`) |
| "live, 12m 48s so far" readout | not built — **not in design markup** | :1241 | stamp is a wall clock (`useFleet.ts:198-201`), matching the design's rendered `tlStamp` (:405, :1242) |
| Scrubbed graph | built (nodes by first event ≤ cut) | :856, :902 | `useFleet.ts:210-216`; design also hides tools/gates by their own `t0` and turns live rings/dashes off — product's `live` prop does the latter |
| Timeline kinds source | drift | `approval` is a gate event (:1244) | `tool.requested` → `approval` (`useFleet.ts:90`): every tool call becomes an approval dot; `permission.requested` exists (`events.rs:475`) |
| Toast "Following X across every pane" → Graph | not built | :617 | — |
| Auto-follow toggle | **product keeps what the design removed** | old :316-317; current :844 orphaned | `Dock.tsx:55-60`, `dock.dom.test.tsx:113-128, :186-202` |
| "Orchestration graph" heading | same | old :310; absent now (`grep -c` = 0) | `Graph.tsx:100`, `dock.dom.test.tsx:201` |
| Node spring-in 320ms | design file has none | — | `glow.css:2677-2679` from "section 8 of the prompt" |

Also: `docs/COMPONENTS.md:524-529` pins 56/60 and "section 8" — unchanged by the new design.

## 4. R8 re-read against this dock

R8 (`rulings.md:121-150`) ruled on a two-view dock. Against the current design:

**Still holds, and the tree already does it**
- Timestamp folded into the series: `CostPoint.at` (`store.ts:1703-1721`), `NaN` kept rather than repaired.
- "Tokens per turn, labelled as that": `useThreads.ts:143-152`, `tokenline.ts:2`. The one `tok/s` the product draws names its interval — "Measured between the last two usage snapshots this runtime sent. Not an average of the run." (`strings.ts:919-921`) — which is R8's own condition.
- "no tokens reported" is the empty sentence: the design's dock writes it verbatim (:1089, :1160) and adds "not reported by this runtime" / "by these runtimes" (:911, :914, :1119-1120, :1182-1183); the inspector greys an absence row (`--mut`, :1053). The design agrees with R8 here.
- Sub-turn resolution refused: nothing in the dock needs `reasoning.progress`.

**What the new dock changes, and the honest form in the designed slot**
1. **The meter slot writes a rate six times** (:907, :1006, :1089, :1119, :1160, :1182) and a stall is `rate < 200` (:904, :1062, :1081). A rate measured between two per-turn snapshots is one number for a six-minute turn; "1,842 tok/s" on a node is the figure R8 refused. Honest form in the same slot: the last turn's tokens with the gap — `"3,902 tok last turn, 12s ago"` — or `useThreads`'s interval-stated rate with its `why` carried into the hit-target title. The Roles view's "combined tok/s" (:1182) is a sum of such rates and must not be drawn.
2. **The stall flag must be an absence of events, not of tokens.** "No tokens for 4m 02s" (:909, :1063, :1113) would fire on ACP, which never reports cost (R8). Measure `now − ts(last event of any type on the Thread)`; every runtime emits `agent.message`/`tool.*`/`command.output`. The sentence's shape stays: "No output for 4m 02s. Nothing failed; a stall is only visible as an absence, so Tervin names it."
3. **Observed edges only — three sources exist, one the design inferred must go.** May be drawn: agent→tool "ran" from `tool.requested` (:927); tool/agent→gate "deferred"/"no verdict yet" from `permission.requested/denied/granted` (:941); parent→subagent from `subagent.*` — Claude Code only, so drawn with the runtime named or not at all (R8's fake-parity rule). **Not** drawable: the Trace "handoff" between consecutive Threads in a task group (:945-950, inferred from order); the Threads edges "results"/"artifacts"/"task 2/5" (:1103) and the Roles "2 handoffs" (:1199) — literals with no derivation. "Join" has no source and its legend entry is not in the markup. Until a handoff event exists, the product's "No handoffs recorded" is right and the design has no sentence for it — a design gap to put in the edge-label slot or the inspector.
4. **The deadline flag claims a clock Tervin does not hold** (:937, "about three and a half seconds"). The 3.5s is Claude Code's hook timeout (`DEADLINE`, :492). Drawable only where `PermissionState.tervin_can_intercept` and the runtime is the hook adapter, timed from `permission.requested.ts`; on ACP the row reads "waits indefinitely for your answer" and no flag.
5. **Bottleneck is measurable**: longest `tool.requested` without `tool.completed`, compared to the others' `duration_ms`; "six times the next" (:1024) is a ratio of observed durations.
6. **Live dot = `timeline.live && running > 0`** (:837) is exactly the product's `live && activity` (`Graph.tsx:107`, `dock.dom.test.tsx:75-110`). Holds; only the form changes (dot with title vs pill with word).
7. **"live, 12m 48s so far"** (`TODO.md:258`) is a span of observed events (`trace.span`), honest if drawn; it is not in the markup today.
8. **Finish reason** (:912) has no event field; the row must read "not reported by this runtime" until one does.

Rulings that need no change: the per-turn line (R8 body), R5 (no stand-in role: `useFleet.ts:220-233`). What R8 did not consider and a spec must add: tool and gate nodes are *events*, so a Trace node is an event-derived object with a `ts`, and the scrub rule "appears when its own `t0 ≤ playhead`" (:917, :930) is already the honest replay the product does for Threads.

## 5. Could not verify

- Whether the orphaned computed props (§0) are an in-progress edit or a cut. The commit message "the one the owner is editing" and the parity audit's description of the live file disagree with the markup; only the owner can say.
- `glow.css:2918` `.is-passed` glow value and the exact dot colours (`--event-ink` per kind) were not read line by line.
- The Task key field in `tervin-work` the cluster label would read (:971).
- Whether `context.attached` could stand in for a handoff edge — payload not read.
- The product's `docs/COMPONENTS.md` dock section beyond lines 524-529.
- No command, build, agent or model was run; only `grep`, `sed`, `git log`/`show` and file reads.
