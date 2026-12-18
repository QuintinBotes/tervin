# Plan: #162 (the audit never ages), #163 (two openers one version behind), #300 (a held Thread opened from a stored row cannot be stopped)

**Outcome after review round 3** (`review-round3.md`): **#163 built** (`f38b448d`, GO in every round).
**#162 and #300 taken out** with no code written: round 3, the last, said NO-GO to both, and each
issue carries the three rounds' findings. The plan below is round 3's subject, kept as the record for
whoever takes either up; round 3's findings are its starting point. Pre-existing defects the rounds
found are #311 to #315.

Branch `fix-storage-and-stop-issues`, cut from `origin/v3-p4-models` at `dd9b5ba4`. Written 2026-11-20
before any code; revised after review round 1 (`review-round1.md`: #162 NO-GO, #163 GO, #300 NO-GO)
and **again after round 2** (`review-round2.md`: #162 NO-GO, #300 NO-GO, #163 GO unchanged). The two
tables at the foot map each finding to the change. #162 touches the
`audit` table (the rules engine's audit) and the launch path; #163 adds a test to `block-engine`'s
migration tests; #300 touches `ui/src` only and calls the existing `thread_info` command, so no IPC
command is added or changed.

## Where each issue stands before this branch

- **#162 (H19).** Spec 037 split it in two. The Blocks half was a document defect: Blocks, their
  search rows and their spill files are kept by policy (`Store::prune_events`'s doc,
  `block-engine/src/store.rs:1449-1453`; `docs/ARCHITECTURE.md` "A notebook's output is never in the
  notebook"; spec 037 plan.md D3, reviewed in stores round 1, A1). The `audit` half was deferred
  (D4) on two findings: A2, a decision an unfinished command in *another process* still needs can be
  aged by this process's launch prune, and the Run sealed when that command ends then says `Ungated`;
  A3, an aged audit list reads "Nothing recorded yet" under an "Append-only" hint. D4's condition was
  that no decision an unfinished execution needs is aged, across processes; it was deferred because
  nothing told one process whether another was alive.
- **#163 (H20).** Fixed in `f6e8b53` (spec 037 T082 to T085, stores round 2 GO, part B) and struck in
  `docs/superpowers/plans/2026-11-14-open-work-issues.md`; the issue was never closed. Its tests are
  two real connections on threads, and one second process that is `/usr/bin/sqlite3` holding the
  lock. No test has two real processes each running Tervin's own migration.
- **#300.** Found by the #130 and #133 reviews (`specs/fix-thread-issues/review-*.md`); predates both.

## #162: the audit ages on the retention window, when nothing else can still need it

### What is aged, and what is not

- **Aged: `audit` rows older than the retention window**, at most 5,000 of them per launch, oldest
  first: `DELETE FROM audit WHERE rowid IN (SELECT rowid FROM audit WHERE ts < ?1 ORDER BY ts LIMIT
  5000)`, on the `audit_ts` index. Every `ts` in the table is written by `append_audit` through the
  same `rfc3339` as the cutoff, so the comparison is between strings of one format. The bound is
  about how long the write lock is held (below), not about how much may go: a backlog drains over
  launches and the task says how much is left.
- **Not aged: Blocks, their FTS rows, their annotations and their spill files.** D3 stands. Round 1
  showed (P1, P2) that a spill file no row in *this* database names can belong to a database that was
  moved aside, or to a command another process started, so no sweep of the spill directory is
  planned. Orphaned spill files are #312.
- **Not aged: `runs` (the ledger).** Never. The chain is verified from row 1 against `GENESIS`;
  removing its first rows would make `verify_ledger` report the chain as not intact, and the
  `runs_refuse_delete` trigger refuses it anyway. Nothing sealed is deleted.

### When, and under what lock

At launch only, in `AppState::with_terminals` right after the existing retention task and the same
way it runs: synchronously, on the launching thread, after this process's `Store` has opened and
before the window, any pane or any Thread exists, so this process has dispatched nothing and written
no decision. It gets a task row of its own. Only when the startup read of the window is above zero. Never from `history_set_retention`, which prunes events
mid-session while this process may have a command in flight; a shortened window ages the audit at the
next launch.

**One `BEGIN IMMEDIATE` transaction holds the write lock across the probe and the delete** (round 2,
#162-1 and #162-2). `Store::age_audit(key, default_days, probe)` in `block-engine`:

1. `BEGIN IMMEDIATE`. If another connection holds the write lock past the five-second busy timeout,
   the task ends skipped and says so; nothing was deleted.
2. **The probe**, supplied by `tervin-app` as a closure because it needs `libc` and `block-engine`
   has no `unsafe`, runs while this transaction holds the write lock. It answers alone, not alone, or
   inconclusive. Anything but alone: roll back, task skipped with the reason.
3. Read the retention window from `kv` (the key and default are `tervin-app`'s `RETENTION_KEY` and
   `DEFAULT_RETENTION_DAYS`, passed in). Zero: roll back, task ends saying the window was zero when it
   ran (round 1, #162-4: a setting another process committed before this transaction is the one
   obeyed).
4. `cutoff = now() - days`; delete at most 5,000 rows with `ts < cutoff`; count the rows still older
   than the cutoff; commit.

**Why the lock makes the cutoff's clock irrelevant.** While this transaction holds the write lock, no
other connection can insert an `audit` row; every `append_audit` elsewhere waits in its busy handler.
So the rows the delete can see were all written before the probe. Their writers are either still
alive, in which case they hold the dead-man-switch lock the probe looks for and nothing is deleted,
or gone, and a process that has exited holds no origin, no grant and no command whose end will read
a decision. A process that opens after the probe cannot write a row until this transaction commits,
and nothing is deleted after the commit. Round 2's sequence, the wall clock moved back two days after
the probe so that a later process writes a row with an old timestamp, cannot place that row before
the delete. Nothing here depends on timestamps being monotonic.

**How long the lock is held, and why 5,000** (round 2, #162-2). The probe is one `open` and one
`fcntl`. The delete of 5,000 indexed rows and the count are measured in the test that holds this
bound (`a_launch_ages_at_most_five_thousand_entries_and_says_how_many_remain` prints the time on a
real file), and the bound is chosen so that time is two orders of magnitude inside the five-second
busy timeout every other writer and opener waits for (`configure`): a writer meeting this
transaction waits, it does not fail. The existing launch prune of events already holds a write
transaction that its own comment measured at up to 3.96 s at 143k events, so this adds no wait an
ordinary launch does not already impose. If the measurement says 5,000 is not that far inside, the
number goes down, not the reasoning.

### How "no other process has it open" is known

SQLite's own first-opener test, asked the way SQLite asks it. Every connection to a WAL database
holds a shared POSIX lock on byte 128 of the `-shm` file (the dead-man switch) while it has the
database open, and a connection opening the file asks `fcntl(F_GETLK)` for a write lock on that byte
to learn whether any other process holds it (`unixLockSharedMemory` in the bundled `sqlite3.c`,
libsqlite3-sys 0.38.2, which asserts `UNIX_SHM_DMS == 128`). Rounds 1 and 2 confirmed the byte, the
read-only descriptor, the request, and probing after this process's own `Store::open`. `F_GETLK`
reports only other processes' locks, so this process's own does not count.

- `F_UNLCK`: no other process has the database open through SQLite's WAL index. Alone.
- Any lock reported: another process has it open (the app, `tervin mcp`, an older build, the
  `sqlite3` CLI). Not alone.
- The `-shm` file missing, the path not canonicalising, the open failing or `fcntl` failing:
  inconclusive.
- **The descriptor is never closed once opened**, whatever the query answered. POSIX releases every
  lock a process holds on a file when the process closes any descriptor for it (SQLite's
  howtocorrupt.html, section 2.2), and this process's own SQLite connection holds locks on that
  file. `std::mem::forget` on the `File`, with that reason beside it. One descriptor per launch.
- **Its scope, stated where the code is** (round 2, #162-4): an answer about one `-shm` inode at one
  instant, reached through the canonical database path. It cannot see a handle that opened the file
  and never read it, a reader opened `immutable=1`, a program with only the main file open, a second
  hard link to the database under another name, or a `-shm` file replaced under connections that
  still use the old one. None of those is a Tervin process in ordinary use: every Tervin opener reads
  the stamp inside `Store::open` before it returns, and so holds the lock from then on.

### Why an aged decision is never one a Block's end reads as its gate

A2's hazard is a `decided` row that `record_block` reads when a command ends, through
`gate_of_decision` (an origin's id) or `gate_for` (the newest row for a Thread and a command line).

- **Every gate writes its own row when it decides.** The agent arbiter writes `requested` and
  `decided` on every evaluation (`state.rs`, the `evaluate` path); `evaluate_action` and `ctl` do the
  same for an unattended actor (`commands.rs:2697-2730`, `ctl.rs:956-968`). Grants and origins live
  in the memory of the process that made them. So the true gate of a command that ends in process P
  is a row P wrote while alive.
- **The lock argument above** then covers it: such a row is either written by a process the probe sees
  (nothing deleted) or by one that has exited (no end will read it), and no row is written while the
  probe's answer is being acted on.
- **This process is at launch**: the task runs synchronously before the window, any pane, origin,
  grant or Thread exists, so this process has written no decision at all (round 2, #162-1's
  "startup boundary"). A command in a
  daemon-held pane that outlived the previous window is recorded by no one (replay bypasses the new
  `BlockBuilder` and the old origin is gone; rounds 1 and 2 confirmed).
- **What `gate_for` can still find, and what aging does to it** (rounds 1 and 2, #162-3,
  pre-existing, #313). `gate_for` reads the newest `decided` row for a Thread and a command line
  whatever its age, so a pane spawned with an old Thread's id that runs the same line can be sealed
  with the gate of an *earlier* run: a verdict about a command no gate evaluated this time. Once that
  earlier row is past the window, the same Run is sealed `Ungated`, drawn as "No rule asked", which for
  a command nothing gated in this run is the true sentence. With no genuine decision lost (above),
  this is the only sealed answer aging can change, and it changes a false verdict into the ledger's
  documented under-claim, never the reverse.

### What a person loses, and how they are told

- **Audit entries older than the window**, both halves of a pair or one of them: a request held for
  days before its answer can keep its decision and lose its request. Each entry carries the actor,
  the action, the phase, the verdict and, where recorded, the authority, scope, risk and reason. The
  Settings list shows up to 60 retained entries (`rules.tsx`, `auditRecent(60)`), drawing time, actor,
  phase, verdict and action.
- **What the ledger still proves: nothing changes.** `verify_ledger` reads only `runs`; the gate a Run
  ran under is a sealed column of that row, copied when the row was written; no reader joins a sealed
  Run back to its audit pair (`run_trace` reads the Run, its Block and its Thread's events). What goes
  is the ability to read, after the window, the request and decision a Run's gate was copied from.
- **The task row** (Diagnostics, `useStatus.ts`), titled "Age audit entries past the retention
  window", with the effective window in its result rather than the title (round 2, #162-5). It ends
  one of these ways, each distinguishable: succeeded, "{n} entries older than {days} days deleted"
  with ", {m} more go at later launches" when the bound was reached; succeeded with nothing deleted
  and a note saying why: "another process has the workspace database open", "Tervin could not tell
  whether another process has the workspace database open: {reason}", "another connection held the
  database's write lock", or "the retention window was zero when this ran"; or failed with the
  error, and since the delete is one transaction a failure deleted nothing. A task of its own, so
  the existing retention task's outcome and the startup notice's "Nothing was lost" keep describing
  only what they did.
- **Copy that becomes false, and the tests that hold it, changed in the same commit** (A3; rounds 1
  and 2, #162-6 and #162-5). Every sentence says "may" where the deletion depends on the probe, and
  says what zero does:
  - `settings.auditLog.hint` ("Append-only. Records what was requested, what was decided, by whom,
    and what ran."): "What was requested and what was decided, and by whom; up to the newest 60 are
    shown. Nothing edits an entry. A launch may delete entries older than the retention window, and
    does so only when no other process has the database open; a window of zero keeps them." ("what
    ran" goes: a step can be allowed and then cancelled before it is sent.)
  - The list's empty state ("Nothing recorded yet. An entry is written when ..."): "No entries are
    held. An entry is written when a Thread asks to run something and when a rule decides about it;
    older ones may have been deleted by the retention window." Drawn only after a read that
    succeeded: today the list starts as `[]` and draws its empty state while the read is in flight
    (pre-existing, round 2, #162-5), so the state becomes `null` until the read answers. With the
    matching rows in `components/empty.dom.test.tsx` and `components/indication.dom.test.tsx`, and
    the comments in `rules.tsx` that call the log append-only.
  - `settings.retention.hint` ("Prunes agent transcripts and saved output at launch; zero switches
    it off. ..."): "Prunes agent transcripts and saved output at launch, and may age audit entries
    there too when no other process has the database open; zero switches all of it off. ..." (the
    ledger sentence kept).
  - History's own retention control (`PromptHistory.tsx`): the footer "This covers agent transcripts
    only. Commands and their output are never deleted." becomes "This covers agent transcripts now,
    and audit entries at a later launch. Commands and their output are never deleted."; the buttons'
    titles say the same split: "Delete agent events older than N days now, and audit entries at a
    later launch" and "Never delete agent history or audit entries".
  - `settings.section.rules` ("... and the append-only record of both."): "the record of both".
  - `crates/rules-engine/Cargo.toml`'s description ("an append-only audit log"): "an audit log".
  - `append_audit`'s doc ("Append-only by contract: nothing updates or deletes from this table"),
    `origin.rs`'s and `docs/ARCHITECTURE.md`'s sentence resting on it ("append-only by contract"):
    "nothing updates a row", which is the property the consumption argument needs; ARCHITECTURE.md's
    retention paragraph names the audit, the lock, the probe and its scope.
  - `block-engine/src/lib.rs`'s `audit_log_is_append_only_and_ordered_newest_first`: renamed for what
    it asserts, `an_audit_entry_reads_back_newest_first_as_written`.
  - `ROADMAP.md`: the research note at `:105` ("chain `audit`, which nothing prunes") and W5
    ("Hash-chain `audit`") marked superseded by this change where they say the audit is never pruned.
  - `docs/INDICATION.md`'s row for `auditRecent` quotes the old sentence; it gains the new one.

### Tests, written first and seen failing

Real SQLite files; the probe tests use a real second process.

- `block-engine`: `audit_entries_older_than_the_window_are_aged_and_the_ledger_is_not_touched`
  (rows either side of the cutoff and a sealed run; afterwards the old rows are gone, the newer ones
  are there by id, `verify_ledger` and `all_runs` answer as before);
  `the_window_is_read_under_the_lock_so_a_zero_written_since_ages_nothing`;
  `an_answer_other_than_alone_ages_nothing` (not alone and inconclusive);
  `nothing_another_connection_writes_lands_between_the_probe_and_the_delete` (inside the probe
  closure, a second connection tries to append an audit row with a short busy timeout and is refused
  busy; after the commit it succeeds and the row survives);
  `a_launch_ages_at_most_five_thousand_entries_and_says_how_many_remain` (5,001 old rows; one
  survives; the count says one; the elapsed time is printed and asserted under one second).
- `tervin-app` (`tasks.rs` tests): `another_process_holding_the_database_open_skips_the_audit_and_says_why`
  (`/usr/bin/sqlite3` reads the file and prints a line; nothing is aged; the task note names the
  reason; returns early with a line when `/usr/bin/sqlite3` is absent);
  `alone_the_launch_ages_the_audit_and_counts_what_it_deleted`;
  `a_probe_leaves_this_processs_own_hold_on_the_database_in_place` (this process opens the file
  through a `Store` and probes it; the test binary, re-run as a second process, probes it and must
  find it held, which it would not if the probe had closed a descriptor);
  `a_missing_shm_file_is_inconclusive`.
- UI: the audit list's hint and empty state say neither "Append-only" nor "Nothing recorded yet", and
  the empty state is not drawn before the read answers.

## #163: what each process sees during a migration (GO in round 1)

Landed in `f6e8b53`; nothing in `migrate` changes here. Two processes A and B open one file a version
behind (a schema-1 workspace: `runs.task_id` and `runs.spec_hash` missing), **already in WAL mode**,
as every file a Tervin build has written is.

1. Each reads the stamp without a lock and refuses a newer one (`refuse_a_future_schema`), then
   `configure` sets WAL (a no-op on a file already in WAL) and a five-second busy timeout.
2. A's `BEGIN IMMEDIATE` takes the write lock. B's waits in its busy handler. SQLite drops the
   unsuccessful begin's read snapshot before each retry, so when B gets the lock it reads the file as
   A committed it (round 1 confirmed against the bundled `sqlite3.c`).
3. A, under the lock: refuses a newer stamp, reads `from`, runs the batch, adds the missing columns,
   creates the three indexes, rebuilds `annotations_fts` from `block_annotations`, runs the numbered
   steps above `from` (none: `UPGRADES` is empty), stamps, commits.
4. B, under the lock: reads the current stamp, so no numbered step and no restamp; the batch, column
   check, indexes and index rebuild run again, find nothing to add, and the rebuild leaves each
   annotation indexed once; commits.
5. If A holds the lock past five seconds, B's begin returns `SQLITE_BUSY` before any statement and
   B's open fails as `StoreError::Busy`, by name, having changed nothing (spec 037 D5). The board
   (`tervin-work`) is the same, with its unlocked "already current" return and its steps before its
   batch.

**Not covered, and filed as #311** (round 1, #163-1, pre-existing): a file in rollback-journal mode opened by
two processes at once (a brand-new file, or one switched out of WAL offline) can fail in
`configure`'s `PRAGMA journal_mode=WAL` with a plain `SQLITE_BUSY` from a read-to-write upgrade,
before `migrate`'s named wait, and that journal-mode change can persist before a later failure.

**The test**, in `block-engine`'s `migration_tests`:
`two_processes_bringing_a_schema_one_workspace_forward_at_once_both_succeed_and_index_each_annotation_once`.
Its claim is narrower than two production opens, and its doc says so (round 1, #163-2): each process
runs `Store::configure` and `Store::migrate`, not `Store::open`, with a busy handler in place of the
five-second timeout, on the WAL fixture. The test binary re-runs itself as the second process (the
pattern `git-service` and `tervin-work` already use, `--exact <name> --nocapture`, an environment
variable naming the file). A schema-1 copy holding two annotations; a third connection holds the write
lock; the child's busy handler prints one flushed line the first time it waits, which `--nocapture`
lets through to the pipe, and this process waits on a thread with the existing named-thread
handler; the holder lets go once both are known to be waiting. The wait for the child's line is
bounded on both sides: its busy handler gives up after thirty seconds, and this process reads the
pipe on a thread of its own and gives up, killing the child, after sixty (round 2, #163).
Both must succeed (the child's exit status and its "1 passed"); then, read through plain connections
and before any further `Store::open` (another open would repair a doubled index), each column exists
once, the three indexes exist, the index holds each annotation once with its own text (grouped by
id), and the stamp is current. **Done and seen failing**: with `f6e8b53^`'s `migrate` put back
locally, six runs out of six failed with `duplicate column name: task_id`, five in this process and
one in the second; restored, five out of five passed. Nothing of the put-back is committed.

## #300: every route that opens a stored row asks the registry, and End Thread and Kill follow its latest answer

**Cause.** After a webview reload, `loadRecentThreads` makes every stored row `storedOnly: true`,
`info: null`, and `interruptedByRestart` for a stored state that was not terminal. Graph's
`loadThreadEvents` fills the events and leaves the flags. Opening the row then never asks the
registry: Agents' and the Deck's `openStoredThread` returns early for a row that has events, and
Graph's own Open (`useFleet.ts:335`) and node click call `setActiveThread` directly. So the header
hides End Thread (it needs `info.running || info.accepts_input`), the Deck disables Kill (it needs
`!storedOnly`), and the composer's poll does not start for a finished row.

**The narrowest change that ends the lockout** (round 2 narrowed it): the two controls that end a
session, End Thread and Kill, follow the registry's latest answer for a stored row. Nothing else that
reads `storedOnly` changes. `storedOnly` keeps meaning "read back from the database" and is never
cleared by finding a session (round 1, #300-2), and `openStoredThread`'s fetch path is left exactly
as it is today (round 2, #300-3 and #300-4: preserving provenance there newly exposed Clear history
and removed `@Thread` and handoff destinations, so it is not done).

**Change, in `ui/src` only.**
- `setActiveThread(id)`: when the row is `storedOnly`, asks the registry, `refreshThreadInfo(id)`.
  This is the seam Graph's Open, Graph's node click, Diagnostics and the composer go through.
- `openStoredThread`: both of its paths end by awaiting `refreshThreadInfo(threadId)`.
- `refreshThreadInfo`: **the latest request's answer wins** (round 2, #300-1). A per-Thread counter
  is taken before the call; an answer arriving after a later call was made is dropped, so a slow
  positive reply cannot reinstall `info` after a later `null`. This holds for every row, live ones
  included, which had the same race. When an accepted answer is a session, it also drops
  `interruptedByRestart` (a webview reload did not end that session).
- End Thread (`ThreadPanel.tsx`) and the Deck's Kill confirm (`useThreads.ts`) re-read the registry
  in `finally` rather than only on success (round 2, #300-1): `thread_stop` can fail in its worktree
  cleanup after the session has already been shut down and removed, and a failure must not leave the
  last positive answer standing.
- The Deck's Kill (`useThreads.ts`): enabled when `!storedOnly || info != null`. Pause keeps today's
  condition, `!storedOnly` (round 2, #300-2: a Codex interrupt between turns returns success and does
  nothing, so offering Pause on a recovered row would add a control that does nothing; the same
  no-op on an ordinary live row is pre-existing, #314). The kebab's reason sentence follows: a
  stored row whose session is held reads the live reason, not "a record".
- Agents (`useAgents.ts`): unchanged. Its row Stop is a turn interrupt with the `storedOnly` and
  `working` conditions it has today, and its single-row Forget stays where it is (round 2, #300-3:
  the Forget offered on a held row before any lookup is pre-existing, the #130 family).

**What a held stored row then offers.** After any route that opens it, End Thread when `running ||
accepts_input` and Kill whenever the registry's latest answer is a session. After End Thread or Kill,
successful or not, the next answer is read; once it is `null`, `info` goes and both controls go with
it. An exited ACP session still held with both flags false gets Kill and not End Thread, as a live
row does. A row the registry does not hold keeps exactly the controls it has today.

**Not changed, and why.** Pause, handoff targets, `@Thread` candidates, Agents' Stop and Forget, and
Clear history: each reads `storedOnly` as today. A session removed by a board verdict leaves the
window's last answer until something reads again, for a live row as much as a stored one
(pre-existing, #315). The macOS menu omits a held Thread whose stored state is terminal
(`macos.rs` `held_threads`), for a live row as much as for this one. The Deck before a stored row is
opened still draws it as a record. The event-loading ambiguity round 2 names (#300-5, a live event
landing before the stored transcript is read) is pre-existing and untouched: a positive answer says
the registry holds the session, and nothing here claims it says the timeline is loaded.

**Tests, written first**, `ui/src/lib/store.heldstored.dom.test.tsx` (jsdom, the real store, `api`
spied, `ThreadPanel` and `useThreads` rendered):
- `a_held_thread_opened_from_agents_after_graph_loaded_it_offers_end_thread_and_kill`;
- `a_held_thread_opened_before_graph_loaded_it_offers_end_thread`;
- `a_held_thread_chosen_in_graph_offers_end_thread` (through `setActiveThread`, as Graph's Open and
  node click do);
- `after_end_thread_the_row_offers_neither_end_thread_nor_kill`, and the same when `thread_stop`
  rejects after the registry has dropped the session;
- `a_slow_positive_answer_arriving_after_a_later_null_is_dropped`;
- `a_stored_row_the_registry_does_not_hold_offers_no_end_thread_and_no_kill` (the Graph-preloaded
  path);
- `pause_stays_off_on_a_held_stored_row`.

## Commits

One per issue, each named with its number: `(#162)`, `(#163)`, `(#300)`. Before the last: the
crates' own suites (`block-engine`, `tervin-app --lib` and its related test files), clippy with
`-D warnings`, `cargo +1.97.1 fmt`, and for the UI vitest on `ui/src/surfaces/settings`,
`ui/src/surfaces/terminal`, `ui/src/surfaces/agents`, `ui/src/surfaces/graph`, `ui/src/components`,
`ui/src/*.test.ts`, `ui/src/lib`, `ui/src/design`, then `pnpm lint` and `pnpm typecheck`.

## Round 1 and what changed

| Finding | Change |
|---|---|
| #162-1 P1, a moved-aside database's spill files | The spill sweep is taken out; orphaned spill files are #312 |
| #162-2 P2, a spill created after the probe; a path that is a link | Same |
| #162-3 P2, the probe passes and the cutoff is computed late | `before` is taken before the probe and every cutoff is measured from it |
| #162-3, `gate_for`'s age-blind read (pre-existing) | Stated, with what aging does to it (only ever to `Ungated`); #313 |
| #162-4 P2, a superseded retention setting | The setting is read inside the delete's transaction |
| #162-5 P3, an inconclusive probe | Missing `-shm` or any failure skips; the descriptor is kept even on failure; the probe's blind spots are written down |
| #162-6 P3, copy and tests | Every site listed above; the audit is its own task with three distinguishable endings |
| #163-1 P2 (pre-existing), rollback-journal files | #311; the account says WAL |
| #163-2 P3, the test's claim | Narrowed and said in the test's doc; bounded wait; both exits checked; index read before any reopen |
| #300-1 P2, Graph's Open | `setActiveThread` asks the registry for a stored row |
| #300-2 P2, controls outliving Stop | `storedOnly` is never cleared by a session; End Thread and Kill key on `info` (the fetch-path change was withdrawn after round 2) |
| #300-3 P3, the two routes in tests | Tests for both opening paths, Graph's Open and after Stop |

## Round 2 and what changed

| Finding | Change |
|---|---|
| #162-1 P2, a later opener's row older than a cutoff fixed before the probe (clock moved back) | One `BEGIN IMMEDIATE` holds the write lock across the probe and the delete, so no row is written between them and the cutoff's clock does not matter; the task runs synchronously at launch, before this process can decide anything |
| #162-2 P2, the delete's transaction starving another process's audit writes | At most 5,000 rows per launch, the time measured in the test and held two orders of magnitude inside the five-second busy timeout; a backlog drains over launches and the task says how much remains |
| #162-3 P2 (pre-existing, #313), a stale verdict becomes `Ungated` | Stated: with no genuine decision lost, the only sealed answer aging can change is a verdict about a command no gate saw this time, and it becomes the true "No rule asked" |
| #162-4 P3, the probe's scope | Written as an answer about one `-shm` inode at one instant, with its blind spots |
| #162-5 P3, copy and outcomes | "may" wherever the probe decides, zero said, "up to 60 retained"; History's footer and titles split now from a later launch; ROADMAP `:105` and W5, INDICATION's row; the empty state drawn only after a read; the effective window in the task's result, and a zero found under the lock said |
| #300-1 P2, a slow positive reply after a later `null`; a failed cleanup skipping the re-read | The latest request's answer wins, for every row; End Thread and Kill re-read in `finally` |
| #300-1, a board verdict's stop leaves the last answer (pre-existing) | #315 |
| #300-2 P2, Pause a no-op between Codex turns | Pause keeps today's `!storedOnly`; the live-row no-op is #314 |
| #300-3 P2, Forget and Clear history | Agents and Clear history unchanged; the fetch path's provenance change is withdrawn |
| #300-4 P2, destinations removed by the fetch path's change | Withdrawn with it |
| #300-5 P3, event loading | Stated as untouched and pre-existing; no claim that a positive answer means the timeline is loaded |
| #163 P3, the parent's read had no deadline | The pipe is read on a thread with a sixty-second deadline |
