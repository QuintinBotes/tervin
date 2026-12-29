# Review round 1 (#1014)

One read-only Codex review (gpt-6.3-astra, high) of `origin/batch-5...f00b4e07`. Verdict: DO NOT SHIP, with six P1,
eight P2 and eight small findings. The fixes are in the commit that adds this file. No second review was asked for.

| # | Finding | What was done |
|---|---|---|
| P1 1 | A file opened again while its save is out is read too early, and a later edit is lost. There before, longer with formatting | Fixed: the read waits for the save. `a_file_opened_again_while_its_save_is_out_is_read_after_it` |
| P1 2 | An edit discarded during formatting is written when a new edit is typed | Fixed. `a_new_edit_made_after_a_discard_does_not_bring_the_discarded_one_to_the_disk` |
| P1 3 | A save refused for a change on disk drops an edit that came back to the old text. There before | Fixed. `a_save_refused_for_a_change_on_disk_keeps_an_edit_that_came_back_to_the_old_text` |
| P1 4 | A file made read-only after it was opened is replaced. There before | Fixed in the host, for every save of the panel. `a_file_made_read_only_after_it_was_opened_is_not_replaced` |
| P1 5 | Between the last comparison and the rename another program's write can be lost. There before (#246) | Not changed: a rename is not conditional on what it replaces, and the code says so. The time is that of a few system calls |
| P1 6 | The prompt detector can be wrong: a program drawing its own mask, or PowerShell after a line Tervin submitted. There before, for every picker | Not changed. SECURITY.md no longer says "never" and names both |
| P2 7 | What allows a save by itself is not asked again after formatting | Fixed. `a_save_by_itself_is_not_made_where_%s_while_it_was_formatted` |
| P2 8 | A comparison stays open after its change was undone, and the file is saved under it | Fixed, and a second change on disk is now read again. `a_change_that_is_undone_takes_its_comparison_with_it` |
| P2 9 | A formatter's range past the last line becomes a deletion up to the end | Fixed: refused whole. `a_change_to_a_line_that_is_not_there_is_refused_and_the_whole_text_is_not` |
| P2 10 | A format that grows the file past the limit costs the save | Fixed. `a_format_that_would_make_the_file_too_large_to_save_is_not_applied` |
| P2 11 | Handing the text over can start an agreed server that is idle | Kept: it is the one the person turned on for the project, and opening the file starts it too. The documents say "the server you turned on" |
| P2 12 | The server is asked after the save has gone on | Fixed. `nothing_is_asked_of_the_server_once_the_save_has_gone_on` |
| P2 13 | A CRLF file is saved with LF. There before, automatic now | Fixed where every line ends in CRLF. A file with both is saved with LF, as before. `a_file_whose_lines_end_in_crlf_keeps_them` |
| P2 14 | A kept edit of a text file renamed to a picture's name cannot be reached | Fixed. `an_edit_kept_under_a_name_that_became_a_pictures_is_still_there_to_edit` |

Small: the kept base texts are dropped with the edit, a format is an undo step of its own
(`one_undo_takes_back_the_format_and_not_what_was_typed_before_it`), "not looked yet" is its own sentence, and the sentences
about links in a diagram, the explorer's click, the held save, the writer's comparison and the server's requests were corrected.
The architecture document's "textarea" was there before and is left.
