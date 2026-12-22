# An automatic allow is answered inside the agent's hold

Issue #836, found by the review of spec 022.

## The fault

`TervinArbiter::decide_with` waits for the audit row of a call Tervin Rules allow with no sheet.
The wait had no deadline. SQLite's busy timeout is 5 s and queued jobs add to it, so an older Claude
Code's hook, held 3.5 s, could expire unanswered. Claude Code then goes on with its own checks, and
Tervin's answer reaches nobody.

## The change

The wait ends at what is left of the hold. Past it the call is refused with
`NOT_RECORDED_IN_TIME`. That is the owner's rule for anything Tervin would act on by itself: not
done unrecorded (#587).

The queued "allowed" row may still be written later. A "denied" row is queued after it by the same
recorder, which writes in order, so the newest row says what happened. Taking the first row back
would need the recorder to cancel a job that may be in SQLite already.

An adapter with no hold (ACP) waits as before: its agent waits too, and nothing expires.

## Not changed

Time spent before that wait, reading rules, a Task's token limit or a project's vouch, is not
bounded here. It counts against the hold, so a decision that took all of it is refused.

## Test

`an_allow_that_cannot_be_recorded_inside_the_hold_is_refused_inside_it`: a second connection holds
the write lock on the real file.
