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

Three smaller changes make that reading possible: one scan of the line's source text decides whether
every word on it is plain and whether everything beside git is allowed there (Design 1, Design 2;
revision 3's per-word `Segment::shapes` are gone), an assignment-only segment is no longer dropped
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

**Revision 4, after review round 3** (NO-GO on six P2 findings and four P3 notes, answered in
[review-gate.md](review-gate.md) "Round 3 findings and answers"). Three rounds each found a shell
form or a git option the revision before had read wrong, so this revision removes Low forms rather
than reading more of them. The coordinating session decided D24 (plain literal words only), D25
(everyday options only), D26 (every `git config` write asks) and D27 (every saving `git stash`
asks); the owner decided D23 (commits held only by git's transient operation state are not
protected by outcome 3). What that changes here: Design 1 is one character scan of the line instead
of per-word shapes and counts; Design 2 is a short list of what may stand beside git instead of an
enumeration of expansions; Design 3's tables shrink, `git.stash_reset` and `git.fetch_destination`
are not built, and the saving stash forms and fetch destinations are not read; Design 9's disk-call
counter is per call rather than shared (round 3 P3 8). Reaching every word and segment on the line,
not only the git command's, is revision 4's reading of D24, which the coordinating session confirmed
after revision 5.

**Revision 6, after revision 5's questions.** The coordinating session decided D35 (a push refspec
is Low only as `HEAD` alone) and D36 (a command that sets shell state asks on every line), and
confirmed revision 5's readings of D29 and D31 and FR-009's reach. What that changes here: `PUSH`'s
operand rule loses the name form (Design 3); `expand` gains a second check beside D12's, on every
line, with one kept form of `set` (Design 2); Risks say what each costs.

**Revision 7, after revision 6's questions.** The coordinating session confirmed revision 6's
additions to D36 and round 3's (c), accepted `set -euo pipefail` into FR-035's kept form, and
decided D37 (spec.md FR-036): D34's reason is claimed by where a line runs rather than for a list of
variables, and the fresh-shell half only for a runtime T031 has observed. What that changes here:
`set_keeps_only_control_flow` reads one more cluster (Design 2); D37 adds no code, only T031's
observations and FR-027's wording; Risks say what it leaves to the owner.

**Revision 8, after review round 5** (NO-GO on three P2 findings, answered in
[review-gate.md](review-gate.md) "Round 5 findings and answers"). The coordinating session decided
D38: no push is Low (spec.md FR-014). What that changes here: `PUSH` has no Low entry and no Low
operand shape, and its operand rule reads refspecs only for the deletion and force findings
(Design 3); the tests that assert a push Low move (below); Risks say what it costs. It also decided
D39: the pane claim is narrowed to lines Tervin rates (spec.md FR-036), and an agent's line that
names a route into a pane outside the gate asks (FR-037), which is a third check in `expand` beside
D12's and D36's (Design 2).

**Revision 9, after review round 6** (NO-GO on three P2 findings, answered in
[review-gate.md](review-gate.md) "Round 6 findings and answers"). The coordinating session decided
D40: FR-037 is a rule over the line's text, not a parser of each program's options, because round 6
found two ncat lines the option reading left Low (`ncat --unix`, a prefix of `--unixsock` that
ncat's option parser accepts, and `ncat --sh-exec 'tmux send-keys …'`). What that changes here: revision 8's per-segment
`sends_into_a_session` is not built; one function reads the line's text for seven names, `tervin`
then `ctl`, the daemon socket's name and the run directory (Design 2); the tests move with it
(below). T007's D34 row moves to a Low git command that is not a push (round 6 finding 3).

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on rustc 1.100.0 on this machine.

**Primary Dependencies**: none new to the workspace. `shell-words` stays the word splitter; the
plain-line scan (Design 1) is a second, narrower pass over the same text, checked against the shells
rather than against the splitter. `libc` 0.2, already a dependency of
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

### 1. Plain words (FR-005, D24)

Revision 3's `WordShape` (quoting, count, glob, redirection and parenthesis flags per word, sliced
through `child_of`) is not built. In its place one function in `git.rs`:

```rust
pub(crate) fn plain_line(text: &str) -> Result<(), usize>;   // Err(byte offset of the first refusal)
```

It walks the line's source text once, after `message_bodies` (Design 10) has rewritten a recognised
S1 or S2 shape, with three states: unquoted, inside single quotes, inside double quotes. Unquoted,
every character must be an ASCII letter or digit, one of `-_./:@%+,`, a blank or newline, part of
an operator (`;`, `&&`, `||`, `|`, `&`, and FR-003's redirection operators with their descriptor
digits), or an `=` in one of FR-005's three places (D29). For the `=`, the walk keeps, per word,
whether everything since the word began is unquoted and still matches one of three prefixes: `-`
then option-name characters (letters, digits, `-`); a shell identifier, in a word that stands where
the shell reads an assignment (before a command, alone, or as `export`'s operand); or a
configuration key (a letter, then letters, digits, `.` and `-`) in the word after `-c` or the rest
of `-c` itself, in a segment whose program is `git`. An `=` is accepted only while that holds and
ends it, so a second `=`, an `=` after any quote, and an `=` at the start of a word all refuse. Inside
single quotes anything but `'` is allowed, and a closing `'` directly followed by an opening `'` is
refused (zsh's `rcquotes`). Inside double quotes `$`, `` ` ``, `\` and `!` are refused. Any other
character, or a quote left open at the end, is a refusal. The S1 mark is the one sequence it accepts
outside that list, and only where `message_bodies` put it, as the value of `-m` or `--message` of
the segment it was recognised in; it carries a private sentinel `message_bodies` alone writes, so a
line cannot spell it.

Because the rule is a property of the line, nothing is carried through wrappers: `expand_one` asks
`plain_line` once for the line and once more for each text it reads as shell (`bash -c`, `sh -c`,
`zsh -c`, `env -S`), and `git::read` takes the answer as an argument. `shell_words::split` still
gives the words their text after quote removal, which is what the tables compare against; for a
plain line the two cannot disagree on the number of words, because no character that splits or
expands is left in it. The test `a_plain_line_splits_into_the_words_the_shells_give` holds that
over the corpus's plain lines against `printf` under the shells (T007).

A child made by `xargs`, or by `find` with `{}` or `+`, is marked `continues_from_input: bool`
(FR-017), set in the two arms of `expand_one` that build such a child.

### 2. What else may stand on the line (FR-009, FR-010, FR-011, D12)

`parse_segment` keeps an assignment-only segment rather than dropping it before anything looks at it
(round 6 finding 2). Then one function decides the rest of the line:

```rust
pub(crate) fn line_beside_git(segments: &[Segment]) -> Result<(), &'static str>;  // Err(reason)
```

For every segment that is not a git command it requires one of FR-009's three forms: a program that
is in neither `SHELL_WORDS` (the union of zsh 5.9's and bash 3.2.57's builtins and reserved words,
read from the fixture T003 captures) nor a wrapper `expand` looks through, with no assignment before
it except an inert one; `cd` with at most one operand, `echo`, `pwd`, `true` or `false`, with no
assignment (`printf` left the list after round 4, D28); or an assignment, or `export` of one, on FR-011's inert table. A
wrapper is judged by the program `expand` finds behind it. Anything else is
`Err("Tervin did not read what another command on this line changes in the shell that runs git.")`,
and `git::read` turns it into a not-read verdict for every git segment on the line. A function
definition, a subshell or a group cannot reach this function on a plain line, because `(`, `)`,
`{` and `}` are refused first; the function refuses a reserved word anyway, so the order of the two
checks does not matter.

`names_written`, `computed_here` and revision 3's `environment_written` with its token scan,
`indirect` and `opaque_expansion` are not built: an expansion cannot reach this function, and an
assignment builtin is refused by name. What remains of the environment is the inert table, read
for prefix assignments on the git command (FR-011), and the set of names git reads (FR-010), which
`checkout_question` (FR-029's fifth condition) and D12 use.

D12 is one check in `expand`: if a line that runs no git assigns a GIT_* program variable with a
value that is not inert, push one `unread`.

D36 (spec.md FR-035) is a second check in the same place, on every line whether or not it runs git:

```rust
pub(crate) fn sets_shell_state(seg: &Segment) -> bool;   // FR-035's three lists
fn set_keeps_only_control_flow(args: &[String]) -> bool; // FR-035's one kept form of `set`
```

A segment for which `sets_shell_state` holds pushes one `unread` with "Tervin did not read what this
command changes in the shell that runs later commands.". It holds for a program in `STATE_BUILTINS`
under that entry's condition (every form, any option, or any argument, as FR-035 lists them), for
`set` when `set_keeps_only_control_flow` is false, for an assignment to zsh's `commands`, and,
after round 5 (its P3 4), for `read` given an operand that holds `[` and for `readonly` in every
form (FR-035's third list and its second), and, as the coordinating session assigned before round
6, for `printf` or `print` given `-v` and an operand that holds `[`, for `getopts` given an operand
that holds `[`, and for an assignment whose name holds `[` (`BASH_CMDS[git]=/tmp/x`, and zsh's
`commands[git]=` with it).
`set_keeps_only_control_flow` compares each argument with FR-035's exact strings, or checks it is a
`-` cluster of `e` and `u`, a `+` cluster of `e`, `u` and `x`, or a `-` cluster of `e` and `u`
ending in `o` whose next argument is `errexit`, `nounset` or `pipefail`, which it then consumes (the
relief accepted after revision 6); it reads no `-o` name beyond equality, so `-o ERR_EXIT`,
`-euo ERR_EXIT`, `-euxo pipefail` and a `-euo` with no next argument are false. `STATE_BUILTINS` is written by hand, each
entry with a one-line reason as the git tables have, because it is the part of the captured
builtins that sets state; `every_state_builtin_is_a_builtin_of_zsh_or_bash` holds it against
`SHELL_WORDS` so a misspelt entry fails. On a line that runs git, `line_beside_git` refuses these
already; the check runs there too, so the builtin's own segment carries its reason. Its entries
from revision 6's reading of D36, which the coordinating session confirmed after revision 6, are
built with the rest.

D39 and D40 (spec.md FR-037) are a third check, made once per line over its text rather than per
segment:

```rust
pub(crate) fn names_a_route(text: &str, segments: &[Segment]) -> bool;   // FR-037, D40
const ROUTE_NAMES: [&str; 7];   // tmux, screen, socat, osascript, nc, ncat, netcat
const CTL_READS: [&str; 7];     // list-panes … disclosure, from cli.rs
const DAEMON_SOCKET: &str = "daemon.sock";   // daemon.rs SOCKET_NAME
```

`expand` takes the line's text beside its segments (each of its callers, `assess`, `expand_line`
and `inspect`'s pipeline reasons, holds it, so policy's covering check sees the same answer) and
calls `names_a_route` once, after the segments are expanded; when it holds, one `unread` with "This line names a way into a terminal
session, and Tervin did not read whether it uses it.". It reads the text twice, as typed and with
every `'`, `"` and `\` removed, each lowercased in ASCII, and in each looks for:

- a `ROUTE_NAMES` entry whose neighbours do not continue a word (ASCII letters, digits, `_`, `-`,
  `.`, and `/` after the name), or that ends a word beginning with `-` and one or more letters or
  `-` (an attached option value, `-Stmux`);
- the whole word `ctl` after a whole word `tervin`. Each expanded segment whose program is `tervin`,
  whose first operand is `ctl` and whose verb is in `CTL_READS` accounts for one such occurrence, and
  the check holds when the text has more occurrences than such segments, so a second
  `tervin … ctl` on the line, or one in a text `expand` does not read (`watch '…'`), still asks;
- a word holding `DAEMON_SOCKET`, the consecutive components `tervin` and `run`, or a component
  `tervin-` and sixteen hexadecimal digits (`paths::runtime_dir` and `paths::socket_dir_for`'s
  fallback).

It reads no program's options and follows no wrapper: what a wrapper, a `-c` text, `find -exec`,
`xargs` or `watch` holds is in the text already. The text is the line as typed, before
`message_bodies` (Design 10) rewrites a recognised commit message, so a message body that names a
route asks; relief for those bodies is reading (k) in review-gate.md, not built. Each constant
carries a one-line reason naming its route. Revision 8's per-segment `sends_into_a_session` is not
built. Inline code (`python3 -c`, `node -e`, `perl -e`) is untouched: it is `execution.unread` today,
and T032 holds that it stays so. The check names words, as D12's names variables; it reads nothing a
program does, and a line with no named word on it is outside FR-037's claim (reading (i)).

### 3. The reader (`git.rs`)

```rust
pub(crate) struct Reading {
    pub(crate) not_read: Vec<String>,     // reasons; each becomes `execution.unread`, High
    pub(crate) findings: Vec<Finding>,    // recognised forms, at their own levels
    pub(crate) lifted: Vec<String>,       // command lines from configuration or environment values
    pub(crate) consumed_by: Vec<Entry>,   // for FR-023: which table entry read each word
}
pub(crate) fn read(seg: &Segment, line: &LineVerdict, lookup: &Lookup) -> Reading;
pub(crate) struct LineVerdict { plain: Result<(), usize>, beside: Result<(), &'static str> }  // Design 1, 2
```

`lookup` is D4's answer (Design 9); it is read only by the `checkout` operand rule, and only when
`checkout_question` named this segment.

Steps, each one a function with its own tests:

1. `unparsed` or `continues_from_input`: not read.
2. The line: `line.plain` or `line.beside` an error, not read with that rule's reason (FR-005,
   FR-009). The walk below still runs, so a destructive form on a line that is not plain keeps its
   finding and its level (`git push "$r" --force` is Critical, not only unread).
3. Remove redirections (FR-003) with a table of the operator forms; a `<` or `>` left inside a word
   is not read.
4. Git's own options against `GLOBAL` (FR-004, D25), exact; `-c` to the configuration check.
5. The subcommand: on `SUBCOMMANDS`, else not read (FR-006).
6. The subcommand's arguments against its `Sub`: a left-to-right walk that consumes values first
   (FR-008), resolves toggles last-wins, selects a mode where the first operand names one (`stash`,
   `remote`, `config`, `worktree`, `reflog`), and applies the operand rule (FR-014 to FR-016). Every
   word is plain by step 2, so the walk reads text and never asks how many words one stands for.
7. Prefix assignments on the git command: on FR-011's inert table, or not read; values of program
   variables go to `lifted`.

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
none), whether or not they are Low entries (D25 keeps most of them off the Low class). After the
walk, if the final state of those is on, every finding the walk produced keeps its rule and level
and has its reason replaced by `DRY_RUN_REASON`; for `clean` alone the walk's findings are dropped
instead (FR-018). For `commit` the dry-run state is git's own derivation, not
one option: `--dry-run`, or a final status format from `--short`, `--porcelain`, `--long`, or `-z`
where no format was chosen (spec.md FR-020, research R17; round 2 P3 7), so `dry_run` is a small
function per subcommand rather than a list where git derives it. Operand rules decide forms the
option walk cannot: the null object id as a push source (FR-014), a fetch or pull refspec with a
destination (FR-014: not read), every push (FR-014, D38: not read, "Tervin did not read the refs
this push changes on a remote it cannot read.", its refspecs still read for the deletion and force
findings, which rate it Critical), the word `tag` among fetch's or pull's operands (FR-014), `checkout`'s `-` and
`@{-N}` (FR-016), `rm` without `--cached`,
`remote add --mirror`'s value, a `config` operand count that makes a write (D26).

The rules revision 2 adds or splits, each with its id, level and reason as spec.md FR-020 gives
them: `git.rm_worktree`, `git.remote_mirror_push` and `git.remote_mirror_fetch` (replacing
`git.remote_mirror`, with clone's `--mirror` on the first), `git.remote_remove`,
`git.worktree_prune`. Revision 4 builds neither `git.stash_reset` (revision 2, for D20) nor
`git.fetch_destination` (revision 3): every saving stash is not read (D27) and every fetch
destination is not read (FR-014), each with its own not-read reason. `git.config_write` keeps its id
and takes the reason spec.md FR-020 gives it, and matches every write (D26). Not read: `rebase
--continue`, `cherry-pick --continue` and `revert --continue`, `checkout -` and `@{-N}`, every form
of `stash` that saves, a fetch or pull refspec with a destination. Not read as safe: every option
off a Low table that has no finding (D25), `rev-parse --parseopt` and `--sq-quote` among them.
`stash pop` stays Low under D21 and `drop` and `clear` keep today's finding; `add`, `restore
--staged`, `reset <path>` and `rm --cached` stay Low under D22; `commit`, `reset`, `fetch` and
`merge --continue` stay Low under D23.

Values the walk reads by name (D30, D31): `--pretty`/`--format` against `PRETTY_NAMES`
(`oneline`, `short`, `medium`, `full`, `fuller`, `raw`), `--date` against `DATE_NAMES` (`iso`,
`relative`, `short`), `--sort` against `SORT_KEYS` (`refname`, `objectname`, `authordate`,
`committerdate`, `creatordate`, `taggerdate`, `version:refname`, `v:refname`, each with an optional
leading `-`), and `-c`'s key against `INERT_KEYS`; any other value of those options is
`NotReadAsSafe`, whatever it holds. `Value` gains `Named(&'static [&'static str])` for them, so
the table and not the walk holds each list.

### 4. Wiring

- `expand`: `plain_line` and `line_beside_git` once per line and once per text it reads as shell,
  into a `LineVerdict` it passes down (Design 1, 2).
- `expand_one`, `"git"` arm: `let r = git::read(&seg, &verdict, lookup)`; each `not_read`
  is `unread(out, reason)`; each `lifted` line is split and expanded at `depth + 1`, as configuration
  values are today. The arm keeps nothing else. `expand` gains the `&Lookup` parameter and passes it
  down; `expand_line` (policy's covering check) passes `Lookup::NotAsked`.
- `classify_segment`, git block: `out.extend(git::read(seg, &LineVerdict::PLAIN, &Lookup::NotAsked).findings)`.
  Findings never depend on the line around the segment or the repository, so neither is needed
  here, and the reading is a pure function of the segment.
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

The same script writes `fixtures/shells/zsh-5.9.txt` (`zsh -f -c 'print -l ${(k)builtins}
${(k)reswords}'`) and `fixtures/shells/bash-3.2.57.txt` (`bash -c 'enable -a; compgen -k'`), each
refusing a shell of another version, and `SHELL_WORDS` (Design 2) is their union, read with
`include_str!`. It also writes `fixtures/git-2.54.0/provenance.txt`: the tag's commit
(`git rev-parse v2.54.0^{commit}` in a clone of git at the tag) and, for every git source file a
citation in spec.md or research.md names, `git rev-parse v2.54.0:<path>`, so a reader of another
copy can check that it holds the same text (round 3 P3 7).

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
and the bounded read), and each increments a counter of disk calls. The source test above also fails
on a disk call written outside those four, so the counter sees every one. That is what lets T022
observe that `git_location: Unknown` reads nothing: the count is zero after `classify_in`, which a
timeout could not show, since a non-blocking open of a FIFO returns at once (round 2 P3 10).

The counter belongs to one call, not to the process (round 3 P3 8: a shared atomic is incremented by
other tests' lookups running at the same time, and by a detached worker after the test that started
it has reset it). Under `#[cfg(test)]`, `look` creates an `Arc<AtomicUsize>` for the call, moves a
clone into its worker, and returns it beside the answer through a test-only entry point,
`look_counted`; the helpers take the counter as a parameter rather than reading a static. A test that
asserts a count waits for its own worker to finish (`look_counted` joins it in tests, which a test
of the deadline does not use), so a late increment is counted before the assertion and cannot reach
another test. `classify_in` has the same test-only twin, `classify_in_counted`, which returns the
count of the one lookup it made, or zero when it made none.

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
| same | `git push origin "$branch"` | Low | High (FR-005) |
| `dropping_stashes_reflogs_or_unreachable_commits_forcing_a_removal_or_moving_a_branch_asks` | `git reflog expire --all`, `git gc`, `git gc --aggressive`, `git gc --no-prune`, `git prune -n`, `git prune --dry-run`, `git worktree remove ../wt`, `git worktree prune` | Low | High |
| `configuration_given_to_a_git_command_that_can_overwrite_or_discard_is_asked_about` | `git -c core.abbrev=12 branch topic` | High | Low (D8). Its other line, `git -c user.name=x reset HEAD~1`, stays High under revision 4 because `~` is not plain (FR-005); revision 3 had it Low |
| `an_environment_variable_that_makes_git_run_a_program_is_asked_about` | `GIT_PAGER=cat git log`, `export GIT_PAGER=cat; git log`, `bash -c 'GIT_PAGER=cat git log'`, `GIT_PAGER=cat command git log` | High | Low (D7) |
| same | `env GIT_PAGER=cat git log` | High | High (FR-005, D29: `env`'s `NAME=value` is an argument to a program, not an assignment the shell reads, so its `=` is in none of FR-005's three places; round 7 P3 1) |
| `rebase_continuations_are_not_treated_as_rewrites` | `git rebase --abort`, `git rebase --skip`, `git rebase --continue` | Low | High: the first two by round 6 finding 8, `--continue` by round 1 finding 8 (not read); the test's claim no longer holds for any of its lines, so it is replaced by `continuing_a_rebase_asks_because_its_to_do_list_was_not_read` and `continuing_a_cherry_pick_or_revert_asks_because_its_saved_options_were_not_read` (revision 2 named the second `a_cherry_pick_or_revert_continues_without_asking`, whose claim round 2 finding 3 overturned) |
| any test asserting `git checkout -`, `git checkout @{-N}`, any saving `git stash`, `git rm <path>` Low (T004 lists them) | those lines | Low | High (round 1 findings 5 and 7; D27) |
| any test asserting Low for a git line holding a word that is not plain (FR-005), a builtin beside git (FR-009), `git cherry-pick --continue`, `git revert --continue`, a fetch refspec with a destination, a `git config` write, or an option off a D25 table (T004 lists them) | those lines | Low | High (FR-005, FR-009, round 2 findings 3 and 4, D25, D26) |
| any test asserting Low for a line with no git that runs a command FR-035 names (none in `crates/rules-engine/src` on 2026-11-16, searched; T004 lists any elsewhere) | those lines | Low | High (D36) |
| `a_command_the_classifier_cannot_describe_gets_no_sentence` (`explain.rs`) | `git push origin :main`, `git branch -d old-work` | None | their finding's reason |
| any test asserting Low for a line whose text FR-037 matches, a line that only mentions a name included (none in `crates/rules-engine/src` on 2026-11-16, searched case-insensitively for the seven names as whole words, `tervin ctl`, `daemon.sock` and `tervin/run`: the only hit is `osascript` in the `INTERPRETERS` table, which is code; T004 lists any elsewhere) | those lines | Low | High (D39, D40) |
| same, and the test beside it that lists the same lines | `git push` | None | D38's not-read reason |
| `git_s_own_options_do_not_hide_the_subcommand_or_a_force` | `git push -u origin main` | Low | High (D38) |
| `configuration_given_to_a_git_command_that_can_overwrite_or_discard_is_asked_about`, `a_literal_discard_or_forced_branch_deletion_asks_at_its_short_form_s_level` | `git push origin main` | Low | High (D38) |
| `a_push_that_deletes_on_the_remote_asks_as_a_force_push_does` | `git push origin main`, `main:main`, `src:dst`, `HEAD:refs/heads/topic`, `:`, `--no-prune origin`, `-o ci.skip origin main`, `--dry-run origin main` | Low | High (D38; earlier D25, D33 and D35 for all but the first). The test's claim, that these neither force nor delete, still holds, so it keeps them as not Critical and moves their level |

Every other git assertion in `classify.rs` was read and keeps its level under the tables, including
the floor list in `nothing_is_rated_lower_than_it_was_before_the_hardening`. Tests outside the crate
that assert a git line's level are found and listed by T004 before anything changes.

## Order

1. Capture the tables and the merged levels (no classifier change).
2. Write the failing tests for each requirement group, D4's and D14's included.
3. The plain-line scan and the rule for what stands beside git, then the reader, then the wiring,
   each with its tests.
4. The lookup and `classify_in`/`inspect_in`; the message-shape rewrite and the floor's input; then
   the callers, each only with its observation (T027).
5. Move the tests whose claims change; regenerate nothing by hand: `changed.tsv` is produced by the
   test's own output, then read and reviewed line by line by the owner before it is committed.
6. Guided, documents, the full suite.

## Risks

- **Fatigue larger than estimated.** The reviewed list shows it before merge; D16's smaller first
  table is the fallback.
- **A plain line that `shell_words` splits differently from the shells.** For the characters FR-005
  allows the two cannot differ (no character that splits, expands or escapes is left), and
  `a_plain_line_splits_into_the_words_the_shells_give` holds it against the shells over the corpus's
  plain lines (T007). A disagreement fails that test rather than lowering a line.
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
- **A shell form nobody has named.** Revision 2 named zsh's `(P)` and round 2 found `(e)`;
  revision 3 refused by form and round 3 found `$[n]` and `""*`. Revision 4 names no form: it lists
  the characters a Low line may hold (FR-005) and the segments that may stand beside git (FR-009),
  and refuses everything else, so a form nobody named is refused because nobody listed it. What it
  still rests on is that the listed characters mean nothing to a shell, observed for zsh 5.9,
  bash 3.2.57 and `/bin/sh` under the options R19 set; bash 4 and 5 were not run, and fish and
  PowerShell are not read as shells at all. Round 4 found that "the character before an `=`" was
  itself a form: a quoted piece there left `=` at the word's start after quote removal. Revision 5
  names the three places an `=` may stand instead (D29), and takes `printf` off the builtins beside
  git (D28), for the same reason.
- **D34's reason on a line with no git.** D36 (FR-035) makes the option and attribute builtins ask
  on every line, so the reason reaches both kinds of line (Design 2). What stays outside it is a
  variable's value (`n`, `PS4`, `BASH_ENV`), which the reason never named. Revision 6's additions to
  D36's list were confirmed after revision 6, each only making a line ask.
- **D37 is claimed only where it was observed.** FR-036 claims D34's reason across lines only for a
  runtime that starts each command in a fresh shell, and T031 has observed that for none yet, so
  until it does FR-027's wording names Claude Code's Bash tool, Codex, ACP `terminal/create` and
  Muse as not yet checked. A runtime that keeps a shell between commands fails its T031 test, stays
  named so, and is a question for its own adapter rather than a change to the tables. Two routes
  outside D37 are the owner's and are not worked around here: `tervin ctl send-text --submit`,
  which with External control on runs a Low line in a pane with nobody asked, and ACP
  `terminal/create`'s `env`, which no classified line shows (research R22). After round 5 the first
  is D39's, beside the PTY daemon's socket and tmux's other clients: the pane claim is narrowed to
  lines Tervin rates, FR-037 makes an agent's line that names such a route ask, and FR-027 says so;
  the second stays the owner's, as issue #200.
- **FR-035 and FR-037 ask on lines that run no git.** With D12 they are the changes 054 makes to
  how such a line is rated. `set -a; npm test` and `set -x; npm test` are among what FR-035 newly
  asks, while `set -euo pipefail; npm test` stays Low; `tmux ls` is the everyday line FR-037 costs,
  and since D40 so is any line that only mentions one of its names, a commit message about the
  screen, `git log --grep tmux` or `brew install tmux` among them.
- **A route reached with no named word on the line.** D40 reads the text and nothing a program
  does, so a line that reaches a pane through a program's own code, code handed to an interpreter
  on its input, or a name the shell or a program assembles from other text is outside FR-037's
  claim (reading (i)). That is the claim's boundary, stated in spec.md FR-037 and "Not claimed",
  and the programs that run a text `expand` does not read (`watch`, `script`, `flock`, `su -c`,
  `parallel`, `ssh`) stay #166's.
  T016's reviewed list shows every corpus line either moves, and the fatigue table names the
  common ones.
- **D38 costs every push.** Round 5 showed `HEAD` alone reaching a remote-tracking ref through a
  weak match on a ref git wrote locally, and a tag through a symbolic ref the remote wrote
  (FR-014; reproduced, R23), so no push is Low: `git push` with an upstream asks, and so does
  `git push -u origin HEAD`, the form an agent uses for a new branch. The fatigue table says so.
  Making a push Low through evidence of the remote's refs would need them, and its symbolic refs,
  read before the push runs; that is not 054.
- **D20 declined.** No table entry changes in revision 4: every saving stash asks under D27 whatever
  D20 says. `SECURITY.md` names a change hidden by `--assume-unchanged` beside ignored files.
- **T027 does not pass.** Then no caller has D4's evidence, `git checkout <name>` asks everywhere,
  and the lookup is built and tested but reached by no caller. That is the honest result and the
  fatigue table says so; the alternative is evidence that has not been observed.
- **The lookup's thread outlives its deadline.** A blocked read keeps one thread until the
  filesystem answers. A caller rating many lines on a hung filesystem could accumulate them; T018
  records whether that is reachable in the gate's path.
- **Speed in the gate's path.** `classify_in` adds, for a candidate line only, one `lstat` per
  ancestor of the directory, two small reads and at most one bounded scan of `packed-refs`; T018
  measures it against a 4 MiB `packed-refs`.
