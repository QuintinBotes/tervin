# Plan: a handoff is proposed on the card and launched by a person (spec 012 US4, #107)

T025 to T029. The design is `specs/012-coordinator/plan.md` part B4 as D21 narrowed it, with the
owner's answers T037 (a person presses) and T039 (a press never stops a live maker). The surfaces
touched are the IPC command surface (`task_list`, `launch_preview`, `task_launch`) and the claim in
the shared launch path. No command, no schema step and no rule is added.

## The proposal

`TaskCard.handoff: { to_role, because } | null`, filled by `task_list` and by nothing else. Only for
an unarchived Task In progress that holds a Thread and a Role. The receiver is
`coordinator::handoff_target`, the one the launch preview reads. `because` is one of:

- `tests_passed { block_id, passed, at }`: the maker's Thread's **recorded** Block that ended last
  exited 0 with tests passed and none failed. Any Block that ends later withdraws it.
- `thread_completed { at }`: the Thread's newest `thread.completed`, with no prompt and no failure
  recorded after it.

The card is read again on `board://handoff`, sent once that evidence is written.

The limit D21 asked to have said: a command still running is not recorded, so it withdraws nothing
until it ends. The sentence is history ("tests passed in Block b12 at 10:42"), and never says the
work passes now. A read that fails proposes nothing and is logged; it never costs the board.

## The launch

`LaunchDraft.purpose: "handoff"`, the third arm beside work and grill, through the one launch path.

- The Role defaults to the rule's receiver; the person may pick another in the modal.
- The base is the tip of the Task's own branch and no other. No fetch: the ref is local.
- The branch is `task/<key>-<role>`, with the Thread id after it where that is taken.
- The prompt is the Task's own launch prompt with 028's packet of the maker's Thread in the place
  Orbit's report has, so the modal shows all of it before the press. Role instructions stay last.
- Refused, at the preview and again at the press, while the maker's session can still take a
  prompt, and while its worktree holds uncommitted changes: the receiver starts from the branch's
  last commit, so those would be left behind without a word.
- A Grill, a routine, an arena, a board rule and `tervin ctl` cannot ask for one: each builds its
  own draft and names no purpose.

## The claim

`claim_task_launch` refuses a Task that has a Thread. `claim_task_handoff` is the same transaction
and the same checks, and accepts exactly the Thread the preview named, on a Task In progress. A
refused start gives the claim back to that Thread instead of clearing it. The branch and worktree
move and return in the same writes, and a container's record keeps them for its reaper. The verdict
lock is held from the live check to the end of the send, so a resume or a Forget of the maker is
before it (and is seen) or after it. A maker's session that has ended is confirmed gone first, with
Send back's own stop; one that can still take a prompt is refused and never stopped.

## The send

The agent starts with no prompt and is registered; the text then goes through `deliver_handoff`,
which writes 028's receipt and the handoff Run naming both Threads and the sha256 of the bytes. The
launch Run's intent names the maker's Thread and the same digest, and holds no copy of the packet. A send that fails leaves the new
Thread on the Task, says so, and names nothing as sent.

A packet dies with its Thread: a retained preview of a forgotten Thread is dropped, and the row is
read again under the snapshot lock before the send.

## Left out

Launching a handoff unattended (T037). Fan-out (D11). Stopping the maker for the person (T039). The
packet's lines cannot be edited in this modal; the Thread's own Hand off window does that.
