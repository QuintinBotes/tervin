# Implementation Plan: Orbit inside Tervin

**Branch**: `018-orbit` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/018-orbit/spec.md`, checked against the tree at `2336885` (`plans-001-013-014-015`)
and against Orbit as it is on this machine on 2026-11-15: the `orbit` on PATH is
`/Users/quintinbotes/.claude-work/plugins/cache/quintinbotes/orbit/0.3.1/bin/orbit` (`orbit
--version` prints `0.3.1`), and the sibling checkout `/Users/quintinbotes/Projects/orbit` is on `main`
at `5bd5dff` (2026-11-08, `package.json` 0.3.2). Every Orbit contract below was read in one of those
two, and the plan names which.

## Summary

Orbit stays a separate process. A new `crates/tervin-app/src/orbit.rs` reads the CLI's JSON and
NDJSON and imports no Orbit code (`docs/EXTENSIBILITY.md`: outside tools come in as processes, files
or protocols). Around that reader: "Run with Orbit" runs `orbit doctor --json`, shows a consent sheet
bound to the SHA-256 of `.orbit/config.yaml`, and on a person's press spawns `orbit run --goal -
--repo <root> --mode <m> --foreground --json` with the goal on stdin, follows `orbit timeline <id>
--follow --json`, moves the card with a new `MoveActor::External { tool: "orbit" }`, and writes one
sealed Ledger row per `run` or `resume` child when it exits, actor `External { tool: "orbit" }`, gate
`Ungated` (US2). The report is read once and drawn beside the verdict without ever setting `met_at`
(US3). The Grill is a read-only `task_launch` with `LaunchDraft.purpose = "grill"` whose last message
is parsed as the inquisitor's `questions[]` (US1). US4 is work in the Orbit repository and spec 004.

Owner decision on record (road-to-standard, 2026-11-14): **Orbit runs are started by a person.** No
timer, trigger, automation or agent starts `run`, `resume`, `verify` or `init`; every one is a press
after a sheet that names the command line.

Two of the spec's pieces are owned elsewhere now: spec 032 US3 (T024 to T029) draws Orbit's pending
questions as rows and answers them through `orbit decide`, and spec 032 US4 (T030, T033) adds
`purpose = "clarify"`. This plan supplies the reader 032 waits on (`032 T024: "Starts after 018
FR-001"`) and adds only `"grill"`.

Protected, each covered by one `review-gate.md` (T003): the new IPC commands and the `Trace`,
`LaunchDraft` and `git_diff` reshapes; the new writer of sealed Ledger rows; `MoveActor::External`,
which changes what the board's existing `actor_kind` column may hold; the spawn of a process that
sends the goal and the repository off the machine (a new row in `nothing_leaves_this_machine.rs` if
its scan covers it); and the consent binding over `.orbit/config.yaml`'s digest. No board or
workspace schema step is needed: `actor_kind` and `actor_name` already exist and the Ledger row's
fields are the ones `Run` has.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for the Board card, the launch
modal, History's Runs view, Review and Settings.

**Primary Dependencies**: none new. `.orbit/config.yaml` is read with `serde_norway`, already a
dependency of `block-engine` (`crates/block-engine/Cargo.toml:32`); `tervin-app` either names it in
its own `Cargo.toml` at the same version or calls a `block-engine` reader.

**Storage**: none new in SQLite. The captured timeline is an NDJSON file per Orbit run under Tervin's
data directory (`tervin_core::paths`), referenced from the sealed row's `intent`; the seal covers the
row as it does today and not the file, which the trace says.

**Testing**: unit tests on the parsers in `orbit.rs`; a fake `orbit` shell script on the PATH that
`tervin_core::binaries` resolves, in new `crates/tervin-app/tests/orbit_run.rs`; the ACP fixture peer
from `crates/agent-runtime/tests/acp_session.rs` over a real pipe for the Grill in new
`crates/tervin-app/tests/orbit_grill.rs`; a real temporary repository for the branch and range
checks; fixtures recorded from the real `orbit` 0.3.1, gated behind `TERVIN_LIVE_ORBIT=1`;
`pnpm exec vitest run --maxWorkers=4` for the surfaces.

**Constraints**: only a person's press spawns `run`, `resume`, `verify`, `init`, and only a person's
answer spawns `decide`; `--by` is never passed (032 T026 holds the same); `met_at` is never written
from a report; no Orbit string says "approved", "gated" or "observed"; the transition table gains no
edge; nothing is drawn while `orbit` is `Unproven` as if it were `NotInstalled`.

**Scale/Scope**: one new module, edits to `work.rs`, `lib.rs`, `tervin-work/src/model.rs`,
`git-service/src/model.rs`, one new test file per story, five surfaces, two documents.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | Every Orbit action is drawn as Orbit's report; the trace's tags are Orbit's `category` words and never Tervin's `ran`, `observed` or `refused`; the gate on the row is `Ungated`; `no_orbit_row_claims_a_gate_or_an_observation` holds the strings. |
| II Real-thing testing | Pass with a stated gap | The real `orbit` 0.3.1 is run for every read-only verb; `run`, `timeline`, `report` and `verify` need a run, which only the owner starts, so their fixtures come from a run the owner starts under `TERVIN_LIVE_ORBIT=1` or are written from the source types at `5bd5dff` with that said in the file header (T001). |
| III Consent | Pass | The sheet shows the goal, the command line, the check commands and `install_command` from `.orbit/config.yaml`, and binds Launch to the file's SHA-256; a changed file refuses the spawn. |
| IV Gate integrity | Pass with required review | New sealed-row writer, `MoveActor` arm, IPC commands and reshapes, outbound spawn: T003 before every `[REVIEW]` task. Orbit's own guard answers deny or nothing, and Tervin answers no hook on Orbit's behalf. |
| V No third-party code in process | Pass | `orbit.rs` reads JSON and NDJSON from a child; the vendored `SKILL.md` excerpt and schema are data inside a prompt. |
| VIII Smallest change | Pass | `Actor::External`, `Outcome::Unobserved`, `Gate::Ungated`, `Store::append_run`, `binaries::spawn_name`, `task_launch` and 032's question rows are reused as they are. |

## Spec claims checked against the tree

Verified by symbol at `2336885`: no Orbit code (`grep -rli orbit crates/*/src ui/src` finds nothing);
the adapters are `acp`, `claude`, `codex`, `local` (`crates/agent-runtime/src/`);
`Actor::External { tool }` (`crates/block-engine/src/run.rs:68`), already written by
`crates/tervin-app/src/mcp_server.rs` and `ledger.rs`, drawn `<tool> (self-reported)`
(`ui/src/surfaces/runs/useRuns.ts:17`); `Gate::Ungated` and `Outcome::Unobserved` (`run.rs:151, 204`);
`Store::append_run` (`crates/block-engine/src/store.rs:1901`); `MoveActor` is `Person | SpecApproval
| Verdict | Agent { runtime_id } | Unknown { stored_kind, stored_name }` with `from_columns`
(`crates/tervin-work/src/model.rs:210, 267`); `GateKind` is `Spec | Plan | Pr`
(`crates/tervin-core/src/work.rs:187`); `DeadlineKind::NothingWaiting` (`model.rs:423`); `Criterion
{ id, task_id, text, test_name, met_at }` (`model.rs:187`); `Task.branch` (`model.rs:158`); board
`SCHEMA_VERSION` 5 (`crates/tervin-work/src/store.rs:53`); `LaunchDraft` with no `purpose`
(`crates/tervin-app/src/work.rs:3400`); `preview_launch`, `launch_prompt`, `attempt_launch`,
`task_launch` (`work.rs:3533, 3794, 3832, 4087`); `read_run_trace` and `Trace` (`work.rs:784, 838`);
registered `run_list`, `run_trace`, `spec_resolve_question`, `task_launch`, `task_criteria_set`,
`task_verdict`, `gate_answer` (`crates/tervin-app/src/lib.rs:1158-1197`); `SpecSummary.open_questions`
(`ui/src/lib/api.ts:4554`); `binaries::locate`, `spawn_name`, `run_briefly_for_status`
(`crates/tervin-core/src/binaries.rs:232, 282, 529`); `DiffMode` is `Unstaged | Staged | WorkingTree`
(`crates/git-service/src/model.rs:236`).

### Orbit's contract, checked

Against the installed 0.3.1 (`--help` of each verb and `orbit help exit-codes`) and the source at
`5bd5dff`:

- `run --goal <text|-> [--mode] [--foreground | --detach]`, `--repo` and `--json` on every verb: as
  the spec says. The `started` line `{type: "started", run_id, mode}` (plus `environment` when set) is
  at `src/cli/commands/run.ts:84` and in the 0.3.1 bundle; the detached object `{run_id, state, mode,
  detached, service_running}` at `:75`.
- `status --json` is `{runs: [{id, state, paused, cancel_requested, mode, goal, created_at,
  last_progress_at}], controllers}` (`status.ts:226-227`).
- `timeline <id> [--follow] [--last n] [--all] [--json]`; the follow stops "until the run ends or
  blocks"; `TimelineEntry` and the 17 `TimelineCategory` words are exactly as the spec quotes
  (`src/observability/timeline.ts:15-52`).
- `questions <id> [--all] [--json]` and `questions --pending [--quiet] [--json]`; `--pending --json`
  is `[{run_id, state, questions}]` (`decide.ts:170`); `QuestionRecord` is as quoted
  (`src/inquisition/store.ts:42-61`).
- `decide <run> <q> <answer...> [--by]`: the help shows `<answer...>`, and `-` reads stdin in source
  (`decide.ts:80`) and in the 0.3.1 bundle. The reply holds `decision_id` and `open_questions`
  (`:103`).
- `report <id> [--interim] [--json]`: `schema: 'orbit.final/1'`, `revision.branch: string | null`,
  `revision.candidate_ref` (`src/controller/report.ts:65, 111, 113`).
- `verify [run-id] [--json]`, with `fail_reasons`, `incomplete_reasons`, `unverified`
  (`verify.ts:148-150`).
- `doctor --json` is `{repo, ok, counts, checks[{id, area, status: pass|warn|fail, summary, details,
  missing, fix}]}` (`doctor.ts:63-81`): a superset of the spec's `{ok, checks[{id, status, fix}]}`.
- `resume <id> [--foreground | --detach] [--force]`; `init`.
- Exit codes 0, 1, 2, 3, 4, 5, 7, 10, 11, 12, 13, 14, 15, 20 as the spec lists; `orbit help
  exit-codes` prints the same table.
- Candidates under `refs/orbit/<run>/candidates/<seq>` (`src/evidence/candidate.ts:50`).
- `InquisitorQuestion` is as quoted (`src/contract/model-outputs.ts:199-210`);
  `schemas/inquisitor-output.schema.json` is at the repository root and not in the plugin (the 0.3.1
  cache has no `schemas/`), so Tervin vendors it. The procedure is `skills/inquisition/SKILL.md`
  steps 1 to 5 in the 0.3.1 cache.
- Workers start with `--setting-sources ''` and `--strict-mcp-config` (`src/adapters/claude.ts:536-538`).
- G39 is still listed as a blocker (`docs/gaps.md:85`).

### Already built

- The Ledger's vocabulary for this feature: `Actor::External`, `Gate::Ungated`,
  `Outcome::Unobserved`, the "(self-reported)" label in Runs.
- `binaries` resolution with its four `Located` arms; `toolchain.rs` already maps `Unproven` to
  "unknown" rather than "not installed".
- The read-only launch half for Claude: `LaunchConfig.disallowed_tools` reaches the Claude adapter as
  `--disallowed-tools`.
- None of the spec's own work: no `orbit.rs`, no `purpose`, no `MoveActor::External`, no Orbit rows
  anywhere in the interface.

### Where the spec is wrong or stale

1. **The `orbit` on PATH is 0.3.1, not 0.2.2**, and the owner's checkout is `main` at `5bd5dff`
   (0.3.2), not `fix/dotnet-env-denial-order` at `7fce52f`. The verbs and fields the spec uses are
   present in both.
2. **`feat/108-muse-reviewer` is gone and Muse is on `main`**: `src/adapters/muse.ts` and
   `muse-events.ts` exist at `5bd5dff`. US4's merge half is done; the hook half is not
   (`plugin/hooks/hooks.json` still uses `"command": "node"` with `"args"`).
3. **The Claude flag is `--disallowed-tools`** (`crates/agent-runtime/src/claude/mod.rs:460-462`),
   not `--disallowedTools`; `LaunchConfig.disallowed_tools` is at `runtime.rs:289`.
4. **Line numbers drifted**: `task_launch` is `work.rs:4087` (spec `:4047`), `LaunchDraft` `:3400`, the
   IPC rows `lib.rs:1158-1197`, `SpecSummary.open_questions` `api.ts:4554`.
5. **FR-006 names the wrong test.** `every_status_has_a_row_so_a_move_is_never_undefined`
   (`crates/tervin-work/src/status.rs:576`) is about the transition table; the test a new `MoveActor`
   arm extends is the one over `MoveActor::from_columns` (`model.rs:267`).
6. **"Timeline entries are trace rows of the run's sealed row" has no place to land.** `read_run_trace`
   builds a trace from the row's Block and its Thread's events only (`work.rs:838-867`); an Orbit run
   has neither. `Trace` needs a `reported` field read from the captured NDJSON (an IPC reshape). A row
   is written once, when the child exits, so a live run has no Runs row; its live view is the card and
   the follower.
7. **"Changes reads `revision.base..revision.candidate`" needs a diff mode that does not exist.**
   `git_diff` takes `DiffMode` with three working-tree modes; a commit range is a new arm in
   `git-service` and a reshape of `git_diff`.
8. **Two pieces are owned by 032 now**: Orbit question rows and `orbit decide` (032 US3, T024 to
   T029), and `purpose = "clarify"` (032 T030, T033). 001's Open-question row is 032's
   `OpenQuestion.tsx` (032 T015).
9. **Settings is one page under 048**, not 016's stacked page; doctor rows land in its Agent tools
   section (048 T089). Runs is a view in History (048 T022), and "Needs your answer" is Agents'
   "Waiting on you" (048 T063).

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| Card menu rows "Grill this Task", "Run with Orbit", pill words, `$cost` meta | Board card (048 T060) | 4 |
| Orbit consent sheet, Grill prompt | `LaunchModal` on Dialog (048 T067) | 4 |
| An Orbit question waiting on a person | Agents, "Waiting on you" (048 T063) | 4 |
| Open question and Assumed sections | Specs view inside Board (048 T061) | 4 |
| Verdict sub and note, "orbit:" beside a criterion, Verify with Orbit, Changes by range | Review (048 phase 5) | 5 |
| Runs row and the trace "as reported by orbit" | History, Runs (048 T022, T080) | 6 |
| Doctor rows, version, binary arm | Settings, Agent tools (048 T089) | 6 |

## Open questions

Spec decisions, each with this plan's default:

- **Q1 (Decision 1)** Offer `autonomous-delivery` and `release`? Default: no; `supervised` and
  `autonomous` only, the others stay a terminal command. T033.
- **Q2 (Decision 2)** The two menu rows, the consent sheet, Verify with Orbit, Assumed, the "orbit:"
  column and the inbox row are not drawn by 048's pack. Default: composed, listed in 048's
  `seen.md`. T034.
- **Q3 (Decision 3)** Does Orbit's Codex review count as the review gate, or does 020 run regardless?
  Default: 013's queue decides per queue; both drawn as reported. T035.
- **Q4 (Decision 4)** Approve and merge on a report with `revision.branch: null`. Default: cut
  `task/<key>` at `revision.candidate` on the person's press, named on the verdict sheet. T031.
- **Q5 (Decision 5)** Does `orbit verify` FAIL or INCOMPLETE refuse Approve and merge? Default:
  refuses, the reasons as the refusal. T032.
- **Q6 (new)** Where an Assumed item lives, since 032's tables have no `overturned_at`. Default: no
  storage; the Assumed section is re-read from the Grill Thread's last message, and Overturn files the
  item as an open question row through 032. T036.

## Project Structure

### Documentation (this feature)

```text
specs/018-orbit/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T003
└── tasks.md
```

### Source Code (repository root)

```text
crates/tervin-app/src/orbit.rs                   # NEW: parsers, doctor, preview, launch, follow, report, verify
crates/tervin-app/assets/orbit/                  # NEW: vendored SKILL.md procedure and inquisitor schema, commit named
crates/tervin-app/src/{work,lib}.rs              # LaunchDraft.purpose, Trace.reported, commands registered
crates/tervin-work/src/model.rs                  # MoveActor::External { tool }
crates/git-service/src/model.rs                  # DiffMode range arm
crates/tervin-app/tests/{orbit_run,orbit_grill,task_launch,nothing_leaves_this_machine}.rs
crates/tervin-app/tests/fixtures/orbit/          # recorded CLI outputs
ui/src/surfaces/{board,agents,specs,history,runs,review,settings}/, ui/src/components/LaunchModal.tsx, ui/src/lib/{api,strings}.ts
docs/ARCHITECTURE.md, docs/AGENTS.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| Five of 39 tasks blocked on other specs, six on the owner | Question rows are 032's, the routed host 002's, Codex and Muse gates 027's and 003's, per-host plugin rows 004's | A second question row or decide path here would be a second copy, which `CLAUDE.md`'s one-list rule forbids |
| A captured NDJSON file outside the seal | A row is never updated and the timeline arrives over minutes | Writing one row per timeline entry would make Orbit's self-report look like Tervin's record |
