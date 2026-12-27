# failed-run-950: a Claude Code command that ran and failed is not a refused one (#950)

No real Claude Code was started. The shapes are those of #948 (`specs/codex-start-948/plan.md`, 2.1.355) and of the
recorded refusals in `crates/agent-runtime/tests/fixtures/claude-stream`.

## The rule

One function, `normalize::ran`, for a launched Thread and for a transcript. A shell call ran where the host does not
mark it as not run and its result is a success, has output streams, or is an error whose text begins `Exit code N`
with a number that is not 0. Anything else is not said to have run: that the call was allowed proves nothing.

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
- An unmarked refusal whose own words begin `Exit code N` would be read as a run. The recorded versions mark theirs.
- Records already written are not changed.
