# Review of the built diff: the host's confirmation before a proposal (spec 033 T049)

Codex, `gpt-6.3-astra`, read-only, 2026-12-22, over the uncommitted diff on `feat-protocol-033b` against `f1212bcb`. It is the
one review the owner's rule gives a protected change; the fixes below were not reviewed again.

| Finding | What was done |
| --- | --- |
| P2, an unanswered form can record a proposal | Fixed: a good state with no answer is refused where no form can be shown again. `a_form_nobody_answered_records_nothing_when_the_client_stops_declaring_forms` |
| P2, the project can change between the question and its answer | Fixed: the state binds the project. `an_answer_about_one_project_is_not_recorded_against_another` |
| P2, a full queue still produces a form | Fixed: room is checked before the form, by the check the proposal itself makes. In `a_note_tervin_would_refuse_is_never_put_in_front_of_the_hosts_user` |
| P2, a cancel is recorded as a decline | Not changed. US4.4 and the contract ask for that sentence for both, in those words. The agent's own answer names both. The owner's to change: one match arm and one sentence |
| P2, single use depends on the wall clock | Fixed: an answered state is never forgotten while the process lives, so no clock change revives it. No test moves the clock. An unanswered state can become answerable again if the clock is set back into its five minutes |
| P3, the documented order differs | Fixed in the code: the knowledge switch, the project and the text come before the state. `an_answer_refused_by_the_knowledge_switch_can_be_given_again_once_it_is_on` |
| P3, form detection accepts other declarations | Fixed: an empty object, or one whose `form` is an object. In `a_client_without_elicitation_gets_the_plain_path_and_the_ledger_says_so` |
| P3, four sentences in the documents | Fixed |
| Tests: the Ledger count after a repeated accept, and `resultType` on the first answer | Both added to `an_accepted_form_records_the_proposal_and_says_the_client_confirmed` |

The verdict as written, its line numbers being those of the diff it read:

## Correctness review — spec 033 US4, T049–T052

Reviewed the uncommitted diff against `origin/v3-p4-models` (`f1212bcb`), the untracked plan, the contract, US4.4–5 and the published MCP 2026-07-28 specification.

**No P1 findings. Five P2 findings warrant changes before acceptance.** The final approval in Tervin remains intact throughout.

This was a static, read-only review. I changed nothing and ran neither Cargo nor the tests.

### P2 — An unanswered form can record a proposal

`crates/tervin-app/src/mcp_server.rs:537–565`

**Introduced by this change.**

A modern client requests a form for `"One worker."`, then returns its valid `requestState` with empty `clientCapabilities` and no `inputResponses`.

The state passes verification. Execution falls through to `Host::NotAsked(UNDECLARED)`, and `propose_note` records the proposal and its Ledger row. The same happens with URL-only capabilities.

This contradicts contract §3 and plan G6. An unanswered form must leave both stores untouched. The test at `mcp_wire.rs:765–774` covers only a retry that continues declaring forms.

A pending continuation needs a separate outcome when the current request cannot receive another form.

### P2 — The project can change between the question and its answer

`crates/tervin-app/src/mcp_server.rs:461–470, 622–649`  
`crates/tervin-app/src/knowledge.rs:464–487`

**Introduced by this change.**

Start the server in `/work/example/sub` outside a repository. Request a form. Before accepting it, initialise a Git repository at `/work/example`.

The first project resolution returns `/work/example/sub`. The second returns `/work/example`. The text and state still match, so the proposal is recorded against a different project.

The process fixes its working directory, but `project_of` resolves the project afresh on each call. The state should bind the resolved project key as well as the stored text. This also follows MCP's recommendation to bind the salient parameters of the originating request. [MRTR server requirements](https://modelcontextprotocol.io/specification/2026-07-28/basic/patterns/mrtr)

### P2 — A full proposal queue still produces a form

`crates/tervin-app/src/mcp_server.rs:637–649`  
`crates/tervin-work/src/store.rs:4014–4025`

**Introduced by this change.**

With 20 proposed notes already waiting for the project, submit a modern, form-capable append containing `"One more."`.

Tervin returns `input_required`. After the client accepts, `propose_note` refuses the note because the project is already at `MOST_PROPOSED`.

The queue was full before the question was issued. This contradicts contract §1, plan G2 and the claim made by `a_note_tervin_would_refuse_is_never_put_in_front_of_the_hosts_user`.

Check existing capacity before issuing the form, retaining the transactional limit check when recording.

### P2 — A cancellation is recorded as an explicit decline

`crates/tervin-app/src/mcp_server.rs:540, 601–607`  
`crates/tervin-app/tests/mcp_wire.rs:661–669`

**Introduced by this change, as explicitly required by the new contract.**

For `{"action":"cancel"}`, the Ledger records `mcp tervin_memory_append declined by the client`.

MCP distinguishes an explicit refusal from dismissal without a decision. Closing the form produces the latter. The tool response accurately mentions both possibilities, but the permanent Ledger sentence asserts a decision that was never made. [MCP elicitation response actions](https://modelcontextprotocol.io/specification/2026-07-28/client/elicitation#response-actions)

The honesty rule takes precedence here. Preserve the distinction in the Ledger, contract, acceptance scenario and test.

### P2 — The single-use guarantee depends on the wall clock

`crates/tervin-app/src/mcp_server.rs:490–495, 523–528`  
`crates/tervin-core/src/time.rs:31–33`

**Introduced by this change.**

Consider an answered form issued at 12:00 and expiring at 12:05. At 12:06, processing another state removes the answered entry from `spent`. If the system clock is subsequently corrected back to 12:04, the original expiry falls inside the accepted interval again.

The advertised single-use guarantee no longer holds. The existing upper-bound check catches a clock earlier than issuance, but cannot establish that time has progressed monotonically.

Use process-local monotonic time for the lifetime and retention decisions. The expiry unit test exercises two out-of-range timestamps, neither of which covers this transition.

### P3 — The documented ordering differs from the implementation

`crates/tervin-app/src/mcp_server.rs:548, 595–601, 1077–1088`

**Introduced by this change.**

Issue a form, turn off `knowledge.serve_enabled`, then answer it. The state is consumed before the knowledge switch is checked. The client receives the switched-off answer and a refusal is recorded. Re-enabling knowledge does not make that answer usable again.

The actual order is server switch, version recording, state and host decision, knowledge switch, project resolution, then proposal validation. A decline skips project resolution entirely.

The contract should settle whether a disabled knowledge service consumes an outstanding answer. Plan G2 currently describes a different order.

### P3 — Form capability detection accepts unsupported declarations

`crates/tervin-app/src/mcp_server.rs:554–565`

**Introduced by this change.**

An elicitation object containing only `{"other":{}}`, or one containing `{"form":false}`, receives a form. Neither is the empty-object compatibility declaration or a valid explicit form declaration.

The fallback `Some(_) => Host::Ask` is broader than plan G2. MCP requires servers to respect supported modes. [Elicitation capabilities](https://modelcontextprotocol.io/specification/2026-07-28/client/elicitation#capabilities)

### P3 — The documentation overstates what was established

**Introduced by this change.**

- `docs/ARCHITECTURE.md:2663–2664` and `reviews/us4-mrtr.md:9–10` say the note is proposed either way. A decline or cancellation produces no proposal.
- `specs/033-protocol-currency/spec.md:188` says both fallback cases record client confirmation. Both actually record its absence.
- `specs/033-protocol-currency/contracts/mcp-dual-era.md:18` illustrates `inputRequests` as an array. The implementation correctly uses a keyed object.
- `specs/033-protocol-currency/tasks.md:168` and `plan.md:247–248` refer to a completed review in `reviews/us4-mrtr-review-round1.md`. That file is absent from the reviewed tree.

## Checks that hold

- **HMAC-SHA256** — The fixed-length key padding, 64-byte block, inner and outer hashes and expected RFC test vector are correct by inspection. [RFC 2104 §2](https://www.rfc-editor.org/rfc/rfc2104#section-2) and [RFC 4231 §4.3](https://www.rfc-editor.org/rfc/rfc4231#section-4.3)
- **State contents** — The tool, normalized text digest, expiry and nonce are covered by the seal. The text normalization agrees with storage. The project omission is addressed above.
- **Refused modern append states** — An error from `host_says` prevents both `call_tool` and the Ledger write. The existing protocol-version observation still writes to Settings, so “nothing recorded” is accurate only for notes and Ledger rows.
- **Caller isolation** — Every dispatched `tools/call` through `handle` assigns `caller.host` before dispatch. A rejected request leaves the previous value in memory but never dispatches with it. I found no carry-over between stdio calls.
- **Panic handling** — I found no input-dependent panic in the added state parsing and verification code. The key-length `expect` follows from two fixed-size UUIDs.
- **Wire shape** — The successful form, keyed `proposal` request, retry response map, opaque state and modern result envelope agree with the [MRTR specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/patterns/mrtr) and [revision schema](https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/main/schema/2026-07-28/schema.ts).
- **Legacy and other tools** — Ordinary legacy responses and other tools retain their previous behavior. The legacy handshake and URL-only Ledger explanations are accurate for their intended cases. State verification is scoped to modern append calls, so the documentation should qualify any broader guarantee.

## Test assessment

The real-stdio tests meet the repository's testing standard in their choice of transport and persistent-store assertions. The expiry test's in-process placement is justified.

The missing evidence is concentrated in the transitions above. Additionally, `mcp_wire.rs:654–657` checks the proposal count after a repeated acceptance but does not check the Ledger count. The equivalent decline test checks both. The accepted-form test also omits an assertion that the first response has `resultType: "input_required"`.

I would retain the existing tests, add regression coverage for the P2 findings, and reconcile the contract with the honesty rule before marking FR-009 complete.

**NO-GO**
