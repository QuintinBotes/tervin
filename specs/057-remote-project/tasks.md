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

## Slice 2: read files, Git and text (plan: [remote-read-931](../remote-read-931/plan.md))

- [x] T014 `git-service`: `parse_status` for a status read elsewhere, and two names it misread.
- [x] T015 `remote/read.rs`: the closed list, the sheet, the limits, and `tests/remote_read.rs` over the loopback `sshd`.
- [x] T016 Three IPC commands and their callers.
- [x] T017 The Files column and the repository column show the host after a press; a file or a diff opens over the window.
- [x] T018 SECURITY.md, ARCHITECTURE.md, CHANGELOG, `nothing_leaves_this_machine.rs`.
- [x] T019 One review of the built diff, and what it found in this change settled ([record](../remote-read-931/review-round1.md)).
  Three older findings, none of them on this path, are listed there and are not fixed.

Left out of slice 2, or not tried:

- [ ] T020 Measure one read over a real network, which the spec asks for first. No host other than loopback was tried.
- [ ] T021 A host whose `sh`, `git` or `find` is not macOS's own: no Linux, BSD or busybox host was tried. A busybox `find` without
  `-print0` cannot search names outside a repository, and text is searched only where there is a Git.
- [ ] T022 `.tervin/` there, its deny and ask rules: Tervin releases no line there yet, so they would judge nothing.
- [ ] T023 Review's own surface, and panes that are not kept shells.
