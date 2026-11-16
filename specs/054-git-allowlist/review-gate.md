# Review gate: git as an allowlist

**Status**: round 1 ran on 2026-11-16 against `8972c0a` and returned **NO-GO** on thirteen findings
(`docs/superpowers/plans/2026-11-16-054-review-round1.md`), which revision 2 answered. Round 2 ran
the same day against `650a457` and returned **NO-GO** on six P2 findings and six P3 notes
(`docs/superpowers/plans/2026-11-16-054-review-round2.md`), which revision 3 answered in "Round 2
findings and answers" below. Round 3 ran the same day against `ad1d5c3` and returned **NO-GO** on
six P2 findings and four P3 notes (`docs/superpowers/plans/2026-11-16-054-review-round3.md`), which
revision 4 answers in "Round 3 findings and answers" below. All three are recorded unedited. After
round 2 the owner decided D21 and D22, and the coordinating session confirmed D19's three readings.
After round 3 the owner decided D23 and the coordinating session decided D24 to D27, which shrink
the Low surface rather than add cases; two readings revision 4 makes of them are put to the
coordinating session ("Decisions recorded"). D20 still awaits the owner and decides no row.
**Round 4 has not been requested.** The owner runs it, as rounds 1 to 3 were run, with
`codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-054-review-brief-round4.txt`
on `spec-054-git-allowlist`. No `[REVIEW]` task in [tasks.md](tasks.md) may start until a round
returns GO and every finding has a disposition here.

**Why a review before code.** CLAUDE.md asks for a plan and a review before the rules engine
changes, and the classifier is the part of it every agent command passes through. This is a design
and correctness review of the specification: nothing it describes is built, so the questions are
about whether the reading it specifies keeps its promise and whether its tables are right, not about
code.

## What exists, and what does not

Nothing in `crates/` changed on this branch. The documents are [spec.md](spec.md),
[research.md](research.md), [plan.md](plan.md), [tasks.md](tasks.md) and this file. The classifier
under them is `origin/v3-p4-models` at `9645c00`, which carries the merged result of rounds 1 to 7
of the earlier review. Its corpus property passed on 2026-11-16 ("22122 lines (2122 from the tests);
the old reading raised 79; 16634 allow rules that cover their line now", research R11). The evidence
for D4 and D14 is research R13 to R16; the evidence added after round 1 is research R9 (the null
object id, observed), R13 (`-` and `@{-1}`, observed; ignored files, read), R14 (git's path-file
grammar, bare repositories, the physical directory, symbolic refs, read), R16 (comments and earlier
here-documents under four shell invocations, observed) and R17 (stash, `rm`, `rebase --continue`,
`fetch --no-show-forced-updates`, message expansions under `set -a`, automatic maintenance; observed
where marked). The evidence added after round 2 is R17 again (a cherry-pick continuing into a saved
strategy, observed; a fetch replacing a ref with a tag that names a blob, and which reflogs kept the
old commit, observed; stash's cleanup order, `pop` and `drop`, commit's dry run, `merge --continue`,
read) and R18 (quoted words that supply several arguments, zsh's flags, glob qualifiers, `=(…)` and
`$[…]` under zsh 5.9, bash 3.2.57 and `/bin/sh`, observed). The evidence added after round 3 is R19
(plain words reaching a stand-in for git unchanged under the shells and the options that could
change them, and the refused characters doing what they are refused for, observed; arithmetic
evaluating a name's value with no `$` on the line, observed under three shells; a zsh global alias
defined on the line not applying to it, observed; `do_push_stash`'s clearing of a reflog-less stash,
`set_ref_status_for_push`, `verify_uptodate_1` and `cmd_commit`'s handling of `status.short`, read at
the tag) and two corrections to R17. Every observation was made in a scratch directory with git
2.54.0, zsh 5.9 and bash 3.2.57 on macOS.

## The promise under review (D19, with D21 to D23 and the readings)

A Low git line never

1. deletes or rewrites remote history or refs;
2. loses uncommitted changes to the contents of tracked files in the work tree (D22: a version
   staged in the index that differs from both `HEAD` and the work tree is not protected);
3. loses commits or refs git cannot recover from its reflog, except a stash entry removed by a
   successful `git stash pop`, or by `git stash drop` of an entry that has been applied (D21), and
   except commits held only by git's transient operation state (D23): `MERGE_HEAD`,
   `CHERRY_PICK_HEAD`, `REVERT_HEAD`, `FETCH_HEAD`, `ORIG_HEAD`, the sequencer's to-do list and
   saved options, and a merge's saved autostash, including when `git commit` or
   `git merge --continue` applies a saved autostash;
4. runs a program that is not on the line (hooks, and the other programs the owner's configuration
   names, excepted).

Outcomes 1 to 3 hold under the configuration the person and the repository's owner set, and only
under it: with `remote.origin.mirror=true`, `git push origin` deletes remote branches the local
repository lacks and stays Low, and a bare repository's configuration keeps no reflog. Not
protected, and said so: ignored or untracked files overwritten or removed by checkout, switch,
merge, pull or applying a stash; a staged-only version (D22); a stash entry removed after it was
applied (D21); commits only an operation in progress held (D23); and git's own automatic maintenance
(`gc --auto`, auto-maintenance, worktree pruning, reflog expiry by its configured age). Repository
files git did not write are outside the promise, an assumption nothing verifies; files git did write
and reads back to decide what runs are inside outcome 4, which D23 does not narrow. D19 was decided
by the owner on 2026-11-16, D21 and D22 by the owner the same day after round 2, D23 by the owner
after round 3, each through the coordinating session; the three readings were confirmed by the
coordinating session after round 2.

**A fourth reading, proposed by revision 4 and not confirmed:** the shell's state before the line
(options, aliases, functions, the attributes of variables, exported variables, set by an earlier
line or the person's startup files) is the person's, as configuration is. The specification already
said this of an alias or function named `git`; the reading extends it.

**The Low surface under review (revision 4).** A git line is Low only when (D24, FR-005) every word
on it is a plain word, made only of single-quoted text, double-quoted text with no `$`, backtick,
backslash or `!`, and unquoted ASCII letters, digits and `-_./:@%+,` with `=` not first and not after
`=` or `:`; (FR-009, revision 4's reading of D24) every other segment is a program that is not a
builtin or reserved word of zsh or bash, `cd`, `echo`, `printf` without `-v`, `pwd`, `true` or
`false`, or an inert assignment; and (D25, FR-004, FR-019, FR-020) every option is on the
subcommand's everyday table. Claude Code's two commit message shapes are the one exception, as
reviewed (D14, D18). Every `git config` write asks (D26), and every saving `git stash` asks (D27).

## What D4, D14 and round 1 add to the protected surface

- **D4 changes the rules engine's inputs.** Today a verdict is a function of the line and the `cwd`
  string, and `classify`'s doc comment says nothing is read from disk. D4 adds `classify_in` and
  `inspect_in`, whose verdict also depends on the repository's ref files and one `lstat` of the work
  tree at the moment of rating, and on two pieces of evidence the caller supplies: the directory, and
  that the environment sets none of `GIT_DIR`, `GIT_WORK_TREE`, `GIT_COMMON_DIR`, `GIT_INDEX_FILE`
  (FR-028 to FR-031; round 1 finding 9). `classify` and `inspect` keep the old contract. The Claude
  Code hook client gains one report, which of those four names are set in its own environment, and
  only after T027's observations, which bind the CLI version, shell and configuration they were made
  under; a missing report is `Unknown`. The strip gets no lookup in 054. The lookup starts no
  process, writes nothing, opens files non-blocking and refuses anything but a regular file, reads
  git's path files whole as git does, walks the physical directory, holds each directory it reads
  to a local filesystem, makes every disk call through four counted helpers, and gives up after
  100 ms.
- **D14 and D18 change what the splitter reads and what the floor is given.** The shapes are
  recognised only after a context walk refuses comments, earlier here-documents, continuations and
  quoting the splitter does not follow (round 1 finding 1), and the shells themselves are run over
  every rewritten line and near-miss in the tests. D18 is confirmed: the rewrite is the floor's only
  exception.
- **D24 changes what a git line's neighbours can do to its verdict.** Under FR-009 a git segment's
  verdict depends on every other segment on the line: a builtin, a reserved word or a non-inert
  assignment anywhere on it makes the git segments not read. The builtin and reserved-word lists
  are captured from zsh 5.9 and bash 3.2.57 (T003), and a line with no git is unchanged.
- **Unchanged:** policy, approvals, audit, the ledger's seal, the SQLite schema, the IPC command
  surface (its commands keep their signatures; `command_inspect` keeps calling `inspect`) and the
  shell-integration hooks.

## What decides GO in round 4

A new finding blocks (P1 or P2) **only if it is a git command line the specification rates Low,
made only of plain words and listed options on a line FR-009 allows, that breaks the promise above,
given with a concrete input**: the line, the repository and environment state it runs on, and what
is lost or what runs. Everything else is P3 and goes to the tasks: a reason that could be truer, a
table entry stricter than it needs to be, a citation that drifted, a test the tasks should add, a
consequence of a decision, a property of the lookup or the floor that no Low line shows. A round 1,
2 or 3 finding reported OPEN is classified by the same rule. What the promise excepts or states as
unprotected is not a finding unless the specification claims it; a view that an exception or a
reading leaves too little of the promise is P3, addressed to the owner. A finding that rests only on
the proposed fourth reading being wrong (shell state set before the line) is reported at its rank
and says so, so the coordinating session can decide the reading.

## Round 1 findings and answers

Each finding of `2026-11-16-054-review-round1.md`, the owner's or the coordinating session's direction
where there was one, and where revision 2 answers it. Round 2 reported 1, 2, 4 to 7 and 9 to 13
CLOSED (9 conditionally, 13 semantically), 3 and 8 OPEN, and 11 OPEN as P3; "Round 2 findings and
answers" carries those three.

| # | Round 1 | Answer under D19 | Where |
|---|---|---|---|
| 1 | P1: S2 recognised after a `#` that begins a comment, dropping `rm -rf work` | The recogniser walks the context first and recognises nothing after an unquoted `#`, another `<<`, a backslash-newline, `$'`, a backtick, `$((` or `((`, or an open quote at the introducer; any uncertain context is not recognised. Reproduced with `touch` under four invocations: zsh `-c`, bash and `/bin/sh` ran it, interactive zsh did not, so the reading depends on shell options. Tests run the real shells over every rewritten line and near-miss | spec FR-032, FR-033, SC-008; research R16; plan Design 10; tasks T024, T026 |
| 2 | P2: a push source of forty `0`s deletes a remote ref | A source of exactly 40 or 64 `0`s, or one holding an expansion whose literal characters are all `0`s, is the deletion finding, Critical. Observed. A ref file holding forty `0`s does the same for any branch source; that is a repository file git did not write, recorded as one of D19's readings, and the lookup refuses such a ref | spec FR-014, D19's readings; research R9; tasks T008 |
| 3 | P2: assignments inside a commit message's expansions export configuration a later push reads | The free-text exemption covers literal text only. An expansion inside a message is scanned like any other text: assignment targets, command and arithmetic substitutions count, and zsh's `(P)` and arithmetic assignment through an expanded name are indirect. `set -a` export observed in both shells. Round 2 found it OPEN through `(e)`: round 2 finding 2 | spec FR-010, US1 scenario 7; plan Design 2; research R17; tasks T007 |
| 4 | P2: confirmed checkout, `switch` and `merge --ff-only` overwrite ignored files | Not protected under D19, said so in `SECURITY.md` and on screen; the lookup-confirmed forms stay Low. R13's conclusion and FR-031's "two later events" corrected: a confirmed switch overwrites ignored files with no later event | spec FR-020 (switch, checkout, merge), FR-027, FR-031; research R13 |
| 5 | P2: `git checkout '@{-1}'` restores a file of that name when no earlier branch resolves | `-` and `@{-N}` ask with a not-read reason; observed for both. `<name> --` stays Low | spec FR-016, FR-029; research R13; tasks T008, T023 |
| 6 | P2: `git stash push` deletes untracked obstructing content | Untracked content is not protected; said so. Checked whether any stash form loses a tracked file's uncommitted change: every saving form whose cleanup is `reset --hard`, or `-k`'s checkout, loses a change hidden by `--assume-unchanged` (observed for five forms; `--skip-worktree` kept by all). Under D20's default those forms ask (`git.stash_reset`); `--staged`, `-p`, and a pathspec without `-k` stay Low | spec FR-020 (stash), D20; research R17; tasks T008 |
| 7 | P2: `git rm` without `-f` removes an unstaged conflict resolution | Removal from the work tree asks (`git.rm_worktree`); `--cached` and a dry run stay Low. Observed | spec FR-020 (rm); research R17; tasks T008 |
| 8 | P2: `git rebase --continue` runs `exec` lines from a to-do list the line does not show | Asks, not read. Revision 2 kept `cherry-pick` and `revert --continue` Low because their sequencer refuses any line but their own; round 2 finding 3 overturned that, and both ask now | spec FR-020 (rebase, cherry-pick); research R17; tasks T008 |
| 9 | P2: the right directory does not establish the repository git uses (`GIT_DIR` already exported) | The lookup is consulted only with caller evidence that the environment sets none of `GIT_DIR`, `GIT_WORK_TREE`, `GIT_COMMON_DIR`, `GIT_INDEX_FILE`. The strip has no record of a pane's environment, so it gets no lookup in 054; the hook client reports the four names' presence, used only after T027 observes inheritance and that exports do not persist between calls. Without evidence the checkout asks. Round 2 narrowed the evidence claim further (its P3 9) | spec FR-028, FR-029; plan Design 9; tasks T022, T023, T027 |
| 10 | P2: the lookup read the first line of `.git` and `commondir`; git reads the whole file | Git's grammar: strip trailing CR and LF, take the rest; a CR, LF or NUL left in it, or nothing, is not confirmed. Real-repository tests compare with `git rev-parse --git-dir` | spec FR-030; research R14; tasks T022 |
| 11 | P2: four Guided reasons describe effects their lines do not have | Reasons derive from the resolved operation and the dry run: fetch and push mirrors are separate rules; a finding under a dry run keeps its level and takes "A dry run, rated as the command it rehearses.", which Guided does not draw; `mv -f` and `tag -f` say "if there is one"; `remote remove` and `worktree prune` get their own reasons. Otherwise `None`. Round 2 found commit's implicit dry runs missing: its P3 7 | spec FR-020, FR-025; plan Design 3, Design 5; tasks T008, T010 |
| 12 | P2: implicit maintenance after fetch, commit and other Low writers can prune worktree refs and expire reflogs | Git's own automatic maintenance, not protected under D19, said so. `fetch --auto-maintenance` stays Low: it asks for exactly what a plain fetch already does (on by default, and `maintenance.auto=false` overrides the flag), and the refs it can delete are a pruned worktree's, by worktree pruning, which D19 names | spec FR-020 (fetch), "What this does not read", FR-027; research R17 |
| 13 | P2: R9 said negative refspecs must be patterns | Corrected: git accepts a plain ref or a pattern, not empty and not an object name (`refspec.c:76-95`; `git-push.adoc:101-104`). All negatives still read as not safe | research R9 |
| P3 | Literal prefixes, `--` in push, `--repo` | A literal start beginning with `-` is an option; push's operands after `--` are still refspecs; `--repo`'s value is read as a remote | spec FR-008, FR-009, FR-014; tasks T007 |
| P3 | `rev-parse` and `shortlog` parsers | `rev-parse`'s table hand-captured, `--parseopt` and `--sq-quote` not read as safe; `shortlog`'s options and revision options one table | spec FR-019; research R4; tasks T003 |
| P3 | `fetch --no-show-forced-updates` | Asks (not read as safe), and for `pull` too | spec FR-020; research R17; tasks T008 |
| P3 | The corpus drifts as its source files change | Frozen as a committed fixture before any change; new cases beside it | spec SC-002; plan Design 7; research R11; tasks T005 |
| P3 | `git clean -n -fdx` expected Low against the floor | Expected High, decided by the floor; `clean`'s dry-run mode is on FR-020's table | spec FR-018, FR-020; tasks T006, T008 |
| P3 | Lookup: bare repositories, physical and logical directory, symbolic refs, FIFOs, remote filesystems, bounds | Bare or inside-`.git` not confirmed; `dir` canonicalised; every symbolic link refused, with R14 distinguishing git's two readings; non-blocking regular-file opens; local filesystems only; a 100 ms limit; EOF and overflow tests | spec FR-030; research R14; plan Design 9; tasks T022 |
| P3 | Staleness wording | FR-031 describes the interval from the lookup's first read through execution, including changes during the lookup | spec FR-031 |
| P3 | T027 must drive the real hook, arbiter and policy path | It does, and the strip's directory test moves to the change that records a pane's environment | tasks T027 |
| P3 | Message grammar, fatigue, floor and coverage | No change asked; D18 confirmed, and the correlated-test risk round 1 named is why the shells are run | spec FR-033, D18 |

**Round 6's findings as round 1 left them.** 1, 3, 4, 5, 6, 7 CLOSED. 2 OPEN through message
expansions: answered by finding 3. 8 OPEN through `@{-1}` and ignored files: finding 5 asks;
ignored files are outside D19 (finding 4). 9 OPEN through `fetch --auto-maintenance` pruning
worktree refs, and 10 OPEN through automatic reflog expiry: both are git's own maintenance, outside
D19 (finding 12). spec.md "Round 6, #165 and #166" carries each.

**Round 1's consequences of the decisions (its question 9), recorded.** D1: options an installed git
lacks also ask. D2: an `Exact` allow rule still covers its own line (now in D2's row). D3: relief for
an abbreviation needs a reviewed spelling. D4: the directory alone does not establish the repository
(finding 9). D5: `git branch -dr origin/old` asks too. D6: a line outside the corpus can become Low
without appearing on the reviewed list. D7: `GIT_EDITOR=true git commit` takes a prepared message
without an edit. D8: `-c commit.gpgsign=false` allows an unsigned commit. D9: `--fixup=amend:HEAD`
makes a new commit and stays Low. D10: `git commit --no-verify --dry-run` asks though no hook would
run. D11: `git clone origin` can name a local directory. D12: `GIT_CONFIG_COUNT=0` asks though it
configures nothing. D13: `rev-parse --abbrev-ref HEAD` prints a name, not an id. D14: a body line
beginning `EOF-related` is refused. D15: a floor-raised row can suppress another true reason. D16:
tables need state and implicit operations reviewed, not only options (findings 6 to 8, 12). D17: the
corpus drifts unless frozen (now frozen). D18: one recogniser for the rewrite and its expected output
correlates the tests (now the shells are run). None changes a decision except where noted.

## Round 2 findings and answers

Each finding of `2026-11-16-054-review-round2.md`, the owner's decision or the coordinating
session's direction where there was one, and where revision 3 answers it.

| # | Round 2 | Answer | Where |
|---|---|---|---|
| 1 | P2: a quoted expansion can supply several arguments: `git switch -c "$@"` with `new`, `--discard-changes`, `other` discards tracked work; `git push origin "refs/heads/$@"` with `main`, `:victim` deletes a remote branch | Direction: keep quoting and argument count apart; refuse a word that can supply any number wherever its number can matter. FR-005 now gives each word two properties, its quoting and its count; a quoted array or positional expansion (`$@`, `${@…}`, `$*`, `${*…}`, `[@]` and `[*]` with or without braces, any zsh flag group or flag character) counts as any number. FR-009 refuses such a word in a value position, before `--`, in a refspec, remote or repository position of `push`, `fetch`, `pull` and `ls-remote`, and anywhere in `push`, `switch`, `checkout`, `reset`, `clean`, `branch`, `tag`, `rm`, `stash` and `restore`; a literal start helps only a word whose count is one. Both inputs reproduced under zsh, bash and `/bin/sh` with `printf`. Found while answering: an unquoted expansion globs, and under zsh's `globsubst` its value can carry a glob qualifier that runs code (observed), so FR-009 no longer reads an unquoted expansion anywhere, which withdraws revision 2's `git add $file` Low | spec FR-005, FR-009, US1 scenario 8, edge cases, "Approval fatigue"; plan Design 1, Design 3; research R18; tasks T007 (`a_quoted_word_that_can_supply_several_arguments_asks_where_their_number_matters`, `quoted_positional_and_array_words_supply_several_arguments_in_every_shell`, `an_unquoted_expansion_asks_wherever_it_stands_in_a_git_command`) |
| 2 | P2: zsh's `(e)` flag evaluates a message's expansion: `git commit -m "${(e)msg}"` runs what `msg` holds, and under `set -a` exports `remote.origin.mirror` before `git push origin` | Direction: any `${(…)…}` with flags is not read anywhere on the line, naming `(e)` and `(P)`. FR-010 now refuses the form rather than the flag: any zsh flag group, zsh's flag characters `=`, `~` and `^` with or without braces, and bash's `${name@…}` transformations (`@P` runs command substitutions in bash 4.4 and later; read from the manual, bash 3.2.57 refuses it), anywhere on the line outside single quotes, make every git segment not read. `$[…]` is scanned as arithmetic (it assigns in all three shells, observed). Both of round 2's inputs observed under zsh 5.9: `(e)` ran `touch e1`, and the mirror-assignment string left all three `GIT_CONFIG_*` values in the next command's environment. Found while answering, same family: zsh's glob qualifiers `*(e:…:)` and `*(+…)` and its `=(…)` run code inside a word the splitter keeps whole (observed), so FR-003 refuses an unquoted `(` or `)` in a git word | spec FR-003, FR-010, US1 scenarios 9 and 10; plan Design 2; research R18; tasks T007 (`an_expansion_whose_effect_the_line_does_not_show_makes_every_git_segment_ask`, `a_zsh_expansion_flag_runs_what_the_value_holds`, `a_word_holding_an_unquoted_parenthesis_asks`) |
| 3 | P2: `git cherry-pick --continue` reloads a saved `--strategy` from `sequencer/opts` and runs `git-merge-<strategy>` | Direction: ask, and say why. `cherry-pick --continue` and `revert --continue` are not read, "Tervin did not read the options the sequencer saved when this cherry-pick or revert began." Observed for cherry-pick: a saved `strategy = review` ran `git-merge-review` again on `--continue`. `sequencer/opts` is a file git wrote, so D19's third reading does not excuse it, and spec.md says so. For revert, round 2's point that its merge ignores a saved strategy holds (`do_pick_commit`), and spec.md states that the ask there protects nothing round 2 named; both ask because they share one saved file Tervin does not read. `merge --continue` stays Low: it runs `git commit` and reloads nothing | spec FR-020 (cherry-pick, revert, merge), "How D19 is read", "What this does not read", US2 scenario 6, "Approval fatigue"; research R17; plan Design 3; tasks T008 (`continuing_a_cherry_pick_or_revert_asks_because_its_saved_options_were_not_read`, `a_saved_strategy_runs_again_when_a_cherry_pick_continues`) |
| 4 | P2: `git fetch origin refs/tags/payload:refs/archive/only`, with the tag naming a blob, replaces the only ref holding a commit, with no reflog | Direction: Low only where every destination is under `refs/remotes/` or `refs/tags/` (or no destination, the configured refspecs deciding); elsewhere, `refs/heads/` included unless a fast-forward-checked form exists, ask. FR-014 resolves each destination as `get_local_ref` does and takes `git.fetch_destination`, High, outside those two. `refs/tags/` because fetch never replaces an existing tag without a force; `refs/remotes/` because the old value stays in that ref's reflog where configuration keeps one. Observed: round 2's input lost C in `refs/archive/only` in both a repository with a work tree and a bare one; in `refs/remotes/origin/only`, C stayed reachable as `@{1}` in the repository with a work tree and was lost in the bare one, whose configuration keeps no reflog, which FR-027 now states under D19's first reading. No fast-forward-checked `refs/heads/` form exists, because fetch checks ancestry only between two commits and the remote decides what arrives, so every explicit `refs/heads/` destination asks (`git fetch origin pull/1/head:pr-1` included). `pull`'s refspecs are read the same way | spec FR-014, FR-020 (fetch, pull), US2 scenario 7, "Approval fatigue"; research R17; plan Design 3; tasks T008 (`a_fetch_destination_outside_remote_tracking_branches_and_tags_asks`, `a_fetch_that_replaces_a_ref_keeps_the_old_commit_only_where_a_reflog_does`), T010 |
| 5 | P2: a successful `git stash pop` deletes the entry's reflog entry and, for the last one, `refs/stash` | **D21, decided by the owner on 2026-11-16, through the coordinating session**: a stash entry removed by a successful `pop`, or by `drop` of an entry that has been applied, is a stated exception to outcome 3, and `pop` stays Low. The classifier cannot see whether an entry has been applied (nothing records it), so every `git stash drop` asks, and `git stash clear` asks, as today. `pop` drops only after its apply succeeded (`pop_stash`) | spec D19's text, D21, FR-020 (stash), FR-027, US2 scenario 8; research R17; tasks T001, T008 (`popping_a_stash_is_low_and_dropping_or_clearing_one_asks`) |
| 6 | P2: `git restore --staged -- f`, `git reset -- f` and `git add f` can replace a staged version held nowhere else | **D22, decided by the owner on 2026-11-16, through the coordinating session**: outcome 2 protects the contents of tracked files in the work tree; a staged version that differs from both `HEAD` and the work tree is not protected, and that is said. `git add`, `git restore --staged` and `git reset <path>` stay Low, and so do `git rm --cached`, a pathless `git reset` and a stash's index reset | spec D19's text, D22, FR-020 (add, restore, reset, rm, stash), FR-027; tasks T001, T008 (`writing_the_index_alone_is_low`) |
| 7 | P3: `git commit --amend --short` simulates and is told it rewrites history | `--short`, `--porcelain`, `--long` and `-z` are dry runs, as git derives them (`parse_and_validate_options` sets `dry_run` for any status format; `-z` selects porcelain in `finalize_deferred_config`), alone and with `--amend`: High, the dry run's reason, no Guided sentence. `--short --no-short` is not a dry run | spec FR-020 (commit), FR-025, US2 scenario 9; research R17; plan Design 3; tasks T003, T008, T010 |
| 8 | P3: stash cleanup precedence with `--staged -k` and `-p -k`, and `--pathspec-from-file=<empty>` | Precedence is git's (`do_push_stash`): `-p` or `--staged` take the patch cleanup whatever `-k` says, and are Low; then a pathspec operand on the line; then `--pathspec-from-file` alone, which is not read, because an empty file gives the unrestricted cleanup; then none. A real-repository test pins `--staged -k` keeping a hidden change and an empty path file losing it | spec FR-020 (stash), US2 scenario 6; research R17; plan Design 3; tasks T008 (`the_stash_cleanup_is_chosen_in_git_s_order`, `the_stash_cleanup_follows_git_s_order_in_a_real_repository`) |
| 9 | P3: T027's evidence claim is wider than its observations; a missing report must be `Unknown` | A missing or malformed report is `Unknown`, held by a test with no CLI. The hook client's environment is evidence only where nothing between the CLI and the command changes the four names, so T027 now also observes the shell's startup processing (with a temporary `HOME` and `ZDOTDIR`) and which shell the CLI selects, and every observation binds the CLI version, shell and configuration it was made under; anything else is `Unknown` | spec FR-028; plan Design 9; tasks T027 |
| 10 | P3: T022's FIFO-and-timeout test cannot observe that nothing was opened | The lookup makes every disk call through four helpers that share a test-only counter, a source test fails on a disk call outside them, and the no-read test asserts the counter is zero under `Unknown` and above zero under `Observed` | plan Design 9; tasks T022 (`without_evidence_of_the_environment_the_repository_is_not_read`, `the_lookup_reads_the_disk_only_through_its_counted_helpers`) |
| 11 | P3: FR-027 discloses configuration only for programs; outcomes 1 to 3 are conditional too, and the repository-file reading is an unverified assumption | FR-027's wording now says outcomes 1 to 3 hold only under the owner's configuration, with `remote.origin.mirror=true` making `git push origin` delete remote branches at Low, and a bare repository keeping no reflog; and that Tervin assumes `.git`'s files were written by git, which nothing checks. The same is in spec.md "What a Low git line promises" and "How D19 is read" | spec D19's text, "How D19 is read", FR-027; plan Design 8; tasks T017 |
| 12 | P3: research anchors substantially wrong | Re-read against the tag fetched again from `raw.githubusercontent.com/git/git/v2.54.0` on 2026-11-16. The anchors recorded hold their symbols in that copy, and the lines round 2 proposed (`setup.c:894`, `:304`, `refs/files-backend.c:483`, `builtin/rev-parse.c:687-690`, `git-checkout.adoc:273`, `remote.c:1045`, `:1576`, `git-push.adoc:94`) hold other text there, so the disagreement is recorded rather than resolved by moving anchors, and every citation leads with its symbol. Corrected: R4's `shortlog` (unknown options go to `parse_revision_opt`, then `setup_revisions` reads the rest) and R17's anchor for `pick_commits`' `exec` branch | research header, R4, R17; spec FR-019 |

**Round 2's other conclusions.** It found no accepted message shape whose dropped text runs, and no
same-state false branch confirmation where FR-028's evidence holds. It noted that the `MNT_LOCAL`
check covered `dir` but not the git or common directory a path file names: FR-030 now holds each to
the same check. It noted that the lookup's worker can stay blocked past the caller's 100 ms: T018
keeps that measurement and the question whether the gate's path can start a second lookup while a
first is blocked. It accepted keeping `fetch --auto-maintenance` Low, the floor and coverage
properties, and D20's default as closing the unrestricted stash's hidden-change loss.

**Round 1's findings as round 2 left them.** 3 OPEN through `(e)`: round 2 finding 2. 8 OPEN through
`cherry-pick --continue`: round 2 finding 3. 11 OPEN as P3 through commit's implicit dry runs:
round 2 P3 7. The rest CLOSED.

**Round 6's findings as round 2 left them.** 1, 3, 5, 6, 7, 10 CLOSED. 2 OPEN through `(e)`: round 2
finding 2. 4 OPEN through `"refs/heads/$@"`, and 8 OPEN through `git switch -c "$@"`: round 2
finding 1. 9 OPEN through `git stash pop` (D21) and the fetch destination (round 2 finding 4).
spec.md "Round 6, #165 and #166" carries each.

## Round 3 findings and answers

Each finding of `2026-11-16-054-review-round3.md`, the decision that closes it, and where revision 4
writes the answer. Revision 4 answers by removing Low forms rather than reading more of them: each
P2 is closed by a decision that takes its form off the Low surface, not by a new rule for that form.
**Every P2 names the decision that closes it.** D23 is the owner's (through the coordinating
session's question prompt); D24 to D27 are the coordinating session's, which holds the architecture
and security decisions (`CLAUDE.md`), and were not put to the owner.

| # | Round 3 | Answer | Where |
|---|---|---|---|
| 1 | P2: `git switch -c topic ""*`, with `--discard-changes` and `other` the directory's only visible entries, discards `.f`'s uncommitted change: revision 3 counted a word with no parameter expansion as one argument | **Closed by D24** (plain literal words only). An unquoted `*` is not on FR-005's list of allowed characters, so the line asks; and revision 4 keeps no count, so there is no count to get wrong. The list allows characters rather than refusing them, so a glob form nobody named is refused too. Observed (R19): every allowed character reached a stand-in for git unchanged under zsh with `extendedglob globsubst magicequalsubst rcquotes kshglob braceccl shwordsplit`, bash with and without `extglob`, and `/bin/sh`, in a directory holding files named like options; `^x` under `extendedglob` globbed to them | spec FR-005, US1 scenario 5, D24; plan Design 1; research R19; tasks T007 (`a_word_that_is_not_plain_makes_the_line_s_git_segments_ask`, `plain_words_reach_the_program_unchanged_in_every_shell`, `a_plain_line_splits_into_the_words_the_shells_give`), T011 |
| 2 | P2: `git commit -m "$[n]"` evaluates `n` recursively and runs a command in an array subscript; `set -a; git commit -m "$[n]"; git push origin` activates exported mirror configuration | **Closed by D24.** `$` is refused wherever it stands, so both lines ask. Revision 4 reads D24 as reaching every word and segment on the line (FR-009), because the same evaluation moved off the git segment, `set -a; : "$[n]"; git push origin`, would otherwise be Low, and so would forms with no `$` at all: `let n`, `(( n ))`, `[[ n -eq 1 ]]`, `a[n]=1` and `typeset -i x; x=n` each exported `GIT_CONFIG_COUNT=1` under zsh, bash and `/bin/sh` (observed, R19). FR-005 refuses three of those for `(` and `[`; FR-009 refuses the plain ones by allowing beside git only a program that is not a builtin or reserved word (the shells' own lists, captured), `cd`, `echo`, `printf` without `-v`, `pwd`, `true`, `false`, and inert assignments. **That reach is revision 4's reading of D24; the coordinating session is asked to confirm it** (Decisions recorded). The case it leaves, a variable given an attribute before the line, is the proposed fourth reading of D19 | spec FR-005, FR-009, FR-010, US1 scenario 6, "How D19 is read"; plan Design 2; research R19; tasks T007 (`the_rest_of_the_line_may_not_change_the_shell_git_runs_in`, `arithmetic_evaluates_a_name_s_value_with_no_dollar_sign`), T012 |
| 3 | P2: `git fetch --prefetch origin refs/heads/main:refs/remotes/origin/only` writes `refs/prefetch/remotes/origin/only` with its force bit set, losing C, which no reflog holds there | **Closed by D25** (everyday options only): `--prefetch` is off fetch's table. Revision 4 also takes every fetch or pull refspec with a destination off the table (FR-014: not read), so revision 3's destination resolution, its `refs/remotes/` reflog argument and `git.fetch_destination` are gone with it; a fetch is Low with a source alone, and then stores only what the configured refspecs and `FETCH_HEAD` store | spec FR-014, FR-020 (fetch, pull), US1 scenario 2, US2 scenario 8, D25; plan Design 3; tasks T007, T008 (`a_fetch_refspec_with_a_destination_asks`) |
| 4 | P2: `git stash push --staged`, with `refs/stash` holding an unapplied W and no reflog, deletes W before saving (`do_push_stash` calls `do_clear_stash`), and the same precedes every saving mode | **Closed by D27**, the coordinating session's direction for this finding (make that form ask): every form that saves asks, with "Tervin did not read whether the stash has a reflog, without which git deletes it before saving another." Read at the tag (R19): the check is `!refs_reflog_exists(…, ref_stash) && do_clear_stash()`, after "No local changes to save" and before any cleanup mode, so no saving form escapes it. Revision 3's cleanup order and `git.stash_reset` go with the saving forms, and D20 now decides no row | spec FR-020 (stash), US2 scenario 7, D20, D27; research R19; plan Design 3; tasks T008 (`every_form_of_stash_that_saves_asks`, `a_saving_stash_deletes_a_stash_that_has_no_reflog`) |
| 5 | P2: `git merge --quit`, `git commit` after a cherry-pick, `git reset`, `git cherry-pick --quit` and `git fetch origin main` each remove the last reference to a commit only `MERGE_HEAD`, `CHERRY_PICK_HEAD`, the sequencer's to-do list or `FETCH_HEAD` held; `git merge --continue` applies and removes a saved autostash | **Closed by D23** (owner, 2026-11-16, through the coordinating session's question prompt): commits held only by git's transient operation state, `MERGE_HEAD`, `CHERRY_PICK_HEAD`, `REVERT_HEAD`, `FETCH_HEAD`, `ORIG_HEAD`, the sequencer's to-do list and saved options and a merge's saved autostash, are not protected by outcome 3, as D21's stash entry is not, and the automatic application of a saved autostash on `git commit` or `git merge --continue` falls under it. Written into D19's text and FR-027's `SECURITY.md` wording. `merge --quit` and `cherry-pick --quit` also leave the tables under D25. D23 narrows outcome 3 only: `cherry-pick --continue` still asks for outcome 4. R17's "nothing saved is reloaded" for `merge --continue` is corrected | spec "What a Low git line promises", D19, D23, FR-020 (commit, reset, fetch, merge, cherry-pick), FR-027, US2 scenario 11; research R17; tasks T008 (`ending_an_operation_in_progress_is_low_under_d23`), T017 |
| 6 | P2: `git config --file=settings.ini user.name replacement` overwrites a tracked file's uncommitted change, an inert key in a file the line chose | **Closed by D26**: every `git config` write asks, whatever the key, as `git.config_write`, whose reason now says it writes a configuration file; reads stay Low, and `-f`/`--file` is off the read table too (D25). Revision 3's inert-key writes are withdrawn; D8's inert keys apply to `git -c` only | spec FR-012, FR-020 (config), US2 scenario 10, D8, D26; tasks T008 (`every_git_config_write_asks`), T010 |
| 7 | P3: anchors still disagree between copies; R17's `merge --continue` overlooks the saved autostash; R17's `status.short` claim is false | The two statements are corrected where they stand: `merge --continue`'s commit applies a saved autostash (D23 covers it), and `cmd_commit` sets `status_format = STATUS_FORMAT_NONE; /* Ignore status.short */`, re-read at the tag on 2026-11-16. The anchors are settled by content rather than numbers: T003 records the tag's commit and the blob hash at the tag of every cited git file, and T028 quotes it beside each citation | research header, R17, R19; spec FR-026; plan Design 6; tasks T003, T028 |
| 8 | P3: Design 9's shared counter can be disturbed by concurrent tests and detached workers; the worker can still block | The counter belongs to one call: `look` creates it, moves it into its worker, and returns it through a test-only `look_counted` that joins the worker before the count is read; `classify_in_counted` returns the count of its one lookup. T018 keeps the question of a worker blocked past the deadline | plan Design 9; tasks T022 (`without_evidence_of_the_environment_the_repository_is_not_read`), T018 |
| 9 | P3: `globsubst` justifies less than every unquoted expansion; D20's row contradicts FR-020; cherry-pick and revert list `-s` both Low and not read | `globsubst` is no longer the reason: FR-005 refuses every `$` because it reads no expansion at all, and a numeric `${#x}` asks with the rest. D20's row is rewritten: it decides no row, every saving stash asking under D27. `-s` (cherry-pick's and revert's signoff) is off both tables, and `--strategy` and `-X` are not read as safe, so nothing is listed twice | spec FR-005, FR-020 (cherry-pick), D20; tasks T008 |
| 10 | P3: `git rm --cached f` can leave a file untracked for a later switch to overwrite; a default pop does not restore the staging arrangement | Stated, as accepted consequences of D21 and D22, in FR-027's `SECURITY.md` wording and on `rm`'s entry | spec FR-020 (rm), FR-027; tasks T017 |

**Round 3's other conclusions.** It found no accepted S1 or S2 breakout under the stated shell
contracts, no same-state false branch confirmation where FR-028's evidence holds, and no line rated
below `c1a352a` other than by a recognised message body; revision 4 changes none of those parts
except FR-033's wording of where S1's word is accepted (now FR-005's one exception). Its note that an
allowed any-number position (`git commit -- "$@"`) changes git's behaviour without changing the
verdict needs no answer now: no expansion is read, so no word stands for an unknown number. It
noted that FR-027's opening promise was false of revision 3's tables because of findings 1 to 6, and
asked that they be fixed by classification or explicit decisions rather than absorbed into the
exclusions; findings 1, 3, 4 and 6 are fixed by classification (D24 to D27), and finding 5 by an
explicit owner decision (D23).

**Round 2's findings as round 3 left them.** 3, 6, 7, 8, 9, 10 and 11 CLOSED. 1 OPEN through `""*`:
round 3 finding 1. 2 OPEN through `$[n]`: round 3 finding 2. 4 OPEN through `--prefetch`: round 3
finding 3. 5 OPEN through a saving stash's clearing: round 3 finding 4. 12 OPEN as P3: round 3 P3 7.

**Round 1's and round 6's findings as round 3 left them.** Round 1: 8 and 11 CLOSED; 3 OPEN through
`$[n]`: round 3 finding 2. Round 6: 4 CLOSED; 2 OPEN through `$[n]` (finding 2), 8 OPEN through
`""*` (finding 1), 9 OPEN through `--prefetch` and the losses of findings 4 and 5. spec.md "Round 6,
#165 and #166" carries each.

## Decisions recorded

After round 1:

- **D18 confirmed** on 2026-11-16 by the owner, through the coordinating session: the floor may read a
  line with a recognised commit message body replaced, for exactly the recognised shapes; nothing else
  may rate below `c1a352a`.
- **D19 decided** on 2026-11-16 by the owner, through the coordinating session: the promise above,
  before D21 to D23 narrowed it.

After round 2:

- **D21 decided** on 2026-11-16 by the owner, through the coordinating session: a stash entry removed
  by a successful `git stash pop`, or by `git stash drop` of an entry that has been applied, is a
  stated exception to outcome 3; `pop` stays Low; `drop` and `clear` ask.
- **D22 decided** on 2026-11-16 by the owner, through the coordinating session: outcome 2 protects
  the contents of tracked files in the work tree; a staged-only version is not protected and that is
  said; `git add`, `git restore --staged` and `git reset <path>` stay Low.
- **D19's three readings confirmed** on 2026-11-16 by the coordinating session, not by the owner
  directly: configuration is the owner's, as hooks are; outcome 4 excepts what that configuration
  runs; repository files git did not write are outside the promise. FR-027 discloses what the first
  makes conditional.

After round 3:

- **D23 decided** on 2026-11-16 by the owner, through the coordinating session's question prompt:
  commits held only by git's transient operation state (`MERGE_HEAD`, `CHERRY_PICK_HEAD`,
  `REVERT_HEAD`, `FETCH_HEAD`, `ORIG_HEAD`, the sequencer's to-do list and saved options, a merge's
  saved autostash) are not protected by outcome 3, like D21's stash exception; the automatic
  application of a saved autostash on `git commit` or `git merge --continue` falls under it.
- **D24 to D27 decided** on 2026-11-16 by the coordinating session, which holds the architecture and
  security decisions (`CLAUDE.md`), not put to the owner: D24 plain literal words only; D25 everyday
  options only, each argued against the promise; D26 every `git config` write asks, reads stay Low;
  D27 the saving `git stash` forms ask (its direction for round 3 finding 4).
- **Asked of the coordinating session by revision 4, not yet answered:** (a) whether D24 reaches every
  word and segment on the line, as FR-009 reads it, rather than only the git command's words; without
  it, round 3 finding 2's second input moved off the git segment (`set -a; : "$[n]"; git push
  origin`, or `set -a; let n; git push origin`) is Low. (b) Whether D19 gains the proposed fourth
  reading, that the shell's state before the line is the person's; without it, a variable given the
  integer attribute before the line makes a literal inert assignment evaluate hidden text, and no
  line can show that. (c) Two narrowings revision 4 made beyond D25's subcommand tables, in its
  spirit: git's own options (FR-004) keep only `-C`, `-c`, `--no-pager`, `-P`,
  `--no-optional-locks` and `--version`, so FR-011 loses `GIT_DIR` and `GIT_WORK_TREE`; and `help`
  and `--help` ask, because they start the manual viewer.
- **D20 awaits the owner**: whether a change the index hides with `--assume-unchanged` is protected.
  It decides no row in revision 4, because every saving stash asks under D27.

## Findings, round 4

None yet. Round 4 has not run.
