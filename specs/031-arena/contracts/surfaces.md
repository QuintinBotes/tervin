# Surface contract: what each slot draws

**As built on 2026-12-22**, after spec 048's redesign: the launch window's control is "Lanes" and
offers 2 to 4, the card and Review draw the same rows (`ui/src/design/tervin/Lanes.tsx`, words from
`ui/src/surfaces/board/lanes.ts`), and Review's are in the verdict bar. There is no card pill, no
estimated-cost row. The judge is below the lanes in Review since 2026-12-23 (`Judge.tsx`). The table below is the plan of 2026-11-17.

The spec's Design authority table is the authority for every string and slot; this file maps each
slot to the file that draws it and the function that decides its words. Every word is decided in
one place: pure functions in `ui/src/lib/arena.ts`, read by the hooks. Design lines are the spec's
citations of `docs/superpowers/specs/assets/claude-design/Tervin.dc.html`; D:142, D:416, D:441,
D:447, D:450, D:1350, D:1371 and D:1531 were re-read for this plan.

| Slot | File | Decided in | Notes |
|---|---|---|---|
| Launch modal: Candidates row (1 to `max_lanes`), per-lane Model blocks "Model, lane A" with the lane's effort beside its model, branch `task/<key>-a`, "from <base> at <sha>" once, reason "Pick a model for every lane", the press "Launch N agents" with "Each agent runs on its own model and uses that model's quota." (IPC review I9, I10) | `ui/src/components/LaunchModal.tsx` (Segmented at `:203` is the existing primitive) | `LaunchModal.tsx` | Candidates at 1 shows the ordinary launch; at 2+ calls `arenaPreview` |
| Launch modal: "Estimated cost, N lanes", "No cost basis in this build" | `LaunchModal.tsx` (cost basis row today at `:221`) | `arena.ts` `arenaCostLabel` | sum and per-lane `title` only once spec 009 lands a basis |
| Card: one lane row per lane (tag letter, main "<runtime display name>, <model>", sub newest event summary or "no action observed yet", meta `fmtDur · cost`, pill lane state) | `ui/src/surfaces/board/BoardSurface.tsx` | `useBoard.ts` `view()` (`:785`) via `arena.ts` | cost words: "$0.41", "tokens only, 3,902 tok", "not reported" (research R7); a lane whose Thread this window never saw: "not observed running in this window" |
| Card pill (D:142) | `useBoard.ts` `view()` | `arena.ts` `arenaCardPill` | "running" while any lane works, "waiting on you" when all ended and no pick, else the Task word |
| Card ports (D:147) | `useBoard.ts` `meta` (`:811`) | `arena.ts` | "Ports 49152, 49153, 49154" |
| Card click | `useBoard.ts` | `arena.ts` `arenaOpenTarget` | picked lane's Thread, else first running lane; `title` "Open lane A's Thread in the Terminal" |
| Card menu "Start arena run" | `useBoard.ts` `menuFor` (`:676`) | `useBoard.ts` | opens the modal with Candidates at 2; dimmed with 012 US1's reason under an open Plan gate (waits on 012) |
| Review: "Arena, N lanes" section, rows (letter, host, model and effort, cost words, lane state), "Pick lane A" (32px) until the one pick exists, convergence "3 lanes converged: identical committed diffs", a lane whose tree did not resolve "tree unavailable" | `ui/src/surfaces/review/ReviewSurface.tsx` | `ui/src/surfaces/review/useArena.ts` (new) | *Amended 2026-11-17:* no criterion note and no judge row, both deferred (plan.md D1, D2); the slots are not drawn, so no absence sentence stands in for them |
| Verdict "Approve and merge" `disabledReason` "Pick a lane first" | `ui/src/surfaces/review/useVerdict.ts` (`Disabled` at `:5`, reason at `:85-87`) | `useVerdict.ts` | |
| Merge queue prefix "Arena lane B, picked by you." | 013 US2's row | waits on 013 | |
| Runs trace export line "Arena lane B of 3." | `crates/tervin-app/src/work.rs` `render_run_trace_markdown` (`:872`) | host | |
| Toasts "Arena launched: 3 lanes on <task>" (View), "Lane B picked on <task>" (Review) | `useBoard.ts` launch handler (`launched`, `useBoard.ts:921`, wired at `BoardSurface.tsx:501`); `useArena.ts` pick | `arena.ts` | Glow `Toast` |

Absences (FR-011) are sentences in their slot; no control is drawn dim to stand for one.
Colour is never the only statement of a lane state; the pill carries the word.
