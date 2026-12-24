# Implementation Plan: Utopia as a knowledge source, run locally

**Branch**: `024-utopia` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/024-utopia/spec.md`, checked against the tree at `2336885` (`plans-001-013-014-015`) and
against Utopia at `~/Projects/utopia` `fe1b2a1` (`git describe`: `v0.1.0-rc9-171-gfe1b2a1`, branch
`issue-1327-gitlab-issues`; workspace `version = "0.1.0"`).

## Summary

One new module, `crates/tervin-app/src/utopia.rs`, holds everything this spec adds on the host: the
sidecar launcher on `daemon.rs`'s shape (`tervin utopia start|status|stop`), the stdio bridge
(`tervin utopia mcp --base <id>`) on `mcp_server.rs`'s shape, and the three outbound call sites
(health `GET`, the bridge's `POST`, the Specs panel's three tool calls). Around it: six IPC commands
and `SpecSummary.created_at`; `TERVIN_THREAD_ID` in every Thread's launch environment so a bridge
row can be matched to its Thread; a Utopia row in Settings and a sidecar row in Diagnostics; the
"What held when Tervin first read <slug>" panel in the Specs view; and a sentence on a Thread's
Utopia tool row.

Order: the pure pieces and the review first, then the sidecar (US2, no UI needed for the CLI), then
the bridge (US3), then the panel (US1), whose open-question half waits on spec 032 and whose
entity-name half waits, for speckit specs, on spec 001's reader.

Protected, each covered by one `review-gate.md` (T002): six new IPC commands and the additive
`SpecSummary.created_at`; three new outbound network sites; the bridge as a stdio server that
forwards an agent's JSON-RPC body with a bearer. No SQLite schema step: configuration and consent go
in the existing kv table (`settings_get`/`settings_set`). No change to the ledger's seal: a bridge
call is an `Actor::External` row with an `intent` and no content, as `mcp_server.rs` writes today.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for Settings, Diagnostics, the
Specs view and `ThreadPanel`.

**Primary Dependencies**: none new. The HTTP client is whatever `crates/tervin-app` already uses for
its declared outbound sites (T006 names it); Utopia is never linked (ruling 16).

**Storage**: kv rows only: `utopia.endpoint`, `utopia.token_var`, `utopia.server_path`,
`utopia.web_dist`, `utopia.port`, `utopia.database_url`, `utopia.base.<project_root>`,
`utopia.consent.<project_root>.<slug>` (sha256 of the sentence shown). Sidecar state in
`paths::runtime_dir()/utopia.json`; log at `runtime_dir()/utopia.log`; data at
`paths::data_dir()/utopia`. No token value anywhere (FR-003).

**Testing**: a hand-written HTTP server on loopback answering `POST /api/v1/kbs/<id>/mcp`; a fake
`utopia-server` shell script that records its environment and answers `/api/v1/health`; the bridge
driven over a real pipe; dom tests for every mode word. Live, behind `TERVIN_LIVE_UTOPIA=1`: the real
binary against Homebrew `postgresql@17`, and Claude Code, Codex and Muse calling `search_chunks`
through the bridge.

**Constraints**: nothing is sent before consent; `Running` only after a health 200; loopback bind
only; the compiled-in defaults are never run; no `brew`, `cargo` or `docker` is run by Tervin;
`remember` is never drawn as "added"; no score, bar or count without a denominator.

**Scale/Scope**: one new module, edits to `cli.rs`, `lib.rs`, `commands.rs`, `work.rs` (launch env,
`SpecSummary`), `nothing_leaves_this_machine.rs`, `SECURITY.md`, `docs/ARCHITECTURE.md`, three
surfaces and `ThreadPanel.tsx`.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | Every mode word is an observation (pid alive, health 200); "external" never names docker; "PG17 untested" until SC-001 is seen; a call Tervin did not see says "Tervin has no bridge record for this call". |
| II Real-thing testing | Pass, with a stated gap | Real loopback HTTP server, real pipe, real subprocess for the sidecar. The fixture's reply is built from Utopia's source and `web/src/docs/mcp.md`, not recorded from a running instance (none answered on 2026-11-15); T035 records one when an instance runs. |
| III Consent | Pass with required review | The consent sheet lists the names, the date, the tools and the destination, and its digest is stored before the first call; nothing under `.tervin/` configures Utopia (FR-007). |
| IV Gate integrity | Pass with required review | Six commands, three outbound sites, the bridge: T002 before every `[REVIEW]` task. |
| VII One list | Pass | Outbound sites are declared once in `nothing_leaves_this_machine.rs`'s `OUTBOUND` with `SECURITY.md` bound to it; CLI words once in `cli.rs`'s `SURFACE`. |
| VIII Smallest change | Pass | `daemon.rs`, `mcp_server.rs`, `binaries::locate`, kv settings and the Ledger's `Actor::External` row are reused as they are. |

## Spec claims checked against the tree

Verified by symbol at `2336885`:

- Nothing in `crates/` or `ui/src` names utopia (grep, 0 files). `TERVIN_THREAD` appears nowhere in
  `crates/` (grep, 0 hits).
- `crates/agent-runtime/src/mcp.rs` is stdio only ("Stdio transport only, which is what ACP defines").
- `cli.rs`: `pub static SURFACE: &[&WordSpec] = &[&DAEMON, &CTL, &MCP, &PREVIEW, &MAN, &COMPLETIONS]`;
  `DAEMON` and `MCP` are `WordSpec`s in the same file.
- `mcp_server.rs` writes `Actor::External` rows.
- `paths::config_dir`, `data_dir`, `runtime_dir` exist in `crates/tervin-core/src/paths.rs`.
- `nothing_leaves_this_machine.rs` has `OUTBOUND_CONSTRUCTS`, `const OUTBOUND: &[Site]` and
  `the_security_document_enumerates_exactly_the_call_sites_this_test_declares`.
- `Profile::missing_secrets` (`crates/agent-runtime/src/profile.rs`) reads the profile's env and
  Tervin's own process environment only; no login-shell fallback.
- `settings_get` and `settings_set` are commands in `commands.rs`.
- `Spec.created_at` exists in `crates/tervin-work/src/model.rs`; `SpecSummary` in `ui/src/lib/api.ts`
  has `updated_at` and `approved_at` and no `created_at`.
- `EventPayload` serialises `tool.requested` and `tool.completed`; Claude's `output_summary` is
  `first_line(&content, 200)` in `claude/normalize.rs`.
- `ThreadState.mcp_servers: { name, status }[]` in `api.ts`.
- `MoveActor::Person` in `model.rs`.
- Settings draws Integrations as an absence (`useSettings.ts`: `unbuilt("Integrations", ...)`).

Utopia, at `fe1b2a1`:

- `EXPOSED: [&str; 11]` in `crates/utopia-server/src/api/mcp.rs` is the eleven tools the spec lists;
  `WRITABLE: [&str; 1] = ["remember"]`, exposed only when the token's scope is write **and** the
  person is Editor or above in that base (`is_exposed`, `authorize`). `PROTOCOL_VERSION` is
  `"2025-06-18"`. The route is `/kbs/{id}/mcp` (`post(mcp::handle)`) and `/health` under `/api/v1`.
- `utopia-store/src/tokens.rs`: `pub const PREFIX: &str = "utp_pat_"`.
- `utopia-core/src/config.rs`: defaults `postgres://utopia:utopia@localhost:1517/utopia` and
  `0.0.0.0:1516`; `blank_is_unset(Env::prefixed("UTOPIA_"))`.
- `Cargo.toml`: `strip = true` under the release profile, no `rust-version`; `README.md:88` says
  Rust 1.85+.
- `v0.1.0-rc9` carries 99 migrations, the last `0110_a_signature_is_embedded_once.sql`, as the spec says.
- No running instance: `GET http://127.0.0.1:1516/api/v1/health` refused the connection on
  2026-11-15, and `docker ps` lists no `utopia-*` container. `utopia-server` is not on PATH and
  `target/release/utopia-server` does not exist in the checkout.
- On this machine `pg_ctl` and `psql` resolve to `/opt/homebrew/bin`, and `/opt/homebrew/opt` holds
  `postgresql@17` and `pgvector`. Their versions were not read (the commands were not permitted in
  this session).
- Host CLIs: `muse`, `claude` and `codex` are on PATH (`which`). Their `--help` was not re-read in
  this session (not permitted); the registration lines below rest on the spec's reading of
  2026-11-03.

### Already built

Nothing of this spec. What it reuses is built: the daemon's launcher shape, the stdio MCP server
and its Ledger row, `binaries::locate`, the kv settings, the outbound-site test, `Spec.created_at`.

### Where the spec is wrong or stale

1. **Utopia has moved 168 commits past the spec's `cda3747`.** HEAD carries 112 migration files,
   the last `0125_a_merge_keeps_the_evidence_of_the_fact_it_dedupes.sql`, not 99 to `0110`. The
   "99 migrations applied" in US2 scenario 1 and SC-001 holds only for an rc9 build. Owner question
   Q4: T010's live test checks the migration line Utopia logs, not a count.
2. **`UTOPIA_MIGRATION_URL` is not mentioned.** It exists since rc9 (`AppConfig::migration_url`,
   falling back to `database_url`), so leaving it unset is correct, but the launcher must not pass
   an empty one; it does not set it at all.
3. **`utopia-app-1` and `utopia-db-1` are not running now.** The "Running, external" scenario cannot
   be observed until the owner starts an instance; the fake server stands in for every test but the
   live ones.
4. **Line citations into Tervin have drifted**: `missing_secret` is now `commands.rs:4735` (the
   sentence is built from `profile.missing_secrets()` at `:4727`, and again in `work.rs:3721`);
   `settings_get` is `commands.rs:7470`. The symbols are unchanged.
5. **The token resolution the spec relies on is not built.** "009 FR-003's one resolution (the
   process's own environment, then the login shell)" is spec 009 T009, `[REVIEW]` and open. Until
   it lands the bridge and the row read the process environment only and say so (T018).
6. **There is no Integrations section in spec 048's Settings.** 048 makes Settings one page of
   seven sections (T082, T083: Appearance, Approvals, Notifications, Agent tools, Advanced and the
   others; Account left out). The Utopia row's home is owner question Q5; default Advanced, under a
   group headed "Integrations", which 015 would share.
7. **Specs is no longer a surface under 048**: it is a view inside Board (048 T023, redrawn in T061),
   so the panel lands in `SpecFiles.tsx` as 048 T061 rebuilds it. Diagnostics replaces Debug
   (048 T021, T081).
8. **The open-question producer is 032's to write.** 032 T035 names `a_resolved_utopia_fact_writes_one_utopia_decision`
   in this spec's `utopia_panel.rs`, and 032 T038 implements the `utopia` source. `SpecSummary.open_questions`
   is a number today; the `source: utopia` row and its count wait on 032.

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| "What held when Tervin first read <slug>" panel, consent sheet, Resolve, Remember | Specs view inside Board (048 T061) | 4 |
| Utopia row: mode pill, facts, endpoint, base, token variable, registration lines | Settings, Advanced (048 T091), group per Q5 | 6 |
| Utopia sidecar row beside the daemon's | Diagnostics (048 T081) | 6 |
| A Utopia tool row's base and counts | `ThreadPanel` (048 T097) | 7 |

## Open questions

Spec decisions and new ones, each with this plan's default:

- **Q1 (Decision 1)** Tervin is pointed at a built `utopia-server` and never runs `cargo`. Default:
  pointed at a binary. T003.
- **Q2 (Decision 2)** Which names the panel sends. Default: the Key Entities bullets, or the
  frontmatter title of a `.tervin/specs` file. T003.
- **Q3 (Decision 3)** The sidecar outlives the window like the daemon. Default: it does (`setsid`).
  T003.
- **Q4 (new)** Utopia's HEAD carries 112 migrations to `0125`; the spec counts rc9's 99. Which
  build is SC-001 against? Default: whatever binary the owner points Tervin at; the live test reads
  Utopia's own migration log line and asserts no error, not a number. T003.
- **Q5 (new)** Where the Utopia row lives, since 048's Settings has no Integrations section.
  Default: Settings, Advanced, under an "Integrations" group shared with 015's rows. T003.
- **Q6 (new)** The Utopia row, the sidecar row and the panel are design gaps (D:1464-1469,
  D:1407-1412, D:1321). Default: composed from 048's Card, Badge and row pieces and listed in
  048's `seen.md`. T003.

## Project Structure

### Documentation (this feature)

```text
specs/024-utopia/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T002
└── tasks.md
```

### Source Code (repository root)

```text
crates/tervin-app/src/utopia.rs          # NEW: config, launcher, status, bridge, panel calls, all outbound sites
crates/tervin-app/src/{cli,lib,commands,work}.rs   # UTOPIA WordSpec; six commands; TERVIN_THREAD_ID; SpecSummary.created_at
crates/tervin-app/tests/{utopia_sidecar,utopia_bridge,utopia_panel}.rs   # NEW
crates/tervin-app/tests/nothing_leaves_this_machine.rs   # three Sites
ui/src/surfaces/{settings,diagnostics,specs}/, ui/src/components/ThreadPanel.tsx, ui/src/lib/{api,strings}.ts
SECURITY.md, docs/ARCHITECTURE.md, docs/AGENTS.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| A stdio bridge rather than registering the HTTP endpoint on each host | Whether each host's streamable-HTTP client accepts a stateless POST-only server is unverified, and Tervin sees nothing of a direct call | A direct registration would be a claim about three hosts nobody observed |
| Three tasks blocked on other specs | The panel's open questions are 032's, speckit entity names are 001's, the login-shell token read is 009's | A second copy of each would break the one-list rule |
