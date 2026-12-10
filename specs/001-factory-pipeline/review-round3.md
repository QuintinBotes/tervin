# Review round 3: spec 001 review gate, revision 3 (the last round)

- **When**: 2026-11-19, about 12:02 to 12:20 (Europe/Amsterdam).
- **Commit**: `1cb39b43` (review gate revision 3 and round 2's record); the ledger header commit `735f9b1d` landed during the run and is what (f) read.
- **Command**: `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-19-001-review-brief.txt`, from the worktree root.
- **Brief**: `docs/superpowers/plans/2026-11-19-001-review-brief.txt` as committed with this record (reworded once; see below).
- **A first run did not answer.** The same command with the brief as of `1cb39b43` ended after about 125,000 tokens with OpenAI's response "This content was flagged for possible cybersecurity risk. If this seems wrong, try rephrasing your request." twice and no verdict. It is not counted as a round. The brief was reworded (an opening sentence describing the review as one of how the application reads project files and records work on its own board, and question (c) asked as whether reads stay inside the project directory rather than whether they can follow a link) and run again; this is that run's answer.
- **Verdict**: NO-GO on A, B and D. This was the last round: A and B are taken out of the build, and D's two findings, both about words in the header that had landed after round 2's GO, are resolved by narrowing those words to what the code does. See `review-gate.md`, "Round 3 findings and resolutions".

Everything below the rule is Codex's answer verbatim (everything after the last `tokens used` line).

---
110,302
### (a) A — DOES NOT HOLD

**P2 — The lazy table creation leaves a spent schema stamp unrepaired.** Open a version-5 board in a pre-012 routing build that stamps it 6. Open that board in revision 3 at version 6, import a feature, then save a board rule. Import creates `speckit_tasks`, but `migrate` skips the schema batch and the rule save fails because `board_rules` is missing. An in-memory check reproduced this state. The normal upgrade from version 5 runs the batch and preserves the existing `roles.tools` fallbacks. [Migration](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-work/src/store.rs:702) · [Rule save](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-work/src/store.rs:2385)

### (b) A — DOES NOT HOLD

The start paths hold for a build carrying the guard. Live Send back continues the same Thread, stopped Send back requires a later launch claim, and `finish_task_launch` records a startup already authorized by its claim. A deleted prerequisite with a stored edge correctly blocks a start. [Move](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-work/src/store.rs:3234) · [Launch claim](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-work/src/store.rs:1786) · [Verdict](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-work/src/store.rs:2549)

**P2 — A file tick can override an unfinished board Task.** Import unticked `T012` and leave it Ready for agent. Tick `T012` in `tasks.md`, add `T014 (depends on T012)`, then import again. The tick suppresses the stored edge, so `T014` can launch while `T012` is still unfinished on the same board. [Dependency rule](/Users/quintinbotes/Projects/tervin-w4-001/specs/001-factory-pipeline/review-gate.md:103) · [Tick handling](/Users/quintinbotes/Projects/tervin-w4-001/specs/001-factory-pipeline/review-gate.md:189)

### (c) B1 — DOES NOT HOLD

The reserved prefix closes the Spec writers, and a successful bounded read returns at most 256 KiB. The reader consumes at most one extra byte to detect growth. [IPC registration](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/lib.rs:1236) · [Bounded read](/Users/quintinbotes/Projects/tervin-w4-001/crates/block-engine/src/workspace_dir.rs:1067)

- **P2 — Listing by name advertises an unreadable Spec.** Put a symlink named `spec.md` in a real `specs/001-demo` directory. Open the Specs list, then select that row. The names-only listing counts `spec.md` as present, and the reader refuses it. [Listing design](/Users/quintinbotes/Projects/tervin-w4-001/specs/001-factory-pipeline/review-gate.md:161)
- **P2 — A held handle preserves directory identity across a move, but the directory’s contents can change.** Open a feature while its directory is being moved out of the project. If the walker already holds the feature directory and `spec.md` is replaced in its new location before the file open, the reader can return the replacement. The file is opened from the moved directory, where it can be a regular file that was never beneath the project root. [Relocation claim](/Users/quintinbotes/Projects/tervin-w4-001/specs/001-factory-pipeline/review-gate.md:167) · [Walker](/Users/quintinbotes/Projects/tervin-w4-001/crates/block-engine/src/workspace_dir.rs:1016)

### (d) B2 — DOES NOT HOLD

The immediate transaction makes Task and link insertion atomic and serializes retries for an unchanged key.

- **P2 — A rename into a previously imported name can reuse its old cards.** Import `001-a` and `002-b`, each with a different `T001`. Remove `002-b` from disk and leave its card on the board. Rename `001-a` to `002-b` and import. The import skips `T001` as already linked and the Specs row shows the former `002-b` card with a line conflict. The promised filing under the new name depends on that name having no existing link. [Identity and replay rules](/Users/quintinbotes/Projects/tervin-w4-001/specs/001-factory-pipeline/review-gate.md:183)
- **P1 — The admitted path can supply another project’s work.** List project A and press Import. After admission, replace an ancestor of A’s canonical path with a symlink to a folder containing project B at the same relative location. The walker opens the absolute root path in one call, where `O_NOFOLLOW` covers only the final component. Import can file B’s lines under A’s board key. [Admission](/Users/quintinbotes/Projects/tervin-w4-001/specs/001-factory-pipeline/review-gate.md:121) · [Root open](/Users/quintinbotes/Projects/tervin-w4-001/crates/block-engine/src/workspace_dir.rs:1035)

### (e) Root check — HOLDS

In round 2’s sequence, the row carries A’s canonical key and repointing the alias to B **before admission** yields B’s key. The exact comparison refuses the press. [Root check](/Users/quintinbotes/Projects/tervin-w4-001/specs/001-factory-pipeline/review-gate.md:121)

### (f) D — DOES NOT HOLD

The four append categories are right. The replacement header overstates two of them. [Proposed header](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/ledger.rs:17)

- **P2 — MCP attribution is fixed.** Connect an MCP client with its own name, make a successful Ledger tool call, and inspect the Run. Its actor is `External { tool: "mcp" }` regardless of the client name. [MCP append](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/mcp_server.rs:370)
- **P2 — A launch can have no Spec approval.** File a standalone Task, launch it, and inspect its Run. The Run names the Task and has no Spec hash. [Launch cause](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/work.rs:4577)

### (g) Exclusions — HOLDS

The excluded features have no production route. The existing `tick` helper only returns text. The ordinary file editor and profile-supplied environment remain available. [IPC registration](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/lib.rs:1236) · [Parser helper](/Users/quintinbotes/Projects/tervin-w4-001/crates/block-engine/src/speckit.rs:495) · [Launch environment](/Users/quintinbotes/Projects/tervin-w4-001/crates/tervin-app/src/work.rs:4715)

**P3 — The task order still schedules deferred work.** `tasks.md` still puts T012 after T011 and includes the gate runner, launch variables, and `task_file` in its implementation strategy. [Task order](/Users/quintinbotes/Projects/tervin-w4-001/specs/001-factory-pipeline/tasks.md:127)

| Section | Verdict |
|---|---|
| A | **NO-GO** |
| B | **NO-GO** |
| D | **NO-GO** |
| Overall | **NO-GO** |
