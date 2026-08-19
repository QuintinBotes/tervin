# Spec 32 — Automation: scripting surface, macOS hooks, SSH depth, one input box

Gaps 4, 6, 7, 8, 10, 11, 12 from the review §3. The theme: Tervin can be driven by
agents inside it but by nothing outside it, while kitty exposes 39 verbs.

## Slices

### 32.1 — A gated external control surface
Expose a deliberate subset of the daemon protocol as `tervin ctl <verb>` — list panes,
send text (picker rule: fills, never runs, unless `--submit` which routes through the
same Rules gate as everything else), read a Block, open a tab. Gated: off by default,
enabled in Settings, every mutating verb passes the rules engine and lands in the
audit log. The gate is the differentiator, not an apology — say so in the docs.
*Exit:* verbs proven over the real socket in tests; a denied `--submit` is actually
denied and audited; off-by-default is asserted.

### 32.2 — AppleScript entry points
The non-refused half of macOS scripting: a scripting dictionary for new-tab,
run-workflow (consented sequences only), and read-state verbs, routed through the same
gates as 32.1. *Exit:* `osascript` drives a real built app in the manual checklist;
the dictionary is asserted present in the bundle.

### 32.3 — Blocks over SSH, against a real host
The review: "unproven exactly where Warp is strongest, by the repo's own admission."
Stand up a real sshd in CI/tests (localhost, throwaway keys), run the remote
integration, assert Blocks form over it. *Exit:* the MANUAL-TEST box becomes a test,
or the precise blocker is written where the capability is declared.

### 32.4 — Universal Input, decided then built
Warp's merged box has no refusal on record — but merging command and prompt routing is
a consent-surface question in a product whose gate is the point. First a one-page
decision in docs/: what auto-routing would claim, what it risks, what the honest form
is (explicit toggle, visible routing state, never auto-executing a misroute). Then
build that form. *Exit:* the decision doc exists and the built form matches it; a
misroute cannot execute anything.

### 32.5 — SSH client depth
Per-host history and settings, port-forwarding management, SFTP transfer in the
explorer — scoped to what `session-manager`'s real-SSH tests can prove. *Exit:* each
lands with a real-connection test or is declared Partial with its note.

### 32.6 — Memory, measured then reduced
236 vs 118 MiB idle against Terminal.app, with the renderer rewrite refused. Measure
where it actually sits (heap profile per process), take the reductions that do not
touch the refusal (addon lazy-loading, scrollback serialization, xterm options), and
re-measure. *Exit:* PERFORMANCE.md carries before/after from the same harness, whatever
the numbers say.

### 32.7 — Extensibility, decided honestly
A plugin API has no refusal on record but is a permanent commitment. Deliverable is a
decision document only: what surface could be stable, what the trigger/workflow layer
already covers, what a v2 plugin API would cost — ending in a recommendation and, if
the answer is no-for-now, the sentence that goes in COMPETITIVE-SPEC §5 so the absence
finally has a stated reason. *Exit:* the document, and the review's "no refusal on
record" line resolved one way or the other.

## Verification
```sh
cargo test --workspace --no-fail-fast && pnpm exec vitest run
```
