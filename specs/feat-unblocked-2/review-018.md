# Codex review of an Orbit candidate in the merge queue (018 T029)

One round, read-only, `gpt-6.3-astra` at high effort, on `6ab4ad7d`. 7 P1, 3 P2. No second round. The
findings came from reading, not from running, so each was checked against the code first.

What answers 1 to 4, 6 and 8 is two changes: a file beside the checkout names the branch Tervin cut and
the commits the queue made there, and an approval given again cuts the checkout again at the candidate.

| Finding | Severity | Answer |
| --- | --- | --- |
| Orbit's own branch, switched to in the checkout, is deleted | P1 | Fixed. `a_branch_that_is_not_tervins_in_a_merges_checkout_is_neither_merged_nor_deleted`. |
| Approved again into another branch, the first target's commits go with it | P1 | Fixed. `a_candidate_approved_into_another_branch_takes_nothing_of_the_first_one_with_it`. |
| A crash moves an old approval to a replacement candidate | P1 | Fixed: the old row goes before the old checkout does. `an_approval_that_ends_before_its_checkout_is_cut_leaves_none_of_an_older_candidate`. |
| Send back deletes a conflict a person settled | P1 | Fixed. `a_conflict_a_person_settled_outlives_a_failed_check_and_a_send_back`. |
| Another checkout's check results let the candidate merge | P1 | Fixed: a result recorded after the step's own run stops it. `checks_recorded_since_the_candidates_own_do_not_let_it_merge`. |
| Approved again, a blocking finding on the candidate is forgotten | P1 | Fixed. Second half of `a_blocking_finding_of_review_voices_on_a_candidate_stops_its_merge`. |
| A nested project's circuit-breaker session is not looked for | P1 | Not reachable. Orbit runs only where the project is the top of its repository (`orbit_not_top_level`), so there is no candidate of a nested project. |
| A second approval moves a checkout that is being merged | P2 | Fixed: refused before git is written. `an_approval_given_while_the_candidate_is_checked_changes_nothing_in_its_checkout`. |
| A Send back during another Task's merge leaves the checkout, and a stale one stands in for an ordinary Task's | P2 | Fixed: only the Task's own running step keeps it, and an ordinary approval drops the record of a stale one. No test of either. A process that ends between a verdict and its cleanup still leaves the checkout, until that Task is approved again. |
| Review offers a merge without checks that a candidate does not get | P2 | Fixed. `a_stopped_candidate_of_orbits_is_not_said_to_merge_without_its_checks`. |
