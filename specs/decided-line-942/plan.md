# Plan: a submit runs the decided line and no other (#942)

The shell hooks, the control socket and approvals are protected surfaces, so this is written before the build.

## The fault

The command is typed, so the line editor reads it through the person's bindings. With `jj` bound to leave insert mode
`echo jjabc` runs `echo bc`; with Return rebound it stays at the prompt while the answer says it was submitted. History
expansion (`!!`, `^a^b`) changes a decided line in the same way, after the editor.

## The change (zsh and bash)

Emptying the line and waiting for the signed answer stay as #936 built them. After that Tervin writes, in one write:
the emptying keys, a second key of its own, `<token> <bytes> <command>`, and an end. No Return.

- **The key's command reads the rest from the terminal itself**, so no binding sees it: `read -d` in both. (zsh's
  `.bracketed-paste` into a variable was tried first. It gives up when the bytes pause, and the half it had ran.)
- **The length is checked**, and one that does not fit runs nothing.
- **The hook accepts the line.** zsh: the command goes in `BUFFER`, then the person's own `accept-line`, then `.accept-line`
  in case theirs did not. bash 4 and later: `READLINE_LINE`, then a key bound to `accept-line`. bash 3.2 has no
  `READLINE_LINE`; there the command becomes readline's `comment-begin` and the key is bound to `insert-comment`, which
  puts it on the empty line and accepts it. bash binds that last key only once it has the whole command, and takes it away when
  the command starts, so pressed at any other time it does nothing.
- **What is accepted is looked at last.** zsh: a `zle-line-finish` of ours, there for this one line, runs the person's own
  and then compares. A line an `accept-line` or `zle-line-finish` of theirs changed is emptied and refused.
- **History expansion is off for that line** (`histchars` in zsh, which reads `banghist` too early; `set +H` in bash) and put
  back when the command starts, or at the next prompt.
- **The answer is a signed mark**, `7373;clear=ran.<token>` or `refused.<token>`. Without one within two seconds, and with no
  Block of that command, Tervin says that it cannot tell whether it ran. It does not say that nothing did.

An immediate submit and one approved later use the same two functions.

## Security

- **Forging.** The command crosses on the pane's input, which only Tervin and the person write. A program in the pane
  that can push bytes there (`TIOCSTI`) could type a command and a Return already. It does not know the token, so it cannot make
  Tervin take its line for the decided one. The answer is signed and counted as every mark is.
- **Replay.** The token is random and used once.
- **On screen and in history** only the command is written, once.
- Control characters, a tab included, are refused by `send-text` as before, so the end can not occur in a command.

## Conceded

- bash 3.2 drops blanks at the front of `comment-begin`. The command runs without them, and stays out of the history where
  `HISTCONTROL` says a leading blank does that.
- Aliases act as before: the rules read them expanded.
- fish, Nushell and PowerShell are as they were.

## What this moves

- The hook's word at each prompt is `zsh-takes` or `bash-takes`, so a pane whose shell runs #936's hook is refused, not sent a key it
  does not have.
- `marks.rs`: bash draws its prompt again after these answers too.
- The client waits fourteen seconds, two more than before, for the second answer.

## Changed after the review

`review-round1.md` has the findings. The keys, and longer sequences that begin with one, are looked at at every prompt and
before the answer; everything borrowed is given back when the command starts, so what the command sets stays; a readonly
`HISTIGNORE` or `histchars` is refused; a late refusal takes back the submit's claim on the next Block.

## Checked first, on a pty

bash 3.2.57 (macOS), 4.2, 4.4, 5.1 and 5.3 (containers), zsh 5.9: quotes, backslashes, `$`, backticks, `!`, non-ASCII, two blanks in
a row, and 500,000 characters.
