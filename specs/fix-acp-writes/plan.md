# Plan: ACP file names, pipes and writes (#513, #514, #463)

Branch `fix-acp-writes`, cut from `origin/v3-p4-models`. Protected: the agent boundary
(`ArbiterRequest`) and the approvals' rating. One Codex review of the built diff.

## #513: the files an edit names beside its input

`fix-sweep-6` put them in `rawInput`, so they became part of the action's text: an exact deny
of the text stopped matching, the text was rated as a shell line, and the timeline rated
another thing than the sheet. Here they are carried beside the text instead.

- `parse_permission_request` keeps the distinct paths of `toolCall.locations[].path` and of
  `toolCall.content[]` diff blocks' `path`.
- For an `edit`, `delete` or `move` with no command line, the adapter hands them to the
  arbiter in a new `ArbiterRequest::files`; every other caller passes none.
- The arbiter rates such a request as `Subject::File { access: "write" }` of the file that
  rates highest. The action's text is unchanged, so every deny and ask rule matches what it
  matched before, and the request is still answered only by a person (`HumanOnce`).
- The timeline row rates the same subject against the session's project, so the two agree.

## #514: a FIFO put in place of a checked file

Opened with `O_NONBLOCK` first: a FIFO with no reader refuses a write (`ENXIO`), and one
opened for reading is refused by the check on the descriptor. Only where that open would
wait for a lease (`EWOULDBLOCK`) is the file opened as before, waiting, so a lease is
waited for as it was. `O_NONBLOCK` is cleared on the descriptor before it is used.

## #463: two writes of one file

- Made, then overwritten (#515.1): a file this write made has to be still empty once the
  write holds it, or the write is refused.
- Two Tervin processes (#515.2): the in-process set stays, and an exclusive `flock` on the
  descriptor is taken beside it; held elsewhere, the write is refused. A file system that
  has no `flock` goes on as today.
- An edit inside one timestamp tick, and a full disk: not done, for the reasons in
  `specs/fix-acp-files/plan.md`.
