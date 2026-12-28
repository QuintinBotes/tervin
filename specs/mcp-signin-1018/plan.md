# MCP: signing in, older servers, and a list to choose from (#1018)

## What was there

- `mcp.json` in Tervin's config folder goes to **ACP agents only**, in `session/new`. Claude Code and Codex read their
  own configuration and do their own sign-in; Tervin adds nothing to them but #339's one offered server. A
  conversation with an OpenAI-compatible endpoint has no tools, so no MCP server either.
- An HTTP server is handed over when the agent declares `mcpCapabilities.http`, with a bearer token read from the
  variable `bearerTokenEnv` names. `type: "sse"` made the whole file unusable.
- Servers in other tools' files are listed by name. There was no form to add one, and no way to take one over.

## Decisions

1. **The token stays with Tervin.** An agent given a bearer token in `session/new` holds it, and it runs out during the
   session. So for a server you signed in to, the agent gets an address on `127.0.0.1` and a stand-in made for that
   session; Tervin's *door* there forwards each MCP request to that one server with the token. The door also speaks the
   older HTTP+SSE transport to a server that needs it. A server with no sign-in is handed over directly, as before.
2. **A sign-in belongs to a URL**, not to a name in `mcp.json`: whoever edits the file cannot point a token elsewhere.
   The Keychain item holds the tokens *and* the addresses they may be sent to. `mcp-sign-ins.json` holds only what
   Settings draws.
3. **Two presses.** Check asks the server and reads its sign-in addresses, and draws a sheet. Sign in, on the sheet, opens
   the browser. The host keeps what it read, so the window cannot swap an address in between.
4. **Metadata addresses are an outsider's words.** https and public only, every answer of the name checked and the
   connection pinned to it. Exceptions: the origin you typed yourself, and loopback where the server is on this Mac.
5. **The list** has three parts, each naming its source and saying nobody here reviewed it: a handful written into the
   app, the names found in other tools' files (one entry is read when you press Use), and one page of a registry whose
   address you type. No address is suggested (004 T026). Choosing fills the form in. Add writes `mcp.json`.

## Protected surfaces

- **IPC**: the commands in `tervin-app/src/mcp_servers.rs`. None answers with a token, a code, a verifier or a `state`.
- **Audit**: rows through the store's existing `append_audit` for a sign-in, a sign-out, an add and a removal. No schema change.
- **Rules**: unchanged. A tool call still reaches Tervin Rules as the agent asks about it.

## Pieces

| Where | What |
| --- | --- |
| `agent-runtime/src/mcp.rs` | `type: "sse"`; `McpDoors`, the one hook an ACP session asks for a door |
| `tervin-app/src/mcp_reach.rs` | which address may be asked, and the client held to it |
| `tervin-app/src/mcp_sign_in.rs` | discovery, registration, PKCE, the loopback answer, refresh, sign out, the Keychain |
| `tervin-app/src/mcp_door.rs` | the listener for one session's server, and the older transport behind it |
| `tervin-app/src/mcp_servers.rs` | the list, `mcp.json` edits, the registry, the commands |
| `ui/src/surfaces/settings/mcpservers.tsx` | Settings, Agents, MCP servers |

## Lifetimes

A look: ten minutes or the next one. A sign-in's listener: one answer with the right `state`, Cancel, or five minutes. A
door: until its agent's process ends. A sign-out reaches open doors at their next request.
