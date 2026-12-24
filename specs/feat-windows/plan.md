# feat-windows: more than one workspace window (#330)

Protected surfaces touched: the IPC command surface in `tervin-app` (a new command, new
`window` arguments on existing ones, one refusal widened) and the capability file.

## What changes

- `window_new` (new command): builds `main-N` from `main`'s configuration. Refused from any
  window that is not a workspace window (the quick terminal).
- `capabilities/default.json` binds `main` and `main-*`: every workspace window has the same
  grants, no more.
- `pane_places`, `scrollback_retain`, `workspace_save`, `rules_resolve` take the calling
  `tauri::Window` (no change in what the page sends):
  - `pane_places` is kept per window, so one window's list does not replace another's.
  - `scrollback_retain` keeps the union of every window's last list.
  - `workspace_save` drops a closed window's own session save.
  - `rules_resolve` tells the other workspace windows of an approve/deny, as the banner does.
- `from_the_main_window` admits every workspace window (each has the same Settings).
- Events a window acts on are sent with `emit_to` to one window: pane notification and
  triggers to the pane's owner; link, ctl open-tab, scripted workflow, menu bar action to
  the focused workspace window; banner click raises the owner. `api.on` listens with the
  window's label as target so `emit_to` isolates.
- Closing a later window (close request only, never a quit) ends its panes, deletes its
  session row and drops its retained output. At launch every later window with a saved
  session is opened again.
