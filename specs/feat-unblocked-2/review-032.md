# Codex review of the Decided section (032 T027, T029)

One round, read-only, `gpt-6.3-astra` at high effort, on `bf646ad4`. 1 P1, 2 P2, 5 P3. No second round.

| Finding | Severity | Answer |
| --- | --- | --- |
| A file that could not be read is drawn as one that no longer asks the question | P1 | Fixed. `asked` is absent where the file was not read. Held for both kinds of Spec by `a_spec_lists_every_decision_on_record_and_says_when_its_question_was_reworded` and `a_feature_lists_an_answer_as_decided_only_once_its_file_holds_it`. |
| An archived Task takes its run's answers off its Spec | P2 | Fixed: the answers are read from archived Tasks too. Same first test. |
| An answer in the file that Tervin did not note as written goes when its marker does | P2 | Fixed: the bullet under Clarifications is the evidence. `an_answer_written_into_a_feature_by_hand_stays_decided_when_its_marker_goes`. |
| An answer that is both a Spec's and a Task's is drawn twice | P3 | Fixed. Nothing writes one today, so no test. |
| The question test passed with the answer drawn nowhere | P3 | Fixed: it now looks for the one answer. |
| `seen.md` said the owner accepted it, and two task lines were stale | P3 | Fixed. |
| `written_to_file` in a decided row reads the board's note alone | P3 | Left. Nothing draws it there. |
| A decided row names no source for a spec-kit answer, and an Orbit answer's option text is not drawn | P3 | Left. The panel is that one feature's, and the option's text is not in what the row draws. For the owner with the rest of decision 3. |
