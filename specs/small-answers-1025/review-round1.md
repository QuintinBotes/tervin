# Review of the built diff (#1025)

One Codex review, read only, of `f18a9d34..709f7619`. It found 24: 7 P1, 13 P2, 4 P3. "Older" is a defect this
change did not bring.

| # | | Finding | What was done |
|---|---|---|---|
| 1 | P1 | A copy of the same size, made during the read, could get the yes given for the one before | Fixed: macOS's change count is read on both sides of the text |
| 2 | P1 | A request could be put down to the command after the one that asked | Fixed: the command is taken where the sequence stood in the output. `a_clipboard_read_is_the_command_s_that_asked_and_not_the_next_one_s` |
| 3 | P1 | Without shell integration, "no command" matched "no command" | Fixed: refused there, and the innermost command counts. Several programs in one command are still one |
| 4 | P1 | The last check and the write were apart | Fixed as far as Tervin decides: both are under the lock for a pane's writes, and refused while the pane moves. The terminal's own queue stays, and SECURITY.md says so |
| 5 | P1 | A lost message about an unsaved file let Tervin quit without asking | Fixed: sent again until it is heard. The milliseconds before the first one arrives stay, and the plan says so |
| 6 | P1 | Undoing during a save took the warning away | Fixed: a spec is named while its save runs. A notebook already was, and has a test now |
| 7 | P1 | PowerShell reports a command only after it ended, so it looked idle | Fixed: the process in front of the terminal is asked too |
| 8 | P2 | The window in front was looked at once, late | Fixed: looked at again after the clipboard was read, before the question. A window brought forward within that moment is asked |
| 9 | P2 | 30 seconds was not a limit | Fixed: a yes after it hands nothing over |
| 10 | P2 | A host taken off the list during the yes still got the reply | Fixed: the list is read last |
| 11 | P2 | The offer to let a host ask had no limits | Fixed: it holds a slot, goes after 30 seconds, and a no is quiet for a minute |
| 12 | P2 | Tabs of a tmux session never counted at a quit (older) | Fixed |
| 13 | P2 | A script in a kept shell looked idle | Fixed where the script has a process beside it. One of builtins alone is not seen, and CHANGELOG.md says so |
| 14 | P2 | "Quit and End Terminals" names terminals by an id another could take (older) | Not done, reported |
| 15 | P2 | That button only logs what it could not end (older) | Not done, reported |
| 16 | P2 | A quit does not name running SSH forwards (older) | Not done, reported |
| 17 | P2 | Two unsaved files with one short name were named once | Fixed: whole paths where the short ones are equal, and a spec has its project |
| 18 | P2 | A program in a pane with a light palette was told the window is dark | Fixed: the host is told each such pane. `a_pane_with_a_palette_of_its_own_is_told_about_that_one_and_not_the_window_s` |
| 19 | P2 | A Ghostty theme edited in place left programs with the old answer | Fixed: compared with what the host was last told |
| 20 | P2 | A path was drawn in the window's colour on a pane's own background | Fixed |
| 21 | P3 | A host list that could not be stored was shown as if it was | Fixed: shown once it is stored |
| 22 | P3 | A refusal in the quick terminal is said nowhere | Not done: it is refused, and the quick terminal has no place for a notice |
| 23 | P3 | A Ghostty theme file with only the three colours is refused (older) | Not done, reported |
| 24 | P3 | A test failed outside macOS | Fixed: it runs on macOS only |
