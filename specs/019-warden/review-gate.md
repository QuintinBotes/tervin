# Review gate: spec 019 (Warden), 2026-12-17

The protected changes this branch makes, written before the one review of the built diff
(owner's rule of 2026-12-10). The review's findings and what was done follow below.

## What changes on the IPC surface

1. **`run_trace`'s `Trace` gains `warden: Option<PipelineTrace>`** (FR-002, T018, T019).
   - Present only when the Block the Run names ran the pipeline (below); absent for every other
     Run, so no other trace changes.
   - Reads exactly one file, `<Block.cwd>/artifacts/warden/run.json` (the plan said `Block.project`, which a pane records as the folder's name only; review finding 1), and only for a command that is `node scripts/warden.mjs ...` or `node ./scripts/warden.mjs ...`. Not read when the
     command passes `--artifacts-dir` (the file would be elsewhere; the trace says it was not
     found rather than parsing a command line), when the path or any directory between the
     project and the file is a symbolic link, when it is not a regular file, or when it is over
     a size bound (1 MiB: a summary is one row per process the script spawned, about a dozen,
     each well under 2 KiB). Read with that bound, not checked after.
   - Joined only when `schema` is `tervin.warden-run/1` and the summary's `started` and `ended`
     both lie inside the finished Block's span: two pipeline Blocks in one
     project overwrite one file, and the earlier Block must not draw the later run's steps.
   - Any miss answers `run: None` with the path looked at, and the window draws the absence
     sentence. Nothing here is an error to the caller: the trace itself still answers.
   - No process is spawned, nothing is written, nothing leaves the machine.
2. **`warden_probe(shown)`**, a new command (T026 to T028). Resolves the CLI by the script's rule
   (`$WARDEN_CLI`, else `<project>/../warden/packages/cli/dist/bin/warden.js`) and names the
   pipeline's store (`<project>/artifacts/warden/warden.sqlite`). Only with `shown`, the CLI path the row showed, and only when it still equals the resolved path, does it run
   `node <cli> --version`: argv, never a shell string; `node` through `tervin_core::binaries`;
   five-second bound (ten with `run_bounded`'s second wait for a held pipe) and 4 KiB output bound through `binaries::run_bounded`. `shown` is sent only
   by a press on the Settings row, because the CLI is a file outside the project and runs as the
   person. The project root is the open project's, never a caller's path. No store is opened.

## Not in this branch

- `warden_coverage`, `warden_gate` and the queue's write into `merge_gate_results`: the Warden CLI
  here (0.4.2) has no `coverage`, `gate`, `ingest` or `convert` (plan.md, T003).
- (d) No Tervin path starts the pipeline's `agent` step: this branch adds no launcher and no
  caller that runs `scripts/warden.mjs` (T031).
- (e) Tervin never invokes `report aggregate`: held by `tervin_never_runs_report_aggregate`.

## Review

One read-only Codex review (gpt-6.3-astra, effort high) of the built diff at `79264648`, verdict
NO-GO; the full text is `review-round1.md`. Every finding was introduced by this change. What was
done, with the test that holds it (fix commit: "warden: fixes from the review"):

| # | Sev | Finding | Done |
|---|---|---|---|
| 1 | P1 | `Block.project` is the folder's name, so the reader resolved a relative path | Fixed: the root is `Block.cwd`, absolute only; the fixture now records `project` as a pane does. `a_pipeline_blocks_trace_carries_the_steps_its_run_json_wrote` |
| 2 | P1 | Checks and open were separate; a directory swap could redirect the read | Fixed: the directories and the file are opened relative to the descriptor held before each, `O_NOFOLLOW`, the file `O_NONBLOCK` and checked as a regular file on the handle. `a_run_json_that_is_a_link_or_over_the_bound_is_not_read` (the swap itself is not driven by a test) |
| 3 | P2 | Overlapping runs: B's summary joined to A by its start | Fixed: `started` and `ended` must both lie in the finished Block's span. A run nested wholly inside another and writing after it is still not told apart, written as a `shortcut:`. `a_run_json_started_outside_the_blocks_span_is_not_joined` |
| 4 | P2 | A failed summary write changed the script's exit code; not atomic; wrote through a link | Fixed: written to a `wx` temporary file and renamed; a failure is printed and the exit kept. `a_summary_that_cannot_be_written_leaves_the_exit_code_as_it_was` |
| 5 | P2 | The press could run another project's CLI than the one shown | Fixed: the press sends the CLI path shown; the host runs nothing unless it still resolves to it; the row drops answers for a project it no longer shows. `the_probe_runs_only_version_and_names_the_cli_path_and_the_store_path`, `the_warden_row_names_the_cli_and_store_and_never_says_connected` |
| 6 | P2 | `locate("node")` ran on opening Settings; the ten-second bound was really twenty | Fixed: `node` is looked up only on a press (asserted); the bound is five seconds and the comment says `run_bounded` may wait as long again |
| 7 | P2 | Any stdout on a zero exit became the version pill | Fixed: `toolchain::version_in` validates it. `the_probe_never_answers_connected` (a CLI printing `Connected`) |
| 8 | P2 | A process that never started was recorded as `ran`, exit 127 | Fixed: its row has no exit and says it could not start. `a_process_that_never_started_is_refused_and_not_drawn_as_ran` |
| 9 | P2 | History's trace fixture had no `warden` and crashed the view | Fixed: the fixture carries `warden: null`; the view draws the section only for a present value |
| 10 | P2 | The endpoint note used the attention colour, reserved for waiting work | Fixed: drawn with the alert glyph in the text colour, as the trace's other notice is. The `ran` tag uses `--activity`, the trace's existing tag colour; there is no cyan token |
| 11 | P3 | Substring match took `cat scripts/warden.mjs` as the pipeline | Fixed: the command must be `node` then the script. `a_block_whose_command_is_not_the_pipeline_reads_no_file` |
| 12 | P3 | Empty `WARDEN_CLI` resolved differently from the script | Fixed: set and empty names nothing, as in the script |
| 13 | P3 | A refused agent plan lost its endpoint sentence | Fixed: `a_refused_agent_plan_still_says_what_its_model_would_have_been` |

No second review was asked for (owner, 2026-12-10).

## Second branch, 2026-12-30 (coverage, gate, the queue)

Warden's CLI has the four commands since its pull request 64. The design is in plan.md, "The CLI's
`coverage`, `gate`, `convert` and `ingest`"; this is what it adds to the protected surface.

1. **`spec_trace_warden(spec_id, shown)`** and **`warden_coverage(shown)`**, two commands. Each runs
   `node <cli> coverage` over the open project's store. As with `warden_probe`, only when `shown`, the
   path the window drew, still equals the path the host resolves. The caller never names a root, a store or a key.
2. **The merge queue runs a project's `scripts/warden.mjs`** after the project's own checks, where the
   project's own checkout, not the branch, holds that script and `.warden/requirements.yaml`. Then
   `warden gate` over the reports. PASS goes on, and so does a WARN other than "no tests ran"; BLOCK, that WARN, a failed step or suite, an unlinked key, an answer that
   cannot be read, no CLI and no node each stop the entry with a sentence.
3. `task_gates` gets one `tool` row more per queue run. No schema changes.
4. `warden_gate` is no command: the queue is its one caller.
