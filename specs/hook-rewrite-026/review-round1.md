# Review round 1

One read-only Codex review (`gpt-6.3-astra`, high effort) of the built diff `9e8bdc07b..f9df9d1d8`,
2026-12-29. It ran no tests. Its verdict: **no-go**, "until rewrite provenance survives overlapping
calls, background transitions, audit failure and retention, and reaches every consumer making an
execution or gate claim".

## What changed because of it

Most findings had one cause: the first build put the rewrite in the command's place and looked up
elsewhere that it was one. Now the command stays the agent's, with words after it that say another
hook answered (`tervin_core::events::as_asked`), and the rewrite is only in the event, the audit
detail and the covered notes. No second review was run.

| # | Finding | Introduced | Resolution |
|---|---|---|---|
| 1 | P1: a later call's hook undoes a rewrite the prompt settled | yes | Fixed: a call put to the prompt takes no more hook answers. `the_input_the_prompt_was_asked_about_settles_a_call_another_hook_answered_on` |
| 2 | P1: a late rewrite that changes foreground to background breaks the pairing of start and end | yes | Fixed: the key a start was said with stays; a call sent to the background gets no end. `a_started_call_a_rewrite_sent_to_the_background_is_not_said_to_have_finished`. The other direction: the open command is found by its text |
| 3 | P1: an ambiguous rewrite still completes as the original command | no | Fixed: the completion, Block, Run and graph carry the words |
| 4 | P2: a prompt-only launch gives the rewrite a risk | yes | Fixed: the proposal is always the agent's own command |
| 5 | P2: a graph replay shows a later rewrite | yes | Fixed: the inspector respects the playhead. `a_call_another_hook_rewrote_is_not_drawn_as_the_command_that_was_asked_for` |
| 6 | P1: audit retention turns a rewritten Run into an allowed one | yes | Fixed: the gate is read off the command. `a_rewritten_call_with_no_audit_row_left_claims_no_gate` |
| 7 | P1: a failed audit write can fall out of the bounded list | yes | Fixed by the same |
| 8 | P1: the rewrite reaches outside command fields | yes | Fixed: it is in none of them. `a_call_another_hook_answered_on_is_never_recorded_as_the_one_a_gate_allowed` |
| 9 | P1: the rewrite is readable beside its covered note | partly | Fixed: the intent and the graph no longer hold it; the Thread's summaries and the trace's recorded JSON are now covered |
| 10 | P1: silent answers of overlapping calls, out of order, invent a hook | yes | Fixed: the call opened last is credited first. `a_stream_whose_only_hook_is_tervins_carries_neither_sentence` |
| 11 | P1: SCF is told such a call was gated | no | Fixed. `a_call_another_hook_answered_on_is_not_reported_as_gated` |
| 12 | P1: criterion evidence trusts the command | no | Fixed. `a_run_another_hook_replaced_is_no_evidence_and_no_older_pass_stands_for_it` |
| 13 | P1: a missing Run defeats the finding check | yes | Fixed: the match is on the command, which carries the words |
| 14 | P2: command history counts such a command | no | Fixed: left out |

No findings on the seal, the rules policy, the schema, or Part 2.
