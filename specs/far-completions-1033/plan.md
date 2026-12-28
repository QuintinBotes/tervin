# Completions from a set-up shell (#1033)

Decided by the owner, 2026-12-28: yes, as part of the shown set-up line of #994. That shell only, while it is
open; no file is written there; what it answers is text that machine wrote, with limits on size and time.

## What is built

1. **The line binds one key** (`shell-integration/src/set_up.rs`), `ESC [ 7376 ~`, in the emacs and vi keymaps of
   zsh and of bash 5.1 or later, and then prints a mark that says so. A keymap of the person's own is not bound. The
   line was 1,444 characters and is 4,089, still one line of printable ASCII, shown whole before the press. A line
   editor reads it raw, and it stays under the 4,096 of a terminal that does not: a test holds that.
2. **⌘E in such a pane** sends that key (`far_shell_complete`), waits, and draws the existing completion menu.
   Choosing a row types the rest of the word (`far_shell_fill`), with no Return.
3. **`block-engine/src/far.rs`** says whether the key may be sent and reads the answer.

## How a question is answered

The shell knows its own line, so nothing is typed: the key runs a widget (zsh) or a `bind -x` command (bash).
Neither is a command, so there is no history entry, no `preexec`, no `PS0` and no card.

- The completions run in a **child process**. Whatever they set, load or define in the shell is gone with it; what they do
  outside it, such as a cache file, is theirs. zsh: compsys, with
  `compadd` stood in for so that matches are printed, on a descriptor of their own, and not listed; loaded in the child where the shell has not,
  with `compinit -D`, which writes no dump file. bash: what `complete` registered, called as bash calls it, one
  retry after 124, its `-C` command, `compgen` for the rest, and file names where there was nothing and it says so. The
  line is the one at the prompt before the widget: zsh would take its quotes away, and expand a `!!`.
- Their input is `/dev/null` and their messages are dropped. The answer is one OSC mark that the parent prints.
- The child has a process group of its own, for which zsh needs `monitor` while it is asked, and is ended with `kill -9` after three seconds, by itself, so also
  after a Control-C. The parent waits at most four. The group is named by the child's own pid, never as `0`: where
  it has no group of its own the `kill` finds none, and the person's shell is not in reach.
- A line that holds a backquote, `(` or `${`, before or after the cursor, or a second row, gets no completions run, because
  compsys expands a path as it completes it. Nor does a cursor inside a word, where the rest would be typed in its middle,
  or vi's command mode, where typed text is a command. The shell answers `-s` and runs nothing.

## What the host checks

The key is sent only when all hold: the shell answered the set-up line and said the key is bound; its last marks say
prompt drawn and no command started; its line editor turned bracketed paste on after the last Return; no alternate
screen; no password being read; no earlier question is unanswered since the last prompt; and nothing was written since that prompt but text, a paste, and
the keys that move or erase in a line. Control-O and zsh's Escape-a run a line too, and the mark that says so comes later.
Typed ahead of the prompt itself, such a key is not seen. It is written under
`AppState::pane_order`, as the line is.

An answer counts only with the offer's token, only where one was asked for, and only if nothing was written to the pane
since. Anything written, or a new prompt, drops it. At most 200 names and 9,000 bytes are read, a cut last
name is dropped and the menu says some are missing. Names with a control character or that do not go on from the word are
left out. What is typed has to be, to the letter, the rest of a name in that answer, checked again under the same order.

The window draws names as text with invisible characters named, and does not list one whose rest needs quoting: it says
how many. This Mac's aliases, Rules and help are not drawn for that line.

## A shell in the person's tmux

Refused, as before, by the host and by the window. It was built and taken out after the review: tmux can compare where the
cursor stands and not what the line says, so a client that attached, put another line of the same width there and
detached would have had the rest of the old word typed into its line. tmux also cannot take back a key it was handed late.

## Less than an ordinary pane

- ⌘E only. "On Tab" and "while typing" leave that shell's own Tab alone.
- No descriptions beside the names.
- bash's words are cut at blanks and not at `=` or `:`, so `--color=al` is offered nothing. As on this Mac.
- A set-up shell can lie, as with cards. The most it gains is plain text at its own prompt that the person chose.
- A widget of the person's own that reads keys at the prompt, as fzf's Control-R does, gets the key if ⌘E is pressed in it.
- The key pressed on a link that splits those seven bytes for longer than the shell's key timeout is read as separate keys,
  as any arrow key is.
- An alias of `head`, `sleep` or `base64` there, made before the line, is used by it. A `DEBUG` trap that prints does so on ⌘E too.

