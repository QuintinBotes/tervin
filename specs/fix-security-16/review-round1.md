## Findings

### P1 — A remote hostname can collide with the local-host marker

**Introduced by `4f6a7d4f` on the window evaluation path.**

[commands.rs:3599](crates/tervin-app/src/commands.rs#L3599) · [builder.rs:690](crates/block-engine/src/builder.rs#L690) · [signals.rs:342](crates/terminal-core/src/signals.rs#L342)

- **Input:** A pane starts outside a repository with an approved project allow. Its integrated remote shell reports the hostname `local` and a directory matching that repository's local path.
- **Expected:** Remote evaluation, without the local repository's allow.
- **Actual:** The OSC parser can return `Some("local")` for a remote machine. `BlockBuilder` stores that as the same string it uses for this machine. `line_place` consequently calls `ground_at`, and `project_rules::vouches` accepts the host as local.
- **Base comparison:** The hostname collision already existed in `BlockBuilder`. The previous window evaluation used the pane's last local directory, which in this example was outside the repository. The new evaluation introduces the incorrect allow for this input.

Preserve the distinction between local and remote hosts structurally through the pane lookup.

### P2 — An executed unanswered call can disappear from the Ledger

**Introduced by `46c1a430` as a missing Run.**

[state.rs:3915](crates/tervin-app/src/state.rs#L3915) · [state.rs:4015](crates/tervin-app/src/state.rs#L4015) · [store.rs:2206](crates/block-engine/src/store.rs#L2206) · [ledger.rs:288](crates/tervin-app/src/ledger.rs#L288)

- **Input:** An older Claude runtime's held call expires or disconnects. Its audit history becomes `requested → held → unanswered → undelivered`. The runtime subsequently reports successful execution of the same call ID.
- **Expected:** One completed Run with `Gate::Observed`, without a refusal seal.
- **Actual:** `gate_of_call` recognizes the delivery marker but applies it only to `denied` and `approved`. It reads `unanswered` as `EnforcedUnanswered`. `record_agent_block` consequently suppresses the completed Run. The new arbiter also correctly refrains from writing a refusal Run, leaving **no Ledger Run at all**.
- **Base comparison:** The base incorrectly sealed a refusal and suppressed the execution record. The unchanged reader combined with the new writer introduces the completely missing Run.

The same applies to `delivered`. A fix also needs to account for a completion arriving before the asynchronous delivery row and preserve the existing late-approval interpretation.

## Other checks

| Area | Result |
|---|---|
| Workflows, notebooks and triggers | All reach the shared step runner and pass the backend pane ID. |
| Unknown pane ID | Returns `no_pane`. The runner halts without submitting. |
| Missing shell integration | The runner refuses known unobserved panes. A builder without OSC 7 still retains its initial location. |
| Existing IPC callers | Omitting the optional pane preserves the previous behavior. |
| Approval concurrent with hang-up | The receiver-owning drop guard preserves an approval already sent. |
| Refusal and unanswered ordering | The audit row precedes the delivery-dependent recording. The consumer defect above remains. |
| Timeline | The revised summary correctly distinguishes runtimes that block failed hooks. |

**#659 coverage gap:** [SettingsSurface.tsx:186](ui/src/surfaces/settings/SettingsSurface.tsx#L186) still calls `rulesPreview(sent, null)`, and [api.ts:2754](ui/src/lib/api.ts#L2754) exposes no pane parameter for preview. The backend supports pane-aware previews, but the Settings UI continues to preview against the open project. This is pre-existing behavior and leaves the pane-preview part of the issue incomplete.

## Verification

- Read both GitHub issues and the linked #650 comment.
- Reviewed both commits against merge base `7e22a53d`. The tracking branch advanced to `23790af5` during review, and I checked the intervening changes separately.
- UI typecheck passed. **113 tests passed across seven focused suites.**
- Rust tests could not run because the sandbox denied Cargo's build lock and the escalation request failed. The Rust findings are based on source inspection.
- No working-tree changes made.

**NO-GO — 1 introduced P1, 1 introduced P2.**