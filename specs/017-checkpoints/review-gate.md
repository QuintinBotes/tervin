# Review gate: spec 017, checkpoints

**Written**: 2026-11-19 (T003), on branch `wave-4-017-checkpoints` cut from `origin/v3-p4-models`
at `8219d6f8`; amended after round 1 and again after round 2 the same day. Every `file:line` below
was read on that branch that day; each is given with its symbol. **Blocks**: T006, T007, T009,
T012, T013 (and T015, which commits with T013).

**Status.** Round 1 ran at `29c4c9a7` ([review-round1.md](review-round1.md)): NO-GO for the trigger
and the read, GO for the store predicate. Round 2 ran at `b6af749f`
([review-round2.md](review-round2.md)): NO-GO for the writer, retention, trigger and read as amended,
GO for the store predicate; it closed round 1's P1 on symbolic refs, and that fix is built
(`98e3a908`, test `a_symbolic_ref_planted_under_the_prefix_moves_and_deletes_no_branch`).

**Round 3 ran at `312a8d54`** ([review-round3.md](review-round3.md)): **NO-GO for A, B, C and D**,
with two P1 and eight P2 findings against the separate-store design (among them: the store's
alternates file lets git freshen the project's object timestamps; the store path proves neither
ownership nor locality; the private index changes which files are captured; a Codex command's
Block can carry the previous command's directory, filed as #243). It closed round 2's symbolic-ref,
clock-ordering, trace and synthetic-close findings. **That was the last round.** Under the rule for
a review that does not converge, the feature is taken out rather than given more mechanism: the
checkpoint writer built in #180, its bounded runner and the ref deletion on worktree removal are
removed from the tree, the trigger, the read and the Runs panel are not built, and every task that
depended on them is DEFERRED in tasks.md with the finding that stopped it. Replay (US4), which
needs no checkpoint, is built. The text below is round 3's design, kept as the record of what was
reviewed.

**Round 3 was the last round**, and this version follows the rule for a review that does not
converge: **take the feature out rather than add mechanism.** Rounds 1 and 2 kept finding ways for
a write *into the person's repository* to reach something the person owns (a branch through a
symbolic ref, a configured program, a mirror push, the index's backing files, another checkout's
index). Each answer added a guard. This version removes the thing being guarded: **a checkpoint is
no longer written into the project's repository at all.** It goes into a repository Tervin owns,
one per Thread, under Tervin's data directory, read through git's environment with no person's
configuration in it. Four things are taken out of the spec and deferred, each with the finding that
took it out (section "Taken out"). What is left is smaller than round 2's design, not larger.

**Briefs** (each for `codex exec --sandbox read-only`, allowed by the owner on 2026-11-14): round 1
`docs/superpowers/plans/2026-11-19-017-review-brief.txt`, round 2 `...-round2.txt`, round 3
`...-round3.txt`, all in `docs/superpowers/plans/` with the prefix `2026-11-19-017-review-brief`.

## What is under review in round 3

| Item | Subject | State |
|---|---|---|
| A | The writer, replaced: a Thread's checkpoints in Tervin's own store | the built writer (#180) is deleted and replaced |
| B | Retention, replaced: the store is a directory Tervin deletes | `remove_thread_worktree`'s ref deletion is replaced |
| C | The trigger: agent Blocks only, one writer thread, a bounded queue | not built |
| D | `checkpoint_list { threadId }`: reads Tervin's store only | not built |

The store predicate (round 1 and 2's item e) is built and GO, but D no longer needs it (see
"Taken out"), so it is **reverted** rather than left as a parameter nothing passes.

### A. The writer: a store Tervin owns

The store for Thread `t` is `<data_dir>/checkpoints/<t>.git` (`tervin_core::paths::data_dir()`,
the directory that already holds `worktrees/`), a bare repository Tervin creates. `t` must be
`[A-Za-z0-9_-]+` (`ref_component`, kept). One branch, `refs/heads/checkpoints`, whose
**first-parent chain is the capture order**: each checkpoint's commit has the previous checkpoint
as its only parent.

**Every git child the writer and the read start runs in one fixed environment**: `env_clear()`,
then only `PATH` (Tervin's own), `LC_ALL=C`, `GIT_CONFIG_NOSYSTEM=1`, `GIT_CONFIG_GLOBAL=/dev/null`,
`GIT_TERMINAL_PROMPT=0`, `GIT_NO_LAZY_FETCH=1`, and the `GIT_DIR`, `GIT_WORK_TREE` and author and
committer variables each step names. So no `GIT_TRACE*`, `GIT_CONFIG*`, `GIT_DIR` or anything
else Tervin's own process inherited reaches git (round 2: the `GIT_CONFIG` probe mismatch, the
`GIT_TRACE2_EVENT` write), and no system or global configuration is read (round 2: named hooks in
`hook.<name>.*`, `core.hooksPath`, `core.fsmonitor`, filters, `init.templateDir`).

Children, all at one deadline (`budget`), except the last:

1. **Read the worktree's commit**: `git -C <worktree> rev-parse --path-format=absolute
   --git-common-dir HEAD HEAD^{tree}`. This is the **only** child that runs in the project's
   repository, and it reads the project's own repository configuration (it must, to find refs).
   `rev-parse` runs no hook, no filter and no fsmonitor; it writes nothing.
2. **Create the store if absent**: `git init --bare --quiet --template= <store>`. The empty template
   gives it no `hooks/` directory; with system and global configuration off, its configuration is
   the three lines `git init` writes. Then, in Rust, `<store>/objects/info/alternates` is written
   with `<common-dir>/objects`, every time, so unchanged tracked files' blobs are read from the
   project's object store and never copied (observed below).
3. **Stage**: `GIT_DIR=<store> GIT_WORK_TREE=<worktree> git -c
   core.excludesFile=<common-dir>/info/exclude add -A`. The index is the **store's own**
   (`<store>/index`), kept between checkpoints as git's stat cache, so the project's index and its
   backing files are never opened (round 1 and 2, finding 3). Ignored means: the worktree's
   `.gitignore` files and the repository's `info/exclude`. **The person's global
   `core.excludesFile` is not consulted** (global configuration is off), so a file ignored only
   there is captured; the spec and `SECURITY.md` say so. No filter driver is defined anywhere this
   git reads, so a `filter=` attribute in `.gitattributes` names an undefined driver and the file is
   stored as it is on disk: **no configured program runs** (round 1 and 2, finding 2). Consequence,
   stated: a file git-lfs would clean is captured as its full contents, so in a git-lfs repository
   a checkpoint's tree never equals HEAD's.
4. `GIT_DIR=<store> git write-tree`.
5. `GIT_DIR=<store> git rev-parse --verify --quiet refs/heads/checkpoints` (exit 1 is "no previous
   checkpoint").
6. `GIT_DIR=<store> git commit-tree <tree> [-p <previous>] --no-gpg-sign -m "tervin checkpoint\n\n
   Block: <b>\nHead: <commit>\nHead-Tree: <tree>\n"`, author and committer
   `Tervin <checkpoint@tervin.invalid>`. HEAD is a trailer, not a parent, so nothing that walks the
   store ever walks into the project's history.
7. **Publish**, with its own fixed one-second deadline rather than what is left of `budget`
   (round 2, finding 4: reserved time): `GIT_DIR=<store> git update-ref refs/heads/checkpoints <new>
   <previous or "">`, a compare-and-swap. The store has no hooks and reads no configuration that
   could add one, so this is one ref write. If it is killed, `rev-parse` (another second) reads the
   ref back: `<new>` is reported written, `<previous>` is reported refused, and anything else,
   including a read-back that fails, is reported as **unconfirmed** ("Checkpoint unconfirmed:
   publishing it did not finish in time."), never as refused.

**Never written in the project's repository: anything.** No object, no ref, no index, no file in
its `.git` or in the worktree. The project's repository is read by step 1 and, through the
alternates file, by object reads. A push from the project's repository, mirror or not, cannot
reach a checkpoint, because none is in it (round 1 and 2, finding 2's mirror push).

Observed on git 2.54.0 (Apple Git-157), this machine, 2026-11-19, with the environment above: a
repository configuring `filter.x.clean` as a program that appends to a file, and a worktree with
`*.dat filter=x` and a changed `x.dat`: `add -A` into a store exited 0, the program did not run,
and `x.dat` was stored as its contents; a `.gitignore`d file and an `info/exclude`d file were not
staged; the worktree's `.git` file was not staged; of 200 tracked files and three changed or new,
the store held 3 loose objects. On this repository's own tree (1,784 tracked files), a first
`add -A` into a fresh store took 0.70 s and a second 0.04 s, with the 1-minute load average at 110.

### B. Retention: a directory Tervin deletes

- `work::remove_thread_worktree`: after `git worktree remove` (unchanged, without `--force`)
  succeeds, it takes the writer's lock (C.4) and `remove_dir_all`s the Thread's store. A kept
  worktree keeps its store. **No git child runs for retention**, so round 2's finding on the
  removal path running configured programs no longer concerns the checkpoint (the existing
  `git worktree remove`, which runs `status`, is unchanged and is not 017's: issue #241). `delete_checkpoints` is deleted.
- **After a crash between the two steps**, the store is left in Tervin's data directory. At launch,
  one pass removes every store whose `<worktrees_dir>/<t>` does not exist. A worktree the person
  moved with `git worktree move` loses its checkpoints at the next launch: they describe a path
  that no longer exists, and they are Tervin's records, not the person's repository. The spec says
  so.
- A store Tervin fails to delete is logged; it is Tervin's data, and nothing in the person's
  repository depends on it.

### C. The trigger

`crates/tervin-app/src/checkpoints.rs`:

1. **Only agent Blocks**, from `agent_blocks::apply` (both callers), after its `block://finished`
   emit. **A Block the person's shell ran is not checkpointed**: round 2 showed a remote shell can
   report the host string `local` and the registered path, and nothing in a PTY Block proves it ran
   on this machine. An agent Block's command was run by an agent Tervin launched here.
2. **Admission on the event loop is one `try_send`** to a `sync_channel(32)` read by one writer
   thread: no registry read, no lock, no filesystem call, no thread spawned per Block (round 2,
   finding 9). The job carries the Block id, `thread_id`, `cwd`, `status` and the moment it was
   queued. A full queue sends, at once, the refusal "No checkpoint: 32 earlier checkpoints were
   still waiting to be written."
3. **The writer thread decides whether it qualifies**: `thread_id` is set and has a registered
   worktree (the registry read happens here, on this thread); the `cwd` is inside **that Thread's
   own** worktree path (component-wise `Path::starts_with` on the registered path, no
   `canonicalize`); and the status is `succeeded`, `failed` or `interrupted`. **`unknown` is not
   checkpointed**: the bridge stamps it both on a close it did not observe (a second start, a
   Thread ending, a disconnect) and on a completion that reported no status, and the two cannot be
   told apart (round 2, synthetic close). A job that waited longer than `CHECKPOINT_BUDGET` in the
   queue is refused with "No checkpoint: it waited more than 5 s behind earlier checkpoints.", since
   it would record a later state than its Block left.
4. **One lock** (`Mutex<()>`, process-wide): the writer holds it across a write; retention holds it
   across the store's deletion. Under it the writer checks `symlink_metadata(<registered path>)` is
   a directory and not a symlink; otherwise it writes nothing and sends nothing. Order: a write that
   runs first has its store deleted by the removal; a write that runs after the worktree is gone
   finds no directory and does not create a store.
5. `CHECKPOINT_BUDGET = 5 s`: nothing waits on the write, so it bounds the writer thread's
   occupancy and disk work; above the non-held hook's 3.5 s `HOLD_BUDGET`.
6. **The event** `block://checkpoint { block_id, thread_id, checkpoint: { id: "cp_<7 hex>", commit,
   tree, head, clean } | null, refusal: string | null }`. The Runs panel refreshes on it; nothing
   else reads it (an agent Block has no card in a pane, see "Taken out"). A refusal is remembered in
   memory, **at most 20 per Thread**, oldest dropped, and dropped with the store.

### D. `checkpoint_list { threadId }`

A `#[tauri::command]` registered in `generate_handler!`, its one caller `checkpointList` in
`ui/src/lib/api.ts`, committed with the Runs panel. Reads only, on `blocking`, and **one read at a
time** (a process-wide `Mutex<()>` of its own, so a read never waits on a write).

1. The store for `threadId` (validated by `ref_component`; anything else is an error naming the id).
   No store: `{ kind: "none" }` when the Thread's record has no worktree ("This Thread has no
   worktree of its own, and only a Thread's own worktree is checkpointed."), else `{ kind: "rows",
   rows: [] }` ("No checkpoints yet. One is written when an agent command finishes in this
   Thread's worktree.").
2. **One child**, bounded: `GIT_DIR=<store> git log --first-parent -n 101 --no-renames
   --ignore-submodules=none --shortstat --format=<id, tree, commit date, the Block, Head and
   Head-Tree trailers> refs/heads/checkpoints`, in the fixed environment. The store's own
   configuration is `git init`'s, so no `diff.*` setting can change the stat. The 101st entry only
   sets `more`. **At most one more child**: when the page reaches the chain's root, `git diff-tree
   --shortstat --no-renames --ignore-submodules=none -r <Head-Tree> <root tree>` gives the root's
   change against the commit it was on. Every id is checked to be 40 or 64 hex digits before use.
3. **Order is the chain**, never a clock (round 2, finding 8). The row's time is the commit date,
   drawn and never compared.
4. **`change`, exactly one of**: `same_as_head` when the tree equals its `Head-Tree` ("Same tree as
   the commit it was on."; a tree statement: a submodule is its recorded commit, and a file git-lfs
   would clean is its contents); `unchanged_since { id }` when it equals the previous row's tree;
   `changed { files, insertions, deletions }` from the shortstat; `unknown` when the stat is empty
   for different trees or unreadable, drawing no sentence.
5. **Blocks are joined by the Block trailer and attributed**: `store.get_block(id)`, kept only when
   its `thread_id` is `threadId`; otherwise the row has `block: null` and says the command was not
   read (round 2, finding 7). `command`, `status`, `exit_code`, `ended_at` and the parsed tests are
   sent; output never is.
6. Remembered refusals (C.6) are sent as their own list, not interleaved, each with its Block's
   command when the Block is the Thread's.

Per call: one lock, at most two git children, at most 100 `get_block` reads, an answer of at most
100 rows and 20 refusals.

## Taken out, and deferred with the finding that took each out

1. **The person's own shell commands** (PTY Blocks) are not checkpointed: round 2, finding 5's
   remote-shell counterexample. With them goes **US3, the header chip** (an agent Block has no
   card in a pane, so no chip would ever be drawn), and with it `cp_live`; the chip commits are
   reverted.
2. **"The last point before the gate refused"** (`refused_after`): round 2, finding 8 showed the
   ledger's wall clock and a capture's cannot be ordered without a shared clock. The store predicate
   it needed is reverted.
3. **"The worktree was removed on <date>" and "ran in the project checkout"**: round 1 and 2,
   finding 7; nothing records a removal date, and an absent store is not evidence of how the
   Thread ran.
4. **Checkpoints in the project's repository** (`refs/tervin/checkpoints/*`, the copied index, the
   ref deletion on removal): every round 1 and 2 finding against the writer and retention.

## What could go wrong (the author's list for round 3)

1. A first checkpoint of a large worktree hashes every file; past 5 s it is refused, and since the
   store's index is written only by a finished `add`, every attempt on that worktree is refused the
   same way. Said by the refusal; measured for this repository above and in T020.
2. An untracked, unignored secret (or one ignored only by the person's global excludes file) is
   copied into Tervin's data directory and stays there until the Thread's worktree is removed.
   `SECURITY.md` says so. It is never in the project's repository.
3. Alternates: if the project's repository prunes an object a checkpoint's tree uses (after a
   history rewrite and `gc`), reading that checkpoint fails; the read says the store could not be
   read, and the rows that could not be read are not drawn.
4. `git worktree remove`'s own `status` child reads the project's configuration and can run its
   fsmonitor; that is the existing removal path, unchanged by this spec, and filed as #241. The
   missing-directory sentence in the shared runners is #238.

## Questions for round 3

1. Does any child, in any repository state or inherited environment, write to the project's
   repository or worktree, or run a program the project's or the person's configuration names?
2. Do B and C.4 together ever leave a store for a removed worktree past the next launch, or delete
   one for a worktree that still exists at its registered path?
3. Is any sentence in D.1 and D.4, or the unconfirmed outcome in A.7, produced for a state it does
   not describe?
4. Is admission (C.2) ever blocking on the agent event loop, and is every per-call cost in D
   bounded?
5. GO or NO-GO for A, B, C and D as written.
