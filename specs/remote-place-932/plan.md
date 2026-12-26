# Where a line runs, when a host says nothing (#932, #933, #934)

Three gaps found by reading while spec 931 was written. Each was reproduced with a failing test first.

## #932: a pane on a silent host was judged as this Mac

`BlockBuilder` started at `local` and changed only when a shell reported. So in a pane where a real `ssh`
had reached a host with no Tervin hook, `line_place` (the window) and `ctl`'s pane rows both said `local`,
and an approved project allow, and a grant given here, decided a line that ran there.

**The one fix is `BlockBuilder::host()`**, since every reader takes its answer from it: the window's
`line_place`, `ctl` and its held requests, a step's place, a trigger, the clipboard request and the reporting
state. It now has three answers: `local`, a name a shell gave, and **empty: Tervin cannot tell**. Empty
already meant "not recorded" for a Block, and nothing shows it as a name.

A pane is unplaced from

- a launch or typed line that holds `ssh`, `slogin`, `autossh`, `mosh`, `telnet` or `fg` as a word, read after the
  person's aliases. Wider than `classify`, which is shown and must not guess; a wrong yes here costs a question;
- its start, for a shell that loads the hook, until its first prompt, since a startup file can `ssh`. The mark the
  hook writes as it loads does not count, because `.zlogin` runs after it;
- a line whose text did not arrive;
- a reattach, until its shell's next prompt;
- a printed secret, until something names a host.

Only a signed mark (#161) ends it. The far side may name itself, and is then that host. `localhost` from it is
believed neither as a place nor as a directory of this machine: `cwd()` stays the last one the shell here reported,
so a far side cannot name its way out of a project's denies.

| Reader | `local` | a name | empty |
| --- | --- | --- | --- |
| project allow (`vouches`) | speaks | no | no |
| project deny and ask | speak | by directory only | speak, with this machine's ground |
| a grant for the workspace | covers | that host's | covers nothing, and none is offered |
| a grant for the Task | covers | as before | covers nothing, and none is offered |
| publish guard, `meet` on approval | run | no | run: they only refuse |
| a person's own rule | as before | as before | as before |
| clipboard "always allow" | offered | offered | asked each time, not offered |
| a Block's host | the host its command was typed on, unchanged | | |
| History, Search | read the Block's host, unchanged | | |

No rule can name a host, so there is none to keep working; the answers keyed by a host are grants and the
clipboard list, and those still match a host that reports.

**Not seen, and said in `SECURITY.md`:** an `ssh` inside a script, function or program of another name, or an alias
made in the pane; any in PowerShell, whose hook reports a line after it ends; one typed
in a shell that does not sign; one typed in `tmux` or `screen`. Containers, clusters and `sudo` are as the owner
accepted for #161 and #908. The same hole is there and is reported, not changed.

## #933: a Task's pane on a host was not marked remote

`attachTmuxAsTabs` takes the alias and marks each pane `remote`, with `sshProfile`. Readers of the mark checked:
snapshots leave control-mode panes out, a reopened tab drops the mark with its program, `newPaneCwd` and
`followFocusedPane` skip it. Four read the directory as this Mac's and no longer do: the file explorer, the
Thread panel, the composer and a clicked path. Duplicate has no command to repeat, so it says that and opens nothing.

## #934: the control reader held whatever a host sent

A line past 1 MiB or a reply past 128 MiB ends the connection: the client is stopped, each waiting command fails
with the reason, and one `Exit` is reported, which the app already draws as "control mode ended" and never as a
shell's exit. stderr is kept to 64 KiB and drained. A replay asks for 100,000 rows, the most Settings lets a pane
keep, where it asked for all of tmux's history, so a legitimate one fits.

## Not done

A pane with no hook stays `local` until told otherwise. Making it unplaced would stop project allows in every
such shell, which is the owner's to decide.
