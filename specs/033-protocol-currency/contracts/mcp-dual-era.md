# Contract: `tervin mcp`, dual-era (planned, US4)

One stdio process. Era is per request: modern when `params._meta["io.modelcontextprotocol/protocolVersion"]` is present.

| Request | Legacy (2025-06-18), as today | Modern (2026-07-28) |
| --- | --- | --- |
| `initialize` | `{protocolVersion: "2025-06-18", capabilities: {tools: {}}, serverInfo}` | not used by modern clients; answered as legacy |
| `server/discover` | `-32601` | `{resultType: "complete", supportedVersions: ["2026-07-28", "2025-06-18"], capabilities: {tools: {}}, _meta: {"io.modelcontextprotocol/serverInfo": {name: "tervin", version}}, ttlMs, cacheScope}` |
| `ping` | `{}` | `-32601` |
| `tools/list` | `{tools}` | `{resultType: "complete", tools, ttlMs: TOOLS_TTL_MS (60000), cacheScope: "private"}` |
| `tools/call` | as today | `resultType: "complete"` added |
| any, version not in `supportedVersions` | n/a | `-32022 {supported, requested}` |
| switched off | `SWITCHED_OFF` sentence | same sentence, modern envelope |

## MRTR on `tervin_memory_append` (blocked on spec 014 FR-005)

1. Modern call, client `_meta.clientCapabilities` declares `elicitation`: answer `{resultType: "input_required",
   inputRequests: [one elicitation/create form with the note text and "Tervin records this as a proposal; a person still
   approves it in Tervin"], requestState}`. `requestState` = base64 of `{tool, sha256(text), expires_at}` plus
   HMAC-SHA256 under a per-process key; `REQUEST_STATE_TTL` = 5 minutes.
2. Retry with a new id, `inputResponses` and the exact `requestState`: `accept` records spec 014's proposal; `decline` or
   `cancel` records a Ledger row "mcp tervin_memory_append declined by the client" and nothing else.
3. Tampered, expired, or bound to other text: `-32602`, nothing recorded.
4. Legacy client, or no `elicitation` declared: spec 014's path; the Ledger intent adds "no host confirmation: the client did
   not declare elicitation". Rows say the client confirmed, never a person.
