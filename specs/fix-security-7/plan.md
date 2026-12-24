# fix-security-7: plan

Protected surfaces touched: the IPC command surface in `tervin-app` (`pty_write` and
`thread_start` take a trigger match and may refuse it; `workspace_dir_consent` takes the listed
project) and project consent.

## What a waiting match may run (#470, #471, #491)

Built from what `specs/fix-triggers-2/review-a-round3.md` found. Every introduced finding there
came from the check reading `.tervin/` (a directory walk) between submit and write, or from
re-resolving the project's path. So:

- The builder's event carries the trigger that matched (an `Arc` out of the set that scanned) and,
  for a project trigger, the `ProjectRead` of that set: the consent key worked out when the set was
  read, and the digest. Nothing is resolved again later (closes round 3 P1 1).
- The payload's `run` and `startThread` come from that trigger. A trigger from Settings asks for
  each only where the set in force still asks for the same under its id, compared apart (round 3 P2 4).
  A project trigger's consent is read at its own key and digest; for the open project the existing
  on-disk check is kept as well, so a pulled rewrite still turns it off.
- The host keeps each match that asked for something (deduplicated) and notes how many answers this
  process has given about its project before reading the answer. `pty_write` and
  `start_thread_agent` (before the worktree and again before launch) refuse with
  `trigger_withheld` where that count moved, or where a Settings trigger no longer asks for it.
  The check is in memory and reads no file or database, so the gap between submit and write does not
  grow (round 3 P1 2 and 3 were from that growth).
- The window keys busy state and cooldown by project and id (#491.2), passes the match back, and a
  refused write ends the run whatever else ended the wait first (round 3 P2 5).

Not done: an answer given by another Tervin process is not seen at the write (it was not before
either); a delete in another process (#494.4).

## Answering for the listed project (#492, #536)

The listing carries its consent key and the answer hands it back. A withdrawal deletes that key
(only a consent key); a grant is refused unless it is the open project's, so it never lands on a
project nobody listed and a moved directory gets no new grant path (round 3 B P2 3 does not arise).
Withdraw stays offered while an answer is stored, with nothing listed (#536).
