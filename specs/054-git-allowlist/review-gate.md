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
Round 4 ran the same day against `cdf7864` and returned **NO-GO** on seven narrow P2 findings and
three P3 notes (`docs/superpowers/plans/2026-11-16-054-review-round4.md`, recorded unedited), which
revision 5 answers in "Round 4 findings and answers" below: the coordinating session decided D28 to
D31 and D33, read D23 as including `AUTO_MERGE` (D32), and confirmed D19's fourth reading (D34),
and revision 5 takes each form off the Low surface or rests it on D34. Revision 5 put four points
back to the coordinating session ("Decisions recorded"), one of which, D33's residual, left round 4
finding 6 open in part. **After revision 5 the coordinating session decided D35 (push is Low only as
`HEAD` alone, which closes that residual) and D36 (a command that sets shell state asks on every
line, so D34's reason holds on a line with no git), and confirmed three readings**; revision 6
applied them and checked D36's kept `set` forms against the three shells (research R21). **After
revision 6 the coordinating session confirmed revision 6's additions to D36 and round 3's (c),
accepted `set -euo pipefail` into FR-035's kept form, and decided D37 (D34's reason is claimed by
where a line runs, spec.md FR-036)**; revision 7 applies them, records two routes it found while
reading for D37 that D37 does not cover and puts them to the owner (research R22), and lists what is
still unsettled, with who owns each, at the end of "Decisions recorded". None of it leaves a round 4
finding open. Round 5 ran the same day against `ad83c16` and returned **NO-GO** on three P2
findings and five P3 notes (`docs/superpowers/plans/2026-11-16-054-review-round5.md`, recorded
unedited); it closed round 4's findings 1 to 5 and 7. **After round 5 the coordinating session
decided D38 (no push is Low) and D39 (the pane claim narrowed to lines Tervin rates), and assigned
round 5's P3 notes to the tasks**; revision 8 applies them, finds while checking D39 that every
route it names was Low at `9645c00` and closes that by specifying FR-037, answers each finding in
"Round 5 findings and answers" below, and puts two readings to the coordinating session, which it
confirmed before round 6. Round 6 ran the same day against `44c3b38` and returned **NO-GO** on three
P2 findings and two P3 notes (`docs/superpowers/plans/2026-11-16-054-review-round6.md`, recorded
unedited): two ncat lines FR-037 left Low, and T007's Low push; it found D38 sound once T007 is
corrected. **After round 6 the coordinating session decided D40 (FR-037 a rule over the line's
text, not a parser of each program's options)**, directed T007's correction and carried round 6's
P3 notes into the operative text; revision 9 applies them, answers each finding in "Round 6
findings and answers" below, and puts two readings of its own to the coordinating session.
**Round 7 has not been requested.** The owner runs it, as rounds 1 to 6 were run, with
`codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-054-review-brief-round7.txt`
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
the tag) and two corrections to R17. The evidence added after round 4 is R20 (`printf` assigning
under three shells, and `cd`, `echo`, `pwd`, `true` and `false` changing no variable but `PWD` and
`OLDPWD`, observed; `=` after a quoted piece expanding under zsh and the three allowed places
passing unchanged, observed; today's classifier on lines with no git that change shell state,
observed; push's peeling, `AUTO_MERGE`'s deletion, the signature placeholders and atoms, the pager
and editor special cases, fetch's tag handling and the upstream writes, read at the tag) and a
correction to R19's push statement. The evidence added after revision 5 is R21 (a push of a plain
name that is no local branch replacing a remote annotated tag with its commit, and `HEAD` reaching
its branch or nothing; each `set` form D36 keeps changing only the options it names; xtrace running
what `PS4` holds; the other commands that set shell state, and today's classifier on them, all
observed). The evidence added after revision 6 is R22 (where each agent runtime runs a command, and
the routes that put a line into a pane's shell, read in Tervin's code at `9645c00`; nothing in it
was run). The evidence added after round 5 is R23 (round 5's two push inputs reproduced; a fetch
under a configured forced mapping replacing local branches; today's classifier on the lines that
reach D39's routes, on `read` and `readonly`, and on zsh's `printf -v`, `print -v` and `getopts`;
all observed) and R22's added routes (the PTY daemon's socket, tmux's other clients and
`terminal.sendText` bindings, read). The evidence added after round 6 is R24 (today's classifier on
round 6's two ncat lines, directly and through every wrapper T032 names, and on every other row
revision 9 adds to T032 and T029, Low at `9645c00` but two FR-035 rows; command names split by quotes
or a backslash, or written in another case, reaching the program under zsh, bash and `/bin/sh`; all
observed) and R22's added rows (Tervin's AppleScript interface apart from System Events keystrokes,
and a multiplexer run inside a pane; read). Every observation was made in a scratch directory with git 2.54.0, zsh 5.9 and bash
3.2.57 on macOS.

## The promise under review (D19, with D21 to D23, D32 and the readings)

A Low git line never

1. deletes or rewrites remote history or refs;
2. loses uncommitted changes to the contents of tracked files in the work tree (D22: a version
   staged in the index that differs from both `HEAD` and the work tree is not protected);
3. loses commits or refs git cannot recover from its reflog, except a stash entry removed by a
   successful `git stash pop`, or by `git stash drop` of an entry that has been applied (D21), and
   except commits held only by git's transient operation state (D23): `MERGE_HEAD`,
   `CHERRY_PICK_HEAD`, `REVERT_HEAD`, `AUTO_MERGE` (D32), `FETCH_HEAD`, `ORIG_HEAD`, the sequencer's to-do list and
   saved options, and a merge's saved autostash, including when `git commit` or
   `git merge --continue` applies a saved autostash;
4. runs a program that is not on the line (hooks, and the other programs the owner's configuration
   names, excepted).

Outcomes 1 to 3 hold under the configuration the person and the repository's owner set, and only
under it: with `remote.origin.fetch=+refs/*:refs/*`, `git fetch origin` replaces local branches with
the remote's and stays Low (R23), and a bare repository's configuration keeps no reflog. Since D38
no Low git command is a push, so outcome 1 rests on that rather than on configuration. Not
protected, and said so: ignored or untracked files overwritten or removed by checkout, switch,
merge, pull or applying a stash; a staged-only version (D22); a stash entry removed after it was
applied (D21); commits only an operation in progress held (D23); and git's own automatic maintenance
(`gc --auto`, auto-maintenance, worktree pruning, reflog expiry by its configured age). Repository
files git did not write are outside the promise, an assumption nothing verifies; files git did write
and reads back to decide what runs are inside outcome 4, which D23 does not narrow. D19 was decided
by the owner on 2026-11-16, D21 and D22 by the owner the same day after round 2, D23 by the owner
after round 3, each through the coordinating session; the three readings were confirmed by the
coordinating session after round 2.

**A fourth reading, proposed by revision 4 and confirmed by the coordinating session after round 4
(D34):** the shell's state before the line (options, aliases, functions, the attributes of
variables, exported variables, set by an earlier line or the person's startup files) is the
person's, as configuration is. Its recorded reason is that under FR-009 a line that changes shell
state asks, so such state is the person's or was approved; that is exact for a line that runs git,
and on a line that runs none `setopt`, `shopt -s`, `set -o` and `typeset -i` were Low at `9645c00`
(R20), which revision 5 put back. **D36, decided by the coordinating session after revision 5,
makes those ask on every line** (spec.md FR-035), so the reason reaches both kinds of line, with the
exceptions FR-035 argues (`set` with only its control-flow options; removing an alias, a function or
a hash entry); a variable's value was never in it. **D37, decided by the coordinating session
after revision 6, says where that reason is claimed** (spec.md FR-036), by where a line runs rather
than by a list of the variables a shell or git reads as code: within a line by FR-009; across lines
only where each command starts in a fresh shell from the person's login environment, which T031
observes per runtime and FR-027 claims for none before it has; and in a pane, whose shell persists
and whose earlier lines are the person's own, were consented to, or were written by a same-user
process outside Tervin's gate, which no promise covers (D39, after round 5; research R22). FR-037
makes an agent's line that names such a route ask. The promise is made of
what the git commands on a Low line do; another command on the line, and a redirection, are rated
as what they are, and a file either writes under `.git` is one git did not write.

**The Low surface under review (revision 9).** A git line is Low only when (D24, FR-005) every word
on it is a plain word, made only of single-quoted text, double-quoted text with no `$`, backtick,
backslash or `!`, and unquoted ASCII letters, digits and `-_./:@%+,`, with an unquoted `=` only
directly after an unquoted option name at the word's start (`--author=x`), after a shell identifier
in an assignment, or after a configuration key in `-c`'s value (D29); (FR-009, revision 4's reading
of D24) every other segment is a program that is not a builtin or reserved word of zsh or bash,
`cd`, `echo`, `pwd`, `true` or `false` (D28), or an inert assignment; and (D25, FR-004, FR-019,
FR-020) every option is on the subcommand's everyday table, with formats, date formats and sort
keys only by name (D30), configuration and environment only from the narrowed inert tables (D31),
and no push at all (D38, superseding D33 and D35). Claude Code's two commit
message shapes are the one exception, as reviewed (D14, D18). Every `git config` write asks (D26),
and every saving `git stash` asks (D27). On a line with no git, a command that sets shell state asks
(D36, FR-035), except `set` with only `errexit`, `nounset` or `pipefail`, or xtrace turned off,
`set -euo pipefail` among them; `read` with an operand holding `[` and `readonly` in every form ask
with them (round 5 P3 4), and so do `printf -v`, `print -v` and `getopts` with such an operand and
an assignment whose name holds `[` (round 6 P3 4). On every line, a line whose text names a route
into a pane outside the gate asks (D39, D40, FR-037): one of `tmux`, `screen`, `socat`, `osascript`,
`nc`, `ncat` and `netcat` as a whole word anywhere, quotes and other programs' arguments included;
`tervin` followed by `ctl`, but a reading verb in command position; and a word holding `daemon.sock`
or Tervin's run directory. The text is read as written and with quotes and backslashes removed, in
any ASCII case (revision 9's reading (j)).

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
  are captured from zsh 5.9 and bash 3.2.57 (T003), and a line with no git is unchanged except
  D12's variables and D36's builtins.
- **D36 changes how a line with no git is rated.** A segment whose program sets shell state (an
  option, a variable attribute, and by revision 6's reading, confirmed after it, a function, the
  command hash table or the set of builtins) is not read on every line, at High, so `set -a`,
  `setopt globsubst` and `set -x; npm test` ask where today they are Low (FR-035; observed, R21).
  With D12's and FR-037's, it is one of the changes 054 makes to such lines, made so that D34's
  reason is true of them.
- **D37 changes no verdict.** It bounds where D34's reason is claimed (FR-036) and adds T031's
  observations, one per agent runtime, which decide FR-027's wording.
- **D38 takes push off the Low surface.** Every `git push` is not read, at High; its deletion and
  force findings are still read and still Critical (FR-014, FR-020).
- **D39 and D40 change how a line that names a route into a pane is rated.** On every line, with
  git or without, a line whose text names one, as FR-037 reads it since D40, is not read, at High.
  It is the third change to lines with no git, beside D12's and D36's, and since D40 it reaches
  lines that only mention a name (`git log --grep tmux`) and reads no program's options. Its check
  reads the line's text, so `expand` is given the text beside the segments (plan.md Design 2).
- **Unchanged:** policy, approvals, audit, the ledger's seal, the SQLite schema, the IPC command
  surface (its commands keep their signatures; `command_inspect` keeps calling `inspect`) and the
  shell-integration hooks.

## What decides GO in round 7

A new finding blocks (P1 or P2) **only if it gives a concrete input inside the scope the
specification claims**: either a git command line the specification rates Low, made only of plain
words and listed options on a line FR-009 allows, that does not keep the promise above, given with
the line, the repository and environment state it runs on, and what is lost or what runs; or a line
whose text holds a named word as FR-037 defines it (D40, with revision 9's reading (j), which the
specification builds) and that FR-037, as specified, leaves Low, given with the line, since D39's
narrowing rests on every such line asking. A line that reaches a route with no named word on it,
through a program's own code, code handed to an interpreter on its input, or a name the shell or a
program assembles from text that does not hold it, is outside FR-037's claim by reading (i) as D40
restates it, and a finding through it is P3. Everything else is P3 and goes
to the tasks: a reason that could be truer, a table entry stricter than it needs to be, a citation
that drifted, a test the tasks should add, a consequence of a decision, a property of the lookup or
the floor that no Low line shows. A finding of an earlier round reported OPEN is classified by the
same rule. What the promise excepts or states as unprotected is not a finding unless the
specification claims it; a view that an exception or a reading leaves too little of the promise is
P3, addressed to whoever holds it, the owner or the coordinating session.

**Where state before the line can come from.** Shell state set before the line is excepted by D34,
so a finding that rests only on it is P3, unless the state reached a Low git line by a route D37 and
D39 claim is closed: set within the line; set across the commands of a runtime FR-027 claims as
starting each command fresh (none is claimed yet); or set in a pane by a line Tervin rated Low that
FR-035 or FR-037, as specified, should make ask. State written into a pane by a same-user process
outside Tervin's gate (the PTY daemon's socket, another tmux client on a control-mode pane,
`tervin ctl send-text --submit` with External control on) is outside every promise (D39), and so,
by reading (i), which the coordinating session confirmed before round 6 and D40 restates, is state
written by a program that a rated line starts while no named word is on that line; a finding
through either is P3. A finding through
ACP `terminal/create`'s `env` (the owner's, issue #200), or through a runtime FR-027 names as not
yet checked, is P3. A command that sets shell state and that FR-035 leaves Low on a line with no git
is P3, a note on D34 and D36.

**Push.** Any `git push` the specification rates Low, in a requirement, a table, a user story or a
task's expected level, is a P2 against D38 and reports round 4 finding 6 and round 5 findings 1 and
2 OPEN, as T007's row did in round 6 (its finding 3).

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

## Round 4 findings and answers

Each finding of `2026-11-16-054-review-round4.md`, the decision that closes it, and where revision 5
writes the answer. As in revision 4, each P2 is closed by taking its form off the Low surface, not
by a rule for that form, except finding 7, which round 4 said a confirmed fourth reading
dispositions. **D28 to D34 are the coordinating session's**, which holds the architecture and
security decisions (`CLAUDE.md`), recorded after round 4; none was put to the owner, and D32 is the
coordinating session's reading of the owner's D23, not a new owner decision.

| # | Round 4 | Answer | Where |
|---|---|---|---|
| 1 | P2: `printf x%n GIT_CONFIG_COUNT; git push origin` assigns an exported count and activates mirror configuration, with no `-v`; zsh's `printf %d GIT_CONFIG_COUNT=1` evaluates its argument | **Closed by D28**: `printf` leaves FR-009's list entirely. The rest of the list was read against both shells' documentation and observed: `echo`, `pwd`, `true` and `false` change no variable; `cd` changes `PWD` and `OLDPWD` only, to absolute paths, which under an integer attribute both shells refused as arithmetic; what else `cd` consults (`chpwd`, `CDPATH`, `CDABLE_VARS`) is state before the line, D34's. Both of round 4's inputs observed under three shells (R20) | spec FR-009, US1 scenario 6, D28; research R20; plan Design 2; tasks T007 (`printf_assigns_and_the_builtins_beside_git_assign_nothing_but_the_directory`, the FR-009 rows), T012 |
| 2 | P2: `""=git stash clear; git status` and `""=git checkout -- f; git status`: a quoted piece before `=` passed the source-character rule while zsh expanded `=git`; `--message=""=ls` under `magicequalsubst` | **Closed by D29**: an unquoted `=` is plain only directly after an unquoted run that begins the word and is an option name (`-` then letters, digits, `-`), so never at a word's start, after any quoted piece, or after `=` or `:`. Revision 5 reads D29 as also allowing the `=` of an assignment the shell reads and of `-c`'s value, since D31 keeps both inert tables; `env NAME=value` asks. Observed: `""=git` became `/usr/bin/git`, `''=ls` `/bin/ls`, `--message=""=ls` `--message=/bin/ls` under zsh, and the allowed places passed unchanged under every shell run (R20) | spec FR-005, US1 scenario 5, US3 scenario 2, D29; research R20; plan Design 1; tasks T007 (`an_equals_sign_is_plain_only_after_an_option_name_an_assignment_or_a_config_key`, `an_equals_sign_reaches_the_program_unchanged_only_in_its_three_places`), T011 |
| 3 | P2: `git log --format=%GS -1`, `git for-each-ref --format='%(signature)'`, `--sort=signature` and `git branch --list --format='%(signature)'` run signature verification, and so the default `gpg` | **Closed by D30**: `--pretty`/`--format` only as `oneline`, `short`, `medium`, `full`, `fuller` or `raw` (a configured alias cannot take a built-in name); `--date` only as `iso`, `relative` or `short`; `--sort` only as `refname`, `objectname`, `authordate`, `committerdate`, `creatordate`, `taggerdate`, `version:refname` or `v:refname`, each optionally reversed; any `%` string asks, so `--format` leaves `for-each-ref` and `branch`. Read at the tag: `format_commit_one` calls `check_commit_signature` only for `%G`; `grab_signature`; `grab_describe_values` starts `git describe` (R20) | spec FR-019, FR-020 (branch, tag), US2 scenario 12, D30; research R20; plan Design 3; tasks T003 (`named-values.txt`), T007 (`a_format_date_format_or_sort_key_is_low_only_by_name`) |
| 4 | P2: `-c commit.gpgsign=true`, `-c tag.gpgsign=true` and `-c log.showSignature=true` were "inert" and turn on signing or verification | **Closed by D31**: every key or value that can turn on signing, verification or any program leaves the tables, and each that stays says why it cannot. Configuration keeps `user.name`, `user.email`, `color.ui`, `core.quotepath`, `core.abbrev`, `init.defaultBranch`; the environment keeps `GIT_PAGER=cat`, `GIT_PAGER=`, `PAGER=cat`, `GIT_EDITOR=:`, `GIT_SEQUENCE_EDITOR=:`, `GIT_OPTIONAL_LOCKS=0`, `GIT_TERMINAL_PROMPT=0`, `GIT_FLUSH=0`, `GIT_FLUSH=1`, `GIT_ADVICE=0` and the six identity names. Off: the three of round 4, `core.pager`, `pager.<command>`, `GIT_EDITOR=true`, `GIT_SEQUENCE_EDITOR=true` (each can start a program); and, as revision 5's own removals in the decision's direction, `column.ui` (starts `git column`), `core.autocrlf` (changes the comparison outcome 2's refusals rest on) and the families `color.*` and `advice.*` | spec FR-011, FR-012, US2 scenario 12, D7, D8, D31; research R20; plan Design 3; tasks T007 (`configuration_on_the_line_is_low_only_for_an_inert_key`) |
| 5 | P2: `git reset` deletes `AUTO_MERGE`, and a commit C only it held, with no reflog, is lost; D23 did not name it | **Closed by D32**, the coordinating session's reading of D23 and not a new owner decision: `AUTO_MERGE` is git-written operation state of the same kind, so it is in D23's list, written into D19's text, the promise above and FR-027. Read at the tag: `remove_merge_branch_state` and `sequencer_post_commit_cleanup` each delete it, a pathless reset runs both, and `cmd_commit` runs the second; `MERGE_AUTOSTASH` is saved rather than dropped there (R20) | spec "What a Low git line promises", US2 scenario 11, FR-020 (commit, reset), FR-027, D19, D23, D32; research R20; tasks T008 (`a_pathless_reset_and_a_commit_delete_auto_merge`), T017 |
| 6 | P2: `git push origin HEAD:refs/archive/release` replaces a remote annotated tag outside `refs/heads/` and `refs/tags/` with the commit it points to, without a force; FR-014 and R19 said such a non-commit value needs a force | **Closed for round 4's input by D33**, with a residual **left open and put to the coordinating session**. D33: a push refspec is Low only as `HEAD` or a plain branch name, never a `refs/…` path or a tag; revision 5 reads that as a source alone, so every destination asks, round 4's input among them. FR-014 and R19 are corrected: git asks that each value *peel* to a commit, and documents replacing a tag by its commit outside branches and tags; under `refs/heads/` both ref backends refuse a non-commit, so a branch moves only by a fast-forward. **The residual**: a plain name that is not a local branch resolves, by `count_refspec_match`, to `refs/<name>` outside `refs/heads/` and `refs/tags/` (or only to a remote-tracking ref), and then `git push origin archive/release` does what round 4's line did. The text cannot tell such a name from a branch; the closures are `HEAD` alone, or a plain name only where D4's lookup confirms `refs/heads/<name>`, and each changes D33. **Residual closed after revision 5 by D35**, the coordinating session's: only `HEAD` is a Low push source, so `git push origin archive/release` and `git push origin main` ask; the resolution was observed (R21). Round 5 found it OPEN through `HEAD` (its findings 1 and 2); **closed by removal under D38**, no push being Low ("Round 5 findings and answers") | spec FR-014, FR-020 (push), US2 scenario 13, FR-027's note, D33; research R19 (corrected), R20; plan Design 3, Risks; tasks T008 (`a_push_refspec_is_low_only_as_head_or_a_plain_branch_name_alone`, `a_push_replaces_an_annotated_tag_outside_branches_and_tags_with_its_commit`) |
| 7 | P2, conditional on the fourth reading: with an integer attribute given before the line, the inert `GIT_AUTHOR_DATE=n; git push origin` evaluates `n` and activates mirror configuration | **Closed by D34**: the coordinating session confirmed the fourth reading, and round 4 said that dispositions this finding as an accepted exclusion. Its recorded reason is exact for a line that runs git; on a line with no git, `typeset -i GIT_AUTHOR_DATE` and `n='GIT_CONFIG_COUNT=1'` are each Low today (R20), so the attribute could have come from an unapproved Low line, though the `GIT_CONFIG_KEY_0` and `GIT_CONFIG_VALUE_0` the input also needs ask under D12 on such a line. Stated in spec.md "How D19 is read" and put back ("Decisions recorded"). **Answered after revision 5 by D36**: a line giving the attribute asks on every line now (FR-035), so the attribute is the person's or was approved. Since D38 the input's own line asks for its push; D34 excepts the state and lowers no push, and T007 keeps the D34 row on `GIT_AUTHOR_DATE=n; git status` (round 6 finding 3) | spec "How D19 is read", "What this does not read", FR-027, D19, D34; research R20; tasks T007 (the FR-009 rows' comment), T008 (`no_push_is_low`), T017 |
| 8 | P3: `git fetch origin main` can create tags pointing into the fetched history; `git fetch origin tag v1` is a destination with no `:` | FR-014's storage argument is corrected: a source-only fetch stores into `FETCH_HEAD`, the configured refspecs' refs, and the tags it follows, which it only creates (`find_non_local_tags`, `update_local_ref`). The word `tag` among fetch's or pull's operands asks, as `tag <name>` already did for push | spec FR-014, FR-020 (fetch); research R20; tasks T008 (`a_fetch_refspec_with_a_destination_asks`) |
| 9 | P3: `git branch -m` moves the branch's configuration section; tracking setup can write `branch.<name>.rebase` | FR-012 now lists every configuration a Low subcommand writes, with the argument that none names a program, turns on signing or a mirror, or makes a later plain command force or delete; FR-020's `branch`, `push` and `branch` creation entries say so. Read at the tag (R20). Low stays, as round 4 found | spec FR-012, FR-020 (push, branch); research R20; tasks T028 ("stated, not tested") |
| 10 | P3: FR-027's "a substitution or a pattern anywhere … asks" ignores S1 and S2; its opening is a whole-line promise while `git log > notes.txt` is Low | FR-027's wording now says the promise is made of what the git commands on the line do, that another command and a redirection are rated as what they are and that a file either writes under `.git` is one git did not write (D19's third reading, extended in spec.md to a file written on the same line); names Claude Code's two message forms as the one exception to plain words; adds `AUTO_MERGE`; and rests its last sentence on D34. Its note says the opening sentence is true of the tables except D33's residual, which must be closed before the wording is committed; D35 closed it after revision 5, and the note now says the sentence is true | spec FR-027, "How D19 is read", "What this does not read"; tasks T017 |

**Round 4's notes on the readings, answered.** (a) FR-009's whole-line reach: round 4 found it
"appropriate and necessary", and its consequence, that text the shell never reaches still makes the
line ask (`git status || test -f f`), is stated in FR-009 and the edge cases. (b) The fourth reading:
confirmed as D34. Round 4's example of its cost, an earlier Low `alias -g main=+main`, asks today
(the classifier reads an `alias` with an `=` as unread, observed at `9645c00`, R20); the cost it
describes is real through `setopt` and `typeset -i`, which do not ask, and is stated; after
revision 5, D36 makes both ask on every line (FR-035). (c) The
narrowings of FR-004 and FR-011, and `help` asking: round 4 found them conservative and sound;
their consequences, that `git --no-replace-objects log` asks though it reduces behaviour and that
`git help log` asks where configuration would send it to a viewer already excepted, are accepted
and recorded here. D23: `AUTO_MERGE` is D32's.

**Round 4's other conclusions.** It found no new same-state false confirmation in FR-029's changed
conditions, Design 9's per-call counter adequate, no line rated below `c1a352a` other than by a
recognised message body, and both R17 corrections supported. Revision 5 changes none of those parts.

**Round 3's findings as round 4 left them.** 3, 4, 6, 7, 8, 9 and 10 CLOSED (3 and 6 with the P3
notes 8 and 9 above). 1 OPEN through `""=git`: round 4 finding 2, D29. 2 OPEN through `printf`:
round 4 finding 1, D28. 5 OPEN through `AUTO_MERGE`: round 4 finding 5, D32.

**Earlier items as round 4 left them.** Round 2: 4, 5 and 12 CLOSED; 1 OPEN through `""=git`
(D29) and 2 OPEN through `printf` (D28). Round 1: 3 OPEN through `printf` (D28). Round 6: 2 OPEN
through `printf` (D28), 8 OPEN through `""=git checkout -- f` (D29), 9 OPEN through `AUTO_MERGE`
(D32).

## Round 5 findings and answers

Each finding of `2026-11-16-054-review-round5.md`, the decision that closes it, and where revision 8
writes the answer. **D38 and D39 are the coordinating session's**, which holds the architecture and
security decisions (`CLAUDE.md`), recorded after round 5; neither was put to the owner. The P3
notes were assigned to the tasks by the coordinating session.

| # | Round 5 | Answer | Where |
|---|---|---|---|
| 1 | P2: with local `HEAD` on `main` at C and a direct local `refs/remotes/HEAD` at C, `git push origin HEAD` takes the remote's `refs/remotes/HEAD`, an annotated tag T of C, for its destination through a unique weak abbreviation match, and replaces T with C without a force | **Closed by D38**: no push is Low. Every `git push`, `HEAD` included, asks with "Tervin did not read the refs this push changes on a remote it cannot read."; its deletion and force findings are still read. Reproduced with git 2.54.0 (R23: the remote's ref went from type `tag` to `commit`, exit status 0, and no `refs/heads/main` was created). Revision 7's argument that `HEAD` lands on the branch it names is withdrawn rather than repaired | spec FR-014, FR-019 (`-h`), FR-020 (push), FR-025, FR-027, US2 scenario 13, D38; research R21 (corrected), R23; plan Design 3, Risks, "Tests whose claims change"; tasks T006, T007, T008 (`no_push_is_low`, `a_push_s_destination_is_not_settled_by_its_line` (b)), T010 |
| 2 | P2: a remote `refs/heads/main` that is a symbolic ref to `refs/tags/release`, which holds T, takes `git push origin HEAD` and `git push origin` into the tag, and receive-pack replaces T with C | **Closed by D38**, the same decision: the symbolic ref is written on the remote, and no reading of the local repository can see it, which is the decision's reason that local text cannot establish what a push updates. Reproduced for both lines (R23) | the same; tasks T008 (`a_push_s_destination_is_not_settled_by_its_line` (c)) |
| 3 | P2: a same-user process writes `export GIT_CONFIG_COUNT=1 …` into a pane through the PTY daemon's socket, with External control off, or as another tmux client on a control-mode pane, and a later Low `git push origin` reads it | **Closed by D39**: the pane claim is narrowed to lines Tervin rates. Earlier lines in a persistent pane are the person's own, were consented to, or were written by a same-user process outside Tervin's gate, which could run git itself and so is outside every promise Tervin makes, not only this one. FR-027 and `SECURITY.md`'s wording disclose it, separating the access a program has as the person's account from the consent Tervin asks per command. Switching External control on is the owner's grant to such processes, which is the coordinating session's decision on revision 7's `ctl send-text --submit` finding. Since D38 the input's own git line asks; the closure is D39's, because the same state reaches Low lines other than a push (`git fetch origin` under an injected `remote.origin.fetch`). What keeps D39 honest is FR-037, below | spec FR-027, FR-036, FR-037, D39, "Not claimed"; research R22 (routes added), R23; plan Design 2, Risks; tasks T001, T017, T032, T033 |
| 4 | P3: zsh's `read` into `options[…]`, `functions[…]`, `aliases[…]` or `commands[…]`, and `readonly` without an option, set state that FR-035 leaves Low | Assigned to the build: `read` given an operand holding `[`, and `readonly` in every form, ask (FR-035). Each was Low at `9645c00` (R23). The same shape through zsh's `printf -v`, `print -v` and `getopts` was observed while checking; the coordinating session assigned it to FR-035 before round 6, with bash's `BASH_CMDS[…]` and `BASH_ALIASES[…]` assignments, and revision 9 carries it there (round 6 P3 4) | spec FR-035, US1 scenario 7, the fatigue table; plan Design 2; research R23, R24; tasks T029 |
| 5 | P3: T031 observes one exported variable, which does not establish a fresh shell | T031 observes an exported variable, a shell option, an alias and a function across successive commands in one runtime session, a resume included where the runtime has one, and FR-027 and FR-036 claim only that. ACP's test establishes that separately spawned commands share no shell and cannot establish that no request supplies an `env`; that is issue #200 | spec FR-027, FR-036; tasks T031 |
| 6 | P3: FR-012's "complete list" misses `worktree add`'s copy of `config.worktree` and a submodule `mv`'s `.gitmodules` and `core.worktree` writes | Both added, and the list is called "the writes found", since no reading has shown it complete. Round 5 established no protected loss from either; whether a submodule `mv` can overwrite an uncommitted change to `.gitmodules` is recorded as not checked | spec FR-012; tasks T028 |
| 7 | P3: T007 expects `env GIT_PAGER=cat git log` to ask in one test and to be Low in another | It asks in both (D29) | tasks T007 |
| 8 | P3: the two routes already put to the owner stay P3; a passing fresh-process test must not erase either; the disclosure should separate account-level access from per-command consent; R22 omits `terminal.sendText` bindings; note 8's fetch storage needs qualifying | `ctl send-text --submit` is D39's and leaves the owner's list; ACP's `env` stays the owner's (#200), and T031's ACP record says its test cannot settle it. FR-027's pane sentence separates the two kinds of access. R22 gains `terminal.sendText` bindings, the person's authored bytes. FR-014 and FR-020 qualify fetch's storage for a configured forced mapping, which can replace a tag or a local branch (observed for branches, R23) | spec FR-014, FR-020 (fetch), FR-027, FR-036; research R22, R23; tasks T017, T031 |

**A P2 against D39, found by revision 8's check and closed by revision 8.** The coordinating session
asked that today's classifier be run, before T032 was written, on the lines an agent would use to
reach D39's routes, and that any Low today and still Low after 054's changes be named here as one
this revision must close (R23). At `9645c00` every `tmux` line (`send-keys`, `send`, an abbreviated
command, a `\;` sequence, `source-file`, `paste-buffer`, `run-shell`, and `send-keys` through a path,
`env`, `command` and `bash -c`), every `tervin ctl` line (`send-text` with and without `--submit`,
`open-tab`, and the reads), `nc -U`, `ncat -U`, every `socat` line and `osascript script.scpt` was
Low, and none of 054's other changes reaches them, so under D39 alone an agent's Low line could write
into a pane and the narrowing would not be honest. **Closed by FR-037**, specified in revision 8:
each asks on every line, at High, "Tervin did not read what this command sends into a terminal
session."; T032 holds them failing first, T033 builds the check. Inline code given to an interpreter
(`python3 -c`, `python -c`, `node -e`, `perl -e`, `ruby -e`, `osascript -e`) asked already, whatever
the code says, and stays asking; T032 holds that too. How broad FR-037 is (every `tmux` form, not
`send-keys` and `send` alone) was reading (h), confirmed before round 6. **Round 6 found two ncat
lines this closure left Low** (its findings 1 and 2), and D40 replaced the reading of each
program's options with a rule over the line's text ("Round 6 findings and answers").

**Round 5's other conclusions.** It found no new counterexample within a line to FR-009's retained
surface; none through a runtime FR-027 claims as starting each command fresh, since none is claimed;
and no further protected failure in the three equals positions, the five retained builtins, the
named formatter values, the inert tables, source-only fetch operands, or the reset, commit and
merge-continuation cleanup paths, which keep D23's and D32's exceptions. It found T031's separation
of runtime paths right, and FR-009's whole-line reach, the narrowings of FR-004 and FR-011 and
`help` asking still sound. Revision 8 changes none of those parts except T031's observations
(finding 5).

**Round 4's findings as round 5 left them, and after revision 8.** 1 to 5 and 7 CLOSED. 6 OPEN
through `HEAD` (round 5 findings 1 and 2); **closed by removal under D38**: no push is Low, so no push
refspec is.

## Round 6 findings and answers

Each finding of `2026-11-16-054-review-round6.md`, the decision or direction that closes it, and
where revision 9 writes the answer. **D40 is the coordinating session's**, which holds the
architecture and security decisions (`CLAUDE.md`), recorded after round 6 and not put to the owner;
so are the directions for finding 3 and the P3 notes.

| # | Round 6 | Answer | Where |
|---|---|---|---|
| 1 | P2: `ncat --unix '/Users/alice/Library/Application Support/tervin/run/daemon.sock' < frames.bin` writes into an existing pane through the daemon's ungated input handler; `--unix` is a unique prefix of `--unixsock` that ncat's `getopt_long` accepts, and FR-037 recognised only `--unixsock`, `-U` and a short cluster holding `U` | **Closed by D40**: FR-037 reads the line's text and no program's options, and `ncat` is one of seven names that ask as a whole word anywhere, so the line asks whatever its options are; it holds `daemon.sock` and the run directory too, each of which asks on its own (FR-037's third item). Observed Low at `9645c00`, directly and through `env`, `bash -c`, `find . -exec`, `xargs` and `watch` (R24); T032 holds each of the six | spec FR-037, US1 scenario 8, SC-013, D40; plan Design 2; research R24; tasks T032, T033 |
| 2 | P2: `ncat --sh-exec 'tmux send-keys -t %1 echo Space reached Enter' 127.0.0.1 8080` runs a tmux line through `/bin/sh -c`; ncat was absent from `expand`'s wrappers, so FR-037 never saw the inner segment, and its TCP relief left the line Low | **Closed by D40**: `ncat` and `tmux` each stand in the line's text as whole words, the second inside quotes, and the TCP relief for `nc` goes, so every form of the seven asks. Round 6 was right that reading (i) did not exclude this input, since the command that reaches the pane is written on the rated line; under D40 the claim's boundary is a named word on the line, and this line holds two. Observed Low at `9645c00` with the same five wrappers (R24); T032 holds the six, and `ncat --exec …` beside them | the same |
| 3 | P2: T007 said `GIT_AUTHOR_DATE=n; git push origin` is Low by D34, contradicting D38 | **Closed** as round 6 directed: T007 keeps its D34 discussion on `GIT_AUTHOR_DATE=n; git status`, a Low git command that is not a push, with the same comment, and round 4's line joins `no_push_is_low`, at High with D38's reason. D34 excepts shell state from before the line and lowers no push. A search of spec.md, plan.md and tasks.md for `git push` beside a Low expectation found no other; the one other hit, D39's row, describes round 5's input as it was rated then | tasks T007, T008 (`no_push_is_low`); this file, round 4 row 7 |
| 4 | P3: decisions recorded before round 6 had not reached FR-035, FR-037, plan Design 2, T029 and T032, and some passages still called them unsettled | Carried: `screen` is one of D40's seven names (FR-037, Design 2, T032); zsh's `printf -v` and `print -v` and `getopts` given an operand holding `[`, and an assignment whose name holds `[` (bash's `BASH_CMDS[…]` and `BASH_ALIASES[…]`, zsh's `commands[…]`), ask under FR-035, with their levels at `9645c00` (R24); the passages in spec.md FR-036, research R23 and this file that called (h), (i) or those rows unsettled now say what was decided | spec FR-035, FR-036, FR-037, US1 scenario 7, the fatigue table; plan Design 2; research R23, R24; tasks T029, T032 |
| 5 | P3: FR-027 kept "can turn a Low push into a deletion" | Replaced: configuration written by something other than git, another command on the line included, can make a Low `git fetch origin` replace local branches, as the forced mapping does (R23); the third reading's `cp x .git/config && git push origin` examples are `git fetch origin` now | spec FR-027, "How D19 is read", "What this does not read" |
| P3 | R22 should show the screen-inside-pane route and separate Tervin's AppleScript interface from System Events synthesising keyboard input | Both added to R22's table: a multiplexer run inside a pane (GNU `screen`, or `tmux` without `-CC`), and System Events keystrokes, a route outside the gate that Tervin's own scripting interface takes no part in. FR-037 names `osascript`, `screen` and `tmux` | research R22 |
| P3 | FR-027's fetch example must keep git's refusal to update the branch checked out | The promise's paragraph and FR-027 say every local branch but the one checked out (R23 checked out `work`) | spec "What a Low git line promises", FR-027 |

**Round 6 on round 5's P3 notes (its question 4)**, all P3: note 4's extension was right and lacked
the later additions (finding 4 above, carried); notes 5 to 8 were found accurate, T031's claim
limited to what it observes, "writes found" non-exhaustive as it should be, T007's
`env GIT_PAGER=cat git log` rows consistent, and the `terminal.sendText` row and the fetch
qualification right. Revision 9 changes none of them.

**Round 6's other conclusions.** It found D38 stated consistently in FR-014, FR-019's `-h`
exception, FR-020, FR-025, FR-027, the user stories, the fatigue table and T008, dry runs not
lowering it, and the wrappers and shell texts `expand` reads reaching the same push reader; no other
Low push; the remote-contacting forms kept Low fetching or listing refs and updating none on a remote,
`remote show` included; FR-027's fetch example accurate; D39's narrowing consistent across FR-027,
FR-036, the fourth reading, this file and T001 and T017, with account-level access kept apart from
per-command consent; the `tervin ctl` reading verbs building fixed read requests whose handlers write
to no pane; no Tervin-owned input endpoint beyond the daemon, tmux and ctl routes; and readings (h)
and (i) reasonable within the stated scope. Revision 9 changes none of those parts except FR-037's
reading (D40), which replaces (h).

**Earlier findings as round 6 left them, and after revision 9.** Round 5 finding 1: OPEN only through
T007's Low push, its `HEAD` spelling closed by D38; **closed** by T007's correction. Round 5 finding
2: OPEN through the same row; **closed** by it. Round 5 finding 3: CLOSED for its original inputs
outside the gate by D39 and FR-036; the claim about rated lines that name the routes, which round 6's
findings 1 and 2 defeated, is D40's now. Round 4 finding 6: OPEN only through T007; **closed** by
T007's correction, its explicit-destination spelling having closed by removal under D38.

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
  and `--help` ask, because they start the manual viewer. Since answered: (b) confirmed as D34
  after round 4, (a) confirmed after revision 5, (c) confirmed after revision 6.

After round 4 (by the coordinating session, which holds the architecture and security decisions,
`CLAUDE.md`; none put to the owner):

- **D28 decided**: `printf` leaves FR-009's list of builtins that may stand beside git; the rest of
  the list was reviewed and `cd`, `echo`, `pwd`, `true` and `false` stay, with the argument in
  spec.md FR-009.
- **D29 decided**: an unquoted `=` is plain only directly after an unquoted run of option-name
  characters that begins with `-`, never at a word's start, after an empty or any quoted piece, or
  after `=` or `:`.
- **D30 decided**: formats, date formats and sort keys are Low only as named built-ins from explicit
  lists; any `%` placeholder string asks.
- **D31 decided**: every inert configuration key or environment value that can turn on signing,
  verification or any program leaves the tables; what remains is listed with why each cannot.
- **D32 read**: D23's list includes `AUTO_MERGE`, as git-written operation state of the same kind;
  the coordinating session's reading of D23, not a new owner decision.
- **D33 decided**: push refspec sources are Low only as a plain branch name or `HEAD`, never a
  `refs/…` path or a tag.
- **D34 confirmed**: D19's fourth reading, that shell state set before the line is the person's,
  with the reason that under FR-009's whole-line rule any line that changes shell state (an alias, a
  function, an option, a variable attribute) is not Low and so asks, so such state is either the
  person's own or was approved by them.

**Put back to the coordinating session by revision 5**, each answered after it (below), and round
3's (c) after revision 6:

- (d) *How far D34's reason reaches.* It is exact for a line that runs git. On a line that runs no
  git, which 054 leaves to the general classifier except for D12's variables, an alias definition
  with `=`, a function definition and a `trap` that sets a command ask today, but `setopt`,
  `set -o`, `set -a`, `shopt -s`, `emulate`, `typeset -i`, `declare -i`, `integer`, `local -i`,
  `export -i` and `readonly -i` are Low (observed at `9645c00`, R20). Either D34 is kept with its
  reason narrowed to say so, which spec.md now does, or D12's check is extended to those builtins on
  a line with no git, which would make the reason true as recorded and is a change to how lines
  with no git are rated. **Answered after revision 5 by D36** (below).
- (e) *D33's residual.* Revision 5 reads D33 as a source alone, which closes round 4's input. A
  plain name that is not a local branch can still resolve to `refs/<name>` outside `refs/heads/` and
  `refs/tags/`, or to a remote-tracking ref, and be pushed to the same name on the remote, where git
  replaces an annotated tag with its commit (spec.md FR-014; `git push origin archive/release` with
  local `refs/archive/release`). The closures are `HEAD` alone, which makes `git push origin main`
  ask, or a plain name only where D4's lookup confirms `refs/heads/<name>`, which makes it ask until
  T027 passes and widens FR-029. FR-027's wording is not committed until one is chosen.
  **Answered after revision 5 by D35** (below).
- (f) *Revision 5's reading of D29*: the `=` of an assignment the shell reads and of `-c`'s value
  stay allowed, each after an unquoted name that begins the word, because D31 keeps both inert
  tables; `env NAME=value` asks. **Confirmed after revision 5.**
- (g) *Revision 5's removals beyond D31's words, in its direction*: `column.ui`, `core.autocrlf`, and
  the families `color.*` (but `color.ui`) and `advice.*`. **Confirmed after revision 5.**
- Still unanswered from round 3: (a) FR-009's reach, on which D34's reason rests (**confirmed after
  revision 5**), and (c) the narrowings of FR-004 and FR-011 and `help` asking, which round 4 found
  sound (**confirmed after revision 6**).

After revision 5 (by the coordinating session, which holds the architecture and security decisions,
`CLAUDE.md`; none put to the owner):

- **D29's reading confirmed** (question (f)): an unquoted `=` is plain after an option name, after a
  shell identifier in an assignment the shell reads or in `export`'s operand, and after a
  configuration key in `-c`'s value; `env NAME=value` is an argument and asks. Reason: both inert
  tables (FR-011, FR-012) need the second and third places, and each was observed reaching the
  program unchanged under the three shells (R20).
- **The removals beyond D31's list confirmed** (question (g)): `column.ui`, `core.autocrlf`, and the
  `color.*` and `advice.*` families stay off FR-012's table. Reason: each is in D31's direction, a
  key that starts a program or changes the comparison outcome 2 rests on, or a family no reviewer
  can check entry by entry, and none is needed by an everyday line.
- **FR-009's whole-line reach confirmed** (round 3's question (a)): D24 reaches every word and
  segment on a line that runs git, not only the git command's. Reason: without it round 3 finding
  2's second input moved off the git segment (`set -a; let n; git push origin`) is Low, and D34's
  recorded reason rests on it; round 4 found it "appropriate and necessary".
- **D35 decided** (question (e)): only `HEAD` is a Low push source, alone, with no destination, so
  `git push origin main` asks. Reason: a plain name can resolve outside `refs/heads/` and
  `refs/tags/` (`count_refspec_match`; `git push <remote> archive/release` replaced a remote
  annotated tag with its commit without a force, observed, R21), and the text alone cannot tell it
  from a branch, while `HEAD` is pushed to the branch it names or refused. Widening this through
  D4's lookup is a later revision, not this one. FR-027's opening sentence is now true of the
  tables for push, and its note that held the wording back is gone.
- **D36 decided** (question (d)): a builtin that sets shell state asks on every line, not only
  lines with git, extending D12: `setopt`, `unsetopt`, `set -o`/`+o`, `set -a`, `shopt`, `emulate`,
  and `typeset`, `declare`, `local`, `integer` and `export` with an attribute flag. One exception
  keeps everyday scripts Low: `set` whose only arguments are from `-e`, `-u`, `-x`, `+e`, `+u`,
  `+x`, `-o`/`+o` with `pipefail`, `errexit`, `nounset` or `xtrace`, and short clusters of those
  letters, which change control flow and tracing, not expansion or variables. Reason: an earlier
  Low line nobody approved could set the state D34 counts as the owner's; with D36, D34 keeps its
  full reason. The coordinating session asked revision 6 to check each kept form against zsh 5.9,
  bash 3.2.57 and `/bin/sh` and take out any that changes expansion, aliasing, globbing or a
  variable git reads. **Revision 6's checks** (research R21; spec.md FR-035): each kept form
  changed only the options it names, no exported name, no positional parameter and none of R19's
  plain words, the only variable that changed being zsh's `$-` or bash's `SHELLOPTS`, which git
  does not read and which reaches a child shell only when exported before the line. **`-x` and
  `-o xtrace` are taken out** (and `-eux` with them): xtrace makes the shell expand `PS4` before
  every command, and bash 3.2.57 and `/bin/sh` do so by default with command substitution and
  arithmetic, which ran `touch m` and handed the next program `GIT_CONFIG_COUNT=1`; zsh does so
  under `PROMPT_SUBST`. `PS4` is a variable a Low line with no git can set, so a Low `set -x`
  would let an unapproved line make it run. `+x` and `+o xtrace` stay, since they turn that off.
  How the "attribute flag" is read: `integer` asks in every form, its name being its attribute,
  and the other four ask with any option, `-p` included, rather than with a table of flags.

After revision 6 (by the coordinating session, which holds the architecture and security decisions,
`CLAUDE.md`; none put to the owner):

- **Revision 6's additions to D36 confirmed**: `hash -p`, `hash name=path`, an assignment to zsh's
  `commands[…]`, `functions -c`, `autoload`, `zmodload`, `enable -f`, `float`, `readonly -i`, and
  `integer` in every form. Reason: each only makes a line ask. FR-035's second list writes each by
  its program with any option or argument, as D36's own entries are written, rather than by the
  forms named here, so `disable`, and `hash`, `enable`, `functions` and `readonly` in their other
  forms, ask with them; that is the reading the confirmation was given on, and T030 builds it.
- **Relief accepted**: `set -euo pipefail`, and generally a cluster of `e` and `u` ending in `o`
  whose next argument is `pipefail`, `errexit` or `nounset`, stays Low (FR-035). Reason: R21
  observed that all three shells read `-euo pipefail` as `-e -u -o pipefail`, each of which is in
  the kept form, so the cluster changes nothing the separate forms do not. `x` stays out, as
  revision 6 found: `set -euxo pipefail` asks. Only `-euo pipefail` was run; T029's real-shell case
  runs the other spellings.
- **Round 3's (c) confirmed in so many words**: git's own options kept to `-C`, `-c`,
  `--no-pager`, `-P`, `--no-optional-locks` and `--version` (FR-004), so FR-011 loses `GIT_DIR` and
  `GIT_WORK_TREE`, and `help` and `--help` ask (FR-019). Reason: round 4 found them conservative and
  sound, and their consequences (`git --no-replace-objects log` and `git help log` ask) are
  recorded in "Round 4's notes on the readings" above.
- **D37 decided** (revision 6's variables-as-code item): D34 is scoped by where a line runs, rather
  than by listing every variable a shell or git reads as code (spec.md FR-036). Reason: the
  finding is `PS4`, `PROMPT_COMMAND`, `BASH_ENV`, `PAGER`, `EDITOR` and `VISUAL`, and the same shape
  covers `PATH`, `HOME`, `XDG_CONFIG_HOME`, `ZDOTDIR`, `DYLD_*` and `GIT_*` outside the inert table
  (git reads its configuration through `HOME` and `XDG_CONFIG_HOME`), so a list of names will not
  close. Instead: within a line, FR-009 already allows only the inert assignments beside git, so a
  line cannot set this state for its own git; across lines, state can carry only in a shell that
  persists between commands, so D34's "state set before the line is the owner's" holds where each
  command starts a fresh shell from the owner's login environment; in a persistent shell, which is
  a Tervin pane, the earlier lines are the person's own or were each consented to. The fresh-shell
  half is a promise bounded by an observation not yet made: T031 observes it per runtime with a
  real test that an `export` in one call is not visible to the next (Claude Code's Bash tool, Codex
  `exec` and app-server commands, ACP `terminal/create`, Muse), and until each is observed FR-027
  names that runtime as not yet checked and does not claim the promise for it. The
  variables-as-code issue joins #166 as tracked work outside 054's Low surface. D36 stays as built,
  as protection for persistent shells. **Whether any route lets an agent type into a persistent
  pane shell without the person's consent** was read in the code for D37 (research R22, read, not
  observed): one does, `tervin ctl send-text --submit` with External control on, and D37 does not
  cover it; a second route, ACP `terminal/create`'s `env`, falls outside D37's first point. Both
  are put to the owner below rather than decided. (After round 5 the first is D39's, below; the
  second stays the owner's.)

After round 5 (by the coordinating session, which holds the architecture and security decisions,
`CLAUDE.md`; none put to the owner):

- **D38 decided**: no push is Low. Every `git push`, with or without a refspec, `HEAD` included,
  asks, with the reason that a push changes refs on a remote Tervin cannot read. Round 5's findings
  1 and 2 show that local text cannot establish what a push updates: one rests on a weak
  abbreviation match on a `refs/remotes/HEAD` git wrote locally, the other on a remote symbolic
  branch aimed at a tag, written by the remote and invisible from here. A push also sends data off
  this machine. It supersedes D33 and D35, and round 4 finding 6 closes by removal. FR-014 and
  FR-020 lose push's Low forms, FR-027's opening sentence and the push argument are corrected
  everywhere, and making push Low through evidence of the remote is not this specification.
- **D39 decided**: the pane claim is narrowed to lines Tervin rates. A process running as the person
  outside Tervin's gate can write into a pane (the PTY daemon's socket, another tmux client on a
  control-mode pane, `tervin ctl send-text --submit` with External control on); such a process
  could run git itself, so it is outside every promise Tervin makes, not only this one. FR-036's
  third point and FR-027's pane sentence say that earlier lines in a persistent pane are the
  person's own, were consented to, or were written by a same-user process outside the gate, which
  this promise does not cover, and FR-027's wording separates account-level access from per-command
  consent. **On revision 7's `ctl send-text --submit` finding**: switching External control on is
  the owner's grant to such processes; the finding is decided and leaves the owner's list. What keeps
  D39 honest is that an agent going through the gate cannot reach those routes with a Low line: the
  coordinating session asked for failing-first tests that each route asks (T032) and for today's
  classifier to be checked first (R23), and every route but inline code was Low, which revision 8
  closes by FR-037 (above).
- **Round 5's P3 notes assigned to the tasks**, none blocking: `read` with an operand holding `[`
  and `readonly` in every form ask (FR-035, T029); T031 observes four kinds of state across
  successive calls and FR-027 claims only that, ACP's `env` being issue #200; FR-012's list
  corrected and called "the writes found"; T007's contradiction removed; R22 gains `terminal.sendText`
  bindings; fetch's storage qualified (note 8).

**Put to the coordinating session by revision 8**, each a reading in the direction of D39, as
revisions 4 to 6 put theirs:

- (h) *How broad FR-037 is.* `tmux`, `socat` and `osascript` ask in every form, `tervin ctl` with
  every verb but its reads, and `nc`, `ncat` and `netcat` with `-U`. Reason: tmux takes a unique
  prefix of a command's name, joins commands with `\;`, reads them from a file or in control mode
  from its input, and runs shell commands, so naming `send-keys` and `send` would be a list of
  spellings of the kind D24 replaced; socat's addresses reach Unix sockets and run programs; a
  script given to `osascript` can type into the focused window. The cost is that `tmux ls` asks.
- (i) *What "outside Tervin's gate" includes.* Revision 8 reads it as including a program that a
  rated line starts and whose code is not on that line (`npm test`, `python3 send.py`, `make`, each
  Low at `9645c00`, R23). The gate read the line and not the program, which can reach a pane as it
  can run git. Without this reading D39's "an agent cannot reach those routes with a Low line"
  holds only for lines that name a route, which is what FR-037 and the spec now claim.

**Answered by the coordinating session, 2026-11-16, before round 6.**

- (h) and (i) are confirmed as read. For (i), D39's claim is the narrow one: no Low line that names
  a route reaches a pane. A Low line that starts a program whose code is not on the line (`npm
  test`, `make`, `python3 send.py`) can do whatever that program does, a pane included, and this
  promise does not cover it. FR-027 must say so in those words. Whether such lines should stay Low
  is the general classifier's question (#166), not 054's.
- zsh's `printf -v`, `print -v` and `getopts` join FR-035 as P3 implementation rows, beside round 5's
  `read`. bash 4's `BASH_CMDS[…]` and `BASH_ALIASES[…]` assignments ask by the same rule (an
  assignment whose name contains `[`). T029 carries them. This only adds asks.
- GNU `screen` joins FR-037 in every form, for (h)'s reason; T032 carries it.

Round 6 found these three not yet carried into FR-035, FR-037, Design 2, T029 and T032 (its P3 4);
revision 9 carries them.

After round 6 (by the coordinating session, which holds the architecture and security decisions,
`CLAUDE.md`; none put to the owner):

- **D40 decided**: FR-037 is a rule over the line's text, not a parser of each program's options.
  A line asks when any of `tmux`, `screen`, `socat`, `osascript`, `nc`, `ncat` and `netcat` appears
  as a whole word anywhere in its text, inside quoted strings and inside the arguments of any
  program included; when `tervin` is followed by `ctl` anywhere in the text, the one exception being
  a `tervin ctl` read verb in command position, as before; and when any word contains the daemon
  socket's file name or Tervin's run directory. A whole word is bounded by the start or end of the
  text, whitespace, a quote or a shell metacharacter, so `ncat` matches inside
  `'ncat --sh-exec …'` and in `/usr/bin/ncat`. Reason: rounds 5 and 6 each turned up a spelling of
  a named route that the option reading missed, tmux's abbreviations and then ncat's `--unix`
  prefix and `--sh-exec`, and another round would find the next, such as `find -exec`, `xargs`,
  `watch` or a quoted shell text. The cost, stated in the specification: `git log --grep tmux` and
  `echo screen` ask, and FR-037's TCP relief for `nc` goes, every form of the seven asking. It
  replaces the option-level reading in FR-037, Design 2, T032 and T033, with regressions for both
  of round 6's ncat lines, directly and through `env`, `bash -c '…'`, `find . -exec`, `xargs` and
  `watch`, and `git log --grep tmux` as the false-positive row that asks, with its reason. A program
  whose own code reaches a pane while no named word is on the line stays outside, by reading (i);
  the specification says once more that this is the claim's boundary (FR-036, FR-037, "Not
  claimed").
- **Round 6 finding 3 directed**: T007's `GIT_AUTHOR_DATE=n; git push origin` becomes High under
  D38, and its D34 discussion stays on a Low git command that is not a push,
  `GIT_AUTHOR_DATE=n; git status`.
- **Round 6's P3 notes carried into the operative text**: `screen` in FR-037, Design 2 and T032;
  zsh's `printf -v`, `print -v` and `getopts`, and bash's `BASH_CMDS[…]` and `BASH_ALIASES[…]`
  assignments, in FR-035 and T029; no decision already confirmed called unsettled; FR-027's
  impossible Low-push example replaced; R22's screen-inside-pane route, and Tervin's AppleScript
  interface apart from System Events keystrokes.

**Put to the coordinating session by revision 9**, each in D40's direction, as revisions 4 to 8 put
theirs. Revision 9 builds (j) and not (k), so the specification as written asks wherever either
could.

- (j) *How revision 9 reads D40's words* (spec.md FR-037). Each only makes a line ask, as revision
  6's readings of D36 did:
  1. The text is read in two forms, as written and with every `'`, `"` and `\` removed, and a
     match in either asks. Quote removal joins `t''mux` and `tm\ux` into `tmux` before the shell
     looks the name up (`p''rintf` and `pr\intf` ran `printf` under three shells, R24), so with a
     quote as a boundary alone `t''mux send-keys -t 0 x Enter`, and `watch 't""mux …'` in a text
     `expand` does not read, would be Low lines whose text, as the shell reads it, names tmux.
     Removing a quote never joins two words the shell keeps apart.
  2. Names compare without regard to ASCII case: on macOS's default volume `SCREEN -v`,
     `/usr/bin/SCREEN -v` and `NC -h` ran `screen` and `nc` (R24), and `TMUX send-keys …` was Low.
  3. A whole word is bounded by any character that does not continue a word, the characters that do
     being ASCII letters, digits, `_`, `-` and `.`, and `/` directly after the name. This includes
     every boundary D40 names and also `/` before the name, which D40's own example `/usr/bin/ncat`
     needs, and `=`, `:`, braces and commas (`watch '{tmux,} ls'`); as in FR-005, a neighbour nobody
     listed asks.
  4. A word that begins with `-` and one or more letters or `-` and ends with a name counts, an
     option's attached value: `env -Stmux` runs `tmux`, and `env '-Stmux send-keys …'` would
     otherwise be Low in both forms.
  5. "Tervin's run directory" is the components `tervin/run`, or a component `tervin-` and sixteen
     hexadecimal digits, which are the two directories `paths::socket_dir` returns; and the
     `tervin ctl` exception is counted per occurrence, so a second `tervin … ctl` on the line, or
     one in `watch`'s text, still asks.
  The costs beyond D40's own: `rsync -anc` (4), a `/screen` path such as `vitest run ui/src/screen`
  (3), `TERM=screen` (3), and `ls` of the run directory (5) ask. The reason FR-037 gives,
  "This line names a way into a terminal session, and Tervin did not read whether it uses it.", is
  revision 9's too: revision 8's "Tervin did not read what this command sends into a terminal
  session." is untrue of `git log --grep tmux`, which FR-025 does not allow.
- (k) *Relief for Claude Code's two commit message bodies* (spec.md FR-032, FR-037). FR-037 reads
  the line as typed, so an S1 or S2 body that mentions the screen, tmux or nc asks, though such a
  body never runs (FR-033; held against the shells by SC-008). Reading the text after
  `message_bodies` has rewritten the two shapes, as FR-005's scan does, would exempt exactly those
  bodies and nothing else: a single-quoted `-m` message would still be read. Revision 9 builds
  D40's words, with the bodies read, and asks whether the relief should be taken.

**Answered by the coordinating session, 2026-11-16, before round 7.**

- (j) is confirmed as read, all five parts, with their costs. Each only makes a line ask.
- (k) is not taken in this spec. The relief would add Low surface, and this spec has converged by
  removing surface, never adding it. A commit body that names a terminal program asking is friction,
  not harm. Taking (k) is a later revision's, after this spec reaches GO, with its own review.

**Unsettled after revision 9, and who owns each.** None is a round 6 finding left open, and each
either decides no row, only makes a line ask, rests on state D34, D37 or D39 places outside what is
claimed, or is work the tasks already hold, so none is a P1 or P2 under round 7's rule.

- *(k)* (a later revision, after GO), above.
- *Programs that run a text `expand` does not read* (#166, the general classifier): `watch`,
  `script`, `flock`, `su -c`, `parallel`, `ssh` and `busybox`, and code given to an interpreter on
  its input. A route name FR-037 matches in such a text asks under D40; one the shell or a program
  assembles there (`watch 't$(true)mux …'`) is outside FR-037's claim, as the same program's
  `git push --force` is outside 054's, and stays #166's.

- *ACP `terminal/create`'s `env`* (the owner; a finding, not decided; issue #200): the `env` list an
  ACP agent passes is applied to the command it asks for, and is on no line Tervin classifies,
  which is `command` and `args` joined (`acp/mod.rs` `handle_terminal_create`). So D37's first
  point does not hold for that route: `git status` can be given `GIT_CONFIG_*` naming
  `core.fsmonitor`, or its own `HOME`, and is rated as `git status`. Read, not observed (R22); it
  predates 054, and FR-027 claims nothing for ACP until T031, whose ACP test cannot settle it.
  T031's `acp_terminal_create_applies_an_env_no_classified_line_shows` records today's behaviour.
- *T031's observations* (the build): until each runtime's test passes, FR-027 names Claude Code's
  Bash tool, Codex's `exec` and app-server commands, ACP `terminal/create` and Muse as not yet
  checked, and D34's reason is not claimed across their commands; a passing test claims the four
  kinds of state it observed and nothing wider. A failing test keeps that wording
  rather than being worked around.
- *Variables a shell or a program git starts runs as code* (#166, the general classifier): `PS4`,
  `PROMPT_COMMAND`, `BASH_ENV`, `PAGER`, `EDITOR`, `VISUAL`, `PATH`, `HOME`, `XDG_CONFIG_HOME`,
  `ZDOTDIR`, `DYLD_*` and `GIT_*` off FR-011's table, set on a line with no git. Under D37 they are
  tracked there, outside 054's Low surface, and 054 rates none of them beyond D12's (T021 adds
  them to #166).
- *D20* (the owner): whether a change the index hides with `--assume-unchanged` is protected. It
  decides no row, because every saving stash asks under D27.
- *A push made Low through evidence of the remote's refs* (not this specification): D38 leaves it
  there.

## Findings, round 4

Recorded in `docs/superpowers/plans/2026-11-16-054-review-round4.md` and answered in "Round 4
findings and answers" above.

## Findings, round 5

Recorded in `docs/superpowers/plans/2026-11-16-054-review-round5.md` and answered in "Round 5
findings and answers" above.

## Findings, round 6

Recorded in `docs/superpowers/plans/2026-11-16-054-review-round6.md` and answered in "Round 6
findings and answers" above.

## Findings, round 7

Recorded unedited in `docs/superpowers/plans/2026-11-16-054-review-round7.md`: **GO for revision 9
as the basis for tasks.md**, no P1 or P2, every carried finding CLOSED (round 4 finding 6, round 5
findings 1 and 2, round 6 findings 1 to 3). Its three P3 corrections, each carried into the
documents in the commit that opens the build:

1. *plan.md's environment row kept `env GIT_PAGER=cat git log` Low.* Split out of the Low group in
   "Tests whose claims change": it stays High under FR-005 and D29, as T007 already says.
2. *FR-027's disclosure did not qualify the `tervin ctl` read exception.* The quoted sentence now
   excepts a reading command given as the command itself, and the note after it refers to FR-037's
   whole-word matching and command-position rule.
3. *The fetch wording said git skips the branch checked out.* It refuses the whole fetch: observed
   on 2026-11-16 with git 2.54.0 under `+refs/*:refs/*` with `main` checked out ("refusing to fetch
   into branch 'refs/heads/main' checked out at …", exit 128, `other` not updated). spec.md's
   promise paragraph and FR-027 say so; R23's successful case stands, its branch checked out being
   outside the fetched destinations.

## Code review round 1 answers

`code-review-round1.md` ran against `fe24437c` and was NO-GO on seven P2s and one P3. In each P2,
the code rated a line Low where revision 9 requires asking. **The decisions below are the
coordinating session's**, which holds the architecture and security decisions (`CLAUDE.md`). They
were recorded after the code review and not put to the owner. Each closes a class rather than one
input, because this specification converged by removing surface. Each test is named as a claim, and
each was seen failing on the review's own input before its fix.

| # | Code review round 1 | The coordinating session's decision | Commit, test |
|---|---|---|---|
| 1 | P2: `git stash-list` was Low. Internal mode tables were on the same array as the subcommands, so `table()` found them as the first word | Top-level dispatch and mode-table lookup are separate. No internal name (`stash-list`, `remote-prune`, `worktree-remove` and the rest) ever qualifies a top-level command. The sixteen move to `MODES`, which only `mode_walk` reads | `3a8d12cc`; `no_mode_table_s_name_is_read_as_a_top_level_subcommand`, each of the sixteen alone and with an operand |
| 2 | P2: `env '-Sgit push origin HEAD'` was Low. An attached `-S` value was not read | Any `env` with `-S` or `--split-string` in any form asks with a not-read reason. That covers separate, attached and clustered `-S`, long with `=`, and an abbreviation. Tervin does not read split strings. The separate form is still expanded so that a finding inside keeps its level, and no line is lowered | `cda2d2cc`; `env_given_a_split_string_asks_however_the_string_is_given` |
| 3 and 4 | P2: `env '-Stervin ctl send-text --pane 1 --submit x'` and `echo tervin; tervin ctl list-panes` were Low. The `ctl` scan needed a plain boundary before `tervin`, and counted one read against an occurrence that was not one | The read exception holds only when the whole line is one simple command `tervin ctl <read verb> …` in command position, with no other segment and no other `tervin` anywhere in either text form. Any other line where `tervin` appears with `ctl` after it asks, matched with D40's attached-value reading as the seven names are, so `-Stervin` counts. `env tervin ctl list-panes` and `bash -c 'tervin ctl list-panes'`, which FR-037 kept Low, now ask; so does an assignment before the command, and a path to the binary holding `Tervin.app` | `76077787`; `a_ctl_read_verb_is_excepted_only_as_the_whole_line`, which keeps `tervin ctl list-panes` Low |
| 5 and 6 | P2: `typeset 'options[globsubst]=on'` and `print -rv 'options[globsubst]' on` were Low, and zsh 5.9 set the option from each | In any segment whose program is one of `typeset`, `declare`, `local`, `export`, `readonly`, `integer`, `float`, `print`, `printf`, `read` or `getopts`, any `[` in any word asks, whatever the options or their clustering | `de8eeb7a`; `a_bracket_in_any_word_of_a_builtin_that_can_assign_through_one_asks`, both inputs, `export 'a[x]=1'` and eight more |
| 7 | P2: with `.git/refs/heads/feature -> /outside` and `/outside/topic` holding a commit id, `git checkout feature/topic` was confirmed Low. `lstat` and the `O_NOFOLLOW` open followed every intermediate component | Walk the components of every path the lookup opens, and refuse when any intermediate component is a symlink. The supported gitdir and commondir resolution stays. Descriptor-relative opens were used, because `libc` was already the crate's dependency: from `/`, each directory is opened `O_DIRECTORY \| O_NOFOLLOW` relative to the one before, then the leaf is read by `fstatat` with `AT_SYMLINK_NOFOLLOW` or opened `O_NOFOLLOW`. The races that remain are named in `parent_without_links` and research R14: the steps walk at separate moments, and a directory moved after it was opened is read through its descriptor | `6dd3556c`; `a_link_anywhere_on_the_way_to_a_ref_or_a_path_is_not_followed`, with real links, the review's state plus a link in the work tree |
| 8 | P3: Guided described `git rm -n -- f` as a deletion | A dry-run removal is not described as a deletion, abbreviated dry-run options included, or no sentence is given (None is an answer). `rm` joins the dry-run dispatch. A listed `--no-dry-run` ends the dry run. A word that may abbreviate `--dry-run` or `--no-dry-run` adds "Tervin did not read whether this is a dry run.", under which Guided gives no sentence. No level changes | `296dff7e`; `a_dry_run_removal_is_not_described_as_a_deletion_however_its_dry_run_is_spelled` |

**Found while answering, not one of the eight, and recorded for the coordinating session.** `expand`
did not follow zsh's precommand modifiers `noglob`, `nocorrect` and `-`, so the command after one was
never a segment. `noglob git push origin main`, `nocorrect git reset --hard` and `noglob typeset
'options[globsubst]=on'` were each Low, and so was the reading at `c1a352a`. They are now followed as
`builtin` is, which only raises (`f20e0921`; `zsh_s_precommand_modifiers_are_looked_through`). The
same shape through programs that are not the shell's (`setsid`, `unbuffer`, `taskset`, or any
unknown program given `git …` as arguments) stays Low, as `foo git push origin main` is. Under
reading (i) that is a program's own behaviour, outside 054's claim and #166's to track; it is named
here so that round 2 can say whether it agrees.

**T016 after the fixes.** The changed-level list was regenerated to the same scratch path against
`296dff7e` and is byte-for-byte the list round 1 reviewed: 759 changed, 748 raised and 11 lowered,
each of the eleven one revision 9 names. No corpus line holds any of the inputs above, so none moved,
and no line became Low.

**Left open after the fixes, and decided below: assigning into zsh's special hashes with no `[`.**
Decision 5 and 6's rule reads a `[`. These were run under zsh 5.9 on 2026-11-17 and each set state,
and each is Low at `b3361740`:

- `echo 'globsubst on' | read -A options` turned `globsubst` on.
- `echo 'git /tmp/x' | read -A commands` hashed `git` to `/tmp/x`.
- `let 'commands[git]=1'` hashed `git` to `./1`, which a later `git` then ran from the current
  directory. `let` is not one of the eleven builtins, though the word holds a `[`.

`set -A commands …` asks already (FR-035's `set` rule), and so does `(( commands[git]=1 ))`. The
first two are what FR-035's third list keeps Low on purpose: "`read` into a plain name sets a
variable's value, which D34's reason never named". The names zsh gives its state (`options`,
`commands`, `functions`, `aliases` and the rest) make that sentence untrue for them. Neither is
fixed here, because closing them needs a rule over names, or over `read`'s options, that revision 9
does not state. One candidate rule: in the segments of the eleven builtins and `let`, a word naming
one of zsh's special hashes, or bash's `BASH_CMDS` or `BASH_ALIASES`, asks.

**The coordinating session's decisions on the two items above**, recorded after code review round 1
and before round 2, and not put to the owner. Each only makes a line ask.

| Item | The coordinating session's decision, and why | Commit, test |
|---|---|---|
| The precommand modifiers (`f20e0921`) | **Kept.** zsh's `noglob`, `nocorrect` and `-` are followed as `builtin` is. Following them can only raise a level, and the command after one is the shell's own. Program wrappers (`setsid`, `unbuffer`, `taskset`, an unknown `foo git …`) stay outside 054's claim under reading (i): each is a program whose code is not on the line, and #166 owns the general classifier | `f20e0921`; `zsh_s_precommand_modifiers_are_looked_through` |
| The three residuals | **Closed by a closed list.** `let` joins `SUBSCRIPT_BUILTINS`, which are twelve. In a segment of any of the twelve, a word asks when it is, or begins before `[` or `=` with, one of: every parameter of zsh's zsh/parameter and zsh/mapfile modules (thirty-four, FR-035's third list names each), and bash's `BASH_CMDS`, `BASH_ALIASES`, `BASH_ENV` and `ENV`. A fixed, documented list and not an open one, because the two modules define the zsh names; a `read` into any other name stays Low, as FR-035 intends. The zsh names were checked against `man zshmodules` and against `zmodload -Fl` in zsh 5.9: every name the manual documents was already on the list, so none was added (R25, which also records that `+=` assigns as `=` does, so the name is read before a `+=` too) | `570e8977`; `a_word_naming_a_parameter_the_shell_keeps_its_state_in_asks_in_an_assigning_builtin`, the three residuals and nine more each seen Low first, with `while read line; do echo "$line"; done < f` and `read -A arr` held Low; `reading_an_array_into_zsh_s_options_turns_an_option_on`, the premise in real zsh 5.9 |

**T016 after the closed list.** Regenerated at `570e8977` to the same scratch path: byte-for-byte the
list above, 759 changed, 748 raised and 11 lowered, with the same counts by rule. No corpus line's
level moved, and no line became Low.

**Found while answering, Low at `570e8977`, and named for round 2.** An attached `-v` value is not a
word of its own, so the list does not see it. Two such lines set what they name (R25):
`print -vdirstack /tmp` set zsh's directory stack, and `printf -vBASH_ENV %s /tmp/x` changed an
exported `BASH_ENV` in bash 3.2.57. The second has the effect of `BASH_ENV=/tmp/x`, which D37 leaves
Low and places with #166. Into one of the hashes, the attached form sets nothing: `print -voptions
'globsubst on'` failed with "attempt to set slice of associative array". Neither is fixed here,
because the decision reads words and does not read option values.

**The coordinating session's decision on the attached values**, recorded before code review round 2
and not put to the owner. It only makes a line ask.

| Item | The coordinating session's decision, and why | Commit, test |
|---|---|---|
| `print -vdirstack /tmp` and `printf -vBASH_ENV %s /tmp/x` | **Closed by applying reading (j)(4)'s attached-value rule to `STATE_PARAMETERS`.** In a segment of any of the twelve builtins, a word that begins with `-` followed by one or more ASCII letters asks when what follows those letters is one of the thirty-eight names, or begins with one before `[`, `=`, `+=` or the end. Why: an option's attached value names a variable exactly as a separate word does (`-vNAME`), and (j)(4) already reads attached values this way for D40's names. Which letter takes the value is not read, so the name may follow any of the letters, as (j)(4)'s does. A name matches whole, never as part of a longer identifier: `export NODE_ENV=test`, `read -A options_saved` and `let x=1` stay Low. The cost is a cluster whose letters end in a listed name (`printf -vmyENV %s x`) | `10e41bd3`; `an_option_s_attached_value_naming_a_state_parameter_asks_as_the_separate_word_does`, the two lines seen Low first, with `print -rvoptions[x] y` and `printf -v BASH_CMDS[git] %s /tmp/x`, which asked before and after through the bracket rule, and the three Low lines held; `an_attached_value_names_a_state_parameter_without_the_bracket_rule`, the name rule alone on `-rvoptions[x]`, seen failing first |

**T016 after the attached-value rule.** Regenerated at `10e41bd3` to the same scratch path:
byte-for-byte the list above, 759 changed, 748 raised and 11 lowered, with the same counts by rule.
No corpus line's level moved, and no line became Low.

## Code review round 2 answers

`code-review-round2.md` ran against `19860714` and was NO-GO: round 1's eight findings CLOSED, four
new P2s in which the code rated a line Low where revision 9 requires asking, and one P3. **The
decisions below are the coordinating session's**, recorded as its own after the code review and not
put to the owner. Rounds 1 and 2 each found another builtin, or another spelling inside one, that
assigns to zsh's special parameters (`typeset`, `print -rv`, `read -A`, `let`, `read -A
'commands?prompt'`, `zstyle -a`), and a list of the builtins that can assign does not close; this
specification has converged each time by turning such a list around into the small set that cannot
do the thing, and decisions 1 and 2 do that. Each only makes a line ask, or, for the P3, removes a
sentence. Each test is named as a claim and was seen failing on the review's own input before its fix
(the scratchpad's `054r3/logs/red-first.log`).

| # | Code review round 2 | The coordinating session's decision, and why | Commit, test |
|---|---|---|---|
| 1 | P2: `env -iu UNUSED_NAME '-Sgit push origin HEAD'` was Low. `env_splits` knew value-taking options only as exact words, so `-iu`'s value was read as the program and the attached split string was never seen | **Any `env` given a word of its own that begins with `-` asks**, with a not-read reason; only `env NAME=value … program …` with plain assignments is read through. Tervin does not read `env`'s options: a scan of them has to know which take a value, in which clusters and abbreviations, for BSD's and GNU's `env`, which is the reading that failed. The first of `env`'s words that is neither an assignment nor a redirection is its program or an option, so that word is the one read. `env_splits` goes; a split string given as a word of its own is still expanded and keeps its reason, so no finding in it loses its level. The reason, "Tervin did not read what `env` makes of a word that begins with `-`.", is said of the word because after an assignment (`env FOO=1 -i git status`) the word is the program and no option (FR-025) | `db3ca4b6`, `27071353` (the reason's wording); `env_given_any_option_asks_and_only_plain_assignments_are_read_through`, the review's input, `env -i git status`, `env -u S git status`, `env -- git status`, `env 2>/dev/null -i git status`, `env FOO=1 -i git status` and `nice env -i git status`, with `env`, `env git status` and `env NODE_ENV=test npm test` held Low; `env_given_a_split_string_asks_however_the_string_is_given` now names this reason for its nine lines, and `env -u S git status`, which it held Low, asks |
| 2 and 3 | P2: in zsh 5.9, `echo 'git /tmp/x' \| read -A 'commands?prompt'` (`?prompt` is `read`'s prompt) and `zstyle :x y git /tmp/x; zstyle -a :x y commands` each replaced the command hash, and each was Low: the name matched only whole or before `[` or `=`, and `zstyle` is none of the twelve | **The name rule reads every builtin but the eight that cannot assign.** In a segment whose program is a builtin or reserved word of zsh 5.9 or bash 3.2.57, as FR-026's captured fixture lists them (`tests/fixtures/shells/zsh-5.9.txt` and `bash-3.2.57.txt`, from `${(k)builtins} ${(k)reswords}` and `enable -a; compgen -k`; it holds `zstyle`), other than `echo`, `pwd`, `true`, `false`, `cd`, `test`, `[` and `:`, a word asks when one of the thirty-eight `STATE_PARAMETERS` stands in it bounded: no ASCII letter, digit or `_` directly beside it, or the word's start or end; reading (j)(4)'s attached value after `-` and letters still counts. The eight were each read in the zsh 5.9 and bash 3.2.57 manuals and none was dropped: none assigns a variable a word names; `:`'s manual entry notes that argument expansion can set parameters, which is expansion, done for every command (below); `test` and `[` compare integers and did not evaluate `x=5` in either shell, where `[[ x=5 -eq 5 ]]` did; `cd` is D36's (R25). Reserved words stay in scope, because `[[ 'commands[git]=1' -eq 1 ]]` set the hash through arithmetic and `for` assigns its name. A control word `expand` looks through (`if`, `then`, `do`, `while` and the rest of `CONTROL_WORDS`) is not read itself, since its command is a segment of its own and read there, so `while true; do echo history; done` keeps its level. The twelve-builtin `[` rule is unchanged. **The cost:** a builtin line naming one of these words asks: `type history`, `whence commands`, `unset history`, and `alias commands=ls`, which asked already as an alias definition | `d1125ec6`; `a_state_parameter_named_in_any_word_of_a_builtin_that_can_assign_asks`, both inputs, `builtin read -A 'commands?prompt'`, `zstyle -a :x y options`, `vared commands`, `zparseopts -A commands a`, `[[ 'commands[git]=1' -eq 1 ]]`, `for options in x; do :; done`, `type history` and `alias commands=ls`, with the eight, `export NODE_ENV=test`, `read -A options_saved`, `while read line; do echo "$line"; done < f`, `while true; do echo history; done`, `echo history`, `cd history`, `history` and `functions` held Low; `an_attached_value_names_a_state_parameter_without_the_bracket_rule` now holds `--options` and `commands?prompt` as names; `zstyle_given_commands_replaces_the_command_hash`, the premise in real zsh 5.9, with `zstyle -a :x y arr` as the case that can fail |
| 4 | P2: `X='[' printf x` was Low. The parser keeps an assignment before the program in `seg.env`, and the rule read only the arguments | **Both rules read every word of the segment, the assignment-prefix words included**, each as the `NAME=value` it was written as | `35370597`; `an_assignment_before_a_builtin_is_one_of_the_words_its_rules_read`, the review's input, `X='a[1]' read y` and `X=commands zstyle -a :x y z`, with `X=1 printf x` and `X=1 read y` held Low |
| 5 | P3: `git prune -nv` and `git prune --dry` were High, as required, and Guided said "Deletes commits and files that no branch, tag or reflog holds." The off-table arm saw only the exact `-n` and `--dry-run` | **No sentence** (None is an answer). A word before any `--` that is a short cluster holding `n`, or a long word that may abbreviate `--dry-run` or `--no-dry-run`, adds "Tervin did not read whether this is a dry run.", under which Guided gives none, as round 1's finding 8 did on the tables. The finding and the level stay | `0a450b88`; `a_prune_that_may_be_a_dry_run_is_not_described_as_a_deletion`, both inputs, `git prune -vn` and `git prune --dry-r --expire=now`, with `git prune` and `git prune -v --expire=now` keeping the deletion sentence |

**T016 after the answers.** Regenerated at `27071353` to the same scratch path: byte-for-byte the list
above, 759 changed, 748 raised and 11 lowered, with the same counts by rule (`execution.unread` 723,
`git.branch_overwrite` 17, `git.branch_delete` 5, `git.rm_worktree` 3, `git.resolution_discard` 2,
`git.push_delete` 1, `git.worktree_prune` 1, `git.worktree_remove` 1, and 6 the floor decided). No
count moved, and no line became Low. The whole corpus, git lines and the rest, was also rated before
the first commit and after the last with a test probe that was not committed: no line's level moved,
so no corpus line holds one of the round's inputs or pays one of the costs above.

**Found while answering, Low at `27071353`, and outside the decisions above; recorded for the
coordinating session.** zsh's parameter expansion assigns in the words of any command, a builtin or
not, and FR-035's rules read builtins: `ls ${options[globsubst]::=on}` turned `globsubst` on in zsh
5.9, and `ls ${commands[git]::=/usr/bin/printf}` and `: ${commands[git]::=/usr/bin/printf}` each made
a later `git status` run `printf` (R25). Each sets what FR-035 names, an option or the command hash, on
a line with no git, where FR-005's refusal of `$` does not apply; `:` stays among the eight because
the builtin does nothing and the expansion is the shell's, the same for `ls`. A zsh glob qualifier
runs code the same way, `ls *(e:'…':)`, and `ls *(e:'rm -rf /tmp/nothing-here':)` is Low too, which
makes it the general classifier's question (#166), as code `expand` does not read is. Not changed here,
because closing them needs a rule over expansions that the decisions do not state. One candidate, in
the direction of decision 2: on every line, a word holding `$` in which one of the thirty-eight names
stands bounded asks, whatever the program; its cost is a line that only reads one (`echo
$history`).

**The coordinating session's decisions on expansions that assign**, recorded after code review round 2
and before round 3, and not put to the owner. Each only makes a line ask. Each test is named as a claim
and was seen failing on the decision's own inputs before its rule was written (the scratchpad's
`054r3x/logs/red-first.log` and `red-first-2.log`). **Round 3 is the last round of this code review:**
the owner and the coordinating session agreed a cap of three review rounds per surface, and anything
round 3 still finds that sits in the general classifier goes to #166 as an issue, not into another
round.

| Item | The coordinating session's decision, and why | Commit, test |
|---|---|---|
| The record above: `ls ${options[globsubst]::=on}`, `ls ${commands[git]::=/usr/bin/printf}` and `: ${commands[git]::=…}` | **An expansion that can assign asks, on every line.** The assigning is done by the shell's expansion, not by the command, so the rule cannot be scoped to builtins (which is also why `:` can stay among decision 2's eight: the builtin does nothing). The line's text asks when it holds a `${…}` with `=`, `:=` or `::=` after its parameter, with any flags before the name (`${(P)x::=v}`), or an arithmetic expansion `$((…))` or `$[…]`, or an arithmetic command `((…))`, whose body has an assignment operator: `=` that is not part of `==`, `!=`, `<=` or `>=`, a compound one (`+=` to `\|=`, `<<=`, `>>=`), `++` or `--`. It reads the text as written and with quotes removed, as D40 does (reading (j)). Asking on a single-quoted `'${x:=1}'`, which does not expand, is an accepted cost. The stated costs: `echo ${X:=default}` and `echo $((n++))` ask, while `echo ${X:-default}` and `echo $((1+2))` stay Low | `bfeccc79`; `an_expansion_that_can_assign_asks_whatever_command_holds_it`, the round's three inputs, `ls ${BASH_ENV:=/tmp/x}` and `ls $((GIT_CONFIG_COUNT=1))` seen Low first; `an_assigning_expansion_in_ls_s_words_sets_bash_env`, the premise in bash 3.2.57 |
| Found while building the first: a subscript, an offset and a zsh flag's argument are arithmetic. `ls ${a[commands[git]=1]}`, `ls ${x: commands[git]=1}`, `ls ${(l:commands[git]=1:)x}` and zsh's unbraced `ls $a[commands[git]=1]` each set zsh 5.9's command hash and were Low under the first rule (R25) | **The arithmetic operators ask anywhere in a `${…}` body or a `$name[…]` subscript**, the body ending at the matching `}` or `]`. Raise-only, and it reads no part of the body as one kind or another, which is the form-by-form reading this specification has replaced each time. zsh refused a `}` as a flag's delimiter with a parse error, so the brace bounds the body. The stated costs: `${x#*=}`, `${x/=/-}`, `${x:-a=b}`, `${1#--}` and zsh's `${=x}` ask; `${X:-default}` stays Low | `bfeccc79` (the same rule); the same test, those four inputs seen Low first, and the costs held as asking |
| Found while building the first: arithmetic evaluates a name's value as an expression. After a Low `n='commands[git]=1'`, zsh 5.9's `echo $((n))`, `echo ${a[n]}`, `let n` and `[[ n -eq 1 ]]` each set the command hash, with no assignment spelled on that line (R25) | **Closed at the line that stores the expression, not at the arithmetic**: an assignment, on its own or before a program (`env`'s included), on any line, whose value names one of the thirty-eight `STATE_PARAMETERS` bounded, asks with FR-035's reason. Across lines D37 covers the rest: an agent's commands do not share a shell (T031 observed), and a persistent pane's earlier lines are the person's own or consented to. Within one line the value rule closes it. The stated cost: `msg='run these commands'` asks. `n='GIT_CONFIG_COUNT=1'` stays Low, as FR-035 says, because `GIT_*` is none of the thirty-eight and its export is D34's | `04601538`; `an_assignment_whose_value_names_a_state_parameter_asks`, `n='commands[git]=1'` seen Low first, with `n='GIT_CONFIG_COUNT=1'`, `n=commands_saved` and `msg='fix the gate'` held Low |
| The record above: a zsh glob qualifier runs code (`ls *(e:'…':)`) | **Not 054's.** On a git line it asks already, because the reader takes plain literal words only (D24). On a line without git it is code `expand` does not read, the general classifier's question: issue **#224**, "A Low line that runs code", which gives the observed input (`ls *(e:'touch ran':)` created `ran` in zsh 5.9) and refers to #166 | `3f1daa0f`; `a_glob_qualifier_that_runs_code_asks_on_a_git_line`, `git status *(e:'true':)`, a guard true on arrival |

**T016 after the decisions.** Regenerated at `3f1daa0f` to the same scratch path: byte-for-byte the list
above, 759 changed, 748 raised and 11 lowered, with the same counts by rule. A probe over all 22,248
lines of the corpus and the added cases (not committed) found 13 lines either new rule matches, each a
git line holding `$` that FR-005 already rated High (`git gc ${p:---prune=now}`, `git reset ${m:---hard}
HEAD~1` and their kin), so no line's level moved and no line became Low. The owner approved the list on
2026-11-17 ("Approve all 11"), and it is now committed (tasks.md T016).

**Found while answering, Low after the decisions, and for round 3 to place.** The value rule reads the
value as written. A value built by expansion on the same line names no listed parameter there:
`a=comm; n="${a}ands[git]=1"; echo $((n))` set zsh 5.9's command hash and is Low, as is an expression
read from input, `read n < f; echo $((n))` with `f` holding `commands[git]=1` (R25). Under the cap
above, if round 3 places either in the general classifier it goes to #166 as an issue.

**Found during the gates, and fixed.** The expansion rule's first scan (`bfeccc79`) read each body
from its opener to the balancing bracket, or to the end of an unbalanced text. That is quadratic: on
the 10^6 `(` of `opening_subshells_is_linear_in_the_line` it took some 10^12 steps, and the
coordinating session stopped the crate's unit tests after two hours, CPU-bound. `29ac658d` reads each
byte once. Each bracket kind keeps its depth and a stack of the depths its open bodies began at. The
per-parameter parse goes, because the operator scan already covers `=`, `:=` and `::=` anywhere in a
`${…}`. Its one form of its own, `${x==v}`, is kept by counting `==` while a `${…}` is open. That adds
a cost FR-035 now states: `==` anywhere inside a `${…}` asks, and no corpus line holds one.
`the_expansion_scan_returns_on_a_million_openers` bounds the classifier at 300 s on 10^6 of each
opener. It was seen failing against the quadratic scan and passes in about 4 s. A probe (not
committed) ran every one of the 22,248 corpus lines and added cases through `classify` within a 10 s
limit per line; the slowest took 2.7 ms.

## Code review round 3 answers

`code-review-round3.md` ran against `91415ab0` and was NO-GO: round 2's five findings CLOSED, and
four P2s in which the code rated a line Low where revision 9 requires asking. **Round 3 was the last
round of this code review**, under the cap of three rounds per surface that the owner and the
coordinating session agreed (above). **The decisions below are the coordinating session's, under
that cap**: recorded as its own after the code review, not put to the owner, and not reviewed again,
because there is no round 4. Each closes a class, follows the reviewer's input, and only makes a line
ask. Each test is named as a claim and was seen failing on the review's own input before its fix (the
coordinating session's scratchpad, `054r4/logs/red-*.log`).

| # | Code review round 3 | The coordinating session's decision, and why | Commit, test |
|---|---|---|---|
| 1 | P2: `env A-B=1 git push origin HEAD` was Low. `take_prefix` took only ASCII-identifier names, so `A-B=1` was read as `env`'s program and git was never read; macOS `env` sets it and runs `git` | **For `env`'s reading, a word that does not begin with `-` and contains `=` is an assignment, whatever its name's characters.** `env_given_an_option` and `child_of` under an `env` parent read assignments that way; the shell's own assignments before a program are read as before | `e5a364ad`; `env_reads_any_word_holding_an_equals_sign_before_its_program_as_an_assignment`, the review's input, `env 'a b=1' …`, `env A=1 B.C=2 …` and `nice env A-B=1 …`, each asking with the push reason, and `env A-B=1 -i git status` asking with the option reason |
| 2 | P2: after `echo x \| read -A a`, `test -v 'a[commands[git]=1]'` and `[ -v 'a[commands[git]=1]' ]` set zsh 5.9's command hash and were Low. `-v` evaluates an existing array's subscript; `test` and `[` were in `CANNOT_ASSIGN` and not in `SUBSCRIPT_BUILTINS` | **`test` and `[` leave `CANNOT_ASSIGN`, now six, and join `SUBSCRIPT_BUILTINS`, now fourteen:** a `[` in any operand word asks, and the state-parameter name rule reads them. The program word is not one of the words read, and the closing `]` of `[` holds no `[`. Research R25's premise, that they compare integers and so cannot assign, is corrected with the observation. **The cost:** `[ -n "$a[1]" ]`, `test -n options` and `[ -n options ]` ask; `[ -f x ]`, `test -n "$y"`, `[ "$x" = y ]` and `test -d .git` stay Low | `bcf9c9b8`; `test_and_its_bracket_form_assign_through_a_subscript_so_a_bracket_in_an_operand_asks`. `a_state_parameter_named_in_any_word_of_a_builtin_that_can_assign_asks` no longer holds `test -n options` and `[ -n options ]` Low |
| 3 | P2: `echo $?[commands[git]=1]` was Low, and so were `$#[…]`, `$*[…]`, `$@[…]` and `$-[…]`. The scan opened a subscript only after `$` and an alphanumeric name | **A `$`, one special-parameter character (`?`, `#`, `*`, `@`, `-`, `$`, `!`, `0` to `9`) and then `[` open a subscript body, as `$name[` does.** The scan keeps the index just after the last `$`, which expresses the two existing openers as well, so it still reads each byte once | `e7598fd2`; `a_special_parameter_s_subscript_is_arithmetic_as_a_name_s_is`, the five spellings and `$![…]` seen Low first (`$$[…]` and `$0[…]` asked already), with `echo $?[1]` held Low |
| 4 | P2: `unset x; echo $[ ${x:+]} + (commands[git]=1) ]` was Low. Each bracket kind had its own stack, so the `]` inside `${x:+]}` closed the `$[` body around it | **Once a body is open, every bracket of every kind goes on one stack: a `]` closes only a `[`, a `}` only a `{`, and a closer that does not match the top asks**, because the shell's own matching is not modelled there. Its reason is its own, "Tervin did not read where an expansion or arithmetic on this line ends.", since such a line need spell no assignment. Outside every body nothing is kept, as before. The scan is still one pass: `the_expansion_scan_returns_on_a_million_openers` ran in 1.37 s and 1.39 s, against 1.53 s and 1.60 s before. **The cost:** `echo ${x:-]}`, `echo ${x%)}` and `echo $a[${x:-]}]` ask; `echo ${(s:):)x::=v}`, whose `)` is a flag's delimiter, asked already and now gives the new reason; and the last line of `an_awk_program_is_scanned_once_however_long_it_is` (`x=` and 10^6 `(` in an awk program), which was below High, now asks for its bounds and for nothing else, which that test now states | `b7dca167`; `a_bracket_inside_a_nested_expansion_does_not_end_the_body_around_it`, the review's input in both forms and `echo $(( ${x:-)} + (i=1) ))`, with `echo $[ ${x:-1} + 2 ]`, `echo ${x:-$(date)}`, `echo ${x:-{a,b}}`, `echo ${x%[0-9]}` and `echo ] ) }` held Low |

**Found while answering, outside the four decisions, and fixed raise-only in a commit of its own for
the coordinating session to keep or drop.** zsh reads `#`, `+`, `^`, `=` and `~` after `$` as flags on
the name after them, and the subscript is still arithmetic: after `a=(x)`, `echo
$#a[commands[git]=1]`, `$+a[…]`, `$^a[…]`, `$=a[…]`, `$~a[…]`, `$^^a[…]` and `$#?[…]` each set zsh
5.9's command hash (R25), and each was Low after decision 3. The scan's index after the last `$` now
also moves past a run of those five characters, so a name or a special parameter after them opens a
subscript as it does straight after `$` (`86f22427`;
`a_subscript_after_zsh_s_unbraced_flags_is_arithmetic_as_a_name_s_is`, seen failing first, with `echo
$#a[1]` held Low). Not changed, because zsh 5.9 did not evaluate it: a second unbraced subscript,
`$a[1][…]`, which it globbed as a pattern (R25).

**Placed by round 3 and not changed here.** The two residuals recorded after round 2, `a=comm;
n="${a}ands[git]=1"; echo $((n))` and `read n < f; echo $((n))`, belong to the general classifier,
in issues linked to #166, as round 3 placed them. No issue was filed with these answers; they were
filed on 2026-11-19 as #233 and #234.

**T016 after the answers.** Regenerated at `86f22427` to the coordinating session's scratchpad
(`054r4/changed-regenerated.tsv`): byte-for-byte the committed
`crates/rules-engine/tests/fixtures/054/changed.tsv` (SHA-256 `49d2d3e0…a1505`), 759 changed, 748
raised and 11 lowered, with the same counts by rule and the same eleven lowered lines; the list is
unchanged, so no new fixture was committed. A probe over all 22,248 lines of the corpus and the added
cases (not committed), rated at `ca7a2faa`, after the four decisions and after the flag forms, found no
line whose level or reasons changed: no line became Low, and none pays one of the costs above.
