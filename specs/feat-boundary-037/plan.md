# Spec 037, the unbuilt part (#138): plan (2026-12-22)

The owner asked on 2026-12-22 for open issues to be implemented, which schedules what
`specs/037-boundary-hardening/tasks.md` marks as not scheduled. Each task was read against the
code at `ec7cfbf0` first, because #152, #153, #164, #211, #357, #394 to #427 and #500 to #502
landed after the tasks were written.

## 1. The three git rules follow the classifier (T036 to T039, T041, T099)

What changed since revision 4 of the policy plan: #152 gave the built-in Force push rule git's own
reader (`PolicyRule::holds_back`, `git::forces_a_push`), so a serialised `Pattern::Git` with six
default rules is no longer the smallest form. "Hard reset" and "Git clean" take the same step: each
built-in rule holds a line back when its regex matches **or** when the reader finds its form.

- Stricter only, by construction: the regexes stay, the reader is joined with `||`, and
  `holds_back` is asked only for a rule that denies or asks. An allow rule never reaches it. A rule
  the person switched off is not asked at all, as today.
- No serialised change, no rules-file change, no IPC change.
- Settings draws the pattern of each of the three with the words that it also matches what git
  itself reads as one (T037, T039), since the regex alone would understate the rule.
- T099's table runs every US1 input through the final classifier.

## 2. An edited request (T042 to T045, T110)

#153 settled the half about agents another way: the engine refuses an edit to any request with a
Thread, under its lock, and the request stays pending. That is kept; it is stricter than denying
the original. What is left is a request with no Thread (a workflow or notebook step's, a
trigger's), whose edit takes the original out of the pending set with **no audit row**.

- Host: the `ReEvaluate` arm records `decided` / `denied` for the original, detail "Original
  request denied because the user edited the command.", and waits for that write before it answers.
  Only that answer carries the edited text to the step runner, which puts it to Tervin Rules as a
  new command. If the row could not be written, the answer is `denied` with no command, so no edit
  is judged on an unrecorded denial; the person is told why.
- Any hold on the request is released as denied with the same reason. None is expected.
- Renderer, from rounds 2 and 3: an answer the host gives that ends a request takes that id off
  the window's list at once, before the list is read again. That one rule removes the states the
  three rounds found (a failed refresh leaving an answered request with live controls, an answer
  overwritten by another request's, a stale request with no way past it), with no settled
  rendering and no Close. A list read that was asked for before the answer is not believed about
  that id. A message about an answer is kept with the id it is about.
- Copy: the edit's sentence, the footer, the Afterwards row and the failed-read notice.

## 3. A long Thread (T086, T087, T089 to T091, T112, T113)

One rule for both a live and a recorded Thread: **the newest 5,000 events are held whole; of older
ones, only the kinds no view derives anything from are left out**, and they are counted. Requests,
answers, plans, tool calls, costs, reads, edits, handoffs and state changes are always held, so
nothing a waiting approval needs, and none of the readers round 1 (C1) and round 2 (C6) listed, reads
a gap.

- Store: `thread_page(thread, limit, may_omit)` in one transaction, which is one snapshot (C9): the
  newest `limit` rows, every older row of a kind not in `may_omit`, and a row a `file.read` follows
  (the Code view reads that adjacency). Of heartbeats, the first and newest per key, as a live Thread
  keeps, and they do not count towards `limit`. Also held whatever their age: the oldest event stored
  and the newest thing the agent said. At most 15,000 older tool calls and file reads, with `cut` set
  when there were more; every other kind a view derives from is read whole. It counts what is not
  there and what did not decode.
  `thread_page_before(thread, event id, limit)` is a contiguous page.
- IPC: `thread_events` keeps its name and two arguments, gains `may_omit` and `before`, and answers a
  page rather than a list. Changed while building from a second command: two reads of one record under
  two names was the larger surface. The handoff, `ctl` and trace readers are unchanged.
- Window: `openStoredThread` and `loadThreadEvents` read it. `appendThreadEvent` applies the same
  rule. The Thread panel says how many earlier events are not shown and offers "Show earlier events",
  a page at a time, into the panel only: a page never goes through the live reducer (C3).
- An event the host could not store is told to the windows (`thread://unstored`), which then hold it
  whatever its age, since nothing could bring it back.
- `eventsCut` now means older tool calls and reads were too many, and never that the newest events are
  missing. Graph and the Code map say so; Usage has nothing left to say, since every report is read.
- No schema step.

## Left out

T077, T078 and T080 (how long audit is kept is the owner's), T050 to T053, T026, T106, T107.

## Review

One read-only Codex review of the built diff, per the owner's rule of 2026-12-10.
