# Plan for review: the protocol record, the discovery level and the version switch (spec 033 T039, gating T008, T013, T043; T042, T045 and T067 with spec 048)

**Status: deferred out of 033 after round 2.** Written 2026-11-16 against `e5e12e4`. Round 1 ran on 2026-11-16 against
`217de553` and is on record at `reviews/protocol-record-review-round1.md`: NO-GO, with E1, E3 and E5 NO-GO, E2 and E6 GO
with changes, and E4 GO. This version answers it. Round 2 ran against `8b686585` and is on record at
`reviews/protocol-record-review-round2.md`: NO-GO, with E1 and E5 NO-GO, E2, E3, E4 and E6 GO, and new findings N1 and N2
(P1), N3 and N4 (P2) and N5 and N6 (P3). Nothing below is built. It reads `bridge_level` from `reviews/us2-gate.md` D10,
and the switch offers what that plan builds: read D1, D2, D5 and D10 there, as amended after their own first round.

## Deferred out of 033 (the coordinating session's decision, 2026-11-16)

**The version-2 switch and its protocol record are deferred out of 033**, with ACP 2 support (`reviews/us2-gate.md`).

- **Reason.** The switch exists to ask an agent for ACP 2, and the record to say what it negotiated. ACP 2 is a draft
  (the spec's own Context, from the 2026-11-04 migration page), and no agent Tervin can run speaks it: Muse Code 1.4.20
  speaks ACP 1 (spec 003 R4). The spec's own input says nothing is claimed until observed against a real peer, and
  `CLAUDE.md`'s testing standard says to test against the real thing. Two review rounds have each found P1s in surfaces
  that would be built against a document, not a peer; here, round 2's N1 and N2 on the consent token and the save.
- **Unblocks when** ACP 2 is published as stable and an installable agent speaks it. The coordinating session then
  re-plans from round 2's findings, which stay on record as the starting point. The decisions below are the plan round 2
  reviewed, unchanged by this deferral. Nothing from this plan is built in 033: E3's `settings_set` refusal and Claude
  Code's record go with it, because what reads a record is the deferred row, and E4 has no field to validate without
  T003, which is deferred with US2.

## Rulings after round 1

The coordinating session holds this spec's architecture decisions and made these after round 1. The decisions below
carry them out.

- **Converge by narrowing.** Where a finding can be met either by more mechanism or by taking a feature out of 033, take
  it out, unless that leaves a user story with nothing, and record it under Deferred with the finding as its reason.
  Nothing 033 keeps may claim more than the review accepts as evidence; what the plan cannot observe stays `Partial`
  with a note, never `Supported`.
- **E1**: answers are kept per negotiated version, and version 1 evidence never stands for version 2.
- **E3**: values written before the prefix refusal existed can never become capability evidence. A record carries its
  writer, or is discarded on read when it cannot.
- **E5**: the host enforces consent before saving a transition to version 2. `agents_save_profiles` refuses it without
  the confirmation token. That is an IPC change, and it is in the round 2 brief.

## What exists

- `ProtocolSeen` (`crates/agent-runtime/src/runtime.rs:457-465`): `family` (`acp` or `mcp`, `:444-449`), `requested`,
  `negotiated`, `first_answer_at`, `last_session_at`. No `agent_version` or `fingerprint`: specs 003 and 027 merged
  without adding them.
- The ACP adapter sets it at the handshake (`crates/agent-runtime/src/acp/mod.rs:509-515`) and sets `first_answer_at`
  once, when an answer reached the agent's pipe (`:1730-1736`): a delivery, not a confirmation (round 1 finding 2).
  Codex and the local adapter set `protocol: None` (`codex/runtime.rs:941`, `codex/app_server.rs:1466`,
  `local/mod.rs:1106`); Muse sets nothing.
- One record is written today: `tervin mcp`, a process an MCP client starts, keeps `protocol.seen.tervin-mcp` in the
  workspace store's `kv` (`crates/tervin-app/src/mcp_server.rs:91`, `:108-132`), keeping the client's string only when it
  is shaped `YYYY-MM-DD`. The store is one file per user, `tervin_core::paths::workspace_db()` (`state.rs:1153`,
  `mcp_server.rs:555`).
- `settings_set` (`crates/tervin-app/src/commands.rs:7626-7633`) writes any `kv` key the window names; `settings_get`
  (`:7620`) reads any. Round 1 found no caller of either that reads or writes `protocol.seen.*`.
- `agents_save_profiles` (`commands.rs:3834-3852`) saves the profiles it is sent, whole, through
  `ProfileConfig::replacing_profiles` (`profile.rs:497`).
- `agents_discovery` (`commands.rs:3458-3481`) returns each adapter's `Discovery` as the adapter declared it; Settings
  draws "Tervin gates" whenever `native_permission_bridge` is `supported` (`ui/src/surfaces/settings/agents.tsx:273-277`).
- `tauri-plugin-dialog` is a dependency already (`crates/tervin-app/Cargo.toml:48`, registered at `lib.rs:977`). The
  window uses it for file pickers (`ui/src/App.tsx:31` and three others); nothing on the host shows one of its dialogs
  yet.

## Decisions

**E1. The record (T008, T013). NO-GO in round 1; the coordinating session's ruling.** `tervin-app` keeps
`protocol.seen.<runtime_id>` in the workspace store's `kv` as a `ProtocolRecord`, a type of the app's own. `ProtocolSeen`
stays the live session's and is not stored as it is.

```text
writer   "acp_launch" | "tervin_mcp" | "claude_stream_json"     required (E3)
family   "acp" | "mcp" | "claude_stream_json"
latest   "<negotiated>"                                          the entry the newest session wrote
versions { "<negotiated>": {
             target                    { profile_id, binary }    the launch that was observed (round 1 finding 3)
             first_session_at, last_session_at
             first_answer_delivered_at?                          ProtocolSeen.first_answer_at, named for what it is
           } }
```

It is written once after a launch registers (`register_launched_thread`, `commands.rs:4971`, which `thread_start` at
`:4799` and the Task launch at `work.rs:4121` both call) and again when that session's `first_answer_at` first appears
in its metadata. One helper, `record_protocol_seen(store, runtime_id, &ProtocolSeen, target)`, merges with the stored
value. A session under version `v` touches only `versions[v]`: `last_session_at` and `target` take the newest session's,
`first_session_at` and `first_answer_delivered_at` keep the earliest and are never cleared, and `latest` becomes `v`.
Round 1 finding 5's sequence (a version 1 session answered, a version 2 session never asked, a version 1 session never
asked) then keeps the version 1 entry's answer throughout, and the version 2 entry beside it says no answer was recorded.

- Saving a profile writes nothing here. The requested version a row shows is the profile's (`agents_overview`), so a save
  changes that and never manufactures an observation (finding 5).
- Only `acp` entries keyed `"1"` or `"2"` are written or read; anything unparseable is absent.
- Version 1 evidence never stands for version 2: entries are per version, and nothing reads one version's entry for
  another. Nothing in 033 reads any entry as capability evidence (E2).
- `first_answer_delivered_at` records that Tervin's answer reached the agent's pipe and nothing stronger (finding 2). The
  name is the guard against a later build reading it as confirmation.
- Writers, one per family: the ACP launch path here (`acp_launch`); `tervin mcp`, whose writer (`mcp_server.rs:108-132`)
  adds `writer: "tervin_mcp"` and keeps its key, family and date rule; and Claude Code's `claude_stream_json`, written
  from `runtime_version` (`crates/agent-runtime/src/claude/normalize.rs:396`) when its Thread's turn ends, which adds that
  variant to `ProtocolFamily`. Muse and Codex write nothing (T046).
- What a row says, specified here because round 1 finding 6 found the spec's sentences claim more than the fields hold.
  The row itself is spec 048's (T044). No record: "No session has been recorded." An entry without
  `first_answer_delivered_at`: "No answered request has been recorded." An entry with one: "an answer first reached it
  <date>". Each entry is drawn as history, labelled with its version and its target ("<profile>, <binary>"), and never
  as a level for any target.

**E2. The discovery level (T041, T043). GO with changes in round 1; deferred after it.** No lift in 033.
`agents_discovery` returns each adapter's discovery as the adapter declares it, which for ACP is `bridge_level(None)`'s
`Partial`, naming no version (`reviews/us2-gate.md` D10). Round 1 found three things a lift would need and the plan did
not have: provenance (finding 1: a `kv` value is evidence only if its writer is known, and E3's ruling makes no `kv`
record evidence), identity (finding 3: a runtime id does not name the install a discovery probes, `commands.rs:4924`
against `acp/mod.rs:646`), and strength (finding 2: the stored time is a delivery). With D10 a version 2 session never
reaches `Supported`, so a lift could only ever carry a version 1 handshake, and that needs storage no earlier build could
have written. Deferred 1. `AgentsDiscovery.protocol_seen`, which the row and the lift were to read, waits for the row
(spec 048), because nothing in 033 reads it.

The consequence is stated rather than left to be found: in 033 no ACP agent's Settings row draws "Tervin gates". SC-004
holds without any record being read, and spec Decisions 2's drop to `Partial` lasts for 033 rather than "until a session
on this machine answered a request".

**E3. Who may write a record (T039's question). NO-GO in round 1; the coordinating session's ruling.**

- `settings_set` refuses any key that starts `protocol.seen.`: "protocol.seen.* records what Tervin observed. Only
  Tervin's launch path and `tervin mcp` write it; Settings cannot." `settings_get` keeps reading. Round 1 found no caller
  this stops.
- A record carries `writer`, one of the three in E1. A value without it, or with any other, does not parse and is read as
  absent. That discards every value written before this build: today's `tervin mcp` record, which its next request
  rewrites, and any value a window wrote through `settings_set` before the refusal.
- What this does not settle, and why 033 does not depend on it. Before the refusal, window code could have written a
  value that already carried a `writer` field, and nothing tells such a value from one Tervin wrote; round 1 found no
  Tervin window code that ever wrote one. So no `kv` record is capability evidence, in 033 or after it: a later lift needs
  host-owned storage with typed writers that no earlier build could have written (round 1 finding 1's dedicated table),
  and its own review. In 033 a record is history that a row draws as history. An owner's own edit of the SQLite file is
  outside the host's boundary (round 1).

**E4. The requested version on save (T043). GO.** `agents_save_profiles` validates the whole incoming list before
writing anything: a profile whose `acp_protocol` is not absent, 1 or 2 refuses the save, naming the profile. A hand edit
of `agents.toml` that names another number is refused at launch (`reviews/us2-gate.md` D1), since the file is read
without passing through this command. This validates versions, not consent; E5 is consent.

**E5. Consent to version 2 (US3.3; the control is T044, spec 048). NO-GO in round 1; the coordinating session's
ruling.** The host enforces it.

*The save.* `agents_save_profiles` compares the incoming profiles with the host's configuration by `id`. A transition to
2 is an incoming `acp_protocol: 2` on a profile whose current value is anything else. A save holding one is refused
whole, with nothing written, unless it carries a confirmation token for exactly that transition: "Asking <name> for ACP 2
needs your confirmation in Tervin's own dialog. Nothing was saved." A profile that already asks for 2 and comes back
unchanged needs no token, so an unrelated save keeps it without asking again. Narrowed: one transition per save, and no
profile is created at 2: a new id carrying 2 is refused with "Add <name> first, then ask it for ACP 2." Asking for 1, from
2, needs no token, because it narrows what the agent does on its own.

*The token.* Only a new host command, `agents_confirm_acp2(id)`, issues one. It reads that profile from the host's own
configuration, shows a native dialog that the host draws through `tauri-plugin-dialog`, and returns a token only when
the person presses the dialog's confirm button; Cancel returns an error and no token. Window code can call the command;
it cannot press the dialog, and it cannot make a token. A token is random (two `uuid::Uuid::new_v4()`, as research R9's
key), single use, held in `AppState` memory only, and never written to disk, a log or an error. It is bound to the
profile id, to the launch target the dialog described (`runtime_id`, `binary`, `args`) and to the configuration's
generation when it was issued. On the press the host reads the profile again and issues nothing if it changed while the
dialog was open; a save or reload of the configuration after issue voids every outstanding token. `agents_save_profiles`
gains `acp2_confirmation: Option<String>` and consumes a matching token when, and only when, the save succeeds.

*The dialog's words* (round 1 finding 7, conditional on what the next launch negotiates): "At the next launch Tervin asks
<name> for ACP 2. If it answers 2, it runs its own commands and writes its own files; Tervin Rules answer what it asks and
cannot confirm that a refusal holds; path confinement and the credential-file refusal no longer apply to it; and what it
reports doing without an answer is drawn as observed. If it answers anything else, the launch is refused and nothing
runs. A running Thread keeps the version it negotiated." D2's narrowing in `reviews/us2-gate.md` is what makes the second
sentence the whole of the fallback.

*When.* The issuer and the token parameter ship with the control that calls them, T044 (spec 048), and only once the
version 2 path (T034) works (E6's change); that is T067. Before the control exists the issuer has no press to carry, so
in 033 no token can exist and `agents_save_profiles` refuses every transition to 2: "Asking <name> for ACP 2 is done in
agents.toml until Settings has the control. Nothing was saved." In 033 the one way to 2 is the owner's own edit of
`agents.toml`, which D1 reads at launch. That file is the owner's, a hand edit is the owner's own act, and
`docs/AGENTS.md` says what asking for 2 changes (D11).

**E6. The `-32022` sentence (T042, T045). GO with changes in round 1; the change taken.** Today's refusal
(`acp/mod.rs:478-483`) says "this version of Tervin does not speak it", which stays true until the version 2 path exists.
The commit that ships that path (T034) rewrites it around the two versions: "<name> speaks only ACP <supported>; Tervin
asked for <requested>. Nothing was retried with another version." When 2 is among `supported` and 1 was requested, it adds
"To run it under ACP 2, set `acp_protocol = 2` for <name> in agents.toml. Under ACP 2 the agent runs its own commands and
writes its own files, and Tervin Rules answer only what it asks." "Settings › Agents › <name> can switch it" replaces the
`agents.toml` clause only in the commit that ships T044's control with T067's issuer; T042 asserts it there, and T040
asserts that the row it names holds the control.

## What is not observed

- No ACP session has written a record; nothing writes one yet.
- Whether a person reads the dialog's list before pressing it.
- A dialog drawn from the host: `tauri-plugin-dialog` is registered, and only the window has used it so far. Whether its
  message dialog is modal over the Settings window on macOS is observed when T067 is built.

## Deferred

Each is taken out of 033 under the narrowing ruling, with the round 1 finding that is its reason.

1. **Raising an ACP discovery from a stored record** (E2; T041; T043's lift; US3.1's "until the record below exists";
   spec Decisions 2's "until a session on this machine answered a request"). Round 1 findings 1 (provenance), 2
   (strength) and 3 (identity), and the E3 ruling, under which no `kv` record can become capability evidence.
2. **`AgentsDiscovery.protocol_seen`** (T043's IPC field, and its `api.ts` mirror). It existed for Deferred 1's lift and
   for the row; with the lift gone nothing in 033 reads it, so it lands with the row in spec 048.
3. **The token's issuer, `agents_confirm_acp2`, and the save's token parameter** (T067). Round 1 finding 4 and E6's
   change: a consent path ships with the control a person presses and with the version 2 path it switches to. In 033
   the save refuses every transition to 2.

Where `spec.md` says otherwise (US3.1's overlay that lifts on a record; US3.2's "No session has run" and "it has not asked
Tervin anything yet"; US3.3's confirmation drawn by the window), this plan is what round 2 reviews, and `spec.md` is
amended to match once it reaches GO.
