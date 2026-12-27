# Plan: slash commands, more behind @, a Thread as Markdown, the agent's task list (#987)

Protected surface touched: the IPC commands. One command is added and one argument type gains a variant.

## `thread_export(thread_id, destination)`

- No existing command writes a file the person chose with contents that are not `.tervin/`'s, so Save needs one.
  Copy and the `@` conversation use the same command with no destination, so there is one renderer.
- The window gives an id and a path, never the contents: the host renders what it recorded. That is the bound
  `write_export` already rests on, and the write goes through it.
- It reads the newest 5000 events whole and every older one that is not a call (`Store::thread_page`), and the text
  states what was left out: older events, unreadable rows, reasoning, command output, raw payloads, attachments' contents.
- Messages and prompts are whole, each inside a fence longer than any run of backticks in it, so no recorded
  text can open a heading, hide in a comment or read as another speaker. Every other event is its one-line summary.
- A hidden or control character is written out as `<U+XXXX>`.
- It sends nothing anywhere.

## `Attachment::Text { label, text }`

- `selection` prefixes "Selected terminal output", which is false of a commit. This variant sends `text` verbatim, so
  the text the composer shows, its size and what the agent gets are the same bytes.
- The timeline records the label only, as for every attachment.

## Events

- `PlanStep` gains an optional `status`, filled where the runtime states one: Claude's `TodoWrite`, Codex's
  `turn/plan/updated` and `todo_list`, ACP's `plan`. `plan.cleared` says the agent replaced its list with an empty one.
- No schema change: both are inside the stored JSON payload. `tervin ctl` rows keep their shape.

## In the window only

- The slash menu reads `SessionMetadata.slash_commands` of the Thread the prompt goes to. Choosing fills the composer.
- `@` offers finished commands, conversations, commits and workflows from `blocks_query`, `threads_recent`, `git_graph`
  and `workflows`. Text is cut at 32 KiB and says so inside the text.
- A finished command is offered only when this window saw its Block start while the pane was not reading input it does not
  echo. That is held in this window's memory: the store has no column for it.
