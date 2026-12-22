# Feature Specification: Orbit inside Tervin

**Feature Branch**: `018-orbit` | **Created**: 2026-11-03 | **Status**: Draft
**Input**: QuintinBotes/orbit, 0.3.2 on `origin/main` (a67020f, 2026-11-03); the owner's checkout
at `~/Projects/orbit` is on `fix/dotnet-env-denial-order` (7fce52f, 0.3.1). Rewritten 2026-11-03
against Tervin commit `4a5c3a9`; every path below was read in one of those two trees that day.
Orbit paths are relative to the orbit checkout, Tervin paths to this repository.

## Context

**What Orbit is.** A Claude Code plugin plus the `orbit` CLI: a goal becomes a frozen policy and a
contract, isolated workers implement and verify, Codex reviews read-only through `codex exec`
(`src/adapters/codex.ts:1-6`), and a report ends the run. Run states are `CREATED .. SUCCEEDED,
BLOCKED, EXHAUSTED, IMPOSSIBLE, CANCELLED` (`src/core/run-states.ts:5-24`), the last five terminal
(`:28`). Modes are `supervised | autonomous | autonomous-delivery | release` (`src/policy/config.ts:54`);
the delivery modes commit, push the task branch and open a pull request (`src/delivery/deliver.ts:1-3`).
Code goes to Codex only when a person writes `providers.codex.data_policy_eligible: true` in
`.orbit/config.yaml` (`README.md:126-140`). The live demo has run only in part against real providers
(`docs/gaps.md:85`, G39, a blocker): Tervin repeats that sentence wherever it offers Orbit.

**The CLI contract, read at 0.3.2.** `orbit run --goal - [--mode <m>] [--foreground | --detach]`
reads the goal from stdin (`src/cli/commands/run.ts:26, 30`); `--detach` hands the run to the
service, `--foreground` drives the run in the calling process (`:21-22`). With `--json`, a foreground
run's first stdout line is `{"type": "started", run_id, mode}` (`:84`) and a detached run prints
`{run_id, state, mode, detached, service_running}` (`:75`); the installed 0.2.2 bundle prints the same
`started` line. `orbit service status --json` exits 0
only when the service is loaded (`src/cli/cli.ts:80`). `orbit status --json` answers `{runs: [{id,
state, paused, cancel_requested, mode, goal, created_at, last_progress_at}], controllers}`
(`src/cli/commands/status.ts:224-227`). `orbit timeline <id> --follow --json` prints one JSON object
per line until the run ends or blocks (`src/cli/commands/timeline.ts:15, 82`); an entry is exactly
`key, at, time, event, category, kind, text, event_id, data` (`src/observability/timeline.ts:34-52`),
`category` the closed union `state, route, attempt, worker, candidate, check, verdict, review,
question, delivery, policy, cost, budget, recovery, error, decision, event` (`:15-32`). `orbit
questions --pending --json` answers
`[{run_id, state, questions: QuestionRecord[]}]` (`src/cli/commands/decide.ts:170`); a `QuestionRecord`
is `id, runId, mode, question, evidence[], options[], changes[], recommendation {option, reason} |
null, safeDefault {exists, option, reason} | null, material, affected[], unblocked[], status, answer,
answeredBy, answeredAt, createdAt` (`src/inquisition/store.ts:41-61`). `orbit decide <run> <q> - [--by name]` reads the answer from stdin
(`decide.ts:81`) and answers JSON with `decision_id` and `open_questions` among its fields (`:103`).
`orbit report <id> --json` is `FinalReport` (`src/controller/report.ts:63-136`): `schema
'orbit.final/1'`, `outcome`, `criteria[{id, statement, mandatory, status, artifacts}]`, `checks[]`,
`evidence {verdict, tree_hash, candidate_revision} | null`, `reviews[{provider, model, verdict,
findings}]`, `revision {base, candidate, branch, candidate_ref, ..}`, where `branch` is non-null only
when delivery created it (`:107-108`), so it is `null` in `supervised` and `autonomous`, and
`candidate_ref` is the pinning ref (`:109-110`). `orbit verify <id> --json` answers `{run_id,
candidate_id, tree_hash, verdict, exit_code, criteria[], checks[], fail_reasons[],
incomplete_reasons[], unverified[]}` (`src/cli/commands/verify.ts:139-151`). `orbit doctor --json` is `{ok, checks[{id, status,
fix}]}` (`src/cli/commands/doctor.ts:64-79`). Exit codes: 0 OK, 1 FAILURE, 2 USAGE, 3 NOT_FOUND, 4
CONFIG, 5 CONFLICT, 7 ENVIRONMENT, 10 BLOCKED, 11 EXHAUSTED, 12 IMPOSSIBLE, 13 CANCELLED, 14 and 15
for `verify`, 20 PAUSED (`src/cli/exit.ts:12-37`). Candidates are pinned under
`refs/orbit/<run>/candidates/<seq>` (`src/evidence/candidate.ts:14`).

**The inquisition.** It has no command: `/orbit:inquisition` runs it inside Claude Code and the
controller runs it for unclear goals (`README.md:237-238`). What exists is a procedure
(`plugin/skills/inquisition/SKILL.md:17-25`: gather evidence, choose a mode, resolve what inspection
can, ask only about material uncertainty, highest impact first), the rule that only a person's
answers are recorded (`:50-52`), and `schemas/inquisitor-output.schema.json`, whose required keys
include `questions` and `autonomous_decisions` (`:6`). A question is `question, changes[]
(implementation | proof | authority | scope), evidence[], options[{label, description,
consequences}], recommendation, recommendation_reason, safe_default {exists, option, reason},
material, affected_work[], unblocked_work[]` (`src/contract/model-outputs.ts:199-210`). The schema
is not in `plugin/` (`ls plugin/` lists no `schemas`), so Tervin vendors it.

**What Tervin cannot see.** Workers start with `--setting-sources ''` and `--strict-mcp-config`
(`src/adapters/claude.ts:536-538`), so Tervin's hooks and Rules never see a worker's tool call.
Every Orbit action is drawn as Orbit's report, never as observed and never as gated. Orbit's own
guard answers deny or nothing (`src/policy/guard-hook.ts:8-14`), compatible with Constitution IV.

**Hosts.** Claude Code is the only interactive host; Codex reviews only; Muse exists only on
`origin/feat/108-muse-reviewer` (`git branch -r`), as a reviewer. The plugin's two hooks use
`"command": "node", "args": [...]` (`plugin/hooks/hooks.json:10, 24`), the one error class Muse's
validator reports (premises report, 018 row 12); spec 004 owns the shape.

**The tree today.** No Orbit code: `grep -rli orbit crates/*/src ui/src` finds nothing; the adapters
are `acp, claude, codex, local` (`crates/agent-runtime/src/`). The `orbit` on PATH is the Claude
plugin cache's 0.2.2 (`orbit --version`), whose `--help` lists every verb above; main is 0.3.2.
The Ledger has the actor this spec needs, `Actor::External { tool }` (`crates/block-engine/src/run.rs:68`),
drawn `<tool> (self-reported)` (`ui/src/surfaces/runs/useRuns.ts:17`), and `Outcome::Unobserved` for an
end Tervin never saw (`run.rs:24, 204`). The board's `MoveActor` is `Person | SpecApproval | Verdict |
Agent { runtime_id } | Unknown` (`crates/tervin-work/src/model.rs:210-232`) in columns `actor_kind`,
`actor_name` (`:201-203`); `Agent` is "a named agent runtime", which Orbit is not. `GateKind` is `Spec |
Plan | Pr` (`crates/tervin-core/src/work.rs:186-190`); `DeadlineKind` is `NothingWaiting | AgentWaits |
FailsOpen` (`model.rs:415-445`). `Criterion { text, test_name, met_at }` (`:187-194`); `met_at` is
written from a person's tick (`crates/tervin-app/src/work.rs:2869`). The transition table has
`in_progress -> blocked` (`crates/tervin-work/src/status.rs:165`), `in_progress -> in_review` (`:164`)
and `blocked -> in_progress` (`:202`). `Task.branch` is the branch a launch cut (`model.rs:156-158`).
`LaunchConfig` carries `prompt`, `disallowed_tools` and `env` (`crates/agent-runtime/src/runtime.rs:172,
183, 192`); only the Claude adapter reads `disallowed_tools`, as `--disallowedTools`
(`crates/agent-runtime/src/claude/mod.rs:401-403`), and no other adapter does (grep). The sealed
row's `Outcome` is `Ok | Failed | Interrupted | Unobserved | Refused` and its `Gate` includes
`Ungated` for "no rule asked about this action" (`crates/block-engine/src/run.rs:134-151, 194-210`).
`.orbit/config.yaml` names the commands Orbit runs: the checks and `install_command` (orbit
`templates/config.yaml:82-84, 209-212`). `task_launch` (`work.rs:4047`) cuts `task/<key>` (`:3708`) and writes Ledger rows at
`:3955` and `:3981`. Registered IPC includes `run_list`, `run_trace`
(`crates/tervin-app/src/lib.rs:1145-1146`), `spec_resolve_question`, `task_launch`,
`task_criteria_set`, `task_verdict`, `gate_list`, `gate_answer` (`:1169-1184`).
`SpecSummary.open_questions` (`ui/src/lib/api.ts:4400`) is what D:824's refusal reads; the Agents
inbox counts decisions (`ui/src/surfaces/agents/useAgents.ts:728`). Roles are not plumbed into Runs
rows (`docs/superpowers/TODO.md:188-189`); a person's answer writes no sealed row, ruling AF
(`TODO.md:194`); Insights is unbuilt (`ui/src/components/UnbuiltSurface.tsx:56`), so `orbit stats`
is spec 011's.

## Design authority

Pixel authority is `docs/superpowers/specs/assets/claude-design/Tervin.dc.html` at `7525980`;
`D:n` is a line in it. Nothing in the design names Orbit, a grill or an inquisition (grep: only
`clarifying`); every Orbit element below lands in a designed slot or is named a gap.

- **Open question** D:1321-1322: one amber section per open question, action `Resolve`. Its fields
  are spec 001's Key Entity, filled here from Orbit's question shape; the sub reads as 001 corrected
  it. Empty: no section, and the Specs row's `meta` (D:1316) reads "N of M criteria".
- **Assumed**: a second section in D:1321's shape, title "Assumed on <spec>" in `--mut`, one row per
  non-material question with a safe default, action `Overturn`. A design gap composed from D:1321.
- **Clarifying** D:489 on the status pill (D:142) while a material question is open; the menu reason
  D:823-824 "Resolve open questions in this spec first" on Start agent run. **Card meta** D:143:
  `$cost` from the timeline's `cost` entries, "N files" absent (Orbit does not report it).
- **Card menu** D:825-831 has six rows. Two are added, "Grill this Task" and "Run with Orbit", each
  composed from the row at D:150 with D:151's reason line when off: "Grill needs a Spec to hang its
  questions on" and `orbit doctor`'s first failing `fix`. A design gap, as is the **Orbit consent
  sheet**: a Glow `Modal` at D:416's geometry with the goal, the command line, the mode, what leaves
  the machine and the doctor rows. **Launch modal** D:416 is where a Grill shows its prompt before
  anything is sent; D:450 holds a refusal.
- **Needs your answer** D:1309-1311: one row per open Orbit question, main = the question, sub =
  "Orbit run <id>, BLOCKED since <time>", note = "Orbit run, parked until you answer; nothing is
  running", `go` opens the Specs panel. Empty keeps D:1311's sentence.
- **Runs** D:1337: main `run_<id>  orbit`; no role glyph until 005 plumbs roles into Runs rows.
  **Trace** D:1346-1354: panel title "Trace of run_<id>, as reported by orbit"; a row's tag is
  Orbit's `category` word, main `text`, meta `time`. None of the five design tags is used: each is
  a claim about what Tervin did, and Tervin did nothing here.
- **Verdict** D:1370-1372: the sub carries Orbit's outcome and criteria count; the note slot
  (D:1371) reads "Orbit's workers ran outside Tervin's hooks; Tervin held none of their actions."
  **Changes** D:1373 reads the branch `revision.branch` names, or `revision.base..revision.candidate`
  when it is `null` (US3).
- **Settings**: `doctor` rows in the Context panel (D:1451-1455) under orbit's per-host plugin row,
  which 004 US3 draws; until 016's stacked page lands, beside the
  `mcp.json` row (`ui/src/surfaces/settings/agents.tsx:158-161`); the version is `orbit --version`'s,
  the binary `tervin_core::binaries`'s answer (`binaries.rs:87-97`), each arm its own sentence.

## User Scenarios & Testing

### User Story 1 - Grill this Task before launch (Priority: P1)

"Grill this Task" opens the launch modal (D:416) with a prompt the host composes: the Task's title,
body and criteria, the Spec's on-disk text, Orbit's procedure (`SKILL.md:17-25`, vendored with the
orbit commit named) and the vendored schema, ending "answer with one JSON object matching this
schema". The launch is `task_launch` with `LaunchDraft.purpose = "grill"`: the routed host (002), the
Task's worktree, and the host's write and edit tools refused: on Claude Code through
`disallowed_tools` (`--disallowedTools`, the runtime's own refusal, not a hook); on Codex (027) and
Muse (003), which do not read that field, through a Tervin Rules deny on the host's gate. Where the
host has no gate yet the Thread's row says "observed" and the Grill is read-only by prompt only,
said in the same row; otherwise it says "gated". The
last assistant message is parsed as `questions[]` in the `model-outputs.ts:199-210` shape; every
other key is kept raw. A material question becomes an Open-question row with `source: orbit`; one
with `safe_default.exists` and `material: false` lands in Assumed with `safe_default.reason`. While
a material question is open the card is `Clarifying` and Start agent run is refused with D:824's
sentence. `Resolve` records the person's option letter or text as 032's decision record with
`MoveActor::Person`; a `changes` including `proof` also writes an unmet Criterion through
`task_criteria_set`; otherwise the answer is a line in the next launch prompt. No Ledger run is
written for the answer (ruling AF). Output that is not JSON, or lacks `questions`, is one row with
the raw text and makes no question from a guess.

**Independent Test**: a temporary repository, a Task under a Spec, a fake host over a real pipe (the
Python fake ACP agent in `crates/agent-runtime/tests/acp_session.rs:313-322`) answering a canned inquisitor JSON with one material
question and one non-material with a safe default. One Open-question row and one Assumed row appear;
the card reads Clarifying; Start agent run is refused with the sentence; Resolve with "B" writes one
decision record with actor `person` and the card leaves Clarifying; a second fixture answering prose
makes zero questions and one raw row; `specs/` and the worktree are byte-identical afterwards.
1. **Given** a Task with no Spec, **When** the menu opens, **Then** the Grill row is off with its
   reason line, never silently disabled.
2. **Given** a Grill Thread on Codex before 027 lands, **When** it answers, **Then** the row reads
   "observed" and the
   questions are still drawn: a question is a report, not a gate.
3. **Given** `changes` is `["proof"]`, **When** resolved, **Then** the Task gains one unmet
   Criterion whose text is the answer and `met_at` stays `None`.

### User Story 2 - Run a Task with Orbit and watch it (Priority: P1)

"Run with Orbit" runs `orbit doctor --json` first; a failing check is a row with its `fix`. A missing
`.orbit/config.yaml` offers "Initialise Orbit here", which runs `orbit init` after naming the file
and the git exclude it writes. The consent sheet shows the goal (title, body, each criterion on its
own line, the Spec path), the command line `orbit run --goal - --repo <project root> --mode <mode>
--foreground --json`, the check commands and `install_command` `.orbit/config.yaml` names with the
file's SHA-256 (Launch binds to that digest and is refused if the file changed before the spawn,
because a cloned config is commands Orbit will run, Constitution III), the sentence "The goal and the repository go to Claude through Orbit's workers; to
Codex only if `.orbit/config.yaml` sets `providers.codex.data_policy_eligible: true`" (read from the
file, never written), and G39's sentence. Launch spawns the child as Tervin supervises the daemon,
goal on stdin; `--detach` is offered only when `orbit service status --json` exited 0. The run id is
the `run_id` of the child's first stdout line (`run.ts:84`; `run_id` of the one object with
`--detach`, `:75`). A second child, `orbit timeline
<id> --follow --json`, is read line by line into the trace; a `question` entry runs `orbit questions
<id> --json` once; a `cost` entry updates the card's `$cost`. The card moves `in_progress` on launch
(actor Person, as `task_launch`), `blocked` on BLOCKED (`status.rs:165`), `in_review` on SUCCEEDED
(`:164`), the Orbit-driven moves with a new `MoveActor::External { tool: "orbit" }`, the Ledger's own
word, in the existing two columns. Pill: running states `Running`; BLOCKED `Waiting on you` with open
questions, else `Paused`; SUCCEEDED `Waiting on you` (a verdict is due); EXHAUSTED and IMPOSSIBLE
`Failed`; CANCELLED `Paused`. An open question is an Open-question row (`source: orbit`, fields 1:1
from `QuestionRecord`) under the Task's Spec and an inbox row (D:1309) with
`DeadlineKind::NothingWaiting`; Resolve runs `orbit decide <run> <q> -` with the answer on stdin,
keeps `decision_id` in 032's record, and when `open_questions` is empty offers Resume, which runs
`orbit resume <id> --foreground --json` the same way, starts a fresh `timeline --follow` (the first
one stopped at BLOCKED, `timeline.ts:15`) and moves the card `in_progress` (`status.rs:202`). Each
`run` or `resume` child is one sealed row, written when it exits because a row is never updated:
actor `External { tool: "orbit" }`, gate `Ungated` (no rule asked about it and Tervin could not see
its workers), `task_id` set, `intent` holding the command line and the goal, the exit code, outcome
`Ok` on 0, `Interrupted` on 10 (BLOCKED: parked for a person, not failed), 13 (CANCELLED) and 20
(PAUSED), `Failed` on 11, 12 and any other non-zero exit, `Unobserved` when Tervin exits first.

**Independent Test**: a fake `orbit` script first on PATH answering `doctor --json` with `{ok: true,
checks: []}`, `run` by printing one `started` line and exiting 10, `status --json` with one run, `timeline --follow --json` by
replaying a recorded NDJSON with a `question` and a `cost` entry, `questions <id> --json` with one
question, `decide` with `open_questions: []`, `resume --foreground` by exiting 0, `report --json`
with a recorded `orbit.final/1`. The card walks `in_progress`, `blocked`, `in_progress`, `in_review`;
the inbox holds one row then none; the trace holds every replayed line with Orbit's category as its
tag and no `ran`, `observed` or `refused` tag; the Runs row reads "orbit (self-reported)"; the sealed
rows are two, exit 10 `interrupted` then exit 0 `ok`, both `ungated`; no string on the path contains "approved".
1. **Given** `orbit` is `NotInstalled` or `Unproven`, **When** the card menu opens, **Then** the menu row is off with
   `binaries.rs`'s own sentence and nothing is spawned.
2. **Given** Tervin closes while the run is live, **When** it next launches, **Then** the row is `Unobserved` and the card's
   status is re-read from `orbit status --json`, never assumed.
3. **Given** a timeline line that is not JSON, **When** it is read, **Then** it is a raw row and the follow continues.
4. **Given** a delivery mode is chosen, **When** the consent sheet draws, **Then** the sheet names the remote from `git config --get
   remote.origin.url` and the words "Orbit will push" before Launch is enabled.

### User Story 3 - Orbit's report meets the verdict (Priority: P2)

On SUCCEEDED, EXHAUSTED or IMPOSSIBLE, `orbit report <id> --json` is read once. Each report
criterion is matched to a Task criterion on exact `statement` text (the goal carried them
verbatim); a match draws "orbit: <status>, N artifacts" beside the criterion and never sets
`met_at`; unmatched ones are listed beneath as "Orbit added N criteria of its own". The verdict sub
reads "Orbit run <id>: <outcome>, K of M mandatory criteria supported, review <verdict> by <provider> (as
reported)" and the note slot carries Design authority's sentence. When `revision.branch` is
non-null, `Task.branch` becomes it so Changes (D:1373) and 013 US2's merge queue read Orbit's branch.
When it is `null`, which it is in `supervised` and `autonomous` (`report.ts:107-108`), `Task.branch`
is unchanged, Changes reads `revision.base..revision.candidate`, and the candidate stays pinned at
`revision.candidate_ref`; Tervin writes no ref [NEEDS CLARIFICATION: decision 4, what Approve and
merge does with an Orbit candidate that has no branch]. Tervin pushes nothing.
"Verify with Orbit", a person's click (FR-002), runs `orbit verify <id> --json` and draws its
`verdict` (exit 0 PASS, 14 FAIL, 15 INCOMPLETE, `exit.ts:31-34`) in the sub as "Orbit verify:
<verdict> on <tree_hash>, as reported by orbit", with `fail_reasons` and `incomplete_reasons` as rows:
this is the factory's Orbit verify step (goal item 3), observed by Tervin as an exit code and JSON
and never drawn as Tervin's gate [NEEDS CLARIFICATION: decision 5, whether FAIL or INCOMPLETE
refuses Approve and merge]. `task_verdict`'s three endings are unchanged.

**Independent Test**: the recorded `orbit.final/1` with two criteria, one matching a Task criterion;
the matched row carries Orbit's status and `met_at` is `None`; the other is listed under the
sentence; the sub names the counts; `Task.branch` equals `revision.branch`; Approve and merge runs
the existing path on that branch. A second fixture with `revision.branch: null` leaves `Task.branch`
unchanged and Changes reads `base..candidate` of a real temporary repository; a fake `verify --json`
exiting 14 draws "Orbit verify: FAIL" with its reasons.
1. **Given** `evidence` is `null`, **When** the verdict draws, **Then** the sub reads "no evidence record" rather than a count.
2. **Given** `report` exits 3, **When** the verdict draws, **Then** the panel says the report was not found and the verdict bar
   stays usable on what Tervin holds.

### User Story 4 - Orbit on three hosts (Priority: P3)

Changes in the orbit repository, tracked by 004: both handlers in `plugin/hooks/hooks.json` move to
the shell form ruling 11 names, so `muse plugins validate` passes; `feat/108-muse-reviewer` is
merged, giving Orbit a Muse reviewer. Settings draws Orbit's presence per host from each host's own
`plugin list --json` (004 US3). Nothing in Tervin changes for this story.

**Independent Test**: 004's per-host validation fixture reports `valid` for `orbit/plugin` after the
hook change; Settings shows the plugin on each host that lists it and an absence sentence elsewhere.
1. **Given** orbit's two handlers in shell form, **When** `muse plugins validate plugin` runs in the
   orbit checkout, **Then** it reports `valid` with no `args` error.
2. **Given** a host whose `plugin list --json` omits orbit, **When** Settings draws, **Then** that
   host's cell is an absence sentence, never "installed".

### Edge Cases
- A question answered in a terminal by hand: a Resume re-reads `questions <id> --json` and the row
  closes as "answered outside Tervin", with no actor.
- `orbit` 0.2.2 on PATH while the contract is 0.3.2's: a verb answering exit 2 (USAGE) is drawn as
  that exit with the version named, never as "Orbit failed".
- `.orbit/` arrives with `git clone`: data until a person consents to it; Tervin reads
  `providers.codex.data_policy_eligible`, the checks and `install_command` of `config.yaml` only to
  draw them on the consent sheet, writes none, and runs nothing itself. Launching Orbit runs those
  commands, which is why the sheet shows them and binds to the file's digest (Constitution III).

## Requirements

### Functional Requirements
- **FR-001**: An Orbit run source in `crates/tervin-app/src/orbit.rs` (named in
  `docs/ARCHITECTURE.md` in the same commit, which `docs.cratemap.test.ts` requires) reads the CLI's
  JSON and NDJSON only and imports no Orbit code (Constitution V).
- **FR-002**: Only a person's click starts `run`, `resume`, `repair`, `verify` or `init`, each after
  a sheet naming the command line and what leaves the machine; `decide` runs only with a person's
  answer; `--by` is passed only once 015 provides a name.
- **FR-003**: Timeline entries are trace rows of the run's sealed row, kept verbatim, tagged with
  Orbit's `category`; none feeds a `BlockBuilder`, none carries `read`, `ran`, `refused`, `observed`
  or `handoff`, and no Orbit action is ever drawn as gated.
- **FR-004**: The Grill is host-neutral: a Thread on the routed host with the vendored procedure and
  schema; `LaunchDraft` gains `purpose: "work" | "grill" | "clarify"`, the last being 032's
  read-only clarify Thread (IPC surface: plan and adversarial review). Only `questions[]` is parsed; a parse failure makes one raw row.
- **FR-005**: Orbit questions, from a Grill or from `questions --pending`, are spec 001's
  Open-question rows with `source: orbit`, drawn at D:1321 and D:1309, and resolve into spec 032's
  decision record with `MoveActor::Person`; `GateKind` gains no arm.
- **FR-006**: `MoveActor` gains `External { tool }`, stored in `actor_kind`, `actor_name`; the
  commit names `every_status_has_a_row_so_a_move_is_never_undefined` and the `from_columns` test it
  extends. The transition table gains no edge.
- **FR-007**: Each `run` or `resume` child's sealed row is written through `append_run` with actor
  `External` and gate `Ungated`; a new
  writer of sealed rows gets the plan and adversarial review Constitution IV requires.
- **FR-008**: `met_at` is never set from a report; Orbit's status is drawn beside the criterion.
- **FR-009**: Every string the feature draws about an Orbit action says "reported" or names Orbit;
  `no_orbit_row_claims_a_gate_or_an_observation` fails on "approved", "gated" or "observed" in them.
- **FR-010**: The binary is `tervin_core::binaries`'s answer and the version drawn is `orbit
  --version`'s; `Unproven` is never drawn as `NotInstalled`.

### Key Entities
- **Orbit run**: `run_id`, `task_id`, `mode`, `state` (Orbit's word), `branch`, the sealed row ids,
  the captured timeline path under Tervin's data dir.
- **Open question row** (001's entity, `source: orbit`): filled 1:1 from `InquisitorQuestion` or
  `QuestionRecord`, plus `orbit_run_id` and `orbit_question_id` when Orbit holds it.
- **Assumed item**: `statement`, `reason` (`safe_default.reason`), `overturned_at`.
- **Decision**: 032's record, carrying `decision_id` from `orbit decide` when there is one.

## Success Criteria
- **SC-001**: US1's test passes on the ACP fixture: two rows, the refusal, one decision with actor
  `person`, zero questions from prose, no byte changed under `specs/`.
- **SC-002**: A goal entered in Tervin runs to an Orbit report against the fake `orbit` without
  another terminal; the Runs row reads "orbit (self-reported)" and every trace tag is an Orbit
  category word.
- **SC-003**: `muse plugins validate orbit/plugin` reports `valid` after US4's hook change.
- **SC-004**: `no_orbit_row_claims_a_gate_or_an_observation` is green over every string added.

## Assumptions
- 001's Open-question row and 032's decision record land before US1 and US2; 002 routes the Grill
  Thread, 027 gates it on Codex and 003 on Muse; 005 plumbs roles into Runs rows later; 013 US2's
  merge queue reads `Task.branch`; 004 US3 draws the per-host plugin rows in Settings.
- The contract is 0.3.2's source; the installed 0.2.2 lists the same verbs in `--help`. Every verb
  runs with `--repo <project root>`; Orbit's worktrees and refs are its own and Tervin never deletes
  them. The four suites in CLAUDE.md gate every commit; the IPC, `MoveActor` and Ledger-writer
  changes get a plan and an adversarial review first.

## Changes outside this repository
- orbit: `plugin/hooks/hooks.json` handlers to shell form (004); merge `feat/108-muse-reviewer`.

## Decisions for the owner
1. Whether Tervin offers `autonomous-delivery` and `release` at all: Orbit's own git pushes and opens
   the pull request, outside 013 US5's PR path and 015's GitHub App. Recommended: `supervised` and
   `autonomous` only in v1; delivery modes stay a terminal command.
2. Design gaps to draw in Claude Design or accept as composed: the two menu rows with reason lines,
   the Orbit consent sheet, the "Verify with Orbit" action, the Assumed section, the "orbit:" column beside a criterion, the inbox
   row for an Orbit question.
3. Whether Orbit's Codex review counts as the factory's review gate for an Orbit-run Task, or 020's
   review-voice runs on the branch regardless. Recommended: 013 US2 decides per queue; both are
   drawn as reported.
4. What Approve and merge does on an Orbit-run Task whose report has `revision.branch: null` (every
   `supervised` and `autonomous` run): cut `task/<key>` at `revision.candidate`, a ref write the
   verdict sheet names, or refuse with "Orbit delivered no branch; the candidate is
   <candidate_ref>". Recommended: cut the branch on the person's press, since decision 1 makes
   these the only v1 modes.
5. Whether `orbit verify`'s FAIL or INCOMPLETE refuses Approve and merge or is drawn beside it.
   Recommended: refuses, with the reasons as the refusal, since goal item 3 lists it as a gate.
