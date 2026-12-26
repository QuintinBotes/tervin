# Feature Specification: Muse Code runtime adapter

**Feature Branch**: `003-muse-runtime`
**Created**: 2026-11-03 (rewritten 2026-11-03 against `4a5c3a9`)
**Status**: Draft. Amended 2026-11-16 after review round 1 (`review-round1.md`): how a request
that is not a shell command is rated (US2.7, FR-012), questions that time out (Edge Cases,
FR-010), and when Muse's models are read (FR-005). Each amendment is a decision of the
coordinating session; `review-gate.md` "Round 1 findings and answers" records them.
**Input**: "Build for Claude, Codex and Muse so it works everywhere and Tervin is the main surface and terminal."

## Context

Four adapter families exist, `crates/agent-runtime/src/{acp,claude,codex,local}/`, registered in
`RuntimeRegistry::new` (`crates/agent-runtime/src/registry.rs:133-160`); Claude and every ACP agent
take the Rules arbiter, Codex does not because `codex exec` never asks (`registry.rs:141-144`;
spec 027 moves Codex to `codex app-server`). There is no Muse code in `crates` or `ui/src` (grep,
2026-11-03); the word appears only in `docs/superpowers/TODO.md:20` and the factory plan. Muse Code
1.4.14 is installed: `muse --version` prints `Muse Code 1.4.14 (1.4.14-R7309.1)`, and
`~/.local/bin/muse` is a bash launcher that execs `muse-bin-1.4.14-R7309.1` beside it and checks
for updates every `MUSE_UPDATE_INTERVAL_SECONDS` (default 3600) unless `MUSE_NO_AUTO_UPDATE=1`
(the launcher's own text, read 2026-11-03). What
`tervin_core::binaries` resolves is the launcher, so the binary behind it can move between launches.

The wire is MSP v1 over stdio. `muse serve --help`: the client owns stdin and stdout; sandbox
posture and session durability are fixed per host process; "approval mode ... is selected on the
wire, so there is no approval flag here". `muse schema generate-json-schema --out DIR` exports the
installed schema offline: `schemaVersion: 1`, fingerprint `sha256:c94c3d1f…`, 70 methods, 45
notifications, two server-to-client requests, `approval/request` and `userInput/request`
(`manifest.json` and `msp.schema.json` in the output directory, generated 2026-11-03; regenerate
them to re-check). Facts the old spec had wrong, each read from that schema, `muse serve --help`
or the owner's Muse settings:

- The start-time mode is `SessionStartParams.approvalMode`; `session/setApprovalMode` is the
  mid-session switch. `ApprovalMode` is closed: `allowAll | promptUnmatched | onRequest |
  denyUnmatched`. `denyUnmatched` never asks a client (an unmatched stage fails with a typed
  denial); `onRequest` lets Muse's own pre-filter pass stages silently, which Tervin can only draw
  as observed; `promptUnmatched` prompts on every stage without a saved allow rule
  (`~/.config/muse/approval-policy.json`). The owner's host default profile is `:unrestricted`
  (`~/.config/muse/settings.json:31`, "no approval and no sandbox"), so `permissionProfile` is
  passed explicitly on `session/start`.
- Approvals have no timeout ("the runtime starts no timer"): a pending approval parks its turn,
  blocks idle unload and survives restarts; under `--no-session-log` it ends with the process.
  `approval/request` is acknowledged with `{}`; the decision is `approval/decide {commandId,
  sessionId, approvalId, choiceId, requirementId, feedback?}` where `requirementId` echoes
  `currentRequirementId` (stale: -32053) and `choiceId` is one of `availableChoices` (never built:
  -32052); `terminal: false` means another stage follows; `approval/resolved.resolvedBy` is
  `user | policy | llmJudge`.
- `--provider echo` runs the host with no model call (`muse serve --help`); whether echo ever
  issues a tool call is unverified (no echo turn has been run), so it cannot be the gate test's peer. Stint drives Muse
  through `muse exec --json`, a different vocabulary from MSP view events: reference only.

Reused from the tree: `AgentRuntime`/`AgentSession` (`crates/agent-runtime/src/runtime.rs:481-509,
627-662`), `LaunchConfig` with `cwd`, `binary`, `model`, `effort`, `permission_mode`, `env`
(`runtime.rs:149-193`), `LaunchOptions`/`LaunchChoice.efforts` (`runtime.rs:513-570`),
`PermissionArbiter`/`ArbiterRequest`/`ArbiterDecision` (`runtime.rs:417-477`) as ACP calls it
(`acp/mod.rs:978-1003`), `Capabilities` (`crates/tervin-core/src/capability.rs:99-142`),
`CostSnapshot` with four disjoint token fields (`crates/tervin-core/src/events.rs:204-239`),
`runtime.unclassified` plus `TervinEvent.raw` (`events.rs:35, 539`), `DecisionAuthority::ProviderNative`
(`events.rs:192-199`), `Located::Unproven` (`crates/tervin-core/src/binaries.rs:87-98`), the open
deadline kind (`ui/src/lib/deadline.ts:41-48`, `ui/src/lib/strings.ts:922-923`), and the real-pipe
test shape of `crates/agent-runtime/tests/acp_session.rs:1-70`.

## Design authority

- Launch modal, `Tervin.dc.html:414-456`. The Model picker (D:424-434) groups rows under a header
  (D:429 `mo.group`); `MODELS` (D:493-499) has Anthropic, OpenAI, Google, Local and no Muse group:
  a design gap, composed as a fifth group "Muse Code" with the same row. A row's `why` (D:496
  "codex not found on PATH") is `Located`'s sentence for `muse`. The runtime line (D:433, computed
  at D:1499 "Runs on <runtime> at <path>") reads "Runs on Muse Code <version> at <resolved path>".
  Empty: `model/list` returned no rows, so the note slot (D:429 `mo.note`) reads "Muse reported no
  models (catalogue: <source>)" and Launch stays enabled on the host's default model. Not read:
  nobody has pressed "Read Muse's models" since the app started (FR-005), so the note reads "Muse's
  models have not been read; read them in Settings, or launch on Muse's default model", never
  "reported no models", and Launch stays enabled.
- Thread card and graph node, D:563-568: `name` "Muse Code"; `tag` derived by
  `ui/src/surfaces/terminal/useFleet.ts:62-66` ("MUS"); `rate` is tokens in the last turn with
  its interval named, never tok/s (ruling 6, R8).
- Dock inspector sheet, D:370-392, gate rows D:938-940 (Command, Classified, Verdict, Answered in,
  Deadline kind, Ledger). `DEADLINE` (D:492) names ACP and the Claude hook only; a Muse request
  draws the product's open kind, "waits for your answer" / "The agent waits for as long as you
  take." (`strings.ts:922-923`); the missing sentence at D:492 is a design gap. While the request
  is pending the "Answered in" row (D:939) reads "waiting since <HH:MM:SS>", the time the request
  arrived, and never a countdown. The deadline flag box (D:377-382) is never set on a Muse gate:
  nothing expires.
- A `userInput/request` is drawn nowhere in the design: composed from the inspector sheet, kind
  chip "Question" (D:373), the 2 to 3 options as the sheet's 30px actions (D:388-390). Design gap.
- Settings → Model providers, D:1426-1431: the Muse row is spec 009's; this spec supplies its
  `Discovery` (path, version, `Located` sentence) and one control, "Read Muse's models" (FR-005),
  with its sentence beside it. Design gap: the row has no such control in the design.

## User Scenarios & Testing

### User Story 1 - Start a Muse Thread from Tervin (Priority: P1)

A user launches a Thread on Muse Code from the composer or a Board Task and works with it as with
Claude: messages stream, tool calls and edits appear as Blocks and timeline items in the Thread's
worktree, and the status bar shows the model the session reported.

**Why this priority**: without it Muse is not a Tervin runtime.

**Independent Test**: `crates/agent-runtime/tests/muse_echo.rs` launches runtime `muse` with
`--provider echo` over a real pipe in a temporary Git repository, returning early with the
`Located` reason when `muse` is absent.

**Acceptance Scenarios**:

1. **Given** `muse` resolves through `tervin_core::binaries` (or `LaunchConfig.binary` names an
   install), **When** the user launches, **Then** Tervin spawns `<absolute path> serve` with cwd =
   the worktree and `MUSE_NO_AUTO_UPDATE=1`, sends `initialize {clientInfo: {name: "tervin",
   version}, capabilities: {userInputDialogs: true}}`, `initialized`, `session/start {commandId:
   <UUIDv7>, workspaceRoot: <worktree>, approvalMode: "promptUnmatched", permissionProfile:
   <gating profile>, modelId?, config: {mcpServers}}`, then `turn/start` with the prompt;
   `agentMessage` deltas arrive as `agent.message`, `turn/completed {terminal: completed}` as
   `thread.state` idle.
2. **Given** a `toolCall` item, **Then** `item/started` is `tool.requested`, `item/delta` on field
   `output` is `command.output`, `item/completed` with `patchSummary {files, added, removed}` is
   `patch.applied` per file, `failureKind` is `tool.completed {is_error: true}`. A `userShell`
   item (user-typed, `turnId` null) is a `command.*` sequence credited to the human.
3. **Given** an item kind, method or notification the adapter does not map, **Then** it is
   `runtime.unclassified` with `source_type` = the method or `kind` and `raw` set.
4. **Given** `muse` is absent from the inherited PATH, **When** Settings lists runtimes, **Then**
   the row says not installed only when the login shell answered and otherwise carries
   `Located::Unproven`'s reason; the Discovery note carries `muse --version`'s text.
5. **Given** `InitializeResult.schema.fingerprint` differs from the tested one, **Then** the
   session continues (the schema calls it "a warning condition"), the Thread panel reads "schema
   <installed> differs from <tested>", and every capability not observed on this fingerprint is
   `Partial` with that note (spec 033 draws the drift row in Settings).

### User Story 2 - Muse approvals answered by Tervin Rules (Priority: P1)

When Muse asks to run a shell stage, write a file, open a host or call a tool, the request reaches
the Rules engine and the approval sheet, and a denial is a denial Muse honours.

**Why this priority**: the gate is the product; MSP offers a real request, so "observed" would
be dishonest.

**Independent Test**: `crates/agent-runtime/tests/muse_session.rs` drives a hand-written MSP peer
over a real pipe (a Python script in the shape of `acp_session.rs:40-70`) that handshakes and sends
`approval/request` for `subject {kind: "shell", command: "touch side-effect", stages: [...]}` with
choices `approved`, `approvedForSession`, `denied`; the test arbiter denies. Asserts: the peer got
`{}` as the JSON-RPC response first, then `approval/decide` with the `denied` choice, the echoed
`requirementId`, `feedback` only when `acceptsFeedback`; no `side-effect` file; `permission.denied`
carries `DecisionAuthority::Tervin`. A second scenario allows and asserts `approved`, never
`approvedForSession`. Behind `TERVIN_LIVE_MUSE=1` the same file runs the real host in a workspace
with no saved rules and asserts a prompt arrives and the denied command left no file.

**Acceptance Scenarios**:

1. **Given** `approval/request`, **Then** `subject.kind == shell` reaches the arbiter with
   `subject.command` and every `stages[].argv`; `fileAccess` with its workspace-relative `path`
   and `access`; `network`, `unixSocket`, `process`, `tool` and any unrecognised kind reach it
   under that kind's name and are never auto-approved. The sheet shows `stages` and
   `suggestedPrefix.label` as text; no Tervin rule is ever written from a `rulePreview`.
   `protectedWrite: true` offers the user only what Muse offers: allow once or reject.
2. **Given** the arbiter answers Allow, **Then** the choice sent has `decision: approved`,
   `scope: once`; `approvedForSession` and `approvedPolicyAmendment` are never sent by a rule or
   a default (a standing grant is the user's, as `acp_session.rs:19-21` holds for ACP). This is
   Tervin answering the runtime's own question, the ACP shape, not a hook `allow`.
3. **Given** `terminal: false`, **Then** the next `approval/request` for the same `approvalId` is
   a new row with its own digest, never a reuse of the answered one.
4. **Given** `approval/resolved` with `resolvedBy: policy` or `llmJudge`, **Then** the row reads
   "allowed by Muse's <policy|judge>, not by Tervin" with `DecisionAuthority::ProviderNative`.
5. **Given** any launch, **Then** the mode is `promptUnmatched`; a profile or `.tervin/` file
   naming another mode is refused with that mode's sentence, each true of what the mode does:
   `allowAll` "Muse allowAll would run every stage without asking Tervin"; `onRequest` "Muse
   onRequest would let its own pre-filter pass stages without asking Tervin"; `denyUnmatched`
   "Muse denyUnmatched would refuse every stage no saved rule allows, without presenting it to
   Tervin". (Round 1: `denyUnmatched` denies unmatched stages; it never lets them run.)
6. **Given** a pending Muse approval when Tervin quits, **Then** Tervin decides nothing: stdin
   closes, the approval stays parked in the durable session, and the Ledger row reads "unanswered;
   parked in Muse session <sessionId>". Muse's schema says `session/resume.pendingRequests`
   re-issues it (research R5); no session has shown that yet, so the row does not promise it, and
   T025 and T043 are where it is first seen.
7. **Given** a request whose subject is not a shell command with a command line, **Then** it is
   never classified as shell text: its rating comes from its kind, and its reason names the kind
   (FR-012). `fileAccess` is Low only when `access` is exactly `read` and `path` places inside the
   project; a write, any other access, an absent path or a path outside the project is at least
   Moderate; `network` is at least Moderate; `computerUseTakeover` is High; every other kind,
   unrecognised ones included, is High and kept under its own name. Under `HumanOnce` every one of
   them, a Low read included, still waits for a person.

### User Story 3 - Models, efforts, cost and resume (Priority: P2)

The launch modal offers Muse's models and each model's own efforts; the status bar shows the model
the session reported; a Thread resumes with `session/resume`.

**Independent Test**: in `muse_echo.rs`, `launch_options()` after `read_models()` equals `models[]`
by `modelId` with `efforts` from `variants`; the group is labelled with `ModelListResult.source`
when it is not `providerCatalog`; after `session/modelChanged`, `SessionMetadata.model` equals its
`modelId`.

**Acceptance Scenarios**:

1. **Given** `ModelCatalogEntry`, **Then** `LaunchChoice {value: modelId, label: displayLabel,
   note: cost strings verbatim when `cost` is non-null, efforts: variants}`; `variants ==
   "unknown"` leaves `efforts` empty and the control hidden (`runtime.rs:552`); `isDefault`
   preselects; the eight efforts `none … ultra` are offered only as the model names them.
2. **Given** `LaunchConfig.effort`, **Then** the first `turn/start` carries `reasoningEffort` and
   `session/setReasoningEffort` sets the session's; `session/reasoningEffortChanged` is what the
   panel shows, never the requested value.
3. **Given** `session/tokenUsage`, **Then** `cost.updated` carries `output_tokens`,
   `cache_read_tokens`, `cache_write_tokens`, `model` from `modelId`, and `input_tokens` only
   once a live session has shown whether `inputTokens` includes `cachedTokens` (the fields are
   disjoint by contract, `events.rs:204-206`); `total_cost_usd` is `cumulative.cost.usd` only when
   `partial` is false, else absent with the capability note saying why. `usage/read` is a
   subscription window in percent, not money, and is not mapped. `session/contextUsage` fills
   `context_used` and, only when `windowTokens` is present, `context_window`.
4. **Given** `SessionMetadata.resume_id = sessionId`, **When** resumed, **Then** `session/resume
   {sessionId, history: "auto"}` replays history, re-issues pending requests, is followed by
   `session/setApprovalMode {mode: "promptUnmatched"}` and refused unless Muse answers that mode
   (it has none of its own to name, research R11), and
   `lastTurn.reason` (`crash`, `crash_inferred`, `incomplete`) is drawn as the previous turn's
   ending, never as completed.

### User Story 4 - What Muse loaded, per Thread (Priority: P3)

**Independent Test**: in `muse_echo.rs`, `skill/list`, `plugin/list` and `hook/list` are read after
`session/start`; `SessionMetadata.slash_commands` equals the skill selectors and `hook_runs`
grows by one per `hookRun` item with `runStatus` as `outcome`.

**Acceptance Scenarios**:

1. **Given** the three queries need a `sessionId`, **Then** Settings without a live Thread does
   not call them; the per-host inventory from `muse skills list --json` and `muse plugins list
   --json` is spec 004 US3's per-host rows in the Context panel.
2. **Given** the workspace's `.agents/`, `.muse/hooks.json`, `.mcp.json` and AGENTS.md (`.mcp.json`
   since 1.5.5, whose `--trust-workspace` also starts a project's MCP servers, research R11), **Then**
   `--trust-workspace` is passed only after the user consented to their bytes: a SHA-256 digest
   over those files, taken the way `.tervin/`'s is (`crates/block-engine/src/workspace_dir.rs:494`)
   and recorded the way `workspace_dir_consent` records it (`crates/tervin-app/src/commands.rs:8030`),
   is a second consent, because the `.tervin/` digest covers only `.tervin/`'s members
   (`workspace_dir.rs:128-146`); a changed byte withdraws it as `Consent::Stale` does. Until then the panel
   reads "workspace untrusted: project skills, rules and hooks not loaded", which is what Muse
   reports (`project-skills-untrusted`). Two limits, said on the trust sheet (round 1): trust is
   per host process, so a changed byte withdraws it for the next launch, and whether a running
   trusted host re-reads those files is not observed; and the digest covers the four named paths,
   which Tervin has not shown are everything a trusted host loads.

### Edge Cases

- `muse serve` exits mid-turn: `thread.failed {reason}` names the exit code by Muse's table (0
  drain, 1 unhandled, 2 usage, 3 configuration, 4 session lease held elsewhere, 5 SDK surface,
  other or signal = crash); `session/closed` is never sent on a crash, so none is waited for.
- **Superseded on engagement by `review-gate.md`'s correction**: it is the person's first press, key or
  focus in a question, and never its display. What follows is kept as first written.
- `userInput/request` is `question.asked`. When `autoResolutionMs` is set, Muse settles a prompt
  nobody engaged with as `timedOut` after that many milliseconds per question (research R8).
  Tervin sends `userInput/engaged` only when the window reports the question card drawn: mounted
  in a window whose document is visible (`thread_question_seen`, FR-010). Delivery of the event is
  not drawing, and the backend never engages on its own. Muse's schema describes `engaged` as "the
  user started interacting"; Tervin sends it on display, which is the coordinating session's
  reading (a person shown a question has started on it). Engagement is not an answer.
- **A question can time out unseen.** One that arrives while no Tervin window is open, or whose
  card has not been drawn (the Agents surface not open, its chunk still loading, the window
  hidden), is not engaged, and Muse can settle it `timedOut` before anyone sees it. Tervin says so
  in docs/AGENTS.md (T035) rather than implying every question reaches a person.
- `userInput/settled`: `answered` with `decidedByCommandId` equal to the `commandId` of Tervin's own
  `userInput/answer` is `question.answered`, and only that. Every other settlement, `timedOut`
  included and any outcome Tervin does not know kept under its own name, is `question.closed
  {question_id, outcome}`, drawn as "timed out, unanswered" for `timedOut` and "<outcome>,
  unanswered" otherwise; its `answers` stay in `raw` and are never shown as the person's. A
  timeout is never recorded as an answer or as consent, whether the window was open, closed or not
  yet drawn. What Muse does after its own timeout is Muse's; Tervin records that nobody answered.
- A press after the settlement sends nothing when Tervin has already seen `userInput/settled`; if
  the two cross, Muse refuses it `-32056 userInputAlreadySettled`. Either way the card says "This
  question timed out before it was answered; Muse did not receive your answer", and no
  `question.answered` is emitted.
- A `subagent` item is `subagent.progress`/`subagent.finished`, `childSessionId` kept in `raw`;
  its `usage` is never folded into the Thread's cost (the wire says so).
- `--disable-sandbox`, `--disable-shell`, `--disable-write`, `--no-session-log` and `--listen` are
  never passed; `sandboxAvailability` and `sandboxUnavailableReason` go to spec 008's Isolation
  row verbatim, and a missing reason is drawn as missing.
- A prompt while busy queues (`ifBusy: queue`); `turn/steer` is spec 030's; `concurrent_turns`
  is `Partial` with "queued for the next turn". `--approval-judge` is not a `serve` flag; the
  judge appears as `resolvedBy: llmJudge` (US2.4).

## Requirements

### Functional Requirements

- **FR-001**: `crates/agent-runtime/src/muse/{mod.rs, protocol.rs, normalize.rs}` implement
  `AgentRuntime` and `AgentSession` for runtime id `muse`, display name "Muse Code",
  `Tier::Structured`, line-delimited JSON-RPC 2.0 over the child's stdio; named in
  `docs/ARCHITECTURE.md` "## The shape" (`ui/src/lib/docs.cratemap.test.ts:101-125`).
- **FR-002**: `RuntimeRegistry::new` registers it with the arbiter (`registry.rs:136-139` shape);
  `FAMILIES` in `crates/tervin-app/tests/capability_surface.rs:657-667` gains `("muse", "the Muse
  Code adapter")`; `AGENT_NAMES` in `ui/src/surfaces/ledger/useLedger.ts:19-29` gains `muse`.
- **FR-003**: Every approval passes the arbiter with `wait: None` (`acp/mod.rs:988-995`); the
  answer is a choice from `availableChoices`, `scope: once`, the echoed `requirementId`; never
  `allowAll`, `approvedForSession` or `approvedPolicyAmendment`. A request with no `denied`
  choice stays unanswered and reads "Muse offered no refusal". `permissionProfile` is always
  explicit [NEEDS CLARIFICATION: the gating profile's id; the first task starts a session on
  each id the host's documentation names ("Ask me", "Auto-review", "Read-only") and keeps the one
  on which a shell stage with no saved rule produces `approval/request`; `permissionProfile/list`
  is not on the stable surface].
- **FR-004**: `native_permission_bridge` starts `Partial` ("Muse asks Tervin through
  approval/request; unproven until the first request is answered in this session") and becomes
  `Supported` per session once `approval/resolved {resolvedBy: user}` follows Tervin's decide
  (the Claude pattern, `claude/mod.rs:908-913`). `interrupt`, `resume`, `multi_turn`,
  `tool_events`, `file_edits`, `reasoning_text`, `image_input`, `subagents`, `cost_reporting`,
  `model_selection`, `mcp` and `hooks` are `Partial`, each note naming the observation that
  upgrades it (`hooks`: "Muse runs its own hooks and reports them as hookRun items; Tervin-authored
  hooks are spec 029"). `plan_mode` and `remote_execution` are `Unsupported`: "MSP has no plan
  mode; a plan is the Task's on the Board"; "one `muse serve` per Thread on this machine; the
  `--listen` daemon is not used".
- **FR-005**: Discovery never starts `muse serve`: `discover()` runs `--version` with
  `MUSE_NO_AUTO_UPDATE=1` and nothing else (built, T013), and that is all of Muse that every caller
  of `agents_discovery` runs, Settings and the launch-time `refreshAgents` alike. Muse's models are
  read only when the person presses "Read Muse's models" in Settings, which calls
  `runtime_read_models` (T023): it starts `<resolved path> serve --provider echo` with
  `MUSE_NO_AUTO_UPDATE=1`, in an empty temporary directory, sends `initialize`, `initialized` and
  `model/list`, closes stdin and keeps the catalogue for the life of the app. Beside the control,
  before it is pressed: "Starts `muse serve --provider echo` with `MUSE_NO_AUTO_UPDATE=1`, asks it
  for its model list and closes it. Tervin has not observed whether `muse serve` makes network
  attempts or starts anything from your Muse configuration." Until it is pressed `launch_options`
  is empty and the modal says the models have not been read. The reported model is
  `session/modelChanged.modelId`, never the requested one. (Round 1: the earlier "nothing leaves
  the machine" was observed only with the network denied, research R6, and is withdrawn.)
- **FR-006**: `session/tokenUsage` and `session/contextUsage` map as US3.3 says; a field MSP
  omits stays absent, never zero.
- **FR-007**: Unmapped kinds, methods and notifications become `runtime.unclassified` with `raw`.
- **FR-008**: Tests: `tests/muse_session.rs` (fake peer: denial, allow once, stale
  `requirementId` -32053 and unknown `approvalId` -32050 handled, the four newer approval errors
  none read as an allow, exit-code table, `userInput/engaged` only after the window reports the
  card drawn, a timeout never recorded as an answer), `tests/muse_echo.rs` (real echo host:
  handshake, turn, `model/list`, resume, `approval/listPending` empty, early return when absent;
  every spawn under the network-denying seatbelt profile research R6 used, so the suite never runs
  an unrestricted Muse host, and early return where `sandbox-exec` is absent), `TERVIN_LIVE_MUSE=1`
  (real host, real denial). Names are claims, e.g.
  `a_denied_shell_stage_never_runs_and_muse_is_told_why`.
- **FR-009**: The child's environment is `LaunchConfig.env` plus `MUSE_NO_AUTO_UPDATE=1`; `HOME`
  is kept (the launcher's credential path); `--trust-workspace` only after consent (US4.2); the
  durable default is kept so US3.4 can resume.
- **FR-010**: `tervin-core` gains `question.asked {question_id, header, question, options,
  selection}`, `question.answered {question_id, answers}` and `question.closed {question_id,
  outcome}` in `events.rs`, with ARCHITECTURE's event list in the same commit; spec 032's
  Open-question row reads all three, so a timed-out question leaves it. Two IPC commands answer a
  question's two moments: `thread_question_seen` (the card was drawn; Muse sends
  `userInput/engaged` once and nothing after a settlement) and `thread_answer_question` (a
  person's press). `AgentSession` gains `question_seen` and `answer_question`, both refused by
  default with "this runtime asks no questions".
- **FR-011**: `docs/AGENTS.md` gains "## Muse Code" after the Codex section that opens at `:27`, with the four permission
  sentences of `:406-425` answered for Muse; "How long an agent waits for you" (`:463`) gains that
  Muse waits for as long as you take and keeps the request across a restart, and that a Muse
  question with a countdown can time out before it is shown.
- **FR-012**: A Muse request that is not a shell command with a command line is rated by
  `rules_engine::classify::classify_subject(&Subject, &Ground)`, a pure function of those two
  arguments, through `RulesEngine::evaluate_subject`, and never by `classify` over its rendered
  text. The arbiter builds the provider-neutral `Subject` from `subject.kind` and its fields; the
  rules engine knows no runtime. The table is in plan.md "Round 1 amendments" §1. This changes the
  rules engine's inputs, a protected area, and is review-gate item c.

### Key Entities

- **MSP session**: one `muse serve` child per Thread; `sessionId`, `viewCursor`, approval mode,
  profile, reported model and effort, schema fingerprint.
- **Approval requirement**: `{approvalId, sourceIndex}` echoed on `approval/decide`; bound to the
  digest of the displayed stages (Constitution IV). Its **choices** `{choiceId, decision, scope,
  acceptsFeedback}` are the only legal answer vocabulary.

## Success Criteria

- **SC-001**: `muse_echo.rs` runs a full turn through the echo provider wherever `muse` is on the
  login PATH, and skips with the reason where it is not.
- **SC-002**: `a_denied_shell_stage_never_runs_and_muse_is_told_why` passes on the fake peer and,
  under `TERVIN_LIVE_MUSE=1`, on the real host.
- **SC-003**: `every_capability_a_runtime_declares_absent_says_why` and
  `the_capability_walk_covers_every_adapter_the_app_registers` pass with `muse` in `FAMILIES`.
- **SC-004**: After "Read Muse's models", the modal's Muse list equals `model/list.models[]` for
  the installed binary, labelled with `source` when it is not `providerCatalog`; before it, the
  modal says the models have not been read.
- **SC-005**: `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`,
  `pnpm lint`, `pnpm typecheck` green; `docs.cratemap.test.ts` names the three new modules.

## Assumptions

- The stable MSP surface is the contract; nothing behind `--experimental` is called.
- Line-delimited framing is from the SDK wire-guide index; its "Framing and caps" page was not
  read.
- Whether an `:unrestricted` profile honours `approvalMode: promptUnmatched` is unverified;
  FR-003's observation settles it before any capability is claimed.
- Muse's OS sandbox stays on; spec 008's tiers wrap the process and never replace it.

## Changes outside this repository

None. The Stint checkout and the owner's Muse configuration are read, never modified.

## Decisions for the owner

- US2.6 chooses "decide nothing at quit, leave the approval parked" over "send the denied choice
  before EOF". Both are honest; parked keeps the decision for resume. Overturn if a parked turn
  blocking idle unload is worse than a recorded denial.
- Four design gaps to draw in Claude Design: a Muse group in `MODELS` (D:493-499), a Muse
  sentence in `DEADLINE` (D:492), a `userInput` question in the inspector sheet (D:370-392), and
  the "Read Muse's models" control with its sentence on the Settings row (round 1).
