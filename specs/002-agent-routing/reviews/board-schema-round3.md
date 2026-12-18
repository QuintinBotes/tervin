# Review: board-schema, round 3 (the last)

- When: 2026-11-19
- Commit: `d86c5226` (branch `wave-4-002-routing`)
- Command: `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-19-002-review-brief-board-schema-round3.txt` (codex-cli 0.169.0)
- Brief: `docs/superpowers/plans/2026-11-19-002-review-brief-board-schema-round3.txt`
- Verdict: NO-GO. Round 3 is the cap: part A is not built, and US4 is deferred with this finding (plan.md, "After round 3").

## Verdict, verbatim

**Q5 — OPEN · P1.** A5 closes the absent-file and stamp-4 cases from round 2. A current-stamp board in rollback-journal mode still breaks the rating safeguard. For example, restore a stamp-5 board from a `VACUUM INTO` backup, which preserves the stamp and produces a rollback-journal database. Run `tervin route rate missing good` before opening the app. `configure` switches the board to WAL and persists that change before the rating transaction finds zero rows and rolls back. Have `open_current` apply the connection settings and leave the journal mode alone. [A5](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/plan.md:274) · [Store::configure](/Users/quintinbotes/Projects/tervin-w4-002/crates/tervin-work/src/store.rs:677)

**A1 removal condition — CLOSED.** The adopting stamp must exceed every stamp a competing build could have written without `routes`. That covers the standalone stamp-6 board from round 2. [A1](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/plan.md:204)

**`open_current` on ordinary WAL boards**

- **App already open or holding a write transaction.** A second connection can read the committed stamp and history. Route writes wait up to the configured five seconds for the writer lock. Once acquired, the transaction rechecks the stamp and refuses if a newer build migrated while it waited. [Store::configure](/Users/quintinbotes/Projects/tervin-w4-002/crates/tervin-work/src/store.rs:677) · [Transaction stamp guard](/Users/quintinbotes/Projects/tervin-w4-002/crates/tervin-work/src/store.rs:3365)
- **WAL board with no `-wal` yet.** Omitting `SQLITE_OPEN_CREATE` protects the main file path. SQLite opens the WAL sidecar with its own create flag, so a board in a writable directory still opens.
- **Stamp 5 from an older build.** The opener accepts it. If `routes` is absent, history reads return empty, the first successful insert creates the table and indexes, and rating a missing row rolls back the DDL. [A1–A3](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/plan.md:204)

**P2 — A5 wrongly refuses a routing preview.** With valid routing configuration and no board file, `tervin route "Implement pagination"` exits `EXIT_FAILED` under the all-verbs rule. The preview needs routing inputs and binary discovery. Reserve the board open for history operations and the best-effort recording in `--run`. [A5](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/plan.md:274) · [User Story 3](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/spec.md:68)

**P3 — A4 still names `Store::open` for `--run`.** Update that callout to `Store::open_current`. The two round-2 wording findings are addressed. [A4](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/plan.md:263)

Reviewed branch head `d86c5226` and the pinned SQLite source. No files changed.

NO-GO
