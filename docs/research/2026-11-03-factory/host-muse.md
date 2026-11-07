# Muse Code 1.4.14 as a Tervin host: protocol and CLI facts for spec 003

Researcher: read-only pass, 2026-11-03. Every fact cites a path:line, a command and its output,
or a URL. Nothing was installed, built, or written outside this file.

## 0. Provenance

- Binary: `~/.local/bin/muse --version` → `Muse Code 1.4.14 (1.4.14-R7309.1)`. `~/.local/bin/muse`
  is a 1127-line bash launcher (`file` says "Bourne-Again shell script"); it `exec`s
  `~/.local/bin/muse-bin-1.4.14-R7309.1` (`~/.local/bin/.muse-version` = `1.4.14-R7309.1`;
  launcher lines 1013-1020, 1123). Launcher behaviour that matters to a host:
  - auto-update check every `MUSE_UPDATE_INTERVAL_SECONDS` (default 3600, line 6) in a background
    subshell (line 1110-1111); `MUSE_NO_AUTO_UPDATE=1` disables (lines 1091, 1098);
    `MUSE_SYNC_UPDATE=1` updates synchronously (line 1104); it writes
    `~/.local/bin/.muse-update-checked-at` on every launch that checks (lines 1101-1103) and
    exports `MUSE_RELEASE_INFO` to the child (line 1119). Requires `curl date mktemp uname wc`
    and `sha256sum|shasum` (lines 942-949) and `HOME` for the credential path (line 23).
- Schema: `scratchpad/msp/manifest.json` = `{"experimental": false, "fingerprint":
  "sha256:c94c3d1f2f51e6424074b9ec43eac3eedcf532d3dcd77351ec1383a87d3049c6", "schemaVersion": 1}`;
  `msp.schema.json` 437,708 bytes, top keys `$defs(388) $schema capabilities description errors(37)
  methods(70) notifications(45) requests(2) reserved(4)`; description: "Muse Session Protocol
  (MSP) v1 wire schema bundle, rendered from the tbh-protocol schema model (spec 206)".
- Muse config on this machine: `~/.config/muse/settings.json`, `approval-policy.json`, `auth.json`,
  `trust.json`. Data: `~/.local/share/muse/{plugins,sessions,skills,session-index.db,
  serve-exit.jsonl,...}`.
- Reference only (never modified): Stint at `~/hackathon-meta-stint/packages/
  adapters/muse-code/` (the spec's "packages/adapters/muse-code/plugin" path is relative to that
  repo; there is no `~/Projects/stint`).

## 1. Schema facts (field names exact; `*` = required)

### 1.1 Handshake: `initialize` → `initialized`

`InitializeParams {clientInfo*, capabilities?}`
- `ClientInfo {name*: string "[a-z0-9_]+", version*: string, title?: string}` — "Diagnostics and
  telemetry attribution only; never an authority claim". `clientInfo.name` is recorded as the
  requesting actor on `session/setApprovalMode` audit facts (`SessionApprovalModeChangedParams.clientName`).
- `ClientCapabilities {experimentalApi?: bool (default false), optOutNotificationMethods?: [string]
  (exact names, no wildcards; "the protected set (SS1.7) cannot be opted out"),
  requestedCapabilities?: [string] (unknown names silently not granted), userInputDialogs?: bool
  ("Absent means capable")}`.

`InitializeResult {experimentalApi*, grantedCapabilities*: [CapabilityName] ("Fixed for the
connection lifetime"), museHome*: string, platformFamily*: unix|windows, platformOs*:
macos|linux|windows, sandboxAvailability?: available|unavailable ("a v1 host always sends it"),
sandboxUnavailableReason?: userNamespacesDenied|bubblewrapUnavailable ("a client MUST NOT infer a
reason when none is sent"), schema*: {version*: 1, fingerprint*: "sha256:<64 hex>"} ("A mismatch
is a warning condition, not an error"), serverInfo*: {name*, version*}, sessionDurability?:
durable|ephemeral (absent reads as durable), userAgent*: string}`.

Then the client sends the `initialized` notification (no params). "Until the handshake completes,
the server rejects every other request and sends no notifications" (SDK wire guide, §5).

Grantable capabilities (`capabilities.grantable`): `userShell, sessionMcp, sessionListStream,
feedback, computerUseSetup, computerUseHostSetup, sessionRename`. Reserved: `rawLog`.

### 1.2 `session/start`

`SessionStartParams {commandId*: UUIDv7 ("the server never mints one"), workspaceRoot?: absolute
path, workspaceRoots?: [absolute canonical existing dirs; first is the CWD], approvalMode?:
ApprovalMode|null ("server default when omitted or explicit null"; "Select, never create"),
modelId?: string, providerId?: string|null, permissionProfile?: string ("a profile id the host
catalog already admits — the rows permissionProfile/list serves"; unknown id →
`commandRejected` -32030 `permission_profile_unknown`/`permission_profile_unavailable`; "an
ephemeral host refuses any id"), config?: SessionConfig {mcpServers?: map<SessionMcpServerConfig>},
sessionId?: string (new id only; conflict → `commandRejected` `session_id_conflict`),
previousSessionId?, recoveryMode?: on|off, spawnedBy?: {parentSessionId*, project?, thread?}}`
→ `SessionStartResult {session*: Session, viewCursor*: string}`; also broadcasts
`session/started {session}`.

There is **no `cwd`, no sandbox and no skills member**. cwd = `workspaceRoot` (the SDK also
passes `cwd` to the spawn, §5). Sandbox is fixed per host process (`muse serve --help`, §2).
Skills are discovered from the workspace/plugin state and read with `skill/list`; a skill is
invoked as a `turn/start` input part `{type:"skill", selector, arguments?, source?}`.

`SessionMcpServerConfig` is a closed `oneOf`: `{transport*: "stdio", command*, args?, env?: map,
framing?: auto|contentLength|lineDelimitedJson, mode?: required|optional}` or `{transport*:
"streamableHttp", url*, headers?: map, mode?}`.

`Session` (returned everywhere): `sessionId*, status*: notLoaded|idle|running, activeTurnId*:
string|null, modelId*: string|null, providerId*: string|null, workspaceRoot*: string|null,
path*: string (absolute log path; "" under the ephemeral profile), createdAt*, updatedAt*,
turnCount*, forkedFrom*: ForkProvenance|null, approvalMode?: EffectiveApprovalModeState {mode*,
source*: startup|replay|approvalReconfigure, lastCommandId*: string|null}, attention?:
[approvalPending|inputPending], kind?: root|subagent, branch?, title?, name?, generatedName?,
spawnedBy?, createdByClient?: ClientInfo, ...` (clients must ignore unknown fields).

`permissionProfile/list` is named in the schema text but is **not one of the 70 stable methods**
(it is in the "owned deferral register", `muse schema --help`). Observed profile id on this
machine: `~/.config/muse/settings.json:31` `"permissions": {"schema_version":1,
"default_profile":":unrestricted"}` — the owner's host default is the "Unrestricted" profile
("no approval and no sandbox, with the workspace trusted for the run", dev.meta.ai permissions
page). Other profile id spellings: unverified (§7).

### 1.3 Approvals

`ApprovalMode` (closed enum): `allowAll | promptUnmatched | onRequest | denyUnmatched`.
"A client selects a preconfigured mode and can never construct one". Meanings (SDK concepts,
Approvals page): "allow everything, prompt on unmatched subjects, approve only on request, deny
unmatched subjects"; under `denyUnmatched` "unmatched subjects fail their tool call with a typed,
model-visible denial instead of parking the run". Default mode on the wire: not stated anywhere
found. The CLI's own vocabulary is different: `--approval-mode untrusted|on-request|never
(default: on-request)` (`muse --help`, `muse exec --help`), where (dev.meta.ai permissions page)
`on-request`: "recognized, non-dangerous parsed shell stages normally pass without a prompt";
`untrusted`: "A shell stage with no matching allow rule stops for review, not only the dangerous
ones" (shell only; file reads and in-workspace `write_file`/`edit_file` still pass); `never`:
"nothing stops for approval. The sandbox alone contains what runs." The CLI→wire mapping is not
documented in any source read (§7). "Unmatched" is matched against the **saved allow rules**: a
command-prefix rule "scoped to this workspace root" (`ApprovalSubject.workspaceRoot`: "Saved
command-prefix rules apply only within this root"), persisted in the local policy store —
observed `~/.config/muse/approval-policy.json`: `{"schema_version":2,"rules":[{"effect":"allow",
"durability":"local_persistent","rule":{"kind":"network","host":"dc.services.visualstudio.com",
"port":443,"protocol":"https"},"reason":null}]}`. A deny rule overrides an allow rule;
interpreter prefixes (`python`, `bash`, `node`) cannot be saved as broad allows (permissions page).

Mid-session: `session/setApprovalMode {commandId*, sessionId*, mode*}` → `{applyOutcome*:
completed|noop, effectiveMode*, status*: accepted, commandId*}`; "Applies next-action — an
in-flight tool action's pending approval is not retroactively decided"; audited as
`session/approvalModeChanged {clientName*, commandId*, mode*, source*, sessionId*, sourceRange*,
viewCursor*}`.

`approval/request` is a **server→client JSON-RPC request** whose response is `RequestReceipt`
(`{}`): "acknowledges presentation only ... the decision/answer travels as a command
(`approval/decide`)". The same payload is also the `approval/requested` notification. Match by
`approvalId`, "never by the JSON-RPC request id, which belongs to one connection".

`ApprovalRequestParams {approvalId*, sessionId*, turnId*, itemId* (the toolCall item), taskId*,
toolCallId*, toolName*, rawArgs*: string ("usually JSON"), subject*: ApprovalSubject,
availableChoices*: [ApprovalChoice], currentRequirementId*: {approvalId*, sourceIndex*: int},
judgeEscalated*: bool, protectedWrite*: bool ("Only allow-once and reject choices are offered, and
a decision is accepted only while at least one client is subscribed"), reviewerReason?,
subagentOrigin?: {childRunId*, childSessionId*, subagentId*}, cuaCardFacts?, sourceRange*,
viewCursor*}`.

`ApprovalSubject {kind*: "shell | fileAccess | network | unixSocket | process | tool" (open;
"Show a kind you do not recognize generically, and never auto-approve it"), command? (shell),
stages?: [ApprovalStage] (shell; may be empty), workspaceRoot? (shell), path? (fileAccess:
workspace-relative inside the workspace; unixSocket: exact path), access?: read|write|control,
host?, port?, protocol? (network), target? (process), toolName? (every kind but shell),
origin?: {kind*: shellCommand|url, command?, url?} ("display-only and untrusted, and policy rules
never match on it")}`.
`ApprovalStage {argv*: [string], argvComplete*: bool, position*: 1-based, requirementId*,
resolution*: {kind*: unresolved|knownSafe|policyAllow|allowOnce|policyAmendment, argvPrefix?,
diagnostic?}, suggestedPrefix?: {argvPrefix*, label*}, totalStages*}`.
`ApprovalChoice {choiceId*, label*, decision*: ApprovalDecision, scope*: once|session|
localPersistent, acceptsFeedback?: bool, rulePreview?: string}` — "Clients pick one and send its
choiceId in approval/decide; they never build their own ... do not base behavior on specific ids".
`ApprovalDecision` (open): `approved | approvedForSession | approvedPolicyAmendment | denied |
deniedPolicyAmendment | timedOut | abort`.

`approval/decide` → `ApprovalDecideParams {commandId*: UUIDv7, sessionId*, approvalId*,
choiceId* (else -32052 approvalChoiceInvalid), requirementId* ("Must equal the approval's
currentRequirementId ... a stale value is -32053"), feedback?: string|null ("Free-text guidance
delivered to the model with the denial. Only valid on choices with acceptsFeedback. Never
persisted")}` → `ApprovalDecideResult {approvalId*, commandId*, status*, terminal*: bool
("false when the choice satisfied a stage but further requirements remain ... an updated
approval/request follows")}`. Authoritative outcome is the view event `approval/resolved
{approvalId*, decision*, policyResult*: allow|deny, resolvedBy*: user|policy|llmJudge,
decidedByCommandId?, decidedAt?, amendment?: {durability*: session|localPersistent,
rulePreview*}, stageEvidence*: [...], itemId*, turnId*, sessionId*, sourceRange*, viewCursor*}`.
`approval/updated {change*: {kind*: stageResolved|policyPersistence|reviewStarted|
reviewCompleted|restartRecovered|..., ...}, availableChoices*, currentRequirementId*, subject*}`.
`approval/reviewing` = "The native reviewer holds an approval ... typed activity, not a request".
`approval/listPending {sessionId*}` → `{approvals*: [ApprovalRequestParams], userInputs*:
[UserInputRequestParams]}` ("works on loaded and unloaded sessions").

Pending approvals and the host lifecycle (SDK concepts, Approvals; Exit classification):
"Approvals do not expire in v1: the runtime starts no timer"; a pending approval "parks its turn
indefinitely, blocks idle unload, and survives restarts"; on restart "closes each still-pending old
identity, and durably opens a fresh request with a deterministic new approvalId"; on an ephemeral
host (`--no-session-log`) "pending approvals simply end with the process". Quickstart: closing
"sends stdin EOF, and the host drains and exits".

LLM judge: `--approval-judge <off|on>` "LLM approval judge for Prompt-bound calls (default: on)"
(`muse --help`, `muse exec --help`); **not a `muse serve` flag**. On the wire it shows as
`judgeEscalated`, `reviewerReason`, `approval/reviewing`, `resolvedBy: llmJudge`.

### 1.4 `userInput/request`

Server→client request (response `RequestReceipt {}`), also the `userInput/requested`
notification. `UserInputRequestParams {userInputId*, sessionId*, turnId*, itemId*, toolCallId*,
toolName*, questions*: [1..3 UserInputQuestion {id* (≤64), header* (≤12 chars), question*,
options*: [2..3 {label* (≤80, unique), description? (≤240), preview?: {content* (≤2000),
format*}}], selection*: {mode*: single|multiple, minSelections?, maxSelections?}}],
autoResolutionMs?: int ("a prompt nobody engages with settles as timedOut after this value times
the number of questions"), sourceRange?, viewCursor*}`.
Answers: `userInput/answer {commandId*, sessionId*, userInputId*, answers*: [{questionId*,
selectedLabel? | selectedLabels? | freeText? (≤500), note? (≤500)}]}`; `userInput/cancel`,
`userInput/clarify` (free text the model re-decides against), `userInput/interrupt` (partial
answers then stop); client→server notification `userInput/engaged` ("the user started interacting
with a timed prompt, so the host disarms its countdown"). Settles as `userInput/settled {outcome*:
answered|cancelled|interrupted|clarified|timedOut|aborted, answers*, clarification*, decidedAt*,
decidedByCommandId*, reason*}`. `ClientCapabilities.userInputDialogs` declares the client can
render these; `muse serve --disable-request-user-input` withholds them from the main conversation.

### 1.5 Items (`item/started`, `item/delta`, `item/updated`, `item/completed`)

`ItemKind` (open): `userMessage, agentMessage, reasoning, toolCall, userShell, subagent, workflow,
reminderChild, compaction, hookRun, sideChat, webSearch, monitorFeed, damagedRange, scheduledFire,
backgroundTerminalCompletion, overdueNotice, earlierHistory`. "clients MUST render unknown kinds
generically — kind name plus status plus fallbackText". There is **no file-edit item kind**: an
edit is a `toolCall` whose item carries `patchRef` (an `OutputRef` of kind `tool_patch`, fetched
via `item/readOutput`) and `patchSummary {files*, added*, removed*}` (line counts).

`Item` common: `itemId*: UUIDv7, kind*, status*: inProgress|completed|failed|cancelled|rejected|
timedOut (open; "terminal = anything other than inProgress"), revision*: int ≥1 ("apply rule is
replace-iff-higher. item/delta never bumps it"), turnId?: string|null, recordedAt?, truncated?,
fallbackText?`. Per kind (all optional):
- `toolCall`: `tool`, `args` (model-authored JSON, verbatim string), `callId`, `approvalId`,
  `held`/`heldFor: approval|hook`, `visibleOutput` (streams via delta field `"output"`),
  `outputRef {id*, uri*, kind*, byteLen*, availability*: available|missing|unsupported|accessFailed,
  mediaType?, path?, digest?}`, `patchRef`, `patchSummary`, `displayLabel {active*, done*,
  neutral*}`, `background`, `backgroundInitiator: user|timeout`, `failureKind`, `failureReason`,
  `statusLine`, `statusProgress {current*, total?, unit?}`, `statusStep`, `statusHealth`,
  `statusAttempt`, `statusChildren`, `toolReceipt {family*, operation*, outcome*, details?}`,
  `workId`, `modelVisibleContent`, `terminalRowAfterItemId`.
- `userShell`: `commandText`, `commandId`, `exitCode`, `exitSignal` (number), `durationMs`,
  `outputRef`, `visibleOutput`; `turnId` is always null.
- `subagent`: `subagentId`, `role`, `objective`, `depth`, `agentPath`, `childSessionId`
  ("readable via session/read / view/page"), `controlStatus` (open: accepted|starting|running|
  resultReady|closing|closed|recoveryPending|manualReconciliation), `result {summary*,
  artifactRefs*, evidenceRefs*, text?, errorKind?, structuredData?, drained?}`, `usage`
  (transitive; "never folded into session cumulative"), `durationMs`, `workflowRunId`.
- `agentMessage`: `text` (delta field `"text"`), `messagePhase: commentary|finalAnswer`, `cutOff`.
- `reasoning`: `summary[]` (delta field `"summary.n"`), `text`, `providerItemId`.
- `userMessage`: `text`, `displayText`, `attachments[]`, `steered`, `retracted`, `commandId`.
- `hookRun`: `event: HookEventName`, `hookKey`, `label`, `runStatus: completed|blocked|failed|
  timedOut|cancelled`, `reason`.
- `workflow`, `compaction`, `sideChat`, `reminderChild`, ...: see `$defs/Item`.

`ItemDeltaParams {itemId*, sessionId*, delta*: string, field?: string ("absent means text"),
viewCursor*}` — no `sourceRange` by design. `item/started` may lack `sourceRange` (ephemeral
open); `item/completed` "Always cites a durable sourceRange" and "Clients MUST accept
item/completed for an itemId they never saw item/started for". `item/readOutput {sessionId*,
itemId*, outputRef*: outputRef.id, offsetBytes?, lengthBytes? (default and max 6 MiB)}` →
`{content*, encoding*: utf8|base64, byteLen*, offsetBytes*, eof*, mediaType*}`.

### 1.6 Turns

`turn/start` → `TurnStartParams {commandId*, sessionId*, input*: [TurnInputPart] (non-empty),
ifBusy?: queue|steer|replace (default queue), reasoningEffort?, displayText?, workspaceRoots?,
userShell?: {commandText*}}`; `TurnInputPart {type*: text|image|skill|video, text?, base64Data?,
mediaType?, width?, height?, selector?, arguments?, source?: bundled|user|project|plugin,
uploadId?}` ("write @relative/path in a text part"). Result `{turnId*, disposition*: started|
queued|steered, startedNewTurn*, status*, commandId*}` — "turnId == commandId for fresh turns".
`turn/steer {commandId*, sessionId*, expectedTurnId*, input*, reasoningEffort?}` → `{turnId*,...}`.
`turn/interrupt {commandId*, sessionId*, turnId?, retract?: bool}` — "Acceptance means the
interrupt was admitted, not that the turn is already stopped".
`turn/cancel {commandId*, sessionId*, turnId?}` (no retract). `turn/unqueue {commandId*,
sessionId*, turnId*}`.
Notifications: `turn/started {turnId*, commandId*, sessionId*, sourceRange*, viewCursor*}`;
`turn/completed {turnId*, terminal*: completed|failed|cancelled (open), usage?: TokenUsage,
error?: {kind*: stepLimit|configError|projectionError|logError|workflowLaunchError|
environmentError|modelError|launchError|authRequired|mcpLinkError, message*, retryable*, quota?:
{limitKind*, resetsAtMs*}, requestDenied?}, reason?: string ("never branch on it"), durationMs?,
timeToFirstTokenMs?, sessionId*, sourceRange*, viewCursor*}`; also `turn/foregroundCompleted`,
`turn/retryScheduled`, `turn/modelRetryScheduled`, `turn/retracted`, `turn/unqueued`.
`ReasoningEffort` (closed, 8): `none, minimal, low, medium, high, xhigh, max, ultra` ("none is a
tier of the vocabulary ... not a way to say unset").

### 1.7 Usage and cost

`session/tokenUsage {sessionId*, turnId*, modelId*: string|null, usage*: TokenUsage
{inputTokens*, outputTokens*, cachedTokens*, reasoningTokens*, cacheReadTokens?,
cacheWriteTokens?}, promptTokens*, totalTokens* ("promptTokens + outputTokens"), cumulative*:
CumulativeTokenUsage {promptTokens*, outputTokens*, totalTokens*, cacheReadTokens?,
cacheWriteTokens?, cost?: {usd*: number, partial*: bool}} ("cost ... None (wire-absent) when no
leg is priced — clients omit the row"), durationMs?, finishReason?, sourceRange*, viewCursor*}`
— one per model completion; "Subagent/workflow-child usage is never folded in — it rides the
owning items".
`session/contextUsage {usedTokens*, windowTokens? ("absent when the basis has no limit — the limit
part is omitted, never invented"), pressure*: normal|warning|blocked}`.
`usage/read` (no params) → `{usage?: SubscriptionUsage {observedAtMs*, tier*, window*:
{usedPercent*, resetsAtMs*, windowDurationMins*}, weekly*: {usedPercent*, resetsAtMs*}}}`
("omitted, never null, when the host has observed nothing"; "a client renders 'as of', never
implies live data"); same payload as `usage/changed`. This is subscription-window percent, not
money.

### 1.8 Models and efforts

`model/list {sessionId?}` → `ModelListResult {models*: [ModelCatalogEntry], providerId*,
profileId*: string|null, source*: providerCatalog|fakeCatalog|unresolvedCatalog|bundledCatalog|
configCatalog ("how a client tells a live provider catalog from a test fake and labels it
honestly")}`; "models MAY be empty". `ModelCatalogEntry {modelId*, providerId*, displayLabel*,
isDefault*, isActive* ("May be false for every row — a client MUST NOT assume exactly one"),
contextLimit*: int|null, outputLimit*: int|null, cost*: {input*, output*, cached*: decimal
strings, currency*: string|null}|null ("carried verbatim ... never rounded"), description*,
releaseDate*, profileId*, variants?: [ReasoningEffort] | "unknown" ("Current hosts always send
it"), reasoningEffortVariants?: [{tier*, description?}], defaultReasoningEffort?}`.
Per-model efforts: **yes** — `variants` / `reasoningEffortVariants` / `defaultReasoningEffort`.
`session/setModel {commandId*, sessionId*, model*: {modelId*, providerId?, profileId?: string|null,
displayLabel?}}` → `{commandId*, status*}` ("applied at the next model-call boundary");
`session/modelChanged {modelId*, providerId*: string|null, source*: user|default|policy, ...}` is
the reported model. `session/setReasoningEffort {commandId*, sessionId*, reasoningEffort*}` →
`session/reasoningEffortChanged {reasoningEffort*, source*, ...}`; a turn's own
`reasoningEffort` overrides for that turn only.
Observed on this machine (`settings.json:3-7`): `"provider":"meta", "model":
"muse-wonder-full-1.0", "model_reasoning_efforts": {"muse-wonder-full-1.0": "xhigh"}`.

### 1.9 Resume and fork

`session/resume {commandId*, sessionId*, cursor?: string|null, excludeItems?, history?:
auto|inline|snapshot|anchored, modelId?, permissionProfile?, recoveryMode?, config?}` →
`{session*, viewCursor*, history*: {mode*: anchoredSnapshot|inline|snapshot|none, items*:
[Item]|null, snapshot*: ViewSnapshot|null, noneReason?, checkpointBoundary?}, pendingRequests*:
[{kind*: approval|userInput, approvalId?, userInputId?, viewCursor*}] ("The full payloads arrive
as re-issued server-to-client requests right after a session/resume response"), lastTurn?:
{turnId*, terminal*, error?, reason? ("crash", "crash_inferred", "incomplete")}, blockedPrompt?:
{text*}}`. Resume does not emit `session/started`. `session/fork {commandId*, sessionId*,
cutPoint?: {lastTurnId*}, excludeItems?}` → same envelope for the new session with
`session.forkedFrom {commandId*, sessionId*, cutCursor*, cutExplicit*}`; invalid cut →
-32023 `forkBoundaryInvalid`. `session/read {sessionId*, excludeItems?}` reads without
attaching; `session/list {cursor?, limit? (default 50, max 200), workspaceRoot?, updatedAfter?,
filter?}`; `session/leave {commandId*, sessionId*, stop?}`; `session/closed {reason*:
idle|hostShutdown|leave, sessionId*, viewCursor*: string|null}` ("A crash emits nothing").
Resume needs a durable host: under `--no-session-log` `Session.path` is `""` and there is no
log to resume.

### 1.10 Skills, plugins, hooks (per session)

`skill/list {sessionId*}` → `{skills*: [{selector*, displayName*, description*, source*:
bundled|user|project|plugin, pluginId?, title?, argumentHint?}]}`; `skill/changed` → re-issue.
`plugin/list {sessionId*}` → `{plugins*: [{id*, version*, enabled*, source*: curated|
marketplaceUserAdded|foreignImport|nativeLocal}]}`; `plugin/changed`, `plugin/marketplaceChanged`.
`hook/list {sessionId*}` → `{hooks*: [{key*, event*: HookEventName, handlerKind*: managed|user|
project|plugin, enabled*}]}`. `HookEventName` (wire, camelCase, open): `sessionStart,
userPromptSubmit, preToolUse, permissionRequest, postToolUse, preLLMCall, postLLMCall,
preCompact, postCompact, subagentStart, subagentStop, stop, sessionEnd, notification,
postToolUseFailure, stopFailure, postToolBatch, interrupt, sessionFork, toolUseStart`.
All three are "a query, not a command" but **require `sessionId`**: Settings cannot read them
without a live session; the CLI (`muse skills list --json`, `muse plugins list --json`) can.

### 1.11 Error table (37) and reserved ranges

`-32700 parseError; -32600 invalidRequest (overrides notInitialized, alreadyInitialized);
-32601 methodNotFound (experimentalRequired); -32602 invalidParams (experimentalRequired);
-32603 internal (pageEventTooLarge, outputResultTooLarge); -32001 overloaded (retryable);
-32002 inputTooLarge; -32010 capabilityRequired; -32011 notFound; -32013 interrupted;
-32014 cancelled; -32020 sessionNotFound; -32021 sessionInUse; -32022 sessionAmbiguous;
-32023 forkBoundaryInvalid; -32024 sessionNotLoaded; -32025 sessionStreamMismatch;
-32030 commandRejected; -32031 backpressured (retryable); -32032 skillNotFound;
-32033 computerUseUnavailable; -32034 marketplaceNotFound; -32035 pluginNotFound;
-32036 marketplaceAlreadyExists; -32037 pluginMutationsDisabled; -32038 uploadNotFound;
-32040 viewTruncated; -32041 outputUnavailable; -32042 boundaryPruned (boundaryUnusable,
noBoundary); -32050 approvalNotFound; -32051 approvalAlreadyResolved;
-32052 approvalChoiceInvalid; -32053 approvalRequirementStale;
-32054 approvalReviewerUnavailable; -32055 userInputNotFound; -32056 userInputAlreadySettled;
-32057 userInputAnswerInvalid`. Reserved: `-32060..-32069`, `-32070..-32079`, `-32012`
("deliberately never assigned"), notification `deprecationNotice`.

### 1.12 Wire framing and host exit

SDK wire guide index: the client "writes JSON-RPC 2.0 messages to its stdin, and reads JSON-RPC
2.0 messages from its stdout, one message per line" (no Content-Length). Exit classification
page, `muse serve` codes: `0` clean drain ("stdin closed, the drain completed, session-end
records were written"); `1` unhandled error ("session log is intact but has no session-end
record"); `2` usage error; `3` configuration error; `4` session lease unavailable ("Another live
process owns the session"); `5` SDK surface unavailable; any other code or signal = crash
("No session-end record exists, and the next log load infers a crash reason"); on abnormal death
"missing terminals are reconciled on the next resume, not on the live connection"; on an
ephemeral host "treat still-open items as terminal-unknown and discard the session". Observed
record on this machine, `~/.local/share/muse/serve-exit.jsonl:1`:
`{"schema_version":1,"recorded_at":"2026-11-02T20:12:40.240401Z","pid":52682,"version":"1.4.14",
"reason":{"kind":"signal","signal":"SIGTERM","sender_pid":52678},"exit_code":143}`.

## 2. CLI help (verbatim essentials)

`muse serve --help` (full text captured): "The client owns this process's stdin and stdout and
is its only connection. Sandbox posture and session durability are constructed here and apply to
every session the host loads; neither is negotiable over the wire. With `--listen` the same
binary serves a multi-client socket daemon instead ... Approval mode is the other way round — it
is selected on the wire, so there is no approval flag here." Options: `--no-session-log` ("Use
memory-only sessions"); `-c, --config <KEY=VALUE>` ("repeatable; values are JSON. Secrets only
as whole-value ${VAR}; unknown or clashing keys refuse the run"); provider selection: `--preset`,
`--provider <PROVIDER>` ("echo, meta, or local (default: from your settings, else meta)"),
`--model`, `--contributor-mode <on|off>`, `--disable-request-user-input`; sandbox posture
("fixed for the host's lifetime"): `--disable-sandbox`, `--sandbox-network <MODE>` (default
proxy-only), `--disable-write`, `--disable-shell`, `--trust-workspace` ("Load each session
workspace's skills and rules"); socket daemon: `--listen [unix:<PATH>]`,
`--allow-workspace-trust`, `--vacate-on-upgrade`, `--join`, `--client-started`. **No
`--approval-mode`, `--permission-profile`, `--approval-judge`, `--workspace`, `--worktree`,
`--reasoning-effort` or `--echo-delay-ms` on serve.**

`muse exec --help`: `--json` ("Emit machine-readable JSONL events on stdout"), `--prompt-file`,
`--api-key-stdin`, `--provider <MODE>` ("echo or meta"), `--preset`, `--permission-profile <ID>`,
`--model`, `--contributor-mode`, `-c`, `--reasoning-effort none|minimal|low|medium|high|xhigh|
max|ultra (default: high)`, `--parallel-tool-calls`/`--no-parallel-tool-calls`, `--base-url`,
`--image`, `--workspace <PATH>`, `-w, --worktree [off|create|existing]`, `--worktree-base`,
`--worktree-existing`, `--context-compaction-strategy`, `--context-compaction-soft-threshold`,
`--context-compaction-hard-threshold`, `--output-schema <FILE>` ("meta provider only"),
`--max-model-steps`, `--max-tool-output-bytes`, `--session-id <UUID>`,
`--allow-workspace-switch`, `--user-input-auto-resolve`, `--subagent-worktree-isolation`,
`--disable-web-tools`, `--disable-reminders`, `--disable-request-user-input`,
`--no-foreign-personal-context`, `--no-session-log`, `--approval-mode untrusted|on-request|never`,
`--approval-judge <off|on>`; Safety: `--yolo`, `--trust-workspace`, `--disable-approval`,
`--disable-sandbox`, `--sandbox-network`, `--disable-write`, `--disable-shell`,
`--enable-shell-tool`. Exit codes (dev.meta.ai extending page): 0 completed, 1 failed/cancelled,
2 usage error, 130/143 on SIGINT/SIGTERM.

`muse --help` top-level: commands `resume exec config export trace model-profile skills voice
plugins sandbox schema serve session-message mcp auth login logout usage init`; options as exec
plus `--agents <JSON>` ("one ephemeral agent-definition overlay"), `--echo-delay-ms <MS>`
("Deterministic echo reply delay (echo provider only)"), `--provider echo, meta, or local`.

`muse plugins --help`: `install <path> [--scope user|project] | <plugin>@<marketplace>`, `list
[--available] [--json]`, `inspect <id> [--json]`, `approve|reject <plugin-id[[:kind]:capability-id]
| stable-id>`, `hook test <plugin-id>:<hook-id> --fixture <path> [--json]` ("Run one installed
plugin hook against a fixture"), `marketplace add|list|update|remove`, `enable|disable|update|
remove [--delete-data]`, `validate <path> [--json]` ("without installing or executing it").

`muse skills --help`: `list [--source all|user|project|built-in|plugin] [--enabled-only]
[--workspace <path>] [--trust-workspace] [--json]`, `inspect`, `enable|user-only|disable
--scope user|project|built-in|plugin`, `validate <path> [--json]`, `install <path> [--scope user]
[--name] [--force]`, `import --from claude|codex [--dry-run]`, `update`, `uninstall [--keep-files]`.

`muse init --help`: `muse init [--dry-run] [--force]`. `muse sandbox --help`: `muse sandbox
windows check|setup` only. `muse config --help`: `muse config validate --plane
<defaults|policy> --file <path>` / `muse config status` ("checks an enterprise plane document
... not the user's flat settings.json"). `muse schema --help`: `generate-json-schema --out DIR
[--experimental]`, `generate-ts`; "the method index describes every served method except the
members of the parity gate's owned deferral register". **`muse hooks` and `muse hook` are not
subcommands** (both print the top-level help, exit 0).

## 3. Instruction files, skills, hooks, memory locations

- `muse init --dry-run` (run in the scratchpad dir, writes nothing) prints an `AGENTS.md` whose
  first body line is: "Muse Code reads this file as project rules when it runs in this directory."
- dev.meta.ai/docs/muse-code/configuration: Muse "walks up from the workspace root to the nearest
  `.git` boundary. At each level it checks, in order: `AGENTS.md`, `CLAUDE.md`,
  `.agents/AGENTS.md`, then `.claude/CLAUDE.md`. The first file that exists wins for that level";
  deeper overrides shallower; project rules override user rules; "Project rules load only after
  you trust the workspace. On an untrusted checkout, Muse Code ignores project AGENTS.md and
  CLAUDE.md." No `.muse/` rules file is documented. `.tervin/` is not read.
- Skills (extending page + `muse skills list --json` on this machine): user `~/.agents/skills/
  <id>/SKILL.md` (observed, e.g. `$HOME/.agents/skills/review/SKILL.md`) and
  `$XDG_CONFIG_HOME/muse/skills`, plus `~/.claude/skills` and `~/.codex/skills`; project
  `<repo>/.agents/skills/<skill-id>/SKILL.md`, also `.claude/skills` and `.codex/skills`;
  observed diagnostic: `{"code":"project-skills-untrusted","message":"project skills skipped
  because workspace is untrusted","scope":"project","path":".agents/skills"}`. Bundled skills are
  `bundled://muse-core/skills/<name>/SKILL.md`, on disk at `~/.local/share/muse/skills/bundled/
  muse-core/skills/` (26 dirs: blender, browser-app-delivery, browser-game, code-to-video,
  create-plugin, create-skill, doctor, durable-test-collateral, game-3d-visuals, git,
  greenfield-project-scaffolding, grill, import, manage-settings, migrate, plan, python-env,
  read-session, requirements-clarification, resume-claude, resume-codex, table-fit, taste,
  visual-coding, web3d, workflow-authoring). Plugin skills `plugin://<id>/skills/<name>/SKILL.md`.
- Hooks (extending page; SDK hooks guide): project `<project-root>/.muse/hooks.json` (needs
  trust); user: `hooks` member of `~/.config/muse/settings.json`; managed: `managed_hooks_path`.
- Memory (migrate skill, lines 67-70; configuration page): project `<repo>/.agents/memory/`
  (shared), personal-project and personal scopes outside the repo; `MEMORY.md` index per scope.
- Sandbox: inside the workspace "the `.git`, `.muse`, and `.agents` directories stay read-only"
  (permissions page).
- Settings `~/.config/muse/settings.json` (needs `schema_version: 1`): observed keys on this
  machine `schema_version, provider, model, model_reasoning_efforts, tui, contributor_mode_enabled,
  contributor_mode_disclosure_acknowledged, runtime_capabilities (plugin:stint:hook:*
  trusted_definition_hash), permissions.default_profile`; documented also `hooks`,
  `managed_hooks_path`, `session_retention_days`, `mcpServers`/`mcp_servers` (migrate skill
  lines 146-153 warns both keys together drop the member).

## 4. Plugin manifest and hook handler shape; circuit-breaker vs orbit

Native manifest (`~/.local/share/muse/skills/bundled/muse-core/skills/create-plugin/references/
native-plugin-contract.md`, and the SDK manifest reference): `.muse-plugin/plugin.json` =
`{schemaVersion: 1, name, displayName, version, description, compat: {source: "native",
manifestDir: ".muse-plugin"}, capabilities: {skills: [{id, path, enabledDefault?}], commands:
[{id, path, enabledDefault?}], hooks: [{id, event, command: argv[], timeoutMs?, statusMessage?}],
mcpServers: [{id, transport?: stdio|http, command: argv[] | url}], reminders: [...]}}`. IDs
`^[a-z0-9][a-z0-9._-]{0,79}$`; reserved ids `loop, muse-core` (+ `memory-reminder, skill-reminder,
todo-reminder, goal-reminder, verify-reminder, scope-reminder, herdr, threejs, tbh-reminders`
in `capability-examples.json:17-29`). Rejected families: `tools, agents, outputStyles, settings,
apps` (+ `developerPrompts`). Native hook accepts exactly eight keys: `id, event, command
(argv, "without a shell", no placeholder substitution; scripts read MUSE_PLUGIN_ROOT), timeoutMs
(default 600000, min 1000), statusMessage, async, compatibilityName, outputCapabilities`;
`matcher` is rejected as `unsupported-field` on native. Manifest ≤128 KiB; symlinks refused.
`muse plugins validate --json` is clean only when exit 0, `valid: true`, `diagnostics: []`
("Warnings are not clean", create-plugin SKILL.md:149-153).

Foreign formats (SDK manifest reference, "Other manifest formats"): markers `plugin.json`
(Agent Plugins 1.0.0, by `$schema`), `.muse-plugin/plugin.json`, `.claude-plugin/plugin.json`,
`.codex-plugin/plugin.json`; precedence `.muse-plugin` > `.claude-plugin` > `.codex-plugin`;
"Muse Code chooses one manifest per package and never falls back to another when the chosen one
is invalid". Claude import (compatibility page): hooks come from `hooks/hooks.json`; "handlers
carry `type: "command"`, `command`, `timeout` in seconds (default 600), `statusMessage`,
`async`, `description`, `silent` and `if`. Groups carry `matcher` and `description`"; "The string
runs through the shell with `CLAUDE_PLUGIN_ROOT`, `PLUGIN_ROOT`, `CLAUDE_PLUGIN_DATA` and
`PLUGIN_DATA` set in the environment"; imported hook ids are `hook-<16 hex>`; `Setup` event
skipped with a warning. For user hooks the same guide says "Unknown keys cause the handler to be
skipped with a warning. Keys such as `args` and `shell` are recognized and skipped."

Side by side (files only; the controller runs the validator):
- `~/Projects/circuit-breaker/hooks/hooks.json:7-11` — every handler is
  `{"type":"command","command":"node \"${CLAUDE_PLUGIN_ROOT}/hooks/pre-tool-use.mjs\"",
  "timeout":10}`: one shell string, only accepted keys. Groups use `matcher` strings
  (`"Edit|Write|MultiEdit|NotebookEdit|Bash|mcp__.*"`). Manifest `.claude-plugin/plugin.json`
  carries `experimental.evals`, an unknown top-level key (warning at most).
- `~/Projects/orbit/plugin/hooks/hooks.json:8-12,21-25` — handlers are
  `{"type":"command","command":"node","args":["${CLAUDE_PLUGIN_ROOT}/hooks/session-start.mjs"],
  "timeout":5}`: `args` is not a Claude-format handler key; Muse skips such a handler with a
  warning, and a warning is not a clean validate. Fix: `"command": "node
  \"${CLAUDE_PLUGIN_ROOT}/hooks/guard.mjs\""` and delete `args` (and the same for
  `session-start.mjs`). The `"matcher":"startup|resume"` on SessionStart is group-level and
  accepted.
- Stint's native plugin (`~/hackathon-meta-stint/packages/adapters/muse-code/
  plugin/.muse-plugin/plugin.json`) is the working example: `muse plugins inspect stint --json` →
  `"valid": true, "diagnostics": [], "manifest_family": "native", "trust": "user-local",
  "warning": "third-party plugin: hooks and MCP servers require review before activation"`,
  and each hook row carries `matcher: null, command: [...], shell_command: null, async: false,
  compatibility_name: null`. Its handlers are 7-line `sh` scripts that `exec stint hook
  "$1"` and otherwise `exit 0` ("never blocks Muse").

Muse hook run contract (SDK hooks guide, tail): stdin one JSON object (`hook_event_name,
session_id, cwd, transcript_path, model, permission_mode, prompt, turn_id, source, ...`); stdout
optional JSON: `{"decision":"block","reason"}`, `permissionDecision: "deny"` +
`permissionDecisionReason` (PreToolUse, "refuses a tool call before approval"),
`additionalContext`, `{"continue": false, "stopReason"}`, `systemMessage` (≤1000 chars),
`hookSpecificOutput {hookEventName, additionalContext}`; exit `0` ok, `2` + stderr "Blocks on
events that can block", anything else "Recorded as failed, and the session continues as if the
hook had not run"; `UserPromptSubmit` and `PreToolUse` can block, `Stop`/`SubagentStop` blocking
"keep the model working" (cap `max_consecutive_stop_hook_continuations` default 8),
`SessionStart`/`SessionEnd`/`Notification` cannot; `async: true` hooks "never join the
decision"; timeout default 600 s; stdout/stderr ≤16 KiB each; payload ≤256 KiB; "The process
inherits none of your environment" (allowlist `HOME PATH USER LOGNAME TMPDIR TEMP TMP SHELL LANG
LC_ALL TERM`, plus `MUSE_SESSION_ID`, `MUSE_THREAD_ID`, `MUSE_PLUGIN_*`); "Hooks run outside the
sandbox and the approval flow that govern the agent's own tools." Only `deny` is shown for
`permissionDecision`; whether `allow` is accepted is not documented (§7).

## 5. Public documentation (found)

- User manual: https://dev.meta.ai/docs/muse-code (sections `/permissions`, `/extending`,
  `/configuration`, `/interactive`, `/session-messaging`, `/workflows`, `/auth`). It says "a
  stable, versioned session protocol" that `muse serve` runs and `muse schema` documents, and
  points at the SDK docs; `/hooks` and `/plugins` under it are 404.
- Protocol and SDK docs: https://meta-models.github.io/muse-code-sdk/1.4/ — quickstart
  (`guides/quickstart/`), `guides/msp-concepts/` (+ `approvals/`, `exit-classification/`),
  `guides/msp-wire/`, `generated/msp/methods/` ("Wire protocol reference"), `guides/extend/hooks/`,
  `guides/plugins/reference/manifest/`, `guides/plugins/concepts/compatibility/`. SDKs:
  npm `@muse-code/sdk`, PyPI `muse-code-sdk`, repo https://github.com/meta-models/muse-code-sdk.
  The quickstart spawns `args: ["serve"]` with `cwd` = workspace root, handshakes with
  `clientInfo: {name, version}`, calls `session/start {workspaceRoot}`, answers an approval with
  `approval/decide {sessionId, approvalId, requirementId: {approvalId, sourceIndex: 0}, choiceId:
  "allow_once", feedback: null}`, cancels with `turn/cancel`, resumes with `session/resume
  {sessionId, excludeItems: false}`, and closes by stdin EOF.
- Blog, 2026-08-31: https://dev.meta.ai/resources/blog/muse-code-new-plans-and-features/
  ("out of beta"; MSP "an open protocol over standard I/O: no server and no network"; "decide
  its permission requests from your own code"; "reload the session later with its state intact").
- `muse acp` (experimental) exposes Muse over the Agent Client Protocol for editors (SDK index).
  Tervin's existing ACP adapter could reach Muse that way, but it is experimental; MSP is the
  stable surface, which is the right choice for spec 003.

## 6. Findings against spec 003 (`specs/003-muse-runtime/spec.md`)

1. **spec.md:11-12** "`grep -ri muse crates ui/src docs` is empty" — false for `docs`: 10 hits
   (`docs/superpowers/TODO.md:20`, `docs/superpowers/plans/2026-11-03-v3-factory-plan.md:7,20-24,
   36,54,58,70`). True for `crates` and `ui/src`. Write: "no Muse code in `crates` or `ui/src`".
2. **spec.md:67-68** "a session started with `session/setApprovalMode` = `onRequest` or
   `denyUnmatched`" — the start-time mode is `SessionStartParams.approvalMode`;
   `session/setApprovalMode` is the mid-session switch (§1.3). And `denyUnmatched` never asks
   Tervin: "deny unmatched subjects ... fail their tool call with a typed, model-visible denial
   instead of parking the run". The gate modes that route to Tervin are `promptUnmatched`
   (every stage without a saved allow rule prompts) and `onRequest` (Muse's own "dangerous"
   pre-filter decides what prompts; the rest pass silently and can only be drawn as *observed*
   `toolCall` items). Write: start with `approvalMode: "promptUnmatched"` for the gated
   profile; name `onRequest` as the partially-gated profile and say the silent stages are
   observed, not approved; forbid `allowAll`; `denyUnmatched` is the "no human" profile.
3. **spec.md:72-73** "left to Muse's own timeout or denied" — there is no timeout: "Approvals do
   not expire in v1: the runtime starts no timer"; the approval "parks its turn indefinitely ...
   and survives restarts"; on an ephemeral host it "simply end[s] with the process". Write: on
   window close Tervin either sends `approval/decide` with the offered `decision: "denied"`
   choice (plus `feedback` when `acceptsFeedback`) before stdin EOF, or leaves it parked and the
   Ledger records "unanswered, parked in Muse session <id>; re-issued on resume". Never `allow`.
4. **spec.md:69 / FR-003** — make exact: echo `currentRequirementId` as `requirementId`
   (`{approvalId, sourceIndex}`), send a `choiceId` from `availableChoices` (never built), act on
   the choice's `decision`, reply `{}` to the JSON-RPC request first (presentation receipt),
   handle `terminal: false` (next shell stage, a new `approval/request` follows), and treat
   `approval/resolved.resolvedBy` ∈ {`policy`, `llmJudge`} as "allowed by Muse, not by Tervin"
   on the card (honesty rule). Note `protectedWrite: true` offers only allow-once/reject.
5. **Profile precedes mode.** The host default profile on this machine is `:unrestricted`
   (`settings.json:31`: "no approval and no sandbox"). Whether an unrestricted profile still
   honours a wire `approvalMode` is unverified (§7); the spec must pass `permissionProfile`
   explicitly on `session/start` and verify by observation that a prompt arrives. Also
   `--approval-judge` is not a `serve` flag; it may be reachable through `-c` (unverified).
6. **US2 Independent Test (spec.md:62-63)** "echo provider scripted to request a shell command"
   — nothing in `muse serve --help`, `muse --help` or the docs says the echo provider calls
   tools; `--echo-delay-ms` is its only knob. Unverified (§7). If echo cannot request approval,
   the honest split is: protocol-conformance tests on echo (`approval/decide` on an unknown id →
   -32050; a fabricated stale `requirementId` → -32053; `approval/listPending` empty) and the
   real denial test behind `TERVIN_LIVE_MUSE=1`. `native_permission_bridge` then stays
   `Partial` in CI with the note "denial observed only under TERVIN_LIVE_MUSE".
7. **spec.md:46-47** "session/start in the Thread's cwd" — write `workspaceRoot: <worktree>` and
   spawn `muse serve` with cwd = worktree; add `--trust-workspace` (otherwise the worktree's
   AGENTS.md, `.agents/skills` and `.muse/hooks.json` are ignored, §3) and decide
   `--no-session-log`: it makes sessions ephemeral (no `session/resume`, `Session.path == ""`,
   any `permissionProfile` refused, pending approvals die with the process), so US3 resume
   needs the durable default. Say which env the child gets: `MUSE_NO_AUTO_UPDATE=1` (the launcher
   otherwise background-updates `~/.local/bin/muse-bin-*` and writes beside itself) and `HOME`.
8. **FR-004** — name the fields: `ModelCatalogEntry.variants` (or `"unknown"`),
   `reasoningEffortVariants`, `defaultReasoningEffort`, `cost` strings, `isDefault`, and label
   the list by `ModelListResult.source` (`fakeCatalog`/`bundledCatalog` under echo is not the
   provider's catalogue — SC-004 must say which source it equals). The reported model is
   `session/modelChanged.modelId` / `Session.modelId`.
9. **FR-006** — `CostSnapshot` maps from `session/tokenUsage.cumulative` (`promptTokens`,
   `outputTokens`, `totalTokens`, `cost?: {usd, partial}`); `usage/read` is a subscription
   percent window, not cost; `session/contextUsage` gives occupancy with an optional window.
10. **US1 "tool calls appear as Blocks"** — an edit is a `toolCall` with `patchRef`/
    `patchSummary`, a command is a `toolCall` whose `subject.kind == shell` had `stages`, output
    streams on `item/delta` field `"output"` and full bytes come from `item/readOutput`;
    `userShell` is a user-typed shell, not a model tool call. Subagents are `subagent` items with
    `childSessionId` readable via `session/read`/`view/page`.
11. **US4** — `skill/list`/`plugin/list`/`hook/list` need a `sessionId`; Settings without a live
    Thread must read `muse skills list --json` / `muse plugins list --json` and say so.
12. **Edge case fingerprint (spec.md:90-92)** — already real: Stint's generated bundle is
    `sha256:7fddaf64…` (`hackathon-meta-stint/.../src/generated/manifest.json`) vs the installed
    `sha256:c94c3d1f…`; `InitializeResult.schema.fingerprint` is where Tervin reads it, and the
    schema calls a mismatch "a warning condition, not an error".
13. **Edge case host exit (spec.md:93-94)** — exit codes 0-5/crash (§1.12); `lastTurn.reason`
    on the next `session/resume` is `crash | crash_inferred | incomplete`; `serve-exit.jsonl` is
    an observed record Tervin may cite. A `session/closed` is never sent on a crash.
14. **userInput edge case (spec.md:95-96)** — "never auto-answered" is not enough: with
    `autoResolutionMs` set the prompt settles `timedOut` unless Tervin sends `userInput/engaged`
    when it shows the question; declare `userInputDialogs: true` in `initialize`.
15. **Reference line (spec.md:25-26)** — Stint drives Muse through `muse exec --json`, whose
    JSONL is the raw durable record stream (`record_type, payload_type, stream, sequence, ...`
    with payload types `run.output.delta, agent.tool_call, run.usage, ...`), a different
    vocabulary from MSP view events; say so, so nobody reuses Stint's mapper for MSP.

## 7. Could not verify (read-only; no agent or model run)

- The mapping between CLI `--approval-mode untrusted|on-request|never` and the wire enum; the
  wire default when `approvalMode` is omitted; whether an `:unrestricted` permission profile
  still routes approvals when `approvalMode` is `promptUnmatched`; the spelling of the other
  profile ids ("Ask me", "Auto-review", "Read-only" per docs; `permissionProfile/list` is not on
  the stable surface).
- Whether `--provider echo` ever issues a tool call / `approval/request`; what `--preset
  native-basic` or `--agents <JSON>` change under echo.
- Whether `-c approval_judge=false` (or any key) reaches `muse serve`; the settings key names
  for the judge.
- Whether Muse accepts `permissionDecision: "allow"` from a hook (docs show only `deny`).
- The validator's actual output for circuit-breaker and orbit (not run here; §4 is a reading of
  the files against the documented key sets).
- The exact `muse exec --json` event schema (undocumented; only Stint's fixture shape seen).
- Line-delimited framing is from the SDK wire-guide index page only; the "Framing and caps"
  subpage was not fetched.
