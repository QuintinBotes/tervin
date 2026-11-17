# Spec 011 review, round 3

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-011-review-brief-round3.txt` (codex-cli 0.169.0; 61,150 tokens). The final answer is recorded below unedited.

```

1. **Round 2 P2: CLOSED.** “And anything from an earlier launch” is removed from the [Usage string](/Users/quintinbotes/Projects/tervin-insights/ui/src/lib/strings.ts:2362) and both plan lists. The [new assertion](/Users/quintinbotes/Projects/tervin-insights/ui/src/surfaces/usage/useusage.test.ts:148) checks the not-drawn headings.

2. **Two other P2 surface claims remain:**

   - **“Nothing has run on this machine yet”** — [UsageSurface.tsx:89](/Users/quintinbotes/Projects/tervin-insights/ui/src/surfaces/usage/UsageSurface.tsx:89). Concrete input: run `/bin/true` in macOS Terminal, then open Usage with a fresh Tervin ledger. `ledger_recent` returns `[]`, and Usage draws this sentence. An empty Tervin ledger establishes no recorded runs, not that nothing ran on the machine. Say “No runs are recorded in this machine’s ledger.”

   - **“Recorded and reported figures only. Nothing here is estimated.”**, alongside **“Last turn”** — [strings.ts:2334](/Users/quintinbotes/Projects/tervin-insights/ui/src/lib/strings.ts:2334). Concrete input: one live Codex exec Thread completes two turns reporting respectively `{input_tokens:100, output_tokens:0}` and `{input_tokens:80, output_tokens:0}`. [Codex emits those per-turn reports](/Users/quintinbotes/Projects/tervin-insights/crates/agent-runtime/src/codex/normalize.rs:175), but [withCostPoint](/Users/quintinbotes/Projects/tervin-insights/ui/src/lib/store.ts:4740) computes `max(0, 80−100) = 0`. Usage presents **0 tokens** under “Last turn”; the runtime reported **80**. Narrow or withdraw that presentation until its accounting is established.

   I found no further blocking contradiction in the plan’s “On the surface now” and “After T018” lists.

**P3:** The answer table records the supplementary cases, but [T016 and T017](/Users/quintinbotes/Projects/tervin-insights/specs/011-overview-insights/tasks.md:66) do not contain them. Likewise, the original fixture, cost and daily-accounting paragraphs retain wording the answer table says was corrected. Reconcile those documents.

**NO-GO for T013:** the original P2 is closed, but the two concrete Usage P2 findings remain. No additional blocker was found in the narrowed board-command design itself.

No files changed. Source review only; tests and the application were not run.
```
