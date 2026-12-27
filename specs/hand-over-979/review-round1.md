# Review round 1: #979

One independent read-only review by `codex exec` (gpt-6.3-astra, high) of `e3f147a3`, the built diff, on 2026-12-27.
Verdict: request changes. It ran no builds or tests. Each fix below is in the commit after `e3f147a3`.

| # | Finding | What was done |
|---|---|---|
| 1 P1 | Another picture of the same size is copied under a sheet | Fixed: the sheet holds the picture's SHA-256, `a_picture_reaches_the_pane_s_host_after_one_press_and_as_it_was_shown` |
| 2 P1 | The sheet's host is what the ssh config says now, not where the pane went when it connected | Narrowed, not fixed. Tervin keeps no record of where a person's own `ssh` went. The sheet, `docs/AGENTS.md` and `docs/ARCHITECTURE.md` now say what is known and that a changed config is another machine |
| 3 P1 | A dropped path can name another file by the time it is read | Fixed: read once, and only while device, inode, size and time are as they were at the drop, `a_picture_is_read_only_where_it_was_dropped_on_that_window` |
| 4 P1 | With `disclosure.prompt_text` on, `ctl read-thread` serves a Codex or Muse prompt with the text attached to it (there before) | Not fixed. Both adapters record it in the prompt's row on purpose (#987), and the switch is off by default. Written down in `SECURITY.md`; an issue of its own |
| 5 P2 | The card offers commands that `@` holds back | Kept. `@` lists commands nobody pointed at. On a card the person picks the one command they are looking at, and all of its text is shown before it goes |
| 6 P2 | A picture read slowly lands beside another Thread's prompt | Fixed: it is left out and that is said, `a_picture_that_cannot_be_drawn_or_was_meant_for_another_thread_is_not_attached`. Other dropped files are written at once. Clear during a read does not stop that read |
| 7 P2 | A damaged picture can be sent | Fixed: this window decodes it first, same test |
| 8 P2 | After a slow copy the path is typed into a pane that has moved on | Fixed: the host looks again after the copy, `a_pane_that_left_the_host_while_it_was_copied_is_typed_nothing` |
| 9 P2 | The file on the host is made and written by two opens | Fixed: one exclusive open for all of the bytes, `a_file_that_is_there_is_not_written_over_and_half_a_picture_is_not_left` |
| 10 P2 | A pattern still being looked for hides the values already found | Fixed: `text_that_holds_a_key_says_so_and_shows_it_before_it_is_sent` |
| 11 P2 | A file's path becomes the one in the Thread's worktree (there before) | The composer says so |
| 12 P2 | The sheet's buttons are cut off in a short pane | Fixed: the sheet is no taller than the pane under it, and scrolls. No test: jsdom lays nothing out |
| 13 P2 | What is attached from a card is not shown where the selected Thread has no prompt box | Fixed, for a selection from the pane's menu too: `what_is_handed_over_is_never_staged_behind_a_thread_with_no_prompt_box` |
| 14 P3 | One byte over 20 MB passes | Fixed |
| 15 P3 | Five sentences claim too much | Fixed |
