# A bash command kept out of history is recorded under its own name (#909)

**Fault.** The bash hook takes the text of a command from `history 1`. With `ignorespace`,
`ignoreboth` or `HISTIGNORE`, the line that runs may not be in the history, so the hook reads the
line before it: `false`, then ` true`, records `false` with exit status 0.

**Change.** `crates/shell-integration/assets/tervin.bash` only.

1. At each prompt, `__tervin_precmd` keeps the last entry, number included.
2. When a command starts and the last entry is still that one, the line was not added. That is
   either a repeat dropped by `ignoredups` or a hidden line. The entry is used only if it begins
   with `BASH_COMMAND`, the simple command bash is about to run, and ends there or goes on with
   `;`, `|` or `&`.
   Otherwise the command is recorded as `BASH_COMMAND`, which is what the hook already does when
   there is no history.

**What stays imperfect, on purpose.**

- A hidden pipeline or list is named by its first simple command.
- A hidden `true` straight after `true && false` is taken for a repeat of it.
- A repeat bash spells differently from the typed text (`if`, a subshell, an assignment before a
  command, odd spacing) is named by its first simple command.
- Under `set -T`, a DEBUG trap of the user's that prints inside every subshell puts its text in
  one reading of the history and not the other, and the old fault is back.
- A `PROMPT_COMMAND` entry that rewrites the history after the hook has read it.

**Cost.** One forked builtin per prompt, no program started.

**Test.** `a_bash_command_kept_out_of_history_is_not_recorded_as_the_one_before_it`, on every
installed bash over a real PTY.

**Not touched.** The marks, their signatures, the other shells, the DEBUG trap.
