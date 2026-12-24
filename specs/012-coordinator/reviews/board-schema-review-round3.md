# Spec 012 design review: board-schema, round 3

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-012-review-brief-board-schema-round3.txt` (codex-cli 0.169.0; 91,537 tokens) against efa1f067 on wave-4-012-coordinator. The final answer is recorded below unedited.

```

Reviewed `efa1f067` on `wave-4-012-coordinator`, read-only. **No new findings. Nothing in the amended design blocks part A.** Part B was not reopened.

| Round 2 finding | Round 3 result |
|---|---|
| A.1 — P2, competing subagent authorities | **CLOSED.** `tools` remains the sole authority; `subagent_policy` is inert editor text. “Verbatim” now correctly distinguishes host storage from editor trimming. [plan.md:288](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:288) |
| A.2 — P2, future tool words | **CLOSED in the amended design.** Item 4 places the version check inside every transaction that accesses Roles, covering handles opened before migration. [plan.md:316](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:316) |

**Replaying the two-window sequence:** W1 supports step N and already has the board open. W2 migrates to K>N and saves `/proj`’s Role `r` with `["read","browser"]`. W1’s next `role` or `roles` transaction reads K first and returns `FutureSchema` before decoding `r`. Its next `save_role` or `delete_role` takes the write lock, reads K and refuses without changing the row.

If W1’s read snapshot was established *before* W2 committed, W1 may finish reading the old Role under stamp N. It cannot combine stamp N with W2’s new row.

**No application statement on `roles` is missing.** The existing operational SQL is the upsert, single lookup, listing and delete at [store.rs:2185](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2185), [2240](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2240), [2267](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2267) and [2317](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2317). Item 4 also explicitly covers B1’s planned Role check inside `Store::file`. `tervin-app` uses those Store methods; it has no independent Role SQL. `tasks_using_role` queries only `tasks` ([store.rs:3132](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:3132)). Migration’s Role DDL already runs after its transaction’s version guard ([store.rs:742](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:742)).

**The snapshot and locking claims hold.** I checked the bundled SQLite source: reading `user_version` executes a read-transaction opcode before reading the header value. Within an explicit deferred transaction, that snapshot persists through the Role query. WAL provides snapshot isolation; `synchronous = NORMAL` changes durability across power loss, not transaction isolation or atomicity. [SQLite isolation](https://www.sqlite.org/isolation.html), [synchronous documentation](https://www.sqlite.org/pragma.html#pragma_synchronous).

There is no successful write interleaving that slips past W2’s stamp:

- If W1 obtains the immediate transaction first, W2 cannot migrate until W1 finishes.
- If W2 obtains it first and commits K, W1 subsequently reads K and refuses. A wait exceeding the configured timeout fails without writing.

Migration commits its schema changes and stamp together ([store.rs:724](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:724), [1031](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:1031)). [SQLite transaction documentation](https://www.sqlite.org/lang_transaction.html).

**The check introduces no false refusal among the stated cases.** It rejects only `found > SCHEMA_VERSION` ([store.rs:609](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:609)). The build’s own stamp passes. Fresh and in-memory boards are migrated before being returned. An already-open schema-5 build’s ordinary writes do not lower or raise the stamp, so its concurrent presence does not trigger refusal. A schema-5 build newly opening the upgraded file still refuses, as intended.

**The pre-tools account is correct.** Current `save_role` names neither `tools` in its insert columns nor `tools` in its conflict-update assignments ([store.rs:2185](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2185)). Against the amended schema, an update preserves the existing tool set and a new insert receives the all-six default. The new guard cannot retroactively protect an already-open pre-tools binary; that disclosed limit remains.

Part A is unbuilt, so these are design conclusions, not passing implementation-test claims. T015/T016 specify the implementation and real-file checks. No files changed; no tests run.

**GO for starting code on part A. No further design change is required.**
```
