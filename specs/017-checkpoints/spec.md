# Feature Specification: Checkpoints, a record per Block, and the view that rewinds to one

**Feature Branch**: `017-checkpoints` | **Created**: 2026-11-03 | **Status**: Built, except the owner's questions (T023, T025); see below
**Input**: Parity finding 4 (`docs/research/2026-09-19-design-parity.md:377`); the design's
checkpoint chip and `Rewind here` (`Tervin.dc.html:225-226`) and the Runs panels "Checkpoints on
run_T1" and "Replay" (`:1338-1345`); `docs/superpowers/TODO.md:256-259`. Rewind's display half is
`.superpowers/sdd/2026-09-19-design-fidelity/spec-rewind.md` and `plan-rewind.md`; this spec is the
other half: what writes a checkpoint, its cost, its untracked-files rule, and the two Runs panels.

## Status (2026-12-22)

Checkpoints are built, in a store of Tervin's own and never in the project: before each prompt and
after each command that finishes in an agent's worktree, with the chip, the Runs panel and a restore in
Review. docs/ARCHITECTURE.md, "A checkpoint is taken before each prompt and after each command", is
what the product does; [tasks.md](tasks.md) says where it departs from the sections below, which are the
specification as first written. The next section is the record of why the first form was taken out.

## Status after review (2026-11-19)

**Built: User Story 4, Replay.** **Deferred: User Stories 1, 2, 3, 5 and 6, and FR-001 to FR-008
and FR-011**, everything that writes, keeps, lists or draws a checkpoint. Three rounds of read-only
design review ([review-round1.md](review-round1.md), [review-round2.md](review-round2.md),
[review-round3.md](review-round3.md); the designs in [review-gate.md](review-gate.md)) returned
NO-GO for the writer, its retention, the trigger and the read each time. Writing into the person's
repository could reach a branch through a planted symbolic ref, run a hook, filter or fsmonitor the
repository or the person configured, or travel with a mirror push; moving the record into a store
Tervin owns still freshened the project's objects through `alternates`, could not prove the store
was Tervin's or local, captured a different set of files depending on its own history, and could
attribute a Codex command to the wrong directory (#243). The checkpoint writer built in #180, its
bounded runner and the ref deletion on worktree removal were taken out of the tree with this
status. **Nothing in the tree writes a checkpoint**, so nothing below that describes one describes
the product. The sections below are the specification as written, kept for whoever resumes it;
a resumption starts from round 3's "What must change before building".

Three statements below were found untrue by the review and are not to be built as written:
"refs leave the machine only by a refspec a person types" (a remote configured with
`mirror = true` sends every ref); "ignored files are never captured" (a file that is already tracked
is staged even when an ignore pattern matches it); and FR-002's list of
what is never written (round 2 found a split index's backing file, round 3 the project's object
timestamps).

## Context

The earlier draft called the design self-contradictory. `TODO.md:259` re-read it on 2026-09-26: a
checkpoint is a **record** (`Tervin.dc.html:1340` "Worktree clean at this point") and a rewind is a
**view** (`:226` "The worktree is not touched"); both are true, and what was open is what writes
the record.

- **Nothing in the tree writes a checkpoint.** `git grep -i checkpoint` over `crates/*/src` and
  `ui/src` finds a WAL comment (`crates/block-engine/src/store.rs:5365`), a doc comment
  (`crates/tervin-app/src/commands.rs:6033`) and the test helper `spec_checkpoint`
  (`crates/tervin-app/src/work.rs:356,2443,2449,4120`); `git grep -i rewind` finds only
  `file.rewind()` (`crates/terminal-core/src/daemon/server.rs:867`). `git-service/src/` holds no
  ref, stash or tree writer.
- **A Block already carries the join.** `Block { cwd, thread_id, ended_at, git: GitContext, .. }`
  (`crates/block-engine/src/model.rs:178-205`); `GitContext { repo_root, branch, dirty, head_sha }`
  (`:120-125`) is filled from the shell hook's OSC meta (`crates/block-engine/src/builder.rs:690-695`)
  and nothing writes `head_sha` on that path. `TestSummary` (`:152-157`) reaches the window as
  `BlockSummary.tests` (`ui/src/lib/api.ts:65`) and is what "74 passed" is drawn from.
- **Two paths finish a Block; both persist, then emit.** PTY: `upsert_block`, `record_block`,
  `app.emit("block://finished")` on a detached thread (`crates/tervin-app/src/commands.rs:1172-1209`;
  a failed persist still emits, `:1203-1209`). Agent: `command.*` events become Blocks with a
  synthetic pane id `thread:<id>` and the event's own `cwd`
  (`crates/tervin-app/src/agent_blocks.rs:8-9,71-72,86-95`); `apply` upserts and emits synchronously
  on the event path (`:228-240`, from `commands.rs:1269-1271`).
- **A Thread worktree is a registry entry.** `ThreadWorktree { path, cwd, repo, branch }`
  (`crates/tervin-app/src/state.rs:94-107`) in `AppState.worktrees` (`:1003`; `thread_worktree()`
  `:1532`, `worktree_roots()` `:1523`), cut as `<worktrees_dir>/<thread_id>`
  (`crates/tervin-core/src/paths.rs:62-64`, `crates/tervin-app/src/work.rs:3717`). End of life:
  `retire_worktree` (`commands.rs:3974-4005`, `remove_worktree(force=false)` then `delete_branch`)
  from `thread_stop` (`:5146-5171`) and the verdict's approve path (`work.rs:1613,1622`).
- **`git-service` shells out and never prompts**: `run` sets `GIT_TERMINAL_PROMPT=0` and
  `GIT_OPTIONAL_LOCKS=0` (`crates/git-service/src/lib.rs:197-227`), `run_write` keeps both streams
  (`:232-246`), `status` is `--porcelain=v2 --untracked-files=normal -z` (`:263-273`),
  `for-each-ref` is already used (`:471,495`), `merge_squash` names its co-author under RFC 2606's
  `.invalid` (`:689-692`). Tests run real `git` in a `TempRepo` with `GIT_CONFIG_GLOBAL=/dev/null` and
  `commit.gpgsign false` (`:1000-1044`).
- **The ledger holds the refusal the second design row names.** `record_refusal` writes
  `thread_id: Some`, `block_id: None`, `outcome: Refused` (`crates/tervin-app/src/ledger.rs:267-304`);
  `SealedRun` carries `thread_id`, `block_id`, `gate`, `outcome` (`api.ts:1564-1598`). `RunFilter`
  is `task_id, spec_hash, limit, cursor` (`work.rs:773-779`): a Thread's refusals cannot be read by
  Thread today.
- **Runs is a `Table` over `SealedRun`** (`ui/src/surfaces/runs/RunsSurface.tsx:52`), fifty a page
  (`useRuns.ts:9`), with a trace column (`RunTrace.tsx:26,51`). Controller ruling 3 moves the list
  to the design's vocabulary (a run is a Thread); that grouping is spec 016 row E10, which hands
  Checkpoints, Rewind and Replay to this spec (`specs/016-design-parity/spec.md:88,100`). Blocks are
  reachable by Thread already: `blocksQuery` (`api.ts:1360-1361`), `BlockFilter.thread_id` (`:166`),
  `BlockFilter::for_thread` oldest first (`crates/block-engine/src/query.rs:95-101`).
  `block://started` and `block://finished` (`commands.rs:1144,1209`; listeners
  `ui/src/App.tsx:202-203,880-887`) are bare strings on both sides (`docs/ARCHITECTURE.md:2699-2705`).
- **The Block header holds no control** (`ui/src/terminal/BlockHeader.tsx:1-46`, R17;
  `docs/COMPONENTS.md:986-989`); an element is drawn only where its fact is known (R5, `:30-35`).
  `CardMeta` is `command, agent, role?, ...` (`ui/src/terminal/blockcards.ts:175-192`).
- **Rewind's display half is decided.** `spec-rewind.md:30-49` sets four rules; `plan-rewind.md`
  D1 (`:182-217`) re-lays the grid's own rows rather than replaying stored bytes, D2 (`:219-233`)
  draws no chip because nothing writes one, D5 (`:259-268`) adds no IPC, §13 (`:721-738`) asks the
  owner the question settled here. `review-rewind.md:139` was do-not-proceed and all twelve
  findings are answered in that plan's §14; its second review is that plan's gate, not this one.
- **The dock already replays**: `useFleet.ts:101-146` holds `live`, `position`, `playing`,
  `speed`; the track is every stored Thread's events (`:157-174`); a trace plays in twenty seconds
  at 1x (`:42`) in 50 ms steps (`:52`); `moves_auto_follow_and_the_tracks_live_together_because_they_are_one_boolean`
  (`ui/src/surfaces/terminal/dock.dom.test.tsx:114`).
- **The Rules engine classifies git writes** (`git.reset_hard`, `git.clean`,
  `crates/rules-engine/src/classify.rs:605-670`) and keeps `git restore` out of Guided on purpose
  (`explain.rs:46-50`); a verb writing a worktree from a checkpoint would be a High action.
- **Claude Code's `/rewind` is a different artefact** (docs/research/2026-11-03-factory/host-claude.md §6: per prompt, the
  last 100, files only Bash changed are not tracked, no `-p` route) and is never drawn as this one.

## Design authority

`Tervin.dc.html` at `7525980`. Pixels are the design's; every slot's data is observed or an
absence sentence.

| Slot | Design | What it shows, and when empty |
|---|---|---|
| Header chip | `:225` mono 10.5 `.06em` muted, bordered, radius 6, `{{ bk.cp }}`; title `:695` "Checkpoint cp_X, written when this Block finished"; data `:544,548` `cp_4f2c1a0`, `:555` `cp_live` | `cp_` + 7 hex of the checkpoint commit, drawn once `block://checkpoint` names one, at the row's height (R4). Title: the design's sentence, then the ref. While the Block runs in a Thread worktree: the design's own `cp_live` (`:555`) with the title "No checkpoint until this Block finishes." (the design's sentence for the same state, `:1342`), never `:695`'s "written when this Block finished". While the write is in flight, outside a Thread worktree, or after a refused write: **no element** (R5's shape; this replaces `plan-rewind.md` D2's "no chip" now that a writer exists). |
| `Rewind here` | `:226`; `:696` `canRewind: status !== "running"`; `_rewind` `:626-635` | `plan-rewind.md` D3-D10, unchanged here. |
| Runs › Checkpoints on run_T1 | `:1338` title violet, action "Rewind in Terminal" `act: _open("t1")` (`:614-618`); rows `:1340-1342` mono: tag `cp_…`, main "after <command>", sub, meta HH:MM:SS; live row tag `live` cyan, sub "No checkpoint until this Block finishes.", meta "running" | Title "Checkpoints on run_<8 hex of the Thread id>", the eight the branch name carries (`ARCHITECTURE.md:867-869`). One row per `CheckpointRow`, oldest first; the live row from the window's running Block of that Thread. Sub composed from facts only (FR-007). The action opens the Terminal on the Thread, which is what `_open` does; absent, not dim, where the Thread has no pane in this window. Empty: "No checkpoints yet. One is written when a Block finishes in this Thread's worktree." / "This Thread ran in the project checkout, which is not checkpointed." / "The worktree was removed on <date> and its checkpoints with it." |
| Runs › Replay | `:1344-1345` action "Replay run_T1" cyan; toast "Replaying from the recorded trace. No model is called and no file is written." with action "Trace" (`_go("board")`, the dock); row main "Replay is deterministic", sub "Tervin re-runs the recorded events in order. It calls no model and writes no file, so a replay proves what happened, not what would happen now." | Action scopes the dock's track to the Thread and plays from 0 at 1x (FR-009) and leaves the surface where it is, as the design's `act` does; the toast's "Trace" goes to Board, where the dock is open on its Trace view (`_go("board")`; the dock on Board is ruling 3 and spec 010). Toast and sub verbatim: the events are what is re-run, and the sub's next sentence says no model is called and no file written. Empty (no events retained): `RunTrace.tsx:55-57`'s sentence. |
| Panel component | `:280-299`: 12px corner, title mono 10.5 uppercase, 28px action; rows 10px corner with tag `:288`, main `:290`, sub `:291`, meta `:296` | Composed from `ui/src/design/glow` (`Panel`, `Chip`, `Pill`, `Button`, `Empty`); no new primitive. |

## User Scenarios & Testing

### User Story 1 - A Block that finishes in a Thread worktree leaves a checkpoint, and the worktree does not notice (Priority: P1)

**Independent Test**: `crates/git-service/src/checkpoint.rs` against a real `TempRepo` and a
worktree from `add_worktree_from`:
`a_checkpoint_holds_the_tracked_and_untracked_files_and_touches_nothing_git_status_can_see`.

- **Given** a worktree with `a.rs` edited, `new.txt` untracked, `big.bin` ignored, `old.rs`
  deleted and a stash on the repository, **When** `write_checkpoint(worktree, thread, block,
  budget)` runs, **Then** `refs/tervin/checkpoints/<thread>/<block>` names a commit whose tree holds
  the edited `a.rs` and `new.txt`, lacks `big.bin` and `old.rs`, and whose parent is the worktree's
  HEAD; `git status --porcelain=v2 -z`, `git stash list`, `git branch --list`, `git rev-parse HEAD`
  and the worktree's index file are byte-identical before and after.
- **Given** a second Block that changed nothing, **Then** its ref names the first commit (no new
  object) and the row reads "Unchanged since cp_<first>".
- **Given** a tree equal to HEAD's, **Then** the row reads "Worktree clean at this point." and
  that sentence appears nowhere else.

### User Story 2 - The Runs panel draws the design's rows from what the refs hold (Priority: P1)

**Independent Test**: `ui/src/surfaces/runs/runs.dom.test.tsx`,
`draws_one_checkpoint_row_per_ref_and_says_from_which_facts_each_sentence_came`, with
`checkpointList`, `blocksQuery` and `runList` answered by stubs shaped like the real replies.

- **Given** two refs and a running Block on the Thread, **When** its run is selected, **Then**
  three rows appear in the design's order with tag, main "after <command>", the composed sub and
  meta from `ended_at`; the third carries `live` and "No checkpoint until this Block finishes."
- **Given** a refused Run of the Thread sealed between two checkpoints, **Then** the earlier row's
  sub ends "The last point before the gate refused."; with none, the clause is absent.
- **Given** a write refused by the budget, **Then** that row has no tag and its sub is the
  refusal sentence the host sent.

### User Story 3 - The header chip names a checkpoint, and only one that exists (Priority: P2)

**Independent Test**: `ui/src/terminal/blockheader.dom.test.tsx`,
`the_chip_names_a_checkpoint_only_after_an_event_names_one_and_reads_live_while_running`: **Given** a
sealed card with no checkpoint, **Then** no chip element; **When** `block://checkpoint` arrives for
its id, **Then** the chip reads `cp_<7hex>` with the design's title; a running Block in a Thread
worktree draws `cp_live` titled "No checkpoint until this Block finishes." and never the design's
"written when this Block finished"; a running Block outside one draws no chip; the R17 pointer
tests pass unchanged.

### User Story 4 - Replay plays one Thread's recorded events and runs nothing (Priority: P2)

**Independent Test**: `dock.dom.test.tsx`,
`replay_scopes_the_track_to_one_thread_starts_from_zero_and_calls_no_host`: **Given** two Threads
with events, **When** "Replay run_X" is pressed, **Then** the surface stays Runs, the design's
toast appears, the dock's ticks span only Thread X's events, `live` is false, `position` is 0,
`playing` is true, and no `api` call other than a read is made; **When** the toast's "Trace" is
pressed, **Then** Board is shown with the dock open on its Trace view and the scope kept.

### User Story 5 - The refs leave with the worktree and stay with a kept one (Priority: P2)

**Independent Test**: `crates/tervin-app/tests/thread_worktrees.rs`,
`removing_a_worktree_deletes_its_checkpoint_refs_and_a_kept_worktree_keeps_them`: **Given** two
checkpoints and a clean worktree, **When** `thread_stop` retires it, **Then** `for-each-ref
refs/tervin/checkpoints/<thread>/` is empty; **Given** uncommitted work, **Then** the worktree is
kept (`commands.rs:3984-3995`) and both refs remain.

### User Story 6 - A slow worktree costs a bounded amount and says so (Priority: P3)

**Independent Test**: `checkpoint.rs`,
`a_write_past_its_budget_is_killed_writes_no_ref_and_names_the_budget`: **Given** `budget` 1 ms
over a worktree holding a 64 MiB untracked file, **Then** no ref exists for that Block, the
refusal reads "No checkpoint: the write exceeded 1 ms", the git child is not running, and the
temporary index is gone.

## Requirements

- **FR-001 Trigger.** A checkpoint is attempted for every Block with `ended_at` set whose `cwd` is
  at or under a registered `ThreadWorktree.path`, on both finish paths, by one function
  `crate::checkpoints::after_finish(&state, &app, &block)` in a new
  `crates/tervin-app/src/checkpoints.rs`, **after** `block://finished` is emitted and on a detached
  thread, so a card seals exactly when it does today. The project checkout is not checkpointed
  (Decision 1).
- **FR-002 The write**, in a new `crates/git-service/src/checkpoint.rs`:
  `GitService::write_checkpoint(&self, worktree: &Path, thread: &str, block: &str, budget:
  Duration) -> Result<Checkpoint, CheckpointRefusal>`, five git children in the worktree under
  `run`/`run_write`'s environment: copy the worktree's own index (`git rev-parse --git-path
  index`) to a temporary file so unchanged files are stat-matched and not re-read;
  `GIT_INDEX_FILE=<tmp> git add -A`; `GIT_INDEX_FILE=<tmp> git write-tree`; if the tree equals the
  previous checkpoint's, reuse that commit, else `git commit-tree <tree> -p HEAD --no-gpg-sign -m
  <message>` with author and committer `Tervin <checkpoint@tervin.invalid>` through the environment
  (the `.invalid` rule, `lib.rs:689-692`; a repository with no identity must not fail here); `git
  update-ref refs/tervin/checkpoints/<thread>/<block> <commit>`. Message: `tervin checkpoint` with
  trailers `Block:`, `Thread:`, `Command:`. The temporary index is deleted on every exit. **Never
  written**: `HEAD`, `refs/heads/*`, `refs/stash`, the worktree's index, any working file.
- **FR-003 Untracked files.** The tree is what `git add -A` stages: tracked changes, untracked
  files that are not ignored, deletions as deletions. Ignored files are never captured, so
  `target/`, `node_modules/` and an ignored `.env` are in no checkpoint. No size cut; the budget is
  the bound.
- **FR-004 Cost.** `CHECKPOINT_BUDGET = 5 s`: nothing waits on the write, so the ceiling bounds
  thread occupancy and disk work rather than latency; above a hook's 3.5 s hold
  (`crates/agent-runtime/src/claude/hooks.rs:75`) and below where a worktree is a report rather
  than a checkpoint. Past it the child is killed, no ref is written, and the refusal is "No
  checkpoint: the write exceeded 5 s". Writes are serialised per worktree path; `GitError::GitMissing`
  refuses with its own sentence. The measured cost goes into `docs/PERFORMANCE.md` (SC-002).
- **FR-005 The event.** `block://checkpoint` `{ block_id, thread_id, checkpoint: { id: "cp_<7hex>",
  commit, tree, clean: bool, unchanged_since: string | null } | null, refusal: string | null }`,
  emitted from `checkpoints.rs`, read by one listener beside `App.tsx:880` that sets a new
  `CardMeta.checkpoint` (the only thing `BlockHeader` draws the chip from: the checkpoint, `"live"`
  while a Block whose `thread_id` has a registered worktree is running, or null) and refreshes the Runs
  panel when open. Each spelling is written once and named in `docs/ARCHITECTURE.md`.
- **FR-006 Reads.** One new command `checkpoint_list { thread_id } -> CheckpointRow[]`
  (`api.ts` `checkpointList`), registered in `generate_handler!` with its caller
  (`ui/src/lib/ipc.registered.test.ts:121`): `for-each-ref --format='%(refname) %(objectname)
  %(tree)'` under the Thread's prefix, `git diff --shortstat <prev> <commit>` per row, `clean = tree
  == HEAD^{tree}`, joined in Rust to `blocks_query(for_thread)` by Block id. `RunFilter` gains
  `thread_id: Option<ThreadId>` (`work.rs:773`) so `run_list` can read the Thread's refusals. A new
  command is an IPC-surface change and takes the plan and adversarial review `CLAUDE.md` requires;
  no SQLite schema changes, the ref is the record.
- **FR-007 The row's sentences**, each from one fact and absent otherwise: tests from
  `BlockSummary.tests` ("74 passed" or "74 passed, 1 failed"); then exactly one of "Worktree clean
  at this point." (`clean`), "Unchanged since cp_X." (`unchanged_since`), or the shortstat ("3
  insertions, 1 deletion"; "2 files changed" when git reports only files); then "The last point
  before the gate refused." when a `SealedRun` of the Thread with `outcome: refused` has
  `started_at` after this Block's `ended_at` and before the next checkpoint's. A refused write
  draws no tag and the refusal as the sub. `meta` is `ended_at` as local HH:MM:SS.
- **FR-008 Retention.** Every path that removes a Thread worktree deletes every ref under the
  Thread's prefix after a successful `remove_worktree` and before the branch goes: `retire_worktree`
  (`commands.rs:3974`, which `thread_stop` and `work.rs:1664` call), the verdict's removal
  (`work.rs:1613`), and a failed launch's cleanup (`work.rs:3984-3995`, where a runtime may have
  run commands before it failed). A kept worktree keeps its refs. Nothing else deletes one.
- **FR-009 Replay.** `useFleet` gains `scope: string | null`, filtering `rows` at
  `useFleet.ts:159`; "Replay run_X" sets `activeThread`, sets the scope, `position = 0`,
  `live = false`, `playing = true`, and pushes the design's toast without changing surface (D:1344);
  the toast's "Trace" sets the surface to Board with the dock open on Trace (D:1344 `_go("board")`).
  Nothing is sent to any host or pane.
- **FR-010 No restore.** No verb writes a worktree from a checkpoint; the chip's and the tag's
  titles name the ref, so `git checkout <ref> -- .` is a person's own command, classified like any.
- **FR-011 Documents in the same commits** as the code their tests bind: `ARCHITECTURE.md` names
  both new modules (`ui/src/lib/docs.cratemap.test.ts:224`) in the worktree section (`:852-883`);
  `COMPONENTS.md:986` gains the chip and its absence rule; `PERFORMANCE.md` (SC-002); `TODO.md:256-257`
  closed and `:259`'s checkpoint clause marked answered (`:258` is spec 010's R8 re-read and `:259`'s
  merge-queue gap is spec 013's, so neither closes here).

### Key Entities

- **Checkpoint**: `{ ref, commit, tree, parent (HEAD at the time), block_id, thread_id }`; identity
  is the commit; display id `cp_` + 7 hex. **CheckpointRow**: a Checkpoint joined to its Block's
  `command`, `ended_at`, `status`, `tests`, plus `clean`, `unchanged_since`, `shortstat`,
  `refused_after: bool`, or `refusal: string`. **Ref namespace**:
  `refs/tervin/checkpoints/<thread_id>/<block_id>`, outside `refs/heads` and `refs/tags`, so `git
  branch`, `git log` and a default `git push` never show or send it.

## Success Criteria

- **SC-001**: The six named tests exist under their claim names and pass against real `git`,
  returning early with the reason where it is absent (`lib.rs:186`); `cargo test --workspace
  --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck` green.
- **SC-002**: `docs/PERFORMANCE.md` carries one row: the write's wall time on this repository's
  own worktree, tracked-file count and load average beside it, taken in the e2e journey.
- **SC-003**: `tests/e2e/well.e2e.ts` gains a journey: a real zsh in a Thread worktree runs three
  commands; Runs › Checkpoints draws the live row until the third ends, then the chip appears on
  the Block and the row gains its tag.
- **SC-004**: "Worktree clean" is never drawn for a tree that differs from HEAD (US2, third case).
- **SC-005**: `docs.cratemap.test.ts`, `ipc.registered.test.ts` and `docs.claudemd.test.ts` pass
  with meaning unchanged: new modules named, new command called, no count moved.

## Assumptions

- A worktree shares its repository's object store: a checkpoint costs one commit and the changed
  blobs, an unchanged worktree one ref and no object, and `git gc` keeps what a ref reaches.
- Refs under `refs/tervin/` leave the machine only by a refspec a person types; an untracked
  secret captured in a checkpoint is in the local object store and nowhere else (`SECURITY.md`).
- A command still writing in the background after its completion event may leave later bytes out
  of the tree; the row never claims otherwise. The display rewind (`plan-rewind.md`) ships
  independently: a chip on a re-laid card is the same `CardMeta` the rebind carries.

## Decisions for the owner

1. **Checkpoint the project checkout too?** This spec checkpoints Thread worktrees only. The
   user's own shell in the project root would cost a ref and up to five git children per command
   in their repository, with no lifecycle moment to delete the refs; the design's chips are on
   agent Blocks (`:544,548`, roles tester and coder). Recommend no; nothing blocks on it.
2. **A `Restore worktree to here` verb.** The design draws none (`plan-rewind.md` section 13, option A);
   it would be a High write under the Rules engine with an approval sheet and a Ledger row.
   Recommend a follow-on spec; this one is complete without it.
3. **Design gaps to draw in Claude Design**: the Checkpoints panel has no `empty` key (`:1338`), so
   the three empty sentences are composed in the D:283 slot; and `:695`'s chip title is computed for
   `cp_live` too, which this spec replaces with `:1342`'s sentence on a running Block.
