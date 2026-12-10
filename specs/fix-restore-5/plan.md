# Plan: what a person sees after Tervin reopens or reloads

Branch `fix-restore-5`, cut from `origin/v3-p4-models` at `4fc768c4`. One issue per commit. The
base is `specs/fix-restore-left` (#434 to #437), whose decisions stand unless named here. #488 is
copy and ordering in the window only and is not reviewed.

No command is added, and the schema, hooks, rules and ledger are not touched.

## Surface A: what a launch of Tervin starts on its own (#484, #489, #487)

### #484: three ways past the hold

1. `startsAgent` (`ui/src/lib/session.ts`): a command that names `env` and holds a backslash in
   any word is held, whatever it spells. `env -S` has its own escapes, and reading them would be
   a second parser of them.
2. Host: `agent_programs_for_restore` answers an empty list where `agents.toml` is there and cannot
   be read. The window already takes an empty list for no answer and holds every saved program.
   A file that is not there is still nothing, and the programs Tervin ships are answered.
   fix-restore-left took this out because held was then held for good; #489 ends that.
3. `agent_programs: [""]` is already no answer (`names.every((name) => name && …)`, tested). No
   change.

### #489: a hold because nobody could be asked is asked about again

Round 3 of fix-restore-left found why saving such a pane as a program again is wrong (its P1 1):
the pane then holds a local shell, a daemon can hand that shell back, and the pane would call it
SSH. So the command stays in `heldCommand`, never in `program`, and gains `unchecked: true`:

- Set by `planRestore` only where the verdict was "could not ask" and the pane was saved with a
  `program` and no `agentSession`.
- Saved with the pane, except where an agent was seen in it (`threadId`), whose command no restore
  runs again (T040).
- At the next launch the pane asks its supervisor first, as every pane does. Handed back: it is the
  local shell, and nothing is run. Not handed back, and the host now answers that the command names
  no agent: `runHeld` moves the command to `program` and `args`, and it runs as any saved program
  does. Any other answer holds it again.

A `heldCommand` saved before this has no mark and stays held.

### #487: a default terminal profile that is an agent waits for a press

`App` opens `makePane()` when nothing was restored, and that takes the default terminal profile's
program. That one pane, which nobody pressed for, is asked about as a saved pane is: if the profile
names a program, `agentsOverview` is read first, and a program that can start an agent, or any when
the host cannot say, is held: a plain shell, the command in `heldCommand`, and the toast of #334
offering it. ⌘T, splits, the palette, and a tab opened by `ctl` or a link still open the profile:
each is something somebody asked for.

## Surface B: a pane that runs `ssh` is remote however it was opened (#486)

Where the spawn answers, `TerminalPane` already says "anything but `ssh` is running on this machine"
(`markPaneLocal`). It says the other half too: a pane whose launched program is `ssh` is marked
remote there. One place, so it covers a profile, the default profile, the palette, a layout and a
restored pane alike. With it the strips, Reconnect and New session of #435 apply as they are.

## Surface C: `thread_info` answers a Thread's placement (#427)

`ThreadRuntime` keeps the `ThreadPlacement` it was registered with, and `ThreadInfo` gains
`placement`. Read only, from memory. `refreshThreadInfo` takes it for a row that has none, so a
row read back after a reload says where it works without being opened. The path it names is one
`thread://launched` and `thread_start` already give the window.
