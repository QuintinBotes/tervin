# Spec 033 design review: protocol-record, round 2

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-033-review-brief-protocol-record-round2.txt` (codex-cli 0.169.0; 123,656 tokens) against 8b686585 on wave-3-protocol-currency-2. The final answer is recorded below unedited.

```

**NO-GO for starting code.** The lift is removed successfully. E1 still mixes facts from different targets, and E5 needs tighter token binding and a defined commit boundary for configuration changes.

Review was read-only and offline; no files changed and no tests ran.

- **Round 1 finding 1 — CLOSED:** E2 removes the lift; E3 forbids any `kv` record from becoming capability evidence, including previously writable records.
- **Round 1 finding 2 — CLOSED:** E1 names the timestamp `first_answer_delivered_at`; E2 and D10 never use it to raise a level. This matches the delivery recorded at `acp/mod.rs:1732`.
- **Round 1 finding 3 — CLOSED:** The runtime-wide record no longer promotes another installation’s capability. Its retained history has a separate target-attribution defect, N3 below.
- **Round 1 finding 4 — OPEN:** The ordinary tokenless `1 → 2` save is covered, but the proposed enforcement still permits the target substitution and stale-configuration paths in N1 and N2.
- **Round 1 finding 5 — CLOSED:** E1 retains separate version entries; saves do not clear them or manufacture observations.
- **Round 1 finding 6 — CLOSED:** “No session has been recorded” and “No answered request has been recorded” describe the available evidence accurately.
- **Round 1 finding 7 — CLOSED:** E5 makes the consequences conditional, D2 refuses a lower answer, and E6 couples each rewrite to its required implementation. N4 identifies a new overstatement in the replacement dialog.

- **E1 — NO-GO:** Per-version retention fixes the original sequence, but replacing `target` while retaining an earlier target’s answer misattributes history (N3). The non-ACP layouts also need clarification (N6).
- **E2 — GO:** `agents_discovery` already forwards adapter declarations (`commands.rs:3458`); D10 makes ACP discovery `Partial`. No record reader or promotion is retained.
- **E3 — GO:** The prefix refusal blocks the generic writer at `commands.rs:7626`. The explicit prohibition on capability evidence addresses legacy values that the prefix refusal cannot authenticate.
- **E4 — GO:** Whole-list validation before `replacing_profiles` and persistence covers IPC saves; D1 separately validates hand-edited configuration at launch.
- **E5 — NO-GO:** The token design has useful identity, generation and reuse constraints, but its target excludes an executable-selecting field, and the save/reload commit boundary is unspecified (N1–N2). Its dialog also overclaims (N4).
- **E6 — GO:** Rewriting the existing “does not speak it” sentence with T034, then adding Settings navigation only with T044/T067, makes both release steps truthful.

For E1’s requested sequence, assume one unchanged target `P = {profile_id, binary}`. Let session handshakes occur at `S1 < S2 < S3`, with the first answer delivered at `A`. Entry notation is `(first_session_at, last_session_at, first_answer_delivered_at)`; every entry also holds `target=P`, and the record holds `writer=acp_launch`, `family=acp`.

| Step | Requested version | `latest` | `versions["1"]` | `versions["2"]` | E1’s specified history |
|---|---:|---:|---|---|---|
| Version 1 session answers | 1 | `"1"` | `(S1, S1, A)` | absent | Version 1, target P: “an answer first reached it A” |
| Request 2 saved | 2 | `"1"` | unchanged | absent | Same history |
| Version 2 session never asks | 2 | `"2"` | unchanged | `(S2, S2, absent)` | Version 1 retains A; version 2: “No answered request has been recorded” |
| Request 1 saved | 1 | `"2"` | unchanged | unchanged | Same history |
| Version 1 session never asks | 1 | `"1"` | `(S1, S3, A)` | unchanged | Version 1 still retains A; version 2 still has no recorded answer |

These are the row semantics specified for spec 048; **033 ships no such row**. In 033, “request 2 saved” must mean the permitted owner edit of `agents.toml`: the Settings save refuses that transition. Discovery remains `Partial` throughout. Live session levels come from D10: version 1 is `Supported`, version 2 is `Partial`, independently of these records.

With E2 and D10 implemented, **no record from any named path changes any capability level in 033**. Pre-refusal `settings_set`, post-refusal attempts, `tervin mcp`, launches and owner database edits cannot reach a retained promotion path. E3 explicitly says “in 033 or after it” and requires different host-owned storage and its own review for a later lift. That is a clear architectural restriction; a `writer` string alone is not authentication.

For E5’s remaining cases:

- Without a valid token, an ordinary transition is refused. A new profile at 2 is refused even with a token.
- A committed profile edit or configuration reload invalidates outstanding tokens. Changed incoming `runtime_id`, `binary` or `args` must fail the stated target binding. An incoming `env.PATH` edit escapes that binding (N1).
- Another profile cannot use the token because the id is bound. Single use and generation invalidation address sequential reuse and sequential saves from two windows; N2 concerns changes between checking and committing.
- `agents_confirm_acp2` issues a token, rather than saving the transition. Its production issuer must remain reachable only through the native confirmation result; the test issuance seam must not become IPC.
- `agents_add_acp` accepts no version argument (`commands.rs:3616`); its new field and import constructors should explicitly use `None`. Imported profiles pass through `agents_save_profiles`.
- An owner edit and reload of `agents.toml` can select 2 without a dialog. This is an explicit exception in E5, not a press-only guarantee over the owner’s filesystem.
- Refusing every transition before the issuer exists is correct. An unchanged profile already at 2 remains saveable during an unrelated save; E5 does not strand it.

The new findings are:

1. **P1 — The token does not bind every input that selects the executable.**  
   Location: [E5’s token binding](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us3-switch.md:134).

   Concrete input: profile `p` currently requests 1, with `runtime_id=gemini-acp`, `binary=agent`, `args=[]`, and `env.PATH=/opt/tested/bin`. The person confirms that profile. The caller submits the token with `acp_protocol=2` and `env.PATH=/opt/other/bin`, leaving the bound tuple unchanged. The host generation has not changed because this incoming edit has not been saved.

   E5’s listed checks accept it, but launch copies the changed environment at [commands.rs:4923](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:4923), and [acp/mod.rs:297](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:297) resolves the executable against it. `/opt/other/bin/agent` is requested at 2 without confirmation of that target.

   Require the incoming profile to match the confirmed snapshot except for `acp_protocol`, or bind and compare every launch-affecting field, including `env` and `secrets_from_env`.

2. **P1 — Consent checking and configuration commit need one serialized boundary.**  
   Location: [E5’s save rule](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us3-switch.md:126).

   Concrete sequence: live profile `p` requests 2. A tokenless unrelated save snapshots it and passes the “already asks for 2” exemption. Before that save commits, the watcher installs the owner’s change to 1 at [config_watch.rs:227](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/config_watch.rs:227). The save then persists its older configuration and reinstalls 2 through the existing split snapshot/save/replace path at [commands.rs:3843](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:3843). No token is involved.

   Invalidating tokens does not protect this exempt save. Other whole-configuration writers, including `agents_add_acp`, can likewise carry stale existing profiles.

   Specify serialized configuration mutation covering fresh comparison, generation/token validation, persistence and publication across saves, add commands and reloads. Validate tokenless exemptions against the configuration current at commit.

3. **P2 — A history entry attributes another target’s answer to its newest target.**  
   Location: [E1’s merge and row rules](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us3-switch.md:64).

   Concrete sequence: `tested`, binary `/opt/tested-agent`, negotiates 1 and receives an answer at A. Then `other`, binary `/opt/other-agent`, using the same runtime id, negotiates 1 and never asks. E1 replaces the version entry’s `target` with `other` while retaining A. Its row labels that entry `other, /opt/other-agent` and says “an answer first reached it A.”

   That answer reached `tested`. Store history per version **and target**, preserve the target belonging to each retained fact, or remove target-specific attribution from the aggregate history.

4. **P2 — “Nothing runs” promises more than handshake refusal establishes.**  
   Location: [E5’s dialog](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us3-switch.md:144).

   Concrete input: a profile requests 2; its executable creates `/tmp/acp-started`, then answers `protocolVersion: 1`. The process starts at [acp/mod.rs:302](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:302), before `initialize`. D2 refuses the answer before `session/new`, but the executable has run and the file exists.

   Replace “the launch is refused and nothing runs” with “Tervin closes the connection before starting an ACP session and does not retry.” D2’s own connection-closure wording and E6’s no-retry statements are appropriately bounded.

5. **P3 — Supporting documents still describe the removed lift as active.**  
   Locations: [research.md:53](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/research.md:53), [plan.md:69](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/plan.md:69), [plan.md:132](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/plan.md:132).

   R5 still specifies promotion from `first_answer_at`; `plan.md` retains “until observed” and “discovery lift.” Mark those decisions superseded or rewrite them. `data-model.md:31` correctly prohibits promotion, and T041 is explicitly deferred. The acknowledged stale `spec.md` text is not a separate finding.

6. **P3 — E1 needs explicit non-ACP record layouts.**  
   Location: [E1’s schema and writers](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/reviews/us3-switch.md:53).

   The displayed schema has neither MCP’s last `requested` value nor a place for Claude’s non-negotiated `runtime_version`, although the writers and T040 retain those uses. Specify family-specific layouts, or explicitly preserve the existing MCP layout plus `writer`. This avoids inferring an implementation from conflicting descriptions.

**Before code starts:** amend E5 to bind the complete confirmed profile and define the serialized mutation boundary; amend E1 to preserve correct target attribution; replace the dialog’s “nothing runs” sentence; clarify the family record layouts; and mark the remaining lift instructions superseded. E2’s deferral and E6’s two release steps should remain as written.
```
