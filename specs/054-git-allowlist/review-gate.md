# Review gate: git as an allowlist

**Status**: brief written 2026-11-16. **The review has not been requested.** The owner runs it, as
rounds 1 to 7 were run, with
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
79; 16634 allow rules that cover their line now", research R11).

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
   URL shapes, and `checkout`'s single operand: a shape the rules accept as Low that git reads as a
   deletion, a forced update, a path to overwrite, or a transport that runs a program.
6. **The floor and coverage** (FR-021, FR-022, FR-024; `assess`, `covers_everything_that_runs`). Can
   anything the specification changes rate a line below the reading at `c1a352a`, or let an allow
   rule cover a line it did not cover at `c1a352a`? Is FR-024's reviewed list enough to hold D6, or
   does lowering a line below `v3-p4-models` need more than a reviewed list?
7. **Guided** (FR-025, D15; CLAUDE.md, "Guided's sentence is an `Option`"). Is any new reason false
   for a line its rule matches? Does any new sentence describe a form that can mean opposite things?
   Is returning `None` where the floor decided the level the right answer?
8. **Round 6** (spec.md "Round 6, #165 and #166"). For findings 1 to 10: CLOSED or OPEN by the
   specification as written, each with a command.
9. **The decisions** (spec.md, D1 to D17). For each default: a consequence for correctness or for
   what a person is asked that the specification does not state.
10. **The research.** Spot-check the cited lines of git at `v2.54.0` for R4, R5, R7, R9 and R10, and
    say where a citation does not say what the research says it does.
11. **Approval fatigue** (spec.md "Approval fatigue"). Is the estimate's reasoning sound? Which forms
    the specification makes ask could be Low with an argument as strong as the ones it gives, and
    which Low forms are common enough that a mistake in them matters most?

## What decides GO

A finding blocks GO if it is: a git command the specification as written would rate Low that has
one of the outcomes in question 2; a line rated below `c1a352a` or an allow rule wider than at
`c1a352a`; a round 6 finding the specification claims to close and does not; a citation that does
not support the claim built on it; or a Guided reason that is untrue for a line it matches. Anything
else is reported at P3 and goes to the tasks.

## Report format

Findings P1 to P3, blocking first, each with the requirement or table entry, a git command line, the
level the specification gives it and the level it should have. Then one line per round 6 finding.
Then GO or NO-GO for the specification as the basis for [tasks.md](tasks.md), and for each NO-GO what
must change.

## Findings

None yet. The review has not run.
