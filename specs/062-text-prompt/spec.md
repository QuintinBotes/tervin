# Feature Specification: A prompt at the bottom that edits like text

**Feature Branch**: `designs-1228` (cut from `origin/v3-p4-models` at `d7773235`)
**Created**: 2026-12-28
**Status**: Built. The owner accepted every recommended answer on 2026-12-28.
**Input**: issue #1032. `docs/UNIVERSAL-INPUT.md` says why Tervin keeps the shell's own line. This changes that for
this one setting only, and the document gains a section when it is built.

## In short

A setting, **off**. When on, a pane whose shell is waiting for a command shows a text field at its bottom. The mouse
places the cursor, text selects, Shift-Return makes a new line, undo works. Return sends exactly that text to the
shell, which runs it as if you had typed it.

The price is that the shell's own keys do not work in that field, because the shell never sees them. So the field is
there only when Tervin is certain the shell is ready, and one key moves you to the shell's own line. While anything
runs, the field is gone and every key goes to the program, as today.

It is still a field for **commands only**. It never guesses that you meant a question for an agent.

## What the owner has already decided

2026-12-27/28: yes as a setting, off, design first. It replaces the rule in UNIVERSAL-INPUT.md for that setting only.

## What a person sees and does

1. Settings, Terminal, **Edit commands in a text field**. Off. Its text names what is lost: "Your shell's own keys,
   vi mode and suggestions do not work in it."
2. In a pane at a prompt, the field appears at the bottom with the cursor in it. The shell's prompt stays above.
3. They write, with ordinary Mac text keys. **Return** runs it. **Shift-Return** or **Option-Return** adds a line.
4. The field empties when the shell says it took the text. The command shows in the terminal as always.
5. If the shell does not say so, the text stays and a line says: "Tervin cannot tell whether this ran. Look above
   before you send it again."
6. While it runs, no field. Afterwards it comes back.
7. **Edit in the shell** (a key, and a button) puts the text on the shell's own line without running it.

## What happens to each thing

| Thing | In the field |
|---|---|
| Shell keys, widgets (`fzf`, autosuggestions, abbreviations) | Do not work. **Edit in the shell** is the way to them |
| Tab completion | Tervin's own list, from a shell without the person's settings. So less than their shell offers. Choosing fills, never runs |
| History | Up on the first line and Ctrl-R open Tervin's command history. The shell's history file gets the command as an accepted line; T001 checks that |
| `!!` and `!$` | Not expanded: the text is sent exactly. The field says so when it sees one |
| vi mode | None at first. A person who uses it should leave the setting off, and the setting says so when it sees vi keys |
| More than one line | Sent as one text. **Edit in the shell** refuses more than one line, and says why |
| Aliases, functions, `$VAR`, globs | The shell does them, as always. Tervin does not expand or check them |
| A shell asking for the rest of a line (`>`) | No field. The shell is not at a fresh prompt |
| Password questions | No field. Keys go to the program. See below |
| Full-screen programs (`vim`, `less`), and y/n questions | No field. Keys go to the program |
| Ctrl-C, Ctrl-D, Ctrl-Z | In an empty field, Ctrl-C and Ctrl-D go to the shell. With text, Ctrl-C clears the field and Ctrl-D does nothing |
| Paste | Goes in as text and never runs by itself. Control characters are refused and named |
| No shell integration; fish, Nushell, PowerShell; `ssh`; a container; `tmux` | No field. One line says why, once per pane |
| A selection or a click in the output above | As today |

## What is already in the tree

| Fact | Where |
|---|---|
| Zsh and bash have a key of Tervin's that takes a whole line, runs it, and answers "ran" or "refused" with a token | `crates/tervin-app/src/ctl.rs:241-242`, `:370`; `crates/shell-integration/assets/tervin.zsh:203`, `tervin.bash:234` |
| Zsh runs the person's own `accept-line` first, and history expansion is off for that line | `tervin.zsh:203` onward |
| A length limit, because zsh can end on a very long line | `ctl.rs:264` |
| The reasons a line does not fit now: password, moved, no known place | `crates/tervin-app/src/ctl/ask.rs:632` |
| The window knows when a password is being read | `ui/src/lib/store.ts:432` |
| Text for a pane is refused if it has a control character | `ui/src/components/TerminalPane.tsx:1721` |
| Completion and command history | `crates/tervin-app/src/commands.rs:12940`, `:13106` |
| CodeMirror 6, already used for editing | `package.json` |

Nothing new is needed in the shells. The hooks stay as they are.

## Requirements

- **FR-001** Off by default. With it off, nothing on screen or on the wire changes.
- **FR-002** The field is drawn only while all of these hold: zsh or bash on this Mac, at a fresh prompt it reported
  itself, Tervin's key present, no password being read, no full-screen program. Any doubt means no field.
- **FR-003** Return sends the exact text. A leading space, a tab and a trailing space stay. What cannot be sent exactly
  is refused with the reason, never repaired. One exception, in macOS's own bash 3.2: the present key drops leading
  spaces, which changes nothing in what runs, and still keeps the line out of the history if the person's settings
  say so. Several lines may not pass there at all; then they are refused.
- **FR-004** Between Return and the shell's answer nothing else is sent, and a second Return does nothing.
- **FR-005** The field is never saved to disk, logged or shown to an agent. `tervin ctl` cannot read or fill it.
- **FR-006** Pickers fill it as they fill the shell's line today: the text, no Return.
- **FR-007** The person's command is recorded as theirs, not as a tool's. It is judged as a typed command is today.
- **FR-008** **The keyboard never jumps.** If the person was typing to a program when it ended, the field takes the
  keys only after a pause of half a second. After a password was read, only when they click or press a key for it.
- **FR-009** The field has a name for a screen reader, and appearing and going are announced once.

## Failure cases

| Case | Answer | What is left |
|---|---|---|
| A password typed a moment too late lands in the field and is shown | FR-008 | Typed ahead of the first question, it is visible, as it is in a terminal today |
| The next command's first letters are lost while the field appears | Keys typed before it is there go to the shell, as today; FR-008 | A line may then be half in the shell. The field stays away until that line is done |
| The shell hangs or its answer is lost | "Cannot tell", text kept, never sent again by itself | |
| A program at the prompt pretends to be the shell | Reports are signed; unsigned ones do not count | |
| A person's shell changes Tervin's key | Key missing, no field | |
| Two windows show one pane | One field, where the keyboard is | |

## What it will honestly not do

- It is not the shell's line, and will feel poorer to somebody with a tuned shell. It does not claim their keys work.
- It does not colour or check the command, and says nothing about whether it is right.
- It does not exist over `ssh`, in a container or in `tmux`.

## The smallest first slice

One line and several lines, Return, Edit in the shell; zsh, then bash. History next, completion last.
**Touches a protected surface:** one IPC command, "take this line from the person". Plan and Codex review first.

| Task | Test that holds it |
|---|---|
| T001 Real zsh and bash on a real terminal: several lines, quotes, a leading space, an alias, history | `a_text_of_several_lines_runs_once_and_exactly_as_written`; `a_line_from_the_field_is_in_the_shells_own_history` |
| T002 When the field may show | `no_field_is_drawn_while_a_program_a_password_or_a_half_line_is_waiting` |
| T003 The command from the window | `a_line_the_shell_did_not_answer_for_is_never_said_to_have_run`; `no_agent_can_read_or_send_the_field` |
| T004 The field | `return_sends_and_shift_return_adds_a_line`; `a_paste_never_runs` |
| T005 The keyboard | `after_a_password_the_field_never_takes_the_keyboard_by_itself` |
| T006 Edit in the shell | `editing_in_the_shell_fills_the_line_and_runs_nothing` |
| T007 The setting, and UNIVERSAL-INPUT.md | `with_the_setting_off_a_pane_is_as_it_was` |

**Success:** a person writes a three-line command, moves the cursor by mouse, presses Return, and it runs once. `vim`,
`sudo`, `read` and Ctrl-C behave as with the setting off.

## Questions for the owner

| # | Question | Recommended |
|---|---|---|
| Q1 | Start with zsh and bash on this Mac only, with no field anywhere else? | Yes |
| Q2 | No vi mode in the field at first, with one key that moves the text to your shell's own line? | Yes |
| Q3 | Send `!!` as plain text instead of repeating the last command? | Yes |
| Q4 | Throw away unsent text when Tervin closes, so nothing you typed is stored? | Yes |
| Q5 | After a password question, wait for you to click or press a key before the field takes the keyboard? | Yes |

## What T001 found

On macOS's zsh 5.9 and bash 3.2.57, on a real terminal. `plan.md` has the table.

- zsh takes several lines as one text, with aliases expanded and one history entry, if each line break is written as a
  Return, because its terminal swaps the two while it reads. Where a person's setup undoes that swap, it is refused.
- bash reads several lines as separate commands, so it is refused there and only one line goes.

## Not built

- The setting does not notice that somebody uses vi keys, because the shell does not report it. Its text names vi mode.
- A pane whose shell never marks a prompt gets no field and no line saying why.

## Not verified

- Newer bash than 3.2.57 was not tried.
- How the field feels with a prompt that draws on two lines or on the right was not tried.
- Half a second in FR-008 is a guess to be measured.
