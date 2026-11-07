# Research: 029 host hooks

Phase 0 for `plan.md`. Sources: the tree at `f4d0a10` (working tree on `v3-p4-models`), `docs/research/2026-11-03-factory/host-claude.md` §2-§4, `docs/research/2026-11-03-factory/host-codex.md` §4-§5, `docs/research/2026-11-03-factory/host-muse.md` §1-§4, `docs/research/2026-11-03-factory/agent-plugins.md` §6, `controller-rulings.md` rulings 8, 9, 11. The spec carries no `[NEEDS CLARIFICATION]` marker; the unknowns below come from the Technical Context and from checking the spec against the tree.

## R1. How fail-closed is expressed

- **Decision**: `"onFailure": "block"` on each handler in the `--settings` file, only when the launched binary reports at least 2.1.295.
- **Rationale**: docs/research/2026-11-03-factory/host-claude.md §2 quotes the hooks reference: a failure (cannot start, exit other than 0/2, timeout, invalid output) "does what exit code 2 does on that event". The client already exits 1 when Tervin is unreachable (`hooks.rs:521-532`), so on this runtime that exit becomes a block with no client change.
- **Observed 2026-11-04** (coordinator's live run, claude 2.1.318, `claude -p`, model haiku): with a `PreToolUse` hook `/usr/bin/false` (exit 1) and no `onFailure`, `touch ran.txt` ran; with `"onFailure": "block"` on the same handler it was blocked. That confirms the exit-other-than-0/2 case on 2.1.318. **Not tested**: a hook that times out (the US1 AS2 path), and the 2.1.295 lower bound (no older binary was run). T001 and T007 cover the timeout; the lower bound stays the documented figure until someone runs a 2.1.294 and a 2.1.295.
- **Alternatives**: making the client exit 2 on every failure. Rejected: it works on old runtimes too but turns Tervin's own crash into a refusal stream with no version evidence, and the spec keeps old runtimes on the old shape.

## R2. Where the version comes from at launch

- **Decision**: probe `--version` on the binary `start()` is about to spawn (`binary_for(config)` resolved with `crate::path::spawn_name_for`), using the parse `discover()` already does (`claude/mod.rs:626-639`), factored into one function.
- **Rationale**: the settings file must exist before spawn; `init.claude_code_version` (`normalize.rs:256`) arrives after it. `discover()` probes `self.binary`, and a profile can pin another (`mod.rs:282-289`). One extra short subprocess per launch is the cost.
- **Alternatives**: cache the version from `discover()`. Rejected: wrong binary when a profile pins one, and stale after an update. Write both shapes and choose later: impossible, the file is read once.
- **Unverified**: whether a runtime below 2.1.295 ignores the unknown `onFailure` key or rejects the whole file (spec Assumptions). The gate exists so nothing depends on it.

## R3. Hold length

- **Decision**: at or above 2.1.295, `HOOK_TIMEOUT_SECS = 60` and `HOLD_BUDGET = 58.5 s` (FR-001). Below it, planning default is the current 5 s / 3.5 s (plan Q3).
- **Rationale**: the runtime default for a command hook is 600 s (docs/research/2026-11-03-factory/host-claude.md §2 "Timeouts"); a minute with nobody at the sheet is better told to retry; `defer` is the route for longer. The 1.5 s margin now exists so the agent reads Tervin's reason rather than the runtime's generic block.
- **Alternatives**: 600 s. Rejected by the spec's own reason (a Thread frozen ten minutes).

## R4. One socket reply shape for every event

- **Decision**: the server's reply gains `stdout` (string, may be empty). The client prints it verbatim to stdout, prints the reason to stderr when `exit_code` is 2, and exits with `exit_code`.
- **Rationale**: `WorktreeCreate` answers with a path on stdout, `PermissionRequest` deny is JSON on stdout with exit 0, and `defer` is JSON on stdout with exit 0. Today the client prints nothing on exit 0 (`hooks.rs:575-587`), which is still right for "no objection".
- **Alternatives**: event-specific client code. Rejected: the client must stay a connect, a write and a read with no knowledge of events.

## R5. `defer`

- **Decision**: print `permissionDecision: "defer"` only when the hold is about to expire, the runtime is at or above 2.1.295, and exactly one tool call is pending in the turn (`Normalizer.pending_tools`, `normalize.rs:49`). Otherwise deny with the unanswered reason.
- **Rationale**: docs/research/2026-11-03-factory/host-claude.md §2: honoured only in `-p`, single tool call per turn only (with several, "ignored with a warning and the tool proceeds"), turn ends with `stop_reason: "tool_deferred"` and `deferred_tool_use`, resume with `--resume` and the same host, mode not restored. Tervin always runs `-p` (`mod.rs:363`) and passes `--permission-mode` on every launch (`mod.rs:392`).
- **Unverified**: whether the `-p` stream-json process exits or idles after `tool_deferred`; what prompt (if any) is sent on resume; whether "print nothing" on the re-fired hook reaches `can_use_tool`. T001 records the first, T040's live test settles the rest before `defer` ships.

## R6. Subagent correlation

- **Decision**: the hook's `SubagentStart` emits `subagent.progress` through the normalizer and records the subagent in `detached_subagents` under the key T001 shows `task_started` will use. If `agent_id` is not that key, the normalizer keeps an `agent_id -> tool_use_id` map filled from whichever of the two arrives second, and the later one updates.
- **Rationale**: the spec assumes `agent_id` equals `task_started.tool_use_id`; nothing in the tree or research shows it. Duplicating a subagent is a false count.
- **Unverified**: the equality. Recorded in T001.

## R7. App-state events from a crate that cannot see app state

- **Decision**: trait `HostHooks` in `agent-runtime/src/runtime.rs`, async, one method per event that needs app state (`worktree_create`, `worktree_remove`, `task_completed`), injected like `PermissionArbiter` (`runtime.rs:417-456`, `registry.rs:133-137`).
- **Rationale**: FR-009; `agent-runtime` gains no dependency on `git-service` or `tervin-work`.
- **Alternatives**: let the app run its own second socket. Rejected: two servers for one hook command.

## R8. The worktree registry (BLOCKER for US2 AS5)

- **Finding**: `AppState::worktrees` is `HashMap<ThreadId, ThreadWorktree>` (`state.rs:1003`), one entry per Thread, and it is the only thing that widens project confinement (`state.rs:990-1002`, `commands.rs:68-73`). A host-requested worktree for the same Thread has nowhere to go without displacing the Thread's own.
- **Decision**: none in this plan. Options in plan Q1; T027 is the decision and adversarial review. `kept_worktrees` already lists every `tervin/` branch worktree from git (`commands.rs:4340-4366`), so listing is not the problem; confinement is.

## R9. The Ledger and an overruled denial (BLOCKER for US4 row, SC-007)

- **Finding**: rows are append-only and sealed (`run.rs:12-18`); `ledger.rs:9-21` names exactly two write moments; the refusal row is written inside `TervinArbiter::decide` (`state.rs:2614`) before any `tool_result`.
- **Decision**: none in this plan. Options in plan Q2; T044 is the decision and adversarial review. The event-level overrule (US4 AS2 `permission.granted`) does not touch the Ledger and is planned.

## R10. `TaskCompleted` gates

- **Finding**: spec 001 FR-006 (`project_gates`, `task_gates`) is not in the tree.
- **Decision**: the handler answers exit 0 for every Thread until spec 001's tables exist; the refusal task depends on 001. Edge case "never a refusal invented from nothing" holds by construction.

## R11. Codex and Muse

- **Finding**: no app-server client (spec 027) and no Muse adapter (spec 003) in the tree. `codex/runtime.rs:221-229` declares `native_permission_bridge` and `hooks` `Unsupported` for `codex exec`.
- **Decision**: each story starts with its probe (`-c hooks=<json>` accepted or refused) and has a stated no-hook outcome; the fixed socket module is written only after a probe says yes. Tervin never writes `~/.codex/hooks.json`, never passes `--dangerously-bypass-hook-trust`, never writes Muse's settings or `.muse/hooks.json`.

## R12. OSC 99 state

- **Finding**: `signals::parse` is a pure function over one payload (`signals.rs:207`); OSC 99 with `d=0` spans sequences. `ChunkAssembler` (`pty.rs:440-476`) is per pane and already stateful.
- **Decision**: a bounded accumulator in `signals.rs` owned by `ChunkAssembler`; `parse` keeps returning `None` for `99` so other callers (tests in `block-engine/src/builder.rs`, `tervin-app/tests`) are unaffected. Bound: a handful of open ids and a byte cap per id, each with its reason.
- **Source**: kitty's desktop-notifications protocol (`i`, `d`, `p`); the spec's two-chunk minimum. Unverified against a live kitty in this repository.

## Recorded live facts (T001 fills this section)

| Fact | Value | Recorded from |
|---|---|---|
| stdin of each of the 8 events | fixtures under `crates/agent-runtime/tests/fixtures/claude-hooks/` | to record |
| `agent_id` equals `task_started.tool_use_id` | to record | |
| `-p` process after `tool_deferred` | exits / idles: to record | |
| `init.plugins` shape with one plugin | to record | |
| exit-1 hook, no `onFailure` | tool ran | 2026-11-04, claude 2.1.318, `-p`, haiku, hook `/usr/bin/false` |
| exit-1 hook, `onFailure: "block"` | tool blocked | same run |
| timed-out hook with `onFailure: "block"` | to record (T001) | not tested 2026-11-04 |
| behaviour at 2.1.294 vs 2.1.295 | not tested | documented figure only |

## Review (2026-11-05, adversarial, Codex, read-only, of the landed fail-closed diff)

- **Medium, fixed.** The version probe did not run as the launch runs: it lacked the profile's
  leading `extra_args` (a `node cli.js` profile probed Node) and the launch's directory. It now
  takes both. Not fixed, written as a `shortcut:` comment: the binary is not pinned between probe
  and spawn.
- **Medium, fixed.** `fails_closed` accepted `2.1.300.garbage` and refused `v2.1.300`,
  `2.1.300-beta.1` and `2.1.300+build.7`. It now reads exactly three numbers after an optional `v`
  and before a `-` or `+` suffix.
- **Low, fixed.** The fail-open sentence said "2.1.295 or later denies the call instead", which is
  false for a 2.1.318 binary whose probe timed out. It now says Tervin writes the setting only when
  it reads such a version at launch and did not here.
- Checked and not problems: no hook path answers `allow`; the probe and spawn share env overrides
  and removals; the gate's stored flag matches the settings written.
