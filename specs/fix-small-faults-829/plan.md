# Three small faults of #829

Protected because the second changes when an approved merge is refused, and the third adds a field to
what `run_trace`, `run_trace_markdown` and `run_trace_statement` answer and gives a sidecar's Run an id
that is minted earlier. No schema step, no new command, no change to the rules, the seal or a shell hook.

## 1. 026: a result written just before the agent exits

The reaper announced the exit while the reader still had the result to read. It now waits for the
reader to reach the end of the output, for at most the two seconds stderr is given, and announces the
end after it. What a helper writes later is read and is not a second end. `reaped` is still published first, so a caller that waits for the process waits no longer.

## 2. 020 T016: a review that ends between the queue's last check and the merge

- **What was missed.** `land` asked `review_voice_run::standing`, and then opened the board's
  transaction in which git moves the target. A blocking finding kept between the two was not seen.
- **What changes.** `Store::land_merge` hands its callback the Task's findings, read inside that
  transaction, and the callback asks the blocking half of `standing` again before it touches git. The
  transaction is the board's one writer, so no finding can be kept, or dropped, from that read until
  the merge is recorded. Nothing slow is added under it: git's fast-forward was in it already.
- **It can only be stricter.** Everything asked before is still asked. Findings that cannot be read stop
  nothing, as before, and the words say so.
- **The commit that lands counts too.** A review started while the checks run reads the squash, which is
  neither the approved commit nor its rebase. That commit joins the ones the approval is of.
- **What is left.** A review whose process has ended, and whose findings Tervin has not yet written to
  the board: its Ledger row and the reading of its report come first. One in that moment, like one still
  running, is not waited for, and its findings are kept on a Task that has merged.

## 3. 041 T019: a sidecar's finding on its hunk, and named by its Run

- **On the hunk.** Nothing drew any reviewer's finding on a hunk: From reviewers lists them. `DiffView`
  already has a place under each hunk's `@@` line, used by Proofmesh's deletions, and every finding
  whose kept hunk is the one drawn is now written there too, with its state. It has no control there; a
  person judges it in From reviewers.
- **By its Run.** A sidecar's Run is sealed when its process ends, and a sealed row has no field for a
  finding. As a merge's and a refusal's Run do, the two are joined by the id: a launch mints its Run's id
  as it starts, a finding is kept under it, and the Run is sealed under it. A Run's trace reads the
  findings of that id *and* of that sidecar's name, since other reviewers choose their own run ids and
  none may take a sidecar's name. They are outside the seal, which the trace says, and the dropped ones
  are listed as dropped.
- A finding kept before this has the old id and is named by no Run.
