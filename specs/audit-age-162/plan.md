# #162: the audit log ages on the history setting; Blocks never do

Owner, 2026-12-24: keep command records (Blocks, their spill files, the Ledger) for ever, and delete
audit entries older than the history setting (`history.retention_days`, 30 by default, 0 = never).

## The problem every earlier design had

A command's Run is sealed when it ends, with the decision that let it run, read from its audit row.
A command can outlast the window (a day at the shortest), another Tervin on the same file can be the
one that deletes, and a transcript can be read again much later. Four designs failed on it:

- 2026-11 and 2026-12-09: proving that no process still needs a row.
- Round 1 here: a second copy of the decisions in memory (`review-round1.md`, findings 1 to 5 and 7).
- Round 2 here: erase at the window, delete the stub 90 days later. The review found the erasure sound
  and the deletion not (`review-round2.md`, findings 1, 2, 3, 8 and 11): a deleted correction brings back
  the approval it corrected.

## What is built: erase the entry, keep its stub

At the window an entry is erased in place: actor, action, authority, risk and detail go, a scope
becomes an empty one, and a phase or word that names a change of rules goes too. It leaves the audit
list. What stays is its random id, the date, the Thread's and the call's ids, `requested` or
`decided`, and the answer's one word.

No row is deleted, so both lookups that seal a Run (`gate_of_decision`, `gate_of_call`) read the same
rows in the same order as before and are not changed, whichever process erases, whatever build the
other one is, and however late. No rowid is reused.

**What that costs:** the table keeps a small row per decision for ever, as `blocks` and `runs` do.

## How

- `Store::aged_audit`: the rowids to work on, read with no write lock held.
- `Store::erase_audit_rows`: one `BEGIN IMMEDIATE` for at most `AUDIT_BATCH` of them. The window is
  read again under that lock and each row's `ts` checked against it, so a setting another process
  saved meanwhile is the one used and an unreadable one changes nothing.
- `tasks::prune_audit` waits 120 ms between batches: longer than the 100 ms at which SQLite's busy
  handler asks again, so a write another Tervin has waiting gets a turn at each gap.
- On a thread of its own, at launch and after the setting is saved. A row in the task list when there
  is something to do, or when it failed. No schema change.

## What a person loses, and is told

The entry, and the reason beside an old refusal in History, Decisions. The Ledger's row stays.

## Round 2's other findings

- 4 (two Tervins erasing at once): the erasure touches no index and a batch is half what it was; the
  measured hold is in the pull request. Not proven impossible.
- 6, 9, 10 and the P3s about this branch's words: fixed.
- 7: a build from before this lists a stub as a blank line. Accepted: no such build is published.
- 5 and the P3s marked pre-existing: not this change.
