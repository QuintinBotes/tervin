# Implementation Plan: A shell on a host that is still there

**Branch**: `remote-shell-931` | **Date**: 2026-12-26 | **Spec**: [spec.md](spec.md)

This plans slice 1 only. Every other slice is out.

## What is reused

A kept shell is a Task on a host (spec 045) without the Task: the same `ssh <alias> 'sh' '-s'` with its `READY`
handshake, the same host-key check and the same control-mode attach, replay and listing. `remote.rs` gives those
parts names (`talk`, `still_that_host`, `listed`, `resolve`) and both callers use them.

## What is new

| Where | What |
|---|---|
| `session-manager/src/tmux_control.rs` | `Attach::own` and `OWN_CONNECTION`: a connection that is not shared and forwards nothing (FR-014, Q4) |
| `tervin-app/src/tmux_cc.rs` | At most 100 windows and panes from a host; last heard; size and redraw for a session of one pane; the connection ends with its last pane |
| `tervin-app/src/remote.rs` | A limit of 1 MiB and, for a kept shell, 60 s on what a script answers |
| `tervin-app/src/remote/shell.rs` | The sheet, Open, Reconnect, End, Forget, and the row kept per shell |
| `tervin-app/src/commands.rs` | Six commands; one refusal for a trigger or step aimed at a tmux pane |
| `ui/src/components/KeptShells.tsx` | The sheet and the list, in Connections |
| `ui/src/components/HostNote.tsx` | "These are files on this Mac", on Files, Git and Review |
| `ui/src/components/TerminalPane.tsx` | The alias in the header, the lost-connection strip, `localhost` links refused |

## Decisions

- **The window hands the sheet back and the host composes it again.** Any difference, a changed host key
  included, is refused and nothing is sent.
- **The row is written before the script is sent** and removed only where the host said it made nothing. Where Tervin
  did not hear, it stays, as "could not confirm that it was made".
- **A `kv` row, not a table**: `remote.shell:<session>`, as 045's per-host setting is. No schema step.
- **Two connections at Open**, the script and then the attach, both on the sheet. One would need the attach to go
  through the script, and the host would then choose what Tervin reads as the protocol.
- **The limits hold for a Task on a host too**: 100 windows or panes, and 1 MiB of answer to a script. A Task's
  session has one window and its script answers in a few lines, so only a host out of order meets them, and the
  refusal says why.
- **One press at a time per shell.** Open, Reconnect, End and Forget each hold the shell's name until they have
  their answer, so End cannot remove the row of a shell still being made.
- **Forget** is not in the spec. A host that is gone for good cannot answer End, and its row would stay for ever.
- **A typed `exit`** reads as a lost connection until Reconnect asks: tmux ends the stream and gives no reason.
  Keeping the ended pane would mean setting an option on the host that the sheet's one sentence does not name.

## Tests

One review of the built diff is in [review-round1.md](review-round1.md), with what was done about each finding.

Against the repository's own `sshd` on loopback and a real `tmux`, with a home, shell and tmux server of the
test's own. No outside host, and nothing reads the person's `~/.ssh`.
