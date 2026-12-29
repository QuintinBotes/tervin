# Tasks: The control socket gains acting verbs one at a time

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first.

**Gate**: T003 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the access
check and the audit origin, the `CtlStatus` and `ctl_set` reshape, each new verb's classification,
audit rows and emitted event, and any acting MCP tool.

**IPC rule**: a reshaped or new command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require.

**One verb per pull request** (FR-007): each verb's constant in `cli.rs`, usage line, man page entry,
`docs/EXTENSIBILITY.md` row and tests land in one commit.

**Status, 2026-12-17 (Part C)**: re-planned (`replan-part-c.md`), reviewed once
(`reviews/round6-replan-c.md`), revised and built on `feat-ctl-part-c`: the rule scoped to the
control socket and `launch-task`. `split-pane` was built on 2026-12-27 (#924).

**Status, 2026-12-17**: Part A was re-planned (`replan-part-a.md`), reviewed once
(`reviews/round4-replan.md`), revised and built on `feat-access-mode`. The note below is history.

**Status, 2026-11-19 (wave 6)**: the review gate ran three rounds. Only the research, the review
record, the read-screen decline, the MCP test that holds FR-010's line and a corrected verb count
landed; the access mode and the protocol step it needs are kept unmerged on the local branch
`wave-6-040-access-mode-held`. Every task below is ticked, BLOCKED or DEFERRED with its reason.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Research

- [x] T001 **Done, 2026-11-19**: `research.md` R1 to R3, observed with a throwaway program on this Mac; `LOCAL_PEERPID` read directly, and start times chosen over `LOCAL_PEERTOKEN`, then revised after review rounds 1 and 2 (no clock comparison; the child is re-read after its parent). Was: Record in `specs/040-gated-control-surface/research.md`, observed on this Mac with a throwaway binary and not taken from memory: (a) how the peer's process id of a connected `tokio::net::UnixStream` is read on macOS (`UnixStream::peer_cred()` and `UCred::pid()`, or `getsockopt(SOL_LOCAL, LOCAL_PEERPID)` through `libc`), and what it returns for a peer that has exited; (b) reading a process's parent id and start time through `proc_pidinfo(PROC_PIDTBSDINFO)` (`pbi_ppid`, `pbi_start_tvsec`), and what it returns for a process of the same user and for one of another user; (c) whether `LOCAL_PEERTOKEN` (an audit token) is available and closes the process id reuse window better than comparing start times. Choose one and write why.

## Phase 2: Foundational

- [x] T002 **Built on `feat-access-mode`, 2026-12-17, as `replan-part-a.md` says**: the fixtures are `ctl_line`, `wait_for_file`, `requested_rows` and `Workspace::narrow` in `external_control.rs`, with the real `tervin` binary run inside a real `/bin/sh` on a real PTY. Was: Fixtures, no behaviour: in `crates/tervin-app/tests/external_control.rs`, a helper that starts a real `terminal_core::PtySession` running `/bin/sh` and, inside it, a client process that speaks to the socket; and a helper that starts the same client outside any pane. Compiles with zero new tests.
- [x] T003 **Done, three rounds** (`review-gate.md`, `reviews/round1.md` to `round3.md`): Part B GO in round 1; Part A NO-GO in rounds 1, 2 and 3 (revised after the first two) and taken out at the cap; Part C NO-GO in rounds 1 and 2 and taken out. Both parts' open findings are in plan.md. Pre-existing defects found: none outside what the spec already names (T032). Was: Write `specs/040-gated-control-surface/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) the access check in `serve_connection` (`ctl.rs:531`) before any verb, `spawned` by default and `same-user` as today, read at connect and again per request; (b) `peer.rs`'s origin, its three values (descent checked with the pane id, same-user only, could not establish) and why `TERVIN_PANE` is not evidence; (c) the reuse window and T001's choice; (d) the origin written into the existing audit `actor` and `authority` text so no column changes; (e) `CtlStatus.mode` and `ctl_set`'s `mode` parameter; (f) `split-pane` classified as `ActionKind::ToolCall` with tool `split-pane`, not a new `ActionKind`, the containment rule `open_tab` passes, and the emitted `ctl://split-pane`; (g) `set-status` and `launch-task` as later sections, each re-reviewed before it starts; (h) the daemon's `PROTOCOL_VERSION` step to 6 carrying the pane child's pid. Record findings and resolutions in the same file.
- [x] T004 **Merged** (`b87aee2b`, #348), with its consumer, Part A, since 2026-12-17: `an_app_from_the_release_before_pane_child_pids_is_refused_not_half_understood` in `tests/daemon_server.rs`, `a_pty_sessions_child_pid_is_the_shell_it_started` in `tests/pty_roundtrip.rs`, and the frame round trip in `tests/daemon_protocol.rs`. History: Part B was **GO in round 1**, and its tests were built and watched failing (`an_app_from_the_release_before_pane_child_pids_is_refused_not_half_understood` failed at protocol 5), then passing: `a_pty_sessions_child_pid_is_the_shell_it_started`, the spawn and attach answers carrying the child, the frame round trip. Held, kept unmerged on the local branch `wave-6-040-access-mode-held`, because its only consumer is Part A, and a protocol step with no consumer costs every daemon user a restart. Unblocked with Part A. Was: [P] Failing tests in `crates/terminal-core/tests/daemon_server.rs` and `daemon_protocol.rs`: `an_app_from_the_release_before_pane_child_pids_is_refused_not_half_understood` (a `Hello` at 5 is refused naming both numbers), `a_spawn_reply_carrying_the_child_pid_round_trips_through_a_frame`; in `crates/terminal-core/src/pty.rs` tests: `a_pty_sessions_child_pid_is_the_shell_it_started` (the pid's parent chain read back with `ps -o ppid=` names the test process).
- [x] T005 **Merged** (`b87aee2b`, #348): `terminal_core::process`, `PtySession::child_process` (`pty.rs`), `PaneStatus::child` in the daemon's answers (`daemon/server.rs`), protocol 6 and later; the app-side reader, `Terminals::pane_children`, came with Part A (T007). T004's tests hold it. History: Built and GO, kept unmerged on the local branch `wave-6-040-access-mode-held` with T004, for T004's reason: `terminal_core::process`, `PtySession::child_process`, `TerminalRegistry::children`, `PaneStatus::child`, protocol 6, `Terminals::pane_children`. Was: Implement `PtySession::child_pid()` from the held `portable_pty::Child` (`pty.rs:769`); the daemon's spawn reply carries it; `PROTOCOL_VERSION` 6 with its paragraph in the constant's comment (`crates/terminal-core/src/daemon/protocol.rs:71`). The skew tests in `crates/tervin-app/tests/daemon_lifecycle.rs` and `daemon_failure_modes.rs` pass on the new number. T004 passes.
- [x] T006 **Built on `feat-access-mode`, 2026-12-17, as `replan-part-a.md` says**: thirteen unit tests in `peer.rs` (the three P1 re-checks watched failing against a walk without them) and one in `process.rs`. Was: [P] Failing unit tests in a new `crates/tervin-app/src/peer.rs`: `a_process_whose_parent_chain_reaches_a_recorded_pane_child_is_descent_checked`, `a_process_whose_chain_ends_at_launchd_is_not_a_pane_descendant`, `a_recorded_child_whose_start_time_differs_is_not_matched` (the reuse guard from T001), `an_unreadable_parent_is_could_not_establish_and_never_not_allowed`, `the_walk_stops_at_its_bound_and_says_could_not_establish`.
- [x] T007 **Built on `feat-access-mode`, 2026-12-17, as `replan-part-a.md` says**: `peer.rs` (`judge`, `peer_pid`, `token_pid`, `Origin`, `MAX_ANCESTRY`), `terminal_core::process::read_lineage` with `PROC_FLAG_TRACED`, `Terminals::pane_children` (the daemon asked on its own connection); named in `docs/ARCHITECTURE.md`. Was: Implement `peer.rs`: `Origin { DescentChecked { pane_id }, SameUserOnly, CouldNotEstablish { reason } }`, `peer_pid(&UnixStream)`, `origin(pid, panes)`, `MAX_ANCESTRY = 64` with its reason (a login shell, a multiplexer and a build tool rarely nest past a dozen; 64 bounds a malicious chain); the app keeps `pane_id -> (child_pid, start_time)` for in-process and daemon-held panes. Named in `docs/ARCHITECTURE.md` in the same commit (bound by `docs.cratemap.test.ts`). T006 passes.

**Checkpoint**: Tervin can say where a caller came from; nothing asks yet.

---

## Phase 3: User Story 1 - Only processes that began in a Tervin pane, unless widened (Priority: P1) MVP

- [x] T008 **Built on `feat-access-mode`, 2026-12-17, as `replan-part-a.md` says**: `external_control.rs`: refused from outside in the default mode and told where to change it, every verb refused, answered from a pane with the audit row naming it, same-user not traced, double fork refused, rows for a request naming no pane, `answer`'s row, an act whose `requested` row fails is not done; `agent_discovery.rs`: a narrowed mode ends a wide-admitted watch. Watched failing with the check disabled. A real-daemon test is not written. Was: [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/external_control.rs` (after T003): `a_caller_outside_every_pane_is_refused_in_the_default_mode`, `a_caller_started_in_a_pane_is_answered`, `a_caller_whose_origin_cannot_be_established_is_refused_and_told_why`, `the_audit_row_says_how_the_callers_origin_was_established`, `same_user_mode_answers_a_caller_outside_every_pane_as_today`, `a_caller_in_a_daemon_held_pane_is_answered` (real `tervin daemon`), `a_double_forked_child_reparented_to_launchd_is_refused`, `the_refusal_names_the_mode_and_where_to_change_it`, `the_switch_off_still_binds_no_socket` (SC-003), `each_of_the_nine_existing_verbs_is_refused_from_outside_in_the_default_mode`.
- [x] T009 **Built on `feat-access-mode`, 2026-12-17, as `replan-part-a.md` says**: `ctl::Mode`, `ctl::admit` in `serve_connection` before parse, the origin in every `requested` row through `CtlDeps::origin`, `audit_pair` checking both writes, `refused_unread`, the held path refusing an unrecorded hold, the module header. Was: [REVIEW] [US1] Implement the check in `ctl.rs`: `CtlDeps` gains `origin: Arc<dyn Fn(&UnixStream) -> Origin>` and `mode`; `serve_connection` reads the mode at connect and `handle` re-reads it per request; a refusal names one of FR-012's three causes; `audit` writes the origin. Update the module header's "What connecting proves" section. T008 passes.
- [x] T010 **Built on `feat-access-mode`, 2026-12-17, as `replan-part-a.md` says**: `CtlStatus.mode`, written through the existing `settings_set`, so no command is added. Was: [REVIEW] [US1] `CtlStatus.mode` (`ctl.rs:442`) and a `mode` parameter on `ctl_set` (`commands.rs:7507`), stored as `ctl.mode` in `kv`; `ui/src/lib/api.ts` (`ctlStatus`, `ctlSet`). Commits with T012.
- [x] T011 **Built on `feat-access-mode`, 2026-12-17, as `replan-part-a.md` says**: four DOM tests in `settings.bridge.dom.test.tsx`, watched failing. Was: [US1] [UI: after 048 phase 6] Failing tests in `ui/src/surfaces/settings/settings.bridge.dom.test.tsx`: `the_mode_defaults_to_processes_started_in_a_tervin_pane`, `the_wider_mode_says_it_includes_every_program_you_run`, `the_mode_says_it_is_a_narrowing_and_not_a_boundary`.
- [x] T012 **Built on `feat-access-mode`, 2026-12-17, as `replan-part-a.md` says**: the `ChoiceRow` under External control in Bridge, its two sentences in `strings.ts`, and the hint updated. Was: [US1] [UI: after 048 phase 6] The mode select under external control in Settings, Advanced (048 T091), strings in `ui/src/lib/strings.ts`. T011 passes.
- [x] T013 **Built on `feat-access-mode`, 2026-12-17, as `replan-part-a.md` says**: `access_mode` and `acting_verbs` (from `cli::CTL_READING`) in `disclosure`; `disclosure_names_the_access_mode_and_every_acting_verb_this_build_has`. Was: [US1] `disclosure` reports the mode and the acting verbs read from `cli::CTL` (FR-009). Test in `external_control.rs`: `disclosure_names_the_access_mode_and_every_acting_verb_this_build_has`.

---

## Phase 4: User Story 2 - Split a pane from outside (Priority: P1)

- [x] T014 **Built 2026-12-27 as #924**, unblocked by the owner that day and narrower than below: beside the caller's own pane only, no `--pane`, at most four for one caller (`specs/layout-keys-986/plan.md`). Was: [NOT BUILT: owner, 051 Q7; still waiting on Q-C1, 2026-12-22] Part C was re-planned (`replan-part-c.md`, review `reviews/round6-replan-c.md`) and its mechanism built on `feat-ctl-part-c`; `split-pane` itself is designed there and not built, because the owner decided twice that splitting panes from scripts is not built (051 Q7; OWNER-BATCH). Owner question Q-C1. Was: [REVIEW] [US2] Failing tests in `external_control.rs` (after T003): `a_split_denied_by_a_rule_opens_no_pane_and_the_caller_is_told_why`, `a_split_is_audited_before_it_is_decided`, `a_split_outside_the_project_is_refused_by_the_containment_rule`, `a_split_of_a_pane_that_no_longer_exists_is_refused_with_its_id`, `an_allowed_split_reply_claims_only_that_the_window_was_asked`; in `man_and_completions.rs` a probe arm for `split-pane` in the `cli::CTL.verbs` loop.
- [x] T015 **Built 2026-12-27 as #924**, unblocked by the owner that day and narrower than below: beside the caller's own pane only, no `--pane`, at most four for one caller (`specs/layout-keys-986/plan.md`). Was: [NOT BUILT: owner, 051 Q7] As T014. Was: [REVIEW] [US2] Implement `VERB_SPLIT_PANE` and its `CTL` row in `cli.rs`; `Request::SplitPane { pane_id, direction, cwd, tool }`; classification as `ActionKind::ToolCall` with tool `split-pane`; `SPLIT_PANE_EVENT = "ctl://split-pane"` emitted only on allow; the man page entry; a `docs/EXTENSIBILITY.md` row stating the promise. T014 passes.
- [x] T016 **Built 2026-12-27 as #924**, unblocked by the owner that day and narrower than below: beside the caller's own pane only, no `--pane`, at most four for one caller (`specs/layout-keys-986/plan.md`). Was: [NOT BUILT: owner, 051 Q7] As T014. Was: [US2] Failing test `a_split_request_adds_a_leaf_beside_the_named_pane` in `ui/src/app.ctl.dom.test.tsx`; the listener in `ui/src/App.tsx` beside the `ctl://open-tab` one, splitting through the pane tree's own split function. T016 needs no 048 phase: the pane tree is not redrawn by 048.

---

## Phase 5: User Story 3 - Each further verb with its own argument (Priority: P2)

- [x] T017 **Built** 2026-12-17 after Part A, one verb in one commit (FR-007): `a_denied_set_status_does_not_happen_and_says_why` and `an_allowed_set_status_is_handed_to_the_window_cleaned_capped_and_attributed` (cleaning, the cap and the actor in one test). A status changes no Thread because it reaches only the window's pane store. Was: [REVIEW] [US3] `set-status`, failing tests in `external_control.rs` (after T003 re-reads this section): `a_denied_set_status_does_not_happen_and_says_why`, `an_allowed_set_status_is_attributed_to_the_external_actor`, `a_status_is_stripped_of_control_and_bidi_characters_and_capped`, `a_status_changes_no_thread_state`.
- [x] T018 **Built**: `VERB_SET_STATUS`, `Request::SetStatus`, `WindowAct::SetStatus` on the existing `ctl://window` event rather than a new `ctl://pane-status` (one door for every window act), cleaned with `clean`, cut at `MOST_STATUS_CHARS` (80); man page from the verb table; `docs/EXTENSIBILITY.md`, `docs/AGENTS.md` (thirty verbs) and `docs/AGENT-GUIDE.md`. Was: [REVIEW] [US3] Implement `VERB_SET_STATUS`, `Request::SetStatus`, `ctl://pane-status` carrying `{ pane_id, actor, text }`, cleaning as `macos::notify::program` does (`crates/tervin-app/src/macos.rs:1878`), cap 80 characters with the reason; man page; `docs/EXTENSIBILITY.md` row. T017 passes.
- [x] T019 **Built**: `an_external_status_is_drawn_with_the_actors_name_as_reported` in `ui/src/app.ctlwindow.dom.test.tsx` beside the other window acts; drawn in the header's program-status slot as "reported by <actor>: <text>", the name first so a narrow pane cuts the claim and not who made it, beside the program's own status, and raising no notice. Was: [US3] [UI: after 048 phase 3] Failing test `an_external_status_is_drawn_with_the_actors_name_as_reported` in `ui/src/app.panehead.dom.test.tsx`; draw it in `PaneHead` as 048 T041 redraws it, worded as spec 039's program status is ("reported by"), never as Tervin's.
- [x] T020 **Built on `feat-ctl-part-c`, 2026-12-17, as `replan-part-c.md` says**: `a_launch_task_without_a_rule_starts_nothing_and_holds_nothing`, `a_command_rule_spelled_like_the_request_does_not_launch`, `a_denied_launch_task_starts_nothing_and_says_why`, `an_allowed_launch_task_launches_through_the_launcher_as_the_external_actor`, `a_launch_task_naming_a_malformed_id_is_refused_and_recorded`, `an_allowed_launch_that_failed_says_whether_an_agent_may_be_running` in `external_control.rs` (a recording launcher, no agent); `the_run_names_the_external_actor_as_who_launched_it` in `task_launch.rs`. A held launch is not refused with the old sentence: it is never held (`preview_subject`). Was: [REVIEW] [US3] `launch-task`, failing tests in `external_control.rs` with a real board file and repository (after T003 re-reads this section and T029 is answered or its default stands): `a_denied_launch_task_starts_nothing_and_says_why`, `an_allowed_launch_task_composes_the_launch_task_launch_composes`, `the_run_names_the_external_actor_as_who_launched_it`, `a_launch_task_held_for_approval_is_refused_with_the_existing_sentence`.
- [x] T021 **Built**: `VERB_LAUNCH_TASK`, `Request::LaunchTask`, `acting::launch_task` decided by `RulesEngine::preview_subject` as `ControlEffect::Starts` (High) and launched only on an allow naming a `match: control` rule; `work::prepare_launch` + `work::launch_prepared`, the one path `task_launch` takes too, with the Run's actor `Actor::External` and gate `EnforcedAllow`; man page from the verb table; `docs/EXTENSIBILITY.md`, `docs/AGENTS.md` (thirty-one verbs), `docs/AGENT-GUIDE.md`. Was: [REVIEW] [US3] Implement `VERB_LAUNCH_TASK` calling the same function `task_launch` (`work.rs:4087`) calls, with the Run's actor `Actor::External { tool }`; no second launch path; man page; `docs/EXTENSIBILITY.md` row. T020 passes.
- [x] T022 **Done by spec 030** (T032 to T038: `list-approvals`, and an `answer` that can only refuse); nothing further here, since the access mode that would stand in front of both is deferred with Part A. Was: [US3] [BLOCKED: spec 030 T032 to T038] `list-approvals` and `answer` exactly as spec 030 US3 builds them; nothing here until those land.
- [x] T023 **Declined and recorded**, on T028's default: `docs/EXTENSIBILITY.md`, "Verbs declined", says why; no code. T028 stays with the owner, who can reverse it. Was: [US3] [BLOCKED: owner] `read-screen`, per T028. If declined, a `docs/EXTENSIBILITY.md` row records it as declined and why, and no code is written.

---

## Phase 6: User Story 4 - An MCP tool only for a verb that argued for it (Priority: P3)

- [x] T024 **Built**: `tools_list_names_no_acting_tool_that_extensibility_md_does_not_record` in `mcp_server.rs`, reading the record line added to `docs/EXTENSIBILITY.md` ("Acting MCP tools recorded here: none."). It passes today and holds the line. Was: [US4] Failing test in `crates/tervin-app/src/mcp_server.rs` tests: `tools_list_names_no_acting_tool_that_extensibility_md_does_not_record` (reads `docs/EXTENSIBILITY.md` and `tools()`); passes today with no acting tool and holds the line.
- [x] T025 **Decided 2026-12-10 by the owner: no.** [was BLOCKED: owner] T030's default is no acting MCP tools, and none is built. Was: [REVIEW] [US4] [BLOCKED: owner] After T030: `an_acting_tool_call_is_evaluated_by_the_same_function_as_its_ctl_verb`, `acting_tools_are_absent_while_their_switch_is_off`; then an acting-tools switch, default off, separate from `ctl.enabled` and from `tervin mcp`'s own switch, and each acting tool calling its verb's function under `ActionContext::external` with the client's self-reported name.

---

## Phase 7: Documents

- [x] T026 **Built on `feat-access-mode`, 2026-12-17, as `replan-part-a.md` says**: `SECURITY.md`, "Who the socket answers", and `docs/AGENTS.md`'s paragraph. Was: [P] `SECURITY.md`, "Driving Tervin from outside it": the access mode, the three origins, that `spawned` is a narrowing and not a boundary against a program already running as the user (it can reach a pane through `send-text`), and the reuse guard. `docs/AGENTS.md` the same in one paragraph.
- [x] T027 **Done** for this branch: `docs/EXTENSIBILITY.md`'s verb count corrected (it said four; there are eleven). No verb row is added, because no verb is. Was: [P] `docs/EXTENSIBILITY.md`: the verb count and the acting list updated with each verb's row as it lands (T015, T018, T021).

---

## Phase 8: Owner questions

- [x] T028 **Built on `feat-read-screen` (#141): `tervin ctl read-screen --pane <id>` serves the screen the person attached from the pane's menu, one read within five minutes, never the scrollback; rated `ControlEffect::Reads` (Low), audited, deniable by a rule, refused at a pane reading a password; `Wider::Screen` is `per attach`.** **Decided 2026-12-10 by the owner: allowed, only when the person attaches that pane, once each time.** [was BLOCKED: owner] `read-screen`: declined, or allowed through a per-request attach at the window? Default: declined and recorded.
- [x] T029 **Decided 2026-12-10 by the owner: only under a rule the person wrote.** [was BLOCKED: owner] May an agent in a Tervin pane ask `launch-task`? Default: only under a rule the person wrote; default policy holds it, and the socket refuses a hold.
- [x] T030 **Decided 2026-12-10 by the owner: no.** [was BLOCKED: owner] Are acting MCP tools wanted before spec 041 needs them? Default: no.
- [x] T031 **Built on `feat-access-mode`, 2026-12-17**: the sender is read from the Apple event's audit token and walked as a socket caller is, `proc_pidpath_audittoken` checking it before and after the walk. **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Does the access mode govern the AppleScript `new tab` and `run workflow`? Default: yes, by the sender's process id from the Apple event, walked the same way.
- [x] T032 **Built on `feat-agent-blocks` (#552): `read-block` serves `disclosure::block_row`, with output, its spill file and the parsed paths, URLs and diagnostics withheld and `output.withheld` naming `command_output`.** **Decided 2026-12-10 by the owner: withhold it.** [was BLOCKED: owner] `read-block` serves `Block.output.inline`, the head of command output, which the module and `SECURITY.md` say the socket never serves. Keep, or withhold and name it in `disclosure`? Default: withhold `output.inline` and `spill_path`, serve `total_bytes` and `truncated`, and add the field to `disclosure`'s withheld list; the change goes through T003's review as a change to what the socket serves.
- [x] T033 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] How does a spec 041 sidecar, the app's child and not a pane's, pass `spawned`? Default: a live sidecar nonce is a fourth origin, "started by Tervin as sidecar <name>", admitted under `spawned`; built in spec 041 T012.

---

## Phase 9: Gates

- [x] T034 **Run 2026-11-19 on what landed**: `cargo +1.97.1 fmt -p tervin-app -- --check` clean, `cargo clippy -p tervin-app --all-targets -- -D warnings` clean, and the NUL-byte sweep over the changed files clean. Workspace-wide clippy is the coordinating session's (see T035). Was: T034 `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files.
- [ ] T035 [DEFERRED: coordinating session] The wave's worktree sessions do not run the workspace suites, which time out under the shared load; the coordinating session runs them one at a time. Run here: `cargo test -p tervin-app --lib` (425 passed), `--test capability_surface` (16 passed), and `docs.cratemap`, `ipc.registered`, `exports.reachable` and `docs.references` (521 passed), and `vitest ui/src/*.test.ts ui/src/lib ui/src/design` (116 files, 2151 passed), with `pnpm lint` and `pnpm typecheck` clean. Was: T035 `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`docs.cratemap.test.ts` for T007, `ipc.registered.test.ts` for T010, `man_and_completions.rs` for each verb).
- [ ] T036 [PARTLY SEEN: the e2e build in its own window on a locked screen, 2026-12-22, scratch profile, screenshots read. Seen: in the default mode `tervin ctl list-panes` answers from a Tervin pane, and a shell outside Tervin is refused naming the setting; the audit row says the caller's process descends from the pane's, which is the wording now for "descent checked". Seen 2026-12-26 on an unlocked screen under `tervin daemon start`: the pane answers and a process outside is refused naming "Any program running as you" in Settings, Bridge; the audit row was not read there. LEFT: the refusal typed in Terminal.app itself; that audit row; `split-pane`, which is not built (T014).] The access mode is built (T008 to T013), so its half can be looked at now; `split-pane` is not (T014), so that half has nothing to show. Was: T036 Real window: with external control on and the default mode, `tervin ctl list-panes` from a Tervin pane answers and from Terminal.app is refused naming the setting; `tervin ctl split-pane` from a pane splits it; the audit row says "descent checked". Then the same under `tervin daemon start`. Write what was and was not seen.

---

## Dependencies and execution order

- T001 before T006 and T007. T003 before every `[REVIEW]` task. T004, T005 before T008 (daemon-held panes).
- US1: T008, T009 after T007; T010 after T009; T011, T012 after 048 phase 6; T013 after T009.
- US2: T014, T015 after T009 (the check stands in front of every verb); T016 after T015.
- US3: one verb at a time, each its own pull request; T019 after 048 phase 3.
- US4: after T030.

## Parallel opportunities

- T004 (terminal-core) beside T006 (tervin-app). T026 beside T027. T011 beside T014.

## Implementation strategy

1. Research (T001), then the protocol step and the origin (T004 to T007).
2. Review (T003), then the access mode (T008 to T013): the owner's rule for all nine verbs.
3. `split-pane` (T014 to T016), the first acting verb that runs nothing.
4. `set-status`, then `launch-task`, each its own pull request after its review section.
5. Gates.
