# Tasks: Circuit Breaker composed with Tervin Rules

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first. Tests that need `cb` run the real one in a
temporary git repository and return early naming `cb` when `locate("cb")` does not find it.

**Gate**: T003 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the arbiter's
consult and its fail-closed answers, the audit attribution, the rules-engine policy for cb's state
directory, four new IPC commands, and the verbs' `append_run`
call site.

**Tool**: `~/projects/circuit-breaker`, read by T004 on 2026-12-22 (spec.md, Corrections). Tests that
need `cb` take `TERVIN_CB`, else that checkout, else PATH.

**IPC rule**: a reshaped or new command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require, so a `[REVIEW]` host task whose
caller is a `[UI: after 048 phase N]` task commits with it.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [x] T001 **Done 2026-12-22: the helpers were written with the tests that use them.** Fixtures, no behaviour: a new `crates/tervin-app/tests/circuit_breaker_contract.rs` with a helper that makes a temporary git repository with one commit and resolves `cb` through `tervin_core::binaries::locate`, returning `None` (and printing that `cb` was not found) when it is absent; in `crates/tervin-app/src/state.rs`'s test module, a helper building a `TervinArbiter` whose ground closure points at that repository. Each compiles with zero tests.

## Phase 2: Foundational

- [x] T002 **Decided 2026-12-10 by the owner: ~/projects/circuit-breaker at `97f63ab`, version 0.2.0.** [was BLOCKED: owner] Where does circuit-breaker live now, and at which version? `~/Projects/circuit-breaker` (the spec's `97f63ab`) is absent, `cb` is not on `PATH`, and neither the Claude plugin cache nor `~/.codex/plugins/cache/` holds it. Default: nothing that names cb's contract is built until the owner points at a checkout or an install.
- [x] T003 **Done 2026-12-22: `review-gate.md`; one review of the built diff, not one before code (owner, 2026-12-10).** Write `specs/022-circuit-breaker/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) `TervinArbiter::decide` consulting `cb check` before `evaluate_with`, only when a session file is reachable from the Thread's cwd, with exit 2 an `ArbiterDecision::Deny` returned before Rules evaluate (no `RequireApproval`, no hold, no banner) and every other outcome (another exit, the 2 s bound, `cb` unresolvable while a session file exists) a deny that names the cause; (b) the bound against `HOLD_BUDGET` (3.5 s) and `HELD_HOOK_TIMEOUT_SECS`, and whether the consult's time comes out of `wait`; (c) the spawn's cwd being the Thread's cwd and `CLAUDE_PROJECT_DIR` removed from its environment, so the worktree's session is the one found; (d) the audit `decided denied` row with actor and authority `circuit-breaker` and the Ledger refusal through `record_refusal(.., Gate::EnforcedDeny)`, and `permission.denied` keeping `DecisionAuthority::Tervin`; (e) cb's argv derived from the arbiter's `ActionKind`, so no host name reaches cb unmapped; (f) FR-007: an agent `FileWrite` under cb's state directory is at least `RequireApproval` in `crates/rules-engine/src/policy.rs`, as a built-in that a user rule cannot lift; (g) `circuit_breaker_status`, `circuit_breaker_check_stop` and `circuit_breaker_verb` as new commands, and `AgentsDiscovery.cb`; (h) the verbs' Ledger row (`Actor::Human`, `Gate::Ungated`, the exact command line as intent, the observed exit) as a new `append_run` call site, and `ledger.rs`'s module doc rewritten to list every moment; (i) that no `ctl` verb or MCP tool reaches the verbs; (j) that no outbound network call is added. Record findings and resolutions in the same file. Written now against the spec's quotes; revised after T004.
- [x] T004 **Done 2026-12-22: spec.md, Corrections, against `97f63ab` and the checkout at `2b5ccc3`.** Read circuit-breaker as it is: record its version and commit in `plan.md`; check against the source and a real run every contract the spec quotes (`cb check --tool --command --path` and exits 0 and 2; `cb check-stop [--message]` and exits 0, 3, 2 with their first lines; `cb status --json` and `treeNow`, `state`, `since`, `verification.diffHash`, `hypotheses`, `experiments`, `log`, gates' `result` and `evidence`; the state file's path and version; the refusal of a foreign version with exit 1; `acknowledge`, `interrupt`, `end` and their arguments; that `cb check` does no git work; the evals figure in `evals/README.md`). Correct `spec.md` where it moved.
- [x] T005 **Done 2026-12-22: passes on both; a changed tree is what makes `check-stop` exit 2 (correction 5).** Failing test `the_cb_contract_tervin_depends_on_still_holds` in `crates/tervin-app/tests/circuit_breaker_contract.rs` (SC-005): `check` exits 2 after `init`; `check-stop` exits 2 with no verification; a session whose only outstanding gate is `unknown` with evidence exits 3 without `--message` and 0 with `unverified, and the report says so` when the message says "not verified". Passes against the version T004 recorded; a cb release that moves the contract fails here first.

**Checkpoint**: the contract is read and pinned by a test; nothing in Tervin calls `cb`.

---

## Phase 3: User Story 2 - Tool names reach cb as Bash or Edit (Priority: P1)

Before US1 because US1's consult is built from this argv.

- [x] T006 **Done 2026-12-22: with ACP's words, `Monitor` and `PowerShell` beside the spec's names.** [REVIEW] [US2] Failing unit test `host_tool_names_reach_cb_as_bash_or_edit` in a new `crates/tervin-app/src/circuit_breaker.rs` (after T003, T004): a table over `Bash`, `execute`, `shell`, `Edit`, `Write`, `MultiEdit`, `NotebookEdit`, `mcp__github__create_issue`, `WebFetch`, asserting the argv handed to the spawn (`Command` gives `--tool Bash --command <action>`, `FileWrite` gives `--tool Edit --path <path>`, the rest `--tool <name>` as given), and `no_shell_or_file_write_name_reaches_cb_unmapped` over every name the arbiter's `ActionKind` match lists.
- [x] T007 **Done 2026-12-22: as `check_args`, with the runtime id so an ACP agent's `edit` is told from a tool's.** [REVIEW] [US2] Implement `cb_argv(kind: ActionKind, tool_name, action, input) -> Vec<String>` in `crates/tervin-app/src/circuit_breaker.rs`, taking the `ActionKind` the arbiter already picked rather than a second name table. `pub mod circuit_breaker` in `crates/tervin-app/src/lib.rs`; named in `docs/ARCHITECTURE.md` in the same commit (bound by `ui/src/lib/docs.cratemap.test.ts`). T006 passes.
- [ ] T008 [US2] [BLOCKED: Codex app-server file changes. Spec 027 is built, and its `declined_unread` still declines every one before the arbiter is asked. The `cb` mapping of `apply_patch` is done, T006] `apply_patch` in the arbiter's `FileWrite` arm. Today `declined_unread` in `crates/agent-runtime/src/codex/app_server.rs` declines every `item/fileChange/requestApproval` before the arbiter is asked, so no file change reaches Rules or cb; the arm is added, with its row in T006's table, in the change that routes file changes through the arbiter.
- [ ] T009 [US2] [PAUSED: Muse, by the owner. A `fileAccess` write already reaches `cb` as `Edit` through its `ActionKind`] Muse's `fileAccess` mapped by its `access` (a write is `FileWrite`, a read is `--tool Read`) and an argv-array `command` joined into one line before `SHELL_TOOLS` reads it. No Muse adapter exists.

---

## Phase 4: User Story 1 - One arbiter, two vetoes (Priority: P1) MVP

- [x] T010 **Done 2026-12-22: the version test names the file rather than exit 1, which one of the two versions has. Adds `an_agent_that_leaves_the_project_is_still_held_to_its_session`; the `CLAUDE_PROJECT_DIR` test is in `circuit_breaker_contract.rs`.** [REVIEW] [US1] Failing tests in `crates/tervin-app/src/state.rs`'s test module (after T003, T007): `an_edit_in_observe_is_denied_by_circuit_breaker_before_any_sheet_opens` (deny reason begins `circuit-breaker:`, `rules.pending` empty, the audit `decided` row's actor `circuit-breaker`, one `Refused` Ledger row with `enforced_deny`); `a_command_in_observe_is_denied_and_rules_are_never_consulted`; `a_command_in_patch_is_left_to_rules_and_opens_the_sheet_as_today` (`rm -rf ui-dist` held as High); `a_foreign_state_version_denies_naming_the_exit_and_the_file`; `no_session_file_spawns_nothing_and_changes_nothing`; `a_session_file_with_cb_unresolvable_denies_and_says_cb_was_not_found`; `cb_is_found_in_the_threads_cwd_and_never_through_claude_project_dir` (the variable set to another repository with its own session).
- [x] T011 **Done 2026-12-22: in the same module.** [REVIEW] [US1] Failing test `a_cb_that_does_not_answer_within_the_bound_denies_and_says_so` in the same module: a script on a temporary `PATH` named `cb` that sleeps past the bound stands in for the tool. Said in the test's header: this checks Tervin's bound, not cb, which is the one place a stand-in is the thing under test's input rather than the thing itself. Not blocked on the tool: it names no cb flag or field.
- [x] T012 **Done 2026-12-22: as `Breaker` and `consult`; a refusal `cb` did not make is Tervin's in the audit (correction 7).** [REVIEW] [US1] Implement in `crates/tervin-app/src/circuit_breaker.rs`: `CB_CHECK_BOUND = 2 s` with its reason (inside `HOLD_BUDGET`, with Rules and the Ledger write still to come, as T003 settles); `consult(cwd, argv) -> CbAnswer { Permit, Refuse(String), Fail(String) }` spawning `spawn_name("cb")` with cwd set and `CLAUDE_PROJECT_DIR` removed; the session-file lookup T004 confirmed. In `TervinArbiter::decide` in `crates/tervin-app/src/state.rs`, consult before `evaluate_with`; on `Refuse` or `Fail` write the `requested` and `decided denied` audit rows with actor and authority `circuit-breaker`, call `record_refusal(.., Gate::EnforcedDeny)` and return `ArbiterDecision::Deny`. T010 and T011 pass.
- [x] T013 **Done 2026-12-22: both documents.** [US1] Update `docs/AGENTS.md` and `docs/ARCHITECTURE.md` in T012's commit: the composition rule (deny wins on both sides, neither allows; a host's own refusal stays the host's) and that `cb` is a process Tervin asks, never a gate Tervin claims beyond the hosts that ask it.

---

## Phase 5: FR-007 - The session cannot be rewritten by the agent it governs

- [x] T014 **Done 2026-12-22: as `an_agent_write_to_circuit_breakers_session_waits_for_a_person_whatever_a_rule_allows` and `a_write_beside_circuit_breakers_session_is_decided_as_before`.** [REVIEW] Failing tests in `crates/rules-engine/src/policy.rs` (after T003, T004 for the directory's path): `an_agent_write_under_the_circuit_breaker_state_directory_requires_approval`, `a_user_allow_rule_does_not_lift_it`, `a_write_elsewhere_is_classified_as_before`.
- [x] T015 **Done 2026-12-22: in `RulesEngine::decide`.** [REVIEW] Implement the built-in in `RulesEngine::evaluate_with` for `ActionKind::FileWrite` whose path is under the directory T004 confirmed, and say so in `docs/ARCHITECTURE.md`'s rules section. T014 passes.

---

## Phase 6: User Story 4 - Claude Threads with the plugin installed (Priority: P3)

- [X] T016 [US4] Live test `a_claude_thread_in_observe_cannot_edit_and_the_ledger_says_circuit_breaker_once` in `crates/tervin-app/src/state.rs` (beside the stand-in tests, whose arbiter it uses), gated on `TERVIN_LIVE_CLAUDE=1`: a real Thread in a temporary repository after `cb init`, asked to edit a file; the file is unchanged; exactly one `Refused` row, actor `circuit-breaker`. Seen on 2026-12-31 with Claude Code and Haiku.
- [x] T017 [US4] **Built 2026-12-22.** `ingest_hook_response` reads a `PreToolUse` hook that exits 0 with `permissionDecision: "deny"` on stdout as `PermissionDenied`, `ProviderNative`. Test `a_hook_that_denies_in_its_json_is_a_provider_native_denial_too`. The stream shape is the recorded fixtures'; no live run was made.

---

## Phase 7: User Story 3 - The phase, the record and the staleness, visible (Priority: P2)

- [x] T018 [REVIEW] [US3] **Built 2026-12-22** in `crates/tervin-app/tests/circuit_breaker_contract.rs`: `a_session_is_read_as_cb_prints_it_and_no_session_starts_nothing` and `check_stop_is_the_exit_and_the_words_and_takes_the_last_message_where_there_is_one`.
- [x] T019 [REVIEW] [US3] **Built 2026-12-22** as `circuit_breaker_session(project, root, message)`, one read for status, `check-stop` and the Block join, and `circuit_breaker_phases()` for the Agents clause. Review reads when it opens, whenever it reads its diff again and after a verb; the phases are asked every two seconds and start `cb` only when the file moved.
- [x] T020 [REVIEW] [US3] **Built 2026-12-22** in `crates/tervin-app/tests/circuit_breaker_contract.rs`: `a_press_on_end_runs_cb_end_in_the_checkout_and_leaves_one_row_that_is_the_persons`, `a_verb_outside_the_three_is_refused_before_anything_starts`.
- [x] T021 [REVIEW] [US3] **Built 2026-12-22**: `circuit_breaker_verb` and `circuit_breaker::tell`; the row is the thirteenth moment in `ledger.rs`.
- [x] T022 [US3] **Built 2026-12-22**: `useBreaker.ts`, `BreakerSection`, the Verdict line, and `review.circuitbreaker.dom.test.tsx`. The Block join is the host's, tested against real Blocks and a real `cb` as `a_record_is_the_agents_word_unless_a_block_with_its_command_and_exit_sits_in_its_phase`. The strings sit in the hook, as Reach's and Overlap's do.
- [x] T023 [US3] **Built 2026-12-22** on the Agents rows (`usePhases.ts`); tests in `useagents.test.ts`. The Thread inspector has no `Doing` row, so nothing was added there.
- [x] T024 [US3] **Built 2026-12-22** in `crates/tervin-app/tests/circuit_breaker_contract.rs`: `the_person_only_verbs_are_absent_from_ctl_and_the_mcp_server`. It passes as written, being a guard.
- [x] T025 **Built 2026-12-31 (tools-828)** with circuit-breaker's session id (its pull request 63): drawn where the id read while the Run's command ran is the id open now, by `useRunBreaker.ts` and `design/tervin/Runs.tsx`; `a_runs_session_log_is_drawn_only_while_the_session_seen_during_it_is_the_open_one` holds the join. A command that ends before `cb` answers and a Run with no Block draw nothing. [US3] [UI: after 048 phase 6] [was BLOCKED: a session had no id. `cb status` reads the open session only, and neither its log nor a Run names one, so a trace of a Run made under a closed session would draw another session's log. Review draws the open one. *Checked again on 2026-12-22* against circuit-breaker `97f63ab` and `2b5ccc3`: the state file has no session id in either, `since` is rewritten by every change of phase, and only the time could join a Run to a session. It waits on circuit-breaker writing an id into the session] cb's `log` entries as rows under a `circuit-breaker session` sub-heading in a Run's trace (History, Runs; `ui/src/surfaces/runs/RunTrace.tsx` as 048 T080 redraws it), each with cb's own event name and the sub `recorded by circuit-breaker`, never `observed` and never appended to the Ledger. Test `cb_log_rows_say_recorded_by_circuit_breaker_and_never_observed` in `ui/src/surfaces/runs/`.
- [x] T026 **Built 2026-12-22** on `feat-remainders-f-protected`, with no column: the refusal's Run is named after its audit row (`refused-<audit id>`), and `ledger_recent` reads the two together. The row draws circuit-breaker's own words, which name the state where it said one. `<Runtime> on <host>` is not drawn: the Who column has the runtime, and no Run records a host. [US3] [UI: after 048 phase 6] A cb deny's `Refused` row in History, Decisions reads `circuit-breaker in <STATE>: <reason>. <Runtime> on <host>`, the state from the audit detail T012 wrote. Test `a_cb_refusal_row_names_circuit_breaker_and_its_state` in `ui/src/surfaces/ledger/`. Depends on T012, which is blocked on the tool.

---

## Phase 8: Settings, the merge queue, and owner questions

- [x] T027 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] The phase as the first clause of the `Doing` text (D:1117, D:180, D:1280), or a row of its own drawn in Claude Design? Default: the clause (T023).
- [x] T028 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] The Review "Circuit breaker" panel is composed from `Rows` with no design behind it. Default: composed, and listed in 048's `seen.md`.
- [x] T029 [REVIEW] **Built 2026-12-22** as its own command, `circuit_breaker_found`, over the lookup the arbiter uses, so Settings cannot find a `cb` a refusal says is missing. Test `settings_names_the_cb_that_would_be_asked_or_says_why_there_is_none`.
- [x] T030 **Built 2026-12-22**: the `circuit-breaker (cb)` row under Discovered runtimes, with how to link it and the evals sentence. Tests in `settings.agentprofiles.dom.test.tsx`.
- [x] T031 **Built 2026-12-22** on `feat-remainders-f-protected`: asked of the approved tree before the rebase, `an_unsupported_session_stops_the_queue_and_nothing_is_merged`. The words moved from `useBreaker.ts` to `circuit_breaker.rs`, so Review and the queue draw one copy. The merge queue's `cb check-stop` row: the words from T022's note, and only `unsupported` sets the queue `stopped`.

---

## Phase 9: Gates

- [ ] T032 [the coordinating session: the whole-workspace gates] `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files; `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals, which tests returned early for a missing `cb`, and the consistency tests bound (`docs.cratemap.test.ts` for T007, `ipc.registered.test.ts` for T019, T021, T029).
- [x] T033 **Seen 2027-01-01 in the e2e build's own window, on a locked screen, with a real Claude Code 2.1.358 and `cb` 0.2.0: refused with no sheet, one Refused row (fixed that day), the phase on its Agents row, one gate observed in a Block, End as a Run. A real Codex edited the file: it asks only about what its sandbox blocks, as AGENTS.md says.** [PARTLY SEEN: the e2e build in its own window on a locked screen, 2026-12-26, scratch profile, screenshots read, a stand-in for Claude Code in a Thread's worktree and the real `cb` 0.2.0. Seen: after `cb init` an Edit is refused with no sheet, the file is unchanged, the agent hears circuit-breaker's reason; Review's panel with the phase, the hypothesis and Acknowledge, which `cb` recorded as a person's; End asked, confirmed, and `cb end` a row in the Ledger's data. That one refusal is two Refused rows in the Thread, Tervin's and the runtime's own. Seen later that day on an unlocked screen, the same stand-in: the phase on the running Thread's Agents row, "VERIFY since 20:01, circuit-breaker"; one gate "reported by the agent" and one "unknown"; End's row on screen in Decisions, "exit 0", "Not asked", whose command is cut off before `cb end` and is whole in Runs. NOT SEEN: one Refused row, as there are two; a gate observed in a Block, which cannot come from a Claude Thread, whose commands carry no exit code, and needs an agent in a pane. LEFT: that gate; a live Claude Thread.] Real window, after 048 phase 5: a Claude Thread in a worktree after `cb init`, asked to edit, is refused with no sheet and one Refused row; the phase clause on its Agents row; Review's panel with one gate observed in a Block and one reported; End clicked and its Ledger row. Write what was and was not seen.

---

## Dependencies and execution order

- T001 first. T002 before T004; T004 before every task blocked on the tool. T003 before every `[REVIEW]` task.
- US2: T006, T007 after T003 and T004. T008 after spec 027 routes file changes; T009 after spec 003.
- US1: T010 after T007; T011 after T003 only; T012 after T010 and T011; T013 with T012.
- FR-007: T014, T015 after T003 and T004.
- US4: T016 after T012; T017 after spec 029.
- US3: T018, T019 after T004; T020, T021 after T018; T022 after 048 phase 5; T023 after 048 phase 4; T024 any time before T021; T025, T026, T029, T030 after 048 phase 6.

## Parallel opportunities

- T001 beside T003. T011 and T024 need no tool and can run beside the review.
- T014 (rules-engine) beside T010 (tervin-app) once both are unblocked.
- T018 beside T010.

## Implementation strategy

1. Now: T001, T003, T011, T024. The review is on record, Tervin's bound is tested, and the verbs cannot gain a `ctl` or MCP caller.
2. When the owner answers T002: T004, T005, and correct the spec.
3. MVP: T006, T007, T010, T012. A Thread in an open session cannot act against its phase.
4. FR-007 (T014, T015), so the session cannot be rewritten by the agent it governs.
5. Status, check-stop and the verbs (T018 to T021) with Review after 048 phase 5; the rest with 048 phases 4 and 6.
6. Gates.
