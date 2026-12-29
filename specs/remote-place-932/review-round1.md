# Review round 1 (one read-only Codex review of the built diff)

Verdict: **request changes**. "The placement guarantees remain incomplete, and legitimate tmux replays can disconnect
the session." It read the code and ran nothing. Fixes are in the commit that adds this file. There was no second round.

| # | Level | Finding | Introduced here | Done |
| --- | --- | --- | --- | --- |
| 1 | P1 | A far side that reports `localhost:/tmp` moves the pane out of its project's denies | made worse than the intent | Fixed: `cwd()` stays this shell's last directory while unplaced. `a_pane_opened_on_a_host_is_never_put_back_here_by_what_the_far_side_says` |
| 2 | P1 | The mark the hook writes as it loads placed the pane before `.zlogin` could `ssh` | incomplete fix | Fixed: the first prompt start places nothing. `a_startup_file_that_goes_to_a_host_leaves_the_pane_unplaced` |
| 3 | P1 | PowerShell's hook reports a line only after it ended, so its `ssh` is not seen | no | Not fixed: needs a hook that reports at submission. Said in `SECURITY.md`, and reported |
| 4 | P1 | A request held on one silent host is delivered on another with the same directory | no | Not fixed: needs a count of handoffs on each pane row. Reported |
| 5 | P2 | A line too long for its mark was read as one that goes nowhere | no | Fixed. `a_line_whose_text_did_not_arrive_leaves_the_pane_unplaced_until_it_ends` |
| 6 | P2 | An alias made in the pane is not in Tervin's list | limit of the fix | Said in `SECURITY.md` |
| 7 | P2 | A host named before the secret was printed stayed the pane's host | yes | Fixed. `a_pane_whose_secret_was_printed_keeps_no_name_a_host_gave_before` |
| 8 | P2 | An immediate `ctl` submit is not checked again after it waits for the dispatch lock | no | Not fixed, reported |
| 9 | P2 | 100,000 rows of 700 bytes pass 64 MiB | yes | Limit raised to 128 MiB, 1,340 bytes a row. `the_largest_capture_tervin_asks_for_is_answered_whole`. A heavier history still ends the connection, as #934 asks |
| 10 | P2 | A failed capture was still announced as replayed | newly reachable | Fixed: gap and marker are written only for a capture that arrived. No test |
| 11 | P2 | A path clicked in a remote pane opened this Mac's file | no | Fixed. `opens_no_file_of_this_machine_for_a_pane_on_a_host` |
| 12 | P2 | A reply's handler ran under the queue's lock | no | Fixed. `a_reply_handler_can_send_a_command_and_the_end_is_heard_once` |
| 13 | P3 | The new truncation notice was computed from one pane for all | yes | Fixed: said per capture, from what arrived. The older gap line still has this fault |
| 14 | P3 | The limits count the newline | yes | Said in the comment |
| 15 | P3 | Two `%exit` lines were heard twice | no | Fixed, same test as 12 |
| 16 | P3 | An empty host stored in the clipboard list would match | yes | Filtered when read. No test |
| 17 | P3 | Test gaps | yes | A Thread's grant, a drained stderr and the hooked start are now covered. A held delivery over a real `ssh` is not |
