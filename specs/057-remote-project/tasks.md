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

- [x] T012 **Done 2026-12-31 on Ubuntu 24.04, a virtual machine on this Mac (`tests/real_host.rs`): open, cut, the same shell after 30 seconds, End.** Try it on a host that is not this machine, as 045 T035 is open for a Task.
- [ ] T013 **Partly measured 2026-12-31, in spec.md under "Tried on a second machine". Open: which version is the oldest that works, and a logout from an account that does not linger.** The oldest `tmux` it works with, and which distributions end `tmux` at logout.

## Slice 2: read files, Git and text (plan: [remote-read-931](../remote-read-931/plan.md))

- [x] T014 `git-service`: `parse_status` for a status read elsewhere, and two names it misread.
- [x] T015 `remote/read.rs`: the closed list, the sheet, the limits, and `tests/remote_read.rs` over the loopback `sshd`.
- [x] T016 Three IPC commands and their callers.
- [x] T017 The Files column and the repository column show the host after a press; a file or a diff opens over the window.
- [x] T018 SECURITY.md, ARCHITECTURE.md, CHANGELOG, `nothing_leaves_this_machine.rs`.
- [x] T019 One review of the built diff, and what it found in this change settled ([record](../remote-read-931/review-round1.md)).
  Three older findings, none of them on this path, are listed there and are not fixed.

Left out of slice 2, or not tried:

- [ ] T020 **Measured 2026-12-31 to a virtual machine on this Mac, which is a virtual network and not a real one: a status or a file took about 0.4 s (median of nine, 360 to 430 ms), of which `ssh` alone is 0.1 s. A real network is not tried.** Measure one read over a real network, which the spec asks for first.
- [x] T021 **Done 2026-12-31: all six scripts answered on Ubuntu 24.04 (dash, git 2.43, GNU find 4.9) and on Alpine 3.23 (BusyBox 1.37 `sh` and `find`, git 2.52), names with spaces, `$(` and a leading `-` included. No BSD host was tried.** A host whose `sh`, `git` or `find` is not macOS's own: no Linux, BSD or busybox host was tried. A busybox `find` without
  `-print0` cannot search names outside a repository, and text is searched only where there is a Git.
- [x] T022 `.tervin/` there, its deny and ask rules. Built in slice 4, with the first line they can judge.
- [ ] T023 Review's own surface, and panes that are not kept shells.

## Slice 3: the Tasks of that folder on the Board (plan: [remote-board-931](../remote-board-931/plan.md))

- [x] T024 `remote/board.rs`: the id that is no path, the list, filing, the steps, and the launch on 045's.
- [x] T025 Seven IPC commands and their callers, and `tests/support/host_board.rs` over the loopback `sshd`.
- [x] T026 The Board says which machine and folder it is about, and shows that folder's after a press.
- [x] T027 SECURITY.md, ARCHITECTURE.md, CHANGELOG, `nothing_leaves_this_machine.rs`.
- [x] T028 One review of the built diff, and what it found in this change settled ([record](../remote-board-931/review-round1.md)).

Left out of slice 3, or not tried:

- [ ] T029 Specs, Roles, checks, Fetch, Resume, Archive and editing a filed Task there.
- [ ] T030 One Board for one folder reached under two aliases or spelled two ways. Each has its own now.
- [x] T031 **Done 2026-12-31 on Ubuntu 24.04, the Pause setting included (`tests/real_host.rs`).** A launch on a host that is not this machine.

## Slice 4: a line Tervin types there (plan: [host-lines-931](../host-lines-931/plan.md))

- [x] T032 FR-010 in the rules engine: another machine, its folder as text, only a person and only once.
- [x] T033 The deny and ask rules there, read by a seventh script on the sheet (T022).
- [x] T034 `remote/line.rs`: a tool's submit and one step the person ran, found out twice, typed once.
- [x] T035 `tests/host_line.rs` over the loopback `sshd` and a real tmux (FR-009, FR-010).
- [x] T036 SECURITY.md, ARCHITECTURE.md, CHANGELOG, AGENT-GUIDE, `nothing_leaves_this_machine.rs`.
- [x] T037 One review of the built diff, and what it found in this change settled ([record](../host-lines-931/review-round1.md)).

Left out of slice 4, or not tried:

- [ ] T038 A sequence of steps: the next one waits on how the last ended, and nothing there says that.
- [ ] T039 A trigger: it runs with nobody at the window to answer, and every line there needs an answer.
- [ ] T040 Editing a file, staging and committing there: each is a script that writes, needs its own question and its own
  answer to a file that changed meanwhile, and the shell there does it now.
- [ ] T041 An allow rule the person wrote for one machine: rules have no field for a machine.
- [ ] T042 A host that is not this machine. One whose `ps` cannot tell the terminal's process, as busybox, gets no line.
