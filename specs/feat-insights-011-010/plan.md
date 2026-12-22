# Plan: spec 011 T005 and T006 (IPC surface)

The owner answered both on 2026-12-10: "yes, a searchable list of verdicts in History" (T005) and
"yes, how long tasks take" (T006). Both read the board; neither writes.

## T006: how long Tasks took, on Usage

`insights_series` gains a third member, `cycle_times: Member<CycleTimes>`, read by
`Store::cycle_times(project_root, since, now)` in the same `blocking` call with the same project
and `now` as the other two. One span per Task: earliest move into `in_progress` to earliest move
into `done`, in the window by that finish. A Send back does not restart it; a reopened Task keeps
its first finish. Each Task lands in one place: unscoped (empty `project_root`), unreadable (any
selected move whose `at` does not parse), not counted (never done, or first done outside
`[since, now)`), unstarted (no start at or before the finish), or done (in the median). Counts
only; no text from a row. A failed read is `Member::Failed(CYCLES_UNREAD)`, a fixed sentence.
No schema change: `task_transitions` and its `task_transitions_task` index exist.

## T005: the verdict list, in History's Decisions view

One new command, `work::verdict_recent`, no arguments. Body `read_verdicts(board, project)` over
`Store::verdict_list(project_root)`: every verdict on a Task whose `project_root` is the open
project's key, joined to the Task's key and title, newest first by `created_at` (later write
first on a tie), at most `VERDICT_LIST_CAP` (500), with `total`, `unreadable` and `unscoped`
counted. Unlike `insights_series` this returns stored text (the note, the Task's key and title,
the actor), because a list a person searches is no use without it; it is the same text
`task_get` and the board already show this window. Any store error becomes one fixed sentence,
`VERDICT_LIST_UNREAD`, code `board_unreadable`; a join panic the same sentence. Window-only: not
in `ctl`, the MCP server or disclosure. Registered in `generate_handler!`, called by
`api.verdictRecent`, read by `useVerdicts`.
