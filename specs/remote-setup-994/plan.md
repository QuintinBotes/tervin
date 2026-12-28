# Finished commands inside a container or an ssh shell (#994)

Decided by the owner, 2026-12-27: allowed when shown first. The person sees the full line and presses
once, each time; that shell only; no file on the other machine.

## What is built

1. **The line** (`shell-integration/src/set_up.rs`). One line, printable ASCII, for bash 5.1 or later and for
   zsh. It defines a few functions in the running shell and adds them to its prompt hooks. It holds a
   random token, and every mark the functions print ends in `;far=<token>`. It creates no file.
2. **Which shell, and is it waiting** (`block-engine/src/far.rs`). `BlockBuilder` keeps what it has seen of a
   shell inside `ssh`, `docker exec`, `kubectl exec` or a subshell: the token, whether a line editor
   is reading, and what was typed at it, from before that shell started.
3. **Two commands** (`tervin-app/src/far_shell.rs`). `far_shell_offer(pane)` makes a new token and answers
   with the whole line, or with why it is refused. `far_shell_set_up(pane, line)` takes the line back, refuses one that is not the
   line offered, asks again whether a prompt is waiting, writes that line and one Return, and waits ten
   seconds for a mark. From that last question to the write it holds the order every write to a pane takes.
4. **The window** (`ui/src/terminal/FarShellPanel.tsx`). A button in the pane's header, and a panel with the whole
   line, what it does and one button that sends it.

## Why a second place may send a Return

CLAUDE.md: a picker's safeguard is reading the line at your prompt, and where the thing cannot be read there
the consent moves earlier and covers everything that will be sent. This line cannot usefully be read at a prompt: it is over
1,100 characters that wrap over many rows of somebody else's shell. So it is shown whole, in the window, before
the press, and the press covers that text and one Return.

It is narrower than `steprunner.ts`: one line, whose text is Tervin's own and is not from a file, a repository or a remote; sent
only while the shell is seen waiting; and what is sent is compared, in the host, with what was offered. The window
never appends the Return, so nothing in `ui/src` gains a way to submit. Nothing is remembered: an offer is one
token, spent by the press, and a second shell on the same host is a second offer.

Tervin Rules are not asked. They judge a line somebody else wrote; this one is fixed, and the person has it in front of them.
In a pane on another machine they could not name the place either (#932).

## When a prompt is waiting

Nothing on this Mac can see the other machine's processes. What does cross is the line editor's own sequence: bash 5.1 and later and zsh
turn bracketed paste on (`CSI ? 2004 h`) when they begin to read a line and off when they have it. So a prompt is waiting when all hold:

- the pane's own shell signed the start of a command `nested::classify` names, or the pane was opened to run one;
- paste mode was turned on after the last Return written to the pane, and not off since. After the last Return, because an
  editor killed with SIGKILL leaves it on (#223);
- nothing was written to the pane after that Return: half-typed text;
- the pane is not on the alternate screen and is not reading a password;
- nothing was printed for 300 ms, so a prompt being drawn is not taken for one that waits;
- the prompt is marked as a shell's: a `$`, `#` or `%` at its end, or else a first symbol that is not ASCII (`❯`, `➜`) on a
  line that does not end in `:`, `?` or `>`. `python`, `node` and a startup question turn paste mode on as well. A `#` after `=`,
  `-` and the like is psql's. A `>` is a continuation;
- it is the first line editor since the shell was entered, or its prompt carries that same mark and Control-C was the last
  thing written. A person can set `PS2` to look like `PS1`, and Control-C leaves an unfinished line.

Anything else is refused with the reason. bash before 5.1, `sh`, dash, ash and fish are refused or never answer: the line does nothing in them.
A shell reached with `su` or `sudo -i` is not offered: the owner's answer names ssh and container shells.

## What comes back is the other machine's word

- A mark counts only with this offer's token, and only between the press and the next mark this pane's own shell signs. The token is not a
  secret from that machine. It keeps other output from being read as marks; it does not make the machine honest.
- So nothing a far mark says is about this Mac. A Block from one has a host with a space in it (`ssh build-server`,
  `container api`), which no host name can be; an empty directory; no project, no git, no Thread, no parsed paths, ports or tests; and a note that says who reported it.
- It is its own event, `BlockEvent::FarStarted` and `FarFinished`. The host stores the Block and draws it. It is not
  recorded in the ledger, claims no dispatch, starts no checkpoint, raises no notification, and `ctl` answers no question about it by id.
- `BlockBuilder::host`, `cwd`, `standing` and `reports_commands` do not read it, so Rules, steps, triggers that run, `ctl submit` and the clipboard see the
  pane as they did before the press.
- A trigger still matches the pane's output, as it does for any `ssh`. It is not told a far Block, so it can write no note on one.
- A program on that machine can still draw a false card there. Nothing on this side can tell. The card names the shell
  it came from and carries a note that Tervin cannot check it.
- `command_history` and `ctl`'s list of a pane's Blocks leave these out, so no suggestion, spelling or agent takes one for a command run here.
- In the window a far prompt is not read as a line: no suggestion, colour, completion or stored command. A far card makes no
  link of a path, offers no `sudo` form, and is not a row of the command palette.

## The local command that led there

Cards need one command open at a time. The first far prompt sets the `ssh` or `docker exec` Block aside, still running and
with a note that what was printed from then on is not in it. The next mark of this pane's own shell ends it, with its own status.

## History

The line begins with a space, and bash is told to delete it from its history once it has run (`history -d`), where
it is there. zsh gives a running command no way to take itself out, so it stays, in memory and in a history file if that shell saves
one, unless `HIST_IGNORE_SPACE` is set.
The offer says which.

## No protocol, schema or hook change

The daemon already sends an unsigned mark's place in the bytes, so the builder reads the token out of the bytes
themselves. A pane taken back from the daemon after a restart is not offered this until its own shell enters another shell.
