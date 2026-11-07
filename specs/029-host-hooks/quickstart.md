# Quickstart: validating 029 host hooks

Run from the repository root. Contracts: [claude-settings](contracts/claude-settings.md), [hook-socket](contracts/hook-socket.md), [hook-replies](contracts/hook-replies.md). Entities: [data-model](data-model.md).

## Prerequisites

- `pnpm install --frozen-lockfile`
- For live checks: `claude --version` reports 2.1.295 or later (2.1.317 was used for the spec); `codex` 0.163.0 for US5 once spec 027 has landed.
- A process that did not inherit a login shell may not see `claude` (CLAUDE.md, "Three answers"); run live tests from a login shell.

## 1. Offline suites (every story)

```sh
cargo test -p agent-runtime --no-fail-fast -- hooks
cargo test -p agent-runtime --no-fail-fast -- normalize
cargo test -p terminal-core --no-fail-fast
cargo test --workspace --no-fail-fast
pnpm exec vitest run --maxWorkers=4
pnpm lint && pnpm typecheck && cargo fmt --check && cargo clippy
```

Expected: the new tests named in `tasks.md` pass; `every_capability_a_runtime_declares_absent_says_why` passes unchanged (SC-003).

## 2. US1: an unreachable Tervin denies (SC-001)

```sh
TERVIN_LIVE_CLAUDE=1 cargo test -p agent-runtime -- an_unreachable_tervin_denies_the_call_on_this_runtime
```

Expected: the file the agent was asked to `touch` does not exist; the tool result carries "This tool call was NOT checked against Tervin Rules". With `claude` absent the test returns early and says why.

## 3. SC-002 wording sweep

```sh
grep -rn "fails open" crates/agent-runtime/src/claude docs/AGENTS.md ui/src
```

Expected: only the version-gated sentence. Also check the 3.5-second wording the grep does not catch:

```sh
grep -rn "3.5 seconds\|three and a half" crates/agent-runtime/src ui/src docs/AGENTS.md crates/tervin-work/src
```

Expected: matches only in the below-2.1.295 sentence (plan Q3) or none.

## 4. US2: every event fires once (SC-003)

```sh
TERVIN_LIVE_CLAUDE=1 cargo test -p agent-runtime -- a_subagent_is_announced_by_its_hook_before_its_first_progress
```

Expected: `subagent.progress` from `SubagentStart` precedes any `task_started`; one subagent, one finish.

## 5. US3: defer (live)

```sh
TERVIN_LIVE_CLAUDE=1 cargo test -p agent-runtime -- a_deferred_call_runs_only_after_a_person_answered
```

Expected: `stop_reason` is `tool_deferred`; `deferred_tool_use.id` equals the re-fired `tool_use_id`; the side effect exists only after the answer.

## 6. US7: OSC in a real PTY (SC-006)

```sh
cargo test -p terminal-core -- three_notification_sequences_yield_two_notifications_and_one_progress
```

Expected: two `Notification` signals and one `Progress`; `pane://notification` is the only route (no system banner, `crates/tervin-app/src/commands.rs:1326-1342`).

## 7. In the app

`pnpm app`, start a Claude Thread, open the Thread panel: the hook list names eight events; each reads "registered, not consulted yet" until it fires, then "fired". Hold an approval and leave it: the Needs-your-answer word reads "holds about 58s, then denied" on 2.1.295 or later.

Not covered here: US2 AS5 (worktrees, blocked on plan Q1), US4's Ledger row (blocked on plan Q2), US5 and US6 (need specs 027 and 003).
