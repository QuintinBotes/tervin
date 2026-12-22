# Plan: a split into a directory that has gone (spec 051 T008)

**Protected surface**: the IPC command surface. `pty_spawn`'s request gains the optional
`fallback_cwd` and its answer gains `fell_back`. No new command, no schema, no hook, no change to
the PTY or the daemon (spec 051 FR-013).

**Today**: `portable_pty` drops a `cwd` that is not a directory and starts the child in `$HOME`,
and nothing says so (T007). The pane's header and its first Block name the directory that has gone.

**Change** (as it stands after the review; the first version moved every shell, and the review
found four callers that made worse):

- A pane that takes its directory from the pane it was opened beside carries the project root as
  its fallback, and the window sends it. Nothing else does: a Task's tab, a committed or saved
  layout, a restored pane and a profile's own directory were asked for by name, and starting them
  in the project's checkout is not what was asked.
- `spawn_directory` takes the fallback only for a shell, only when `cwd` is absolute and not a
  directory, and only when the fallback is absolute and can be entered. In every other case the
  request is passed on exactly as before.
- The window says which directory has gone and where the shell started, and corrects `Pane.cwd`.
  A directory the shell reported while the spawn was unanswered wins. Those reports used to be
  dropped, because the pane did not know its host id yet.

**Left alone**: a pane that runs a program, and the race. The directory can go, or become a link,
between this check and the spawn; closing that is the host-held handle of spec 051's follow-up.

## The review

One read-only Codex review (`gpt-6.3-astra`, high) of the first version: **NO-GO**, in
[review-round1.md](review-round1.md). What was done about each finding:

| Finding | Done |
| --- | --- |
| P2 host and daemon resolve a relative path differently | Fixed: only absolute paths are looked at. The older half, a relative profile directory resolved by the daemon, is unchanged. |
| P2 a Task terminal opens in the person's checkout | Fixed: a Task's tab sends no fallback. |
| P2 a committed layout falls into another project | Fixed: a layout sends no fallback. |
| P2 an early OSC 7 report is dropped, then overwritten | Fixed, the older drop included; the test goes through the listener. |
| P2 a pane closed during its spawn leaves a shell | The stale notice is fixed. The unowned shell is older and is left, reported. |
| P2 a profile's own `HOME` is not the fallback home | Fixed: there is no home step. |
| P2 a fallback nobody may enter fails the spawn | Fixed: `is_dir` on its `.`. The `PaneState` left behind by any failed spawn is older and is left, reported. |
| P3 the quick terminal shows no notice | Gone: its first pane has no fallback. |
| P3 an empty `cwd` | Gone: it is not absolute. |
| P3 the notice draws the path as plain text | Left: every other notice naming a path does the same. |
| P3 documents disagree | Gone: SECURITY.md, ARCHITECTURE.md and the layout review describe layouts, which are unchanged. spec.md and tasks.md updated. |
| P3 tests hold less than their names | Fixed for the three new ones. |
