# Implementation Plan: Warden inside Tervin

**Branch**: `019-warden` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/019-warden/spec.md`, checked against the tree at `2336885` (`plans-018-022`, cut from
`plans-001-013-014-015`).

## Summary

Warden stays a separate program. Tervin reads it only by spawning its CLI as a process, the way
`docs/EXTENSIBILITY.md` admits outside tools, and never opens its SQLite store (owner decision of
2026-11-14: "Warden's data: through the `warden` CLI"). Four pieces:

1. `scripts/warden.mjs` writes `run.json` beside its logs (FR-001), and the trace of the Block that
   ran it draws one row per step (US3). This needs nothing from Warden and is the MVP.
2. A criterion's test hop on the traceability panel is Warden's latest result for its key (US1),
   through a `warden coverage` command that does not exist in any Warden this plan could read.
3. The merge queue's Warden row is `warden gate`'s `GateReport` (US2), also a command outside.
4. Coverage and flakes on Usage (US4) and a Warden row in Settings, after specs 011 and 048.

**The Warden CLI is not on this machine.** `which warden` answers nothing; `$WARDEN_CLI` is unset;
the default `scripts/warden.mjs` looks at, `../warden/packages/cli/dist/bin/warden.js`
(`DEFAULT_WARDEN_CLI`), does not exist because `/Users/quintinbotes/Projects/warden` does not exist;
`mdfind -name warden` and a search of `~/.claude-work/plugins/cache/` find no checkout. So no
version or commit was read, every contract the spec quotes from Warden's source (`program.ts`,
`gate-policy.ts`, `schema.ts`, `sqlite-store.ts`) is unchecked here, and each task that depends on
one is `[BLOCKED: warden not available to check]`. The spec's own reading was QuintinBotes/warden
0.4.1 at `9d811ae` on `tervin-reality`, 2026-09-07, and is quoted below as the spec's, not this plan's.

Protected, each covered by one `review-gate.md` (T002): the IPC surface (an optional field on
`run_trace`'s `Trace`, and three new commands `warden_coverage`, `warden_gate`, `warden_probe`); the
queue's write into spec 013's `merge_gate_results` table and its Run; and the question of any path by
which Tervin, rather than a person at a pane, starts the pipeline's agent step, which sends page text
and screenshots to a model provider.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for the panel rows and the
pipeline script; Node 20+ for `scripts/warden.mjs`.

**Primary Dependencies**: none new. Warden is a process, found by the rule `scripts/warden.mjs`
already uses (`--warden`, else `$WARDEN_CLI`, else `DEFAULT_WARDEN_CLI`), with `node` resolved through
`tervin_core::binaries::locate`.

**Storage**: none in Tervin. `run.json` is a file the script writes under its artifacts directory
(`artifacts/warden/` by default, gitignored). The queue's rows go into 013's `merge_gate_results`,
which 013 T003 creates; this spec adds no schema step. Warden's store is never opened.

**Testing**: `ui/src/lib/warden-pipeline.test.ts` drives the script as a real process with its
existing `fakeWarden` neighbour (the file's own header says the neighbour is what is stubbed); a new
`crates/tervin-app/tests/run_trace_warden.rs` with a real block store and a real `run.json`; new
`crates/tervin-app/tests/warden_coverage.rs` and `warden_gate.rs` against the real CLI, returning early
with the path looked at when it does not resolve; vitest dom tests for the rows.

**Constraints**: no tag Warden did not answer (`Satisfied` never drawn); every Warden figure carries
its execution id and store path or an absence sentence; Tervin never derives or hashes a test key;
nothing Tervin composes leaves the machine (FR-008); Tervin never runs `report aggregate`.

**Scale/Scope**: one script, one new host module (`crates/tervin-app/src/warden.rs`), one field on
`Trace`, three commands, rows on four surfaces, two comments and two documents.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | Every tag is Warden's word or an absence sentence; `run.json` rows are labelled "per run.json, written by the script"; an absent CLI is never a pass; the Settings row never says `Connected`. |
| II Real-thing testing | Pass with gaps | The script is driven as a real process; the host tests spawn the real CLI and return early when it is absent, which on this machine is every run until a checkout exists. Said in T003 and T035. |
| III Consent | Pass | The agent step's endpoint is printed before any step and carried into the trace's note; Tervin adds no launcher and no automatic path to the agent step (Q3). |
| IV Gate integrity | Pass with required review | Three commands and a `Trace` field: T002 before every `[REVIEW]` task. The queue row is 013's shape and 013's review. |
| V Formats Tervin does not own | Pass | Warden's store has no schema version and is never read; the coverage and gate JSON is pinned by test, not reimplemented. |
| VII One list | Pass | The key form is Warden's (`<filePath>::<name>`, `<suite>::<name>`), written once in the criterion; the CLI path rule is the script's, read by the host from the same three sources in the same order. |
| VIII Smallest change | Pass | `run_trace`, `spec_file.rs`'s `test_name`, `TestSummary`, the `fakeWarden` harness and the script's existing step list are reused. |

## Spec claims checked against the tree

Verified by symbol at `2336885`: `scripts/warden.mjs` (1,327 lines) with `SUITES` of seven,
`NEEDS_WARDEN`, `DEFAULT_WARDEN_CLI`, `modelSentence`, the preflight refusal for an absent CLI and for
an agent step with no key (both exit 2, both before any step), the `unlinked:` filter failing the
ingest step, `--dry-run` printing the plan; `ui/src/lib/warden-pipeline.test.ts` with `fakeWarden` and
`names_the_endpoint_the_run_will_call_before_it_builds_anything`; `tests/e2e/warden-reporter.ts`;
`.warden/requirements.yaml` and `.warden/cuj/surfaces.yaml`; `Criterion.test_name: Option<String>`
(`crates/tervin-work/src/model.rs:192`) filled by `extract_test_name`
(`crates/block-engine/src/spec_file.rs:405`); `GateKind { Spec, Plan, Pr }`
(`crates/tervin-core/src/work.rs:187`); `run_trace` registered in `crates/tervin-app/src/lib.rs` and
answering `Trace { run, block, events, event_rows_read, event_limit, event_limit_reached,
thread_present }` (`crates/tervin-app/src/work.rs:784`); `Block.project`
(`crates/block-engine/src/model.rs:189`); `UNBUILT` holding `insights`; no `merge_gate_results`, no
`Satisfied` and no Warden reader anywhere under `crates/*/src` or `ui/src`.

### The Warden CLI, read on 2026-12-17 (T003)

A checkout now exists at `../warden` (`/Users/quintinbotes/projects/warden`), so
`DEFAULT_WARDEN_CLI` resolves from this repository. It is on branch `release-0.4.2` at `0de8b07`
("release: v0.4.2 - Locked Down", 2026-12-10); `node packages/cli/dist/bin/warden.js --version`
answers `0.4.2`. Local branches: `main` (`dcc20f7`), `gate-and-hardening`, `product-grade`,
`security-fixes`, `release-0.4.2`; neither `tervin-reality` nor `webdriver-engine` is here, local or
remote (T032 stands).

`packages/cli/src/program.ts` registers `analyze`, `run`, `agent`, `report aggregate`,
`visual approve`, `plan` and `init`, on every one of those branches. **Warden lacks `coverage`,
`gate`, `ingest` and `convert`.** So:

- T006, T007, T023, T024: warden lacks `coverage`.
- T012, T013, T014: warden lacks `gate` (and T014's pipeline needs `convert` and `ingest`).
- T022: warden lacks `ingest`, so there is no `as EXEC-...` line to record. `execution_id` in
  `run.json` stays null.
- T033: a full pipeline run needs `convert` and `ingest`; this checkout's CLI cannot run them.
- `scripts/warden.mjs`'s own `convert` and `ingest` steps fail against this checkout for the same
  reason; they were written against `tervin-reality`.

What does exist and matches the spec's quotes: `GateReport { gate: { decision: 'PASS' | 'WARN' |
'BLOCK', reason }, reportPath?, summary?: { total, passed, failed }, failures? }`
(`packages/core/src/gate-report.ts`); `evaluateGate(results, policy)`
(`packages/core/src/gate-policy.ts:61`) answering `WARN "no tests ran"`, `BLOCK "{n} critical (P1)
test(s) failed"`, `BLOCK "{n} high-priority (P2) test(s) failed, above the threshold of {k}"`,
`BLOCK "{n} test(s) failed"`, `BLOCK "{n} test(s) did not finish"`, a pass-rate decision, and
`WARN "{n} test(s) flaky"`; `CoverageStatus` is `PASSED | FAILED | NOT_TESTED | PARTIAL`
(`packages/core/src/schema.ts:34`). `--version` exists, so the probe (T026, T027) is not blocked.

### Already built

- **The pipeline**: all seven steps, `--suite`, `--dry-run`, the three exit codes, the endpoint
  sentence printed before any step, the refusal rather than a stub. US5's sentence is built and held
  by `names_the_endpoint_the_run_will_call_before_it_builds_anything`; only its carrying into the
  trace (US3) is not.
- **The criterion's key**: `(test: \`...\`)` is parsed into `test_name`, backticks stripped. The
  parser needs no change, as the spec assumes.
- Not built: `run.json`, any host reader of Warden, the three commands, the traceability panel, the
  queue (013), Insights or Usage (011), the Settings row.

### Where the spec is wrong or stale

1. **The Warden checkout the spec read is not on this machine.** Every Warden line number in the
   spec's Context is unverifiable here, including whether `coverage` or `gate` have since been added.
2. **The script's line numbers have moved**: the CLI rule is `DEFAULT_WARDEN_CLI` at `:63-70` still,
   but the endpoint print is `:298`, the `unlinked:` filter `:499`, "nothing to convert" `:374` and
   `:433`, `modelSentence` `:1119`. Tasks cite symbols, not lines.
3. **FR-006 asks for a claim this tree does not support.** `.warden/cuj/surfaces.yaml` was rewritten
   on 2026-11-14 for the rail and now says the rail's buttons "have not been run through Warden since
   the steps moved to them, so whether they fail the same way is not known". `docs/TESTING.md:34`'s
   8 of 8 was walked against the tab row on `455a347`. The honest rewrite keeps both facts: the XPath
   route walked 8 of 8 then, and the rail journey has not been run. `warden.config.ts:51-56` still
   says `click` and `fill` fail with no mention of that walk, and that comment is the stale one.
   Spec 048 T035 and T111 rewrite the same yaml; T029 here lands after them or in the same commit.
4. **US3's routine path does not exist in spec 030's plan.** 030 US2's routines launch Tasks through
   `preview_launch` as `Actor::Trigger`; none runs a shell command in a pane. A scheduled pipeline is
   therefore not a 030 row as written, and the agent step under it is Q3.
5. **Insights is Usage after spec 048** and, by the owner's 2026-11-15 decision, hidden until built;
   US4's sections land on Usage when 011 builds it.
6. **Specs and Runs are not surfaces after spec 048**: Specs is a view inside Board (048 T023, T061)
   and Runs is a view in History (048 T022, T080). The traceability panel itself is spec 023 US1's,
   and 023 has a spec only.
7. **`run.json` under a non-default `--artifacts-dir`** cannot be found from a Block without parsing
   its command line; this plan reads the default directory only and the absence sentence covers the
   rest (T018).
9. **The spec's Rules gap is not this spec's to close.** `crates/rules-engine/src/classify.rs` names
   `npm publish` and `cargo publish` but not `warden report aggregate`, which posts to GitHub; the
   spec records it for spec 026 US1 and this plan adds no rules-engine task.
8. **Decision 1 is settled**: the owner chose the CLI on 2026-11-14. Its cost stands: US1, US2 and US4
   wait on Warden gaining `coverage` and `gate`.

## The CLI's `coverage`, `gate`, `convert` and `ingest` (added 2026-12-30, before the build)

`gate` is on Warden's `main` (#63). `convert`, `ingest` and `coverage` are built on its branch
`convert-ingest-coverage` and wait for the owner's merge. Everything below was built against that
branch. This closes T006 to T009, T012 to T015, T022 to T024 and T033, 001 T027, 013 T020 and 023 T013.

### What changes on the protected surfaces

1. **Two new IPC commands**, both in `crates/tervin-app/src/commands.rs` and both only on a press:
   - `spec_trace_warden(id, shown)`: one Spec's rows with Warden's answers. The host reads the keys
     out of the Spec's own file, so the window names a Spec and never a key or a path.
   - `warden_coverage(shown)`: the whole store's requirements and flaky keys, for Usage.
   Each runs `node <cli> coverage --db <project>/artifacts/warden/warden.sqlite --json [--key <k>]...`
   as argv, bounded in time and size. `shown` is the CLI path the window drew; another path runs
   nothing. This keeps the rule of the first review (finding 6): the CLI is a file outside the
   project that runs as the person, so opening a view never starts it. It departs from US1's "when
   Specs opens": the panel opens on what the board knows and asks Warden when it is told to.
2. **`warden_gate` is a host function and no command.** Its only caller is the merge queue, and a
   command with no caller in the window is refused by `ipc.registered.test.ts`.
3. **The merge queue gains a last check, `warden`** (`gates.rs`, `merge_queue.rs`, `set.rs`).
   - It is asked for where the project's own checkout holds `scripts/warden.mjs` and
     `.warden/requirements.yaml`. The Task's branch cannot turn it off: the project is what is read.
   - The pipeline's line runs through `gates::check`, as every project check does: Tervin Rules, a
     person where Rules asks one, the Ledger's Run with its `task_id`, the process group and a limit.
     It names `--suite vitest,cargo,convert,ingest` and never `agent` or `e2e`.
   - Then `node <cli> gate --reports <dir>/ctrf --cwd <project> --json`. The policy is the
     project's `warden.config.ts` and not the branch's.
   - `BLOCK`, `WARN: no tests ran`, a requirement key nothing answers, a suite that exited with a
     failure Warden did not see, an absent CLI and any answer that cannot be read all stop the row.
   - The row is stored in `task_gates`, beside the project's checks. No schema step.
   - It ingests into a copy of the project's store. A copy of it, because a key only the desktop
     lane reports would otherwise be unlinked in every queued merge; a copy and not the store,
     because ingest also writes the branch's requirements and failures, and a branch that does not
     merge must not change them. So a queue run's execution is not in Traceability.
   - Both suites and the script must exit 0, whatever Warden says of the reports, and the script must
     be a file of the checkout under test and not a link out of it.
   - A branch can still change its own tests and its own copy of the script, as it can for every
     project check. That is what the person who approves the diff reads.
4. **`TraceRow` and `PipelineRun` gain `execution_id`**, both optional.

### Words

`Observed passing` needs a `PASS` with an execution id. `FAIL` is `Failed`, also for a quarantined
test. A quarantined or `FLAKY` result is `Quarantined`. No execution, or one that skipped or did not
finish the test, is `Not tested`. A key no requirement names is `Unlinked`. Where a requirement names
several tests the least good word is the row's: one passing test beside a failing one is `Failed`.
`Met` stays the tag where Warden was not asked (023, decision 3), and is a line under Warden's word
where it was.

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| Traceability test hop and its five tags | Specs view inside Board (048 T061), in 023 US1's panel | 4 |
| Warden gate row under a queue entry | Review, merge queue (013 US2 on 048 T070s) | 5 |
| Pipeline steps in a Run's trace | History, Runs view (048 T022, T080) | 6 |
| Warden row: CLI path, store, version | Settings, Advanced (048 T091) | 6 |
| Coverage per requirement, flaky tests | Usage (011, hidden until built) | after 011 |

## Open questions

- **Q1 (Decision 2)** Coverage and flake sections on Usage, composed from 011's `Section` and `Row`
  with no design slot, or left to Warden's own dashboard? Default: composed, listed in 048's `seen.md`
  as a gap. T030.
- **Q2 (Decision 3)** May anything other than a person at a pane run the pipeline's `agent` step,
  which sends page text and screenshots to a model provider? Default: no; Tervin adds no path that
  starts it, and a future routine that runs the pipeline drops `agent` from `--suite`. The spec's own
  default was yes with the endpoint in the note. T031.
- **Q3 (new)** Pushing Warden's `tervin-reality` and `webdriver-engine` branches (SC-001), and where a
  checkout should live on this machine. Default: beside this repository as `../warden`, which is
  where `DEFAULT_WARDEN_CLI` looks. T032.

## Project Structure

### Documentation (this feature)

```text
specs/019-warden/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T002
└── tasks.md
```

### Source Code (repository root)

```text
scripts/warden.mjs                         # run.json (FR-001)
ui/src/lib/warden-pipeline.test.ts         # the summary's claims
crates/tervin-app/src/warden.rs            # NEW: CLI resolution, warden_coverage, warden_gate, warden_probe
crates/tervin-app/src/work.rs              # Trace.warden_steps from run.json
crates/tervin-app/src/lib.rs               # three commands registered
crates/tervin-app/tests/{run_trace_warden,warden_coverage,warden_gate}.rs
ui/src/lib/api.ts, ui/src/lib/strings.ts
ui/src/surfaces/{specs,runs,settings}/     # as 048 redraws them
warden.config.ts, .warden/cuj/surfaces.yaml, docs/TESTING.md, docs/PERFORMANCE.md, docs/ARCHITECTURE.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| 12 of 36 tasks blocked on the Warden CLI | It is not on this machine, and the two commands the spec needs are changes outside this repository | Reading Warden's SQLite directly was the alternative the owner declined; inventing the JSON shape would be a contract nobody checked |
| A new host module | Three commands and one resolution rule that belong together | Adding them to `work.rs`, already the largest command file, would mix Warden's process handling into the work model |
