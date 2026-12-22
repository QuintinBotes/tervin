# Contract: `tervin mcp`, dual-era (US4, built)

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

## MRTR on `tervin_memory_append` (built 2026-12-22; `reviews/us4-mrtr.md`)

1. Modern call, client `_meta.clientCapabilities` declares `elicitation` with forms (an empty object, or `form`): answer `{resultType: "input_required",
   inputRequests: {proposal: one elicitation/create form with the note text and "Tervin records this as a proposal; a person still
   approves it in Tervin"}, requestState}`. `requestState` = base64 of `{question: {tool, project, sha256(text)}, expires_at, nonce}` plus
   HMAC-SHA256 under a per-process key; `REQUEST_STATE_TTL` = 5 minutes. A note Tervin would refuse, or
   has no room for, is refused here, before anybody is asked.
2. Retry with a new id, `inputResponses` and the exact `requestState`: `accept` records spec 014's proposal
   with "; the client confirmed" on its Ledger row; `decline` or
   `cancel` records a Ledger row "mcp tervin_memory_append declined by the client" and nothing else.
3. Tampered, expired, already answered, or bound to other text or another project: `-32602`, no note and no Ledger row,
   whatever the client declares. A state returned without its answer is asked about again, or is `-32602` where the request
   no longer declares forms. While project knowledge is off the switch answers first, and an answer is not used up.
4. Legacy client, or no `elicitation` declared: spec 014's path; the Ledger intent adds "no host confirmation: the client did
   not declare elicitation". A legacy client that declared it at `initialize` reads "Tervin asks a client only at MCP
   2026-07-28" there instead, and one that declared elicitation but not forms "the client declared elicitation without forms". Rows say the client confirmed, never a person.
