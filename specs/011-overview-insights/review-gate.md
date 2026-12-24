# Review gate: `insights_series` (spec 011, T012, T013)

**Status**: round 1 ran on 2026-11-16 and is recorded unedited in
[review-round1.md](review-round1.md) (`81cc49e`): NO-GO on five P1 and four P2. This revision,
the same day, answers every finding ("Round 1 findings and answers", at the end) by narrowing the
command and specifying what is left. Round 2 is requested with
`docs/superpowers/plans/2026-11-16-011-review-brief-round2.txt`. No `[REVIEW]` task in tasks.md
(T015 to T017) starts until a round records GO with no blocking finding open (T013).

**Why a review**: CLAUDE.md requires a written plan and a review before the IPC command surface
in `tervin-app` changes. This adds one command. It adds no event, no table, column or index,
takes no `SCHEMA_VERSION` (block-engine stays at 2, `crates/block-engine/src/store.rs:39`; the
board at 5, `crates/tervin-work/src/store.rs:53`), and touches no rules-engine policy, approval,
audit, ledger seal or shell hook.

**What already shipped without it**: Usage draws this window's reported tokens and money,
per-turn counts the store keeps, and `ledger_recent`'s gate column (tasks T008 to T010).

**What round 1 changed.** The round 1 design (`5a2769b`) read four things: cost snapshots and
permission events from `block-engine`'s `events`, and verdicts and gates from the board. The
review showed that neither event read can produce an exact figure from what is stored today, and
this revision does not try. **Approval wait from Thread events, and cost and tokens per day, are
not computed**, for the reasons under "What this command does not compute"; each becomes a
follow-up note, not a task. What is left reads only the board: verdict outcomes, and how long
board gates waited, for the open project over the last 30 local days. The command keeps its name
so the record reads across rounds; it no longer returns a series.

> **Reading this file.** Where an earlier paragraph and a later "Round N findings and answers" table disagree, the table is normative. Round 1 withdrew the daily cost and token member and approval wait from events; round 2 removed "anything from an earlier launch"; round 3 removed the derived last-turn figure from Usage and changed the empty-ledger sentence.

## The command

```rust
// crates/tervin-app/src/work.rs, beside the board's other commands; registered in lib.rs's
// generate_handler! as work::insights_series.
#[tauri::command]
pub async fn insights_series(
    state: State<'_, Arc<AppState>>,
    since: String,
) -> Result<InsightsSeries>   // on the blocking pool through commands::blocking, like task_list
```

**Where it lives, and the registration scanner.** In `work.rs`, the module that already holds the
board's commands, because both members now read only the board. `ipc.registered.test.ts` reads
`commands::` and `work::` registrations (`REGISTRATION`, `ui/src/lib/ipc.registered.test.ts:51`),
so it sees `work::insights_series` with no change to the scanner, and no third command module is
created. That is spec 053's reason for `code_map_read` (put the `#[tauri::command]` where the
scanner already reads; there, a thin wrapper in `commands.rs`) applied to the module the board's
commands are in. No new module under `crates/*/src/`, so `docs.cratemap.test.ts` is not engaged.

**The project, captured once.** `project_key(&state.project_root())` (`work.rs:1872`) is read once,
before either read, and handed to both, as `task_list` takes it (`work.rs:1044-1052`). The window
cannot name a project, and the answer carries no path.

**The window.** `since` is one RFC 3339 instant with an offset: the first instant of the local day
29 days before today, so the window is the last 30 local days, today included so far. The window
computes it because the host does not know the window's zone; T018 holds the generator across
both daylight-saving transitions and in a zone whose midnight is skipped. The host:

1. parses `since` with `DateTime::parse_from_rfc3339` and converts it to UTC, so two spellings of
   one instant (`2026-10-18T00:00:00+02:00` and `2026-10-17T22:00:00Z`) are one request;
2. takes `now` from `tervin_core::now()` once, before either read, and uses it for both;
3. refuses, with one fixed sentence and no partial answer, a `since` that does not parse, is not
   before `now`, or is more than `MAX_SPAN` before it. `MAX_SPAN` is 31 days (744 hours), argued
   beside the constant: where a zone moves by one hour, 30 local days are at most 721 hours
   (29 × 24, up to 24 hours of today, and the one hour an autumn change adds, which 30 days hold
   at most once), and 744 refuses a longer span with a day to spare for a zone whose rules move
   by more.

**A row is in the window when its own time `t` satisfies `since <= t < now`**, compared as parsed
instants. That holds for every time either read selects. An answer at or after `now` means the
gate was still open at `now`.

**No SQL time predicate.** Both reads select by project, and every selected time is parsed in
Rust, strictly: a value that does not parse is counted, never dropped by a string range and never
replaced with `now`. The board's writers all store `rfc3339`, the UTC `Timestamp`'s `to_rfc3339`
(`crates/tervin-work/src/store.rs:2944`), so a string range would select correctly today; parsing
every selected row is what lets a row that does not follow that form be counted rather than fall
outside a range unseen. A later member that needs an SQL bound on a large table serialises it
through the writers' own `rfc3339` (round 1, finding 4).

## The answer

```text
InsightsSeries {
  verdicts:   Member<VerdictCounts>,
  gate_waits: Member<GateWaits>,
}
Member<T>     = { ok: T } | { failed: &'static str }     // serde, externally tagged
VerdictCounts = { approve: u32, send_back: u32, reject: u32,
                  unreadable: u32,                       // this project's rows that could not be read
                  unscoped: u32 }                        // rows recording no project, at any time
GateWaits     = { requests: u32,                         // = answered + open + negative
                  answered: u32, open: u32, negative: u32,
                  median_ms: Option<u64>,                // over `answered` only
                  unreadable: u32, unscoped: u32 }
```

Each type is built field by field from counts and serialised as it is; nothing returned is text
read from a row. A member that fails is `failed` with its own fixed sentence, and the other is
still answered.

## The two reads

Both are new read-only functions in `crates/tervin-work/src/store.rs`, one statement each under
the board's connection lock, so each member is one consistent read. The two members are two
statements: a board write landing between them can be in one and not in the other, which is
acceptable because they are separate figures and neither is derived from the other.

### Verdicts: `Store::verdict_counts(project_root, since, now)`

```sql
SELECT v.id, v.verdict, v.created_at, t.project_root
  FROM verdicts v
  JOIN tasks t ON t.id = v.task_id
 WHERE t.project_root IN (?1, '')
 ORDER BY v.id
```

`verdicts.task_id` is `NOT NULL` with `ON DELETE CASCADE`, and `foreign_keys` is on
(`store.rs:913`, `:654`), so every verdict has its Task and the inner join loses none. Each row
goes to exactly one place, decided in this order:

1. `project_root = ''`: `unscoped`. A Task filed before the column existed, with no Spec to take
   it from, has no project, and empty is a record rather than a guess (`store.rs:160`,
   `:286-293`).
2. `created_at` does not parse, or `verdict` is not `approve`, `send_back` or `reject` (a word a
   later build wrote): `unreadable`.
3. `created_at` outside `[since, now)`: not counted.
4. Otherwise, that outcome's count.

These are counts of stored decisions, not of Tasks: a Task sent back and then approved is one
`send_back` and one `approve`. A verdict goes when its Task is deleted (the cascade); an archived
Task keeps its verdicts. The board prunes nothing by age. The three counts' sum is the
denominator Usage names, and a sum of zero draws no share.

### Gates: `Store::gate_waits(project_root, since, now)`

```sql
SELECT id, requested_at, answered_at, scope
  FROM (SELECT g.id, g.requested_at, g.answered_at,
               CASE WHEN g.task_id IS NOT NULL THEN COALESCE(t.project_root, '')
                    WHEN g.spec_id IS NOT NULL THEN COALESCE(s.project_root, '')
                    ELSE '' END AS scope
          FROM gate_requests g
          LEFT JOIN tasks t ON t.id = g.task_id
          LEFT JOIN specs s ON s.id = g.spec_id)
 WHERE scope IN (?1, '')
 ORDER BY id
```

**Scope precedence.** A gate with a Task is scoped by that Task's own `project_root`, and its
`spec_id` is not consulted even when the Spec names another project: `tasks.project_root` is the
Task's own record, written for the Tasks a Spec cannot speak for (`store.rs:791-796`). A gate with
no Task and a Spec is scoped by the Spec's `project_root` (`store.rs:721`). A gate with neither,
or whose parent row is missing, records no project. `gate_requests.id`, `tasks.id` and `specs.id`
are primary keys, so each `LEFT JOIN` matches at most one row and each gate is one row of the
result, counted once.

Each row goes to exactly one place, decided in this order:

1. `scope = ''`: `unscoped`.
2. `requested_at` does not parse, or `answered_at` is present and does not parse: `unreadable`.
3. `requested_at` outside `[since, now)`: not counted. A gate is in the window by when it was
   requested, so one requested earlier and answered inside it is not.
4. `answered_at` absent, or at or after `now`: `open`.
5. `answered_at` before `requested_at`, compared as parsed instants before any rounding:
   `negative`, in no median. A sub-millisecond negative is negative, not zero.
6. Otherwise `answered`, with `answered_at - requested_at` converted to whole milliseconds by
   truncation.

`requests = answered + open + negative`. **Median**: the answered durations sorted ascending; an
odd count takes the middle one; an even count takes the two middle values `lo <= hi` and returns
`lo + (hi - lo + 1) / 2`, their mean rounded half up to the millisecond, without overflow; none
answered is `None`. The spec's four answers after 1m, 2m, 3m 22s and 4m, and one open gate, give
`requests: 5, answered: 4, open: 1, median_ms: 161000` (2m 41s).

**What a gate is, today.** Every production row is a Task's review gate, written when the Task
enters review (`move_task`, `store.rs:1998-2013`) and answered by its verdict (`decide_verdict`,
`:2390-2416`). Plan and Spec gates have answering paths (`store.rs:1516-1527`,
`work.rs:2496-2508`) and no production writer asks one (`request_gate`, `store.rs:2565`, has test
callers only); the read covers them anyway, by the precedence above. A gate row goes when its Task
or its Spec is deleted (both foreign keys cascade, `store.rs:929-930`); nothing in production
deletes a Spec today.

## Scope

- **Both members are the open project's**, scoped as above, and Usage labels them "on this
  project's board". The rows that record no project are counted whatever their time and wherever
  they came from, and Usage says so: they cannot be placed in a project.
- **The window only.** The command is not added to `ctl` (`handle` matches a closed `Request`
  enum, `crates/tervin-app/src/ctl.rs:601`), the MCP server (`call_tool` matches explicit names and
  takes `block-engine`'s store, not the board, `mcp_server.rs:218`; `tools()` is the exhaustive
  list, `:156`) or the disclosure path (explicit projections of event payloads,
  `disclosure.rs:403`). Registering a Tauri command exposes it through none of them. T016 holds the
  MCP half by behaviour; `ctl`'s is held by its enum.

## Errors

- **A refused request** is a `CommandError` with code `invalid_request` and one fixed sentence:
  "The start of the window must be an RFC 3339 instant before now and no more than 31 days
  before it." The request's text is not echoed.
- **A failed member** is `failed` with a `&'static str` written for that member: "The board's
  verdicts could not be read." or "The board's gates could not be read." The type is what keeps a
  stored value out: `WorkError::Unreadable` formats the stored value into its message
  (`store.rs:396`), and `CommandError::new(code, e)` would carry that message to the window
  (`commands.rs:269-273`). The underlying error is not returned and not logged, because a log is
  a file that gets attached to an issue.
- **Neither read uses the board's row decoders** (`verdict_from_row`, `gate_from_row`, `parse_ts`
  at `store.rs:2955`), which fail a whole read on one unreadable value and name the value. They
  select the columns above and classify as above.
- **No registry read.** Round 1's `coverage` (each adapter's `cost_reporting`) went with the cost
  member, so nothing here touches the agent registry, discovery or a probe.

## Cost of the reads

Neither read is capped, so neither answer has a cap to report. Verdicts go through
`tasks_project` and then `verdicts_task` (`store.rs:835`, `:920`): the work grows with this
project's Tasks and every verdict they were ever given. Gates have no index on
`gate_requests(spec_id)` or `requested_at`, and this change adds none (no schema change), so the
read scans every gate row on the machine; the board writes one per Task entering review. Every
selected row is parsed, and the window's answered durations are held for the median, one `u64`
each. Both reads hold the board's connection lock while they run, so another board command waits
behind them; the command runs on the blocking pool, so the window is not blocked, and Usage says
it is reading until the answer arrives. **Not measured.** T019 measures both at 1,000 and 10,000
rows of each table against a real store file, or its row says "not measured". No frame budget is
claimed.

## What this command does not compute

### Approval wait from Thread events

Not computed. A request and its answer cannot be paired from what is stored.
`permission.granted` and `permission.denied` carry `request_id: Option<RequestId>`
(`crates/tervin-core/src/events.rs:495-506`), and every current writer of an answer writes
`None`: ACP (`crates/agent-runtime/src/acp/normalize.rs:465`), the Codex app-server
(`crates/agent-runtime/src/codex/app_server.rs:1036`), and Claude Code's hook denial, which mints
an id for the request and not for the denial (`crates/agent-runtime/src/claude/mod.rs:1286-1300`).
Claude Code's request and denial are also built together after the decision (`gate_events`,
`:1249`), so their times are one moment and measure no wait. Nothing is paired by proximity or by
action text. Usage says, in one sentence: "Approval wait is not recorded: answers carry no
request id."

### Cost and tokens per day

Not computed. A day's total needs each report to be a running total of one runtime session, so
that the difference between consecutive reports is what was spent between them. No stored
`cost.updated` records which accounting it carries, and for no runtime does the tree establish it
for the rows as stored:

| Runtime id | What writes its `cost.updated` | What the code establishes | Usable for a daily total |
|---|---|---|---|
| `codex` | `codex exec`: `turn.completed`'s usage, one turn's (`codex/normalize.rs:175-186`). The app-server: `thread/tokenUsage/updated`'s `total`, "the thread's running count" (`:358-371`) | Both go through one `cost_event` (`:242-293`) under one identity, `"codex"` (`codex/runtime.rs:79-83`, `codex/app_server.rs:499`), with the same payload and summary. The transport is chosen per launch, with a fall-back to `exec` when the binary does not answer as an app-server (`codex/runtime.rs:404-438`), and no event row records it | No: a running count and one turn's usage are the same row once stored. The `thread.started` summary differs ("Session started · codex app-server", `codex/normalize.rs:302`), but it is display text and not a record of accounting; inferring from it is declined, as pairing by proximity is |
| `claude-code` | `ingest_result` on each `result` (`claude/normalize.rs:1316-1333`) | Money is the `result`'s `total_cost_usd`, copied. Each token field is the largest value this process has seen (`absorb_usage`, `:1426-1446`, `max`), over per-message usage and the `result`'s. The normalizer lives as long as one process (`claude/mod.rs:567`), and a resumed Thread is a new process (`--resume`, `:436`). The one captured session (`crates/agent-runtime/tests/fixtures/claude_stream_sample.jsonl`) has one `result`, whose usage is the sum of that turn's two assistant messages; no capture in the tree shows a second turn or a resume | No: whether money is a running total across turns and across a resume is not observed, and a running maximum of each field is not a running total of tokens |
| local endpoints | each response's `usage`, overwriting the last (`local/mod.rs:1227-1233`) | The latest response's counts; never money (`:1231`) | No |
| ACP | nothing: `cost_reporting` is unsupported (`acp/mod.rs:250`) | | |

Usage keeps what it already draws: each runtime's newest report and the per-turn counts this
window saw (plan.md, "What Usage draws without a new command"). Its "Not drawn yet" sentence for
days changes to say why (plan.md, "What Usage says it cannot show"). The running maximum above
also bears on the per-turn count Usage draws today for Claude Code, which is `withCostPoint`'s
difference between two such snapshots (`ui/src/lib/store.ts:4731-4751`); that is outside this
command and is reported to the coordinating session, not changed here.

## Follow-up notes (not tasks of this spec)

1. **One request id through request and answer.** Each adapter that writes `permission.granted`
   or `permission.denied` carries the id of the `permission.requested` it answers, and Claude
   Code's hook writes its request when it is asked rather than with its decision. An
   event-vocabulary change with its own review. Rows already stored stay unpaired; a wait figure
   built on it counts only rows written after it, and says so.
2. **The accounting a cost report carries.** Each `CostSnapshot` says whether its counts are a
   running total of a runtime session, one turn's, or the latest response's, and the start of a
   session is recorded so a running total's baseline is known. Also a vocabulary change with its
   own review, and observed before it is believed: a captured two-turn and resumed Claude Code
   session, and a resumed Codex app-server thread. What round 1 settled for a daily member stays
   its starting point: the four token fields summed before one clamp at zero; stored order
   (rowid), not time order; a report with no token field skipped and never a baseline of zero;
   money absent kept apart from money zero and never priced from tokens; a contribution whose
   baseline is unknown left out and its day marked "incomplete: baseline not recorded"; and
   retention described as the setting it is (`retention_days`,
   `crates/tervin-app/src/state.rs:1399-1407`: zero keeps everything; pruning cuts by age through
   a day, `crates/block-engine/src/store.rs:1414`), never as days categorically not kept.

## Tests that will hold it

**Store tests, T015**, in `crates/tervin-work/src/store.rs`'s `mod tests`, against a real store
file, with rows written through the store's own writers (`create_task`, `move_task`,
`decide_verdict`, `request_gate`) and, for values no writer produces, by SQL on the same
connection:
`counts_each_outcome_of_this_project_in_the_window` (16, 7 and 2);
`a_task_sent_back_then_approved_is_two_decisions`;
`a_verdict_at_since_is_counted_and_one_at_now_is_not`;
`another_projects_verdicts_are_not_counted_and_a_task_with_no_project_is_unscoped`;
`a_verdict_whose_time_or_word_does_not_parse_is_unreadable_and_in_no_outcome`;
`a_deleted_tasks_verdicts_are_gone_and_an_archived_tasks_are_counted`;
`the_gate_median_is_over_answered_gates_and_the_open_one_is_counted` (2m 41s, 4 of 5);
`an_even_count_takes_the_mean_of_the_middle_two_rounded_half_up` (1,000 ms and 1,001 ms give
1,001);
`a_task_gate_is_scoped_by_its_task_even_when_its_spec_is_another_projects`;
`a_spec_gate_with_no_task_is_scoped_by_its_spec_and_counted_once`;
`a_gate_with_neither_task_nor_spec_is_unscoped`;
`an_answer_before_its_request_is_negative_and_in_no_median`, including one under a millisecond;
`an_answer_at_or_after_now_leaves_the_gate_open`;
`a_gate_requested_before_since_is_not_counted_though_answered_inside`;
`a_time_that_does_not_parse_is_unreadable_and_never_read_as_now`.

**Host tests, T016**, in `crates/tervin-app/tests/insights_series.rs`, against a real board file:
`two_spellings_of_one_instant_are_one_window`;
`a_since_that_does_not_parse_is_not_before_now_or_spans_more_than_31_days_is_refused_in_one_sentence`
(the sentence holds none of the request's text);
`a_30_day_window_across_a_daylight_saving_change_is_accepted` (721 hours);
`one_member_failing_leaves_the_other_answered_and_says_only_its_own_sentence` (a table dropped on
the same file);
`nothing_returned_carries_stored_text_on_success_or_failure` (one sentinel in Task titles,
verdict notes, gate summaries, another project's root, and an unreadable time and verdict word,
searched for in the serialised answer of a successful read and of a failed one);
`the_mcp_server_offers_no_such_tool` (`tools()` does not list it and `call_tool` refuses the name).

**Window tests, T018**, in `ui/src/surfaces/usage/`: the generator of `since` at local midnight 29
days back across both daylight-saving transitions and in a zone whose midnight is skipped (the
zone chosen from the tz database when the test is written, with the process zone set for the test
and restored); figures cleared on a project switch and a reply for the project left dropped; each
figure drawn with its denominator and its exclusions; and the two sentences of "What this command
does not compute".

## Owner questions this depends on

T004 (approval wait by deadline kind) is moot: approval wait from events is not computed. T005
(no per-verdict list) and T006 (no cycle time) stand. An answer that differs changes this gate
before a round is requested.

## Review record (T013)

### Round 1

Run on 2026-11-16 against `5a2769b`, recorded unedited in [review-round1.md](review-round1.md)
(`81cc49e`). NO-GO, blocking on: permission correlation and timing that do not exist; a
cumulative-accounting assumption that is false; missing-baseline uncertainty with no
representation; time windows that were wrong and underspecified; capped or unreadable populations
presented as complete.

### Round 1 findings and answers

| # | Finding (round 1) | Answer | Where it is held |
|---|---|---|---|
| 1 | P1. The permission pairing cannot measure the answers current writers record: ACP, the Codex app-server and Claude Code's hook denials write no request id, and Claude Code's request and denial are built together after the decision | Approval wait from Thread events is **not computed**. Usage says "Approval wait is not recorded: answers carry no request id." Propagating one id is follow-up note 1, not a task. Board gate waits stay, read from the board's own requested and answered times | "What this command does not compute"; plan.md, "What Usage says it cannot show"; T014 withdrawn; T018 |
| 2 | P1. `CostSnapshot` is not universally cumulative: Codex `exec` reports a turn, local endpoints the latest response; delta-and-clamp is not daily usage; four exactness rules for `withCostPoint` | Cost and tokens per day are **not computed**. Applying the rule "only observations whose accounting is known cumulative" to each runtime finds none whose stored rows qualify: Codex's running count and its per-turn usage are one row once stored, Claude Code's token fields are a running maximum and its money is observed over one turn only, local endpoints overwrite. The four rules are recorded as the starting point of follow-up note 2 | "Cost and tokens per day" and its table; follow-up note 2; T014 withdrawn; T018 |
| 3 | P1. Retention and missing baselines cannot be represented: no field for a lost baseline, an absent predecessor does not establish pruning, `events_kept_days` is a setting, zero disables pruning | No figure returned depends on event retention or a baseline. `events_kept_days` and `coverage` are out of the answer. The board prunes nothing by age; a verdict or gate goes only with its Task (or a gate with its Spec), and Usage says its counts are of decisions still stored. Retention as policy, zero included, and the per-day completeness status are recorded for the later member | "The two reads"; follow-up note 2; T015 `a_deleted_tasks_verdicts_are_gone_and_an_archived_tasks_are_counted` |
| 4 | P1. Raw request timestamps are unsuitable SQL bounds; the interval is underspecified; local-offset strings compare wrongly against stored UTC; no span bound; midnights unverified | One `since`, parsed and converted to UTC; `now` is the host's, taken once; refused unless `since < now` and the span is at most `MAX_SPAN` (31 days, argued); `[since, now)` for every selected time, compared as instants; no SQL time predicate at all, so no string comparison remains; the window generates `since` and T018 tests it across both transitions and a skipped midnight. A later SQL bound uses the writers' `rfc3339` | "The command"; T015 boundary tests; T016 request tests; T018 |
| 5 | P1. A capped or undecodable sample can be presented as an unanswered population: no `ORDER BY`, cap splitting, `row_to_event` drops invalid payloads, `parse_ts` substitutes now | No cap remains (the event reads are gone), and both reads `ORDER BY` the primary key. Every selected row lands in exactly one count by an ordered rule; a time or word that does not parse is `unreadable`, never dropped and never now; the board's decoders are not used. `open` is the gate row's own state (no answer, or one at or after `now`), not an answer that could not be correlated | "The two reads"; "Errors"; T015 |
| 6 | P2. The named indexes are access paths, not bounds; board reads uncapped; the exact median needs every duration; "not measured" cannot support a frame-budget claim | Stated as it is: verdicts through `tasks_project` and `verdicts_task`; gates scan `gate_requests`, no index added; uncapped; every answered duration held for the median; the board lock is held for the read; the blocking pool keeps the window responsive. The full gate query and the median rule are written out. Not measured; T019 measures or says so; no frame budget is claimed | "The two reads"; "Cost of the reads"; T019 |
| 7 | P2. Scope inside `approval_wait` mixed event and board populations under one uncounted number; Task-versus-Spec precedence; the host project and stale replies on `projectSwitches` | `approval_wait` is gone; `gate_waits` is one population, this project's board. Precedence: a Task's own project, a Spec's for a gate with no Task, neither is unscoped; each gate one row, counted once. Exclusions are counted by reason (`unscoped`, `unreadable`, `negative`), each in gate requests. The host captures the project once; Usage clears its board figures and drops a reply on a change of `projectSwitches` or the project root, as `useBoard` does (`ui/src/surfaces/board/useBoard.ts:262-277`, `:462-480`) | "Gates", "Scope"; T015 scope tests; T018 |
| 8 | P2. The no-text promise needs an error-path contract: `failed: String` forwards errors, and `WorkError::Unreadable` echoes the stored value | `failed` is a `&'static str` per member; a refused request is one fixed sentence; neither echoes input or a stored value; the error is not logged; the DTOs are built from counts. Sentinel tests cover a success and a failure. `coverage` is gone, so no registry, discovery or probe is reached | "Errors"; T016 |
| 9 | P2. A new `insights` module is invisible to the registration scanner (`commands::` and `work::` only), and T014 to T018 miss the cases that expose these defects | The command is in `work.rs`, which the scanner already reads, so neither a third module nor a scanner change is needed. T015 to T018 name the cases that still apply (exact boundaries, equivalent spellings, both transitions, invalid and long spans, times at and after now, malformed rows, cross-project and Spec-only gates, stale project replies, independent failures, serialised exclusion). The cases for the withdrawn members go with them into the follow-up notes; no fabricated request id appears in any test | "The command"; tasks.md T015 to T018 |

Round 1's other remarks, answered:

- `coverage` as a list of registered capabilities, absent-versus-zero money, `priced_by` and
  `ended`: withdrawn with the cost member.
- "verdict_outcomes counts surviving stored decisions": adopted, and said on Usage.
- "approval_wait.requests should count eligible recorded requests, answered … within the
  observation cutoff, and median_ms should describe only that sample": `gate_waits` defines
  `requests`, `answered` (before `now`) and `median_ms` over `answered` only, with even-count
  rounding and negative durations excluded and counted.
- Question 6, events by machine or project: moot, no event is read.
- Question 7, separation from `ctl`, MCP and disclosure: preserved and held by `ctl`'s enum and by
  T016's MCP test.

### Round 2

Requested with `docs/superpowers/plans/2026-11-16-011-review-brief-round2.txt`. Not yet run.


## Round 2 findings and answers

Round 2 is recorded in `review-round2.md`. Answered by the coordinating session.

| # | Finding | Answer |
|---|---|---|
| P2 | Usage and the plan claimed nothing from an earlier launch is drawn, which is false (stored Threads' newest reports are drawn; verdicts will be) | The words "and anything from an earlier launch" are removed from the string, the plan and both tests; the not-drawn row is now "Cost and tokens per day". Test `makes_no_claim_that_nothing_from_an_earlier_launch_is_drawn`. The sentence's reason stays: stored usage reports cannot be reliably totalled by day. |
| P3 | The Claude fixture's token sum | Described separately: input and both cache fields sum across the turn's distinct messages; output tokens do not (2 and 1 against the result's 107). Nothing here establishes accounting across turns or resumes (issue #194). |
| P3 | Classification boundaries left implicit | T016 and T017 gain the cases: a Task with an empty `project_root` whose Spec is in this project is unscoped (no fallback); an unscoped malformed row counts only as unscoped; a scoped out-of-window row with an unreadable selected field counts as unreadable; gates at exactly `since` and `now`; zero-length answered waits; no answered gate gives `median_ms: None`; each member failing alone in both directions; a span of exactly 744 hours accepted and one beyond refused. |
| P3 | The cost description | The verdict read also selects every unscoped Task's verdicts and may sort in a temporary B-tree; said so beside the gate read's full scan. |
| (gate :243) | A daily total does not necessarily require running totals | Reworded: "these stored reports cannot be reliably totalled by day". |
\n

## Round 3 findings and answers

Round 3 is recorded in `review-round3.md`. Answered by the coordinating session.

| # | Finding | Answer |
|---|---|---|
| P2 | "Nothing has run on this machine yet" claims more than an empty ledger shows | Now "No runs are recorded in this machine's ledger" (UsageSurface.tsx, and its DOM test). |
| P2 | "Last turn" derives a difference of two reports, which is wrong for a runtime that reports one turn (Codex exec: 100 then 80 showed 0) while the page says nothing is estimated | Withdrawn. Usage shows each agent's newest report as the runtime sent it ("Tokens in the newest report"), when it arrived ("Newest report: at HH:MM"), and how many reports the window saw ("Reports"); no token figure is derived from two reports. The about-sentence says some runtimes report a turn and others a running total and a report does not say which. Test `no_turn_figure_is_derived_from_two_reports` (fails against the old derived figure). The same derivation in `withCostPoint` elsewhere in the window is GitHub issue #194. |
| P3 | T016 and T017 lacked the round 2 cases; earlier paragraphs kept corrected wording | The cases are written into T016 and T017; a note at the head of this file makes the findings tables normative over earlier paragraphs. |

## Round 4 findings and answers

Round 4 is recorded in `review-round4.md` (`8f55604`): **T013, the narrowed `insights_series`
design: GO.** The built Usage surface: NO-GO on three P2s, answered below before the command was
built (T015 onward).

| # | Finding | Answer |
|---|---|---|
| P2 | "Reports" undercounts: it was the token series' length, and `withCostPoint` skips a report with no token field, so one `{total_cost_usd: 0.4}` drew $0.40 beside "no report seen in this window"; "Newest report" could point at an earlier token report | Usage no longer reads `costPoints`. From the Thread's own events: Reports counts every `cost.updated`, with the newest one's time; Tokens is the newest report that carried a token field and Cost the newest that carried money, each with that report's own time. Tests `a_report_with_money_and_no_tokens_is_counted_and_says_no_tokens_reported`, `tokens_are_the_newest_report_that_carried_them_at_that_reports_own_time`, `cost_is_the_newest_report_that_carried_money_at_that_reports_own_time` (`d480e63`). |
| P2 | A stored Thread with 5,001 reports: the loader reads the oldest 5,000, and Usage called the 5,000th "the newest" | The loader names its cap, `STORED_THREAD_EVENTS` (the host's own clamp), and marks a read that came back that long `readToCap`; the row says its figures come from the first 5,000 events loaded and later events were not read, and its last report is "the last loaded". The SQL is unchanged. A row the host drops for an undecodable payload makes a capped read one short and unmarked; written beside the field. Tests `a_thread_read_to_the_loaders_cap_says_later_events_were_not_read_and_calls_no_report_the_newest` and, through `openStoredThread`, `a_stored_thread_whose_timeline_reached_the_loaders_cap_says_later_events_were_not_read` (`1595b4b`). |
| P2 | A stored gate word the decoder does not know is read as Observed, so "Observed, not gated, 1 of 1" poses as an observation | The decoder is issue #195, a protected change handled separately. The gate section says, in one sentence: "A gate word this build does not know is read as Observed (issue #195), so that count can hold runs nobody observed." Test `says_a_gate_word_this_build_does_not_know_is_counted_as_observed` (`a07a3bf`). |
| P3 | "older ones are not kept" means token-series points; "Older runs are in History" at exactly 200; stale per-turn comments and test names | The first sentence went with `costPoints` (`d480e63`); the second is "Any older runs are in History" (`a07a3bf`); the per-turn field names, strings, comments and test names are replaced in the same commits. |

