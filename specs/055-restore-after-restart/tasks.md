# Tasks: Restore after a restart

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required. Each test task comes before the implementation it proves, is named as a claim, and is watched failing first. A test about a pane runs a real xterm in jsdom with the Tauri boundary stubbed, as `ui/src/components/terminal-restore-copy.dom.test.tsx` already does and says in its header. A test about the seal runs against a real Keychain item in a throwaway file keychain and reads the real database file as bytes.

**Gate**: the tasks marked `[BLOCKED: review owed …]` wait on a read-only review of the brief named, which the coordinating session runs (`codex exec --sandbox read-only`, as decided on 2026-11-14). A brief's verdict is GO or NO-GO for starting code; a NO-GO's findings are answered in plan.md before the task is unblocked.

**Merge order**: T008 (the checkpoint) does not reach `main` before T011 (the seal), so that the owner's decision is in force the first time a row is written every 30 seconds (plan.md, "Merge order").

## Format: `[ID] [Story] Description`

---

## Phase 1: Nothing restorable is dropped (US1, US6)

- [x] T001 [US1] Failing tests in `ui/src/lib/session.test.ts`: "keeps a pane an agent was seen in, and names the session it saw" (the pane comes back, its `agentSession` survives the file and reaches the planned pane, and the planned pane carries no `threadId`), and "names no session it could not have written into a terminal safely" (an escape sequence, a space, 129 characters, an escaped runtime id or a missing id are not saved; a non-token read from disk is not read). The four tests that used an observed agent as the pane a snapshot leaves out now use a tmux control-mode pane, which still is: "leaves out a tmux control-mode pane", "drops a tab whose every pane is unrestorable rather than saving it empty", "never references a pane it does not carry", "falls back to a real pane when the active one is not restorable", and the zoom half of `a_zoom_is_saved_and_comes_back_on_the_same_pane`. **Watched failing, 2026-11-17:** both new tests failed on the pane being absent from the snapshot.
- [x] T002 [US1] `buildSnapshot` keeps every pane but a tmux control-mode pane and records `agentSession` from the pane's Thread through `agentToken`; `parseSnapshot` reads it through the same test. `ThreadView.resumeId` is written by `observeThread` from `ObservedThread.resume_id`. T001 passes.
- [x] T003 [US1] `ui/src/lib/layouts.ts`: `agentSession` is classified `dropped` in `COMMITTED_PANE_FIELDS` (a committed file carrying one has it named and not opened), and `fromWorkspace` builds its snapshot without the Threads, so a layout names no session. Tests in `ui/src/lib/layouts.test.ts`: `saves_a_pane_an_agent_was_seen_in_as_the_shell_it_was_and_names_no_session` (new; **watched failing** with the strip reverted, then restored), `saves_nothing_for_a_pane_that_could_not_be_reopened` (now on a tmux pane), and `every_saved_pane_field_is_classified_for_a_committed_file`, `a_committed_layout_cannot_choose_what_runs` and `every_forbidden_field_is_named_even_when_its_value_would_not_parse`, each with `agentSession` added to its fixture. This touches the committed-layout path spec 051 had reviewed; it only drops one more field there.

---

## Phase 2: A restored pane says what it is (US1, US4, US6)

- [x] T004 [US1] Failing tests in `ui/src/components/terminal-restore-copy.dom.test.tsx`, describe "A pane restored with a new shell after a restart": `says_it_is_a_new_shell_with_the_time_it_started_under_the_unchanged_line`, `says_it_is_a_new_shell_even_when_nothing_was_saved_for_it`, `says_a_program_was_started_again_rather_than_calling_it_a_shell`, `draws_no_new_shell_line_on_a_pane_a_supervisor_handed_back`, `draws_restored_output_faint_even_where_it_reset_its_own_colours`, `names_the_claude_code_session_seen_in_the_pane_and_the_command_that_continues_it`, `names_another_agents_session_without_a_command_nobody_has_observed`, `says_nothing_about_an_agent_in_a_pane_a_supervisor_handed_back`. The time is checked against the real clock (the minute the test began or the minute it was read in): a faked `Date` stops jsdom's animation frames and no pane starts. The block uses pane ids of its own because the file's last earlier test leaves `pane_gone` mid-move. **Watched failing, 2026-11-17:** each failed on its line being absent.
- [x] T005 [US1] `faintRestored`, `newShellBanner` and `restoredAgentBanner` in `ui/src/components/TerminalPane.tsx`, written by `restoreScrollback` on the path where no supervisor handed the pane back; `Pane.restoredAgent` set by `restoreSession`. `replayedBanner` is unchanged, so `keeps_the_old_line_word_for_word_for_a_pane_that_could_not_be_taken_back` and both e2e files' copies of the sentence still hold. T004 passes. **The faint claim watched failing on its own:** with dim written only in front of the output, `PLAINWORD` (after an `ESC[0m`) was not faint; restored.
- [ ] T006 [US1] Real window, `tests/e2e/persistence.e2e.ts`: a pane in which a script prints Claude Code's `OSC 777;notify;warp://cli-agent` notification, a relaunch with no daemon, and the pane back in its directory with the agent line and the new-shell line. **Not run**: needs `pnpm e2e:build` and the real window, which this session did not drive.

---

## Phase 3: Output is saved while it flows (US2)

- [x] T007 [US2] Failing tests in `ui/src/components/terminal-restore-copy.dom.test.tsx`, describe "The checkpoint": `saves_output_written_since_the_last_checkpoint_without_a_layout_change`, `does_not_rewrite_a_pane_that_wrote_nothing_since_the_last_checkpoint`, `saves_nothing_for_a_pane_at_a_password_prompt`. The real pane and the real store's `saveSession`; `scrollback_save` is the boundary. **Watched failing, 2026-11-17:** `checkpointSerialiser is not a function`.
- [x] T008 [US2] `outputSinceCheckpoint` and `checkpointSerialiser` in `TerminalPane.tsx`, marked from the spawn's and the attach's output callbacks; `CHECKPOINT_MS = 30_000` and its timer in `ui/src/App.tsx`, running while restore is on. T007 passes. **Not held by a test:** the timer line itself; `checkpointSerialiser` and `saveSession` are.
- [ ] T009 [US2] An unclean exit, observed: in the real window, print a marker in a pane, wait past 30 s with no layout change, `kill -9` the app (no `pagehide`, no hide event), relaunch, and see the marker. **Not run.**
- [ ] T010 Measure how long `serialisePane` takes for a full 2,000-line pane in the release build on this machine, and write the figure into plan.md beside FR-005. **Not done**; the checkpoint's cost on the window's thread is unmeasured until then.

---

## Phase 4: The seal (US3) — blocked

- [ ] T011 [US3] [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-055-review-brief-keychain.txt; the coordinating session runs it] `crates/tervin-app/src/scrollback_seal.rs`: the key's lifecycle (mint, read once per run, missing, refused, deleted when restore is switched off) and AES-256-GCM through `ring`; `save_scrollback` seals after its password-prompt refusal; `security-framework` added and `cargo deny` run; the module named in `docs/ARCHITECTURE.md` (`docs.cratemap.test.ts`). Tests first, against a throwaway file keychain: `a_saved_screen_is_in_no_file_on_disk_in_plaintext`, `a_row_moved_to_another_pane_does_not_open`, `a_deleted_key_makes_its_rows_unreadable_and_says_so`, `a_refused_key_keeps_the_rows_and_saves_nothing_this_run`, `switching_restore_off_deletes_the_key`.
- [ ] T012 [US3] [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-055-review-brief-sqlite-schema.txt; the coordinating session runs it] `pane_scrollback_sealed`, schema 3 and its step (or the alternative the review picks), the store's sealed API, and the existing schema tests moved in the same commit.
- [ ] T013 [US3] [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-055-review-brief-keychain.txt; the coordinating session runs it] In T011's commit: SECURITY.md:768-782, the `keychain` row in `crates/tervin-app/src/macos.rs:448-456`, `docs/AGENTS.md:267-268` and `restoreClaim`'s storage sentence (`ui/src/lib/session.ts:71-73`) say what is now true.

---

## Phase 5: The resume and the saved time (US4 AS3, US5) — blocked

- [ ] T014 [US4] [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-055-review-brief-ipc.txt; the coordinating session runs it] `scrollback_load` answers `{ body, saved_at, unreadable }`; the pane's line names the row's own saved time, and a row that could not be opened is said once in the pane (US3 AS3, AS4).
- [ ] T015 [US5] [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-055-review-brief-ipc.txt; the coordinating session runs it] `Thread.profile_id`; `thread_resume` and `register_resumed_thread`, with `start_thread_agent` split so only a launch places a worktree; its first `invoke()` caller in the same commit (`ipc.registered.test.ts`). Tests first, in `crates/tervin-app/tests/`: `a_resumed_thread_keeps_its_id_its_directory_and_its_record`, `a_thread_whose_runtime_cannot_resume_is_refused_with_the_runtimes_reason`, `a_thread_whose_directory_is_gone_is_not_resumed_elsewhere`, `a_resumed_thread_is_sent_nothing_until_the_person_types` (Codex test peer over a real pipe; the real `claude` and `codex` where installed, returning early and saying so where not).
- [ ] T016 [US5] [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-055-review-brief-ipc.txt; the coordinating session runs it] `SessionSnapshot.threads`; the window resumes exactly those after `loadRecentThreads`; the Deck row reads "resuming" until answered; a mid-turn Thread's timeline line. Dom tests in `ui/src/surfaces/agents/`.
- [ ] T017 [US1] [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-055-review-brief-ipc.txt; the coordinating session runs it] `booted_at`, and "after this Mac restarted at HH:MM" where the boot is later than the snapshot.

---

## Phase 6: Owner and gates

- [ ] T018 Owner: Q1 (the Keychain item's access), Q2 (an agent seen in a pane), Q3 (open at login), Q4 (sealing the layout), Q5 (the interval). Each has a default the tasks above build on.
- [x] T019 The four gates, one at a time, at `859137b8`, 2026-11-17: `cargo test --workspace --no-fail-fast`, 110 test binaries, 3,287 passed, 0 failed, 2 ignored (this spec changes no Rust); `pnpm exec vitest run --maxWorkers=4`, 384 files, 5,417 tests passed; `pnpm lint`, no warnings; `pnpm typecheck`, both projects clean. The e2e suite was not run.
