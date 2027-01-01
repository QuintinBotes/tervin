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
2. The agent itself said its turn ended (`OSC 777;notify;warp://cli-agent`, `stop`), has said nothing
   since, and nobody gave it a line since. A session that only started, or said a word Tervin does not know, is a state Tervin does not know.
3. The pane's program has not said `working` or `blocked` (OSC 7501), and no password is being read.
4. The terminal's foreground group is the one seen when the agent spoke: same leader, same start time.
   The leader has the agent's name, which `ssh`, `tmux` and `docker` in front of a far agent do not.
5. Its leader was started by the pane's own shell, or is the pane's own program. A shell inside the shell
   is left alone: the outer one would see the inner one stop.
6. Every process under it is in that group, and started within 30 s of the leader and before the agent was
   first asked anything, which Tervin must have seen; and together they used under 1% of a core between
   two looks 15 s apart.

## How it goes on

Group first, then shell. On focus, on any write, when the window takes the pane, before a close, when the
daemon is lost, at quit, and when the setting is switched off. For `tervin attach`, which writes to the
daemon and not through the window, a paused pane's terminal is asked once a second for unread bytes.

A crash: before anything is stopped, `/bin/sh` is started holding a pipe from Tervin, in a group of its
own. When Tervin is gone the pipe ends, and it sends the two SIGCONTs.

## Codex

`codex resume <SESSION_ID>` takes an exact id (`codex resume --help`, 0.180.0). Which session a pane's
Codex has is not known, so nothing is offered. What was seen, by name only:

- Codex keeps a session in `sessions/<y>/<m>/<d>/rollout-<time>-<uuid>.jsonl`, and the process that has it
  open holds `thread-writer-locks/<uuid>.lock`. Seen on the desktop app's server, which held two at once.
- `codex exec --ephemeral` holds neither. No Codex ran in a pane to look at, and starting one was ruled out.
- 0.180.0 can run on a shared background server (`--no-daemon`: "Run without the shared background server,
  even if it is already running"). Then the server holds the lock, not the program in the pane.
- It has not been seen to say its session id on the terminal, as Claude Code does.

What decides it: a person starts `codex` in a pane, sends one message, and runs `lsof -p <its pid>`. One
lock held by that process is one exact session. None means the shared server has it.

**Seen on 2026-12-30**, Codex 0.180.0 on macOS, started as `codex -s read-only -m gpt-6-luna` in a tmux pane, two
one-word turns. All of it is `lsof -p <pid>` of the process in the pane:

- Before any message it already holds `thread-writer-locks/<uuid>.lock`. After the first message it also holds that
  session's `sessions/…/rollout-<time>-<uuid>.jsonl`, with the same uuid.
- After `/new` it holds both locks, the old and the new, and after a message there both rollout files. Which of the
  two is on screen cannot be read from them.
- Killed with SIGKILL, then `codex resume <uuid>`: the conversation came back, under the same uuid and lock.
- A second `codex resume <uuid>` while the first runs says "This conversation is open in another app", and offers
  to retry or fork. It does not write to it.
- The shared background server was not running; how a pane looks while it runs is not seen.

**Seen on 2027-01-01**, the same version, with the shared server running, with and without `--no-daemon`: the program in the
pane holds **two** locks, from its start screen on, so the rule of one lock never offered anything. After a message exactly
one has its rollout file open, and that is the conversation (`thread_source: user`); the other never gets a file. So the open
rollout file is what is read now. After `/new` alone the old session is still the one known; after a message there, none.

**Built on it, 2026-12-30.** `codex_panes.rs` looks each 15 s, the interval idle agents are looked at, and tells the windows; a
window saves a change 1.2 s later. Not at the save itself: that would hold a save up for a daemon that does not answer, and
a later save could then be written before an earlier one. No IPC command, no schema and no shell hook changed: one event more,
from the host to the window. So no Codex review, by the task's own rule. Not known, and so not offered: Codex from npm (its
leader is `node`), under `tmux`, suspended, on the shared server, or in another home. No real Codex was run for this part.
