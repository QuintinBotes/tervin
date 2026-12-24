# Spec 012 design review: approvals, round 3

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-012-review-brief-approvals-round3.txt` (codex-cli 0.169.0; 170,768 tokens) against efa1f067 on wave-4-012-coordinator. The final answer is recorded below unedited.

```

Reviewed `wave-4-012-coordinator` at `efa1f067`, read-only. No files changed; no tests or live Claude calls run.

**The original late-server-answer case is addressed, but C2.2 remains OPEN at P2:** completing a socket write within the margin does not establish that Claude received the refusal. C1’s recording contract still permits an enforced refusal for a command that runs.

1. **P2 — “delivered” can be true before the hook client consumes the answer.**

   Concrete input: Claude Code **2.1.294**, profile arguments `["--allowed-tools","Bash"]`, Thread snapshot **Reviewer `{read}`**, tool **`Bash`**, input **`{"command":"printf x > out.txt"}`**, in its worktree.

   Timing:

   - At `t=0`, Claude starts the hook.
   - At `t=0.05s`, its client sends the request. Suspend that client before it reads the response.
   - At `t=0.10s`, Tervin answers `Deny`, because `shell` is outside the snapshot. The small response successfully enters the socket buffer; `respond` completes.
   - This satisfies the proposed predicate: successful write within **3.5 seconds of request arrival**. `settle(..., delivered=true)` therefore writes `decided/denied`, actor `role-tools`, seals `enforced_deny`, and emits the Role’s denial event.
   - At Claude’s five-second deadline, the suspended hook has supplied neither its stderr nor exit 2. The hook fails open. With Bash already permitted and no subsequent `can_use_tool`, the command runs.

   Runs nevertheless contains **“Never ran · Refused by a gate.”** This needs no older identical call.

   `respond` observes `write_all` and `flush`; the client must subsequently read, decode, render and exit. There is no acknowledgement from Claude. The plan explicitly mentions this residue, but acknowledging it does not make the enforcement claim satisfy decision 10 or the honesty rule. Increasing the margin cannot close it. See [plan.md:777](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:777), [hooks.rs:749](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/hooks.rs:749), [hooks.rs:830](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/hooks.rs:830), [hooks.rs:844](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/hooks.rs:844).

   What must change: narrow hook recording to what is established—an attempted answer with unconfirmed host receipt, without a sealed Role refusal—or defer that recording path. Claiming enforcement requires evidence beyond successful transport to the hook client. D14’s existing Rules defect does not authorize extending it to Role refusals.

2. **P3 — the hook’s separate denial collector remains outside settlement.**

   `serve_one` currently returns every denial’s action regardless of response delivery. `start_gate` puts that action into `HookGate.denials`, and `permissions()` exposes it in the session’s denials. Moving the decision observer does not change this separate path.

   The design should explicitly exclude an undelivered Role answer from this denial collection, while preserving the deliberately unchanged Rules behavior. See [hooks.rs:704](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/hooks.rs:704), [hooks.rs:591](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/hooks.rs:591), [claude/mod.rs:1067](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/mod.rs:1067).

3. **P3 — one Rust projection needs explicit Role handling.**

   The listed UI attribution paths are covered. However, `disclosure::payload_row` manually projects `PermissionDenied` into the external read surface with action, authority and reason, without a structured Role field. Its exhaustive match will force an edit, but does not force serialization of the new field.

   Name its intended handling in T020: preserve the Role in the projection, or explicitly document that omission. It does not itself print “Tervin Rules,” and the reason can retain the Role’s name; this is an incomplete reader inventory, not another demonstrated Specs misattribution. See [disclosure.rs:638](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/disclosure.rs:638), [ctl.rs:710](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/ctl.rs:710), [plan.md:914](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:914).

4. **P3 — C2 and B3 still overstate what follows a failed hook.**

   “The call goes ahead” should say that **the failed hook does not block the call**. Claude’s own checks can still refuse it or issue `can_use_tool`, which waits for the same arbiter. C2 now explains this correctly immediately before its absolute sentence.

   B3’s “A refusal is recorded … as undelivered” also needs **“a Role-tools refusal”**: Rules refusals explicitly retain their earlier recording under D14. See [plan.md:578](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:578), [plan.md:887](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:887), [plan.md:1038](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:1038).

5. **P3 — unconditional sealing sentences remain outside amended C3.**

   The plan’s Constraints still says **“a refusal at the arbiter is sealed `enforced_deny`.”** D4 says **“the Run every refusal writes.”** US3 acceptance case 2 still unconditionally promises the hook’s `enforced_deny` Run.

   These need the narrowed recording condition. SC-004 and C3’s main paragraph have been qualified; the whole-document wording is not yet consistent. I found no retained requirement to record an unasked call against its Role. See [plan.md:145](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:145), [plan.md:983](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:983), [spec.md:58](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/spec.md:58).

6. **P3 — the claimed existing agent Block-to-Run wiring is absent.**

   The amendment says the executed call’s Block is sealed `Ungated`. At this head, agent events go through `agent_blocks::apply`, which persists the completed Block and emits it, but **does not call `ledger::record_block`**. `upsert_block` does not append a Run either. Runs reads sealed Runs, not Blocks.

   Narrow the claim to the actual audit/parser behavior; do not silently introduce additional Ledger wiring under this review. This does not reopen the deferred non-Block observation feature. See [plan.md:788](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:788), [spec.md:125](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/spec.md:125), [commands.rs:5367](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/commands.rs:5367), [agent_blocks.rs:287](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/agent_blocks.rs:287), [useRuns.ts:76](/Users/quintinbotes/Projects/tervin-w4-012/ui/src/surfaces/runs/useRuns.ts:76).

For round 2’s exact delayed-server input, the amended behavior is:

| Case | Audit after settlement | Ledger and Runs | Event stream |
|---|---|---|---|
| **2.1.294**, handler resumes after five seconds | `requested`, then `decided/undelivered`, actor `role-tools`, explanation naming Reviewer and `shell` | No Role refusal Run. The successful command can produce a persisted agent Block, but the current path adds no Run, so Runs gets no new row for it | No Role `permission.denied`; ordinary runtime/tool/command events remain |
| **2.1.295+**, handler remains held past its **60-second** hook timeout | Same `undelivered` pair | No Role refusal Run; the host blocks the command | No Role denial event. Any host-reported timeout refusal remains a separate `provider_native` observation |
| **2.1.295+**, only the original six-second delay | Successful response is within its **58.5-second** budget | Proposed settlement records and seals the Role refusal | Role denial event |

Thus “the same timing” is not a timeout on the newer configuration. These budgets are defined at [hooks.rs:65](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/hooks.rs:65), [hooks.rs:97](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/hooks.rs:97), and [hooks.rs:111](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/hooks.rs:111). Host-reported timeout attribution is at [normalize.rs:807](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/normalize.rs:807).

**The `undelivered` readers are compatible.** Both gate readers feed the decision through `gate_recorded_as`; its fallback returns `None`. The recent-audit list preserves the word, Settings displays it without denial/allow tint, and `ledger::gate_of` maps no gate to `Ungated` when invoked. `gate_for` selects one newest decided row **before parsing**, so it cannot search past a newest `undelivered` row for an older `denied`. Before settlement inserts that row, however, a `requested` row does not mask an older decision; D2’s correlation limitation remains. See [store.rs:2037](/Users/quintinbotes/Projects/tervin-w4-012/crates/block-engine/src/store.rs:2037), [store.rs:2073](/Users/quintinbotes/Projects/tervin-w4-012/crates/block-engine/src/store.rs:2073), [store.rs:2149](/Users/quintinbotes/Projects/tervin-w4-012/crates/block-engine/src/store.rs:2149), [store.rs:2727](/Users/quintinbotes/Projects/tervin-w4-012/crates/block-engine/src/store.rs:2727), [rules.tsx:227](/Users/quintinbotes/Projects/tervin-w4-012/ui/src/surfaces/settings/rules.tsx:227), [ledger.rs:165](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/ledger.rs:165).

**Moving the observer changes ordering, not the intended decisions for existing branches.**

- A **Rules denial** keeps its decided row and seal before response delivery; its observer runs later. D14 remains open.
- An **allow** keeps its existing audit behavior and produces no hook denial event; the hook still returns silence, never `allow`.
- An **`Unanswered` hold** keeps `held`/`unanswered`, its pending request and `EnforcedUnanswered` refusal. Changing the observer argument must preserve the event behavior currently obtained by converting `Unanswered` into `HookDecision::Deny`; matching only `ArbiterDecision::Deny` would lose it.

Only the new Role-hook refusal’s decided row moves into settlement. See [state.rs:2674](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/state.rs:2674), [state.rs:2803](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/state.rs:2803), [hooks.rs:530](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/hooks.rs:530), [claude/mod.rs:1337](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/mod.rs:1337).

Every round 2 finding has the following disposition:

| Finding | Severity | Status |
|---|---:|---|
| C1.1 — ACP write mapping | P2 | **CLOSED**, retained. [plan.md:742](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:742) |
| C1.2 — snapshot timing | P2 | **CLOSED**, retained. [plan.md:716](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:716) |
| C1.3 — Specs calls a Role refusal Rules’ | P2 | **CLOSED** for its concrete input: projection, wording and test are explicit. [plan.md:836](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:836) |
| C1.4 — unclassified calls | P3 | **CLOSED**, including `ExitPlanMode`. [plan.md:747](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:747) |
| C1.5 — subagent ceiling | P3 | **CLOSED**, retained. [plan.md:759](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:759) |
| US3 test names Role in sealed row | P3 | **CLOSED**; it now requires the audit row to name the Role. [spec.md:55](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/spec.md:55) |
| Vocabulary: TS union, both tables, escaping, hook observer | P3 | **CLOSED** for those named changes. Findings 2–3 identify additional paths. [plan.md:821](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:821) |
| Snapshot’s “failed launch” | P3 | **CLOSED**; session-start failure is explicit. [plan.md:722](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:722) |
| Muse `shell` subject | P3 | **OPEN**, correctly carried to T024 before registration; no registered-host blocker. [tasks.md:90](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/tasks.md:90) |
| C2.1 — unverified native flag | P3 | **CLOSED**, retained omission. [plan.md:880](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:880) |
| C2.2 — lost answer falsely recorded enforced | P2 | **OPEN**; finding 1 |
| Hook described as “only hold” | P3 | **CLOSED**; `can_use_tool` is explicit. [plan.md:887](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:887) |
| Unreadable version | P3 | **CLOSED**; older settings are explicit. [plan.md:892](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:892) |
| C3 as worded | P2-linked | **OPEN**: its recording guarantee still depends on finding 1; findings 5–6 identify remaining textual overclaims |
| C3.1, C3.2, C3.3 — withdrawn observation mechanism | P2 each | **CLOSED for the narrowed feature**, retained. D2/T048 remain deferred, not fixed. [plan.md:901](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:901) |

The final-round verdicts for starting code are:

| Part | Verdict | What stands between it and GO |
|---|---|---|
| **C1** | **NO-GO** | Replace successful-write timing as proof of host receipt, or withdraw sealed Role-hook refusal recording. Carry the additional reader/collector P3s into tasks. |
| **C2** | **NO-GO** | Its enforced-recording promise must use that truthful narrowed contract. Correct the preview’s absolute “call goes ahead” and qualify its recording claim to Role refusals. |
| **C3** | **NO-GO as specified** | Align its recording guarantee with what C1 can establish; qualify the remaining unconditional sentences and withdraw the unsupported existing agent Block-to-Run claim. No new observation mechanism is required. |

**This is round 3: defer C1, C2 and C3 whole out of spec 012, carrying the open P2 with them. Carry the remaining P3s to tasks; these are not requests for a fourth round.**
```
