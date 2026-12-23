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
- A claimed lane with an uncleaned record cannot be picked, and no verdict that closes the arena, a
  Send back to a live agent included, is recorded while an unpicked lane has one.

## T028: evidence for a criterion

Computed on every read and stored nowhere, so a rewritten criterion or a pruned Block cannot leave
a stale claim. A criterion that names a test is looked up in the output of the lane's own newest
Blocks: only a recognised runner's own result line for that test counts, in a line that runs that
runner and nothing else that prints. Newest wins; a failure in a Block beats a pass in it, and a
newer run whose output was cut hides an older pass. Four answers: seen to pass, seen to
fail, not seen, names no test. None is called met and none is counted.

## T033 to T035: the judge

- **Claude Code only.** It is the one runtime whose tool calls Tervin can refuse before they run.
  Any other profile is refused with the sentence naming what to use instead.
- **No tools at all**, which is stricter than the spec's "read tool only": a diff could tell a
  reader to open a file nobody attached. Held twice (`--tools ""` with
  `--strict-mcp-config`, so none is offered, and the hook, which refuses any call, an MCP one too), plus the Plan level, which makes the launch refuse a Claude Code whose hook
  cannot fail closed. It starts in an empty directory of Tervin's, so no project file is loaded.
- **The profile gives its account, its settings and its model, and not its extra arguments**, which can
  resume a session, add a prompt or name a server.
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

One independent review, 2026-12-23, of the finished diff (`codex exec --sandbox read-only`,
gpt-6.3-astra, high). It answered no-go with sixteen findings. Each was checked against the code.

| # | Finding | Answer |
| --- | --- | --- |
| 1 (P1) | A Running or Stopped container lane with a record can be picked | Not changed. That is the normal state of a lane whose agent is alive, and a pick releases nothing: the lane becomes the Task's own work, whose verdict stops it and refuses while its container is unconfirmed. Only a Claimed lane can still turn out to have failed |
| 2 (P1) | An Approve on an open pull request returns before the check on the other lanes | Not changed. It records a commit and closes, stops and releases nothing; `finish_merged` runs the check before the arena closes. The plan's sentence claimed more and is corrected |
| 3 (P1) | A Task moved to Review before its first lane started keeps its old tier, so a project's check could run a container's work on this machine | Fixed: the tier is written whatever column the Task is in |
| 4 (P1) | A first `codex exec` turn that fails after its container started forgets it, so a Stop says it is gone | Fixed in the adapter. It was there before for a single container Task's handoff |
| 5 (P1) | `cargo --version; cat saved.log` reads as a run | Fixed: a line with any other command that prints is not read |
| 6 (P1) | What a test printed can be read as a result | Fixed for each runner's captured output and for the flags that show it. A test that writes past its runner's capture can still forge a line, said in the code |
| 7 (P1) | A model endpoint saved under `claude-code` would be the judge | Fixed: the registered adapter is asked, not the id alone |
| 8 (P1) | A profile's extra arguments can add context the sheet does not show | Fixed: a judge is started without them |
| 9 (P2) | A judge's Thread takes more prompts | Fixed: a prompt, a handoff and a change of mode are refused |
| 10 (P2) | A newer failure without a summary Tervin reads, or in a cut log, leaves an older pass drawn | Fixed: every run is read, and a cut one hides what is older |
| 11 (P2) | A cleaned mark outlives a closed arena whose lane still says running | Fixed |
| 12 (P2) | The reaper removes the record before the checkout, so a quit between leaves a checkout nothing retries | Not changed: the order is spec 008's for every container launch. Reported |
| 13 (P2) | One judge at a time, and a verdict's stop, hold in one window only | Not changed. Said in the code, on the interface and in ARCHITECTURE.md. The cost is a second paid opinion or a lost one, and never a changed pick or verdict |
| 14 (P2) | A sheet from before a change of Task can be drawn again | Fixed |
| 15 (P2) | A new commit with the same diff does not make the sheet stale | Fixed: the commits are kept with the sheet, drawn on it and compared |
| 16 (P3) | Wording: "committed nothing", a trimmed answer, "it is in its Thread", an unseen process said not to have started, checks after a pick in a container | Fixed |

It found the schema step, the separation of an opinion from picks and verdicts, the hold on ordinary
tool calls and the framing of a diff sound.
