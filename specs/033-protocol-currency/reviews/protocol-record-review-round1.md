# Spec 033 design review: protocol-record, round 1

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-033-review-brief-protocol-record.txt` (codex-cli 0.169.0; 84,909 tokens) against 217de553 on wave-3-protocol-currency-2. The final answer is recorded below unedited.

```

**NO-GO for starting code.** The plan needs changes to evidence storage, version history, the lift’s inputs, and host enforcement of the switch. Review was read-only and offline; no files changed.

- **E1 — NO-GO:** One replaceable `ProtocolSeen` does not retain answers per version. Its current delivery timestamp also does not establish D10’s stronger v2 evidence.
- **E2 — GO with changes:** The calculation is sound for valid evidence belonging to the target being described. The plan does not yet establish that identity or evidence strength.
- **E3 — NO-GO:** The prefix refusal closes today’s generic IPC writer, but leaves previously writable values eligible to become capability evidence.
- **E4 — GO:** Validate the entire incoming profile list before saving; D1’s launch validation covers hand-edited configuration. This validates versions, not consent.
- **E5 — NO-GO:** A window confirmation does not constrain `agents_save_profiles`. The host must enforce consent before saving a transition to 2.
- **E6 — GO with changes:** Waiting for the control is correct. Also require the working v2 path, and replace the existing “does not speak it” sentence when that becomes false.

1. **P1 — E1/E3: an old settings value can become gate evidence.**

   Concrete input to today’s [`settings_set`]( /Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:7626), before upgrading to the proposed reader:

   ```text
   key: protocol.seen.gemini-acp
   value: {"family":"acp","requested":"1","negotiated":"1","first_answer_at":"2026-11-16T10:01:00Z","last_session_at":"2026-11-16T10:00:00Z"}
   ```

   The command stores it through [`kv_set`](/Users/quintinbotes/Projects/tervin-protocol/crates/block-engine/src/store.rs:2501). After upgrade, E2 accepts its shape, computes `Supported`, and the existing [Settings condition](/Users/quintinbotes/Projects/tervin-protocol/ui/src/surfaces/settings/agents.tsx:273) draws **“Tervin gates.”** No handshake occurred.

   E3 blocks this invocation in the new build; it does not establish the provenance of existing rows. Put capability evidence in host-owned storage with typed writers and no generic settings mutation path. Do not import legacy `protocol.seen.*` values as proof. Specify an evidence-format version and conservative handling of unknown or weaker formats.

   A prefix check is sufficient to block this particular command today, but a dedicated evidence table makes the intended boundary explicit. It does not prevent the owner from editing SQLite directly; that remains outside the host’s integrity boundary.

2. **P1 — E1/E2: `first_answer_at` can raise discovery beyond D10’s session level.**

   Concrete sequence: a profile negotiates ACP 2, asks permission for id `42`, receives Tervin’s denial successfully, then reports that same call `in_progress`.

   Today, successful pipe delivery sets `first_answer_at` at [`acp/mod.rs:1732`](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:1732). E1 persists that metadata and E2 treats the timestamp as sufficient for `Supported`. D10’s revised rule would keep this session `Partial`: the update disagrees with the denial.

   The persisted proof must use exactly D10’s evidence predicate. Either change when this field is set or preserve “answer delivered” separately from “gate demonstrated.” An old delivery-only record must not silently acquire the stronger meaning in a later build.

   With valid, equivalent evidence, E2 does not exceed D10: both admitted candidates, `(1, true)` and `(2, true)`, yield `Supported`. Nor can either candidate lower an adapter’s declared level. Preserve the actual declaration unless an explicitly allowed promotion applies; do not first overwrite it with the ACP default.

3. **P1 — E2: the record’s family identifies a protocol, not the current executable or profile.**

   Concrete profiles:

   ```text
   tested: runtime_id=gemini-acp, binary=/opt/tested-agent, acp_protocol=2
   other:  runtime_id=gemini-acp, binary=/opt/other-agent,  acp_protocol=2
   ```

   Keep `other` running after a v2 handshake with no answered request. Then launch `tested` and demonstrate its gate. E1 stores the latter’s evidence under the shared runtime id; E2 promotes that runtime’s discovery although `other` remains `Partial`.

   This distinction already exists in the code: [`commands.rs:4924`](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:4924) explicitly permits two profiles to drive one adapter against different installs, whereas [ACP discovery](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:646) probes the adapter specification’s binary.

   Reading `family` is sound for selecting the protocol interpretation; inferring it from an id suffix would be worse. But neither family nor runtime id establishes that the observation belongs to the profile or installation being claimed. Bind promotion to the observed launch target and negotiated version, or present runtime-wide history explicitly as history without awarding other targets its gate.

4. **P1 — E5: the person’s confirmation is bypassable through the authorized save command.**

   Concrete input: window code sends the existing profile list to `agents_save_profiles`, changing one profile from `acp_protocol: 1` to `2`, without opening the confirmation.

   E4 accepts 2. [`commands.rs:3846`](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:3846) replaces the profiles, saves them, and installs the new configuration. Under D1, the next launch requests 2. The person never asked.

   The smallest host change needs **no new IPC**: compare incoming profiles with the host’s current configuration inside `agents_save_profiles`; require a host-controlled native confirmation before committing any effective transition to 2, including a newly added profile requesting 2. Bind confirmation to the exact change saved and revalidate if configuration changes while confirmation is open. Preserve existing 2 values during unrelated saves without prompting again.

   A caller-supplied `confirmed: true` would retain the same bypass.

5. **P2 — E1’s “kept per negotiated version” sentence is false for its merge algorithm.**

   Concrete sequence, assuming the row text specified in US3.2:

   | Step | Stored observation and Settings result |
   |---|---|
   | v1 session answers a request at A | Observed v1; “first request answered A”; `Supported`, chip shown |
   | Save request 2 | Same historical v1 record and chip; no new observation |
   | v2 session starts and never asks | Replaces v1: Observed v2; “it has not asked…”; `Partial`, no chip |
   | Save request 1 | Same historical v2 record; `Partial`, no chip |
   | v1 session starts and never asks | Replaces v2: Observed v1; “it has not asked…”; `Partial`, no chip |

   At the last step, the earlier v1 answer A has disappeared. E2 requires an answer timestamp, so discovery stays `Partial` even though D10 gives this v1 session `Supported`.

   Retain separate evidence per negotiated version, alongside the latest-session observation. Saving the switch alone should change the **requested version** display, not manufacture a new negotiated observation.

6. **P2 — the row’s absence sentences claim facts the stored fields cannot establish.**

   Two concrete inputs:

   - An owner upgrades after an older v1 session answered requests. There is no persisted ACP record because no writer exists today. US3.1’s **“No session has run”** is false. Say **“No session has been recorded.”**
   - A session negotiates successfully and asks permission, but the person has not answered yet. `first_answer_at` remains absent: requests are counted at [`acp/mod.rs:1627`](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:1627), while the timestamp appears only after delivery. US3.2’s **“it has not asked Tervin anything yet”** is false. Say **“No answered request has been recorded,”** or store an independently observed ask.

7. **P2 — E5/E6 need truthful release conditions and conditional wording.**

   Concrete input: `acp_protocol: 2`, with an agent answering 1, which D2 explicitly accepts. E5’s unconditional list says confinement and the credential-file refusal stop applying, but this session still uses the hosted v1 path. Phrase the consequences as **“If the next launch negotiates ACP 2…”** and explain the supported fallback.

   Before the v2 path exists, saving 2 cannot truthfully promise those operating changes. Ship or enable the effective switch only with that path.

   After the path exists, another concrete input—request 1 receiving `-32022` with `supported: [2]`—makes the existing refusal’s **“this version of Tervin does not speak it”** false at [`acp/mod.rs:479`](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:479). Rewrite the refusal around the requested and implemented versions rather than merely appending navigation.

   E6 correctly avoids naming the switch before T044. Keep that constraint and verify the named row actually contains it. Also narrow E5’s **“what it does unasked is drawn as observed”** to **what the agent reports doing unasked**; an unreported action produces no observation.

For the remaining input routes: **`tervin mcp` cannot produce an ACP promotion through its protocol input.** Its [writer](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/mcp_server.rs:119) fixes `family: mcp`, `first_answer_at: None`, and the key `protocol.seen.tervin-mcp`; a client-supplied date cannot change those. Modern requests can write that record without a handshake, but E2 must not lift it. I found no other command accepting an arbitrary protocol-record key/value. No existing caller reads or writes `protocol.seen.*` through `settings_get` or `settings_set`, so E3’s prefix refusal breaks no existing protocol-record caller.

A hand-written database row containing the JSON above **can** cause the lift. A record carried between builds **can** also do so unless its provenance and evidence semantics are explicitly accepted; successful JSON deserialization proves neither.

**Before code starts, change the plan to:** use host-owned, versioned evidence storage without trusting legacy settings rows; retain evidence per negotiated version; align persisted proof with D10; define which launch target a promotion covers; enforce ACP 2 consent in the host save path; and correct the absence, fallback, release-order, and refusal wording described above.
```
