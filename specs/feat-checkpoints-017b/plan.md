# feat-checkpoints-017b: a checkpoint per command, where the person sees it (spec 017, the rest)

Builds on specs/feat-checkpoints (a checkpoint before each prompt, a list and a restore in Review).

1. **After a command.** When a command finishes whose directory is in a worktree Tervin cut for a
   Thread, on either finish path (a pane's or an agent's), Tervin takes a checkpoint of that worktree
   off the event path, after `block://finished`. One worker per Thread under the Thread's existing
   gate; commands that finish while it waits share its capture. Not taken for a command the host
   refused, one closed with no result, or a replayed one.
2. **The record.** A ref in the Thread's own store, `refs/tervin/blocks/<new|same>/<clean|dirty>/<block>`,
   naming the checkpoint. No SQLite schema step, nothing in the project.
3. **IPC (protected).** One new read, `checkpoint_blocks { threadId }`: the Thread's newest 50
   commands that have a checkpoint, joined to their Blocks, and the worktree's root while Tervin
   holds it. Two events: `block://checkpoint` (a Block's checkpoint, or why there is none) and
   `checkpoint://refused` (a prompt sent where no answer can carry the sentence).
   `checkpoint_list` and `checkpoint_restore` keep their shape. No new write.
4. **UI.** A `cp_` chip on the finished command's card, which opens Review's Checkpoints on that
   copy; a Checkpoints panel under the selected Run in History.
5. **Byte cap.** An automatic checkpoint is refused, before anything is written, when the store
   would pass 2 GiB. The checkpoint a restore takes first is exempt: refusing it would refuse the restore.
6. **Submodules.** A tracked submodule's own files are in the checkpoint, read by its own contained
   `ls-files`. A restore leaves a submodule alone when the chosen checkpoint holds nothing of it. A
   repository only cloned inside, untracked, is left alone as before.
7. **Two leftovers of the last review.** `git init` gets the deadline; a lock a killed `git` left in
   the store is removed once no living child can hold it.

What the words claim: the checkpoint is of the worktree *after* the command finished. A change made
in the same moment may be in it, so no text says what the command itself changed.

Not here: `cp_live` on a running command (a promise of a checkpoint that may be refused), "the last
point before the gate refused" (round 2 finding 8: two clocks), checkpoints of the project's own
directory (T023) and "Rewind here" (T025), both the owner's.
