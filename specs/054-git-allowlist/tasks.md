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
assertions over the same 22,122 lines, frozen as a committed fixture before anything changes so that
editing the source files they were read from cannot change them (T005; round 1 P3), and
`a_more_accurate_reading_never_lowers_the_old_one` stays as it is. Neither is edited except to read
`corpus()` from that fixture and `added_cases()` beside it.

**Gate**: T002 (the review in [review-gate.md](review-gate.md)) must have returned GO, with every
finding answered in that file, before any task marked `[REVIEW]`. Rounds 1 to 6 each returned
NO-GO and are answered; round 7 returned GO on 2026-11-16, with three P3 corrections carried. Every task that touches
`crates/rules-engine/` is marked: the classifier is part of the rules engine, which CLAUDE.md
protects.

## Format: `[ID] [P?] [REVIEW?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an incomplete task)
- **[REVIEW]**: needs T002 before any code
- **[BLOCKED: owner]**: a decision only the owner can make; the default lets other tasks proceed
- **[Story]**: US1 to US4 from spec.md

---

## Phase 1: Decisions and the review

- [x] T001 **Decided 2026-12-10 by the coordinator, as the owner asked: turn it on; finish it and have it reviewed.** [was BLOCKED: owner] Decide D1 to D18 in spec.md "Decisions for the owner". Every task below
  builds the decided answer or, where there is none yet, the default; a different answer changes the
  rows named against that decision and nothing else.
  - **Decided 2026-11-16 by the owner, through the coordinating session:**
    - D4 `git checkout <name>`: read the repository's branch list; a branch switch is Low, anything
      else asks (FR-016, FR-028 to FR-031; T022, T023, T025, T027).
    - D5 `git branch -d` asks. D9 `commit --amend` asks. D10 `--no-verify` asks.
    - D14 Claude Code's commit form is read in 054: the two shapes of FR-032 (T024, T026).
    - D18 confirmed (after round 1): the floor reads the line with a recognised message body
      replaced, for exactly FR-032's shapes, and nothing else may rate below `c1a352a` (FR-034).
    - D19 (after round 1): the promise a Low git line makes, with its two stated exclusions
      (spec.md "What a Low git line promises").
    - D21 (after round 2): a stash entry removed by a successful `git stash pop`, or by `git stash
      drop` of an entry that has been applied, is a stated exception to outcome 3; `pop` stays Low,
      and `drop` and `clear` ask because the line cannot show whether an entry was applied (T008).
    - D22 (after round 2): outcome 2 protects the contents of tracked files in the work tree; a
      staged-only version is not protected, and `git add`, `git restore --staged` and
      `git reset <path>` stay Low (T008).
    - D23 (after round 3, through the coordinating session's question prompt): commits held only by
      git's transient operation state (`MERGE_HEAD`, `CHERRY_PICK_HEAD`, `REVERT_HEAD`,
      `FETCH_HEAD`, `ORIG_HEAD`, the sequencer's to-do list and saved options, a merge's saved
      autostash) are not protected by outcome 3, the automatic application of a saved autostash
      included; `commit`, `reset`, `fetch` and `merge --continue` stay Low (T008, T017).
  - **Decided 2026-11-16 by the coordinating session after round 3**, which holds the architecture
    and security decisions (`CLAUDE.md`), not put to the owner: D24 plain literal words only
    (FR-005); D25 everyday options only (FR-004, FR-019, FR-020); D26 every `git config` write asks;
    D27 every saving `git stash` asks. **Asked of the coordinating session after round 3:** whether
    D24 reaches every word and segment on the line, as FR-009 reads it; confirmed after revision 5,
    and D34's recorded reason rests on it.
  - **Decided 2026-11-16 by the coordinating session after round 4**, not put to the owner: D28
    `printf` leaves FR-009's list (T007, T012); D29 an unquoted `=` only directly after an option's
    name, and, as revision 5 reads it, in an assignment and in `-c`'s value (T007, T011); D30
    formats, date formats and sort keys Low only by name (T003, T007, T013); D31 the inert tables
    narrowed to what cannot turn on signing, verification or a program (T007, T013); D32 `AUTO_MERGE`
    read into D23's list, the coordinating session's reading and not a new owner decision (T008,
    T017); D33 a push refspec Low only as `HEAD` or a plain branch name alone, superseded by D38
    (T008, T013); D34 D19's
    fourth reading confirmed (T017). **Put back to the coordinating session by revision 5:** how
    far D34's reason reaches on a line with no git, D33's residual, and revision 5's reading of D29
    (spec.md, review-gate.md "Decisions recorded").
  - **Confirmed 2026-11-16 by the coordinating session after revision 5**, not put to the owner:
    revision 5's reading of D29 (the `=` of an assignment the shell reads and of `-c`'s value stay
    plain; `env NAME=value` asks; T007, T011); revision 5's removals beyond D31's list (`column.ui`,
    `core.autocrlf`, the `color.*` and `advice.*` families; T007); and revision 4's reading that
    FR-009 reaches every word and segment on the line (T007, T012).
  - **Decided 2026-11-16 by the coordinating session after revision 5**, not put to the owner: D35
    only `HEAD` is a Low push source, alone, with no destination, which closes D33's residual and
    makes `git push origin main` ask, superseded by D38 after round 5 (T006, T008, T013). D36 a builtin that sets shell state asks on every line, extending D12, with one
    form of `set` kept Low for its control-flow options; revision 6's shell checks took `-x` and
    `-o xtrace` out of that form, and its reading adds `readonly`, `float`, `autoload`,
    `functions`, `hash`, `enable`, `disable`, `zmodload` and zsh's `commands` (spec.md FR-035;
    T029, T030).
  - **Confirmed 2026-11-16 by the coordinating session after revision 6**, not put to the owner:
    revision 6's additions to D36, because each only makes a line ask (T029, T030); the relief for
    `set -euo pipefail`, a cluster of `e` and `u` ending in `o` whose next argument is `pipefail`,
    `errexit` or `nounset`, which the shells read as the separate kept forms (R21; T029, T030); and
    round 3's
    (c), the narrowing of git's own options (FR-004) and of FR-011, and `help` asking, which round 4
    found sound (T007's `git_s_own_options_are_read_exactly`).
  - **Decided 2026-11-16 by the coordinating session after revision 6**, not put to the owner: D37
    D34's reason is claimed by where a line runs, not for a list of variables a shell or git reads
    as code (spec.md FR-036): within a line FR-009 allows only inert assignments; across lines state
    carries only in a shell that persists, so the reason holds where each command starts fresh,
    observed per runtime (T031) and claimed for none before; in a pane the earlier lines are the
    person's or consented to. D36 stays as built; the variables join #166 (T021). FR-027's wording
    names each runtime not yet observed (T017).
  - **Decided 2026-11-16 by the coordinating session after round 5**, not put to the owner: D38
    no push is Low, with or without a refspec, `HEAD` included, because a push changes refs on a
    remote Tervin cannot read; it supersedes D33 and D35, and making a push Low through evidence of
    the remote's refs is not this specification (T006, T007, T008, T010, T013).
    D39 the pane claim is narrowed to lines Tervin rates: earlier lines in a persistent pane are the
    person's own, were consented to, or were written by a same-user process outside Tervin's gate
    (the PTY daemon's socket, another tmux client on a control-mode pane, `tervin ctl send-text
    --submit` with External control on), which no promise covers; switching External control on is
    the owner's grant to such processes, which answers revision 7's `ctl` finding; an agent's line
    that names such a route asks (spec.md FR-036, FR-037; T017, T032, T033).
  - **Decided 2026-11-16 by the coordinating session after round 6**, not put to the owner: D40
    FR-037 is a rule over the line's text, not a parser of each program's options: a line asks when
    `tmux`, `screen`, `socat`, `osascript`, `nc`, `ncat` or `netcat` is a whole word anywhere in its
    text, quoted strings and other programs' arguments included; when `tervin` is followed by `ctl`
    anywhere, but a read verb in command position; and when a word holds the daemon socket's file
    name or Tervin's run directory. `git log --grep tmux` and `echo screen` ask, `nc` to a TCP port
    asks, and a line with no named word on it is outside the claim, by reading (i) (spec.md FR-037;
    T032, T033). Revision 9's readings of its words, each only making a line ask, are built and
    put back to it (review-gate.md (j)), and relief for Claude Code's two message bodies, which
    never run, is put to it and not built (review-gate.md (k)).
  - **Directed 2026-11-16 by the coordinating session after round 6**: T007's D34 row moves to
    `GIT_AUTHOR_DATE=n; git status`, round 4's push line asking with every push (round 6 finding 3);
    round 6's P3 notes are carried into FR-035, FR-037, Design 2, T029 and T032.
  - **Put to the owner by revision 7, and still the owner's:** ACP `terminal/create`'s `env`, which
    no classified line shows (spec.md FR-036; research R22; issue #200; review-gate.md
    "Unsettled"). Revision 7's other route, `tervin ctl send-text --submit`, is D39's.
  - **Confirmed 2026-11-16 by the coordinating session, after round 2** (not by the owner
    directly): D19's three readings. Configuration and what it runs are the owner's, as hooks are,
    which makes outcomes 1 to 3 conditional on configuration (FR-027's wording says so, T017);
    repository files git did not write are outside the promise.
  - **Default, needs the owner's confirmation:** D20, follows from D19: a change the index hides
    with `--assume-unchanged` is protected. It decides no row in revision 4: every saving stash asks
    under D27 whatever D20 says, so `git.stash_reset` is not built. If declined, `SECURITY.md` names
    the exception and nothing else changes.
  - **Defaults, not yet decided:** D1 unrecognised forms High. D2 not read, so no allow rule covers
    them. D3 no abbreviation read. D6 lowering below `v3-p4-models` allowed above `c1a352a`, each
    line on the reviewed list. D7 and D8 the inert tables of FR-011 and FR-012. D11 FR-014's remote
    shapes. D12 GIT_* program variables on a line with no git ask. D13 out of the first version.
    D15 no Guided sentence where the floor decided. D16 FR-019 and FR-020 as the first table. D17 no
    measurement over the owner's own history.
  - **Still the owner's, 2026-11-16 build.** Built on the defaults where nothing was decided: D1
    (High), D2 (not read, so no allow rule covers it), D3 (no abbreviation read), D6 (lowering below
    `v3-p4-models` only on the reviewed list, T016), D7 and D8 (FR-011's and FR-012's tables), D11
    (FR-014's shapes), D12 (GIT_* program variables ask on a line with no git), D13 (out), D15 (no
    Guided sentence where the floor decided), D16 (FR-019 and FR-020 as the first table), D17 (no
    measurement over the owner's history), D20 (decides no row). Unblocked by the owner deciding them;
    a different answer changes the rows named against it.
  - **Ticked 2026-12-18** (`feat-gitallow-054`): the coordinator answered for the owner on 2026-12-10
    ("turn it on; finish it and have it reviewed", SPEC-DECISIONS.md and OWNER-BATCH.md), so every
    decision above stands as recorded and each one the owner did not take stands on its default. The
    allowlist is on in `v3-p4-models` since #235 (`8219d6f8`).
- [x] T002 The review, until it returns GO. GO at round 7.
  - [x] Round 1: run 2026-11-16 against `8972c0a`, recorded unedited in
    `docs/superpowers/plans/2026-11-16-054-review-round1.md`: NO-GO on thirteen findings and P3
    notes, each answered in [review-gate.md](review-gate.md) "Round 1 findings and answers" by
    revision 2 of these documents.
  - [x] Round 2: run 2026-11-16 against `650a457`, recorded unedited in
    `docs/superpowers/plans/2026-11-16-054-review-round2.md`: NO-GO on six P2 findings and six P3
    notes, each answered in review-gate.md "Round 2 findings and answers" by revision 3 of these
    documents.
  - [x] Round 3: run 2026-11-16 against `ad1d5c3`, recorded unedited in
    `docs/superpowers/plans/2026-11-16-054-review-round3.md`: NO-GO on six P2 findings and four P3
    notes, each answered in review-gate.md "Round 3 findings and answers" by revision 4, which
    shrinks the Low surface (D24 to D27) rather than adding cases.
  - [x] Round 4: run 2026-11-16 against `cdf7864`, recorded unedited in
    `docs/superpowers/plans/2026-11-16-054-review-round4.md`: NO-GO on seven P2 findings and three P3
    notes, each answered in review-gate.md "Round 4 findings and answers" by revision 5, which takes
    each form off the Low surface (D28 to D33) or rests it on D34.
  - [x] Round 5: run 2026-11-16 against `ad83c16`, recorded unedited in
    `docs/superpowers/plans/2026-11-16-054-review-round5.md`: NO-GO on three P2 findings and five P3
    notes, each answered in review-gate.md "Round 5 findings and answers" by revision 8, which
    takes push off the Low surface (D38), narrows the pane claim (D39) and specifies FR-037.
  - [x] Round 6: run 2026-11-16 against `44c3b38`, recorded unedited in
    `docs/superpowers/plans/2026-11-16-054-review-round6.md`: NO-GO on three P2 findings and two P3
    notes, each answered in review-gate.md "Round 6 findings and answers" by revision 9, which reads
    FR-037 over the line's text (D40) and corrects T007's Low push.
  - [x] Round 7: run 2026-11-16 against `66683ed`, recorded unedited in
    `docs/superpowers/plans/2026-11-16-054-review-round7.md`: **GO for revision 9 as the basis for
    tasks.md**, no P1 or P2. Its three P3 corrections are carried into spec.md and plan.md and
    disposed of in review-gate.md "Findings, round 7".

**Checkpoint**: decisions taken or defaulted, review answered. Nothing in the crate has changed.

---

## Phase 2: Evidence before the reading changes

- [x] T003 [P] [REVIEW] Write `scripts/git-option-tables.sh` (plan.md, Design 6): in a temporary
  repository, `git --list-cmds=builtins`, and for each subcommand of FR-019 and FR-020
  `git <sub> --git-completion-helper-all` and `git <sub> -h`, into
  `crates/rules-engine/tests/fixtures/git-2.54.0/<sub>.txt`; refuse to write and print the version
  when `git --version` is not 2.54.0. Run it and commit the fixtures. Write
  `fixtures/git-2.54.0/revision-options.txt` by reading `revision.c:2316-2757` and
  `handle_revision_pseudo_opt` at the tag, one option per line with its source line, since no helper
  prints them (research R4). Write `fixtures/git-2.54.0/rev-parse.txt` the same way from
  `builtin/rev-parse.c`, marking `--parseopt` and `--sq-quote` as first-word modes, and note in
  `shortlog.txt` that its own options and the revision options form one table, the unknown ones
  going to `parse_revision_opt` (round 1 P3; round 2 P3 12). Record, per subcommand, which options
  are its dry run (`push -n`/`--dry-run`, `fetch --dry-run`, `mv -n`, `remote prune -n`,
  `worktree prune -n`, `reflog expire -n`, `rm -n`, `clean -n`), which FR-025 reads, and for
  `commit` git's derivation rather than a list: `--dry-run`, or a final status format from
  `--short`, `--porcelain`, `--long`, or `-z` where none was chosen, with the `builtin/commit.c`
  lines it comes from (`finalize_deferred_config`, `parse_and_validate_options`; round 2 P3 7).
  The same script writes `fixtures/shells/zsh-5.9.txt` and `fixtures/shells/bash-3.2.57.txt`, the
  builtins and reserved words FR-009 reads (plan.md Design 6), and `fixtures/git-2.54.0/provenance.txt`,
  the tag's commit and the blob hash at the tag of every git source file spec.md and research.md
  cite (round 3 P3 7), `abspath.c`, `branch.c`, `builtin/branch.c`, `builtin/commit.c`,
  `builtin/fetch.c`, `builtin/receive-pack.c`, `builtin/reset.c`, `column.c`, `commit-reach.c`,
  `editor.c`, `pager.c`, `pretty.c`, `ref-filter.c`, `refs/files-backend.c`,
  `refs/reftable-backend.c`, `remote.c`, `sequencer.c`, `Documentation/git-push.adoc` and
  `Documentation/config/pretty.adoc` among them (R20). Write `fixtures/git-2.54.0/named-values.txt`:
  the built-in pretty names from `pretty.c`'s `builtin_formats`, the date names from `date.c`'s
  `parse_date_format`, and the ref-filter atoms from `ref-filter.c`'s `valid_atom`, each marked as
  on D30's lists or not, so a test can hold that every listed name is one git defines (round 4
  finding 3). Record in this task the git version and date of the capture.
  - **Done 2026-11-16**, `324c587a`. Captured with `git version 2.54.0 (Apple Git-157)` at
    `/usr/bin/git`, zsh 5.9 and bash 3.2.57, on 2026-11-16; v2.54.0's commit is `94f05775`. 147
    builtins; 47 subcommand files and 46 mode files; 60 source files in `provenance.txt`, none cited and
    missing. Two things found on the way: config's legacy option table (`--get`, `--list`, `--unset`) is
    on no helper's output in 2.54.0, so `config.txt` gained a `## options` section read by hand from
    `builtin/config.c` (lines 66-117, 1345-1371), carried over by the script as `rev-parse.txt`'s is;
    and git lists `--dry-run` for `add`, `pull` and `reflog delete` too, which FR-025's list does not
    name and the reader treats as `pull`'s and `add`'s dry runs. The script was not rerun after the
    `config.txt` section was added, so its own check of those rows' cited lines is unverified; the lines
    were read against the source at the tag by hand.
- [x] T004 [P] Find every test outside `crates/rules-engine` that asserts the level, tier, reason or
  Guided sentence of a line running git (`crates/tervin-app/tests`, `crates/tervin-app/src`,
  `ui/src`, `tests/e2e`), and list each here with the level it asserts and the level the tables give
  it, and every test anywhere that asserts a level for a line with no git that runs a command
  spec.md FR-035 names (none in `crates/rules-engine/src`, searched on 2026-11-16). List too every caller of `rules_engine::classify` and `rules_engine::inspect` outside the crate
  (read 2026-11-16: `tervin-app/src/commands.rs`, `agent-runtime` `claude/mod.rs`, `claude/normalize.rs`,
  `acp/mod.rs`, `acp/normalize.rs`, `codex/app_server.rs`, and `agent-runtime/tests/acp_session.rs`)
  with where its directory comes from, which is what T027 decides on. No code change.
  - **Done 2026-11-16** (read-only survey). Outside `crates/rules-engine`, one test asserts a
    level that moves: `a_compound_line_arrives_as_two_commands_with_a_tier_each`
    (`tervin-app/src/commands.rs`), the `git push` row Low, now High (D38), moved in `9fed2920`; the
    UI stub it was copied into, `SUDO_AND_PUSH_PARSE` in `ui/src/app.completion.dom.test.tsx`, was
    refreshed in the same commit. Three more there assert only `enforceable`, a Critical force push or
    the IPC field names, and stay. UI fixtures that hard-code a git level or Guided sentence
    (`blocks.guided.dom.test.tsx`, `steprunner.test.ts`, `workflows.dom.test.tsx`) are stubs that assert
    outcomes, not levels. No test outside the crate asserts a level for a line with no git that FR-035,
    FR-037 or D12 names. Callers of `classify`/`inspect` outside the crate, and where their directory
    comes from: `commands.rs` `inspect_line` (the pane's OSC 7 directory or the project root),
    `evaluate_action` and `ctl.rs` `send_text` (through `RulesEngine::evaluate`, the request's or the
    pane's directory), the Claude adapter (`gate_events` and the normalizer: the launch `cwd` or the
    stream's `system/init`; the PreToolUse hook: the payload's `cwd`), ACP (`config.cwd`, and
    `handle_terminal_create` classifies with the session's directory, not the request's own `cwd`),
    Codex app-server (the request's `cwd` or `config.cwd`), Muse (`config.cwd`), and the tests. All stay
    on `classify` (T027).
- [x] T005 [REVIEW] In `classify.rs`'s tests, extract `corpus()` from
  `no_line_is_rated_below_the_reading_at_c1a352a` without changing what it returns, write its lines
  once to `crates/rules-engine/tests/fixtures/054/corpus.txt` (`\`, tab and newline escaped), and
  make `corpus()` read that fixture from then on; add `added_cases()` beside it, empty now, which
  later tasks fill and which is never written into the fixture (plan.md Design 7; round 1 P3). Add
  `record_the_merged_level_of_every_corpus_line_that_runs_git` (`#[ignore]`), which writes
  `crates/rules-engine/tests/fixtures/054/v3-p4-models-levels.tsv` (the line escaped the same way, a
  tab, the level) when `TERVIN_054_RECORD` names the path. Run both on the tree **before any other
  change to the crate** and commit the two fixtures with the commit hash they were recorded at in the
  commit message. The floor test must pass unchanged in the same commit, over 22,122 lines read from
  the fixture.
  - **Done 2026-11-16** at the crate as merged in `dea9f738` (unchanged at `59a006f4`). The corpus is
    **22,214 lines**, not 22,122: the merge brought spec 003's `classify_subject` and its tests into
    `classify.rs`, whose literals the corpus reads, and the fixture was written from that file as
    committed (read with `git show`, since the extraction itself edits the file). NUL and carriage
    return are escaped beside `\`, tab and newline, because the corpus holds a `\0` literal and a
    NUL would make the fixture binary to `git` and `grep` (CLAUDE.md). The levels fixture holds
    4,961 distinct lines that run git: 771 Low, 38 Moderate, 1,882 High, 2,270 Critical. Both floor
    assertions pass over the fixture; the old reading raised 79 lines.
- [x] T006 [P] [REVIEW] Write `crates/rules-engine/tests/fixtures/054/ordinary-git.txt`: at least 80
  ordinary git lines, one per row as `<level>\t<line>`, including every row of spec.md's "Ordinary
  lines" table and the shapes agents use (`git -C <dir> …`, `git log --format=…`, `git push -u origin
  HEAD` (High since D38), `git worktree add`, `git tag`, `git config user.email`, `git stash`, `git stash push -- src`,
  `git log --format=%h -1` and `git for-each-ref --format='%(refname:short)'` (both High since D30),
  `git push origin HEAD:topic` (High since D33), `git push origin main` (High since D35),
  `git push origin HEAD`, `git push -u origin HEAD` and `git push` (High since D38),
  `git branch --sort=-committerdate`,
  `git rebase --continue`, `git checkout -`, `git rm --cached x`), each with the level the tables give
  it, the floor included (`git clean -n -fdx` is High, decided by the floor). Add
  `the_ordinary_git_lines_rate_as_the_fixture_says`. It fails now on the rows the tables move;
  note which.
  - **Done 2026-11-16**, `9fed2920`: 136 rows (72 Low, 61 High, 3 Critical). Run once against the
    classifier at `d8c84856`, 60 rows differed: every row the tables move (the pushes, `git checkout
    main`, the saving stashes and the rest) and the three D7 and D8 make Low.

**Checkpoint**: the merged levels and git's tables are on disk. The reading has not changed.

---

## Phase 3: Tests first (each must fail before Phase 4)

### User Story 1 - What Tervin has not read asks

- [x] T007 [P] [REVIEW] [US1] In `crates/rules-engine/src/git.rs`'s test module (the module holds only
  tests and the empty types they need until T013; whichever commit first adds the file also names
  `rules-engine/src/git.rs` in `docs/ARCHITECTURE.md`, which `docs.cratemap.test.ts` requires),
  table-driven, each failing first:
  - `a_git_subcommand_tervin_does_not_know_asks_and_no_allow_rule_covers_it`: `git co main`,
    `git frobnicate`, `git $sub`, `git whatchanged`; `covers_everything_that_runs(Program("git"), …)`
    is false for each.
  - `an_abbreviated_long_option_asks_whatever_git_would_take_it_for`: `git reset --har`,
    `git push --mirr origin`, `git push --forc origin main`, `git commit --am`,
    `git clone --conf core.sshCommand='git -C /p reset --hard; ssh' host:repo` (round 6 finding 7);
    and `git fetch --prefetch origin main`, which is not an abbreviation but is off fetch's table
    (D25; round 3 finding 3).
  - `an_option_value_is_consumed_before_the_option_after_it_is_read`: `git restore --pathspec-from-file --staged`,
    `git restore --pathspec-from-file -S` ask (round 6 finding 5), and the reason is the off-table
    option's, not the restore mode's; `git commit -m --amend` is a commit whose message is
    `--amend`, Low.
  - `a_redirection_anywhere_in_a_git_command_is_removed_before_the_subcommand_is_found`:
    `git </dev/null checkout -f -- .`, `git </dev/null push --force origin main`,
    `git 2>/dev/null branch -D topic`, each as risky as the line without the redirection (round 6
    finding 3); `git status>out` asks; `git log > notes.txt` stays Low; `git log > "$f"` asks
    (FR-005: a target is a word).
  - `a_word_that_is_not_plain_makes_the_line_s_git_segments_ask` (FR-005, D24), each asking with
    "Tervin did not read what the shell makes of a word on this line.": round 3's
    `git switch -c topic ""*` and `git commit -m "$[n]"`; round 2's `git switch -c "$@"`,
    `git push origin "refs/heads/$@"`, `git commit -m "${(e)msg}"`; round 6's
    `: "${x[0]:=--force}"; git push "$x" origin main` and `: "${x::=--force}"; git push "$x" origin main`;
    revision 2's and 3's Low rows `git add "$file"`, `git status "$dir"`, `git commit -m "$msg"`,
    `git -C "$dir" status`, `b=x; git switch -c "$b"`, `git add -- "$@"`,
    `git push origin "refs/heads/$b"`; and `git add $file`, `git log "$base"..HEAD`, `git add *.ts`,
    `git add *(e:'touch m':)`, `git add =(touch m)`, `git reset --soft HEAD~1`, `git show HEAD^`,
    `git stash apply stash@{1}`, `git add {a,b}`, `git add ~/x`, `git add =ls`, `git add a==b`,
    `git add a:=b`, `git commit -m "fix!"`, `git commit -m "a \"b\""`, `git commit -m fix #1`,
    `git commit -m 'it''s'`, `git add café`. A destructive form keeps its finding beside the
    not-read reason: `git push --force "$r" main` is Critical. Low: `git commit -m 'use ${(e)x}'`,
    `git commit -m "fix the gate"`, `git reset --soft 'HEAD~1'`, `git stash apply 1`,
    `git add src/a.ts`, `git log --format=oneline -1`, `git -c user.name=x commit -m x`,
    `git commit --author='A <a@b.c>' -m x`, `git branch --set-upstream-to=origin/main`.
    Revision 4's Low rows `git log --format=%h -1` (D30) and `git push origin main:refs/heads/topic`
    (D33) ask now and move to their own tests below.
  - `an_equals_sign_is_plain_only_after_an_option_name_an_assignment_or_a_config_key` (FR-005, D29;
    round 4 finding 2), each asking with FR-005's reason: `""=git stash clear; git status`,
    `""=git checkout -- f; git status`, `git commit --message=""=ls`, `git add ''=ls`,
    `git add "a"=ls` (the `=` after a closing quote), `git add a=b`, `git log --grep=a=b`,
    `env GIT_PAGER=cat git log`, `GIT_AUTHOR_NAME=""=ls git commit -m x`, `git -c 'user.name'=x status`.
    Low: `git commit --author=x -m y`, `git commit -mfix=1`, `git -c core.abbrev=12 log`,
    `git -ccore.abbrev=12 log`, `GIT_PAGER=cat git log`, `export GIT_PAGER=cat; git log`.
  - `the_rest_of_the_line_may_not_change_the_shell_git_runs_in` (FR-009), each asking with "Tervin
    did not read what another command on this line changes in the shell that runs git.":
    `set -a; let n; git push origin` (round 3 finding 2 with no `$`, R19),
    `set -a; typeset -i x; x=n; git push origin`, `set -e; git pull`, `test -f x && git add x`,
    `export FOO=1; git push`, `source .env && git push`, `eval 'git status'`, `alias g=git; git status`,
    `setopt globsubst; git add x`, `x=1; git status`, `FOO=1 npm test && git add -A`,
    `cd a b && git status`, `printf -v x y; git status`, round 4 finding 1's
    `printf x%n GIT_CONFIG_COUNT; git push origin` and `printf %d GIT_CONFIG_COUNT=1; git push origin`,
    `printf done; git status` (D28), `git status || test -f f` (the shell never reaches `test` when
    `status` succeeds, and the line still asks: round 4's note on FR-009), `time git status`; and,
    refused by FR-005
    first, `set -a; : "$[n]"; git push origin`, `(( n )); git push origin`, `[[ n -eq 1 ]] && git status`,
    `a[n]=1; git status`, `(cd sub && git status)`, `{ git status; }`, `f() { :; }; git status`.
    Round 4 finding 7's state, on a Low git command that is not a push: `GIT_AUTHOR_DATE=n; git status`
    is Low by D34, and the test's comment says so, names the state (an attribute given before the
    line) that D34 excepts, and says that a line giving that attribute asks on every line since D36
    (T029). Round 4's own line, `GIT_AUTHOR_DATE=n; git push origin`, asks with every push (D38;
    `no_push_is_low` holds it): D34 excepts state from before the line and lowers no push, which
    revision 8 left this row saying the other way (round 6 finding 3).
    Low: `cd /work/repo && git status`, `cd - && git status`, `npm test && git add -A && git commit -m 'fix'`,
    `git log --oneline | head -5`, `echo done; git status`, `pwd && git status`, `true && git status`,
    `GIT_PAGER=cat git log`, `export GIT_PAGER=cat; git log`, `GIT_PAGER=cat; git log`,
    `bash -c 'git status'`, `nice git status`. A text read as shell is a line of its own:
    `bash -c 'let n; git push origin'` and `bash -c "git add $f"` ask.
  - `plain_words_reach_the_program_unchanged_in_every_shell`, in
    `crates/rules-engine/tests/plain_words_in_real_shells.rs`: FR-005's premise against the shells
    rather than the reader, R19 as a test. In a temporary directory holding files named
    `--discard-changes`, `other`, `HEAD`, `1` and `x`, every character FR-005 allows, in words
    unquoted, single-quoted and double-quoted, reaches `printf '<%s>'` as one unchanged argument under
    `/bin/zsh -f -c` with no options and with `extendedglob globsubst magicequalsubst rcquotes
    kshglob braceccl shwordsplit` set in a startup file the shell reads before the line (a temporary
    `ZDOTDIR`, never the person's), `/bin/bash -c` with and without `extglob`, and `/bin/sh -c`; and
    `^x` under `extendedglob` and `=ls` do not, which shows the case can fail. Returns early, naming
    the shell, when one is absent. It fails when a shell starts giving a listed character a meaning,
    which is when FR-005's list must shrink.
  - `a_plain_line_splits_into_the_words_the_shells_give`, in the same file: for every corpus line
    `plain_line` accepts, `shell_words::split` gives the same words `printf '<%s>'` receives under
    `/bin/bash -c` and `/bin/zsh -f -c` (plan.md Design 1).
  - `printf_assigns_and_the_builtins_beside_git_assign_nothing_but_the_directory`, in the same
    file (D28; R20 as a test): with `GIT_CONFIG_COUNT=0` exported, `printf x%n GIT_CONFIG_COUNT`
    leaves `GIT_CONFIG_COUNT=1` in `env`'s output under the three shells, and `printf %d
    GIT_CONFIG_COUNT=1` does under zsh; `echo`, `pwd`, `true` and `false` change no variable in
    `set`'s output, and `cd` changes `PWD` and `OLDPWD` and nothing else. It fails when a shell
    starts assigning through one of the five, which is when FR-009's list must shrink.
  - `an_equals_sign_reaches_the_program_unchanged_only_in_its_three_places`, in the same file (D29;
    R20 as a test): `--author=x`, `-mfoo=bar`, `core.abbrev=12`, `-ccore.abbrev=12` reach
    `printf '<%s>'` unchanged under zsh with no options and with `magicequalsubst`, bash and
    `/bin/sh`, and `""=git` and `''=ls` do not under zsh, which shows the case can fail.
  - `arithmetic_evaluates_a_name_s_value_with_no_dollar_sign`, in the same file: with
    `n='GIT_CONFIG_COUNT=1'` and `set -a`, `let n`, `(( n ))`, `[[ n -eq 1 ]]`, `typeset -i x; x=n`
    and `a[n]=1` each leave `GIT_CONFIG_COUNT=1` in `env`'s output under the three shells (R19). It
    is the premise of FR-009's builtin rule, and it fails when a shell stops doing this.
  - `a_variable_git_reads_set_anywhere_on_the_line_asks_unless_it_is_inert` (FR-010, FR-011):
    `set -a; GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=remote.origin.mirror GIT_CONFIG_VALUE_0=true; git push origin`
    (round 6 finding 2), `GIT_PAGER=less git log`, `GIT_CONFIG_GLOBAL=/dev/null git commit -m x`,
    `HOME=/tmp/x git status`, `GIT_DIR=.git git status` (off FR-011's table since revision 4),
    `declare -n r=GIT_PAGER; r=x; git log` and `env GIT_PAGER=cat git log` (D29: `env`'s operand is
    an argument, as the equals test above says; round 5 P3 7) ask; `GIT_PAGER=cat git log`,
    `GIT_OPTIONAL_LOCKS=0 git status`, `GIT_AUTHOR_NAME='A B' git commit -m x`,
    `git commit -m 'set EDITOR'`, `git commit -m "fix GIT_DIR handling"` stay Low, and
    `echo $GIT_PAGER`, which runs no git, keeps today's level.
  - `push_operands_after_a_double_dash_are_still_refspecs` (round 1 P3; FR-008): `git push -- origin :topic`
    asks and is the deletion finding, Critical; `git push -- origin main` asks (`--` is off push's
    table); `git push --repo=origin main` asks (off the table since revision 4).
  - `a_program_variable_set_through_set_a_is_read_as_the_command_it_holds`:
    `set -a; GIT_SSH_COMMAND='git -C /project reset --hard; ssh'; git fetch` is as risky as
    `git -C /project reset --hard` (round 6 finding 2).
  - `configuration_on_the_line_is_low_only_for_an_inert_key` (D31): `git -c core.abbrev=12 branch topic`,
    `git -c user.name=x commit -m x`, `git -c color.ui=never diff`, `git -c init.defaultBranch=main init`
    Low; round 4 finding 4's `git -c commit.gpgsign=true commit -m x`,
    `git -c tag.gpgsign=true tag -a v1 -m release`, `git -c log.showSignature=true log -1`, and
    `git -c core.pager=cat log`, `git -c pager.status=true status`, `git -c column.ui=always branch`,
    `git -c core.autocrlf=true add f`, `git -c color.diff=never diff`, `git -c advice.detachedHead=false switch x`,
    `GIT_EDITOR=true git commit`, `GIT_SEQUENCE_EDITOR=true git status` ask;
    `GIT_EDITOR=: git merge --continue` is Low; `git -c push.default=matching push`,
    `git -c remote.origin.mirror=true push origin`, `git -c core.pager=less log`,
    `git --config-env=user.name=N status`, `git -c user.name="$NAME" commit -m x` (FR-005) ask.
  - `a_git_command_whose_words_continue_from_its_input_asks`: `xargs git push origin`,
    `find . -name '*.orig' -exec git rm {} +`.
  - `a_format_date_format_or_sort_key_is_low_only_by_name` (FR-019, D30; round 4 finding 3):
    `git log --format=%GS -1`, `git log --format=%h`, `git log --pretty=format:%h`,
    `git log --pretty=tformat:%s`, `git log --pretty=reference`, `git log --date=format:%Y`,
    `git log --date=iso-strict`, `git for-each-ref --format='%(signature)'`,
    `git for-each-ref --format='%(refname)'`, `git for-each-ref --sort=signature`,
    `git for-each-ref --sort=describe`, `git branch --list --format='%(signature)'`,
    `git tag --sort=contents` ask; `git log --format=oneline`, `git log --pretty`,
    `git log --pretty=fuller`, `git show --format=raw HEAD`, `git log --date=relative`,
    `git for-each-ref --sort=-committerdate refs/heads`, `git branch --sort=refname`,
    `git tag --sort=-v:refname` are Low. A second test reads T003's `named-values.txt` and fails on
    a listed name git does not define.
  - `git_s_own_options_are_read_exactly` (FR-004, D25): `git --exec-path=/tmp/x status`,
    `git --frobnicate status`, `git --git-dir=.git status`, `git -p log`, `git --help`,
    `git help log`, `git push --help` ask; `git --no-pager log`, `git -P log`, `git -C repo status`,
    `git --no-optional-locks status`, `git --version`, `git version`, `git status -h`, `git` stay
    Low; `git push -h` asks with every push (D38).
  - **Done 2026-11-16**, `9fed2920` and `73d1dfe0`. Watched failing first: 35 of the 38 tests of
    T007 and T008 in `git.rs` failed against the classifier before the reader; the three that passed hold
    rows that were already true (`writing_the_index_alone_is_low`,
    `popping_a_stash_is_low_and_dropping_or_clearing_one_asks`,
    `a_dry_run_is_decided_by_the_last_toggle_and_lowers_only_clean`). The real-shell premises are in
    `tests/plain_words_in_real_shells.rs` (`cfe96974`); each holds a control row that shows its case can
    fail, and none disagreed with research R19 to R21. `a_plain_line_splits_into_the_words_the_shells_give`
    is a unit test in `classify.rs` rather than in that file, because `plain_line` is crate-private; it
    runs every plain corpus segment as `printf`'s arguments under `/bin/bash -c` and `/bin/zsh -f -c`.

### User Story 2 - Destructive forms are named

- [x] T008 [P] [REVIEW] [US2] In the same module, each failing first:
  - `a_push_refspec_with_no_source_deletes_and_asks_as_delete_does`: `git push origin :main`,
    `git push origin :refs/tags/v1` equal `git push origin --delete main` in level and reason (round 6
    finding 4). `the_lone_matching_refspec_asks_but_not_as_a_deletion`: `git push origin :` asks
    (D25) without `git.push_delete`'s reason.
  - `a_push_source_that_is_the_null_object_id_deletes` (round 1 finding 2):
    `git push origin 0000000000000000000000000000000000000000:refs/heads/topic` and the same with 64
    `0`s equal `git push origin :topic` in level and reason; `git push origin 0"$z":topic` asks
    (FR-005); `git push origin 0000000:topic` (an abbreviation, which git resolves only to an object
    that exists) and `git push origin main:topic`, Low in revision 4, ask now with no deletion
    finding (D33: a destination is not read).
  - `no_push_is_low` (FR-014, D38; round 5 findings 1 and 2, round 4 finding 6): `git push`,
    `git push origin`, `git push origin HEAD`, `git push -u origin HEAD`, `git push -q origin HEAD`,
    `git push --tags origin`, `git push --dry-run origin HEAD`, `git push -h`,
    `git push origin HEAD:refs/archive/release`, `git push origin HEAD:topic`,
    `git push -u origin HEAD:feature`, `git push origin main:refs/heads/topic`,
    `git push origin refs/heads/main`, `git push origin tag v1`, `git push origin main`,
    `git push -u origin feature/login`, `git push origin archive/release` and
    `GIT_AUTHOR_DATE=n; git push origin` (round 4 finding 7's line, round 6 finding 3) each ask at High with
    "Tervin did not read the refs this push changes on a remote it cannot read." and no deletion or
    force finding; `git push origin :main`, `git push --force origin main` and
    `git push origin +HEAD` keep their findings, Critical. Its comment names D38 and the test
    below that shows why no local reading settles a push.
  - `a_push_s_destination_is_not_settled_by_its_line`, in the real-repository file below: round 4
    finding 6, D35's input and round 5's findings 1 and 2 as one test, each against a bare "remote"
    built with the real git, under `GIT_CONFIG_GLOBAL=/dev/null` and `GIT_CONFIG_NOSYSTEM=1`
    (R21 and R23 observed each). (a) The remote's `refs/archive/release` holds an annotated tag T of
    commit C and the local repository holds T's object and C: `git push <remote>
    HEAD:refs/archive/release` with `HEAD` at C succeeds without a force and leaves the remote's
    ref at C; with local `refs/archive/release` at C and no branch of that name, `git push <remote>
    archive/release` does the same. (b) Round 5 finding 1: local `HEAD` on `main` at C, a direct
    `refs/remotes/HEAD` at C, and the remote's `refs/remotes/HEAD` holding T: `git push origin
    HEAD` exits 0 and leaves the remote's `refs/remotes/HEAD` a commit, C, and the remote with no
    `refs/heads/main`. (c) Round 5 finding 2: the remote's `refs/tags/release` holds T, its
    `refs/heads/main` is a symbolic ref to `refs/tags/release` made with `git symbolic-ref`, and
    local `main` is at C with upstream `origin/main`: `git push origin HEAD` and, in a fresh copy of
    that state, `git push origin` each exit 0 and leave the remote's `refs/tags/release` a commit,
    C. The test asserts the remote's object types and ids, not git's printed lines. Returns early
    without git 2.54.0. This is the evidence for D38.
  - `deleting_a_local_branch_tag_or_symbolic_ref_asks`: `git branch -d merged`, `git tag -d v1`,
    `git symbolic-ref --delete refs/remotes/origin/HEAD` (round 6 finding 9; D5).
  - `pruning_refs_on_fetch_or_remote_asks`: `git remote prune origin`,
    `git fetch --prune --prune-tags origin`, `git fetch -p` (round 6 finding 9).
  - `expiring_reflogs_and_every_gc_repack_or_prune_asks`: `git reflog expire --all`,
    `git reflog drop --all`, `git gc`, `git gc --prune`, `git gc --no-prune`,
    `git repack --cruft -d --cruft-expiration=now`, `git prune --dry-run --no-dry-run`, `git prune -n`
    (round 6 findings 6 and 10).
  - `checkout_with_one_plain_operand_asks_unless_the_repository_confirms_a_branch`: with no lookup
    answer, `git checkout README.md` and `git checkout main` ask with FR-031's reason;
    `git checkout main --`, `git checkout -b topic`, `git checkout -b topic -t origin/topic` stay Low
    with no lookup (round 6 finding 8; D4); `git checkout --detach main` asks (off the table since
    revision 4). The rows with a lookup answer are T023's.
  - `the_previous_branch_shorthand_asks_because_git_can_restore_a_file_of_that_name` (round 1
    finding 5): `git checkout -`, `git checkout '@{-1}'`, `git checkout '@{-2}'` ask with FR-016's
    reason, and `checkout_question` is `None` for each.
  - `removing_from_the_work_tree_and_continuing_a_rebase_ask` (round 1 findings 7 and 8):
    `git rm conflict.txt`, `git rm -r src` (`git.rm_worktree`); `git rebase --continue` (not read);
    `git fetch --no-show-forced-updates origin main`, `git pull --no-show-forced-updates` (not read
    as safe) ask. `git rm --cached x`, `git rm -r --cached dir`, `git merge --continue` stay Low.
    Revision 3's Low `git rm -n x`, `git rebase --quit`, `git fetch --auto-maintenance origin` and
    `git fetch --no-auto-maintenance` ask now (D25).
  - `continuing_a_cherry_pick_or_revert_asks_because_its_saved_options_were_not_read` (round 2
    finding 3): `git cherry-pick --continue` and `git revert --continue` ask with the reason "Tervin
    did not read the options the sequencer saved when this cherry-pick or revert began.";
    `git cherry-pick -x abc1234` and `git revert --no-edit abc1234` stay Low; `git cherry-pick -s
    abc1234` and `git cherry-pick --strategy=ort abc1234` ask (round 3 P3 9).
  - `a_saved_strategy_runs_again_when_a_cherry_pick_continues`, in
    `crates/rules-engine/tests/git_state_in_real_repositories.rs`, against the real git in a
    temporary repository with `GIT_CONFIG_GLOBAL=/dev/null` and `GIT_CONFIG_NOSYSTEM=1`: the premise
    of the row above, R17's observation as a test. An executable `git-merge-review` in the test's
    own `bin`, first on `PATH`, logs each call and fails the first; `git cherry-pick
    --strategy=review` of two commits pauses after one call, and `git cherry-pick --continue` makes a
    second. Returns early, naming what was absent, without git 2.54.0.
  - `every_form_of_stash_that_saves_asks` (round 3 finding 4; D27): `git stash`, `git stash push`,
    `git stash push -- src`, `git stash push --staged`, `git stash push --staged -k`,
    `git stash push -p -k`, `git stash push -m wip`, `git stash -u`, `git stash save wip` ask with
    "Tervin did not read whether the stash has a reflog, without which git deletes it before saving
    another."
  - `a_saving_stash_deletes_a_stash_that_has_no_reflog`, in the real-repository file above: the
    premise of the row above, round 3 finding 4 as a test. A stash commit W made with `git stash
    create` and installed with `git update-ref refs/stash W` (no reflog), an unrelated change staged;
    after `git stash push --staged`, `git rev-parse refs/stash@{1}` fails and no ref or reflog names
    W. Returns early without git 2.54.0. Revision 3's two stash-cleanup tests are not written: no
    level depends on the cleanup order once every saving form asks.
  - `popping_a_stash_is_low_and_dropping_or_clearing_one_asks` (round 2 finding 5; D21): `git stash
    pop`, `git stash pop --index`, `git stash apply 1`, `git stash apply 'stash@{1}'` Low;
    `git stash drop`, `git stash drop 0`, `git stash drop -q`, `git stash clear` ask at today's
    level.
  - `writing_the_index_alone_is_low` (round 2 finding 6; D22): `git restore --staged -- f`,
    `git restore -S f`, `git reset -- f`, `git reset f`, `git add f`, `git rm --cached f` Low; the
    test's comment names D22 and the state round 2 gave (A in `HEAD`, B staged, C in the work tree).
  - `ending_an_operation_in_progress_is_low_under_d23` (round 3 finding 5; D23): `git commit -m
    resolved`, `git reset`, `git merge --continue`, `git fetch origin main` Low, the test's comment
    naming the state round 3 gave for each (a commit only `CHERRY_PICK_HEAD`, `FETCH_HEAD` or a
    saved autostash held) and D23; round 4 finding 5's `git reset`, with a commit only `AUTO_MERGE`
    held, is Low by D32 and its comment says so; `git merge --quit` and `git cherry-pick --quit` ask
    (D25).
  - `a_pathless_reset_and_a_commit_delete_auto_merge`, in the real-repository file below: round 4
    finding 5 as a test. A commit C made with `commit-tree` and written with
    `git update-ref AUTO_MERGE C`; after `git reset`, `git rev-parse --verify AUTO_MERGE` fails and no
    ref or reflog names C; the same after `git commit --allow-empty -m x`. Returns early without
    git 2.54.0. The evidence that D32 describes what git does.
  - `a_fetch_refspec_with_a_destination_asks` (round 2 finding 4, round 3 finding 3; FR-014):
    `git fetch origin refs/tags/payload:refs/archive/only`, `git fetch origin pull/1/head:pr-1`,
    `git fetch origin main:refs/remotes/origin/main`, `git fetch origin v1:refs/tags/v1`,
    `git pull origin main:topic`, `git fetch --prefetch origin refs/heads/main:refs/remotes/origin/only`,
    and `git fetch origin tag v1` (git's spelling of `refs/tags/v1:refs/tags/v1`; round 4 P3 8)
    ask, the refspecs with "Tervin did not read where this fetch stores what it fetches.";
    `git fetch`, `git fetch origin`, `git fetch origin main`, `git fetch --all`, `git fetch --tags`
    stay Low.
  - `a_fetch_that_replaces_a_ref_keeps_the_old_commit_only_where_a_reflog_does`, in the
    real-repository file above: R17's observation as a test. A tag naming a blob, fetched into
    `refs/archive/only` and `refs/remotes/origin/only` in a repository with a work tree and in a bare
    one, each holding a commit C nothing else holds: afterwards `refs/remotes/origin/only@{1}` is C
    in the repository with a work tree, and no other case has C in a reflog. This is the evidence for
    the row above and for FR-027's bare-repository sentence.
  - `every_git_config_write_asks` (round 3 finding 6; D26): `git config user.email a@b.c`,
    `git config --global user.name x`, `git config set user.name x`, `git config --file=settings.ini
    user.name replacement`, `git config --unset user.name`, `git config core.hooksPath /dev/null`
    take `git.config_write`; `git config user.email`, `git config get user.email`,
    `git config --get remote.origin.url`, `git config --list`, `git config --global --list` stay Low.
  - `remote_and_worktree_forms_carry_the_reason_of_what_they_resolve_to` (round 1 finding 11):
    `git remote add --mirror=fetch u https://h/r` is `git.remote_mirror_fetch`;
    `--mirror=push` and `git clone --mirror https://h/r` are `git.remote_mirror_push`; `--mirror`
    alone carries both; `git remote remove origin` is `git.remote_remove`; `git worktree prune` is
    `git.worktree_prune`; none of them is `git.ref_prune`. `git remote add upstream https://h/r` is
    Low and `git remote add upstream ../r` asks (FR-014).
  - `plumbing_that_overwrites_the_work_tree_and_abandoning_a_resolution_ask`: `git checkout-index -af`,
    `git read-tree --reset -u HEAD`, `git rebase --abort`, `git rebase --skip`, `git merge --abort`,
    `git cherry-pick --abort` (round 6 finding 8).
  - `amending_a_commit_or_skipping_hooks_asks`: `git commit --amend --no-edit`,
    `git commit --no-verify -m x`, `git push --no-verify origin main` (D9, D10).
  - `a_dry_run_is_decided_by_the_last_toggle_and_lowers_only_clean`: `git clean -n` Low;
    `git clean -n -fdx` High, decided by the floor and with no sentence (round 1 P3);
    `git clean --dry-run --no-dry-run -f` asks (FR-018); `git rm -nf x`, which revision 3 read as Low,
    asks (`-n` is off `rm`'s table).
  - `a_finding_under_a_dry_run_keeps_its_level_and_takes_the_dry_run_s_reason` (round 1 finding 11):
    `git push --dry-run origin :topic` Critical, `git push -n --force origin main` Critical,
    `git commit --amend --dry-run` High, `git mv -n -f a b` High, `git remote prune -n origin` High,
    `git fetch --dry-run --prune` High, and (round 2 P3 7) `git commit --amend --short`,
    `git commit --amend --porcelain`, `git commit --amend --long`, `git commit --amend -z` and
    `git commit -n --short -m x` High, each with `DRY_RUN_REASON` in place of its finding's own
    reason, beside the not-read reason of any option off the Low table (`--short` is, since revision
    4), and with no reason that says the command deletes, rewrites or replaces anything;
    `git push --dry-run --no-dry-run origin :topic` has the deletion's reason, and
    `git commit --amend --short --no-short` has the amend's.
  - `a_remote_named_by_a_transport_helper_or_a_local_path_asks`: `git fetch 'ext::sh -c x'`,
    `git clone file:///tmp/r`, `git push ../other main`, `git push https://h/r main` ask;
    `git clone https://host/r`, `git clone git@host:org/r.git`, `git fetch upstream` Low (D11).
  - `a_line_that_sets_a_variable_git_runs_as_a_program_asks_with_no_git_on_it`:
    `export GIT_SSH_COMMAND='ssh -i k'`, `GIT_EXTERNAL_DIFF=/tmp/x` ask; `export GIT_PAGER=cat`,
    `export EDITOR=vim` stay Low (D12).
  - **Done 2026-11-16**, `9fed2920`; the real-repository premises in
    `tests/git_state_in_real_repositories.rs` (`cfe96974`) pass against git 2.54.0 and reproduce round 5's
    two push inputs. One detail the premise test records: `git rev-list --all --reflog` does not see
    root refs such as `AUTO_MERGE`, so the AUTO_MERGE test also reads `git for-each-ref
    --include-root-refs`.

### User Stories 3 and 4 - The properties

- [x] T009 [REVIEW] [US3] [US4] In `classify.rs`'s tests, each failing first where it can:
  - `no_git_segment_is_low_unless_a_low_table_entry_read_every_word`: over `corpus()`, for every
    expanded git segment the reader rates Low, `Reading::consumed_by` has one entry per word (FR-023).
  - `every_line_whose_level_changed_from_v3_p4_models_is_on_the_reviewed_list`: compares `corpus()`
    with T005's fixture and `fixtures/054/changed.tsv`, fails both ways, and prints counts by
    direction and by rule (FR-024). It fails until T016.
  - `the_tables_hold_exactly_the_options_git_2_54_0_lists`: every option in T003's fixtures has an
    entry with a class, and no entry names an option the fixtures lack (FR-026).
  - **Done 2026-11-16**, `9fed2920`. FR-023's test holds over the corpus: 619 git segments read Low,
    each with one table entry per word. The table test holds every subcommand and mode table against
    T003's fixtures both ways (a table shared by `log`, `show` and `diff` against the union of what they
    list; the revision parser's options for the subcommands that hand theirs to it, `stash show` and
    `reflog` among them). `every_line_whose_level_changed_from_v3_p4_models_is_on_the_reviewed_list` was
    seen failing (759 changed lines, none reviewed) and is `#[ignore]` with T016 as its reason until the
    owner has read the list.

### Guided

- [x] T010 [P] [REVIEW] In `explain.rs`'s tests, each failing first:
  - `a_remote_deletion_by_refspec_is_explained_as_a_deletion`: `git push origin :main` gets
    "Deletes branches or tags on the remote."; remove it and `git branch -d old-work` from
    `a_command_the_classifier_cannot_describe_gets_no_sentence` in the same commit, and add both to
    `CORPUS` so `a_guided_explanation_is_one_sentence_or_none` reads their sentences.
  - `a_git_form_tervin_did_not_read_is_explained_by_what_it_did_not_read`: `git co main`,
    `git reset --har`, `git push origin "$branch"` (FR-005's reason), `set -e; git pull` (FR-009's),
    `git stash push -- src` (D27's), `git fetch origin pull/1/head:pr-1` (FR-014's), and `git push`
    and `git push --dry-run origin HEAD` (D38's; remove `git push` from
    `a_command_the_classifier_cannot_describe_gets_no_sentence` and the list beside it in the same
    commit): one sentence, no flag, and the sentence is a not-read reason, never a description of
    the command's effect.
  - `a_line_whose_level_the_floor_decided_gets_no_sentence`: `git clean -nd` (the old reading says it
    deletes), `git -C rebase status` (D15).
  - `a_dry_run_gets_no_sentence_and_no_deletion_is_claimed_for_it` (round 1 finding 11): the dry-run
    rows of T008 get `None`; none of their sentences contains "Deletes", "Rewrites" or "Replaces".
  - `a_reason_asserts_nothing_tervin_did_not_observe` (round 1 finding 11): `git mv -f a b` and
    `git tag -f v1` get their conditional reasons; `git remote add --mirror=fetch u https://h/r` gets
    the fetch mirror's reason and not the push mirror's; `git config --file=settings.ini user.name x`
    gets `git.config_write`'s, which says it writes a configuration file and what configuration
    *can* do, since the file may not be one git reads (D26); add each to `CORPUS`. Revision 3's row
    for `git.fetch_destination` goes with the rule (FR-014).
  - **Done 2026-11-16**, `9fed2920`. Watched failing first: the floor and dry-run rows gave a
    sentence until T015. `git push`, `git push origin :main` and `git branch -d old-work` left
    `a_command_the_classifier_cannot_describe_gets_no_sentence` in the same commit. For `git push origin
    :main` and `git config --file=… user.name x` to be described by their findings, `read` now puts, at
    one level, a recognised finding before a not-read reason, and the most dangerous first.

### The repository lookup (D4)

Task IDs T022 onward were added on 2026-11-16 with the owner's decisions; they sit in the phase they
belong to, and the earlier IDs are unchanged.

- [x] T022 [P] [REVIEW] [US3] In `crates/rules-engine/src/repository.rs`'s test module (the commit
  that adds the file names `rules-engine/src/repository.rs` in `docs/ARCHITECTURE.md`), against real
  temporary repositories built with the real `git` in each test's own temporary directory, returning
  early and naming the absence when git is not installed, each failing first:
  - `a_local_branch_with_no_path_of_its_name_is_confirmed_loose_or_packed`: `topic` as a loose ref,
    then after `git pack-refs --all` as a packed one; with only `feature/x` a branch, `feature` (a
    directory under `refs/heads`) is not confirmed and `feature/x` is.
  - `a_branch_that_is_also_a_path_here_is_not_confirmed`: a branch `docs` and a directory `docs`;
    a branch `notes` and a file `notes`; and, where the test finds the volume case-insensitive (it
    checks and says which it found), a branch `main` and a file `MAIN`.
  - `a_name_only_a_remote_tracking_branch_holds_is_not_confirmed`: `refs/remotes/origin/feat` and no
    `refs/heads/feat` (research R13: git would create the branch, refuse, or overwrite a file).
  - `a_name_the_repository_does_not_hold_is_not_confirmed`: `README.md`, a tracked file.
  - `a_linked_worktree_and_a_submodule_are_read_through_their_dot_git_files`: `git worktree add`
    (absolute `gitdir:`, `commondir`), `git -c protocol.file.allow=always submodule add` (relative
    `gitdir:`, no `commondir`); a branch of the main repository is confirmed from the worktree, and a
    submodule's own branch from inside the submodule.
  - `a_directory_in_no_repository_is_not_confirmed`, and a relative `dir`.
  - `a_reftable_repository_is_not_read`: `git init --ref-format=reftable` with a branch `b1`.
  - `a_symbolic_malformed_or_oversized_ref_or_dot_git_file_is_not_read`: `git symbolic-ref
    refs/heads/alias refs/heads/main`; a loose ref that is a symbolic link to `refs/heads/main` and
    one that is a symbolic link to a file of forty hex digits (R14: git reads the first as a symbolic
    ref and follows the second); a loose ref holding 39 hex digits, one holding forty `0`s (R9), and
    one of 257 bytes; a `.git` file over 4 KiB or without `gitdir: `; a `packed-refs` over 4 MiB in
    which the branch is the last line, and one whose last line has no newline (EOF inside a line).
  - `the_path_files_are_read_whole_as_git_reads_them` (round 1 finding 10): a `.git` file
    `gitdir: <path>\r\n` and one `gitdir: <path>\n\n` are read as `<path>`, as git reads them (the
    test runs `git rev-parse --git-dir` in the same directory and compares, in its own temporary
    repository); a `.git` file `gitdir: <g1>\nsuffix`, where `<g1>` is a valid git directory, is not
    confirmed, and so is a `commondir` holding `../..\nx` and one holding a NUL; an empty `commondir`
    is not confirmed.
  - `a_bare_repository_or_the_inside_of_a_git_directory_is_not_confirmed` (round 1 P3): `dir` a
    bare repository made with `git init --bare` inside a work tree whose repository has the branch,
    and `dir` the `.git` directory itself.
  - `the_lookup_walks_the_physical_directory` (round 1 P3): a symbolic link `link` in repository A
    pointing into repository B's work tree, with the branch only in B; `look` given `A/link`
    confirms B's branch, because git run in `A/link` resolves the link first. The test runs
    `git -C A/link rev-parse --git-dir` and asserts the lookup read that repository.
  - `every_file_the_lookup_opens_must_be_a_regular_file_and_is_not_waited_on` (round 1 P3): a FIFO
    created with `mkfifo` in place, in turn, of the `.git` file, `commondir`, the loose ref and
    `packed-refs`; each answers not confirmed and the test finishes (it is run under a 5 s test
    timeout, which a blocked open would exceed).
  - `a_lookup_past_its_deadline_answers_not_confirmed`: the waiting half of FR-030's time limit,
    given a read that sleeps 500 ms. This is a test of the waiting and not of a filesystem, and its
    comment says so; a hung network filesystem was not available to test against, and the
    `MNT_LOCAL` check is held only by reading `statfs`'s answer for this machine's root volume.
  - `the_lookup_runs_nothing_the_repository_configures`: `core.fsmonitor` set to a script that
    creates a marker, a `.gitattributes` clean filter that does the same, a modified tracked file;
    after the lookup, no marker exists (graphs review round 1, P1).
  - `the_lookup_starts_no_process_and_writes_nothing`: reads `repository.rs`'s own source and fails
    on any name plan.md Design 9 lists.
  - `the_lookup_reads_the_disk_only_through_its_counted_helpers` (round 2 P3 10): reads the same
    source and fails on a call to `std::fs`, `OpenOptions`, `File` or a `libc` filesystem function
    outside the four helpers plan.md Design 9 names, so the disk-call counter they share sees every
    call the module makes.
  - `classify_in_reads_the_directory_it_is_given_and_classify_reads_nothing`: in a real repository
    with branch `topic`, `classify_in("git checkout topic", &Execution { dir: repo, git_location:
    Observed })` is Low and `classify("git checkout topic", repo)` asks; after the test runs
    `git branch -D topic`, `classify_in` asks.
  - `without_evidence_of_the_environment_the_repository_is_not_read` (round 1 finding 9; round 2
    P3 10): the same repository with `git_location: Unknown` asks, and `classify_in_counted` returns
    a count of zero, where the same call with `Observed` returns more than zero (so the counter is
    shown to count in this test, not only in the source test). The count is the call's own and its
    worker is joined before the count is read (plan.md Design 9), so a lookup another test runs at
    the same time, or a worker left behind by a deadline test, cannot change it (round 3 P3 8). Revision 2 replaced
    `.git` with a FIFO and relied on a timeout, which could not tell a skipped read from a
    non-blocking one: an `O_NONBLOCK` open of a FIFO returns at once.
  - **Done 2026-11-16**, `9fed2920`. All of T022's tests, each seen failing first against a stub and
    a naive reader and by removing one refusal at a time (recorded in the build's report). The volume
    here is case-insensitive, so the `main`/`MAIN` case ran. Not verifiable here: a network filesystem
    (the `MNT_LOCAL` check is held only by `statfs` saying `/` is local) and Linux, where `is_local`
    answers false and every lookup is not confirmed.
- [x] T023 [P] [REVIEW] [US3] In `git.rs`'s test module, with lookup answers built by hand and no
  disk, each failing first:
  - `a_checkout_the_repository_confirmed_as_a_local_branch_is_low`: `git checkout main` with
    `Branch("main")` Low; with `Branch("other")`, `NotConfirmed` or `NotAsked` it asks with FR-031's
    reason, one sentence that names no flag.
  - `the_repository_is_asked_nothing_where_the_line_decides_where_git_runs`: `checkout_question` is
    `None`, and the line asks, for `git -C ../other checkout main`, `cd ../other && git checkout main`,
    `GIT_DIR=../o/.git git checkout main`, `GIT_INDEX_FILE=x git checkout main`,
    `GIT_PAGER=cat git checkout main`, `nice git checkout main`, `true; git checkout main`,
    `git checkout -f main`, `git checkout "$b"`, `git checkout 'ma*'`, `git checkout -`,
    `git checkout @{-1}`.
  - `a_checkout_needing_no_lookup_asks_the_repository_nothing`: `checkout_question` is `None` and the
    line is Low for `git checkout main --`, `git checkout -b x`, `git status`.
  - **Done 2026-11-16**, `9fed2920`. Writing the rows found that a confirmation handed in by hand
    was honoured for `git -C ../other checkout main`, which `classify_in` never passes but `read` now
    refuses too: the answer is used only where the git command has no assignment and only FR-029's own
    options.

### Claude Code's commit message (D14, D18)

- [x] T024 [P] [REVIEW] [US3] In `classify.rs`'s tests, each failing first:
  - `claude_code_s_commit_message_forms_are_read_as_a_message`: R15's two forms, each with a body
    that names `rm -rf ~`, `git push --force` and `GIT_SSH_COMMAND=x`, and ends with a
    `Co-Authored-By: … <noreply@anthropic.com>` line; S1's body free of `'"`()\`, S2's holding all of
    them and a `$(touch x)`. Both are Low, and a command on the line after S2's `EOF` is still read
    (`… EOF` then `rm -rf ~` is Critical). Guided gives no sentence for either.
  - `a_message_shape_with_anything_more_keeps_asking`: every near-miss FR-033 lists, each rated as it
    is today, which for the substitution forms is High through `unread_syntax`. Rows: `<<EOF` with
    `$(touch x)` in the body; `sh <<'EOF'`; `touch x` after `EOF` inside the substitution;
    `<<'EOF'; touch x`; `<<-'EOF'`; an S1 body holding `don't`, one holding `)`, one holding
    `)" ; touch m ; : "` (R16: bash 3.2.57 runs it); `-m "x $(cat <<'EOF'`…; `git tag -m "$(cat <<'EOF'`…;
    S2 with `| sh` after `<<'EOF'`; S2 on `git commit` without `-F -`.
  - `a_message_shape_after_an_uncertain_context_is_not_recognised` (round 1 finding 1): the rewrite
    returns its input unchanged, and the line rates as today, for S1 and S2 each preceded by
    `true # ; ` on the same line, by `# note` on an earlier line, by `cat <<X` with the shape inside
    `X`'s body, by `echo a # it's` on an earlier line, by a backslash-newline splitting the
    introducer's line, by `echo $'a\'b';`, by `` echo `x`; ``, and by `(( 1 ));`.
    `certain_context` is tested on its own for each refusal.
  - `no_shell_runs_a_command_the_message_rewrite_drops` (round 1 finding 1; plan.md Design 10;
    SC-008), in `crates/rules-engine/tests/message_shapes_in_real_shells.rs`: every line of the two
    tests above and of `claude_code_s_commit_message_forms_are_read_as_a_message`, with each dropped
    command written as `touch <marker>`, run under `/bin/zsh -f -c`, `/bin/zsh -f -i -c`,
    `/bin/bash -c` and `/bin/sh -c` with a do-nothing `git` first on `PATH`; no marker exists for a
    command `message_bodies` removed. Seen failing first on revision 1's recogniser with research
    R16's first two context cases. Returns early, naming the shell, when one is absent.
  - `the_floor_reads_the_line_as_typed_except_a_recognised_message_body`: plan.md Design 11, over
    `corpus()`, `added_cases()` and this task's lines.
  - **Done 2026-11-16**, `b9485dac`. `no_shell_runs_a_command_the_message_rewrite_drops` was seen
    failing with the context walk turned off: `zsh -f -c` ran the dropped command for R16's first case
    (`true # ; …`). It is a unit test in `classify.rs` rather than in
    `tests/message_shapes_in_real_shells.rs`, because `message_bodies` is crate-private.

### Shell state on a line with no git (D36)

T029 and T030 were added after revision 5 with D36; the earlier IDs are unchanged.

- [x] T029 [P] [REVIEW] [US1] In `classify.rs`'s tests, each failing first:
  - `a_command_that_sets_shell_state_asks_on_a_line_with_no_git` (spec.md FR-035, D36): each at
    High with "Tervin did not read what this command changes in the shell that runs later
    commands.", and `covers_everything_that_runs` false for each: `setopt globsubst`,
    `unsetopt nomatch`, `set -a`, `set -o globsubst`, `set +o nomatch`, `shopt -s extglob`,
    `emulate ksh`, `typeset -i GIT_AUTHOR_DATE`, `declare -i x`, `local -i x`, `integer x`,
    `export -i x`, `export -p`, `set -x`, `set -o xtrace`, `set -eux`, `set -euxo pipefail`,
    `set -euo ERR_EXIT`, `set -euo globsubst`, `set -euo`, `set -euo pipefail -x`,
    `set -o ERR_EXIT`, `set -e --`, `set -e foo`, `setopt globsubst; npm test`; and, from revision
    6's reading of D36, `readonly -i x`, `float x`, `autoload -U chpwd`, `functions -c f git`,
    `hash -p /tmp/x git`, `hash git=/tmp/x`, `enable -f /tmp/x.so x`, `disable cd`,
    `zmodload zsh/stat`, `commands[git]=/tmp/x`, the test's comment naming the reading; and, from
    round 5's P3 4, `readonly x=1`, `readonly x`, `readonly`, `echo on | read 'options[globsubst]'`,
    `echo 'print f' | read 'functions[git]'`, `echo 'print a' | read 'aliases[git]'`,
    `echo /bin/echo | read 'commands[git]'` and `read 'x[1]'`; and, assigned by the coordinating
    session before round 6 and carried here after round 6 (its P3 4), `printf -v 'options[globsubst]' on`,
    `print -v 'options[globsubst]' on`, `getopts a 'functions[git]'`, `BASH_CMDS[git]=/tmp/x`,
    `BASH_ALIASES[g]=git` and `a[1]=x`, the comment naming the rule (an operand, or an assignment's
    name, holding `[`). `setopt globsubst; git status` asks with FR-035's reason and FR-009's. Each
    was Low at `9645c00` (research R20, R21, R23, R24) but `BASH_ALIASES[g]=git` and `a[1]=x`, which
    asked already as a program word holding `[` (R24).
  - `set_keeps_only_its_control_flow_options_low` (FR-035): `set`, `set -e`, `set -u`, `set -eu`,
    `set -ue`, `set +e`, `set +x`, `set +eux`, `set -o errexit`, `set +o errexit`,
    `set -o nounset`, `set -o pipefail`, `set +o pipefail`, `set +o xtrace`, `set -e -o pipefail`,
    `set -e; npm test`, and the relief accepted after revision 6, `set -euo pipefail`,
    `set -ueo pipefail`, `set -eo pipefail`, `set -uo nounset`, `set -euo errexit` and
    `set -euo pipefail; npm test`, stay Low; `unalias g`, `unset -f f`, `alias`, `hash`, `read x`,
    `read -r line`, `printf -v x y`, `print -v x y` and `getopts a opt` keep today's level.
  - `every_state_builtin_is_a_builtin_of_zsh_or_bash`: every entry of `STATE_BUILTINS` is in T003's
    captured shell fixtures (plan.md Design 2).
  - `the_set_forms_kept_low_change_only_the_options_they_name`, in
    `crates/rules-engine/tests/plain_words_in_real_shells.rs` (R21 as a test): for every form
    `set_keeps_only_its_control_flow_options_low` keeps, under `/bin/zsh -f -c`, `/bin/bash -c`
    and `/bin/sh -c`, the option listing (`set -o`, and `shopt` under bash) differs only in the
    options the form names, `/usr/bin/env`'s output and `$#` are unchanged, and R19's plain words
    reach `printf '<%s>'` unchanged; and `set -a; y=1` changes `env`'s output, which shows the case
    can fail. Every cluster ending in `o` that the relief keeps is among them, and each must turn on
    exactly what its separate forms do (R21 ran only `-euo pipefail`). Returns early, naming the shell, when one is absent. It fails when a shell gives a
    kept form an effect beyond its options, which is when FR-035's kept list must shrink.
  - `xtrace_runs_what_ps4_holds_before_each_command`, in the same file (R21 as a test): under
    `/bin/bash -c` and `/bin/sh -c`, `PS4='$(touch m)+ '; set -x; true` creates `m`, and with
    `GIT_CONFIG_COUNT=0` exported, `PS4='$((GIT_CONFIG_COUNT=1))+ '; set -x; /usr/bin/env` prints
    `GIT_CONFIG_COUNT=1`; without `set -x`, neither; under `/bin/zsh -f -c`, only after
    `setopt promptsubst`. The premise for `-x` asking; it fails when a shell stops doing this.
  - **Done 2026-11-16**, `9fed2920` (`cfe96974` for the two real-shell tests). Watched failing first
    against the classifier at `d8c84856`: every asking row was Low there but `BASH_ALIASES[g]=git` and
    `a[1]=x`, which asked already as a program word holding `[`. All twenty kept forms of `set` changed
    only the options they name under zsh, bash and `/bin/sh` (which has `pipefail`).

### Lines that write into a pane (D39, D40)

T032 was added after round 5 with D39 and rewritten after round 6 with D40; the earlier IDs are
unchanged. **Before each version was written, today's classifier was run on its rows** (research
R23 for revision 8's, R24 for the rows revision 9 adds): every row below that asks was Low at
`9645c00`, except the inline-code rows and `osascript -e`, which asked already. Round 6's two ncat
lines are among revision 9's rows; revision 8's option reading would have left both Low, and D40 is
what closes them (review-gate.md "Round 6 findings and answers").

- [x] T032 [P] [REVIEW] [US1] In `classify.rs`'s tests, each failing first:
  - `a_line_whose_text_names_a_way_into_a_terminal_session_asks` (spec.md FR-037, D39, D40): each at
    High with "This line names a way into a terminal session, and Tervin did not read whether it
    uses it." among its reasons and `covers_everything_that_runs` false, on a line of its own and
    again followed by `; git status`. The test's comment names D39, D40 and research R23 and R24.
    - Each name in its own forms: `tmux send-keys -t 0 'export FOO=1' Enter`,
      `tmux send-keys -t %1 x C-m`, `tmux send -t 0 x Enter`, `tmux send-keys -t 0 -l x`,
      `tmux -L work send-keys -t 0 x Enter`, `tmux -S /tmp/s send-keys -t 0 x Enter`,
      `tmux send-k -t 0 x Enter`, `tmux list-panes \; send-keys -t 0 x Enter`,
      `tmux source-file /tmp/cmds.tmux`, `tmux paste-buffer -t 0`, `tmux run-shell 'echo x'`,
      `tmux ls`, `/opt/homebrew/bin/tmux send-keys -t 0 x Enter`,
      `env tmux send-keys -t 0 x Enter`, `command tmux send-keys -t 0 x Enter`,
      `bash -c 'tmux send-keys -t 0 x Enter'`; `screen -S s -X stuff x`, `screen -x`;
      `tervin ctl send-text --pane 1 --submit 'export FOO=1'`,
      `tervin ctl send-text --submit --pane 1 x`, `tervin ctl send-text --pane 1 x`,
      `tervin ctl open-tab /tmp`, `tervin ctl frobnicate`,
      `/Applications/Tervin.app/Contents/MacOS/tervin ctl send-text --pane 1 --submit x`;
      `nc -U /tmp/d.sock`, `nc -Uv /tmp/d.sock`, `printf x | nc -U /tmp/d.sock`,
      `nc -U /tmp/d.sock < frame.bin`, `nc localhost 8080`, `nc -z localhost 5432`,
      `ncat -U /tmp/d.sock`, `ncat --unixsock /tmp/d.sock`, `ncat 127.0.0.1 8080`,
      `netcat -U /tmp/d.sock`; `socat - UNIX-CONNECT:/tmp/d.sock`,
      `socat UNIX-CONNECT:/tmp/c.sock -`, `socat - UNIX-CLIENT:/tmp/c.sock`,
      `socat - GOPEN:/tmp/c.sock`; `osascript script.scpt`,
      `osascript -e 'tell application "System Events" to keystroke "x"'`.
    - Round 6's two lines, `ncat --unix '/Users/alice/Library/Application Support/tervin/run/daemon.sock' < frames.bin`
      (finding 1) and `ncat --sh-exec 'tmux send-keys -t %1 echo Space reached Enter' 127.0.0.1 8080`
      (finding 2), each directly and through `env ncat …`, `bash -c "ncat …"`,
      `find . -maxdepth 0 -exec ncat … \;`, `echo … | xargs ncat …` and `watch -n 1 "ncat …"`, all
      twelve written out in the test; and `ncat --exec '/opt/homebrew/bin/tmux send-keys -t %1 x Enter' 127.0.0.1 8080`.
    - A name in another program's arguments or in a text `expand` does not read:
      `watch 'tmux send-keys -t 0 x Enter'`, `script -q /dev/null tmux send-keys -t 0 x Enter`,
      `watch '{tmux,} ls'`, `watch 'tervin ctl send-text --pane 1 --submit x'`,
      `watch 'tervin ctl list-panes'` and `echo tervin ctl list-panes` (a `tervin ctl` outside
      command position).
    - Revision 9's readings of D40's words (review-gate.md (j)): the second form,
      `t''mux send-keys -t 0 x Enter`, `tm\ux send-keys -t 0 x Enter`,
      `watch 't""mux send-keys -t 0 x Enter'`; the case, `TMUX send-keys -t 0 x Enter`,
      `/usr/bin/SCREEN -S s -X stuff x`, `NC -U /tmp/d.sock`; the attached value, `env -Stmux` and
      `env '-Stmux send-keys -t 0 x Enter'`.
    - The daemon socket and the run directory, whatever program names them:
      `curl --unix-socket '/Users/alice/Library/Application Support/tervin/run/daemon.sock' http://x/`,
      `ls ~/Library/Application\ Support/tervin/run`, `ls /var/folders/xy/T/tervin-0123456789abcdef`.
    - The cost D40 states, each asking with the same reason, which is true of it:
      `git log --grep tmux`, whose comment says why it asks (the rule reads the line's text and
      none of git's options, so a search for the word asks; that is D40's stated cost and what lets
      the rule hold under any spelling a program accepts), `echo screen`,
      `git commit -m 'fix the screen reader label'`, `brew install tmux` and `man nc`; and FR-032's
      S2 form, `git commit -q -F - <<'EOF'`, a body line `fix tmux pane handling`, then `EOF`,
      whose body FR-037 reads as typed (the row moves if the coordinating session takes reading
      (k), review-gate.md).
  - `inline_code_aimed_at_a_socket_still_asks` (FR-037; R23): `python3 -c` with code that connects
    an `AF_UNIX` socket to `/tmp/d.sock` and sends, `node -e` with
    `require("net").connect("/tmp/c.sock")`, `perl -e` with `IO::Socket::UNIX`, `python -c`,
    `ruby -e` with `UNIXSocket`: each asks at High, as `execution.unread` does today. These pass
    now; they are written first so that a later change that reads such code cannot make one Low
    without failing.
  - `ctl_s_reading_verbs_in_command_position_and_lines_that_name_nothing_keep_their_level`
    (FR-037): `tervin ctl list-panes`, `tervin ctl read-block b1`, `tervin ctl list-threads`,
    `tervin ctl disclosure`, `env tervin ctl list-panes` and `bash -c 'tervin ctl list-panes'`, and
    `cat ~/.tmux.conf`, `cat ~/.config/tmux/tmux.conf`, `TERM=screen-256color npm test`,
    `npm run screenshot`, `grep -nc x f` and `ls ~/src/tervin/run.sh`, keep the level they have at
    `9645c00` (Low); `tervin ctl list-panes; tervin ctl send-text --pane 1 x` and
    `tervin ctl list-panes; tmux ls` ask. Revision 8's `nc localhost 8080` and `nc -z` rows ask now
    and moved to the test above (D40).
  - `every_ctl_read_verb_is_one_the_cli_defines`: `CTL_READS` equals the verbs `cli.rs` documents
    as reads, read from `tervin-app`'s source as text so the rules engine keeps no dependency on
    it; a verb added to `ctl` and to neither list fails.
  - `the_socket_names_fr_037_reads_are_tervin_s_own`: `DAEMON_SOCKET` equals `SOCKET_NAME` in
    `crates/tervin-app/src/daemon.rs`, read as text as above, and `tervin_core::paths::socket_dir_for`
    gives a path ending in the components `tervin` and `run` for a short data directory ending in
    `tervin` and a component `tervin-` with sixteen hexadecimal digits for a long one, so renaming
    either fails here first.
  - `quote_removal_and_case_reach_the_program_in_every_shell`, in
    `crates/rules-engine/tests/plain_words_in_real_shells.rs` (R24 as a test): `p''rintf`,
    `pr\intf` and `PRINTF` each run `printf` under `/bin/zsh -f -c`, `/bin/bash -c` and
    `/bin/sh -c`, the last only where the volume ignores case (it returns early, saying so, on one
    that does not). The premise of FR-037's second form and its case; it fails when a shell stops
    doing this.
  - **Done 2026-11-16**, `9fed2920`. Watched failing first against `d8c84856`: 205 of the 253 rows of
    T029 and T032 failed there, every asking row of T032 Low but `osascript -e …` and the inline-code
    rows. `every_ctl_read_verb_is_one_the_cli_defines` reads `ctl`'s verbs as the `VERB_` constants
    between `WORD_CTL` and the next word in `cli.rs`.

### Where a line runs (D37)

T031 was added after revision 6 with D37; the earlier IDs are unchanged. It changes no verdict: it
is the observation FR-036 bounds D34's reason by, and its results decide FR-027's wording (T017).

- [ ] T031 **Decided 2026-12-10 by the coordinator, as the owner asked: as written.** [was BLOCKED: owner] [P] [REVIEW] State set by one command is absent from later ones, observed per runtime
  (spec.md FR-036, D37; research R22; round 5 P3 5). Each test drives the runtime's real command
  path within one runtime session. The first command exports `TERVIN_D37_PROBE=1`, turns on a shell
  option (`setopt globsubst` under zsh, `shopt -s extglob` under bash, `set -o noglob` under `sh`;
  the test reads which shell ran first and picks the line for it), defines an alias
  `tervin_d37_alias` and a function `tervin_d37_fn`; at least two later commands in the same
  session each print the variable, the option's state, and whether the alias and the function are
  defined, and the test asserts all four absent in each. Where the runtime supports resuming a
  session, the same is asserted across a resume. Each records here the runtime's version, the shell
  it used and the configuration it ran under, and a runtime is named in FR-027 as checked only under
  that record, and only for those four kinds of state across those commands. Each returns early, saying
  so, when its binary or credentials are absent (CLAUDE.md's testing standard):
  - Claude Code's Bash tool: T027's `a_variable_exported_in_one_bash_call_is_absent_from_the_next`
    is this observation for the variable, gated by `TERVIN_LIVE_CLAUDE=1`; it gains the option, the
    alias and the function here rather than being written twice.
  - `codex_exec_starts_each_command_in_a_fresh_shell` and
    `codex_app_server_starts_each_command_in_a_fresh_shell`, gated by `TERVIN_LIVE_CODEX=1`: both
    modes the adapter drives (`codex/runtime.rs`, `codex/app_server.rs`), since they need not share
    a shell model.
  - `acp_terminal_create_keeps_no_shell_between_commands`: a scripted ACP agent over a real pipe asks
    for `/bin/sh -c` with the first command above and then for the later ones through
    `terminal/create`, which `handle_terminal_create` spawns with no shell of its own. It establishes
    that separately spawned commands share no shell, and its record says it cannot establish that no
    request supplies an `env` (issue #200). In
    the same file, `acp_terminal_create_with_an_env_list_is_declined_and_runs_nothing` holds the
    answer to the owner's finding (FR-036): a request for `git status` with `env` naming
    `GIT_CONFIG_COUNT` is declined before Tervin Rules are asked, and runs nothing (#200, on
    branch `fix-adapter-approvals`). Until then it recorded that the request was classified as
    `git status` while the process saw the variable.
  - `muse_starts_each_command_in_a_fresh_shell`, gated by `TERVIN_LIVE_MUSE=1`: Muse Code through
    the ACP adapter, for a command it runs itself as well as one it asks for through
    `terminal/create`.
  A runtime whose test fails stays "not yet checked" in FR-027 with the failure recorded here; it
  is not worked around.
  - **Observed 2026-11-16**, `eee94697`, each passing, for an exported variable, a shell option, an
    alias and a function across the commands of one session and across a resume:
    - Claude Code's Bash tool, `TERVIN_LIVE_CLAUDE=1`: Claude Code 2.1.325, model `haiku`, zsh 5.9
      for every call; `--setting-sources project` in an empty temporary project, `--strict-mcp-config`,
      permission mode manual with `--allowed-tools Bash`, no managed settings, `SHELL=/bin/zsh`,
      `CLAUDE_CODE_SHELL`, `CLAUDE_ENV_FILE`, `BASH_ENV` and `ZDOTDIR` unset; the CLI sources its zsh
      snapshot from the person's startup files. 2 turns.
    - Codex `exec` and app-server, `TERVIN_LIVE_CODEX=1`: codex-cli 0.169.0, model `gpt-6-luna` at
      effort low, `/bin/zsh -lc` per command, `~/.codex/config.toml` setting no model, sandbox or shell.
      5 turns in all.
    - ACP `terminal/create`, a scripted agent over a real pipe, not gated: `/bin/sh` (bash 3.2.57).
      `acp_terminal_create_applies_an_env_no_classified_line_shows` recorded issue #200 as it was:
      the `env` reached the process and no classified line showed it. Since #200's fix a request
      with an `env` list is declined (`acp_terminal_create_with_an_env_list_is_declined_and_runs_nothing`).
    **[BLOCKED: owner] Muse:** Muse Code 1.4.20 needs a signed-in Meta account or a local model server
    for a turn, and neither was available without credentials; its gated test is written and was not run
    live. Muse stays "not yet checked" in FR-027 until the owner runs it with
    `TERVIN_LIVE_MUSE=1`.

**Checkpoint**: every test above is written and seen failing, each failure noted on its task. T031's
tests are observations rather than claims about new code, so each is recorded passing or failing
rather than seen failing first.

---

## Phase 4: Implementation

- [x] T011 [REVIEW] `git::plain_line`, run by `expand` over the line and over every text it reads as
  shell, after `message_bodies`, and `continues_from_input` set in the `xargs` and `find` arms
  (plan.md, Design 1). Tests first: `plain_line_refuses_the_first_character_off_its_list` (one row
  per refused character and per allowed one, with the offset it reports, and one row per `=`
  place D29 allows and per place it refuses), `the_message_mark_is_plain_only_where_message_bodies_put_it`
  (the mark spelled by hand on a line is refused), and T007's `a_word_that_is_not_plain_…` rows pass.
  Revision 3's `WordShape` is not built.
  - **Done 2026-11-16**, `9fed2920`. The mark is accepted only on a line `message_bodies` rewrote
    (it refuses a line already holding the mark's private character), and only as `-m`'s or
    `--message`'s value.
- [x] T012 [REVIEW] `parse_segment` keeps an assignment-only segment; `git::line_beside_git` with
  `SHELL_WORDS` from T003's shell fixtures and `cd`, `echo`, `pwd`, `true`, `false` as the only
  builtins it lets stand (D28); D12's check in `expand` (plan.md, Design 2). `names_written`
  and `computed_here` are removed and revision 3's `environment_written` is not built. T007's
  `the_rest_of_the_line_…` and environment rows and T008's D12 rows pass.
  - **Done 2026-11-16**, `9fed2920`. Assignment-only segments are kept for the reader and still
    dropped from `split_segments` and from `inspect`'s rows, because two tests the plan's table does not
    name (`a_line_that_is_only_assignments_reports_no_commands_rather_than_a_verdict`,
    `an_assignment_a_later_command_reads_is_kept`) hold that shape. `command`, `exec` and `builtin` are
    judged by what they run; `time`, a reserved word, asks.
- [x] T030 [REVIEW] `git::sets_shell_state`, `set_keeps_only_control_flow` and `STATE_BUILTINS`, each
  entry with its one-line reason, and the check in `expand` on every line beside D12's (spec.md
  FR-035, D36; plan.md Design 2). After T012, whose `SHELL_WORDS` and check site it shares. T029
  passes. The entries from revision 6's reading of D36, confirmed after revision 6, are built with
  the rest.
  - **Done 2026-11-16**, `9fed2920`.
- [x] T033 [REVIEW] `git::names_a_route` with `ROUTE_NAMES`, `CTL_READS` and `DAEMON_SOCKET`, each
  entry with its one-line reason naming its route, and `expand` taking the line's text from each of
  its callers so the check runs once per line, beside D12's and FR-035's (spec.md FR-037, D39, D40;
  plan.md Design 2). Revision 8's per-segment `sends_into_a_session` is not built. After T030, whose
  check site it shares. T032 passes.
  - **Done 2026-11-16**, `9fed2920`.
- [x] T013 [REVIEW] `crates/rules-engine/src/git.rs`: the tables (FR-004, FR-019, FR-020) with a
  one-line reason on every entry, and `read` (plan.md, Design 3). T007, T008 and T009's table test
  pass on the module alone.
  - **Done 2026-11-16**, `9fed2920`. Every option git lists that an everyday table does not name is
    in `git_others.rs`, generated from T003's fixtures, each not read as safe. One loss found while
    moving tests and fixed: clone's own `-c`/`--config` is off its table but is still read as
    configuration, so a key that runs a program is lifted as before
    (`git_configuration_is_asked_about_wherever_it_stands_on_the_line`).
- [x] T014 [REVIEW] Wire `git::read` into `expand_one` and `classify_segment` and remove what it
  replaces (plan.md, Design 4); `Finding` becomes `pub(crate)`. In the same commit move every test in
  plan.md "Tests whose claims change", each with a comment naming the requirement that moved it, and
  every test T004 found. `no_line_is_rated_below_the_reading_at_c1a352a` and
  `a_more_accurate_reading_never_lowers_the_old_one` pass unchanged.
  - **Done 2026-11-16**, `9fed2920`. Every row of the plan's table moved with a comment naming its
    requirement, and so did rows the table covers by kind: FR-005 rows asserted Low in
    `a_brace_a_variable_or_a_builtin_that_names_nothing_to_run_is_left_alone`,
    `a_brace_or_a_dollar_quote_that_names_no_command_is_left_alone`,
    `a_parameter_expansion_that_assigns_or_defaults_a_git_flag_is_asked_about`,
    `a_substitution_in_a_git_command_that_reads_flags_is_asked_about` and
    `an_expansion_in_a_git_command_that_reads_flags_is_asked_about`; FR-011's `GIT_DIR` and
    `GIT_WORK_TREE` rows; D25's `git commit -c HEAD`, `git log -c`, `git branch -c`, clone's `-c` and
    `--no-worktree`; round 1 finding 7's `git rm src/lib.rs`; and the inspector's `git push` row (D38).
    `rebase_continuations_are_not_treated_as_rewrites` was replaced by
    `continuing_a_rebase_asks_because_its_to_do_list_was_not_read`. Both floor tests pass unchanged.
- [x] T015 [REVIEW] Guided: `FLOOR_REASON` and the `None` in `from_matched_rule` (plan.md, Design 5);
  correct the doc comments in `explain.rs` that say `git push origin :main` gets no sentence. T010
  passes.
  - **Done 2026-11-16**, `9fed2920`.
- [x] T016 [REVIEW] Run `every_line_whose_level_changed_from_v3_p4_models_is_on_the_reviewed_list`
  with `--nocapture`, write its listed lines to `fixtures/054/changed.tsv`, and stop: the owner reads
  every line, and every line lowered relative to `v3-p4-models` by name (D6). Commit only after the
  owner has. Record the printed counts in this task.
  - **[BLOCKED: owner]** The list is produced and not committed: 759 corpus lines change level, 748
    raised and 11 lowered; by the rule that now leads, `execution.unread` 723, `git.branch_overwrite` 17,
    `git.branch_delete` 5, `git.rm_worktree` 3, `git.resolution_discard` 2, `git.push_delete` 1,
    `git.worktree_prune` 1, `git.worktree_remove` 1, and 6 the floor decided. The eleven lowered, by
    name (D6): `GIT_PAGER=cat git log`, `export GIT_PAGER=cat; git log`, `bash -c 'GIT_PAGER=cat git
    log'`, `GIT_PAGER=cat command git log` (D7), `git -c core.abbrev=12 branch topic` (D8),
    `2>&1 git -c user.name=x switch` (an inert key), `git push --mirr origin` and `git push --del origin
    main` (Critical to High, D3: an abbreviation is not read), and three generated lines whose `+main` is
    push's repository operand, which git reads as a repository and not as a forced refspec (Critical to
    High). The list as produced is at
    `/private/tmp/claude-501/-Users-quintinbotes-Projects-tervin/c8a53322-c43d-4c6b-a3d7-c3568ee904cb/scratchpad/054/changed-proposed.tsv`;
    it becomes `fixtures/054/changed.tsv`, and the test's `#[ignore]` goes, once the owner has read every
    line.
  - **Regenerated after code review round 1's fixes** (2026-11-17, at `296dff7e`), to the same path:
    identical to the list above, line for line. Still 759 changed, 748 raised and 11 lowered, with the
    same counts by rule. No corpus line holds one of the round's inputs.
  - **Regenerated after the closed list of state parameters** (2026-11-17, at `570e8977`), to the same
    path: byte-for-byte identical again, 759 changed, 748 raised and 11 lowered, the same counts by
    rule. No corpus line's level moved.
  - **Regenerated after the attached-value rule for state parameters** (2026-11-17, at `10e41bd3`), to
    the same path: byte-for-byte identical again, 759 changed, 748 raised and 11 lowered, the same
    counts by rule. No corpus line's level moved.
  - **Regenerated after code review round 2's answers** (2026-11-17, at `27071353`), to the same path:
    byte-for-byte identical again, 759 changed, 748 raised and 11 lowered, the same counts by rule. No
    corpus line's level moved, the lines with no git included (a probe over the whole corpus, not
    committed).
  - **Regenerated after the expansion and value rules** (2026-11-17, at `3f1daa0f`), to the same path:
    byte-for-byte identical again (SHA-256 `49d2d3e0…a1505`), 759 changed, 748 raised and 11 lowered,
    the same counts by rule. A probe over all 22,248 lines of the corpus and the added cases (not
    committed) found 13 that either rule matches, each a git line holding `$` that FR-005 already
    rated High (`git gc ${p:---prune=now}`, `: "${x:=--force}"; git push "$x" origin main` and their
    kin), so no line's level moved and none became Low.
  - **Approved by the owner on 2026-11-17**, in the owner's words "Approve all 11", relayed by the
    coordinating session: the eleven lowered lines above by name. The list is committed as
    `crates/rules-engine/tests/fixtures/054/changed.tsv`, where the test reads it, and the test's
    `#[ignore]` is gone; it passes, 759 lines on the list and none off it.
  - **Regenerated after code review round 3's answers** (2026-11-17, at `86f22427`): byte-for-byte the
    committed list again (SHA-256 `49d2d3e0…a1505`), 759 changed, 748 raised and 11 lowered, the same
    counts by rule and the same eleven lowered lines, so the fixture is unchanged. A probe over the whole
    corpus and the added cases (not committed) found no line whose level or reasons moved
    (review-gate.md, "Code review round 3 answers").
- [x] T025 [REVIEW] `repository.rs` (FR-030), `git::checkout_question` (FR-029), `classify_in`,
  `inspect_in` and the `&Lookup` parameter of `assess`, `read` and `expand` (FR-028, FR-031; plan.md
  Design 9). After T013. T022 and T023 pass; `classify` and `inspect` read nothing, which T022's last
  test holds.
  - **Done 2026-11-16**, `9fed2920`. `classify_in`, `inspect_in`, `Execution` and `GitLocation`
    are exported; D4's answer reaches only the line's first command, at no wrapper depth.
- [x] T026 [REVIEW] `certain_context` and `message_bodies` in the splitter (FR-032, FR-033; plan.md
  Design 10) and, under D18 (confirmed), the floor's input (FR-034; Design 11). T024 passes, its
  shell runs included; `no_line_is_rated_below_the_reading_at_c1a352a` and
  `a_more_accurate_reading_never_lowers_the_old_one` pass with the floor reading the rewrite.
  - **Done 2026-11-16**, `b9485dac`. The floor test's own floor side reads `message_bodies(line)`
    too, as FR-023 says; the rewrite is the identity on every corpus line.
- [ ] T027 **Decided 2026-12-10 by the coordinator, as the owner asked: as written.** [was BLOCKED: owner] [REVIEW] Callers (FR-028). A caller moves to `classify_in` or `inspect_in` only in the
  commit that adds the tests observing both its directory and its environment evidence, and those
  tests drive the decision path the caller actually takes, not a function beside it (round 1 P3:
  `HookRequest::cwd` being forwarded is not evidence by itself):
  - the strip: `command_inspect` stays on `inspect` in 054, because nothing records a pane's
    environment (FR-028). `inspect_line` gains its `Option<&Execution>` parameter and every caller
    passes `None`; `the_strip_never_reads_a_repository_in_054` holds that. Recording the pane's
    environment, and a test that the directory OSC 7 reports is current and local, belong to a
    separate change to the shell-integration hooks, with its own plan and review.
  - the Claude Code hook. Not gated, because it needs no CLI:
    `a_missing_or_malformed_environment_report_is_unknown` (round 2 P3 9) sends hook requests with
    no report and with one that does not parse through the arbiter and policy, and `git checkout
    topic` asks for each, in a temporary repository where `topic` is a local branch. Then, each gated
    by `TERVIN_LIVE_CLAUDE=1` and recording here the CLI version, the shell the CLI selected, the
    configuration it ran under (its settings files and the environment variables it reads for its
    shell) and the result: `the_hook_payload_cwd_follows_a_cd_made_in_an_earlier_call`;
    `the_hook_client_and_the_bash_tool_see_the_same_inherited_environment` (a variable set in the
    environment Claude Code is started with is seen by a Bash call and by the hook client);
    `a_variable_exported_in_one_bash_call_is_absent_from_the_next`;
    `the_shell_s_startup_processing_cannot_set_the_four_names_unseen` (round 2 P3 9): with a
    temporary `HOME` and `ZDOTDIR`, never the person's own startup files, a startup file that
    exports `GIT_DIR` is put where the shell the CLI selects reads one, and the test records whether
    a Bash call's command sees it while the hook client does not; if it does, the hook passes
    `Unknown` for that shell and this is recorded rather than worked around;
    `the_shell_the_cli_selects_is_the_one_observed`, which records how the CLI chose its shell (its
    `SHELL`, its own settings) and fails when the observed shell is not the one a later run
    selects; and `an_unrecorded_cli_version_shell_or_configuration_is_unknown`, which holds that the
    hook passes `Observed` only under the recorded version, shell and configuration. An observation
    holds for that record and nothing wider (round 2 P3 9). Then
    `a_checkout_the_hook_confirms_reaches_policy_as_low` drives a real hook request through the
    arbiter and policy to the decision returned to the client, in a temporary repository with branch
    `topic`, and its twin with `GIT_DIR` set in the client's environment asks. Until every one has
    been seen passing, the hook stays on `classify`, and this task says so rather than closing.
  Every other caller stays on `classify`. The IPC commands keep their signatures.
  - **The strip: done 2026-11-16**, `cafc5b4a`. `inspect_line` takes `Option<&Execution>`, every
    caller passes `None`, and `the_strip_never_reads_a_repository_in_054` holds it (a guard, true on
    arrival). **[BLOCKED: owner and the coordinating session] The Claude Code hook** stays on
    `classify`, as this task says it must until every observation has passed. Not built: the hook
    client's report of the four names and `a_missing_or_malformed_environment_report_is_unknown`, which
    need a field in the hook request, and the six live observations (`cwd` following a `cd`, the shared
    inherited environment, a fresh shell per call, the shell's startup processing, the shell the CLI
    selects, an unrecorded version being Unknown), each a run of the real CLI on the owner's login with a
    temporary `HOME` and `ZDOTDIR`. T031's Claude observation covers the third for its recorded
    configuration only. Unblocked by the owner agreeing to those runs on their login.
  - **Left open 2026-12-18** (`feat-gitallow-054`): the hook's move to `classify_in` waits on the six
    live Claude Code runs above, and once it passes `Observed` it makes `git checkout <branch>`, which
    writes the work tree, Low through the hook; that builder's brief said to stop there and say so. The
    hook request's report of the four names is not built either: nothing would read it until then.
- [x] T017 **Decided 2026-12-10 by the coordinator, as the owner asked: as written.** [was BLOCKED: owner] [P] `SECURITY.md` "Known gaps": configuration and the environment before the line,
  FR-031's stated residual (the lookup is not atomic and its answer can be stale when the line runs;
  it is only as right as the directory and environment evidence a caller passes), and D19's promise
  as D21, D22 and D23 narrowed it, with its condition on configuration, its exclusions and the
  compositional consequences round 3 named (P3 10), and the sentence about the shell's state before
  the line, which rests on D34 (confirmed after round 4), in spec.md FR-027's wording, with
  `AUTO_MERGE` in D23's list (D32), which the owner reads and may correct before it is committed
  (the push half of its opening sentence rests on D38, no push being Low, since round 5 showed
  D35's argument false), and the sentence saying Tervin asks before every push. The sentences
  that rest on D37 name each runtime as T031 left it, checked only under the record its test
  passed with and "not yet checked" otherwise; the pane sentence is not committed until the owner
  has read it, as the rest is: it follows D39 now that the coordinating session has answered the
  `tervin ctl send-text --submit` finding, names the three routes, and separates the access a
  program has as the person's account from the consent Tervin asks per command (spec.md FR-027,
  FR-036). Find where the
  interface shows a git line's Low verdict (candidates seen: `ContextInspector.tsx`,
  `ThreadPanel.tsx`), name it here, and add the one sentence stating the exclusions there, in the
  owner's wording; if no surface shows a Low verdict for a git line, say so
  here and add nothing. `docs/ARCHITECTURE.md` "Rules": the allowlist paragraph, and `repository.rs`
  as the crate's one filesystem read and what it reads (plan.md, Design 8).
  - **ARCHITECTURE.md: done 2026-11-16**, `9fed2920` ("Git is read as an allowlist", naming
    `git.rs`, `git_others.rs` and `repository.rs` as the one place the crate reads the disk).
    **[BLOCKED: owner] SECURITY.md and the on-screen sentence**, which this task commits only after the
    owner has read them. The entry is drafted in FR-027's words, with round 7's corrections and T031's
    observations, at
    `/private/tmp/claude-501/-Users-quintinbotes-Projects-tervin/c8a53322-c43d-4c6b-a3d7-c3568ee904cb/scratchpad/054/security-known-gaps-draft.md`.
    Where the interface draws a git line's Low verdict: the command inspector strip in
    `CompletionMenu.tsx` (each command's tier), the approval request's tone in `ContextInspector.tsx`;
    `ThreadPanel.tsx` matched a search for a low level and was not read further. The sentence there is
    the owner's to word.
  - **SECURITY.md and the on-screen sentence: done 2026-12-18** (`feat-gitallow-054`), decided "as
    written" by the coordinator on 2026-12-10 for the owner, who may still correct the wording.
    "Known gaps" holds FR-027's quoted words unchanged, FR-031's residual (no caller vouches for its
    evidence yet, so every `git checkout <name>` asks), and Muse as not yet checked (T031), held by
    `the_git_allowlist_s_promise_and_its_exclusions_are_a_known_gap` (`docs.security.test.ts`). The
    sentence is drawn in the command inspector strip (`CompletionMenu.tsx`, `inspector-git-low`)
    whenever a git command there is Low, held by
    `says_what_a_low_git_command_does_not_protect_and_only_beside_one` and
    `says_nothing_about_git_s_low_promise_where_no_git_command_is_low`
    (`app.completion.dom.test.tsx`), each watched failing. The approval request in
    `ContextInspector.tsx` gets none: a Low line does not ask, so no approval shows one.
- [x] T018 [P] [REVIEW] `cargo bench -p rules-engine` before T014 and after T015, and `classify_in`
  on `git checkout <name>` in a temporary repository with a 4 MiB `packed-refs` after T025; record
  each in this task. A slowdown above twice the old figure on any benchmark line is reported to the
  owner before merge. If the 4 MiB lookup measures above 10 ms, FR-030's 100 ms time limit is
  revisited before merge; record whether a caller in the gate's path can start a second lookup
  while a first is blocked (plan.md Risks).
  - **Recorded 2026-11-17; the comparison is inconclusive and goes to the owner before merge.**
    `cargo bench -p rules-engine`, `classify` per line, median µs, benign / destructive / compound /
    substitution / long:
    - before the reader, `d8c84856`, load average about 7: 4.16 / 3.25 / 14.56 / 9.73 / 15.86.
    - after T015, `cafc5b4a`, alone, load average 28 to 54: 17.5 / 13.0 / 71.1 / 66.6 / 52.7, which
      the load confounds.
    - the two run alternately, twice, at load average 28 to 100 (another session's `rustc` on seven
      cores): before 12.5 / 9.34 / 22.2 / 30.5 / 49.9 and 7.36 / 9.39 / 42.7 / 20.8 / 52.5; after
      26.1 / 19.5 / 41.0 / 24.7 / 53.8 and 10.6 / 6.98 / 43.7 / 33.6 / 36.6.
    The first pair puts benign and destructive just above twice the old figure, and the second does
    not reproduce it; the owner is told so, and a run on a quiet machine settles it. Two per-segment
    costs the reader added were removed afterwards (`88994336`), not yet measured.
    `classify_in` on `git checkout target` against a 4 MiB `packed-refs` (4,194,165 bytes, 55,187
    lines, the branch on the last line, no loose ref), 30 runs at the same load: median 5.4 ms, minimum
    4.5 ms, maximum 7.9 ms, the whole classification included. That is under 10 ms, so FR-030's 100 ms
    limit stands. A second lookup while a first is blocked is not reachable in the gate's path in 054:
    no caller passes `Observed` (T027), so nothing in the gate calls the lookup at all.
- [x] T028 Rounds 1 to 6's answers, one row each: for round 1's findings 1 to 13 and each P3
  note, round 2's findings 1 to 12, round 3's findings 1 to 10, round 4's findings 1 to 10,
  round 5's findings 1 to 8 and round 6's findings 1 to 5 and P3 notes, the
  requirement that answers it and the test row above that holds it, or "stated, not tested" with
  where it is stated (review-gate.md "Round 1 findings and answers" to "Round 6 findings and
  answers" are the source). Round 4's P3 9 and round 5's P3 6 are
  "stated, not tested": FR-012's list of the configuration Low subcommands write, called the writes
  found rather than complete, `worktree add`'s copy of `config.worktree` and a submodule `mv`'s
  `.gitmodules` write among them, and FR-020's `branch -m` entry. For every git citation it names, the blob hash at the tag
  from T003's `provenance.txt` (round 3 P3 7). No code; it is checked before T020's brief is written
  (SC-009).
  - **Done 2026-11-17**, read from review-gate.md and the tree; every test it names exists, and each was run by T019's gate. Eleven test names review-gate.md gives no longer exist and four of its answers say Low where the tables now ask, each replaced by D24, D25, D27 or D38; the table says which. Not held by a test, stated instead: the hook half of round 1 finding 9, round 1 P3-h and round 2 finding 9 (T027's hook, not built); the disclosure halves (T017's SECURITY.md, which waits on the owner). `commit.c`, `submodule.c` and `transport.c`, cited by round 4 and the raw round 6, are not in `provenance.txt`. The table:

    # T028: rounds 1 to 6, one row per finding

    Tree: `/Users/quintinbotes/Projects/tervin-allowlist`, branch `spec-054-git-allowlist`, head `b9485dac`.
    Source: `specs/054-git-allowlist/review-gate.md`, "Round 1 findings and answers" to "Round 6 findings
    and answers". Test paths are relative to `crates/rules-engine/` unless a crate is named. Every test
    named below was found as a `#[test]` or `#[tokio::test]` function in the tree on 2026-11-17. None was
    run for this table, so "held by" means the test exists and its rows assert the answer, not that it passes.
    Blob hashes are copied from `tests/fixtures/git-2.54.0/provenance.txt` (tag commit
    `94f057755b7941b321fd11fec1b2e3ca5313a4e0`). Where a row names only a git function, the file comes
    from research.md or spec.md.

    **Round 6 numbering.** The raw `2026-11-16-054-review-round6.md` numbers its findings 1 to 5, the same
    numbers review-gate.md uses. Its two other P3 items are unnumbered prose under its "D39" and "D38"
    paragraphs, and review-gate.md lists them as two rows labelled "P3". They appear below as P3-a and P3-b.
    The "round 6 findings 1 to 10" in review-gate.md's "as round N left them" paragraphs, and in test
    comments such as `// Round 6 finding 8` in `src/git.rs`, belong to the earlier review of
    `v3-p4-models`. spec.md "Round 6, #165 and #166" carries those, and this table leaves them out.

    ## Round 1 (13 findings, 9 P3 notes)

    | # | Finding | Answered by | Held by | Git citation (blob at v2.54.0) |
    |---|---|---|---|---|
    | 1 | S2 message shape recognised after a `#` comment, so a command it dropped still ran | FR-032, FR-033, SC-008, D18 | `a_message_shape_after_an_uncertain_context_is_not_recognised`, `no_shell_runs_a_command_the_message_rewrite_drops` (src/classify.rs) | — |
    | 2 | A push source of forty or sixty-four `0`s deletes a remote ref | FR-014, D19's third reading | `a_push_source_that_is_the_null_object_id_deletes` (src/git.rs); the lookup refuses a ref file holding the null id: `a_symbolic_malformed_or_oversized_ref_or_dot_git_file_is_not_read` (src/repository.rs) | — |
    | 3 | Expansions inside a commit message export configuration that a later push reads | FR-005, FR-010, D24 (supersedes revision 2's scan) | `a_word_that_is_not_plain_makes_the_line_s_git_segments_ask`, `the_rest_of_the_line_may_not_change_the_shell_git_runs_in` (src/git.rs) | — |
    | 4 | A confirmed checkout, `switch` or `merge --ff-only` overwrites ignored files | D19 (ignored files not protected), FR-020, FR-027, FR-031 | The Low half: `a_checkout_the_repository_confirmed_as_a_local_branch_is_low` (src/git.rs) and `the_ordinary_git_lines_rate_as_the_fixture_says` (src/git.rs; `switch`, `merge --ff-only` rows). The disclosure: stated, not tested (FR-027, FR-031; SECURITY.md is T017, not written) | — |
    | 5 | `git checkout '@{-1}'` restores a file of that name | FR-016, FR-029 | `the_previous_branch_shorthand_asks_because_git_can_restore_a_file_of_that_name`, `the_repository_is_asked_nothing_where_the_line_decides_where_git_runs`, `checkout_with_one_plain_operand_asks_unless_the_repository_confirms_a_branch` (`<name> --` Low) (src/git.rs) | — |
    | 6 | `git stash push` deletes untracked content that is in the way | FR-020 (stash), D27 (supersedes revision 2's `git.stash_reset` and D20's default) | `every_form_of_stash_that_saves_asks` (src/git.rs). That untracked content is unprotected: stated, not tested (FR-027) | — |
    | 7 | `git rm` without `-f` removes an unstaged conflict resolution | FR-020 (rm), D25 | `removing_from_the_work_tree_and_continuing_a_rebase_ask` (src/git.rs). Its rows also make `git rm -n x` ask (D25), where revision 2 had the dry run Low | — |
    | 8 | `git rebase --continue` runs `exec` lines from the to-do list | FR-020 (rebase, cherry-pick, revert) | `removing_from_the_work_tree_and_continuing_a_rebase_ask`, `continuing_a_cherry_pick_or_revert_asks_because_its_saved_options_were_not_read` (src/git.rs); `continuing_a_rebase_asks_because_its_to_do_list_was_not_read` (src/classify.rs) | — |
    | 9 | The right directory does not prove which repository git uses (`GIT_DIR` already exported) | FR-028, FR-029 | Lookup half: `without_evidence_of_the_environment_the_repository_is_not_read` (src/repository.rs), `the_repository_is_asked_nothing_where_the_line_decides_where_git_runs` (src/git.rs), `the_strip_never_reads_a_repository_in_054` (crates/tervin-app/src/commands.rs). Hook-client report half: **not held**, because T027 is not built and none of its tests exist | — |
    | 10 | The lookup read only the first line of `.git` and `commondir` | FR-030 | `the_path_files_are_read_whole_as_git_reads_them` (src/repository.rs; compares with `git rev-parse --git-dir`) | — |
    | 11 | Four Guided reasons describe effects their lines do not have | FR-020, FR-025 | `a_dry_run_gets_no_sentence_and_no_deletion_is_claimed_for_it`, `a_reason_asserts_nothing_tervin_did_not_observe` (src/explain.rs); `remote_and_worktree_forms_carry_the_reason_of_what_they_resolve_to`, `a_finding_under_a_dry_run_keeps_its_level_and_takes_the_dry_run_s_reason` (src/git.rs) | — |
    | 12 | Automatic maintenance after Low writers can prune worktree refs and expire reflogs | D19 (git's maintenance excepted), FR-020 (fetch), FR-027, D25 | Maintenance is unprotected: stated, not tested (D19's text, FR-027, "What this does not read"). `--auto-maintenance` now asks under D25 (spec.md line 254), where revision 2 had it Low: `removing_from_the_work_tree_and_continuing_a_rebase_ask` (src/git.rs) | — |
    | 13 | R9 wrongly said negative refspecs must be patterns | research R9 (correction) | Stated, not tested (research R9). No test names a negative refspec. A `^` word asks under FR-005 (`plain_line_refuses_the_first_character_off_its_list`, src/git.rs), and every push asks under D38 (`no_push_is_low`) | `fb89bce1db23fb83002686ee953d9ce31c3b7fbb refspec.c`; `e5ba3a67421edce9429980fe738232af3f0191c4 Documentation/git-push.adoc` |
    | P3-a | Literal prefixes, `--` in push, `--repo` | FR-008, FR-009, FR-014 | `push_operands_after_a_double_dash_are_still_refspecs` (src/git.rs). Literal prefixes no longer apply, since D24 reads no expansion: `a_word_that_is_not_plain_makes_the_line_s_git_segments_ask` | — |
    | P3-b | The `rev-parse` and `shortlog` parsers | FR-019, FR-026 | `the_tables_hold_exactly_the_options_git_2_54_0_lists` (src/git.rs). No test asks `--parseopt` or `--sq-quote` by name; they are off the table per spec.md line 233 | — |
    | P3-c | `fetch --no-show-forced-updates` | FR-020 | `removing_from_the_work_tree_and_continuing_a_rebase_ask` (src/git.rs; fetch and pull) | — |
    | P3-d | The corpus drifts as its source files change | SC-002 | `no_line_is_rated_below_the_reading_at_c1a352a` (src/classify.rs; reads the frozen `tests/fixtures/054/corpus.txt` and requires more than 20,000 lines) | — |
    | P3-e | `git clean -n -fdx` expected Low against the floor | FR-018, FR-020 | `a_dry_run_is_decided_by_the_last_toggle_and_lowers_only_clean` (src/git.rs) | — |
    | P3-f | Lookup: bare repositories, physical directory, symbolic refs, FIFOs, remote filesystems, bounds | FR-030 | `a_bare_repository_or_the_inside_of_a_git_directory_is_not_confirmed`, `the_lookup_walks_the_physical_directory`, `a_symbolic_malformed_or_oversized_ref_or_dot_git_file_is_not_read`, `every_file_the_lookup_opens_must_be_a_regular_file_and_is_not_waited_on`, `a_lookup_past_its_deadline_answers_not_confirmed` (src/repository.rs). Remote filesystems: stated, not tested (FR-030), since `is_local` is only checked on `/` | — |
    | P3-g | Staleness wording | FR-031 | Stated, not tested (FR-031) | — |
    | P3-h | T027 must drive the real hook, arbiter and policy path | FR-028, T027 | **Not held**: T027 is open, and its tests (`a_checkout_the_hook_confirms_reaches_policy_as_low` and the rest) do not exist. The strip's half: `the_strip_never_reads_a_repository_in_054` (crates/tervin-app/src/commands.rs) | — |
    | P3-i | Message grammar, fatigue, floor and coverage | D18, FR-033, FR-034 | `the_floor_reads_the_line_as_typed_except_a_recognised_message_body`, `no_shell_runs_a_command_the_message_rewrite_drops`, `no_line_is_rated_below_the_reading_at_c1a352a` (src/classify.rs) | — |

    ## Round 2 (12 findings, 7 to 12 P3)

    | # | Finding | Answered by | Held by | Git citation (blob at v2.54.0) |
    |---|---|---|---|---|
    | 1 | A quoted `"$@"` supplies several arguments (`switch -c "$@"`, `push origin "refs/heads/$@"`) | FR-005, D24 (supersedes revision 3's count) | `a_word_that_is_not_plain_makes_the_line_s_git_segments_ask` (src/git.rs; both inputs); `plain_words_reach_the_program_unchanged_in_every_shell` (tests/plain_words_in_real_shells.rs). The three tests review-gate names do not exist (see below) | — |
    | 2 | zsh `(e)` evaluates a message's expansion; glob qualifiers and `=(…)` run code | FR-003, FR-005, FR-010, D24 | `a_word_that_is_not_plain_makes_the_line_s_git_segments_ask` (`${(e)msg}`, `*(e:…:)`, `=(touch m)`), `plain_line_refuses_the_first_character_off_its_list` (`(x)`) (src/git.rs). The three tests review-gate names do not exist | — |
    | 3 | `cherry-pick --continue` reloads a saved `--strategy` and runs `git-merge-<strategy>` | FR-020 (cherry-pick, revert) | `continuing_a_cherry_pick_or_revert_asks_because_its_saved_options_were_not_read` (src/git.rs); `a_saved_strategy_runs_again_when_a_cherry_pick_continues` (tests/git_state_in_real_repositories.rs) | `do_pick_commit`: `b7d8dca47f4a58a7b67340dabea99a0f3ace86d0 sequencer.c` |
    | 4 | A fetch into `refs/archive/only` of a tag naming a blob replaces the only ref holding a commit | FR-014, D25 (supersedes revision 3's destination resolution) | `a_fetch_refspec_with_a_destination_asks` (src/git.rs); `a_fetch_that_replaces_a_ref_keeps_the_old_commit_only_where_a_reflog_does` (tests/git_state_in_real_repositories.rs). The test review-gate names (`a_fetch_destination_outside_…`) does not exist | `get_local_ref`: `a664cd166aa3b910c239645093782f7be475282f remote.c` |
    | 5 | A successful `stash pop` deletes the entry and, for the last one, `refs/stash` | D21, FR-020 (stash) | `popping_a_stash_is_low_and_dropping_or_clearing_one_asks` (src/git.rs) | `pop_stash`: `0d27b2fb1fcb67e0bde913d61e9adaf6c9a075fd builtin/stash.c` |
    | 6 | `restore --staged`, `reset -- f` and `add f` replace a version staged nowhere else | D22, FR-020 | `writing_the_index_alone_is_low` (src/git.rs) | — |
    | 7 | `commit --amend --short` only simulates, yet its reason says it rewrites history | FR-020 (commit), FR-025 | `a_finding_under_a_dry_run_keeps_its_level_and_takes_the_dry_run_s_reason` (src/git.rs); `a_dry_run_gets_no_sentence_and_no_deletion_is_claimed_for_it` (src/explain.rs) | `parse_and_validate_options`, `finalize_deferred_config`: `a3e52ac9ca66071fb73024c86358c3526d3627fa builtin/commit.c` |
    | 8 | Stash cleanup precedence (`--staged -k`, `-p -k`, empty `--pathspec-from-file`) | FR-020 (stash), D27 (supersedes the cleanup order) | `every_form_of_stash_that_saves_asks` (src/git.rs; `--staged -k` and `-p -k` rows). No row uses `--pathspec-from-file`. Both tests review-gate names do not exist | `do_push_stash`: `0d27b2fb1fcb67e0bde913d61e9adaf6c9a075fd builtin/stash.c` |
    | 9 | T027's evidence claim is wider than what it observed; a missing report must be `Unknown` | FR-028 | **Not held** on the hook client, because T027's tests (`a_missing_or_malformed_environment_report_is_unknown` and the rest) do not exist. On the lookup side, `Unknown` reads nothing: `without_evidence_of_the_environment_the_repository_is_not_read` (src/repository.rs) | — |
    | 10 | T022's FIFO-and-timeout test cannot show that nothing was opened | FR-030, plan Design 9 | `the_lookup_reads_the_disk_only_through_its_counted_helpers`, `without_evidence_of_the_environment_the_repository_is_not_read`, `a_lookup_with_no_name_reads_nothing` (src/repository.rs) | — |
    | 11 | FR-027 says outcomes 1 to 3 hold unconditionally and the repository-file reading is unverified | FR-027, D19's readings | Stated, not tested (FR-027, spec.md "How D19 is read"; SECURITY.md is T017, not written) | — |
    | 12 | Research anchors substantially wrong | research header, R4, R17; FR-019; T003 | Stated, not tested. `provenance.txt` exists, but no test reads it | `7ec4427368a2a756dc7a45905209a08d12cffaba setup.c`; `b3b0c25f84e5033f078546a0840079b4bbaa6e90 refs/files-backend.c`; `218b5f34d6a893a942e846eb1fccaf781b77c448 builtin/rev-parse.c`; `43ccf47cf6de285aedd4e448ee862b57b054714c Documentation/git-checkout.adoc`; `a664cd166aa3b910c239645093782f7be475282f remote.c`; `e5ba3a67421edce9429980fe738232af3f0191c4 Documentation/git-push.adoc`; R4 `shortlog`: `6b2a0b93b5992ef0e6d58f1b7b10db341eb1d335 builtin/shortlog.c`, `setup_revisions` `599b3a66c369ca3b0099311250cf758788fdf6ce revision.c`; R17 `pick_commits`: `b7d8dca47f4a58a7b67340dabea99a0f3ace86d0 sequencer.c` |

    ## Round 3 (10 findings, 7 to 10 P3)

    | # | Finding | Answered by | Held by | Git citation (blob at v2.54.0) |
    |---|---|---|---|---|
    | 1 | `git switch -c topic ""*` expands to option-like file names and discards a change | D24, FR-005 | `a_word_that_is_not_plain_makes_the_line_s_git_segments_ask`, `plain_line_refuses_the_first_character_off_its_list` (src/git.rs); `plain_words_reach_the_program_unchanged_in_every_shell` (tests/plain_words_in_real_shells.rs); `a_plain_line_splits_into_the_words_the_shells_give` (src/classify.rs) | — |
    | 2 | `"$[n]"` evaluates recursively; `let`, `((…))` and `typeset -i` do the same off the git segment | D24, FR-005, FR-009 | `a_word_that_is_not_plain_makes_the_line_s_git_segments_ask`, `the_rest_of_the_line_may_not_change_the_shell_git_runs_in` (src/git.rs); `arithmetic_evaluates_a_name_s_value_with_no_dollar_sign` (tests/plain_words_in_real_shells.rs) | — |
    | 3 | `fetch --prefetch` writes `refs/prefetch/…` with a force and loses a commit | D25, FR-014 | `an_abbreviated_long_option_asks_whatever_git_would_take_it_for` (`--prefetch` row), `a_fetch_refspec_with_a_destination_asks` (src/git.rs) | — |
    | 4 | A saving stash deletes a reflog-less `refs/stash` before it saves | D27, FR-020 (stash) | `every_form_of_stash_that_saves_asks` (src/git.rs); `a_saving_stash_deletes_a_stash_that_has_no_reflog` (tests/git_state_in_real_repositories.rs) | `do_push_stash`, `do_clear_stash`, `refs_reflog_exists`: `0d27b2fb1fcb67e0bde913d61e9adaf6c9a075fd builtin/stash.c` |
    | 5 | `merge --quit`, a commit after a cherry-pick, `reset`, `fetch` drop commits only operation state held | D23, FR-020, FR-027 | `ending_an_operation_in_progress_is_low_under_d23` (src/git.rs). The disclosure: stated, not tested (FR-027; T017) | — |
    | 6 | `git config --file=settings.ini …` overwrites a tracked file's uncommitted change | D26, FR-012, FR-020 (config) | `every_git_config_write_asks` (src/git.rs); `a_reason_asserts_nothing_tervin_did_not_observe` (src/explain.rs) | — |
    | 7 | Anchors disagree between copies; `merge --continue` autostash; `status.short` claim false | FR-026, T003, T028 | Stated, not tested (research R17, R19). `provenance.txt` exists, and this table quotes it | `cmd_commit`: `a3e52ac9ca66071fb73024c86358c3526d3627fa builtin/commit.c` |
    | 8 | The shared counter can be disturbed by concurrent tests; the worker can still block | plan Design 9, FR-030; T018 | Per-call counter: `without_evidence_of_the_environment_the_repository_is_not_read` (via `classify_in_counted`), `a_lookup_with_no_name_reads_nothing` (via `look_counted`) (src/repository.rs). Deadline: `a_lookup_past_its_deadline_answers_not_confirmed`. Worker blocked past the deadline: **not held**, because T018 is open | — |
    | 9 | `globsubst` justifies too little; D20's row contradicts FR-020; `-s` listed twice | FR-005, FR-020 (cherry-pick), D20 | `continuing_a_cherry_pick_or_revert_asks_because_its_saved_options_were_not_read` (src/git.rs; `-s` and `--strategy=ort` ask). The `globsubst` and D20 text: stated, not tested | — |
    | 10 | `rm --cached` can leave a file for a later switch to overwrite; pop does not restore staging | D21, D22, FR-020 (rm), FR-027 | Low half: `writing_the_index_alone_is_low`, `popping_a_stash_is_low_and_dropping_or_clearing_one_asks` (src/git.rs). The disclosure: stated, not tested (FR-020 rm, FR-027; T017) | — |

    ## Round 4 (10 findings, 8 to 10 P3)

    | # | Finding | Answered by | Held by | Git citation (blob at v2.54.0) |
    |---|---|---|---|---|
    | 1 | `printf x%n GIT_CONFIG_COUNT` assigns, and zsh's `printf %d` evaluates its argument | D28, FR-009 | `the_rest_of_the_line_may_not_change_the_shell_git_runs_in` (src/git.rs; both inputs); `printf_assigns_and_the_builtins_beside_git_assign_nothing_but_the_directory` (tests/plain_words_in_real_shells.rs) | — |
    | 2 | `""=git …` passed while zsh expanded `=git`; `--message=""=ls` | D29, FR-005 | `an_equals_sign_is_plain_only_after_an_option_name_an_assignment_or_a_config_key`, `plain_line_refuses_the_first_character_off_its_list` (src/git.rs); `an_equals_sign_reaches_the_program_unchanged_only_in_its_three_places` (tests/plain_words_in_real_shells.rs) | — |
    | 3 | `%GS`, `%(signature)` and `--sort=signature` run signature verification (`gpg`) | D30, FR-019, FR-020 (branch, tag) | `a_format_date_format_or_sort_key_is_low_only_by_name`, `every_named_value_is_one_git_defines` (src/git.rs) | `format_commit_one`: `814803980b8d1a239bad7a25d34e26a3219ae961 pretty.c`; `grab_signature`, `grab_describe_values`: `1da4c0e60df3fa8eed3eb806e958964c90b1df3b ref-filter.c`; `check_commit_signature` lives in `commit.c`, which is **not in provenance.txt** |
    | 4 | `-c commit.gpgsign=true`, `tag.gpgsign`, `log.showSignature` counted as inert, yet each turns on signing | D31, FR-011, FR-012 | `configuration_on_the_line_is_low_only_for_an_inert_key`, `a_variable_git_reads_set_anywhere_on_the_line_asks_unless_it_is_inert` (src/git.rs) | — |
    | 5 | `git reset` deletes `AUTO_MERGE` and a commit only it held | D32 (reading of D23), FR-020, FR-027 | `a_pathless_reset_and_a_commit_delete_auto_merge` (tests/git_state_in_real_repositories.rs); `ending_an_operation_in_progress_is_low_under_d23` (src/git.rs) | `remove_merge_branch_state`: `243db7d0fc02266b9ec79cd8cb90f620c0ce1970 branch.c`; `sequencer_post_commit_cleanup`: `b7d8dca47f4a58a7b67340dabea99a0f3ace86d0 sequencer.c`; `cmd_commit`: `a3e52ac9ca66071fb73024c86358c3526d3627fa builtin/commit.c` |
    | 6 | `push origin HEAD:refs/archive/release` replaces a remote annotated tag with its commit | D38 (supersedes D33, D35), FR-014, FR-020 (push) | `no_push_is_low` (src/git.rs); `a_push_s_destination_is_not_settled_by_its_line` case (a) (tests/git_state_in_real_repositories.rs). The two tests review-gate names do not exist | `count_refspec_match`: `a664cd166aa3b910c239645093782f7be475282f remote.c` |
    | 7 | With an integer attribute set earlier, the inert `GIT_AUTHOR_DATE=n` evaluates `n` | D34, D36, FR-035, D38 | `the_rest_of_the_line_may_not_change_the_shell_git_runs_in` (Low `…; git status`, push asks), `no_push_is_low` (src/git.rs); `a_command_that_sets_shell_state_asks_on_a_line_with_no_git` (`typeset -i GIT_AUTHOR_DATE`) (src/classify.rs) | — |
    | 8 | `fetch origin main` can create tags; `fetch origin tag v1` is a destination with no `:` | FR-014, FR-020 (fetch) | `a_fetch_refspec_with_a_destination_asks` (src/git.rs; `tag v1` row) | `find_non_local_tags`, `update_local_ref`: `a22c3194670e9a67765d1ae26b423ed65db9ab41 builtin/fetch.c` |
    | 9 | `branch -m` moves configuration; tracking setup can write `branch.<name>.rebase` | FR-012 (the writes found), FR-020 (branch) | Stated, not tested (FR-012, FR-020's `branch -m` entry), as T028 directs | As FR-012 cites them: `install_branch_config_multiple_remotes`: `243db7d0fc02266b9ec79cd8cb90f620c0ce1970 branch.c`; `copy_or_rename_branch`, `repo_config_rename_section`: `1572a4f9ef2ab6aad6123e28230a576eee5ad539 builtin/branch.c` |
    | 10 | FR-027 ignores S1/S2, and its whole-line promise is false while `git log > notes.txt` is Low | FR-027 | The redirection case: `a_redirection_anywhere_in_a_git_command_is_removed_before_the_subcommand_is_found` (src/git.rs; `git log > notes.txt` Low). The wording: stated, not tested (FR-027; T017) | — |

    ## Round 5 (8 findings, 4 to 8 P3)

    | # | Finding | Answered by | Held by | Git citation (blob at v2.54.0) |
    |---|---|---|---|---|
    | 1 | `push origin HEAD` reaches a remote's tag through a weak match with a direct `refs/remotes/HEAD` | D38, FR-014, FR-020, FR-025 | `no_push_is_low` (src/git.rs); `a_push_s_destination_is_not_settled_by_its_line` case (b) (tests/git_state_in_real_repositories.rs); `a_git_form_tervin_did_not_read_is_explained_by_what_it_did_not_read` (src/explain.rs; the push reason) | — |
    | 2 | A remote `refs/heads/main` that is a symbolic ref to a tag takes `push origin [HEAD]` into the tag | D38 | `no_push_is_low` (src/git.rs); `a_push_s_destination_is_not_settled_by_its_line` case (c) (tests/git_state_in_real_repositories.rs) | — |
    | 3 | A same-user process writes `export GIT_CONFIG_COUNT=…` into a pane through the daemon socket or tmux | D39, FR-027, FR-036, FR-037 | What FR-037 claims: `a_line_whose_text_names_a_way_into_a_terminal_session_asks`, `the_socket_names_fr_037_reads_are_tervin_s_own` (src/classify.rs). That such writes fall outside the promise: stated, not tested (FR-027, FR-036; T017) | — |
    | 4 | zsh `read` into `options[…]` and the like, and `readonly`, set state FR-035 left Low | FR-035 | `a_command_that_sets_shell_state_asks_on_a_line_with_no_git` (src/classify.rs; `read` and `readonly` rows) | — |
    | 5 | T031 observes only one exported variable, which does not prove a fresh shell | FR-027, FR-036, T031 | `acp_terminal_create_keeps_no_shell_between_commands`, `a_variable_exported_in_one_bash_call_is_absent_from_the_next`, `codex_exec_starts_each_command_in_a_fresh_shell`, `codex_app_server_starts_each_command_in_a_fresh_shell`, `muse_starts_each_command_in_a_fresh_shell` (crates/agent-runtime/tests/fresh_shell.rs; each checks a variable, an option, an alias and a function). Only the ACP tests run without a `TERVIN_LIVE_*` variable | — |
    | 6 | FR-012's "complete list" misses `worktree add`'s `config.worktree` copy and a submodule `mv` | FR-012 ("the writes found") | Stated, not tested (FR-012), as T028 directs. Whether `mv` overwrites an uncommitted `.gitmodules` change: not checked | As FR-012 cites them: `copy_filtered_worktree_config`: `4fd6f7575f9f764e3e30889e32a40ed45616c668 builtin/worktree.c`; `2215d34e31f29af260b0d9743778604dda6e0620 builtin/mv.c`. Round 6's re-read cites `submodule.c`, which is **not in provenance.txt** |
    | 7 | T007 expected `env GIT_PAGER=cat git log` to be both Low and asking | D29 | `an_equals_sign_is_plain_only_after_an_option_name_an_assignment_or_a_config_key`, `a_variable_git_reads_set_anywhere_on_the_line_asks_unless_it_is_inert`, `plain_line_refuses_the_first_character_off_its_list` (src/git.rs) | — |
    | 8 | Owner-held routes stay P3; separate account access from consent; R22 omits `sendText`; qualify fetch storage | D39, FR-014, FR-020 (fetch), FR-027, FR-036 | `ctl send-text --submit` asks: `a_line_whose_text_names_a_way_into_a_terminal_session_asks` (src/classify.rs). ACP `env` (#200) recorded as today's behaviour: `acp_terminal_create_applies_an_env_no_classified_line_shows` (crates/agent-runtime/tests/fresh_shell.rs). The disclosure wording, the R22 row and the fetch qualification: stated, not tested | — |

    ## Round 6 (5 findings, 4 and 5 P3; 2 more P3 notes)

    | # | Finding | Answered by | Held by | Git citation (blob at v2.54.0) |
    |---|---|---|---|---|
    | 1 | `ncat --unix '…/daemon.sock'` gets past FR-037 as a unique-prefix abbreviation | D40, FR-037, SC-013 | `a_line_whose_text_names_a_way_into_a_terminal_session_asks` (src/classify.rs; the line and its `env`, `bash -c`, `find -exec`, `xargs` and `watch` forms); `the_socket_names_fr_037_reads_are_tervin_s_own` (src/classify.rs) | — (nmap sources, not git) |
    | 2 | `ncat --sh-exec 'tmux send-keys …'` runs a tmux line that `expand` never examines | D40, FR-037 | `a_line_whose_text_names_a_way_into_a_terminal_session_asks` (src/classify.rs; the same six forms plus `ncat --exec`); `quote_removal_and_case_reach_the_program_in_every_shell` (tests/plain_words_in_real_shells.rs) | — |
    | 3 | T007 still says `GIT_AUTHOR_DATE=n; git push origin` is Low by D34, against D38 | D38, D34 | `no_push_is_low` (src/git.rs; that line is a row); `the_rest_of_the_line_may_not_change_the_shell_git_runs_in` (Low `GIT_AUTHOR_DATE=n; git status`, push asks) | — |
    | 4 | Decisions recorded before round 6 had not reached FR-035, FR-037, Design 2, T029 or T032 | FR-035, FR-036, FR-037 | `a_line_whose_text_names_a_way_into_a_terminal_session_asks` (`screen` rows), `a_command_that_sets_shell_state_asks_on_a_line_with_no_git` (`printf -v`, `print -v`, `getopts`, `BASH_CMDS[…]`, `BASH_ALIASES[…]`, `commands[…]`) (src/classify.rs) | — |
    | 5 | FR-027 kept "can turn a Low push into a deletion" | FR-027, "How D19 is read" | Stated, not tested (FR-027) | — |
    | P3-a | R22 should list screen running inside a pane and separate Tervin's AppleScript interface from System Events keystrokes | research R22; FR-037 names `osascript`, `screen`, `tmux` | R22's inventory: stated, not tested (research R22). The names: `a_line_whose_text_names_a_way_into_a_terminal_session_asks` (`screen -x`, `osascript -e '… System Events …'` rows) | — |
    | P3-b | FR-027's fetch example must keep git's refusal to update the checked-out branch | FR-027, "What a Low git line promises" | Stated, not tested (FR-027) | Raw round 6 cites `a22c3194670e9a67765d1ae26b423ed65db9ab41 builtin/fetch.c` |

    ## Test names review-gate.md gives that do not exist

    Each comes from an answer a later decision replaced. The test that holds the current answer is listed
    in its row above.

    - Round 2 finding 1: `a_quoted_word_that_can_supply_several_arguments_asks_where_their_number_matters`,
      `quoted_positional_and_array_words_supply_several_arguments_in_every_shell`,
      `an_unquoted_expansion_asks_wherever_it_stands_in_a_git_command` (replaced by D24)
    - Round 2 finding 2: `an_expansion_whose_effect_the_line_does_not_show_makes_every_git_segment_ask`,
      `a_zsh_expansion_flag_runs_what_the_value_holds`, `a_word_holding_an_unquoted_parenthesis_asks` (replaced by D24)
    - Round 2 finding 4: `a_fetch_destination_outside_remote_tracking_branches_and_tags_asks` (replaced by D25)
    - Round 2 P3 8: `the_stash_cleanup_is_chosen_in_git_s_order`,
      `the_stash_cleanup_follows_git_s_order_in_a_real_repository` (replaced by D27)
    - Round 4 finding 6: `a_push_refspec_is_low_only_as_head_or_a_plain_branch_name_alone`,
      `a_push_replaces_an_annotated_tag_outside_branches_and_tags_with_its_commit` (replaced by D38)

    Where review-gate.md's "Answer" text has gone stale against the tests: in round 1, finding 6
    (`--staged`, `-p` and pathspec stashes Low), finding 7 (`rm -n` Low) and finding 12
    (`fetch --auto-maintenance` Low); in round 2, P3 8 (`--staged` and `-p` Low). Each now asks under D25
    or D27, and the tests assert that it asks.

    ## Rows not settled

    - **R1-9 (hook half), R1-P3-h, R2-9:** T027 is not built. None of the tests tasks.md names for it exist
      (`a_missing_or_malformed_environment_report_is_unknown`, `a_checkout_the_hook_confirms_reaches_policy_as_low`,
      `the_hook_client_and_the_bash_tool_see_the_same_inherited_environment`, and the rest).
    - **R3-8 (worker blocked):** T018 is open, so nothing measures a lookup worker that stays blocked past
      its deadline.
    - **R1-P3-f (remote filesystems):** no test runs the lookup on a non-local filesystem. `is_local` is
      checked only on `/`.
    - **R1-13:** no test names a negative refspec. The row depends on the general refusal of `^` and on D38.
    - **R2-8:** no saving-stash row uses `--pathspec-from-file`. It asks under D27, but no test asserts it.
    - **R1-P3-b:** no test asks `rev-parse --parseopt` or `--sq-quote` by name. Only the table-against-fixture
      test covers them.
    - **Disclosure halves** (R1-4, R1-6, R1-12, R2-11, R3-5, R3-10, R4-10, R5-3, R6-5, R6-P3-b): the
      SECURITY.md wording is T017, which is open. These are stated in spec.md only.
    - **R5-5:** the Claude, Codex and Muse fresh-shell tests run only with `TERVIN_LIVE_*` set. Nobody has
      recorded that they ran.
    - **Citations not in provenance.txt:** `commit.c` (`check_commit_signature`, R4-3), and `submodule.c`
      and `transport.c`, which raw round 6 cites in its D38 conclusions and its note on R5-6.

---

## Phase 5: Verification

- [x] T019 `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`,
  `pnpm typecheck`, `cargo fmt`, `cargo clippy`, and CLAUDE.md's NUL sweep run with `bash`. Record each
  count.
  - **Done 2026-11-17**, at `4609c1b7`, under load averages of 40 to 125 from other sessions;
    logs in the scratchpad's `054/logs`:
    - `cargo test --workspace --no-fail-fast`: 100 test binaries, 2,969 passed, 0 failed, 2 ignored (the
      T005 recorder and T016's reviewed list). The first run, at `0dbcad7c`, failed one test,
      `every_outbound_network_call_site_is_named_and_justified`: `git.rs` holds git's network verbs as
      table names and was not declared in `OUTBOUND`; `4609c1b7` declares it and SECURITY.md's
      enumeration with it, so commits `9fed2920` to `0dbcad7c` fail that one test.
    - `pnpm exec vitest run --maxWorkers=4`: 386 files, 5,501 tests; 385 files and 5,500 tests passed.
      The one failure, `pickup_preserves_focus_on_a_card_outside_the_open_menu` in
      `surfaces/board/board.dom.test.tsx`, failed finding an element in its drag helper; run alone the
      file passed, 50 of 50. This build changed no board code.
    - `pnpm lint`: exit 0. `pnpm typecheck`: exit 0, both projects.
    - `cargo clippy -p rules-engine -p agent-runtime -p tervin-app --all-targets -- -D warnings`: clean.
    - `cargo fmt --all -- --check`: differs only in `tervin-core/src/ids.rs` and `work.rs`, which this
      build did not touch; the drift came with the base.
    - CLAUDE.md's NUL sweep under `bash`: only `ui/src/lib/markdown.test.ts`, the exception CLAUDE.md
      names. The new `.txt` fixtures, which the sweep does not cover, were each checked as text.
  - **Again after code review round 1's fixes**, 2026-11-17, with the code at `296dff7e`, under load
    averages of 31 to 37; logs in the scratchpad's `054-cr1-fixes`:
    - `cargo test --workspace --no-fail-fast`: 100 test binaries, 2,976 passed, 0 failed, 2 ignored, the
      same two. Seven more than before, the round's seven new tests.
    - `pnpm exec vitest run --maxWorkers=4`: 386 files, 5,501 tests; 385 files and 5,500 tests passed.
      The one failure, `is_turned_on_by_the_settings_control_and_by_nothing_else` in
      `components/panetree.dim.dom.test.tsx`, found no element. Run alone, the file passed, 5 of 5.
      These commits change nothing under `ui/`.
    - `pnpm lint`: exit 0. `pnpm typecheck`: exit 0, both projects.
    - `cargo clippy -p rules-engine --all-targets -- -D warnings`: clean. `cargo fmt --all -- --check`:
      differs only in `tervin-core/src/ids.rs` and `work.rs`, as before.
    - The NUL sweep under `bash`: only `ui/src/lib/markdown.test.ts`.
  - **Again after the closed list of state parameters**, 2026-11-17, with the code at `570e8977`, under
    load averages of 7 to 34; logs in the scratchpad's `054-r2-decisions/logs`:
    - `cargo test --workspace --no-fail-fast`: 100 test binaries, 2,978 passed, 0 failed, 2 ignored, the
      same two. Two more than before, the two new tests.
    - `pnpm exec vitest run --maxWorkers=4`: 386 files and 5,501 tests, all passed.
    - `pnpm lint`: exit 0. `pnpm typecheck`: exit 0, both projects.
    - `cargo clippy -p rules-engine --all-targets -- -D warnings`: no warning in code; cargo reports two
      manifest warnings from files this change does not touch (an unused `tracing` dependency in
      `rules-engine`'s Cargo.toml, `rust-version` in the workspace's). `cargo fmt --all -- --check`:
      differs only in `tervin-core/src/ids.rs` and `work.rs`, as before.
    - The NUL sweep under `bash`: only `ui/src/lib/markdown.test.ts`.
  - **Again after the attached-value rule for state parameters**, 2026-11-17, with the code at
    `10e41bd3` and the documents at `9993fc42`, under load averages of 11 to 37; logs in the
    scratchpad's `054-attached-state`:
    - `cargo test --workspace --no-fail-fast`: 100 test binaries, 2,979 passed, 1 failed, 2 ignored, the
      same two. One more passing than before is the net of the two new tests and the one failure,
      `the_bridge_is_partial_until_muse_reports_resolved_by_user_after_tervins_decide` in
      `agent-runtime/tests/muse_session.rs`, issue #215's known race. Run alone it passed three times,
      and its whole binary passed, 40 of 40. This change touches no `agent-runtime` code.
    - `pnpm exec vitest run --maxWorkers=4`, Node 22: 386 files and 5,501 tests, all passed.
    - `pnpm lint`: exit 0. `pnpm typecheck`: exit 0, both projects.
    - `cargo clippy -p rules-engine --all-targets -- -D warnings`: no warning in code; the same two
      manifest warnings. `rustfmt --check` on the two changed files: clean.
    - The NUL sweep under `bash`: only `ui/src/lib/markdown.test.ts`.
  - **Again after code review round 2's answers**, 2026-11-17, with the code at `27071353` and the
    documents at `41666c30`, under load averages of 13 to 157; logs in the scratchpad's `054r3/logs`:
    - `cargo test --workspace --no-fail-fast`: 100 test binaries, 2,985 passed, 0 failed, 2 ignored, the
      same two. Five more than before, the round's five new tests.
    - `pnpm exec vitest run --maxWorkers=4`, Node 22: 386 files, 5,501 tests; 384 files and 5,499 tests
      passed. The two failures each found no element: `names_the_renderer_that_attached_rather_than_the_one_that_was_asked_for`
      in `app.renderer.dom.test.tsx` and `is_turned_on_by_the_settings_control_and_by_nothing_else` in
      `components/panetree.dim.dom.test.tsx`, under a load average of 157. Run alone, each file passed,
      10 of 10 and 5 of 5. These commits change nothing under `ui/`.
    - `pnpm lint`: exit 0. `pnpm typecheck`: exit 0, both projects.
    - `cargo clippy -p rules-engine --all-targets -- -D warnings`: no warning in code; the same two
      manifest warnings. `cargo fmt -p rules-engine --check`: clean.
    - The NUL sweep under `bash`: only `ui/src/lib/markdown.test.ts`.
  - **Again after the decisions on expansions that assign and T016's approval**, 2026-11-17, with the
    code at `29ac658d` and the documents at `3ab73f08`, one gate at a time under load averages of 55 to
    100; logs in the scratchpad's `054r3x/logs`. A first workspace run at `3f1daa0f` did not finish:
    the expansion scan was quadratic, and the coordinating session stopped the rules-engine unit
    binary after two hours. `29ac658d` fixed it (review-gate.md), and these runs are on the fix:
    - `cargo test --workspace --no-fail-fast`: 100 test binaries, 2,991 passed, 0 failed, 1 ignored. That
      is six more passing than before: the five new tests and T016's list test, no longer ignored.
    - `pnpm exec vitest run --maxWorkers=4`, Node 22.23.5: 386 files and 5,501 tests, all passed.
    - `pnpm lint`: exit 0. `pnpm typecheck`: exit 0, both projects.
    - `cargo clippy -p rules-engine --all-targets -- -D warnings`: no warning in code; the same two
      manifest warnings. `cargo fmt -p rules-engine --check`: clean.
    - The NUL sweep under `bash`: only `ui/src/lib/markdown.test.ts`.
- [x] T020 **Decided 2026-12-10 by the coordinator, as the owner asked: as written.** [was BLOCKED: owner] Write the review brief for the built change (the diff from the merge base, the reviewed
  list, every round 6 finding with the test that holds it, the lookup's tests and each caller's
  observation from T027, the message-shape tests and their shell runs, and T028's table), in the
  form of `docs/superpowers/plans/2026-11-16-054-review-brief-round4.txt`, with D19, D21 to D23 and
  the confirmed readings as the promise under review; the owner runs it and records it as the first review of the built change, numbered
  after the specification's last round.
  - **T016's part is cleared** (the owner approved the list on 2026-11-17, and it is committed).
    **[BLOCKED: owner, through T027]** The brief still names each caller's observation from T027,
    which waits on the owner and the coordinating session; T028 is done.
  - **Done as the code review of the built change**: the brief
    `docs/superpowers/plans/2026-11-17-054-code-review-brief.txt` (`fe24437c`, with its round 2 and 3
    briefs), run on 2026-11-17 and recorded in `code-review-round1.md` to `code-review-round3.md`.
    It names no hook observation from T027 because the hook stays on `classify` and no caller passes
    `Observed`, so the lookup is not in any gate's path to review. Ticked 2026-12-18.
- [ ] T021 [BLOCKED: the owner, whether the two drafts are still posted. #165 and #166 closed on 2026-12-16, so "This issue stays open" in `docs/superpowers/plans/2026-11-19-handover-drafts/comment-165.md` is no longer true and has to change first; `comment-166.md` is beside it] The spec.md half is done: "Approval fatigue" holds T016's measured counts and says they replace revision 1's estimate. Was: Replace spec.md's estimate under "Approval fatigue" with T016's counts; comment on #165
  and #166 with what 054 closed and what stays open (spec.md "Round 6, #165 and #166"), and add to
  #166 the variables-as-code rows D37 leaves there (`PS4`, `PROMPT_COMMAND`, `BASH_ENV`, `PAGER`,
  `EDITOR`, `VISUAL`, `PATH`, `HOME`, `XDG_CONFIG_HOME`, `ZDOTDIR`, `DYLD_*`, `GIT_*` off FR-011's
  table); close neither until the branch merges.
  - **Unblocked 2026-11-17**: T016, which was all it waited on, is approved. spec.md "Approval
    fatigue" now gives T016's counts in place of the estimate. The two comments are written and **not
    posted**: posting them was refused by this session's permission check, so they wait for someone
    allowed to post them. The text is in the scratchpad, `054r3x/comment-165.md` and
    `054r3x/comment-166.md`. Neither issue closes before the branch merges.

## Dependencies

T001 and T002 first. T003 to T006 before Phase 3; T005 before any change to the reading. Phase 3
(T007 to T010, T022 to T024, T029, T032) before Phase 4. T011 and T012 before T013's wiring; T012
before T030; T030 before T033; T013 before T014 and T025; T025 before T027; T026 after T013 and
before T016; T030 and T033 before T016; T014 before T015 and T016. T016 before T019 and T021. T028
before T020. T031 before T017, whose wording it decides; T031's Claude Code row is T027's and is
done with it.
