# Spec 011 review, round 4

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-011-review-brief-round4.txt` (codex-cli 0.169.0; 100,333 tokens) against 66cfd8c on spec-011-insights. The final answer is recorded below unedited.

```

**1. Both Round 3 P2s are CLOSED.**

- **Empty ledger:** now says “No runs are recorded in this machine’s ledger.” Running `/bin/true` outside Tervin no longer contradicts it. [UsageSurface.tsx:89](/Users/quintinbotes/Projects/tervin-insights/ui/src/surfaces/usage/UsageSurface.tsx:89)
- **Derived “Last turn”:** withdrawn. Reports of 100 then 80 now display **80** under “Tokens in the newest report”; Usage draws no token delta. [useUsage.ts:61](/Users/quintinbotes/Projects/tervin-insights/ui/src/surfaces/usage/useUsage.ts:61)

**2. Reviewing all drawn sentences and figures found three additional P2s; no P1.**

- **P2 — “Reports” undercounts live reports.** Concrete input: a registered live Thread receives one `cost.updated` with `{total_cost_usd: 0.4}` and no token fields. Usage draws **$0.40** alongside **“no report seen in this window”**. `withCostPoint` skips money-only reports, but Usage treats its array length as the report count. The same omission can leave “Newest report” pointing at an earlier token report. [useUsage.ts:63](/Users/quintinbotes/Projects/tervin-insights/ui/src/surfaces/usage/useUsage.ts:63), [store.ts:4737](/Users/quintinbotes/Projects/tervin-insights/ui/src/lib/store.ts:4737)

- **P2 — “Tokens in the newest report” can show an older report.** Concrete input: a stored Thread has 5,001 `cost.updated` events; the first 5,000 report 100 input tokens, and the final report says 80. Relaunch and open its timeline. Usage draws **100** under **“Tokens in the newest report”**, although the newest stored report says **80**. The timeline loader requests 5,000 events, and the SQL selects the **oldest** first. Qualify the claim to the loaded events or obtain the actual newest report. [store.ts:7673](/Users/quintinbotes/Projects/tervin-insights/ui/src/lib/store.ts:7673), [store.rs:2987](/Users/quintinbotes/Projects/tervin-insights/crates/block-engine/src/store.rs:2987), [strings.ts:2340](/Users/quintinbotes/Projects/tervin-insights/ui/src/lib/strings.ts:2340)

- **P2 — An unreadable gate becomes an asserted observation.** Concrete input: the ledger contains one otherwise readable run whose stored `gate` is `"future_gate"`. The decoder substitutes `Observed`, and Usage draws **“Observed, not gated — 1 of 1.”** That stored word establishes neither observation nor absence of enforcement. Preserve/count the unknown classification or report the read failure. This is an existing upstream decoder defect exposed by Usage’s aggregate. [store.rs:2646](/Users/quintinbotes/Projects/tervin-insights/crates/block-engine/src/store.rs:2646), [useUsage.ts:111](/Users/quintinbotes/Projects/tervin-insights/ui/src/surfaces/usage/useUsage.ts:111)

**P3:** Clarify “older ones are not kept” as referring to token-series points: older reports remain in the Thread’s events. With exactly 200 ledger rows, “Older runs are in History” also unnecessarily implies older rows exist. Stale per-turn comments and test names are documentation cleanup.

I found no further blocking contradiction in the remaining copy, token breakdowns, money figures, ordinary gate counts, or loading/error states.

**T013, narrowed `insights_series` design: GO. Usage surface as built: NO-GO.**

No files changed. Counterexamples were checked using the actual TypeScript functions and SQLite queries in memory. Full suites and the application were not run.

```
