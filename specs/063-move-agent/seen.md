# T001: does a conversation resume in another folder?

**Yes, on one Mac.** Tried once, 2026-12-28, by the owner's leave: Claude Code 2.1.358, model `haiku`, two print-mode
turns, about 0.0015 US dollars, `--safe-mode`, `--tools Read`. Not tried: another machine, another version, a long conversation.

| Step | Seen |
|---|---|
| A first turn in folder `one` read a file that held a made-up word | One file, `<config>/projects/<folder>/<id>.jsonl`, 35 lines |
| That file was moved out of the config folder under another name, `conv.jsonl`, and the word's file was deleted | |
| `claude --resume <path>/conv.jsonl` in folder `two/other` (another git repository) was asked for the word | It answered with the word, named `two/other` as its folder, and kept the same conversation id |
| Where the second turn was written | A **new** file `<id>.jsonl` **beside the file that was given**, 43 lines: the old turns and the new ones, every `cwd` now `two/other` |
| The file that was given | Unchanged, 35 lines |
| Claude Code's own config folder | Nothing of the conversation was written there by the second turn |

What follows for the build:

- The conversation has to be put at `<config>/projects/<that folder's name>/<id>.jsonl` on the other machine, or its
  later turns land wherever the sent file lay. That exact placing was not tried.
- Uncommitted context is the conversation's own text. It came along.
- **A conversation is not always one file.** This short one was. Larger ones on this Mac have a folder `<id>/` beside
  the file, with `subagents/` and `tool-results/`. Whether a resume needs them was not tried, so they are sent too or
  named as left behind.
- `file-history/`, which `/rewind` reads, is a separate folder. It does not come along, and the sheet should say so.
