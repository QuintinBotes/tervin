# Tasks: The design parity remainder

**Input**: [plan.md](plan.md), [spec.md](spec.md), spec 048's [tasks.md](../048-redesign-shadcn/tasks.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first.

**Gate**: T001 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: `daemon_status`,
the chain head on `ledger_verify`, the `log://line` event, and the Touch ID fact on the audit row.

**IPC rule**: a reshaped or new command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require, so a `[REVIEW]` host task whose
caller is a `[UI: after 048 phase N]` task commits with it.

**Superseded and moot**: no task is ticked. A row 048 redraws from its own pack is
`[SUPERSEDED by 048 Tnnn]`; a row whose slot, component or token 048 deletes, or whose only authority
was `Tervin.dc.html`, is `[MOOT: reason]`. Either is closed when the named 048 task lands.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Foundational

- [x] T001 (feat-parity-016: written, and the one review run and recorded in it) Write `specs/016-design-parity/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) `daemon_status` in `crates/tervin-app/src/commands.rs`, sending the daemon protocol's `List` (`crates/terminal-core/src/daemon/protocol.rs`) with a bounded timeout and returning `{ reachable, socket, panes: [{ paneId, alive }] }` or "no daemon" for in-process PTYs, read-only, never starting or stopping a daemon; (b) `Verification::Intact { checked }` (`crates/block-engine/src/run.rs:601`) gaining `head: Option<{ seq, hash }>` of the last row walked, and that an intact head says nothing about rows removed from the tail (the chain is anchored at `GENESIS`); (c) a `tracing` layer in a new `crates/tervin-app/src/hostlog.rs` emitting `log://line` to this window only, bounded per second with a dropped count, carrying level, target and message, with a statement of what a line may contain (no environment, no file contents; a message that interpolates a path is the open risk to settle); (d) recording that `confirm_high_risk` confirmed on the audit `decided` row (today `authority` is the literal `"tervin"`, `commands.rs:2619-2641`), and whether that is a field in the existing detail or a schema step (if a step, stop: it needs its own review under the SQLite rule). Record findings and resolutions in the same file.

---

## Phase 2: User Story 1 - The shell is the design's (Priority: P1)

- [x] T002 (closed feat-parity-016: 048 T029 is ticked) [SUPERSEDED by 048 T029] [US1] A1, the tab row: already removed (`SURFACES` carries `primary`, `ui/src/App.tsx:333`); 048 T029 removes the top bar that held the pill.
- [x] T003 (closed feat-parity-016: 048 T021 is ticked) [SUPERSEDED by 048 T021] [US1] A2, rail membership: eight surfaces, History and Diagnostics under More (048 T030).
- [x] T004 (closed feat-parity-016: 048 T021 is ticked) [SUPERSEDED by 048 T021] [US1] A3, rail order and chords: ⌘1 to ⌘4 and ⌘, (`mod_1_to_mod_4_and_mod_comma_reach_their_surfaces`).
- [ ] T005 (left open, feat-parity-016: Review's count as change sets is 048 T076, which is DEFERRED and not built) [SUPERSEDED by 048 T026] [US1] A4, the rail badge: the waiting slot is the one signal (T026), Review's count is change sets (T025, T076), the plan count is a waiting item (T023).
- [x] T006 (closed feat-parity-016: 048 T031 is ticked) [SUPERSEDED by 048 T031] [US1] A5, the palette: rebuilt on shadcn Command at 600px from `Palette.html`.
- [x] T007 (closed feat-parity-016: 048 T100 is still open for `KeyHintBar`, and its `ToastHost` part, this row's subject, is done) [SUPERSEDED by 048 T100] [US1] A6, the toast host's geometry and fill; the 4s dwell floor is the retired file's value (Decision 4 moot).
- [x] T008 (closed feat-parity-016: what it names is gone from `ui/src` and the 048 task it cites is ticked) [MOOT: 048 T029 deletes `Bell`; its items become the waiting slot (048 T026) and the problem row (048 T027)] [US1] A8, the bell.
- [x] T009 (closed feat-parity-016: what it names is gone from `ui/src` and the 048 task it cites is ticked) [MOOT: 048 T027 replaces `HealthDot` with the problem row; a healthy daemon is said in Diagnostics, T030-T033 here] [US1] A9, the daemon dot.
- [x] T010 (closed feat-parity-016: what it names is gone from `ui/src` and the 048 task it cites is ticked) [MOOT: 048 T029 removes `Identity`; its menu rows move to the foot of More (Decision 1 moot)] [US1] A10, the identity disc.
- [x] T011 (closed feat-parity-016: what it names is gone from `ui/src` and the 048 task it cites is ticked) [MOOT: 048 T029 removes `DefaultAgentChip`; its menu opens from a palette row and ⇧⌘P] [US1] A11, the default agent chip.

---

## Phase 3: User Story 2 - Settings is one page (Priority: P1)

- [x] T012 (closed feat-parity-016: 048 T083 is ticked) [SUPERSEDED by 048 T083] [US2] E1, one scrolling page: seven sections from `Settings.html` (048 T082, T083), every remaining control in Advanced (048 T091).
- [x] T013 (closed feat-parity-016: 048 T085 is ticked) [SUPERSEDED by 048 T085] [US2] E2, Appearance: Theme, Terminal colours, Terminal font (048 T084, T085).
- [x] T014 (closed feat-parity-016: what it names is gone from `ui/src` and the 048 task it cites is ticked) [MOOT: the AGENTS.md row is spec 004's; the composed prompt in the launch preview is spec 005's (owner decision 2026-11-14); `.tervin/skills/` is spec 038's] [US2] E5, Context.
- [x] T015 **Decided 2026-12-10 by the owner: yes, here: a token limit per Task, off until the person sets one; the agent pauses and asks.** Done (#111): `crates/tervin-app/tests/token_limit.rs`. [was BLOCKED: owner] [US2] E3, spend and tool limits: a board schema step (`project_limits`), enforcement through the Claude hook and ACP holds, and a Settings slot 048's seven sections do not have. Question: build here, or hand to spec 011's cost work? Default: hand to 011; nothing is built here and the row closes as moved.

---

## Phase 4: User Story 3 - Toasts say what happened and offer the next step (Priority: P1)

- [x] T016 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] [US3] A7. Question: 048's pack draws no toast with a verb and removes none. Does the redesign raise them? Default: yes, T017 to T020, with each verb opening a place in 048's eight surfaces.
- [x] T017 (`3a0a40c6`, the refusal claim in feat-parity-016) [US3] [UI: after 048 phase 7] Failing tests in a new `ui/src/lib/toastverbs.test.ts`: `every_row_names_a_tone_and_a_verb`, `every_verb_opens_a_surface_in_the_one_list` (reads `SURFACES`), `a_refusal_reads_recorded_in_the_audit_and_never_names_the_ledger`, `a_deletion_has_no_undo_verb` (the host cascades with no undo; the confirm stays).
- [x] T018 (`3a0a40c6`; Refused added in feat-parity-016, raised only where `rules_resolve` says the denial's row was written, and its verb is "Audit log" opening Settings, where the audit rows are drawn, not History) [US3] [UI: after 048 phase 7] Implement `ui/src/lib/toastverbs.ts`: Agent launched → View (Terminal on that Thread), Verdict requested → Review, Approved → Terminal, "Refused. Recorded in the audit." → History (Decisions, where 048 T087 puts audit rows). Rewound (spec 017) and Following (spec 010) are added by those specs. T017 passes.
- [x] T019 (the board and review tests in `3a0a40c6`; the refusal's in `ui/src/surfaces/agents/inbox.dom.test.tsx`, where the deny button's fixtures are) [US3] [UI: after 048 phase 4] Failing tests: `a_launch_answered_by_the_host_raises_agent_launched_with_view` in `ui/src/surfaces/board/board.dom.test.tsx`; `a_refusal_raises_the_audit_toast` in `ui/src/surfaces/agents/agents.dom.test.tsx`; `a_verdict_request_raises_the_review_toast` in `ui/src/surfaces/review/review.dom.test.tsx`.
- [x] T020 [US3] Call `pushToast` from those three sites (`useBoard.ts` after `task_launch` answers, `useAgents.ts` after `resolveApproval`, `useVerdict.ts`) through T018's table. Notices stay for conditions. T019 passes.

---

## Phase 5: User Story 4 - History, and the Ledger says what it checked (Priority: P2)

- [x] T021 (closed feat-parity-016: what it names is gone from `ui/src` and the 048 task it cites is ticked) [MOOT: 048 T022 sets History's views to Commands, Runs and Decisions; 048's pack draws no commit list, and `gitLog` keeps its palette caller] [US4] E6, one list with commits.
- [x] T022 (closed feat-parity-016: what it names is gone from `ui/src` and the 048 task it cites is ticked) [MOOT: 048 T079 and T080 define Runs inside History from 048's pack; D:1337's per-Thread grouping is the retired file's] [US4] E10, Runs rows.
- [x] T023 [REVIEW] [US4] Failing unit tests in `crates/block-engine/src/run.rs` (after T001), beside the existing `verify` tests: `an_intact_chain_names_the_last_row_it_walked`, `an_empty_chain_is_intact_with_no_head`, `a_broken_chain_names_no_head`.
- [x] T024 [REVIEW] [US4] Implement `head` on `Verification::Intact` in `crates/block-engine/src/run.rs` and the `Verification` type in `ui/src/lib/api.ts`. `ledger_verify`'s signature is unchanged; its reply grows a field. Commits with T026. T023 passes.
- [x] T025 (feat-hostlog-016: the answer time is built where the review put Touch ID, on Settings' audit log: each row now carries the host's call id (#303), so `recent_audit` names a `decided` row's `asked_at` only where exactly one earlier `requested` row in the whole table has its Thread and call id (`a_decision_names_when_it_was_asked_only_where_one_request_has_its_call`), and an approved or denied row draws "answered in" from it (`the_answer_time_is_drawn_only_where_both_audit_rows_exist` in `settings.rules.dom.test.tsx`). Was: feat-parity-016: the head and each row's seal are built; Touch ID is named on its own row in Settings' audit log, `touch_id_is_named_only_where_the_decided_row_records_it` in `settings.rules.dom.test.tsx`, because Decisions lists Runs and a Run cannot be paired with its audit rows unambiguously (review T001 D); the answer time is not built: the `requested` row carries no call id and `recent_audit` reads none back, so two identical requests in one Thread cannot be told apart) [US4] [UI: after 048 phase 6] Failing tests in `ui/src/surfaces/ledger/ledger.dom.test.tsx`: `an_intact_check_names_the_head_hash_and_says_the_tail_cannot_be_proven_present`, `each_entry_draws_the_first_seven_of_its_hash`, `the_answer_time_is_drawn_only_where_both_audit_rows_exist` (the `decided` row's `ts` minus the `requested` row's for the same Thread and action), `touch_id_is_named_only_where_the_decided_row_records_it`.
- [x] T026 (feat-hostlog-016: in `ui/src/surfaces/settings/rules.tsx` and `api.answeredInMs`, not in the Ledger surface, as T025 says) [US4] [UI: after 048 phase 6] Implement in `ui/src/surfaces/ledger/LedgerSurface.tsx` and `useLedger.ts` as 048 T080 redraws them inside History, Decisions. T025 passes.
- [x] T027 (in `crates/tervin-app/tests/approval_decision_path.rs`, beside the Touch ID tests and their scripted sensor) [REVIEW] [US4] Failing tests beside the audit writer in `crates/tervin-app/src/commands.rs` (after T001): `a_decision_confirmed_by_touch_id_records_it_on_the_decided_row`, `a_decision_without_confirmation_records_no_such_fact`.
- [x] T028 (`TOUCH_ID_CONFIRMED` as the approved row's detail, no schema step; the window names it only on an approved `decided` row Tervin decided) [REVIEW] [US4] Implement the record as T001 settled it, and carry it to `audit_recent`'s reply in `ui/src/lib/api.ts`. T027 passes; T025's Touch ID claim then has data.
- [x] T029 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] [US4] E9's fourth tag "Unattended" needs a decider in the sealed row (`decided_by: person | rule:<id> | runtime`), a change to the seal. Question: change the seal? Default: no; `ungated` reads "Not asked".

---

## Phase 6: User Story 5 - Diagnostics measures what it draws (Priority: P2)

- [x] T030 [REVIEW] [US5] Failing tests in a new `crates/tervin-app/tests/daemon_status.rs` (after T001), against a real daemon on a temporary socket, returning early with a printed reason when no daemon-capable `tervin` is built: `a_running_daemon_answers_with_its_panes`, `a_socket_nobody_listens_on_answers_unreachable_and_never_connected`, `in_process_ptys_answer_no_daemon`.
- [x] T031 (`Terminals::daemon_status` and `state::probe_daemon`: a hello and a list on a connection of the probe's own, the whole round trip bounded at 2 s, as review T001 A asked) [REVIEW] [US5] Implement `daemon_status` in `crates/tervin-app/src/commands.rs`, registered in `crates/tervin-app/src/lib.rs`, with `daemonStatus()` in `ui/src/lib/api.ts`. Commits with T033 (its caller). T030 passes.
- [x] T032 [US5] [UI: after 048 phase 6] Failing tests in `ui/src/surfaces/diagnostics/diagnostics.health.dom.test.tsx` and a new `ui/src/lib/framesample.test.ts`: `connected_only_after_a_reply`, `a_failed_round_trip_reads_not_reachable`, `a_daemon_pane_alive_and_not_attached_here_reads_not_attached_by_this_window`, `with_no_output_the_renderer_reads_idle_nothing_to_measure`, `a_frame_gap_over_twice_the_first_seconds_baseline_counts_as_late`.
- [x] T033 (a Renderer card beside the daemon's; "Not reachable" is a glyph of its own) [US5] [UI: after 048 phase 6] Implement a health section in the Diagnostics surface (048 T081): daemon from `daemonStatus()`; renderer name from `attachedRenderers()` (`ui/src/components/TerminalPane.tsx`) and `rendererFellBack()` (`ui/src/lib/renderer.ts`); frames from a new `ui/src/lib/framesample.ts` fed by `term.onRender` and `requestAnimationFrame` timestamps, its counts kept outside the store and read once a second (per-frame state does not live in React); pane count from `s.panes`. Add the frames row to `docs/PERFORMANCE.md`. T032 passes.
- [x] T034 (feat-hostlog-016: a message is sent only when it equals one of `hostlog::ALLOWED`'s fixed sentences, so nothing interpolated reaches the window; `tracing` was already a dependency; also `a_message_off_the_allowlist_or_with_anything_interpolated_is_not_sent`, `fields_beside_an_allowed_message_are_not_sent`) (was: not built, feat-parity-016: review T001 C found a `tracing` message can quote content Tervin did not write, so the content rule needs an allowlist of messages; see `review-gate.md`) [REVIEW] [US5] Failing tests in a new `crates/tervin-app/src/hostlog.rs` (after T001): `lines_beyond_the_per_second_bound_are_dropped_and_counted`, `a_line_carries_level_target_and_message`. Confirm `tracing` is already a dependency of `tervin-app`; if not, stop and raise it.
- [x] T035 (feat-hostlog-016: `hostlog::layer()` beside `fmt` in `lib.rs::run`, emitted to the main window only; `docs/ARCHITECTURE.md` names it) [REVIEW] [US5] Implement the layer and the `log://line` event; name `hostlog.rs` in `docs/ARCHITECTURE.md` in the same commit (`ui/src/lib/docs.cratemap.test.ts`). T034 passes.
- [ ] T036 [US5] [UI: after 048 phase 6] Failing test then implementation in `ui/src/lib/logfeed.ts` and its test: `a_host_line_is_listed_with_source_host`; the source joins `thread | adapter | pty`. Drawn in the Diagnostics log table (048 T081). The line form of E8 is the retired file's and is not built.

---

## Phase 7: User Story 6 - The Terminal's columns (Priority: P2)

- [ ] T037 (left open, feat-parity-016: 048 T052 is DEFERRED; "esc to interrupt" and `agent.interrupt` on Escape are not built) [SUPERSEDED by 048 T052] [US6] D1, D2, D3: the composer for a pane hosting a Thread, its row and its interrupt hint (FR-001's overturn is moot).
- [x] T038 (closed feat-parity-016: what it names is gone from `ui/src` and the 048 task it cites is ticked) [MOOT: the chip and popover values are the retired file's; the chip's data is spec 007's] [US6] D4.
- [x] T039 (closed feat-parity-016: 048 T054 is ticked) [SUPERSEDED by 048 T054] [US6] D5, the Threads column's furniture: closed by default and one palette row away; redrawn in 048 T098.
- [x] T040 (closed feat-parity-016: 048 T098 is ticked) [SUPERSEDED by 048 T098] [US6] D6, the Thread card.
- [x] T041 (closed feat-parity-016: 048 T043 is ticked) [SUPERSEDED by 048 T043] [US6] D7, the tab strip; the worktree state moves to the pane header's branch (048 T041).
- [x] T042 (closed feat-parity-016: 048 T053 is ticked) [SUPERSEDED by 048 T053] [US6] D8, the status bar: removed, its fields moved field by field.
- [x] T043 (closed feat-parity-016: 048 T045 is ticked) [SUPERSEDED by 048 T045] [US6] D9, the Block card's motion and state word (048 T044, T045; `base.css:3907` goes with `base.css`, 048 T105).
- [x] T044 (closed feat-parity-016: 048 T105 is ticked) [SUPERSEDED by 048 T105] [US6] D10, stale comments: each sits in a file 048 rewrites or deletes (`CommandPalette.tsx` T031, `Identity.tsx` T029, `StatusBar.tsx` T053, `useSettings.ts` T083, `base.css` T105, `docs/COMPONENTS.md` T108).
- [x] T045 (closed feat-parity-016: what it names is gone from `ui/src` and the 048 task it cites is ticked) [MOOT: a record of refusals against the retired file] [US6] D11.
- [x] T046 (closed feat-parity-016: 048 T054 is ticked) [SUPERSEDED by 048 T054] [US6] D12, the column collapse chevrons: both columns open from palette rows.

---

## Phase 8: Board, the launch modal, Agents and headers

- [x] T047 (closed feat-parity-016: what it names is gone from `ui/src` and the 048 task it cites is ticked) [MOOT: D:108-112's copy is the retired file's; the product's honest empty stays in 048 T036's empty-site table] C1, the empty board.
- [x] T048 (closed feat-parity-016: what it names is gone from `ui/src` and the 048 task it cites is ticked) [MOOT: each absence belongs to its spec (011, 005, 013, 010), and the panel goes with the last] C2, the absence panel.
- [x] T049 (closed feat-parity-016: 048 T060 is ticked) [SUPERSEDED by 048 T060] C3, the refused-drop sentence (`board.css` is deleted).
- [x] T050 (closed feat-parity-016: 048 T060 is ticked) [SUPERSEDED by 048 T060] C4, deadline and ports: the attention badge on the card (048 T060); the port line is spec 012 T034 and T035.
- [x] T051 (closed feat-parity-016: what it names is gone from `ui/src` and the 048 task it cites is ticked) [MOOT: `Kebab` is replaced by DropdownMenu at its readers, 048 T098] C5.
- [x] T052 (closed feat-parity-016: 048 T067 is ticked) [SUPERSEDED by 048 T067] C6, the launch modal frame; the cost row is spec 011's.
- [x] T053 (feat-parity-016) [UI: after 048 phase 4] C7. Failing tests in `ui/src/surfaces/board/board.dom.test.tsx`: `a_card_body_click_with_a_thread_opens_it_in_the_terminal`, `a_card_with_no_thread_is_selected_in_place`, `a_drag_or_the_menu_does_not_count_as_a_click`, `the_card_title_says_which_of_the_two_a_click_does`.
- [x] T054 (feat-parity-016: `openThread` and `clickWhy` on the card view, a Thread this window does not hold selects in place; the drag's trailing click is swallowed in `BoardColumns`) [UI: after 048 phase 4] C7. Implement in `ui/src/surfaces/board/BoardSurface.tsx` and `useBoard.ts` on the 048 card: read `task.thread_id`; set the active Thread and show the Terminal, or select the card. A waiting card keeps 048 T059's route to the request. T053 passes.
- [x] T055 (closed feat-parity-016: 048 T060 is ticked) [SUPERSEDED by 048 T060] C8, the Board header.
- [x] T056 (closed feat-parity-016: 048 T060 is ticked) [SUPERSEDED by 048 T060] B4, the card's state (`a_card_says_its_agents_state_in_a_glyph_and_a_word`; live border only while running, 048 T009).
- [x] T057 (closed feat-parity-016: 048 T059 is ticked) [SUPERSEDED by 048 T059] B6, the column count.
- [x] T058 (closed feat-parity-016: 048 T063 is ticked) [SUPERSEDED by 048 T063] E11, Agents (048 T062, T063).
- [x] T059 (closed feat-parity-016: 048 T060 is ticked) [SUPERSEDED by 048 T060] E12, panel surface headers (048 T060, T063, T073, T083).

---

## Phase 9: Components

- [x] T060 (closed feat-parity-016: what it names is gone from `ui/src` and the 048 task it cites is ticked) [MOOT: Glow's type scale is deleted with `base.css` (048 T105); 048 T107 writes the new scale] B1, the 13px rung.
- [x] T061 (closed feat-parity-016: 048 T067 is ticked) [SUPERSEDED by 048 T067] B2, the launch error banner.
- [x] T062 (closed feat-parity-016: what it names is gone from `ui/src` and the 048 task it cites is ticked) [MOOT: 048 composes on shadcn Card and deletes `design/glow/` (048 T098, T105)] B3, `Section` and `Row`.
- [x] T063 (closed feat-parity-016: what it names is gone from `ui/src` and the 048 task it cites is ticked) [MOOT: 048 bans gradients outside the logo (048 T009) and T098 replaces the gradient stroke] B5, the sparkline area gradient.
- [x] T064 (closed feat-parity-016: what it names is gone from `ui/src` and the 048 task it cites is ticked) [MOOT: spacing rungs of the retired scale] B7.
- [x] T065 (closed feat-parity-016: what it names is gone from `ui/src` and the 048 task it cites is ticked) [MOOT: fades follow shadcn and 048 T015's motion rule] B8.
- [x] T066 (closed feat-parity-016: 048 T071 is ticked) [SUPERSEDED by 048 T071] B9, diff rows.

---

## Phase 10: User Story 7 and systematic rows

- [x] T067 (closed feat-parity-016: what it names is gone from `ui/src` and the 048 task it cites is ticked) [MOOT: `Section.empty` dies with Glow; 048 T036's empty-site table holds every empty] [US7] F1.
- [x] T068 [UI: after 048 phase 8] F2. Failing test `ui/src/design/design-pack.test.ts`: `the_design_pack_digest_matches_the_line_in_design_md`, hashing `specs/048-redesign-shadcn/design/tervin-theme.css` and `design/screens/*.html` and failing when either moves without the line moving.
- [x] T069 [UI: after 048 phase 8] F2. Add the "design pack at <digest>" line to `docs/DESIGN.md` as 048 T107 rewrites it. T068 passes.
- [x] T070 (feat-parity-016: `WellColumn.tsx` and `wellc-probe.ts` were already deleted by spec 049, `16c465d2`, and `type-floor.test.ts` holds no exemption for them; `wellc.ts` is now the buffer reader `outputparse.ts` and `history.ts` import, so it stays; the paragraphs in `docs/PERFORMANCE.md` and `tests/e2e/well.e2e.ts` now say so) F3. Delete `ui/src/terminal/wellc.ts`, `WellColumn.tsx` and `wellc-probe.ts`; keep their measured numbers in `docs/PERFORMANCE.md`; drop their exemptions from `ui/src/design/type-floor.test.ts`; rewrite the paragraphs in `tests/e2e/well.e2e.ts` that describe them as present. Independent of 048.
- [x] T071 (closed feat-parity-016: 048 T101 is ticked) [SUPERSEDED by 048 T101] F3, `ui/src/surfaces/specs/Surface.tsx`.
- [x] T072 (closed feat-parity-016: what it names is gone from `ui/src` and the 048 task it cites is ticked) [MOOT: already written at `docs/research/2026-11-03-design-defects.md`; the file it reports on stops governing at 048 phase 8] F4.

---

## Phase 11: E4, the output trigger loop guard

- [x] T073 (fix-security-19: in `crates/tervin-app/tests/triggers_store.rs`, beside `a_trigger_acting_ten_times_a_minute_keeps_working`; the number is `block_engine::trigger::LOOP_GUARD_PER_MINUTE`, D:1449's 10, counted as each command is written or Thread launched rather than where `TriggerFired` is handled, because the renderer holds most matches back) Failing tests beside the `TriggerFired` handling in `crates/tervin-app/src/commands.rs`: `a_trigger_firing_more_than_the_guard_allows_in_a_minute_is_switched_off`, `the_switched_off_trigger_carries_a_problem_naming_the_count_and_the_minute`, `the_guard_never_switches_a_trigger_on`. Waits for 012's `LOOP_GUARD_PER_MINUTE`, so there is one number.
- [x] T074 (fix-security-19: `AppState::guard_dispatch` and `switch_off_tripped`, `Trigger::tripped`, `TriggerTrouble::LoopGuard`, the eleventh action refused as `trigger_withheld` with the guard's sentence, which the rail already says, an audit row; a project's trigger is held for the session instead) Implement: count dispatches per trigger id per minute where `BlockEvent::TriggerFired` is handled (`commands.rs:1463`); on a trip set `enabled = false` through the existing trigger save path and add a `TriggerProblem`. T073 passes.
- [x] T075 (fix-security-19: `ui/src/components/triggers.tripped.dom.test.tsx`, passing on the overlay as drawn today once the host lists the problem) Failing test then implementation in the Triggers overlay's dom test (`ui/src/components/Triggers.tsx`, as 048 T096 redraws it): `a_tripped_trigger_reads_off_with_its_problem`.

---

## Phase 12: Gates

- [ ] T076 (the coordinator gates the combined tree) `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files.
- [ ] T077 (the coordinator gates the combined tree) `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`ipc.registered.test.ts` for T031, `docs.cratemap.test.ts` for T035, `exports.reachable.test.ts` for T018 and T033).
- [ ] T078 (not done: needs a person at the window and a finger on the sensor) Real window, after 048 phase 6: Diagnostics with the daemon running, then killed (Connected only before, "Not reachable" after); the frames row while `yes | head -100000` runs and after 60 s idle; a Ledger check naming its head; a high-risk approval confirmed by Touch ID and its clause in Decisions. Write what was and was not seen.

---

## Dependencies and execution order

- T001 before every `[REVIEW]` task.
- Superseded and moot tasks close when their named 048 task lands; nothing here waits on them.
- US3: T016 first; T017, T018 after 048 phase 7; T019, T020 after T018 and 048 phase 4.
- US4: T023, T024 after T001; T027, T028 after T001; T025, T026 after T024, T028 and 048 phase 6.
- US5: T030, T031 after T001; T032, T033 after 048 phase 6; T034, T035 after T001; T036 after T035.
- C7: T053, T054 after 048 phase 4.
- F2: after 048 T107. F3's T070 any time.
- E4: after spec 012 T032.

## Parallel opportunities

- T023 (block-engine) beside T030 (tervin-app tests) beside T034 (hostlog).
- T070 beside everything.

## Implementation strategy

1. T070 now: dead code goes, with no dependency.
2. Review (T001), then the host halves: the chain head, Touch ID, `daemon_status`, the host log.
3. After 048 phase 6: the Decisions and Diagnostics claims.
4. After 048 phases 4 and 7: the card click, toasts (if T016 says yes), the tripped trigger.
5. After 048 phase 8: the design-pack digest. Gates.
