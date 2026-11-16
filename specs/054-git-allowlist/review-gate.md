# Review gate: git as an allowlist

**Status**: brief written 2026-11-16, and amended the same day after the owner decided D4, D5, D9,
D10 and D14 (through the coordinating session). D4 and D14 changed the design, so the brief now asks
about the branch lookup and the commit message shapes specifically (questions 12 to 14). **The review
has not been requested.** The owner runs it, as rounds 1 to 7 were run, with
`codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-054-review-brief.txt`
on `spec-054-git-allowlist`. No `[REVIEW]` task in [tasks.md](tasks.md) may start until the
"Findings" section at the end of this file holds the answer and a disposition for each finding.

**Why a review before code.** CLAUDE.md asks for a plan and a review before the rules engine
changes, and the classifier is the part of it every agent command passes through. This is a design
and correctness review of the specification: nothing it describes is built, so the questions are
about whether the reading it specifies is complete and whether its tables are right, not about code.

## What exists, and what does not

Nothing in `crates/` changed on this branch. The documents are [spec.md](spec.md),
[research.md](research.md), [plan.md](plan.md), [tasks.md](tasks.md) and this file. The classifier
under them is `origin/v3-p4-models` at `9645c00`, which carries the merged result of rounds 1 to 7.
Its corpus property passed on 2026-11-16 ("22122 lines (2122 from the tests); the old reading raised
79; 16634 allow rules that cover their line now", research R11). The evidence for the two decisions
that changed the design is research R13 to R16: git's own reading of `checkout <name>` and of its ref
files at `v2.54.0`, observed in scratch repositories, Claude Code 2.1.325's commit forms, and what
zsh 5.9 and bash 3.2.57 did with each message shape.

## What D4 and D14 add to the protected surface

- **D4 changes the rules engine's inputs.** Today a verdict is a function of the line and the `cwd`
  string, and `classify`'s doc comment says nothing is read from disk. D4 adds `classify_in` and
  `inspect_in`, whose verdict also depends on the repository's ref files and one `lstat` of the work
  tree at the moment of rating (FR-028 to FR-031). `classify` and `inspect` keep the old contract.
  The review checks: the lookup starts no process and writes nothing (graphs review round 1, P1, is
  why: running git runs a repository's `core.fsmonitor` and clean filters); every read is bounded and
  every failure answers *not confirmed*; the answer is consulted only under FR-029; no rule but the
  checkout operand reads it; the floor and policy's covering check never see it; each caller that
  uses the `_in` forms passes the directory its shell is in (FR-028); and whether FR-031's stated
  residual, an answer that can be stale when the line runs, is acceptable.
- **D14 and D18 change what the splitter reads and what the floor is given.** The review checks:
  whether any line FR-032 accepts runs, under a shell an agent or a person on macOS uses, text that
  FR-033 drops; whether the rewrite changes anything outside the shape; and whether FR-034's
  exception to the floor is the only one and no wider than the body.
- **Unchanged:** policy, approvals, audit, the ledger's seal, the SQLite schema, the IPC command
  surface (its commands keep their signatures; `command_inspect`'s body chooses `inspect_in` or
  `inspect`) and the shell-integration hooks.

## What the review is asked to decide

Each question names the requirement it is about. A finding needs a git command line and the level
the specification would give it, against the level it should have.

1. **Low only by the table** (FR-001, FR-013, FR-023). Is there any path through the reading order
   in plan.md "Design 3" by which a git segment is Low without every word having been consumed by a
   Low table entry or a Low operand shape?
2. **The fail-closed rules** (FR-002 to FR-012, FR-017). For each: a git command line the rule as
   written does not catch, which git would run so that it discards uncommitted work, deletes a branch
   or ref, rewrites or deletes remote history, destroys data git cannot recover, or runs a program
   Tervin did not read. In particular: redirection forms FR-003 does not list; quoting that FR-005's
   shapes would misreport; values FR-008 would not consume; an expansion in a position FR-009 reads;
   an assignment of a variable git reads that FR-010's scan would not count, including through the
   free-text exemption.
3. **The Low entries** (FR-019, FR-020, research R8). For each entry marked Low: is any form of it
   one of the outcomes in question 2? Entries that deserve a second look: `push --all`, `--tags`,
   `--signed`, `-o`; `fetch` with a `src:dst` refspec into a local branch; `pull --autostash`;
   `switch --ignore-other-worktrees` and its default overwriting of ignored files; `stash -u`;
   `reset --soft` and `--mixed`; `merge --squash`; `cherry-pick` and `revert` with `-n`; `branch -m`
   and `-c`; `clone --mirror`, `--local`, `--reference`; `remote add -f`; `init --shared`; `config`
   writes of the inert keys; `fsck`; `rev-parse`; `cat-file --batch`.
4. **Exact matching** (FR-007, D3, research R4). Is there a subcommand on the tables whose options
   git parses in a way neither R4 mechanism describes, so that an exact match would place an option
   differently from git?
5. **The operand rules** (FR-014 to FR-016, research R5, R7, R9). Push and fetch refspecs, remote and
   URL shapes, and `checkout`'s single operand with no lookup (`-`, `@{-N}`, `<name> --`): a shape the
   rules accept as Low that git reads as a deletion, a forced update, a path to overwrite, or a
   transport that runs a program. The single operand with a lookup is question 12.
6. **The floor and coverage** (FR-021, FR-022, FR-024; `assess`, `covers_everything_that_runs`). Can
   anything the specification changes rate a line below the reading at `c1a352a`, or let an allow
   rule cover a line it did not cover at `c1a352a`? Is FR-024's reviewed list enough to hold D6, or
   does lowering a line below `v3-p4-models` need more than a reviewed list?
7. **Guided** (FR-025, D15; CLAUDE.md, "Guided's sentence is an `Option`"). Is any new reason false
   for a line its rule matches? Does any new sentence describe a form that can mean opposite things?
   Is returning `None` where the floor decided the level the right answer?
8. **Round 6** (spec.md "Round 6, #165 and #166"). For findings 1 to 10: CLOSED or OPEN by the
   specification as written, each with a command.
9. **The decisions** (spec.md, D1 to D18). D4, D5, D9, D10 and D14 are decided; D18 is new and
   awaits the owner's confirmation; the rest are defaults. For each decided answer and each default:
   a consequence for correctness or for what a person is asked that the specification does not state.
10. **The research.** Spot-check the cited lines of git at `v2.54.0` for R4, R5, R7, R9 and R10, and
    say where a citation does not say what the research says it does.
11. **Approval fatigue** (spec.md "Approval fatigue"). Is the estimate's reasoning sound? Which forms
    the specification makes ask could be Low with an argument as strong as the ones it gives, and
    which Low forms are common enough that a mistake in them matters most?
12. **The branch lookup** (D4; FR-016, FR-028 to FR-031; research R13, R14). Is there a
    `git checkout <name>` line and a repository state at the moment of the lookup for which the lookup
    answers *branch* and git, run in the same directory on the same state, overwrites a path? In
    particular: the order the lookup reads a ref in, against `refs/files-backend.c` and `setup.c` at
    `v2.54.0`; linked worktrees, submodules, a `.git` file that points elsewhere, reftable, packed refs,
    symbolic refs, a name that is a directory under `refs/heads`, a case-insensitive volume; FR-029's
    conditions, and any way git runs somewhere other than the directory given while every one holds;
    any step that starts a process, writes, or reads without a bound; any caller FR-028 allows that can
    pass a directory other than its shell's; a name that is both a branch and a path, a name followed
    by `--`, a name only a remote-tracking branch holds, and no repository found, each against
    FR-031; and whether FR-031's stated residual is acceptable for a gate.
13. **The commit message shapes** (D14; FR-032, FR-033; research R15, R16). Is there a line FR-032
    accepts that, under zsh 5.9 or bash 3.2.57 (macOS's `/bin/bash` and `/bin/sh`), or under another
    shell an agent on macOS runs commands in, runs any text FR-033 drops? Is there a form FR-033 says
    keeps asking that FR-032 as written accepts? Does R15 describe the forms Claude Code emits, and is
    FR-032's character rule for the substitution's body the narrowest that makes the shells agree?
14. **The floor's input** (D18; FR-034). Does reading the rewritten line let the floor rate below
    `c1a352a` any line that holds neither shape, or any part of a line other than a recognised body?
    Is the rewrite's identity on the existing corpus (SC-002) enough to keep the floor's two existing
    assertions meaning what they meant?

## What decides GO

A finding blocks GO if it is: a git command the specification as written would rate Low that has
one of the outcomes in question 2; a line rated below `c1a352a` or an allow rule wider than at
`c1a352a`, other than a line FR-034 names and only by its recognised body; a round 6 finding the
specification claims to close and does not; a citation that does not support the claim built on it;
a Guided reason that is untrue for a line it matches; a `git checkout <name>` line the lookup would
rate Low that overwrites a path's changes when run on the state the lookup read; a lookup step that
starts a process, writes, or reads without a bound; or a line FR-032 accepts whose dropped text runs
under zsh 5.9 or bash 3.2.57. Anything else is reported at P3 and goes to the tasks.

## Report format

Findings P1 to P3, blocking first, each with the requirement or table entry, a git command line, the
level the specification gives it and the level it should have. Then one line per round 6 finding.
Then GO or NO-GO for the specification as the basis for [tasks.md](tasks.md), and for each NO-GO what
must change.

## Findings

None yet. The review has not run. D18's confirmation by the owner is recorded here too when it is
given, since T026's floor half depends on it.
