# Tasks: Codex app-server runtime adapter

**Input**: Design documents from `specs/027-codex-app-server/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md),
[data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md)

**Tests**: required by the constitution (Principle II). Test tasks come before the implementation
tasks they prove and must fail first. Every test is named as a claim. A test needing `python3`,
`git` or `codex` returns early with the reason when the binary is absent.

**Gate**: T005 (write the plan and request an adversarial Codex review) must be complete before
T006 and T022, which change the approvals path. No SQLite schema, IPC command or shell hook
changes in this feature, so no `SCHEMA_VERSION` is taken.


> **Landed 2026-11-05 (uncommitted): US1, the held session that declines every approval.**
> `codex/app_server.rs` (transport, handshake, `thread/start`, `turn/start`, a notification pump into
> `CodexNormalizer::app_server_notification`, server requests answered once: approvals `decline` with
> `NO_GATE`, permissions `{}` for the turn, elicitations `decline`, a non-numeric id refused with its own id,
> anything else `-32601` plus unclassified), `SandboxMode` refusing anything but `workspace-write` and
> `read-only`, and `app_server_capabilities()`. `codex/runtime.rs` `start()` opens it for a fresh Thread and
> falls back to `exec` only when `initialize` is not answered, with a diagnostic saying the Thread cannot be
> gated; `permission_mode: "exec"` (`EXEC_MODE`) selects `exec` explicitly. Deviations: a resume stays on
> `exec` (US4 wires `thread/resume`); the unit tests T004 names are integration tests in
> `tests/codex_app_server.rs` against the fake peer; `thread_closed_without_turn_completed_is_disconnected`
> is not written. Tests: 11 in `tests/codex_app_server.rs`, including
> `the_real_app_server_accepts_tervins_handshake_and_thread` behind `TERVIN_LIVE_CODEX`, which passed against
> codex-cli 0.163.0 on 2026-11-05 with no prompt sent. **Not landed**: T003, T005, T006 (the gate and its
> review) and everything after T012.


> **Landed 2026-11-05 (uncommitted): US2 as the commands-only gate** (review-gate.md, Revision 4 and its
> reviews). Every command Codex asks to run outside its sandbox goes to a person as `shell` under
> `Answering::HumanOnce` (docs/superpowers/plans/2026-11-05-human-once.md); file changes, network access,
> `grantRoot` and `writeStdin` are declined unread; each request is admitted and answered once, a failed
> answer ends the session, interrupt and shutdown cancel what is open, and the bridge is `Supported` only
> after Codex confirms a request Tervin decided on the session's own thread. `SHELL_TOOLS` has `"shell"`
> (T006). The registry hands Codex the arbiter (T023). **Observed live** on codex-cli 0.163.0
> (`a_real_codex_request_is_declined_and_the_file_is_absent`, `TERVIN_LIVE_CODEX=1`, one model turn): the
> escalation request for `printf 'hi' > tervin-gate-probe.txt` reached the arbiter as `shell` / `HumanOnce`,
> was declined, and Codex stopped without writing the file (T021). Deviations from T013 to T024: file
> changes are declined rather than judged per path (Revision 3's review: Tervin cannot confine Codex's
> writer); attribution keeps Tervin's decline and drops Codex's own for an item only Tervin refused.


> **Landed 2026-11-05 (uncommitted): resume over the app-server** (US4, the resume half of R8).
> `resume(id, config)` sends `thread/resume {threadId, cwd, approvalPolicy, approvalsReviewer, sandbox}`, so
> a resumed Thread is held open and gated like a new one; `exec` remains only the fallback and the explicit
> `EXEC_MODE`. Observed live: codex-cli 0.163.0 accepted Tervin's `thread/start` and then its
> `thread/resume` of that thread, with no prompt sent. Not done: `thread/fork` for a different cwd, and
> `turn/steer`.

> **Landed 2026-11-15 (uncommitted): the adapter tasks that need no new review.** Built against the test
> peer over a real pipe, with no `codex` run by hand and no live turn: the closed `Decision` type (T020),
> the tests T013 to T019 name where the reviewed gate allows them, hooks and waiting state (T024, in part),
> the capability text (US3), steering and interrupt (T032), the two launch sandboxes and a mid-session
> change (T035, T037), and the documents (T026). An unclassified message now keeps its whole body behind
> the event's raw pointer. Each task below carries its own line. **Left open, each with its reason on
> the task**: T003 and T015 (a review that has not run), T017 and T024 in part (auto-review and
> `model/rerouted`, whose wire shapes are not on record), T031 and T033 in part (`thread/fork`), T034 in
> part (a live login), T036 and T038 (`work.rs` is held by another agent), T040 and T041. No task in this
> list edits `ui/src`, so none is deferred to spec 048.

> **Landed 2026-11-16: what the installed schema settled.** The 2026-11-15 note blamed several blocks
> on the `codex` binary being refused to the session; it was not, and codex-cli 0.169.0's
> `generate-json-schema` was read (research R12). That settled auto-review and `model/rerouted`
> (T017, T024) and the recorded cwd and `thread/fork` (T031, T033), and the owner's login ran the
> live tests (T034). **Still blocked, by a review or the owner and not by any binary**: T003's
> `apply_patch` half and T015 (refused by review-gate.md; a new plan with its own adversarial
> review, approved by the owner), and T036 and T038 (the owner's call on a Reviewer's notes).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: US1 to US5 from spec.md

---

## Phase 1: Setup

- [X] T001 Create the fake-peer harness in `crates/agent-runtime/tests/codex_app_server.rs`: a Python JSON-RPC 2.0 peer as a `const` string in the shape of `crates/agent-runtime/tests/acp_session.rs:37-70`, scenario-driven by an env var, that appends every message it receives to a log file named by `PEER_LOG`; a `python()` finder copied from `acp_session.rs:308-321`; a `Fixture` that makes a `tempfile::tempdir()`, runs `git init` in it (return early when `git` is absent), and writes an executable wrapper named `codex` that `exec`s python3 on the peer with `"$@"` so the adapter's `app-server` argument reaches it; a `TestArbiter` implementing `agent_runtime::runtime::PermissionArbiter` that records every `tool_name` and `input` it is asked about and denies when the input contains `DENY-ME` (the `acp_session.rs:348-388` shape); a `drain_until(launched, predicate, TIMEOUT)` helper with a 30 s bound. No adapter code yet; the file compiles with zero tests.
- [X] T002 Add `the_codex_app_server_contract_tervin_depends_on_still_exists` to `crates/agent-runtime/tests/codex_app_server.rs`: return early when `tervin_core::binaries::which("codex")` is `None`; run `codex app-server generate-json-schema --out <tempdir>`; read every `.json` file under it as text; assert each method and string listed under "Depends on" in `specs/027-codex-app-server/contracts/app-server-wire.md` occurs. Must pass on codex-cli 0.163.0 before any later task (spec Assumptions: the schema test runs before the first live attempt). (landed: the method and string lists are constants in the test rather than read from this contract file; passes on codex-cli 0.163.0)

---

## Phase 2: Foundational (blocks every story)

- [ ] T003 Write failing tests in the `mod tests` of `crates/tervin-app/src/state.rs` (beside `a_hold_nobody_answered_is_recorded_as_unanswered_rather_than_as_a_refusal`, `:3301`): `a_codex_shell_request_is_classified_as_the_command_it_runs` (an `ArbiterRequest` with `tool_name: "shell"`, `input: {command: "rm -rf /tmp/x"}` produces an audit row whose action is `rm -rf /tmp/x` and is not allowed by the default rules) and `a_codex_apply_patch_is_judged_as_a_file_write` (`tool_name: "apply_patch"` maps to `ActionKind::FileWrite`). Extend the assertion block at `state.rs:3398-3408` with `assert!(is_shell_tool("shell"))`. The `shell` half landed with T006 as `a_codex_shell_request_is_judged_as_the_whole_command_it_runs`, and `SHELL_TOOLS` has `"shell"`. [BLOCKED, the `apply_patch` half: refused by review-gate.md (Revision 2 on), not by any binary. Mapping it in `state.rs` changes what the arbiter approves, so it is unblocked only by a new plan for a route that judges paths, with its own adversarial review, approved by the owner.]
- [X] T004 Create `crates/agent-runtime/src/codex/app_server.rs` with the JSON-RPC transport only, writing its unit tests first: `a_response_meets_the_request_that_asked_for_it_by_id`, `a_server_request_with_a_non_numeric_id_is_answered_with_an_error_rather_than_left_holding_the_turn` (research R2), `stderr_is_kept_as_diagnostics_and_never_parsed_as_protocol`. Implementation: spawn `<binary> [extra_args] app-server` with `current_dir`, piped stdio, `kill_on_drop(true)`, env via `crate::runtime::apply_env`; frame with `crate::acp::protocol::{Outgoing, Incoming, classify}`; a `u64` pending map with `oneshot` senders; a stderr pump keeping the newest `MAX_DIAGNOSTICS` lines; a reaper that reports a non-zero exit as `ThreadState::Failed` with `crate::runtime::reason_from_stderr` (the `codex/runtime.rs:647-700` shape). Add `pub mod app_server;` to `crates/agent-runtime/src/codex/mod.rs`. In the same commit add to `docs/ARCHITECTURE.md` under "## Agent adapters" (`:752`) a subsection "### Codex has two transports, and only one of them asks" naming `agent-runtime/src/codex/app_server.rs` and why exec stays observed, and replace the stale "deferred Codex adapter" sentence near `:2681-2683` (bound by `ui/src/lib/docs.cratemap.test.ts:224-255`).
- [X] T005 Write the gate plan and request an adversarial Codex review (Constitution IV, spec FR-013) before T006 and T022: write `specs/027-codex-app-server/review-gate.md` covering the `SHELL_TOOLS` and `ActionKind` changes in `crates/tervin-app/src/state.rs`, the answer mapping (Allow → `accept`, Deny → `decline`, Unanswered/Stop → `cancel`, no arbiter → `decline`), the closed `Decision` enum that cannot emit a widening decision, the exec fallback rule (timeout falls back, a `thread/start` error does not), attribution (`Tervin` vs `ProviderNative`), and open questions Q3 to Q5 of plan.md; run `/codex:adversarial-review` on it and record findings and their resolution in the same file. Stop if a finding requires an architectural change.
- [X] T006 Implement research R3 in `crates/tervin-app/src/state.rs`: `SHELL_TOOLS` (`:2294`) becomes `["Bash", "execute", "shell"]` with the doc comment at `:2277-2293` naming Codex's app-server as the source of `shell`; add `"apply_patch"` to the `ActionKind::FileWrite` arm (`:2552-2557`). T003's tests pass. If spec 022 has already landed these entries, skip the code and keep the tests.
- [X] T007 [P] Write failing unit tests in the `mod tests` of `crates/agent-runtime/src/codex/normalize.rs`: `an_app_server_item_maps_through_the_same_item_vocabulary` (`item/completed` with `agentMessage`, `commandExecution`, `fileChange`, `mcpToolCall`, `webSearch`, `plan`, `reasoning` yields the same kinds `line()` yields for the exec envelope), `command_output_deltas_are_command_output`, `token_usage_is_tokens_and_never_money` (`thread/tokenUsage/updated` gives `cost.updated` with `total_cost_usd: None`, and no event when no count is present), `turn_plan_updates_are_the_plan`, `an_unparseable_item_or_unknown_notification_is_unclassified_and_counted`. (landed, plus `an_app_server_file_change_with_a_tagged_kind_reaches_review` and `a_failed_turn_is_a_failure_and_an_interrupted_one_is_not`)
- [X] T008 Implement `pub fn app_server_notification(&mut self, method: &str, params: &serde_json::Value) -> Vec<TervinEvent>` in `crates/agent-runtime/src/codex/normalize.rs` per research R4, reusing the private `fn item` (`:256`), `fn unclassified` (`:480`) and the disjoint-token rule (`:146-188`); update the module doc (`:1-37`) to say the app-server path feeds the same item mapping. T007 passes. (landed; found while writing it: 0.163.0 sends a change `kind` as `{"type": "add"}`, which the exec-shaped `Change` could not read, so `change_kind` accepts both; `thread/tokenUsage/updated` reads `tokenUsage.total`, because a `cost.updated` snapshot is cumulative)

**Checkpoint**: transport, normalizer and arbiter names ready; no story is user-visible yet.

---

## Phase 3: User Story 1 - A Codex Thread runs over the app-server (P1) MVP

**Goal**: one live Codex session per Thread; items stream; the Thread stays open between turns.

**Independent Test**: `cargo test -p agent-runtime --test codex_app_server` passes the US1 tests below against the fake peer in a temporary Git repository.

- [X] T009 [US1] Write failing integration tests in `crates/agent-runtime/tests/codex_app_server.rs`: `the_handshake_sends_the_policy_triple_and_the_first_prompt` (peer log shows `initialize.clientInfo {name: "tervin", title: "Tervin"}`, then `initialized`, then `thread/start` with `approvalPolicy: "on-request"`, `approvalsReviewer: "user"`, `sandbox: "workspace-write"`, `serviceName: "tervin"`, `cwd` = the fixture root, then `turn/start {threadId, input: [{type: "text", text}]}`; `session_metadata().resume_id` is the peer's thread id); `items_from_the_app_server_reach_the_timeline` (agentMessage, commandExecution with outputDelta, fileChange, `turn/completed`); `an_unknown_notification_is_kept_as_unclassified_with_its_payload`; `a_refused_thread_start_fails_the_launch_with_codexs_words_and_retries_nothing` (peer answers `thread/start` with an error; launch errs with that text; the log holds exactly one `thread/start`); `a_binary_that_never_answers_initialize_falls_back_to_exec_and_says_observed` (peer ignores `initialize`; the adapter runs the exec argv against a fake exec script and the session's `permissions().tervin_can_intercept` is false with today's exec explanation); `a_missing_codex_fails_to_launch_with_the_located_reason` (binary path that does not exist); `a_thread_takes_its_second_prompt_in_the_same_child` (peer logs its pid on each `turn/start`; both equal); `a_child_that_dies_mid_turn_fails_the_thread_with_its_last_error_line`; `thread_closed_without_turn_completed_is_disconnected`; `every_approval_is_declined_while_no_arbiter_is_wired` (fail closed: peer receives `{decision: "decline"}`, `permission.denied {authority: Tervin}` with the no-arbiter reason).
- [X] T010 [US1] Implement the session in `crates/agent-runtime/src/codex/app_server.rs` per `data-model.md` (AppServerSession, Policy): handshake under `CATALOGUE_TIMEOUT`; `thread/start` with the policy fields from `contracts/app-server-wire.md` and `config.model_reasoning_effort` when `LaunchConfig.effort` is set; `turn/start` with `effort` when a prompt was given; a notification pump feeding `CodexNormalizer::app_server_notification` and stamping `tervin_thread`; `thread/closed` before `turn/completed` emits `ThreadState::Disconnected`; every server request answered exactly once, approvals with `decline` and the no-arbiter reason (the ACP fail-closed sentence, `acp/mod.rs:1083-1085`), other methods per the contract's table; `impl AgentSession` (`send_input` with no active turn sends `turn/start`; `session_metadata` (set `SessionMetadata.protocol` if the in-flight `ProtocolSeen` change has landed, plan.md "The tree moved"), `diagnostics`, `is_running`, `accepts_input`, `turn_active`, `shutdown`, `shutdown_and_wait` with observed reaping as `codex/runtime.rs:843-865`).
- [X] T011 [US1] Wire selection in `crates/agent-runtime/src/codex/runtime.rs`: `start()` (`:377`) tries the app-server session first and falls back to today's exec path only on an `initialize` timeout or an exit before `initialize` answers (research R7); a `thread/start` error is returned as the launch error. Rewrite the module docs `crates/agent-runtime/src/codex/mod.rs:1-11` and `codex/runtime.rs:1-25` to say the app-server path is gated and `exec` is observed (FR-001), keeping the `EXEC_ARGS` and "What Tervin deliberately does not pass" sections true.
- [X] T012 [US1] Interim capability text in `crates/agent-runtime/src/codex/app_server.rs`: `app_server_capabilities()` with the US3.3 rows from `contracts/capabilities-and-events.md`, except `native_permission_bridge: Unsupported { reason: "Tervin declines every approval Codex asks for until the Tervin Rules gate is wired to the app-server. Actions inside Codex's sandbox are observed." }`, and `permissions()` with `tervin_can_intercept: false` and the same sentence. US2 and US3 replace this. Unit test `every_absent_app_server_capability_explains_itself` (the shape of `every_absent_capability_explains_itself` in `codex/runtime.rs`).

**Checkpoint**: US1 is shippable alone (T001 to T012): a held, honest, fail-closed Codex session.

---

## Phase 4: User Story 2 - Codex's approvals are answered by Tervin Rules (P1)

**Goal**: both `requestApproval` requests reach the arbiter; a denial is one Codex honours.

**Independent Test**: the US2 tests in `crates/agent-runtime/tests/codex_app_server.rs` pass with the recording `TestArbiter`; the live test passes under `TERVIN_LIVE_CODEX=1`.

- [X] T013 [US2] Failing test `a_declined_command_does_not_run_and_codex_is_told` in `crates/agent-runtime/tests/codex_app_server.rs`: the peer sends `item/commandExecution/requestApproval {threadId, turnId, itemId, kind: "command", command: ["touch", "side-effect"], cwd, reason}` and runs the command itself only on `accept`; the arbiter denies (`DENY-ME` in `reason`). Assert the peer received `{decision: "decline"}`, `side-effect` is absent from the fixture root, `permission.requested {interceptable: true}` precedes `permission.denied {authority: Tervin}`, and the arbiter saw `tool_name: "shell"`, `runtime_id: "codex"`, `input.command == "touch side-effect"` as one string. (landed 2026-11-15: `command` is one string, as the 0.163.0 schema has it, so nothing is joined; the peer runs the command only on `accept`, and `an_allowed_command…` shows the file does appear then. Written after the gate it tests; watched failing by mutating Deny to `accept`.)
- [X] T014 [US2] Failing test `an_allowed_command_is_accepted_once_and_never_for_the_session` in the same file: the peer offers `availableDecisions` including `acceptForSession` and `acceptWithExecpolicyAmendment`; the arbiter allows; the peer received exactly `{decision: "accept"}`; `permission.granted {authority: Tervin, scope: "once"}` was emitted. (landed 2026-11-15: the whole result object is compared, so nothing rides beside `accept`. Written after the gate; not watched failing on its own.)
- [ ] T015 [US2] Failing test `a_file_change_request_shows_the_arbiter_the_diff_codex_announced` in the same file: `item/started` `fileChange` with `changes[{path, kind, diff}]`, then `item/fileChange/requestApproval` for that `itemId`; the arbiter saw `tool_name: "apply_patch"` with those changes and the `reason`. [BLOCKED: refused by review-gate.md, not by any binary. Not built as written, and must not be: the re-review of Revision 3 ruled that file changes are declined, not shown to the arbiter, because Tervin cannot confine Codex's writer. The built claim is the opposite one, held by `a_file_change_and_network_access_are_declined_without_asking_anyone`. Unblocked only by a new plan for a path-judging route, with its own adversarial review, approved by the owner.]
- [X] T016 [US2] Failing tests in the same file: `stop_during_a_request_answers_cancel_and_interrupts_the_turn`; `an_unanswered_hold_answers_cancel_and_records_no_denial` (arbiter returns `ArbiterDecision::Unanswered`; peer gets `cancel`; no `permission.denied` event, plan.md Q5 default). (landed 2026-11-15: `stop_during_a_request_answers_cancel_and_interrupts_the_turn` is new and asserts the cancel precedes `turn/interrupt`; the second claim had already landed as `a_request_nobody_answered_is_cancelled_and_records_no_decision`. Watched failing by mutating Unanswered to `accept`.)
- [X] T017 [US2] Failing tests in the same file: `a_decline_tervin_gave_is_not_credited_to_codex_again` (after T013's decline the item completes `declined`; exactly one `permission.denied`, authority `Tervin`); `a_decline_codex_made_alone_is_credited_to_codex` (`ProviderNative`); `auto_review_is_drawn_as_codexs_decision_not_tervins` (`item/autoApprovalReview/completed`); `a_blocking_user_hook_is_a_denial_credited_to_the_hook` (`hook/completed` `status: "blocked"` gives `ProviderNative` and a `HookRun` with `is_tervin: false`); `a_hook_holding_a_turn_is_named_as_codexs_hook` (`hook/started` on `PermissionRequest`). [PARTIAL, 2026-11-15] Landed: `codexs_declined_item_after_tervins_refusal_is_not_a_second_refusal` (the first claim, under its landed name), `a_decline_codex_made_alone_is_credited_to_codex`, `a_blocking_user_hook_is_a_denial_credited_to_the_hook`, `a_hook_holding_a_turn_is_named_as_codexs_hook` (named in `SessionMetadata.hook_runs` with `is_tervin: false`, not as a Thread state: a turn held by the user's hook is not waiting on the user). (landed 2026-11-16: `auto_review_is_drawn_as_codexs_decision_not_tervins`, against the params codex-cli 0.169.0's schema gives (research R12), watched failing first with no event at all. `approved` and `denied` are `ProviderNative` decisions with the rationale; `timedOut`, `aborted` and an action type the schema does not list stay `runtime.unclassified` with the body kept.)
- [X] T018 [US2] Failing test `waiting_on_approval_lasts_until_codex_says_the_request_resolved` in the same file: `thread/status/changed {active {activeFlags: ["waitingOnApproval"]}}` gives `WaitingForPermission`; `serverRequest/resolved` for that id ends it. (landed 2026-11-15: the flags are read from either nesting `active {activeFlags}` could serialise as, since no live turn has shown which; the wait ends as `Executing` only when no request is still open. Not watched failing before the implementation.)
- [X] T019 [US2] Failing tests in the same file: `a_permissions_request_grants_nothing_until_someone_answers` (`item/permissions/requestApproval` answered `{permissions: {}, scope: "turn"}`); `an_elicitation_tervin_cannot_draw_is_declined` (`{action: "decline"}`); `a_user_input_request_is_refused_with_a_reason_rather_than_left_hanging` (JSON-RPC error with the contract's message, plus `runtime.unclassified`). (landed 2026-11-15, three tests under the names given. Two differences: a permissions request answered with nothing granted is now also said on the timeline as a refusal by Tervin, and a declined elicitation is kept as `runtime.unclassified`; before, both were answered and left no row.)
- [X] T020 [P] [US2] Failing unit test `no_code_path_can_send_a_widening_decision` in `crates/agent-runtime/src/codex/app_server.rs`: the closed `Decision` enum serialises to exactly `{"accept", "decline", "cancel"}`, and no source line in the module contains `acceptForSession`, `acceptWithExecpolicyAmendment`, `applyNetworkPolicyAmendment`, `auto_review` or `"never"` outside this test (read with `include_str!`). (landed 2026-11-15: `enum Decision` with `wire()` replaced six string literals; the test also asserts one `"decision"` key and one `"accept"` in the shipped module.)
- [X] T021 [US2] Live test `a_real_codex_request_is_declined_and_the_file_is_absent` in `crates/agent-runtime/tests/codex_app_server.rs`, behind `TERVIN_LIVE_CODEX=1` (the guard in `a_real_codex_thread_survives_its_second_prompt`, `codex/runtime.rs`) and returning early when `codex` is absent: `permission_mode: "read-only"`, prompt asking Codex to create a named file in a temporary Git repository, a denying arbiter; assert at least one request reached the arbiter, the answer was `decline`, and the file is absent. Bounded at 120 s like `drain_one_turn`.
- [X] T022 [US2] Implement the gate in `crates/agent-runtime/src/codex/app_server.rs` (after T005): store the arbiter; for both approval methods build the `ArbiterRequest` per `data-model.md` "Arbiter input shapes" (argv joined with `shell_words::join`, original kept as `argv`; `fileChange` changes looked up by `itemId` from the last `item/started`), `wait: None`; emit `permission.requested` and `WaitingForPermission` first; answer with the closed `Decision`; record `Answered` by id; `Unanswered` and Stop give `cancel`. T013 to T016 and T020 pass.
- [X] T023 [US2] Hand Codex the arbiter: add `CodexRuntime::with_arbiter` in `crates/agent-runtime/src/codex/runtime.rs` passing it to the app-server session, and replace `crates/agent-runtime/src/registry.rs:141-144` with the `:136-139` shape, rewriting the comment. Add `the_codex_adapter_is_handed_the_arbiter` to the `mod tests` at `registry.rs:377`.
- [X] T024 [US2] Implement attribution and status in `crates/agent-runtime/src/codex/app_server.rs` and, where an item path is involved, `crates/agent-runtime/src/codex/normalize.rs`: suppress the `ProviderNative` denial (`normalize.rs:354-363`) for an `itemId` in `answered`; auto-review, blocking hooks and `hook/started|completed` per `contracts/capabilities-and-events.md`; `thread/status/changed` and `serverRequest/resolved` state; `model/rerouted` sets `SessionMetadata.model` with a diagnostic; `turn/completed` `failed` (including `tooManyDenials`) gives `thread.failed` with Codex's message. T017 and T018 pass. [PARTIAL, 2026-11-15] Landed: hook runs and the blocking-hook denial (`normalize.rs`), `thread/status/changed` and `serverRequest/resolved` state, the suppression and the failed turn (already landed). (landed 2026-11-16, from the schema's params: auto-review in `normalize.rs` (T017's test); `model/rerouted` sets `SessionMetadata.model` to `toModel` for the session's own thread and puts Codex's notice on the timeline as a warning naming both models and the reason, `a_reroute_names_the_model_codex_moved_the_thread_to_and_why`, watched failing first. A reroute missing either model stays unclassified. Not done: the model `thread/start` answers with is not read, so `model` is `None` until a reroute.)
- [X] T025 [US2] Implement the question requests in `crates/agent-runtime/src/codex/app_server.rs` fail-closed per `contracts/app-server-wire.md` (T019 passes). Once spec 003's `question.asked` / `question.answered` exist in `crates/tervin-core/src/events.rs`, emit them and answer from `question.answered` (a separate follow-up task; out of scope until 003 lands). (the fail-closed half, which is this task; T019 holds it. The `question.asked` half is the separate follow-up the task names: [BLOCKED: spec 003, whose events are not in `tervin-core/src/events.rs`].)
- [X] T026 [US2] Documents per FR-011 in one commit with T022 and T023: `docs/AGENTS.md` row `:19` and section `:33-36` say Tervin Rules answer what Codex asks over its app-server, sandbox-allowed actions are observed, `exec` stays observed; `:49-52` keeps its first sentence and drops "since Tervin has no gate of its own to put in its place", adding that the sandbox stays on because the gate only sees what the sandbox would block; `:59-61` stays; "How long an agent waits for you" (`:463-480`) gains that a Codex request waits for as long as you take. Add the work to `docs/superpowers/TODO.md`. Any test name a document cites must exist (`ui/src/lib/docs.evidence.test.ts`); run `pnpm exec vitest run --maxWorkers=4 ui/src/lib/docs.evidence.test.ts`. (landed 2026-11-15, uncommitted: `docs/AGENTS.md` gained the three refused questions, steering, Stop, the two sandboxes, hooks, the Codex wait, and the sandbox sentence FR-011 words; `docs/ARCHITECTURE.md` the closed answer and the raw pointer; `docs/superpowers/TODO.md` a section. The row and the opening paragraph had landed with US2.)

**Checkpoint**: US1 and US2 together are the gated Codex runtime (SC-001).

---

## Phase 5: User Story 3 - What the capability strip may say (P2)

**Goal**: the capability set and `PermissionState` say exactly what is gated and what is observed.

**Independent Test**: `cargo test -p agent-runtime codex::` and `cargo test -p tervin-app --test capability_surface`.

- [X] T027 [US3] Failing unit tests in `crates/agent-runtime/src/codex/app_server.rs`: `the_bridge_is_partial_and_names_what_is_observed_before_any_request` (note text from `contracts/capabilities-and-events.md`; `permissions().tervin_can_intercept` false with "installed as the app-server's reviewer but not consulted yet"); `the_bridge_is_supported_for_this_session_after_the_first_resolved_answer` (answered alone is not enough; `serverRequest/resolved` is); `concurrent_turns_names_steer_and_its_refusal`; `hooks_say_codex_runs_its_own_and_tervin_installs_none`; `subagents_stay_unknown_until_a_collab_item_is_observed`. (landed 2026-11-15 as unit tests on `gate_capabilities`; the session half is `the_gate_is_claimed_only_after_codex_confirms_an_answered_request`, which now also holds `tervin_can_intercept` false before confirmation. With no arbiter the bridge stays `Unsupported`, not `Partial`: nothing is put to anyone.)
- [X] T028 [P] [US3] In `crates/agent-runtime/src/codex/runtime.rs` tests: keep `the_permission_capability_says_tervin_cannot_gate_codex` (`:1215-1231`) asserting on `codex_capabilities()` and update its comment to say it pins the exec path; add `discovery_names_the_gate_for_threads_and_observation_for_one_shots`. (landed 2026-11-15.)
- [X] T029 [US3] Implement in `crates/agent-runtime/src/codex/app_server.rs`: replace T012's interim bridge with `Partial` and the contract's note; `bridge_confirmed` set on `serverRequest/resolved` for an answered id; `capabilities()` and `permissions()` read it (the `claude/mod.rs:902-916` pattern); `subagents`/`remote_execution` refined on a `collabAgentToolCall` item. T027 passes. (landed 2026-11-15. `permissions().tervin_can_intercept` was true on an installed arbiter alone and is now true only after confirmation. `subagents` becomes `Partial` on a `collabAgentToolCall` item; `remote_execution` does not move, because a collaborating agent says nothing about where anything runs.)
- [X] T030 [US3] In `crates/agent-runtime/src/codex/runtime.rs`: `CodexRuntime::capabilities()` (`:336`) and `Discovery.capabilities` (`:332`) return `app_server_capabilities()`; the discovery note (`:319-322`) becomes the contract's sentence. `every_capability_a_runtime_declares_absent_says_why` (`crates/tervin-app/tests/capability_surface.rs:689`) passes with `FAMILIES` (`:657-667`) unchanged. T028 passes. (landed as `runtime_capabilities(arbiter)`, which is `app_server_capabilities()` plus the fallback named; the discovery note is `discovery_note`. `capability_surface` passes with `FAMILIES` unchanged.)

---

## Phase 6: User Story 4 - Steer, interrupt, resume, and the headless one-shot (P2)

**Goal**: mid-turn prompts steer, interrupts ask first, resumes keep the policy, `exec` stays for one-shots.

**Independent Test**: the US4 tests in `crates/agent-runtime/tests/codex_app_server.rs`.

- [X] T031 [US4] Failing tests in `crates/agent-runtime/tests/codex_app_server.rs`: `a_prompt_during_a_turn_is_steered_with_the_active_turn_id`; `a_turn_codex_cannot_steer_says_so_on_the_composer_rather_than_queueing` (peer errors `activeTurnNotSteerable`; `send_input` returns that message); `interrupt_asks_codex_first_and_kills_only_a_turn_that_keeps_running` (two scenarios: peer completes the turn; peer ignores `turn/interrupt` and is killed after `CATALOGUE_TIMEOUT`); `resume_into_the_same_cwd_is_thread_resume_with_the_same_policy`; `resume_into_a_new_worktree_forks_and_rebinds_the_resume_id`; `permission_mode_exec_runs_the_one_shot_and_never_starts_an_app_server` (a fake script records its argv; `turn_args` shape from `codex/runtime.rs:478-516`). [PARTIAL, 2026-11-15] Landed: `a_prompt_during_a_turn_is_steered_with_the_active_turn_id`, `a_turn_codex_cannot_steer_says_so_on_the_composer_rather_than_queueing`, `interrupt_asks_codex_first_and_kills_only_a_turn_that_keeps_running`, `permission_mode_exec_runs_the_one_shot_and_never_starts_an_app_server`; the resume claim had landed as `a_resumed_thread_is_held_on_the_app_server_with_the_same_policy`. (landed 2026-11-16: `resume_into_a_new_worktree_forks_and_rebinds_the_resume_id` and `a_thread_codex_cannot_read_is_neither_resumed_nor_forked_on_a_guess`, watched failing first, with T033.)
- [X] T032 [US4] Implement steer and interrupt in `crates/agent-runtime/src/codex/app_server.rs` per research R8; an open approval at interrupt is answered `cancel` first. (landed 2026-11-15. The grace is 5 s (`INTERRUPT_GRACE`), not `CATALOGUE_TIMEOUT`'s 1.5 s: here the process is the whole Thread, so a false kill costs a resume. A turn claimed and not yet named by Codex can be neither restarted nor steered, and that prompt is refused unsent. A steered prompt goes on the timeline only once Codex has taken it.)
- [X] T033 [US4] Implement resume and fork in `crates/agent-runtime/src/codex/app_server.rs` and `CodexRuntime::resume` (`crates/agent-runtime/src/codex/runtime.rs:371`) per research R8, with the R10 policy fields on both. Resume landed 2026-11-05 with the policy fields. (fork landed 2026-11-16, from codex-cli 0.169.0's schema, research R12: a resume first sends `thread/read {threadId, includeTurns: false}` and compares `thread.cwd`, a required field, with the launch's directory after canonicalising both, since Codex records `/private/var/…` for `/var/…`; the same directory is `thread/resume`, another is `thread/fork` with the same policy and no `serviceName`, the session's `resume_id` becomes the fork's id and a diagnostic names both. A read Codex refuses fails the launch in its words. Observed live once against the owner's login, one one-word turn: `a_real_thread_resumes_where_it_ran_and_forks_anywhere_else`. Found doing it: on 0.169.0 a thread that never had a turn cannot be read, resumed or forked ("no rollout found"), so the no-prompt live test no longer resumes.)
- [X] T034 [US4] In `crates/agent-runtime/src/codex/runtime.rs`: `permission_mode == Some("exec")` routes to today's exec `start()` unchanged; rewrite `a_real_codex_thread_survives_its_second_prompt` (`:1350`) so it also asserts `is_running()` stays true between the two turns, which only a held session can (SC-004). The `exec` route landed as `EXEC_MODE` and is held by `permission_mode_exec_runs_the_one_shot_and_never_starts_an_app_server`; `a_thread_takes_its_second_prompt_in_the_same_child` asserts `is_running()` between the turns against the test peer. (landed 2026-11-16: `drain_one_turn` also ends on `thread.completed` and `thread.failed`, which is how the app-server path ends a turn, and the live test asserts `is_running()` between its turns. Run once with `TERVIN_LIVE_CODEX=1` against the owner's login on codex-cli 0.169.0: passed in 18 s, two one-word turns, the second answered in the same process.)

---

## Phase 7: User Story 5 - The sandbox follows the role (P3)

**Goal**: `workspace-write` by default, `read-only` for Reviewer roles, `danger-full-access` refused.

**Independent Test**: the US5 tests below.

- [X] T035 [US5] Failing tests: in `crates/agent-runtime/src/codex/runtime.rs` tests `launch_options_offer_workspace_write_and_read_only_and_nothing_wider`; in `crates/agent-runtime/tests/codex_app_server.rs` `danger_full_access_is_refused_by_name_before_anything_starts` (the peer log stays empty), `a_bypass_named_mode_is_refused` (uses `SessionMode::names_a_bypass`, `runtime.rs:403`), `read_only_is_sent_as_the_sandbox`, `a_mode_change_mid_session_takes_effect_on_the_next_turn_and_is_reported_after_it_starts` (`turn/start.sandboxPolicy {type: "readOnly"}`; `session_metadata().permission_mode` changes only after `turn/started`). (landed 2026-11-15, the five tests under the names given. The three refusals passed on arrival, since `SandboxMode::from_mode` had landed with US1; the mode change was built for its test.)
- [x] T036 [P] [US5] **Done by 005 T027 instead, as the owner decided 2026-12-09**: a Role that asks or only plans launches Codex read-only and holds it there (`a_role_that_asks_or_only_plans_keeps_codex_in_its_read_only_sandbox`); no glyph decides. As first written: Failing test `a_reviewer_role_launches_codex_read_only_unless_the_profile_says_otherwise` in the `mod tests` of `crates/tervin-app/src/work.rs` (`:4105`) against a new pure function `codex_sandbox_for(runtime_id: &str, profile_mode: Option<&str>, glyph: Option<RoleGlyph>) -> Option<String>`: `Reviewer` with no profile mode gives `Some("read-only")`; any other glyph or runtime gives the profile mode unchanged. [BLOCKED: owner. `work.rs` is no longer in flight (spec 037 US6.1 committed it on 2026-11-15); what blocks it now is the task itself. `launch_prompt` hands every launched agent a "Notes file path" to write, and a read-only Codex can write nothing, while file changes are declined on the app-server path (T015). Built as written, a Reviewer would launch unable to record its notes. Whether a Reviewer writes notes, or its notes go somewhere Tervin writes for it, is the owner's call.]
- [X] T037 [US5] Implement in `crates/agent-runtime/src/codex/runtime.rs` (`launch_options().modes`, `:359-363`) and `crates/agent-runtime/src/codex/app_server.rs` (Policy validation and `set_permission_mode` per research R10). T035 passes. (landed 2026-11-15. `sandboxPolicy` is sent once, on the turn that changes it, as `{type}` alone. Unverified: whether real Codex accepts `{type: "workspaceWrite"}` with no other field; a refusal there fails that prompt with Codex's words and the mode stays pending.)
- [x] T038 [US5] **Done by 005 T027 instead** (see T036). As first written: Implement `codex_sandbox_for` in `crates/tervin-app/src/work.rs` and call it where the Board launch sets `config.permission_mode` (`:3935`), reading the selected Role's `glyph` from `board.roles(&task.project_root)` by `view.role_id`. T036 passes. Container and gVisor stay refused (`:3668`); `externalSandbox` is spec 008's. [BLOCKED: owner, with T036, for the same reason.]

---

## Phase 8: Polish and cross-cutting

- [X] T039 Run `cargo fmt`, `cargo clippy --workspace`, and the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files: `crates/agent-runtime/src/codex/app_server.rs`, `crates/agent-runtime/src/codex/normalize.rs`, `crates/agent-runtime/src/codex/runtime.rs`, `crates/agent-runtime/src/codex/mod.rs`, `crates/agent-runtime/src/registry.rs`, `crates/agent-runtime/tests/codex_app_server.rs`, `crates/tervin-app/src/state.rs`, `crates/tervin-app/src/work.rs`. (2026-11-15, for `crates/agent-runtime` only: `cargo +1.97.1 fmt -p agent-runtime`, `cargo +1.97.1 clippy -p agent-runtime --all-targets` clean, the NUL sweep over the five changed files. `state.rs` and `work.rs` were not changed by this pass.)
- [X] T040 Run the repository gates and record the results in the commit message: `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck` (SC-005); confirm `docs.cratemap.test.ts` names `app_server.rs`. (2026-11-16, at 8888ad9 plus the T041 documents, Node 22, Rust stable: `cargo test --workspace --no-fail-fast` 2731 passed, 0 failed, 0 ignored, over 95 test binaries; `vitest` 5488 of 5489 and 382 of 383 files, the one failure `pickup_closes_open_menus_dims_in_place_and_keeps_the_card_interactive` in `board.dom.test.tsx`, an element not found under a load average of 114 to 127, and the file alone passed 50 of 50; `pnpm lint` no problems; `pnpm typecheck` both projects clean; `docs.cratemap.test.ts` passes and ARCHITECTURE.md names `codex/app_server.rs`. `cargo fmt --all --check` flags `tervin-core/src/ids.rs`, which this feature did not touch and the base already flags; `agent-runtime` is clean under fmt and clippy.)
- [X] T041 Walk `specs/027-codex-app-server/quickstart.md` steps 1 to 6, and step 5 if credentials are available; write what could not be verified (live turn, field drift, `generate-json-schema` side effects, string request ids) into `docs/superpowers/TODO.md`. (walked 2026-11-16 on codex-cli 0.169.0: steps 1 to 4 and 6 inside T040's workspace run plus the schema test; step 5's three live tests each run once with `TERVIN_LIVE_CODEX=1` against the owner's login and passed, the denial among them: a real request reached the arbiter, was declined, and the file was absent. Steps 3 and 4 had stale expectations (a `Partial` bridge with no arbiter; an argv `command`; `apply_patch` as a `FileWrite`) and now say what was built. Not verifiable here, in `docs/superpowers/TODO.md`: steering, interrupt, hooks, auto-review and a reroute on a real turn; shapes around the schema's names; string request ids; step 7 in the app.)

---

## Dependencies and execution order

- Setup (T001, T002) before everything.
- Foundational: T003 before T006; T005 before T006 and T022; T007 before T008; T004 before every story.
- US1 (T009 to T012) depends on Foundational. MVP.
- US2 depends on US1 (it extends the session). T013 to T020 before T022; T022 before T023 and T024; T026 lands with T022 and T023.
- US3 depends on US2 (the bridge upgrade needs answered requests); T012's interim text is replaced by T029.
- US4 depends on US1; it can run beside US2/US3 only in a separate worktree, since all three edit `app_server.rs`.
- US5 depends on US1; T036 and T038 touch only `crates/tervin-app/src/work.rs` and can proceed beside US2 to US4.
- Polish last.

## Parallel opportunities

- T007 (normalize.rs) beside T003/T004 (different files).
- T020 (app_server.rs unit test) beside T013 to T019 (integration test file).
- T028 (runtime.rs tests) beside T027 (app_server.rs tests).
- T036 (work.rs) beside T035 and any US2 to US4 task.

Example for US5:

```text
Agent A: T035 then T037 (agent-runtime)
Agent B: T036 then T038 (tervin-app/src/work.rs)
```

## Implementation strategy

1. MVP: T001 to T012. A held Codex session that declines every approval fail-closed and says so.
2. Gate: T013 to T026 (needs T005's review). This is the feature's point; ship US1 and US2 together if possible.
3. Honest strip: T027 to T030.
4. Steer and resume: T031 to T034.
5. Role sandbox: T035 to T038.
6. Polish: T039 to T041.

Commit per task group, naming the consistency tests each commit is bound by
(`docs.cratemap.test.ts` for T004, `capability_surface.rs` for T030, `docs.evidence.test.ts` for
T026).
