# Implementation Plan: Steer, routines and remote answering

**Branch**: `030-steer-routines-remote` | **Date**: 2026-11-04 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/030-steer-routines-remote/spec.md`

**Line numbers**: read on 2026-11-04 and 2026-11-05 while other features were being edited in the same working tree (`runtime.rs`, `api.ts`, `strings.ts`, `local/mod.rs`, `codex/runtime.rs` moved during planning). Every line is given beside a symbol name; locate by the name.

## Summary

Four stories. US1 adds `Capabilities.steer`, a refusing default `AgentSession::steer`, one host
dispatch in `thread_send`, and three composer sentences; every adapter in the tree declares
`Unsupported` with its own reason, and Muse (003) and the Codex app-server (027) add the two
`turn/steer` implementations when they land. US2 stores schedule routines in a `routines` table of
030's own (012 keeps its board rules in its own `board_rules`, 012 D7), claims each routine's local
date durably before anything launches, and fires through the Task launch's own two halves,
`prepare_launch` and `launch_prepared`, moved out of `launch_preview` and `task_launch` unchanged,
with `Actor::Trigger { name }` and no gate answered. Event routines, fire-now, delete and the
unattended deadline sentence are deferred ("Deferred"); the Settings rows wait on 016 E4. US3 adds `tervin ctl list-approvals` and `tervin ctl answer` over the
existing socket, threads an actor through `resolve_request`, takes `deny` only (decision 3's
default), states the relay's absence as `Capabilities.channel_relay` from one bounded
`claude --help` read, and draws "Answerable from" on the approval sheet. A socket denial's reason
names the tool, and each listed request carries its `thread_id` (round 1). US4 adds a
routine-outcomes series and section, blocked on 011 and US2.

Research: [research.md](research.md). Entities: [data-model.md](data-model.md). Contracts:
[contracts/](contracts/). Validation: [quickstart.md](quickstart.md).

## Technical Context

**Language/Version**: Rust (MSRV 1.82, verified on 1.97.1), TypeScript with React 19.

**Primary Dependencies**: Tauri (host), tokio, rusqlite through `tervin-work`'s store, `sha2 0.11.0`
(already in `crates/tervin-app/Cargo.toml:62`), `chrono` with `chrono::Local` (already used in
`crates/tervin-app/src/daemon.rs:811`). No new dependency.

**Storage**: the board SQLite file (`crates/tervin-work/src/store.rs`, `SCHEMA_VERSION = 5` at
`:53`) for routines and fires, in 030's own step of three `CREATE TABLE`s that alters no existing
table, numbered when the first of 012, 030 and 031 lands; the workspace store
(`crates/block-engine/src/store.rs`, `SCHEMA_VERSION = 2`) is unchanged except through the seal
change of FR-010, which is blocked on 016.

**Testing**: `cargo test --workspace --no-fail-fast` with real pipes (ACP python fixture peer,
`AcpRuntime::custom`, as `crates/tervin-app/tests/task_launch.rs` does), a real Unix socket
(`crates/tervin-app/tests/external_control.rs`), real temporary git repositories; vitest dom tests
for the composer, the approval sheet and Settings.

**Target Platform**: macOS desktop `.app`; Linux and Windows not claimed.

**Project Type**: desktop app (Rust workspace and React UI).

**Performance Goals**: the schedule tick is 30 s (`ROUTINE_TICK`, research R7) and does a SQLite
read only; a fire launches at most `ROUTINE_LAUNCHES_PER_FIRE` Tasks (10, D:1449's number; 012
D8 leaves the launch guard to 030), and a routine fires at most once per local date.

**Constraints**: no listener and no outbound site (SC-004, `nothing_leaves_this_machine.rs`
unchanged); a fire needs the window; `.tervin/` never defines a routine; no gate is answered by a
routine; nothing merges.

**Scale/Scope**: one window, a handful of routines per project, tens of Tasks per fire at most.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design (below).*

| Principle | How this plan meets it | Status |
|---|---|---|
| I Honesty | `steer` is `Partial` until a steer was observed, `Supported` only after; every `Unsupported` carries a reason; the relay row is `Unsupported` while Tervin passes no `--channels`, and says whether `--help` was read; a relayed answer is `observed`; `held` and the routine counts have no denominator | Pass |
| II Real thing | ACP python peer over a real pipe for steer refusal, routine launch and socket deny; real socket for ctl; real temp git repos for routine worktrees; live Claude test behind `TERVIN_LIVE_CLAUDE=1`, not run by the owner's choice (T011); Muse and Codex tests use 003's and 027's hand-written peers | Pass |
| III Consent | `list-approvals` serves fields only, through `crate::disclosure`; no scrollback, files or environment; `.tervin/` cannot schedule; nothing sent to a pane | Pass |
| IV Gate integrity | `resolve_request` gains an actor (approvals and audit path), the ctl verbs, the board schema step, `routine_save` and `routine_list`, and the `decided_via` seal field each have a written plan and a Codex design review before code (at most three rounds per surface); socket `allow_once` refused by default; a routine never answers a gate | Pass, with review tasks |
| V Out of process | the bridge is the user's own process on the socket; Tervin ships no bot and no listener | Pass |
| VI Host neutrality | `steer` is a capability every adapter declares; host-specific wording lives in each adapter; routines refuse by capability, not by host name, quoting the host's own capability sentence | Pass |
| VII One list | `entries()` and `CAPABILITY_IN_PROSE` and the UI mirror move in one commit; ctl verbs come from `cli::CTL`; routines have one table and one command pair, and board rules are 012's, a different thing in a different table (012 D7); a press and a fire run the same two launch functions | Pass |
| VIII Smallest change | no new IPC for steer; no `attempt_launch` signature change; no new crate; `channel_relay` is one more capability row (Q7) | Pass |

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

9. **Spec 012's review round 1 changed what 030 builds on** (`5411fc16`, on
   `wave-4-012-coordinator`, 2026-11-17). 012 no longer creates a shared `automations` table: its
   board rules are a `board_rules` table of 012's own, with one action (moving a card) and no
   `kind` column, shared with nothing (012 D7). 012 D8 leaves the per-minute guard on launches to
   030. So routines wait on no 012 table: they are a `routines` table of 030's own (the
   coordinating session), and the spec's "a row of 012's `automations`" (spec.md US2, FR-004) is
   corrected. Nothing of 012's is read, altered or shared by 030.

## Protected surfaces: exactly what changes

`CLAUDE.md` protects the rules engine's policy, approvals and audit; the ledger's seal; the SQLite
schemas; the IPC command surface; the shell-integration hooks. Two groups of tasks touch one, each
with one brief. US1 touches none: `Capabilities.steer` is a field of a type existing replies
already carry, `thread_send`'s arguments are unchanged, and no command was added.

### A. The approvals and audit path (US3: T033 to T042). Briefs: `docs/superpowers/plans/2026-11-17-030-review-brief-approvals.txt` (round 1), `…-approvals-round2.txt` (round 2)

Round 1 (`reviews/approvals-review-round1.md`): part A NO-GO for two P2s, the relay probe GO.
Amended on 2026-11-17; each round 1 finding and where it is met is listed after the items.

1. `commands::resolve_request(state, request_id, outcome)` (`commands.rs:2953`) gains a fourth
   parameter, `actor: &str`, written into the two `append_audit` rows (`:2990`, `:3010`) in place
   of the literal `"user"`. Nothing else in the function moves: the once-only refusal,
   `confirm_high_risk`, `RulesEngine::resolve` and `holds.release` are as they are. Every existing
   caller passes `"user"`: `rules_resolve` (`:2926`), `answer_from_banner` (`:3253`),
   `macos::menu_bar` (`macos.rs:1484`), and the test calls in `tests/approval_decision_path.rs`
   and `tests/menu_bar_extra.rs`. The parameter is an unrestricted `&str`; its only non-`"user"`
   caller is item 3's closure, whose actor comes from `ActionContext::external`, which never
   yields an empty string (`policy.rs:337`).
2. `tervin ctl list-approvals` (reads, ungated like the five read verbs): each request in
   `RulesEngine::pending_requests()` (`policy.rs:830`) projected by a new
   `disclosure::approval_row` onto exactly `id`, `thread_id` (nullable, `ApprovalRequest.thread_id`,
   `policy.rs:388`), `action`, `kind`, `risk` (the level only), `reason`, `deadline` (`waits`, or
   `holds_until`), `created_at`, `interceptable`, and `digest` (lowercase hex SHA-256 of
   `action`). `thread_id` is served so two Threads holding the same command can be told apart and
   joined to `list-threads`; it is an id, and no scrollback comes with it (round 1 P2, item 3). No
   audit row. `ApprovalRequest` is never serialised whole.
3. `tervin ctl answer {request_id, outcome, tool}` (acts): `outcome` must be `deny`. `allow_once`,
   or any other word, is refused with a sentence before anything is read or decided, naming
   decision 3. A denial runs `resolve_request(state, id, Deny { reason }, actor)` with
   `actor = ActionContext::external(tool, project_root).actor` (`policy.rs:337`), which composes
   `external tool “<tool>”`, and `reason = "Refused by <actor> over Tervin's control socket."`.
   The reason is built inside the closure, never left to the engine's default "Denied by the
   user." (`policy.rs:771`), so the audit `decided` row's `reason` and the sentence the arbiter
   hands the runtime name the tool and never a person (round 1 P2, item 1). Whether the agent
   reads it is per host (round 2, P3): Claude Code is handed it as written by its permission
   prompt, and after "Denied by Tervin Rules:" by its hook; an ACP agent reads it on a refused
   `terminal/create` or file write, and an ACP permission reply carries only the option
   chosen, so T036 asserts it on `terminal/create`. The `CtlDeps` (`ctl.rs:224`) closure that reaches it takes a request id and an actor and no outcome, so a
   grant cannot be expressed on the socket at all, and its body can construct only a denial.
   `CtlDeps::for_state` (`:251`) gains the emitter that tells the window the request is gone, and
   `ApprovalResolved` (`api.ts:2334`) gains `via: string | null`. The emitter fires only for a
   `denied` result: an `unknown` (answered elsewhere) or a refused outcome emits nothing. Every
   existing producer of `ApprovalResolved` sends `via: null`. The request has no `digest` field:
   a refusal of an altered request still refuses, and T051 brings the digest with grants.
4. Two `CTL` rows and two verb constants in `cli.rs` (beside `VERB_LIST_RUNS`, `:59`; `CTL` at
   `:208`), the client in `ctl.rs`, and the verb counts in `ctl.rs`'s header, `docs/AGENTS.md`
   ("nine verbs", `:1028`), `docs/ARCHITECTURE.md` and SECURITY.md's "Driving Tervin from outside
   it", which gains the two verbs, the edge they put text across (below), and the two limits round
   1 named as P3: any process the socket admits can deny any Thread's held request, and the
   `tool` name is the caller's own claim, stored as sent with any control or bidirectional
   characters in it, so it is a label and not an identity.
5. The relay's absence is `Capabilities.channel_relay` (Q7, the coordinating session's answer;
   round 1 found `LaunchOptions` an appropriate home, and this moved it). Claude's discovery
   reads `claude --help` once, bounded in time and bytes, and keeps the result on the runtime, so
   `capabilities()` and `discover()` give the same answer until the next discovery. The level is
   `Unsupported` in every case while Tervin passes no `--channels` (T043), and the reason says
   which case it is: the help was read and lists no `--channels`; the help was read and lists it,
   and Tervin starts Claude Code without it; or the help was not read or did not answer, which
   says nothing about the flag. A Claude session's own set says Tervin started it without the
   flag. Every other adapter, `generic_terminal()` and `unknown()` declare the field too. The
   reason is drawn on each adapter's row in Settings › Bridge › Adapters, which is where a
   runtime's own account of itself is drawn; nothing is drawn in the launch modal until T043
   gives it a switch. Nothing passes `--channels` (T043) or `--remote-control` (never). **Built
   on this branch** (T041, T042, `e7834b1f`): no protected surface, the same argument as `Capabilities.steer`
   (a field of a type existing replies already carry; no command added or changed).
6. Not protected, and waiting on items 2 and 3: the sheet's "Answerable from" row
   (`ApprovalSheet.tsx`, from `api.ctlStatus`, `api.ts:5299`) and the toast "Refused via <tool>."
   (`App.tsx:722`), whose verb opens the audit. Not "Recorded in the audit": the insert's error is
   discarded before the hold is released (`commands.rs:3010`), so the sentence could be false
   (Deferred D1).

**Round 1's findings, and where each is met:**

| Round 1 | Rank | Met by |
|---|---|---|
| 1. Denial reason names a person ("Denied by the user.") | P2 | item 3: the closure builds the reason naming the tool |
| 1. Display names keep control and bidi characters | P3 | item 4: documented as a label, not sanitised (Deferred D2) |
| 1. `actor: &str` could be empty from a future caller | P3 | item 1: stated; the one new caller cannot pass one |
| 2. Contract still describes grants conditionally | P3 | `contracts/ctl-approvals.md` rewritten deny-only |
| 3. "Already on disk" covers the action text only | P3 | edge item 1 narrowed |
| 3. No `thread_id` in the row | P2 | item 2 |
| 4. Cross-Thread denial is real authority; 040 does not isolate Threads | P3 | item 4 and edge item 2 state it; not waiting on 040 |
| 5. Emit only for `denied`; `via: null` elsewhere | P3 | item 3 |
| 5. "Recorded in the audit" is stronger than the write | P3 | item 6, Deferred D1 |
| 6. Bounded probe, cached, failed read distinct from absence | P3 | item 5, built (T041, T042) |
| 7. Help probe missing from the inventory | P3 | edge item 4 |
| 7. "No file contents or environment" means no additional read | P3 | edge item 1 |
| 7. A relay could approve as well as deny | P3 | edge item 3 |

### B. The board schema, the launch path and the IPC surface (US2: T017 to T024). Briefs: `docs/superpowers/plans/2026-11-17-030-review-brief-routines.txt` (round 1), `…-routines-round2.txt` (round 2), `…-routines-round3.txt` (round 3, the last)

Round 1 (`reviews/routines-review-round1.md`): NO-GO until the plan specifies preservation of
existing board rows, a durable pre-launch fire claim, and shared preparation with runtime
attachment. Amended on 2026-11-17, after 012's D7 (claims item 9) and by narrowing: event routines,
fire-now, delete and the unattended deadline sentence are out (Deferred D3 to D6). Each round 1
finding and where it is met is listed after the items.

Round 2 (`reviews/routines-review-round2.md`): NO-GO on two P2s, fire-time admission not bound to
the prepared runtime and a committed claim that a system crash can erase under the board's
`synchronous=NORMAL`, with three P3s. Amended on 2026-11-17 for round 3 by the coordinating
session's decisions: admission runs on the `PreparedLaunch` that is launched (item 5), and the
claim's commit is synchronised (item 2.2). Round 3 is the last round under the three-round cap; a
P2 still open after it defers routines out of 030 with that finding as the reason. The round 2
findings and where each is met are listed after the round 1 table.

1. **The schema step: three new tables, nothing altered.** One board step, its number fixed when
   the first of 012, 030 and 031 lands (5 today, `tervin-work/src/store.rs:53`; never a shared
   step), an `Upgrade::Sql` run in the step's immediate transaction with the version stamp
   (`store.rs:722`, rechecked under the write lock at `:742`):

   ```sql
   CREATE TABLE routines (
     id TEXT PRIMARY KEY, project_root TEXT NOT NULL, name TEXT NOT NULL,
     config_json TEXT NOT NULL,          -- a ScheduleConfig; a row that does not parse never fires
     owner_name TEXT, owner_email TEXT,  -- git identity at save; NULL is "no git user.name"
     enabled INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
   CREATE TABLE routine_fires (
     id TEXT PRIMARY KEY,
     routine_id TEXT NOT NULL,           -- no foreign key: a fire outlives its routine
     routine_name TEXT NOT NULL,         -- the name at the claim, so history stays named
     fire_key TEXT NOT NULL,             -- the local date, YYYY-MM-DD
     claimed_at TEXT NOT NULL, ended_at TEXT,
     outcome TEXT NOT NULL CHECK (outcome IN ('claimed','fired','refused','missed')),
     reason TEXT,                        -- for 'refused' and 'missed'
     left_over INTEGER,                  -- ready Tasks beyond the per-fire cap, at the fire
     UNIQUE (routine_id, fire_key));
   CREATE TABLE routine_fire_tasks (
     fire_id TEXT NOT NULL REFERENCES routine_fires(id),
     task_id TEXT NOT NULL,
     outcome TEXT NOT NULL CHECK (outcome IN ('launched','refused','failed')),
     reason TEXT, thread_id TEXT,
     PRIMARY KEY (fire_id, task_id));
   CREATE INDEX routines_project ON routines(project_root);
   ```

   **Existing rows are preserved by construction** (round 1, P2 1): the step creates and never
   alters, copies or rebuilds a table, so every row of every table a board at the previous
   version holds, 012's `board_rules` included if 012 lands first, is what it was. No `kind`
   column and no CHECK to widen: every row is a schedule, and the Settings tag is constant until
   event routines return (Deferred D3), when an `ADD COLUMN kind TEXT NOT NULL DEFAULT 'schedule'`
   rewrites no row. `last_fired_at` and `last_fire_sub` are not stored: the sub is composed at
   read from the routine's newest fire and its Task rows. Test:
   `a_board_written_at_the_previous_schema_keeps_every_row_of_every_table`, which reads every
   table of a board written at the previous version, with a row in each, before and after
   opening it, and compares them row for row, then `PRAGMA integrity_check` and
   `PRAGMA foreign_key_check`.

   **A fresh board gets them too** (round 2, P3). A fresh file runs no step:
   `version_to_upgrade_from` reads an unstamped file as already at `SCHEMA_VERSION`
   (`store.rs:655`), so the step never runs on it and the current-schema batch creates every
   table. The three tables and the index are therefore written twice, as the step and as `CREATE
   TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` in the batch, which is the rule the
   migration's own comment states for a table a step adds (`store.rs`, "a step may not depend on
   a table the batch creates"). Test: `a_fresh_board_holds_the_routine_tables`.

2. **The fire claim, durable and before any launch** (round 1, P2 1):
   1. The tick (every `ROUTINE_TICK`, 30 s, research R7) reads enabled routines and computes the
      pure `due(now_local, routine) -> Option<fire_key>`: due on a listed day from `at` until
      `at` plus `DUE_GRACE` (2 minutes: four ticks, so a tick a loaded machine ran late still
      fires, and a window opened at 09:00 does not fire a 02:00 routine seven hours late).
   2. **Claim**: in one immediate transaction, `INSERT INTO routine_fires (…, outcome 'claimed',
      ended_at NULL) ON CONFLICT (routine_id, fire_key) DO NOTHING`; the insert's change count
      says whether this caller took the key. 0 means another tick, another window on the same
      board file, or a `missed` row has it: the caller writes nothing more and launches nothing.
      SQLite's write lock serialises two windows; the `UNIQUE` constraint is the guarantee, and
      nothing in memory takes part.

      **The claim's commit is synchronised** (round 2, P2). The board runs WAL with
      `synchronous=NORMAL` (`store.rs:668`), under which SQLite's own documentation says a
      committed transaction "might roll back following a power loss or system crash"
      (sqlite.org/pragma.html#pragma_synchronous); round 2's sequence is a claim committed, an
      agent launched, the claim lost to a crash, and a second launch in the grace after reboot.
      So `claim_fire` commits under `synchronous=FULL` and `fullfsync=ON`, scoped to that one
      transaction: both are per-connection settings, and SQLite refuses to change the safety
      level inside a transaction ("Safety level may not be changed inside a transaction", read
      on 2026-11-17 against two connections to one WAL file), so `claim_fire`, holding the
      board's one connection lock (`Store.conn`, `store.rs:540`) for the whole sequence, sets
      both, runs `BEGIN IMMEDIATE`, the insert and `COMMIT`, and sets both back to `NORMAL`
      and off, on success and on failure alike, before it releases the lock. No other
      statement on that connection can commit under FULL, and the claim cannot commit under
      NORMAL. FULL in WAL mode adds a sync of the WAL file after the commit, which SQLite
      documents as making the transaction durable across a power loss; `fullfsync` makes that
      sync `F_FULLFSYNC`, because on macOS a plain `fsync` hands the data to the drive and
      leaves it in the drive's cache. Another process's connection to the board file (a
      `tervin mcp`, a second window) keeps its own NORMAL; syncing the WAL flushes every frame
      before the claim's, theirs included, which only adds. Cost: one `F_FULLFSYNC` per
      claim, which is at most one per routine per local date; nothing else on the board
      changes speed. Missed rows (item 2.7) stay under NORMAL: a missed row a crash erases is
      written again by the next tick, and no launch depends on it.

      **What an OS crash or a power loss still leaves**, said rather than closed: (a) storage
      that acknowledges a flush it did not perform defeats every SQLite guarantee, this one
      included; (b) everything after the claim commits under NORMAL, so a crash can keep the
      claim and lose the `routine_fire_tasks` rows and the claim's `ended_at`: the fire then
      reads as interrupted ("Started at 02:00 and recorded no end.") whatever it launched,
      and is not repeated, because the key is taken; (c) the launched Task's own claim
      (`attempt_launch`'s Task claim, under the board's NORMAL) can be lost too, leaving a
      Task whose agent ran back in `ready_for_agent`: the same date does not fire again, but
      the next listed date's fire, or a person's press, can launch it a second time. (c) is a
      property of every launch, a press included, and 030 does not change it. A crash before
      the claim commits launches nothing, so the next tick inside `DUE_GRACE` fires once.
      Test: `the_claim_leaves_the_board_connection_at_normal_after_it_commits_and_after_it_fails`
      (reads `PRAGMA synchronous` and `PRAGMA fullfsync` back on the board's connection after a
      claim and after a claim on a taken key), plus a source assertion that `claim_fire` sets
      both before `BEGIN IMMEDIATE`. No test crashes the machine: the durability is SQLite's
      documented guarantee for FULL in WAL mode, not something observed here.
   3. Only after the claim commits does the fire read the `ready_for_agent` Tasks, newest
      first, at most `ROUTINE_LAUNCHES_PER_FIRE`, prepare each and admit each prepared launch
      (item 5). An admission that fails writes `outcome 'refused'` with the sentence on the
      claim row and the fire launches nothing further: the facts admission reads (the
      profile, its adapter, its binary) are the routine's and not the Task's, so the next Task
      would meet the same answer.
   4. Each Task's result is a `routine_fire_tasks` row, written as its launch returns. Then the
      claim row gets `ended_at` and `outcome 'fired'`.
   5. **An empty fire** (no `ready_for_agent` Task at 02:00) still leaves the claim row, so the
      02:00:30 tick finds the key taken.
   6. **An interrupted fire** (the window closes or the process dies mid-fire) leaves `outcome
      'claimed'` and `ended_at` NULL. The key stays taken: a routine fires at most once per local
      date, and a fire is never resumed or repeated. A Task it launched has already left
      `ready_for_agent` through the launch's own Task claim; one it had not reached waits for the
      next date. No window marks such a row, because a second window cannot tell a fire that died
      from one still running; the Settings sub reads it as "Started at 02:00 and recorded no
      end."
   7. **Missed**: on each tick, the first included, each enabled routine gets one `outcome
      'missed'` row per scheduled local date whose fire window has ended with no row for it,
      its reason saying only what was observed, "No fire was recorded between 02:00 and
      02:02." (round 2, P3: a clock set forward past the window is a miss with the window
      open and the Mac awake, so "the window was closed or the Mac was asleep" claimed a cause
      nothing observed), after the later of the routine's
      `created_at` and its newest fire row, at most the seven most recent, through the same
      `ON CONFLICT DO NOTHING` insert, so a missed row and a fire cannot both hold a key. Seven,
      because a week holds every day a schedule can list exactly once.
   8. **Deleting a routine** is not in 030 (Deferred D5); because `routine_id` has no foreign key
      and the name is snapshotted, a later delete leaves its history readable and named.
   9. **A clock change**: the key is the local date, so a clock set back across 02:00 finds the
      date taken, and one set forward past a listed day's fire window records it `missed` at the
      next tick rather than firing late.

3. **Shared preparation, with the runtime attached** (round 1, P2 2). Two functions are moved
   out of the two existing commands, each with its body unchanged:
   - `pub(crate) fn prepare_launch(state: &Arc<AppState>, root: &Path, draft: &LaunchDraft) ->
     Result<PreparedLaunch>`: what `launch_preview` runs inside `blocking` today
     (`work.rs:4818-4849`): the profiles, the runtimes map, `launch_options`,
     `launch_isolation`, `preview_launch`, and the attachment `prepared.runtime = …`.
     `launch_preview` becomes `prepare_launch` then `state.launches.remember`. `root` is a
     parameter so the snapshot point does not move (round 2, P3): `launch_preview` reads
     `state.project_root()` before `blocking` today, and still does, and passes it in; read
     inside the helper, a preview queued behind a project switch would see the new project.
   - `pub(crate) async fn launch_prepared(state, app, prepared) -> Result<Task>`: `task_launch`'s
     body after `state.launches.take` (`work.rs:5054-5120`): the built-in refusal, the runtime
     check, `attempt_launch`, the container hand-off and `register_launched_thread`, which
     registers the Thread and drains its events. `task_launch` becomes `take` then
     `launch_prepared`.

   A fire captures the window's root once, at the tick that claims (the routines it reads are
   that project's), and for each Task runs `prepare_launch(&state, &root, &draft)?`, then
   `admit(&routine, &prepared)` (item 5), then `prepared.by_routine(name)`, then
   `launch_prepared` on that same value. Before each `launch_prepared` it compares
   `project_key(&state.project_root())` with the Task's `project_root`, the comparison
   `Launches::take` makes for a press (`work.rs:4006`), and on a change ends the fire as
   `fired` with the Tasks it had not reached left for the next fire. It never calls
   `preview_launch` or `attempt_launch` itself and never touches `state.launches`, the
   window's ticket cache, so a routine's ticket cannot be taken by a press nor a press's by a
   fire. `PreparedLaunch` (`work.rs:3871`) gains one private field, `actor`: `Actor::Human` from
   `preview_launch` (`:3945`), `Actor::Trigger { name }` from `by_routine(name)`, written by
   `attempt_launch` at `:4417` in place of the literal. That is code moved and one field added,
   not a rewrite of the launch path, so routines are not narrowed further on this count (the
   coordinating session's rule). The Ledger seal does not change: `Actor::Trigger` is already in
   the sealed vocabulary and already filed for a `Run` trigger's command (`ledger.rs:627`; round
   1 agreed). Tests: `routines::fire` takes the launch as an argument; production passes
   `launch_prepared`, and `tests/routines.rs` passes `attempt_launch` as `task_launch.rs` does,
   because no test builds a Tauri app; `a_routine_reaches_a_launch_only_through_launch_prepared`
   is a source scan of `routines.rs` for `attempt_launch`, `preview_launch`, `launches.`,
   `resolve_request`, `RulesEngine::resolve`, `gate_answer` and `task_verdict`, and, for item
   5's binding, `profiles.read` and `agents.read`: a routine reads a profile or an adapter only
   as the `PreparedLaunch` carries it.

4. **IPC**: `routine_save {routine} -> Routine` and `routine_list {} -> Vec<RoutineRow>`, each
   with an `invoke()` caller in `ui/src/lib/api.ts` (`ipc.registered.test.ts`), landing with the
   Settings rows (T027, T028, after 016 E4), because `exports.reachable.test.ts` needs a reader.
   `routine_save` turns a routine on and off through `enabled`, and refuses with a sentence a
   config that does not parse and a profile whose runtime does not declare
   `native_permission_bridge: Supported`. No fire-now and no delete (Deferred D4, D5). Nothing
   else in the IPC surface changes.

5. **Which hosts** (owner answer 2; round 1, finding 4). Only a runtime declaring
   `native_permission_bridge: Supported` at the adapter level, which is ACP today. The
   refusal names the host and quotes its own capability sentence; no table keyed on runtime
   ids, and no spec named as the one that lifts it, since 029 and 027 have landed and the owner
   excluded Claude Code. This is an admission rule and not a claim about the host: ACP's
   `Supported` says a request it asks is answered bindingly, not that every action raises one,
   and no capability is raised to admit a host.

   **At save**, from the current snapshot (`state.profiles`, `state.agents`,
   `tervin_core::binaries`): the profile exists, its runtime declares it, its binary resolves
   (`NotInstalled` and `Unproven` refuse in `Located`'s own sentence). That refusal is for the
   person saving; it binds nothing at 02:00.

   **At the fire, admission is bound to the prepared runtime** (round 2, P2). Round 2's
   sequence was a profile `p` checked once per fire, then replaced under the same id by a
   Claude Code profile before preparation, which read the profiles again and launched Claude.
   So there is no fire-wide check of a profile id: `routines::admit(routine, prepared:
   &PreparedLaunch) -> Result<(), String>` reads nothing but its two arguments, and runs on
   each `PreparedLaunch` between `prepare_launch` and `launch_prepared`, on the value that is
   then moved into `launch_prepared`:
   - **the profile admitted is the one prepared**: `prepared.profile.id` equals the routine's
     `profile_id`. A routine's draft always names its profile, so preparation has no reason to
     choose another; `preview_launch` does fall back to the first profile for a draft that
     names none (`work.rs:4093-4105`), and if preparation ever re-resolves the profile, by that
     route or a later one, the ids differ and the fire is refused rather than launching the
     other profile;
   - **the adapter admitted is the one launched**: `prepared.runtime` is present, its
     `identity().runtime_id` equals `prepared.profile.runtime_id`, and its `capabilities()`
     declares `native_permission_bridge: Supported`. That `Arc<dyn AgentRuntime>` is the one
     `launch_prepared` calls `launch` on (`task_launch`'s body: `prepared.runtime.clone()`,
     `work.rs:5136`);
   - **the binary admitted is the one spawned**: the `Located` that preparation recorded for
     that profile in `prepared.view.profiles`, which is the path `attempt_launch` writes into
     `config.binary` (`work.rs:4661-4668`); `NotInstalled`, `Unproven`, or no location (an
     endpoint profile) refuse in `Located`'s own sentence.

   Between `admit` and the spawn nothing reads the profiles or the adapters again:
   `launch_prepared` uses `prepared.profile`, `prepared.runtime` and that runtime's
   `launch_options()`, and `launch_isolation`'s read of the profile list only collects the
   configuration directories a container mounts, of which a worktree launch, the only kind a
   routine makes, has none. A profile saved after `prepare_launch` returns changes nothing
   about this launch, because the prepared value holds its own copy. Tests: `admit`'s
   signature is the binding (a function of the routine and the prepared launch can consult
   nothing else), the source scan in item 3, and
   `a_profile_replaced_by_a_claude_code_profile_after_save_is_refused_at_the_fire`, round 2's
   sequence with the replacement made before the tick.

6. **No gate answered** (round 1, finding 3, qualified). Nothing in the routine path reaches
   `RulesEngine::resolve`, `resolve_request`, `gate_answer` or `task_verdict` (the scan in item
   3). A request a routine's Thread raises meets Rules as any Thread's does: an allow rule, a
   standing grant or the low-risk allowance can let it through with nobody answering, and a
   request that needs an answer is held until a person gives one. So the claim is "a routine
   never answers", not "every request parks", and SC-002's `permission.granted` clause narrows to
   "no audit `decided` row names the routine, and no request a routine's Thread raised is
   answered by anything but Rules' own policy or a person".

**Round 1's findings, and where each is met:**

| Round 1 | Rank | Met by |
|---|---|---|
| 1. Board rows not preserved (`config_json NOT NULL` on a shared table) | P2 | item 1: a table of 030's own; nothing altered |
| 1. No durable fire claim; empty fires and interruption undefined | P2 / P3 | item 2 |
| 2. The fire's ticket has no runtime attached; direct `attempt_launch` | P2 | item 3 |
| 2. Attribution: keep routine tickets out of the UI cache | (sound) | item 3 |
| 3. "Every request parks" and no `permission.granted` too broad | P3 | item 6 |
| 4. Admission safety is not capability evidence | P3 | item 5 |
| 5. Fire-now consuming a date key undefined | P3 | removed, Deferred D4 |
| 5. Validation at fire as well as save | P3 | item 5 |
| 5. Deletion versus retained fire rows | P3 | item 2.8; delete removed, Deferred D5 |
| 6. `launched_by` has no source; origin is not presence | P3 | removed, Deferred D6 |
| 7. Saving is standing authorization; fetch before the claim | P3 | edge item 6 |
| 7. The event body never reaches the prompt | P3 | removed, Deferred D3 |
| 7. `.tervin/` cannot create a routine | (sound) | kept: no reader of `.tervin/` names a routine |

**Round 2's findings, and where each is met:**

| Round 2 | Rank | Met by |
|---|---|---|
| 6. Fire-time admission is not bound to the prepared runtime | P2 | item 5: `admit` on each `PreparedLaunch`, the value `launch_prepared` takes; a re-resolved profile refuses; item 3's scan |
| 3. A system crash can erase a committed claim under `synchronous=NORMAL` | P2 | item 2.2: the claim commits under `synchronous=FULL` and `fullfsync=ON`, scoped to its transaction; what an OS crash still leaves is stated |
| 2. Fresh boards skip the step | P3 | item 1: the tables are in the current-schema batch as well |
| 3. The missed reason overstates its evidence | P3 | item 2.7: "No fire was recorded between 02:00 and 02:02." |
| 4. The preview's captured project root | P3 | item 3: `prepare_launch` takes `root`; a fire captures it once and compares it before each launch as `take` does |

### C. The Ledger seal (FR-010, T044). No brief

Waits on spec 016's decision 3 (`decided_by`), and is reviewed inside that seal change as one
review, not two. No brief is written, because what it reviews is not in the tree.

## What crosses the machine's edge

SECURITY.md: "Nothing leaves your machine that you did not attach", and no listening port. US1
adds no path: a steer carries the prompt the person typed to the host the Thread already runs, as
`send_input` does. The paths this spec opens or leans on, none of them built here but item 4:

1. **`list-approvals` puts a held request's text where a bridge can send it.** The action is a
   command line or a tool's summarised input. Tervin reads no file and no environment to serve
   it, but the text can already hold their contents: a shell command is kept verbatim, and an
   unknown tool's input falls back to truncated JSON (`claude/normalize.rs:1978`), so a path, an
   inline secret or a file's lines can be in it. Tervin's process sends nothing; any process that
   can connect to `ctl.sock` (external control on, and after 040 the access rule) can read it, and
   a bridge the person runs may forward it off the machine. What is already on disk is the action
   text, in the `requested` audit row (`state.rs:2662-2666`); the request id, the fact that it is
   still pending, its deadline and its Thread id are live control state the socket serves to any
   process it admits, under the same account authority every verb has.
2. **`answer` accepts a decision that came from outside the machine**, relayed by that bridge.
   Deny-only: the outside can refuse and cannot grant. The audit and the agent's reason name the
   tool, as a self-report. Any process the socket admits can refuse any Thread's held request,
   one after another: that is a real authority over every running Thread's work, it can only
   stop work and never start it, and 040's access rule will narrow who is admitted without tying
   a caller to a Thread.
3. **Claude Code's `--channels` relay** (T043, blocked): Claude's own channel server would send
   permission prompts to a third-party channel and take answers there, approvals as well as
   denials: the socket's deny-only rule does not bind it. It leaves through Claude's process;
   Tervin would pass the flag only on a per-session switch. Not listed by 2.1.326.
4. **The help probe** (built here, T042): discovery runs the configured `claude` binary with
   `--help`, as it already runs `--version`: a local subprocess with no input, bounded in time and
   in bytes read, its output searched for one flag and kept nowhere. Tervin sends nothing to it.
   What that binary, or a wrapper installed as `claude`, does when run is its own and is not
   verified here.
5. **`--remote-control`** is never passed.
6. **A routine's fire** runs the launch's `git fetch --all` (the existing `git-service` row,
   `git-service/lib.rs:654`) and starts an agent that sends the Task's composed prompt to its
   provider with nobody pressing, as a trigger's `start a Thread` does. The fetch contacts the
   configured remotes before the Task claim and the launch Run (`work.rs:4394`), so it can happen
   on a fire that ends with no agent started. Saving the routine is the attaching, and it is a
   standing authorization: it covers every Task that reaches `ready_for_agent` later, including
   Tasks other people filed after the routine was saved. What is sent is the shared composer's
   prompt (title, criteria, paths, branch, port, review note; not the Task body, `work.rs:4282`).
7. **An event routine**: deferred (D3). Nothing in 030 reads GitHub.
8. **015's "Approval requested" post** (US2.3) would leave through 015's connector when a
   routine's request is held. Its fields are 015's to state; 030 adds no call to it.

## Decisions (all questions are closed)

**The owner's answers, 2026-11-17**, in the owner's words "Accept all six":

1. **Q1 (spec decision 1)**: a routine's event row is tagged `event`. (Event routines are
   deferred, Deferred D3; the tag stands for when they return.)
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

## Deferred

Each removal from 030 made to converge (the coordinating session's rule), with the finding that is
its reason. A deferred item is not built here and is not claimed anywhere in the product.

- **D1. "Recorded in the audit." in the socket refusal's toast** (part A item 6). Approvals round
  1, finding 5 (P3): the audit insert's error is discarded before the hold is released
  (`commands.rs:3010`), so the sentence could be false on a storage failure. The toast says
  "Refused via <tool>." and its verb opens the audit, where the row is if it was written.
- **D2. Sanitising the `tool` name** (part A item 4). Approvals round 1, finding 1 (P3): the name
  keeps control and bidirectional characters, so the fixed frame `external tool “…”` attributes
  textually and does not prevent visual spoofing. The finding offered documenting or sanitising;
  this documents it, because the name is a self-report either way.

- **D3. Event routines** (US2's event half: FR-007, `EventConfig`, T029, T030, edge item 7).
  Routines round 1, finding 7 (P3): the shared composer sends title, criteria, paths, branch,
  port and review note and not the Task body (`work.rs:4282`), so an event Task's URL and
  conclusion in its body would never reach the agent; meeting it means widening the prompt
  every launch shares. Also blocked on 015's poll. The owner's answer 1 (the tag `event`) stands
  for when they return.
- **D4. Fire now** (`automation_fire_now`). Routines round 1, finding 5 (P3): a second entry
  point, and whether a manual fire consumes the date's key was undefined. A person who wants a
  Task launched now presses Launch on it, which is the same launch.
- **D5. Deleting a routine** (`automation_delete`). Routines round 1, finding 5 (P3): retained
  fire rows needed deletion semantics settled before the schema. A routine is turned off through
  `routine_save`'s `enabled`; the fire rows carry no foreign key and the routine's name, so a
  later delete keeps history readable.
- **D6. "waiting since 02:14, nobody was present" and `launched_by` on `thread_info`** (T025,
  T026). Routines round 1, finding 6 (P3): no source or setter was specified, and a launch's
  origin proves who started a Thread, not who is present when it asks. A request a routine's
  Thread raises reads as any Thread's ("waits for your answer").
- **D7. A per-minute guard across routines, and its tripped sub** (T027's "a tripped guard").
  012 D8 leaves D:1449's per-minute launch guard to 030, and 012's board schema round 1 (B.1, P2)
  is why a guard across windows needs durable rows counted in one transaction. A routine fires at
  most once per local date and launches at most ten per fire (part B item 2), so no single routine
  can trip a per-minute guard; a count across routines is mechanism, and is taken out.
- **D8. (Built since, 2026-12-22, `specs/feat-routines-030/plan.md`, which closes both findings.) Routines, the whole of US2's schedule half, and US4 with it** (T017 to T024, T027, T028,
  T031, T046 to T049). Routines round 3, the last under the cap, was NO-GO on two P2s
  (`reviews/routines-review-round3.md`), and its reasons are recorded here as it worded them:
  - **R3.1:** "Routines leave spec 030 because admission accepts relative executable locations
    that can launch a different program after the shared launch changes directory to the
    worktree."
  - **R3.2 / R2.3a:** "Routines leave spec 030 because synchronizing only the claim transaction
    leaves later macOS checkpoints and WAL reuse able to erase that claim after power loss,
    permitting another launch for the same local date."

  Nothing of part B is in the tree: no schema step, no `routines.rs`, no `routine_save` or
  `routine_list`, and `prepare_launch` and `launch_prepared` were not extracted. Part B stays
  in this plan as the record of three rounds; a later spec that reopens routines starts from it
  and from these two findings, with a review of its own. US4 counts routine outcomes, so it
  leaves with them.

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
crates/tervin-core/src/capability.rs           # Capabilities.steer and .channel_relay, unknown(), generic_terminal(), entries()
crates/agent-runtime/src/runtime.rs            # AgentSession::steer default, dispatch_prompt
crates/agent-runtime/src/{acp,claude,local,muse}/mod.rs, codex/runtime.rs   # steer and channel_relay declarations
crates/agent-runtime/src/claude/mod.rs         # the bounded --help probe for channel_relay; --channels argv (T043)
crates/tervin-app/src/commands.rs              # thread_send dispatch; resolve_request(actor)
crates/tervin-app/src/ctl.rs, cli.rs           # list-approvals, answer
crates/tervin-app/src/disclosure.rs            # the approval row projection
crates/tervin-app/src/macos.rs                 # resolve_request caller passes "user"
crates/tervin-app/src/work.rs                  # PreparedLaunch.actor; prepare_launch and launch_prepared, moved
crates/tervin-app/src/routines.rs              # NEW: due(), the claim, fire, revalidation, missed
crates/tervin-app/src/lib.rs                   # tick task; ctl wiring; routine_save and routine_list
crates/tervin-work/src/store.rs                # schema step: routines, routine_fires, routine_fire_tasks
crates/tervin-app/tests/routines.rs              # NEW
crates/tervin-app/tests/{external_control,approval_decision_path,menu_bar_extra,man_and_completions,capability_surface}.rs
ui/src/lib/api.ts, strings.ts, docs.changelog.test.ts
ui/src/surfaces/terminal/useComposer.ts, composer.turnactive.dom.test.tsx
ui/src/components/ApprovalSheet.tsx, approvals.dom.test.tsx
ui/src/surfaces/settings/agents.tsx, settings.bridge.dom.test.tsx   # the relay row on each adapter
ui/src/surfaces/settings/ (routines rows, after 016 E4)
docs/AGENTS.md, docs/ARCHITECTURE.md, docs/superpowers/TODO.md, CHANGELOG.md
```

**Structure Decision**: existing crates only. Routine logic lives in `tervin-app` beside `work.rs`
because it composes the board, the launch path and the rules engine, which only `tervin-app` sees;
storage is a table of 030's own in `tervin-work`'s board file, beside 012's `board_rules`.

## Sequencing and blockers

| Slice | State on 2026-11-17 | Blocked by |
|---|---|---|
| US1 core, Claude, ACP, codex exec, local, composer | Built on this branch | none; T011 is not run (owner, Q8) |
| US1 Muse steer | Built on this branch, against 003's peer | Muse is registered by 003 T002 |
| US1 Codex app-server steer | Built on this branch, beside 027's | none; Q6 keeps `send_input` steering |
| US3 relay probe and reason (T041, T042) | Built on this branch, `e7834b1f` | GO in round 1 |
| US3 socket verbs, deny-only, sheet row | Built on this branch (T033 to T040) | GO in approvals round 2 |
| US3 `decided_via` (FR-010) | Not built | 016 decision 3, then one seal review with it |
| US2 schedule routines | Not built | brief B round 3, the last (round 2 NO-GO on two P2s, amended); the schema step's number (the first of 012, 030 and 031 to land); 016 E4's panel for the rows and the two commands |
| US2 event routines | Deferred (D3) | finding 7; 015's poll |
| US4 | Not built | 011 FR-001 and FR-005 (wave 2, not in this base); US2 |

## Complexity Tracking

No Constitution violations.
