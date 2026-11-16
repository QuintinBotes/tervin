# Implementation Plan: What Tervin takes from SCF

**Branch**: `023-forge` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/023-forge/spec.md`, checked against the tree at `2336885` (`plans-001-013-014-015`),
and against Swarm Code Factory (SCF) at `~/Projects/forge`: `origin/main` at `363b6b8` (2026-11-15),
the checked-out branch `roadmap/235` at `3163851`, `pyproject.toml` version `0.1.0`.

## Summary

This spec is Tervin with SCF absent. It ports three SCF designs, reimplemented and never copied:
requirement-to-test traceability, requirements and criteria carrying ids, and an in-toto Statement over
a run's facts. The work is a grammar addition to `crates/block-engine/src/spec_file.rs` (`R<n>:`,
`C<n>:`, `(for: ...)`) with two shared types in `tervin_core::work`; one pure function in a new
`crates/tervin-work/src/traceability.rs`; a non-blocking `traceability` finding kind; the Traceability
panel in the Specs view (US1, US2); a `spec_criterion` column on `task_criteria` and criteria on a
proposed plan row (US3); and `run_trace_statement`, an unsigned in-toto v1 Statement copied beside
"Copy as Markdown" (US4).

Nothing here opens a connection to SCF, spawns `forge-cli` or `scf-cli`, or reads a token (FR-011).
Reading SCF's board, following a SCF run and offering SCF's MCP server are spec 042, which has a
spec only; no task here duplicates one of its stories.

Protected, each covered by one `review-gate.md` (T002): the board schema step for
`task_criteria.spec_criterion`; the IPC reshapes (`CriterionDraft.spec_criterion`,
`ProposedTask.criteria`, `SpecDetail.requirement_rows` and `.trace`, the `traceability` finding kind)
and one new command (`run_trace_statement`). The ledger's seal is read and never written: the
statement reads `read_run_trace` as the Markdown copy does, and `disclosure.rs` is not touched. No
outbound network call is added.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for the Specs view and Runs.

**Primary Dependencies**: none new. The statement is built with `serde_json`, already a dependency.

**Storage**: board schema: `task_criteria.spec_criterion TEXT NULL`, one step at the next free
`SCHEMA_VERSION` when it lands (today 5, `crates/tervin-work/src/store.rs:53`). Specs 002, 012 and 030
also want a step; a shipped step is never edited. No workspace schema change; the ledger is read only.

**Testing**: inline unit tests in `spec_file.rs`, `traceability.rs` and `work.rs` (the statement
renderer); a new `crates/tervin-app/tests/traceability.rs` with a real board file and a temporary
repository holding `.tervin/specs/t.md`; `crates/tervin-app/tests/board_tasks_and_the_plan_gate.rs` for
proposed criteria; `ui/src/surfaces/specs/specs.files.dom.test.tsx` and
`ui/src/surfaces/runs/runs.dom.test.tsx`; `pnpm exec vitest run --maxWorkers=4`.

**Constraints**: `traceability::rows` does no I/O; the test hop is an observation or it is `Open`, never
a synthesised path (the one SCF design this spec corrects, `traceability.py`'s `satisfied`); the word
`Satisfied` is never drawn; no statement carries a `signatures` key or the word "signed"; `spec_file.rs`
stays inside `no_route_here_writes_or_runs_anything`.

**Scale/Scope**: one new module, edits to `spec_file.rs`, `tervin-core/src/work.rs`,
`tervin-work/src/{model,store,lib}.rs`, `tervin-app/src/{work,lib}.rs`, `ui/src/lib/api.ts`, two
surfaces, `docs/ARCHITECTURE.md`, and one line in the v3 source spec.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | The tag is the last hop's observed state; `Met` names its recorder; `Observed passing` only with a Warden execution id; the statement says unsigned and "This is not a signature". |
| II Real-thing testing | Pass | A real board file and a real temporary repository for the spec read, the criteria link and the plan filing; the statement parsed as JSON from a sealed fixture row in a real ledger store. |
| III Consent | Pass | The statement leaves only through the clipboard on a press, as the Markdown copy does; nothing is sent anywhere. |
| IV Gate integrity | Pass with required review | One schema step, four IPC reshapes, one command: T002 before every `[REVIEW]` task. The seal is read, not changed. |
| VII One list | Pass | One `Requirement` and one `SpecCriterion` type in `tervin_core::work`, filled by `spec_file.rs` and by 001's `speckit.rs`; one test key spelling shared with `.warden/requirements.yaml`. |
| VIII Smallest change | Pass | `read_run_trace`, `Trace`, `lib/clipboard.ts`, `Finding` and `plan_gate_approve`'s transaction are reused as they are. |

## Spec claims checked against the tree

Verified by symbol at `2336885`.

### Already built

- **The criterion convention without ids**: `spec_file::Criterion { text, met, test_name }`
  (`crates/block-engine/src/spec_file.rs:109`), `(test: ...)` read from the line (module note at `:44-47`,
  splitter at `:402`), Requirements joined into one string (`:315`), `Frontmatter` (`:97`).
- **Validation with non-blocking findings**: `Finding { kind, message, blocks_approval }`
  (`crates/tervin-app/src/work.rs:505`), kinds `frontmatter, section, question, file, identity`;
  `spec_validate` (`:1032`).
- **Task criteria**: `tervin_work::model::Criterion { id, task_id, text, test_name, met_at }`
  (`crates/tervin-work/src/model.rs:187`), table `task_criteria` (`store.rs:847`), `CriterionDraft`
  (`work.rs:635`), `task_criteria_set` (`work.rs:1117`).
- **The trace copy**: `Trace` (`work.rs:784`), `TRACE_EVENT_LIMIT = 1000` (`:798`), `read_run_trace`
  (`:838`), `render_run_trace_markdown` (`:872`), `run_trace_markdown` (`:964`, registered in
  `lib.rs:1160`), `runTraceMarkdown` (`api.ts:1690`); Runs reads "The clipboard refused the trace." on a
  refused write (`runs.dom.test.tsx:203`).
- **The seal's own words**: `run.rs:35` "tamper-evident, not tamper-proof, and it is not signed";
  `disclosure::run_row` (`disclosure.rs:306`) withholds `task_id` and `spec_hash`.
- **A home for the shared types**: `crates/tervin-core/src/work.rs` exists.

### Not built

None of US1 to US4: no `traceability` anywhere in `crates/*/src` or `ui/src` (the two hits are comments
about table rows, `glow.css:1850`, `Table.tsx:14`); no `req_refs`, `spec_criterion`,
`run_trace_statement` or in-toto string; no `crates/tervin-work/src/traceability.rs`; no
`crates/block-engine/src/speckit.rs` (spec 001 T004 adds it). `ProposedTask` is `{ title, body }`
(`work.rs:745`). The board is at schema 5.

### Where the spec is wrong or stale

1. **Line numbers moved.** `approve_plan_gate` is `work.rs:3198`, not `:3176`;
   `no_route_here_writes_or_runs_anything` is `workspace_dir.rs:1903`, not `:1785`; `SealedRun` is
   `api.ts:1620`, not `:1585`; `SpecCriterion` is `api.ts:4589` and `SpecDetail` `:4620`, not `:4554` and
   `:4585`. `work.rs:798` is `TRACE_EVENT_LIMIT` itself, which is what bounds `read_run_trace`; the
   spec's sentence is right, its wording reads as if `:798` were the reader.
2. **The retired API sketch runs to `:188`**, not `:185`: `GET /api/board` is
   `2026-09-01-tervin-v3-source-spec.md:188`. FR-010's edit covers `:178-188`.
3. **Specs and Runs are no longer surfaces** under spec 048: the Specs view sits inside Board (048 T023,
   redrawn by T061, phase 4) and Runs is a view inside History (048 T022, redrawn by T080, phase 6). The
   panel and the statement action land in those views.
4. **Spec 019 has a spec only**, so US1's Warden half (`TestAnswer`) has no reader to call. Spec 001 has
   a plan and tasks; its T004 (`fr_and_sc_lines_are_requirements_with_ids`) does not name `req_refs` and
   no 001 task writes `spec_criterion` from a `tasks.md` line, which the spec's Assumptions already say.
   001 T036 waits on this spec's US1.
5. **US3 has no interface of its own.** The spec gives `spec_criterion` no editor: it arrives through a
   proposed plan's drafts or through 001's import, and the existing `planGateApprove` and
   `taskCriteriaSet` callers carry the new field. No new caller is needed for `ipc.registered.test.ts`.

### SCF read on 2026-11-15, and drift since `b178e7d`

Treated as data. `b178e7d` is an ancestor of `origin/main`; six commits follow it there (`3b90926`,
`45521e4`, `afa6c42`, `25d9d10`, `63fcc92`, `363b6b8`): roadmap and status documents, a container and
Kubernetes spec, a Temporal workflow engine and the red-team scan bound to it. `git diff b178e7d
origin/main` over the ported files (`forge_spec/traceability.py`, `criteria.py`,
`forge_contracts/attestation.py`, `dtos.py`) and the connected-mode files (`cli_remote.py`,
`routers/run_events.py`, `forge_contracts/run_events.py`) is empty. So the ports are unchanged, and
`build_traceability` still sets `satisfied = bool(acceptance_ids and task_refs and test_refs)`.

- **The rename has not landed.** `origin/main`'s roadmap records it as decided on 2026-11-15 (D6, issue
  `#248`, "after #170 has landed"). No `scf_api`, `scf-cli` or `swarm-code-factory` identifier exists in
  code. `forge-cli` is still the entry point (`apps/api/pyproject.toml:72`, now
  `forge_api.cli:main`, which registers `cli_remote`'s four parsers); `SCHEMA = "forge.cli/v1"`,
  `DEFAULT_TOKEN_ENV = "FORGE_TOKEN"`, `FORGE_URL`, exits `0`, `2`, `3`. Per the owner's 2026-11-14
  decision these names are kept as read until the renamed repository says otherwise; this spec uses
  none of them.
- **Neither `scf-cli` nor `forge-cli` is on this machine's PATH** (`which`, 2026-11-15). This spec needs
  neither, so no task is blocked on the tool.
- **One precision for spec 042**: the CLI envelope's `observed_by` is the server's base URL
  (`cli_remote.py`, `"observed_by": base`), while a `RunEvent`'s is the literal `"forge"`. The spec's
  Context lists both envelopes correctly by field; 042 should not read one for the other.

## Overlap with spec 042

None in tasks. 042 owns the `forge-cli` read, a SCF run drawn as a Thread, SCF's MCP server offered to
ACP agents, and every row in `nothing_leaves_this_machine.rs` for SCF. This plan adds one guard, T029,
that holds FR-011 by scanning this spec's own files for `forge-cli`, `scf-cli`, `FORGE_` and `SCF_`.

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| Traceability panel, its empty sentence, `Open` and `Met` tags | Specs view inside Board (048 T061) | 4 |
| "Copy as in-toto statement" beside "Copy as Markdown", its sentence | Runs view inside History (048 T080) | 6 |

## Open questions

Owner decisions, each with this plan's default. Decisions 6 and 7 are not reopened: the owner decided
on 2026-11-14 that SCF is read through `forge-cli` (or `scf-cli`) and its event stream with the token
named by an environment variable and never stored, and that is spec 042's to build.

- **Q1 (Decision 3, FR-007)** Is a person's recorded tick a tag (`Met`) or only a sub under 019's five
  words? Default: `Met`, sub naming `task_criteria_set`. T031.
- **Q2 (Decision 1)** Three SCF rows have no owner spec (MCP gateway rules, replay cassettes, `unpriced`
  cost). Default: left recorded in this spec's table, no task here. T032.
- **Q3 (Decision 4)** Port, or consume when connected? Default: (a), keep the ports; 023 is the absent
  half. T033.
- **Q4 (Decision 5)** Specs 012 to 014 in connected mode? Default: (a), SCF is a read-only view beside
  Tervin's board until a write seam is merged on SCF's `main` (none is at `363b6b8`). T034.
- **Q5 (Decision 8)** Answering SCF's approvals and running as its runner? Default: nothing is built
  against seams 4 and 5 until merged on SCF's `main`. T035.
- **Q6 (new)** The statement action has no design slot (ruling 4). Default: composed from the
  component sheet beside "Copy as Markdown" and listed in 048's `seen.md`. T036.

- **Q7 (Decision 2)** Relicensing SCF's Apache-2.0 code into this MIT tree. Default: unanswered and
  nothing copied; no task waits on it while FR-001 holds. T030.

## Project Structure

### Documentation (this feature)

```text
specs/023-forge/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T002
└── tasks.md
```

### Source Code (repository root)

```text
crates/tervin-core/src/work.rs              # Requirement, SpecCriterion
crates/block-engine/src/spec_file.rs        # R<n>:, C<n>:, (for: ...); Criterion becomes SpecCriterion
crates/tervin-work/src/traceability.rs      # NEW: rows(), TraceRow, TestAnswer; pure
crates/tervin-work/src/{lib,model,store}.rs # Criterion.spec_criterion, one schema step
crates/tervin-app/src/work.rs               # traceability findings, SpecDetail.trace, drafts, statement
crates/tervin-app/src/lib.rs                # run_trace_statement registered
crates/tervin-app/tests/{traceability,board_tasks_and_the_plan_gate}.rs
ui/src/lib/api.ts, ui/src/surfaces/specs/{SpecFiles.tsx,useSpecs.ts}, ui/src/surfaces/runs/{RunTrace.tsx,useRuns.ts}
docs/ARCHITECTURE.md, docs/superpowers/specs/2026-09-01-tervin-v3-source-spec.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| Four tasks blocked on other specs (T013, T014, T021, T028) | The Warden tag is 019's reader; spec-kit ids and the import are 001's; red-team is 012's | Reading Warden's store or `FR-###` lines here would be a second reader of each, which the one-list rule forbids |
| `spec_file::Criterion` moves to `tervin_core::work::SpecCriterion` | `tervin-work` depends on `tervin-core` only, and `traceability::rows` must take both readers' output | A copy of the type in `tervin-work` would be two shapes for one criterion |
