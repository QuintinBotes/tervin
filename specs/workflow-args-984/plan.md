# Argument choices, sets of variables and saved prompts (#984)

Protected surfaces touched: the IPC command surface. No SQLite step, no change to the rules engine,
the ledger or the shell hooks. Confirmed missing first: `WorkflowParameter` holds a name, a default
and a description; nothing named a set of variables; no saved prompt exists (PromptHistory searches
what was sent).

## 1. A fixed list

`arguments:` entries in `.tervin/workflows/*.yaml` may carry `choices: [a, b]`. Parsed by
`block_engine::workflow`, which still writes and runs nothing. A choice is one visible line: a
control, separator or direction character, an empty one, or too many is a parse error naming the
argument. The field stays a text field, so a list offers and does not confine. A file without the
keys parses as before; one that already had a key of either name, which was ignored, is now held to it.

## 2. The lines of a command

`choices_command: git branch --list | cut -c3-`. One line, no holes, not beside `choices`.

- It is in the command lines the `.tervin/` listing shows and counts, so consent covers it. An
  extension's workflow with one is refused at install: its sheet does not list it.
- `argument_choices_offer` reads the file again, asks for the project's consent, and answers with
  the whole command, the folder and what Tervin Rules says. It runs nothing.
- `argument_choices_run` takes the command and folder that were shown. It does all of that again and
  refuses unless both are equal. **Only an allow runs.** An ask is refused with its reason: this is not
  the approval sheet, and answering one here would be a second place to approve. The rules read the
  line without aliases, because `/bin/sh` runs it without them.
- An audit row is written before it starts; if it cannot be written nothing starts.
- `/bin/sh -c` in the project root, no input, absolute PATH entries only, 10 seconds, 64 KiB,
  its own session so what it started ends with it at the limit.
- What it prints is untrusted: a line with a control, separator or direction character is left out
  and counted, never repaired; at most 500 lines, and the cut is said.
- Values stay unquoted, as every argument is today. A picked line that starts with `-` or holds a
  character the shell acts on is named beside the field, and the review screen shows the whole line.

## 3. Sets of variables

`variables.toml` in the config folder, owner-only: id, name, plain variables, and the *names* of
secrets. A secret's value goes to the Keychain (service `Tervin variable set`, an account of its own
for each value typed, so a set is whole at every step of a save) and is read in one place, `pty_spawn`, which is given a set's id. The window sends
a value once when it is typed; no answer, error or log line is made from one, and the type that holds
it cannot be printed or serialised.

- The pane, the saved session and a saved layout hold the set's id. A committed layout's is dropped.
- A set or a secret that cannot be read starts nothing and says which.
- Names: `[A-Za-z_][A-Za-z0-9_]*`, and not `TERVIN_*`. Ids are made here and never reused, so a new
  set cannot pick up an old one's values.
- `LaunchConfig.env` is not touched: sets are for terminal tabs, not for Threads.
- Keychain access is a trait; tests use one in memory. **The real Keychain is not tested.** A build
  that is not signed is another program to macOS after each rebuild, so macOS may ask once more.

What it does not protect: every program in the tab can read every value; so can another program of
the person's through `ps`; a command that prints one puts it in the pane's output and Block.

## 4. Saved prompts

`prompts.toml` in the config folder, owner-only: name, text, description and the same `arguments`.
Filling one puts the text in the Agents composer through `setHandoff`, which never sends. A
`choices_command` in it takes the same press as a workflow's.

## Found while building

Tervin Rules asks about `git branch --format=...` and `git for-each-ref --format=...`, so neither fills a
list unless a rule of the person's allows it. `git branch --list | cut -c3-` is allowed. The rules were
left as they are.
