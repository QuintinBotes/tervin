# Terminals keep running after you quit or update (#992)

Owner, 2026-12-27: Tervin starts its own supervisor, by default, with a switch in Settings. No login
item. This replaces "Tervin never starts one".

## What is there already

The supervisor, its protocol (version 8), reattach on restore, `tervin daemon start|status|stop`, the
lost-connection event, and the question before quitting (#976). None of those is rebuilt.

## What is added

1. **Starting it.** `tervin-app/src/kept.rs` takes over the spawn from `daemon.rs`, so the command and
   the window start the same process the same way: `setsid`, the same binary, the same log. At launch
   the window uses a supervisor that answers, and otherwise starts one if "Keep terminals running" is
   on and "Reopen last session" is on (without the second, nothing would show the terminals again).
   If it cannot be started, panes open in the window and one notice says so. A supervisor that ended
   while Tervin is open is started again by the next new pane, with the same fallback.
2. **Its environment.** It is started with only what it needs itself (home, account, temp folder). Every pane is still sent the window's own environment, so a shell is what it was, and a
   secret in the environment Tervin was started from does not stay in a process for days.
3. **An update.** The version the two must share is `PROTOCOL_VERSION`. On a mismatch the window asks
   the old supervisor which terminals it holds, over the four messages every version has had (hello,
   list, panes, close: `daemon/inquiry.rs`), names them, and asks. "Keep them running" is the first
   button; then new terminals open in the window. With no live terminal in it, it is replaced unasked.
   One whose list cannot be read is never replaced.
4. **Quitting.** The question of #976 also lists the terminals that go on, from the supervisor's own
   list, and gets a third button, "Quit and End Terminals". It ends the terminals it named in `RunEvent::Exit`,
   after the session is saved.
5. **The list.** Settings, Shell: what is still running, by program and folder, with Stop. Two new
   commands, `kept_terminals` and `kept_terminal_end`. The names come from the kernel by the child's pid,
   checked against its start time. No argument and no variable is read.
6. **`tervin attach [id]`.** Lists, or shows one in this terminal. Leaving it (Ctrl-Backslash, d) sends
   nothing to the shell. The terminal's settings are put back on every way out that a process can see.

## What does not change

The wire format and `PROTOCOL_VERSION`. The socket: 0600 in a 0700 folder. A lost connection is still
`pane://supervisor-lost`. A pane says it is live only when a supervisor handed it back.
The quick terminal's one pane stays in the window: no saved session names it, so nothing would pick
it up again.

## IPC surface

`kept_terminals() -> [{pane_id, program, cwd, tab, showable}]`, read only.
`kept_terminal_end(pane_id)`: ends one terminal of the supervisor and answers only once it is gone.

## Rules

`tervin attach` types into a terminal, so a command line that names it is read as `tervin ctl` is: it
is never rated Low beside git.

## Tests

Real supervisor processes on private homes and sockets, real shells on real PTYs, ended by pid.
