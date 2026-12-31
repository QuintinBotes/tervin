# Tasks: Review Voice inside Tervin

**Input**: [plan.md](plan.md), [spec.md](spec.md), [review-gate.md](review-gate.md), [reviews/](reviews/)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and is watched failing first.

**2026-12-22, round 4**: the owner lifted the round cap. US6, US1 and US2 are built on
`feat-review-voice-020`; `reviews/round4.md` is the review of what was built and what was done with
each finding. The paragraph "Gate" below is the history of the first three rounds.

**Contract**: review-voice **1.30.0** since 2026-12-22 (the installed copy every test runs). Before that 1.27.0, read on 2026-11-19 from
`~/.claude-work/plugins/cache/review-voice/review-voice/1.27.0/` (plan, "The contract, pinned to
1.27.0"). It replaced 1.25.0, which these tasks were written against on 2026-11-15. A flag, field or
exit code not listed there is not used by any task below.

**Gate**: T003 wrote `review-gate.md` and ran the review (read-only Codex, `codex exec --sandbox
read-only`, allowed by the owner on 2026-11-14) in three rounds on 2026-11-19. Round 1 found NO-GO for
all five commands and took the branch review (E), `feedback` (C) and `explain` (D) out; round 2 found
NO-GO for the two left and took `policy rollback` out of B; round 3, the last, found NO-GO for both
again (`reviews/round3.md`), and they were taken out. **No code is built on this branch.** The US6
host half and its tests, as round 3 read them, are commit `19098f64`, removed in `e6b1ccfa`; every
task that built them is DEFERRED below with the finding that took it out.

**IPC rule**: a new command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require.

**Status words**: `[x]` done on this branch. **BLOCKED** names who unblocks it. **DEFERRED** names the
review finding or the missing piece that stopped it, and what would unblock it. `[UI: after 048 phase
N]` gates are open: 048 finished its build phases before 2026-11-19.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [x] T001 **Restored for 1.30.0, 2026-12-22.** Test scaffolding, revised for 1.27.0. `crates/tervin-app/tests/review_voice_store.rs` resolves the real bundle from `TERVIN_REVIEW_VOICE_BUNDLE`, else the newest `review-voice.mjs` of 1.27.0 or later under `~/.claude*/plugins/cache/review-voice/review-voice/`, and returns early printing the places it looked when none resolves (or no `node` or `git`). It builds its store with review-voice's own `review --base` in a temporary repository, `REVIEW_VOICE_FAKE_AGENTS` serving four agent answers that are **hand-written to review-voice 1.27.0's schemas, not captured from a model** (said in the file's header and here), and review-voice's own `feedback`. The Node replayer the old T001 named was not built: nothing in this wave needed a fixture of a run that reads GitHub. The store setup is the part worth taking back when US6 returns: it makes a real store with no quota spent.
- [ ] T002 [BLOCKED: owner] Capture fixtures from a real run, live, behind `TERVIN_LIVE_REVIEW_VOICE=1`: `review --pr <n> --repository <o/r> --mode auto --expect-head <sha> --out <dir> --json`, then on that run `explain --run <id> --json`, `post-check`, `post --pr <n> --head <sha> --run <id> --event COMMENT` without `--confirm` (the preview), `policy show`, `status` and `queue --json`; plus one `review` with `--expect-head` set to a stale commit (exit 3). Each spends the owner's Claude quota or reads GitHub with the owner's credential, which this wave may not do. Question Q4.

---

## Phase 2: Foundational

- [x] T003 `specs/020-review-voice/review-gate.md`, with three review rounds recorded verbatim in `reviews/round1.md`, `round2.md` and `round3.md` (briefs `docs/superpowers/plans/2026-11-19-020-review-brief.txt`, `-round2.txt`, `-round3.txt`). The gate records, per round, what was reviewed, what was taken out and why, and what is not closed.
- [x] T004 **Restored 2026-12-22, with a test for each round 3 finding (review-gate.md, "Round 4").** [P] Failing unit tests in `crates/tervin-app/src/review_voice.rs`, watched failing against `todo!()` bodies (13 of 14; `rollback_is_not_a_request_the_host_accepts` holds a type and passed against the stub, and failed against round 2's module, which accepted a rollback): `every_argv_starts_with_an_allowed_verb`, `a_policy_request_reaches_the_argv_as_the_value_it_was_checked_as`, `a_malformed_id_is_refused_before_anything_is_spawned_version_included`, `rollback_is_not_a_request_the_host_accepts`, `a_version_below_1_27_0_is_not_the_contract_and_a_non_version_is_none`, `a_bundle_path_that_is_not_an_absolute_file_named_review_voice_mjs_is_named_and_refused`, `unproven_node_is_its_located_sentence_and_never_not_installed`, `the_data_dir_is_canonical_and_a_relative_one_is_refused`, `no_store_is_the_init_sentence_and_nothing_is_spawned`, `a_child_past_its_bound_is_stopped_with_its_group_and_says_so`, `a_child_that_ignores_the_stop_is_killed_and_the_call_returns`, `a_refusal_keeps_its_exit_code_and_its_stderr`, `a_child_that_exits_on_its_own_is_not_said_to_have_been_stopped`, `the_childs_environment_is_rebuilt_from_four_names_and_no_more`. The tests the old T004 listed for the report, `feedback`, consent and the review's argv were written before round 1 and went out with E, C and D (T007, T013).
- [x] T005 **Restored 2026-12-22; `MIN_VERSION` is 1.30.0.** The pure half and the spawn of `crates/tervin-app/src/review_voice.rs`: `MIN_VERSION = 1.27.0` with its reason; `VERSION_BOUND` 10 s, `STORE_BOUND` 30 s, `KILL_GRACE` 10 s (review-voice's own `watch` grace), each with its reason; `ALLOWED_VERBS`; the cleared child environment; the stop by process group and then by pid, read with `waitid(WNOWAIT)` so a reused pid is never signalled; `stop_all` for the app's exit. `pub mod review_voice` in `lib.rs`; named in `docs/ARCHITECTURE.md` in the same commit (`docs.cratemap.test.ts`). T004 passes.
- [x] T006 **Restored 2026-12-22; the bundle path is canonical (round 3, P2 3).** Resolution: `node` through `binaries::locate_cached` (no login shell is started), `Unproven` drawn as its `Located` sentence and never as "not installed", a relative `node` refused; the bundle from the `kv` value `review_voice.bundle`, an absolute regular file named `review-voice.mjs`, its `--version` accepted only on an observed exit 0 and at least 1.27.0; the absence sentences. Tested in the module (T004) and on the real bundle by `a_bundle_older_than_the_contract_is_refused_and_this_one_says_its_version`, which runs the 1.25.0 install beside 1.27.0 and reads its refusal.

**Checkpoint, as reached at `19098f64`**: the spawn and its bounds were tested on real processes and the real bundle answered; round 3 then took the commands out.

---

## Phase 3: User Story 1 - Findings on the diff, as review-voice's (Priority: P1)

- [x] T007 **Built 2026-12-22** in `crates/tervin-app/tests/review_voice_store.rs`, on the real 1.30.0 bundle with its canned agents: `a_review_is_of_the_commit_on_its_sheet_when_the_checkout_has_moved_on`, `building_a_sheet_runs_none_of_the_repositorys_programs_and_leaves_the_store_alone`, `a_sheet_lists_the_rules_a_touched_folder_holds_and_the_files_left_out`, `a_checkout_tervin_cannot_show_honestly_has_no_sheet_and_says_why`, `a_stopped_review_ends_its_agents_and_its_row_says_interrupted`, `a_review_whose_end_was_missed_is_unobserved_at_the_next_start`, and `a_review_ends_when_tervin_dies_without_quitting` in the module. How round 1's findings are answered is in review-gate.md, "Round 4".
- [x] T008 **Built 2026-12-22** as `review_voice_prepare`, `review_voice_run` and `review_voice_stop` in `review_voice_run.rs`. Consent is per press and bound to one frozen commit, not remembered per project, so no consent record is kept. The Ledger Run is the thirteenth moment, filed under the Task that holds the checkout when one does.
- [x] T009 **Built 2026-12-22**: the twenty-third outbound site, on the construct `REVIEW_VOICE_CLAUDE_BIN`, with its row in `SECURITY.md`.
- [x] T010 **Built 2026-12-22**: `useReviewVoice.ts` and `design/tervin/ReviewVoice.tsx`, tested by `review.voice.dom.test.tsx`. The findings are listed in the section, not placed on diff lines: Review draws the working tree's change and a review is of commits, so a line number may not be the one on screen.
- [x] T011 Live, skipped by default (`TERVIN_LIVE_REVIEW_VOICE=1`): `a_real_claude_reviews_a_branch_and_the_store_holds_what_its_report_says` in `review_voice_store.rs`. A branch in a temporary repository and not a pull request, because that is the only review Tervin starts, so it reads nothing of GitHub. Seen on 2026-12-31 with review-voice 1.30.0 and every stage on Haiku: the planted mistake found, verified and confirmed, about 1.5 cents.

---

## Phase 4: User Story 2 - Teach the voice from the finding row (Priority: P1)

- [x] T012 **Built 2026-12-22** on the real bundle: `each_press_is_one_feedback_record_and_the_same_press_again_updates_it`, `an_unknown_finding_is_review_voices_refusal_and_records_nothing`, `why_is_review_voices_own_account_of_the_run_with_its_finding_named`, and in the module `feedback_that_review_voice_would_misread_is_refused_before_anything_is_spawned`.
- [x] T013 **Built 2026-12-22**: `review_voice_feedback` and `review_voice_explain`. `explain`'s JSON still pairs no score with an `rv_` id in 1.30.0 (round 1, P2 6), but its printed form does, so that is what is drawn and Tervin pairs nothing. Neither runs without a store (round 1, P2 4).
- [x] T014 **Built 2026-12-22**: Keep, Dismiss, Rewrite and Never flag on the row, the other three actions in its menu, and Why these findings under the run, whose text names every finding and what was held back.

---

## Phase 5: User Story 3 - The owner's voice in the merge queue (Priority: P1)

- [x] T015 Built 2026-12-22 as `with_no_review_on_record_the_step_says_so_starts_none_and_runs_the_next_check` (`crates/tervin-app/tests/merge_queue.rs`): the queue starts no review on any bundle, so the absence is that of a review. `a_bundle_without_review_base_writes_the_absence_row_spawns_no_review_and_continues_to_the_next_gate` on 013's queue harness.
- [x] T016 Built 2026-12-22, **and not as a review the queue starts**: a review costs the person's allowance, so it runs only on their press. `review_voice_run::standing` reads what the last pressed review left on the approved commit, before the rebase; `a_blocking_finding_on_the_approved_commit_stops_the_merge_until_it_is_dropped`, `a_review_of_other_commits_is_never_drawn_as_one_of_the_approved_work`. The rebased tip itself is reviewed by nobody. Asked a last time inside the transaction that lands it since 2026-12-23 (#829): `a_review_that_ends_between_the_last_look_and_the_merge_still_stops_it`. The scope changed from what was written, a review the queue starts on the rebased tip.
- [x] T017 Built 2026-12-22: `QueueRow.voice`, drawn by `useMergeQueue.ts`; not opened in a running window. The gate row in 013's queue.

---

## Phase 6: User Story 4 - Posting only through Tervin's sheet (Priority: P1)

- [ ] T018 [DEFERRED: not built in this wave] Failing tests for `review_voice_post`. Not proposed for review: Tervin holds no pull request number until spec 015 US1, `post`'s preview reads GitHub so its fixture is the owner's capture (T002), and 1.27.0's `post` may also dismiss a stale request for changes on any verdict but an approval (`publish/post.ts:565-570`), a second GitHub write the sheet would have to name. Unblocks with: 015 US1, T002, and a review round.
- [ ] T019 [DEFERRED: with T018] `review_voice_post`.
- [ ] T020 [DEFERRED: with T018] [UI: after 048 phase 5, open] `PostSheet.tsx`.

---

## Phase 7: User Story 5 - Review a local diff (Priority: P1)

- [x] T021 `review --base <ref>` in review-voice: landed upstream in 1.27.0 (review-voice #410), not by this branch. Observed: a branch review in a temporary repository exited 0 with `verdict: null`, `reviewUrl: null` and no GitHub read; `--staged` was not added to `review`.
- [x] T022 **Restored 2026-12-22 with T001.** The local review on the real bundle with fake agents: `crates/tervin-app/tests/review_voice_store.rs` runs `review --base main` in a temporary repository with `REVIEW_VOICE_FAKE_AGENTS` and `REVIEW_VOICE_DATA_DIR=<tmp>` and asserted its report (`exitCode` 0, `rv_01` at the fixture's line) in every test's setup (`Voice::review`), and passed. The Tervin command that runs it is T008.

---

## Phase 8: User Story 6 - The voice's policies in Settings (Priority: P2)

- [x] T023 **Restored 2026-12-22, with `a_stale_approve_on_a_superseded_version_is_refused_and_the_active_one_stays`.** Failing tests on the real bundle, temporary store, in `crates/tervin-app/tests/review_voice_store.rs`, watched failing against `todo!()` bodies (7 of 7): `opening_reads_policy_show_and_status_and_never_runs_calibrate`, `calibrate_runs_once_per_press_and_each_stored_version_is_named_with_its_scope`, `a_rule_below_the_bar_is_listed_from_blocked_with_its_reason_and_stored_nowhere`, `an_approve_refusal_is_review_voices_own_words_and_exit`, `approving_a_pending_version_makes_it_the_one_active_version_in_policy_show`, `opening_with_no_store_creates_none`, `a_bundle_older_than_the_contract_is_refused_and_this_one_says_its_version`. The old `rollback_to_a_version_that_exists_changes_what_policy_show_reports` passed on round 2's module and went out with rollback (round 2, P2 6 and 7).
- [x] T024 **Built 2026-12-22.** `review_voice_status` and `review_voice_policy` in `review_voice.rs`, registered in `lib.rs`, `review_voice::stop_all` in the `RunEvent::Exit` arm, `api.ts` wrappers. What was changed for each round 3 finding is in review-gate.md, "Round 4". History: round 3 found seven new P2 (plan.md, "After round 3"): a quit between spawn and registration; a hard NFS mount holding the press; a bundle path with `..` run from another file than the one fingerprinted; a default store `HOME` can make differ from review-voice's; Save running the read; scope labels that drop zero-width characters and a null provenance; and a stale Approve that review-voice carries out as a rollback. Unblocks with: review-voice's `policy approve` checking "still pending" in its transaction, lossless scope labels in `policy show`, and an existing-only store open (owner, in review-voice); Tervin's fixes for 3, 4, 5 and 6's crash; then a fourth review round.
- [x] T025 **Written again 2026-12-22**, because the first was never committed; its tests are named in `settings.reviewvoice.dom.test.tsx`. History: `ui/src/surfaces/settings/reviewvoice.tsx`, the Review Voice group in Settings, Advanced (Q1), and `settings.reviewvoice.dom.test.tsx`: `opening_runs_nothing_and_the_store_is_read_only_on_its_press`, `reading_draws_status_and_policy_show_and_never_runs_calibrate`, `a_pending_version_has_approve_and_its_rules_have_no_button`, `a_rule_row_says_owner_signals_against_confidence_and_events`, `an_earlier_approved_version_offers_no_roll_back_and_says_whose_command_does`, `propose_rules_runs_calibrate_once_and_draws_what_it_stored_and_what_it_could_not`, `an_approve_refusal_is_drawn_in_review_voices_words_with_its_exit`, `with_no_store_the_row_names_the_path_and_review_voice_init_and_offers_no_press`, `with_no_bundle_the_absence_is_the_hosts_sentence_and_nothing_else_is_drawn`, `the_bundle_path_field_saves_through_settings_set_under_the_key_the_host_reads`. Its payloads were captured from the real 1.27.0 bundle. Round 3's P2 5 (Save ran the read) and P2 6 (a null provenance breaks rendering) are against this file.

---

## Phase 9: Launchpad and shared findings

- [x] T026 Built 2026-12-22: `review_voice::queue_with`, drawn on a press by `useLaunchpad.ts`; the real bundle was run only as far as its empty-allowlist refusal, and its answer is read from a stand-in, because a real queue reads GitHub with the owner's sign-in. `review_voice_queue` (`queue --json`) with its caller in 013's Launchpad. It also reads GitHub, so it would need its own review round.
- [x] T027 Built 2026-12-22: `review_voice_run::keep`, on the Task that holds the commits; `a_review_that_did_not_end_whole_keeps_nothing`. A run's findings filed in 043's `findings` table.
- [x] T028 **Built 2026-12-22**, now that spec 004 lists a host's plugins with their install path. With no path saved in Settings, the one enabled `review-voice` install is run; with two enabled Tervin asks for the path instead of picking (`with_no_path_saved_the_one_enabled_plugin_is_the_bundle_and_two_are_a_question`). A saved path wins, as Q2 decided.

---

## Phase 10: Documents

- [x] T029 **Written 2026-12-22.** [P] `docs/AGENTS.md`: a Review Voice section, on the Settings group and the review.
- [x] T030 A review's wall time, seen once in T011 on 2026-12-31: 27 s for three changed lines, every stage on Haiku. It is kept here and not in `docs/PERFORMANCE.md`, because one tiny change on the cheapest model predicts nothing about another; the report itself says the seconds of each stage.
- [x] T031 The review-voice changes this plan leans on, for the owner, in `review-gate.md` ("For the owner: changes in review-voice"): `review --head <sha>` or a review of a named commit; an existing-only, read-only store open; an explicit finding-to-score pairing in `explain --json`; `policy rollback --id <policyId>`; `calibrate`'s version allocation in one transaction; `status --json`; the `review --help` flag list that still calls `--pr` required.

---

## Phase 11: Owner questions

- [ ] T032 [BLOCKED: owner] (Q4, also T002) Which pull request the fixture is captured from, and may the capture spend the owner's Claude quota?
- [x] T033 **Decided 2026-12-10 by the coordinator, as the owner asked: as written.** [was BLOCKED: owner] (Q1) Where the voice's policy rows sit under 048. Default, written and taken out with T024: Settings, Advanced, a Review Voice group.
- [x] T034 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] (Q2) Which bundle runs. Default: the path in Settings until spec 004 lists a host's plugins; never the checkout.
- [x] T035 (Q3) Will review-voice gain `review --base`? Answered by review-voice 1.27.0: yes, without `--staged`.
- [x] T036 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] (Q5) The group is composed, not drawn by 048's pack. Default: composed.
- [x] T040 (Q6) Which base a change set is reviewed against. **Built 2026-12-22 as the default says**: a Field filled with `main`.

---

## Phase 12: Gates

- [x] T037 `cargo +1.97.1 fmt --check`, `cargo clippy -p tervin-app --all-targets -- -D warnings`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files, run on the branch's last commit, whose code tree is `aaad4352`'s.
- [ ] T038 [BLOCKED: coordinating session] `cargo test --workspace --no-fail-fast` and the full `pnpm exec vitest run --maxWorkers=4`, which this branch's brief forbids running here because of the shared machine's load. Run here on the last commit instead: `cargo test -p tervin-app --lib`, `capability_surface` and `nothing_leaves_this_machine`, `pnpm exec vitest run` over `ui/src/surfaces/review`, `ui/src/surfaces/settings`, `ui/src/lib` and `ui/src/*.test.ts`, `pnpm lint`, `pnpm typecheck`; totals in the documents' commit message.
- [ ] T039 [BLOCKED: coordinating session or owner] The real window, not looked at by the builder, who runs no live review and does not open the owner's store: a sheet in Review, then Settings, Advanced, Review Voice; save the bundle path; Read review-voice's store against the owner's own store; compare with `/review-voice:status` and `/review-voice:policy`.

---

## Dependencies and execution order

- T001 first. T004 before T005; T006 with T005. T003 before every `[REVIEW]` task.
- US6, US1 and US2 are built. US4 (T018 to T020) is not: no pull request number reaches it, and posting is the owner's to open.
- US3: after 013's merge queue. T026 after 013's Launchpad; T027 only if 043 keeps a findings table.
