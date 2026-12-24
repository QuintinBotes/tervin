# Feature Specification: Host hooks, every one a host offers, failing closed where it can

**Feature Branch**: `029-host-hooks`

**Created**: 2026-11-03

**Status**: Draft

**Amended**: 2026-11-16, after review round 1 (`review-round1.md`): US3, US5, US6 and the `PermissionRequest` failure veto moved to a follow-up spec ("Deferred to a follow-up spec" below); US2 and US4 amended per `review-gate.md`. Context items 4, 9 and 10 below stay as the facts they were; what they described is now the follow-up spec's. Amended again after review round 2 (`review-round2.md`): the `PermissionRequest` hook is observational and never answers with a veto, and US4's refusal-that-did-not-hold half (review-gate D7) and its Ledger half moved to the follow-up spec; US4 keeps reading the plugin list.

**Input**: Controller rulings 8, 9 and 11; goal item 2 (every action gated where the host offers a gate, drawn observed where it does not); research `docs/research/2026-11-03-factory/host-claude.md` §2-§4, `docs/research/2026-11-03-factory/host-codex.md` §4, `docs/research/2026-11-03-factory/host-muse.md` §4, `docs/research/2026-11-03-factory/agent-plugins.md` §6, `landscape.md` G7, G8, G10.

## Context

Facts about the tree at `4a5c3a9` and the installed hosts (`claude --version` 2.1.317, `codex --version` 0.163.0, `muse --version` 1.4.14, all run 2026-11-03).

1. **Tervin registers one Claude hook event.** `hook_settings` writes `hooks.PreToolUse[0]` with `matcher: "*"` and one exec-form handler: `command: <tervin executable>`, `args: ["--tervin-hook", <socket>]`, `timeout: HOOK_TIMEOUT_SECS`, `statusMessage` (`crates/agent-runtime/src/claude/hooks.rs:155-176`; pinned by `the_settings_only_add_a_hook_and_nothing_else`, `:753-770`). It is passed with `--settings`, which adds and never rewrites the user's own configuration (`claude/mod.rs:406-412`; `hooks.rs:10-13`). The server already reads `hook_event_name` off stdin (`hooks.rs:84-100`), so a second event needs no new wire shape.
2. **The gate fails open by design today.** `hooks.rs:33-40` says so; `HOOK_TIMEOUT_SECS = 5` (`:55`) and `HOLD_BUDGET` = 3.5 s (`:75-76`) exist because a hook that has not answered is a non-blocking error and the tool runs. `ArbiterHandler::decide` holds with `wait: Some(HOLD_BUDGET)` and turns `Unanswered` into a deny the agent reads (`:328`, `:354-360`); the three `hold_budget` tests (`:629-671`) pin the arithmetic; the client exits 1 with "NOT checked" when Tervin is unreachable (`:521-532`); `docs/AGENTS.md:474-491` and the gate sentence at `claude/mod.rs:858-862` tell the user the same. `policy.rs:372-393` carries the deadline on the pending request for the same reason.
3. **On 2.1.317 fail-closed is one field.** `"onFailure": "block"` (2.1.295+) makes a hook that cannot start, exits other than 0 or 2, times out or prints invalid output do what exit 2 does (`docs/research/2026-11-03-factory/host-claude.md` §2). `HOOK_TIMEOUT_SECS` therefore stops being the point past which holding is pointless and becomes the hold itself.
4. **Tervin never prints `defer`** (`hooks.rs:575-587`); the comment there predates the documented meaning: in `-p` the runtime honours `defer` by ending the turn with `stop_reason: "tool_deferred"` and the pending call in the transcript, resumable with `--resume` and the same host, no timeout, single-tool-call turns only, permission mode re-passed on resume (`docs/research/2026-11-03-factory/host-claude.md` §2). Tervin always runs `-p` (`claude/mod.rs:353-415`) and already resumes with `--resume <id>`.
5. **The other events exist and Tervin takes none.** 33 events on 2.1.317; `PermissionRequest` denies the call when no hook decides in a session that cannot prompt and otherwise runs alongside the host with whichever decides first; `TaskCompleted` exit 2 prevents completion and sends feedback; `WorktreeCreate`/`WorktreeRemove` replace git; `SubagentStart`/`SubagentStop` and `Stop` are lifecycle (`docs/research/2026-11-03-factory/host-claude.md` §2, `docs/research/2026-11-03-factory/landscape.md` §1 item 4-6). `claude --help` lists `-w, --worktree [name]` (line 263) and `--include-hook-events` (line 117), which Tervin passes (`claude/mod.rs:373`) so every hook's `hook_response` reaches `ingest_hook_response` (`normalize.rs:633-715`), where `is_tervin` is matched on `HOOK_FLAG` or `HOOK_STDERR_PREFIX` (`:662-665`), an exit 2 from a user hook is `permission.denied { authority: ProviderNative }` (`:681-702`) and `hook_started` is dropped (`:322`). `HookRun` carries `is_tervin` (`runtime.rs:312-326`) and `ThreadPanel.tsx:1066` draws the list.
6. **Subagents are inferred, not announced.** `task_started` with `task_type: local_agent` becomes `subagent.progress` and the finish arrives as `task_notification` (`normalize.rs:356-424`); the payloads are `events.rs:338-359`. The design's `spawn` and `join` edge kinds and the join hexagon (D:955, D:960, D:962, D:987) are defined and never emitted.
7. **Worktrees are Tervin's, with one exception waiting to happen.** `place_thread` cuts `<worktrees_dir>/<thread-id>` with `add_worktree` (`crates/tervin-app/src/commands.rs:3787-3876`), `retire_worktree` never passes `--force` (`:3971-3994`), and confinement widens only to checkouts in `AppState::worktrees` (`:72-77`). A Claude subagent with `isolation: worktree`, or `--worktree`, would make a second manager under `.claude/worktrees/` that confinement does not know.
8. **A mod can overrule a hook deny.** On a consumer login a mod's `tool.check` answers after `PreToolUse` hooks and "can approve a call that a deny rule refuses or a `PreToolUse` hook blocked"; `system/init` lists loaded `plugins` (`docs/research/2026-11-03-factory/host-claude.md` §3). The normalizer reads `init` for session id, model, version, cwd, tools, slash commands and MCP servers and not `plugins` (`normalize.rs:249-293`). Whether the action ran anyway is observable: a `tool_result` for the denied `tool_use_id` that is not the denial arrives at `normalize.rs:1049-1083`.
9. **Codex.** `codex/runtime.rs:221-229` declares `native_permission_bridge` and `hooks` `Unsupported` for `codex exec`; spec 027 gates app-server Threads through `requestApproval`, which Codex sends only when its sandbox would block (`docs/research/2026-11-03-factory/host-codex.md` §5.4). Codex hooks: 14 events, `PreToolUse` answers `deny` (or exit 2) or `allow`, `ask` and any unknown value mark the hook failed and the tool runs, `PermissionRequest` answers `allow`/`deny` with any deny winning; non-managed hooks are trusted per hash in `codex`'s `/hooks` and skipped until then; `--dangerously-bypass-hook-trust` exists (`codex --help` line 100) and Tervin never passes it (`specs/004-cross-host-plugins/spec.md:196`); whether hooks fire under `codex exec` is undocumented (`docs/research/2026-11-03-factory/host-codex.md` §4).
10. **Muse.** Hooks live in `<project>/.muse/hooks.json` (trusted workspace only), the `hooks` member of the user's `settings.json`, or `managed_hooks_path`; `PreToolUse` honours `permissionDecision: "deny"` and exit 2; the process inherits an allowlisted environment plus `MUSE_SESSION_ID`; hooks "run outside the sandbox and the approval flow"; `hook/list` needs a `sessionId`; a run is a `hookRun` item with `runStatus` (`docs/research/2026-11-03-factory/host-muse.md` §1.5, §1.10, §4). `muse serve -c KEY=VALUE` refuses unknown keys (`docs/research/2026-11-03-factory/host-muse.md` §2). Spec 003 US4 already draws `hookRun` items and `hook/list`, and its FR-004 names Tervin-authored hooks as this spec's.
11. **One `hooks.json` parses on all three** under spec 004's constraints: shell-form `command`, quoted `"${CLAUDE_PLUGIN_ROOT}"`, events in the intersection, and a stdout contract that is not uniform (`docs/research/2026-11-03-factory/agent-plugins.md` §6). Tervin's own gate is exec form and reaches Claude alone (`specs/004:60-62`).
12. **Terminal notifications.** `signals.rs:203-226` parses OSC 0/2, 7, 8, 9, 52, 133 and 777; `parse_osc9` accepts only ConEmu progress (`9;4;...`, `:359-371`), so a plain `OSC 9;text` is not our business; there is no `99` arm. `parse_osc777` yields `AgentActivity` under the `warp://cli-agent` title and `Notification { title, body }` otherwise (`:448-475`); the app forwards it as `pane://notification` and never raises a system banner (`commands.rs:1326-1342`); `App.tsx:831-838` pushes it as a notice. `pane_agents.rs:1-29` is the read-only observation of an agent someone typed into a pane. Spec 015 FR-009 gives the bell its OSC 777 row and the PTY test `an_osc_777_notify_from_a_pane_lights_the_bell_and_nothing_else`.
13. **Capabilities move on evidence.** `native_permission_bridge` is `Partial` until a `can_use_tool` arrives or a hook calls in (`claude/mod.rs:237-242`, `:902-916`); `permissions()` draws four sentences from the same flags (`:842-896`); `every_capability_a_runtime_declares_absent_says_why` walks every adapter the app registers (`crates/tervin-app/tests/capability_surface.rs:657-709`). The Ledger's `Gate` has `EnforcedUnanswered` as its own arm (`crates/block-engine/src/run.rs:134-152`) and `DecisionAuthority` is `Tervin | ProviderNative | TervinPolicy` (`events.rs:192-199`).

## Design authority

| Slot | Design | What this spec draws there | Empty |
|---|---|---|---|
| Gate node, deadline flag | D:930-941 (`flag: "deadline"`, `flagText` "...about three and a half seconds and then fails open. The hook holds the clock, not Tervin."), alert D:1025, `DEADLINE.hook` D:492 | The sentence reads the constant: "This request holds for about {HOOK_TIMEOUT_SECS - margin}s and is then denied. The hook holds the clock, not Tervin." On a runtime older than 2.1.295 the design's own sentence, unchanged. Spec 010 owns the node; this spec owns the two numbers and the verb. | No gate: no node |
| Spawn and join | D:954-962 (`EK.spawn`, `EK.join`, `RAD.join 20`), hexagon D:987, halo D:991 | A `subagent.progress` start, emitted once by the `SubagentStart` hook or the stream's `task_started`, whichever arrives first with a matched key, is an agent node with a `spawn` edge from its parent; a `subagent.finished` from a completion signal (`task_notification` completed, or the parent tool's result), never from `SubagentStop`, is a join hexagon under it with a `join` edge, rows tool uses, tokens, elapsed from the payload (`events.rs:352-359`). Spec 010 draws; this spec supplies the events (review-gate D5). | No subagent: nothing |
| Needs your answer, deadline word | D:1309-1311, `when: DEADLINE[t.deadline]` D:661 | A held request's word: "holds about {N}s, then denied". Buttons unchanged; labels keyed on `interceptable` as `useAgents.ts:638-657` does. A deferred request's word went with US3 to the follow-up spec. | "Nothing is waiting on you." D:1311 |
| Ledger entries | D:1392-1395 (tag, mono main, sub, meta `time  hash`) | A Tervin hook deny's row is written at decision time, as today; 029 adds no Ledger row. A `TaskCompleted` refusal (after spec 001) is `Refused` with main "complete: <subject>". An overruled deny's row (Q2) and a sub naming loaded plugins (Q5) went with review-gate D7 to the follow-up spec, because 029 no longer detects an overruled deny. | Product's "Nothing has run yet." (`ui/src/lib/strings.ts:439`, read at `useLedger.ts:264`) |
| Bell | D:72 (badge), D:75-80 (sheet, "desktop only") | Spec 015's row shape for an OSC 9 or OSC 99 notification, same as its OSC 777 row. | "Nothing new." D:79 |
| Settings › Notifications | D:1460 "Gate refused a command" | A `TaskCompleted` refusal (after spec 001) posts under this row; channels are spec 015's. A `PermissionRequest` deny is the follow-up spec's (review-gate D3). | As drawn |
| Isolation | D:501 (`Worktree`) | A worktree Claude asked for through `WorktreeCreate` is listed by `thread_worktrees` beside the Thread's own. | As drawn |
| Runs blurb | D:1267 "what each run read, ran, refused and could only observe" | Every hook run, the user's and Tervin's, is a row with its event, exit code and `is_tervin`. `is_tervin` is true only for a Tervin run that blocked or wrote its stderr prefix: a silent one carries no marker (review-gate F16), so whether Tervin was consulted is read from the server's fired set, not from this row. | As drawn |

D:492, D:937 and D:1025 encode a product number that this spec moves; the slot stays and the text is read from the constant. Reported for the owner as a design-file fact to update, not a deviation.

## User Scenarios & Testing

### User Story 1 - A hook that cannot reach Tervin denies the call (Priority: P1)

The Claude gate stops failing open. `hook_settings` adds `"onFailure": "block"` when the discovered version (`claude/mod.rs:622-629`) is at least 2.1.295; `HOOK_TIMEOUT_SECS` becomes the hold; the agent is still told why.

**Independent Test**: `crates/agent-runtime/src/claude/hooks.rs` unit tests over a real Unix socket (`start_gate`): `a_hook_whose_tervin_is_gone_is_a_denial_not_a_pass` (settings carry `onFailure: "block"`; the client's exit 1 on an unreachable socket is documented as a block on this runtime); `a_hold_that_expires_is_a_denial_the_agent_can_read` replaces `tervin_lets_go_of_a_tool_call_before_the_agent_stops_waiting_for_it`; `an_older_runtime_gets_the_old_shape_and_the_old_sentence` (version 2.1.294 writes no `onFailure`). Live: `TERVIN_LIVE_CLAUDE=1`, `an_unreachable_tervin_denies_the_call_on_this_runtime` removes the socket after launch, asks for `touch <tmp>/ran`, and asserts the file is absent and the tool result carries the hook's stderr.

**Acceptance Scenarios**:

1. **Given** 2.1.317 and Tervin's socket unlinked, **When** the agent calls `Bash`, **Then** the tool does not run, the transcript carries "This tool call was NOT checked against Tervin Rules" and the gate sentence reads "A hook that cannot reach Tervin denies the call."
2. **Given** a request held for a person and `HOOK_TIMEOUT_SECS - 1.5 s` elapsed, **When** nobody answers, **Then** the hook exits 2 with the `Unanswered` reason (`hooks.rs:354-360` wording), the Ledger arm is `EnforcedUnanswered` and the request stays pending.
3. **Given** `claude --version` 2.1.290, **Then** the settings carry no `onFailure`, the deadline flag and `permissions()` read the fails-open sentence, and the capability note says why.
4. **Given** `docs/AGENTS.md:474-491` and `hooks.rs:33-40`, **Then** both say the hook holds for the timeout and denies on expiry, and name the version below which it still fails open.

---

### User Story 2 - The rest of Claude's events, each observed before claimed (Priority: P1)

On a launched binary at or above 2.1.325, the lowest version on which such a file was observed accepted (R13: a recorder's 33-event file, from which four events fired and none of these six; Tervin's own file is run in T001b), the same settings file registers `PermissionRequest`, `Stop`, `SubagentStart`, `SubagentStop` and `TaskCompleted` beside `PreToolUse` with the same command (`WorktreeCreate` and `WorktreeRemove` after Q1 and Q7); below it the file stays `PreToolUse` alone. The socket server dispatches on `hook_event_name` before anything reaches the arbiter, and the client checks each reply against the event its own stdin names before printing (review-gate D1, D2; `contracts/hook-replies.md` is the one matrix). Each event is `Partial` until its first valid call arrives.

**Independent Test**: `hooks.rs` tests drive each event's recorded stdin (fixtures under `crates/agent-runtime/tests/fixtures/claude-hooks/`, recorded from a live run, T001b) through `start_gate` and the real client, and assert the stdout, exit code and emitted event. `the_settings_register_every_event_this_spec_names_and_no_other` replaces the single-event assertion at `:760`. Live `TERVIN_LIVE_CLAUDE=1`: a subagent run yields exactly one start and one finish per subagent, and a `Task` list completion with no observed test run is refused (after spec 001).

**Acceptance Scenarios**:

1. **Given** `PermissionRequest` for any call, whatever the rules say, **Then** Tervin prints nothing and exits 0 at once, the event is marked fired, and nothing reaches the arbiter: no rule is read, no hold opens, no audit or Ledger row is written and no `permission.*` event is emitted. `can_use_tool` holds and answers the call exactly as today (`claude/mod.rs:1167-1228`), so it is the one Tervin route that answers a permission question. Tervin never prints `allow` or `deny` here; a veto on this event is the follow-up spec's (review-gate D3, round 2 finding 1).
2. **Given** `SubagentStart` with a key T001b showed the stream also carries, **Then** one `subagent.progress` start, whichever of the hook and `task_started` arrives first, and the other emits nothing; **Given** `SubagentStop`, **Then** no `subagent.finished`: the stop is recorded as an attempt, with `agent_transcript_path` kept, and the finish comes from `task_notification` completed or the parent tool's result. **Given** no shared key exists, **Then** the hook emits no lifecycle event and the stream path behaves as today (review-gate D5).
3. **Given** `TaskCompleted` on a Thread working on a Board Task whose project has checks (spec 001) and one of them has no passing result in the Task's last run, **Then** exit 2 with a reason naming that check, what Tervin last saw of it and its command, a `decided`/`denied` audit row, and `permission.denied { action: "complete: <subject>", authority: Tervin }`; otherwise exit 0 and only the `HookRun` row. The refusal holds only while Tervin answers: the runtime ignores `onFailure` on this event (R13).
4. **Given** `Stop`, **Then** exit 0 always and nothing printed; the instant and `transcript_path` are recorded as an attempt to stop, because another hook can keep the model working (R13). The turn boundary spec 030's steer reads is the `result` line. Tervin never keeps a model working past its own stop.
5. **Given** `WorktreeCreate {name}`, **Then** Tervin cuts the worktree with `add_worktree_from` under `worktrees_dir()`, registers it in `AppState::worktrees`, prints its path on stdout and exits 0; **Given** `WorktreeRemove {worktree_path}`, **Then** `retire_worktree` runs without `--force`, a kept worktree is reported under `thread_worktrees` with its uncommitted count, and exit is 0 either way. No `.claude/worktrees/` directory appears in the checkout. BLOCKED on Q1 and Q7; neither event is registered until then.
6. **Given** a registered event's valid payload reached Tervin's server once in a session, **Then** the Thread panel's hook list marks it "fired", read from the server's fired set and never from a `HookRun`'s `is_tervin`, which a silent Tervin run does not carry; **Given** none has, **Then** the row reads "registered, not consulted yet", the wording of `claude/mod.rs:871-874` (review-gate D2).
7. **Given** a payload with an empty `hook_event_name`, **Then** nothing reaches the arbiter and the client exits 1 with a `Tervin hook:` line; **Given** a `PreToolUse` or `PermissionRequest` without a non-empty `tool_name` and an object `tool_input`, **Then** nothing reaches the arbiter and the client exits 2 on `PreToolUse` (a refusal on every runtime) and 1 on `PermissionRequest` (the call goes on to `can_use_tool`); **Given** an event Tervin did not register, **Then** it prints nothing, exits 0 and keeps the payload as `runtime.unclassified`.

---

### User Story 3 - A long hold through `defer`: deferred to a follow-up spec

Not claimed by 029. See "Deferred to a follow-up spec" below.

---

### User Story 4 - Loaded plugins, read; a deny that did not hold is deferred (Priority: P2)

Narrowed after review round 2: what is left reads the plugin list and says nothing about it. Detecting a Tervin refusal that did not hold, reconciling the host's echo of one, a rule's refusal labelled `TervinPolicy` on every route, and the gate sentence about either moved to the follow-up spec with review-gate D7 (round 2 findings 2 to 4, and 7). Until then the tree's behaviour stands: every hook and bridge refusal is labelled `Tervin`, the host's echo of a Tervin refusal is a `ProviderNative` denial, and `permissions()` keeps its sentence (review-gate D7 says each).

**Independent Test**: `normalize.rs`: `init_plugins_are_read_into_the_session_metadata`, over a recorded `init` with `plugins`.

**Acceptance Scenarios**:

1. **Given** `init.plugins` lists any plugin, **Then** `SessionMetadata` carries the list. What any sentence or Ledger sub says about it waits on Q5, because every 2.1.325 session lists four built-ins (R13); nothing in 029 draws one.
2. to 5. Moved to the follow-up spec with review-gate D7: a refusal followed by an explicit `is_error: false` result (AS2), the host's echo of a refusal (AS3), `TervinPolicy` on every route (AS4, with arbitration authority), and the gate sentence about a refusal that did not hold (AS5).

---

### User Story 5 - A deny-only hook on Codex: deferred to a follow-up spec

Not claimed by 029. See "Deferred to a follow-up spec" below.

---

### User Story 6 - Muse hooks: deferred to a follow-up spec

Not claimed by 029: its Tervin-authored hook is the fixed socket deferred with US5. See "Deferred to a follow-up spec" below.

---

### User Story 7 - OSC 9 and OSC 99 from agents Tervin did not launch (Priority: P3)

**Independent Test**: `signals.rs` unit tests on bytes; `crates/terminal-core/tests` drive `printf` into a real PTY and assert one `Notification` per sequence; spec 015's bell test is reused with the two new sequences.

**Acceptance Scenarios**:

1. **Given** `OSC 9 ; Build done BEL`, **Then** `Notification { title: "", body: "Build done" }`; **Given** `OSC 9 ; 4 ; 1 ; 50 BEL`, **Then** progress as today and no notification.
2. **Given** `OSC 99 ; i=1:d=0 ; Build BEL` then `OSC 99 ; i=1:p=body ; done BEL`, **Then** nothing is emitted for the first chunk (`d=0` means "not done, hold it") and one `Notification { title: "Build", body: "done" }` is emitted on the second, whose absent `d` defaults to `1`, done (kitty's desktop-notifications page; an absent `p` is the title); unknown metadata keys are ignored; a payload with no `i` and no `d=0` is one notification by itself.
3. **Given** either sequence in a pane with no Thread, **Then** `pane://notification` is emitted and no system banner (`commands.rs:1331-1333`), and the bell lists it (015 FR-009).

### Edge Cases

- Hooks run in parallel and `deny` beats everything (`docs/research/2026-11-03-factory/host-claude.md` §2): a user hook that allows does not loosen Tervin's deny, and Tervin's silence does not loosen a user hook's deny; both rows keep their author.
- `-p` treats the folder as trusted, so a worktree's committed `.claude/settings.json` hooks run beside Tervin's; they are `ProviderNative` rows and their failures are the diagnostics `normalize.rs:704-715` already raises.
- `TaskCompleted` for a Thread not launched from a Board Task: exit 0, never a refusal invented from nothing.
- A `WorktreeCreate` in a project that is not a git repository or has no commits: the same two sentences `place_thread` gives (`commands.rs:3796-3803`), printed to stderr with exit 1, so Claude falls back to its own behaviour and the Thread panel says so.
- `--bare` is never passed; whether a `--settings` hook survives it is unverified and nothing depends on it.
- A hook that times out under `onFailure: "block"` (T061, review-gate D9): the `cancelled` run keeps its diagnostic, and a refusal is added beside it, credited to Claude Code as the enforcer and naming the hook from the recorded line. When that hook is Tervin's, the row says Tervin's hook timed out, never "your hook". A line that does not match the recorded format in full stays `runtime.unclassified`.
- Hooks run in parallel and a later step may carry input another `PreToolUse` hook rewrote through `updatedInput`: Tervin's `PreToolUse` answer is for the input that event carried, and `can_use_tool` answers for the input it receives. The `PermissionRequest` hook answers nothing, so it cannot disagree with either (review-gate D3).

## Requirements

### Functional Requirements

- **FR-001**: `hook_settings` registers `PreToolUse`, `PermissionRequest`, `Stop`, `SubagentStart`, `SubagentStop` and `TaskCompleted` (`WorktreeCreate` and `WorktreeRemove` after Q1 and Q7), each with the one handler, when the launched binary reports at least 2.1.325, and `PreToolUse` alone below it. `onFailure: "block"` is written on the `PreToolUse` handler only, from 2.1.295 (landed): never on `PermissionRequest` (deferred), and never on `Stop`, `SubagentStop` or `TaskCompleted`, where the runtime ignores it. `HOOK_TIMEOUT_SECS` becomes 60 from 2.1.295 with its reason rewritten: the runtime's default for a command hook is 600 s, and a Thread held a minute with nobody at the sheet is better told to retry (landed as `HELD_HOOK_TIMEOUT_SECS`). The hold is that timeout minus 1.5 s, and the margin is what gets the reason to the agent before the runtime's own block.
- **FR-002**: `HookDecision`'s silent variant is renamed from `Defer` to `NoObjection`, because the runtime's `defer` is a real answer; Tervin prints no `defer` (US3 is deferred). The socket reply is a typed variant from a closed set (`no_objection`, `deny`, `protocol_error`), and the client checks it against the event its own stdin names and renders what the host sees itself, so the client prints nothing on stdout on any event and a `PreToolUse` refusal is exit 2 with the reason on stderr (review-gate D1). `tervin_never_returns_allow_so_it_can_only_tighten` walks every (event, variant) pair the client admits, and the older server's replies it still reads, and asserts the client's stdout is empty for each. The `can_use_tool` reply keeps answering `allow` (`claude/mod.rs:1225`), and `docs/AGENTS.md` says why the two differ: `can_use_tool` is the runtime's own prompt, reached only after hooks, deny rules, ask rules, the mode and allow rules have run, so its `allow` is a person answering a question the runtime asked and skips nothing; a hook `allow` runs first and skips the prompt itself (`docs/research/2026-11-03-factory/host-claude.md` §3).
- **FR-003**: `HookGate` replaces its single `confirmed` flag with the set of events that have called in with a valid payload; `permissions()` and `capabilities()` upgrade `native_permission_bridge` on a valid `PreToolUse` or a `can_use_tool` as today, and the hook list draws each registered event's state from that set, carried in `SessionMetadata.tervin_hook_events`, never from a `HookRun`'s `is_tervin` (review-gate D2). No new `Capabilities` field.
- **FR-004**: The normalizer reads `init.plugins` into `SessionMetadata.plugins`. The event of US4 AS2 and the authority on `ArbiterDecision::Deny` moved to the follow-up spec with review-gate D7; `DecisionAuthority` is unchanged.
- **FR-005**: Moved to the follow-up spec with US5 and US6 (the fixed socket for Codex and Muse).
- **FR-006**: `signals.rs` gains the OSC 9 text arm and an OSC 99 arm producing `ShellSignal::Notification`; nothing new crosses IPC.
- **FR-007**: `docs/AGENTS.md:463-502`, `hooks.rs:1-40`, `claude/mod.rs:842-916` and `strings.ts` say the hold-and-deny form, name the version gate, and keep "never `allow` through a hook".
- **FR-008**: Every acceptance scenario above that names a live variable is a test behind it and skips with the reason when the binary is absent.
- **FR-009**: The hook server stays in `agent-runtime`, which depends on neither `git-service` nor `tervin-work` (`crates/agent-runtime/Cargo.toml`). The events that need app state (`WorktreeCreate`, `WorktreeRemove`, `TaskCompleted`) are answered through a handler `tervin-app` injects, in the shape of `PermissionArbiter` (`runtime.rs:417-456`), implemented over `place_thread`/`add_worktree_from`, `retire_worktree` and the Task's gates; `agent-runtime` gains no new crate dependency.
- **FR-010**: Principle IV: US1 changes what an unanswered approval does and US2 changes what the gate answers on new events, so the plan (`review-gate.md`) is written and reviewed before code; round 1 is recorded in `review-round1.md` and round 2 in `review-round2.md`. US4's change to a refusal's attribution went to the follow-up spec with review-gate D7, and its review with it.

### Key Entities

- **HookRequest** (`hooks.rs:149-158`): one stdin shape for every Claude event; `hook_event_name` selects the handler, and an empty one is a protocol error.
- **Hook reply**: a closed, typed set (`no_objection`, `deny`, `protocol_error`), checked per event and rendered by the client, which prints no stdout on any event (`contracts/hook-replies.md`).
- **Hook event state**: per Thread, per event: registered, fired (the server's fired set, review-gate D2), denied N; drawn in the Thread panel and the gate sentence.
- **Subagent record**: per subagent, keyed exactly, `started` then `finished`; a stop is an attempt and never a finish (review-gate D5).
- **Refused calls**: moved to the follow-up spec with review-gate D7.

## Success Criteria

- **SC-001**: Under `TERVIN_LIVE_CLAUDE=1` on 2.1.317 with Tervin's socket removed, the requested file is never created and the transcript names the unchecked call; the gate sentence reads "denies".
- **SC-002**: `grep -n "fails open"` over `crates/agent-runtime/src/claude`, `docs/AGENTS.md` and `ui/src` finds only the version-gated sentence.
- **SC-003**: `cargo test -p agent-runtime` drives one recorded fixture per registered event through the real server and client, and each enters the server's fired set (not a `HookRun` with `is_tervin: true`, which a silent Tervin run does not produce); `every_capability_a_runtime_declares_absent_says_why` and the capability walk pass unchanged.
- **SC-004**: A live Claude Thread that spawns an `isolation: worktree` subagent leaves exactly one entry under `thread_worktrees` for it and no `.claude/worktrees/` directory.
- **SC-005**: Moved to the follow-up spec with US5.
- **SC-006**: Three `printf` sequences into a real PTY yield two `pane://notification` events and one progress signal, and no system banner.
- **SC-007**: Moved to the follow-up spec with review-gate D7 (and Q2 there).
- **SC-008**: For every (event, reply) pair the client admits, and every older server's reply it still reads, the client prints nothing on stdout; every reply it does not admit prints nothing on stdout and exits 2 on `PreToolUse` and 1 elsewhere.

## Assumptions

- The stdin fields beyond the common set, `agent_id`/`agent_type` (SubagentStart), `agent_transcript_path` (SubagentStop), `task_id`/`task_subject`/`task_description`/`teammate_name` (TaskCompleted), `name` with the path printed on stdout (WorktreeCreate), `worktree_path` (WorktreeRemove), are from 2.1.325's own schema (R13) and were not exercised with a model turn; T001b records each from a live run before any handler reads it.
- Whether a runtime older than 2.1.295 ignores an unknown `onFailure` key or discards the settings file is unverified; the version gate exists so that nothing depends on the answer. Whether a version between 2.1.295 and 2.1.324 accepts the six-event file is unverified for the same reason, so those versions get the `PreToolUse`-only file.
- Whether the host still sends `can_use_tool` for a call a `PermissionRequest` hook refused, and whether `PermissionRequest` stdin carries `tool_use_id`, are unrecorded. Nothing in 029 depends on either, because Tervin's `PermissionRequest` hook never refuses (review-gate D3); T001b records both, with the recorder refusing, as evidence for the follow-up spec.
- Whether the six-event file `hook_settings` writes is accepted by 2.1.325 is unexercised: R13 accepted a recorder's file registering all 33 events, from which four events fired and none of the six. T001b runs Tervin's own file before any claim that its registration works (review-gate D4).
- OSC 99's field names (`i`, `d`, `p`) are kitty's as published; the two chunks per notification is the minimum the protocol needs and nothing more is parsed.

## Deferred to a follow-up spec

Decided by the coordinating session on 2026-11-16, after the first review (`review-round1.md`), which holds the architecture decisions for this repository. 029 does not claim these; each goes to a new spec, not yet numbered, with the reason the review gave. `review-gate.md` has the full table and `tasks.md` the moved task ids.

- **`onFailure: "block"` on the `PermissionRequest` handler** (round 1 finding 3): a failing hook would refuse while `can_use_tool` still holds the same call with no deadline, and nothing retires the losing approval.
- **US3, `defer`** (findings 1 and 2): the outstanding-call count does not establish that the turn issued one call, and parking needs one state machine tying approval, session, tool id, input and launch configuration through expiry, answer, resume and replay, which does not exist.
- **US5, Tervin's hook on Codex, with FR-005's fixed socket** (findings 9 and 10): session identity, listener ownership, arbitration against Codex's own approvals and attribution of Tervin's refusals are unspecified, and trust in `hooks/list` is configuration rather than an observed refusal.
- **US6, Tervin's hook on Muse**: the same fixed socket and the same open questions, keyed on `MUSE_SESSION_ID`; the rest of US6 waits on spec 003.

Added after the second review (`review-round2.md`), by the same session's decision:

- **A `PermissionRequest` veto of any kind, and the choice of which route writes its refusal record** (round 2 finding 1): a hook refusal that succeeds can still win while `can_use_tool` holds an approval registered before a deny rule was added, and nothing retires that bridge request; 029 has no mutual exclusion between the two routes. Until then the hook is observational (US2 AS1).
- **Review-gate D7, a Tervin refusal that did not hold** (round 2 findings 2 to 4): echo reconciliation covered `PreToolUse` refusals only, so other refusals would be echoed as `ProviderNative` denials; an error result was read as the echo though a refused call that ran and exited non-zero reports the same flag; and below 2.1.295 a result can arrive before the refusal is recorded. With it go US4 AS2, AS3 and AS5, FR-004's correlation half, the "Refused calls" entity, and the corrected gate sentence.
- **Arbitration authority (`TervinPolicy` on every route)** (round 2 finding 7, and no remaining reader): US4 AS4.
- **US4's Ledger half** (T044 to T046, SC-007, Q2): its row records the overruled refusal D7 would have detected.

## Changes outside this repository

None.

## Decisions for the owner

- `HOOK_TIMEOUT_SECS` = 60 is proposed with its reason; a different hold changes one constant and the sentence that reads it.
- D:492, D:937 and D:1025 state "three and a half seconds" and "fails open" as facts; after this lands the slot reads the constant and the verb, and the design file should say so. The owner updates the design in Claude Design; the product does not wait for it.
