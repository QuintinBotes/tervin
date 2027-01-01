# Plan: a line Tervin releases on a host (#931, spec 057 slice 4)

Owner's answers: Q5, no line until FR-010 is built and reviewed, then each asks every time. Q6, the `.tervin/` there
may deny and ask, never allow. Q7, nothing read there is stored.

## Built, in this order

1. **FR-010 in the rules engine.** An action whose machine is not `local`, an unnamed one included, is judged for that
   machine by every way into the engine, so no caller can forget it.
2. **T022.** The deny and ask rules of the folder that shell is in, read there through the closed list.
3. **One line in a kept shell**: a tool's `submit`, and a workflow, notebook cell or saved command of **one** step.
   Each asks every time.

## Protected surfaces

**Rules engine** (`policy.rs`), for a machine that is not `local`:

- No grant, no allow rule and no low-risk allow answers: a person does, for once. Only `Once` is offered and the
  request is `once_only`. A rule cannot name a machine today, so no allow rule is "written for that machine".
- Nothing asks this disk. The folder is not resolved, a project's rule here is unplaced (it can hold back, not
  allow), and a write outside the project is found by text alone.
- A context carries the rules read for this one action (`there`). They are met with the engine's own when it is asked
  and again when it is approved, are never put in the shared set, and an allow among them is dropped.
- Looser than today: nothing. Stricter: a Thread or a pane that reports another machine is asked every time, where a
  low-risk line went through and "for this task" was offered.

**IPC**: one new command, `remote_shell_line(pane, command)`. It types nothing by itself: it puts the line to the
person, waits, and types on approval inside the host process, so the window gains no write to a host's pane.
`pty_write` and the step commands go on refusing every `tmux` pane.

**`ctl`**: `submit` on a kept shell's pane asks, on the same path. `fill`, `send-key`, `read-screen` and the rest stay
refused. `list-panes` lists a kept shell with its machine, and claims nothing about its screen.

No schema step.

## A line, from the ask to the typing

1. **The pane is a kept shell of this window**, by the session it was opened under. A Task's pane and a followed
   `tmux` are refused.
2. **`tmux` there says**: one client, no synchronised or linked window, not in copy mode, `bash` or `zsh` in front, the
   folder and the shell's process id. Anything else, or no folder, refuses.
3. **A seventh script in the closed list** (`read.rs`) says whether that shell itself holds the terminal, so a script,
   `sudo -s` or `su` running in it is refused, and prints every `.tervin/policy.yaml` from that folder up to `/`. It
   needs the person's yes to the read sheet, which lists it. No yes, no answer, a cut answer or a file that cannot
   be read as rules: the line is refused. A deny there refuses. An ask there asks, as everything does.
4. **The approval** names the machine and the folder there and says: aliases and functions there were not read; an
   allow rule there is not used; Tervin cannot see a half-typed line, and will not see whether this ran.
5. **On approval** steps 1 to 3 are done again. Any difference refuses. The line is typed only if `tmux` still sees the
   same cursor and the same clients, tested by `tmux` in the same command.
6. **The answer** is "typed" or "not typed" or "not known". Never that it ran.

A rule read there is shown and recorded in Tervin's words ("Rule 2 of the `.tervin/policy.yaml` on `<alias>` refuses this
line"): the text of the file is neither stored nor handed to a tool.

## Left out

- **A sequence of more than one step.** The next step waits for the end of the last, and no end is seen there.
- **Triggers.** No output of a kept shell is matched, so none can fire; the refusal stays.
- **Writes there** (editing a file, stage, commit). Each needs a sheet, a write script outside the read list and an
  answer to a file changed meanwhile. The surface table already says "Use the shell there".
- **An agent there gated by Tervin**: slice 5, 045 T030.
- **A rule that allows for one machine**: rules have no field for one.

## Tests

Engine: units. The rest over the loopback `sshd` and a real `tmux`: an approved line runs once and in that folder; a
deny there refuses; an ask rule and an allow rule there both ask; no yes to the sheet refuses; a shell inside the
shell refuses; a folder, a rule or a typed character that changes while it waits refuses; nothing read there is in
the store.
