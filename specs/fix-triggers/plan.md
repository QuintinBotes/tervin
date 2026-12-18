# fix-triggers: plan

How a trigger set is loaded, published, consented to and run. The rule every change here
keeps: a project's command runs only while the trigger that matched is the one in force and
its project's consent stands. Nothing may run that did not before.

## Surface A

| Issue | Change |
|---|---|
| #472 | `triggers_save` refuses a trigger whose id starts with the project prefix. |
| #473 | A failed read of the stored set is an error. Settings draws no editor over it; startup says so and runs none of the set. |
| #474 | A save and a project reload hold one lock from the read to the swap. |
| #475 | A pane takes the set in force with the `panes` lock held, which is how a swap reaches panes. |
| #471 (taken out) | A match carries the whole trigger, and it may act only if the trigger now at its id is equal to it. |
| #470 (taken out) | `trigger_withheld`, a read-only IPC command, is asked before each command is put to Rules, again after a person approves one, and right before each Thread is started. It reads consent fresh. A failure holds the action. |

## Surface B

| Issue | Change |
|---|---|
| #444 (taken out) | Where consent answers for a trigger, the same read of `.tervin/` has to hold that trigger. If it does not, the match is withheld as stale. Nothing is loaded again by it. |
| #290 | A grant that began over a recorded answer is written only if a record is still there, in one statement. |

#470, #471 and #444 were built and taken out at the round cap: review-a-round3.md and
review-b-round3.md. Codex declined one run of the second Surface B review on content grounds; it
was asked again in plainer words, and that run is review-b-round2.md.

Out of scope: a consent that names the project it was shown for; #444 for layouts, workflows
and notebooks, which read and consent in one step already.
