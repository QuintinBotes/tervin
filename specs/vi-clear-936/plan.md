# Plan: an immediate submit in vi mode, or with rebound keys (#936)

The shell hooks, the control socket and approvals are protected surfaces, so this is written before the build.

## The fault

A submit wrote the default Emacs keys that clear a line, then the line and Return. In vi mode, or with a key
rebound, they clear nothing, and what was at the prompt runs with the decided line or in place of it.

## The change

1. **A key of Tervin's own**, bound by the zsh and bash hooks in every keymap a prompt can be in.
   - zsh: `ESC [ 7373 ~` runs a widget that empties the whole buffer, goes back to the `main` keymap and
     prints a signed `7373;clear=done`. Not in a continuation or `vared`, where the widget does nothing.
   - bash: `^X^^` is `kill-whole-line`, and in vi command mode `vi-insertion-mode`; `^X^_` prints the same mark.
     Two keys because bash 3.2 gives a bound command no way to change the line; two bytes each because
     3.2 cannot run a bound command from a longer sequence. The first is sent three times: one press may be taken by a
     pending key (`^V`, `f`), one leaves command mode, one empties the line. The answer looks at the first key's binding again, since 3.2 cannot look at the line.
2. **Said at every prompt**: `7373;clear=zsh`, `clear=bash`, or `clear=no`. It is checked each time against the
   shell's own list, and in zsh made again if a plugin threw it away; bash says `no` then. `no` where the sequence is somebody else's, where there is
   no line editor, and in zsh where `main` is the vi command keymap. A binding of the user's is never replaced;
   bash 3.2 cannot list a `bind -x` one, so that is the exception.
3. **Asked before it is used.** Tervin writes the key, and waits up to two seconds for the signed answer. Only then
   does it write the key again, the line and Return, in one write. Not if the pane is at another prompt by then. No answer (a vi `/` search, vi replace mode, a
   rebinding since the prompt) means the command is not sent, and the caller is told why.
4. **Refused before the rules are asked** where the hook says `no`, or where a zsh or bash says nothing
   about it (an older hook in a pane the background service kept).
5. fish, Nushell and PowerShell are left as they were: their hooks say nothing and the old keys are sent.

## Alternatives

- Only refusing in vi mode: a plugin that switches keymap after the hook looked would still join the lines.
- Binding and not asking: the same, and a search left open would take the line.

## What this moves

- The redraw of a prompt after bash runs a bound command repeats the end-of-prompt mark, which is believed only while it is
  the newest. The answer mark does not count as newer (`marks.rs`).
- `CommandMeta` gains one optional field. It crosses the daemon as JSON, so no protocol version moves; an older daemon
  drops it, and the pane is refused under (4) once its shell is known.

## Cost

One subshell for each prompt in zsh and bash. In bash a submit draws the prompt once more.
