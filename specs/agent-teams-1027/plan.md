# Plan: Claude's agent teams as Tervin splits (#1027)

A stand-in named `tmux`, off by default, that Claude Code finds only when Tervin started it from a
prompt in a pane. It answers the calls an agent team makes and hands every other one to the person's
own `tmux`. Protected parts touched: the control socket (one new verb), the IPC surface (one new
command), and the three shell hooks (one line each). Tervin Rules' code is not changed.

## Which calls Claude Code makes

**Documented** (code.claude.com, `agent-teams`, `settings-reference`, `env-vars`, `terminal-config`,
read 2026-12-28): teams need `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`; panes need `teammateMode`
set to `auto` (inside tmux) or `tmux`, and the default is `in-process`; inside tmux the panes open in
the person's own window; a new member starts with the lead's permission mode; inside tmux Claude
clamps to 256 colours unless `CLAUDE_CODE_TMUX_TRUECOLOR` is set, wraps its notifications for tmux, and
asks tmux rather than the terminal what it supports.

**Logged by others**, with a wrapper that wrote down each call, and published in
anthropics/claude-code: #69808 (2.1.185) and #93624 (2.1.268), the same three calls in the same order:

```
tmux split-window -d -t %0 -h -l 70% -P -F #{pane_id} -- cat
tmux set-option -p -t %1 remain-on-exit failed
tmux respawn-pane -k -t %1 -- <the member's command>
```

#98301 and #98300 (2.1.285) and #114585 (2.1.337): a later member is split from a member's pane, and
then `select-layout main-vertical` and `resize-pane -t <first pane> -x 30%`.

**Read in the installed program** (2.1.358, its strings only; it was not run): the same words and
values are there (`respawn-pane`, `remain-on-exit`, `split-window`, `70%`, `main-vertical`, `30%`,
`tiled`), with `show-options -Av default-shell`, `list-panes`, `select-pane`, `kill-pane`,
`pane-border-status`, `pane-border-format`, `pane-active-border-style`, `window-style`. `send-keys` is
no longer among them: **a member is not typed, it is the command of `respawn-pane`.** Builds before
the change typed the line and `Enter` (#40168).

**Inferred**: the flags of the queries (`display-message -p`, `list-panes -t -F`) and of the border
styling; that the member's command is one shell word; that a refusal's text reaches the lead; that
`kill-pane` follows a member's agreed end.

**Not known**: whether Claude gives up on a `tmux` call that takes minutes; whether `-V` is held to a
version; how a very long member command is packed (the strings suggest `base64 | gunzip`, which would
make the approval unreadable). No real team was run, so the capability is `Partial` and Settings says so.

## What is built

1. **Scope: `claude` alone.** With the setting on, a pane's shell gets one directory in front of its
   PATH, holding one file, `claude`. It finds the person's own `claude` further along and runs it with
   `TMUX`, `TMUX_PANE` and a directory holding `tmux` in front. So vim, prompts, and a real `tmux`
   typed at the prompt see nothing. It adds nothing when `TMUX` is set already (a real tmux inside the
   pane), when the setting has since been switched off, or when external control is not listening:
   then Claude keeps its members in its own window, as today. The directory is handed to the shell in
   `TERVIN_AGENT_TEAMS`, which the hook takes and unsets, so ssh and a container get neither. A
   tmux started at the prompt inherits the folder with PATH, and the `claude` in it adds nothing there.
2. **The stand-in** is `tervin ctl agent-team <tmux's words>`. Its own pane numbers start at 9,100,000 and its
   session is `tervin-agent-team`, so none can be a pane of a real server. Answered from Tervin:
   `split-window`, `respawn-pane`, `kill-pane`, `select-pane -T`, `list-panes`, `display-message -p`,
   `show-options default-shell`. Taken and not acted on, because the arrangement is the person's:
   `select-layout`, `resize-pane`, and the border options. A call that names one of these panes and is
   none of these is refused; it never reaches the real tmux. So is
   a pane word with no target or an empty one (`respawn-pane -k -t ""` after a failed split): inside tmux
   that means the caller's own pane, and a real server would take the pane the person used last. **Everything else** replaces the process
   with the person's `tmux`, `TMUX` and `TMUX_PANE` unset and both directories off PATH, or answers 127.
3. **The socket verb `agent-team`** with six acts. The caller is its process lineage, as `split-pane`'s
   is, and reaches only panes it made through this verb, also where those count for another pane's cap.
   Switching the setting off ends what is still waiting for an answer.
   - split: `split-pane` itself (rules, audit, folder check, cap of four, no focus), beside the
     caller's pane or beside one it made.
   - opened: which number the pane got.
   - start: below.
   - close: `close-pane` itself, which refuses while something runs. It first waits up to 4 s for a
     member that is ending.
   - title: `rename-pane` itself.
4. **Starting a member.** The command is submitted at the new pane's prompt through the one path
   `send-text --submit` uses: control characters refused, aliases expanded for the rules, the pane at a
   prompt on this Mac, the line cleared, the request and its end recorded. One thing is stricter: it is
   evaluated as `Answering::HumanOnce`, so a rule that denies refuses it, and **no allow rule and no
   earlier grant answers for the person. Each start is approved once, in the window.** The reason: the
   line starts an agent, `launch-task` already asks for more than the classifier there, and the member
   takes the lead's permission mode, `bypassPermissions` included. A pane is started once. The call
   waits for the answer, as a permission prompt does; a refusal or ten minutes without one ends it with 1.
5. **The setting** `agent_teams.tmux`, written by `agent_teams_set` only, refused in `settings.toml`
   beside the Bridge's own. Drawn under External control, with what it needs and what is not proven.

## What setting `TMUX` changes in Claude itself

Images are not drawn; notifications and copies go out in tmux's wrapping, which Tervin's terminal
does not unwrap; the lead's own `tmux load-buffer` goes to the person's server. The colour clamp is
answered with the documented variable. Programs Claude starts inherit `TMUX` too.

## Less than tmux

A `kill-pane` inside a command string handed to the real server (`if-shell`, `run-shell`, `source-file`) is
not looked for: it is that server's, as it is today. A line that begins with `new-session` is passed on
whole. A name in a `-F` format that Tervin has no value for is refused.

A member opens only inside the open project or the home folder, which is `split-pane`'s rule.
Splits are halves, not 70/30. The pane keeps its shell after the member ends, unless the command
itself replaces it with `exec`. Not for a pane that runs
`claude` with no shell, nor in nushell or PowerShell, nor for a `claude` started by its full path.
