# Codex as a Tervin host: the gate, the stream, the plugin format

Read-only research, 2026-11-03, against Codex CLI 0.163.0 (`~/.local/bin/codex` →
`~/.codex/packages/standalone/releases/0.163.0-aarch64-apple-darwin/bin/codex`) and the
Tervin tree at `f4d0a10`. Nothing was modified, installed, built or run against a model.
Every claim carries its source; section 9 lists what could not be verified.

## 0. Bottom line

1. **`codex exec --json` cannot be gated, and Tervin's `Unsupported` is correct for it.**
   `exec --help` has no `-a/--ask-for-approval` (only the top-level `codex` has one). On
   `main`, `codex-rs/exec/src/lib.rs` sets `approval_policy: Some(AskForApproval::Never)`
   and auto-**rejects** every `ServerRequest::CommandExecutionRequestApproval` /
   `FileChangeRequestApproval` with JSON-RPC error `-32000`, message *"command execution
   approval is not supported in exec mode for thread `{}`"*. The exec JSONL stream
   (`codex-rs/exec/src/exec_events.rs`) has no approval event at all; a refusal is only
   visible afterwards as `command_execution.status: "declined"`.
2. **Codex's app-server offers a real gate, and it is the product's own path, not a side
   door.** `codex app-server` is JSON-RPC over stdio (`--listen stdio://` default). The
   server sends the client `item/commandExecution/requestApproval` and
   `item/fileChange/requestApproval` and **blocks the turn** until the client answers
   `accept | acceptForSession | decline | cancel` (commands also
   `acceptWithExecpolicyAmendment`, `applyNetworkPolicyAmendment`). All of those strings
   are in the 0.163.0 binary (`strings` output, §3.6). The TUI itself is an app-server
   client (`codex features list`: `tui_app_server removed true`, i.e. graduated;
   `codex --remote ws://…` connects the TUI to a remote app-server). This is the same shape
   as ACP `session/request_permission`, which is Tervin's strongest existing gate
   (`crates/agent-runtime/src/acp/mod.rs:976-1003`).
3. **Recommendation (§5):** add an app-server transport to the Codex adapter, launched with
   `approvalPolicy: "on-request"`, `approvalsReviewer: "user"` and Codex's own sandbox left
   on; answer the two `requestApproval` requests through the existing `PermissionArbiter`;
   declare `native_permission_bridge: Partial` until the first request has been answered in
   a session, then `Supported` for that session (the Claude pattern,
   `crates/agent-runtime/src/claude/mod.rs:220-242, 908-910`). Keep `exec --json` as the
   read-only fallback and say it is observed.
4. **No spec names the app-server.** `grep -rn "app-server\|app_server" specs/` is empty.
   `specs/003-muse-runtime/spec.md:10` describes Codex as "`exec --json`, `debug models`",
   and `docs/AGENTS.md:33-35` says "Tervin Rules cannot gate Codex". Both are true of the
   exec path and false of Codex. Goal §2 ("whatever Codex's app-server offers, if it offers
   one") is answered: it offers one.
5. **"Only 3 of 10 review-voice commands migrated" is explained** (§6.3): Codex skips a
   Claude `commands/*.md` whose body uses `$ARGUMENTS` (six of the seven) or whose rendered
   skill exceeds `MAX_MIGRATED_COMMAND_SKILL_BYTES = 4_000` (`draft-review.md`, 11,387 B).
   `argument-hint` is irrelevant. Verified against every command in the local cache.

## 1. The CLI surface (all from `--help` output of the installed binary)

`codex --version` → `codex-cli 0.163.0`.

Top-level commands (`codex --help`): `agents` (browse sessions on the shared local
app-server daemon), `exec`, `review`, `login`, `logout`, `mcp`, `plugin`, `app-server`
[experimental], `remote-control` [experimental], `app`, `completion`, `update`, `doctor`,
`sandbox`, `debug`, `apply`, `resume`, `queue`, `archive`, `delete`, `migrate-rollouts`,
`unarchive`, `fork`, `cloud`, `exec-server` [EXPERIMENTAL], `features`.

Top-level options that matter:
- `-a, --ask-for-approval <APPROVAL_POLICY>`: **only two values are offered**: `on-request`
  ("The model decides when to ask the user for approval") and `never`. `untrusted` and
  `on-failure` are not listed (the protocol still has `untrusted`, §3.3).
- `--approve-for-me`: "Route approval requests through automatic review using the
  workspace-write sandbox" — this is the `guardian_approval` feature (stable, on), a model
  subagent answering approvals. **It is not a human gate and must never be drawn as one.**
- `-s, --sandbox`: `read-only | workspace-write | danger-full-access`.
- `--dangerously-bypass-approvals-and-sandbox`, `--dangerously-bypass-hook-trust`
  (Tervin passes neither; `codex/runtime.rs:14-19`, `specs/004-cross-host-plugins/spec.md:67`).
- `--worktree` ("Run the session in a new managed Git worktree"), `--add-dir <DIR>`,
  `-C/--cd`, `-p/--profile`, `-c key=value`, `--remote <ADDR>` (`ws://`, `wss://`,
  `unix://`), `--no-daemon`.

`codex exec --help`: no `-a`. Has `--json`, `-o/--output-last-message`, `--output-schema`,
`--ephemeral`, `--skip-git-repo-check`, `--ignore-user-config`, `--ignore-rules`,
`--worktree`, `--add-dir`, `--thread-source`, `-s`, `-m`, `-i`, `--approve-for-me`,
`--dangerously-bypass-*`; subcommands `resume`, `fork`, `review`. So the one-process-per-turn
shape Tervin documents (`codex/runtime.rs:1-12`) is still the exec shape.

`codex app-server --help`: subcommands `daemon` (`bootstrap | start | restart | update |
enable-remote-control | disable-remote-control | stop | version`), `proxy`, `generate-ts`,
`generate-json-schema --out <DIR> [--experimental]`. Options `--listen stdio:// (default) |
unix:// | unix://PATH | ws://IP:PORT | off`, `--stdio`, `--ws-auth capability-token |
signed-bearer-token` and the token/secret flags, `--code-mode-host <URL>`.
`codex app-server daemon version` → *"failed to connect to
~/.codex/app-server-control/app-server-control.sock … No such file"*: no daemon is running.

`codex features list` (stage and effective state), the rows that matter here:
`hooks stable true`; `guardian_approval stable true`; `plugins stable true`;
`plugin_sharing stable true`; `remote_plugin stable true`; `plugin_hooks removed false`;
`worktrees stable true`; `multi_agent stable true`; `unified_exec stable true`;
`write_stdin_approval stable true`; `tool_call_mcp_elicitation stable true`;
`exec_permission_approvals under development false`; `request_permissions_tool under
development false`; `default_mode_request_user_input under development false`;
`collaboration_modes removed true`; `daemon_auto_start stable true`; `apps stable true`.

`codex debug --help`: `models` (`--bundled` dumps the shipped catalogue, which Tervin already
reads, `codex/runtime.rs:172-195`), `app-server send-message-v2`, `prompt-input`.
`codex sandbox --help`: runs any command under seatbelt with `--sandbox-state-json`,
`-P/--permission-profile <NAME>`, `--sandbox-state-readable-root`,
`--sandbox-state-disable-network`.
`codex exec-server --help`: a standalone executor service over `ws://` with `forward`
("Register an existing WebSocket exec-server as a remote environment"),
`--linux-sandbox-pid-namespace`, `--concurrent-requests`.
`codex remote-control --help`: `start | stop | pair`, `--json`.

## 2. What `codex exec --json` carries (Tervin's current path)

Source: `codex-rs/exec/src/exec_events.rs` on `main`
(https://raw.githubusercontent.com/openai/codex/main/codex-rs/exec/src/exec_events.rs).

- `ThreadEvent` (`#[serde(tag="type")]`, dotted names): `thread.started {thread_id}`,
  `turn.started {}`, `turn.completed {usage}`, `turn.failed {error}`, `item.started |
  item.updated | item.completed {item}`, `error {message}`. `Usage` = `input_tokens`,
  `cached_input_tokens`, `cache_write_input_tokens`, `output_tokens`,
  `reasoning_output_tokens`.
- `ThreadItem` = `id` + flattened `ThreadItemDetails` (`rename_all = "snake_case"`):
  `agent_message {text}`, `reasoning {text}`, `command_execution {command,
  aggregated_output, exit_code: Option<i32>, status}`, `file_change {changes[{path,kind}],
  status}`, `mcp_tool_call {server, tool, arguments, result, error, status}`,
  `collab_tool_call {tool, sender_thread_id, receiver_thread_ids, prompt, agents_states,
  status}`, `web_search {query, action, results}`, `todo_list {items[{text,completed}]}`,
  `error {message}`.
- Status enums: `CommandExecutionStatus = in_progress | completed | failed | declined`;
  `PatchApplyStatus = in_progress | completed | failed`.
- **No approval request variant exists.** `declined` on a command item is the only trace.
- This settles the spelling question `crates/agent-runtime/src/codex/normalize.rs:24-33`
  left open: exec is `snake_case` (`command_execution`), app-server is `camelCase`
  (`commandExecution`). The `serde(alias)` pairs stay correct. Not checked: whether
  `normalize.rs` recognises `collab_tool_call`; if not it lands as `runtime.unclassified`,
  which is the documented behaviour (`normalize.rs:35-37`).

Why exec cannot ask (`codex-rs/exec/src/lib.rs` on `main`): `run_main` builds
`ConfigOverrides { approval_policy: Some(AskForApproval::Never), … }` ("headless mode
defaults to never asking"); the policy is rebuilt only when the resolved reviewer is
`AutoReview`; `--dangerously-bypass-approvals-and-sandbox` forces
`SandboxMode::DangerFullAccess`. Exec is itself an in-process app-server client: it matches
`ServerRequest::CommandExecutionRequestApproval`, `FileChangeRequestApproval`,
`ExecCommandApproval` (legacy), `ApplyPatchApproval` (legacy) and sends each to
`reject_server_request` with code `-32000`. A rejection that fails to send sets
`error_seen` → exit 1. So `-c approval_policy=on-request` on exec would make Codex ask and
exec refuse on the user's behalf; there is no way to make exec *ask Tervin*.

## 3. The app-server protocol (v2)

Sources: https://learn.chatgpt.com/docs/app-server (developers.openai.com/codex/app-server
308-redirects there), `codex-rs/app-server-protocol/src/protocol/common.rs`,
`…/protocol/v2/{thread,turn,item,shared,permissions,hook}.rs` on `main`, the 0.163.0
binary's strings (§3.6), and OpenAI's own client on this disk,
`~/.codex/.tmp/marketplaces/openai-codex/plugins/codex/scripts/lib/{app-server.mjs,codex.mjs}`.

### 3.1 Transport and handshake
- Spawn `codex app-server` with `cwd`; stdin/stdout are newline-delimited JSON-RPC
  (`app-server.mjs:190-230`). Alternatives: `--listen unix://PATH`, `ws://` (docs: "experimental
  and unsupported"), or the daemon's control socket.
- First request `initialize { clientInfo: {name, title, version}, capabilities: {
  experimentalApi, optOutNotificationMethods: [...], requestAttestation,
  mcpServerOpenaiFormElicitation } }`, then the `initialized` notification; anything earlier
  gets *"Not initialized"*. OpenAI's client opts out of
  `item/agentMessage/delta`, `item/reasoning/summaryTextDelta`,
  `item/reasoning/summaryPartAdded`, `item/reasoning/textDelta` (`app-server.mjs:33-42`).
- Server→client requests arrive as `{id, method, params}`; the client answers
  `{id, result}` or `{id, error}`. OpenAI's client answers every one with `-32601
  "Unsupported server request"` (`app-server.mjs:156-161`) and starts threads with
  `approvalPolicy: "never"`, `sandbox: "read-only"` (`codex.mjs:63-83`): **OpenAI's own
  Claude Code plugin does not gate Codex; Tervin would be the first client on this machine
  that answers `requestApproval`.**

### 3.2 Client → server methods (stable set, `common.rs` `ClientRequest`)
`thread/start`, `thread/resume`, `thread/fork`, `turn/start`, `turn/interrupt`,
`turn/steer`, `review/start`, `model/list`, `hooks/list`, `permissionProfile/list`,
`config/read`, `skills/list`, `plugin/list`, `thread/list`, `thread/read`, `command/exec`.
Also documented: `thread/archive|delete|unsubscribe|compact/start|shellCommand|revert`,
`thread/turns/list`, `thread/items/list`, `environment/info`, `mcpServerStatus/list`,
`configRequirements/read`, `config/value/write`, `fs/*`, `marketplace/*`, `plugin/install`,
`externalAgentConfig/detect|import` (what `/codex:transfer` uses). Many more are
`experimental` (projects, queue, realtime, remoteControl, process/*).

### 3.3 Thread and turn parameters (`v2/thread.rs`, `v2/turn.rs`, `v2/shared.rs`)
- `thread/start`: `cwd`, `model`, `modelProvider`, `serviceTier`, `approvalPolicy:
  AskForApproval`, `approvalsReviewer: ApprovalsReviewer` ("Override where approval
  requests are routed for review"), `sandbox: SandboxMode`, `permissions` (named profile,
  experimental, "Cannot be combined with `sandbox`"), `config: {k: v}`, `serviceName`,
  `baseInstructions`, `developerInstructions`, `ephemeral`, `threadSource`,
  `runtimeWorkspaceRoots` (exp), `environments` (exp), `dynamicTools` (exp),
  `experimentalRawEvents`. Response `{thread}`; notification `thread/started {thread}`.
- `thread/resume {threadId, …same overrides…, excludeTurns}`; `thread/fork {threadId,
  lastTurnId?, beforeTurnId?, ephemeral, …}`.
- `turn/start`: `threadId`, `input: [{type:"text", text, text_elements}]` (`codex.mjs:86-88`),
  `cwd`, `approvalPolicy` ("Override the approval policy for this turn and subsequent
  turns"), `approvalsReviewer`, `sandboxPolicy`, `permissions`, `model`, `effort:
  ReasoningEffort`, `summary`, `outputSchema`, `collaborationMode`, `environments`,
  `additionalContext`, `turnTrigger`… Response `{turn}`. `turn/interrupt {threadId,
  turnId}`. `turn/steer {threadId, input, expectedTurnId}` ("fails when it does not match
  the currently active turn").
- `AskForApproval` (kebab-case): `untrusted` (variant `UnlessTrusted`), `on-request`,
  `granular { sandbox_approval, rules, skill_approval, request_permissions,
  mcp_elicitations }` (experimental), `never`. No `on-failure` on `main`.
- `SandboxMode`: `read-only | workspace-write | danger-full-access`. `sandboxPolicy.type`:
  `readOnly | workspaceWrite | dangerFullAccess | externalSandbox` (`workspaceWrite` has
  `writableRoots`, `networkAccess: bool`, `excludeTmpdirEnvVar`, `excludeSlashTmp`;
  `externalSandbox` has `networkAccess: restricted | enabled`).
- `ApprovalsReviewer`: `user` | `auto_review` (alias `guardian_subagent`; "uses a carefully
  prompted subagent"). `configRequirements/read` can restrict `allowedApprovalPolicies`,
  `allowedSandboxModes`, `allowedApprovalsReviewers`.

### 3.4 Server → client requests (`common.rs` `ServerRequest`, `v2/item.rs`, `v2/permissions.rs`)
| Method | Params | Response |
|---|---|---|
| `item/commandExecution/requestApproval` | `threadId, turnId, itemId, startedAtMs, kind: command \| humanCommand \| writeStdin, approvalId?, environmentId?, reason?, command?, cwd?, commandActions?, networkApprovalContext?, proposedExecpolicyAmendment?, proposedNetworkPolicyAmendments?, availableDecisions? (exp), additionalPermissions? (exp)` | `{decision}` where decision ∈ `accept` ("User approved the command"), `acceptForSession` ("future prompts in the same session-scoped approval cache should run without prompting"), `acceptWithExecpolicyAmendment {execpolicyAmendment}`, `applyNetworkPolicyAmendment {networkPolicyAmendment}`, `decline` ("User denied the command. The agent will continue the turn"), `cancel` ("The turn will also be immediately interrupted"). `kind: humanCommand` accepts only `accept \| decline \| cancel`. |
| `item/fileChange/requestApproval` | `threadId, turnId, itemId, startedAtMs, reason?, grantRoot? [UNSTABLE]` | `{decision}` ∈ `accept \| acceptForSession \| decline \| cancel` |
| `item/permissions/requestApproval` | `threadId, turnId, itemId, environmentId, startedAtMs, cwd, reason?, permissions: {network?, fileSystem?{entries[{path, access: read\|write\|deny}]}}` | `{permissions: granted subset, scope: turn (default) \| session, strict_auto_review?}` |
| `item/tool/requestUserInput` (exp) | `threadId, turnId, itemId, questions[], isBlocking` | `{answers: {id: {answers[]}}}`; then `serverRequest/resolved {threadId, requestId}` |
| `mcpServer/elicitation/request` | `threadId, turnId?, serverName, mode: form \| url, message, requestedSchema` | `{action: accept \| decline \| cancel, content}` |
| `item/tool/call` (dynamic tools), `account/chatgptAuthTokens/refresh`, `attestation/generate`, `currentTime/read` (exp), legacy `execCommandApproval` / `applyPatchApproval` | | |

Core-to-v2 mapping in `item.rs`: `Denied` and `TimedOut` both become `decline`; an MCP
policy amendment that reaches this path also becomes `decline` ("fails closed").
`CodexErrorInfo` includes `tooManyDenials` (a turn can end because the client kept
declining), `sandboxError`, `activeTurnNotSteerable`, `usageLimitExceeded`, …

### 3.5 Notifications the stream carries (`common.rs` `ServerNotification`)
Thread: `thread/started`, `thread/status/changed {status: notLoaded | idle | systemError |
active {activeFlags: [waitingOnApproval | waitingOnUserInput]}}`, `thread/closed`,
`thread/compacted`, `thread/tokenUsage/updated`, `thread/name/updated`, `thread/goal/*`.
Turn: `turn/started`, `turn/completed {threadId, turn{status: completed | interrupted |
failed | inProgress}}`, `turn/plan/updated {turnId, explanation?, plan[{step, status:
pending | inProgress | completed}]}`, `turn/diff/updated`.
Item: `item/started`, `item/completed` (item types, camelCase: `userMessage`, `agentMessage`,
`reasoning`, `plan`, `commandExecution {id, command, cwd, status, commandActions,
aggregatedOutput?, exitCode?, durationMs?, processId?, source}`, `fileChange {id,
changes[{path, kind: add | delete | update{movePath?}, diff}], status}`, `mcpToolCall`,
`dynamicToolCall`, `collabAgentToolCall`, `webSearch`, `imageView`, `enteredReviewMode`,
`exitedReviewMode`, `contextCompaction`, `functionCallOutput`), `item/agentMessage/delta`,
`item/plan/delta`, `item/commandExecution/outputDelta` (stdout/stderr, "append deltas in
order"), `item/commandExecution/terminalInteraction`, `item/fileChange/patchUpdated`,
`item/reasoning/summaryTextDelta | summaryPartAdded | textDelta`,
`item/mcpToolCall/progress`, `item/autoApprovalReview/started | completed`,
`autoApprovalReview/strictReviewRequired` (exp), `serverRequest/resolved`,
`rawResponseItem/completed`.
Other: `hook/started`, `hook/completed` (`{threadId, turnId?, run: HookRunSummary{id,
eventName, handlerType, executionMode, scope, sourcePath, source, status: running |
completed | failed | blocked | stopped, statusMessage, startedAt, completedAt, durationMs,
entries[{kind: warning | stop | feedback | context | error, text}]}}`), `error`,
`warning`, `guardianWarning`, `deprecationNotice`, `configWarning`, `model/rerouted`,
`model/verification`, `account/rateLimits/updated`, `account/updated`,
`mcpServer/startupStatus/updated`, `skills/changed`, `fs/changed`.

### 3.6 What the installed 0.163.0 binary itself contains
`strings -n 8 <binary>` (read-only) contains, among others: `acceptForSession`,
`acceptWithExecpolicyAmendment`, `applyNetworkPolicyAmendment`, `execpolicy_amendment`,
`availableDecisions`, `proposedExecpolicyAmendment`, `networkApprovalContext`,
`additionalPermissions`, `approvalPolicy`, `approvalsReviewer`, `sandboxPolicy`,
`activePermissionProfile`, `read-only workspace-write danger-full-access untrusted
on-request granular sandbox_approval rules skill_approval request_permissions
mcp_elicitations never`, `user auto_review`, `waitingOnApproval waitingOnUserInput`,
`struct CommandExecutionRequestApprovalParams`, `struct FileChangeRequestApprovalParams`,
`struct FileChangeRequestApprovalResponse`, `GuardianApprovalReviewAction::{Command,
ApplyPatch, McpToolCall, NetworkAccess, WriteStdin, Execve, RequestPermissions}`,
`struct HookCompletedNotification`, `preToolUse permissionRequest postToolUse …` and the
hook event names `PreToolUse PermissionRequest PostToolUse PreCompact PostCompact
SessionStart SessionEnd SubagentStart SubagentStop Interrupt`, plus
`.codex-plugin`, `migrated-command-skills`, `source-command-`. So the protocol described
from `main` is present in the shipped binary; field-level drift is possible (§9).

## 4. Codex hooks (https://learn.chatgpt.com/docs/hooks, `v2/hook.rs`, `~/.codex/hooks.json`)

- Locations: `~/.codex/hooks.json` or `[hooks]` in `config.toml` (user); `<repo>/.codex/hooks.json`
  (project, only when the project `.codex/` layer is trusted); managed hooks from
  `requirements.toml`; hooks bundled with enabled plugins (`hooks/hooks.json` or a manifest
  `hooks` entry). Layers merge; all matching hooks run.
- Shape: `{"hooks": {"<Event>": [{"matcher": "regex|*|\"\"", "hooks": [{"type": "command" |
  "mcp_tool", "command": "...", "timeout": secs (default 600), "async": bool,
  "statusMessage", "additionalContextLimit"}]}]}}`. `prompt` and `agent` handler types are
  parsed but skipped.
- Events: `SessionStart`, `SessionEnd`, `SubagentStart`, `PreToolUse`, `PermissionRequest`,
  `PostToolUse`, `PreCompact`, `PostCompact`, `UserPromptSubmit`, `SubagentStop`, `Stop`,
  `Interrupt`, `PreModelRequest`, `PostModelRequest`.
- Stdin: `session_id`, `transcript_path`, `cwd`, `hook_event_name`, `model`, `turn_id`,
  `permission_mode`; `PreToolUse`/`PostToolUse` add `tool_name`, `tool_use_id`, `tool_input`
  (`tool_response`); `PermissionRequest` adds `tool_name`, `tool_input`
  (`tool_input.description` not guaranteed).
- Output: `PreToolUse` → `hookSpecificOutput.permissionDecision: "deny"` +
  `permissionDecisionReason` (legacy `"decision":"block"`), or `"allow"` **with**
  `updatedInput` (for Bash/`apply_patch` it must include a string `command`);
  `additionalContext`; `"ask"` is **not supported** (the hook run is marked failed and the
  call continues). `PermissionRequest` → `hookSpecificOutput.decision.behavior: "allow" |
  "deny"` (+ `message`); "Any `deny` wins. An `allow` skips the approval prompt. No decision
  means the normal prompt continues"; `updatedInput`, `updatedPermissions`, `interrupt` fail
  closed. Exit `2` = blocking with stderr as reason. `async` hooks cannot block.
- Matchers: regex on tool name for `PreToolUse`/`PermissionRequest`/`PostToolUse`; for
  `apply_patch` the names `Edit` or `Write` also match; hosted tools (`WebSearch`) are not
  covered.
- Trust: "Non-managed hooks must be reviewed and trusted before running. Trust is recorded
  against the hook's current hash. New or changed hooks are skipped until trusted" via
  `/hooks` in the TUI. `HookTrustStatus = managed | untrusted | trusted | modified`.
  `--dangerously-bypass-hook-trust` runs enabled hooks without persisted trust for one
  invocation. Features: `hooks = false` disables; `allow_managed_hooks_only = true` ignores
  user, project, session and plugin hooks.
- On this machine `~/.codex/hooks.json` wires GitKraken's `gk ai hook run --host codex` on
  every event, with `--blocking` and `timeout: 86400` on `PermissionRequest`.
- Honesty reading: a Codex hook can deny (`PreToolUse` deny, `PermissionRequest` deny) and
  that is a real gate with the same limits as the Claude hook; it can also `allow`, which
  Tervin must never emit (`CLAUDE.md` honesty rule). But a hook Tervin installed would sit
  `untrusted` until the user trusts it in the TUI, and Tervin cannot do that for them.
  Whether hooks fire under `codex exec` is not stated in the docs; under app-server threads
  the `hook/started|completed` notifications exist, so hook runs are at least observable.

## 5. Recommended gating design for Codex in Tervin

### 5.1 Transport
One `codex app-server` child per Thread over stdio, exactly as the ACP adapter holds one
agent process per session (`acp/mod.rs`), `kill_on_drop`, stderr kept as diagnostics as
`codex/runtime.rs:614-645` already does. Not the daemon: it is shared across clients, not
running here, and a TUI attached to the same daemon thread would answer approvals itself.
`codex agents` / `remote-control` can be revisited later for multi-client parity.

### 5.2 Launch
`thread/start { cwd, model?, approvalPolicy: "on-request", approvalsReviewer: "user",
sandbox: <from Tervin's isolation tier>, ephemeral: false, serviceName: "tervin",
config: {model_reasoning_effort?} }`, then `turn/start { threadId, input, model?, effort?,
outputSchema? }`. `approvalsReviewer: "user"` is passed explicitly because a user whose
`config.toml` or `--approve-for-me` selects `auto_review` would otherwise have a model
answering the gate; if `configRequirements/read` forbids `user` or `on-request`, Tervin
must say the gate is unavailable rather than fall back silently. `sandbox` stays
`read-only` for review/verify roles and `workspace-write` for implement roles; never
`danger-full-access`; `externalSandbox` is the container story (spec 008) when Tervin's
container is the sandbox. Offer `untrusted` as a "strict" launch mode (asks for everything
not on Codex's trusted list) — `launch_options().modes` stops being empty
(`codex/runtime.rs:359-363`).

### 5.3 The gate (what is enforceable)
- `item/commandExecution/requestApproval` → `ArbiterRequest { runtime_id: "codex",
  tool_name: "shell" (or `kind`), input: {command, cwd, commandActions, reason,
  networkApprovalContext}, wait: None }` → `PermissionArbiter::decide`
  (`crates/agent-runtime/src/runtime.rs:417-449`). `wait: None` for the ACP reason
  (`acp/mod.rs:988-995`): Codex blocks inside the request. Map Allow → `accept`;
  Deny (Rules) → `decline` (the agent is told and the turn continues); a user's "stop" →
  `cancel`. Never answer `acceptForSession` or `acceptWithExecpolicyAmendment` from a
  rule: both widen Codex's own cache beyond the action the rule evaluated; a human may
  choose them and the sheet must show the scope. No arbiter configured → `decline`
  (fail closed, `acp/mod.rs:999-1001`).
- `item/fileChange/requestApproval` → same, `tool_name: "apply_patch"`, with the diff read
  from the `fileChange` item (`changes[].diff`) that `item/started` already delivered.
- `item/permissions/requestApproval` → answer with the granted subset (empty = nothing
  granted), scope `turn` unless a human picks `session`.
- `item/tool/requestUserInput` and `mcpServer/elicitation/request` are questions, not
  gates: surface as input; decline when the UI has no form for them.
- Events: `permission.requested { interceptable: true }` → `permission.granted |
  permission.denied { authority }` (`crates/tervin-core/src/events.rs:475-502`). A
  `commandExecution.status: declined` that arrives **without** a request Tervin answered
  is Codex's own refusal and is credited to Codex, as `docs/AGENTS.md:59-60` already says.
  `item/autoApprovalReview/*` is drawn as "Codex auto-review decided", never as approved.

### 5.4 What stays observed
`on-request` means Codex asks only when its sandbox would block the action; a command the
sandbox allows runs with no request and Tervin sees it on `item/started` only. So the honest
capability text is: *"Tervin Rules answer every approval Codex asks for. Codex asks when its
sandbox would block the action or when the model asks; actions inside the sandbox are
observed, not gated."* `untrusted` narrows the observed set; it does not close it (trusted
commands still run unasked). This is the same honesty shape as the Claude hook, which only
refuses (`claude/mod.rs:237-242`).

### 5.5 Capability declarations after the change
- `native_permission_bridge`: `Partial` at launch ("armed, not yet fired") →
  `Supported` for the session after the first `requestApproval` answered and its outcome
  observed (`claude/mod.rs:908-910` pattern). `PermissionState.tervin_can_intercept` true
  once the thread started with `approvalPolicy: on-request | untrusted` and
  `approvalsReviewer: user` echoed; `explanation` names what is observed.
- `multi_turn`: `Supported` (the session is held open; `turn/steer` exists).
  `interrupt`: `Supported` via `turn/interrupt`. `concurrent_turns`: still `Unsupported`
  (one active turn per thread, `activeTurnNotSteerable`), with the reason rewritten.
  `plan_mode`: still `Partial` (`turn/plan/updated` shows a plan; `collaborationMode/list`
  is experimental). `hooks`: `Partial` ("observed through `hook/started|completed`; Tervin
  installs none"). `cost_reporting`: `Partial` (tokens via `thread/tokenUsage/updated`).
  `resume`: `Supported` (`thread/resume`; the same id resumes in the TUI with `codex resume
  <id>`). `image_input`: inputs are `UserInput` items, so attachments on later turns become
  possible — verify before upgrading.
- The exec transport keeps today's declarations and is the fallback when `codex app-server`
  fails `initialize`; its row says "observed only".

### 5.6 Tests a reader could write
- `the_codex_app_server_contract_tervin_depends_on_still_exists`: run `codex app-server
  generate-json-schema --out <tmp>` against the installed binary (skip when absent) and
  assert the method and decision names above are in the schema.
- `a_declined_command_does_not_run_and_codex_is_told`: a hand-written JSON-RPC server over a
  real pipe that emits `item/commandExecution/requestApproval` and asserts the adapter
  answers `decline` and emits `permission.denied` — the protocol is the thing under test and
  the model is the external, slow thing, which is the standard's allowance.
- `TERVIN_LIVE_CODEX=1` live test, same shape as `TERVIN_LIVE_CLAUDE`: a real thread with
  `sandbox: read-only` asked to write a file; the gate fires; `decline`; the file is absent.
- `exec_json_is_declared_observed_and_never_gated`: keeps `codex/runtime.rs:1213-1229`.

### 5.7 Richer stream the adapter gains
Deltas for agent text and command output (`item/commandExecution/outputDelta` is agent
output, not pane bytes, so it does not touch the terminal invariants), plan steps, diffs
per file change (`changes[].diff`), token usage per turn, `thread/status/changed
waitingOnApproval` (the design's "waiting on you" filter has a real source), hook runs,
model reroutes, rate limits. Settings › Tools parity (spec 026) can read `plugin/list`,
`skills/list`, `hooks/list`, `permissionProfile/list` from the same connection or from
`codex plugin list --json` (§6.4).

## 6. Plugin format facts

### 6.1 `.codex-plugin/plugin.json`
Fields seen in shipped manifests (`~/.codex/.tmp/bundled-marketplaces/openai-bundled/plugins/code-review/.codex-plugin/plugin.json`):
`name`, `version`, `description`, `author {name}`, `homepage`, `repository`, `license`,
`keywords[]`, `mcpServers: "./.mcp.json"`, `interface { displayName, shortDescription,
longDescription, developerName, category, capabilities: [Interactive | Read | Write],
websiteURL, privacyPolicyURL, termsOfServiceURL, defaultPrompt[], brandColor,
composerIcon, logo, logoDark }`. The binary also names `hooks`, `skills`, `agents`,
`scheduledTasks`, `appTemplates`, `onboardingSkill`, `remotePluginId`, `installPolicy`,
`authPolicy`, `availability`, `eligiblePlanTypes`, `dependencies`. Anthropic-format plugins
cached by Codex (`~/.codex/plugins/cache/claude-cowork/*/*/.codex-plugin/plugin.json`) carry
only `name`, `version`, `description`, `author`. The public plugins page
(https://learn.chatgpt.com/docs/plugins) documents no schema; it says plugins "can include
skills and MCP servers", hooks and browser extensions, that plugin hooks need trust, and
that the IDE extension does not support plugins.

### 6.2 Three manifest formats Codex loads
1. **Claude format** (`.claude-plugin/plugin.json`, `commands/`, `skills/`, `agents/`,
   `hooks/`): loaded as `PluginManifestFormat::Legacy`; `.codex-plugin/` is created by Codex
   on install and holds only `migrated-command-skills/` (review-voice 1.21.1 cache has no
   `.codex-plugin/plugin.json`).
2. **Codex format** (`.codex-plugin/plugin.json` as above).
3. **Agent Plugins 1.0.0** (root `plugin.json` with `"$schema":
   "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json"`, optional `commands`,
   `mcp.json`): the scratchpad probe `agent-plugins-probe/plugin.json` is this. Store test
   `agent_plugin_install_does_not_migrate_commands` (`core-plugins/src/store_tests.rs`)
   asserts no command migration for this format.

### 6.3 Command → skill migration, and why review-voice got 3 of 10
Code: `codex-rs/core-plugins/src/store.rs` (`replace_plugin_root_atomically`: `if
!is_agent_plugin && let Err(err) = migrate_plugin_commands(&staged_version_root)` →
`tracing::warn!(… "failed to migrate plugin commands into skills")`),
`core-plugins/src/command_migration/plugin.rs` (`MAX_MIGRATED_COMMAND_SKILL_BYTES: usize =
4_000`, `CommandDescriptionMode::RequireFrontmatter`,
`CommandSkillSizeLimit::MaxBytes(MAX_MIGRATED_COMMAND_SKILL_BYTES)`),
`core-plugins/src/command_migration.rs` (`COMMAND_SKILL_PREFIX = "source-command"`,
`MAX_SKILL_NAME_LEN = 64`, `has_unsupported_command_template_features`), and
`command_migration_tests.rs`. Output: `.codex-plugin/migrated-command-skills/source-command-<name>/SKILL.md`
with frontmatter `name`, `description` (copied) and body *"Use this skill when the user asks
to run the migrated source command `<name>`."* + `## Command Template` + the command body.
A command is **skipped** when:
- it has no non-empty frontmatter `description` (`commands_without_description_are_skipped`);
- the body contains `$ARGUMENTS`, a `$<digit>` placeholder, `{{ … }}`, a `` !` `` / `` ! ` ``
  shell injection, or any whitespace-separated token starting with `@`
  (`commands_with_provider_runtime_expansion_are_skipped`);
- the rendered SKILL.md exceeds 4,000 bytes;
- the name is `README`, the slug exceeds 64 chars, two files slugify to one name, or the
  target directory already exists.
Nothing checks `argument-hint`, `allowed-tools`, or collisions with `skills/`; at load time
a native `skills/<x>` with the same name wins over the migrated one
(`core/tests/suite/plugins.rs`, `native skill wins over migrated command`).

Verified against the local cache (`~/.codex/plugins/cache/review-voice/review-voice/1.21.1`,
install mtime 2026-11-03 20:16:45): migrated `calibrate` (SKILL.md 1,582 B), `init`
(3,411 B), `status` (1,938 B). Skipped: `explain`, `feedback`, `policy`, `purge`, `sync`
(one `$ARGUMENTS` each), `review` (three), and `draft-review` (no template feature,
11,387 B source). Cross-check on `claude-cowork/customer-support/1.1.0`: migrated
`kb-article` (3,335 B) and `triage` (3,548 B); skipped `escalate` (4,290 B), `research`
(4,351 B), `draft-response` (5,457 B), none of which use `$ARGUMENTS` and all of which
carry `argument-hint`. So `specs/004-cross-host-plugins/spec.md:28-31` and
`specs/020-review-voice/spec.md:32` ("could not tell why") can now say why, and the remedy
for review-voice is: a real `skills/<name>/SKILL.md` per command (the 4,000-byte cap applies
to migration only) that takes its argument as prose rather than `$ARGUMENTS`.

### 6.4 `codex plugin` CLI
- `codex plugin --help`: `add | list | marketplace | remove`. `list --json` →
  `{ "installed": [ { pluginId: "<name>@<marketplace>", name, marketplaceName, version,
  installed, enabled, source: {source: "local", path}, marketplaceSource: {sourceType:
  "local" | "git", source}, installPolicy: "AVAILABLE", authPolicy: "ON_USE" | "ON_INSTALL"
  } ] }`. Installed and enabled here include `review-voice@review-voice`,
  `circuit-breaker@circuit-breaker`, `stack@my-stack`, `orbit@quintinbotes`,
  `publish-guard@quintinbotes`, `ponytail@ponytail`, `pstack@pstack-claude`,
  `superpowers@…`, `codex@openai-codex`, `warp@codex-warp`, the `claude-cowork` set and the
  `openai-bundled` / `openai-primary-runtime` / `openai-curated-remote` sets.
- `codex plugin marketplace --help`: `add | list | upgrade | remove`. `list [--json]` →
  `{ "marketplaces": [ { name, root, marketplaceSource: {sourceType, source} } ] }`. Git
  marketplaces are Claude `.claude-plugin/marketplace.json` repositories cloned to
  `~/.codex/.tmp/marketplaces/<name>` (e.g. `https://github.com/QuintinBotes/review-voice.git`);
  local ones point at checkouts (`circuit-breaker` → `~/Projects/circuit-breaker`,
  `my-stack` → `~/Projects/claude-stack`).
- Hooks in plugins: `plugin_hooks` is listed `removed` in `features list` (graduated into
  the stable `hooks` feature); the docs say plugin hooks must be trusted by the user and are
  not run by cloud-orchestrated ChatGPT Work.

## 7. Other Codex surfaces relevant to the specs
- `codex agents`: the daemon's session browser (spec 010 fleet graph parity is possible
  through `thread/list` + `thread/status/changed` without the daemon).
- `codex exec-server` + `forward`: a remote executor registered as an `environments[]`
  entry on `turn/start` — the container path for spec 008; experimental and read from
  `--help` only.
- `codex sandbox <cmd>`: Tervin could run a gate-approved shell command under Codex's own
  seatbelt with a named `-P` profile; the `sandbox-state` comes from a `codex/sandbox-state`
  value the help references.
- `review/start { threadId, delivery: inline | detached, target }` → `{reviewThreadId}`
  with `enteredReviewMode` / `exitedReviewMode` items: a native read-only review turn for
  spec 013/018 (Orbit uses Codex as reviewer only, research `orbit-unknot.md:39`).
- `externalAgentConfig/import`: what `/codex:transfer` uses to import a Claude transcript
  into a Codex thread (`codex.mjs:1058-1093`); relevant to spec 017 hand-offs.
- `codex --worktree` and `worktrees stable true`: Codex manages its own worktrees; Tervin's
  own worktree (spec 008) should be passed as `cwd` instead, so there is one worktree.

## 8. Findings to hand the spec critics
1. `specs/003-muse-runtime/spec.md:10` and `docs/AGENTS.md:27-35` describe Codex as
   ungateable. True for `exec --json`; the app-server offers `item/commandExecution/
   requestApproval` and `item/fileChange/requestApproval`. A spec must name app-server as the
   Codex transport and the exec path as the observed fallback (§5).
2. No spec mentions app-server (grep empty). Goal §2's "whatever Codex's app-server offers"
   is answered: a blocking request with `accept | decline | cancel`.
3. `specs/004:28-31` and `specs/020:32`: replace "could not tell why" with §6.3 and the
   remedy (skills without `$ARGUMENTS`, under or regardless of 4,000 B).
4. `specs/022-circuit-breaker/spec.md:29` maps Codex `apply_patch`; on app-server the item
   is `fileChange` and the hook matcher names `apply_patch` with `Edit`/`Write` aliases;
   the gate for it is `item/fileChange/requestApproval`.
5. Research `design-panels-b.md:214, 294` says a cost cap is observed-only on Codex: on
   app-server it becomes a gate for the next action Codex asks about, and stays observed for
   sandbox-allowed actions; the per-runtime enforceability sentence should say both halves.
6. `specs/026-stack` per-host tool lists: `codex plugin list --json` and the app-server
   `plugin/list`, `skills/list`, `hooks/list` are the sources; the JSON shapes are in §6.4.
7. Any spec that lets Tervin choose `--approve-for-me` / `approvalsReviewer: auto_review`
   or `--dangerously-bypass-hook-trust` violates the honesty rule; none was found to, but
   §5.2's explicit `approvalsReviewer: "user"` is required to keep a user's config from
   substituting a model for the human gate.

## 9. What was not verified
- No live turn was run (no model calls permitted): the approval round-trip, that `decline`
  is reported to the model, `tooManyDenials` behaviour, and whether `thread/start` accepts
  `approvalPolicy: "on-request"` under this machine's `config.toml` / requirements.
- Protocol sources were read from `openai/codex` `main` on 2026-11-03, not the 0.163.0 tag.
  The 0.163.0 binary's strings confirm every method and decision name used above; field
  lists may differ between the two.
- `codex app-server generate-json-schema` writes files, so it was not run; the `initialize`
  handshake was not driven by hand to avoid starting the daemon or writing session state.
- `~/.codex/config.toml` (mode 600) was grep'd for section headers only; whether it sets
  `approval_policy`, `approvals_reviewer` or hook options globally was not read.
- Whether Codex hooks fire under `codex exec` (docs are silent) and whether
  `normalize.rs` recognises `collab_tool_call`.
- The 4,000-byte migration cap was read from `main`; the local cache sizes (migrated
  ≤ 3,548 B, skipped ≥ 4,290 B) are consistent with it but do not pin the exact number in
  0.163.0.
