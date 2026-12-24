# Feature Specification: SCF connected: its board, runs and approvals read and drawn as SCF's

**Feature Branch**: `042-forge-connected`
**Created**: 2026-11-14 (written against `c1a352a`)
**Status**: US1 to US4 built; not observed against a real SCF server. Written 2026-11-14 against `c1a352a`
**Input**: Owner, 2026-11-14: every unbuilt feature as a spec. `docs/superpowers/plans/2026-11-14-road-to-standard.md` gap row 27 and the "SCF and claude-stack" table. SCF's side: `../forge/docs/superpowers/specs/2026-11-07-tervin-bridge-design.md` and ADRs 0002, 0013 and 0015, read in the working tree on branch `roadmap/industry-standard` at `b178e7d`. Whether the same files are on SCF's `main` was not checked (unverified).


> **Renamed on 2026-11-15.** The owner is renaming Forge to **Swarm Code Factory (SCF)**. In prose it is "Swarm Code Factory", then "SCF". The repository, Helm chart and image namespace become `swarm-code-factory`; the Python packages `scf_api`, `scf_worker` and so on; the web package `@scf/web`; the command-line tools `scf-cli` and the rest, **with the old names still working**. This document says SCF throughout. What it still spells the old way is what the owner's table did not rename and what had not moved when this was written: paths under `~/Projects/forge/`, the command `forge-cli`, the envelope id `forge.cli/v1`, the variables `FORGE_URL` and `FORGE_TOKEN`, the directory `.forge/`, and the value `observed_by: "forge"`. Each is to be re-read against the renamed repository before anything is built on it.

## Context

**What this supersedes.** `specs/023-forge/spec.md` was written on 2026-11-03 and is stale in three places, all in its line 8: "SCF is not run", "no router under `apps/api/forge_api/routers/` serves `text/event-stream`", and "This spec launches nothing and emits no Thread". SCF now serves a run's events as server-sent events and ships a JSON command line for a desktop client. This spec replaces those three statements. Everything else in 023 stands: the ports by reimplementation (traceability, the in-toto statement and the table of what each other spec takes) are not touched here.

**What SCF has**, quoted from its source.
- `forge-cli board|specs|approvals|runs … --json` (`../forge/apps/api/forge_api/cli_remote.py`). The envelope (`:83-90`) is `{"schema": "forge.cli/v1", "kind": <the command>, "observed_by": <the server's base URL>, "recorded_at": <ISO time>, "enforceable": false, "data": <the server's answer>}`. The server comes from `FORGE_URL` or `--url`; the token from the environment variable named by `--token-env`, default `FORGE_TOKEN`, and "is never printed, logged, or put on the command line" (`:5-8`). Exit codes: 0, 2 for missing configuration, 3 for an HTTP failure (`:32-34`). The paths read are `/board/tasks`, `/projects/{project}/specs`, `/approvals` and `/agent/runs/{run_id}` (`:43-56`). `runs` takes one run id; there is no command that lists runs.
- `GET /agent/runs/{id}/events` (`../forge/apps/api/forge_api/routers/run_events.py:144-149`): one message per event as `id: <seq>`, `event: <type>`, `data: <json>` (`:104`); replay after `Last-Event-ID` or `?after=` (`:159`); a `: keepalive` comment after 15 s of silence (`:42`, `:138`); the stream closes after a terminal event or after 30 minutes (`:44`), and the client is expected to reconnect. A stored row that fails validation is skipped by the server (`:101-103`), so a gap in `seq` can be SCF's own.
- The event envelope, `RunEvent` (`../forge/packages/contracts/forge_contracts/run_events.py:87-100`): `run_id`, `seq` (from 1), `type`, `ts`, `summary`, `enforcement` (`"gated"` or `"observed"`), `payload`, `observed_by` (the literal `"forge"`), `recorded_at`, `enforceable`. A validator refuses any event where `enforceable` differs from `enforcement == "gated"` (`:102-109`). Twelve types (`:37-49`), each present by name in `crates/tervin-core/src/events.rs`: `thread.started`, `agent.message`, `tool.requested`, `permission.granted`, `permission.denied`, `permission.requested`, `tool.completed`, `git.changed`, `artifact.created`, `cost.updated`, `thread.completed`, `thread.failed`. Seven are `gated` and five `observed` (`:53-68`).
- An MCP server at `POST /mcp` and `GET /mcp` (`../forge/apps/api/forge_api/routers/mcp_server.py:129`, `:173`; the handler bodies were not read).

**One word, two meanings.** In SCF's event `enforceable: true` means SCF's own gate decided or performed the action. In Tervin `enforceable` means a denial from Tervin Rules stops it (`crates/rules-engine/src/policy.rs:285-289`). Copying the field across would have Tervin claim a gate it did not hold. This spec never copies it.

**What the tree has.**
- `Actor::External { tool }` is a self-report (`crates/block-engine/src/run.rs:56-69`) and is drawn `<tool> (self-reported)` (`ui/src/surfaces/runs/useRuns.ts:17`). `Actor` lives in `block-engine`, not in `tervin-core`; `tervin-work` has no external actor at all (`grep -rn External crates/tervin-work/src` is empty), so a Task or a verdict has no way to say "SCF did this".
- `mcp.json` goes to ACP agents only (`docs/AGENTS.md:579-582`). An entry is `command`, `args`, `env`, `disabled`, and the transport is stdio only (`crates/agent-runtime/src/mcp.rs:30-41`). There is no entry shape for an HTTP server, and `env` holds values, not names of variables.
- Outbound calls are enumerated in `crates/tervin-app/tests/nothing_leaves_this_machine.rs` (`OUTBOUND_CONSTRUCTS` `:78`, `Site` `:139`); a spawn of a program resolved at runtime is invisible to the scan unless its `locate("…")` is listed, as `locate("ssh")` is (`:126-131`). A streaming HTTP read exists in the local-model runtime (`crates/agent-runtime/src/local/mod.rs:1173`).
- Nothing in the tree names `forge-cli`.

## User Scenarios & Testing

### User Story 1 - SCF's board, specs, approvals and one run, read through `forge-cli` and drawn as SCF's (Priority: P1)

Tervin spawns `forge-cli <command> --json --token-env <NAME>` when the person opens or refreshes the SCF view. It reads the envelope and draws `data` in rows headed "From SCF at <observed_by>, read <recorded_at>". The rows are never written into `tervin-work`: a SCF task is not a Task, has no column on Tervin's board and cannot be launched, moved or given a verdict.

**Independent Test**: `crates/tervin-app/tests/forge_read.rs`, with a `/bin/sh` script named `forge-cli` on a temporary PATH printing captured envelopes: `a_forge_board_row_is_drawn_as_forges_and_creates_no_task`, `an_envelope_with_another_schema_is_refused_and_named`, `exit_2_says_which_variable_is_not_set_and_exit_3_says_what_forge_cli_said`, `a_missing_forge_cli_is_unproven_when_the_login_shell_did_not_answer`, `the_token_value_appears_in_no_argument_no_row_and_no_ipc_payload`. UI: `forge.dom.test.tsx`: `every_forge_row_says_observed_and_names_the_server`.

**Acceptance Scenarios**:

1. **Given** `FORGE_URL` and the token variable are set, **When** the SCF view opens, **Then** board rows show SCF's `key`, `status` and `title` verbatim under the provenance line, tagged `observed`.
2. **Given** the envelope's `schema` is not `forge.cli/v1`, **Then** nothing in `data` is drawn and the view says "forge-cli answered in a format Tervin does not read: <schema>".
3. **Given** the person opens a run, **Then** Tervin asks for its id or takes it from a row that carries one; it does not offer a list of runs, and says "forge-cli has no command that lists runs".
4. **Given** SCF's pending approvals, **Then** each row shows `id`, `gate_type` and `status` and an Open button. The row itself has no Approve control; US4 says what opening it offers.
5. **Given** a row in `data` holds fields Tervin has no column for, **Then** the row has a "raw" disclosure showing the JSON; nothing is dropped.

### User Story 2 - A SCF run followed as a Thread (Priority: P2)

Tervin opens `GET <FORGE_URL>/agent/runs/<id>/events` with the token as a bearer header and turns each event into a Thread event of the same name, with source `forge`. The Thread is read-only.

**Independent Test**: `crates/tervin-app/tests/forge_stream.rs` against a hand-written HTTP server on loopback sending real chunked `text/event-stream`: `a_gated_forge_event_is_drawn_gated_by_forge_and_tervins_enforceable_is_false`, `a_reconnect_sends_last_event_id_and_draws_no_event_twice`, `a_gap_in_seq_is_said_and_not_filled`, `an_event_type_tervin_does_not_know_becomes_runtime_unclassified_with_its_payload`, `a_stream_that_closes_without_a_terminal_event_says_the_end_was_not_observed`, `nothing_but_the_run_id_and_the_token_is_sent`.

**Acceptance Scenarios**:

1. **Given** `tool.requested` then `permission.denied`, **Then** the first is drawn `observed by SCF` and the second `gated by SCF`, with SCF's `summary` verbatim; neither is drawn `approved`, `denied by Tervin` or with Tervin's gate mark.
2. **Given** the stream closes at 30 minutes, **Then** Tervin reconnects with `Last-Event-ID` set to the last `seq` it drew, and the timeline has no duplicate.
3. **Given** `seq` goes from 6 to 8, **Then** one line reads "SCF sent no event 7" and the Thread is marked as possibly incomplete.
4. **Given** the connection fails, **Then** the Thread reads "Tervin lost the stream at 09:41. The run may still be going in SCF." and never `failed` or `completed`.
5. **Given** the Thread panel, **Then** the composer, Stop and every approval control are absent, each replaced by "This run is SCF's. Steer it in SCF."

### User Story 3 - SCF's MCP server offered to ACP agents (Priority: P3)

SCF's bridge design says "One `mcp.json` entry; token from a named env var; no code change" (seam 1). Against this tree that is not yet true: the entry shape is stdio only. This story is the smallest thing that makes it true without Tervin storing a token.

**Independent Test**: `crates/agent-runtime/src/mcp.rs`: `an_entry_naming_a_variable_passes_its_value_to_the_server_and_writes_it_nowhere`; `crates/agent-runtime/tests/acp_session.rs`: `a_forge_entry_reaches_the_acp_agent_as_one_stdio_server`. Whether a real ACP agent then lists SCF's tools is live only, behind `TERVIN_LIVE_FORGE=1`.

**Acceptance Scenarios**:

1. **Given** an `mcp.json` entry whose `command` is a stdio bridge to SCF's `/mcp`, **Then** every new ACP session receives it, and Claude Code and Codex sessions do not, which the Agents surface already says.
2. **Given** the entry names the token variable instead of holding its value, **Then** the value is resolved at session start and appears in no file, panel or export.
3. **Given** SCF ships no stdio bridge, **Then** Settings says "SCF's MCP server speaks HTTP and Tervin hands ACP agents stdio servers only" and names spec 033.

### User Story 4 - An SCF approval answered, and a run started from a Task (Priority: P2)

Deferred until 2026-12-24, when the owner decided that Tervin may send both. The decisions and why are in `specs/scf-act-042/plan.md`. SCF records each and enforces its own gates; neither is ever drawn as a decision of Tervin Rules.

**Independent Test**: `crates/tervin-app/tests/scf_act.rs`, against a hand-written HTTP server; `ui/src/surfaces/board/scf.dom.test.tsx`.

**Acceptance Scenarios**:

1. **Given** an approval opened with a deciding token held, **Then** the buttons are SCF's `available_actions` and no others, and none is Approve where SCF says the details are missing.
2. **Given** the approval changed in SCF after it was shown, **When** an answer is pressed, **Then** nothing is sent and the person is told to read it again.
3. **Given** two presses, **Then** one request is sent; **Given** no whole answer comes back, **Then** the words are "Sent, and SCF's answer was not seen", never approved or failed, and nothing is sent again by itself.
4. **Given** the deciding token, **Then** it is in memory for one server and in no variable, child process, database, Ledger row, log or IPC answer.
5. **Given** Start in SCF on a Task, **Then** the sheet's text is the body that is sent, with the SCF task the person picked, and the Task's state does not move.

### Edge Cases

- `forge-cli` prints valid JSON and exits non-zero: the exit code wins and the output is shown as what it said.
- `data` is larger than the bound in FR-004: the view says it stopped and how many rows it drew.
- Two SCF servers: one `FORGE_URL` at a time; the provenance line always names which.
- A run id from another workspace: SCF answers 404 for it, as it does for a run held at its gates, and Tervin says there are no events of it for this token and that a held run has none yet.
- The token variable is set in the login shell and not in the app's environment: resolved through the login shell at use, as `tervin_core::binaries` resolves PATH; if the shell does not answer, "Tervin could not check", not "not set".

## Requirements

### Functional Requirements

- **FR-001**: `forge-cli` is located by `tervin_core::binaries::locate`; the name handed to the spawn is the absolute path it returned. The four `Located` arms are drawn as they are.
- **FR-002**: Tervin stores the server URL and the name of the token variable, and nothing else about the token. The value is read at use, held for the length of one spawn or one connection, and is in no argument list, no table, no Ledger row, no IPC payload and no log.
- **FR-003**: Each `forge-cli` spawn is caused by a press and recorded in the Ledger as `Actor::Human`, intent "forge-cli <command> to <host>", gate `ungated`. SCF's rows and events are not Ledger rows.
- **FR-004**: An envelope is read up to 4 MiB. The board's default is 100 rows (`cli_remote.py:129`); at 4 KiB a row, which is a guess and not a measurement, that is 400 KiB, and the bound is ten times it. Past it the read stops and says so.
- **FR-005**: Every SCF row and event is drawn with `observed_by` and `recorded_at`. A name SCF gives for who acted is drawn "<name> (per SCF)". If a later slice writes a SCF-originated action to the Ledger, its actor is `Actor::External { tool: "forge <host>" }` and it is drawn `(self-reported)`.
- **FR-006**: SCF's `enforcement` is drawn as "gated by SCF" or "observed by SCF". The Thread event Tervin stores carries Tervin's `enforceable: false` in every case, and SCF's own flag is kept in the payload.
- **FR-007**: The SCF Thread's capabilities are `Unsupported` for input, stop, approval and steer, each with the sentence naming SCF. Following a stream is `Partial` until a real SCF server has been observed, and says what was not.
- **FR-008**: An event type outside the twelve is stored as `runtime.unclassified` with the raw `data`. A `data` that is not JSON is stored the same way.
- **FR-009**: Reconnection waits 1 s, doubling to 60 s, for the reasons a sidecar's restart does in spec 041; after a terminal event there is no reconnect. A keepalive older than 45 s, three of SCF's 15 s intervals, marks the stream as silent without closing it.
- **FR-010**: Two rows are added to `nothing_leaves_this_machine.rs` in the commit that adds the code: `locate("forge-cli")` as a construct, with the site that spawns it ("reaches the SCF server the person configured; carries the query and the token, through forge-cli"), and the stream module's `reqwest` ("reaches `<FORGE_URL>/agent/runs/<id>/events`; carries the run id, `Last-Event-ID` and the token; sends no scrollback, file or environment"). `SECURITY.md` gains the same two in prose.
- **FR-011**: `mcp.json` gains one optional field naming environment variables to pass through by name. No HTTP transport is added here; that is spec 033's.
- **FR-012**: New IPC commands (configure, read, follow, stop following) each land with an `invoke()` caller, and the new Thread source touches the event store. A plan and an adversarial review are on record first. No change to the rules engine's policy is made by this spec.
- **FR-013**: `specs/023-forge/spec.md` gets a line at its head pointing here for the three superseded statements, in the commit that lands US1.

### Key Entities

- **SCF connection**: server URL, token variable name, last answer time.
- **SCF envelope**: schema, kind, observed_by, recorded_at, data.
- **SCF Thread**: run id, last `seq`, stream state (`following`, `silent`, `lost`, `ended`).

## Success Criteria

- **SC-001**: After reading a SCF board of any size, the row count of `tervin-work`'s `tasks` table is unchanged.
- **SC-002**: No fixture event produces a Thread event with Tervin's `enforceable: true`.
- **SC-003**: A stream cut at every event boundary and resumed draws each `seq` exactly once.
- **SC-004**: A search of the store, the Ledger and the captured IPC traffic for the fixture token finds nothing.

## Assumptions

- The SCF view lives where spec 015's integrations do, or as a section of Board. Which is not decided here, and it adds no thirteenth surface.
- SCF's three seams are as read on `roadmap/industry-standard`. Nothing here was run against a live SCF server.
- A stdio bridge to SCF's `/mcp` exists or is small to write on SCF's side; none was found in `apps/api/forge_api/cli*.py` (unverified beyond that search).

## The rename and the command's name

Tervin locates `scf-cli` first and `forge-cli` second, through `tervin_core::binaries`, and says which one it ran. The owner's rename keeps the old command names working, so a machine with only the old name still reads. Tervin never guesses a wire name: until the renamed repository is read, the envelope id, the variables and the `observed_by` value are accepted in the spelling SCF actually sends, and an envelope with an id Tervin does not know is refused with the id quoted.

## Decisions for the owner

- **The token.** Proposed: Tervin keeps the variable's name only. US1 needs no more than that, since `forge-cli` reads the variable itself. US2 needs the value inside Tervin's process for one connection. If you decline that, US2 waits for SCF to add a following command to `forge-cli`, and this spec's only outbound row is the spawn.
- Whether SCF's rows sit beside Tervin's board or in a view of their own. Beside is more useful and makes the "not a Task" rule harder to hold by eye.
- Whether a passthrough-by-name field in `mcp.json` is acceptable, given the file borrows a format other clients read and they will ignore the field.
- When to take up the two deferred actions: taken up on 2026-12-24, as US4.
