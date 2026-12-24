# Six tasks that waited on specs since built

Issues #115 (020 T015 to T017, T026, T027), #127 (031 T046), #144 (043 T017), #118 (023 T021) and
#142 (041 T019). Protected because each changes a window command, what one answers, or what the
control socket accepts. No schema step, and no change to the rules engine, the audit, the ledger's
seal or the shell hooks.

## The merge queue and review-voice (020 T015 to T017, T027)

- A review costs the person's allowance, so the queue starts none. It reads what their last pressed
  review of the approved commit left. With none, the row says so and the step goes on: never a pass.
- `keep` files a whole review's findings in the `findings` table, each a candidate, and leaves head,
  merge base and count in the ledger file's key and value rows. A review that was stopped, failed,
  printed something else or was not of the diff its sheet showed keeps nothing.
- `standing` runs after the approval is found to stand and before the rebase. A finding review-voice
  itself calls `blocking`, on the approved commit and not dropped, stops the step with nothing written.
- A step's own rebase gives the branch another commit, and the row then names that one.
  `approved_line` keeps every commit one approval is of, written before git is, so a step that ends
  half way loses none. It is scoped by the approval's time. `land` asks `standing` again, since a
  review can end while the checks run.
- `merge_queue_list` answers `voice`, and `lane` for an arena's picked lane (031 T046).

## A reviewer that is an MCP tool (043 T017)

- `[[mcp_reviewer]]` in `reviewers.toml`, a name and `mcp__<server>__<tool>`. The tool's name goes into
  the message an agent is sent, so it is letters, digits, `_` and `-` only.
- It runs in 026's lane: a Claude Code Thread in the Task's checkout without its edit, shell and
  subagent tools, from a sheet that shows the whole message, on the person's press. Tervin calls no
  MCP server.
- What the agent wrote is kept only where Tervin saw a call of that tool complete without an error, and
  then as `<name>, told by Claude`: Tervin reads the event and not the tool's answer. Otherwise its last message is shown as the agent's and nothing is kept.

## review-voice's queue in the Launchpad (020 T026)

- `review_voice_queue` runs `queue --json` in the project, on a press. It reads GitHub, with the
  credential `gh auth token` gives review-voice. Tervin passes no token. It starts no review.
- It is refused where the project is not the top of its repository, whose configuration would be read.
- It is the one verb of `review_voice.rs` with a `PATH`, of absolute directories only, and has its own row in SECURITY.md.
- Anything but exit 0 with the whole shape is a problem in words, never an empty list.

## A sidecar's finding (041 T019)

- `contribute` takes `finding`: a Task by id or key, a path, a line, and words. Kept as a candidate on an
  unfinished Task, in the table 043 has. The nonce is checked under the lock that retires it, held over
  the write.
- The reviewer is `sidecar “<name>”`, Tervin's name for it, so no sidecar can file as review-voice and
  hold a merge.
- `failing_case` is refused: Review offers one to a prompt, and nothing a sidecar says fills a pane.
- The same finding is one row whatever became of it, so one the person dropped stays dropped. At most
  100 a Task for each sidecar.

## The `SC-###` a task line names (023 T021)

- The import gives a new Task a criterion for each `SC-###` its line names and `spec.md` writes, linked
  to it. A Task already imported is not changed.
- `task_criteria_set` holds an imported Task's links to its feature's `spec.md`, where a Task with no
  Spec was refused any link and so could not have been ticked.

## Not built

- 032 T027 and T029, the Decided section: the owner's decision 3 has no recorded answer.
- 001 T027 and 013 T020, Warden's gate: the `warden` on this machine has no `gate` command.
- 018 T029, 023 T028, 031 T044 and T045: each line names what is missing.
