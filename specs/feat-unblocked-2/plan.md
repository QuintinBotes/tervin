# Three leftovers of unbuilt work

Issues #128 (032 T027, T029), #113 (018 T029) and #127 (031 T044, T045), in that order.

## 1. The Decided section (032 T027, T029)

Built to owner decision 3's recommendation, the composition as spec 032 describes it. The owner has not
confirmed it. Changes what a window command answers, so protected. No schema step, no new command.

- `SpecDetail` gains `decided`: every answer given to this Spec's questions, and to the Orbit runs of
  its Tasks, in the order given. Each row is the question as it was asked, its source, the decision, the
  Task's key where it is a Task's, and whether the file still asks it.
- A spec-kit answer is decided only once `spec.md` holds it: unsaved, it is open and stays where it is.
- An answer whose question was reworded or taken out is still a decision. The row says the file no longer
  asks it, which nothing on the surface showed before.
- The window draws one section, "decided on <slug>", with no control, and no section where there is no
  decision. A decided question leaves the questions list, so it is drawn once.
- Reading is all it does. `orbit` is not run: the rows are the board's own.

## 2. An Orbit candidate through the merge queue (018 T029)

Changes what an Approve merges and where a check runs, so protected. **No schema step.** `OrbitCut` gains
one field, `delivered`.

**The checkout to rebase in.** An Approve of a candidate that is not first, or that the target has moved
past, is queued like any other. The press then cuts `cut.branch` at the candidate in a worktree of its
own, `<data>/orbit/merges/<task id>.<candidate>`. The name says which Task it is for and which commit was
approved. Since the review, a file beside it names the branch Tervin cut and the commits the queue made:
a branch at the right commit was not proof of who made it. A process that ends before that file is written
leaves a checkout that is kept and named, never deleted. `Task.worktree` is not written, since
an earlier attempt's checkout can be there and is neither merged nor removed.

- The first in line with nothing ahead and the target where it was still squashes at once, as before.
- A step reads the Task with that checkout in place of its own, and everything after is the queue's own
  path: the breaker, review-voice, the rebase, the checks, the fast-forward, the cleanup.
- `stands` asks `orbit::cut` again and goes on only for the same candidate, then `verified_this` and
  `approval` again.
- What Tervin deletes is that worktree, without force, and that branch. Send back and Reject remove both
  where the branch is at a commit the queue made or the candidate. Anything else is kept and named.
- Review's Conflicts lists the checkout, or a conflict in it could not be settled.

**The checks of a Task with no Thread.** `gates::pass_now` takes the checkout from the step. Rules is
asked as for any check, with no Thread on the request, and the request can be answered once and not
edited: an edited line would be approved and not be what runs. While it waits, "still this Task's work"
is that the Task is in Review and in the queue. A Task that has a worktree and lost its Thread is checked
the same way, where before it was refused.

**A report that names a branch.** Orbit's delivery commit is another commit of the same files, and a
local mode's branch is at the candidate. So the branch has to be in this repository and hold the
candidate's files, and then the candidate is what is merged, from Tervin's own branch. Orbit's branch is
never moved or deleted, and Review says it is kept. Refused with the reason: a branch that is not here, one
that holds other files, and a run whose branch has a pull request, which is where it is merged.

## 3. The handoff arena (031 T044, T045)

Changes who holds a Task and adds a schema step, so protected, with a review of its own.

**Schema 22** (`tervin-work/src/store/arena.rs`, a new step; step 18 is not edited). `arenas` gains three
nullable columns, `from_thread`, `from_branch` and `from_worktree`: who the Task was taken from. A board
written before has them NULL, which is what an arena that took it from nobody has. No backfill. A `v21`
board opens at 22 with its rows as they were, and a `v22.sqlite3` fixture is added.

**The reservation.** `Store::reserve_arena` takes `from`, the Thread the preview named. With one, the Task
has to be In progress and held by that Thread, and may have a branch, a worktree and a port, which every
other arena still refuses. In that same transaction the Task loses its Thread, branch and worktree and the
arena keeps the three. The port stays the Task's and a pick replaces it, as today. One arena per Task, ever,
is unchanged, so a Task that had one is refused with a sentence of its own, and is handed to one agent.

**Giving it back.** `fail_arena_lane` closes the arena when its last lane fails. In that write the maker's
three go back on the Task, where the Task still has none of its own. A lane whose agent started is never
taken back from: the arena is then open and a person picks or rejects.

**After an end in between.** A lane has its port written before its agent is started, so a lane that is
claimed and has none was never started. `arena::settle_abandoned` fails those lanes, which gives the Task
back where every lane failed. It runs at start and before a launch is previewed, and only on a Task whose
lock no Tervin holds, this one included: the reserving process holds it from before the write until the last
lane is answered. A lane that has a port and no answer may have an agent. It is left, nothing is given back,
and the person decides as with any interrupted arena.

**One packet, one prompt.** `ArenaDraft` gains `handoff`. The packet is built for lane A and offered to each
later lane, which takes it where the maker's record still says the same; where it does not, the prompts
differ and the arena is refused whole, as any odd lane is. Each lane's agent is started without a prompt and
`send_task_handoff` sends it, so each lane has one receipt, one Run of kind `handoff` and one digest, and
all the digests are equal. A maker who is forgotten takes the kept previews with them.

**Order.** The verdict lock is held while the maker is confirmed ended, read as not live, and the arena is
reserved. After that the maker's Thread is not the Task's, so a resume of it is refused. Each lane then takes
the lock for its own start and send, as an arena's lanes do now, and asks once more that the maker's record
is there. Uncommitted work in the maker's checkout refuses the whole arena, as it refuses a handoff.

**The window.** No new menu row: the handoff's own modal can add agents, and with two or more it is an
arena. Not built: saying on the card who the arena was taken from.
