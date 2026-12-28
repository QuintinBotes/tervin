# Plan: read files, Git and text on a host (#931, spec 057 slice 2)

Read only, for a **kept shell**: its row already holds the alias, the folder and the host key that were agreed
to, so the window names a session and never a host.

## Protected surface: three IPC commands

| Command | Reaches a host | What it does |
|---|---|---|
| `remote_read_sheet(session)` | no | Everything a read can send, and the name of the yes it was given since Tervin started |
| `remote_read_agree(shown)` | no | Composes the sheet again, refuses where it differs, remembers the yes in memory and names it |
| `remote_read(session, agreement, ask)` | yes, one `ssh` | One of six reads: folder, file, Git status, one file's diff, text, file names |

No schema step, no stored text, no change to the rules engine.

## How a read goes

- `tervin-app/src/remote/read.rs` holds the closed list: six scripts, a shared start, and nothing else. Each is
  sent on standard input to `'sh' '-s'`, as a kept shell's is, so no login shell parses any of it.
- What is not constant is six assignments above the script: `mark`, `folder`, `path`, `from`, `side`, `words`, each one
  `sh_quote`d word. A path is relative, has no `..` and no NUL, and is only ever that word.
- The script is one `{ … } </dev/null`, so half of one runs nothing and no program reads the rest of it.
- The answer sits between two lines holding a random mark made for that read. No last line, and the limit not
  met: the connection was lost, and nothing is shown.
- Limits here, whatever the host does: 1 MiB (4 MiB for file names), 60 seconds, 2,000 rows, 500 hits, 10,000
  lines. Each says so when it cuts. One read at a time for each shell.
- Before each: the recorded host key, that every key held for the host was on the sheet, and what `ssh` resolves
  the alias to for a command, all as agreed.
- Git: no pager, no external diff, no textconv, no fsmonitor, no hooks path, no optional lock, no index refresh
  (`git diff` writes the index even with `GIT_OPTIONAL_LOCKS=0`), no lazy fetch. A filter that machine's own Git
  configuration names can still run there; the sheet says so. Git before 2.15 and a split index are refused: neither
  can be read without a write.

## Window

`HostProject.tsx` stands in the Files column and in the repository column while the focused pane is a kept shell,
after a press and until "Show this Mac". A file or diff opens in `HostText.tsx`, over the window as a local file does.
`lib/hostread.ts` holds what was read, in memory, until no pane shows that shell. Everything is under "What
`<host>` answered at `<time>`".

## Left out, with why

- `.tervin/` there: Tervin releases no line on a host yet (FR-009), so its deny and ask rules would judge nothing.
- Review's own surface: change sets, verdicts and comments are about checkouts on this Mac.
- Panes that are not kept shells: a plain `ssh` pane, a Task on a host, a followed tmux session. No folder or host
  key was agreed to for those reads.
