# Contract: what Tervin sends and answers on the app-server pipe

Newline-delimited JSON-RPC 2.0 on the child's stdin/stdout. Source of names: host-codex §3,
spec US1-US4. The schema test (`the_codex_app_server_contract_tervin_depends_on_still_exists`)
asserts every string in the two "depends on" lists below appears in `codex app-server
generate-json-schema` output.

## Client → server (Tervin sends)

| Method | When | Params Tervin sends |
|---|---|---|
| `initialize` | spawn | `{clientInfo: {name: "tervin", title: "Tervin", version: <CARGO_PKG_VERSION>}, capabilities: {}}` |
| `initialized` (notification) | after `initialize` answers | `{}` |
| `thread/start` | launch | `{cwd, model?, approvalPolicy: "on-request", approvalsReviewer: "user", sandbox, serviceName: "tervin", config: {model_reasoning_effort?}}` |
| `thread/read` | `resume()`, first, for the thread's recorded `thread.cwd` | `{threadId, includeTurns: false}`; an error fails the launch with Codex's words |
| `thread/resume` | `resume()` into the same cwd | `{threadId, cwd, approvalPolicy: "on-request", approvalsReviewer: "user", sandbox}` |
| `thread/fork` | `resume()` into a different cwd | `{threadId, cwd, approvalPolicy: "on-request", approvalsReviewer: "user", sandbox}` |
| `turn/start` | prompt with no active turn | `{threadId, input: [{type: "text", text}], effort?, sandboxPolicy?}` (`sandboxPolicy` only after `set_permission_mode`) |
| `turn/steer` | prompt during an active turn | `{threadId, input: [{type: "text", text}], expectedTurnId}` |
| `turn/interrupt` | `interrupt()` | `{threadId, turnId}` |

Never sent, by any code path: `approvalPolicy` values other than `on-request`; `approvalsReviewer:
"auto_review"` or `"guardian_subagent"`; `sandbox: "danger-full-access"`; `sandboxPolicy.type:
"dangerFullAccess"`; `permissions`, `environments`, `dynamicTools`, `granular`,
`experimentalApi`; the CLI flags `--approve-for-me`, `--dangerously-bypass-approvals-and-sandbox`,
`--dangerously-bypass-hook-trust`, `--listen`, `daemon`.

## Server → client requests (Tervin answers each exactly once)

| Method | Answer |
|---|---|
| `item/commandExecution/requestApproval` | `{decision: "accept" \| "decline" \| "cancel"}` per data-model state table |
| `item/fileChange/requestApproval` | `{decision: "accept" \| "decline" \| "cancel"}` |
| `item/permissions/requestApproval` | `{permissions: <granted subset>, scope: "turn"}`; until spec 003's question events exist, the granted subset is empty (`{}`) |
| `item/tool/requestUserInput` | until spec 003: JSON-RPC error `-32601` with message "Tervin has no form for this question yet", plus `runtime.unclassified`; after spec 003: `{answers}` from `question.answered` |
| `mcpServer/elicitation/request` | `{action: "decline"}` when Tervin has no form for it |
| any other method | JSON-RPC error `-32601` "Unsupported server request", plus `runtime.unclassified` with raw |

Never answered: `acceptForSession`, `acceptWithExecpolicyAmendment`,
`applyNetworkPolicyAmendment`, `scope: "session"`.

## Server → client notifications Tervin reads

`thread/started`, `thread/status/changed`, `thread/closed`, `thread/tokenUsage/updated`,
`turn/started`, `turn/completed`, `turn/plan/updated`, `item/started`, `item/completed`,
`item/commandExecution/outputDelta`, `item/autoApprovalReview/started`,
`item/autoApprovalReview/completed`, `hook/started`, `hook/completed`, `serverRequest/resolved`,
`model/rerouted`, `error`. Everything else: `runtime.unclassified` with raw.

## Depends on (asserted by the schema test)

Methods: `initialize`, `thread/start`, `thread/read`, `thread/resume`, `thread/fork`, `turn/start`, `turn/steer`,
`turn/interrupt`, `item/commandExecution/requestApproval`, `item/fileChange/requestApproval`,
`item/permissions/requestApproval`, `serverRequest/resolved`, `thread/status/changed`,
`turn/completed`, `item/started`, `item/completed`, `item/commandExecution/outputDelta`,
`thread/tokenUsage/updated`.

Strings: `on-request`, `user`, `workspace-write`, `read-only`, `accept`, `decline`, `cancel`,
`waitingOnApproval`, `activeTurnNotSteerable`, `approvalPolicy`, `approvalsReviewer`,
`expectedTurnId`.
