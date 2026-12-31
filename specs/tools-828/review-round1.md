# Review of the built diff, round 1

Independent, read-only, Codex `gpt-6.3-astra` at high effort. The one review this work gets. What
was done about each finding, then the verdict as it was given.

| | What was done |
|---|---|
| 1 | Fixed. ACP's duration is taken at the exit, before the drain, and the end a reading is held against is the earlier of the two Tervin has. `a_runs_session_log_is_drawn_only_while_the_session_seen_during_it_is_the_open_one`, `output_still_held_open_after_the_exit_yields_no_count`. |
| 2 | Fixed. `cb` is asked for each command and `phases`' cache is not used. |
| 3 | Fixed. Four readings at once, two seconds each, and a thread that cannot start is no reading. `a_burst_of_commands_starts_four_readings_and_an_old_command_is_forgotten`. |
| 4 | Fixed by a bound of 256 commands remembered and not by a cancel on close. Same test. |
| 5 | Gone with 2: the cache is as it was before this work. |
| 6 | Fixed. `a_session_with_no_id_is_claimed_for_no_run` (INACTIVE), `a_log_that_cannot_be_read_is_an_error_and_never_an_empty_one`. |
| 7 | Fixed. The sentence is in the past tense and calls the entries what circuit-breaker gave. It has no time of reading. |
| 8 | Partly. The test checks that nothing was decided, and an Unknot newer than 0.5.1 cannot be skipped. The change calls itself 0.5.1 too, so a 0.5.1 that lost it is still skipped. |
| 9 | Fixed, though it was there before. `a_command_tervin_waited_on_is_marked_observed_and_names_its_block`. |
| 10 | Fixed. |
| 11 | Fixed. |
| 12 | Written down at `keep_breaker_session`. No claim is made on that route until the app has opened the database once. |

## The verdict

Reviewed `38bd217b6` against `157051a44` using `git diff HEAD~1`. The approval changes preserve the decision paths I traced. The circuit-breaker integration has correctness and resource-lifetime problems that should block merging.

## P1

### 1. A session opened after the command exits can be attributed to its Run

**Introduced** — `crates/tervin-app/src/circuit_breaker.rs:538–567`, `crates/tervin-app/src/agent_blocks.rs:260`.

- An ACP terminal command exits while a descendant retains its output pipe.
- The ACP waiter observes the exit, then spends up to two seconds draining the pipe (`crates/agent-runtime/src/acp/mod.rs:3681–3707`).
- Meanwhile, session A ends, session B opens, and a delayed circuit-breaker reader returns B.
- The completion event is timestamped after the drain. `session_during` accepts B, and History displays its log.

B was never open while the command ran. The completion timestamp behavior predates this change. Using it as proof of session overlap is new.

**Required:** Capture the actual observed exit time before draining output, and use that time for the attribution check. Where the execution interval is unknown, omit the association.

### 2. A cached session can be mistaken for an observation during a Run

**Introduced** — `crates/tervin-app/src/circuit_breaker.rs:479–493,539–553`.

A phase poll caches session A. Replace its state file with session B of the same length and modification time. Run a command entirely under B, then restore A before opening History.

The command reader reuses A without asking `cb`, timestamps the cached answer as newly observed, and stores A. The fresh History lookup also returns A, so the incorrect association passes both checks.

The cache also omits the resolved session-file path, and the metadata is sampled only before `cb` runs.

**Required:** Do not treat the phase cache's size/time match as sufficient evidence of session identity. Obtain a fresh identity during execution, or establish a stronger invariant that detects replacement and changes during the read.

### 3. Command readers can accumulate without bound and exhaust the process

**Introduced** — `crates/tervin-app/src/circuit_breaker.rs:536–548`.

Every eligible Block starts an OS thread. Readers finding a session then queue behind one global mutex held across `cb status`, including its potentially 15-second wait.

A burst of short commands while one status read stalls creates a growing collection of waiting threads. Completing their Blocks removes their `DURING` entries but does not cancel their queued work. `std::thread::spawn` can panic on resource exhaustion, and the release profile aborts on panic.

**Required:** Bound outstanding work, coalesce reads where appropriate, discard obsolete jobs, and handle failure to schedule an observation without panicking.

## P2

### 4. Closing a pane leaks its session reading

**Introduced** — `crates/tervin-app/src/circuit_breaker.rs:506,553–567`, `crates/tervin-app/src/commands.rs:2559–2563`.

Start a long command under an open session, let its reading complete, then close the pane. `pty_close` discards the builder explicitly without producing a completion event. Nothing removes that Block from `DURING`.

Repeated closes accumulate entries for the lifetime of the app.

**Required:** Cancel readings when their Blocks are discarded, including pane closure and other teardown paths.

### 5. The shared cache has no independent bound and loses concurrent updates

**Introduced interaction with pre-existing behavior** — `crates/tervin-app/src/circuit_breaker.rs:546,613–617,646`.

- With no phase polling, commands in successively different directories under one session grow `READ` indefinitely.
- A phase poll takes the entire cache, performs its reads, and replaces the cache. A concurrent command's newly inserted reading can disappear in that replacement.

This also defeats the claimed single-reader behavior because phase polling does not acquire `READING`.

**Required:** Bound the cache independently of UI polling and coordinate updates per directory without holding the cache lock across subprocess execution.

### 6. The current status does not establish that the session is open or that its log is readable

**Introduced** — `crates/tervin-app/src/circuit_breaker.rs:597–604`, `ui/src/surfaces/runs/useRunBreaker.ts:27–31`.

For a stored session `s-1`:

- `{"id":"s-1","state":"INACTIVE","log":[]}` produces a section claiming the session is still open.
- A matching status with a missing or malformed `log` becomes an assertion that the log is empty.
- A matching status containing `"log":[null]` reaches `entry.event` and throws during rendering.

**Required:** Validate the active state and log shape before returning an affirmative result. Distinguish unreadable data from an observed empty array.

### 7. History makes a continuing claim from a single reading

**Introduced** — `ui/src/lib/strings.ts:7512–7514`, `ui/src/surfaces/runs/useRunBreaker.ts:21–24`, `docs/AGENTS.md:315–318`.

Open a matching Run, then end its session elsewhere. The hook performs no further read while that selection remains unchanged. The window continues saying the session “is still open.”

The statement about the whole session also risks suggesting completeness. The circuit-breaker implementation inspected retains at most 500 entries.

**Required:** Describe the observation in the past tense, ideally with its reading time. Describe the entries as the log returned by circuit-breaker.

### 8. The Unknot test silently passes the regression it should detect

**Introduced** — `crates/tervin-app/tests/unknot_reach.rs:327–336`.

Take a marker-aware Unknot and remove its handling of `TERVIN_AGENT`. The PTY invocation now reaches rationale validation, returns exit 1 and `UK_SCHEMA_INVALID`, and the test returns successfully as though an older installation were present.

The test can fail on other unexpected answers, but this particular regression is indistinguishable from its skip condition.

**Required:** Establish marker support independently of the behavior being tested, or run the assertion against a pinned marker-aware build. Retain the deliberately invalid rationale and check that no decision was recorded.

### 9. ACP commands can be associated with the wrong directory's session

**Already present in the event data, newly relied upon by this change** — `crates/agent-runtime/src/acp/mod.rs:3408–3418,3514,3537`, `crates/agent-runtime/src/acp/normalize.rs:127–130`, `crates/tervin-app/src/agent_blocks.rs:464`.

Launch an ACP Thread in a repository with session A. Have it create a terminal in a subdirectory with its own session B.

The process starts in the requested subdirectory, but its start event receives the normalizer's Thread directory. The Block, Run and circuit-breaker lookup consequently name A.

**Required:** Carry the actual terminal working directory into its command events before using that directory for session attribution.

### 10. The new scan expression conflicts with CI's Clippy policy

**Introduced** — `crates/tervin-app/src/commands.rs:5698–5701`.

The expression uses `.and_then(|guard| Some(guard.check(...)))`. I reproduced `clippy::bind_instead_of_map` with the changed expression in an isolated Clippy 1.97.1 check. CI treats warnings as errors at `.github/workflows/ci.yml:89`.

**Required:** Use `.map(...)` and return `guard.check(...)` directly. I did not run workspace Clippy.

## P3

### 11. The Unknot documentation promises too much

**Introduced** — `docs/AGENTS.md:1895–1901`, `CHANGELOG.md:22`.

Unsetting `TERVIN_AGENT` does not establish that acceptance will succeed. Other agent markers, terminal detection, finding validity and rationale validation still matter. The changelog also equates every release newer than 0.5.1 with possessing a change that the plan says is unreleased.

**Required:** Tie the claim to builds containing Unknot PR 658 and describe unsetting the marker as removing that particular signal.

### 12. The non-migrating database opener can lack the new table

**Introduced** — `crates/block-engine/src/store.rs:207–230,3344–3351`, `crates/tervin-app/src/state.rs:1629–1632`.

A schema-4 database created by the previous build is accepted by `open_current` without running the creation batch. A headless launch using that connection cannot persist a session association until the ordinary application has opened the database.

**Required:** Account explicitly for the missing optional table on this route, or document the prerequisite. This does not require changing the ledger seal.

## Checks without additional findings

- **Publish-guard:** Deny precedence, unreadable-answer handling, timeout handling and refusal authority remain equivalent in all four callers. The notice is assigned before the pending request is cloned.
- **Person's own command:** `evaluate` and the new `evaluate_waiting` invocation use the same policy, classifier and pending insertion. The person branch skips origin parking and returns no origin.
- **Ledger and schema:** The additive table belongs outside the seal. I exercised both revisions' SQL creation batches in memory against a fresh database, the previous schema and the existing schema-4 fixture. The fixture's three ledger rows and recorded head remained unchanged. The previous creation batch tolerated the added table.
- **IPC:** The Run ID is a bound SQL parameter. The command obtains its directory from the stored Run and invokes fixed `cb status --json` arguments. It can query associated historical Runs outside the currently open project. The response includes the raw log entries, including fields the UI omits. I found no direct caller-supplied path or verb.
- **Replay and locking:** An already-persisted replayed call does not acquire another Run through the reviewed path. The PTY caller does not acquire the long-held `READING` mutex. The resource problem is the unbounded population of workers behind it.
- **Unknot safety:** I inspected the local 0.3.3, 0.4.0 and 0.5.1 implementations. They reject the one-character rationale before recording a decision. I could not verify the marker-aware PR 658 implementation locally.

`git diff --check` and read-only Rust formatting checks passed. I made no repository changes and did not run the workspace test suites, real PTY acceptance test, or desktop application.

**NO-GO**
