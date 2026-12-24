# Codex review of the handoff arena (031 T044, T045)

One round, read-only, `gpt-6.3-astra` at high effort, on `27f42a6b`. 4 P1, 5 P2. No second round. The
findings came from reading, not from running, so each was checked against the code first. Six are fixed.
Three are not: each is in a path a handoff to a single agent takes too, and none is new here.

| Finding | Severity | Answer |
| --- | --- | --- |
| The maker's session can go on under a new Thread while the lanes work | P1 | **Fixed later, in #844.** `thread_start` with a `resume_id` does not ask who holds the Task. The same is so after a handoff to one agent. |
| A lane whose start failed gives the Task back while its process still ends | P1 | **Fixed later, in #844.** The adapter answers before its process is gone, for up to three seconds. A launch of one agent lets go of its Task the same way. |
| A packet is sent although its Thread was forgotten during the checkpoint | P1 | Fixed: asked again after the checkpoint, for every handoff. No test: nothing here can forget a Thread inside that window. |
| A lane picked before it started keeps the Task after recovery | P1 | Fixed: a lane with no port cannot be picked, and one picked while starting gives the Task back too. `a_lane_picked_before_it_started_never_keeps_the_task_from_its_maker`. |
| The maker's checkout can be removed while the arena may still give the Task back to it | P2 | Fixed. `a_makers_checkout_is_kept_while_its_arena_can_give_the_task_back`. |
| Recovery can undo a launch where files cannot be locked | P2 | Fixed: there is no recovery there. No test: no such file system here. |
| An archive between two lanes lets the second start | P2 | Fixed, for every arena. `a_lane_of_an_archived_task_is_not_started`. Cancelled and Done are refused by the same line, not tested apart. |
| A branch that has a lane's name spends the Task's only arena | P2 | Fixed. `a_handoff_arena_names_no_branch_that_is_taken`. |
| A crash can leave a handoff in the ledger with no receipt in the Thread | P2 | **Fixed later, in #844.** Two stores are written one after the other, for every handoff. |
