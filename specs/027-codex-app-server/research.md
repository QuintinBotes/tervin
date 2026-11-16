# Research: Codex app-server runtime adapter

Phase 0 for [plan.md](plan.md). Sources are the tree on `v3-p4-models` and
`docs/research/2026-11-03-factory/host-codex.md` (cited as "host-codex §N"). Nothing here was run
against a model.

## R1. Transport: one `codex app-server` child per Thread over stdio

- **Decision**: spawn `<resolved binary> [extra_args] app-server` with `current_dir(cwd)`, stdin
  and stdout piped, stderr piped into diagnostics, `kill_on_drop(true)`, environment through
  `crate::runtime::apply_env`. Resolve the binary with `crate::path::spawn_name_for(&binary,
  &config.env)` exactly as `codex/runtime.rs:379-389` does.
- **Rationale**: the default listener is `stdio://` (`codex app-server --help`, host-codex §1);
  one child per Thread is how the ACP adapter holds a session; `kill_on_drop` gives US2.7's "the
  child dies with the Thread".
- **Alternatives**: the daemon or `--listen unix://` (refused by the spec's edge case: shared
  across clients, a TUI could answer approvals); `ws://` (documented experimental).

## R2. JSON-RPC framing: reuse `acp::protocol`

- **Decision**: build outgoing requests and notifications with
  `crate::acp::protocol::Outgoing::{request, notification}` and parse every stdout line with
  `crate::acp::protocol::classify` into `Incoming::{Response, Error, Request, Notification}`
  (`acp/protocol.rs:36-140`, all `pub`). A pending-request map keyed by `u64` id with a
  `oneshot` per request, as `acp/mod.rs` does in `request` and `request_response`.
- **Rationale**: the envelope is plain JSON-RPC 2.0 for both protocols; a second parser would be
  a second list of the same rules.
- **Risk, unverified**: `classify` reads a string id only when it parses as `u64`
  (`acp/protocol.rs:99-103`). If Codex sends a non-numeric string id on a server request, the
  message would classify as a notification and go unanswered, which holds the turn. Codex's
  server-request ids were not observed (host-codex §9). Mitigation in the plan: the app-server
  session treats a message with both `method` and a non-numeric `id` as an unclassified request
  and answers it with a JSON-RPC error carrying the original id, so the turn is never held
  silently. The schema test (R9) asserts the id type when the schema names it.

## R3. The arbiter must recognise Codex's tool names

- **Decision**: in `crates/tervin-app/src/state.rs`, add `"shell"` to `SHELL_TOOLS` (`:2294`)
  and map `"apply_patch"` to `ActionKind::FileWrite` in the `kind` match (`:2552-2557`). The
  adapter always hands `input.command` as one string: when Codex sends an argv array it is joined
  with `shell_words::join` (`shell-words` is already a dependency of `agent-runtime`,
  `Cargo.toml:30`), and the original array is kept as `input.argv`.
- **Rationale**: `shell_command` reads `input.command` as a string only for names in
  `SHELL_TOOLS` (`state.rs:2306-2310`); anything else is rendered `{tool} {json}`, which the
  classifier reads as a Low-risk program named after the tool (`state.rs:2286-2293`). That is a
  gate that says "allowed" for `rm -rf`. Spec 022 US2 plans the same two entries; this spec cannot
  ship US2 without them.
- **Alternatives**: pass `tool_name: "execute"` from the adapter (the ACP precedent at
  `acp/mod.rs:1618-1621`). Rejected because the spec and spec 022 both name `shell`, and the
  Rules and Ledger would show an ACP word for a Codex action.
- **Review**: this edits the approvals path, so it is inside FR-013's adversarial review (T005).

## R4. Item mapping: one new entry point on `CodexNormalizer`

- **Decision**: add `pub fn app_server_notification(&mut self, method: &str, params:
  &serde_json::Value) -> Vec<TervinEvent>` to `codex/normalize.rs`. `item/started` and
  `item/completed` deserialize `params.item` into the existing `Item` enum (camelCase is its
  primary spelling, `normalize.rs:553-580`) and call the existing private `fn item(&mut self,
  item: Item, completed: bool)` (`:256`); `item/commandExecution/outputDelta` becomes
  `command.output`; `thread/tokenUsage/updated` becomes `cost.updated` with tokens and
  `total_cost_usd: None` (the same disjoint-token rule as `:146-188`); `turn/plan/updated`
  becomes `plan.proposed`; `turn/started` and `turn/completed` become the same state events
  `Envelope::TurnStarted/TurnCompleted` produce; anything else, including an `Item` that fails to
  deserialize, is `runtime.unclassified` with the raw params and counts in `unrecognised()`.
- **Rationale**: the item vocabulary was already taken from `codex app-server
  generate-json-schema` (`normalize.rs:20-22`); duplicating it would make two lists.
- **Unverified**: the exact field names of `thread/tokenUsage/updated` in 0.163.0 (host-codex §9
  says field lists may differ from `main`). Each field gets a `serde(alias)` and absence yields no
  event rather than zeroes, the rule at `normalize.rs:146-148`.

## R5. The gate's answers

- **Decision**: `ArbiterDecision::Allow` → `{decision: "accept"}`; `Deny` → `{decision:
  "decline"}`; `Unanswered` (only reachable when the arbiter's hold registry is dropped, since
  `wait` is `None`) → `{decision: "cancel"}`; no arbiter → `{decision: "decline"}`; the user's
  Stop or `interrupt()` while a request is open → `{decision: "cancel"}` and then
  `turn/interrupt`. The three widening decisions have no code path that can produce them: the
  answer type is a Rust enum with three variants (`Accept`, `Decline`, `Cancel`) serialised by
  hand, and a unit test asserts the serialised set.
- **Rationale**: host-codex §3.4 decision semantics; ruling 7; spec FR-004.
- **Events**: before the arbiter is called, `permission.requested {interceptable: true}` and
  `thread.state WaitingForPermission`; after, `permission.granted {authority: Tervin, scope:
  "once"}` or `permission.denied {authority: Tervin}`. Built with the same shape as
  `acp/normalize.rs:537-552` and `:424`. A later `commandExecution` item completing `declined`
  whose `itemId` Tervin answered is not re-credited to Codex; one Tervin never answered keeps the
  existing `ProviderNative` denial (`normalize.rs:354-363`).

## R6. Capability upgrade evidence

- **Decision**: the session holds `bridge_confirmed: AtomicBool`, set when a `serverRequest/resolved`
  notification names a request id Tervin answered. `capabilities()` and `permissions()` read it,
  following `claude/mod.rs:902-916`.
- **Rationale**: answering is not proof Codex accepted the answer; `serverRequest/resolved` is
  Codex's own acknowledgement (host-codex §3.5).

## R7. Fallback to exec

- **Decision**: `initialize` is awaited under `CATALOGUE_TIMEOUT`. On timeout, or on a spawn of
  `app-server` that exits before answering, the child is killed and the launch runs today's
  `start()` exec path unchanged; the returned session reports today's exec capability set and
  `permissions()`. A JSON-RPC error to `thread/start` is not a fallback: the launch fails with the
  error text (US1.3).
- **Rationale**: an older binary without `app-server` is the case US1.4 names; a policy refusal is
  the case US1.3 names, and falling back there would silently weaken the gate.
- **Selection**: `LaunchConfig.permission_mode == Some("exec")` goes straight to the exec path.

## R8. Steer, interrupt, resume, fork

- **Decision**: `send_input` while `active_turn` is `Some` sends `turn/steer {threadId, input,
  expectedTurnId}`; an error whose data or message names `activeTurnNotSteerable` is returned as
  `RuntimeError::Protocol` carrying Codex's message. `interrupt()` sends `turn/interrupt {threadId,
  turnId}` and kills the child only if no `turn/completed` arrives within `CATALOGUE_TIMEOUT`.
  `resume(id, config)` sends `thread/resume` when `config.cwd` equals the thread's recorded cwd,
  else `thread/fork`; both carry the R10 policy fields. The thread's recorded cwd comes from the
  `thread/resume` or `thread/start` response's `thread.cwd` when present; when absent the adapter
  resumes (unverified field, host-codex §3.3).
- **Settled by the schema (R12, 2026-11-16)**: `thread.cwd` is a required field of `Thread`
  ("Working directory captured for the thread"), and `thread/read {threadId, includeTurns}` returns
  `{thread}`, so the recorded cwd can be read *before* choosing, without resuming anything.
  Decision from that: read it, resume when it names the launch's directory, fork otherwise, and
  fail the launch with Codex's words when the read is refused, rather than guessing. `thread/fork` takes
  `threadId` (required), `cwd`, `approvalPolicy`, `approvalsReviewer`, `sandbox`, `model` and
  `config`; it has no `serviceName`.

## R9. Contract test against the installed binary

- **Decision**: `the_codex_app_server_contract_tervin_depends_on_still_exists` runs `codex
  app-server generate-json-schema --out <tempdir>` (a `tempfile::tempdir()`), reads every `.json`
  file in it as text, and asserts each method name and decision string in
  [contracts/app-server-wire.md](contracts/app-server-wire.md) appears. Returns early when
  `tervin_core::binaries::which("codex")` is `None`.
- **Side effects, looked for on 2026-11-16 (R12)**: one empty directory, `$CODEX_HOME/tmp/arg0-macos`,
  and nothing that needs the network. The test does not set `CODEX_HOME`, so on a developer's machine
  that directory is `~/.codex/tmp/arg0-macos`.

## R10. Policy fields and the sandbox

- **Decision**: every `thread/start`, `thread/resume`, `thread/fork` carries `approvalPolicy:
  "on-request"`, `approvalsReviewer: "user"`, `sandbox: <mode>`, `serviceName: "tervin"`.
  `<mode>` is `config.permission_mode` when it is `workspace-write` or `read-only`, else
  `workspace-write`; `danger-full-access`, any `names_a_bypass` value, or any other unknown value
  is refused at launch with `RuntimeError::Unsupported` naming the value. `set_permission_mode`
  accepts the same two values and records a pending mode that the next `turn/start` carries as
  `sandboxPolicy: {type: "readOnly"}` or `{type: "workspaceWrite"}`; `SessionMetadata
  .permission_mode` moves on `turn/started` for that turn.
- **Isolation**: the Board refuses `Container` and `Gvisor` today (`tervin-app/src/work.rs:3668`),
  so `externalSandbox` is spec 008's and is not built here.

## R11. Reviewer roles

- **Decision**: in `crates/tervin-app/src/work.rs` at the Board launch (`:3935`), when the
  profile's runtime is `codex`, the profile sets no `permission_mode`, and the selected Role's
  `glyph` is `Some(RoleGlyph::Reviewer)`, set `config.permission_mode = Some("read-only")`.
- **Unverified**: whether the selected Role is reachable at `:3935` without a second board read;
  `LaunchPreview.role_id` is (`:3422`), and `board.roles(&task.project_root)` returns `Role` with
  `glyph` (`tervin-work/src/model.rs:371`).

## R12. The installed schema, read on 2026-11-16

- **Command**, run by hand from an empty working directory in the session's scratchpad, with the
  output in a fresh directory there:
  `codex app-server generate-json-schema --out <scratch>/codex-schema/stable`, then the same with
  `--experimental` into `<scratch>/codex-schema/experimental`. Binary
  `~/.local/bin/codex`, `codex --version` = `codex-cli 0.169.0`, run at
  2026-11-16T17:34:26Z. Both exited 0. The stable bundle is 39 top-level files plus `v1/` and
  `v2/` (290 files in `v2/`): 109 client requests, 86 notifications, 10 server requests.
- **Files written outside `--out`**: one empty directory, `$CODEX_HOME/tmp/arg0-macos` (mode 700;
  `~/.codex/tmp/arg0-macos` with the default home). Attributed by a second run with `CODEX_HOME`
  set to an empty directory, after which that directory held exactly `tmp/arg0-macos` and nothing
  else, and the schema was byte-identical (`diff -rq`). Two other changes seen under `~/.codex`
  during the first run were not this command's: `state_5.sqlite-shm` changed 15 s after the run
  ended and was not written under the empty home. Two `.tmp*` entries seen in `$TMPDIR` were gone
  a minute later and were not seen on the second run; not attributable either way.
- **Network**: not needed. A third run under `sandbox-exec -p '(version 1)(allow default)(deny
  network*)'` exited 0 and wrote a byte-identical bundle. Whether it *tries* to connect when
  allowed was not observed; nothing it writes depends on it.
- **What it settled**:
  - `item/autoApprovalReview/completed` (stable, marked `[UNSTABLE]` and "expected to change
    soon") carries `threadId`, `turnId`, `reviewId`, `targetItemId` (nullable), `startedAtMs`,
    `completedAtMs`, `decisionSource` (`"agent"`), `review {status, riskLevel?, userAuthorization?,
    rationale?}` with `status` one of `inProgress`, `approved`, `denied`, `timedOut`, `aborted`, and
    `action`, tagged by `type`: `command {command, cwd, source}`, `execve {program, argv, cwd,
    source}`, `writeStdin`, `applyPatch {cwd, files}`, `networkAccess {host, port, protocol,
    target}`, `mcpToolCall {server, toolName}`, `requestPermissions`. Decision: `approved` and
    `denied` are Codex's own decisions; `timedOut`, `aborted` and anything else say nothing about
    what Codex then did, so they stay `runtime.unclassified` with the body.
  - `model/rerouted` carries `threadId`, `turnId`, `fromModel`, `toModel` and `reason` (one value
    today, `highRiskCyberActivity`), all required.
  - R8's recorded cwd: see R8.
  - Request ids are `string | int64` in `RequestId`, so a string id is legal on the wire. Tervin
    still answers one with an error carrying the id (R2); whether Codex sends one is unobserved.
- **Not settled by a schema, and then observed (2026-11-16, codex-cli 0.169.0, the owner's login)**:
  with a thread that had one one-word turn, a fresh `codex app-server` answers `thread/read` with
  the recorded `thread.cwd`, `thread/resume` keeps the id, and `thread/fork` into another directory
  answers a new id whose `thread.cwd` is that directory. A thread that never had a turn is refused
  all three: `thread/read` says "thread not loaded", `thread/resume` and `thread/fork` say "no
  rollout found". Probed by hand with a scratch script, then held by
  `a_real_thread_resumes_where_it_ran_and_forks_anywhere_else`.
- **Still unsettled**: what Codex does after an auto-review times out or is aborted.
