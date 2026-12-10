# fix-denial-first: plan

**What merged of this is #440's clock and #442; see "After round 3".**

#443, #375, #442, #439, #441, #440: the path from a held request to the agent's answer and its audit
rows. The last attempt is in `specs/fix-approval-seal/` (taken out at the cap).

**The owner's decision, 2026-12-10, which this starts from.** A **denial** may reach the agent before
it is recorded. An **approval** may not: it waits for its audit row to be *attempted*, as today.

## Today (base `d896e65d`)

`TervinArbiter::decide` and `resolve_request` write their rows in line. The store is one connection
behind one mutex, and SQLite's busy timeout is five seconds. While another process holds the
database:

- a rule's `Deny` waits for three rows before it is returned (#443); so does `Unanswered`, for two;
- a hold's budget begins only after two rows and a settings read, so 3.5 seconds can end long after
  an older hook's five, and that hook's runtime then runs the tool;
- a person's `Deny` waits for a settings read and its row before the agent is woken, and the agent's
  arbiter may itself still be writing rows and not listening (#375);
- rows are written on Tokio workers, so none may be free to carry a denial (#375, #442).

An insert that fails is dropped without a word, and the call goes ahead (#441).

## The change

**One recorder** (`tervin-app/src/recorder.rs`): one OS thread, one FIFO channel of jobs, made with
`AppState`. The rows of this path, the arbiter's and the resolver's, are jobs on it and go nowhere
else. Whoever must wait for a job's attempt waits for its acknowledgement. A job that panics is caught
and the next one runs (a release build aborts instead), so the thread lasts as long as `AppState`
and a job queued is a job run.

**The arbiter.**
1. Queues `requested`, then evaluates.
2. The engine calls the arbiter back with a request it is about to hold, **before** putting it where
   anything can answer it. In that callback the arbiter sets `holds_until`, registers its waiter and
   queues the `held` row. It takes no slow lock and does no I/O. The banner is queued once the
   request can be answered, and is not posted if the agent has gone by the time the queue reaches it. (This is the shape
   #305's reviews recommended, so `Holds::early`, which covered the gap, goes, and so does #305.)
3. `Allow`: queues `allowed`, awaits its attempt without holding a worker, answers.
4. `Deny`: queues its rows, answers at once.
5. Held: waits for an answer for the caller's budget, which begins with the hold.
   - `Denied` or `Approved` arrives: answers it.
   - The budget runs out: takes its waiter out of the registry, then queues `unanswered` and the
     refusal, and answers at once.

**The resolver.**
- `Deny`: wakes the agent, then queues `denied`, then waits for the attempt before answering whoever
  pressed, as today. It reads no Touch ID setting: `touch_id::gate` already never asks for a denial,
  so the read could change nothing.
- `Approve`: queues one job: append `approved`, **then** wake the agent. Waits for it. So an approval
  reaches an agent only after its row, and its request's `requested` and `held`, were attempted.

## Why each claim holds

- **No denial waits for the database.** Between a denial being decided and the arbiter returning it
  there is no store call. A hold is never longer than the caller's budget.
- **No allow skips its row.** `Allow` by rule or grant awaits the acknowledgement of a job that has
  run its insert. `HeldAnswer::Approved` is sent from one place, after the insert, on the recorder.
- **No denial or timeout becomes an allow.** `Allow` for a held request is returned only when
  `Approved` arrived inside the budget, as today.
- **Order (#440).** The channel is FIFO. `requested` is queued before the evaluation, `held` before
  the request is answerable, the answer after. `recent_audit` then lists by insertion (`rowid`),
  where it listed by a clock that can be set back. Nothing deletes from `audit`.
- **The record matches what the agent was told (#439).** An approval's row and a hold's `unanswered`
  row go through one queue. An approval that lost to the end of its hold was queued before the hold's
  row, so `unanswered` is the newest. (A press long after the hold ended is listed above it, as today.)

## What this costs, stated

- **A hold is the caller's budget from when the request is held**, where today rows written first
  could push it later. So an approval pressed after the hook's hold has run out, which today could
  still arrive when a short lock had delayed the start, is refused. It is the same rule the sheet's
  `holds_until` states and it is what keeps an older hook from outliving its deadline.
- **An approval given while the database is held may reach nobody**: it waits for its row, and the
  hold may end first. That is the owner's decision. The record says so.
- **A crash between a denial and its row loses the row.** Inherent in answering first. On an ordinary
  quit the recorder is given five seconds, the busy timeout, to finish.
- While the database is held, an agent's refused calls no longer wait on it, so their rows can queue
  up ahead of another call's allow. They drain when it is released.

## #441

A row of this path that SQLite refuses is logged as a warning and kept in memory, the newest hundred,
with SQLite's reason. `audit_unrecorded` returns these and Settings' Audit log draws them in a list of
their own, saying they were not saved, whether or not the rows on disk can be read.
**The call still goes ahead**: whether an approval should fail closed is the owner's question and is
not answered here.

## #442

`register_launched_thread`'s event loop makes three store calls on a Tokio worker: an agent Block's
row, `set_thread_state` and the notification settings. `rules_evaluate` makes two, for a trigger or a
step. They go to the blocking pool, awaited, so the
order of what the window is told is unchanged. `tervin ctl`'s half is not in the code: `serve_connection`
already runs every verb on the blocking pool, at `6df2e819` too, so one caller's store call holds up no
other's denial.

## Not touched, and known

- Other synchronous store calls on Tokio workers and on the main thread.
- The same `requested`-after-answer race for a trigger's or a step's command (`evaluate_action`).
- #210, #236.

## Commits

1. recorder, arbiter, resolver: #443, #375 (and #305).
2. #439. 3. #440, the listing. 4. #441. 5. #442.

## Tests

`tests/denial_first.rs`, the real hook gate's socket and the real arbiter and resolver over one Tokio worker, with another
connection in `BEGIN IMMEDIATE`: a rule's denial, a person's denial and an expired hold each reach the
agent while the database is held, and their rows land, in order, when it is released; an approval does
not reach its agent until its row was attempted; a rule's allow likewise; a denial gets through while
auto-allowed calls wait. Unit tests for the registry, the engine's callback, the listing and the
failed row; a DOM test for the Audit log's line.

## After round 1 (`review-round1.md`, NO-GO, on this plan before it was built)

1. *The recorder's fallback wrote on the denial path.* There is no fallback: the thread does not end.
2. *The look at the receiver after expiry could accept an approval after it.* It is gone. An approval
   that loses that instant is recorded as one that was not heard.
3. *Other store calls can still take the worker* (pre-existing). The trigger path it named is moved.
   A hold begun late in its hook's five seconds still ends after them: pre-existing, and the 1.5 second
   margin is what `HOLD_BUDGET` says it is.
4. *A banner could be posted before its request was answerable.* It is queued after.
5. *A waiter that went without a timeout left no row* (pre-existing). The job's own `unanswered` row
   covers it.
6. *The late-approval detail was false for a person's own command.* Only an agent's request gets it, and
   as a row, which the Audit log draws, not a detail, which it does not.
7. *Failed rows above the rest broke their order.* They are a list of their own.
8. *Accepted jobs had no owner if the thread ended.* See 1. At quit, jobs still queued after five
   seconds are said in the log.

## After round 2 (`review-round2.md`, NO-GO, on the code)

1. *A rule's allow after a panicked row* (introduced). `attempted` panics in turn, which is what an
   insert that panicked did to its caller before.
2. *An approval sent after the hold's end could still be taken by a busy worker* (pre-existing).
   Fixed: the hold and the sender read one deadline, and a late approval is dropped.
3. *Other work on a Tokio worker can delay a reply* (pre-existing, standing). `ARCHITECTURE.md` no
   longer says otherwise.
4. *A panicked approval reported as approved* (introduced). `resolve_request` waits for its own job.
5. *An approval an agent's dropped connection never heard* (pre-existing, standing): the arbiter
   cannot see the socket.
6. *The expiry's sentence is wrong when the approval it lost to is still being recorded*
   (pre-existing, standing). *A denial after the hold is the newest row*: fixed. *Two `unanswered`
   rows for one attempt* (introduced): fixed, by the order above.
7. *A quit between a denial and its row's queueing* (introduced). The row is queued first; the agent
   is woken without waiting for it to be written.
8. *A banner posted after its preference was read too late* (introduced). Read first, then looked.
9. *The unsaved rows hidden with the log* (introduced). A command of their own.

## After round 3 (`review-round3.md`, NO-GO, the last)

Introduced by this change, and what was done:

- *Two `unanswered` rows around a press that came after the hold ended*: the row that did it is taken
  out, with the ordering built for it.
- *`expect` against the production lint*: each carries its reason. A release build has aborted by then.
- *A quit loses the row of a denial queued behind the quit's own marker* (finding 4): **standing**.
  It follows from the owner's decision: between an answer and its record there is a moment, and a
  process that ends in it leaves no record. Closing it needs a shutdown mechanism, which the cap rules
  out. **So by the cap's letter #443, #375, #439 and #441 do not merge without the owner's word.** They
  are kept on the local branch `fix-denial-first-held`; `fix-denial-first` carries #440 and #442.

Already there at `d896e65d`, and standing: findings 1 (narrowed), 2, 3's stranded waiter, 5, 6's expiry
sentence, 7 (narrowed), 8.
