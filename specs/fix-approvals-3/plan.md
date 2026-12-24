# fix-approvals-3: plan

Six issues. Each fix is its own commit, so a NO-GO on one never holds the others. Two touch
protected surfaces and are reviewed here: #375 (approvals and audit) and #384 (the ledger's
write path; the seal format is unchanged). The rest are listed so the review sees the branch.

## #375: a hook can expire before it gets a person's answer while an audit row waits on SQLite (protected: approvals, audit)

**Outcome: taken out after round 2 (NO-GO in rounds 1 and 2), so none of this code is on the
branch.** Round 2 confirmed that a Deny with a registered waiter was fixed. It also found P1s
that a small change cannot close. An Approve still reads the Touch ID setting under the store's
one mutex, so an on-time approval can come back to the hook as `Unanswered`. Synchronous audit
inserts on other arbiter calls can take every Tokio worker the hook's reply needs. Closing these
means a settings read that does not go through the writer's mutex, and an ordered per-request
audit writer off the Tokio workers. That is new mechanism and needs its own spec, so a third
round was not spent. The standing findings are posted on #375.

**Today.** `TervinArbiter::decide` (crates/tervin-app/src/state.rs) evaluates, writes the
`requested` audit row, and for `RequireApproval` registers the waiter, writes the `held` row,
reads the notification setting and posts the banner, and only then starts
`timeout(wait, woken)`. The store is one connection behind one mutex with a five-second busy
timeout. With another process (`tervin mcp`, `ctl`) holding SQLite's write lock, each of those
writes waits up to five seconds. The request is already pending, so a person can answer at
once, but the arbiter does not poll the receiver until both writes return. A Claude Code hook
gives up after five seconds; on a runtime older than 2.1.295 that lets the tool run, so a
person's denial is lost. `resolve_request` (commands.rs) also writes the `decided` row before it
wakes the waiter, so the answer itself queues behind the same lock.

**Change.**
- `decide` takes its deadline (`tokio::time::Instant`) and the `holds_until` it notes on the
  request when it is called, and waits with `timeout_at(deadline, woken)`. The budget no longer
  restarts after the writes.
- For `RequireApproval` only, the `requested` row, the `held` row and the banner (with its
  setting read) run in order on one `spawn_blocking` task. The arm registers the waiter, notes
  the deadline, starts that task and awaits the receiver at once. `Allow` and `Deny` still
  write `requested` then `decided` in line, as before. The `requested` write is a closure
  defined once and called by each arm.
- `resolve_request` wakes the waiter before it writes the `decided` row, in both the
  `Approved` and `Denied` arms. The row is still written in the same arm. The answer and the
  record are decided by the same `match`.

**Round 2 (after review-round1.md).**
- P1: `resolve_request` no longer calls `confirm_high_risk` for a `Deny`. A denial never goes
  to the sensor (`touch_id::changes_what_runs` returns false for it), so the gate returned
  `Proceed` anyway. Its only effect was the Touch ID setting read, which waits on the store's
  mutex while the arbiter's stalled write holds it. The path from a denial to the waiter now
  touches no store: it goes `pending_request` (engine), `rules.resolve`, `holds.release`, then
  the row. An approval still reads the setting fresh before it is put through. A stalled
  approval costs at most a hook that expires: an old runtime then proceeds, which the person
  wanted, and from 2.1.295 the tool is denied.
- P2 banner: the background task posts the banner before it writes the rows, so a stalled
  write no longer holds back the question. The prefs read is a WAL read and does not wait on
  another process's writer. Whether the request is still actionable is not checked before
  posting. HEAD does not check it either, and a banner for a resolved request already answers
  `unknown` through `pending_request` (`answer_from_banner`).
- P2 order: the window in which a `decided` row can land between `requested` and `held` is the
  same as at HEAD. There the arbiter's thread wrote `requested` and then `held` with two
  separate `append_audit` calls (two lock acquisitions and two timestamps). The request was
  already pending, so a resolver on another thread could take the mutex between them. Under
  contention, the resolver waited on the mutex while `requested` busy-waited, which is the
  same as now. The change moves the two calls to another thread and leaves their interleaving
  with the resolver unchanged. Closing it needs one writer for several rows, and the store has
  none.
- P2 strand: the race between `Holds::hold`'s `take_early` and its insert is issue #305, which
  is open and has its own design history (specs/fix-approval-safety). This change does not
  touch `Holds`.

**Out of scope, stated.** The `unanswered` row and the ledger refusal written after a hold runs
out, and the `Allow`/`Deny` rows, stay on the reply path. No person's answer is in flight there.
On an old runtime a Tervin that is slow to reply lets the tool run, which the hooks module
documents ("if Tervin is unreachable or slow, the tool call proceeds"). From 2.1.295 the hook
fails closed.

**Tests.** `state::tests::an_answer_reaches_the_agent_while_another_writer_holds_the_database`
holds `BEGIN IMMEDIATE` on a second connection, and a person denies. Before the fix the
decision took 10.7 s; now it comes back at once with the person's reason.
`approval_decision_path::a_denial_reaches_a_held_agent_while_another_writer_holds_the_database`
runs the real arbiter (`AppState::arbiter`) and the real `resolve_request` together. Another
connection holds the write lock, the arbiter's first audit write stalls on the store's mutex,
and the person denies 200 ms later with a 2 s budget. Without the `Deny` change it returns
`Unanswered`; now it returns the person's reason.

## #384: append_run writes a year-10000 timestamp that parse_ts cannot read (protected: ledger)

**Today.** `Store::append_run` seals over `started_at.to_rfc3339()` and `ended_at.to_rfc3339()`.
A year past 9999 renders as `+10000-…`. `parse_ts` cannot parse that and substitutes `Utc::now()`,
so `verify` reseals over a different time and reports an untouched row `Broken`.

**Change.** `Run::refused_cause` (crates/block-engine/src/run.rs) refuses a row whose
`started_at` or `ended_at` RFC 3339 text does not parse back. The check is
`DateTime::parse_from_rfc3339(&t.to_rfc3339()).is_err()`, the same parser `parse_ts` uses.
The refusal is a new `RefusedCause::UnreadableTime(field)`. `append_run` already turns every
`refused_cause` into `StoreError::Invalid` before the transaction, so no row is written.
`Run::caused_by` gets the same answer. The seal format, `verify`, the reader and the schema
are unchanged. The #195/#304 design (sealing over stored timestamp text) is not taken. That
design was NO-GO three times, and this fix needs none of it.

**Tests.** `store::ledger_tests::the_ledger_refuses_a_time_it_could_not_read_back`: a start or
an end of 10000-01-01T00:00:00Z is refused and names its field, and nothing is written. The
last readable second, 9999-12-31T23:59:59Z, is recorded and verifies `Intact`. The test fails
without the change.

## Not reviewed here (not protected surfaces)

- #383 (`origin.rs`, `Origin::fits`): it compared whole milliseconds, so a Block starting
  500 µs before its dispatch was admitted. It now compares the `Duration`s directly.
- #376 (ACP `handle_write`): a write to a file whose link count is above 1 is refused. The
  check sits beside the write.
- #377: this already held. Every request the arbiter holds carries a `thread_id`, so the
  engine refuses `EditAndRun` (#153), and the sheet hides Edit for such requests. A test binds
  it at the arbiter.
- #382 (the seal cannot tell an absent optional field from an empty one) is not attempted. It
  needs a versioned canonical form, so old rows verify in their own format. That is a seal and
  schema change for a dedicated spec.
