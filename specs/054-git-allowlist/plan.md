# Implementation Plan: git as an allowlist

**Branch**: `spec-054-git-allowlist` | **Date**: 2026-11-16 | **Spec**: [spec.md](spec.md)

**Input**: [spec.md](spec.md), the tree and git 2.54.0 as read in [research.md](research.md).

## Summary

One new module, `crates/rules-engine/src/git.rs`, reads a git segment against tables taken from git
2.54.0 and returns three lists: what it could not read, the destructive forms it recognised, and
the command lines configuration or environment on the line hands to a shell. `expand_one`'s `"git"`
arm and `classify_segment`'s git block both call it and keep nothing of their own. A git segment
with nothing in any list is Low, and the reader can say which table entry consumed each of its
words.

Three smaller changes make that reading possible: each word of a segment carries its quoting
(`Segment::shapes`), an assignment-only segment that sets a variable git reads is no longer dropped
before anything looks at it, and the measurement fixture records the merged classifier's levels
before anything changes. The floor, the coverage check, `policy.rs` and `explain.rs`'s shape are
untouched. Nothing is built until [review-gate.md](review-gate.md)'s review has run.

The owner's decisions of 2026-11-16 add two parts. **D4**: a second new module,
`crates/rules-engine/src/repository.rs`, answers whether one name is a local branch with no path of
that name, by reading git's ref files with no process (Design 9). Its answer is an argument to
`assess`, computed by two new entry points, `classify_in` and `inspect_in`; `classify` and `inspect`
read nothing, as now. **D14**: the splitter reads Claude Code's two commit message forms as a message
(Design 10), and under D18 the floor is given the same rewritten line (Design 11).

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on rustc 1.100.0 on this machine.

**Primary Dependencies**: none new. `shell-words` stays the word splitter; the shapes are a second,
narrower scan checked against its output.

**Storage**: none. No schema, IPC, seal or shell-hook change. The IPC commands keep their
signatures; `command_inspect`'s body chooses `inspect_in` or `inspect` (Design 9).

**Testing**: `cargo test --workspace --no-fail-fast`. The classifier's tests are tests of the thing
itself: they call `classify` and `inspect` on strings, which is what the gate does, so nothing is
mocked. The table capture runs the real `git` and returns early, naming what was absent, when git is
missing or is not 2.54.0. The lookup's tests build real temporary repositories with the real `git`
(loose and packed refs, a linked worktree, a submodule, a reftable repository) in each test's own
directory and return early, naming the absence, without git; the classifier's own D4 tests pass a
lookup answer built by hand, so they read no disk. The message-shape tests are classifier tests on
strings; what the shells do with the shapes is research R16, observed by hand, not a test.
`pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck` for the documents the change
touches.

**Constraints**: the honesty rule (a Low git line is a claim that Tervin read all of it); Guided's
sentence is an `Option` and `KNOWN` gains nothing; nothing rated below `c1a352a`; no allow rule wider
than at `c1a352a`; every bound and table carries its reason.

**Scale**: `git.rs` with its tables, est. 1,200 to 1,600 lines including tests; `repository.rs`,
est. 250 to 400 lines including tests; the message-shape rewrite in `classify.rs`, est. 100 to 150
lines; about 600 lines removed from `classify.rs`; three fixture files; edits to `classify.rs`,
`explain.rs`, `crates/tervin-app/src/commands.rs` (`command_inspect`), one script,
`docs/ARCHITECTURE.md`, `SECURITY.md`.

## Checks against CLAUDE.md

- **Protected area.** The rules engine. The review in [review-gate.md](review-gate.md) runs before
  any `[REVIEW]` task in [tasks.md](tasks.md), and its findings are answered in that file. D4 changes
  the rules engine's inputs: a verdict from `classify_in` depends on the repository's ref files and
  one `lstat` of the work tree, not only on the line. D18 changes the floor's input. review-gate.md
  "What D4 and D14 add to the protected surface" says what the review checks for each.
- **Honesty rule.** Every not-read verdict says what Tervin did not read; no reason claims what a
  command does unless the reader recognised the form. "Low" is reachable only through a table entry
  (FR-023's assertion).
- **Guided.** `explain.rs`'s two sources are unchanged. Two lines gain their finding's reason (FR-025).
  D15 adds one condition that returns `None`.
- **Testing standard.** Each test is named as a claim; the capture runs the real git; the lookup is
  tested against real repositories, and a caller opts into it only with a test that observed its
  directory (T027).
- **Atomic changes.** `docs.cratemap.test.ts` requires `rules-engine/src/git.rs` and
  `rules-engine/src/repository.rs` to be named in `docs/ARCHITECTURE.md` in the commit that adds
  each. The tests whose claims change (below) move in the commit whose code changes them.

## Design

### 1. Word shapes (FR-005)

`Segment` gains `pub(crate) shapes: Vec<WordShape>`, one per entry of `args`:

```rust
pub(crate) struct WordShape {
    expansion: Option<Quoting>,   // None, Quoted (one word), Unquoted (may split and glob)
    begins_with_expansion: bool,
    unquoted_glob_or_brace: bool,
    unquoted_redirection: bool,   // an unquoted `<` or `>` anywhere in the word
}
```

`parse_segment` computes them by scanning `raw` with the quote rules `split_nested` already follows
(single quotes literal, double quotes expand, backslash escapes outside single quotes, the
`SUBSTITUTED` mark counts as a quoted or unquoted expansion by where it stands). If the scan finds a
different number of words than `shell_words::split`, every shape is `Unquoted` and
`begins_with_expansion`, which over-asks and never under-reads. `child_of` slices `shapes` exactly as
it slices `args`, so `nice git push origin "$b"` keeps the knowledge that `"$b"` was quoted, which a
re-quoted `raw` loses. The legacy copy has its own `Segment` and is not touched.

A child made by `xargs`, or by `find` with `{}` or `+`, is marked `continues_from_input: bool`
(FR-017), set in the two arms of `expand_one` that build such a child.

### 2. Environment the line may set (FR-010, FR-011, D12)

`parse_segment` keeps an assignment-only segment when any assignment in it names a variable git
reads (the `read` set it already keeps for, widened by `git::reads_variable`). Then `expand`'s
`named` sees it, wherever on the line it was and whatever `set -a` said. `names_written` is replaced
by `git::environment_written(raws) -> Written`, which:

- collects every token naming a variable git reads (prefix `GIT_`, and the eleven names of FR-010)
  that is not a plain read `$NAME`/`${NAME}`;
- records, for each prefix assignment, assignment-only word and `export`/`declare`/`typeset`/`local`/
  `readonly` operand of the form `NAME=literal`, the name and the literal value;
- sets `indirect` for a nameref declaration, `${!…}`, or an assignment builtin with an expanded operand;
- returns `Written { names: Vec<(String, Option<String>)>, indirect: bool }`, `None` for a value
  that is not a literal.

The free-text exemption (a token inside `-m`'s value) is applied by `git::read`, which knows which
words are free text, by removing those words' tokens before it asks whether anything non-inert was
written. When the mapping from a token to a word is uncertain the token counts.

D12 is one check in `expand`: if `Written` names a GIT_* program variable with a value that is not
inert and the line runs no git, push one `unread`.

### 3. The reader (`git.rs`)

```rust
pub(crate) struct Reading {
    pub(crate) not_read: Vec<String>,     // reasons; each becomes `execution.unread`, High
    pub(crate) findings: Vec<Finding>,    // recognised forms, at their own levels
    pub(crate) lifted: Vec<String>,       // command lines from configuration or environment values
    pub(crate) consumed_by: Vec<Entry>,   // for FR-023: which table entry read each word
}
pub(crate) fn read(seg: &Segment, written: Option<&Written>, lookup: &Lookup) -> Reading;
```

`lookup` is D4's answer (Design 9); it is read only by the `checkout` operand rule, and only when
`checkout_question` named this segment.

Steps, each one a function with its own tests:

1. `unparsed` or `continues_from_input`: not read.
2. Remove redirections (FR-003) using `shapes[i].unquoted_redirection` and a table of the operator
   forms; a word with an unquoted `<`/`>` that is not one of them is not read.
3. Git's own options against `GLOBAL` (R3), exact; `-c`/`--config-env` to the configuration check.
4. The subcommand: literal and on `SUBCOMMANDS`, else not read (FR-006).
5. The subcommand's arguments against its `Sub`: a left-to-right walk that consumes values first
   (FR-008), resolves toggles last-wins, selects a mode where the first operand names one (`stash`,
   `remote`, `config`, `worktree`, `reflog`), applies FR-009 to every word with an expansion, and
   applies the operand rule (FR-014 to FR-016).
6. Environment: if `written` names anything not inert outside free-text words, not read; values of
   program variables go to `lifted`.

Tables are `static` slices:

```rust
struct Opt { long: Option<&'static str>, short: Option<char>, value: Value, negatable: bool, class: Class }
enum Value { None, Required, Optional }
enum Class { Low, Finding(&'static Rule), NotReadAsSafe, RunsProgram(&'static str) }
struct Sub { name: &'static str, options: &'static [Opt], operands: Operands, modes: &'static [Mode] }
```

`Rule` carries the existing rule id, level, categories, reason and side effects, so `git.force_push`
and the others keep their ids and words. `Finding` in `classify.rs` becomes `pub(crate)` so `git.rs`
can build one. `Class::NotReadAsSafe` is a finding of the "not read as safe" kind (FR-013);
`Class::RunsProgram` is not read.

Each `Opt` has a one-line comment giving the reason for its class, which is what the review reads.
Options git lists that the review has not classified sit in the table as `NotReadAsSafe`, so the
completeness test (step 6 of the order below) holds the whole of git's list and not only the Low part.

### 4. Wiring

- `expand_one`, `"git"` arm: `let r = git::read(&seg, Some(&out.written), lookup)`; each `not_read`
  is `unread(out, reason)`; each `lifted` line is split and expanded at `depth + 1`, as configuration
  values are today. The arm keeps nothing else. `expand` gains the `&Lookup` parameter and passes it
  down; `expand_line` (policy's covering check) passes `Lookup::NotAsked`.
- `classify_segment`, git block: `out.extend(git::read(seg, None, &Lookup::NotAsked).findings)`.
  Findings never depend on the environment or the repository, so neither is needed here, and the
  reading is a pure function of the segment.
- Removed from `classify.rs`: `GIT_OPTIONS_WITH_VALUE`, `GIT_FLAGS_READ`, `GIT_PROGRAM_VARIABLES`
  (moves to `git.rs`), `long_option`, `short_option`, `long_in`, `checkout_is_given_paths`,
  `first_operand`, `discards_working_tree`, `deletes_an_unmerged_branch`, `overwrites_a_branch`,
  `drops_reflog_entries`, `prunes_now`, `computed_here`, `names_written`, `Segment::has_long`,
  `Segment::git_subcommand`, and their doc comments. `git_key_runs_a_program` moves to `git.rs`.
- `assess` gains the `&Lookup` parameter (Design 9) and gives `legacy::classify` the rewritten line
  (Design 11). `classify` and `inspect` pass `Lookup::NotAsked`. `legacy` and `policy.rs`: unchanged.

### 5. Guided (FR-025, D15)

`classify.rs` exports the floor's sentence as `pub(crate) const FLOOR_REASON`. `explain`'s
`from_matched_rule` returns `None` when the line's reasons, or the reasons of the command it would
describe, hold `FLOOR_REASON`. Each new rule's reason is checked by the existing
`a_guided_explanation_is_one_sentence_or_none` once its lines are added to `CORPUS`.

### 6. The tables and their capture (FR-026)

`scripts/git-option-tables.sh` runs, in a temporary repository, `git --list-cmds=builtins` and, for
each subcommand on the tables, `git <sub> --git-completion-helper-all` and `git <sub> -h`, and writes
`crates/rules-engine/tests/fixtures/git-2.54.0/<sub>.txt`. It refuses to write when `git --version`
is not 2.54.0 and says which version it found. The revision options are written by hand into
`fixtures/git-2.54.0/revision-options.txt`, each with the `revision.c` line it came from. The test
`the_tables_hold_exactly_the_options_git_2_54_0_lists` reads the fixtures with `include_str!`, so it
needs no git at test time.

### 7. Measurement (FR-024, SC-004)

- `corpus()` is extracted from `no_line_is_rated_below_the_reading_at_c1a352a` so the two corpus tests
  read the same 22,122 lines.
- `record_the_merged_level_of_every_corpus_line_that_runs_git`, `#[ignore]`, writes
  `fixtures/054/v3-p4-models-levels.tsv` (escaped line, level) when `TERVIN_054_RECORD` names the
  path. It is run once, on the tree **before** any change to the reading, and the fixture is
  committed with it.
- `every_line_whose_level_changed_from_v3_p4_models_is_on_the_reviewed_list` compares the levels now
  with that fixture and fails unless the changed lines equal `fixtures/054/changed.tsv` (line, old,
  new, rule). It prints counts by direction and by rule with `--nocapture`, which is the fatigue
  report the spec's estimate is replaced by.
- `fixtures/054/ordinary-git.txt` holds the ordinary-work lines and their expected levels;
  `the_ordinary_git_lines_rate_as_the_fixture_says` reads it.

### 8. Documents (FR-027)

`docs/ARCHITECTURE.md` "Rules": a paragraph after "Unparseable is `Moderate`…": git is read against
2.54.0's tables and is Low only when every word was read; what it does not read (configuration,
earlier lines); the module name. `SECURITY.md` "Known gaps": one entry for configuration and the
environment before the line, and FR-031's stated residual for the lookup. The doc comments in
`explain.rs` about `git push origin :main` and in `classify.rs`'s module header; `classify_in`'s doc
comment says what it reads, and `classify`'s "nothing is read from disk" stays as it is because it
stays true. ARCHITECTURE.md names `repository.rs` as the one place the crate reads the disk.

### 9. The repository lookup (D4; FR-016, FR-028 to FR-031)

```rust
// classify.rs
pub fn classify_in(command: &str, dir: &str) -> RiskAssessment;   // reads, then assess
pub fn inspect_in(command: &str, dir: &str) -> LineParse;         // reads once for the line
fn assess(segments: &[Segment], text: &str, cwd: &str, lookup: &Lookup) -> RiskAssessment;

// git.rs (pure)
pub(crate) fn checkout_question(segments: &[Segment]) -> Option<&str>;   // FR-029

// repository.rs (the only filesystem reads in the crate)
pub(crate) enum Lookup { NotAsked, Branch(String), NotConfirmed }
pub(crate) fn look(name: Option<&str>, dir: &str) -> Lookup;            // FR-030
```

`classify_in` is `split_segments`, then `look(checkout_question(&segments), dir)`, then `assess` with
that answer and `dir` as `cwd`. `look(None, _)` returns `NotAsked` and touches nothing, so a line
with no candidate costs nothing it did not cost before. `git::read` rates the candidate Low only for
`Branch(name)` with the same name, and not read with FR-031's reason for anything else.

`repository.rs` uses `std::fs::symlink_metadata`, `std::fs::metadata` and `File::open` with
`Read::take` for the bounded reads, and nothing else from `std::fs`; no `std::process`. The test
`the_lookup_starts_no_process_and_writes_nothing` reads the module's own source and fails on
`std::process`, `Command`, `OpenOptions`, `File::create`, `fs::write`, `create_dir`, `remove_`,
`rename`, `set_permissions` or `hard_link`, in the manner of `no_route_here_writes_or_runs_anything`.
Each bound (4 KiB, 256 bytes, 4 MiB, 65,536 lines) is a named constant with its reason, as FR-030
gives it.

Callers (FR-028). `command_inspect` calls `inspect_in` when the pane reported its directory and
`inspect` when it fell back to the project root; `inspect_line` takes which one as an argument so its
existing tests keep calling the pure form. The Claude Code hook's decision moves to `classify_in`
with the payload's `cwd` only after `the_hook_payload_cwd_follows_a_cd_made_in_an_earlier_call` has
been seen passing against the real CLI (T027); until then it stays on `classify`. Every other caller
in `agent-runtime` and `tervin-app` stays on `classify`. A timeline row from a caller on `classify` can
then rate a line higher than the hook did; its reason says Tervin could not confirm the branch, which
is true of that caller's reading.

### 10. Claude Code's commit message (D14; FR-032, FR-033)

One function in `classify.rs`, `message_bodies(text: &str) -> Cow<str>`, finds FR-032's two shapes
and returns the line rewritten as FR-033 says, borrowing the input when neither is present.
`split_segments` calls it first. It walks the text with the quote rules `split_nested` already uses,
so it sees `<<` and `$(` only outside single quotes, and it accepts a shape only when every
condition of FR-032 holds; anything else returns the text unchanged, and the reading that follows is
today's. S1 is found as the six characters `"$(cat` after `-m `, `--message ` or `--message=` in a
segment whose program is `git` and whose subcommand is `commit`; S2 by the physical line's last word.
For S2 the function needs the segment the line ends in, which it gets by splitting that one physical
line with `split_nested` and reading its last segment, so the condition is decided by the same reader
the rest of the line gets.

### 11. The floor's input (D18; FR-034)

`assess` calls `legacy::classify(&message_bodies(text), cwd)`. The test
`the_floor_reads_the_line_as_typed_except_a_recognised_message_body` runs over `corpus()` plus T024's
lines and asserts that `message_bodies` returns its input unchanged for every line holding neither
shape, and that on the others the text outside the shape is unchanged. The legacy module is not
edited.

## Tests whose claims change

Read on 2026-11-16 from `classify.rs` and `explain.rs`. Each moves in the commit that changes it, and
its comment says why.

| Test | Line | Today | After |
|---|---|---|---|
| `a_literal_discard_or_forced_branch_deletion_asks_at_its_short_form_s_level` | `git push --mirr origin` equals `--mirror` | Critical = Critical | High (not read) ≠ Critical: moves to at-least-High |
| same | `git branch -d merged`, `git branch --delete merged`, `git checkout main` | Low | High (D5; D4: through `classify`, which reads no repository; Low through `classify_in` where `main` is a local branch with no path of that name, held by T022 and T023) |
| `a_push_that_deletes_on_the_remote_asks_as_a_force_push_does` | `git push --del origin main` equals force push | Critical | High (not read): moves to at-least-High |
| same | `git push origin "$branch"` | Low | High (FR-009) |
| `dropping_stashes_reflogs_or_unreachable_commits_forcing_a_removal_or_moving_a_branch_asks` | `git reflog expire --all`, `git gc`, `git gc --aggressive`, `git gc --no-prune`, `git prune -n`, `git prune --dry-run`, `git worktree remove ../wt`, `git worktree prune` | Low | High |
| `configuration_given_to_a_git_command_that_can_overwrite_or_discard_is_asked_about` | `git -c user.name=x reset HEAD~1`, `git -c core.abbrev=12 branch topic` | High | Low (D8) |
| `an_environment_variable_that_makes_git_run_a_program_is_asked_about` | `GIT_PAGER=cat git log`, `env GIT_PAGER=cat git log`, `export GIT_PAGER=cat; git log`, `bash -c 'GIT_PAGER=cat git log'`, `GIT_PAGER=cat command git log` | High | Low (D7) |
| `rebase_continuations_are_not_treated_as_rewrites` | `git rebase --abort`, `git rebase --skip` | Low | High (round 6 finding 8); renamed for `--continue` alone |
| `a_command_the_classifier_cannot_describe_gets_no_sentence` (`explain.rs`) | `git push origin :main`, `git branch -d old-work` | None | their finding's reason |

Every other git assertion in `classify.rs` was read and keeps its level under the tables, including
the floor list in `nothing_is_rated_lower_than_it_was_before_the_hardening`. Tests outside the crate
that assert a git line's level are found and listed by T004 before anything changes.

## Order

1. Capture the tables and the merged levels (no classifier change).
2. Write the failing tests for each requirement group, D4's and D14's included.
3. Shapes, then the environment scan, then the reader, then the wiring, each with its tests.
4. The lookup and `classify_in`/`inspect_in`; the message-shape rewrite and the floor's input; then
   the callers, each only with its observation (T027).
5. Move the tests whose claims change; regenerate nothing by hand: `changed.tsv` is produced by the
   test's own output, then read and reviewed line by line by the owner before it is committed.
6. Guided, documents, the full suite.

## Risks

- **Fatigue larger than estimated.** The reviewed list shows it before merge; D16's smaller first
  table is the fallback.
- **A shape scan that disagrees with `shell_words`.** Fails toward not read; T015 holds it over the
  corpus (no git line Low whose shapes were defaulted).
- **Speed.** `benches/classify.rs` is run before and after; the reader is one pass over the words with
  lookups in slices of at most about a hundred entries.
- **The review returns findings that need the tables reshaped.** The tables are data, so a finding
  about an entry is a one-line change and its test row.
- **The lookup's answer is stale when the line runs** (FR-031). Stated, not removed: a loss needs
  the branch removed and a path of its name created after the lookup. `SECURITY.md` says so.
- **A caller passes a directory that is not the shell's.** The lookup would then read the wrong
  repository. FR-028 limits the `_in` forms to callers whose directory was observed following a `cd`,
  and `command_inspect`'s fallback to the project root stays on `inspect`.
- **A shell reads S1 differently from zsh and bash 3.2.57.** Only those two were run (R16). The
  character rule is what made them agree; a shell neither of them predicts is the review's question
  13 and stays in "Not claimed".
- **D18 not confirmed.** Then Design 11 is dropped and D14's lines keep the floor's High; the rest
  of Design 10 still lands, and the reviewed list shows no D14 line lowered.
- **Speed in the gate's path.** `classify_in` adds, for a candidate line only, one `lstat` per
  ancestor of the directory, two small reads and at most one bounded scan of `packed-refs`; T018
  measures it against a 4 MiB `packed-refs`.
