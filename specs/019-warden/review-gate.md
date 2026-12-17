# Review gate: spec 019 (Warden), 2026-12-17

The protected changes this branch makes, written before the one review of the built diff
(owner's rule of 2026-12-10). The review's findings and what was done follow below.

## What changes on the IPC surface

1. **`run_trace`'s `Trace` gains `warden: Option<WardenTrace>`** (FR-002, T018, T019).
   - Present only when the Block the Run names has a command naming `scripts/warden.mjs` and a
     `project`; absent for every other Run, so no other trace changes.
   - Reads exactly one file, `<Block.project>/artifacts/warden/run.json`. Not read when the
     command passes `--artifacts-dir` (the file would be elsewhere; the trace says it was not
     found rather than parsing a command line), when the path or any directory between the
     project and the file is a symbolic link, when it is not a regular file, or when it is over
     a size bound (1 MiB: a summary is one row per process the script spawned, about a dozen,
     each well under 2 KiB). Read with that bound, not checked after.
   - Joined only when `schema` is `tervin.warden-run/1` and its `started` lies inside the Block's
     span (`started_at` to `ended_at`, or to now while the Block runs): two pipeline Blocks in one
     project overwrite one file, and the earlier Block must not draw the later run's steps.
   - Any miss answers `run: None` with the path looked at, and the window draws the absence
     sentence. Nothing here is an error to the caller: the trace itself still answers.
   - No process is spawned, nothing is written, nothing leaves the machine.
2. **`warden_probe(check)`**, a new command (T026 to T028). Resolves the CLI by the script's rule
   (`$WARDEN_CLI`, else `<project>/../warden/packages/cli/dist/bin/warden.js`) and names the
   pipeline's store (`<project>/artifacts/warden/warden.sqlite`). Only with `check` does it run
   `node <cli> --version`: argv, never a shell string; `node` through `tervin_core::binaries`;
   ten-second bound and 4 KiB output bound through `binaries::run_bounded`. `check` is sent only
   by a press on the Settings row, because the CLI is a file outside the project and runs as the
   person. The project root is the open project's, never a caller's path. No store is opened.

## Not in this branch

- `warden_coverage`, `warden_gate` and the queue's write into `merge_gate_results`: the Warden CLI
  here (0.4.2) has no `coverage`, `gate`, `ingest` or `convert` (plan.md, T003).
- (d) No Tervin path starts the pipeline's `agent` step: this branch adds no launcher and no
  caller that runs `scripts/warden.mjs` (T031).
- (e) Tervin never invokes `report aggregate`: held by `tervin_never_runs_report_aggregate`.

## Review

(Filled in after the review.)
