# Review round 1

One read-only Codex review (`gpt-6.3-astra`, high) of the built diff. Verdict: NO-GO, for the findings below.
There was no second review: what was changed after this one has been tested and not reviewed.

"The test" is `a_submit_runs_only_the_decided_line_in_vi_mode_and_with_the_keys_rebound`, "the exact-line test" is
`a_submit_runs_exactly_the_decided_line_whatever_the_persons_keys_are_bound_to`, and "the blank test" is
`a_line_with_a_blank_in_front_is_kept_out_of_the_history_as_bash_was_told_to`.

| | Finding | | What was done |
| --- | --- | --- | --- |
| P1 | bash: a binding put on `^X^]` after the hook loaded runs another command | introduced | Fixed: the keys are looked at at each prompt and before the answer. A round of the test. Not seen before bash 4.3 when it was made with `bind -x`; conceded in SECURITY.md |
| P1 | bash: a longer sequence such as `^X^@a` makes the shell wait, after it said that the line ran | introduced | Fixed: such a sequence is a refusal, in zsh too. Rounds of the test |
| P1 | bash 3.2: a readonly `HISTIGNORE` ends the hook with the command left in `comment-begin` | introduced | Fixed: tried in a subshell first, and refused. The blank test |
| P1 | zsh: with `histchars` unset, `!!` still expands | there before | Fixed. A round of the exact-line test |
| P1 | A refusal that comes after the wait leaves a claim, which the person's own identical line then meets | introduced | Fixed: late answers are listened for during ten seconds. `a_late_refusal_gives_up_the_claim_to_the_next_block_of_that_line`, `a_late_refusal_does_not_hand_the_persons_own_line_to_the_submit`. A line already typed ahead can still win by milliseconds; noted in the code |
| P2 | bash: a `^X^@` binding made later is lost, and a submitted `bind 'set comment-begin //'` is undone | introduced | Fixed: the first is a refusal, and what was borrowed is given back before the command starts. The test and the blank test |
| P2 | bash 3.2 records a line with a blank in front that `HISTIGNORE` leaves out, and reads `ignorespace` out of the command | introduced | Fixed. The blank test |
| P2 | zsh: under `set -a` the last command is exported to every program | introduced | Fixed: never exported, and emptied after the answer. A round of the exact-line test |
| P3 | The test of what is given back asserted nothing | introduced | Fixed: it reads the state of the shell and compares |
