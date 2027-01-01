# Codex review of slice 3's built diff (gpt-6.3-astra, high, 2027-01-01)

One review, of `origin/switches-1070b...24aaa026c`, read only. Verdict: **NO-GO**. What was done with each finding:

| # | Finding | Done |
|---|---|---|
| P1 1 | A post went out where the folder was gone or on another computer, if its Thread's project had Slack on | Fixed: one place that cannot be told is enough to send nothing. `a_post_is_about_the_project_it_arose_in_and_is_not_sent_where_none_can_be_told` |
| P1 2 | With another project's run leased, switching SCF off held no lock, so a lease could begin before it was written | Fixed: a lease is taken and the switch is written under one lock of their own. `nothing_is_leased_while_scf_is_being_switched_and_the_other_way_about` |
| P1 3 | With a row that cannot be read, a change to a screen wrote SCF off under a leased run | Fixed: it is refused. `no_change_writes_scf_off_from_a_row_that_cannot_be_read_while_a_run_is_leased` |
| P1 3 | In that state the leased run's renewals, events and result are still sent | Kept: the run was leased while SCF was on, and stopping would lose its work. The page says so |
| P2 4 | A read of an approval or a run made its later requests after SCF went off | Fixed: asked before each one. `an_approval_switched_off_while_it_is_read_is_asked_about_no_further`, `a_run_switched_off_while_it_is_read_is_asked_about_no_further` |
| P2 5 | Start in SCF and Ask SCF went by the project in front | Fixed: by the Task's. `asking_about_a_run_goes_by_its_tasks_project_and_not_the_one_in_front`. Start has no test of its own: it is a race inside the command |
| P2 6 | A branch's pull request went by the project in front | Fixed: by its checkout's. No test: a race inside the command |
| P2 7 | Review Voice's queue and GitHub's connection test were asked too early | Fixed: again just before each. The queue's is in `a_queue_is_read_in_the_project_with_no_token_of_tervins_and_partial_output_is_not_an_answer`. The connection test's has none. The page names both |
| P2 8 | A post's project was read from disk while permissions waited, and a pipe named `.git` could keep it for good | Fixed: read on the thread that posts, and only a file is read. `a_git_entry_that_is_no_file_keeps_nobody_waiting` |
| P2 9 | The Board drew SCF on the last project's answer, or on none | Fixed: only on a yes for this project. `the_scf_view_goes_when_scf_is_off_for_the_project_and_the_board_falls_back_to_its_tasks` |
| P2 10 | Where the projects used before could not be worked out, a new one had every service on | Fixed: none is on until that is done. `no_service_is_on_before_the_projects_used_before_are_worked_out` |
| P3 11 | For a folder that is gone the page said that everything is on | Fixed: it speaks of screens only |
| P3 12 | Two tests claim more than they hold | Partly: the requests that go out late have tests now. `every_gh_this_crate_finds_is_found_for_a_project` still reads the text, and would not see a `gh` started another way |
