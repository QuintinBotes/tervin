# Spec 012 design review: approvals, round 2

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-012-review-brief-approvals-round2.txt` (codex-cli 0.169.0; 201,234 tokens) against 5aee66c7 on wave-4-012-coordinator. The final answer is recorded below unedited.

```

Reviewed `wave-4-012-coordinator` read-only. No files changed; no tests or live CLI calls run.

**Two correctness blockers remain:** a TypeScript reader still attributes Role refusals to Tervin Rules, and a fail-open Claude hook can lose its answer after the arbiter has received the request, leaving an `enforced_deny` record for an action that ran.

**C1 — round 1 findings**

| Finding | Status | Assessment |
|---|---|---|
| C1.1 — ACP direct write, P2 | **CLOSED** | The table explicitly maps `fs/write_text_file` to `edit` and preserves command-carrying ACP requests as `execute`. [plan.md:557](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:557) |
| C1.2 — snapshot timing, P2 | **CLOSED** | Installation before `runtime.launch`, independent of subsequent registration, closes the first-request gap. Duplicate installation refuses launch. [plan.md:535](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:535) |
| C1.3 — attribution and sealed explanation, P2 | **OPEN** | D4 legitimately withdraws the sealed explanation. The proposed host and handoff attribution fixes are sound, but a retained TypeScript reader still names Rules; see the concrete finding below. |
| C1.4 — unclassified calls, P3 | **CLOSED** | Conservative refusal under a restricted set, accurate “cannot classify” wording, retained events, and no auxiliary exemptions settle this. [plan.md:567](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:567) |
| C1.5 — subagents, P3 | **CLOSED** | One Thread ceiling, classification of each child call, and the nested socket fixture meet round 1’s requirement. [plan.md:572](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:572), [plan.md:621](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:621) |

**P2 — Role refusals still read as Rules refusals in the Specs view.**

Concrete input: an ACP Thread recorded as Reviewer `{read, shell}` calls `fs/write_text_file` with `{"path":"<worktree>/out.txt","content":"x"}`. The adapter hands the arbiter `fs/write_text_file` with `{"path":"<worktree>/out.txt","bytes":1}`.

Under C1, Tervin correctly denies `edit`, writes the requested/decided pair with actor `role-tools`, seals an `enforced_deny` refusal Run, emits `permission.denied` with `authority: tervin, role: Reviewer`, and writes no file.

However, `SpecsSurface` projects only action, authority and reason, discarding the new Role field. Its `gateWords("tervin")` returns **“Tervin Rules stopped it.”** That remains false even when the reason underneath explains the Role restriction. [acp/mod.rs:2105](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/acp/mod.rs:2105), [SpecsSurface.tsx:312](/Users/quintinbotes/Projects/tervin-w4-012/ui/src/surfaces/specs/SpecsSurface.tsx:312), [SpecsSurface.tsx:179](/Users/quintinbotes/Projects/tervin-w4-012/ui/src/surfaces/specs/SpecsSurface.tsx:179), [SpecsSurface.tsx:1639](/Users/quintinbotes/Projects/tervin-w4-012/ui/src/surfaces/specs/SpecsSurface.tsx:1639).

Add this reader and a Role-refusal rendering test explicitly to T020’s scope.

**P3 — one retained test claim contradicts D4.**

US3’s independent test still requires “the Ledger row … naming the Role.” The amended recorder seals only the action, while the Role belongs in audit detail. Change that assertion to require an `enforced_deny` Run **and an audit decided row naming the Role**. [spec.md:55](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/spec.md:55), [plan.md:715](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:715).

The remaining C1 questions:

- **Name-table coverage:** it covers the registered hosts’ fixed execution/write routes. It is intentionally not an enumeration of every possible inbound name. Claude’s hook and `can_use_tool` accept arbitrary names; notably, both `TodoWrite` **and `ExitPlanMode`** are normalized today but have no kind in this table. ACP permission requests can carry `think`, `other` or arbitrary kinds without a command. These are refused as unclassified under a restricted snapshot and proceed to ordinary Rules processing under all six or no snapshot. [claude/hooks.rs:498](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/hooks.rs:498), [claude/mod.rs:1251](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/mod.rs:1251), [claude/normalize.rs:1276](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/normalize.rs:1276), [acp/mod.rs:1781](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/acp/mod.rs:1781).
- **Muse, P3:** its approval route also sends `shell`. The Muse row does not explicitly place that case, and `rated_subject` returns `None` for a shell subject containing a command. As written, the fallback can refuse it as unclassified even when `shell` is held. Clarify that mapping before T024 activates Muse; Muse is presently unregistered, so this is not a registered-host blocker. [muse/mod.rs:1109](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/muse/mod.rs:1109), [muse/protocol.rs:274](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/muse/protocol.rs:274).
- **Audit actor:** `role-tools` is sound. The two gate readers select `decision`, without filtering by actor; the recent-audit reader lists the rows. Settings renders actor verbatim and colors by decision. No reader counts, filters or relabels decided rows by actor. Settings does not currently display `detail`, so it will omit the explanation, but does not falsely name Rules. [store.rs:2041](/Users/quintinbotes/Projects/tervin-w4-012/crates/block-engine/src/store.rs:2041), [store.rs:2077](/Users/quintinbotes/Projects/tervin-w4-012/crates/block-engine/src/store.rs:2077), [store.rs:2153](/Users/quintinbotes/Projects/tervin-w4-012/crates/block-engine/src/store.rs:2153), [settings/rules.tsx:194](/Users/quintinbotes/Projects/tervin-w4-012/ui/src/surfaces/settings/rules.tsx:194).
- **Other attribution surfaces:** Runs and Run trace use the generic “Refused by a gate”; they do not infer Rules from the seal. The ordinary Thread timeline renders the adapter’s summary. The proposed handoff mapping fixes its attribution, provided the Role reaches the emitted event. The Specs reader above remains wrong. [api.ts:1878](/Users/quintinbotes/Projects/tervin-w4-012/ui/src/lib/api.ts:1878), [RunTrace.tsx:20](/Users/quintinbotes/Projects/tervin-w4-012/ui/src/surfaces/runs/RunTrace.tsx:20), [ThreadPanel.tsx:3281](/Users/quintinbotes/Projects/tervin-w4-012/ui/src/components/ThreadPanel.tsx:3281).
- **Snapshot lifetime:** the in-memory map is sufficient for the current launch model. Live Thread sessions start from an empty registry in each process; adapters retain the supplied Tervin Thread id; `thread_start`, including resume, allocates a new one. I found no reconnect path that revives a snapshotted id in another process. A persistence error after successful launch must retain the snapshot: today that error can leave the agent running and registered. Interpret “failed launch” as failure to start the session, not every error returned by `task_launch`. [state.rs:1321](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/state.rs:1321), [commands.rs:5118](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/commands.rs:5118), [work.rs:4675](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/work.rs:4675), [commands.rs:5403](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/commands.rs:5403).
- **Vocabulary compatibility:** an absent optional `PermissionDenied.role` can decode as `None`, preserving old events’ attribution. Add `"role"` to the TypeScript `RefusedBy` union and both `REFUSED_BY` tables. Updating `parse_refusal` must also update `refusal_markers`, so the new attribution phrase is escaped inside action/reason text. Carry Role through the hook observer and adapter normalizers; adding fields alone does not do that. Today the hook observer receives a `HookDecision` that has already lost the arbiter’s structured origin. [hooks.rs:443](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/hooks.rs:443), [hooks.rs:511](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/hooks.rs:511), [handoff.rs:305](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/handoff.rs:305), [handoff.rs:2259](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/handoff.rs:2259), [api.ts:2432](/Users/quintinbotes/Projects/tervin-w4-012/ui/src/lib/api.ts:2432).

**C2 — round 1 findings**

| Finding | Status | Assessment |
|---|---|---|
| C2.1 — unverified native flags, P3 | **CLOSED** | Omitting the flag and explicitly selecting arbiter/hook enforcement meets round 1’s fallback option. No argv precedence claim remains. |
| C2.2 — proof state, failure mode and enforcement claims, P3 | **OPEN** | The preview now includes proof state and the version threshold, but the recording claim misses failed delivery after arbiter arrival. |

**P2 — a timed-out hook can leave a false enforced refusal.**

Concrete input: Claude Code **2.1.294**, profile arguments `["--allowed-tools","Bash"]`, Reviewer snapshot `{read}`, tool `Bash`, input `{"command":"printf x > out.txt"}`.

The hook connects and sends that request. Suspend its server task, or block its audit-store acquisition, beyond the host’s five-second timeout. Claude’s hook fails open; with its own permission already granted and no subsequent `can_use_tool` request, the command runs. Resume Tervin’s handler.

Under C1, the arbiter then writes requested/denied with actor `role-tools`, seals `Outcome::Refused, Gate::EnforcedDeny`, and returns the denial. The hook observer emits the blocking events **before** socket delivery; `serve_one` discards the response-write error. Runs consequently says **“Never ran · Refused by a gate”** for an operation that ran.

This is not D2’s never-asked case: the request reached the arbiter. It needs no earlier identical call either. The existing Rules path already has this weakness; C1 extends it to Role refusals. [hooks.rs:58](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/hooks.rs:58), [store.rs:1917](/Users/quintinbotes/Projects/tervin-w4-012/crates/block-engine/src/store.rs:1917), [hooks.rs:539](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/hooks.rs:539), [hooks.rs:702](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/hooks.rs:702), [ledger.rs:294](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/ledger.rs:294), [api.ts:1891](/Users/quintinbotes/Projects/tervin-w4-012/ui/src/lib/api.ts:1891).

The narrow remedy is to refuse restricted-Role launches on a Claude path configured to fail open. Otherwise, specify a reviewed recording contract that does not claim enforcement merely from making the decision. A preview notice alone cannot repair this false record.

Two further **P3 wording corrections** belong to C2:

- The hook is the **every-tool interception route**, not literally the Role’s only hold. `can_use_tool` independently reaches the same arbiter and waits indefinitely. A failed hook does not establish that no later binding Tervin decision occurs. [claude/mod.rs:1251](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/mod.rs:1251).
- Fail-closed configuration depends on successfully reading the launched binary’s version. An unreadable or malformed version gets fail-open settings even if the actual binary is newer than 2.1.295. The preview must state that case too. [claude/mod.rs:561](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/mod.rs:561), [hooks.rs:126](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/hooks.rs:126).

An `--allowed-tools Edit` conflict does **not by itself** require rejection: a delivered hook denial still blocks it. The concrete old-version `--allowed-tools Bash` case above is where notice is insufficient under the retained recording guarantee.

**C3 — round 1 findings**

| Finding | Status | Assessment |
|---|---|---|
| C3.1 — no non-Block observation Run, P2 | **CLOSED** | The design withdraws that recording feature and changes SC-004. |
| C3.2 — `observed` parses as `Ungated`, P2 | **CLOSED** | No new observation decision or parser mapping is built or claimed. |
| C3.3 — action-text correlation, P2 | **CLOSED for this narrowed feature** | No new observation classifier relies on it. D2 accurately retains the existing defect, and T048 carries it forward. This does not mean the existing defect is fixed. |

Across spec.md and plan.md, I found no retained requirement to create a Role observation/audit/sealed record for an unasked call. Ordinary event/Block recording remains, expressly. Muse’s future subagent “observed” display is a host observation owned by 003, not the withdrawn Role recording mechanism. [plan.md:642](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:642), [spec.md:58](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/spec.md:58).

For a hook that never reaches Tervin, and for Codex operations performed inside its sandbox without asking, SC-004’s **unasked-call clause** is accurate. Codex’s file/network approval requests are separately declined before the arbiter; the preview says that. [codex/app_server.rs:1004](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/codex/app_server.rs:1004).

However, SC-004’s first clause treats **arbiter arrival** as sufficient for an enforced refusal. The C2 timeout input disproves that. Its wording must match the delivery/failure contract chosen to close C2.2.

D2’s substantive account is accurate. Precisely, `gate_for` performs the Thread/action lookup; `gate_recorded_as` parses its decision. C1 enlarges the cases in which a later unasked command can inherit `enforced_deny`: it adds Role denials for commands Rules previously allowed. That is increased exposure, not a measured frequency. [plan.md:705](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:705), [store.rs:2037](/Users/quintinbotes/Projects/tervin-w4-012/crates/block-engine/src/store.rs:2037), [store.rs:2727](/Users/quintinbotes/Projects/tervin-w4-012/crates/block-engine/src/store.rs:2727).

The verdicts for starting code are:

- **C1: NO-GO.** Explicitly include the Specs refusal reader in Role attribution, correct US3’s sealed-Role test claim, and make enforced refusal recording consistent with C2’s delivery contract. No new sealed explanation is required.
- **C2: NO-GO.** Resolve the concrete fail-open lost-answer case; the smallest narrowing is to reject restricted-Role launches on fail-open Claude paths. Correct “only hold,” distinguish subsequent `can_use_tool` decisions, and cover unreadable versions.
- **C3: NO-GO as worded.** Align SC-004’s arbiter-arrival guarantee with the C2 resolution. The three original observation findings are closed by narrowing; no third Ledger moment, observation parser or per-call identity is required to close this part.
```
