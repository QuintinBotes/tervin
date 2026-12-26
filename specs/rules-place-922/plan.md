# Plan: four more places a line is decided for (#922)

**Surface**: what a partner run, a submitted line and a check put to Tervin Rules, and a new refusal
in `tervin ctl send-text --submit` and `run-command` (protected). One Codex review, of the built diff.

## 1. A partner run

`partner::prepare` and `start` ask Rules through the host's `preview` and `permit`, which stood in
the open project whatever the sheet's checkout. Both are now handed the checkout, and
`work::partner_rules` stands a review of a Task at its top, where the wrapper starts, with the
worktree and the repository named. A project below its repository is named in `Ground::held_to`:
its denies and asks, which a review met before, are met still, and its allows do not speak.

## 2. A line from outside

`BlockBuilder::standing` (#920) already says when a pane's place is known. `PaneRow` carries the
answer, unlisted, and:

- `send-text --submit` waits up to three seconds for a prompt that is being drawn, inside the ten its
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
the Thread's, or the Task's once the agent's history is deleted. The place it was cut from goes in
`Ground::held_to`: its denies and asks are met, and nothing is allowed or exempted by it, because
only Review proves that the directory is still that checkout. It registers nothing, so no checkout
becomes readable by it.

**What it costs.** A launch does nothing more than before. A line placed in such a checkout costs
one read of the Thread's row, and where that is gone one read of the board's Tasks, until Review
restores the registry. No Git process is started. A Thread recorded before its repository was
(2026-12-13), with no Task, waits for Review as before.

## 4. A Task's check with no repository

`gates::working_directory` answers the directory and the repository together, or why not, and the
check uses that one answer both to run and to ask Rules. No repository found: "Not run", unverified.

**What is left.** The limits of #920: a Return in the instant before the shell reports the command
it started, one line of Tervin's own included; a bash `PROMPT_COMMAND` or prompt function that moves
the shell after the report; PowerShell, which reports a command only once it has ended.

**Not changed.** The schema, the hooks, the fields of any answer, what a person approves.

## The review's outcome

One round (`review-round1.md`), NO-GO on fourteen findings. Fixed with a test: 1 to 4 (a recorded
place only holds back), 6 and 9 (a partner stands at the top), 7, 12, 14 and the P3 items about tests
and wording. Fixed without a test of its own: 10 (one placement per submit), 11 (three seconds) and
13 (the reason is kept). Left, from before this change: 5, a partner sheet confirmed after its
checkout changed; and 8, text right of the cursor on an immediate submit.
