# fix-security-10: plan

Protected surfaces touched: the rules engine's approvals (grant keys and when a grant is put in
force, #606, #607, #609) and risk rating of a file request (#608), the approval path's audit rows
(#609), and the shell-integration hook server (#610). #611 is the model endpoint client, not a
protected surface. One Codex review of the built diff, by the owner's rule of 2026-12-10.

- **#606.** The arbiter keys a grant on the path for Claude `Grep`, `Glob` and `LS` (the cwd when
  none is given, as the tool searches there) and for ACP `fs/write_text_file`, whose renderings
  leave the path out or cut it short. Only narrower: an extra conjunct on the grant lookup.
- **#607.** A file grant also records the file as found on disk when granted (canonical, or the
  canonical directory and the name for a file not there yet; nothing for a dangling link). The
  lookup reads the asked file the same way, and only once a grant with the same text, actor and
  path exists, so a request with nothing to inherit costs no filesystem call. A grant whose file
  was not found covers nothing.
- **#608.** A Claude file tool's file is read from `file_path`, `notebook_path` or `path`; none, or
  two that differ, is a file that cannot be told: rated High (a read naming no path was Moderate),
  and offered Once only.
- **#609.** `RulesEngine::resolve_recorded` puts a grant wider than once in force only after its
  caller's recording returns `true`. `resolve_request` returns `true` once the approval's row job
  ran (written or refused by SQLite): refused, the approval and its grant stand and the person is
  told (#587); panicked, the agent is answered no and no grant is left.
- **#610.** The hook server drops a `PreToolUse` question when its client closes the socket, so the
  hold's waiter is gone and a later approval is recorded and answered `undelivered`.
- **#611.** The endpoint client follows a redirect only within the configured origin; to another
  it fails, and the Thread is told why.
