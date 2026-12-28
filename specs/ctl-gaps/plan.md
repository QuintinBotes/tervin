# Three gaps in `tervin ctl` (#1043) and the profile save (#1042)

Based on `agent-teams-1027`. One commit for each part.

1. **Hidden flags count only as the first argument.** `--tervin-daemon` and `--tervin-hook` were looked for
   among all arguments. Every place that starts Tervin with one puts it first (`kept::spawn`, the hook
   settings), and `--tervin-hold` and `--pdf-page` are read that way already. A daemon, a holder or a hook
   of the build before this one passes the flag first too.
2. **A submitted line is read with the pane's own names** (`send-text --submit`, `run-command`, a team
   member's start, `try-command` with a pane).
   - zsh already reports its aliases and function names at a prompt, signed (#1008). It adds the names of
     its global and suffix aliases, and says the table again when Tervin empties the line, so a change made
     after the prompt is seen before the command is sent.
   - Tervin puts the pane's aliases into the line, not those it read at launch. Where what a name runs
     cannot be read (a function, an alias in a place Tervin does not expand, a shell that reports nothing:
     bash, fish, Nushell, PowerShell), the line is put to the person each time, as it was sent, with
     that sentence. No allow rule or earlier approval answers. A rule that denies the line as sent, or with the
     aliases Tervin does know put in, still denies.
   - The line is read again after the pane's line is emptied, and is not sent where it reads differently.
3. **`open-tab` holds a default profile that starts an agent**, through `heldIfAgent`, as `split-pane` does.
4. **A save of `agents.toml` compares what the file says with what Tervin last read** in
   `secret_address::put_in_force`, the one door every save goes through, and is refused where they differ.
   The watcher reads the file again. A window sends the profiles it was showing with its save, and one that
   had not heard of a change is refused too. Agents and endpoints are registered after their save, so a
   refused one is not left in the list. The comparison is of what Tervin reads: a comment was never kept.

Not changed: workflow steps and triggers sent from the window still read the aliases of launch.
