# Research: Steer, routines and remote answering

Phase 0 of `/speckit-plan` for `specs/030-steer-routines-remote/spec.md`. Every path below was
read or grepped in the working tree on branch `v3-p4-models` (after spec 033 US1 landed). Where a
fact could not be checked, it says so.

## R1. What the tree has, and what this spec depends on that it does not have

| Dependency the spec names | In the tree today? | Evidence |
|---|---|---|
| Muse adapter and `crates/agent-runtime/tests/muse_session.rs` (spec 003) | No | `crates/agent-runtime/src/` holds `acp/`, `claude/`, `codex/`, `local/` only; no `muse` match under `crates/` |
| Codex app-server adapter and `crates/agent-runtime/tests/codex_app_server.rs` (spec 027) | No | `crates/agent-runtime/src/codex/` holds `mod.rs`, `normalize.rs`, `runtime.rs`; `app-server` appears only in schema comments (`codex/normalize.rs:20`, `instructions.rs:64`) |
| `automations` table, `automation_save`, `automation_list`, `LOOP_GUARD_PER_MINUTE` (spec 012 FR-009) | No, and no longer 012's to build | 012's review round 1 (`5411fc16`, D7, D8): board rules are 012's own `board_rules`, shared with nothing, and the launch guard is 030's. Routines are a `routines` table of 030's own (plan.md claims item 9) |
| GitHub poll (spec 015) | No | nothing polls GitHub; `nothing_leaves_this_machine.rs` is unchanged |
| `insights_series` and an Insights surface (spec 011) | No | no match; `ui/src/surfaces/` has no `insights/` folder |
| Settings "Unattended runs" panel (spec 016 E4) | No | no "Unattended" or "Loop guard" string in `ui/src` |
| Fleet graph node inspector, D:938-940 (spec 010) | No | the design's `rows: [["Command"...["Ledger"...]]` is the graph inspector; no `Deadline kind` row in `ui/src` |
| Fail-closed Claude hook, `onFailure: "block"` (spec 029) | No | `HOLD_BUDGET` is still 3.5 s and the call proceeds (`crates/agent-runtime/src/claude/hooks.rs:55-76`) |
| `decided_by` in the Ledger seal (spec 016 decision 3) | No | `Run` carries `actor` and `gate` only (`crates/block-engine/src/run.rs`) |

**Decision**: the plan sequences each story by what it needs. US1 for the four adapters in the tree
and US3's socket deny ship on today's tree. Muse and Codex app-server steer, US2, US4 and the
`decided_via` seal field are written as tasks that are **blocked until the named spec lands**,
with the blocker in the task text.
**Rationale**: the spec states these as hands from other specs (Context 3, 4, 9; FR-004, FR-007,
FR-010, FR-011); building their foundations here would duplicate another spec's schema step and
IPC review (Constitution VII).
**Alternatives considered**: 030 creates `automations` itself if it lands before 012. Rejected
(owner answer 4, Q5); after 012's D7 there is no shared table to create, and 030's `routines` is
its own.

## R2. Where a steer is dispatched

**Decision**: `AgentSession` gains `async fn steer(&self, content, attachments) -> Result<()>`
(FR-001) with a default that refuses. The decision to steer is taken in one place on the host:
`thread_send` (`crates/tervin-app/src/commands.rs:4816`) calls `session.steer(..)` when
`session.turn_active()` is true and `session.capabilities().steer` is `Supported` or `Partial`,
and `send_input(..)` otherwise.
**Rationale**: no new IPC command (the IPC surface is unchanged, so Constitution IV's IPC review
is not triggered by US1), and no new event (FR-003): the steer is the adapter's existing prompt
event with the host's flag in `raw`. If the turn ended between the press and the call,
`turn_active()` is false and the prompt goes out as the next turn, which is what the user wrote.
**Alternatives considered**: a `thread_steer` IPC command (an IPC change and a second door the UI
must choose between); letting each adapter's `send_input` steer by itself (spec 027 FR-008 says
this for the app-server; it hides the steer from the one method the capability names, see Q6).

## R3. How the composer knows a turn is running on each host

`turn_active()` defaults to `false` (`crates/agent-runtime/src/runtime.rs:691-702`) and Claude
leaves it false on purpose: a mid-turn prompt joins its stdin and nothing is refused. The composer
reads `thread.info.turn_active` (`ui/src/surfaces/terminal/useComposer.ts:538`) and separately
knows a Thread is working from `deckGroup(thread.state) === "working"` (`:555`).

**Decision**: three sentences, derived in `useComposer.ts` in one place:
1. `turnActive` and `steer` is `supported` or `partial`: "Steer the running turn. Enter sends it
   into this turn." Enter sends through `thread_send` (R2). The button stays Stop where
   `stoppable` already says so (`:610`).
2. working, not `turnActive`, `continuesThread`, and `steer` is `unsupported`: the queued sentence
   naming the runtime ("Queued by <runtime> for its next turn. Enter queues it."). Enter sends as
   today.
3. `holdsPrompt` (`:586-587`): today's Hold, with the runtime's own reason (`composerNote`,
   `:596-598`). Unchanged.
**Rationale**: the label is a claim about what the press does (`useComposer.ts:17-21`); case 2
cannot be read from `turn_active`, so it is read from the Thread state the composer already holds.
**Alternatives considered**: making Claude report `turn_active` true while working. Rejected: it
would make the composer hold Claude prompts, which `docs/AGENTS.md:395-397` says go through.

## R4. Steer declarations for the adapters in the tree

| Adapter | File | `steer` | Reason source |
|---|---|---|---|
| Claude Code | `crates/agent-runtime/src/claude/mod.rs` (capabilities literal near `:237-277`) | `Unsupported` | spec US1's sentence |
| ACP v1 | `crates/agent-runtime/src/acp/mod.rs` (literal near `:215-256`) | `Unsupported` | the existing refusal at `:1144-1147`, "interrupt it first" |
| `codex exec` | `crates/agent-runtime/src/codex/runtime.rs` (literal near `:221-254`) | `Unsupported` | "not steerable" (`codex/mod.rs:7`) |
| Local model endpoint | `crates/agent-runtime/src/local/mod.rs` (literal near `:402-437`) | `Unsupported` | the refusal at `:956` |
| Generic terminal | `Capabilities::generic_terminal()` in `crates/tervin-core/src/capability.rs` | `Unsupported` | what to do instead: interrupt and send |
| Baseline | `Capabilities::unknown()` | `Unknown` | claims nothing |

Muse and the Codex app-server start `Partial` and rise to `Supported` per session only on an
observed `disposition: steered` (Muse) or an accepted `turn/steer` result (Codex); both blocked on
003 and 027 (R1). `turn/steer` field names are taken from the spec's citation of 003's and 027's
schema facts and were not read from a shipped schema here (unverified).

## R5. Routine launches go through the existing launch path

`attempt_launch` (`crates/tervin-app/src/work.rs:3806`) writes the launch Run with
`actor: Actor::Human` (`:3831`). `crates/tervin-app/tests/task_launch.rs` already drives
`preview_launch` (`work.rs:3503`) plus `attempt_launch` against `Store::open_in_memory()` and an ACP
fixture peer (`AcpRuntime::custom` with a python script), without Tauri.

**Decision**: `PreparedLaunch` (`work.rs:3441`) gains a private `actor` field set to `Actor::Human`
by `preview_launch`, and a `pub fn by_routine(self, name: &str) -> Self` that sets
`Actor::Trigger { name }`; `attempt_launch` writes `prepared.actor` instead of the literal. No
caller of `attempt_launch` changes signature. `task_launch`'s body after `state.launches.take`
moves into a `pub(crate) async fn launch_prepared(state, app, prepared)` so a fire and a press run
the same code (FR-005, "no second launch path"). **Amended 2026-11-17** (routines round 1, P2 2):
the preview's own half moves too, `prepare_launch(state, draft)`, which is `launch_preview`'s body
including the runtime attachment `preview_launch` leaves `None`; a fire runs `prepare_launch`,
`by_routine`, `launch_prepared` and never `attempt_launch` directly (plan.md part B item 3).
**Gate on the launch row**: stays `Gate::Ungated`, which is what the launch itself met today; the
gates a routine's Thread later raises are the arbiter's rows.
**Alternatives considered**: an `actor` parameter on `attempt_launch` (touches every test call
site in `task_launch.rs` and `task_verdict.rs` for no gain).

## R6. Which hosts a routine may use

**Decision** (confirmed by the owner, answer 2, 2026-11-17): a routine is accepted at save and at
fire only when the profile's runtime declares `native_permission_bridge: Supported`. Today that is
ACP. Claude Code is `Partial`; `codex exec` and the local endpoint are `Unsupported`; the Codex
app-server is `Partial` until a session confirms its gate, and Muse is unregistered. **Amended**:
no table keyed on runtime ids. The refusal names the host and quotes the capability's own
sentence, because 029 and 027 have landed and the owner excluded Claude Code, so no spec is named
as the one that lifts it.
**Rationale**: the capability is already the one declaration of "can Tervin stop this before it
runs"; when 029 lands and Claude's bridge is observed fail-closed, it rises and routines follow
without a second switch. Owner decision 2's default (no Claude routine before 029) is what this
yields.
**Binary resolution**: at fire, the profile binary is resolved with `tervin_core::binaries`;
`NotInstalled` and `Unproven` each refuse with `Located`'s own sentence, never collapsed.

## R7. Schedule clock

**Decision**: one `tokio` task spawned at app setup in `crates/tervin-app/src/lib.rs` ticks every
30 s (constant `ROUTINE_TICK`, reason: a schedule is minute-grained `HH:MM`, and half a minute is
the coarsest tick that cannot skip a minute). The decision itself is a pure function
`due(now_local, routine) -> Option<FireKey>` in `crates/tervin-app/src/routines.rs`, tested
without a clock. Local time is `chrono::Local` (already used, `crates/tervin-app/src/daemon.rs:811`).
**Amended 2026-11-17** (routines round 1, P2 1): a schedule is due from `at` until `at` plus
`DUE_GRACE` (2 minutes); the key is the local date; the dedupe is a durable claim, a
`routine_fires` row inserted with `ON CONFLICT (routine_id, fire_key) DO NOTHING` in an immediate
transaction before any launch, not an in-memory set; each tick writes `missed` rows (at most
seven) for fire windows that ended with no row. plan.md part B item 2 is the full sequence.
**Alternatives considered**: a launchd job (refused by the spec: Tervin is a `.app` with no
launchd job, and a fire needs the window); cron syntax (Assumptions: "Nightly at 02:00").

## R8. Answering over the control socket

`CtlDeps` (`crates/tervin-app/src/ctl.rs:222-241`) holds `store` and `rules` but no `AppState`,
and `resolve_request` (`commands.rs:2888`) takes `&Arc<AppState>`. `CtlDeps::for_state`
(`ctl.rs:249`) is the production wiring and is what `tests/external_control.rs:91,102` use.

**Decision**:
- `resolve_request` gains `actor: &str` and writes it into both `append_audit` rows in place of
  `"user"` (`commands.rs:2918, 2938`). Every existing caller passes `"user"`: `rules_resolve`
  (`:2861`), the notification answer (`:3153`), the menu bar extra (`crates/tervin-app/src/macos.rs:1208`),
  and the tests in `tests/approval_decision_path.rs` and `tests/menu_bar_extra.rs`.
- `CtlDeps` gains `resolve: Arc<dyn Fn(&str, ApprovalOutcome, &str) -> Value + Send + Sync>`,
  built in `for_state` over `resolve_request`, and an `approval_resolved` emitter parameter beside
  `open_tab` so the window drops the row (`APPROVAL_RESOLVED_EVENT`, `commands.rs:3081`).
- `answer`'s actor is `ActionContext::external(tool, cwd).actor` (`crates/rules-engine/src/policy.rs:303-317`),
  which composes `external tool “<name>”` with typographic quotes U+201C and U+201D, not the ASCII
  quotes the spec writes. Tests compare against the composed string.
- `allow_once` is refused before `resolve_request` is reached until decision 3 is taken. If the
  owner allows it, the further refusals (stale digest, `interceptable: false`, High or Critical)
  are checked in `ctl.rs` before the call, so `confirm_high_risk` (`commands.rs:3004`) is never asked
  to prompt for a socket.
- `digest` is the lowercase hex SHA-256 of `ApprovalRequest.action` as the sheet shows it; `sha2`
  is already a dependency of `tervin-app` (`crates/tervin-app/Cargo.toml:62`).
- `list-approvals` reads `RulesEngine::pending_requests()` (`policy.rs:672`) and projects each
  request onto the fields in `contracts/ctl-approvals.md` through `crate::disclosure`, never by
  serialising `ApprovalRequest` (which carries `cwd`, `blast`).
**Rationale**: one decision path (`resolve_request`'s own doc, `commands.rs:2864-2876`); the audit
row names the tool, so SC-003 holds by construction.

## R9. Claude's channel relay

`claude --help` is not probed anywhere in the tree today; discovery runs `--version` only
(`crates/agent-runtime/src/claude/mod.rs:622-660`). The spec reports that 2.1.318's help lists no
`--channels` (not re-run here; unverified in this session).

**Decision** (amended 2026-11-17, Q7, the coordinating session's answer): `Capabilities` gains
`channel_relay: CapabilityLevel`, because a capability row is where Tervin states what it cannot
do. Claude's `discover` reads `claude --help` once, bounded in time and bytes, keeps the result on
the runtime, and its `capabilities()` and `discover()` report it. While Tervin passes no
`--channels` (T043) the level is `Unsupported` in every case, with one of three reasons: the help
was read and lists no `--channels`; it was read and lists the flag, and Tervin starts Claude Code
without it; or it was not read or did not answer, which claims nothing about the flag. A Claude
session says Tervin started it without the flag. Every other adapter declares it `Unsupported`
with its own reason. Drawn on each adapter's row in Settings › Bridge. `--channels <name>` is
appended only when T043's per-session switch is on; `--remote-control` is never passed.
**Was**: `LaunchOptions.channel_relay`, following `observed_termination`, with `Partial` when the
help names the flag. `Partial` is withdrawn: with no switch, nothing in Tervin relays, so the
help's listing is a reason, not a level (round 1, item 6: "advertised syntax supports at most
the proposed `Partial`").

## R10. "Answerable from"

The design's slot (D:938-940) is the Fleet graph inspector, which is spec 010 and not in the tree.
**Decision**: the row is drawn on `ui/src/components/ApprovalSheet.tsx` now (the spec's own test,
`the_sheet_names_every_route_that_can_answer_it`, is in `approvals.dom.test.tsx`), reading
`CtlStatus.enabled` (`ctl.rs:440-446`) and the Thread's relay switch. The graph inspector reuses
the same helper when 010 lands.
