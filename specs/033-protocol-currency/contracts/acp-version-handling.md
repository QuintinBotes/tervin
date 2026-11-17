# Contract: ACP version handling (client side)

Tervin is the ACP client. Field names for v2 are as the spec quotes the v2 migration page (2026-11-04); unverified here.
The planned rows follow `reviews/us2-gate.md` as amended after its first review round (2026-11-16). After round 2 the
coordinating session deferred ACP 2 out of 033 (`plan.md`, "Deferred out of 033"): every row and column marked planned
for version 2 is deferred until ACP 2 is stable and an installable agent speaks it, and is kept as the plan to re-plan
from. The version 1 rows marked "changed" are built in 033 (T068, T069).

## Handshake

| Requested | Agent answers | Tervin does | Status |
| --- | --- | --- | --- |
| 1 | `protocolVersion: 1` | runs under v1 | landed |
| 1 | any other number, or none | `shutdown` (closes stdin, then kills), Warning note, launch fails: "<name> chose ACP protocol <n> while Tervin asked for 1; Tervin closed the connection rather than read its messages as version 1". No `session/new`. | landed (`an_agent_that_answers_another_protocol_version_is_disconnected_before_a_session`, `an_agent_that_names_no_protocol_version_is_disconnected_too`) |
| any | error `-32022 {requested, supported}` | launch fails: "<name> speaks only ACP <supported>. Under ACP 2 the agent runs its own commands and writes its own files, so Tervin gates only what it asks about, and this version of Tervin does not speak it. Nothing was retried with another version." No retry. | landed (`an_agent_that_speaks_only_a_newer_version_is_named_and_not_retried`); rewritten around the requested and implemented versions in the commit that ships the v2 path (`reviews/us3-switch.md` E6) |
| 2 | `2` | runs under v2 | deferred with US2 |
| 2 | `1` | refused as row 2, naming the request and how to run it under 1 (D2; the lower-version fallback is deferred) | deferred with US2 |
| 2 | `3` or none | refused as row 2, naming 2 as the request | deferred with US2 |
| neither 1 nor 2 (a hand edit) | nothing is sent | launch refused before `initialize` (D1) | deferred with US2 |

## Per-version behaviour

| Concern | v1 (unchanged unless marked) | v2 (deferred with US2) |
| --- | --- | --- |
| `clientCapabilities` | `fs.readTextFile`, `fs.writeTextFile`, `terminal` | none |
| `fs/*`, `terminal/*` from agent | served, confined, gated | `-32601`; no host handler runs |
| `session/request_permission` | `params.toolCall` or `params` | `subject: tool_call \| command`, else unplaced; never the v1 reader |
| Risk input | `rawInput.command` with session cwd | `subject.command` with its absolute `cwd`, or a typed `Subject`; the same rating on the timeline and the sheet |
| Who answers | `Answering::Policy` | `Answering::HumanOnce` |
| Option selected | `allow_once` or `reject_once` only, by exact kind; `cancelled` when absent (changed: no standing option, and none whose kind is missing or unknown) | none for a refusal; `allow_once` only for an approval, else `cancelled` |
| Any refusal or no answer | reject option; no answer is not recorded as a denial (changed) | `cancelled`; person, rule and no answer kept apart in audit and ledger |
| Turn end | `session/prompt` response | `state_update idle` only |
| Prompt while working | refused (`acp_session.rs` `a_second_prompt_while_a_turn_is_running_is_refused_clearly`) | sent; response may be held; an error does not end the turn |
| Resume | `session/load` | withheld, with the reason (deferred) |
| `mcpServers` | `McpConfig::to_acp`, no `type` | `type: "stdio"`, only if `capabilities.session.mcp` advertises stdio |
| `native_permission_bridge` | `Supported` | `Partial` for the session; `Unsupported` after the agent reports running a refused action |
| Before any session | `Partial`, naming no version | same |
| Action reported without Tervin's answer | cannot arise for a hosted command | one `permission.granted`, `authority: provider_native`, "observed"; never on `pending` |
