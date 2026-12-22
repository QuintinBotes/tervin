# Feature Specification: Open questions and the decision record

**Feature Branch**: `032-decisions` | **Created**: 2026-11-04 | **Status**: Draft (written 2026-11-04 against `4a5c3a9`)
**Input**: Controller ruling 14 (one Open-question row, D:1321-1322, its false sub corrected, serves
spec-kit `[NEEDS CLARIFICATION]` markers, `/speckit-clarify`, Orbit's pending questions, Utopia's
review items and Stint asks; answers land in a decision record in `tervin-work`); research
`best-of.md` section 4 and cross-cutting findings 1 and 2, `design-panels-a.md` section 4.2,
`speckit.md` sections 3 and 9, `orbit-unknot.md`. Orbit read at `7fce52f` of `~/Projects/orbit`
(local checkout; origin/main is 0.3.2) and its installed 0.2.2 `--help`. Stint is not read here.

## Context

Every sentence is true of the tree at `4a5c3a9` plus the untracked `specs/`, `.specify/` and
`.claude/skills/speckit-*` in the working tree; `D:n` is a line of
`docs/superpowers/specs/assets/claude-design/Tervin.dc.html` at `7525980`.

- **Open questions exist today, for one source.** `SpecQuestion { id, spec_id, text, resolution,
  created_at, resolved_at }` (`crates/tervin-work/src/model.rs:100-114`) is stored in
  `spec_questions` (`crates/tervin-work/src/store.rs:744-752`), written by `save_question`, read by
  `questions`, answered by `resolve_question`, an `UPDATE` of `resolution` (`:1247-1297`). The
  questions come from a `.tervin/specs/<slug>.md` file's Open questions section, minted into rows
  at read (`crates/tervin-app/src/work.rs:2030`); `SpecQuestionView` reads the board's answer first
  and the file's `resolution:` line second (`work.rs:451-463`).
- **Answering writes the board, never the file, and takes the approval off.** `spec_resolve_question`
  (`work.rs:1016-1028`, registered at `crates/tervin-app/src/lib.rs:1169`) refuses a blank answer
  with "A resolution cannot be blank. Leave the question open rather than answering it with
  nothing." (`work.rs:2508-2515`), refuses a question of another Spec, then calls
  `invalidate_approval` before `resolve_question` (`:2528-2536`); the doc comment says a resolution
  written into committed markdown "is an edit nobody asked for, and Save is the control that edits
  the file" (`:2496-2499`; the same in `ui/src/lib/api.ts:4538-4546`). `spec_approve` names the
  digest of the text shown and refuses while a question is open (`api.ts:4528-4537`,
  `ui/src/surfaces/specs/useSpecs.ts:392`); `Finding.blocks_approval` is what says so
  (`work.rs:498-511`).
- **The count is resolved-or-not over that one table.** `SpecSummary.open_questions` is
  `questions.iter().filter(|q| q.resolution.is_none()).count()` (`work.rs:413, 2109`); the row draws
  "N open questions" (`ui/src/surfaces/specs/SpecFiles.tsx:216-222`); the detail draws a label
  `open questions`, `Resolved: ...`, an input "How this was settled" and a Resolve titled "Records
  the answer in the board. The file is written only by Save." (`SpecFiles.tsx:311-325, 503-530`).
  `TaskCard` is `{ task, criteria }` (`work.rs:547-551`; `api.ts:4780`): the Board card carries no
  Spec status and no question count.
- **There is no decision record.** `tervin-work` has `VerdictRecord { id, task_id, verdict, note,
  actor, created_at }` (`model.rs:399-408`), stored in `verdicts` outside the Ledger's seal by
  ruling AF (`store.rs:909-920`; `docs/superpowers/TODO.md:194`), and `GateRequest` for a gate
  waiting on a person (`model.rs:518-536`). An actor is `MoveActor` in two columns `actor_kind`,
  `actor_name`; `Person`'s name is empty on purpose, "a login name in every row would be personal
  data" (`model.rs:209-212, 246-253`).
- **The board schema is versioned and a new table needs a new version.** `SCHEMA_VERSION` is 5
  (`store.rs:53`); `migrate` returns early on a file stamped current, so a `CREATE TABLE IF NOT
  EXISTS` added to the batch never reaches an existing file unless the version rises (`:677-679`);
  steps run before the batch in one transaction, a step may not depend on a table the batch
  creates in the same commit, and a backfill is `Upgrade::Shaped` when SQL cannot express it
  (`:59-82, 693-712`). Constitution IV makes "the SQLite schemas" and "the IPC command surface"
  plan-and-adversarial-review changes (`.specify/memory/constitution.md:55-57`); `CLAUDE.md:20-22`
  requires the same for the IPC surface and asks for an adversarial Codex review.
- **spec-kit's format.** A marker is the bracketed `NEEDS CLARIFICATION:` form inside a requirement line
  (`.specify/templates/spec-template.md:98-99`). `/speckit-clarify` asks at most five questions, each
  with 2 to 5 options or a short answer and a recommended option (`.claude/skills/speckit-clarify/
  SKILL.md:131-135, 156-157`), one at a time (`:143`), and after each answer ensures `## Clarifications`
  "just after the highest-level contextual/overview section", a `### Session YYYY-MM-DD` heading for
  today, and appends `- Q: <question> → A: <final answer>` (`:187-189`); the only new headings it
  allows are those two (`:207`). The template has no overview section before
  `## User Scenarios & Testing *(mandatory)*` (`spec-template.md:11`); every spec in `specs/` has a
  `## Context` section (ruling 19's skeleton). No spec in `specs/` has a `## Clarifications`
  heading yet (grep `^## Clarifications` is empty).
- **Orbit's contract.** `orbit questions --pending --json` prints `[{ run_id, state, questions }]`
  over every unfinished or BLOCKED run among the 200 most recent (`src/cli/commands/decide.ts:150-171`,
  `:162`), each a
  `QuestionRecord { id, runId, mode, question, evidence, options[{label, description,
  consequences}], changes, recommendation, safeDefault, material, affected, unblocked, status,
  answer, answeredBy, answeredAt, createdAt }` with status `open | answered | withdrawn`
  (`src/inquisition/store.ts:32-61`). `orbit decide <run> <q> <answer...> [--by name]` takes `-` to
  read the answer from stdin, refuses a blank (`decide.ts:76-82`), refuses a finished run that is not
  BLOCKED with "its questions can no longer change anything" (`:87`) and exit 5 (`TRANSITION_INVALID`
  is `CONFLICT`, `src/cli/exit.ts:23, 75`), and with `--json` prints
  `{ run_id, question_id, answer, chosen_option, decision_id, unblocks, ..., open_questions,
  run_state }` (`:103`). `--by` defaults to the login name and a model, worker or tool name is
  refused (`decide.ts:20`; `src/inquisition/actors.ts:2-7`; `questions.ts:326`); the decision id is
  `dec-answer-<question id>` (`actors.ts:13-15`) and `unblocks` is the question's `affected`
  (`questions.ts:357`). The installed `orbit` 0.2.2 `--help` lists the same flags for both verbs, and the `v0.2.2`
  tag's `decide.ts:80, 102` reads `-` from stdin and prints the same keys.
- **The other producers are other specs'.** 001 defines the Open question row entity, its sources
  `speckit-marker | clarify | orbit | utopia | stint` and the parser that reads markers and
  `## Clarifications` bullets (001 US1, Key Entities); 018 produces Orbit and Grill questions and
  sends them here (018 US1, US2, FR-005); 024 produces Utopia's "revised since" rows and sends
  their answers here (024 US1, FR-005); 025 draws Stint's questions and recommends that their
  answers stay Stint's (025 US3, Decisions 1). 003 FR-010 adds `question.asked {question_id, header,
  question, options, selection}` and `question.answered {question_id, answers}`, emitted for Muse's
  `userInput/request` (003 Edge Cases) and Codex's `item/tool/requestUserInput` and
  `mcpServer/elicitation/request` (027 US2 scenario 4), and both say this spec's row reads them; 033
  sends ACP elicitation here when a slice takes it (033 Assumptions).

## Design authority

- **Open question on <slug>** (D:1321-1322): an amber section (`#F5B860`, border
  `rgba(245,184,96,.28)`, fill `rgba(245,184,96,0.04)`) per open question, the header action
  `Resolve` in `#4ADE80` (D:282's button), one row `main` = the question. The sub "Answer it here and
  the spec moves to approved." (D:1322) is false: resolving takes an approval off rather than
  giving one (`work.rs:2528-2533`). It reads 001's corrected sentence, "Answer it here. Approve
  names the text on disk once nothing is open."; a spec-kit row adds "Save writes it into spec.md's
  Clarifications."; an Orbit row reads "Answer it here; orbit decide records it for run <id>.". The
  toast "Question resolved, spec is now approved" (D:1321) is false for the same reason and reads
  "Question resolved. N still open." or "Question resolved. Nothing is open; Approve this Spec is
  available.", action View (D:1321's). Both are design-file defects for the owner (ruling 14).
- **The row's other slots** come from the panel row template: the source word in the tag (D:288,
  mono, `var(--mut)` on `var(--bd)`: `spec-kit`, `clarify`, `orbit`, `utopia`, `stint`, or none for
  a `.tervin/specs` question); evidence and the recommendation in the note (D:292, "recommended: B,
  <reason>; evidence: src/auth/session.ts:84"); "blocks AC-2" in the meta (D:296); each lettered
  option a row button (D:298) in D:1310's Approve-button form, the recommended one in `#4ADE80`.
  The free-text field is the product's "How this was settled" (`SpecFiles.tsx:512`) under the row:
  the header's Resolve commits the picked option or the text. A design gap: the design draws no
  input and a recorded answer needs one (`design-panels-a.md` section 4.2).
- **Specs row** (D:1316): `tag` "Clarifying" (D:489's colour) and `meta` "N open questions" in
  `#F5B860` while N > 0; the precedence over "N of M criteria" is 001's.
- **Board card** (D:130-154): the pill (D:142) reads Clarifying (D:489) while the Task's Spec has an
  open question and no Thread state outranks it (D:571's card is `spec: "clarifying"` with a
  `waiting` pill, D:575's is `clarifying` and held, so paused, D:799); the amber line (D:145)
  reads "N open questions on <slug>" when no deadline sentence occupies it, the deadline first as
  D:571 shows; the kebab's reason (D:823-824) "Resolve open questions in this spec first" is drawn
  only when N > 0, because D:801's `canRun` is "Spec approved" and an unapproved Spec with nothing
  open needs a different sentence (001's). Using D:145 for a count is a composition, listed.
- **Decided on <slug>**: a section in D:1321's shape, title in `var(--mut)`, no header action, one
  row per decision: `main` the question, `sub` "Decided here at 10:42: B, <option text>", `meta`
  "unblocks AC-2", `go` (D:286) opening the Task on the Board or the Spec it unblocks. A design gap
  composed from D:1321, as 018's Assumed section is.
- **Empty.** No open question: no amber section, and the Specs row meta falls to criteria (001). No
  decision: no Decided section. An Orbit binary Tervin cannot resolve: no Orbit rows and 018's
  Settings row says why; nothing on the Specs surface pretends Orbit has no questions.

## User Scenarios & Testing

### User Story 1 - One answer, one record, from every Tervin-held question (Priority: P1)

Resolve, on any row whose answer Tervin carries, writes one `decisions` row in `tervin-work`
(Key Entities), takes the Spec's approval off as today (`work.rs:2528-2533`), and nothing else. The Resolve press carries `shown_sha256`, the SHA-256 of the
question text as drawn, computed by `block_engine::run::spec_hash` (`crates/block-engine/src/
run.rs:572`); the host recomputes it from the source and refuses with "This question changed after
it was shown. Read it again." when they differ (Constitution IV: an answer binds to the text
displayed). `question_resolve` (FR-003), replacing `spec_resolve_question`, writes the decision instead
of `spec_questions.resolution`; `SpecQuestionView.resolution` reads the decision first, the file's `resolution:` line
second. The actor is `MoveActor::Person` with an empty name; no `tervin ctl` verb, no agent route
and no hook writes a decision. The next
board schema step (6 at `4a5c3a9`) is `Upgrade::Shaped`: it creates `decisions`,
adds `spec_questions.source`, `.detail`, `.task_id`, and copies every resolved `spec_questions` row
into `decisions` (source `tervin-spec`, `question_ref` the row's `id`, actor person, `created_at = resolved_at`, digest of `text`).
`SpecSummary.open_questions` counts every source's open rows for the Spec (Assumed rows from 018
excluded), and `TaskCard` gains `open_questions` and `spec_slug` for the card.

**Independent Test** (`crates/tervin-work/src/store.rs` tests, `crates/tervin-app/tests/decisions.rs`
on a temporary Git repository): a `.tervin/specs/glow-chrome.md` with two Open questions lists
`open_questions: 2`; `question_resolve` on one with the right digest writes one `decisions` row
(`source: "tervin-spec"`, `actor_kind: "person"`, `actor_name: ""`), the file is byte-identical,
the Spec is `Clarifying`, the summary says 1 and the Task's card says 1; a stale digest writes
nothing; a schema-5 fixture holding one resolved question opens at the new version with one `decisions` row and
its `Resolved:` text unchanged on screen.
1. **Given** two open questions, **When** one is resolved, **Then** the toast reads "Question
   resolved. 1 still open." and the Board card's amber line reads "1 open question on glow-chrome".
2. **Given** a blank answer, **Then** the existing refusal sentence and no row (`work.rs:2508-2515`).
3. **Given** a decided question, **When** Resolve is pressed again, **Then** "Decided at 10:42. To
   change it, write the question again in the spec." and no second row: the unique key refuses it.
4. **Given** a Task under that Spec, **When** the launch modal opens, **Then** `launch_prompt`
   (`work.rs:3768-3786`) carries a `Decisions:` list, one `- <question> -> <answer>` line per
   decision on the Task or its Spec, visible in the modal before any send.

### User Story 2 - spec-kit markers resolve into spec.md's own Clarifications (Priority: P1)

A spec-kit feature's markers (the bracketed `NEEDS CLARIFICATION: <text>` form) are rows with source `speckit-marker`
(tag `spec-kit`), `question_ref` `<feature dir>#<first 12 hex of the digest of <text>>`,
so a marker moving lines is the same question and two identical markers are one. Resolve writes
the decision and does not touch `spec.md` (`work.rs:2496-2499`'s rule); the row then reads
"Answered here; Save writes it into spec.md's Clarifications." and still counts as open, because
001's parser reads the file alone and a marker without its bullet stays open (001 US1 scenario 2),
and `spec_approve` names the text on disk. Save (`clarifications_write { spec_id, file_sha256 }`)
inserts, for every unsaved decision on that feature, `- Q: <text> → A: <answer>` with `<text>`
the marker's text verbatim, which is the match 001's parser makes; under `### Session YYYY-MM-DD`
for today's local date, created after the last session if absent; under `## Clarifications`,
created if absent immediately after the `## Context` section where there is one (the skill's
"highest-level contextual/overview section", `:187`), else immediately before the heading line
beginning `## User Scenarios & Testing`, else at the end.
Every other byte is unchanged; the write is refused with "spec.md changed since it was shown"
when the file's digest is not `file_sha256`; the marker in the requirement line stays, because
rewriting a requirement is `/speckit-clarify` step 6's judgement (`SKILL.md:190-196`), not
Tervin's.

**Independent Test** (`decisions.rs`): `specs/001-x/spec.md` with two markers on FR-006 and FR-007;
both rows listed; resolve one with option B; `git diff` is empty; `clarifications_write` produces a
diff that only adds `## Clarifications`, a blank line, `### Session 2026-11-04`, a blank line and
one bullet, before `## User Scenarios & Testing *(mandatory)*`; the same Save on a spec with
`## Context` puts it between that section and the next `##` heading; 001's parser reads that marker resolved and the
count falls to 1; a second Save on the same day appends under the same heading; a write with a
digest taken before an outside edit is refused and the file is unchanged.
1. **Given** a feature whose `spec.md` already has `### Session 2026-11-03`, **When** an answer is
   saved on 2026-11-04, **Then** a new `### Session 2026-11-04` follows it.
2. **Given** an unsaved answer, **When** Approve is pressed, **Then** 001's refusal names the open
   marker; nothing says approved.
3. **Given** `specs/` in this repository, **When** the Specs surface opens, **Then** every marker is a
   row and `git status` is unchanged until a Save is pressed.

### User Story 3 - Orbit's pending questions answered through orbit decide (Priority: P2)

Rows with source `orbit` come from `orbit questions --pending --json --repo <project root>`, run
through `tervin_core::binaries` when the Specs or Board surface opens, plus the `orbit questions <run>
--json` 018's timeline reader runs on a `question` entry (018 US2); no timer. A Grill row (`source:
orbit` with no run, 018 US1) has nothing to `decide` and takes US1's path. Fields map 1:1 from `QuestionRecord`; the row attaches to the
Task 018 launched for the run and to its Spec. Resolve runs `orbit decide <run> <q> - --json --repo
<project root>` with the answer on stdin and no `--by`, so Orbit records its own default and the
board stores no login name. On exit 0 the decision row is written with `foreign_id` =
`decision_id`, `unblocks` = Orbit's `unblocks`, `chosen_option` = Orbit's; on any other exit no row
is written and the row shows Orbit's stderr line. When `open_questions` is empty 018 offers
Resume. Orbit owns its question; Tervin's row is the link to the Task, and the Decided row reads
"recorded by orbit as dec-answer-q-8f50".

**Independent Test** (`decisions.rs`, a fake `orbit` script on a temporary PATH answering recorded
JSON and logging argv and stdin): two pending questions become two rows with tag `orbit`; Resolve
"B" sends `B` on stdin with `-` and `--json` in argv and no `--by`; the row carries `foreign_id`
`dec-answer-q-1`; a fake exiting 5 with "run r1 is SUCCEEDED; its questions can no longer change
anything" leaves no row and draws that line; an `Unproven` binary draws no Orbit rows and is never
reported as not installed.

### User Story 4 - A Clarify run fills the same rows (Priority: P2)

"Clarify this spec" on a spec-kit feature opens the launch modal with a prompt naming the feature's
`spec.md`, `/speckit-clarify`'s question rules (`SKILL.md:131-157`, from the copy installed for the
routed host) and one JSON shape, `{ questions: [{ question, options: [{ label, description,
consequences }], recommendation: { option, reason }, changes, evidence }] }`, launched as 018's
Grill is (`LaunchDraft.purpose`, here a third value `"clarify"` beside 018 FR-004's two, under FR-003's review): routed by 002, read-only, write tools refused
or the Thread drawn "observed" per host. The last assistant message's `questions` become
`spec_questions` rows with `source: "clarify"` and the option set in `detail`; anything else is one
raw row and no question is made from a guess; more than five are all kept and the row says
spec-kit asks five. The skill asks one at a time (`:143`); the rows show the queue at once because
a person answers a list in any order, and that departure is written in the prompt. Answers take
US2's path into `spec.md`. A `/speckit-clarify` session run directly in a pane writes its own
bullets and rewrites the requirement line it settles (`:190-197`), which removes the marker, so 001
reads that question closed; no decision row is made from a file line, because who
chose the answer is not observable (the skill takes "yes" as its own recommendation, `:173`).

**Independent Test** (the fake ACP agent `crates/agent-runtime/tests/acp_session.rs` writes,
`fake_acp_agent.py` at `:313-322`, over a real pipe, answering canned JSON with three questions): three rows tagged `clarify`, each with its option
buttons and the recommended one marked; prose instead of JSON makes one raw row and no question;
the worktree and `specs/` are byte-identical after the Thread ends.

### User Story 5 - Utopia's, Stint's and the hosts' rows in the one shape (Priority: P3)

Utopia (024 US1): a revised fact's row carries source `utopia` and `question_ref`
`<base id>:<entity>:<predicate>:<recorded_at>` from 024's Held fact row, which has no fact id (024
Key Entities);
Resolve writes a decision here and 024 opens the spec for edit; on the next read a fact with a
decision is drawn decided, not open. Stint (025 US3): the row is drawn with tag `stint`, Resolve
fills `stint answer <task> <Qn> <letter>` into the focused pane with no carriage return, and
**no decision row is written**: the answer is typed by the person into Stint and recorded by
Stint, which Tervin reads and never modifies (025 Decisions 1, Decisions below). Hosts (003
FR-010, 027 US2 scenario 4): a `question.asked` is a row with source `agent`, the runtime's name in
the tag, `question_ref` `<thread id>#<question_id>`; Resolve hands the answer to that adapter's own
reply (003's `userInput/answer`, 027's response), which those specs own, writes the decision once the
adapter has sent it, and the row closes on `question.answered`.

**Independent Test**: 024's `utopia_panel.rs` gains one assertion, a Resolve writes one `decisions`
row with `source: "utopia"`; 025 US3's dom test gains one: the Stint Resolve calls no decision command; and a fake
Thread's `question.asked` draws one row tagged with its runtime whose Resolve writes one `decisions`
row with `source: "agent"`.

## Requirements

- **FR-001**: One `decisions` table in the board file (Key Entities), outside the Ledger's seal as
  `verdicts` is (ruling AF); `SCHEMA_VERSION` rises to the next free number (6 at `4a5c3a9`) with a
  `Shaped` step that creates the table, adds the three `spec_questions` columns and backfills.
  *(2026-11-19, review round 2: the table is created by the batch with no step, the three
  columns arrive with the story that writes them, and there is no backfill; plan.md Part S.)*
  Plan and adversarial Codex review before code (Constitution IV; `CLAUDE.md:20-22`).
- **FR-002**: A decision is written only from a person's Resolve press, carries `MoveActor::Person`
  with an empty name, and binds to `shown_sha256`; a mismatch writes nothing.
- **FR-003**: IPC: `question_list { spec_id?, task_id? }` returns every source's rows in 001's shape
  plus any decision; `question_resolve { source, question_ref, shown_sha256, chosen_option?,
  answer }` replaces `spec_resolve_question` in `generate_handler!`, `api.ts` and the tests in one
  commit (`ui/src/lib/ipc.registered.test.ts` binds them); `clarifications_write { spec_id,
  file_sha256 }` is US2's Save. FR-001's plan and review cover these.
- **FR-004**: `SpecSummary.open_questions` and `TaskCard.open_questions` are one function over all
  sources; the Specs row meta, the card's amber line and the kebab sentence read it, and
  `the_three_open_counts_are_one_number` asserts it on a fixture with one question of each source.
- **FR-005**: `DecisionSource` is one Rust enum with a TS mirror bound by
  `the_question_sources_the_row_draws_are_the_ones_the_record_stores` (Constitution VII); its
  words are 001's five plus `tervin-spec` for the `.tervin/specs` questions that exist today and
  `agent` for 003 FR-010's `question.asked`.
- **FR-006**: The spec-kit append writes only the bullet, the session heading and the section
  heading, each in `/speckit-clarify`'s exact form, and only on Save; `spec_list` and every read
  leave `specs/` byte-identical.
- **FR-007**: Orbit is reached only as a subprocess through `tervin_core::binaries`; `orbit decide`
  runs before the record and a non-zero exit records nothing.
- **FR-008**: Every row names its source in the tag slot; a question a model wrote (Clarify, Grill,
  Orbit, a host's `question.asked`) is labelled with its producer and is never drawn as Tervin's finding.
- **FR-009**: `docs/ARCHITECTURE.md`'s "A Spec has five states" section (`:172`) gains the decision
  record, and `docs/superpowers/TODO.md` moves in the same commit (Constitution workflow 5); no new
  module under `crates/*/src`, so `docs.cratemap.test.ts` is unaffected.
- **FR-010**: A new empty or refusal sentence this spec adds to `ui/src` gets its row in
  `ui/src/components/empty.dom.test.tsx`, which walks every shipped source (`:157-171`).

**Key Entities**: **Decision** `{ id, project_root, source, question_ref, question, question_sha256,
chosen_option, answer, spec_id, task_id, unblocks (JSON list), foreign_id, written_to_file_at,
actor_kind, actor_name, created_at }`, unique on `(project_root, source, question_ref)`, `spec_id`
and `task_id` `ON DELETE SET NULL` because a decision outlives the card; **Open question row**:
001's entity, rendered by one component `ui/src/components/OpenQuestion.tsx` for the Specs detail
(`SpecFiles.tsx`) and 025's Board selection; **spec_questions** gains `source`, `detail` (options,
recommendation, changes, evidence, safe default, material as JSON) and `task_id`.

## Success Criteria

- **SC-001**: Across `decisions.rs`, every Resolve writes exactly one row and every refusal (blank,
  stale digest, Orbit non-zero, re-answer) writes none.
- **SC-002**: The US2 diff adds only the lines named and `git diff --stat` shows one file changed.
- **SC-003**: `the_three_open_counts_are_one_number` passes, and the schema-5 fixture migrates with
  every existing resolution still drawn.
- **SC-004**: `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`,
  `pnpm lint` and `pnpm typecheck` are green.

## Assumptions

- 001 gives each spec-kit feature a `specs` row keyed `(project_root, slug)` so a decision has a
  `spec_id`, and its parser matches a bullet to a marker by exact trimmed text, the rule US2 writes.
- 018 owns the Grill, the `orbit.rs` subprocesses, the Assumed section and Resume; 024 the Utopia
  query and its consent; 003 and 027 the reply to a host's question; 025 the Stint rows; this spec owns the record, the
  counts, the row component and the spec-kit append.
- The installed `orbit` is 0.2.2 and the contract above is read from the 7fce52f source; the
  `--json` keys of `decide` on 0.2.2 were read from its tag, not observed from a run, so US3's fake is recorded from a real run
  before the test is trusted.

## Changes outside this repository

None. Orbit is called through its CLI and Stint is not touched.

## Decisions for the owner

1. Stint's answers stay Stint's: no decision row, as 025 Decisions 1 recommends, against ruling
   14's "answers land in a decision record". [NEEDS CLARIFICATION: overturn it and US5 writes a
   row with `source: "stint"` and no answer text when Stint's `sharpen.answered` arrives]
2. A spec-kit answer counts as open until Save writes it into `spec.md`, because the file is what
   an agent and `spec_approve` read. The alternative is counting it answered at Resolve. **Decided
   2026-12-22: open until Save.**
3. Design gaps to draw in Claude Design or accept as composed: the answer field under the row, the
   source tag, the Decided section, the card's amber line carrying a count, the Save-to-spec.md
   control; and two design-file defects to fix, D:1322's sub and D:1321's toast.
4. A decided question cannot be answered again from the row; changing a decision is writing the
   question again. A Reopen control would need a superseding row.
