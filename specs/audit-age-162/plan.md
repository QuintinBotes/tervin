# #162: the audit log ages on the history setting; Blocks never do

Owner, 2026-12-24: keep command records (Blocks, their spill files, the Ledger) for ever, and delete
audit entries older than the history setting (`history.retention_days`, 30 by default, 0 = never).

## The problem every earlier design had

A command's Run is sealed when it ends, with the decision that let it run, read from its audit row.
A command can run for longer than the window (a day at the shortest), and another Tervin on the same
file can be the one that deletes. The designs of 2026-11 and 2026-12-09 tried to prove no process still
needed a row. Round 1 of this branch kept a second copy of the decisions in memory; the review found
the copy losing, reordering or outliving what it copied (`review-round1.md`, findings 1 to 5 and 7).

## What is built: erase at the window, delete the stub later

- **At the window** an entry is erased in place: actor, action, authority, risk and detail go, and a
  scope becomes an empty one. It leaves the audit list. What stays is a stub: its random id, the date,
  the Thread's and the call's ids, `requested` or `decided`, and the verdict's one word.
- **`AUDIT_STUB_DAYS` (90) after that** the stub is deleted.

So both lookups that seal a Run (`gate_of_decision`, `gate_of_call`) read the same rows in the same
order as before and are not changed, whichever process erases, whatever build the other one is, and
across a replay. There is no second copy, no inference from a missing row, and no lock file.

**The limit left:** a command that runs for 90 days past the window is sealed `Ungated` or `Observed`,
which claims less than happened and never more.

## How

- `Store::aged_audit`: the rowids to work on, read with no write lock held.
- `Store::age_audit_rows`: one `BEGIN IMMEDIATE` for at most `AUDIT_BATCH` of them. The window is read
  again under that lock and each row's `ts` checked against it, so a setting another process saved
  meanwhile is the one used, an unreadable one changes nothing, and a reused rowid is not touched.
- `tasks::prune_audit` waits 120 ms between batches: longer than the 100 ms at which SQLite's busy
  handler asks again, so a write another Tervin has waiting gets a turn at each gap.
- On a thread of its own, at launch and after the setting is saved. A row in the task list when there is
  something to do, or when it failed. No schema change.

## What a person loses, and is told

The entry, and the reason beside an old refusal in History, Decisions. The Ledger's row stays.
