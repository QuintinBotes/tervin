# Spec 012 design review: approvals, round 1

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-012-review-brief-approvals.txt` (codex-cli 0.169.0; 152,421 tokens) against 20a01240 on wave-4-012-coordinator. The final answer is recorded below unedited.

```

Reviewed `wave-4-012-coordinator` read-only. No files changed; no tests or live Claude calls run. The findings below concern the proposed design against the current code.

**C1 — the check belongs before Rules, but request classification and snapshot availability need changes.**

1. **P2 — The proposed table misses ACP’s direct file-write gate.**  
   Concrete input: an ACP Thread recorded as Reviewer `{read}` calls `fs/write_text_file` with `{"path":"out.txt","content":"x"}`. The adapter asks the arbiter about **`fs/write_text_file`**, with `{"path":"<worktree>/out.txt","bytes":1}`—not ACP kind `edit`. Under the proposed table’s pass-through fallback, Rules can answer `Allow`; the audit records `requested`/`allowed`, the adapter writes the file, and no refusal Run exists. See [acp/mod.rs:2102](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/acp/mod.rs:2102), [acp/mod.rs:2155](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/acp/mod.rs:2155), and [policy.rs:673](/Users/quintinbotes/Projects/tervin-w4-012/crates/rules-engine/src/policy.rs:673).

   Explicitly map this route to `Edit`. Keep classification adapter-aware: ACP already converts any permission request carrying a command into `execute`, irrespective of its advertised kind. Preserve that behavior rather than classifying solely from the original ACP kind. See [acp/mod.rs:1771](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/acp/mod.rs:1771).

2. **P2 — “Snapshot at launch” must mean available before the runtime starts.**  
   Concrete input: Reviewer’s launch snapshot is `{read}`; an ACP peer immediately requests `edit` with `{"path":"out.txt","content":"x"}` after receiving the initial prompt. At today’s Thread persistence point, the recorded set is still absent: `runtime.launch` runs before `register_launched_thread`, and the ACP adapter sends the prompt before returning. If the snapshot is installed with ordinary Thread registration, the proposed “no recorded set → skip” branch permits this first request through Rules, recording an allowance rather than a Role refusal. See [work.rs:5086](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/work.rs:5086), [acp/mod.rs:665](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/acp/mod.rs:665), and [commands.rs:5251](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/commands.rs:5251).

   Install the immutable snapshot in the arbiter’s lookup before invoking the runtime. Failure to install a required snapshot must stop launch. Preserve it through subsequent Thread registration; reserve the exemption for genuinely legacy or Role-less Threads.

3. **P2 — The existing refusal recorder cannot produce the proposed sealed Role explanation.**  
   Concrete input: Claude Code calls `Task` with `{"description":"review","prompt":"Review the patch"}` on Reviewer `{read}`, with `subagent_policy = "none"`. C1 answers `Deny` and can put the Role explanation in audit `detail`. But the unchanged hook prefixes it with **“Denied by Tervin Rules”**, and `record_refusal` seals only the rendered action in `intent`; it receives neither the reason nor the Role. Its Run therefore lacks the promised Role explanation. See [hooks.rs:511](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/hooks.rs:511) and [ledger.rs:267](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/ledger.rs:267).

   Yes, distinguish the decision’s origin. There is no existing `decided_by` field: the audit has `actor`, `authority`, and `detail`. Keep authority as Tervin, but carry a machine-readable source such as `thread_tools`, the snapshot’s Role identity, and the reason through audit and trace readers. Put the explanation inside sealed Run data—for example, structured `intent`—rather than relying exclusively on an unsealed audit lookup. Make the hook’s attribution accurate while retaining exit 2 or silent exit 0. See [store.rs:2585](/Users/quintinbotes/Projects/tervin-w4-012/crates/block-engine/src/store.rs:2585).

4. **P3 — The unknown-kind policy is unresolved; neither blanket choice is neutral.**  
   Passing through gets this wrong: ACP `other`, `{"path":"out.txt","content":"x"}`, Reviewer `{read}`, where the host uses that operation to write. Rules need not recognize the mutation and can allow it.

   Blanket denial gets this wrong: Claude `TodoWrite`, `{"todos":[]}`, Reviewer `{read}`. It blocks an auxiliary bookkeeping operation without establishing that it belongs to an excluded kind; this tool already has a summary arm. See [normalize.rs:1972](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/normalize.rs:1972).

   For the stated hard ceiling, choose conservative denial when a recorded set is narrower than all six and membership cannot be established. Say **“cannot classify this tool under Reviewer’s restricted tool set”**, rather than inventing an excluded kind. Any auxiliary exemptions need explicit semantics. Passing unknowns unchanged is also a possible product choice, but then the enforcement claim must explicitly exclude unclassified calls.

   “Do not drop what you cannot classify” requires retaining the event and raw payload. It does **not** itself prescribe denial; that follows from the chosen permission policy. See [CLAUDE.md:244](/Users/quintinbotes/Projects/tervin-w4-012/CLAUDE.md:244).

On the other C1 questions:

- **None of the named approval mechanisms bypasses `decide` for the held runtime request.** Grants—including `ApprovalScope::Task`—are consulted inside Rules evaluation. Touch ID and banner approval resolve an existing pending request and wake its waiter. An early Role refusal creates neither pending approval nor waiter. See [policy.rs:639](/Users/quintinbotes/Projects/tervin-w4-012/crates/rules-engine/src/policy.rs:639), [policy.rs:876](/Users/quintinbotes/Projects/tervin-w4-012/crates/rules-engine/src/policy.rs:876), [commands.rs:2977](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/commands.rs:2977), and [state.rs:2783](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/state.rs:2783). Calls the host never asks about remain C3.
- **One immutable Thread snapshot is sufficient as a shared ceiling for subagents using that Thread’s arbiter handler.** It cannot express a separate child Role. Names can differ within a kind: `Task`/`Agent`, and `Edit`/`Write`/`MultiEdit`/`NotebookEdit`. Classify every child request, regardless of parent identity; do not merely deny the spawning tool and assume that covers child operations. The aliases are explicit at [normalize.rs:1239](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/normalize.rs:1239) and [normalize.rs:1323](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/normalize.rs:1323). Add a nested-call fixture that proves the routing and ceiling.

**C2 — appending argv is established; its enforcement guarantees need a versioned contract.**

5. **P3 — The documentation premise has changed, but the repository still lacks runtime evidence.**  
   Current Anthropic documentation explicitly documents `--disallowed-tools "mcp__*"` and deny-before-allow precedence. Consequently, the three examples in `claude --help` are not a supported-name whitelist, and “later flag wins” is the wrong explanation. [CLI reference](https://code.claude.com/docs/en/cli-reference), [permission precedence](https://code.claude.com/docs/en/permissions#manage-permissions).

   This supports the documented behavior: an `Edit` deny beats an `Edit` allow independently of their argument order. It does not establish behavior for every older binary a profile can select. The code establishes only argv construction; it deliberately permits a profile to select another install. See [claude/mod.rs:447](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/mod.rs:447), [claude/mod.rs:488](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/mod.rs:488), and [claude/mod.rs:548](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/mod.rs:548).

   Define which runtime versions the flag guarantee covers, and verify wildcard handling and conflicting allow/deny arguments against the real CLI. Until established for a selected runtime, either refuse the conflicting profile or explicitly use the hook as the Role restriction. Do not silently infer precedence from argv position.

6. **P3 — `native_permission_bridge` alone cannot express the proposed sentence accurately.**  
   It can become `Supported` after a gate has fired on an old, fail-open runtime. The existing session permission explanation separately carries whether the hook fails closed. See [claude/mod.rs:1084](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/mod.rs:1084) and [claude/mod.rs:1028](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/mod.rs:1028).

   If MCP flag support is unverified and omitted, say: **“MCP restrictions use Tervin’s PreToolUse hook.”** Add whether that hook is unproven and whether an unreachable hook permits unchecked calls. Do not claim native MCP exclusion from flag configuration alone.

Below `FAIL_CLOSED_SINCE`, a *delivered* exit-2 refusal still blocks. When the hook is unreachable, verified native exclusions are the remaining independent Role restriction; Claude’s own permissions or its `can_use_tool` bridge may also stop a call. Thus “the flag is the only wall” is too broad. A prohibited call actually executed without a binding Tervin decision must be `Observed`, never `EnforcedAllow` or `EnforcedDeny`; an old runtime alone does not make every call observed. See [hooks.rs:41](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/hooks.rs:41).

**C3 — the default fails both Ledger coverage and call attribution.**

7. **P2 — A non-Block write disappears from the required Ledger record.**  
   Concrete input: an ACP host executes an `edit` call with `{"path":"out.txt","content":"x"}` without requesting permission, on Reviewer `{read}`, then reports successful completion. The proposed drain writes an observed audit entry and diagnostic; it answers no gate and produces no Ledger Run. That contradicts SC-004’s required Ledger coverage. See [spec.md:123](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/spec.md:123) and [plan.md:219](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:219).

   An audit entry plus diagnostic can be truthful, but it is insufficient for this requirement. Add an explicitly reviewed third recording moment: **a prohibited non-Block operation’s observed outcome**. Seal `Gate::Observed`, the Role explanation, and only the outcome actually established. Do not reuse `record_refusal`: it writes `Outcome::Refused`, meaning the operation never ran. See [ledger.rs:294](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/ledger.rs:294).

   This requires amending the “two moments” contract at [ledger.rs:9](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/ledger.rs:9). The defensible extension preserves its underlying invariant: append once when an outcome is known, rather than recording an allowance before execution. Alternatively, revise SC-004 explicitly; the default cannot satisfy it as written.

8. **P2 — An `observed` audit row currently reads back as `Ungated`.**  
   Concrete input: ACP `execute`, `{"command":"printf x > out.txt"}`, Reviewer `{read}`, executed and completed without a permission request. Even if C3 writes `phase="decided", decision="observed"` before the command Run is sealed, `gate_recorded_as` recognizes only allowed/approved, denied, and unanswered. The Run receives `Ungated`. Putting “observed” only in detail also does nothing. See [store.rs:2727](/Users/quintinbotes/Projects/tervin-w4-012/crates/block-engine/src/store.rs:2727) and [ledger.rs:161](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/ledger.rs:161).

   Specify a distinct machine-readable observation value, its parser mapping, and persistence before the relevant Run is sealed.

9. **P2 — Thread plus action text cannot establish whether this call was gated.**  
   Concrete input: ACP Thread Reviewer `{read}` requests `execute` call `c1`, `{"command":"printf x > out.txt"}`. C1 denies it, records `denied`, and seals an enforced refusal. The host later executes distinct call `c2` with the same name and input without asking. A text lookup finds `c1`’s denial, suppresses C3’s observation, and can label `c2`’s completed command `EnforcedDeny`. See [store.rs:2037](/Users/quintinbotes/Projects/tervin-w4-012/crates/block-engine/src/store.rs:2037).

   The requested **allowed versus never asked** pair is equally indistinguishable: on `{read,shell}`, gated ACP `execute c1 {"command":"printf ok"}` followed by ungated `execute c2` with identical input. Both render `printf ok`; the second inherits the first’s allowance.

   Carry stable call identity through the arbiter, audit, normalized events, and Block association. Claude’s hook already receives `tool_use_id` but drops it at the arbiter boundary; ACP’s permission parser also omits the call ID. See [hooks.rs:199](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/hooks.rs:199), [runtime.rs:667](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/runtime.rs:667), and [acp/protocol.rs:411](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/acp/protocol.rs:411).

   Finalize observation after evidence of execution/outcome. ACP can announce `tool.requested` before asking permission; absence of an audit decision at that instant is not evidence that no gate will run. See [acp/normalize.rs:195](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/acp/normalize.rs:195).

The design verdicts for starting code are:

- **C1: NO-GO.** Add the direct ACP write mapping; settle unknown-kind semantics; require snapshot availability before runtime launch; preserve Role/source/reason in audit, sealed refusals, and hook text; specify shared subagent enforcement tests.
- **C2: NO-GO.** Replace the argument-order rationale with version-scoped native behavior and real CLI verification; define rejection or explicit hook fallback for unverified conflicts/MCP exclusion; include hook proof and failure mode in the modal sentence.
- **C3: NO-GO.** Add the reviewed non-Block observation recording moment, or explicitly change SC-004; define the observation parser mapping; replace action-string inference with per-call correlation and finalize observations only after execution evidence.
```
