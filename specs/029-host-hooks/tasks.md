---
description: "Task list for 029 host hooks"
---

# Tasks: Host hooks, every one a host offers, failing closed where it can

**Input**: `specs/029-host-hooks/` (plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md)

**Tests**: required by the constitution (Principle II) and CLAUDE.md's testing standard. Each test task comes before the implementation it proves, is named as a claim about behaviour, and drives the real thing: a real Unix socket (`start_gate`), the real hook client as a child process (`run_client_capturing`, `crates/agent-runtime/src/claude/hooks.rs:1220`), a real PTY, a real temporary git repository, live hosts behind `TERVIN_LIVE_CLAUDE=1` / `TERVIN_LIVE_CODEX=1`. A test whose binary is absent returns early with the reason.

**Done for every task**: `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`, `cargo fmt`, `cargo clippy` (CLAUDE.md). A Claude Code hook never prints `allow` in any task.

**Working tree note**: while this was planned, other work modified `crates/agent-runtime/src/{acp/mod.rs,acp/protocol.rs,codex/runtime.rs,lib.rs,local/mod.rs,runtime.rs}`, `crates/agent-runtime/tests/acp_session.rs`, `docs/AGENTS.md`, `docs/superpowers/TODO.md`, `ui/src/components/ThreadPanel.tsx`, `ui/src/lib/{api,strings}.ts` and `ui/src/lib/docs.evidence.test.ts` (uncommitted). Several tasks edit those files and their cited line numbers may drift; re-locate by symbol, and settle the baseline with the owner before delegating to an isolated worktree.


> **Landed 2026-11-05 (uncommitted), the fail-closed half of US1.** `FAIL_CLOSED_SINCE`, `fails_closed(version)` and
> `"onFailure": "block"` in `hook_settings` (T004 without the reply `stdout` field, which is US2's); the launched binary
> is probed with a 3 s `VERSION_PROBE` and a note says the gate fails open when it is old or unreadable (T005); tests
> `a_version_at_or_above_the_gate_fails_closed_and_one_below_does_not`, `a_hook_whose_tervin_is_gone_is_a_denial_not_a_pass`,
> `an_older_runtime_gets_the_old_shape` (T003 and T006 in part), `the_launched_binary_is_the_one_whose_version_decides_the_gate`,
> and the live `an_unreachable_tervin_denies_the_call_on_this_runtime`, passed against claude 2.1.318 (T007); the gate
> sentence and capability notes (T012); `docs/AGENTS.md` "What the hook gate cannot do" and the `hooks.rs` header (T014 in
> part). **Not landed**: the 60 s hold and everything under T002's review (T008 to T011, T013, the hold half of T006 and
> T014), the reply `stdout` field (T003, T004), and T001's recordings.


> **Landed 2026-11-05 (uncommitted): the hold half of US1.** `HELD_HOOK_TIMEOUT_SECS = 60`,
> `hook_timeout_secs` / `hold_budget` (58.5 s from 2.1.295, 5 s / 3.5 s before, plan Q3's default),
> `ArbiterHandler::holding`, the client's read timeout at the longest hold. No `HoldExpiry`: reading the
> code showed a hold that runs out is already a denial (`Unanswered` -> `Deny`), so the UI reads the
> length from `holds_until - created_at` and says "denied"; the shipped copy said "the tool call proceeds"
> and "too late to stop it", both false. Adversarial review (Codex) found the new copy too strong on an
> older release under a slow database and a promise about retries approve-once does not keep; both
> reworded, with the stale `policy.rs` and `tervin-work` `DeadlineKind` docs. Test
> `a_runtime_that_blocks_holds_for_a_minute_and_an_older_one_for_seconds`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: different files from every other task it could run beside, no dependency on an incomplete task.
- **BLOCKED**: waits on an owner or Claude decision named in plan.md Open questions.
- **DEPENDS**: waits on another spec landing in the tree.

---

## Phase 1: Setup

- [ ] T001 Record live hook inputs from claude 2.1.317 or later (`TERVIN_LIVE_CLAUDE=1`, a login shell so `claude` resolves): with a scratch `--settings` file outside the repository registering a recording command on `PreToolUse`, `PermissionRequest`, `Stop`, `SubagentStart`, `SubagentStop`, `TaskCompleted`, `WorktreeCreate`, `WorktreeRemove`, run `claude -p` in a temporary git repository; save each stdin JSON, home and temp paths replaced by placeholders, as `crates/agent-runtime/tests/fixtures/claude-hooks/<Event>.json`; save an `init` line with one plugin as `crates/agent-runtime/tests/fixtures/claude-hooks/init-with-plugins.json`; save a turn ending `stop_reason: "tool_deferred"` as `crates/agent-runtime/tests/fixtures/claude-hooks/tool-deferred.jsonl`; record a hook that sleeps past its `timeout` with `"onFailure": "block"` (blocked or not); record whether `agent_id` equals `task_started.tool_use_id` and whether the `-p` process exits or idles after `tool_deferred`. Fill the "Recorded live facts" table in `specs/029-host-hooks/research.md`. Never record credentials or environment.

---

## Phase 2: Foundational (blocks US1 to US4)

- [ ] T002 Write a plan and request an adversarial Codex review (`/codex:adversarial-review`, Principle IV, FR-010) covering: `onFailure: "block"` and the version gate; hold length per version (plan Q3); `HoldExpiry` on `ApprovalRequest` and the `note_hold` signature in `crates/rules-engine/src/policy.rs`; `ArbiterRequest.on_expiry` in `crates/agent-runtime/src/runtime.rs`; `PermissionArbiter::standing_deny` and whether `RulesEngine::evaluate` (`policy.rs:488`) registers a pending request on `RequireApproval`; the deferred hold and its audit rows; the socket reply `stdout` field. Record the verdict and any changed decision in `specs/029-host-hooks/research.md` under a "Review" heading. No code before this is answered.
- [ ] T003 Write tests in `crates/agent-runtime/src/claude/hooks.rs`: `a_version_at_or_above_the_gate_fails_closed_and_one_below_does_not` (2.1.295 and 2.1.318 true; 2.1.294, 2.0.999 and `"not a version"` false); `the_client_prints_the_servers_stdout_and_exits_with_its_code` (real socket, real client via `run_client_capturing`, a handler returning text and exit 0); `a_reply_without_stdout_from_an_older_server_prints_nothing`.
- [ ] T004 Implement in `crates/agent-runtime/src/claude/hooks.rs`: `FAIL_CLOSED_SINCE` with its reason, `fails_closed(version)`, a `fails_closed` parameter on `hook_settings`, `write_hook_settings` and `start_gate`, `onFailure: "block"` on the handler when true (contracts/claude-settings.md), the reply `stdout` field in `respond` and its printing in `run_hook_client` (contracts/hook-socket.md). Update the caller in `crates/agent-runtime/src/claude/mod.rs` (`start_gate`, `:297-350`) to pass `false` until T005.
- [X] T005 In `crates/agent-runtime/src/claude/mod.rs`: factor the `--version` parse out of `discover()` (`:626-639`) into one function used by both; in `start()` (`:417`) probe the binary about to be spawned (`binary_for` then `crate::path::spawn_name_for`) before `start_gate` and pass `fails_closed`; keep the result on `Shared`. Test in the same file's tests: `the_launched_binary_is_the_one_whose_version_decides_the_gate` (a temporary executable script printing `2.1.318 (Claude Code)` set as `LaunchConfig.binary`, asserting the written settings file carries `onFailure`).

**Checkpoint**: the settings file carries `onFailure` exactly when the launched binary is new enough; the client prints server-chosen stdout.

---

## Phase 3: User Story 1 - A hook that cannot reach Tervin denies the call (P1) MVP

**Goal**: the Claude gate stops failing open on 2.1.295 or later; the hold becomes the timeout; every sentence says so.

**Independent test**: `cargo test -p agent-runtime -- hooks` plus `TERVIN_LIVE_CLAUDE=1 cargo test -p agent-runtime -- an_unreachable_tervin_denies_the_call_on_this_runtime`.

### Tests

- [ ] T006 [US1] In `crates/agent-runtime/src/claude/hooks.rs` tests: `a_hook_whose_tervin_is_gone_is_a_denial_not_a_pass` (settings carry `onFailure: "block"`; the client against an unlinked socket exits 1 with "NOT checked", which this runtime treats as a block); `a_hold_that_expires_is_a_denial_the_agent_can_read` replacing `tervin_lets_go_of_a_tool_call_before_the_agent_stops_waiting_for_it` in `mod hold_budget` (`:629-671`) and rewriting the two margin tests against the new reason; `an_older_runtime_gets_the_old_shape_and_the_old_sentence` (2.1.294: no `onFailure`, timeout per plan Q3).
- [X] T007 [US1] Live test in `crates/agent-runtime/src/claude/hooks.rs` beside `the_real_cli_honours_a_refusal` (`:986`): `an_unreachable_tervin_denies_the_call_on_this_runtime` behind `TERVIN_LIVE_CLAUDE=1`: start a gate, remove the socket after launch, ask for `touch <tmp>/ran`, assert the file is absent and the tool result carries the hook's stderr; skip with the reason when `claude` is absent or older than 2.1.295.
- [ ] T008 [P] [US1] In `crates/rules-engine/src/policy.rs` tests: `a_held_request_says_what_happens_when_its_hold_runs_out` (`note_hold` with `Denied` is visible on `pending_requests`); `a_request_from_an_older_build_reads_as_proceeding` (JSON without `on_expiry` deserialises as `Proceeds`).
- [ ] T009 [P] [US1] UI tests: `ui/src/lib/deadline.test.ts` (`a_hook_hold_that_denies_says_holds_about_n_seconds_then_denied`, the old "held about 3.5 seconds" case kept for `proceeds`), and the expectations in `ui/src/shell/bell.dom.test.tsx`, `ui/src/surfaces/terminal/usethreads.test.ts`, `ui/src/surfaces/agents/useagents.test.ts`, `ui/src/surfaces/agents/inbox.dom.test.tsx`, `ui/src/components/approval.blast.dom.test.tsx` updated to read the length from `holds_until - created_at` and the verb from `on_expiry`.

### Implementation

- [X] T010 [US1] In `crates/agent-runtime/src/claude/hooks.rs`: `HOOK_TIMEOUT_SECS = 60` with the FR-001 reason; `HOLD_BUDGET` doc rewritten (the margin delivers the reason before the runtime's own block); the hold and timeout chosen per launch from `fails_closed` per plan Q3; `ArbiterHandler` carries its hold and `on_expiry` instead of reading the constant at `:328`. The `Unanswered` wording at `:354-360` is unchanged.
- [ ] T011 [US1] Add `HoldExpiry` and `ApprovalRequest.on_expiry` (`#[serde(default)]`) and the `note_hold` parameter in `crates/rules-engine/src/policy.rs` (`:347`, `:666`), rewrite the `holds_until` doc (`:375-390`); add `ArbiterRequest.on_expiry` and rewrite the `wait` doc and the `ArbiterDecision::Unanswered` doc (`:470`) in `crates/agent-runtime/src/runtime.rs`; set it at every construction: `crates/agent-runtime/src/claude/hooks.rs:320`, `crates/agent-runtime/src/claude/mod.rs:1068`, `crates/agent-runtime/src/acp/mod.rs:1058`, `crates/tervin-app/src/state.rs:2795`, `:3131`, `:3173`, `:3370`, `crates/agent-runtime/tests/acp_session.rs:364`; pass it to `note_hold` in `TervinArbiter::decide` (`crates/tervin-app/src/state.rs:2642`).
- [X] T012 [US1] In `crates/agent-runtime/src/claude/mod.rs`: `permissions()` gate-live sentence (`:858-866`) reads "A hook that cannot reach Tervin denies the call." when `fails_closed`, and keeps the fails-open sentence naming 2.1.295 otherwise; the `native_permission_bridge` note in `static_capabilities` (`:238-243`) and `capabilities()` (`:902-916`) the same. Test: `the_gate_sentence_says_denies_only_on_a_runtime_that_blocks`. `every_capability_a_runtime_declares_absent_says_why` (`crates/tervin-app/tests/capability_surface.rs:689`) must pass unchanged.
- [X] T013 [US1] UI: `on_expiry` beside `holds_until` in `ui/src/lib/api.ts:481`; `deadlineKind` in `ui/src/lib/deadline.ts` and `deadlineSentence` in `ui/src/lib/store.ts:8160-8175` read the verb and the length; keys `threads.deadline.hook` and `threads.deadline.hook.why` in `ui/src/lib/strings.ts:924-926` take `{n}` and the verb ("holds about {n}s, then denied"); comments at `ui/src/App.tsx:337` and `:1821` and the header of `ui/src/lib/deadline.ts` stop stating 3.5 s as the rule.
- [ ] T014 [US1] Docs: `docs/AGENTS.md:463-502` (the hook holds for the timeout and denies on expiry on 2.1.295 or later and still fails open below it; never `allow` through a hook; FR-002's paragraph on why the `can_use_tool` reply may answer `allow`); the module header of `crates/agent-runtime/src/claude/hooks.rs:1-40` and the comment at `:575-587` (the runtime does honour `defer` in `-p`; Tervin's "no objection" is silence); the `DeadlineKind` docs in `crates/tervin-work/src/model.rs:410-436` (the stored word `fails_open` is not renamed). Run `pnpm exec vitest run ui/src/lib/docs.agents.test.ts` and the SC-002 sweep in `specs/029-host-hooks/quickstart.md` §3.

**Checkpoint**: US1 ships alone: T001 to T014.

---

## Phase 4: User Story 2 - The rest of Claude's events, each observed before claimed (P1)

**Goal**: seven more events registered on the one handler; each `Partial` (drawn "registered, not consulted yet") until it fires.

**Independent test**: `cargo test -p agent-runtime -- hooks normalize` with the T001 fixtures; live subagent test.

### Tests

- [ ] T015 [US2] In `crates/agent-runtime/src/claude/hooks.rs`: `the_settings_register_every_event_this_spec_names_and_no_other`, replacing the single-event assertions of `the_settings_only_add_a_hook_and_nothing_else` (`:753-770`) while keeping its "only `hooks`" key check.
- [ ] T016 [US2] In `crates/agent-runtime/src/claude/hooks.rs`, each driving a T001 fixture through `start_gate` and the real client: `a_permission_request_a_deny_rule_matches_is_refused_in_the_decision_shape`; `a_permission_request_nothing_refuses_prints_nothing`; `a_stop_always_exits_zero_and_records_where_the_turn_ended`; `a_task_completed_off_the_board_is_never_refused`; `every_event_that_called_in_is_marked_fired_and_no_other`; extend `tervin_never_returns_allow_so_it_can_only_tighten` (`:722`) to every `HookDecision` variant and every event's stdout.
- [ ] T017 [P] [US2] In `crates/agent-runtime/src/claude/normalize.rs` tests: `a_subagent_announced_by_its_hook_is_not_announced_again_by_task_started`; `a_subagent_stop_finishes_it_once_with_the_transcript_in_raw` (keyed per research R6 and T001's recorded fact).
- [ ] T018 [P] [US2] In `crates/tervin-app/src/state.rs` tests (real rules engine and store via `arbiter()`): `a_standing_deny_rule_answers_a_permission_request_without_opening_a_hold` (no pending request, no `held` audit row, no banner).
- [ ] T019 [P] [US2] New `ui/src/components/threadpanel.hookevents.dom.test.tsx`: `the_hook_list_says_registered_not_consulted_until_an_event_fires` and `a_fired_event_is_marked_fired`.

### Implementation

- [ ] T020 [US2] In `crates/agent-runtime/src/claude/hooks.rs`: `REGISTERED_EVENTS`; `hook_settings` writes one entry per event (contracts/claude-settings.md); `HookRequest` fields from data-model E1; `HookDecision` per data-model E2 (rename `Defer` to `NoObjection`, add `Reply`); `HookGate.confirmed` becomes the fired set (data-model E4) with `confirmed()` meaning `PreToolUse` fired; `ArbiterHandler::decide` branches on `hook_event_name` (contracts/hook-replies.md).
- [ ] T021 [US2] `PermissionArbiter::standing_deny` (default `None`) and the `HostHooks` trait (data-model E6) in `crates/agent-runtime/src/runtime.rs`; `ClaudeCodeRuntime::with_host_hooks` in `crates/agent-runtime/src/claude/mod.rs`; wiring in `crates/agent-runtime/src/registry.rs:133-137`; `TervinArbiter::standing_deny` over `RulesEngine::evaluate` returning `Decision::Deny` only, and a `HostHooks` impl whose methods answer exit 0 / "not handled" until T026 and T029, in `crates/tervin-app/src/state.rs`. No new crate dependency (FR-009).
- [ ] T022 [US2] In `crates/agent-runtime/src/claude/mod.rs` and `crates/agent-runtime/src/claude/normalize.rs`: `Shared.normalizer` becomes `Arc<Mutex<Normalizer>>` created before `start_gate`; the gate observer routes `SubagentStart`, `SubagentStop` and `Stop` into new normalizer methods that emit `subagent.progress` / `subagent.finished` and record the turn boundary; `SessionMetadata.tervin_hook_events` (data-model E4) in `crates/agent-runtime/src/runtime.rs:271` filled from `REGISTERED_EVENTS` in `session_metadata()` (`mod.rs:823`).
- [ ] T023 [US2] UI: `tervin_hook_events` on the metadata type in `ui/src/lib/api.ts`; `HookRuns` in `ui/src/components/ThreadPanel.tsx` (rendered at `:1069`, defined at `:2620`) draws one row per registered event, "fired" or "registered, not consulted yet" (the wording of `claude/mod.rs:871-874`), via new keys in `ui/src/lib/strings.ts`.
- [ ] T024 [US2] Live test in `crates/agent-runtime/src/claude/hooks.rs` behind `TERVIN_LIVE_CLAUDE=1`: `a_subagent_is_announced_by_its_hook_before_its_first_progress`.

### TaskCompleted refusal (DEPENDS on spec 001 FR-006 `project_gates` / `task_gates`)

- [ ] T025 [US2] DEPENDS spec 001. Tests in `crates/tervin-app/tests/task_verdict.rs`: `a_board_task_with_observed_tests_and_no_passing_run_cannot_complete` (exit 2, the spec's sentence, `permission.denied { action: "complete: <subject>", authority: Tervin }`) and `a_task_with_a_passing_run_since_the_last_prompt_completes`. Live `a_task_list_completion_with_no_observed_test_run_is_refused` in `crates/agent-runtime/src/claude/hooks.rs`.
- [ ] T026 [US2] DEPENDS spec 001. Implement `HostHooks::task_completed` in `crates/tervin-app/src/state.rs` over spec 001's task gates and the Thread's `test.completed` events since the last prompt.

### Worktrees (BLOCKED on plan Q1)

- [ ] T027 [US2] BLOCKED Q1. Decide the registry shape for host-requested worktrees (`AppState::worktrees` is one `ThreadWorktree` per Thread, `crates/tervin-app/src/state.rs:1003`; it is the only confinement widening, `crates/tervin-app/src/commands.rs:68-73`); write a plan and request an adversarial Codex review; record the decision in `specs/029-host-hooks/research.md` R8.
- [ ] T028 [US2] After T027. New `crates/tervin-app/tests/host_worktrees.rs` over a real temporary git repository: `a_worktree_claude_asks_for_is_cut_by_tervin_and_confined`; `a_worktree_in_a_repository_with_no_commits_is_refused_with_place_threads_sentence` (exit 1, stderr); `removing_a_dirty_host_worktree_keeps_it_and_reports_the_count` (never `--force`); `the_threads_own_worktree_survives_a_host_worktree`.
- [ ] T029 [US2] After T028. Implement `HostHooks::worktree_create` / `worktree_remove` in `crates/tervin-app/src/state.rs` reusing `place_thread`'s checks and `retire_worktree` (`crates/tervin-app/src/commands.rs:3804`, `:3974`) and the registry shape T027 chose.
- [ ] T030 [US2] After T029. Live SC-004 in `crates/agent-runtime/src/claude/hooks.rs`: `an_isolated_subagent_leaves_one_tervin_worktree_and_no_claude_worktrees_dir`.

**Checkpoint**: events registered and drawn; subagents from hooks; TaskCompleted and worktrees land when their blockers clear.

---

## Phase 5: User Story 3 - A long hold through `defer` (P2)

**Goal**: past the hold, a single pending call is parked with `defer` and resumed when a person answers.

**Independent test**: `cargo test -p agent-runtime -- defer` and the live test.

### Tests

- [ ] T031 [US3] In `crates/agent-runtime/src/claude/hooks.rs`: `defer_is_printed_only_for_a_single_pending_call_in_a_p_run` (two pending ids: deny with the unanswered reason); `defer_is_never_printed_below_the_version_gate`.
- [ ] T032 [US3] In `crates/agent-runtime/src/claude/mod.rs` tests: `a_deferred_turn_resumes_with_the_same_mode_and_the_same_gate` (`build_args` with `resume` carries `--resume <id>`, the same `--permission-mode` and `--settings`, `:353-415`).
- [ ] T033 [US3] In `crates/tervin-app/src/state.rs` tests: `a_deferred_request_denied_by_a_person_is_one_enforced_deny` (one Ledger `EnforcedDeny`, no `EnforcedUnanswered`); `a_deferred_request_has_no_deadline_and_says_deferred`.
- [ ] T034 [P] [US3] `ui/src/lib/deadline.test.ts` and `ui/src/surfaces/agents/useagents.test.ts`: the word "deferred: the agent's turn ended and resumes when you answer" for `on_expiry: "deferred"`.

### Implementation

- [ ] T035 [US3] In `crates/agent-runtime/src/claude/hooks.rs` and `crates/agent-runtime/src/claude/mod.rs`: `ArbiterHandler` asks a pending-call count from the normalizer's `pending_tools` (`normalize.rs:49`) and sets `on_expiry: Deferred` when one call is pending and `fails_closed`; it maps `Unanswered` to `HookDecision::Defer` in that case and re-checks the count at expiry.
- [ ] T036 [US3] In `crates/tervin-app/src/state.rs` (`TervinArbiter::decide`, `:2630-2740`): on expiry with `Deferred`, keep the hold registered, clear `holds_until`, audit `deferred` rather than `unanswered`, write no Ledger row.
- [ ] T037 [US3] DEPENDS on T001's recorded process behaviour. In `crates/tervin-app/src/commands.rs` (`resolve_request`, `:2888`): answering a deferred request resumes the Thread with `runtime.resume` (`:4577`) and the same launch config; the re-fired `PreToolUse` meets the recorded decision (plan Q4).
- [ ] T038 [US3] In `crates/agent-runtime/src/claude/normalize.rs`: a `result` with `stop_reason: "tool_deferred"` sets `ThreadState::WaitingForPermission` with summary "paused, waiting for your answer" and keeps `deferred_tool_use` in raw.
- [ ] T039 [US3] UI: the deferred word in `ui/src/lib/deadline.ts`, `ui/src/lib/store.ts` and `ui/src/lib/strings.ts`; buttons unchanged (`ui/src/surfaces/agents/useAgents.ts:638-657`).
- [ ] T040 [US3] Live in `crates/agent-runtime/src/claude/hooks.rs`: `a_deferred_call_runs_only_after_a_person_answered` (`deferred_tool_use.id` equals the re-fired `tool_use_id`).
- [ ] T041 [US3] Docs: the defer paragraph in `docs/AGENTS.md` (§ "How long an agent waits for you").

---

## Phase 6: User Story 4 - Mods, and a deny that did not hold (P2)

**Goal**: name loaded plugins; report a Tervin denial the host overruled.

**Independent test**: `cargo test -p agent-runtime -- normalize` with T001's `init-with-plugins.json`.

- [ ] T042 [US4] In `crates/agent-runtime/src/claude/normalize.rs` tests: `init_plugins_are_read_and_named_in_the_gate_sentence`; `a_tervin_deny_followed_by_a_result_that_ran_is_observed_not_refused` (event half: `permission.granted { authority: ProviderNative, scope: "overruled a Tervin denial" }` after the deny).
- [ ] T043 [US4] `SessionMetadata.plugins` in `crates/agent-runtime/src/runtime.rs:271`; `init` arm reads `plugins` (`normalize.rs:249-293`); denied `tool_use_id`s shared between the gate observer (`mod.rs:1144`) and the `tool_result` arm (`normalize.rs:1049`); `permissions()` appends "one denial was overruled by the host"; `plugins` on the metadata type in `ui/src/lib/api.ts`.
- [ ] T044 [US4] BLOCKED Q2. Decide how the Ledger records an overruled hook denial given the append-only seal (`crates/block-engine/src/run.rs:12-18`, `crates/tervin-app/src/ledger.rs:9-21`, refusal written at `crates/tervin-app/src/state.rs:2614`); write a plan and request an adversarial Codex review; record it in `specs/029-host-hooks/research.md` R9.
- [ ] T045 [US4] After T044. Tests in `crates/tervin-app/src/ledger.rs`: SC-007 as decided, and `a_hook_deny_under_loaded_plugins_names_the_count`.
- [ ] T046 [US4] After T045. Implement in `crates/tervin-app/src/ledger.rs` / `crates/tervin-app/src/state.rs` and the Ledger sub strings in `ui/src/surfaces/ledger/useLedger.ts` and `ui/src/lib/strings.ts`.

---

## Phase 7: User Story 5 - A deny-only hook on Codex (P2) DEPENDS on spec 027

- [ ] T047 [US5] Probe: launch `codex app-server -c hooks=<json>` through spec 027's connection, read `hooks/list`, record acceptance and `HookTrustStatus` in `specs/029-host-hooks/research.md` R11.
- [ ] T048 [US5] Write a plan and request an adversarial Codex review for the fixed owner-only socket `<runtime_dir>/hook.sock` that answers for Tervin across sessions (data-model E7).
- [ ] T049 [US5] Tests: new `crates/agent-runtime/tests/codex_hooks.rs` with the fake app-server over a real pipe: `a_trusted_tervin_hook_upgrades_hooks_for_that_session`; `an_untrusted_hook_is_partial_with_the_tui_sentence` (hash first 8, rebuild note); `a_refused_hooks_override_writes_nothing_and_keeps_the_app_server_note`; `an_unknown_session_is_refused_not_ignored`.
- [ ] T050 [US5] New `crates/agent-runtime/src/host_hooks.rs` (declared in `crates/agent-runtime/src/lib.rs`) and its row in `docs/ARCHITECTURE.md` in the same change (`ui/src/lib/docs.cratemap.test.ts`): fixed socket, session map, `deny` or nothing.
- [ ] T051 [US5] Wire the hook into spec 027's app-server launch (`-c hooks=`, never `~/.codex/hooks.json`, never `--dangerously-bypass-hook-trust`) in the files spec 027 creates; `codex exec` keeps `hooks` `Unsupported` (`crates/agent-runtime/src/codex/runtime.rs:221-229`).
- [ ] T052 [US5] Live `TERVIN_LIVE_CODEX=1`: `a_shell_call_rules_refuse_is_denied_with_no_request_approval` in `crates/agent-runtime/tests/codex_hooks.rs`.

## Phase 8: User Story 6 - Muse hooks (P3) DEPENDS on spec 003

- [ ] T053 [US6] Probe `muse serve -c hooks=<json>`; record acceptance in `specs/029-host-hooks/research.md` R11.
- [ ] T054 [US6] In `crates/agent-runtime/tests/muse_echo.rs` (created by spec 003): `a_tervin_hook_reaches_the_socket_with_the_session_id` if accepted, else `hooks_stay_partial_and_say_where_muse_reads_them_from`.
- [ ] T055 [US6] Implement in spec 003's Muse adapter files and `crates/agent-runtime/src/host_hooks.rs`: Thread resolved from `MUSE_SESSION_ID`; `hookRun` with `runStatus: blocked` upgrades `hooks`; nothing written to Muse's settings or `.muse/hooks.json`.

## Phase 9: User Story 7 - OSC 9 and OSC 99 (P3)

- [ ] T056 [P] [US7] Unit tests in `crates/terminal-core/src/signals.rs`: `a_plain_osc_9_is_a_notification_and_progress_is_still_progress`; `an_osc_99_held_with_d0_is_one_notification_when_done`; `an_osc_99_with_no_id_is_one_notification_by_itself`; `unknown_osc_99_keys_are_ignored`; `open_osc_99_ids_are_bounded`.
- [ ] T057 [P] [US7] PTY test in `crates/terminal-core/tests/pty_roundtrip.rs`: `three_notification_sequences_yield_two_notifications_and_one_progress` (`printf` under `/bin/sh` into a real PTY, read through `ChunkAssembler`).
- [ ] T058 [US7] Implement in `crates/terminal-core/src/signals.rs` (`parse_osc9` text arm at `:365`, the OSC 99 accumulator, data-model E8, constants with reasons) and `crates/terminal-core/src/pty.rs` (`ChunkAssembler`, `:440-476`, owns the accumulator). `signals::parse` keeps returning `None` for `99`.
- [ ] T059 [US7] DEPENDS spec 015. Extend `an_osc_777_notify_from_a_pane_lights_the_bell_and_nothing_else` with the OSC 9 and OSC 99 sequences in the file spec 015 creates.

## Phase 10: Polish

- [ ] T060 Update `docs/superpowers/TODO.md` with what landed and what stays blocked (Q1, Q2, specs 001/003/015/027); run the full verification in `specs/029-host-hooks/quickstart.md` §1 and §3 and the NUL sweep from CLAUDE.md under `bash`.

---

## Dependencies

- T001 before every fixture-reading test (T016, T017, T042) and before T037.
- T002 before T004, T010, T011, T020, T021, T035, T036.
- Phase 2 (T003 to T005) before US1 to US4.
- US1 before US3 (`on_expiry`, hold). US2 T020 to T022 before US3 T035 (normalizer handle, decision enum).
- US4 event half (T042, T043) needs T022. T045 and T046 wait on T044 (Q2).
- T028 to T030 wait on T027 (Q1). T025, T026 wait on spec 001. US5 on spec 027; US6 on spec 003 and T050; T059 on spec 015.
- US7 is independent of everything else.

## Parallel examples

- US1: T008 (`policy.rs`) and T009 (UI tests) beside T006/T007 (`hooks.rs`).
- US2: T017 (`normalize.rs`), T018 (`state.rs`), T019 (new dom test) beside T015/T016 (`hooks.rs`).
- US7: T056 and T057 together, any time.

## Implementation strategy

- **MVP**: T001 to T014 (Setup, Foundational, US1). That alone closes the fail-open hole on 2.1.295 or later and fixes every sentence about it.
- Then US2 T015 to T024; US3; US4 event half; US7 whenever.
- Blocked and dependent tasks land as their decisions and specs arrive; none of them is needed for the earlier slices.
