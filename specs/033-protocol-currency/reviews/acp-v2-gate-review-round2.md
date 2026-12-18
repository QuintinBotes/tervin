# Spec 033 design review: acp-v2-gate, round 2

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate-round2.txt` (codex-cli 0.169.0; 134,919 tokens) against 8b686585 on wave-3-protocol-currency-2. The final answer is recorded below unedited.

```

**NO-GO for starting the code.** The deferrals close the three paths they remove, but retained request fields, records and sentences still claim enforcement that D10 explicitly says is unproven.

This was a static, read-only review. I changed no files, ran no tests and made no network calls. ACP 2 field spelling remains subject to D12.

- **Round 1 finding 1 — CLOSED.** D4 rejects missing/unknown option kinds; D5 replaces both permissive searches at `acp/mod.rs:1689–1690` with exact once-only selection, under both versions.
- **Round 1 finding 2 — CLOSED.** D8 changes the existing normalization branches: an unasked v2 edit gets `ProviderNative`; reported command risk is unenforceable. The original completed-edit input no longer gets blanket Tervin attribution.
- **Round 1 finding 3 — CLOSED.** Deferred 1 removes promotion altogether. D10 uses neither silence, matching status nor pipe delivery as confirmation, and retains a session contradiction state.
- **Round 1 finding 4 — OPEN.** The credential example is repaired, but D5’s broader guarantee that timeline risk is never lower than sheet risk is false with the ground the arbiter actually reads; see N2.
- **Round 1 finding 5 — CLOSED.** D5 carries `asked`, typed `subject`, notes and effective cwd through the arbiter. Other callers leave the new fields empty, preserving their rendering and grant keys.
- **Round 1 finding 6 — OPEN.** The v2 wire response and immediate unanswered event are repaired, but D6 still promises nonexecution, and D8 later describes an unanswered cancellation as a refusal; see N1 and N3.
- **Round 1 finding 7 — OPEN.** Pending edits no longer trigger the native observation, but D8’s reused proposal branch can still emit `FileRead` for a pending read; see N4.
- **Round 1 finding 8 — OPEN.** Version-specific capability copy is substantially repaired, but request surfaces retain enforcement claims and D10 calls an ask count an answer count; see N1 and N5.

- **D1 — GO.** The common `start` check covers ordinary launches, Tasks and resume. Put it at entry, before spawning, to make “Nothing was started” true.
- **D2 — GO.** Exact-version acceptance removes the capability-offer mismatch. Publishing the accepted version before `negotiated` preserves the reader guard.
- **D3 — GO.** Dispatching v2 file/terminal requests directly to `-32601` prevents entry into the actual write and spawn handlers.
- **D4 — GO.** Separate readers remove the cross-version fallback; exact option-kind recognition repairs the missing-kind allowance.
- **D5 — NO-GO.** `HumanOnce`, typed subjects, request words and cwd are sound. Request enforceability and the claimed ordering of the two risk ratings remain wrong.
- **D6 — NO-GO.** Cancellation is correct on the v2 wire. The retained enforcement records and “does not proceed” sentence exceed what was observed.
- **D7 — GO.** Version-selecting successful and failed prompt responses avoids ending another v2 turn. Its revised concurrency notes describe the actual sending behavior without claiming insertion was observed.
- **D8 — NO-GO.** The attribution and correlation repair closes the original edit input, but pending reads still reach an execution event, and unanswered requests acquire refusal wording.
- **D9 — GO.** It covers initialization parsing, MCP advertisement, live resume capability, `resume_id` and direct resume rejection—not merely an RPC method change.
- **D10 — NO-GO.** The capability levels and removal of promotion are sound. The answer-count sentence is false, and the surrounding request/ledger projections still draw an enforceable gate.
- **D11 — GO.** Its specified documentation changes correctly limit v1 confinement to hosted file requests and distinguish v2 answers from hosted execution. The additional live surfaces identified in N1 must also move.
- **D12 — GO.** Reopening semantic decisions after the reread is the correct prerequisite. This review does not substitute for that reread.

The new findings are:

1. **N1 — P1: Request and refusal surfaces still draw an enforceable v2 gate.**

   **Location:** D5’s retained arbiter path, D6’s ledger choices, and D10’s claim that Tervin “answers and cannot stop.”

   **Concrete input:** Negotiate 2. Send a command permission request for `pwd`, cwd `/p`, call id `x`, with ordinary once/reject options. A deny rule refuses it. Report `x: completed`. Then send another valid request, with no matching deny rule, and leave its sheet open.

   D6 retains `Gate::EnforcedDeny` through [state.rs:2669](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/state.rs:2669). That means “a decision stopped it,” and disclosure returns `was_enforceable: true` at [disclosure.rs:322](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/disclosure.rs:322). The later contradiction does not change that record.

   The next request still uses `ActionContext::agent(..., true)` at [state.rs:2615](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/state.rs:2615). Policy copies that into both risk and `interceptable`. The sheet consequently says **“can be stopped”** and **“Refusing actually refuses.”** The adapter’s own permission event independently hardcodes `interceptable: true` at [normalize.rs:612](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/normalize.rs:612).

   These claims survive even after the session has demonstrated a contradiction. D8’s unenforceable *reported-action* risk does not repair request risk, approval requests or ledger rows. Retained Tervin-authority denials also make the Specs surface say “Tervin Rules stopped it” at [SpecsSurface.tsx:182](/Users/quintinbotes/Projects/tervin-protocol/ui/src/surfaces/specs/SpecsSurface.tsx:182).

   **Required change:** Specify these projections together. Preserve who answered without claiming the answer stopped execution. A v2 sheet must remain answerable while accurately describing the unproven execution boundary. Merely setting `interceptable = false` is insufficient because existing false-branch copy assumes an action already occurred. Defer v2 enforcement ledger rows if necessary rather than writing false ones.

2. **N2 — P2: The timeline can rate lower than the sheet.**

   **Location:** [D5, lines 149–153](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us2-gate.md:149).

   **Concrete input:** Launch a shared Thread in `/p`, then change the active project to `/q`. The still-running v2 Thread requests an edit of `/p/src/a.rs`.

   Sharing produces no Thread worktree at [commands.rs:3958](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:3958). The adapter retains `/p` as its session root. However, [state.rs:1463](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/state.rs:1463) obtains the arbiter’s project root from the current application project, now `/q`.

   Under D5, the timeline rates the write inside `/p` **Moderate**. The sheet rates it outside `/q` **High**, through `classify_subject` at `classify.rs:2607–2613`. “Whatever the adapter places inside, the arbiter does too” does not hold.

   **Required change:** Establish a common ground or a genuinely conservative timeline ground; do not assume the current project contains the session root. Include project changes and canonicalized-versus-lexical roots in the validation.

3. **N3 — P2: An unanswered cancellation becomes a refusal in later records.**

   **Location:** [D6, lines 184–187](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us2-gate.md:184), [D8, lines 231–234](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us2-gate.md:231), D10’s contradicted sentence.

   **Concrete input:** A v2 request for call `x` is held; its sender disappears, producing `Unanswered`. Tervin sends `cancelled`. The agent subsequently reports `x: completed`.

   D6 initially records no decision, correctly. D8 then explicitly covers “refused **or left unanswered**” with **“an action Tervin refused. The refusal stands”**, and D10 repeats that attribution. Nobody refused this request. D6’s initial warning also asserts “so <agent> does not proceed,” which the completion contradicts.

   **Required change:** Keep unanswered separate in the later observation, warning and capability reason as well as the immediate event. Describe the cancellation sent and the reported continuation; do not invent a refusal or confirmed nonexecution.

4. **N4 — P2: A pending read is drawn as a read that happened.**

   **Location:** [D8’s upsert, lines 215–216](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us2-gate.md:215).

   **Concrete input:**

   ```json
   {
     "sessionId": "s",
     "update": {
       "sessionUpdate": "tool_call_update",
       "toolCallId": "r",
       "kind": "read",
       "title": "Read a.rs",
       "rawInput": {"path": "/p/src/a.rs"},
       "status": "pending"
     }
   }
   ```

   D8 directs this unknown call through the existing proposal branch. That branch ignores status and emits **`FileRead`**, summarized “Read …,” at [normalize.rs:225](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/normalize.rs:225). Suppressing `permission.granted` on pending does not suppress this execution claim.

   **Required change:** Phase-select every execution-shaped output of the reused branch, including `FileRead` and working-state transitions. Test pending reads as well as pending edits.

5. **N5 — P2: An ask count is presented as an answer count.**

   **Location:** [D10, lines 286–287](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us2-gate.md:286).

   **Concrete input:** Send the first valid v2 permission request and leave it waiting for the person.

   `permission_asks` increments before parsing or deciding at [acp/mod.rs:1627](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:1627). D10 changes the nonzero-count sentence to **“Tervin Rules answered 1 request(s)”**, although this request remains unanswered. A failed reply can produce the same false claim.

   **Required change:** Retain “has asked” for this counter, or use an actual answer/delivery count with accurately limited wording. Neither count is gate evidence.

For D5 specifically, **no v2 request can be automatically allowed when no deny rule matches**, assuming the plan is implemented as specified. `HumanOnce` skips grants and allow rules at `policy.rs:591`, forces a hold at `:623`, and restricts resolution to Once or Deny. The typed subject repairs classification; it is not what prevents automatic allowance.

The rendering from `asked` reaches only the v2 path. ACP 1 and other constructors supply no `asked`, so their action rendering and standing-grant keys remain unchanged. Under `HumanOnce`, the new rendering can reach deny/ask matching and records, but neither grant lookup nor grant creation.

The claimed risk ordering needs N2’s correction. The plan intentionally accepts a **higher** timeline rating for a Task worktree editing the main checkout: the adapter knows only the worktree root, while the arbiter also knows the main project. Commands use the same classifier and effective cwd on both paths.

The option repair produces these results:

| Input and decision | Wire reply, either version unless noted | Timeline | Audit |
|---|---|---|---|
| Round 1 finding 1: only `allow_always` and `reject_once`; person approves Once | `cancelled`; never selects `all` | `permission.denied`, explicitly saying an approval was obtained but no once-only allowance was offered; Warning | Requested, held, then **user approved / Once**. No additional adapter cancellation audit row is specified. |
| Approval when the only apparent allowance has no `kind` | That option is ineligible; `cancelled` unless another valid `allow_once` exists | Same no-once-option denial and Warning | Records the actual decision, as above |
| ACP 1 Deny with only `reject_always` | `cancelled`; never selects the standing rejection | Denial retains its original reason and adds that no once-only rejection was offered; Warning | User-denied or policy-denied, according to who decided |

The approval audit row records the person’s decision; the timeline records the inability to transmit a matching once-only selection. Those are different facts, and the cancellation reason must preserve that distinction.

For ordinary permission requests, D6 specifies the following records. All requests first receive the runtime’s `requested` audit row; held requests additionally receive the `tervin / held` row.

| Outcome | ACP 1 wire | ACP 2 wire | Timeline | Final audit and ledger |
|---|---|---|---|---|
| Person refuses | Select `reject_once`, otherwise cancel | Cancel | Tervin-authority denial with the person’s reason | `user / denied`; **no ledger row** in the retained resolution path |
| Deny rule refuses | Select `reject_once`, otherwise cancel | Cancel | Tervin-authority denial with rule reason | `tervin / denied`; ledger `EnforcedDeny` |
| Nobody answers | Select `reject_once`, otherwise cancel | Cancel | No decision event; Warning naming what was sent | `tervin / unanswered`; ledger `EnforcedUnanswered` |

Thus the immediate audit distinguishes all three, and the timeline deliberately does not distinguish person from policy authority. N1 concerns the v2 ledger’s enforcement claim; N3 concerns the later loss of the unanswered distinction.

For D8, events without an authority or risk field cannot literally carry either value. The important specified outputs are:

| V2 sequence | Event attribution and drawing |
|---|---|
| `in_progress`, no request | Upserted proposal; command risk `enforceable: false`; one `permission.granted` with `ProviderNative`, drawn observed rather than approved. No Tervin-attributed patch merely because ACP reported it. |
| `pending` → request → denial → `completed` removes tool record → late `cancelled` | Pending creates a proposal. Denial remains Tervin’s decision. **The intervening completion is already a contradiction**: native observation and Warning, bridge Unsupported, and native-authority patch if it was an edit. The late cancellation records its phase and adds no second action. |
| Denial → `completed` | Original denial remains; completion is reported, with native contradiction observation and Warning. A completed edit’s patch is `ProviderNative`; bridge becomes Unsupported. |
| Denial → `failed` | Ordinary reported failure, no applied patch and no inferred agreement or contradiction. It does not prove absence of side effects. |
| Allowed edit → `completed` | Tervin-authority permission decision; D8 assigns the correlated patch Tervin authority. The completion remains the agent’s report, not evidence that a refusal would have bound it. |
| Update without `toolCallId` | Raw-backed `runtime.unclassified`; no call created. |
| Same update twice | D8 explicitly limits native/contradiction observations to one per call. It should also make ordinary lifecycle output idempotent after a completed call leaves the tool map; the existing removal/upsert path is otherwise underspecified. |

**Yes, pending-only work can still be drawn as having happened:** N4’s `FileRead`. The original pending-edit input is repaired.

D2’s refusal is correct. A request for 2 offered no hosting; accepting 1 would not justify the normal v1 hosting claim. The sentence explains that limitation and provides an explicit way to request 1. No retained operational branch or table row in the amended plan accepts a lower version. The old research/spec wording is background superseded by D2, as the review brief permits.

For capability projections, D7’s concurrency levels, D9’s v2 resume exclusion, and D10’s **Partial before negotiation / Supported for hosted v1 / Partial for v2 / Unsupported after contradiction** are defensible within their stated scope. An agent that never asks does not establish the v2 bridge. However, **not every retained sentence is true**: N1, N3 and N5 survive those correct capability levels. Nothing retained reads `first_answer_at` or successful pipe delivery as gate confirmation; the discovery lift is deferred.

Under an accepted v2 session, D9 permits **none** of the three resume paths: no offered live resume capability, no returned `resume_id`, and no `session/load`. A direct resume attempt is refused before a session request. Pre-session copy must describe the adapter’s conditional support without implying v2 eligibility.

The known ACP 1 `PatchApplied` attribution is a pre-existing issue outside the narrowed v2 repair. Changing the shared branch does not require changing both versions’ semantics. Leaving that issue explicitly recorded is reasonable here, provided D11’s hosted-only qualification is retained; it cannot serve as evidence for v2 attribution.

**NO-GO until the plan:**

1. Removes v2 enforcement claims from request surfaces, refusal projections and ledger rows while preserving answerable requests and decision provenance.
2. Repairs D5’s ground relationship so timeline risk cannot understate the sheet.
3. Preserves unanswered wording through subsequent reports and removes the nonexecution promise.
4. Prevents pending reads and other proposal paths from emitting execution claims.
5. Corrects the ask/answer counter sentence.
6. Explicitly defines duplicate terminal-update handling across all emitted lifecycle rows.

Keep the three deferrals. After these amendments pass review, perform D12 before implementation.
```
