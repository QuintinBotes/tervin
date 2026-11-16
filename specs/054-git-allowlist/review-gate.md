# Review gate: git as an allowlist

**Status**: round 1 ran on 2026-11-16 against `8972c0a` and returned **NO-GO** on thirteen findings
(`docs/superpowers/plans/2026-11-16-054-review-round1.md`, recorded unedited). Revision 2 of the
documents answers each, in "Round 1 findings and answers" below. After round 1 the owner confirmed
D18 and decided D19, the promise a Low git line makes (spec.md "What a Low git line promises"); D20
follows from D19 and awaits the owner. **Round 2 has not been requested.** The owner runs it, as
round 1 was run, with
`codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-054-review-brief-round2.txt`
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
where marked). Every observation was made in a scratch directory with git 2.54.0, zsh 5.9 and bash
3.2.57 on macOS.

## The promise under review (D19)

A Low git line never (1) deletes or rewrites remote history or refs; (2) loses uncommitted changes to
tracked files; (3) loses commits or refs git cannot recover from its reflog; (4) runs a program that
is not on the line (hooks configured by the repository's owner excepted, as now). Not protected, and
said so: ignored or untracked files overwritten or removed by checkout, switch, merge or stash
cleanup, and git's own automatic maintenance (`gc --auto`, auto-maintenance, worktree pruning, reflog
expiry by its configured age). spec.md records three readings of it that are the specification's and
await the owner: configuration, and what configuration runs, are the owner's as hooks are; and
repository files git did not write are not read.

## What D4, D14 and round 1 add to the protected surface

- **D4 changes the rules engine's inputs.** Today a verdict is a function of the line and the `cwd`
  string, and `classify`'s doc comment says nothing is read from disk. D4 adds `classify_in` and
  `inspect_in`, whose verdict also depends on the repository's ref files and one `lstat` of the work
  tree at the moment of rating, and on two pieces of evidence the caller supplies: the directory, and
  that the environment sets none of `GIT_DIR`, `GIT_WORK_TREE`, `GIT_COMMON_DIR`, `GIT_INDEX_FILE`
  (FR-028 to FR-031; round 1 finding 9). `classify` and `inspect` keep the old contract. The Claude
  Code hook client gains one report, which of those four names are set in its own environment, and
  only after T027's observations; the strip gets no lookup in 054. The lookup starts no process,
  writes nothing, opens files non-blocking and refuses anything but a regular file, reads git's
  path files whole as git does, walks the physical directory, and gives up after 100 ms.
- **D14 and D18 change what the splitter reads and what the floor is given.** The shapes are
  recognised only after a context walk refuses comments, earlier here-documents, continuations and
  quoting the splitter does not follow (round 1 finding 1), and the shells themselves are run over
  every rewritten line and near-miss in the tests. D18 is confirmed: the rewrite is the floor's only
  exception.
- **Unchanged:** policy, approvals, audit, the ledger's seal, the SQLite schema, the IPC command
  surface (its commands keep their signatures; `command_inspect` keeps calling `inspect`) and the
  shell-integration hooks.

## What decides GO in round 2

A new finding is **P1 or P2 only if it is a git command line the specification rates Low that does
not keep one of D19's four protected outcomes, given with a concrete input**: the line, the repository or
environment state it runs on, and what is lost or run. Everything else is P3 and goes to the tasks:
a reason that could be truer, a table entry stricter than it needs to be, a citation that drifted,
a test the tasks should add, a consequence of a decision. A round 1 finding reported OPEN is
classified by the same rule. A finding that depends on one of the specification's three readings of
D19 (configuration, what configuration runs, repository files git did not write) is reported as a
finding against that reading, so the owner can decide it, at the level the reviewer thinks the
reading deserves.

## Round 1 findings and answers

Each finding of `2026-11-16-054-review-round1.md`, the owner's or the coordinating session's direction
where there was one, and where revision 2 answers it.

| # | Round 1 | Answer under D19 | Where |
|---|---|---|---|
| 1 | P1: S2 recognised after a `#` that begins a comment, dropping `rm -rf work` | The recogniser walks the context first and recognises nothing after an unquoted `#`, another `<<`, a backslash-newline, `$'`, a backtick, `$((` or `((`, or an open quote at the introducer; any uncertain context is not recognised. Reproduced with `touch` under four invocations: zsh `-c`, bash and `/bin/sh` ran it, interactive zsh did not, so the reading depends on shell options. Tests run the real shells over every rewritten line and near-miss | spec FR-032, FR-033, SC-008; research R16; plan Design 10; tasks T024, T026 |
| 2 | P2: a push source of forty `0`s deletes a remote ref | A source of exactly 40 or 64 `0`s, or one holding an expansion whose literal characters are all `0`s, is the deletion finding, Critical. Observed. A ref file holding forty `0`s does the same for any branch source; that is a repository file git did not write, recorded as one of D19's readings, and the lookup refuses such a ref | spec FR-014, D19's readings; research R9; tasks T008 |
| 3 | P2: assignments inside a commit message's expansions export configuration a later push reads | The free-text exemption covers literal text only. An expansion inside a message is scanned like any other text: assignment targets, command and arithmetic substitutions count, and zsh's `(P)` and arithmetic assignment through an expanded name are indirect. `set -a` export observed in both shells | spec FR-010, US1 scenario 7; plan Design 2; research R17; tasks T007 |
| 4 | P2: confirmed checkout, `switch` and `merge --ff-only` overwrite ignored files | Not protected under D19, said so in `SECURITY.md` and on screen; the lookup-confirmed forms stay Low. R13's conclusion and FR-031's "two later events" corrected: a confirmed switch overwrites ignored files with no later event | spec FR-020 (switch, checkout, merge), FR-027, FR-031; research R13 |
| 5 | P2: `git checkout '@{-1}'` restores a file of that name when no earlier branch resolves | `-` and `@{-N}` ask with a not-read reason; observed for both. `<name> --` stays Low | spec FR-016, FR-029; research R13; tasks T008, T023 |
| 6 | P2: `git stash push` deletes untracked obstructing content | Untracked content is not protected; said so. Checked whether any stash form loses a tracked file's uncommitted change: every saving form whose cleanup is `reset --hard`, or `-k`'s checkout, loses a change hidden by `--assume-unchanged` (observed for five forms; `--skip-worktree` kept by all). Under D20's default those forms ask (`git.stash_reset`); `--staged`, `-p`, and a pathspec without `-k` stay Low | spec FR-020 (stash), D20; research R17; tasks T008 |
| 7 | P2: `git rm` without `-f` removes an unstaged conflict resolution | Removal from the work tree asks (`git.rm_worktree`); `--cached` and a dry run stay Low. Observed | spec FR-020 (rm); research R17; tasks T008 |
| 8 | P2: `git rebase --continue` runs `exec` lines from a to-do list the line does not show | Asks, not read. `cherry-pick` and `revert --continue` stay Low: their sequencer refuses any line but their own | spec FR-020 (rebase, cherry-pick); research R17; tasks T008 |
| 9 | P2: the right directory does not establish the repository git uses (`GIT_DIR` already exported) | The lookup is consulted only with caller evidence that the environment sets none of `GIT_DIR`, `GIT_WORK_TREE`, `GIT_COMMON_DIR`, `GIT_INDEX_FILE`. The strip has no record of a pane's environment, so it gets no lookup in 054; the hook client reports the four names' presence, used only after T027 observes inheritance and that exports do not persist between calls. Without evidence the checkout asks | spec FR-028, FR-029; plan Design 9; tasks T022, T023, T027 |
| 10 | P2: the lookup read the first line of `.git` and `commondir`; git reads the whole file | Git's grammar: strip trailing CR and LF, take the rest; a CR, LF or NUL left in it, or nothing, is not confirmed. Real-repository tests compare with `git rev-parse --git-dir` | spec FR-030; research R14; tasks T022 |
| 11 | P2: four Guided reasons describe effects their lines do not have | Reasons derive from the resolved operation and the dry run: fetch and push mirrors are separate rules; a finding under a dry run keeps its level and takes "A dry run, rated as the command it rehearses.", which Guided does not draw; `mv -f` and `tag -f` say "if there is one"; `remote remove` and `worktree prune` get their own reasons. Otherwise `None` | spec FR-020, FR-025; plan Design 3, Design 5; tasks T008, T010 |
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

## Decisions recorded after round 1

- **D18 confirmed** on 2026-11-16 by the owner, through the coordinating session: the floor may read a
  line with a recognised commit message body replaced, for exactly the recognised shapes; nothing else
  may rate below `c1a352a`.
- **D19 decided** on 2026-11-16 by the owner, through the coordinating session: the promise above.
  The specification's three readings of it await the owner's confirmation.
- **D20 awaits the owner**: whether a change the index hides with `--assume-unchanged` is protected.
  The default (protected) makes the plain `git stash` ask.

## Findings, round 2

None yet. Round 2 has not run.
