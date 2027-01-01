# Tasks: A preview an agent can act on

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first.

**Gate**: T002 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the new
action kind and its defaults, the audit rows, the four commands, the `browser-act` verb, and the
control channel.

**IPC rule**: a new command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require, so a `[REVIEW]` host task whose
caller is a `[UI: after 048 phase N]` task commits with it.

**Depends on**: spec 040 (access rule and verb machinery) for every task that takes a request from an
agent; spec 034 FR-005 for driving to leave `Partial`.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [x] T001 Fixtures, no behaviour: in `crates/tervin-app/tests/external_control.rs` a hand-written HTTP server on `127.0.0.1:0` serving four pages and logging every request: a button whose handler requests `/clicked` (the test counts those requests), a form with `type="password"` and `autocomplete="one-time-code"` fields and one that turns `type="text"` into `type="password"` on focus, a page that writes "Saved" after two seconds, and a hostile page that enumerates `window`, posts to every scheme and opens every socket path it can name, logging what it reaches back to the server; a helper starting the real `tervin` binary's preview as a child. Compiles with zero new tests. Built in `crates/tervin-app/tests/preview_drive.rs`, not `external_control.rs`: the window is real, so like `preview_guard.rs` the file needs a window server and a debug build, which `external_control.rs` does not. The helper is `drive::Previews::open_with` on `CARGO_BIN_EXE_tervin`, the route the window takes.

## Phase 2: Foundational

- [x] T002 Write `specs/044-agent-driven-browser/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) the browser action kind in `crates/rules-engine/src/policy.rs` (a new `ActionKind` arm or `ToolCall` with a fixed action string, and why), how `classify.rs` rates click, type, navigate, wait and the reads, and the defaults of T025; (b) the control channel: `UnixStream::pair`, the child's end passed as an inherited descriptor named by `--control-fd`, close-on-exec on every other descriptor, no path and no port, and why a typed `tervin preview open` cannot obtain one; (c) `preview.rs` still registering no `with_ipc_handler` and no custom protocol, held by a source scan; (d) `preview_open` (034 FR-006's `browser_open`), `drive_grant`, `drive_stop`, `drive_list`, and that no command, verb or MCP tool can grant or extend a session; (e) `browser-act` under 040's one access rule, the peer's process tree checked against the granted pane or Thread, and one audit pair per action, read and refusal through `ctl::audit_pair`; (f) the approval for a held action drawn only in the main window and the verb blocking until answered; (g) the secret-field rule enforced in the preview at delivery as well as in the main app; (h) what a session sends to the agent's runtime, named in `SECURITY.md` and in a row of `nothing_leaves_this_machine.rs`'s prose; (i) the result of T003 and what each reply may then claim. Record findings and resolutions in the same file. `review-gate.md`; one review of the built diff, on the owner's rule of 2026-12-10.
- [x] T003 Find out, with throwaway code outside the tree, and write the answers with the wry, tao and macOS versions into `plan.md`'s "Where the spec is wrong or stale": (1) can a click and a keystroke reach a `WKWebView` from the preview without page-visible script (wry 0.55.1 offers `evaluate_script`; is a native event route reachable); (2) does a socket pair descriptor survive `Command::spawn` into the child and read on a thread that posts to `EventLoopProxy`; (3) can a network summary be observed outside the page; (4) can a native view above the web view carry Tervin's bar and Stop. Each "no" is written as a limit on what the reply says, not worked around. Answered in `plan.md`, item 8: all four "yes".
- [x] T004 [P] Failing unit tests in a new `crates/tervin-app/src/preview_control.rs`, pure: `an_unknown_message_kind_is_refused_and_logged`, `no_message_kind_carries_a_cookie_a_storage_value_or_a_profile_path` (a walk over every variant's fields), `typed_text_over_4096_bytes_is_refused`, `a_field_declaring_password_current_password_new_password_or_one_time_code_is_refused`, `an_action_addressed_to_an_older_document_generation_is_stale`, `a_summary_over_100_rows_keeps_100_and_says_how_many_were_left_out`, `a_navigate_off_this_machine_is_refused_with_the_sentence_address_returns`, `wait_for_text_is_capped_at_30_seconds`.
- [x] T005 Implement `crates/tervin-app/src/preview_control.rs`: `Message` (navigate, click, type, wait-for-text, console, network, capture, stop), `Reply` (dispatched, refused with reason, timed out, page text as `untrusted_page_text` with `observer: "page"`), the bounds with their reasons (FR-007 to FR-009), `is_secret_field`. `pub mod preview_control` in `crates/tervin-app/src/lib.rs`; named in `docs/ARCHITECTURE.md` (`docs.cratemap.test.ts`). T004 passes. Also `Driving`, which only the bar reads, `Said` for what the preview says back, and the 64 KiB page-text and 2,048-byte address bounds of the security design (D3, D5).
- [x] T006 [P] Failing test then nothing to implement: `the_preview_registers_no_ipc_handler_and_no_custom_protocol` in `preview.rs`'s test module, reading the file's production text for `with_ipc_handler`, `with_custom_protocol` and `with_asynchronous_custom_protocol` (FR-001). Passes today; it is the tripwire for every later task. Over every preview file, and also `addScriptMessageHandler` and `setURLSchemeHandler`.

**Checkpoint**: the protocol is a tested closed list; nothing opens a channel.

---

## Phase 3: User Story 1 - The person hands one preview to one agent, and can take it back (Priority: P1) MVP

- [x] T007 [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/external_control.rs` (after T002, T003): `a_preview_opened_by_the_app_has_a_channel_and_one_typed_at_a_prompt_has_none_and_is_not_listed`; `an_agent_cannot_start_a_drive_session_for_itself`; `no_ctl_verb_mcp_tool_or_ipc_command_other_than_drive_grant_creates_a_session` (a source scan); `a_stopped_session_refuses_the_next_action_and_says_who_stopped_it`; `after_stop_no_further_action_reaches_the_test_server` (SC-005); `closing_the_preview_ends_the_session_and_no_action_is_queued_for_the_next_one`; `the_app_exiting_ends_the_session_and_the_preview_says_so`; `a_second_session_on_one_preview_is_refused_and_names_the_first`. In `tests/preview_drive.rs` (see T001). The two source scans read every production file; an action in these tests is `drive::Previews::act`, which no command, verb or tool reaches yet.
- [x] T008 [REVIEW] [US1] Implement: `preview_open` (the name 034 FR-006 gives, `browser_open`) spawning `tervin preview open <address> --control-fd <n>` as the app's child with its end of `UnixStream::pair`; in `preview.rs` a reader thread posting `Told::Act` and `Told::Ended` to the loop; `drive_grant(preview_id, pane_or_thread)`, `drive_stop`, `drive_list` in a new `crates/tervin-app/src/drive.rs` holding sessions in memory; register with `api.ts` wrappers. Commits with T019. T007 passes. A session is granted to a running Thread Tervin launched, not to a pane (security design D8); the Thread's token waits for T013, where `browser-act` reads it. With the window's side of T019: the palette's Open preview, and the Previews rows and grant sheet on Agents.
- [x] T009 [US1] The preview's bar per T003 (4): "<pane or Thread> is driving this page" with Stop, and the ordinary sentence otherwise. Failing unit test `the_bar_names_who_is_driving_in_tervins_words_and_never_the_pages_title` on a pure `bar(driving)` in `preview.rs`; if T003 finds no native route, the title carries the sentence and Stop lives only in the main window, which `plan.md` then says. Native, per T003 (4): a label and Stop in the window's content view above the page's view.

---

## Phase 4: User Story 2 - Each action is one Rules evaluation and one audit row (Priority: P1)

- [x] T010 [REVIEW] [US2] Failing unit tests in `crates/rules-engine/src/policy.rs` and `classify.rs` (after T002): `a_browser_action_is_evaluated_as_the_requesting_pane_or_thread`, `a_click_and_a_wait_are_allowed_inside_a_granted_session_by_default`, `the_first_type_in_a_session_and_every_navigate_ask_by_default`, `a_rule_can_deny_any_browser_action`, `no_default_allows_a_browser_action_outside_a_session`. **Done (step B):** Built as `ControlEffect::Browses` (Low) and `ControlEffect::Sends` (High) under `Subject::Control` rather than a new `ActionKind::Browser`; test `a_click_wait_or_read_in_a_granted_preview_is_allowed_and_typing_or_an_address_asks` in `classify.rs`. Outside a session the verb refuses before Rules (`browse.rs`).
- [x] T011 [REVIEW] [US2] Implement the action kind and its defaults (T025's default) in `crates/rules-engine/src/policy.rs` and `classify.rs`, with the action string "browser <kind> <target> at <address>". T010 passes. **Done (step B):** Action strings are `browser-act <kind> ... at <site>`; Sends is answered `Answering::HumanOnce`, so no allow rule or grant answers it (D11).
- [x] T012 [REVIEW] [US2] [BLOCKED: spec 040] Failing tests in `external_control.rs`: `a_denied_click_does_not_reach_the_page_and_the_agent_is_told_why` (no `/clicked` request, SC-001); `every_action_leaves_one_audit_pair_naming_the_pane_or_thread_the_address_and_the_action` (row count equals verbs sent, SC-002); `an_action_on_a_document_that_changed_since_it_was_addressed_is_refused_as_stale`; `navigate_off_this_machine_is_refused_before_the_preview_is_told`; `a_redirect_off_this_machine_after_a_click_is_refused_and_the_reply_says_so`; `wait_for_text_returns_found_or_not_within_30_seconds_and_never_the_text`; `a_held_action_is_drawn_in_the_main_window_and_the_verb_blocks_until_answered`; `a_peer_outside_the_granted_panes_process_tree_is_refused_under_the_default_access_mode`. **Done (step B):** In `external_control.rs` (9 tests, by drive token per D8 rather than a process-tree walk). Stale document: `an_allowed_click_reaches_the_page_as_a_press_of_its_button` in `preview_drive.rs`; wait: `wait_for_text_...` there. Not built: a redirect off this machine after a click (the step A guard already refuses the load), and drawing a held action beyond the existing approval sheet.
- [x] T013 [REVIEW] [US2] [BLOCKED: spec 040] Implement `browser-act` in `crates/tervin-app/src/ctl.rs` under 040's access rule: Rules first, then the audit pair, then the write to the channel; the preview re-checks `on_this_machine` and the document generation before acting. One verb in one commit as 040 FR-007 requires: `VERB_BROWSER_ACT` in `cli.rs`, its usage line, its man page entry, its row in `docs/EXTENSIBILITY.md` stating the promise made, and `disclosure` listing it. T012 passes. **Done (step B):** `tervin ctl browser-act`, admitted by the Thread's drive token.

---

## Phase 5: User Story 3 - What comes back is the page's word (Priority: P1)

- [x] T014 [REVIEW] [US3] [BLOCKED: spec 040] Failing tests in `external_control.rs`: `console_and_network_summaries_are_labelled_as_the_pages_and_carry_no_body_and_no_header`; `a_network_row_names_a_host_off_this_machine_by_host_name_only`; `a_page_that_forges_an_approval_sheet_changes_nothing_tervin_reports_as_its_own_state`; `a_summary_longer_than_the_row_bound_says_how_many_rows_were_left_out`; `a_capture_is_labelled_a_picture_of_the_page_taken_by_the_preview`; `every_read_is_an_audit_pair`. **Done (step B):** In `preview_drive.rs` (real window): console/network and capture. Network host-only is the unit test `only_a_local_network_row_has_a_path_and_none_has_a_query_or_fragment`; every read is an audit pair in `every_action_leaves_one_audit_pair_...`. Not built: a forged approval sheet test, and the row-bound overflow test (bound held by `control::rows`).
- [x] T015 [REVIEW] [US3] Implement console, network and capture per T003 (3): where the network summary can only be built by script wrapping `fetch` and `XMLHttpRequest`, it is labelled the page's word and says it misses subresources. T014 passes. **Done (step B):** Network rows read from performance entries (so they miss what the page never timed), labelled the page's.
- [x] T016 [US3] Failing test then fix: `a_hostile_page_receives_nothing_from_the_control_channel` (SC-003) with T001's hostile page, the server log showing no byte of the channel's traffic. **Done (step B):** The fixture's name scan now looks for Tervin's names only; WebKit's own globals were false hits.

---

## Phase 6: User Story 4 - Secrets are the person's to type (Priority: P1)

- [x] T017 [REVIEW] [US4] [BLOCKED: spec 040] Failing tests in `external_control.rs`: `an_agents_type_into_a_password_field_is_refused_and_nothing_is_typed` (SC-004); `a_field_that_becomes_a_password_field_between_addressing_and_typing_is_refused`; `the_person_typing_into_that_field_keeps_the_session_and_no_reply_contains_its_value`; `no_verb_setting_or_message_imports_exports_or_sets_a_cookie_session_storage_or_profile` (a source scan over `preview.rs`, `preview_control.rs`, `drive.rs` and the verb). **Done (step B):** `#turns` is the field that becomes a password field on focus. Not built: the person typing into that field keeps the session (needs a real person's keys, S3); the no-import scan stands as `no_code_path_reads_another_browsers_profile_cookies_or_history`.
- [x] T018 [REVIEW] [US4] Implement the refusal in the preview at delivery, reading the focused element's declared `type` and `autocomplete` immediately before the keystroke, and in the main app at addressing; "that field is yours to type in" with an audit row. T017 passes. **Done (step B):** Checked after focus in the preview; refused with an audit row in `an_agents_type_into_a_password_field_is_refused_and_recorded`.

---

## Phase 7: Interface, documents, and what stays open

- [x] T019 [US1] [UI: after 048 phase 4] Failing tests in a new `ui/src/surfaces/agents/agents.drive.dom.test.tsx`: `the_main_window_names_the_pane_or_thread_driving_and_draws_stop`, `the_grant_sheet_says_this_page_may_load_from_and_send_to_the_internet`, `a_preview_with_no_channel_is_not_offered_for_driving`, `the_last_action_is_drawn_as_dispatched_refused_or_timed_out`. Then "Open preview for an agent" (palette and Agents), the grant sheet and the session row in `ui/src/surfaces/agents/AgentsSurface.tsx` as 048 T063 redraws it, with a new `useDrive.ts`. **Done (step B):** `the_last_action_is_drawn_as_dispatched_refused_or_timed_out` added.
- [x] T020 **2026-12-10: waits for the browser security design (034 T031).** [BLOCKED: owner] Do reads inside a session (console, network, capture) need the person's attach per read, as 034 FR-007 has it, or does the grant cover them until Stop? Default: the grant covers reads for that preview until Stop, each still an audit pair. **Done (step B):** Settled by the security design: the grant covers reads; a read a rule would hold is refused, not held.
- [x] T021 Subresource blocking (spec 034 FR-005). Built as step A of `security-design.md`, and a subresource off loopback has been observed refused: one at this Mac's own network address, the case macOS sends round the proxy (`a_local_window_loads_nothing_from_off_this_machine`). An address off this Mac was not listened on, since nothing may be sent to the internet; the guard's unit tests refuse one before any lookup. On macOS 14 and later the grant sheet need not say the page may reach the internet; below it, where nothing is blocked, it still must.
- [x] T022 [P] `SECURITY.md`: a "Driving a preview" section (what a session sends to the agent's runtime: page text, summaries, captures, as attached by the person's grant; the secret-field rule and its limit with a field declared `type="text"`; no import, permanently), and its prose row beside `nothing_leaves_this_machine.rs`'s list. `docs/AGENTS.md`: the capability row `Partial` with its note (FR-013).
- [x] T023 [P] `docs/ARCHITECTURE.md` beside `:2110`: the control channel, why it is inherited and unnamed, and that the page still has no route to the host.

---

## Phase 8: Owner questions

- [x] T024 **2026-12-10: waits for the browser security design (034 T031).** [BLOCKED: owner] Is a session bound to the origin it was granted on? Default: yes; a navigation to another port on this machine ends the session and says why. **Done (step B):** Settled by the security design (D3/D9): a session is bound to the site it was granted on; navigate checks it.
- [x] T025 **2026-12-10: waits for the browser security design (034 T031).** [BLOCKED: owner] The new action kind's default answers. Default: allow click and wait inside a granted session, ask on the first `type` per session and on every `navigate`; nothing allowed outside a session. **Done (step B):** Settled by D11: typed text and an agent-given address ask every time.

---

## Phase 9: Gates

- [x] T026 **RUN 2026-12-22 by the coordinating session on the merged tree `8fbcc72f` (merge `6ca1ec31`): cargo 5888 passed, 0 failed, 3 ignored; vitest 6828 passed; lint, typecheck, clippy and fmt clean; the NUL-byte sweep over the whole tree names only `ui/src/lib/markdown.test.ts`.** `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files.
- [x] T027 **RUN 2026-12-22 by the coordinating session on the merged tree `8fbcc72f` (merge `6ca1ec31`): cargo 5888 passed, 0 failed, 3 ignored; vitest 6828 passed; lint, typecheck, clippy and fmt clean; the NUL-byte sweep over the whole tree names only `ui/src/lib/markdown.test.ts`.** `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`docs.cratemap.test.ts` for T005 and T008, `ipc.registered.test.ts` for T008, the man and completion tests for T013).
- [ ] T028 **Seen 2027-01-01 in the e2e build's own window, on a locked screen, with a real Claude Code in a Thread: console read, a click landed, a denied one did not and it heard why, the password field stayed empty, Stop took the preview back and it was refused after. LEFT: Stop in the preview's own window, which WebDriver cannot reach.** [PARTLY SEEN: the e2e build in its own window, scratch profile, WebDriver input rather than a person's, on a locked and then an unlocked screen, 2026-12-23, a stand-in for Claude Code in a Thread. Seen in the main window: `browser-act` refused before a grant, "No preview is let to Thread ..."; the grant sheet; the new preview listed as driven by that Thread. The first acts got no answer: `AppState::drive_context` took a lock it already held. Fixed the same day on `drive-answers-823`, `an_act_judged_by_the_applications_own_state_is_answered`, and then seen in the e2e build's window: `console` answered, a `click` reached the page, `wait-for-text` found its text. Seen 2026-12-26 on a locked screen, the same stand-in: a deny rule on `browser-act click`, which the agent hears as "No agent clicks in this project.", the preview's row repeats and the page's server never receives; Stop in the main window, after which the agent is told no preview is let to its Thread. Seen later that day on an unlocked screen: typing into a password field, approved, then "refused: that field is yours to type in", and the page's server got no text. NOT SEEN: Stop in the preview's own window. LEFT: that, and all of it with Claude Code in the ordinary build.] Real window, after 048 phase 4 and spec 040: open a preview on a dev server, grant it to Claude Code running in a pane, watch it click, wait and read the console; deny a click by rule and see it not land; try a password field; press Stop in the preview and in the main window. Write what was and was not seen; only this moves FR-013's row.

---

## Dependencies and execution order

- T001, T003 first. T004 before T005. T002 (after T003) before every `[REVIEW]` task.
- US1: T007, T008 after T002 and T005; T009 after T003.
- US2: T010, T011 after T002 and T025's answer (the default lets them start); T012, T013 after spec 040's access rule and T008.
- US3: T014, T015 after T013; T016 after T008.
- US4: T017, T018 after T013.
- T019 after 048 phase 4 and T008. T028 last.

## Parallel opportunities

- T004 and T006 beside T003. T010 (rules-engine) beside T007.

## Implementation strategy

1. T001, T003 (the spike), T004 to T006. What Tervin may claim is settled before code.
2. Review (T002), then the channel and the grant (T007, T008): a person can hand a preview over and take it back.
3. Rules and audit for each action (T010 to T013), when spec 040 lands.
4. Reads and the secret-field rule (T014 to T018).
5. The session row with 048 phase 4; documents; gates.
