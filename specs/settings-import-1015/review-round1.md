# Review, round 1 (#1015)

One read-only design and correctness review of commit `9286990a` by Codex (`gpt-6.3-astra`, high).
It asked for changes. What was done with each finding is in the commit that adds this file, unless
the row says otherwise.

| # | Finding | What was done |
|---|---|---|
| 1, P1 | Adding a profile or a palette writes the whole list from this window's copy, so one saved in another window is lost | Narrowed. Both lists are read again just before they are added to: `what_another_window_saved_since_is_not_written_over`. Two windows in the same few milliseconds can still lose one, as with every other save of these lists; an append in the host would end that |
| 2, P1 | Two windows saving a set at once keep one | Not changed. The row is read again before each write, so only the same few milliseconds are left, and the comment in `settingssets.ts` says so. A command of the host's own is the answer |
| 3, P1 | A window writes its whole appearance record, so a stale one can turn a protected setting back on | Not changed, and not from this work: every control that changes a setting does this today. Reported to the owner |
| 4, P1 | An Alacritty command skipped the check that it is shown whole, spaces were drawn as one, and a covered command could be ticked | Fixed: `a_command_that_cannot_be_shown_whole_is_not_taken`, `a_command_that_is_covered_cannot_be_ticked_unread`, and the text keeps its spaces |
| 5, P1 | The history joined a switch with the change before it, and dropped rows of a large one while it was put back | Fixed. A press marks its changes, they are never joined, are kept as one, and are put back with one press: `a_switch_straight_after_a_change_keeps_the_value_that_change_gave`, `a_switch_of_more_settings_than_the_history_holds_is_kept_whole_and_put_back_with_one_press`. Putting more than fifty back one by one still pushes the rest out |
| 6, P2 | A stored set is held to types and not to bounds | Not changed. Only the window writes that row, from settings in force, and whoever can edit it can edit the appearance row beside it, which is read the same way |
| 7, P2 | A set could take the chord of a person's own binding | Fixed: that key is left and named. `two_actions_that_exchange_keys_are_put_back_together_and_a_key_of_yours_is_left_alone` |
| 8, P2 | A key could take tmux's prefix, a Ghostty key or one of the shell's without a word | Fixed: it says so and is not ticked. `a_key_that_ends_tmuxs_prefix_or_takes_one_from_the_shell_says_so_and_is_not_ticked` |
| 9, P2 | Two exchanged chords could not be put back | Fixed by putting a press back together, same test as 7 |
| 10, P2 | A profile with another command counted as there already | Fixed: `a_profile_that_opens_something_else_is_not_the_one_that_is_there` |
| 11, P2 | Alacritty's old and new shell settings were mixed | Fixed: `alacrittys_newer_shell_stands_whole_and_a_setting_that_cannot_be_read_is_named` |
| 12, P2 | Some values that cannot be read were not listed | Fixed, same test and `what_iterm2_does_otherwise_is_said` |
| 13, P2 | Three iTerm2 mappings mean something else here | Fixed: Option as Meta and cycling tabs say the difference, and a custom shell is shown and not taken |
| 14, P2 | `/etc/alacritty/alacritty.toml` was not looked at | Fixed. No test: it is outside a test's own folder |
| P3 | Five sentences or limits | Fixed. Also, a file that is not Alacritty's is refused before anything it imports is opened |
