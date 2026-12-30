# 056: the review of the Claude Code slice, round 4

Run 2026-12-30 on commit `ee206327b`, with `codex exec --sandbox read-only --ephemeral -m gpt-6.3-astra
-c model_reasoning_effort=high`. **Changes needed.** Its text is verbatim below the table. The brief
allows one review, so the answers here have not been reviewed. Tests are in
`crates/tervin-app/tests/thread_hold_claude.rs` where no file is named.

| Finding | Answer |
|---|---|
| 1 an answer after the holder died | The client looks at the holder, its parent and the time every half second while it waits, and once more before it takes an answer. `an_answer_is_not_taken_once_what_holds_the_agent_is_gone`, `a_question_ends_with_the_holder_while_tervin_says_nothing` (`claude/hooks.rs`) |
| 2 another program's question as proof | Only a call from Tervin's program, started by the agent, lets it go. `another_programs_question_does_not_let_a_claude_go_that_never_asked` |
| 3 an older program under the same path | The arguments it reads name `/dev/null`. `arguments_that_are_not_whole_reach_nobody` (`claude/hooks.rs`), `the_tool_hook_alone_is_given_hours_and_is_told_who_may_answer`. Not run with a binary of an earlier build |
| 4 the old owner removes the new socket | Closed and removed once. `a_gate_closed_twice_leaves_the_next_ones_socket` (`claude/hooks.rs`) |
| 5 a gate for an agent that ended | Installed under the lock its end is said under, and only while it runs. `an_agent_that_ended_with_nobody_there_is_said_to_have`. The race itself is by reading |
| 6 a lost reply asked again | **Not changed.** No second Tervin can answer such a call: one that closes sends each answer before the hand-over, and one that dies takes the agent with it. A closed connection with no answer has to be asked again, because a client can be in the socket's queue as Tervin quits. Written at `ask_and_look` |
| 7 a failed bind counts as an owner | The socket is opened under another name before the agent is taken. `a_tervin_that_cannot_open_the_hooks_socket_never_counts_as_one_that_had_the_agent`. A rename that fails after it still hands the agent back |
| 8 an answer that was not written | The agent is then not let go; a write cannot be left waiting after the end; a stop does not wait for a stuck write. By reading: no test has a holder that fails a write |
| 9 said to have started while asked about | A question read from meanwhile takes back the hook's yes at once. `a_call_claude_asks_about_while_away_is_not_said_to_have_started_by_the_hooks_yes` |
| 10 a refusal with no result yet | Its result is waited for up to a second, and then the agent is not let go. `a_claude_whose_state_nobody_knows_is_not_let_go` |
| 11 a promise left after a loss | `a_lost_agent_ends_the_wait_for_what_became_of_a_refusal` (`claude/normalize.rs`) |
| 12 a late answer about the mode | Not let go. The same test as 10 |
| 13 audit work promised and not queued | **As before**, and Codex's too. With 10 a Claude Code adds no new way to it. Reported, not changed here |
| 14 sessions and files left behind | The events end with the agent, and the hook's files go with the record. `an_agent_that_ended_with_nobody_there_is_said_to_have`, `a_claude_that_ended_with_its_holder_leaves_no_hook_files` (`thread_held.rs`) |
| 15 the payload limit after allocation | **As before.** The client's new reader has a limit. Reported, not changed here |
| 16 an ordinary hook on a reset | As it was: the reset is a silence again. A decision that is there together with a hang-up is now always the one taken, which was one of the two outcomes before |
| 17 sentences | Corrected |
| 18 the tests | The holder's death waits for the hook to be looking, the stand-in outlives its input until its hooks have ended, and the app's test registers the runtime of its profile |

---

# Review of `6970ea18d...HEAD`

**Changes needed.** The design of keeping the hook client alive while Tervin is closed is workable. The implementation has gaps in establishing who is answering, preserving decisions across disconnection, and transferring ownership of the hook socket.

I reviewed the diff and the surrounding implementation, including the holder protocol, application-side persistence and tests. This was a read-only review. I did not run the tests. The sequences below are derived from the code.

File references beginning with `claude/`, `hold.rs` or `holder.rs` are relative to `crates/agent-runtime/src/`. Application references are relative to `crates/tervin-app/`.

## P1 — Incorrect or unsafe

### 1. A connected hook can accept an answer after the holder has died

`claude/hooks.rs:1162–1188, 1297–1314` · `claude/held.rs:302–323`

The client checks the holder's lock, its parent and its deadline only **after an unsuccessful attempt**. A successful answer bypasses all three checks.

1. Claude asks about a tool and the client connects to Tervin.
2. The holder dies. Claude is still alive.
3. Before `watch_end` closes the gate, Tervin returns no objection.
4. The client exits 0. Claude can proceed.

A connected client waiting for an answer can also remain blocked for nearly 25 hours if Tervin stops responding and the holder or agent subsequently disappears. The socket timeouts apply to individual operations, so they do not enforce an absolute deadline either.

**Smallest fix:** Check liveness and the absolute deadline before connecting and before accepting an answer. While connected, periodically check both without sending the question again. Refuse when either process disappears. Capture the expected parent before reading potentially blocking input.

**New.** This contradicts `SECURITY.md:2151–2155` and the one-second promise in `plan-claude.md:41`.

### 2. A request from another process can qualify an unprotected Claude session for handover

`claude/hooks.rs:827–841, 920–940, 1052–1058` · `claude/held.rs:385–389`

`gate.confirmed()` means the listener received a syntactically valid `PreToolUse`. The listener establishes neither the sending program nor its relationship to this Claude process.

1. Claude starts with hooks disabled.
2. A different local client sends a valid-looking tool question to the session's listener.
3. `fire()` permanently sets the confirmation bit.
4. Tervin quits and leaves Claude running. Its own hooks have never operated.

The design specifically uses this check to prevent unattended execution when hooks are disabled. The check cannot establish that fact.

**Smallest fix:** Require corroboration that the hook belongs to the held agent before marking the gate confirmed. Check the client executable and its relationship to the recorded agent, and correlate the session where available. Refuse handover if that cannot be established.

**Pre-existing** lack of inbound correlation. **New** use of that evidence to authorize unattended execution. This is separate from changing `disableAllHooks` after a genuine call, which the design explicitly excludes.

### 3. An older executable can answer through the unheld hook protocol

`claude/hooks.rs:342–355, 1393–1413` · `src/main.rs:51–55` · base `claude/hooks.rs:965–1009`

The held invocation deliberately preserves the first two arguments of an ordinary hook. The base revision accepts those arguments, ignores the rest and connects without checking the answering program.

1. A held Thread is detached.
2. An older Tervin replaces the executable at the original path.
3. Claude starts its next hook using that executable.
4. If another listener occupies the hook socket, the old client can accept its no-objection reply.

The assertion in `plan-claude.md:44` that an older Tervin tries once and blocks is true only when the connection fails. The current parser also silently treats malformed held arguments as an ordinary invocation.

**Smallest fix:** Give held invocations a versioned argument layout that makes an old client fail closed, even when the real socket is occupied. Reject malformed held arguments explicitly. Test against the base executable.

**New compatibility defect.**

### 4. The old owner can unlink the new owner's socket

`claude/hooks.rs:478–486, 512–519` · `claude/held.rs:319–323, 424–436, 459` · `holder.rs:844–848`

1. Tervin A calls `gate.leave()`, removing the socket.
2. The holder accepts the handover and releases ownership.
3. Tervin B takes the agent and binds the same socket path.
4. A's delayed `watch_end` receives EOF from the holder and calls `gate.close()` again, removing B's socket.

`keep_settings(true)` protects `Drop`. It does not protect the unconditional unlink in `close()`.

B still has a listening descriptor, but subsequent hook clients cannot reach it. They can wait until their deadline.

**Smallest fix:** Make closing and unlinking a single, idempotent operation, completed before releasing ownership. The old watcher must never unlink a handed-over gate.

**New race.**

### 5. Take-back can activate a gate after the session has ended or been lost

`claude/held.rs:203–208, 276–279, 319–323, 498–510`

1. Take-back acquires the agent and binds the socket.
2. The holder disappears during replay.
3. `watch_end` sets `running` false. There is no installed gate to close yet.
4. `read_up()` returns because the session is no longer running.
5. Take-back unconditionally publishes saved starts and installs a serving gate.

This also applies when replaying an agent that ended while unattended. In the lost-holder case, outstanding hook clients can still receive decisions from the newly installed gate.

**Smallest fix:** Distinguish successful catch-up from termination. Synchronize gate installation with termination so neither can miss the other. Drain historical output for an ended agent without activating a live gate or starting outstanding decisions.

**New race.**

### 6. A lost hook reply can result in a second decision

`claude/hooks.rs:944–956, 990–1002, 1165–1187, 1310–1314` · `claude/mod.rs:2435–2447`

The client treats an empty reply or connection reset as a reason to ask again. The server treats a denial on a fail-closed runtime as `Delivery::Stopped` even if writing the reply failed.

A decision can therefore be recorded as blocking a call, the client can lose that reply, and the same client can ask again. A later owner with different rules can return no objection.

Previously, a failed hook ended the attempt. The new retry behavior invalidates the server's assumption that failure to deliver a denial necessarily stops the call.

**Smallest fix:** Distinguish an intentional release of an unanswered request from an ambiguous transport failure after submission. Retry only the former, or retain a decision keyed by call identity until delivery is resolved. An ambiguous previously submitted request should fail closed.

**New interaction with an existing delivery assumption.**

## P2 — Defects a person would encounter

### 7. A failed bind changes ownership history and extends unattended execution

`claude/held.rs:454–469` · `holder.rs:767–774, 844–848` · `src/holds.rs:1306, 1363–1380, 1443–1451`

Take-back acquires ownership before binding. If binding fails, it detaches again.

That increments `owners`, resets `alone` to the current time and leaves the previous owner count on disk. A later successful take-back can tell the person that something else took over and may have answered questions. Repeated failed attempts can also keep extending the 24-hour limit.

**Smallest fix:** Provide a rollback for an acquisition that has not begun serving or writing, preserving the previous owner count and unattended deadline. Alternatively reserve the socket safely before committing ownership. Simply moving the current unlinking `bind()` before `Take` would introduce another ownership race.

**New.**

### 8. A failed or stuck stdio answer can be lost and prevent shutdown

`claude/mod.rs:2033, 2339–2370` · `claude/held.rs:375–407` · `hold.rs:970–974, 999–1008`

The handler removes the question from `asks`, records the decision, then waits for the holder's write acknowledgement.

- If the holder returns `WriteFailed`, the question is already gone. Nothing prevents a subsequent detach, and an approval can remain in the saved normalizer.
- If the holder stops responding, the task holds the stdin mutex indefinitely. It has already removed itself from the set that `end_asks()` can abort. Shutdown waits for that mutex.
- A write registered after the link reader clears its waiting map can also miss the terminal notification.

**Smallest fix:** Bound held writes and select against link termination. On failure, mark the session unsuitable for handover, discard speculative approval state, and report that delivery was unconfirmed. Shutdown must be able to finish without acquiring a permanently held writer.

**Pre-existing** decision-before-write ordering and shared link weakness. **New** consequences for held Claude sessions.

### 9. Replay can show a command as having run before its permission question is answered

`claude/held.rs:268–271, 284–289, 501–502` · `claude/mod.rs:325–352, 2203–2209, 2286–2299` · `claude/normalize.rs:448–455, 521–529, 571–595`

1. The hook returns no objection for a Bash call.
2. Tervin quits during the one-second grace period for a possible `can_use_tool` question.
3. Claude prints that question while unattended.
4. On replay, `open()` clears the replay flag and the reader spawns the question task.
5. `start_allowed()` runs before that task calls `asked()` to invalidate the earlier approval.

The timeline emits `CommandStarted` and the application opens a Block (`src/agent_blocks.rs:149`). A subsequent denial can produce a completed command record for a command that never ran.

**Smallest fix:** Invalidate saved approvals synchronously when replay admits the corresponding questions. Signal replay completion only after that bookkeeping is complete. Preserve any remaining grace period.

**New replay race.** The one-second heuristic itself existed before.

### 10. Pending refusal evidence does not survive handover

`claude/normalize.rs:148–154, 534–539, 2410–2414, 2744–2760` · `src/state.rs:5495–5521`

A `can_use_tool` refusal is sent just before quit. Claude has not yet printed the result proving whether the refusal stopped the call.

`leave()` sends `Delivery::PassedOn` and consumes the report. The serialized refusal then looks exactly like one whose matching result already confirmed it.

After take-back, a matching result cannot produce the original confirmed-refusal Run. A `permission_denials` entry arriving without that result can also be suppressed as though it had already been accounted for.

**Smallest fix:** Serialize whether the refusal is pending or confirmed independently of the reporting channel, and reconcile pending evidence after replay. The smaller conservative alternative is to decline handover while confirmation is outstanding.

**New state-transfer defect.** `read_whole()` cannot detect information deliberately omitted during serialization.

### 11. Holder loss can leave an outstanding recorder promise indefinitely

`claude/normalize.rs:2635–2639, 2665–2670` · `src/state.rs:5495–5499` · `src/commands.rs:10105–10115`

`disconnected()` drains outstanding refusal reports. `lost()` does not.

If the holder dies after a refusal but before its result, the report sender remains in the retained normalizer. The reporting task continues waiting with a recorder promise outstanding. Subsequent command recording can wait five seconds and omit its Run because the recorder has not settled.

**Smallest fix:** Settle or drop every outstanding delivery report on loss, without claiming that the agent stopped. Share this cleanup between the terminal paths.

**New.**

### 12. A late permission-mode response restores the wrong mode

`claude/mod.rs:1703–1715, 1852–1868, 2110–2117` · `claude/held.rs:390–405`

Claude accepts a mode change but takes more than ten seconds to reply. The caller times out and removes its waiter. The late success still clears `held.unanswered`, although nothing updates `permission_mode`.

The Thread can now be handed over with the old mode and restored under that description while the live Claude process uses the new one.

**Smallest fix:** Retain the requested mode with the outstanding control request until its response has been applied. Otherwise keep the session ineligible for handover following an ambiguous mode change.

**Pre-existing** late-response problem. **New** persistence across application launches.

### 13. The handover persistence check can run before promised audit work

`src/holds.rs:963–979` · `src/recorder.rs:237–258` · `src/state.rs:5495–5500`

The drain finishes, and `recorder.attempted(|_| ())` waits for previously queued jobs. A delivery-report task may already hold a recorder promise without having queued its job.

The handover can pass `has_unstored()`, then the delayed audit job can fail. The agent has already been released despite the requirement in spec D3 and `docs/AGENTS.md:246–247`.

**Smallest fix:** Wait for this Thread's outstanding delivery reports and promised recording work before the final storage check, within the existing quit deadline.

**Pre-existing shared handover gap.** Claude's pending refusal handling adds another way to reach it.

### 14. Ended sessions and abandoned hook files can remain behind

`claude/held.rs:324–358, 416, 430` · `claude/hooks.rs:512–519, 772–779, 797–804` · `src/holds.rs:262–273, 1014–1036`

A normal handover closes `Out`. An actual held-agent exit publishes its final event without closing it. The application retains the session, so its event drain can remain waiting and `holds::drained()` cannot perform its normal cleanup.

Separately, when a detached holder dies, the old gate deliberately preserved `hooks-<thread>.json`. Settlement removes the hold record, with no corresponding settings cleanup. A bind followed by a setup failure can also leave the socket pathname.

**Smallest fix:** Close the event output after terminal publication, give a bound-but-unserved socket an ownership-aware cleanup guard, and remove preserved hook files when the recorded agent is verified gone.

**New held-session cleanup gaps.** Some ordinary Claude resource lifetimes already depended on dropping the session.

### 15. The hook payload limit is checked after allocation

`claude/hooks.rs:877–899, 1133–1155, 1309–1314`

The server's `read_until()` can accumulate an arbitrary amount of input before checking `MAX_PAYLOAD_BYTES`. The client also reads its entire stdin, parses it and constructs another payload string. The response reader is unbounded too.

A large call can consequently allocate far beyond the advertised limit. With the new waiting behavior, the client can retain that memory for hours.

**Smallest fix:** Apply a bounded reader before allocation, using the limit plus one byte to detect overflow. Bound replies separately and refuse oversized tool requests.

**Pre-existing bounds defect**, made more consequential by long-lived clients.

## Threads that are not held

### 16. P2 — Ordinary Claude hooks changed behavior on connection reset

`claude/hooks.rs:1272–1282, 1310–1314` · base `claude/hooks.rs:993–1009`

Previously, a read returning `ConnectionReset` exited 1. Now it becomes `Gone::Closed`, which exits 2 for `PreToolUse`.

On an older Claude runtime, this changes what happens to the tool call. There is also a smaller scheduling change at `hooks.rs:944–956`, where a simultaneously ready decision and disconnect now always favor the decision.

**Smallest fix:** Preserve the original error mapping and selection behavior for ordinary hooks. Restrict the new behavior to held invocations and add a reset regression test.

**New regression.**

I found no corresponding behavior change for **unheld Codex** in the shared line-reader extraction or its call sites. The default-off setting and the refusal of Claude through `tervin agent start` are consistent with the design.

## Documentation and tests

### 17. P3 — The user-facing promises are broader than the implemented conditions

- `ui/src/lib/strings.ts:4455–4464` and `claude/mod.rs:782–786` promise continuation for a new Thread in its own worktree without covering all launch and quit exclusions. A profile supplying session arguments, an unresolved control request, or an unfinished interrupt can prevent it.
- `claude/mod.rs:1911–1912` says an unreachable gate denies the call. A held hook normally waits.
- `docs/AGENTS.md:236–241` promises that every next tool call waits. `SECURITY.md:2155` correctly acknowledges that disabling hooks later defeats this.
- `plan-claude.md:41–44` promises prompt refusal on holder death and a guaranteed block on downgrade. Findings 1 and 3 contradict those promises. Its 25-hour scenario can also arise across multiple detachments of the same unanswered call.
- `plan-claude.md:48–50` promises a launch explanation for Tasks and Roles. `src/holds.rs:634–636` expressly returns no notice for non-manual launches.

**Smallest fix:** Align these sentences with the actual eligibility checks, distinguish waiting from refusal, and state the continuing dependency on enabled hooks. Keep the capability Partial.

### 18. P3 — The new tests do not establish several of the crucial guarantees

`tests/thread_hold_claude.rs:116–131, 342–356` · `crates/agent-runtime/tests/fixtures/fake_claude.py:70–92` · `tests/thread_held.rs:198, 231–232, 1762–1769`

The holder-death test signals that the fixture launched a worker. It does not establish that the hook connected or even entered its retry loop. The fixture's daemon worker can disappear when holder death closes stdin, before it records the hook's exit.

The application-level Claude test also registers its Thread and runtime identity as Codex.

**Smallest fix:** Add explicit synchronization for hook entry, connection, decision and receipt. Keep the fixture alive long enough to collect the result. Derive the registered runtime identity from the chosen profile.

Before merging, I would require deterministic coverage of the following sequences.

- Holder death with an already connected question.
- A delayed old watcher running after the new gate binds.
- Failed bind followed by successful take-back, including owner count and unattended deadline.
- Hook approval followed by a replayed stdio question for the same call.
- Refusal before quit with confirmation after take-back.
- Lost write acknowledgement, lost hook reply and an ordinary hook connection reset.
- A held invocation executed by the previous build.

## Verdict

The holder remaining independent of Claude's rules is a sound design choice. The hook continues to express refusal or no objection, and the existing holder protocol supplies a useful basis for replay.

The missing guarantees are at the ownership and delivery boundaries. In particular, the current implementation can accept an answer after holder loss, mistake another client's request for evidence of protection, and remove a replacement owner's listener. Those are release blockers for a feature whose main promise is safe unattended execution.

**Verdict: changes needed.**
