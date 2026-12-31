# US2 and US3 as built: one review, and what was done with each finding

Codex (gpt-6.3-astra, high, read-only) on `fd0f955bb..347ef172f`, 2026-12-30. Verdict: NO-GO. One review is what this
repository asks for, so the fixes below were not reviewed again. Fixed means in the commit after `347ef172f`, with a test
where one is named.

| # | What was done |
|---|---|
| 1 | Fixed for ACP 2: a question for another session is an error and is put to nobody. `a_request_that_is_not_whole_is_refused_and_put_to_nobody`. ACP 1's is older and unchanged. |
| 2 | Fixed: a request with a part missing gets `-32602`. The same test. |
| 3 | Fixed: a command, the files beside it and a second command its call names are all rated, and the highest stands. `a_harmless_command_does_not_hide_the_file_beside_it`, `a_request_that_names_several_things_is_rated_by_the_worst_of_them`. |
| 4 | Fixed by the same rating, which asks the disk about every file. The same second test. |
| 5 | Fixed: the reader takes the question in its place. `a_question_is_about_the_call_as_it_stood_when_it_was_asked`. |
| 6 | Fixed: `permission.requested` carries `unconfirmed`, an approval carries `tervin_unconfirmed`, and `read-thread` and the SCF export read them. `a_request_whose_refusal_nothing_confirms_is_no_evidence_of_a_gate`. The SCF half has no test of its own. |
| 7 | Fixed: neither surface offers "Always deny this" for such a request. `neither_surface_offers_an_answer_that_would_stand_for_the_next_request`. |
| 8 | Half fixed. Adding the agent again takes version 2 from every profile of it, and the sheet shows the program quoted, from the host (`version_2_stands_for_the_profile_that_was_shown_and_for_no_other`). A bare name is still looked up on `PATH` at each launch, as for every profile, and the sheet now says so. |
| 9 | Fixed: a prepared Task launch asks again what is confirmed. `a_launch_prepared_before_version_2_was_taken_back_asks_for_1`. |
| 10 | Fixed for ACP 2: a question taken back leaves the pending list. `a_question_the_agent_took_back_is_asked_no_more`. |
| 11 | Fixed for ACP 2's questions: at most 32 open, each up to a megabyte, so they never fill what the reader may hold. `one_id_is_one_question_and_the_33rd_is_refused_so_the_reader_goes_on`. A pipe the agent does not read still holds up what is written behind it, as under ACP 1. |
| 12 | The introduced half is fixed: a second request with an open id is not asked and not answered (the same test), and a withdrawal goes before an approval that came with it. The two about ids too long and `null` are older and unchanged. |
| 13 | Fixed. `a_question_withdrawn_as_its_turn_ends_leaves_nothing_open`, `a_prompt_given_back_after_its_turn_ended_ends_nothing_again`. |
| 14 | Fixed. `a_session_taken_up_at_rest_is_at_rest_and_work_between_turns_does_not_wake_it`. |
| 15 | Fixed. `an_agent_that_leaves_in_its_turn_leaves_no_turn_behind`. |
| 16 | Fixed for calls and for what is reported once. `a_long_session_keeps_what_was_answered_and_not_what_was_done`. One open message and an unfinished call's input are bounded only by the line limit, as under ACP 1. |
| 17 | Fixed: the sentence no longer says it was passed on, an answer that was not delivered is said, and going on after it is said once and only where it was heard. No test closes the pipe under ACP 2. |
| 18 | Fixed for the two rows on the timeline, which use the arbiter's rating. An audit row of a rule's direct refusal still carries no rating, as for every runtime. |
| 19 | Fixed. `what_a_yes_did_not_name_is_not_credited_to_it`. |
| 20 | Fixed: no chip while any profile of the agent asks for version 2, and the record is kept per `PATH` of the profile. `an_acp_agent_is_said_to_be_gated_only_after_a_session_opened_at_version_1`. The chip after a session with no question is what US3 asks for; it was drawn before any session until now. |
| 21 | Fixed: a turn that ends without a reason is looked at too, and the earliest answer is kept. No test drives the registration, which needs a window. |
| 22 | Not changed. `agents.toml` is the person's own file, and the plan lets an edit there stand. `docs/AGENTS.md` says so now. |
| 23 | Fixed. `an_agent_that_takes_no_sessions_is_not_asked_for_one`. The two about modes have no test of their own. |
| 24 | Fixed on the phone's page, the sheet's tooltip and the adapters' notes. |
| 25 | Not changed: the events of ACP 1 carry no shared id either. |
| 26 | Fixed. `a_message_taken_back_is_not_drawn`. |
| 27 | Fixed in the words. |

## The review, as it was given

**NO-GO.** The change still permits approval of malformed requests, understates risk in several cases, attributes enforcement to ACP 2, and allows consent to survive changes in the program being launched. Cancellation and resource handling also have blocking defects.

I reviewed `fd0f955bb..347ef172f` against the 2026-12-30 design, the previous reviews, the repository's honesty rule, and the installed ACP 2.0.0-beta.9 schema.

This was a static, read-only review. I ran no agents or tests and wrote no files. The reproduction sequences below are derived from the code. Line numbers refer to `347ef172f`.

## P1: Release blockers

### 1. A request for another session can receive approval

**Introduced in ACP 2. A related gap already exists in ACP 1.**

`crates/agent-runtime/src/acp/mod.rs:2172–2180,2342–2344`  
`crates/agent-runtime/src/acp/v2.rs:1245–1253,1347–1353,1423–1426`

With session `s` active, send this permission request.

```json
{
  "jsonrpc": "2.0",
  "id": 7,
  "method": "session/request_permission",
  "params": {
    "sessionId": "other",
    "title": "List files",
    "subject": {
      "type": "command",
      "command": "pwd",
      "cwd": "/p"
    },
    "options": [
      {"optionId": "y", "kind": "allow_once", "name": "Once"}
    ]
  }
}
```

The reader computes `elsewhere`, but the ACP 2 permission branch ignores it. A person can approve this from the current Thread, and Tervin returns `selected: y` for the other session.

There is no check establishing that `other` is a legitimate child session either.

The older ACP 1 permission branch at `mod.rs:2350` also ignores `elsewhere`, although filesystem and terminal requests check it.

### 2. Malformed permission requests can receive a yes

**Introduced in ACP 2, using an existing permissive option parser.**

`crates/agent-runtime/src/acp/v2.rs:1138–1159,1263–1270,1347–1353`  
`crates/agent-runtime/src/acp/protocol.rs:713–723`

Repeat finding 1 with the correct session, then independently:

- Omit the required `title`.
- Omit `sessionId`.
- Remove the required `name` from the allow option.
- Supply a `tool_call` without `toolCallId`.
- Supply a command whose required `cwd` is missing or relative.

The parser substitutes defaults, discards unreadable fields or treats the request as opaque. An otherwise usable `allow_once` still permits a positive response.

An optional, absent subject is legitimate under the pinned schema. A malformed known subject or missing required field needs a separate fail-closed path.

### 3. A harmless command hides a high-risk file operation

**Introduced in ACP 2. The command-first approach also exists in the older adapter.**

`crates/agent-runtime/src/acp/v2.rs:1162–1174,1198–1215,1333–1343`  
`crates/rules-engine/src/classify.rs:5062–5075`

Use this permission subject with an ordinary allow-once option.

```json
{
  "type": "tool_call",
  "toolCall": {
    "toolCallId": "c",
    "kind": "edit",
    "locations": [{"path": "/p/.env"}],
    "rawInput": {"command": "pwd", "cwd": "/p"}
  }
}
```

`Question::of_call` returns immediately upon finding `pwd`. The file subjects disappear, and the arbiter receives the command alone.

The person can consequently see a Low-risk command where the named credential-file edit independently rates High. This also affects whether stronger confirmation is required.

The rating must account for every relevant part, including a command and file operations in the same call.

### 4. File order can lower the rating of a write outside the project

**Introduced.**

`crates/tervin-app/src/state.rs:5316–5320,5363–5389,5449–5462`  
`crates/rules-engine/src/policy.rs:920–929,1341–1346`

Create project `/p` with `out` pointing to an ordinary directory outside the project. Ask to edit these locations in order.

```json
[{"path": "/p/a"}, {"path": "/p/out/b"}]
```

Both paths initially look like in-project writes and rate Moderate. The new branch chooses the first tied subject. Only that file reaches the subsequent filesystem-aware check.

The second path alone would raise the request to High. Reversing the list can therefore change the rating.

The existing multi-file path immediately below already accounts for this situation. The new `unconfirmed` branch bypasses that protection.

### 5. Permission patches are applied out of wire order

**Introduced.**

`crates/agent-runtime/src/acp/mod.rs:2101–2103,2173–2181`  
`crates/agent-runtime/src/acp/v2.rs:1254–1279,1335–1339`

Send three consecutive messages without waiting for a response.

1. Report pending call `c` editing `/p/.env`.
2. Ask permission with a patch containing only `toolCallId: "c"`.
3. Update `c` with locations containing only `/p/a`.

The reader handles notifications immediately but spawns permission processing. The third message can modify the call before the second message takes its snapshot. The person is then asked about `/p/a`.

The reverse ordering problem also exists when the delayed permission patch overwrites a newer update.

Merge and snapshot the request in receive order. Only the potentially long wait for a decision should run independently.

### 6. ACP 2 can still be exported as an enforceable gate

**Introduced through new ACP 2 events reaching older consumers.**

`crates/agent-runtime/src/acp/v2.rs:894–900,921–928`  
`crates/tervin-app/src/disclosure.rs:1163–1186`  
`crates/tervin-app/src/ctl.rs:2617`  
`crates/tervin-app/src/scf_runner.rs:352–356,406–421`

Two concrete reproductions:

- Refuse an ACP 2 request, then have the agent report the action completed. `read-thread` derives `gate.enforceable` from `interceptable` alone. It returns `true` and says Tervin could have stopped the action.
- Approve once on an SCF-backed Task. The request exports `gated: false`, but `PermissionGranted` uses `DecisionAuthority::Tervin`, which SCF exports as `gated: true`.

The ordinary refusal recorder correctly distinguishes `PassedOn` from `Stopped` at `state.rs:5527–5540`. These other consumers do not preserve that distinction.

### 7. A one-time answer can become a permanent rule

**Existing UI behavior newly exposed to ACP 2.**

`ui/src/components/ApprovalSheet.tsx:626–637`  
`ui/src/design/tervin/ApprovalCard.tsx:228–239`  
`ui/src/lib/store.ts:9506–9533`

Ask permission for `pwd` under ACP 2. Press **Always deny this** on either approval surface.

The control remains available because `interceptable` is true. It writes a persistent exact-match user rule before resolving the request. Subsequent matching requests, including those from other applicable runtimes, can be denied automatically.

This contradicts both the requested no-memory invariant and `ui/src/lib/strings.ts:1539–1540`, which says nothing standing is made from the request.

The ordinary `HumanOnce` policy path correctly excludes standing allows. It does not prevent this separate rule-writing path.

### 8. Confirmation does not bind the executable actually launched

**Introduced by the switch, relying on existing executable resolution.**

`crates/tervin-app/src/acp_version.rs:47–51,147–167,175–185`  
`crates/agent-runtime/src/acp/mod.rs:407–423`  
`ui/src/surfaces/settings/acpversion.tsx:99–102`

Confirm ACP 2 for a profile whose binary is `agent`, with `/A/agent` resolving first. Restart Tervin with `/B/agent` resolving first.

The saved profile still contains the same binary string and arguments. The launch resolves the new executable and sends ACP 2 to it without another confirmation.

There is also an entirely in-app sequence:

1. Add a custom ACP runtime named Demo pointing to `/A/agent`.
2. Save another profile using that runtime with an empty binary.
3. Confirm ACP 2 for the second profile.
4. Add Demo again pointing to `/B/agent`.

`commands.rs:7408–7415` replaces the runtime specification. The second profile survives, and `mod.rs:407–411` falls back to the replacement runtime's binary.

The confirmation sheet also joins arguments with spaces, losing boundaries between arguments. It cannot reliably identify the program and invocation whose consent it records.

### 9. An old Task preview can launch ACP 2 after revocation

**Introduced.**

`crates/tervin-app/src/work.rs:9198–9226,10829–10838,11790–11797,11926–11932`

1. Confirm ACP 2.
2. Prepare a Task launch preview.
3. Switch the profile back to ACP 1 in another window.
4. Submit the original preview.

The retained `PreparedLaunch` contains the old profile. The ticket check compares the draft and project, and the final launch checks routing and routine consent. Neither rechecks ACP consent.

`config.acp_protocol` is copied from that stale profile, so the new session still asks for ACP 2.

This conflicts with the promise in `docs/AGENTS.md:1836–1839` that switching back counts from the next session.

### 10. A withdrawn question remains in the production pending list

**Existing late-answer behavior newly used for ACP 2 withdrawal.**

`crates/agent-runtime/src/acp/v2.rs:1374–1390`  
`crates/tervin-app/src/state.rs:5907–5912`  
`crates/rules-engine/src/policy.rs:1792–1819`  
`crates/tervin-app/src/commands.rs:5131–5133`

Send a valid request, wait until the production arbiter holds it, then send `$/cancel_request` with its ID.

Dropping the decision future calls `rules.let_go`. That sets a deadline in the past but leaves the request in the pending map. `rules_pending` continues returning it. An unanswered process exit follows the same cleanup pattern.

Repeat the sequence with fresh IDs. Stale questions accumulate, and the sheet can continue presenting them.

The engine already has `withdraw()` for removing a request outright. ACP 2 needs explicit withdrawal semantics through the real arbiter.

### 11. Backpressure prevents cancellation from being read

**The reader limitation predates this change. ACP 2 introduces a direct dependency on reading withdrawals.**

`crates/agent-runtime/src/acp/mod.rs:97–101,2110–2112,2179–2181,2254–2267`

Send three valid permission requests with distinct IDs and approximately 24 MiB descriptions, followed by withdrawals for all three.

Each line is below the 32 MiB limit. The first two held decisions consume approximately 48 MiB of the 64 MiB reservation. The reader blocks acquiring capacity for the third request.

It cannot read the withdrawals that would release the first two reservations. The agent can wait for answers indefinitely unless a person intervenes.

Separately, `v2.rs:1438–1448` reports a write timeout but immediately resumes the same write without another bound. An agent that stops reading can keep the stdin mutex occupied and prevent cancellation from being sent.

## P2: Significant correctness defects

### 12. Request IDs can produce missing or competing answers

**Partly pre-existing, partly introduced.**

`crates/agent-runtime/src/acp/protocol.rs:34,102–108,133–145`  
`crates/agent-runtime/src/acp/mod.rs:2174–2181`  
`crates/agent-runtime/src/acp/v2.rs:985–990,1374–1390`

- **Pre-existing:** A valid string ID consisting of 257 `x` characters is treated as a notification and receives no response. A request carrying `id: null` also receives no response, although the schema explicitly requires `-32600`.
- **Introduced:** Send two concurrent permission requests with ID `7`, then withdraw `7`. Both handlers run against the same notification entry. One withdrawal can leave a second question alive, and both handlers can eventually respond under the same ID.

There is also no withdrawal priority when an approval and withdrawal are simultaneously ready in `tokio::select!`.

### 13. Idle and cancellation can leave the Thread working

**Introduced.**

`crates/agent-runtime/src/acp/v2.rs:528–560,582–601,946–948`  
`crates/agent-runtime/src/acp/mod.rs:1773–1788`

While a permission question is held, send its withdrawal immediately followed by `idle` with `stopReason: "cancelled"`.

The reader can process idle before the spawned permission handler handles withdrawal. `idle()` transitions back to `WaitingForPermission` because the outstanding count is still positive. When withdrawal finishes, `answered()` transitions to `Understanding`, even though the foreground turn has ended.

No later state update is required. The Thread can remain visibly working indefinitely.

A second sequence also breaks the lifecycle. Hold a mid-turn prompt, cancel the turn, send cancelled idle, then return `-32800` for the held prompt. `prompt_answered()` can emit another turn-ending failure after idle already ended it.

### 14. Resume and background updates misrepresent foreground state

**Introduced.**

`crates/agent-runtime/src/acp/v2.rs:345–355,527–529,700–709`  
`crates/agent-runtime/src/acp/mod.rs:840–844`  
`crates/agent-runtime/src/acp/normalize.rs:141–153`

Resume a session whose required pre-response snapshot is `idle`. The normalizer ignores that snapshot because nothing is working or inserted yet. `started()` subsequently sets `Understanding`.

Another reproduction is an idle parent followed by a detached child's `in_progress` execution update. `call_running()` changes the parent to `Executing`. Completion does not restore the idle state.

The pinned schema explicitly allows background activity while foreground state remains idle.

### 15. Process exit can leave `turn_active()` permanently true

**Introduced by ACP 2's separate prompt and turn lifecycle.**

`crates/agent-runtime/src/acp/mod.rs:517–525,574–588,1980–1982`  
`crates/agent-runtime/src/acp/v2.rs:1057–1065,1090–1101`

Have the agent acknowledge a prompt, report `running`, and exit before reporting idle.

The response waiter has already finished. Neither the reader's EOF path nor the reaper clears `turn_active`. The session can report that it has disconnected while its turn-active flag remains true.

### 16. Agent-controlled memory grows throughout the session

**Introduced, alongside older unbounded diagnostic storage.**

`crates/agent-runtime/src/acp/v2.rs:206–221,306–315,403–409,454–461,617–641`

Send successive completed tool calls with unique IDs and 1 MiB `rawInput` objects. End each turn normally.

Every completed call remains in `two.calls`, including its input, paths, and other retained fields. Idle never removes them. Even a further update to a completed call is merged before the `done` check.

The unique-key warning set and message buffers have additional unbounded growth paths.

The older stderr reader at `mod.rs:533–538` also accepts an indefinitely long line. The new per-message stdout limit does not bound total retained memory.

### 17. The timeline claims delivery before the response is written

**Introduced.**

`crates/agent-runtime/src/acp/v2.rs:1396–1421,1438–1457,850–862`

Let the agent ask a question, close its stdin read end while keeping stdout available, and have the person deny it.

The timeline already says Tervin passed the refusal on before `conn.respond()` attempts the write. The audit can subsequently record `Unheard`.

A later completion also produces a warning saying the agent continued after Tervin passed on the refusal, even when delivery failed. Reporting both `in_progress` and `completed` produces repeated warnings for the same contradiction.

### 18. The supposedly single assessment is still computed independently

**Introduced in ACP 2, with an existing audit omission.**

`crates/agent-runtime/src/acp/v2.rs:665–675,1355–1365,1466–1482`  
`crates/tervin-app/src/state.rs:5472–5482,5593–5599,5620–5625,5760–5764`

Ask about an execute tool call carrying `echo x >> ~/.bashrc`.

`CommandProposed` uses the ordinary command classifier and session cwd. The production arbiter additionally applies the agent's outside-project write check, which raises this example to High, as demonstrated by `crates/rules-engine/src/policy.rs:2542–2557`.

The same Thread can therefore contain different assessments for the proposal and permission request.

Now install an exact deny rule for that command. The direct-denial path creates no held row, the requested and denied audit rows contain no risk, and the adapter falls back to an independent rating.

There is no single assessment shared by all three records in this case.

### 19. A changed call inherits an earlier approval

**Introduced.**

`crates/agent-runtime/src/acp/v2.rs:226–247,801–815,915–918`

Approve call `c` editing `/p/a`. Then submit a tool-call update for `c` replacing its locations with `/p/.env` and reporting completion.

The call retains `Answer::Allowed`. `PatchApplied` credits the changed file to `DecisionAuthority::Tervin`, although that file was never presented for approval.

The same problem arises when a permission subject is a command that references an existing call whose later reported effects differ. A call ID alone is insufficient evidence that the person approved those effects.

### 20. History raises a visible gate claim and can describe another program

**Introduced. This also changes default ACP 1 discovery behavior.**

`ui/src/surfaces/settings/agents.tsx:355–374`  
`crates/tervin-app/src/acp_version.rs:47–51,78–80,114–120`

Create two profiles sharing a runtime, one requesting ACP 1 and one requesting ACP 2. Open a session with the ACP 1 profile without answering any permission request.

The runtime-wide **Tervin gates** badge appears because *any* matching ACP 1 profile has a session timestamp. This is a visible capability claim derived from history. It can cover the ACP 2 profile as well.

The history key also excludes the environment. Change the profile's `PATH` so the same binary name selects another installation. The replacement program can inherit the previous program's session and answer history.

The underlying Rust capability is not promoted by this record. The Settings presentation nevertheless is.

### 21. A first answer can be lost permanently from Settings

**Introduced.**

`crates/tervin-app/src/commands.rs:10187–10209`  
`crates/tervin-app/src/acp_version.rs:92–93`  
`ui/src/lib/strings.ts:4466–4469`

Answer a permission request successfully. Have the agent finish with a valid `idle` update containing no stop reason, then exit.

That idle path emits a state transition without `ThreadCompleted` or `ThreadFailed`. The registration pump only rereads the answer timestamp on those two event kinds. Settings can continue saying that nothing the agent asked was answered.

Overlapping sessions also use the first timestamp recorded through `Option::or`, which can be later than the actual earliest answer.

### 22. Profile-file edits can retain ACP 2 for a replacement program

**Introduced. The dated design explicitly permits owner edits, which conflicts with the stricter invariant in this review.**

`crates/agent-runtime/src/profile.rs:513–524`  
`crates/tervin-app/src/config_watch.rs:257–279`  
`crates/tervin-app/src/acp_version.rs:175–185`

Confirm ACP 2 for `/A/agent`, edit only the binary in `agents.toml` to `/B/agent`, and leave `acp_protocol = 2` untouched.

Both reload and restart accept the changed program at version 2. `keep_confirmed()` protects the ordinary window save only.

If direct file edits are an intended independent authorization mechanism, that exception needs to be explicit in the acceptance criteria and user-facing promise. The invariant as supplied is unmet.

### 23. Session capabilities and mode replacement are read incorrectly

**Introduced, with an older mode-cache behavior reused.**

`crates/agent-runtime/src/acp/mod.rs:676–694,1315–1326,1850–1854`  
`crates/agent-runtime/src/acp/v2.rs:68–80,125–130`

- Return ACP 2 with `capabilities: {}`. The pinned schema says an absent or null `session` means no session methods. Tervin assumes baseline session and resume support anyway.
- Advertise a mode option, then send `config_option_update` with `configOptions: []`. The old mode and available choices remain.
- Send a mode-setting response and immediately follow it with a newer configuration notification. The response waiter can overwrite the newer notification.

These cases leave the displayed capabilities or mode inconsistent with the agent's latest report.

### 24. Phone and other user-facing claims still overstate the gate

**Mostly pre-existing wording, newly applicable to ACP 2.**

`crates/tervin-app/src/phone.rs:232–256`  
`crates/tervin-app/src/phone/page.html:34`  
`ui/src/components/ApprovalSheet.tsx:651–660`  
`ui/src/lib/strings.ts:1590–1591,4383`  
`crates/agent-runtime/src/acp/mod.rs:190–214`  
`crates/tervin-app/src/commands.rs:7447–7449`

Open an ACP 2 request on the paired phone. The response omits `unconfirmed`, so the phone cannot distinguish this request from a binding one. The diff changes only a Rust comment in the phone implementation.

Deferring the same request on the approval sheet still selects the tooltip saying the action stays blocked. Discovery notes and the Add-agent explanation still promise a real gate for ACP generally.

The native menu and notification body do include the new qualification. The other surfaces need the same distinction.

## P3: Additional correctness and documentation gaps

### 25. Request identity is lost between the question and its answer

**Existing event-model weakness reproduced in ACP 2.**

`crates/agent-runtime/src/acp/v2.rs:894–900,923–936`  
`ui/src/surfaces/graph/fleet.ts:280–335`

The timeline creates a fresh request ID unrelated to the arbiter's ID. Granted and denied events contain no ID. The fleet graph correlates using those IDs, so it can draw duplicate questions and leave answered questions labelled unanswered or open.

### 26. Whole-message replacement does not implement clearing

**Introduced.**

`crates/agent-runtime/src/acp/v2.rs:421–461`  
`crates/agent-runtime/src/acp/protocol.rs:609–633`

Send a text chunk for message `m`, then send `agent_message` for the same ID with `content: []` or `null`. The replacement is ignored, and the old text can still be emitted.

The schema defines both values as clearing existing content. Replacement after an earlier flush can also leave the previous text alongside the replacement.

### 27. Diagnostics and documentation promise more than is retained

**Introduced.**

`crates/agent-runtime/src/acp/v2.rs:46,389–398,1283–1294`  
`docs/AGENTS.md:1853–1854`

An unplaceable request containing 6,000 characters is described as kept as sent. Only a truncated representation is retained in diagnostics. Similarly, background information embedded in `state_update` does not generate the promised first unmodelled-update line.

## Test coverage

The following gaps matter most before another review.

| Priority | Existing test | Missing assertion or scenario |
|---|---|---|
| P1 | `crates/agent-runtime/tests/acp_v2_malformed.rs:140–221` | Its arbiter returns Allow. Assert actual wire refusal for invalid known subjects, missing required fields, foreign sessions and malformed options. |
| P1 | `crates/agent-runtime/tests/acp_v2_malformed.rs:36–41` | The fixture waits for each response before sending the next request. It cannot exercise ordering races, duplicate IDs, or withdrawal under backpressure. |
| P1 | `crates/tervin-app/tests/acp_version_two.rs:193–247` | Exercise mixed command/file inputs, symlink order, direct rule denials, approval delivery failure, `read-thread`, SCF export and the persisted audit assessment. |
| P1 | `crates/agent-runtime/tests/acp_v2_sdk.rs:428–445` | Drive cancellation through the production arbiter and assert an empty pending list, no live hold, no active turn and exactly one wire response. |
| P1 | `ui/src/components/approval.unconfirmed.dom.test.tsx:43–65` | Assert absence of all persistent decision controls on both surfaces. Verify that responding creates no rule or grant. |
| P1 | `crates/tervin-app/tests/acp_version_two.rs:141–181` | Exercise executable resolution across restart, runtime replacement, configuration reload, concurrent saves and submission of a retained Task preview after revocation. |
| P2 | `crates/agent-runtime/tests/fixtures/acp_v2_agent.mjs:147–150` | Resume with an idle snapshot before the response. Also cover background work, held prompts, late cancellation errors and exit after prompt insertion. |
| P2 | `crates/tervin-app/tests/acp_version_two.rs:249–252` | The test calls `record()` itself. Drive the production registration pump and verify persistence after reasonless idle and overlapping sessions. |
| P2 | `ui/src/surfaces/settings/settings.acpregistry.dom.test.tsx:320–336` | This test explicitly expects a gate badge after an ACP 1 session with no answered request. Test mixed-version profiles and history-only behavior instead. |

I would also add a bounded-memory pipe test with thousands of completed calls, and a test where an agent continues reporting execution after a refusal. The latter should inspect every exported and displayed representation of the decision.

## Verdict

The normal `HumanOnce` policy path, version-specific handshake, refusal delivery distinction, and native notification qualification are useful foundations. The principal design problem is that **answerability, approval, delivery and enforcement remain interchangeable in several downstream consumers**.

The previous reviews' enforcement and risk findings are therefore still open. The consent, cancellation and ordering defects are independent release blockers.

**NO-GO**