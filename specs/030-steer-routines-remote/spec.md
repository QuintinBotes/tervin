# Feature Specification: Steer, routines and remote answering

**Feature Branch**: `030-steer-routines-remote` | **Created**: 2026-11-03 | **Status**: Draft
**Input**: controller task 030 (steer a running turn where the host takes it; scheduled and
event-triggered launches with fails-closed gates and a named owner; a held approval answered from a
channel the user attached, named in the Ledger; Insights counting routine outcomes). Design
`Tervin.dc.html` at `7525980`. Hands from 003:220, 012:26, 012:129, 015:62, 016 E4.

## Context

Every sentence here is true of the tree at `4a5c3a9`.

1. **No host is steered and no adapter says whether it could be.** `Capabilities`
   (`crates/tervin-core/src/capability.rs:99-142`) has `multi_turn`, `concurrent_turns`, `interrupt`
   and no steer field; `entries()` (`:204-225`) and the UI mirror (`ui/src/lib/api.ts:564-577`)
   list the same sixteen. `AgentSession` (`crates/agent-runtime/src/runtime.rs:627-644`) has
   `send_input`, `interrupt`, `set_permission_mode`. A mid-turn prompt is per host: Claude Code
   writes it onto the same stdin and it "joins the conversation" (`crates/agent-runtime/src/claude/mod.rs:269-276`;
   `docs/AGENTS.md:395-397`); ACP refuses it, "interrupt it first" (`crates/agent-runtime/src/acp/mod.rs:1062-1071`);
   `codex exec` "is not steerable" (`crates/agent-runtime/src/codex/mod.rs:7`). Where a host refuses,
   Tervin holds the prompt and the button reads "Hold" (`docs/AGENTS.md:399-404`; `ui/src/lib/strings.ts:907`;
   `ui/src/surfaces/terminal/useComposer.ts:17-21`: a label "is a claim about what the press does").
   `grep -rni steer crates ui/src` finds the Codex sentence (`codex/mod.rs:7`) and two drag tests;
   the ACP refusal does not use the word.
2. **Two hosts offer it on the wire.** MSP: `turn/steer {commandId, sessionId, expectedTurnId,
   input}`, `turn/start.ifBusy: queue | steer | replace`, result `disposition: started | queued |
   steered` (spec 003's schema facts; 003:220 hands `turn/steer` here). Codex app-server:
   `turn/steer {threadId, input, expectedTurnId}`, which fails when the turn is not the active one,
   error `activeTurnNotSteerable` (spec 027). ACP v1 has nothing; v2's `state_update` turn boundary (landscape research) has no owning spec yet:
   `specs/033-protocol-currency/spec.md` is still the unfilled template.
3. **Triggers are the only unattended actor, and they fire on output.** `TriggerAction { Highlight,
   Notify, Capture, Run, StartThread }` (`crates/block-engine/src/trigger.rs:136-148`; `Run` is "an
   unattended actor, so it never runs without a rule or a confirmation"), `MAX_TRIGGERS = 50` (`:60`),
   `TriggerSource::Project` (`:113-125`), stored under `kv` `triggers.global`
   (`crates/tervin-app/src/state.rs:1901`, `:1937-1953`). A fired `StartThread` is a `ThreadStartRequest`
   (`crates/tervin-app/src/commands.rs:4433-4455`, sent by `ui/src/lib/triggers.ts:733-734`) and
   carries no trigger origin: a Block with a Thread is always filed `Actor::Agent { runtime_id }`
   (`crates/tervin-app/src/ledger.rs:122-133`). `Actor::Trigger { name }`
   (`crates/block-engine/src/run.rs:61-62`) is filed only for a command a `Run` trigger dispatched
   (`commands.rs:11467-11502`). Nothing fires on a clock or a
   GitHub event: `grep -i "automation\|routine\|schedule"` over `crates/tervin-app/src/lib.rs` and
   `crates/tervin-work/src/store.rs` hits one e2e comment (`lib.rs:902`); `ipc.registered.test.ts:135-154`
   names no such command. Spec 012 FR-009 adds `automations`, `LOOP_GUARD_PER_MINUTE = 10` and board
   rules; 016 E4 draws the panel and leaves the schedule and event rows here.
4. **A board launch composes one `LaunchConfig`** (`runtime.rs:149-193`) in `attempt_launch`
   (`crates/tervin-app/src/work.rs:3806`, the config at `:3918-3946`), reached from `task_launch`
   (`:4047`) with a `LaunchDraft` (`:3375-3384`) through a `LaunchPreview` whose `launch_unmet`
   (`:3434`) is the refusal. The launch's own Run row is `Actor::Human` with an `intent` that is a
   JSON object carrying `prompt` (`:3825-3831`), so a routine's launch needs that actor changed. Routing is 002's, the Role 005's,
   isolation 008's. `ready_for_agent` is "where `spec_approve` promotes every Task under the Spec it
   approved" (`crates/tervin-work/src/status.rs:39-41`).
5. **Only two hold kinds park.** `ArbiterRequest.wait` is the caller's budget, `None` for ACP and
   `can_use_tool`, `HOLD_BUDGET` = 3.5 s for the Claude hook, after which the call proceeds
   (`runtime.rs:425-438`; `crates/agent-runtime/src/claude/hooks.rs:55-76`). An agent's held
   request lives only in the rules engine's map (`crates/rules-engine/src/policy.rs:440-444`); its
   words "waits for your answer", "held about 3.5 seconds", "too late to stop it" come from
   `ApprovalRequest.holds_until` (`ui/src/lib/deadline.ts:41-48`; `strings.ts:922-927`). `DeadlineKind {
   NothingWaiting, AgentWaits, FailsOpen }` is a column of `gate_requests`
   (`crates/tervin-work/src/model.rs:418-437`; `store.rs:926-944`), a table of Spec, Plan and Pr gates
   only (`crates/tervin-core/src/work.rs:175-190`), never of an agent's tool request. Muse approvals have no timer
   and park the turn (ruling 9); the Codex app-server blocks inside the request (027). Nothing in the
   tree approves on a timer.
6. **One decision path, reachable without a webview.** `rules_resolve` calls `resolve_request`
   (`commands.rs:2855-2893`, "one path and every surface runs it"); the two `append_audit` rows are
   inside it; `confirm_high_risk` (`:3004-3034`) runs Touch ID there for High and Critical only when the user
   turned the setting on (default off, `crates/tervin-app/src/macos.rs:2349-2354`), with four
   not-confirmed words the sheet knows (`ui/src/components/ApprovalSheet.tsx:28-64`). A request is
   `ApprovalRequest { id, action, kind, risk, interceptable, holds_until?, ... }` (`api.ts:452-484`),
   held in a map (`crates/rules-engine/src/policy.rs:440-444`); outcomes are `Approve { scope } |
   Deny | EditAndRun | AddRule` (`:413-429`). `resolve_request` takes no actor: both audit rows it
   writes say `"user"` (`commands.rs:2916-2944`). A person's refusal of a held agent request writes
   that audit row and no Ledger Run (`crates/tervin-app/src/state.rs:2694`); only a rule's refusal
   does (`:2614`).
7. **The control socket is the one outside door and names its caller as a claim.** `tervin ctl`
   acts with four verbs and reads with five (`crates/tervin-app/src/ctl.rs:1-10, 16-23`); a
   connection "proves the caller runs as this user. It proves nothing else" (`:53-56`);
   `ActionContext::external(tool)` writes `external tool "<name>"` (`policy.rs:303-317`), as
   `tervin mcp` files `Actor::External { tool: "mcp" }` (`crates/tervin-app/src/mcp_server.rs:273-291`).
   `send-text` refuses a command needing approval: "the control socket has no way to ask for one"
   (`ctl.rs:158-160`). `tests/external_control.rs` serves a real socket (`ctl.rs:87`).
8. **Nothing listens, nothing is relayed, and the flag the task names is not on the binary.** No
   listening port in any downloadable build (`SECURITY.md:250-251`; `TcpListener` is a listed
   construct, `crates/tervin-app/tests/nothing_leaves_this_machine.rs:93-97`), so GitHub events
   arrive only by 015's poll. The Claude argv (`claude/mod.rs:353-415`) carries no `--remote-control`.
   `claude --help` on 2.1.318 (`~/.local/bin/claude`, read 2026-11-04) lists no `--channels`; it lists
   `--remote-control [name]`, `--permission-prompts host | none` and `--restricted`. The Channels page
   (landscape research, 2026-11-03) says a channel server runs only when opted in per session with
   `--channels` and "anyone who can reply through the channel can approve or deny tool use". Whether
   the binary accepts the flag unlisted was not probed: the help text is the only probe that cannot
   start a session.
9. **The Ledger has no decider.** `Run` (`run.rs:242-301`) carries `actor` and `gate`, not who
   answered; the gate is read back from the audit `decided` row (`commands.rs:2563-2586`); 016
   decision 3 proposes `decided_by` inside the seal. The inbox counts decisions (`ui/src/surfaces/agents/AgentsSurface.tsx:75-83`);
   Insights is `UnbuiltSurface` (`ui/src/components/UnbuiltSurface.tsx:54-57`), built by 011.

## Design authority

| Slot | The design draws | What the slot shows, and when empty |
|---|---|---|
| Composer D:256-263; placeholder D:711; `turnRunning`, `sendTitle` Stop/Send, `sendComposer` D:723-729; route row D:1305 "Send becomes Stop while a turn runs", tag "Held" | One 44px row, Stop while a turn runs, no steer control: a design gap. | The button stays Stop. The placeholder while a turn runs is one of three sentences from `steer`: usable, "Steer the running turn. Enter sends it into this turn."; Claude Code, "Queued by Claude Code for its next turn. Enter queues it."; refused (ACP v1, `codex exec`, a model endpoint), the product's Hold with the host's reason. Enter does what the sentence says; the "Held" tag is drawn only in the third case. |
| Thread card deadline slot D:145, D:187; `DEADLINE` D:492 | Two sentences, ACP and hook. | A request parked by a routine's Thread reads "waiting since 02:14, nobody was present" (ruling 9's form); the two words stay for attended holds. |
| Agents › Needs your answer D:1309-1311; Overview › Waiting on you D:1289 | Approve/Refuse rows; empty "Nothing is waiting on you." | Unchanged; a request answered over the socket leaves the list with 016 A7's refusal toast naming the tool, "Refused via <tool>. Recorded in the audit." with verb Audit (a refusal of a held request writes an audit row and no Run, Context 6). |
| Inspector gate rows D:938-940 | Command, Classified, Verdict, Answered in, Deadline kind, Ledger. | A seventh row "Answerable from": "this window" / "this window, and `tervin ctl answer` (external control is on)" / "this window, and Claude Code's relay to <channel> for this session". A design gap in D:385's k/v style. |
| Settings › Unattended runs D:1444-1449 (016 E4's panel) | D:1446 schedule "Nightly at 02:00, run the approved backlog", sub "Headless. Verdicts wait for you in the morning; nothing merges unattended.", pill on; D:1447 "On a failing check on main, launch a Coder", sub "Fires from the GitHub App."; D:1448 "On a review comment, reopen the Thread that wrote the line", sub "Off. Needs the GitHub App's review scope"; D:1449 Loop guard; "Add trigger" is a toast (D:1444). | One row per routine: tag `schedule` or `event` (decision 1), main the routine's sentence, sub owner and last fire ("Owner: <git user.name>. Last fired 02:00: 4 launched, 1 refused: <sentence>."), pill `on`/`off`, a tripped guard in the sub (012). D:1447's sub reads "polled through the GitHub connector, last 09:41. The run still faces the gate." (015:39). D:1448 is off with the design's reason until 015's App slice reports the scope. "Add trigger" opens the New routine sheet, a design gap composed from the component sheet (ruling 4). Empty: "No routine. Add trigger composes a launch, same as a Task." |
| Ledger entries D:1392-1395 (016 E9) | Sub "Reviewer on Gemini CLI, you answered in 41s"; tag "Unattended". | Once a refusal a person answered writes a Run (016 E9; not today, Context 6), a socket answer's sub: "Reviewer on Gemini CLI, refused via telegram-bridge in 2m 10s". "Unattended" keeps 016's meaning and is never written for a routine's launch, whose row is `Actor::Trigger` with the gate the launch met. |
| Insights D:1356-1368 (011's surface) | Four sections, none for routines. | A fifth, "Routine outcomes", from 011 FR-005's `Section` and `Row`: one row per routine, meta "fired 7, launched 12, held 3, refused 1, failed 0, missed 2", no bar; empty in D:1367's form, "No routine has fired in this window." A design gap. |
| Launch modal D:414-456; switch row D:446 | No relay row. | A per-session switch in D:446's form, "Relay Claude Code's prompts to <channel>", drawn only when the binary's `--help` names `--channels` (Context 8) and the profile is Claude Code; off at every open, never stored. |

## User Scenarios & Testing

### User Story 1 - Steer a running turn only where the host takes it (Priority: P1)

`Capabilities` gains `steer`, every adapter declares it, the composer draws one of three sentences
from it. Muse: `turn/steer` with the active turn id, `Partial` ("sent as `turn/steer`; unproven
until a `disposition: steered` was observed in this session"), `Supported` for the session after
one. Codex app-server: `turn/steer` with `expectedTurnId`, the same two levels; `activeTurnNotSteerable`
is drawn as the host's sentence and the prompt is held. Claude Code: `Unsupported`, "a prompt sent
during a turn joins the conversation at the runtime's next turn boundary and does not redirect the
running turn; interrupt and send to redirect it". ACP v1, `codex exec`, a model endpoint, the
generic terminal: `Unsupported` with each one's existing reason.

**Independent Test**: `crates/agent-runtime/tests/muse_session.rs` (003's fake MSP peer over a real
pipe) `a_steer_lands_in_the_running_turn_and_the_capability_rises_only_after_the_host_said_steered`;
`crates/agent-runtime/tests/codex_app_server.rs` (027's fixture)
`a_steer_against_a_finished_turn_is_refused_in_the_hosts_words_and_the_prompt_is_held`;
`capability_surface.rs` `every_capability_a_runtime_declares_absent_says_why` (`:689`) walks `steer`;
`ui/src/surfaces/terminal/composer.turnactive.dom.test.tsx` `the_placeholder_names_what_enter_does_and_never_offers_a_steer_that_queues`.
Live: `TERVIN_LIVE_CLAUDE=1` `a_mid_turn_prompt_to_claude_is_read_after_the_turn_ends`.

1. **Given** a Muse Thread mid-turn, **When** Enter is pressed, **Then** `turn/steer` carries the
   text and the turn id, the result's `disposition` is `steered`, the trace shows the prompt with the
   host's `userMessage.steered` kept in `raw`, and the capability row reads `Supported`.
2. **Given** a Claude Thread mid-turn, **Then** the placeholder is the queued sentence, Enter writes
   the prompt as today (`claude/mod.rs:770-801`), and no control says "steer".
3. **Given** an ACP Thread mid-turn, **Then** the button reads Hold with the host's reason beside it
   and nothing is sent until the turn ends.
4. **Given** a fake Codex peer answering `activeTurnNotSteerable`, **Then** the prompt is held, the
   sentence is the host's, `steer` stays `Partial`.

### User Story 2 - A routine launches with fails-closed gates and a named owner (Priority: P1)

*(Amended 2026-11-17: plan.md part B and "Deferred" narrow this story to schedule routines, in a
`routines` table of 030's own; event routines, fire-now, delete and the "waiting since" sentence
are deferred. 012 keeps its board rules in its own `board_rules` (012 D7), so there is no shared
`automations` table.)* A routine is a row of 030's `routines` table with a `config_json`, an
`owner_name` and `owner_email` from `git_identity` (`commands.rs:2031`) at save, and `enabled`. A
schedule is `{ at: "HH:MM", days, action: launch_ready_for_agent, profile_id, role_id, isolation }`:
at `at` on a listed day, while the window is open, it composes a `LaunchDraft` per `ready_for_agent`
Task, newest first, at most `LOOP_GUARD_PER_MINUTE` per fire (D:1449), and calls `task_launch`,
which routes, previews and refuses as a press would. A fire needs the window: Tervin is a `.app`
with no launchd job, and the daemon holds panes only; a time passed while the window was closed is
recorded `missed` with that reason. An event routine is `{ source: github, condition: check_failed
{ branch } | issue_labelled { label }, action: file_and_launch, ... }`, evaluated on each poll 015
makes, deduplicated on the check run or issue id; it files a Task in 001 US6's shape ("Fix: <check
name>", body the check's URL and conclusion, first line `From check <id>`) and launches it. **A
routine never answers a gate**: every request its Threads raise on a parking host (ACP, Muse, the
Codex app-server) parks as an attended one would (Context 5) and draws the "waiting since"
sentence; on Claude Code after 029 nothing parks, an unanswered hook is a denial at its timeout and
the row is the arbiter's `enforced_unanswered` (`state.rs:2708-2733`); a host whose gate can fail open or is absent is
refused at save and at fire with the reason: Claude Code until 029's `onFailure: "block"` is
observed (`hooks.rs:57-76`), `codex exec` always (observed only), a model endpoint always (it cannot
act). Nothing merges: 013 US2's queue needs a press and no routine action names it.

**Independent Test**: `crates/tervin-app/tests/routines.rs` on `Store::open_in_memory()` with the ACP
fixture peer and a temporary repository: `a_schedule_fires_once_per_local_day_and_launches_at_most_the_guard_per_fire`,
`a_fire_with_the_window_closed_is_recorded_missed_and_launches_nothing`,
`every_launch_a_routine_makes_is_filed_as_the_routine_and_names_its_owner`,
`a_gate_raised_by_a_routines_thread_is_parked_and_never_answered_by_the_routine`,
`a_routine_on_a_host_that_fails_open_is_refused_at_save_with_the_hosts_sentence`,
`a_failing_check_from_the_poll_files_one_task_and_a_repeat_poll_files_none`;
`ui/src/surfaces/settings/settings.routines.dom.test.tsx` for the rows.

1. **Given** three `ready_for_agent` Tasks and a schedule at 02:00, **When** the clock passes 02:00
   with the window open, **Then** three Threads start in three worktrees, three launch Run rows carry
   `Actor::Trigger { name }` (today `Actor::Human`, Context 4), each `intent` carries the launch
   prompt, the sub reads the owner and
   "3 launched".
2. **Given** a Task whose preview answers `launch_unmet`, **Then** it is `refused` with the sentence,
   the others launch, the sub names both counts.
3. **Given** a request parked at 02:14, **Then** the inbox and the bell carry "waiting since 02:14,
   nobody was present", 015's "Approval requested" posts once, and no `permission.granted` exists
   for it (`crates/tervin-core/src/events.rs:485-492`).
4. **Given** twelve Tasks, **Then** ten launch, the sub says "2 left for the next fire", the guard
   is not tripped.
5. **Given** a Claude profile before 029 lands, **Then** save is refused: "Claude Code's hook fails
   open after about 3.5 s with nobody present; spec 029's fail-closed hook is needed first."

### User Story 3 - Answer a held request from a channel the user attached (Priority: P2)

Two verbs join `tervin ctl`: `list-approvals` (reads id, the action text as the sheet shows it,
kind, risk level, reason, deadline word, `created_at`, `interceptable`, and `digest`, the SHA-256
of that text; ungated, bounded by `disclosure`) and `answer { request_id, outcome: deny |
allow_once, digest }` (acts). `answer` runs `resolve_request` with the actor `external tool "<name>"` (the string
`ActionContext::external` composes, `policy.rs:303-317`), which needs `resolve_request` to take the
actor its audit rows write (today `"user"`, Context 6): a change to the approvals path that takes
Constitution IV's plan and adversarial review. `deny` is always taken. `allow_once` is not offered
until decision 3 is taken, because a connection proves only that the caller runs as this user
(`ctl.rs:53-56`) and every agent Tervin launches runs as this user, so an agent, or a process it
left running, could approve its own or another Thread's held request.
Decided by the owner on 2026-11-07: the socket may grant, but only after a confirmation an agent
cannot give (Touch ID or the window), designed and adversarially reviewed as its own change; until it
lands the socket is deny-only. With that confirmation, a grant is
refused when the digest differs from the sheet's (Constitution IV), when `interceptable` is false,
and at High and Critical whatever the Touch ID setting (a socket cannot press the sensor, and the
setting is off by default): each refusal is a sentence, nothing runs, the request stays. The bridge (a bot the user runs on this machine) is the
user's own process, never started, installed or listed by Tervin; what leaves the machine is what
the bridge sends. Claude's relay is the second route: when the binary's `--help` names `--channels`,
the Claude launch modal offers the per-session switch, the inspector's "Answerable from" names the
channel, and an answer that resolves the prompt without Tervin's reply is `observed`, "answered
through Claude Code's channel <name>; Tervin did not take it". Until the flag is listed the switch
is absent and the capability row says why.

**Independent Test**: `tests/external_control.rs` against the real socket:
`a_denial_over_the_socket_stops_the_command_and_the_audit_names_the_tool`,
`an_allow_with_a_stale_digest_is_refused_and_nothing_runs`,
`an_allow_from_the_socket_is_refused_until_the_owner_permits_socket_grants`,
`an_allow_on_a_high_risk_request_is_refused_because_the_sensor_cannot_be_pressed_from_a_socket`,
`a_request_tervin_cannot_intercept_takes_no_allow`,
`list_approvals_serves_the_sheets_text_and_no_scrollback_file_or_environment`;
`ui/src/components/approvals.dom.test.tsx` `the_sheet_names_every_route_that_can_answer_it`.

1. **Given** external control on and an ACP request held, **When** a bridge sends `answer deny` with
   the right digest, **Then** the peer receives the denial, the file is absent, the audit `decided`
   row's actor is `external tool "telegram-bridge"`, and the inspector's Verdict row names the tool.
2. **Given** `allow_once` from the socket and decision 3 not taken, **Then** it is refused with a
   sentence naming the decision, nothing runs, the request stays. If the owner allows it: a Moderate
   request with the right digest runs once with grant scope `once`, the Run row stays
   `Actor::Agent` with gate `enforced_allow`, and the audit `decided` row names the tool.
3. **Given** external control off, **Then** `tervin ctl answer` finds nothing bound (`ctl.rs:178-190`)
   and the inspector row reads "this window".
4. **Given** a `claude` whose `--help` lacks `--channels`, **Then** the modal has no switch and the
   relay row reads `Unsupported`, "this `claude` lists no `--channels`".

### User Story 4 - Insights counts routine outcomes (Priority: P2)

`insights_series` (011 FR-001) gains `routine_outcomes`: per routine in the window, `fired`,
`launched`, `held` (launches whose Thread has a request pending in the rules engine's map at read time, Context 5), `refused`, `failed`
(`thread.failed`), `missed`, from `routine_fires`. Counts in the meta, no bar.

**Independent Test**: `crates/tervin-app/tests/insights_series.rs` (011's) seeds fires and asserts
the six counts; `ui/src/surfaces/insights/insights.dom.test.tsx` draws the section and its empty sentence.

1. **Given** two fires launching four Tasks of which one parked a gate, **Then** "fired 2, launched
   4, held 1, refused 0, failed 0, missed 0".
2. **Given** no fire in the window, **Then** "No routine has fired in this window." and no bar.

### Edge Cases

- The window closes with parked requests: Muse re-issues them on resume (003); an ACP or Codex
  request dies with the process and the row is `enforced_unanswered` (`run.rs:139-144`); the close
  approves nothing.
- Two fires in one minute (a clock change): the `(routine_id, local date)` key dedupes a schedule.
- The routine's binary is `NotInstalled` or `Unproven`: refused at fire with `Located`'s sentence;
  `Unproven` is never read as absent.
- The owner's git identity changes after save: the row keeps the saved owner until the next save.
- A `.tervin/` file naming a routine: not read; a clone that could schedule a launch is executable
  data (Constitution III).
- A bridge answers a request already answered in the window: `resolve_request`'s `Unknown` word,
  "answered somewhere else", nothing written (`ApprovalSheet.tsx:36-48`).

## Requirements

- **FR-001**: `Capabilities.steer` in `tervin-core`, `unknown()`, `generic_terminal()`, `entries()`
  ("Steer a running turn"), the UI mirror and every adapter, in one commit
  (`the_capability_panel_lists_every_field_the_type_declares`, `capability.rs:274`). `AgentSession`
  gains `async fn steer(&self, content: String, attachments: Vec<Attachment>) -> Result<()>` whose
  default returns `RuntimeError::Protocol` carrying the adapter's reason.
- **FR-002**: Muse sends `turn/steer` with the active turn id; Codex app-server with `expectedTurnId`;
  both start `Partial` and rise per session on the observed `steered` disposition or accepted
  result; a refusal is held per `docs/AGENTS.md:399-404`.
- **FR-003**: `useComposer.ts` derives the sentence and Enter's action from `steer` in one place; no
  new event: a steer is the existing prompt event with the host's own flag kept in `raw`.
- **FR-004** *(amended 2026-11-17)*: 030's own board schema step creates `routines`,
  `routine_fires` (the durable claim of a routine's local date) and `routine_fire_tasks`, and
  alters no existing table; its number is fixed when the first of 012, 030 and 031 lands; written
  plan and Codex design review first. A routine is saved and listed through `routine_save` and
  `routine_list`, each with an `invoke()` caller (`ipc.registered.test.ts`). Fire-now and delete
  are deferred (plan.md D4, D5).
- **FR-005**: A fire composes `LaunchDraft`s and runs the Task launch's own `prepare_launch` and
  `launch_prepared` (amended 2026-11-17); no second launch path, no gate answered, nothing merged,
  at most `ROUTINE_LAUNCHES_PER_FIRE` (10) launches per fire; each launch's Run row
  is `Actor::Trigger { name: <routine> }` with the gate it met, which changes `attempt_launch`'s
  `Actor::Human` (`work.rs:3831`) for a fire only.
- **FR-006**: A routine is refused at save and at fire on a host whose declared gate can fail open
  or is absent, naming the host and the spec that lifts it (029 for Claude, 027 for Codex).
  *Amended 2026-11-17 (owner answer 2)*: refused on any runtime not declaring
  `native_permission_bridge: Supported` (ACP today), naming the host and quoting its own
  capability sentence.
- **FR-007** *(deferred, plan.md D3)*: Event routines read 015's poll results only; no listener, no webhook; the sub names the
  connector and the last poll time.
- **FR-008**: `tervin ctl list-approvals` and `answer` as US3 states, after a written plan and an
  adversarial review (they change the approvals and audit path, Constitution IV); `answer` runs
  `resolve_request` with the actor `external tool "<name>"`, which `resolve_request` gains as a
  parameter; `allow_once` refused until decision 3 is taken, and then on a stale digest, on
  `interceptable: false` and at High and Critical whatever the Touch ID setting; the inspector's "Answerable from" row reads
  `CtlStatus::enabled` and the session's relay switch.
- **FR-009**: `--channels <name>` is passed only when the modal's per-session switch is on and the
  binary's `--help` names the flag; `--remote-control` never; the switch is never persisted; an
  answer the relay resolved is `observed` with US3's sentence.
- **FR-010**: The sealed Ledger row gains `decided_via: Option<String>` ("socket:<tool>",
  "channel:<name>") in the same step as 016 decision 3's `decided_by`, a change to the Ledger's seal that takes a
  written plan and an adversarial review; until then the audit
  `decided` row's actor is the record and the Ledger sub reads it.
- **FR-011**: `insights_series.routine_outcomes` and the "Routine outcomes" section, counts only.
- **FR-012**: The Settings rows of the Design authority in 016 E4's panel, with the New routine sheet
  composed from the component sheet; every absent control is a sentence.

**Key Entities**: `Capabilities.steer`; Routine (id, kind, name, config, owner, enabled, last fire);
RoutineFire (outcome `launched | refused | held | failed | missed`); the socket's approval row
(text, digest, deadline word); `decided_via`; the `RoutineOutcomes` series row.

## Success Criteria

- **SC-001**: No control in `ui/src` reads "steer" on a Thread whose `steer` is not usable; no host
  receives a `turn/steer` it did not declare; the three composer sentences are distinct strings.
- **SC-002**: Across `routines.rs` no fire writes `permission.granted`, no audit `decided` row for a
  request a routine's Thread raised names the routine as its actor, every launch row's actor is the routine.
  *Amended 2026-11-17 (routines round 1, finding 3)*: Rules' own policy may still allow a request
  with nobody answering; the claim is that the routine answers none (plan.md part B item 6).
- **SC-003**: Every socket answer leaves exactly a press's audit rows plus the actor `external tool
  "<name>"`; no `allow_once` passes before decision 3 is taken, nor after it with a differing
  digest, on an unenforceable request, or at High or Critical.
- **SC-004**: `nothing_leaves_this_machine.rs` is unchanged: no new outbound site, no listener; the
  relay switch is absent on a binary whose help lacks the flag.
- **SC-005**: `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`,
  `pnpm lint`, `pnpm typecheck` green; `cargo fmt` and `cargo clippy` clean.

## Assumptions

- A schedule is a local time and a day set, not a cron expression: D:1446 says "Nightly at 02:00".
- "The approved backlog" is `ready_for_agent` (Context 4); `backlog` is never launched by a routine.
- Both `turn/steer` methods are read from the shipped schemas (003's fingerprint, 027's schema test);
  neither was driven live here.
- `held` counts requests pending in the rules engine at read time (they are not persisted, so a
  restart clears them), so it falls as the owner answers them.
- The bridge's transport is the user's; Tervin documents the two verbs and ships no bot.

## Changes outside this repository

None. `--channels` is Anthropic's flag; this spec reads its presence and never requires it.

## Decisions for the owner

1. The event row's tag: the design writes `webhook` (D:1447-1448); the row is a poll (Context 8).
   This spec writes `event` and reports the word as a design-file defect. [NEEDS CLARIFICATION:
   keep `webhook` as drawn, with the sub saying "polled"?]
2. Whether a routine may launch a Claude Thread before 029 lands. Default here: no (US2.5).
3. Whether `tervin ctl answer` may `allow_once` below High at all, or only `deny`. Default here:
   `deny` only, because the socket cannot tell a bridge from a process an agent started (both run
   as this user, `ctl.rs:53-56`), so a grant over it is a route for an agent to approve itself. If
   the owner allows it: below High, with the digest; the audit names the tool either way.
4. Two design gaps to draw in Claude Design or accept as composed: the New routine sheet (D:1444's
   toast) and the "Routine outcomes" Insights section.

**Answered by the owner on 2026-11-17** ("Accept all six"; plan.md "Decisions" lists all six):
1 is `event`; 2 is no, a routine may not launch Claude Code, and only an adapter declaring
`native_permission_bridge: Supported` qualifies (ACP today); 3 is `deny` only, with the grant
confirmation its own later change (T051); 4 is composed from the component sheet.
