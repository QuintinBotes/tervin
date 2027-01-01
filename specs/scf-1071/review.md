# Codex review of the built diff (gpt-6.3-astra, high, 2027-01-01)

One review, of `origin/services-1070...30b44d6c1`, read only. Verdict: **NO-GO**. There was no second review of the fixes.
What was done with each finding:

| # | Finding | Done |
|---|---|---|
| P1 1 | SCF can still be removing a runner after its answer was lost, and would end a run leased through it meanwhile | Fixed: this Tervin's own registration is forgotten before SCF is asked, and put back only where SCF refuses. A lease reads it under the lock. `a_registration_is_kept_only_where_scf_says_the_runner_stays` |
| P1 2 | On a file system without locks, a runner could be removed while another window held a run | Fixed: nothing is removed where Tervin cannot tell. `no_runner_is_removed_while_another_window_holds_the_lock_file` holds the lock from a second opening of the file. A file system without locks was not tried |
| P2 3 | Two windows that showed the same start could both send it, and SCF would make two tasks | Fixed: the sheet says what was asked before, the press is checked against it, and one window claims it. `of_two_windows_that_showed_one_start_one_sends_and_a_refusal_undoes_only_its_own` |
| P2 4 | One window's refusal could take away the run that another had started (there before) | Fixed: it takes back only its own claim. The same test |
| P2 5 | After a lost answer, a removed runner's registration stayed and could not be replaced | Fixed with the first |
| P2 6 | The switch was asked before a write that can wait (there before) | Fixed: asked after it, for every acting request. No test: it is a race inside one function |
| P2 7 | A lease's token could reach the window if SCF repeated it in a runner's name or in a vote | Fixed for the runners: `the_lease_token_is_in_no_store_ledger_prompt_environment_or_answer`. Kept for the votes: every read of an approval was so before, and SCF writes no lease's token into one |
| P2 8 | An approval that the list does not name was said to be refused (there before) | Fixed: said to be unsaid. `who_may_decide_is_read_from_the_approval_then_the_list_and_is_unsaid_where_neither_says` |
| P2 9 | Any 404 with the words "runner not found" in it forgot the registration | Fixed: only SCF's own sentence. In the test of the first |
| P3 10 | "Not counted: … decided first" and "SCF made a task" say more than is known | The first kept: SCF's source says that such a vote lost a race and was refused. The second fixed: "may have made" |
| P3 11 | The list stayed on the screen after registering, and said there was no runner | Fixed: it goes. No test |
| P3 12 | A Task whose lease has ended is not offered Start in SCF (there before) | Kept: it is an SCF run's own work. Left open for the owner |
| Tests | Five tests claim more than they hold | The lock file, the lost answer, the second window and the empty list have tests now. No test starts a second process |
