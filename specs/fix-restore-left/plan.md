# Plan: what spec 055 left (#434, #435, #436, #437, #429)

Branch `fix-restore-left`, cut from `origin/v3-p4-models` at `d896e65d`. One issue per commit.

Only two changes touch a protected surface, both the IPC command surface, and no command is added:
`agents_overview` answers one field more (#434), and `scrollback_load` answers nothing for a row
past the retention window (#437). The SQLite schema, the hooks, the rules and the ledger are not
touched. Those two, and what the window does with them, are what Codex reviews.

Round 1 was a NO-GO on this plan's first draft (`review-round1.md`); what follows answers it.

## #434: a saved program that can start an agent waits for a press

**Today.** `planRestore` (`ui/src/lib/session.ts`) hands every saved program to `pty_spawn` on a
restore, unless the pane carries an `agentSession` (T040). A pane whose saved program is
`claude --resume <id> "<prompt>"`, where the agent never announced itself, starts a turn.

**Change.** (Revised after round 1; its findings are named.)

1. Host: `AgentsOverview` gains `agent_programs: Vec<String>`, the file names of the agent
   CLIs Tervin knows: `registry::agent_programs()` in `agent-runtime`, built from `GENERIC_AGENTS`,
   `known_acp_agents()` and the built-in adapters' default binaries, plus the binary of each agent
   profile the person saved. No second list: a test fails when a registered adapter's program is
   missing. An `agents.toml` that cannot be read adds nothing to it (after round 3, below).
2. Window: `restoreSession` asks for it when, and only when, a saved pane names a command, before
   any pane is made. `startsAgent({ program, args }, names)` matches a word whose file name is an
   agent's name, or a part of a word, once quotes are dropped, that is the name or the name
   followed by `-`. For `ssh` it reads only what can name a program on the host: each `-o` value
   and all that follows the destination, found by option arity (finding 1).
3. A held pane opens a plain shell, as T040's does, and keeps its command as `heldCommand`
   (`{ program, args }`) on the pane and in the snapshot, never as `program`. Its saved output is
   filed and read under the held program's name (finding 8).
4. After no supervisor handed the pane back, the command is offered by #334's toast: typed at the
   prompt on a press, each argument quoted, no Return. A Claude session's own resume comes first
   (finding 9). A T042 command that names no agent is kept and not offered.
5. If the host does not answer, or answers no list of names, every saved program is held.

**Covered, and not covered**: spec 055, "Not claimed".

## #435: Reconnect on a remote pane reaches the host or says it cannot

**Today.** T042 saves no program for a pane an agent was seen in, so the pane a supervisor hands
back has none, and Reconnect spawns a login shell on this machine.

**Change.** T042's pane saves its command as `heldCommand` rather than nothing. A restore still
never runs it (T040). Reconnect and New session, each a press, run it when the pane is remote, and
both strips show it first (finding 4). A remote pane with no command at all (a snapshot from before
this) offers neither: its strip says Tervin no longer has the command that reached the host,
`reconnectPane` refuses, and nothing is spawned. Reattach is offered as before.

**Not taken from round 1.** A terminal profile that runs `ssh` is not marked remote (finding 3), and
the strips say more of the old session than was observed (finding 4): both are in the tree today and
untouched here, and are reported to be filed.

## #436: a checkpoint's mark goes only when its save worked

Each output stamps its pane with a rising number. A checkpoint notes the stamp it serialised; the
mark goes only after `scrollback_save` answered for that pane, and only if the stamp is still that
one. A pane that is gone loses its mark.

## #437: "deleted" is said after the delete answered

1. A clear waits for every save and clear already asked for, and a save waits for a clear on its
   way, so a clear cannot land after a later save, nor a save already on its way after the clear
   that says it deleted everything. A save never waits for a save.
2. Switching off asks for the clear and says what it answered: deleted, or not deleted and why. If
   the setting is back on by the time the clear's turn comes, nothing is deleted and nothing said.
3. Host: `scrollback_load` answers nothing for a row older than the retention window, read by the
   same setting and the same comparison as the startup prune. `Store::load_scrollback_within(key,
   program, days)`; no schema change, no row deleted by a load. Zero days still means keep. A setting that cannot be read is an
   error, and nothing is restored (finding 7).

## #429: a saved command's toast stays until answered

`pushToast({ stays: true })` sets no clock. The toast has a Dismiss beside Type it; it goes
away when Dismiss is pressed, and the pane closing or its shell ending or being replaced does too.

## After round 3

Round 3 was a NO-GO at the cap. What it found this change to introduce is out, by removal where
there was something to remove; none of this has been reviewed again.

- A command held because the host could not be asked was saved as a program again for the next
  restore (P1 1). Out: it stays held. `agents.toml` that cannot be read no longer holds
  everything, which would then have been for good; the agents Tervin ships are still held.
- A save waited for the save before it (P2 1). Out: only a clear and a save wait for each other.
- Type it took its own toast away on a write nothing had confirmed (P2 2). Out: Dismiss does. A
  withdrawn toast's button does nothing while it fades.
- A command holding a quote or a backslash is written differently by different shells (P2 3). It
  is held and not offered.

Standing, each in the tree before this change, which narrows it: `env -S` with its own escapes (P1
2), a remote pane whose top-level `program` is local (P1 4), and a preference write that fails
(round 2, finding 4).
