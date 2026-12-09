# Plan: #162 (audit is never aged), #311 (a bare busy before the named wait), #312 (orphaned spill files)

**Outcome after round 2** (`review-round2.md`): **#162 is taken out of this branch**; its round-2
code was never committed. Rounds 1 and 2 here, after three rounds on `fix-storage-and-stop-issues`,
each closed the last round's findings and found new P2s in the same place: proving that a live
process's seal can never read a different gate because another launch deleted audit rows. Round 2's
standing findings: merging a process's remembered decision with the table can turn `EnforcedDeny`
into `EnforcedAllow` once the newer row is aged; a bounded memory of decisions can evict a genuine
one; a tie group the size of the backlog makes the batch scan unbounded under the write lock. What a
next attempt needs, per round 2: pin a decision's verdict to the outstanding dispatch (the origin)
and a Thread-keyed Block's gate at the Block's start, so memory is bounded by work in flight rather
than by history, and never merge memory with the table; delete whole `ts` tie groups only, on an
index whose order the delete follows. The findings are posted on #162.

**Round 3 covers #311 and #312 only**, both rewritten after round 2 (sections below, "After round 2").

**Outcome after round 3** (`review-round3.md`): **#311 GO**, built. **#312 NO-GO**; it touches no
protected surface, so it is kept, with round 3's findings answered in the code and the one that
remains stated in `review-round3.md`.

Branch `fix-daemon-and-storage`, from `origin/v3-p4-models` at `94cad7e8`. #363 (daemon exit status)
is on the same branch and touches no protected surface.

Protected surfaces touched: the `audit` table and the two gate lookups the seal reads (#162), and
`block-engine`'s `Store::open` (#311). #312 now touches only `builder.rs`'s spill file and deletes
nothing; it stays in this review because it changes where a Block's full output lives.

**After round 1** (`review-round1.md`, NO-GO on all three) the plan was rewritten, not patched:
- #312 no longer sweeps anything. Round 1's P1 and three P2s were all about deciding whose a file
  is; a spill file now has no name until its command ends, so there is nothing to decide.
- #162 no longer needs any registry of live processes (round 1's P2 on a moved `sessions`
  directory, its rowid-ceiling case, and its FIFO `floor`). A process keeps the decisions it wrote
  in memory, so no seal depends on an audit row surviving. The delete is a prefix in `gate_for`'s
  own order, and the window is read under the write lock.
- #311 names a busy on the opening reads, caps the whole switch at one patience, and is tested
  with the immediate-busy upgrade and an outlasted first read.
The table at the foot maps each round-1 finding to its answer.

Earlier attempt at #162, three NO-GO rounds: `specs/fix-storage-and-stop-issues/`.

## #312: a spill file has no name until its command ends

`builder.rs`. **After round 2:** no copy fallback (round 2's `ENOSPC` and cross-pane stall P2s), no
removal of any name this call did not just create (its `EEXIST` P2), the boundary write fixed (its
duplicated-head P2, pre-existing and exposed by the test), capture-write errors carried to the end,
and the blank-tail trim keyed on whether the whole output fitted inline.

- `open_spill`, macOS: create `<spill_dir>/.<id>.raw.part` (`create_new`, read+write). Unlink it; if
  the unlink fails, close and fall back. Then **probe**: `fclonefileat` the still-empty unnamed file to
  `.<id>.raw.probe` and remove the probe. If the clone fails (a volume that cannot clone), close the
  descriptor (nothing remains) and fall back. Fallback, and every other platform: today's behaviour, a
  file named `<id>.raw` from the start (`shortcut:` comment). `InFlight.spill` records which it is.
- Writes: the seed is the inline head; each chunk then writes only `bytes[take..]`, the part the
  inline head did not take (today a span crossing the cap writes its head twice). The first write
  error is kept.
- `finish_command`, before the finished Block exists (so before any row names the path): if a write
  failed, or the flush fails, or (unnamed) `fclonefileat(fd, CWD, <spill_dir>/<id>.raw)` fails, the
  Block has no spill path and its `note` says the full output could not be saved, why, and how much
  the Block holds; a named-from-start file is then removed (no row will name it), an unnamed one goes
  with its descriptor. `truncated` is not set for this, so "truncated at the capture limit" is never
  claimed for it. A clone copies no data and needs no space for a second copy.
- The blank-tail trim (#188) runs only when `written <= MAX_INLINE_OUTPUT`.
- Crash table: before the unlink, an empty `.part` remains; between the probe clone and its removal,
  an empty `.probe` remains (both microseconds, stated). After the unlink, nothing. After the final
  clone, before the row: a `<id>.raw` orphan, as today. Nothing reads dotted names in `spill_dir`.

## #162 (withdrawn after round 2; kept as the record): the audit ages, and no seal depends on an aged row

Blocks and spill files stay kept by policy (spec 037 D3). `runs` is never touched.

**1. A process remembers the decisions it wrote** (`block-engine/src/store.rs`). `Store` gains a
mutex-guarded record filled by `append_audit` for every `phase = 'decided'` row it inserts: by id
(decision, ts, rowid), and by `(thread_id, action)` the newest such row (ts, rowid, decision). Bounded
at 50,000 ids, oldest evicted first (`shortcut:` comment: an evicted decision falls back to the table,
which only matters if its command outlives 50,000 later decisions and the retention window).
- `gate_of_decision(id)`: the remembered decision if this process wrote `id`, else the table, as today.
- `gate_for(thread, action)`: the table's newest row for the key (now also reading its `ts` and
  `rowid`) and the remembered one are compared by `(ts, rowid)`, the order the SQL already uses, and
  the greater wins. While nothing has been aged the remembered row is one of the table's rows, so
  the answer is exactly today's.
- Every decision a seal in process P can read as its true gate was written by P's own `Store`: the
  arbiter, `evaluate_action`, and `tervin ctl`, which round 1 confirmed goes through the receiving
  app's Store and origin queue. So deleting the row cannot change what P seals. What the table alone
  still answers is a decision from another process or an earlier launch, which is #313's stale read.

**2. The delete** (`Store::age_audit(retention_key, default_days, limit) -> Result<AuditAged>`), at
launch only, synchronously in `AppState::with_terminals` right after the existing prune, never from
`history_set_retention`. One `BEGIN IMMEDIATE` transaction:
1. Read `retention_key` from `kv` under the lock. Absent: `default_days`. Unparsable or zero:
   roll back, nothing aged (round 1's superseded-setting P2: a zero another process committed first
   is obeyed; a read error is not turned into 30 days).
2. `cutoff = rfc3339(now - days)`.
3. `SELECT rowid, ts FROM audit ORDER BY ts, rowid LIMIT ?limit` (on `audit_ts`); keep the leading run
   with `ts < cutoff`; delete those rowids one by one through a prepared statement. `limit` = 5,000.
   No count; "more may remain" is whether the whole batch aged.
4. Commit.

The deleted rows are always a prefix of the table in `(ts, rowid)` ascending, which is `gate_for`'s
order reversed. So for any key the row `gate_for` returns is the last of that key's rows to go: a
partial delete can turn an answer into no answer (the under-claim `Ungated`), never into another
verdict, whatever the clocks did (round 1's P2: the `denied` stamped earlier goes first).

**What still is not protected.** An older build's app (no memory of its decisions) running a gated
command whose decision row has aged past the window (by its timestamp, so a forward clock correction
can age it sooner): that Run says `Ungated`. Stated in the code.

**Work under the write lock.** At most 5,000 index entries read (plus a tie group at the boundary
for the partial sort) and 5,000 rowid deletes; no count, no filesystem access. The existing launch
prune of events already holds a longer write transaction at the same point. A process suspended while
holding any write lock stalls other writers today; this adds one more such window at launch, of the
same kind.

**#355.** Audit aging deletes no Thread row and no event; the transcript prune is unchanged.

**Copy.** `settings.auditLog.hint` drops "Append-only": nothing edits an entry, and entries older than
the retention window can be removed at launch. `settings.retention.hint` adds the audit to what the
window can prune at launch. History's retention line (`PromptHistory.tsx`), which says it covers
transcripts only, names transcripts, saved pane output and the audit, and that commands, their output
and the ledger are kept. "Can", and nothing promised about a later launch.

## #311: every wait before the migration's lock is named

**After round 2:** the retry loop is withdrawn (round 2's double-spent budget and its test that could
pass without the retry). The issue's contract is "waits and succeeds, or fails by name having changed
nothing", and a refused switch changed nothing, so it is named rather than retried.
- `Store::open`'s and `migrate`'s first `user_version` reads map a busy to `StoreError::Busy`.
- `configure`'s `PRAGMA journal_mode=WAL` maps a busy to `StoreError::Busy`: both SQLite's
  timeout (a reader outlasting rusqlite's default 5 s handler) and its immediate refusal of a second
  switcher's upgrade. The header is not changed by a busy switch.
- No new wait is promised; the waits are SQLite's own per statement, as today.

## Tests (each fails before its change)

- #312 `a_spill_file_is_unnamed_until_its_command_ends_and_nothing_is_left_if_it_never_does`: one
  span crossing the cap; while it runs `spill_dir` holds no name; the kept file's length equals
  `total_bytes` (today it is the head twice over); a builder dropped mid-command leaves no file.
- #311 `an_opener_whose_switch_to_wal_is_outlasted_fails_by_name` (a reader holds a rollback-journal
  file past the wait; today a bare SQLite error; the journal mode is unchanged) and
  `an_opener_whose_first_read_is_outlasted_fails_by_name` (`BEGIN EXCLUSIVE` held; today a bare
  SQLite error).

## Round 1 findings, answered

| Finding | Answer |
|---|---|
| #162 P2 clock-moved-back pair flips `EnforcedAllow` to `EnforcedDeny` | Prefix in `(ts, rowid)` order: the key's `gate_for` row goes last. Test is round 1's sequence. |
| #162 P2 moved `sessions` directory / second data root misses a floor | No registry: decisions a seal needs are held in the writing process's memory. |
| #162 P2 superseded retention setting; read error became 30 days | Window read in the transaction; zero or unparsable ages nothing. |
| #162 P2 writer contention | Bounded batch, no count, no I/O under the lock; same kind as the existing prune's window. |
| #162 rowid ceiling; older-build qualifier | No rowid floor any more; the older-build case is stated by timestamp age. |
| #162 History copy | Updated with Settings. |
| #311 P2 opening read bypasses the name | Both opening reads mapped. |
| #311 test missed the upgrade; inner waits exceed 5 s | Two coordinated switchers and an exclusive holder; the busy timeout is set to the remaining budget per attempt. |
| #312 P1 symlinked session directory | No sweep, no session directories. |
| #312 P2 replaced lock, FIFO floor, registration failure | Nothing to lock or read: removed with the sweep. |
| #312 P2 `EXDEV` loses completed output; false "truncated" | Both names in `spill_dir`; clone, else copy then rename; a failure is a note, not `truncated`. |
