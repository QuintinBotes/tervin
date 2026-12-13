# fix-security-9: plan

Protected surfaces touched: the rules engine's approvals (grant keys, #598), the approval path's
audit rows and holds (#498, #500, #501, #502, #499), and the IPC command surface (`triggers_save`
takes a revision and may refuse with `triggers_changed`; `rules_resolve` may answer `undelivered`).
One Codex review of the built diff, by the owner's rule of 2026-12-10.

- **#598.** A grant for a file tool is keyed on the file it names as well as its text: the path
  resolved against the request's `cwd`, canonical where it (or its directory) exists, otherwise
  as written with `//` and `.` folded and `..` kept. Only narrower: a non-file grant matches only
  non-file requests, a file grant only the same resolved file, and a file that cannot be resolved
  is offered `Once` only. Grants are in memory, so none from an older build survive the restart.
- **#494.** Part 2: `triggers_list` returns the stored value's revision (SHA-256 of the raw text);
  `triggers_save` stores only over that value with one compare-and-swap, else refuses; the panel
  re-reads and lays its edits over the stored list by id, unsaved, for the person to Save. Part 3:
  a reload that cannot read the stored set keeps the user's set in force. Part 4: each process
  reads the stored set every 2 s and puts another process's save in force. Nothing is read at fire
  time: fix-security-7 kept that out because it widens the check-to-write gap
  (specs/fix-triggers-2/review-a-round3.md, P1 2 and 3).
- **#502.** A recorder wait reports a panicked job instead of panicking; an approval whose row was
  not attempted is answered no. The two event-loop jobs #442 moved name themselves when they panic.
- **#498, #500.1, #501.2.** `Holds` decides and sends under one lock, and a waiter whose time is up
  takes its hold back under the same lock; a hold is kept until answered, so an approval its agent
  did not hear (late, socket closed, Thread ended) is recorded `undelivered` after `approved` and
  answered `undelivered`, which the sheet explains.
- **#499.** The retention write moves to the blocking pool; a hold's budget runs from when the
  arbiter was asked; the hook client exits 2 on `PreToolUse` when the gate closes unanswered.

Not done: #500.2 (an ACP request with no `allow_once`), #501.1 (withdrawing a posted banner).
