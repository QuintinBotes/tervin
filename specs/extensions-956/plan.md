# Plan: what an extension shows is drawn where it belongs (#956)

Slice 5 of `specs/058-extensions/spec.md`. It adds one IPC command and one event, and a refusal on the control
socket, so this is written before the code and the review is of the diff. No ask, no audit row and no stored key
is added or changed.

## What is drawn where

| Contribution | From | Where |
|---|---|---|
| `badge` on a pane | an extension (`show pane.status`), a sidecar | that pane's header, and Settings as before |
| `badge` on a Task | a sidecar | that Task's card on Board, and Settings as before |
| `row` with a `target`, new | a sidecar | that Task's card on Board, and Settings as before |
| `status`, `form`, a `row` with no `target` | either | Settings, as before |
| `badge` on a Thread or background work | a sidecar | Settings, as before |

One program has one badge on a pane or a Task: a second replaces the first, as spec 041 has it. The bounds are
041's and are not touched: 12 characters, 50 badges, 200 rows, 200 characters a field.

`row.target` is a Task of the project the sidecar was started for, by id or key. A badge takes a key too now,
as a finding did already. Both are kept under the Task's id.

## No Task slot for an extension

A program could only put something on a Task it can name. Nothing it may ask for names one: `read pane.cwd`
gives a pane's id and folder, and a Task's worktree is named after a Thread. A refusal that tells a Task that
exists from one that does not would itself be a read, of keys that count up from 1. So no ask is added, and a
badge or a row about a Task from an extension is refused in the words used for anything that is not there. What
would make it honest is the person handing one over, for example an attach of one Task to one extension.

## How it reaches the window

- `Sidecars::publish` sends an extension's badges, and nothing else it shows, on `extension://contributions`; a
  window that opens later reads `extension_contributions`. Sidecars keep their own event and command.
- The same list is not sent twice, so a status or a row that changes often sends nothing for an extension.
- It is sent after a contribution, a withdrawn ask, an exit, a replaced run, and when a pane's session ends or it
  closes, or a Task is deleted. There is no poll.
- Each list has a number, given under the lock it is read and sent in, and a window keeps the highest. A window's
  own read goes the same way, so no window holds a list the host does not know was given out. A window that could
  not subscribe shows none.
- In the window one store holds what is shown for each target. The header's and the card's parts read only their
  own target, and keep the same value when nothing about it changed, so no terminal and no board is drawn again.

## When it goes

The run's exit clears it, as before, so a stop, a removed or replaced extension, a changed file and external
control going off all end in the same event. A program that does not end when asked is killed after three
seconds, and what it showed goes then. A closed pane, one whose session ended, or a deleted Task takes its badge with it, which also frees
its place among the 50; whether the target is there is asked again under the lock the badge is written in.

## Whose words

- Drawn with the program's name in front, always; the name is Tervin's, from the token. Sideways room is taken
  from the claim before the name.
- The header draws two, in the order of their names, then "+1". All of them are in a tooltip and in the text a
  screen reader reads. No live region, and nothing to press.
- `warn` is a triangle and weight, the others a puzzle piece. None is the attention colour.
- **The word rule.** A badge, and a row on a Task, is refused if one of its words begins with `approv`, `allow`,
  `permi`, `authori`, `wait` or `await`, or is `you` or `your`. A word is a run of letters and digits, in any case.
  What it does not catch: another language, another word for it (`LGTM`, `ok`, `ready`, `pending`), a letter that
  looks like another, a tick or an emoji, letters with spaces between them, and the program's own name. What it
  refuses though it is innocent: "allowlist", "permission denied", "wait 3s". It does not apply to a status, a form
  or a row that stays in Settings, under the program's heading.

## Not here

A press on a badge, a badge in the tab strip or the sidebar, a status on Threads, a setting to hide them (the
switch over the ask does that for an extension, Stop for a sidecar).
