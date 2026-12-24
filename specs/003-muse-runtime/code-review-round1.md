# Spec 003 code review, round 1

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-003-code-review-brief.txt` (codex-cli 0.169.0; 164,702 tokens) against 59f54d0 on spec-003-muse. The final answer is recorded below unedited.

```

1. **P2 — Engagement accepts a question that was never asked.** [muse/mod.rs:1546](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/mod.rs:1546)  
   **Input:** Thread `T` has an unsettled prompt `u-1` containing only `q-1`; invoke `thread_question_engaged({threadId:"T", questionId:"u-1/nonexistent"})`.  
   The question suffix is discarded. Tervin sends `userInput/engaged` for `u-1`, disarming its countdown despite no interaction with an existing question. Validate the complete question ID before changing engagement state.

2. **P2 — Repeated question delivery reopens a settled prompt.** [muse/mod.rs:925](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/mod.rs:925)  
   **Input:** Receive `userInput/request` for `u-1/q-1`; receive `userInput/settled {userInputId:"u-1", outcome:"timedOut"}`; receive the original request again; invoke `thread_answer_question` for `u-1/q-1`.  
   The unconditional insertion replaces the settlement with a fresh prompt, so Tervin sends the late answer. Repeated delivery also resets `engaged`, permitting another engagement notification. Preserve settlement and engagement across duplicate requests.

3. **P2 — A second press can erase attribution of the winning human answer.** [muse/mod.rs:1523](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/mod.rs:1523), [muse/mod.rs:942](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/mod.rs:942)  
   **Input:** For an open single-question prompt, issue two answer IPC calls before settlement. Tervin sends commands `c1` and `c2`. Muse accepts `c1`, settles with `outcome:"answered", decidedByCommandId:"c1"`, and rejects `c2` with `-32056`.  
   The second call overwrites `prompt.command` with `c2`. Tervin consequently records the successful human answer as `question.closed`, “answered, unanswered.” Prevent concurrent submissions or retain sufficient command history to recognize the winning answer.

4. **P2 — Unknown approval subjects lack the required raw-backed unclassified event.** [muse/mod.rs:1025](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/mod.rs:1025)  
   **Input:** An `approval/request` with:
   ```json
   {"sessionId":"s-1","approvalId":"a-1","currentRequirementId":{"approvalId":"a-1","sourceIndex":0},"availableChoices":[{"choiceId":"deny","decision":"denied","scope":"once"}],"subject":{"kind":"futureOperation","target":"x","payload":"unread-body"}}
   ```
   Tervin rates it High and emits `permission.requested`, but emits no `runtime.unclassified` and stores no raw pointer for the subject. Passing the body transiently to the arbiter does not preserve it; the arbiter’s rendered summary is also bounded. Keep the complete request behind an unclassified event while retaining the permission gate.

5. **P2 — Unknown items disappear if completion never arrives.** [normalize.rs:348](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/normalize.rs:348)  
   **Input:** Receive:
   ```json
   {"jsonrpc":"2.0","method":"item/started","params":{"item":{"itemId":"i-1","kind":"futureKind","payload":"unread-body"}}}
   ```
   Then stdout closes before `item/completed`.  
   The fallback returns no event and retains no body. The timeline permanently loses the unread item. Preserve unknown items when received rather than depending on a later completion.

6. **P2 — Initial attachments are silently omitted.** [muse/mod.rs:1332](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/mod.rs:1332)  
   **Input:** Launch an explicitly profiled test session with `prompt: Some("Explain this")` and `attachments: [Selection { text: "error E0425" }]`.  
   Startup calls `turn` directly, so Muse receives only “Explain this.” Subsequent messages process attachments through `send_input`; the initial message bypasses that processing, including image refusal. Use the same attachment handling for startup while preserving the requested effort.

Other checks:

- Subject ratings are **not universally monotonic** against rendered shell text: opaque `sudo` is High versus Critical as a command, an exception already accepted in round 2. The shared policy-body extraction preserves existing `evaluate_with` behavior.
- I found no unsolicited approving-answer path through defaults, timeouts, errors, quit, or malformed decision words. Choice matching is exact.
- Question IPC selects the named thread’s session; I found no cross-thread escape. Display sends no engagement.
- Configuration does not upgrade capabilities. The scripted test simulates the session-local Supported transition; it supplies no production or T002 evidence.
- Refused launch arguments have no request-side reentry identified. All three added IPC commands have callers in `api.ts`.

**NO-GO for merging.** Fix the six issues above and add focused regression coverage first. Preserve the unregistered state and T002 launch refusal.

No files changed. This was a source review; I did not run tests or Muse.
```
