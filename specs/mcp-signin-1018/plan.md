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

## The review (`review-round1.md`), and what became of each finding

One read-only review of the built diff, answered in the commit after it. "Fixed" has a test unless it says otherwise.

| # | Finding | What was done |
| --- | --- | --- |
| 1 (P1) | Remove could delete another server under the same name | Fixed: each row has a revision, compared under the lock that writes |
| 2 (P1) | An answer over the reader's limit left the agent waiting | Fixed: the session ends and the agent's stream is cut off. No limit on how long a tool may run was added: the agent has its own, and a caller that goes ends the request |
| 3 (P2) | A server handed over directly is not translated when it turns out to be older | **Narrowed.** Tervin is not between an agent and a server without a sign-in. Check finds it and offers to write `sse`; the documents say so |
| 4 (P2) | A full queue could drop the answer | Fixed: the last place is the answer's |
| 5 (P2) | A failed `initialize` kept its session | Fixed |
| 6 (P2) | A slow sign-in could undo a later sign-out | Fixed: it is not kept, and what it was given is ended |
| 7 (P2) | A one-minute token without a renewal was thrown away | Fixed |
| 8 (P2) | Any 4xx at a renewal ended the sign-in | Fixed: only OAuth's words about the grant or the client do |
| 9 (P2) | A renewal the Keychain refused was lost without a word | Fixed: tried again at each request, and the row says it |
| 10 (P2) | The default way of naming a client was not the standard's | Fixed |
| 11 (P2) | A call that needs more scopes had no way to get them | Fixed: the next Check asks for them beside what is held |
| 12 (P2) | The look-up of a name had no limit | Fixed: 15 seconds of its own, no test; the documents say what each limit covers |
| 13 (P2) | A long number elsewhere in `mcp.json` changed | Fixed: what is not changed goes back as it was written |
| 14 (P2) | An empty argument was lost in the form | Fixed: such an entry is not filled in, and says why |
| 15 (P2) | Two projects' servers of one name were one choice | Fixed: each names its project |
| 16 (P3) | Any JSON answer counted as an MCP server | Fixed: it has to be a JSON-RPC message. No test of the refusal |
| 17 (P3) | Settings could draw an ended sign-in | Fixed: drawn again when a Thread starts, ends or changes state, no test |
| 18 (P3) | The form promised every agent the server | Fixed, words |
| 19 (P3) | The renewal test did not show persistence | Fixed |
| 20 (P3) | The cancel test ended in a sign-in | Fixed |
