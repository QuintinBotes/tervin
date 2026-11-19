# Spec 030 code review: part A (approvals), round 1

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-030-code-review-brief-approvals.txt` (codex-cli 0.169.0; 153,795 tokens) against ec716b7a on wave-4-030-steer. The final answer is recorded below unedited.

```

1. **P3 — Sheet advertises a socket that may be unavailable.** [ApprovalSheet.tsx:130](/Users/quintinbotes/Projects/tervin-w4-030/ui/src/components/ApprovalSheet.tsx:130) uses `status.enabled`, ignoring `status.listening`.

   **Input:** External control was saved on; startup cannot bind because a directory occupies `ctl.sock`—the case already exercised in `external_control.rs:1238`. Status becomes `{enabled:true,listening:false}`. The sheet nevertheless lists `tervin ctl answer` under “Answerable from”, although it cannot connect. Use the listener observation for this socket-specific claim.

2. **P3 — Discovery generations can still disagree across layers.** [claude/mod.rs:862](/Users/quintinbotes/Projects/tervin-w4-030/crates/agent-runtime/src/claude/mod.rs:862), [providers.rs:63](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/providers.rs:63).

   **Input sequence:** Discovery A takes app generation 1 and is preempted before entering Claude discovery. B takes app generation 2, enters Claude first, reads help listing `--channels`, and caches its row. A resumes, takes Claude generation 2, and its help probe fails. The runtime retains A’s unread result; the app rejects A’s older generation and retains B’s flag-listed result. Both discoveries have finished, but their explanations disagree. The fix needs shared ordering across both layers; its test covers adapter ordering alone. Both results remain `Unsupported`, so this creates no usable relay.

The remaining checks pass, with one scope qualification:

- The socket cannot grant through `answer`. Denials supply the framed external actor and explicit reason; nonpending IDs return `unknown` without another decision row.
- Authority covers **every pending request in the connected `AppState`**, including a Thread from project A after switching to project B. This follows the reviewed any-Thread authority; it is not current-project confinement. Requests existing only in another `AppState` cannot resolve here.
- `list-approvals` projects exactly the eleven planned fields and performs no additional scrollback, file-content or environment read. Existing action text can contain those values, as the plan acknowledges. The ordinary off lifecycle removes the socket.
- Existing `resolve_request` callers retain `"user"` and unchanged audit fields and behavior.
- The socket emitter runs only after `"denied"`; all existing event producers supply `via: null`. The toast claims refusal without claiming audit durability.

**GO for merging**, with the two P3 follow-ups above. Static, read-only review; no files changed and no tests run.
```
