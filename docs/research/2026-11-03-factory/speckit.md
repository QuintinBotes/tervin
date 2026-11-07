# spec-kit 1.3.0 as installed in Tervin: the facts spec 001 needs

Researcher report, 2026-11-03, read-only. Tree at `f4d0a10` (`git rev-parse --short HEAD`).
Every fact below carries a `path:line`, a command and its output, or a URL. Section 13 lists
what could not be verified.

## 1. What was and was not run

- The four CLI commands the task named (`specify mcp --help`, `specify integration list`,
  `specify extension search`, `specify check`) **were not run**: `which specify` → `specify not
  found`, and the `uvx --from "git+https://github.com/github/spec-kit.git@v1.3.0" specify …`
  form was refused by the permission system as code from an external source. The answers
  below for those four come from the v1.3.0 source and docs on GitHub instead, cited per item.
- Everything under `.specify/`, `.claude/skills/speckit-*`, `.agents/skills/speckit-*` was read
  in full. `muse`, `codex` and `gh` help/list queries were run locally.

## 2. The installed footprint

| Fact | Evidence |
|---|---|
| spec-kit 1.3.0, integration `claude`, skills layout, sequential numbering | `.specify/init-options.json:1-10` (`"ai": "claude"`, `"ai_skills": true`, `"feature_numbering": "sequential"`, `"speckit_version": "1.3.0"`) |
| Two integrations installed, both with invoke separator `-`; codex in `--skills` mode | `.specify/integration.json:4-23` |
| Claude skills: nine files under `.claude/skills/speckit-*/SKILL.md` (analyze, clarify, constitution, implement, converge, plan, checklist, specify, tasks) | `.specify/integrations/claude.manifest.json:6-14` |
| Codex skills: the same nine under `.agents/skills/` | `.specify/integrations/codex.manifest.json:6-14`; `diff` of the two `speckit-tasks` copies differs only in frontmatter and `/speckit-` → `$speckit-` (command output) |
| GitHub extension 1.0.5 installed, enabled, registered for **claude only**, `registered_skills: []` | `.specify/extensions/.registry:4-16`; `.specify/extensions.yml:1-5` (`installed: [github]`, `hooks: {}`) |
| The github skill exists only on the Claude side: `.claude/skills/speckit-github-taskstoissues/SKILL.md` exists, `.agents/skills/speckit-github-taskstoissues/` does not | `find .specify .claude/skills .agents -type f` output |
| Bundled workflow `speckit` 1.0.1: specify → gate → plan → gate → tasks → implement, `integration: auto` | `.specify/workflows/speckit/workflow.yml:39-74`; `.specify/workflows/workflow-registry.json:4-11` |
| `.specify/feature.json` is gitignored and does not exist yet | `.specify/.gitignore:6`; `ls -la .specify/feature.json` → No such file |
| Constitution 1.0.0 ratified 2026-11-03, eight principles, workflow order specify → clarify → plan → tasks → analyze → issues | `.specify/memory/constitution.md:21-88, 100-104, 121` |
| No git extension installed, so **no branch is created by `/speckit-specify`** here | `.specify/extensions.yml:1-2`; `.claude/skills/speckit-specify/SKILL.md:76-81, 281` ("Branch creation is handled by the `before_specify` hook (git extension)") |

## 3. The exact `tasks.md` line grammar

Authority as installed: `.specify/templates/tasks-template.md` and the Checklist Format in
`.claude/skills/speckit-tasks/SKILL.md:147-177`.

**Task line** (`speckit-tasks/SKILL.md:151-166`):

```
- [ ] [TaskID] [P?] [Story?] Description with file path
```

1. Checkbox `- [ ]` always first; `/speckit-implement` rewrites it to `[X]` on completion
   (`speckit-implement/SKILL.md:175`: "mark the task off as [X]"). Readers must accept
   `[x]`/`[X]` (`speckit-implement/SKILL.md:68-70` counts both).
2. Task ID `T` + at least three digits, zero-padded, sequential in execution order
   (`SKILL.md:158`; the github skill's dedupe regex is `\bT\d{3,}\b`, written to admit four-digit
   ids, `speckit-github-taskstoissues/SKILL.md:67`).
3. `[P]` only if parallelisable: "different files, no dependencies on incomplete tasks"
   (`SKILL.md:159`; `tasks-template.md:18,246`).
4. `[US1]`, `[US2]`, … **required in user-story phases, absent in Setup, Foundational and
   Polish** (`SKILL.md:160-165`).
5. Description with an exact file path (`SKILL.md:166`; `tasks-template.md:20`).

Worked examples the skill marks correct (`SKILL.md:170-173`):
`- [ ] T001 Create project structure per implementation plan`,
`- [ ] T005 [P] Implement authentication middleware in src/middleware/auth.py`,
`- [ ] T012 [P] [US1] Create User model in src/models/user.py`,
`- [ ] T014 [US1] Implement UserService in src/services/user_service.py`.

**Dependencies** have no marker of their own. They are expressed three ways, all prose:
- Phase order: `## Phase 1: Setup`, `## Phase 2: Foundational (Blocking Prerequisites)`,
  `## Phase 3: User Story 1 - [Title] (Priority: P1) 🎯 MVP`, `## Phase 4: User Story 2 - …
  (Priority: P2)`, …, `## Phase N: Polish & Cross-Cutting Concerns` (`tasks-template.md:48,
  58, 77, 103, 125, 150`). Phase 2 "BLOCKS all user stories" (`tasks-template.md:168`).
- An inline parenthetical on a task: `(depends on T012, T013)` (`tasks-template.md:94`).
- A `## Dependencies & Execution Order` section with `### Phase Dependencies`, `### User
  Story Dependencies`, `### Within Each User Story`, `### Parallel Opportunities`
  (`tasks-template.md:163-195`), plus `## Parallel Example: User Story 1` (fenced block of
  `Task: "…"` lines, `:199-209`) and `## Implementation Strategy` (`:213-240`).
- Per phase: `**Goal**:`, `**Independent Test**:`, optional `### Tests for User Story N
  (OPTIONAL - only if tests requested) ⚠️`, `### Implementation for User Story N`, and a
  `**Checkpoint**:` line (`tasks-template.md:79-99`).

**Header lines** of tasks.md: `# Tasks: [FEATURE NAME]`, `**Input**: Design documents from
`/specs/[###-feature-name]/``, `**Prerequisites**: …`, `**Tests**: …`, `**Organization**: …`,
then `## Format: `[ID] [P?] [Story] Description`` (`tasks-template.md:6-16`). The template
itself opens with a `---` / `description:` / `---` block (`:1-4`) that the generated file is
not required to keep; the skill says to "Use TASKS_TEMPLATE_CONTENT … as the structure"
(`speckit-tasks/SKILL.md:79`).

**Converge appends** (`speckit-converge/SKILL.md:211-231`): one new `## Phase N: Convergence`
header at the end, items `- [ ] T042 <imperative description> per <source-ref> (<gap-type>)`
where `<source-ref>` is `FR-003`, `SC-002`, `US1/AC2`, `plan: storage decision` or
`Constitution II`, and `<gap-type>` is `missing|partial|contradicts|unrequested`. Ids continue
from the maximum, `T{M+1:03d}`; nothing above is renumbered; a converged run leaves the file
byte-identical (`:233-236`). Constitution-violation tasks come first, described as `CRITICAL`.

**Parsing consequence for Tervin.** A regex that is faithful to the installed grammar:
`^\s*- \[( |x|X)\] (T\d{3,})((?: \[P\])?)((?: \[US\d+\])?) (.+)$`, with phase from the nearest
preceding `## Phase` heading and an optional `(depends on T\d{3,}(, T\d{3,})*)` tail. Anything
else on a `- [ ]` line is a raw line (the spec's own edge case, `specs/001-factory-pipeline/
spec.md:70`).

## 4. The spec.md and plan.md "frontmatter"

Neither file has YAML frontmatter. Both use bold key lines under an H1.

**spec.md** (`.specify/templates/spec-template.md:1-9`):
```
# Feature Specification: [FEATURE NAME]
**Feature Branch**: `[###-feature-name]`
**Created**: [DATE]
**Status**: Draft
**Input**: User description: "$ARGUMENTS"
```
Sections: `## User Scenarios & Testing *(mandatory)*` with `### User Story N - [Brief Title]
(Priority: PN)`, `**Why this priority**:`, `**Independent Test**:`, `**Acceptance Scenarios**:`
as numbered `**Given** … **When** … **Then** …` (`:26-37`); `### Edge Cases` (`:71`);
`## Requirements *(mandatory)*` → `### Functional Requirements` with `- **FR-001**: System MUST
…` (`:88-94`) and `[NEEDS CLARIFICATION: …]` markers (`:98`, at most three per specify run,
`speckit-specify/SKILL.md:130`); `### Key Entities` (`:101`); `## Success Criteria
*(mandatory)*` → `### Measurable Outcomes` with `- **SC-001**:` (`:113-118`); `## Assumptions`
(`:120`). `/speckit-clarify` inserts `## Clarifications` → `### Session YYYY-MM-DD` → `- Q:
<question> → A: <final answer>` bullets, at most five per session (`speckit-clarify/
SKILL.md:131, 186-189, 207`).

Tervin's 26 specs follow this with the three header keys joined on one line:
`specs/001-factory-pipeline/spec.md:3` is `**Feature Branch**: `001-factory-pipeline` |
**Created**: 2026-11-03 | **Status**: Draft`.

**plan.md** (`.specify/templates/plan-template.md:1-7`):
```
# Implementation Plan: [FEATURE]
**Branch**: `[###-feature-name]` | **Date**: [DATE] | **Spec**: [link]
**Input**: Feature specification from `/specs/[###-feature-name]/spec.md`
```
Then `## Summary`, `## Technical Context` (nine bold keys, `:21-37`), `## Constitution Check`
("GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.", `:39-43`),
`## Project Structure` with the documentation tree (`:49-57`) and source tree, `**Structure
Decision**:`, and `## Complexity Tracking` as a three-column table filled only on violations
(`:106-112`). The constitution requires the check against its roman numerals
(`.specify/memory/constitution.md:118-119`).

**checklists/*.md** (`.specify/templates/checklist-template.md`): `# [CHECKLIST TYPE]
Checklist: [FEATURE NAME]`, `**Purpose**`, `**Created**`, `**Feature**`, items `- [ ] CHK001
…` under `## [Category]` headings, ids global and sequential, appended on re-run
(`speckit-checklist/SKILL.md:147-154`). `[x]` means "the reviewer determined the
requirements-quality criterion is satisfied", never implementation done
(`checklist-template.md:8-9`). `checklists/requirements.md` is the built-in one that
`/speckit-specify` writes (`speckit-specify/SKILL.md:148-185`) and `/speckit-clarify`
re-evaluates (`speckit-clarify/SKILL.md:212-229`). `/speckit-implement` reads every checklist
as a gate and stops to ask when any item is unchecked (`speckit-implement/SKILL.md:62-94`).

**The format Tervin parses today is a different one.** `crates/block-engine/src/spec_file.rs:
1-12, 68-69, 83-91, 97-104` reads `.tervin/specs/<slug>.md`: YAML between `---` fences with
`id`, `title`, `repos`, `execution_mode`, `skill_profile`, and exactly five headings
(`requirements`, `acceptance criteria`, `open questions`, `constraints`, `decisions`). Fed a
spec-kit `spec.md`, every line of it lands in `ParsedSpec::raw` (`:153-159`), which is honest
but draws nothing. FR-001 of spec 001 is therefore a second parser, not an extension of this
one.

## 5. Feature directory, numbering, env, branch

**Layout** (`plan-template.md:49-57`; `check-prerequisites.sh:228-237`):
```
specs/NNN-short-name/
  spec.md            (specify)
  checklists/requirements.md   (specify; clarify re-evaluates)
  checklists/<domain>.md       (checklist, optional)
  plan.md research.md data-model.md quickstart.md contracts/   (plan)
  tasks.md           (tasks; converge appends; implement ticks)
```

**Numbering**: next number = highest `^[0-9]{3,}-` directory under `specs/` + 1, timestamp
dirs `^[0-9]{8}-[0-9]{6}-` skipped, printed `%03d` (`create-new-feature.sh:111-134, 382`).
Short name: stop words removed, words under three letters dropped unless an acronym, first
three words (four if exactly four) (`:289-318`); `--short-name` overrides; `--number` is a
preference auto-corrected on conflict (`:384-408`). Branch/dir name is `NNN-suffix`, capped at
244 bytes, "GitHub's branch-name limit" (`:97-98, 413-421`).

**Script outputs Tervin could read instead of recomputing**:
- `create-new-feature.sh --json [--dry-run]` → `{"BRANCH_NAME","SPEC_FILE","FEATURE_NUM"[,"DRY_RUN":true]}` (`:474-495`).
- `check-prerequisites.sh --json --paths-only` → `{"REPO_ROOT","BRANCH","FEATURE_DIR","FEATURE_SPEC","IMPL_PLAN","TASKS"}` without writing feature.json (`:99-126`).
- `check-prerequisites.sh --json [--require-spec] [--require-tasks] [--include-tasks]` → `{"FEATURE_DIR","AVAILABLE_DOCS":[…]}` (`:200-234`).
- `resolve-tasks.sh --json` (github extension) → `{"FEATURE_DIR","TASKS","AVAILABLE_DOCS"}`, requires plan.md and tasks.md, not spec.md (`.specify/extensions/github/scripts/bash/resolve-tasks.sh:21, 224-236, 250`).
- `resolve-template.sh <name> --json` → `{"TEMPLATE_NAME","TEMPLATE_CONTENT"}` after override/preset/extension composition (`resolve-template.sh:45-57`; stack order `common.sh:512-516`).

**Environment** (`common.sh:75-88, 163-224`; docs
`https://raw.githubusercontent.com/github/spec-kit/v1.3.0/docs/reference/core.md`):
- `SPECIFY_FEATURE` sets the feature **label** only (`CURRENT_BRANCH`); it does not locate a
  directory. The 1.0.6 changelog entry: "SPECIFY_FEATURE sets the feature label, not the
  feature directory (#3786)".
- `SPECIFY_FEATURE_DIRECTORY` selects the directory, relative paths joined to the project root
  with no containment check, and is **persisted** to `.specify/feature.json` unless
  `SPECIFY_FEATURE_NO_PERSIST=1|true` (`common.sh:176-199`; `create-new-feature.sh:463-467`).
- `.specify/feature.json` `{"feature_directory": "specs/NNN-x"}` is the pointer every later
  command reads; "rewritten on every feature switch" (core.md); gitignored (`.specify/
  .gitignore:4-6`). One pointer per checkout: two agents on two features in one checkout
  need `SPECIFY_FEATURE_NO_PERSIST` plus `SPECIFY_FEATURE_DIRECTORY` each (1.0.11, #4128).
- `SPECIFY_INIT_DIR` is the directory containing `.specify/`, strict, no fallback (`common.sh:
  27-52`).
- When no label is set, `CURRENT_BRANCH` falls back to the feature directory's basename
  (`common.sh:217-224`).

**Branch convention**: core creates no branch (1.3.0 `speckit-specify/SKILL.md:112`: "The spec
directory name and the git branch name are independent"). The git extension, when installed,
registers a non-optional `before_specify` hook `speckit.git.feature` creating
`{number}-{slug}` or `<branch_prefix>/{number}-{slug}`, with auto-commit hooks off by default
(`https://raw.githubusercontent.com/github/spec-kit/v1.3.0/extensions/git/README.md`; opt-in
since 0.10.0, #2873). It is not installed here, so the `**Feature Branch**` line in each of
the 26 specs is a label with no branch behind it; `git branch` is `v3-p4-models`.

## 6. What the github skill writes into an issue

Source: `.claude/skills/speckit-github-taskstoissues/SKILL.md` (identical in substance to
`.specify/extensions/github/commands/speckit.github.taskstoissues.md`).

- Preconditions: `resolve-tasks.sh --json` (`:55`), constitution loaded (`:56`), `git config
  --get remote.origin.url` must be a GitHub URL, else stop (`:58-65, 72-73`). This repo's
  remote is `git@github.com:QuintinBotes/tervin.git` (`git remote -v`).
- Dedupe: `list_issues` with no `state` (open **and** closed), `perPage: 100`, cursor `after`,
  stop when every id is matched; a title matching `\bT\d{3,}\b` claims that id; forms
  `T001 …`, `T001: …`, `[T001] …` all match (`:67`).
- Create: strip `- [ ]`, `[P]`, `[US#]`; title **`T001: <description>`** exactly, id once
  (`:68`); skip and report ids already present (`:69-70`).
- **Body: unspecified. Labels: unspecified. Assignees, milestone: unspecified.** The skill
  names only the title. The underlying `issue_write` tool accepts `method: create`, `owner`,
  `repo`, `title`, `body`, `labels: string[]`, `assignees`, `milestone`, `type`,
  `parent_issue_number` (github-mcp-server README, `https://raw.githubusercontent.com/github/
  github-mcp-server/main/README.md`), so what the agent puts there is the agent's choice each
  run.
- Hooks: `before_taskstoissues` / `after_taskstoissues` read from `.specify/extensions.yml`
  (`:20-51, 75-106`); none registered here (`extensions.yml:5`).
- Required tools: `git` and `github-mcp-server` (`extension.yml:18-25`; command frontmatter
  `tools: ['github/github-mcp-server/list_issues', 'github/github-mcp-server/issue_write']`,
  `commands/speckit.github.taskstoissues.md:3`). "Agents without MCP support … cannot run this
  command as intended" (`extensions/github/README.md:63`).
- Removed from core in 1.3.0 ("feat!: remove taskstoissues from core (#5053)", CHANGELOG);
  the extension is opt-in and `specify init` does not install it (`README.md:11`).

**The dedupe rule is per repository by bare T-id.** Every feature's tasks.md starts at `T001`
(`tasks-template.md:52`), so in a repository with 26 features the second feature's `T001`
is "already has an issue, skipping". Spec 001 FR-004's `[NNN] T###` title
(`specs/001-factory-pipeline/spec.md:82`) still matches spec-kit's regex (so spec-kit would
skip it on a re-run, correctly), but Tervin's own dedupe must key on `(NNN, T-id)` or it
inherits the collision. The factory plan already titles spec-level issues `[NNN]`
(`docs/superpowers/plans/2026-11-03-v3-factory-plan.md:4`).

## 7. What `specify mcp` offers, and what Tervin could consume

Sources: `docs/reference/mcp.md` at v1.3.0 (`https://raw.githubusercontent.com/github/
spec-kit/v1.3.0/docs/reference/mcp.md`), `src/specify_cli/command_mcp.py`, `mcp_server/
server.py`, `mcp_server/catalog.py` (same tag).

- `specify mcp`: "Run the experimental MCP server over stdio." No flags, no HTTP/SSE, no
  daemon. Server name `specify`, title `Spec Kit CLI`, version `experimental`.
- Tools: `specify_version` (cli_version, runtime, system, features); `specify_artifact_list`
  (`project_directory?`, `limit` 1–1000 default 100, `cursor`; returns `rows`, `next_cursor`,
  `truncated`); `specify_artifact_info` (`identifier` bare or `kind:name`, `kind` in
  command|template|script|hook); `specify_workflow_list` (installed workflows plus
  skipped-entry warnings, no cursor); generic `specify_list_commands`,
  `specify_describe_command`, `specify_run_command` whose catalog is **only `version`**
  (`catalog.py`: "deliberately minimal supported command inventory"; anything else →
  `unavailable_command`).
- Limits: responses over 1 MiB → retryable `response_too_large`; validation errors are
  text-only.
- Not exposed: mutations, install/update, **workflow execution**, confirmations, `artifact
  lookup`.
- An "artifact" is a command, template, script or hook and its composition stack (`docs/
  reference/artifacts.md`); **feature files (`spec.md`, `plan.md`, `tasks.md`) are not
  artifacts** and have no tool. Skills are excluded even from the artifact inventory.

Consequence: nothing in the MCP surface replaces parsing `specs/NNN-*/{spec,plan,tasks}.md`;
FR-001's parser in `block-engine` is necessary. What Tervin *could* draw from spec-kit without
parsing markdown: the composed template text (`resolve-template.sh --json`, or
`specify_artifact_info` for its provenance stack), the feature paths (`check-prerequisites.sh
--json --paths-only`, no write), the installed workflow list, and the CLI version/capabilities.
All are process launches with JSON on stdout, which is Constitution V's second channel.

## 8. Hosts: how spec-kit reaches Claude, Codex and Muse

| Host | Key | Where skills go | Invoke | Headless form a workflow step uses | Source |
|---|---|---|---|---|---|
| Claude Code | `claude` | `.claude/skills/speckit-<cmd>/SKILL.md` | `/speckit-<cmd>` | `claude -p <prompt>` (+`--model`, `--output-format json`); "adds no permission-bypass flag"; multi-install safe | `https://github.github.io/spec-kit/integrations/claude.html` |
| Codex | `codex` | `.agents/skills/speckit-<cmd>/SKILL.md`, only layout; events via `.codex/config.toml` | `$speckit-<cmd>` | `codex exec <prompt>` (+`--model`, `--json`); multi-install safe but shares `.agents/skills` | `…/integrations/codex.html` |
| Muse Code | **`muse`** (native since 1.0.5, "feat(integrations): add Muse Code (muse) agent integration (#4413)") | `.agents/skills/speckit-<cmd>/SKILL.md`, always skills | `/speckit-<cmd>` | `muse exec <prompt>` (+`--model`, `--json`); **not** multi-install safe; "do not assume their generated skills can coexist without overlap" | `…/integrations/muse.html`; CHANGELOG 1.0.5 |
| Generic | `generic` | `--commands-dir <path>` required, `--skills` optional | `/speckit.<cmd>` or `/speckit-<cmd>` | none: "does not configure an executable or teach Spec Kit how to invoke an arbitrary agent CLI"; not multi-install safe; extensions register into the same dir (1.1.0 #4785) | `…/integrations/generic.html` |

The integration index lists 42 keys including `muse` and `generic`
(`https://github.github.io/spec-kit/integrations/index.html`).

**Muse in this checkout, as Muse itself reports it**:
- `muse --version` → `Muse Code 1.4.14 (1.4.14-R7309.1)`.
- `muse skills import --help` → `usage: muse skills import --from claude|codex [--scope user]
  [--dry-run] [--force] [--json]` (so spec 001 line 29-31 is true; scope is user-level only).
- `muse skills list --source project --workspace ~/Projects/tervin --json`
  → one diagnostic: `"code": "project-skills-untrusted"`, `"message": "project skills skipped
  because workspace is untrusted"`, `"path": ".agents/skills"`. Muse already looks in the
  Codex folder, and refuses it until the workspace is trusted (`--trust-workspace` on the
  `list`/`inspect`/`enable` verbs, `muse skills --help`). That is the exact per-host "which
  spec-kit skills this host reports" answer US5 asks for, and it is an absence sentence with a
  reason, not a count.
- Codex 0.163.0 (`codex --version`); `codex --help | grep -i skill` printed nothing, so Codex
  has no skills-list verb to query the way Muse has (unverified beyond `--help`).

**Muse's two routes conflict.** `specify integration install muse` writes into the same
`.agents/skills/speckit-*` the Codex integration already owns here (`codex.manifest.json`),
and spec-kit says the pair is not multi-install safe. `muse skills import --from codex` copies
them to user scope instead. Spec 001 names only the second; the first exists and is the one
`specify workflow run` would need to dispatch `muse exec`.

## 9. Converge, analyze, clarify, checklist: the parts a surface would draw

- Converge is append-only, never edits code, must run after implement; findings table
  columns `ID | Gap Type | Severity | Source | Evidence | Remaining Work`; severities
  CRITICAL/HIGH/MEDIUM/LOW; outcomes `converged` vs `tasks_appended`
  (`speckit-converge/SKILL.md:62-93, 179-243`). Added 0.11.2 (#3001), tightened 1.0.9 ("clarify
  converge assessment of completion claims", #4621): checkbox state is not evidence
  (`:150-153`).
- Analyze is strictly read-only, caps at 50 findings, reports a coverage table `Requirement
  Key | Has Task? | Task IDs | Notes` and metrics (`speckit-analyze/SKILL.md:64, 121-196`).
- Clarify asks one question at a time, max five, with a recommended option, and writes after
  each accepted answer (`speckit-clarify/SKILL.md:142-199`).
- Every skill checks `.specify/extensions.yml` hooks before and after, and the mandatory form
  must actually be executed by the agent (`speckit-specify/SKILL.md:24-56, 238-271`).

## 10. The workflow engine, for the question "could Tervin drive `specify workflow run`"

- Step types: `command, prompt, shell, github, init, slot, gate, if, switch, while, do-while,
  fan-out, fan-in, workflow`; `gate` has `options` and `on_reject: abort|retry|skip`; `github`
  step = `add-label` on an issue or PR via the installed `gh` and its auth (`docs/reference/
  workflows.md` at v1.3.0; `gh version 2.100.0` is present). `specify workflow run <source>
  --json` prints `{run_id, workflow_id, status, current_step_id, current_step_index[, error]}`
  with states `created|running|completed|paused|failed|aborted`; `resume <run_id>` and
  `status`. A gate pauses the run; "an interrupted gate prompt must not approve the gate"
  (1.1.2, #4529).
- The bundled workflow's four `command` steps are `speckit.specify/plan/tasks/implement` with
  the project's integration (`claude` here), i.e. it runs `claude -p` four times with gates
  between. Clarify, analyze, checklist and issues are not in it (`workflow.yml:39-74`).
- The MCP server cannot start or resume a run (section 7), so driving it means launching the
  `specify` process; a paused gate is answered on that process's stdin, not through any API
  Tervin could gate with Rules.

## 11. Tree premises spec 001 rests on, checked

| Premise | State at `f4d0a10` |
|---|---|
| "`.tervin/` is the project's own committed directory" (CLAUDE.md) and US1 lists `specs/NNN-*/` "beside `.tervin/specs/*.md`" | `git ls-files \| grep -c "^\.tervin/"` → `0`; `ls .tervin` → No such file. `spec_list` reads only `<project>/.tervin/specs/` (`crates/tervin-app/src/work.rs:40, 89-93, 284`; `ui/src/surfaces/specs/useSpecs.ts:52`: "Specs are the files under .tervin/specs in this project"). So today the Specs surface of this repository is empty and the 26 specs are invisible to it. |
| FR-001 extends `no_route_here_writes_or_runs_anything` | The test is `crates/block-engine/src/workspace_dir.rs:1785` and already scans `spec_file.rs` (`spec_file.rs:10-12`). |
| FR-002 keys import by (project root, spec dir, T-id) "never by a frontmatter id (ruling R16)" | `Spec` is keyed `(project_root, slug)` and stores `declared_id` unused (`crates/tervin-work/src/model.rs:46-79`); `Task` carries `project_root`, `spec_id: Option`, `key` like `T-14`, no issue field, no T-id field (`model.rs:118-177`). A spec-kit `T012` must map onto `Task::key` or a new column. |
| US3 links Tasks to issues through "Tervin's GitHub connector (spec 015)" | No GitHub code exists: `grep -rn "api.github.com\|octocrab\|\"gh\"\|github" crates/tervin-app/src/commands.rs crates/tervin-app/src/connection_profiles.rs` → empty; `ls crates/` has no `tervin-connect`; spec 015 US1 is where it would be built (`specs/015-connect-identity/spec.md:8-13`). |
| FR-003 gates "from specs 018-022 or the test observation" | `GateKind` is `Spec, Plan, Pr` only (`crates/tervin-core/src/work.rs:186-190`); the IPC work surface is `gate_answer, gate_list, role_*, run_list, run_trace, run_trace_markdown, spec_approve, spec_list, spec_read, spec_resolve_question, spec_save, spec_validate, task_archive, task_create, task_criteria_set, task_delete, task_launch, task_list, task_move, task_update, task_verdict` (`crates/tervin-app/src/lib.rs:1077` block, 171 commands total). |
| critic-rules item: `rules_add`/`rules_remove` unwired | Still true: `ui/src/lib/ipc.registered.test.ts:151-152`. |
| "Spec-kit 1.3.0 is installed … for Claude and Codex, with the GitHub extension" (`spec.md:28-29`) | True (section 2), with the qualification that the github skill is registered for Claude only. |
| "Muse can import both … classifies each skill as portable" (`spec.md:29-31`) | The verb exists (section 8); the classification claim was not run (`--dry-run` would read the tree but is an agent-adjacent command the task scope did not cover). |
| FR-005: this repository's 26 specs are the first input | `ls specs/` → 26 directories `001-factory-pipeline` … `026-stack`; each holds only `spec.md` (`ls specs/001-factory-pipeline/` → `spec.md`); no plan.md, tasks.md or checklists anywhere yet. |

## 12. Findings for spec 001, each with what to write instead

1. **US1 premise is false about the tree.** `specs/NNN-*/` and `.tervin/specs/` are different
   formats read by nothing in common (sections 4 and 11). Write US1 as: "`spec_list` gains a
   second source, `specs/NNN-*/spec.md`, parsed by a new `block-engine::speckit` module whose
   header keys are the bold lines in section 4, whose FR-/SC-/US ids become the criteria and
   open questions, and whose every other line is raw; `.tervin/specs` remains the first source
   where it exists." Name `SpecSummary`'s new `source` field. Evidence: `work.rs:40, 284`;
   `spec_file.rs:68-104`.
2. **US2's grammar is under-specified against the installed one.** Add the regex in section 3,
   the `[x]`/`[X]` tick, the `(depends on …)` tail, the `## Phase N` dependency, the
   `**Checkpoint**` line, and the Convergence phase's `per <source-ref> (<gap-type>)` tail as
   a parsed, not raw, form. State that "checking a Task done in Tervin" writes `[X]` (the
   implement skill's spelling) and that a `[P]` task's successor rule comes from phase order
   plus the parenthetical, because there is no other dependency marker.
3. **FR-002 needs a column.** `Task` has `key` (`TERV-1` style) and no T-id or issue number
   (`model.rs:146-148`). Write: "`tasks` gains `speckit_task_id TEXT` and `issue_number
   INTEGER` under schema 6, unique on `(project_root, spec_id, speckit_task_id)`", and say the
   schema change needs the plan plus adversarial review the repository CLAUDE.md requires.
4. **FR-004's dedupe must key on `(NNN, T-id)`**, not spec-kit's bare `\bT\d{3,}\b`, or the
   second feature's `T001` is skipped as a duplicate (section 6). Write the title as
   `[NNN] T### <description>` and the dedupe as both regexes anded. Also write the **body**:
   spec-kit specifies none; propose the task line verbatim, the phase, the `[US#]` story title
   and `**Independent Test**` from spec.md, the `(depends on …)` ids as `Blocked by #n` once
   the issue numbers are known, and a trailer `speckit: specs/NNN-x/tasks.md#T###` the parser
   can read back. Labels: propose `speckit`, `NNN-<slug>`, `US#`; spec-kit sets none.
5. **US3 "through Tervin's GitHub connector (spec 015)"** puts an issue creator behind a
   P3-wave connector that does not exist (section 11). Either move the GitHub issue adapter
   into 001 (an `issue_write`/`list_issues` pair over `gh api` or REST with the consent sheet,
   each request naming its destination per Constitution III) or make 001 US3 depend on 015
   US1 explicitly in the plan's wave table.
6. **US5 should name spec-kit's native `muse` integration** (section 8) and the conflict with
   Codex over `.agents/skills`, and should draw exactly what Muse reports:
   `project-skills-untrusted` with path `.agents/skills` until the workspace is trusted. Write
   the per-host query as a `list --json` process per host (`muse skills list --source project
   --workspace <root> --json`), an absence sentence for Codex ("Codex reports no skill list;
   the folder is `.agents/skills`, read from disk"), and Claude's as the same folder read.
7. **The loop's gates (FR-003) have no type.** `GateKind` is `Spec|Plan|Pr`; add the ordered
   per-project gate list as a real enum or table and say which crate holds it, because
   `task_verdict` today answers a `Pr` gate and nothing else (`tervin-core/src/work.rs:186-190`).
8. **Say what Tervin runs and what it parses.** From section 7: parse the three markdown
   files; run `check-prerequisites.sh --json --paths-only`, `resolve-template.sh --json` and
   `specify_artifact_info`/`specify_workflow_list` only when a value is needed; never
   `specify workflow run` for the loop, because its gates are stdin prompts outside Rules.
   State the `.specify/feature.json` hazard: one pointer per checkout, so a Task launched in
   its own worktree gets its own `.specify/feature.json` (gitignored, so absent in a fresh
   worktree) and must be launched with `SPECIFY_FEATURE_DIRECTORY` set and
   `SPECIFY_FEATURE_NO_PERSIST=1` in `LaunchConfig.env`.
9. **Branch**: say that no branch is cut by specify here (git extension absent) and that
   `task_launch` is what cuts `Task::branch` (`model.rs:156-158`), so the spec's
   `**Feature Branch**` line is a label the parser shows and does not act on.
10. **Edge case "Spec-kit upgrade changes the grammar"**: cite the one floor that already moved,
    `T{M+1:03d}` admitting four-digit ids (`speckit-github-taskstoissues/SKILL.md:67`), as the
    fixture.

## 13. Not verified

- The four `specify` CLI invocations (`mcp --help`, `integration list`, `extension search`,
  `check`); answered from v1.3.0 source and docs instead. `specify check` has no `--json`
  and prints "Specify CLI is ready to use!" even with tools missing (`command_check.py`).
- `muse skills import --from claude --dry-run --json` output (the "portable" classification in
  `spec.md:30-31`).
- Whether Codex reads `.agents/skills` in this checkout: only `codex --help` was queried.
- The `register_version`/`register_artifacts`/`register_workflows` bodies in `server.py`; tool
  names are taken from `docs/reference/mcp.md` at the same tag.
- The github extension's web page (`extensions/github`) was not fetched separately; the
  installed README and command file are the same content and were read in full.
- The CHANGELOG's middle 46 KB was read with a keyword prompt only; entries outside the
  keywords are not reported.
