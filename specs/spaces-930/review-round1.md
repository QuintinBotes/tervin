# Review of the built change, round 1 (#930)

One read-only Codex review (gpt-6.3-astra, high) of the diff against `batch-3` on 2026-12-28. Verdict: request
changes. It ran no tests. Every finding was read against the code; tests are in `ui/src/app.spaces.dom.test.tsx`
unless named.

| # | Finding | Answer |
|---|---|---|
| 1 | P1. ⇧⌘W with the keyboard in a floating pane closes that pane and not the selected tab | Fixed: `close_tab_with_the_keyboard_in_a_floating_pane_closes_the_tab_under_it_and_not_that_pane` |
| 2 | P1. A pane covered whole by a floating one can take keystrokes | Fixed: the floating one is not drawn meanwhile. `a_floating_pane_that_would_cover_the_pane_with_the_keyboard_is_not_drawn_until_it_has_it_again` |
| 3 | P1. A layout or a damaged file puts one dock over another | Fixed: the second opens as a tab. `a_second_dock_at_a_side_opens_as_a_tab_so_neither_is_drawn_over_the_other` in `lib/spaces.test.ts` |
| 4 | P2. Redo moves a dock to the wrong space, or the history is dropped, where the first space was made between | Fixed: `undo_and_redo_of_a_dock_stay_in_the_space_it_was_in_when_that_had_no_name_yet` |
| 5 | P2. Undoing the close of the only tab leaves its dock a tab | Fixed: `undoing_the_close_of_the_only_tab_docks_what_was_docked_beside_it_again` |
| 6 | P2. A floating pane under another is taken as seen | Fixed, and a second one no longer opens exactly on the first: `a_second_floating_pane_stands_clear_of_the_first_and_one_it_covers_still_counts_as_waiting` |
| 7 | P2. Two password questions share one sentence | Fixed: `two_panes_are_never_placed_by_one_sentence` |
| 8 | P2. Renaming a space leaves the keyboard nowhere | Fixed as the rename of a tab does it: `renaming_a_space_gives_the_keyboard_back_to_its_name` |
| 9 | P2. A group collapses in every space | Fixed: `a_group_is_its_spaces_own_also_from_outside` |
| 10 | P2. Settings says a kept terminal in a space is not in the window | Fixed: the row says where it is. `a_kept_terminal_in_a_space_is_said_to_be_there` in `settings.supervisor.dom.test.tsx` |
| 11 | P2. Undoing a move to a space loses the order | Fixed: `undoing_a_move_to_a_space_puts_the_tab_back_between_its_neighbours` |
| 12 | P2. A new tmux tab can change the space on screen | Fixed: `a_window_tmux_opens_stands_in_the_space_of_the_tab_of_its_session_the_person_is_in` in `lib/spaces.test.ts` |
| 13 | P3. A docked tab moved to a space loses its name and is mounted again | Fixed: `a_docked_tab_moved_to_a_space_keeps_its_name_and_its_place_in_the_document` |
| 14 | P3. The first space forgets the tab under a floating pane | Fixed: `a_space_made_with_the_keyboard_in_a_floating_pane_remembers_the_tab_under_it` |
| 15 | P2, there before. A zoom hides a sibling's password question | Not changed. `visiblePanes` says it is on purpose and why |
| 16 | P2, there before. A saved session with a tmux tab in it restores the wrong tab in front | Fixed, since it could now be the wrong space: `the_tab_in_front_is_counted_without_a_tab_that_is_left_out` in `lib/session.test.ts` |
| 17 | P3, there before. Listeners can overlap for a moment as a pane moves | Not changed |
