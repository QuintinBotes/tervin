# Codex review of slice 2's built diff (gpt-6.3-astra, high, 2027-01-01)

One review, of `origin/switches-1070...14c4a9095`, read only. Verdict: **NO-GO**. What was done with each finding:

| # | Finding | Done |
|---|---|---|
| P1 1 | A launch whose gate could not be made went on with none | Fixed: it starts nothing. `a_launch_whose_gate_could_not_be_made_starts_nothing` |
| P1 2 | Any hook counted as proof that the file was read at the start | Fixed: only `SessionStart`. `every_event_that_called_in_is_marked_fired_and_no_other` |
| P1 3 | The prompt is sent before the hook is heard, so ending the session races its first action | **Open, and older than this change.** A model's answer comes a network round trip after `init`, and the session is ended on `init`. What Claude Code does by itself before that, such as a command written into a slash command, is not held. Holding the prompt needs a live run that shows `SessionStart` comes before a first prompt; if it does not, every launch would hang |
| P2 4 | An ACP agent in a container lost its servers | Fixed: it keeps them and the Thread says so. No test: it needs a container |
| P2 5 | An entry in an untrusted repository's `skills.config` that turns a skill off is carried over | Kept. Tervin cannot tell whether Codex trusts the file, so it takes only entries that turn something off |
| P2 6 | A made-up transport beside a server the profile's arguments define | Fixed. `a_server_the_profiles_arguments_define_is_left_out_as_it_is` |
| P2 7 | Codex's list was read without the profile's own settings | Fixed. `a_list_is_asked_with_what_the_profile_sets_and_nothing_else_of_it` |
| P2 8 | The judge could take the switches of a project opened meanwhile | Fixed: it takes those of the sheet's project. No test: it is a race between two awaits |
| P2 9 | Clarify told Codex to read a skill that is off | Fixed. `a_prompt_attaches_no_file_and_names_the_skill_only_where_the_agent_reads_it` |
| P2 10 | "Last start" could be an earlier one | Fixed: forgotten as the next start begins. `what_the_last_start_had_is_forgotten_as_the_next_begins`. Two starts at once: the one that reports last is shown |
| P2 11 | Another window kept the old switches | Fixed. `draws_what_another_window_switched` |
| P2 12 | The test closed the agent itself before it looked | Fixed: it looks first |
| P3 13 | A list of twins only reads as no start | Left |
| P3 14 | A server an organisation's policy blocks is not told from one a switch left out | Left: the whole line is hidden where a launch names servers |
| P3 15 | The test that counts the launch constructors does not show what each passes | Left |

The suites also showed what the review did not: stand-ins for Claude Code that never ran `SessionStart` were ended, as
they should be. They run it now.
