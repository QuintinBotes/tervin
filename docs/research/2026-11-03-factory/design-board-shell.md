# Design vs product: Board, launch modal, palette, toasts, top bar, rail, identity, task sheet

Researcher report, 2026-11-03, read-only. Design = `docs/superpowers/specs/assets/claude-design/Tervin.dc.html`
(abbreviated `D:<line>`), read as source at HEAD `f4d0a10` (re-checked byte-identical to the owner's copy on
2026-09-26 per `docs/superpowers/TODO.md:111-117`). Product paths are relative to the repo. Status vocabulary:
**built** (matches within a token rounding), **drift** (design has it, product draws it differently),
**not built** (design draws it, product does not), **conflict** (design and the honesty/consent rule or the
Rust vocabulary disagree; needs a ruling), **product-only** (product draws it, design has no line).

Method: every row below cites a design line and a product `file:line` I read. Pixel values on the product side
come from `ui/src/design/base.css` rungs (`--sp-0..9` = 2/4/6/8/10/12/13/16/20/26, `base.css:42-51`;
`--dc-1..5` = 5/7/9/11/14, `:67-71`; text rungs `:131-139`) and `ui/src/design/glow/glow.css`.

## 0. What the 2026-09-19 change-list asked for, and what landed since (verified in the tree)

| change-list item | landed? | evidence |
|---|---|---|
| 1. glass token `rgba(23,25,34,0.82)` | yes | `ui/src/design/themes.ts:876`; `glassBorder: rgba(255,255,255,0.09)` `:882` |
| 2. line token off the blue | yes | Glow `line: "#202125"` `themes.ts:816` (design composites to #202126) |
| 3. Board header to one row | **no** | `ui/src/surfaces/board/BoardSurface.tsx:408-418` still draws kicker + title + sub-line and says so: "keeps the kicker and the one line because … seven other surfaces wear them" |
| 3. `letter-spacing:-0.02em` on title and stat value | yes | `base.css:4654`, `glow.css:2505` |
| 4. surface inset `20 20 24` | yes (24→26) | `BoardSurface.tsx:402` `var(--sp-8) var(--sp-8) var(--sp-9)` = 20/20/26, reasoned at `:397-401`; strip margin-bottom 20 ≈ `gap 16 + --sp-1 4` `:429` |
| 5. stat chip radius 12 / padding 14 16 / e1 / blur / figure beside disc / sans | yes | `glow.css:2392-2405`, `:2443-2453`, `:2500-2508` |
| 5. stat sparkline 60×24 | component yes, caller no | `StatChip.tsx:84-94`; `BoardSurface.tsx:431-450` never passes `series`; stated as absence `useBoard.ts:293-299` |
| 6. column padding 10, head 44, count chip, dashed full-width foot, `flex-start` | yes (count 20 not 24) | `board.css:20-24,30-35,58-69`; `BoardSurface.tsx:223`; `glow.css:488-496` + `Chip.tsx:14-17` keeps 20 |
| 7. card description `--ink2` 12px | yes | `glow.css:176-183`; deadline (D:145) and overlap (D:146) still absent, see §2 |
| 8. palette pill radius 8, cap first, no magnifier | yes | `base.css:1601-1629`; `ui/src/shell/TopBar.tsx:150-164` |
| 9. half-step `--dc-*` read by Glow/Board | partly | `board.css:33,61`; `glow.css:2395,2398`; the surface still writes 24→26 |
| 12. composer one row | out of this slice | `TODO.md:23` says done |

Also landed since: Roles IPC `60a0070` (`LaunchModal.tsx:180-195` offers `preview.roles`); Runs is built
(`TODO.md:66`), which makes two comments in `useBoard.ts` stale (§2, kebab).

## 1. Board surface frame

| element | design | product | status | what to write |
|---|---|---|---|---|
| surface inset | `padding:20px 20px 24px` D:102 | `BoardSurface.tsx:402` 20/20/26 | built (±2 reasoned) | nothing |
| header | one row, `h1` 22/600 `-0.02em`, `margin-bottom:16px`, nothing else D:103-106 | kicker `.label` + `h1.surface-title` + `p.surface-line` ("Every Task in this project…") `BoardSurface.tsx:412-418`, `useBoard.ts:900-902` | **drift, deliberate** | Delete the kicker and the sub-line on Board (design wins on pixels, rule 2). The comment at `:408-411` is the "product's form" argument the owner overruled. If the other seven surfaces' header is kept as a product convention, Board is the design's home surface and must match D:103 first. |
| "Show orchestration graph" button in header when the dock is closed | 28px ghost, `margin-left:auto`, D:105; dock is drawn on Board and Terminal `V.dockOpen = (surface==="board"||"terminal") && s.dock` D:740-742 | no dock on Board at all: `ui/src/surfaces/terminal/Dock.tsx` is Terminal-only; `grep -i dock BoardSurface.tsx` = nothing; stated absence `useBoard.ts:290-292` "The right dock is phase 5" | **not built** | Spec 010 must say the dock mounts on Board as well as Terminal (`mainCols "1fr 360px"` D:742) and that the Board header carries the design's toggle when it is closed. Today's spec 010 names only `useFleet`/the Terminal dock. |
| empty state | "Nothing on the board yet" 17/600; two paragraphs 14px `--ink2` (D:110-111: "A Task is one piece of delegated work: a spec you wrote, an agent you picked, and a branch it runs on … Specs live in `.tervin/specs/` … Write one, approve it, then add a Task under it."); **Add spec** button 36px cyan outline D:112 | `Empty` with route chord to Specs and a different paragraph `BoardSurface.tsx:468-486`; `.glow-empty-absent` 15/600 `glow.css:1224` | drift + **conflict** on the button | Pixels: use the design's two paragraphs at 14px `--ink2` and the 17px heading (the Glow `Empty` draws 15px). Data: "Add spec" cannot create a file — `useBoard.ts:233-234` "Tervin writes no Spec it was not given" and `block-engine` is write-free (`CLAUDE.md` `.tervin/` section). Write the button in the designed slot as the route it honestly is: "Open Specs" (same 36px cyan outline), never "Add spec". |
| failed read vs empty | design has no failed-read state | `BoardSurface.tsx:454-466` "The board could not be read" | product-only (honesty) | keep; no design slot needed, it replaces the strip |
| off-board line | none | `BoardSurface.tsx:492-496` "N cards are done or cancelled and are drawn in no column" | product-only (honesty) | keep as one `.meta` line; the design's `done` cards simply vanish (D:770-774 three columns) |
| "not built in this tree yet" panel at the foot | none | `BoardSurface.tsx:503-525`, six rows from `useBoard.ts:264-300` | **drift** against goal 5 "an absence sentence in the designed layout" | Each absence moves into its designed slot (rows below say where) and this panel is deleted when the last one has moved. Until then it stays. |

## 2. Stat strip (D:116-124)

Design: five chips, `height:96 min-width:240 flex:1 gap:12 margin-bottom:20`, disc 40 with glyph and glow when
live, value 24/600 tabular, label 12 `--mut`, filled 60×24 sparkline `margin-left:auto`. Chip list D:757-762.

| chip | design value | product | status | what to write |
|---|---|---|---|---|
| Agents active (cyan, live) | count of running Threads, glow `0 0 14px color+33` when live | `useBoard.ts:849` working Threads, `live: working>0`; glow token `glow.css:2463` | built | — |
| Specs approved (green) | `4` | `useBoard.ts:850-852`; dropped from the strip to the absence list when `spec_list` fails `:860-867` | built | when the spec read fails, draw the chip in its slot with the host's sentence as its label rather than removing the chip (slot stays, value absent) |
| Blocked (amber, live when >0) | `pending.length`, glow when > 0 D:760 | `useBoard.ts:855` no `live` ("a blocked card is stopped") | built, one deliberate difference | Design glows Blocked when >0 because its "blocked" is *threads waiting on you* (D:646 `pending`). The product's Blocked counts `status === "blocked"` cards. Two different facts under one label: write the chip as "Waiting on you" counting `threadsNeedingUser` (live, amber, matches the bell and rail), and keep the card-status count elsewhere or drop it. Either way the label must say which. |
| Cost this week, where reported (violet) | `$18.40` | absence row `useBoard.ts:265-270` "Nothing in this tree reports what a Task cost" — verified: `SealedRun.cost_json` always `None` (`docs/research/2026-09-19-design-parity.md:404-407`) | **not built, stated** | Draw the 4th chip in its slot: label "Cost this week, where reported", value "none reported" (muted), no sparkline, disc with the design's glyph, no glow. The design's own label already hedges. Value becomes a figure when spec 009 lands cost. |
| Average cycle time (neutral) | `3.4h` | absence row `:271-276` "no command reads [transitions]" — verified: `Store::transitions` exists with zero callers (`parity.md:403`) | **not built, measurable** | Draw the 5th chip; measure it: a `task_cycle_times` read over `task_transitions` (`in_progress`→`done` per Task, median over 7 days), denominator named in the `title`. Spec 001 or 016 should own the command (IPC change = plan + adversarial review per CLAUDE.md). |
| sparklines on all five | `seedA` 12-point series D:764 | none passed `BoardSurface.tsx:431-450`; absence `useBoard.ts:293-299` | **not built, measurable** | A series needs samples: write a per-window ring of the three live counts sampled on each board read/thread change (the design samples on `tick`), 12 points, drawn only once ≥2 samples exist; `Sparkline` already draws "no tokens reported" for fewer. Say in the chip `title` what the window is. |

## 3. Columns (D:125-128, 156)

| element | design | product | status | what to write |
|---|---|---|---|---|
| row | `gap:16 align-items:flex-start` | `BoardSurface.tsx:223` | built | — |
| column | `width:340/300 radius:12 padding:10 gap:12` | `BoardSurface.tsx:53-54,150-155` (flex basis/floor), `board.css:20-24` radius panel=12, padding 10; gap `--sp-5`=12 | built | — |
| header | `min-height:44 gap:9 padding:0 4px`, title 17/600, count 24px mono 11.5 `--ink2` border | `board.css:30-35` 44/9/4; `BoardSurface.tsx:161` `--text-section` 17; count `Chip kind="count"` 20px `glow.css:488-496` | drift (4px) | Count chip 24: `Chip.tsx:14-17` refuses a seventh rung. Owner ruled "to the T": add the chip at 24 inside the 44 header (it is a label, not a control, so the control-rung argument in `components.test.ts` does not bind it) or record the ruling. |
| titles | Backlog / In progress / **Review and approval** D:770-774 | `ui/src/lib/board.ts:130-149` same three words | built | — |
| refused drop sentence | in the header, `margin-left:auto font-size:11px max-width:150px text-align:right` D:128, only while a card is held | a reserved block **under** the header, `.board-drop-refusal-space` `board.css:85-96`, `BoardSurface.tsx:175-182`; the surface's own comment `:275-285` measures ~114px of permanent air and defers the fix to `TODO.md` | **drift, measured** | Draw the reason where D:128 puts it: right-aligned in the header row, absolutely positioned so it reserves nothing. Removes the reservation and the `refusalSpace` prop. |
| drop fill / ring | `rgba(139,92,246,0.06)` + `inset 0 0 0 1.5px .5` D:781-782 | `board.css:71-74` | built | — |
| legal targets | `LEGAL = {backlog:[progress], progress:[review,backlog], review:[progress]}` D:775 | transition table `lib/board.ts:79-88` mirrored from `status.rs`; `in_review` → anything but Review refused while a Pr gate is open `useBoard.ts:244-250` | **conflict, settled by the tree** | The product is right (ruling AG, `TODO.md:65`): write in spec 016 that the design's `review→progress` edge exists only through the verdict bar. |
| backlog → In progress | opens the launch modal D:789-791 | `useBoard.ts:599-602` | built | — |
| In progress → Review | moves, sets `waiting`, toasts "Verdict requested on <title>" with action **Review** D:793-795 | `api.taskMove` then silence `useBoard.ts:603-611`; no toast | **not built** | push the design's toast (tone `warn`, action "Review" → `setSurface("review")`). See §7: nothing in `ui/src` raises a Glow toast today. |
| foot button | 36px full-width dashed `rgba(255,255,255,0.16)` 12.5 `--mut`; labels "Add spec" / "Add task" / "Add task" D:156, D:771-773 | `board.css:58-69` dashed `--tervin-line`; labels "Add spec" / "Add task" / **"Open verdict bar"** `useBoard.ts:229-242`, pinned by `board.dom.test.tsx:167`; first two disabled with a reason | drift + conflict | Third label: design says "Add task"; product routes to the verdict bar. Pixels: "Add task" on all three but the disabled reason must stay. What "Add task" opens is the new task sheet (§8), which neither the design nor the product has — write it in spec 001. |

## 4. Card (D:130-154)

| element | design | product | status | what to write |
|---|---|---|---|---|
| box | `radius:10 padding:16 gap:10 cursor:grab` glass, `opacity .45` while dragged, border cyan .38 running / amber .26 waiting, ring+e1 | `glow.css:150-162` radius card 10, padding `--sp-7` 16, gap `--sp-4` 10; `board.css:3-12`; states `glow.css:224-234` (amber .38 not .26) | built (amber alpha 12 points off) | set `.is-waiting` border to 26% (`glow.css:231`) |
| role avatar | 26px disc, role letter, `role.color+"24"` tint, `title=roleLabel` D:132 | not drawn; absence `useBoard.ts:277-282`; names only reach the window through the launch (`roleNames` `:360-380`) | **not built** | Spec 005: `task_list` returns the Role's name/colour/glyph on each `TaskCard` (one join), and the card draws `RoleTile` in the design slot; no Role → no element (R5, `rulings.md:78-86`). |
| key chip | 20px mono 10.5 `.06em` `--mut` border D:133 | `Chip kind="key"` `glow.css:467-477` | built | — |
| title | 14/600 ellipsis D:134 | `BoardSurface.tsx:91-93` `fontWeight:600`, size inherits body 14 | built | — |
| kebab trigger | 24px, `aria-label="Task actions"` D:135 | `Kebab triggerLabel="Task actions"` `:99-104` | built | — |
| description | 12px `--ink2` 2-line clamp D:137 | `.glow-card-desc` | built | — |
| criteria bar | `pctLabel` right mono 11.5 `--mut`, 6px track `rgba(255,255,255,.08)`, gradient fill, `title "N of M acceptance criteria met"`; drawn only when `critN>0` D:138-140 | `Bar.tsx:46-80`, `glow.css:1247-1293`; guarded at `BoardSurface.tsx:116-120` | built | — |
| status pill | word = `ST[status].label.toLowerCase()` or "held": running / waiting on you / done / failed / paused / clarifying / ready, dot pulses when the state glows D:142, D:644 | `Pill` with Task-status words backlog / held / ready for an agent / in progress / in review / blocked / done / cancelled `useBoard.ts:217-226`; `live` from the attached Thread `:792-795` | **conflict (data)** | The design's word is the *agent's* state, the product's is the *Task's* column status; both are real. Keep the Task word (it is `status.rs`'s) and add the one observed overlay the design draws: a card whose Thread is in `threadsNeedingUser` reads "waiting on you" in amber. Write it in spec 016. |
| meta row | `fmtDur(t)  N files  tests  $cost  Port N`, mono 11.5 tabular right D:143, D:802-803 | `Port N` only `useBoard.ts:811`; the other four are dropped silently and **not in the absence list** (`:100-105` comment only) | **not built, unstated** | State each: elapsed is measurable now (`in_progress` transition timestamp → now); files/tests/cost need spec 001's gates and spec 009's cost. Add the three to `FIXED_ABSENCES` until drawn. |
| deadline line | 11.5 amber, `DEADLINE[kind]` text ("ACP agent, waits indefinitely…" / "Claude Code hook, waits about 3.5 seconds then fails open") D:145, D:492 | not drawn; not in absences | **not built, measurable** | The deadline kind is already in the store (`bellItems` `store.ts:8189-8190`, Agents inbox). Draw D:145 under the pill when the Task's Thread holds a pending request. |
| overlap badge | amber box "3 files also changed by Reviewer on AUTH-107" D:146 | absence `useBoard.ts:283-288` "Phase 7" | not built, stated | spec 013 (review in full) owns it; keep stated |
| ports line | mono 11 `.06em` D:147 | folded into meta | drift | draw as its own line per D:147 (design draws both: `Port 3001` in meta and the ports line) |
| click on card | opens the Task's Thread in Terminal; `title` "Open this Task's Thread in the Terminal" / "No agent has run on this Task yet" D:130, D:817-818, D:619-625 | no click handler; ⌘⏎ launches `BoardSurface.tsx:77-84` | **not built** | `task.thread_id` exists (`useBoard.ts:515`): click → `setSurface("terminal")` + select that Thread; draw the design's two `title`s. |
| kebab menu | 240px, radius 10, `rgba(13,14,20,.97)` glass e3 fadein 140, rows 32 12.5 with `key` right D:149-152 | `glow.css:1125-1184` 240/radius card 10/overlay/blur/e3/fade 120ms; rows 32 | built (120 vs 140ms) | — |
| menu rows | Start agent run **⌘⏎** · Edit spec · View trail · Duplicate · Archive · Delete(red) D:826-831 | Start agent run (no `key`) · Duplicate · Archive · Delete `useBoard.ts:676-710`; `KebabItem.key` exists `Kebab.tsx:79` | **drift; stale comment** | Pass `key: "⌘⏎"`. Add "Edit spec" → Specs with the Task's `spec_id` selected (Specs holds selection state; add a `selectSpec` store action) and "View trail" → Runs filtered to the Task (Runs is built, `TODO.md:66`; the comment at `useBoard.ts:669-670` "Runs, which is not built" is false, and `:670-671` "named in the surface's absences" is false too: `FIXED_ABSENCES` has neither). |
| menu reason | "Resolve open questions in this spec first" under the rows when the Spec is not approved; Start row dimmed D:823-824, D:801 | reason only for `in_review` `useBoard.ts:813-815` | **conflict** | `status.rs` deliberately allows `backlog→in_progress` under an unapproved Spec (decision 25, `TODO.md:55`), and the modal's `launch_unmet` decides. Ruling needed: either the row is dimmed with the design's sentence (reading `specs[].approved_at`, already loaded), or the design's reason is dropped. |
| Delete | immediate, toast "Deleted <title>" with **Undo** D:831 | confirm `Modal` "Delete this Task?" then notice `BoardSurface.tsx:537-575`, `useBoard.ts:943-955` | conflict, settled | the host cascades with no undo (`:950-953`); keep the confirm. Write in 016 that the design's Undo is unbuildable without a soft delete. |
| Duplicate | copy to backlog, `crit:0`, "ready" D:829 | `useBoard.ts:729-783` with criteria, none met | built (richer) | — |

## 5. Launch modal (D:414-457, D:1474-1533)

| element | design | product | status | what to write |
|---|---|---|---|---|
| scrim | `rgba(6,6,9,.55)` fadein 180 | `--tervin-scrim: rgba(6,6,9,0.55)` `themes.ts:896`, `.overlay-scrim` 120ms `base.css:3040-3046` | built (120 vs 180) | — |
| dialog | 560 / 88vh / radius 16 / padding 20 / `rgba(15,16,23,.97)` glass / violet .35 border / e3 / modalin 180 | `glow.css:1670-1685` 560/88vh/16/20/`--tervin-overlay` **#0F1017 opaque** `themes.ts:845`/35%/e3/180 | built (opaque vs .97) | make Glow `overlay` `rgba(15,16,23,0.97)` so blur reads; chrome tests composite it |
| header mark | 36px outlined tile **with a glyph** (path D:418) | `.glow-modal-mark` is an empty `div` `Modal.tsx:144` | **drift** | give `Modal` an `icon` prop; LaunchModal passes the design's path |
| title + task chip | "Start agent run" 16/600; chip 20px cyan .35 `{{modalTask}}` | `Modal title` + `subtitle` chip `glow.css:1741-1751`; subtitle is `key · title` `LaunchModal.tsx:135` | built | — |
| Model | one 44px select, grouped by provider (Anthropic/OpenAI/Google/Local), row = initial tile + name + note (runtime or red `why`), unavailable rows .45 `not-allowed`; "Runs on <runtime> at <path>" mono 11 under it; "Conversational: this runtime writes no files." amber D:423-435 | **two** fields: "Agent profile" Select then "Model" Select grouped by the chosen profile `LaunchModal.tsx:156-179`; runtime line `:212-216`; conversational `:211`; empty-list sentence `:169-173` | **drift (composition)** | Fold the two into the design's one select: groups = profiles (name as group header), rows = that profile's models with `note` = runtime id + path, `unavailable` = `lifecycle_unmet`/`located` reason (the Select already draws `.is-unavailable` red at .45, `glow.css:1636-1650`). A profile with no model list is one row for the profile itself with its note. `LaunchDraft.profileId` is derived from the chosen row. |
| Agent role | five 44px buttons in a row: 12px swatch + label 12.5/500 + `mode` mono 10.5 under; Planner/Coder/Tester/Reviewer/Custom D:437-438, D:476-482 | `Select` "Role recorded on the Task" over `preview.roles` `:180-195`; `LaunchRole` carries `colour` and `default_mode` (`api.ts:5172-5177`) | **drift** | Draw the design's button row from `preview.roles` (swatch = colour, sub-line = `default_mode`); zero Roles keeps today's sentence in the slot. Spec 005. |
| effort | **none in the design** | none (`LaunchDraft` has no `effort`; spec 007 FR-001) | spec adds what the design lacks | spec 007 must draw effort *inside* the model row's note or as a sixth-row segmented control and say the design has no slot; otherwise it is a control with no pixel authority |
| Isolation | 36px segmented Worktree/Container/gVisor; unavailable segment reads "gVisor: runsc runtime not reported by docker" at 10.5 amber .6 D:441-442, D:500-504 | `Segmented` with `unmet: "Phase 4"` per segment + one sentence under `:203-210`; strings `crates/tervin-app/src/work.rs:3353-3362` | built, honest form | when spec 008 lands, the segment's `why` comes from the probe as the design draws it |
| Branch row | 36px: "BRANCH" mono uppercase + mono cyan input + "from main at 4f2c1a0" mono 11 D:443 | `Field` "Branch" `:202`; base branch is a separate Select `:196-200`; `base_sha` in the preview `dl` `:219` | drift | one row per D:443 with the base rendered inline ("from `base_branch` at `base_sha`"), the base Select kept beside it only because the product has `base_choices` (design has none) |
| mounts line | only when iso ≠ worktree, mono 11 D:444, D:1505-1506 | always in the `dl` ("None" when empty) `:220` | drift | draw per D:444 |
| Require approval before merge | 44px row with a 40×22 switch, on by default D:446 | `dl` row "Merge approval: Merge requires a separate approval … not built yet" `:221`, text from `work.rs:3764` | **not built, stated** | Draw the designed row with the switch **on and locked**, the host's `approval_note` as the sentence under it: every launch requires a verdict today (`TODO.md:65`), so "on" is true and "off" is not offered. Spec 001's merge queue decides when it unlocks. |
| cost row | label "Estimated cost" / "Local, no metered cost" / "No run history yet in this role" (value empty), basis in `title`, value mono 14 D:447, D:1511-1516 | `dl` "Cost basis: Phase 4 adds pricing sources…" `:221`, `work.rs:3362` | not built, stated | draw D:447 with the label "No cost basis in this build" from `cost_basis` and an empty value, basis in `title`; spec 009 fills the value |
| error | red-bordered box with icon, 12.5 ink, e.g. "Worktree could not be created: branch task/k1 already exists" D:448, D:1526 | `<p class="launch-problem" role="alert">` plain `:149` + "Read preview again" button `:150`; no "already exists" sentence in `work.rs` (grep) | drift | give `.launch-problem` the design's box; keep the retry button (consent must be re-observed, `:119-122`) |
| footer | "Pick a model to launch" muted 11.5 at left; Cancel 36 ghost; **Launch agent** 44 gradient + glow, grey when blocked D:449-452 | `Button size="modal"` 44 primary `glow.css:657-679`, `disabledReason` sentence `:144-146`; Cancel ghost (no size → default?) `:139-140` | built | Cancel should be `size="form"` (36) per D:451 |
| prompt preview, fetch note, base commit, worktree path | none | `LaunchModal.tsx:148,217-223` | product-only (consent rule) | keep; "Prompt sent to the agent" is what makes the launch a consented send (SECURITY.md). Spec 007/016 should name it as a required addition the design lacks. |
| failure after launch | design rewrites card to `progress`/`running` D:1528-1530 and toasts "Agent launched: <Role> on <Task>" with **View** D:1531 | `onLaunched` re-reads; notice? — none pushed in `useBoard.ts:921-936`; no toast | **not built** | push the design's toast (`good`, action View → Terminal). |

## 6. Command palette (D:459-466, D:1535-1558)

| element | design | product | status | what to write |
|---|---|---|---|---|
| scrim | `rgba(6,6,9,.55)` fadein 140, `padding-top:14vh` z70 | `.overlay-scrim` + `paddingTop:12vh` `CommandPalette.tsx:1263-1269` | drift (2vh) | 14vh |
| card | 600 / 60vh / radius 14 / `rgba(13,14,20,.98)` glass / violet .32 border / e3 / modalin 160 | `overlay-surface` `min(680px,92vw)` / 70vh `:1280`; radius `--radius-modal` 16, border `--tervin-line`, no violet, no blur `base.css:3087-3093`; the comment `:1274-1279` justifies 680 against "the redesign draws 660", which no longer exists (D:461 is 600) | **drift** | 600 / 60vh / 14 / violet .32 edge / blur. The 92px category column (`:1460`) is the product's; design rows have none. Decide: keep the category as the row's left word (data) inside 600, or drop it. |
| header | 52px: magnifier 15px + input 14px placeholder "Search commands, surfaces and Threads" + bordered `esc` cap D:462 | `❯` glyph + input `--text-title` 16px placeholder "Actions, layouts, agents, workflows, history, aliases…" (`strings.ts:1130`) + unbordered `esc` `:1298-1381` | drift | design's magnifier, 14px, bordered cap; placeholder: the design's sentence is shorter and the product searches more — keep the product's list in the empty state (`:1428-1433`) and use the design's placeholder |
| rows | 40px, radius 8, padding 0 10, 6px **state dot** + label 13.5 + mono 10.5 hint; selected `rgba(139,92,246,.14)` D:463 | `.palette-row` padding 8/`--surface-pad`, radius **16**, no dot, category + label + hint/reason; selected `--tervin-panel` `base.css:2168-2183` | drift | radius 8, 40px, violet 14% selection; add the dot for Thread rows (state colour, D:1548) and a violet dot for surfaces |
| empty | "Nothing matches. Every surface in the rail is searchable here." D:463 | two sentences + source list `:1400-1434` | drift (copy) | keep the product's "Return puts it in the focused pane" clause (consent-rule fact) and append the design's sentence |
| entries | Go to <surface> with "Command N" hint; DEEP surfaces; "Open Thread, <name>" with role hint D:1539-1548 | far richer (actions, files, history…) | built, richer | surface rows must carry the chord the keymap actually binds (product ⌘1=Terminal, ⌘2=Board … `keymap.ts:293-305`; design ⌘1=Overview, ⌘2=Board, ⌘3=Terminal D:521, D:605) — see §9 chords |

## 7. Toast host (D:468-470, D:636-640, D:1560)

| element | design | product | status | what to write |
|---|---|---|---|---|
| host | fixed, bottom **28**, centred, gap **8**, z80 | `.toast-host` bottom `--sp-8` 20, gap `--sp-4` 10, `max-width 560`, scrolls at 25vh `base.css:1853-1876` | drift | bottom 28 (`--sp-9`=26 is the nearest rung; say which), gap 8 |
| toast | 44 min / radius 10 / `0 8 0 14` / `rgba(18,19,26,.96)` glass / e3 / toastin 240 / border `tone+59` (35%) / 6px dot / text **13** nowrap / action 28px radius 6 12/500 tone outline | `glow.css:1779-1841`: 44/10/`0 --sp-3 14px`/`--tervin-overlay` opaque/e3/240/35%/dot/text `--text-body` 14/action 28 chip-radius 6 `--text-secondary` 12 | built (13→14, opaque fill) | text 13 → the scale has no 13; `--text-control` 12.5 is what Glow maps 13 to elsewhere (`glow.css:1220-1222`) |
| dwell | 4000ms flat D:639 | `dwellFor` 200wpm with a 5s floor `lib/dwell.ts:10-16,41-47`, deliberate | **drift, deliberate** | Owner ruling: the file's own argument is sound (a two-line refusal at 4s is unreadable). If "to the T" holds, floor 4s and keep the reading-speed extension for longer sentences, which the design never draws. |
| action verb | every design toast carries one: View / Undo / Review / Ledger / Graph / Open / Change, default "OK" D:636-640 | `Toast` supports `action` `Toast.tsx:50-59`; **`pushToast` has no caller in `ui/src` outside `lib/toasts.ts` and tests** (grep 2026-11-03). Every Board sentence is `pushNotice` → `info` + "Dismiss" `ToastHost.tsx:134-148`, `useBoard.ts` throughout | **not built (vocabulary unused)** | Raise Glow toasts for the design's events: Agent launched → View (D:1531), Verdict requested → Review (D:795), Rewound → Undo (D:634), Sent to the Thread → Ledger (D:733), Approved/Refused → Terminal/Ledger (D:1310). Notices stay for conditions. Write this as one table in spec 016 with tone + verb per event. |
| notices with Dismiss | none | `NoticeToast` | product-only | keep; the design has no condition rows |
| clipboard question rows | none | `.toast-question` `base.css:1906-1917` | product-only (consent) | keep |

## 8. Top bar (D:39-82)

| element | design | product | status | what to write |
|---|---|---|---|---|
| band | 56, `padding 0 14 0 16`, gap 12, `--bd` rule | `glow.css:2198-2206` | built | — |
| traffic lights | three mock dots D:40-44 | native overlay + 68px spacer `TopBar.tsx:64,108` | built | — |
| wordmark | img 34px `mix-blend-mode:lighten`, the `<svg>` beside it is `<defs>` only D:46-62 | `--wordmark-h: 34px` `base.css:260`, blend via token `:1538` | built | — |
| **tab row** | **none** — navigation is the rail; `TABS` only dispatches ⌘1-5 D:521, D:605 | five tabs beside the wordmark `TopBar.tsx:89-92,139-143`; invariant in `CLAUDE.md` ("Five carry `tab: true`"), tests `shell.dom.test.tsx:263,269-286`; `docs/DESIGN.md:727` records it | **conflict (owner's recorded decision vs "to the T")** | The change-list (`change-list.md:180-184`) deferred this to the owner. Cost of keeping it: the pill is 300 at 1440 not 480, not centred on the window (`TopBar.tsx:66-77`), and ⌘1-5 differ from the design's. Cost of removing it: `TAB_SURFACES`, `Tabs`, two tests, `CLAUDE.md`/`DESIGN.md` lines move in one commit. The ruling has to be written in spec 016 either way; today it says nothing. |
| palette pill | 480×44, `margin:0 auto`, radius 8, `rgba(255,255,255,.02)`, gap 10, padding 0 12, 13px `--mut`; cap 10.5 mono `.06em` bordered radius 5 padding 3 6 D:65 | `.searchfield` 44/8/`--tervin-raised`/gap 10/padding 0 12/12.5 `base.css:1601-1629`; cap `<kbd>` | built (width see tab row) | — |
| default agent chip | 28px, radius 6, padding 0 9, gap 7, 12px `--ink2`: `{{defaultTag}}` mono 10.5 `--mut` + `{{defaultModel}}` ("CC" + "Sonnet 4.6"); press → toast "Default agent and model apply to the next launch" D:68, D:655-656 | `Button size="band"` 28: sensitivity **dot** + `runtime_id` mono + split + profile name + split + model `DefaultAgentChip.tsx:72-101`; press opens the profile menu `:110-209` | drift | Two segments per D:68: runtime tag (mono, muted) + model; profile name moves to the menu's selected row. The dot's reason `:74-78` is accessibility ("a word to a screen reader"): keep the `aria-label`, drop the visible dot. Spec 007 FR-002 (no model for `model_selection: Unsupported`) applies to the second segment. |
| git chip | 28px static box, mono 11.5 `--ink2`, 12px branch glyph, `main` + amber `[!?]` D:69 | `GitChip.tsx:41-67` same words, a button → Review (stated deviation `:21-24`), hidden when the pane is outside the project `:16-19,33` | built (+route) | — |
| token sparkline | 40×20 gradient stroke, only `tokensLive` D:70 | `TokenSparkline.tsx:35-36,78-107` | built | — |
| daemon dot | **8px**, `title=daemonLabel` D:71 | `.dot` **6px** `base.css:2002-2008`; `HealthDot.tsx:44-55`; three sentences, no "reconnecting" (argued `:5-11`) | drift (2px) | add a `dot-8` or size the health dot at 8 |
| bell | 28px, badge 15×≥15 solid amber, `#0A0B0F` ink, mono 10.5, radius 8, `--sham` glow, `top:-3 right:-4` D:72 | `Button size="band"` 28 `Bell.tsx:81-94`; badge `.glow-chip-badge` **20px**, amber **14% tint** with amber ink, glow only `[data-live]` `glow.css:530-545`, `top:-3 right:-4` `Bell.tsx:96-109` | drift | 15px solid amber with dark ink per D:72. Keep `data-live`: the design's badge is live by construction (only pending decisions, D:661) while the product's list also holds finished commands and errors (`store.ts:8189-8200`), so an always-on glow would light on a record. |
| bell panel | 340, `top:52 right:130` of the header, radius 12, `rgba(13,14,20,.98)` glass, e3, fadein 140; header 36px "NOTIFICATIONS" mono uppercase + "desktop only" at right; rows 10/12 with 6px dot, 12.5 text, 10.5 `--mut` `when`; empty "Nothing new." centred 24px D:76-80 | `overlay-surface` (radius 16, opaque, no blur) under the bell `Bell.tsx:111-129`; header `.label` only; rows `list-row` 12.5 + `.meta` 11.5 `:151-173`; empty `Empty` "Nothing is waiting on you." + Ledger route `:140-150` | drift | radius 12, glass, "desktop only" word (true: no email/Slack channel exists, `parity.md:528`), rows at the design's rungs; empty copy "Nothing new." with the product's Ledger route as the second line |
| identity | 28px disc `rgba(139,92,246,.18)` fill, `.4` border, violet 11/600 initial; name 12/500; "tervin" mono 10.5 `--mut`; **static, no menu, no handler** D:73 | `Identity.tsx:204-251`: disc `--tervin-raised`/`--tervin-line`/`--tervin-ink` with the reason "there is no violet chrome token" `:211-214`; name `--text-meta` 11.5; project leaf mono meta; the whole thing is a `Kebab` trigger | drift + product-only menu | Disc: the reason is false under Glow — `--tervin-accent` is the design's violet `#8B5CF6` (`TODO.md:13`); write `color-mix(accent 18%)` / `accent 40%` / accent ink and the flat chromes branch by token. Name at 12/500. The menu (§9) has no design line. |

## 9. Identity menu, surface rail, chords

| element | design | product | status | what to write |
|---|---|---|---|---|
| identity menu | none (D:73 has no `onClick`) | Kebab: Settings / Keyboard / Log / Docs / Releases / Issues + version footer `Identity.tsx:148-203`; argued `:19-38` | product-only | The design has no application menu and macOS needs one home for About/version and the outward links. Spec 016 should ratify the menu and state it is the one deviation the identity carries; or move the rows to the palette and Settings → About and make the identity static per D:73. |
| rail membership | `RAIL` = 10 ids with icons: overview, board, terminal, agents, specs, review, runs, insights, ledger, settings; `DEEP` = history, debug, **no icon, not in the rail**, reachable by palette only D:505-520, D:1540 | `SURFACES` = 12 in the rail `App.tsx:327-356`; history/debug icons are "Tervin's own" `SurfaceRail.tsx:21-25`; invariant "The rail draws all twelve" `CLAUDE.md` | **conflict (CLAUDE.md invariant vs design)** | Ruling: draw ten per D:505 and keep history/debug palette-only (the design's own argument: deep surfaces are not navigation), moving the `CLAUDE.md` sentence, `RAIL_ICONS` type and `shell.dom.test.tsx` in one commit; or ratify twelve and say so in spec 016. |
| rail order | overview, **board, terminal**, agents, specs, **review, runs**, insights, ledger, settings D:505-516 | overview, **terminal, board**, agents, specs, **runs, insights, review**, ledger, history, debug, settings `App.tsx:330-355` | drift | reorder `SURFACES` to the design's; the tab row (if kept) follows automatically |
| rail item | 48px, gap 12, `margin-bottom 4`, 24px icon box with 18px glyph `stroke 1.6`, pad 18/20, active ink + `rgba(139,92,246,.07)` fill + 2px gradient bar inset 9, label 12.5/500, transition 200 D:88-92 | `glow.css:2056-2110` (`--glow-row-h` 48, `--sp-1` 4, 18px lead, 7% accent, bar 9/9, 200ms); glyph 18 `SurfaceRail.tsx:84-98` | built | — |
| rail badge | amber outline `.4`, 20px, mono 10.5, `margin-right 12`, **only on Agents** = pending decisions D:91, D:653 | `glow.css:2122-2135` same box; drawn on specs (plan gate), agents, review (changed files), debug (errors) `App.tsx:1808-1861` | drift (data) | Review's badge contradicts `Rail.tsx:20-23`'s own rule ("not a count of what is inside the surface"); drop it. Specs' plan gate is "waiting for your decision" and fits the design's meaning; Debug's error count is a record. Spec 016 names which stay. |
| rail foot | 32px chevron, radius 8, padding 8, rotate 200ms D:95 | `glow.css:2137-2173` | built | — |
| rail widths | 64 / 220 D:648 | `glow.css:2033,2038` | built | — |
| chords | ⌘1-5 → overview, board, terminal, agents, specs; ⌘6-9 → review, runs, insights, ledger; ⌘, → settings D:521, D:604-605 | ⌘1 terminal, ⌘2 board, ⌘3 agents, ⌘4 specs, ⌘5 settings, ⌘6 overview, ⌘7 runs, ⌘8 insights, ⌘9 review, ⌘0 ledger `keymap.ts:293-305` | drift | follows the rail/tab ruling; the palette's "Command N" hints (D:1539) must read the bound keys |

## 10. New task sheet and dispatch sources

| element | design | product | status | what to write |
|---|---|---|---|---|
| new task sheet | **not drawn**. The only trace is a toast: "Add task opened the new task sheet" D:797; `Components.dc.html` has no "task sheet", "new task", "launchpad" or "dispatch" (grep 2026-11-03) | none. `task_create` exists and is called only by Duplicate `useBoard.ts:738-745`; `plan_gate_approve` files Tasks from a Spec's plan (`TODO.md:61`) | **not built, no pixel authority** | Spec 001 (factory pipeline) must draw it: a Glow `Modal` at the launch modal's geometry (560/16/20, D:416) with title, body, Spec (from `spec_list`), Role (spec 005), criteria list; filed through `task_create` + `task_criteria_set` until the atomic command exists (`TODO.md:60`). Say plainly that the design has no sheet and that the modal borrows the launch dialog's frame. |
| dispatch sources | one row: "Launchpad, dispatch an issue into a Task" under Review's "Other tabs" D:1386; nothing else | nothing | **not built, no pixel authority** | Spec 001's `spec-kit → GitHub issues → Board Tasks` step needs a surface: the honest form is a Launchpad tab in Review (the design's own placement) listing issues with "Make a Task" per row, each filed through the same `task_create` path, the issue URL recorded on the Task. Nothing is sent to GitHub by this path (SECURITY.md). |
| Specs → "Approve task list" | panel "Proposed tasks, plan gate" with four role-iconed rows and one button; toast "4 Tasks created in Backlog" → Board D:1323-1329 | `proposedTasks` in `useSpecs.ts` + `plan_gate_approve` (`TODO.md:61,68`) | built (Specs slice; not re-litigated here) | the toast with the Board action is the §7 gap again |

## 11. Cross-cutting findings for the controller

1. **The designed toast vocabulary is unused.** `Toast` has tone + one verb; `pushToast` has zero production
   callers; every Board event is a `pushNotice` with "Dismiss". Eight design toasts name the verb (§7). This is the
   single cheapest fidelity gain in this slice and no spec owns it.
2. **Absences are stated in a foot panel the design does not draw** (`BoardSurface.tsx:503-525`). Goal 5 wants the
   sentence in the designed slot. §2 and §4 say the slot for each; two of the six are measurable today (cycle time
   via `task_transitions`, sparklines via a sampled ring) and should be measured rather than stated.
3. **Two stale comments in `useBoard.ts`** carry false premises a spec could inherit: `:669-671` ("Runs, which is
   not built"; "named in the surface's absences") — Runs shipped 2026-09-18 and the absence list has no such rows.
   `CommandPalette.tsx:1274-1279` argues 680px against a 660px design that is now 600.
4. **Three rulings the owner has to make, and no spec records them**: the tab row (§8), twelve vs ten in the rail
   (§9), and the identity menu (§9). Each is a `CLAUDE.md` invariant or a recorded v3 decision against "to the T".
5. **Spec 016 covers none of this slice.** Its 17 rows are History/Ledger/Debug/Settings/Specs/Runs/Agents/Shell;
   not one names the Board, the launch modal, the palette, the toasts, the bell or the identity. Either 016 grows a
   section per §1-§10 or a new spec ("design parity: Board and shell") takes them; rule 5 says split, not drop.
6. **Spec 007 adds a control (effort) the design does not draw**; it must name the slot. Spec 005 should say the
   card avatar and the modal's role buttons come from `TaskCard`/`LaunchRole` (both carry colour and mode already).
7. **Honest forms exist for every "unmeasurable" chip or row**: none of the design's Board elements needs to be
   dropped; §2 gives the measurement or the absence sentence per slot.

## What I could not verify

- No pixel measurement was taken in a running window; every product number is read from the stylesheet and the
  rungs, not photographed. `TODO.md:35-43` says jsdom tests assert nothing about layout, so a rung that resolves
  differently under WebKit would not show here.
- `Components.dc.html` was grepped for the task sheet only; its geometry for the kebab, pill and select was not
  re-diffed (R7 says the surface artboard wins on a surface anyway).
- Whether `task_list`'s `TaskCard` can carry a Role name without a schema change (spec 005) — not checked in
  `crates/tervin-work/src/store.rs`.
- The e2e harness's `ChromeId` still predates Glow (`TODO.md:40-43`), so there is no Glow baseline photograph to
  diff any of this against.
