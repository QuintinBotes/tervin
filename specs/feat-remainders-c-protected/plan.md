# Plan: a reviewer's findings kept on their Task (spec 043 T011, T012; #144)

Findings live in the window and are gone when it closes. Specs 020 (T027) and 026 (T037) wait for the
one table FR-003 names. This builds the table with its writer (`reviewer_run`) and its reader (Review).

**Board schema 21, `findings`** (`tervin-work/src/store/findings.rs`, one step function): id, Task
(cascade), run id, configured reviewer name, the head the reviewer said it read, the finding as the
reviewer stated it (JSON of `ReviewFinding`), the hunk it is on, the window's mark of the whole diff sent, how many findings the run left
undrawn, state (`candidate`, `verified`, `dropped`), by whom and when. The board file only; no
`block-engine` schema.

**IPC, three changes:**

1. `reviewer_run` also answers `kept` (the rows saved) and `not_kept` (why none were). The window
   sends the Task it drew the change set under when the sheet opened; findings are kept on it only
   where it is still the one unfinished Task of the open project holding `root` as the run starts. Saved only when `read` is findings, in one transaction. A save that fails is said in
   `not_kept` beside the whole answer: the findings themselves are never lost to it. The hunk is
   cut from the `input` that was sent, by `git_service::parse_unified_diff`; past 64 KiB, or where
   the line is in no hunk, none is kept and the finding can be read but not commented with.
2. `finding_list(worktree)`: the Task holding it, and that Task's findings that were not dropped.
3. `finding_judge(worktree, id, verdict)`: `verified` or `dropped`, by `person`, now. Only a row of
   the Task holding `worktree`. A candidate can be verified; a dropped row stays dropped.

**What does not change:** a reviewer's `state`, `verified_by` or `at` is never read; a finding is a
candidate until a person verifies it; only a verified one, on a hunk still drawn, is offered to the
comment tray; nothing is sent, posted or run by any of this; no gate or verdict reads the table.
A change set no Task holds keeps its findings for the visit, and says so.
