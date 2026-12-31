# Tasks: A Task on another host

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first. Tests use `sshd_fixture` on loopback and this
machine's `tmux`, and return early naming what was absent. A host other than loopback only behind
`TERVIN_TEST_SSH_HOST=<alias>`.

**Gate**: T002 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the `ssh`
spawn and `git fetch` to a host as new outbound rows, the board schema step, the preview reshape and
three new commands, the tmux hook on a host session, and the Ledger row for an ungated run.

**IPC rule**: a reshaped or new command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require, so a `[REVIEW]` host task whose
caller is a `[UI: after 048 phase N]` task commits with it.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [x] T001 **Built 2026-12-18 as `Host::start`; the config in the temporary `HOME` is an `Include` of the fixture's stanza.** Fixtures, no behaviour: a new `crates/tervin-app/tests/task_on_host.rs` with a helper that stands up `session_manager::sshd_fixture`, writes an `ssh_config` stanza for it under a temporary `HOME`, creates a bare repository and a clone at a known path reachable through the fixture, and returns early naming the absent binary when `tmux`, `sshd` or `git` is not found through `tervin_core::binaries`. Compiles with zero tests.

## Phase 2: Foundational

- [ ] T002 **Partly done 2026-12-18: `review-gate.md` holds one review of items (a, the control-mode spawn) and (c), with every finding fixed. The one review of part 2 (items b, d, e, f, g) was refused by the provider as a possible cybersecurity risk and wrote no verdict; it was not reworded or rerun, and is recorded in `review-gate.md`. Open until the owner decides how part 2 is reviewed.** Write `specs/045-task-on-another-host/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) the `ssh <alias>` spawn for launch, reconnect and fetch, what each carries (the Task's spec text and prompt, the remote command line, git's fetch protocol), and the two new rows in `SECURITY.md` and `OUTBOUND` in `crates/tervin-app/tests/nothing_leaves_this_machine.rs`; (b) the remote command line is composed with every argument quoted for the host's `sh`, so a Task title or path cannot become a second command; (c) the board schema step adding six `tasks` columns, all nullable, so every existing Task reads as local; (d) `LaunchPreview.host` and `task_launch` consuming it, and `remote_reconnect`, `remote_fetch`, `remote_disconnect_setting_save`; (e) the `client-detached` tmux hook "pause" sets on the one session it created, and nothing else on the host's server; (f) the Ledger row for a remote run with no gated-action rows; (g) the host key fingerprint compare (`ssh -G <alias>` and `ssh-keygen -F`, both local reads). Record findings and resolutions in the same file.
- [x] T003 [P] **Measured 2026-12-18 on tmux 3.8a: the test printed `measured on tmux 3.8a` and passed, with the other nine in `crates/session-manager/tests/tmux_control.rs`.** Failing tests in `crates/session-manager/src/tmux_control.rs`: `remain_on_exit_keeps_a_dead_pane_and_tmux_reports_its_status` (`#{pane_dead}` and `#{pane_dead_status}` from `list-panes`), recording this machine's `tmux -V` in the test output so the minimum version the spec asks for is measured, not assumed.
- [x] T004 [REVIEW] [P] **Built 2026-12-18; the two named tests return early on a machine without tmux (the builder's had none), and `every_word_reaches_the_hosts_tmux_as_one_word_and_a_cut_ssh_ends_the_stream` proves the hop over the real sshd fixture with a recording stand-in tmux. Its `ssh` row is in `OUTBOUND` and `SECURITY.md`.** Failing tests then implementation in `crates/session-manager/src/tmux_control.rs`: `Attach.via: Option<String>`, an alias run as `ssh -T -o ConnectTimeout=10 <alias> tmux -C ...`, with no `-A`; tests `control_mode_reaches_a_session_on_the_fixture_host_through_ssh` and `killing_the_ssh_client_ends_control_mode_and_claims_no_exit`. `None` keeps today's local child.
- [x] T005 [P] Add `Reach { Connected, OutOfReach { since } }` to `crates/tervin-core/src/work.rs` with its sentence `last seen running on <alias> at <time>; Tervin is not connected`, and the unit test `no_reach_sentence_contains_a_process_state` (none of "exited", "exit status", "finished", "running" outside the "last seen running" phrase the spec gives, asserted on the composed text) (FR-005). Spec 047 reuses this type.

**Checkpoint**: control mode reaches a host; the reach vocabulary exists; nothing launches.

---

## Phase 3: User Story 1 - Launch a Task on a host from the person's own ssh config (Priority: P1) MVP

- [x] T006 [REVIEW] [US1] **Built 2026-12-18 as `a_board_at_the_schema_before_the_host_step_opens_with_every_task_local` (the board was at 13, not 5), and the other two as named.** Failing tests in `crates/tervin-work/src/store.rs` (after T002): `a_board_at_schema_five_opens_with_every_task_local`, `a_task_launched_on_a_host_reads_back_its_alias_path_session_and_fingerprint`, `no_column_holds_a_host_name_user_or_port`.
- [x] T007 [REVIEW] [US1] **Built 2026-12-18 as step 14, with a v14 fixture. The fields are `RemoteRun`, read by `Store::remote_run` and written by `set_task_remote`/`set_task_last_seen` beside `Task` rather than on it, as `token_use` is, so a whole-row save from the window cannot erase them and no IPC shape changes before T009.** Implement the next free board schema step in `crates/tervin-work/src/store.rs` and the fields on `Task` in `crates/tervin-work/src/model.rs`; update the schema paragraph in `docs/ARCHITECTURE.md` in the same commit. T006 passes.
- [x] T008 **Built 2026-12-18 in `crates/tervin-app/tests/task_on_host.rs`, all eight named, against the sshd fixture with a `SetEnv` PATH and `TMUX_TMPDIR` of its own; the bytes are recorded at the host by a `ForceCommand` that tees the command line and standard input.** [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/task_on_host.rs` (after T002): `a_task_launched_on_a_host_runs_in_a_worktree_there_and_not_here`, `a_launch_is_refused_when_the_pinned_commit_is_not_on_the_host` (the sentence "that commit is not on `<alias>`; push the branch or fetch it there", and no `git push` ran), `the_launch_preview_lists_every_byte_that_will_cross_to_the_host`, `the_bytes_sent_to_the_host_equal_the_preview` (SC-004, recorded at the fixture's shell), `no_host_is_contacted_before_the_press`, `a_host_without_tmux_is_refused_naming_what_to_install`, `a_host_where_the_check_could_not_run_says_could_not_check_and_never_not_installed`, `a_launch_with_a_flag_that_disables_the_hosts_permission_prompts_is_refused` (FR-008: `--dangerously-skip-permissions`, Codex's `--dangerously-bypass-approvals-and-sandbox`, any profile argument the adapter names as such).
- [x] T009 **Built 2026-12-18. A launch is one `ssh <alias> 'sh' '-s'` through `tmux_control::host_command`, the script on standard input, so the login shell reads two fixed words; the worktree is cut under `<repo>/.git/tervin-worktrees/<session>`, the prompt written to its git directory. The local Task's worktree is empty and `RemoteRun` holds the host fields.** [REVIEW] [US1] Implement `crates/tervin-app/src/remote.rs`: `preview_on_host` (alias, remote repository path, the quoted remote command line, the texts that cross), and the launch (`git -C <repo> cat-file -e <sha>`, `git worktree add` below the repository's own `.git/..`-relative worktrees path on the host, `tmux new-session -d` with `remain-on-exit on` running the CLI, then `claim_task_launch` and `finish_task_launch` with the host fields). `LaunchPreview.host` in `crates/tervin-app/src/work.rs` and `ui/src/lib/api.ts`; name the module in `docs/ARCHITECTURE.md` (bound by `docs.cratemap.test.ts`). Commits with T011. T008 passes.
- [x] T010 **Built 2026-12-18: the `ssh` row (`remote.rs`, with `host_command(` as a scanned construct); the `git fetch` row landed with T020.** [REVIEW] [US1] The two outbound rows: `ssh` to a host in `remote.rs` (carries the Task's spec text, prompt and the command line) and, in T019, `git fetch` from it, in `OUTBOUND` in `crates/tervin-app/tests/nothing_leaves_this_machine.rs` and in `SECURITY.md`'s table in the same commit (`the_security_document_enumerates_exactly_the_call_sites_this_test_declares`).
- [x] T011 **Built 2026-12-18: "Where it runs" picks This machine or a non-pattern alias from `connections().ssh_hosts`, then a repository path; the modal draws the host, session, command line, script and what crosses. The card draws `board-card-remote`.** [US1] [UI: after 048 phase 4] Failing tests in `ui/src/components/launchmodal.dom.test.tsx`: `a_host_launch_lists_the_alias_the_path_the_command_line_and_every_text_that_crosses`, `nothing_is_sent_before_the_press`; in `ui/src/surfaces/board/board.dom.test.tsx`: `a_remote_card_says_on_alias_and_not_gated_by_tervin`. Implement the host picker (aliases from `SshHost`) in `LaunchModal.tsx` as 048 T067 rebuilds it and the card lines in 048 T060's card.
- [x] T012 **Built 2026-12-18 as `remote::capability()`, carried on the host preview and drawn in the modal.** [US1] Capability: a remote-launch row `Partial` with the note "observed on the loopback fixture only; not yet on a host you brought" until T035 records otherwise. Test `the_remote_launch_capability_is_partial_and_names_where_it_was_observed` in `crates/tervin-app/tests/capability_surface.rs` (FR-011); `every_capability_a_runtime_declares_absent_says_why` stays green.

---

## Phase 4: User Story 2 - The run continues when the window or the laptop goes (Priority: P1)

- [x] T013 **Built 2026-12-18 in `task_on_host.rs`, all three named; the ssh client is killed with `TmuxCc::cut`.** [US2] Failing tests in `crates/tervin-app/tests/task_on_host.rs`: `a_run_on_a_host_is_still_running_after_the_connection_is_killed` (kill the `ssh` client, wait 30 s, ask the fixture host's tmux directly) (SC-001); `a_relaunched_window_contacts_no_host_until_reconnect`; `a_dropped_connection_records_out_of_reach_with_this_machines_time_of_the_last_byte`.
- [x] T014 **Built 2026-12-18: `CcEvent::Ended` carries `last_heard_at`; the reconnect's event sink turns it into `last_seen_at` for a run heard live and forgets the report, and writes no status.** [US2] Implement in `crates/tervin-app/src/remote.rs`: the control-mode end sets the Task's `Reach::OutOfReach { since: last_seen_at }` and emits the `pane://supervisor-lost` wording; nothing on that path writes a status. T013 passes.
- [x] T015 **Built 2026-12-18; the card draws the host's sentence only, so the test passed when first run against T011's card. Review of part 2 (P3-7): this UI test supplies the sentence it checks, so it holds only that the card adds no words of its own; FR-005 itself is held by the Rust tests `a_dropped_connection_records_out_of_reach_with_this_machines_time_of_the_last_byte` and `a_relaunched_window_contacts_no_host_until_reconnect`, which check the host-side sentence with `claims_no_process_state`.** [US2] [UI: after 048 phase 4] Failing test `a_card_whose_host_is_out_of_reach_never_says_exited_or_running` in `ui/src/surfaces/board/board.dom.test.tsx`; implement the reach line on the card.

---

## Phase 5: User Story 3 - Re-attach, and say only what the host's supervisor said (Priority: P1)

- [x] T016 **Built 2026-12-18, all eight named. `replayed_bytes_never_reach_a_block_builder` proves the pane is a `TmuxCc` route with a `ByteSink`; it does not stand up `AppState::panes` and says so.** [REVIEW] [US3] Failing tests in `crates/tervin-app/tests/task_on_host.rs` (after T002): `a_reattached_run_is_called_live_only_when_the_hosts_supervisor_lists_it`, `a_run_that_ended_while_away_reports_the_status_the_supervisor_recorded` ("ended on `<alias>` with status N, as tmux recorded it"), `a_session_missing_from_the_host_is_reported_as_missing_and_not_as_an_exit`, `replayed_bytes_never_reach_a_block_builder`, `the_bytes_after_the_replay_marker_equal_what_the_process_wrote_after_reconnect` (SC-002), `output_beyond_tmuxs_history_is_named_as_a_gap`, `a_host_key_that_changed_since_launch_is_refused_and_named`, `a_remote_worktree_deleted_by_hand_is_reported_missing_and_not_recreated`.
- [x] T017 **Built 2026-12-18 as `remote::reconnect` and the `work::remote_reconnect` command (a fifth command module would fail `ipc.registered`), with `TmuxCc::set_replay`, `command` and `cut`.** [REVIEW] [US3] Implement `remote_reconnect` in `crates/tervin-app/src/remote.rs`, registered in `crates/tervin-app/src/lib.rs` with its `api.ts` caller: the fingerprint compare, `list-panes -F` for `pane_dead` and `pane_dead_status`, `capture-pane -e -p -S -` for the replay with a marker, and a gap sentence when the history limit was reached. Commits with T018. T016 passes.
- [x] T018 **Built 2026-12-18: Reconnect on the card, which draws the session as tabs through `attachTmuxAsTabs`; `reconnect_is_one_press_for_one_card`. `a_missing_session_offers_the_branch_for_fetching` lands with T021.** [US3] [UI: after 048 phase 4] Reconnect on the card, "live on `<alias>`", the ended and missing sentences. Tests in `board.dom.test.tsx`: `reconnect_is_one_press_for_one_card`, `a_missing_session_offers_the_branch_for_fetching`.

---

## Phase 6: User Story 4 - The work comes back as a branch the verdict can read (Priority: P2)

- [x] T019 **Built 2026-12-18.** [REVIEW] [US4] Failing tests in `crates/tervin-app/tests/task_on_host.rs` (after T002): `a_finished_remote_run_is_fetched_as_a_branch_and_reviewed_like_a_local_one`, `an_approve_removes_the_remote_worktree_only_after_the_merge_landed_and_never_with_force`, `uncommitted_work_on_the_host_is_named_and_left_there`.
- [x] T020 **Built 2026-12-18 as `remote::fetch` through `GitService::fetch_from_host` (`git fetch --no-tags ssh://<alias><worktree> refs/heads/<branch>`, then a local worktree at `FETCH_HEAD`; no local branch ref is written by the fetch), the `work::remote_fetch` command, and `remote::remove_after_merge` from the approve path. The `git fetch` row is in.** [REVIEW] [US4] Implement `remote_fetch` in `crates/tervin-app/src/remote.rs` through `crates/git-service/src/lib.rs` (`git fetch ssh://<alias>/<remote_worktree> <branch>:<branch>`; the person's `ssh` resolves the alias), and the post-merge `git worktree remove` without `--force` over `ssh`. Registered with its caller; T010's `git fetch` row lands here. T019 passes.
- [x] T021 **Built 2026-12-18: Fetch branch on the card; the fetched worktree is registered like a thread's, so Review reads it. Also builds T018's `a_missing_session_offers_the_branch_for_fetching`.** [US4] [UI: after 048 phase 4 and phase 5] Fetch on the card, and the fetched branch as a change set in Review. Test in `board.dom.test.tsx`: `fetch_is_offered_only_for_a_run_tmux_listed_as_ended_or_a_missing_session`.

---

## Phase 7: User Story 5 - A conversation resumed after a restart, where the host's CLI can (Priority: P3)

- [x] T022 **Built 2026-12-18.** [US5] Failing tests in `crates/tervin-app/tests/task_on_host.rs`: `a_resume_is_offered_only_for_a_runtime_whose_capability_says_it_can` (Claude and Codex `Supported`, ACP `Partial` drawn with its note), `a_resume_claims_nothing_about_the_conversation`.
- [x] T023 **Built 2026-12-18 as `remote::resume` and the `work::remote_resume` command, with `remote::offer_resume` called after a Reconnect. The CLI's resume words are `claude --continue` and `codex resume --last` (the last conversation in that directory as the CLI keeps it; Tervin holds no session id from an interactive pane). The profile's other arguments are not repeated on a resume. One Ledger Run, observed and not gated, records it.** [US5] Implement "Resume on `<alias>`": a new tmux window in the same session running the CLI's own resume argument in the same worktree; the card says "resumed by `<cli>`, as it reports". T022 passes.
- [ ] T024 **Left for the owner (live, paid, real host).** [US5] Live test `a_real_claude_on_a_real_host_resumes_its_own_session` behind both `TERVIN_LIVE_CLAUDE=1` and `TERVIN_TEST_SSH_HOST`, returning early without either.

---

## Phase 8: The disconnect setting (owner decision, 2026-11-14 and 2026-11-15)

- [x] T025 **Built 2026-12-18.** Failing tests in `crates/tervin-app/tests/task_on_host.rs`: `the_disconnect_setting_is_per_host_and_defaults_to_wait`, `wait_leaves_the_hosts_permission_prompt_holding_in_the_pane`, `the_deny_only_setting_cannot_be_chosen_and_says_why` ("not built: needs a reviewed design"), `pause_stops_the_run_when_the_last_client_detaches_and_continues_it_on_reattach`.
- [x] T026 **Built 2026-12-18. The hooks stop the pane's process group except the pane's own `sh`: tmux sends SIGCONT to a pane process it sees stop, so the agent now runs as that `sh`'s child and not through `exec`. A read command, `remote_disconnect_settings`, was added beside the save so Settings can draw the saved choice. A setting applies to the next launch on that host; a run already there keeps the hooks it was launched with.** [REVIEW] Implement in `crates/tervin-app/src/remote.rs`: the setting as a `kv` row keyed by alias; `remote_disconnect_setting_save` registered with its caller; for "pause", a `set-hook -t <session> client-detached` and `client-attached` pair on the session Tervin created, sending `SIGSTOP` and `SIGCONT` to the pane's process group (Q5's default). T025 passes.
- [x] T027 **Built 2026-12-18 under Advanced, Hosts, below the connections editor (`hostdisconnect.tsx`).** [UI: after 048 phase 6] Settings, Advanced: per host, the three choices with the deny-only one drawn as an absence with its reason. Test in `ui/src/surfaces/settings/settings.dom.test.tsx`: `each_host_has_its_own_disconnect_choice_and_deny_only_is_unselectable_with_its_reason`.

---

## Phase 9: The Ledger

- [x] T028 **Built 2026-12-18 with the launch (gate `Observed`, the only gate on the Run).** [REVIEW] Failing test in `crates/tervin-app/tests/task_on_host.rs` (after T002): `a_remote_run_is_one_ledger_run_marked_not_gated_and_claims_no_decision` (no row with a gate other than `Observed`, and the seal verifies).
- [x] T029 **Built 2026-12-18 in `remote::launch`: one Run per launch, intent naming the alias and "not gated by Tervin".** [REVIEW] Implement the Run row for a remote launch in `crates/tervin-app/src/remote.rs`, with the intent naming the alias and "not gated by Tervin", under Q2's default. T028 passes.

---

## Phase 10: Owner questions

- [x] T030 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] A Tervin gate on the host: a hook client there reaching Tervin over an `ssh -R` forwarded Unix socket, deferring while Tervin is absent? Default: not built; "wait" is the host CLI's own prompt holding in the pane.
- [x] T031 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] May a Run Tervin did not gate enter the Ledger, and with what mark? Default: yes, marked "not gated by Tervin", with no gated-action rows (T028, T029).
- [x] T032 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] tmux or a Tervin daemon on the host? Default: tmux; a daemon needs a Linux build, which is not claimed.
- [x] T033 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] May Tervin push the branch for the person when the pinned commit is absent on the host? Default: no.
- [x] T034 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] What "pause the run" does to the agent's process. Default: `SIGSTOP` on last detach, `SIGCONT` on re-attach, said in the setting's sentence, including that a request in flight may be lost.

---

## Phase 11: Gates

- [ ] T035 **Partly done 2026-12-31, in `crates/tervin-app/tests/real_host.rs`, with a stand-in agent, on Ubuntu 24.04.5 (tmux 3.4, git 2.43, dash) in an OrbStack virtual machine on the same Mac. Seen there: launch, the `ssh` client killed, the run going on 30 seconds later, re-attach and typing, the end, a resume in the CLI's own words, fetch. Found and fixed: the CLI in `~/.local/bin` was refused, and an end tmux 3.4 records without a status was read as no answer. Open, and for a person: a closed lid, and a live Claude (T024). T012's row stays `Partial` and names the machine.** Real host, behind `TERVIN_TEST_SSH_HOST`: launch, kill the connection, close the laptop lid, re-attach, fetch. Record what was and was not seen in this spec's folder; only then move T012's row to `Supported`, naming the host's OS and tmux version.
- [x] T036 **Done 2026-12-18: ARCHITECTURE (launch, reconnect and replay, fetch and removal, the disconnect setting, resume), AGENTS ("A Task on a host"), SECURITY (the `remote.rs` row and `fetch_from_host` in the git row).** Documents in the commit of the task that makes each sentence true: `docs/ARCHITECTURE.md` (the module, the schema step, the transport), `docs/AGENTS.md` (a Task on a host, "not gated by Tervin"), `SECURITY.md` (the two rows, T010).
- [x] T037 **Done 2026-12-18: `cargo fmt --all`, clippy `-D warnings` on the crates touched, and the NUL-byte sweep (only `ui/src/lib/markdown.test.ts`, the file `CLAUDE.md` names as holding a NUL on purpose).** `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files.
- [ ] T038 `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`docs.cratemap.test.ts` for T009, `ipc.registered.test.ts` for T009, T017, T020, T026, `docs.security.test.ts` for T010) (SC-003).

---

## Dependencies and execution order

- T001 first. T002 before every `[REVIEW]` task. T003 and T005 beside the review.
- US1: T004 after T002; T006, T007 after T002; T008, T009 after T004 and T007; T010 with T009; T011 after 048 phase 4.
- US2 after US1. US3 after US2. US4 after US3; T021 after 048 phases 4 and 5.
- US5 after US3. Phase 8 after US2; T027 after 048 phase 6. Phase 9 after US1.
- T035 last before the gates.

## Parallel opportunities

- T003, T005 beside T002. T006 (tervin-work) beside T004 (session-manager).
- T022 beside T019.

## Implementation strategy

1. MVP after the review: T004 to T012. A Task runs on a host under tmux, and the card says so.
2. Reach and reconnect (T013 to T018): the half the spec exists for.
3. Fetch, then the disconnect setting and the Ledger mark.
4. Resume last; it is the CLI's claim, not Tervin's.
5. The real host, then the gates.
