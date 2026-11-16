# Review gate: `insights_series` (spec 011, T012)

**Status**: written 2026-11-16, review not yet requested. No `[REVIEW]` task in tasks.md (T014 to
T017) starts until this file records the review (T013) with no blocking finding open.

**Why a review**: CLAUDE.md requires a written plan and a review before the IPC command surface
in `tervin-app` changes. This adds one command. It adds no event, no table, column or index,
takes no `SCHEMA_VERSION` (block-engine stays at 2, `crates/block-engine/src/store.rs:39`; the
board at 5, `crates/tervin-work/src/store.rs:53`), and touches no rules-engine policy, approval,
audit, ledger seal or shell hook.

**What already shipped without it**: Usage draws this window's reported tokens and money,
per-turn counts the store keeps, and `ledger_recent`'s gate column (tasks T008 to T010). This
command is for the three things Usage says it cannot show: cost and tokens per day across
launches, verdict outcomes, and how long approvals waited.

## The command

```rust
// crates/tervin-app/src/insights.rs, a new module; registered in lib.rs's generate_handler!.
#[tauri::command]
pub async fn insights_series(
    state: State<'_, Arc<AppState>>,
    request: InsightsRequest,
) -> Result<InsightsSeries>   // on the blocking pool, like run_list
```

**Request.** `{ day_starts: Vec<String>, now: String }`. `day_starts` are the window's own local
midnights as RFC 3339 instants with offset, oldest first, 1 to 31 of them; `now` is the window's
clock. The host refuses, with a reason and no partial answer: an empty list, more than 31, an
instant that does not parse, a list not strictly increasing, or a `now` not after the last start.

*Why the window sends the boundaries*: the host does not know the window's zone, and a single
UTC offset is wrong for every day on the far side of a daylight-saving change inside a 30-day
window. Day `i` is `[day_starts[i], day_starts[i+1])`, the last is `[day_starts[n-1], now)` and
is "today, so far".

**Answer.**

```text
InsightsSeries {
  events_kept_days: u32,                 // history retention, so a day before it says "not kept"
  coverage: [{ runtime_id, display_name, cost_reporting: CapabilityLevel }],  // registered adapters
  cost_per_day:     Member<[{ day_start, usd: Option<f64>, priced_by: [runtime_id] }]>,
  tokens_per_day:   Member<[{ day_start, tokens: Option<u64>, ended: bool }]>,
  verdict_outcomes: Member<{ approve: u32, send_back: u32, reject: u32 }>,
  approval_wait:    Member<{ rows: [{ source, requests: u32, answered: u32, median_ms: Option<u64> }],
                             uncounted: u32 }>,
}
Member<T> = { ok: T, rows_read: u32, ceiling_reached: bool } | { failed: String }
```

Each member is computed independently; one that fails is answered as `failed` with the host's
reason and the others are still answered. No member returns payload text, a prompt, a command
line, a verdict note or a path.

## The four reads

All read-only, each with a unit test against a real in-memory store in its own crate.

| Read | Store | SQL shape | Index |
|---|---|---|---|
| `cost_snapshots_since(since, ceiling)` | block-engine `events` | `kind = 'cost.updated' AND ts >= ?` ordered by `thread_id, rowid`, `LIMIT ceiling + 1` | `events_kind` or `events_ts` (`store.rs:369,371`) |
| `permission_events_since(since, ceiling)` | block-engine `events` | `kind IN ('permission.requested','permission.granted','permission.denied') AND ts >= ?`, `LIMIT ceiling + 1` | same |
| `verdicts_since(project_root, since)` | board `verdicts` join `tasks` | `tasks.project_root = ? AND verdicts.created_at >= ?`, `GROUP BY verdict` | `verdicts_task` (`store.rs:920`); the table is small and per person |
| `gate_waits_since(project_root, since)` | board `gate_requests` join `tasks` or `specs` | `requested_at >= ?` scoped by the Task's or Spec's project | `gate_requests_task` (`store.rs:944`) |

**Ceilings.** One constant per event read, with its number argued beside it in the code (the
proposal is 50,000 rows: a month of one heavy agent's per-turn reports with room to spare, and a
read that stays well under a frame budget is what T019 measures). `ceiling_reached` is reported,
and Usage then says the figures were counted over the first rows read and that more were stored.
The board reads are counts and need none.

## The rules each figure follows

1. **Tokens and money are deltas, clamped at zero.** A `CostSnapshot` is a per-Thread cumulative
   total (`crates/tervin-core/src/events.rs`), so a day's figure is the sum over Threads of each
   snapshot less the one before it on the same Thread, never below zero: the same rule as
   `withCostPoint` in `ui/src/lib/store.ts`, whose comment gives the reason (a runtime that
   reports the turn rather than the session makes the difference negative). The four token
   fields are summed as `railCost` sums them, under the disjointness `CostSnapshot` declares.
2. **The snapshot before the window.** A Thread whose first in-window snapshot follows one stored
   before `day_starts[0]` takes its delta against that earlier one, read per Thread
   (`ORDER BY rowid DESC LIMIT 1` under `events_thread`). Where retention has pruned it, the
   first in-window snapshot of that Thread is counted from zero, which overstates that day; the
   answer says so by marking the day.
3. **Money only where a runtime priced the work.** `usd` is `None` for a day on which no snapshot
   carried `total_cost_usd`, which Usage draws as "no cost reported", never `$0.00`. Tokens are
   never priced: there is no price table.
4. **Days a runtime has not finished.** `tokens_per_day` marks the last day `ended: false`.
5. **Approval wait is grouped by the stored `runtime_id`**, not by deadline kind, which the stored
   event does not carry (owner question T004). A request is paired with the first
   `permission.granted` or `permission.denied` with the same `request_id` on the same Thread after
   it; a second answer is ignored. A request with `interceptable: false` (Tervin could only
   observe it) and an answer with no `request_id` are in no row and are counted in `uncounted`.
   Board gates (`gate_requests`) are one more row, `source: "board"`. The median is over answered
   requests only; with none answered it is `None` and Usage says "none answered yet, 0 of N".
6. **Verdict outcomes** are counts of `approve`, `send_back` and `reject`, which is the whole
   `Verdict` enum, so a share of their sum names its denominator.
7. **No cycle time** (owner question T006) and **no per-verdict list** (T005).

## Scope

- **Events are this machine's**, as the ledger is (`paths::workspace_db()` is one file per
  machine): a Thread started outside a project has `project` null and spent money all the same.
  Usage labels these figures "on this machine". The alternative, scoping by `events.project`,
  is a question below.
- **Verdicts and board gates are the open project's**, scoped by `tasks.project_root` (and by
  the Spec's project for a Spec or Plan gate). A gate row with neither a Task nor a Spec is
  excluded and counted in `uncounted`.
- **Window only.** The command is not added to `ctl` (`crates/tervin-app/src/ctl.rs`), the MCP
  server (`mcp_server.rs`) or the disclosure path (`disclosure.rs`), and nothing it returns is
  sent anywhere.

## Tests that will hold it (T014 to T016)

Host tests in `crates/tervin-app/tests/insights_series.rs` against real in-memory stores, with
the spec's own figures: verdicts 16, 7 and 2 of 25; four answers after 1m, 2m, 3m 22s and 4m
plus one open give a median of 2m 41s over 4 answered of 5; totals 0.5, 1.2, 1.2 give $1.20; a
falling total is clamped at zero; a day with only tokens has `usd: None`; a boundary either side
of a daylight-saving change buckets by the window's instants; an `interceptable: false` request
and an answer with no id are in `uncounted`; a request answered twice is counted once; a
ceiling reached is reported; one member failing leaves the others answered.

## Questions for the reviewer

1. Is any figure a share whose denominator nothing stored, or a count that mixes projects
   without saying so?
2. Is any read unbounded, or bounded in a way the answer does not report?
3. Can a request be paired with an answer that is not its own (request ids reused across
   Threads or runtimes; an answer stored before its request)?
4. Is the comparison `ts >= ?` sound for every `ts` the event writers store (format, offset,
   precision), or must each row's time be parsed before it is bucketed?
5. Rule 2, the snapshot before the window: is reading it per Thread acceptable, and is marking a
   day whose first snapshot lost its predecessor to retention honest enough, or should that
   Thread's first in-window snapshot be left out?
6. Should event figures be scoped to the open project (`events.project`) rather than the
   machine, given Threads with no project?
7. Does anything returned carry stored payload text, or anything a later reader could send off
   the machine?

## Owner questions this depends on

T004 (group approval wait by runtime, default kept), T005 (no per-verdict list), T006 (no cycle
time). An answer that differs changes this gate before the review is requested.

## Review record (T013)

Not yet reviewed.
