# failed-run-950: a Claude Code command that ran and failed is not a refused one (#950)

No real Claude Code was started. The shapes are those of #948 (`specs/codex-start-948/plan.md`, 2.1.355) and of the
recorded refusals in `crates/agent-runtime/tests/fixtures/claude-stream`. In the transcripts on the machine this was
built on, all 325 errors that begin `Exit code` have a number from 1 to 255 alone on that line.

## The rule

One function, `normalize::ran`, for a launched Thread and for a transcript. A shell call ran where the host does not
mark it as not run and its result is a success, has output streams, or is an error whose first line is `Exit code N`
and nothing else, with N from 1 to 255. Anything else is not said to have run: that the call was allowed proves nothing.

`not_run`, the transcript's own `ran` and the special case for a call with no answer are gone. A launched Thread's
result now says a start only on that evidence, so an unmarked refusal by the person's own hook no longer does.

## The status

`exit_code_reported` means the runtime stated the number, `exit_observed` that Tervin waited on the process. Claude
states N, so the first is true with N and the second stays false, in both readers (`normalize::exit_of`). A success, and
an error without the words, keep the derived code and show no number. An interrupted call keeps 130, derived.
A Block and a handoff then give the number, and 129 to 192 reads as interrupted, as for every other runtime.

## Consumers

`agent_blocks.rs`, `ledger.rs`, checkpoints and the handoff packet are unchanged. They read `refused` and
`exit_code_reported`, which are now right for this command: it has a Run and a checkpoint.

## In the same record

- A command that ran and failed with "Permission denied" in its output is not also a refusal by the runtime.
- Tervin's hook tells the normalizer what it refused and why, as `can_use_tool` does, so the call's result is not read
  as a second refusal, by the runtime. Where the result does not carry Tervin's reason, something else answered, and its
  refusal is still said.

## Less than one could want

- A call already said to have started (the second after the hook let it go on, #945) and then refused keeps its start.
- An error with neither streams nor a status has its tool row only, or a completion marked refused where it was
  already said to have started. A Claude Code that states no status would lose its failed commands so.
- An unmarked refusal whose first line is exactly `Exit code N` would be read as a run. The recorded versions mark theirs.
- Records already written are not changed.

## The review

`review-round1.md`, one round. What was done about each finding:

- P1, a refusal's words over evidence that the command ran: fixed. Streams count whatever the text is.
- P1, an unmarked refusal read as a failed run: fixed for the input given; the whole first line has to be the status.
- P2, a hook refusal hides somebody else's before the call's result: fixed, kept apart until that result.
- P2, a hook refusal drops the report the permission prompt waits for: fixed, kept apart. These and the first P1 are in
  `a_hook_refusal_is_settled_by_the_calls_own_result_and_hides_nobody_elses`.
- P2, the refusal of another tool suppressed: fixed, `a_refused_edit_is_a_refusal_whatever_shape_its_result_has`.
- P2, `exit 137` reads as interrupted: not changed. It is how Tervin reads that number from a pane, Codex and ACP too.
- P2, a call refused after its start was said is under "Commands run" in a handoff: not changed, it was so before.
- P3, the Ledger's status and who refused were not asserted: added, and the stand-in now lists what was refused in its
  `result` line, as Claude Code does.
