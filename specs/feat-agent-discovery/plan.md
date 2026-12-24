# feat-agent-discovery: #560, #559, #561

Protected surfaces touched: the agent boundary (`ctl.sock`), the pane environment, and
`commands::resolve_request` (told after the audit row is attempted, never before).

## #560 Agents can find the control surface

- `pty_spawn` adds `TERVIN_BIN` (this process's `current_exe`, left out if unknown) and
  `TERVIN_CTL_SOCKET` (`ctl::socket_path()`) after the request's own pairs, so a profile cannot
  point an agent at another binary. Named whether or not external control is on.
- `tervin ctl capabilities`: every verb from `cli::CTL` with usage, sentence, `on`, the limits
  each is answered under, and the parity table. Served by the server; printed by the client with
  every verb off and the reason when nothing serves (exit 3).
- `docs/AGENT-GUIDE.md`: find it, run and wait, ask for an approval, the parity table.

## #559 `tervin ctl watch`

- `ctl/watch.rs`: a `tokio::sync::broadcast` hub held in `BlockWatch` (every producer of a Block's
  end already tells it). Three producers: `BlockWatch::finished`, the pane-exit arm of the pty sink,
  and `resolve_request` after `recorded.wait()` for approved and denied.
- Lines are facts only: request id, outcome, actor, Thread; Block id, pane, command, status, exit
  code, times; pane id and exit code. No output. A lagged watcher is told how many lines it missed.
- At most eight watchers; the connection carries nothing after `watch`; it ends with the server,
  so switching external control off ends every watch.

## #561 Parity table

- `ctl/parity.rs`: rows of what a person does in a pane, each a verb, an in-progress issue (#556,
  #557, #558 on feat-agent-verbs), or a refusal with its reason. Tests: every pane action in
  `ui/src/lib/keymap.ts` is in exactly one row; every verb named exists; every refusal has a
  reason; the guide carries the table exactly.

## Not done

- No per-verb switch exists, so "switched off" is the whole surface; per-verb limits are listed.
- Expiries inside the rules engine that do not pass through `resolve_request` are not watched.
