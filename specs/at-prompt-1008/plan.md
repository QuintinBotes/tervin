# Plan: explain the options, offer the alias, keep Describe out of full-screen programs (#1008)

Two protected surfaces change: the zsh hook and the answer of one IPC command.

## `shell_complete` answers `options` as well

- No new command and no new run. Where the rules of `help_parse.rs` already let completion run
  `<program> --help` (the switch is on, a key was pressed, a plain name on the search path, the shell
  offered nothing), the same text is read for the options on the line too.
- The window asks about the line as far as its last option, because the rule is about the word being
  completed. So `tool -x file` can now run `tool --help` where the menu alone would not have.
- A program whose options the shell completes, `tar` and `git` among them, is still never run, so its
  options have no line. That is the rule the switch states, and it is kept.
- An option has a line only where the help leaves one reading: not after a subcommand or any other
  word that is not a known option's value, not in a word of joined letters unless each is known, not
  where two entries differ, and not where the program's name is an alias, a function or a builtin.

## The zsh hook says its aliases and takes a third key

- `7373;aliases=<base64>`, signed, before the prompt mark: names and values with NUL between, only
  when they differ from what was last said, empty past 45,000 bytes, with `no_aliases`, or where the
  key is not in place. The names Tervin reads at launch are another shell's and can be out of date.
- `PtyChunk::signed_marks` carries that mark too, whole, so the window believes it as it does OSC 133.
- `ESC[7375~` runs `__tervin_expand`: the widget puts the first word's alias in its place, if the
  aliases are still what was said, and accepts nothing. Tervin sends no text and no erase, because
  what an erase takes is the line editor's (`writeToPane`).
- Bound and checked with the two keys there are: a binding of the person's on it makes all three `no`.

## Not done

bash (3.2 lets no bound command write the line), fish (its aliases are functions), Nushell and
PowerShell offer no alias. A subcommand's own help is not read: `--help` is the only word ever passed.
