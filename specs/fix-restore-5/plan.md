# Plan: what a person sees after Tervin reopens or reloads

Branch `fix-restore-5`, cut from `origin/v3-p4-models` at `4fc768c4`. One issue per commit. The
base is `specs/fix-restore-left` (#434 to #437), whose decisions stand unless named here. #488 is
copy and ordering in the window only and is not reviewed.

No command is added, and the schema, hooks, rules and ledger are not touched.

## After round 3

Every surface reached its third round, and each was a NO-GO. Under the cap rule:

- **#489 is out** (`review-a-round3-489.md`): five of its P1s are its own. Running a held command
  later, on its own, needs everything the hold was taken for to be unchanged, and the snapshot does
  not say so. Built in e067e77b, reverted.
- **#484 keeps one part**: an agent whose own program is called `ssh` is held, and a blank name in
  the catalog is no answer. Out: reading `env -S` with a backslash (its own P2: the same words in
  another program's arguments were held and could not be offered), and holding everything where
  `agents.toml` cannot be read, which without #489 would be for good, as fix-restore-left decided.
- **#487 stays.** Its one finding, that the profile's environment reaches the plain shell, is what
  #487 asks for: "as a restored pane does", and a restored held pane keeps its environment.
- **#486 stays, without marking a refused first spawn ended** (two of its findings were that). Left:
  a refused first spawn has the badge and no Reconnect, as a saved connection's has today; and a
  held remote pane does not move the project, which is what a saved connection's does today.
- **#427 stays, without working `..` out** (one of its findings was that). What is left of it is a
  sentence a window that saw the launch says already, now said of a row it read back, which is what
  #427 asks for.

- **#503 is out** (`review-d-round3.md`): an exit remembered for an id in use again answered for the
  new one, and what a child printed before letting go of its terminal was no longer replayed.
- **#476 stays**: every standing finding was there before (`review-f-round3.md`).

What follows is the plan as it was built and reviewed, with what is named above taken out.

## Surface A: what a launch of Tervin starts on its own (#484, #489, #487)

Round 1 was a NO-GO on this plan's first draft (`review-a-round1.md`); its findings are named.

### #484: three ways past the hold

1. `startsAgent` (`ui/src/lib/session.ts`): an `env` with a split-string option and a backslash
   anywhere is held, whatever it spells. `env -S` has its own escapes, and reading them would be a
   second parser of them. Not every `env` with a backslash (finding 6).
2. Host: `agent_programs_for_restore` answers an empty list where `agents.toml` is there and cannot
   be read. The window already takes an empty list for no answer and holds every saved program.
   A file that is not there is still nothing, and the programs Tervin ships are answered.
   fix-restore-left took this out because held was then held for good; #489 ends that.
3. `agent_programs: [""]` is already no answer (`names.every((name) => name && …)`, tested). No
   change.

And an agent whose own program is called `ssh` is held (finding 4).

### #489: a hold because nobody could be asked is asked about again

Round 3 of fix-restore-left found why saving such a pane as a program again is wrong (its P1 1):
the pane then holds a local shell, a daemon can hand that shell back, and the pane would call it
SSH. So the command stays in `heldCommand`, never in `program`, and gains `unchecked: true`:

- Set by `planRestore` only where the verdict was "could not ask" and the pane was saved with a
  `program` and no `agentSession`; and by #487's hold for the same reason (finding 5).
- Read back only where it is `true` and the arguments are whole (finding 3), and dropped where an
  agent was seen in the pane, whose command no restore runs again (T040).
- At the next launch the pane asks its supervisor first, as every pane does. Handed back: nothing
  is run. Not handed back, and the host now answers that the command names no agent:
  `releaseHeld` moves the command to `program` and `args` before the saved output is read, and it
  runs as any saved program does, under a line naming what was launched (finding 1). Any other
  answer holds it again.

A `heldCommand` saved before this has no mark and stays held.

Round 2 (`review-a-round2.md`), each taken:

- An answer that it does start an agent takes the mark off for good.
- A saved program whose arguments were damaged on disk is read as held, and unmarked, so it never
  becomes a runnable command. (It ran bare before this.)
- The mark carries the directory the command was to run in, and it runs there: the shell that took
  its place may have moved.
- The host is asked again when the pane is first drawn and its supervisor has not handed it back,
  not only at the restore. Until then the pane's directory does not move the project.
- `env`'s options are read to where they end, so a word of the program's is not taken for one.
- A catalog name of blanks is no answer either.

Not taken, there before: a pane's live id is lost where the tab is not looked at between two
reloads.

A pane a supervisor hands back while its command is held may be that command or the shell that took
its place. The window does not know which, so the header of a pane holding a command names neither
(finding 2).

### #487: a default terminal profile that is an agent waits for a press

`App` opens `makePane()` when nothing was restored, and that takes the default terminal profile's
program. That one pane, which nobody pressed for, is asked about as a saved pane is
(`heldIfAgent`): if the profile names a program, `agentsOverview` is read first, and a program that
can start an agent, or any when the host cannot say, is held: a plain shell, the command in
`heldCommand`, and the toast of #334 offering it. ⌘T, splits, the palette, and a tab opened by `ctl`
or a link still open the profile: each is something somebody asked for.

## Surface B: a pane that runs `ssh` is remote however it was opened (#486)

Where the pane is made, not where its spawn answers (round 1): from the default profile
(`defaultPaneFields`), from a profile (`launchTerminalProfile`), and from a saved pane whose
`program` is `ssh` (`parseSnapshot`). `markPaneLocal` still takes the mark off a pane whose spawn
was anything else. With it the strips, Reconnect and New session of #435 apply as they are.

Round 1 also named: `ssh -G`, which connects nowhere, is marked remote. That is the rule #485
already has and what #486 asks for (a program named `ssh`), and one profile that only prints its
configuration is told apart by nothing but a list of options; not taken. The Problems row naming a
pane by its title is how a saved connection is named there already. Pre-existing and left:
Duplicate of a handed-back remote pane, and a snapshot from before this whose command is only in
`heldCommand`.

Round 2: a remote pane whose first spawn is refused is now marked ended, so Reconnect is drawn;
and a command about to be released does not move the project. The default profile's `ssh` that is
held while the host cannot be asked (#487) is a local shell that says so, as a restored one is, and
its New session opens another: what #487 asks for. A layout saved from a handed-back remote pane
loses its command, as Duplicate does; there before.

## Surface C: `thread_info` answers a Thread's placement (#427)

`ThreadRuntime` keeps the `ThreadPlacement` it was registered with, in place of the directory taken
from it, and `ThreadInfo` gains `placement`. Read only, from memory. `refreshThreadInfo` takes it
for a row that has none, so a row read back after a reload says where it works without being
opened. The path it names is one `thread://launched` and `thread_start` already give the window.

Round 1: two sentences drew a placement without asking whether the runtime reports working
elsewhere. Both now ask (`placementNote`'s shared arm, and Specs' header). Left, pre-existing: Agents
offers a terminal in a worktree that has been removed, where this window saw the launch.

Round 2: what a row took from the registry goes when the registry no longer holds the session
(that closes the removed worktree for these rows, and a claim outliving the report against it);
paths are compared with `..` worked out; the shared note no longer repeats its launch reason where
the runtime disagrees; and Specs names the shared directory, and says what a worktree leaves out
rather than what its agent can see.

## Surface D: an attach is wholly before or wholly after a pane's exit (#503)

A lock of its own, `exit_gate`, is held while `on_event(Exited)` records and announces, and while
`attach` subscribes, so an attach cannot land between the two. A session whose child has ended, with
the exit not yet announced, is answered as finished and subscribed, with no replay and no boundary:
the exit follows. One announced and not yet reaped is answered from the remembered exit. No message
is added or changed.

Round 1: sharing `spawn_gate` made an attach wait on an unrelated slow spawn. `exit_gate` is taken
after `spawn_gate` by the exit, and alone by an attach. The test holds the pump before the exit and
attaches meanwhile. Round 2: held over the registry, it let one pane's blocked close delay another
pane's exit. Neither side touches the registry under it now. Left, there before: the last bytes of a
child flushed after its attach; a reap that takes another pane's ended session; a close that waits on
a child which has let go of its terminal; an exit that reaches the window before its attach answers;
a child that has exited and whose end of file is not read yet.

## Surface F: an answer names the file it was drawn from (#476)

`spec_resolve_question` gains `reviewed`, the digest of the text the window drew the question from,
as `spec_approve` has (ruling R17), and is refused (`spec_changed`) where the file on disk has
another. A question's row is found by its words, so in a file edited since, an answer could land on
a bullet that has taken them. An edit elsewhere in the file refuses it too: the window says to
check the file again. One parameter on one command; nothing is stored.

Round 1: a file that cannot be read is refused with its own reason, and a question the file no
longer asks is refused whatever its row says. Left, there before: an answer already filed under the
same words is the copy's (#250's question of what a question's identity is); a draft still in the
box after the file is checked again is beside whichever bullet has the words; a draft whose question
was reworded goes; and the later of two answers to one question stands.

## Not protected: #356

A Thread the window hears an event or a state from, and has no row for, has the history read again
a second later (`lookFor` in `store.ts`), unless a start this window asked for is unanswered. The
host writes the row and the registry entry before the first event, so both are there. A row the
history installs takes what was heard of it meanwhile. No event, command or ordering in the host
changes, which is what `fix-threads-2` and `fix-thread-seq` tried; what a read-back row says
afterwards is what any read-back row says. Left, as both found: a launch whose row write failed.
