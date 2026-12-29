# Codex review, round 1 (#914)

The one review of the built change, at `94117a6c`. Verdict: **NO-GO**. No second review was asked for.

| # | Severity | Origin | What was done | Test |
|---|---|---|---|---|
| 1 | P1 | introduced | fixed: forks are joined by the parent's id, stored or not, and marked incomplete when it is not | `a_forked_conversation_is_counted_once_and_says_it_may_be_incomplete` |
| 2 | P1 | introduced | fixed: placement is decided per Thread; a conversation that also ran elsewhere is in no total, and its titles are not sent | `a_conversation_that_also_ran_elsewhere_is_in_no_total_and_shows_no_title` |
| 3 | P2 | introduced | fixed: a path is resolved as far as it exists, and the spelling alone places nothing | `a_link_out_of_the_project_leads_where_it_leads_also_when_the_folder_is_gone` |
| 4 | P2 | introduced | fixed without a schema change: linked only where the Task's stored Threads ran on one branch. Left: an earlier Thread deleted from the history is not seen | `a_pull_request_holds_its_tasks_branch_and_nothing_once_the_task_ran_on_two` |
| 5 | P2 | introduced | fixed | `a_total_followed_by_use_nobody_reported_is_incomplete` |
| 6 | P2 | introduced | fixed: a report with no scope is always incomplete, which covers both cases | `reports_with_no_scope_are_never_added_up_and_say_they_are_incomplete` |
| 7 | P2 | introduced | fixed: only a result whose `modelUsage` states every count is marked a running total, and money is not carried over | `a_second_turn_in_a_recorded_session_adds_its_tokens_to_the_running_total` |
| 8 | P2 | introduced | fixed: the row links nothing and is counted; failures are fixed sentences | `an_unreadable_pull_request_links_nothing_hides_nothing_and_is_not_quoted` |
| 9 | P3 | introduced | fixed: the sentence says no conversation could be counted | copy only |
| 10 | P3 | introduced | fixed: the read has a connection of its own | the tests above read through it |
| 11 | P3 | pre-existing | not changed: `withCostPoint` in `ui/src/lib/store.ts` is not in this change | none |
| 12 | P3 | introduced | fixed: titles are sent for "not linked" alone | `a_pull_request_holds_its_tasks_branch_and_nothing_once_the_task_ran_on_two` |

## The verdict as given

**NO-GO.** I found two ways to count work that should not be counted, along with several cases where incomplete figures are presented as complete.

I reviewed `origin/v3-p4-models...HEAD` at `94117a6c`, including the existing writers and readers. This was a read-only review. I ran no builds or tests.

## P1

**1. Forks are counted twice when their common parent has been forgotten or pruned.** Introduced here.

[usage_by_work.rs:252–255](crates/tervin-app/src/usage_by_work.rs#L252) joins a continuation to its parent only when the parent still has a Thread row.

- Start A with 100 tokens. Fork it into B and C, each with a different session UUID and `lineage.parent = A`. Their running totals are 130 and 140, including A's 100.
- Forget A, or let retention remove it. Both children still record the same parent.
- Usage now reports **270 tokens, two conversations, complete**. The common 100 has been counted twice. Under the plan's conservative rule this should be 140, one conversation, incomplete.

The parent ID itself can establish the relationship between surviving children. It need not resolve to a surviving row.

**2. A conversation spanning projects brings the other project's usage and prompt-derived title into this one.** Introduced here.

[usage_by_work.rs:117–129](crates/tervin-app/src/usage_by_work.rs#L117), [183–195](crates/tervin-app/src/usage_by_work.rs#L183), [421–423](crates/tervin-app/src/usage_by_work.rs#L421).

Start a conversation in `/work/A` at 100 tokens and $1. Resume it in `/work/B` under the same runtime and session UUID, reaching 150 tokens and $1.50. Give the second Thread the title `Investigate B's payroll import`.

Opening A returns **150 tokens, $1.50 and B's title**. Opening B returns the same totals. The host aggregates before checking placement, and one matching Thread admits the entire conversation. An in-project Task bypasses even that placement check.

This also crosses the IPC boundary because the composer uses the first 80 prompt characters as the title ([useComposer.ts:824](ui/src/surfaces/terminal/useComposer.ts#L824)). Mixed-project conversations need explicit treatment where their usage cannot be separated.

## P2

**3. The path fallback admits a different project even when canonicalization proves it is elsewhere.** Introduced here.

[usage_by_work.rs:451–455](crates/tervin-app/src/usage_by_work.rs#L451).

With A open, let `/work/A/other` be a symlink to `/work/B`. Start a shared Thread with that spelling of its cwd and report 500 tokens. Canonicalization finds B, but the second `starts_with` accepts the original spelling. A displays **500 tokens belonging to B**.

The comment describes a fallback for a directory that has disappeared. The implementation also overrides a successful resolution.

**4. A cached pull request can be assigned to the wrong branch.** Introduced attribution error, enabled by an existing storage limitation.

[usage_by_work.rs:104–110](crates/tervin-app/src/usage_by_work.rs#L104), [130–135](crates/tervin-app/src/usage_by_work.rs#L130).

Record PR #7 for Task T on branch `task/t`. Send it back and relaunch on `task/t-second`, which reports 200 tokens. Open Usage before another successful GitHub refresh.

Usage puts **200 tokens under #7**, although GitHub never recorded that PR for `task/t-second`.

The board stores the PR by Task ID alone ([store.rs:1562–1567](crates/tervin-work/src/store.rs#L1562)). A relaunch updates the branch without clearing that record ([store.rs:2922](crates/tervin-work/src/store.rs#L2922)). Comparing the Thread's branch to the Task's current branch cannot establish which branch the cached PR belonged to.

**5. A later missing or partial cost leaves an earlier amount looking complete.** Introduced here.

[usage_by_work.rs:317–327](crates/tervin-app/src/usage_by_work.rs#L317).

Muse reports cumulative cost `{usd: 0.25, partial: false}`, then `{usd: 0.60, partial: true}`. Its adapter deliberately omits the second amount ([muse/normalize.rs:207–210](crates/agent-runtime/src/muse/normalize.rs#L207)).

The aggregate discards the missing amount and returns **$0.25, reported by the agent**, with `partial = 0`. The latest usage report establishes that the earlier figure is insufficient. A subsequent failed turn without another running total has the same problem.

**6. Missing turns and retention are detected only for explicitly turn-scoped reports.** Introduced here.

[store.rs:2441–2456](crates/block-engine/src/store.rs#L2441), [usage_by_work.rs:349–380](crates/tervin-app/src/usage_by_work.rs#L349).

Two concrete cases:

- Codex exec finishes a turn reporting 100 tokens, then finishes another without `usage`. The adapter emits `thread.completed` for both but only one `cost.updated` ([codex/normalize.rs:207–228](crates/agent-runtime/src/codex/normalize.rs#L207)). Usage reports **100 complete**.
- A legacy local-model Thread reported 100 and 80 tokens in separate turns. Retention removes its beginning and first report. The remaining unscoped report gives **80 complete**, although the store already says `from_the_start = false`.

The reader does not load completion events, and the retention and failure checks are inside `if in_turns`. Unknown scope cannot establish that the remaining report covers earlier work.

**7. Claude's fallback is now presented as a complete running total even when the adapter knows it is short.** Introduced classification and presentation error. The underlying fallback predates this change.

[claude/normalize.rs:1740–1778](crates/agent-runtime/src/claude/normalize.rs#L1740), [usage_by_work.rs:364–380](crates/tervin-app/src/usage_by_work.rs#L364).

The existing adapter test supplies this exact input at [normalize.rs:2485–2491](crates/agent-runtime/src/claude/normalize.rs#L2485). A subagent contributes 109 tokens, followed by a result with empty `modelUsage` and 208 main-thread tokens.

The adapter's own `tokens()` includes all **317 additional tokens**. Its emitted snapshot includes only **208**, now marked `running_total`. Usage accepts that snapshot as complete.

This is worse than the existing fallback shortcut states because the new reader turns a known omission into a complete figure. Missing fields can also inherit values from the previous result at lines 1757–1759 and 1781–1783.

**8. One unreadable PR can suppress every figure and expose stored text in the IPC error.** Introduced here.

[usage_by_work.rs:104–109](crates/tervin-app/src/usage_by_work.rs#L104).

Give an archived Task a `pull_requests.state` of `PRIVATE_SENTINEL`, alongside an unrelated healthy Task reporting 100 tokens.

The command fails entirely, including the healthy Task and branch totals. Its error contains `PRIVATE_SENTINEL`, because `WorkError::Unreadable` embeds the stored value ([store.rs:775](crates/tervin-work/src/store.rs#L775)) and `CommandError::new` forwards it.

The existing Usage command explicitly prevents this at [work.rs:3438–3442](crates/tervin-app/src/work.rs#L3438). The new command should isolate unreadable links and use fixed failure messages.

## P3

**9. The empty state claims more than the read established.** [UsageSurface.tsx:225](ui/src/surfaces/usage/UsageSurface.tsx#L225), [strings.ts:3667](ui/src/lib/strings.ts#L3667).

With zero placed conversations and one unreadable or unplaced Thread, Usage says “No agent has worked in this project” alongside the reason it cannot establish that. Say that no stored conversations could be placed in this project.

**10. The history read holds the shared writer mutex for an unbounded operation.** [store.rs:2416–2480](crates/block-engine/src/store.rs#L2416).

It decodes every project's Threads and selected events, scans the unbounded ledger and performs another query per Thread while holding the connection. `spawn_blocking` protects the async worker, but audit writes need that same mutex ([store.rs:2732](crates/block-engine/src/store.rs#L2732)). A sufficiently long read can cause an otherwise allowed action to miss its recording deadline and be denied ([state.rs:4904–4936](crates/tervin-app/src/state.rs#L4904)). I did not measure latency.

**11. Existing token-rate readers still subtract turn-scoped reports.** Pre-existing numerical defect, newly identifiable from the adapter's scope.

[store.ts:5586–5589](ui/src/lib/store.ts#L5586) turns consecutive local reports of 100 and 80 tokens into contributions of 100 and zero. The new adapter explicitly identifies these as individual turns. The existing graph and terminal readers should use that information.

**12. Linked rows carry unused prompt-derived titles.** [usage_by_work.rs:421–423](crates/tervin-app/src/usage_by_work.rs#L421), [useUsage.ts:271–278](ui/src/surfaces/usage/useUsage.ts#L271).

Every linked grouping serializes up to five Thread titles, although the UI uses them only for the unlinked row. Remove them from linked answers. The cross-project case in finding 2 makes this more consequential.

## Known limits

I treated the documented largest-report rule, UUID-only session matching, lack of pricing and the reset-that-overtakes-a-previous-total shortcut as known limits. The missing-parent fork, stale PR attribution and incomplete-report cases above go beyond those limits.

The ordinary running-total aggregation and newly scoped local turns look sound for complete, retained, single-project conversations. The current tests establish those cases but miss the failures above.

**NO-GO**
