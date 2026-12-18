# Graphs review, round 2: spec 053 amended tasks

Run on 2026-11-16 by the coordinating session, at the owner's request that reviews be run without him, with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-graphs-review-brief-round2.txt` (codex-cli 0.169.0; 160,807 tokens) against 58504f3 on spec-053-graphs. The final answer is recorded below unedited.

```

**Round 2 remains NO-GO for T026 as written and for connecting the overlay through T012.** The amended production process boundary is sound; the remaining issues are the execution test’s setup and how recorded placements become map roots.

This was a static, read-only review on `spec-053-graphs`. No files changed, no network research was used, and no tests or experiments that create files were run. “GO” below approves the proposed design, not an unbuilt implementation’s test results.

The round-1 findings:

| # | Answer | Evidence and reasoning |
|---|---|---|
| **1. Processes** | **NOT ANSWERED in full** | The production routes are answered: T012 removes `thread_worktrees`, T016/T017 use already-observed HEAD, and T023 specifies an inherited-PATH-first lookup that never probes and polls `try_lock` only to its deadline. Recorded placement and stored `gitStatus` require no process. The existing directory-listing path also uses an in-process ignore matcher: [commands.rs:6616](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-app/src/commands.rs:6616), [file-index/lib.rs:480](/Users/quintinbotes/Projects/tervin-graphs/crates/file-index/src/lib.rs:480). I found no additional process-starting helper reachable through the amended design. **T026’s required proof is not yet coherent**, however: on a machine with Cargo installed, following the general `binaries::locate` test rule warms the cache before T026 requires it to remain cold. See the new finding below. |
| **2. Output and file bounds** | **ANSWERED** | [T024, tasks.md:83](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:83) specifies draining through `take(max_bytes + 1)`, detecting overflow while the child runs, killing/reaping it, and returning an error. That bounds collected output by the limit plus its detection byte, rather than by whatever Cargo prints before exiting. It does not promise an exact allocator-capacity ceiling or bound Cargo’s own memory. T013/T014/T016 require `read_bounded`; a file that grows beyond the limit after metadata inspection is refused rather than returned truncated. Delegating `run_briefly_for_status` with **no byte bound** preserves its callers’ contract provided the wrapper retains status/output on nonzero exits, maps runner failures to `None`, and retains the existing drain/timeout behavior—including the bounded wait for EOF after child exit at [binaries.rs:567](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-core/src/binaries.rs:567). |
| **3. Completed reads** | **ANSWERED** | Claude emits `tool.completed` first, then `file.read` only for successful `Read`/`NotebookRead`: [claude/normalize.rs:1075](/Users/quintinbotes/Projects/tervin-graphs/crates/agent-runtime/src/claude/normalize.rs:1075), [claude/normalize.rs:1238](/Users/quintinbotes/Projects/tervin-graphs/crates/agent-runtime/src/claude/normalize.rs:1238). ACP does the same for completed read calls: [acp/normalize.rs:302](/Users/quintinbotes/Projects/tervin-graphs/crates/agent-runtime/src/acp/normalize.rs:302), [acp/normalize.rs:355](/Users/quintinbotes/Projects/tervin-graphs/crates/agent-runtime/src/acp/normalize.rs:355). Its already-finished-call handling closes Tervin’s own successful filesystem answer, which is constructed only after the file read succeeds: [acp/mod.rs:1891](/Users/quintinbotes/Projects/tervin-graphs/crates/agent-runtime/src/acp/mod.rs:1891), [acp/mod.rs:1915](/Users/quintinbotes/Projects/tervin-graphs/crates/agent-runtime/src/acp/mod.rs:1915). In the pre-`e994112` adapters, request-time reads followed `tool.requested`, with Claude sometimes inserting a state event. Thus [T025, tasks.md:71](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:71) conservatively distinguishes those streams using the actual adapter order. It is an ordering convention, not an ID-based join; the documented possibility of undercounting after interleaving remains accurate. |
| **4. Late answers** | **ANSWERED** | [T009, tasks.md:86](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:86) captures root and generation, rejects a mismatched host root, and increments generation on every project adoption. A→B→A therefore cannot accept A’s original response. The host snapshots its root once: [plan.md:127](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/plan.md:127). |
| **5. Capped history** | **ANSWERED** | [T012, tasks.md:102](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:102) explicitly depends on spec 010 T046 and carries its missing-later-events disclosure into the overlay. That matches the prefix query, `ORDER BY rowid ASC LIMIT`, at [store.rs:2988](/Users/quintinbotes/Projects/tervin-graphs/crates/block-engine/src/store.rs:2988). T046 also records its undecodable-row limitation. No independent review of spec 010 is implied here. |
| **6. Timeline bounds** | **ANSWERED** | [useFleet.ts:194](/Users/quintinbotes/Projects/tervin-graphs/ui/src/surfaces/graph/useFleet.ts:194) includes every parseable event timestamp in the bounds before applying milestone selection. The cut uses those bounds at [useFleet.ts:247](/Users/quintinbotes/Projects/tervin-graphs/ui/src/surfaces/graph/useFleet.ts:247). T012 explicitly depends on this change and shares the surface’s playhead. |
| **7. Newly launched Threads** | **ANSWERED for freshness** | T012 derives roots per render and explicitly tests adding an isolated Thread after the map read. This removes the stale snapshot problem. The proposed interpretation of those roots has a separate correctness defect, below. |
| **8. Graph-file provenance** | **ANSWERED** | T009 prohibits commit/time claims in the offer; T015/T016 obtain provenance during the read; T017 draws it afterward. [spec.md:80](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/spec.md:80) also handles `graphify-out/` without `graph.json` without reading ahead. |

The Cargo trust qualification is recorded accurately under [gate item 1, review-gate.md:78](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/review-gate.md:78). It expressly trusts the owner’s environment and home configuration, includes inherited `RUSTUP_TOOLCHAIN` and home configuration delegating to checkout-controlled Cargo, and disclaims an execution sandbox.

Two findings arise from the amendments:

1. **P2 — Placement directories are not interchangeable project roots.**  
   [tasks.md:102](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:102), [plan.md:193](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/plan.md:193).

   T012 adds every shared `placement.path` and isolated `worktree.path` as an equivalent root. But a shared placement records the **launch directory**, not necessarily the project root: [commands.rs:3926](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-app/src/commands.rs:3926). Launching from a subdirectory is an ordinary supported route: [useComposer.ts:782](/Users/quintinbotes/Projects/tervin-graphs/ui/src/surfaces/terminal/useComposer.ts:782).

   **Example:** map root `/repo`, shared placement `/repo/crates/rules-engine`, read `/repo/crates/rules-engine/src/policy.rs`. The existing deepest-root rule selects the placement and returns `src/policy.rs`, losing `crates/rules-engine`: [codemap.ts:170](/Users/quintinbotes/Projects/tervin-graphs/ui/src/surfaces/graph/codemap.ts:170). The read misses its crate node.

   There is also a false-positive case: launch a Thread in project A, switch to unrelated B, and read B’s map. T012 still includes A’s placement. An A path such as `/A/src/main.ts` becomes `src/main.ts` on B’s map. Project adoption preserves the Threads.

   **Required change:** amend T012’s root derivation. Shared paths must retain their position relative to the actual map root; a launch subdirectory must not become an alias for it. Admit isolated worktree aliases only where recorded provenance establishes their relationship to this project, preserving any project-subdirectory offset. `ThreadWorktree` already carries `repo`, `path` and `cwd`: [state.rs:103](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-app/src/state.rs:103). Add cases for shared subdirectory launches, unrelated projects retained in one window, and a project opened below its repository root. This needs no Git call.

2. **P2 — T026’s bootstrap can invalidate its cold-cache assertion.**  
   [tasks.md:88](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:88), together with [tasks.md:9](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:9).

   The general test rule selects Cargo with `binaries::locate`. That function calls `login_search_path()` **before** checking inherited PATH: [binaries.rs:232](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-core/src/binaries.rs:232). The probe stores either success or failure in the cache.

   **Example:** a fresh T026 process with Cargo on inherited PATH and an empty cache. Initial Cargo discovery fills the cache. Even a correct map implementation then fails T026’s final `login_path_is_resolved() == false` assertion. Removing that assertion would instead lose the intended cold-cache regression protection.

   **Required change:** explicitly exempt T026’s bootstrap from same-process `locate`. Resolve Cargo without probing, or discover it in a separate process and pass its absolute path into the cold test process. Assert the cache is cold immediately before exercising the readers. Build the Git fixture using a separately resolved real Git, keeping fixture setup outside the marking interval. Retain the deliberate bad-helper negative control.

T026 otherwise has the right coverage shape: executing the shared host reader reaches transitive helpers, whereas T010 scans only its own module. The frontend API spies in T009/T012 cover the removed window-side calls. Marking tests are not a universal subprocess detector, but I found no additional reachable process route in the cited helpers.

The requested task verdicts are:

| Task | Verdict | Required change for NO-GO |
|---|---|---|
| T007 | **GO** | — |
| T008 | **GO** | — |
| T010 | **GO** | — |
| T013 | **GO** | — |
| T014 | **GO** | — |
| T015 | **GO** | — |
| T016 | **GO** | — |
| T023 | **GO** | — |
| T024 | **GO** | — |
| T026 | **NO-GO** | Specify non-probing or separate-process Cargo discovery, verify a cold cache before the reads, isolate fixture setup from marker assertions, and retain the negative control. |

These individual GO verdicts do not clear T022 as a whole. Amend T026’s proof and T012’s project-relative placement rules before treating the complete amended design as GO.
```
