# Quickstart: validating Arena

Each scenario names the test that proves it. Contracts are in [contracts/ipc.md](contracts/ipc.md)
and [contracts/surfaces.md](contracts/surfaces.md); tables in [data-model.md](data-model.md).

## Prerequisites

- `pnpm install --frozen-lockfile`
- `git` and `python3` on PATH (the ACP peers are Python scripts over a real pipe, as in
  `crates/tervin-app/tests/task_launch.rs:189-205`; tests return early without them)

## 1. Three lanes from one base (US1, SC-001)

```sh
cargo test -p tervin-app --test arena_launch --no-fail-fast
```

Expect: three worktrees on `task/<key>-a|b|c` at one `base_sha`; three sealed Runs with the Task id
and equal `sha256(intent.prompt)`; three `arena_lanes` rows with distinct ports; `tasks.port` null;
Task `in_progress` with one transition row; a lane-B `NotInstalled` preview starts nothing; one
lane refused at start leaves a `failed` row and two running lanes. The open-Plan-gate case runs
only once spec 012 has landed.

## 2. The card shows every lane (US2)

```sh
pnpm exec vitest run --maxWorkers=4 ui/src/lib/arena.test.ts ui/src/surfaces/board
```

Expect: "$0.41", "tokens only, 3,902 tok", "not reported"; "not observed running in this window"
for an unseen lane; card pill "running" then "waiting on you"; "Ports 49152, 49153, 49154".

## 3. Pick and verdict (US3, SC-002, SC-004)

```sh
cargo test -p tervin-app --test arena_verdict --no-fail-fast
cargo test -p tervin-app --test task_verdict --no-fail-fast   # unchanged single-Task verdicts
```

Expect: `arena_unpicked` before a pick; a person's pick on the arena row, made in Review; A and C
stopped before the verdict, their worktrees existing when the verdict row is written and gone after
Approve, branches still listed; Approve merges lane B's tip as one commit on `main`; a dirty loser
kept with git's words in its `note`. The judge is deferred (plan.md D2).

Check SC-004 by diff: `git diff <base> -- crates/tervin-app/src/work.rs` shows no hunk inside
`give_verdict`, `squash_for_verdict` or `cleanup_approved`.

## 4. Trace and graph (US4)

```sh
cargo test -p tervin-app --test run_trace --no-fail-fast
pnpm exec vitest run --maxWorkers=4 ui/src/surfaces/terminal/usefleet.test.ts
```

Expect: a lane Run's Markdown contains "Arena lane B of 3."; the fleet cluster assertion runs once
spec 010's Trace view has landed.

## 5. Whole-repository gates (SC-005)

```sh
cargo test --workspace --no-fail-fast
pnpm exec vitest run --maxWorkers=4
pnpm lint
pnpm typecheck
cargo fmt --check && cargo clippy
```

`ipc.registered.test.ts`, `docs-consistency.test.ts` (schema sentence) and `board.dom.test.tsx`
are named in the commits that bind each pair.

## Manual check in the real window

`pnpm app`, open a Task in Ready for agent, card menu, Start arena run, Candidates 3, pick three
profiles, read the one prompt, Launch. The card shows three lane rows. This is a manual check and
is reported as such, never as a verification.
