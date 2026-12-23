# Codex review, round 1 (#884)

One read-only round (`gpt-6.3-astra`, high), on the first version. Verdict: NO-GO, with three P1. What
follows was done after it and has not been reviewed again.

| # | Finding | Origin | Answer |
| --- | --- | --- | --- |
| P1-1 | `list-panes -t =S` can read another session's window named S | new and older | Fixed: `=S:` everywhere, Reconnect too |
| P1-2 | A window number does not reserve the resume: the session can be removed and made again | older, not closed | Fixed: tmux tests and starts in one `if-shell -F` |
| P1-3 | A failing `grep` or `sort` let the script go on | new | Fixed: neither is used, and only tmux's own "launched" is a start |
| P2-4 | An accepted end can still move a run resumed since | older, not closed | Fixed: `end_host_run` checks it in its transaction |
| P2-5 | A late resume can start outside a removed worktree | older | Fixed: the pane's `sh` enters it or ends |
| P2-6 | A hung `git status` keeps the Task held | new in one window | Fixed for that call. A hung `git fetch` or `tmux` still does |
| P2-7 | A refused Reconnect leaves a client attached | new | Fixed: it detaches |
| P2-8 | The CLI record is the Task's, not the run's | older | Fixed: it names its session. Rows from before have none and are used as they were |
| P2-9 | A clock set back hides a real end | new | Fixed: a time that has not changed hides nothing |
| P3 | Highest window number | new | Gone with the number |
| P3 | An empty or odd listing read as "ended" or "running" | new | Fixed: "did not say" |
| P3 | "In use" is not "still running" | new | Gone with the number |
| P3 | Forgetting a report can forget a newer one | new | Fixed: only the report that was acted on |
| P3 | A card in another window is not redrawn until its next read | older | Left: Resume and Fetch refuse there |
| P3 | A board in memory takes no hold | older | Left: only tests have one |
| P3 | `finish_host_launch` can write over a later `last_seen_at` | older | Left: needs a Reconnect elsewhere during a launch, and costs a time on a card |
| P3 | Test gaps | new | Two real resume scripts now race, with and without the session removed. The stretch between `hear` and `end_host_run` is tested in the store |
