# Spec 030 design review: approvals, round 2

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-030-review-brief-approvals-round2.txt` (codex-cli 0.169.0; 151,001 tokens) against 051b60ab on wave-4-030-steer. The final answer is recorded below unedited.

```

No new P1 or P2 findings. Both round 1 P2s are closed **in the amended design**. T033–T040 remain unbuilt, so their implementation is not verified. This was a static, read-only review; I changed no files and ran no agents or tests.

1. **Round 1 findings**

“CLOSED” includes the documented narrowing round 1 explicitly allowed; it does not mean the underlying limitation disappeared.

| Finding | Status | Evidence |
|---|---|---|
| A1.1 P2 — denial names a person | **CLOSED** | The closure constructs `Some(reason)` naming the external actor. [plan.md:181](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:181) |
| A1.2 P3 — control and bidi characters | **CLOSED by documentation** | D2 explicitly accepts visual spoofing and describes the name as a self-reported label. Sanitisation remains deferred. [plan.md:502](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:502) |
| A1.3 P3 — unrestricted actor could be empty | **CLOSED by narrowing** | The unrestricted parameter is acknowledged; existing callers supply `"user"` and the new caller uses the nonempty external frame. [plan.md:162](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:162) |
| A2.1 P3 — conditional grants and approved reply | **CLOSED** | The contract is deny-only, rejects other outcomes before resolution, and takes no digest. [ctl-approvals.md:27](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/contracts/ctl-approvals.md:27) |
| A3.1 P3 — “already on disk” overstatement | **CLOSED** | Edge item 1 distinguishes persisted action text from live request ID, membership, deadline and Thread association. [plan.md:412](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:412) |
| A3.2 P2 — missing Thread association | **CLOSED** | The explicit projection includes nullable `thread_id`. [data-model.md:108](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/data-model.md:108) |
| A4.1 P3 — cross-Thread denial authority | **CLOSED by explicit acceptance** | Any admitted process can deny any Thread’s request; 040 supplies no target ownership rule. [plan.md:422](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:422) |
| A5.1 P3 — resolved-event conditions | **CLOSED** | Emit socket attribution only for `denied`; other producers supply `via: null`. [plan.md:189](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:189) |
| A5.2 P3 — audit-success toast | **CLOSED by removal** | D1 replaces the unsupported assurance with “Refused via …”. Audit durability itself is unchanged. [plan.md:498](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:498) |
| A6.1 P3 — bounded, cached, failure-aware probe | **CLOSED in built code**, with lifecycle limits below | The helper bounds reading/waiting and distinguishes failure from observed absence; discovery caches the resulting capability. [claude/mod.rs:289](/Users/quintinbotes/Projects/tervin-w4-030/crates/agent-runtime/src/claude/mod.rs:289), [claude/mod.rs:872](/Users/quintinbotes/Projects/tervin-w4-030/crates/agent-runtime/src/claude/mod.rs:872) |
| A7.1 P3 — probe absent from edge inventory | **CLOSED** | Edge item 4 names the subprocess and its unverified behaviour. [plan.md:432](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:432) |
| A7.2 P3 — contents/environment wording | **CLOSED** | Edge item 1 says no additional read and acknowledges literal contents already embedded in actions. [plan.md:413](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:413) |
| A7.3 P3 — relay can approve | **CLOSED** | Edge item 3 explicitly includes approvals and denials. [plan.md:428](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:428) |

2. **Denial reason**

Following the amended contract, a socket denial becomes:

```text
actor  = ActionContext::external(tool, cwd).actor
reason = "Refused by <actor> over Tervin's control socket."
outcome = Deny { reason: Some(reason) }
```

The helper trims the label and supplies `"an unnamed external tool"` for blank input. Neither case yields an empty actor. [ctl-approvals.md:41](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/contracts/ctl-approvals.md:41), [policy.rs:337](/Users/quintinbotes/Projects/tervin-w4-030/crates/rules-engine/src/policy.rs:337)

The existing path preserves that reason:

- Once-only checks accept every `Deny`; they neither replace its reason nor refuse it. [policy.rs:932](/Users/quintinbotes/Projects/tervin-w4-030/crates/rules-engine/src/policy.rs:932)
- `confirm_high_risk` reads the setting, but its gate permits denial even when that setting is unreadable. [commands.rs:3088](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/commands.rs:3088), [macos.rs:2799](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/macos.rs:2799)
- `RulesEngine::resolve` removes the request under its lock and uses the supplied `Some(reason)` unchanged. “Denied by the user.” applies only to `None`. [policy.rs:753](/Users/quintinbotes/Projects/tervin-w4-030/crates/rules-engine/src/policy.rs:753)
- `resolve_request` supplies that same reason to the audit insertion and `HeldAnswer::Denied`; the arbiter then returns it unchanged. The physical audit column is **`detail`**, rather than `reason`. [commands.rs:3009](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/commands.rs:3009), [store.rs:1904](/Users/quintinbotes/Projects/tervin-w4-030/crates/block-engine/src/store.rs:1904), [state.rs:2784](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/state.rs:2784)

Thus the prescribed socket path has no fallback to human attribution or an empty internal denial reason. `unknown` writes and wakes nothing. A failed audit insert leaves no row; an expired or disconnected waiter need not receive the answer.

**P3 — the claim about prose reaching every agent needs qualification.** Claude’s control response includes the reason, and its hook prefixes it with “Denied by Tervin Rules:”. However, ACP `session/request_permission` replies contain only the selected option ID, or cancellation. The reason is emitted internally but omitted from that wire response. ACP terminal creation refusals do carry prose. [claude/mod.rs:1384](/Users/quintinbotes/Projects/tervin-w4-030/crates/agent-runtime/src/claude/mod.rs:1384), [hooks.rs:512](/Users/quintinbotes/Projects/tervin-w4-030/crates/agent-runtime/src/claude/hooks.rs:512), [acp/mod.rs:1818](/Users/quintinbotes/Projects/tervin-w4-030/crates/agent-runtime/src/acp/mod.rs:1818), [acp/mod.rs:2241](/Users/quintinbotes/Projects/tervin-w4-030/crates/agent-runtime/src/acp/mod.rs:2241)

Accordingly, T036’s assertion about the ACP peer’s refusal text should use a prose-carrying request such as `terminal/create`, or distinguish internal attribution from the permission reply. [tasks.md:83](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/tasks.md:83)

3. **Disclosure from `thread_id`**

**Yes, the combined row discloses more than a list of Thread IDs:** it connects a particular pending request, action, risk and deadline to a Thread. That live association is useful disclosure, explicitly acknowledged in the amended edge inventory.

The identifier is the same kind already served by `list-threads`; it adds no scrollback or additional file/environment read. Also, `list-threads` is capped at 200 rows, so a pending request can expose an older Thread ID absent from that particular list response. [disclosure.rs:249](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/disclosure.rs:249), [ctl.rs:640](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/ctl.rs:640), [plan.md:418](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:418)

That is a justified addition for disambiguation, not a claim of zero additional information.

4. **Relay as built**

**Bounds and cleanup.** `read_help` reads at most **262,145 stdout bytes**: the 256 KiB allowance plus one overflow-detection byte. It discards stderr, closes stdout before waiting, and puts the read and wait together under the three-second timeout. An oversized answer cannot become an absence observation; a child that closes stdout and never exits still times out. [claude/mod.rs:276](/Users/quintinbotes/Projects/tervin-w4-030/crates/agent-runtime/src/claude/mod.rs:276), [claude/mod.rs:289](/Users/quintinbotes/Projects/tervin-w4-030/crates/agent-runtime/src/claude/mod.rs:289)

Successful waiting reaps the direct child. Cancellation or error drops it with `kill_on_drop(true)`. **“Always confirmed killed or reaped before returning” cannot be established:** drop requests a kill, discards its result, and Tokio supplies best-effort background reaping. It does not manage descendants. The pinned Tokio implementation documents this explicitly. [Tokio process/mod.rs:647](/Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/tokio-1.53.1/src/process/mod.rs:647), [Tokio process/mod.rs:1123](/Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/tokio-1.53.1/src/process/mod.rs:1123)

The timeout begins **after spawning**. Moreover, discovery’s preceding `--version` invocation remains unbounded. Therefore the helper’s read/wait is bounded; discovery as a whole has no three-second guarantee. [claude/mod.rs:848](/Users/quintinbotes/Projects/tervin-w4-030/crates/agent-runtime/src/claude/mod.rs:848)

**Absence claims.** No read error, timeout, oversized stdout or unsuccessful exit reaches `Some(help)`. A successful result within the allowance requires stdout EOF. Only `Some(help)` can produce “lists no `--channels`”. This validates transport completion, not semantic validity: empty stdout with exit zero is accepted, and stderr is not inspected. The unread case makes only Tervin’s own absence claim. [claude/mod.rs:301](/Users/quintinbotes/Projects/tervin-w4-030/crates/agent-runtime/src/claude/mod.rs:301), [claude/mod.rs:314](/Users/quintinbotes/Projects/tervin-w4-030/crates/agent-runtime/src/claude/mod.rs:314)

**Caching.** For sequential completed discoveries, yes: `discover()` writes the cached capability, returns it through `capabilities()`, and a later unread discovery replaces the earlier reading. Calling `capabilities()` does not probe again. [claude/mod.rs:872](/Users/quintinbotes/Projects/tervin-w4-030/crates/agent-runtime/src/claude/mod.rs:872), [claude/mod.rs:906](/Users/quintinbotes/Projects/tervin-w4-030/crates/agent-runtime/src/claude/mod.rs:906)

**P3 — overlapping discoveries lack ordering protection.** An older discovery can finish its help read after a newer unread discovery and overwrite the newer runtime observation. The app’s separate discovery cache retains the later-started discovery, so its row and `runtime.capabilities()` can then differ. The runtime needs a generation rule if agreement must cover overlapping discoveries. [claude/mod.rs:879](/Users/quintinbotes/Projects/tervin-w4-030/crates/agent-runtime/src/claude/mod.rs:879), [providers.rs:63](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/providers.rs:63)

**Levels and display.** No declared set makes the relay usable. Adapter declarations are `Unsupported`; `unknown()` uses nonusable `Unknown`. Usability requires `Supported` or `Partial`. The capability-surface test checks this property. [capability.rs:83](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-core/src/capability.rs:83), [capability.rs:179](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-core/src/capability.rs:179), [capability_surface.rs:882](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/tests/capability_surface.rs:882)

The Bridge line adds its label and level, then displays the adapter’s sentence verbatim. It invents no explanatory prose and draws no line for a capability without a sentence. [agents.tsx:460](/Users/quintinbotes/Projects/tervin-w4-030/ui/src/surfaces/settings/agents.tsx:460), [useSettings.ts:318](/Users/quintinbotes/Projects/tervin-w4-030/ui/src/surfaces/settings/useSettings.ts:318)

**P3 — “starts without `--channels`” is too absolute.** Profile arguments become `config.extra_args`, and `build_args` copies them verbatim. For example, profile arguments `["--channels", "example"]` reach argv while the session still declares the fixed “without `--channels`” reason. The same qualification applies to “never passes `--remote-control`”. This does not establish that either upstream feature works; it establishes that Tervin forwards supplied flags. Describe the absence of a built-in relay option, or make the session sentence reflect its actual argv. [commands.rs:5219](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-app/src/commands.rs:5219), [claude/mod.rs:524](/Users/quintinbotes/Projects/tervin-w4-030/crates/agent-runtime/src/claude/mod.rs:524), [claude/mod.rs:284](/Users/quintinbotes/Projects/tervin-w4-030/crates/agent-runtime/src/claude/mod.rs:284)

**Placement and protected surfaces.** `Capabilities` is a sound home for whether Tervin offers this facility, especially with conservative levels. The change leaves policy, approvals, audit, seals, schemas and hooks untouched. It does extend an IPC response type. CLAUDE.md does not explicitly settle whether additive response fields fall within “IPC command surface”; the plan’s exemption is an interpretation, although no command entrypoint or argument changed. [capability.rs:148](/Users/quintinbotes/Projects/tervin-w4-030/crates/tervin-core/src/capability.rs:148), [api.ts:584](/Users/quintinbotes/Projects/tervin-w4-030/ui/src/lib/api.ts:584), [CLAUDE.md:20](/Users/quintinbotes/Projects/tervin-w4-030/CLAUDE.md:20)

5. **Other grant or attribution paths**

I found no grant path in the amended design: wire outcomes other than `deny` are rejected before lookup, and the injected closure cannot express an outcome other than denial. Existing human producers retain `"user"` explicitly. [plan.md:162](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/plan.md:162), [ctl-approvals.md:35](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/contracts/ctl-approvals.md:35)

Actual sender identity remains unknowable: a caller can claim another tool’s label, and control/bidi characters can spoof its appearance. That is the accepted D2 limitation, not authenticated attribution.

**P3 — research text still contradicts the settled design.** R8 specifies a closure accepting `ApprovalOutcome` and conditional future grants; R9’s opening says help is not probed. Update those passages to match the deny-only contract and built probe. They do not override the consistent plan, contract and Phase 5 tasks. [research.md:147](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/research.md:147), [research.md:167](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/research.md:167)

**Part A, T033–T040: GO to start implementation.**

**T041–T042 as built: stand for the conservative capability, bounded help probe and reason display, with the P3 qualifications above.** This is a static acceptance, not fresh test certification; the recorded workspace run includes one failure. [tasks.md:89](/Users/quintinbotes/Projects/tervin-w4-030/specs/030-steer-routines-remote/tasks.md:89)
```
