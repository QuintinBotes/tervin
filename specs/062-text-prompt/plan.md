# A text field for commands (#1032): plan

**Protected surface touched**: the IPC command surface, one new command, `command_line`. The shell hooks, the
rules, the audit and the schema stay as they are.

## What T001 showed, on macOS's zsh 5.9 and bash 3.2.57, on a real terminal

| Claim | Seen |
|---|---|
| Several lines go through zsh's key as one text | Yes, if each line break is written as a Return. While its line editor reads, zsh has the terminal swap the two (`ICRNL` and `INLCR`), so a Return arrives as a line break and a line break arrives as a Return. The shell is given exactly the text |
| One run, one history entry, aliases expanded, `!!` left alone, tabs and blanks kept, in zsh | Yes |
| Several lines in bash | **No.** bash reads the text line by line: each line is a command of its own, with a prompt between, its own history entry and its own card, and `!!` from the second line on is expanded, because the hook gives `set -H` back when the first one starts. So bash refuses more than one line, with that reason |
| One line in bash | Yes. A blank in front is dropped by bash 3.2, as the spec says |
| A line that is not finished (`echo 'a`) | The shell takes it and asks for the rest. No field until that line is done |

Newer bash was not tried: there is none on this Mac. The refusal is for every bash, because the reading line by line
is bash's parser and not its version.

## The command

`command_line(pane_id, text?)`, answered with `{ said, why }`.

- Without `text` it asks whether the pane could take a line now, and writes nothing: `ready`, `not_now` (something
  is running, or it is not certain), or `never` with the reason to show once.
- With `text` it asks the same, has the shell empty its line, writes the text with the hook's own key, and waits
  for the shell's answer: `ran`, `refused` with why (nothing ran), or `unknown`. It never writes the text twice.

It is one command and not two so that the question and the send cannot come to different answers.

`ready` needs all of: a prompt this pane's own shell signed, with nothing started or typed as a Return since
(`BlockBuilder::standing`); on this Mac; `zsh-takes` or `bash-takes` from the hook; no password being read; the
pane not moving to another window; and, asked of the kernel at that moment, the shell itself in front of its
terminal with the line discipline off (`ICANON` clear), which is a line editor reading. The last one sees a program
whose start has not reached Tervin yet.

Refused before anything is written: a control character other than a line break and a tab; more than one line in
bash; more than zsh can hold; several lines in a zsh whose terminal does not swap the two keys.

The text is not logged, not audited and in no error message. It goes to the pane as the person's own typing: no
dispatch is filed, so the ledger names the person. `tervin ctl` has no verb for it and the window sends nothing
about the field to the host.

From the first of those keys to the shell's answer the pane is held for that line (`Giving`): what else the window
writes, a program's terminal answers among it, is kept and written after; an agent's or a dispatch's write is refused.
Several lines are sent only after zsh has answered a frame it must refuse, which shows that the key is bound at that
moment. Without the key, each line break would be a Return at the prompt.

`refused` with `changed` does not claim that nothing ran: a widget of the person's had the line and is their code.

## The window

`terminal/commandfield.ts` decides, per pane, whether the field is there and whether it may take the keyboard.
`design/tervin/CommandField.tsx` draws it: a `<textarea>`, for the reasons in `lib/editing.ts`. The draft lives in
memory in that module and nowhere else.

- Asked at a prompt the shell signed, and only when the setting is on. It comes half a
  second after the last key in the terminal, or at once where that is over.
- It stays away for the rest of a prompt once anything was typed there or stands on the line.
- It takes the keyboard only where the terminal of the focused pane had it, and after a password was
  read, not until the person has gone to it with a click or its key.
- When it goes while the person writes, and not because of what they sent, the keyboard goes nowhere: their next
  letters are not typed at a program.
- It lies over the foot of the pane and moves the prompt up, so the terminal keeps its size and no program is told
  of another one at each command.
