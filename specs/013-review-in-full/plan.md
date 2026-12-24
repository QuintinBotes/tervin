# Implementation Plan: Review in full

**Branch**: `013-review-in-full` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/013-review-in-full/spec.md`, checked against the tree at `74b5750`
(`wave-4-checkpoints`), and spec 048's redraw of Review (048 T070 to T078).

## Summary

Review today is one built tab (Changes) and seven that state their absence. This plan builds the git
behind the other seven and the merge queue, and draws them inside the Review that spec 048 phase 5
redraws as a list of change sets: overlap and conflict resolution (US1), a merge queue that rebases
each approved Task on the one before it and re-runs its gates before the squash (US2), a graph and a
blame that name the agent (US3), rebase and stashes (US4), and a pull-request draft composed offline
(US5), whose send is spec 015's.

Every git operation is a new function in `crates/git-service/src/lib.rs` on a real subprocess,
returning git's own words on failure; nothing passes `--force`, and Tervin never commits, pushes or
resolves on its own. The queue lives in the board as two tables and runs under the verdict mutex
that `give_verdict` already holds.

Spec 048 removes the seven empty tabs (048 T073). Where the design does not draw a page, the owner's
rule of 2026-11-15 applies: the feature is kept and opened from the palette. So Overlap, the merge
queue and Conflicts are sections of 048's Review page, and Graph, Blame, Rebase, Stashes, Pull
requests and Launchpad are views inside Review opened from the palette and from a row on the change
set they concern (Q1).

Protected, each covered by one `review-gate.md` (T002): the board schema step for `merge_queue` and
`merge_gate_results`; seventeen new IPC commands and the reshape of `ThreadClaim` and `GateReview`;
and the queue's Runs, a new `append_run` call site.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for Review and the Board card.

**Primary Dependencies**: none new. `git` as a subprocess, as `git-service` already runs it.

**Storage**: board schema: `merge_queue` and `merge_gate_results` in one step, the next free
`SCHEMA_VERSION` (5 today; 001, 012, 014 and 015 each want one, and a shipped step is never edited).
A rebase plan's todo file is written under the data directory and removed after the run.

**Testing**: Rust tests on real temporary repositories with real worktrees, returning early without
`git`: inline in `crates/git-service/src/lib.rs` for each git operation, and new
`crates/tervin-app/tests/{overlap,merge_queue,git_history,pr_compose}.rs` beside
`review_attribution.rs` and `task_verdict.rs`; fake gate tools as shell scripts on `PATH` that exit
0 or 1 with JSON; `pnpm exec vitest run --maxWorkers=4` for Review and the card.

**Constraints**: every root confined by `confined_to_project`; a resolution writes a patch through
`apply_patch` and `stage`, never by Tervin editing the file; two approved Tasks never squash in
parallel; nothing sends a byte on the pull-request path before a sheet names the destination; no row
claims a test count, a liveness, a Role or a gate result that nothing observed.

**Scale/Scope**: about fifteen new functions in `git-service`, a new
`crates/tervin-app/src/merge_queue.rs`, edits to `work.rs`, `commands.rs`, `lib.rs`, `tervin-work`'s
`store.rs` and `model.rs`; Review and the card after 048 phases 4 and 5; two documents.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | Overlap names its observer ("per git status at 10:42" beside "per recorded events"); a gate row says "reported by {tool}" beside Tervin's exit code and diff hash; an absent tool is an absence row, never a pass; a Thread this window did not start is "not observed running in this window". |
| II Real-thing testing | Pass | Real repositories, real worktrees, a real conflict, a real `rebase -i` driven by `GIT_SEQUENCE_EDITOR`, real fake-tool processes. |
| III Consent | Pass | A conflict block, a rebase plan and a stash drop are each a person's press with the exact command shown; nothing is sent until spec 015's sheet. |
| IV Gate integrity | Pass with required review | One schema step, seventeen commands, two reshaped records, one new Ledger moment: T002 before every `[REVIEW]` task. The verdict stays in `verdicts`, outside the seal. |
| VII One list | Pass | The queue's gate list is spec 001's `project_gates` once it lands, not a second list; until then the queue runs the tests gate only. One `overlap_report` feeds the card, Overlap and the Thread panel. |
| VIII Smallest change | Pass | `squash_for_verdict`, `cleanup_approved`, `add_worktree_from`, `apply_patch`, `stage`, `status`, the verdict mutex and `tasks.plan_id` are reused. |

## Spec claims checked against the tree

Verified by symbol at `74b5750`: `ui/src/surfaces/review/` with `ReviewSurface.tsx`, `VerdictBar.tsx`,
`useChanges.ts` (`TABS`, eight, one built), `useVerdict.ts` (picker, six facts, three buttons with
`disabled()` reasons); `review_attribution`, `ThreadClaim { thread_id, runtime_id, runtime_name, ts }`,
`PathAttribution { path, author, also }`; `GateReview { gate, task, thread_live, merge_target }`,
`gate_list`, `give_verdict` under `AppState.verdicts`, `squash_for_verdict` passing `source_tip`,
`cleanup_approved` refusing a branch that advanced; in `git-service`: `status`, `detect_operation`,
`resolve_commit`, `worktrees`, `add_worktree_from`, `merge_squash`, `log`, `stage`, `apply_patch`,
`remote_web_url`, `StageState::Conflicted`, `ChangeKind::Unmerged`, and no `rebase`, `stash`, `blame`,
`GIT_SEQUENCE_EDITOR`, `--continue` or `--abort` outside tests; the registered `git_*` commands,
`thread_worktrees`, `gate_list`, `gate_answer`, `task_verdict`, `run_trace`, `run_trace_markdown`; no
`overlap_report`, `merge_queue*`, `git_conflicts`, `git_graph`, `git_blame*`, `git_rebase*`,
`git_stash*`, `pr_*` or `launchpad*`; `confined_to_project`; `tasks.plan_id` with its index; board
`SCHEMA_VERSION` 5; the overlap badge listed as absent in `useBoard.ts`; no overlap line in
`ThreadPanel.tsx`; `TestSummary` and `test.completed`.

### Already built

- None of US1 to US5. What is reused: the Changes tab with hunk stage, unstage and revert; file-level
  attribution and its overlap line for the active file; the verdict bar and its three endings; the
  squash and its cleanup; `add_worktree_from`; `remote_web_url`; `run_trace_markdown`.

### Where the spec is wrong or stale

1. **`append_run` has five production call sites, not two**: `ledger.rs` (`record_block`,
   `record_refusal`), `mcp_server.rs`, and two in `work.rs` for launches. The queue's Runs are a sixth,
   and `ledger.rs`'s "Two moments, and no others" header is already untrue; T002 covers rewriting it.
2. **Nothing writes `Tervin-Session:`.** `git_log` keys `external` on that marker (`TERVIN_COMMIT_MARKER`
   in `commands.rs`), and `merge_squash` writes only `Co-Authored-By: {runtime} <{runtime}@tervin.invalid>`,
   so every squash Tervin made reads as external today. US3 keys attribution on the trailer `merge_squash`
   already writes, and `git_log` is corrected to read it too (T024).
3. **`detect_operation` is private**; it is reached through `status().operation_in_progress`.
4. **`Pill` has no `queued`, `merging`, `stopped` or `merged` state**, and spec 048 replaces Pill with
   `StateGlyph` and Badge. The queue states join `StateGlyph`'s table (048 T014), with `merging` the
   only live one.
5. **The `Task` type in `api.ts` has no `plan_id`**, though the column exists. A fan-out entry needs it
   host-side only; `QueueRow.plan_id` carries it to the page.
6. **`git-service` has a fifth module, `checkpoint.rs`** (spec 017), not in the spec's list.
7. **Spec 048 redraws Review as change sets and deletes the seven tabs** (048 T073). The spec's
   "stacked page" from the design file is superseded by 048's `Review.png`; this plan places 013's
   sections and views in 048's page (Q1).
8. **The gates the queue re-runs are unbuilt elsewhere**: Warden (019), review-voice (020) and circuit
   breaker (022) have a spec only, and spec 001's per-project gate list (`project_gates`) does not
   exist. The queue runs the tests gate until those land.
9. Stale line numbers throughout (`confined_to_project` is `commands.rs:10660`, the registered git
   commands `lib.rs:1115-1123`, `GateReview` `api.ts:4754`, `SECURITY.md`'s outbound table `:138-156`).
   Symbols are unchanged.

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| Overlap section, Conflicts section, merge queue section | Review (048 T073) | 5 |
| Verdict sub with Role, runtime and observed tests | `VerdictBar` restyled (048 T074) | 5 |
| Graph, Blame, Rebase, Stashes, Pull requests, Launchpad views | Review, opened from the palette (048 T031) and from a change set's row | 5 |
| Card badge "N files also changed by {Role} on {KEY}" | Board card (048 T060) | 4 |
| Overlap line in the Thread panel | `ThreadPanel.tsx` moved to the new tokens (048 T097) | 7 |

## Open questions

Owner decisions, each with this plan's default:

- **Q1 (new, from 048)** Where the seven pages go once 048 removes the tab strip. Default: Overlap,
  the queue and Conflicts as sections of Review; Graph, Blame, Rebase, Stashes, Pull requests and
  Launchpad as views inside Review opened from the palette and from a change set, under the owner's
  2026-11-15 rule for features the design does not draw. T037.
- **Q2 (spec decision 3)** Approve and merge merges at once when the queue is empty. Default: as
  written; the alternative is that every merge waits for Merge next. T038.
- **Q3 (spec decision 1)** The queue's `stopped` state and the seven views are composed, not drawn.
  Default: composed, listed in 048's `seen.md`. T039.
- **Q4 (from spec 043)** Whether `gh` is a second transport for Create beside spec 015's connector.
  Default: no second transport in this spec; 043 asks the owner itself. T040.

## Project Structure

### Documentation (this feature)

```text
specs/013-review-in-full/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T002
└── tasks.md
```

### Source Code (repository root)

```text
crates/git-service/src/lib.rs            # conflicts, continue/abort, rebase plan and run, stashes, graph, blame
crates/git-service/src/conflict.rs       # NEW: conflict block parser (pure)
crates/tervin-work/src/{store,model}.rs  # merge_queue, merge_gate_results
crates/tervin-app/src/merge_queue.rs     # NEW: queue step, trial merge, gate rows
crates/tervin-app/src/{work,commands,lib}.rs
crates/tervin-app/tests/{overlap,merge_queue,git_history,pr_compose}.rs
ui/src/surfaces/review/, ui/src/surfaces/board/, ui/src/components/ThreadPanel.tsx, ui/src/lib/{api,strings}.ts
docs/ARCHITECTURE.md, docs/superpowers/TODO.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| Seventeen commands | Each is one git operation with its own confinement and its own failure words | One generic "run git" command would put an arbitrary argv behind the IPC surface |
| A queue table, not an in-memory list | A queue survives a restart and a `stopped` entry must still be there tomorrow | An in-memory queue loses an approval the person already gave |
| Five tasks blocked on other specs | The gates come from 001, 019, 020 and 022, the send from 015 | Building their pieces here would be second copies |

## Protected surfaces, as built from 2026-11-19

Read against `1caadf1a` (`origin/v3-p4-models`). Spec 048 has merged (#193), so the
`[UI: after 048 phase N]` tasks are no longer waiting on it. Two surfaces are protected and each
is reviewed on its own, with a verdict asked per piece so a piece that does not converge is taken
out without taking the others with it.

### Surface 1: the IPC command surface (T006, T007, T008, T025, T028, T030)

Every command below is registered in `crates/tervin-app/src/lib.rs`'s `generate_handler!` in the
same commit as its `api.ts` wrapper and its first `invoke()` caller in `ui/src`. Every `root`
argument goes through `confined_to_project` (the project, or a worktree this process cut and still
holds in `AppState.worktrees`), and nothing else names a directory. No command passes `--force`
or `-D`, pushes, fetches or reaches the network. None is classified by Tervin Rules, for the reason
`git_apply_hunks` gives (`commands.rs`): the subject is a git operation this process composes on a
person's press, not a command line; each write is a press, and each destructive one is confirmed in
place first, as Revert hunk is.

- **A. `overlap_report()` → `{ observed_at, rows: [{ path, in: [{ checkout, task_key?, task_id?,
  role_name?, thread_id?, live }] }], unread: [path] }`**. Read-only. Roots are the project checkout
  and every path in `AppState.worktrees`; nothing else is read. For a worktree, the changed paths
  are `git diff --name-only -z <merge-base(HEAD, project branch)>` (committed and uncommitted
  tracked work since it forked) plus `git ls-files --others --exclude-standard -z`; for the project
  checkout, its uncommitted paths. `status` alone (the spec's word) misses an agent's committed
  work, which is most of it. A path is a row when two or more roots changed it. A root is resolved
  to its Task by `Task.worktree` (canonicalised) and to its Thread by the registry; `live` is the
  same "session can continue" set `gate_list` uses, and is "not observed running in this window"
  when false, never "stopped". A root git cannot read is named in `unread` with git's words rather
  than dropped. No argument at all, so the webview cannot point it anywhere.
- **B. Conflicts.** `git_conflicts(root?)` → `[{ path, binary, blocks: [{ index, ours, theirs,
  base? }], problem? }]`, read-only: the paths `git status --porcelain=v2` reports as `u`
  (unmerged) in that root, and for each, the file read from the worktree and parsed by a new pure
  `git-service/src/conflict.rs` (7-character markers; `|||||||` base under diff3; a NUL byte is
  binary and no block is parsed; an unterminated marker is a `problem`, not a guess; a missing
  file, as in modify/delete, is a `problem`). `git_resolve_block(root?, path, index, ours, theirs,
  choice: ours | theirs | both | edited { text })` writes: `path` must be one git lists as unmerged
  in that root at the moment of the call, and the block at `index` must still hold the `ours` and
  `theirs` the caller drew, else it is refused as changed. The resolved file is written by `git
  apply` (a one-hunk patch covering the whole file, so its context fails on any byte that moved),
  never by Tervin opening the file for writing; then `git add -- path` only when no marker is left
  in the file, so a half-resolved file is never marked resolved. For a binary path the only
  choices are ours or theirs, run as `git checkout --ours|--theirs -- path` then `git add -- path`.
  `git_operation_continue(root?)` and `git_operation_abort(root?)` read
  `status().operation_in_progress` and run `git rebase --continue|--abort` or `git merge
  --continue|--abort`, refusing any other operation by name; continue runs with `GIT_EDITOR=true`
  so git's own prepared message is used and no editor opens. Every refusal returns git's stdout and
  stderr unedited.
- **C. History.** `git_graph()` → `{ lanes: [{ ref, label }], rows: [{ sha, parents, lane,
  subject, attribution }] }`, read-only: `git log --topo-order --max-count=500 --format=...` over
  the project's current branch and every `Task.branch` whose worktree is in the registry; a lane is
  the first of those refs, in that order, whose history holds the row. `git_blame_with_agent(root?,
  path)` → `[{ sha, start, lines, summary, attribution }]`, read-only: `git blame --porcelain --
  path` in the confined root, consecutive lines of one commit grouped. Attribution, for both: a
  commit whose body carries the `Co-Authored-By: {id} <{id}@tervin.invalid>` trailer
  `merge_squash` writes, and whose subject begins with the key of a Task on this project's board,
  names that Task, its Role and the runtime id, and the newest `SealedRun` whose `task_id` is that
  Task's (the run id `run_trace` opens); every row says "per the commit message", because the
  trailer and the key are text anyone can write and no record ties a sha to a Run (the verdict
  stores no commit sha). Anything else reads "no Tervin record for this commit". `git_log` (T024)
  keys `external` on the same trailer as well as `Tervin-Session:`, which nothing writes.
- **D. Rebase.** `git_rebase_plan(root)` → `{ target, target_sha, rows: [{ sha, subject, verb:
  "pick" }], command_line }`, read-only: `root` must be a registry worktree, not the project
  checkout; `target` is the project's current branch; rows are `git log --reverse
  target_sha..HEAD`. `git_rebase_run(root, target_sha, rows: [{ sha, verb: pick | squash | drop
  }])` writes: it re-reads the plan and refuses unless `target_sha` and the row shas, in order,
  equal it (so no row can be added, removed, reordered or named outside the range, and no `exec`
  or other verb can be written); writes the todo (`<verb> <sha>` lines only) to
  `data_dir()/rebase/<uuid>.todo`; runs `git rebase -i <target_sha>` in `root` with
  `GIT_SEQUENCE_EDITOR` set to `cp '<todo path>'` (shell-quoted) and `GIT_EDITOR=true`; removes the
  todo afterwards on every path. `command_line` is produced by the same function that builds the
  environment and argv. A conflict leaves the rebase in progress for B. Reword is not offered:
  with `GIT_EDITOR=true` it would change nothing, and a reworded message needs a second editor
  script this plan does not add.
- **E. Stashes.** `git_stash_list(root?)` → `[{ index, sha, subject }]`; `git_stash_show(root?,
  index, sha)` → `FileDiff[]` (`git stash show -p`); `git_stash_apply`, `git_stash_pop`,
  `git_stash_drop(root?, index, sha, confirm)`. Each write first checks `git rev-parse
  stash@{index}` equals `sha`, so a list that moved under the caller acts on nothing; drop does
  nothing unless `confirm` is true, which only the in-place confirmation sends.
- **F. `pr_compose(task_id)`** → `{ title, body, destination }`, read-only and offline: title
  "{KEY}: {title}", body from the Task's Spec (`read_spec`) and `render_run_trace_markdown` of the
  Task's newest Run, destination from `git remote get-url origin` parsed to "github.com
  owner/repo", a `file://` or bare path named as a local path, or the raw URL for any other host.
  Nothing is sent: there is no Create, and `nothing_leaves_this_machine.rs`'s `OUTBOUND` table is
  unchanged.
- **G. Reshaped records.** `ThreadClaim` gains `task_key`, `role_name`, `role_colour` (resolved
  host-side through the Task whose `thread_id` is the claim's Thread, and its `role_id`), and
  `GateReview` gains `role_name`, `role_colour`, `runtime_name` (the live Thread's runtime, else
  the runtime on the Task's newest `SealedRun`, else null, drawn "runtime not recorded") and
  `tests: TestSummary | null` (the newest Block of the Task's Thread with a test summary, null when
  none, never zeros). Fields are added, none removed or renamed.

#### Surface 1 after round 1 (`reviews/ipc-round1.md`: F GO, the rest NO-GO)

Each change answers a finding of round 1; anything not named here is as above.

- **Roots, for every piece (finding 1).** A `root` is `None` (the project checkout) or exactly the
  path of a registry worktree whose `ThreadWorktree.repo` is this project's repository (compared by
  `git rev-parse --git-common-dir`, canonicalised). A subdirectory is refused, so a nested
  repository's `.git` file cannot redirect a command. Every new git invocation that names a path
  runs with `GIT_LITERAL_PATHSPECS=1`, so a file called `:(top)` is that file; every new read runs
  with `GIT_NO_LAZY_FETCH=1`, so a partial clone answers with what it has and fetches nothing.
  Refs are passed as full object ids that git resolved, never as names the webview sent.
- **A (finding 6).** Only registry worktrees of this project's repository are read, by the same
  common-directory check. `live` is drawn "its session can take a prompt" (the observation it is),
  else "not observed running in this window".
- **B, binding (finding 2).** `git_conflicts` answers, per file, a `snapshot`: the worktree file's
  blob id (`git hash-object`) and its three index stages (`git ls-files -u`), as one string.
  `git_resolve_block` takes that `snapshot` instead of `ours`/`theirs`, recomputes it and refuses
  on any difference, so a block inserted above, a new merge or an edit since it was drawn acts on
  nothing.
- **B, fidelity (finding 2).** The worktree write is `git apply --whitespace=nowarn` (the
  command-line option overrides `apply.whitespace=fix`); a file whose attributes convert line
  endings so the raw-byte patch does not apply is refused in git's words. The index is written
  with exactly the resolved bytes, `git hash-object -w --path=<path> --stdin` then `git
  update-index --cacheinfo <stage-2 mode>,<oid>,<path>` (which collapses stages 1 to 3), never
  `git add` of whatever the worktree holds by then; an edit raced in after the apply shows as an
  ordinary unstaged change. It is staged only when no line of the resolved text begins with
  `<<<<<<<` or `>>>>>>>` of any length, so a file holding longer markers this parser does not read
  is never staged; such a file is reported with a `problem`. The pre-existing porcelain v2 parser
  read the stage-3 hash as an unmerged entry's path (`nth(8)` where the path is field 10, and a
  path with a space was cut); it is fixed first, in its own commit.
- **B, consent (finding 3).** `git_conflicts` also answers `operation`: `merge <MERGE_HEAD>` or
  `rebase <orig-head> onto <onto>`, read from the git directory. Continue and Abort take that
  string and refuse unless it is still the operation in progress. Abort's in-place confirmation
  says what it discards: "Abort returns this checkout to where the merge (or rebase) began.
  Resolutions made since then are lost, and git may not restore uncommitted changes that were
  there before it started."
- **C (finding 6).** A commit is attributed only when its subject begins with exactly `{KEY}: ` for
  a Task on this project's board and its body has the trailer; rows read "per the commit message:
  {KEY}, runtime {id}", then "current Role: {name}" and "the Task's latest Run: {id}", each named
  as what it is, never as the run that made the commit.
- **D (finding 4).** `git_rebase_run` also takes `head_sha`. `GIT_SEQUENCE_EDITOR` is `test
  "$(cat "$(git rev-parse --git-path rebase-merge/orig-head)")" = '<head_sha>' && cp '<todo>'`,
  POSIX-quoted, so git's own record of the tip it is rebasing must equal the tip the plan was read
  at, or the editor fails and git abandons the rebase before replaying anything (observed: "there
  was a problem with the editor", no `rebase-merge` left). A todo left by a process killed
  mid-run is a P3, not addressed.
- **E (finding 5).** Taken down to list, show and apply. Apply runs `git stash apply <sha>` with the
  object id the person saw, so no shifting `stash@{n}` is involved. Pop and drop are taken out:
  git offers no deletion conditional on the entry's object id, and they are deferred with this
  finding rather than given a lock of their own.
- **G (finding 6).** The Verdict sub labels each field as what it is: "current Role", "runtime last
  recorded" when it comes from a Run rather than a live Thread, and tests "reported in the output
  of {command}" (a parsed summary, not a run Tervin observed).

#### Surface 1 after round 2 (`reviews/ipc-round2.md`: G GO, F GO from round 1, the rest NO-GO)

Round 3 is the last. What does not converge there is taken out, not given more mechanism.

- **Every piece: no inherited repository (round 2, 1).** Every git process `git-service` starts
  has `GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE`, `GIT_OBJECT_DIRECTORY`,
  `GIT_ALTERNATE_OBJECT_DIRECTORIES`, `GIT_COMMON_DIR` and `GIT_NAMESPACE` removed from its
  environment, so the repository is the one found from the confined directory and nothing else.
  This applies to the existing commands too, which only narrows them.
- **Every piece: a partial clone is refused (round 2, 1).** Each command in A to E first runs `git
  config --get extensions.partialClone` in its root; when it is set, the command answers "This
  repository is a partial clone. Tervin does not run these git commands in it, because git could
  fetch from its remote to answer." and runs nothing else (A names the checkout in `unread`). This
  holds whatever version of git is installed, which `GIT_NO_LAZY_FETCH` alone does not.
- **A (round 2, 6).** `live` is drawn "its session can continue", the observation it is.
- **B (round 2, 1 and 2).** A conflicted path that is a symbolic link is listed with the problem
  "a symbolic link; resolve it with git" and nothing of it is read or resolved. A path is also
  refused, listed with a problem and given no blocks, when `git check-attr` reports any of
  `conflict-marker-size`, `filter`, `ident`, `working-tree-encoding` or `crlf` set for it, or
  `eol=crlf`, or when `core.autocrlf` is `true` or `input` or `core.eol` is `crlf`: in each, git can
  convert the bytes between what Tervin parsed and what lands in the worktree or the index, or
  markers of another length can hide in the file. Immediately before `update-index --cacheinfo`,
  the index stages are read again and must still be the snapshot's, so a resolution a pane staged
  in the meantime is refused rather than replaced; what remains is the moment between that read
  and git taking `index.lock`, which nothing outside git can close.
- **B abort (round 2, 3).** The `operation` token also carries the HEAD at which it was read and,
  for a rebase, `rebase-merge/done`'s line count, and for a merge the blob ids of every unmerged
  path's worktree file; a merge aborted and restarted against the same commit, or a resolution
  edited since, no longer matches. Abort's confirmation adds: "During a rebase, Abort also discards
  tracked edits made since it began, including ones unrelated to the conflict."
- **C (round 2, 6).** T024's change to `git_log` is taken out: `Commit.external` keeps reading only
  `Tervin-Session:`, so the palette's "committed through Tervin" badge is unchanged by this spec
  and is never earned by a trailer anyone can type. Graph and blame keep their own attribution,
  labelled "per the commit message".
- **D (round 2, 4).** The plan records the branch (`git symbolic-ref HEAD`; a detached HEAD is
  refused), `git_rebase_run` takes it, and the sequence editor also requires
  `rebase-merge/head-name` to equal it, so switching to another branch at the same tip replays
  nothing. The todo left by a process killed mid-run stays a P3.
- **E (round 2, 5).** Show also takes only the object id: `git stash show -p <sha>`, after
  checking that `sha` is in the list. No command in E takes a `stash@{n}`.

### Surface 2: the merge queue (T003, T014 to T018, its two commands)

A board schema step, two commands and a new Ledger moment. Reviewed separately from surface 1, and
built only if that review returns GO.

- **Schema step 6** in `crates/tervin-work/src/store.rs` (or the next free number when it lands):
  `merge_queue (id TEXT PRIMARY KEY, task_id TEXT NOT NULL UNIQUE REFERENCES tasks(id), position
  INTEGER NOT NULL UNIQUE, state TEXT NOT NULL CHECK (state IN ('queued','merging','stopped',
  'merged')), reason TEXT, rebased_tip TEXT, plan_id TEXT, enqueued_at TEXT NOT NULL, started_at
  TEXT, ended_at TEXT)` and `merge_gate_results (queue_id TEXT NOT NULL REFERENCES merge_queue(id),
  tool TEXT NOT NULL, run_id TEXT, verdict TEXT NOT NULL, observed_exit INTEGER, diff_hash TEXT)`.
  On open, a row left `merging` is rewritten `stopped` with "The app ended during this step;
  nothing after the last recorded step is known." and never `merged`.
- **The Task's status while queued.** Approve on a Task with nothing queued or merging is today's
  path unchanged (squash, cleanup, Done) plus a `merged` row. With something ahead, Approve answers
  the Pr gate and records the verdict, the Task stays `in_review` with the gate answered, and a
  `queued` row is appended; it becomes Done only when its step squashes. A Reject or Send back on a
  queued Task removes its row first.
- **A step** (`merge_queue_next`, a press, under `AppState.verdicts`): the head must be `queued`
  and nothing `merging`. Set `merging`; `git rebase <merge target>` in the Task's worktree; on
  failure set `stopped` with git's stdout and stderr and leave the rebase in progress for
  Conflicts; then the tests gate (the newest Block of the Task's Thread with a `TestSummary`;
  none is "no test run observed" and stops the entry, a failure stops it naming tests); then
  `squash_for_verdict` with the rebased tip as `source_tip` and `cleanup_approved`, the transition
  to Done, and `merged`. Tool gates from specs 001, 019, 020, 022 are absent rows until those exist.
- **The Ledger moment.** Each step appends one `Run` with `task_id`, actor Tervin, intent "merge
  queue step for {KEY}", `gate: observed`, outcome from the step, through `Store::append_run`, a
  sixth production call site; `ledger.rs`'s "Two moments, and no others" header is rewritten to
  name the five that exist and this one.
- **Commands:** `merge_queue_list()` and `merge_queue_next()`, no path arguments.
- **Fan-out sets** (T018) are not in this round: the trial merge and the sibling wait add a
  scratch worktree and a second wait state, and are left for a later round if this one holds.
