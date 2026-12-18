# Contract: capabilities, permission state and events

## `app_server_capabilities()` (static set, US3.3)

| Field | Level | Note or reason (verbatim intent; final wording in code) |
|---|---|---|
| `tier` | `Structured` | |
| `native_permission_bridge` | `Partial` | "Tervin Rules answer every approval Codex asks for. Codex asks when its sandbox would block the action or when the model asks; actions inside the sandbox are observed, not gated. Unproven until the first request is answered in this session." |
| `multi_turn`, `resume`, `interrupt`, `tool_events`, `file_edits`, `model_selection` | `Supported` | |
| `concurrent_turns` | `Partial` | "A prompt sent while a turn runs is steered into it with `turn/steer`; Codex refuses with `activeTurnNotSteerable` when it cannot." |
| `hooks` | `Partial` | "Codex runs its own hooks and reports them as hook/started and hook/completed; Tervin installs none of its own on Codex." |
| `cost_reporting` | `Partial` | tokens from `thread/tokenUsage/updated`, never money |
| `plan_mode` | `Partial` | Codex reports a plan with `turn/plan/updated`; Tervin cannot ask for plan mode |
| `reasoning_text` | `Partial` | a summary, not the whole reasoning |
| `image_input` | `Partial` | Tervin sends text input only on the app-server path |
| `mcp` | `Partial` | Codex loads MCP servers from its own config |
| `subagents`, `remote_execution` | `Unknown` | |

Session refinement (US3.2): `native_permission_bridge` → `Supported` after `bridge_confirmed`.

## `permissions()` on an app-server session

| | before confirmation | after confirmation |
|---|---|---|
| `mode` | the sandbox mode in force (`workspace-write` / `read-only`) | same |
| `tervin_can_intercept` | `false` | `true` |
| `explanation` | "Tervin Rules are installed as the app-server's reviewer but not consulted yet. Codex asks when its sandbox would block the action or when the model asks; actions inside the sandbox are observed, not gated." | "Tervin Rules answer every approval Codex asks for. Codex asks when its sandbox would block the action or when the model asks; actions inside the sandbox are observed, not gated." |

An exec session's `permissions()` and `capabilities()` are today's, unchanged
(`codex/runtime.rs:208-261, 789-802`).

## `discover()` notes

Available binary: keep the exec sentence for one-shots and add the app-server sentence ("Tervin
Rules answer what Codex asks over its app-server; actions inside its sandbox are observed. `codex
exec` one-shots are observed only."). `Discovery.capabilities` becomes `app_server_capabilities()`.

## `launch_options().modes`

`[LaunchChoice::new("workspace-write", "Workspace write"), LaunchChoice::new("read-only", "Read
only")]`, each with a note naming what Codex's sandbox allows. `exec` is not offered in the picker
(it is a headless selection, spec 030).

## Events

| Wire | Event |
|---|---|
| server approval request received | `permission.requested {interceptable: true}` then `thread.state WaitingForPermission` |
| Tervin accept | `permission.granted {authority: Tervin, scope: "once"}` |
| Tervin decline | `permission.denied {authority: Tervin, reason}` |
| `commandExecution` completed `declined`, item never answered by Tervin | `permission.denied {authority: ProviderNative}` (existing, `normalize.rs:354-363`) |
| `item/autoApprovalReview/completed` | `permission.granted` or `permission.denied` with `authority: ProviderNative`, summary "decided by Codex's auto-review" |
| `hook/completed` `status: blocked` | `permission.denied {authority: ProviderNative}`, summary names the hook's `eventName` and `sourcePath` |
| `hook/started` / `hook/completed` | `SessionMetadata.hook_runs` entry (`HookRun{name: eventName, event: eventName, exit_code: 0 or 2 for blocked, outcome: status, message: statusMessage, is_tervin: false}`) |
| `thread/status/changed` with `waitingOnApproval` or `waitingOnUserInput` | `thread.state WaitingForPermission` |
| `serverRequest/resolved` | the state before the request (`Executing`) when no other request is open |
| `thread/tokenUsage/updated` | `cost.updated` (tokens only) |
| `turn/plan/updated` | `plan.proposed` |
| `model/rerouted` | `SessionMetadata.model` set; diagnostic with Codex's notice |
| `turn/completed` status `failed` | `thread.failed` with Codex's message (covers `tooManyDenials`) |
| `thread/closed` before `turn/completed` | `thread.state Disconnected` |
| child exit non-zero | `thread.state Failed` with "codex exited N: <reason_from_stderr>" |
| anything else | `runtime.unclassified` with raw |

## As built, 2026-11-15, where it differs from the table above

- `native_permission_bridge` is `Unsupported` with no arbiter installed (every request is declined),
  `Partial` with one, and `Supported` per session after Codex confirms a request Tervin decided. The
  note names the commands-only gate of review-gate.md, Revision 4, not "every approval".
- `permissions().tervin_can_intercept` is true only after that confirmation.
- `interrupt`, `concurrent_turns` and `hooks` are `Partial`, each note saying it was exercised against
  Tervin's test peer and not observed on a real Codex turn. `interrupt` is not `Supported` for that reason.
- `image_input` is `Unsupported` on this path: `send_input` refuses every attachment.
- `subagents` becomes `Partial` on a `collabAgentToolCall` item; `remote_execution` stays `Unknown`.
- `item/autoApprovalReview/completed` is drawn as the table says for `approved` and `denied` only
  (built 2026-11-16 from codex-cli 0.169.0's schema); `timedOut`, `aborted`, an action type the
  schema does not list, and `item/autoApprovalReview/started` stay `runtime.unclassified` with the
  body kept. `model/rerouted`'s diagnostic is a `diagnostic.detected` warning on the timeline.
  A hook that holds a turn is named in `hook_runs`, not as a Thread state.
