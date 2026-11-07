# Utopia built from source on this Mac, 2026-11-03 (controller's own run)

- `cargo build --release --locked -p utopia-server` on the upstream clone (main at cda3747,
  rc9+3), Rust 1.97.1, arm64, macOS 26: **first attempt failed** after compiling 505 crates
  with `dlopen ... libsqlx_macros ... mis-aligned LINKEDIT string pool`, a macOS dyld refusal
  of a stripped proc-macro dylib; the workspace's `[profile.release] strip = true` causes it.
- With `CARGO_PROFILE_RELEASE_STRIP=none` the build **succeeded in 4m12s**; the binary is
  67.6 MB (the rc9 image ships 57.8 MB stripped). So a Tervin build step must override strip
  or strip the final binary with `strip(1)` afterwards.
- **The binary starts on any argv.** There is no `--help`; invoked by mistake from the Tervin
  checkout it connected to the default `postgres://utopia:utopia@localhost:1517/utopia` (the
  owner's running docker database), ran `sqlx migrate` (a no-op: 99 applied, max 110, latest
  2026-10-15; verified afterwards with psql), generated `data/secret.key` in the cwd, built a
  Tantivy index under `data/index/` from the live database's 18,462 chunks, and would have
  failed to bind 1516 (OrbStack holds it). It was killed; `data/` was removed from the
  Tervin tree. **A sidecar launcher must therefore set `UTOPIA_DATABASE_URL`,
  `UTOPIA_DATA_DIR` and `UTOPIA_BIND_ADDR` explicitly on every launch and refuse to start
  with the compiled-in defaults.** Configuration keys are in `crates/utopia-core/src/config.rs`.
- Requirements confirmed in research/utopia-local.md: PostgreSQL 16+ with pgvector >= 0.5.0,
  Tantivy embedded, no Redis or object store, PAT via `POST /api/v1/me/tokens`, KB create via
  `POST /api/v1/workspaces/{id}/kbs`, health at `GET /api/v1/health`.
