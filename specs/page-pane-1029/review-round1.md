# Review, round 1 (#1029, a page in a pane)

**Reviewed**: `c1561e37` and `b29d35bb` against their base, by Codex (`gpt-6.3-astra`, high effort, read only), 2026-12-28. **Verdict**: CHANGES NEEDED. It ran no test and opened no window. It found no wall of the preview weakened and no address told to an agent for an internet page opened as one. One round, by the owner's rule: the fixes below were not reviewed again.

Every fix is in the commit that adds this file.

| | Finding | What was done |
|---|---|---|
| P1 | A page told to be there and behind with its lines is not on macOS's list, so a question is drawn and the page then comes up over it | **Fixed**: `Away` carries a mark the page answers once all before it is done, and only then does the look count. A place asked before the question is refused by its turn. `a_page_that_is_still_to_come_is_ended_before_a_question_is_asked` |
| P1 | The sheet was drawn after two seconds or when the host failed, and the host said yes without having seen it | **Fixed**: `pages_away` fails where it did not see it, and the window asks again and draws nothing. `asks_the_host_again_and_draws_no_sheet_until_the_page_was_seen_to_go` |
| P1 | A paste that asks first was not held back, and a server's form let the page be put back while it waited | **Fixed**: six questions wait, and none lets a page be placed meanwhile. `puts_no_page_back_while_a_question_that_the_store_does_not_know_of_waits`. Other dialogs, menus and notices are not waited for: stated in SECURITY.md |
| P1 | Another workspace window's page can lie over this one's question; with a page holding the keyboard every window counted as in front | **Fixed** in part: a question takes every window's pages away, and only the main window counts. A question in a window with no page of its own does not wait for the answer: stated in SECURITY.md. `a_question_takes_another_windows_page_away_and_refuses_a_place_asked_before_it` |
| P1 | A page behind with its lines takes the keyboard after the person has gone to a terminal, and a late report brings back a tab that was left | **Fixed**: the asking runs out after 250 ms, and a tab out of sight does not come forward. `is_not_taken_by_a_page_in_a_tab_that_has_been_left`. That it runs out has no test of its own: the screen was locked, so no page could be given the keyboard |
| P1 | `http:///alice@localhost` kept the user name, and an internet address typed as a local page was written down though it was refused | **Fixed**: the address is parsed and not matched, and one that is not on this machine is kept nowhere. `keeps_nothing_of_an_address_that_a_local_page_may_not_open` |
| P1 | A move to another window that fails ended the page | **Fixed**: the page stays the first window's until that lets the pane go. `a_page_goes_with_its_pane_and_stays_where_it_was_until_that_lets_it_go` |
| P1 | The library's own tests did not compile | **Fixed**: the message kinds are in the two exhaustive lists and in their samples |
| P2 | An internet page ended after ten seconds in which nothing was said to it | **Fixed**. `an_internet_page_in_a_pane_answers_no_read_and_no_act` waits eleven |
| P2 | A pane or window closed while its page was opening left the page's process behind | **Fixed**: the window closes it when the opening ends, and the host does where the window has gone. `closes_a_page_whose_pane_went_while_it_was_opening`. The closed window has no test |
| P2 | The end of one page took the next page of the same pane with it | **Fixed**: each opening has a number. `a_page_that_ends_takes_nothing_of_the_next_one_in_its_pane` |
| P2 | A page that hears nothing outlives Tervin | **Fixed** for a quit. `a_page_that_hears_nothing_does_not_outlive_tervin`. Not where Tervin itself is killed: stated |
| P2 | Two pages that changed places kept each other's address in the bar | **Fixed**. `says_its_own_address_after_two_of_them_changed_places` |
| P2 | `ctl close-pane` on the pane beside it tried a page again that had not opened | **Fixed**. `is_not_tried_again_because_the_pane_beside_it_was_closed` |
| P2 | Closing a page loses what was typed in it, and reopening asks for an internet address | Left, as a preview's window does. The plan said otherwise and is corrected |
| P2, older | A session restored late replaces a terminal that was opened meanwhile, and ends its shell | Left: older than this, and handed on |
| P2, older | A move to a new window that fails closes that window without asking about unsaved text in a file opened there meanwhile | Left: older than this, and handed on |
| P3 | A floating page was never shown: the corner it is resized by lay over it | **Fixed** by keeping clear of the corner. No test: jsdom lays nothing out |
| P3 | ⌘W did nothing in a page alone in its tab | **Fixed**. `comes_back_on_command_l_and_command_w_closes_the_pane` |

Found here and not by the review: macOS animates a panel as it goes, and with the screen locked it never left the list, so every page asked to go was ended. The panel has no animation now.
