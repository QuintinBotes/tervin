# Review, round 1

Codex (`gpt-6.3-astra`, high, read-only) read `b1c68bfc~1..46aa5439d` for design and correctness, once. It counted 7 P1, 5 P2
and 5 P3, found no way for an agent to reach the window, and held the file's format and the order of opening to be right.

| # | Finding | What was done | Test |
|---|---|---|---|
| 1 (P1) | A file changed while the window is open was written over | Each sealing first checks that the file is the one this window left | `a_changed_profile_file_is_refused_and_never_replaced_by_an_empty_one` |
| 2 (P1) | WebKit restarting while it is given what was kept could pass for a healthy store | Its process is noted before anything is given and compared after | None provokes that instant; the restart after opening is in `a_window_that_keeps_sign_ins_seals_on_command_q_and_never_an_empty_store_over_a_full_one` |
| 3 (P1) | A cookie macOS would not hand out was left out silently | That sealing fails, and the last one stands | None: no cookie was found that does it |
| 4 (P1) | A page that signs in without loading again was sealed only at close | Sealed each minute while open | None waits the minute |
| 5 (P1) | A last sealing that failed was not said | Tervin says it in every window | `what_could_not_be_kept_as_the_window_closed_is_said` |
| 6 (P1) | What Forget left behind, pressed in the window's bar, was not said at once | The same | `what_could_not_be_forgotten_or_kept_of_the_signed_in_window_is_said_at_once` |
| 7 (P1) | Forget took any file whose name began like the sealed one, and could name the wrong one | Only the file and Tervin's own cut-off writes go, and each that stays is named | `forgetting_deletes_the_key_and_the_file_and_names_what_is_left` |
| 8 (P2) | A profile unused for 30 days could be opened before the first look | Looked at before a window opens | `thirty_days_without_use_is_unused_and_a_day_is_not` |
| 9 (P2) | A question left open outlived Tervin, and held the lock | The window's process ends when Tervin has gone | `a_question_left_open_is_given_up_when_tervin_goes` |
| 10 (P2) | Settings said that no site has anything before it knew | "Not yet" is its own answer, and a failed one leaves nothing standing | `says_what_is_kept_and_names_the_sites_only_while_the_window_is_open` |
| 11 (P2) | A sealing took a refusal out of the title | The bar alone says how sealing went, and the title follows at the next page | None: no test reads the title |
| 12 (P2) | One press in the error sheet forgot everything, after a mistyped address too | Offered only where the reason names it, and asks once more | `keeping_sign_ins_is_offered_where_it_can_be_and_nothing_is_made_before_the_person_said_so` |
| 13 to 17 (P3) | Tests outside debug builds, narrower tests than their names, two sentences | The build conditions, the sentences and the 30-day test were put right. The rest stands | |

It could not tell whether Touch ID's question appears while the window's main thread waits. The question is now asked from a thread of
its own with the main loop turning. A real finger was not tried.

Not changed: a key deleted in Keychain Access while the window is open. What is sealed after that cannot be opened, as the person asked.
