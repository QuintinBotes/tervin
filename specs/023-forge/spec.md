# Feature Specification: What Tervin takes from Forge

**Feature Branch**: `023-forge` | **Created**: 2026-11-03 | **Status**: Draft (rewritten 2026-11-03 against `f4d0a10`)
**Input**: QuintinBotes/forge 0.1.0, Apache-2.0 (`~/Projects/forge/pyproject.toml:3,7`, `LICENSE`); Tervin is MIT (`Cargo.toml:21`), so every port here is a reimplementation from Forge's design and no Forge file is copied. Research: `docs/research/2026-11-03-factory/forge.md`, `docs/research/2026-11-03-factory/best-of.md` §5, `docs/research/2026-11-03-factory/premises-018-026.md` rows 023.1-19; factory plan wave 5 (`docs/superpowers/plans/2026-11-03-v3-factory-plan.md:41`). Design lines are `D:n` in `docs/superpowers/specs/assets/claude-design/Tervin.dc.html` at `adfdf4a` (ruling 1).

## Context

**Forge is not run and its loop is not ported.** Forge needs Postgres, Redis, MinIO, Celery and Caddy beside a desktop app (`~/Projects/forge/README.md:124-129`) and calls itself "pre-1.0, not production-ready" (`README.md:7`). Its Claude and Codex path runs them as tool-less text oracles, but only on the owner's unpushed `software-factory-programme` branch, 27 commits ahead of `origin/main` (`fef937c`), whose `ProviderName` is `anthropic | openai` (`premises-018-026.md` row 023.3). Tervin drives hosts as full agents behind `AgentRuntime` (`crates/agent-runtime/src/`), the opposite model, so neither the published nor the branch loop is taken. The v3 source spec's Forge API sketch (`docs/superpowers/specs/2026-09-01-tervin-v3-source-spec.md` §9: `POST /api/runs`, an SSE event route, `/approve`, `GET /api/board`) names routes Forge does not have: Forge's are `POST /agent/runs` (`apps/api/forge_api/routers/agent.py:72,328`) and `POST /approvals/{approval_id}/decision` (`routers/approvals.py:60,190`), and no router under `apps/api/forge_api/routers/` serves `text/event-stream` (`docs/research/2026-11-03-factory/forge.md:75-80`). The sketch is retired. This spec launches nothing and emits no Thread, so spec 010's clause about runs observed by Forge (`specs/010-fleet-graph/spec.md:102`) has nothing to draw.

**What is taken, and who owns it.** Each row names the Forge file the port follows (FR-001) and whether the owner spec names the row at `f4d0a10`'s specs.

| From Forge | Forge file | Into | Owner | Named there today |
|---|---|---|---|---|
| R to A to T traceability, `satisfied` only with all three hops | `packages/spec-engine/forge_spec/traceability.py:22-52` (89 lines) | `tervin-work` validation and the Specs Traceability panel | this spec, US1-US3 | `specs/001-factory-pipeline/spec.md:92-93`, `016:12`, `019:6-7` |
| Criteria carrying `req_refs`; requirements with ids | `forge_spec/criteria.py:3-4`; `manifest.py:19-29` | the `.tervin/specs` grammar | this spec, US2 | this spec |
| Deterministic supervisor, five patterns, never-widened role tools, all-or-nothing merge | `forge_coordinator/selector.py:1-26`, `merger.py:1-7` | coordinator; merge queue | 012; 013 US2 | `012:4,18`; `013:152-166` |
| Red-team on a different provider | `forge_coordinator/red_team.py:75-76` | launch option, off by default | 012 (cites FR-002 here) | `012:66` |
| Sandbox Dockerfiles, squid egress, hardening, strengthen-only tiers | `deploy/sandbox/`, `forge_agent/sandbox/selection.py:1-7` | isolation | 008 | `008:4,18,103,126` |
| RRF k=60 fusion | `forge_knowledge/fusion.py` (56 lines) | knowledge | 014 | `014:23` |
| MCP gateway rules: read-only default, namespaces, RFC 8707 tokens, approval for writes | `forge_mcp/security.py`, `approval.py` | Tervin's MCP surfaces | 014 | not named; decision 1 |
| Replay cassettes, JSON by call index | `forge_agent/replay/cassette.py:1-10` | timeline replay | 010 | not named; decision 1 |
| Cost `unpriced`, never zero, for a run nothing prices | `forge_obs/cost/meter.py:79`, `pricing.py:33` | cost display | 011 | not named; decision 1 |
| In-toto Statement over a run's facts | `forge_contracts/attestation.py:1-30` | one Run's trace, unsigned | this spec, US4 | this spec |

**Forge's own test hop is a plan, not an observation.** `traceability.py:42` sets `satisfied = bool(acceptance_ids and task_refs and test_refs)`, and `test_refs` are synthesised paths: `tasks.py:29-35` "the agent runtime writes the real test at this path during implementation". That is the one piece of the design this spec corrects rather than follows: Tervin's third hop is an observation or it is `Open`.

**What the tree holds for traceability today.**
- `crates/block-engine/src/spec_file.rs` reads five headings (`:83-91`); Requirements, Constraints and Decisions are joined into one string each with no ids (`:315-317`); a criterion is `{text, met, test_name}` with `(test: name)` read out of the line (`:38-50`, `:405-415`); `Frontmatter {id, title, repos, execution_mode, skill_profile}` (`:97-104`). `no_route_here_writes_or_runs_anything` (`workspace_dir.rs:1785`) scans it.
- `SpecDetail.requirements` is a string and `criteria` is `SpecCriterion[]` (`ui/src/lib/api.ts:4466-4472`, `:4435-4440`). A Task's `Criterion {id, task_id, text, test_name, met_at}` (`crates/tervin-work/src/model.rs:187-194`; `store.rs:847-856`) has no link to the Spec criterion it came from; the board is at schema 5 (`store.rs:53`).
- `spec_validate` returns `read_spec(...).findings` (`crates/tervin-app/src/work.rs:1032-1040`, `:2541-2543`); `Finding {kind, message, blocks_approval}` with kinds `frontmatter, section, question, file, identity` (`:499-511`); an empty Requirements section and no criteria are findings that do not block (`:3307-3329`); approval refuses on the blocking ones only (`:2433-2440`).
- Nothing draws a hop: `grep -rni traceab ui/src crates/*/src` finds only two comments about table rows (`ui/src/design/glow/glow.css:1850`, `ui/src/design/glow/Table.tsx:14`); the Specs row draws "N of M criteria met" as its one fraction (`ui/src/surfaces/specs/SpecFiles.tsx:16-18`, `:206-213`); `docs/superpowers/TODO.md:192` records "Traceability is what a criterion's `(test: name)` parenthetical carries and no further".
- `test.completed` carries `suite`, three counts and `block_id`, and no test name (`crates/tervin-core/src/events.rs:449-459`), so no event in this tree can say which test passed. The only per-test observation available is Warden's store, keyed `<filePath>::<name>` (`.warden/requirements.yaml:10-12`), `<suite>::<name>` for cargo (`:25-29`); spec 019 owns reading it (`specs/019-warden/spec.md:6-8`, 19 names this spec's US1 as the panel its last hop fills).
- Spec 001 FR-001 adds `crates/block-engine/src/speckit.rs`, reading `FR-###` and `SC-###` lines as requirements with ids and `SC-###` as the criteria (`specs/001-factory-pipeline/spec.md:118-126`, `:251`); the file does not exist yet. The traceability function below takes both readers' output through one shape.

**What the tree holds for export.** No route exports the ledger as a whole; one trace is copied as Markdown in Runs (`TODO.md:195` ruling AM): `run_trace_markdown` (`work.rs:964-972`, `render_run_trace_markdown` `:872-900`) through `lib/clipboard.ts` (`ui/src/surfaces/runs/useRuns.ts:115-126`). The chain "is tamper-evident, not tamper-proof, and it is not signed ... Nothing in Tervin may describe an export from here as signed until that changes" (`crates/block-engine/src/run.rs:36-41`); the design's Ledger says the same (D:1390). `SealedRun` carries `seq`, `prev_hash`, `hash`, `task_id`, `spec_hash` (`api.ts:1592-1598`); `disclosure::run_row` withholds `task_id` and `spec_hash` from any reader outside the process (`crates/tervin-app/src/disclosure.rs:300-306`).

## Design authority

- **Traceability** D:1330-1334: title "Traceability" in `var(--ink2)`; three mono rows of the form `R1 gradient encodes state  ->  C1  ->  Task k1  ->  chrome.test.ts`; D:1331-1332 tag `Satisfied` in `#4ADE80`, D:1333 the test position reads `not written` and the tag is `Open` in `#F5B860`. The row shape, the arrow text and the two colours are kept. `Satisfied` is not: it is the claim nothing observes, and ruling 5 (with ruling 2: the honesty rule wins on data) puts the observed state in the same slot (`design-panels-a.md:326-328`). The tags are `Met` and `Open` (this spec) plus the five Warden words 019 defines, drawn verbatim from 019's answer. Empty: with no requirement carrying an id the panel draws one row "No requirement in this file carries an id. Write `R1:` before a requirement and `(for: R1)` on the criterion that proves it." With ids and no Task under the Spec, every row's Task position reads `no Task`.
- **Specs rows** D:1316-1319 and the **Open question** D:1321-1322 are 001's; this spec adds no question and no tag word to the row. **Proposed tasks** D:1323-1329 is 012 US1's; US3 below writes one field through it.
- **Merge queue** D:1380-1385 is 013 US2's; Forge's all-or-nothing rule is what its `stopped` row reimplements, and the conflict state is the design gap 013 names.
- **Chain check** D:1389-1390: "This is not a signature: anyone who can rewrite the whole file can rewrite the chain with it." US4's row repeats that sentence. No design slot draws an export; the statement is a second action beside "Copy as Markdown" in Runs, composed from the component sheet, a design gap for the owner to draw (ruling 4).
- **Ledger entry tags** D:1392-1395 (`Refused`, `Observed`, `Approved`, `Unattended`) are the gate vocabulary the statement's predicate carries as the ledger's own `Gate` and `Outcome` words (`run.rs:134`, `:194`), never a new one.

## User Scenarios & Testing

### User Story 1 - The Traceability panel draws each hop only where a link exists (Priority: P1)

A Spec's detail gains the Traceability panel: one row per requirement with an id, in file order, `R<n> <text>  ->  <criteria>  ->  <Tasks>  ->  <test keys>`, each position filled only by a link that exists and otherwise by `no criterion`, `no Task` or the design's `not written`. The rows come from one pure function, `tervin_work::traceability::rows(&[Requirement], &[SpecCriterion], &[(String, Criterion)], &[TestAnswer])`, the `String` being the Task's `key`, with no I/O, so the same inputs give the same rows and the test is a table. For a spec-kit Spec the R hop is its `FR-###` lines and the C hop its `SC-###` lines as 001's reader returns them, joined only where the reader returns a `req_refs` entry; a fresh spec-kit feature therefore draws every FR with `no criterion`, which is true of it.

The tag is the last hop's state. `Open` (D:1333's amber): a position is empty, or the test key has no observation. `Met` (D:1331's green): every position is filled and the Task criterion's `met_at` is set; sub "met {date}, recorded through `task_criteria_set`", because `met_at` is written by a caller and nothing observed the test (`api.ts:4914-4915`). When 019's reader resolves the test key in Warden's store the tag is 019's word for the latest execution and the sub names the execution id and date, "per warden ingest EXEC-…"; `Observed passing` appears only with that id in the sub. With no Warden store the sub reads "no Warden store; `node scripts/warden.mjs` builds one". A `test.completed` event never sets a tag, because it carries no test name.

**Independent Test**: fixture `.tervin/specs/t.md` with `R1`, `R2`, `C1: … (for: R1) (test: ui/src/x.test.ts::name)`; a Task under the Spec with one criterion `spec_criterion: "C1"`, `met_at: null`; no Warden store. `read_spec` returns two rows: `R1 … -> C1 -> Task TERV-1 -> ui/src/x.test.ts::name` tagged `Open` with the no-store sub, and `R2 … -> no criterion -> no Task -> not written` tagged `Open`. Setting `met_at` turns row 1 `Met`. A Warden fixture store whose latest execution for that key is `PASSED` turns it `Observed passing` with `EXEC-…` in the sub; `FAILED` turns it `Failed` naming the test.

- **Given** a Spec whose criteria carry no `for:` and no `test:`, **When** the detail opens, **Then** every R row reads `no criterion` and the panel draws no tag but `Open`.
- **Given** two Tasks under one Spec that both name `C1`, **When** the row is built, **Then** the Task position lists both keys and the tag is `Met` only when both criteria are met.
- **Given** 019's reader answers for a key that no requirement in `.warden/requirements.yaml` links, **When** the row is built, **Then** the tag is still 019's word for that key's latest execution: 019 has no `Unlinked` tag, and an unlinked key is its merge-queue gate row ("N unlinked requirement keys; .warden/requirements.yaml is the file to fix", `specs/019-warden/spec.md:89`), not a word on this panel.

### User Story 2 - A spec file names its requirements and what proves them (Priority: P1)

`spec_file.rs` reads two optional marks and changes nothing else. A Requirements line `- R1: text` yields `Requirement {id: Some("R1"), text}`; a line without the prefix yields `id: None` and keeps today's prose join. A criterion line `- [ ] C2: text (for: R1, R3) (test: name)` yields `SpecCriterion {id: Some("C2"), req_refs: ["R1","R3"], test_name, text}`; `for:` is read like `test:` (`spec_file.rs:38-50`), case-insensitive, with or without backticks, and stripped from `text`. `SpecDetail.requirements` stays a string and gains `requirement_rows: Requirement[]`, so no reader of the string changes. Validation adds the kind `traceability`, `blocks_approval: false`, with one finding per fact: "R2 has no criterion naming it"; "C1 names R9, which this file does not write"; "C3 has no id, so no Task can name it"; "Two criteria are both C1; the second is ignored". The spec-kit reader (001) fills the same two structs from `FR-###` and `SC-###`.

**Independent Test**: a fixture with `R1`, `R2` and `C1 (for: R1)` validates to exactly one `traceability` finding, naming `R2`; `spec_approve` on it is not refused for that finding; the file round-trips through `spec_save` unchanged.

- **Given** `- [x] C1: text (for: r1)`, **When** parsed, **Then** `req_refs` is `["R1"]` and `met` is true.
- **Given** a criterion `(for: R1)` and no `R1` line, **When** validated, **Then** the finding names `R1` and the panel row for `C1` is absent, because rows are per requirement.
- **Given** a file with no `R<n>:` line at all, **When** validated, **Then** no `traceability` finding is raised: the convention is optional and the panel's empty sentence says how to start.

### User Story 3 - A Task criterion names the Spec criterion it proves (Priority: P2)

`task_criteria` gains `spec_criterion TEXT NULL` holding the Spec criterion's id (`C2`, or `SC-003` for a spec-kit Spec). `CriterionDraft` gains `spec_criterion?: string`; `task_criteria_set` writes it and refuses a value the Task's Spec does not write ("This Spec writes no C9") or a value on a Task with no Spec; `plan_gate_approve` today files cards from `ProposedTask {title, body}` (`crates/tervin-app/src/work.rs:745-749`) with no criteria at all (`approve_plan_gate`, `:3206`), while the design's proposed rows carry "3 criteria" (D:1325-1328); so `ProposedTask` gains `criteria: CriterionDraft[]` beside 012 US1's `roleId`, and `plan_gate_approve` writes them, `spec_criterion` included, in the transaction that files the card (an IPC surface change: plan and adversarial review). 001's tasks.md import writes the `SC-###` a task line names, a step 001 does not name today (Assumptions). The column is this spec's own board schema step, the next free `SCHEMA_VERSION` when it lands (012 FR-002's rule), under a written plan and an adversarial review (Constitution IV). A criterion with no `spec_criterion` is on no row.

**Independent Test**: `task_criteria_set` with `spec_criterion: "C1"` on a Task under a Spec writing `C1` succeeds and the US1 row's Task position names the Task; the same call naming `C9` is refused with the sentence above and writes nothing.

- **Given** a proposed row whose criterion draft carries `spec_criterion: "C2"`, **When** `plan_gate_approve` files it, **Then** the card's criterion carries `spec_criterion: "C2"`; a draft naming `C9` refuses the whole filing with "This Spec writes no C9" and files no card.
- **Given** a Spec edited so `C2` is removed, **When** the panel is built, **Then** the Task criterion still naming `C2` appears on no row and validation says "Task TERV-1 names C2, which this file no longer writes".

### User Story 4 - A Run's trace copies as an unsigned in-toto statement (Priority: P3)

`run_trace_statement(id) -> String` sits beside `run_trace_markdown`, reads the same `read_run_trace` (`work.rs:798` bounds it at 1000 events) and renders an in-toto v1 Statement: `_type: "https://in-toto.io/Statement/v1"`, `subject: [{name: "tervin:run:<id>", digest: {sha256: SealedRun.hash}}]` plus `{name: "tervin:spec", digest: {sha256: spec_hash}}` when the row carries one, `predicateType: "urn:tervin:run-trace:1"`, `predicate` holding the same `Trace` the Markdown serialises into its JSON block (`work.rs:784-794`, `:938`): `run` (the sealed row with its gate, outcome, exit code, intent, actor, times, task id, spec hash and seals), `block`, `events`, `event_rows_read`, `event_limit`, `event_limit_reached`, `thread_present`. No DSSE envelope, no `signatures` key, no key anywhere. The Runs row reads "Copied as an unsigned in-toto statement. This is not a signature: anyone who can rewrite the whole file can rewrite the chain with it." (D:1390). The copy crosses `lib/clipboard.ts` as the Markdown does; `disclosure.rs` is not touched, because this is the user copying their own row inside the window, the route ruling AM already accepted.

**Independent Test**: a sealed fixture row; the statement parses; `subject[0].digest.sha256` equals the row's `hash`; a text search of the JSON and of the row's sentences finds no `signatures` key and no word `signed`; a Markdown copy and a statement copy of one run name the same gate, outcome and event count.

- **Given** a sealed row with no `spec_hash`, **When** it is copied as a statement, **Then** `subject` holds one entry and the predicate's `run.spec_hash` is `null`.
- **Given** the clipboard refuses the write, **When** the copy is attempted, **Then** the row reads "The clipboard refused the statement." as the Markdown path does (`useRuns.ts:126`), and no "Copied" sentence is drawn.

## Requirements

- **FR-001**: No Forge code is copied; each port cites, in its own spec's Context, the Forge file whose design it follows (the table above), and no owner spec lists a change to Forge under `Changes outside this repository`.
- **FR-002**: Forge's red-team step, a reviewer on a different provider, exists only as a launch option that is off by default and whose consent sheet names the destination (`specs/012-coordinator/spec.md:66`); a Thread never sends a diff to a second provider on a rule's say.
- **FR-003**: `spec_file.rs` reads `R<n>:` and `C<n>:` prefixes and the `(for: …)` parenthetical (US2); unmarked lines parse exactly as today, and the module stays inside `no_route_here_writes_or_runs_anything`.
- **FR-004**: `crates/tervin-work/src/traceability.rs` is the one function that builds rows (US1), with no I/O and no knowledge of which reader produced its inputs. `tervin-work` depends on `tervin-core` and nothing else in this tree (`docs/ARCHITECTURE.md:202-207`), so `Requirement` and `SpecCriterion` are `tervin_core::work` types that `spec_file.rs` and 001's `speckit.rs` fill (block-engine's `spec_file::Criterion` becomes `SpecCriterion`), and the Task criteria arrive paired with their Task's `key`, which `Criterion` does not carry (`model.rs:187-194`). It is named in `docs/ARCHITECTURE.md:202-205`'s list of the crate's modules in the same commit, which `ui/src/lib/docs.cratemap.test.ts` requires.
- **FR-005**: `Finding` gains the kind `traceability`, never blocking; `spec_validate`'s answer and the panel read one list, so a row's `no criterion` and the finding that names it cannot disagree.
- **FR-006**: `task_criteria.spec_criterion` (US3) lands in 012 FR-002's schema step with a plan and an adversarial review; the drafts and `api.ts` wrappers change in the same commit, as `ui/src/lib/ipc.registered.test.ts` and `exports.reachable.test.ts` require.
- **FR-007**: The panel's tag set is `Open`, `Met` and 019's five words, and no other; `Satisfied` never appears. [NEEDS CLARIFICATION: 019 FR-004 (`specs/019-warden/spec.md:214-215`) says the tag set is exactly its five words and `met_at` is a sub line, never the tag; this spec and 001 (`specs/001-factory-pipeline/spec.md:93`) draw `Met`. Decision 3.] Every sub names who recorded or observed the state and when.
- **FR-008**: The test hop is keyed `<filePath>::<name>` or `<suite>::<name>` exactly as `.warden/requirements.yaml:10-29` spells it, in `SpecCriterion.test_name`, `Criterion.test_name` and the requirements file alike, so one key resolves in all three (Constitution VII; 019 owns the Warden read and its words).
- **FR-009**: `run_trace_statement` (US4) is registered beside `run_trace_markdown`, with its `api.ts` wrapper and the Runs action in one commit; it never writes a file and never leaves the process except through the clipboard. No text Tervin writes into it or beside it says "signed"; the events and the intent are carried as recorded, so a test fixture, not the predicate, is what keeps the word out of SC-004's search.
- **FR-010**: The retired API sketch in the v3 source spec is marked retired in that document, with this spec named, in the same commit as US1.

### Key Entities

- **Requirement** (`tervin_core::work`): `{id: Option<String>, text}` from `R<n>:` or `FR-###`.
- **SpecCriterion** (`tervin_core::work`, replacing `spec_file::Criterion`): `{id: Option<String>, text, met, test_name: Option<String>, req_refs: Vec<String>}`; `req_refs` is Forge's name (`criteria.py:3-4`).
- **TraceRow**: `{requirement_id, text, criterion_ids, task_keys, test_keys, tag, sub}`; one per requirement with an id.
- **TestAnswer**: `{key, word, execution_id, at}` as 019's reader returns it; absent when there is no store.
- **Statement**: in-toto v1, unsigned, `predicateType: "urn:tervin:run-trace:1"`.

## Success Criteria

- **SC-001**: For every fixture Spec, each row's filled positions equal the links the fixture writes: a table test over `traceability::rows` with ten rows covering every empty position and every tag.
- **SC-002**: A Spec with one orphan requirement validates to exactly one `traceability` finding naming it, and `spec_approve` is not refused on its account.
- **SC-003**: No string `Satisfied` exists in `ui/src/surfaces/specs/` or `crates/tervin-work/src/`; `Observed passing` is drawn only with a Warden execution id in the sub, held by a dom test over `SpecFiles.tsx` with and without a fixture store.
- **SC-004**: The statement of a sealed fixture row has no `signatures` key, its first subject digest equals the row's `hash`, and the Runs row's sentence contains D:1390's "This is not a signature".

## Assumptions

- Warden's coverage words and the shape of its store are 019's to pin; this spec draws whatever `TestAnswer` 019's reader returns and changes nothing when the store is absent.
- Spec 001's reader returns `req_refs` for an `SC-###` line only where the line names an `FR-###`; a looser join is 001's choice and is drawn here as returned. 001 names neither `req_refs` nor writing `spec_criterion` from a tasks.md line today (`grep -n "req_refs\|spec_criterion" specs/001-factory-pipeline/spec.md` is empty); both are asks of 001, and until 001 adds them a spec-kit Spec draws every FR with `no criterion`.
- Forge's `software-factory-programme` branch stays unpushed; nothing here depends on it.
- A `C<n>` renumbered by hand breaks the Task link, and the US3 finding is the honest answer rather than a rename heuristic.

## Changes outside this repository

None. Forge is read at `~/Projects/forge`, not modified, and no file of it is copied.

## Decisions for the owner

1. Three table rows have no owner spec that names them: MCP gateway rules (014 does not; `crates/tervin-app/src/mcp_server.rs:1-30` is read-only by design and is the nearest home), replay cassettes (010 replays Thread events client-side, `specs/010-fleet-graph/spec.md:10`, and names no cassette format), and `unpriced` cost (011 names no cost word). Add each to its owner, or strike the row; none blocks a requirement here.
2. Relicensing: Forge's commits are the owner's own and a bot's (`docs/research/2026-11-03-factory/forge.md:87`), but whether the owner may relicense is a legal question nobody settled. Reimplementation from design, FR-001, needs no answer; copying any file would.
3. Whether a person's recorded tick may be a tag. This spec and 001 draw `Met` (green, sub "met {date}, recorded through `task_criteria_set`"); 019 FR-004 draws `met_at` only as a sub and leaves the tag to Warden. Recommended: `Met`, because the sub names the recorder and the tick is the one state that exists without a Warden store; 019 FR-004 then names `Met` beside its five words. Blocks FR-007 until one of the two specs changes.
