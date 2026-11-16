# Spec 029 review, round 1: host hooks

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-029-review-brief.txt` (codex-cli 0.169.0; 144,933 tokens) against 2a9c474 on wave-3-host-hooks. The final answer is recorded below unedited.

```

**NO-GO for starting implementation under the plan as written.** The main blockers are defer eligibility and replay, competing permission answers, and Codex routing and capability claims. This was a read-only review; no files changed and no live turns or tests ran.

- **D1 — GO with changes:** keep the closed variants and silent `NoObjection`; replace the byte-token safeguard with semantic, event-specific validation.
- **D2 — GO with changes:** dispatch before arbitration, but remove empty-event compatibility and make error responses event-specific.
- **D3 — GO with changes:** the side-effect-free deny lookup is correct; share action rendering and qualify the claim that evaluations cannot disagree.
- **D4 — NO-GO:** the new `PermissionRequest` failure veto races an indefinitely held bridge request without cancellation or reconciliation.
- **D5 — GO with changes:** sharing the normalizer is sound; correlation and completion semantics must be settled before emitting lifecycle conclusions.
- **D6 — NO-GO:** outstanding-call count does not establish defer eligibility, and the parked-request answer and replay mechanism is unspecified.
- **D7 — GO with changes:** detecting an ineffective denial is useful, but requires exact correlation, preserved authority and corrected gate wording.
- **D8 — NO-GO:** trust is configuration; session identity, listener ownership, arbitration semantics and Tervin-hook attribution remain unspecified.
- **D9 — GO with changes:** a conservative text recognizer is acceptable, but substring matching and suppressing “the preceding” failure are insufficient.

The findings follow. References to D1–D9 refer to `review-gate.md`.

1. **D6 can print `defer` when Claude will ignore it.** D6’s sentence “exactly one `tool_use` is pending … re-checked at expiry” uses the wrong condition. [`normalize.rs:853`](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/normalize.rs:853) inserts outstanding calls; [`normalize.rs:1063`](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/normalize.rs:1063) removes completed ones. Example: Claude issues A and B together; A completes while B awaits approval. The map now contains one call, but this was a multiple-call batch. The recorded contract says defer is ignored in that case, allowing normal permission flow to continue.

   Require positively established batch cardinality and membership of the exact held call. Rechecking the map cannot establish either. Also, `fails_closed` proves support for `onFailure`, not support for defer; those need separate evidence.

2. **D6 changes the hook answer after the arbiter has already recorded a different outcome.** The current expiry path abandons the waiter, writes `unanswered`, and records `EnforcedUnanswered` at [`state.rs:2738`](/Users/quintinbotes/Projects/tervin-hooks/crates/tervin-app/src/state.rs:2738). Returning printed defer afterward would leave a refusal record for a parked call.

   There is also no durable replay connection: [`runtime.rs:560`](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/runtime.rs:560) carries no tool-call or approval identity, and `Unanswered` returns only a reason. [`commands.rs:3006`](/Users/quintinbotes/Projects/tervin-hooks/crates/tervin-app/src/commands.rs:3006) releases a waiter; it does not resume a parked session. Unclaimed answers are retained only briefly ([`state.rs:2406`](/Users/quintinbotes/Projects/tervin-hooks/crates/tervin-app/src/state.rs:2406)).

   Example: approve Once after parking. The original pending request is removed, no standing grant is created ([`policy.rs:686`](/Users/quintinbotes/Projects/tervin-hooks/crates/rules-engine/src/policy.rs:686)), and the resumed bridge evaluates again, potentially creating another approval.

   Specify one state machine tying approval ID, runtime session, tool ID, input and launch configuration together. It must define expiry/answer races, host-confirmed parking, exactly-once resume, bridge replay, cancellation, and audit/Ledger ownership. Current resume starts a fresh gate and normalizer ([`mod.rs:788`](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/mod.rs:788)); “the same settings” needs an explicit lifetime design.

3. **D4 introduces a competing finite veto without handling the losing request.** Its sentence “the same outcome as `can_use_tool` with Tervin gone” misses the slow-but-running case. The bridge waits indefinitely at [`mod.rs:1192`](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/mod.rs:1192). A failing `PermissionRequest` hook can instead block after its timeout.

   Example: the hook fails or stalls while the bridge awaits a person; Claude accepts the hook failure as its answer, but Tervin still offers the bridge question. A later approval can be audited and returned after the call was already refused.

   The reader awaits arbitration inline ([`mod.rs:1128`](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/mod.rs:1128)), so it cannot process cancellation while waiting. Its cancellation arm only removes outgoing control waiters ([`mod.rs:1132`](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/mod.rs:1132)).

   Either remove this additional failure veto, or design inbound-request cancellation and reconciliation before retaining it. Merely documenting “whichever decides first” does not retire the losing Tervin approval.

4. **D1’s client check does not support its “cannot print one” claim.** The sentence rejecting stdout containing `"allow"` is a byte check. A buggy server reply containing `"permissionDecision":"\u0061llow"` decodes to `allow` but escapes that check. Legacy `"decision":"approve"` also contains no `allow`. `ask` and a defer sent to the wrong runtime/event are not checked.

   Correct closed constructors introduce no intentional `allow` or `ask` path. The defect is the claimed independent protection against server bugs. Validate decoded fields against a closed runtime/event-specific response schema, preferably serializing typed replies at the client. Never print before validation. Keep missing `stdout` silent, including an older server’s internal `"defer"` value.

   Rejection also needs event-specific behavior: exit 1 is nonblocking on older Claude. It is not a reliable refusal fallback.

5. **D2 still admits non-tool payloads, and existing error paths can prolong Stop.** Because [`HookRequest` defaults every field](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/hooks.rs:147), D2’s empty-name exception sends `{}` to the arbiter. An eventless payload containing `tool_name: "Bash"` and dangerous input can create a pending approval, banner and audit record without a recognized tool event. [`policy.rs:619`](/Users/quintinbotes/Projects/tervin-hooks/crates/rules-engine/src/policy.rs:619) unconditionally creates a fresh request when approval is required.

   Remove that compatibility exception and update the fixtures. Validate tool-event fields before arbitration or confirmation.

   Also revise the pre-dispatch oversized/unreadable-input denials at [`hooks.rs:520`](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/hooks.rs:520). Example: oversized `Stop` input currently produces exit 2, which keeps Claude working despite D2’s promise. Unknown events should remain silent toward the host while preserving an unclassified observation and raw payload.

6. **D3 fixes F5, but matching must share the action representation.** Extracting only step 1 of [`evaluate_with`](/Users/quintinbotes/Projects/tervin-hooks/crates/rules-engine/src/policy.rs:536) avoids pending requests, audit writes and banners. That is the correct approach.

   However, the deny patterns match the rendered action, whose construction lives at [`state.rs:2584`](/Users/quintinbotes/Projects/tervin-hooks/crates/tervin-app/src/state.rs:2584). Share that renderer and kind selection with `standing_deny`. Do not introduce a second summarizer.

   Replace “can never disagree with evaluate” with agreement for the same action and rule snapshot. Example: another PreToolUse hook changes `ls` to `rm -rf build` through `updatedInput`; PermissionRequest must evaluate the input it receives. It can legitimately differ from Tervin’s earlier evaluation. Do not depend on a PermissionRequest `tool_use_id` until the schema/help contradiction is recorded.

7. **D5 must not equate an attempted stop with completion.** The spec’s US2 scenario 2 emits `subagent.finished` from `SubagentStop`. R13 records that another SubagentStop hook can exit 2 and keep the subagent running.

   Example: Tervin observes SubagentStop and emits “finished”; the user’s concurrent hook requests more work. The finish is false.

   Record the stop observation, then establish completion from an actual completion signal. Sharing a mutex alone does not deduplicate starts or finishes: [`normalize.rs:400`](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/normalize.rs:400) currently inserts and emits a start on each matching `task_started`. Specify correlation, terminal-state deduplication, and later enrichment of counts in either arrival order. Unmatched identities stay unclassified.

8. **D7 needs preserved provenance and narrower evidence.** The current arbiter discards `matched_rule` at [`state.rs:2639`](/Users/quintinbotes/Projects/tervin-hooks/crates/tervin-app/src/state.rs:2639), and the hook observer labels every denial `Tervin` at [`mod.rs:1298`](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/mod.rs:1298). D3 would therefore label a standing-rule refusal `TervinPolicy` on PermissionRequest while the same rule remains `Tervin` on PreToolUse.

   Preserve structured authority through arbitration and hook decisions. Also reconcile echoed refusals: an error result containing “Denied by Tervin Rules” currently generates a second `ProviderNative` denial at [`normalize.rs:1300`](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/normalize.rs:1300).

   For overrule detection, require explicit `is_error: false`, consume the matching denial once, and retain the original author. Do not reuse the current missing-field default of false ([`normalize.rs:1057`](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/normalize.rs:1057)). A successful result establishes that the denial did not hold; it does not identify a plugin as responsible.

   Appending an overrule warning also leaves “a refusal stops the action before it runs” false ([`mod.rs:967`](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/mod.rs:967)). Correct that explanation and mark the affected action observed. Q2’s Ledger decision can remain separately blocked.

9. **D8 lacks a complete routing and arbitration contract.** The adapter learns `/thread/id` at [`app_server.rs:659`](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/codex/app_server.rs:659). R13 records no Codex hook stdin, so equality with hook `session_id` is unproven.

   Example: a trusted hook supplies a different session identifier and every call receives “Tervin does not know this session.”

   Specify the observed identity mapping, registration before tool execution, resume/subagent behavior, cleanup, and ownership of the one-per-user listener across application processes. Do not reuse per-session socket startup’s unconditional unlink ([`hooks.rs:458`](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/hooks.rs:458)) for this shared endpoint.

   Define hook arbitration and its timeout too. Claude’s handler hardcodes `claude-code` ([`hooks.rs:400`](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/hooks.rs:400)); Codex approvals deliberately use `HumanOnce` ([`app_server.rs:1009`](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/codex/app_server.rs:1009)). Example: a hook’s Once approval followed by sandbox escalation can ask again through the app-server. The plan must explicitly define this relationship rather than silently inheriting Claude’s handler.

10. **D8 upgrades capability too early and miscredits its refusals.** “Partial … until `hooks/list` reports it trusted” permits promotion based on configuration. Require a real, correlated hook invocation and observed refusal behavior before claiming the gate works; a fake peer proves adapter behavior only.

    The existing Codex normalizer sets every hook’s `is_tervin` to false ([`codex/normalize.rs:561`](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/codex/normalize.rs:561)) and describes every block as the user’s configuration, “not Tervin’s” ([`codex/normalize.rs:587`](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/codex/normalize.rs:587)). Adding Tervin’s hook without changing this loses its author. Correlate the installed handler and reconcile its host echo with the original Tervin decision.

11. **D9 cannot reliably suppress “the preceding” failure.** [`normalize.rs:706`](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/normalize.rs:706) emits the diagnostic immediately. Parallel hooks make adjacency insufficient to identify the matching run.

    Example: hook A times out, hook B reports cancellation, then A’s informational block arrives. Suppressing B loses a genuine failure.

    Define bounded correlation or provisional reporting; preserve failures when correlation is ambiguous. Match the complete recorded block format, including its event and available structural indicators, rather than the quoted substring alone. A timeout of `--tervin-hook` must retain Tervin as the hook’s origin while crediting Claude with enforcing `onFailure`; it must not become “your hook refused.” Unknown formats retain raw unclassified evidence.

12. **The version and event claims need one authoritative matrix.** D4 correctly excludes Stop, SubagentStop and TaskCompleted from fail-closed claims. Keep that exception in every changed sentence: their explicit exit-2 behavior differs, and a timeout cannot enforce the intended refusal.

    R13 does not establish that every newly registered event is accepted below 2.1.295. Since print mode can silently discard invalid settings, require evidence for the supported older shape or retain the minimal registration there.

    Finally, reconcile the documents: `plan.md`’s re-plan drops `HoldExpiry`, while [`data-model.md:36`](/Users/quintinbotes/Projects/tervin-hooks/specs/029-host-hooks/data-model.md:36) restores `Proceeds` for older runtimes; its generic `Reply` variant also contradicts D1’s closed set. An implementer must not have to choose between these instructions.

Answers to R1–R6:

- **R1:** Reject prohibited output before printing, but validate decoded semantics. Make the protocol violation loud and use an event-appropriate response; exit 1 alone does not refuse on older Claude.
- **R2:** Remove the empty-name fallback. Reject it as a protocol error before arbitration; update tests instead of preserving a shape no runtime sends. Do not blindly use exit 2 for an unidentified lifecycle event.
- **R3:** Inputs can differ through `updatedInput`; rules can change too. Evaluate PermissionRequest’s actual input with the shared renderer. Equality is conditional, not guaranteed.
- **R4:** Yes. A failure veto can win while `can_use_tool` still awaits or prepares an approval. Keep it only with explicit cancellation and reconciliation of the losing request.
- **R5:** `deferred` is useful as a lifecycle fact after confirmed parking. Preserve the original `held` record, and write neither unanswered nor an enforced-refusal Ledger row for a successfully parked call. Clearing the deadline alone does not implement parking.
- **R6:** A narrowly tested recognizer is sufficient for an observed format; T061 need not wait indefinitely for a structured field. Unknown or ambiguous formats must retain raw evidence and existing diagnostics.

**Starting code: NO-GO.** Before implementation, amend the plan to address findings 1–12, especially the D4 cancellation design, D6 eligibility/state machine, and D8 routing, arbitration and evidence requirements. Alternatively, explicitly defer D4’s additional failure veto, US3, and D8, then revise the remaining decisions and contracts consistently. Q1/Q7, Q2, Q5 and Q6 may retain their stated owner-decision boundaries.

```
