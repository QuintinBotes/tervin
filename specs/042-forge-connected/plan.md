# Implementation Plan: SCF connected

**Branch**: `042-forge-connected` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/042-forge-connected/spec.md`, checked against the tree at `5049452` (`plans-018-022`) and
against SCF's working tree at `../forge` `3163851` (branch `roadmap/235`), read only.

## Summary

One new module, `crates/tervin-app/src/scf.rs`, holds everything that reaches SCF: it spawns `scf-cli`
or `forge-cli` for the board, specs, approvals and one run (US1), and it follows one run's
server-sent events with `reqwest` into a read-only Thread whose runtime is `scf` (US2). Both live in
one file so the owner's "one new outbound row" is one `Site` in `nothing_leaves_this_machine.rs`
with three constructs (`locate("scf-cli")`, `locate("forge-cli")`, `reqwest`) and one row in
`SECURITY.md`. The pure parts (the envelope reader, the event-stream reader, the mapping of SCF's
`enforcement` to Tervin's words) are written and tested first with no I/O. US3 adds one field to
`mcp.json` naming variables passed by name; the SCF entry itself waits on SCF shipping a stdio
bridge. US4 is two sentences where the controls would be.

The owner decided on 2026-11-14: reads through `forge-cli` (now also `scf-cli`), a run through
SCF's event stream, the token named by an environment variable and never stored, one new outbound
row. The spec's "Decision: the token" is therefore settled in favour of US2.

Protected, each covered by one `review-gate.md` (T002): the new outbound call site; the new IPC
commands (`scf_settings_get`, `scf_settings_save`, `scf_read`, `scf_follow`, `scf_unfollow`); a new
`append_run` call site for each spawn, which is an audit change; a new Thread source in the event
store. No change to the rules engine's policy and no SQLite schema step: the URL and the
variable's name are two `kv` keys in the workspace store, which already exists.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for the Board view and the
Thread panel.

**Primary Dependencies**: none new. `reqwest` with `stream` is already in the graph
(`crates/agent-runtime/src/local/mod.rs:1187`, `bytes_stream`).

**Storage**: `kv` keys `scf.url` and `scf.token_env` in the workspace store (`Store::kv_get`, as
`ctl.rs:479` reads its switch). A followed run is a Thread through `Store::upsert_thread`
(`crates/block-engine/src/store.rs:1652`) and `Store::append_event` (`:1267`). No column changes.

**Testing**: `crates/tervin-app/tests/forge_read.rs` with a `/bin/sh` script named `forge-cli` (and
one named `scf-cli`) on a temporary PATH printing envelopes captured from SCF's own tests;
`crates/tervin-app/tests/forge_stream.rs` against a hand-written HTTP server on `127.0.0.1` writing
real chunked `text/event-stream`; unit tests in `scf.rs`; a live test behind `TERVIN_LIVE_SCF=1`
naming a test server in `TERVIN_LIVE_SCF_URL`, never the configured one.

**Constraints**: the token's value is in no argument, row, Ledger entry, IPC payload or log; a SCF
row is never a Task (SC-001); no Thread event carries Tervin's `enforceable: true` (SC-002); each
`seq` drawn once across reconnects (SC-003); no Approve, no Stop, no composer on a SCF Thread.

**Scale/Scope**: one new module, edits to `lib.rs` (commands), `tervin-core/src/binaries.rs` (one
login-shell variable read), `agent-runtime/src/mcp.rs` (one field), the Board view, the Thread panel,
Settings, `SECURITY.md`, `docs/ARCHITECTURE.md`, `docs/AGENTS.md`.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | "gated by SCF" and "observed by SCF", never Tervin's gate mark; Tervin's `enforceable` is false on every SCF event; a lost stream says the run may still be going; following stays `Partial` until a real SCF server is observed. |
| II Real-thing testing | Pass | Real spawns of a script on a real PATH; a real loopback HTTP server with chunked SSE; the live test against a real SCF server is gated and named. |
| III Consent | Pass | Every spawn and every follow is a press; nothing is sent but the query, the run id, `Last-Event-ID` and the token. |
| IV Gate integrity | Pass with required review | One outbound site, five commands, one `append_run` site, one Thread source: T002 before every `[REVIEW]` task. Rules policy is not touched. |
| VII One list | Pass | PATH resolution stays in `tervin_core::binaries`; the login-shell variable read sits beside `login_search_path` rather than in a second resolver. |
| VIII Smallest change | Pass | No adapter in `agent-runtime`: a followed run is a Thread written by `scf.rs`, since it launches nothing and takes no input. |

## Spec claims checked against the tree

Verified by symbol at `5049452`: nothing in `crates/` or `ui/src` names `forge-cli`, `scf-cli` or
`FORGE_URL` (only `docs/research/` and the road plan do); `McpServer { command, args, env, disabled }`
stdio only (`crates/agent-runtime/src/mcp.rs:30-41`); `OUTBOUND_CONSTRUCTS` (`nothing_leaves_this_machine.rs:78`)
with `locate("ssh")` as the precedent for a resolved spawn; `Actor::External { tool }`
(`crates/block-engine/src/run.rs:68`) drawn `(self-reported)` (`ui/src/surfaces/runs/useRuns.ts:17`);
`tervin-work` has no external actor (`MoveActor` is `Person | SpecApproval | Verdict | Agent | unknown`,
`model.rs:210`); `EventPayload::RuntimeUnclassified` (`crates/tervin-core/src/events.rs:549`);
`Located`'s four arms (`crates/tervin-core/src/binaries.rs:87`), `locate` (`:232`).

Verified in SCF at `3163851`: `SCHEMA = "forge.cli/v1"`, `DEFAULT_TOKEN_ENV = "FORGE_TOKEN"`, exit
codes 0, 2, 3 (`apps/api/forge_api/cli_remote.py:29-34`); the four paths (`:43-56`); the router
prefix `/agent` and route `/runs/{run_id}/events` (`routers/run_events.py:37`, `:145`), so the stream
is `/agent/runs/{id}/events` as the spec says; `routers/mcp_server.py` present and a package
`forge_api/mcp_server/` with no stdio entry; the console script is `forge-cli = "forge_api.cli:main"`
(`apps/api/pyproject.toml:72`). **There is no `scf-cli` entry point and no `scf` name anywhere in
`pyproject.toml` on this branch**: the rename has not landed in the tree read.

### Already built

- Nothing of US1 to US4. The pieces reused: `binaries::locate`, `Store::append_event`,
  `Store::upsert_thread`, `Store::append_run` (`store.rs:1901`), `reqwest`'s byte stream, and the
  `kv` table.

### Where the spec is wrong or stale

1. **"No HTTP transport is added here; that is spec 033's" (FR-011).** Spec 033's plan adds only
   `type: "stdio"` to ACP v2's `mcpServers` (033 T032, `McpConfig::to_acp_v2`); no spec plans an HTTP
   entry in `mcp.json`. US3's SCF entry therefore waits on SCF shipping a stdio bridge, not on 033.
2. **"The token" decision is taken**: the owner allows the value inside Tervin's process for one
   connection, read by name at use, never stored.
3. **Two outbound rows (FR-010) become one.** The owner said one row; putting the spawn and the
   stream in one module makes it one `Site` with three constructs and one `SECURITY.md` row, which
   says both things it reaches.
4. **`scf-cli` does not exist yet** in SCF's tree. The spec's "locate `scf-cli` first" stays, and the
   row says which name ran; today it will always be `forge-cli`.
5. **Resolving the token through the login shell has no helper.** `login_search_path`
   (`binaries.rs:334`) prints `$PATH` only, and the precedent for a key by name, local endpoints'
   `api_key_env` (`agent-runtime/src/local/mod.rs:299`, `:350`), reads the app's own environment and
   so misses a variable set only in `~/.zprofile` for an app opened from Finder. T007 adds the read
   beside `login_search_path` so there is one login-shell spawn shape.
6. **FR-007's capability rows have no home.** The capability walk
   (`every_capability_a_runtime_declares_absent_says_why`) reads the registry's adapters, and a SCF
   follower is not an adapter. T013 adds its rows to the set that walk reads.
7. **`specs/023-forge/` has a spec only**, no plan; FR-013's pointer line is still owed.
8. **Under spec 048** there is no thirteenth surface and no integrations surface; the SCF rows are a
   view inside Board (048 T023's `boardView`), the Thread is drawn in Agents and the Thread panel,
   and the URL and variable name are rows in Settings, Advanced.

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| SCF rows (board, specs, approvals, one run) with provenance and raw disclosure | Board, a third view beside Tasks and Specs (048 T023, T060) | 4 |
| SCF Thread: "gated by SCF", lost and gap lines, absent controls | Agents (048 T063) and the Thread panel (048 T097) | 4, 7 |
| Server URL and token variable name; the MCP sentence | Settings, Advanced (048 T091) | 6 |

## Open questions

- **Q1** Where SCF's rows sit. Default: a third Board view "SCF", drawn only when `scf.url` is set,
  never mixed into Tervin's columns. T009.
- **Q2** A pass-by-name field in `mcp.json`, which other clients will ignore. Default: yes, as
  `envFrom: [names]`. T016.
- **Q3** When to take up answering SCF approvals and starting a SCF run from a Task. Default: after
  SCF merges approval push, as its own spec. T023.
- SCF-side (not the owner's to answer, recorded with the default): the renamed wire names
  (`scf.cli/v1`, `SCF_URL`, `observed_by: "scf"`). Default: accept exactly what SCF sends, refuse an
  unknown schema id quoting it. T022.

## Project Structure

### Documentation (this feature)

```text
specs/042-forge-connected/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T002
└── tasks.md
```

### Source Code (repository root)

```text
crates/tervin-app/src/scf.rs              # NEW: envelope and SSE readers, spawn, follow, the one outbound site
crates/tervin-app/src/lib.rs              # five commands registered
crates/tervin-core/src/binaries.rs        # login_variable(name), beside login_search_path
crates/agent-runtime/src/mcp.rs           # McpServer.env_from
crates/tervin-app/tests/{forge_read,forge_stream,nothing_leaves_this_machine,capability_surface}.rs
ui/src/surfaces/board/, ui/src/surfaces/agents/, ui/src/surfaces/settings/, ui/src/lib/api.ts
SECURITY.md, docs/ARCHITECTURE.md, docs/AGENTS.md, specs/023-forge/spec.md (one line)
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| SCF's MCP entry blocked on SCF | SCF ships no stdio bridge and `mcp.json` is stdio only | An HTTP transport in `mcp.json` is a protocol change no spec owns; adding it here would be a second, unreviewed copy of a 033-sized change |
