# fix-security-21: the control-socket findings round 7 of spec 040 Part C left standing

Source: specs/040-gated-control-surface/reviews/round7-build-c.md (also on #141). Each item has a
test that fails before its change.

1. Finding 2 (P1). A project's allow is vouched for against the set it was decided with: the
   engine hands the vouch every rule of that project it read, and `project_rules::vouches` passes
   only when that set is exactly the file's rules now (approved, so all of them). Another Tervin's
   revision that adds a deny, approved there and not yet read here, makes the vouch fail, so the
   allow decides nothing until this instance reloads. `Vouch` gains one argument.
2. Finding 3 (P1). A busy `close-tab` asks the rules once per pane of the tab, each at that pane's
   place; every one must be an allow naming a rule, else the close is refused.
3. Finding 4 (P1). `send-key`'s per-key check is `preview_subject` at the pane's context, built
   first (so `meet` has run), in place of `rule_for`, which read every project's rules unplaced.
4. Finding 5 (P1). An act allowed at once is checked again after its audit pair, as a held one
   already is (`deliver_act`): the pane still open, `blocked` clear, and for keys the same
   directory and host. One helper, `acting::unfit`, serves both.
5. Finding 8 (P2). `acted` decides a close that ends something with `preview_subject`, which holds
   nothing, so it never enters the pending set.
6. Finding 6, nested part (P2). `launch_error` reads the cause under a `Dispatch`, so a
   `ContainerUnconfirmed` wrapped in a failed send still keeps what the container mounted.

Not here: finding 1, 6 (first part), 7, 9, 10 (introduced by Part C, its builder's).
