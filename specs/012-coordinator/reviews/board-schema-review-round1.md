# Spec 012 design review: board-schema, round 1

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-012-review-brief-board-schema.txt` (codex-cli 0.169.0; 88,795 tokens) against 20a01240 on wave-4-012-coordinator. The final answer is recorded below unedited.

```

Both parts are **NO-GO as written**. No files changed. These are design findings; the proposed implementation does not exist yet.

**Part A — Role tools**

1. **P2 — Subagents have two conflicting authorities.**  
   Concrete row: `tools = ["read","shell"]`, `subagent_policy = "allowed"`. The existing intersection excludes subagents, while interpreting the policy independently could permit them. Conversely, all six tools plus `"none"` permits subagents through the intersection but denies them under US3.2. The design does not establish one answer. See [spec.md:51](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/spec.md:51), [spec.md:56](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/spec.md:56), and [coordinator.rs:258](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/coordinator.rs:258).

   Make `tools` the sole authority. The first row must deny subagents. Retain `subagent_policy` verbatim as legacy text, but remove its independent enforcement. The editor can derive “none/allowed” from the tool switch without maintaining another permission value. Update US3.2 and US3.3 accordingly: unfamiliar policy text cannot justify saying “nothing about subagents is enforced” when `tools` excludes them.

   This also preserves the migration promise: enforcing a previously inert `"none"` would narrow launches despite assigning all six tools.

2. **P2 — `BTreeSet<ToolKind>` cannot preserve future tool words.**  
   Concrete input: a file stamped **N**, containing `tools = ["read","browser"]`, written by a later build that extended the vocabulary without changing the schema. Deserializing this into the proposed enum set rejects `"browser"`; filtering unknown words instead silently changes the saved set to `["read"]`. Following the existing reader pattern, a conversion error can fail the entire Role listing. See [plan.md:164](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:164), [work.rs:220](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-core/src/work.rs:220), and [store.rs:2290](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2290).

   **Keep unknown words opaque.** Persist a lossless representation, with a separate projection to known `ToolKind`s for the coordinator. Show `browser` in the editor with “Unknown to this build; preserved,” retain it on unrelated saves, and require an explicit choice to remove it. The preview must disclose that this build cannot interpret it; it must not translate it into another kind’s permission. Rust validation should reject newly invented words while accepting unchanged opaque words already stored.

   A genuinely higher schema version remains subject to the existing whole-file refusal at [store.rs:606](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:606).

The remaining choices are sound:

- **Use JSON array text.** One complete JSON value in the existing upsert is atomic. Six integer columns can also be atomic in one statement, so JSON alone does not solve partial writes or stale editors. JSON does, however, accommodate opaque future words without adding columns. Six columns make each vocabulary extension another schema change. Preserve the existing in-place upsert at [store.rs:2204](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2204).
- **All six is the correct migration default.** A schema-5 Role receives the complete set through `ADD COLUMN … DEFAULT`; an already-present column remains untouched. The repeated schema-5 table, shaped addition, matching batch, version bump and documentation changes fit the migration mechanism at [store.rs:747](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:747).
- A concrete existing repository fixture is **Implementer**, whose instructions are “Write the code and the tests.” Removing `edit` would change its launches; its inherited `"none"` is currently inert. See [store.rs:4525](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:4525). Neither a Role’s name nor its glyph establishes an existing restriction.

**Part B — Automations**

1. **P2 — Process-local counts cannot enforce the machine-wide limit.**  
   Concrete input: enabled rule `r`, project `/proj`, `when_status = "ready"`, action `{"notify":"Ready"}`. Within twenty seconds, windows W1 and W2 alternately handle five distinct qualifying transitions each. W1 then handles an eleventh transition. Their local counts are six and five; neither trips, although the shared rule has acted eleven times. The proposed persistent fields contain only trip results, not the rolling history. See [plan.md:170](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:170) and [spec.md:77](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/spec.md:77).

   Require shared durable accounting, preferably `automation_fires` rows indexed by rule and time. Under one **immediate transaction**, reread `enabled`, count the preceding sixty seconds, and either reserve the action or disable the rule. Account for all four action types; transition rows alone omit notifications and Role changes.

   **Block the eleventh attempted action.** Commit the disablement, timestamp, count and explanation without performing that action. Define `tripped_count = 11` as attempted firings; the displayed wording must not imply eleven completed actions. Database mutations and their accounting belong in the same transaction; external notifications need a committed delivery record.

2. **P2 — The specified loop test stops on an illegal transition before reaching the guard.**  
   Concrete input: a Task enters `ready_for_agent`; its matching rule attempts to move it to `backlog`. `ready_for_agent → backlog` is absent from the transition table, so `move_task` returns `IllegalTransition` before writing anything. The proposed two-rule test therefore cannot demonstrate a trip. See [spec.md:79](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/spec.md:79), [status.rs:154](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/status.rs:154), and [store.rs:2048](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2048).

   Use **`ready ↔ ready_for_agent`**, which is legal in both directions. For that cycle, no existing transition restriction stops it earlier, and an additional earlier cycle breaker is not required by the stated ten-action contract.

   Explicitly specify that rule-generated moves fire other board rules. Process the cascade through transaction-scoped helpers inside the initiating immediate transaction, including fire accounting and trip updates. Calling the public `move_task` recursively would try to reacquire its connection lock and start another transaction ([store.rs:2024](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2024)). With ten successful actions from each rule, the first rule’s eleventh attempt is blocked.

3. **P2 — The shared table’s required fields conflict with 030’s planned extension.**  
   Concrete input: a schema-M file containing one valid `kind = "board"` row. Spec 030 specifies adding `config_json TEXT NOT NULL` without a default. Adding that column to the populated table fails with `Cannot add a NOT NULL column with default value NULL`—also verified using SQLite in memory. Meanwhile, 012 requires board-specific `when_status` and `action` for every future routine row. See [board-schema brief:81](/Users/quintinbotes/Projects/tervin-w4-012/docs/superpowers/plans/2026-11-17-012-review-brief-board-schema.txt:81) and [030 data-model.md:37](/Users/quintinbotes/Projects/tervin-w4-012/specs/030-steer-routines-remote/data-model.md:37).

   Agree on kind-specific payload requirements now. For one table, make board-only fields nullable for routine rows, and let 030 add nullable `config_json`, required by Rust only for its kinds. Existing board rows then need no fabricated routine configuration. Reconcile 030’s claimed `kind` CHECK with 012’s actual proposal as well.

4. **P3 — `kind` needs an explicit execution boundary.**  
   Sharing one table is reasonable, but merely storing `kind` does not isolate runners. Neither the protected plan nor 030’s runner description supplies the required selection contract. See [plan.md:172](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:172) and [030 spec.md:142](/Users/quintinbotes/Projects/tervin-w4-012/specs/030-steer-routines-remote/spec.md:142).

   Require 030’s runner to select with:

   ```sql
   WHERE project_root = ?1
     AND enabled = 1
     AND kind IN ('schedule', 'event')
   ```

   Its fire-by-id path must enforce the same kind restriction. The board evaluator selects only `kind = 'board'`. Unknown kinds never execute. Add a mixed-table test proving that an enabled board row cannot reach 030’s launch path; scanning only the board evaluator for forbidden function names cannot establish that.

The actor proposal is compatible. `("automation", "r")` becomes `Unknown` with both values preserved at [model.rs:293](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/model.rs:293). **No current UI surface reads Task transitions**, so I found no surface that would redraw that unknown actor as a person; [useBoard.ts:16](/Users/quintinbotes/Projects/tervin-w4-012/ui/src/surfaces/board/useBoard.ts:16) explicitly records this absence. A schema-5 build reopening schema M would refuse the file first.

Creating the new tables in the batch with a version bump needs no upgrade entry. A later 030 step altering `automations` must also create its prerequisite table before altering it, because upgrades run before the batch.

**Part A: NO-GO.** Make `tools` the single subagent authority, revise the conflicting policy requirements, and specify lossless unknown-word storage, editing and save behavior. Keep the proposed migration and all-six default.

**Part B: NO-GO.** Add durable transactional fire accounting; define blocking of attempt eleven and cascade transaction ownership; replace the illegal loop fixture; reconcile kind-specific columns with 030; and require explicit kind allowlists on every runner entry point.
```
