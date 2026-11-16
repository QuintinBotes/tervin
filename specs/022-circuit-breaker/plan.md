# Implementation Plan: Circuit Breaker composed with Tervin Rules

**Branch**: `022-circuit-breaker` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/022-circuit-breaker/spec.md`, checked against the tree at `2336885` (`plans-018-022`).

## Summary

Tervin's one arbiter, `TervinArbiter::decide` in `crates/tervin-app/src/state.rs`, asks `cb check`
before `RulesEngine::evaluate_with` whenever a circuit-breaker session file is reachable from the
Thread's cwd. A refusal from `cb` is a Tervin deny with no sheet, written to the audit table with
`circuit-breaker` as actor and authority and to the Ledger as `Gate::EnforcedDeny`; a permit leaves
Rules to decide exactly as today; anything else fails closed (US1, US4). The arbiter's existing
`ActionKind` is the one mapping from a host's tool name to the `--tool` cb understands (US2). The
session's phase, its record and its staleness are read through `cb status --json` and `cb
check-stop` and drawn only in the slots the spec names, each row tagged with who wrote it; the three
person-only verbs run from a click in Review and append a Ledger row (US3). The new code is one
module, `crates/tervin-app/src/circuit_breaker.rs`, holding the spawn, the bound and the argv.

**The tool is not on this machine.** `~/Projects/circuit-breaker` (the spec's input, `97f63ab`)
does not exist, `cb` is not on `PATH`, no Claude plugin cache under
`~/.claude-work/plugins/cache/` holds it, `~/.codex/plugins/cache/` holds no circuit-breaker plugin
and `~/.codex/config.toml` names none. Every exit code, flag, JSON field, file path and the evals
figure the spec quotes is therefore unchecked here, and every task that depends on one is
`[BLOCKED: circuit-breaker not available to check]`. The owner question in T002 is where the tool
lives now. What stands without the tool is the fixture scaffold (T001), the review gate (T003), the
test of Tervin's own bound (T011) and the guard that keeps the person-only verbs off `ctl` and the
MCP server (T024).

Protected, each covered by one `review-gate.md` (T003): the arbiter consulting `cb` before Rules and
its fail-closed answers; the audit rows' `circuit-breaker` actor and authority; the `ActionKind`
arms; a built-in Rules policy for writes under cb's state directory (FR-007, a rules-engine policy
change); three new IPC commands and one reshape (`AgentsDiscovery`); and a new `append_run` call
site for the person-only verbs. No new outbound network call: `cb` is a local subprocess.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for Review, Agents, History and
Settings.

**Primary Dependencies**: none new. `cb` is an outside process, found with
`tervin_core::binaries::locate` and named with `spawn_name`, per `docs/EXTENSIBILITY.md` (outside
tools come in as processes, files or protocols; nothing of theirs runs in Tervin's process).

**Storage**: none. Tervin reads cb's state only through `cb status --json` and never parses
`state.json`; no SQLite schema changes; the Ledger gains rows through the existing `append_run`, so
the seal is unchanged.

**Testing**: unit tests in `crates/tervin-app/src/state.rs`'s test module (the arbiter is tested
there with a closure for its ground); a new `crates/tervin-app/tests/circuit_breaker_contract.rs`
running the real `cb` in a temporary git repository, returning early and naming `cb` when it is
absent; `TERVIN_LIVE_CLAUDE=1` for the one test that drives a real Claude Thread; `pnpm exec vitest
run --maxWorkers=4` for the surfaces.

**Constraints**: deny wins on both sides and neither may allow; `cb` is consulted inside the hook's
budget (`HOOK_TIMEOUT_SECS = 5`, `HOLD_BUDGET` 3.5 s, `HELD_HOOK_TIMEOUT_SECS = 60` on a runtime that
fails closed, all in `crates/agent-runtime/src/claude/hooks.rs`); no session file means `cb` is not
spawned; a cb record row is never drawn as Tervin's own; no `ctl` verb or MCP tool reaches
`acknowledge`, `interrupt` or `end`.

**Scale/Scope**: one new module, edits to `state.rs`, `commands.rs`, `lib.rs`, `ledger.rs` and
`crates/rules-engine/src/policy.rs`, four surfaces, two documents.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | Every unchecked cb contract is a blocked task, not a guess; a cb deny is attributed to cb in the audit row and the reason prefix; record rows say `reported by the agent` unless a Block matches; `· observed` where the host never asks. |
| II Real-thing testing | Pass, blocked | The real `cb` in a real git repository and a real Claude Thread; none of it can run until the tool is reachable (T002). |
| III Consent | Pass | The person-only verbs run from a click and are absent from `ctl` and the MCP server; nothing leaves the machine. |
| IV Gate integrity | Pass with required review | Arbiter, audit, rules-engine policy, IPC and a Ledger call site: T003 before every `[REVIEW]` task. Claude's hook still answers only `deny` or `defer`. |
| VII One list | Pass | The arbiter's `ActionKind` match is the one tool-name table; cb's argv is derived from it, not from a second table. |
| VIII Smallest change | Pass | `DecisionAuthority` is not extended; `record_refusal`, `append_audit`, `BlockFilter` and `locate` are reused as they are. |

## Spec claims checked against the tree

Verified by symbol at `2336885`: `PermissionArbiter`, `ArbiterRequest { thread_id, runtime_id,
tool_name, input, cwd, wait, answering }` (`crates/agent-runtime/src/runtime.rs`); `TervinArbiter`
and its `decide` (`state.rs`), which renders the action with `shell_command`, picks `ActionKind`,
calls `evaluate_with`, writes a `requested` audit row and on `Decision::Deny` a `decided denied` row
and `record_refusal(.., Gate::EnforcedDeny)`; `ActionKind { Command, FileWrite, FileDelete, ToolCall,
NetworkRequest }` (`crates/rules-engine/src/policy.rs`); `Store::append_audit(thread_id, actor,
action, phase, decision, authority, scope, risk_json, detail)` with free-text `actor` and
`authority`; `Actor { Human, Agent, Trigger, External }` and `Gate`'s five arms
(`crates/block-engine/src/run.rs`); `BlockFilter` with `thread_id`, `command_contains`, `since`,
`until` (`crates/block-engine/src/query.rs`); `DecisionAuthority { Tervin, ProviderNative,
TervinPolicy }`; `binaries::locate`, `Located`, `spawn_name`; the Claude hook's `matcher: "*"` and
deny-or-defer answers; `config_watch.rs`; `AgentsDiscovery { discovered, import_candidates }` from
`agents_discovery` (`crates/tervin-app/src/commands.rs`), drawn under "Discovered runtimes" in
`ui/src/surfaces/settings/agents.tsx`.

**Circuit-breaker itself: not read.** No version and no commit could be checked (see Summary). The
spec's quotes are from 0.2.0 at `97f63ab` on 2026-11-03 and are carried here as the spec's, not as
observations.

### Already built

- **Nothing of this spec.** No `circuit_breaker.rs`, no `cb` consult, no phase clause, no Review
  panel, no discovery row; `grep -ri circuit` over `crates/` and `ui/src/` finds nothing.
- **What it composes with is built**: the arbiter, the audit table, `record_refusal`, the Claude
  hook (deny or defer only), the Codex app-server gate (`crates/agent-runtime/src/codex/app_server.rs`,
  asking the arbiter with `tool_name: "shell"`), `BlockFilter`, `locate`.

### Where the spec is wrong or stale

1. **The tool is gone from where the spec read it.** `~/Projects/circuit-breaker` does not exist;
   "Codex has the plugin installed and enabled at 0.2.0" is no longer true of `~/.codex` (no plugin
   in its cache, no entry in `config.toml`). `codex plugin list --json` was not run (refused by the
   permission layer). Owner question T002.
2. **`shell` is already in `SHELL_TOOLS`** (`state.rs`, `["Bash", "execute", "shell"]`), added for
   the Codex app-server. FR-003's first half is done.
3. **`apply_patch` never reaches the arbiter.** The app-server adapter's `declined_unread` declines
   every `item/fileChange/requestApproval` before the arbiter is asked ("Tervin declines file
   changes Codex asks about"), so there is no `fileChange` for cb to see; US2's first scenario
   ("Codex in OBSERVE, a `fileChange` arrives, cb sees `Edit`") cannot happen. A command request whose
   `command` is not a string is also declined there, so the argv-array join is for Muse only.
4. **`codex exec` is no longer the only Codex path**: app-server Threads ask through the arbiter and
   declare `native_permission_bridge` per `gate_capabilities`; SC-001's Codex half applies to commands
   today and not to file changes (3).
5. **`ArbiterRequest` gained `answering`** (`tervin_core::Answering`), and `evaluate_with` honours
   `HumanOnce`. A cb deny is a deny under either, so nothing changes, but the review records it.
6. **The 2 s bound sits inside a 3.5 s hold, not a 5 s one.** `HOLD_BUDGET` is `HOOK_TIMEOUT_SECS`
   minus 1.5 s, and a runtime that fails closed has `HELD_HOOK_TIMEOUT_SECS = 60`. Whether the cb
   consult's time is subtracted from `wait` is a review question (T003).
7. **`ActionKind::FileDelete` exists** and the arbiter never picks it; the spec's mapping omits it.
   This plan leaves it as it is.
8. **`config_watch.rs` polls three fixed files by mtime** (it says why a kernel watch is not used);
   it is not a watcher a per-worktree `state.json` can join without a new loop. T019 polls on the same
   argument rather than adding FSEvents.
9. **Line numbers drifted** throughout (`TervinArbiter` at `state.rs:2498`, not `:2529`;
   `SHELL_TOOLS` at `:2324`, not `:2294`). Symbols are used here.
10. **`ledger.rs`'s "Two moments, and no others"** is already contradicted by `work.rs` (Task launch)
    and `mcp_server.rs` (`tervin mcp`); US3's verbs add a fourth. T021 rewrites the module doc in the
    same commit.
11. **Under spec 048** the slots move: Runs and the Ledger are views in History (048 T022), Settings is
    one page with Advanced (048 T091), Review is a primary surface (phase 5), Agents is redrawn in
    phase 4 (T063).

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| Phase clause on Agents rows and the Thread inspector's `Doing` | Agents (048 T063) | 4 |
| Verdict note, "Circuit breaker" panel, three verbs | Review (048 phase 5) | 5 |
| cb log rows under a Run's trace | History, Runs (048 T022, T080) | 6 |
| cb deny's sub on a Refused row | History, Decisions (048 T080) | 6 |
| `circuit-breaker (cb)` discovery row and the evals sentence | Settings, Advanced (048 T091) | 6 |

## Open questions

- **Q1 (new)** Where does circuit-breaker live now, and at which version? Default: nothing that names
  cb's contract is built; when the owner points at it, T004 re-reads the contract and corrects the
  spec. T002.
- **Q2 (spec decision 1)** The phase as the first clause of the `Doing` text, or a row of its own?
  Default: the clause. T027.
- **Q3 (spec decision 2)** The Review panel is composed from `Rows` with no design behind it.
  Default: composed, listed in 048's `seen.md`. T028.

## Project Structure

### Documentation (this feature)

```text
specs/022-circuit-breaker/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T003
└── tasks.md
```

### Source Code (repository root)

```text
crates/tervin-app/src/circuit_breaker.rs   # NEW: locate, spawn with the bound, argv from ActionKind, status, check-stop, verbs
crates/tervin-app/src/state.rs             # TervinArbiter::decide consults cb before evaluate_with
crates/tervin-app/src/{commands,lib,ledger}.rs   # three commands, AgentsDiscovery.cb, the verbs' Ledger rows
crates/rules-engine/src/policy.rs          # FR-007: writes under cb's state directory ask
crates/tervin-app/tests/{circuit_breaker_contract,circuit_breaker_live}.rs
ui/src/surfaces/{review,agents,history,settings}/, ui/src/lib/{api,strings}.ts
docs/ARCHITECTURE.md, docs/AGENTS.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| 18 of 33 tasks blocked on the tool, 4 on other specs (003, 013, 027, 029) | Its contract could not be read on this machine | Building against the spec's quotes would be building against an unchecked contract, which the honesty rule and the brief forbid |
| A new module rather than inline in `state.rs` | The arbiter is already the longest function in the file, and the spawn, bound and argv are tested without it | Inline would put a process spawn inside the policy match |
