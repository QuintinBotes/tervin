# Component sheet vs the Glow library vs COMPONENTS.md

Read-only researcher report, 2026-11-03, against commit `4a5c3a9` (`git log -1`). Sources:
`docs/superpowers/specs/assets/claude-design/Components.dc.html` (474 lines, "the sheet"),
`Tervin.dc.html` ("the artboard"), `ui/src/design/glow/*` (24 components, 25 dom tests,
`glow.css` 121K), `docs/COMPONENTS.md`, `docs/DESIGN.md`, `ui/src/design/base.css`,
`.superpowers/sdd/2026-09-19-design-fidelity/rulings.md`, `docs/research/2026-09-19-design-parity.md`,
`specs/010-fleet-graph`, `011-overview-insights`, `016-design-parity`, `017-checkpoints`.
Nothing was run except `git log`; test counts below are `it(` lines counted by grep, not a vitest
run (see Unverified).

Ruling in force: **R7** (`rulings.md:99-119`): on a surface the surface artboard wins; the sheet
governs a component drawn alone. R7's cited lines `Tervin.dc.html:588-589` are stale: the Thread
card's running style is now at `Tervin.dc.html:675-683` (`shadow: sel ? "0 0 22px " + st.color +
"40" : active ? st.glow || "var(--e1)" : "var(--e1)"`, border neutral unless selected), which
still says what R7 says.

---

## 1. Every component the sheet draws: built, tested, geometry

The sheet has fifteen `<h2>` sections (`Components.dc.html:52,63,88,98,108,119,132,143,164,175,
191,204,237,259,284`). The library exports 24 components plus icons/RoleTile (`glow/index.ts`).
"Tested" means a named `it(` reads the state; "stylesheet" means the test reads the CSS rule as
text because jsdom applies no `:hover`.

| Sheet section (states drawn) | Built as | States with a test | States with no test | Pinned geometry that differs from the sheet |
|---|---|---|---|---|
| **Panel** (elev 0, 1, 2 "card hover", 3 "modal", over-the-well blur) `:52-59` | `Panel` | all five (`panel.dom.test.tsx:26-65`; elev 2 is Card's hover test; blur = `blurs_its_backdrop_only_where…`) | none | none found |
| **Card** (Idle, Hover, Focus, Running selected, Disabled held) `:63-85`, data `:334-340` | `Card` | Idle, Hover (stylesheet, `card.dom.test.tsx:133-147`), Focus (focusable only, `:78`), Running (`:59`, `:150`), Selected (`:69`), Disabled (`:86-118`) | the focus ring's own value (global `:focus-visible` at `base.css:916`, not read by this test) | `.is-waiting` border 38% (`glow.css:230-231`) has **no sheet authority** (the sheet draws no waiting card) and the artboard's Board card draws waiting at **26%** (`Tervin.dc.html:815`); `.is-running` keys cyan on `--tervin-role-coder` (`glow.css:225`), argued at `:205-223`. The sheet's 26px role avatar at the head (`:70`) is absent from `Card` and from the Board (`useBoard.ts:278-281` lists it as not drawn) |
| **Pill** (11 rows, 10 states) `:88-95`, data `:342-354` | `Pill` | every state in a loop (`pill.dom.test.tsx:67`), live set, registers (`:81-177`) | none | none; 7.8%/35% match `color+"14"`/`"59"` (`glow.css:293-294`) |
| **Chip** (Filter idle/selected, Runtime tag, Task key) `:98-105`, data `:356-361` | `Chip` | all four (`chip.dom.test.tsx:26-66`) | none | tag padding `0 var(--sp-4)`=10 (`glow.css:470`) matches the sheet's `0 10px` but not the artboard's row tag at `0 7px` (`Tervin.dc.html:290`) — see §4 |
| **Button** (Primary idle/hover/focus/pressed/disabled; Ghost idle/hover/focus/disabled) `:108-116`, data `:363-382` | `Button` | Primary idle, hover+pressed (stylesheet, `button.dom.test.tsx:230-247`), disabled (`:154`, `:249`); Ghost idle (`:68`), disabled (`:168`) | Primary focus, Ghost hover (`.glow-button.is-ghost:hover` exists at `glow.css:763`, read by no test), Ghost focus | **Label 13px on the sheet (`:112`) vs `--text-control` 12.5px** (`glow.css:596`, `base.css:136`). DESIGN.md ratifies 12.5 as the control rung (`DESIGN.md:561,569-571`) but its argument at `:699-702` is about the brief's 12.5/13.5, not the sheet's 13 |
| **Segmented** (Selected, Hover on second, Focus on second, Unmet need, Disabled) `:119-129`, data `:384-392` | `Segmented` | Selected (`segmented.dom.test.tsx:66`), Unmet (`:93`, `:111`), Disabled (`:129`) | Hover, Focus (rules exist, `glow.css:865`, `:881`; test header `:6` says "two are the browser's") | none found (36/8/12.5/10.5 amber unmet match `:123-126`) |
| **Toggle** (Off, Off hover, On, Focus, Disabled) `:132-140`, data `:394-400` | `Toggle` | Off, On, Disabled (`toggle.dom.test.tsx:27-97`) | Off-hover (rule at `glow.css:944`), Focus | none (40×22, 16px thumb, 3px inset, 18px travel) |
| **Select** (Closed nothing chosen, Closed chosen + runtime line, Open grouped one greyed) `:143-161`, data `:402-407` | `Select` | all three (`select.dom.test.tsx:81,92,106,120`) | none | **row name 13px on the sheet (`:156`) vs `--text-body` 14px** (`glow.css:1600`); closed field 13.5 on the sheet (`:146`) — DESIGN.md `:699-702` refuses 13.5 deliberately |
| **Field** (Idle, Resolved masked, Unset, Focus) `:164-172`, data `:409-414` | `Field` | Idle, Resolved, Unset (`field.dom.test.tsx:55,118,133`) | Focus (global ring) | none (36/8/11px/12.5 mono) |
| **Modal shell** `:177-182` | `Modal` | width/corner/elevation (`modal.dom.test.tsx:301`) + 12 behaviour tests | none | sheet swatch is 330 wide; library 560 (`glow.css:1674`) = artboard `:416` — R7, correct |
| **Toast** `:183-184` | `Toast` | height/elevation/timings (`toast.dom.test.tsx:141`) + 8 | none | **text 13px on the sheet vs `--text-body` 14** (`glow.css:1791`) |
| **Error banner** `:185-186` (red 45% border, r8, 8px 11px, red 7% fill, 15px glyph, 12.5 text) | **not built**. The launch modal draws `<p className="launch-problem" role="alert">` (`LaunchModal.tsx:149`) whose only rule is `overflow-wrap: anywhere` (`launch.css:22`); `toast.dom.test.tsx:75` reuses the sentence as a toast | — | — | see §5 "Note" |
| **Sparkline** (Line, Filled, Not reported) `:191-195` | `Sparkline` | all three (`sparkline.dom.test.tsx:72-108`) | none | **Filled: sheet fills with `url(#gCy)`, a vertical gradient 0.45→0 (`:33`, `:194`); library is flat `fill-opacity: 0.28`** (`glow.css:1317`, argued `:1312-1314` "a def has to be in the document exactly once"). `Sparkline.tsx:90` already declares a per-instance `<linearGradient id={paintId}>`, so that argument is answered in the same file |
| **Bar** (0/5, 3/5, 5/5, No criteria) `:196-199`, data `:421-426` | `Bar` | 0/5, 3/5, 5/5 (`bar.dom.test.tsx:75-91`) and the substitute (`:49`) | "No criteria" as drawn | the sheet's fourth swatch (a 0% track labelled "no criteria") is deliberately not drawn; a sentence is (`COMPONENTS.md:320-329`). Honesty-on-data case under `critic-rules.md:25-27`; the artboard's own Board card drops the bar at `hasCriteria=false` (`Tervin.dc.html:138`), so the Board's guard (`BoardSurface.tsx:116`) is R7-conformant |
| **Table row** (running, waiting on you) `:206-214`, data `:428-431` | `Table/Row/Cell` | both (`table.dom.test.tsx:86,97,181`) | none | **name 13px/500 on the sheet (`:210`) vs `.glow-cell` `--text-body` 14** (`glow.css:1915`); the sheet's 24px avatar is a caller's. **The artboard has no `<table>` and no 48px hairline row on any surface** (grep of lines 1-500: only the top bar strip `:88` and the timeline track `:395`) — see §3 |
| **Tabs** `:215-218` | `Tabs` | geometry (`tabs.dom.test.tsx:161`) + 9 | none | **label 13px on the sheet (`:217`) vs `--text-body` 14** (`glow.css:1953`) |
| **Rail** (inactive, active, expanded with badge) `:219-225` | `Rail` | all (`rail.dom.test.tsx:64,84,98,108,170`) | none | sheet swatch 200 wide; library 220 (`glow.css:2038`) = artboard `railW` (`Tervin.dc.html:648`) — R7, correct |
| **Top bar cluster** (branch chip, 40×20 sparkline, 8px daemon dot, 28px avatar) `:226-232` | `TopBar` is three slots only (`COMPONENTS.md:492-495`); the instruments are the shell's: `shell/GitChip.tsx`, `TokenSparkline.tsx`, `HealthDot.tsx`, `Identity.tsx` | slots (`topbar.dom.test.tsx:51-84`); instruments tested in `shell/shell.dom.test.tsx` (not audited here) | — | by design; not a library gap |
| **Graph node** (Threads idle/active/waiting, Roles view) + **edge** (active handoff, resolved) `:237-256`, data `:434-445` | `Graph` + `graph-layout.ts` | idle (`graph.dom.test.tsx:83`), active (`:317`), waiting (fixture `:53`, asserted `:295,:332`), Roles (`:170`), edges live/resolved/arrowheads/labels (`:98-133`) | none of the sheet's | edge label: sheet colours it in the edge's stroke on a `rgba(10,11,15,.82)` plate, r4, `1px 5px` (`:252`); library fills `--tervin-muted` with no plate (`glow.css:2804-2808`). Active ring: single colour, not the brief's gradient — recorded (`COMPONENTS.md:536-541`) |
| **Timeline** (track with playhead, scrubbed) `:261-268`, data `:447-448` | `Timeline` | dots/passed size/slider/playhead/ticks/live word (`timeline.dom.test.tsx:88-337`) | none | playhead: sheet has `box-shadow: 0 0 10px rgba(242,243,247,.5)` and `top:4px; bottom:16px` (`:266`); library `top:0; bottom:0`, no shadow (`glow.css:2960-2969`), grip present (`:2971-2979`) |
| **Chart** (line, bar, empty) `:269-279`, data `:449-453` | `Chart` | all (`chart.dom.test.tsx:66-187`) | none | **line fill: sheet `url(#gCy)` gradient (`:271`); library flat `fill-opacity: 0.18`** (`glow.css:3072`) |
| **DiffView rows** `:286-291`, data `:455-459` | `DiffView` | add/del tint, badge per hunk, null attribution (`diffview.dom.test.tsx:74-146`) | none | gutter 28px on the sheet (`:289`); product 50 incl. 11 padding for two numberings (`COMPONENTS.md:625-626`), `align-items: baseline` vs the sheet's `center` (`glow.css:3172`) |
| **Kebab** (first item disabled with reason) `:292-298`, data `:460-467` | `Kebab` | all (`kebab.dom.test.tsx:96,117,307`) | none | none (240 at `glow.css:1140`, rows 32, footer) |
| **Empty state** `:299-304` | `Empty` | all (`empty.dom.test.tsx:32-150`) | none | sheet body 13px (`:302`); library route line 12.5 (`COMPONENTS.md:309-310`) |

**The one systematic geometry deviation.** The sheet sets 13px on the button label (`:112`), table
row name (`:210`), tabs (`:217`), toast (`:184`), select row (`:156`), empty body (`:302`) and the
error banner's sibling text; the artboard sets 13px on every panel row's main line (`:291`) and
every section's empty sentence (`:284`). The product's type scale has no 13 (`base.css:131-139`:
14, 12.5, 12, 11.5, 10.5), so each of those is rounded to 14 (`--text-body`) or 12.5
(`--text-control`), and `design-doc.test.ts` pins the scale. `DESIGN.md:699-702` argues the
absence of 12.5-as-body and 13.5, not of 13. Under `critic-rules.md:25` ("the design wins on
pixels") this is a finding against DESIGN.md's scale, not against the components: either a 13px
rung is added (one token, every reader above moves with it) or DESIGN.md writes the sentence that
ratifies 13→14 and 13→12.5 by name. Say which in spec 016.

---

## 2. States without a test, summarised

`CLAUDE.md` and `COMPONENTS.md:10-12` say "each with a dom test asserting every state the design
draws for it". Nine drawn states have no test that reads them: Button primary-focus, ghost-hover,
ghost-focus; Segmented hover, focus; Toggle off-hover, focus; Field focus; Card focus-ring value.
Every one has a stylesheet rule (`glow.css:763, 865, 881, 944, 245`; focus via `base.css:916`),
so these are test gaps, not build gaps, and `card.dom.test.tsx:133-147` already shows the cheap
form (read the rule as text). Bar's "No criteria" swatch is deliberately not drawn (§1).

---

## 3. R7 on the surfaces: three findings

1. **The Board never applies a Card state.** `BoardSurface.tsx:86` renders `<Card>` with no
   `state`, so a running Task's card is drawn idle. Both authorities agree on the form here:
   sheet `:338` and artboard `:815-816` draw `1px solid rgba(34,211,238,.38)` + `0 0 0 1px
   rgba(34,211,238,.12), var(--e1)`, which is exactly `.glow-card.is-running` (`glow.css:224-228`).
   The Board's only ring is the drag-hot inset (`board.css:73`). Fix: pass
   `state={running|waiting}` from `useBoard`. The bloom R7 describes is the *Thread* card's
   (`Tervin.dc.html:683`) and `terminal.css:204,209` already draws it.
2. **Waiting on the Board is 26%, not 38%.** `Tervin.dc.html:815` draws the Board's waiting card at
   `rgba(245,184,96,.26)`; `.glow-card.is-waiting` is 38% (`glow.css:230`). The sheet draws no
   waiting card, so the artboard is the only authority and R7 makes it binding.
3. **Panel surfaces are drawn as `Table` where the artboard draws bordered rows in sections.**
   The artboard's `surfPanels` (`Tervin.dc.html:280-299`) is the one list form on all eleven
   surfaces (`panels` keys at `:1288-1420`: overview, terminal, agents, specs, runs, insights,
   review, ledger, history, debug, settings) and the artboard contains no `<table>`. Five built
   surfaces compose `Table/Row/Cell` (Agents, Debug, Ledger, Review, Runs — grep tally in this
   session), which is the sheet's 48px hairline row (`Components.dc.html:204-214`). R7 says the
   surface artboard wins on a surface. Either the controller rules the sheet's row is what a
   `<table>`-shaped list draws and the artboard's row is for panel lists (write that in
   `rulings.md` as R18), or spec 016 gains a row: "re-compose the five Table surfaces on the
   Section/Row pair of §5".

---

## 4. Components the ten panel surfaces and the dock need that are not in the library

"Ten panel surfaces" = the artboard's `panels` keys minus `terminal` (`Tervin.dc.html:1288-1420`).
Usage counts are from `panels[...]` (`:1288-1470`): `hasSub` 56, `hasMeta` 53, `hasTag` 37,
`hasPill` 16, `hasAction` 9, `hasBar` 6, `hasIcon` 4, `hasCount` 4, `empty` 2, `hasNote` 1,
`buttons` 1.

| Needed | Design geometry (artboard) | Nearest thing in the library today | What to add |
|---|---|---|---|
| **Section** | `:281-285`: r12, 1px border (`pn.border`), fill (`pn.bg`), padding `14px 16px`, mb 12; head gap 9 mb 12: title mono 10.5 uppercase .06em in `pn.titleColor`; optional count chip 20px min-w 20 pad `0 6` r6 mono 10.5 bordered; optional action pushed right 28px pad `0 11` r6 11.5/500 coloured border; optional empty sentence 13px muted pad `8px 0`; rows column gap 8 | `Panel` (r12, no head), surfaces hand-roll heads (`settings/about.tsx:37` `.section-title`) | `Section({ title, tone?, count?, action?: {label, tone, onPress}, empty?: string, children })` composed of `Panel` + `Chip`/`Button size="band"` |
| **Row with optional parts** | `:287-299`: r10, 1px border, pad `10px 12px`, gap 12, fill, optional glow, cursor, `border-color 160ms`; parts in order: icon tile 24/r7 14px glyph (= `RoleTile`), tag 20px pad `0 7` mono 10.5 uppercase coloured border, main 13px (weight 500/600, font inherit/mono, ellipsis), sub 11.5 ink-2 mt2, note 11.5 in `noteColor` mt3, bar 120px, spark 80×24 stroke 1.4 gradient fill, meta mono 11.5 tabular, pill machine register, buttons 32px pad `0 13` r8 12.5/500 | `Table/Row/Cell` (a `<table>`, 48px, hairline, no border, no radius — a different element); `RoleTile`, `Pill register="machine"`, `Sparkline`, `Button size="inline"` cover five parts | `Row({ icon?, tag?, main, mono?, sub?, note?, bar?, spark?, meta?, pill?, buttons?, onOpen? })`; absent part draws no element (BoardSurface's rule at `:124-125`) |
| **Proportion bar** | `:294`: 120px fixed, 6px track r3 `rgba(255,255,255,.08)`, fill `barColor` (gradient on Insights cost `:1357`; amber/red on approval wait `:1359-1360`; green/amber/red on verdicts `:1363-1365`), always with a `meta` naming the count or median | `Bar` is criteria-only (gradient, % above, `aria-valuemax` = criteria); `Chart kind="bars"` is 300 wide, label above | `ProportionBar({ fraction, tone, populationLabel })` or a Row part; `docs/INDICATION.md`'s denominator rule is met by the row's meta, and spec 011 SC-001 already requires the denominator named |
| **Note box** | three forms: row note `:292` (11.5 in `noteColor`, mt3, one use `:1371` "Gate was observed, not approved"); Board card overlap box `:146` (amber .28 border, r6, pad `6px 8px`, amber .05 fill, 13px warning glyph, 11.5 amber); sheet error banner `Components.dc.html:186` (red .45 border, r8, pad `8px 11px`, red .07 fill, 15px glyph, 12.5) | `.glow-reason` (11.5 amber text for a disabled control only); nothing bordered | `Note({ tone: "warn" \| "bad", children })` covering the banner and the overlap box; the row note is a Row part. The Board's deadline line `:145` (11.5 amber) is a third reader |
| **Graph node, Trace view** | `:866-871` legend defines the shapes: Agent circle r5, Tool call rect 11×8 r2, Gate diamond r5.5, Join hexagon, "You" hollow; nodes carry flags `stalled`/`bottleneck`/`deadline` (`:1020-1028`), a third line naming the Thread and tool exit codes (parity audit `:95-114`) | `GraphView = "threads" \| "roles"` (`graph-layout.ts:34`), circle only, states idle/running/waiting/done (`:37`), no flag field; `useFleet.ts:246-249` offers two views | `GraphView` gains `"trace"`; `GraphNodeInput` gains `kind: agent\|tool\|gate\|join\|you` and `flag?`; `Graph` draws the four shapes; the dock gains the three-view switch. Spec 010 names the Trace view (`spec.md:10-11`) but its FRs do not name shapes or flags — add FR-004 |
| **Timeline scrubber** | built as `Timeline`. Dock-level deltas: stamp "live, 12m 48s so far" / position-of-total when scrubbed (parity audit `:101-102`) vs `useFleet.ts:198-201` `toLocaleTimeString()`; transport 28px r7 (`:403-404`) vs library 32px ghost (`COMPONENTS.md:582`); Live control a 28px bordered button with 6px dot (`:406`) vs a 20px machine `Pill` inside a button (`Timeline.tsx:262-270`); playhead glow and insets (§1) | `Timeline` | fix the stamp in `useFleet`; 28 is `--h-28` and r7 is off the corner scale (6/8/10/12/16), so 28 + r6 is the honest rounding — record it |
| **Legend** | `:866-874`: per view — Trace five shapes, Threads four role dots, Roles three state dots — 12×12 swatches, fill 18-24%, stroke colour, label beside. **No HTML binds `legend` or `viewNote`** (grep: only `:866` and `:875`); parity audit `:99-100` says the live design drew it as "its own bar" | none | `Legend({ items: {label, shape, tone}[] })`; report the unbound binding upstream the way spec 016 item 17 does |
| **Checkpoint chip** | Block header `:225`: 20px, gap 5, r6, pad `0 7`, mono 10.5 .06em muted, bordered, `title="Checkpoint cp_…, written when this Block finished"`, followed by `Rewind here` `:226`; Runs rows `:1339-1341` carry it as the row tag, plus a cyan `live` tag "No checkpoint until this Block finishes" | `Chip kind="key"` is 20px mono 10.5 but uppercases, pads 10, and draws `title` only on pressable kinds (`COMPONENTS.md:173-175`). The Block header is an xterm decoration (R1), not React, so that copy cannot be a Glow component at all | For Runs rows: `Chip kind="checkpoint"` (lowercase hash, `title` allowed, pad 7). For the Block header: a sibling of `.block-card-time` in `ui/src/terminal/blockcards.ts`. Nothing writes a checkpoint today (`grep -ri 'cp_\|checkpoint' ui/src/terminal/*.ts` is empty; spec 017 blocked) |
| **Dock: Flagged/Waiting-only filter and alert row** | filter `:1031-1037`: amber text, amber .4 border, fills amber when on; alert row `:318-331`: 34px button, amber .04 fill, 6px dot, 11.5 amber summary, chevron; expanded rows min-h 34 pad `8px 12px` 11.5 ink-2 | `Chip kind="filter"` (selected = gradient, not amber); nothing for the alert row | `Chip` gains `tone="amber"` for the one filter that counts problems; `AlertRow({ summary, items, open })`. `critic-rules.md:20-21` already names both as part of the new dock |

---

## 5. Design-file bugs to report upstream (spec 016 FR-001 pattern)

- `Tervin.dc.html:866-878` computes `V.legend` and `V.viewNote`; neither has a `{{ }}` binding
  anywhere in the HTML, so the repo copy (byte-identical to the owner's zip per
  `specs/016-design-parity/spec.md:5-7`) draws no legend bar and no per-view note.
- `rulings.md:101-102` cites `Tervin.dc.html:588-589`; the Thread card is now at `:675-683` and the
  Block card at `:699-700`. Line references in R7 should be refreshed or replaced by the selector.

## 6. Documentation drift in COMPONENTS.md

- `:16-19` "no Glow component is mounted anywhere until phase 2b" is false today: Board, Agents,
  Ledger, Review, Runs, Debug, History mount them (tally in this session).
- Test counts stated vs `it(` lines: Select 22 vs 23, Graph 21 vs 22, Timeline 15 vs 16; Pill 16
  and RoleTile 11 are loop-expanded (9 and 8 `it(` lines). Unverified without a run.
- `:10-12` "a dom test of every state the design draws" — see §2.

## 7. Unverified

- No vitest run: counts are grep counts of `it(`; runtime totals (loops) not measured.
- Shell instrument tests (`shell/shell.dom.test.tsx`) not audited for the sheet's top-bar cluster.
- Whether the owner's *live* Claude Design (not the repo copy) draws the legend bar: only the parity
  audit's prose (`:99-100`) says so.
- Whether `design-doc.test.ts` would fail on adding a 13px rung: not opened.
- Review's 50px diff gutter is justified by two numberings (`COMPONENTS.md:624-626`); not re-measured.
