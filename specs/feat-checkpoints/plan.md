# feat-checkpoints: rewind what an agent did in its worktree (spec 017, resumed)

The person must be able to rewind what an agent did. The smallest complete piece:

1. **A checkpoint before an agent's change lands.** Before a prompt reaches an agent working in a
   worktree of its own (`thread_send`, a launch's first prompt, a Task's launch), Tervin records the
   worktree's files. A refusal is a notice beside the prompt, which still goes.
2. **The list.** `checkpoint_list { root }`: the newest 50 of one Thread worktree, newest first.
3. **Restore.** `checkpoint_restore { root, sha }`: puts that worktree's files back as the
   checkpoint holds them, after taking a checkpoint of them as they are, which the answer names.

## Where it is kept, and what it may write

- Store: a bare repository `<data_dir>/checkpoints/<thread>.git`, created by Tervin with an empty
  template, no alternates. Refused when it or its parent is a link.
- Membership: the project's own `git ls-files -z --cached --others --exclude-standard
  --deduplicate` in the worktree, run `contained`. Directories (submodules, nested repositories)
  are skipped. The store's index is synced to exactly that list each time (removals first).
- Store children: `GIT_DIR=<store>`, `GIT_WORK_TREE=<worktree>`, `GIT_CONFIG_GLOBAL` and
  `GIT_CONFIG_SYSTEM` at `/dev/null`, `GIT_ATTR_SOURCE` the empty tree, `AS_STORED`, and
  `contained` (no hook, no fsmonitor, no fetch, a 60 s deadline per child).
- Restore: refused for the project's own directory, for a checkout Review does not hold, and while
  the agent says it is mid-turn; a `sha` not on the store's chain is refused. Then a checkpoint of
  now (`before`), then `git read-tree -m -u <before> <sha>` in the store against the worktree.
  Serialised per Thread with the prompt-time capture, and under the verdict lock (`in_checkout`).
- Retention: `remove_thread_worktree` deletes the store after git removed the checkout.

## What this does not do

No per-Block chip, no Runs rows, no restore of commits or of ignored files, no checkpoint of the
project's own directory or of a shared placement.
