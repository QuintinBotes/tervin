# Feature Specification: Host hooks, every one a host offers, failing closed where it can

**Feature Branch**: `029-host-hooks`

**Created**: 2026-11-03

**Status**: Draft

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
| Spawn and join | D:954-962 (`EK.spawn`, `EK.join`, `RAD.join 20`), hexagon D:987, halo D:991 | A `subagent.progress` from the `SubagentStart` hook is an agent node with a `spawn` edge from its parent; a `subagent.finished` from `SubagentStop` is a join hexagon under it with a `join` edge, rows tool uses, tokens, elapsed from the payload (`events.rs:352-359`). Spec 010 draws; this spec supplies the events with the hook's timing. | No subagent: nothing |
| Needs your answer, deadline word | D:1309-1311, `when: DEADLINE[t.deadline]` D:661 | A deferred request's word: "deferred: the agent's turn ended and resumes when you answer"; a held one: "holds about {N}s, then denied". Buttons unchanged; labels keyed on `interceptable` as `useAgents.ts:638-657` does. | "Nothing is waiting on you." D:1311 |
| Ledger entries | D:1392-1395 (tag, mono main, sub, meta `time  hash`) | A Tervin hook deny is `Refused` with sub "Denied by Tervin's hook; Claude Code loaded N plugins, and a mod among them may have let it run" when `init.plugins` is non-empty; a deny followed by a non-error `tool_result` on the same id is `Observed` with sub "Denied by Tervin's hook; Claude Code ran it anyway". A `TaskCompleted` refusal is `Refused` with main "complete: <subject>". | Product's "Nothing has run yet." (`ui/src/lib/strings.ts:439`, read at `useLedger.ts:264`) |
| Bell | D:72 (badge), D:75-80 (sheet, "desktop only") | Spec 015's row shape for an OSC 9 or OSC 99 notification, same as its OSC 777 row. | "Nothing new." D:79 |
| Settings › Notifications | D:1460 "Gate refused a command" | A `PermissionRequest` deny and a `TaskCompleted` refusal post under this row; channels are spec 015's. | As drawn |
| Isolation | D:501 (`Worktree`) | A worktree Claude asked for through `WorktreeCreate` is listed by `thread_worktrees` beside the Thread's own. | As drawn |
| Runs blurb | D:1267 "what each run read, ran, refused and could only observe" | Every hook run, the user's and Tervin's, is a row with its event, exit code and `is_tervin`. | As drawn |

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

The same settings file registers `PermissionRequest`, `Stop`, `SubagentStart`, `SubagentStop`, `TaskCompleted`, `WorktreeCreate` and `WorktreeRemove` with the same command; the socket server branches on `hook_event_name`. Each event is `Partial` until its first `hook_response` with `is_tervin` arrives.

**Independent Test**: `hooks.rs` tests drive each event's recorded stdin (fixtures under `crates/agent-runtime/tests/fixtures/claude-hooks/`, recorded from a live run on first implementation) through `serve_one` and assert the stdout, exit code and emitted event. `the_settings_register_every_event_this_spec_names_and_no_other` replaces the single-event assertion at `:760`. Live `TERVIN_LIVE_CLAUDE=1`: a subagent run yields `subagent.progress` before any `task_started`, and a `Task` list completion with no observed test run is refused.

**Acceptance Scenarios**:

1. **Given** `PermissionRequest` for a call a standing `Effect::Deny` rule matches, **Then** Tervin prints `hookSpecificOutput.decision {behavior: "deny", message}` and `permission.denied { authority: TervinPolicy }`; **Given** no rule matches, **Then** Tervin prints nothing and `can_use_tool` carries the hold (`claude/mod.rs:1055-1080`). Tervin never prints `allow` here (the hook route, not the prompt's answer).
2. **Given** `SubagentStart`, **Then** `subagent.progress` is emitted with the hook's `agent_id` as `tool_use_id` and `agent_type`, zero counts; **Given** `SubagentStop`, **Then** `subagent.finished` with the transcript path in `raw`; the later `task_started`/`task_notification` for the same id update rather than duplicate.
3. **Given** `TaskCompleted` on a Thread launched from a Board Task whose gates (spec 001) include observed tests and no `test.completed { passed }` since the last prompt, **Then** exit 2 with "Tervin has observed no test run on this Thread; run the suite the Task names" and `permission.denied { action: "complete: <subject>", authority: Tervin }`; otherwise exit 0 and only the `HookRun` row.
4. **Given** `Stop`, **Then** exit 0 always; the instant and `transcript_path` are recorded as the turn boundary spec 030's steer reads. Tervin never keeps a model working past its own stop.
5. **Given** `WorktreeCreate {name}`, **Then** Tervin cuts the worktree with `add_worktree_from` under `worktrees_dir()`, registers it in `AppState::worktrees`, prints its path on stdout and exits 0; **Given** `WorktreeRemove {worktree_path}`, **Then** `retire_worktree` runs without `--force`, a kept worktree is reported under `thread_worktrees` with its uncommitted count, and exit is 0 either way. No `.claude/worktrees/` directory appears in the checkout.
6. **Given** a hook event fired once in a session, **Then** the Thread panel's hook list marks it "fired"; **Given** none has, **Then** the row reads "registered, not consulted yet", the wording of `claude/mod.rs:871-874`.

---

### User Story 3 - A long hold through `defer` (Priority: P2)

Where a person needs longer than the hold, Tervin parks the call instead of refusing it: in `-p`, with exactly one pending tool call in the turn, the hook prints `permissionDecision: "defer"` and exits 0; the turn ends with `stop_reason: "tool_deferred"`; the request stays pending, worded as deferred; the answer resumes the session with `--resume`, the same `--permission-mode` and the same `--settings`, and the re-fired `PreToolUse` is answered from the recorded decision.

**Independent Test**: `hooks.rs`: `defer_is_printed_only_for_a_single_pending_call_in_a_p_run` (two pending `tool_use` ids in the turn: deny with the unanswered reason, because the runtime ignores `defer` there and the tool would run). `claude/mod.rs`: `a_deferred_turn_resumes_with_the_same_mode_and_the_same_gate`. Live `TERVIN_LIVE_CLAUDE=1`: `a_deferred_call_runs_only_after_a_person_answered`, asserting `deferred_tool_use.id` equals the re-fired `tool_use_id`.

**Acceptance Scenarios**:

1. **Given** a held request and the hold about to expire, **When** the turn has one pending call, **Then** the hook prints `defer`, the Thread state shows "paused, waiting for your answer", the Needs-your-answer word reads "deferred".
2. **Given** the person answers deny, **When** Tervin resumes, **Then** the re-fired hook exits 2 with the reason and the Ledger holds one `EnforcedDeny`, not two.
3. **Given** the person answers allow, **Then** the re-fired hook prints nothing and the runtime's own checks still apply (`hooks.rs:19-26`).
4. **Given** `claude --version` below 2.1.295 or an interactive session, **Then** `defer` is never printed.

---

### User Story 4 - Mods, and a deny that did not hold (Priority: P2)

**Independent Test**: `normalize.rs`: `a_tervin_deny_followed_by_a_result_that_ran_is_observed_not_refused` over a recorded `init` with `plugins` and the two messages; `init_plugins_are_read_and_named_in_the_gate_sentence`.

**Acceptance Scenarios**:

1. **Given** `init.plugins` lists any plugin, **Then** `SessionMetadata` carries the list and the Ledger sub for a hook deny names the count (Design authority).
2. **Given** Tervin denied `tool_use_id` X and a non-error `tool_result` for X arrives, **Then** `permission.granted { authority: ProviderNative, scope: "overruled a Tervin denial" }` follows the deny, the row's tag is `Observed`, and the gate sentence for the session gains "one denial was overruled by the host".

---

### User Story 5 - A deny-only hook on Codex, trusted by the user (Priority: P2)

On an app-server Thread (spec 027), a Tervin `PreToolUse` hook sees every tool call, including the ones Codex's sandbox allows without a `requestApproval`. It answers `deny` or nothing, never `ask`, `defer` or `allow`. Its command is stable so its hash is: `<tervin executable> --tervin-hook <fixed socket>`, the Thread resolved from stdin `session_id` against 027's thread ids.

**Independent Test**: first task, a probe: launch `codex app-server` with `-c hooks=<json>` and read `hooks/list` (027's connection); record the `HookTrustStatus`. `crates/agent-runtime/tests/codex_hooks.rs`: the fake app-server over a real pipe emits `hook/started`/`hook/completed` for the hook's `sourcePath` and the adapter upgrades `hooks` to `Supported` for that session; `an_untrusted_hook_is_partial_with_the_tui_sentence`. Live `TERVIN_LIVE_CODEX=1`: a `shell` call Rules refuse is denied with no `item/commandExecution/requestApproval` sent.

**Acceptance Scenarios**:

1. **Given** the hook listed `trusted`, **When** Rules refuse, **Then** stdout is `permissionDecision: "deny"` with the reason, the Ledger row is `EnforcedDeny` attributed to the hook, and Codex's `tooManyDenials` ending is drawn as Codex's.
2. **Given** the hook listed `untrusted` or `modified`, **Then** `hooks` is `Partial` with "Tervin's hook is installed and not trusted; trust it once in `codex` under `/hooks` (hash <first 8>)"; the executable path differs between `pnpm app` and the built `.app`, and the note says a rebuild changes the hash.
3. **Given** `-c hooks=` is refused by this Codex, **Then** no hook is written anywhere, `hooks` keeps spec 027's app-server `Partial` note (Codex's own hooks observed through `hook/started|completed`) with a clause saying Tervin's own hook could not be installed on this Codex, and 027's approvals remain the gate. Tervin never writes `~/.codex/hooks.json` and never passes `--dangerously-bypass-hook-trust`.
4. **Given** `codex exec`, **Then** no hook is claimed.

---

### User Story 6 - Muse hooks, Tervin-authored only where the host takes them (Priority: P3)

**Independent Test**: probe `muse serve -c hooks=<json>` for acceptance; `muse_echo.rs` (spec 003) gains `a_tervin_hook_reaches_the_socket_with_the_session_id` when accepted, else `hooks_stay_partial_and_say_where_muse_reads_them_from`.

**Acceptance Scenarios**:

1. **Given** `-c hooks=` accepted, **Then** the `PreToolUse` handler is `<tervin executable> --tervin-hook <fixed socket>`, the Thread resolved from `MUSE_SESSION_ID`, the answer `permissionDecision: "deny"` or nothing, and a `hookRun` item with `runStatus: blocked` is the observation that upgrades `hooks`.
2. **Given** `-c hooks=` refused, **Then** the note reads "Muse reads hooks from its settings file and `.muse/hooks.json`; Tervin writes neither; the gate is `approval/request`" and nothing is written.
3. **Given** a project `.muse/hooks.json`, **Then** it runs only after the consent spec 003 US4.2 names, and its runs are `ProviderNative` rows.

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

## Requirements

### Functional Requirements

- **FR-001**: `hook_settings` registers `PreToolUse`, `PermissionRequest`, `Stop`, `SubagentStart`, `SubagentStop`, `TaskCompleted`, `WorktreeCreate` and `WorktreeRemove`, each with the one handler, and `onFailure: "block"` on every handler when the discovered version is at least 2.1.295. `HOOK_TIMEOUT_SECS` becomes 60 with its reason rewritten: the runtime's default for a command hook is 600 s, a Thread held a minute with nobody at the sheet is better told to retry, and `defer` is the route for a longer absence. `HOLD_BUDGET` stays `HOOK_TIMEOUT_SECS` minus 1.5 s and its doc stops arguing about failing open: the margin is what gets the reason to the agent before the runtime's own block.
- **FR-002**: `HookDecision` gains `Defer` as a printed decision (US3) distinct from today's silent `Defer` reason, which is renamed `NoObjection`; `tervin_never_returns_allow_so_it_can_only_tighten` keeps `allow` out of every arm. On Codex and Muse the printed set is `deny` or nothing. The `can_use_tool` reply keeps answering `allow` (`claude/mod.rs:1111-1112`), and `docs/AGENTS.md` says why the two differ: `can_use_tool` is the runtime's own prompt, reached only after hooks, deny rules, ask rules, the mode and allow rules have run, so its `allow` is a person answering a question the runtime asked and skips nothing; a hook `allow` runs first and skips the prompt itself (`docs/research/2026-11-03-factory/host-claude.md` §3).
- **FR-003**: `HookGate` replaces its single `confirmed` flag with the set of events that have called in; `permissions()` and `capabilities()` upgrade `native_permission_bridge` on `PreToolUse` or `can_use_tool` as today and draw the other events' state in the hook list. No new `Capabilities` field.
- **FR-004**: The normalizer reads `init.plugins` into `SessionMetadata.plugins` and emits the overrule event of US4; `DecisionAuthority` is unchanged.
- **FR-005**: One fixed socket `<runtime_dir>/hook.sock` for Codex and Muse beside the per-thread Claude socket; the server maps stdin `session_id` to a Thread through the adapters' recorded ids and refuses an unknown one with exit 2 and "Tervin does not know this session", never silence.
- **FR-006**: `signals.rs` gains the OSC 9 text arm and an OSC 99 arm producing `ShellSignal::Notification`; nothing new crosses IPC.
- **FR-007**: `docs/AGENTS.md:463-502`, `hooks.rs:1-40`, `claude/mod.rs:842-916` and `strings.ts` say the hold-and-deny form, name the version gate, and keep "never `allow` through a hook".
- **FR-008**: Every acceptance scenario above that names a live variable is a test behind it and skips with the reason when the binary is absent.
- **FR-009**: The hook server stays in `agent-runtime`, which depends on neither `git-service` nor `tervin-work` (`crates/agent-runtime/Cargo.toml`). The events that need app state (`WorktreeCreate`, `WorktreeRemove`, `TaskCompleted`) are answered through a handler `tervin-app` injects, in the shape of `PermissionArbiter` (`runtime.rs:417-456`), implemented over `place_thread`/`add_worktree_from`, `retire_worktree` and the Task's gates; `agent-runtime` gains no new crate dependency.
- **FR-010**: Principle IV: US1 and US3 change what an unanswered and a deferred approval do, and US4 changes the audit's attribution, so the plan is written and adversarially reviewed before code.

### Key Entities

- **HookRequest** (`hooks.rs:91-100`): one stdin shape for every host; `hook_event_name` selects the handler.
- **Hook event state**: per Thread, per event: registered, fired, denied N; drawn in the Thread panel and the gate sentence.
- **Fixed hook socket**: owner-only, one per user, for hosts whose trust is hash-pinned.

## Success Criteria

- **SC-001**: Under `TERVIN_LIVE_CLAUDE=1` on 2.1.317 with Tervin's socket removed, the requested file is never created and the transcript names the unchecked call; the gate sentence reads "denies".
- **SC-002**: `grep -n "fails open"` over `crates/agent-runtime/src/claude`, `docs/AGENTS.md` and `ui/src` finds only the version-gated sentence.
- **SC-003**: `cargo test -p agent-runtime` records one fixture per registered event with `is_tervin: true`; `every_capability_a_runtime_declares_absent_says_why` and the capability walk pass unchanged.
- **SC-004**: A live Claude Thread that spawns an `isolation: worktree` subagent leaves exactly one entry under `thread_worktrees` for it and no `.claude/worktrees/` directory.
- **SC-005**: On a trusted Codex hook, a refused `shell` call produces an `EnforcedDeny` row and no `requestApproval`; on an untrusted one, `hooks` is `Partial` with the hash.
- **SC-006**: Three `printf` sequences into a real PTY yield two `pane://notification` events and one progress signal, and no system banner.
- **SC-007**: A deny followed by a result that ran is one `Observed` row and never an `enforced_deny`.

## Assumptions

- The stdin fields beyond the common set, `agent_id`/`agent_type` (SubagentStart), `agent_transcript_path` (SubagentStop), `task_id`/`task_subject`/`task_description`/`teammate_name` (TaskCompleted), `name` with the path printed on stdout (WorktreeCreate), `worktree_path` (WorktreeRemove), are from the hooks reference as read on 2026-11-03 and were not exercised on 2.1.317 in this session; the first task records each from a live run before any handler reads it.
- Whether a runtime older than 2.1.295 ignores an unknown `onFailure` key or discards the settings file is unverified; the version gate exists so that nothing depends on the answer.
- The prompt sent on `--resume` after `tool_deferred` is unverified; US3's live test settles it before `defer` is printed in a release.
- `codex app-server -c hooks=...` and `muse serve -c hooks=...` are unverified; each story's first task is the probe and each has a stated no-hook outcome.
- OSC 99's field names (`i`, `d`, `p`) are kitty's as published; the two chunks per notification is the minimum the protocol needs and nothing more is parsed.

## Changes outside this repository

None. The user's one action elsewhere is trusting Tervin's hook once in `codex`'s `/hooks`, which Tervin cannot do for them and says so.

## Decisions for the owner

- `HOOK_TIMEOUT_SECS` = 60 is proposed with its reason; a different hold changes one constant and the sentence that reads it.
- D:492, D:937 and D:1025 state "three and a half seconds" and "fails open" as facts; after this lands the slot reads the constant and the verb, and the design file should say so. The owner updates the design in Claude Design; the product does not wait for it.
