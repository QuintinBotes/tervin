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

It is refused by the same path as a rule's refusal, so it has the same row, delivery and Run. The
queued "allowed" row is not written if its job has not begun. One SQLite is already writing may
land, and the "denied" row is behind it in the same queue, so the newest row says what happened.

An adapter with no hold (ACP) waits as before: its agent waits too, and nothing expires.

## Not changed

Time spent before that wait, reading rules, a Task's token limit or a project's vouch, is not
bounded here. It counts against the hold, so a decision that took all of it is refused.

## Test

`an_allow_not_recorded_by_the_end_of_the_hold_is_refused_then`: a second connection holds
the write lock on the real file.

## Review, 2026-12-22

One read-only Codex review: NO-GO. Fixed: P1, an allow could win a tie at the deadline; P1, the late
refusal skipped delivery and the Ledger; P2, the test did not cover either; P3, the sentence claimed
nothing had run. Fixed in part, P2: a late "allowed" row is now left out unless SQLite is already
writing it. What stands is two faults at once: that write succeeds and the "denied" one behind it
fails, which is kept in memory and said in Diagnostics, and lost at a restart. A hook that hangs up
during the wait still leaves its "allowed" row, as before this change.
