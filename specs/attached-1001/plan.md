# Plan: attached text is not served with a Codex or Muse prompt (#1001)

No SQLite schema change: the event's payload is JSON, and gains one optional field.

## The row says how much was attached

- `EventPayload::UserPrompted` gains `attached: Option<usize>`: how many characters (`str::chars`) at the start of `text`
  were attached rather than typed, the blank line after them included.
- `with_attachments` returns the text and that count together, so the count is made where the text is joined. Codex over the
  app-server, `codex exec` and Muse all record it, on a first prompt, a later one and a steer. 0 where nothing was attached.
- Claude, ACP and local-model rows leave it out: their attachments are not in `text`.

## What a reader outside gets (`disclosure::event_rows`, the only way a timeline leaves)

With `disclosure.prompt_text` off nothing changes. With it on:

| Row | Served |
|---|---|
| `attached: 0`, or another runtime's row | the text |
| `attached: n` | the text after `n` characters, and `attached_chars: n` |
| Codex or Muse, no `attached`, no blank line in the text | the text: the join always put a blank line after an attachment |
| Codex or Muse, no `attached`, a blank line | withheld whole, as `command_output` with a note |
| a handoff's packet, by its opening or its receipt | withheld whole: it quotes the source Thread's prompts and output |

A runtime's own words (why it failed, why it refused, an error it reported) are replaced by a sentence where they can repeat
what it was sent, cut or not (#701): always for Codex and Muse, and for another runtime in a Thread whose rows show an
attachment or a prompt withheld whole.

The contract stays 1: fields are added, and no field changes its type.

## Not changed

- The Thread view, export, prompt search in the window and handoff show the person everything.
- `tervin mcp` serves no prompt text: `tervin_knowledge_search` asks for no transcripts, and Threads are rows without a timeline.
- `disclosure.agent_messages` is the agent's words, and an agent can quote what it was given.
- An agent's plan steps and commands can quote what it was given, and are served as before.
- A prompt whose typed part has output in it, pasted by a person or composed by Tervin, cannot be told from typed text.
