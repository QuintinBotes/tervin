# Spec 029 review, round 2

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-029-review-brief-round2.txt` (codex-cli 0.169.0; 153,450 tokens) against 6a1c5d0 on wave-3-host-hooks. The final answer is recorded below unedited.

```

Read-only review against `6a1c5d0`. No files changed and no host runs performed. The counterexamples below describe inputs admitted by the plan.

- **D1 — GO.** Client-owned serialization and validation before output close the forbidden-decision paths. Legacy replies remain silent except for `PreToolUse` exit-2 stderr.
- **D2 — GO with changes.** Dispatch and event-specific failures prevent non-tool arbitration and stop prolongation. The panel must read the server’s validated fired-event evidence; E4’s `HookRun.is_tervin` test is insufficient.
- **D3 — NO-GO.** Factoring out deny matching is correct, but “never holds” does not establish “never races.” Choosing the refusal-record writer from one observed routing outcome is also insufficient.
- **D4, narrowed — GO with changes.** The two version thresholds and `PreToolUse`-only `onFailure` match the matrix. Correct the claim that all registered events fired.
- **D5 — GO.** Exact correlation, terminal deduplication, completion signals and the no-key fallback address the false-finish problem. Preserve the existing exclusion of detached agents from parent-tool completion.
- **D7 — NO-GO.** Arbitration authority improves, but echo reconciliation covers too few paths, every error result is incorrectly called an echo, and older-runtime timeout ordering invalidates the proposed sentence and correlation assumption.
- **D9 — GO.** Keeping the failure diagnostic beside a separately recognized refusal is sound. The per-event recording prerequisite and conservative handling of unknown formats are appropriate.

Round 1 findings in scope:

- **4 — CLOSED:** typed replies replace the byte check; output follows validation.
- **5 — CLOSED:** empty-event arbitration and exit-2 lifecycle failures are removed.
- **6 — CLOSED:** shared rendering and agreement conditional on input and rule snapshot are specified.
- **7 — CLOSED:** stop attempts are distinguished from completion; correlation and terminal deduplication are specified.
- **8 — OPEN:** authority still disappears through untracked echoes and summaries; the gate sentence remains too strong.
- **11 — CLOSED:** adjacency-based suppression is removed; recognition is restricted to recorded formats.
- **12 — CLOSED:** the operative matrix, registration thresholds and E2/E3 are reconciled. The evidence wording still needs the P3 correction below.

The remaining findings are:

1. **P2 — D3 can still leave a bridge approval alive after the hook refuses.**  
   Plan: [review-gate.md:193](/Users/quintinbotes/Projects/tervin-hooks/specs/029-host-hooks/review-gate.md:193), especially “The hook route never holds, so it never races a person,” and the writer selection at line 198. Code: [mod.rs:1128](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/mod.rs:1128), [mod.rs:1192](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/mod.rs:1192), [state.rs:2671](/Users/quintinbotes/Projects/tervin-hooks/crates/tervin-app/src/state.rs:2671).

   **Input sequence:** In D3’s expressly permitted branch where the host invokes both routes, the bridge receives:
   `{"request_id":"p1","request":{"subtype":"can_use_tool","tool_name":"Bash","input":{"command":"rm -rf build"}}}`.
   No deny rule matches, so evaluation registers an approval and waits. Before the socket handler evaluates the corresponding `PermissionRequest`, the owner adds a matching deny rule. The hook then returns `permission_deny`.

   If that denial wins, the bridge question remains pending. A later approval writes an `approved` audit row and sends `allow` for an attempt already refused. Moreover, D3 assigns the refusal records to the bridge in this branch, but the bridge evaluated before the deny rule existed.

   This concerns a **successful explicit denial**, not the deferred failure veto. D3 still depends on the losing-request reconciliation deferred with that veto unless the plan establishes mutual exclusion. One recording of which route answered does not establish that invariant.

2. **P2 — D7 reconciles only `PreToolUse` echoes, leaving other refusals duplicated or miscredited.**  
   Plan: [review-gate.md:265](/Users/quintinbotes/Projects/tervin-hooks/specs/029-host-hooks/review-gate.md:265), “records each `PreToolUse` refusal,” and [data-model.md:83](/Users/quintinbotes/Projects/tervin-hooks/specs/029-host-hooks/data-model.md:83). Code: [normalize.rs:1300](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/normalize.rs:1300), [normalize.rs:1337](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/normalize.rs:1337).

   **Input:** A `PermissionRequest` rule refusal emits `TervinPolicy`, followed by:
   `{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"x","is_error":true,"content":"Denied by Tervin Rules: blocked"}]}}`.

   There is no `PreToolUse` refusal entry for `x`, so the unchanged result arm emits another denial attributed to `ProviderNative`. A bridge refusal has the same gap.

   Even a tracked `PreToolUse` refusal can subsequently receive:
   `{"type":"result","subtype":"success","is_error":false,"permission_denials":[{"tool_name":"Bash","tool_input":{"command":"rm -rf build"}}]}`.
   The summary arm independently emits “Refused by the agent runtime’s own permission system.”

   Extend reconciliation to bridge decisions, `PermissionRequest` decisions, user-hook observations and final summaries. Where identity or authorship cannot be established, retain raw evidence without inventing another refusal author.

3. **P2 — `is_error: true` does not establish that a result echoes the refusal.**  
   Plan: [review-gate.md:268](/Users/quintinbotes/Projects/tervin-hooks/specs/029-host-hooks/review-gate.md:268), “`is_error: true` is the host’s echo.” Code being changed: [normalize.rs:1057](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/normalize.rs:1057).

   **Input sequence:** Tervin refuses call `x`, whose command is `printf RUN_MARK; exit 7`. The host nevertheless runs it and reports:
   `{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"x","is_error":true,"content":"RUN_MARK"}]},"tool_use_result":{"stdout":"RUN_MARK","stderr":"","interrupted":false}}`.

   D7 consumes the entry as an echo and emits no indication that the refusal failed to hold, although the result contains execution output.

   Specify separate cases for a recognized refusal echo, evidenced failed execution, and an indeterminate error. An error flag alone proves neither non-execution nor authorship.

4. **P2 — D7 assumes the refusal observer precedes the result; older-runtime failure-open ordering breaks that assumption.**  
   Plan: [review-gate.md:265](/Users/quintinbotes/Projects/tervin-hooks/specs/029-host-hooks/review-gate.md:265) and [review-gate.md:278](/Users/quintinbotes/Projects/tervin-hooks/specs/029-host-hooks/review-gate.md:278), “a refusal is sent before the action runs.” Code: [hooks.rs:440](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/hooks.rs:440), [hooks.rs:550](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/hooks.rs:550).

   **Input sequence:** On 2.1.294, call `x` is held. The server task is delayed across the 3.5-second hold deadline and five-second host timeout. At five seconds Claude continues, executes `x`, and emits an explicit `is_error:false` result. The normalizer processes it before the delayed observer records the refusal.

   The result finds no refused-call entry. The later observer inserts a stale entry and emits a denial after execution; no subsequent result need arrive to correct it. The proposed sentence is also false for this sequence.

   Define result-before-observer handling and distinguish producing or attempting to send a refusal from timely delivery. Keep the older-runtime timeout caveat in the changed sentence. This does not require changing the already reviewed hold budget.

5. **P3 — E4 can leave a successfully consulted event displayed as unconsulted.**  
   Plan: [data-model.md:43](/Users/quintinbotes/Projects/tervin-hooks/specs/029-host-hooks/data-model.md:43), defining “fired” through a `HookRun` with `is_tervin`. Code: [normalize.rs:662](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/normalize.rs:662).

   **Input:** A valid `Stop` reaches the server and returns silently, followed by:
   `{"type":"system","subtype":"hook_response","hook_name":"Stop","hook_event":"Stop","exit_code":0,"outcome":"success","stdout":"","stderr":""}`.

   This run contains neither marker used by `is_tervin`. E4’s panel test therefore misses the consultation despite the server’s fired set containing `Stop`. Expose that validated fired set to the panel.

6. **P3 — D4 overstates R13’s firing evidence.**  
   Plan: [review-gate.md:212](/Users/quintinbotes/Projects/tervin-hooks/specs/029-host-hooks/review-gate.md:212), “registered all 33 events in exec form, and each fired.” R13 records only four payloads and explicitly says `WorktreeRemove` did not fire: [research.md:239](/Users/quintinbotes/Projects/tervin-hooks/specs/029-host-hooks/research.md:239).

   Say the registration file was accepted. Retain T001b’s unobserved-event prerequisites and validate Tervin’s generated file itself before claiming its registration works.

7. **P3 — The specified decision fields do not carry the promised rule name.**  
   Plan: [review-gate.md:258](/Users/quintinbotes/Projects/tervin-hooks/specs/029-host-hooks/review-gate.md:258) adds only `authority`, while E10 requires “authority (+ rule name).” Code: [state.rs:2639](/Users/quintinbotes/Projects/tervin-hooks/crates/tervin-app/src/state.rs:2639), [runtime.rs:600](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/runtime.rs:600).

   A rule named `Protect build` with reason `Blocked` cannot be reconstructed from `{authority:TervinPolicy, reason:"Blocked"}`. Specify an optional rule-name field through arbitration and the observer’s decision; authority alone preserves the category, not the named rule.

Answers to review-gate Q1–Q7:

- **Q1:** No admitted pair produces a forbidden decision. The legacy read is output-safe for every event: non-`PreToolUse` replies become event-specific errors.
- **Q2:** Yes. Protocol violations on known `PreToolUse` must exit 2. Transport exit 1 preserves the reviewed behavior: failure-open below 2.1.295, failure-closed from it. Lifecycle errors never exit 2.
- **Q3:** No, as specified. Writer selection needs a guaranteed routing invariant or per-call reconciliation. Leaving genuinely uncorrelatable timeline observations unjoined is correct; assigning them another author is not.
- **Q4:** Yes, as a conservative registration floor. R13 establishes acceptance of its recorder file, not that every event fired or that Tervin’s exact file was exercised.
- **Q5:** Yes. No shared key means no hook-derived lifecycle conclusion. The `Stop` extension is correct.
- **Q6:** `Tervin` is appropriate for the timeout refusal, provided its reason remains unanswered and its audit/Ledger classification remains `Unanswered`/`EnforcedUnanswered`. The corrected sentence is not true under finding 4’s older-runtime ordering.
- **Q7:** Yes. A failed hook and the runtime’s enforcement of that failure are distinct facts.

**Starting code for the remaining decisions: NO-GO.** First amend D3 to establish mutual exclusion or reconcile a successful hook veto with an outstanding bridge request; otherwise make `PermissionRequest` observational until the follow-up. Amend D7 to cover all refusal/echo routes, classify error results conservatively, handle results arriving before the observer, and carry rule names explicitly. Align E4 with validated server evidence and correct D4’s evidence sentence.

The deferred features remain excluded and are not actively claimed by the amended decisions. D3’s reconciliation dependency is the remaining exception to the plan’s assertion that nothing depends on deferred work. The owner’s worktree, Ledger and built-in-plugin decisions remain at their stated boundaries.

```
