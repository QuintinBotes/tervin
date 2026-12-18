# Spec 037 design review: approvals, round 2

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-037-review-brief-approvals-round2.txt` (codex-cli 0.169.0; 109,927 tokens) against d878a002 on wave-3-boundary-hardening. The final answer is recorded below unedited.

```

Reviewed `wave-3-boundary-hardening` at `d878a002c5c500b989a5fcb00eaf2108cf0fd7f0`. No files changed. This was source inspection plus a read-only filesystem alias probe; I did not execute the proposed tests.

**Part A — standing grants**

| Finding | Status | Assessment |
|---|---|---|
| A1, P2 | **CLOSED in the design** | Approve `rm -rf build` from X with ground X; then ask from Y while ground still names X, or ask with empty `cwd`. The amended containment check makes the latter requests unknown and offers no Workspace scope. Capturing place beside the pending request prevents resolution from borrowing later ground. [plan.md:459](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:459) |
| A2, P2 | **CLOSED in the design** | `rm -rf 'build  cache'` and `rm -rf 'build cache'` become different grant keys. Both grant creation and lookup must stop using `normalise`; retaining it for policy patterns is consistent with this scope. [policy.rs:721](/Users/quintinbotes/Projects/tervin-boundary/crates/rules-engine/src/policy.rs:721), [policy.rs:792](/Users/quintinbotes/Projects/tervin-boundary/crates/rules-engine/src/policy.rs:792), [plan.md:454](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:454) |
| A3, P3 | **CLOSED in the design** | The required documentation explicitly promises runtime identity, coverage across Threads and project subdirectories, separation from the person’s grants, and expiry at restart. [plan.md:491](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:491), [tasks.md:168](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/tasks.md:168) |

Canonical containment: I found no caller-induced mismatch surviving canonicalization for the three cases asked about. On this machine, libc `realpath` resolved differently cased spellings of this checkout to the same spelling and inode, `/var` and `/private/var` both to `/private/var`, and a trailing slash to the same directory. The code already anticipates Git returning `/private` paths and avoiding trailing separators. [commands.rs:4020](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:4020) Thus none of these cases produced either an erroneous allowance or refusal here. A canonicalization failure instead means unknown placement and refusal of Workspace scope.

No answering surface sends an unoffered Workspace answer:

- The sheet reads `available_scopes` before rendering its Workspace button. [ApprovalSheet.tsx:776](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/ApprovalSheet.tsx:776)
- The menu and notification banner send only Once. [macos.rs:1319](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/macos.rs:1319), [macos.rs:2093](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/macos.rs:2093)
- The Agents inbox sends only Once. [useAgents.ts:638](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/agents/useAgents.ts:638)

I found no request pair where recomputing a different validated place makes the old Workspace grant cover that different place: equality with the captured place prevents that. The Thread’s worktree association comes from its registry entry; another Thread without that association normally gets unknown placement when standing in that external worktree. [state.rs:1463](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/state.rs:1463), [paths.rs:52](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-core/src/paths.rs:52) Coverage from `/X/frontend` to `/X/backend` remains the explicitly accepted project breadth.

**Part B — verification wording**

| Finding | Status after removal of the anchor |
|---|---|
| B1, P2 | **CLOSED for this spec.** Cutting rows 41–50 and appending row 41 can no longer overwrite an anchor: none is built. [plan.md:502](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:502) |
| B2, P2 | **CLOSED for this spec’s anchor design.** Anchor publication and verification interleavings disappear. The separate case where app and MCP both read tail 50 and choose 51 remains accurately deferred in D1. [plan.md:840](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:840) |
| B3, P2 | **CLOSED for this spec.** An anchor pathname linked to `agents.toml` cannot cause the proposed overwrite because no anchor writer is added. [plan.md:834](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:834) |
| B4, P3 | **CLOSED for this spec.** No new variant or anchor status exists for omitted readers to interpret. [plan.md:516](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:516) |

The proposed sentence is true. Verification checks sequence numbers, predecessor hashes and each surviving row’s seal, then returns `Intact { checked: rows.len() }`. An intact prefix of 40 rows therefore verifies after deleting 41–50. [run.rs:646](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/run.rs:646), [run.rs:705](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/run.rs:705)

There are three remaining **P3 wording/design inconsistencies**:

- **ARCHITECTURE must replace its false implication.** Merely adding the new sentence leaves “an intact result means the file has not been edited by something that did not know how” contradicted by the tail-cut example. T111 should explicitly replace that clause. [ARCHITECTURE.md:1745](/Users/quintinbotes/Projects/tervin-boundary/docs/ARCHITECTURE.md:1745), [plan.md:516](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:516)
- **One existing verification result still asserts history that verification cannot establish.** Append 50 runs, drop the deletion trigger, delete all rows, and verify: the result is `Intact { checked: 0 }`, and Ledger displays “Nothing has run yet.” Change that to an observation such as “No rows are present.” This requires only a string change. [strings.ts:465](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/strings.ts:465), [useLedger.ts:267](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/ledger/useLedger.ts:267)
- **The active Phase 6 goal still says a tail cut does not read as intact.** That directly contradicts narrowed US5.2 and T111. [tasks.md:160](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/tasks.md:160)

The MCP answer and Settings hint can carry the proposed sentence adequately. The specifically queried unchanged readers do not promise tail detection: `sealState` says “seal checked” and reports rows walked; Runs says “N rows checked; every seal agreed”; the `ledger.seal.*` strings describe agreement among rows. [seal.ts:26](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/seal.ts:26), [useRuns.ts:28](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/runs/useRuns.ts:28), [strings.ts:447](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/strings.ts:447)

D1’s existing-code defect is accurate. `append_run` reads the tail and inserts under a connection-local mutex, without a write transaction spanning both operations. Two processes reading tail 50 can both choose 51; the unique constraint rejects one recording. MCP opens its own Store and logs append failure without retrying. [store.rs:1895](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:1895), [store.rs:1913](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:1913), [store.rs:504](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:504), [mcp_server.rs:370](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/mcp_server.rs:370), [mcp_server.rs:555](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/mcp_server.rs:555) Leaving that append correction to its own plan and review is consistent with decision 4; T111 adds no dependency on solving it.

**Part C — hunk identity deferral**

**C1–C4 remain OPEN under your stated criterion**, because the active Phase 6 goal still claims “a reverted hunk is the hunk that was shown.” [tasks.md:160](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/tasks.md:160) The residual scope inconsistency is **P3**. The mechanisms themselves are explicitly deferred; I found no other retained implementation task depending on hunk identity.

The original counterexamples still explain why that promise must go:

| Finding | Original severity and concrete case |
|---|---|
| C1 | **P2:** Draw `old\n` → `new\n` in a 0644 file, then make it executable. The fresh patch copies the mode header and stages or reverses that unseen mode change. [model.rs:202](/Users/quintinbotes/Projects/tervin-boundary/crates/git-service/src/model.rs:202), [diff.rs:58](/Users/quintinbotes/Projects/tervin-boundary/crates/git-service/src/diff.rs:58) |
| C2 | **P2:** Two identical changed blocks exist; after patch construction, restore the selected first block. Ordinary reverse `git apply` can relocate to the second block. [commands.rs:2260](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:2260), [lib.rs:817](/Users/quintinbotes/Projects/tervin-boundary/crates/git-service/src/lib.rs:817) |
| C3 | **P2:** With index `old\n` and working copy `new\r\n`, parsing drops CR and reconstruction stages `new\n`. [diff.rs:17](/Users/quintinbotes/Projects/tervin-boundary/crates/git-service/src/diff.rs:17), [model.rs:221](/Users/quintinbotes/Projects/tervin-boundary/crates/git-service/src/model.rs:221) |
| C4 | **P3:** Canonical selector headers and vanished-diff handling require no implementation once the identity feature and its promise are removed. [plan.md:845](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:845) |

Both D2 behaviours are accurate as possible existing behaviours. The CRLF statement should preserve round 1’s concrete precondition above: it is not a claim that every committed CRLF preimage successfully stages after CR stripping. The mode-change behaviour follows directly from copying the newly read whole header.

- **Part A: GO** for T048 and T049.
- **Part B: NO-GO.** Amend T111 to replace ARCHITECTURE’s misleading clause, correct `ledger.intact.empty`, and rewrite the Phase 6 goal to acknowledge undetected tail removal. No seal mechanism change is required.
- **Part C: NO-GO as recorded.** Remove the active Phase 6 promise that a reverted hunk is the one shown, or explicitly mark it deferred under D2. No hunk implementation is required for GO.
```
