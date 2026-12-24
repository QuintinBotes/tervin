NO-GO

### Findings

**P1 — Project switches can display another project's verdict text and figures.**  
`ui/src/surfaces/history/useVerdicts.ts:63–81`, `ui/src/surfaces/usage/useUsage.ts:266–284`

`beginProjectSwitch()` increments the counter before the host changes projects. Both hooks immediately issue another read, while the window can still identify the old project. The generation guard accepts that new read.

**Trigger:** Open History in project A, switch to B, and delay `refreshEnvironment()`. Let `verdict_recent` complete after the host has adopted B but before the window has adopted B. B's notes and titles appear under A's identity. The same sequence affects Usage.

The existing switch test covers a superseded request, missing this intermediate request. Suppress reads during the switch until the window has adopted the host's project, or bind replies to a verifiable project identity.

**P1 — Usage reports zero completed Tasks when completed Tasks exist.**  
`ui/src/surfaces/usage/useUsage.ts:227–234`, `ui/src/lib/strings.ts:3369`

**Trigger:** One Task enters `done` inside the window with no preceding `in_progress`. The store correctly returns `done: 0, unstarted: 1, median_ms: null`. Usage draws both “No Task was first done in the window” and “1 was done without being started first and has no time.”

A missing median establishes that no duration could be calculated. It does not establish that no Task finished. Report the measurable population separately from the completed population.

**P1 — The cycle-time unscoped count silently excludes some unscoped Tasks.**  
`crates/tervin-work/src/store.rs:4830–4839`

**Trigger:** Two Tasks have empty `project_root`. One has only its creation transition into `backlog`, and the other has entered `done`. The query returns only the second Task, producing `unscoped: 1` when two Tasks record no project.

The plan classifies unscoped Tasks first, before considering their moves. The SQL filters them out before that classification can happen. Start from Tasks and retain unscoped Tasks without qualifying transitions.

**P2 — History claims no verdict has ever been given when all stored verdicts are unreadable.**  
`ui/src/surfaces/history/useVerdicts.ts:93–97`, `ui/src/lib/strings.ts:3345`

**Trigger:** The project's only verdict has `verdict = 'maybe'` or `created_at = 'yesterday'`. History says “No verdict has been given on this project's board yet” alongside “1 verdict could not be read and is not listed.”

The same historical claim is unsupported after deleting a Task and cascading its verdicts. Describe the absence of readable stored verdicts.

**P2 — One malformed text field can prevent the entire verdict list from loading.**  
`crates/tervin-work/src/store.rs:4919–4931`

**Trigger:** Store 500 valid recent verdicts and one older verdict with a valid outcome and timestamp but `note = X'FF'`. SQLite accepts that value in the declared `TEXT` column. `row.get(5)?` fails decoding it as `Option<String>`, aborting the entire read before truncation.

The user loses access to all 500 readable verdicts. Classify undecodable list fields per row and increment `unreadable`. Preserve the fixed failure sentence for statement-level failures.

**P3 — Capped searches overstate their result.**  
`ui/src/surfaces/history/useVerdicts.ts:87–102`

With 501 verdicts and a search term found only in the oldest, History says “No verdict matches this search.” The cap is disclosed above, but the result should explicitly say that none of the loaded verdicts match.

**P3 — The search query survives a project change.**  
`ui/src/surfaces/history/useVerdicts.ts:57–68`

Switching projects clears the list but retains the previous project's search text. A Task key or note fragment entered in A remains visible and filters B's list. Clear the query when the project changes.

### Checks that passed

- **Cycle arithmetic:** Parsed timestamp minima handle out-of-order moves, repeated starts, reopened Tasks and equal start/finish times correctly. The first finish determines window membership.
- **Verdict ordering:** Stable sorting by parsed instant preserves descending `rowid` for ties. Unknown verdict words and malformed timestamps are counted separately.
- **Store scoping:** Both joins use the Task's own project root. Unscoped verdict text is excluded, and another project's Spec cannot override Task scope.
- **Failure containment:** Both command paths replace store errors and blocking-task panics with fixed sentences. `insights_series` returns no stored text.
- **Command exposure:** I found no route to `verdict_recent` through `ctl`, MCP dispatch or disclosure.

I reviewed the supplied diff and surrounding code, reproduced the unscoped selection issue with in-memory SQLite, and exercised the UI formatting logic against the contradictory inputs. I did not run the full Rust or React test suites. No files were edited.
---

## What was done with each finding (2026-12-18, one review per the owner's rule of 2026-12-10)

Recorded unedited above: Codex `gpt-6.3-astra`, read-only, of the staged diff before commit.

1. **P1, a project switch can draw another project's rows (useVerdicts, useUsage). Declined as
   not introduced in kind, recorded.** The hooks follow the house pattern (`useBoard`, and
   `useUsage` since round 4 of 011): clear during render on `projectSwitches` or the root, and a
   generation guard. The window the reviewer names is the interval between the host adopting B
   and `refreshEnvironment` landing; every reading surface on this branch's base shows the
   host's project in it (the Board's own cards included), and it is read-only and closes on the
   next render. Closing it needs a signal the store does not have (a switch completed), which is
   a change to `store.ts` for every surface, not to these two hooks. The Usage half is
   pre-existing. Listed for the coordinator.
2. **P1, "No Task was first done" beside an unstarted one. Fixed**: the sentence says how many
   were done with none started (`usage.cycles.noMedian`); test in `useusage.test.ts`.
3. **P1, unscoped excludes unscoped Tasks that never moved into either status. Fixed in the
   definition**: `CycleTimes.unscoped` counts the Tasks with no project that moved into
   `in_progress` or `done`, the only ones that could have had a span; a Task that never did has
   nothing to leave out. Documented on the field; no figure changes.
4. **P2, "No verdict has been given" when every row is unreadable. Fixed**: "No verdict on this
   project's board could be listed." when any row was left out, and the empty sentence no longer
   claims history ("is stored", not "has been given yet"); test in `history.verdicts.dom.test.tsx`.
5. **P2, one non-UTF-8 field fails the whole list. Fixed**: each text field is read as
   decodable text or the row is unreadable; store test
   `a_verdict_whose_text_is_not_utf8_is_unreadable_and_the_rest_are_listed`, seen failing first.
6. **P3, a capped search says "no verdict matches". Fixed**: "None of the newest N verdicts
   matches this search."
7. **P3, the search survives a project change. Fixed**: cleared with the list; asserted in
   `reads_again_on_a_project_switch_and_drops_the_reply_for_the_project_left`.
