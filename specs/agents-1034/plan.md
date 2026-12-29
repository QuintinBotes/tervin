# Plan: a message to another agent, one assistant, and a start without the window (#1034)

**Branch**: `agents-1034` | **Date**: 2026-12-28 | The owner's yes: 2026-12-28, in the issue.

## 1. A message to another agent (built)

`tervin ctl message-agent <thread-id> <text>`.

- **The box is the host's, in memory** (`letters.rs`). A message waits above the receiving Thread's
  composer, never in the text the person is typing. Tervin restarted, it is gone.
- **The author is found, not stated.** Either the pane the caller's process descends from, or the Thread
  whose launch token it holds. `tool` is never shown as the author. A caller that is neither is refused.
- **Bounds**: 4,000 characters, eight waiting for one Thread, four waiting from one author. Refused whole.
- **It is put to Tervin Rules** as `message-agent <thread>`, rated as a notice is, with two audit rows that
  hold no text. A rule that denies or asks refuses it: the person's Send is the question.
- **Send is the person's press**, an IPC command. No `ctl` verb, MCP tool or other command reaches it, held
  by a source test. The host puts the words before it that say another agent wrote it, and marks every line
  as a quotation, so no line of the message can pass for the end of it. A send that fails keeps the message.
- **Only a Thread Tervin started and still talks to has a box.** An agent in a pane reads its terminal, an
  SCF run and an arena's judge take no prompt: refused with the reason.
- Not in `tervin mcp`: the owner's rule of 10 December, no acting tool there.

## 2. One assistant (built)

A Thread the person started, and then pressed "Make this the assistant" on, in Agents.

- **The grant** (`assistant.rs`) names the Thread and the token of that launch. In memory, one at a time,
  recorded before it is in force, off with a press, with the Thread, or when Tervin closes.
- **`list-agents`** answers its token alone: the agents running, by the row `list-threads` serves, what
  each waits on by the row `list-approvals` serves, and the open panes by id and folder. No pane title, since a
  program prints it. A question's words stay under the disclosure setting for agent messages.
- **It proposes** with `message-agent` (part 1), `propose-split` and `propose-stop`. The last two use the
  held request of `send-text --submit`, answered as only a person can (`Answering::HumanOnce`), so no rule and
  no earlier grant says yes. Stop is the composer's Stop: it interrupts the turn the agent
  was in when it was proposed, no later one, and keeps the Thread.
- **It answers nobody's approval.** Its token reaches the verbs above and `request-status`. Every other verb
  asks for a caller in a pane, which it is not. The wide access mode would answer it as any program, so the
  grant is refused, and does nothing, while that mode is on.

## 3. An agent started from the command line with Tervin closed (not built)

Written after reading the code at d7773235 and `origin/held-update-911`. It needs more than a small step, so it is left out; what it needs is at the end.

## Protected surfaces

- **IPC**: `agent_letters`, `agent_letter_send`, `agent_letter_discard`, `assistant_status`,
  `assistant_start`, `assistant_stop`.
- **Approvals**: no path changed. Two new acts use the held request there is.
- **Audit**: new rows, no new column. **SQLite, ledger seal, hooks**: none.

## Part 3: what a later change needs

#911's holder can keep an agent alive with Tervin closed. It is the only thing that can, and it does so
for one runtime, Codex's app server, in a new worktree, under a profile with `keep_on_quit`. A command
that starts one cold needs more than a verb, and each of these is a change of its own:

1. **The launch asks for a window.** `launch_thread` and `register_launched_thread` (`commands.rs`) take a
   Tauri `AppHandle` for the event pump, the notices and what follows a launch. A command line has none.
   `start_thread_agent` does without, but registering, storing events and the hold's record do not. This is
   the largest part: the launch has to be split from what it tells a window.
2. **The holder runs Tervin's own program file, compared by its contents.** A `tervin` on `PATH` that is
   another build, or a copy, is refused when the app takes the agent back. The command has to be the app's
   own binary. `origin/held-update-911`, not merged here, lets a newer build take one back; build on that.
3. **Handing over at once.** The command has to end with the turn still running. `holds::quit` lets go of a
   Thread whose events are all stored, so a command that starts and leaves must show that state first.
   After it, an agent nobody took is ended after 30 seconds and one left alone after 24 hours.
4. **Two Tervins, one workspace database.** Not checked: what a second process opening it does to the
   first's running Threads, and what happens when Tervin opens while the command is still starting one.
5. **What a question means.** The holder keeps a Codex approval until a window attaches, so a question
   would wait as the owner asked. With no window nothing tells the person that it waits.
6. **The gate.** `launch-task` is refused without a rule of the person's. A cold start has to meet the same
   rule and the same two audit rows with no app to read them, so the rules engine runs in the command.

Suggested order: merge `held-update-911`; split the launch from its window (1); then the verb, for Codex's
app server alone, saying of every other runtime that nothing can keep it alive with Tervin closed.
