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

## Routine (a row of 012's `automations`, board file)

Blocked on spec 012 FR-009 creating the table. Columns this spec adds in its own schema step (the
next free `SCHEMA_VERSION` of `crates/tervin-work/src/store.rs` when it lands; 5 today):

| Column | Type | Rule |
|---|---|---|
| `kind` | TEXT | 012's column; this spec adds the values `schedule` and `event` to its CHECK |
| `config_json` | TEXT NOT NULL | a `ScheduleConfig` or `EventConfig`, below; parsed on read, a row that does not parse is listed with the parse sentence and never fires |
| `owner_name` | TEXT | from `git_service::identity::identity(project_root).name` at save; NULL draws "no git user.name" and does not block save |
| `owner_email` | TEXT | as above, `.email` |
| `last_fired_at` | TEXT | RFC 3339 UTC, NULL before the first fire |
| `last_fire_sub` | TEXT | the sentence the Settings sub draws, written at the end of each fire |

`ScheduleConfig`:

```json
{ "at": "HH:MM", "days": ["mon","tue","wed","thu","fri","sat","sun"],
  "action": "launch_ready_for_agent", "profile_id": "...", "role_id": "...|null", "isolation": "worktree" }
```

- `at`: 24-hour local time, `00:00` to `23:59`.
- `days`: non-empty subset of the seven, no duplicates.
- `action`: exactly `launch_ready_for_agent` (no merge action exists, US2).
- `isolation`: `worktree` only (`attempt_launch` refuses anything else, `work.rs:3821-3823`).

`EventConfig` (blocked on spec 015):

```json
{ "source": "github", "condition": { "check_failed": { "branch": "main" } } | { "issue_labelled": { "label": "..." } },
  "action": "file_and_launch", "profile_id": "...", "role_id": "...|null", "isolation": "worktree" }
```

Validation at save (and again at fire):
- the profile exists and its runtime declares `native_permission_bridge: Supported` (research R6);
- a `.tervin/` file never creates or changes a routine (Constitution III).

## RoutineFire (`routine_fires`, board file, same schema step)

| Column | Type | Rule |
|---|---|---|
| `id` | TEXT PK | |
| `routine_id` | TEXT NOT NULL | references the `automations` row |
| `fire_key` | TEXT NOT NULL | local date `YYYY-MM-DD` for a schedule; `check:<id>` or `issue:<id>` for an event. An addition to the spec's column list: it is the dedupe key both "two fires in one minute" and "a repeat poll files none" need |
| `fired_at` | TEXT NOT NULL | RFC 3339 UTC |
| `outcome` | TEXT NOT NULL | CHECK in `launched`, `refused`, `failed`, `missed` |
| `reason` | TEXT | the sentence for `refused`, `failed`, `missed` |
| `task_id` | TEXT | NULL for `missed` |
| `thread_id` | TEXT | set for `launched` |

- A fire writes one row per Task it considered, all with the same `fire_key`. A fire whose
  `(routine_id, fire_key)` already has a row does nothing (checked in the same transaction as the
  first insert).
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
| audit `decided` row, reason, and the reason the agent receives | `Refused by external tool “<tool>” over Tervin's control socket.` |
| `ApprovalResolved.via` | `<tool>` for a socket denial; `null` from every other producer |

## `decided_via` (Ledger seal, block-engine)

Blocked on spec 016 decision 3's `decided_by`; lands in the same seal change with a written plan
and adversarial review. `Option<String>`, values `socket:<tool>` or `channel:<name>`. Until then
the audit `decided` row's actor (`external tool “<name>”`) is the record.

## `RoutineOutcomes` series row (US4, blocked on 011)

`{ routine_id, name, fired, launched, held, refused, failed, missed }`, counts only, no total.
`fired` is the number of distinct non-`missed` `fire_key`s in the window.
