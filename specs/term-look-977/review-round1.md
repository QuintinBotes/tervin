# Review, round 1

One Codex review of the #977 commit as it first stood, against `plan.md`. Verdict: **NO-GO**. Every
finding was introduced by that commit, and every fix is in the #977 commit as it stands now. There was
no second review.

| Finding | What was done |
|---|---|
| P2: a stored appearance passes no range or type check, so a bad row can stop the window | `withinLook` bounds the look's fields in `appearanceFromStored` |
| P2: putting a change back from the settings history checks the type alone | the same check in `setAppearance` |
| P2: a refused zoom request that overlaps an accepted one leaves the wrong size remembered | `setInterfaceZoom` asks for one size at a time |
| P2: at 150% in the narrowest window, Threads and the dock leave the terminal no width | both columns give way, and the panes keep 196px |
| P3: the capability audit said the permission reaches nothing | it says it can scale any of Tervin's windows |
| P3: a contrast of 4.54 is rounded for the terminal and not for finished commands | finished commands round to a tenth too |

Held by `no_stored_or_restored_value_leaves_a_terminal_that_cannot_be_drawn`,
`bounds_the_terminal's_look_as_the_window_does` and
`asks_for_one_size_at_a_time_and_a_refusal_leaves_the_one_in_force_known`. The column widths and the
contrast rounding have no test of their own: jsdom lays nothing out.
