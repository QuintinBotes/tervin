# Review round 1: spec 001 review gate

- **When**: 2026-11-19, about 11:00 to 11:20 (Europe/Amsterdam).
- **Commit**: `9ca8a96a` (the review gate itself uncommitted at the time; `specs/001-factory-pipeline/review-gate.md` as first written).
- **Command**: `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-19-001-review-brief.txt`, from the worktree root.
- **Brief**: `docs/superpowers/plans/2026-11-19-001-review-brief.txt`.
- **Verdict**: NO-GO on A, B, C and D. Resolutions are in `review-gate.md`, "Round 1 findings and resolutions".

Everything below the rule is Codex's answer verbatim (everything after the last `tokens used` line).

---
185,796
## A. Board schema and dependency guard

### (a) DOES NOT HOLD

The SQL holds for fresh boards and the supported stamps 1–5, including both historical version-3 shapes and version-5 boards with either, both, or neither of 012’s additions. Fresh files take the current batch. Older files take the numbered steps first, then the batch. The batch creates missing `board_rules` and preserves existing rows. It cannot add `tools` to an existing `roles` table, so both Role shortcuts must stay until the numbered tools step. `holds_board_rules` remains correct and becomes redundant on migrated files. I checked the proposed DDL against fresh and representative version-5 shapes in memory. [Migration order](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-work/src/store.rs:702) · [Role save shortcut](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-work/src/store.rs:2204) · [Role read shortcut](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-work/src/store.rs:3725)

- **P2 — Merge order can reuse a spent stamp.** Suppose a pre-merge 032 build opens the shared board at version 6, then 001 merges first and takes 6 from the integration branch. The 001 build sees its own stamp and skips both the step and the batch. `speckit_tasks` is missing and import fails. The restriction on running 001 alone leaves this sequence open. Reserve numbers across branches before any build can write the shared board. [Numbering plan](/Users/quintinbotes/Projects/tervin-w4-001/specs/001-factory-pipeline/review-gate.md:15) · [Spent-stamp rule](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-work/src/store.rs:41)

### (b) DOES NOT HOLD

The proposed `move_in` check covers direct moves from the board, palette, and board rules. The launch claim check is correctly placed before startup. Two other paths still need coverage. [Move and rule dispatch](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-work/src/store.rs:3234) · [Launch claim](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-work/src/store.rs:1786)

- **P2 — Send back bypasses the guard.** Finish `T012`, launch dependent `T014`, and put it in Review with its Thread still live. Reopen `T012`, then Send back `T014`. `decide_verdict` writes `in_progress` directly and the host sends the note to the live Thread. Check the dependency before recording the verdict or sending the note. [Verdict transition](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-work/src/store.rs:2549) · [Note delivery](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/work.rs:1588)
- **P2 — The launch claim and status write see different state.** Let `T014` claim a launch while `T012` is done. Reopen `T012` after the claim commits and before startup finishes. `finish_task_launch` still writes `T014` into `in_progress`. A final check alone would leave an agent already started. The claim needs to reserve the dependency condition through startup, or launch needs a different transition protocol. [Claim commit](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-work/src/store.rs:1859) · [Final status write](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-work/src/store.rs:1889)
- **P2 — Deletion clears an unfinished prerequisite.** Import `T012` and `T014 (depends on T012)`, delete unfinished `T012` from the board, then move `T014`. The proposed check allows it even though the declared dependency remains and re-import can restore its Task. Distinguish an unresolved dependency from a completed one. [Dependency rule](/Users/quintinbotes/Projects/tervin-w4-001/specs/001-factory-pipeline/review-gate.md:117)

## B. IPC

### (c) DOES NOT HOLD

The `speckit:` ID can be supplied to IPC. The board lookup and project filter prevent the listed Spec writers from acting on it. Current adoption mints `spec_` IDs. The migration leaves older frontmatter-derived IDs unscoped, so those rows also fail the project filter. An explicit refusal of the reserved prefix would make that boundary independent of ID history. [Spec adoption](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/work.rs:2162) · [Scoped lookup](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/work.rs:2313) · [Legacy scope](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-work/src/store.rs:208)

- **P2 — The read checks and the read use separate path lookups.** After `symlink_metadata` accepts a regular `spec.md`, replace it with a symlink before `read_to_string` opens it. The read follows the link. Alternatively, grow the file beyond 256 KiB after the metadata check. The read continues to EOF. The ancestor checks have the same gap. Open each component relative to a held directory with no symlink following, then check and cap the read on the opened file. The parser’s source-scan test does not cover the host route. [Snapshot reader](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/work.rs:1996) · [Parser source-scan test](/Users/quintinbotes/Projects/tervin-w4-001/crates/block-engine/src/workspace_dir.rs:2222)

### (d) DOES NOT HOLD

The `Immediate` transaction makes Task and link insertion all-or-nothing and serializes retries for the same key. B2 and B3 should capture the host root once, compare it with the key attached to the displayed feature, and use that captured root throughout. [Import and save plan](/Users/quintinbotes/Projects/tervin-w4-001/specs/001-factory-pipeline/review-gate.md:160)

- **P2 — One directory can yield two import keys.** On a case-insensitive volume, import `001-Factory` and call import again for `001-factory`. Both names pass validation and open the same directory. The database sees distinct `feature` strings and creates a second set of Tasks. Use the actual directory entry’s spelling as the identity, or reject aliases. [Unique key](/Users/quintinbotes/Projects/tervin-w4-001/specs/001-factory-pipeline/review-gate.md:26)
- **P1 — A fresh digest can still authorize the wrong tick.** Import and finish `T001 Write docs`. Change the line to `T001 Review invoices`, reopen the feature, and save with the newly displayed digest. The old Task still joins by T-id and marks the new work complete. Duplicate `T001` lines have the same ambiguity. Require a unique match to the imported line before changing the checkbox byte. [Imported line and save rules](/Users/quintinbotes/Projects/tervin-w4-001/specs/001-factory-pipeline/review-gate.md:169)
- **P1 — A later edit can be lost.** Open `tasks.md` and press Save. After its digest passes, have an editor save a changed paragraph before `renameat`. `replace_beside` replaces the editor’s version with the earlier snapshot plus the tick. Its destination check only determines whether a name existed. Atomic rename prevents a partial write and provides no compare-and-replace guarantee. [Replacement code](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/commands.rs:7640)
- **P1 — The held directory can move outside the write bound.** Move the feature directory outside the project after the first `inside` check and before rename. The rename replaces `tasks.md` in the moved directory. The second check can then unlink the replacement, leaving the original lost. Even the exact-directory identity check samples the directory’s location at two moments. [Rename and cleanup](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/commands.rs:7656) · [Directory identity check](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/commands.rs:10643)

### (e) DOES NOT HOLD

B4’s single transaction is sound. The draft and its `expected_root` need to come from the same view. B5’s regex makes the feature a single path component, but does not establish where that component resolves at launch. [B4 and B5](/Users/quintinbotes/Projects/tervin-w4-001/specs/001-factory-pipeline/review-gate.md:197)

- **P2 — The current UI root and the proposed comparison key can differ.** Open `/work/alias`, a symlink to `/work/repo`, then file a Task. The existing environment reply carries `/work/alias`, whereas `project_key` yields `/work/repo`. Passing the existing UI value as `expected_root` rejects a press with no project switch. Return the canonical key with the view and bind it to the draft. [Environment reply](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/commands.rs:6325) · [Project key](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/work.rs:2028)
- **P2 — B5 validates the spelling in the source checkout, then uses it in a different checkout.** Import `001-demo` from a real directory. Launch from a base commit whose `specs/001-demo` is a symlink to a directory outside the project. The stored name passes again and the child receives the selector. Spec-kit joins the relative value to its repo root and returns paths through it. The no-persist flag only suppresses the `feature.json` write. Validate against the actual launch checkout and the root the consumer uses before setting the variables. [Launch checkout and environment](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/work.rs:4592) · [Spec-kit path resolution](/Users/quintinbotes/Projects/tervin-w4-001/.specify/scripts/bash/common.sh:187)

## C. Gate runner

### (f) DOES NOT HOLD

The manual start and Settings-only argv source hold as described. Attributing a tool’s output to the tool is also correct. The execution and evidence checks have gaps. [Runner design](/Users/quintinbotes/Projects/tervin-w4-001/specs/001-factory-pipeline/review-gate.md:215)

- **P2 — Classification does not apply Rules policy.** Save a Deny rule for `ls` and configure `ls` as a gate. `classify_in` still returns the benign risk assessment. The trigger path separately calls `RulesEngine::evaluate`, which applies Deny and RequireApproval rules. The gate needs a policy decision over the exact executable, argv, and execution context. [Classifier](/Users/quintinbotes/Projects/tervin-w4-001/crates/rules-engine/src/classify.rs:1684) · [Trigger evaluation](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/commands.rs:2600) · [Policy precedence](/Users/quintinbotes/Projects/tervin-w4-001/crates/rules-engine/src/policy.rs:609)
- **P2 — Tool lookup can start a process before Rules.** With a cold login-PATH cache and `$SHELL` set, the first `locate` starts an interactive login shell and sources its startup files even for a gate that policy would deny. The repository already has a lookup that uses inherited or cached PATH without starting the shell. [Lookup](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-core/src/binaries.rs:232) · [Lookup without a probe](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-core/src/binaries.rs:281)
- **P2 — Window-local liveness permits concurrent work.** Launch a Task in window A and run its gates from window B while the Thread is still changing the checkout. B sees the shared Task and its worktree, but its own live registry is empty. The gate can run against changing files. Use a shared execution claim or positive evidence that the Thread and any container have stopped. [Live registry check](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/work.rs:1247) · [Container cleanup evidence](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/containers.rs:49)
- **P2 — The output cap can change the result.** A gate that writes several MiB to stdout and then exits 0 can block if the runner stops reading after 64 KiB, or receive a broken pipe if the reader closes. Bound retained bytes and keep draining both streams through completion or timeout. [Process and output limits](/Users/quintinbotes/Projects/tervin-w4-001/specs/001-factory-pipeline/review-gate.md:232)
- **P1 — The evidence can overstate what ran.** A configured wrapper can print `Tests: 1 passed` and exit 0 without running a test. `extract` produces a `TestSummary`, so the proposed card calls the tests “observed.” Tervin observed the output and exit status. Likewise, a dirty checkout and a clean checkout can share HEAD while running different code. HEAD can be displayed as the commit at start, but cannot serve as the tested diff hash. [Summary parser](/Users/quintinbotes/Projects/tervin-w4-001/crates/block-engine/src/parse.rs:435) · [Stored hash and result](/Users/quintinbotes/Projects/tervin-w4-001/specs/001-factory-pipeline/review-gate.md:69)

## D. Ledger

### (g) DOES NOT HOLD

`Actor::Human` is correct for the Run initiated by the person’s press. `Actor::External` represents a caller outside Tervin that supplies its own identity. The tool’s output belongs on the gate result. The proposed header correction and keeping the verdict outside the seal are sound. [Actor definitions](/Users/quintinbotes/Projects/tervin-w4-001/crates/block-engine/src/run.rs:49) · [Ledger header](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/ledger.rs:9)

- **P1 — The classifier cannot substantiate an `EnforcedAllow` Run.** Classify `ls` before and after adding an explicit Allow or Deny rule for it. The risk assessment is identical and supplies `enforceable: true` even for the benign case. That bit describes the ability to enforce. It supplies no evidence that Rules decided to let this invocation through. Derive the arm from the policy decision actually applied to the spawned invocation. [Risk assessment](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-core/src/risk.rs:95) · [Gate semantics](/Users/quintinbotes/Projects/tervin-w4-001/crates/block-engine/src/run.rs:127)
- **P2 — A real refusal disappears from the Ledger.** With policy enforcement in place, configure a gate that matches an explicit Deny rule and press Run. Tervin holds and refuses the command, but D drops the Run because no process started. The Ledger already supports `EnforcedDeny` with `Outcome::Refused` for this event. A missing binary or spawn error supplies a different fact. [Proposed append condition](/Users/quintinbotes/Projects/tervin-w4-001/specs/001-factory-pipeline/review-gate.md:244) · [Refused outcome](/Users/quintinbotes/Projects/tervin-w4-001/crates/block-engine/src/run.rs:192)

| Section | Verdict |
|---|---|
| A | **NO-GO** |
| B | **NO-GO** |
| C | **NO-GO** |
| D | **NO-GO** |
| **Overall** | **NO-GO** |
