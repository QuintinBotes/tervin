# Review round 1: explain the options, offer the alias, Describe (#1008)

One Codex review (`gpt-6.3-astra`, read-only), of `origin/batch-4...HEAD` at `58bd6075`. Verdict: **NO-GO**, two P1, eight P2,
one P3. There is no second review: the fixes below are checked by their tests and not by the reviewer.

| # | Finding | What was done | Held by |
|---|---|---|---|
| P1-1 | A binding of the person's on the expand key in `visual`, or one made after the prompt was drawn, runs or erases the line | **Narrowed.** The key is looked for in every keymap zsh has, and any other binding turns the offer off. One made between the prompt and the press is not seen; the two older keys have the same limit, and SECURITY.md says it | `an_expand_key_the_person_has_bound_offers_nothing_and_costs_no_other_key` |
| P1-2 | Describe types into `read -sk` and `less -X` (there before, not fixed by the first version) | Fixed. It types only at a prompt the pane's shell said it is at. A pane with no integration has Copy only | `types_nothing_into_a_program_that_shows_neither…`, `is_at_its_prompt_only_until_a_command_runs` |
| P2-3 | The parser gives an option another word's meaning (four cases) | Fixed. A value's name in a column of its own, `...`, `-v:` and a value in small letters are not guessed at, and a line that cannot be read leaves its flags unsettled | `a_value_the_help_writes_another_way_is_not_taken_for_an_option`, `what_one_value_does_is_not_said_of_another` |
| P2-4 | A flag at the start of a wrapped line becomes an entry | Fixed. A line that begins where the descriptions stand goes on with one | `a_flag_at_the_start_of_a_wrapped_line_is_not_an_entry` |
| P2-5 | With the cursor inside the word, another alias is shown than is put in | Fixed. Not offered there, and the press compares what was shown | `is_not_offered_with_the_cursor_inside_the_word` |
| P2-6 | `echo='echo>&1 PREFIX'` is offered and runs differently | Fixed. The name is looked for between all of the shell's characters, and a blank at the end of a nested alias counts | `is_not_offered_where_the_typed_line_would_not_run_the_same` |
| P2-7 | An alias a line-editor widget changes after the prompt is shown as it was, and the press fails without a word | **Narrowed.** The old text can still be shown until the press; the line stays, the shell says the new alias, and a notice says nothing was changed | `the_expand_key_says_an_alias_that_changed_since_the_prompt_and_leaves_the_line`, `says_so_where_the_shell_has_another_alias_by_then` |
| P2-8 | A binding on the new key disables the two older ones | Fixed. Each stands on its own; the older keys' report is as it was before #1008 | the P1-1 test |
| P2-9 | One ⌘E can run the same `--help` twice | Fixed | `asks_once_whichever_answer_comes_first` |
| P2-10 | A function made in the pane gets the help of a program of that name | **Narrowed.** zsh now names its functions, and theirs get no help. Other shells do not say, and there the strip says that it cannot know | `says_nothing_of_a_function_the_pane_has_and_says_when_it_cannot_know` |
| P3-11 | `readonly __tervin_table` in a startup file stops the hook | Left. The hook's other `__tervin_` variables behave the same | none |

All of it is in the commit that adds this record.
