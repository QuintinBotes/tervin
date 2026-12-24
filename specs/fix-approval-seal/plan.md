# fix-approval-seal: plan

Two issues, independent, each reviewed on its own. #375 touches the approvals and audit path; #382
the ledger's seal.

**Outcome.** #382 is on the branch: round 3 was GO (`review-382-round3.md`). #375 was taken out:
round 3, the last, was NO-GO with findings the change introduced (`review-375-round3.md`), so none of
the code its section describes is here.

## #375 (taken out): a person's answer must reach the hook while audit rows wait on SQLite

**Today.** `TervinArbiter::decide` and `resolve_request` write audit rows in line. The store is one
connection behind one mutex, and SQLite's busy timeout is five seconds, so while another process
writes, every row and every read waits. The two inputs on the issue:

1. The arbiter's `requested` insert holds the mutex. A person presses Approve Once.
   `confirm_high_risk` reads the Touch ID setting through the same mutex, the hold runs out, and the
   hook gets `Unanswered` while the audit says `approved`.
2. Auto-allowed calls sit in their inserts on Tokio workers. A person denies a held call and no
   worker is left to carry the denial to the hook.

**What the audit guarantees today, which this keeps.**
- A decision's row is *attempted* before the decision is acted on: before an agent is answered, and
  before `resolve_request` returns a command to run.
- **A call is allowed even when its row could not be written.** Every insert on this path is
  `let _ = append_audit(..)`: the failure is dropped, silently. There is no fail-closed rule to
  keep, and none is added. The silence is what changes: a row that fails is now logged.

**Change** (revised after rounds 1 and 2, below).
- `resolve_request` writes its `decided` row on a thread of its own and wakes the agent meanwhile, in
  place of one after the other. It answers whoever pressed once both are done, as today. An id nobody
  holds waits for nothing.
- The arbiter writes its rows on a blocking thread and awaits them, so they hold no Tokio worker.
  An `Allow` or `Deny` by rule, and an `Unanswered`, are returned after their rows, without limit, as
  today.
- For a held request, the arbiter listens for the answer while `requested` and `held` are written, for
  as long as they take. When they are in, today's path follows: the deadline is noted, the banner goes
  up, and the hold is the caller's whole budget from then.
- Holding a person's answer, the arbiter waits for the resolver's row until the budget has passed since
  the request was held, and at least 250 ms; with no budget, for as long as it takes. For its own two
  rows, normally long in, it waits at most those 250 ms. If either is not in, the answer goes out and
  the log says so. The margin a hold leaves under its hook's timeout is 1.5 s.
- `requested` and `held` go in under one hold of the store's mutex (`append_audit_rows`), so an answer
  given while they wait is written after both. Rows are stamped under that mutex, as today.
- `Store` keeps a second, read-only connection, used by the new `kv_get_now` alone. In WAL a read does
  not wait for a writer. `confirm_high_risk` and the approval banner read through it. An unreadable
  setting still refuses.

**The rule the waits follow:** an agent hears a person's answer no later than it would have today, and
its hold ends when it would have today. Today an answer is heard once `requested`, `held` and its own
row are all in; here, once they are or once the time above is up.

There is no audit thread and no queue, which the issue suggested.

**What changes for someone.**
- While another process holds the database, a person's answer can reach the agent before its row is
  on disk, only once the hold has no time left. Today the answer does not reach it at all.
- A Touch ID switch whose own save is still waiting for the database is not in effect until it is
  saved. Today the approval's read usually waited behind that save.
- A row that fails to write is logged. Today it is dropped.

**Left open, stated. All are in the code today.**
- A row SQLite refuses for five seconds is lost.
- A crash while a row waits loses it. Newly possible: the answer it records having gone out, after
  the log line above.
- A rule's own `Deny` still waits for its rows, so a runtime older than 2.1.295 can run the tool.
- A runtime that old which times out while a person is at the Touch ID sensor lets the tool run.
- Other store writes on Tokio workers (`set_thread_state`, `evaluate_action`) and on `tervin ctl`'s
  own worker still block them.
- `Holds::hold`'s race (#305), and an answer that lands in the instant the hold runs out.

**After round 1** (`review-375-round1.md`, NO-GO; the first design was one writer thread and a queue).
Its five introduced findings and the answer to each:
1. The deadline was taken before the evaluation and the sheet was shown a later one: both are now
   taken together, after it, as at the base.
2. The arbiter waited behind other calls' rows: it now waits for its own decision's, and never past
   the deadline the base had.
3. A crash could lose a queued row: no queue, and the banner and the agent follow their rows again.
4. Two saves of a list could lose one: `kv_get` is the base's again; only `kv_get_now` overtakes.
5. Answering an unknown id waited: it no longer does.

**After round 2** (`review-375-round2.md`, NO-GO). Its four introduced P1s and the answer to each:
1. The budget began before the rows, so a short lock ate it: it begins after them again, as at the
   base, and the time before is spent listening, which the base did not do.
2. An answer already on record waited for the `held` row: for 250 ms at most now.
3. The answer was handed over before its row was begun: the row is begun first, on its own thread.
4. Stamping a row early let a clock set back list it late: rows are stamped under the mutex again.
   What the base has, it keeps: a clock set back between the `held` row and the `denied` one lists
   `held` as the newest (base `store.rs`, `append_audit`; `recent_audit` sorts by `ts`).

**Tests** (`tests/approval_decision_path.rs`, the real arbiter and resolver, one Tokio worker, another
connection in `BEGIN IMMEDIATE`):
`an_approval_reaches_its_agent_while_another_process_holds_the_database`
(input 1, and the rows land afterwards, in order);
`a_hold_is_its_whole_length_however_long_its_rows_took_to_write` (round 2's first finding);
`calls_waiting_to_record_an_allow_do_not_keep_a_denial_from_its_agent` (input 2).

## #382: the seal must tell an absent optional field from an empty one

**Today.** `Run::canonical` pushes `""` for an absent `parent_id`, `repo_root`, `worktree`, `branch`,
`thread_id`, `block_id` or `cost`, and the value otherwise. NULL and `''` seal alike.

**Change** (revised after rounds 1 and 2, below).
- `append_run` adds a mark to the end of the row's id, before sealing: `~` and seven digits, one for
  each of those fields in canonical order, `1` where it is present, then eight characters of a
  domain-tagged digest of the id and the digits. The id is sealed as it stands.
- `append_run` refuses a run whose id already has a `~`: it is in the ledger.
- `verify`, once the seal agrees, requires an id's mark to be what the row's fields are. An id with no
  mark is a row sealed before there was one, and verifies as it did.

The bytes sealed, the hash, the schema and `SCHEMA_VERSION` are unchanged.

**Why a row cannot claim the older format.** The mark is inside the seal. Taking it off, or changing
it, changes the id and breaks the row. The ids Tervin mints are `run_` and hex, so none has a `~`.

**Left open, stated.** Rows already sealed keep their blind spot for good, and so does a row written
by a Tervin from before this. #195 and #304 are untouched.

**After round 1** (`review-382-round1.md`, NO-GO; the first design changed the hashed bytes and moved
the schema to 3). Its one finding: a `tervin mcp` from before the change, with the file open, would
call every new row tampered with, which no version number can prevent, as it is already past the
check. Any change to the hashed bytes has this, so the mark goes where an older build already hashes
what it does not read. It also leaves an older Tervin able to open the file.

**After round 2** (`review-382-round2.md`, NO-GO). Its introduced P1 was an old row whose id, chosen by
a caller, happens to end in a `~` and seven digits that disagree with the row. No Tervin writes one:
every call of `append_run` outside tests, in every version (`git log -S'append_run('`), passes a row
built with `RunId::new()`, `run_` and 32 hex digits. The digest now makes it so that an id reads as
marked only if this code marked it. Its P3 (one run appended twice) is the refusal above.

**Callers.** `append_run` returns the id the row has. Nothing in the product kept the one it passed in;
two tests did.

**Tests.** `run.rs`: `an_absent_field_and_an_empty_one_are_told_apart_by_the_rows_mark` (seven fields,
both directions, and passing as an unmarked row). `store.rs`:
`an_absent_column_made_empty_is_named_when_the_ledger_is_checked` (a real database, seven columns,
and a run already in the ledger refused).
The committed schema-1 fixture still verifies and takes a new row; the digest pinned from before
phase 3 is unchanged.
