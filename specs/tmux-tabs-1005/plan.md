# Reorder tmux tabs, move a pane, and right sizes with a second client (#1005)

## What tmux really does

Observed on tmux 3.8a, on a private socket, with a control client and a second client on a terminal.

- `swap-window` of two windows that are not the current one, and `move-window -r`, send a control client nothing. A subscription
  (`refresh-client -B`, tmux 3.2) to the list of window ids does, at most once a second.
- `move-window`, and moving the last pane out of a window, send `%window-close` although nothing ended. Tervin dropped the tab
  and its panes on that line.
- `move-window -d` of the session's current window makes another one current. Without `-d` it stays current.
- `if-shell` that runs something answers twice, and Tervin matches answers to commands by count. Zoom used it.
- A command a hook runs is answered to the client too, with flag 0 on its `%begin` where the client's own have 1.
- A size stated per window by a control client (`refresh-client -C @0:90x20`) caps that window for every client, under each of `latest`,
  `largest`, `smallest` and `manual`. A 150x50 terminal beside it got 90x20.
- `refresh-client -f ignore-size` (tmux 3.2) lifts that: the window takes the terminal's size. The flagged client counts again
  when every attached client is flagged, on the whole server. So with a terminal attached to another session only,
  a flagged Tervin is ignored and its windows keep whatever size they had.
- The flag alone resizes nothing; the next `refresh-client -C` does.

## The choice

1. **A terminal attached to the same windows decides their size.** One that is there first is never shrunk: the flag is on before
   Tervin states its first size, and while Tervin is alone, for the terminal that comes next. (After the review: where a client of another session is
   attached, the flag has to be off, so a terminal that then comes to these windows is shrunk until tmux has told Tervin of it. And the flag is the
   client's: a terminal that shows only a linked one of the session's windows takes the size of all of them.) It goes only where other clients are attached and none of them is a terminal
   that shows these windows. A client attached `ignore-size` or read-only is not given way to, since it asked for that.
2. **Tervin then draws tmux's grid.** Before, a pane was drawn at its own grid with a program writing for another. The pane
   goes on telling the grid it has room for, for when tmux lets go. A larger grid is drawn in smaller text. The pane's header says it.
   A divider does not move meanwhile, and says why.
3. **Another client in control mode is not given way to**, because one that states no size cannot be told from one
   that does, and giving way to it would leave nobody to size the window. tmux caps both at the smaller. The one that is smaller says "size shared".
   The same is said on tmux before 3.2, which has no flag.
4. **Order.** The tabs stand in tmux's order in the places they hold among other tabs. Pins and groups are Tervin's own, so the order
   is kept within each. A drag is asked of tmux and drawn when tmux has done it.
5. **Moving a pane** is `join-pane` or `break-pane`, which end nothing. The Tervin id of the pane does not change, so its terminal does not.

## Protected surface: IPC

`killWindow` also names the panes the person was asked about, and ends those and no other (after the review). `tmux_cc_run` takes three more acts, in the same closed enum: `moveWindow { window, beside, after }`, `movePane { withPane }`
and `breakPane`. Every window is looked up in the listing and every pane in this connection's routes before tmux is given it. No command is added.
`tmuxcc://event` `arranged` and the answer of `tmux_cc_attach` gain `held` and `shared` on a window.

## Not in this change

Moving a pane between two sessions or out of tmux, dropping a pane on another's edge in a tmux tab, arranging one with a preset, a divider moved while
the size is another client's, a button that takes the size back from the other client.
