# #162: the audit table ages on the history setting; Blocks never do

Owner, 2026-12-24: keep command records (Blocks, their spill files, the Ledger) for ever, and delete
audit entries older than the history setting (`history.retention_days`, 30 by default, 0 = never).

## Why the two earlier designs failed, and what changed

Both tried to prove, across processes, that no command still running would read a decision being
deleted. The lookup by Thread and command text that made a deleted row able to *flip* a verdict is
gone (#226, #313). Two lookups are left, both by exact id, and neither needs the row any more:

1. **A dispatch** (`gate_of_decision`, by the audit row's id). An origin is filed only after the rules
   allowed the command or a person approved it, and carries an id only if the row was written. So a
   *missing* row under a held id is an allow that aged out: `EnforcedAllow`, and only for a command
   that started at least 23 hours ago (the shortest window is a day). A row missing sooner, or one
   that is there and unreadable, is still `Ungated`.
2. **An agent's call** (`gate_of_call`, by Thread and the host's call id). The `Store` that writes the
   rows keeps them in memory until the turn ends, which is when an open call is abandoned without a
   Run. The read is the memory, newest first, then the table's rows the memory does not hold. That is
   the list the table alone would have given, so a deletion by any process changes no answer.

So no lock file, floor, probe or registry, and no order of deletion to get right.

## Deletion

- `Store::prune_audit_batch(key, window)`: one `BEGIN IMMEDIATE`; the window is read under that lock,
  so a setting another process saved is the one used; an unreadable one deletes nothing. At most
  1,000 rows, found by `audit_ts`. Zero days deletes nothing.
- Batches repeat, with a pause between them so another process's write gets in.
- At launch on a thread of its own, after `prune_history`; a row in the task list only if something was
  old enough. Again when the setting is changed.
- No schema change.

## What a person loses, and is told

The audit list, and the reason beside an old refusal in History, Decisions. The Ledger's row stays.
Settings, the history control and its notice, the empty state, and the docs say the audit log ages.
