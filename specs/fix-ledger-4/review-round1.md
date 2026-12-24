# Design and correctness review

**NO-GO for the ledger changes. GO for the approval rendering changes.**

I reviewed `ba3533d8..HEAD`, the plan, [#306](https://github.com/QuintinBotes/tervin/issues/306), [#307](https://github.com/QuintinBotes/tervin/issues/307), [#297](https://github.com/QuintinBotes/tervin/issues/297), and the architecture’s origin section. The working tree is clean.

The request ownership mechanism is sound under ordinary load. The remaining blockers concern how a dispatch is matched to a Block, eviction of live evidence, and actor names that prevent ledger recording.

## P1 findings

### P1.1 — A Block that started before the approved write can claim its origin

**Introduced for approvals by this diff. Pre-existing for immediate allows.**

[commands.rs:4223](crates/tervin-app/src/commands.rs#L4223) · [origin.rs:425–442](crates/tervin-app/src/origin.rs#L425-L442) · [origin.rs:608–623](crates/tervin-app/src/origin.rs#L608-L623)

**Input**

1. A trigger requests `sleep 2`, covered by an approval rule.
2. At time 0, approve it. The origin is stamped and queued.
3. Delay the renderer’s submission. At 100 ms, a person starts `sleep 2` in the same pane and directory.
4. At 200 ms, the runner writes the approved command. The shell queues its input behind the running command.
5. The person’s Block finishes.

**Expected:** The first Block belongs to the person, or is unresolved in a tagged pane. The second belongs to the trigger and carries its approval decision.

**Actual:** Promotion sets `pane_id` and `writing` but preserves the approval timestamp. The first Block satisfies `fits` and consumes the trigger’s origin and approval ID. The actual trigger command loses both.

This is outside the documented residual race. The first command started **before the dispatch was written**.

Stamp the dispatch under the write-order lock immediately before writing, and use that timestamp for eligibility.

### P1.2 — Origin queue order can disagree with PTY write order

**Pre-existing mechanism, newly applicable to approvals and Thread-tagged panes.**

[origin.rs:425–451](crates/tervin-app/src/origin.rs#L425-L451) · [origin.rs:483–508](crates/tervin-app/src/origin.rs#L483-L508) · [origin.rs:544–569](crates/tervin-app/src/origin.rs#L544-L569) · [ctl/ask.rs:503–518](crates/tervin-app/src/ctl/ask.rs#L503-L518)

**Input**

1. Approve trigger A’s `echo ok`, creating gated origin A.
2. Before A submits, external tool B submits the same command to the same pane and directory.
3. A submits before B’s Block finishes.
4. The shell reports B’s Block followed by A’s.

**Expected:** B’s Block claims B’s actor and decision ID. A’s claims A’s.

**Actual:** The queue remains `[A, B]` because promotion mutates A in place. Both origins fit B’s Block, so the oldest-first claim gives B the trigger’s approval and subsequently gives A the external tool’s decision.

There is a second ordering gap. The approved socket delivery in `ctl/ask.rs` publishes and writes without acquiring `origins.in_order()`. Two approved socket submissions can therefore reverse their publication and write order independently.

Move promoted entries into dispatch order under the write lock, reset their timestamps there, and use that lock for approved socket deliveries too.

### P1.3 — A successful write that produces a different command leaves a claimable origin

**Introduced for approved commands and newly exposed in tagged panes. Pre-existing for immediate allows.**

[TerminalPane.tsx:1709–1720](ui/src/components/TerminalPane.tsx#L1709-L1720) · [steprunner.ts:884–894](ui/src/lib/steprunner.ts#L884-L894) · [origin.rs:544–569](crates/tervin-app/src/origin.rs#L544-L569)

**Input**

1. Leave `echo ` typed at an integrated shell prompt without pressing Return.
2. Approve a trigger’s `pwd`, using a rule that requires approval.
3. The runner submits `pwd\r`. The shell runs `echo pwd`.
4. After that Block finishes, the person types `pwd` within five seconds.

**Expected:** The manually entered `pwd` carries no trigger approval.

**Actual:** The first Block fails the command comparison. Its origin survives. The later manual `pwd` claims the trigger’s actor and approval decision.

The runner detects an unexpected Block and stops, but nothing retires the corresponding origin. This case requires neither concurrent writes nor identical type-ahead during the documented residual gap.

Bind dispatches to an observed command boundary and retire a dispatch when its corresponding execution demonstrably differs.

### P1.4 — The 33rd parked request can remove a still-pending approval’s actor and decision

**Introduced by this diff.**

[origin.rs:346–372](crates/tervin-app/src/origin.rs#L346-L372) · [commands.rs:4163–4173](crates/tervin-app/src/commands.rs#L4163-L4173) · [ledger.rs:144–149](crates/tervin-app/src/ledger.rs#L144-L149)

**Input:** Hold 33 trigger requests in the shared rules engine without resolving them. Approve the oldest and submit it into an untagged pane.

**Expected:** The matching approval produces an origin identifying the trigger and its recorded approval.

**Actual:** Parking request 33 removes request 1’s entry. The engine still holds request 1. Its successful resolver receives `None` from `unpark`, returns `origin: null`, and the submitted command is sealed `human` and `ungated`.

The plan explicitly permits eviction, but characterises its consequence as a lost name. In an untagged pane, the fallback supplies a wrong name. The same eviction can occur between successful removal from the engine and `unpark`.

Keep the metadata for the lifetime of the engine’s pending request, or enforce the capacity before accepting additional requests. The existing dispatch queue also needs protection against evicting live writes.

### P1.5 — An actor name containing NUL can make a completed Run disappear

**Introduced for newly claimable tagged-pane dispatches and approved triggers. Pre-existing for ordinary claimed dispatches.**

[origin.rs:346–351](crates/tervin-app/src/origin.rs#L346-L351) · [origin.rs:394–416](crates/tervin-app/src/origin.rs#L394-L416) · [run.rs:561–568](crates/block-engine/src/run.rs#L561-L568) · [store.rs:2263–2267](crates/block-engine/src/store.rs#L2263-L2267)

**Input:** Submit an allowed `echo ok` into a Thread-tagged pane through the JSON control socket with tool name `"build\u0000worker"`.

**Expected:** Refuse the invalid actor name before dispatch, or record the completed command with a representable actor.

**Actual:** The socket accepts the name, `named` preserves the embedded NUL, and the newly permitted claim supplies `Actor::External` with that name. `Run::refused_cause` rejects the actor-name separator. The Block persists but its ledger Run is lost.

The same applies to an approved trigger with an embedded NUL in its name. Trigger validation currently checks for an empty name but does not exclude this separator.

Validate actor names at ingestion and protect the recorder against an unrepresentable name.

## P2 findings

### P2.1 — A refused confirmation ends the runner’s wait while the request remains pending

**Pre-existing.**

[store.ts:8426–8451](ui/src/lib/store.ts#L8426-L8451) · [steprunner.ts:1037–1097](ui/src/lib/steprunner.ts#L1037-L1097) · [steprunner.ts:1146–1149](ui/src/lib/steprunner.ts#L1146-L1149)

**Input:** Start a step requiring Touch ID, cancel the confirmation on the sheet, then approve the same request successfully.

**Expected:** The runner continues waiting after the cancelled confirmation and submits the command with the eventual approval’s origin.

**Actual:** The store publishes `unconfirmed` as `lastApprovalAnswer`. The runner accepts any matching request ID, removes it from `owed`, and finishes `not_decided`. The subsequent approval creates an origin with no runner waiting to submit it.

The Rust parked entry correctly survives the refusal. The UI waiter does not. Banner refusals already avoid publishing a terminal answer.

### P2.2 — The unresolved actor explanation excludes a possible external dispatcher

**Introduced by this diff.**

[strings.ts:452–453](ui/src/lib/strings.ts#L452-L453) · [useRuns.ts:18](ui/src/surfaces/runs/useRuns.ts#L18) · [useLedger.ts:332–335](ui/src/surfaces/ledger/useLedger.ts#L332-L335)

**Input:** In a Thread-tagged pane running a foreground command, have an external tool submit `echo ok` so the shell starts it six seconds later.

**Expected:** The missed origin leaves authorship unknown.

**Actual:** The sealed `unresolved` actor is appropriate, but the Ledger tooltip and Runs reader assert that either the person or the Thread’s agent ran it. Neither did. The Thread navigation tooltip also claims the Run came from the agent session.

Use a neutral explanation such as “Tervin could not determine who ran this command.” Keep the Thread link as navigation to the associated Thread.

## P3 findings

- **Stale architecture contract.** [ARCHITECTURE.md:2592](docs/ARCHITECTURE.md#L2592) still says a Block with a Thread cannot claim an origin. The subsequent section says it can. Several comments in `origin.rs` and `ledger.rs` likewise assume an unclaimed Block always means `Human`.
- **Control socket response shape.** [ctl.rs:1054–1060](crates/tervin-app/src/ctl.rs#L1054-L1060) forwards the entire resolver result. Successful denials and unknown requests now include `origin: null`. I found no repository consumer broken by this additive change, but it extends a public reply unrelated to runner dispatch.
- **Regression coverage.** The new duplicate-resolution test is sequential. Add forced interleavings for resolution, promotion, reversed submission, mismatched Blocks and eviction. Include an approved banner carrying origin `0`, an edited command, and two distinct decisions for identical text. Assert the exact claimed audit IDs.

## What checks out

| Area | Assessment |
|---|---|
| Request publication | `before_held` runs before insertion into the pending set. The publication gap is closed. |
| Resolver ownership | Only a consuming `resolve_held` result unparks. `Unknown`, `Refused` and confirmation refusals leave the entry alone. |
| Audit ID | `Rows::record` returns the inserted row’s actual UUID. Failed recording supplies no decision ID. |
| IPC and banners | The approval origin reaches direct replies, sibling windows, banners, menu-bar decisions and `pty_write`. Nullish handling preserves ID `0`. |
| Managed agents | `record_agent_block` remains separate from pane claiming and preserves runtime attribution and explicit person attribution. |
| Seal | `unresolved` is a distinct canonical kind with an empty name. Reading, hashing and verification agree. Older readers classify the word as unreadable. |
| Actor filters | Ledger excludes unresolved rows from You, Not you and Agents. Neither primary actor reader maps the new kind to a known individual. |
| Approval rendering | The three changed surfaces preserve spaces and line breaks and name invisible characters. The sheet and workflow preview already have complementary handling. |

One distinction worth retaining in the documentation is that a Run stores the resulting `Gate`. The exact audit ID travels through `Claimed` and is consumed during recording. It is not persisted as a separate Run field.

## Verification

- **Passed** — UI typecheck.
- **Passed** — 498 tests across 41 focused Vitest suites.
- **Passed** — `git diff --check ba3533d8..HEAD`.
- **Blocked** — Rust tests. Cargo could not open its build lock in the read-only workspace. Automatic approval review rejected the elevated test execution without providing a further reason. The Rust findings and seal assessment are based on source inspection.

## Final verdict

| Item | Verdict | Reason |
|---|---|---|
| 1 — #306 item 3 | **NO-GO** | Approval origins can be misclaimed, swapped or evicted while still needed. |
| 2 — #307 | **NO-GO** | The unresolved representation is sound, but tagged panes now inherit incorrect positive claims and possible ledger row loss. |
| 3 — #297 | **GO** | The requested rendering changes are correct and the focused UI tests pass. |