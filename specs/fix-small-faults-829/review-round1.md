# Review round 1: Codex, read-only, of d6b7b480..5c337e14

Verdict: **NO-GO**. What was done with each finding:

| Finding | Introduced here | Answer |
|---|---|---|
| P2 a helper that writes a result after the end was announced ends the Thread twice | no | Fixed: nothing read after the end is an event. `a_result_a_helper_writes_after_the_end_was_announced_is_not_a_second_end` |
| P2 a review of the squash itself, made while the checks run, is not looked for | no | Fixed: that commit joins the approval's. `a_review_of_the_commit_that_lands_made_while_the_checks_run_stops_the_merge` |
| P2 the last look rewrites the Ledger under the board's lock, so a busy Ledger refuses a good merge | yes | Fixed: the commits are read before the transaction, and the callback only compares. No test holds the Ledger; there is no Ledger call left in the check |
| P2 the last look does not read how many blocking findings a Task could not keep | no | Not changed: it needs a review of over a hundred blocking findings kept, and a hundred of them dropped by hand, between the last look and the landing |
| P2 a hunk that differs only in its line endings reads as the same hunk | shown inline by this, compared so before | Not changed: the window's hunk text has no carriage return, for comments and for From reviewers alike. A sidecar's finding on a CRLF hunk is not drawn on it |
| (same) a hunk that ends without a newline never matches | no | Fixed: `a_finding_is_drawn_on_a_hunk_that_ends_without_a_newline` |
| P2 From reviewers groups by run id alone, so a reviewer that prints a sidecar's Run id joins its heading | no | Not changed: that id is random. The Run's trace asks for the name as well |
| P3 the note on the hunk does not say that Tervin shortened the text | yes | Fixed, in `a_finding_is_drawn_on_its_own_hunk_...` |
| P3 a Run's trace reads any number of findings | yes | Fixed: the first 200, and the trace says so |
| P3 the merged message can name the review before the last | no | Not changed: the words are of the look before it |
