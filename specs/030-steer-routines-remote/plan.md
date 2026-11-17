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

8. **Converged on 2026-11-17 against `74c3a12`** (waves 0, 1 and 3 merged). What the merged
   waves made false, and what this branch did about it:
   - `send_input` returns `Result<Sent>`, not `Result<()>` (`runtime.rs:125-132`), so
     `AgentSession::steer` returns `Result<Sent>` too, and its default refusal is
     `Dispatch { NotSent }` around the adapter's `steer` sentence.
   - Spec 027 built the Codex app-server and already steers a prompt sent mid-turn from
     `send_input` (`1acb9d15`, `codex/app_server.rs` `steer_into`), with the
     `activeTurnNotSteerable` fixture (`steer-refused`). This branch adds the `steer` override
     beside it; `send_input` still steers (Q6).
   - Spec 003 built Muse, unregistered (`e1a0f852`). MSP's `turn/steer` result carries no
     `disposition` (Muse 1.4.20 schema, sha256 `70c91759…`, `TurnSteerResult {commandId, status,
     turnId}`); `disposition` belongs to `turn/start`. So Muse's `steer` rises on the steered
     prompt's own user message, `Item.steered: true`, which is the host saying it landed, and
     not on a `disposition`. Muse's `turn_active` now reads the turn Muse named in
     `turn/started` until `turn/completed`; it was always `false`.
   - `dispatch_prompt` lives in `crates/agent-runtime/src/runtime.rs`, not `commands.rs`, so the
     ACP, Codex and Muse peers in `crates/agent-runtime/tests/` exercise both of its branches;
     `thread_send` (`commands.rs:5428`) calls it. `steer_dispatch.rs` was not created.
   - The composer's send is ⌘⏎ (`lib/editing.ts:509`), not Enter, so the sentences say ⌘⏎.
     The Claude sentence is not "Queued by Claude Code for its next turn": nothing has observed
     when Claude reads a mid-turn prompt (T011 is the observation), so it says the prompt goes
     into the same conversation without stopping the turn, which `claude/mod.rs:344-351`
     already states.
   - Spec 029 landed `onFailure: "block"` (`cb4dd617`): on Claude Code 2.1.295 or later a hook
     that cannot reach Tervin denies, and the hold is 60 seconds (`hooks.rs:90-124`). US2.5's
     sentence ("fails open after about 3.5 s") is true only of an older `claude`. Q2 is restated.
   - Decision 3 was taken on 2026-11-07 (spec.md US3): the socket is deny-only until a
     confirmation an agent cannot give is designed and reviewed as its own change. Q3 is closed;
     the grant refusals (digest, `interceptable`, High) belong to that change, not this one.
   - The owner decided on 2026-11-14 (road plan, spec 040) that one access rule covers every
     control-socket verb: processes started in a Tervin pane by default, widened in Settings.
     040 is not built; the two US3 verbs take that rule when it lands.
   - `claude --help` on 2.1.326 (read 2026-11-17) still lists no `--channels`; T043 stays blocked.
   - The Agents surface has its own composer (`components/ThreadPanel.tsx:767-768`); it is
     unchanged, and a steer there is not in this spec.

## Protected surfaces: exactly what changes

`CLAUDE.md` protects the rules engine's policy, approvals and audit; the ledger's seal; the SQLite
schemas; the IPC command surface; the shell-integration hooks. Two groups of tasks touch one, each
with one brief. US1 touches none: `Capabilities.steer` is a field of a type existing replies
already carry, `thread_send`'s arguments are unchanged, and no command was added.

### A. The approvals and audit path (US3: T033 to T042). Brief: `docs/superpowers/plans/2026-11-17-030-review-brief-approvals.txt`

1. `commands::resolve_request(state, request_id, outcome)` (`commands.rs:2953`) gains a fourth
   parameter, `actor: &str`, written into the two `append_audit` rows (`:2990`, `:3010`) in place
   of the literal `"user"`. Nothing else in the function moves: the once-only refusal,
   `confirm_high_risk`, `RulesEngine::resolve` and `holds.release` are as they are. Every existing
   caller passes `"user"`: `rules_resolve` (`:2926`), `answer_from_banner` (`:3253`),
   `macos::menu_bar` (`macos.rs:1484`), and the test calls in `tests/approval_decision_path.rs`
   and `tests/menu_bar_extra.rs`.
2. `tervin ctl list-approvals` (reads, ungated like the five read verbs): each request in
   `RulesEngine::pending_requests()` (`policy.rs:830`) projected by a new
   `disclosure::approval_row` onto exactly `id`, `action`, `kind`, `risk` (the level only),
   `reason`, `deadline` (`waits`, or `holds_until`), `created_at`, `interceptable`, and `digest`
   (lowercase hex SHA-256 of `action`). No audit row. `ApprovalRequest` is never serialised whole.
3. `tervin ctl answer {request_id, outcome, tool}` (acts): `outcome` must be `deny`. `allow_once`,
   or any other word, is refused with a sentence before anything is read or decided, naming
   decision 3. A denial runs `resolve_request(state, id, Deny, actor)` with
   `actor = ActionContext::external(tool, project_root).actor` (`policy.rs:337`), which composes
   `external tool “<tool>”`. The `CtlDeps` (`ctl.rs:224`) closure that reaches it takes a request
   id and an actor and no outcome, so a grant cannot be expressed on the socket at all.
   `CtlDeps::for_state` (`:251`) gains the emitter that tells the window the request is gone, and
   `ApprovalResolved` (`api.ts:2334`) gains `via: string | null`.
4. Two `CTL` rows and two verb constants in `cli.rs` (beside `VERB_LIST_RUNS`, `:59`; `CTL` at
   `:208`), the client in `ctl.rs`, and the verb counts in `ctl.rs`'s header, `docs/AGENTS.md`
   ("nine verbs", `:1028`), `docs/ARCHITECTURE.md` and SECURITY.md's "Driving Tervin from outside
   it", which gains the two verbs and the edge they put text across (below).
5. `LaunchOptions.channel_relay: CapabilityLevel` (`runtime.rs:817`, serde default
   `Unsupported`), set by Claude's discovery from one `claude --help` read; copied onto
   `LaunchProfile` (`work.rs:3709`); the launch modal draws the reason and no switch. Nothing
   passes `--channels` (T043) or `--remote-control` (never).
6. Not protected, and waiting on items 2 and 3: the sheet's "Answerable from" row
   (`ApprovalSheet.tsx`, from `api.ctlStatus`, `api.ts:5299`) and the toast "Refused via <tool>.
   Recorded in the audit." (`App.tsx:722`).

### B. The board schema and the IPC surface (US2: T017 to T024). Brief: `docs/superpowers/plans/2026-11-17-030-review-brief-routines.txt`

Every item waits on spec 012 T032 creating `automations` behind 012's own review (012 T002,
item g); this is 030's increment on top of it.

1. A board schema step after 012's (`SCHEMA_VERSION` is 5, `tervin-work/src/store.rs:53`; never a
   shared step): `automations.kind`'s CHECK gains `schedule` and `event`, which in SQLite is a
   table rebuild; columns `config_json`, `owner_name`, `owner_email`, `last_fired_at`,
   `last_fire_sub`; and `routine_fires (id, routine_id, fire_key, fired_at, outcome CHECK IN
   ('launched','refused','failed','missed'), reason, task_id, thread_id)`. Store methods: take a
   `(routine_id, fire_key)` in one transaction, append a fire's rows, read rows in a window.
2. IPC: `automation_delete {id}` and `automation_fire_now {id} -> FireReport`, each with an
   `invoke()` caller; 012's `automation_save` accepts `schedule` and `event` and refuses an
   unparsable config or a host whose gate does not hold with nobody present.
3. The launch path: `PreparedLaunch` (`work.rs:3871`) gains a private `actor`, `Actor::Human` from
   `preview_launch` (`:3945`), and `by_routine(name)` sets `Actor::Trigger { name }`;
   `attempt_launch` writes it at `:4417`; `task_launch`'s body after `launches.take` (`:5053`)
   becomes `launch_prepared`, which a press and a fire both run. The Ledger seal does not change:
   `Actor::Trigger` is already in the sealed vocabulary and already filed for a `Run` trigger's
   command (`ledger.rs:627`).
4. How the window learns a Thread was a routine's, for "waiting since 02:14, nobody was present"
   (T025, T026). Default: a `launched_by` field on `thread_info`'s reply.
5. Which hosts a routine may use (research R6). Written before 027, 029 and 003 landed. Today
   ACP declares `native_permission_bridge: Supported` at the adapter level; the Codex app-server
   parks a request and declares `Partial` until a session confirms one; Muse parks and is
   unregistered; Claude Code from 2.1.295 denies an unanswered hook after 60 seconds. Default:
   R6 as written, adapter-level `Supported` only, which admits ACP alone.

### C. The Ledger seal (FR-010, T044). No brief

Waits on spec 016's decision 3 (`decided_by`), and is reviewed inside that seal change as one
review, not two. No brief is written, because what it reviews is not in the tree.

## What crosses the machine's edge

SECURITY.md: "Nothing leaves your machine that you did not attach", and no listening port. US1
adds no path: a steer carries the prompt the person typed to the host the Thread already runs, as
`send_input` does. The paths this spec opens or leans on, none of them built here:

1. **`list-approvals` puts a held request's text where a bridge can send it.** The action is a
   command line or a tool's summarised input and can carry a path or an inline secret. Tervin's
   process sends nothing; any process that can connect to `ctl.sock` (external control on, and
   after 040 the access rule) can read it, and a bridge the person runs may forward it off the
   machine. The text is already on disk in the `requested` audit row (`state.rs:2662-2666`).
2. **`answer` accepts a decision that came from outside the machine**, relayed by that bridge.
   Deny-only: the outside can refuse and cannot grant. The audit names the tool as a self-report.
3. **Claude Code's `--channels` relay** (T043, blocked): Claude's own channel server would send
   permission prompts to a third-party channel and take answers there. It leaves through Claude's
   process; Tervin would pass the flag only on a per-session switch. Not listed by 2.1.326.
4. **`--remote-control`** is never passed.
5. **A routine's fire** runs the launch's `git fetch --all` (the existing `git-service` row) and
   starts an agent that sends the Task's composed prompt to its provider with nobody pressing, as
   a trigger's `start a Thread` does. Saving the routine is the attaching; the Task's text is
   whoever filed it.
6. **An event routine** turns a GitHub check's name, URL and conclusion, read by 015's poll (015's
   outbound row), into a Task body that becomes that prompt: outside input, sent on unattended.
7. **015's "Approval requested" post** (US2.3) leaves through 015's connector when a routine's
   request parks. Its fields are 015's to state.

## Decisions (all questions are closed)

**The owner's answers, 2026-11-17**, in the owner's words "Accept all six":

1. **Q1 (spec decision 1)**: a routine's event row is tagged `event`. (Event routines are
   deferred, Deferred D1; the tag stands for when they return.)
2. **Q2 (spec decision 2)**: a routine may not launch Claude Code. Only an adapter declaring the
   needed capability, `native_permission_bridge: Supported`, qualifies; that is ACP today.
3. **Q4 (spec decision 4)**: the New routine sheet and the "Routine outcomes" Insights section are
   composed from the component sheet.
4. **Q5**: 030 does not create the `automations` table itself if 012 has not. Since 012's review
   round 1 (`5411fc16`, its D7) 012 creates no shared table: its board rules are a `board_rules`
   table of its own. 030's routines are a `routines` table of 030's own (the coordinating session,
   below), so this answer holds by construction: 030 duplicates nothing of 012's.
5. **Q8**: the paid live Claude steer run, T011, is not run.
6. **Q3's follow-on**: the socket grant confirmation is its own later change (T051), not this
   spec. (Q3 itself was closed by the owner on 2026-11-07: deny-only until a confirmation an agent
   cannot give, Touch ID or the window, is designed and reviewed as its own change.)

**The coordinating session's answers, 2026-11-17, recorded as its own:**

- **Q6**: `dispatch_prompt` stays the one place a prompt is routed. 027's `send_input` steering
  remains as built; `steer` sits beside it. T016b is closed with nothing to build.
- **Q7**: the relay's absence is a `Capabilities` field, `channel_relay`, with an `Unsupported`
  reason, because a capability row is where Tervin states what it cannot do. It is not on
  `LaunchOptions`. (Part A item 5.)
- **Routines' table** (after 012's D7): routines get a table of their own, `routines`, created by
  030's own board schema step. The step's number is fixed when the first of 012, 030 and 031
  lands.

**The coordinating session's rules, 2026-11-17, recorded as its own:**

- **Converge by narrowing.** Where a finding can be met by more mechanism or by taking a feature
  out of 030, take it out, unless that leaves a story with nothing. Each removal is in "Deferred"
  below, with the finding as its reason.
- **At most three review rounds per surface.** Agreed by the owner and the coordinating session on
  2026-11-17. Round 1 of both surfaces is on record (`23500d7f`).
- **Approvals part A**: meet round 1's two requirements as worded. A denial whose source is
  external is attributed in its reason, and the request carries `thread_id`.
- **Routines**: preserve existing board rows; make a durable fire claim before any launch; share
  preparation with the runtime attachment. If sharing preparation means rewriting the Task launch
  path, narrow routines to what reuses `PreparedLaunch` as it is.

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

| Slice | State on 2026-11-17 | Blocked by |
|---|---|---|
| US1 core, Claude, ACP, codex exec, local, composer | Built on this branch | none; T011 is not run (owner, Q8) |
| US1 Muse steer | Built on this branch, against 003's peer | Muse is registered by 003 T002 |
| US1 Codex app-server steer | Built on this branch, beside 027's | none; Q6 keeps `send_input` steering |
| US3 socket verbs, deny-only, sheet row, relay probe | Not built | brief A; the coordinating session runs it |
| US3 `decided_via` (FR-010) | Not built | 016 decision 3, then one seal review with it |
| US2 schedule routines | Not built | 012 FR-009 and its review; brief B; 016 E4 panel for the rows |
| US2 event routines | Not built | 015 poll; Q1 |
| US4 | Not built | 011 FR-001 and FR-005 (wave 2, not in this base); US2 |

## Complexity Tracking

No Constitution violations.
