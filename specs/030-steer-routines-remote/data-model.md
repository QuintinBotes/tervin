# Data model: Steer, routines and remote answering

## `Capabilities.steer` (tervin-core, wire type)

| Field | Type | Rule |
|---|---|---|
| `steer` | `CapabilityLevel` | `Unknown` in `unknown()`; `Unsupported { reason }` in `generic_terminal()` and in every adapter that cannot steer; `Partial { note }` at session start for a host that offers `turn/steer`; `Supported` only after this session observed a steer land |

- Label in `entries()`: "Steer a running turn".
- Mirrored in `ui/src/lib/api.ts` `interface Capabilities` beside `concurrent_turns`.
- `Unsupported` carries a reason that says what to do instead (held by
  `every_capability_a_runtime_declares_absent_says_why`, `crates/tervin-app/tests/capability_surface.rs`).

State transitions (per session, Muse and Codex app-server only):

```text
Partial --(disposition: steered | accepted turn/steer result)--> Supported
Partial --(activeTurnNotSteerable | any refusal)--> Partial   (prompt held by Tervin)
```

## `Capabilities.channel_relay` (tervin-core, wire type; Q7)

| Field | Type | Rule |
|---|---|---|
| `channel_relay` | `CapabilityLevel` | `Unknown` in `unknown()`; `Unsupported { reason }` everywhere else while Tervin passes no `--channels` (T043). Claude's reason after discovery is one of three: the help lists no `--channels`; the help lists it and Tervin does not pass it; the help was not read (says nothing about the flag). A Claude session: Tervin started it without the flag |

- Label in `entries()`: "Channel relay".
- Mirrored in `ui/src/lib/api.ts` `interface Capabilities`; drawn on each adapter's row in
  Settings › Bridge.
- The probe: one `claude --help` per discovery, at most `HELP_PROBE` (3 s) and
  `HELP_PROBE_BYTES` (256 KiB, more than eleven times 2.1.326's 22,193 bytes); a non-zero exit, a timeout or
  a longer answer is "not read".

## Routine (`routines`, board file, 030's own table)

Amended 2026-11-17 after 012's D7 and routines review round 1 (plan.md part B item 1). Created by
030's own board schema step, numbered when the first of 012, 030 and 031 lands; no existing table
is altered.

| Column | Type | Rule |
|---|---|---|
| `id` | TEXT PK | |
| `project_root` | TEXT NOT NULL | the project key, as a Task's |
| `name` | TEXT NOT NULL | drawn as the row's main line |
| `config_json` | TEXT NOT NULL | a `ScheduleConfig`, below; parsed on read, a row that does not parse is listed with the parse sentence and never fires |
| `owner_name` | TEXT | from `git_service::identity::identity(project_root).name` at save; NULL draws "no git user.name" and does not block save |
| `owner_email` | TEXT | as above, `.email` |
| `enabled` | INTEGER NOT NULL | turned on and off through `routine_save` |
| `created_at`, `updated_at` | TEXT NOT NULL | RFC 3339 UTC |

No `kind` (every row is a schedule; event routines are deferred, plan D3), and no `last_fired_at`
or `last_fire_sub`: the Settings sub is composed at read from the newest fire.

`ScheduleConfig`:

```json
{ "at": "HH:MM", "days": ["mon","tue","wed","thu","fri","sat","sun"],
  "action": "launch_ready_for_agent", "profile_id": "...", "role_id": "...|null", "isolation": "worktree" }
```

- `at`: 24-hour local time, `00:00` to `23:59`. Due from `at` until `at` plus `DUE_GRACE` (2
  minutes).
- `days`: non-empty subset of the seven, no duplicates.
- `action`: exactly `launch_ready_for_agent` (no merge action exists, US2).
- `isolation`: `worktree` only (`attempt_launch` refuses anything else).

Validation at save, from the current snapshot:
- the config parses;
- the profile exists, its runtime declares `native_permission_bridge: Supported` (owner answer 2:
  ACP today), and its binary resolves (`NotInstalled` and `Unproven` refuse in `Located`'s words);

Admission at every fire, after the claim and on each `PreparedLaunch` before `launch_prepared`
takes it (plan part B item 5, after routines round 2's P2), reading nothing but the routine and
that prepared value:
- `prepared.profile.id` is the routine's `profile_id` (a re-resolved profile refuses);
- `prepared.runtime`, the adapter `launch_prepared` launches, is present, is the profile's
  runtime, and declares `native_permission_bridge: Supported`;
- the `Located` preparation recorded for that profile, the path the spawn uses, resolves.
A failure is a `refused` fire row with the sentence, and the fire launches nothing further.

Both:
- a `.tervin/` file never creates or changes a routine (Constitution III): nothing that reads
  `.tervin/` names a routine.

## RoutineFire (`routine_fires`, the claim; same schema step)

| Column | Type | Rule |
|---|---|---|
| `id` | TEXT PK | |
| `routine_id` | TEXT NOT NULL | no foreign key: a fire outlives its routine |
| `routine_name` | TEXT NOT NULL | the routine's name at the claim |
| `fire_key` | TEXT NOT NULL | the local date `YYYY-MM-DD`; `UNIQUE (routine_id, fire_key)` |
| `claimed_at` | TEXT NOT NULL | RFC 3339 UTC |
| `ended_at` | TEXT | NULL while the fire runs, and forever for a fire that was interrupted |
| `outcome` | TEXT NOT NULL | CHECK in `claimed`, `fired`, `refused`, `missed` |
| `reason` | TEXT | the sentence for `refused` (admission failed) and `missed` ("No fire was recorded between 02:00 and 02:02.": what was observed, and no cause) |
| `left_over` | INTEGER | `ready_for_agent` Tasks beyond `ROUTINE_LAUNCHES_PER_FIRE` when the fire read them; the sub's "<k> left for the next fire" |

- The claim is this row, inserted with `ON CONFLICT (routine_id, fire_key) DO NOTHING` in an
  immediate transaction before any Task is read or launched; a caller whose insert changed no row
  writes nothing more. An empty fire is a claim with no Task rows. A fire is at most once per
  routine per local date and is never resumed.
- The claim's transaction alone commits under `synchronous=FULL` and `fullfsync=ON`, set on the
  board's one connection before `BEGIN IMMEDIATE` and set back to `NORMAL` and off after it,
  under the connection lock (plan part B item 2.2, after routines round 2's P2), so a committed
  claim survives a system crash or a power loss as SQLite documents for FULL in WAL mode. What
  commits after it (Task rows, `ended_at`) stays under the board's NORMAL; plan item 2.2 says
  what a crash can still leave.
- The three tables and the index are in the step and in the current-schema batch, because a
  fresh board runs no step.

## RoutineFireTask (`routine_fire_tasks`, same schema step)

| Column | Type | Rule |
|---|---|---|
| `fire_id` | TEXT NOT NULL | references `routine_fires(id)` |
| `task_id` | TEXT NOT NULL | `PRIMARY KEY (fire_id, task_id)` |
| `outcome` | TEXT NOT NULL | CHECK in `launched`, `refused`, `failed` |
| `reason` | TEXT | the sentence for `refused` and `failed` |
| `thread_id` | TEXT | set for `launched` |

- `held` is **not stored**: it is a `launched` row whose `thread_id` has a request in
  `RulesEngine::pending_requests()` at read time (spec Assumptions).
- `failed` is stored for a launch that started and errored; a Thread that later emits
  `thread.failed` is counted as failed at read time by the Insights series (US4, blocked on 011).

## Socket approval row (`list-approvals`, wire only)

| Field | Source |
|---|---|
| `id` | `ApprovalRequest.id` |
| `thread_id` | `ApprovalRequest.thread_id`, `null` when the request has none (round 1, P2) |
| `action` | `ApprovalRequest.action`, verbatim, as the sheet shows it |
| `kind` | `ApprovalRequest.kind` |
| `risk` | `ApprovalRequest.risk.level` only |
| `reason` | `ApprovalRequest.reason` |
| `deadline` | `waits` when `holds_until` is absent, `holds_until` RFC 3339 otherwise |
| `created_at` | `ApprovalRequest.created_at` |
| `interceptable` | `ApprovalRequest.interceptable` |
| `digest` | lowercase hex SHA-256 of `action` |

Not served: `cwd`, `blast`, the Thread's scrollback, any file contents or environment beyond what
the action text already holds.

## Socket denial (`answer`, wire only)

| Written | Value |
|---|---|
| audit `decided` row, actor | `external tool “<tool>”` (`ActionContext::external`) |
| audit `decided` row, reason, and the reason the arbiter hands the runtime | `Refused by external tool “<tool>” over Tervin's control socket.` (Claude Code is handed it as written by its permission prompt, and after "Denied by Tervin Rules:" by its hook; an ACP agent reads it on a refused `terminal/create` or file write; an ACP permission reply carries no prose) |
| `ApprovalResolved.via` | `<tool>` for a socket denial; `null` from every other producer |

## `decided_via` (Ledger seal, block-engine)

Blocked on spec 016 decision 3's `decided_by`; lands in the same seal change with a written plan
and adversarial review. `Option<String>`, values `socket:<tool>` or `channel:<name>`. Until then
the audit `decided` row's actor (`external tool “<name>”`) is the record.

## `RoutineOutcomes` series row (US4, blocked on 011)

`{ routine_id, name, fired, launched, held, refused, failed, missed }`, counts only, no total.
`fired` is the number of `routine_fires` rows in the window whose outcome is not `missed`;
`name` is the newest `routine_name`.
