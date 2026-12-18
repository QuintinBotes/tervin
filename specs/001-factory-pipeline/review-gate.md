# Review gate: spec 001, the factory surface

Written 2026-11-19 on `wave-4-001-factory`, cut from `origin/v3-p4-models` and fast-forwarded to
`9ca8a96a` (Merge #244, spec 012) before any change. `CLAUDE.md` requires a written plan and a
read-only review before the board's SQLite schema or the IPC command surface in `tervin-app`
changes. This file is that plan: exactly what changes on each protected surface, what each
safeguard is for, and what is left out on purpose.

**Final state, after round 3 (the last).** Round 1 (`review-round1.md`) was NO-GO on A, B, C and
D; round 2 (`review-round2.md`) was GO on D and NO-GO on A and B; round 3 (`review-round3.md`) was
NO-GO on A, B and D. The review did not converge on A or B, so, as this repository's practice
asks, **those features are taken out of this build rather than given more mechanism**, each
deferred with its findings (the tables at the end). D, the Ledger header, was GO in round 2 and
landed (`735f9b1d`); round 3's two findings against it were words the header used that the code
does not bear out, and they are resolved by narrowing those words, which adds nothing.

What stands in the tree from this spec is therefore: the parser (section E, not protected), the
corrected Ledger header (D), this document and the three round records. Nothing in sections A, B
or C is built: no board table, no dependency guard, no `spec_list` second source, no
`speckit_import`, no `tasks.md` writer, no `task_file`, no launch variables, no gate runner. The
sections below are kept as the design as it stood at revision 3, for whoever takes it up next,
with the round 3 findings that design still has.

Nothing below was built without a GO for it. The parser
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
   coordinating session, which merges the wave. **Observed on 2026-11-19 at 11:35**, read-only
   (`sqlite3 'file:...?mode=ro' 'PRAGMA user_version'`): the shared
   `~/Library/Application Support/tervin/board.sqlite3` is stamped 5 and holds none of the in-flight
   tables (no `board_rules`, `routes` or `speckit_tasks`), last written 2026-11-14. No number has
   been spent, so round 2's repair-at-a-fresh-number has nothing to repair; whoever merges the wave
   reads the stamp again before the first build that may run against it.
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

**The guard is this build's (round 2, A(b)).** A Tervin built before this change does not know it,
and a pre-012 build does not reread the stamp before a write, so such a build still open against
the same board can start an imported Task. The claim, in the code and in ARCHITECTURE.md, is that a
build carrying the guard refuses the start; it says nothing about a binary that predates it.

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

One command is new (`speckit_import`) and two are reshaped (`spec_list`, `spec_read`). Every new or
reshaped command lands in the commit with its first `invoke()` caller
(`ipc.registered.test.ts`, `exports.reachable.test.ts`). None takes a filesystem path from the
webview.

**The root check (round 1, B2a; round 2, B4 P1).** The one writing command left, `speckit_import`,
takes `expected_key`: the host's canonical project key exactly as the row the person pressed on
carried it (`SpecSummary.project_root`, which `list_specs` fills with `project_key(root)` when it
draws the list). At admission the host reads `state.project_root()` once, canonicalises it once,
and refuses unless `project_key` of that root equals `expected_key` byte for byte, with "The project
changed since this was drawn; nothing was written". Every read and write after that uses the
canonical root it computed, never the path again. The webview's value is compared and never
canonicalised or opened, so round 2's sequence (a symlinked project path repointed from A to B
between drawing and pressing) is refused: the row carries A's key and the admission computes B's.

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
  count of lines the grammar could not read. **Read-only**: nothing on a spec-kit row writes
  `tasks.md` (B3); the general file editor can still save a file a person opens in it, as it can
  any file. A conflict is ticked by the person.
- **Every read and the listing are reached from held handles, one component at a time, with no
  link followed (round 1, B1b; round 2, B1).** `block-engine`'s `workspace_dir.rs` already has this
  walker for `.tervin/` layouts, reviewed under spec 051: `open_without_links` opens the canonical
  project root refusing a link, then each component from the handle before it with `O_NOFOLLOW`, and
  `read_bounded` checks the opened handle is a regular file, refuses past `MAX_MEMBER_BYTES` by its
  `fstat`, and reads at most one byte more, refusing a file that grew. Two `pub` functions are added
  there over the same two private ones, and nothing else in that module changes:
  `read_without_links(root, path)` (the walker, then `read_bounded`) and
  `list_without_links(root, path)` (the walker ending on a directory, then the names read from that
  held handle with `rustix::fs::Dir`). `open_without_links` gains one parameter, whether its last
  component is a file or a directory; its one existing caller passes "file".
- So the listing is `list_without_links(root, specs)`: the names come from the directory that was
  opened, and `specs` being a link, or being swapped for one after any check, is refused at the
  open rather than followed. For each name that `feature_key` accepts, `list_without_links(root,
  specs/<name>)` gives the feature's own entries, which decide whether it has a `spec.md` (listed
  only if it does) and the companions' presence (`plan.md`, `tasks.md`, `checklists`), with no
  second lookup by name. A name reached through a link is not listed, the rule the `.tervin/specs`
  listing already follows. At most `MAX_MEMBERS` (512) features, with `listing_truncated` past it.
- **The guarantee, stated for relocation (round 2, B1).** There is no path check to race: every
  component was a real directory entry, not a link, below the project root at the moment it was
  opened from its parent, and nothing is resolved by name again afterwards. A directory moved
  elsewhere after it was opened is still read through its handle, so the bytes read are those of
  the directory that was reached inside the project; a link planted after the open is never
  followed, because the file is opened from the held directory with `O_NOFOLLOW`.
- The existing `.tervin/specs` reader, `read_snapshot`, keeps the name-then-read gap round 1
  described; it is filed as #245 and not changed here.
- **Criteria marked by hand (spec Q2's default) is not built**: it needs a board table for the marks.

**B2. `speckit_import(expected_key, feature)` (T009).** A person's press on a spec-kit row.

- The root check above.
- **`feature` must equal, byte for byte, one name `list_without_links` returns for `specs`** (round
  1, B2b), so on a case-insensitive volume `001-Factory` cannot import a second set of Tasks for
  the directory spelled `001-factory`. The stored `feature` is that entry's spelling.
- **A feature's identity is its directory's name as spelled (round 2, B2).** Renaming the
  directory, a case-only rename included, makes a different feature: the next import files its
  lines again under the new name, and the Tasks the old name filed stay on the board, linked to
  the old name, until a person archives or deletes them. The Specs row for the new name says
  nothing about the old one. This is the rule, stated, rather than a guess at which renames are
  "the same".
- **A ticked line is not filed as work.** `- [x]` is done in the file; importing it as
  `ready_for_agent` would put finished work back on the board. It is counted in the result as
  `done_in_file`, and no stored dependency names it (a dependency on a ticked line is met).
- Reads `tasks.md` and `spec.md` with `read_without_links`, and parses them (section E).
- One `Immediate` transaction in a new `Store::import_speckit`: first the create-if-absent of
  section A, then for each readable task line in file order, skip it if `(project_root, feature,
  t_id)` is already linked, else insert the Task (key minted inside the transaction as `Store::file`
  does; status `status_for(None)`, which is `ready_for_agent`; `spec_id` NULL; actor
  `MoveActor::Person`) and its link. All or nothing.
- The Task's title is the line's description (tails removed); its body opens `[NNN] T012 [US1]`
  and carries the line verbatim, the phase heading, and for a `[US#]` line the story's title and
  Independent Test from `spec.md`. Nothing from the file reaches a path, an environment variable, a
  command or a permission: it becomes a Task's title and body, which are free text a person types.
- Returns `{ created: TaskCard[], already: number, done_in_file: number, not_imported: number,
  replayed: boolean }`; `replayed` is true when nothing was created and at least one line was
  already linked (SC-004). A line the grammar could not read is counted in `not_imported` and no
  Task is made from it.

**B3. `tasks_md_save` is taken out of this build (round 1, B3a to B3c).** Round 1 found three
ways the planned writer could tick the wrong line or lose an edit: a line rewritten under the same
T-id, an editor's save landing between the digest check and the rename, and the held directory
moving between the two checks around the rename. The last two are properties of
`commands::replace_beside` that `spec_save` and the other project-text saves share; they are a
pre-existing defect and are filed as #246. Rather than add a compare-and-swap this repository
does not have, the second writer of a cloned file is not built: T011 is DEFERRED, and B1's conflict
line tells the person which lines to tick. The parser's `tick` function, which had no other
reader, is removed in the same commit as B2.

**B4. `task_file` is taken out of this build (round 2, B4 P1).** Round 2 found the root check as
first designed could file one project's draft on another's board. The check is fixed above for the
command that remains; `task_file` itself, its New task sheet and moving Duplicate onto it (T031,
T032) are DEFERRED, and Duplicate keeps its existing compensated pair.

**B5. The `SPECIFY_*` launch variables are taken out of this build (round 2, B5).** Round 2 found
that the checkout Tervin checks and the root spec-kit resolves the selector against can differ (a
project below the repository root; a profile setting `SPECIFY_INIT_DIR`). T028 is DEFERRED; no
launch carries either variable, and `LaunchConfig.env` is unchanged.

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

- No `tasks.md` writer (B3), no `task_file` (B4), no `SPECIFY_*` variables (B5), no gate runner
  and no new Ledger row (C, D), no `issue_number` (A), no criteria marked by hand (B1).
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
| B1b name-then-read: a link or growth after the check | P2 | Descriptor-bound read with equality `inside` and a byte cap (B1); `read_snapshot` filed as a pre-existing defect (#245) |
| B2a root captured once | P3 | Root check reads the root once (B) |
| B2b case alias imports twice | P2 | Feature must equal a `read_dir` entry byte for byte (B2) |
| B3a a rewritten line under the same T-id is ticked | P1 | Writer taken out (B3) |
| B3b an editor's save between check and rename is lost | P1 | Writer taken out (B3); `replace_beside` filed as a pre-existing defect (#246) |
| B3c the held directory moves around the rename | P1 | Writer taken out (B3); filed with B3b |
| B4a a symlinked project path refuses a legitimate press | P2 | Canonical comparison (B) |
| B5 the stored name resolves elsewhere in the launch checkout | P2 | Checked in the launch worktree before the variables are set (B5) |
| C1 to C5 the runner's policy, lookup, liveness, drain and evidence | P1, P2 | Runner taken out (C) |
| D1 `EnforcedAllow` from a classifier | P1 | No gate Run is written (C, D) |
| D2 a real refusal missing from the Ledger | P2 | No gate Run is written (C, D) |

## Round 2 findings and resolutions

| Finding | Severity | Resolution |
|---|---|---|
| A(a) a stamp already spent needs a repair at a fresh number | P2 | Observed: the shared board is stamped 5 with no in-flight table, so none is spent; the procedure keeps it so (A) |
| A(b) an older build still open starts an imported Task unguarded | P2 | The claim is narrowed to "a build carrying the guard refuses the start" (A) |
| B1 discovery follows a link swapped in; a held directory moved after the path check | P2 | Listing and reads go through `workspace_dir`'s held-handle walker; no path check to race; relocation stated (B1) |
| B2 a case-only rename imports a second set | P2 | The identity rule is stated: a renamed directory is a different feature (B2) |
| B4 a repointed symlink files A's draft on B's board | P1 | The key comes from the host's row and is compared exactly; `task_file` taken out (B4) |
| B5 the checked checkout and spec-kit's root can differ | P2 | Launch variables taken out (B5) |
| (g) wording of the no-write sentence, and the task order | P3 | Sentence scoped to the spec-kit row; tasks.md updated |

## Round 3 findings and resolutions

Round 3 was the last round. A and B are taken out of the build with these findings open; D's two
are closed by narrowing the header's words.

| Finding | Severity | Resolution |
|---|---|---|
| A(a) another branch's build spends a stamp; the lazy table creates only its own and leaves 012's `board_rules` missing | P2 | A out of the build. Open for the merge: the shared board was stamped 5 with no in-flight table when read on 2026-11-19, and the coordinating session reads it again before the first wave build runs against it |
| A(b) a tick in `tasks.md` suppresses a stored dependency on a Task still unfinished on the board | P2 | A and B out of the build; open for the next design: a ticked dependency must still be met on the board when it has a Task there |
| B1 a `spec.md` that is a link is counted present by the names-only listing and then refused on select | P2 | B out of the build; open: the listing must ask the entry's type without following it |
| B1 a directory moved out of the project while held: its file can be replaced at the new place before the open | P2 | B out of the build; the walker's guarantee is narrower than revision 3 stated. Filed with the next finding as a property of `workspace_dir`'s walker |
| B2 renaming a feature into a name an earlier import used reuses that name's links | P2 | B out of the build; open: a feature's key needs more than its directory name |
| B2 an ancestor of the canonical root swapped for a link after admission redirects the walk | P1 | B out of the build. The walker opens its root by absolute path in one call, which `O_NOFOLLOW` covers only at the last component; this is `open_without_links` as spec 051 built it for layouts, so it is filed as a pre-existing defect (#252) |
| (e) the root check against round 2's sequence | HOLDS | Nothing to do |
| D(1) MCP Runs are `External { tool: "mcp" }` for every client, not the client's own name | P2 | Header and ARCHITECTURE.md narrowed to say so |
| D(2) a launch of a Task with no Spec has no Spec digest | P2 | Header narrowed: "caused by the Task, and by the approved Spec digest where the Task has one" |
| (g) the excluded features have no production route | HOLDS | Nothing to do |
| P3 the task order still schedules deferred work | P3 | tasks.md updated with every task's final state |
