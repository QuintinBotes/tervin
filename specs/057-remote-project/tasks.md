# Tasks: A shell on a host that is still there

**Input**: [spec.md](spec.md), [plan.md](plan.md). Slice 1 only.

- [x] T001 `tmux_control.rs`: a connection of its own that forwards nothing (FR-014).
- [x] T002 `tmux_cc.rs`: limits on a host's listing, last heard, size, redraw after a replay, ending with the last pane.
- [x] T003 `remote.rs`: the script, host-key and listing parts shared with 045, with a size and time limit on an answer.
- [x] T004 `remote/shell.rs` and `tests/kept_shell.rs`: SC-001, SC-002, SC-003, SC-005, no tmux, missing folder,
  changed sheet, unknown and changed host key, a session that is gone, End, Forget.
- [x] T005 Six IPC commands and their callers.
- [x] T006 A tool, a trigger and a step each refused, with a sentence (FR-009, SC-004).
- [x] T007 Connections: the sheet, the list, Reconnect, End, Forget (US1, US2).
- [x] T008 The pane: alias in the header, the lost-connection strip, `localhost` opens nothing (FR-003, FR-004).
- [x] T009 Files, Git and Review say they show this Mac (US3).
- [x] T010 SECURITY.md, ARCHITECTURE.md, CHANGELOG.
- [x] T011 One review of the built diff, recorded beside this file, and its findings settled.

## Not done here

- [ ] T012 Try it on a host that is not this machine, as 045 T035 is open for a Task.
- [ ] T013 The oldest `tmux` it works with, and which distributions end `tmux` at logout.
