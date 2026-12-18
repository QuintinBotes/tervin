# Spec 033 design review: acp-v2-gate, round 1

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate.txt` (codex-cli 0.169.0; 143,180 tokens) against 217de553 on wave-3-protocol-currency-2. The final answer is recorded below unedited.

```

**NO-GO for starting the ACP 2 implementation.** D5’s two proposals close the automatic-allow path, but the plan still permits a wider approval than the person gave, preserves false gate attribution, and promotes capabilities on insufficient evidence.

This was a static, read-only review. I changed no files, ran no tests, and made no network calls. ACP 2 findings below describe what would happen if the plan retained the cited existing code.

The decision references are to [us2-gate.md](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us2-gate.md).

| Decision | Verdict | Reason |
|---|---|---|
| D1 | **GO** | Carrying the profile value through both launch paths is sound. Enforce the implemented-version check in the common ACP start path, before `initialize`, so hand edits, Settings and Tasks share it. |
| D2 | **GO** | The accepted version must select every subsequent branch. Store it before publishing `negotiated = true`; record requested and accepted separately. |
| D3 | **GO** | Rejecting hosted file/terminal methods under accepted version 2 preserves the execution boundary. The initial capability offer necessarily follows the requested version; subsequent dispatch follows the accepted version. |
| D4 | **GO with changes** | Make parsing explicitly version-selected. The ordered list currently includes `params.toolCall`, while the next sentence excludes that fallback under 2. Remove that ambiguity. |
| D5 | **NO-GO** | Both proposals are needed, but they do not repair the option fallback, timeline rating, lost request title, or decision-time cwd. |
| D6 | **NO-GO** | Use `cancelled` for every version 2 refusal. Preserve person-denied, policy-denied and unanswered as distinct local records. |
| D7 | **GO with changes** | The turn-boundary decision is sound. Version-select every prompt-result path, including errors, and update the runtime’s existing concurrency capability sentence. |
| D8 | **NO-GO** | `ProviderNative` on one new event does not remove the existing normalizer’s Tervin attribution. “No preceding request” also does not establish that a pending call ran. |
| D9 | **GO with changes** | The MCP and resume decisions are sound. Include version-specific initialization parsing, resume eligibility, `resume_id` and capability explanations; changing only the RPC method leaves v1 checks behind. |
| D10 | **NO-GO** | Silence and generic status agreement do not demonstrate that the answer controlled execution. A monotonic `answered` boolean cannot represent a later contradiction. |
| D11 | **GO with changes** | The proposed distinction is right, but update `permissions()` and runtime capability sentences too. State that v1 confinement applies to hosted file requests, not generally to everything a subprocess can reach. |
| D12 | **GO** | Re-reading before code is appropriate. Semantic changes must reopen affected decisions even when field names remain unchanged. No re-verification was performed in this review. |

The findings are:

1. **P1 — A once-only approval can select `allow_always`.**

   **Plan:** D5, [line 52](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us2-gate.md:52): “`allow_always` is never picked … unchanged.”

   **Input:** In an accepted v2 session, the agent sends:

   ```json
   {
     "jsonrpc": "2.0",
     "id": 7,
     "method": "session/request_permission",
     "params": {
       "sessionId": "s",
       "title": "Run pwd",
       "subject": {"type": "command", "command": "pwd", "cwd": "/p"},
       "options": [
         {"optionId": "all", "name": "Always allow", "kind": "allow_always"},
         {"optionId": "no", "name": "Reject", "kind": "reject_once"}
       ]
     }
   }
   ```

   The person approves **Once**. `HumanOnce` returns `Allow`, but [acp/mod.rs:1689](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:1689) finds no non-always allowance and [line 1690](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:1690) falls back to `all`. Line 1702 sends that selection.

   This grants the agent an approval scope the person did not give. It also occurs under v1. Remove the fallback to always-options; an unavailable once-only option must cancel. A rejection must likewise never silently become `reject_always`.

2. **P1 — D8 can still attribute an unasked edit to Tervin’s gate.**

   **Plan:** D8, [lines 91–95](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us2-gate.md:91): an unknown update creates the call; the unasked action gets `ProviderNative`.

   **Input:** After negotiating 2, the agent sends a `session/update` containing:

   ```json
   {
     "sessionUpdate": "tool_call_update",
     "toolCallId": "e",
     "kind": "edit",
     "title": "Edit src/a.rs",
     "rawInput": {"path": "/p/src/a.rs"},
     "status": "completed"
   }
   ```

   There was no permission request. If D8’s upsert feeds the existing tool lifecycle, [normalize.rs:358](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/normalize.rs:358) emits `PatchApplied`, and [line 372](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/normalize.rs:372) assigns `DecisionAuthority::Tervin`. The analogous command-start branch sets `risk.enforceable = true` at line 213.

   An additional native-authority `permission.granted` event does not override those claims. D8 must specify authority and enforceability for **every event produced by the action**, using correlated permission evidence rather than ACP membership.

3. **P1 — D10 can show a proven gate after a refusal that did not stop execution.**

   **Plan:** D10, [lines 114–116](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us2-gate.md:114): a denial agrees with `cancelled`, `failed`, “or no update before … `idle`.”

   **Concrete sequences:**

   - Tervin denies call `x`; the agent sends `state_update idle` without any update for `x`. The proposal promotes the bridge despite observing no acknowledgement.
   - Tervin denies command `touch side; false` for `x`; the agent executes it and reports `x: failed`. The proposal treats that failure as agreement, although failure can follow execution and side effects.
   - After either promotion, `x` later reports `completed`. The proposed pure function has only `protocol` and `answered`; it cannot represent the contradiction or retract `Supported`.

   The proposed promotion would replace the capability returned at [acp/mod.rs:1395](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:1395). Existing permission text also asserts that the agent “honoured the answer” merely from the ask count at [line 1383](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:1383).

   Silence must never confirm the bridge. `failed` does not mean “did not execute.” An allowed completion establishes continuation, not that refusals bind. Require evidence whose defined meaning connects the agent’s disposition to Tervin’s answer; otherwise remain `Partial`.

   A denied id later reporting `completed` must invalidate confirmation, downgrade the session to an explicit contradictory/unproven level, and append a prominent timeline observation: **the agent reports completing an action Tervin refused**. Keep the original refusal. Do not manufacture an approval or erase the contradiction.

   Persist confirmation separately from pipe delivery: `first_answer_at` at lines 1732–1734 currently records delivery, and must not become confirmation through the US3 discovery lift.

4. **P2 — D5 still leaves placed edits rated harmless in the timeline.**

   **Plan:** D5, [line 54](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us2-gate.md:54): “the risk above is the timeline’s copy”; the proposals at lines 64–72 change the approvals path.

   **Input:** A v2 request with:

   ```json
   {
     "title": "Edit credentials",
     "subject": {
       "type": "tool_call",
       "toolCall": {
         "toolCallId": "e",
         "kind": "edit",
         "title": "Edit credentials",
         "rawInput": {"path": "/p/.env"}
       }
     }
   }
   ```

   With ordinary once/reject options, the existing timeline branch sees no command and calls `benign()` at [acp/mod.rs:1644](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:1644). D5’s typed arbiter proposal correctly rates the credential path High through [classify.rs:2593](/Users/quintinbotes/Projects/tervin-protocol/crates/rules-engine/src/classify.rs:2593). The resulting timeline and approval sheet disagree.

   Rate the complete permission subject consistently for the timeline and decision. `HumanOnce` prevents an automatic allowance; it does not correct a Low risk record.

5. **P2 — The request’s title and cwd do not reach the decision path as proposed.**

   **Plan:** D5, [lines 49–51](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us2-gate.md:49): classify using the subject cwd; preserve the unplaced title verbatim.

   **Inputs:**

   - Session cwd `/p`; command subject `{"command":"rm -rf src","cwd":"/outside"}`.
   - Unplaced request `{"title":"Delete the backup","description":"Remove /backup/latest"}` with no subject and ordinary options.

   [acp/mod.rs:1115](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:1115) supplies the **session** cwd to the arbiter. [Line 1670](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:1670) supplies only `raw_input`, not the permission title or description.

   Consequently, the command’s approval cwd and blast calculation use `/p` through `state.rs:2614–2624` and `policy.rs:665`. The unplaced request renders as `other ` at [state.rs:2586](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/state.rs:2586); its title is absent from the sheet and audit action. A policy refusal’s ledger intent is likewise this rendering through `state.rs:2669`.

   Carry the full permission description, typed subject and effective cwd into the arbiter. Ensure the outside-root reason reaches the sheet, not merely the timeline. Say **“the agent asks to run…”**, since the person may refuse it. An inside-root cwd must not imply ACP 2 confinement: absolute targets and symlinks can still reach elsewhere.

6. **P2 — D6 narrows cancellation without support from the supplied draft and risks misrecording unanswered requests.**

   **Plan:** D6, [lines 80–82](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us2-gate.md:80): amend US2.4 so Stop and deny rules select reject-options.

   **Input:** A v2 request offers `allow_once` and `reject_once`; the person presses Stop. Alternatively, a matching deny rule refuses it.

   Stop becomes `Deny` at [state.rs:2749](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/state.rs:2749), and the retained selection path sends `selected/reject` at `acp/mod.rs:1702`. But the supplied draft expressly includes dismissal **and policy refusal** in `cancelled` (`spec.md:52–53`). Use D6’s alternative: every refusal under 2 sends `cancelled`. There is no need to narrow US2.4.

   Also specify the local event separately. If a hold’s sender disappears, `state.rs:2750` returns `Unanswered`; retaining [normalize.rs:475](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/normalize.rs:475) would emit `PermissionDenied`. Cancellation on the wire must not convert nobody answering into a refusal in the timeline.

7. **P2 — D8 can report an action as having run before the agent asks permission.**

   **Plan:** D8, [lines 92–94](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us2-gate.md:92): no preceding permission request means “ran this without asking.”

   **Input sequence:** An unknown `tool_call_update` for edit `e` arrives with `status: pending`; the agent then requests permission for `e`; the person denies; the agent sends `e: cancelled`.

   At the first update, D8’s rule emits “ran this without asking,” although nothing establishes execution. Existing normalization creates proposals at `normalize.rs:195` and `:248`; those must not become execution evidence merely through upsert.

   Track reported phase and permission disposition independently. A pending update can precede its permission request. Retain denial correlation after the tool record is removed so its cancellation echo cannot create another action. Partial updates and replay must not create repeated observations.

8. **P2 — The capability and permission sentences remain false for concrete v2 sessions.**

   **Plan:** D7 says v2 mid-turn input is accepted; D10 supplies capability notes; D11’s [lines 118–123](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us2-gate.md:118) lists the documents to change.

   **Inputs and retained claims:**

   - An accepted v2 session sends unasked actions and never asks permission. [acp/mod.rs:1378](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:1378) still says “This agent asks Tervin before acting.”
   - A v2 session is running and a second prompt is accepted under D7. [acp/mod.rs:265](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:265) still declares concurrency unsupported with “a prompt … is refused … Interrupt it first.”
   - A never-run profile requests `acp_protocol = 2`. D10’s `None` result cannot truthfully copy US3.1’s complete “requests v1” sentence: the function has no requested-version input.

   Update these projections alongside D11. Separate “Tervin received requests” from “the agent honoured answers.” Use a version-neutral pre-session capability note and put the requested version in profile-specific copy.

For the permission trace, assume no matching deny/ask/allow rule and no standing grant. “Typed” below means D5’s second proposal; “HumanOnce” means its first.

| Request | Neither proposal | HumanOnce only | Typed only | Both |
|---|---|---|---|---|
| `command: pwd`, cwd `/p` | Allow, Low | Hold, Low | Allow, Low | Hold, Low |
| `tool_call`, edit `/p/src/a.rs` | Allow, Low shell rendering | Hold, Low shell rendering | Allow, Moderate file write | Hold, Moderate file write |
| Unplaced, no subject/input | Allow, Low `other` rendering | Hold, Low shell rendering | Hold, High opaque subject | Hold, High opaque subject |

The path is:

- `state.rs:2584` extracts a recognized shell command, otherwise renders `<tool> <summary>`.
- `state.rs:2620` chooses subject or command evaluation.
- `policy.rs:568` applies deny rules first.
- `HumanOnce` skips grants and allow rules at `policy.rs:591`.
- `policy.rs:623` forces a hold for `HumanOnce`; otherwise only High and Critical inherently require confirmation. Moderate also passes this step, despite the “low risk” allowance sentence.

Thus **both proposals prevent a request from being automatically allowed without a person** under these assumptions. Subject classification alone does not. A destructive command already classified High would hold even without the proposals; `pwd` exposes the general automatic-allow route.

`HumanOnce` is a sound conservative choice for this final-authority bridge. It does ask about actions such as `pwd` that a narrower, deliberately designed policy could safely answer. The existing `Policy` route is broader: its default allowance covers Moderate actions and commands the classifier simply does not recognize. Replacing `HumanOnce` with it would reopen the hole. Honouring explicit owner grants or allow rules would require a separately specified answer mode; `HumanOnce` intentionally ignores those too.

For an **unplaced** request specifically:

| Surface | With both D5 proposals |
|---|---|
| Permission-request timeline event | Moderate `unclassifiable`, provided the new unplaced branch precedes command extraction |
| Approval decision and held audit risk | High `Subject::Opaque`, not harmless |
| Automatic allow/deny audit rows | Currently carry no risk JSON; absence is not Low |
| Ledger | `Run` has no risk field (`block-engine/src/run.rs:242`); it cannot itself store a benign rating |
| Raw evidence | Must actually retain the payload, not only emit `RuntimeUnclassified { source_type }`; existing ACP events do not attach raw payloads |

With HumanOnce **alone**, an unplaced request can still be held and audited with a Low risk assessment. With neither proposal it can be allowed as Low. The separate problem remaining with both is the lost title in finding 5.

Version isolation should be written and tested as follows:

| Concrete input | Accepted 2 | Requested 2, accepted 1 |
|---|---|---|
| `fs/write_text_file` or `terminal/create` | `-32601`; never enter host handlers | Serve through v1 handlers |
| No subject, but legacy `params.toolCall` containing `command: pwd` | Unplaced; never legacy fallback | Parse as v1 |
| Both `subject.command: pwd` and v1 `toolCall.rawInput.command: rm -rf side` | Read the v2 subject | Read the v1 tool call |
| Prompt result `{"messageId":"m"}` while running | Record insertion acknowledgement; do not end turn | Process as a v1 prompt result |
| Prompt RPC error while another v2 turn remains running | Record failed insertion; do not invoke the old turn-ending error branch | Retain v1 behavior |
| Second prompt while `turn_active = true` | Send | Refuse at `acp/mod.rs:1197` |
| `state_update idle` | End the v2 turn | Never acquire v2 turn-ending semantics |

D2–D7 intend this separation. D4 should express it without the shared ordered fallback. The unchanged reader guard protects requests before negotiation; publish the accepted version before opening that guard. Notification handling at `acp/mod.rs:1538` also needs version-aware dispatch, so a v2 state notification cannot activate a v2 branch in an accepted-v1 session.

For D1, **an unimplemented version must not reach `initialize`**. A profile containing `acp_protocol = 3` may arrive through TOML or a Settings payload; both ordinary and Task launches must reach the same rejection before `acp/mod.rs:452`. A Settings-only validator is insufficient. D1’s launch refusal is the right decision, and a lower accepted version must subsequently use that version’s branches.

Before coding, amend the plan to require these concrete changes:

1. **D5/D6:** select only valid once-options; cancel when unavailable; every v2 refusal replies `cancelled`, with unanswered preserved locally.
2. **D5:** carry the complete request, typed subject and cwd to the arbiter; make timeline, sheet and audit assessments consistent.
3. **D4/D7/D9:** select parsing, dispatch, prompt results, state updates and resume projections by the accepted version; include the isolation inputs above.
4. **D8:** define per-call correlation and lifecycle state, including pending updates, denial echoes, replay and missing ids; remove blanket Tervin authority/enforceability from reported actions.
5. **D10:** remove silence and generic failure as confirmation; represent contradictions and downgrade on denied-then-completed; keep delivery timestamps distinct from confirmation in persisted records.
6. **D11:** update live permission/capability copy as well as documentation, keeping pre-session and never-asked claims honest.
7. **D12:** re-read the draft and reopen any affected semantic decision before implementation.

**NO-GO until those plan changes are explicit.**
```
