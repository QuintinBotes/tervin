# Review round 1 (Codex, read-only, 2026-12-27)

Of `76e944d7..c359d37c`. One round, as the brief allows; the fixes were not reviewed again. The reviewer ran
no suite and had no fish or PowerShell. "Test" names what fails without the fix.

## P1

1. **An answer can become several words** (`${{x}}`). Fixed: an answer is a whole word or joined to plain text, else the
   command is refused; `((` and `[[` are refused too. Test: `an_answer_is_a_whole_word_or_joined_to_plain_text_only`.
2. **PowerShell takes curly quotes for quotes.** Fixed: refused in an answer and in a command that asks. Test:
   `an_answer_with_no_spelling_every_shell_shares_is_refused`. Not tested in a real fish or PowerShell: neither is
   on this machine.
3. **The review says a command drawn with `U+XXXX` is not run, and it was.** Fixed: `starts` is the one answer for the count, the
   label and the start. Test: `a_command_with_a_character_drawn_as_an_escape_is_counted_out_and_offered`.
4. **A key can arrive between the check for an empty prompt and the write.** **Narrowed, not closed**: a key typed or broadcast at
   the prompt now takes it, before its echo, for a `.command` file as well. Input the host writes itself (`ctl send-text`)
   in that moment is not seen; closing that needs the check under the host's write lock. SECURITY.md says so. Test:
   `a_key_whose_echo_has_not_come_back_is_enough_to_call_the_prompt_taken`.
5. **A committed template goes on after Back or a change of project.** Fixed: watched until the panes open; the worktree stays and
   is named. The panel of a saved template does the same. Tests: `a_committed_template_opens_nothing_when_the_project_changed_while_the_worktree_was_made`,
   `a_panel_closed_while_the_worktree_was_being_made_opens_nothing_in_it`.
6. **The worktree can start from another commit than the one shown.** Fixed: the commit is shown, checked and used. Test:
   `a_worktree_starts_from_the_commit_that_was_shown_or_is_not_made`.
7. **A folder can lead elsewhere in the new commit.** Fixed: the panes open and the commands are only offered. Test:
   `a_committed_template_runs_nothing_where_the_worktree_is_not_what_was_read`.
8. **A later window can move the folders to another project.** Fixed: folders are said in full before a window is asked
   for. Test: `a_template_that_only_asks_says_every_folder_in_full_so_no_later_window_can_move_one`.
9. **A layout with only `window: 1` opens here while the review says elsewhere, and a window left with no pane opens empty.** Fixed. Test:
   `the_lowest_window_is_the_one_it_is_opened_from_and_one_left_with_no_pane_is_not_opened`.
10. **An old session under a reused label can win over the opening.** Fixed: the opening is taken first, and one that
    could not be read is said. Tests: `a_window_made_for_a_layout_opens_that_and_not_an_older_session_under_its_label`,
    `an_opening_that_could_not_be_read_is_said_and_not_taken_for_none`.

## P2

- **Save before the questions are found; a place typed again is not asked about.** Fixed: found again at Save. Test:
  `a_place_is_asked_about_by_its_name_unless_somebody_said_otherwise`.
- **A layout the reader refuses can be saved, and a ninth window folds into the first.** Fixed: refused with the reason. Test:
  `a_layout_the_reader_would_refuse_is_not_saved`.
- **The tab in front in another window is lost.** Fixed. Test: `saving_every_window_numbers_their_tabs_...`.
- **What is typed while other windows answer is lost.** Fixed: merged into the form as it is then, and asked again at Save. Test:
  `what_is_typed_while_the_other_windows_answer_is_kept_and_their_panes_are_listed`.
- **Commands on another machine are counted as run.** Fixed by `starts`, as P1 3.
- **A shell that did not start is waited for without end.** Fixed. Test:
  `a_command_whose_shell_did_not_start_says_so_and_is_not_waited_for`.
- **Escape does not close the panel.** Fixed. Test: its row in `app.escape.dom.test.tsx`.
- **"Where you are working" cannot be chosen over a profile's folder.** Fixed: `default` is a value of its own. Test:
  `where_you_are_working_is_a_choice_of_its_own_and_not_the_default`.
- **`tervin ctl open-tab` with no directory starts elsewhere than before.** Fixed: the order is as it was. Test:
  `a_tab_a_script_asks_for_starts_in_the_project_as_it_did_and_not_beside_the_person`.
- **The tab in front is saved wrong beside a tmux tab** (`session.ts`, there before this change). Left as it is and reported.

## P3

- **The `+` button names New tab's key.** Fixed.
- **Connections says Return is always yours.** Fixed.
