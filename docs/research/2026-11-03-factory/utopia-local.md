# Can Utopia be built and run locally inside Tervin?

Read-only research, 2026-11-03. Nothing was built, installed or run from either repository.
Evidence is `path:line` in `~/Projects/utopia` (upstream clone, main at
`cda3747`, rc9, 2026-10-11) unless another root is named, or a command and its output.
Web facts carry their URL. Anything not observed is in §8.

**Short answer.** Yes, as a *sidecar process beside a local Postgres*, and that is the only
honest "local" form. Utopia is one axum binary plus Postgres with the `vector` extension; it has
no SQLite, embedded or in-memory mode, and every store call is a `sqlx::PgPool`. An in-process
dependency buys nothing (the database stays external) and costs the egress promise. Docker is
what runs today and keeps working; the Homebrew path is the one that removes the VM.

## 1. Exact runtime requirements

| Need | Fact | Evidence |
|---|---|---|
| Server binary crate | `utopia-server`, bin target `utopia-server`, **42 direct normal deps**, 2 dev | `crates/utopia-server/Cargo.toml:7-9`; `cargo metadata --no-deps --format-version 1` → `utopia-server 0.1.0 targets=[['bin']] normal_deps=42 dev=2` |
| Workspace | 9 crates: core, cli, store, server, ingest, extract, reason, search, llm | `Cargo.toml:3-13` |
| CLI | `utopia` (crate `utopia-cli`, 9 deps): `backup`/`restore`, shells out to `pg_dump`/`pg_restore` on PATH | `crates/utopia-cli/Cargo.toml:7-9`; `src/main.rs:111-112,216-219` |
| Postgres | compose image `pgvector/pgvector:pg16`; comment: any PG16+ image with pgvector | `docker-compose.yml:3-4`; `.env.example:45-46` |
| Running today | `PostgreSQL 16.15 … aarch64-unknown-linux-gnu`, `vector 0.8.6`, 32 knowledge bases, 99 migrations applied | `docker exec -i utopia-db-1 psql -U utopia -d utopia -At -c "select version();" …` |
| pgvector features used | `CREATE EXTENSION IF NOT EXISTS vector` (the only extension); `<=>` ×11; one HNSW index with `vector_cosine_ops` created at runtime per configured dimension. `halfvec` appears only in a comment. **Minimum pgvector: 0.5.0** (HNSW; changelog) | `migrations/0001_core.sql:3`; `crates/utopia-store/src/vector_index.rs:276`; `vector_index.rs:68`; https://raw.githubusercontent.com/pgvector/pgvector/master/CHANGELOG.md (HNSW 0.5.0 2023-08-28, halfvec 0.7.0, latest 0.8.7 2026-10-01) |
| pg_trgm | deliberately not used: needs superuser | `crates/utopia-store/src/resolution.rs:706` |
| Other Postgres features | 37 `CREATE TRIGGER`, `pg_advisory_xact_lock` ×7, `pg_advisory_unlock` ×5, `SKIP LOCKED` ×3, `LISTEN`/`pg_notify` ×1 each, `clock_timestamp()` ×12 — a multi-backend design | `grep -rn -o -E 'SKIP LOCKED\|pg_advisory_…\|LISTEN …' migrations crates/utopia-store/src crates/utopia-server/src` |
| Redis / MinIO / object store | **None required.** `redis` has zero hits; MinIO appears only as an S3-compatible *source* for sync. `UTOPIA_BLOB_BACKEND` is reserved and accepts only `"local"` | `grep -rn -i redis crates Cargo.toml docker-compose.yml` → nothing; `crates/utopia-server/src/object_storage.rs:1,71`; `crates/utopia-server/src/blob.rs:10` |
| Full-text | Tantivy 0.26 + jieba, **embedded**, index at `$UTOPIA_DATA_DIR/index` | `crates/utopia-search/Cargo.toml`; `crates/utopia-server/src/main.rs:139`; `README.md:66` |
| Job queue | a table, no broker | `README.md:66` |
| Ports | app `0.0.0.0:1516` by default (**all interfaces**); the owner's override pins `127.0.0.1:1516`; DB host port `127.0.0.1:1517` → container 5432 | `crates/utopia-core/src/config.rs:52`; `docker-compose.override.yml:10-11`; `docker-compose.yml:24` |
| Pool | `UTOPIA_DB_MAX_CONNECTIONS` default 32, aligned with worker concurrency | `docker-compose.yml:67-70`; `config.rs:37` |
| Migrations | embedded in the binary, run at startup, forward only | `crates/utopia-store/src/db.rs:31` (`sqlx::migrate!("../../migrations")`); 99 files (`ls migrations \| wc -l` → 99) |
| Web UI | served only if `$UTOPIA_WEB_DIST/index.html` exists; API works without it | `crates/utopia-server/src/api/mod.rs:67-68` |
| Build toolchain | Rust 1.85+ (README; no `rust-version` in Cargo.toml), Node 20+, pnpm for the UI; the backend build needs `web/src/docs/` because `docs_corpus.rs` `include_str!`s it | `README.md:88`; `docker/Dockerfile:2-8,19-23` |
| Runtime helpers | `pdftotext` (poppler) spawned as a separate process for scanned PDFs, optional | `crates/utopia-ingest/src/parsers.rs:64`; `docker/Dockerfile:27` |
| Size | stripped release binary 57.8 MB (linux arm64, `lto = "thin"`, `strip = true`); app image 205 MB; `pgvector:pg16` image 459 MB | `docker exec utopia-app-1 ls -la /usr/local/bin/utopia-server` → 57765528; `docker image inspect …` → 204753648 / 459180111; `Cargo.toml:` `[profile.release]` |
| Secrets | `UTOPIA_SECRET_KEY` or `data/secret.key` (generated first start, 64 B); JWT secret auto-generated into `deployment_settings` | `main.rs:123-132,686-697`; `docker-compose.yml:61-63`; `.env.example:7-9` |
| Env vars (app) | `UTOPIA_DATABASE_URL`, `UTOPIA_MIGRATION_URL`, `UTOPIA_BIND_ADDR`, `UTOPIA_JWT_SECRET`, `UTOPIA_SECRET_KEY`, `UTOPIA_WEB_DIST`, `UTOPIA_DATA_DIR`, `UTOPIA_DB_MAX_CONNECTIONS`, `UTOPIA_OPEN_REGISTRATION` (default true), `UTOPIA_COOKIE_SECURE`, `UTOPIA_OIDC_*`, `UTOPIA_BLOB_BACKEND`, `UTOPIA_CHUNK_TOKENS`. A blank value is treated as unset (`blank_is_unset`) | `grep -rn -o -E 'UTOPIA_[A-Z_]+' crates/utopia-core/src crates/utopia-server/src`; `.env.example`; `docker-compose.yml:53-58` |

**No SQLite / embedded / in-memory mode.** `grep -rn -i -E 'sqlite|in-memory|in_memory|embedded'`
over `crates`, `Cargo.toml`, `README.md`, `docs` returns only `embedded_html`/`embedded_model`
columns and the README's BIRD benchmark sentence. `sqlx` is built with `postgres` and `mysql`
(mysql only for the query engine; "the ontology's own database is always postgres",
`Cargo.toml` workspace comment).

**Data on disk.** Everything but three things is in Postgres. `$UTOPIA_DATA_DIR/files/{sha256}`
(raw uploads, `blob.rs:8`), `$UTOPIA_DATA_DIR/index/` (Tantivy), `$UTOPIA_DATA_DIR/secret.key`.
The running instance's `./data` is 43 MB (`du -sh`); the owner's last `pg_dump` is 98 MB
(stint report). Compose says backup = this directory + the database (`docker-compose.yml:71-75`);
the Tantivy index is a cache that can be rebuilt, the blobs and the key cannot.

## 2. Creating a PAT, creating a knowledge base

- **PAT:** `POST /api/v1/me/tokens` (`api/mod.rs:233-236`), session-authenticated (`AuthUser`,
  `token_routes.rs:64-68`). Body: `name`, `scope` `"read"|"write"` (default `read`),
  `kb_ids?` (default: every base the person can reach), `expires_in_days` (default 90, `0` =
  never) — `token_routes.rs:19-36`. The plaintext `utp_pat_…` is shown once (`web/src/docs/mcp.md:16`;
  prefix constant `crates/utopia-store/src/tokens.rs:22`). UI path: Account → Agents & tokens
  (`mcp.md:7`). Revoke: `DELETE /api/v1/me/tokens/{token_id}`. The owner already holds one:
  `~/.config/utopia/token` (72 B, mode 600) plus `session` (`ls -la ~/.config/utopia/`).
- **Knowledge base:** `POST /api/v1/workspaces/{id}/kbs` (`api/mod.rs:140`), `AuthUser`
  (`kbs.rs:74-78`). Body: `name` 1–64 chars, `kind` `"knowledge"|"memory"` (default knowledge),
  `description?`, `visibility?`, `ontology_packs: []` ordered (`kbs.rs:14-25,84-86`).
- **Login:** `POST /api/v1/auth/login` (`api/mod.rs:105`; `utopia-local/utopia.py:241`).
- **Health:** `GET /api/v1/health` (`api/mod.rs:103`, inside the `/api/v1` router).
- **MCP per base:** `POST /api/v1/kbs/{id}/mcp`, Bearer PAT (`api/mod.rs:232`; stint report).
- **Listing bases with a PAT:** the owner's wrapper does it with `docker exec utopia-db-1 psql`
  (`utopia.py:78-89`) because the REST API has no token-authenticated list (stint report).
  Whether `AuthUser` accepts a PAT at all is unverified (§8).

## 3. Web research

**pgvector in Homebrew.** Formula `pgvector` 0.8.7 (bottled, `arm64_golden_gate`), *not
installed* on this Mac; its only dependencies are `postgresql@17` and `postgresql@18`, both
`:build, :test`; `install` loops over exactly those two and installs into `lib/postgresql@XX`,
`share/postgresql@XX` (`brew info --json=v2 pgvector`;
https://raw.githubusercontent.com/Homebrew/homebrew-core/HEAD/Formula/p/pgvector.rb). So a brew
Postgres with pgvector is **17 or 18, not 16**. `postgresql@12…@18` all exist as formulae; none is
installed; `psql`, `pg_ctl`, `postgres` are not on PATH (`which …` → not found). Utopia says PG16+
and runs on 16.15; its migrations on 17/18 are unverified (§8).

**`postgresql_embedded` (theseus-rs).** 0.22.0, 2026-10-21, 5.46 M downloads, MIT/Apache-2.0
(https://crates.io/api/v1/crates/postgresql_embedded). Downloads PostgreSQL at runtime from
`theseus-rs/postgresql-binaries` (or at compile time with the `bundled` feature and embeds the
archive) (README). The binaries: built from source, PG 14–18, eight targets including
`aarch64-apple-darwin`, PostgreSQL License, **no extensions compiled in**
(https://raw.githubusercontent.com/theseus-rs/postgresql-binaries/main/README.md). Extensions come
from the sibling crate `postgresql_extensions` with three repositories: `portal-corp`,
`steampipe`, `tensor-chord` (pgvecto.rs) (its README). The `portal_corp` repository provides one
extension, `"pgvector_compiled"`, "Precompiled OS packages for pgvector" (`repository.rs`). That
is `portalcorp/pgvector_compiled`: latest release **v0.16.105, 2024-10-31**, assets
`pgvector-aarch64-apple-darwin-pg16.{zip,tar.gz}` plus x86_64 linux and windows, **pg16 only**
(`gh release view -R portalcorp/pgvector_compiled`). Two years stale, pinned to one major, and
whether its `.dylib` loads into theseus' own PG 16 build is unverified. So: macOS arm64 is
supported for Postgres; pgvector on top of it is a 2024 third-party artifact.

**`pg-embed`** 1.0.0 (2026-02-24; previous release 2022-12): zonky binaries from Maven, PG 10–18,
macOS arm64 from PG 14; `install_extension(Path)` takes a directory of *caller-supplied*
prebuilt files; "third-party extensions (pgvector, PostGIS, etc.) are not included"
(https://docs.rs/crate/pg-embed/latest).

**`pglite-oxide`** 0.5.1 (MIT AND Apache-2.0 AND PostgreSQL, MSRV 1.92): PostgreSQL 17.5 in
the Rust process, macOS arm64 / Linux x64+arm64 / Windows x64, 38 bundled extensions including
`VECTOR` (version unstated), a `PgliteServer` that SQLx can connect to — but "one `PgliteServer`
exposes one embedded backend", "client pools should use a single connection", "for local
compatibility, not a multi-user Postgres replacement"
(https://docs.rs/crate/pglite-oxide/latest/source/{README,docs/RUNTIME,docs/EXTENSIONS}.md).
Utopia's 32-connection pool, `SKIP LOCKED` workers, advisory locks and `LISTEN` assume several
backends (§1); I did not run it and expect the worker loop to serialize or block. Not a path.

**Rust projects that embed Postgres with pgvector.** The only one found that shipped is the
ElectricSQL "local-first AI with Tauri, Postgres, pgvector, llama" demo (2024-02-05): Postgres
from Maven (zonky), pgvector built against an EnterpriseDB distribution, macOS aarch64 only,
"one of the most challenging parts of the project", "more to do to productionise this demo",
now archived (https://electric.ax/blog/2024/02/05/local-first-ai-with-tauri-postgres-pgvector-llama).
Searches for `postgresql_embedded` + pgvector returned only the pgvector client crates.

## 4. What the fork carries

`gh pr list -R deeplethe/utopia --author QuintinBotes --state all --limit 30`: **20 PRs, 18
merged** between 2026-10-19 and 2026-10-26 (#1304–#1378: GitHub and GitLab repository sources,
Ticket document shared by three trackers, scheduler/intake ordering, model gate resize, stream
repetition guard, reasoning-effort retry, settings probe, OIDC scopes, identity-merge gate), **2
open**: #1392 `issue-1366-reject-followup`, #1393 `tombstone-without-filename`. The fork's main is
0 ahead / 71 behind upstream (stint report). So the fork is a PR-branch carrier, not a product;
building "from source" means building upstream `main`, and the local clone is 23 days behind it.

## 5. Three paths for Tervin

### (a) Docker, as today
- State: `utopia-app-1` (`ghcr.io/deeplethe/utopia:0.1.0-rc9`) and `utopia-db-1`
  (`pgvector/pgvector:pg16`) up 6 days on `127.0.0.1:1516` / `:1517` (`docker ps -a`); Docker
  29.8.2 and OrbStack present (`which docker orb`).
- Tervin's part: resolve `docker` through `tervin_core::binaries` (`Located::Unproven` when the
  login shell cannot be asked, `binaries.rs:87-97`), observe `GET /api/v1/health`, draw
  "Connected" only on a 200 and the `docker compose --profile app up -d` sentence otherwise.
- Cost: a VM and 664 MB of images; base listing still needs `docker exec psql` or a session;
  the install is the owner's, not Tervin's. **Zero build risk.**

### (b) Sidecar built from source + local Postgres — the recommendation
- Build: `cargo build --release -p utopia-server` on Rust 1.98.1 (`rustc --version`), with
  `web/src/docs/` present (Dockerfile:19-23). Web UI: `cd web && pnpm install && pnpm build`,
  then `UTOPIA_WEB_DIST=web/dist`; without it the API runs but Administration → Models and
  Account → tokens have no page, so ship the dist. Nothing is built in this clone yet
  (`target/` and `web/dist` absent). Build time: unmeasured (no builds run).
- Postgres: **Homebrew `postgresql@17` + `pgvector`** (both bottled for arm64, §3). Tervin does
  not install them; it resolves `postgres`/`pg_ctl` via `binaries::search_dirs` and names the
  absent one: "postgresql@17 not found — `brew install postgresql@17 pgvector`". The embedded
  alternative (`postgresql_embedded` + portalcorp pg16 asset) exists but rests on a 2024
  artifact with an unverified ABI; brew is the one a user can also fix with `brew`.
- Process: Tervin supervises `utopia-server` the way it supervises its daemon, with
  `UTOPIA_BIND_ADDR=127.0.0.1:<port>` (the default binds all interfaces, `config.rs:52`),
  `UTOPIA_DATA_DIR` under Tervin's data dir, `UTOPIA_DATABASE_URL=postgres://…@127.0.0.1:5432/utopia`,
  `UTOPIA_OPEN_REGISTRATION=false` once the first user exists. Tauri `externalBin` is not used
  anywhere today (`grep externalBin crates/tervin-app` → nothing); the daemon pattern is.
- Data move, once: `pg_dump` from the container → `pg_restore` into the brew cluster (16 → 17
  is supported by pg_dump; `CREATE EXTENSION vector` is in the dump), and copy `./data` (43 MB:
  `files/`, `index/`, `secret.key`) **together** — the key seals credentials in the database
  (`crates/utopia-core/src/secrets.rs:6`; `.env.example:8`).
- Honesty: the sidecar is a separate process, so Tervin's `nothing_leaves_this_machine.rs`
  promise still holds for Tervin's process — and must not be extended to Utopia. Utopia reaches
  whatever model endpoints and sync sources its own Administration page configures
  (`ingest_sources.rs`, `github_issues.rs`, `notion.rs`, `rss_full_content.rs`,
  `object_storage.rs`, `http_fetch.rs`). The Settings row says that, in those words.
- Costs: one supervisor module + one Settings section in Tervin; a build step outside
  `pnpm app:build`; **PG 17 compatibility to prove by running the 99 migrations** (§8); the
  owner's `docsync` LaunchAgent and `utopia.py` keep working if `UTOPIA_URL` stays
  `127.0.0.1:1516`, but `utopia.py:78-89`'s `docker exec psql` base listing breaks and needs
  `psql` against the brew socket instead.

### (c) In-process dependency on utopia crates — not recommended
- What it pulls: 42 direct deps for the server crate; the lockfile has 558 unique crate names,
  **266 not in Tervin's** (union 797 vs Tervin's 531; `python3 -I` over both `Cargo.lock`s).
  Among them sqlx 0.8 with `postgres`+`mysql`+rustls, axum 0.8, tower-http, `rig-core`/`rig-agent`
  0.42, `object_store` with aws+azure+gcp, tantivy 0.26 + jieba, `tiktoken-rs` (embedded cl100k
  table), pdf-extract/lopdf, calamine, zip, oxrdf*, reqwest 0.13, jsonwebtoken, argon2, aes-gcm
  (`cargo metadata`, `Cargo.toml` workspace deps). MSRV rises from Tervin's 1.82
  (`tervin/Cargo.toml:20`) to Utopia's claimed 1.85+.
- What it does not buy: the database. `utopia-store` is `PgPool` end to end (`db.rs:31`,
  pgvector column types); in-process moves the HTTP server into Tervin and leaves Postgres
  outside, so the "local" question is unchanged.
- License: Tervin is MIT (`tervin/LICENSE:1`); Utopia is Apache-2.0 (`Cargo.toml:17`,
  `LICENSE`). Apache §4 (`LICENSE:89-111`): ship a copy of the Apache license with the
  distribution, keep every copyright/attribution notice in source, mark modified files; there is
  **no NOTICE file** in Utopia (`ls NOTICE*` → none) so §4(d) does not apply. Compatible, but the
  `.app` needs a third-party notices file it does not have today (unverified, §8), and the Apache
  patent clause attaches to the Utopia parts.
- The gate: `docs/EXTENSIBILITY.md:30-31` ("a new agent is not a plugin — it is a process on the
  far side of a protocol, which is exactly why the gate can stand between them") and `:46-49`
  ("what must stay first-party is not capability — it is *the process and the pixels*…
  A plugin API is the request to come inside"). A library is not a plugin in that document's
  sense: it is chosen at build time, not loaded at run time. **What the gate cannot see is
  egress inside the dependency.** `SECURITY.md:114-118`: `nothing_leaves_this_machine.rs`
  "enumerates every outbound construct in `crates/*/src`" — Tervin's own source. Utopia's
  scheduler would make outbound HTTP from inside Tervin's process on a timer, in code the test
  never reads, so "nothing leaves your machine that you did not attach" (`SECURITY.md:109`) would
  be false in fact and the test could not say so. That is docs/research/2026-11-03-factory/goal.md item 6 failing, and fixing it means
  forking Utopia's sync and model layers behind Tervin's audit — a fork, not a dependency.

## 6. Recommendation

1. **Keep (a) running and make Tervin observe it now**: `docker` resolved through `binaries`,
   `GET /api/v1/health` as the only source of "Connected", the PAT read from the keychain or
   `~/.config/utopia/token` only after the owner points at it, every Utopia answer attributed
   ("recorded, awaiting confirmation" for `remember`, no scores Utopia did not return — stint
   report).
2. **Build (b) as the local form**: `utopia-server` from upstream `main` + brew `postgresql@17`
   + `pgvector`, supervised like the daemon, nothing installed by Tervin, the four binaries each
   with a `Located` answer. First experiment for the controller (not this researcher):
   `cargo build --release -p utopia-server` and the 99 migrations against a brew PG 17 cluster;
   if a migration fails on 17, (b) waits and (a) stays.
3. **Do not do (c)**, and do not reach for pglite-oxide or `postgresql_embedded` for Utopia:
   one backend against a multi-backend design, and a pg16-only 2024 pgvector artifact.
4. **MCP wiring is stdio-only in Tervin**: `crates/agent-runtime/src/mcp.rs` carries `command`
   (`:32`) and no URL, so the per-base HTTP endpoint reaches ACP agents only through a stdio
   bridge (`utopia.py mcp`) or a new transport; Claude Code and Codex register it themselves
   (`mcp.rs` header: Tervin does not forward servers). Say that in the spec rather than drawing
   the HTTP endpoint as reachable.
5. One upstream PR worth sending (the fork already carries 18): a PAT-scoped
   `GET /api/v1/kbs` so Tervin can list bases without `docker exec psql` or a browser session.

## 7. Honest costs, side by side

| | (a) Docker | (b) sidecar + brew PG | (c) in-process |
|---|---|---|---|
| Build | none | cargo release (~58 MB bin) + pnpm web build, time unmeasured | +266 crates in Tervin's build, MSRV 1.82 → 1.85+ |
| Runtime deps | Docker/OrbStack VM, 664 MB images | brew postgresql@17 + pgvector 0.8.7, poppler optional | still an external Postgres + pgvector |
| Who installs | owner | owner (`brew`); Tervin only names what is missing | n/a |
| Ports | 1516, 1517 loopback (override) | Tervin-chosen loopback port; default is `0.0.0.0` and must be overridden | in-process HTTP still needed for the web UI |
| Data | docker volume + `./data` | brew cluster + Tervin data dir (`files/`, `index/`, `secret.key`) | same as (b) |
| Egress promise | Utopia's own, separate process | same | broken: egress inside Tervin's process, unseen by `nothing_leaves_this_machine.rs` |
| License work | none | none (process boundary) | Apache text + notices in the `.app` |
| Risk | Docker not running → observed, not claimed | PG 17 untested; build untested | gate and honesty rule |

## 8. Not verified

- Whether Utopia's 99 migrations and queries run on PostgreSQL 17 or 18 (the only brew pgvector
  targets). Upstream pins pg16 and says "PG16+".
- Whether `cargo build --release -p utopia-server` succeeds on this Mac with Rust 1.98.1, and how
  long it takes. No builds were run.
- Whether `AuthUser` accepts a PAT (so whether a PAT can create a base or list bases).
- Which pgvector version is inside `portalcorp/pgvector_compiled` v0.16.105 and whether it loads
  into theseus' PG 16 binaries.
- pglite-oxide against Utopia's worker loop (reasoned from its single-backend statement, not run).
- Whether Tervin ships a third-party notices file today.
- Codex's and Muse's HTTP MCP support; the running instance's model endpoints (both from the
  stint report, unchanged).
- The pgvector changelog's minimum PostgreSQL for 0.8.7 is inferred (13+), not stated.
