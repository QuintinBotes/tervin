# US3 re-plan review — NO-GO

Reviewed `specs/012-coordinator/replan-us3.md` against `feat-coordinator`, HEAD `718dba81`, both round-three reviews, the earlier plan and the current implementation.

**The original Claude hook delivery finding is resolved for the Ledger.** The proposed arbiter placement is sound. However, the re-plan loses the tool restriction on resume, permits an unreviewed widening through the modal's automatic refresh, and makes enforcement claims that the event stream and some launch paths cannot support.

Read-only review. I made no edits, ran no tests or live agents, and made no network calls. Concurrent implementation edits appeared in `claude/mod.rs`, `runtime.rs` and `tests/role_tools.rs` during the review. I checked those changes where relevant, while treating the re-plan as the document under review.

## 1. Findings

### P1 — Resuming a Task Thread discards its tool restriction

**Input:** Reviewer `{read}`, permission level `AsRules`, Codex profile with `permission_mode = "workspace-write"`, no token limit. Launch a Task, restart Tervin while the Task remains assigned to that Thread, then resume it.

The original launch correctly sets `config.role_tools` and forces Codex into its read-only sandbox. The resume does not.

1. [work.rs:6094–6100](crates/tervin-app/src/work.rs#L6094) copies the prepared Role's tools into the launch configuration.
2. [work.rs:6194–6200](crates/tervin-app/src/work.rs#L6194) builds the persisted `ThreadRole` without its tools. [ThreadRole](crates/tervin-core/src/work.rs#L288) has no such field.
3. [work.rs:6774–6786](crates/tervin-app/src/work.rs#L6774) records the requested profile mode, `workspace-write`.
4. [commands.rs:7549–7614](crates/tervin-app/src/commands.rs#L7549) restores the Role's permission level and Task, but leaves `config.role_tools = None`.
5. [commands.rs:7380–7398](crates/tervin-app/src/commands.rs#L7380) reinstalls a hold on the **same Thread id** and resumes the runtime.
6. [app_server.rs:480–490](crates/agent-runtime/src/codex/app_server.rs#L480) now computes `read_only_held = false`. The resumed Thread receives `workspace-write`.

A subsequent workspace file edit need never reach the arbiter. The mode verification in `resumed_as_launched` accepts the wider mode because it agrees with the recorded profile choice.

The same missing snapshot lets a resumed Claude or ACP Thread submit formerly excluded calls to Rules.

The assertion at [replan-us3.md:106](specs/012-coordinator/replan-us3.md#L106) that a resumed Thread has no entry is false. The repository even tests same-id resume and Task-level restoration in [thread_resume.rs](crates/tervin-app/tests/thread_resume.rs#L222).

**Required change:** Persist the launch-time tools alongside the existing Thread Role snapshot. Restore them into both `LaunchConfig` and `Launched` before `runtime.resume`. Never reconstruct them from the current board Role. Define the treatment of older stored Threads whose tools are unknown.

### P1 — An automatic preview refresh can widen the set without renewed consent

**Input:** A Task assigned Reviewer `{read}`, Claude Code 2.1.350, `AsRules`. The launch modal opens while Docker discovery is outstanding. The person reads the tool line. Another window adds `edit` to Reviewer without changing its name or instructions. Docker discovery completes.

[LaunchModal.tsx:150–182](ui/src/components/LaunchModal.tsx#L150) automatically obtains another preview for the same draft. It requires renewed review only when `answer.prompt` changes.

The tools are absent from [launch_prompt](crates/tervin-app/src/work.rs#L5757). Consequently:

- Preview A shows `{read}`.
- Preview B contains `{read, edit}`, with the identical prompt.
- The modal replaces the preview and leaves Launch enabled.
- [LaunchModal.tsx:194–204](ui/src/components/LaunchModal.tsx#L194) submits B's ticket.
- The prepared Role installed by T020 is B's wider Role.

The new line can be outside the visible scroll area when the person presses Launch. This behavior is consistent with the existing test `a_refresh_with_the_same_prompt_holds_nothing`.

This is a consent defect even though the submitted ticket and the installed snapshot agree.

**Required change:** Extend the existing prompt-change protection to the tool set and enforcement description, including a change between `null` and a Role. Test the deferred Docker response with unchanged prompt and widened tools.

### P1 — Specs and the briefing still claim that an unconfirmed refusal stopped the action

**Input:** Claude Code 2.1.294, Reviewer `{read}`, a permitted `mcp__demo__write` call, hook client suspended after submitting the request. Claude reaches its five-second deadline without receiving exit 2. No subsequent `can_use_tool` request occurs.

MCP is deliberately absent from the proposed native flag, so this example requires no assumption about flag precedence.

The Ledger behaves correctly. The observer doesn't have the same evidence:

- [hooks.rs:547–580](crates/agent-runtime/src/claude/hooks.rs#L547) emits the decision before `serve_one` reports delivery.
- [claude/mod.rs, `gate_events`](crates/agent-runtime/src/claude/mod.rs#L1613) already qualifies the summary on a runtime that fails open, saying it is unknown whether the agent stopped.
- The event payload carries no equivalent structured qualification.
- [SpecsSurface.tsx:291–320](ui/src/surfaces/specs/SpecsSurface.tsx#L291) reconstructs refusals from that payload. [The rendered list](ui/src/surfaces/specs/SpecsSurface.tsx#L1458) says “The agent was told”, displays a green “stopped”, and under T020 would add “the Reviewer role's tools stopped it”.
- [strings.ts:1210–1211](ui/src/lib/strings.ts#L1210) counts briefing entries as actions that were stopped.

The action may have run. These are false claims of enforcement even when Runs has no refusal entry.

**Required change:** Carry the distinction between refusal and confirmed prevention into every reader, or use wording that claims only a refusal wherever the reader lacks evidence. Preserve the existing `Unanswered` event behavior.

### P1 — ACP can seal a refusal while returning an ambiguous allowance

**Input:** A registered ACP fixture peer, Reviewer `{read}`, `session/request_permission` carrying `kind: "execute"` and `rawInput.command: "touch side-effect"`, with these malformed but accepted options:

```json
[
  {"optionId":"once","kind":"allow_once","name":"Allow once"},
  {"optionId":"once","kind":"reject_once","name":"Reject"}
]
```

[protocol.rs:680–707](crates/agent-runtime/src/acp/protocol.rs#L680) retains both options without checking that the identifiers are unique.

The proposed Role check denies `execute`. [acp/mod.rs:2179–2219](crates/agent-runtime/src/acp/mod.rs#L2179) reports `Delivery::Stopped` immediately, finds the `reject_once` option, and sends `selected` with `optionId: "once"`.

A peer resolving that identifier as its allowance can execute the command. The repository's own fixture in [isolation_gate.rs:48–65](crates/agent-runtime/tests/isolation_gate.rs#L48) acts when the returned identifier is `once`.

This is an existing adapter defect inherited by the proposed recording contract. It requires malformed input, but no lost response or timing race.

**Required change:** Reject ambiguous option identifiers before selecting an option. Return cancellation for an ambiguous permission request and test that no allowance is sent or acted upon. State the protocol assumption behind treating an ACP refusal as stopped.

### P1 — The Claude preview promises a hook even when launch continues without one

**Input:** Claude Code 2.1.350, Reviewer `{read}`, `AsRules`, no token limit, worktree launch. Hook socket binding or settings-file creation fails. Claude subsequently makes an independently permitted MCP call without issuing `can_use_tool`.

[`start_gate`](crates/agent-runtime/src/claude/mod.rs#L554) returns `None` and a diagnostic on installation failure. [`ClaudeCodeRuntime::start`](crates/agent-runtime/src/claude/mod.rs#L755) refuses a missing gate only when the Role's permission level is strict or the Task is token-limited. A narrower tool set does not currently participate in that predicate.

The runtime can therefore start without `--settings`. T017 excludes MCP from `--disallowed-tools`. The preview nevertheless says the hook refuses every outside-Role call, MCP included.

An unreadable version is a separate omitted case. It selects the older, fail-open settings even when the actual installed version is newer.

**Required change:** Either refuse a narrow-Role launch when the hook cannot be installed, or accurately disclose the possible ungated path before consent. Include unreadable versions and distinguish installation from observed operation.

Claude container launches are already refused by [container_hold](crates/agent-runtime/src/isolation.rs#L1210). They are not a current counterexample.

### P1 — The Codex preview omits automatic fallback to an ungated runtime

**Input:** Reviewer `{read, edit}`, `AsRules`, Codex with default mode. The selected binary fails to answer app-server initialization but supports `codex exec`.

[Codex runtime.rs:524–553](crates/agent-runtime/src/codex/runtime.rs#L524) accepts fallback because the Role holds `edit` and its permission level is `AsRules`. The subsequent turn runs through `exec`, which asks Tervin nothing. A shell command can therefore execute without the Role check described on the app-server preview line.

The diagnostic at [runtime.rs:586–595](crates/agent-runtime/src/codex/runtime.rs#L586) arrives after consent. The former B3 design explicitly retained the fallback warning. The replacement drops it.

**Required change:** Restore the conditional fallback warning, or prevent fallback where the preview promises a Role gate. Preserve the existing refusal of `exec` for Roles holding neither `edit` nor `shell`, and for strict permission levels.

### P2 — The hook observer has no structured route for the Role

**Input:** Claude Code 2.1.350, Reviewer `{read}`, a `Write` call reaching the hook.

T020 gives `ArbiterDecision::Deny` a Role, but the observer note says `HookDecision::Deny` carries only reason text.

[DecisionObserver](crates/agent-runtime/src/claude/hooks.rs#L463) receives `(&HookRequest, &HookDecision)`. The conversion at [hooks.rs:549–578](crates/agent-runtime/src/claude/hooks.rs#L549) discards the original arbiter decision. The closure constructing `gate_events` cannot read a local value that existed before that conversion.

As specified, the event either loses its Role or depends on parsing human-readable text. With `authority: tervin` and no Role, Specs attributes it to Rules.

**Required change:** Pass structured attribution separately to the observer, or retain it on the internal decision while preserving the hook wire contract. Keep `Unanswered` and `TaskCompleted` distinct from Role-tool refusals.

### P2 — The Claude profile-conflict sentence is false for MCP

**Input:** Claude Code 2.1.350, Reviewer holding all five kinds except `mcp`, profile arguments `["--allowed-tools","mcp__demo__write"]`.

T018 correctly classifies the name as MCP. T017 deliberately emits no native MCP exclusion. The in-progress `lacked_names` implementation in [claude/mod.rs](crates/agent-runtime/src/claude/mod.rs#L96) also produces an empty list for this set.

The proposed conflict sentence nevertheless says Tervin also passes that tool as disallowed. With this Role, Tervin adds no `--disallowed-tools` argument at all.

**Required change:** Derive the conflict wording from the actual emitted arguments. Cover MCP-only subtraction, both flag spellings, and multiple tool names. Describe the hook as an additional check when invoked.

### P2 — The Codex clause confuses what Codex asks with what reaches the arbiter

**Input:** Reviewer `{read, shell}`, app-server sends `item/fileChange/requestApproval` for an outside-workspace edit.

[app_server.rs:967–978](crates/agent-runtime/src/codex/app_server.rs#L967) receives the request. [`declined_unread`](crates/agent-runtime/src/codex/app_server.rs#L1053) declines it before the arbiter. Network, wider-grant and terminal-input requests also have separate refusal paths.

The sentence “Codex asks Tervin only about commands” is false. Only qualifying command requests reach the arbiter.

The `{read}` clause also omits that sandbox-permitted activity remains unchecked and that independently configured MCP tools may run outside the sandbox. The adapter already acknowledges that limitation in [runtime.rs:436–442](crates/agent-runtime/src/codex/runtime.rs#L436).

**Required change:** Describe which requests reach the Role check, which the adapter declines directly, and which actions remain outside it. Explicit `exec` under `{read}` should be described as unavailable for that Role.

### P2 — A mixed handoff can contradict its own Role attribution

**Input:** Reviewer `{read}` receives a Role refusal for `Write` and a provider-native refusal for `Read`. The person generates a handoff briefing.

T020 adds the individual `RefusedBy::Role` phrase. However, [handoff.rs:1370–1391](crates/agent-runtime/src/handoff.rs#L1370) conditionally appends a paragraph saying “The rest were refused by the agent ... or by something this record cannot name. That is not Tervin's gate”.

A briefing containing the two refusals triggers that paragraph. It incorrectly groups the Role refusal with the provider's refusal.

**Required change:** Update the explanatory paragraphs as well as `phrase`, `parse_refusal` and `refusal_markers`. Test a mixed briefing and its round trip.

## 2. Delivery contract

The central design decision to reuse `Decision::Deny` is correct, subject to the adapter assumptions above. A second arbiter settlement mechanism is unnecessary.

| Route | Current behavior | Assessment |
|---|---|---|
| Claude hook, older or unreadable version | `PassedOn` after acknowledgement, otherwise `Unheard` | Honest Ledger underclaim |
| Claude hook, recognized fail-closed version | `Stopped` on denial, including failed delivery | Sound under the existing `onFailure: block` contract |
| ACP permission request | `Stopped` before selecting or writing a refusal | Depends on unambiguous options and a compliant peer |
| ACP direct file write | Immediate seal, return before writing | Sound |
| ACP `terminal/create` | Immediate seal, return before spawning | Sound, omitted from the re-plan's non-reporting inventory |
| Codex app-server | Immediate seal before decline/cancellation settlement | Relies on the blocking approval protocol |
| Claude `can_use_tool` | Immediate seal before writing the control response | Relies on the blocking control protocol |
| `codex exec` | No arbiter request | No Role refusal record |

The key distinction is that `wait: None` specifies the arbiter's waiting budget. It is not evidence of delivery.

I found no ordinary, protocol-compliant Codex or `can_use_tool` case where an automatic Role refusal becomes an allowance. Codex terminates the session on failed delivery. Claude's control response write errors are ignored at [claude/mod.rs:1594–1601](crates/agent-runtime/src/claude/mod.rs#L1594), so the assertion that the runtime *received* the answer would remain unsupported.

The existing code and [denial_first.rs:274–344](crates/tervin-app/tests/denial_first.rs#L274) establish the important difference from round three. For the original 2.1.294 suspended-client case, the audit sequence is:

```text
requested → denied → undelivered
```

For an acknowledged answer on that version:

```text
requested → denied → delivered
```

Neither sequence seals a refusal Run. A fail-closed denial records `requested → denied` and a sealed refusal Run.

## 3. Arbiter placement and name table

**GO for the proposed ordering on a freshly launched Thread.** The prepared launch retains the selected Role. The launch callback installs its hold before `runtime.launch` at [work.rs:6710–6745](crates/tervin-app/src/work.rs#L6710).

A Role denial selected before [the publish guard and Rules evaluation](crates/tervin-app/src/state.rs#L4167) cannot reach an allow rule, grant lookup or approval hold. I found no re-admission mechanism after the `Decision::Deny` arm. Preserve the existing requested audit row and call-id association when adding that branch.

The name table covers the fixed execution and write routes I found in the registered adapters, subject to these qualifications.

| Host | Assessment |
|---|---|
| Native Claude | The four file-writing names agree with `CLAUDE_FILE_WRITES`. `Bash` and the normalizer's `BashOutput` are covered. Unknown names are safely refused under narrow sets. |
| ACP | `execute`, edit/delete/move, `fs/write_text_file` and terminal execution are covered. Include built-in and user-added ACP runtime ids, particularly `claude-code-acp`, which follows ACP semantics. |
| Codex | `shell` is the only name submitted to this arbiter. Other approval categories are declined separately. |
| Muse | Correctly deferred. It is absent from the production registry. |

**P3 — ACP's “any request carrying a command” is too broad.** [acp/mod.rs:2076](crates/agent-runtime/src/acp/mod.rs#L2076) recognizes only a string-valued `rawInput.command`. Otherwise the reported `kind` determines the name. This is classification of the protocol request, not independent verification of its effects. The ACP line should also specify host-provided writes and terminals. Container sessions refuse those services before the arbiter.

**P3 — The all-six clause is correct about the Role tool check.** It does not exempt the Thread from permission levels, Rules, publish guard or token limits. The no-Role case should also receive an explicit absence sentence to satisfy FR-012.

## 4. Claude's `--disallowed-tools`

**Acceptable as a best-effort additional restriction, provided the enforcement argument remains independent of it.**

The reported help establishes a supported spelling and comma- or space-separated argument syntax for the inspected CLI. The current argv construction is consistent with that syntax.

It does not establish:

- Recognition of every proposed tool name by every selectable binary.
- Precedence over conflicting allow arguments or settings.
- Combination behavior with another instance of the same flag.
- Whether a native exclusion produces a hook callback, control request or denial event.
- Enforcement on other versions, including 2.1.294.

The re-plan correctly avoids inventing an MCP wildcard. Its statement that MCP is held by the hook “alone” overlooks `can_use_tool`.

**P3 — Reconcile the decision to pass the flag with [plan.md rule 3](specs/012-coordinator/plan.md#L145) and D1.** The earlier decision explicitly withheld it pending real CLI verification. The new plan can supersede that decision, but should say so and describe the flag as requested additional protection with unverified runtime behavior. No live verification is needed to establish an argv-only claim.

## 5. Round-three disposition and remaining factual corrections

| Earlier finding | Disposition |
|---|---|
| Approvals 1 — socket write is insufficient | **Closed for the original Ledger case.** Event readers remain unsafe. |
| Approvals 2 — denial collector | **Acceptable revised semantics.** Document it as decisions made, without implying prevention. |
| Approvals 3 — disclosure projection | **Closed by design.** Explicitly carrying `role` through `payload_row` is correct. |
| Approvals 4 — failed-hook wording | **Partially closed.** Missing unreadable-version and absent-hook cases. |
| Approvals 5 — unconditional sealing | **Partially closed.** Additional contradictory requirements remain. |
| Approvals 6 — Block-to-Run wiring | **Closed by withdrawal**, with a changed factual baseline described below. |
| Observer note | **Partially closed.** `Unanswered` survives, but structured Role attribution has no carrier. |
| IPC B3 P2 — automatic Rules deny | **Closed for the original input.** Removing the person-answer promise is correct. The fallback and request-scope defects remain. |

Additional **P3** corrections:

- `release_hold` is used on failed **resume**. A failed board launch currently removes `placing` at [work.rs:6758](crates/tervin-app/src/work.rs#L6758), without removing the launch hold. Specify the cleanup explicitly, and retain the hold after a successful runtime start followed by a persistence error.
- The delivery marker is an additional audit row whose actor is currently `tervin` at [state.rs:4086–4104](crates/tervin-app/src/state.rs#L4086). Specify that `role-tools` and the Role id belong on the initial `denied` row. Do not describe the marker as replacing it.
- Agent Block-to-Run wiring now exists. [agent_blocks.rs:416–433](crates/tervin-app/src/agent_blocks.rs#L416) calls [ledger::record_agent_block](crates/tervin-app/src/ledger.rs#L267). A correlated executed call following an unconfirmed refusal can be sealed `Observed` through [gate_of_call](crates/block-engine/src/store.rs#L2276). Say **no refusal Run**, avoiding the broader “no Run”.
- Update [spec.md US3, FR-004, FR-005, SC-004 and Assumptions](specs/012-coordinator/spec.md), including acceptance case 1. They still prescribe the old flag, preview shape, delivery and `Ungated` behavior.
- Update `ROLE_READ_HELD` and `ROLE_SUBAGENT_NOTE` alongside `ROLE_TOOLS_NOTE` in [useSettings.ts](ui/src/surfaces/settings/useSettings.ts#L430). All three describe future enforcement.

## What must change for GO

1. Preserve and restore the immutable tool snapshot across Task Thread resume.
2. Require renewed review when an automatic refresh changes the tools or enforcement terms.
3. Make the observer carry structured Role attribution and prevent unconfirmed refusals from being presented as stopped across Specs and handoff readers.
4. Close the ambiguous ACP option-selection case and document the blocking-protocol assumptions.
5. Correct the Claude and Codex clauses for unavailable hooks, unknown versions, fallback, direct refusals and unavailable `exec` launches.
6. Make native-flag conflict wording reflect actual arguments, and reconcile the verification decision.
7. Add regression cases for these paths using local fixture peers, real socket handling, stored Thread resume and modal refresh. Align the remaining acceptance criteria with the delivery contract.

**NO-GO for building US3 as currently written.** The existing arbiter and delivery machinery are suitable foundations. The outstanding defects are in snapshot lifetime, consent, adapter assumptions and the claims made from their results.