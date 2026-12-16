## P1 — Wrong results a person relies on

**1. An append erases evidence that the recorded end disagrees with the ledger.**  
`crates/block-engine/src/store.rs:2172–2186,2225–2232` · `crates/block-engine/src/run.rs:794–795`

On an intact three-row ledger, execute `UPDATE runs_head SET run_id = 'other'`. Verification correctly returns `EndMismatch`. Now append an ordinary Run.

- **Expected:** The disagreement survives the append.
- **Actual:** Append compares only `seq` and `hash`, overwrites the head, and verification returns `Intact`.

I reproduced this with the schema-1 fixture in memory. Particularly concerning, calling `tervin_verify_ledger` through MCP itself records a Run after answering (`mcp_server.rs:839–841`). The first check can report the disagreement and erase it for the second check.

Compare all three fields when deciding whether to advance the head.

**2. An already-running schema-2 writer produces a false `EndMismatch`.**  
`crates/block-engine/src/store.rs:317–323,666–671` · `crates/tervin-app/src/mcp_server.rs:718,885–898,970–990`

Start the previous build's `tervin mcp` against a three-row schema-2 workspace. Leave it running. Open the workspace in this build, then make a successful tool call through the old MCP process.

- **Expected:** Either the old write is refused or the resulting four-row ledger verifies intact.
- **Actual:** The old connection remains usable. Its append commits row 4 without moving the newly seeded head from row 3. Verification reports `EndMismatch` despite entirely legitimate activity. Subsequent new-build appends preserve the disagreement.

I reproduced this ordering with two SQLite connections. The version check protects subsequent opens only. A database-level mechanism covering already-open writers is needed.

**3. Successful ACP commands are recorded with a demonstrably false gate.**  
`crates/agent-runtime/src/acp/mod.rs:2862–2908,2958–2964` · `crates/tervin-app/src/ledger.rs:245–250` · `ui/src/lib/strings.ts:456–457`

An ACP agent requests `terminal/create` for `cargo test`. Tervin Rules allows it, Tervin starts it, and it exits successfully.

- **Expected:** The Run records the enforceable allowance, or explicitly says the decision could not be associated.
- **Actual:** `Gate::Ungated` is sealed. The Ledger says “No rule asked about this one, so nothing held it.”

This follows the plan, but the plan's fallback is incorrect. ACP already knows the decision before it creates the Block ID. Carry that evidence forward. Other unmatched calls need an honest unknown state.

**4. A refused Claude command can also be recorded as an execution.**  
`crates/agent-runtime/src/claude/normalize.rs:1231–1238,1492–1521,1658–1669` · `crates/tervin-app/src/state.rs:3622–3629,3685–3691` · `crates/tervin-app/src/agent_blocks.rs:208–225,334`

Feed a Claude Bash `tool_use` for a command Tervin Rules denies, followed by its `tool_result` with `is_error: true` and a permission-denied message.

- **Expected:** One refusal and no claim that the command executed.
- **Actual:** The arbiter records `Refused`. The normalizer also emits `CommandCompleted` with inferred failure, and the new recorder appends a second Run saying the command failed, ungated.

The normalizer emits `CommandStarted` at proposal time. A finished Block from this path is insufficient evidence of execution.

**5. Parallel command results can be sealed against the wrong command.**  
`crates/tervin-app/src/agent_blocks.rs:112–116,201–225,334` · `crates/agent-runtime/src/claude/transcript.rs:405–409,463–480,1063–1079`

Use two Bash calls on one Thread, A and B. Deliver starts A, B, then completion A successful and completion B failed.

- **Expected:** A succeeded and B failed.
- **Actual:** Starting B closes A as unobserved. A's completion closes B as successful. B's actual failure is discarded.

The transcript reader already supports concurrent calls and pairs their results by ID. The Block bridge loses that association. This existing Block defect now produces permanent, incorrect ledger entries.

**6. Resuming an observed Claude session can record the same execution twice.**  
`crates/tervin-app/src/pane_agents.rs:226–239,297–308` · `crates/tervin-app/src/commands.rs:1419–1437` · `crates/tervin-app/src/agent_blocks.rs:119–132,334`

Allow a pane's Claude transcript to record a completed Bash command. Restart Tervin, resume that session, and receive another Stop notification against the same transcript.

- **Expected:** Only newly executed commands produce Runs.
- **Actual:** Adopting the existing Thread sets `prompts = 1`, which selects `TranscriptReader::new` at offset zero. The historical command is replayed with a newly minted Block ID and receives another Run.

This is a duplicate execution record under different Block IDs. The new recording path also reaches observed pane sessions, beyond the managed-session case in the plan.

## P2 — Edge cases and reader errors

| Finding | Concrete input and expected versus actual |
|---|---|
| **MCP assigns a direction to every end disagreement.** `crates/tervin-app/src/mcp_server.rs:613–617` | Change only the head's hash, or delete its row while retaining the ledger. Expected a neutral disagreement. Actual answer starts “Ends short of its record” even when both sequences are equal or no record exists. |
| **Settings misstates a missing head.** `ui/src/lib/seal.ts:58–64` · `ui/src/lib/strings.ts:524–526` | Delete `runs_head`'s row from a populated ledger. Expected an absent-record explanation. Actual tooltip says the record names a different end. The detailed Ledger result handles this correctly. |
| **Usage still describes the old substitution and loses the count.** `ui/src/surfaces/usage/useUsage.ts:148–164` · `ui/src/surfaces/usage/UsageSurface.tsx:143` · `ui/src/lib/strings.ts:2846–2847` | Read one Run with `gate = 'future_gate'`. Expected one unreadable gate. Actual display has five buckets each showing zero of one, plus a statement that unknown gates are counted as Observed. |
| **Runs asserts that an unreadable gate was unenforceable.** `ui/src/surfaces/runs/useRuns.ts:176–177` · `ui/src/design/tervin/Runs.tsx:92` | Hover over a Run with an unknown gate. Expected unknown enforceability. Actual tooltip says “This was not an enforceable gate.” |
| **An unreadable actor is asserted to be someone else.** `ui/src/lib/strings.ts:452` · `ui/src/surfaces/ledger/useLedger.ts:60–61,148–152` | Change a human row's actor kind to `future_human`. Expected unknown identity. Actual tooltip says “It is not you,” contradicting the correctly cautious Not you filter. |
| **The schema bump fails existing repository checks.** `docs/ARCHITECTURE.md:701` · `ui/src/docs.formats.test.ts:36–75` | Run the format consistency tests. Expected schema 3 and a correctly stamped `v3.sqlite3` fixture. The table still declares schema 2 and the fixture directory ends at v2. Both assertions fail by inspection. |

**Additional pre-existing verification gap.** `crates/block-engine/src/run.rs:97–104,112–114` · `crates/block-engine/src/store.rs:3021,3027–3033`

The three unknown-word fixes work, but other stored edits can still verify `Intact`. For example, change a human row's `actor_name` from empty to `someone`, or a null exit code to `2147483648`, retaining the digest. The decoder discards both edits. Equivalent timestamp respellings also remain invisible. These are existing limitations outside the three enum changes.

## Checks that passed

- Fresh, adopted version-zero, schema-1 and schema-2 migration produced the expected recorded ends in my in-memory SQLite checks. All four historical fixtures retained valid chains.
- The immediate append transaction and single-snapshot verification are sound for concurrent writers running this build. I found no same-version race producing a false mismatch.
- Unknown gate, outcome and actor-kind words reach `Unreadable` before seal recomputation. Appending those variants is refused.
- Muse's `userShell` attribution survives normal completion and stale-command closure. The ordinary agent persistence path returns on a failed Block upsert, and repeated completion alone cannot consume the same in-flight Block twice.

The review was read-only. I inspected the three commits separately from the seven newer upstream commits and read all four issues and their comments. I exercised the SQLite behavior in memory without modifying repository fixtures. I did not run the full Rust or React suites.

The recorded-end comparison, mixed-version writers, and agent execution attribution need correction before merge.

**NO-GO**