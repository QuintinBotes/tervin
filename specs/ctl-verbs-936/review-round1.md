# Review round 1

One read-only Codex review of the built diff (#936, #923, #925). Verdict: do not ship, for the findings below.
There was no second review: what was changed after this one has been tested and not reviewed.

| | Finding | What was done |
| --- | --- | --- |
| P1 | A caller's process was walked twice, so a key could be filed under another scope than the one admitted | Fixed: one walk gives both |
| P1 | In a pasted block of several lines in zsh, end-of-line at a line's end moves to the next line, so the first survived and ran | Fixed: kill-buffer first. `an_immediate_submit_runs_only_the_decided_line_with_text_on_both_sides_of_the_cursor`, its `lines` round |
| P2 | A new `tervin ctl` against an older Tervin had its key ignored without a word | Fixed: the request goes in an envelope the older one refuses. `a_keyed_request_is_one_a_tervin_without_keys_refuses_rather_than_does` |
| P2 | What a pane's agent did could be told out of order, so an old turn's end stood over a new turn | Fixed: numbered before the thread that tells it starts. `a_turn_s_end_told_late_does_not_stand_over_the_turn_that_followed_it` |
| P2 | A lost supervisor with a stored `completed` row answered `ended` | Fixed: refused. `wait_thread_on_an_agent_seen_in_a_pane_says_what_its_shell_never_reports` |
| P2 | A state told between the record's read and the wait's start could be missed | Fixed: the number is taken before the read. No test: the gap cannot be held open from outside |
| P2 | `starting` was read after `threads`, so a launch between them was in neither | Fixed: read first. No test, for the same reason |
| P2 | A closed stream was called an exit | `ended` now means the session is over, and the documents say by which signs |
| P2 | A held request's status can be dropped (256 are kept) while its key still answers `waiting` | Documented: `unknown` does not mean nothing was sent. The bound is older than this change |
| P2 | A handler that panics is kept as a refusal, though it may have acted | Not changed: a release build aborts on a panic |
| P3 | `not_reported` was worded as never; a repeat of `run-command`, its audit row and switching control off were not described | Documents corrected |

Added after the review, found while checking its second finding: a line begun and not finished (`make &&`, then
Return) ran joined to the submitted one on both routes, in bash and zsh through Tervin. A submit is now refused from
a Return until the pane's shell draws another prompt (`BlockBuilder::return_written`, and the last part of the test above).
