# Spec 022 review, round 1: the built diff

Run on 2026-12-22 with `codex exec`, read-only (codex-cli 0.179.0, `gpt-6.3-astra`, effort high; 164,308
tokens) against `67b3f657` on `feat-breaker-022`. The one review. What was done with each finding comes first;
the answer follows unedited.

| # | Finding | Done |
|---|---|---|
| 1 | P1 ACP writes escape FR-007 | Fixed: the rule no longer reads the kind. `an_acp_agents_write_to_the_session_waits_for_a_person_whatever_a_rule_allows` |
| 2 | P1 PowerShell hides `cb end` | Fixed: asked as a change and as its line. `a_persons_verb_is_refused_in_powershell_too_and_in_a_phase_that_permits_edits` |
| 3 | P1 the session walk is outside the bound | Fixed: inside it, off the caller's thread. No test: a share that stops answering cannot be made here |
| 4 | P1 a late permit is accepted | Fixed: one 2 s bound over all of it. `a_cb_that_does_not_answer_within_the_bound_denies_and_says_so` |
| 5 | P1 the launch directory is unknown at first | Fixed: `AppState::started_in`. `a_thread_still_being_launched_is_known_by_where_it_starts` |
| 6 | P1 an automatic allow waits on the recorder without a deadline | **Stands. Pre-existing**, in the audit's own path; reported on issue #117 |
| 7 | P2 a person's command is the agent's evidence | Fixed: the Block's Ledger Run must be an agent's. `a_record_is_the_agents_word_unless_a_block_with_its_command_and_exit_sits_in_its_phase` |
| 8 | P2 a nested checkout's Block counts | Fixed, held by the same test |
| 9 | P2 "verified" survives a changed tree | Fixed for every change Review makes or reads: the session is read again with the diff, and the header says when. `a_tree_review_reads_again_is_asked_about_again` |
| 10 | P2 a failed status is called a refusal of everything | Fixed: the sentence says only that it could not be read. `a_session_that_cannot_be_read_says_why_and_offers_no_verb` |
| 11 | P2 an isolated Thread shows the wrong phase | Fixed: phases and Review's copies use the directory the Thread was started in. `a_press_about_a_copy_reaches_the_session_its_agent_was_started_in` holds Review's half; the phase command's list of directories has no test |
| 12 | P2 a clean copy's session cannot be reached | Fixed: offered by name in Review. `a_session_in_a_copy_with_no_change_set_can_be_shown_and_told` |
| 13 | P2 a verb can reach another project | Fixed: the project drawn is sent and compared. `a_press_drawn_for_a_project_that_is_no_longer_open_tells_nothing` |
| 14 | P2 a quit can lose the row | Fixed up to the 5 s a quit waits; a `cb` running longer leaves none. `a_quit_waits_for_the_row_of_a_verb_that_started` |

I found **6 P1 and 8 P2 issues** in the reviewed paths. One P1 predates this change. The others arise from the new integration.

This was a read-only review of `git diff origin/v3-p4-models...HEAD`. I traced the production callers and read the tests. I did not run the test suites, a live Claude Thread, or `cb`. The sequences below are derived from the code. `git diff --check` reported no problems.

## P1

### 1. ACP file writes escape the session-record approval requirement

**Introduced** — `crates/rules-engine/src/policy.rs:824–829`, `crates/tervin-app/src/state.rs:4409–4418`

An ACP agent requests `fs/write_text_file` for the project's `.claude/circuit-breaker/state.json` during PATCH, with an existing matching allow rule.

The adapter supplies `Answering::Policy` and an empty `files` array (`acp/mod.rs:2960–2966`). The arbiter recognizes the path but assigns `ActionKind::ToolCall`. `check_args` correctly translates it to Edit for `cb`, while `is_breaker_record` returns false for Rules.

The allow rule can therefore answer the write without a person. Tervin itself performs the permitted write. The new policy test supplies `FileWrite` directly, missing this production path.

### 2. PowerShell loses the command that identifies a person-only verb

**Introduced** — `crates/tervin-app/src/circuit_breaker.rs:650–660`

In PATCH, consider a Claude PowerShell request whose command is `cb end`.

The mapping sends `check --tool Edit` and discards the command. PATCH permits edits, so circuit-breaker never receives the words it needs to recognize the person-only operation. Rules receive an ordinary PowerShell tool call.

The mapping follows correction 4 literally, but conflicts with invariant 4. The same issue applies to acknowledge and interrupt.

### 3. Session detection can block beyond Claude's hook deadline

**Introduced** — `crates/tervin-app/src/state.rs:4283–4292`, `crates/tervin-app/src/circuit_breaker.rs:581–585`

A Thread operates in a directory on a mounted share that stops responding. Its next hook asks about an Edit.

The initial `session_file` walk performs synchronous filesystem calls before `spawn_blocking` and before the timeout starts. A six-second filesystem stall exceeds the older Claude hook's five-second deadline.

That generation of Claude treats a timed-out hook as non-blocking. The call can proceed before Tervin delivers either refusal.

### 4. The two-second consultation bound admits late answers

**Introduced** — `crates/tervin-app/src/state.rs:4288–4293`, `crates/tervin-app/src/circuit_breaker.rs:614–620`

On ACP, or a Claude hook with the longer hold, let locating and validating `cb` take 1.5 seconds and the check itself take another second.

The outer timeout is four seconds. The subprocess receives a fresh two-second allowance after lookup. A successful answer at 2.5 seconds is accepted and passed to Rules.

The documented two-second deadline has already expired. Under invariant 2, this should have been a refusal in Tervin's name.

### 5. The launch directory is unavailable during the first calls

**Introduced** — `crates/tervin-app/src/state.rs:1697–1700`

A Board Thread starts with a prompt in a checkout governed by OBSERVE. It makes a call from another directory while the launch Ledger write or Board update is still pending.

The runtime has already received its prompt (`claude/mod.rs:990–997`). The checkout is known in `placing`, but registration in `threads` happens later (`work.rs:8314–8320,9089`, `commands.rs:7497`).

The new `started_in` closure consults only `threads`. During this interval the arbiter can miss the launch session entirely and evaluate Rules alone. The existing ground lookup already accounts for this interval.

### 6. An automatic allowance can wait past the hook hold

**Pre-existing** — `crates/tervin-app/src/state.rs:4692`, `crates/tervin-app/src/recorder.rs:224–234`

On an older Claude runtime, a permitted read reaches Rules while SQLite is busy behind another writer.

The automatic allowance awaits the recorder without a deadline. SQLite's configured busy timeout is five seconds (`block-engine/src/store.rs:330`), already longer than the 3.5-second hold. Previous queued jobs can extend the wait further.

The hook can expire before Tervin answers. The breaker adds time to this path, but the unbounded recorder wait was already present on the base branch.

## P2

### 7. A person's command can establish agent provenance

**Introduced** — `crates/tervin-app/src/circuit_breaker.rs:353–360`

A person runs `cargo test` through Codex's `userShell` during VERIFY. It exits zero. The agent subsequently records a passing unit gate with that command as evidence.

Codex explicitly marks the command `by_person` (`codex/normalize.rs:845`). Its Block still has a Thread ID, and the Ledger correctly assigns it `Actor::Human`.

The new join checks only that a Thread ID exists. Review consequently upgrades the agent's record to `observed in Block …` using the person's execution, contrary to review-gate item (i).

### 8. A nested checkout can supply another checkout's evidence

**Introduced** — `crates/tervin-app/src/circuit_breaker.rs:344–359`

An agent runs `cargo test` successfully in a linked worktree at `/p/copies/task-a`. The parent checkout `/p` has its own VERIFY session and records the same command during that interval.

Both the database prefix filter and `Path::starts_with(root)` accept the nested checkout. No checkout identity is compared.

Review can display the nested worktree's Block as evidence for the parent checkout's verification, despite their different trees.

### 9. Review can continue to claim verification after changing the tree

**Introduced** — `ui/src/surfaces/review/useBreaker.ts:31–44`, `ui/src/surfaces/review/ReviewSurface.tsx:49–50`

Open Review with a verified checkout, then reject an unstaged hunk in that checkout.

`useChanges.apply` changes the working tree and reloads the diff (`useChanges.ts:362–374`). The breaker read depends on the checkout path and project identity, both unchanged. Its refresh is invoked separately by the Refresh button and breaker verbs.

Review can show the new diff beside the old `verified against the current tree` answer indefinitely, with no stale warning.

### 10. A status failure is presented as proof that all calls are refused

**Introduced** — `ui/src/surfaces/review/useBreaker.ts:69–70`

A large checkout makes `cb status --json` exceed its 15-second reading bound, while `cb check` continues answering normally in milliseconds.

Review says every governed action is refused. The arbiter never consults that failed status reading and continues accepting phase-permitted calls for Rules evaluation.

The person is given an incorrect explanation of the actual gate.

### 11. An isolated Thread can display the wrong phase

**Introduced** — `crates/tervin-app/src/commands.rs:2847–2854`, `crates/tervin-app/src/state.rs:2221–2227`

Open a project at `repo/crates` and launch an isolated Thread. Its checkout root is `/wt`, and its actual launch directory is `/wt/crates`. Open a session under `/wt/crates`.

The arbiter uses `placement.cwd()`. Phase polling uses `thread_locations()`, which supplies `/wt` for isolated Threads.

The Agents row misses the governing session. If the checkout root also has a different session, it displays that session's phase instead.

### 12. A clean checkout's session can be unreachable in Review

**Introduced** — `ui/src/surfaces/review/ReviewSurface.tsx:49–50`, `ui/src/surfaces/review/useChanges.ts:171–175,239–243`

Launch an isolated Thread from the composer, with no Board verdict pending. Open a breaker session in its checkout while `.claude/` is ignored and the checkout is otherwise clean.

Review excludes clean copies from its change sets. The breaker section is tied exclusively to `review.root`, which falls back to the project.

The agent can be held by the isolated session while the person's only in-window controls for acknowledging, interrupting or ending it are unavailable.

### 13. A confirmed verb can act on a different project

**Introduced** — `ui/src/surfaces/review/useBreaker.ts:52–54`, `crates/tervin-app/src/commands.rs:2798–2801,2875–2881`

Projects A and B both have open sessions. Confirm End for A's main checkout while another workspace window switches the process-wide project root to B, before the queued blocking closure resolves its directory.

The main checkout is sent as `null`. The host resolves that value using the project's current root when the closure executes.

The command can close B's session and record B in the Ledger even though the person confirmed A. The React key protects against a rendered checkout switch, but cannot protect an already submitted command.

### 14. Quitting during a started verb can leave no Ledger row

**Introduced** — `crates/tervin-app/src/circuit_breaker.rs:529–566`, `crates/tervin-app/src/lib.rs:1713–1738`

Press End while `cb` is waiting for its own session lock, then quit Tervin before the subprocess returns.

`tell` appends its row only after `breaker.run` finishes. The outstanding operation is outside the recorder's pending jobs and promises. The shutdown path waits for the recorder and explicitly managed processes, but has no corresponding accounting for breaker verbs.

The application can exit after the verb starts with no Ledger row for that invocation. This breaks the exactly-once requirement even when SQLite is healthy.

## Review scope

I found no direct `ctl` or MCP registration for the three verbs. The ordinary Claude Edit refusal path also preserves the intended ordering, and the existing hook response remains deny or no objection.

The principal test coverage gap is that the mapping tests construct `ActionKind` directly. They establish what the mapper does with a supplied kind, while leaving the production adapter-to-arbiter classification untested.

VERDICT: FINDINGS
