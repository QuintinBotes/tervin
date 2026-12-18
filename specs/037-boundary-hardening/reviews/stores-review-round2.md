# Spec 037 design review: stores, round 2

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-037-review-brief-stores-round2.txt` (codex-cli 0.169.0; 137,127 tokens) against d878a002 on wave-3-boundary-hardening. The final answer is recorded below unedited.

```

Reviewed `d878a002` on `wave-3-boundary-hardening`. No files changed. **Part A: GO. Part B: GO. Part C: NO-GO.** These verdicts concern the amended designs, before implementation.

**Part A — retention**

| Finding | Status | Assessment |
|---|---|---|
| A1 — P3 | **CLOSED** | Keeping Blocks is an accepted policy. The corrected [ARCHITECTURE.md:1402](/Users/quintinbotes/Projects/tervin-boundary/docs/ARCHITECTURE.md:1402), together with T081’s displayed-copy correction, resolves the original policy/document conflict. |
| A2 — P2 | **CLOSED by deferral** | For round 1’s input—process A’s command runs for 25 hours while process B prunes a one-day window—the audit decision now survives. D4 withdraws the audit deletion that could make completion seal `Ungated`. See [plan.md:864](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:864). |
| A3 — P2 | **CLOSED by deferral** | A database containing only a 40-day-old audit pair keeps that pair after a 30-day prune. Therefore this design does not introduce the false “Nothing recorded yet” state or violate the “Append-only” hint. Same [D4:864](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:864). |

The corrected paragraph accurately describes the retention policy. Pruning deletes events, their dependent transcript data, and orphaned Threads; it does not delete Blocks. Forgetting a Thread also explicitly preserves Blocks. See [store.rs:1441](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:1441), [store.rs:1779](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:1779), and the separate saved-pane-output deletion at [store.rs:2292](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:2292).

I found **no production route deleting a `blocks` row**. Block persistence uses `ON CONFLICT DO UPDATE`, rather than replacement deletion, at [store.rs:718](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:718). The explicit `DELETE FROM blocks` remains inside the cascade test at [store.rs:6246](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:6246).

Another machine and a replaced database are valid explanations for an unresolved reference, but they are not exhaustive. For example, a failed Block write still emits `block://finished`, permitting the notebook to retain and subsequently save its reference: [commands.rs:1258](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:1258), [Notebook.tsx:279](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/Notebook.tsx:279). Treat the paragraph’s causes as examples; “unresolved” remains the correct diagnosis.

**A4 — P3: T081 does not finish the source-documentation correction.** After its displayed sentence changes, these documentation comments still attribute Block disappearance or output lifetime to retention:

- [Notebook.tsx:14](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/Notebook.tsx:14) and [Notebook.tsx:20](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/Notebook.tsx:20).
- [notebook.rs:53](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/notebook.rs:53) and [notebook.rs:180](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/notebook.rs:180).
- [api.ts:3654](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/api.ts:3654).
- Most explicitly, [runrecord.ts:20](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/runrecord.ts:20): “the history retention task deletes Blocks.”

There are matching stale test comments at [notebook.rs:1009](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/notebook.rs:1009), [notebook.rs:1066](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/notebook.rs:1066), and [commands.rs:17125](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:17125). Extend the documentation sweep to these. This is a P3 cleanup, not a correctness blocker to starting T081.

After T081, I found no other **displayed product sentence** saying retention removes a Block or audit decision. The unchanged Settings hint is consistent with the retained policy.

**Part B — concurrent migration**

| Finding | Status | Assessment |
|---|---|---|
| B1 — P2 | **CLOSED** | For a schema-4 board whose waiting opener encounters a newly committed schema 6, the locked greater-than check rejects 6 before the batch or stamp. The workspace has the equivalent protection. [plan.md:702](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:702). |
| B2 — P2 | **CLOSED** | A current schema-2 workspace with one annotation and two matching FTS entries still rebuilds its index under the lock, leaving one entry for that annotation. [plan.md:708](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:708). |
| B3 — P2 | **CLOSED** | For an eight-second schema-4 board migration, the second opener may fail after five seconds; both-success is withdrawn, the failure is specified, and the losing migration performs no schema/data work. Finder visibility is explicitly limited. [plan.md:722](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:722). |
| B4 — P3 | **CLOSED** | The tests now distinguish actual schema-1 additions from empty workspace `UPGRADES`, check annotation IDs and contents, and specify deterministic contention cases separately from stress runs. [tasks.md:254](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/tasks.md:254). |

Both proposed orders are sound. All migration mutations—including workspace maintenance on current files—belong inside the immediate transaction. The intentional exceptions are configuration, the early future-version refusal, and the board’s read-only current-version fast path.

`ALTER TABLE ADD COLUMN`, FTS5 creation, the annotation DELETE/INSERT rebuild, and `PRAGMA user_version` can participate in that transaction. Their changes become atomic with the rest of migration and roll back together; none requires an implicit commit. `journal_mode` correctly remains outside. This agrees with SQLite’s [transaction documentation](https://www.sqlite.org/lang_transaction.html).

I independently executed both exact schema batches in in-memory SQLite 3.54.0—35 workspace statements and 25 board statements—and verified rollback. The workspace check also included a column addition and annotation rebuild; both checks included the version stamp. This does not substitute for the proposed bundled-Rust tests.

The named busy failure **can occur during an ordinary write**. For example, an old schema-4 app may hold an ordinary board write transaction while a schema-5 opener waits. SQLite’s single-writer lock does not identify migration activity. However, the actual sentence says “updating this database,” which accurately includes an ordinary Tervin write. Do not strengthen it to “migrating.”

Two nonblocking documentation refinements remain:

- **B5 — P3:** SQLite cannot establish that the competing connection belongs to Tervin. “Another connection is writing to this database” would avoid that unsupported attribution. The affected proposed wording is [plan.md:727](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:727).
- **B6 — P3:** D5 says the annotation index is never rebuilt twice. Two successful workspace opens deliberately rebuild it twice, serially. The guarantee is **no duplicate annotation entries**, not one rebuild. Correct [plan.md:876](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:876).

Leaving launch errors on stderr is an honest specification **given D5’s explicit limitation**. The propagation through [state.rs:1153](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/state.rs:1153) and printing/exit at [main.rs:85](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/main.rs:85) support it. It promises neither a Finder-visible explanation nor a successful second launch.

**Part C — newest recorded events**

| Finding | Status | Assessment |
|---|---|---|
| C1 — P2 | **OPEN** | Live eviction is deferred, but replacing the recorded prefix with a tail still changes semantic readers. Concrete regressions appear below; existing partiality does not establish their absence. |
| C2 — P2 | **OPEN** | Descending rowid selection, reversal, and keeping the shared reader unchanged meet the ordering portion. Latest-state and opening-metadata claims remain insufficiently specified; see below and [plan.md:774](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:774). |
| C3 — P2 | **CLOSED by deferral** | The former input—holding events 5001–10000 and loading 1–5000—cannot arise from a retained “Show earlier” operation, because that operation is withdrawn. [D6:881](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:881). |
| C4 — P2 | **OPEN** | Counting undecodable page rows and avoiding a lifetime-history claim meet part of it. A connection mutex does not make the page, total and opening queries one database snapshot across processes. |
| C5 — P3 | **CLOSED by deferral** | There is no live cap holding array length constant and no prepend operation requiring viewport preservation. [D6:881](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:881). |

**C6 — P2: unchanged readers acquire new false statements.** In each example, the recorded Thread has 6001 events, so the old read contains 1–5000 and the proposed read contains 1002–6001.

| Reader | Concrete before/after |
|---|---|
| Agents cost | Event 100 is the only `cost.updated`, reporting $1. Today Agents shows $1. The tail contains no snapshot, so it shows **“not reported”**, with “No cost snapshot has arrived.” That is newly false. [useAgents.ts:149](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/agents/useAgents.ts:149), [strings.ts:786](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/strings.ts:786). |
| Agents duration | Event 1 is at 09:00, event 1002 at 10:00, event 5000 at 11:00, and events 5001–6001 also at 11:00. Today the observed interval correctly spans two hours. The tail shows one hour under wording claiming the first thing the Thread was seen doing. [useAgents.ts:181](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/agents/useAgents.ts:181), [strings.ts:813](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/strings.ts:813). |
| Fleet | Using that Thread, add a short second Thread that establishes a playhead at 09:30. Scrub to 09:45. Today the first Thread appears because it started at 09:00. With its tail beginning at 10:00, Fleet hides it as though it had not started. [useFleet.ts:210](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/terminal/useFleet.ts:210). |
| Specs refusals | The only refusal is event 100; a plan at event 4000 remains in both pages. Today Specs displays the refusal. With the tail, the entire refusal region disappears although the refusal remains stored. [SpecsSurface.tsx:307](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/specs/SpecsSurface.tsx:307), [SpecsSurface.tsx:1588](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/specs/SpecsSurface.tsx:1588). |
| `threadsAwaitingPlan` | The proposal is event 100; events 5000 and 6001 both record `waiting_for_permission`. Today the selector includes the Thread. The tail preserves the waiting state but loses the proposal, so the selector excludes it. [store.ts:8143](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/store.ts:8143). |
| Panel | Event 100 contains reasoning text; no later event contains reasoning text or a count. Today “Show reasoning” reveals it. With the tail, the panel says **“neither the text nor a count has arrived.”** The new coverage line does not make that absolute sentence true. [ThreadPanel.tsx:1304](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/ThreadPanel.tsx:1304), [strings.ts:911](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/strings.ts:911). |

These are regressions against today’s actual bounded read, not demands for a complete lifetime list.

**C7 — P2: the newest page need not contain the latest state-bearing event.** Concrete input: event 3 records `waiting_for_permission`; events 4–6001 are non-state diagnostics/progress, with no subsequent state transition. Today opening finds the waiting state. The proposed tail has no state-bearing event, so [lastThreadState:7979](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/store.ts:7979) returns null and [openStoredThread:7528](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/store.ts:7528) defaults to `completed`.

Fetching opening events does not repair that. Specify how opening obtains the last applicable stored state when it lies before the page.

**C8 — P2: opening metadata must take precedence over later same-kind events.** Concrete input: a direct open without an existing title; prompt A is event 2 and prompt B is event 1500. The newest page contains B, while `opening` returns A. The design’s “use opening when the page lacks them” rule chooses B. Today the prefix chooses A at [store.ts:7507](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/store.ts:7507). Resolve the earliest applicable opening event across both sources, rather than preferring any page prompt.

**C9 — P2: one connection hold is not one cross-process snapshot.** Concrete sequence:

1. Process A reads rows 1002–6001.
2. Process B commits event 6002.
3. A counts 6002 stored rows.

The panel now calls its page the newest 5000 of 6002, although it excludes the newest event. Alternatively, B can forget the Thread between page and count; A then holds 5000 decoded events with `stored = 0`, and neither proposed coverage condition draws.

The mutex at [store.rs:1503](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:1503) protects only that Store’s connection. Specify a SQLite read transaction spanning page, count and opening queries. SQLite describes the snapshot behavior in its [transaction documentation](https://www.sqlite.org/lang_transaction.html).

**C10 — P3: `kind` plus rowid finds the first currently stored occurrence, not necessarily the original opening.** Insert prompts A then B, then replace A through [store.rs:1283](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:1283). A moves after B; ascending rowid now selects B. I reproduced that in memory. SQLite’s [REPLACE semantics](https://www.sqlite.org/lang_conflict.html) explain why.

This limitation also affects today’s reader. Define the contract as the earliest retained occurrence in current insertion order, or specify stable original-opening metadata/order. Retention can remove the original opening altogether.

The coverage sentences are safe about **previously pruned or forgotten events** when their numbers describe one read snapshot: they claim only the stored population, not lifetime completeness. They are not universally true as currently specified because of C9. Also, **P3**, when the newest row cannot decode, “newest {decoded}” is imprecise. Prefer wording such as “Read the newest {rowsRead} stored events; showing {decoded} of {stored},” with unreadable count `rowsRead − decoded`, and anchor counts to the time of reading. See [plan.md:780](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:780).

No application test suites were run; this was a read-only design review.

- **Part A — GO for starting T081.** Correct the remaining P3 source documentation alongside the displayed copy.
- **Part B — GO for starting T082–T085.** Preserve both specified orders and current-workspace maintenance.
- **Part C — NO-GO for starting T112/T113 as specified.** Amend the design to obtain page/count/opening from one read transaction; recover the last applicable state outside the page; resolve opening metadata across both sources; and preserve or explicitly qualify the affected readers’ facts and absence statements for partial recorded Threads. Add the concrete regression cases above to T112. Live caps, cursors, and bounded browsing may remain deferred.
```
