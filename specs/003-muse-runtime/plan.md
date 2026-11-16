# Implementation Plan: Muse Code runtime adapter

**Branch**: `003-muse-runtime` | **Date**: 2026-11-15, re-checked 2026-11-16 | **Spec**: [spec.md](spec.md)

**Input**: `specs/003-muse-runtime/spec.md`, checked against the tree at `2336885`
(`plans-003-004-016-023-026`), then re-checked on 2026-11-16 against `0c4f52c`
(`origin/v3-p4-models`) and against the installed Muse Code 1.4.20 by running it
([research.md](research.md)). The re-check's changes are in "Re-plan, 2026-11-16" below; where it
and an earlier paragraph disagree, the re-plan is the one that holds.

## Summary

A fifth adapter family, `crates/agent-runtime/src/muse/{mod,protocol,normalize}.rs`, speaks MSP v1
over the stdio of one `muse serve` child per Thread. It is registered in `RuntimeRegistry::new` with
the Rules arbiter, as Claude, Codex and every ACP agent already are. Every `approval/request` reaches
the arbiter with `wait: None`; the answer is one of Muse's own `availableChoices` with `scope: once`,
never a standing grant. Around it: discovery reads `--version` and the model catalogue through a
short-lived echo session (US1, US3); cost, context and resume map onto existing fields (US3); what
Muse loaded is read per Thread, and `--trust-workspace` waits for a second consent over the bytes it
would load (US4). Two event names are added to `tervin-core`, `question.asked` and
`question.answered`, which specs 027, 032 and 048 are already waiting for.

The spec's wire facts were read on Muse Code 1.4.14 on 2026-11-03. The installed launcher has since
updated itself to 1.4.20 (see below), so T001 re-reads the schema before any wire type is written.

Protected, each covered by one `review-gate.md` (T004): the approval answer mapping and the
`Answering` value an MSP request carries; the arbiter's `ActionKind` mapping in
`crates/tervin-app/src/state.rs` for Muse's subject kinds; the refusal of every approval mode but
`promptUnmatched`; registration with the arbiter; two new IPC commands (`thread_answer_question`,
`muse_workspace_trust`); the Ledger wording for a request parked at quit. No SQLite schema step: the
trust consent is a `kv` row beside `consent_key` (`crates/tervin-app/src/state.rs`, `record_consent`).
No new outbound call by Tervin: the child talks to its own provider, as Claude and Codex do, and
`MUSE_NO_AUTO_UPDATE=1` on every spawn stops the launcher's own update check.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for the launch modal, the
approval card, the Agents question card and the Thread panel.

**Primary Dependencies**: none new. JSON-RPC is written by hand, as `acp/` and `codex/app_server.rs`
do.

**Storage**: none new. Workspace trust is a `kv` key in the workspace store, the shape of
`record_consent` and `forget_consent`.

**Testing**: `crates/agent-runtime/tests/muse_session.rs` with a hand-written MSP peer (Python over a
real pipe, the shape of `acp_session.rs`); `crates/agent-runtime/tests/muse_echo.rs` against the real
host with `--provider echo`, returning early with `Located`'s reason when `muse` is absent;
`TERVIN_LIVE_MUSE=1` for the real host with a real model and a real denial;
`crates/tervin-app/tests/capability_surface.rs`; `pnpm exec vitest run --maxWorkers=4`.

**Tool version read**: superseded on 2026-11-16, when `muse` was run (research.md). The paragraph
as it was: `muse` was not run in this planning session (execution was refused by the
session's permission system). Read as files instead: `~/.local/bin/.muse-release-info.json` says
`"version":"1.4.20-R8619.1"`, channel `muse-stable`, and `~/.local/bin/` holds
`muse-bin-1.4.20-R8619.1` beside the launcher, both dated 2026-11-14. The spec's 1.4.14 is therefore
stale, and its schema fingerprint `sha256:c94c3d1f…` may be too. Also observed: in this session's
inherited PATH, `which muse` answers `/Applications/cmux.app/Contents/Resources/bin/muse`, a bash
wrapper from another terminal product that searches PATH for the real `muse` and installs its own
hooks (its first lines, read as data). That is not Tervin's resolution path, which is the login
shell's (`tervin_core::binaries`), but it is a second program answering to the same name (Q4).

**Constraints**: nothing is answered `approvedForSession`, `approvedPolicyAmendment` or `allowAll`;
a request with no `denied` choice stays unanswered; `--disable-sandbox`, `--disable-shell`,
`--disable-write`, `--no-session-log`, `--listen` are never passed; a field MSP omits stays absent,
never zero; nothing behind `--experimental` is called.

**Scale/Scope**: three new modules, one registry line, two test families in `capability_surface.rs`
and `useLedger.ts`, two event names, two IPC commands, one `state.rs` mapping, four UI slots, one
document section.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | Every capability starts `Partial` with the observation that upgrades it; `native_permission_bridge` rises per session only after `resolvedBy: user`; Muse's own policy or judge is drawn as `ProviderNative`; a parked request says so; schema drift downgrades rather than hides. |
| II Real-thing testing | Pass | A real MSP-shaped peer over a real pipe for the gate; the real host under `--provider echo` for the handshake; the real host and model behind `TERVIN_LIVE_MUSE=1` for a real denial. |
| III Consent | Pass | `--trust-workspace` only after consent to a digest of the bytes Muse would load; a changed byte withdraws it. A question is answered only by a person. |
| IV Gate integrity | Pass with required review | T004 before every `[REVIEW]` task. Allow is a once-only choice from Muse's list; nothing standing is ever sent. |
| VII One list | Pass | `FAMILIES`, `AGENT_NAMES` and `RuntimeRegistry::new` each gain one row; no second list of runtimes. |
| VIII Smallest change | Pass | `ArbiterRequest`, `Answering`, `Located`, `CostSnapshot`, `SessionMetadata`, the open deadline kind and `SHELL_TOOLS`'s existing `"shell"` are reused as they are. |

## Spec claims checked against the tree

Verified by symbol at `2336885`: no Muse adapter (`crates/agent-runtime/src/` holds `acp`, `claude`,
`codex`, `local`; "muse" appears only in Stint fixtures and `handoff.rs`'s Stint packet text);
`RuntimeRegistry::new` registering Claude, Codex, `known_acp_agents()` with the arbiter and
`known_local_endpoints()` without; `ArbiterRequest { thread_id, runtime_id, tool_name, input, cwd,
wait, answering }`; `PermissionArbiter::decide`; `LaunchConfig.binary` and `.effort`; `LaunchChoice`
with `efforts`; `SessionMetadata { resume_id, slash_commands, hook_runs, .. }`; `CostSnapshot` with
`context_used` and `context_window`; `DecisionAuthority::ProviderNative`; `EventPayload::SubagentProgress`
and `SubagentFinished`; `Capabilities` with every field FR-004 names, `concurrent_turns` and
`interrupt` included; `FAMILIES` in `crates/tervin-app/tests/capability_surface.rs` with four rows;
`AGENT_NAMES` in `ui/src/surfaces/ledger/useLedger.ts` with nine; `threads.deadline.open` and
`.open.why` in `ui/src/lib/strings.ts`, read by `ui/src/lib/deadline.ts`; `workspace_dir_consent`,
`record_consent`, `Consent::Stale`; `SHELL_TOOLS = ["Bash", "execute", "shell"]` and the arbiter's
`ActionKind` match (`Command`, `FileWrite`, `NetworkRequest`, else `ToolCall`); `tagFor` in
`ui/src/surfaces/terminal/useFleet.ts`.

### Already built

- Nothing of Muse. Every piece the spec reuses exists, and the Codex app-server adapter (spec 027,
  `crates/agent-runtime/src/codex/app_server.rs`) is now a second worked example of a runtime that
  asks over JSON-RPC and is answered by the arbiter with `wait: None` and
  `Answering::HumanOnce`.

### Where the spec is wrong or stale

1. **The installed version is 1.4.20-R8619.1, not 1.4.14.** The launcher updated itself on
   2026-11-14, as the spec warned it could. Every wire fact in the spec's Context was read on 1.4.14;
   T001 regenerates the schema and records what moved before T006 writes a type.
2. **"Codex does not take the arbiter because `codex exec` never asks" is now false.** Codex is
   registered with the arbiter (`registry.rs`, the comment "Codex's app-server asks before running a
   command its sandbox would block"); spec 027 built it.
3. **`ArbiterRequest` has an `answering` field the spec does not mention.** `Policy` lets a Tervin
   allow rule or standing grant answer; `HumanOnce` lets only a deny rule answer on its own. Which
   one a Muse request carries is a gate decision (Q2).
4. **The spec has no path for a person's answer to reach a `userInput/request`.** `AgentSession` has
   `send_input`, `interrupt` and `set_permission_mode`, and no IPC command answers a question. This
   plan adds `AgentSession::answer_question` (default: refused, "this runtime asks no questions")
   and `thread_answer_question`, a protected IPC change, shared with spec 027's Codex questions
   (027 T025 left its emitting half blocked on this spec) and drawn by 048 T064.
5. **The workspace trust consent needs its own command.** `workspace_dir_consent` checks `.tervin/`'s
   digest only; US4.2 needs a second, `muse_workspace_trust`, also protected.
6. **US2.1's "under that kind's name" leaves Muse's file writes classified as a generic tool call.**
   The arbiter maps by tool name, and `fileAccess` is not `Write`. This plan maps `fileAccess` with a
   write access to `ActionKind::FileWrite` and `network` to `NetworkRequest` in `state.rs`; shell
   needs no change because `"shell"` is already in `SHELL_TOOLS`.
7. **`MUSE_NO_AUTO_UPDATE=1` is required on discovery's `--version` and echo spawns too**, not only on
   launch (FR-009): the launcher checks for updates on every invocation.
8. **Stale line references**: `docs/AGENTS.md`'s Codex section is now "## Codex, and what it cannot
   do" (`:27`); "Reading the permission status" is at `:457`, not `:406-425`; "How long an agent waits
   for you" is a `###` at `:514`, not `:463`. `FAMILIES` is at `capability_surface.rs:765`, not
   `:657`. `ArbiterRequest` is at `runtime.rs:557`, not `:417`.
9. **The design references (`Tervin.dc.html` D:nnn) are superseded by spec 048.** The modal's model
   group, the approval card, the Agents question card and the Thread panel are 048's screens (table
   below).
10. **Other specs are waiting on this one**: 008 T028, 009 T017, 012 T024, 027 T025 (follow-up), 029
    T053 to T055, 030 T013 and T014, 032 T037, 033 T046, 048 T064. Each owns its own half; nothing of
    theirs is built here.

## Re-plan, 2026-11-16

Muse Code 1.4.20 (`1.4.20-R8619.1`) was run on this machine with `MUSE_NO_AUTO_UPDATE=1`: its
version, every help text the plan depends on, the offline schema export, and two handshakes over a
real pipe with the echo provider and the network denied ([research.md](research.md) R1 to R6).
Nobody logged in, no session was started and no model turn ran. What that changed:

11. **`muse acp` exists and the spec does not know it.** It serves ACP v1, and it answered the
    exact `initialize` Tervin's ACP adapter sends with `protocolVersion: 1`, `loadSession: true`,
    image prompts and a `muse-login` auth method (R4). Tervin's ACP adapter already gates
    `session/request_permission` through the arbiter, so one `AcpAgentSpec` row would run a Muse
    Thread with no new protocol code. Three things decide whether that row would be gated, and
    none is observed: which modes Muse offers over ACP, which one a session starts in, and whether
    it asks or runs commands itself. One more is known and is a gate question: the ACP adapter
    withholds only modes whose name begins "bypass" (`SessionMode::names_a_bypass`), so a Muse
    mode spelled `allowAll` would be offered. A person can already add `muse acp` under Settings ›
    Agents › Add an ACP agent, with no code and with both of those true. Q5.
12. **The fingerprint and the counts moved**: `sha256:283b1b12…07f0`, 75 methods, 47
    notifications (R5). Every other wire fact in the spec's Context still holds, with additions
    the approval path has to handle: `-32051 approvalAlreadyResolved`, `-32054
    approvalReviewerUnavailable`, `-32058 approvalBrokerUnavailable` (retryable), `-32059
    approvalResolving`, and a seventh subject kind, `computerUseTakeover`.
13. **`model/list` needs no session.** It answered after `initialize` alone (R6), so FR-005's
    "short-lived echo session" is `initialize` and `model/list` on `muse serve --provider echo`,
    with no `session/start` and nothing written to a session log. On this install every row has
    `variants: "unknown"` and `cost: null`, so the effort control is hidden and no row is priced.
14. **Plan Q4's test cannot see the wrapper it was written for.** cmux's `muse` passes `--version`
    through (R1), and this session's inherited PATH finds it first: the discovery test written
    today read the real Muse line through it. The test still refuses a binary that is not Muse at
    all. The wrapper also runs `cmux hooks muse install --yes` before `muse acp` inside a cmux
    terminal, because `acp` is not on its list of one-shot commands; `serve` is.
15. **Muse's LLM approval judge is on by default** for "Prompt-bound calls" (top-level help), and
    `serve` takes no flag for it. Whether the judge settles a request before `approval/request`
    reaches Tervin is not observed; if it does, a request it approves is never Tervin's to answer.
    US2.4 already draws such a resolution as Muse's. Q6.
16. **`userShell` has to be requested.** `grantedCapabilities` was empty because none was asked
    for; US1.2's `userShell` items need `requestedCapabilities: ["userShell"]` in `initialize`.
17. **The exit-code table was not re-observed** (R5): neither the help nor the schema states it.
    T005's exit-code test waits on a source for it.
18. **`session/tokenUsage` now carries a counted-once `promptTokens`** that clients are told to
    display rather than re-derive. T024 still decides how it maps onto `CostSnapshot`.
19. **`sandboxAvailability: unavailable` from the probe is the probe's**: the host ran inside the
    seatbelt profile that denied it the network, and one sandbox cannot be applied inside another.
    Spec 008 must not read it as this machine's answer.

### What was built on 2026-11-16, and what was not

Built, test first, each test seen failing: `agent-runtime/src/muse/` with discovery through
`tervin_core::binaries`, the version line parsed from the recorded bytes, a binary that is not Muse
Code refused with its own words quoted, `MUSE_NO_AUTO_UPDATE=1` on the `--version` spawn, the
capability declarations with every gap's reason and nothing `Supported`, and the `initialize` and
`model/list` parsers with the schema drift line, read from the recorded bytes. Nothing registers
it, so no surface shows it.

Not built, and why:

- **T009, the question events**, moves to land with T032, its first emitter. An event name with no
  producer would put a count in ARCHITECTURE.md that nothing in the tree can make true; 027 T025's
  follow-up can pull it forward if Codex's questions emit first.
- **The framing and the session** (T005's first test, T010, T011) wait on T002's profile id: a
  `session/start` without an explicit `permissionProfile` takes the host default, which the spec
  records as `:unrestricted` ("no approval and no sandbox").
- **Discovery's `model/list` spawn** (T023's half) is review item (i): a spawn of `serve` on every
  Settings open. Its parser is built.
- Everything `[REVIEW]` and everything `[BLOCKED: owner]`.

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| Muse group in the model Select, the runtime line, the empty-catalogue note | `LaunchModal` (048 T067) | 4 |
| Stages and `suggestedPrefix.label` as text, "waiting since", the open deadline kind | `ApprovalCard` (048 T048) and the Agents waiting card (048 T063) | 3 and 4 |
| A Muse question with its options | Agents question card (048 T064, waiting on this spec) | 4 |
| Schema drift line, "workspace untrusted", the trust consent sheet | `ThreadPanel` (048 T097) | 7 |
| Muse's row in Agent tools | Settings, one page (048 T089); spec 009 T017 places it under Meta | 6 |

## Open questions

Each with this plan's default:

- **Q1 (spec decision)** At quit with a Muse approval pending: leave it parked, or send the denied
  choice before EOF? Default: parked. T037.
- **Q2 (new)** `Answering::HumanOnce` or `Policy` for a Muse request? Under `promptUnmatched` Muse's
  own saved rules have already passed what they cover, and Tervin's answer is the decision for the
  rest, which is the Codex case. Default: `HumanOnce`, as Codex. T038.
- **Q3 (spec decision)** The three design gaps (Muse model group, the deadline sentence, the
  question card). Default: composed from 048's vocabulary and listed in 048's `seen.md`. T039.
- **Q4 (new)** A `muse` resolved by the login shell that is a wrapper from another product. Default:
  accept what `tervin_core::binaries` resolves, show the resolved path and the full `--version`
  text on the runtime line, and register nothing as Muse Code when `--version` does not begin
  "Muse Code". T040. **Re-plan**: the `--version` test is built and refuses a binary that is not
  Muse, but it cannot see cmux's wrapper, which passes `--version` through (point 14). Only the
  resolved path can, so the owner's choice is between accepting a wrapper and refusing a path.
- **Q5 (re-plan)** `muse acp` exists (point 11). Default: the MSP adapter stays the plan of record,
  because it carries what ACP cannot: the multi-stage requirement guard, who resolved a request,
  approvals parked across a restart, the catalogue, token usage and the schema fingerprint.
  `muse acp` becomes a second, separate known ACP row (the `claude-code` and `claude-code-acp`
  precedent) only after one ACP session has been observed asking through
  `session/request_permission`, with `MUSE_NO_AUTO_UPDATE=1` on its spawns, and with Muse's
  all-allowing mode withheld as a bypass is. T044.
- **Q6 (re-plan)** The approval judge (point 15). Default: do not turn it off from Tervin, since the
  setting's key is unread and `-c` refuses an unknown key; T002's live probe records whether a
  judge decision precedes `approval/request`, and the bridge's note already says Muse's judge can
  settle a request. T045.

## Project Structure

### Documentation (this feature)

```text
specs/003-muse-runtime/
├── spec.md
├── plan.md          # this file
├── research.md      # written by T001 and T002
├── review-gate.md   # written by T004
└── tasks.md
```

### Source Code (repository root)

```text
crates/agent-runtime/src/muse/{mod,protocol,normalize}.rs   # NEW
crates/agent-runtime/src/{lib,registry,runtime}.rs           # module, registration, answer_question
crates/agent-runtime/tests/{muse_session,muse_echo}.rs       # NEW
crates/tervin-core/src/events.rs                             # question.asked, question.answered
crates/tervin-app/src/{state,commands,lib}.rs                # ActionKind mapping, two commands
crates/tervin-app/tests/capability_surface.rs                # FAMILIES
ui/src/surfaces/ledger/useLedger.ts, ui/src/lib/{api,strings}.ts
ui/src/components/LaunchModal.tsx, ui/src/design/tervin/ApprovalCard.tsx,
ui/src/surfaces/agents/, ui/src/components/ThreadPanel.tsx
docs/ARCHITECTURE.md, docs/AGENTS.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| Two tasks blocked on running `muse` | The schema and the gating profile must be read from the installed host | Writing wire types from a 1.4.14 reading would claim a contract nobody re-checked |
| Two new IPC commands | A question needs an answer path, and trust needs its own digest | Reusing `workspace_dir_consent` would widen a `.tervin/` consent to files it never showed |
