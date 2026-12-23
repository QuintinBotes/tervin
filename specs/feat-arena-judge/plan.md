# Issue #850: evidence, a judge, and container lanes for an arena

Spec 031 T028, T033 to T035 and T050. Protected surfaces touched: IPC (two commands, two fields),
the launch path (a judge's launch, lanes in a container), the board schema (step 24, one new table).

## T050: lanes in containers

`ArenaDraft.isolation` goes to every lane's own launch preview, which already refuses what cannot
run (no image, Claude Code). One tier for all lanes. The rest is keeping A1's rules per lane:

- `launch_lanes` treats `container_unconfirmed` as it treats an unseen process: the lane stays
  claimed and the Task is not given back. `launch_prepared` already hands the record to the reaper.
- The reaper ends a failed lane on the arena's row **before** it removes the record, and never
  touches the Task's own claim. A mark is cleared once the lane is no longer claimed.
- A lane with an uncleaned record cannot be picked, and no verdict, a Send back to a live agent
  included, is recorded while an unpicked lane has one.

## T028: evidence for a criterion

Computed on every read and stored nowhere, so a rewritten criterion or a pruned Block cannot leave
a stale claim. A criterion that names a test is looked up in the output of the lane's own newest
Blocks: only a recognised runner's own result line for that test counts, in a command that runs that
runner. Newest wins; a failure in a Block beats a pass in it. Four answers: seen to pass, seen to
fail, not seen, names no test. None is called met and none is counted.

## T033 to T035: the judge

- **Claude Code only.** It is the one runtime whose tool calls Tervin can refuse before they run.
  Any other profile is refused with the sentence naming what to use instead.
- **No tools at all**, which is stricter than the spec's "read tool only": a diff could tell a
  reader to open a file nobody attached. Held twice (`--tools ""` with
  `--strict-mcp-config`, so none is offered, and the hook, which refuses any call, an MCP one too), plus the Plan level, which makes the launch refuse a Claude Code whose hook
  cannot fail closed. It starts in an empty directory of Tervin's, so no project file is loaded.
- **What it is sent** is composed by the host and shown whole on the sheet: the Task, its criteria
  and each lane's committed diff. Run consumes that ticket. Every diff line is prefixed, so no line
  can pass for the prompt's own, and `@` is replaced, so Claude Code attaches no file. Over 256 KiB
  it is refused, not cut.
- **What it says** is stored as it came, once, in `arena_opinions` (step 24), with its profile,
  model and the commits it was shown. Nothing parses it. A verdict and a pick never read it.
- One judge per Task at a time. A verdict stops it and does not wait on it.

Step 24 only creates a table. #857's step 23 was merged into this branch before this was finished, so
no build of it stamps 24 without 23.

## Review

To be filled in after the one independent review.
