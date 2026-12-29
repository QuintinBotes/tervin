# Review of the built change (#976), round 1

One read-only Codex review of commit `6b0fab0b`. Verdict: **fix first**. Every line says what was done about it.
"Fixed" is the commit that adds this file.

| # | Level | Finding | What was done |
|---|-------|---------|---------------|
| 1 | P1 | A program whose name holds `=` put its argument on the password banner | Fixed. `a_password_banner_carries_the_programs_name_and_nothing_typed` |
| 2 | P1 | Two windows saving notice settings at once can bring back Slack's command text | There before. Not fixed; reported |
| 3 | P2 | A question answered at once lent its second to the next one in the pane | Fixed: each question has its own start. No test reaches the thread |
| 4 | P2 | A password asked in a pane of another workspace window was said nowhere | Fixed: the window in front is told. No test: it needs two real windows |
| 5 | P2 | The notice kept a tab's old number when tabs moved | Fixed in the window. `marks_the_tab_and_says_so_until_the_pane_is_looked_at`. A banner already with macOS keeps it |
| 6 | P2 | The quick terminal's banner says "a pane" and a click opens the main window | There before, for a program's banner. Not fixed; reported |
| 7 | P2 | A changed time zone was seen up to five minutes late | Fixed: the zone is read again at each notice |
| 8 | P2 | Changing quiet hours left held notices on the old time | Fixed. `quiet_hours_over_midnight_hold_both_sides_of_it` holds the time chosen, not macOS's part |
| 9 | P2 | A held approval could come up after its agent stopped waiting | Fixed: taken back when the wait ends. macOS's part is not tested |
| 10 | P2 | A held program notice outlived its pane | Fixed: taken back when the pane goes. macOS's part is not tested |
| 11 | P2 | A notice still queued could be held after quitting had cleared them | Fixed: nothing is given to macOS after that |
| 12 | P2 | The file watcher can apply an older `settings.toml` over a newer save | There before. Not fixed; reported |
| 13 | P2 | Changing one sound writes all five to the file | There before, for every nested setting. Not fixed; reported |
| 14 | P2 | The quit question read the database on the main thread | Fixed: an agent is named by its folder, from memory |
| 15 | P2 | A kept agent was promised to go on, and may not | Fixed: its line says it ends if it cannot be handed over |
| 16 | P2 | SSH forwards, sidecars and extension programs are not in the question | Not in the issue, which names commands and agents. Reported |
| 17 | P2 | A pane whose program did not start was counted in the question | Fixed: its record goes. No test: `pty_spawn` needs a running app |
| 18 | P3 | The shutdown test sent the event for the dialog, not the shutdown | Fixed: it sends `shut` |
| 19 | P3 | A pane hidden by zoom counts as on screen | There before, for every mark. Reported |
| 20 | P3 | An open Notifications page does not follow a change to the file | Reported |
