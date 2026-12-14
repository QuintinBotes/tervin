# feat-typing-help: the protected part (#566)

Describe a command in words and get one line to read. Protected because it adds an IPC
command to `tervin-app` (`propose_command_line`) and sends text off the machine.

## What is built

- `agent-runtime::local::propose_command_line(runtime, description)`: refuses any runtime
  whose tier is not `Conversational` (a model endpoint cannot act; an agent given the words
  could). Trims the description, refuses empty and over 2,000 characters, launches a
  one-turn session with `cwd = "/"` and the prompt `PROPOSE_INSTRUCTION + description`,
  waits up to 120 s for the answer, shuts the session down, and reduces the answer to one
  line with `one_command_line` (first non-blank line outside fence markers, `$ ` dropped,
  refused if it holds a control character).
- IPC `propose_command_line(runtime_id, description) -> String`: looks the runtime up in the
  registry and calls the above. Writes nothing to any pane.
- UI `DescribeCommand` (⇧⌘L, `commands.describe`): lists conversational endpoints that
  answered discovery, the person chooses one, Enter asks, the line is shown, and Fill the
  prompt types it through `writeToPane` (no Return, refuses control characters). With no
  endpoint the box says none answered and nothing is sent.

## What is sent

The fixed instruction and the words typed in the box. No system message, no directory,
no history, no scrollback. SECURITY.md's row for `local/mod.rs` says so.

## Not built

Agents that can act (Claude Code, Codex, ACP agents) are not offered. No model choice: the
endpoint's first listed model answers. The chosen endpoint is not remembered between opens.
