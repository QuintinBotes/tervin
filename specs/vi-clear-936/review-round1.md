# Review round 1

One read-only Codex review (`gpt-6.3-astra`, high) of the built diff. Verdict: NO-GO, for the findings below.
There was no second review: what was changed after this one has been tested and not reviewed.

| | Finding | | What was done |
| --- | --- | --- | --- |
| P1 | bash 3.2: a `PROMPT_COMMAND` after the hook rebinds the clearing key, the answer still comes, and the joined line runs | introduced | Fixed: the answer looks at the binding again. A round of the test |
| P1 | `alias zle=:` empties the widget, which still answers | introduced | Fixed: `builtin zle`, and it answers only if the buffer is empty. A round of the test |
| P1 | A readonly `clear`, `found`, `map` or `code` ends the hook or, under `set -e`, the shell | introduced | Fixed: private names. A round of the test, and `strict_options_and_a_readonly_name_of_the_users_do_not_stop_the_marks` |
| P1 | A binding on printable characters (`jj`) acts on the command: `echo jjabc` runs `echo bc` | there before | Not closed; conceded in SECURITY.md |
| P1 | The answer can be about a prompt that has since been left, with the key gone at the next | introduced | Fixed: the count of answers starts again at each prompt and is read again before the write. `a_line_emptied_at_a_prompt_that_was_left_is_not_sent_to_the_next_one` |
| P2 | A `self-insert` binding in bash, and a zsh widget named `...undefined-key`, were replaced | introduced | Fixed: exact matches. Rounds of the test |
| P2 | bash does not see that the answering key was rebound, so the rules are asked and then the wait runs out | introduced | Kept: nothing runs and the answer says why. bash 3.2 cannot list that binding |
| P2 | With Return rebound the command stays in the editor and the answer says it was submitted | there before | Not closed; conceded in SECURITY.md |
| P2 | A refusal after the line was emptied said that nothing was sent | introduced | Fixed, with the same test |
| P2 | The waits no longer fit in the client's ten seconds | made worse | The client waits twelve, the two seconds added. SQLite under contention can still outlast it, as before |
| P3 | Documents said more than the code | | Corrected |
