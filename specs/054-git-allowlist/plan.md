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
(Design 10), and under D18, which the owner confirmed, the floor is given the same rewritten line
(Design 11).

**Revision 2, after review round 1** (NO-GO on thirteen findings, answered in
[review-gate.md](review-gate.md)). The owner decided D19, the promise a Low git line makes, and the
tables were re-read against it. What that changes here: the tables' Low forms (Design 3's rule list
and spec.md FR-020); reasons derived from the resolved operation and the dry run (Design 5); the
corpus frozen as a fixture (Design 7); the lookup's environment evidence, git's path-file grammar,
the physical directory, non-blocking reads and a time limit (Design 9); the message shapes'
context walk and the shell runs that test it (Design 10). D20, whether a change the index hides is
protected, has a default the plan builds and an alternative that changes one row.

**Revision 3, after review round 2** (NO-GO on six P2 findings and six P3 notes, answered in
[review-gate.md](review-gate.md) "Round 2 findings and answers"). The owner decided D21 (a stash
entry removed after it was applied is excepted from outcome 3, and `pop` stays Low) and D22 (outcome
2 protects working-tree contents, not a staged-only version), and the coordinating session confirmed
D19's three readings. What that changes here: a word's count is a property of its own beside its
quoting, and an unquoted expansion is never read (Design 1, Design 3); every zsh expansion with
flags, zsh's flag characters and bash's transformations make a line's git segments not read
(Design 2); `cherry-pick` and `revert --continue` are not read, a fetch destination outside
`refs/remotes/` and `refs/tags/` is a finding, stash's cleanup is chosen in git's order, and commit's
status formats are dry runs (Design 3); a missing environment report is `Unknown`, T027's
observations bind a CLI version and configuration, and the no-read test counts opens (Design 9).

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on rustc 1.100.0 on this machine.

**Primary Dependencies**: none new to the workspace. `shell-words` stays the word splitter; the
shapes are a second, narrower scan checked against its output. `libc` 0.2, already a dependency of
`terminal-core` and `tervin-app`, is added to `rules-engine` for the lookup's `O_NONBLOCK`,
`O_NOFOLLOW` and `statfs` (Design 9).

**Storage**: none. No schema, IPC, seal or shell-hook change. The IPC commands keep their
signatures, and `command_inspect` keeps calling `inspect` (Design 9). The Claude Code hook client's
request gains one field, the presence of four variable names (Design 9).

**Testing**: `cargo test --workspace --no-fail-fast`. The classifier's tests are tests of the thing
itself: they call `classify` and `inspect` on strings, which is what the gate does, so nothing is
mocked. The table capture runs the real `git` and returns early, naming what was absent, when git is
missing or is not 2.54.0. The lookup's tests build real temporary repositories with the real `git`
(loose and packed refs, a linked worktree, a submodule, a reftable repository) in each test's own
directory and return early, naming the absence, without git; the classifier's own D4 tests pass a
lookup answer built by hand, so they read no disk. The message-shape tests are classifier tests on
strings and, beside them, runs of the real shells (`/bin/zsh` 5.9 with and without `-i`, `/bin/bash`
3.2.57, `/bin/sh`) over every line the recogniser rewrites and every near-miss, in a temporary
directory with a do-nothing `git` on `PATH`, which return early and say so when a shell is absent
(Design 10). Revision 1 left what the shells do to research R16 alone; round 1 showed a recogniser
can agree with its own expected output and still be wrong about the shell.
`pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck` for the documents the change
touches.

**Constraints**: the honesty rule (a Low git line is a claim that Tervin read all of it); Guided's
sentence is an `Option` and `KNOWN` gains nothing; nothing rated below `c1a352a`; no allow rule wider
than at `c1a352a`; every bound and table carries its reason.

**Scale**: `git.rs` with its tables, est. 1,200 to 1,600 lines including tests; `repository.rs`,
est. 250 to 400 lines including tests; the message-shape rewrite in `classify.rs`, est. 100 to 150
lines; about 600 lines removed from `classify.rs`; four fixture files (the corpus among them); one
test file of shell runs; edits to `classify.rs`, `explain.rs`, `crates/tervin-app/src/commands.rs`
(`inspect_line`'s parameter), the Claude Code hook client and arbiter in `agent-runtime` (the
environment report, only with T027), one script, `docs/ARCHITECTURE.md`, `SECURITY.md`, and the one
interface sentence T017 places.

## Checks against CLAUDE.md

- **Protected area.** The rules engine. The review in [review-gate.md](review-gate.md) runs before
  any `[REVIEW]` task in [tasks.md](tasks.md), and its findings are answered in that file. D4 changes
  the rules engine's inputs: a verdict from `classify_in` depends on the repository's ref files and
  one `lstat` of the work tree, not only on the line, and on environment evidence its caller
  supplies. D18 changes the floor's input. The Claude Code hook client gains one report, whether
  four variable names are set in its own environment, which the hook request carries to the
  arbiter (Design 9); that is the hook path, not the IPC command surface, and it is under this
  review. review-gate.md "What D4 and D14 add to the protected surface" says what the review
  checks for each.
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
    expansion: Option<Quoting>,   // None, Quoted, Unquoted (may split and glob)
    count: Count,                 // One, Any: kept apart from quoting (round 2 finding 1)
    begins_with_expansion: bool,
    unquoted_glob_or_brace: bool,
    unquoted_redirection: bool,   // an unquoted `<` or `>` anywhere in the word
    unquoted_paren: bool,         // an unquoted `(` or `)`: zsh glob qualifiers, `=(…)` (FR-003)
}
```

`parse_segment` computes them by scanning `raw` with the quote rules `split_nested` already follows
(single quotes literal, double quotes expand, backslash escapes outside single quotes, the
`SUBSTITUTED` mark counts as a quoted or unquoted expansion by where it stands). `count` is `Any`
for a word with an unquoted expansion, and for a quoted one holding `$@`, `${@`, `$*`, `${*`, a
subscript `[@]` or `[*]` after a name with or without braces, a zsh flag group `${(`, or `$=`, `${=`,
`$^`, `${^`, `$~`, `${~`; otherwise `One`. The test is on characters, so it errs toward `Any`. If
the scan finds a different number of words than `shell_words::split`, every shape is `Unquoted`,
`Any` and `begins_with_expansion`, which over-asks and never under-reads. `child_of` slices `shapes` exactly as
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

The free-text exemption is applied by `git::read`, which knows which words are free text, by
removing the tokens that fall in those words' *literal* text before it asks whether anything
non-inert was written. `environment_written` records, for each token, whether it stood inside an
expansion (a `${…}` other than a plain read, a `$(…)`, a backtick, a `$((…))`), and a token that
did is never removed, so `-m "${GIT_CONFIG_COUNT:=1}"` counts (round 1 finding 3). When the
mapping from a token to a word is uncertain the token counts. `indirect` is also set for an
arithmetic assignment whose target holds an expansion, and `$[…]` is scanned as `$((…))` is.

`Written` gains `opaque_expansion: bool` (FR-010, round 2 finding 2), set by one scan of the whole
line outside single quotes, before any segment is dropped, for `${(` (any zsh flag group, `(e)` and
`(P)` among them), `$=`, `${=`, `$~`, `${~`, `$^`, `${^`, and `${name@`, a name followed directly by
`@` (bash's transformations; `${a[@]}` and `${@}` are not this form and are FR-005's count). It is a property of the line, like `indirect`, and either makes every git segment
on the line not read, with the reason "Tervin did not read what an expansion on this line evaluates
to." The scan is of the form and not of the flag, so a flag zsh adds later is already refused.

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
   forms; a word with an unquoted `<`/`>` that is not one of them is not read, and so is a word with
   `unquoted_paren`.
3. Git's own options against `GLOBAL` (R3), exact; `-c`/`--config-env` to the configuration check.
4. The subcommand: literal and on `SUBCOMMANDS`, else not read (FR-006).
5. The subcommand's arguments against its `Sub`: a left-to-right walk that consumes values first
   (FR-008), resolves toggles last-wins, selects a mode where the first operand names one (`stash`,
   `remote`, `config`, `worktree`, `reflog`), applies FR-009 to every word with an expansion, reading
   `expansion` and `count` as two questions (an `Unquoted` word is never read; an `Any` word only as
   pathspecs after `--`, and never in a subcommand on FR-009's list), and applies the operand rule
   (FR-014 to FR-016).
6. Environment: if `written` names anything not inert outside free-text words, or has `indirect`
   or `opaque_expansion`, not read; values of program variables go to `lifted`.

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

`Sub` also names its dry-run options (`dry_run: &'static [&'static str]`, empty where there are
none). After the walk, if the final state of those is on, every finding the walk produced keeps its
rule and level and has its reason replaced by `DRY_RUN_REASON`; for `rm` and `clean` the walk's
findings are dropped instead (FR-018). For `commit` the dry-run state is git's own derivation, not
one option: `--dry-run`, or a final status format from `--short`, `--porcelain`, `--long`, or `-z`
where no format was chosen (spec.md FR-020, research R17; round 2 P3 7), so `dry_run` is a small
function per subcommand rather than a list where git derives it. Operand rules decide forms the
option walk cannot: the null object id as a push source and `--repo`'s value (FR-014), each fetch
or pull refspec's destination resolved as `get_local_ref` resolves it (FR-014), `checkout`'s `-`
and `@{-N}` (FR-016), `stash`'s cleanup chosen in git's order (`-p` or `--staged` first, then a
pathspec operand, then `--pathspec-from-file`, then none; spec.md FR-020), `rm` without `--cached`,
`remote add --mirror`'s value.

The rules revision 2 adds or splits, each with its id, level and reason as spec.md FR-020 gives
them: `git.rm_worktree`, `git.stash_reset` (D20's default; under its alternative the entry is
`Low` and the rule is not built), `git.remote_mirror_push` and `git.remote_mirror_fetch` (replacing
`git.remote_mirror`, with clone's `--mirror` on the first), `git.remote_remove`,
`git.worktree_prune`. Revision 3 adds `git.fetch_destination` (FR-014). Not read: `rebase
--continue`, `cherry-pick --continue` and `revert --continue` (revision 3), `checkout -` and
`@{-N}`, a saving `stash` whose only pathspecs come from `--pathspec-from-file` (revision 3). Not
read as safe: `fetch`/`pull --no-show-forced-updates`, `rev-parse --parseopt` and `--sq-quote`.
`stash pop` stays Low under D21 and `drop` and `clear` keep today's finding; `add`, `restore
--staged`, `reset <path>` and `rm --cached` stay Low under D22.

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

`classify.rs` exports the floor's sentence as `pub(crate) const FLOOR_REASON`, and `git.rs` exports
`pub(crate) const DRY_RUN_REASON` ("A dry run, rated as the command it rehearses."). `explain`'s
`from_matched_rule` returns `None` when the line's reasons, or the reasons of the command it would
describe, hold either. Each new rule's reason is checked by the existing
`a_guided_explanation_is_one_sentence_or_none` once its lines are added to `CORPUS`, and by
T010's rows that a reason is true of the resolved operation (round 1 finding 11).

### 6. The tables and their capture (FR-026)

`scripts/git-option-tables.sh` runs, in a temporary repository, `git --list-cmds=builtins` and, for
each subcommand on the tables, `git <sub> --git-completion-helper-all` and `git <sub> -h`, and writes
`crates/rules-engine/tests/fixtures/git-2.54.0/<sub>.txt`. It refuses to write when `git --version`
is not 2.54.0 and says which version it found. The revision options are written by hand into
`fixtures/git-2.54.0/revision-options.txt`, each with the `revision.c` line it came from. The test
`the_tables_hold_exactly_the_options_git_2_54_0_lists` reads the fixtures with `include_str!`, so it
needs no git at test time.

### 7. Measurement (FR-024, SC-004)

- `corpus()` is extracted from `no_line_is_rated_below_the_reading_at_c1a352a`, run once on the
  tree before any change, and its 22,122 lines are written to `fixtures/054/corpus.txt` (escaped as
  the levels fixture is) and committed. From then on `corpus()` reads that fixture, so removing old
  tests from `classify.rs` and adding new ones does not change what the floor's two assertions
  range over (round 1 P3). New lines (T024's shapes, round 1's examples) are a second function,
  `added_cases()`, which the new assertions read beside it and the old two read too, never edited
  into the fixture.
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
environment before the line, FR-031's stated residual for the lookup, and D19's promise as D21 and
D22 narrowed it, with its condition on configuration (round 2 P3 11) and its exclusions, in spec.md
FR-027's wording or the owner's correction of it. The exclusions, in one sentence, where the
interface shows a git line's Low verdict, placed by T017. The doc comments in
`explain.rs` about `git push origin :main` and in `classify.rs`'s module header; `classify_in`'s doc
comment says what it reads, and `classify`'s "nothing is read from disk" stays as it is because it
stays true. ARCHITECTURE.md names `repository.rs` as the one place the crate reads the disk.

### 9. The repository lookup (D4; FR-016, FR-028 to FR-031)

```rust
// classify.rs
pub struct Execution<'a> { pub dir: &'a str, pub git_location: GitLocation }
pub enum GitLocation { Observed, Unknown }   // Observed: none of GIT_DIR, GIT_WORK_TREE,
                                             // GIT_COMMON_DIR, GIT_INDEX_FILE is set (FR-028)
pub fn classify_in(command: &str, context: &Execution) -> RiskAssessment;   // reads, then assess
pub fn inspect_in(command: &str, context: &Execution) -> LineParse;         // reads once
fn assess(segments: &[Segment], text: &str, cwd: &str, lookup: &Lookup) -> RiskAssessment;

// git.rs (pure)
pub(crate) fn checkout_question(segments: &[Segment]) -> Option<&str>;   // FR-029 1 to 5

// repository.rs (the only filesystem reads in the crate)
pub(crate) enum Lookup { NotAsked, Branch(String), NotConfirmed }
pub(crate) fn look(name: Option<&str>, dir: &str) -> Lookup;            // FR-030
```

`classify_in` is `split_segments`, then, when `git_location` is `Observed`,
`look(checkout_question(&segments), dir)`, then `assess` with that answer and `dir` as `cwd`.
`Unknown` gives `NotAsked` without looking. `look(None, _)` returns `NotAsked` and touches nothing,
so a line with no candidate costs nothing it did not cost before. `git::read` rates the candidate
Low only for `Branch(name)` with the same name, and not read with FR-031's reason for anything else.

`look` runs its reads on a thread it spawns and waits with `recv_timeout(LOOKUP_DEADLINE)`, 100 ms
(FR-030 gives the reason); a timeout answers `NotConfirmed` and the thread is dropped, not joined.
Inside, in FR-030's order: `canonicalize(dir)`; `statfs` and `MNT_LOCAL`; the walk, testing `.git`
then the directory itself at each level; the path-file grammar for `.git` files and `commondir`
(strip trailing `\r`/`\n`, refuse any left, refuse NUL, refuse empty); the loose ref, refusing a
link and an all-`0` id; `packed-refs`; the `lstat` of `<dir>/<name>`. Every file is opened with
`OpenOptions::new().read(true).custom_flags(O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC)` and checked with
`file.metadata()?.is_file()` before a byte is read, then read through `Read::take`, as
`read_inside_after` in `crates/tervin-app/src/commands.rs` does for the same reason.

`repository.rs` uses `std::fs::symlink_metadata`, `std::fs::canonicalize`, `OpenOptions` with
`read(true)` alone, `libc::statfs`, and nothing else that touches the disk; no `std::process`. The
test `the_lookup_starts_no_process_and_writes_nothing` reads the module's own source and fails on
`std::process`, `Command`, `.write(`, `.append(`, `.create(`, `.truncate(`, `File::create`,
`fs::write`, `create_dir`, `remove_`, `rename`, `set_permissions` or `hard_link`, in the manner of
`no_route_here_writes_or_runs_anything`; revision 1 forbade `OpenOptions` outright, which the
non-blocking open needs, so the test forbids its write flags instead. Each bound (4 KiB, 256 bytes,
4 MiB, 65,536 lines, 100 ms) is a named constant with its reason, as FR-030 gives it.

Every call that touches the disk goes through four private helpers, `physical` (`canonicalize`),
`is_local` (`statfs`), `lstat_here` (`symlink_metadata`) and `open_regular` (the open, the `fstat`
and the bounded read), and each increments one `#[cfg(test)]` atomic counter of disk calls. The
source test above also fails on a disk call written outside those four, so the counter sees every
one. That is what lets T022 observe that `git_location: Unknown` reads nothing: the count is zero
after `classify_in`, which a timeout could not show, since a non-blocking open of a FIFO returns
at once (round 2 P3 10).

Callers (FR-028). Each needs a directory and environment evidence, each observed:

- `command_inspect` calls `inspect` in every case in 054. The pane's directory is reported (OSC 7),
  but nothing records the pane's environment, and recording it is a change to the shell-integration
  hooks that 054 does not make. `inspect_line` takes an `Option<&Execution>` so that a later,
  separately reviewed change can pass one, and its existing tests keep calling the pure form.
- The Claude Code hook. The hook client reports, alongside the payload it forwards, whether each of
  the four names is set in its own environment (present or absent, never a value); the arbiter
  passes `Observed` only when the report is present, parses, and says all four are absent. A
  request with no report, or one that does not parse, is `Unknown` (round 2 P3 9), and a test holds
  that. The hook's decision moves to `classify_in` with the payload's `cwd` and that report only
  after T027 has seen, against the real CLI, the `cwd` follow a `cd` made in an earlier call, a
  variable in the Claude Code process's environment reach both the Bash tool's shell and the hook
  client, a variable exported in one Bash call absent from the next, and what the shell's startup
  processing does to the four names (spec.md FR-028). Each observation is recorded with the CLI
  version, the shell it selected and the configuration it ran under, and the hook passes `Observed`
  only where it can establish that it is running under that record; anywhere else it passes
  `Unknown`. Until all of it has been seen the hook stays on `classify`, and if the hook cannot
  establish the match at run time it stays there for good, which is plan Risks' "T027 does not
  pass".
- Every other caller in `agent-runtime` and `tervin-app` stays on `classify`. A timeline row from a
  caller on `classify` can then rate a line higher than the hook did; its reason says Tervin could
  not confirm the branch, which is true of that caller's reading.

### 10. Claude Code's commit message (D14; FR-032, FR-033)

One function in `classify.rs`, `message_bodies(text: &str) -> Cow<str>`, finds FR-032's two shapes
and returns the line rewritten as FR-033 says, borrowing the input when neither is present.
`split_segments` calls it first. It walks the text with the quote rules `split_nested` already uses,
so it sees `<<` and `$(` only outside single quotes, and it accepts a shape only when every
condition of FR-032 holds; anything else returns the text unchanged, and the reading that follows is
today's. Before looking for either shape it runs FR-032's context walk from the start of the text:
one pass that returns the unchanged text at the first unquoted `#`, `<<` that is not the shape's
own, backslash-newline, `$'`, backtick, `$((` or `((`, or at an introducer that stands inside an
open quote or substitution. The walk is a separate function, `certain_context(text, shape_start)`,
so its refusals are tested on their own (T024). S1 is found as the six characters `"$(cat` after `-m `, `--message ` or `--message=` in a
segment whose program is `git` and whose subcommand is `commit`; S2 by the physical line's last word.
For S2 the function needs the segment the line ends in, which it gets by splitting that one physical
line with `split_nested` and reading its last segment, so the condition is decided by the same reader
the rest of the line gets.

The shell runs (FR-033, SC-008) are one test, `no_shell_runs_a_command_the_message_rewrite_drops`,
in `crates/rules-engine/tests/message_shapes_in_real_shells.rs`. For each case it writes the line to
a temporary directory whose `bin/git` reads its input and exits 0, runs it under `/bin/zsh -f -c`,
`/bin/zsh -f -i -c`, `/bin/bash -c` and `/bin/sh -c` with `PATH` set to that `bin` and
`/usr/bin:/bin`, and asserts that no marker exists for a command `message_bodies` removed. The
dropped commands are all `touch <marker>`, so the test never runs anything that writes outside its
directory. The cases are T024's, and the comment and earlier-here-document cases of research R16
are among them with `rm` replaced by `touch`.

### 11. The floor's input (D18; FR-034)

D18 was confirmed by the owner on 2026-11-16. `assess` calls
`legacy::classify(&message_bodies(text), cwd)`. The test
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
| same | `git branch -d merged`, `git branch --delete merged`, `git checkout main` | Low | High (D5; D4: through `classify`, which reads no repository; Low through `classify_in` with `Observed` environment evidence where `main` is a local branch with no path of that name, held by T022 and T023) |
| `a_push_that_deletes_on_the_remote_asks_as_a_force_push_does` | `git push --del origin main` equals force push | Critical | High (not read): moves to at-least-High |
| same | `git push origin "$branch"` | Low | High (FR-009) |
| `dropping_stashes_reflogs_or_unreachable_commits_forcing_a_removal_or_moving_a_branch_asks` | `git reflog expire --all`, `git gc`, `git gc --aggressive`, `git gc --no-prune`, `git prune -n`, `git prune --dry-run`, `git worktree remove ../wt`, `git worktree prune` | Low | High |
| `configuration_given_to_a_git_command_that_can_overwrite_or_discard_is_asked_about` | `git -c user.name=x reset HEAD~1`, `git -c core.abbrev=12 branch topic` | High | Low (D8) |
| `an_environment_variable_that_makes_git_run_a_program_is_asked_about` | `GIT_PAGER=cat git log`, `env GIT_PAGER=cat git log`, `export GIT_PAGER=cat; git log`, `bash -c 'GIT_PAGER=cat git log'`, `GIT_PAGER=cat command git log` | High | Low (D7) |
| `rebase_continuations_are_not_treated_as_rewrites` | `git rebase --abort`, `git rebase --skip`, `git rebase --continue` | Low | High: the first two by round 6 finding 8, `--continue` by round 1 finding 8 (not read); the test's claim no longer holds for any of its lines, so it is replaced by `continuing_a_rebase_asks_because_its_to_do_list_was_not_read` and `continuing_a_cherry_pick_or_revert_asks_because_its_saved_options_were_not_read` (revision 2 named the second `a_cherry_pick_or_revert_continues_without_asking`, whose claim round 2 finding 3 overturned) |
| any test asserting `git checkout -`, `git checkout @{-N}`, `git stash`, `git stash push`, `git rm <path>` Low (T004 lists them) | those lines | Low | High (round 1 findings 5, 6 under D20's default, 7) |
| any test asserting Low for a git line with an unquoted expansion, `git cherry-pick --continue`, `git revert --continue`, or a fetch refspec whose destination is outside `refs/remotes/` and `refs/tags/` (T004 lists them) | those lines | Low | High (FR-009, round 2 findings 3 and 4) |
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
- **The lookup's answer is stale when the line runs** (FR-031). Stated, not removed: the lookup is
  not atomic, and a change from its first read until git runs, including one during the lookup, can
  make it wrong; a loss of a tracked file's change needs the name to stop resolving and a changed
  tracked path of that name to exist when git runs. `SECURITY.md` says so.
- **A caller passes a directory, or an environment, that is not the shell's.** The lookup would
  then read the wrong repository, or the right directory of a repository git does not use (round 1
  finding 9). FR-028 limits the `_in` forms to callers whose directory and environment evidence were
  each observed, and in 054 that is at most the hook, after T027.
- **A shell reads S1 differently from zsh and bash 3.2.57.** Only those two were run (R16), each
  also with and without interactive comments for zsh. The character rule and the context walk are
  what made them agree; a shell neither predicts stays in "Not claimed".
- **A shell form nobody has named.** Revision 2 named zsh's `(P)` and round 2 found `(e)`.
  Revision 3 refuses by form instead (any flag group, any flag character, any bash transformation,
  any unquoted `(`), which is the allowlist's own argument applied to the shell, but the forms are
  still the ones zsh 5.9 and bash 3.2.57 were run with (R18). bash 4 and 5 were not run, and fish
  and PowerShell are not read as shells at all; a form only they have would be found by a review
  rather than by this plan.
- **D20 declined.** Then `git.stash_reset` is not built, the plain stash forms are Low, and
  `SECURITY.md` names a change hidden by `--assume-unchanged` beside ignored files; one table entry,
  its rows in T008 and T006, and one sentence change.
- **T027 does not pass.** Then no caller has D4's evidence, `git checkout <name>` asks everywhere,
  and the lookup is built and tested but reached by no caller. That is the honest result and the
  fatigue table says so; the alternative is evidence that has not been observed.
- **The lookup's thread outlives its deadline.** A blocked read keeps one thread until the
  filesystem answers. A caller rating many lines on a hung filesystem could accumulate them; T018
  records whether that is reachable in the gate's path.
- **Speed in the gate's path.** `classify_in` adds, for a candidate line only, one `lstat` per
  ancestor of the directory, two small reads and at most one bounded scan of `packed-refs`; T018
  measures it against a 4 MiB `packed-refs`.
