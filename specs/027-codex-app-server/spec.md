# Feature Specification: Codex app-server runtime adapter

**Feature Branch**: `027-codex-app-server`
**Created**: 2026-11-03 (written against `f4d0a10`)
**Status**: Draft
**Input**: "Three equal hosts. Every action an agent takes is gated by Tervin Rules where the host offers a gate (whatever Codex's app-server offers, if it offers one) and drawn as observed where it does not."

## Context

Codex runs today over `codex exec --json`, one process per turn (`crates/agent-runtime/src/codex/mod.rs:1-11`,
`codex/runtime.rs:1-12`, `turn_args` `:478-516`), stdin closed (`:566`), registered without the arbiter
(`registry.rs:141-144`). The adapter declares `native_permission_bridge: Unsupported` (`:221-223`),
`hooks: Unsupported` (`:227-229`), `multi_turn: Partial`, `concurrent_turns: Unsupported`, `interrupt:
Partial` (`:249-259`), no modes (`:359-363`), refuses `set_permission_mode` (`:758-764`), reports
`tervin_can_intercept: false` (`:789-802`); `the_permission_capability_says_tervin_cannot_gate_codex`
(`:1213-1229`) pins it and `docs/AGENTS.md:19, 33-36` say "Tervin Rules cannot gate Codex". All of that
is true of `exec` and false of Codex: `codex exec --help` has no `-a`, and `codex-rs/exec/src/lib.rs` on
`main` sets `AskForApproval::Never` and rejects every approval request with `-32000` (docs/research/2026-11-03-factory/host-codex.md
§0 point 1, §2). The normaliser was captured on codex-cli 0.146.0 (`normalize.rs:5`), carries a `serde(alias)`
for both casings (`:24-33, 553-580`) and reports no money (`:188`). Installed: `codex-cli 0.163.0`.

`codex app-server` (experimental in `codex app-server --help`, 0.163.0) is JSON-RPC over stdio, `--listen
stdio://` by default: `initialize {clientInfo, capabilities}`, `initialized`, `thread/start {cwd, model?,
approvalPolicy, approvalsReviewer, sandbox, config, serviceName}`, `turn/start {threadId, input: [{type:
"text", text}], effort?}`, `turn/steer {threadId, input, expectedTurnId}`, `turn/interrupt`,
`thread/resume`, `thread/fork` (docs/research/2026-11-03-factory/host-codex.md §3.1-3.3). The server blocks the turn on
`item/commandExecution/requestApproval` until the client answers `{decision}` from `accept |
acceptForSession | acceptWithExecpolicyAmendment | applyNetworkPolicyAmendment | decline | cancel`, and
on `item/fileChange/requestApproval` from `accept | acceptForSession | decline | cancel`;
`item/permissions/requestApproval` is answered `{permissions: <granted subset>, scope}` and
`item/tool/requestUserInput` with `{answers}` (§3.4). Every method and decision string is in the 0.163.0
binary (§3.6). Notifications: `thread/status/changed {active {activeFlags: [waitingOnApproval |
waitingOnUserInput]}}`, `turn/completed`, camelCase `item/started|completed`,
`item/commandExecution/outputDelta`, `thread/tokenUsage/updated`, `turn/plan/updated`,
`hook/started|completed`, `item/autoApprovalReview/*`, `serverRequest/resolved` (§3.5).
`approvalsReviewer: auto_review` (`--approve-for-me`) is a model subagent, never a human gate (§1).
`on-request` asks only when Codex's sandbox would block the action or the model asks; a sandbox-allowed
action arrives on `item/started` and nothing else (§5.4). OpenAI's own Claude Code plugin answers every
server request `-32601` and starts threads `approvalPolicy: "never"` (§3.1): Tervin would be the first
client on this machine that answers. Not verified (§9): no live turn; the protocol was read from `main`
and only its names confirmed in the binary; whether the owner's `config.toml` forbids `on-request` or `user`.

Reused: `PermissionArbiter`, `ArbiterRequest`, `ArbiterDecision::{Allow, Deny}` (`runtime.rs:417-456`),
called as ACP calls it with `wait: None` and fail-closed without an arbiter (`acp/mod.rs:976-1003`); the
Partial-until-fired pattern (`claude/mod.rs:237-242, 902-916`); `permission.requested {interceptable}`,
`permission.granted|denied {authority}` and `DecisionAuthority::{Tervin, ProviderNative}`
(`crates/tervin-core/src/events.rs:475-502, 192-199`); `runtime.unclassified` with `raw` (`:35, 539`);
`ThreadState::WaitingForPermission` (`tervin-core/src/thread.rs:23`); `LaunchConfig.{permission_mode,
effort, env}` (`runtime.rs:149-193`); `AgentMode::is_bypass` (`:365-378`); `HookRun` (`:312`); `Isolation`
(`tervin-core/src/work.rs:166-174`); `RoleGlyph::Reviewer` (`crates/tervin-work/src/model.rs:333-341`);
`Located::Unproven` (`binaries.rs:87-98`); stderr kept as diagnostics and a dead turn's report
(`codex/runtime.rs:614-645, 679-698`); the real-pipe test shape of `crates/agent-runtime/tests/acp_session.rs:1-70`;
`TERVIN_LIVE_CODEX` (`codex/runtime.rs:1345-1355`). A new module must be named in `docs/ARCHITECTURE.md`
(`ui/src/lib/docs.cratemap.test.ts:224-255`).

## Design authority

- Thread card and graph node, `Tervin.dc.html:563-568`: the CDX rows (D:564, D:568) draw `cost: null`
  and `tokIn: null`, the node rows "not reported by this runtime" (D:911, D:914). Tokens (D:911) becomes
  `thread/tokenUsage/updated`; Cost (D:914) stays "not reported by this runtime" (`normalize.rs:188`);
  Runtime (D:910) reads "Codex CLI 0.163.0, app-server" for a Thread, "Codex CLI 0.163.0, exec,
  observed" for a one-shot, never "managed pane".
- "Waiting on you" (D:485; legend D:874; rail badge D:653; bell row D:661) is drawn from
  `thread/status/changed` carrying `waitingOnApproval` and from Tervin's own pending request, both as
  `ThreadState::WaitingForPermission`; a Thread with no open request never carries it.
- Gate node rows D:930-941. `DEADLINE` (D:492) names ACP and the hook only; a Codex request blocks the
  turn with no timer, so Deadline kind draws the product's open kind, "waits for your answer"
  (`ui/src/lib/strings.ts:922-923`), and the deadline flag (D:936-937) and its alert (D:1025) are never
  set on a Codex gate. A Codex sentence in `DEADLINE` is a design gap, the one spec 003 names for Muse.
- Inspector sheet D:370-392: `item/permissions/requestApproval` and `item/tool/requestUserInput` are
  questions, composed as spec 003 composes `userInput/request`: kind chip "Question" (D:373), one row per
  entry or question (D:384-386), the options as 30px actions (D:388-390). Design gap.
- Launch modal D:414-456: the OpenAI row's `why: "codex not found on PATH"` (D:496) is `Located`'s
  sentence; the runtime line (D:433) reads "Runs on Codex CLI 0.163.0 at <resolved path>"; the role's
  `mode` (D:438) picks the sandbox (US5); Isolation (D:441-442) is spec 008's; the Model providers
  OpenAI row (D:1428) is spec 009's, fed by this spec's `Discovery`.
- Settings › Spend: "Codex and LM Studio report none" (D:1440) stays true for money; the sub of Cap per run (D:1439)
  names enforceability per runtime (spec 016 E3; D:1442 is spec 006's allowlist), for Codex "gated for what Codex asks about; actions
  inside its sandbox are observed".
- No new pixels: the permission sentence (`ui/src/components/ThreadPanel.tsx:1035-1061`,
  `strings.ts:845-846`), the Gate chip (`:2774-2783`), the "Tervin gates" chip
  (`ui/src/surfaces/settings/agents.tsx:271-277`) and the observed marker (`useThreads.ts:411-414`) read
  `PermissionState` and `Capabilities` and draw what this spec declares.

## User Scenarios & Testing

### User Story 1 - A Codex Thread runs over the app-server (Priority: P1)

A user launches Codex from the composer or a Board Task and gets one live session: messages stream,
commands and file changes arrive as items, and the Thread stays open between turns.

**Why this priority**: the gate (US2) rides on this connection; without it Codex stays a one-shot.

**Independent Test**: `crates/agent-runtime/tests/codex_app_server.rs` drives a hand-written JSON-RPC
peer (a Python script in the shape of `acp_session.rs:40-70`) over a real pipe, handed to the adapter as
`LaunchConfig.binary`, in a temporary Git repository.

**Acceptance Scenarios**:

1. **Given** `codex` resolves (`tervin_core::binaries`) or `LaunchConfig.binary` names an install,
   **When** the user launches, **Then** Tervin spawns `<absolute path> app-server` with cwd = the
   worktree, stdio piped, stderr kept as diagnostics, `kill_on_drop`; sends `initialize {clientInfo:
   {name: "tervin", title: "Tervin", version}}`, `initialized`, `thread/start {cwd, model?,
   approvalPolicy: "on-request", approvalsReviewer: "user", sandbox: "workspace-write", serviceName:
   "tervin", config: {model_reasoning_effort?}}`, then `turn/start {threadId, input, effort?}` when a
   prompt was given. The returned thread id is the Thread's `resume_id`.
2. **Given** `item/started|completed`, **Then** `agentMessage`, `commandExecution`, `fileChange`,
   `mcpToolCall`, `webSearch`, `plan` and `reasoning` map through `CodexNormalizer`'s camelCase names
   (`normalize.rs:553-580`); `item/commandExecution/outputDelta` is `command.output`; `turn/completed`
   is idle; any other kind, notification or server request is `runtime.unclassified` with `raw`.
3. **Given** `thread/start` returns an error (a `configRequirements` forbidding `on-request` or `user`),
   **Then** the launch fails with the error's text on the Thread; nothing is retried with a weaker policy.
4. **Given** `initialize` is unanswered within `CATALOGUE_TIMEOUT` (`codex/runtime.rs:87`; an older
   binary), **Then** the Thread falls back to `codex exec --json`, the Runtime row says "exec, observed",
   and `capabilities()` and `permissions()` return today's exec declarations unchanged
   (`codex/runtime.rs:208-261, 789-802`), to which `the_permission_capability_says_tervin_cannot_gate_codex`
   moves.

### User Story 2 - Codex's approvals are answered by Tervin Rules (Priority: P1)

When Codex asks to run a command or apply a patch outside its sandbox, the request reaches the Rules
engine and the approval sheet, and a denial is one Codex honours.

**Why this priority**: the gate is the product; the app-server offers a real blocking request, so
"observed" would be dishonest.

**Independent Test**: in `codex_app_server.rs`, the peer handshakes and sends
`item/commandExecution/requestApproval {threadId, turnId, itemId, kind: "command", command: ["touch",
"side-effect"], cwd, reason}`; the test arbiter denies. Asserts: the response is `{decision: "decline"}`,
no `side-effect` file exists, `permission.requested {interceptable: true}` then `permission.denied
{authority: Tervin}` were emitted. A second scenario allows and asserts `accept`, never
`acceptForSession`. A third sends `item/fileChange/requestApproval` after an `item/started` `fileChange`
with `changes[].diff` and asserts the arbiter saw `tool_name: "apply_patch"` and the diff. Behind
`TERVIN_LIVE_CODEX=1` the same file starts a real thread with `sandbox: "read-only"`, asks Codex to
write a file, and asserts a request arrived, was declined, and the file is absent.

**Acceptance Scenarios**:

1. **Given** `item/commandExecution/requestApproval`, **Then** the arbiter is asked with `runtime_id:
   "codex"`, `tool_name: "shell"`, `input: {command, cwd, commandActions, reason,
   networkApprovalContext, kind}`, `wait: None` (Codex is blocked inside the request, the ACP reason).
   `Allow` answers `accept`; `Deny` answers `decline` (Codex is told, the turn continues); the user's
   Stop on the sheet or `interrupt()` answers `cancel`; no arbiter, `decline`.
2. **Given** any decision, **Then** `acceptForSession`, `acceptWithExecpolicyAmendment` and
   `applyNetworkPolicyAmendment` are never sent: each widens Codex's own cache past the action the rule
   evaluated. A Tervin approval scoped to the task or workspace (`docs/AGENTS.md:434`) is Tervin's own
   standing rule and still answers each request one at a time (`acp_session.rs:19-21`).
3. **Given** `item/fileChange/requestApproval`, **Then** `tool_name: "apply_patch"` with the item's
   `changes[].{path, kind, diff}` and `reason` as input; the sheet shows the diff (spec 022 reads the
   same two names).
4. **Given** `item/permissions/requestApproval`, **Then** it is a question listing
   `permissions.fileSystem.entries[].{path, access}` and `network`, answered `{permissions: <the entries
   the user granted>, scope: "turn"}`; dismissing grants nothing. `item/tool/requestUserInput` and
   `mcpServer/elicitation/request` are `question.asked` / `question.answered` (spec 003 FR-010; spec 032's
   row reads them); an elicitation Tervin has no form for is `{action: "decline"}`.
5. **Given** `thread/status/changed` with `waitingOnApproval` or `waitingOnUserInput`, **Then** the
   Thread is `WaitingForPermission` until `serverRequest/resolved` for that request.
6. **Given** a `commandExecution` item completes `declined` with no request Tervin answered, **Then**
   `permission.denied {authority: ProviderNative}` credits Codex (`docs/AGENTS.md:59-61` stays true);
   `item/autoApprovalReview/*` is drawn "decided by Codex's auto-review", `ProviderNative`; a
   `hook/completed` with `status: blocked` is a denial credited to the user's own hook, unless its
   `sourcePath` is the hook spec 029 installs, which is Tervin's and is drawn as spec 029 US5 says.
7. **Given** Tervin quits with a request open, **Then** the child dies with the Thread (`kill_on_drop`)
   and the Ledger row reads "unanswered; the turn ended with Tervin", never "denied".

### User Story 3 - What the capability strip may say (Priority: P2)

**Independent Test**: unit tests in `codex/app_server.rs` on the static set and on a session before and
after the first answered request; `every_capability_a_runtime_declares_absent_says_why`
(`crates/tervin-app/tests/capability_surface.rs:689`) walks the static set through `FAMILIES`
(`:657-667`, the `codex` row unchanged).

**Acceptance Scenarios**:

1. **Given** launch, **Then** `native_permission_bridge` is `Partial`: "Tervin Rules answer every
   approval Codex asks for. Codex asks when its sandbox would block the action or when the model asks;
   actions inside the sandbox are observed, not gated. Unproven until the first request is answered in
   this session." `permissions()` reads `tervin_can_intercept: false` with "installed as the app-server's
   reviewer but not consulted yet" (`docs/AGENTS.md:414-417` wording); `discover()`'s note
   (`codex/runtime.rs:319-322`) says the same and keeps the `exec` sentence for one-shots.
2. **Given** the first `requestApproval` answered and its `serverRequest/resolved` observed, **Then** the
   session's `native_permission_bridge` is `Supported` and `tervin_can_intercept` is true with the
   sentence of 3.1 minus its last clause (`claude/mod.rs:902-916`).
3. **Given** the static set, **Then** `multi_turn`, `resume`, `interrupt`, `tool_events`, `file_edits`,
   `model_selection` are `Supported`; `concurrent_turns` is `Partial` ("a prompt sent while a turn runs
   is steered into it with `turn/steer`; Codex refuses with `activeTurnNotSteerable` when it cannot");
   `hooks` is `Partial` ("Codex runs its own hooks and reports them as hook/started and hook/completed;
   this spec installs none of Tervin's own"; spec 029 US5 adds Tervin's deny-only hook and moves this row); `cost_reporting`, `plan_mode`, `reasoning_text`, `image_input`,
   `mcp` keep today's notes reworded for the app-server; `subagents` and `remote_execution` stay
   `Unknown` until a `collabAgentToolCall` item is observed.

### User Story 4 - Steer, interrupt, resume, and the headless one-shot (Priority: P2)

**Independent Test**: in `codex_app_server.rs`, a prompt sent during a peer-held turn arrives as
`turn/steer {threadId, input, expectedTurnId}`; `interrupt()` as `turn/interrupt`; `resume()` as
`thread/resume` with the same policy fields as `thread/start`.

**Acceptance Scenarios**:

1. **Given** `send_input` while a turn is active, **Then** `turn/steer` carries the active turn's id; an
   `activeTurnNotSteerable` error is shown on the composer as Codex's own reason, never queued silently.
   The composer's steer affordance and a `steer` capability row are spec 030's.
2. **Given** `interrupt()`, **Then** `turn/interrupt {threadId, turnId}`; the process is killed only if
   the turn is still running after `CATALOGUE_TIMEOUT`.
3. **Given** `resume(resume_id)` into the thread's own cwd, **Then** `thread/resume {threadId, cwd,
   approvalPolicy: "on-request", approvalsReviewer: "user", sandbox}`; into a different cwd (a Task
   relaunched in a fresh worktree), **Then** `thread/fork` with the same fields and the Thread's
   `resume_id` becomes the fork's id, so the earlier history stays bound to its own worktree.
4. **Given** `LaunchConfig.permission_mode == "exec"`, **Then** the Thread runs today's `codex exec --json`
   path unchanged (headless one-shots; spec 030's unattended rows), drawn observed as US1.4 draws it.

### User Story 5 - The sandbox follows the role (Priority: P3)

**Independent Test**: `launch_options().modes` names `workspace-write` and `read-only`; a Board launch of
a Role with `RoleGlyph::Reviewer` sends `sandbox: "read-only"`; a config naming `danger-full-access` is
refused at launch.

**Acceptance Scenarios**:

1. **Given** no `permission_mode`, **Then** `sandbox: "workspace-write"`; `"read-only"` when the Role's
   glyph is `Reviewer` (`model.rs:337`) until spec 012's tool-set rule (a Role lacking `edit` or `shell`, spec 012)
   replaces it; `danger-full-access` is refused by name, since `AgentMode::is_bypass` (`runtime.rs:365-378`)
   matches only `bypass*`. Under `Isolation::Container` or `Gvisor` (`work.rs:170-173`) the mode is spec
   008's (`externalSandbox` when Tervin's container is the sandbox), never `danger-full-access`.
2. **Given** `set_permission_mode("read-only")` mid-session, **Then** the next `turn/start` carries
   `sandboxPolicy: {type: "readOnly"}` and `SessionMetadata.permission_mode` changes only after
   `turn/started` for that turn.

### Edge Cases

- The daemon (`codex app-server daemon`) is never used: it is shared across clients, and a TUI attached
  to the same thread would answer approvals itself (docs/research/2026-11-03-factory/host-codex.md §5.1).
- The child exits mid-turn: `Failed` with "codex exited N" and the newest stderr line, as the exec path
  reports it; `thread/closed` without `turn/completed` ends the Thread `Disconnected`.
- `~/.codex/hooks.json` wires a third-party hook on `PermissionRequest` with a one-day timeout (§4); a
  turn held there is drawn from `hook/started` as "held by Codex hook <eventName>", not as Tervin's.
- `tooManyDenials` ends a turn after repeated declines: `Failed` with Codex's message; `model/rerouted`
  sets `SessionMetadata.model` to the rerouted model with the notice as a diagnostic.

## Requirements

### Functional Requirements

- **FR-001**: `crates/agent-runtime/src/codex/app_server.rs`, beside `runtime.rs`, implements JSON-RPC
  2.0 over the child's stdio, one `codex app-server` child per Thread, named in `docs/ARCHITECTURE.md` in
  the same commit (`docs.cratemap.test.ts:224-255`); `mod.rs:1-11` and `runtime.rs:1-12` say which path
  gates and which observes.
- **FR-002**: `RuntimeRegistry::new` hands Codex the arbiter (`registry.rs:136-139` shape).
- **FR-003**: Every `thread/start`, `thread/resume` and `thread/fork` carries `approvalPolicy:
  "on-request"` and `approvalsReviewer: "user"` explicitly; `never`, `auto_review`, `--approve-for-me`,
  `--dangerously-bypass-approvals-and-sandbox` and `--dangerously-bypass-hook-trust` are never sent.
- **FR-004**: Both `requestApproval` requests pass the arbiter with `wait: None`; `Allow` → `accept`,
  `Deny` → `decline`, Stop → `cancel`; no arbiter → `decline`; `acceptForSession` and both amendments
  never. Every request binds to the digest of the text displayed (Constitution IV).
- **FR-005**: `permission.requested {interceptable: true}` precedes every answer; `authority: Tervin` for
  Tervin's answers, `ProviderNative` for Codex's own declines, hooks and auto-review.
- **FR-006**: `native_permission_bridge` is `Partial` at launch and `Supported` per session after the
  first answered request is resolved; an exec session keeps the `Unsupported` set.
- **FR-007**: `thread/tokenUsage/updated` → `cost.updated` with tokens only; `turn/plan/updated` → the
  plan; `hook/started|completed` → `SessionMetadata.hook_runs`; everything unmapped → `runtime.unclassified`.
- **FR-008**: `send_input` during a turn is `turn/steer`; `interrupt` is `turn/interrupt`; `resume` is
  `thread/resume` or `thread/fork` per US4.3; `permission_mode: "exec"` selects the one-shot path.
- **FR-009**: `launch_options().modes` names `workspace-write` (default) and `read-only`;
  `danger-full-access` is refused.
- **FR-010**: Tests: `tests/codex_app_server.rs` (fake peer: handshake, decline leaves no file, allow
  once, fileChange diff, permissions question, steer, interrupt, resume, exec fallback, early return with
  the `Located` reason when `codex` is absent); `the_codex_app_server_contract_tervin_depends_on_still_exists`
  runs `codex app-server generate-json-schema --out <tmp>` and asserts the methods and decisions above
  are in it (skips when absent; spec 033 draws the drift row); `TERVIN_LIVE_CODEX=1` runs the real denial.
  Names are claims: `a_declined_command_does_not_run_and_codex_is_told`.
- **FR-011**: `docs/AGENTS.md:19` and `:33-36` are rewritten: Tervin Rules answer what Codex asks over
  its app-server, sandbox-allowed actions are observed, `exec` stays observed; `:49-52` keeps its first
  sentence and loses "since Tervin has no gate of its own to put in its place", which this spec makes
  false (the sandbox stays on because the gate only sees what the sandbox would block); `:59-61` stays;
  "How long an agent waits for you" (`:463-480`) gains that a Codex request waits for as long as you take.
  `docs/superpowers/TODO.md` moves in the same commit.
- **FR-012**: The model and effort catalogue is unchanged: `codex debug models --bundled`
  (`codex/runtime.rs:172-195`), per-model efforts (`:132-147`); `LaunchConfig.effort` travels as
  `turn/start.effort` and `config.model_reasoning_effort` (spec 007).
- **FR-013**: Principle IV: this spec adds a gate route into the approvals path and the Ledger's
  attribution, so the plan is written and adversarially reviewed before code.

### Key Entities

- **App-server session**: one child per Thread; Codex `threadId` (the `resume_id`), the active `turnId`,
  the policy triple sent, the first-answer flag that upgrades the capability.
- **Server request**: `{id, method, params}` from Codex, answered exactly once with `{id, result}`; its
  sheet row carries `itemId`, `turnId`, the displayed text's digest and the decision sent.

## Success Criteria

- **SC-001**: `a_declined_command_does_not_run_and_codex_is_told` and
  `an_allowed_command_is_accepted_once_and_never_for_the_session` pass on the fake peer; the first also
  under `TERVIN_LIVE_CODEX=1` against the real 0.163.0 binary with `sandbox: "read-only"`.
- **SC-002**: The static Codex set declares `native_permission_bridge: Partial` and
  `every_capability_a_runtime_declares_absent_says_why` passes with every note non-empty.
- **SC-003**: `the_codex_app_server_contract_tervin_depends_on_still_exists` passes on the installed binary.
- **SC-004**: A Codex Thread survives its second prompt without a second process
  (`a_real_codex_thread_survives_its_second_prompt`, rewritten for the held session).
- **SC-005**: `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`, `pnpm lint`,
  `pnpm typecheck` green; `docs.cratemap.test.ts` names `app_server.rs`.

## Assumptions

- The stable v2 surface is the contract; nothing `experimental` (`granular`, `permissions` profiles,
  `environments`, `dynamicTools`) is sent.
- `thread/start` accepts `on-request` and `user` under the owner's `config.toml`; US1.3 is the honest
  failure if not, and FR-010's schema test runs before the first live attempt.
- `thread/fork` on a changed cwd is this spec's choice: `thread/resume` also takes a `cwd` override, and
  the fork keeps a Task's earlier worktree bound to its own history.
- Field lists may drift between `main` and 0.163.0; `serde(alias)` and `runtime.unclassified` absorb a
  renamed field without a guess.

## Changes outside this repository

None. The owner's `~/.codex/config.toml` and `hooks.json` are read by Codex, never by Tervin.

## Decisions for the owner

- Whether to offer `approvalPolicy: "untrusted"` as a strict launch mode (asks for everything not on
  Codex's trusted list; still observes trusted commands). Not offered by this spec.
- Two design gaps to draw in Claude Design: a Codex sentence in `DEADLINE` (D:492) and the permissions
  and user-input questions in the inspector sheet (D:370-392).
