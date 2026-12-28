**I would hold this change for fixes.** The most consequential findings are a Settings action that can delete a replacement configuration and an older-transport request that can wait indefinitely after its answer has arrived.

I reviewed `488afe6b…bf46f7f0`. `git diff HEAD` was empty, and both diff whitespace checks passed. This was a read-only, static review. I did not run the test suites, exercise a real provider or Keychain, or conduct an adversarial security assessment. The findings below cover functional correctness, interoperability, lifecycle behavior, configuration preservation, and test coverage.

## P1 — Must fix

### 1. Remove can delete a different server from the one displayed

`crates/tervin-app/src/mcp_servers.rs:227–233, 853–869`  
`ui/src/surfaces/settings/mcpservers.tsx:76–83, 138–144`

- **Sequence.** Open Settings with `work` pointing to server A. Edit `mcp.json` externally, replacing `work` with server B. Press Remove on the still-visible row for A.
- **Result.** The command receives only `work`, rereads the file and deletes B. It can also end B's sign-in. `set_older` has the same stale-name problem at lines 237–245. Separately, `remove` reads the previous entry outside the change lock.
- **Smallest fix.** Return an opaque revision for each displayed entry. Require it on destructive or modifying commands and compare it against the entry inside `change`. Return the removed entry from that same operation. Reject a mismatch and reload Settings.
- **Before this change.** `config_watch.rs:364–376` already ignored valid-to-valid MCP edits. The new persistent Settings view and its modifying actions make that behavior consequential.

### 2. A completed older-server request can hang indefinitely

`crates/tervin-app/src/mcp_door.rs:728–740, 805–823, 871–890`  
`crates/tervin-app/src/scf.rs:197–218`

- **Sequence.** An older server accepts a tool call and returns a 5 MiB JSON result, such as a file or image, then keeps its SSE connection open.
- **Result.** The reused SCF reader discards events above 4 MiB. The door ignores the reader error through `unwrap_or_default()`. The request remains in `waiting`, and `events()` keeps waiting for a response that has already been discarded. The 30-second timeout covers submission, not the subsequent response.
- **Smallest fix.** Treat a dropped or unreadable response as a terminal transport error. Fail affected waiters, or end the session if the response ID cannot be recovered. Establish a maximum request lifetime as recommended by the [MCP lifecycle specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle#timeouts).
- **Before this change.** The SCF reader's limit existed. Reusing its discard-and-continue behavior for correlated MCP responses is new.

## P2 — Should fix

### 3. Automatic SSE fallback is absent from the ordinary ACP handoff

`crates/agent-runtime/src/mcp.rs:473–483, 515–523`  
`crates/tervin-app/tests/mcp_sign_in.rs:335–348, 871–885`

- **Input.** An unsigned `{"type":"http","url":"https://example.com/sse"}` entry, an HTTP-only ACP agent, and a server that returns 405 to initialization and offers the older SSE transport.
- **Result.** `direct` is true. Tervin never sees the refusal and never performs fallback. The integration test passes because `Mine::door` constructs a door directly, bypassing `to_acp`.
- **Smallest fix.** Ensure the actual handoff supports the [specified fallback](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports#backwards-compatibility), or persist an explicitly confirmed transport choice before relying on direct handoff. Test this case through `to_acp` and the ACP process.
- **Before this change.** Direct HTTP handoff existed. The advertised fallback is new and incomplete.

### 4. A full notification queue silently loses the final answer

`crates/tervin-app/src/mcp_door.rs:735–757, 856–889`

- **Sequence.** A long-running tool produces 256 progress notifications while its caller is temporarily slow to read. Its final response arrives while the channel is full.
- **Result.** `give` removes the waiter before calling `try_send`. It ignores the failed send. The caller eventually receives an apparently finished stream containing progress but no result.
- **Smallest fix.** Reserve capacity for the terminal response or give it a separate delivery channel. A failure to deliver the final response must surface as a transport failure.

### 5. Failed initialization leaves older sessions allocated

`crates/tervin-app/src/mcp_door.rs:799–837, 842–889`

- **Sequence.** An older server opens its event stream successfully but returns 503 when initialization is posted. The agent retries initialization eight times, while the upstream streams remain open.
- **Result.** `begin` inserts each session before initialization succeeds. Failure removes the request waiter but leaves the session in `room.sessions`. Subsequent attempts reach `MOST_SESSIONS` and fail even after the server recovers.
- **Smallest fix.** Hold a provisional session guard that removes the session on initialization failure or caller abandonment. Commit it when initialization succeeds.

### 6. An earlier sign-in can finish after a later sign-out

`crates/tervin-app/src/mcp_sign_in.rs:849–857, 944–975, 979–1001, 1069–1102`

- **Sequence.** Start signing in again to an existing account. The browser returns and the exchange is slow. Leave and reopen Settings, then sign out before that exchange finishes.
- **Result.** Sign-out finishes first. The earlier exchange subsequently enters `keep` and restores the sign-in. The per-URL mutex serializes the final writes without preserving the order of the person's decisions.
- **Smallest fix.** Give each URL a generation number. Capture it when sign-in starts, advance it on sign-out or replacement, and reject stale completions under the entry lock.

### 7. A valid short-lived sign-in can be discarded immediately

`crates/tervin-app/src/mcp_sign_in.rs:56–57, 487–494, 580–583`

- **Input.** A successful authorization response with `expires_in: 60` and no refresh token.
- **Result.** The first request considers the newly issued token expired because `EARLY` is also 60 seconds. It deletes the sign-in before trying it.
- **Smallest fix.** Use the early-renewal allowance only when renewal is possible. Otherwise retain the token until actual expiry or a definitive refusal. Cap the allowance relative to the issued lifetime.

### 8. An unrelated client error permanently ends a renewable sign-in

`crates/tervin-app/src/mcp_sign_in.rs:510–530, 547–560`

- **Input.** A refresh request during a service deployment receives HTTP 404 with an ordinary HTML response. The endpoint becomes available again shortly afterward.
- **Result.** Every 4xx except 408 and 429 becomes `Exchange::Refused`, even without an OAuth error. Tervin deletes the stored sign-in and requires the person to start again.
- **Smallest fix.** Separate definitive grant failure, such as `invalid_grant`, from endpoint and request failures. Preserve the existing grant for indeterminate failures. [OAuth error definitions](https://www.rfc-editor.org/rfc/rfc6749.html#section-5.2) distinguish these cases.

### 9. A failed Keychain update loses a rotated refresh token on restart

`crates/tervin-app/src/mcp_sign_in.rs:500–508`

- **Sequence.** The service rotates the refresh token. The Keychain update fails temporarily. The current request succeeds, and the person quits Tervin before another renewal.
- **Result.** The replacement exists only in memory. Restart loads the spent previous value. Settings gave no indication that the renewed sign-in would not survive restart.
- **Smallest fix.** Track failed persistence explicitly, retry the Keychain write without another exchange, and surface a persistence warning until it succeeds. Add a failing `Secrets::put` fixture followed by a fresh `SignIns` instance.

### 10. Dynamic registration requests the wrong default authentication method

`crates/tervin-app/src/mcp_sign_in.rs:1007–1025`

- **Input.** A registration service omits `token_endpoint_auth_methods_supported` and accepts its standard default, `client_secret_basic`.
- **Result.** The comment identifies the correct default, but `.unwrap_or(Method::None)` requests `none`. Registration can be rejected despite the implementation already supporting Basic authentication.
- **Smallest fix.** Distinguish an omitted field from an explicitly advertised list. Apply the [RFC 8414 default](https://www.rfc-editor.org/rfc/rfc8414.html#section-2) when omitted and report an unsupported explicit list accurately.

### 11. Additional permissions requested during a tool call cannot be obtained through Settings

`crates/tervin-app/src/mcp_door.rs:69–77, 438–456`  
`crates/tervin-app/src/mcp_sign_in.rs:660–675, 1153–1160`

- **Sequence.** Initialization succeeds with `files:read`. A subsequent write operation returns 403 with `insufficient_scope` and requests `files:write`. The person presses Check.
- **Result.** The door does not retain the scope request. Check repeats initialization, which still succeeds, and offers no way to approve the additional permission.
- **Smallest fix.** Retain the outstanding scope requirement for that server and offer a fresh, user-initiated sheet. Keep browser opening behind its existing press. This is the runtime case covered by [MCP step-up authorization](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization#step-up-authorization-flow).

### 12. Metadata and sign-in deadlines exclude preparatory work

`crates/tervin-app/src/mcp_reach.rs:90–124`  
`crates/tervin-app/src/mcp_sign_in.rs:893–941`  
`SECURITY.md:211–212`

- **Sequence.** A system DNS lookup takes 25 seconds, or registration takes 12 seconds before the browser opens.
- **Result.** The documented 15-second metadata bound starts after the separate blocking resolver work. The five-minute browser timeout starts after registration and address preparation, although the listener was already bound.
- **Smallest fix.** Establish absolute deadlines before lookup and listener creation and apply the remaining duration to each stage. Clarify separately what the browser wait covers.

### 13. Editing one server can change an unrelated numeric setting

`crates/tervin-app/src/mcp_servers.rs:95–116, 180–199`

- **Input.** An existing file contains `"x-external-id":18446744073709551617` alongside `mcpServers`. Add an ordinary server.
- **Result.** The custom ordered JSON tree preserves object order, but numbers outside the integer representation pass through `f64`. Rewriting the file changes that ID.
- **Smallest fix.** Preserve unrelated JSON values using their original representation, or refuse a rewrite that cannot preserve a number exactly. Extend the round-trip test beyond `1.5`.

### 14. Importing an argument list changes its meaning

`ui/src/surfaces/settings/mcpservers.tsx:38–47`  
`crates/tervin-app/src/mcp_servers.rs:508–512, 769–773`

- **Input.** Another tool's entry has `args: ["--prefix", "", "serve"]`. Press Use and then Add without editing.
- **Result.** Joining and splitting the arguments removes the empty string. The resulting program receives `["--prefix", "serve"]`, making `serve` the prefix value.
- **Smallest fix.** Represent arguments as distinct editable fields, or explicitly reject lists containing arguments the line-based editor cannot preserve. Test the complete Use-to-Add round trip.

### 15. Two projects' identically named entries collapse into one choice

`crates/agent-runtime/src/instructions.rs:753–763`  
`crates/tervin-app/src/mcp_servers.rs:450–492`

- **Input.** `~/.claude.json` contains a `docs` server under both `/projects/alpha` and `/projects/beta`, with different commands. Open Tervin in beta.
- **Result.** Discovery deduplicates the names. Use searches the whole file and returns the first matching entry. The person cannot distinguish or select the beta entry by its source.
- **Smallest fix.** Preserve project scope as part of the choice identity and display it beside the filename. Resolve the exact selected entry.
- **Before this change.** Deduplication existed for the informational discovery panel. Using that result to import an entry is new.

## P3 — Minor

### 16. Check treats a JSON response as proof of MCP compatibility

`crates/tervin-app/src/mcp_sign_in.rs:1183–1186, 1210–1216`

An ordinary endpoint returning HTTP 200, `application/json`, and `{"status":"ok"}` produces `Found::Answers`. Validate a bounded initialization response, or describe the observation more narrowly in Settings.

### 17. Settings can continue displaying a sign-in that has ended

`ui/src/surfaces/settings/mcpservers.tsx:76–83, 301–306`  
`docs/AGENTS.md:1397–1399`

An agent's rejected renewal updates the sign-in file while Settings remains open. The mounted component receives no change notification and keeps displaying the previous status. Emit a sign-in state event and refresh the view, or qualify the documentation.

### 18. The configuration form overstates agent support

`ui/src/lib/strings.ts:3898–3901`  
`docs/AGENTS.md:1403–1406`  
`crates/agent-runtime/src/mcp.rs:473–489, 528–538`

The form promises every ACP agent can use the server. An agent without HTTP support, or a container requiring a local door, is explicitly excluded. The documentation also needs to qualify direct SSE handoff for signed-in servers. Describe the capability and execution-location requirements consistently.

### 19. The renewal test does not establish persistence independently

`crates/tervin-app/tests/mcp_sign_in.rs:463–486`

The test manually changes the stored refresh value before constructing a new manager, then checks the renewed access value with `.all()`, which also succeeds for an empty map. It never restarts after renewal and uses the rotated refresh value. Assert exactly one stored entry, reconstruct the manager after renewal, and require a second successful renewal without editing the fixture.

### 20. The cancellation UI test finishes with a successful sign-in

`ui/src/surfaces/settings/settings.mcpservers.dom.test.tsx:89–96`

The test presses Cancel, checks that the command was invoked, then resolves the pending sign-in successfully. It would pass if cancellation had no effect on the pending operation. Separate the successful and cancelled outcomes and assert the resulting row and status in each.

**P1: 2 · P2: 13 · P3: 5**