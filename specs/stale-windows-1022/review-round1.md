# Codex review, round 1 (#1022)

One read-only design and correctness review of `1b295f80..2029ced1`, on 2026-12-28. Its severities are
kept. "Fixed" is in the commit that adds this file. There was no second review.

| # | Finding | Was there before | What was done |
|---|---|---|---|
| 1, P1 | Ghostty switched on for the first time dropped a field another window had just set | yes | Fixed: `drop_if`, taken out only while the row holds the default. `ghostty_switched_on_for_the_first_time_keeps_a_size_another_window_has_just_set` |
| 2, P1 | Paste history off and at once on again left another window's list | yes | Fixed: the event itself says so. `paste_history_off_and_straight_on_again_still_empties_the_other_window` |
| 3, P1 | An imported palette could replace one another window had just saved under the same id | no | Fixed as it was before: the row is read again first. The milliseconds between that read and the write are left. `what_another_window_saved_since_is_not_written_over` |
| 4, P1 | A readout saved in `settings.toml` is undone by a readout switched in a window before the file is applied, under a second | yes | Not done, reported |
| 5, P1 | The file is read before the lock, so a key reset in that moment can come back | yes | Not done, reported |
| 6, P1 | The quick terminal's row had the same fault | yes | Fixed: it sends the field it changed and hears other windows |
| 6, P1 | The notification settings have it too, among them whether command text may go to Slack | yes | Not done, reported: they have a command of their own |
| 7, P2 | The window named to record a saved file can take the file's change over while it reads another window's, so it is not recorded, or that window's twice | no | Narrowed only: both must land within the same few milliseconds |
| 8, P2 | A late Ghostty answer put the switch back on, on screen | partly | Fixed. `ghostty_switched_off_while_the_record_is_read_stays_off_on_screen` |
| 9, P2 | The same switch pressed in two windows before either heard of the other is two rows | no | Not done: these are two presses |
| 10, P2 | Such an overlap can leave one row past the fiftieth in the store | no | Not done: about 100 bytes each time, and never shown |
| 11, P2 | Two sets saved under one name in the same moment keep the later one | yes | Not done; the comment in `settingssets.ts` says so |
| 12, P2 | A set saved while another window first read the list was not heard | no | Fixed: always read again |
| 13, P2 | Bringing an old palette forward wrote the others back too | yes | Fixed: only the ones brought forward |
| 14, P2 | The quick terminal does not use the interface size | yes | Not done, reported |
| P3 | A change of nothing to a reserved key is not refused | no | Not done: nothing is written |
| P3 | The stand-in host compared entries by the order of their fields | no | Fixed, with a case for a number written as 13.0 |
| P3 | Three comments described whole-row writes | no | Fixed |
