# Review round 1

One read-only Codex review (`gpt-6.3-astra`) of `d7773235..8d2b7515`. Its verdict was **NO-GO**. It was a
reading of the source: it ran no test. Every finding and what was done with it is below. There was no second
round, so nobody but the author has read the fixes.

"Fixed" with a test's name means that test holds it. The tests were written with the fixes, and were not run
against the reviewed commit.

## P1

| Finding | Answer |
|---|---|
| 1. An approved Stop interrupts whatever turn runs by then | Fixed. A proposal keeps the session and the last prompt sent to it, and a Thread in no turn is refused. `a_stop_reaches_only_the_turn_it_was_proposed_for`. A turn an agent starts by itself, with no prompt between, is not told apart from the one before it. |
| 2. Stop is not checked again after its audit row | Fixed: the grant, external control and the turn are asked again after the row, and the turn once more as the interrupt is handed over. `a_stop_is_judged_again_after_its_record_and_a_late_one_is_not_called_undone`. |
| 3. A proposal belongs to a Thread, not to a grant | Fixed. Each grant has a number that its proposals carry. A timer ends one that no longer stands, so it does not come back with the access mode. `a_grant_that_no_longer_stands_ends_and_does_not_come_back_with_the_access_mode`. |
| 4. A message sent as a queued prompt goes out costs the person that prompt | Fixed in one window: Send waits while a prompt of the person's is queued for that Thread. Not closed across two windows, which each keep a queue of their own. The queue drops a prompt it could not send, as it did before this branch. |
| 5. A proposal goes ahead when the approval itself could not be recorded | Fixed. The two proposals join `browser-act` in what is refused unrecorded. |

## P2

| Finding | Answer |
|---|---|
| 6. A failed send can go past both limits | Fixed. A message keeps its place while it is sent. `one_that_is_being_sent_keeps_its_place_and_goes_once`. |
| 7. A failed send may have arrived | Fixed. Unless the runtime says that nothing was sent, the message says the agent may have it. `a_failed_send_is_called_unsent_only_where_the_runtime_said_so`. |
| 8. Two windows, two assistants | Fixed. Every window is told, Stop names the Thread it was drawn for, and two starts take turns. `two_windows_make_one_assistant_and_never_of_an_agent_not_known_to_run_commands`, `a_choice_made_in_another_window_is_drawn_here`. |
| 9. A split goes beside a pane that has moved | Fixed for the approval. After that the window opens it as it opens every `split-pane`, which was not changed. |
| 10. A Stop that is late is reported as not sent | Fixed. It says the agent has not said that it stopped, and still may. The test of 2 holds it. |
| 11. A message arrives under the pointer | Fixed. A press within 0.6 seconds of the messages moving does nothing. |
| 12. A message for another project can be sent beside the wrong message box | Fixed. It is named and can only be discarded there. |
| 13. Only the newest question is listed | Fixed. Each open question since the last prompt is, by its own id. A form an MCP server asks for is not listed, and `capabilities` says so. |
| 14. A model with no shell can be chosen | Fixed. It is refused with the reason, held by the test of 8. That another agent's shell can run the command is not checked. |
| 15. Reading the status can hold up the window | Fixed. |
| 16. A message past the limit writes four audit rows | Fixed: the limit is asked first. `a_message_past_the_limit_is_recorded_as_refused_and_never_as_allowed`. Two callers at the same moment can still do it. Send and Discard are the person's and write no audit row; what is sent is on the receiving Thread's timeline. |
| 17. Sending from a composer clears a draft typed meanwhile | Not changed: it was there before, in both composers, and a message does not go that way. Reported. |

## P3

| Finding | Answer |
|---|---|
| The documents leave out part of what is disclosed | Fixed. |
| The denial test sends the wrong field | Fixed. |
| The source test claims more than it reads | Its comment says what it reads. |
| Notices of a send are dropped, and Discard reads "Sending…" | Fixed. |
| The first prompt's condition, and `request-status` missing from it | Fixed, both. |
| A pane whose supervisor was lost is listed as running | Fixed. |
