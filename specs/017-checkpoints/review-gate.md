# Review gate: spec 017, checkpoints

**Written**: 2026-11-19 (T003), on branch `wave-4-017-checkpoints` cut from `origin/v3-p4-models`
at `8219d6f8`; amended the same day after round 1. Every `file:line` below was read on that branch
that day; each is given with its symbol. **Blocks**: T006, T007, T009, T012, T013 (and T015, which
commits with T013).

**Status**: round 1 ran at `29c4c9a7` and is recorded verbatim in
[review-round1.md](review-round1.md): **NO-GO for c and d, GO for e**, with two P1 and seven P2
findings, three of them against the built writer and retention (a, b). This file is amended for
round 2: every section below states the design as it now stands, each change marked **R1-n** after
the finding it answers, and "Round 1 findings and answers" at the end lists them. Several answers
**remove** mechanism (the writer no longer reuses a commit, the trigger no longer keeps a lock per
path or a timed wait, the read no longer joins by directory). **Briefs**: round 1
`docs/superpowers/plans/2026-11-19-017-review-brief.txt`, round 2
`docs/superpowers/plans/2026-11-19-017-review-brief-round2.txt`, both for a read-only Codex run
(`codex exec --sandbox read-only`, allowed by the owner on 2026-11-14).

## Why this is reviewed

`CLAUDE.md` names the IPC command surface in `tervin-app` and the SQLite schema in `block-engine`
as protected. This change adds one IPC command and one query predicate (no schema change). The
writer it wires is not on `CLAUDE.md`'s list, but it writes objects and a ref into the person's own
repository on every Block that finishes in a Thread worktree, so the same review covers it.

## What is under review

| Item | Subject | Tasks | State |
|---|---|---|---|
| a | The writer, `GitService::write_checkpoint` | T004, T005, T008 | built in #180; **amended design** (R1-1, R1-2, R1-3, R1-4, R1-5, R1-8) to be built before c |
| b | Retention: one removal function deletes a Thread's refs | T010, T011 | built in #180; **amended design** (R1-1, R1-6) to be built before c |
| c | The trigger, `crates/tervin-app/src/checkpoints.rs` (new) | T006, T007, T009 | not built |
| d | The IPC read `checkpoint_list { threadId }` (new) | T012, T013 | not built |
| e | `Store::list_runs` gains a `thread_id` predicate | T012, T013 | not built; **GO in round 1** |

### a. The writer, as amended

`write` in `crates/git-service/src/checkpoint.rs`. **Every** git child the writer or
`delete_checkpoints` starts goes through `run_bounded` (`lib.rs:909`) and carries, before its
subcommand, `-c core.hooksPath=/dev/null -c core.fsmonitor=false -c core.splitIndex=false`
(**R1-2**, **R1-3**), and the environment `GIT_TERMINAL_PROMPT=0`, `GIT_NO_LAZY_FETCH=1`
(**R1-5**), with `GIT_DIR`, `GIT_WORK_TREE`, `GIT_COMMON_DIR`, `GIT_INDEX_FILE`,
`GIT_OBJECT_DIRECTORY`, `GIT_ALTERNATE_OBJECT_DIRECTORIES`, `GIT_NAMESPACE`, `GIT_CONFIG_PARAMETERS`
and `GIT_CONFIG_COUNT` removed from what Tervin's own process would otherwise pass on (**R1-5**); the
writer sets `GIT_INDEX_FILE` itself where it means to. The children, at one deadline:

1. `git config --name-only --get-regexp ^filter\.` (exit 1, no names, is the ordinary answer):
   every configured filter driver. **R1-2.**
2. `git rev-parse --git-dir --git-common-dir HEAD HEAD^{tree}`. The canonicalised common dir must
   equal the canonicalised `<repo>/.git` of the registered `ThreadWorktree.repo`, which the caller
   now passes (`write_checkpoint(worktree, repo, thread, block, budget)`); otherwise the write is
   refused with "No checkpoint: the worktree's directory no longer belongs to the repository it was
   cut from." A repository whose `.git` is not a directory at its root (`--separate-git-dir`) is
   refused by the same check: an absence, never a write elsewhere. **R1-5.**
3. The worktree's own index (`<git-dir>/index`) is copied to `<git-dir>/tervin-checkpoint-<pid>.index`
   with `O_EXCL` (`OpenOptions::create_new`), so a leftover from a killed process is never reused:
   it is removed and the write refused once ("No checkpoint: a temporary index from an earlier
   attempt was in the way; it has been removed."). `<git-dir>` is the linked worktree's own
   administrative directory under the main repository's `.git/worktrees/<name>/`, never a checkout
   and never `$TMPDIR`; `git worktree remove` deletes that directory, so even a leftover leaves with
   the worktree. A `Drop` guard removes the file and its `.lock` on every exit. **R1-3.**
4. `GIT_INDEX_FILE=<tmp> git <-c as above> -c filter.<name>.clean= -c filter.<name>.process= -c
   filter.<name>.required=true ... add -A`, those three `-c` per driver name from step 1. A file that
   would be cleaned by a configured filter makes `add` fail with git's own
   "fatal: <path>: clean filter '<name>' failed" **without running the filter's program** (observed
   on git 2.54.0: a `clean` command that appends to a file did not run, and `add` exited 128; with
   no such file in the worktree the same `add` exited 0). The write is then refused with "No
   checkpoint: a changed file uses the clean filter '<name>', which a checkpoint does not run." A
   driver name containing `=` or a newline is refused before any `-c` is built. **R1-2.**
5. `GIT_INDEX_FILE=<tmp> git write-tree`.
6. `git commit-tree <tree> -p <HEAD> --no-gpg-sign -m "tervin checkpoint <unix ms>\n\nBlock:
   <b>\nThread: <t>\n"`, author and committer `Tervin <checkpoint@tervin.invalid>` through the
   environment. The subject carries the capture time in milliseconds, which is what the read orders
   by and dates against (**R1-8**). **Every Block gets its own commit**: the reuse of the newest
   checkpoint's commit is removed with `latest()`, so a commit's message and date always describe the
   capture that wrote it (the tree is reused by git anyway, so an unchanged worktree costs one small
   commit object and no blob). `Checkpoint.unchanged_since` is removed; "unchanged" is the read's
   comparison of trees (d). **R1-8.**
7. `git update-ref --no-deref <ref> <commit> ""`, with the empty old value, so it only
   **creates**: a ref that already exists under that name
   (a symbolic ref planted there, or anything else) makes it fail and nothing is followed or moved.
   **R1-1.** If the deadline expires during this step, the ref is read back with
   `git rev-parse --verify --quiet <ref>` (`--no-deref` writes cannot have made it symbolic) before
   anything is said: it names this commit (the write is reported as written) or it does not (the
   refusal stands). **R1-4.**

**Never written**: `HEAD`, `refs/heads/*`, `refs/tags/*`, `refs/stash`, any existing ref, the
worktree's index or its backing files, any working file. **Written**: loose objects, one new ref under
`refs/tervin/checkpoints/`, and a transient file in the worktree's administrative directory.
**No program the repository configures runs**: hooks and fsmonitor are off, and a configured clean
or process filter refuses the write instead of running (**R1-2**). With those excluded, `add`,
`write-tree`, `commit-tree` and `update-ref` start no child of their own, which is what makes the
direct-child kill sufficient (**R1-4**, answering the descendant case by removing the descendants).

### b. Retention, as amended

`work::remove_thread_worktree(git, repo, path, records)`: quarantine check; then, holding the
writer's process-wide lock (c.4), `git worktree remove` without `--force`, then
`delete_checkpoints(repo, <directory name>)`. Amended:

- each deletion is `git update-ref --no-deref -d <ref> <listed commit>`, so a symbolic ref under the
  prefix is deleted as itself and never followed to a branch, and a ref that moved since the listing
  is left alone (**R1-1**);
- a failed deletion no longer stops the loop: every ref is attempted and the first error returned
  after (**R1-6**);
- **recovery** (**R1-6**): the same call then lists every ref under `refs/tervin/checkpoints/` in
  that repository and deletes, the same way, the refs of any Thread whose directory
  `<worktrees_dir>/<thread>` (`path.parent()`) does not exist and which is not in the registry. So
  refs left by an app exit between the two steps, or by a deletion that failed, leave at the next
  removal of any Thread worktree of that repository. A kept worktree's directory exists, so its
  refs are never swept;
- a failure is still logged rather than returned, because the checkout is already gone and calling
  the removal failed would be false; the recovery is what makes the log not the end of it.

### c. The trigger, as amended

A new `crates/tervin-app/src/checkpoints.rs`:

```rust
pub const CHECKPOINT_BUDGET: Duration = Duration::from_secs(5);
/// How many writes may wait for the writer; more is refused (R1-9).
const QUEUE: usize = 32;
pub fn after_finish(state: &Arc<AppState>, app: &AppHandle, block: &Block);
pub(crate) fn hold() -> MutexGuard<'static, ()>;    // the writer's one lock
pub(crate) fn refusals(thread: &str) -> Vec<(String, String)>;
pub(crate) fn forget(thread: &str);
```

1. **Where it is called.** As before, after `block://finished` is emitted on both finish paths:
   `handle_block_events`'s detached thread (after the emit, outside the persist `match`), and
   `agent_blocks::apply` (after its emit; both callers), whose first argument becomes
   `&Arc<AppState>`.
2. **Qualification is in memory and on the caller's thread** (**R1-9**, **R1-5**): `ended_at` set,
   `host == "local"` (the value both the PTY builder and `agent_blocks` write for a local Block, so
   an SSH Block reporting the same path never qualifies), and the Block's `cwd` string, as a `Path`,
   `starts_with` a registered `ThreadWorktree.path` (component-wise, so `/w/thr_1` does not match
   `/w/thr_10`). **No `canonicalize`, no filesystem call**: the registered path is git's own
   resolved answer, and a `cwd` that reaches the worktree only through a symlink alias does not
   qualify (an absence, never a write elsewhere). A Block that does not qualify costs a registry
   read and nothing else.
3. **Admission is bounded and does not block** (**R1-9**): one writer thread for the process,
   started on first use, reading a `std::sync::mpsc::sync_channel(QUEUE)`. A qualifying Block is
   `try_send`; a full queue emits, at once, the refusal "No checkpoint: 32 checkpoints were already
   waiting to be written." So no thread is spawned per finish, the agent event loop never waits, and
   the PTY finish worker's resources are untouched.
4. **One lock**: the writer thread holds a process-wide `Mutex<()>` across each write, and
   `remove_thread_worktree` holds the same lock across its removal and its ref deletions. Under the
   lock the writer re-reads the registry for the Thread and checks with `symlink_metadata` that the
   registered path is still a directory and not a symlink; if either fails, nothing is written and
   **no event is sent** (the worktree is gone or is not the one registered; issue #238 is why the
   missing directory is not left to git). So a write and a removal are strictly ordered: a write
   that runs first has its ref deleted by the removal; a write that runs second finds no
   registration and writes nothing (**R1-6**). The per-path map and the timed lock wait are
   removed.
5. **The budget.** `write_checkpoint(worktree, repo, thread, block, CHECKPOINT_BUDGET)`. Five
   seconds, a bound on the writer thread's occupancy and disk work, not on latency, since nothing
   waits; above the non-held hook's 3.5 s `HOLD_BUDGET`. Time spent queued is not in it: the queue's
   bound is its length (**R1-4**: an attempt is bounded by QUEUE x 5 s of wait and 5 s of work).
6. **The event.** `block://checkpoint`: `{ block_id, thread_id, checkpoint: { id: "cp_<7 hex>",
   reference, commit, tree, parent, clean } | null, refusal: string | null }`, exactly one of the
   two set. The chip's title says "written after this Block finished" (**R1-8**: the capture is
   asynchronous), not the design's "written when". A refusal is remembered in memory for the
   session, keyed by Thread, so `checkpoint_list` can draw it; `forget(thread)` drops them when the
   Thread's worktree is removed.

### d. `checkpoint_list { threadId }`, as amended

A `#[tauri::command]` in `commands.rs`, registered in `generate_handler!`, with its one caller
`checkpointList(threadId)` in `ui/src/lib/api.ts` committed with the Runs panel. Reads only; runs
on `blocking`.

1. **Which checkout** (**R1-5**, **R1-7**). Only a worktree **registered in this window**
   (`AppState.thread_worktree(&id)`, which carries `repo`) is read, and only after the same checks
   as c.4 and a.2 (a directory, not a symlink; the common dir is `<repo>/.git`). Replies:
   - `{ kind: "none" }` when the Thread's record says Tervin cut no worktree for it
     (`Thread.worktree` is null): "This Thread has no worktree of its own, and only a Thread's own
     worktree is checkpointed.";
   - `{ kind: "unavailable" }` for every other case without a verified registered worktree (never
     registered in this window, removed, unmounted, replaced): "This Thread's worktree is not open
     in this window, so its checkpoints are not read here." The spec's "removed on <date>" and
     "ran in the project checkout" are dropped: nothing records a removal date, and a missing
     directory is not evidence of removal;
   - `{ kind: "rows", rows, more }` otherwise.
2. **The refs**: one `for-each-ref --format=%(refname) %(objectname) %(tree) %(parent)
   %(contents:subject)` under the Thread's prefix; a row is kept only when `objectname`, `tree` and
   `parent` are 40 or 64 hex digits and the subject parses as `tervin checkpoint <unix ms>`; a ref
   that does not is not a checkpoint this writer made and is not drawn (**R1-7**). Ordered by the
   capture time in the subject, which is capture order because the writer is one thread (**R1-8**).
   **Bounded** (**R1-9**): the newest 100 captures are read further; `more` says there were more.
3. **Per row, at most two children for the page as a whole plus one per changed row**: one
   `git rev-parse <parent>^{tree} ...` for the distinct parents; then for each row whose tree differs
   from both its parent's tree and the previous capture's tree, `git diff-tree -r --no-renames
   --ignore-submodules=none --shortstat <previous capture's commit or the parent> <commit>` (plumbing,
   explicit options, so `diff.*` configuration cannot empty it) (**R1-7**). Same `-c` and environment
   as a. **At most 100 `diff-tree` children per call.**
4. **`change`**, exactly one of: `{ kind: "same_as_head" }` when the tree equals its parent's tree
   (copy: "Same files as the commit it was on." **R1-7**: tree equality with the parent, not a claim
   about the index or `git status`); `{ kind: "unchanged_since", id }` when it equals the previous
   capture's tree; `{ kind: "changed", files, insertions, deletions }` from the shortstat; or
   `{ kind: "unknown" }` when the shortstat was empty for distinct trees or could not be read,
   which draws no sentence.
5. **The Blocks**, joined **by the ref's Block id**: `store.get_block(id)` for each row on the page
   (at most 100); `command`, `status`, `exit_code`, `ended_at`, and `parsed.tests` are sent, never
   output. A row whose Block is not in the store is still a row, with `block: null`, and draws "a
   Block this window did not record" (**R1-8**: no directory query, no limit applied before the join).
6. **`refused_after`**: true when a Run of the Thread with `outcome == refused`
   (`store.list_runs(.., thread_id = Some(t), 200, cursor)`, paged until a short page, e) started
   **after this capture's time and before the next capture's** (**R1-8**: capture times, not Block
   start or end); false otherwise. Remembered refusals (c.6) are rows with `checkpoint: null` and the
   refusal sentence, placed by their Block's `ended_at` when the Block is in the store, else last.

### e. `Store::list_runs` gains `thread_id` (GO in round 1)

`run_list_query` gains `thread_id = ?` beside `task_id` and `spec_hash`, on the existing column and
its `runs_thread` index. No schema change. `RunFilter` and `run_list` are not changed.

## What could go wrong (the author's list, with round 1's dispositions)

1. Configured programs: hooks and fsmonitor off, filters refused (a.4). Round 1: OPEN; answered.
2. Descendants surviving the kill: no child starts one once (1) holds (a, last paragraph). Round 1:
   OPEN; answered by removing the descendants.
3. An untracked, unignored secret is captured into the local object store and outlives its ref
   until `gc`; **a push configured to mirror every ref (`remote.<name>.mirror`) sends
   `refs/tervin/*` and what they reach**. `SECURITY.md` and the spec say both, and no longer claim
   "only by a refspec a person types" (**R1-2**). Keeping checkpoints out of the project's object
   store (a separate repository) is not built: it is the mechanism this review would otherwise add,
   and the honest sentence is the smaller change. Round 1: OPEN.
4. Large-file disk cost: CLOSED in round 1.
5. A command that changes directory: CLOSED in round 1.
6. Writes after completion, and a capture that waited in the queue: the copy says "after", the read
   dates by capture time (c.6, d.6). Round 1: OPEN; answered.
7. Read fan-out: bounded at 100 rows and 100 `diff-tree` children per call (d.2, d.3). Round 1:
   OPEN; answered.
8. (new) The ignore rule: a file that is already tracked is captured even if a later ignore pattern
   matches it, as git stages it; the documents say "ignored and untracked" (round 1 P3).

## Round 1 findings and answers

| Finding | Severity | Answer | Where |
|---|---|---|---|
| 1. A symbolic ref under the prefix moves or deletes a branch | P1 | `update-ref --no-deref` with the empty old value (create only) to publish; `--no-deref -d <ref> <listed commit>` to delete | a.7, b |
| 2. Filters, hooks, a mirror push | P1 | hooks and fsmonitor off; a configured clean or process filter refuses the write without running (observed); the mirror push stated in `SECURITY.md` and the spec rather than prevented | a, a.4, list item 3 |
| 3. `TMPDIR` in a checkout; split index | P2 | the temporary index lives in the worktree's own administrative directory, created exclusively, removed by `Drop` and by `git worktree remove`; `core.splitIndex=false` | a.3, a |
| 4. The deadline: descendants, a blocking hook, pipes, the copy | P2 | no descendants once hooks and filters are excluded; an expired publish is read back before anything is said; queue wait bounded by its length | a.7, c.5 |
| 5. The path can select a different checkout; `GIT_DIR`; SSH Blocks; lazy fetch | P2 | in-memory qualification without canonicalising; `host == "local"`; a symlink or unregistered path refused under the lock; the common dir checked against the registered repo; the repository selectors removed from the environment; `GIT_NO_LAZY_FETCH=1` | a, a.2, c.2, c.4, d.1 |
| 6. Removal can succeed with live refs | P2 | every ref attempted; a sweep of refs whose Thread directory is gone at each removal in the repository; the busy-lock refusal removed with the timed wait | b, c.4 |
| 7. Clean, shortstat, removed, project checkout without the fact | P2 | "Same files as the commit it was on"; plumbing `diff-tree` with explicit options; `unknown` draws nothing; `none` and `unavailable` say only what the record and the registry show | d.1, d.3, d.4 |
| 8. Unchanged, baselines and `refused_after` against the wrong point | P2 | capture time in the subject, capture order from one writer; no commit reuse; Blocks joined by id; refusals dated against captures; the chip's title says "after" | a.6, c.6, d.2, d.5, d.6 |
| 9. Unbounded aggregate work | P2 | no thread per finish: one writer, a 32-slot queue, `try_send`; the read bounded at 100 rows | c.2, c.3, d.2, d.3 |
| P3 tasks alignment; tracked-but-ignored | P3 | tasks.md amended with these designs; the documents qualify the ignore rule | tasks.md, list item 8 |

## Questions for round 2

1. Does each answer above close its finding? For each, CLOSED or OPEN with a concrete input.
2. Does any amendment introduce a new way to write outside `refs/tervin/checkpoints/` and the
   object store, to run a configured program, to send anything off the machine, or to say a
   sentence the facts do not support?
3. GO or NO-GO for building a (amended), b (amended), c, d and e as written here.
