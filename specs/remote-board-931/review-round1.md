# Review of the built diff, round 1 (#931, slice 3)

One read-only review by Codex (`gpt-6.3-astra`, high effort) of `ba1ecf107..b252587f1`, asked for correctness and design against
nine statements. It ran no build and no test. Its verdict was NO-GO: five P1 and four P2. Each was read again in the code, and each
was right. There was no second round.

| # | Finding | From | Settled by |
|---|---|---|---|
| 1, P1 | The commit was held per shell, so a second window's press of Launch moved the commit of the first one's open preview | this change | A ticket per press. `a_launch_keeps_the_commit_of_its_own_press_whatever_another_press_was_told` |
| 2, P1 | 045 trims the path it is typed, so a folder whose name ends in a space launched in the folder without it | this change | Refused with a sentence before the host is asked. `a_folder_that_cannot_hold_a_launch_is_refused_and_nothing_is_made_there` |
| 3, P1 | Between the read and the launch only the host key was compared, so an alias moved to another account on that machine got the prompt | this change | The launch composes slice 2's sheet again and refuses where it is not the one agreed to. `a_launch_is_refused_where_the_alias_is_no_longer_the_machine_the_shell_was_opened_on` |
| 4, P1 | The host's own words about a launch it refused are written to the ledger, and to the board where the end was not heard | 045, reached by this change | For a Task of a folder there, Tervin's own words are stored. `what_the_host_says_of_a_launch_it_refused_is_shown_and_not_stored`. For a Task of a project on this Mac 045 does what it did |
| 5, P1 | The launch window lost the machine and folder while it waited or submitted, and New task opened before the folder was known | this change | Both windows name them for as long as they are open. `the_launch_window_names_the_machine_and_folder_whatever_it_is_waiting_for` |
| 6, P2 | A Reconnect answered late took the person away from where they had gone | this change | The tab opens, the focus stays, and a notice says so. `a_reconnect_answered_after_the_person_went_elsewhere_leaves_them_there` |
| 7, P2 | Another project opened on this Mac closed the launch window, and the same card could not open it again | this change | The window belongs to the shell. The same test as 5 |
| 8, P2 | An agent installed only on the host could not be picked | 045 | The picker leaves that to the host, as the launch does. `an_agent_this_mac_does_not_have_can_still_be_picked_for_a_host` |
| 9, P2 | A Reject left open could answer the next run | this change | An answer names the run its card showed. `a_run_there_that_ended_is_sent_back_launched_again_and_marked_done` |
