# Review, round 1 (Codex, gpt-6.3-astra, read-only): NO-GO

One round, of the built diff. Each finding, whether it was there before, and what was done.

| # | Finding | Before or new | Answer |
|---|---|---|---|
| 1 P1 | `post-merge` runs inside `git merge --squash`, so what it stages was already in the index the comparison read | before | Fixed. An Approve without the queue compares with the approved commit. `a_hook_that_changes_the_files_of_an_approval_puts_the_target_back` |
| 2 P1 | A hook, or a person, that switches branches got the other branch moved back | new | Fixed. The branch is moved by name and only from the commit made; files are left alone on another branch. `a_hook_that_switches_branches_does_not_get_the_other_branch_moved` |
| 3 P1 | A hook that amends while a person settles a conflict is taken for the person's work | before | Not changed. The queue takes that result as the person's by design and cannot tell the two apart. Written in ARCHITECTURE.md and the report |
| 4 P1 | A row whose rebase an older build let a hook change names that commit as approved | before | Not changed. Nothing on the row says so, and only rows rebased and stopped before the upgrade can have it. In the report |
| 5 P1 | A hook's own commit outlives the `git commit` that failed because of it, on the target too | before | Fixed. It is taken off, and named. Same test as 1, the `pre-commit` that amends |
| 6 P1 | A hook that commits a file and then removes it leaves equal trees and lands both | before | Fixed. Every commit since the target is compared. Same test as 1. Extra commits with the same files still land |
| 7 P2 | A merge driver told other names, or attributes that change on the way, reads as a hook | new | Fixed. Such a difference is no evidence and the rebase stands. `a_rebase_that_merges_by_attribute_is_not_taken_for_a_hooks_work` |
| 8 P2 | A merge driver's own output was read as the tree | new | Fixed for a clean merge, where the tree is the last line. Same test as 7. A driver that prints a tree id during a conflict is not guarded against: it is the person's own |
| 9 P2 | A comparison that fails left the branch rebased and the row naming the old tip | new | Fixed. A replay that fails lets the rebase stand and is logged, and the branch goes back before the files are listed |
| 10 P2 | `reset --keep` removes an ignored file a hook added by force, and drops a staged edit; a checkout that cannot be put back blocks the next try | new | The first two fixed, with `read-tree`. `taking_a_hooks_commit_back_keeps_ignored_files_and_edits_no_commit_holds`. The third stands and the sentence says it: an edit is in the way, and only its owner can say what it is |
| 11 P3 | `one, two` was named `one and two` | new | Fixed. Same test as 10 |
| 12 P3 | The tests and the document claimed more than they hold | new | The tests read the landed files and the project's checkout, and cover 1, 2, 5, 6, 7 and 10. The document says what is not covered and that some hooks never pass |
