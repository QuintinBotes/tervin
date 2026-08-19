# Spec 34 — Security review of the gap programme

Re-run `13-security-sweep.md`'s method over what specs 27-32 added. The last sweep
audited the tree at `33d0dd4`; the programme has since added exactly the kinds of
surface a sweep exists for: a network update check, an external control surface, an
AppleScript dictionary, SSH client depth, a real-sshd test rig, and endpoint
persistence.

## Slices

### 34.1 — The new attack surfaces, each measured before trusted
Per surface, find the hole before asserting there is none: the update check (what does
the request carry, what can a malicious releases-JSON response do, is the version
string rendered anywhere unescaped); `tervin ctl` (can a verb bypass the rules engine,
can a non-owner process reach the socket, is off-by-default actually off); AppleScript
(same questions through the OSA route); the sshd test rig (throwaway keys stay
throwaway, nothing listens beyond the test); `agents.toml` endpoints (the
no-secret-at-rest rule held under every write path); tmux -CC (remote-controlled
window/pane mapping cannot spoof Tervin's own UI claims). *Exit:* each surface has
either a fix with a red-turned test or a written argument in SECURITY.md.

### 34.2 — Supply chain and CI, re-checked
`cargo audit`/`cargo deny`/`pnpm audit --prod` still green with the new dependencies;
every new workflow step pinned by SHA like the rest; the auto-tag guards still hold
under actionlint. *Exit:* the supply-chain lanes green, new `uses:` pinned.

### 34.3 — SECURITY.md tells the new truth
The threat model gains the surfaces 34.1 audited, in the document's own voice: what is
gated, what is observed-only, what the user is trusting and whom. *Exit:* the doc names
every new surface; `docs.security.test.ts` green.

## Verification
```sh
cargo test --workspace --no-fail-fast && pnpm exec vitest run
TERVIN_LIVE_CLAUDE=1 cargo test -p agent-runtime -- the_real_cli_honours_a_refusal  # if key present
```
