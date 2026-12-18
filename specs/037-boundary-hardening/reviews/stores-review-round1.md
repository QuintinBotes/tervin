# Spec 037 design review: stores, round 1

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-037-review-brief-stores.txt` (codex-cli 0.169.0; 161,671 tokens) against 4e1e97d3 on wave-3-boundary-hardening. The final answer is recorded below unedited.

```

Reviewed branch head `4e1e97d3`. No files changed. **All three parts need design changes before implementation.** None requires a new table, column, or schema-version step.

**Part A — retention**

**A1 — P3: H19 conflates a documented policy with a defect.** Blocks’ unlimited lifetime is deliberate at [block-engine/store.rs:1397](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:1397). The conflicting claim is in [ARCHITECTURE.md:1405](/Users/quintinbotes/Projects/tervin-boundary/docs/ARCHITECTURE.md:1405). Audit growth is a separate retention-policy question; unlimited growth alone does not establish a correctness defect in this owner-operated application.

**I would accept keeping Blocks indefinitely and correcting the document.** The alternatives have these costs:

| Choice | Concrete cost |
|---|---|
| Same window as transcripts | With the default 30 days, a 45-day-old bookmarked build Block, its annotations, and the output referenced by a committed notebook disappear on launch. The sealed Run survives, but its output does not. |
| Separate, longer window | A one-year window preserves that build today, but a notebook reopened after thirteen months still loses its output. It also adds another setting and lifetime to explain. |
| Never prune Blocks | A daily command producing substantial spilled output accumulates storage indefinitely. This preserves the existing searchable-history contract. |

The proposed database transaction followed by file deletion has the correct crash ordering. It provides atomic **row deletion**, followed by best-effort filesystem cleanup—not one transaction encompassing SQLite and files.

The surviving references do not, by themselves, require retaining every Block:

- **Ledger:** `runs.block_id` survives. The seal covers the Run, not the referenced Block. The trace already distinguishes an unavailable Block from no recorded Block at [RunTrace.tsx:49](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/runs/RunTrace.tsx:49). Deleting a Block does not invalidate the Run’s historical outcome or seal.
- **Notebook:** the committed fence survives. Its unresolved rendering preserves the recorded status and explicitly says the output cannot be shown at [Notebook.tsx:895](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/Notebook.tsx:895). If Blocks remain permanent, correct this component’s suggestion that retention could have removed them, too.
- **Handoff:** a prepared snapshot contains copied text and a source Thread, rather than a live Block dependency ([handoff_snapshots.rs:34](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/handoff_snapshots.rs:34)). Its claim that Tervin observed a result remains historical evidence after the underlying output disappears. Building a handoff uses persisted events, independently of the UI list ([commands.rs:5359](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:5359)).
- **Thread events:** command payloads and links can retain Block IDs ([events.rs:369](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-core/src/events.rs:369)). Their recorded commands, excerpts and outcomes remain observations; the ID ceases to guarantee that full output is available. Matching retention windows do not guarantee matching lifetimes: Block age and event age can differ.
- **FTS:** neither FTS table cascades. Explicitly removing both search tables’ matching rows inside the Block transaction is necessary. Capture the target IDs, or delete their FTS entries before deleting the parent rows; annotation cascading must not erase the information needed for cleanup ([store.rs:319](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:319), [store.rs:345](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:345)).

**A2 — P2: unconditional audit aging can change the gate subsequently sealed into a Run.** Concrete input: retention is one day. Process A dispatches an allowed workflow command immediately, and that command runs for 25 hours. Its pending origin still holds the decision ID: origins deliberately survive long executions, with claimability measured against the Block’s start ([origin.rs:164](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/origin.rs:164), [origin.rs:188](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/origin.rs:188)). Process B launches and deletes the old audit decision. A’s command then finishes.

`record_block` looks up that decision **at completion**; the missing row becomes `Gate::Ungated` ([ledger.rs:161](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/ledger.rs:161), [store.rs:2022](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:2022)). The Run is permanently sealed with a gate different from the gate that actually ran. Runs then renders “No gate was asked” ([RunTrace.tsx:21](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/runs/RunTrace.tsx:21)).

Already-sealed Runs read their stored gate and remain unchanged. Pending approvals also have separate state; deleting audit rows does not resolve them. The dangerous dependency is **a decision awaiting a later ledger write**. Audit pruning must preserve that evidence across processes, or be deferred.

**A3 — P2: pruning creates a false empty-audit statement.** Concrete input: the database contains only a 40-day-old requested/decided audit pair. A 30-day prune removes it. Settings then reads an empty list and says **“Nothing recorded yet”** at [rules.tsx:188](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/settings/rules.tsx:188). Its hint also promises “Append-only” ([strings.ts:1864](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/strings.ts:1864)).

Changing only the retention setting’s hint and ARCHITECTURE.md is insufficient. If audit aging remains, these statements must describe retained records and acknowledge possible pruning.

**Part B — concurrent migration**

**B1 — P2: the future-schema check must also run under the acquired lock.** Concrete sequence:

1. An older board build supporting schema 5 reads a schema-4 file and passes `refuse_a_future_schema`.
2. A newer build acquires the write lock, migrates it to schema 6, and commits.
3. The older build acquires its immediate transaction and rereads 6.

Checking only `stamped == SCHEMA_VERSION` does not reject 6. `from == 6` selects no old upgrade steps, but the older build can still run its batch and stamp the file **back to 5**. The same shape exists in the workspace migration ([tervin-work/store.rs:669](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-work/src/store.rs:669), [block-engine/store.rs:252](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:252), [block-engine/store.rs:596](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:596)).

SQLite serialization prevents observing the newer transaction halfway through. It does **not** prevent an older transaction from subsequently rewriting its committed result.

Keep the early refusal, and repeat the **greater-than rejection** inside the immediate transaction before any schema/data statement. Compute both `stamped` and `from` there.

**B2 — P2: “current means do nothing” is unsafe for block-engine’s existing migration contract.** Concrete input: a schema-2 workspace has one annotation and two matching `annotations_fts` entries, left by today’s concurrent rebuild race. An early current-version return preserves both entries forever; today’s rebuild repairs them.

More generally, block-engine intentionally supports additive objects without a version bump. Its current-version path still runs the batch, column checks, indexes and annotation rebuild ([store.rs:570](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:570), [store.rs:618](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:618), [store.rs:643](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:643)).

Serialize that maintenance inside the transaction **on current files too**. The second opener skips numbered upgrades and unnecessary restamping; it cannot automatically skip all maintenance. The board’s current-version shortcut has a different documented contract.

**B3 — P2: five seconds does not establish “both opens succeed.”** Concrete input: a large schema-4 board whose step-5 index construction holds the write transaction for eight seconds. Both openers pass configuration; A acquires the migration lock and B waits. B’s five-second busy timeout expires before A commits.

B receives a SQLite busy error propagated through `Store::open`; it does not reach the protected version reread. A may subsequently finish successfully. Both configured timeouts precede migration ([tervin-work/store.rs:658](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-work/src/store.rs:658), [block-engine/store.rs:239](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:239)). SQLite documents that timeout expiration returns `SQLITE_BUSY`, and `BEGIN IMMEDIATE` can encounter precisely this contention. [Busy-timeout documentation](https://www.sqlite.org/c3ref/busy_timeout.html), [transaction documentation](https://www.sqlite.org/lang_transaction.html).

Specify migration waiting/retry behavior and its user-visible failure or cancellation path. Merely choosing another fixed timeout cannot guarantee success for an unbounded migration duration.

The two existing statement orders should remain different:

- **Workspace:** acquire the lock → reject future versions → determine `from` before the batch → batch → missing columns/indexes/reindex → numbered upgrades → conditional stamp → commit. Moving the batch inside preserves its order.
- **Board:** determine `from` under the lock, then retain **steps before batch**. The batch’s current indexes require columns those steps add; the reason remains valid at [tervin-work/store.rs:694](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-work/src/store.rs:694).

There is no transaction-incompatible statement in the workspace batch. I executed its exact 35 statements—including all FTS5 virtual-table creation—inside `BEGIN IMMEDIATE` using in-memory SQLite 3.54.0; rollback left zero user tables. This verifies statement compatibility, not the application’s bundled SQLite integration. Keeping configuration outside also keeps `journal_mode` outside.

**B4 — P3: strengthen the proposed tests’ claims.** Workspace `UPGRADES` is empty ([store.rs:79](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:79)); its real schema-1 fixture must exercise missing attribution columns and resulting indexes, rather than claim a numbered step executed once. For annotations, equal total row counts do not prove uniqueness: group/assert by annotation ID and verify contents. Add deterministic coverage for lock waits, a future version committed while an older opener waits, and current-version maintenance. Twenty simultaneous-start rounds are useful stress coverage, but do not force those interleavings.

**Part C — capped Thread history and paging**

**C1 — P2: “derive before the drop” needs persistent summaries and migrated readers.** Let the cap be `K`. Concrete input: a live Thread has an unresolved `plan.proposed`, followed by more than `K` other events while its state remains `waiting_for_permission`.

After eviction, `threadsAwaitingPlan` returns no Thread ([store.ts:8143](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/store.ts:8143)); Specs finds no proposal ([SpecsSurface.tsx:261](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/specs/SpecsSurface.tsx:261)); the Agents plan action can disappear ([useAgents.ts:484](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/agents/useAgents.ts:484)). Computing something during append does not help readers that subsequently rescan the shortened array. Preserve the latest proposal’s content as well as its presence.

The reader audit needs these explicit decisions:

| Reader | What eviction changes | Required treatment |
|---|---|---|
| Costs: [App.tsx:3315](/Users/quintinbotes/Projects/tervin-boundary/ui/src/App.tsx:3315), [useAgents.ts:149](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/agents/useAgents.ts:149), [useThreads.ts:166](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/terminal/useThreads.ts:166) | Losing the latest cost snapshot becomes “no snapshot arrived.” | Retain the latest observed snapshot independently. |
| Token delta: [store.ts:4574](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/store.ts:4574) | Cost snapshot 100, then `K` unrelated events, then cumulative snapshot 110 produces delta **110**, rather than **10**. Computing before this append’s eviction is already too late. | Retain the previous token baseline independently. |
| Duration: [useAgents.ts:181](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/agents/useAgents.ts:181) | A Thread observed since 09:00 whose retained tail starts at 11:00 suddenly loses two hours of duration. | Retain observed start/end boundaries. |
| Fleet: [useFleet.ts:157](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/terminal/useFleet.ts:157), [useFleet.ts:214](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/terminal/useFleet.ts:214) | Earlier timeline marks disappear and a Thread can appear not to have started at an earlier playhead. | Preserve start metadata; explicitly bound and label replay coverage, or page persisted history. |
| Refusals: [SpecsSurface.tsx:307](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/specs/SpecsSurface.tsx:307) | An earlier `permission.denied` disappears from a view documented as every refusal. | Page the historical collection and state its coverage. |
| Panel state: [ThreadPanel.tsx:391](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/ThreadPanel.tsx:391), [ThreadPanel.tsx:426](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/ThreadPanel.tsx:426), [ThreadPanel.tsx:493](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/ThreadPanel.tsx:493) | Evicting an unfinished subagent’s last progress hides it; reasoning flags lose prior evidence; a receipt can disappear while its named prompt remains. | Preserve current semantic state and resolve historical relationships independently of the displayed slice. |

Do not replace the unbounded event array with unbounded derived arrays. Keep bounded summaries for current facts; use paged history and coverage statements for historical collections. Initialize summaries when opening a stored Thread, too.

Several apparent consumers are unaffected:

- Pending permissions come from `pendingApprovals`; `threadsNeedingUser` reads Thread state, not events ([store.ts:8196](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/store.ts:8196), [ApprovalSheet.tsx:82](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/ApprovalSheet.tsx:82)). The proposed waiting-state test therefore does not establish plan preservation.
- Existing changed-file counts use Git status, not the capped list ([ContextInspector.tsx:840](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/ContextInspector.tsx:840)).
- Runs trace reads its own database result; its `trace.events` is not `ThreadView.events`.
- Inspector recent activity can legitimately remain a recent slice. Last-activity readers need either retained last-event summaries or explicitly scoped wording.

**C2 — P2: initial load and cursor order must use the same insertion-order boundary.** Concrete input: a stored Thread has 6,001 events, with its last failure at event 6,001. Opening it currently returns events 1–5,000 and derives state from that prefix, potentially displaying an earlier working state ([store.rs:2988](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:2988), [store.ts:7528](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/store.ts:7528)).

For the panel, select **newest rows first**, limit, then reverse the page for chronological display. Earlier-page queries select rows strictly before the oldest held boundary, again descending with a limit and then reversed.

Neither timestamp alone nor lexical event ID is that boundary. Two insertion-adjacent events can share a timestamp; a strict timestamp predicate skips a sibling.

Use a Thread-scoped event-ID anchor resolved to its `rowid` in the same read transaction as the page query, with an explicit expired-anchor result. A host-issued cursor can additionally carry and validate the anchor’s rowid. Bare rowids are not permanent identities: SQLite documents possible renumbering, and this store uses `INSERT OR REPLACE` for events ([store.rs:1283](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:1283)). [SQLite rowid documentation](https://www.sqlite.org/rowidtable.html).

Do not silently reverse the shared reader for every consumer: handoff construction currently expressly describes its bounded read as built from the oldest events ([commands.rs:5359](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:5359), [commands.rs:5373](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:5373)).

**C3 — P2: restoring history needs a bounded browsing model.** Concrete input: the cap is 5,000 and the live tail holds events 5,001–10,000. “Show earlier” returns 1–5,000.

Prepending into the same capped array immediately discards the requested page; retaining every fetched page makes repeated clicks unbounded again. Feeding historical events through the live reducer can also restore an already-finished subagent or regress the latest proposal.

Specify a bounded history-page cache or page replacement alongside the live tail. Merge by event identity, preserve concurrent arrivals, and never replay older pages as new semantic updates. Define whether the displayed omission count means lifetime evictions or events outside the current view; those counts diverge after paging.

**C4 — P2: an empty page is not proof that no earlier history existed.** Concrete input: a live tail has dropped 5,000 events. Another process’s retention prune removes those persisted events—and possibly the cursor anchor—before the user selects “Show earlier.” A lookup-based cursor may now be absent, or the query may return zero rows.

The panel must distinguish:

- **Exhausted retained history:** “No earlier retained events are available. Retention or forgetting may have removed earlier history.”
- **Missing/expired anchor:** explain that the page boundary is unavailable and offer reload/retry.
- **Read failure:** show the error and a working retry.
- **Unreadable stored rows:** report that rows existed but could not be decoded.

The existing decoder silently omits unreadable rows while counting them ([store.rs:2994](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:2994)). A page consisting entirely of unreadable rows can therefore look empty even when older readable rows remain. Page metadata/cursors must advance by **stored rows**, not decoded-event count alone.

Also, live events are emitted before persistence ([commands.rs:5075](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:5075), [commands.rs:5137](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:5137)); an absent live anchor must not be confidently described as pruned.

**C5 — P3: update scrolling with the paging design.** The scroll effect depends on array length ([ThreadPanel.tsx:339](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/ThreadPanel.tsx:339)). Once the cap holds length constant, arrivals stop triggering it; prepending history currently triggers scrolling to the bottom. Follow the newest event when appropriate and preserve the viewport anchor when loading older pages.

No application test suites were run; this was a read-only design review.

- **Part A — NO-GO.** Replace Block pruning with the accepted permanent-Block policy and correct the conflicting lifetime copy. Audit aging must preserve decisions needed by unfinished executions across processes, or be deferred; if retained, revise the audit hint and empty state too.
- **Part B — NO-GO.** Add the locked future-schema rejection, preserve current-version workspace maintenance, specify migration waiting/error behavior, and extend tests to cover those cases. Preserve each store’s existing statement order.
- **Part C — NO-GO.** Specify and migrate semantic summaries, newest-page loading, an insertion-order cursor with explicit expiry, bounded historical browsing, and retained/unreadable/error coverage messages. Test those contracts with plan eviction, separated cost snapshots, concurrent live arrivals, tied timestamps and retention during paging.
```
