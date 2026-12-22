# Plan: the host's confirmation before a proposal (spec 033 T049 to T052, FR-009)

Written 2026-12-22 against `f1212bcb`, in the same sitting as the code and put on paper after its first draft, not before
it. The owner's rule since 2026-12-10 is one review, of the built diff: it read both, and G2 to G5 and G7 below hold what its
findings changed (`us4-mrtr-review-round1.md`).

Read for this: MCP 2026-07-28 `basic/patterns/mrtr`, `client/elicitation`, `server/tools` and the revision's `schema.ts`,
fetched from `modelcontextprotocol.io` and the specification's repository on 2026-12-22.

- **G1. What it is not.** The form is the host's question to its own user. It approves nothing: a note the client confirmed is
  `proposed`, and a person approves it in Tervin (014 FR-010). Tervin cannot see who answered, so every sentence says "the client".
- **G2. When it is sent.** A modern `tools/call` of `tervin_memory_append` whose `clientCapabilities.elicitation` is an object
  that allows forms: empty, or with `form`. Any other declaration is not sent a form, because the revision forbids a mode the
  client did not declare. The order is: the two switches, the project, the note's text, the state and its answer, then room
  for one more proposal. So a host is never asked about a note Tervin would refuse, an answer that meets a switch is not
  used up, and the form shows the text as it would be stored.
- **G3. The state.** `base64(body) "." base64(HMAC-SHA256(key, base64(body)))`, the body holding the tool, the project, the
  SHA-256 of the stored text, the expiry and a nonce. The key is two v4 UUIDs, made per process and never written anywhere. A state is
  refused when the seal differs, the text or the project differs, nothing or more than `REQUEST_STATE_TTL` is left (the second is a
  clock set back), or it was already answered.
- **G4. Once.** The revision says expiry and binding do not make a state single-use and that a server needing that enforces
  it. "The client confirmed" is a claim about one note, so an answered state is remembered for the life of the process and refused if it returns.
  This is more than the contract asked; the contract now says it.
- **G5. A state never leads to the path that asks nothing.** A client that sends a state Tervin did not seal, or a good one
  without its answer, is refused if it no longer declares forms, so a forged answer never falls through to the path that asks nothing.
- **G6. The Ledger.** Accept: `mcp tervin_memory_append proposed <id>; the client confirmed`. Decline or cancel: `mcp
  tervin_memory_append declined by the client`, and no note. No declaration: `...proposed <id>; no host confirmation: the
  client did not declare elicitation`. A refused state and an unanswered form leave no row.
- **G7. Two sentences the contract did not have.** The contract's third sentence is false for a client that did declare
  elicitation and still gets no form: a 2025-06-18 client that declared it at `initialize`, and a modern one that declared it
  without forms. Those two rows say "Tervin asks a client only at MCP 2026-07-28" and "the client declared elicitation without forms".

What this does not stop: a client that wants to skip the question simply does not declare elicitation, or answers its own form.
Both reach the same proposal a person still has to approve. That is why the Ledger says which happened and claims no more.
