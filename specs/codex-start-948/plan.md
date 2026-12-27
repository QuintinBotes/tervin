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
| Tervin is about to send its yes for that item | nothing: the kept start is dated now |
| output for the item | the kept start, then the output |
| `item/completed`, `completed` or with an exit code or output, and not `declined` | the kept start, then as before |
| `item/completed`, `declined` | the refusal only; its text is Codex's own and no longer read as output |
| `item/completed`, `failed` with neither code nor output | the completion as Codex reported it, with no start |

- No timer, and a yes is not a start: only Codex's word is. So nothing can be said twice, an ended turn is not put
  back to work, and a second question about the same item only moves the date.
- The kept starts go with the Thread's held state (#911), and each keeps its own time: the time a line was printed
  is now put on an event when it is made and not when it is sent.
- `codex exec` cannot ask, and is unchanged.

## Claude Code in a pane

Tervin reads the transcript when a turn ends and gates nothing there. The call stays `tool.requested`, which is
what its line says. `command.started`, output and `command.completed` come from the result, where it says the
command ran. A refused one has its tool row only.

A command that failed is written like a refusal, as an error with no streams. In the transcripts on the machine this
was built on (2.1.355) it has `permissionDecision: accept` and a text that begins `Exit code N`, so either of those
says it ran. Such a command was marked refused and had no Run in the Ledger; now it has one.

## Consumers

`agent_blocks.rs`, `ledger.rs`, checkpoints, the handoff packet and the timeline are unchanged. A command that ran is
one start and one completion with the id they had; a refused one opens no Block.

## Less than one could want

- An unasked command from a Codex that names no process, and prints nothing, is not on the timeline until it ends.
- A pane's Block is dated when the transcript was read, as before: nothing in the file says when a command began.
