# Review round 1

One read-only Codex review (`gpt-6.3-astra`) of `99ee97f2`. Its verdict was **NO-GO**. Its sandbox stopped its own
`cargo` runs. There was no second round, so nobody but the author has read the fixes. The shell findings were
reproduced on a real PTY with the old line and are gone with the new one.

## Introduced

| Finding | Answer |
|---|---|
| P1. The line sets the person's `k`, and fails where `k` is read-only | Fixed: the loop has a name of Tervin's. `the_shell_keeps_what_it_had_and_offers_only_matches_for_the_line_as_it_stands` (called "keeps" below). |
| P2. In zsh `echo !!` is expanded by the question | Fixed: `nobanghist` while it is asked. "keeps". |
| P2. Each completion stopped with Control-C leaves a descriptor open in the shell | Fixed: it is read through a redirection the shell closes itself. "keeps", and by hand in bash 5.3. |
| P2. Under `unsetopt monitor` nothing is stopped at three seconds | Fixed: `monitor` is set while it is asked, and put back. "keeps". |
| P2. The line comes back without its quotes, and a cursor inside a word gets the rest typed in the middle | Fixed: the line is taken before the widget, and inside a word nothing is asked. "keeps". |
| P2. Only the text before the cursor is looked at, and a second row only by the host | Fixed: the whole buffer is, before anything runs. "keeps". |
| P2. What a zsh completion prints becomes a choice | Fixed: matches have a descriptor of their own. "keeps". |
| P2. bash: file names are added to matches, `-C` is cut at its first space, `-F` hides other actions | Fixed. `bash_in_a_running_container_reports_after_one_press_and_forgets_the_line`. |
| P2. Control-O and then ⌘E can hand the key to the program it started | Narrowed: after any key that is not text, a paste, or known to move or erase, nothing is asked until a new prompt. A key the person bound to run the line, or one typed ahead of the prompt, is not seen. `a_key_that_may_run_the_line_is_not_followed_by_the_question`. |
| P2. Escape-P and Escape-] are taken for a report, so an old answer stays usable | Fixed: a report has to be whole. The same test. |
| P2. A key tmux was handed late can answer a later question | Taken out with tmux. |
| P2. In tmux an equal cursor does not prove an equal line | Taken out: no pane of tmux is asked. `a_shell_tmux_already_had_is_left_alone_until_its_line_is_pressed`. |
| P2. One name past the byte limit is kept | Fixed. `what_was_offered_is_read_within_bounds_and_as_text`. |
| P3. An answer cut exactly at the limit is not said to be cut | Fixed: the answer has an end of its own. The same test. |
| P3. The badge says nothing was offered above a list of names | Fixed. `draws_what_that_shell_offered_as_its_word_and_the_host_types_the_choice`. |
| Sentences in the plan, SECURITY, ARCHITECTURE and the changelog that said more than is so | Corrected. |

## Older

| Finding | Answer |
|---|---|
| P2. A write to the daemon that blocks holds the order every pane's typing waits for | Left as it is, and reported. It is so for every key. |
