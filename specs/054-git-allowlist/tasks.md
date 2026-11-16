# Tasks: git as an allowlist

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md)

**Tests**: required (CLAUDE.md, the testing standard). A test task comes before the code it proves and
must be seen failing first; the task's note says how it failed. A test is committed with the code
that makes it pass, never on its own and red, because a commit nobody can check out is worse than a
large one (CLAUDE.md, Style). Every test is named as a claim. The
classifier's tests call `classify` and `inspect` on strings, which is what the gate does, so nothing
under test is mocked. The table capture runs the real `git` and returns early, naming what was absent,
when git is missing or is not 2.54.0.

**The corpus property is kept.** `no_line_is_rated_below_the_reading_at_c1a352a` keeps both of its
assertions over the same 22,122 lines, and `a_more_accurate_reading_never_lowers_the_old_one` stays as
it is. Neither is edited except to share `corpus()` with the new corpus tests (T005).

**Gate**: T002 (the review in [review-gate.md](review-gate.md)) must be complete, with its findings
answered in that file, before any task marked `[REVIEW]`. Every task that touches
`crates/rules-engine/` is marked: the classifier is part of the rules engine, which CLAUDE.md
protects.

## Format: `[ID] [P?] [REVIEW?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an incomplete task)
- **[REVIEW]**: needs T002 before any code
- **[BLOCKED: owner]**: a decision only the owner can make; the default lets other tasks proceed
- **[Story]**: US1 to US4 from spec.md

---

## Phase 1: Decisions and the review

- [ ] T001 [BLOCKED: owner] Decide D1 to D17 in spec.md "Decisions for the owner". Every task below
  builds the default; a different answer changes the rows named against that decision and nothing
  else.
  - D1 unrecognised forms: High. D2 not read, so no allow rule covers them. D3 no abbreviation read.
  - D4 `git checkout <name>`: asks, `-`, `@{-N}`, `<name> --` Low; no repository read.
  - D5 `git branch -d`: asks. D6 lowering below `v3-p4-models` allowed above `c1a352a`, each line on
    the reviewed list. D7 and D8 the inert tables of FR-011 and FR-012.
  - D9 `commit --amend` asks. D10 `--no-verify` asks. D11 FR-014's remote shapes. D12 GIT_* program
    variables on a line with no git ask.
  - D13 and D14 out of the first version. D15 no Guided sentence where the floor decided.
  - D16 FR-019 and FR-020 as the first table. D17 no measurement over the owner's own history.
- [ ] T002 Request the review: the owner runs
  `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-054-review-brief.txt`
  against this branch, records the answer unedited in
  `docs/superpowers/plans/2026-11-1X-054-review-round1.md`, and each finding gets a disposition in
  [review-gate.md](review-gate.md) "Findings". A finding that changes FR-001 to FR-018 stops every
  `[REVIEW]` task until the spec is revised and reviewed again.

**Checkpoint**: decisions taken or defaulted, review answered. Nothing in the crate has changed.

---

## Phase 2: Evidence before the reading changes

- [ ] T003 [P] [REVIEW] Write `scripts/git-option-tables.sh` (plan.md, Design 6): in a temporary
  repository, `git --list-cmds=builtins`, and for each subcommand of FR-019 and FR-020
  `git <sub> --git-completion-helper-all` and `git <sub> -h`, into
  `crates/rules-engine/tests/fixtures/git-2.54.0/<sub>.txt`; refuse to write and print the version
  when `git --version` is not 2.54.0. Run it and commit the fixtures. Write
  `fixtures/git-2.54.0/revision-options.txt` by reading `revision.c:2316-2757` and
  `handle_revision_pseudo_opt` at the tag, one option per line with its source line, since no helper
  prints them (research R4). Record in this task the git version and date of the capture.
- [ ] T004 [P] Find every test outside `crates/rules-engine` that asserts the level, tier, reason or
  Guided sentence of a line running git (`crates/tervin-app/tests`, `crates/tervin-app/src`,
  `ui/src`, `tests/e2e`), and list each here with the level it asserts and the level the tables give
  it. No code change.
- [ ] T005 [REVIEW] In `classify.rs`'s tests, extract `corpus()` from
  `no_line_is_rated_below_the_reading_at_c1a352a` without changing what it returns, and add
  `record_the_merged_level_of_every_corpus_line_that_runs_git` (`#[ignore]`), which writes
  `crates/rules-engine/tests/fixtures/054/v3-p4-models-levels.tsv` (the line with `\`, tab and newline
  escaped, a tab, the level) when `TERVIN_054_RECORD` names the path. Run it on the tree **before any
  other change to the crate** and commit the fixture with the commit hash it was recorded at in the
  commit message. The floor test must pass unchanged in the same commit.
- [ ] T006 [P] [REVIEW] Write `crates/rules-engine/tests/fixtures/054/ordinary-git.txt`: at least 80
  ordinary git lines, one per row as `<level>\t<line>`, including every row of spec.md's "Ordinary
  lines" table and the shapes agents use (`git -C <dir> …`, `git log --format=…`, `git push -u origin
  HEAD`, `git worktree add`, `git tag`, `git config user.email`), each with the level the tables give
  it. Add `the_ordinary_git_lines_rate_as_the_fixture_says`. It fails now on the rows the tables move;
  note which.

**Checkpoint**: the merged levels and git's tables are on disk. The reading has not changed.

---

## Phase 3: Tests first (each must fail before Phase 4)

### User Story 1 - What Tervin has not read asks

- [ ] T007 [P] [REVIEW] [US1] In `crates/rules-engine/src/git.rs`'s test module (the module holds only
  tests and the empty types they need until T013; whichever commit first adds the file also names
  `rules-engine/src/git.rs` in `docs/ARCHITECTURE.md`, which `docs.cratemap.test.ts` requires),
  table-driven, each failing first:
  - `a_git_subcommand_tervin_does_not_know_asks_and_no_allow_rule_covers_it`: `git co main`,
    `git frobnicate`, `git $sub`, `git whatchanged`; `covers_everything_that_runs(Program("git"), …)`
    is false for each.
  - `an_abbreviated_long_option_asks_whatever_git_would_take_it_for`: `git reset --har`,
    `git push --mirr origin`, `git push --forc origin main`, `git commit --am`,
    `git clone --conf core.sshCommand='git -C /p reset --hard; ssh' host:repo` (round 6 finding 7).
  - `an_option_value_is_consumed_before_the_option_after_it_is_read`: `git restore --pathspec-from-file --staged`,
    `git restore --pathspec-from-file -S` ask (round 6 finding 5); `git restore --staged --pathspec-from-file=list`
    stays Low.
  - `a_redirection_anywhere_in_a_git_command_is_removed_before_the_subcommand_is_found`:
    `git </dev/null checkout -f -- .`, `git </dev/null push --force origin main`,
    `git 2>/dev/null branch -D topic`, each as risky as the line without the redirection (round 6
    finding 3); `git status>out` asks; `git log > notes.txt` stays Low.
  - `a_word_that_could_become_an_option_asks_where_the_subcommand_has_one_that_is_not_low`:
    `: "${x[0]:=--force}"; git push "$x" origin main`, `: "${x::=--force}"; git push "$x" origin main`
    (round 6 finding 1), `git log "$base"..HEAD`, `git push origin "$branch"`; `git add "$file"`,
    `git status "$dir"`, `git push origin "refs/heads/$b"` stay Low.
  - `a_quoted_expansion_in_a_value_position_is_one_word_and_is_read`: `b=x; git switch -c "$b"`,
    `git commit -m "$msg"`, `git -C "$dir" status` Low.
  - `an_unquoted_expansion_in_a_value_position_asks`: `git commit -m $msg`, `git switch -c $b`.
  - `a_variable_git_reads_set_anywhere_on_the_line_asks_unless_it_is_inert`:
    `set -a; GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=remote.origin.mirror GIT_CONFIG_VALUE_0=true; git push origin`
    (round 6 finding 2), `GIT_PAGER=less git log`, `GIT_CONFIG_GLOBAL=/dev/null git commit -m x`,
    `HOME=/tmp/x git status`, `declare -n r=GIT_PAGER; r=x; git log`, `export "$n"=x; git log` ask;
    `GIT_PAGER=cat git log`, `env GIT_PAGER=cat git log`, `GIT_OPTIONAL_LOCKS=0 git status`,
    `GIT_DIR=.git git status`, `git commit -m 'set EDITOR'`, `echo $GIT_PAGER` stay Low.
  - `a_program_variable_set_through_set_a_is_read_as_the_command_it_holds`:
    `set -a; GIT_SSH_COMMAND='git -C /project reset --hard; ssh'; git fetch` is as risky as
    `git -C /project reset --hard` (round 6 finding 2).
  - `configuration_on_the_line_is_low_only_for_an_inert_key`: `git -c user.name=x reset HEAD~1`,
    `git -c core.abbrev=12 branch topic`, `git -c user.name="$NAME" commit -m x` Low;
    `git -c push.default=matching push`, `git -c remote.origin.mirror=true push origin`,
    `git -c core.pager=less log`, `git --config-env=user.name=N status` ask.
  - `a_git_command_whose_words_continue_from_its_input_asks`: `xargs git push origin`,
    `find . -name '*.orig' -exec git rm {} +`.
  - `git_s_own_options_are_read_exactly`: `git --exec-path=/tmp/x status`, `git --frobnicate status`
    ask; `git --no-pager log`, `git -C repo status`, `git --version`, `git help log`, `git push -h`
    stay Low.

### User Story 2 - Destructive forms are named

- [ ] T008 [P] [REVIEW] [US2] In the same module, each failing first:
  - `a_push_refspec_with_no_source_deletes_and_asks_as_delete_does`: `git push origin :main`,
    `git push origin :refs/tags/v1` equal `git push origin --delete main` in level and reason (round 6
    finding 4). `the_lone_matching_refspec_is_not_read_as_a_deletion`: `git push origin :` Low.
  - `deleting_a_local_branch_tag_or_symbolic_ref_asks`: `git branch -d merged`, `git tag -d v1`,
    `git symbolic-ref --delete refs/remotes/origin/HEAD` (round 6 finding 9; D5).
  - `pruning_refs_on_fetch_or_remote_asks`: `git remote prune origin`,
    `git fetch --prune --prune-tags origin`, `git fetch -p` (round 6 finding 9).
  - `expiring_reflogs_and_every_gc_repack_or_prune_asks`: `git reflog expire --all`,
    `git reflog drop --all`, `git gc`, `git gc --prune`, `git gc --no-prune`,
    `git repack --cruft -d --cruft-expiration=now`, `git prune --dry-run --no-dry-run`, `git prune -n`
    (round 6 findings 6 and 10).
  - `checkout_with_one_plain_operand_asks_because_the_line_cannot_say_branch_or_file`:
    `git checkout README.md`, `git checkout main` ask with the FR-016 reason; `git checkout -`,
    `git checkout @{-2}`, `git checkout main --`, `git checkout -b topic`, `git checkout --detach HEAD~1`
    stay Low (round 6 finding 8; D4).
  - `plumbing_that_overwrites_the_work_tree_and_abandoning_a_resolution_ask`: `git checkout-index -af`,
    `git read-tree --reset -u HEAD`, `git rebase --abort`, `git rebase --skip`, `git merge --abort`,
    `git cherry-pick --abort` (round 6 finding 8).
  - `amending_a_commit_or_skipping_hooks_asks`: `git commit --amend --no-edit`,
    `git commit --no-verify -m x`, `git push --no-verify origin main` (D9, D10).
  - `a_dry_run_is_decided_by_the_last_toggle_and_lowers_only_rm_and_clean`: `git rm -nf x`,
    `git clean -n -fdx` Low; `git rm -n --no-dry-run -f x`, `git clean --dry-run --no-dry-run -f` ask
    (FR-018).
  - `a_remote_named_by_a_transport_helper_or_a_local_path_asks`: `git fetch 'ext::sh -c x'`,
    `git clone file:///tmp/r`, `git push ../other main` ask; `git clone https://host/r`,
    `git clone git@host:org/r.git`, `git fetch upstream` Low (D11).
  - `a_line_that_sets_a_variable_git_runs_as_a_program_asks_with_no_git_on_it`:
    `export GIT_SSH_COMMAND='ssh -i k'`, `GIT_EXTERNAL_DIFF=/tmp/x` ask; `export GIT_PAGER=cat`,
    `export EDITOR=vim` stay Low (D12).

### User Stories 3 and 4 - The properties

- [ ] T009 [REVIEW] [US3] [US4] In `classify.rs`'s tests, each failing first where it can:
  - `no_git_segment_is_low_unless_a_low_table_entry_read_every_word`: over `corpus()`, for every
    expanded git segment the reader rates Low, `Reading::consumed_by` has one entry per word (FR-023).
  - `every_line_whose_level_changed_from_v3_p4_models_is_on_the_reviewed_list`: compares `corpus()`
    with T005's fixture and `fixtures/054/changed.tsv`, fails both ways, and prints counts by
    direction and by rule (FR-024). It fails until T016.
  - `the_tables_hold_exactly_the_options_git_2_54_0_lists`: every option in T003's fixtures has an
    entry with a class, and no entry names an option the fixtures lack (FR-026).

### Guided

- [ ] T010 [P] [REVIEW] In `explain.rs`'s tests, each failing first:
  - `a_remote_deletion_by_refspec_is_explained_as_a_deletion`: `git push origin :main` gets
    "Deletes branches or tags on the remote."; remove it and `git branch -d old-work` from
    `a_command_the_classifier_cannot_describe_gets_no_sentence` in the same commit, and add both to
    `CORPUS` so `a_guided_explanation_is_one_sentence_or_none` reads their sentences.
  - `a_git_form_tervin_did_not_read_is_explained_by_what_it_did_not_read`: `git co main`,
    `git reset --har`, `git push origin "$branch"`: one sentence, no flag, and the sentence is a
    not-read reason, never a description of the command's effect.
  - `a_line_whose_level_the_floor_decided_gets_no_sentence`: `git clean -nd` (the old reading says it
    deletes), `git -C rebase status` (D15).

**Checkpoint**: every test above is written and seen failing, each failure noted on its task.

---

## Phase 4: Implementation

- [ ] T011 [REVIEW] `WordShape` on `Segment`, computed in `parse_segment`, sliced in `child_of`, and
  `continues_from_input` set in the `xargs` and `find` arms (plan.md, Design 1). Tests first:
  `every_word_keeps_its_quoting_through_a_wrapper` (`nice git push origin "$b"`, `bash -c 'git push origin "$b"'`)
  and `a_shape_scan_that_disagrees_with_the_splitter_reads_every_word_as_unquoted`.
- [ ] T012 [REVIEW] `parse_segment` keeps an assignment-only segment that sets a variable git reads;
  `git::environment_written` replaces `names_written` and `computed_here`; D12's check in `expand`
  (plan.md, Design 2). T007's environment rows and T008's D12 rows pass.
- [ ] T013 [REVIEW] `crates/rules-engine/src/git.rs`: the tables (FR-004, FR-019, FR-020) with a
  one-line reason on every entry, and `read` (plan.md, Design 3). T007, T008 and T009's table test
  pass on the module alone.
- [ ] T014 [REVIEW] Wire `git::read` into `expand_one` and `classify_segment` and remove what it
  replaces (plan.md, Design 4); `Finding` becomes `pub(crate)`. In the same commit move every test in
  plan.md "Tests whose claims change", each with a comment naming the requirement that moved it, and
  every test T004 found. `no_line_is_rated_below_the_reading_at_c1a352a` and
  `a_more_accurate_reading_never_lowers_the_old_one` pass unchanged.
- [ ] T015 [REVIEW] Guided: `FLOOR_REASON` and the `None` in `from_matched_rule` (plan.md, Design 5);
  correct the doc comments in `explain.rs` that say `git push origin :main` gets no sentence. T010
  passes.
- [ ] T016 [REVIEW] Run `every_line_whose_level_changed_from_v3_p4_models_is_on_the_reviewed_list`
  with `--nocapture`, write its listed lines to `fixtures/054/changed.tsv`, and stop: the owner reads
  every line, and every line lowered relative to `v3-p4-models` by name (D6). Commit only after the
  owner has. Record the printed counts in this task.
- [ ] T017 [P] `SECURITY.md` "Known gaps": configuration and the environment before the line, closed
  by D4's repository read if the owner ever takes it. `docs/ARCHITECTURE.md` "Rules": the allowlist
  paragraph (plan.md, Design 8).
- [ ] T018 [P] [REVIEW] `cargo bench -p rules-engine` before T014 and after T015; record both in this
  task. A slowdown above twice the old figure on any benchmark line is reported to the owner before
  merge.

---

## Phase 5: Verification

- [ ] T019 `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`,
  `pnpm typecheck`, `cargo fmt`, `cargo clippy`, and CLAUDE.md's NUL sweep run with `bash`. Record each
  count.
- [ ] T020 Write the review brief for the built change (the diff from the merge base, the reviewed
  list, every round 6 finding with the test that holds it), in the form of
  `docs/superpowers/plans/2026-11-16-054-review-brief.txt`; the owner runs it and records it as
  round 2.
- [ ] T021 Replace spec.md's estimate under "Approval fatigue" with T016's counts; comment on #165
  and #166 with what 054 closed and what stays open (spec.md "Round 6, #165 and #166"); close neither
  until the branch merges.

## Dependencies

T001 and T002 first. T003 to T006 before Phase 3; T005 before any change to the reading. Phase 3
before Phase 4. T011 and T012 before T013's wiring; T013 before T014; T014 before T015 and T016.
T016 before T019 and T021.
