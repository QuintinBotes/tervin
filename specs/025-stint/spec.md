# Feature Specification: Stint as a read-only neighbour

**Feature Branch**: `025-stint` | **Created**: 2026-11-03 | **Status**: Draft
**Input**: QuintinBotes/stint v0.1.0 (release tag; daemon `DAEMON_VERSION = '0.1.0'`, Stint
`packages/daemon/src/app.ts:57`), a Meta hackathon build created 2026-10-26. **No code change to
Stint**, by the owner's instruction (goal.md item 4). Read at commit `9a72d30` through a shallow
clone and `gh api` only; nothing in it was run. Stint paths below are relative to that repository.

## Context

- Stint is a local control plane whose unit is the Task: a Bun/Hono daemon bound to 127.0.0.1
  (host allowlist `app.ts:213`), 84 `/api` routes across 20 files, GETs tokenless and every
  mutation behind `Authorization: Bearer <token>` (`app.ts:223`), SSE at `/api/stream` with
  `event: <type>`, `id: <task>:<seq>` and a `heartbeat` every 15 s (`app.ts:163,372-391`).
- The daemon writes `.stint/cache/daemon.json` as `{port, token, pid, startedAt, version}` at mode
  0600 (`packages/daemon/src/server.ts:111-117`) and `stint init` gitignores `.stint/cache/` and
  `.stint/worktrees/` (`packages/cli/src/init.ts:8`). So where `stint init` set the repository up the
  file is not committed; but `.gitignore` is the repository's own, so a clone can carry one, and
  FR-001 refuses a tracked `daemon.json` as clone content (Constitution III). Stint's own sandbox
  reads only its `port` (`packages/daemon/src/sandbox.ts:256-259`).
- `GET /api/health` answers `{ok, version, pid, repo, adapters, autopilot, ...}` (`app.ts:229-250`).
  `GET /api/tasks` answers `{tasks: [{task, cost, lastRun, agents[{adapter, host, model, role}],
  lastEventAt, summary, autopilot, verification: {passed, failed, status} | null}]}`
  (`app.ts:252-279`). `GET /api/tasks/:id/handoffs` answers `{names}`, and `/:name` (`h<n>`)
  answers `{name, packet, meta}` (`packages/daemon/src/routes/work.ts:122-136`).
  `GET /api/tasks/:id/sharpen` answers a `SharpenState` (`routes/sharpen.ts:40`).
- A Stint task (`stint.task/1`, `packages/core/src/schemas/task.ts:79-127`) has `id` `T-0042`,
  `title`, `goal`, `acceptance[1..12]`, `status` in ten words (`:7-19`: planned, building,
  verifying, reviewing, in_review, awaiting_approval, approved, rejected, done, abandoned), an
  optional `assignee {adapter, model?, role, run}`, `pendingAsk`, `source {kind, ref, url}`,
  `proofs`. Tervin's `TaskStatus` is Forge's eight (`crates/tervin-work/src/status.rs:34-53`),
  drawn in three columns (`ui/src/lib/board.ts:130-149`): no `verifying`, no `reviewing`, and Stint
  has no `blocked`. Stint's `approved` precedes the merge; Tervin's `done` is the merge.
- The packet `stint.handoff/1` (`docs/packet.md`, `packages/core/schemas/handoff.schema.json`) is
  derived by the daemon from the event log and the diff, never the transcript (`packet.md:5`);
  `leftOut` is required and may be empty (`:17`); `refusals[].by` is `stint-rules | runtime |
  unattributed` with `carriedFrom` (`schema:43-57`); `verification.runBy` is the constant `daemon`
  (`schema:109`); `askOfNext` is required (`:115`); `hash` is `sha256:` over the canonical packet
  without `hash`, keys sorted, no whitespace (`packet.md:24`); the whole renders under 600 tokens,
  counted as characters / 3.6 (`:28`). Three examples validate: `packages/core/schemas/examples/
  handoff-{killed,completed,capped}.json`.
- Sharpen questions (`packages/core/src/schemas/questions.ts:8-26`) carry `text`, `changes`,
  `evidence`, `options[{label, consequence}]`, `recommendation{option, why}`, `safeDefault{exists,
  option?, why?}`, `blocks[]`, `material`; the state adds `id` (`Q1`), `round`, `answered?`, and
  the lists `open[]`, `openMaterial[]`, `assumed[]` (`packages/core/src/sharpen.ts:81-91`). A person
  answers with `stint answer <task> <Qn> <letter or words>` (`packages/cli/src/sharpen.ts:79-85`).
- Tervin's Context Bundle is `crates/agent-runtime/src/handoff.rs`: `ContextBundle` (`:200-243`)
  with `refusals: Vec<Refusal>` whose `RefusedBy` is `TervinRules | Runtime | Unattributed`
  (`:123-144`), phrases exact both ways (`:146-157`), `carried_from` (`:233`), `carried_briefing`
  truncated to `CARRIED_BRIEFING` 4000 chars (`:113,239`), `omissions` (`:242`), `to_prompt`
  opening with `BRIEFING_OPENING` (`:87,574-584`), `describe` (`:751-771`). `thread_handoff`
  (`crates/tervin-app/src/commands.rs:4925-4945`) returns `{prompt, summary, bundle}`
  (`ui/src/lib/api.ts:2252-2266`); a prepared briefing lands in `pendingHandoff`
  (`ui/src/lib/store.ts:2397,4864`) and the composer takes it (`ui/src/components/ThreadPanel.tsx:
  346-354`, also `PromptHistory.tsx:239`). The bundle's format, its token ceiling, ask-of-next and
  left-out are spec 028's; this spec only maps into what exists today.
- The Board reads `task_list` (`api.ts:4874`, `useBoard.ts:462`) on mount and on project switch;
  nothing in the work model pushes (`docs/ARCHITECTURE.md:2686-2693`). The card is
  `BoardSurface.tsx:86-130` (key `Chip`, title, `Kebab` with `disabledReason`, description, `Bar`
  only when criteria exist, `Pill`, meta); `PillState` has ten words (`ui/src/design/glow/
  Pill.tsx:39-49`) and the board's own map is `useBoard.ts:217-225`.
- HTTP in the tree: `reqwest` is `agent-runtime`'s only (`crates/agent-runtime/Cargo.toml:35`);
  a hand-written HTTP/1.1 server with chunked SSE drives tests at `crates/agent-runtime/tests/
  local_model.rs:1-11`. `tervin mcp` records every outside caller's read as a Ledger row with
  `Gate::Ungated` (`crates/tervin-app/src/mcp_server.rs:280-312`; arms
  `crates/block-engine/src/run.rs:134-151`); Tervin's own loopback reads, such as discovery's
  `GET /v1/models` in `crates/agent-runtime/src/local/mod.rs`, record none (no Ledger writer outside
  `block-engine`, `ledger.rs`, `mcp_server.rs` and `work.rs`). Every `reqwest` construct is a `Site` in
  `crates/tervin-app/tests/nothing_leaves_this_machine.rs` (`OUTBOUND`, `:168`), with its row in
  `SECURITY.md`'s table (`:611`).
- Overlap with Tervin is total at the model level: two sources of truth for a Task, two worktree
  managers, two merge gates, two handoff formats. Mirroring would make Tervin a second writer of
  Stint's work. So Tervin is a reader and performs no mutation at all: the token is never kept (serde
  skips the field, FR-001), and the one way an answer reaches Stint is a command line Tervin fills
  into the user's pane and the user submits (CLAUDE.md "A picker fills the pane").

## Design authority

- **Card** D:130-154. Key chip D:133 draws Stint's `T-0042`; title D:134 `task.title`; description
  D:137 the card's `summary` (last agent message, 200 chars) or `task.goal`; the criteria bar
  D:138-140 is drawn from Stint's own per-criterion record, `GET /api/tasks/:id/outcome`
  (`stint.outcome/1`, `packages/daemon/src/routes/outcome.ts:17`; states `proven | passing | failing
  | you_check | checked_by_you | not_checked`, `packages/core/schemas/outcome.schema.json:39`): the
  fill is criteria `proven` or `checked_by_you` over criteria written (decision 8's denominator,
  `docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md:51`), and its title reads `Stint's
  outcome: 1 proven, 1 checked by you, 1 passing, of 3 criteria written`, naming Stint because Tervin
  observed none of it. When the outcome read fails, no bar, and the meta says `N acceptance criteria`
  as a count; status pill D:142 carries Stint's own status word; meta
  D:143 reads `Stint  verified by Stint's daemon: 30 passed, 0 failed  4 acceptance criteria`, and
  `verification` null draws `not verified by Stint yet`. Role tile D:132 from `assignee.role` onto
  the design's ROLES D:475-481: planner, implementer to Coder, reviewer, tester, learn to Custom; no
  assignee draws Custom's colour with letter `S` and title `Stint task, no role assigned`.
- **Amber line** D:145 reads `Pending ask in Stint: <pendingAsk>` when set, else `N open questions
  in Stint, M material` when `open` is non-empty.
- **Kebab** D:148-152: `Continue from the latest packet` (on when `handoffs.names` is non-empty,
  else off with reason slot D:151 `no packet yet: Stint writes one when a run ends`); `Show in a
  pane` fills `stint show T-0042`; `Start agent run` D:826 is drawn off with D:151 reading `Stint
  owns this task; launch it there with stint run T-0042`. No Edit, Duplicate, Archive or Delete.
- **Drag** D:130 is off for a foreign card; its title D:818 reads `Stint owns this task; Tervin
  reads it`, and no Tervin Thread exists for it, so a click selects and opens nothing.
- **Column count** D:128 includes foreign cards; the stat chips D:757-762 do not (Agents active
  and Blocked count Tervin Threads and gates). Columns are D:770-774 by the map in FR-003.
- **Integrations › Board sync** D:1464-1469, row D:1467. The row is spec 015's (its Board sync row;
  016 E1 places the panel on the stacked page) and its sub keeps 015's tracker sentence first. This
  spec adds Stint's sentence after it: `Stint daemon at 127.0.0.1:<port>, Stint <version>, pid <pid>,
  read <HH:MM>. <n> tasks drawn; <d> done and <a> abandoned are off the board.`, or `No
  .stint/cache/daemon.json in this project.` when the file is absent, or `daemon.json names port
  <port>; nothing answered in 2 s.` otherwise. The pill is 015's while a tracker is connected; with
  none it reads `Reading` (green) after a `/api/health` answer, `Off` (muted) with no file, and
  `Unreachable` (red) otherwise. 015 does not name Stint today; its row takes this clause when built.
- **Open question** D:1321-1322 in spec 001's row shape with `source: stint`; the action is
  `Resolve`. Its sub is 001's corrected sentence, not "the spec moves to approved".
- **Launchpad** D:1386 and the toast D:797 are not used: a Stint task dispatched into a Tervin Task
  would be a second source of truth. No design gap: every slot above exists.

## User Scenarios & Testing

### User Story 1 - Stint tasks as foreign cards (Priority: P1)
When the focused project has a live Stint daemon, its tasks appear on the Board as cards Tervin
reads and never moves, with Stint's own status word, and the Board sync row says where they came
from. Foreign cards leave with the daemon: no daemon, no cards, and the row says so.
**Why**: the owner runs Stint and Tervin on the same repositories; two boards for one repository is
the thing a user would feel first.
**Independent Test**: `crates/tervin-app/tests/stint_reader.rs` stands up a hand-written HTTP
server (the `local_model.rs` pattern) serving `/api/health`, `/api/tasks` (the `app.ts:252-279`
shape, one task per Stint status), `/api/tasks/T-0042/outcome` (Stint's `examples/outcome.json`),
`/api/tasks/T-0042/handoffs` and a chunked `/api/stream`; a temp
project root holds `.stint/cache/daemon.json` naming its port. `ui/src/lib/stint.test.ts` holds
the column and pill maps total over the ten words; `board.dom.test.tsx` renders the cards.
1. **Given** daemon.json names a port that answers `/api/health` and `/api/tasks`, **When** the
   Board mounts, **Then** each non-terminal Stint task is one card in the column of FR-003 with
   `T-<id>` in the key chip and the Stint word on the pill; `done` and `abandoned` draw no card;
   T-0042's bar fills 2 of 3 and its title names Stint's outcome.
2. **Given** a foreign card, **When** the user drags it or presses Return on it, **Then** nothing
   moves and no modal opens; `task_move` is never invoked (asserted on the api spy).
3. **Given** the server emits `event: task.status` on `/api/stream`, **When** 250 ms pass, **Then**
   `/api/tasks` was re-read once and the card's pill changed (SC-003).
4. **Given** daemon.json is absent, **When** the Board mounts, **Then** no request is made, no
   card is drawn, and the Board sync row reads `Off` with the absence sentence.
5. **Given** daemon.json names a port nothing listens on, **When** read, **Then** the row reads
   `Unreachable` within 2 s and the Board's own cards are unaffected.
6. **Given** any payload `stint_status` or `stint_tasks` returns, **Then** it contains no copy of
   daemon.json's `token` value: the token never crosses IPC (SC-001).

### User Story 2 - Continue from a Stint packet (Priority: P1)
A `stint.handoff/1` packet becomes the first prompt of a Tervin Thread on any host, shown in full
before send, with every attribution kept as Stint's.
**Why**: the packet is Stint's best idea (docs/research/2026-11-03-factory/best-of.md §2) and Tervin's bundle opens with
the same sentence (`handoff.rs:87`, `packet.md:58`); handing Stint's work to Claude, Codex or Muse
from Tervin is the one thing a wrapper would lose.
**Independent Test**: `bundle_from_packet` on the three example packets (copied to
`crates/tervin-app/tests/fixtures/stint/` with the commit named) plus a `task.json`; round-trip
through `to_prompt()` and `absorb_briefing` as `handoff.rs:1121-1160` does.
1. **Given** `handoff-killed.json`, **When** mapped, **Then** the bundle is exactly 028 US4's mapping,
   which owns it field for field (ruling 13): `stint-rules` becomes `Unattributed` with "refused by
   Stint rules: <reason>", never `TervinRules`; `verification` is one foreign `TestLine` "verified by
   Stint's daemon: ..." and nothing is added to Tervin's `TestSummary`; `decisions` stay Stint's,
   never 032 records. This spec adds no field mapping of its own.
2. **Given** the kebab's `Continue from the latest packet`, **When** pressed, **Then**
   `stint_packet_bundle` reads `/api/tasks/:id/handoffs/<last name>`, the packet opens in the launch
   modal where 028 reads every packet (028 Decision 1), and no Thread launches until the user
   presses Launch.
3. **Given** a packet whose recomputed `sha256` differs from `hash`, **When** mapped, **Then** the
   launch modal draws 028 US4's "packet hash does not match its bytes"; import proceeds.
4. **Given** the resulting Thread is handed on to a third runtime, **When** the second bundle is
   built, **Then** the Stint refusals survive with `carried_from` intact (`handoff.rs:1162`).

### User Story 3 - Stint's open questions in the Open-question row (Priority: P3)
Open sharpen questions on a Stint task are drawn in spec 001's row with Stint named as source;
Resolve fills `stint answer <task> <Qn> <letter>` into the focused pane and the row closes when
Stint's stream says `sharpen.answered`.
**Why**: controller ruling 14, one row for every producer of a question.
**Independent Test**: the US1 server adds `/api/tasks/T-0042/sharpen` from Stint's
`examples/questions.json` wrapped in a `SharpenState`; a dom test asserts the row and the fill.
1. **Given** `open = ["Q1"]`, `openMaterial = ["Q1"]`, **When** the card is selected, **Then** one
   row draws `Q1`'s text, `changes`, `evidence`, lettered options with consequences, the
   recommendation marked, `safe default: none`, and source `stint`.
2. **Given** Resolve on option B, **When** pressed with a focused pane in this project, **Then** the
   pane receives `stint answer T-0042 Q1 B` with no carriage return (`writeToPane`), and no HTTP
   request leaves Tervin; with no pane, the row reads `open a terminal pane in this project first`.
3. **Given** `event: sharpen.answered` arrives, **Then** the row is gone and the card's amber line
   updates; Tervin wrote no decision record (Decisions, item 1).

## Requirements

- **FR-001** `crates/tervin-app/src/stint.rs` (new; named in `docs/ARCHITECTURE.md`, which
  `ui/src/lib/docs.cratemap.test.ts:224` requires) discovers a daemon by reading
  `<project_root>/.stint/cache/daemon.json` into a struct of exactly `port`, `pid`, `startedAt`,
  `version`; `token` is an unknown field serde drops and is never logged, stored or sent over IPC.
  A `daemon.json` that `git ls-files` reports as tracked is clone content and is not read: the Board
  sync sentence says `daemon.json is committed to this repository; Tervin reads only one Stint wrote`.
- **FR-002** Four IPC commands, `stint_status`, `stint_tasks`, `stint_task_questions`,
  `stint_packet_bundle`, registered in `generate_handler!` (`crates/tervin-app/src/lib.rs:1077`)
  with `api.ts` wrappers (`ipc.registered.test.ts` binds both). Every request is a GET to
  `http://127.0.0.1:<port>/api/...` with a 2 s timeout: loopback, and a daemon that has not
  answered in 2 s is wedged, which the Board must not wait on. `reqwest` is added to
  `crates/tervin-app/Cargo.toml`, already in `Cargo.lock` through `agent-runtime`, and `stint.rs` is a
  `Site` in `OUTBOUND` (reaches: the loopback port daemon.json names; carries: nothing, bare GETs)
  with its `SECURITY.md` row in the same commit. `stint_tasks` also reads `/api/tasks/:id/outcome` for
  each card it draws.
- **FR-003** `ui/src/lib/stint.ts` holds one total map from Stint's ten words to a column and a
  `PillState`: planned to Backlog `draft`; building to In progress `running`, live only while
  `lastRun` has no `endedBy`; verifying to In progress `executing` live; reviewing to Review and
  approval `executing` live; in_review and awaiting_approval to Review and approval `waiting`;
  approved to Review and approval `approved`; rejected to Review and approval `failed`; done and
  abandoned to no column. The pill's label is always Stint's word. A word the map does not know
  draws `paused` with the word itself (do not drop what you cannot classify).
- **FR-004** Foreign cards are not stored: no `tervin-work` row, no schema change, no
  `TaskStatus` value. They live in `useBoard.ts` state beside Tervin's cards, keyed `stint:<id>`.
- **FR-005** One `/api/stream` connection per project while the Board is mounted. On
  `task.status`, `run.started`, `run.finished`, `run.refused`, `verification.ran`,
  `handoff.created`, `sharpen.asked` or `sharpen.answered` (`packages/core/src/schemas/event.ts:
  5-9,16,18,68-69`) the host re-reads `/api/tasks` after a 250 ms debounce (events written together coalesce; a run's
  end writes `run.finished`, then `verification.ran` and `handoff.created` as each completes, the
  packet up to 75 s later, `packet.md:30`, so each re-reads on its own) and emits
  `stint://tasks` to the window. This is the one push the Board has, and ARCHITECTURE.md's "the
  surfaces read on demand" paragraph gains the sentence saying why: these cards change with no
  Tervin action behind them. A dropped connection draws `Unreachable` and reconnects every 5 s.
- **FR-006** Stint's verification is drawn as Stint's (`verified by Stint's daemon`) and never
  joins `TestSummary`, a Block, or a Criterion's `met_at`. Its `green` is Stint's word.
- **FR-007** Tervin never starts `stint run`, `stint up`, autopilot or `stint mcp install`, and never
  POSTs to the daemon: Stint's planning, review, sharpen and packet-digest calls are model calls
  that go to its configured hosts, hosted ones first when keys are set (`docs/adapters.md:49`), and
  `mcp install` edits the user's Claude and Codex config (`README.md:183`). The two commands Tervin
  ever composes, `stint show` and `stint answer`, are filled into a pane without a carriage return.
- **FR-008** `bundle_from_packet` is 028 US4's mapping and this spec defines none; the vocabulary rule is ruling 13's:
  `stint-rules` is foreign and is never relabelled `TervinRules`. If spec 028 adds a foreign-gate
  arm to `RefusedBy`, this mapping moves to it in one line.
- **FR-009** The hash check canonicalises with keys sorted and no whitespace; `serde_json` sorts
  keys here (`preserve_order` is enabled nowhere in `Cargo.toml`, the crates or `Cargo.lock`).
- **FR-010** A read records no Ledger row: it is Tervin's own loopback read, like discovery's
  `GET /v1/models`, not an outside caller's, which is what `mcp_server.rs:280-312` records; the packet's
  `hash` travels in the packet's opening line (028 US4) so the Thread's own `UserPrompted` event carries it.
- **FR-011** Copy lives in `ui/src/lib/strings.ts` and is decided in `useBoard.ts`; the absence
  sentences are those in Design authority, never a blank column or a silent disabled item.

### Key Entities
- **Foreign card**: `{id, key, title, description, column, pill, meta[], amber?, questions:
  {open, material}, packets: string[]}`, derived, never persisted.
- **StintDaemon**: `{port, pid, started_at, version}` from daemon.json plus `{version, repo}` from
  `/api/health`; the row names what answered, not the port (ARCHITECTURE.md:824).
- **Open question row**: spec 001's with `source: stint`; the answer is Stint's `sharpen.answered`.

## Success Criteria
- **SC-001** Zero mutations: across the whole test suite the fake daemon logs no request whose
  method is not GET, and no IPC payload or log line contains daemon.json's token.
- **SC-002** Every one of Stint's ten status words resolves in `stint.ts`'s map, asserted by a
  test that iterates the list copied from `task.ts:7-19` with the commit named.
- **SC-003** A `task.status` event on the stream is on the card within 2 s, measured by the US1
  test against the fake server; `docs/PERFORMANCE.md` gains the row (`TODO.md:385`).
- **SC-004** The three example packets each produce a prompt that `absorb_briefing` reads back with
  `carried_from` set and the refusals' `by` unchanged, and no prompt says `Tervin Rules` of a
  Stint refusal.
- **SC-005** `TERVIN_LIVE_STINT=1` runs the US1 and US3 flows against a real `stint up` in a temp
  repository with autopilot off and no provider keys; absent `bun` or `stint`, it returns early.

## Assumptions
- A project has at most one daemon; `daemon.json` is per repository root and the project root
  follows the focused pane (ARCHITECTURE.md:613).
- The Tauri webview does not fetch the daemon directly: Stint sets no CORS headers that were
  checked, so HTTP stays in Rust where the timeout and the token rule are enforced.
- `/api/tasks` `cost` and `autopilot` shapes were not read and are not drawn; cost is drawn only
  from a packet's `cost`, in US2.
- Stint's web UI routes were not read; `Show in a pane` uses the CLI instead of a URL.
- Whether `stint new` in the live test can trigger autopilot `onCreate` (`app.ts:278`) depends on
  `.stint/config.json`; the live test writes one with autopilot off before `stint up`.

## Changes outside this repository
None. Stint is read, never modified, and nothing in the owner's Stint checkout is touched.

## Decisions for the owner
1. A Stint question's answer is recorded by Stint (`sharpen.answered`, `decisions.md`) and not
   copied into spec 032's decision record: one decision, one record, and Stint owns it. Ruling 14
   says answers land in 032; for Stint this spec recommends the exception. Overturn it and FR-010
   gains a 032 write on `sharpen.answered`.
2. Foreign cards are on by default whenever `daemon.json` exists; the Board sync row is where they
   are seen and, once 015's row lands, switched off. Off-until-switched-on is honest too; a daemon
   exists only in repositories the owner ran `stint up` in, so default-on is proposed.
