# Plan: four more places a line is decided for (#922)

**Surface**: what a partner run, a submitted line and a check put to Tervin Rules, and a new refusal
in `tervin ctl send-text --submit` and `run-command` (protected). One Codex review, of the built diff.

## 1. A partner run

`partner::prepare` and `start` ask Rules through the host's `preview` and `permit`, which stood in
the open project whatever the sheet's checkout. Both are now handed the checkout.
`work::partner_ground` stands a review of a Task's checkout at the project's directory in it, with
the worktree and the repository named, as its checks stand (`gates::working_directory`, shared).

The wrapper itself starts at the checkout's top. For a project below its repository the rules are
asked one level down, on purpose: every rule that speaks at the top speaks there too, and the
project's own, which a review met before, would not speak at the top.

## 2. A line from outside

`BlockBuilder::standing` (#920) already says when a pane's place is known. `PaneRow` carries the
answer, unlisted, and:

- `send-text --submit` waits up to five seconds for a prompt that is being drawn, inside the ten its
  client waits, then refuses. A running command is refused at once. Before the rules, so nobody is
  asked about a line that cannot be placed.
- Both are asked again under the dispatch order, immediately before the write, there and for a line
  the person approved later. The place was compared before the order was taken.
- The refusal is `ok: false` and ends "Nothing was sent", with a `denied` row saying why. An
  approved line answers `sent: false` with the same reason.

`try-command` still answers for a busy pane: it sends nothing, and an agent asks it about its own
pane, which is always busy. Typing without `--submit` is unchanged.

**What changes.** An agent cannot submit to the pane it runs in, nor anyone to a shell without
Tervin's integration. The refusal and the guide name what to do: `open-tab` for a shell of its own,
or `send-text` and then `send-key enter`, which the person answers, for a program reading input.

## 3. After a restart

`ground_at` looked only in the registry Review fills. Where a directory inside Tervin's own
`worktrees` directory is in no registered worktree, it now reads the row Tervin recorded for it:
the Thread's, or the Task's once the agent's history is deleted. It registers nothing, so no
checkout becomes readable by it. A launch does nothing more than before; a line placed in such a
checkout costs one indexed read, until Review restores the registry.

## 4. A Task's check with no repository

`gates::working_directory` answers the directory and the repository together, or why not, and the
check uses that one answer both to run and to ask Rules. No repository found: "Not run", unverified.

**What is left.** The limits of #920: a Return in the instant before the shell reports the command
it started, one line of Tervin's own included; a bash `PROMPT_COMMAND` or prompt function that moves
the shell after the report; PowerShell, which reports a command only once it has ended.

**Not changed.** The schema, the hooks, the fields of any answer, what a person approves.
