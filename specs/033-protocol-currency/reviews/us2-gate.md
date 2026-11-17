# Plan for review: ACP 2 under Tervin's gate (spec 033 T016, gating T003, T017 to T028, T030 to T035, T037, T064, T065)

**Status: deferred out of 033 after round 2.** Written 2026-11-16 against `e5e12e4`, after specs 027, 003 and 029
merged. Round 1 ran on 2026-11-16 against `217de553` and is on record at `reviews/acp-v2-gate-review-round1.md`: NO-GO,
with D5, D6, D8 and D10 NO-GO, D4, D7, D9 and D11 GO with changes, and D1, D2, D3 and D12 GO. This version answers it.
Round 2 ran against `8b686585` and is on record at `reviews/acp-v2-gate-review-round2.md`: NO-GO, with D5, D6, D8 and D10
NO-GO and new findings N1 (P1) and N2 to N5 (P2). Nothing below is built for version 2. The ACP 2 field names are the
spec author's reading of the draft migration page on 2026-11-04 and have not been re-read; D12 makes that a step before
code.

## Deferred out of 033 (the coordinating session's decision, 2026-11-16)

**ACP 2 support is deferred out of 033**, with the version-2 switch and its record (`reviews/us3-switch.md`).

- **Reason.** ACP 2 is a draft (the spec's own Context, from the 2026-11-04 migration page), and no agent Tervin can run
  speaks it: Muse Code 1.4.20 speaks ACP 1 (spec 003 R4). The spec's own input says nothing is claimed until observed
  against a real peer, and `CLAUDE.md`'s testing standard says to test against the real thing. Two review rounds have
  each found P1s in surfaces that would be built against a document, not a peer.
- **Unblocks when** ACP 2 is published as stable and an installable agent speaks it. The coordinating session then
  re-plans from round 2's findings, which stay on record as the starting point. The decisions below are the plan round 2
  reviewed, unchanged by this deferral.

**What 033 builds from this plan: the version 1 fixes.** Both rounds accepted two changes to today's ACP 1 code as fixes,
and they are built for version 1 as the decisions below describe them (`tasks.md` T068, T069):

- *The option fallback* (D4's option bullet, D5's last paragraph). An option is selected only when its kind is exactly
  `allow_once` for an allowance or `reject_once` for a refusal. A missing or unknown kind, which `protocol.rs:460` read as
  `allow_once`, and both standing kinds are never selected. With no such option the reply is `cancelled`, recorded as the
  no-matching-option branch already recorded it: `permission.denied` whose reason states the decision and that no
  once-only option was offered, and a Warning note.
- *The unanswered record* (D6's second paragraph). `Unanswered` is no longer `permission.denied`: no decision event, and
  a Warning note naming what Tervin sent. The wire answer under 1 is unchanged: the reject option, or `cancelled` when
  none is offered. Two departures from D6 as written, each for the reviewer of the code:
  - The note does not end "so <agent> does not proceed". Round 2 (N3) found that clause promises nonexecution that
    nothing observes. The note says that nobody answered, that nothing was decided, and what Tervin sent.
  - D6 names one path, `handle_permission`. The hosted `fs/write_text_file` and `terminal/create` gates turned
    `Unanswered` into `permission.denied` the same way (`acp/mod.rs:1969-1978`, `:2076-2085`), and D6's rule ("no longer
    becomes `permission.denied`, under either version") is applied to them too. Their refusals to the agent are
    unchanged, and the note says what Tervin did not do: "Tervin wrote nothing", "Tervin started nothing".

## Rulings after round 1

The coordinating session holds this spec's architecture decisions and made these after round 1. The decisions below
carry them out.

- **Converge by narrowing.** Where a finding can be met either by more mechanism or by taking a feature out of 033, take
  it out, unless that leaves a user story with nothing, and record it under Deferred with the finding as its reason.
  Nothing 033 keeps may claim more than the review accepts as evidence; what the plan cannot observe stays `Partial`
  with a note, never `Supported`.
- The GO-with-changes decisions (D1, D4, D7, D9, D11) take the change as round 1 worded it.
- **D6**: every refusal under version 2 is sent as `cancelled`. A person's refusal, a rule's refusal and no answer stay
  distinct in Tervin's own records.
- **D5**: the option fallback, the timeline's rating, the lost request title and the decision-time directory are
  repaired as round 1 says. Where one cannot be repaired from what ACP 2 sends, the request goes to a person with that
  fact on the sheet.
- **D8**: the attribution is fixed in the existing normalizer, not only on a new event. No call is taken to have run
  because no request preceded it.
- **D10**: under version 2 the bridge stays `Partial`. It never becomes `Supported` from silence or from a status that
  happens to agree. Round 1 named no message that would establish it, so it is `Partial` with the reason.

## The argument this plan changes

Under ACP 1 Tervin hosts the agent's file and command work. A command the agent runs is spawned by Tervin after Tervin
Rules decide on it (`terminal/create`, `crates/agent-runtime/src/acp/mod.rs:2023`, decided at `:2071`), and a file it
writes is confined to the project after symlink resolution (`resolve_in_project`, `:1813`; `handle_write`, `:1934`). The
permission request (`handle_permission`, `:1626`) is one of two checks. `docs/AGENTS.md:858-870` makes that argument, and
`:872-877` refuses every version but 1 (US1, landed).

Under ACP 2 the client capabilities are gone: the agent runs its own commands and writes its own files, and approving a
request "authorizes the Agent to execute the command. It never asks the Client to execute it" (spec Context). The
permission request becomes the only check, and what the agent does without asking is outside it. This plan is what Tervin
does when a person asks a profile for 2. The default stays 1 (owner decision 1, 2026-11-07).

## Decisions

**D1. Where the requested version comes from (T003). GO in round 1; its change taken.**
`AgentProfile.acp_protocol: Option<u32>` (`crates/agent-runtime/src/profile.rs:93`,
`#[serde(default, skip_serializing_if = "Option::is_none")]`), copied to `LaunchConfig.acp_protocol` (`runtime.rs:255`;
`None` in `LaunchConfig::new`, `:323`) beside `extra_args` at `crates/tervin-app/src/commands.rs:4927` and
`crates/tervin-app/src/work.rs:3985`. `None` means 1. A Settings save keeps it, because `agents.tsx:88` and `:189` send
back the profile objects `agents_overview` returned; whether a save may change it is `reviews/us3-switch.md` E4 and E5.
The version check sits in `AcpRuntime::start` (`acp/mod.rs:274`), before `initialize` is dispatched (`:452`), which every
launch reaches: a Thread (`commands.rs:4927`), a Task (`work.rs:3985`) and a resume (`acp/mod.rs:705`). A hand edit of
`agents.toml`, a Settings save and a Task launch therefore meet one refusal; E4's check on save is in addition to it, not
instead. The refusal: "agents.toml asks <name> for ACP <n>; this build speaks 1 and 2. Nothing was started."

**D2. Which answer is accepted (FR-002, research R1). GO in round 1; narrowed after it.** Tervin requests
`acp_protocol.unwrap_or(1)` and accepts only that version. A lower answer to a request for 2 is refused, as US1.1 refuses
a higher one: "<name> answered ACP 1 to a request for 2. Tervin closed the connection: the request offered it no file or
terminal hosting, so version 1's argument would not hold. Set `acp_protocol = 1` for <name> in agents.toml to run it under
version 1." Round 1's GO on D3 came with "the initial capability offer necessarily follows the requested version", so a
session asked for 2 and answered 1 would run version 1 with no hosted file or terminal method on offer: the agent does
that work itself, and neither version 1's `Supported` nor version 2's sentences describe it. The protocol-record review's
finding 7 needed conditional switch wording and a fallback explanation for the same state. Refusing it removes the state
(Deferred 2). No answer, any other number and `-32022` are refused as today, naming the request, and nothing retries. The
accepted version is held on `Shared` as an `AtomicU32` beside `negotiated` (`acp/mod.rs:794`) and stored before
`negotiated` is published (`:507`), so the reader's guard (`:1542-1550`), unchanged, opens only onto a known version.
`ProtocolSeen` keeps `requested` and `negotiated` as two fields (`:509-515`).

**D3. What a version 2 session offers and serves (US2.1, research R2). GO.** `initialize` sends `clientCapabilities`
with neither `fs` nor `terminal` (a constructor beside `ClientCapabilities::default()`, `protocol.rs:192`).
`handle_request` (`acp/mod.rs:1605-1621`) answers every `fs/*` and `terminal/*` under 2 with `-32601` through its `other`
arm and never enters a host handler. With D2 the offer always matches the accepted version.

**D4. How each version's messages are read (FR-003, research R3). GO in round 1 with a change, taken.** Every reader of
the agent's messages is selected by the accepted version, and the two versions' readers share no fallback.

- `parse_permission_request(params, version)` (`protocol.rs:440-487`). Under 1, unchanged: `params.toolCall`, else
  `params` (`:441`). Under 2: `subject.type == "command"` gives the command, its `cwd` and its optional `toolCallId`;
  `subject.type == "tool_call"` gives `title`, `kind`, `rawInput` and `toolCallId` from `subject.toolCall`; anything
  else is unplaced, a legacy `params.toolCall` with no subject included. The request's own `title` and `description` are
  kept as sent. The version 1 reader is never consulted under 2. `PermissionRequest` (`:411`) gains `cwd:
  Option<String>`, `placed: bool`, `tool_call_id: Option<String>` and `description: Option<String>`.
- An option whose `kind` is missing or is none of `allow_once`, `allow_always`, `reject_once`, `reject_always` is kept
  with no kind and is never selected (D5). Today a missing kind is read as `allow_once` (`protocol.rs:460`), so an option
  an agent named "Always" with no kind would be picked for a once-only approval.
- Notifications (`acp/mod.rs:1538`): `state_update` and an upserting `tool_call_update` are read only under 2. Under 1 a
  `state_update` is `runtime.unclassified`, as an update this build does not model is today (`normalize.rs:406-412`), and
  changes no state.
- Prompt results (D7) and the `initialize` result (D9) are read by version too.

Round 1's isolation inputs, which T017 to T030 drive:

| Input | Session negotiated 2 | Session negotiated 1 (requested 1) |
| --- | --- | --- |
| `fs/write_text_file` or `terminal/create` | `-32601`; no host handler runs | served by version 1's handlers |
| no `subject`; legacy `params.toolCall` with `command: pwd` | unplaced (D5) | read as version 1 |
| `subject.command: pwd` and `toolCall.rawInput.command: rm -rf side` | the subject, `pwd` | the tool call, `rm -rf side` |
| prompt result `{messageId: "m"}` while running | insertion recorded; the turn goes on | version 1's prompt result |
| prompt RPC error while a turn runs | a failed insertion; the turn goes on | version 1's error branch |
| a second prompt while `turn_active` | sent | refused (`acp/mod.rs:1197`) |
| `state_update idle` | ends the turn | `runtime.unclassified`; no state change |
| an agent asked for 2 that answers 1 | refused before `session/new` (D2) | not reachable |

**D5. How a version 2 request is rated, and who answers it (US2.2, US2.3). NO-GO in round 1; repaired.**

*Who answers.* Under 2, `decide` (`acp/mod.rs:1106-1132`) passes `Answering::HumanOnce` (`risk.rs:142-155`): a deny rule
still refuses, and otherwise a person answers this one request, with no standing grant consulted or made from it. Round
1's trace (its table after finding 8) found that this, together with the typed rating below, keeps every version 2
request from being allowed without a person, and that neither does alone. Under 1 it stays `Policy` (`:1124`).

*What the arbiter is told.* `ArbiterRequest` (`runtime.rs:583-608`) gains three fields, which every other constructor
fills with nothing: `subject: Option<rules_engine::Subject<'a>>`, the typed subject below; `asked: Option<&'a str>`, the
request's `title` and `description` as the agent wrote them; and `notes: &'a [String]`, facts the adapter knows that no
rating can see. Its `cwd` is the request's own directory (below) rather than the session's (`acp/mod.rs:1115`).
`TervinArbiter::decide` (`crates/tervin-app/src/state.rs:2569-2795`) then:

- renders the action as the command line when there is one (`shell_command`, `:2584`, unchanged), and otherwise as
  `asked`, so the sheet, the audit rows' action and a refusal's ledger intent (`record_refusal`, `:2669`, `:2782`) carry
  the agent's words instead of `"<kind> <summary>"` (`:2586`), which rendered round 1's unplaced input as `other `. Under
  2 only, because only `HumanOnce` neither consults a grant keyed on the action nor makes one (`policy.rs:589-613`);
  under 1 grants are keyed on the rendering, and an agent's own title must not become a key. A deny rule matched against
  the agent's words can at worst miss, and a request a deny rule misses goes to a person;
- rates `subject` with `RulesEngine::evaluate_subject` (`policy.rs:545-556`) when the field is set, ahead of the Muse
  test on the runtime id (`state.rs:2594`), which stays for Muse;
- appends `notes` to the held request's risk reasons before the hold is posted (`:2686-2716`), so they are on the sheet
  (`ui/src/components/ApprovalSheet.tsx:433`) and in the held audit row's risk.

*The typed subject.* A `command` subject is a command line, rated `rules_engine::classify(command, cwd)` under the tool
name `execute`. A `tool_call` subject is rated from its kind through `Subject` (`crates/rules-engine/src/classify.rs:2556`):
`edit`, `delete` and `move` as `Subject::File` with a write access and the path `rawInput` names (`path`, `abs_path` or
`file_path`, as `normalize.rs:177-182` reads them), `fetch` as `Subject::Network`, anything else `Subject::Opaque {
kind }`. An unplaced request is `Subject::Opaque { kind: "unplaced" }`, which `classify_subject` rates High (round 1's
table), never `benign()`.

*The request's own directory.* A command subject's `cwd` when it is absolute. When it is missing or relative, which ACP
2 does not allow, the session's directory is used for the rating and a note says so: "<agent> named no absolute
directory for this command; it is rated as if it runs in <session cwd>, and it may run elsewhere." That cannot be
repaired from what was sent, so it goes on the sheet, and `HumanOnce` has already put the request in front of a person.

*Notes.* Every version 2 request carries "Under ACP 2 <agent> runs this itself. Tervin confines nothing it does, and this
answer is the only check." A command whose directory is outside the project adds "<agent> asks to run this in <cwd>,
outside <project>." A directory inside the project adds nothing: round 1 noted that absolute targets and symlinks still
reach elsewhere, so nothing is said that reads as confinement. A request with no `title` adds "<agent> sent no title for
this request." A request that offers no `allow_once` option adds "<agent> offered no once-only approval. Tervin never
sends a standing one, so an approval is sent as cancelled."

*The timeline's copy.* `handle_permission` (`acp/mod.rs:1626`) rates the same subject with the same function, `classify`
for a command at the same directory and `classify_subject` otherwise, and appends the same notes, in place of `benign()`
for a request with no command (`:1644`). The one input it does not share is the ground: the arbiter places paths against
the Thread's worktree, project and home (`state.rs:2614-2619`), and the adapter knows only its session's root, which it
passes as `project_root`. Whatever the adapter places inside, the arbiter does too, so the timeline can rate a path higher
than the sheet and never lower. For a Thread launched in its project the two agree; for a Task worktree a write to the
main checkout reads higher on the timeline. That is Muse's reviewed precedent (`muse/mod.rs:1053-1063`) with the root
added. For round 1's inputs:

| Version 2 request | Timeline and sheet | Answered by |
| --- | --- | --- |
| `command: pwd`, `cwd: /p` | Low, `classify("pwd", "/p")` | a person |
| `tool_call`, edit `/p/src/a.rs` | Moderate, a write inside the project | a person |
| `tool_call`, edit `/p/.env` | High, `credentials.access` (`classify.rs:2593`) | a person |
| unplaced, `title` and `description` only | High, `Subject::Opaque { kind: "unplaced" }`, the title and description verbatim | a person |

A deny rule that matches refuses any of them first (D6).

*Kept raw.* An unplaced request also emits `runtime.unclassified` whose `raw` points at the request's params, through a
`keep_raw` like Muse's (`muse/normalize.rs:88-100`). Today's ACP unclassified events carry only a `source_type`.

*The option fallback, under both versions.* `Allow` selects an `allow_once` option and nothing else; under 1, `Deny`
selects a `reject_once` option and nothing else. The second `find`, which falls back to a standing option
(`acp/mod.rs:1690`), is removed. With no matching once-only option the reply is `cancelled`, recorded as today's
no-matching-option branch records it (`:1706-1728`): `permission.denied` whose reason states the decision and that no
once-only option was offered. Round 1 finding 1's input (only `allow_always` and `reject_once`, a person approves once)
is then `cancelled`, never `all`; under 2 the note above has told the person before they answered.

**D6. What a refusal replies under version 2 (US2.4, research R4). NO-GO in round 1; the coordinating session's
ruling.** Under 2 every refusal is `{outcome: {outcome: "cancelled"}}`: a person's Stop (`HeldAnswer::Denied`,
`commands.rs:3023`, which `decide` returns as `Deny`, `state.rs:2749`), a deny rule (`state.rs:2654-2670`), nobody
answering (`Unanswered`, `:2750-2789`), and an approval with no once-only option to send (D5). No reject option is
selected under 2. That is what the draft says `cancelled` is for, a dismissal and a policy's refusal both (spec Context),
so US2.4 stands as written. Tervin's own records keep the three apart, as they do today: a person's refusal is an audit
row by `user` (`commands.rs:3009-3020`); a rule's is an audit row by `tervin` and a ledger refusal `EnforcedDeny`
(`state.rs:2654-2669`); no answer is an `unanswered` audit row and a ledger `EnforcedUnanswered` (`:2763-2788`).

On the timeline, `Unanswered` no longer becomes `permission.denied`, under either version (today it does, through
`decided(…, false, …)` from `acp/mod.rs:1681` to `normalize.rs:473-481`). It emits no decision event, as Codex emits none
(`codex/app_server.rs:1072-1087`), and a Warning note says "Nobody answered `<action>`; Tervin sent <cancelled | the
agent's reject option>, so <agent> does not proceed." Under 1 the wire answer is unchanged: the reject option, or
`cancelled` when D5 finds none. A person's refusal and a rule's both stay `permission.denied` with Tervin's authority
and their own reason, as for every adapter: `ArbiterDecision::Deny` carries only a reason, and splitting them on the
timeline is not 033's.

**D7. Turn state (US2.6, SC-002, research R7). GO in round 1 with a change, taken.** Under 2: `state_update running`
sets `turn_active` and a working state; `requires_action` sets `WaitingForPermission`; `idle {stopReason}` calls
`Normalizer::turn_ended` (`acp/normalize.rs:620`) and clears `turn_active`; `StopReason` gains `Error`, not a success
(`protocol.rs:491-527`). Every path that handles a `session/prompt` answer, its result and its error (the task at
`acp/mod.rs:1236-1261`), is selected by version: under 2 a result records the `messageId`, and an error is a failed
insertion, a Warning note that neither ends the turn nor clears `turn_active`, because another prompt's turn may still
be running. `send_input` (`:1187`) skips the mid-turn refusal (`:1197-1205`) under 2. A version 2 agent that never sends
`state_update` leaves the Thread working until it exits; `idle` is never inferred.

The `concurrent_turns` declaration (`:265`) is selected by version. A version 1 session keeps today's. A version 2
session's is `Partial`: "A prompt sent while <agent> works is sent. ACP 2 has the agent insert it into the running turn
or hold it for the next, in the order sent; Tervin has not observed which it did." Before a session (`static_capabilities`,
`discover`) it is `Partial` and names no version as the agent's: "Under ACP 1 a prompt sent while the agent works is
refused; under ACP 2 it is sent. Which applies is known once a session has negotiated."

**D8. What the agent reports doing (FR-004, research R8). NO-GO in round 1; rewritten.** Under 2 the normalizer keeps,
for the session's life, one entry per `toolCallId`: the phase the agent last reported (`pending`, `in_progress`,
`completed`, `failed`, `cancelled`) and Tervin's disposition (not asked; asked and open; allowed; refused, which is every
`cancelled` Tervin sent; unanswered). An entry is not removed when its call ends, so a denial's echo that arrives after
the call's record is gone still finds the denial. The entries are not bounded below the session: one is a few words per
call, and the session's timeline already holds a row for each call. A permission request is tied to an entry by the
`toolCallId` D4 reads; a request without one is tied to nothing, and nothing below claims anything about it.

- *Upsert.* A `tool_call_update` with an unknown id creates the call from the fields it carries, through the existing
  proposal branch (`normalize.rs:173-273`). A proposal is not evidence that anything ran.
- *Attribution, in the existing branches.* Under 2 every event drawn from the agent's reports of a call carries
  `risk.enforceable = false`, so `CommandProposed` (`:213`) no longer says Tervin can stop it; and `PatchApplied`
  (`:372`) carries `DecisionAuthority::Tervin` only when the call's entry holds Tervin's allow, and `ProviderNative`
  otherwise. Tervin did not run the command or write the file, and D10 says it cannot confirm the agent acted on its
  answer. Under 1 both lines are unchanged: there a command runs through Tervin's own terminal gate and a write through
  its own write gate.
- *Without an answer.* When the agent reports `in_progress`, `completed` or `failed` for a call whose entry holds no
  answer from Tervin (never asked, or asked and still open), the normalizer emits one `permission.granted` with
  `authority: ProviderNative`, `request_id: None` and the sub "<agent> reports <running | having run | trying> this
  without Tervin's answer. Under ACP 2 the agent runs its own commands." (D:1352's observed row). Not on `pending`, which
  is a proposal: round 1 finding 7's sequence (pending, then a request, a denial and `cancelled`) produces no such event.
  Once per call: later updates, partial ones included, add none.
- *The echo.* `cancelled` for a call Tervin refused or left unanswered (D6 sent `cancelled` for both) records the phase
  and emits nothing else.
- *A contradiction.* `in_progress` or `completed` for a call Tervin refused or left unanswered emits one
  `permission.granted` with `authority: ProviderNative` and the sub "<agent> reports running an action Tervin refused.
  The refusal stands; Tervin could not stop it.", and a Warning note in the same words. The original `permission.denied`
  stays, nothing is drawn as approved, and the session's bridge falls to `Unsupported` (D10). `failed` after a refusal is
  neither agreement nor a contradiction: round 1 showed `touch side; false` reporting `failed` after it ran, so it is the
  ordinary failed tool event and nothing more.
- *No id.* A `tool_call_update` with no `toolCallId` cannot be tied to anything: it is `runtime.unclassified` with the
  raw update kept (D5's `keep_raw`), and it creates no call.
- *Replay.* None under 2 in 033, because D9 withholds resume.

**D9. MCP servers and resume (edge cases). GO in round 1 with a change, taken; resume narrowed.** Everything read from
the `initialize` result is read by version; round 1 found that changing only the method leaves version 1's checks behind.
Under 2:

- `agentCapabilities.loadSession` and `prompt.image` (`acp/mod.rs:517-523`) are version 1's fields and are not read.
  Image prompts are read from where research R15 (D12) finds ACP 2 declares them; if it finds no such field,
  `image_input` is `Unsupported` for a version 2 session: "Tervin sends this agent text only under ACP 2; describe the
  image in words."
- MCP: `McpConfig::to_acp_v2` adds `type: "stdio"`. The servers are sent only when the result advertises stdio under
  `capabilities.session.mcp`; otherwise the Thread notes "<name> did not advertise stdio MCP; mcp.json's servers were not
  sent". The `mcp` capability's note names the version. `to_acp` (`crates/agent-runtime/src/mcp.rs:107`) is unchanged
  for 1.
- Resume is withheld. `load_session` is false whatever the result says, so `session_metadata().resume_id` is `None`
  (`:1338-1342`); `capabilities().resume` is `Unsupported`: "Tervin does not resume ACP 2 sessions yet. Start a new
  Thread."; and `start` with `load: Some(_)` under 2 refuses with `RuntimeError::Unsupported` before any session
  request (beside the check at `:556`). Under 1, `session/load` is unchanged (`:554-569`). `session/resume` with
  `replayFrom` is Deferred 3.

**D10. What the gate claims (FR-005, US2.5, research R5). NO-GO in round 1; the coordinating session's ruling.** One
pure function, `bridge_level(protocol: Option<u32>) -> CapabilityLevel`:

- `None`, before any session (`discover`, `acp/mod.rs:645`; `static_capabilities`, `:216`): `Partial`, naming no
  version, because these describe an adapter and a requested version belongs to a profile: "Whether this agent asks
  Tervin before acting, and which ACP version it speaks, are observed per session. Under ACP 1 Tervin runs its commands
  and writes its files; under ACP 2 the agent does, and Tervin answers only what it asks." The requested version goes in
  profile-specific copy, the US3 row (spec 048). This overturns the documented argument at `:209-215` (spec Decisions
  2), and `reviews/us3-switch.md` E2 defers the lift that would have raised it.
- `Some(1)`: `Supported`, on version 1's argument that Tervin runs the commands and writes the files the agent sends it
  (D11 narrows the wording).
- `Some(2)`: `Partial` for the whole session: "Tervin Rules answer every request this agent makes. Under ACP 2 the agent
  runs its own commands and writes its own files, and nothing it sends shows that it acted on Tervin's answer, so
  Tervin cannot confirm a refusal holds. What it reports doing without an answer is observed." Round 1 finding 3: silence,
  a status that matches the answer and an answer delivered to the pipe each fail to show that the answer controlled what
  ran, and round 1 named no message that would. So there is no `answered` input and no promotion (Deferred 1). R15 (D12)
  records whether the draft has gained such a message; a promotion from one would be a new decision with its own review.
- A contradiction (D8) sets the session's level to `Unsupported` for the rest of the session: "In this session <agent>
  reported running an action Tervin refused, so Tervin's answers do not hold it. Stop the Thread to stop it; asking it
  for ACP 1 in agents.toml puts its commands back through Tervin." It depends on the session as well as the version, so
  `AcpSession::capabilities` (`:1395`) reads it from the session.
- `first_answer_at` (`:1730-1736`) stays what it is: Tervin's answer delivered to the pipe. No level reads it, and
  `reviews/us3-switch.md` E1 stores it under a name that says so.
- `permissions()` (`:1363-1389`) is selected by version and says only what was seen. Both versions drop "and honoured
  the answer" (`:1383`), which an ask count cannot show: under 1 it reads "Tervin Rules decide: this agent has asked
  <n> time(s), and Tervin runs the commands and writes the files it sends." Under 2, before any ask: "Under ACP 2 this
  agent runs its own commands and writes its own files. Tervin Rules answer what it asks; it has not asked yet, and what
  it does without asking is observed only when it reports it." After <n>: "Tervin Rules answered <n> request(s) from
  this agent. ACP 2 does not confirm that it acted on the answers." `tervin_can_intercept` is `false` under 2: Tervin
  answers and cannot stop.
- `every_capability_a_runtime_declares_absent_says_why` (`crates/tervin-app/tests/capability_surface.rs:797`) walks
  `bridge_level(None)`, `bridge_level(Some(1))`, `bridge_level(Some(2))`, the contradicted level, and each version's
  `concurrent_turns`, `resume`, `mcp` and `image_input`.

**D11. What the documents and the live copy say (FR-006, T037). GO in round 1 with a change, taken.** `docs/AGENTS.md`
"What an agent can reach" (`:858-878`): under ACP 1 Tervin hosts the file and command requests the agent sends it and the
gate covers what arrives that way, and path confinement and the credential refusal apply to those hosted file requests,
not to everything the agent's process can reach; under ACP 2 the agent does that work, the gate covers what it asks
about, what it reports doing without an answer is observed, nothing is confined, and a reported contradiction is said.
The table rows at `:15` ("The strongest permission gate … Deny actually denies") and `:18` ("a full structured
integration") and the mid-turn paragraph at `:470` each say which version they hold for. The live copy moves in the same
commit as the code (T034): `permissions()` and the levels of D7, D9 and D10; the adapter's module doc (`acp/mod.rs:1-33`)
and `static_capabilities`' doc (`:209-215`); and the note a user-added agent's spec carries (`commands.rs:3641-3642`,
"Tervin Rules gate every action it asks about"), which becomes "Tervin Rules answer what it asks. Under ACP 1 Tervin also
runs its commands and writes its files; under ACP 2 the agent does."

**D12. Before code: re-read ACP 2. GO; amended.** Before T031 the v2 migration page and schema are read again and
recorded as research R15, as R13 and R14 did for MCP and the registry: `subject`'s two shapes and whether each carries a
`toolCallId`; `title` and `description`; the option kinds; `cancelled`'s meaning; `state_update`'s states; what
`tool_call_update` requires; `capabilities.session.mcp`; where prompt capabilities are declared; `session/resume`;
whether any message confirms that an agent acted on a permission answer; and whether 2 is still a draft. A field that
moved changes the task that reads it. A meaning that moved reopens every decision resting on it, even where the names
stayed (round 1), and the plan goes back to review before code.

## What is not observed

- No agent has been seen answering 2. `gemini` is not on this machine's PATH (T029). The one real ACP handshake on record
  here is Muse Code 1.4.20's `muse acp`, which answers 1 (spec 003 research R4).
- Whether any ACP 2 agent reports a refused call as `cancelled`, as `failed` or not at all. D8 reads none of the three as
  agreement.
- Whether any ACP 2 agent keeps checks of its own after Tervin's answer, which is what `Policy` would rely on.
- Under ACP 1, `PatchApplied` names Tervin (`normalize.rs:372`) whether or not the write came through
  `fs/write_text_file`, so an agent that writes a file itself under 1 and reports it would be drawn as gated. That line
  is version 1's and 033 leaves it as it is; it is written here so it is not lost. No version 1 agent has been seen doing
  it.

## Deferred

Each is taken out of 033 under the narrowing ruling, with the round 1 finding that is its reason.

1. **A version 2 session's bridge rising to `Supported`** (US2.5's "`Supported` for the session after the first
   answered request"; FR-005's "v2 session `Partial` until first answer"; T025 as first written). Round 1 finding 3
   (P1): silence, a matching status and a delivered answer do not show the answer controlled execution, and round 1
   named no evidence that would. The bridge stays `Partial` under 2 (D10).
2. **Running a profile that asked for 2 under an answer of 1** (FR-002's "a lower version this build implements runs
   under that version's rules"; T026's first test as written). Round 1's GO note on D3, that the offer follows the
   requested version, and the protocol-record review's finding 7: such a session has neither version's argument, and
   wording for it needed a fallback explanation. Refused instead (D2).
3. **Resuming an ACP 2 session** (`session/resume` with `replayFrom: {type: "start"}`, spec Edge Cases; T028's second
   test as written). Round 1's change to D9 (resume eligibility, `resume_id` and capability explanations by version)
   and finding 7 (a replay must not create repeated observations). Withheld under 2 with the reason on the capability
   (D9).

Where `spec.md` says otherwise (US2.3's `unclassifiable` for an unplaced request, now rated High as an opaque subject;
US2.5; FR-002's lower version; the resume edge case), this plan is what round 2 reviews, and `spec.md` is amended to
match once it reaches GO.
