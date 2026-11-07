# Feature Specification: Utopia as a knowledge source, run locally

**Feature Branch**: `024-utopia` | **Created**: 2026-11-03 | **Status**: Draft
**Input**: QuintinBotes/utopia, a fork of deeplethe/utopia carrying PR branches (main ahead 0,
behind 71); the owner's running instance (`utopia-app-1` on `ghcr.io/deeplethe/utopia:0.1.0-rc9`,
`utopia-db-1` on `pgvector/pgvector:pg16`, loopback 1516/1517); the owner's "can we build it
locally?"; ruling 16 (the sidecar); docs/research/2026-11-03-factory/best-of.md section 9 (what held then). Rewritten
2026-11-03 against `f4d0a10`. `U:` paths are in `~/Projects/utopia` at `cda3747` (`v0.1.0-rc9-3`);
`rc9:` is `git show v0.1.0-rc9:<path>`, the tag the running image carries; `D:n` is a line of
`docs/superpowers/specs/assets/claude-design/Tervin.dc.html` at `adfdf4a`.

## Context

**What Utopia is.** One axum binary on Postgres with pgvector, Apache-2.0, 0.1.0-rc9: a knowledge
graph that keeps world time apart from record time. Every base is an MCP server at
`POST /api/v1/kbs/{id}/mcp` (`U:crates/utopia-server/src/api/mod.rs:232`), stateless JSON-RPC,
protocol `2025-06-18`, no streaming (`rc9:crates/utopia-server/src/api/mcp.rs:33`). **rc9 exposes
eleven tools** (`rc9:...mcp.rs:43-55`): `search_chunks`, `get_document`, `search_docs`,
`find_entities`, `list_rules`, `rule_matches`, `changes`, `entity_facts`, `neighbors`, `timeline`,
`paths_between`; `remember` is the one writable tool (`:63`), for a `write` token held by an
editor. The earlier draft listed ten. A token is `utp_pat_...` (`U:crates/utopia-store/src/tokens.rs:22`),
issued at `POST /api/v1/me/tokens` (`mod.rs:233-236`; `scope` read|write default read, `kb_ids`,
`expires_in_days` default 90, `U:...api/token_routes.rs:19-36`), shown once (`U:web/src/docs/mcp.md:16`),
UI path Account, Agents & tokens (`mcp.md:7`). Health is `GET /api/v1/health` (`mod.rs:103`).
`at` is world time, `as_of` record time, `changes` lists what moved on the record axis
(`mcp.md:51`). `search_chunks` results carry `document_id`, `seq`, `filename`, `text`, `truncated`
(`mcp.md:116`); `entity_facts` facts carry `valid_from`, `recorded_at`, `invalidated_at`,
`supersedes`, `document_ids` (`mcp.md:120-129`). Utopia returns no scores; the scores `utopia.py`
prints are its own bge-m3 cosines (`~/Projects/utopia-local/utopia.py:140-142`). What `remember`
records waits for a person: "never claim to a user that a fact was added" (`mcp.md:154-160`).

**Can we build it locally? Yes, as a sidecar process.** On 2026-11-03 the controller ran
`cargo build --release --locked -p utopia-server` on the upstream clone with Rust 1.97.1: the first
attempt failed after 505 crates with `dlopen ... libsqlx_macros ... mis-aligned LINKEDIT string
pool`, dyld refusing a stripped proc-macro dylib, caused by `[profile.release] strip = true`
(`U:Cargo.toml:105-107`); with `CARGO_PROFILE_RELEASE_STRIP=none` it **succeeded in 4m12s**,
67.6 MB (the rc9 image ships 57.8 MB stripped). **The binary starts on any argv** with its
compiled-in defaults, `postgres://utopia:utopia@localhost:1517/utopia`, `0.0.0.0:1516`, data dir
`data` (`U:crates/utopia-core/src/config.rs:50-56`): started by mistake from the Tervin checkout it
migrated the owner's live database (a no-op), wrote `data/secret.key` into the cwd and built a
Tantivy index from 18,462 chunks. So a launcher sets `UTOPIA_DATABASE_URL`, `UTOPIA_DATA_DIR` and
`UTOPIA_BIND_ADDR` on every launch and never runs the defaults. Runtime needs: PostgreSQL 16+ with
`vector` 0.5.0+ (`U:migrations/0001_core.sql:3`; HNSW, `U:crates/utopia-store/src/vector_index.rs:68`),
Tantivy embedded under `$UTOPIA_DATA_DIR/index`, no Redis, no object store; 99 migrations numbered
to `0110`, embedded and run at start (`U:crates/utopia-store/src/db.rs:31`); the credentials seal
`secret.key`, generated on first start (`U:...server/src/main.rs:123-130`, `U:crates/utopia-core/src/secrets.rs:4-8`);
the web UI only when `$UTOPIA_WEB_DIST/index.html` exists (`U:...api/mod.rs:67-68`);
`UTOPIA_OPEN_REGISTRATION` default true (`config.rs:44,61`). No `rust-version` in `U:Cargo.toml`;
`U:README.md:88` says Rust 1.85+. Homebrew's `pgvector` 0.8.7 builds only for `postgresql@17` and
`@18`, so a brew Postgres is 17 or 18, not the 16 the image runs; migrations on 17 are unproven
(SC-001).

**The sidecar rule (ruling 16).** Utopia stays a separate process. In-process is refused: 266
crates not in Tervin's lockfile, MSRV 1.82 (`Cargo.toml:20`) to 1.85+, and, decisive, outbound HTTP
on a timer inside Tervin's process that `crates/tervin-app/tests/nothing_leaves_this_machine.rs`
(`SECURITY.md:109-118`) never reads, so "nothing leaves your machine that you did not attach" would
be false with no test able to say so. `docs/EXTENSIBILITY.md:28-31,46-49`: what stays first-party
is the process and the pixels. Docker stays supported as "already running". Tervin installs
nothing; it names what is absent.

**Tervin today.** Nothing in `crates/*/src` or `ui/src` names utopia (grep, 0 files).
`crates/agent-runtime/src/mcp.rs` is stdio only (`:31`) and ACP only (`:3-7`: no forwarding to
Claude Code; Codex and Muse read their own config), so the HTTP endpoint reaches an ACP agent only
through a stdio process; the earlier draft's "ACP via `mcp.json`" with `--transport http` was
wrong. `tervin mcp` is the pattern for that process: a stdio server in the same binary
(`crates/tervin-app/src/cli.rs:358-366`, `mcp_server.rs`), off until turned on (`mcp_server.rs:45`),
every call a Ledger row as `Actor::External` with no content (`mcp_server.rs:280-312`,
`crates/block-engine/src/run.rs:68`). `crates/tervin-app/src/daemon.rs` is the pattern for a
process Tervin owns: the same binary dispatched before any window, `setsid` between fork and exec,
output to `paths::runtime_dir()/daemon.log` (`:738-778`), found by `socket_path` (`:171`), the
words `start`, `status`, `stop` from `cli.rs`'s table. Binaries resolve through
`tervin_core::binaries::locate` and `search_dirs` (inherited PATH, then the login shell's,
`crates/tervin-core/src/binaries.rs:186-209`); `Located::Unproven` is never `NotInstalled` (`:87-98`).
**No Keychain, by decision**: secrets are environment variable names, never values, and Tervin
writes none (`crates/tervin-app/src/macos.rs:426-433`). Today a name is read from Tervin's own
environment only (`crates/agent-runtime/src/profile.rs:305-312`; `commands.rs:4483-4500`
`missing_secret`: "not set where Tervin is running"); the login-shell fallback of decision 29 is
009 FR-003's, and this spec uses that one resolution. Per-key settings are `settings_get`/`settings_set`
over the kv table (`commands.rs:6532-6545`, `crates/block-engine/src/store.rs:2481-2490`). Settings
draws Integrations as an absence (`ui/src/surfaces/settings/useSettings.ts:124-129`,
`ui/src/lib/strings.ts:1610-1612`); 016 E1 makes Settings the stacked page, 015 owns the
Integrations panel's four rows, and there is no Knowledge section (`useSettings.ts:149-194`), which
the earlier draft named. A Thread's tool calls are `tool.requested` and `tool.completed`
(`crates/tervin-core/src/events.rs:312-330`); on Claude `output_summary` is the first line, 200
chars (`crates/agent-runtime/src/claude/normalize.rs:1084`), so the earlier draft's "a Block with
`document_id`, filename and seq" cannot be drawn from it. `Spec.created_at` exists
(`crates/tervin-work/src/model.rs:94`) and is the moment the board adopted the file, not when it was
written (`crates/tervin-app/src/work.rs:1953`, `created_at: now` at `:2002`), so every line that
draws it says "first read by Tervin"; `SpecSummary` lacks it (`ui/src/lib/api.ts:4389-4400`).
The Open-question row is defined once, in 001 Key Entities (`specs/001-factory-pipeline/spec.md:286-290`,
`source: utopia`); answers land in 032's decision record.

**Hosts.** `claude mcp add -t stdio|sse|http`; `codex mcp add <name> --url <URL>
--bearer-token-env-var <VAR>` or `-- <command>`; `muse mcp login <server>` on "a streamable-HTTP
entry under mcpServers in settings.json" (each from `--help`, 2026-11-03). Whether a host's
streamable-HTTP client accepts a stateless POST-only endpoint is unverified; the one path claimed
for all three is the stdio bridge. The owner's `utopia.py` lists bases with `docker exec
utopia-db-1 psql` because the REST API has no token-authenticated list (`utopia.py:78-89`); the
`docsync` LaunchAgent that pushes `~/Projects` markdown into the instance is outside Tervin and
stays so.

## Design authority

- **Settings, Integrations** (D:1464-1469; blurb D:1273): `main` + `sub` + `pill` from the row
  helper (D:1277; D:1465, D:1468). The design draws four rows and no Utopia row: **design gap**, a
  fifth row from the same helper, listed for the owner. `main` "Utopia"; `pill` the observed
  mode: `Running, external` (health 200 and no sidecar pid of Tervin's; docker is not named,
  since nothing observed it, FR-002), `Running, sidecar` (Tervin's pid alive and health 200), `Not
  answering` (amber), `Not configured` (`--mut`); `sub`
  the facts: "answered 127.0.0.1:1516 at 10:42, base <id> for this project, token from
  `UTOPIA_TOKEN`". Empty: "Not configured. Point Tervin at a running Utopia, or at a
  `utopia-server` binary to run as a sidecar." Never "Connected" from configuration alone.
- **Debug, Diagnostics** (D:1407-1412): the `Daemon` pill row (D:1408) gains a sibling `Utopia
  sidecar`, pill `Running` / `Stopped` / `Not configured`, sub "pid 4812, 127.0.0.1:1516, log
  <runtime_dir>/utopia.log". Design gap, same shape as D:1408 and D:1411.
- **Specs, "What held when Tervin first read <slug>"**: the Open-question panel shape (D:1321-1322:
  title, amber border, `Resolve` action, rows `main` + `sub`), one per spec with a base configured,
  under the Open-question panels. Head line: "per Utopia base <id> at 127.0.0.1:1516, read 10:42,
  as of 2026-09-18, when Tervin first read this spec". A revised fact's row carries `Resolve`; a resting fact's has no action. The
  sub never reads "the spec moves to approved" (ruling 14; 001 corrects it). Empty states, one
  sentence in the panel: "Utopia is not configured for this project", "Nothing in this spec is
  known to base <id>", and the consent state in US1. No score, no bar, no count without a
  denominator.
- **Specs rows** D:1316 `meta` "N open questions" and the `Clarifying` tag (D:489): an unresolved
  revised fact is one open question with `source: utopia`; the count, the tag and the launch
  refusal (D:824) are 001's, this spec adds a producer.
- **Overview, Knowledge** (D:1296-1301) is 014's; nothing is added there.
- Consent pattern: D:1463 "Consent is recorded against a digest of the bytes you were shown"; the
  `.tervin/` digest is `crates/block-engine/src/workspace_dir.rs:47,183`.

## User Scenarios & Testing

### User Story 1 - What held when this was written (Priority: P1)

A spec rests on facts; Utopia can say which held when it was written and which it has revised
since. On the Specs surface (`ui/src/surfaces/specs/SpecFiles.tsx`, strings in `useSpecs.ts`) a
spec with a base configured gets the panel above. **Before the first read in a project** the panel
is the consent sheet: exactly what will leave the window, the entity names (the `**Name**` bullets
of Key Entities as 001's reader yields them, or the frontmatter title of a `.tervin/specs` file),
the spec's `created_at`, the tool names `find_entities`, `entity_facts`, `changes`, and the
destination (endpoint, base id), with one action **Send**. Consent is stored in kv as
`utopia.consent.<project_root>.<slug>` with the sha256 of the sentence shown, which holds the names,
the date, the tools and the destination, so a changed name, endpoint or base re-asks and no name is
sent that the sheet did not show. Constitution III holds for loopback too. **Then** Tervin calls `find_entities(name)` per
name, `entity_facts(id, as_of = created_at)` and `changes(since = created_at)`, and draws per
entity a resting row, `main` "`rate limit` is 60/min", `sub` "valid from 2026-08-01, recorded
2026-08-03, source limits.md", and a revised row for each fact whose `invalidated_at` or
`supersedes` is after `created_at` or each `changes` event on that entity, `main` "`rate limit`
revised 2026-10-30: was 60/min, now 120/min", `sub` "corrected, ops-memo.md, recorded by Utopia",
action `Resolve`, which records a person's answer in 032's decision record (`MoveActor::Person`,
`model.rs:210-212`) and opens the spec text for edit. `Remember this decision` sends one sentence
through `remember` and the row reads "recorded; its facts await confirmation in Utopia's Review",
never "added". Values and citations are Utopia's; the endpoint, time and `as_of` sent are Tervin's.

**Independent Test**: `crates/tervin-app/tests/utopia_panel.rs` starts a hand-written HTTP server
on loopback answering `POST /api/v1/kbs/<id>/mcp` from a recorded `structuredContent` fixture (one
fact with `invalidated_at` after `created_at`, one without): no request before Send; after Send
the body carries `as_of` equal to `created_at` and `Authorization: Bearer` from the named variable;
one revised row with `Resolve`, one resting row without; the Ledger row carries tool name, base,
endpoint and counts and no fact text; a `remember` answer draws the sentence verbatim.

1. **Given** base `b1` configured and a spec Tervin first read on 2026-09-18, **When** it is opened, **Then**
   the consent sheet lists the names, the date, the three tools and the destination, and nothing
   has been sent.
2. **Given** consent, **When** the fixture answers one revised and one resting fact, **Then** two
   rows draw as above, the Specs list meta reads "1 open question", and `Resolve` clears it.
3. **Given** no base configured, **Then** the panel is one sentence and no request is made.

### User Story 2 - A local Utopia as a Tervin sidecar (Priority: P1)

`tervin utopia start|status|stop` joins `cli.rs`'s table (`SURFACE`, `:366`) beside `daemon`, in a
new `crates/tervin-app/src/utopia.rs` on `daemon.rs`'s shape: `setsid`, log at
`paths::runtime_dir()/utopia.log`, pid and port in `runtime_dir()/utopia.json`. The launcher takes
the configured `utopia-server` path (bare names through `binaries::locate`), `UTOPIA_WEB_DIST`
(named absent when `index.html` is missing), the port (default 1516) and `UTOPIA_DATABASE_URL`;
it sets `UTOPIA_BIND_ADDR=127.0.0.1:<port>` and `UTOPIA_DATA_DIR=paths::data_dir()/utopia` on every
launch and refuses to start with any of the three unset or blank (Utopia reads a blank value as
unset and falls back to its default, `U:crates/utopia-core/src/config.rs:69,77`). `status` is `Running` only after the pid
is alive and `/api/v1/health` answered 200; a sidecar that exits draws `Stopped` with the log's
last line. When health already answers and the pid is not Tervin's, the mode is `Running, external`
and `start` refuses: "1516 is already answering; stop the other instance or choose another port".
Postgres is the owner's: `pg_ctl` is resolved only to write "`pg_ctl` not found on your login
PATH: `brew install postgresql@17 pgvector`, then `brew services start postgresql@17`", and
`Unproven` says "Tervin could not check". Tervin runs no `brew`, `cargo` or `docker`.

**Independent Test**: `crates/tervin-app/tests/utopia_sidecar.rs` with a fake `utopia-server`
script that records its environment and binds the given port with a `/api/v1/health` 200: `start`
passes the three variables and never the compiled-in defaults; `status` reads `Running` only after
the 200; `stop` sends SIGTERM and the pid is gone; a script exiting 1 draws `Stopped` with its last
stderr line. Behind `TERVIN_LIVE_UTOPIA=1`: the real binary against `UTOPIA_DATABASE_URL`, health
200 and the log's migrations line (SC-001).

1. **Given** a built binary and PG17 with pgvector, **When** `tervin utopia start`, **Then** the
   log shows 99 migrations applied and Settings reads `Running, sidecar`.
2. **Given** the docker instance on 1516, **When** `start`, **Then** it refuses with the sentence
   above and Settings reads `Running, external`.
3. **Given** no `pg_ctl` on either PATH and a login shell that answered, **Then** the row names
   the formula; given a login shell that did not answer, it says Tervin could not check.

### User Story 3 - The PAT, the bridge and every host (Priority: P1)

The Integrations row holds the endpoint (default `http://127.0.0.1:1516`), the base id for this
project (kv `utopia.base.<project_root>`, typed, never discovered: no PAT-scoped listing exists),
and the token variable name (default `UTOPIA_TOKEN`). Issuing is Utopia's: the row links "open
Account, Agents & tokens" at the endpoint, says the value is shown once and that `read` scope is
enough unless `Remember` will be used. The value is resolved at the moment of use by 009 FR-003's one resolution (the process's own
environment, then the login shell). The sidecar never needs it. The bridge is spawned by the host,
not by Tervin, and whether a host passes its environment to a stdio MCP child is the host's
(unverified), so the bridge resolves the variable itself on every call. Unset in both draws
"`UTOPIA_TOKEN` is not set in your environment or your login shell" like `missing_secret`. The bridge is `tervin utopia mcp --base <id>`: stdio JSON-RPC
in, `POST /api/v1/kbs/<id>/mcp` with the bearer out, the answer back unchanged; `tools/list` is
whatever the base answers (eleven on rc9, `remember` only with write scope). The row offers
registration lines to copy and never runs them: `claude mcp add utopia -- tervin utopia mcp --base
<id>`, `codex mcp add utopia -- tervin utopia mcp --base <id>`, a stdio `mcpServers` entry for
Muse's settings.json and for `mcp.json` (ACP agents; 015's MCP connectors row then counts it).
Codex's direct `--url ... --bearer-token-env-var UTOPIA_TOKEN` is shown as an alternative the user
may run, drawn observed only once a Thread's `mcp_servers` status reports it (`api.ts:848`).
In a Thread, a `tool.completed` row (`ui/src/components/ThreadPanel.tsx`) whose `tool_name` ends in
one of the eleven names draws the host's report as today plus, from the bridge's Ledger row matched
on Thread and time, "Utopia base <id>: 6 chunks, limit reached, 10:42:04". The bridge knows its
Thread only through `TERVIN_THREAD_ID`, which Tervin adds to the `LaunchConfig.env` of every Thread it launches (no such
variable exists today: no `TERVIN_THREAD` in `crates/`) and the bridge copies into the row's
`thread_id` when its environment carries it; a host that does not pass it on leaves the row
unmatched, and the Thread row says "Tervin has no bridge record for this call". The passages stay in
the agent's context and in Utopia, no score or `document_id` is invented from a first line, and a
direct registration's row reads the same no-record sentence, since Tervin observed nothing of it
and cannot tell it from an unmatched bridge call.

**Independent Test**: `crates/tervin-app/tests/utopia_bridge.rs` drives the bridge over a real
pipe against the US1 fake server: `initialize` and `tools/list` round-trip; a `tools/call` body
reaches the server byte for byte with the bearer from the variable; the Ledger row
(`Actor::External { tool: "utopia-mcp" }`) carries tool name, base, endpoint, `at`/`as_of` sent,
result count, `limit_reached`, `is_error`, `thread_id` from `TERVIN_THREAD_ID` when set, and no
`text`; an unset variable answers a JSON-RPC error naming the variable and sends nothing. `threadpanel.utopia.dom.test.tsx`: a `tool.completed`
named `mcp__utopia__search_chunks` with a matching Ledger row draws the sentence, without one the
no-record sentence, and neither a number nothing measured. Behind `TERVIN_LIVE_UTOPIA=1`, Claude
Code, Codex and Muse each call `search_chunks` through the bridge (SC-004).

1. **Given** `UTOPIA_TOKEN` unset in the login shell, **When** the row is drawn or the bridge is
   called, **Then** the sentence names the variable and nothing is sent.
2. **Given** the bridge registered on a host, **When** the agent calls `search_chunks`, **Then**
   the server receives the body unchanged with the bearer, and the Ledger row has no text.
3. **Given** a Thread whose call went through the bridge, **Then** its tool row carries the base
   and counts; given a direct registration or an unmatched row, it says Tervin has no bridge record
   for this call.

## Requirements

- **FR-001** The sidecar launcher sets `UTOPIA_DATABASE_URL`, `UTOPIA_DATA_DIR`, `UTOPIA_BIND_ADDR`
  on every launch, binds loopback only, and refuses the compiled-in defaults.
- **FR-002** Mode is observed: `Running` needs a health 200; `external` means "answering and not
  Tervin's pid". When 008's `isolation_probe` lands the sub may add the container's name; until
  then nothing names a container.
- **FR-003** Tervin stores the token variable's name and never its value; no `utp_pat_` string is
  written under `config_dir()` or `data_dir()` by any path in this spec.
- **FR-004** Every outbound call this spec adds lives in `crates/tervin-app/src/utopia.rs` and is a
  `Site` in `nothing_leaves_this_machine.rs` (`OUTBOUND`, `:168`) keyed on file and construct, with its row added to `SECURITY.md`'s table in
the same commit (`the_security_document_enumerates_exactly_the_call_sites_this_test_declares`, `:611`):
  health `GET` carries nothing; the bridge carries the agent's JSON-RPC body and the bearer; the
  panel carries the entity names, `created_at` and the three tool names. Each call is a Ledger row
  with no passage or fact text.
- **FR-005** The Specs panel sends nothing before the consent digest is stored, uses
  `as_of = Spec.created_at`, draws Utopia's values with their citations, and produces Open-question
  rows (001's shape, `source: utopia`) whose answers go to 032.
- **FR-006** `remember` is drawn "recorded; its facts await confirmation in Utopia's Review".
- **FR-007** Utopia is optional: 014 works without it; nothing under `.tervin/` configures an
  endpoint, a base or a token (Constitution III: clone content may not enable an external service).
- **FR-008** Bindings: `utopia.rs` is named in `docs/ARCHITECTURE.md` (`ui/src/lib/docs.cratemap.test.ts`);
  each new command (`utopia_status`, `utopia_config_save`, `utopia_start`, `utopia_stop`,
  `utopia_facts`, `utopia_remember`) has an `api.ts` wrapper (`ui/src/lib/ipc.registered.test.ts`);
  the IPC surface change gets a plan and an adversarial review before code (CLAUDE.md).
- **FR-009** `SpecSummary` gains `created_at` from `Spec.created_at`, additive.

**Key Entities**: *Utopia config* (endpoint, base id per project root, token variable name,
`utopia-server` path, `web/dist` path, port); *Sidecar state* (pid, port, log path, started_at,
last health time); *Held fact row* (entity, predicate, value, `valid_from`, `recorded_at`,
`invalidated_at`, `document_id`, `filename`, revised); *Bridge Ledger row* (`Actor::External`,
intent as in US3, `Gate::Ungated`, no content).

## Success Criteria

- **SC-001** `CARGO_PROFILE_RELEASE_STRIP=none cargo build --release --locked -p utopia-server`
  builds on the owner's Mac (4m12s on 2026-11-03), and the binary Tervin launches runs all 99
  migrations against Homebrew `postgresql@17` with `pgvector` 0.8.7 and answers health 200. Until
  observed, the Settings row says "PG17 untested" beside `Running, sidecar`.
- **SC-002** No row, pill or sentence says Running, Connected or docker without the observation
  behind it (dom tests on every mode).
- **SC-003** A spec whose base revised a fact after `created_at` shows the revised row and one open
  question; a project with no base shows one sentence and makes no request.
- **SC-004** An agent on each of Claude Code, Codex and Muse calls `search_chunks` through the
  bridge against the local instance (`TERVIN_LIVE_UTOPIA=1`); direct HTTP on Codex or Muse is
  claimed only when a Thread reported it.
- **SC-005** After the full flow, a search for `utp_pat_` under `config_dir()` and `data_dir()`
  finds nothing, and `utopia.log` holds no bearer.
- **SC-006** Every Ledger row from this spec round-trips with `document_id`s at most and no text.

## Assumptions

- PG17 runs Utopia's migrations and queries (upstream says PG16+ and runs 16.15); SC-001 decides.
- Hosts' streamable-HTTP clients against a stateless POST-only server, and Muse's bearer header in
  `mcpServers`, are unverified; the bridge is the claimed path.
- Whether `AuthUser` routes (base create, list) accept a PAT is unverified; the base id is typed.
- The SSE events route and polling are out of scope; the panel reads on open and on Refresh.
- Registration stays Utopia's default (open) because the bind is loopback; the owner closes it
  from Administration after the first sign-in.
- Homebrew's `postgresql@17` bin directory may not be on the login PATH; the sentence names the
  formula and the user's PATH is theirs.

## Changes outside this repository

- Upstream PR to deeplethe/utopia: a PAT-scoped `GET /api/v1/kbs`, so a base can be picked instead
  of typed and `utopia.py:78-89` loses its `docker exec psql`.
- Upstream issue: `strip = true` breaks the macOS build of proc-macro dylibs; the env override is
  the workaround.
- Owner's steps, once: build the binary and `web/dist`; `brew install postgresql@17 pgvector`;
  `pg_dump` from the container, `pg_restore` into the brew cluster, and copy `data/` (`files/`,
  `index/`, `secret.key`) together, since the key seals the credentials in the database; point
  `utopia.py`'s base listing at the brew socket. `docsync` keeps working if the URL stays.

## Decisions for the owner

1. Tervin is *pointed at* a built `utopia-server` and never runs `cargo` in a checkout; ruling 16
   allows either and the smaller is chosen. Overturn by naming the checkout Tervin may build in.
2. Which names the panel sends: the Key Entities bullets. If every bold term should go, say so; the
   consent sheet lists them either way.
3. The sidecar outlives the window like the daemon (stopped by `tervin utopia stop` or the row). If
   it should die with Tervin, say so and the launcher drops `setsid`.
