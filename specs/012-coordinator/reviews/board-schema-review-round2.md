# Spec 012 design review: board-schema, round 2

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-012-review-brief-board-schema-round2.txt` (codex-cli 0.169.0; 115,403 tokens) against 5aee66c7 on wave-4-012-coordinator. The final answer is recorded below unedited.

```

**Part A: NO-GO. Part B: GO.** Reviewed `5aee66c7` on `wave-4-012-coordinator`. No files changed.

| Round 1 finding | Result |
|---|---|
| A.1 — P2, competing subagent authorities | **CLOSED.** `tools` alone decides; legacy policy text remains inert. |
| A.2 — P2, future tool words | **OPEN.** Requiring a schema step protects newly opened connections, but not an older connection already open. |
| B.1 — P2, machine-wide accounting | **CLOSED by narrowing.** The retained contract bounds each cascade, not actions across changes. |
| B.2 — P2, illegal fixture and transaction ownership | **CLOSED.** The fixture is legal; the queue and shared helper stay inside the initiating transaction. |
| B.3 — P2, incompatible shared-table columns | **CLOSED by narrowing.** The tables are separate. |
| B.4 — P3, runner kind boundary | **CLOSED by narrowing.** No launching runner reads this table. |

**Part A’s remaining P2: an already-open older window bypasses the proposed vocabulary boundary.**

The assertion at [plan.md:251](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:251) relies on whole-file refusal. However, that check runs during open/migration at [store.rs:573](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:573), while the application retains its Store at [state.rs:966](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/state.rs:966). Role queries do not check the stamp.

Concrete sequence:

1. W1, a six-word build supporting schema N, opens the board.
2. W2, a later build, takes the next free step K>N, migrates the same board, and saves Role `r` under `/proj` with `tools = ["read","browser"]`.
3. W1 lists `/proj`’s Roles through its existing connection. [store.rs:2286](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2286) queries the row without repeating the version check. The amended reader rejects `browser`, and collection fails the entire listing.

Neither window edits SQLite by hand. I also confirmed, using two connections to one shared in-memory SQLite database, that an existing connection sees the later stamp and row.

Thus the **same-version vocabulary-extension case is removed**, but the claim that an older build necessarily refuses before reading the word does not yet hold.

Numbering each step when it lands is otherwise sufficient **on a cumulative version history**. Other specs taking intervening steps does not require fixed reservations for N or M. Numbers must still remain spent once any runnable build could have written them, as [store.rs:82](/Users/quintinbotes/tervin-w4-012/crates/tervin-work/src/store.rs:82) requires. Correct numbering alone does not invalidate open connections.

The remaining Part A answers are:

- **Unknown-word errors are acceptable for genuinely invalid stored input.** Reporting rather than dropping or reinterpreting the word is sound. The two-window sequence above is why the design cannot yet classify every such encounter as invalid input written by no build.
- **Requiring `read` narrows no existing stored Role or launch.** Schema 5 has no stored tool set, and the migration supplies all six. Existing Role fixtures, including Implementer, inherit that default. The pure coordinator test does exercise all 64 subsets, including sets without `read`; those are synthetic function inputs, not persisted Roles ([coordinator.rs:550](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/coordinator.rs:550)).
- **A read-kind exclusion could be held on Claude’s functioning hook route**, whose read names reach the arbiter. It cannot be promised across every host: ACP’s read route bypasses that arbiter, and Codex asks it about commands ([plan.md:556](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:556)). There was no previously stored no-read Role permission to preserve.
- **No Rust or `ui/src` reader currently uses `subagent_policy` as permission.** Its uses are storage, transport, editor state and tests. The amended authority and editor-note correction close A.1 ([plan.md:243](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:243)). When implementing the verbatim promise, account for the editor’s existing `.trim()` at [useSettings.ts:494](/Users/quintinbotes/Projects/tervin-w4-012/ui/src/surfaces/settings/useSettings.ts:494).

**Part B’s narrowed design meets the round 1 findings.**

The per-cascade count needs no durable cross-window rate history for the retained action. W1 obtains the immediate transaction, performs its initiating move and complete cascade, and commits any trip disablement. W2 then obtains its transaction and sees that committed state. If neither cascade trips, W2 starts a separate count, exactly as disclosed. There is no autonomous continuation between those changes and no launch or external notification requiring rate accounting ([plan.md:310](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:310)).

Termination holds for every allowed rule pair. With R enabled rules, there can be at most 10R successful rule moves in one cascade. Each successful move adds one queue item; refusals and same-status no-ops add none. Stale items stop acting once their Task leaves the recorded status. Every successful edge passes the shared transition helper, so the cascade cannot introduce an edge the table forbids ([plan.md:301](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:301)).

A verdict answers its Pr gate before writing its transition, so its cascade sees the answer within that same transaction ([store.rs:2465](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2465)). Moreover, the narrowed rules neither react to nor enter In review. A pending-verdict refusal therefore cannot arise halfway through a valid cascade through another window’s intervention. The helper must retain that refusal; it grants no verdict authority.

With no rules, draining the queue adds no mutations. `decide_verdict` still commits its verdict, gate answer, Task update and transition together; recovery still commits its claim release and transition together. Preserve the existing ordering of SQL before `before_commit`.

**P3 — implementation check: return the post-cascade Task.** The current return builders fix the initiating target at [store.rs:2079](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2079), [store.rs:2503](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2503) and [store.rs:2570](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2570). The helper refactor should return the final transaction row after draining. This needs no additional architectural mechanism.

The separate `board_rules` table, move-only helper and absence of a launcher callback remove the shared-runner route; no `kind` discriminator is needed ([plan.md:276](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:276)). The trip sentence, composed guard row and US6 accurately distinguish ten completed moves from the blocked eleventh attempt. None retains a per-minute promise.

**Part A — NO-GO.** Before code starts, specify and test a schema boundary that also covers already-open older handles. For example, check the stamp within the same transaction/snapshot as Role reads and writes, refusing newer files before decoding or overwriting their sets. Opaque-word storage need not be restored.

**Part B — GO for starting code.** No further design change blocks it.
```
