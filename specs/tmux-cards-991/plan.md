# Command cards in tmux tabs (#991)

A tab that shows a window of the person's own tmux, on this machine, gets the command cards an
ordinary pane has: command, output, exit status, duration, folder, search, history, jumping.

## What was measured

tmux 3.8a in control mode, a private socket, `-f /dev/null`, macOS's zsh 5.9 and bash 3.2.57.

| Question | Answer |
|---|---|
| Does `%output` carry OSC 133, 7373 and 7? | Yes, byte for byte, signatures included. |
| What does tmux do with them? | Drops 133 and 7373, and keeps OSC 7 as `#{pane_path}`, signature and all. No secret is in it. |
| What is in a capture after attaching? | Text and colours. No mark of any kind, for either shell. |
| Is what ran while detached sent later? | No. It is in the capture as text, and the signatures' count has moved on by exactly the marks missed. |
| Who sees `new-window -e NAME=value`? | That pane's shell. Not `show-environment` (server or session), not a split beside it, not a respawn of it, not `list-panes`. |
| Where else is it? | In `show-messages`, tmux's log of every command it is sent. So is every `send-keys`. |
| Who sees `new-session -e`? | Every later shell of the session. Not used. |
| What comes first after `new-window -P`? | The reply with the pane's name, then `%window-add`, then the first `%output`. |
| What is `TERM_PROGRAM` in tmux? | `tmux`, so today's hooks do nothing there even where the person sources them. |
| What does the zsh shim change for a tmux window? | macOS's `/etc/zshrc` sets `HISTFILE` from `ZDOTDIR`, so the shell would have a history of its own. |

## What is built

**A shell Tervin asks tmux for** (New tab, Split, and the first window of a session started here) gets
what an ordinary pane's shell gets. `new-window` and `split-window` take the *path* of the secret's 0600
file with `-e`. The hook reads the file and deletes it before the person's own startup files run, so the
message log names a file that is gone. That holds where the hook is installed in the person's own files too:
those may start a program before it, so the generated startup file is used there as well. zsh also gets `ZDOTDIR` with `-e`; bash is started as
`bash --init-file … -i`. The hook now also runs where it was given a secret, not only under
`TERM_PROGRAM=Tervin`. The person's own `ZDOTDIR`, or else `HOME`, is taken from tmux's environment, and `HISTFILE` is put
back to their own file inside tmux.

Only where `default-command` is empty and the shell is zsh or bash, and only where the hook is on in
Settings. If tmux refuses the command it is asked again without. No option, hook or environment of the
server or session is written.

A session started here cannot be given a secret on its command line, so its first pane starts as a small `sh`
script that waits up to ten seconds for a private file saying which shell to become, and then becomes it with
`exec`. The pane is known by that file's name in its start command. Nothing is killed or replaced, so a window a
hook of the person's opened meanwhile is not touched. A set `default-command` is what it becomes where there is one.

**A shell tmux already had**, or that another client or tmux itself opened, is never typed into. The pane
says it is not recording and offers the line of #994, shown whole and sent with one press, for that shell
only. Its cards are that shell's word, as they are anywhere else. Because what was typed before Tervin
looked is unknown, a Control-C has to come first. tmux is asked at the offer and again at the press, and
the line is refused where something else is attached to the session, the session is grouped or the window linked
into another, `synchronize-panes` is on, tmux's copy mode has the keys, or what is in front is not zsh or bash.
The line is then typed by `if-shell`, which compares all of that and the cursor's place with what was just read
and types in one step. A shell set up before is set up again with a new token and is not hooked twice.

**Attach, detach, attach.** Recording starts where the live bytes do, so what is painted is never read.
`tmux_cc/cards.rs` keeps what reads a shell's marks (the secret and its count) in memory, by tmux server and
pane, past the connection: a session attached again goes on being recorded, and an old mark cannot count
again. If the count shows marks nobody read, the next Block says that something ran or a prompt was drawn
and was not recorded. A mark whose first half came before the pane was painted is dropped. A shell is known by
tmux's name for the pane and its process, so one that `respawn-pane` put there is another pane, with no secret.
A Block open when its pane goes closes with no status and no duration, and says its end was not seen:
the same for a closed tab, a detach and a lost tmux. The secret is never on disk after the shell took it, so
after Tervin quits those shells are ones tmux already had.

No schema change and no new command. `tmux_cc_open_pane` now answers what is known of the shell and sends
which marks count, as an ordinary pane's channel does.

## Every reader of a pane's Blocks

A recording is in `AppState::tmux_panes` and not in `AppState::panes`. That one choice keeps most of this
refused, because everything below looks a pane up in `panes`.

| Reader | For a tmux pane |
|---|---|
| Triggers | None: its builder is never given a set. |
| Workflow and notebook steps, `pty_write` with a trigger, `line_place` | Refused as before. `paneObservability` stays "unobserved" for every tmux tab, now with a reason that holds while cards are drawn. |
| `ctl list-panes`, `read-pane`, `submit`, `send-text`, `watch`, waits | As before: no pane, and the watch hub is never told. |
| `ctl list-blocks`, `read-block` | Read the store by id. `ctl` hands out no id of a tmux pane or of a Block in one, so there is nothing new to ask for. One a person copies out of the window is answered, by `wait-block` too, as for any stored Block. |
| A Task's finding, which a failed command in its checkout can verify | Included. The evidence is that the command ran and failed there, which its shell signed, and not who typed it. A set-up shell's Blocks are left out, as in #994. |
| Line suggestions, command colours, a click in the line, a card's "put it back at the prompt" | Now work at a signed prompt. Each acts on the person's own key or click in that pane, and none sends a Return. |
| Tab and ⌘E completions | Refused, as before, but ⌘E in a set-up shell, which answers for itself (#1033). |
| Ledger, origins, checkpoints, the long-command notice | Not told. Another client can type here, so "the person ran it" would be a guess. |
| Agent status, clipboard, notices, titles, "runs in" | Not acted on, as before. |
| Tervin Rules | They gate what Tervin sends. Nothing new is sent but the line of #994, by a press. |
| Command history, search, suggestions, cards, History | Included, as host `local`. A set-up shell's cards stay out of suggestions, as in #994. |
| Closing | Still says tmux runs it and still ends it there. |

## What it does not defend against

Any program that can reach the tmux socket can type in any of its panes and read any screen, as before. It
can therefore make a real shell run a real command, and that is recorded as one. The secret keeps output
from passing for a command; it does not make tmux private.

## Less than an ordinary pane

- fish, nushell, PowerShell and a set `default-command` get no hook.
- After Tervin quits, its tmux shells are treated as ones tmux already had. bash 3.2 cannot take the line.
- No triggers, steps, `ctl`, ledger rows, checkpoints, notices, completions or "runs in" label.
- The first prompt can be drawn before the pane is open, so the first card may have no prompt row.
- A pane moved in tmux to a session not shown here is treated as one tmux already had if attached there.
- `respawn-pane` without a command, on the first pane of a session started here, waits ten seconds first.
- A program that types into the shell through tmux's socket without attaching is not seen, so text it left at the
  prompt before the offer can look like part of the prompt. Its line would be run with the setup line. That program
  could have sent the Return itself.
- A tmux on a host, a Task's run and a kept shell are unchanged.
