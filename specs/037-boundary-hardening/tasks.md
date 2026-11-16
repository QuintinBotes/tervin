# Tasks: Boundary hardening

**Input**: Design documents from `specs/037-boundary-hardening/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md),
`docs/superpowers/plans/2026-11-14-open-work-issues.md` (H1 to H25),
`docs/superpowers/plans/2026-11-14-037-policy-follows-the-classifier.md` (revisions 2 and 3),
`docs/superpowers/plans/2026-11-14-r1-review-round1.md` and `-round2.md`.

**Tests**: required (FR-008). A test task comes before the task it proves and must be seen failing
first. Every test is named as a claim. A test needing `git`, `zsh`, `bash`, `fish`, `pwsh` or
`python3` returns early with the reason when the binary is absent.

**Gate**: a task marked `[REVIEW]` changes a protected area (plan.md, "Protected areas") and may not
start until the brief task before it has run and its verdict is GO. A review is run by the
implementing agent with `codex exec --sandbox read-only - < <brief>`; the answer is recorded
unedited beside the brief. A NO-GO is answered and re-run, not argued with in the record.

**Do not cite line numbers in `crates/rules-engine/src/classify.rs` or
`crates/tervin-app/src/commands.rs`.** Both are being edited by other agents; find by symbol.

> **Committed on `wave-0-land-what-exists` by 2026-11-14**: `f9dfd89` (US1, the classifier in its
> round 1 form), `d9d6ec7` (US4.1), `a0feb9a` (US7.2, with spec 029 US7), `1cc632c` (US9.3),
> `7a006da` (the two review rounds and the policy plan, on record). Phase 1 is the record.

> **Built in the working tree, uncommitted**: the round 2 answers in `classify.rs`; US2.1 to US2.3
> and the round 2 answers for the write paths in `commands.rs`; US3; US9.5. Phase 2 lists them.
> Round 3 of the review has not run.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: US1 to US9 from spec.md
- **[REVIEW]**: changes a protected area; waits for the review named in it
- **[BLOCKED: owner]**: an owner decision, with the default the plan builds on

---

## Phase 1: Record of what is built and committed

- [x] T001 [US1] US1.1: a subshell, a group, `!` and process substitution are read for what they run, in `crates/rules-engine/src/classify.rs`. Commit `f9dfd89`. Test: `a_subshell_group_negation_or_process_substitution_hides_nothing`.
- [x] T002 [US1] US1.1: an upper-case program name is classified as the program it runs on a case-insensitive disk. Commit `f9dfd89`. Test: `a_program_name_in_capitals_is_the_same_program_on_a_case_insensitive_disk`.
- [x] T003 [US1] US1.2, the classifier half: git's own global options (`-C`, `-c`) no longer hide the subcommand or a force. Commit `f9dfd89`. Test: `git_s_own_options_do_not_hide_the_subcommand_or_a_force`. The policy half is Phase 4.
- [x] T004 [US1] US1.3: `perl -E`, `php -r`, `awk`, `tcsh -c`, `env -P` and a program-running git configuration key are asked about. Commit `f9dfd89`. Test: `inline_code_that_starts_a_program_is_asked_about`.
- [x] T005 [US1] `Segment.program` stays the name as typed and the classifier matches on `Segment.name`, so a user's rule naming `R` still matches. Commit `f9dfd89`. Tests in `crates/rules-engine/tests/program_rules.rs`: `a_rule_naming_a_program_in_capitals_still_matches_it`, `a_program_is_kept_as_it_was_typed_and_classified_as_what_it_runs`.
- [x] T006 [US1] Round 1's answers inside the same commit: nesting is cut at `MAX_WRAP_DEPTH` and the rest kept as unread; `case`, a brace in the program word and `$'...'` are unread and ask; `awk -f file` asks. Commit `f9dfd89` (its message lists them; 109 unit and 2 integration tests in `rules-engine`).
- [x] T007 [US4] US4.1: `handle_write` and `handle_terminal_create` in `crates/agent-runtime/src/acp/mod.rs` refuse `ArbiterDecision::Unanswered`. Commit `d9d6ec7`. Tests in `crates/agent-runtime/tests/acp_session.rs`, over a real pipe to a real ACP peer, both seen failing with the fix reverted: `an_unanswered_write_is_refused_and_the_file_is_never_made`, `an_unanswered_command_is_never_started`.
- [x] T008 [US7] US7.2: `SyncHold` measures the hold from the first request and `MAX_SYNC_BYTES` bounds it at a quarter of a daemon frame, in `crates/terminal-core/src/pty.rs`. Commit `a0feb9a`. Tests: `a_synchronized_hold_is_measured_from_the_first_request_and_bounded_in_bytes` (unit), `a_program_repeating_synchronized_output_does_not_hold_the_pane_forever` in `crates/terminal-core/tests/pty_roundtrip.rs` (a real PTY; seen failing with the bound removed).
- [x] T009 [US9] US9.3: `write_private` in `crates/tervin-core/src/paths.rs` writes a temporary file created exclusively at 0600, syncs it and renames it. Commit `1cc632c`. Tests: `a_private_file_is_replaced_whole_and_never_emptied_in_place`, `a_private_file_kept_as_a_link_stays_a_link_and_a_link_at_the_temporary_name_is_not_followed`. Not closed and said in the commit: the directory is reached by path.
- [x] T010 Review round 1 (Codex v0.169.0, read-only) ran and is on record: NO-GO on the classifier diff, the policy plan and the write-path diff. `docs/superpowers/plans/2026-11-14-r1-review-round1.md`, brief `2026-11-14-r1-review-brief.txt`. Commit `7a006da`. No test: a record.
- [x] T011 Review round 2 ran and is on record: NO-GO on all three. `docs/superpowers/plans/2026-11-14-r1-review-round2.md`, brief `2026-11-14-r1-review-brief-round2.txt`. Commit `7a006da`. No test: a record.
- [x] T012 [US1] The policy plan and its revisions 2 and 3 are written: `docs/superpowers/plans/2026-11-14-037-policy-follows-the-classifier.md`. Commit `7a006da`. No test: a plan; its tests are T036 to T038.
- [x] T013 H1 to H25 are drafted as issues in `docs/superpowers/plans/2026-11-14-open-work-issues.md`. Commit `7a006da`. `gh` was not signed in, so none is filed.
- [x] T014 [US7] Spec 029 T056 to T058 share `a0feb9a` and its files (`signals.rs`, `pty.rs`); recorded here so a reader of that commit finds both specs. Test: `three_notification_sequences_yield_two_notifications_and_one_progress`.
- [x] T015 [US1] The regression found and removed the same day (a lower-cased `Segment.program` stopped a user's rule matching) never reached a commit; `f9dfd89` holds the corrected form and `policy.rs` is untouched by it. Test: T005's.
- [x] T016 [US4] `d9d6ec7` was not put to the adversarial review and says why in its message: it touches no policy, approval or audit code. Recorded so the gap is a stated one.

---

## Phase 2: Built in the working tree, waiting on review round 3 and a commit

Nothing here is ticked until it is committed with its gates run. T017 to T021 and T023 wait on
T028. T024 to T026 touch no protected area and wait only on T032.

- [ ] T017 [US1] [REVIEW] Finish the round 2 and round 3 answers in `crates/rules-engine/src/classify.rs` (in progress, other agents), one test per round 2 finding, each seen failing first, in the file's `mod tests`: `the_awk_scanner_is_linear_in_trailing_whitespace` (a 200 000-space `BEGIN{…}` finishes inside a stated bound); `an_assignment_holding_a_substitution_is_read_for_what_the_substitution_runs` (`X="$(rm -rf ~)"`, and the same nine levels deep, are not Low); `an_ansi_c_quoted_word_that_builds_gits_subcommand_asks` (`git $'\0'push --force`); `a_leading_redirection_does_not_become_the_program` (`</dev/null rm -rf ~`); `awk_division_does_not_swallow_a_program_launch` (`awk 'BEGIN{x=1./2; system("id"); y=1/2}'`); `an_awk_regex_after_print_is_not_a_pipe` (`awk 'BEGIN { print /a|b/ }'` stays Low); `git_configuration_attached_to_its_flag_is_read` (`git -calias.wipe='!rm -rf ~' wipe`); `a_git_include_path_given_on_the_command_line_asks` (`git -c include.path=/tmp/x status`).
- [ ] T018 [US1] [REVIEW] H24, fail closed, in `crates/rules-engine/src/classify.rs`. Round 2: "an unread/High result is sufficient", and logging the six as open does not restore the boundary. Test first, table-driven: `shell_grammar_the_splitter_does_not_run_is_unread_and_asks`, with a function defined then called (`f() { rm -rf ~; }; f`), brace expansion after the program word (`git pu{sh,} --force`), a variable as git's subcommand (`a=push; git $a --force`), `coproc rm -rf ~`, `trap 'rm -rf ~' EXIT`, and an alias defined and used on one line; plus must-stay-Low rows `(cd build && ls)`, `git -C repo status`, `awk '{print $1}' file`, `echo {a,b}`. Then the change: each form sets the segment unread. No interpretation of the grammar is added.
- [ ] T019 [BLOCKED: owner] [US1] Is `git commit -c core.editor=vim` rating Low (it was High) accepted as a recorded exception, or must it ask again? Default built on: it asks again, with test `a_commit_reusing_a_message_with_a_configuration_shaped_value_asks_as_it_did_before` in `crates/rules-engine/src/classify.rs`, because both review rounds hold any lowering to be a P1 and a waiver is the owner's to give.
- [ ] T020 [US2] [REVIEW] US2.1 to US2.3 as built in `crates/tervin-app/src/commands.rs` (`replace_beside`, `notebook_directory_inside`, the `home_directory` refusal in `navigation_for`): confirm each test passes on the final file. `crates/tervin-app/tests/open_file_watch.rs::a_committed_symlink_at_the_temp_name_does_not_redirect_a_save`; `a_notebook_save_never_writes_through_a_link_out_of_tervin` (in `commands.rs`); `crates/tervin-app/tests/url_scheme.rs::a_link_to_the_home_directory_itself_does_not_make_it_the_project`. Two limits stay written in the commit message: `plan_save` reaches the fix through the shared helper and has no test of its own (it needs Tauri `State`), and the two notebook directory-link cases were seen passing only.
- [ ] T021 [US2] [REVIEW] The round 2 write-path answers in `crates/tervin-app/src/commands.rs` and `crates/tervin-app/tests/plan_file_and_thread_name.rs` (in progress, other agents). Tests already in the working tree, each to be seen failing with its fix removed: `a_plan_recorded_with_a_path_that_climbs_out_of_the_project_is_not_saved`, `a_plan_reached_through_a_committed_link_out_of_the_project_is_not_saved`, `a_plan_in_the_agents_own_plans_directory_or_in_the_project_is_saved`, `a_plan_that_climbs_from_one_profiles_plans_directory_into_anothers_is_not_saved`, `a_plan_reached_through_a_link_from_one_plans_directory_into_anothers_is_not_saved`, `a_plan_path_that_climbs_out_of_the_plans_directory_is_not_read`. Still to write, with real directories and a second thread doing the rename: `a_directory_moved_out_of_the_project_after_it_was_opened_is_not_written_into` (round 2 P1: a held descriptor does not keep its place) and `creating_a_notebooks_directory_never_makes_one_outside_the_project` (round 2 P2). If the first cannot be closed on macOS, the confinement sentence in `SECURITY.md` is narrowed to what holds and the test asserts the narrowed claim.
- [ ] T022 [P] [US2] Look at how the UI draws the new `home_directory` refusal (spec: "was not looked at"): find the reader of `navigation_for`'s refusal codes in `ui/src` and add a DOM test beside it, `a_link_to_the_home_directory_is_refused_in_words_that_say_to_open_it_from_the_palette` (US2 AS3). If it already draws the reason, the test is the whole task.
- [ ] T023 [US2] [REVIEW] `plan_save`'s allowed root is the Thread's own plans directory, not every configured profile's (round 2 P1), in `crates/tervin-app/src/commands.rs`. Test first in `crates/tervin-app/tests/plan_file_and_thread_name.rs`: `a_plan_is_saved_only_under_the_plans_directory_of_the_thread_that_proposed_it`. Covered already if T021's fifth and sixth tests pass against the final file; then this task is the check and nothing else.
- [ ] T024 [P] [US3] US3 as built: `writeToPane` returns `written`, `noShell` or `notOneLine`; `submitToPane` has two callers; `steprunner` refuses control characters; `workflow::parse` reads `\r` as a line break. Confirm on the final tree: `ui/src/components/pane-oneline.dom.test.tsx` (`inserting_a_two_line_block_command_writes_nothing_and_says_why`, `inserting_a_one_line_block_command_writes_exactly_its_bytes`); `ui/src/lib/steprunner.test.ts` (`a_step_hiding_a_carriage_return_is_refused_before_anything_is_written`, `a_step_carrying_an_escape_cannot_end_its_own_paste_framing`, `a_step_edited_to_carry_a_carriage_return_is_not_submitted`); `crates/block-engine/src/workflow.rs` (`a_carriage_return_in_a_step_is_read_as_the_line_break_it_acts_as`). Add the one US3 scenario with no test, AS4: `a_clean_step_and_a_send_text_binding_that_wrote_a_carriage_return_still_submit` in `ui/src/lib/steprunner.test.ts`.
- [ ] T025 [P] [US9] US9.5 as built in `ui/src/lib/store.ts`: the plan notice is said once. Test: `ui/src/lib/store.plannotice.test.ts::is_said_once_when_a_second_plan_arrives_before_the_first_is_dismissed`. It was not seen failing first: revert the fix locally, see it fail, restore, and say so in the commit message.
- [ ] T026 [P] [US3] `docs/ARCHITECTURE.md` and `CLAUDE.md` ("A picker fills the pane") say that the refusal of a line break lives in `writeToPane` and that `submitToPane` is the second, named write (FR-005, SC-004), in the commit that lands T024. Run `pnpm exec vitest run --maxWorkers=4 ui/src/lib/docs.claudemd.test.ts`.
- [ ] T027 Write the round 3 brief, `docs/superpowers/plans/2026-11-14-r1-review-brief-round3.txt`, in the shape of the round 2 brief: (1) the classifier diff against `f9dfd89`, with every round 2 finding listed by its input and the test that now holds it, the H24 table, and Q1's default; (2) the policy plan at revision 3, with plan.md finding 10 as a direct question (does `expand_line` lift `ssh host 'git push --force'`, `xargs git clean -fd` and `watch git reset --hard`; if not, do the regex rules stay beside the `Git` rules) and finding 11; (3) the write-path diff, with round 2's four open findings and what each test asserts. Ask for P1 to P3 with a concrete input each, and GO or NO-GO per subject.
- [ ] T028 Run round 3: `codex exec --sandbox read-only - < docs/superpowers/plans/2026-11-14-r1-review-brief-round3.txt`. Record the answer unedited in `docs/superpowers/plans/2026-11-14-r1-review-round3.md`. Depends on T017, T018, T020, T021, T023 being in the tree and T027.
- [ ] T029 Answer round 3. For each finding: a test first, then the fix, in the file it names. A NO-GO on any subject returns that subject to T027 as round 4; the other subjects go on. Revise the policy plan as "Revision 4" if round 3 changes it.
- [ ] T030 [US1] Commit the classifier (T017, T018, T019's default) once round 3 says GO for it: `cargo test -p rules-engine`, then the four gates. The message names the review round and each finding's test. One concern: no `policy.rs` change in this commit.
- [ ] T031 [US2] Commit the write paths (T020 to T023) once round 3 says GO for them, with `SECURITY.md` saying what a save may and may not be aimed at (SC-004) in the same commit.
- [ ] T032 [US3] Commit US3 (T024, T026) and, separately, US9.5 (T025), each after the four gates. `store.ts`, `TerminalPane.tsx` and `strings.ts` also hold uncommitted work from specs 035 and 036: stage by hunk, and if a hunk cannot be separated say in the message which specs share the commit.
- [ ] T033 Update `specs/037-boundary-hardening/spec.md`'s status line and "State on 2026-11-14" to what is committed and what round 3 said, and strike "built, unreviewed" from H1, H3 to H8, H16, H21 and H23 in `docs/superpowers/plans/2026-11-14-open-work-issues.md` as each lands.
- [ ] T034 [US2] FR-002, one helper: the temporary-file write exists twice, `work::replace_file` in `crates/tervin-app/src/work.rs` and `replace_beside` in `crates/tervin-app/src/commands.rs`. After T031, make `replace_file` call `replace_beside` (or the reverse, whichever keeps the directory-handle form), keeping every check either had. Test first in `crates/tervin-app/src/work.rs`: `a_spec_save_does_not_follow_a_link_planted_at_its_temporary_name`. The existing spec-save tests pass unchanged.

---

## Phase 3: Foundational for the open stories

- [ ] T035 Re-read by symbol, on the tree as it is when work starts, every site plan.md's "Spec claims checked against the tree" lists, and correct plan.md where a line moved. No code. The two files in flux are read last.

---

## Phase 4: User Story 1.2 - The three git rules follow the classifier (P1)

**Goal**: "Force push", "Hard reset" and "Git clean" ask about every form the classifier reads as
one, and about nothing less than their regexes ask about today.

**Independent Test**: `cargo test -p rules-engine` passes T036's tests; the Settings row test passes.

Depends on T028 saying GO for the policy plan and on T030 (the rule calls the classifier's own test).

- [ ] T036 [US1] Failing tests in the `mod tests` of `crates/rules-engine/src/policy.rs`, each run under a standing workspace grant for the same text so the always-ask is what is being tested: `no_git_rule_matches_less_than_the_regex_it_replaces` (a table of every form the three regexes match today, run through both the old regex and the new rules: `git push --force`, `--force-with-lease`, `--mirror`, `-f`; `git reset --hard`; `git clean -f`, `-fd`, `-dx`, `-x`, `--force`; and the unlifted forms `ssh host 'git push --force'`, `xargs git clean -fd`, `watch git reset --hard`); `the_force_push_rule_sees_through_git_s_own_options_and_short_clusters` (`git -C ../other push --force origin main`, `git -c user.name=x push --force`, `git push -uf origin main`, `git push origin +main`, `GIT push --force` ask; `git push -u origin main` and `git -C x status` do not match); `a_push_with_a_lease_asked_before_and_asks_now`; `the_hard_reset_and_clean_rules_see_through_c` (`git -C repo reset --hard`, `git -C repo clean -fdx`); `a_capital_x_alone_is_asked_about_by_the_clean_rule` (new coverage, plan.md finding 11); `a_git_rule_naming_a_pair_that_does_not_exist_is_refused_when_built` (only `push`/`Force`, `reset`/`Hard`, `clean`/`Clean`); `a_rules_file_written_before_the_git_variant_still_reads` (a `Vec<PolicyRule>` of today's four variants deserialises unchanged).
- [ ] T037 [P] [US1] Failing test `a_git_rule_is_listed_as_what_it_matches`, two halves. Rust, in `crates/rules-engine/src/policy.rs`: a `Git` rule serialises as `{"match":"git","subcommand":"push","mark":"force"}`. UI, a new `ui/src/surfaces/settings/settings.rules.dom.test.tsx`: a rule with that pattern draws a sentence naming the subcommand and the mark ("git push, forced"), and a `regex` rule draws its pattern. Settings draws no pattern today (`ui/src/surfaces/settings/rules.tsx`), so the sentence is a new row text.
- [ ] T038 [US1] [REVIEW] Implement in `crates/rules-engine/src/policy.rs` per revision 3: `Pattern::Git { subcommand: String, mark: GitMark }` and `GitMark { Force, Hard, Clean }`, matched on `expand_line(command).segments` with program `git`, `Segment::git_subcommand()`, and the classifier's own force, hard and clean tests made `pub(crate)` in `crates/rules-engine/src/classify.rs` and called, not copied. A constructor refuses any pair but the three. `default_rules()` gains the three `Git` rules. **If T036's unlifted rows fail with the regex rules removed, the regex rules stay and the `Git` rules are added after them** (plan.md finding 10, Q5, as round 3 answered it). `Pattern::Program` and `Pattern::Regex` are unchanged. T036 passes; every existing test in the file passes unchanged.
- [ ] T039 [US1] [REVIEW] The sentence for a `Git` rule: `ui/src/surfaces/settings/rules.tsx` draws it, the words in `ui/src/lib/strings.ts`, the pattern's type in `ui/src/lib/api.ts` narrowed from `Record<string, unknown>` only as far as the renderer reads. `rules_list` keeps its name and arguments; what it returns gains a variant, which is why this rides T038's review. T037 passes.
- [ ] T040 [US1] `crates/rules-engine/src/explain.rs`: a Guided sentence stays `None` for a wrapped form the table cannot describe (spec, Edge Cases). Test first in that file: `a_wrapped_git_command_gets_no_sentence_written_for_the_bare_one`. No code if it passes as written; then the test is the record.
- [ ] T041 [US1] Documents in the commit with T038 and T039 (SC-004): `docs/AGENTS.md` and `SECURITY.md` say the three default rules read what git runs and not the text of the line (or, under the fallback, both). Strike H2. Run `pnpm exec vitest run --maxWorkers=4 ui/src/lib/docs.evidence.test.ts`: every test name a document cites must exist.

---

## Phase 5: User Story 4.2 - "Edit and run" releases the request it replaced (P1)

**Goal**: an agent held on a request the person edited and re-ran is told it was denied, with the
reason, instead of waiting forever.

**Independent Test**: T043's tests, against a real `RulesEngine` and real `Holds`.

- [ ] T042 [US4] Write the brief `docs/superpowers/plans/2026-11-14-037-review-us4-2.txt` and run the review (record: `…-review-us4-2.md`). Subject: in `resolve_request` (`crates/tervin-app/src/commands.rs`) the `ReEvaluate` arm releases the hold as `HeldAnswer::Denied { reason: "edited and re-run by the user" }` and appends one audit row (`decided`, `denied`, that reason) for the original action; the edited text goes back through `evaluate` exactly as today. Questions: can the release wake an agent before the edited command's own evaluation is visible; does any other `ResolveResult` match (`crates/tervin-app/src/state.rs`, `crates/tervin-app/src/macos.rs`) need the same arm; is "denied" the honest audit word for a request the person replaced, or does it need its own.
- [ ] T043 [US4] Failing tests in the `mod tests` of `crates/tervin-app/src/state.rs`, beside `a_hold_nobody_answered_is_recorded_as_unanswered_rather_than_as_a_refusal`: `an_edited_and_re_run_request_releases_the_agent_as_denied_with_the_reason` (hold a request, resolve it `EditAndRun`, the receiver gets `Denied` whose reason is "edited and re-run by the user" inside a one second bound); `an_edit_and_run_writes_one_audit_row_for_the_request_it_replaced` (a real SQLite file); `a_once_only_request_still_refuses_an_edit_and_stays_pending` (unchanged behaviour, pinned). If `resolve_request` cannot be called without Tauri `State`, lift its body into a function taking `&AppState` parts first, in a commit of its own that changes no behaviour.
- [ ] T044 [US4] [REVIEW] Implement T042's change in `crates/tervin-app/src/commands.rs` and any sibling match the review named. The comment above the arm, which today says `ReEvaluate` wakes nothing on purpose, is rewritten to say why it now does. T043 passes.
- [ ] T045 [US4] `docs/AGENTS.md` ("How long an agent waits for you") says what an agent is told when its request is edited. Strike H9. Same commit as T044.

---

## Phase 6: User Story 5 - An approval covers what was looked at (P2)

**Goal**: a standing grant belongs to the project and the actor it was given for; a ledger cut at
its tail does not read as intact; a reverted hunk is the hunk that was shown.

### US5.1 - grants

- [ ] T046 [US5] Write the brief `docs/superpowers/plans/2026-11-14-037-review-us5-1.txt` and run the review. Subject: `Grant` in `crates/rules-engine/src/policy.rs` gains `place` (Q4's default: the project root from `ActionContext.ground` when it names one, else `cwd`), `host` and `actor`, filled in `resolve` from the request's context; `find_grant` requires all three to equal the asking context for `Workspace`, and `Task` keeps its `thread_id` test and gains `actor`. Questions: does any caller build an `ActionContext` with an empty `cwd` or `actor`, and would two empty values then match each other; what "the user" as actor should share with an agent; does a grant made before this change (in memory only, lost at restart) need any handling.
- [ ] T047 [BLOCKED: owner] [US5] What does "this workspace" cover: the project root, or the exact directory the command stood in? Default built on: the project root from `ground` when known, the `cwd` otherwise, and never another actor's request.
- [ ] T048 [US5] Failing tests in the `mod tests` of `crates/rules-engine/src/policy.rs`, beside `a_workspace_grant_does_not_cover_a_different_command`: `a_workspace_grant_does_not_cover_the_same_command_in_another_project` (US5 AS1: agent B in repository Y is asked); `a_workspace_grant_does_not_cover_another_actor_in_the_same_project`; `a_workspace_grant_still_covers_the_same_actor_in_the_same_project`; `a_grant_given_with_an_unknown_place_covers_nothing_but_an_identical_unknown_is_not_a_match` (two empty contexts do not match); `a_grant_made_before_a_level_change_is_honoured_for_the_same_text_only` (spec, Edge Cases).
- [ ] T049 [US5] [REVIEW] Implement T046's change in `crates/rules-engine/src/policy.rs`. `ApprovalScope` and its labels are unchanged, so nothing serialised moves. The module doc that says a grant is "exact by design" gains the place and the actor. T048 passes. Strike H10; `docs/AGENTS.md` says what a workspace approval covers.

### US5.2 - the ledger's head

- [ ] T050 [US5] Write the brief `docs/superpowers/plans/2026-11-14-037-review-us5-2.txt` and run the review. Subject: after each `append_run`, `crates/block-engine/src/store.rs` writes the head `(seq, hash)` to a 0600 file beside the database with `tervin_core::paths::write_private` (Q2's default); `verify` in `crates/block-engine/src/run.rs` takes the anchored head and `Verification` gains `Truncated { checked, anchored_seq, found_seq }`; `Intact` gains the `(seq, hash)` it checked to; with no anchor the answer is `Intact` to the head found, and says no anchor exists. The seal's bytes are not touched: no row reseals. Questions: the order of the append and the anchor write and what a crash between them leaves (Q6's default: ledger ahead of anchor is said, not a break); what a second process (`tervin mcp`, which appends) does to the anchor; whether an anchor a same-user process can rewrite is worth its sentence, and what the sentence must not claim.
- [ ] T051 [BLOCKED: owner] [US5] Where is the ledger's head anchored: a 0600 file beside the workspace database, or the Keychain? Default built on: the file.
- [ ] T052 [US5] Failing tests against a real SQLite file in a temporary directory, in the `mod tests` of `crates/block-engine/src/store.rs`: `deleting_the_newest_rows_is_reported_as_truncated_and_never_as_intact` (append 50 runs, `DELETE FROM runs WHERE seq > 40` through a second connection, verify); `an_untouched_ledger_is_intact_to_the_head_it_names`; `a_ledger_with_no_anchor_says_which_head_it_checked_to_and_that_nothing_anchors_it`; `a_ledger_one_row_ahead_of_its_anchor_is_not_called_broken`; `an_anchor_file_that_is_a_link_is_not_followed` (the `write_private` guarantee, held here too). In `crates/block-engine/src/run.rs`: `a_row_sealed_before_the_anchor_existed_seals_to_the_same_bytes`.
- [ ] T053 [US5] [REVIEW] Implement T050's change in `crates/block-engine/src/run.rs` and `crates/block-engine/src/store.rs`, and carry the new arm through every reader: `ledger_verify` in `crates/tervin-app/src/commands.rs` (its name and arguments unchanged), `tervin_verify_ledger` in `crates/tervin-app/src/mcp_server.rs` (keep `verifying_the_ledger_over_the_protocol_never_calls_it_signed_or_proof` green), `crates/tervin-app/src/ledger.rs`, and the sentence in `ui/src/surfaces/ledger/useLedger.ts` with its test. Words: "checked to row N" and "N rows are missing from the end", never "tamper-proof". Strike H11; `SECURITY.md` and `docs/ARCHITECTURE.md` say what the anchor is and is not, in the same commit.

### US5.3 - hunks

- [ ] T054 [US5] Write the brief `docs/superpowers/plans/2026-11-14-037-review-us5-3.txt` and run the review. Subject: `git_apply_hunks` (`crates/tervin-app/src/commands.rs`) takes each selected hunk as `{ header, digest }` (the `@@` line and a SHA-256 of the hunk's lines as drawn) in place of an index; `FileDiff` in `crates/git-service/src/model.rs` gains a selector that returns the hunks matching both, and the command refuses `diff_changed` when any selected hunk is not found or is found twice. Questions: two identical hunks in one file; a hunk whose header moved but whose content did not (refuse: the person looked at other line numbers); whether a digest computed in the webview and one computed in Rust agree byte for byte on CRLF and on "no newline at end of file".
- [ ] T055 [US5] Failing tests in `crates/git-service`, real temporary repositories (return early without `git`): in `src/model.rs`, `a_hunk_is_selected_by_its_header_and_its_content_not_its_position`; in `src/lib.rs` beside the existing apply tests, `a_revert_after_the_file_changed_discards_the_hunk_that_was_shown_or_nothing` (draw a diff with two hunks, add a third above them on disk, revert the one that was second: either that hunk is reverted or the call is refused; the other hunk's lines are byte-identical), `a_selection_whose_hunk_is_gone_is_refused_and_the_working_tree_is_unchanged`.
- [ ] T056 [P] [US5] Failing DOM test in `ui/src/surfaces/review/` beside the existing `useChanges` tests: `a_refused_revert_says_the_diff_changed_and_redraws_it`.
- [ ] T057 [US5] [REVIEW] Implement T054's change: `crates/git-service/src/model.rs`, `git_apply_hunks` in `crates/tervin-app/src/commands.rs`, `gitApplyHunks` in `ui/src/lib/api.ts`, and its one caller, `ui/src/surfaces/review/useChanges.ts`. `ipc.registered.test.ts` stays green (the command keeps its name). T055 and T056 pass. Strike H12.

---

## Phase 7: User Story 6 - What leaves this machine is listed, and off is off (P2)

### US6.1 - the preview fetch

- [x] T058 [US6] Failing tests. In the `mod tests` of `crates/tervin-app/src/work.rs`, with a real repository and a real bare remote that holds a commit the clone has not fetched: `a_launch_preview_runs_no_fetch` (after `preview_launch`, `refs/remotes/origin/main` is where it was) and `a_launch_fetches_before_it_branches` (after the launch it has moved). In `crates/tervin-app/tests/nothing_leaves_this_machine.rs`: `the_outbound_constructs_name_gits_network_verbs` (`"fetch"`, `"push"`, `"pull"`, `"clone"`, `"ls-remote"` as argv literals), which fails today on `crates/git-service/src/lib.rs` until the site is listed. Landed in `crates/tervin-app/tests/task_launch.rs` rather than `work.rs`'s `mod tests`, beside the launch tests that already build a real clone and a real upstream; the second is `a_launch_fetches_before_it_branches_and_refuses_a_base_that_moved`. Both seen failing with the `work.rs` change reversed.
- [x] T059 [US6] Implement: remove `git.fetch_if_remote(root)` from `preview_launch` in `crates/tervin-app/src/work.rs` and call it in the launch itself before the base branch is resolved; the preview's `fetched` value becomes `Fetched::Skipped` with the reason "A preview does not fetch. The launch does." so the payload keeps its shape. Add the git verbs to `OUTBOUND_CONSTRUCTS` and the launch's fetch to `OUTBOUND` with its sentence. If any other site in the tree trips the new constructs, list it; do not narrow the construct. T058 passes. Built with one change: the preview's `fetch_note` says it did not fetch, and the launch refuses with `stale_preview` when the fetch moved the base the preview showed, so nothing starts on a commit the person was not shown. Two sites tripped the constructs and are listed as reaching nowhere: `rules-engine/src/classify.rs` and `agent-runtime/src/acp/normalize.rs`.
- [x] T060 [US6] `SECURITY.md`'s outbound list names the launch's `git fetch --all`, and the Board's preview copy (`ui/src/surfaces/board/`, the string that reports `fetched`) says the base is as last fetched. Same commit as T059. Strike H13. The copy is the host's `fetch_note`, which `LaunchModal.tsx` draws as given; no `ui/src` change was needed.

### US6.2 and US6.3 - the MCP server

- [ ] T061 [US6] Write the brief `docs/superpowers/plans/2026-11-14-037-review-us6-mcp.txt` and run the review (spec FR-007 puts the MCP surface under review). Subject: `handle` in `crates/tervin-app/src/mcp_server.rs` reads `enabled(store)` on every `tools/call` and answers a JSON-RPC error carrying `SWITCHED_OFF`; `serve` reads each line through `take(MAX_LINE_BYTES + 1)` and `read_until`, as `ctl.rs` does, answers one error for an over-long line and ends the session. Questions: is a refused call recorded in the Ledger as a named external actor's refusal; should `tools/list` and `initialize` also refuse once off; the right bound for an MCP line, with its reason.
- [ ] T062 [US6] Failing tests in the `mod tests` of `crates/tervin-app/src/mcp_server.rs`, over a real `UnixStream::pair()` with `serve` on a thread and a real SQLite file: `a_call_made_after_the_switch_goes_off_is_refused_and_says_the_server_is_off` (handshake, set `mcp.server_enabled` off through a second connection to the same file, `tools/call`); `a_call_made_while_it_is_on_is_still_answered`; `a_client_that_never_sends_a_newline_is_cut_off_at_the_bound` (write `MAX_LINE_BYTES + 2` bytes with no newline; one error line comes back and `serve` returns); `a_line_just_under_the_bound_is_answered`.
- [ ] T063 [US6] [REVIEW] Implement T061's change in `crates/tervin-app/src/mcp_server.rs`. `MAX_LINE_BYTES` there is a constant with its reason, or `ctl.rs`'s made `pub(crate)` and reused if the reason is the same. T062 passes; `the_server_is_off_until_the_user_switches_it_on_and_by_its_own_switch` and `one_malformed_line_is_answered_and_the_session_carries_on` stay green. Strike H14; `docs/AGENTS.md` (MCP) says the switch is read per call.

---

## Phase 8: User Story 7 - One pane cannot stop the others (P2)

No protected area. US7.3 steps the daemon's `PROTOCOL_VERSION`; spec 039 steps it too, and
whichever lands second takes the next number.

- [x] T064 [US7] Failing test in `crates/terminal-core/tests/daemon_server.rs`, real PTYs through a real `Supervisor` on a real socket: `a_pane_whose_program_is_not_reading_does_not_stop_input_to_another`. Pane A runs `/bin/sh -c 'sleep 30'`; pane B runs `cat`. Write 64 KiB to A, then one line to B, then a resize of B: B's echo and the resize both arrive inside two seconds. Then `input_to_a_pane_that_stopped_reading_is_refused_past_the_bound_and_says_how_much` (the queue's overflow is a `Refused` naming the pane and the byte count, not silence). Both seen failing with the `pty.rs` change reversed: the first timed out with the other pane silent, the second never received a refusal and was killed after 300 s.
- [x] T065 [US7] Implement in `crates/terminal-core/src/pty.rs`: `PtySession::write` hands bytes to a writer thread owned by the session through a bounded queue, and returns. The thread does the `write_all` and `flush`. The pending-input gate keeps its ordering (held input is released into the same queue under the same lock). The bound is a constant with its reason (the spec measured 2 KB blocking; a paste is the largest honest input). A full queue is `PtyError` with the pane and the count. `crates/terminal-core/src/daemon/server.rs` is unchanged: its `Refused` already reports a failed write. T064 passes; `pty_roundtrip.rs` passes unchanged.
- [x] T066 [US7] Failing test in `crates/terminal-core/tests/daemon_client.rs`, against the file's hand-written peer on a real socket: `a_refusal_about_a_resize_is_not_taken_as_the_answer_to_a_spawn` (the peer sends `Refused` tagged for a resize, then the spawn's real answer; `spawn` returns the real answer and `last_unprompted` holds the resize's reason); `an_untagged_refusal_still_answers_the_request_that_is_waiting` (a connection-level refusal such as version skew). In `crates/terminal-core/tests/daemon_server.rs`: `an_app_from_the_protocol_3_release_is_refused_not_half_understood` (or the number current when this lands). Landed as `an_app_from_the_release_before_refusals_named_their_request_is_refused_not_half_understood` (protocol 4), with `a_refusal_about_another_panes_spawn_is_not_this_spawns_answer` and `a_refusal_names_the_request_it_refuses` beside it. The two misattribution tests seen failing with the client's matching disabled.
- [x] T067 [US7] Implement in `crates/terminal-core/src/daemon/protocol.rs`, `client.rs` and `server.rs`: `ControlMessage::Refused` gains `about: Option<Request>` (which request, and which pane where there is one), the server fills it at every `send_control(&Refused …)` site, and `DaemonClient::await_answer` leaves a `Refused` whose `about` does not match the waiting request to `unprompted`. `PROTOCOL_VERSION` rises by one with its paragraph in the constant's comment. T066 passes; the skew tests in `crates/tervin-app/tests/daemon_lifecycle.rs` and `daemon_failure_modes.rs` pass on the new number.
- [x] T068 [US7] `docs/ARCHITECTURE.md` (the daemon and its protocol) says a refusal names what it refuses and why, and `CLAUDE.md`'s `tervin daemon start` note still holds (the binary on PATH has to match the new version). Same commit as T067.
- [x] T069 [US7] Failing test in `crates/terminal-core/tests/pty_roundtrip.rs`, a real PTY: `closing_a_pane_whose_child_outlived_its_terminal_does_not_stall_the_registry`. The child is `/bin/sh -c 'exec </dev/null >/dev/null 2>&1; sleep 30'`, so the pump reads EOF and waits on a child that is still alive. Then, from the test thread: `registry.close(pane)` returns inside two seconds, and a write to a second pane and `registry.len()` both answer meanwhile. This is the reproduction plan.md finding 4 did not have; if it passes before the fix, the finding is wrong and is corrected in plan.md and the spec instead. **Done 2026-11-15: not reproduced on macOS.** The child as written never let the terminal reach end-of-file, and a child that tried to give it up with `TIOCNOTTY` was refused (`EINVAL` to a session leader). The test is replaced by `a_child_that_closes_its_descriptors_still_holds_its_terminal_open`, which pins that premise; plan.md finding 4 and spec.md US7 AS4 are corrected.
- [x] T070 [US7] **Not built, because T069 did not reproduce on macOS; the code is unchanged.** As written: implement in `crates/terminal-core/src/pty.rs` and `crates/terminal-core/src/registry.rs`: the pump does not hold the child's mutex across a blocking `wait()` (take the child's killer once with `clone_killer()` at spawn so `kill` and `Drop` need no mutex the pump holds, or poll `try_wait`); `PtyRegistry::close` removes the session under the lock and kills it after the guard is dropped. `PtyEvent::Exited` still carries the real status, never a guess. T069 passes. Strike H15 and H17.

---

## Phase 9: User Story 8 - A Block's status says where it came from (P3)

- [ ] T071 [P] [US8] US8.2, no protected area: `SECURITY.md` says a Block's exit status is read from the pane's own stream, that a program writing to that stream can forge one, and that Tervin shows it as the shell's report. Check `ui/src/lib/docs.evidence.test.ts` and `docs-consistency.test.ts` stay green.
- [ ] T072 [US8] Failing tests in `crates/shell-integration/tests/real_shells.rs`, real shells on a real PTY, one per shell and returning early where the shell is absent: `a_directory_named_with_a_bel_and_a_prompt_mark_forges_no_block` for zsh, bash and fish (make a directory whose name holds `\x07`, `\x1b]133;D;0\x07` and `\x1b]133;A\x07`; `cd` into it; the signals observed hold exactly one `Cwd` whose path is that directory byte for byte, and no `CommandFinished` or `PromptStart` beyond the shell's own); `a_directory_with_a_space_a_percent_and_a_non_ascii_name_round_trips_through_the_hook` for the same three; the PowerShell pair behind `pwsh`. In `crates/terminal-core/src/signals.rs`: `a_percent_encoded_bel_in_a_working_directory_is_decoded_as_a_byte_of_the_path` (the parser side, which `parse_osc7` should already pass).
- [ ] T073 [US8] Failing unit test in `crates/shell-integration/src/injection.rs` (or the file that embeds the assets): `no_hook_writes_the_working_directory_without_encoding_it`, which reads the four hook texts and fails on `${PWD}`, `$PWD` or `ProviderPath` reaching `__tervin_osc` / `__Tervin-Osc` outside the encoding function. A static check, because a regression here is one edited line in a shell script.
- [ ] T074 [US8] Write the brief `docs/superpowers/plans/2026-11-14-037-review-us8.txt` and run the review. Subject: each of `crates/shell-integration/assets/tervin.zsh`, `tervin.bash`, `tervin.fish`, `tervin.ps1` percent-encodes every byte of the directory outside `A-Za-z0-9/._~-` before it reaches OSC 7, in the shell's own builtins with no subprocess per prompt. Questions: a multi-byte character under each shell's locale (encode bytes, not characters: `LC_ALL=C` scoped to the function); the cost per prompt in bash 3.2, which macOS ships; whether `$HOST` / `$HOSTNAME` needs the same care; whether any other value a hook emits (the command line in OSC 7373, `$exit_code`) can carry a terminator; `assets/tervin.nu`, where nushell writes OSC 7 itself.
- [ ] T075 [US8] [REVIEW] Implement T074's change in the four hooks. T072 and T073 pass; every existing test in `real_shells.rs` passes unchanged, including `a_login_bash_pane_reports_all_four_prompt_marks_and_a_whole_command`.
- [ ] T076 [US8] [REVIEW] `crates/shell-integration/assets/tervin.nu`: no code change; its header comment says the working directory is nushell's own OSC 7 and that Tervin does not encode it. `SECURITY.md` says the same in the paragraph T071 wrote. Test first in `real_shells.rs`: `nushell_reports_a_directory_with_a_bel_in_its_name_however_nushell_encodes_it`, which records what nushell does (if it forges a marker, that is said in `SECURITY.md` as a known limit, with the nushell version). Strike H18.

---

## Phase 10: User Story 9 - The stores stay the size and the shape they claim (P3)

### US9.1 - retention

- [ ] T077 [BLOCKED: owner] [US9] Does `audit` age on the history retention setting (`history.retention_days`, 30 by default) or on a longer one of its own? Default built on: the same setting. The Ledger (`runs`) is never pruned by either.
- [ ] T078 [US9] Failing tests against a real SQLite file and a real spill directory, in the `mod tests` of `crates/block-engine/src/store.rs`: `retention_removes_an_old_block_its_search_row_its_annotations_and_its_spill_file_together`; `a_block_inside_the_window_and_its_spill_file_are_untouched`; `a_prune_that_fails_partway_leaves_every_row_it_started_with` (a failing statement inside the transaction; the row counts are unchanged); `a_spill_file_is_removed_only_after_its_row_is_gone` (a crash between the two leaves an orphan file, never a row pointing at nothing); `old_audit_rows_are_aged_and_the_ledger_is_not_touched` (`verify_ledger` gives the same answer before and after); `a_search_finds_nothing_from_a_pruned_block`.
- [ ] T079 [US9] Write the brief `docs/superpowers/plans/2026-11-14-037-review-us9-1.txt` and run the review. Subject: `Store::prune_blocks(days)` in `crates/block-engine/src/store.rs` deletes from `blocks`, `blocks_fts`, `block_annotations` and `annotations_fts` in one immediate transaction, returns the spill paths, and the caller removes the files after the commit; `Store::prune_audit(days)`; both called from `prune_history` in `crates/tervin-app/src/tasks.rs` beside `prune_events` and `prune_scrollback`. No column, table or `SCHEMA_VERSION`. Questions: does anything hold a `block_id` that outlives the Block (a `runs` row, a handoff snapshot, a notebook, `annotations_fts`); does deleting `audit` rows remove evidence the Ledger or the approvals surface reads; what the retention copy in Settings must now say it deletes.
- [ ] T080 [US9] [REVIEW] Implement T079's change in `crates/block-engine/src/store.rs` and `crates/tervin-app/src/tasks.rs`. `TaskProgress` stays a count with no total. T078 passes.
- [ ] T081 [US9] The retention row in Settings and `ui/src/lib/strings.ts` names what it deletes (commands and their output, and decisions older than the window), with its DOM test in `ui/src/surfaces/settings/`: `the_retention_setting_says_it_removes_commands_output_and_old_decisions`. `docs/ARCHITECTURE.md` (SQLite) says the same. Same commit as T080. Strike H19.

### US9.2 - two processes, one version behind

- [ ] T082 [P] [US9] Failing test in the `mod tests` of `crates/tervin-work/src/store.rs`, a real file stamped one version behind: `two_processes_opening_a_board_one_version_behind_both_succeed` (two threads, each its own `Store::open` on the same path, released together by a barrier, 20 rounds; both return `Ok`, the stamp is `SCHEMA_VERSION`, each step ran once: assert on the column or row the step adds, not on the stamp alone).
- [ ] T083 [P] [US9] Failing tests in the `mod tests` of `crates/block-engine/src/store.rs`: `two_processes_opening_a_workspace_one_version_behind_both_succeed` (the same shape), and `the_annotation_index_holds_each_annotation_once_after_two_opens_at_once` (`annotations_fts` row count equals `block_annotations` row count; the "can double" half of H20).
- [ ] T084 [US9] Write the brief `docs/superpowers/plans/2026-11-14-037-review-us9-2.txt` and run the review. Subject: in both `migrate` functions the transaction is `TransactionBehavior::Immediate` and the version is read again inside it, so the second process finds the file current and does nothing; `block-engine`'s batch and `reindex_annotations` move inside that transaction (`CREATE VIRTUAL TABLE` is transactional in SQLite; `journal_mode` stays in `configure`). No step and no `SCHEMA_VERSION` changes. Questions: the busy timeout a waiting opener needs, and whether `configure` sets one before `migrate`; whether `block-engine`'s documented order (version read first, batch, then steps) survives the move, given `tervin-work` already runs steps before the batch for a stated reason; `refuse_a_future_schema` under the same race.
- [ ] T085 [US9] [REVIEW] Implement T084's change in `crates/tervin-work/src/store.rs` and `crates/block-engine/src/store.rs`. The long comments in both `migrate` functions are corrected where the lock changes what they say. T082 and T083 pass; every existing migration test in both files passes unchanged. Strike H20.

### US9.4 - a Thread streaming for hours

- [ ] T086 [P] [US9] Failing tests. `ui/src/lib/store.threadcap.test.ts` (new): `a_thread_keeps_only_the_newest_events_in_memory_and_counts_what_it_dropped`, `the_cap_never_drops_an_event_a_waiting_state_depends_on` (an open permission request older than the cap still answers `threadsNeedingUser`). `ui/src/surfaces/terminal/terminal.dom.test.tsx`: `one_agent_event_renders_a_pane_at_most_once` (count renders of a pane through a real store update with one `appendThreadEvent`).
- [ ] T087 [US9] Implement the cap in `ui/src/lib/store.ts` (`appendThreadEvent`): a constant with its reason beside `MAX_HELD_EVENTS_PER_THREAD`, a per-Thread count of what was dropped, and derived Thread state computed before the drop so nothing waiting is lost. The Thread panel says "N earlier events are not shown" in words (`ui/src/lib/strings.ts`). First half of T086 passes.
- [ ] T088 [US9] Implement the selectors: `ui/src/surfaces/terminal/TerminalSurface.tsx` and the subscription near the top of `ui/src/App.tsx` read the fields they use through `useWorkspace(selector)` instead of the whole store. Scrollback stays in xterm; nothing per-frame enters React. Second half of T086 passes.
- [ ] T089 [US9] Write the brief `docs/superpowers/plans/2026-11-14-037-review-us9-4.txt` and run the review. Subject: `thread_events` (`crates/tervin-app/src/commands.rs`) gains an optional `before` cursor (the oldest event id or timestamp held) so the panel can load the page above the cap; the command keeps its name and its two existing arguments. Questions: the right cursor given how events are keyed in `block-engine`; whether retention (US9.1) can remove the page being asked for and what the panel then says.
- [ ] T090 [US9] Failing tests: in `crates/block-engine/src/store.rs`, a real file, `events_before_a_cursor_are_the_page_just_older_than_it_and_in_order`; in `ui/src/components/` beside the Thread panel's tests, `asking_for_earlier_events_loads_the_page_above_and_says_when_there_are_no_more`.
- [ ] T091 [US9] [REVIEW] Implement T089's change: the store query, `thread_events`, `threadEvents` in `ui/src/lib/api.ts`, and a "Show earlier events" control in `ui/src/components/ThreadPanel.tsx` that is never a silent disabled control. T090 passes. Strike H22.

---

## Phase 11: The five callers that ignore `writeToPane`'s answer (US3 remainder, H6)

A name holding a line break is refused at each of these today with no notice. Each gets the notice
`app.notice.notOneLine`, which the other callers already push. No protected area.

- [x] T092 [P] [US3] Failing DOM test `a_completion_holding_a_line_break_writes_nothing_and_says_why` beside `ui/src/components/CompletionMenu.tsx`'s tests. Landed in `ui/src/components/pane-oneline.dom.test.tsx`; seen failing on the missing notice.
- [x] T093 [P] [US3] Failing DOM test `a_file_whose_name_holds_a_line_break_is_not_typed_and_says_why` beside `ui/src/components/FileExplorer.tsx`'s tests. Landed in `ui/src/components/pane-oneline.dom.test.tsx`; seen failing on the missing notice.
- [x] T094 [P] [US3] Failing DOM test `a_directory_whose_name_holds_a_line_break_is_not_jumped_to_and_says_why` beside `ui/src/components/DirectoryJump.tsx`'s tests. Landed in `ui/src/components/pane-oneline.dom.test.tsx`; seen failing on the missing notice.
- [x] T095 [P] [US3] Failing DOM test `a_dropped_path_holding_a_line_break_writes_nothing_and_says_why` in `ui/src/components/pane-oneline.dom.test.tsx`. Seen failing on the missing notice.
- [x] T096 [P] [US3] Failing DOM test `a_palette_query_holding_a_line_break_is_not_typed_and_says_why` in `ui/src/components/palette.sources.dom.test.tsx`. Changed: the query is an `<input>`, whose value strips every line break, so this case cannot occur. Landed instead as `a_palette_query_with_no_shell_to_reach_is_not_typed_and_says_why` in `ui/src/components/pane-oneline.dom.test.tsx`, which asserts the stripping first and then the refusal the palette can meet (no shell); seen failing on the missing notice.
- [x] T097 [US3] Implement: each of the five call sites reads the answer and pushes the notice on `notOneLine`: `ui/src/components/CompletionMenu.tsx`, `FileExplorer.tsx`, `DirectoryJump.tsx`, the drop-path write in `TerminalPane.tsx`, the empty-state query in `CommandPalette.tsx`. T092 to T096 pass.
- [x] T098 [US3] Make ignoring the answer a compile error rather than a habit: no call of `writeToPane` in `ui/src` is an expression statement. Test first, a source-reading test in `ui/src/components/pane-oneline.dom.test.tsx` or beside it: `no_caller_of_write_to_pane_discards_its_answer`. Strike the "five callers" note from H6. Landed in `ui/src/components/pane-oneline.dom.test.tsx`, reading the syntax tree; seen failing with the five call sites listed before T097.

---

## Phase 12: Polish, documents and gates

- [ ] T099 SC-001: one table test in `crates/rules-engine/src/classify.rs` that holds every input of US1 AS1 to AS3 at or above its bare form and every AS4 input at Low: `every_wrapped_form_in_the_specification_rates_at_least_as_high_as_its_bare_form`. Written last so it reads the final classifier; if T001 to T004's tests already cover every row, this is the check and a note.
- [ ] T100 SC-002: confirm the three planted-symlink tests assert the outside file byte for byte (`a_committed_symlink_at_the_temp_name_does_not_redirect_a_save`, `a_notebook_save_never_writes_through_a_link_out_of_tervin`, and the notebook directory case); tighten any that compares length or existence only.
- [ ] T101 SC-003: `grep -rn '\[\\r\\n\]' ui/src --include='*.ts' --include='*.tsx'` finds one test of a line break on the path into `writeToPane`, in `TerminalPane.tsx`. Remove any second copy a caller still carries.
- [ ] T102 SC-004: read `SECURITY.md`, `docs/AGENTS.md` and `docs/ARCHITECTURE.md` against every landed task above and add what a commit left out. Run `pnpm exec vitest run --maxWorkers=4 ui/src/lib/docs.evidence.test.ts ui/src/lib/docs.cratemap.test.ts ui/src/lib/docs.claudemd.test.ts ui/src/lib/docs.readme.test.ts`.
- [ ] T103 `.warden/requirements.yaml`: add one requirement per story naming the test that holds it, in the shape the file already uses; `node scripts/warden.mjs --dry-run` prints the plan without error.
- [ ] T104 `cargo fmt`, `cargo clippy --workspace --all-targets`, and the NUL-byte sweep from `CLAUDE.md`, run with `bash`, over the tree.
- [ ] T105 The four gates, results recorded in the last commit's message with counts: `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`. `tests/e2e/app-launcher.test.ts` fails where `node` is Homebrew's; that is a known failure with its cause, not a regression, and is said as such.
- [ ] T106 Rebuild the daemon binary on PATH after T067 (`pnpm app:build` or the `cargo` equivalent) and confirm `tervin daemon status` reports the new protocol number, so a session of Rust edits does not start against a refused daemon.
- [ ] T107 Run the built half and the new half in the real application (`pnpm app`): a save through a planted symlink, a two-line insert, an edited approval with a held agent, a preview with the network off, a pane that is not reading beside one that is, a directory with a BEL in its name in zsh. Write what was seen. Whatever could not be driven is written as not verified in `docs/superpowers/TODO.md`; the spec's "None of it was run in the real application" is replaced by that list.
- [ ] T108 Write what stays open into `docs/superpowers/plans/2026-11-14-open-work-issues.md`: the classifier does not parse a foreign language (a non-literal command inside perl, php or awk is High, not Critical); `cargo +nightly publish`, sed's `e`, `GIT_CONFIG_PARAMETERS` and `git PUSH` if still Low after T017 and T018; the ancestor-directory race if T021 narrowed the claim; a same-user process rewriting the ledger's anchor; nushell's own OSC 7.
- [ ] T109 H25, a follow-up and not a fix: record in the same file that `awk -f file`, `find -exec {} \;` and any `case` statement now ask, and that whether ordinary work asks too often is to be watched in use. No test: nothing is claimed.

---

## Dependencies and execution order

- Phase 1 is a record. Phase 2 is the critical path: T017, T018, T020, T021, T023 then T027, T028, T029, then the commits T030 and T031. T024 to T026 and T032 do not wait on the review.
- T019, T047, T051 and T077 are owner decisions. Each has a default and blocks nothing; an answer that differs from the default is a change to the task that names it.
- Phase 4 (US1.2) needs T028's GO on the policy plan and T030.
- Each later review gate is local to its story: T042 before T044; T046 before T049; T050 before T053; T054 before T057; T061 before T063; T074 before T075 and T076; T079 before T080; T084 before T085; T089 before T091. In every story the failing tests may be written before the review runs; the protected file is not edited until it says GO.
- T034 after T031. T067 before T106. T087 before T091.
- `commands.rs` is edited by Phases 2, 5, 6 (US5.3) and 10 (US9.4): one at a time, or separate worktrees. `policy.rs` is edited by Phases 4 and 6 (US5.1): US1.2 first.
- Phase 12 last.

## Parallel opportunities

- T022, T024, T025, T026 beside the review loop (UI and `block-engine` files round 3 does not read).
- Phase 8 (`terminal-core`), Phase 9 (`shell-integration`), Phase 7 US6.2 (`mcp_server.rs`) and Phase 11 (`ui/src/components`) share no file with each other or with the review loop.
- T082 and T083 (two crates). T092 to T096 (five test files).

```text
Agent A: T017 to T031 (the review loop, classify.rs and commands.rs)
Agent B: Phase 8 then Phase 9 (terminal-core, shell-integration)
Agent C: Phase 11, then T086 to T088 (ui/src)
Agent D: T061 to T063, then T082 to T085 (mcp_server.rs, the two stores)
```

## Implementation strategy

1. Close the review: Phase 2. Nothing built is safe to call landed until round 3 says GO.
2. The gate's remaining holes, in priority order: US1.2 (Phase 4), US4.2 (Phase 5), the five callers (Phase 11).
3. What an approval covers: Phase 6.
4. What leaves the machine and what one pane can do to another: Phases 7 and 8.
5. Provenance and the stores: Phases 9 and 10.
6. Phase 12.

Commit per story, one concern per commit, naming the consistency tests that bind it:
`docs.evidence.test.ts` for any commit that cites a test in a document, `ipc.registered.test.ts`
for T057 and T091, `nothing_leaves_this_machine.rs` for T059, `capability_surface.rs` must stay
green throughout.
