# Review round 4: a sidecar's nonce honoured only from its own process tree

One Codex review (`gpt-6.3-astra`, read-only, reasoning high) of 1ccbea0c, which made `ctl::descends`
walk a nonce's caller up to the process Tervin started for that launch under `spawned`. No P1. It
found the fresh-request path sound: nonce resolved, then the walk, then the verb; `child.id()` is the
right target; a restart or a reused id cannot match (id and start time, published with the nonce).

| # | Finding | Resolution |
|---|---------|------------|
| P2-1 | A watch a nonce opened under `same-user` kept receiving events after the mode was narrowed to `spawned`; its check asked only whether the launch was live. | Fixed: it asks `descent` too, under the mode as it is at each event. Test `a_watch_a_nonce_opened_under_the_wide_mode_ends_when_the_mode_is_narrowed`, seen failing. |
| P2-2 | The refusal's audit pair stored the line's `verb` unchecked (4,096 characters kept). | Fixed: a verb Tervin knows, or "a request". Asserted in `a_program_outside_the_sidecars_tree_holding_its_live_nonce_is_refused_and_recorded`. Each refusal still writes one pair; only a holder of a live nonce can cause one, as any refused acting request from a pane writes one. |
| P3 | A sidecar whose first act is a request can race the session being published after the spawn, and is refused as a dead nonce. | Not changed: it predates this commit and fails closed (a false refusal). Publishing the nonce before the spawn would admit nothing more, as the process is not known yet. |
