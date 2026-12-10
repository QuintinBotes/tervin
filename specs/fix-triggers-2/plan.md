# fix-triggers-2: plan, and what came of it

Two surfaces, planned, reviewed and committed apart. Both were NO-GO in their third round with
findings the change itself introduced, so those parts were taken out. What is left:

| Issue | What is on the branch |
|---|---|
| #496 | `rules_evaluate` answers with the id of the pending origin it recorded, `pty_write` is given it back, and promotes exactly that one. No write is told apart by its text any more, so that code went. |
| #495 | A Block that finishes before the step is submitted is not read as the step's end. |
| #492, second half | Withdraw is offered beside Enable when the answer is stale. |
| #494, first part | A stored set that cannot be decoded is copied to a key of its own before a save replaces it. |

Taken out, with the round-3 findings that did it: the check of a match as it runs (#470, #471,
#491), an answer being for the listing it was pressed under (#492, first half), a grant compared
with the stored answer (#493), and the merge of two windows' saves (#494, second part), with the
reload that keeps an unreadable set's triggers and rests on the check (#494, third part).

Reviewing: `review-a-round*.md` is what a match runs, `review-b-round*.md` is consent and saves.
Round 1 was of the plan, rounds 2 and 3 of the code. They cite the code as it was then. The plan
they reviewed follows.

---

# fix-triggers-2: plan

Two surfaces, reviewed and committed apart. Base: `cd72be50`.

## Surface A: what a match runs (#470, #471, #491, #495, #496)

Today a match is a list of command lines plus a trigger's id, and the window holds it until the
matched command ends (up to ten minutes, or longer behind an approval sheet). Nothing at the moment
of running knows which trigger it was or whether consent still stands.

**The rule: dispatch does not change, and a check is added at the end.** What a match asks for, what
is withheld, which pane it holds and when it lets go, all stay as they are up to the write. So the
only new outcome is a refusal where the bytes would have gone.

**A match gets one identity, made and kept by the host.** `BlockEvent::TriggerFired` carries the
whole trigger that matched and the resolved root of the project the set it came from was read for.
Where the event carries a command or a Thread, the host records a `MatchedTrigger`:

- the trigger that matched, or nothing where the one now at its id (which is the one whose actions
  the event carries, as today) asks for another command or Thread;
- for a project trigger, that root, and the digest its `.tervin/` had as the set was read from it,
  which the compiled set now carries.

Equal identities are kept once, in a list that is never trimmed (one per distinct definition and
digest). The event carries the identity's number as `match`; the window hands it back unread.

**One check, `AppState::match_refusal(number)`, asked by the host where the act happens:**

- `pty_write`, immediately before the write, in the same synchronous call.
- `thread_start`, before a worktree is cut, and again immediately before the adapter launches.

It refuses when the number is unknown; the trigger was already another one when it was dispatched; a
project trigger's root no longer reads as the same digest, or its recorded answer is not `Given` at
it; a global trigger is not in the stored set, switched on, with the same id, pattern and actions, or
that set cannot be read. A change of name alone does not matter.

A project trigger is checked against **its own** project, whichever is open: the project root follows
the focused pane, so refusing on a project change would stop a trigger because someone clicked
another pane. With A withdrawn and B open, A's answer is the one read (#491.1).

The window hears of it: `StepPorts.submit` returns the write's promise, a rejection ends the wait,
and the run says `Trigger "X" stopped before step 1 of 2, ...: <the host's sentence> Nothing was
submitted for it.` A Thread's refusal is said by the `catch` already there. A person can be shown an
approval sheet for a step that is then refused; after a refusal the run is over, as after a denial. The refusal is what
the run says even where a Block with the step's text arrived before it.

**What a refusal lets go of.** A refused run holds its trigger and its pane no longer than any run
that has ended: the trigger cools down for five seconds from then, and another match that comes
after may run, if it may run itself. Before, the command that should not have run held both for as
long as it took. That is the issues' "nothing runs" and no more: each later match is checked as its
own.

Two things take longer because the host now reads a directory first, so neither may depend on it:
a Thread's cooldown starts as the launch is asked for as well as when it ends, and a Block is
matched with the write that made it by when the write was made, not by when the gate answered.

| Issue | Change |
|---|---|
| #470, #471, #491.1 | the check above |
| #491.2 | The event carries the project of a project trigger, and the window's busy state and cooldown go by project and id. |
| #496 | `rules_evaluate` answers with the id of the pending origin it recorded, `pty_write` is given it back, and promotes exactly that one. No write is told apart by its text any more, so that code goes. |
| #495 | A Block that finishes before the step is submitted is not read as the step's end. One that is reported after the submit still is, as today. |

Not changed, and there before: #444, but for what its run and Thread do: a set compiled from other
bytes than the ones consented to has another digest, and is refused as it runs. A withdrawal in another process between the check and the write, which are adjacent.

## Surface B: consent and saves (#492, #493, #494)

| Issue | Change |
|---|---|
| #492.1 | The host keeps what each listing was read as (the resolved root and where its answer is stored, the digest, the stored answer, which is also the one shown), and gives it a number, as for a match. The panel's buttons send the number of the listing they are drawn under, in place of the digest, and the answer is for that. |
| #492.2 | Withdraw is offered beside Enable when the answer is stale. |
| #493 | Each answer, a grant or a withdrawal, also writes a random revision under a key of its own, in the same transaction. A listing holds the record and the revision as they were before its files were read, and a grant is written only where both are still those; otherwise it is refused and said. A withdrawal still deletes the record, and is always written. This replaces #290's narrower test. |
| #494.1 | Where a save finds a stored set it cannot decode, that text is copied to a key of its own before it is replaced. The sentence in Settings says so. |
| #494.2 | Settings sends the list it loaded beside the list it saves. Where the stored list is still the loaded one, the new one is saved as it is. Otherwise the two sets of changes are merged by id (the saver's order, then what was added elsewhere); a trigger changed differently on both sides, or a merged list past the limit, refuses the save and says which. Settings gets back what was stored. Settings saves once at a time, and keeps what was edited while a save was out as an edit of what it sent. |
| #494.3 | A project reload that cannot read the stored set, or decode it, keeps the user's triggers that are in force. Their commands meet surface A's check, which refuses them while the set cannot be read. |
| #494.4 | Surface A's check reads the stored set, so a trigger deleted elsewhere runs and starts nothing here. It still marks and notifies until a reload. |

A grant's and a save's read and write are one immediate transaction. #494.3 and #494.4 rest on
surface A.

## Reviews at the time

Round 1 of each was of this plan, and is why both differ from its first version.
