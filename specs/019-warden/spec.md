# Feature Specification: Warden inside Tervin

**Feature Branch**: `019-warden` | **Created**: 2026-11-03 | **Status**: Draft (rewritten 2026-11-03 against `f4d0a10`)
**Input**: QuintinBotes/warden 0.4.1 (`~/Projects/warden`, checkout on `tervin-reality` at `9d811ae`,
2026-09-07); `scripts/warden.mjs`; `docs/TESTING.md`; `.warden/`; `docs/research/2026-11-03-factory/best-of.md` §6 and
`docs/research/2026-11-03-factory/warden-circuitbreaker.md` §A; `docs/research/2026-11-03-factory/premises-018-026.md` rows 019.1-19; spec 013 US2
(the merge queue re-runs this gate) and spec 023 US1 (the R to A to T panel whose last hop this fills).

## Context

Every path below was read on 2026-11-03. Design lines are `D:n` in
`docs/superpowers/specs/assets/claude-design/Tervin.dc.html` at `adfdf4a` (ruling 1).

- **What exists today.** `scripts/warden.mjs` (1,327 lines) runs seven steps, `vitest, cargo, e2e,
  convert, ingest, agent, snapshot` (`:57`), each skippable with `--suite` (`:219`), exit 0, 1 or 2
  (`:38-39`); `--dry-run` prints every argv the run would pass and runs nothing (`:236, :780-851`);
  each step prints `<name>: exit N, last line: ...` (`:1049`); the Warden CLI is `$WARDEN_CLI` or a
  sibling checkout's `packages/cli/dist/bin/warden.js` (`:63-70`); the store is
  `artifacts/warden/warden.sqlite` (`warden.config.ts:82`); a full run takes twenty minutes
  (`:55`). `ui/src/lib/warden-pipeline.test.ts` drives the script as a real process (sixteen
  claims, `:106-420`); `tests/e2e/warden-reporter.ts` writes the desktop lane's per-spec JSON.
  `.warden/requirements.yaml` holds 22 requirements and the key form, `<filePath>::<name>` for
  vitest and the desktop lane and `<suite>::<name>` for cargo, which prints no path (`:10-29`);
  `.warden/cuj/surfaces.yaml` is one eight-step journey. All seven steps ran end to end on
  `104778d` (`docs/TESTING.md:29-35`; `docs/superpowers/TODO.md:369-378`).
- **Two Tervin comments are stale.** `warden.config.ts:52-56` and `.warden/cuj/surfaces.yaml:19-34`
  say `click` and `fill` fail; `docs/TESTING.md:34` and `TODO.md:376` record 8 of 8 journey steps
  walked, through the XPath route the yaml's own `:30-32` names and Warden's `webdriver-engine`
  branch took (`TODO.md:360-361`).
- **Warden's branches.** `convert`, `ingest`, the WebDriver engine and the real-store dashboard are
  only on the unpushed `tervin-reality` and `webdriver-engine`; the remote holds `main` and
  dependabot branches (`git branch -r` in `~/Projects/warden`).
- **Warden's CLI** (`packages/cli/src/program.ts`): `analyze` (`:119`), `run` (`:140`), `ingest`
  (`:256`), `agent` (`:330`), `report aggregate` (`:419-422`; `--pr` required `:425`;
  `GITHUB_TOKEN` `:463-465`; `--json` writes a `GateReport` through `toGateReport`, `:415`),
  `visual approve` (`:490-493`), `convert` (`:515`), `plan` (`:576`), `init` (`:584`). No `gate`,
  no `coverage`. `ingest` prints `ingested N result(s) from M report(s) as EXEC-...`, `linked N
  requirement(s)`, `unlinked: <REQ> <key>` and `wrote <db>` (`:307-322`); `warden.mjs:496-510`
  fails the step on any `unlinked:` line.
- **Warden's gate and coverage.** `evaluateGate(results, policy)` (`packages/core/src/gate-policy.ts:61`,
  exported at `core/src/index.ts:19`) reads `blockOnCritical`, `blockOnPassRateBelowPercent` (90),
  `warnOnHighCount` (2) and `flakeQuarantineAfterRuns` (3) (`:20-34`); zero results is `WARN, "no
  tests ran"` (`:64-66`); a `BLOCKED` result blocks (`:97-100`). `GateReport { gate: { decision,
  reason }, summary?, failures? }` (`core/src/gate-report.ts:39-44`). The dashboard's snapshot
  computes its own verdict from the latest execution and reads no policy
  (`apps/dashboard/scripts/snapshot.mjs:587-609`), so it can disagree with `evaluateGate`.
  `CoverageStatus` is `PASSED | FAILED | NOT_TESTED | PARTIAL` (`core/src/schema.ts:34`;
  `computeCoverage`, `packages/test-management/src/coverage.ts:12-60`); `TestStatus` is `PASS |
  FAIL | SKIP | BLOCKED | FLAKY` (`schema.ts:15`).
- **Warden's store.** SQLite with no schema version; tables `executions, results, requirements,
  test_plans, flake_classifications, flake_quarantine_events`, rows as JSON blobs
  (`packages/test-management/src/sqlite-store.ts:71-114`); readers `getRecentExecutions(testCaseId,
  n)` (`:183`), `getRequirements` (`:245`), `getFlakeClassification` (`:285`). A test's identity is
  `ctrfTestIdentity` (`core/src/ctrf.ts:38-41`) and its id `contentId('TC', key)`, a 32-bit FNV-1a
  (`core/src/ids.ts:17-25`); an execution id is `EXEC-` over `triggerRef:earliestStart`
  (`packages/cli/src/run-ingest.ts:293`).
- **What leaves the machine.** `warden agent` sends each step's page text and a screenshot to the
  model provider; `AgentOutput.provider` is a provider name, never an endpoint
  (`core/src/agent.ts:106-112`), and only `ollama` carries a `baseUrl`
  (`packages/agent/src/create-provider.ts:120`). `warden.mjs` prints which endpoint the run will
  call before any step when the agent step is in the plan, and prints nothing about an endpoint
  otherwise (`:280, :296-298, :1120-1141`), and refuses the agent step without a key rather
  than stubbing it (`:280-293`).
- **Tervin's side.** `Criterion { id, task_id, text, test_name, met_at }`
  (`crates/tervin-work/src/model.rs:187-194`); `crates/block-engine/src/spec_file.rs:400-415` reads
  a criterion's trailing `(test: \`name\`)` into `test_name`, backticks stripped. Nothing draws
  traceability (`grep traceab ui/src crates/*/src` hits two Table comments). `GateKind` is `Spec |
  Plan | Pr` (`crates/tervin-core/src/work.rs:186-190`); this spec adds no arm. `TestSummary {
  runner, passed, failed, skipped }` (`ui/src/lib/api.ts:38-43`) is parsed from cargo, jest-shaped
  and pytest output (`crates/block-engine/src/parse.rs:441-482`). A `SealedRun`'s actor is `human
  | agent | trigger | external` (`api.ts:1536-1538`; `ui/src/surfaces/runs/useRuns.ts:12-19`) and it
  carries `block_id` and `task_id` (`api.ts:1581,1592`); a Block carries `cwd` and `project`
  (`api.ts:50-52`); `run_trace` is registered at `crates/tervin-app/src/lib.rs:1146`. A trigger's
  `Run` action is a one-step `startStepRun` behind Tervin Rules (`ui/src/lib/triggers.ts:23-24`).
  Insights is unbuilt (`ui/src/components/UnbuiltSurface.tsx:54-57`); spec 011 builds it and adds
  `Section`, `Row` and `ProportionBar` to `ui/src/design/glow/` (011 FR-004, FR-005). Spec 013 US2
  step 2 names "Warden's `evaluateGate` (019 US2)" and its FR-002 adds `merge_gate_results {
  queue_id, tool, run_id, verdict, observed_exit, diff_hash }`.

## Design authority

The shared section and row (D:280-283, D:286-298; defaults D:1277 and D:1472). A section without
an `empty` key has no empty sentence, so each gap's sentence is written here. Every Warden figure
is drawn as Warden's, with the execution id and the store beside it; what Tervin observed (a
process, its exit code, the bytes it converted) is drawn as Tervin's.

| Slot | Design | What the slot shows, and when empty |
|---|---|---|
| Specs › Traceability | D:1330-1334: mono `main` = `R1 ... -> C1 -> Task k1 -> chrome.test.ts`, tag `Satisfied` green or `Open` amber | The last hop is the criterion's `test_name` and the tag is Warden's latest result for that key: **Observed passing** (green), **Failed** (red, the `errorMessage` first line in `sub`), **Quarantined** (amber, flaky per Warden), **Not tested** (muted: a key no execution in the store holds), **Unlinked** (amber: the key is in no requirement of `.warden/requirements.yaml`, whatever its latest result, which goes in `sub` beside "`.warden/requirements.yaml` is the file to fix"; the word 023 US1's scenario reads); never `Satisfied`. A criterion with `test_name: None` is not Warden's: its test position reads D:1333's `not written`, the tag is 023's `Open`, and no store is read for it. `sub` (D:291) = "per warden coverage, EXEC-xxxxxxxx at {date}, store {path}"; `go` opens the pipeline Run whose `run.json` carries that execution id (US3), else the row has no `go`. Empty: "No criterion names a test yet. Write `(test: \`<filePath>::<name>\`)` on a criterion." The hops before the test are 023 US1's. |
| Review › Merge queue, gate row | D:1380-1385 is 013's section; a gate row is 013 US2's `GateRow` under the queue row | `tag` = `warden`; `main` = "{PASS, WARN or BLOCK}: {reason}" verbatim from `warden gate`; `sub` = "per warden gate over {n} CTRF files, policy from warden.config.ts; vitest exit {a}, cargo exit {b} observed; e2e, agent and snapshot not run in the queue"; `meta` = `EXEC-xxxxxxxx`. An `unlinked:` line is `stopped` with "N unlinked requirement keys; .warden/requirements.yaml is the file to fix". Absent CLI: "Warden CLI not found at {path}; build it there with `pnpm -w build` or set WARDEN_CLI", never a pass (013 Assumptions). |
| Runs › Trace of the pipeline's Run | D:1346-1354: `tag` `ran` (cyan), mono `main` = command, `meta` = `exit 0   12.4s`; `refused` (red) with a `sub`; `note` slot D:292 | One row per step from `run.json` (FR-001): tag `ran`, `main` = the step's argv as the script printed it, `meta` = `exit N   {duration}`; a step for which the script spawned nothing is tag `refused`, `sub` = "by scripts/warden.mjs: {its sentence}". When the run planned the agent step, the first row's `note` (amber) is the endpoint sentence (`warden.mjs:1120-1141`); a run without the agent step calls no model and draws no note. The Block's exit code stays the Run's; the rows are labelled "per run.json, written by the script". Empty: "No step summary beside this Block: it ran before run.json existed, or was a --dry-run." |
| Insights › Coverage per requirement; Flaky tests | No design slot: D:1356-1368 draws cost, approval wait, verdicts and tokens. A gap under ruling 4, composed from 011's `Section` and `Row` | Rows per requirement the store holds: `main` = id and title, `tag` = Warden's four words verbatim (`PASSED` green, `FAILED` red, `PARTIAL` amber, `NOT_TESTED` muted), `meta` = "{linked} keys", `sub` = the unlinked keys when any. Flaky tests: one row per key with a `flake_classifications` row, tag `Quarantined` or `Flaky`, meta = quarantine events. Both carry "per warden coverage, store {path}, read {time}". Empty: "No Warden store at {path}. `node scripts/warden.mjs` writes one." |
| Settings › Integrations | D:1464-1469: GitHub App, Slack webhook, Board sync, MCP connectors; no tool row (gap) | One row `Warden`: `sub` = the CLI path the pipeline would use (`$WARDEN_CLI`, else the sibling checkout) and the store path; `pill` = the version `node <cli> --version` answered, else `not found` with the build sentence of `warden.mjs:269-273`. Never `Connected`. |
| Board card meta | D:802-803, D:143: `tests` token "18 passed, 0 failed" | Unchanged: the token is 013's rule (a `TestSummary` on the Task's Thread, else nothing). No Warden gate card on the Board: `GateKind` has three arms, a fourth is a `tervin-core` vocabulary change the transition tests bind, and the gate has its row in the queue. |

## User Scenarios & Testing

Tests run the real Warden CLI from `$WARDEN_CLI` or the sibling checkout and return early with
the reason when neither resolves; fixtures are real CTRF files ingested into a temporary store.

### User Story 1 - The traceability panel's test hop is Warden's (Priority: P1)

A criterion that names a test shows what Warden last observed of that test, with the execution
behind it, and a criterion that names none says so.

One key, one derivation: a criterion's `(test: ...)` is written in Warden's own key form
(`<filePath>::<name>` or `<suite>::<name>`, `.warden/requirements.yaml:10-29`), and Tervin never
re-derives or hashes it. `warden_coverage` (FR-003) runs `warden coverage --db <store> --json --key
<k>...` (a change outside, below) and draws the answer; a key with no `::` draws "key has no file
or suite; write `<filePath>::<name>`" rather than hashing a bare name to nothing.

**Independent Test**: `crates/tervin-app/tests/warden_coverage.rs` ingests a CTRF fixture with one
`PASS` and one `FAIL` into a temporary store against a fixture requirements file that links both,
then asks for four keys (those two, one no execution holds, one the requirements file does not
name) and builds a fifth criterion with `None`; the rows read `Observed passing`, `Failed` (with the
error's first line), `Not tested` and `Unlinked`, each carrying the `EXEC-` id `ingest` printed, and
the `None` criterion is never sent to `warden coverage`.
`ui/src/surfaces/specs/specs.traceability.dom.test.tsx` draws the five tags, `not written` with
`Open`, and the empty sentence from that answer.

- Given a criterion `(test: \`ui/src/design/chrome.test.ts::...a_gradient...\`)` and a store whose
  latest result for it is `PASS`, When Specs opens, Then the tag is `Observed passing` and the sub
  names the execution id and the store.
- Given a criterion whose key no execution holds, Then the tag is `Not tested`, never `Satisfied`.
- Given `test_name: None`, Then the test position reads `not written`, the tag is 023's `Open`,
  and no store is read for it.
- Given a criterion whose key is in no requirement of `.warden/requirements.yaml`, Then the tag is
  `Unlinked` and the sub names that file.
- Given no Warden CLI, Then the tag slot draws "Warden not found" once and the hops before it are
  still drawn.

### User Story 2 - The gate is `evaluateGate`, never the snapshot (Priority: P1)

A queued merge asks Warden's gate over CTRF files produced on the rebased head and draws the
decision as Warden's; the dashboard's own verdict is never read.

The queue step (013 US2 step 2) runs `node scripts/warden.mjs --suite vitest,cargo,convert,ingest
--artifacts-dir <data dir>/warden/<queue id>` in the Task's rebased worktree, then `warden gate
--reports <dir>/ctrf --json` (a change outside); `GateReport.gate` is the row. The e2e lane needs
the window and the agent needs a model, so neither runs in the queue and the row says so. `BLOCK`
sets `stopped` (013's rule); `WARN, "no tests ran"` also stops, because an empty report is not a
pass (`gate-policy.ts:62-66`); any other `WARN` is drawn amber and the queue goes on.

**Independent Test**: `crates/tervin-app/tests/warden_gate.rs` points `warden gate` at a CTRF
directory holding one `FAIL` under the default policy and asserts the row is `BLOCK: 1 test(s)
failed`; the same inputs through `evaluateGate` in Warden's own vitest agree (SC-002). A grep test,
`no_route_reads_the_dashboard_snapshot`, fails on any reader of `data.json` or `snapshot.mjs`
under `crates/*/src` and `ui/src`.

- Given a queued Task whose vitest run on the rebased head fails one test, When the queue reaches
  the Warden gate, Then the row reads `BLOCK: 1 test(s) failed`, `stopped`, and nothing merges.
- Given `ingest` prints an `unlinked:` line, Then the row is `stopped` with the count and the file
  to fix, and the gate was never asked.
- Given no Warden CLI, Then the row names the path looked at and the queue stops.

### User Story 3 - The pipeline is a Run (Priority: P2)

A person starts `node scripts/warden.mjs` the way any command starts, typed or filled into a pane
(a picker fills, Enter runs) or by a spec 030 `schedule` routine (a row of 012's `automations`;
`ui/src/lib/triggers.ts:1395` says this build has no schedule) behind Tervin Rules; Tervin adds no
launcher. The Block is the observation; the trace draws the steps from the summary the script
writes (FR-001), joined by `Block.project` and the Block's span; `--dry-run` in a pane is the
preview and writes no summary.

**Independent Test**: `warden-pipeline.test.ts` gains `a_run_writes_its_step_summary_beside_its_logs`
(`--suite convert` with no suite output writes `run.json` holding one step, `exit: null`, whose
`refused_because` is the script's "nothing to convert" sentence (`warden.mjs:428-436`), and
`endpoint_sentence: null` because the agent step was not planned) and `a_dry_run_writes_no_summary`; `ui/src/surfaces/runs/runs.dom.test.tsx`
draws a fixture `run.json` as rows and the empty sentence without one.

- Given a finished pipeline Block whose plan held the agent step, When its Run's trace opens, Then
  one row per step shows the argv, exit code and duration, and the first row's note is the endpoint
  sentence.
- Given a run with `--suite vitest`, Then six steps are absent rather than drawn as skipped.
- Given a Block started before `run.json` existed, Then the trace draws the absence sentence and
  the Block's output is still there.

### User Story 4 - Coverage and flakes on Insights (Priority: P2)

After spec 011 lands Insights, two sections draw Warden's per-requirement coverage and flake board
from `warden coverage --db <store> --json` with no `--key`, the four coverage words verbatim.

**Independent Test**: `ui/src/surfaces/insights/insights.warden.dom.test.tsx` draws a recorded
`coverage --json` answer: 22 rows, one `FAILED` naming its key, one `PARTIAL`, one `NOT_TESTED` with
its unlinked key in the sub, and the empty sentence when the store path does not exist.

### User Story 5 - What leaves the machine is named before it goes (Priority: P3)

The agent step's destination is the script's own sentence, printed on the pane before any step
runs (`warden.mjs:296-298`; `names_the_endpoint_the_run_will_call_before_it_builds_anything`,
`warden-pipeline.test.ts:213`) and carried into the trace's first note (US3), so a run nobody
watched still names it. Tervin never runs `report aggregate`: it needs `--pr` and `GITHUB_TOKEN`
and posts to GitHub; a person's own `warden report aggregate` in a pane is a publish the Rules
classifier does not name today (`crates/rules-engine/src/classify.rs:828-836` names package
publishes, image pushes and `gh release`, not `warden report aggregate`), recorded for spec 026 US1.

- Given the agent step planned and `OPENAI_API_KEY` with `OPENAI_BASE_URL`, Then the note reads the
  base URL; without it, `api.openai.com`; with no key, the script refuses before any step
  (`warden.mjs:280-293`, exit 2) and the trace draws that sentence as a `refused` row.

### Edge Cases

- Two pipeline Blocks in one project overwrite one `run.json`; the earlier Block's trace draws the
  absence sentence, which is why the join checks the span.
- `cargo` keys have no file (`docs/TESTING.md:140-142`), so no single Block holds one cargo test;
  the Specs row's `go` opens the pipeline Run.

## Requirements

- **FR-001**: `scripts/warden.mjs` writes `<artifacts-dir>/run.json` `{ schema: "tervin.warden-run/1",
  started, ended, exit, endpoint_sentence | null, store, execution_id | null, steps: [{ name, argv,
  exit | null, last_line, started, ended, refused_because | null }] }` from the same `convertJobs`
  and step list `--dry-run` prints (`:724-851`), never on `--dry-run`; `endpoint_sentence` is
  `modelSentence` when the plan holds the agent step and `null` otherwise; `execution_id` is parsed
  from `ingest`'s `as EXEC-...` line.
- **FR-002**: `run_trace` reads `run.json` under `Block.project` for a Block whose command names
  `scripts/warden.mjs` and whose span contains the file's `started`, and answers the steps in a
  new optional field; a miss answers none and the window draws the sentence.
- **FR-003**: `warden_coverage(project_root, keys)` and `warden_gate(reports_dir)` IPCs in
  `crates/tervin-app/src/work.rs`, each spawning `node` through `tervin_core::binaries` and the
  script by the `warden.mjs:63-70` rule, with `invoke()` callers in the same commit
  (`ui/src/lib/ipc.registered.test.ts`). FR-002 and FR-003 change the IPC surface: a written plan
  and an adversarial review first (CLAUDE.md). Neither opens Warden's SQLite: the store has no
  schema version and the key derivation stays Warden's (Constitution V, VII).
- **FR-004**: The traceability tag set is exactly the five Warden words in Design authority
  (`Observed passing`, `Failed`, `Quarantined`, `Not tested`, `Unlinked`), the set 023 FR-007 reads;
  `met_at` is a sub line "recorded met {date}", never the tag.
- **FR-005**: The queue's Warden gate row writes `merge_gate_results` with `tool = "warden"`,
  `run_id = EXEC-...`, `verdict` and `observed_exit` per suite (013 FR-002); its step is a Run with
  `task_id` (013 US2).
- **FR-006**: `warden.config.ts:52-56` and `.warden/cuj/surfaces.yaml:19-34` are rewritten to say
  the XPath route is what Warden's engine uses and that 8 of 8 steps were walked on `104778d`,
  keeping the 2026-09-06 measurement as history; `docs/TESTING.md` and `TODO.md:381` move in the
  same commit.
- **FR-007**: `docs/PERFORMANCE.md` gains a row for the pipeline's wall time per step, measured
  against the real tree (`TODO.md:385`); the twenty minutes at `warden.mjs:55` becomes a measured
  figure or is corrected.
- **FR-008**: Nothing here sends a byte Tervin composed; the Settings row probes `--version` only.
- **Key Entities**: `WardenRunSummary` (FR-001); `CoverageRow { key, test_case_id, requirement_ids,
  latest: { execution_id, started_at, status, error_message?, runner? } | null, quarantined }`
  (an empty `requirement_ids` is `Unlinked`);
  `RequirementCoverageRow { id, title, coverage_status, linked_keys, unlinked_keys }`; `GateRow`
  (013); `TraceStepRow { name, argv, exit, duration, refused_because }`.

## Success Criteria

- **SC-001**: A fresh clone of Warden's remote at a named ref runs `node scripts/warden.mjs
  --dry-run` and `--suite vitest,convert,ingest` green; false today, true once the branches are
  pushed (Changes outside).
- **SC-002**: For any CTRF directory, Tervin's gate row equals `evaluateGate` over the same results
  and policy, by test on three fixtures (all pass, one fail, zero results).
- **SC-003**: No tag on Specs › Traceability, the queue's gate row or Insights draws a word Warden
  did not answer; each carries an execution id or an absence sentence, and `Satisfied` has zero
  hits in `ui/src`.
- **SC-004**: "`click` and `fill` do not" (`warden.config.ts:53`) and "every `click` step below
  fails" (`.warden/cuj/surfaces.yaml:26`) have zero hits by grep; `docs/TESTING.md:34` stands.
- **SC-005**: `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`,
  `pnpm lint`, `pnpm typecheck` green; `cargo fmt` and `cargo clippy` clean.

## Assumptions

- Spec 011 lands `Section`, `Row` and the Insights surface before US4; spec 013 lands the queue and
  `merge_gate_results` before US2's row; spec 023 adds the R and C hops before the test hop.
- Criteria in `.tervin/specs` files are written with Warden's key form; the parser needs no change.
- `warden coverage` answers with Warden's own `contentId` and `computeCoverage`; Tervin pins the
  JSON by test and reimplements neither.

## Changes outside this repository

- warden: push `tervin-reality` and `webdriver-engine` (the owner's call; SC-001).
- warden: `warden gate --reports <dir> [--config <path>] --json`, `report aggregate` minus the PR
  and the post, writing `GateReport` through `toGateReport` (`program.ts:415`).
- warden: `warden coverage --db <store> --json [--key <k>]...` over `getRecentExecutions`,
  `computeCoverage`, `getRequirements` and `getFlakeClassification`, answering each key's linked
  requirement ids, with a `schema` field.
- warden: `AgentOutput` records the endpoint host beside `provider` (`core/src/agent.ts:106-112`).
- warden: the two dashboard defects at `TODO.md:381` (a verdict card printing a whole stack trace;
  6,748 result rows drawn unpaged).

## Decisions for the owner

1. Tervin reads Warden only through two new CLI commands rather than opening the store; the cost
   is that US1, US2 and US4 wait on the warden repository. [NEEDS CLARIFICATION: accept the CLI
   contract, or have Tervin read the SQLite blobs and pin their shape by test?]
2. Insights has no designed coverage or flake panel (D:1356-1368); this spec composes two sections
   and names them a design gap. The alternative is leaving them to Warden's dashboard.
3. Whether a spec 030 `schedule` routine may run the `agent` step unattended: this spec allows it with the
   endpoint named in the note; the alternative refuses the step unless a person is at the pane.
