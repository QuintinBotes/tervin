# Spec 018 review gate (T003)

One independent read-only design and correctness review of the built diff, as brief-common asks (owner, 2026-12-10). Run with `codex exec -m gpt-6.3-astra --sandbox read-only --ephemeral -c model_reasoning_effort=high`, at `bf80166b`. The Grill (b) is not built on this branch, so the brief left it out. Findings and what was done with each are in `review-round1.md`.

## The brief, as sent

You are reviewing a built change in the Tervin repository at <worktree> (branch feat-orbit-018). This is a design and correctness review. You are read-only: do not edit, do not build, do not run cargo or pnpm. Use `git diff origin/v3-p4-models..HEAD` and read files.

The change implements spec 018 (Orbit): Tervin drives the external `orbit` CLI for a Task. Read specs/018-orbit/spec.md, plan.md and tasks.md (T003 lists the review scope) first. The code: crates/tervin-app/src/orbit.rs (new), crates/tervin-app/src/work.rs (orbit_* tauri commands, Trace.reported, decide_verdict with orbit_override), crates/tervin-app/src/lib.rs (registration, start-up reconcile), crates/tervin-app/src/commands.rs (DiffMode::Range uses), crates/git-service/src/{model,lib}.rs (DiffMode::Range), crates/tervin-work/src/model.rs (MoveActor::External), crates/tervin-app/src/ledger.rs, SECURITY.md, crates/tervin-app/tests/nothing_leaves_this_machine.rs, ui/src/lib/api.ts. Tests: crates/tervin-app/tests/orbit_run.rs (fake orbit script).

Check these, each against the code:
(a) The new IPC commands (orbit_doctor, orbit_init, orbit_preview, orbit_launch, orbit_resume, orbit_refresh, orbit_runs, orbit_report, orbit_verify) and the new `orbit_override` argument on task_verdict and gate_answer: does each spawn `orbit` only on a person's press, with arguments a caller cannot turn into options (run ids, modes, paths), and with `doctor --probe` never passed?
(c) The new writer of sealed ledger rows through Store::append_run: actor External{tool:"orbit"}, gate from Rules (`permit`), the exit-code-to-Outcome table, Unobserved when Tervin exits first (reconcile at start-up), the captured NDJSON path in intent outside the seal. Can a row be written twice, lost, or written with a wrong outcome?
(d) Trace.reported and how read_run_trace_in reads the captured file: path confinement (CheckedDir), size bound, only External orbit rows.
(e) MoveActor::External{tool} in the existing actor_kind/actor_name columns, and what an older reader gets.
(f) Spawning orbit sends the goal and the repository to Claude and possibly Codex: is that stated in nothing_leaves_this_machine.rs and SECURITY.md truthfully, and is the consent sheet honest about it?
(g) Consent bound to the SHA-256 of .orbit/config.yaml, re-checked immediately before the spawn: is there a window, or a path where the sheet's line and the spawned argv differ?
(h) DiffMode::Range in git-service and its users: can a value reach git as an option or a non-object, and do writers (apply hunks, deletions) refuse it?
(i) Task.branch written from Orbit's report revision.branch: validated as a safe branch name?
(j) Approve refused on the last `orbit verify` FAIL/INCOMPLETE until a non-blank override reason is given, recorded in the verdict note (owner decision T032). Is the record read the right one (latest for the task)? Can a damaged record silently allow or block Approve?
Also: concurrency of the static LIVE/THREADS/WRITER state, child processes left running or zombies, and any panic path in non-test code.

Report findings as P1 (security or data loss), P2 (wrong behaviour a person would hit), P3 (minor). Every P1/P2 must name the file and line and a concrete input or sequence that triggers it; without one, mark it P3. Say for each whether it was introduced by this change or pre-existing. End with a one-line verdict.
