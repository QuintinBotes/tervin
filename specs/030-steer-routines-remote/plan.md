# Implementation Plan: Steer, routines and remote answering

**Branch**: `030-steer-routines-remote` | **Date**: 2026-11-04 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/030-steer-routines-remote/spec.md`

**Line numbers**: read on 2026-11-04 and 2026-11-05 while other features were being edited in the same working tree (`runtime.rs`, `api.ts`, `strings.ts`, `local/mod.rs`, `codex/runtime.rs` moved during planning). Every line is given beside a symbol name; locate by the name.

## Summary

Four stories. US1 adds `Capabilities.steer`, a refusing default `AgentSession::steer`, one host
dispatch in `thread_send`, and three composer sentences; every adapter in the tree declares
`Unsupported` with its own reason, and Muse (003) and the Codex app-server (027) add the two
`turn/steer` implementations when they land. US2 stores routines in 012's `automations` table and
fires them through the existing `preview_launch` and `attempt_launch` path with
`Actor::Trigger { name }` and no gate answered; it is blocked on 012 (table and IPC) and, for event
routines, on 015's poll. US3 adds `tervin ctl list-approvals` and `tervin ctl answer` over the
existing socket, threads an actor through `resolve_request`, takes `deny` only (decision 3's
default), probes `claude --help` for `--channels`, and draws "Answerable from" on the approval
sheet. US4 adds a routine-outcomes series and section, blocked on 011 and US2.

Research: [research.md](research.md). Entities: [data-model.md](data-model.md). Contracts:
[contracts/](contracts/). Validation: [quickstart.md](quickstart.md).

## Technical Context

**Language/Version**: Rust (MSRV 1.82, verified on 1.97.1), TypeScript with React 19.

**Primary Dependencies**: Tauri (host), tokio, rusqlite through `tervin-work`'s store, `sha2 0.11.0`
(already in `crates/tervin-app/Cargo.toml:62`), `chrono` with `chrono::Local` (already used in
`crates/tervin-app/src/daemon.rs:811`). No new dependency.

**Storage**: the board SQLite file (`crates/tervin-work/src/store.rs`, `SCHEMA_VERSION = 5` at
`:53`) for routines and fires, in the next free step when it lands; the workspace store
(`crates/block-engine/src/store.rs`, `SCHEMA_VERSION = 2`) is unchanged except through the seal
change of FR-010, which is blocked on 016.

**Testing**: `cargo test --workspace --no-fail-fast` with real pipes (ACP python fixture peer,
`AcpRuntime::custom`, as `crates/tervin-app/tests/task_launch.rs` does), a real Unix socket
(`crates/tervin-app/tests/external_control.rs`), real temporary git repositories; vitest dom tests
for the composer, the approval sheet and Settings.

**Target Platform**: macOS desktop `.app`; Linux and Windows not claimed.

**Project Type**: desktop app (Rust workspace and React UI).

**Performance Goals**: the schedule tick is 30 s (`ROUTINE_TICK`, research R7) and does a SQLite
read only; a fire launches at most `LOOP_GUARD_PER_MINUTE` (012's constant, 10) Tasks.

**Constraints**: no listener and no outbound site (SC-004, `nothing_leaves_this_machine.rs`
unchanged); a fire needs the window; `.tervin/` never defines a routine; no gate is answered by a
routine; nothing merges.

**Scale/Scope**: one window, a handful of routines per project, tens of Tasks per fire at most.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design (below).*

| Principle | How this plan meets it | Status |
|---|---|---|
| I Honesty | `steer` is `Partial` until a steer was observed, `Supported` only after; every `Unsupported` carries a reason; the relay switch is absent where `--help` lacks the flag; a relayed answer is `observed`; `held` and the routine counts have no denominator | Pass |
| II Real thing | ACP python peer over a real pipe for steer refusal, routine launch and socket deny; real socket for ctl; real temp git repos for routine worktrees; live Claude test behind `TERVIN_LIVE_CLAUDE=1`; Muse and Codex tests use 003's and 027's hand-written peers | Pass |
| III Consent | `list-approvals` serves fields only, through `crate::disclosure`; no scrollback, files or environment; `.tervin/` cannot schedule; nothing sent to a pane | Pass |
| IV Gate integrity | `resolve_request` gains an actor (approvals and audit path), the ctl verbs, the board schema step, the two IPC commands and the `decided_via` seal field each have a "plan and adversarial Codex review" task before code; socket `allow_once` refused by default; a routine never answers a gate | Pass, with review tasks |
| V Out of process | the bridge is the user's own process on the socket; Tervin ships no bot and no listener | Pass |
| VI Host neutrality | `steer` is a capability every adapter declares; host-specific wording lives in each adapter; routines refuse by capability, not by host name, except the sentence naming the lifting spec | Pass |
| VII One list | `entries()` and `CAPABILITY_IN_PROSE` and the UI mirror move in one commit; ctl verbs come from `cli::CTL`; routines share 012's table and command set | Pass |
| VIII Smallest change | no new IPC for steer; no `attempt_launch` signature change; no new crate; `channel_relay` follows `observed_termination`'s precedent | Pass |

**Post-design re-check**: Pass. The design adds one module (`crates/tervin-app/src/routines.rs`,
named in `docs/ARCHITECTURE.md` in the same task) and one integration test file per slice. No
violation needs the Complexity Tracking table.

## Spec claims checked against the tree

True as cited unless listed here.

1. **Stale line**: the ACP mid-turn refusal is at `crates/agent-runtime/src/acp/mod.rs:1144-1147`,
   not `:1062-1071` (spec 033 US1 moved it). Wording unchanged.
2. **Quote characters**: `ActionContext::external` composes `external tool “<name>”` with
   U+201C and U+201D (`crates/rules-engine/src/policy.rs:303-317`); the spec writes ASCII quotes.
   Tests must compare against the composed string.
3. **Inspector slot not in the tree**: D:938-940 is the Fleet graph node inspector (spec 010), which
   is not built. "Answerable from" is drawn on `ui/src/components/ApprovalSheet.tsx` in this spec,
   which is where the spec's own test (`approvals.dom.test.tsx`) looks.
4. **Fixtures named as existing are not**: `crates/agent-runtime/tests/muse_session.rs` (003) and
   `crates/agent-runtime/tests/codex_app_server.rs` (027) do not exist; nor do `automations` (012),
   `insights_series` (011), the GitHub poll (015), or the Settings "Unattended runs" panel (016 E4).
   The spec presents these as hands from other specs, so this does not change the design; it
   blocks US1's Muse and Codex rows, US2, US4 and FR-010 until those land.
5. **Claude has no turn flag**: `turn_active()` stays false while Claude works
   (`crates/agent-runtime/src/runtime.rs:691-702`), so US1.2's "mid-turn" is read from the Thread's
   working state (`useComposer.ts:555`), not from `turn_active`.
6. **The socket cannot reach `resolve_request` today**: `CtlDeps` (`ctl.rs:222-241`) holds no
   `AppState`; a `resolve` closure is added in `CtlDeps::for_state`.
7. **The CLI names itself**: `tervin ctl` always sends `tool: "tervin ctl"` (`ctl.rs:1133`); a bridge
   that wants its own name in the audit row speaks the socket directly.

## Open questions (carried from the spec; not resolved here)

- **Q1 (spec decision 1)**: the event row's tag. [NEEDS CLARIFICATION: keep `webhook` as drawn,
  with the sub saying "polled"?] Default here: `event`, and the design word is reported as a
  design-file defect.
- **Q2 (spec decision 2)**: may a routine launch a Claude Thread before 029 lands? Default: no
  (US2.5); research R6 yields that from `native_permission_bridge: Partial`.
- **Q3 (spec decision 3)**: may `tervin ctl answer` grant (`allow_once`) below High at all?
  [NEEDS CLARIFICATION: decision 3, whether the socket may grant at all.] Default: the control
  socket ships **deny-only**. The digest, `interceptable` and High/Critical refusals are built and
  tested behind the decision so that permitting grants is a one-line change reviewed on its own.
- **Q4 (spec decision 4)**: the New routine sheet and the "Routine outcomes" Insights section are
  design gaps. Default: composed from the component sheet (ruling 4) and named as gaps.

Raised by planning (owner or controller to answer; defaults stated):

- **Q5**: if 030 is built before 012 FR-009, may it create `automations` itself? Default: no; US2
  waits for 012.
- **Q6**: spec 027 FR-008 says the app-server's `send_input` during a turn *is* `turn/steer`; FR-001
  here adds `steer()`. Default: the `steer()` method is the only caller of `turn/steer`, and
  whichever of 027 and 030 lands second moves the call there.
- **Q7**: the relay's absence as `LaunchOptions.channel_relay` (default, research R9) or as a
  seventeenth `Capabilities` field.

## Project Structure

### Documentation (this feature)

```text
specs/030-steer-routines-remote/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── steer.md
│   ├── ctl-approvals.md
│   └── routines-ipc.md
└── tasks.md
```

### Source Code (repository root)

```text
crates/tervin-core/src/capability.rs           # Capabilities.steer, unknown(), generic_terminal(), entries()
crates/agent-runtime/src/runtime.rs            # AgentSession::steer default; LaunchOptions.channel_relay
crates/agent-runtime/src/{acp,claude,local}/mod.rs, codex/runtime.rs   # steer declarations
crates/agent-runtime/src/claude/mod.rs         # --help probe for --channels; --channels argv
crates/tervin-app/src/commands.rs              # thread_send dispatch; resolve_request(actor)
crates/tervin-app/src/ctl.rs, cli.rs           # list-approvals, answer
crates/tervin-app/src/disclosure.rs            # the approval row projection
crates/tervin-app/src/macos.rs                 # resolve_request caller passes "user"
crates/tervin-app/src/work.rs                  # PreparedLaunch.actor; launch_prepared
crates/tervin-app/src/routines.rs              # NEW: schedule decision, fire, refusal table (blocked on 012)
crates/tervin-app/src/lib.rs                   # tick task; ctl wiring; generate_handler entries
crates/tervin-work/src/store.rs                # schema step: routine columns, routine_fires (blocked on 012)
crates/tervin-app/tests/{steer_dispatch,routines}.rs   # NEW
crates/tervin-app/tests/{external_control,approval_decision_path,menu_bar_extra,man_and_completions,capability_surface}.rs
ui/src/lib/api.ts, strings.ts, docs.changelog.test.ts
ui/src/surfaces/terminal/useComposer.ts, composer.turnactive.dom.test.tsx
ui/src/components/ApprovalSheet.tsx, approvals.dom.test.tsx
ui/src/surfaces/settings/ (routines rows, after 016 E4)
docs/AGENTS.md, docs/ARCHITECTURE.md, docs/superpowers/TODO.md, CHANGELOG.md
```

**Structure Decision**: existing crates only. Routine logic lives in `tervin-app` beside `work.rs`
because it composes the board, the launch path and the rules engine, which only `tervin-app` sees;
storage stays in `tervin-work`'s board file where 012 puts `automations`.

## Sequencing and blockers

| Slice | Ships on today's tree? | Blocked by |
|---|---|---|
| US1 core, Claude, ACP, codex exec, local, composer | Yes | none |
| US1 Muse steer | No | 003 (adapter and `muse_session.rs`) |
| US1 Codex app-server steer | No | 027 (adapter and `codex_app_server.rs`); Q6 |
| US3 socket verbs, deny-only, sheet row, relay probe | Yes | Constitution IV review of `resolve_request` and the ctl verbs |
| US3 `decided_via` (FR-010) | No | 016 decision 3 |
| US2 schedule routines | No | 012 FR-009 (`automations`, `automation_save`, `automation_list`, `LOOP_GUARD_PER_MINUTE`); 016 E4 panel for the rows |
| US2 event routines | No | 015 poll |
| US4 | No | 011 FR-001 and FR-005; US2 |

## Complexity Tracking

No Constitution violations.
