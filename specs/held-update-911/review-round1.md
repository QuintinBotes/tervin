# The review of the built diff, round 1

Run 2026-12-28 on `f18a9d34..506104bb`, with `codex exec --sandbox read-only
--ephemeral -m gpt-6.3-astra -c model_reasoning_effort=high`. **NO-GO.** Its text is verbatim below the table. The
brief allows one review, so the answers have not been reviewed. Tests are in `crates/tervin-app/tests/`.

| Finding | Answer |
|---|---|
| 1 a state taken in the wrong form | Introduced, fixed. A `Take` names how often the agent had been taken, checked by the holder as it gives it. `a_holder_refuses_what_another_build_says_that_it_does_not_know_and_goes_on` |
| 2 another owner's take counted as ours | Introduced, fixed by taking the counting out: a state is read before the take, so nothing is given back |
| 3 a refusal that reads stderr and starts the 24 hours again | Introduced, fixed the same way. `an_agent_whose_state_cannot_be_read_is_never_owned` |
| 4 a take-back given up on goes on reading | There before, fixed: dropping it stops the agent, which is what was said. `a_take_back_that_is_given_up_on_ends_the_agent` (`thread_hold_codex.rs`) |
| 5 "left as it was" with nothing to show for it | There before, fixed: the holder is asked again. `an_agent_whose_holder_goes_quiet_while_it_is_taken_is_not_said_to_be_as_it_was` |
| 6 an unknown `null` | Introduced, fixed. `what_this_build_does_not_know_of_an_agent_leaves_it_held_and_whole` |
| 7 form 0 | Introduced, fixed. `a_holder_of_another_protocol_or_state_is_asked_for_nothing_but_can_be_stopped` |
| 8 unknown fields in a recorded process | Introduced as a promise, answered by the plan and the type: those three fields are all there will be |
| 9 a conversation being shortened | There before, fixed: it is in the state. `what_an_older_build_left_with_an_agent_is_read_whole` |
| 10 the warning in Settings | Introduced, fixed: an older one may not know that the agent is there |
| 11 no measurement | It was still being taken when the review ran; it is in `docs/PERFORMANCE.md` |
| Unknown message from a holder | Kept as the plan says: it ends the connection, which ends the agent. A holder whose protocol is known sends none |

---

# Review of `f18a9d34..HEAD`

**NO-GO.** The ordinary handover looks sound, but the compatibility checks have gaps that can lose state, conceal an intervening owner, or change an agent that should have been left untouched.

I reviewed the diff against the plan, D2–D5, the implementation and the integration tests. This was a read-only review. I did not run the tests.

## P1 findings

### 1. An unknown state can be taken under the wrong format

**Introduced** — `crates/agent-runtime/src/hold.rs:710–719`, `holder.rs:748–772`

`Hello` establishes the state format. `Take` checks only the protocol. Nothing binds the state returned by `Take` to the state described by `Hello`.

Concrete sequence:

1. Build A receives `Welcome` with protocol 2 and state format 1.
2. Build B takes the agent, then detaches with format 2, using the same socket protocol.
3. Build A sends its already prepared `Take { protocol: 2 }`.
4. The holder accepts it and returns B's state without its format.

If format 2 changed a field's meaning while retaining its representation, `read_whole` succeeds and A interprets it incorrectly. If validation fails, `give_back` writes B's state back labelled **format 1**.

The holder should check the expected state format and ownership generation atomically with granting ownership.

### 2. A failed take can erase evidence that another process owned the agent

**Introduced** — `crates/tervin-app/src/holds.rs:1105–1108, 1164–1176`

`given_back` infers that this app took and returned the agent from an increase of exactly one in the owner count. It has no evidence identifying that owner.

Concrete sequence:

1. The record and holder both say five owners.
2. This app begins taking the agent back.
3. Another client takes it first. This app's `Take` is refused.
4. The other client detaches before `given_back` looks.
5. `given_back` sees six owners and nobody attached, and writes six into the record.

The next app reports no intervening owner. The warning D5 relies on has disappeared.

This also rewrites the complete record from a stale snapshot, potentially overwriting changes the other app made. Only count an ownership transition this connection actually received and successfully returned.

### 3. Refusing an unknown state can discard diagnostics and extend the unattended lifetime

**Introduced across builds, using existing holder behaviour** — `crates/agent-runtime/src/codex/app_server.rs:1328–1338`, `holder.rs:364–372, 760–772, 829–833`

The app becomes the real owner before validating the state. Returning it through an ordinary detach has observable consequences.

Concrete sequence:

1. A newer build leaves an agent with an additional state field.
2. The agent writes an important diagnostic to stderr while unattended.
3. An older compatible-protocol build takes it.
4. The holder sends and drains stderr while the app validates the state.
5. Validation fails. The app drops the received pieces and gives the state back.

The next compatible build cannot recover that diagnostic. Additionally, `hand_over` resets `alone` to the current time. Attempting an incompatible take after 23 hours gives the agent another 24 hours.

The holder needs a provisional take or a genuine rollback operation that preserves its original unattended deadline and unread output.

### 4. A timeout after ownership is granted can leave an unregistered agent consuming output

**Pre-existing** — `crates/tervin-app/src/holds.rs:1102–1115`, `crates/agent-runtime/src/codex/app_server.rs:1122–1126, 1371–1375, 1454–1457`

The 60-second timeout drops the `take_back` future. By then the reader and watcher may already be independently spawned tasks, each retaining the shared session and its connection.

Concrete sequence:

1. The holder grants `Take`.
2. It stalls before sending `CaughtUp` for more than 60 seconds.
3. The app clears its registration and says it let go of the agent, which ends it.
4. The holder becomes responsive again.

The detached Rust tasks can continue reading and acknowledging output through `Done`, although the receiver that would persist the events has been dropped. The holder can still have an owner and the agent can still be running.

Cancellation must explicitly terminate or release the acquired session and its tasks. The current timeout does neither reliably.

### 5. A lost holder during take-back can be reported as safely held

**Pre-existing, with a new occurrence in `give_back`** — `crates/agent-runtime/src/hold.rs:693–696, 724–727`, `crates/tervin-app/src/holds.rs:999–1003, 1105–1108`

Concrete sequence:

1. A holder answers the initial look.
2. It dies after accepting `Take`, or while the app is returning an unreadable state.
3. The socket operation fails.
4. `one` returns `Standing::Kept` and appends “Its agent is left as it was.”

`give_back` discards both errors and an unconfirmed detach. The app has no basis for that sentence. A timed-out `Take` can also close a connection after ownership was granted, causing the holder to end the agent.

Recheck the recorded holder after ambiguous failures and distinguish confirmed refusal, confirmed return, and loss of contact.

## P2 findings

### 6. Unknown fields whose value is `null` are silently accepted

**Introduced** — `crates/agent-runtime/src/hold.rs:239–246`

The missing-field comparison explicitly ignores an input value of `null`.

Add `"new_policy": null` to the fixture's `/0/normalizer`, `/1/plain/block`, or a record's `launch`. Deserialization ignores it, serialization omits it, and `left_out` reports success.

That violates the plan's rule covering unknown fields at any depth. The existing test uses `json!(1)` and misses this case.

Known optional fields that omit nulls need to be distinguished from genuinely unknown fields.

### 7. State format zero is treated as supported

**Introduced** — `crates/agent-runtime/src/hold.rs:210–223, 713`

A protocol-2 holder advertising `"format": 0` passes `out_of_reach`, although the only defined state format is 1. A missing format is also silently substituted with the current format.

A protocol-2 holder can currently accept a detach with format zero. Give it otherwise valid state and the next app will take it.

Check membership in explicitly supported formats. Allow an absent format only for the initial acquisition where no state has ever been left.

### 8. Unknown fields inside recorded process identities are lost

**Introduced compatibility gap** — `crates/tervin-app/src/holds.rs:58–75`, `crates/agent-runtime/src/hold.rs:75–80`

`Record::more` preserves unknown top-level fields only.

Add `"generation": 7` inside the record's `holder` object. `Process` silently discards it during deserialization. The next record write removes it permanently.

The plan promises preservation of unknown record fields. Either freeze the nested identity objects explicitly or preserve their extensions too.

### 9. A handover forgets an active context-shortening operation

**Pre-existing** — `crates/agent-runtime/src/codex/app_server.rs:220–239, 1353, 2239–2254, 2527–2539`

The diff carries the normalizer's `compacted` marker, but the adapter's separate `compacting` guard is still reset to `None`.

Concrete sequence:

1. Codex acknowledges `thread/compact/start`.
2. Tervin quits before Codex announces the corresponding turn.
3. The updated app takes the agent back immediately.
4. A prompt is submitted.

The new session can start another turn alongside the shortening operation. If the shortening turn has already started, it can instead steer the prompt into that turn.

The existing `compact-waits` scenario in `codex_app_server.rs:2298` is a good starting point for a handover regression test.

### 10. Settings removed the warning about builds that predate hold records

**Introduced** — `ui/src/lib/strings.ts:4125`

D5 explicitly requires warning against opening an older Tervin because a build predating hold records can start another agent in the same worktree.

The replacement sentence says an older build may only be able to stop the agent. That describes protocol-aware older builds. It omits the separate risk from builds that know nothing about held agents.

Keep both distinctions in the Settings copy and its test.

## P3 finding

### 11. T015 is marked complete without the promised measurements

**Introduced** — `specs/056-thread-survives-window/tasks.md:84–85`, `crates/tervin-app/tests/thread_held.rs:1561`

The benchmark exists, but `docs/PERFORMANCE.md` contains no holder measurements or instructions for `TERVIN_MEASURE_HOLD`. The diff does not modify that document.

Record the results or leave T015 unchecked.

## Assessment against the six properties

| Property | Assessment |
|---|---|
| 1. No unattended answers, fresh approval | **Pass on the ordinary path.** The holder has no decision logic. Replayed approvals use `HumanOnce`, and old grants cannot answer them. |
| 2. Unknown forms refused unchanged, Stop remains available | **Fail.** Findings 1, 3, 6, 7 and 8. The frozen Stop exchange itself looks correct. |
| 3. Lost is never an exit | **Partial.** The established connection correctly distinguishes `End::Lost`. Take-back failures can make unsupported claims about whether the agent remains held. |
| 4. Exactly-once events on normal handover | **Pass on the ordinary path examined.** The byte cursor, partial-line handling, ordered saved sets, pending approvals and carried Blocks fit together. Finding 4 breaks this outside the ordinary path. |
| 5. Peer identification | **Pass against the stated plan.** Recorded connections check the kernel peer PID and recorded start time on the same connection. The holder retains its program-path and ancestry checks. Finding 2 separately weakens the ownership warning. |
| 6. Other `isolation::read_process` callers | **Pass.** The extraction preserves the PID conversion, kernel errors, zombie handling, short-read handling, executable lookup and UTF-8 handling. The non-macOS result is unchanged. |

One contract discrepancy also needs an explicit decision. `specs/held-update-911/plan.md:32` permits an unknown message **from** a supposedly compatible holder to end the connection and agent. Property 2, as stated in the review request, is stronger. The implementation retains the plan's existing behaviour.

The most important design change is to make acquisition conditional and reversible. Compatibility validation currently happens after ownership has already changed, and the proposed rollback is an ordinary detach with side effects. That accounts for several of the blocking findings.

**NO-GO**
