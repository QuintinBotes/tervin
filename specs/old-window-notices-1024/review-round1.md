# Codex review, round 1 (#1024)

One read-only design and correctness review of `54b46c69..3b6626f0`, on 2026-12-28. Its severities are
kept. "Fixed" is in the commit that adds this file. There was no second review.

| # | Finding | Was there before | What was done |
|---|---|---|---|
| 1, P2 | An empty list sent as the change was read as every notification setting at its default | no | Fixed: a list is refused. `command_text_for_slack_switched_off_never_comes_back_through_another_windows_notice` sends one |
| 2, P2 | Any notice change gave held notices their end again, which could bring back one just withdrawn | for the hours themselves, yes | Fixed: only a change of the quiet hours does. No test: it takes macOS's own notification centre |
| 3, P2 | A change made while the Settings page was opening was not heard | no | Fixed: it reads once it listens. `reads_the_settings_only_once_it_would_hear_another_window_change_them` |
| 4, P3 | An older read that failed late could replace a newer one that had not | in the helper, yes | Fixed: it reads again. `a_read_that_failed_after_the_row_moved_is_made_again` |
| 5, P2 | Choosing a notice sound writes the default volume over one just saved in the file | yes | Not done, reported |
| 6, P2 | Ghostty switched on for the first time takes a font size just saved in the file out of it | yes | Not done, reported |
| 7, P2 | A key reset while the file does not parse comes back once the file is repaired | yes | Not done, reported: such a file is left alone on purpose |
| 8, P2 | An editor saving between the last comparison and the rename is overwritten | yes | Not done: microseconds, and the code says so |
| 9, P2 | A database read that fails is answered with the defaults, so the page draws those | yes | Not done, reported |
| 10, P3 | The notice sound picker does not follow the file until focus moves | yes | Not done, reported |
