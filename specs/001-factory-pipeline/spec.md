# Feature Specification: Tervin as the factory surface

**Feature Branch**: `001-factory-pipeline` | **Created**: 2026-11-03 | **Status**: Draft
**Input**: "Show me a plan and specs for every single thing as GitHub issues using speckit ...
build a proper factory ... Tervin is the main surface and terminal." Rewritten 2026-11-03 against
commit `f4d0a10`; every path below was read in that tree on that day.

## Context

The factory is one loop driven, watched and gated from Tervin: spec-kit `spec.md` ->
`/speckit-clarify` -> `plan.md` with its Constitution Check -> `tasks.md` -> GitHub issues ->
Board Tasks, one per T-id -> route (002) -> launch on Claude, Codex or Muse (003, 027) in a
worktree or container (008) -> gates: tests, Warden (019), review-voice (020), circuit-breaker
(022), Orbit (018), Unknot (021) -> verdict -> merge queue (013 US2) -> PR (013 US5 over 015 US1).
Every step is a row on the card and a row in the Ledger naming who observed it, except the verdict,
which is a person's decision recorded in `verdicts` outside the seal (ruling AF,
`crates/tervin-work/src/store.rs:909-920`).

**Spec-kit as installed.** 1.3.0 with skills (`.specify/init-options.json:2-9`); `claude` and
`codex` integrations, Codex in `--skills` mode (`.specify/integration.json:4-7, 15`); the GitHub
extension with no hooks (`.specify/extensions.yml:1-5`). Ten `speckit-*` skills under
`.claude/skills/`, nine under `.agents/skills/`: `speckit-github-taskstoissues` is Claude's only. No
git extension, so `/speckit-specify` cuts no branch and every `**Feature Branch**` line is a label.
`.specify/feature.json` is absent and gitignored (`.specify/.gitignore:6`); it is one pointer per
checkout, written by every script that resolves a feature unless `SPECIFY_FEATURE_NO_PERSIST=1`
(`.specify/scripts/bash/common.sh:172-178, 192-200`). `specify` is not on PATH (2026-11-03) and
nothing below needs it. Muse Code 1.4.14 answers `muse skills list --source project --workspace
<root> --json` with no skills and one diagnostic, `project-skills-untrusted` on `.agents/skills`
(run 2026-11-03 and again 2026-11-04); `muse skills import --from claude --dry-run --json` reads
`~/.claude/skills`, the user-level directory, not this repository. Claude Code 2.1.318 (it updates
itself; 2.1.317 on 2026-11-03), codex-cli 0.163.0, gh 2.100.0, read 2026-11-04.

**The grammar Tervin parses.** A task line is `- [ ] T### [P]? [US#]? description with path`
(`.claude/skills/speckit-tasks/SKILL.md:151-166`); `/speckit-implement` ticks it `[X]` and counts
`[x]` too (`.claude/skills/speckit-implement/SKILL.md:68-69, 175`). Dependencies have no marker:
phase order (`## Phase N`, `.specify/templates/tasks-template.md:48, 58, 77`), `**Checkpoint**:`
lines (`:73, 99`) and a `(depends on T012, T013)` tail (`:94`). `/speckit-converge` appends
`## Phase N: Convergence` items `- [ ] T042 <text> per <source-ref> (<gap-type>)` and never
renumbers (`.claude/skills/speckit-converge/SKILL.md:215-231`); ids are `T\d{3,}`, a floor
(`.claude/skills/speckit-github-taskstoissues/SKILL.md:67`). `spec.md` has no YAML frontmatter:
bold header lines under an H1 (`.specify/templates/spec-template.md:1-9`), `[NEEDS CLARIFICATION:
...]` markers (`:98-99`); `/speckit-clarify` adds `## Clarifications`, `### Session YYYY-MM-DD`,
`- Q: <question> → A: <answer>` (`.claude/skills/speckit-clarify/SKILL.md:187-189`). The github
skill titles `T001: <description>` and dedupes per repository on a bare `\bT\d{3,}\b`
(`speckit-github-taskstoissues/SKILL.md:67-70`), so every feature's `T001` after the first is
skipped; body and labels are unspecified.

**The tree reads a different format today.** `crates/block-engine/src/spec_file.rs:1-12` reads
`.tervin/specs/<slug>.md`: YAML between `---` fences (`:69`), five headings (`:83-91`), every other
line kept in `ParsedSpec::raw` (`:153-159`). `spec_list` reads only `<project>/.tervin/specs/`
(`crates/tervin-app/src/work.rs:40, 89-93, 975-979`; `ui/src/surfaces/specs/useSpecs.ts:52`). This
repository tracks no `.tervin/` file, so its Specs surface is empty and its 33 `specs/NNN-*/`
directories (untracked at `f4d0a10`; on 2026-11-04 some are still the unfilled template) are
invisible to it. The guard
`no_route_here_writes_or_runs_anything` (`crates/block-engine/src/workspace_dir.rs:1785`) scans
`spec_file.rs` already.

**The board.** `Spec` is keyed `(project_root, slug)`, `declared_id` never a key, ruling R16
(`crates/tervin-work/src/model.rs:45-79`). `Task` carries `key` (`TERV-1` style, `:148`), `spec_id`
(`:145`), `branch` (`:158`), `thread_id` (`:171`), no T-id and no issue number; `Criterion { text,
test_name, met_at }` (`:187-194`). `SCHEMA_VERSION` is 5 (`crates/tervin-work/src/store.rs:53`);
verdicts are a table outside the seal, ruling AF (`:909-920`). `GateKind` is `Spec | Plan | Pr` and
names a human decision (`crates/tervin-core/src/work.rs:176-190`). The Ledger's `Gate` is
`EnforcedAllow | EnforcedDeny | EnforcedUnanswered | Observed | Ungated`
(`crates/block-engine/src/run.rs:134-146`); a `SealedRun` carries `task_id` and `spec_hash` in the
chain (`ui/src/lib/api.ts:1592-1593`). Registered IPC: `spec_list`, `spec_resolve_question`,
`task_launch`, `task_create`, `task_criteria_set`, `plan_gate_approve`, `task_verdict`,
`gate_answer` (`crates/tervin-app/src/lib.rs:1165-1184`). `task_launch` (`work.rs:4047`) cuts
`task/<key>` (`:3708`) as a worktree outside the project (`crates/tervin-core/src/paths.rs:52-54`);
Send back carries its note into the next prompt (`work.rs:3733`). No GitHub code and no
`crates/tervin-connect` exist: 015 US1 builds them (`specs/015-connect-identity/spec.md:8-9`). No
merge queue exists (grep `merge_queue|MergeQueue` over `crates/*/src ui/src` is empty): 013 US2
names it (`specs/013-review-in-full/spec.md:152`). `task_create` has one production caller,
Duplicate (`ui/src/surfaces/board/useBoard.ts:738`); both creating feet refuse with a sentence
(`:229-242`). Two open items are this spec's: filing a Task with its criteria in one call, and a
writing command that takes the project root it was invoked for (`docs/superpowers/TODO.md:188-189`).
The plan titles spec issues `[NNN]` under `[000]` and puts 001 in wave 0 under Claude
(`docs/superpowers/plans/2026-11-03-v3-factory-plan.md:3-4, 36, 53`); issues #96 to #121 sit under
#122 (`TODO.md:23`).

## Design authority

Pixel authority is `docs/superpowers/specs/assets/claude-design/Tervin.dc.html` at `adfdf4a`;
`D:n` is a line in it. Blurbs: Specs D:1266, Runs D:1267, Review D:1269.

- **Specs rows** D:1315-1320: mono `main` = path, `sub` = title, mode, profile, `tag` = status
  word in the `ST` colour (D:483-491), `meta` = "N open questions" while any is open, else
  "N of M criteria", else "no criteria written". Empty list keeps the product's "No Specs in this
  project yet." (no design empty text; a gap). A `spec.md` still equal to the template draws
  `tag` "Draft" and `sub` "template not filled in".
- **Open question** D:1321-1322: one amber section per open question with Resolve. Its sub
  "Answer it here and the spec moves to approved." is false of the tree (`spec_approve` is a
  separate press naming the on-disk text) and reads "Answer it here. Approve names the text on
  disk once nothing is open." (ruling 14). Its fields are in Key Entities, reused by 018, 024,
  025 and 032. **Proposed tasks, plan gate** D:1323-1329 is 012 US1's (`SpecFiles.tsx:451-464`).
- **Traceability** D:1330-1334: `R -> C -> Task -> test`. This spec supplies the R hop (FR- and
  SC- ids) and the Task hop; the test hop and its tags are 019's and 023 US1's. Tags read "Met",
  "Open" or "Observed passing", never "Satisfied".
- **Board** D:102-106 header, D:130-154 card, D:156 foot, D:770-774 columns, D:775 edges, D:797
  the only trace of a New task sheet. Card meta D:143 `elapsed  N files  tests  $cost  Port N`,
  each element present only when measured: elapsed from the `in_progress` transition, files from
  the worktree's diff stat, tests from a `TestSummary` (`api.ts:38`), cost from `cost.updated`
  (`crates/tervin-core/src/events.rs:512`), Port from `Task.port`. Menu reason D:823-824 reads
  `SpecSummary.open_questions > 0`. The refused-drop sentence D:128 carries US2's dependency.
- **Launch modal** D:416 (560 wide, radius 16, padding 20), D:443 branch row, D:446 "Require
  approval before merge" drawn on and locked with the host's sentence beneath, because every
  launch requires a verdict today (`docs/superpowers/TODO.md:194`).
- **Review**: Verdict D:1370-1372; Merge queue D:1380-1385, whose rows 013 US2 owns and whose
  conflict and failed-merge states are a design gap drawn as pill `stopped` with git's message;
  Other tabs D:1386, "Launchpad, dispatch an issue into a Task", the one slot for issue dispatch
  (`ui/src/surfaces/review/useChanges.ts:23` already has the tab).
- **Runs trace** D:1346-1354: tags `read`, `ran`, `refused`, `observed`, `handoff`; a gate run is
  a `ran` row whose `meta` is the exit code and duration Tervin observed.
- **Composed, no pixel authority** (ruling 4): the New task sheet (a Glow `Modal` at D:416's
  geometry), the Launchpad list and the issue consent sheet, each built from `Components.dc.html`
  rows and named a design gap for the owner to draw. The per-host skill rows in Settings are 004
  US3's.

## User Scenarios & Testing

### User Story 1 - Spec-kit features on the Specs surface (Priority: P1)

`spec_list` gains a second source, `specs/NNN-*/spec.md`, read by a new
`crates/block-engine/src/speckit.rs` (named in `docs/ARCHITECTURE.md` in the same commit, which
`docs.cratemap.test.ts` requires). It reads the bold header lines, the stories and their priority,
`FR-###` and `SC-###` lines as requirements with ids, `[NEEDS CLARIFICATION: ...]` markers as open
questions, `## Clarifications` bullets as resolutions, and keeps every other line in `raw`
(`spec_file.rs:153-159`'s rule). `SpecSummary` gains `source: "tervin" | "speckit"` and
`companions: { plan, tasks, checklists }`, each `present | absent`; `.tervin/specs` stays the first
source. A spec-kit Spec's criteria are its `SC-###` lines, none met until a person or an observed
test marks one, so a fresh row reads "0 of N criteria".

**Independent Test**: point `speckit::parse` and `spec_list` at this repository: one row per
`specs/NNN-*/` directory with `source: speckit`, a `spec.md` still equal to the template reading
"template not filled in" and every other titled from its H1; every `[NEEDS CLARIFICATION` marker is
one open question; `specs/` is byte-identical afterwards; `no_route_here_writes_or_runs_anything`
scans `speckit.rs` and stays green.
1. **Given** a cloned repository with `specs/`, **When** Tervin opens it, **Then** each feature is a
   row in the D:1316 shape, readable in full, and nothing in it can act: only a launch acts, and
   the launch modal shows the prompt before sending.
2. **Given** a feature without `plan.md`, **Then** its companions line reads "no plan yet", never
   an empty panel; a marker with no `- Q: ... → A: ...` bullet stays open whatever else is written.

### User Story 2 - tasks.md becomes Board Tasks (Priority: P1)

Each task line becomes a Task keyed `(project_root, feature dir, T-id)`: `tasks` gains
`speckit_feature TEXT` and `speckit_task_id TEXT`, unique with `project_root`, under this spec's own board schema step, the next free `SCHEMA_VERSION` when it lands (plan
plus adversarial review, Constitution IV). `Task.key` stays minted (`model.rs:131-134`); the card's
description (D:137) opens `[NNN] T012 [US1]`. The line regex is
`^\s*- \[( |x|X)\] (T\d{3,})( \[P\])?( \[US\d+\])? (.+)$`, phase from the nearest preceding
`## Phase` heading, an optional `(depends on T\d{3,}(, T\d{3,})*)` tail, and the Convergence tail
`per <source-ref> (<gap-type>)` parsed, not raw. A `[US#]` takes its story title and Independent
Test from `spec.md`. A Task may not move to `in_progress` while a Task it depends on, by tail or by
an earlier phase that is not `[P]`, is not `done`; the refusal is the D:128 sentence "T014 waits on
T012, T013", a guard in `task_move` beside the Pr-gate guard (`TODO.md:194`), not a new edge in
`TASK_STATUS_TRANSITIONS` (`ui/src/lib/board.ts:79`). Marking a Task `done` and ticking its line
are one fact: `[X]` is written only on an explicit Save naming `tasks.md`, the `spec_save` pattern;
until then the row reads "tasks.md says [ ], board says done".

**Independent Test**: a fixture `tasks.md` with Setup, Foundational, two story phases, `[P]`
markers, a `(depends on ...)` tail and a Convergence phase; import creates one Task per line with
phase, story and marker; a successor dragged to In progress first is refused with the sentence;
Save writes `[X]` on one line and leaves every other byte; a second import creates nothing and
answers `replayed`, the `PlanGateResult` reading (`api.ts:4850-4858`).
1. **Given** a line the grammar cannot read, **Then** it is a raw line counted on the feature's row
   ("1 line not imported") and no Task is made from a guess.
2. **Given** `tasks.md` edited outside Tervin while its Tasks exist, **When** next read, **Then**
   each changed line is drawn beside its Task as a conflict and nothing is merged silently.

### User Story 3 - Issues linked both ways (Priority: P2)

"Create issues" composes one issue per Task that has none: title `[NNN] T###: <description>`; body
= the task line verbatim, the phase, the story title and its Independent Test, `Blocked by #n` per
dependency whose number is known, and a trailer `speckit: specs/NNN-slug/tasks.md#T###` the parser
reads back; labels `speckit`, `NNN-slug`, `US#`. Dedupe keys on `(NNN, T-id)`: an existing title
must match both `\[NNN\]` and `\bT\d{3,}\b`, so spec-kit's own re-run still skips Tervin's issues
and Tervin never skips a second feature's `T001`. Every body is shown in a consent sheet naming the
destination (`git_service`'s `remote_web_url`, `crates/git-service/src/lib.rs:861`) before anything is
sent (Constitution III). `tasks` gains `issue_number INTEGER` in the same schema step. The HTTP is
015 US1's `crates/tervin-connect`; composition, dedupe and the sheet are this spec's. The Launchpad
row (D:1386) lists the repository's issues with "Make a Task" per row, filing through US6's sheet
with the number recorded; nothing is sent on that path.

**Independent Test**: against 015's hand-written HTTP fixture, the fixture `tasks.md` yields N
issues with those titles; a re-run creates zero; a second feature's `T001` is created; an issue
closed in the fixture draws "closed on GitHub" on the card and the card does not move.

### User Story 4 - The loop runs from one card (Priority: P1)

From a Task: route (002 US1), launch in its worktree or container (`task_launch`; 008 US1), then
the project's ordered gate list runs on the Thread's branch: tests, then each configured tool (019
US2, 020 US1, 022 US1, 018 US2, 021). A gate's row on the card and in Review draws the tool's own
result as that tool's ("reported by warden, run EXEC-7f3a") beside what Tervin observed: the
process, its exit code, the diff hash it ran against. Tests are "observed" only from a Block with a
`TestSummary` or a `test.completed` event (`events.rs:449`); a count the agent printed is "as
reported by <runtime>". A failing gate stops the sequence with the gate named and offers Send back,
which composes spec 028's Context Bundle from the gate's findings (`handoff.rs:87` is its opening
line today). The verdict is `task_verdict`'s three endings; Approve hands the branch to 013 US2's
queue; the PR is 013 US5's. Every step but the verdict writes a Ledger row: launches, gate runs and merges as Runs
with `task_id` set, the `Gate` arm saying whether Tervin held the action, a tool's run under the
actor word `<tool> (self-reported)` (`ui/src/surfaces/runs/useRuns.ts:17`).

**Independent Test**: a temporary git repository, a fake host over a real pipe (the Python ACP
agent `crates/agent-runtime/tests/acp_session.rs` drives), two fake gate CLIs (one exits 0 with JSON, one exits 1); the card
walks Backlog to done through `in_progress` and `in_review`; the Ledger holds one row per step with
the observer named; the failing gate stops the run with its name and the card reads "stopped at
<gate>", never "failed tests" for a tool that is not a test runner.
1. **Given** a gate tool not on PATH, **Then** the row reads `NotInstalled` or `Unproven { reason }`
   as `tervin_core::binaries` answered, and the loop stops there.
2. **Given** a tool verdict Tervin did not observe running, **Then** the row is "reported", not
   "passed".

### User Story 5 - Spec-kit commands on every host (Priority: P2)

`/speckit-*` works in Claude, Codex and Muse Threads launched from Tervin: Claude reads
`.claude/skills`, Codex and Muse read `.agents/skills`, Muse behind workspace trust, so
`--trust-workspace` is passed only after the user consented to the workspace's `.agents/`,
`.muse/hooks.json` and AGENTS.md bytes (ruling 9; 003 US4). A Thread launched on a feature's Task
carries `SPECIFY_FEATURE_DIRECTORY=specs/NNN-slug` and `SPECIFY_FEATURE_NO_PERSIST=1` in
`LaunchConfig.env` (`crates/agent-runtime/src/runtime.rs:192`): a fresh worktree has no
`.specify/feature.json`, and one pointer cannot serve two Threads. The per-host skill rows are 004
US3's Settings inventory; this spec requires only that the spec-kit skills appear there as each
host reports them: Muse's `skills list --source project --workspace <root> --json` output verbatim
(today the diagnostic); Codex's app-server `skills/list` once 027 runs it, and until then "Codex's
skill list is read over app-server (027), not running yet; `.agents/skills` holds N skills, read
from disk" (`codex --help` names no skills verb); Claude read from disk over `.claude/skills`.
`specify workflow run` is never used for the loop: its gates are prompts on the process's stdin,
outside Rules. `check-prerequisites.sh --json --paths-only`
(`.specify/scripts/bash/check-prerequisites.sh:111-122`, no write) is the one script Tervin runs.

**Independent Test**: launch a Muse Thread with `--provider echo` on a Task; `LaunchConfig.env`
holds both variables; `.specify/feature.json` is absent after the Thread ends; the Settings rows
equal the three hosts' own answers taken in the same test.

### User Story 6 - Add task from the Board (Priority: P2)

The foot "Add task" (D:156, D:772-773) opens a New task sheet: a Glow `Modal` at D:416's geometry
with title, body, Spec (from `spec_list`), Role (005 US2) and a criteria list, filed through
`task_create` (`TaskDraft`, `api.ts:4804-4811`) then `task_criteria_set` until `TODO.md:188`'s
one-call command lands, with the compensation `useBoard.ts:738` already performs. The design draws
no sheet (its one trace is the toast at D:797): a design gap for the owner. Backlog keeps "Add
spec" and its refusal (`useBoard.ts:230-235`): Tervin writes no Spec it was not given.

**Independent Test**: press Add task, fill a title and two criteria, file; one Task in Backlog with
two criteria, none met; a criteria write that fails leaves no half-made card.

### Edge Cases
- A spec-kit upgrade changes the grammar: unknown lines stay raw and the row counts them. Fixture:
  the `T\d{3,}` floor with a `T1000` line (`speckit-github-taskstoissues/SKILL.md:67`).
- Two directories share a number (`001-a`, `001-b`): both are features; the key is the directory.
- `specs/` arrives with `git clone`: data until a launch; nothing in it may set a path, inject
  environment or change permission behaviour (Constitution III), and the parser cannot.
- A Task whose Thread is gone when a gate fails: Send back writes the note (`work.rs:3733`) and the
  card returns to `ready_for_agent`, as `task_verdict` already does.

## Requirements

### Functional Requirements
- **FR-001**: `block-engine::speckit` reads `specs/NNN-*/{spec,plan,tasks}.md` and
  `checklists/*.md`, writes and runs nothing, is scanned by `no_route_here_writes_or_runs_anything`,
  and keeps every line it cannot classify in `raw`.
- **FR-002**: `spec_list` lists both sources; `SpecSummary` carries `source` and `companions`.
- **FR-003**: Task import is keyed `(project_root, speckit_feature, speckit_task_id)`, never a
  frontmatter id or a bare T-id; `tasks` gains those columns and `issue_number` in this spec's own board schema step.
- **FR-004**: `task_move` refuses `in_progress` while a dependency is not `done`, with the sentence
  in the column header; the transition table is unchanged.
- **FR-005**: `[X]` is written only on an explicit Save naming `tasks.md`; a tick and a board
  status that disagree are drawn as a conflict.
- **FR-006**: Gates are an ordered per-project list in `tervin-work` (`project_gates`: position,
  kind `tests | tool`, tool, argv) and each Task's outcomes are rows (`task_gates`: result
  `pass | fail | unverified`, the tool's text, the Run id, the diff hash). `GateKind` gains no arm:
  a gate run is not a human decision. Both tables are in this spec's own board schema step.
- **FR-007**: A gate's result is drawn as the tool's, Tervin's observation beside it; "observed"
  for tests means a `TestSummary` or `test.completed`, and anything else says "reported".
- **FR-008**: Issue creation only through a consent sheet naming the destination; titles
  `[NNN] T###: text`; dedupe on `(NNN, T-id)`; body and labels per US3. [NEEDS CLARIFICATION: 015
  US1 is a later wave; either US3 waits on it or 001 takes `issue_write` and `list_issues` over
  the REST API, with the sheet, into `tervin-connect` in wave 0]
- **FR-009**: A Thread launched on a feature's Task carries the two `SPECIFY_*` variables; Tervin
  never runs `specify workflow run`.
- **FR-010**: 004 US3's Settings inventory shows the spec-kit skills per host as that host reports
  them, verbatim, with an absence sentence where a host has no list verb; this spec adds no second
  skills list.
- **FR-011**: Every loop step but the verdict is a Ledger row with `task_id` and a `Gate` arm; a
  tool's run carries the actor word `<tool> (self-reported)`. Gate runs and merges are new write
  moments in `crates/tervin-app/src/ledger.rs`, whose header says "Two moments, and no others"
  (`:9-21`): that argument moves in the same commit, under the plan and adversarial review the
  Assumptions name. The verdict stays in `verdicts`, outside the seal (ruling AF).
- **FR-012**: The New task sheet files through the existing pair until the one-call command lands;
  a writing command takes the project root it was invoked for and refuses a mismatch
  (`TODO.md:189`).
- **FR-013**: Tervin's own development uses this loop: this repository's `specs/` is its first
  input, under `docs/superpowers/plans/2026-11-03-v3-factory-plan.md`.

### Key Entities
- **Feature**: `specs/NNN-slug/`, keyed by directory name; `spec.md` required, companions optional.
- **Requirement id**: `FR-###` or `SC-###` from `spec.md`; the R hop of D:1331.
- **Open question row** (shared with 018, 024, 025, 032): `question`, `source` (`speckit-marker |
  clarify | orbit | utopia | stint | tervin-spec`, the last for the `.tervin/specs` questions that exist today, 032), `changes` (`implementation | proof | authority | scope`),
  `evidence` (`path:line` list), `options` with consequences, `recommendation`, `safe_default`,
  `material`; the answer is a person's (`MoveActor::Person`, `model.rs:210-212`) and lands in
  032's decision record.
- **Imported Task**: a `Task` plus `speckit_feature`, `speckit_task_id`, `issue_number`.
- **Gate** and **Gate outcome**: FR-006.

## Success Criteria
- **SC-001**: A feature written with `/speckit-specify` in a temporary repository reaches a merged
  branch without leaving Tervin, on a fake host and fake gates, in one test.
- **SC-002**: Every loop step but the verdict is in the Ledger with `task_id` and its observer, and
  the verdict is its `verdicts` row; a verifier reading the chain finds one row per step and none
  claiming a gate it did not hold.
- **SC-003**: This repository's 33 features list on the Specs surface with every marker drawn as a
  question, and `git status` is clean afterwards.
- **SC-004**: An import run twice creates nothing the second time; a `tasks.md` with a `T1000`
  line imports it.

## Assumptions
- spec-kit 1.3.0's grammar, as installed, is the one parsed; a later version is an edge case.
- 015 US1 provides the GitHub transport; 013 US2 the queue and 013 US5 the PR; 004 US3 the
  Settings inventory; 028 the bundle format; 032 the decision
  record; 005 the Role the sheet offers; 002 the route sentence. Each is cited, none re-specified.
- `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`, `pnpm lint` and
  `pnpm typecheck` gate every commit; the schema and IPC changes get a plan and an adversarial
  review first.

## Changes outside this repository
- The owner's GitHub repository gains labels `speckit`, `NNN-slug` and `US#` on first use. Nothing
  in spec-kit changes.

## Decisions for the owner
1. FR-008's ordering: wait for 015 US1, or pull the two GitHub calls into wave 0.
2. Three design gaps to draw in Claude Design or accept as composed: the New task sheet, the
   Launchpad list with "Make a Task", the merge queue's `stopped` state. The D:1322 sub is reported
   as a design-file defect (ruling 14).
3. Whether a spec-kit Spec's criteria are its `SC-###` lines (this spec) or its acceptance
   scenarios; the Traceability row's C hop depends on it.
