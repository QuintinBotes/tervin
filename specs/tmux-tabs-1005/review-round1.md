# The one review of #1005

Codex (`gpt-6.3-astra`, high, read-only) on the commit named below, as it answered. What was done follows it.

## Correctness review — `11d201e8` (#1005)

**Two P1 findings and seven P2 findings.** The commit fixes the ordinary window-move notification problem and removes the known `if-shell` reply mismatch. Several other event sequences still produce incorrect results.

### P1

**1. Closing a tab can kill a pane that was never included in the confirmation.**  
**Pre-existing, newly reachable through Tervin's pane moves.**  
`ui/src/App.tsx:1748–1763`, `ui/src/lib/tmuxtabs.ts:100–107,139–148`, `crates/tervin-app/src/tmux_cc/follow.rs:670–673`

1. Window A contains a running editor. Window B contains a shell.
2. Move the editor into B over a slow connection.
3. Before the new arrangement arrives, request and confirm closing B.
4. tmux executes `join-pane` followed by `kill-window`.

The confirmation checks the UI's current pane list, which can still contain only the shell. Rust checks that the window exists, without checking its membership. Both processes die.

The close must be conditional on the membership the person confirmed, checked at execution time in tmux.

**2. A sufficiently large held grid can freeze or exhaust the webview.**  
**Introduced.**  
`crates/session-manager/src/tmux_control.rs:428–439`, `ui/src/lib/tmuxtabs.ts:210–215`, `ui/src/terminal/heldgrid.ts:35–40`

Consider a manually sized 10,000×10,000 tmux window held by another client. The four-pixel font floor stops shrinking the text, but `term.resize()` still receives all 100 million cells.

The installed xterm implementation allocates 12 bytes per buffer cell. Its WebGL renderer additionally allocates three arrays of eleven floats per cell. Those glyph arrays alone request 13.2 GB.

There is no cell-count budget before the synchronous resize. The host's 100-pane ceiling does not bound this work. The UI needs a bounded rendering policy for grids it cannot safely represent.

### P2

**3. Breaking or joining a pane can move it outside the followed session.**  
**Introduced.**  
`crates/tervin-app/src/tmux_cc/follow.rs:644–650,707–712`

Two concrete cases:

- A and B have a linked window `@4` containing two panes. Tervin follows A, and B was most recently active. `break-pane` targets bare `@4`. tmux can resolve that target through B and create the new window there. The pane disappears from Tervin while continuing to run.
- Another client moves the destination pane into B after Tervin's last listing. Before the next merge, `MovePane` still accepts its route and `join-pane` follows the bare pane ID into B.

tmux resolves bare IDs server-wide and chooses a session for linked windows according to activity. See [tmux 3.8a target resolution](https://raw.githubusercontent.com/tmux/tmux/3.8a/cmd-find.c) and [break-pane's destination handling](https://raw.githubusercontent.com/tmux/tmux/3.8/cmd-break-pane.c).

Both ends of these operations need session-qualified targets, as `MoveWindow` already uses.

**4. A terminal arriving after an unrelated client can still be shrunk.**  
**Pre-existing behaviour, incompletely fixed.**  
`crates/tervin-app/src/tmux_cc/follow.rs:211–237,275–284,579–595`

Let Tervin state 90×20 in session A while another client is attached only to B. `share()` removes `ignore-size`. Now attach a 150×50 terminal to A.

The existing 90×20 per-window cap participates in tmux's sizing immediately. Tervin restores `ignore-size` only after receiving the notification, asking for clients and sending another command pair. The terminal can therefore be shrunk before recovery.

This violates the plan's explicit guarantee that it will never shrink, even momentarily.

**5. One linked window can leave unrelated windows undersized indefinitely.**  
**Introduced.**  
`crates/tervin-app/src/tmux_cc/follow.rs:212–224,392–425,549–554`

Session A contains `@0` and `@1`. Session B contains a link to `@0` only. Attach a terminal to B and Tervin to A.

The one overlapping window sets `state.theirs` for **every** window in A. Tervin becomes ignored server-wide. Nothing else sizes `@1`, so it can retain its previous 80×24 grid even when its visible Tervin pane has room for 160×40. The divider is disabled there too.

This needs an explicit policy for partially overlapping sessions. The current connection-wide decision cannot implement the stated per-window behaviour.

**6. An after-hook can still shift replies and remove live tabs.**  
**Pre-existing matcher defect, with a new trigger in this commit.**  
`crates/session-manager/src/tmux_control.rs:279–288,1051–1060`, `crates/tervin-app/src/tmux_cc/follow.rs:275–295,361–369`

Configure an `after-list-clients` hook that runs `display-message -p hook`. During a refresh, let the writer queue all three questions before the replies arrive.

The hook's reply can consume the pending `list-windows` callback. The actual window listing then consumes the `list-panes` callback. Both parsers accept an empty result from unexpected rows, so `merge()` can remove every binding and tab.

The parser discards envelope flags, and the reader consumes one pending callback per envelope. Removing `if-shell` fixes one source of extra envelopes. tmux also inserts hook commands into its command queue and emits guards for control clients. See [tmux's command queue](https://raw.githubusercontent.com/tmux/tmux/3.8a/cmd-queue.c) and [hook insertion](https://raw.githubusercontent.com/tmux/tmux/master/hooks.c).

**7. A hidden tab can permanently miss the resize when another client lets go.**  
**Introduced.**  
`ui/src/components/TerminalPane.tsx:1040–1056,6149–6152,7056–7063`, `crates/tervin-app/src/tmux_cc/follow.rs:461–473,553–555`

1. Tervin has room for 100×30. Another terminal holds the grid at 150×49.
2. Hide the tab and detach the terminal. tmux returns to 100×30.
3. The held effect clears `handles.held`, but `safeFit()` returns early because the host is hidden.
4. Resize Tervin so the tab will have room for 150×49, then reveal it.

xterm is already 150×49. FitAddon consequently emits no resize event. Rust still has 100×30 in `drawn`, and its resettle considers that size already stated.

I reproduced this missing resize using the installed xterm and FitAddon with simulated dimensions. The first successful measurement after release must explicitly report the available grid.

**8. Unpinning a tab leaves an ordinary strip in the wrong order.**  
**Pre-existing ordering behaviour, left uncovered by the new synchronization.**  
`ui/src/lib/store.ts:7089–7101`, `ui/src/lib/tmuxtabs.ts:180–187,287,335–350`

Start with `@0 @1 @2`. Pin `@2`, then unpin it. The strip remains `@2 @0 @1`, although tmux still has `@0 @1 @2`. At this point no pins or groups remain.

I reproduced this in memory. The pin setter does not reapply the recorded tmux order, and tmux has no reason to send another notification.

**9. Zoom's replacement introduces a check-then-toggle race.**  
**Introduced.**  
`crates/tervin-app/src/tmux_cc/follow.rs:676–683`

Issue two `Zoom` requests before either completes. Both can read `window_zoomed_flag = 0`, then each sends `resize-pane -Z`. The second undoes the first. The same issue applies to concurrent unzoom requests and changes made by another client between the query and toggle.

The previous conditional ran in tmux. The replacement loses that atomicity.

### P3

**10. The next attachment can inherit another terminal's pinned grid.**  
**Introduced.**  
`ui/src/components/TerminalPane.tsx:2586–2588`, `ui/src/components/ConnectionsPanel.tsx:284–296`

While the active pane is held at 150×49 in a space that fits 100×30, attach a different session. `paneGrid()` returns the pinned xterm dimensions, which become the new connection's initial client size. The first visible pane normally corrects it, but unseen windows can retain the wrong initial size.

### Other checks

- I found no direct command-text injection in the three new acts. The numeric ID validation and connection checks work for the listing they have. Finding 3 concerns target resolution and stale membership.
- I found no new lock-order cycle or synchronous command wait on the reader thread. `tmux_cc_run` uses the blocking worker, and `share()` queues its command pair.
- I found no demonstrated self-sustaining resize or question loop. The ordinary held-grid resize callback correctly suppresses reporting the pinned dimensions.

### Verification

All **28 targeted UI tests passed**, as did both TypeScript checks, ESLint and `git diff --check`. The working tree remains clean.

The read-only environment prevented a private tmux server run, and the escalation request failed. I therefore checked the Rust paths statically against the parent commit, the plan and tmux's source. I did not run the Rust workspace suite or verify real webview rendering.

**NO-GO**

## What was done

| Finding | Done |
| --- | --- |
| 1, closing a tab ends a pane nobody was asked about | Fixed. The act names the panes, and each is ended by its place (`$session:@window.%pane`), which tmux refuses where the pane is elsewhere. `what_is_pressed_in_a_tmux_tab_runs_in_tmux`, `a_pane_that_came_to_a_tab_while_it_was_closed_keeps_the_tab` |
| 2, a held grid of 100 million cells | Fixed. At most 1000 by 500 cells are drawn. `text_stops_getting_smaller_and_a_pane_with_no_size_yet_is_left_alone` |
| 3, a pane moved out of the session | Fixed. Both ends are named in full, and so is New window's. `a_pane_moved_out_of_a_window_two_sessions_have_stays_in_this_one` |
| 4, a terminal that joins after a client of another session | **Not fixed, only stated.** tmux ignores a flagged client while any unflagged one is attached to the server, so the flag cannot stay on. The plan, ARCHITECTURE and the changelog claimed more and do not now |
| 5, one linked window takes the size of all | **Not fixed, only stated.** The flag is the client's. The other windows are drawn whole at the size they had, and the header says tmux set it |
| 6, a hook's answer shifts the others | Fixed. tmux marks an answer to the client's own command, and any other is dropped. `an_answer_goes_to_its_own_question_while_a_pane_is_zoomed_and_hooks_run` |
| 7, a hidden pane that is let go | Fixed. `a_pane_let_go_while_it_is_hidden_says_what_it_has_room_for_when_it_is_shown` |
| 8, the order after an unpin | Fixed, and after leaving a group. `a_tab_that_is_unpinned_or_leaves_a_group_stands_in_tmuxs_order_again` |
| 9, two zooms at once | Fixed. tmux decides and acts in one command, whose two answers are both expected. `a_zoom_asked_twice_at_once_is_a_zoom` |
| 10, the next attach takes the held grid | Fixed. `paneGrid` answers what the pane has room for; the test is that of 7 |
