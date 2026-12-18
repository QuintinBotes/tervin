# Spec 012 design review: ipc, round 3

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-012-review-brief-ipc-round3.txt` (codex-cli 0.169.0; 169,616 tokens) against efa1f067 on wave-4-012-coordinator. The final answer is recorded below unedited.

```

**B1: GO. B3 and B4: NO-GO.** Reviewed `wave-4-012-coordinator` at `efa1f06780e8b4feee6115671cc9722b36285586`. No files changed; no tests run. The neighbouring schema and approvals designs are taken as given.

**B1 — Proposed rows carry Roles**

**B1.2 (P3): CLOSED.** The notice now has a workable carrier without changing `status`: the existing `replayed` answer plus the submitted rows. The design names the existing consumer and assigns its amendment and test to T010/T009. See [plan.md:499](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:499), [useSpecs.ts:414](/Users/quintinbotes/Projects/tervin-w4-012/ui/src/surfaces/specs/useSpecs.ts:414).

The added Role sentence is true about **this replay** in each requested case:

| Case | Notice |
|---|---|
| First approval used identical Roles | True: this replay applied no selections, even though existing assignments match. |
| Roles subsequently changed on the Board | True: replay returns current cards and restores no assignment. |
| A submitted row names a subsequently deleted Role | True: replay precedes Role validation and applies none of those selections. |
| Another window submitted no Roles | The Role sentence is omitted; that window cannot claim anything about another window’s selections. |

The replay’s early return reads current Tasks and performs no assignment writes. See [store.rs:1486](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:1486).

No retained sentence in `spec.md` or `plan.md` says the host composes the replay sentence. The Design authority’s first row expressly assigns composition to the Specs view; US1 and B1 agree. See [spec.md:22](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/spec.md:22), [spec.md:37](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/spec.md:37).

Nothing further stands between B1 and GO.

**B3 — Tool line on the launch preview**

| Round 2 finding | Status |
|---|---|
| B3.2 (P2), person-answer promise | **OPEN**, although the original `{read}` counterexample is fixed |
| P3, ACP `terminal/create` omitted | **CLOSED** |
| P3, pre-session capability sources and unknown Claude version | **CLOSED** |
| P3, T021 must wait for T020 | **CLOSED** |

**P2 — Holding `shell` still does not make Codex’s “each one to you” promise true.**

Concrete input:

1. Launch Codex’s app-server under Reviewer with `{read, shell}`.
2. Have an enabled Rules deny with `Pattern::Exact` matching `touch /tmp/tervin-review-probe`.
3. Codex requests approval for that command, with no network, grant or stdin fields.

B3 requires quoting the note because the Role holds `shell`. That note says Tervin puts **each** command to the person “to allow once or deny.” The Role check permits this request to reach Rules, but Rules returns `Deny` immediately; no person receives an answer opportunity.

The promise is required by [plan.md:569](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:569) and comes from [app_server.rs:1349](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/codex/app_server.rs:1349). The adapter passes `HumanOnce`, but that explicitly preserves automatic deny rules: [app_server.rs:1117](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/codex/app_server.rs:1117), [policy.rs:573](/Users/quintinbotes/Projects/tervin-w4-012/crates/rules-engine/src/policy.rs:573), [policy.rs:618](/Users/quintinbotes/Projects/tervin-w4-012/crates/rules-engine/src/policy.rs:618).

The remaining path checks are sound within the supplied approvals contract:

| Path | Assessment across Role sets |
|---|---|
| Claude | Recognised kinds present in the Role proceed to Rules; absent kinds are refused. The hook matcher includes every tool, including MCP. The amended unknown-version caveat matches settings selection. Role-refusal recording follows the given delivery contract. |
| Codex app-server | Without `shell`, the replacement correctly removes the person-answer promise. With `shell`, the P2 above remains. File/network refusals and unchecked sandbox actions are accurately qualified regardless of whether the Role holds those kinds. |
| Explicit `codex exec` | No Tervin Role gate under any set; `Unsupported` and its reason are accurate. |
| ACP | Permission requests, host file writes and host terminal commands reach the arbiter; missing kinds are refused. Actions performed independently by the agent remain unchecked. The clause promises no mandatory person-answer opportunity. |

Every valid Role holds `read`, so there is no valid without-`read` case. The all-six sentence correctly describes bypassing the **Role** check, while Rules remains active. See [plan.md:754](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:754).

Selecting the exec declaration from the prepared profile’s mode is sound. Explicit `"exec"` bypasses the app-server attempt; other modes attempt it and may fall back. Their pre-session `Partial` declaration already names that fallback, including in B3’s replacement note. The mode is copied into launch configuration unchanged. See [work.rs:4667](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/work.rs:4667), [runtime.rs:482](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/codex/runtime.rs:482), [app_server.rs:1365](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/codex/app_server.rs:1365).

What remains for a future GO: suppress or qualify the unconditional note for shell-holding Roles too. Only commands not already refused by Role or Rules are put to the person. Preserve `Partial`, the confirmation caveat and the fallback warning.

**B4 — Handoff proposal on Task listing**

| Round 2 finding | Status |
|---|---|
| B4.3 (P3), listing reads | **CLOSED**: bounded returned projection; database ordering work is expressly unbounded |
| B4.4 (P3), history and supersession | **OPEN** for unfinished Blocks |
| Original P2 inside B4.4, completed compile-error run | **CLOSED** |
| B4.5 (P3), evidence identity and staged action | **CLOSED** |
| Missing-target warning (P3) | **CLOSED by D16’s explicit deferral** |

**P2 — The query cannot observe the unfinished Blocks that the design says withdraw a pass.**

Concrete input: unarchived Task T points to ACP maker Thread M, whose Role has `to Reviewer when tests pass`. M completes a small passing test run, producing persisted Block b12 with exit 0 and positive passing counts. M then starts `/bin/sleep 60` through `terminal/create`. After the host processes that start, call `task_list({filter:{}})` while sleep remains running.

The new Block exists in `AgentBlocks`, but no database row exists for it. Starts are emitted to the window; only finished Blocks are persisted. Consequently B4’s database query returns b12 and proposes the handoff, contrary to its unfinished-Block withdrawal rule.

This is a normal producer path: [acp/mod.rs:2314](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/acp/mod.rs:2314), [agent_blocks.rs:128](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/agent_blocks.rs:128), [agent_blocks.rs:287](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/agent_blocks.rs:287). The conflicting promise and database-only read are at [plan.md:610](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:610) and [plan.md:623](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:623).

The requested replays resolve as follows:

| Input | Result under the specified read |
|---|---|
| Pass, then completed compile error with no summary | No proposal: the newest Block fails qualification. |
| Pass, then completed `git status` | No proposal: the newest Block has no test summary. |
| Equal finished `ended_at` | Larger `started_at`, then rowid, decides. Only that winner may qualify. |
| Pass, then later Block still running | **Incorrectly retains the old proposal**, because the running Block is absent from the database. |
| Only a `test.completed` event | No tests-pass proposal. |

The proposed reason describes the named Block historically; it does not claim the worktree currently passes. No retained instruction treats `test.completed` as tests-pass evidence. `thread.completed` remains legitimate event evidence for the separate Thread-ends condition; T047 removes the old coordinator comment.

Launch is explicitly withheld until T028, panel-send suppression is qualified from T028, and the missing-target warning remains on preview warnings. Those amendments close their findings.

What remains for a future GO: reconcile unfinished-Block withdrawal with an observable host source. Under rules 1 and 6, the narrower resolution is to scope this evidence contract explicitly to persisted completed Blocks, drop the unsupported unfinished-withdrawal promise and test, and state that limitation. A test inserting an unfinished database row would not verify the real producer path.

| Part | Final-round verdict | Disposition |
|---|---|---|
| **B1** | **GO** | No remaining design blocker. |
| **B3** | **NO-GO** | Defer whole from 012, carrying the open P2 about automatic Rules refusals versus the promised person answer. |
| **B4** | **NO-GO** | Defer whole from 012, carrying the open unfinished-Block supersession finding and its P2 counterexample. |

The atomic IPC/API commits and host-owned project, actor and gate decisions remain intact. These verdicts call for the agreed deferrals, not a fourth review round.
```
