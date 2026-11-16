# Implementation Plan: Host hooks, every one a host offers, failing closed where it can

**Branch**: `029-host-hooks` | **Date**: 2026-11-04 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/029-host-hooks/spec.md`. Tree baseline: the working tree on `v3-p4-models` at `4a5c3a9`.

## Summary

Tervin's Claude Code `PreToolUse` hook stops failing open: on a runtime at or above 2.1.295 the handler carries `"onFailure": "block"`, the hook timeout becomes the hold, and an expired hold is a denial the agent reads. From 2.1.325 the same settings file registers five more events (`PermissionRequest`, `Stop`, `SubagentStart`, `SubagentStop`, `TaskCompleted`; the worktree pair after Q1 and Q7), each dispatched by the one socket server on `hook_event_name` before anything is asked, each answered with a typed reply the client checks against its event before rendering, each `Partial` until it has called in; `PermissionRequest` is observed and never answered with a veto. The normalizer reads `init.plugins`. `signals.rs` learns plain OSC 9 text and OSC 99. After review round 1, `defer` (US3), Tervin's hook on Codex and Muse (US5, US6) and `onFailure` on `PermissionRequest` belong to a follow-up spec; after round 2, so do a `PermissionRequest` veto of any kind and review-gate D7, a refusal's author through arbitration and a Tervin refusal that did not hold (see "After review round 1" and "After review round 2" below).

The `onFailure: "block"` behaviour for a failing (exit 1) hook was observed on claude 2.1.318 on 2026-11-04 (research R1); the timeout case and the 2.1.295 lower bound are not yet observed.

Two of those items contradict the tree in ways that change their design (worktree registry shape for US2 AS5; the append-only Ledger for US4's row and SC-007). Both are planned only as far as a decision task and are marked **BLOCKED** below. Three stories depend on specs not yet in the tree (001, 027, 003; 015 for the bell). Everything else is planned in full.

## Re-plan, 2026-11-16

Checked against the tree at `0c4f52c` (branch `wave-3-host-hooks`, cut from `origin/v3-p4-models`) and against the hosts installed here: claude 2.1.325, codex 0.169.0, muse 1.4.20; no Gemini, Cursor, Factory, Windsurf or Antigravity CLI is installed (research R13).

**What landed since the plan.** US1's fail-closed half and its hold (T005, T007, T010, T012, T013, reviewed 2026-11-05). US7's three tasks (T056-T058) arrived with spec 039 (`c474b93`). Spec 027 is in the tree: `codex/app_server.rs` speaks the app-server, and `codex/normalize.rs` already lists Codex's own `hook/started`/`hook/completed` runs and credits a `blocked` one to Codex. Still absent: spec 001's gates, spec 003's Muse adapter, spec 015's bell test.

**What the hosts changed.**

- The 2026-11-05 review dropped `HoldExpiry`: an expired hold is a denial on every runtime, so the UI reads the length from `holds_until - created_at` and always says "denied". T008, T011 and the `on_expiry` half of T009 are obsolete. `Deferred` (US3) would bring back a second kind of expiry; it is designed under T002 if US3 goes ahead.
- `onFailure` is ignored on `Stop`, `SubagentStop`, `TaskCompleted` and `TeammateIdle` (the binary's own text, R13). Claiming fail-closed there would be false (and after round 1 it is not written there at all, review-gate D4). A `TaskCompleted` refusal holds only while Tervin answers.
- `init.plugins` lists four built-in plugins in every 2.1.325 session (R13), so US4's "non-empty" condition is always true. US4's sentence needs a rule (Q5) before it can say anything.
- `WorktreeCreate` replaces git and the printed path becomes the session's directory; `WorktreeRemove` did not fire when a `-p` session ended (R13). Q1 gains Q7: who retires a worktree Claude asked for.
- Codex accepts a hook through `-c hooks.<Event>=…` as a `sessionFlags` hook and lists it `untrusted` with a hash, and the app-server has no method to trust one (R13, T047). US5 no longer waits on spec 027; it waits on T048's review and on Q6.
- Muse accepts `hooks` through `-c` (R13, T053). US6 still waits on spec 003.
- A user's hook that times out under `onFailure: "block"` blocks, and the normalizer reports it as a failed hook (R13 item 7). New task T061, under review because it attributes a refusal.

**How the 52 open tasks fall.** Built now, no review and no owner decision: T001a, T006, T009 (its remaining half), T014, T047, T053, T060. Obsolete: T008, T011. Waiting on the review in `review-gate.md` (T002): T003, T004, T015, T016, T018, T020, T021, T031 to T039, T042, T043, T048, T061, and everything after them. Waiting on an owner decision as well: T027 (Q1, Q7), T044 (Q2), US4's sentence (Q5), US5's worth (Q6). Waiting on a live model turn the owner runs: T001b, T024, T030, T040, T052. Waiting on another spec: T025, T026 (001), T054, T055 (003), T059 (015). 45 remain open, T001b and T061 among them.

## After review round 1, 2026-11-16

Round 1 (`review-round1.md`, against `2a9c474`) answered D4, D6 and D8 NO-GO and six decisions GO with changes. The coordinating session, which holds this repository's architecture decisions, took the record's alternative: `onFailure: "block"` on the `PermissionRequest` handler, US3 (`defer`) and D8 (Codex hooks) leave 029 for a new follow-up spec, and the rest is amended. US6 goes with D8 because its Tervin-authored hook is the same fixed socket. `review-gate.md` holds the amended decisions, the deferred items with the review's reasons, and an answer to every numbered finding; the round 2 brief is `docs/superpowers/plans/2026-11-16-029-review-brief-round2.txt`.

What that changes below: the Design sections D4 (defer) and D6 (fixed socket) are the follow-up spec's; D3 and D5 are superseded by `review-gate.md` D1 to D5 and D7 where they differ; Q4 and Q6 went with their stories; `contracts/hook-replies.md` is now the one matrix of events, versions and replies that every sentence reads.

How the open tasks fall now: T031 to T041 (US3), T048 to T052 (US5) and T054, T055 (US6) left for the follow-up spec, listed in `tasks.md` "Deferred to a follow-up spec"; T047 and T053, done, go with them as evidence. Waiting on round 2 of the review (T002): T003, T004, T015 to T018, T020 to T022, T042, T043, T061 and the new T062. The owner decisions (Q1, Q2, Q5, Q7), the live turns (T001b, T024, T030) and the other specs (001, 015) are as the re-plan above says.

## After review round 2, 2026-11-16

Round 2 (`review-round2.md`, against `6a1c5d0`) answered D1, D5 and D9 GO, D2 and D4 GO with changes, and D3 and D7 NO-GO. The coordinating session took the record's alternative for D3: the `PermissionRequest` hook is observational, answering `no_objection` at once without the arbiter, so no hook refusal can race an outstanding `can_use_tool` approval; the veto, `deny_rule_for`, `standing_deny`, the shared action renderer and the refusal-record writer go to the follow-up spec. D7 goes there whole, and arbitration authority with it, since no remaining decision reads it. D2's panel reads the server's fired set rather than `HookRun.is_tervin`, and D4's evidence sentence says exactly which events R13 saw fire. As consequences, D1's closed set loses `permission_deny` and `deny`'s `authority`, so the client prints no stdout on any event, and US4's Ledger half (T044 to T046, Q2) follows D7. `review-gate.md` has the decisions, the deferred rows and "Round 2 findings and answers"; the round 3 brief is `docs/superpowers/plans/2026-11-16-029-review-brief-round3.txt`.

How the open tasks fall now: T018, T021's D3 half, T042 and T043 but their plugins halves, T044 to T046 and T062 left for the follow-up spec, with one test of T016. T021's `HostHooks` half moves into whichever of T026 and T029 lands first. T042's and T043's plugins halves need no review. Waiting on round 3 (T002): T003, T004, T015 to T017, T020, T022, T061. `crates/rules-engine` is no longer changed by 029.

## Technical Context

**Language/Version**: Rust 1.82 MSRV (verified on 1.97.1), TypeScript with React 19 (`ui/`), Node 20+.

**Primary Dependencies**: existing only. `agent-runtime` keeps its current dependency list (`crates/agent-runtime/Cargo.toml:8-35`: `tervin-core`, `rules-engine`, `block-engine`, tokio, serde_json, parking_lot, async-trait and others). No new crate dependency (FR-009). `agent-runtime` does not depend on `git-service` or `tervin-work` (checked).

**Storage**: none new. No SQLite schema change is planned. The Ledger (`block_engine::run`, append-only hash chain) is read, not reshaped; the one place this spec would need to reshape it is BLOCKED (see Open questions Q2). If a decision later adds a column, it takes the next free `SCHEMA_VERSION` when it lands (block-engine is at 2, `crates/block-engine/src/store.rs:39`), never a shared step.

**Testing**: `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`, `cargo fmt`, `cargo clippy`. Real Unix socket for the hook server (`start_gate`), real child process for the hook client (`run_client_capturing`, `hooks.rs:1220`), real PTY with `printf` for OSC, real temporary git repository for `WorktreeCreate`, live hosts behind `TERVIN_LIVE_CLAUDE=1` and `TERVIN_LIVE_CODEX=1` (both already used in the tree). A `TERVIN_LIVE_MUSE` variable does not exist yet; spec 003 introduces the Muse adapter and its gating variable.

**Target Platform**: macOS (only exercised platform). Unix sockets only (`#[cfg(unix)]` paths in `hooks.rs`).

**Project Type**: desktop app (Tauri host + React UI) over a Rust workspace.

**Performance Goals**: the hook client stays a connect, a write and a read (`hooks.rs:510-517`). The version probe adds one `claude --version` subprocess per launch (see research R2).

**Constraints**: a Claude Code hook answers only `deny` or nothing; never `allow` (CLAUDE.md honesty rule, Principle IV), and no `defer` in 029 (US3 is the follow-up spec's); on `PermissionRequest` it answers nothing at all (review-gate D3). The client renders every answer from a closed typed reply after checking it against its event, and prints no stdout on any event (review-gate D1). Nothing new crosses IPC as a command (FR-006), and no field is added to the approvals payload: `HoldExpiry` was dropped on 2026-11-05.

**Scale/Scope**: one adapter rewritten in place (`crates/agent-runtime/src/claude/{hooks,mod,normalize}.rs`), no rules-engine change (after review round 2), one app-side handler, one OSC arm pair, UI deadline wording and hook list, docs.

## Constitution Check

*GATE: checked before Phase 0 and again after Phase 1.*

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | Fail-closed is claimed only for `PreToolUse`, only above 2.1.295 and only after it has called in (`HookGate` keeps the fired-events set, FR-003); never for `Stop`, `SubagentStop` or `TaskCompleted`. Every new event is `Partial` until its first valid call, and "fired" is read from the server's validated set, never from a `HookRun` (review-gate D2). Version below the gate keeps the fails-open sentence. A subagent stop is never reported as a finish (review-gate D5). `PermissionRequest` is drawn observed and never answered (D3). What 029 does not change is said, not implied: a refusal's `Tervin` label, the echo's `ProviderNative` denial and today's gate sentence stay as they are until the follow-up spec (review-gate D7). |
| II Real-thing testing | Pass | Tests listed per story drive the real socket, the real client binary path, a real PTY, a real temporary git repository and live hosts behind variables. Fixtures are recorded from a live 2.1.317 run (T001), never hand-written. |
| III Consent | Pass | Nothing new leaves the machine. `.muse/hooks.json` runs only after spec 003 US4.2 consent. Tervin never writes `~/.codex/hooks.json`, a user settings file or `.muse/hooks.json`. OSC 9/99 notifications go to the notice rail and never raise a system banner (`commands.rs:1331-1333`). |
| IV Gate integrity | Pass with required reviews | Changes to what the gate answers, to a refusal's attribution, and to the worktree registry each have a written plan and a recorded Codex review before implementation (T002 the gate, `review-gate.md`, rounds 1 and 2 recorded; T027 worktree registry; T044 Ledger, now the follow-up spec's with D7). No `allow` from any hook: `tervin_never_returns_allow_so_it_can_only_tighten` walks every (event, reply) pair the client admits and finds no stdout. |
| V Out-of-process extension | Pass | Hooks are processes on a socket; nothing loads in-process. |
| VI Host neutrality | Pass | Claude-specific code stays in `claude/`. The fixed socket for Codex and Muse is the follow-up spec's. |
| VII One list | Pass | The registered events are one `const` slice in `hooks.rs`, read by `hook_settings` and by the settings test; the replies each event admits are one table, read by the client and by the never-`allow` walk. `HOOK_TIMEOUT_SECS` stays the one source of the hold; the UI reads the hold from `holds_until - created_at`, never a copy of the number. The hook list's registered and fired events are one list, `tervin_hook_events`. |
| VIII Smallest change | Pass | No new crate, no new module, no new `Capabilities` field (FR-003), one new trait in the shape of `PermissionArbiter` (FR-009). |

Post-design re-check (after data-model and contracts): unchanged, pass. Complexity Tracking is empty.

## Spec claims checked against the tree

| Spec says | Tree says | Effect |
|---|---|---|
| "registers it in `AppState::worktrees`" (US2 AS5); registry cited at `commands.rs:72-77` | The registry is `RwLock<HashMap<ThreadId, ThreadWorktree>>` at `crates/tervin-app/src/state.rs:1003` (the `commands.rs` lines are its module doc). One entry per Thread; `thread_stop` removes by Thread id (`commands.rs:5146`, removal at `:5168`), `thread_worktree` reads by Thread id (`state.rs:1532`). A second worktree for the same Thread would overwrite the Thread's own entry and lose its confinement root. | **Design change.** US2 AS5 is BLOCKED on Q1. |
| "a deny followed by a non-error `tool_result` ... is `Observed`" and SC-007 "one `Observed` row and never an `enforced_deny`" | A Ledger row is written once and never updated; the hash chain cannot survive mutation (`crates/block-engine/src/run.rs:12-18`, `crates/tervin-app/src/ledger.rs:11-13`). `TervinArbiter::decide` writes `Gate::EnforcedDeny` at the moment of the refusal (`state.rs:2614`), before any `tool_result` can arrive. | **Design change.** US4's Ledger half is BLOCKED on Q2. Superseded after review round 3: US4 AS2's events and sentence went to the follow-up spec with review-gate D7 after round 2, and the Ledger half with them; only reading the plugin list (US4 AS1) is 029's. The sentence here used to say the event half "is planned". |
| "the discovered version (`claude/mod.rs:622-629`)" | That is `discover()` probing `self.binary`. `start()` does not know a version, and a profile can pin a different binary (`binary_for`, `mod.rs:282-289`). `init.claude_code_version` arrives after spawn, too late for `--settings`. | Plan probes the launched binary before writing settings (R2). Not a contradiction. |
| `HOOK_TIMEOUT_SECS` becomes 60 (FR-001) | Spec Design authority keeps "the design's own sentence, unchanged" below 2.1.295, and that sentence is "about three and a half seconds and then fails open". | Internal tension in the spec. Carried as Q3 with a default. |
| `TaskCompleted` refuses when the Task's gates (spec 001) include observed tests | `project_gates`/`task_gates` do not exist in the tree (grep finds no `project_gates`). | US2 AS3 refusal depends on spec 001 FR-006. Until then the handler can only answer exit 0. |
| US5 `codex app-server` (spec 027), US6 `muse_echo.rs` (spec 003) | No app-server client under `crates/agent-runtime/src/codex/`; no Muse adapter and no `crates/agent-runtime/tests/muse_echo.rs`. | US5 depends on 027, US6 on 003. |
| US7 AS3 "the bell lists it (015 FR-009)" | `an_osc_777_notify_from_a_pane_lights_the_bell_and_nothing_else` is named only in `specs/015-connect-identity/spec.md:64`. | The bell assertion depends on 015; the `pane://notification` half does not. |
| `SubagentStart` "with the hook's `agent_id` as `tool_use_id`"; later `task_started` for "the same id" updates | Whether `agent_id` equals `task_started.tool_use_id` is unverified. `PermissionRequest` input carries no `tool_use_id` (`docs/research/2026-11-03-factory/host-claude.md` §2). | T001 records it; dedupe key decided from the recording (R6). |
| Strings to change: `strings.ts` (FR-007) | The 3.5 s wording also lives in `ui/src/lib/deadline.ts:8`, `ui/src/lib/store.ts:8160-8175`, `ui/src/App.tsx:337,1821`, `crates/tervin-work/src/model.rs:413-436` (`DeadlineKind::FailsOpen`, stored as `fails_open`), `crates/agent-runtime/src/runtime.rs:470`, `crates/rules-engine/src/policy.rs:380-387`, and four tests. | Scope widened in the docs tasks; the stored word `fails_open` is not renamed. |

Other cited lines were checked and hold within a few lines: `hooks.rs:55`, `:75`, `:91`, `:155`, `:328`, `:354`, `:528`, `:575`, `:603`, `:629`, `:753`; `mod.rs:297`, `:353-415`, `:842-896`, `:902-916`, `:1055-1112`, `:1144`; `normalize.rs:249`, `:322-324`, `:370`, `:505`, `:633`, `:662`, `:1049`; `runtime.rs:312-326`; `events.rs:192-199`, `:338-359`; `run.rs:133-152`; `signals.rs:207-225`, `:365`, `:454-475`; `commands.rs:1326-1342`, `:3804`, `:3974`, `:4331`; `App.tsx:831-838`; `ThreadPanel.tsx:1066` (now `:1069`, the file is moving under concurrent work); `useAgents.ts:638-657`; `strings.ts:439`; `capability_surface.rs:689`; `docs/AGENTS.md:463-502`.

## Design

These headings predate the review's numbering. The decisions under review are `review-gate.md` D1 to D9, and where the two differ the review gate is the plan.

### D1. Version gate (US1)

- `hooks.rs` gains `pub const FAIL_CLOSED_SINCE: (u32, u32, u32) = (2, 1, 295)` with its reason, and `pub fn fails_closed(version: &str) -> bool` (dotted numeric compare; anything unparseable is `false`, the under-claiming direction).
- `claude/mod.rs` factors the `--version` parse in `discover()` (`:626-639`) into one function and calls it in `start()` on `crate::path::spawn_name_for(&binary, &config.env)` before `start_gate`. One answer feeds both (Principle VII).
- `hook_settings` writes `"onFailure": "block"` on the `PreToolUse` handler only, and only when `fails_closed` (review-gate D4, `contracts/hook-replies.md`). This replaces "on every handler", superseded after review round 3: the runtime ignores the field on `Stop`, `SubagentStop` and `TaskCompleted`, and on `PermissionRequest` it is the follow-up spec's.

### D2. Hold and expiry (US1)

- `HOOK_TIMEOUT_SECS = 60` with the FR-001 reason; `HOLD_BUDGET = HOOK_TIMEOUT_SECS - 1.5 s`, doc rewritten: the margin gets the reason to the agent before the runtime's own block.
- Below 2.1.295 the hold follows Q3's default.
- No `on_expiry`: the 2026-11-05 review dropped `HoldExpiry` (an expired hold is a denial on every runtime), and the UI reads the length from `holds_until - created_at`.

### D3. One server, six events (US2)

- `HookRequest` gains the event fields recorded in T001b (data-model E1), all `#[serde(default)]`; the server validates the ones each event needs before dispatch (review-gate D2).
- `HookDecision` becomes the closed set of review-gate D1: `NoObjection` (today's silent `Defer`, renamed), `Deny { reason }`, `ProtocolError { reason }`. Never an `allow`, `ask` or `defer` arm, and nothing rendered on stdout.
- The socket reply gains the typed `reply` and keeps `exit_code` for an older client (contracts/hook-socket.md); the client checks the reply against its own event and renders stdout itself.
- `HookGate.confirmed: AtomicBool` becomes `fired: Mutex<BTreeSet<String>>` (registered event names, valid payloads only). `confirmed()` stays as "a valid `PreToolUse` fired" so `permissions()` and `capabilities()` keep their logic (FR-003), and `session_metadata()` carries the set to the panel as `tervin_hook_events` (review-gate D2, data-model E4).
- App-state events go through a new trait `HostHooks` in `runtime.rs`, the shape of `PermissionArbiter` (`runtime.rs:417-456`), injected with `ClaudeCodeRuntime::with_host_hooks` and wired in `registry.rs:133-137` beside `with_arbiter`. `tervin-app` implements it over the Task's gates after spec 001, and over `place_thread`/`add_worktree_from` and `retire_worktree` after Q1; it is written by the first of those to land.
- `PermissionRequest` is observed: validated, added to the fired set, answered `no_objection` at once, never the arbiter (review-gate D3). `standing_deny` and `deny_rule_for` went to the follow-up spec with the veto after round 2.
- Subagent and stop events: review-gate D5. One record per subagent, exact key from T001b or no hook-route lifecycle event, a finish only from a completion signal.

### D4. Defer (US3): deferred to the follow-up spec

Round 1 findings 1 and 2 (`review-round1.md`); `review-gate.md` "Deferred to a follow-up spec".

### D5. Plugins (US4)

`Normalizer` reads `init.plugins` into a new `SessionMetadata.plugins: Vec<String>` (`#[serde(default)]`); no sentence reads it (Q5). The rest of US4, review-gate D7 and the Ledger row (Q2), went to the follow-up spec after review round 2.

### D6. Codex and Muse fixed socket (US5, US6): deferred to the follow-up spec

Round 1 findings 9 and 10; `review-gate.md` "Deferred to a follow-up spec". The probes T047 and T053 are done and are the follow-up spec's evidence.

### D7. OSC 9 text and OSC 99 (US7)

`parse_osc9` returns `Notification { title: "", body }` for anything whose first field is not `4` and is non-empty. OSC 99 needs state across sequences, and `signals::parse` is stateless, so `signals.rs` gains a small `Osc99` accumulator (keyed by `i`, bounded) held by `ChunkAssembler` (`crates/terminal-core/src/pty.rs:440-476`), which already lives per pane. Nothing new crosses IPC.

## Open questions

Carried from the spec ("Decisions for the owner"), with the spec's default:

- **Q-A** `HOOK_TIMEOUT_SECS` = 60. Default: 60, as FR-001 proposes. A different hold changes one constant and the sentence that reads it.
- **Q-B** D:492, D:937, D:1025 state "three and a half seconds" and "fails open". Default: the slot reads the constant and the verb after this lands; the owner updates the design file in Claude Design; the product does not wait.

The spec has no `[NEEDS CLARIFICATION]` markers. Raised by planning against the tree; not resolved here:

- **Q1 (BLOCKS US2 AS5, SC-004)**: the worktree registry holds one worktree per Thread. Options: (a) key the registry by worktree path with the Thread id as a field; (b) a second registry for host-requested worktrees that also widens confinement; (c) answer `WorktreeCreate` with exit 1 and the sentence until a decision, so Claude falls back to its own behaviour, which recreates the `.claude/worktrees/` manager this story exists to prevent. Default: none chosen; confinement is a security boundary and the choice needs Claude's decision and an adversarial review (T027).
- **Q2 (BLOCKS US4 Ledger row, SC-007; both went to the follow-up spec with review-gate D7 after round 2, and Q2 is asked there)**: the Ledger cannot turn an `enforced_deny` row into `observed`. Options: (a) defer writing a hook refusal's row until the turn ends or the `tool_result` arrives, which changes the "two moments" rule in `ledger.rs`; (b) append a second `Observed` row with `parent_id` naming the refusal (two rows, contradicts SC-007); (c) leave the row and draw the overrule from Thread events at read time (row stays `enforced_deny`, contradicts SC-007). Default: none chosen; the Ledger seal is Principle IV territory (T044).
- **Q3**: below 2.1.295, does the hold stay 5 s / 3.5 s (Design authority "the design's own sentence, unchanged") or become 60 s / 58.5 s (FR-001 unconditional)? Default for planning: keep 5 s / 3.5 s below the gate so the design sentence stays true, and 60 s at or above it; the constant becomes a function of the version. Owner confirms.
- **Q4**: moved to the follow-up spec with US3 (what the re-fired `PreToolUse` reaches after `defer` and a person's allow).

Raised by the 2026-11-16 re-plan (research R13):

- **Q5 (BLOCKS US4's sentence and Ledger sub)**: every 2.1.325 session lists four built-in plugins (`path: "builtin"`, `source: "<name>@builtin"`). Options: (a) name only plugins whose `source` does not end in `@builtin`, which assumes a built-in never overrules a hook, unverified; (b) name every plugin and say a built-in is among them, which makes the sentence permanent; (c) drop the sentence until an overrule has been observed (US4 AS2's event is evidence; a plugin list is not). Default: none chosen.
- **Q6**: moved to the follow-up spec with US5 (whether a Codex gate the user must arm by hand in `codex`'s `/hooks` is worth building beside 027's approvals). Its evidence stays in R13.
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
crates/agent-runtime/src/claude/hooks.rs       version gates, events, dispatch, typed replies, client check and render
crates/agent-runtime/src/claude/mod.rs         version probe at launch, permissions(), capabilities(), gate sentence
crates/agent-runtime/src/claude/normalize.rs   init.plugins, subagent records, timed-out-hook recogniser
crates/agent-runtime/src/runtime.rs            SessionMetadata.plugins and tervin_hook_events, HostHooks trait (with T026 or T029)
crates/agent-runtime/src/registry.rs           with_host_hooks wiring
crates/agent-runtime/tests/fixtures/claude-hooks/   recorded stdin per event (T001a landed, T001b to come)
crates/tervin-app/src/state.rs                 HostHooks impl (with T026 or T029)
crates/tervin-app/src/commands.rs              WorktreeCreate/Remove over place_thread/retire_worktree (BLOCKED on Q1)
crates/tervin-work/src/model.rs                DeadlineKind doc only
crates/terminal-core/src/signals.rs            OSC 9 text, OSC 99 accumulator
crates/terminal-core/src/pty.rs                ChunkAssembler holds the accumulator
ui/src/lib/{api,deadline,store,strings}.ts     hold wording (landed), plugins and hook events on the metadata type
ui/src/components/ThreadPanel.tsx              hook list: fired / registered, not consulted yet
docs/AGENTS.md, docs/ARCHITECTURE.md           hold-and-deny, version gate, new module row
```

**Structure Decision**: existing crates only and no new module, so no ARCHITECTURE.md row. The one new module this plan once named, `host_hooks.rs`, went with US5 and US6 to the follow-up spec.

## Complexity Tracking

None.
