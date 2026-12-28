# Pause an agent nobody uses, and Codex's resume (#1006)

## Protected surfaces touched

- One new IPC command, `pane_looked_at { paneId | null }`: which pane this window's keyboard is in, or
  none. It can only make a paused agent go on and keep one from being paused; it cannot pause.
- One new event, `pane://agent-paused { paneId, paused }`.
- One setting, `pauseAgentsAfter` in the appearance record: minutes, `0` (off) by default.
- Signals to processes: SIGSTOP and SIGCONT to a pane's shell and to the agent's process group.

## What was observed first (2026-12-28, macOS 27.3)

- SIGSTOP on the foreground group alone: zsh 5.9, bash 3.2 and fish 4.10.0 each take the prompt back and
  report a stopped job; after SIGCONT the program is a background job and what is typed goes to the shell.
- Shell stopped first, then the group; on the way back the group first, then the shell: none of the three
  prints anything or takes the terminal, and a key reaches the program. `waitpid(WUNTRACED)` reports a
  child that is stopped when it is asked, and by then it runs again.
- Four idle Claude Code 2.1.355/2.1.358 processes (read with `ps`, nothing sent): the shell's child leads its own
  group, its MCP servers are in that group and started within 4 s of it, and it and they use 0.15% of a
  core at most. A working one's commands are each in a group of their own.

## When an agent is paused

All of these, or nothing happens:

1. The setting is on, and for that long the pane has had no output, no input and no focus.
2. The agent itself said its turn ended (`OSC 777;notify;warp://cli-agent`, `stop`) and has said nothing
   since. A session that only started, or said a word Tervin does not know, is a state Tervin does not know.
3. The pane's program has not said `working` or `blocked` (OSC 7501), and no password is being read.
4. The terminal's foreground group is the one seen when the agent spoke: same leader, same start time.
   A program in it has the agent's name, which `ssh`, `tmux` and `docker` in front of a far agent do not.
5. Its leader was started by the pane's own shell, or is the pane's own program. A shell inside the shell
   is left alone: the outer one would see the inner one stop.
6. Every process under it is in that group and started within 30 s of the leader, and together they used
   under 1% of a core between two looks 15 s apart.

## How it goes on

Group first, then shell. On focus, on any write, when the window takes the pane, before a close, when the
daemon is lost, at quit, and when the setting is switched off. `PtySession::write` and `kill` do the same
wherever the terminal lives, so `tervin attach` and the daemon's own shutdown are covered.

A crash: before anything is stopped, `/bin/sh` is started holding a pipe from Tervin, in a group of its
own. When Tervin is gone the pipe ends, and it sends the two SIGCONTs.

## Codex

`codex resume <SESSION_ID>` takes an exact id (`codex resume --help`, 0.180.0). Which session a pane's
Codex has is not known: see the issue comment and the report. Not built.
