# Review of #985, round 1

One Codex review, read-only, of the built diff `origin/terminal-batch-1...7e2fc6b1` on 2026-12-27.
Verdict: changes needed, with 7 P1, 9 P2 and 4 P3. There is no second review. Everything below
marked fixed is in the commit that adds this file, but for P2 16, which is in the one before it.

| # | Finding | What was done |
|---|---|---|
| P1 1 | `{one,two}.command` is left bare by `shell-words`, and zsh reads it as two words | Fixed: always single quotes. `a_shell_runs_the_file_that_was_shown_and_no_other_its_name_could_mean` runs real shells |
| P1 2 | Run during startup can lose the last session | Fixed: no file is asked for before the session is back. `nothing_is_shown_before_the_last_session_is_back` |
| P1 3 | The new tab's prompt can hold typed text | Fixed: an empty prompt twice running, and once more in the same turn as the write. `a_line_begun_in_the_new_tab_while_the_file_was_read_again_is_not_joined` |
| P1 4 | Approval for the contents went round the normal mechanism, and a new rule could be recorded as approved | Narrowed: `command_file_ask` raises ordinary requests (Touch ID and audit included) and `command_file_check` refuses what was not asked. That each was answered yes is held by the window and not by the host |
| P1 5 | The rules read the text for the home folder | Fixed: read for the directory and machine of the new tab's shell, when asking and at the check. The sheet's first reading still uses the home folder. The two commands have no test of their own with a live pane |
| P1 6 | The seal lacked the mode and the whole quarantine mark | Fixed, and a mark that cannot be read refuses the file. `a_file_that_changed_after_it_was_read_has_another_seal`, `a_file_from_the_internet_says_which_program_brought_it` |
| P1 7 | An own editor command could start a shell or make the file an option | Narrowed: more shells, the program a link leads to, `{file}` once and first in its word or after `--name=`. A wrapper of the person's own is trusted, and SECURITY.md says so |
| P2 8 | `settings.toml` could turn the own command back on | Fixed: `own` is not a value the file may hold, and choosing it takes the file's old line out |
| P2 9 | An installed editor without its command-line tool read as absent | Fixed: the sentence is about a program that opens files, and says an app can be installed without one |
| P2 10 | The default panel asked for confirmation, then failed | Fixed: `no_editor` before the place is judged. No test of its own: it needs the running host |
| P2 11 | `a:12` at line 7 opens `a` in VS Code | Fixed: refused for editors that read `file:line`, and the panel opens. `a_known_editor_is_given_the_line_and_the_column` |
| P2 12 | Closing a window stranded its files | Fixed: handed to another window, and a window answers only for its own. `a_closed_window_leaves_its_files_to_another_and_a_window_answers_for_its_own` |
| P2 13 | A late read could bring a dismissed file back | Fixed. `a_slow_read_does_not_bring_back_a_file_that_was_put_away` |
| P2 14 | Control characters in a link's name, and direction characters in warnings | Fixed: both names are checked, and the sentences are drawn as literals |
| P2 15 | The Dock and login switches could disagree with macOS | Fixed: applied and stored are two answers, and the rows read again when the window is come back to |
| P2 16 | The search missed plain labelled fields and could land on a hidden row | Fixed: any `<label>` around a field is a row, and one put away inside the page is not. `a_field_with_only_a_label_is_found_and_a_row_put_away_inside_the_page_is_not` |
| P3 | `text: branch: x`, then Text off, leaves a Branch limit | Left. The `file://` half is fixed |
| P3 | Short Text searches claimed no match | Fixed |
| P3 | An editor that fails after 1.5 seconds says nothing | Left: watching longer would hold the press |
| P3 | Two promises in the documents were too broad | Fixed |
