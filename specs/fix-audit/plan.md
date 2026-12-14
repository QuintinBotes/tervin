# fix-audit: #586, #587, #588, #589

Protected surfaces touched: the ledger's origins (#586), the rules' audit and approvals (#587), the
IPC command surface (`rules_resolve`'s answer gains `notice`; `git_apply_hunks` and the ctl verbs gain
refusals). One Codex review of the built diff, recorded in `review-round1.md`.

## #586 — an external submit's dispatch is filed before the write

`ctl::send_text` and an approved ask's `deliver` wrote the pty and then filed the origin, so a command
that ended at once was claimed by `ledger::record_block` first and filed as human and ungated. Now:
audit row, stamp, `origins.dispatched_by_external` (returns its id), write; on a failed write
`origins.withdraw(id)` and a `denied` decided row saying nothing ran.

## #587 — an action is not taken unrecorded, or the person is told

`Rows::record` returns why SQLite refused a row. Per gated action:

| Action | Choice | Why |
| --- | --- | --- |
| Agent tool call the rules allowed (arbiter) | refuse, as a denial naming the audit log | nobody decided it but Tervin; the agent can ask again |
| Task check the rules allowed (`gates.rs`) | refuse | unattended |
| Trigger and workflow/notebook step allowed (`evaluate_action`) | refuse, as a `Deny` | Tervin writes these bytes itself; the step's person reads the reason in the step |
| `ctl send-text` submit and fill, `open-tab`, AppleScript `run workflow` | refuse | a program asked, nobody is at the keyboard |
| An approved `ctl` ask's delivery | refuse (not sent, said in the ask's state) | nothing has happened yet, and the request's own state carries the sentence |
| A gh command a press approved (`work::permit`) | refuse | it is Tervin running gh; the press gets the sentence |
| A person's approval (sheet, banner, menu bar) | tell: it stands, and the answer's `notice` is shown | the person decided in front of it; a scope wider than once is already granted, and refusing would overrule them |

Settings' list of unsaved rows says which of the two happened.

## #588 — note approval: say where the promise holds

Approval is a row in `board.sqlite3`. A Worktree launch runs as the person and can write that file; the
application is unsigned and has no key or seal such a process could not also read (`run.rs`: the
chain is tamper-evident, not signed). So no binding would hold. Settings, Diagnostics, ARCHITECTURE.md
and SECURITY.md's Known gaps now say the promise holds against agents in a Container or gVisor.

## #589 — Reject

- Cases 1, 2, 3 and part of 5: `GitService::reject_hunks` reverts a modified regular file in process.
  It refuses unless the bytes on disk hash `--no-filters` to the header's postimage id (so no filter or
  eol conversion is in play and the file is the one drawn), reverts only the drawn lines, writes a
  sibling with the file's mode, and renames it over the file only if dev/ino/size/mtime are unchanged.
  Other kinds (deleted, symlink, type change) still use `git apply --reverse`.
- Case 4: Review's diffs run with `AS_STORED` (no replacement objects), as `apply_patch` already did.
- Case 6: Review offers no Accept or Reject on a file whose drawn (whole) diff is binary.
- Not closed: a write landing between the final identity check and the rename is lost; no filesystem
  call compares and swaps a path's contents.
