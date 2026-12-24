# Spec 029 review, round 3

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-029-review-brief-round3.txt` (codex-cli 0.169.0; 147,373 tokens) against 4854a41 on wave-3-host-hooks. The final answer is recorded below unedited.

```

Read-only review completed. No files changed; no tests or live host runs performed. **No new P1 or P2 finding.**

- **D1 — GO with changes.** The closed replies and client-owned rendering leave stdout empty, including legacy replies. Validation precedes rendering; invalid replies cannot produce lifecycle exit 2. Correct the stale stdout checkpoint noted below.
- **D2 — GO with changes.** Dispatch before arbitration and event-specific failures are sound. Validated fired-set metadata fixes the panel evidence problem. Change the misleading hook-count wording.
- **D3, observational — GO.** Validated `PermissionRequest` adds fired evidence and immediately returns `no_objection`. It has no arbiter, rule, hold, audit, Ledger or permission-event path.
- **D4 — GO with changes.** The two version thresholds, minimal older registration and `PreToolUse`-only `onFailure` match the matrix. R13’s evidence is accurately narrowed, and exercising Tervin’s generated file is the right prerequisite. Correct the older “every handler” instruction.
- **D5 — GO.** Exact correlation, the no-key fallback, terminal deduplication and completion signals prevent invented lifecycle conclusions. The detached-subagent exclusion is explicit.
- **D9 — GO.** Recognition is restricted to recorded complete formats, preserves the failure diagnostic and credits Claude with enforcement. Its `PreToolUse` branch remains conditional on T001b’s recording.

Round 2 findings in scope:

- **1 — CLOSED:** observational D3 removes the competing veto and refusal-record ownership problem.
- **5 — CLOSED:** E4 and the panel now use validated server evidence, independently of `HookRun.is_tervin`.
- **6 — CLOSED:** D4 identifies the four recorded events, distinguishes acceptance from firing, and requires the generated-file check.

New findings:

1. **P3 — Naming the hook-count defect does not correct the additional false attribution.**  
   Plan: [review-gate.md:232](/Users/quintinbotes/Projects/tervin-hooks/specs/029-host-hooks/review-gate.md:232), D2’s sentence “which no decision here changes.” Code: [normalize.rs:662](/Users/quintinbotes/Projects/tervin-hooks/crates/agent-runtime/src/claude/normalize.rs:662), [ThreadPanel.tsx:2928](/Users/quintinbotes/Projects/tervin-hooks/ui/src/components/ThreadPanel.tsx:2928), [strings.ts:1084](/Users/quintinbotes/Projects/tervin-hooks/ui/src/lib/strings.ts:1084).

   **Input:** With no user hooks configured, a valid Tervin `Stop` returns silently, followed by:
   ```json
   {"type":"system","subtype":"hook_response","hook_name":"Stop","hook_event":"Stop","exit_code":0,"outcome":"success","stdout":"","stderr":""}
   ```
   The normalizer records `is_tervin:false`; this increments “{n} of your hooks ran” despite no user hook running. The new fired row is correct, but does not repair that attribution. During T023, use neutral wording such as “{n} hook runs completed”; do not infer ownership from the fired set.

2. **P3 — Older plan prose still contradicts the operative contracts and deferrals.**  
   Locations and sentences:
   - [tasks.md:86](/Users/quintinbotes/Projects/tervin-hooks/specs/029-host-hooks/tasks.md:86): “the client prints server-chosen stdout.”
   - [plan.md:108](/Users/quintinbotes/Projects/tervin-hooks/specs/029-host-hooks/plan.md:108): `onFailure: "block"` goes on “every handler.”
   - [plan.md:89](/Users/quintinbotes/Projects/tervin-hooks/specs/029-host-hooks/plan.md:89): US4’s event half “is planned.”

   **Input/check:** For a 2.1.325 launch, a valid `PermissionRequest` and a `no_objection` reply require empty stdout and no `onFailure` on that handler; D7’s event work is deferred. These older sentences say otherwise. The explicit review-gate precedence prevents them from establishing a permitted runtime counterexample, so this is documentation inconsistency, not a new veto finding. Replace or explicitly mark those sentences superseded.

Answers to review-gate Q1–Q6:

- **Q1:** No admitted pair or accepted legacy reply prints stdout. No decision output precedes validation. `Stop` and `SubagentStop` receive exit 0 normally and exit 1 on errors, never exit 2.
- **Q2:** No specified `PermissionRequest` path decides permission or reaches the listed side effects. It introduces no competing answer beside `can_use_tool`. Existing `PreToolUse` timeout/overrule behavior remains unchanged within the deferred boundary.
- **Q3:** A fresh metadata snapshot reflects the validated fired set correctly; silent or misleading `HookRun` markers cannot change it. Naming the count problem alone is insufficient; finding 1 gives a small wording correction.
- **Q4:** Yes. R13 establishes recorder-file acceptance and four recorded events, not firing of the six registered here. T001b’s generated-file run is the appropriate prerequisite. Below 2.1.295 registration remains minimal and transport failure remains open; through 2.1.324 only `PreToolUse` gains failure blocking; from 2.1.325 six events register, with failure blocking still confined to `PreToolUse`. None is claimed for the three events that ignore `onFailure`.
- **Q5:** No remaining decision makes the existing refusal sentences or attribution less true. This does not certify those existing statements; their correction remains deferred with D7.
- **Q6:** No operative remaining decision depends on deferred work. The deferred implementations are explicitly excluded. The residual US4 “is planned” sentence is the stale claim identified in finding 2. Owner decisions retain their stated boundaries.

**GO for starting code for the remaining decisions**, carrying the P3 wording corrections above into the work. T001b’s evidence prerequisites remain requirements before claiming registration or relying on unrecorded event fields.

```
