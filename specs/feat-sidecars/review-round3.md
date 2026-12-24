# Review round 3: the sidecar nonce under spec 040's access mode

One Codex review (`gpt-6.3-astra`, read-only, reasoning high) of `serve_connection`'s admission after
merging spec 040 Part A (d5a41e72). No P1. It found no input that gets a verb answered under
`spawned` without passing `admit()` or holding a nonce live at admission.

| # | Finding | Resolution |
|---|---------|------------|
| P2-1 | A request admitted by a live nonce still runs if the launch retires while its handler runs (shown by holding `origins.in_order()`). | Not changed. Admission is per line, when the line arrives, for every origin: a pane program that exits mid-request has its line run too. The words were sent by a sidecar that was then live and consented to. The held path rechecks because a hold can last minutes (`ask.rs`). |
| P2-2 | `refused_unread` named the `tool` a nonce-carried request wrote, not the sidecar. | Fixed: it takes the actor from `deps.context`. Test: `an_unreadable_acting_request_with_a_live_nonce_is_recorded_as_the_sidecar`, seen failing. |
| P2-3 | Parsing the line into a `Value` to take the nonce off collapsed a field given twice (`"submit":false,"submit":true` submitted). | Fixed: the line is read through `Once`, which refuses a key given twice at any depth, as the derived requests did. Test: `a_request_giving_a_field_twice_is_refused_with_or_without_a_nonce`, seen failing. |
| P3-4 | An idle watch a nonce admitted stays open after the launch retires; it is sent nothing and ends at its next event. | Not changed: the same as a watch the mode stops admitting (spec 040's design). The T012 note now says this. |
| P3-5 | `contribute` reads as acting in `disclosure` but writes no audit pair (041 FR-007 says ungated) while `set-status` (040) writes one. | Left for the owner: 040 SC-002 and 041 FR-007 disagree. |
