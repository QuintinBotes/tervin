# The Terminal surface against the design, verified in the tree at f4d0a10

Read-only extract, 2026-11-03. Source of truth for pixels:
`docs/superpowers/specs/assets/claude-design/Tervin.dc.html` (1566 lines). The Terminal
artboard is lines 164–274; its data is 476–579 (`ROLES` 477–481, `ST` 484–490, `blocks`
543–561, `threads` 562–569); its behaviour is 668–743 (`renderVals`, "Terminal surface"
block); the dock's inspector sheet is 370–392. The graph dock itself (309–409) is another
agent's and is not extracted here, except for the inspector, which the task assigned.

Every "ours" cell below was read from the tree today (`ui/src/surfaces/terminal/*`,
`ui/src/terminal/*`, `ui/src/design/base.css`, `ui/src/design/glow/glow.css`,
`ui/src/shell/StatusBar.tsx`, `ui/src/App.tsx`, `ui/src/components/TerminalPane.tsx`), not
copied from the 2026-09-19 lists. Where a 2026-09-19 finding is now built, the table says so
and names the commit or the file:line.

**A note on the log command.** `git -C … log --oneline --since=2026-09-19` returns six
commits (`adfdf4a` 2026-09-20 … `f4d0a10` 2026-09-26). It omits `99199e5` (2026-09-19
17:26 +0200) and `60a0070` (2026-09-19 20:55 +0200), which `git show -s` dates to
2026-09-19 and which the record cites for most of the Terminal fidelity work. Both are in
the tree; the `--since` boundary just did not include them.

---

## 1. Element table

Status vocabulary: **built** = in the tree at the design's value; **drift** = built,
different value; **not built** = nothing in the tree; **conflict** = the design draws
something the tree's constraints or the honesty rule forbid as drawn, with the honest form
named. "Deviation, ratified 09-19" marks a place the tree deliberately departs and a ruling
or TODO entry records why; under goal item 5 those now have to move or be re-argued.

### A. Frame

| Element | Design | Ours (tree) | Status |
|---|---|---|---|
| Three columns 280 / 1fr / 360, ruled not gapped | `:165` `grid-template-columns:280px 1fr`; `:166` `border-right`; dock `:310` `border-left`; `:742` `mainCols = "1fr 360px"` | `useTerminalSurface.ts:32-33` `THREADS_WIDTH = 280`, `DOCK_WIDTH = 360`; `TerminalSurface.tsx:284` `borderRight`; `terminal.css:20-22` `.row.terminal-columns { gap: 0 }`; `terminal.css:454-460` dock `border-left` | **built** (`99199e5`) |
| Well is its column: no resting border, no corner, no gutter | `:200` section with `background: var(--well)` and no border | `TerminalSurface.tsx:138-151` comment records the 2026-09-19 measurement; `base.css:4451-4454` focus ring only under `[data-split]` | **built** (`99199e5`) |
| Single pane draws no outline | `:200` nothing | `base.css:4451` `[data-split] [data-pane][data-focused] { outline: 1.5px … }` — single pane has no ring | **built** |
| Column-collapse controls | Design: dock has a 26px `×` in its own header (`:315`); Threads column has none; Terminal artboard has no re-open control at all (only Board `:105`) | `TerminalSurface.tsx:152-208`: two 28px chevron `Button size="band"` at either end of the 36px tab band, reserving ~68px of the strip | **drift** (Tervin's own, argued at `:138-151`). Design gap: no re-open path on Terminal. Spec must say where re-open lives. |
| Explorer column | none in artboard | `TerminalSurface.tsx:249-265` `ExplorerColumn` when `appearance.explorerVisible` | **beyond design** (setting; off by default). Record only. |
| Pane splits / pane tree | none; the design's well is one grid | `PaneTree` at `TerminalSurface.tsx:104-115`; load-bearing invariant "Panes are a tree" (CLAUDE.md) | **conflict, resolved by invariant**: splits stay; the design is silent. Spec must say a split draws the design's single-pane geometry per leaf plus the pane head (R3). |
| Pane head | none | `TerminalPane.tsx:5778` `PANE_HEAD_H = 29`; drawn only when the tree holds >1 pane (`:5791-5805` comment, `:6052-6060` `if (!split && !asked)` returns name-only span) | **built per R3** (split-only). Single pane = design. |
| Frame hint (32px key-cap row) | none | removed; `TerminalSurface.tsx:122-127` | **built** (gone) |
| Tab band ground and rule | `:201` `height:36px; border-bottom:1px solid var(--bd); background:rgba(10,11,15,0.6)` | `terminal.css:39-57` `.terminal-band { height: var(--tabstrip-h); background: color-mix(in srgb, var(--tervin-bg) 60%, transparent); border-bottom: 1px solid var(--tervin-line) }`; `base.css:363` `--tabstrip-h: var(--h-36)` | **built** |

### B. Threads column

| Element | Design | Ours (tree) | Status |
|---|---|---|---|
| 44px head: "THREADS", count chip, `+` | `:167-171` `height:44px; gap:8px; padding:0 10px 0 14px; border-bottom`; label mono 11px `.06em` uppercase `--ink2`; count mono 11px `--mut` border radius 6 `padding:1px 6px`; `+` 28×28 radius 6 `--ink2` bordered | `ThreadsColumn.tsx:43-60` `<header className="row threads-head">` with `.label`, `Chip kind="count"`, `Button size="band"` + `IconPlus`; `terminal.css:104-121` `height: var(--h-44); gap: var(--sp-3); padding: 0 var(--sp-4) 0 14px; border-bottom`; label `--text-meta` (11.5) `--tervin-ink-2` | **built**, label 11.5 vs 11 (no 11 rung; `terminal.css:113-116` says so). `+` is a ghost band button; design's has a 1px `--bd` border. Minor drift. |
| Count = total shown | `:670` `threadCount = shown.length` | `useThreads.ts:661-667` `total: shown.length` | **built** |
| List inset 10, gap 8 | `:172` `padding:10px; gap:8px` | `terminal.css:129-136` `.threads-list { padding: var(--sp-4); gap: var(--sp-3) }` | **built** |
| Filter field / Clear / Forget-all row | none anywhere in the artboard | `ThreadsColumn.tsx:62-125` a second band under the head | **drift**. 2026-09-19 columns list finding 10 said fold into the head; not done. |
| Group headings (FAILED / DONE …) | none; one flat list ordered by `threads` | `ThreadsColumn.tsx:169-196` `<section>` per group with heading + decisions chip | **drift** (deliberate; a11y argument at `:172-174`). Design is one list. |
| Empty state | `:190-196` `padding:48px 12px`; "No agents running" 15/600; "Start one from the Board or type a command below" 12 `--mut`; 32px cyan-outlined "New Thread" button | `ThreadsColumn.tsx:140-162` three `Empty` states + no-match; `terminal.css:156-163` `padding: var(--sp-9) var(--sp-4)` = 26 (no 48 rung, said at `:149-154`); route is a chord sentence (`Empty.tsx:77-80`), not a button | **drift**: 26 vs 48 inset; sentence vs button; copy differs. Three states are the honest form and stay (`useThreads.ts:579-585` reason). |
| Thread card click | `:684` `select: () => setState({ activeThread })` — stays on Terminal | `useThreads.ts:379` `if (focus) s.setSurface("agents")` — leaves the surface | **conflict with the design's own behaviour**. Middle-click selects in place (`ThreadsColumn.tsx:207-211`). Spec must make primary click select in place and offer "Open in Agents" explicitly. |

### C. Thread card (`:174-188`, `:673-685`)

| Element | Design | Ours (tree) | Status |
|---|---|---|---|
| Box: `min-height:88px; radius 10; padding 12; gap 9; bg --panel; glass` | `:174` | `terminal.css:178-182` `.threads-card > .glow-card { min-height: 88px; padding: var(--sp-5); gap: var(--dc-3) }`; `.glow-card` base = `--tervin-glass` `rgba(23,25,34,0.82)` + blur (columns list §3 table verified at `glow.css:150-162` on 09-19) | **built** |
| Running / waiting edge: neutral 1px border + bloom (`--shcy` 24px/35%, `--sham` 18px/30%) | `:682-683` | `terminal.css:202-210` `.threads-card > .glow-card.is-running { border-color: var(--tervin-glass-border); box-shadow: var(--tervin-glow-cyan) }`, waiting → `--tervin-glow-amber` | **built** (R7) |
| Selected edge: `1.5px solid <state>99` + `0 0 22px <state>40` | `:682-683` `sel ? …` | `glow.css:244-248` `.glow-card.is-selected { outline: 2px solid color-mix(accent 40%) ; outline-offset: 2px }`; no override in `terminal.css` | **drift, ratified 09-19** (columns list §4 "keep our selection ring"). Under goal 5 → move to the design: the state colour is already on the card as `card.stateColour` (`useThreads.ts:492`), so a `--card-state` property is one line. |
| Role tile 24×24 radius 7 filled, 14px glyph `#0A0B0F` | `:176` | `ThreadsColumn.tsx:237` `<RoleTile role={card.role.icon} />`; `glow.css:1387-1410` 24px, `border-radius: 7px`, `background: currentColor`, glyph `--tervin-role-ink` | **built** (tile). Role *value*: `ThreadView.role` exists (`store.ts:2630`) and is read (`useThreads.ts:482-490`), but is written only by a launch that carries a Role, and `useFleet.ts:227-228` says it "is null for every Thread until the `role_*` commands have been used". The tile draws `custom` grey meanwhile and the word is omitted (R5). **Buildable for the subset** once launch plumbs `role_id` (critic-rules §1 lists that as open). |
| Name 14/600 ellipsis | `:177` | `ThreadsColumn.tsx:240-246` `.threads-title`; `terminal.css:220-222` `font-weight: 600` | **built** |
| Status pill, row 1 right; mono 10.5 500 `.06em` uppercase; `border <state>59`; glow; 6px dot pulsing | `:178`, `:644` `pill()` | `ThreadsColumn.tsx:300-316` `<Pill register="machine" />` with `marginLeft: auto`; `glow.css:331-339` `.is-machine { gap: var(--dc-1); padding: 0 var(--dc-2); background: transparent; font-family: var(--font-meta); font-size: var(--text-chip); letter-spacing: .06em; uppercase }`; glow/pulse under `[data-live]` (columns list §6 verified 09-19) | **built**. Label carries ` · observed` where unenforceable (`useThreads.ts` composes) — honesty addition, keep. |
| Kebab on row 1 | none on the Thread card (design's kebab is the Board card `:135`) | `ThreadsColumn.tsx:320-325` `<Kebab>` | **beyond design**, keep (Pause/Kill/Rename/Copy bundle). |
| Action line 12px `--ink2` | `:180` | `ThreadsColumn.tsx:356-364` `.meta truncate` (11.5 muted) | **drift**: 11.5 muted vs 12 ink-2. |
| Gate word, provider-gated chip, kill row | none | `ThreadsColumn.tsx:328-354`, `:442-457` | **beyond design** (honesty), keep. Cards run to 7 rows vs 4. |
| Sparkline 44×16, opacity .6, stroke 1.3 in state colour; or "no tokens reported" 11px `--mut` | `:182-183` | `ThreadsColumn.tsx:378-417` own `<svg>` `SPARK_W/H`, `stroke={card.stateColour}` 1.3, `.threads-spark { opacity: .6 }` (`terminal.css:232-236`); `Sparkline series={null}` speaks the sentence when `!card.tokensReported` | **built**. Axis is elapsed time per `tokenline.ts` (R8). Verify `SPARK_W/SPARK_H` = 44/16 in `useThreads.ts` (not read today; 09-19 list had 60×18). |
| Elapsed mono 11.5 tabular `--ink2`, pushed right | `:184` | `ThreadsColumn.tsx:418-426` `.threads-elapsed`; `terminal.css:245-247` `--tervin-ink-2` | **built** (counts since last event, null when idle — `useThreads.ts:404`; design counts from a fabricated start). Honest form; keep. |
| One figure: `tok/s` or `$cost` or "" | `:678` | `ThreadsColumn.tsx:432-439` `card.figure` kind rate/cost; absence in words | **built** |
| Deadline line 11.5 amber | `:187`, `DEADLINE` `:492` | `ThreadsColumn.tsx:340-348` `tone-amber` from `deadlineFor` | **built** |
| `aria-label` = name, status, action; `role="button"` | `:174` | wrapper `<div>` has `onClick`/`onKeyDown` but no `role`/`tabIndex`; inner `Card` has `tabIndex=0` `aria-selected` (`Card.tsx:54-55`) | **drift** (a11y), one line. |

### D. Tab strip (`:201-210`, `:686-690`)

| Element | Design | Ours (tree) | Status |
|---|---|---|---|
| Tab 36 tall, `padding 0 12`, gap 7, 12.5px sans, `border-right --bd`, no corner | `:203` | `App.tsx:2466-2527`: `height: var(--tabstrip-h)` (36), `padding: 0 var(--sp-5)` (12), `gap: var(--sp-2)` (6), `fontSize: var(--text-control)` (12.5), `tabRule` right border, no radius (`:2103-2107` comment) | **built**; gap 6 vs 7 (`--dc-2` is 7 and exists). |
| Selected: ink, well fill, 2px `--grad` bar on the well edge | `:206`, `:687-689` | `App.tsx:2489` `background: selected ? var(--tervin-well)`, `:2664-2680` `data-tab-mark` 2px `var(--tervin-gradient)` on `wellEdge` | **built** |
| Status glyph `[!?]` / `[✓]` / `[!]`, mono 10.5, amber when dirty — a **worktree-status** marker (`:539-541`, `:688`) | `:204` | `App.tsx:2273-2280` glyphs `[!]` bell amber, `[…]` running teal, `statusGlyph(finished)`, `[×]` exited, `[ ]` idle — an **activity** vocabulary, 3ch mono (`:2544-2569`) | **drift in meaning**: same slot, same register, different fact. Design's fact (dirty worktree) is observable (the top bar draws it at `:69`). Spec must say which fact the slot states, or that both are drawn. |
| `+` 36×36 | `:209` | `App.tsx:2737-2769` `width/height: var(--h-36)` | **built** |

### E. Well and Block cards (`:212-241`, `:691-706`)

| Element | Design | Ours (tree) | Status |
|---|---|---|---|
| Well body padding `14px 16px 18px`, mono 14, line-height 1.5 | `:212` | `TerminalPane.tsx:5480` `"var(--dc-5) var(--sp-7) var(--sp-7) calc(var(--sp-7) + 3px + var(--block-card-gutter))"` = 14 / 16 / 16 / 16+3+gutter; font/line-height are the user's appearance (`App.tsx:522-524`) | **built** except bottom 16 vs 18 (no rung) and left = 16 + 3 + gutter (the gutter is the design's own three terms, `base.css:458-483`). Font size is a user setting, not a design pixel. |
| Card box: radius 10, `bg rgba(18,19,26,0.55)` → `#101117`, glass, border `--bd` / running `rgba(34,211,238,.28)`, running shadow `--shcy` | `:216`, `:699-700` | `base.css:4003-4030` `.block-card-box { border: 1px solid var(--block-card-edge); border-radius: var(--radius-card) }`; fill = row tints `--tervin-well-card` `#101117` (`themes.ts:763`); edge `color-mix(well-ink 9%)` → `#24252B` vs design `#26262C` (`:3700-3708`); running edge `color-mix(well-running 28%)` (`:3665`); **running bloom built** `base.css:4032-4034` `[data-live] .block-card-box { box-shadow: 0 0 24px color-mix(well-running 35%) }` | **built** (R1 form A). No `backdrop-filter` (invariant: no filter on the xterm stack, `TerminalSurface.tsx:24-39`) — conflict resolved by invariant. **Stale comment**: `base.css:4036-4054` still says the bloom "is not drawn"; the rule two lines above draws it. |
| 12px gap between cards | `:216` `margin-bottom:12px` | 3px inset, ceiling photographed against descenders (`base.css:3982-3996`, R1) | **conflict** (rows are xterm's). Honest form: 3px inset + the shell's own blank line. |
| Accent bar 3px in state colour | `:217` | `base.css:4068-4079` `.block-card-accent { width: 3px; background: var(--block-card-status) }` | **built** |
| Accent bar pulses while running; pill dot pulses while glowing | `:217` `barAnim`, `:227` `dotAnim` `pulse 1.6s` | no `animation` anywhere in `base.css:3600-4300` (awk scan) | **not built**. Permitted (live element; `motion.test.ts`). |
| Header: `min-height:34px; gap 9; padding 8px 12px`; `border-bottom` only when open | `:219`, `:701` | `base.css:3698-3737` row = terminal row (18.2px at default), `gap: var(--dc-3)` (9), `padding: 0 var(--sp-5)` (0 12), `border-bottom` always | **conflict** on height (R4); gap/inset built; bottom rule drift (design: open only — and since R17 a card is always "open", so always is correct now). |
| Collapse chevron | `:220` | removed, R17 (`66ef05c`); `BlockHeader.tsx:11-21` | **conflict, ruled** (fake parity). |
| Role tile 18×18 radius 5 filled, glyph `#0A0B0F`; role label mono 10.5 uppercase in role colour | `:221-222` | `base.css:3773-3808` 18px, 5px, `background: currentColor`, glyph `--tervin-role-ink`; `.block-card-role` uppercase `.06em`; `BlockHeader.tsx:171-178` draws both only when `role !== null`; `TerminalPane.tsx:4319-4334` `blockRole(block.thread_id)` reads `threads[id].role` | **built for the subset** (R5). Same launch-plumbing gap as the Thread card. |
| Command 12.5 mono `--ink2` | `:223` | `base.css:3818-3823` `--text-control`, `--tervin-well-ink-2` | **built** |
| Duration mono 11.5 tabular `--mut` | `:224` | `base.css:3845-3853` `--text-meta`, `--tervin-well-muted`; absent while running (`BlockHeader.tsx:36-38`) | **built** |
| Checkpoint chip 20px mono 10.5 `.06em` `--mut` bordered; title "Checkpoint cp_X, written when this Block finished" | `:225`, `:695` | `grep -rn "checkpoint\|Rewind" ui/src` → nothing. Crates' only "checkpoint" hits are SQLite WAL (`block-engine/src/store.rs:5365`) and a test helper (`tervin-app/src/work.rs:4120`) | **not built**. What *writes* a checkpoint is unspecified (`spec-rewind.md:51-56`; TODO.md "What writes a checkpoint is unbuilt"). |
| `Rewind here` on any non-running Block; toast "Rewound to N. 3 later blocks set aside, the worktree is unchanged" + Undo | `:226`, `:626-635`, `:696-697` | nothing in `ui/src` | **not built**. Display half specified in `spec-rewind.md` (rebuild scrollback from recorded bytes; four rules) and `plan-rewind.md`. |
| State pill 20px, mono 10.5 500 uppercase, word in state colour, border `<state>59`, glow, dot | `:227` | `base.css:3883-3908` row-height pill (R4), 6px corner, `0 var(--dc-2)`, gap `--dc-1`, border `color-mix(status 35%)`, uppercase `.06em`, 500 (`:3929-3931` re-asserted against xterm's rule); **two `color` declarations**: `:3895 color: var(--block-card-status)` then `:3907 color: var(--tervin-well-ink)` — the later wins, so the word renders in well-ink, not the state colour. `contrast.test.ts:1276` asserts the first declaration exists; `:1573` says the word "is `--tervin-well-ink`". | **drift** (word colour) with a self-contradicting rule and two comments that disagree (`:3864-3870` vs `:3891-3894`). Verified by reading the cascade, not by render. |
| Body lines: `flex; gap 10; padding 1px 6px; radius 3; pre-wrap`; timestamp mono 11.5 tabular `--mut` on the **left** | `:232` | `base.css:4121-4138` `.block-card-time` in the leading gutter, `left: calc(var(--dc-5) - var(--block-card-gutter))`, `padding: 0 var(--sp-4) 0 var(--sp-2)` (6 before, 10 after); `--block-card-stamp: 56px` (`:494`); `blockcards.ts:725` `title = "Tervin received this line at … not when the program wrote it"`; replayed rows draw nothing (`:285-290`, `:979-983`) | **built** (`60a0070`, owner's overturn of R16). It is a receive time, named as such. Cost: `base.css:469-477` says "about eleven of eighty-six columns"; `TODO.md` (gutter item) says "13 of 86". Two numbers for one cost. |
| Diff lines on green/red 14% grounds with matching ink | `:550-552` | `blockcards.ts:84-85`, `:576-611` `difflines` scan, `diffAdd/diffDel` alpha from `themes.ts`; `.block-card-band` carries the ground to the trailing edge on the DOM renderer (`:739-756`) | **built** |
| File paths in cyan | `:549` | `ui/src/terminal/pathdecorations.ts` | **built** |
| Fresh last line `slidein 200ms` | `:232`, `:705` | nothing (rows are the grid) | **conflict**: motion over a program's rows. Honest form: none. Record so it is not raised. |
| Trailing prompt + pulsing block cursor | `:239-240` | the shell's own prompt and xterm's cursor | **n/a** (design simulates a shell). |

### F. Composer (`:243-264`, `:707-734`)

| Element | Design | Ours (tree) | Status |
|---|---|---|---|
| Band: `padding:10px 12px; border-top --bd; background rgba(10,11,15,0.5)` → `#0C0D12`, *darker than the well* | `:243` | `Composer.tsx:56-66` `padding: var(--sp-2)` (6), `background: var(--tervin-panel)` = `#171922` (`themes.ts:793`) — eleven steps *lighter* than the well | **drift** (09-19 terminal list §12, still open). |
| **One 44px row**: route toggle, mono 13.5 `<input>`, model chip, 32px send; bordered, radius 8, `bg rgba(255,255,255,0.02)`, `padding 0 6 0 10` | `:256-263` | **Two rows** (owner's 2026-09-19 choice, TODO.md "The composer is two rows … of three offered"): a 3-line `<textarea>` (`Composer.tsx:157-196`) then `.composer-band` (`:205-306`) holding route, **profile Select**, model Select, Pill, primary; then optional attachments / note / queue / launch line with an **isolation Toggle** (`:411-432`). `terminal.css:316-351` records the 09-26 photograph: band measured 481 of 696 at 1440. | **conflict with goal 5**. The design's composer is a *message box for the active Thread* (`:711` placeholder "Message the Thread"); launching with profile/role/isolation is the **launch modal** (`:414-456`). Ours is a launcher. See §3 below for the spec sentence. |
| Route toggle 28/26, radius 6, 11.5/500, `--grad` on selected, `#0A0B0F` ink | `:257-258`, `:707-709` | `Composer.tsx:207-212` `<Segmented size="chip">`; `glow.css:838-848` `height: var(--h-28); border-radius: var(--radius-chip); font-size: var(--text-meta)` | **built** |
| Placeholder: Agent "Message the Thread. Type @ to address another one." / Terminal "Fills the prompt. Press Enter in the well to run it." | `:711` | three strings (`strings.ts:884-887`, 09-19 verified) naming ⌘⏎ and `@` attaches a file | **drift in copy** (deliberate, longer, names the chord). Keep the chord; spec should pin the sentences. |
| Enter sends | `:713` | ⌘⏎ sends; Enter is a newline | **deviation, ratified** (a prompt is a paragraph; `useComposer.ts` 09-19 §19). Interaction, not pixels — keep, state in spec. |
| Mention popover: 320px, radius 10, border accent 35%, `bg rgba(13,14,20,0.97)` glass `--e3`, z 20, 6px above, left 12; head "Address a live Thread" mono 10.5 uppercase `--mut` `padding 7px 11px`; rows 36px gap 9 inset 11: 18px role tile, `@handle` mono 12.5, detail "Coder, Running" 11.5 `--mut` right | `:244-255`, `:714-718` | `Composer.tsx:100-145` `.overlay-surface composer-mentions`, head `.label composer-mention-head` (`terminal.css:263-266` `padding: var(--dc-2) var(--dc-4)`, rule); rows `.composer-mention` (`terminal.css:283-296` `height: var(--h-36); padding: 0 var(--dc-4); gap: var(--dc-3)`); `RoleTile` (24px, only when `mention.role !== null`); handle mono; detail pushed right. Handles slugified, capped at 32, de-duplicated `-2` (`useComposer.ts:222-300`). Rows = live Threads whose handle starts with the typed token (`:524-532`). Drawn above `PathComplete`, both answer `@` (`:82-99`). Width = full composer, corner = overlay's (`terminal.css:250-261` argues both) | **built** (R2 overturn) with **drift** on width (full vs 320) and corner (overlay vs 10), both argued. Lead string `strings.ts:978` "Address a live Thread" exact. **Stale comment** `Composer.tsx:124-127`: "no `role_*` command is registered" — false, `tervin-app/src/lib.rs:1186-1188` registers `role_list/save/delete` (`60a0070`). |
| Model chip 28px, 6px violet dot, 11.5 `--ink2`, bordered radius 6, title "Model for this Thread", drawn when route Agent and active Thread is CC; cycles the **running Thread's** model | `:261`, `:720-722` | `Composer.tsx:257-268` `<Select size="chip">` when `hasModels && modelUnsupported === null` (capability, not runtime name); `useComposer.ts:816` scope = "applies to the next launch" while running | **drift** on form (Select vs cycling chip); **conflict** on scope (nothing changes a running session's model; `model_selection` is a declared capability). Honest form in the designed slot: the chip, titled with the scope sentence. |
| Role in the composer | **none** — role is picked in the launch modal `:437-439` | none in `Composer.tsx` | **n/a**. The task's "role" belongs to the modal (another extract). |
| Effort | **none anywhere in the design** (`grep -ci effort Tervin.dc.html` → 0) | `useComposer.ts:771` sends `s.activeEffort`; the picker is `ThreadPanel.tsx:1710-1730`; `crates/tervin-work/src` has no `effort` (critic-rules §1, re-checked) | **beyond design**. A spec that draws effort has no design slot; it must name one or keep effort in the modal/ThreadPanel. |
| Send 32×32 radius 6 `#0A0B0F` on `--grad` + `--shvi`; Stop = red `#F0716B`, no glow, square glyph; derived from `blocks.some(running)` | `:262`, `:723-727` | `Composer.tsx:282-305` `<Button size="inline">` (32px, `glow.css:647-650`), `variant={stops ? "danger" : "primary"}` (red `.is-danger` `glow.css:737`); word label kept; `stops` from `turn_active` + `interrupt: supported` (R9) | **built** on height, colour, Stop-red; **drift**: labelled pill vs icon square, radius 8 vs 6, padding 11 vs square. R9 keeps the derivation (design's is wrong). |
| Send toast with a Ledger route ("dispatched through Tervin Rules") | `:733` | notices pushed, no Ledger route (09-19 §24) | **drift** (small). |
| Attachments row, held-prompt queue, turn-limit note, launch line (isolation Toggle + destination path) | none | `Composer.tsx:317-432` | **beyond design** (honesty / consent). Where they go if the composer becomes one row is the spec's question (§3). |

### G. Status bar (`:266-271`, `:735-739`)

| Element | Design | Ours (tree) | Status |
|---|---|---|---|
| 28px, `padding 0 12`, gap 16, mono 11.5 tabular `--mut`, `border-top`, `bg rgba(10,11,15,0.7)` → `#0B0C10` | `:266` | `StatusBar.tsx:247-276` `--h-28`, `0 var(--sp-5)`, `var(--sp-7)`, `--font-meta` `--text-meta` tabular muted, `borderTop`, `background: var(--tervin-bg)` (comment `:253-265` argues bg ≈ design to a step) | **built** |
| `node v22.11.0` `pnpm 10.32.1` | `:267` | `StatusBar.tsx:621-673` `ToolVersions` over `api.toolchain()` (`api.ts:4354`, `tervin-app/src/toolchain.rs`); three sentences: version / not installed / version unknown; versions hold width | **built** (post 09-19; the 09-19 list said "no source at all"). |
| Isolation with an 11px **inline SVG** case icon, in `--ink2` | `:268` `<svg …><rect x=2.5 y=5.5 …/><path d="M5.5 5.5v-3h5v3"/></svg>{{ activeIso }}` | `StatusBar.tsx:334-339` `bar-isolation` word only, band ink; comment `:312-321` refuses the glyph as "U+29C9 … in neither bundled face" | **drift**, and the refusal rests on a **misreading**: the design's isolation icon is an SVG path, not a codepoint. U+29C9 (⑂) is the *branch* glyph at `:69` and `:213`. An SVG in `icons.tsx` has no font-matching problem. Ink: design `--ink2`, ours muted. |
| `CPU 34%` value in **cyan**, `RAM 41%` value in **violet**, right-aligned; hover → "34%, agents 8% of 34%" | `:269-270`, `:736-739` | `StatusBar.tsx:776-879` `MachineLoad` over `api.systemLoad()` (`tervin-app/src/commands.rs:6475`), polled on `MACHINE_POLL_MS`, hover expands to "34%, Tervin at least 8% of 34%" (`:909-911`), refusal sentence when the process table fails; **no colour on either figure** by decision (`:771-774` "accent as text has one exception … a file path") | **built** (data, hover, honest attribution wording); **drift, ratified** on the two colours. Goal 5 → draw them. The design's own `--cy`/`--vi` on a figure is a pixel, not a claim. |
| Only five fields | `:267-270` | plus shell, directory, host, branch, agents, background tasks, mode, model, Thread state, cost, disclosure (`StatusBar.tsx` 290-600) | **beyond design**; and it is why `TODO.md` records fields ellipsed to `W…`/`c…`/`St…` at 708px. Spec must say which fields stay on the band (design's five + what has no other home) and where the rest go (pane head in a split; inspector). |

### H. Inspector (the dock's bottom sheet, `:370-392`, `:1038-1060`)

| Element | Design | Ours (tree) | Status |
|---|---|---|---|
| Sheet: absolute bottom of the dock, `max-height 48%`, `padding 12`, `bg rgba(10,11,15,0.94)` glass, `border-top`, shadow `0 -12px 32px` | `:371` | none | **not built** |
| Head: kind chip (mono 10.5 uppercase, coloured by kind agent/tool/gate/join/you), title 13.5/600, 22px close | `:372-376` | none | **not built** |
| Flag box (stalled / bottleneck / deadline), 6px dot, 11.5 text, border/bg by flag colour | `:377-382` | none | **not built** |
| Rows: 12px, key 112px `--mut`, value mono; `--ink2` when observed, `--mut` when "not reported by this runtime" | `:383-387`, `:910-915` | none | **not built**. The data shape is honest already (two inks for observed/absent). |
| Actions 30px radius 7: "Open <name>" (cyan), "Show in Threads view", "Full trail" | `:388-390`, `:1054-1058` | none | **not built** |
| Opened by node click, in place | `:1009` `click: () => setState({ sel })` | `useFleet.ts:235-241` `onNodeClick → setActiveThread + setSurface("agents")` — leaves the Terminal | **conflict with the design's own behaviour**: a click opens the sheet; "Open" is the navigation. `ContextInspector` (`App.tsx:1241`, zone 4, 330px column) is a different component and not this. |

---

## 2. Reconciliation with the 2026-09-19 record

What the three lists and the rulings said, and where each stands today.

| Record item | Then | Now |
|---|---|---|
| terminal-change-list §1 well colours | running was `#625CFF` | `--tervin-well-running` cyan, accent split to focus-only (`base.css:3657-3661`; TODO.md "The well's four state inks") — **done** |
| §2 Block card box | "form A's ceiling, form B deleted" | R1: the accent decoration is the box; border/corner/bloom built (`base.css:4003-4034`) — **done**, 12px gap remains a conflict |
| §3 header inks | four elements one grey | five inks built (`:3818-3853`); state word colour overridden at `:3907` — **mostly done, one defect** |
| §4 pill | dot and word | R4 pill at row height (`:3883-3908`) — **done** |
| §5 role | the word `agent` | R5: element absent until a role is known; tile/label built; link to launch still open — **done for the subset** |
| §6/§7 tab strip | 29px, 12px corner, mono, no gradient | 36px, no corner, sans, gradient mark (`App.tsx:2466-2680`) — **done**; glyph slot states activity, not dirtiness — **open** |
| §8 pane head + frame hint | 61px of furniture | R3: head split-only, hint gone — **done** |
| §9 `@` | file picker | R2 + overturn: Thread list above the file list, both answer `@` (`Composer.tsx:82-153`) — **done** |
| §10 gutter timestamps / diff grounds | not built; R6 refused; R16 right side | R6 overturned, R16 overturned by owner: **left**, receive-time, replay draws none (`60a0070`) — **done** |
| §11 status strip four fields | no source | node/pnpm via `toolchain`, CPU/RAM via `system_load` with hover share — **done**; colours and SVG icon — **open** |
| §12 composer ground | `#171922` | still `var(--tervin-panel)` (`Composer.tsx:64`) — **open** |
| columns list §1–§3, §6–§8 | head, inset, card numbers, pill register, weight, sparkline | all built (`terminal.css`, `ThreadsColumn.tsx`) — **done** |
| columns §4 selected edge | "keep our ring" | still the accent ring (`glow.css:244-248`) — **open under goal 5** |
| columns §10 filter row into the head | proposed | still a separate band (`ThreadsColumn.tsx:62-125`) — **open** |
| columns §12 / R8 sparkline axis | per-turn deltas, no stamps | `tokenline.ts` plots against elapsed time (`ThreadsColumn.tsx:374-377`) — **done** as R8 ruled; R8 still to be re-read against the three-view dock (other agent) |
| columns §13/§17 route rung, red Stop | 36/8/12.5; gradient Stop | `Segmented size="chip"`, `Button variant="danger"` — **done** |
| columns §16 model control | 180px Select; "next launch" | `Select size="chip"`; scope sentence kept — form still a Select, **open** |
| columns §19 toggle strips | two 32px columns | moved into the 36px band's ends (`99199e5`) — **done**, still Tervin's addition |
| R17 collapse | chevron + curtain | removed (`66ef05c`) — **done** |
| spec-rewind.md | display half specified | nothing built; checkpoint writer unspecified — **open** |
| TODO.md open items touching this surface | status strip ellipsis; wrapped command line drawn as output; graph single-node zoom; six "0s" ticks; roles form defects | all still open (TODO.md "What this round has already cost" block); none in the six commits since 09-19 |

Two numbers the record disagrees with itself on: the gutter's cost (`base.css:469-477` "about eleven of eighty-six"; TODO.md gutter entry "13 of 86, not the 9 R16 estimated"). A spec should quote one and say it was measured.

---

## 3. What a Terminal spec must say to reach the T

Each line is a decision the design forces and the tree has not yet taken, or a place the
tree deviates and goal 5 says it now moves. Evidence is in the tables above.

1. **The composer is the design's one 44px row** (`:256-263`): route toggle, mono 13.5
   input, model chip (when the capability allows), 32px square send/stop. It *messages the
   active Thread* (`:711`). Starting a Thread moves to the launch modal (`:414-456`) via the
   column's `+` (`:170`) and "New Thread" (`:194`); profile, role, isolation and the
   destination sentence live there. The attachments list, held queue and turn-limit note
   stay, drawn *under* the row only when non-empty (the tree's own rule,
   `Composer.tsx:308-310`). State explicitly that this retires the 2026-09-19 "two rows"
   ratification. Keep ⌘⏎ and say why the design's bare Enter is not copied.
2. **Composer ground `rgba(10,11,15,0.5)` over the well** (`:243`) → composed from
   `--tervin-bg` the way `.terminal-band` already is (`terminal.css:55`), not
   `--tervin-panel`.
3. **Checkpoint chip and `Rewind here`** (`:225-226`): adopt `spec-rewind.md`'s four rules
   for the view; *name what writes a checkpoint* (a `git-service` operation per finished
   Block, cost, untracked files) or draw the chip only where one exists and say "no
   checkpoint" otherwise. A Block with no checkpoint draws no chip (R5's shape).
4. **Block state word in the state colour** (`:227`): delete `base.css:3907`'s second
   `color`; make `contrast.test.ts:1276` and `:1573` agree.
5. **Running Block accent bar and pill dot pulse** (`:217`, `:227`): add the two loops
   under `[data-status="running"]` / `[data-live]`; `motion.test.ts` already licenses them.
6. **Thread card selected edge is the state's colour** (`:682-683`): `1.5px <state>99` +
   `0 0 22px <state>40` via a `--card-state` property on `.threads-card`; drop the accent
   outline for this surface.
7. **Primary click selects in place** (`:684`) on the Thread card and the graph node
   (`:1009`); "Open in Agents" / "Open <name>" is the explicit action. Fix
   `useThreads.ts:379` and `useFleet.ts:235-241`.
8. **The inspector sheet** (`:370-392`) inside the dock: kind chip, title, flag box, k/v rows
   with two inks (observed `--ink2`, "not reported by this runtime" `--mut`), three actions.
   Data: Thread (runtime, tokens in/out, finish reason, elapsed, cost, isolation), tool
   (command, exit, duration, result), gate (command, classification, verdict, answered-in,
   deadline kind, Ledger hash). Every row's absence sentence is already the design's own.
9. **Status bar**: CPU value cyan, RAM value violet (`:269-270`); the isolation icon as an
   SVG from `:268` (correct `StatusBar.tsx:312-321`, which refuses a codepoint the design
   does not use); isolation ink `--ink2`. Say which of the tree's extra fields stay and
   where the rest go, so the 708px ellipsis defect (TODO.md) is closed by design rather
   than by truncation.
10. **Threads column furniture**: filter / Clear / Forget-all move into the 44px head
    (`:167-171` is the only band); groups become one list or the spec argues the headings;
    empty inset 48 as a new `base.css` rung with its reason; "New Thread" as the design's
    32px cyan-outlined button (`:194`), not a chord sentence.
11. **Tab glyph slot** (`:204`): state the fact it draws. Design = worktree dirtiness
    (`[!?]` amber, observable from git status, already on the top bar). If activity stays,
    say the design's marker is a second slot.
12. **Roles reach the Thread**: launch writes `Task.role_id` onto `ThreadView.role`
    (`store.ts:2617-2630` already has the field); the tile, the Block header, the mention
    row and the graph then draw it with no further change. Until then the tile is `custom`
    grey with no word (R5) — say so.
13. **Mention popover geometry**: 320px wide, radius 10, z 20 (`:245`) — or write the
    argument at `terminal.css:250-261` into the spec as the ruling. Goal 5 says the design.
14. **Model chip**: the design's 28px chip with the 6px dot (`:261`), titled with the
    scope sentence the tree already composes ("applies to the next launch" while a session
    runs). Not "Model for this Thread".
15. **Send button**: 32×32, radius 6, icon only (`:262`)? The tree refuses an icon-only
    primary as a silent control (`Composer.tsx:288-292`). Spec must rule: either the label
    stays (deviation, argued) or the icon gets an `aria-label` and a tooltip and the design
    wins. Height and colours already match.
16. **Record the four conflicts so they are not re-raised**: 12px card gap (R1), 34px
    header (R4), collapse (R17), fresh-line `slidein` (grid rows), and the design's
    `turnRunning` derivation (R9). Each with its honest form.
17. **Fix the two stale comments** named above (`Composer.tsx:124-127`,
    `base.css:4036-4054`) and pick one number for the gutter's cost.

---

## 4. Not verified today

- No pixel was rendered. Every "built" is the stylesheet or JSX read against the design's
  source line; `terminal.css:281` itself notes jsdom applies no stylesheet.
- `SPARK_W`/`SPARK_H` values in `useThreads.ts` (design 44×16) were not read; the 09-19 list
  had 60×18 and `terminal.css:225` says 44×16.
- `.overlay-surface`'s corner and fill (`base.css:3087`) were not read; the mention popover's
  drift on corner/width is taken from `terminal.css:250-261`'s own statement.
- Whether `ThreadView.role` is ever non-null in a real launch today: `useFleet.ts:227-228`
  says it is null until `role_*` has been used; the launch path was not traced.
- The design's dock (`:309-409`) beyond the inspector sheet, and the launch modal
  (`:414-456`) the composer proposal leans on, are other extracts.
