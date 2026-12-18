# Review round 2: spec 001 review gate, revision 2

- **When**: 2026-11-19, about 11:25 to 11:33 (Europe/Amsterdam).
- **Commit**: `5aa44243` (review gate revision 2, round 1's record and the round 2 brief).
- **Command**: `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-19-001-review-brief.txt`, from the worktree root.
- **Brief**: `docs/superpowers/plans/2026-11-19-001-review-brief.txt` as of `5aa44243`.
- **Verdict**: NO-GO on A and B, GO on D. Resolutions are in `review-gate.md`, "Round 2 findings and resolutions".

Everything below the rule is Codex's answer verbatim (everything after the last `tokens used` line).

---
177,389
**Overall NO-GO.** The proposed SQL can add the spec-kit table to a board already stamped 6, but it does not resolve the version collision. An older build can also bypass the dependency guard. The IPC design still has gaps in read confinement, project binding, and launch path resolution. The Ledger header can be corrected without changing what gets recorded.

### (a) A — DOES NOT HOLD

The DDL works for fresh boards and the supported upgrade paths through version 5. The batch creates missing `board_rules`, and the two `roles.tools` fallbacks still cover older Role rows. In an in-memory version-6 fixture, the lazy DDL ran twice, preserved the other branch’s table, and cascaded deletion of a Task’s link. [Migration order](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-work/src/store.rs:702) · [Role write fallback](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-work/src/store.rs:2204) · [Role read fallback](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-work/src/store.rs:3725)

- **P2 — A spent stamp can still suppress required schema work.** Let a 002 build from its documented pre-012 base stamp the shared board 6 with `routes`. Open it in 001 at 6. `migrate` skips the batch, and import creates only `speckit_tasks` and its index. `holds_board_rules` still returns false, and `Store::save_board_rule` fails because `board_rules` is missing. The procedure prevents future collisions when followed. A stamp already written needs a repair at a fresh number. [002 schema plan](/Users/quintinbotes/Projects/tervin-w4-001/specs/002-agent-routing/plan.md:28) · [Current-stamp return](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-work/src/store.rs:711) · [Rule write](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-work/src/store.rs:2442)

### (b) A — DOES NOT HOLD

In a build with the guard, the two checks cover the Task start paths. Live Send back returns work to the same Thread. A later launch after stopped Send back needs its own claim. `finish_task_launch` records the startup already authorized by the claim, so reopening a prerequisite after that claim is consistent with the proposed start boundary. Requiring a matching `done` Task in the same project and feature also closes the deletion case. Current board-rule validation rejects `in_progress` as a rule destination. [Verdict paths](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-work/src/store.rs:2549) · [Launch completion](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-work/src/store.rs:1889) · [Rule validation](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-work/src/board_rules.rs:75)

- **P2 — An already-open build can start an imported Task without the guard.** Leave the pre-012 version-5 build at `9ca8a96a^1` running. Open the same project in 001, migrate, and import `T012` and `T014 (depends on T012)`. Refresh the old board and move `T014` into In progress there while `T012` is still Ready for agent. I checked that revision’s move path. It checks the transition and writes the status without rereading the stamp or the dependency. The guard’s claim needs to account for surviving older writers. [Shared database](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-core/src/paths.rs:35) · [Current move path](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-work/src/store.rs:2061)

### (c) B1 — DOES NOT HOLD

The explicit `speckit:` refusal closes the four Spec writer routes. The final file open refuses symlinks and nonregular files. The proposed cap consumes at most 256 KiB plus one detection byte and rejects an oversized result. [Prefix refusal and read design](/Users/quintinbotes/Projects/tervin-w4-001/specs/001-factory-pipeline/review-gate.md:120) · [File open](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/commands.rs:4560)

- **P2 — Discovery can follow a link, and the held directory can move after validation.** Replace `specs` with a symlink between `symlink_metadata` and `read_dir`. Discovery enumerates the link target. Separately, move a real `specs/001-demo` outside the project after the held-path equality check and before `openat`. The descriptor follows the moved directory, and the read proceeds there. Walk discovery from held descriptors and define how the reader handles relocation after its path check. [Discovery design](/Users/quintinbotes/Projects/tervin-w4-001/specs/001-factory-pipeline/review-gate.md:142) · [Check followed by `openat`](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/commands.rs:4576) · [Existing component-by-component reader](/Users/quintinbotes/Projects/tervin-w4-001/crates/block-engine/src/workspace_dir.rs:1009)

### (d) B2 — DOES NOT HOLD

The `Immediate` transaction makes Task and link insertion atomic and serializes replays for the same key. Matching the directory entry byte for byte fixes round 1’s alternate-spelling input while the entry keeps its name. [Import design](/Users/quintinbotes/Projects/tervin-w4-001/specs/001-factory-pipeline/review-gate.md:149)

- **P2 — A case-only rename gives the same directory a second import key.** On a case-insensitive volume, import `001-factory`, rename it to `001-Factory`, then import the newly listed entry. Every T-id gets a second Task because the exact spelling is part of the unique key. If renaming is meant to create a new feature, state that identity rule explicitly. [Unique key](/Users/quintinbotes/Projects/tervin-w4-001/specs/001-factory-pipeline/review-gate.md:26)

### (e) B4, B5, and the shared root check — DOES NOT HOLD

B4’s one transaction is sound. B5’s checkout check catches the round 1 example where the reviewed base contains a symlink at the checked feature path. [B4 and B5 design](/Users/quintinbotes/Projects/tervin-w4-001/specs/001-factory-pipeline/review-gate.md:179)

- **P1 — The root check can authorize a write to another project.** Open `/work/current` pointing at project A and draw A’s board. Repoint the symlink to B before pressing Duplicate. The host and the view can both still hold `/work/current`. Canonicalizing both at submit time gives B, so B4 files A’s draft on B’s board. Bind the draft to the host’s canonical project key when the view is produced, and use the canonical root resolved at admission throughout the command. [Stored project path](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/commands.rs:8299) · [Current view root](/Users/quintinbotes/Projects/tervin-w4-001/ui/src/surfaces/board/useBoard.ts:268) · [Canonical key](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/work.rs:2035)
- **P2 — The launch checkout and spec-kit’s resolution root can differ.** Open `repo/apps/service` as the project, with `.specify/` and `specs/001-demo/` under that member. The runtime starts in `worktree/apps/service`, while B5 checks `worktree/specs/001-demo` and drops the variables if that directory is absent. In a root-level project, a profile that sets `SPECIFY_INIT_DIR` to another initialized checkout produces the opposite failure. B5 accepts the local directory, but spec-kit resolves the injected selector under the other checkout. `SPECIFY_FEATURE_NO_PERSIST` leaves that resolution rule in place. [Launch working directory](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/work.rs:4599) · [Profile environment](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/work.rs:4715) · [Spec-kit root selection](/Users/quintinbotes/Projects/tervin-w4-001/.specify/scripts/bash/common.sh:54) · [Relative selector resolution](/Users/quintinbotes/Projects/tervin-w4-001/.specify/scripts/bash/common.sh:187)

### (f) D — HOLDS

The production append sites cover four events. The replacement text can name them precisely.

- A Block closes. A missing completion mark can leave its outcome `Unobserved`. [Block append](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/ledger.rs:192) · [Missing completion test](/Users/quintinbotes/Projects/tervin-w4-001/crates/block-engine/src/builder.rs:1338)
- The agent arbiter records a Rules denial or a held request that ends unanswered. [Denial](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/state.rs:2704) · [Unanswered request](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/state.rs:2817)
- A supported MCP Ledger tool produces a successful tool result. [MCP dispatch](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/mcp_server.rs:511)
- A claimed Task launch attempt returns success or error. The row describes startup, including failures before runtime startup. [Claim and attempt](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/work.rs:4582) · [Success and error appends](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/work.rs:4771)

### (g) B3, C, and D exclusions — HOLDS

The registered commands and production append sites expose no spec-kit checkbox writer, factory gate runner, or factory gate Run. The parser’s current `tick` helper only returns a string and has no production caller. [IPC registration](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/lib.rs:1235) · [Parser helper](/Users/quintinbotes/Projects/tervin-w4-001/crates/block-engine/src/speckit.rs:490)

- **P3 — Align the wording and task list with the deferral.** The existing general editor still lets a person open `tasks.md` and save a manual edit. Scope the no-write sentence to the spec-kit feature. The task list also still orders T012 after the deferred T011 and lists the gate runner in its build order. [General editor save](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/commands.rs:7306) · [Task order](/Users/quintinbotes/Projects/tervin-w4-001/specs/001-factory-pipeline/tasks.md:127)

No files were edited. Verification covered source inspection and the in-memory SQL check. The proposed host commands are still unbuilt.

| Section | Verdict |
|---|---|
| A | **NO-GO** |
| B | **NO-GO** |
| D | **GO** |
| Overall | **NO-GO** |
