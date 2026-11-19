# Review gate: spec 001, the factory surface

Written 2026-11-19 on `wave-4-001-factory`, cut from `origin/v3-p4-models` and fast-forwarded to
`9ca8a96a` (Merge #244, spec 012) before any change. `CLAUDE.md` requires a written plan and a
read-only review before the board's SQLite schema or the IPC command surface in `tervin-app`
changes. This file is that plan: exactly what changes on each protected surface, what each
safeguard is for, and what is left out on purpose.

**Revision 2**, after round 1 (`review-round1.md`, NO-GO on all four sections). Round 1's findings
and what was done about each are the table at the end. Two features were **taken out of this
build rather than given more mechanism**: the `tasks.md` writer (`tasks_md_save`, T011) and the
gate runner with its Ledger rows (T018, T019 and the tasks that need them). What remains is
narrower and is described as it will be built.

Nothing below is built before the round that says GO for it. The parser
(`crates/block-engine/src/speckit.rs`) is not a protected surface and is built (commit `914612ae`);
section E describes it because sections A and B read it.

## A. The board schema step (T003) and the dependency guard (T010)

**The number.** The board is at `SCHEMA_VERSION` 5 (`crates/tervin-work/src/store.rs`). This step
is **the next free `SCHEMA_VERSION` at merge time**: 6 on this branch today. Specs 032 and 002 also
plan board steps and are in flight; whichever lands second renumbers its own unshipped step, and no
number already in the tree is changed.

**What it adds: one table, `speckit_tasks`, and nothing on `tasks`.**

```sql
CREATE TABLE IF NOT EXISTS speckit_tasks (
    task_id      TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
    project_root TEXT NOT NULL,
    feature      TEXT NOT NULL,   -- the directory name under specs/, exactly as read_dir spelled it
    t_id         TEXT NOT NULL,   -- T001, T1000 (T\d{3,})
    depends_on   TEXT NOT NULL,   -- JSON array of T-ids, computed at import (section E)
    line         TEXT NOT NULL    -- the task line verbatim as it was imported
);
CREATE UNIQUE INDEX IF NOT EXISTS speckit_tasks_key
    ON speckit_tasks(project_root, feature, t_id);
```

Written in `UPGRADES` as step 6 and in the batch, as the store's own rule requires. Every statement
is `CREATE ... IF NOT EXISTS` and the step reads no other table, so it is true of a file that
already has it and runs correctly before or after 032's and 002's steps whatever numbers they take.

**A side table rather than three columns on `tasks`** (spec.md and plan.md name columns): no `ALTER
TABLE` on the most-written table, `Task` and its 25 struct literals unchanged, the same unique key,
and a deleted Task's link goes with it by the cascade. **`issue_number` is not added**: its only
writer is US3's issue creation, blocked on spec 015 (T015); 015's step adds it when it has a writer.
`project_gates` and `task_gates` are **not** added: section C is out of this build.

**How it composes with 012's unnumbered additions.** Raising the stamp makes `Store::migrate` run
the batch on every file stamped 5. The batch creates `board_rules` where it is missing, so 012's
`holds_board_rules` then answers true and stays correct. It does **not** add `roles.tools` to an
existing `roles` table, so 012's two `tools` shortcuts (`save_role`'s `add_column_if_missing`,
`role_from_row`'s `InvalidColumnName` arm) are still the only cover for such a file and **stay in
place**; their comments are updated to say the stamp rose for a step that is not the tools step.
012's eventual tools step must use `add_column_if_missing`, because `save_role` will already have
added the column on some files. Round 1 checked this part and found it holds.

**A stamp another branch's build already spent (round 1, A1).** Round 1's sequence: a pre-merge
build of 032 stamps the shared board 6 with its own shape; 001 then merges as 6; 001's build sees
the current stamp, skips the step and the batch, and `speckit_tasks` is missing. Two answers, one
procedural and one in the code:

1. The rule this branch follows is the rule for every branch with an unshipped step: no build of
   it launches the app against `paths::board_db()` before its number is fixed by a merge. Every
   test opens an in-memory board or a file under a temporary directory. This is recorded for the
   coordinating session, which merges the wave.
2. The feature does not depend on the stamp being honest. `Store::import_speckit` runs the same
   `CREATE TABLE IF NOT EXISTS speckit_tasks` and its index inside its own `Immediate`
   transaction before it writes, and every read of `speckit_tasks` (the guard, the feature's read,
   the launch environment) first asks `sqlite_master` whether the table exists and reads no rows
   where it does not, as 012's `holds_board_rules` does. A file whose 6 was spent by another
   branch therefore has no links until its first import creates the table, and then works.

**The dependency guard, with its claim narrowed (round 1, A2 to A4).** The claim is: **a Task
cannot start while a Task it depends on is not done.** "Start" is exactly two things, each checked
inside its own write transaction:

- a move into `in_progress` through `move_in` from any status other than `in_review` (a person's
  drag, the palette, and 012's board rules all go through it), and
- `Store::claim_task_launch`, which runs before a runtime starts.

Two things that reach `in_progress` are **not** starts and are not guarded, and the claim says so:
Send back (`decide_verdict` returning reviewed work to its own Thread, and `move_in` from
`in_review`), and `finish_task_launch` writing the status of a launch whose claim was already
checked. A dependency reopened after its dependent started does not stop the dependent; it was done
when the dependent started, which is what the guard asserts. Round 1's A2 and A3 sequences are both
of this kind, and the card's sentence and ARCHITECTURE.md say "started", not "in progress".

A dependency is satisfied **only by a Task on this board, in the same project and feature, whose
status is `done`**. A depended-on T-id with no Task on the board waits (round 1, A4): the sentence
reads "T014 waits on T012 (not on the board; import tasks.md again to file it)". `depends_on`
stores only T-ids the parser read as tasks in the same file, so it cannot name something no import
could ever file; a `(depends on ...)` tail naming a T-id the file does not hold as a task is written
into the Task's body ("depends on T099, which tasks.md does not hold as a task") and not stored.

The refusal is `WorkError::Invalid` with the sentence "T014 waits on T012, T013" (the T-ids still
waiting, in T-id order). The transition table is unchanged, which
`the_three_edges_ruling_r3_adds_are_legal_and_are_the_only_additions` holds.

## B. The IPC surface

Every new or reshaped command lands in the commit with its first `invoke()` caller
(`ipc.registered.test.ts`, `exports.reachable.test.ts`). None takes a filesystem path from the
webview.

**The root check (round 1, B2a and B4a).** Every writing command below takes `expected_root`, the
project the person was looking at. The host reads `state.project_root()` **once**, compares
`project_key(expected_root)` with `project_key(captured)` (both canonicalised, so a symlinked
project path and its target are one project), refuses a mismatch with "The project changed since
this was drawn; nothing was written", and uses the captured root for the rest of the call. The
webview's `expected_root` is compared and never opened.

**B1. `spec_list` and `spec_read` gain a second source (T006).** `spec_list` keeps `.tervin/specs/`
first and then lists `specs/NNN-*/` directories that hold a `spec.md`.

- `SpecSummary` gains `source: "tervin" | "speckit"` and `companions: { plan, tasks, checklists } |
  null`, each `"present" | "absent"`, null on a Tervin row.
- **A spec-kit row writes nothing to the board**: no `specs` row is adopted and no question row is
  minted. Its `id` is `speckit:<directory>`. Every Spec writer (`spec_save`, `spec_approve`,
  `spec_resolve_question`, `spec_validate`) **refuses an id with the `speckit:` prefix by name**
  before any board lookup (round 1, B1a), so the boundary does not rest on id history.
- `spec_read("speckit:<dir>")` returns the same `SpecDetail` shape: the `spec.md` text, its
  `SC-###` lines as criteria (none met; "criteria cannot be marked here yet"), its markers as
  questions, and a new `speckit: SpeckitDetail | null` holding the `tasks.md` reading: each task
  line with its T-id and tick, the board's Task key and status where imported, and a `conflict`
  sentence where the file and the board disagree (T012): "tasks.md says [ ], board says done", or
  "line changed since import" where the line is no longer byte-equal to the stored `line`; plus the
  count of lines the grammar could not read. **Read-only**: nothing in Tervin writes `tasks.md`
  (B3). A conflict is ticked by the person in their editor.
- **Reads are bound on the descriptor, not the name (round 1, B1b).** Every file is read through
  `commands::read_inside_after`, which holds the parent directory open (opened refusing a link),
  asks the kernel where it is, and opens the file relative to it with `O_NOFOLLOW | O_NONBLOCK`,
  refusing anything that is not a regular file. Its `inside` check here is **equality**: the held
  directory's real path must be exactly `<canonical root>/specs/<dir>`, so `specs` or `<dir>` being a
  link, or being moved, is refused. The function gains a byte cap: the opened file's own length is
  checked against `MAX_MEMBER_BYTES` and the read is `take(MAX_MEMBER_BYTES + 1)`, refused past it,
  so a file that grows after the check is not read to its end. (The existing `.tervin/specs` reader,
  `read_snapshot`, has the name-then-read gap round 1 describes; it is a pre-existing defect and is
  filed as an issue, not changed here.)
- **Discovery.** `specs` is checked with `symlink_metadata` and must be a real directory; its
  entries are listed with `read_dir`; a name must match `^\d{3,}-[A-Za-z0-9._-]+$` and be a real
  directory by `symlink_metadata`; at most `MAX_MEMBERS` (512), with `listing_truncated` set past
  it. Companions are presence only (`symlink_metadata` of `plan.md`, `tasks.md`, `checklists/`), and
  no plan or checklist is read.
- **Criteria marked by hand (spec Q2's default) is not built**: it needs a board table for the marks.

**B2. `speckit_import(expected_root, feature)` (T009).** A person's press on a spec-kit row.

- The root check above.
- **`feature` must equal, byte for byte, one entry name `read_dir` returns for `specs`** (round 1,
  B2b), so on a case-insensitive volume `001-Factory` cannot import a second set of Tasks for the
  directory spelled `001-factory`. The stored `feature` is that entry's spelling.
- Reads `tasks.md` and `spec.md` as B1 does, and parses them (section E).
- One `Immediate` transaction in a new `Store::import_speckit`: first the create-if-absent of
  section A, then for each readable task line in file order, skip it if `(project_root, feature,
  t_id)` is already linked, else insert the Task (key minted inside the transaction as `Store::file`
  does; status `status_for(None)`, which is `ready_for_agent`; `spec_id` NULL; actor
  `MoveActor::Person`) and its link. All or nothing.
- The Task's title is the line's description (tails removed); its body opens `[NNN] T012 [US1]`
  and carries the line verbatim, the phase heading, and for a `[US#]` line the story's title and
  Independent Test from `spec.md`. Nothing from the file reaches a path, an environment variable, a
  command or a permission: it becomes a Task's title and body, which are free text a person types.
- Returns `{ created: TaskCard[], already: number, not_imported: number, replayed: boolean }`;
  `replayed` is true when every readable line was already linked (SC-004). A line the grammar could
  not read is counted in `not_imported` and no Task is made from it.

**B3. `tasks_md_save` is taken out of this build (round 1, B3a to B3c).** Round 1 found three
ways the planned writer could tick the wrong line or lose an edit: a line rewritten under the same
T-id, an editor's save landing between the digest check and the rename, and the held directory
moving between the two checks around the rename. The last two are properties of
`commands::replace_beside` that `spec_save` and the other project-text saves share; they are a
pre-existing defect and are filed as an issue. Rather than add a compare-and-swap this repository
does not have, the second writer of a cloned file is not built: T011 is DEFERRED, and B1's conflict
line tells the person which lines to tick. The parser's `tick` function, which had no other
reader, is removed in the same commit as B2.

**B4. `task_file(expected_root, draft, criteria)` (T031).** A Task and its criteria in one
`Immediate` transaction (a new `Store::create_task_with_criteria`) behind the root check. It closes
the open item in `docs/superpowers/TODO.md` (filing a Task with its criteria in one call; a writing
command that takes the project root it was invoked for). Duplicate in `useBoard.ts` moves to it and
its create-then-criteria-then-delete compensation goes. `task_create` and `task_criteria_set` stay
for their other callers. Round 1 found the transaction sound; its finding (a symlinked project
path) is the root check's canonical comparison.

**B5. `LaunchConfig.env` on a spec-kit Task's launch (T028), checked in the checkout it launches
in (round 1, B5).** `task_launch` adds `SPECIFY_FEATURE_DIRECTORY=specs/<feature>` and
`SPECIFY_FEATURE_NO_PERSIST=1` only when all of these hold, checked after the worktree is created
and before the runtime starts: the Task has a `speckit_tasks` row; `<feature>` matches the pattern;
and in **the launch worktree**, `specs` and `specs/<feature>` are each a real directory by
`symlink_metadata`, and the canonical path of `specs/<feature>` starts with the canonical worktree
path. Otherwise neither variable is set. The values carry nothing from outside the repository: a
relative path to a directory the check just found inside the checkout, and a flag that makes
spec-kit's scripts write less. The launch preview lists no environment today and gains no field.
Tervin never runs `specify`.

## C. The gate runner is taken out of this build (round 1, C1 to C5)

Round 1 found the narrowed runner still needed: a real policy decision (`RulesEngine::evaluate`, not
`classify_in`) over the exact argv; a lookup that cannot start a login shell before Rules; a claim
on the worktree shared across windows; an output drain that cannot change the result; and evidence
words that do not call a wrapper's printed summary "observed". Each is real machinery, and the
guidance for this repository is to narrow what is claimed rather than add it. T018 to T023 are
DEFERRED with these findings recorded, for a spec of their own. No `project_gates` or `task_gates`
table, no `project_gates_*` or `task_gates_run` command, and no new `append_run` call site is added.

## D. The Ledger: the header only (round 1, D)

No new Run is written. Round 1 found the planned header correction sound: `ledger.rs`'s "Two
moments, and no others" is already untrue, because `tervin mcp` (`mcp_server.rs`) and the two
launch rows in `work.rs` also append. The header is rewritten to name every moment that exists
today, with no change to any code path. Round 1's two Ledger findings were about gate runs, which
are out (section C).

## E. The parser (not protected; built)

`crates/block-engine/src/speckit.rs` reads text it is given and returns values; it opens no file,
writes nothing and starts nothing, and `no_route_here_writes_or_runs_anything` scans it. Its
grammar is spec-kit 1.3.0's as installed:

- Task line: `^\s*- \[( |x|X)\] (T\d{3,})( \[P\])?( \[US\d+\])? (.+)$`; the phase is the nearest
  preceding `## Phase` heading; an optional trailing `(depends on T###(, T###)*)` and a Convergence
  `per <ref> (missing|partial|contradicts|unrequested)` tail are parsed out of the description. A
  line that starts like a task line and does not match, and a T-id's second line, are counted as
  not imported.
- Dependencies of a task: its tail's T-ids, plus every task that is not `[P]` in an earlier phase
  (spec FR-004). Section A stores only the ones that are tasks in the file.
- `spec.md`: the H1, the bold header lines, stories and their Independent Test, `FR-###` and
  `SC-###` lines, every `[NEEDS CLARIFICATION: ...]` marker outside fenced code and not opened
  inside a code span as one question, and `## Clarifications` bullets. A marker is resolved only by
  a bullet whose question contains the marker's text. The template's placeholder H1 reads
  "template not filled in".
- Every line it cannot classify is kept in `raw`.

## What this plan does not do

- No `tasks.md` writer (B3), no gate runner and no new Ledger row (C, D), no `issue_number` (A), no
  criteria marked by hand (B1).
- Nothing is sent off the machine: US3's issue creation is blocked on spec 015.
- `specify` is never run, and no `.specify/` script is run.

## Round 1 findings and resolutions

| Finding | Severity | Resolution |
|---|---|---|
| A1 a stamp spent by another branch's pre-merge build | P2 | Procedure for every branch with an unshipped step, plus create-if-absent on import and table-presence reads (A) |
| A2 Send back reaches `in_progress` unguarded | P2 | Claim narrowed to "cannot start"; Send back is not a start (A) |
| A3 a dependency reopened between claim and finish | P2 | The claim is the start and is checked there; finish is not a start (A) |
| A4 a deleted dependency reads as satisfied | P2 | Only a `done` Task on the board satisfies; a missing one waits (A) |
| B1a `speckit:` ids rest on id history | P3 | Writers refuse the prefix by name (B1) |
| B1b name-then-read: a link or growth after the check | P2 | Descriptor-bound read with equality `inside` and a byte cap (B1); `read_snapshot` filed as a pre-existing defect |
| B2a root captured once | P3 | Root check reads the root once (B) |
| B2b case alias imports twice | P2 | Feature must equal a `read_dir` entry byte for byte (B2) |
| B3a a rewritten line under the same T-id is ticked | P1 | Writer taken out (B3) |
| B3b an editor's save between check and rename is lost | P1 | Writer taken out (B3); `replace_beside` filed as a pre-existing defect |
| B3c the held directory moves around the rename | P1 | Writer taken out (B3); filed with B3b |
| B4a a symlinked project path refuses a legitimate press | P2 | Canonical comparison (B) |
| B5 the stored name resolves elsewhere in the launch checkout | P2 | Checked in the launch worktree before the variables are set (B5) |
| C1 to C5 the runner's policy, lookup, liveness, drain and evidence | P1, P2 | Runner taken out (C) |
| D1 `EnforcedAllow` from a classifier | P1 | No gate Run is written (C, D) |
| D2 a real refusal missing from the Ledger | P2 | No gate Run is written (C, D) |
