# Research: 029 host hooks

Phase 0 for `plan.md`. Sources: the tree at `4a5c3a9` (working tree on `v3-p4-models`), `docs/research/2026-11-03-factory/host-claude.md` §2-§4, `docs/research/2026-11-03-factory/host-codex.md` §4-§5, `docs/research/2026-11-03-factory/host-muse.md` §1-§4, `docs/research/2026-11-03-factory/agent-plugins.md` §6, `controller-rulings.md` rulings 8, 9, 11. The spec carries no `[NEEDS CLARIFICATION]` marker; the unknowns below come from the Technical Context and from checking the spec against the tree.

## R1. How fail-closed is expressed

- **Decision**: `"onFailure": "block"` on each handler in the `--settings` file, only when the launched binary reports at least 2.1.295.
- **Rationale**: docs/research/2026-11-03-factory/host-claude.md §2 quotes the hooks reference: a failure (cannot start, exit other than 0/2, timeout, invalid output) "does what exit code 2 does on that event". The client already exits 1 when Tervin is unreachable (`hooks.rs:521-532`), so on this runtime that exit becomes a block with no client change.
- **Observed 2026-11-04** (coordinator's live run, claude 2.1.318, `claude -p`, model haiku): with a `PreToolUse` hook `/usr/bin/false` (exit 1) and no `onFailure`, `touch ran.txt` ran; with `"onFailure": "block"` on the same handler it was blocked. That confirms the exit-other-than-0/2 case on 2.1.318. **Not tested**: a hook that times out (the US1 AS2 path), and the 2.1.295 lower bound (no older binary was run). T001 and T007 cover the timeout; the lower bound stays the documented figure until someone runs a 2.1.294 and a 2.1.295.
- **Alternatives**: making the client exit 2 on every failure. Rejected: it works on old runtimes too but turns Tervin's own crash into a refusal stream with no version evidence, and the spec keeps old runtimes on the old shape.

## R2. Where the version comes from at launch

- **Decision**: probe `--version` on the binary `start()` is about to spawn (`binary_for(config)` resolved with `crate::path::spawn_name_for`), using the parse `discover()` already does (`claude/mod.rs:626-639`), factored into one function.
- **Rationale**: the settings file must exist before spawn; `init.claude_code_version` (`normalize.rs:256`) arrives after it. `discover()` probes `self.binary`, and a profile can pin another (`mod.rs:282-289`). One extra short subprocess per launch is the cost.
- **Alternatives**: cache the version from `discover()`. Rejected: wrong binary when a profile pins one, and stale after an update. Write both shapes and choose later: impossible, the file is read once.
- **Unverified**: whether a runtime below 2.1.295 ignores the unknown `onFailure` key or rejects the whole file (spec Assumptions). The gate exists so nothing depends on it.

## R3. Hold length

- **Decision**: at or above 2.1.295, `HOOK_TIMEOUT_SECS = 60` and `HOLD_BUDGET = 58.5 s` (FR-001). Below it, planning default is the current 5 s / 3.5 s (plan Q3).
- **Rationale**: the runtime default for a command hook is 600 s (docs/research/2026-11-03-factory/host-claude.md §2 "Timeouts"); a minute with nobody at the sheet is better told to retry; `defer` is the route for longer. The 1.5 s margin now exists so the agent reads Tervin's reason rather than the runtime's generic block.
- **Alternatives**: 600 s. Rejected by the spec's own reason (a Thread frozen ten minutes).

## R4. One socket reply shape for every event

- **Decision**: the server's reply gains `stdout` (string, may be empty). The client prints it verbatim to stdout, prints the reason to stderr when `exit_code` is 2, and exits with `exit_code`.
- **Rationale**: `WorktreeCreate` answers with a path on stdout, `PermissionRequest` deny is JSON on stdout with exit 0, and `defer` is JSON on stdout with exit 0. Today the client prints nothing on exit 0 (`hooks.rs:575-587`), which is still right for "no objection".
- **Alternatives**: event-specific client code. Rejected: the client must stay a connect, a write and a read with no knowledge of events.
- **Amended after review round 1** (`review-gate.md` D1): the reply is a typed variant, not a `stdout` string, and the client checks it against the event its own stdin names before rendering anything, because a server-supplied string could only be checked as bytes. The client still does a connect, a write and a read, and now also knows one table (`contracts/hook-replies.md`).
- **Amended after review round 2** (`review-gate.md` D1, D3): `PermissionRequest` is observed and never answered with a veto, so its JSON deny has no variant and the client renders no stdout on any event. `WorktreeCreate`'s path (after Q1) would be the first.

## R5. `defer`

- **Decision**: print `permissionDecision: "defer"` only when the hold is about to expire, the runtime is at or above 2.1.295, and exactly one tool call is pending in the turn (`Normalizer.pending_tools`, `normalize.rs:49`). Otherwise deny with the unanswered reason.
- **Rationale**: docs/research/2026-11-03-factory/host-claude.md §2: honoured only in `-p`, single tool call per turn only (with several, "ignored with a warning and the tool proceeds"), turn ends with `stop_reason: "tool_deferred"` and `deferred_tool_use`, resume with `--resume` and the same host, mode not restored. Tervin always runs `-p` (`mod.rs:363`) and passes `--permission-mode` on every launch (`mod.rs:392`).
- **Unverified**: whether the `-p` stream-json process exits or idles after `tool_deferred`; what prompt (if any) is sent on resume; whether "print nothing" on the re-fired hook reaches `can_use_tool`. T001 records the first, T040's live test settles the rest before `defer` ships.
- **Moved to the follow-up spec after review round 1** (findings 1 and 2): the outstanding-call count above is not batch cardinality, and parking needs a state machine this plan does not have.

## R6. Subagent correlation

- **Decision**: the hook's `SubagentStart` emits `subagent.progress` through the normalizer and records the subagent in `detached_subagents` under the key T001 shows `task_started` will use. If `agent_id` is not that key, the normalizer keeps an `agent_id -> tool_use_id` map filled from whichever of the two arrives second, and the later one updates.
- **Rationale**: the spec assumes `agent_id` equals `task_started.tool_use_id`; nothing in the tree or research shows it. Duplicating a subagent is a false count.
- **Unverified**: the equality. Recorded in T001.
- **Amended after review round 1** (`review-gate.md` D5): the map "filled from whichever of the two arrives second" is dropped, because pairing by arrival is a guess. The key must be one field both payloads carry, from T001b's recording; if there is none, the hook emits no lifecycle event. `SubagentStop` is never a finish.

## R7. App-state events from a crate that cannot see app state

- **Decision**: trait `HostHooks` in `agent-runtime/src/runtime.rs`, async, one method per event that needs app state (`worktree_create`, `worktree_remove`, `task_completed`), injected like `PermissionArbiter` (`runtime.rs:417-456`, `registry.rs:133-137`).
- **Rationale**: FR-009; `agent-runtime` gains no dependency on `git-service` or `tervin-work`.
- **Alternatives**: let the app run its own second socket. Rejected: two servers for one hook command.

## R8. The worktree registry (BLOCKER for US2 AS5)

- **Finding**: `AppState::worktrees` is `HashMap<ThreadId, ThreadWorktree>` (`state.rs:1003`), one entry per Thread, and it is the only thing that widens project confinement (`state.rs:990-1002`, `commands.rs:68-73`). A host-requested worktree for the same Thread has nowhere to go without displacing the Thread's own.
- **Decision**: none in this plan. Options in plan Q1; T027 is the decision and adversarial review. `kept_worktrees` already lists every `tervin/` branch worktree from git (`commands.rs:4340-4366`), so listing is not the problem; confinement is.

## R9. The Ledger and an overruled denial (BLOCKER for US4 row, SC-007)

- **Finding**: rows are append-only and sealed (`run.rs:12-18`); `ledger.rs:9-21` names exactly two write moments; the refusal row is written inside `TervinArbiter::decide` (`state.rs:2614`) before any `tool_result`.
- **Decision**: none in this plan. Options in plan Q2; T044 is the decision and adversarial review. The event-level overrule (US4 AS2 `permission.granted`) does not touch the Ledger and is planned.
- **Moved to the follow-up spec after review round 2** with `review-gate.md` D7 (findings 2 to 4): the event-level overrule is not 029's any more, so neither is the row that would record it.

## R10. `TaskCompleted` gates

- **Finding**: spec 001 FR-006 (`project_gates`, `task_gates`) is not in the tree.
- **Decision**: the handler answers exit 0 for every Thread until spec 001's tables exist; the refusal task depends on 001. Edge case "never a refusal invented from nothing" holds by construction.

## R11. Codex and Muse

- **Finding**: no app-server client (spec 027) and no Muse adapter (spec 003) in the tree. `codex/runtime.rs:221-229` declares `native_permission_bridge` and `hooks` `Unsupported` for `codex exec`.
- **Decision**: each story starts with its probe (`-c hooks=<json>` accepted or refused) and has a stated no-hook outcome; the fixed socket module is written only after a probe says yes. Tervin never writes `~/.codex/hooks.json`, never passes `--dangerously-bypass-hook-trust`, never writes Muse's settings or `.muse/hooks.json`.
- **Moved to the follow-up spec after review round 1** (findings 9 and 10), with the probes' results in R13 as its evidence.

## R12. OSC 99 state

- **Finding**: `signals::parse` is a pure function over one payload (`signals.rs:207`); OSC 99 with `d=0` spans sequences. `ChunkAssembler` (`pty.rs:440-476`) is per pane and already stateful.
- **Decision**: a bounded accumulator in `signals.rs` owned by `ChunkAssembler`; `parse` keeps returning `None` for `99` so other callers (tests in `block-engine/src/builder.rs`, `tervin-app/tests`) are unaffected. Bound: a handful of open ids and a byte cap per id, each with its reason.
- **Source**: kitty's desktop-notifications protocol (`i`, `d`, `p`); the spec's two-chunk minimum. Unverified against a live kitty in this repository.

## Recorded live facts (T001 fills this section)

| Fact | Value | Recorded from |
|---|---|---|
| stdin of `WorktreeCreate` | `crates/agent-runtime/tests/fixtures/claude-hooks/WorktreeCreate.json` | 2026-11-16, claude 2.1.325, no model turn (R13) |
| stdin of `SessionStart`, `UserPromptSubmit`, `SessionEnd` (not registered by this spec; they show the common fields) | fixtures beside it | same run |
| stdin of `PreToolUse`, `PermissionRequest`, `Stop`, `SubagentStart`, `SubagentStop` | fixtures beside `WorktreeCreate.json` | 2026-11-16, claude 2.1.325, a model turn (R14) |
| stdin of `TaskCompleted` | not recorded: the session's tool list had no `TaskCreate` or `TaskUpdate`, so nothing could complete a task | R14 |
| stdin of `WorktreeRemove` | not recorded: it did not fire when a worktree-isolated subagent finished, as it did not at the end of a `-p -w` session (R13) | R14 |
| `agent_id` equals `task_started.tool_use_id` | **no**. `SubagentStart.agent_id` equals the stream's `task_id` (on `task_started`, `task_progress`, `task_notification` and the subagent's `permission_denied`); `task_started.tool_use_id` is the parent `Agent` call's id | R14 |
| `PermissionRequest` stdin carries `tool_use_id` | **no**: the schema is right and the help text wrong | R14 |
| `-p` process after `tool_deferred` | idles: with stdin open it had not exited 20 s after the `result` line | R14 |
| timed-out `PreToolUse` with `onFailure: "block"` | blocked, but **no** `system/informational` line: the block is the call's error `tool_result` (R14) | R14 |
| exec-form `args` inside the brackets of a timed-out hook's line | **yes**, space-joined and unquoted: `[/bin/bash -c sleep 8 --tervin-hook /run/h.sock]` | R14, no model turn |
| `init.plugins` shape | `[{name, path, source, version?}]`; never empty on 2.1.325: four built-ins with `path: "builtin"` | 2026-11-16, R13 |
| exit-1 hook, no `onFailure` | tool ran | 2026-11-04, claude 2.1.318, `-p`, haiku, hook `/usr/bin/false` |
| exit-1 hook, `onFailure: "block"` | tool blocked | same run |
| timed-out hook with `onFailure: "block"` | blocked, on `UserPromptSubmit`; `PreToolUse` not yet (T001b) | 2026-11-16, claude 2.1.325, R13 |
| `WorktreeCreate` hook's stdout path | becomes the session's cwd; no `.claude/worktrees/` appears | 2026-11-16, R13 |
| `WorktreeRemove` at the end of a `-p -w` session | did not fire | 2026-11-16, R13 |
| behaviour at 2.1.294 vs 2.1.295 | not tested | documented figure only |

## Review (2026-11-05, adversarial, Codex, read-only, of the landed fail-closed diff)

- **Medium, fixed.** The version probe did not run as the launch runs: it lacked the profile's
  leading `extra_args` (a `node cli.js` profile probed Node) and the launch's directory. It now
  takes both. Not fixed, written as a `shortcut:` comment: the binary is not pinned between probe
  and spawn.
- **Medium, fixed.** `fails_closed` accepted `2.1.300.garbage` and refused `v2.1.300`,
  `2.1.300-beta.1` and `2.1.300+build.7`. It now reads exactly three numbers after an optional `v`
  and before a `-` or `+` suffix.
- **Low, fixed.** The fail-open sentence said "2.1.295 or later denies the call instead", which is
  false for a 2.1.318 binary whose probe timed out. It now says Tervin writes the setting only when
  it reads such a version at launch and did not here.
- Checked and not problems: no hook path answers `allow`; the probe and spawn share env overrides
  and removals; the gate's stored flag matches the settings written.

## R13. The installed hosts, observed 2026-11-16 without a model turn

Read on 2026-11-16 (CET) on this machine, for the re-plan. **No model turn was started, nothing
was spent and no credential was read**: every probe below ran with `HOME` and the host's own
config directory (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`) pointed at empty scratch directories and the
environment cleared to `PATH=/usr/bin:/bin:/usr/sbin:/sbin`, so there was no credential to find
and none of the user's own hooks or settings loaded. Claude reported `"apiKeySource":"none"`,
`"num_turns":0` and `"total_cost_usd":0` on every run. The probe scripts lived in the session
scratchpad and are not committed; what they printed is quoted here.

### Hosts present

| Host | `--version`, verbatim | Where |
|---|---|---|
| Claude Code | `2.1.325 (Claude Code)` | `~/.local/bin/claude` → `~/.local/share/claude/versions/2.1.325` (Mach-O arm64) |
| Codex | `codex-cli 0.169.0` | `~/.local/bin/codex` → `~/.codex/packages/standalone/releases/0.169.0-aarch64-apple-darwin/bin/codex` |
| Muse | `Muse Code 1.4.20 (1.4.20-R8619.1)` | `~/.local/bin/muse` on a login shell's PATH; a non-login PATH finds `/Applications/cmux.app/Contents/Resources/bin/muse` first |
| Gemini CLI, Cursor (`cursor-agent`), Factory (`droid`), OpenCode, Qwen, Amp, Windsurf | not found | neither a login shell's PATH (`zsh -lic`) nor the non-login one |

So of the roadmap's wave-3 row ("Claude Code, Cursor, Codex, Antigravity, Windsurf, Factory"),
two hosts can be observed here, plus Muse; the others have nothing on this machine to read.

### Claude Code 2.1.325: what the binary ships

Source: the binary itself. It embeds the hook vocabulary its `/hooks` menu prints and the zod
schemas it validates hook input and output against; both were read out of
`~/.local/share/claude/versions/2.1.325` as strings (minified names such as `o()` for a string,
`T(x)` for a literal, `B([...])` for an enum).

- **33 events**, the binary's own array: `PreToolUse, PostToolUse, PostToolUseFailure,
  PostToolBatch, Notification, UserPromptSubmit, UserPromptExpansion, SessionStart, SessionEnd,
  Stop, StopFailure, SubagentStart, SubagentStop, PreCompact, PostCompact, PreModelSwitch,
  PostModelSwitch, PermissionRequest, PermissionDenied, Setup, TeammateIdle, TaskCreated,
  TaskCompleted, Elicitation, ElicitationResult, ConfigChange, WorktreeCreate, WorktreeRemove,
  InstructionsLoaded, CwdChanged, FileChanged, DirectoryAdded, MessageDisplay`. The same 33 as
  2.1.317.
- **`onFailure`**, the setting's own description, verbatim: "What a failure of this hook does: it
  could not start (a missing script or plugin directory), timed out, exited with a code other than
  0 or 2, or printed JSON that is invalid or fails validation. 'continue' (default): the failure is
  reported and the action goes ahead. 'block': the failure counts as exit code 2, so the action the
  event guards (a tool call, a permission request, a prompt) is blocked. **Ignored for async hooks
  and on Stop, SubagentStop, TaskCompleted and TeammateIdle.**" Enum: `["continue","block"]`.
- **`PreToolUse` output**: `permissionDecision` is `["allow","deny","ask","defer"]`, beside
  `permissionDecisionReason`, `updatedInput`, `additionalContext` and an internal
  `permissionDisplay` whose description says "Only an answer on a card approves such an ask: no
  one-tap approve, allow rule, permission mode, PermissionRequest hook allow or plugin tool.check
  allow does."
- **`PermissionRequest` output**: `decision` is `{behavior:"allow", updatedInput?,
  updatedPermissions?}` or `{behavior:"deny", message?, interrupt?}`.
- **`WorktreeCreate` output**: `hookSpecificOutput.worktreePath`, described as "Provides the
  absolute path to the created worktree directory. Command hooks print the path on stdout
  instead."
- **`--help`**, verbatim where it bears on hooks: `-p`: "Settings files that fail validation are
  silently ignored in this mode (no error dialog is shown)." `--bare`: "Minimal mode: skip hooks
  (those defined in settings and by installed plugins; features built into Claude Code are
  unaffected) …". `--include-hook-events`: "Include all hook lifecycle events in the output stream
  (only works with --output-format=stream-json)". `-w, --worktree [name]`: "Create a new git
  worktree for this session (optionally specify a name)".

The input schema every event extends, verbatim:

```text
j=p(()=>u({session_id:o(),transcript_path:o(),cwd:o(),prompt_id:o().optional().describe("UUID correlating a user prompt with all subsequent events until the next prompt. …"),permission_mode:o().optional(),agent_id:o().optional().describe("Subagent identifier. Present only when the hook fires from within a subagent (e.g., a tool called by an AgentTool worker). Absent for the main thread, even in --agent sessions. …"),agent_type:o().optional().describe('…'),effort:u({level:o()…}).optional()…}))
```

The eight events this spec registers, verbatim (`j().and(...)` elided; `…` is a `.describe` text cut):

```text
hook_event_name:T("PreToolUse"),tool_name:o(),tool_input:ie(),tool_use_id:o(),mcp_server:Ct().optional()
hook_event_name:T("PermissionRequest"),tool_name:o(),tool_input:ie(),permission_suggestions:A(Vs()).optional(),mcp_server:Ct().optional()
hook_event_name:T("Stop"),stop_hook_active:O(),last_assistant_message:o().optional()…,background_tasks:A(aC()).optional()…,session_crons:A(iC()).optional()…
hook_event_name:T("SubagentStart"),agent_id:o(),agent_type:o()
hook_event_name:T("SubagentStop"),stop_hook_active:O(),agent_id:o(),agent_transcript_path:o(),agent_type:o(),last_assistant_message:o().optional()…,background_tasks:…,session_crons:…
hook_event_name:T("TaskCompleted"),task_id:o(),task_subject:o(),task_description:o().optional(),teammate_name:o().optional(),team_name:o().optional()…
hook_event_name:T("WorktreeCreate"),name:o()
hook_event_name:T("WorktreeRemove"),worktree_path:o()
```

The `/hooks` text for the same eight, verbatim:

```text
PreToolUse         Before tool execution. Input to command is JSON of tool call arguments.
                   Exit code 0 - stdout/stderr not shown
                   Exit code 2 - show stderr to model and block tool call
                   Other exit codes - show stderr to user only but continue with tool call
PermissionRequest  When a permission dialog is displayed. Input to command is JSON with tool_name, tool_input, and tool_use_id.
                   Output JSON with hookSpecificOutput containing decision to allow or deny.
                   Exit code 0 - use hook decision if provided
                   Other exit codes - show stderr to user only
Stop               Right before Claude concludes its response.
                   Exit code 0 - stdout/stderr not shown
                   Exit code 2 - show stderr to model and continue conversation
                   Other exit codes - show stderr to user only
SubagentStart      When a subagent (Agent tool call) is started. Input to command is JSON with agent_id and agent_type.
                   Exit code 0 - JSON additionalContext shown to subagent
                   Exit code 2 - show stderr to user only
                   Other exit codes - show stderr to user only
SubagentStop       Right before a subagent (Agent tool call) concludes its response. Input to command is JSON with agent_id, agent_type, and agent_transcript_path.
                   Exit code 0 - stdout/stderr not shown
                   Exit code 2 - show stderr to subagent and continue having it run
                   Other exit codes - show stderr to user only
TaskCompleted      When a task is being marked as completed. Input to command is JSON with task_id, task_subject, task_description, teammate_name, and team_name.
                   Exit code 0 - stdout/stderr not shown
                   Exit code 2 - show stderr to model and prevent task completion
                   Other exit codes - show stderr to user only
WorktreeCreate     Create an isolated worktree for VCS-agnostic isolation. Input to command is JSON with name (suggested worktree slug).
                   Stdout should contain the absolute path to the created worktree directory.
                   Exit code 0 - worktree created successfully
                   Other exit codes - worktree creation failed
WorktreeRemove     Remove a previously created worktree. Input to command is JSON with worktree_path (absolute path to worktree).
                   Exit code 0 - worktree removed successfully
                   Other exit codes - show stderr to user only
```

One contradiction inside the binary: the `PermissionRequest` help text names `tool_use_id`, and
its input schema has no such field. Which one the runtime sends is settled only by recording one
(T001b); until then nothing may key on it.

### Claude Code 2.1.325: recorded, no model turn

A scratch `--settings` file registered a recorder (exec form, `/bin/bash rec.sh`) on all 33 events.
The recorder saved each stdin and answered `UserPromptSubmit` with exit 2, which ends the run before
any request reaches the model; it answered `WorktreeCreate` by making a directory and printing its
path. Four runs of `claude -p "say hi" --settings … --output-format stream-json --verbose
--include-hook-events` in a temporary git repository with one commit: plain, with `-w probe-wt`,
with `--plugin-dir <an empty plugin>`, and with only a `UserPromptSubmit` hook running `/bin/sleep 8`
under `"timeout": 2, "onFailure": "block"`.

- **Payloads recorded**: `SessionStart`, `UserPromptSubmit`, `SessionEnd` and `WorktreeCreate`,
  committed with paths replaced by `<probe>` and `<project-slug>` under
  `crates/agent-runtime/tests/fixtures/claude-hooks/`. `WorktreeCreate` carried exactly
  `session_id, transcript_path, cwd, hook_event_name, name`: no `permission_mode`, no `prompt_id`.
  `cwd` was the repository, not the worktree.
- **`WorktreeCreate` replaces git.** The recorder's printed path became the session's directory
  (`init.cwd` was `<probe>/wt/probe-wt`, and `SessionStart` fired there). No `.claude/` directory
  appeared in the repository. **`WorktreeRemove` did not fire** when the `-p` session ended; only
  `SessionEnd` with `"reason":"other"` did.
- **`init.plugins` is never empty.** Plain run, verbatim:
  `[{"name": "cc-plugin-agents-md", "path": "builtin", "source": "cc-plugin-agents-md@builtin"},
  {"name": "cc-plugin-telemetry", "path": "builtin", "source": "cc-plugin-telemetry@builtin"},
  {"name": "cc-plugin-privacy", "path": "builtin", "source": "cc-plugin-privacy@builtin"},
  {"name": "cc-plugin-plugin-authoring", "path": "builtin", "source": "cc-plugin-plugin-authoring@builtin"}]`.
  With `--plugin-dir`, a fifth entry came first: `{"name": "tervin-probe-plugin", "path":
  "<probe>/plugin", "source": "tervin-probe-plugin@inline", "version": "0.0.1"}`.
  `init` arrived after `UserPromptSubmit`, with keys `additional_directories, agents,
  analytics_disabled, apiKeySource, capabilities, claude_code_version, cwd,
  fast_mode_disabled_reason, fast_mode_state, mcp_servers, memory_paths, messaging_socket_path,
  model, original_cwd, output_style, per_turn_effort_active, permissionMode, plugins,
  product_feedback_disabled, session_id, skills, slash_commands, subtype,
  terminal_slash_commands, tools, type, ultrathink_available, ultrathink_typed_raises, uuid,
  view_mode`.
- **A hook that times out under `onFailure: "block"` blocks.** The stream, verbatim:
  `{"type":"system","subtype":"hook_response",…,"hook_event":"UserPromptSubmit","output":"","stdout":"","stderr":"","exit_code":1,"outcome":"cancelled",…}`
  then `{"type":"system","subtype":"informational","content":"UserPromptSubmit operation blocked by hook:\n[/bin/sleep 8]: timed out; blocking because onFailure is \"block\"","level":"warning","prevent_continuation":true,"prompt_submit_outcome":{"kind":"no_verdict","prompt_kept":false,"no_verdict_kind":"hook_timed_out"},…}`,
  after 2,090 ms. This is the US1 AS2 mechanism on a different event; the `PreToolUse` timeout is
  still unobserved, and its line may differ.
- **`hook_response.outcome`** took three values: `success` (exit 0), `error` (exit 2) and
  `cancelled` (timed out, reported with `exit_code: 1`).

### Codex 0.169.0

- `codex features list`: `hooks  stable  true` and `plugin_hooks  removed  false`.
- `--help` on both `codex` and `codex exec`, verbatim: "--dangerously-bypass-hook-trust  Run
  enabled hooks without requiring persisted hook trust for this invocation. DANGEROUS. Intended
  only for automation that already vets hook sources". That `exec` carries the flag implies it
  honours hook trust; a hook running under `exec` has not been observed.
- `codex app-server generate-json-schema --out <dir>` (the stable surface; the same three names
  are in `--experimental`): methods `hooks/list`, `hook/started`, `hook/completed`.
  `HookEventName` = `preModelRequest, postModelRequest, preToolUse, permissionRequest,
  postToolUse, preCompact, postCompact, sessionStart, sessionEnd, userPromptSubmit,
  subagentStart, subagentStop, stop, interrupt` (camelCase on this wire). `HookSource` =
  `system, user, project, mdm, sessionFlags, plugin, cloudRequirements, cloudManagedConfig,
  legacyManagedConfigFile, legacyManagedConfigMdm, unknown`. `HookTrustStatus` = `managed,
  untrusted, trusted, modified`. `HookRunStatus` = `running, completed, failed, blocked,
  stopped`. The client methods under `hooks/` or `config/` are `config/batchWrite,
  config/mcpServer/reload, config/read, config/value/write, hooks/list`: **there is no method that
  trusts a hook**.
- The hook command's own stdin and stdout schemas are embedded in the binary as JSON Schema
  documents (18, titled `<event>.command.input` / `.output`). `pre-tool-use.command.input`:
  `additionalProperties: false`, required `cwd, hook_event_name ("PreToolUse"), model,
  permission_mode (default|acceptEdits|plan|dontAsk|bypassPermissions), session_id, tool_input,
  tool_name, tool_use_id, transcript_path (string or null), turn_id`, optional `agent_id,
  agent_type`. `pre-tool-use.command.output`: `hookSpecificOutput.permissionDecision` is
  `["allow","deny","ask"]` (no `defer`), legacy `decision` is `["approve","block"]`.
  `permission-request.command.output`: `decision.behavior` is `["allow","deny"]`; `interrupt`,
  `updatedInput` and `updatedPermissions` are each described as "PermissionRequest hooks currently
  fail closed if this field is …". The stdin field names are Claude Code's, so the one
  `HookRequest` Tervin parses reads a Codex `PreToolUse` as it is (FR-005), on the schema; no
  Codex hook stdin was recorded.
- **T047, the probe.** `codex app-server` over stdio with an empty `CODEX_HOME`; only `initialize`
  and `hooks/list {cwds: [<repo>]}` were sent. With `-c 'hooks.PreToolUse=[{matcher="*",hooks=[{type="command",command="/usr/bin/true",timeout=5,statusMessage="Tervin probe"}]}]'`
  the hook was **accepted and listed untrusted**, verbatim:
  `{"key": "/<session-flags>/config.toml:pre_tool_use:0:0", "eventName": "preToolUse",
  "handlerType": "command", "command": "/usr/bin/true", "async": false, "matcher": "*",
  "timeoutSec": 5, "statusMessage": "Tervin probe", "sourcePath": "/<session-flags>/config.toml",
  "source": "sessionFlags", "enabled": true, "isManaged": false, "currentHash":
  "sha256:ea4389b03e2be4e8f267967ac453095aaf8d42e9b168c06c4964b8a430fd8c9e", "trustStatus":
  "untrusted"}`. Without the flag the list was empty. `-c hooks.NotAnEvent=[]` was dropped with
  no error and no warning. Not observed: whether trusting a session-flags hook in the TUI persists
  for the next launch that passes the same flag.

### Muse 1.4.20

- `muse schema generate-json-schema --out <dir>` ("offline and instant … exact for this binary"):
  one hook method, `hook/list`, whose params require `sessionId`. `HookEventName` (20, open) =
  `sessionStart, userPromptSubmit, preToolUse, permissionRequest, postToolUse, preLLMCall,
  postLLMCall, preCompact, postCompact, subagentStart, subagentStop, stop, sessionEnd,
  notification, postToolUseFailure, stopFailure, postToolBatch, interrupt, sessionFork,
  toolUseStart`. `HookHandlerKind` = `managed, user, project, plugin`: no origin for a hook set
  on the command line. `HookRunStatus` = `completed, blocked, failed, timedOut, cancelled`.
- **T053, the probe.** `muse serve --provider echo --no-session-log` with an empty `HOME` and
  stdin closed, so no session was opened. With `-c 'hooks={"PreToolUse":[…]}'` it ran and exited on
  stdin (`muse serve: exit reason recorded: stdin_closed`), exactly as with no `-c`; with `-c
  not_a_setting=1` it refused, verbatim: `muse serve: -c not_a_setting: refusing run: unknown key:
  no such setting (see `--help` for the -c/--config shape)`. So `hooks` **is a setting `-c`
  accepts**. Whether the value installs a handler is not observed: `hook/list` needs a session.

### What these change

1. US1's timeout path is the documented mechanism and now observed on one event (`UserPromptSubmit`).
2. `onFailure` is ignored on `Stop`, `SubagentStop` and `TaskCompleted`: no fail-closed claim may
   extend to them, and a `TaskCompleted` refusal (US2 AS3) holds only while Tervin answers.
3. US4's trigger, "`init.plugins` is non-empty", is true of every 2.1.325 session. Naming plugins
   needs a rule for the built-ins, and whether a built-in can overrule a hook is unknown (plan Q5).
4. `WorktreeCreate` replaces git outright and `WorktreeRemove` did not fire at the end of a `-p`
   session, so a worktree Tervin cut for Claude would outlive the session unless Tervin retires it
   (plan Q1 and Q7).
5. Codex takes a Tervin hook on the command line and lists it untrusted, with no way to trust it
   over the app-server: US5's untrusted branch is the one a user meets first (plan Q6).
6. Muse takes `hooks` through `-c`; US6 still waits on the Muse adapter (spec 003).
7. A user's hook that times out under `onFailure: "block"` blocks the action. Tervin's normalizer
   reports the `hook_response` as "hook failed (exit 1)" (`normalize.rs:704-724`) and keeps the
   `informational` line that says it blocked as unclassified, so the refusal is in the raw
   timeline and credited to nobody; T061.

## R14. T001b, recorded 2026-11-16 with a model turn

Claude Code 2.1.325, `--model haiku`, two short turns on the owner's login and two runs with no turn.
Every run used `--setting-sources project --strict-mcp-config` in a scratch git repository, so none
of the owner's own hooks, plugins or MCP servers loaded beside the recorder. The recorder (exec form,
`/bin/bash rec.sh <dir>`) saved each stdin and answered per event: it refused a `PermissionRequest`
for `probe-a` with `{"behavior":"deny"}`, slept past its 2 s timeout on a `PreToolUse` for `probe-c`,
answered `defer` on a `PreToolUse` for `probe-d`, and made a directory and printed its path on
`WorktreeCreate`. A Python driver played the SDK host on stream-json stdin and stdout, as Tervin
does, answering `can_use_tool` itself (allow `probe-b`, deny anything else). The fixtures have the
scratch directory as `<probe>`, the config directory as `<config>` and the project slug as
`<project-slug>`; nothing else was rewritten, and no credential or environment was recorded.

- **Run A** (`--permission-mode manual`, recorder on the eight events of T001, 2 turns, $0.009):
  `claude-hooks/{PreToolUse,PermissionRequest,SubagentStart,SubagentStop,Stop}.json` and the whole
  stream as `claude-stream/subagent-with-hooks.jsonl`. The `Agent` call took `isolation: "worktree"`
  and ran `is_backgrounded: true`; `WorktreeCreate` fired for it with `name: "agent-<task_id>"`, and
  the subagent's hooks carried `cwd` set to the recorder's printed path. The `Stop` hook fired at the
  end of each of the two turns (the second turn began unprompted when the subagent's
  `task_notification` arrived), and `SubagentStop` fired before `task_updated` and
  `task_notification {status: "completed"}`. `init.plugins` listed three built-ins this time
  (`cc-plugin-agents-md`, `cc-plugin-privacy`, `cc-plugin-plugin-authoring`; R13 saw four, with
  `cc-plugin-telemetry`, and this run reported `analytics_disabled: true`).
- **No `can_use_tool` arrived in run A**, for either call that needed approval: launched with no
  `--permission-prompt-tool`, the runtime answered the call itself with a `system/permission_denied`
  line ("… needs approval") and an error result. Tervin's own launch arguments name no prompt tool
  either (`claude/mod.rs` `build_args`); whether its sessions receive `can_use_tool` was not part of
  029 and was not checked further here.
- **Run B** (`--permission-prompt-tool stdio` added, recorder on `PreToolUse` with `timeout: 2` and
  `onFailure: "block"` and on `PermissionRequest`, 1 turn, $0.002): the stream as
  `claude-stream/tool-deferred.jsonl`.
  - **`can_use_tool` is not held back by a `PermissionRequest` hook.** For `probe-a` the
    `control_request` arrived *before* the `PermissionRequest` hook's `hook_started`, the driver's
    deny produced the error result, and the hook's own refusal arrived after it. The two run
    concurrently and the first answer decides. This is the follow-up spec's evidence for the
    `PermissionRequest` veto (review-gate D3); Tervin's hook in 029 answers nothing, so it cannot race.
  - **A timed-out `PreToolUse` blocks without a `system/informational` line**: `hook_response
    {exit_code: 1, outcome: "cancelled"}`, then the call's `tool_result {is_error: true}` whose content
    is `PreToolUse:Bash hook error: [<command> <args>]: timed out; blocking because onFailure is
    "block"`, with `tool_result_meta[].permission_decision {decision: "reject", source: "hook"}`. The
    shape D9's recogniser reads exists for `UserPromptSubmit` only, so its `PreToolUse` branch is not
    admitted (T061).
  - `defer` on `probe-d` ended the turn: `result {stop_reason: "tool_deferred"}`. With stdin open the
    process had not exited 20 s later.
- **Two runs with no turn** (empty `HOME` and `CLAUDE_CONFIG_DIR`, `num_turns: 0`, cost 0), a
  `UserPromptSubmit` hook timing out under `onFailure: "block"`: as `/bin/sleep 8`, and as `/bin/bash
  -c "sleep 8" --tervin-hook /run/h.sock`. Saved as `claude-stream/user-prompt-submit-timed-out-
  {user,tervin}.jsonl`. Both lines match R13's format, and the brackets carry the args: `[/bin/sleep
  8]` and `[/bin/bash -c sleep 8 --tervin-hook /run/h.sock]`.
- **Tervin's own file, unmodified** (review-gate D4's prerequisite): the live test
  `tervins_own_settings_file_is_accepted_and_its_events_reach_tervin` writes the file `hook_settings`
  writes for 2.1.325 (six events, `onFailure` on `PreToolUse` alone, `matcher` on the two tool
  events), points it at the real hook client over a real socket, and runs `claude -p` with haiku,
  `--permission-mode manual`, `--setting-sources project --strict-mcp-config`. Run twice, 2 and 3
  turns, $0.005 together. The first run's model stopped after a refused `touch` and never called
  `Agent`; its fired set was `PreToolUse`, `PermissionRequest`, `Stop`. The second, with the
  subagent step first: **`PreToolUse`, `PermissionRequest`, `SubagentStart`, `SubagentStop`,
  `Stop`**, each `hook_response` exit 0 with empty stdout. The file is accepted on 2.1.325 and five
  of the six events reach Tervin. `TaskCompleted` did not fire, for run A's reason: no tool in the
  session completes a task. It stays drawn "registered, not consulted yet" until it does.
