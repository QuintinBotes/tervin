# Review: Muse 1.5.5, and the approval's stages

**Protected surfaces touched**: the approval request in `rules-engine` (one new field, `stages`) and
the arbiter in `tervin-app` that fills it. No IPC command, no schema, no seal, no hook.

**Plan**, written before the change:

- `ApprovalRequest.stages` is text for the person. The arbiter sets it for Muse only, when the
  request is held, after the rating. Nothing rates, matches a rule, offers a scope or keys a grant
  from it. A request stored before it reads as one with none.
- A resumed Muse session is handed over only once Muse says its approval mode is `promptUnmatched`.
- Muse stays out of the registry: no profile has been seen to gate.

## Verdict


**NO-GO on the diff as it was built**, 2026-12-26, one round, Codex (`gpt-6.3-astra`, high effort,
read-only). There was no second round, so nobody but the builder has read the fixes below.

| Finding | Origin | What was done |
|---|---|---|
| P1.1 A refusal of an unrelated request certified the profile | here | Fixed. `refusal_of` reads the host's record by approval id for the one command: `a_refusal_of_another_request_never_certifies_the_profile` |
| P1.2 A start that named no mode was handed over, and a later change of mode was only recorded | before | Fixed. The mode is set and confirmed on both paths, and a session moved out of it is ended: `a_start_that_names_no_mode_is_set_to_asking_before_it_is_handed_over`, `a_session_muse_moves_out_of_asking_is_ended_and_says_so` |
| P2.3 A request reissued before the mode was confirmed reached the arbiter | here | Fixed. It waits for the confirmation: `a_request_reissued_before_the_mode_is_refused_is_never_put_to_anyone` |
| P2.4 A deny or ask rule can match stage text where a shell subject has no command | before | Left. It can only make the answer stricter, and the subject is High and `HumanOnce` either way |
| P2.5 The stage list claimed more than Muse said | here | Fixed. Muse's word is repeated and not read, an incomplete stage is called that and no more, Muse's own position numbers it, and only a `shell` subject has stages |
| P2.6 One question's press engaged another prompt | here | Fixed: `starting_on_one_question_leaves_the_clock_of_another_running` |
| P2.7 After a remount a second answer can be sent while the first is open | before, reachable from here | Left on purpose. Muse settles one, Tervin credits that one, and the other press is told it was not taken: `a_second_press_before_the_settlement_leaves_the_first_answer_credited_to_the_person` |
| P2.8 "Sent" was said of an answer still held | here | Fixed. The card says "Picked", and that questions asked together are answered together |
| P2.9 A later prompt removed an open question | here | Fixed: `a_prompt_sent_while_a_question_is_open_does_not_end_the_question` |
| P2.10 The bounds of a multiple choice were ignored | before, exposed here | Fixed in the session, before anything is kept or sent: `an_answer_outside_the_questions_own_bounds_is_refused_and_nothing_is_kept`. The card does not name the bounds until a press is refused |
| P2.11 This machine's version was said of a host's or an image's program | here | Fixed: `the_version_found_here_is_not_said_of_an_image_or_a_host` |
| P2.12 The empty-catalogue tests drew a preview the host never sends | here | Fixed. The sentence is drawn beside the profile's own model, and the tests use that shape |
| P2.13 The trust probe took a failed read for an absence | here | Fixed: it fails when `skill/list` was refused. Not run |
| P2.14 `live-run.md` concluded more than its evidence | here | Fixed in the document and the two tests |
| P3 | both | The introduced ones are corrected. Left, from before: question ids joined with `/` are ambiguous if Muse ever sends one that holds a `/`, and spec US2.3's digest over the stages is not built |
