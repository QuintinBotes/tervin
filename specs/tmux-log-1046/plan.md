# A password typed in a tmux tab stays out of tmux's message log (#1046)

Typing reaches a tmux pane as `send-keys -H` on the control connection, and tmux keeps every command in its message
log. So a password typed at `sudo` could be read there afterwards with `tmux show-messages`.

## What is built

1. **When.** `list-panes` also gives each pane's terminal (`#{pane_tty}`). For a session on this Mac, each write opens that
   terminal, reads its settings and closes it again. Kept open, it would stop tmux from seeing the pane end. Only where it
   reads a line and shows none of it (`terminal_core::pty`'s rule), or cannot be read, does typing take the second way. All else is as before.
2. **The second way** (`tmux_cc/unlogged.rs`). `tmux load-buffer -b <random name> -`, `paste-buffer -r`, `delete-buffer`, run as a
   program of its own, with the bytes on its standard input. The log then holds the three commands and the name.
   `-S` is added where tmux has it: tmux 3.8 otherwise rewrites Control-C and Backspace as `^C` and `^?`.
3. **Order.** One thread per pane, only while something waits. It first asks the control connection a question; the
   answer comes after everything typed the old way has gone to the pane. Until it has nothing left, all that is typed in that
   pane goes through it, the Return and what follows included. Nothing waits on the caller's thread.
4. **Copy mode and synchronized panes.** The paste goes past copy mode, to the program: a tab here does not draw copy mode, so
   the prompt is what the person sees. It is pasted into each pane tmux would have copied the keys to, so nothing is exposed there.
5. **Failure.** Nothing is sent again and nothing takes the logged way instead. What waited behind it is dropped, the buffer is
   deleted, and the window says it cannot confirm that it arrived (`CcEvent::NotTyped`).

## What stays exposed, and is said

- Letters typed before the question appears.
- A tmux on a host: its terminal is not on this Mac, and the only other way in is a second `ssh` connection for each
  key, which may ask for a password itself. Said in the capability note, in the two places a host's tmux is opened, and in SECURITY.md.
- A prompt behind another terminal in the pane (`ssh`, a container, a second tmux), and one that draws a star for each letter:
  the pane's own terminal looks the same as under an editor.
- For the instant of the paste, a program on the tmux socket could list the buffers and read it, and a hook of the person's on
  `paste-buffer-changed` can.

## Other text that goes to tmux

Paste, IME, broadcast, saved prompts and dictation use the same write, so the same rule holds. `cards::type_if` types only the
set-up line of #994, at a prompt that is not a hidden one, and holds no secret of the person's.

## Protected surface

No IPC command is added or changed. One event is new. `pty_write` can refuse for a full queue, as it could (`pane_not_sent`).
