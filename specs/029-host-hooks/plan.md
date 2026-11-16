# Implementation Plan: Host hooks, every one a host offers, failing closed where it can

**Branch**: `029-host-hooks` | **Date**: 2026-11-04 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/029-host-hooks/spec.md`. Tree baseline: the working tree on `v3-p4-models` at `4a5c3a9`.

## Summary

Tervin's Claude Code `PreToolUse` hook stops failing open: on a runtime at or above 2.1.295 the handler carries `"onFailure": "block"`, the hook timeout becomes the hold, and an expired hold is a denial the agent reads. The same settings file registers seven more events (`PermissionRequest`, `Stop`, `SubagentStart`, `SubagentStop`, `TaskCompleted`, `WorktreeCreate`, `WorktreeRemove`), each answered by the one socket server branching on `hook_event_name`, each `Partial` until it has called in. `defer` becomes a printed decision for a long hold in `-p`. The normalizer reads `init.plugins` and notices a Tervin denial the host overruled. Codex and Muse get a deny-only hook through a fixed socket where their hosts accept one. `signals.rs` learns plain OSC 9 text and OSC 99.

The `onFailure: "block"` behaviour for a failing (exit 1) hook was observed on claude 2.1.318 on 2026-11-04 (research R1); the timeout case and the 2.1.295 lower bound are not yet observed.

Two of those items contradict the tree in ways that change their design (worktree registry shape for US2 AS5; the append-only Ledger for US4's row and SC-007). Both are planned only as far as a decision task and are marked **BLOCKED** below. Three stories depend on specs not yet in the tree (001, 027, 003; 015 for the bell). Everything else is planned in full.

## Re-plan, 2026-11-16

Checked against the tree at `0c4f52c` (branch `wave-3-host-hooks`, cut from `origin/v3-p4-models`) and against the hosts installed here: claude 2.1.325, codex 0.169.0, muse 1.4.20; no Gemini, Cursor, Factory, Windsurf or Antigravity CLI is installed (research R13).

**What landed since the plan.** US1's fail-closed half and its hold (T005, T007, T010, T012, T013, reviewed 2026-11-05). US7's three tasks (T056-T058) arrived with spec 039 (`c474b93`). Spec 027 is in the tree: `codex/app_server.rs` speaks the app-server, and `codex/normalize.rs` already lists Codex's own `hook/started`/`hook/completed` runs and credits a `blocked` one to Codex. Still absent: spec 001's gates, spec 003's Muse adapter, spec 015's bell test.

**What the hosts changed.**

- The 2026-11-05 review dropped `HoldExpiry`: an expired hold is a denial on every runtime, so the UI reads the length from `holds_until - created_at` and always says "denied". T008, T011 and the `on_expiry` half of T009 are obsolete. `Deferred` (US3) would bring back a second kind of expiry; it is designed under T002 if US3 goes ahead.
- `onFailure` is ignored on `Stop`, `SubagentStop`, `TaskCompleted` and `TeammateIdle` (the binary's own text, R13). Writing it there is harmless; claiming fail-closed there would be false. A `TaskCompleted` refusal holds only while Tervin answers.
- `init.plugins` lists four built-in plugins in every 2.1.325 session (R13), so US4's "non-empty" condition is always true. US4's sentence needs a rule (Q5) before it can say anything.
- `WorktreeCreate` replaces git and the printed path becomes the session's directory; `WorktreeRemove` did not fire when a `-p` session ended (R13). Q1 gains Q7: who retires a worktree Claude asked for.
- Codex accepts a hook through `-c hooks.<Event>=…` as a `sessionFlags` hook and lists it `untrusted` with a hash, and the app-server has no method to trust one (R13, T047). US5 no longer waits on spec 027; it waits on T048's review and on Q6.
- Muse accepts `hooks` through `-c` (R13, T053). US6 still waits on spec 003.
- A user's hook that times out under `onFailure: "block"` blocks, and the normalizer reports it as a failed hook (R13 item 7). New task T061, under review because it attributes a refusal.

**How the 52 open tasks fall.** Built now, no review and no owner decision: T001a, T006, T009 (its remaining half), T014, T047, T053, T060. Obsolete: T008, T011. Waiting on the review in `review-gate.md` (T002): T003, T004, T015, T016, T018, T020, T021, T031 to T039, T042, T043, T048, T061, and everything after them. Waiting on an owner decision as well: T027 (Q1, Q7), T044 (Q2), US4's sentence (Q5), US5's worth (Q6). Waiting on a live model turn the owner runs: T001b, T024, T030, T040, T052. Waiting on another spec: T025, T026 (001), T054, T055 (003), T059 (015). 45 remain open, T001b and T061 among them.

## Technical Context

**Language/Version**: Rust 1.82 MSRV (verified on 1.97.1), TypeScript with React 19 (`ui/`), Node 20+.

**Primary Dependencies**: existing only. `agent-runtime` keeps its current dependency list (`crates/agent-runtime/Cargo.toml:8-35`: `tervin-core`, `rules-engine`, `block-engine`, tokio, serde_json, parking_lot, async-trait and others). No new crate dependency (FR-009). `agent-runtime` does not depend on `git-service` or `tervin-work` (checked).

**Storage**: none new. No SQLite schema change is planned. The Ledger (`block_engine::run`, append-only hash chain) is read, not reshaped; the one place this spec would need to reshape it is BLOCKED (see Open questions Q2). If a decision later adds a column, it takes the next free `SCHEMA_VERSION` when it lands (block-engine is at 2, `crates/block-engine/src/store.rs:39`), never a shared step.

**Testing**: `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`, `cargo fmt`, `cargo clippy`. Real Unix socket for the hook server (`start_gate`), real child process for the hook client (`run_client_capturing`, `hooks.rs:1220`), real PTY with `printf` for OSC, real temporary git repository for `WorktreeCreate`, live hosts behind `TERVIN_LIVE_CLAUDE=1` and `TERVIN_LIVE_CODEX=1` (both already used in the tree). A `TERVIN_LIVE_MUSE` variable does not exist yet; spec 003 introduces the Muse adapter and its gating variable.

**Target Platform**: macOS (only exercised platform). Unix sockets only (`#[cfg(unix)]` paths in `hooks.rs`).

**Project Type**: desktop app (Tauri host + React UI) over a Rust workspace.

**Performance Goals**: the hook client stays a connect, a write and a read (`hooks.rs:510-517`). The version probe adds one `claude --version` subprocess per launch (see research R2).

**Constraints**: a Claude Code hook answers only `deny`, `defer` or nothing; never `allow` (CLAUDE.md honesty rule, Principle IV). Codex and Muse hooks answer `deny` or nothing (ruling 11). Nothing new crosses IPC as a command (FR-006); one field is added to an existing payload (`ApprovalRequest.on_expiry`, data-model E3).

**Scale/Scope**: one adapter rewritten in place (`crates/agent-runtime/src/claude/{hooks,mod,normalize}.rs`), one rules-engine field, one app-side handler, one OSC arm pair, UI deadline wording, docs.

## Constitution Check

*GATE: checked before Phase 0 and again after Phase 1.*

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | Fail-closed is claimed only above 2.1.295 and only after a hook has called in (`HookGate` keeps the fired-events set, FR-003). Every new event is `Partial` until its first `is_tervin` `hook_response`. Version below the gate keeps the fails-open sentence. Codex `hooks` stays `Partial` with the hash until the trust status reads `trusted`. |
| II Real-thing testing | Pass | Tests listed per story drive the real socket, the real client binary path, a real PTY, a real temporary git repository and live hosts behind variables. Fixtures are recorded from a live 2.1.317 run (T001), never hand-written. |
| III Consent | Pass | Nothing new leaves the machine. `.muse/hooks.json` runs only after spec 003 US4.2 consent. Tervin never writes `~/.codex/hooks.json`, a user settings file or `.muse/hooks.json`. OSC 9/99 notifications go to the notice rail and never raise a system banner (`commands.rs:1331-1333`). |
| IV Gate integrity | Pass with required reviews | Changes to approvals (`ApprovalRequest.on_expiry`, the deferred hold), the audit (overrule attribution) and the worktree registry each have a "write a plan and request an adversarial Codex review" task before implementation (T002 approvals and holds, T027 worktree registry, T044 Ledger, T048 fixed socket). No `allow` from any hook: `tervin_never_returns_allow_so_it_can_only_tighten` is extended to every arm. |
| V Out-of-process extension | Pass | Hooks are processes on a socket; nothing loads in-process. |
| VI Host neutrality | Pass | Claude-specific code stays in `claude/`. The fixed socket for Codex and Muse is a new module beside the adapters, named in `docs/ARCHITECTURE.md` in the same task. |
| VII One list | Pass | The registered events are one `const` slice in `hooks.rs`, read by `hook_settings` and by the settings test. `HOOK_TIMEOUT_SECS` stays the one source of the hold; the UI reads the hold from `holds_until - created_at` and the verb from `on_expiry`, never a copy of the number. |
| VIII Smallest change | Pass | No new crate, no new module in `claude/`, no new `Capabilities` field (FR-003), one new trait in the shape of `PermissionArbiter` (FR-009). |

Post-design re-check (after data-model and contracts): unchanged, pass. Complexity Tracking is empty.

## Spec claims checked against the tree

| Spec says | Tree says | Effect |
|---|---|---|
| "registers it in `AppState::worktrees`" (US2 AS5); registry cited at `commands.rs:72-77` | The registry is `RwLock<HashMap<ThreadId, ThreadWorktree>>` at `crates/tervin-app/src/state.rs:1003` (the `commands.rs` lines are its module doc). One entry per Thread; `thread_stop` removes by Thread id (`commands.rs:5146`, removal at `:5168`), `thread_worktree` reads by Thread id (`state.rs:1532`). A second worktree for the same Thread would overwrite the Thread's own entry and lose its confinement root. | **Design change.** US2 AS5 is BLOCKED on Q1. |
| "a deny followed by a non-error `tool_result` ... is `Observed`" and SC-007 "one `Observed` row and never an `enforced_deny`" | A Ledger row is written once and never updated; the hash chain cannot survive mutation (`crates/block-engine/src/run.rs:12-18`, `crates/tervin-app/src/ledger.rs:11-13`). `TervinArbiter::decide` writes `Gate::EnforcedDeny` at the moment of the refusal (`state.rs:2614`), before any `tool_result` can arrive. | **Design change.** US4's Ledger half is BLOCKED on Q2. The event half (US4 AS1, AS2 events and sentence) is planned. |
| "the discovered version (`claude/mod.rs:622-629`)" | That is `discover()` probing `self.binary`. `start()` does not know a version, and a profile can pin a different binary (`binary_for`, `mod.rs:282-289`). `init.claude_code_version` arrives after spawn, too late for `--settings`. | Plan probes the launched binary before writing settings (R2). Not a contradiction. |
| `HOOK_TIMEOUT_SECS` becomes 60 (FR-001) | Spec Design authority keeps "the design's own sentence, unchanged" below 2.1.295, and that sentence is "about three and a half seconds and then fails open". | Internal tension in the spec. Carried as Q3 with a default. |
| `TaskCompleted` refuses when the Task's gates (spec 001) include observed tests | `project_gates`/`task_gates` do not exist in the tree (grep finds no `project_gates`). | US2 AS3 refusal depends on spec 001 FR-006. Until then the handler can only answer exit 0. |
| US5 `codex app-server` (spec 027), US6 `muse_echo.rs` (spec 003) | No app-server client under `crates/agent-runtime/src/codex/`; no Muse adapter and no `crates/agent-runtime/tests/muse_echo.rs`. | US5 depends on 027, US6 on 003. |
| US7 AS3 "the bell lists it (015 FR-009)" | `an_osc_777_notify_from_a_pane_lights_the_bell_and_nothing_else` is named only in `specs/015-connect-identity/spec.md:64`. | The bell assertion depends on 015; the `pane://notification` half does not. |
| `SubagentStart` "with the hook's `agent_id` as `tool_use_id`"; later `task_started` for "the same id" updates | Whether `agent_id` equals `task_started.tool_use_id` is unverified. `PermissionRequest` input carries no `tool_use_id` (`docs/research/2026-11-03-factory/host-claude.md` §2). | T001 records it; dedupe key decided from the recording (R6). |
| Strings to change: `strings.ts` (FR-007) | The 3.5 s wording also lives in `ui/src/lib/deadline.ts:8`, `ui/src/lib/store.ts:8160-8175`, `ui/src/App.tsx:337,1821`, `crates/tervin-work/src/model.rs:413-436` (`DeadlineKind::FailsOpen`, stored as `fails_open`), `crates/agent-runtime/src/runtime.rs:470`, `crates/rules-engine/src/policy.rs:380-387`, and four tests. | Scope widened in the docs tasks; the stored word `fails_open` is not renamed. |

Other cited lines were checked and hold within a few lines: `hooks.rs:55`, `:75`, `:91`, `:155`, `:328`, `:354`, `:528`, `:575`, `:603`, `:629`, `:753`; `mod.rs:297`, `:353-415`, `:842-896`, `:902-916`, `:1055-1112`, `:1144`; `normalize.rs:249`, `:322-324`, `:370`, `:505`, `:633`, `:662`, `:1049`; `runtime.rs:312-326`; `events.rs:192-199`, `:338-359`; `run.rs:133-152`; `signals.rs:207-225`, `:365`, `:454-475`; `commands.rs:1326-1342`, `:3804`, `:3974`, `:4331`; `App.tsx:831-838`; `ThreadPanel.tsx:1066` (now `:1069`, the file is moving under concurrent work); `useAgents.ts:638-657`; `strings.ts:439`; `capability_surface.rs:689`; `docs/AGENTS.md:463-502`.

## Design

### D1. Version gate (US1)

- `hooks.rs` gains `pub const FAIL_CLOSED_SINCE: (u32, u32, u32) = (2, 1, 295)` with its reason, and `pub fn fails_closed(version: &str) -> bool` (dotted numeric compare; anything unparseable is `false`, the under-claiming direction).
- `claude/mod.rs` factors the `--version` parse in `discover()` (`:626-639`) into one function and calls it in `start()` on `crate::path::spawn_name_for(&binary, &config.env)` before `start_gate`. One answer feeds both (Principle VII).
- `hook_settings(executable, socket, fails_closed)` writes `"onFailure": "block"` on every handler when `fails_closed`.

### D2. Hold and expiry (US1)

- `HOOK_TIMEOUT_SECS = 60` with the FR-001 reason; `HOLD_BUDGET = HOOK_TIMEOUT_SECS - 1.5 s`, doc rewritten: the margin gets the reason to the agent before the runtime's own block.
- Below 2.1.295 the hold follows Q3's default.
- `ArbiterRequest` gains `on_expiry: rules_engine::HoldExpiry` (data-model E3); `TervinArbiter::decide` passes it to `RulesEngine::note_hold`, which records it on `ApprovalRequest`. The UI reads the verb from it and the length from `holds_until - created_at`.

### D3. One server, eight events (US2)

- `HookRequest` gains the event fields recorded in T001 (data-model E1), all `#[serde(default)]`.
- `HookDecision` becomes `Deny { reason }`, `NoObjection { reason }` (today's silent `Defer`, renamed), `Defer { reason }` (printed, US3) and `Reply { stdout, exit_code }` for events whose answer is text on stdout (`PermissionRequest` deny JSON, `WorktreeCreate` path). Never an `allow` arm.
- The socket reply JSON gains `stdout` (contracts/hook-socket.md); `run_hook_client` prints it verbatim, then exits with `exit_code`.
- `HookGate.confirmed: AtomicBool` becomes `fired: Mutex<BTreeSet<String>>` (event names). `confirmed()` stays as "`PreToolUse` fired" so `permissions()` and `capabilities()` keep their logic (FR-003).
- App-state events go through a new trait `HostHooks` in `runtime.rs`, the shape of `PermissionArbiter` (`runtime.rs:417-456`), injected with `ClaudeCodeRuntime::with_host_hooks` and wired in `registry.rs:133-137` beside `with_arbiter`. `tervin-app` implements it over `place_thread`/`add_worktree_from`, `retire_worktree` and (after spec 001) the Task's gates.
- `PermissionRequest` must not open a second pending request beside `can_use_tool`'s: `TervinArbiter::decide` writes audit rows, registers a hold and posts a banner on `RequireApproval` (`state.rs:2630-2690`). So the hook asks a non-holding question: `PermissionArbiter` gains `async fn standing_deny(&self, request: ArbiterRequest<'_>) -> Option<String>` with a default of `None`, implemented in `TervinArbiter` over `RulesEngine::evaluate` returning `Decision::Deny` only. Whether `evaluate` itself registers a pending request on `RequireApproval` is checked in T002 before this is built.
- Subagent events from the hook go through the normalizer, not straight to the event channel, so `task_started`/`task_notification` for the same subagent update instead of duplicating. Today `start()` builds the gate before the normalizer (`mod.rs:417-505`), so `Shared.normalizer` becomes `Arc<Mutex<Normalizer>>`, created first and handed to the gate observer. The correlation key comes from T001 (R6).

### D4. Defer (US3)

`ArbiterHandler` holds for the hold minus margin; on expiry, when the session is `-p` (always), the runtime is at or above 2.1.295, and exactly one `tool_use` is pending in the current turn (the normalizer's `pending_tools`, `normalize.rs:49`), it returns `HookDecision::Defer` and the request's `on_expiry` becomes `Deferred` with `holds_until` cleared. The session's answer path resumes with `ClaudeCodeRuntime::resume` (`mod.rs:701`) and the same `permission_mode` and settings. Whether the `-p` process exits or idles after `tool_deferred` is unverified; T001 records it and the resume path is chosen from that (R5).

### D5. Plugins and overrule (US4)

`Normalizer` reads `init.plugins` into a new `SessionMetadata.plugins: Vec<String>` (`#[serde(default)]`). The gate observer records denied `tool_use_id`s into a set shared with the normalizer; a later non-error `tool_result` for one of them emits `permission.granted { authority: ProviderNative, scope: "overruled a Tervin denial" }`, and `permissions()` appends "one denial was overruled by the host". The Ledger row half is BLOCKED (Q2).

### D6. Codex and Muse fixed socket (US5, US6)

New module `crates/agent-runtime/src/host_hooks.rs` (named in `docs/ARCHITECTURE.md` in the same task, `docs.cratemap.test.ts`): binds `<runtime_dir>/hook.sock` owner-only, maps stdin `session_id` (Codex) or `MUSE_SESSION_ID` (Muse) to a Thread through ids the adapters register, refuses an unknown id with exit 2 and "Tervin does not know this session". Prints `permissionDecision: "deny"` or nothing. Built only after the probes in T047 and T053 say the host takes `-c hooks=`.

### D7. OSC 9 text and OSC 99 (US7)

`parse_osc9` returns `Notification { title: "", body }` for anything whose first field is not `4` and is non-empty. OSC 99 needs state across sequences, and `signals::parse` is stateless, so `signals.rs` gains a small `Osc99` accumulator (keyed by `i`, bounded) held by `ChunkAssembler` (`crates/terminal-core/src/pty.rs:440-476`), which already lives per pane. Nothing new crosses IPC.

## Open questions

Carried from the spec ("Decisions for the owner"), with the spec's default:

- **Q-A** `HOOK_TIMEOUT_SECS` = 60. Default: 60, as FR-001 proposes. A different hold changes one constant and the sentence that reads it.
- **Q-B** D:492, D:937, D:1025 state "three and a half seconds" and "fails open". Default: the slot reads the constant and the verb after this lands; the owner updates the design file in Claude Design; the product does not wait.

The spec has no `[NEEDS CLARIFICATION]` markers. Raised by planning against the tree; not resolved here:

- **Q1 (BLOCKS US2 AS5, SC-004)**: the worktree registry holds one worktree per Thread. Options: (a) key the registry by worktree path with the Thread id as a field; (b) a second registry for host-requested worktrees that also widens confinement; (c) answer `WorktreeCreate` with exit 1 and the sentence until a decision, so Claude falls back to its own behaviour, which recreates the `.claude/worktrees/` manager this story exists to prevent. Default: none chosen; confinement is a security boundary and the choice needs Claude's decision and an adversarial review (T027).
- **Q2 (BLOCKS US4 Ledger row, SC-007)**: the Ledger cannot turn an `enforced_deny` row into `observed`. Options: (a) defer writing a hook refusal's row until the turn ends or the `tool_result` arrives, which changes the "two moments" rule in `ledger.rs`; (b) append a second `Observed` row with `parent_id` naming the refusal (two rows, contradicts SC-007); (c) leave the row and draw the overrule from Thread events at read time (row stays `enforced_deny`, contradicts SC-007). Default: none chosen; the Ledger seal is Principle IV territory (T044).
- **Q3**: below 2.1.295, does the hold stay 5 s / 3.5 s (Design authority "the design's own sentence, unchanged") or become 60 s / 58.5 s (FR-001 unconditional)? Default for planning: keep 5 s / 3.5 s below the gate so the design sentence stays true, and 60 s at or above it; the constant becomes a function of the version. Owner confirms.
- **Q4**: after `defer` and a person's allow, the re-fired `PreToolUse` prints nothing and the runtime's own flow decides (spec US3 AS3). Whether that flow then reaches `can_use_tool` (which Tervin answers from the recorded decision) or the mode's default is unverified; T001 and T040 settle it.

Raised by the 2026-11-16 re-plan (research R13):

- **Q5 (BLOCKS US4's sentence and Ledger sub)**: every 2.1.325 session lists four built-in plugins (`path: "builtin"`, `source: "<name>@builtin"`). Options: (a) name only plugins whose `source` does not end in `@builtin`, which assumes a built-in never overrules a hook, unverified; (b) name every plugin and say a built-in is among them, which makes the sentence permanent; (c) drop the sentence until an overrule has been observed (US4 AS2's event is evidence; a plugin list is not). Default: none chosen.
- **Q6 (BLOCKS US5's build, not its review)**: a Tervin hook passed with `-c` is `untrusted` until the user opens `codex` with the same flag and trusts it under `/hooks`; whether that trust survives to the next launch is unobserved, and the executable path, so the hash, differs between `pnpm app` and the built `.app`. Is a gate the user must arm by hand in another program worth building, beside 027's approvals, which need no arming? Default: build the review (T048) and decide after T047's trust-persistence question is answered by a person trying it once.
- **Q7 (joins Q1)**: `WorktreeRemove` did not fire when a `-p -w` session ended, so a worktree Tervin cut through `WorktreeCreate` would be retired by Tervin or by nobody. Default: Tervin retires it at `thread_stop` exactly as `retire_worktree` does for its own, never with `--force`; decided with Q1.

## Project Structure

### Documentation (this feature)

```text
specs/029-host-hooks/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── claude-settings.md
│   ├── hook-socket.md
│   └── hook-replies.md
└── tasks.md
```

### Source Code (repository root)

```text
crates/agent-runtime/src/claude/hooks.rs       version gate, events, decisions, socket reply, client
crates/agent-runtime/src/claude/mod.rs         version probe at launch, permissions(), capabilities(), defer resume
crates/agent-runtime/src/claude/normalize.rs   init.plugins, overrule detection, hook-sourced subagent events
crates/agent-runtime/src/runtime.rs            SessionMetadata.plugins, ArbiterRequest.on_expiry, HostHooks trait
crates/agent-runtime/src/registry.rs           with_host_hooks wiring
crates/agent-runtime/src/host_hooks.rs         NEW (US5/US6 only): fixed socket for Codex and Muse
crates/agent-runtime/tests/fixtures/claude-hooks/   NEW: recorded stdin per event
crates/rules-engine/src/policy.rs              HoldExpiry, ApprovalRequest.on_expiry, note_hold
crates/tervin-app/src/state.rs                 TervinArbiter passes on_expiry; HostHooks impl
crates/tervin-app/src/commands.rs              WorktreeCreate/Remove over place_thread/retire_worktree (BLOCKED on Q1)
crates/tervin-work/src/model.rs                DeadlineKind doc only
crates/terminal-core/src/signals.rs            OSC 9 text, OSC 99 accumulator
crates/terminal-core/src/pty.rs                ChunkAssembler holds the accumulator
ui/src/lib/{api,deadline,store,strings}.ts     on_expiry, hold wording
ui/src/components/ThreadPanel.tsx              hook list: fired / registered, not consulted yet
docs/AGENTS.md, docs/ARCHITECTURE.md           hold-and-deny, version gate, new module row
```

**Structure Decision**: existing crates only. One new module (`host_hooks.rs`) and only for US5/US6, so the Claude stories add no ARCHITECTURE.md row.

## Complexity Tracking

None.
