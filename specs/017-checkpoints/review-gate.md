# Review gate: spec 017, checkpoints

**Written**: 2026-11-19 (T003), on branch `wave-4-017-checkpoints` cut from `origin/v3-p4-models`
at `8219d6f8`. Every `file:line` below was read there that day; each is given with its symbol.
**Blocks**: T006, T007, T009, T012, T013 (and T015, which commits with T013). **Status**: round 1
not yet run. **Brief**: `docs/superpowers/plans/2026-11-19-017-review-brief.txt`, for a read-only
Codex run (`codex exec --sandbox read-only`, allowed by the owner on 2026-11-14).

## Why this is reviewed

`CLAUDE.md` names the IPC command surface in `tervin-app` and the SQLite schema in `block-engine`
as protected. This change adds one IPC command and one query predicate (no schema change). The
writer it wires is not on `CLAUDE.md`'s list, but it writes objects and a ref into the person's own
repository on every Block that finishes in a Thread worktree, so the same review covers it before it
is wired (T007).

## What is under review

| Item | Subject | Tasks | State |
|---|---|---|---|
| a | The writer, `GitService::write_checkpoint` | T004, T005, T008 | built in #180 (`crates/git-service/src/checkpoint.rs`) |
| b | The retention: one removal function deletes a Thread's refs | T010, T011 | built in #180 (`work::remove_thread_worktree`) |
| c | The trigger, `crates/tervin-app/src/checkpoints.rs` (new) | T006, T007, T009 | not built |
| d | The IPC read `checkpoint_list { threadId }` (new) | T012, T013 | not built |
| e | `Store::list_runs` gains a `thread_id` predicate | T012, T013 | not built |

### a. The writer (built)

`write` in `checkpoint.rs:166-269`. Six git children in the worktree, each through
`run_bounded` (`lib.rs:909`, which sets `GIT_TERMINAL_PROMPT=0`, stdin null, both streams piped,
and kills and reaps the direct child at one shared deadline):

1. `rev-parse --git-path index HEAD HEAD^{tree}`, with `GIT_OPTIONAL_LOCKS=0`;
2. `for-each-ref --format=%(committerdate:unix) %(objectname) %(tree) %(parent) -- <prefix>`, the
   Thread's newest checkpoint, with `GIT_OPTIONAL_LOCKS=0`;
3. the worktree's own index is **copied** (`std::fs::copy`) to
   `$TMPDIR/tervin-checkpoint-<pid>-<n>.index`, then `GIT_INDEX_FILE=<tmp> git add -A`;
4. `GIT_INDEX_FILE=<tmp> git write-tree`;
5. unless the tree **and** HEAD equal the newest checkpoint's (then that commit is reused),
   `git commit-tree <tree> -p HEAD --no-gpg-sign -m "tervin checkpoint\n\nBlock: <b>\nThread: <t>\n"`
   with `GIT_AUTHOR_NAME/EMAIL` and `GIT_COMMITTER_NAME/EMAIL` set to
   `Tervin <checkpoint@tervin.invalid>`;
6. `git update-ref refs/tervin/checkpoints/<thread>/<block> <commit>`.

The temporary index and its `.lock` are removed by a `Drop` guard on every exit (`TempIndex`,
`:155-164`). Thread and Block ids must be `[A-Za-z0-9_-]+` or the write is refused (`ref_component`,
`:81-91`). **Never written**: `HEAD`, `refs/heads/*`, `refs/tags/*`, `refs/stash`, the worktree's
index, any working file. **Written**: loose objects in the shared object store and one ref under
`refs/tervin/checkpoints/`. The command line is deliberately not in the message (a token on a
command line would otherwise sit in the object store). Ignored files are not captured: `git add -A`
honours `.gitignore`, `.git/info/exclude` and the person's `core.excludesFile`. An untracked file that
is not ignored (an unignored `.env`) **is** captured, stays in the local object store only, and
outlives its ref until git's own `gc` prunes it. Tests: `checkpoint.rs:355-588`, against real git.

### b. Retention (built)

`work::remove_thread_worktree(git, repo, path, records)` (`work.rs:1759-1778`): quarantine check,
`git worktree remove` without `--force`, then `delete_checkpoints(repo, <directory name>)`, which is
`for-each-ref` under the prefix and one `update-ref -d` per ref. A kept (dirty) worktree keeps its
refs because the remove fails first. Every removal path calls it; the source scan
`no_thread_worktree_is_removed_except_through_the_function_that_deletes_its_checkpoints` holds that.
A failed ref deletion is logged, not returned.

### c. The trigger (to build)

A new `crates/tervin-app/src/checkpoints.rs`:

```rust
pub const CHECKPOINT_BUDGET: Duration = Duration::from_secs(5);
pub fn after_finish(state: &Arc<AppState>, app: &AppHandle, block: &Block);
pub(crate) fn hold(worktree: &Path) -> ArcMutexGuard<..>;   // the per-path lock
pub(crate) fn forget(thread: &str);                         // drops remembered refusals
pub(crate) fn refusals(thread: &str) -> Vec<(String, String)>;
```

1. **Where it is called.** Twice, each **after** `block://finished` is emitted and on the same
   thread: in `handle_block_events`'s detached thread (`commands.rs:1274`, after the emit, outside
   the persist `match`, so a failed persist still checkpoints), and in `agent_blocks::apply`
   (`agent_blocks.rs:293-298`, after its emit), which covers both callers of `apply`
   (`commands.rs:1336`, the observed-pane thread, and `commands.rs:5384`, the launch event loop).
   `apply`'s first argument becomes `&Arc<AppState>` in place of `&Store` so it can reach the
   registry; it still persists through `state.store`.
2. **What qualifies.** `ended_at` is set and the Block's `cwd`, canonicalised, starts with
   (component-wise, `Path::starts_with`) a canonicalised `ThreadWorktree.path` in
   `AppState.worktrees`. The registry key is the Thread named in the ref. The Block's own
   `thread_id` is not used: a PTY Block has none, and the ref records whose worktree it is.
   The project checkout and any directory not in the registry are never written (Decision 1).
3. **Off every caller's thread.** `after_finish` copies the id, `cwd` and `ended_at` and spawns one
   `std::thread`; the registry read, the `canonicalize` and the write all happen there. Nothing on
   the PTY pump or the launch event loop waits on git.
4. **Serialised per worktree path.** A process-wide `Mutex<HashMap<PathBuf, Arc<Mutex<()>>>>`
   (one entry per worktree path for the session). The write waits for the path's lock at most
   `CHECKPOINT_BUDGET`; past that it is refused with "No checkpoint: an earlier checkpoint of this
   worktree was still being written." so threads waiting on one worktree are bounded by
   (Blocks finishing per second) x 5 s. Under the lock, if the worktree directory no longer exists
   the write is skipped and **no event is sent** (a removed worktree has nothing to record, and
   `run_bounded` would otherwise report the missing directory as a missing git, issue #238).
5. **The removal takes the same lock.** `remove_thread_worktree` holds `hold(path)` across
   `remove_worktree` and `delete_checkpoints`, so a write in flight finishes (and its ref is then
   deleted) or starts after the directory is gone (and is skipped). Without this a write could
   create a ref after its worktree's refs were deleted, and that ref would outlive the worktree.
   It also calls `forget(thread)`.
6. **The budget.** `write_checkpoint(.., CHECKPOINT_BUDGET)`. Five seconds: nothing waits on the
   write, so it bounds thread occupancy and disk work, not latency; above the non-held hook's 3.5 s
   `HOLD_BUDGET` (`agent-runtime/src/claude/hooks.rs`). Past it the direct git child is killed and
   reaped, no ref is written, the refusal reads "No checkpoint: the write exceeded 5 s".
7. **The event.** `block://checkpoint`, emitted once per qualifying Block that was attempted:
   `{ block_id, thread_id, checkpoint: { id: "cp_<7 hex>", reference, commit, tree, parent, clean,
   unchanged_since } | null, refusal: string | null }`, exactly one of the two non-null. The
   refusal string is `CheckpointRefusal`'s `Display`. A refusal is also remembered in memory for
   the session, keyed by Thread, so `checkpoint_list` can draw the refused row; nothing persists it.
8. **What it does not do.** No restore verb, no write to any working file, no push, no network.

### d. `checkpoint_list { threadId }` (to build)

A `#[tauri::command]` in `commands.rs`, registered in `lib.rs`'s `generate_handler!`, with its one
caller `checkpointList(threadId)` in `ui/src/lib/api.ts` committed with the Runs panel (T015).
**Reads only**; runs on `blocking`. Steps:

1. `store.get_thread(thread_id)`; none is the error `no_such_thread`.
2. The Thread's recorded `worktree` (`Thread.worktree`, set at `commands.rs:5301` by
   `register_launched_thread`, the one owner of composer and Board launches, which also inserts the
   registry entry at `:5287-5292`; written by Tervin, never by the webview). None: the reply `{ kind: "project_checkout" }`. Some, and not a directory:
   `{ kind: "removed" }`. Some and a directory: `{ kind: "worktree", rows }`. The path is never
   taken from the IPC argument; the argument is only a Thread id, used as a key and, through
   `ref_component`, inside a ref pattern.
3. `git.checkpoints(worktree, thread)` (one `for-each-ref`, `checkpoint.rs:114-139`, extended to
   also read `%(parent)`); then one `git rev-parse <parent>^{tree} ..` for every distinct parent;
   then one `git diff --shortstat <prev> <commit>` per row whose tree differs from both its parent's
   tree and the previous row's tree. All ids are hex git printed.
4. The Blocks: `store.query_blocks` with `cwd_prefix = worktree`, newest first, `limit` 1000,
   filtered to the ids that have a ref or a remembered refusal. A ref whose Block is not in that
   read is still a row, with `block: null`; the interface says the command was not read.
5. The refusals of the Thread's Runs: `store.list_runs(.., thread_id = Some(t), 200, cursor)`, paged
   until a short page, keeping `outcome == refused`.
6. Rows, oldest first by the Block's `started_at` (rows with no Block last):
   `{ block_id, block: BlockSummary | null, checkpoint: { id, reference, commit, change } | null,
   refusal: string | null, refused_after: bool }`, where `change` is exactly one of
   `{ kind: "clean" }` (tree equals its parent's tree, which was HEAD at the write),
   `{ kind: "unchanged_since", id }` (tree equals the previous row's), or
   `{ kind: "changed", files, insertions, deletions }` (git's shortstat against the previous row's
   commit, or the parent for the first row). One enum, so a row cannot be two of them.
   `refused_after` is true when a refused Run of the Thread started after this row's Block ended
   (`started_at + duration_ms`) and before the next checkpoint row's Block ended.

### e. `Store::list_runs` gains `thread_id`

`run_list_query` (`store.rs:2615`) gains `thread_id = ?` beside `task_id` and `spec_hash`, on the
existing `thread_id` column and its existing `runs_thread` index (`store.rs:577`). No schema change,
no `SCHEMA_VERSION`. `RunFilter` and the `run_list` IPC command are **not** changed: the spec's
`RunFilter.thread_id` (FR-006) is replaced by computing `refused_after` in the host, so the webview's
`run_list` surface stays as it is.

## What could go wrong (the author's own list)

1. A git child Tervin starts in a worktree runs the repository's configured programs: `core.fsmonitor`
   on `add`, a `filter.<driver>.clean` (git-lfs) on `add`, and the `reference-transaction` hook on
   `update-ref`. Tervin already runs `git status` in the same worktrees; an agent in that worktree
   already has a shell there. Open question: should the writer pass `-c core.hooksPath=/dev/null`
   and `-c core.fsmonitor=false`?
2. The kill reaches the direct git child only; a filter it started (git-lfs) can outlive the
   deadline. T002 notes the same for an alias.
3. An untracked, unignored secret is captured into the local object store and outlives the ref
   until `gc`. `SECURITY.md` gains that sentence (T021).
4. A large untracked file costs disk when hashed; the budget bounds the time, not the bytes already
   written as loose objects before the kill.
5. A Block whose `cwd` is inside a worktree but whose command `cd`'d elsewhere checkpoints the
   worktree it started in; the row names the Block, not a claim about what the command touched.
6. A command still writing after its completion event can leave later bytes out of the tree; the
   row never claims otherwise.
7. `checkpoint_list` costs one git child per changed row; a Thread with hundreds of Blocks costs
   hundreds of `git diff --shortstat` on a blocking thread when the panel opens.

## Questions for the reviewer

1. Can any of the six children write `HEAD`, a branch, a tag, `refs/stash`, the worktree's index or
   a working file, under any repository state (no commits yet, detached HEAD, a sparse checkout, a
   submodule, a worktree whose index is locked, a bare main repository)?
2. Can the temporary index outlive a write, or be shared by two writes?
3. Does the trigger write anywhere other than a registered Thread worktree, for example through a
   Block `cwd` that is a symlink into one, or a prefix match (`/w/thr_1` against `/w/thr_10`)?
4. Can a ref outlive its worktree through an ordering of a finishing Block and a removal?
5. Can `checkpoint_list` read or run git anywhere the Thread record does not name, given only the
   webview's `threadId`?
6. Is any sentence (the refusals, `clean`, `unchanged_since`, `refused_after`) ever drawn for a state
   it does not describe?
7. Does anything here make the card seal later than it does today?
