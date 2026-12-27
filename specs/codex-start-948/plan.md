# codex-start-948: an announced command is not a started one, in Codex and in a transcript (#948)

No real Codex or Claude Code was started for this branch. What Codex sends was read from its source at
`rust-v0.163.0` and `rust-v0.180.0`, and not observed.

## Codex app-server

- The item's `status` is `inProgress` in both cases, so it separates nothing.
- 0.163: a request that names no `approvalId` is sent right after an `item/started` made for it, with
  `processId: null` (`bespoke_event_handling.rs`, `start_command_execution_item`). No second `item/started` follows
  the yes: the server suppresses it.
- 0.163 and 0.180: the `item/started` of a command that runs is sent once its process is open, and names it in
  `processId` (`unified_exec/process_manager.rs`). In 0.180 the request comes with no item before it.

So `processId` is what the protocol has. Tervin says `command.started`:

| evidence | said |
|---|---|
| `item/started` with a `processId` | at once, as before |
| `item/started` without one | nothing: the start is kept by item id |
| Tervin is about to send its yes for that item | nothing: the kept start is dated now, unless the question named an `approvalId` and so was about something a running command does |
| output for the item | the kept start, then the output |
| `item/completed`, `completed` or with an exit code, output or a process, and not `declined` | the kept start, then as before |
| `item/completed`, `declined` | the refusal only; its text is Codex's own and no longer read as output |
| `item/completed`, `failed` with none of those | kept as `runtime.unclassified`: Codex ends a command whose request broke so too |

- No timer, and a yes is not a start: only Codex's word is. So no wait can say a start after the turn ended or after
  a second question. Output that comes after the turn ended does: 0.180 says a command can outlive its turn.
- The kept starts go with the Thread's held state (#911), and each keeps its own time: the time a line was printed
  is now put on an event when it is made and not when it is sent.
- `codex exec` cannot ask and names no process, and says a start when it is announced, as before. The text of a
  declined command is no longer output there either.

## Claude Code in a pane

Tervin reads the transcript when a turn ends and gates nothing there. The call stays `tool.requested`, which is
what its line says. `command.started`, output and `command.completed` come from the result, where it says the
command ran. A refused one has its tool row only.

A command that failed is written like a refusal, as an error with no streams. In the transcripts on the machine this
was built on (2.1.355) its text begins `Exit code N`, and that says it ran. Such a command was marked refused and had
no Run in the Ledger; now it has one. Any other error without streams is not said to have run.

## Consumers

`agent_blocks.rs`, `ledger.rs`, checkpoints, the handoff packet and the timeline are unchanged. A command that ran is
one start and one completion with the id they had; a refused one opens no Block.

## Less than one could want

- An unasked command from a Codex that names no process, and prints nothing, is not on the timeline until it ends.
- A pane's Block is dated when the transcript was read, as before: nothing in the file says when a command began.
- An accepted call that ended in an error with neither streams nor a status has its tool row only.

## The review

`review-round1.md`, one round. What was done about each finding:

- P1, a refused command under "Commands run" in a handoff: fixed,
  `a_command_that_was_refused_is_never_said_to_have_started` reads the packet too.
- P1, an accepted call taken for one that ran: fixed, `a_shell_call_is_not_started_until_its_result_says_it_ran`.
- P2, output while a request is open: not changed. Output is Codex's word that the command runs, as it does where
  something inside it is what is asked about. An empty `processId` is now read as none.
- P2, a failed command with a process or `exit_code`: fixed,
  `a_command_that_failed_with_a_process_or_a_status_did_run`.
- P2, a backdated start missing from the timeline: not changed. It needs the window to read a Thread's history between
  the event's broadcast and its insert, the next read has it, and a start of #945 is backdated the same way.
- P2, a start said after its turn ended: not changed, see above. It takes output or a result.
- P2, several questions about one item: the date is fixed,
  `a_yes_to_something_a_running_command_does_is_not_when_the_command_began`. That a refusal of the inner command
  withholds the outer one's Run (`gate_of_call`) is older, and not changed.
- P3, the test across a quit with an open Block: its command names a process again, and the new test has none.
- P3, the plan's words: corrected above.
