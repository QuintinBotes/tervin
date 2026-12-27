# tmux control mode follows, and Tervin's gestures run in tmux (#967)

## What is missing today

Read in the code on 2026-12-27: `tmux_cc.rs` announces `%window-add` and drops `%layout-change`; no command in Tervin
runs `new-window`, `split-window` or `kill-pane`; an opened pane is painted with its screen and no history; only a
Task's run or a kept shell is attached on a host. A session can be started today only inside one ordinary pane.

## Which attaches

Only a session the person attached from Connections: on this Mac, on a host in their ssh config, or one just started.
A Task's run and a kept shell (specs 045 and 057) keep what they have: there, closing a tab leaves the program running,
and that is what those specs promise. `Attach::follow` says which kind it is. A session on a host with a name Tervin gives those
is listed there and refused here.

## tmux is the authority on the arrangement

- `%window-add`, `%window-close`, `%layout-change` and `%session-changed` each ask tmux again (`list-windows`, `list-panes`),
  one question at a time however many lines arrive. What differs is sent to the window whole (`CcEvent::Arranged`), so an event
  that is late or read twice does no harm.
- `session-manager/src/tmux_layout.rs` reads tmux's layout string into a tree, and writes one. Depth is bounded, as the
  string is a host's.
- The window tells tmux the grid each pane is drawn at, through the resize it already sends. When every pane of a tmux window has one,
  Tervin states the window's size and the exact layout. A divider dragged here is therefore a resize there. The layout Tervin sent is not
  sent back to the window, which is what keeps the two from answering each other for ever.
- Where another client holds the window at another size, only the size is stated.

## Protected surface: IPC

1. `tmux_cc_attach` gains `host` (an alias) and `create_in` (a directory: start a session here, on this Mac only).
2. New `tmux_cc_run(pane_id, act)`: `newWindow`, `splitRight`, `splitDown`, `killPane`, `killWindow`, `zoom`, `unzoom`, `swap`.
   `act` is a closed enum, and every pane and window in it is looked up in what that connection holds before tmux is given it.
   `killWindow` names the window the question was about, since a pane can move to another. Refused for a pane of a Task's
   run or a kept shell.
3. New `tmux_host_sessions(alias)`: one `ssh`, one `tmux list-sessions`, on a press.
4. `tmuxcc://event` gains `arranged`.

The two that reach a host use `host_argv` as it stands: a plain alias, a known host key, and `OWN_CONNECTION`, so nothing is forwarded.

## What ends a process

Only `killPane` and `killWindow`, and the window sends them only from the close question's own answer, whose sentence says that
tmux ends them. A pane that goes for any other reason (Tervin quits, its component unmounts) goes through `pty_close`, which
kills nothing, and is not drawn again on that connection.

## History

An opened pane asks for the last 9,900 lines above its screen (a pane here keeps 10,000 by default), then its screen, its cursor and its mouse and
cursor-key modes. Past that bound a line says so.

## Not in this change

Floating panes (tmux 3.7 and later), moving a pane between tmux windows, arranging a tmux tab with a preset, and Blocks in these panes.
