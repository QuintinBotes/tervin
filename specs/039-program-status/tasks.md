# Tasks: Program status (OSC 7501)

**Input**: Design documents from `specs/039-program-status/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md). `research.md` does not exist yet: T001
to T006 write it, and nothing after Phase 1 starts without it.

**Tests**: required. A test task comes before the task it proves and must be seen failing first.
Every test is named as a claim. A test needing `/bin/sh` or `printf` on a real PTY returns early
with the reason where a PTY cannot be opened.

**The wire format is not in this file.** "Working", "blocked", "finished", "failed" and "idle" are
the spec's working vocabulary. Wherever a task says `<state>`, the name, the spelling and the count
come from `research.md`. A task that would need a byte this file does not give is waiting on T001.

**Gate**: as planned, no task changes a protected area (plan.md, "Protected areas"), so there is no
`[REVIEW]` task. T004 and T025 are tripwires: if either finds that a query must be answered, a
Tauri command added or reshaped, or a shell hook touched, work stops there, a brief is written, and
`codex exec --sandbox read-only - < <brief>` is run before any such change.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: US1 to US3 from spec.md
- **[BLOCKED: owner]**: an owner decision, with the default the plan builds on

---

## Phase 1: Research (blocks everything)

- [ ] T001 Fetch kitty's published protocol document for OSC 7501 (the Program Status Protocol, which the road-to-standard survey says shipped in kitty 0.50.0) from kitty's own documentation site, and write `specs/039-program-status/research.md` with: the exact URL fetched, the date read, the kitty version the page states, and the grammar quoted from the page (the introducer, the separators, each state's spelling, any numeric or text field and its range, the terminator forms). Do not reconstruct any of it from memory or from this spec. If no such page exists, or it does not define OSC 7501, write that with the URLs tried and stop: every task below is then blocked, and spec.md's Assumptions are corrected to say what was found.
- [ ] T002 In `research.md`, cross-check against a second primary source if one exists (libghostty's parser, which the survey says reads it in 1.4.0): URL, date, and every point where the two disagree. A disagreement is recorded, not resolved by preference; the parser follows kitty's document (FR-001) and the difference becomes a test that pins which was chosen.
- [ ] T003 In `research.md`, write the state table the parser is built from: one row per state the document defines, with its wire spelling, the Rust variant name, whether it carries a field, and which row (if any) means "blocked on input". The count of rows is the number SC-001 holds the variant count to. Say plainly if the document's states are not the five this spec guessed.
- [ ] T004 In `research.md`, answer whether the protocol defines a query a terminal is expected to answer. If it does: record what the answer would disclose, and that Tervin answers none (spec, Edge Cases; plan.md Q5). Answering is not built here. If the document makes an unanswered query a fault that breaks a conforming program, stop and write a brief: an answer is a `TerminalQuery` written back to a program, possibly on a remote host, and is a separate change with its own adversarial review.
- [ ] T005 In `research.md`, answer whether a report carries text. If it does: decide between drawing it through the host's existing cleaner (`clean` in `crates/tervin-app/src/macos.rs`, spec 036 FR-004: controls and bidi overrides removed, line breaks to spaces, capped) and not drawing it, and write the cap with its reason. If it does not: say so, and T022 and T034 are dropped.
- [ ] T006 In `research.md`, answer the two shape questions the spec left open: whether one report can be split across several sequences (plan.md Q6: an accumulator beside `osc99`, or none), and whether a report is a standing state replaced by the next or an event (plan.md Q7). If it is an event stream, rewrite spec.md's US2 and FR-006 and this file's Phase 5 before any UI task starts. Also record how a program withdraws a report, which decides what "clear" is on the wire.

**Checkpoint**: the grammar is on record with its source and date. Nothing below is written from the spec's vocabulary.

---

## Phase 2: Owner decisions (none blocks; each has a default)

- [ ] T007 [BLOCKED: owner] [US3] Does a blocked report keep the ring after the pane has been visited and left? Default built on: yes, while the claim stands, because the program is still waiting; a bell clears on a visit because it is an event.
- [ ] T008 [BLOCKED: owner] [US3] May a blocked report raise the opt-in program banner of spec 036 US4? Default built on: no; this feature raises no macOS banner.
- [ ] T009 [BLOCKED: owner] [US2] The words for each state, and the tab sentence. Default built on: the tab sentence is "A program in this tab says it is waiting for input"; each state is one plain word taken from the document's own name for it, followed by "reported by the program".
- [ ] T010 [BLOCKED: owner] Should Tervin's own adapters emit the sequence for agents they host? Default built on: no; Tervin knows those states first-hand and draws them as its own.

---

## Phase 3: Foundational (blocks every story)

- [ ] T011 Failing test in `crates/terminal-core/tests/daemon_server.rs`, a real `Supervisor` on a real socket, in the shape of `an_app_from_the_protocol_2_release_is_refused_not_half_understood`: `an_app_from_the_release_before_program_status_is_refused_not_half_understood` (a `Hello` with the current `PROTOCOL_VERSION` minus one is refused, and the reason names both numbers). Named for the change and not the number, because spec 037 US7.3 also steps the version and whichever lands second takes the next one.
- [ ] T012 Failing unit test in `crates/terminal-core/src/daemon/protocol.rs`'s tests (or beside the existing frame round-trip tests): `a_chunk_carrying_a_program_status_round_trips_through_a_frame`, which encodes a `PtyChunk` whose signals hold a `ShellSignal::ProgramStatus` and decodes it to an equal value. Depends on T003 for the variant used.
- [ ] T013 Add the type and step the version, with no parser yet: in `crates/terminal-core/src/signals.rs`, `ShellSignal::ProgramStatus { status: ProgramStatus }` and `pub enum ProgramStatus` with exactly the variants of T003's table, `#[serde(tag = "state", rename_all = "snake_case")]` as `ProgressState` has, and a doc comment on each variant quoting its wire spelling; no catch-all variant and no `Unknown`. In `crates/terminal-core/src/daemon/protocol.rs`, `PROTOCOL_VERSION` rises by one with its paragraph in the constant's comment, in the words the version 3 paragraph uses. In `crates/block-engine/src/builder.rs`, one arm beside `ShellSignal::Progress { .. } => {}` with the reason written: the status is read off the live chunk by the host, because the alternate screen pauses Block capture. T011 and T012 pass; `cargo test -p terminal-core -p block-engine` passes; the skew tests in `crates/tervin-app/tests/daemon_lifecycle.rs` and `daemon_failure_modes.rs` pass on the new number.
- [ ] T014 [P] `docs/ARCHITECTURE.md` (the daemon and its protocol): one sentence saying the version rose for program status and why a new signal variant always costs a version. Same commit as T013. Run `pnpm exec vitest run --maxWorkers=4 ui/src/lib/docs.cratemap.test.ts ui/src/lib/docs.evidence.test.ts`.

**Checkpoint**: the vocabulary exists and both ends of the daemon agree on it. Nothing parses yet.

---

## Phase 4: User Story 1 - A status report is parsed, or refused whole (P1)

**Goal**: every state the document defines parses to its own variant; anything else yields no signal.

**Independent Test**: `cargo test -p terminal-core` passes the tests below, the round-trip ones through a real PTY and `/bin/sh`.

All of T015 to T023 depend on T001 to T006.

- [ ] T015 [P] [US1] Failing unit tests in the `mod tests` of `crates/terminal-core/src/signals.rs`, beside the OSC 9;4 tests: `each_state_the_protocol_defines_parses_to_its_own_variant` (one row per row of T003's table, built from the bytes `research.md` quotes); `the_variant_count_equals_the_states_the_document_defines` (SC-001: a constant array of every `ProgramStatus` variant, its length asserted against the table's count, with a match that fails to compile when a variant is added without a row).
- [ ] T016 [P] [US1] Failing unit tests in the same file: `a_state_this_build_does_not_model_is_refused_and_not_guessed` (a well-formed report naming a state not in the table yields `None`); `a_malformed_status_report_yields_no_signal` (an empty payload, a missing separator, bytes that are not UTF-8, a trailing field the grammar does not allow); `an_out_of_range_value_is_refused_whole_and_never_clamped` (only if T003 found a numeric field; dropped otherwise, with a line here saying why).
- [ ] T017 [US1] Failing tests in `crates/terminal-core/tests/pty_roundtrip.rs`, a real PTY running `/bin/sh -c "printf …"` with the bytes from `research.md`: `every_state_the_protocol_defines_survives_a_real_terminal` (one report per state; one `ShellSignal::ProgramStatus` each, in order); `a_status_report_split_across_two_reads_yields_one_signal` (the sequence written in two `printf` calls with a pause between, as the OSC 133 split tests do; one signal, positioned by `ChunkAssembler` with a `start` and an `end` as every other is); `a_status_report_leaves_the_bytes_around_it_untouched` (text before and after arrives byte for byte, and the report's own bytes are still in the chunk for the renderer: the scanner is non-destructive).
- [ ] T018 [P] [US1] Failing test in `crates/terminal-core/tests/pty_roundtrip.rs`, using a helper added to `crates/terminal-core/tests/harness/mod.rs` beside the last-progress one: `the_last_status_in_a_chunk_is_the_one_that_stands` (three reports written in one `printf`; the helper returns the third).
- [ ] T019 [US1] Implement `parse_osc7501` in `crates/terminal-core/src/signals.rs` and the `"7501" => parse_osc7501(rest)` arm in `parse`, from `research.md` and nothing else. Beside the function, a `VERIFIED_AGAINST`-style note (FR-001): the URL, the date read, the kitty version on the page. `None` for a malformed report, an unknown state and an out-of-range value; nothing clamped, nothing defaulted (FR-003). The module doc at the top of the file gains the sequence in its list. T015 to T018 pass.
- [ ] T020 [US1] Only if T006 found that one report can span several sequences: failing tests first in `crates/terminal-core/src/signals.rs`, in the shape of the `Osc99Accumulator` tests (`a_status_split_across_sequences_is_one_signal_at_its_last_part`, `more_open_reports_than_the_bound_evicts_none_silently`, `a_report_past_the_byte_bound_is_refused_whole_to_its_last_part`), then an accumulator owned by `ChunkAssembler` in `crates/terminal-core/src/pty.rs` beside `osc99`, kept across `take`, bounded by two constants that each carry their reason (FR-004). If T006 found no splitting, this task is closed with that sentence and no code.
- [ ] T021 [P] [US1] Failing test in `crates/terminal-core/tests/pty_roundtrip.rs` (or `daemon_server.rs`, wherever replay is already tested): `a_status_in_replayed_bytes_is_carried_as_bytes_and_marked_as_replay` (US1 AS4, the `terminal-core` half: a chunk replayed from a supervisor is distinguishable from a live one, which is what lets the host announce nothing from it). If the existing replay test already proves the distinction for every signal, add the status to its fixture and nothing else.
- [ ] T022 [US1] Only if T005 found that a report carries text and decided to draw it: failing unit test in `crates/terminal-core/src/signals.rs`, `text_in_a_status_report_is_kept_as_the_program_wrote_it_for_the_host_to_clean` (the parser does not clean; it bounds), then the field on the variant and its byte cap as a constant with its reason. Dropped, with a line here, if T005 said no text or not drawn.
- [ ] T023 [US1] `cargo test -p terminal-core -p block-engine --no-fail-fast`, `cargo fmt`, `cargo clippy -p terminal-core --all-targets`. Commit US1 with T013: the message names `research.md`'s URL and date, and says the sequences in the tests were printed by the tests and not observed from a program.

**Checkpoint**: US1 is complete and testable alone. Nothing is drawn yet.

---

## Phase 5: User Story 2 - The pane and its tab show the status as the program's own claim (P1)

**Goal**: the status is on the pane head, the tab and the accessible name, always with "reported by the program", and goes when the process does.

**Independent Test**: `pnpm exec vitest run --maxWorkers=4 ui/src/app.programstatus.dom.test.tsx`.

- [ ] T024 [US2] The host: in the PTY sink in `crates/tervin-app/src/commands.rs`, beside the read of the last `ShellSignal::Progress` and after the early return for replayed bytes, read the last `ShellSignal::ProgramStatus` in the chunk and `app.emit("pane://program-status", { paneId, status })`. The comment says what the progress one says: live only by position, last one only, JSON because it is a parsed signal and not terminal bytes. **No test of its own**: the sink needs an `AppHandle`, and `pane://progress` has none either. What holds it is T018 (which signal is last), T021 (replay is distinguishable) and T026 (what the UI does with the event); the line between is written as unverified until T046.
- [ ] T025 [US2] Tripwire, no code: confirm after T024 that no `#[tauri::command]` was added, removed or reshaped (`git diff -- crates/tervin-app/src/lib.rs` shows no change to `generate_handler![…]`, and `pnpm exec vitest run --maxWorkers=4 ui/src/lib/ipc.registered.test.ts` passes), and that nothing under `crates/shell-integration/` changed. If either is false, stop: write a brief, run the adversarial review, and only then go on (FR-005, FR-009).
- [ ] T026 [US2] Failing DOM tests in a new `ui/src/app.programstatus.dom.test.tsx`, in the shape of `ui/src/app.progress.dom.test.tsx` (the real `App` through `app.harness.tsx`, events delivered through the harness's `emit`): `a_reported_status_is_drawn_with_the_words_reported_by_the_program` (pane head and tab, for the working state); `every_reported_state_is_drawn_in_words` (one case per row of T003's table); `a_report_named_for_another_pane_changes_nothing_here`; `the_status_goes_when_the_process_ends` (after `pane://exited`); `a_lost_supervisor_removes_the_status_and_says_nothing_finished` (after `pane://supervisor-lost`: no status, and no text on the pane or tab containing the finished state's word); `a_report_withdrawn_by_the_program_removes_the_label` (the clear form from T006).
- [ ] T027 [P] [US2] Failing DOM tests in the same file: `a_reported_status_changes_no_thread_state` (SC-004: with a Thread attached to the pane, deliver every state in turn; the `ThreadView`, the Agents surface's row and the top bar's waiting count are deep-equal to a run with no reports); `a_reported_failure_is_stated_in_words_and_not_by_colour_alone` (the failed state has a word and a glyph); `a_screen_reader_entering_the_pane_hears_the_state_and_who_reported_it` (the pane's accessible name holds the state word and the provenance words).
- [ ] T028 [P] [US2] Failing store tests in `ui/src/lib/` beside the store's existing unit tests (a new `store.programstatus.test.ts`): `the_same_report_arriving_again_returns_the_same_state` (no re-render on a repeat, as `setPaneProgress` does); `a_status_is_held_only_while_the_claim_stands` (set, clear, exited, supervisor lost).
- [ ] T029 [US2] Implement the types and the store: `ProgramStatus` and `PaneProgramStatusEvent` in `ui/src/lib/api.ts` beside `PaneProgressEvent`, their union written from T003's table; in `ui/src/lib/store.ts`, `Pane.programStatus?` with a doc comment saying it is the program's own claim, `setPaneProgramStatus(paneId, status | null)`, and the field dropped in `markPaneExited` and in the supervisor-lost setter exactly where `progress` is dropped (FR-006). T028 passes. `ui/src/lib/exports.reachable.test.ts` stays green: every new export is read outside its module by T030.
- [ ] T030 [US2] Implement the listener in `ui/src/components/TerminalPane.tsx` beside the `pane://progress` one, with its unlisten beside `progressUnlisten`: ignore a payload whose `paneId` is not `handles.backendPaneId`; the clear form lands as removal, not as a state.
- [ ] T031 [US2] Implement the words: in `ui/src/lib/strings.ts`, one provenance string, "reported by the program", read by the pane head, the tab and the accessible name (FR-007), plus one word per state from T009's default. No string says "local", "Tervin" or "confirmed". No string for a state the table does not have.
- [ ] T032 [US2] Implement the drawing: the pane head's label in `ui/src/components/TerminalPane.tsx` where the pane's progress label is drawn; the tab's label in `ui/src/App.tsx` beside `const progress = panes.map(…).find(Boolean)`, with the same one-slot rule (the first pane in the tab to hold a status); the accessible name in `ui/src/components/PaneTree.tsx` beside the `-waiting` name. A glyph and a word for every state; 12px or larger. T026 and T027 pass.
- [ ] T033 [US2] Failing tests then styles (FR-010). In `ui/src/design/chrome.test.ts` and `ui/src/design/motion.test.ts`, confirm the existing claims read the new selectors, and add to the DOM file `no_glow_and_no_loop_is_drawn_for_a_report_that_is_not_working` (the idle and finished states carry no class or attribute that a glow or animation selector matches). Then the selectors, in the stylesheet that styles the pane's progress label: gradient, glow or a loop only under the working state's attribute. `a_gradient_a_glow_or_a_blur_appears_only_under_a_live_state_selector`, `a_loop_runs_only_on_something_live` and `nothing_that_runs_once_is_timed_longer_than_the_ceiling` pass.
- [ ] T034 [US2] Only if T005 decided report text is drawn: failing test first in `crates/tervin-app/src/macos.rs`'s tests or beside `clean`, `text_from_a_status_report_is_cleaned_before_it_leaves_the_host` (an escape, a bidi override and a line break in the text do not reach the event's payload), then T024 passes the text through `clean` before emitting, and the UI draws it after the state word and before the provenance words. A DOM test in `ui/src/app.programstatus.dom.test.tsx`: `text_a_program_reports_never_reads_as_tervins_own`. Dropped, with a line here, otherwise.
- [ ] T035 [P] [US2] Failing test then code for what a report must not touch (FR-009), in the `mod tests` of `crates/block-engine/src/builder.rs`: `a_program_status_makes_no_block_event_and_changes_no_block` (feed a `BlockBuilder` a command, a status report, and the command's end; the events and the Block are equal to a run without the report). T013's arm is what makes it pass.
- [ ] T036 [US2] `pnpm exec vitest run --maxWorkers=4 ui/src/app.programstatus.dom.test.tsx ui/src/app.progress.dom.test.tsx ui/src/components/terminal-supervisor-lost.dom.test.tsx ui/src/surfaces/debug/debug.log.dom.test.tsx`, `pnpm typecheck`, `pnpm lint`. The debug log test is in the list because it names `pane://progress`; if it enumerates pane events, the new one joins the enumeration in this commit.

**Checkpoint**: US1 and US2 together are the feature a person can see. US3 is separable.

---

## Phase 6: User Story 3 - A program that says it is blocked on input is a pane that wants you (P2)

**Goal**: a blocked report rings the pane, marks the tab with its own sentence, and is reached by ⌥⌘U; all three read one derivation.

**Independent Test**: `pnpm exec vitest run --maxWorkers=4 ui/src/app.attention.dom.test.tsx`.

Depends on T003 naming which state, if any, means "blocked on input". If the document has no such
state, this phase is closed with that sentence and US3 is struck from spec.md.

- [ ] T037 [US3] Failing DOM tests in a fifth `describe` block of `ui/src/app.attention.dom.test.tsx`, "a program reporting it is blocked": `a_pane_whose_program_reports_blocked_is_ringed_and_reached_by_the_chord` (an unfocused pane; `data-wants-you` is set, the tab marker shows, `pane.focus.waiting` moves the keyboard there); `a_blocked_report_withdrawn_by_the_program_removes_the_ring` (the program then reports working; the ring goes with no visit); `the_ring_the_tab_marker_and_the_chord_agree_on_a_blocked_pane` (SC-003: for a tab with one blocked pane, one belled pane and one idle pane, the set of ringed panes, the set the chord visits, and the tabs marked are the same set); `draws_no_ring_on_the_pane_with_the_keyboard_while_its_program_is_blocked`; `a_blocked_pane_is_ringed_again_after_it_is_visited_and_left` (T007's default); `a_blocked_program_that_is_killed_takes_its_ring_with_it`.
- [ ] T038 [P] [US3] Failing DOM tests in the same block: `the_tab_says_a_program_in_it_is_waiting_for_input_and_not_the_bells_sentence` (US3 AS3: the marker's `title` and accessible name are the new sentence, distinct from the bell's and the Thread's); `names_all_three_when_the_tab_holds_a_bell_a_waiting_thread_and_a_blocked_program`; `a_blocked_report_raises_no_banner` (US3 AS4, T008's default: no `notify` invoke is made by the UI for it). In `crates/tervin-app/tests/notification_policy.rs`: `a_program_status_is_never_a_reason_for_a_banner` (the policy function has no input a status can reach; if that is true by construction, the test asserts the construction and says so).
- [ ] T039 [US3] Implement the one clause in `paneWantsYou` in `ui/src/lib/store.ts` (FR-008): the pane's standing status is the blocked variant. Its doc comment gains the third source. `nextPaneWantingYou` is unchanged because it reads `paneWantsYou`. No visit clears the status (T007).
- [ ] T040 [US3] Implement the tab marker's matching clause in `ui/src/App.tsx`, beside `anyBell` and `anyThreadWaiting`: `anyProgramBlocked`, its own glyph, and the sentence from T009 in `ui/src/lib/strings.ts`. The comment above `anyThreadWaiting` ("The other half of `paneWantsYou`") is corrected to say there are three. T037 and T038 pass; every existing case in `app.attention.dom.test.tsx` passes unchanged.
- [ ] T041 [US3] Implement the pane's spoken name in `ui/src/components/PaneTree.tsx`: the `-waiting` name already added while `paneWantsYou` is true now also covers a blocked program, and says which: "a program here says it is waiting for input". Test first in the same block: `adds_the_programs_claim_to_the_panes_spoken_name_only_while_it_stands`.

**Checkpoint**: all three stories done.

---

## Phase 7: Polish, documents and gates

- [ ] T042 [P] `docs/INDICATION.md`: beside the OSC 9;4 paragraphs, what a program status is, that it is the program's claim, and FR-011's sentence, "Tervin shows what a program reports about itself and cannot confirm it". No capability or Settings row is added (plan.md finding 5); if one is added later, the sentence goes on it. `docs/ACCESSIBILITY.md`: what the pane's name and the tab marker say for a reported status. Every test name cited exists (`ui/src/lib/docs.evidence.test.ts`).
- [ ] T043 [P] `docs/ARCHITECTURE.md`: in the terminal's section on signals, one paragraph: OSC 7501 is parsed in `signals.rs`, read off the live chunk by the host for the reason progress is, emitted as `pane://program-status`, and changes nothing in the Block engine, the rules engine or a Thread. `.warden/requirements.yaml`: one requirement per story naming the test that holds it.
- [ ] T044 SC-002, a property over the whole path: failing test first in `crates/terminal-core/src/signals.rs`, `no_payload_produces_a_state_the_payload_did_not_spell` (for every byte string in a table of near-misses built from `research.md`, such as each state's spelling with one byte changed, upper-cased, truncated, or doubled, the result is `None` or exactly the state spelled). Passes on T019 as written or shows where it guessed.
- [ ] T045 `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` run with `bash`, then the four gates with counts recorded in the commit message: `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`.
- [ ] T046 Run it in the real application: rebuild the daemon binary on PATH (the protocol number changed; `tervin daemon status` shows the new one), `pnpm app`, and in a real pane print each state with `printf` using the bytes from `research.md`: the label and its provenance words on the pane and the tab; a blocked report in an unfocused pane rings it and ⌥⌘U goes there; `exit` removes it; the same inside `vim`'s alternate screen (`:!printf …`); the same over `ssh localhost` if it is available. Write what was seen in the commit message. Anything not driven is written as not verified in `docs/superpowers/TODO.md`.
- [ ] T047 Write what is not claimed, in `docs/superpowers/TODO.md` and at the foot of `spec.md`: no program on this machine is known to emit OSC 7501, so every test printed the sequence itself and "observed from a real program" is unmade; whatever T002 found the two sources disagree on; the query form, if T004 found one, is unanswered; the host's emit line has no test of its own.
- [ ] T048 Update `spec.md`'s status line (plan and tasks exist; what is built), correct its Context where plan.md found drift (the `paneWantsYou` line numbers, the listener's file, the protocol step, the `block-engine` arm), and add a row for this spec to `docs/superpowers/plans/2026-11-14-open-work-issues.md` if anything is left open.

---

## Dependencies and execution order

- T001 before everything. T002 to T006 before Phase 4. T003 before T012, T013, T015, T026, T029, T037.
- T007 to T010 are owner decisions with defaults; none blocks. An answer that differs changes T037 and T039 (T007), T038 (T008), T031 and T040 (T009).
- Phase 3: T011 and T012 before T013. T013 before every parser and UI task.
- US1: T015 to T018 before T019. T020 and T022 only if `research.md` says so.
- US2 depends on US1's type (T013), not on its parser: the DOM tests deliver the event themselves. T024 depends on T019 for anything to arrive in the real app. T026 to T028 before T029 to T033.
- US3 depends on T029 (the field) and T003 (which state is blocked). T037 and T038 before T039 to T041.
- T046 after everything else in the tree.
- Other specs: spec 037 US7.3 steps the same `PROTOCOL_VERSION`; coordinate the number. `ui/src/app.attention.dom.test.tsx`, `ui/src/lib/store.ts`, `ui/src/App.tsx` and `ui/src/components/PaneTree.tsx` hold uncommitted spec 036 work; land that first or stage by hunk.

## Parallel opportunities

- T015 and T016 (same file, different tests, one author) beside T017 and T018 (`pty_roundtrip.rs`, `harness/mod.rs`).
- T026 to T028 (three test groups) beside T024 (`commands.rs`).
- T035 (`block-engine`) beside any UI task.
- T042 and T043 (documents) beside T044.

```text
Agent A: T011 to T023 (terminal-core, block-engine)
Agent B: T026 to T033 once T013 has landed (ui/src), then T037 to T041
```

## Implementation strategy

1. Research: T001 to T006. The feature may end here, honestly, if the document is not what the survey said.
2. MVP: Phase 3 and US1 (T011 to T023). A parsed signal with no drawing is shippable and claims nothing.
3. The claim on screen: US2 (T024 to T036).
4. Attention: US3 (T037 to T041).
5. Phase 7.

Commit per story. The consistency tests that bind a commit: `docs.evidence.test.ts` for any
document that cites a test, `exports.reachable.test.ts` for T029, `chrome.test.ts` and
`motion.test.ts` for T033, `ipc.registered.test.ts` must stay green throughout (T025), and the
daemon skew tests for T013.
