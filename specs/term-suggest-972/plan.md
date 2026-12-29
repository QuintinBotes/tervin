# Plan: suggestions and corrections at the prompt (#972, #973)

Two changes to the IPC command surface, which is why this is written down. The rest is the window's.

## `shell_complete` takes `while_typing` (#972)

- An inline suggestion asks the question ⌘E asks, at a 300ms pause and with no key pressed for it.
- `--help` parsing was turned on for a menu a key opens, so a request that says `while_typing` never
  runs a program for its `--help`, whatever the setting says. Nothing else about the command changes.
- The shell it starts then runs under `sandbox-exec` with every socket refused, because a completion
  function may connect by itself (`scp build:/` runs `ssh build`). It can still run local programs,
  and the switch says so. Without `sandbox-exec` the shell is not asked.
- The window decides whether to ask: a switch that is off by default, never where the pane is marked
  remote or is a tmux control-mode pane, never while a command runs (a nested shell is one), one
  question at a time, and an answer to a line that has changed is dropped.

## `command_correction(block_id) -> string | null` (#973)

No existing call answers it. `shell_complete` lists what extends a word, so it cannot fix a first
letter, knows no zsh alias (its shell starts with `-f`), and says nothing about git's output.

- Reads one Block. Answers only for one with no Thread, on host `local`, that exited 127, or 1 with
  `git` as its first word.
- Names: programs in `binaries::search_dirs_without_probe()`, the alias snapshot, seven builtins, and
  for git the list under "The most similar command", each held to a plain name within three edits.
- Runs nothing, writes nothing, sends nothing. One line or null; null too where nothing tells
  two close names apart.
- The window shows the whole line and fills it through `writeToPane`, only at an empty prompt.

## Not done

git's hint about a flag (`did you mean --amend`), about a branch, and in another language. A mistyped
word that is not the line's first (`cd x && gti status`). `sudo gti`, which exits 1.
