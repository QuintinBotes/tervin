# 056: the review of the app, the window and the documents, round 3

Run 2026-12-26 on commit `914f4c04` (T005 to T011 and T014), with `codex exec --sandbox read-only
--ephemeral -m gpt-6.3-astra -c model_reasoning_effort=high`. **NO-GO.** Its text is verbatim below the
table. The brief allows one review, so the answers here have not been reviewed. Tests are in
`crates/tervin-app/tests/thread_held.rs` where no file is named.

| Finding | Answer |
|---|---|
| 1 unreadable rules | A folder that may not be looked in is an error and no absence, for every reader of `.tervin/policy.yaml`; the reading that is checked is the one put in force. `a_rules_folder_that_may_not_be_looked_in_is_not_a_project_without_rules` |
| 2 a failed write not counted | The store notes it itself, for events, Runs and audit rows, and it is asked after the last write is done. `a_row_written_past_the_recorder_that_failed_stops_the_detach` |
| 3 the launch record lost | One writer at a time, from the newest record. `a_hand_over_given_up_on_keeps_how_the_thread_was_launched` |
| 4 another agent stopped or taken | Holder and agent are compared on the connection that takes or stops. `an_agent_other_than_the_recorded_one_is_neither_taken_nor_stopped` (`thread_hold.rs`), `a_stop_does_not_reach_another_held_agent_through_its_socket` |
| 5 Forget all | One lock across Tervins over the first record and the look and deletion. `an_agent_is_not_written_down_as_held_while_history_is_being_deleted` |
| 6 a resume inside a held worktree | The directory it would run in is asked about. `a_thread_that_shared_a_held_worktree_is_not_resumed_in_it`. **As before:** in the Tervin that has the held Thread, another one may share its worktree, as with any Thread |
| 7 lost read as ended | "Ended" only where Tervin saw it; a lost Thread is stored and shown as unknown. `an_agent_tervin_did_not_see_end_is_not_said_to_be_ended_by_it`. The stored state is by reading: it is written where an `AppHandle` is needed |
| 8 a change of mode lost | Counted as an answer is, so the hand-over waits for it. The wait is tested with an approval, this caller by reading |
| 9 a hand-over never sent | An error, and the agent is ended; only a lost answer is left open. `a_hand_over_too_long_to_send_is_an_error_and_not_an_answer_that_was_lost` (`thread_hold.rs`) |
| 10 "left waiting" and then ended | The rows any agent that stopped waiting leaves are written after it. `a_request_of_an_agent_that_was_ended_after_all_is_not_left_as_waiting` |
| 11 past the newest sixty | A kept Thread is always on the page the window reads. `a_kept_thread_is_on_the_page_however_many_are_newer` |
| 12 one slow agent | Each comes back on its own and is registered at once; one that takes a minute is let go of, which ends it and is said. `a_holder_that_does_not_answer_holds_up_no_other_agent`. The minute itself has no test |
| 13 any text as a session id | Refused, as a Resume's is. `what_a_runtime_calls_its_session_is_not_written_down_unless_it_is_an_id` |
| 14 the build | A digest of the program. `a_build_is_told_by_what_its_program_holds_and_not_by_its_size_or_time` (`holds.rs`) |
| 15 a test's signal | Id and start time are checked first |
| 16 what goes on unasked | Said beside the switch. `the_switch_is_off_and_the_risk_is_said_beside_it` (`settings.keeprunning.dom.test.tsx`) |
| P3 | The three sentences are corrected |

Not in the review, found by the suite afterwards: reading the rules again replaced them, so a deny removed
in another Tervin was taken out here too. It only adds now.
`reading_the_rules_again_takes_no_deny_out_that_another_tervin_removed`.

Not done: one explicit lifecycle per held Thread, which the review suggests as a simplification. The tests
still drain a session with a copy of what registration does, because that needs an `AppHandle`.

---

# Review of spec 056 · T005–T011 and T014

**NO-GO.** I found six P1 issues. The most serious are an approval path that can proceed with unreadable rules, incomplete accounting for failed writes, and races that can lose a Thread's launch record or history.

I reviewed `0f0c89c1..914f4c04` against the specification, plan, tasks and round 2 review. References below are to HEAD. Rust filenames without a directory are under `crates/tervin-app/src/`.

The reproduction sequences are derived from the code. I have distinguished failures introduced by this range from existing behaviour on which the new implementation depends.

## P1 — Blocking findings

### 1. Unreadable project rules can be treated as absent

**Introduced by this range through an existing permissive loader.**

`holds.rs:531–539,927–938` · `commands.rs:5349–5372` · `project_rules.rs:440–451,529–545` · `crates/block-engine/src/workspace_dir.rs:1248–1256`

1. Leave a held Thread waiting for approval.
2. Add a denying `.tervin/policy.yaml` in its repository while Tervin is closed.
3. Make the containing `.tervin` directory inaccessible to the user.
4. Reopen Tervin and approve the request.

`whole` uses `exists()` and `is_symlink()` to establish absence. Both can return false on a permission error. `meet_all` consequently sees no file and permits take-back and approval.

There is a second gap. `meet_all` validates the files, discards those readings, then calls `meet`, which reads them again and silently accepts a failed read. A file becoming unreadable between those calls defeats the strict check.

**Fix:** Read and apply one checked set of rules. Distinguish genuine absence from every other filesystem error.

### 2. A failed Run, event or audit write can still leave the agent running

**Introduced by this range’s incomplete coverage of existing writers.**

`commands.rs:11096–11113,11185,11250–11290,11439–11450` · `drive.rs:225–252` · `state.rs:1614–1617` · `holds.rs:615–622`

Deliver a handoff packet to an idle held Thread and make SQLite reject only the handoff receipt's Run. Let subsequent writes succeed and quit.

The handoff succeeds, and the receipt failure becomes `receipt_problem`. Nothing calls `Rows::not_stored`. Consequently `has_unstored` remains false and the holder can receive `Detach`.

The preview audit path has the same omission. It writes Thread-associated audit rows directly through `Store`.

This contradicts both requirement 2 and the assumption in `plan.md:164–165` that all relevant writes already pass through the recorder or drain.

**Fix:** Centralise failure accounting for Thread-associated writes, including direct writes. Include outstanding receipt writes in the quit barrier.

### 3. The quit timeout can erase both copies of the launch record

**Introduced by this range.**

`holds.rs:574–585,624–645,188–199,819–833` · `crates/block-engine/src/store.rs:333,2569–2585`

1. Quit with a healthy held Thread.
2. Let the blocking task write the launch record into the hold file.
3. Hold a SQLite write lock long enough that clearing the database copy crosses the four-second handover deadline.
4. Let the timeout handler write `not_handed`, then release the database lock before SQLite's five-second busy timeout expires.

Dropping the future awaiting `spawn_blocking` does not cancel the running task. The timeout handler writes the earlier in-memory record, whose `launch` is still `None`. The blocking task can then successfully clear the database copy.

On reopening, `settle` has nothing to restore. It can remove the file and advertise Resume anyway. `prepare_resume` subsequently refuses it as unrecorded.

**Fix:** Give one operation exclusive responsibility for moving and recovering the launch record. A timeout handler must never overwrite a newer durable record with its earlier snapshot.

### 4. Stop can end a different held agent, and Take does not verify its actual peer

**Introduced by the integration. The underlying limitation was identified in round 2.**

`holds.rs:855–887,952,1020–1045` · `crates/agent-runtime/src/hold.rs:487–518,568–579`

Consider two detached holders A and B of the same installed build, with A's otherwise valid record naming B's socket.

Stop on A checks that A's recorded holder process is alive. It subsequently connects to B and sends Stop. `stop_unowned` discards the peer PID and never compares the agent identity. B can be ended and A's record removed.

Take-back checks the identity on the preliminary `look` connection. The subsequent `take` opens another connection and discards its peer PID. A change of socket ownership between those operations defeats the first check.

`plan.md:209–210` explicitly calls out this missing guarantee.

**Fix:** Verify the recorded holder PID and start time, and the agent identity, on the connection that will actually perform Take or Stop.

### 5. Forget All can delete a held Thread's history

**Introduced by this range.**

`commands.rs:7658–7663,8144–8147,9101` · `holds.rs:398–403,462–472` · `crates/block-engine/src/store.rs:2653–2670`

1. Tervin B begins Forget All and finishes checking the hold directory while it is empty.
2. Tervin A publishes a new hold record and registers its Thread in SQLite.
3. B proceeds with its unconditional `DELETE FROM threads`.

The `verdicts` mutex belongs to one app instance. It cannot exclude A. A new launch also skips that mutex within the same instance.

The agent is now running with its history deleted. At quit, the missing Thread row prevents handover.

**Fix:** Serialize hold publication against destructive history operations across processes. The protection must cover the check and deletion together.

### 6. A second Tervin can resume another Thread inside a held worktree

**Introduced by this range.**

`holds.rs:437–455` · `commands.rs:8239–8245,8277–8286,9936–9942,10153–10175`

1. Start held Thread A in its own worktree.
2. In the owning Tervin, start ordinary Thread B with that worktree as its shared working directory. `refuse` exempts A because it is registered locally.
3. Leave B resumable and close Tervin.
4. Open another Tervin and resume B while A remains held.

B has a `cwd` inside A's checkout and no `thread.worktree`. `prepare_resume` passes only `thread.worktree` to the exclusion check. `resume_placement` subsequently accepts B's shared `cwd`.

The two agents can therefore work in the same checkout.

**Fix:** Check the effective working directory on every resume. Apply the local-owner exemption only to operations on the owning session itself.

## P2 — Correctness and recovery

### 7. A lost holder becomes an ended or failed Thread

**Introduced by this range, including reliance on existing Deck grouping.**

`commands.rs:9231–9268` · `holds.rs:568–579,613,819–829` · `ui/src/lib/threadstate.ts:236` · `ui/src/surfaces/terminal/useThreads.ts:763–783`

Kill a holder while Tervin is attached and let the agent disappear with its pipes. The window receives a Lost notice, but the persisted state is `Disconnected`, which the Deck groups under **Failed**.

Quit and reopen. A failed detach can write `not_handed`, after which `gone` says Tervin ended the agent. Even the absence of a moved launch record is sufficient to classify it as `Ended`.

Neither observation establishes that Tervin saw an ending. The test at `tests/thread_held.rs:779–799` kills the holder only after successful handover.

Persist the distinction between observed exit, loss and failed handover. Preserve it through subsequent quits and Deck grouping.

### 8. An accepted permission change can be lost at quit

**Introduced by the new movement of the launch record.**

`commands.rs:10365–10382` · `holds.rs:624–640` · `crates/agent-runtime/src/codex/app_server.rs:2563–2582` · `crates/block-engine/src/store.rs:2590–2597`

Change a held Codex Thread from `workspace-write` to `read-only`. Pause after the adapter accepts the change but before the database update. Quit and let the old launch record move into the file.

The mode update now affects zero rows and reports success. The adapter carries the pending restriction, while the launch record still authorises the earlier mode. A later ordinary Resume can use that stale record.

Include persistence of an accepted mode change in the handover barrier.

### 9. A handover that was never sent is counted as successful

**Introduced by this range's interpretation of the existing adapter result.**

`holds.rs:646–652` · `crates/agent-runtime/src/hold.rs:38,244–249,627–631,656–659,686–692`

A saved state exceeding the 64 MiB control-frame limit fails locally before any Detach is sent. Several individually valid large open approval requests can produce that aggregate size. An explicit holder refusal also returns an error.

Both errors are treated as a successful handover. The quit log counts the agent as left running, and the failure reason is discarded.

Distinguish a known refusal or unsent message from an acknowledgement lost after transmission. Only the latter requires leaving the outcome uncertain.

### 10. The audit can say an agent was left waiting after it was cancelled

**Introduced by this range.**

`state.rs:4647–4650,5373–5378` · `holds.rs:581–588,612–621` · `crates/agent-runtime/src/codex/app_server.rs:2681–2689,2761–2770`

Leave an approval open, cause an earlier event write to fail, restore storage, and quit.

The dropped approval wait records `left_waiting` before quit checks `has_unstored`. Quit then discovers the prior failure and invokes shutdown, which cancels open questions.

The audit still says the agent was left waiting. Record the eventual outcome or add a correcting audit row for failed handovers.

### 11. Held Threads outside the recent sixty can lose their status and history

**Introduced by this range.**

`commands.rs:7699–7702` · `ui/src/lib/store.ts:5569–5570,6348–6369,6403,8977–8982,9344–9350`

Keep a quiet Thread running, accumulate sixty newer Threads, then reopen.

For a lost, unreadable or other-build hold, `noteKept` silently discards the result when the Thread is absent from the recent page. For a successful take-back, registration without an existing row fails to mark the older history unread. `loadThreadEvents` can consequently discard the fetched history.

Load or create the Thread view for every hold result independently of the recent-page limit.

### 12. One slow take-back can prevent every other Thread from returning

**Introduced by the integration's batching and locking.**

`commands.rs:9618–9634` · `holds.rs:758–807,941–958` · `crates/agent-runtime/src/codex/app_server.rs:762–770,1371–1373`

Let holder A return successfully. Let B accept Take and stall before replay finishes.

A is already owned, but its session is not registered because the command awaits the entire collection first. The global verdict lock remains held, delaying Stop and Resume. A subsequent quit can exhaust its handover budget waiting for that lock.

Register each successful take-back promptly, bound recovery of an individual holder, and keep unrelated Threads independent.

### 13. The hold file accepts arbitrary runtime output as a session ID

**Introduced by this range.**

`holds.rs:381–399` · `commands.rs:10240–10267` · `crates/agent-runtime/src/codex/app_server.rs:986–994,2585–2589`

Have the test peer return a private sentence instead of a UUID in `/thread/id`. The hold writer persists it verbatim. The ordinary session-recording path would reject it.

Apply the existing Codex session-token validation before publishing the hold record. Owner-only permissions do not satisfy the separate content restriction.

### 14. Build identity is not unique to a build

**Introduced by this range and specified in the plan.**

`holds.rs:228–238,879–887`

Two different builds with the same package version, file length and preserved modification time have the same identity. Two metadata failures also produce the same `unread` identity.

The second build can consequently pass the equality check and consume the first build's adapter state. Use an embedded build identifier and refuse take-back when identity cannot be established.

### 15. The new test sends SIGKILL using an unverified PID

**Introduced by this range, confined to test code.**

`crates/tervin-app/tests/thread_held.rs:839–858`

The test reads a background sleeper's PID from shell output, performs several asynchronous operations, then signals that PID unconditionally. If the sleeper exits and the PID is reused in between, it can signal another process.

Record and verify its start time, as the same file's `kill` helper already does at lines 359–361.

### 16. Settings omits an important part of the unattended behaviour

**Introduced by this range.**

`ui/src/surfaces/settings/keeprunning.tsx:38–52` · `ui/src/lib/strings.ts:3006–3013` · `spec.md:62–64`

Turn on the switch for a Codex profile with configured MCP servers. The text explains waiting approvals and the same-user risk. It does not disclose that sandbox-permitted commands continue unattended and that configured MCP tools can run outside that sandbox.

D2 expressly requires this disclosure before enabling the setting. The sentence that nothing is answered should also identify Tervin as the actor, given the adjacent same-user risk.

## P3 — Documentation

- **The five-second guarantee is overstated.** `docs/AGENTS.md:212–213` promises a five-second quit. `lib.rs:1825–1856` allocates five seconds to held agents, followed by separate shutdown waits, including two eight-second allowances and another recorder wait. Describe the handover budget specifically.
- **The launch notice is overstated.** `docs/AGENTS.md:202–204` promises an explanation for forked and Task Threads. `holds.rs:331–333` silently returns for `by_hand == false`, which includes the fork request at `commands.rs:9808`.
- **The plan's implementation assumptions need revisiting.** `plan.md:155–165` assumes the absence of a directory lock is safe and that all relevant persistence failures pass through the recorder or drain. Findings 2 and 5 contradict those assumptions.

All three documentation issues are introduced in this range.

## Design assessment

The holder remaining unaware of policy is a good boundary. Keeping approvals and audit in the app also makes sense. The complexity is concentrated in the app's ownership and persistence transitions.

I would simplify three things before extending this design.

1. **Give each held Thread one lifecycle.** Explicitly represent attached, preparing handover, detached, lost and confirmed exit. Currently those facts are inferred from several registries, `launch`, `not_handed`, a leaving flag and a process lookup.
2. **Give storage failures one reporting path.** A Thread-associated write should automatically contribute to its eligibility for handover. Requiring every caller to remember `not_stored` will keep producing omissions.
3. **Make the launch-record transition recoverable by construction.** Keep one authoritative transition owner and a durable recovery state. In particular, prevent timeout handling and background persistence from writing competing versions.

The tests would be stronger if they shared the production event drain. `tests/thread_held.rs:207–247` implements a separate one and gives quit twenty seconds, which leaves several production ordering and deadline failures untested.

## What I verified and what remains unchecked

I reviewed the requested range and traced its dependencies into the round 2 implementation where required. `git diff --check` passed, and the working tree remained clean.

I found the per-profile default-off behaviour, `Partial` capability, Settings refusal for `secret_address`, launch refusal and private-file writing present in the implementation. I also traced the adapter's approval-write barrier. I found no ordinary path where the holder itself decides an approval while detached.

I did not run builds, tests, process-kill experiments or live Codex sessions during this read-only review. The timing sequences above still need deterministic regression tests. I could not independently verify the live macOS process behaviour, T016, or the owner's acceptance of Q5 outside the repository.

**NO-GO**