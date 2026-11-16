# Contract: ACP version handling (client side)

Tervin is the ACP client. Field names for v2 are as the spec quotes the v2 migration page (2026-11-04); unverified here.

## Handshake

| Requested | Agent answers | Tervin does | Status |
| --- | --- | --- | --- |
| 1 | `protocolVersion: 1` | runs under v1 | landed |
| 1 | any other number, or none | `shutdown` (closes stdin, then kills), Warning note, launch fails: "<name> chose ACP protocol <n> while Tervin asked for 1; Tervin closed the connection rather than read its messages as version 1". No `session/new`. | landed (`an_agent_that_answers_another_protocol_version_is_disconnected_before_a_session`, `an_agent_that_names_no_protocol_version_is_disconnected_too`) |
| any | error `-32022 {requested, supported}` | launch fails: "<name> speaks only ACP <supported>. Under ACP 2 the agent runs its own commands and writes its own files, so Tervin gates only what it asks about, and this version of Tervin does not speak it. Nothing was retried with another version." No retry. | landed (`an_agent_that_speaks_only_a_newer_version_is_named_and_not_retried`); sentence differs from spec US1.2 (no "Settings › Agents › <name> can switch it" until that control exists; T042 and T045 restore it) |
| 2 | `2` | runs under v2 | planned (US2) |
| 2 | `1` | runs under v1 (lower and implemented) | planned (US2) |
| 2 | `3` or none | refused as row 2, naming 2 as the request | planned (US2) |

## Per-version behaviour

| Concern | v1 (unchanged) | v2 (planned) |
| --- | --- | --- |
| `clientCapabilities` | `fs.readTextFile`, `fs.writeTextFile`, `terminal` | none |
| `fs/*`, `terminal/*` from agent | served, confined, gated | `-32601` |
| `session/request_permission` | `params.toolCall` or `params` | `subject: tool_call \| command`, else unclassifiable |
| Risk input | `rawInput.command` with session cwd | `subject.command` with `subject.cwd`; cwd outside project is a reason |
| Stop or unanswered | reject option; `cancelled` only when no option matches | `cancelled` |
| Turn end | `session/prompt` response | `state_update idle` only |
| Prompt while working | refused (`acp_session.rs` `a_second_prompt_while_a_turn_is_running_is_refused_clearly`) | sent; response may be held |
| Resume | `session/load` | `session/resume {replayFrom: {type: "start"}}` |
| `mcpServers` | `McpConfig::to_acp`, no `type` | `type: "stdio"`, only if `capabilities.session.mcp` advertises stdio |
| `native_permission_bridge` | `Supported` | `Partial` until the first answered request, then `Supported` |
| Action without a request | cannot arise for a command | `permission.granted`, `authority: provider_native`, "observed" |
