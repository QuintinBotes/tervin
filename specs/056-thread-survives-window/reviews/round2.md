# 056: the review of what was built, round 2

Run 2026-12-26 on commit `1d35e0c9` (T001 to T004), with `codex exec --sandbox read-only --ephemeral -m
gpt-6.3-astra -c model_reasoning_effort=high`. **NO-GO.** Its text is verbatim below the table. The brief
allows one review, so the answers here have not been reviewed. Tests are in
`crates/tervin-app/tests/thread_hold.rs` and `thread_hold_codex.rs`.

| Finding | Answer |
|---|---|
| 1 a withdrawn request asked again | Taken in and withdrawn on the reader, live lines too, and only for this Thread. `a_request_codex_withdrew_before_the_quit_is_not_asked_after_it` |
| 2 `CaughtUp` too early | Sent when all is sent and the pipe is empty, read under one lock. An agent that never pauses gets it after 30 s, and 1 covers what comes after. `an_owner_is_caught_up_only_once_what_was_still_in_the_pipe_is_sent` |
| 3 a write after the hand-over | The holder keeps the owner until its lines are in the pipe; the skills are not asked for once leaving. `a_line_still_on_its_way_to_the_agent_holds_up_the_hand_over` |
| 4 a steer that disappears | Anything sent and not answered refuses the detach, its caller gone or not. `a_steer_whose_sender_is_gone_and_a_stop_not_yet_obeyed_stop_the_detach` |
| 5 lost said as ended | For a held agent one task says how it ended; a failed delivery is a diagnostic. `an_answer_that_met_a_lost_holder_does_not_make_it_an_ending` |
| 6 a group still there | `shutdown_and_wait` is an error where the group is not empty or cannot be checked. The holder's report is tested (`what_an_agent_left_running_is_reported_with_its_end`), its way through the adapter is not. **Open:** a Stop that arrives after the agent has already exited by itself does not kill what is left; it is reported |
| 7 a Stop lost across the quit | Refuses the detach (the test named at 4) |
| 8 the end of the output | The reader finishes before the ending is said; an ending counts as told once written; a pipe still open is reported as cut. The cut output has no test |
| 9 an existing file removed | The lock is named from the socket, and what is not a socket is left. `a_file_where_the_socket_would_go_is_left_alone` |
| 10 launches that are not held | A cancelled request is looked at first, so the arbiter is not asked; parameters are kept only for a held agent. By reading: the existing Codex suite passes and has no test of the order |
| 11 order | Numbered as Codex asked, and put on the timeline on the reader. **Open:** which of several is put to the arbiter first is not promised |
| 12 `take_back` too early | Returns once caught up. `a_codex_is_taken_back_as_it_is_and_not_as_it_was_left` |
| 13 the sandbox being applied | Saved. The same test |
| 14 SIGTERM blocked | The mask is put back in the child. `an_agent_is_asked_to_end_by_sigterm_as_it_is_without_a_holder` |
| 15 waits without an end | A refused hand-over fails; one task writes the socket, so no caller waits on it or cuts a message in half. `a_hand_over_the_holder_cannot_take_fails_and_does_not_hang`, `a_holder_that_does_not_answer_a_stop_leaves_the_agent_lost_and_stop_returns` |
| 16 memory | Reads fit what is left of the allowance, writes of one millisecond are one piece, and stderr waits for the replay. After the agent's exit the allowance is twice as large, for what is left in the pipe. **Open:** lines to an agent that does not read, and output the window has not handled, are not counted (T015) |
| 17 a holder left over | An agent nobody took is let go of after 30 s, ended or not. By reading: no test waits for it. **Open:** a held session dropped without a shutdown keeps its agent, as one that is not held does |
| 18 an exit not seen | Waited for the other way, and never reported if that fails too: the holder goes and the agent is lost. By reading |
| 19 the unattended flag | Read with the exit. Times are when the holder read the bytes, and the documents say so |
| 20 offsets | Refused where they go back or past what was sent (the first test named at 15) |
| P3 | The documents and test descriptions are corrected. `a_holder_never_writes_to_its_agent_unasked` is held by the cap's test, which now says so |

Peer identity stays as the review states it: a path and the present ancestry, not a proof of either. What
the later tasks must not assume is in `plan.md`.

---

# Review of spec 056, T001–T004

**NO-GO for landing commit `1d35e0c9` as it stands, even as an unused part.**

The separation between the holder and the adapter is sound. The holder has no policy engine, the protocol distinguishes inspection from ownership, and the adapter preserves a substantial amount of session state. I would keep that design.

There are correctness failures in the handover, termination and approval paths, however. One behavioural change also reaches ordinary Codex launches with `hold: None`.

I reviewed the commit against its parent, the requested specifications, the architecture document, the new tests and fixture, and the relevant existing arbiter and cleanup code. I inspected the installed Rust and Tokio sources where their behaviour mattered. This was a **read-only, static review**. I ran no agents, builds or test suites. `git diff --check HEAD^ HEAD` was clean.

File references below use `app_server.rs` for `crates/agent-runtime/src/codex/app_server.rs`, and `holder.rs` and `hold.rs` for the files in `crates/agent-runtime/src/`.

## P1 — incorrect decisions, lost work or unsafe cleanup

### 1. A withdrawn approval can be asked again and answered

`app_server.rs:1503–1514, 1591–1603, 1843–1857, 2526–2542`

`serverRequest/resolved` removes a request from `held.replay` only. Once replay ends, it removes nothing from `requests.open`. Admission still happens asynchronously in the spawned approval task.

A concrete sequence:

1. Codex asks for command approval 600.
2. The arbiter opens the question.
3. Codex sends `serverRequest/resolved` for 600 while the window is still attached.
4. Tervin quits and successfully detaches.
5. The next window restores 600 and asks the person again.

The resolution was already consumed before the saved byte offset. There is no subsequent resolution to remove the restored request.

The same problem exists if admission has yet to run when the resolution arrives. The new replay test covers withdrawals entirely within the replay buffer. It misses both sequences above.

**Required change:** Serialize request admission and withdrawal on the protocol reader, including live traffic. Retain enough information to prevent an outstanding approval task from admitting or answering a withdrawn request. Check the resolution's Thread identity as well. The current replay removal ignores `ours`.

### 2. `CaughtUp` does not establish that all unattended output has been read

`holder.rs:268–277, 391–417, 626–631`  
`app_server.rs:1319–1321, 1378–1384`

The backlog marker is `inner.end` at `Take`. That is the amount already collected by the holder's stdout reader.

Consider the following:

1. Approval 600 is open at detach.
2. While unattended, Codex prints enough output to fill the holder's 64 MiB allowance.
3. It writes the resolution of 600 into the remaining space in its OS pipe.
4. Tervin takes the agent back.
5. The holder sends the recorded backlog and `CaughtUp`.
6. The resolution arrives after the marker.

The adapter can now ask 600 again, despite Codex having withdrawn it before the take.

This also occurs without reaching the bound if the stdout reader is delayed between reading the pipe and acquiring `inner`.

The byte ordering itself can remain correct throughout this sequence. The incorrect conclusion is that the marker establishes the boundary between unattended and live protocol activity.

**Required change:** Define the marker in terms the holder can establish, and make live withdrawal handling correct regardless of which side of that marker a resolution arrives on. Revisit the absolute promise in D2.

### 3. A write can reach Codex after a successful handover

`holder.rs:322–345, 634–653`  
`hold.rs:636–665`  
`app_server.rs:584–605, 613–644, 650–665, 2498–2523`

The holder accepts `Detach` without checking outstanding writes. Its stdin thread checks `stop`, but does not check whether the connection still owns the agent.

A concrete sequence using the adapter:

1. Codex stops reading stdin.
2. A sufficiently large `turn/steer` fills the pipe.
3. `Shared::write` times out after five seconds. The holder's blocking `write_all` continues.
4. The steer future returns an error and releases `sends`.
5. `detach` and `hand_over` succeed.
6. Codex resumes reading. The previous owner's write completes while nobody owns the agent.

The timed-out write has an unknown outcome. Nothing records that uncertainty as a reason to refuse the detach.

There is a second route through `read_skills`. Its task never acquires `sends`, and can issue `skills/list` after `leaving` is set. The test helper explicitly removes those messages from its observations.

**Required change:** Give the holder a write barrier that must be satisfied before accepting `Detach`. A timed-out, cancelled or otherwise uncertain write must prevent a clean handover until reconciled. Include internally initiated requests in the adapter's handover accounting.

### 4. A cancelled or timed-out steer can disappear from the timeline

`app_server.rs:613–644, 2089–2114, 2498–2523`

The new `sends` lock tracks the lifetime of the calling future. It cannot establish that the RPC has settled.

1. Send `turn/steer` and let the holder confirm the write.
2. Drop the caller's future before Codex acknowledges it.
3. Detach and hand over.
4. Codex acknowledges the steer.

The prompt event is emitted only after the response. The future responsible for that event has gone. The restored adapter has no corresponding pending request.

A 60-second response timeout produces the same outcome, with the additional detail that `request` removes the pending entry.

The new test at `thread_hold_codex.rs:385–412` keeps the steer future alive until acknowledgement. That proves a narrower guarantee.

**Required change:** Track the RPC independently of its caller, or make an unresolved or uncertain RPC disqualify the session from detachment.

### 5. A lost holder can produce a false statement that the session ended

`app_server.rs:495–524, 1168–1201, 1974–1981, 2360–2383`

There are competing paths for reporting an ending.

1. An approval is being delivered.
2. The holder disappears before `Wrote`.
3. `Link::write` returns an error.
4. `delivery_failed` emits `ThreadFailed` with the sentence that the session was ended.
5. `terminate` sets `stopped`.
6. `watch_held` can suppress its `End::Lost` event because `stopped` is now true.

The agent may still be running. Even if `watch_held` wins the race and publishes `Disconnected`, the failure event can follow it.

The interrupt escalation has a related problem. It emits “Tervin ended its process” before attempting termination or observing any exit.

**Required change:** For held sessions, give one observer authority over process endings. A failed delivery is a diagnostic about delivery. Report termination only once it has been observed, and preserve loss through shutdown and escalation races.

### 6. `shutdown_and_wait` discards evidence that the process group is still present

`holder.rs:442–470, 486–494`  
`app_server.rs:1184–1188, 2592–2595`  
`crates/tervin-app/src/work.rs:4623–4637`

The holder calculates `Ended.left`. The adapter converts every `End::Exited(_)` into `Ok(())`, losing that information.

A concrete sequence:

1. Codex starts a command in its group that continues running.
2. Codex exits on its own while that command remains.
3. `read_ending` observes `stop == false`, so it does not kill the group.
4. The holder reports `left == true`.
5. The app later calls `shutdown_and_wait` and receives success.

The existing isolated-worktree retirement path already acts on that success.

There is also a race where Stop or owner loss arrives after `read_ending` has sampled `stop` but before the holder finishes. `supervise` sees `exited == true` and skips the group kill.

Finally, `killpg(group, 0) != 0` is treated as absence without distinguishing an inability to check.

**Required change:** Preserve the group observation through the runtime interface. Return unconfirmed cleanup when the group remains or cannot be checked. Coordinate the final group decision with the reaper before relinquishing the leader's identity.

### 7. A late interrupt can be abandoned across a quit

`app_server.rs:2349–2384, 2543–2561`

1. The person interrupts a turn.
2. Codex acknowledges `turn/interrupt` but continues executing.
3. Tervin detaches within the five-second escalation grace.
4. The escalation task sees `leaving` and returns.
5. The next window restores the active turn without restoring the outstanding interrupt or its deadline.

The person's Stop can consequently become an unattended running turn.

The comment at line 2363 explicitly transfers responsibility to the next window, but no state transfers that responsibility.

**Required change:** Refuse detachment with a pending interrupt, or transfer an enforceable termination deadline. The former is substantially simpler for slice 1.

### 8. The holder can discard the end of the output stream

`holder.rs:280–285, 440–470, 495–502, 535–555`  
`hold.rs:603–613`  
`app_server.rs:1179–1183`

Three separate deadlines undermine the final-output guarantee.

- The reaper waits at most one second for `out_closed`, then proceeds even if stdout remains open.
- Stop allows at most one further second for the connection to deliver the ending.
- The adapter waits two seconds for its protocol reader, then publishes the ending regardless of whether that reader finished.

For example, let a group member retain stdout and print a final line after the leader exits and the holder's settlement waits expire. The holder can publish `Exited` first. The client breaks its read loop at `Exited`, so the later line never reaches the adapter.

Another case is a large backlog with a slow adapter. The client may have received every frame but the adapter can publish `ThreadFailed` before it finishes processing those frames. Later events can overwrite the ending in the host's state drain.

There is an additional race at `holder.rs:282`: `told_end` becomes true when the frame is selected, before `write_all` succeeds. The supervisor can exit during that write.

**Required change:** Separate process-exit observation, stream completion and delivery completion. A bounded fallback needs an explicit incomplete-output result. It cannot silently certify the complete stream.

### 9. An invalid socket destination can destroy an existing file

`crates/tervin-app/src/main.rs:45–50`  
`holder.rs:111–125`

The new CLI mode is reachable in the built binary even though the app never sets `LaunchConfig.hold`.

With a valid lock destination and a socket destination that happens to be an existing regular file, `start` removes that file before attempting the bind. It performs no check that it is removing a stale holder socket.

A socket naming collision between otherwise independent holders is also unsafe because the lock and socket names are supplied independently.

**Required change:** Establish ownership of the socket name and directory, refuse unexpected existing entries and bind cleanup to the socket this holder actually created.

This is one reason the unused status is insufficient to justify landing the current commit.

## P2 — observable regressions, hangs and incorrect state

### 10. `hold: None` changes approval cancellation behaviour

`app_server.rs:1843–1855, 1953–1962`  
Parent `app_server.rs:1414–1419`  
`crates/tervin-app/src/state.rs:4825–4830, 4971–4986`

The old `tokio::select!` used Tokio's default polling order. The new one is `biased` and always polls `arbiter.decide` first, including unheld sessions.

Consider an approval admitted just before an interrupt removes it. At the next poll, cancellation is ready. The new code nevertheless polls the arbiter first. That first poll can enqueue an audit record and initiate other work before cancellation wins.

Previously cancellation could win without polling the arbiter.

The request lock still prevents two successful answers, so this is not evidence that an unheld command receives two decisions. It is an observable change in the work and audit side effects undertaken for a cancelled request.

The newly retained full request parameters also increase memory use on ordinary launches.

**Required change:** Preserve the previous selection behaviour and request storage on the unheld path. Restrict the added handover semantics to held sessions.

### 11. The approval ordering claim exceeds the implementation

`app_server.rs:1378–1384, 1591–1603, 2526–2542`

Send two approval requests with ids 900 and 100, in that order, then detach while both are open.

The saved list sorts them as 100, 900. On restore, each is put into a separately scheduled task. Even increasing ids do not guarantee arbiter admission order on a multithreaded runtime.

The same scheduling issue means a later ordinary notification can reach the timeline before the replayed request that preceded it.

**Required change:** Preserve the reader's sequence explicitly. Serialize admission and timeline publication, leaving only the wait for the person asynchronous.

### 12. `take_back` returns before replay completes

`app_server.rs:1052–1056, 1233–1294, 1378–1384, 2287–2303`

Suppose the saved state contains active turn A, and the unattended output contains its completion.

`take_back` starts the reader and immediately returns a usable session. A prompt submitted before that completion is processed can be classified as a steer into A. Similarly, a status query can report the saved waiting or running state before the relevant withdrawals and completions have been read.

There is no public readiness indication that T007 can await.

**Required change:** Establish a replay completion barrier for callers, including the host's restoration of commands in flight. Prevent input and announcements based on stale state until that barrier completes.

### 13. The sandbox being applied is omitted from the saved state

`app_server.rs:216–234, 1258–1275, 1487–1490, 2143–2179, 2543–2561`

The plan explicitly lists `applying`. `Saved` does not contain `applying_mode`.

1. Change permission mode.
2. Start a turn carrying the new sandbox policy.
3. Let Codex answer `turn/start` before it sends `turn/started`.
4. Detach in that interval.
5. Replay `turn/started`.

The restored adapter has neither the pending mode nor the applying mode. It continues reporting the old sandbox even though the turn requested a different one.

**Required change:** Save and restore `applying_mode`, with a test that places the handover between the RPC response and notification.

### 14. The agent inherits the holder's blocked SIGTERM mask

`holder.rs:126–142`

The comment that `Command` clears a child's signal mask is incorrect for the installed Rust 1.97.1.

I checked the installed standard-library source, `std/src/sys/process/unix/unix.rs:352–353, 727–728`. Both execution paths deliberately inherit the signal mask.

An agent that relies on ordinary SIGTERM delivery, and commands inheriting its mask, therefore behave differently when launched under the holder. A subsequent SIGTERM can remain pending.

The holder's own SIGKILL escalation is unaffected.

**Required change:** Restore the intended signal mask in the child before execution and check the holder's signal setup for errors.

### 15. A refusal or stalled socket can leave operations waiting indefinitely

`hold.rs:580–613, 631–665`  
`holder.rs:524–585, 661–662`  
`app_server.rs:1168–1175, 2498–2523`

Two concrete paths:

- Give `hand_over` a host JSON value nested beyond the JSON reader's recursion limit while still well below 64 MiB. The holder cannot decode the control message and sends `Refused`. The established client's reader ignores `Refused`. `detach` waits for `Detached` while the holder continues waiting for another message.
- Suspend a holder while an owner is writing a large frame. Once the socket buffer fills, `Link::send` waits with the write mutex held. `watch_held` awaits `link.stop()` before starting its ten-second ending timeout. The ending timeout therefore does not bound that wait.

A cancelled `write_all` is an additional concern. A partially written frame followed by another frame can leave the receiver waiting for the remainder of the first frame.

**Required change:** Make terminal protocol refusals fail outstanding operations. Bound complete operations, including acquisition of the writer and transmission. Treat interrupted frame transmission as a broken connection.

### 16. The holder's memory use is not bounded by the documented allowance

`holder.rs:169–180, 258–267, 322–343, 391–417`  
`hold.rs:575–588`

The 64 MiB limit is a count of retained stdout payload bytes.

- A read can exceed the remaining allowance by almost 64 KiB.
- Once `exited` is set, the reader temporarily ignores the allowance. A surviving output producer can keep adding bytes.
- Numerous small reads allocate a separate `Chunk` and `Vec` for each one.
- The stdin queue and client piece queue are unbounded.
- A continuous stream of stderr takes priority over stdout and `CaughtUp` whenever stderr is nonempty.

For example, a busy stderr producer alongside a slow replay consumer can continue feeding the client's unbounded channel while postponing replay completion. The stdin queue can also grow while the agent is not reading.

**Required change:** Bound the actual queues, provide fairness between streams and account for retained allocations. T015 should measure pathological output as well as an idle holder.

### 17. An untaken holder can remain indefinitely after its agent exits

`holder.rs:495–520`

1. Start a holder.
2. The launch goes away before `Take`.
3. The agent exits before the untaken deadline.
4. `inner.ended` becomes `Some`, while `leave` remains false.

The untaken timeout condition explicitly requires `ended.is_none()`. Consequently the holder keeps its socket, lock, output and process indefinitely despite having no owner and no handed-over state.

A related lifetime problem occurs if the app drops a held `AppServerSession` without explicitly shutting it down. The reader and watcher retain `Shared` and the link, so dropping the public session does not itself close the ownership connection.

**Required change:** Distinguish an ending owed to a detached owner from an abandoned initial launch. Define cleanup for a dropped session while its runtime remains alive.

### 18. An exit observation failure is treated as an exit

`holder.rs:424–471`

Any `waitid` error except `Interrupted` breaks the loop and sets `exited = true`. A subsequent `child.wait()` failure is discarded using `.ok()`, and the holder still constructs `Ended`.

For example, if `waitid` returns a non-interruption error while the child remains alive, the normal Stop escalation is disabled by the premature `exited` flag. The subsequent blocking wait may never complete.

The failure of a process observation needs its own outcome. It must not be used as evidence that the process exited.

### 19. The reported unattended flag and timestamps can be wrong

`holder.rs:409–416, 440–447`  
`app_server.rs:551–556, 1329–1371`

The exit timestamp is sampled before the settlement wait. `unattended` is sampled after that wait.

An agent can exit while detached, an owner can take it during the settlement interval, and the resulting `Ended` can say it was attended. The inverse is possible too.

The output timestamps are holder collection times. Bytes that waited in a full pipe acquire a later time. The oversized-line diagnostic and final unterminated line also bypass the normal `printing(at)` path.

**Required change:** Sample ownership with the exit observation. State the actual provenance of output timestamps and apply it consistently.

### 20. The protocol accepts incoherent acknowledgement offsets

`holder.rs:232–247, 644–653`  
`hold.rs:649–665`

There is no validation that `through` is monotonic or that the caller has actually been sent those bytes.

For example, acknowledge through byte 1000, then detach through byte 900. The holder has already freed bytes 900–999, yet the next `Taken` advertises 900.

The current adapter ordinarily generates coherent offsets. The public protocol itself does not enforce its central invariant.

**Required change:** Validate acknowledgements against the previous acknowledgement and the connection's delivered range. Reject invalid transitions without freeing output.

## P3 — documentation, contracts and test evidence

These are additional discrepancies beyond the behavioural findings above.

| Location | Claim needing correction |
|---|---|
| `spec.md:5–7` | “Documents only; nothing is built” is stale. |
| `spec.md:16–18, 86–87` | The holder does not interpret the agent protocol, but it does read output and deserialize handed-over JSON. It also creates a lock and socket. |
| `spec.md:102–105` | A failed or timed-out detach operation can still mean the holder committed `Detach`. The plan correctly recognizes this ambiguity. |
| `spec.md:119` | The current isolated-worktree retirement path already calls `shutdown_and_wait` for non-Task sessions. See `work.rs:4623–4629`. |
| `spec.md:136–138` | The holder locks a separate file beside the record. The record itself is future work. |
| `plan.md:20–22` | The holder accepts a supplied socket path. The stated Thread-derived naming scheme is not implemented here. |
| `plan.md:42–51` | The promises about write delivery, the final output byte and closure before escalation need the qualifications in findings 3, 8 and 15. |
| `plan.md:65–66` | The capability is deferred to T010, as the opening paragraph correctly states. |
| `plan.md:70–84` | The implementation does not settle every RPC, synchronously finish replay before returning, preserve request order, or save `applying_mode`. |
| `plan.md:86–90`, `reviews/round1.md:12` | The review response promises `decide_reporting`. The implementation plan subsequently reverses that decision. Waiting for the adapter's task provides no delivery report to the arbiter. |
| `plan.md:94–96` | Writing the record after launch cannot be called lossless. `open` can send the initial prompt before returning, and cleanup can fail. |
| `tasks.md:27, 30–34` | The unattended duration is a production argument. The separately named `a_holder_never_writes_to_its_agent_unasked` test is absent. A shorter stdin assertion exists in the cap test. |
| `docs/ARCHITECTURE.md:1698–1717` | The claims about guaranteed termination, complete output, loss reporting, peer identity and on-disk state exceed what the current implementation establishes. |
| `holder.rs:113–125` | Creation mode `0600` does not establish that an existing lock file is empty and already has those permissions. |
| `holder.rs:126–127` | The signal-mask comment is false, as described in finding 14. |
| `holder.rs:496, 566–567` | Selecting a frame does not establish delivery. Checking before allocating its body does not mean a connection has consumed no resources. |
| `hold.rs:407–408` | `Err(None)` can also result from `NotFound` while preparing the lock or socket. It does not uniquely establish that the agent executable is missing. |
| `runtime.rs:1593–1595` | The trait promises that nothing more is sent after detach. `shutdown` can still call `cancel_open`, and internal sends are not all covered by the guard. |
| `thread_hold.rs:235–247` | The lost-ack test does not establish that the acknowledgement was lost. It ignores whether the one-millisecond timeout completed normally. |
| `thread_hold_codex.rs:125–132, 212–232, 249–273` | The peer log filters out `skills/list`. Assertions that nothing was sent cannot prove literal silence. |
| `thread_hold_codex.rs:319–342` | The comment claims no intervening working state, while the assertion permits one. |
| `thread_hold_codex.rs:433–448` | Observing one `Disconnected` event does not establish the absence of an earlier or subsequent `ThreadFailed`. |

### Peer identity — point 6

`hold.rs:299–324, 335–403, 477–485, 556–570`  
`holder.rs:76–79, 566–586`

I reviewed the defensive checks and the evidence supporting the documented identity claims. I did not develop or test ways to bypass the attachment check.

The implementation checks an audit-token-derived executable pathname against the configured client pathname and walks the current parent chain. It rejects unreadable results and refuses unsupported platforms.

The documentation should distinguish those observations from a guarantee of executable-file identity, historical ancestry or the identity of the writer of each individual message. The program permitted to attach is also a launch parameter.

On the client side, `look` returns a holder PID, but `take` opens another connection and discards its returned PID. The runtime has no expected recorded holder identity to compare at acquisition. That remains an important integration requirement for T007–T009.

I would keep Q5 unresolved and make no stronger attachment claim on the present evidence.

## What checked out

| Requested point | Result |
|---|---|
| **1. Unheld launches** | The executable, arguments, environment removals, sandbox choice, handshake, fallback, direct pipe writes, line handling, stderr collection and direct-child reaper are preserved in the code I compared. The reaper body matches the parent. Approval polling is the exception in finding 10. |
| **2. Byte continuity** | The ordinary stdout cursor arithmetic is sound. Partial lines retain their starting offset, partial chunks are trimmed correctly, and the oversized-line `dropping` state survives detachment. Incremental acknowledgements allow a line longer than 64 MiB to be discarded without waiting for its newline. The exceptional paths in findings 2, 8, 16 and 20 remain. |
| **3. Approval delivery** | The request mutex protects ordinary settlement against a competing cancellation. A successfully delivered approval is removed from the open list, and a restored open approval suppresses its second timeline row. Open MCP forms refuse detach. The stronger guarantees fail under the races above. |
| **4. Ownership** | `Hello` is non-owning. Ordinary competing `Take` and Stop requests are refused. The accepted `Detach` transition clears ownership before its acknowledgement, so a lost acknowledgement need not undo the handover. Normal owner EOF requests termination. |
| **5. Loss versus exit** | The uncomplicated holder-loss path produces `Disconnected`, and `Process::now` preserves an unreadable kernel observation as `Unknown`. Concurrent delivery failure and cleanup paths need correction. |
| **6. Peer checks** | The intended refusal checks are present. The stronger identity guarantees remain unverified. |
| **7. Locks and hangs** | I found no ordinary circular lock dependency in the holder's single-mutex design. Blocking socket and pipe writes occur outside that mutex, the condition-variable waits recheck predicates, and an independently blocked stdin writer does not prevent the supervisor from escalating. End-to-end waits and queue bounds still have the failures above. |
| **8. Documentation** | The current architectural scope is correctly described in the plan's introduction and the unchecked tasks. Several individual guarantees and test descriptions need narrowing. |

The normalizer restoration also preserves the Codex session, cost attribution, hook history, token count, unclassified count and raw sequence counter. I found no new raw-pointer reuse on the intended same-Thread take-back path.

## What T005–T011 must not assume

| Task | Assumptions to avoid |
|---|---|
| **T005 — quit, audit and storage** | `detach()` does not establish that every decision reached the pipe, every RPC settled, or every event was stored. Dropping the current arbiter future still has the existing unanswered-audit behaviour. The host needs a real delivery acknowledgement, a gate spanning resolution and delivery, persistence failure tracking, and a distinct handover withdrawal outcome. |
| **T006 — current rules** | Replayed approvals are not guaranteed to be current or still open. Fresh rules, withdrawal reconciliation and approval-time revalidation all remain necessary. The current `decide` interface supplies no delivery report. |
| **T007 — record and take-back** | A returned session is not necessarily caught up. Its active turn and permission mode may be stale. Restore host state before processing dependent events. Establish the record before the initial prompt and preserve it across uncertain detach outcomes. |
| **T008 — loss and Stop** | `shutdown_and_wait() == Ok(())` does not establish an empty process group. A dead leader does not establish a safe checkout. A delivery failure, disconnected socket or timeout does not establish an exit. |
| **T009 — exclusion** | A successful earlier `look` does not establish the identity of a later acquisition. Lock ownership, process identity, Thread identity, session identity and worktree exclusion need to be checked together. |
| **T010 — capability and Settings** | A configured hold does not establish a held session. Use the actual runtime result, retain the first-slice eligibility restrictions, keep the setting off, and wait for Q5. No `Supported` claim before the live observation. |
| **T011 — presentation** | `Disconnected` alone does not distinguish holder loss from Codex closing its Thread. Replay must finish before reporting restored state. Preserve the difference between turn completion, agent exit and a loss of observation. |

## Landing decision

Keeping T005–T016 out of this commit is reasonable. I have not counted their absence as an implementation defect.

I would require the ordinary-launch regression fixed, the exposed holder startup made safe against unintended file removal, and the P1 handover and termination invariants established with deterministic scripted tests before accepting T001–T004 as complete. The remaining P2 issues should either be corrected or explicitly tracked as prerequisites to integration.

**NO-GO for landing the current diff as an unused part.**
