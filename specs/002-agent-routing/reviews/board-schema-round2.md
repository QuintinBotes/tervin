# Review: board-schema, round 2

- When: 2026-11-19
- Commit: `bd51fd57` (branch `wave-4-002-routing`)
- Command: `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-19-002-review-brief-board-schema-round2.txt` (codex-cli 0.169.0)
- Brief: `docs/superpowers/plans/2026-11-19-002-review-brief-board-schema-round2.txt`
- Verdict: NO-GO

## Verdict, verbatim

Reviewed `wave-4-002-routing` at `bd51fd57`. I replayed the migration and proposed DDL in SQLite memory. No files changed.

### Round 1 findings

| Finding | Disposition |
|---|---|
| **Q3 — Parallel branch takes the same stamp** | **CLOSED.** This branch spends no stamp. On a compatible stamp-5 board without `routes`, reads return empty and the first successful insert creates the table and both indexes. [A1](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/plan.md:203) |
| **Q4 — Task text in history** | **CLOSED.** The matching keyword, caller-supplied category spelling, and explanation sentence stay out of the row. The retained rule and profile values come from configuration. [N3](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/plan.md:188) · [Route decision](/Users/quintinbotes/Projects/tervin-w4-002/crates/agent-runtime/src/routing.rs:144) |
| **Q5 — Rating changes the board** | **OPEN · P1.** Point the CLI at a valid stamp-4 board and run `tervin route rate missing good`. `Store::open` commits step 5, creates `board_rules` and `routes`, and stamps the file 5 before the rating finds no row. Rolling back the rating transaction leaves those changes committed. With no board file, the command can create one. The CLI rating path needs an open that skips file creation, migration, and persistent journal-mode changes. [A4](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/plan.md:263) · [Store::open](/Users/quintinbotes/Projects/tervin-w4-002/crates/tervin-work/src/store.rs:578) · [Migration commit](/Users/quintinbotes/Projects/tervin-w4-002/crates/tervin-work/src/store.rs:1045) |
| **Q7 — Failed finish obscures the child result** | **CLOSED.** If a child exits `7` and the finish write times out, stderr reports the history failure and the CLI still exits `7`. A failed window insert leaves the started Thread registered. [A4](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/plan.md:260) |
| **Q8a — Row for a failed spawn** | **CLOSED.** The insert follows successful spawn, so a missing executable leaves no launch row. [A4](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/plan.md:263) |
| **Q8b — Task deleted before insert** | **CLOSED.** The subselect yields `NULL` if deletion wins. If insertion wins, `ON DELETE SET NULL` clears the link and preserves the row. [DDL](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/plan.md:222) · [A3](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/plan.md:248) |
| **Q8c — History reads take the writer lock** | **CLOSED.** The deferred transaction reads the stamp, table presence, and rows in one WAL snapshot while another connection holds the writer lock. [A3](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/plan.md:255) · [Store::role](/Users/quintinbotes/Projects/tervin-w4-002/crates/tervin-work/src/store.rs:2273) |

### Migration and the later stamp

The per-write DDL composes with `migrate`. Both take the immediate writer lock. If route creation wins, the migration batch’s identical `IF NOT EXISTS` statements preserve the rows and indexes. If a newer migration wins, `refuse_a_later_stamp` sees the committed newer stamp before the route DDL runs. A fresh open of an already newer file refuses before `configure`. [Migration locking](/Users/quintinbotes/Projects/tervin-w4-002/crates/tervin-work/src/store.rs:726) · [Write guard](/Users/quintinbotes/Projects/tervin-w4-002/crates/tervin-work/src/store.rs:3365) · [Open guard](/Users/quintinbotes/Projects/tervin-w4-002/crates/tervin-work/src/store.rs:578)

**A1’s removal condition needs to be explicit.** The later batch can adopt the identical DDL safely. Removing the fallback requires a stamp that guarantees the batch ran. If a standalone 001 build already wrote stamp 6 without `routes`, an integrated build that also declares 6 and removes the fallback hits the equal-stamp return. Its first history query fails with `no such table: routes`. That rollout would be P1. Keep the fallback until the adoption step has an unspent stamp above every competing stamp that could lack the table. [A1](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/plan.md:208) · [Spent-stamp rule](/Users/quintinbotes/Projects/tervin-w4-002/crates/tervin-work/src/store.rs:44) · [Equal-stamp return](/Users/quintinbotes/Projects/tervin-w4-002/crates/tervin-work/src/store.rs:702)

### Other Part A findings

- **P3 — A2 overstates what the batch installs.** On an existing `roles` table without `tools`, the batch leaves the column absent. Retiring the Role shortcuts still requires a step that adds the column on that shape. [A2](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/plan.md:243) · [Role shortcut](/Users/quintinbotes/Projects/tervin-w4-002/crates/tervin-work/src/store.rs:2204)
- **P3 — The example diagnostic is inaccurate for a failed finish.** After a successful insert and a finish timeout, the route exists. Say that its exit status could not be saved. [A4](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/plan.md:264)

NO-GO
